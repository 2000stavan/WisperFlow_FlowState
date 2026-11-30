from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from pydantic import BaseModel

from lekhak_api.config import Settings
from lekhak_api.main import create_app
from lekhak_api.schemas import SttResult


class FakeSarvam:
    """Stands in for Sarvam: no network, configurable AI replies."""

    def __init__(self, chat_reply: Any = None, document_text: str = "Q1. What is photosynthesis? (2 marks)"):
        self.chat_reply = chat_reply or {}
        self.document_text = document_text
        #: What the fake recogniser "hears" next.
        self.stt_text = "hello"
        #: Set to make speech-to-text fail, as when Sarvam can't be reached.
        self.stt_error: Exception | None = None
        self.calls: list[str] = []

    @property
    def configured(self) -> bool:
        return True

    async def stt(
        self, audio: bytes, *, mode: str, language_code: str, keyterms: list[str], strict: bool = False
    ) -> SttResult:
        self.calls.append(f"stt:{mode}:{language_code}:{','.join(keyterms)}")
        if self.stt_error:
            raise self.stt_error
        return SttResult(text=self.stt_text, words=[], language_code="en-IN", provider="fake")

    async def tts(self, text: str, language_code: str, *, pace: float = 1.0, speaker: str | None = None) -> bytes:
        self.calls.append(f"tts:{pace}:{speaker}")
        return f"mp3:{pace}:{speaker}:{text}".encode()

    async def chat_json(self, name: str, schema: dict, messages: list, model: type[BaseModel], max_tokens: int = 800):
        self.calls.append(f"chat:{name}")
        reply = self.chat_reply(name) if callable(self.chat_reply) else self.chat_reply
        return model.model_validate(reply)

    async def translate(self, text: str, source: str, target: str) -> str:
        self.calls.append(f"translate:{source}:{target}")
        return f"[{target}] {text}" if text.strip() else text

    async def parse_document(self, data: bytes, content_type: str, file_name: str, language: str | None = None) -> str:
        self.calls.append("parse_document")
        return self.document_text


@pytest.fixture
def settings(tmp_path) -> Settings:
    """Isolated settings: temp data directory, no .env, so tests never touch real data or keys."""
    return Settings(
        data_dir=tmp_path,
        sarvam_api_key=None,
        _env_file=None,
        web_dist=tmp_path / "no-web",
        ml_models="",
        auto_submit_seconds=0,
        retention_seconds=0,
    )


@asynccontextmanager
async def running(app: FastAPI) -> AsyncIterator[None]:
    async with app.router.lifespan_context(app):
        yield


def make_client(app: FastAPI) -> httpx.AsyncClient:
    """A browser stand-in: like the web app, it repeats the CSRF cookie in a header on changes (TASKS 8.5)."""
    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")

    async def add_csrf(request: httpx.Request) -> None:
        token = client.cookies.get("lekhak_csrf")
        if token and request.method not in ("GET", "HEAD", "OPTIONS"):
            request.headers["x-csrf-token"] = token

    client.event_hooks["request"] = [add_csrf]
    return client


@pytest.fixture
def sarvam() -> FakeSarvam:
    return FakeSarvam()


@pytest.fixture
async def app(settings: Settings, sarvam: FakeSarvam) -> AsyncIterator[FastAPI]:
    application = create_app(settings, sarvam=sarvam)
    async with running(application):
        yield application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with make_client(app) as c:
        yield c


@pytest.fixture
def new_client(app: FastAPI) -> Callable[[], httpx.AsyncClient]:
    """A fresh browser (its own cookies): one for the teacher, one per student."""
    return lambda: make_client(app)
