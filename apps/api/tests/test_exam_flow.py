"""The whole product through the HTTP API, ported from the old Node server tests and extended."""

import asyncio
import json

import httpx
import pytest

from lekhak_api.schemas import CommandRequest, SentenceText
from lekhak_api.services.ai import Ai, closest_phrase, comes_from_speech, repair_latex
from lekhak_api.services.hashing import GENESIS_HASH, compute_entry_hash, hash_layout, hash_text, sha256_hex
from tests.conftest import FakeSarvam

RULES = {
    "durationMinutes": 60,
    "extraTimeMinutes": 20,
    "strictMode": False,
    "allowKeyboard": True,
    "allowFormulas": True,
    "lockScreen": False,
    "practice": False,
}
ANSWER = {
    "q1-s1": "First, the rulers after Aurangzeb were weak.",
    "q1-s2": "Second, the empire was too large to control.",
}


async def signup(c: httpx.AsyncClient, email: str = "teacher@example.com") -> dict:
    r = await c.post("/api/auth/signup", json={"name": "Ms Rao", "email": email, "password": "correct-horse"})
    assert r.status_code == 201, r.text
    return r.json()


async def open_exam(t: httpx.AsyncClient, **rules) -> dict:
    s = await t.post(
        "/api/teacher/students",
        json={
            "name": "Aarti",
            "rollNumber": "12",
            "language": "en-IN",
            "needs": "blind",
            "keyterms": ["Aarti", "Pune"],
        },
    )
    assert s.status_code == 201, s.text
    p = await t.post(
        "/api/teacher/papers",
        json={
            "title": "History",
            "subject": "History",
            "generateTerms": False,
            "questions": [
                {
                    "text": "Give two reasons for the decline of the Mughal Empire.",
                    "marks": 2,
                    "lang": "en-IN",
                    "terms": ["Mughal"],
                }
            ],
        },
    )
    assert p.status_code == 201, p.text
    e = await t.post(
        "/api/teacher/exams", json={"title": "Unit test", "paperId": p.json()["id"], "rules": {**RULES, **rules}}
    )
    assert e.status_code == 201, e.text
    opened = await t.post(f"/api/teacher/exams/{e.json()['id']}/status", json={"status": "open"})
    assert opened.json()["status"] == "open"
    return e.json()


async def join(c: httpx.AsyncClient, join_code: str) -> dict:
    r = await c.post("/api/candidate/join", json={"joinCode": join_code.lower(), "rollNumber": "12"})
    assert r.status_code == 200, r.text
    return r.json()


def chain_for(
    session_id: str,
    sentences: dict[str, str],
    audio_hash: str | None,
    transcript_id: str | None = None,
    source: str = "voice",
) -> list[dict]:
    chain: list[dict] = []

    def push(**fields) -> None:
        entry = {
            **fields,
            "sessionId": session_id,
            "seq": len(chain),
            "prevHash": chain[-1]["entryHash"] if chain else GENESIS_HASH,
            "clientTime": f"2026-11-28T10:00:0{len(chain)}.000Z",
        }
        entry["entryHash"] = compute_entry_hash(entry)
        chain.append(entry)

    push(op="session_start", sentenceId=None, textHash=None, audioHash=None, source="system", detail=None)
    so_far: dict[str, str] = {}
    for sentence_id, text in sentences.items():
        so_far[sentence_id] = text
        push(
            op="insert",
            sentenceId=sentence_id,
            textHash=hash_text(text),
            audioHash=audio_hash,
            source=source,
            detail=None,
            layoutHash=hash_layout(document_for(session_id, so_far)),
            **({"transcriptId": transcript_id} if transcript_id else {}),
        )
    return chain


def document_for(session_id: str, sentences: dict[str, str]) -> dict:
    return {
        "sessionId": session_id,
        "paperId": "p",
        "currentQuestion": 1,
        "submitted": False,
        "answers": [
            {
                "questionId": "q1",
                "number": 1,
                "paragraphs": [
                    {
                        "id": "q1-p1",
                        "sentences": [
                            {"id": i, "text": t, "kind": "text", "source": "voice", "audioId": None}
                            for i, t in sentences.items()
                        ],
                    }
                ],
            }
        ],
    }


async def speak(c: httpx.AsyncClient, sarvam: FakeSarvam, heard: str, audio: bytes, mode: str = "dictation") -> dict:
    """The student speaks: the server transcribes the clip and keeps its own record of what it heard."""
    sarvam.stt_text = heard
    r = await c.post(f"/api/candidate/stt?mode={mode}", content=audio, headers={"content-type": "audio/wav"})
    assert r.status_code == 200, r.text
    return r.json()


