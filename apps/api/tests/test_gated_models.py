"""The two models behind the Hugging Face token: IndicConformer for offline Indian-language recognition (5.2)
and pyannote second-voice detection (3.6). Fakes stand in for the real models."""

from pathlib import Path

import numpy as np
from fastapi import FastAPI

from lekhak_api.ml import default_manager
from lekhak_api.ml.indic import indic_language
from lekhak_api.ml.whisper import LocalTranscript, LocalWord
from lekhak_api.services.hashing import sha256_hex
from lekhak_api.services.sarvam import SarvamError
from tests.conftest import FakeSarvam
from tests.test_attestation import Writer
from tests.test_exam_flow import RULES, signup
from tests.test_two_engines import clip
from tests.test_voice import FakeSpoof, FakeVad, FakeVoiceprint, enrol, tone


class FakeEngine:
    def __init__(self, provider: str, text: str):
        self.provider, self.text = provider, text
        self.languages: list[str | None] = []

    def transcribe(self, audio, language, hints=None) -> LocalTranscript:
        self.languages.append(language)
        words = [LocalWord(w, 0.95, i * 0.3, i * 0.3 + 0.3) for i, w in enumerate(self.text.split())]
        return LocalTranscript(self.text, words, language, 0.01)


class FakeSecondVoice:
    """Anything with a peak near 900 Hz counts as a second person talking for 2 s."""

    def second_voice_seconds(self, audio: np.ndarray) -> float:
        peak = np.argmax(np.abs(np.fft.rfft(audio))) * 16000 / audio.size
        return 2.0 if 800 < peak < 1000 else 0.0


async def exam_in(teacher, student, lang: str) -> str:
    await signup(teacher)
    await teacher.post(
        "/api/teacher/students", json={"name": "A", "rollNumber": "12", "language": lang, "needs": "", "keyterms": []}
    )
    paper = (
        await teacher.post(
            "/api/teacher/papers",
            json={
                "title": "P",
                "subject": "S",
                "generateTerms": False,
                "questions": [{"text": "प्रश्न", "marks": 2, "lang": lang, "terms": []}],
            },
        )
    ).json()
    exam = (
        await teacher.post("/api/teacher/exams", json={"title": "E", "paperId": paper["id"], "rules": RULES})
    ).json()
    await teacher.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "open"})
    joined = await student.post("/api/candidate/join", json={"joinCode": exam["joinCode"], "rollNumber": "12"})
    return joined.json()["sessionId"]


def test_language_codes_map_to_indicconformer():
    assert indic_language("hi-IN") == "hi" and indic_language("mr-IN") == "mr"
    assert indic_language("od-IN") == "or"  # Sarvam's Odia code differs from the model's
    assert indic_language("en-IN") is None and indic_language("unknown") is None and indic_language(None) is None


