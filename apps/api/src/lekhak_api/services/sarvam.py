"""Sarvam AI: speech-to-text (saaras:v4), text-to-speech (bulbul), chat (sarvam-105b) and Document AI."""

import asyncio
import base64
import json
import re
import time
from typing import Any, Protocol, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from ..schemas import SttResult, TranscriptWord

BASE = "https://api.sarvam.ai"
T = TypeVar("T", bound=BaseModel)


class SarvamError(Exception):
    def __init__(self, message: str, status: int, code: str = "sarvam_error"):
        super().__init__(message)
        self.status = status
        self.code = code


class Sarvam(Protocol):
    """What the rest of the app needs from Sarvam. Tests swap in a fake."""

    @property
    def configured(self) -> bool: ...

    async def stt(
        self, audio: bytes, *, mode: str, language_code: str, keyterms: list[str], strict: bool = False
    ) -> SttResult: ...

    async def tts(self, text: str, language_code: str, *, pace: float = 1.0, speaker: str | None = None) -> bytes: ...

    async def chat_json(
        self, name: str, schema: dict[str, Any], messages: list[dict[str, str]], model: type[T], max_tokens: int = 800
    ) -> T: ...

    async def parse_document(
        self, data: bytes, content_type: str, file_name: str, language: str | None = None
    ) -> str: ...

    async def translate(self, text: str, source: str, target: str) -> str: ...


