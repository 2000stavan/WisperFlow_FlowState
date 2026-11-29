/**
 * Ed25519 signatures from the server (Phase 6): on witness receipts, and on the submitted answer sheet.
 *
 * What is signed is always the canonical JSON of a small object with a `type`, a version `v` and
 * the signing key's id, the same bytes in the browser and the server (apps/api services/signing.py).
 * A submission seal holds no answer text, so it can be printed as a QR code and checked by anyone:
 *
 *   payload = base64url(canonical JSON of the seal) + "." + base64url(signature)
 *
 * Checking uses Web Crypto's Ed25519 (Chrome 137+, Firefox 129+, Safari 17+, Node 20+), offline,
 * with only the server's public key (GET /api/public-key).
 */
import { z } from 'zod';
import { canonicalJson } from './hash';
import { Hash } from './log';

export const RECEIPT_TYPE = 'lekhak.receipt';
export const SUBMISSION_TYPE = 'lekhak.submission';

export const SubmissionSeal = z.object({
  type: z.literal(SUBMISSION_TYPE),
  v: z.number().int(),
  keyId: z.string(),
  sessionId: z.string(),
  exam: z.string(),
  rollNumber: z.string(),
  submittedAt: z.string(),
  /** SHA-256 of the canonical JSON of the submitted answer document. */
  documentHash: Hash,
  /** entryHash of the last witnessed log entry, and how many entries there were. */
  chainHead: Hash,
  entries: z.number().int().nonnegative(),
  /** Words in each question's answer, in question order, to compare with the printed sheet. */
  words: z.array(z.number().int().nonnegative()),
});
export type SubmissionSeal = z.infer<typeof SubmissionSeal>;

export const SealedSubmission = z.object({ seal: SubmissionSeal, signature: z.string(), payload: z.string() });
export type SealedSubmission = z.infer<typeof SealedSubmission>;

export const PublicKey = z.object({
  algorithm: z.literal('Ed25519'),
  keyId: z.string(),
  publicKey: z.string(),
  /** Keys used before a rotation: sheets printed with them still verify (audit B7). */
  previous: z.array(z.object({ keyId: z.string(), publicKey: z.string() })).default([]),
});
export type PublicKey = z.infer<typeof PublicKey>;

export const SealCheck = z.object({
  valid: z.boolean(),
  reason: z.string().nullable(),
  seal: SubmissionSeal.nullable(),
  /** Does the server's own record of the session hold this same signed submission? */
  onRecord: z.enum(['match', 'mismatch', 'unknown']),
});
export type SealCheck = z.infer<typeof SealCheck>;

// ── base64url ────────────────────────────────────────────────

export function b64u(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64u(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('not base64url');
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

const utf8 = (text: string) => new TextEncoder().encode(text);

function copy(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(bytes.byteLength);
  out.set(bytes);
  return out;
}

// ── What gets signed ─────────────────────────────────────────

export function receiptMessage(keyId: string, r: { sessionId: string; seq: number; entryHash: string; receivedAt: string }): Uint8Array {
  return utf8(canonicalJson({ type: RECEIPT_TYPE, v: 1, keyId, sessionId: r.sessionId, seq: r.seq, entryHash: r.entryHash, receivedAt: r.receivedAt }));
}

export function sealMessage(seal: SubmissionSeal): Uint8Array {
  return utf8(canonicalJson(seal));
}

/** Ed25519 check with a raw 32-byte public key (base64url). False on any malformed input. */
export async function verifySignature(publicKey: string, message: Uint8Array, signature: string): Promise<boolean> {
  try {
    const key = await globalThis.crypto.subtle.importKey('raw', copy(unb64u(publicKey)), { name: 'Ed25519' }, false, ['verify']);
    return await globalThis.crypto.subtle.verify({ name: 'Ed25519' }, key, copy(unb64u(signature)), copy(message));
  } catch {
    return false;
  }
}

/** Signs with a 32-byte seed. Only for test vectors: the real key never leaves the server. */
export async function signWithSeed(seed: Uint8Array, message: Uint8Array): Promise<string> {
  // PKCS#8 wrapper for an Ed25519 private key (RFC 8410).
  const pkcs8 = new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20, ...seed]);
  const key = await globalThis.crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
  return b64u(new Uint8Array(await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, key, copy(message))));
}

/** The seal inside a printed code: the payload itself, or a link ending in #payload. */
export function parsePayload(payload: string): { seal: SubmissionSeal; message: Uint8Array; signature: string } | null {
  let text = payload.trim();
  if (text.includes('#')) text = text.slice(text.lastIndexOf('#') + 1);
  const parts = text.split('.');
  if (parts.length !== 2) return null;
  try {
    const message = unb64u(parts[0]!);
    const parsed = SubmissionSeal.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(message)));
    return parsed.success ? { seal: parsed.data, message, signature: parts[1]! } : null;
  } catch {
    return null;
  }
}

/** Checks a printed code offline. The server's own record is a separate question (POST /api/verify-seal). */
export async function checkPayload(payload: string, key: PublicKey): Promise<{ valid: boolean; reason: string | null; seal: SubmissionSeal | null }> {
  const parsed = parsePayload(payload);
  if (!parsed) return { valid: false, reason: "This isn't a Lekhak answer-sheet code.", seal: null };
  const publicKey = parsed.seal.keyId === key.keyId ? key.publicKey : key.previous?.find((k) => k.keyId === parsed.seal.keyId)?.publicKey;
  if (!publicKey) return { valid: false, reason: "Signed with a key this server doesn't use.", seal: parsed.seal };
  const ok = await verifySignature(publicKey, parsed.message, parsed.signature);
  return ok
    ? { valid: true, reason: null, seal: parsed.seal }
    : { valid: false, reason: "The signature doesn't match: the code was changed.", seal: parsed.seal };
}
