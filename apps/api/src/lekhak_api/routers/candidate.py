"""Students taking an exam: join, write (log, audio, snapshots), submit, speech and AI help."""

import asyncio
import difflib
import logging
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import JSONResponse

from ..deps import (
    CANDIDATE_COOKIE,
    CANDIDATE_TTL_HOURS,
    MAX_CLIP_BYTES,
    MAX_ENROL_BYTES,
    ApiError,
    CandidateDep,
    State,
    StoreDep,
    client_ip,
    cookie_options,
    rate_limit,
    read_upload,
)
from ..schemas import (
    Announcement,
    AttestedSttResult,
    CandidateSession,
    ClockStart,
    CommandOutcome,
    CommandRequest,
    CorrectionLearned,
    CorrectionRequest,
    Feedback,
    FeedbackRequest,
    FormulaRequest,
    FormulaResult,
    JoinRequest,
    LogEntry,
    Ok,
    PhraseCheck,
    Pulse,
    SealedSubmission,
    SecondOpinion,
    SnapshotRequest,
    SpeechSettings,
    SttPreview,
    SubmitRequest,
    SubmitResponse,
    UnsureRequest,
    UnsureResult,
    VoiceConsentRequest,
    VoiceEnrolment,
    VoiceSetup,
)
from ..security import decrypt, encrypt, encrypt_json, now_iso, parse_iso, verify_password
from ..services import asr, attest, spoken_maths, voice, witness
from ..services.files import write_once
from ..services.hashing import sha256_hex
from ..services.sarvam import SarvamError
from ..services.sessions import candidate_session, document_stats, live_status, speech_settings
from ..services.store import Store, exam_paper, exam_rules
from ..services.submission import finalise
from ..services.timing import deadline_iso, start_clock

log = logging.getLogger("lekhak.stt")

#: A page that hasn't checked in for this long is shown as offline to the invigilator (audit B3).
OFFLINE_AFTER = timedelta(seconds=20)

router = APIRouter(prefix="/api/candidate", tags=["candidate"])


async def _publish(state, store: Store, session_id: str) -> None:
    message = await live_status(store, session_id, voice.Policy.of(state.settings))
    if message:
        state.live.publish(*message)


def _publish_soon(state, session_id: str) -> None:
    """For the busiest routes (every sentence, every autosave): one live update per student per half second,
    built from a fresh database session when it is sent (audit B10)."""

    async def send() -> None:
        async with state.sessions() as db:
            await _publish(state, Store(db), session_id)

    state.live_batch.schedule(session_id, send)


@router.post("/join")
async def join(
    body: JoinRequest, request: Request, response: Response, state: State, store: StoreDep
) -> CandidateSession:
    ip = client_ip(request)
    rate_limit(state.join_address_limiter, f"join:{ip}")
    rate_limit(state.join_seat_limiter, f"join:{ip}:{body.join_code}:{body.roll_number.strip().lower()}")
    exam = await store.exam_by_code(body.join_code)
    if not exam:
        raise ApiError(404, "No exam has that code. Check it with your teacher.")
    if exam.status != "open":
        raise ApiError(403, "This exam has not started yet." if exam.status == "draft" else "This exam has closed.")
    student = await store.student_by_roll(exam.teacher_id, body.roll_number)
    if not student:
        raise ApiError(404, "That roll number is not on this exam’s class list.")
    if student.pin_hash and not verify_password(body.pin or "", student.pin_hash):
        # Same answer for a missing and a wrong PIN; the per-seat join limit stops guessing (audit B1).
        raise ApiError(403, "This roll number needs its joining PIN. Ask your teacher.")
    await store.write_lock()
    session = await store.session_for(exam.id, student.id)
    if not session:
        rules = exam_rules(exam)
        session = await store.create_session(exam.id, student.id, rules.duration_minutes + rules.extra_time_minutes)
        state.vault.session(session)  # its data key, saved with the sign-in token below (TASKS 8.2)
    # One device per exam: a new join signs every other device out of this session, so a classmate on
    # another laptop can't keep writing into it. The count shows in the live view and the review.
    await store.delete_tokens_for(session.id, ("candidate",))
    session.joins = (session.joins or 0) + 1
    session.last_joined_at = now_iso()
    await store.commit()
    token = await store.create_token("candidate", session.id, CANDIDATE_TTL_HOURS)
    response.set_cookie(CANDIDATE_COOKIE, token, **cookie_options(state.settings, CANDIDATE_TTL_HOURS))
    await _publish(state, store, session.id)
    return await candidate_session(state.vault.session(session), store, session, exam, student, state.ml)


