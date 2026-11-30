"""Phase 2: the server, not the browser, decides which words go with which audio.

A modified browser can upload real audio and then log different words for it. These tests check
that verification flags that, while honest dictation, voice edits, formulas and typing still verify.
"""

import httpx

from lekhak_api.services import attest
from lekhak_api.services.hashing import GENESIS_HASH, compute_entry_hash, hash_layout, hash_text, sha256_hex
from tests.conftest import FakeSarvam
from tests.test_exam_flow import join, open_exam, signup, speak


class Writer:
    """Builds and sends one session's chain, as the browser would."""

    def __init__(self, client: httpx.AsyncClient, session_id: str):
        self.client = client
        self.session_id = session_id
        self.chain: list[dict] = []
        self.sentences: dict[str, tuple[str, str]] = {}  # id -> (text, kind)
        #: The answer's paragraphs (question 1), each a list of sentence ids in order.
        self.paragraphs: list[list[str]] = [[]]

    def seal(self, **fields) -> dict:
        entry = {
            "sentenceId": None,
            "textHash": None,
            "audioHash": None,
            "detail": None,
            **fields,
            "sessionId": self.session_id,
            "seq": len(self.chain),
            "prevHash": self.chain[-1]["entryHash"] if self.chain else GENESIS_HASH,
            "clientTime": "2026-11-28T10:00:00.000Z",
        }
        entry["entryHash"] = compute_entry_hash(entry)
        return entry

    async def send(self, **fields) -> httpx.Response:
        entry = self.seal(**fields)
        r = await self.client.post("/api/candidate/log", json=entry)
        if r.status_code == 201:
            self.chain.append(entry)
        return r

    async def start(self) -> None:
        assert (await self.send(op="session_start", source="system")).status_code == 201

    async def write(self, op: str, sentence_id: str, text: str, *, kind: str = "text", **fields) -> httpx.Response:
        before = ([list(p) for p in self.paragraphs], dict(self.sentences))
        self.sentences[sentence_id] = (text, kind)
        if not any(sentence_id in p for p in self.paragraphs):
            self.paragraphs[-1].append(sentence_id)
        fields.setdefault("layoutHash", hash_layout(self.document()))
        r = await self.send(op=op, sentenceId=sentence_id, textHash=hash_text(text), **fields)
        if r.status_code != 201:
            self.paragraphs, self.sentences = before
        return r

    async def move(self, paragraphs: list[list[str]], sentence_id: str | None = None, **fields) -> httpx.Response:
        """Reorders the answer (a voice command: no text changes) and logs the new structure."""
        before = self.paragraphs
        self.paragraphs = [list(p) for p in paragraphs]
        fields.setdefault("layoutHash", hash_layout(self.document()))
        r = await self.send(op="move", sentenceId=sentence_id, source="command", **fields)
        if r.status_code != 201:
            self.paragraphs = before
        return r

    def document(self, paragraphs: list[list[str]] | None = None) -> dict:
        return {
            "sessionId": self.session_id,
            "paperId": "p",
            "currentQuestion": 1,
            "submitted": False,
            "answers": [
                {
                    "questionId": "q1",
                    "number": 1,
                    "paragraphs": [
                        {
                            "id": f"q1-p{n + 1}",
                            "sentences": [
                                {
                                    "id": i,
                                    "text": self.sentences[i][0],
                                    "kind": self.sentences[i][1],
                                    "source": "voice",
                                    "audioId": None,
                                }
                                for i in ids
                            ],
                        }
                        for n, ids in enumerate(paragraphs if paragraphs is not None else self.paragraphs)
                    ],
                }
            ],
        }

    async def submit(self, document: dict | None = None) -> httpx.Response:
        r = await self.client.post(
            "/api/candidate/submit", json={"document": document or self.document(), "chain": self.chain}
        )
        assert r.status_code == 200, r.text
        return r


async def sitting(new_client, email: str = "teacher@example.com", **rules):
    teacher, student = new_client(), new_client()
    await signup(teacher, email)
    exam = await open_exam(teacher, **rules)
    session_id = (await join(student, exam["joinCode"]))["sessionId"]
    writer = Writer(student, session_id)
    await writer.start()
    return teacher, student, writer


async def verdicts(teacher: httpx.AsyncClient, session_id: str) -> tuple[bool, list[tuple[str, str]]]:
    verify = (await teacher.get(f"/api/teacher/sessions/{session_id}")).json()["verify"]
    return verify["ok"], [(s["status"], s["origin"]) for s in verify["sentences"]]


async def dictate(student, sarvam, heard: str, clip: bytes) -> tuple[str, str]:
    result = await speak(student, sarvam, heard, clip)
    return result["transcriptId"], sha256_hex(clip)


# ── 2.5: the forged transcript ────────────────────────────


