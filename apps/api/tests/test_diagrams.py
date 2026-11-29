"""Phase 9.2: voice-built diagrams are attested like voice edits: the labels must be the student's spoken words."""

from lekhak_api.services import diagram
from lekhak_api.services.hashing import sha256_hex
from tests.conftest import FakeSarvam
from tests.test_attestation import dictate, sitting, verdicts
from tests.test_exam_flow import speak

SUN = 'flowchart LR; n1["Sun"]'
SUN_LEAF = 'flowchart LR; n1["Sun"]; n2["Leaf"]; n1 -->|"light"| n2'


async def command(student, sarvam, heard: str, clip: bytes) -> dict:
    r = await speak(student, sarvam, heard, clip, mode="command")
    return {"source": "command", "audioHash": sha256_hex(clip), "transcriptId": r["transcriptId"], "detail": "diagram"}


async def test_a_spoken_diagram_verifies_as_a_voice_edit(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "Plants make food from light", b"clip-1")
    assert (
        await w.write(
            "insert", "q1-s1", "Plants make food from light.", source="voice", audioHash=audio, transcriptId=tid
        )
    ).status_code == 201
    first = await command(student, sarvam, "add box Sun", b"clip-2")
    assert (await w.write("insert", "q1-s2", SUN, kind="diagram", **first)).status_code == 201
    second = await command(student, sarvam, "arrow to Leaf labelled light", b"clip-3")
    assert (await w.write("replace", "q1-s2", SUN_LEAF, kind="diagram", **second)).status_code == 201
    await w.submit()
    ok, sentences = await verdicts(teacher, w.session_id)
    assert ok is True
    assert sentences == [("ok", "spoken"), ("ok", "voice_edit")]

    # The answer sheet and Braille describe the diagram instead of printing Mermaid source.
    brf = (await teacher.get(f"/api/teacher/sessions/{w.session_id}/braille")).text
    assert "flowchart" not in brf.lower()


async def test_a_diagram_label_nobody_said_is_flagged(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    spoken = await command(student, sarvam, "add box Sun", b"clip-1")
    forged = 'flowchart LR; n1["Sun"]; n2["Chlorophyll"]; n1 --> n2'
    assert (await w.write("insert", "q1-s1", forged, kind="diagram", **spoken)).status_code == 201
    await w.submit()
    ok, sentences = await verdicts(teacher, w.session_id)
    assert ok is False and sentences == [("unattested", "voice_edit")]


async def test_text_dressed_up_as_a_diagram_is_flagged(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    spoken = await command(student, sarvam, "add box Sun", b"clip-1")
    # Words the student said, but not in the shape the exam page writes.
    assert (await w.write("insert", "q1-s1", "add box Sun", kind="diagram", **spoken)).status_code == 201
    await w.submit()
    ok, sentences = await verdicts(teacher, w.session_id)
    assert ok is False and sentences == [("unattested", "voice_edit")]


async def test_a_typed_diagram_is_labelled_typed(new_client):
    teacher, _, w = await sitting(new_client)
    assert (
        await w.write("insert", "q1-s1", SUN, kind="diagram", source="command", detail="diagram")
    ).status_code == 201
    await w.submit()
    ok, sentences = await verdicts(teacher, w.session_id)
    assert ok is True and sentences == [("ok", "typed")]


def test_parse_and_describe_match_the_exam_page():
    d = diagram.parse(SUN_LEAF)
    assert d and d.labels() == ["Sun", "Leaf", "light"]
    assert diagram.describe(SUN_LEAF) == "Diagram with 2 boxes: Sun, Leaf. 1 arrow: Sun to Leaf, labelled light."
    assert diagram.describe('flowchart LR; n1["Water"]') == "Diagram with 1 box: Water. No arrows yet."
    assert diagram.describe("flowchart LR") == "An empty diagram."
    assert diagram.parse("graph TD; A-->B") is None
    assert diagram.parse('flowchart LR; n1["Sun"]; n1 --> n9') is None  # arrow to a box that isn't there


# ── 9.5: scoring a live-microphone test from a student's export ──


def test_livetest_scores_word_errors_and_voice_flags():
    import io
    import json
    import zipfile

    from lekhak_api.livetest import score, wer

    assert wer("The Mughal empire was large.", "the mughal empire was large") == (0, 5)
    assert wer("मुग़ल साम्राज्य बड़ा था", "मुग़ल साम्राज्य बडा था") == (1, 4)
    transcripts = [
        {"kind": "dictation", "heard": "The rulers were weak", "at": "2", "voiceSimilarity": 0.6, "spoofScore": 0.1},
        {"kind": "command", "heard": "replace weak with feeble", "at": "3"},
        {"kind": "dictation", "heard": "Trade moved to the sea", "at": "1", "voiceSimilarity": 0.1, "spoofScore": 0.95},
    ]
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        z.writestr("exams/history-1/transcripts.json", json.dumps(transcripts))
    with zipfile.ZipFile(buffer) as z:
        result = score(z, ["Trade routes moved to the sea", "The rulers were weak"], 0.30, 0.90)
    assert [c.errors for c in result["clips"]] == [1, 0]  # in time order; commands are not dictation
    assert round(result["wer"], 3) == round(1 / 10, 3)
    assert (result["check_voice"], result["possible_recording"]) == (1, 1)
