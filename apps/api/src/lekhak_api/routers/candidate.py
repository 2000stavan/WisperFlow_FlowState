"""Students taking an exam: join, write (log, audio, snapshots), submit, speech and AI help."""

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import JSONResponse

from ..deps import (
    CANDIDATE_COOKIE,
    CANDIDATE_TTL_HOURS,
    ApiError,
    CandidateDep,
    State,
    StoreDep,
    client_ip,
    cookie_options,
    rate_limit,
)
from ..schemas import (
    AttestedSttResult,
    AudioReceipt,
    CandidateSession,
    CommandOutcome,
    CommandRequest,
    FormulaRequest,
    FormulaResult,
    JoinRequest,
    LogEntry,
    Ok,
    SnapshotRequest,
    SubmitRequest,
    SubmitResponse,
    UnsureRequest,
    UnsureResult,
    VerifyRequest,
)
from ..security import decrypt, encrypt, encrypt_json, now_iso
from ..services import attest, witness
from ..services.files import write_once
from ..services.hashing import sha256_hex
from ..services.sessions import candidate_session, document_stats, live_status
from ..services.store import Store, exam_paper, exam_rules

router = APIRouter(prefix="/api/candidate", tags=["candidate"])


async def _publish(state, store: Store, session_id: str) -> None:
    message = await live_status(store, session_id)
    if message:
        state.live.publish(*message)


@router.post("/join")
async def join(
    body: JoinRequest, request: Request, response: Response, state: State, store: StoreDep
) -> CandidateSession:
    rate_limit(state.public_limiter, f"join:{client_ip(request)}")
    exam = await store.exam_by_code(body.join_code)
    if not exam:
        raise ApiError(404, "No exam has that code. Check it with your teacher.")
    if exam.status != "open":
        raise ApiError(403, "This exam has not started yet." if exam.status == "draft" else "This exam has closed.")
    student = await store.student_by_roll(exam.teacher_id, body.roll_number)
    if not student:
        raise ApiError(404, "That roll number is not on this exam’s class list.")
    session = await store.session_for(exam.id, student.id)
    if not session:
        rules = exam_rules(exam)
        session = await store.create_session(exam.id, student.id, rules.duration_minutes + rules.extra_time_minutes)
    token = await store.create_token("candidate", session.id, CANDIDATE_TTL_HOURS)
    response.set_cookie(CANDIDATE_COOKIE, token, **cookie_options(state.settings, CANDIDATE_TTL_HOURS))
    await _publish(state, store, session.id)
    return await candidate_session(state.settings.secret_key, store, session, exam, student)


@router.get("/session")
async def get_session(candidate: CandidateDep, store: StoreDep, state: State) -> CandidateSession:
    return await candidate_session(
        state.settings.secret_key, store, candidate.session, candidate.exam, candidate.student
    )


@router.post("/leave")
async def leave(request: Request, response: Response, store: StoreDep) -> Ok:
    token = request.cookies.get(CANDIDATE_COOKIE)
    if token:
        await store.delete_token(token)
    response.delete_cookie(CANDIDATE_COOKIE, path="/")
    return Ok()


@router.post("/log", status_code=201)
async def append_log(entry: LogEntry, candidate: CandidateDep, store: StoreDep, state: State):
    if candidate.exam.status == "closed":
        raise ApiError(409, "This exam has been closed by the teacher.")
    result = await witness.append(
        store,
        candidate.session.id,
        entry,
        deadline=candidate.session.deadline,
        submitted=bool(candidate.session.submitted_at),
    )
    if not result.ok:
        return JSONResponse(result.body(), status_code=result.status)
    if not result.duplicate:
        candidate.session.last_activity_at = now_iso()
        await store.commit()
        await _publish(state, store, candidate.session.id)
    assert result.receipt is not None
    return JSONResponse(result.receipt.wire(), status_code=result.status)


async def _store_audio(state, store: Store, session_id: str, data: bytes) -> str:
    audio_hash = sha256_hex(data)
    file = state.settings.data_dir / "audio" / session_id / f"{audio_hash}.bin"
    await write_once(file, encrypt(state.settings.secret_key, data))
    await store.add_audio(session_id, audio_hash, str(file), len(data))
    return audio_hash


@router.post("/audio", status_code=201)
async def upload_audio(request: Request, candidate: CandidateDep, store: StoreDep, state: State) -> AudioReceipt:
    """Stores an audio clip, encrypted, after checking its fingerprint. (/stt stores its own clips.)"""
    data = await request.body()
    if not data:
        raise ApiError(400, "Send the audio as an audio/wav body.")
    if request.headers.get("x-audio-hash") != sha256_hex(data):
        raise ApiError(400, "Audio fingerprint does not match the upload.")
    return AudioReceipt(audio_hash=await _store_audio(state, store, candidate.session.id, data))


