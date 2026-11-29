"""The witness: an append-only, server-timestamped copy of every session's log.

It stores fingerprints only. Verification replays this copy and never trusts the device's.
"""

import asyncio
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy.exc import IntegrityError

from ..models import LogEntryRow
from ..schemas import AnswerDocument, LogEntry, SentenceVerdict, VerifyRequest, VerifyResult, WitnessReceipt
from ..security import now_iso, parse_iso
from . import attest
from .hashing import (
    GENESIS_HASH,
    STRUCTURAL_OPS,
    check_chain,
    compute_entry_hash,
    hash_layout,
    hash_text,
    latest_layout_hash,
    replay_text_hashes,
)
from .keys import DataKey
from .store import Store
from .voice import Policy, sentence_voice

LATE_GRACE = timedelta(minutes=2)


@dataclass
class AppendResult:
    ok: bool
    status: int = 201
    receipt: WitnessReceipt | None = None
    duplicate: bool = False
    error: str | None = None
    expected_seq: int | None = None
    expected_prev_hash: str | None = None

    def body(self) -> dict:
        out: dict = {"error": self.error}
        if self.expected_seq is not None:
            out["expectedSeq"] = self.expected_seq
            out["expectedPrevHash"] = self.expected_prev_hash
        return out


# One lock per session, so two requests for the same session can't interleave their checks.
_locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)


async def append(store: Store, session_id: str, entry: LogEntry, *, deadline: str, submitted: bool) -> AppendResult:
    wire = entry.wire()
    if entry.session_id != session_id:
        return AppendResult(ok=False, status=400, error="entry belongs to another session")
    if entry.entry_hash != compute_entry_hash(wire):
        return AppendResult(ok=False, status=400, error="entryHash does not match the entry")
    problem = _layout_problem(entry) or await _transcript_problem(store, session_id, entry)
    if problem:
        return AppendResult(ok=False, status=400, error=problem)

    async with _locks[session_id]:
        await store.write_lock()
        existing = await store.record_at(session_id, entry.seq)
        if existing and existing.entry_hash == entry.entry_hash:  # a retry after a lost response
            receipt = WitnessReceipt(
                session_id=session_id, seq=entry.seq, entry_hash=entry.entry_hash, received_at=existing.received_at
            )
            return AppendResult(ok=True, status=200, receipt=receipt, duplicate=True)
        if submitted:
            return AppendResult(ok=False, status=409, error="session already submitted")
        if datetime.now(UTC) > parse_iso(deadline) + LATE_GRACE and entry.op != "submit":
            return AppendResult(ok=False, status=409, error="time is over")

        last = await store.last_record(session_id)
        expected_seq = last.seq + 1 if last else 0
        expected_prev = last.entry_hash if last else GENESIS_HASH
        if entry.seq != expected_seq or entry.prev_hash != expected_prev:
            return AppendResult(
                ok=False,
                status=409,
                error="entry does not extend the witnessed chain",
                expected_seq=expected_seq,
                expected_prev_hash=expected_prev,
            )
        if (entry.seq == 0) != (entry.op == "session_start"):
            return AppendResult(ok=False, status=400, error="session_start must be entry 0, and only entry 0")
        if last and last.op == "submit":
            return AppendResult(ok=False, status=409, error="session already submitted")

        received_at = now_iso()
        store.db.add(
            LogEntryRow(
                session_id=session_id,
                seq=entry.seq,
                entry=wire,
                entry_hash=entry.entry_hash,
                op=entry.op,
                received_at=received_at,
            )
        )
        try:
            await store.commit()
        except IntegrityError:  # another process won the race for this seq
            await store.db.rollback()
            return AppendResult(ok=False, status=409, error="entry does not extend the witnessed chain")
        receipt = WitnessReceipt(
            session_id=session_id, seq=entry.seq, entry_hash=entry.entry_hash, received_at=received_at
        )
        return AppendResult(ok=True, status=201, receipt=receipt)


def _layout_problem(entry: LogEntry) -> str | None:
    """Every change must say what the answer's structure is afterwards, so order is witnessed too (Phase 4).

    Without this a modified browser could leave layoutHash out and reorder sentences unchecked.
    """
    if entry.op in STRUCTURAL_OPS and entry.layout_hash is None:
        return "changes must carry the answer's layoutHash"
    if entry.op == "move" and entry.text_hash is not None:
        return "a move changes no text, so it carries no textHash"
    return None


async def _transcript_problem(store: Store, session_id: str, entry: LogEntry) -> str | None:
    """Spoken changes must point at a transcript the server itself made from the same audio (TASKS 2.2)."""
    if entry.transcript_id is None:
        spoken = entry.source == "voice" or (entry.source == "command" and entry.audio_hash)
        if entry.op in ("insert", "replace") and spoken:
            return "spoken changes must carry the server's transcriptId"
        return None
    if entry.source == "voice" and entry.op == "replace":
        # Dictation only ever adds sentences; changing one takes a spoken command. A "voice" replace can only
        # come from a modified browser re-using a dictation transcript to rewrite a sentence.
        return "dictation can only add sentences; changes need a spoken command"
    transcript = await store.transcript(session_id, entry.transcript_id)
    if not transcript or transcript.kind not in ("dictation", "command"):
        return "unknown transcriptId for this session"
    if transcript.audio_hash != entry.audio_hash:
        return "transcriptId belongs to different audio"
    if (entry.source, transcript.kind) not in (("voice", "dictation"), ("command", "command")):
        return f"a {entry.source} entry cannot use a {transcript.kind} transcript"
    return None


