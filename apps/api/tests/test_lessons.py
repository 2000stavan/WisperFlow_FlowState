"""Lesson mode: teachers share lessons with a code; students listen and ask, answered from the lesson only."""

from lekhak_api.services.ai import _in_lesson, _plain, _sentences_about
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
    # Without headings, short paragraphs are grouped (lines inside a paragraph are joined).
    paragraphs = split_sections("First paragraph.\n\nSecond one,\nover two lines.\n\n\n")
    assert [(s.heading, s.text) for s in paragraphs] == [("", "First paragraph.\n\nSecond one, over two lines.")]
    long = split_sections("\n\n".join(f"Paragraph {i} " + "word " * 40 for i in range(8)))
    assert 3 <= len(long) <= 5 and all(len(s.text) >= 150 for s in long)
    intro = split_sections("An introduction.\n# Part one\nBody.")
    assert [s.heading for s in intro] == ["", "Part one"]
    assert normalize_code(" l7k 2qx ") == "L7K2QX"


def test_a_pasted_document_with_numbered_headings_gets_sections():
    """Seen live: pasted with one line per paragraph and no #, it became 42 one-line sections."""
    text = (
        "Decline of the Mughal Empire (1707–1857)\nThe empire weakened after 1707.\n\n"
        "1. Major Causes of Decline\n1. Weak Successors\n\nThe emperors were weak.\n\nNobles controlled them.\n\n"
        "2. Wars of Succession\n\nSons fought for the throne.\n\n"
        "5. Foreign Invasions\n\nIn 1739, Nadir Shah invaded Delhi."
    )
    sections = split_sections(text)
    assert [s.heading for s in sections] == [
        "Decline of the Mughal Empire (1707–1857)",
        "1. Major Causes of Decline: 1. Weak Successors",
        "2. Wars of Succession",
        "5. Foreign Invasions",
    ]
    assert sections[1].text == "The emperors were weak.\n\nNobles controlled them."
    # A numbered line that is a sentence is text, not a heading.
    assert len(split_sections("1. Rulers were weak.\n\n2. Taxes were high.")) == 1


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


