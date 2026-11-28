import type { AnswerDocument } from './document';
import { GENESIS_HASH, type LogEntry, type LogEntryBody } from './log';

/** The form of a sentence that gets fingerprinted: NFC, single spaces, trimmed. */
export function normalizeText(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** JSON with object keys sorted at every level, so the same data always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** SHA-256 as lowercase hex. Uses Web Crypto, available in browsers and Node 19+. */
export async function sha256Hex(data: string | Uint8Array | ArrayBuffer): Promise<string> {
  const source =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  const bytes = new Uint8Array(source.byteLength);
  bytes.set(source);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hashText(text: string): Promise<string> {
  return sha256Hex(normalizeText(text));
}

/** Only the body fields are hashed, in canonical order. `transcriptId` and `layoutHash` only when present. */
export function computeEntryHash(body: LogEntryBody): Promise<string> {
  const { sessionId, seq, op, sentenceId, textHash, audioHash, source, detail, clientTime, prevHash, transcriptId, layoutHash } = body;
  return sha256Hex(
    canonicalJson({
      sessionId, seq, op, sentenceId, textHash, audioHash, source, detail, clientTime, prevHash,
      ...(transcriptId != null ? { transcriptId } : {}),
      ...(layoutHash != null ? { layoutHash } : {}),
    }),
  );
}

/**
 * The answer's structure, without any text: for each answered question (keyed by its number),
 * its non-empty paragraphs in order, each the ids of its sentences in order. Empty paragraphs
 * are left out, so "new paragraph" with nothing said yet changes nothing.
 */
export function layoutOf(doc: Pick<AnswerDocument, 'answers'>): Record<string, string[][]> {
  const layout: Record<string, string[][]> = {};
  for (const answer of doc.answers) {
    const paragraphs = answer.paragraphs.map((p) => p.sentences.map((s) => s.id)).filter((ids) => ids.length > 0);
    if (paragraphs.length > 0) layout[String(answer.number)] = paragraphs;
  }
  return layout;
}

export function hashLayout(doc: Pick<AnswerDocument, 'answers'>): Promise<string> {
  return sha256Hex(canonicalJson(layoutOf(doc)));
}

export async function sealEntry(body: LogEntryBody): Promise<LogEntry> {
  return { ...body, entryHash: await computeEntryHash(body) };
}

/** Checks seq order, prevHash links and every entryHash. Returns the first bad seq, if any. */
export async function checkChain(
  entries: LogEntry[],
): Promise<{ intact: boolean; brokenAt: number | null }> {
  let prev = GENESIS_HASH;
  for (const [i, entry] of entries.entries()) {
    const expected = await computeEntryHash(entry);
    if (entry.seq !== i || entry.prevHash !== prev || entry.entryHash !== expected) {
      return { intact: false, brokenAt: i };
    }
    prev = entry.entryHash;
  }
  return { intact: true, brokenAt: null };
}

/** Replays a log into the latest text fingerprint of every live sentence. */
export function replayTextHashes<T extends { entry: LogEntry }>(
  records: T[],
): Map<string, { textHash: string; record: T }> {
  const state = new Map<string, { textHash: string; record: T }>();
  for (const record of records) {
    const { op, sentenceId, textHash } = record.entry;
    if (!sentenceId) continue;
    if ((op === 'insert' || op === 'replace') && textHash) state.set(sentenceId, { textHash, record });
    if (op === 'delete') state.delete(sentenceId);
  }
  return state;
}
