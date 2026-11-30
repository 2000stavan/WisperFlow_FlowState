"""Lesson mode, "quiz me": questions from lesson sentences only; answers judged; the teacher sees how each section went."""

from lekhak_api.services.ai import _by_words, _gap_question
from lekhak_api.services.sarvam import SarvamError
from tests.conftest import FakeSarvam
from tests.test_exam_flow import join, open_exam, signup
from tests.test_lessons import LESSON

GOOD = {"question": "Who invaded Delhi in 1739?", "answer": "Nadir Shah", "quote": "In 1739 Nadir Shah invaded Delhi."}


async def _shared(new_client):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    lesson = (await teacher.post("/api/teacher/lessons", json=LESSON)).json()
    code = (await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).json()["shareCode"]
    return teacher, student, lesson, code


async def test_quiz_questions_come_from_lesson_sentences(new_client, sarvam: FakeSarvam):
    _, student, _, code = await _shared(new_client)
    sarvam.chat_reply = {"question": "Who invaded Delhi in 1739?", "answer": "Nadir Shah"}
    r = await student.post(f"/api/lesson/{code}/quiz", json={"section": 1})
    assert r.status_code == 200, r.text
    # One question per lesson sentence the server picked; the quote is that sentence, word for word.
    assert r.json() == {"questions": [dict(GOOD, section=1)]}
    assert sarvam.calls.count("chat:lesson_quiz") == 1

    # The whole lesson: a question from each section, in the lesson's order.
    r = await student.post(f"/api/lesson/{code}/quiz", json={"count": 3})
    assert [q["section"] for q in r.json()["questions"]] == [0, 1]


async def test_when_the_ai_fails_the_question_is_the_sentence_with_a_gap(new_client, sarvam: FakeSarvam):
    _, student, _, code = await _shared(new_client)
    # An answer that isn't in the sentence, or a question that gives the answer away: not used.
    for reply in (
        {"question": "Who was Akbar?", "answer": "Akbar"},
        {"question": "Did Nadir Shah invade?", "answer": "Nadir Shah"},
    ):
        sarvam.chat_reply = reply
        r = await student.post(f"/api/lesson/{code}/quiz", json={"section": 1})
        assert r.json()["questions"] == [
            {
                "question": "Fill in the gap: In … blank … Nadir Shah invaded Delhi.",
                "answer": "1739",
                "quote": GOOD["quote"],
                "section": 1,
            }
        ]

    async def down(*_args, **_kw):
        raise SarvamError("down", 502, "unreachable")

    sarvam.chat_json = down  # type: ignore[method-assign]
    r = await student.post(f"/api/lesson/{code}/quiz", json={"section": 1, "language": "en-IN"})
    assert r.json()["questions"][0]["answer"] == "1739"
    # In Hindi and Marathi the gap is said in that language; a name is taken out whole when there is no number.
    gap = _gap_question("1739 में फारस के नादिर शाह ने दिल्ली पर आक्रमण किया।", 0, "hi-IN")
    assert gap.question.startswith("खाली जगह भरिए: … खाली …") and gap.answer == "1739"
    assert _gap_question("Then Nadir Shah took the Peacock Throne away.", 0, "en-IN").answer == "Nadir Shah"


async def test_answers_are_judged_and_the_teacher_sees_sections_without_names(new_client, sarvam: FakeSarvam):
    teacher, student, lesson, code = await _shared(new_client)
    check = dict(GOOD, expected=GOOD["answer"], section=1)
    del check["answer"]

    # The expected answer said in other words around it: right, without asking the AI.
    r = await student.post(f"/api/lesson/{code}/quiz/check", json=dict(check, said="I think it was nadir shah"))
    assert r.json() == {"verdict": "right", "feedback": ""}
    assert "chat:lesson_quiz_check" not in sarvam.calls

    sarvam.chat_reply = {"verdict": "partly", "feedback": "It was Nadir Shah of Persia."}
    r = await student.post(f"/api/lesson/{code}/quiz/check", json=dict(check, said="a Persian king"))
    assert r.json() == {"verdict": "partly", "feedback": "It was Nadir Shah of Persia."}
    # Nothing said is wrong, also without the AI.
    r = await student.post(f"/api/lesson/{code}/quiz/check", json=dict(check, said="  "))
    assert r.json()["verdict"] == "wrong"

    # Only questions about this lesson can be checked: it isn't a free AI marker.
    r = await student.post(
        f"/api/lesson/{code}/quiz/check", json=dict(check, quote="Photosynthesis makes food in leaves.", said="x")
    )
    assert r.status_code == 400

    stats = (await teacher.get(f"/api/teacher/lessons/{lesson['id']}/quiz")).json()
    assert stats == [{"section": 1, "answered": 3, "right": 1, "partly": 1}]
    other = new_client()
    await signup(other, "other@example.com")
    assert (await other.get(f"/api/teacher/lessons/{lesson['id']}/quiz")).status_code == 404
    # Deleting the lesson deletes its quiz results.
    assert (await teacher.delete(f"/api/teacher/lessons/{lesson['id']}")).status_code == 200


async def test_without_the_ai_answers_are_judged_by_key_words(new_client, sarvam: FakeSarvam):
    _, student, _, code = await _shared(new_client)

    async def down(*_args, **_kw):
        raise SarvamError("down", 502, "unreachable")

    sarvam.chat_json = down  # type: ignore[method-assign]
    check = {"question": "Who invaded?", "expected": "Nadir Shah of Persia", "quote": GOOD["quote"], "section": 1}
    r = await student.post(f"/api/lesson/{code}/quiz/check", json=dict(check, said="Shah of Persia, Nadir"))
    assert r.json()["verdict"] == "right"
    assert _by_words("Nadir Shah of Persia", "the shah") == "partly"
    assert _by_words("Nadir Shah", "Akbar") == "wrong"


async def test_the_quiz_is_closed_during_a_running_exam(new_client, sarvam: FakeSarvam):
    teacher, student, _, code = await _shared(new_client)
    exam = await open_exam(teacher)
    await join(student, exam["joinCode"])
    sarvam.chat_reply = {"question": GOOD["question"], "answer": GOOD["answer"]}
    assert (await student.post(f"/api/lesson/{code}/quiz", json={})).status_code == 403
    check = {"question": "Who?", "expected": "Nadir Shah", "quote": GOOD["quote"], "said": "Nadir Shah"}
    assert (await student.post(f"/api/lesson/{code}/quiz/check", json=check)).status_code == 403