@router.get("/session")
async def get_session(candidate: CandidateDep, store: StoreDep, state: State) -> CandidateSession:
    return await candidate_session(
        state.vault.session(candidate.session), store, candidate.session, candidate.exam, candidate.student, state.ml
    )


# ── Voice checks: consent and voiceprint enrolment (TASKS 3.4, 3.5) ──


async def _voice_setup_open(store: Store, session_id: str) -> None:
    """Consent and the voiceprint are fixed once the student has dictated: otherwise a helper could
    re-record the voiceprint (or decline, deleting it) mid-exam and then speak "as" the student."""
    if any(row.kind == "dictation" for row in await store.transcripts(session_id)):
        raise ApiError(
            409, "Voice set-up is locked once you have started answering. Ask your invigilator if it needs changing."
        )


@router.post("/voice/consent")
async def voice_consent(
    body: VoiceConsentRequest, candidate: CandidateDep, store: StoreDep, state: State
) -> VoiceSetup:
    """The student's answer on the consent screen. Declining deletes any voiceprint and turns voice checks off."""
    await _voice_setup_open(store, candidate.session.id)
    if body.accepted and not voice.guardian_allows_voiceprint(candidate.student):
        raise ApiError(403, "A parent or guardian needs to agree first. Ask your teacher.")
    voice.set_consent(candidate.student, body.accepted, body.version)
    await store.commit()
    return voice.setup_for(state.ml, candidate.student)


def heard_as_said(term: str, heard: str) -> bool:
    """The words of `term` appear, in order and together, in what was heard (case and punctuation ignored)."""
    want = [asr.word_key(w) for w in asr.words_of(term)]
    got = [asr.word_key(w) for w in asr.words_of(heard)]
    if not want:
        return False
    if "".join(want) in {
        "".join(got[i : i + n]) for n in (len(want) - 1, len(want), len(want) + 1) for i in range(len(got))
    }:
        return True  # "Aurang zeb" for "Aurangzeb", or the other way round
    return any(got[i : i + len(want)] == want for i in range(len(got)))


@router.post("/voice/phrase")
async def voice_phrase(
    request: Request,
    candidate: CandidateDep,
    store: StoreDep,
    state: State,
    term: Annotated[str, Query(min_length=1, max_length=64)],
) -> PhraseCheck:
    """Before answering (audit C6): the student says one subject word from this paper, and recognition hears it
    with no hints. If it gets the word wrong, the word joins the student's voice profile, so recognition favours
    it in this exam and the next. The clip isn't kept and makes no transcript: it can't be used as an answer."""
    await _voice_setup_open(store, candidate.session.id)
    paper = exam_paper(candidate.exam)
    question = next((q for q in paper.questions if term in q.terms), None)
    if question is None:
        raise ApiError(400, "Only subject words from this paper can be practised.")
    rate_limit(state.stt_limiter, f"stt:{candidate.session.id}")
    data = await read_upload(request, MAX_CLIP_BYTES, "clip")
    if not data:
        raise ApiError(400, "Send the audio as an audio/wav body.")
    result = await state.sarvam.stt(data, mode="dictation", language_code=question.lang, keyterms=[], strict=True)
    matched = heard_as_said(term, result.text)
    added = False
    student = candidate.student
    known = {k.casefold() for k in student.keyterms or []}
    if not matched and result.text.strip() and term.casefold() not in known and len(student.keyterms or []) < 50:
        student.keyterms = [*(student.keyterms or []), term]
        added = True
        await store.commit()
    return PhraseCheck(term=term, heard=result.text, matched=matched, added=added)


