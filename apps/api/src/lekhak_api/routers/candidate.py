"""Students taking an exam: join, write (log, audio, snapshots), submit, speech and AI help."""

import asyncio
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
    SpeechSettings,
    SubmitRequest,
    SubmitResponse,
    UnsureRequest,
    UnsureResult,
    VerifyRequest,
    VoiceConsentRequest,
    VoiceEnrolment,
    VoiceSetup,
)
from ..security import decrypt, encrypt, encrypt_json, now_iso
from ..services import attest, voice, witness
from ..services.files import write_once
from ..services.hashing import sha256_hex
from ..services.sessions import candidate_session, document_stats, live_status, speech_settings
from ..services.store import Store, exam_paper, exam_rules

router = APIRouter(prefix="/api/candidate", tags=["candidate"])


async def _publish(state, store: Store, session_id: str) -> None:
    message = await live_status(store, session_id, voice.Policy.of(state.settings))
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
    return await candidate_session(state.settings.secret_key, store, session, exam, student, state.ml)


@router.get("/session")
async def get_session(candidate: CandidateDep, store: StoreDep, state: State) -> CandidateSession:
    return await candidate_session(
        state.settings.secret_key, store, candidate.session, candidate.exam, candidate.student, state.ml
    )


# ── Voice checks: consent and voiceprint enrolment (TASKS 3.4, 3.5) ──


@router.post("/voice/consent")
async def voice_consent(
    body: VoiceConsentRequest, candidate: CandidateDep, store: StoreDep, state: State
) -> VoiceSetup:
    """The student's answer on the consent screen. Declining deletes any voiceprint and turns voice checks off."""
    voice.set_consent(candidate.student, body.accepted, body.version)
    await store.commit()
    return voice.setup_for(state.ml, candidate.student)


@router.post("/voice/settings")
async def speech_settings_update(body: SpeechSettings, candidate: CandidateDep, store: StoreDep) -> SpeechSettings:
    """Speak faster / slower, change voice, be brief (TASKS 4.5): saved on the student, so every exam starts with them."""
    student = candidate.student
    student.tts_pace = body.pace
    student.tts_speaker = body.speaker
    student.verbosity = body.verbosity
    await store.commit()
    return speech_settings(student)


@router.post("/voice/enrol")
async def voice_enrol(request: Request, candidate: CandidateDep, store: StoreDep, state: State) -> VoiceEnrolment:
    """About 30 seconds of the student talking → a voiceprint. The recording itself is not kept."""
    if candidate.student.voice_consent != "accepted":
        raise ApiError(403, "Voice checks need the student's consent first.")
    data = await request.body()
    if not data:
        raise ApiError(400, "Send the recording as an audio/wav body.")
    rate_limit(state.ai_limiter, f"enrol:{candidate.session.id}")
    try:
        result = await state.ml.run(voice.enrol, state.ml, state.settings, data)
    except voice.EnrolmentError as err:
        raise ApiError(422, str(err)) from err
    voice.save_enrolment(state.settings.secret_key, candidate.student, result)
    await store.commit()
    return VoiceEnrolment(speech_seconds=result.speech_seconds, enrolled=True)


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
        policy=voice.Policy.of(state.settings),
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
    # Voice checks run on the model threads while Sarvam transcribes, so they add no waiting.
    voiceprint = voice.voiceprint_of(state.settings.secret_key, candidate.student)
    analysis_task = asyncio.ensure_future(state.ml.run(voice.analyse_clip, state.ml, state.settings, voiceprint, data))
    analysis = await analysis_task if state.settings.noise_removal else None
    # Vocabulary comes from the paper (AI-generated per question) plus the student's own voice profile.
    result = await state.sarvam.stt(
        analysis.cleaned_wav if analysis and analysis.cleaned_wav else data,
        mode=mode,
        language_code="unknown" if mode == "command" else q.lang,
        keyterms=[*q.terms, *(candidate.student.keyterms or [])],
        strict=exam_rules(candidate.exam).strict_mode,
    )
    analysis = analysis or await analysis_task
    audio_hash = await _store_audio(state, store, candidate.session.id, data)  # the original, not the cleaned copy
    transcript = await store.add_transcript(
        candidate.session.id,
        kind=mode,
        audio_hash=audio_hash,
        text_enc=encrypt(state.settings.secret_key, result.text),
        seconds=analysis.seconds,
        voice_similarity=analysis.similarity,
        spoof_score=analysis.spoof,
    )
    if voice.Policy.of(state.settings).is_warning(analysis.similarity, analysis.spoof):
        await _publish(state, store, candidate.session.id)  # the invigilator sees the warning at once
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