def paper_options(paper) -> dict[int, list[str]]:
    """Each multiple-choice question's options, by question number (survey S1)."""
    return {q.number: list(q.options) for q in paper.questions if q.options}


async def verify(
    store: Store,
    session_id: str,
    request: VerifyRequest,
    *,
    key: "bytes | DataKey",
    allow_keyboard: bool,
    policy: Policy | None = None,
    options: dict[int, list[str]] | None = None,
    allow_scribe: bool = False,
) -> VerifyResult:
    """options: each multiple-choice question's options by question number (survey S1)."""
    rows = await store.records(session_id)
    server_entries = [r.entry for r in rows]
    intact, _ = check_chain(server_entries)
    witnessed = replay_text_hashes(rows, entry_of=lambda r: r.entry)
    transcripts = attest.load(key, await store.transcripts(session_id))
    histories: dict[str, list[dict]] = {}
    for e in server_entries:
        if e.get("sentenceId") and e.get("op") in ("insert", "replace") and e.get("textHash"):
            histories.setdefault(e["sentenceId"], []).append(e)

    def origin_of(sentence_id: str, text: str | None) -> attest.Origin:
        number = int(sentence_id[1:].split("-", 1)[0]) if sentence_id[1:].split("-", 1)[0].isdigit() else 0
        return attest.sentence_origin(
            histories[sentence_id],
            text,
            transcripts,
            allow_keyboard=allow_keyboard,
            options=(options or {}).get(number),
            allow_scribe=allow_scribe,
        )

    def voice_of(sentence_id: str):
        if policy is None or sentence_id not in histories:
            return None
        return sentence_voice(attest.heard_transcripts(histories[sentence_id], transcripts), policy)

    document: AnswerDocument = request.document
    sentences: list[SentenceVerdict] = []
    seen: set[str] = set()
    dictated: list[tuple[str, str, str]] = []  # (sentence id, transcript id, text) of sentences spoken in one go
    for sentence in document.sentences():
        seen.add(sentence.id)
        w = witnessed.get(sentence.id)
        origin: attest.Origin | None = None
        if not w:
            status = "not_witnessed"
        elif w[0] == hash_text(sentence.text):
            origin = origin_of(sentence.id, sentence.text)
            status = "ok" if origin.attested else "unattested"
            history = histories.get(sentence.id, [])
            if status == "ok" and origin.origin == "spoken" and len(history) == 1 and history[0].get("transcriptId"):
                dictated.append((sentence.id, history[0]["transcriptId"], sentence.text))
        else:
            origin = origin_of(sentence.id, None)
            status = "modified"
        sentences.append(
            SentenceVerdict(
                sentence_id=sentence.id,
                status=status,
                origin=origin.origin if origin else None,
                voice=voice_of(sentence.id) if w else None,
                witnessed_at=w[1].received_at if w else None,
                audio_hash=w[1].entry.get("audioHash") if w else None,
            )
        )
    for sentence_id, (_, row) in witnessed.items():
        if sentence_id not in seen:
            sentences.append(
                SentenceVerdict(
                    sentence_id=sentence_id,
                    status="missing",
                    origin=origin_of(sentence_id, None).origin,
                    voice=voice_of(sentence_id),
                    witnessed_at=row.received_at,
                    audio_hash=row.entry.get("audioHash"),
                )
            )

    # Each transcript's words can be used once across the whole answer (B5): the same heard words can't be
    # inserted again as another sentence, even though each copy on its own is a contiguous run of them.
    reused = attest.overused(dictated, transcripts)
    if reused:
        sentences = [s.model_copy(update={"status": "unattested"}) if s.sentence_id in reused else s for s in sentences]

    # Order (Phase 4): the submitted structure must be the last one the witness was told about.
    # A chain with changes but no layoutHash at all predates order witnessing: reported, not failed.
    witnessed_layout, changed = latest_layout_hash(server_entries)
    submitted_layout = hash_layout(document.wire())
    if witnessed_layout is None and changed:
        layout = "unchecked"
    else:
        expected = witnessed_layout or hash_layout({"answers": []})
        layout = "ok" if submitted_layout == expected else "modified"

    diverges_at: int | None = None
    if request.chain is not None:
        client = [e.entry_hash for e in request.chain]
        server = [e["entryHash"] for e in server_entries]
        for i in range(max(len(client), len(server))):
            if (client[i] if i < len(client) else None) != (server[i] if i < len(server) else None):
                diverges_at = i
                break

    return VerifyResult(
        session_id=session_id,
        ok=document.session_id == session_id
        and intact
        and layout != "modified"
        and all(s.status == "ok" for s in sentences),
        server_chain_intact=intact,
        entries=len(server_entries),
        sentences=sentences,
        layout=layout,
        chain_diverges_at=diverges_at,
        checked_at=now_iso(),
    )