@router.post("/snapshot")
async def save_snapshot(body: SnapshotRequest, candidate: CandidateDep, store: StoreDep, state: State) -> Ok:
    session = candidate.session
    if session.submitted_at:
        raise ApiError(409, "Already submitted.")
    if body.document.session_id != session.id:
        raise ApiError(400, "Document belongs to another session.")
    session.snapshot_enc = encrypt_json(state.settings.secret_key, body.document.wire())
    session.questions_answered, session.words = document_stats(body.document)
    session.last_activity_at = now_iso()
    await store.commit()
    await _publish(state, store, session.id)
    return Ok()


@router.post("/submit")
async def submit(body: SubmitRequest, candidate: CandidateDep, store: StoreDep, state: State) -> SubmitResponse:
    session = candidate.session
    if session.submitted_at:
        return SubmitResponse(submitted_at=session.submitted_at)
    if body.document.session_id != session.id:
        raise ApiError(400, "Document belongs to another session.")
    final = body.document.model_copy(update={"submitted": True})
    verify = await witness.verify(
        store,
        session.id,
        VerifyRequest(document=final, chain=body.chain),
        key=state.settings.secret_key,
        allow_keyboard=exam_rules(candidate.exam).allow_keyboard,
    )
    session.snapshot_enc = encrypt_json(state.settings.secret_key, final.wire())
    session.questions_answered, session.words = document_stats(final)
    session.submitted_at = now_iso()
    session.verify = verify.wire()
    await store.commit()
    await _publish(state, store, session.id)
    return SubmitResponse(submitted_at=session.submitted_at)


@router.post("/stt")
async def speech_to_text(
    request: Request,
    candidate: CandidateDep,
    store: StoreDep,
    state: State,
    mode: Literal["dictation", "command"] = "dictation",
    question: Annotated[int, Query(gt=0)] = 1,
) -> AttestedSttResult:
    """Transcribes a clip and records what was heard, with the clip, so the log can't claim other words."""
    data = await request.body()
    if not data:
        raise ApiError(400, "Send the audio as an audio/wav body.")
    if candidate.session.submitted_at:
        raise ApiError(409, "Already submitted.")
    paper = exam_paper(candidate.exam)
    q = next((x for x in paper.questions if x.number == question), paper.questions[0])
    # Vocabulary comes from the paper (AI-generated per question) plus the student's own voice profile.
    result = await state.sarvam.stt(
        data,
        mode=mode,
        language_code="unknown" if mode == "command" else q.lang,
        keyterms=[*q.terms, *(candidate.student.keyterms or [])],
        strict=exam_rules(candidate.exam).strict_mode,
    )
    audio_hash = await _store_audio(state, store, candidate.session.id, data)
    transcript = await store.add_transcript(
        candidate.session.id,
        kind=mode,
        audio_hash=audio_hash,
        text_enc=encrypt(state.settings.secret_key, result.text),
    )
    return AttestedSttResult(**result.model_dump(), transcript_id=transcript.id)


@router.post("/ai/command")
async def ai_command(body: CommandRequest, candidate: CandidateDep, state: State) -> CommandOutcome:
    rate_limit(state.ai_limiter, f"candidate:{candidate.session.id}")
    return await state.ai.interpret_command(body)


@router.post("/ai/formula")
async def ai_formula(body: FormulaRequest, candidate: CandidateDep, store: StoreDep, state: State) -> FormulaResult:
    if not exam_rules(candidate.exam).allow_formulas:
        raise ApiError(403, "Formulas are not allowed in this exam.")
    source = None
    if body.transcript_id is not None:
        source = await store.transcript(candidate.session.id, body.transcript_id)
        if not source or source.kind != "command":
            raise ApiError(400, "Unknown transcriptId for this session.")
        heard = decrypt(state.settings.secret_key, source.text_enc).decode("utf-8")
        if not attest.from_speech(body.spoken, [heard]):
            raise ApiError(400, "The formula has words you didn't say. Please say it again.")
    rate_limit(state.ai_limiter, f"candidate:{candidate.session.id}")
    result = await state.ai.formula(body.spoken)
    if source:
        # Recorded so verification can check the formula sentence is exactly what the server produced.
        await store.add_transcript(
            candidate.session.id,
            kind="formula",
            audio_hash=source.audio_hash,
            text_enc=encrypt(state.settings.secret_key, result.latex),
            source_transcript_id=source.id,
        )
    return result


@router.post("/ai/unsure")
async def ai_unsure(body: UnsureRequest, candidate: CandidateDep, state: State) -> UnsureResult:
    rate_limit(state.ai_limiter, f"candidate:{candidate.session.id}")
    return UnsureResult(words=await state.ai.unsure_words(body.question, body.sentences))