def is_mishearing(heard: str, meant: str) -> bool:
    """A correction of a misheard word ("Agba" → "Akbar"), not a change of wording ("weak" → "feeble"):
    the two sound alike, judged by spelling. A spelled-out word (heard empty) always counts."""
    if not heard:
        return True
    a, b = heard.casefold(), meant.casefold()
    return a != b and difflib.SequenceMatcher(None, a, b).ratio() >= 0.5


@router.post("/voice/learn")
async def voice_learn(body: CorrectionRequest, candidate: CandidateDep, store: StoreDep) -> CorrectionLearned:
    """Audit C9, the part that fits a hackathon: the voice profile learns from the student's own corrections.
    When recognition mishears a word and the student fixes it by voice (replace, or spelling it out), the right
    word joins their voice profile, so recognition favours it in this exam and the next. It only steers what
    recognition listens for: it never changes what was heard or what verifies. (Models trained on one student's
    speech are future research.)"""
    meant = " ".join(body.meant.split())
    student = candidate.student
    known = {k.casefold() for k in student.keyterms or []}
    if (
        len(meant) < 3
        or not is_mishearing(body.heard, meant)
        or meant.casefold() in known
        or len(student.keyterms or []) >= 50
    ):
        return CorrectionLearned(added=False)
    student.keyterms = [*(student.keyterms or []), meant]
    await store.commit()
    return CorrectionLearned(added=True)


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
    if not voice.guardian_allows_voiceprint(candidate.student):
        raise ApiError(403, "A parent or guardian needs to agree first. Ask your teacher.")
    await _voice_setup_open(store, candidate.session.id)
    data = await read_upload(request, MAX_ENROL_BYTES)
    if not data:
        raise ApiError(400, "Send the recording as an audio/wav body.")
    rate_limit(state.ai_limiter, f"enrol:{candidate.session.id}")
    try:
        result = await state.ml.run(voice.enrol, state.ml, state.settings, data)
    except voice.EnrolmentError as err:
        raise ApiError(422, str(err)) from err
    voice.save_enrolment(state.vault.student(candidate.student), candidate.student, result)
    await store.commit()
    return VoiceEnrolment(speech_seconds=result.speech_seconds, enrolled=True)


@router.post("/leave")
async def leave(request: Request, response: Response, store: StoreDep) -> Ok:
    token = request.cookies.get(CANDIDATE_COOKIE)
    if token:
        await store.delete_token(token)
    response.delete_cookie(CANDIDATE_COOKIE, path="/")
    return Ok()


@router.post("/start")
async def start(candidate: CandidateDep, store: StoreDep, state: State) -> ClockStart:
    """The student pressed Start: the exam time begins now, not when they joined (audit B2)."""
    await store.write_lock()
    if start_clock(candidate.session):
        await store.commit()
        await _publish(state, store, candidate.session.id)
    return ClockStart(deadline=deadline_iso(candidate.session), clock_started_at=candidate.session.clock_started_at)


@router.post("/log", status_code=201)
async def append_log(entry: LogEntry, candidate: CandidateDep, store: StoreDep, state: State):
    if candidate.exam.status == "closed":
        raise ApiError(409, "This exam has been closed by the teacher.")
    if candidate.session.paused_at and entry.op != "event":
        raise ApiError(409, "Your exam is paused by the invigilator.")
    if entry.op not in ("session_start", "event"):
        start_clock(candidate.session)  # writing before pressing Start (keyboard) starts the time too (B2)
    result = await witness.append(
        store,
        candidate.session.id,
        entry,
        deadline=deadline_iso(candidate.session),
        submitted=bool(candidate.session.submitted_at),
    )
    if not result.ok:
        return JSONResponse(result.body(), status_code=result.status)
    if not result.duplicate:
        candidate.session.last_activity_at = now_iso()
        await store.commit()
        _publish_soon(state, candidate.session.id)
    assert result.receipt is not None
    r = result.receipt
    signed = r.model_copy(
        update={
            "signature": state.signer.receipt_signature(r.session_id, r.seq, r.entry_hash, r.received_at),
            "key_id": state.signer.key_id,
        }
    )
    return JSONResponse(signed.wire(), status_code=result.status)


