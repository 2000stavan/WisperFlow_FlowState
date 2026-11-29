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


#: The clock starts when the student starts, but never later than this after joining, so set-up (consent,
#: voiceprint, microphone) can't be stretched to gain time.
CLOCK_START_GRACE = timedelta(minutes=10)


def start_clock(session: ExamSessionRow, now: datetime | None = None) -> bool:
    """Starts the exam time when the student starts writing, not when they joined (audit B2).

    The deadline (and any extra time already given) moves forward by the time spent on set-up, capped
    at CLOCK_START_GRACE. Returns True the first time only.
    """
    if session.clock_started_at or session.submitted_at:
        return False
    now = now or datetime.now(UTC)
    joined = parse_iso(session.started_at)
    start = min(now, joined + CLOCK_START_GRACE)
    if start > joined:
        session.deadline = iso(parse_iso(session.deadline) + (start - joined))
    session.clock_started_at = iso(start)
    return True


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
