"""Speech output for everyone, and study mode (no exam: AI tidying is allowed here)."""

from typing import Literal

from fastapi import APIRouter, Request, Response

from ..deps import (
    CANDIDATE_COOKIE,
    MAX_CLIP_BYTES,
    TEACHER_COOKIE,
    ApiError,
    State,
    StoreDep,
    client_ip,
    is_signed_in,
    rate_limit,
    read_upload,
)
from ..schemas import (
    LANGUAGES,
    CleanupRequest,
    CleanupResult,
    Health,
    PublicKey,
    RetiredKey,
    SealCheck,
    SealCheckRequest,
    SpeechRequest,
    SttResult,
)
from ..services.files import read_bytes, write_once
from ..services.hashing import sha256_hex
from ..services.seals import check_seal
from ..services.signing import b64u

router = APIRouter(prefix="/api", tags=["public"])


@router.get("/health")
async def health(state: State) -> Health:
    return Health(ok=True, sarvam=state.sarvam.configured, backend="fastapi", models=state.ml.status())  # type: ignore[arg-type]


@router.post("/speech")
async def speech(body: SpeechRequest, request: Request, state: State, store: StoreDep) -> Response:
    """Text-to-speech with a disk cache. Anonymous use (study mode) is rate-limited by address."""
    if not await is_signed_in(request, store):
        rate_limit(state.public_limiter, f"speech:{client_ip(request)}")
    else:  # signed in: limited per sign-in (hashed), so one account can't spend the speech budget
        cookie = request.cookies.get(CANDIDATE_COOKIE) or request.cookies.get(TEACHER_COOKIE) or ""
        rate_limit(state.speech_limiter, f"speech:{sha256_hex(cookie)}")
    settings = state.settings
    speaker = body.speaker or settings.sarvam_tts_speaker
    pace = body.pace or 1.0
    # The cache key names everything that changes the audio, so a faster or different voice is never served stale.
    key = sha256_hex(f"{settings.sarvam_tts_model}|{speaker}|{pace:g}|{body.language}|{body.text}")
    file = settings.data_dir / "tts-cache" / f"{key}.mp3"
    audio = await read_bytes(file)
    if audio is None:
        audio = await state.sarvam.tts(body.text, body.language, pace=pace, speaker=speaker)
        await write_once(file, audio)
    return Response(audio, media_type="audio/mpeg", headers={"cache-control": "private, max-age=86400"})


async def _not_in_an_exam(request: Request, store, what: str = "Study mode") -> None:
    """Study mode (with its AI tidying) is closed to a student sitting an exam that is still running (A4)."""
    token = request.cookies.get(CANDIDATE_COOKIE)
    session_id = await store.resolve_token("candidate", token) if token else None
    session = await store.session(session_id) if session_id else None
    exam = await store.exam(session.exam_id) if session else None
    if session and exam and not session.submitted_at and exam.status == "open":
        raise ApiError(403, f"{what} is closed while you are taking an exam.")


@router.post("/study/stt")
async def study_stt(
    request: Request,
    state: State,
    store: StoreDep,
    lang: str = "unknown",
    mode: Literal["dictation", "command"] = "dictation",
) -> SttResult:
    rate_limit(state.public_limiter, f"study:{client_ip(request)}")
    await _not_in_an_exam(request, store)
    if lang != "unknown" and lang not in LANGUAGES:
        raise ApiError(400, "Unknown language.")
    data = await read_upload(request, MAX_CLIP_BYTES, "clip")
    if not data:
        raise ApiError(400, "Send the audio as an audio/wav body.")
    return await state.sarvam.stt(data, mode=mode, language_code=lang, keyterms=[])


@router.post("/study/cleanup")
async def study_cleanup(body: CleanupRequest, request: Request, state: State, store: StoreDep) -> CleanupResult:
    rate_limit(state.public_limiter, f"study:{client_ip(request)}")
    await _not_in_an_exam(request, store)
    return CleanupResult(text=await state.ai.cleanup(body.text, body.language))


@router.get("/public-key")
async def public_key(state: State) -> PublicKey:
    """The key that signs receipts and answer sheets (TASKS 6.1); anyone may check signatures with it."""
    return PublicKey(
        algorithm="Ed25519",
        key_id=state.signer.key_id,
        public_key=state.signer.public_key,
        previous=[RetiredKey(key_id=k, public_key=b64u(raw)) for k, raw in state.signer.retired.items()],
    )


@router.post("/verify-seal")
async def verify_seal(body: SealCheckRequest, request: Request, state: State, store: StoreDep) -> SealCheck:
    """The public verify page (TASKS 6.4): is a printed answer sheet's code genuine and on record?"""
    rate_limit(state.public_limiter, f"seal:{client_ip(request)}")
    return await check_seal(state.signer, store, body.payload)
