"""Audio retention (TASKS 8.1): delete candidates' recordings a set number of days after an exam closes.

Verification never needs the audio (it replays the witness, transcripts and hashes), so deleting it
leaves every check intact; the review page then says the recording was deleted, and when. Every
deletion is written to the teacher's deletion log.
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import select

from ..models import AudioClipRow, DeletionRow, ExamRow, ExamSessionRow
from ..security import now_iso, parse_iso

log = logging.getLogger("lekhak.retention")


def _unlink(paths: list[str]) -> None:
    for path in paths:
        Path(path).unlink(missing_ok=True)


def due(exam: ExamRow, now: datetime) -> bool:
    if exam.audio_retention_days is None or exam.status != "closed" or not exam.closed_at:
        return False
    return parse_iso(exam.closed_at) + timedelta(days=exam.audio_retention_days) <= now


async def delete_session_audio(db, session_ids: list[str], stamp: str) -> tuple[int, int]:
    """Deletes the audio files of these sessions and marks their rows. Returns (clips, bytes)."""
    if not session_ids:
        return 0, 0
    rows = (
        await db.scalars(
            select(AudioClipRow).where(AudioClipRow.session_id.in_(session_ids), AudioClipRow.deleted_at.is_(None))
        )
    ).all()
    await asyncio.to_thread(_unlink, [r.file for r in rows])
    for r in rows:
        r.deleted_at = stamp
    return len(rows), sum(r.bytes for r in rows)


async def purge_expired_audio(state, now: datetime | None = None) -> int:
    """One pass: deletes the audio of every exam whose retention period is over. Returns clips deleted."""
    now = now or datetime.now(UTC)
    total = 0
    async with state.sessions() as db:
        exams = (await db.scalars(select(ExamRow).where(ExamRow.audio_retention_days.is_not(None)))).all()
        for exam in exams:
            if not due(exam, now):
                continue
            session_ids = list(await db.scalars(select(ExamSessionRow.id).where(ExamSessionRow.exam_id == exam.id)))
            stamp = now_iso()
            clips, size = await delete_session_audio(db, session_ids, stamp)
            if clips:
                db.add(
                    DeletionRow(
                        teacher_id=exam.teacher_id,
                        exam_id=exam.id,
                        exam_title=exam.title,
                        what="audio",
                        reason="retention",
                        items=clips,
                        bytes=size,
                        at=stamp,
                    )
                )
                log.info(
                    "Deleted %d audio clips of exam %s (retention %d days)", clips, exam.id, exam.audio_retention_days
                )
                total += clips
        await db.commit()
    return total


async def retention_loop(state, every_seconds: float = 3600) -> None:
    while True:
        try:
            await purge_expired_audio(state)
        except asyncio.CancelledError:
            raise
        except Exception:  # keep going; try again next time
            log.exception("Retention pass failed")
        await asyncio.sleep(every_seconds)
