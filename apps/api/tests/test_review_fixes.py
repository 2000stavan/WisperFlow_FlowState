"""Fixes from the teammate review of Phases 1-3 (29 Nov 2026): device takeover, voiceprint swaps,
attestation pool doubling, upload caps, speech-to-text limits and exam deletion."""

import asyncio
from pathlib import Path

from fastapi import FastAPI

from lekhak_api.services.hashing import sha256_hex
from tests.conftest import FakeSarvam
from tests.test_attestation import dictate, sitting, verdicts
from tests.test_exam_flow import join, open_exam, signup, speak
from tests.test_voice import FakeSpoof, FakeVad, FakeVoiceprint, enrol, tone


async def test_joining_on_a_second_device_signs_the_first_one_out(new_client):
    teacher, first, second = new_client(), new_client(), new_client()
    await signup(teacher)
    exam = await open_exam(teacher)
    session_id = (await join(first, exam["joinCode"]))["sessionId"]
    assert (await first.get("/api/candidate/session")).status_code == 200

    assert (await join(second, exam["joinCode"]))["sessionId"] == session_id
    assert (await first.get("/api/candidate/session")).status_code == 401  # the first device is signed out
    assert (await second.get("/api/candidate/session")).status_code == 200

    listing = (await teacher.get(f"/api/teacher/exams/{exam['id']}/candidates")).json()
    assert listing[0]["joins"] == 2  # the invigilator sees the exam was reopened


async def test_voice_setup_is_locked_once_the_student_has_dictated(new_client, app: FastAPI, sarvam: FakeSarvam):
    ml = app.state.lekhak.ml
    ml.provide("voiceprint", FakeVoiceprint())
    ml.provide("vad", FakeVad())
    ml.provide("spoof", FakeSpoof())
    teacher, student = new_client(), new_client()
    await signup(teacher)
    exam = await open_exam(teacher)
    await join(student, exam["joinCode"])
    assert (await enrol(student, hz=200)).status_code == 200  # before answering: allowed

    await speak(student, sarvam, "my first sentence", tone(200, 3))
    again = await student.post(
        "/api/candidate/voice/enrol", content=tone(600, 20), headers={"content-type": "audio/wav"}
    )
    assert again.status_code == 409  # a helper can't re-record the voiceprint mid-exam
    decline = await student.post("/api/candidate/voice/consent", json={"accepted": False, "version": "2026-11-29"})
    assert decline.status_code == 409  # nor delete it by declining
    assert (await student.get("/api/candidate/session")).json()["voice"]["enrolled"] is True


async def test_dictation_cannot_rewrite_a_sentence(new_client, sarvam: FakeSarvam):
    _, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The treaty was signed in 1947 and the war did not end", b"clip-1")
    text = "The treaty was signed in 1947 and the war did not end"
    assert (
        await w.write("insert", "q1-s1", text, source="voice", audioHash=audio, transcriptId=tid)
    ).status_code == 201
    flipped = "The war did end and the treaty was not signed in 1947"
    r = await w.write("replace", "q1-s1", flipped, source="voice", audioHash=audio, transcriptId=tid)
    assert r.status_code == 400 and "dictation can only add" in r.json()["error"]


async def test_a_reused_command_transcript_counts_once(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "the war ended", b"clip-1")
    await w.write("insert", "q1-s1", "the war ended", source="voice", audioHash=audio, transcriptId=tid)
    cmd = await speak(student, sarvam, "replace war with peace", b"clip-2", mode="command")
    meta = {"source": "command", "audioHash": sha256_hex(b"clip-2"), "transcriptId": cmd["transcriptId"]}
    assert (await w.write("replace", "q1-s1", "the peace ended", **meta)).status_code == 201
    # Re-sending the same command transcript to smuggle in a second "peace":
    assert (await w.write("replace", "q1-s1", "the peace peace ended", **meta)).status_code == 201
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (False, [("unattested", "voice_edit")])


async def test_uploads_are_capped(new_client):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    exam = await open_exam(teacher)
    await join(student, exam["joinCode"])
    big = b"\0" * (2 * 1024 * 1024 + 1)
    r = await student.post("/api/candidate/stt?mode=dictation", content=big, headers={"content-type": "audio/wav"})
    assert r.status_code == 413 and "too large" in r.json()["error"]
    # Study mode is closed to a student mid-exam (A4), so the cap is checked as a visitor.
    r = await new_client().post("/api/study/stt", content=big, headers={"content-type": "audio/wav"})
    assert r.status_code == 413
    gone = await student.post("/api/candidate/audio", content=b"x", headers={"content-type": "audio/wav"})
    assert gone.status_code in (404, 405)  # the old separate audio upload is removed: /stt stores clips


async def test_speech_to_text_is_limited_per_session(new_client, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    exam = await open_exam(teacher)
    await join(student, exam["joinCode"])
    codes = []
    for i in range(122):
        r = await student.post(
            "/api/candidate/stt?mode=command", content=b"RIFF" + bytes([i % 256]), headers={"content-type": "audio/wav"}
        )
        codes.append(r.status_code)
    assert codes[:120] == [200] * 120 and codes[-1] == 429


async def test_deleting_an_exam_removes_its_audio_and_is_logged(new_client, app: FastAPI, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    exam = await open_exam(teacher)
    session_id = (await join(student, exam["joinCode"]))["sessionId"]
    await speak(student, sarvam, "hello", b"RIFF-a-clip")
    audio_dir: Path = app.state.lekhak.settings.data_dir / "audio" / session_id
    assert await asyncio.to_thread(lambda: any(audio_dir.iterdir()))

    open_delete = await teacher.delete(f"/api/teacher/exams/{exam['id']}")
    assert open_delete.status_code == 409  # students may still be writing

    await teacher.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "closed"})
    assert (await teacher.delete(f"/api/teacher/exams/{exam['id']}")).status_code == 200
    assert not await asyncio.to_thread(audio_dir.exists)  # no orphaned recordings on disk
    log = (await teacher.get("/api/teacher/deletions")).json()
    assert log[0]["what"] == "exam" and log[0]["examTitle"] == "Unit test" and log[0]["items"] == 1