async def test_offline_hindi_is_heard_by_indicconformer(app: FastAPI, new_client, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    session_id = await exam_in(teacher, student, "hi-IN")
    ml = app.state.lekhak.ml
    whisper = FakeEngine("local:faster-whisper:fake", "गलत शब्द")
    ml.provide("whisper", whisper)
    sarvam.stt_error = SarvamError("Could not reach Sarvam", 502, "unreachable")

    heard = (await student.post("/api/candidate/stt", content=clip(), headers={"content-type": "audio/wav"})).json()
    assert heard["provider"] == "local:faster-whisper:fake"  # no IndicConformer yet: Whisper as a last resort

    indic = FakeEngine("local:indic-conformer-600m", "पौधे भोजन बनाते हैं")
    ml.provide("indic", indic)
    audio = clip(1.5)
    heard = (await student.post("/api/candidate/stt", content=audio, headers={"content-type": "audio/wav"})).json()
    assert heard["provider"] == "local:indic-conformer-600m" and heard["text"] == "पौधे भोजन बनाते हैं"
    assert indic.languages == ["hi-IN"]
    w = Writer(student, session_id)
    await w.start()
    ok = await w.write(
        "insert",
        "q1-s1",
        heard["text"],
        source="voice",
        audioHash=sha256_hex(audio),
        transcriptId=heard["transcriptId"],
    )
    assert ok.status_code == 201  # offline words are attested like Sarvam's


async def test_english_and_commands_stay_on_whisper(app: FastAPI, new_client, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    await exam_in(teacher, student, "en-IN")
    ml = app.state.lekhak.ml
    ml.provide("whisper", FakeEngine("local:faster-whisper:fake", "next question"))
    indic = FakeEngine("local:indic-conformer-600m", "x")
    ml.provide("indic", indic)
    sarvam.stt_error = SarvamError("down", 502, "unreachable")
    for mode in ("dictation", "command"):
        r = await student.post(f"/api/candidate/stt?mode={mode}", content=clip(), headers={"content-type": "audio/wav"})
        assert r.json()["provider"] == "local:faster-whisper:fake"
    assert indic.languages == []


async def test_hindi_second_opinion_only_with_indicconformer(app: FastAPI, new_client, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    await exam_in(teacher, student, "hi-IN")
    ml = app.state.lekhak.ml
    ml.provide("whisper", FakeEngine("local:faster-whisper:fake", "गलत"))
    sarvam.stt_text = "पौधे भोजन बनाते हैं"
    first = (await student.post("/api/candidate/stt", content=clip(), headers={"content-type": "audio/wav"})).json()
    assert first["secondOpinion"] is False  # Whisper alone is too weak in Hindi to judge Sarvam
    ml.provide("indic", FakeEngine("local:indic-conformer-600m", "पौधे पानी बनाते हैं"))
    second = (await student.post("/api/candidate/stt", content=clip(), headers={"content-type": "audio/wav"})).json()
    assert second["secondOpinion"] is True
    opinion = (await student.get(f"/api/candidate/stt/{second['transcriptId']}/second-opinion")).json()
    assert opinion == {"ready": True, "words": ["भोजन"]}  # heard differently: worth checking


async def test_a_second_voice_is_flagged_but_never_fails_verification(app: FastAPI, new_client, sarvam: FakeSarvam):
    ml = app.state.lekhak.ml
    for name, model in (
        ("voiceprint", FakeVoiceprint()),
        ("vad", FakeVad()),
        ("spoof", FakeSpoof()),
        ("diarize", FakeSecondVoice()),
    ):
        ml.provide(name, model)
    teacher, student = new_client(), new_client()
    session_id = await exam_in(teacher, student, "en-IN")
    assert (await enrol(student, hz=200)).status_code == 200
    w = Writer(student, session_id)
    await w.start()
    for sid, (text, audio) in {"q1-s1": ("alone", tone(200, 3)), "q1-s2": ("with help", tone(900, 3))}.items():
        sarvam.stt_text = text
        heard = (await student.post("/api/candidate/stt", content=audio, headers={"content-type": "audio/wav"})).json()
        await w.write(
            "insert", sid, text, source="voice", audioHash=sha256_hex(audio), transcriptId=heard["transcriptId"]
        )
    await w.submit()
    review = (await teacher.get(f"/api/teacher/sessions/{session_id}")).json()
    voices = [s["voice"] for s in review["verify"]["sentences"]]
    assert voices[0]["secondVoice"] == "none" and voices[0]["secondVoiceSeconds"] == 0.0
    assert voices[1]["secondVoice"] == "suspected" and voices[1]["secondVoiceSeconds"] == 2.0
    assert review["verify"]["ok"] is True
    assert review["voiceProfile"]["secondVoiceThreshold"] == 0.5


async def test_gated_models_say_they_need_the_token(tmp_path: Path):
    ml = default_manager(tmp_path, {"diarize", "indic"}, hf_token=None)
    ml.start()
    await ml.wait_ready()
    status = ml.status()
    for name in ("diarize", "indic"):
        error = status[name]["error"] or ""
        # Without the ML libraries (e.g. `uv sync --no-group ml`, CI) the model is "not installed" before any token check.
        assert status[name]["status"] in ("failed", "unavailable") and ("HF_TOKEN" in error or "not installed" in error)
    ml.shutdown()