async def _store_audio(state, store: Store, session, data: bytes) -> str:
    session_id = session.id
    audio_hash = sha256_hex(data)
    file = state.settings.data_dir / "audio" / session_id / f"{audio_hash}.bin"
    await write_once(file, encrypt(state.vault.session(session), data))
    await store.add_audio(session_id, audio_hash, str(file), len(data))
    return audio_hash


@router.post("/snapshot")
async def save_snapshot(body: SnapshotRequest, candidate: CandidateDep, store: StoreDep, state: State) -> Ok:
    session = candidate.session
    if session.submitted_at:
        raise ApiError(409, "Already submitted.")
    if body.document.session_id != session.id:
        raise ApiError(400, "Document belongs to another session.")
    await store.write_lock()
    session.snapshot_enc = encrypt_json(state.vault.session(session), body.document.wire())
    session.questions_answered, session.words = document_stats(body.document)
    session.last_activity_at = now_iso()
    await store.commit()
    _publish_soon(state, session.id)
    return Ok()


@router.post("/feedback")
async def feedback(body: FeedbackRequest, candidate: CandidateDep, store: StoreDep, state: State) -> Feedback:
    """After submitting (survey S10): a rating and an optional complaint, for the teacher. Saved apart from the
    signed submission, which it never changes; the comment is encrypted like the answers. Sending again replaces it."""
    session = candidate.session
    if not session.submitted_at:
        raise ApiError(409, "You can rate the exam after you submit.")
    if body.rating is None and not body.comment:
        raise ApiError(400, "Give a rating from 1 to 5, or a comment.")
    session.feedback_rating = body.rating
    session.feedback_enc = encrypt(state.vault.session(session), body.comment) if body.comment else None
    session.feedback_at = now_iso()
    await store.commit()
    return Feedback(rating=body.rating, comment=body.comment, at=session.feedback_at)


@router.post("/submit")
async def submit(body: SubmitRequest, candidate: CandidateDep, store: StoreDep, state: State) -> SubmitResponse:
    session = candidate.session
    if session.submitted_at:
        sealed = SealedSubmission.model_validate(session.sealed) if session.sealed else None
        return SubmitResponse(submitted_at=session.submitted_at, sealed=sealed)
    if body.document.session_id != session.id:
        raise ApiError(400, "Document belongs to another session.")
    sealed = await finalise(
        state, store, session, candidate.exam, candidate.student, body.document, chain=body.chain, by="candidate"
    )
    return SubmitResponse(submitted_at=session.submitted_at, sealed=sealed)