class SarvamClient:
    def __init__(
        self,
        api_key: str | None,
        *,
        llm_model: str,
        tts_model: str,
        tts_speaker: str,
        dictation_mode: str,
        http: httpx.AsyncClient | None = None,
    ):
        self._key = api_key
        self._llm_model = llm_model
        self._tts_model = tts_model
        self._tts_speaker = tts_speaker
        self._dictation_mode = (
            dictation_mode if dictation_mode in {"transcribe", "verbatim", "codemix", "translit"} else "verbatim"
        )
        self._http = http or httpx.AsyncClient(base_url=BASE, timeout=httpx.Timeout(30.0))

    @property
    def configured(self) -> bool:
        return bool(self._key)

    async def aclose(self) -> None:
        await self._http.aclose()

    async def _call(self, method: str, path: str, *, seconds: float = 30.0, **kwargs: Any) -> httpx.Response:
        if not self._key:
            raise SarvamError(
                "The Sarvam key is not set: put SARVAM_API_KEY in .env (see .env.example) and restart",
                503,
                "not_configured",
            )
        headers = {"api-subscription-key": self._key, **kwargs.pop("headers", {})}
        try:
            response = await self._http.request(method, path, headers=headers, timeout=seconds, **kwargs)
        except httpx.HTTPError as err:
            raise SarvamError(f"Could not reach Sarvam: {err}", 502, "unreachable") from err
        if response.is_error:
            try:
                error = response.json().get("error", {})
            except ValueError:
                error = {}
            status = response.status_code if response.status_code in (402, 429) else 502
            raise SarvamError(
                error.get("message") or f"Sarvam returned HTTP {response.status_code}",
                status,
                error.get("code") or "failed",
            )
        return response

    async def stt(
        self, audio: bytes, *, mode: str, language_code: str, keyterms: list[str], strict: bool = False
    ) -> SttResult:
        sarvam_mode = "transcribe" if mode == "command" else ("verbatim" if strict else self._dictation_mode)
        data = {
            "model": "saaras:v4",
            "mode": sarvam_mode,
            "language_code": language_code or "unknown",
            "timestamp_granularity": "word",
        }
        terms = list(dict.fromkeys(t.strip()[:64] for t in keyterms if t.strip()))[:50]
        if terms:
            data["keyterms"] = json.dumps(terms, ensure_ascii=False)
        response = await self._call(
            "POST", "/speech-to-text", data=data, files={"file": ("segment.wav", audio, "audio/wav")}, seconds=25.0
        )
        body = response.json()
        return SttResult(
            text=body.get("transcript") or "",
            words=[
                TranscriptWord(w=w["text"], conf=None, start=w.get("start"), end=w.get("end"))
                for w in body.get("words") or []
            ],
            language_code=body.get("language_code"),
            provider="sarvam:saaras:v4",
        )

    async def tts(self, text: str, language_code: str, *, pace: float = 1.0, speaker: str | None = None) -> bytes:
        response = await self._call(
            "POST",
            "/text-to-speech",
            json={
                "text": text,
                "language_code": language_code,
                "model": self._tts_model,
                "speaker": speaker or self._tts_speaker,
                "output_audio_codec": "mp3",
                # bulbul:v3 accepts 0.5 to 2.0 (checked against the live API).
                "pace": min(2.0, max(0.5, pace)),
            },
        )
        audios = response.json().get("audios") or []
        if not audios:
            raise SarvamError("Sarvam returned no audio", 502)
        return b"".join(base64.b64decode(a) for a in audios)

    async def chat_json(
        self, name: str, schema: dict[str, Any], messages: list[dict[str, str]], model: type[T], max_tokens: int = 800
    ) -> T:
        last_error: Exception | None = None
        for _ in range(2):
            response = await self._call(
                "POST",
                "/v2/chat/completions",
                seconds=45.0,
                json={
                    "model": self._llm_model,
                    "temperature": 0,
                    "max_tokens": max_tokens,
                    "reasoning_effort": "low",
                    "response_format": {
                        "type": "json_schema",
                        "json_schema": {"name": name, "strict": True, "schema": schema},
                    },
                    "messages": messages,
                },
            )
            content = ((response.json().get("choices") or [{}])[0].get("message") or {}).get("content") or ""
            content = re.sub(r"<think>[\s\S]*?</think>", "", content)
            content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content.strip())
            try:
                return model.model_validate(json.loads(content))
            except (ValueError, ValidationError) as err:
                last_error = err
        raise SarvamError(f"The AI returned an unusable answer: {last_error}", 502, "bad_ai_output")

    async def translate(self, text: str, source: str, target: str) -> str:
        """Lesson mode: text from one of our languages into another, with Sarvam's Mayura model (it kept
        "emperors" right where sarvam-translate:v1 said "empresses"). Up to 900 characters per request, split at
        sentence ends."""
        if not text.strip() or source == target:
            return text
        pieces: list[str] = []
        current = ""
        for sentence in re.split(r"(?<=[.!?।])\s+", text.strip()):
            if current and len(current) + len(sentence) + 1 > 900:
                pieces.append(current)
                current = sentence
            else:
                current = f"{current} {sentence}".strip()
            while len(current) > 900:
                pieces.append(current[:900])
                current = current[900:]
        if current:
            pieces.append(current)
        out = []
        for piece in pieces:
            response = await self._call(
                "POST",
                "/translate",
                json={
                    "input": piece,
                    "source_language_code": source,
                    "target_language_code": target,
                    "model": "mayura:v1",
                },
            )
            translated = str(response.json().get("translated_text") or "").strip()
            if not translated:
                raise SarvamError("Sarvam returned no translation", 502)
            out.append(translated)
        return " ".join(out)

    async def parse_document(self, data: bytes, content_type: str, file_name: str, language: str | None = None) -> str:
        form = {"output_format": "md", "content_type": "mixed"}
        if language:
            form["language"] = language
        created = (
            await self._call(
                "POST", "/doc-ai/v1/job/parse", data=form, files={"file": (file_name, data, content_type)}, seconds=60.0
            )
        ).json()
        job_id = created.get("job_id")
        if not job_id:
            raise SarvamError("Sarvam Vision did not start a job", 502)

        started = time.monotonic()
        while True:
            await asyncio.sleep(2)
            status = (await self._call("GET", f"/doc-ai/v1/job/{job_id}/status")).json()
            state = str(status.get("status") or status.get("job_state") or "").lower()
            if state in ("completed", "partially_completed"):
                break
            if state in ("failed", "rejected"):
                raise SarvamError(
                    f"Sarvam Vision could not read the file: {status.get('error_message') or state}", 422, "unreadable"
                )
            if time.monotonic() - started > 180:
                raise SarvamError("Sarvam Vision took too long", 504, "timeout")

        results = (await self._call("GET", f"/doc-ai/v1/job/{job_id}/results")).json()
        text = "\n".join(collect_text(results)).strip()
        if not text:
            raise SarvamError("No text was found in the file", 422, "empty")
        return text


def collect_text(value: Any) -> list[str]:
    """Every text block in a Document AI result, in reading order."""
    if isinstance(value, list):
        return [t for v in value for t in collect_text(v)]
    if isinstance(value, dict):
        for key in ("markdown", "md", "content"):
            if isinstance(value.get(key), str) and value[key].strip():
                return [value[key]]
        own = [value["text"]] if isinstance(value.get("text"), str) and value["text"].strip() else []
        return own + [t for k, v in value.items() if k != "text" for t in collect_text(v)]
    return []
