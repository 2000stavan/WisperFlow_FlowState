"""A candidate's clock: pause, resume and extra time from the invigilator (TASKS 7.1).

The stored deadline moves only on resume (by the length of the pause) or on extra time. While a
candidate is paused, their effective deadline keeps sliding forward, so the pause never costs time.
"""

from datetime import UTC, datetime, timedelta

from ..models import ExamSessionRow
from ..security import now_iso, parse_iso


def iso(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def effective_deadline(session: ExamSessionRow, now: datetime | None = None) -> datetime:
    deadline = parse_iso(session.deadline)
    if session.paused_at:
        deadline += (now or datetime.now(UTC)) - parse_iso(session.paused_at)
    return deadline


def deadline_iso(session: ExamSessionRow) -> str:
    return iso(effective_deadline(session))


class TimerError(ValueError):
    pass


def change_timer(session: ExamSessionRow, action: str, minutes: int | None) -> dict:
    """Applies one invigilator change and returns the event recorded for it."""
    if session.submitted_at:
        raise TimerError("This candidate has already submitted.")
    at = now_iso()
    if action == "pause":
        if session.paused_at:
            raise TimerError("Already paused.")
        session.paused_at = at
    elif action == "resume":
        if not session.paused_at:
            raise TimerError("Not paused.")
        session.deadline = deadline_iso(session)
        session.paused_at = None
    elif action == "extend":
        if not minutes:
            raise TimerError("Say how many minutes to add.")
        session.deadline = iso(parse_iso(session.deadline) + timedelta(minutes=minutes))
    else:
        raise TimerError("Unknown timer action.")
    event = {"at": at, "action": action, "minutes": minutes if action == "extend" else None}
    session.timer_log = [*(session.timer_log or []), event]
    return event
