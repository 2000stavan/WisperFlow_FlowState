"""Speech output for everyone, and study mode (no exam: AI tidying is allowed here)."""

from typing import Literal

from fastapi import APIRouter, Request, Response

from ..deps import ApiError, State, StoreDep, client_ip, is_signed_in, rate_limit
from ..schemas import LANGUAGES, CleanupRequest, CleanupResult, Health, SpeechRequest, SttResult
from ..services.files import read_bytes, write_once
from ..services.hashing import sha256_hex

router = APIRouter(prefix="/api", tags=["public"])


@router.get("/health")
async def health(state: State) -> Health:
    return Health(ok=True, sarvam=state.sarvam.configured, backend="fastapi", models=state.ml.status())  # type: ignore[arg-type]


@router.post("/speech")
async def speech(body: SpeechRequest, request: Request, state: State, store: StoreDep) -> Response:
    """Text-to-speech with a disk cache. Anonymous use (study mode) is rate-limited by address."""
    if not await is_signed_in(request, store):
        rate_limit(state.public_limiter, f"speech:{client_ip(request)}")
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


@router.post("/study/stt")
async def study_stt(
    request: Request, state: State, lang: str = "unknown", mode: Literal["dictation", "command"] = "dictation"
) -> SttResult:
    rate_limit(state.public_limiter, f"study:{client_ip(request)}")
    if lang != "unknown" and lang not in LANGUAGES:
        raise ApiError(400, "Unknown language.")
    data = await request.body()
    if not data:
        raise ApiError(400, "Send the audio as an audio/wav body.")
    return await state.sarvam.stt(data, mode=mode, language_code=lang, keyterms=[])


@router.post("/study/cleanup")
async def study_cleanup(body: CleanupRequest, request: Request, state: State) -> CleanupResult:
    rate_limit(state.public_limiter, f"study:{client_ip(request)}")
    return CleanupResult(text=await state.ai.cleanup(body.text, body.language))
