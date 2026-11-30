"""Survey S1: multiple-choice questions. A chosen option must be named in the student's own recording."""

import pytest

from lekhak_api.services.attest import choice_heard
from lekhak_api.services.hashing import sha256_hex
from tests.conftest import FakeSarvam
from tests.test_attestation import Writer, verdicts
from tests.test_exam_flow import RULES, join, signup, speak

OPTIONS = ["Oxygen", "Carbon dioxide", "Nitrogen"]


async def mcq_sitting(new_client, **rules):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    await teacher.post("/api/teacher/students", json={"name": "Aarti", "rollNumber": "12", "language": "en-IN"})
    paper = {
        "title": "Science",
        "generateTerms": False,
        "questions": [{"text": "Which gas do plants take in?", "marks": 1, "lang": "en-IN", "options": OPTIONS}],
    }
    p = (await teacher.post("/api/teacher/papers", json=paper)).json()
    assert p["questions"][0]["options"] == OPTIONS
    exam = (
        await teacher.post("/api/teacher/exams", json={"title": "MCQ", "paperId": p["id"], "rules": {**RULES, **rules}})
    ).json()
    await teacher.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "open"})
    w = Writer(student, (await join(student, exam["joinCode"]))["sessionId"])
    await w.start()
    return teacher, student, w


async def choose(student, w: Writer, sarvam: FakeSarvam, heard: str, letter: str, clip: bytes, sid: str = "q1-s1"):
    said = await speak(student, sarvam, heard, clip, mode="command")
    r = await w.write(
        "insert",
        sid,
        letter,
        kind="choice",
        source="command",
        audioHash=sha256_hex(clip),
        transcriptId=said["transcriptId"],
        detail="choice",
    )
    assert r.status_code == 201, r.text


@pytest.mark.parametrize(
    ("heard", "letter", "ok"),
    [
        ("answer B", "B", True),
        ("option two", "B", True),
        ("my answer is carbon dioxide", "B", True),
        ("उत्तर बी", "B", True),
        ("answer B", "C", False),  # the browser wrote a different option from the one said
        ("answer B", "D", False),  # not an option at all
    ],
)
async def test_a_choice_verifies_only_when_the_student_named_it(new_client, sarvam: FakeSarvam, heard, letter, ok):
    teacher, student, w = await mcq_sitting(new_client)
    await choose(student, w, sarvam, heard, letter, b"cmd-1")
    await w.submit()
    verified, sentences = await verdicts(teacher, w.session_id)
    assert verified is ok
    assert sentences == [("ok" if ok else "unattested", "voice_edit")]


def test_choice_heard_by_letter_number_or_words():
    assert choice_heard("A", OPTIONS, ["choose a"])
    assert choice_heard("C", OPTIONS, ["third option"])
    assert choice_heard("B", OPTIONS, ["it is carbon dioxide"])
    assert not choice_heard("B", OPTIONS, ["nitrogen"])


async def test_a_typed_choice_follows_the_keyboard_rule(new_client, sarvam: FakeSarvam):
    teacher, student, w = await mcq_sitting(new_client, allowKeyboard=False)
    await w.write("insert", "q1-s1", "A", kind="choice", source="keyboard", detail="choice")
    await w.submit()
    verified, sentences = await verdicts(teacher, w.session_id)
    assert verified is False and sentences == [("unattested", "typed")]
