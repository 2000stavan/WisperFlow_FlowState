"""Phase 3: consent, voiceprint enrolment, per-clip voice checks and the model manager.

The real models are swapped for small fakes so the tests are fast and exact:
a "speaker" is a tone frequency, and a very high tone counts as a machine-made recording.
"""

import asyncio
from pathlib import Path

import numpy as np
import pytest
from fastapi import FastAPI

from lekhak_api.ml.audio import SAMPLE_RATE, encode_wav
from lekhak_api.ml.manager import ModelManager
from lekhak_api.services.hashing import sha256_hex
from tests.conftest import FakeSarvam
from tests.test_attestation import Writer
from tests.test_exam_flow import join, open_exam, signup, speak


def tone(hz: float, seconds: float) -> bytes:
    t = np.arange(int(seconds * SAMPLE_RATE)) / SAMPLE_RATE
    return encode_wav((0.3 * np.sin(2 * np.pi * hz * t)).astype(np.float32))


def peak_hz(audio: np.ndarray) -> float:
    spectrum = np.abs(np.fft.rfft(audio))
    return float(np.argmax(spectrum) * SAMPLE_RATE / audio.size)


class FakeVoiceprint:
    def embed(self, audio: np.ndarray) -> np.ndarray:
        v = np.zeros(192, dtype=np.float32)
        v[int(round(peak_hz(audio) / 50)) % 192] = 1.0  # same tone → same voiceprint
        return v


class FakeVad:
    def speech_seconds(self, audio: np.ndarray) -> float:
        return audio.size / SAMPLE_RATE if np.abs(audio).max() > 0.01 else 0.0


class FakeSpoof:
    def score(self, audio: np.ndarray) -> float:
        return 0.99 if peak_hz(audio) > 3000 else 0.02


@pytest.fixture
def models(app: FastAPI) -> ModelManager:
    ml: ModelManager = app.state.lekhak.ml
    ml.provide("voiceprint", FakeVoiceprint())
    ml.provide("vad", FakeVad())
    ml.provide("spoof", FakeSpoof())
    return ml


async def candidate(new_client):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    exam = await open_exam(teacher)
    session = await join(student, exam["joinCode"])
    return teacher, student, exam, session


async def enrol(student, hz: float = 200, seconds: float = 20):
    r = await student.post("/api/candidate/voice/consent", json={"accepted": True, "version": "2026-11-29"})
    assert r.status_code == 200 and r.json()["consent"] == "accepted"
    return await student.post(
        "/api/candidate/voice/enrol", content=tone(hz, seconds), headers={"content-type": "audio/wav"}
    )


async def test_voice_setup_is_offered_only_when_the_model_is_ready(new_client, app: FastAPI):
    _, student, _, session = await candidate(new_client)
    assert session["voice"] == {
        "available": False,
        "consent": None,
        "enrolled": False,
        "consentVersion": "2026-11-29",
        "guardianNeeded": False,
    }
    app.state.lekhak.ml.provide("voiceprint", FakeVoiceprint())
    assert (await student.get("/api/candidate/session")).json()["voice"]["available"] is True


async def test_consent_then_enrolment(new_client, models, sarvam: FakeSarvam):
    _, student, _, session = await candidate(new_client)
    assert session["voice"]["available"] is True

    no_consent = await student.post(
        "/api/candidate/voice/enrol", content=tone(200, 20), headers={"content-type": "audio/wav"}
    )
    assert no_consent.status_code == 403

    too_short = await enrol(student, seconds=5)
    assert too_short.status_code == 422 and "15" in too_short.json()["error"]

    ok = await enrol(student, seconds=20)
    assert ok.status_code == 200, ok.text
    assert ok.json() == {"speechSeconds": 20.0, "enrolled": True}
    assert (await student.get("/api/candidate/session")).json()["voice"]["enrolled"] is True


