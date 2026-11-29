"""Survey features (survey.md, S-numbers)."""

from lekhak_api.services.hashing import hash_layout, hash_text
from tests.conftest import FakeSarvam
from tests.test_attestation import dictate, sitting, verdicts

# ── S3: say a sentence again by its number ──


async def test_a_rewritten_sentence_still_verifies(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    for i, text in enumerate(["The rulers were weak.", "Taxes were hi.", "Trade fell."], start=1):
        tid, audio = await dictate(student, sarvam, text, f"clip-{i}".encode())
        r = await w.write("insert", f"q1-s{i}", text, source="voice", audioHash=audio, transcriptId=tid)
        assert r.status_code == 201
    # "Rewrite sentence 2", then the new dictation: the browser logs a delete of q1-s2 and an insert of a new
    # sentence in the same place, both with the final layout (as ExamController.commit does).
    tid, audio = await dictate(student, sarvam, "Taxes were high.", b"clip-4")
    w.sentences["q1-s4"] = ("Taxes were high.", "text")
    w.paragraphs = [["q1-s1", "q1-s4", "q1-s3"]]
    del w.sentences["q1-s2"]
    layout = hash_layout(w.document())
    voice = {"source": "voice", "layoutHash": layout}
    assert (await w.send(op="delete", sentenceId="q1-s2", **voice)).status_code == 201
    inserted = await w.send(
        op="insert",
        sentenceId="q1-s4",
        textHash=hash_text("Taxes were high."),
        audioHash=audio,
        transcriptId=tid,
        **voice,
    )
    assert inserted.status_code == 201
    await w.submit()
    ok, sentences = await verdicts(teacher, w.session_id)
    assert ok is True
    assert sentences == [("ok", "spoken")] * 3


async def test_a_rewrite_with_words_never_heard_is_flagged(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "Taxes were hi.", b"clip-1")
    assert (
        await w.write("insert", "q1-s1", "Taxes were hi.", source="voice", audioHash=audio, transcriptId=tid)
    ).status_code == 201
    # The replacement claims the old clip but different words: no transcript has them.
    w.sentences["q1-s2"] = ("Taxes were very high.", "text")
    w.paragraphs = [["q1-s2"]]
    del w.sentences["q1-s1"]
    voice = {"source": "voice", "layoutHash": hash_layout(w.document())}
    await w.send(op="delete", sentenceId="q1-s1", **voice)
    await w.send(
        op="insert",
        sentenceId="q1-s2",
        textHash=hash_text("Taxes were very high."),
        audioHash=audio,
        transcriptId=tid,
        **voice,
    )
    await w.submit()
    ok, _ = await verdicts(teacher, w.session_id)
    assert ok is False


# ── S10: a rating and a complaint after submitting ──


async def test_feedback_only_after_submit_and_never_touches_the_signed_sheet(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The rulers were weak.", b"clip-1")
    await w.write("insert", "q1-s1", "The rulers were weak.", source="voice", audioHash=audio, transcriptId=tid)
    early = await student.post("/api/candidate/feedback", json={"rating": 4})
    assert early.status_code == 409
    await w.submit()
    before = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()
    assert before["feedback"] is None
    assert (await student.post("/api/candidate/feedback", json={})).status_code == 400
    assert (await student.post("/api/candidate/feedback", json={"rating": 6})).status_code == 400
    sent = await student.post(
        "/api/candidate/feedback", json={"rating": 2, "comment": "The fan was too loud for the microphone."}
    )
    assert sent.status_code == 200 and sent.json()["rating"] == 2
    after = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()
    assert (
        after["feedback"]["rating"] == 2 and after["feedback"]["comment"] == "The fan was too loud for the microphone."
    )
    assert after["sealed"] == before["sealed"] and after["verify"]["ok"] is True
    # The comment is stored encrypted, not as plain text.
    from lekhak_api.models import ExamSessionRow

    async with student._transport.app.state.lekhak.sessions() as db:  # type: ignore[attr-defined]
        row = await db.get(ExamSessionRow, w.session_id)
        assert row.feedback_enc and b"fan was too loud" not in row.feedback_enc


# ── C9: the voice profile learns from the student's corrections ──


def test_only_a_mishearing_counts_as_a_correction():
    from lekhak_api.routers.candidate import is_mishearing

    assert is_mishearing("Agba", "Akbar")
    assert is_mishearing("Plasy", "Plassey")
    assert is_mishearing("", "Aurangzeb")  # spelled out
    assert not is_mishearing("weak", "feeble")  # a change of wording
    assert not is_mishearing("Akbar", "akbar")


async def test_a_corrected_word_joins_the_voice_profile(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    learn = lambda **b: student.post("/api/candidate/voice/learn", json=b)  # noqa: E731
    assert (await learn(heard="Agba", meant="Akbar")).json() == {"added": True}
    assert (await learn(heard="Agba", meant="Akbar")).json() == {"added": False}  # already there
    assert (await learn(heard="weak", meant="feeble")).json() == {"added": False}
    assert (await learn(heard="", meant="Aurangzeb")).json() == {"added": True}
    students = (await teacher.get("/api/teacher/students")).json()
    keyterms = next(s for s in students if s["rollNumber"] == "12")["keyterms"]
    assert "Akbar" in keyterms and "Aurangzeb" in keyterms and "feeble" not in keyterms
