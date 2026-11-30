"""Lesson mode: teachers share lessons with a code; students listen and ask, answered from the lesson only."""

from lekhak_api.services.lessons import normalize_code, split_sections
from tests.conftest import FakeSarvam
from tests.test_exam_flow import join, open_exam, signup

LESSON = {
    "title": "The decline of the Mughal Empire",
    "subject": "History",
    "language": "en-IN",
    "text": "# Weak rulers\nAfter Aurangzeb died in 1707,\nthe rulers after him were weak.\n\n# Invasions\nIn 1739 Nadir Shah invaded Delhi.",
}


def test_sections_come_from_headings_or_paragraphs():
    with_headings = split_sections(LESSON["text"])
    assert [(s.heading, s.text) for s in with_headings] == [
        ("Weak rulers", "After Aurangzeb died in 1707, the rulers after him were weak."),
        ("Invasions", "In 1739 Nadir Shah invaded Delhi."),
    ]
    paragraphs = split_sections("First paragraph.\n\nSecond one,\nover two lines.\n\n\n")
    assert [(s.heading, s.text) for s in paragraphs] == [("", "First paragraph."), ("", "Second one, over two lines.")]
    intro = split_sections("An introduction.\n# Part one\nBody.")
    assert [s.heading for s in intro] == ["", "Part one"]
    assert normalize_code(" l7k 2qx ") == "L7K2QX"


async def test_a_teacher_shares_a_lesson_and_a_student_opens_it_with_the_code(new_client):
    teacher, other, student = new_client(), new_client(), new_client()
    await signup(teacher)
    await signup(other, "other@example.com")

    lesson = (await teacher.post("/api/teacher/lessons", json=LESSON)).json()
    assert lesson["shareCode"] is None and len(lesson["sections"]) == 2

    # Another teacher can't see, change or share it.
    assert (await other.get(f"/api/teacher/lessons/{lesson['id']}")).status_code == 404
    assert (await other.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).status_code == 404
    assert (await other.get("/api/teacher/lessons")).json() == []

    shared = (await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).json()
    code = shared["shareCode"]
    assert code and len(code) == 6

    # The student types it in lower case with a space; no sign-in needed.
    opened = await student.get(f"/api/lesson/{code[:3].lower()} {code[3:].lower()}")
    assert opened.status_code == 200
    assert opened.json()["title"] == LESSON["title"]
    assert [s["heading"] for s in opened.json()["sections"]] == ["Weak rulers", "Invasions"]
    assert "text" not in opened.json()  # sections only; the teacher's raw text stays with the teacher

    # Stopping sharing closes the old code.
    await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": False})
    assert (await student.get(f"/api/lesson/{code}")).status_code == 404

    assert (await teacher.delete(f"/api/teacher/lessons/{lesson['id']}")).status_code == 200
    assert (await teacher.get("/api/teacher/lessons")).json() == []


async def test_questions_are_answered_from_the_lesson_and_kept_without_names(new_client, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    lesson = (await teacher.post("/api/teacher/lessons", json=LESSON)).json()
    code = (await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).json()["shareCode"]

    sarvam.chat_reply = {"quote": "In 1739 Nadir Shah invaded Delhi.", "answer": "Nadir Shah invaded Delhi in 1739."}
    r = await student.post(f"/api/lesson/{code}/ask", json={"question": "Who invaded Delhi?", "section": 1})
    assert r.status_code == 200, r.text
    assert r.json() == {"answer": "Nadir Shah invaded Delhi in 1739.", "covered": True}
    assert "chat:lesson_answer" in sarvam.calls

    # No lesson sentence behind it: the student hears the fixed reply, never the model's own knowledge.
    sarvam.chat_reply = {"quote": "", "answer": "The Marathas were warriors from the Deccan."}
    r = await student.post(f"/api/lesson/{code}/ask", json={"question": "Who were the Marathas?", "section": 9})
    assert r.json() == {"answer": "This lesson doesn't cover that. You could ask your teacher.", "covered": False}
    # A "quote" that isn't in the lesson counts as none.
    sarvam.chat_reply = {"quote": "Akbar was the greatest Mughal.", "answer": "Akbar was the greatest Mughal."}
    r = await student.post(f"/api/lesson/{code}/ask", json={"question": "Who was Akbar?", "section": 0})
    assert r.json()["covered"] is False and "Akbar" not in r.json()["answer"]
    # A real quote but no answer: the lesson's own sentence is read.
    sarvam.chat_reply = {"quote": "after Aurangzeb died in 1707", "answer": " "}
    r = await student.post(f"/api/lesson/{code}/ask", json={"question": "When did Aurangzeb die?", "section": 0})
    assert r.json() == {"answer": "after Aurangzeb died in 1707", "covered": True}

    asked = (await teacher.get(f"/api/teacher/lessons/{lesson['id']}/questions")).json()
    assert [(q["question"], q["section"], q["covered"]) for q in asked] == [
        ("When did Aurangzeb die?", 0, True),
        ("Who was Akbar?", 0, False),
        ("Who were the Marathas?", 1, False),  # section 9 doesn't exist: kept as the last one
        ("Who invaded Delhi?", 1, True),
    ]
    assert set(asked[0]) == {"question", "section", "covered", "createdAt"}  # no student, device or address
    assert (await teacher.get("/api/teacher/lessons")).json()[0]["questionCount"] == 4


async def test_explain_this_section_rewrites_only_that_section(new_client, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    lesson = (await teacher.post("/api/teacher/lessons", json=LESSON)).json()
    code = (await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).json()["shareCode"]
    sarvam.chat_reply = lambda name: {"text": "Nadir Shah attacked Delhi in 1739."} if name == "lesson_explain" else {}
    r = await student.post(
        f"/api/lesson/{code}/ask", json={"question": "Explain this section more simply", "section": 1}
    )
    assert r.json() == {"answer": "Nadir Shah attacked Delhi in 1739.", "covered": True}
    assert sarvam.calls[-1] == "chat:lesson_explain"
    # Too little to be an explanation (seen live: only the heading came back): the section itself is read.
    sarvam.chat_reply = {"text": "Invasions"}
    short = await student.post(f"/api/lesson/{code}/ask", json={"question": "इसे आसान भाषा में समझाओ", "section": 1})
    assert short.json() == {"answer": "In 1739 Nadir Shah invaded Delhi.", "covered": True}


async def test_lessons_are_closed_to_a_student_in_a_running_exam(new_client, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    exam = await open_exam(teacher)
    lesson = (await teacher.post("/api/teacher/lessons", json=LESSON)).json()
    code = (await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).json()["shareCode"]
    assert code != exam["joinCode"]

    await join(student, exam["joinCode"])
    sarvam.chat_reply = {"quote": "In 1739 Nadir Shah invaded Delhi.", "answer": "In 1739."}
    refused = await student.post(f"/api/lesson/{code}/ask", json={"question": "When?", "section": 0})
    assert refused.status_code == 403
    assert refused.json()["error"] == "Lesson mode is closed while you are taking an exam."
    assert (await student.get(f"/api/lesson/{code}")).status_code == 403  # an open lesson would be an open textbook
    assert (await new_client().get(f"/api/lesson/{code}")).status_code == 200  # anyone not in an exam is fine
