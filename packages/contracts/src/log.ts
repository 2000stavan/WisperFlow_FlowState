import { z } from 'zod';
import { AnswerDocument } from './document';

export const GENESIS_HASH = '0'.repeat(64);
export const Hash = z.string().regex(/^[0-9a-f]{64}$/, 'expected a lowercase SHA-256 hex digest');

/**
 * `event` records exam-integrity events (focus lost, full screen left) inside the chain.
 * `move` (Phase 4) records a change of order or paragraphs with no change of text: a sentence
 * moved up or down, or a paragraph split. Its `layoutHash` carries the new structure.
 */
export const LogOp = z.enum(['session_start', 'insert', 'replace', 'delete', 'event', 'submit', 'move']);
export type LogOp = z.infer<typeof LogOp>;

/**
 * Contract 4 — editor → integrity log → witness server.
 * Every change to the answer becomes one entry. Each entry is sent to the
 * witness server the moment it is made; verification trusts only the server's copy.
 */
export const LogEntryBody = z.object({
  sessionId: z.string(),
  seq: z.number().int().nonnegative(),
  op: LogOp,
  sentenceId: z.string().nullable(),
  /** SHA-256 of the sentence text after this op (insert/replace); null otherwise. */
  textHash: Hash.nullable(),
  /** SHA-256 of the audio clip behind this change; null for keyboard input and deletes. */
  audioHash: Hash.nullable(),
  source: z.enum(['voice', 'keyboard', 'command', 'system']),
  /** Short machine-readable note, e.g. "focus_lost" for an event. */
  detail: z.string().max(200).nullable(),
  /**
   * The server's id for the transcript behind this change (from /api/candidate/stt). The server,
   * not the browser, recorded which words were heard in which audio. Absent for typed edits.
   * Left out of the fingerprint when absent, so entries written before it existed still verify.
   */
  transcriptId: z.string().max(64).nullish(),
  /**
   * Fingerprint of the answer's structure after this change (`hashLayout`: which sentences, in
   * which order, in which paragraph of which question). Required on insert, replace, delete and
   * move since Phase 4, so the order of sentences is witnessed too. Left out of the fingerprint
   * when absent, so entries written before it existed still verify.
   */
  layoutHash: Hash.nullish(),
  clientTime: z.string(),
  /** entryHash of entry seq-1, or GENESIS_HASH for seq 0. */
  prevHash: Hash,
});
export type LogEntryBody = z.infer<typeof LogEntryBody>;

export const LogEntry = LogEntryBody.extend({ entryHash: Hash });
export type LogEntry = z.infer<typeof LogEntry>;

/** What the witness server hands back for every entry it accepts. */
export const WitnessReceipt = z.object({
  sessionId: z.string(),
  seq: z.number().int().nonnegative(),
  entryHash: Hash,
  /** Server clock, ISO 8601. The client cannot set this. */
  receivedAt: z.string(),
  /** Ed25519 over the receipt (signing.ts receiptMessage), base64url. Absent before Phase 6. */
  signature: z.string().nullish(),
  keyId: z.string().nullish(),
});
export type WitnessReceipt = z.infer<typeof WitnessReceipt>;

export const WitnessRecord = z.object({ entry: LogEntry, receipt: WitnessReceipt });
export type WitnessRecord = z.infer<typeof WitnessRecord>;

export const VerifyRequest = z.object({
  document: AnswerDocument,
  /** The client's own chain, optional: used only to report where it diverges from the server. */
  chain: z.array(LogEntry).optional(),
});
export type VerifyRequest = z.infer<typeof VerifyRequest>;

/** spoken: dictated; voice_edit: changed by a spoken command; typed: keyboard. */
/** 'scribe' (survey S11): typed by a human scribe and confirmed by the student's own spoken yes. */
export const SentenceOrigin = z.enum(['spoken', 'voice_edit', 'typed', 'scribe']);
export type SentenceOrigin = z.infer<typeof SentenceOrigin>;

/** Voice checks on the clips behind a sentence. They only flag: they never change `status`. */
export const SentenceVoice = z.object({
  /** check: below the voiceprint threshold; unchecked: not enrolled, clip too short, or model off. */
  speaker: z.enum(['match', 'check', 'unchecked']),
  /** Lowest similarity to the student's voiceprint among the sentence's clips. */
  similarity: z.number().nullable(),
  /** suspected: the anti-spoofing score is at or above its threshold. */
  recording: z.enum(['ok', 'suspected', 'unchecked']),
  spoofScore: z.number().nullable(),
  /** suspected: a second person spoke for long enough in one of the sentence's clips (TASKS 3.6). */
  secondVoice: z.enum(['none', 'suspected', 'unchecked']).default('unchecked'),
  secondVoiceSeconds: z.number().nullable().default(null),
});
export type SentenceVoice = z.infer<typeof SentenceVoice>;

export const SentenceVerdict = z.object({
  sentenceId: z.string(),
  /**
   * ok: matches the server's copy and its words were heard (or typed, where typing is allowed).
   * unattested: matches the server's copy, but its words are not in any transcript the server recorded.
   */
  status: z.enum(['ok', 'modified', 'not_witnessed', 'missing', 'unattested']),
  /** Where the witnessed version came from; null when nothing was witnessed. */
  origin: SentenceOrigin.nullable(),
  /** Null for typed sentences and sentences nothing was witnessed for. */
  voice: SentenceVoice.nullable().default(null),
  /** When the server received the latest version of this sentence. */
  witnessedAt: z.string().nullable(),
  /** The audio clip behind the witnessed version, for playback. */
  audioHash: Hash.nullable(),
});
export type SentenceVerdict = z.infer<typeof SentenceVerdict>;

export const VerifyResult = z.object({
  sessionId: z.string(),
  ok: z.boolean(),
  serverChainIntact: z.boolean(),
  entries: z.number().int().nonnegative(),
  sentences: z.array(SentenceVerdict),
  /**
   * Is the submitted order of sentences and paragraphs the witnessed one? ok / modified (reordered,
   * moved to another paragraph or question) / unchecked (a chain written before order was witnessed).
   */
  layout: z.enum(['ok', 'modified', 'unchecked']).default('unchecked'),
  /** First seq where the client's chain differs from the server's; null if it matches or wasn't sent. */
  chainDivergesAt: z.number().int().nonnegative().nullable(),
  checkedAt: z.string(),
});
export type VerifyResult = z.infer<typeof VerifyResult>;
