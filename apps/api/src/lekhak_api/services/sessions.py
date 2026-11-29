"""Exam-session views shared by the teacher and candidate routers."""

import base64
import hashlib
import hmac
from datetime import UTC, datetime

from ..ml.manager import ModelManager
from ..models import ExamRow, ExamSessionRow, StudentRow
from ..schemas import (
    AnswerDocument,
    CandidateExam,
    CandidateSession,
    CandidateStatus,
    CandidateStudent,
    LiveCandidate,
    SpeechSettings,
    VerifyResult,
)
from ..security import decrypt_json, now_iso
from .keys import DataKey
from .store import Store, exam_paper, exam_rules, record_model
from .timing import deadline_iso, effective_deadline
from .voice import Policy, count_warnings, setup_for


def document_of(key: "bytes | DataKey", row: ExamSessionRow) -> AnswerDocument | None:
    return AnswerDocument.model_validate(decrypt_json(key, row.snapshot_enc)) if row.snapshot_enc else None


def document_stats(doc: AnswerDocument) -> tuple[int, int]:
    answered = sum(1 for a in doc.answers if any(p.sentences for p in a.paragraphs))
    words = sum(len(s.text.split()) for s in doc.sentences() if s.kind == "text")
    return answered, words


async def candidate_status(
    store: Store, session: ExamSessionRow, student: StudentRow, policy: Policy
) -> CandidateStatus:
    verify = VerifyResult.model_validate(session.verify) if session.verify else None
    if session.submitted_at:
        state = "submitted"
    elif datetime.now(UTC) > effective_deadline(session):
        state = "time_over"
    else:
        state = "writing"
    return CandidateStatus(
        session_id=session.id,
        student_name=student.name,
        roll_number=student.roll_number,
        state=state,
        paused=bool(session.paused_at) and not session.submitted_at,
        submitted_by=session.submitted_by,
        questions_answered=session.questions_answered,
        words=session.words,
        entries=await store.count_entries(session.id),
        integrity_events=await store.count_screen_exits(session.id),
        last_activity_at=session.last_activity_at,
        started_at=session.started_at,
        deadline=deadline_iso(session),
        verified=verify.ok if verify else None,
        voice_warnings=count_warnings(await store.transcripts(session.id), policy),
        joins=session.joins or 1,
        last_seen_at=session.last_seen_at,
        unsynced=session.unsynced or 0,
    )


async def live_status(store: Store, session_id: str, policy: Policy) -> tuple[str, dict] | None:
    """The exam id and the live message for one candidate, ready to publish."""
    session = await store.session(session_id)
    exam = await store.exam(session.exam_id) if session else None
    student = await store.student(exam.teacher_id, session.student_id) if session and exam else None
    if not (session and exam and student):
        return None
    await store.db.refresh(session)
    return exam.id, LiveCandidate(candidate=await candidate_status(store, session, student, policy)).wire()


def browser_key(key: "bytes | DataKey", session_id: str) -> str:
    """The key for the browser's own copy (TASKS 8.3): derived from the session's data key, so it is
    the same on every load and useless for anything else (it can't open server data)."""
    secret = key.key if isinstance(key, DataKey) else key
    digest = hmac.new(secret, f"lekhak-browser-copy|{session_id}".encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


async def candidate_session(
    key: "bytes | DataKey", store: Store, session: ExamSessionRow, exam: ExamRow, student: StudentRow, ml: ModelManager
) -> CandidateSession:
    return CandidateSession(
        session_id=session.id,
        exam=CandidateExam(id=exam.id, title=exam.title, rules=exam_rules(exam), status=exam.status),  # type: ignore[arg-type]
        paper=exam_paper(exam),
        student=CandidateStudent(
            name=student.name,
            roll_number=student.roll_number,
            language=student.language,  # type: ignore[arg-type]
            keyterms=list(student.keyterms or []),
        ),
        started_at=session.started_at,
        deadline=deadline_iso(session),
        server_time=now_iso(),
        submitted_at=session.submitted_at,
        paused=bool(session.paused_at),
        document=document_of(key, session),
        chain=[record_model(r) for r in await store.records(session.id)],
        voice=setup_for(ml, student),
        speech=speech_settings(student),
        local_key=browser_key(key, session.id),
        clock_started_at=session.clock_started_at,
    )


def speech_settings(student: StudentRow) -> SpeechSettings:
    return SpeechSettings(
        pace=student.tts_pace or 1.0,
        speaker=student.tts_speaker,
        verbosity=student.verbosity or "normal",  # type: ignore[arg-type]
    )
