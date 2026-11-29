"""Submitting an exam, by the candidate or by the server at the deadline (TASKS 7.5)."""

import asyncio
import logging
from datetime import UTC, datetime

from sqlalchemy import select

from ..models import ExamRow, ExamSessionRow, StudentRow
from ..schemas import AnswerDocument, LogEntry, SealedSubmission, VerifyRequest
from ..security import encrypt_json, now_iso
from . import voice, witness
from .seals import seal_submission
from .sessions import document_of, document_stats, live_status
from .store import Store, exam_paper, exam_rules
from .timing import effective_deadline
from .witness import LATE_GRACE

log = logging.getLogger("lekhak.submit")


async def finalise(
    state,
    store: Store,
    session: ExamSessionRow,
    exam: ExamRow,
    student: StudentRow,
    document: AnswerDocument,
    *,
    chain: list[LogEntry] | None,
    by: str,
) -> SealedSubmission:
    """Verifies against the witness, stores the final answer, seals it and tells the invigilator."""
    await store.write_lock()
    final = document.model_copy(update={"submitted": True})
    verify = await witness.verify(
        store,
        session.id,
        VerifyRequest(document=final, chain=chain),
        key=state.vault.session(session),
        allow_keyboard=exam_rules(exam).allow_keyboard,
        policy=voice.Policy.of(state.settings),
        options=witness.paper_options(exam_paper(exam)),
        allow_scribe=exam_rules(exam).scribe_assist,
    )
    session.snapshot_enc = encrypt_json(state.vault.session(session), final.wire())
    session.questions_answered, session.words = document_stats(final)
    session.submitted_at = now_iso()
    session.submitted_by = by
    session.paused_at = None
    session.verify = verify.wire()
    sealed = seal_submission(state.signer, session, exam, student, final, await store.records(session.id))
    session.sealed = sealed.wire()
    await store.commit()
    message = await live_status(store, session.id, voice.Policy.of(state.settings))
    if message:
        state.live.publish(*message)
    return sealed


async def submit_overdue(state, now: datetime | None = None) -> int:
    """Submits every session whose time (plus the grace period) is over, from its last saved answer.

    For candidates whose laptop closed or lost its connection: their answer is what the server last
    saw (the latest autosave), checked against the witness like any other submission.
    """
    now = now or datetime.now(UTC)
    done = 0
    async with state.sessions() as db:
        store = Store(db)
        rows = (await db.scalars(select(ExamSessionRow).where(ExamSessionRow.submitted_at.is_(None)))).all()
        for session in rows:
            if session.paused_at or effective_deadline(session, now) + LATE_GRACE > now:
                continue
            exam = await store.exam(session.exam_id)
            student = await db.get(StudentRow, session.student_id)
            if not exam or not student:
                continue
            document = document_of(state.vault.session(session), session) or AnswerDocument.model_validate(
                {
                    "sessionId": session.id,
                    "paperId": exam.paper_snapshot["id"],
                    "currentQuestion": 1,
                    "submitted": False,
                    "answers": [],
                }
            )
            await finalise(state, store, session, exam, student, document, chain=None, by="server")
            log.info("Submitted session %s at the deadline (server)", session.id)
            done += 1
    return done


async def auto_submit_loop(state, every_seconds: float = 30) -> None:
    while True:
        try:
            await submit_overdue(state)
        except asyncio.CancelledError:
            raise
        except Exception:  # keep going; one bad session must not stop the rest
            log.exception("Auto-submit pass failed")
        await asyncio.sleep(every_seconds)
