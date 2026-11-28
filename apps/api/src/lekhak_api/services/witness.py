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
from .hashing import GENESIS_HASH, check_chain, compute_entry_hash, hash_text, replay_text_hashes
from .store import Store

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

    async with _locks[session_id]:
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


async def verify(store: Store, session_id: str, request: VerifyRequest) -> VerifyResult:
    rows = await store.records(session_id)
    server_entries = [r.entry for r in rows]
    intact, _ = check_chain(server_entries)
    witnessed = replay_text_hashes(rows, entry_of=lambda r: r.entry)

    document: AnswerDocument = request.document
    sentences: list[SentenceVerdict] = []
    seen: set[str] = set()
    for sentence in document.sentences():
        seen.add(sentence.id)
        w = witnessed.get(sentence.id)
        if not w:
            status = "not_witnessed"
        else:
            status = "ok" if w[0] == hash_text(sentence.text) else "modified"
        sentences.append(
            SentenceVerdict(
                sentence_id=sentence.id,
                status=status,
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
                    witnessed_at=row.received_at,
                    audio_hash=row.entry.get("audioHash"),
                )
            )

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
        ok=document.session_id == session_id and intact and all(s.status == "ok" for s in sentences),
        server_chain_intact=intact,
        entries=len(server_entries),
        sentences=sentences,
        chain_diverges_at=diverges_at,
        checked_at=now_iso(),
    )