async def test_declining_turns_checks_off_and_deletes_the_voiceprint(new_client, models, sarvam: FakeSarvam):
    teacher, student, _, session = await candidate(new_client)
    await enrol(student)
    r = await student.post("/api/candidate/voice/consent", json={"accepted": False, "version": "2026-11-29"})
    assert r.json() == {
        "available": True,
        "consent": "declined",
        "enrolled": False,
        "consentVersion": "2026-11-29",
        "guardianNeeded": False,
    }

    w = Writer(student, session["sessionId"])
    await w.start()
    heard = await speak(student, sarvam, "my answer", tone(200, 3))
    await w.write(
        "insert",
        "q1-s1",
        "my answer",
        source="voice",
        audioHash=sha256_hex(tone(200, 3)),
        transcriptId=heard["transcriptId"],
    )
    await w.submit()
    review = (await teacher.get(f"/api/teacher/sessions/{session['sessionId']}")).json()
    assert review["voiceProfile"]["consent"] == "declined" and review["voiceProfile"]["enrolledAt"] is None
    assert review["verify"]["sentences"][0]["voice"]["speaker"] == "unchecked"


async def test_each_sentence_is_checked_against_the_voiceprint(new_client, models, sarvam: FakeSarvam):
    teacher, student, exam, session = await candidate(new_client)
    assert (await enrol(student, hz=200)).status_code == 200
    w = Writer(student, session["sessionId"])
    await w.start()
    clips = {
        "q1-s1": ("the student speaks", tone(200, 3)),  # the enrolled voice
        "q1-s2": ("someone else speaks", tone(900, 3)),  # a different voice
        "q1-s3": ("a recording plays", tone(4000, 3)),  # machine-made audio
        "q1-s4": ("too short", tone(200, 0.5)),  # too short to compare
    }
    for sid, (text, clip) in clips.items():
        heard = await speak(student, sarvam, text, clip)
        r = await w.write(
            "insert", sid, text, source="voice", audioHash=sha256_hex(clip), transcriptId=heard["transcriptId"]
        )
        assert r.status_code == 201
    w_typed = await w.write("insert", "q1-s5", "typed words", source="keyboard")
    assert w_typed.status_code == 201

    listing = (await teacher.get(f"/api/teacher/exams/{exam['id']}/candidates")).json()
    assert listing[0]["voiceWarnings"] == 2  # visible to the invigilator before submitting

    await w.submit()
    review = (await teacher.get(f"/api/teacher/sessions/{session['sessionId']}")).json()
    voices = {s["sentenceId"]: s["voice"] for s in review["verify"]["sentences"]}
    assert voices["q1-s1"]["speaker"] == "match" and voices["q1-s1"]["recording"] == "ok"
    assert voices["q1-s2"]["speaker"] == "check" and voices["q1-s2"]["similarity"] == 0.0
    assert voices["q1-s3"]["recording"] == "suspected" and voices["q1-s3"]["spoofScore"] == 0.99
    assert voices["q1-s4"]["speaker"] == "unchecked"
    assert voices["q1-s5"] is None  # typed: nothing to check
    assert review["verify"]["ok"] is True  # voice warnings flag; they never fail verification
    profile = review["voiceProfile"]
    assert profile["consent"] == "accepted" and profile["enrolSeconds"] == 20.0 and profile["warnings"] == 2


async def test_model_manager_reports_each_model(tmp_path: Path):
    def broken(_):
        raise RuntimeError("weights corrupt")

    def missing(_):
        raise ImportError("no module", name="speechbrain")

    ml = ModelManager(tmp_path, {"good", "broken", "missing"})
    ml.register("good", "works", lambda _: "model")
    ml.register("broken", "fails", broken)
    ml.register("missing", "not installed", missing)
    ml.register("off", "disabled", lambda _: "never")
    ml.start()
    assert ml.status()["good"]["status"] == "loading"
    await ml.wait_ready()
    status = {k: (v["status"], v["error"]) for k, v in ml.status().items()}
    assert status == {
        "good": ("ready", None),
        "broken": ("failed", "RuntimeError: weights corrupt"),
        "missing": ("unavailable", "not installed: speechbrain"),
        "off": ("disabled", None),
    }
    assert ml.get("good") == "model" and ml.get("broken") is None
    assert await ml.run(lambda x: x * 2, 21) == 42
    ml.shutdown()
    await asyncio.sleep(0)