@router.get("/pulse")
async def pulse(
    candidate: CandidateDep, store: StoreDep, state: State, after: int = 0, unsynced: Annotated[int, Query(ge=0)] = 0
) -> Pulse:
    """Polled by the exam page: the clock (paused or extended by the invigilator) and new announcements.

    It also says how much the page hasn't got to the server yet, so the invigilator can see who is offline or
    not syncing (audit B3). The live view is told when that changes or when a page comes back after a gap.
    """
    session = candidate.session
    before_seen, before_unsynced = session.last_seen_at, session.unsynced or 0
    session.last_seen_at, session.unsynced = now_iso(), unsynced
    came_back = before_seen is None or datetime.now(UTC) - parse_iso(before_seen) > OFFLINE_AFTER
    if came_back or (before_unsynced > 0) != (unsynced > 0):
        await store.commit()
        await _publish(state, store, session.id)
    else:
        await store.commit()
    return Pulse(
        server_time=now_iso(),
        deadline=deadline_iso(session),
        paused=bool(session.paused_at),
        submitted_at=session.submitted_at,
        exam_status=candidate.exam.status,
        extended_minutes=sum(
            int(e.get("minutes") or 0) for e in session.timer_log or [] if e.get("action") == "extend"
        ),
        announcements=[
            Announcement(id=a.id, text=a.text, created_at=a.created_at)
            for a in await store.announcements(candidate.exam.id, after=after)
        ],
    )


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
    rate_limit(state.stt_limiter, f"stt:{candidate.session.id}")
    data = await read_upload(request, MAX_CLIP_BYTES, "clip")
    if not data:
        raise ApiError(400, "Send the audio as an audio/wav body.")
    if candidate.session.submitted_at:
        raise ApiError(409, "Already submitted.")
    if candidate.session.paused_at:
        raise ApiError(409, "Your exam is paused by the invigilator.")
    paper = exam_paper(candidate.exam)
    q = next((x for x in paper.questions if x.number == question), paper.questions[0])
    key = state.vault.session(candidate.session)
    # Vocabulary comes from the paper (AI-generated per question) plus the student's own voice profile.
    keyterms = [*q.terms, *(candidate.student.keyterms or [])]
    if mode == "command":
        # Words the student has already said in this exam, so "replace Akbar..." is heard right (TASKS 5.7).
        said = [
            decrypt(key, row.text_enc).decode("utf-8")
            for row in await store.transcripts(candidate.session.id)
            if row.kind == "dictation"
        ]
        keyterms = [*asr.answer_hints(said), *keyterms]
    language = "unknown" if mode == "command" else q.lang
    # Voice checks run on the model threads while Sarvam transcribes, so they add no waiting.
    voiceprint = voice.voiceprint_of(state.vault.student(candidate.student), candidate.student)
    analysis_task = asyncio.ensure_future(state.ml.run(voice.analyse_clip, state.ml, state.settings, voiceprint, data))
    analysis = await analysis_task if state.settings.noise_removal else None
    clip = analysis.cleaned_wav if analysis and analysis.cleaned_wav else data

    def local() -> asyncio.Future:
        return asyncio.ensure_future(state.ml.run(asr.local_transcribe, state.ml, clip, language, keyterms))

    # The local engine hears dictation at the same time, as a second opinion (TASKS 5.3).
    wants_second = mode == "dictation" and asr.base_language(q.lang) in state.settings.second_opinion_langs
    local_task = local() if wants_second and asr.has_strong_local_engine(state.ml, language) else None
    try:
        result = await state.sarvam.stt(
            clip, mode=mode, language_code=language, keyterms=keyterms, strict=exam_rules(candidate.exam).strict_mode
        )
    except SarvamError as err:
        # Sarvam can't be reached (or refused): the local engine's words are used instead (TASKS 5.4).
        heard = await (local_task or local()) if asr.local_engine(state.ml, language) is not None else None
        if heard is None:
            raise
        log.warning("Sarvam failed (%s); using local recognition for session %s", err.code, candidate.session.id)
        result = asr.as_stt_result(heard, heard.provider or "local")
        local_task = None  # its words are the transcript now, not a second opinion
    rules = exam_rules(candidate.exam)
    maths = mode == "dictation" and spoken_maths.applies(q.lang, rules.allow_formulas, rules.strict_mode)
    if maths:
        # Spoken maths is written with symbols ("v is equal to u plus a t" -> "v = u + at"). Done here, on the
        # server's own transcript, so the witnessed sentence and what the server recorded agree.
        result = result.model_copy(update={"text": spoken_maths.to_symbols(result.text)})
    analysis = analysis or await analysis_task
    await store.write_lock()  # the slow part (recognition) is done; keep the write short
    audio_hash = await _store_audio(state, store, candidate.session, data)  # the original, not the cleaned copy
    transcript = await store.add_transcript(
        candidate.session.id,
        kind=mode,
        audio_hash=audio_hash,
        text_enc=encrypt(key, result.text),
        seconds=analysis.seconds,
        voice_similarity=analysis.similarity,
        spoof_score=analysis.spoof,
        second_voice_seconds=analysis.second_voice,
        provider=result.provider,
    )
    if voice.Policy.of(state.settings).is_warning(analysis.similarity, analysis.spoof, analysis.second_voice):
        await _publish(state, store, candidate.session.id)  # the invigilator sees the warning at once
    second = local_task is not None and bool(result.text.strip())
    if second:
        # Finishes after this response (the local engine is slower than Sarvam), so the student never waits.
        task = asyncio.ensure_future(_second_opinion(state, key, transcript.id, result.text, local_task, maths))
        state.second_opinions[transcript.id] = task
        task.add_done_callback(lambda _: state.second_opinions.pop(transcript.id, None))
    return AttestedSttResult(**result.model_dump(), transcript_id=transcript.id, second_opinion=second)