async def test_a_student_can_listen_and_ask_in_another_language(new_client, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    lesson = (await teacher.post("/api/teacher/lessons", json=LESSON)).json()
    code = (await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).json()["shareCode"]

    hindi = (await student.get(f"/api/lesson/{code}?lang=hi-IN")).json()
    assert hindi["language"] == "hi-IN" and hindi["sourceLanguage"] == "en-IN" and hindi["translated"] is True
    assert hindi["sections"][1] == {"heading": "[hi-IN] Invasions", "text": "[hi-IN] In 1739 Nadir Shah invaded Delhi."}
    calls = len([c for c in sarvam.calls if c.startswith("translate:en-IN:hi-IN")])
    assert calls == 4  # two headings, two paragraphs

    # Translated once per language: opening it again uses the saved translation.
    await student.get(f"/api/lesson/{code}?lang=hi-IN")
    assert len([c for c in sarvam.calls if c.startswith("translate:en-IN:hi-IN")]) == calls
    english = (await student.get(f"/api/lesson/{code}")).json()
    assert english["translated"] is False and english["sections"][1]["heading"] == "Invasions"

    # Answers come from the lesson as the student hears it, in their language.
    sarvam.chat_reply = {
        "quote": "[hi-IN] In 1739 Nadir Shah invaded Delhi.",
        "answer": "1739 में नादिर शाह ने दिल्ली पर हमला किया।",
    }
    r = await student.post(
        f"/api/lesson/{code}/ask", json={"question": "दिल्ली पर किसने हमला किया?", "section": 1, "language": "hi-IN"}
    )
    assert r.json() == {"answer": "1739 में नादिर शाह ने दिल्ली पर हमला किया।", "covered": True}
    sarvam.chat_reply = {"quote": "", "answer": "x"}
    r = await student.post(
        f"/api/lesson/{code}/ask", json={"question": "अकबर कौन था?", "section": 0, "language": "hi-IN"}
    )
    assert r.json() == {"answer": "यह पाठ इस बारे में नहीं बताता। आप अपने शिक्षक से पूछ सकते हैं।", "covered": False}
    # Languages without a written "not covered" reply get it translated.
    r = await student.post(f"/api/lesson/{code}/ask", json={"question": "Who?", "section": 0, "language": "ta-IN"})
    assert r.json()["answer"].startswith("[ta-IN] This lesson doesn't cover that.")

    assert (await student.get(f"/api/lesson/{code}?lang=xx-YY")).status_code == 400


def test_hindi_quotes_and_key_words_match_with_vowel_signs():
    """Seen live: vowel signs were dropped ("नादिर" → "न द र"), so Hindi answers were refused."""
    assert _plain("नादिर शाह ने, दिल्ली पर!") == "नादिर शाह ने दिल्ली पर"
    sections = split_sections("# आक्रमण\n1739 में फारस के नादिर शाह ने दिल्ली पर आक्रमण किया और मयूर सिंहासन ले लिया।")
    assert _in_lesson("नादिर शाह ने दिल्ली पर आक्रमण किया और मयूर सिंहासन ले लिया", sections)
    assert not _in_lesson("अकबर एक महान सम्राट था", sections)
    assert _sentences_about("नादिर शाह ने क्या लिया?", sections)


async def test_a_placeholder_quote_gets_a_second_try_with_the_lesson_sentences(new_client, sarvam: FakeSarvam):
    """Seen live: the model "quoted" "..." for a question the lesson answers."""
    teacher, student = new_client(), new_client()
    await signup(teacher)
    lesson = (await teacher.post("/api/teacher/lessons", json=LESSON)).json()
    code = (await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).json()["shareCode"]
    replies = iter(
        [{"quote": "...", "answer": "..."}, {"quote": "In 1739 Nadir Shah invaded Delhi.", "answer": "In 1739."}]
    )
    sarvam.chat_reply = lambda _: next(replies)
    r = await student.post(f"/api/lesson/{code}/ask", json={"question": "When did Nadir Shah invade?", "section": 1})
    assert r.json() == {"answer": "In 1739.", "covered": True}
    assert sarvam.calls.count("chat:lesson_answer") == 2


async def test_when_the_model_fails_twice_the_matching_lesson_sentence_is_read(new_client, sarvam: FakeSarvam):
    teacher, student = new_client(), new_client()
    await signup(teacher)
    lesson = (await teacher.post("/api/teacher/lessons", json=LESSON)).json()
    code = (await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).json()["shareCode"]
    sarvam.chat_reply = {"quote": "...", "answer": "..."}
    r = await student.post(f"/api/lesson/{code}/ask", json={"question": "What did Nadir Shah do?", "section": 1})
    assert r.json() == {"answer": "The lesson says: In 1739 Nadir Shah invaded Delhi.", "covered": True}
    # No lesson sentence shares the question's words: still "not covered", never an invented answer.
    r = await student.post(f"/api/lesson/{code}/ask", json={"question": "Who was Akbar?", "section": 0})
    assert r.json()["covered"] is False


async def test_questions_asked_in_the_same_millisecond_keep_their_order(new_client, sarvam: FakeSarvam, monkeypatch):
    """Seen as a flaky test on Windows: two questions saved within one clock tick came back in either order."""
    import lekhak_api.routers.lessons as lessons_router

    teacher, student = new_client(), new_client()
    await signup(teacher)
    lesson = (await teacher.post("/api/teacher/lessons", json=LESSON)).json()
    code = (await teacher.post(f"/api/teacher/lessons/{lesson['id']}/share", json={"shared": True})).json()["shareCode"]
    monkeypatch.setattr(lessons_router, "now_iso", lambda: "2026-11-30T10:00:00.000Z")
    sarvam.chat_reply = {"quote": "", "answer": ""}
    for q in ("First?", "Second?", "Third?"):
        await student.post(f"/api/lesson/{code}/ask", json={"question": q, "section": 0})
    asked = (await teacher.get(f"/api/teacher/lessons/{lesson['id']}/questions")).json()
    assert [q["question"] for q in asked] == ["Third?", "Second?", "First?"]