async def test_real_audio_with_invented_text_is_flagged(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The rulers after Aurangzeb were weak.", b"clip-1")
    # A modified browser keeps the real audio and transcript id, but logs words that were never said.
    r = await w.write(
        "insert", "q1-s1", "The rulers after Aurangzeb were strong.", source="voice", audioHash=audio, transcriptId=tid
    )
    assert r.status_code == 201
    await w.submit()

    ok, sentences = await verdicts(teacher, w.session_id)
    assert ok is False
    assert sentences == [("unattested", "spoken")]


async def test_reordered_words_from_real_audio_are_flagged(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The army did not win the battle.", b"clip-1")
    await w.write(
        "insert", "q1-s1", "The army did win the battle not.", source="voice", audioHash=audio, transcriptId=tid
    )
    await w.submit()
    assert (await verdicts(teacher, w.session_id))[1] == [("unattested", "spoken")]


async def test_honest_dictation_split_into_sentences_verifies(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "first the rulers were weak. second the empire was large", b"clip-1")
    for sid, text in (("q1-s1", "first the rulers were weak."), ("q1-s2", "second the empire was large")):
        assert (
            await w.write("insert", sid, text, source="voice", audioHash=audio, transcriptId=tid)
        ).status_code == 201
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (True, [("ok", "spoken"), ("ok", "spoken")])


async def test_hindi_and_strict_mode_punctuation_verify(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client, strictMode=True)
    tid, audio = await dictate(student, sarvam, "पौधे sunlight से भोजन बनाते हैं पूर्ण विराम", b"clip-hi")
    await w.write("insert", "q1-s1", "पौधे sunlight से भोजन बनाते हैं।", source="voice", audioHash=audio, transcriptId=tid)
    tid2, audio2 = await dictate(student, sarvam, "the empire comma however comma was large full stop", b"clip-en")
    await w.write(
        "insert", "q1-s2", "the empire, however, was large.", source="voice", audioHash=audio2, transcriptId=tid2
    )
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (True, [("ok", "spoken"), ("ok", "spoken")])


# ── Voice edits ───────────────────────────────────────────


async def test_misheard_word_fixed_by_voice_is_a_voice_edit(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The rulers after Agba were weak.", b"clip-1")
    await w.write(
        "insert", "q1-s1", "The rulers after Agba were weak.", source="voice", audioHash=audio, transcriptId=tid
    )
    cmd = await speak(student, sarvam, "replace Agba with Aurangzeb", b"clip-2", mode="command")
    r = await w.write(
        "replace", "q1-s1", "The rulers after Aurangzeb were weak.",
        source="command", audioHash=sha256_hex(b"clip-2"), transcriptId=cmd["transcriptId"],
    )  # fmt: skip
    assert r.status_code == 201, r.text
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (True, [("ok", "voice_edit")])


async def test_a_replace_that_writes_unspoken_words_is_flagged(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The rulers were weak.", b"clip-1")
    await w.write("insert", "q1-s1", "The rulers were weak.", source="voice", audioHash=audio, transcriptId=tid)
    cmd = await speak(student, sarvam, "replace weak with strong", b"clip-2", mode="command")
    await w.write(
        "replace", "q1-s1", "The rulers were invincible.",
        source="command", audioHash=sha256_hex(b"clip-2"), transcriptId=cmd["transcriptId"],
    )  # fmt: skip
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (False, [("unattested", "voice_edit")])


async def test_spelled_word_verifies(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    cmd = await speak(student, sarvam, "spell A K B A R", b"clip-1", mode="command")
    await w.write(
        "insert", "q1-s1", "Akbar", source="command", audioHash=sha256_hex(b"clip-1"), transcriptId=cmd["transcriptId"]
    )
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (True, [("ok", "voice_edit")])


async def test_formula_must_be_what_the_server_produced(new_client, sarvam: FakeSarvam):
    sarvam.chat_reply = {"latex": "x^2 + 2x = 0", "readBack": "x squared plus two x equals zero"}
    teacher, student, w = await sitting(new_client)
    cmd = await speak(student, sarvam, "formula x squared plus two x equals zero", b"clip-1", mode="command")
    invented = await student.post(
        "/api/candidate/ai/formula", json={"spoken": "x cubed", "transcriptId": cmd["transcriptId"]}
    )
    assert invented.status_code == 400

    r = await student.post(
        "/api/candidate/ai/formula",
        json={"spoken": "x squared plus two x equals zero", "transcriptId": cmd["transcriptId"]},
    )
    assert r.status_code == 200, r.text
    latex = r.json()["latex"]
    audio = sha256_hex(b"clip-1")
    meta = {"source": "command", "audioHash": audio, "transcriptId": cmd["transcriptId"], "detail": "formula"}
    await w.write("insert", "q1-s1", latex, kind="formula", **meta)
    await w.write("insert", "q1-s2", "x^3 = 0", kind="formula", **meta)  # not what the server produced
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (False, [("ok", "voice_edit"), ("unattested", "voice_edit")])


async def test_maths_said_while_dictating_becomes_a_verified_formula(new_client, sarvam: FakeSarvam):
    """Spoken maths in dictation is written as symbols: the dictated clip backs the formula, like "formula ..." does."""
    sarvam.chat_reply = {"latex": "x^2 + 2x = 0", "readBack": "x squared plus two x equals zero"}
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "x squared plus two x equals zero", b"clip-1")
    # The server's transcript already has the maths in symbols; the formula is made from that.
    r = await student.post("/api/candidate/ai/formula", json={"spoken": "x² + 2x = 0", "transcriptId": tid})
    assert r.status_code == 200, r.text
    meta = {"source": "voice", "audioHash": audio, "transcriptId": tid, "detail": "formula"}
    await w.write("insert", "q1-s1", r.json()["latex"], kind="formula", **meta)
    await w.write("insert", "q1-s2", "x^3 = 0", kind="formula", **meta)  # not what the server produced
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (False, [("ok", "spoken"), ("unattested", "spoken")])
    # Words that weren't in the clip still can't become a formula.
    invented = await student.post("/api/candidate/ai/formula", json={"spoken": "y cubed", "transcriptId": tid})
    assert invented.status_code in (400, 409)


# ── Typing ────────────────────────────────────────────────


async def test_typed_text_is_labelled_and_needs_the_keyboard_rule(new_client, sarvam: FakeSarvam):
    teacher, _, w = await sitting(new_client)
    await w.write("insert", "q1-s1", "Typed answer.", source="keyboard")
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (True, [("ok", "typed")])

    teacher2, _, w2 = await sitting(new_client, "second@example.com", allowKeyboard=False)
    await w2.write("insert", "q1-s1", "Typed answer.", source="keyboard")
    await w2.submit()
    assert await verdicts(teacher2, w2.session_id) == (False, [("unattested", "typed")])


# ── Checks when entries arrive ────────────────────────────


async def test_witness_refuses_spoken_entries_without_a_matching_transcript(new_client, sarvam: FakeSarvam):
    _, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "hello there", b"clip-1")

    missing = await w.write("insert", "q1-s1", "hello there", source="voice", audioHash=audio)
    assert missing.status_code == 400 and "transcriptId" in missing.json()["error"]

    other_audio = await w.write("insert", "q1-s1", "hello there", source="voice", audioHash="e" * 64, transcriptId=tid)
    assert other_audio.status_code == 400 and "different audio" in other_audio.json()["error"]

    invented_id = await w.write("insert", "q1-s1", "hello there", source="voice", audioHash=audio, transcriptId="nope")
    assert invented_id.status_code == 400

    as_command = await w.write("insert", "q1-s1", "hello there", source="command", audioHash=audio, transcriptId=tid)
    assert as_command.status_code == 400  # a dictation transcript can't back a command

    assert (
        await w.write("insert", "q1-s1", "hello there", source="voice", audioHash=audio, transcriptId=tid)
    ).status_code == 201


async def test_transcripts_are_private_to_their_session(new_client, sarvam: FakeSarvam):
    teacher = new_client()
    await signup(teacher)
    exam = await open_exam(teacher)
    await teacher.post(
        "/api/teacher/students",
        json={"name": "B", "rollNumber": "13", "language": "en-IN", "needs": "", "keyterms": []},
    )
    a, b = new_client(), new_client()
    await join(a, exam["joinCode"])
    session_b = (await b.post("/api/candidate/join", json={"joinCode": exam["joinCode"], "rollNumber": "13"})).json()
    tid_a, audio = await dictate(a, sarvam, "my own words", b"clip-a")

    wb = Writer(b, session_b["sessionId"])
    await wb.start()
    stolen = await wb.write("insert", "q1-s1", "my own words", source="voice", audioHash=audio, transcriptId=tid_a)
    assert stolen.status_code == 400


# ── The word checks themselves ────────────────────────────


def test_word_helpers():
    assert attest.words("Akbar's  empire, 1556!") == ["akbar", "s", "empire", "1556"]
    assert attest.words("पौधे भोजन बनाते हैं।") == ["पौधे", "भोजन", "बनाते", "हैं"]
    assert attest.spelled_words(attest.words("spell A K B A R please")) == ["akbar"]
    assert attest.from_dictation("Second, the empire.", "first one. second the empire was large")
    assert not attest.from_dictation("the empire second", "second the empire")
    assert attest.from_dictation("the empire, was large.", "the empire comma was large full stop")
    assert attest.from_speech("Aurangzeb was weak", ["Agba was weak", "replace Agba with Aurangzeb"])
    assert not attest.from_speech("weak weak", ["weak"])
