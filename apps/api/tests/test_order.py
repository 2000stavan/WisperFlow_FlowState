"""Phase 4: the order of sentences is witnessed, not only their words.

Before Phase 4 the log said which text each sentence id had, but not where it stood. A modified browser
could rearrange real, witnessed sentences into a different answer and verification would not notice.
Now every change carries the answer's structure (layoutHash), moves are logged, and verification
compares the submitted order with the last witnessed one.
"""

from fastapi import FastAPI

from lekhak_api.models import LogEntryRow
from lekhak_api.security import now_iso
from lekhak_api.services.hashing import hash_layout, hash_text, latest_layout_hash, sha256_hex
from tests.conftest import FakeSarvam
from tests.test_attestation import dictate, sitting
from tests.test_exam_flow import speak

SENTENCES = {
    "q1-s1": "The rulers after Aurangzeb were weak.",
    "q1-s2": "The empire was too large to control.",
    "q1-s3": "The Marathas grew stronger.",
}


async def write_three(student, sarvam: FakeSarvam, w) -> tuple[str, str]:
    tid, audio = await dictate(student, sarvam, " ".join(SENTENCES.values()), b"clip-three")
    for sid, text in SENTENCES.items():
        assert (
            await w.write("insert", sid, text, source="voice", audioHash=audio, transcriptId=tid)
        ).status_code == 201
    return tid, audio


async def review(teacher, session_id: str) -> dict:
    return (await teacher.get(f"/api/teacher/sessions/{session_id}")).json()["verify"]


async def test_a_spoken_move_verifies_in_its_new_order(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    await write_three(student, sarvam, w)
    # "move this sentence up" on sentence 3: a command clip. No words change, so no words need attesting,
    # but the entry still points at the server's record of the command.
    command = await speak(student, sarvam, "move this sentence up", b"clip-move", mode="command")
    moved = await w.move(
        [["q1-s1", "q1-s3", "q1-s2"]],
        "q1-s3",
        audioHash=sha256_hex(b"clip-move"),
        transcriptId=command["transcriptId"],
        detail="move_up",
    )
    assert moved.status_code == 201, moved.text
    await w.submit()
    verify = await review(teacher, w.session_id)
    assert verify["ok"] is True and verify["layout"] == "ok"
    assert [s["sentenceId"] for s in verify["sentences"]] == ["q1-s1", "q1-s3", "q1-s2"]


async def test_reordering_outside_the_exam_is_caught(new_client, sarvam: FakeSarvam):
    """Every sentence is genuine and witnessed; only the order was changed on the laptop. Must not verify."""
    teacher, student, w = await sitting(new_client)
    await write_three(student, sarvam, w)
    swapped = w.document([["q1-s3", "q1-s2", "q1-s1"]])
    r = await student.post("/api/candidate/submit", json={"document": swapped, "chain": w.chain})
    assert r.status_code == 200, r.text
    verify = await review(teacher, w.session_id)
    assert verify["layout"] == "modified" and verify["ok"] is False
    assert all(s["status"] == "ok" for s in verify["sentences"])  # the words alone would have passed


async def test_moving_a_sentence_into_another_paragraph_is_caught(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    await write_three(student, sarvam, w)
    await w.submit(w.document([["q1-s1"], ["q1-s2", "q1-s3"]]))
    assert (await review(teacher, w.session_id))["layout"] == "modified"


async def test_a_logged_paragraph_split_verifies(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    await write_three(student, sarvam, w)
    assert (await w.move([["q1-s1"], ["q1-s2", "q1-s3"]], detail="new_paragraph")).status_code == 201
    await w.submit()
    verify = await review(teacher, w.session_id)
    assert verify["ok"] is True and verify["layout"] == "ok"


async def test_the_witness_refuses_changes_without_a_layout(new_client, sarvam: FakeSarvam):
    _, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, SENTENCES["q1-s1"], b"clip-one")
    no_layout = await w.write(
        "insert", "q1-s1", SENTENCES["q1-s1"], source="voice", audioHash=audio, transcriptId=tid, layoutHash=None
    )
    assert no_layout.status_code == 400 and "layoutHash" in no_layout.json()["error"]
    assert (
        await w.write("insert", "q1-s1", SENTENCES["q1-s1"], source="voice", audioHash=audio, transcriptId=tid)
    ).status_code == 201
    move_without = await w.send(op="move", sentenceId="q1-s1", source="command")
    assert move_without.status_code == 400
    move_with_text = await w.send(
        op="move", sentenceId="q1-s1", source="command", textHash="a" * 64, layoutHash="b" * 64
    )
    assert move_with_text.status_code == 400 and "textHash" in move_with_text.json()["error"]


async def test_chains_from_before_phase_4_report_order_unchecked(app: FastAPI, new_client, sarvam: FakeSarvam):
    """Stored chains written before order was witnessed still verify; the review says order wasn't checked."""
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, SENTENCES["q1-s1"], b"clip-old")
    # Written straight into the table, as the witness stored it before Phase 4 (no layoutHash).
    w.sentences["q1-s1"] = (SENTENCES["q1-s1"], "text")
    w.paragraphs = [["q1-s1"]]

    old = w.seal(
        op="insert",
        sentenceId="q1-s1",
        textHash=hash_text(SENTENCES["q1-s1"]),
        source="voice",
        audioHash=audio,
        transcriptId=tid,
    )
    async with app.state.lekhak.sessions() as db:
        db.add(
            LogEntryRow(
                session_id=w.session_id,
                seq=old["seq"],
                entry=old,
                entry_hash=old["entryHash"],
                op="insert",
                received_at=now_iso(),
            )
        )
        await db.commit()
    w.chain.append(old)
    await w.submit()
    verify = await review(teacher, w.session_id)
    assert verify["layout"] == "unchecked" and verify["ok"] is True


def test_latest_layout_and_empty_answers():
    empty = {"answers": [{"number": 1, "paragraphs": [{"id": "q1-p1", "sentences": []}]}]}
    assert hash_layout(empty) == hash_layout({"answers": []})
    assert latest_layout_hash([{"op": "session_start"}]) == (None, False)
    assert latest_layout_hash([{"op": "insert"}]) == (None, True)
    assert latest_layout_hash(
        [{"op": "insert", "layoutHash": "a"}, {"op": "move", "layoutHash": "b"}, {"op": "event"}]
    ) == ("b", True)