async def write_answer(c: httpx.AsyncClient, session_id: str, sarvam: FakeSarvam) -> tuple[list[dict], str]:
    audio = b"RIFF-fake-wav-bytes"
    audio_hash = sha256_hex(audio)
    heard = await speak(c, sarvam, " ".join(ANSWER.values()), audio)
    chain = chain_for(session_id, ANSWER, audio_hash, heard["transcriptId"])
    for entry in chain:
        r = await c.post("/api/candidate/log", json=entry)
        assert r.status_code == 201, r.text
        assert r.json()["receivedAt"]
    return chain, audio_hash


async def test_full_exam_honest_answer_verifies_with_audio_and_braille(new_client, sarvam: FakeSarvam):
    async with new_client() as teacher, new_client() as student:
        await signup(teacher)
        exam = await open_exam(teacher)
        session = await join(student, exam["joinCode"])
        assert session["student"]["keyterms"] == ["Aarti", "Pune"]
        session_id = session["sessionId"]
        chain, audio_hash = await write_answer(student, session_id, sarvam)

        submit = await student.post(
            "/api/candidate/submit", json={"document": document_for(session_id, ANSWER), "chain": chain}
        )
        assert submit.status_code == 200, submit.text

        review = (await teacher.get(f"/api/teacher/sessions/{session_id}")).json()
        assert review["verify"]["ok"] is True
        assert review["verify"]["sentences"][0]["audioHash"] == audio_hash
        assert [s["origin"] for s in review["verify"]["sentences"]] == ["spoken", "spoken"]
        assert review["document"]["submitted"] is True
        assert review["audio"] == [{"audioHash": audio_hash, "bytes": 19, "deletedAt": None}]

        audio = await teacher.get(f"/api/teacher/sessions/{session_id}/audio/{audio_hash}")
        assert audio.content == b"RIFF-fake-wav-bytes"  # decrypted on the way out

        brf = await teacher.get(f"/api/teacher/sessions/{session_id}/braille")
        assert brf.status_code == 200
        assert ",AARTI" in brf.text

        listing = (await teacher.get(f"/api/teacher/exams/{exam['id']}/candidates")).json()
        assert listing[0]["state"] == "submitted" and listing[0]["verified"] is True and listing[0]["entries"] == 3


async def test_device_tamper_with_resealed_chain_is_caught(new_client, sarvam: FakeSarvam):
    async with new_client() as teacher, new_client() as student:
        await signup(teacher)
        exam = await open_exam(teacher)
        session_id = (await join(student, exam["joinCode"]))["sessionId"]
        _, audio_hash = await write_answer(student, session_id, sarvam)

        tampered = {**ANSWER, "q1-s1": "First, the rulers after Aurangzeb were strong."}
        forged = chain_for(session_id, tampered, audio_hash)
        await student.post(
            "/api/candidate/submit", json={"document": document_for(session_id, tampered), "chain": forged}
        )

        review = (await teacher.get(f"/api/teacher/sessions/{session_id}")).json()
        assert review["verify"]["ok"] is False
        assert [s["status"] for s in review["verify"]["sentences"]] == ["modified", "ok"]


async def test_witness_rejects_entries_that_do_not_extend_its_chain(new_client):
    async with new_client() as teacher, new_client() as student:
        await signup(teacher)
        exam = await open_exam(teacher)
        session_id = (await join(student, exam["joinCode"]))["sessionId"]
        chain = chain_for(session_id, ANSWER, None, source="keyboard")
        for entry in chain[:2]:
            assert (await student.post("/api/candidate/log", json=entry)).status_code == 201

        assert (
            await student.post("/api/candidate/log", json={**chain[2], "seq": 5})
        ).status_code == 400  # hash no longer matches

        rogue = {**chain[2], "prevHash": "a" * 64}
        rogue["entryHash"] = compute_entry_hash(rogue)
        r = await student.post("/api/candidate/log", json=rogue)
        assert r.status_code == 409 and r.json()["expectedSeq"] == 2

        first = await student.post("/api/candidate/log", json=chain[1])  # a retry gets the original receipt
        assert first.status_code == 200


async def test_teachers_are_isolated_and_students_need_an_open_exam_on_their_roster(new_client):
    async with new_client() as a, new_client() as b, new_client() as student:
        await signup(a, "a@example.com")
        await signup(b, "b@example.com")
        exam = await open_exam(a)
        assert (await b.get(f"/api/teacher/exams/{exam['id']}")).status_code == 404
        assert (await b.get("/api/teacher/exams")).json() == []
        assert (
            await student.post("/api/candidate/join", json={"joinCode": exam["joinCode"], "rollNumber": "99"})
        ).status_code == 404
        await a.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "closed"})
        closed = await student.post("/api/candidate/join", json={"joinCode": exam["joinCode"], "rollNumber": "12"})
        assert closed.status_code == 403 and "closed" in closed.json()["error"]
        assert (await student.get("/api/teacher/students")).status_code == 401


