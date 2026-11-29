"""Shared app state, request dependencies, errors and auth."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .config import Settings
from .ml.manager import ModelManager
from .models import ExamRow, ExamSessionRow, StudentRow, TeacherRow
from .services.ai import Ai
from .services.keys import Vault
from .services.live import Coalescer, LiveHub, RateLimiter
from .services.sarvam import Sarvam
from .services.signing import Signer
from .services.store import Store

TEACHER_COOKIE = "lekhak_teacher"
CANDIDATE_COOKIE = "lekhak_candidate"
TEACHER_TTL_HOURS = 24 * 14
CANDIDATE_TTL_HOURS = 24


class ApiError(Exception):
    """An error the web app shows to the user: {"error": message} with this status."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


@dataclass
class AppState:
    settings: Settings
    sessions: async_sessionmaker[AsyncSession]
    sarvam: Sarvam
    ai: Ai
    ml: ModelManager
    signer: Signer
    #: Data keys per session and student, wrapped by the master key (TASKS 8.2).
    vault: Vault
    live: LiveHub = field(default_factory=LiveHub)
    #: One live update per student per half second on the busiest routes (audit B10).
    live_batch: Coalescer = field(default_factory=Coalescer)
    ai_limiter: RateLimiter = field(default_factory=lambda: RateLimiter(60, 60))
    public_limiter: RateLimiter = field(default_factory=lambda: RateLimiter(30, 60))
    #: Speech-to-text per exam session: dictation makes a clip every few seconds; this stops a script, not a student.
    stt_limiter: RateLimiter = field(default_factory=lambda: RateLimiter(120, 60))
    #: Live previews (audit B4): at most one every 2 seconds per student, on average.
    preview_limiter: RateLimiter = field(default_factory=lambda: RateLimiter(30, 60))
    #: Text-to-speech for signed-in users (students and teachers), per sign-in.
    speech_limiter: RateLimiter = field(default_factory=lambda: RateLimiter(120, 60))
    #: Joining: a whole exam hall often reaches the server from one address (school network), so the limit is
    #: per seat (address, code, roll number), with a much higher ceiling per address against code guessing.
    join_seat_limiter: RateLimiter = field(default_factory=lambda: RateLimiter(10, 60))
    join_address_limiter: RateLimiter = field(default_factory=lambda: RateLimiter(600, 60))
    background: set[asyncio.Task] = field(default_factory=set)
    #: transcript id -> the local engine's check of that clip, while it runs (TASKS 5.3)
    second_opinions: dict[str, asyncio.Task] = field(default_factory=dict)

    def spawn(self, coroutine) -> None:
        """Run work after the response, keeping a reference so it isn't garbage-collected."""
        task = asyncio.create_task(coroutine)
        self.background.add(task)
        task.add_done_callback(self.background.discard)


def get_state(request: Request) -> AppState:
    return request.app.state.lekhak


State = Annotated[AppState, Depends(get_state)]


async def get_store(state: State) -> AsyncIterator[Store]:
    async with state.sessions() as session:
        yield Store(session)


StoreDep = Annotated[Store, Depends(get_store)]


def cookie_options(settings: Settings, hours: int) -> dict:
    return {
        "httponly": True,
        "samesite": "lax",
        "secure": settings.secure_cookies,
        "path": "/",
        "max_age": hours * 3600,
    }


#: Upload caps. A dictated clip is cut at 25 s in the browser (about 0.8 MB of 16 kHz WAV); 2 MB is about 60 s.
MAX_CLIP_BYTES = 2 * 1024 * 1024
#: The voiceprint recording is 30 s (about 1 MB); 4 MB is about 2 minutes.
MAX_ENROL_BYTES = 4 * 1024 * 1024
#: A scanned question paper (PDF or photo).
MAX_IMPORT_BYTES = 20 * 1024 * 1024


async def read_upload(request: Request, max_bytes: int, what: str = "recording") -> bytes:
    """The request body, refused with 413 as soon as it passes `max_bytes` (never read whole into memory first)."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > max_bytes:
        raise ApiError(413, f"That {what} is too large (limit {max_bytes // (1024 * 1024)} MB).")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > max_bytes:
            raise ApiError(413, f"That {what} is too large (limit {max_bytes // (1024 * 1024)} MB).")
    return bytes(body)


def rate_limit(limiter: RateLimiter, key: str) -> None:
    if not limiter.allow(key):
        raise ApiError(429, "Too many requests. Wait a minute and try again.")


def client_ip(request: Request) -> str:
    """The client's address for rate limits. Never read X-Forwarded-For here: anyone can send it. Behind a
    reverse proxy, uvicorn's --proxy-headers puts the real address in request.client, and only for requests
    from FORWARDED_ALLOW_IPS (the proxy)."""
    return request.client.host if request.client else "unknown"


async def current_teacher(request: Request, store: StoreDep) -> TeacherRow:
    token = request.cookies.get(TEACHER_COOKIE)
    teacher_id = await store.resolve_token("teacher", token) if token else None
    teacher = await store.teacher(teacher_id) if teacher_id else None
    if not teacher:
        raise ApiError(401, "Please sign in.")
    return teacher


@dataclass
class Candidate:
    session: ExamSessionRow
    exam: ExamRow
    student: StudentRow


async def current_candidate(request: Request, store: StoreDep) -> Candidate:
    token = request.cookies.get(CANDIDATE_COOKIE)
    session_id = await store.resolve_token("candidate", token) if token else None
    session = await store.session(session_id) if session_id else None
    exam = await store.exam(session.exam_id) if session else None
    student = await store.student(exam.teacher_id, session.student_id) if session and exam else None
    if not (session and exam and student):
        raise ApiError(401, "Join the exam with your code first.")
    return Candidate(session=session, exam=exam, student=student)


TeacherDep = Annotated[TeacherRow, Depends(current_teacher)]
CandidateDep = Annotated[Candidate, Depends(current_candidate)]


async def is_signed_in(request: Request, store: Store) -> bool:
    for kind, cookie in (("teacher", TEACHER_COOKIE), ("candidate", CANDIDATE_COOKIE)):
        token = request.cookies.get(cookie)
        if token and await store.resolve_token(kind, token):
            return True
    return False