async def _second_opinion(
    state, key, transcript_id: str, heard: str, local_task: asyncio.Future, maths: bool = False
) -> list[str]:
    other = await local_task
    if other is None:
        return []
    # Compare like with like: with spoken maths on, the local engine's words in symbols too.
    other_text = spoken_maths.to_symbols(other.text) if maths else other.text
    async with state.sessions() as db:
        await Store(db).set_second_opinion(transcript_id, encrypt(key, other_text))
    return asr.disagreements(heard, other_text)


@router.post("/stt/preview")
async def speech_preview(
    request: Request,
    candidate: CandidateDep,
    state: State,
    question: Annotated[int, Query(gt=0)] = 1,
) -> SttPreview:
    """Audit B4: the sentence so far, while the student is still speaking, so the words appear as they talk.
    Only shown: nothing is stored, no transcript is made, and it can't become part of the answer. The finished
    clip goes through /stt as before, and only that is written and witnessed."""
    if not state.settings.live_preview:
        raise ApiError(404, "Live preview is off on this server.")
    if candidate.session.submitted_at or candidate.session.paused_at:
        raise ApiError(409, "Not while the exam is paused or submitted.")
    rate_limit(state.preview_limiter, f"preview:{candidate.session.id}")
    data = await read_upload(request, MAX_CLIP_BYTES, "clip")
    if not data:
        raise ApiError(400, "Send the audio as an audio/wav body.")
    paper = exam_paper(candidate.exam)
    q = next((x for x in paper.questions if x.number == question), paper.questions[0])
    keyterms = [*q.terms, *(candidate.student.keyterms or [])]
    rules = exam_rules(candidate.exam)
    result = await state.sarvam.stt(
        data, mode="dictation", language_code=q.lang, keyterms=keyterms, strict=rules.strict_mode
    )
    if spoken_maths.applies(q.lang, rules.allow_formulas, rules.strict_mode):
        return SttPreview(text=spoken_maths.to_symbols(result.text))
    return SttPreview(text=result.text)


@router.get("/stt/{transcript_id}/second-opinion")
async def second_opinion(transcript_id: str, candidate: CandidateDep, store: StoreDep, state: State) -> SecondOpinion:
    """Words of this clip the local engine heard differently; waits for it to finish (TASKS 5.3)."""
    row = await store.transcript(candidate.session.id, transcript_id)
    if not row:
        raise ApiError(404, "Unknown transcript.")
    if task := state.second_opinions.get(transcript_id):
        try:
            words = await asyncio.wait_for(asyncio.shield(task), state.settings.second_opinion_wait_seconds)
        except TimeoutError:
            return SecondOpinion(ready=False, words=[])
        except Exception:  # the local engine failed on this clip: no second opinion, nothing to flag
            log.exception("second opinion failed for %s", transcript_id)
            return SecondOpinion(ready=False, words=[])
        return SecondOpinion(ready=True, words=words)
    if row.second_text_enc is None:
        return SecondOpinion(ready=False, words=[])
    key = state.vault.session(candidate.session)
    heard, other = (decrypt(key, x).decode("utf-8") for x in (row.text_enc, row.second_text_enc))
    return SecondOpinion(ready=True, words=asr.disagreements(heard, other))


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
        # The "formula …" command, or a dictated clip that is maths (written as symbols, not words).
        if not source or source.kind not in ("command", "dictation"):
            raise ApiError(400, "Unknown transcriptId for this session.")
        heard = decrypt(state.vault.session(candidate.session), source.text_enc).decode("utf-8")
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
            text_enc=encrypt(state.vault.session(candidate.session), result.latex),
            source_transcript_id=source.id,
        )
    return result


@router.post("/ai/unsure")
async def ai_unsure(body: UnsureRequest, candidate: CandidateDep, state: State) -> UnsureResult:
    rate_limit(state.ai_limiter, f"candidate:{candidate.session.id}")
    return UnsureResult(words=await state.ai.unsure_words(body.question, body.sentences))