async def test_passwords_emails_and_validation(client: httpx.AsyncClient):
    await signup(client)
    duplicate = await client.post(
        "/api/auth/signup", json={"name": "X", "email": "TEACHER@example.com", "password": "another-one"}
    )
    assert duplicate.status_code == 409
    wrong = await client.post("/api/auth/login", json={"email": "teacher@example.com", "password": "wrong-password"})
    assert wrong.status_code == 401 and wrong.json() == {"error": "Email or password is incorrect."}
    ok = await client.post("/api/auth/login", json={"email": "Teacher@Example.com", "password": "correct-horse"})
    assert ok.status_code == 200
    short = await client.post("/api/auth/signup", json={"name": "Y", "email": "y@example.com", "password": "short"})
    assert short.status_code == 400 and short.json()["error"].startswith("password:")
    assert (await client.get("/api/auth/me")).json()["email"] == "teacher@example.com"
    await client.post("/api/auth/logout")
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_audio_must_match_its_fingerprint(new_client):
    async with new_client() as teacher, new_client() as student:
        await signup(teacher)
        exam = await open_exam(teacher)
        await join(student, exam["joinCode"])
        r = await student.post(
            "/api/candidate/audio", content=b"x", headers={"content-type": "audio/wav", "x-audio-hash": "a" * 64}
        )
        assert r.status_code == 400


async def test_stt_uses_paper_vocabulary_and_the_student_voice_profile(new_client, sarvam: FakeSarvam):
    async with new_client() as teacher, new_client() as student:
        await signup(teacher)
        exam = await open_exam(teacher)
        await join(student, exam["joinCode"])
        r = await student.post(
            "/api/candidate/stt?mode=dictation&question=1", content=b"wav", headers={"content-type": "audio/wav"}
        )
        assert r.json()["text"] == "hello"
        assert sarvam.calls[-1] == "stt:dictation:en-IN:Mughal,Aarti,Pune"


async def test_snapshot_drives_the_live_numbers(new_client):
    async with new_client() as teacher, new_client() as student:
        await signup(teacher)
        exam = await open_exam(teacher)
        session_id = (await join(student, exam["joinCode"]))["sessionId"]
        r = await student.post("/api/candidate/snapshot", json={"document": document_for(session_id, ANSWER)})
        assert r.status_code == 200
        status = (await teacher.get(f"/api/teacher/exams/{exam['id']}/candidates")).json()[0]
        assert status["questionsAnswered"] == 1 and status["words"] == 15 and status["state"] == "writing"
        resumed = (await student.get("/api/candidate/session")).json()
        assert resumed["document"]["answers"][0]["paragraphs"][0]["sentences"][1]["text"] == ANSWER["q1-s2"]


async def test_live_feed_streams_a_snapshot_then_updates(app, new_client):
    async with new_client() as teacher, new_client() as student:
        await signup(teacher)
        exam = await open_exam(teacher)
        await join(student, exam["joinCode"])
        state = app.state.lekhak
        queue = state.live.subscribe(exam["id"])
        await student.post(
            "/api/candidate/snapshot",
            json={"document": document_for((await student.get("/api/candidate/session")).json()["sessionId"], ANSWER)},
        )
        message = await asyncio.wait_for(queue.get(), timeout=2)
        assert message["type"] == "candidate" and message["candidate"]["words"] == 15
        state.live.unsubscribe(exam["id"], queue)


async def test_login_is_rate_limited(client: httpx.AsyncClient):
    statuses = [
        (await client.post("/api/auth/login", json={"email": "x@example.com", "password": "p"})).status_code
        for _ in range(31)
    ]
    assert statuses[:30] == [401] * 30 and statuses[30] == 429


async def test_speech_is_cached(client: httpx.AsyncClient, sarvam: FakeSarvam):
    body = {"text": "Question one.", "language": "en-IN"}
    first = await client.post("/api/speech", json=body)
    second = await client.post("/api/speech", json=body)
    assert first.content == second.content == b"mp3:1.0:shubh:Question one."
    assert first.headers["content-type"] == "audio/mpeg"
    assert sarvam.calls.count("tts:1.0:shubh") == 1


async def test_speech_cache_keeps_each_pace_and_voice_apart(client: httpx.AsyncClient, sarvam: FakeSarvam):
    """TASKS 4.5: a faster pace or another voice must never be served the cached normal-speed audio."""
    text = {"text": "Paragraph two, sentence three of four.", "language": "en-IN"}
    normal = (await client.post("/api/speech", json=text)).content
    faster = (await client.post("/api/speech", json={**text, "pace": 1.5})).content
    priya = (await client.post("/api/speech", json={**text, "pace": 1.5, "speaker": "priya"})).content
    again = (await client.post("/api/speech", json={**text, "pace": 1.5, "speaker": "priya"})).content
    assert len({normal, faster, priya}) == 3 and again == priya
    assert sarvam.calls == ["tts:1.0:shubh", "tts:1.5:shubh", "tts:1.5:priya"]
    assert (await client.post("/api/speech", json={**text, "pace": 3})).status_code == 400
    assert (await client.post("/api/speech", json={**text, "speaker": "anushka"})).status_code == 400


