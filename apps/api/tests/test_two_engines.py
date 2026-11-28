"""Phase 5 on the server: the local engine's second opinion (5.3), offline recognition (5.4), commands
matched by meaning (5.5) and the answer's words as hints for command clips (5.7)."""

import asyncio

import numpy as np
import pytest
from fastapi import FastAPI

from lekhak_api.ml.audio import encode_wav
from lekhak_api.ml.whisper import LocalTranscript, LocalWord
from lekhak_api.models import TranscriptRow
from lekhak_api.schemas import CommandRequest
from lekhak_api.services import asr
from lekhak_api.services.ai import OFFLINE_COMMANDS, Ai
from lekhak_api.services.hashing import sha256_hex
from lekhak_api.services.sarvam import SarvamError
from tests.conftest import FakeSarvam
from tests.test_attestation import sitting
from tests.test_exam_flow import REQUEST, _reply, speak


def clip(seconds: float = 1.0) -> bytes:
    return encode_wav(np.zeros(int(16000 * seconds), np.float32))


class FakeWhisper:
    """Hears `text`; slow on purpose so the second opinion really arrives after the reply."""

    provider = "local:faster-whisper:fake"

    def __init__(self, text: str, delay: float = 0.2):
        self.text, self.delay = text, delay
        self.calls: list[tuple[str | None, list[str]]] = []

    def transcribe(self, audio, language, hints=None) -> LocalTranscript:
        import time

        time.sleep(self.delay)
        self.calls.append((language, list(hints or [])))
        words = [LocalWord(w, 0.9, i * 0.3, i * 0.3 + 0.3) for i, w in enumerate(self.text.split())]
        return LocalTranscript(self.text, words, "en", self.delay)


def whisper(app: FastAPI, text: str, delay: float = 0.2) -> FakeWhisper:
    model = FakeWhisper(text, delay)
    app.state.lekhak.ml.provide("whisper", model)
    return model


async def test_words_the_engines_heard_differently_are_marked(app: FastAPI, new_client, sarvam: FakeSarvam):
    _, student, w = await sitting(new_client)
    whisper(app, "The rulers after Akbar were weak in 1707.")
    heard = await speak(student, sarvam, "The rulers after Agba were weak in seventeen oh seven.", clip())
    assert heard["provider"] == "fake" and heard["secondOpinion"] is True  # Sarvam's words, at once
    tid = heard["transcriptId"]
    opinion = (await student.get(f"/api/candidate/stt/{tid}/second-opinion")).json()
    assert opinion == {"ready": True, "words": ["Agba"]}  # the number, written differently, is not a doubt
    await asyncio.sleep(0)
    assert tid not in app.state.lekhak.second_opinions
    # Asked again later, the answer comes from what was stored (encrypted) with the transcript.
    assert (await student.get(f"/api/candidate/stt/{tid}/second-opinion")).json()["words"] == ["Agba"]
    async with app.state.lekhak.sessions() as db:
        row = await db.get(TranscriptRow, tid)
        assert row.provider == "fake" and row.second_text_enc and b"Akbar" not in row.second_text_enc
    other = new_client()
    assert (await other.get(f"/api/candidate/stt/{tid}/second-opinion")).status_code == 401


async def test_no_second_opinion_where_the_local_engine_is_weak(app: FastAPI, new_client, sarvam: FakeSarvam):
    _, student, _ = await sitting(new_client)
    model = whisper(app, "anything")
    app.state.lekhak.settings.second_opinion_languages = "hi"  # the paper here is English
    heard = await speak(student, sarvam, "The rulers were weak.", clip())
    assert heard["secondOpinion"] is False and model.calls == []
    assert (await student.get(f"/api/candidate/stt/{heard['transcriptId']}/second-opinion")).json() == {
        "ready": False,
        "words": [],
    }
    commands = await speak(student, sarvam, "next question", clip(), mode="command")
    assert commands["secondOpinion"] is False


