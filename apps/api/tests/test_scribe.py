"""Survey S11: scribe-assist mode. A sentence the scribe typed verifies only with the student's own spoken yes."""

import pytest

from lekhak_api.services.hashing import sha256_hex
from tests.conftest import FakeSarvam
from tests.test_attestation import sitting, verdicts
from tests.test_exam_flow import speak


async def scribe_writes(student, w, sarvam: FakeSarvam, text: str, said: str | None, clip: bytes = b"yes-1"):
    fields: dict = {"source": "command", "detail": "scribe"}
    if said is not None:
        heard = await speak(student, sarvam, said, clip, mode="command")
        fields |= {"audioHash": sha256_hex(clip), "transcriptId": heard["transcriptId"]}
    else:
        fields |= {"source": "keyboard"}
    r = await w.write("insert", "q1-s1", text, **fields)
    assert r.status_code == 201, r.text


@pytest.mark.parametrize(
    ("said", "ok"),
    [("Yes.", True), ("हाँ", True), ("होय", True), ("No, that's wrong.", False), (None, False)],
)
async def test_a_scribe_sentence_needs_the_students_spoken_yes(new_client, sarvam: FakeSarvam, said, ok):
    teacher, student, w = await sitting(new_client, scribeAssist=True)
    await scribe_writes(student, w, sarvam, "The Mughal rulers after Aurangzeb were weak.", said)
    await w.submit()
    verified, sentences = await verdicts(teacher, w.session_id)
    assert verified is ok
    assert sentences == [("ok" if ok else "unattested", "scribe")]


async def test_scribe_sentences_are_refused_outside_scribe_assist_mode(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    await scribe_writes(student, w, sarvam, "The Mughal rulers were weak.", "Yes.")
    await w.submit()
    verified, sentences = await verdicts(teacher, w.session_id)
    assert verified is False and sentences == [("unattested", "scribe")]