async def test_scanned_paper_import_runs_in_the_background(new_client, sarvam: FakeSarvam):
    sarvam.chat_reply = {
        "title": "Science",
        "subject": "Biology",
        "questions": [{"text": "Q1. What is photosynthesis? (2 marks)", "marks": 2, "lang": "en-IN"}],
    }
    async with new_client() as teacher:
        await signup(teacher)
        started = await teacher.post(
            "/api/teacher/papers/import?name=paper.pdf",
            content=b"%PDF-1.4",
            headers={"content-type": "application/pdf"},
        )
        assert started.status_code == 202, started.text
        result = started.json()
        for _ in range(50):
            if result["status"] in ("done", "failed"):
                break
            await asyncio.sleep(0.02)
            result = (await teacher.get(f"/api/teacher/imports/{result['id']}")).json()
        assert result["status"] == "done", result["error"]
        assert result["draft"]["questions"][0] == {
            "text": "What is photosynthesis?",
            "marks": 2.0,
            "lang": "en-IN",
            "terms": [],
        }


async def test_paper_vocabulary_is_generated_on_save(new_client, sarvam: FakeSarvam):
    sarvam.chat_reply = {"terms": ["chlorophyll", "sunlight", "  ", "chlorophyll"]}
    async with new_client() as teacher:
        await signup(teacher)
        p = await teacher.post(
            "/api/teacher/papers",
            json={"title": "Bio", "questions": [{"text": "What is photosynthesis?", "marks": 1, "lang": "en-IN"}]},
        )
        assert p.json()["questions"][0]["terms"] == ["chlorophyll", "sunlight"]


# ── AI guards (code, not the model, has the last word) ─────


def _reply(**over):
    return {
        "action": "replace",
        "target": None,
        "find": "Akbar",
        "replaceWith": "Aurangzeb",
        "letters": None,
        "spoken": None,
        "number": None,
        "say": None,
        **over,
    }


SENTENCES = [SentenceText(id="q1-s1", text="First, the rulers after Akbar were weak.")]
REQUEST = CommandRequest(text="Replace Agba with Aurangzeb", sentences=SENTENCES, question_number=1, question_count=2)


@pytest.mark.parametrize(
    ("reply", "expected"),
    [
        (_reply(), {"type": "action", "action": "replace", "find": "Akbar", "replaceWith": "Aurangzeb"}),
        (_reply(find="Agba"), {"type": "action", "action": "replace", "find": "Akbar", "replaceWith": "Aurangzeb"}),
        (_reply(replaceWith="Aurangzeb and the Maratha wars"), None),
        (_reply(find="Babur"), None),
    ],
    ids=["resolved", "misheard-word-copied", "invented-words-refused", "not-in-answer"],
)
async def test_ai_command_guard(reply, expected):
    outcome = await Ai(FakeSarvam(chat_reply=reply)).interpret_command(REQUEST)
    assert (outcome.action.wire() if outcome.action else None) == expected


def test_text_guards():
    assert closest_phrase("rulers after Agba", SENTENCES) == "rulers after Akbar"
    assert closest_phrase("emperor", SENTENCES) is None
    assert comes_from_speech("Aurangzeb", "replace agba with aurangzib")
    assert not comes_from_speech("Shah Jahan", "replace agba with aurangzib")
    assert (
        repair_latex(json.loads('"6CO_2 \\rightarrow x \\frac{1}{2} \\times 3"'))
        == "6CO_2 \\rightarrow x \\frac{1}{2} \\times 3"
    )


@pytest.mark.parametrize(
    ("email", "ok"),
    [
        ("demo.teacher@lekhak.test", True),
        ("A.Rao@School.edu.in", True),
        ("bad@", False),
        (".x@y.com", False),
        ("a..b@c.com", False),
    ],
)
async def test_email_rules_match_the_web_contract(client: httpx.AsyncClient, email: str, ok: bool):
    r = await client.post("/api/auth/signup", json={"name": "T", "email": email, "password": "correct-horse"})
    assert (r.status_code == 201) is ok, r.text


async def test_empty_vocabulary_reply_is_retried_once():
    replies = iter([{"terms": []}, {"terms": ["क्लोरोफिल", "chlorophyll"]}])
    sarvam = FakeSarvam(chat_reply=lambda _name: next(replies))
    assert await Ai(sarvam).terms_for("प्रकाश संश्लेषण क्या है?", "Science", "hi-IN") == ["क्लोरोफिल", "chlorophyll"]
    assert sarvam.calls.count("chat:terms") == 2