async def test_offline_recognition_still_attests_and_verifies(app: FastAPI, new_client, sarvam: FakeSarvam):
    """The Phase 5 check: Sarvam unreachable, the student still dictates, the teacher still verifies."""
    teacher, student, w = await sitting(new_client)
    sarvam.stt_error = SarvamError("Could not reach Sarvam", 502, "unreachable")
    # Without a local engine there is nothing to fall back on.
    r = await student.post("/api/candidate/stt", content=clip(), headers={"content-type": "audio/wav"})
    assert r.status_code == 502
    whisper(app, "The rulers after Aurangzeb were weak.", delay=0)
    audio = clip(1.5)
    r = await student.post("/api/candidate/stt", content=audio, headers={"content-type": "audio/wav"})
    assert r.status_code == 200, r.text
    heard = r.json()
    assert heard["provider"] == "local:faster-whisper:fake" and heard["secondOpinion"] is False
    assert heard["text"] == "The rulers after Aurangzeb were weak." and heard["words"][0]["conf"] == 0.9
    ok = await w.write(
        "insert",
        "q1-s1",
        heard["text"],
        source="voice",
        audioHash=sha256_hex(audio),
        transcriptId=heard["transcriptId"],
    )
    assert ok.status_code == 201, ok.text
    await w.submit()
    verify = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()["verify"]
    assert verify["ok"] is True and verify["sentences"][0]["origin"] == "spoken"


async def test_command_clips_get_the_answers_words_as_hints(app: FastAPI, new_client, sarvam: FakeSarvam):
    _, student, _ = await sitting(new_client)
    await speak(student, sarvam, "The rulers after Aurangzeb were weak.", clip())
    await speak(student, sarvam, "replace Aurangzeb with Akbar", clip(), mode="command")
    terms = sarvam.calls[-1].split(":", 3)[3].split(",")
    assert terms[:3] == ["rulers", "Aurangzeb", "weak"]  # the server's own record, not the browser's text
    assert "the" not in terms and "after" not in terms


def test_disagreements():
    assert asr.disagreements("The rulers after Agba were weak.", "The rulers after Akbar were weak.") == ["Agba"]
    assert asr.disagreements("It began in seventeen eighty nine.", "It began in 1789.") == []
    assert (
        asr.disagreements("The Indus civilization was well planned.", "The Indus civilisation was well-planned.") == []
    )
    assert asr.disagreements("Plants need sunlight.", "Plants need.") == ["sunlight"]
    assert asr.disagreements("Holkar rebuilt the temple.", "Holkar Rebuild the temple") == ["rebuilt"]  # seen live
    assert asr.disagreements("Plants need.", "Plants need sunlight.") == []  # nothing of Sarvam's to doubt
    assert asr.disagreements("", "anything") == []
    assert asr.disagreements("Mrs Shimerda came.", "Missus Shimerda came.") == []


def test_answer_hints_are_distinctive_and_newest_first():
    hints = asr.answer_hints(["The Mughal empire declined.", "The rulers after Aurangzeb were weak."], limit=4)
    assert hints == ["rulers", "Aurangzeb", "weak", "Mughal"]


class FakeCommands:
    def __init__(self, known: dict[str, dict]):
        self.known = known

    def understand(self, text: str) -> dict | None:
        return self.known.get(text)


def request(text: str) -> CommandRequest:
    return REQUEST.model_copy(update={"text": text})


async def test_commands_by_meaning_come_before_the_language_model(app: FastAPI):
    sarvam = FakeSarvam(chat_reply=_reply(action="help"))
    ml = app.state.lekhak.ml
    ml.provide("commands", FakeCommands({"पुढचा प्रश्न": {"action": "next_question"}}))
    ai = Ai(sarvam, ml)
    marathi = await ai.interpret_command(request("पुढचा प्रश्न"))
    assert marathi.action.wire() == {"type": "action", "action": "next_question"} and sarvam.calls == []
    other = await ai.interpret_command(request("something else"))
    assert other.action.wire()["action"] == "help" and sarvam.calls == ["chat:edit_command"]


@pytest.mark.parametrize(
    ("error", "offline"),
    [(SarvamError("down", 502, "unreachable"), True), (SarvamError("no key", 503, "not_configured"), True)],
)
async def test_offline_commands_say_what_still_works(error, offline):
    class Down(FakeSarvam):
        async def chat_json(self, *args, **kwargs):
            raise error

    outcome = await Ai(Down()).interpret_command(request("something else"))
    assert outcome.action is None and outcome.say == OFFLINE_COMMANDS


async def test_quota_errors_are_not_hidden():
    class Quota(FakeSarvam):
        async def chat_json(self, *args, **kwargs):
            raise SarvamError("quota", 429, "rate_limited")

    with pytest.raises(SarvamError):
        await Ai(Quota()).interpret_command(request("something else"))
