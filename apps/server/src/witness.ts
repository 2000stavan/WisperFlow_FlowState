import {
  GENESIS_HASH,
  allSentences,
  checkChain,
  computeEntryHash,
  hashText,
  replayTextHashes,
  type LogEntry,
  type SentenceVerdict,
  type VerifyRequest,
  type VerifyResult,
  type WitnessReceipt,
} from '@lekhak/contracts';
import { transaction } from './db';
import type { Store } from './store';

export type AppendResult =
  | { ok: true; receipt: WitnessReceipt; duplicate: boolean }
  | { ok: false; status: number; error: string; expectedSeq?: number; expectedPrevHash?: string };

/** Grace after the deadline for entries already in flight. */
const LATE_GRACE_MS = 2 * 60_000;

/**
 * The witness: an append-only, server-timestamped copy of every session's log.
 * It stores fingerprints only. Verification replays this copy, never the device's.
 */
export class Witness {
  constructor(private readonly store: Store) {}

  async append(sessionId: string, entry: LogEntry, limits: { deadline: string; submitted: boolean }): Promise<AppendResult> {
    if (entry.sessionId !== sessionId) return { ok: false, status: 400, error: 'entry belongs to another session' };
    if (entry.entryHash !== (await computeEntryHash(entry))) {
      return { ok: false, status: 400, error: 'entryHash does not match the entry' };
    }

    return transaction(this.store.db, () => {
      const existing = this.store.recordAt(sessionId, entry.seq);
      if (existing && existing.entryHash === entry.entryHash) {
        return { ok: true as const, duplicate: true, receipt: { sessionId, seq: entry.seq, entryHash: entry.entryHash, receivedAt: existing.receivedAt } };
      }
      if (limits.submitted) return { ok: false as const, status: 409, error: 'session already submitted' };
      const late = Date.now() > Date.parse(limits.deadline) + LATE_GRACE_MS;
      if (late && entry.op !== 'submit') return { ok: false as const, status: 409, error: 'time is over' };

      const last = this.store.lastRecord(sessionId);
      const expectedSeq = last ? last.seq + 1 : 0;
      const expectedPrevHash = last?.entryHash ?? GENESIS_HASH;
      if (entry.seq !== expectedSeq || entry.prevHash !== expectedPrevHash) {
        return { ok: false as const, status: 409, error: 'entry does not extend the witnessed chain', expectedSeq, expectedPrevHash };
      }
      if ((entry.seq === 0) !== (entry.op === 'session_start')) {
        return { ok: false as const, status: 400, error: 'session_start must be entry 0, and only entry 0' };
      }
      if (last?.op === 'submit') return { ok: false as const, status: 409, error: 'session already submitted' };

      const receipt: WitnessReceipt = { sessionId, seq: entry.seq, entryHash: entry.entryHash, receivedAt: new Date().toISOString() };
      this.store.insertRecord({ entry, receipt });
      return { ok: true as const, receipt, duplicate: false };
    });
  }

  async verify(sessionId: string, request: VerifyRequest): Promise<VerifyResult> {
    const records = this.store.records(sessionId);
    const serverEntries = records.map((r) => r.entry);
    const chain = await checkChain(serverEntries);
    const witnessed = replayTextHashes(records);

    const sentences: SentenceVerdict[] = [];
    const seen = new Set<string>();
    for (const sentence of allSentences(request.document)) {
      seen.add(sentence.id);
      const w = witnessed.get(sentence.id);
      const status = !w ? 'not_witnessed' : w.textHash === (await hashText(sentence.text)) ? 'ok' : 'modified';
      sentences.push({
        sentenceId: sentence.id,
        status,
        witnessedAt: w?.record.receipt.receivedAt ?? null,
        audioHash: w?.record.entry.audioHash ?? null,
      });
    }
    for (const [sentenceId, w] of witnessed) {
      if (!seen.has(sentenceId)) {
        sentences.push({ sentenceId, status: 'missing', witnessedAt: w.record.receipt.receivedAt, audioHash: w.record.entry.audioHash });
      }
    }

    let chainDivergesAt: number | null = null;
    if (request.chain) {
      const length = Math.max(request.chain.length, serverEntries.length);
      for (let i = 0; i < length; i++) {
        if (request.chain[i]?.entryHash !== serverEntries[i]?.entryHash) {
          chainDivergesAt = i;
          break;
        }
      }
    }

    return {
      sessionId,
      ok: request.document.sessionId === sessionId && chain.intact && sentences.every((s) => s.status === 'ok'),
      serverChainIntact: chain.intact,
      entries: serverEntries.length,
      sentences,
      chainDivergesAt,
      checkedAt: new Date().toISOString(),
    };
  }
}
