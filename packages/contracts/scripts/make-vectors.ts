/**
 * Writes test-vectors.json: inputs and the outputs the TypeScript contracts produce.
 * The Python API must reproduce every output exactly (apps/api/tests/test_vectors.py),
 * because the browser and the server fingerprint the same data.
 *
 *   npm run vectors -w @lekhak/contracts
 */
import { writeFileSync } from 'node:fs';
import {
  GENESIS_HASH,
  b64u,
  receiptMessage,
  sealMessage,
  signWithSeed,
  unb64u,
  type SubmissionSeal,
  canonicalJson,
  computeEntryHash,
  hashLayout,
  hashText,
  layoutOf,
  normalizeText,
  sealEntry,
  sha256Hex,
  toBraille,
  toBrf,
  type LogEntry,
  type LogEntryBody,
} from '../src/index';

const TEXTS = [
  'First, the rulers after Aurangzeb were weak.',
  '  The   Mughal\tempire\n was large.  ',
  'प्रकाश संश्लेषण क्या है?',
  'Photosynthesis वह process है जिसमें पौधे sunlight से अपना भोजन बनाते हैं।',
  'café',
  'café',
  'non breaking　ideographic em space',
  '﻿byte order mark',
  'quotes "double" and \'single\' and back\\slash',
  'control\u0001char\u001fend',
  'line separator paragraph',
  'emoji 👍🏽 and maths x² ≥ 0',
  'मराठी: प्रकाशसंश्लेषण म्हणजे काय?',
  '',
];

const JSON_VALUES: unknown[] = [
  { b: 1, a: { d: 2, c: [3, 'x', null] } },
  { text: 'tab\there "quote" \\ slash / done', n: null, list: [] },
  { hindi: 'भोजन', emoji: '👍', control: '\u0000\u0007\u001f', del: '\u007f' },
  { nested: { z: { y: { x: 'deep' } } }, seq: 42, zero: 0 },
];

async function main() {
  const texts = await Promise.all(
    TEXTS.map(async (text) => ({ text, normalized: normalizeText(text), hash: await hashText(text) })),
  );

  const canonical = await Promise.all(
    JSON_VALUES.map(async (value) => {
      const json = canonicalJson(value);
      return { value, canonical: json, sha256: await sha256Hex(json) };
    }),
  );

  // Phase 4: answer structures. Question numbers sort as strings ("10" before "2"); empty paragraphs and
  // empty answers are left out; only ids count, never text.
  const sentence = (id: string) => ({ id, text: `text of ${id}`, kind: 'text' as const, source: 'voice' as const, audioId: null });
  const answer = (number: number, paragraphs: string[][]) => ({
    questionId: `q${number}`,
    number,
    paragraphs: paragraphs.map((ids, i) => ({ id: `q${number}-p${i + 1}`, sentences: ids.map(sentence) })),
  });
  const layoutDocs = [
    { answers: [] },
    { answers: [answer(1, [['q1-s1', 'q1-s2', 'q1-s3']]), answer(2, [[]])] },
    { answers: [answer(1, [['q1-s1', 'q1-s2', 'q1-s3', 'q1-s4']])] },
    { answers: [answer(1, [['q1-s1', 'q1-s2', 'q1-s4', 'q1-s3']])] },
    { answers: [answer(1, [['q1-s1', 'q1-s2'], [], ['q1-s4', 'q1-s3']]), answer(10, [['q10-s1']]), answer(2, [['q2-s2', 'q2-s1']])] },
  ];
  const layouts = await Promise.all(
    layoutDocs.map(async (document) => ({ document, canonical: canonicalJson(layoutOf(document)), hash: await hashLayout(document) })),
  );
  const L = layouts.map((l) => l.hash);

  const sessionId = '6dc6ffe8-9757-40b3-b628-cd9f100fa81e';
  const bodies: Array<Omit<LogEntryBody, 'seq' | 'prevHash' | 'sessionId'>> = [
    { op: 'session_start', sentenceId: null, textHash: null, audioHash: null, source: 'system', detail: null, clientTime: '2026-11-28T10:00:00.000Z' },
    { op: 'insert', sentenceId: 'q1-s1', textHash: texts[0]!.hash, audioHash: 'a'.repeat(64), source: 'voice', detail: null, clientTime: '2026-11-28T10:00:05.123Z' },
    { op: 'replace', sentenceId: 'q1-s1', textHash: texts[2]!.hash, audioHash: 'b'.repeat(64), source: 'command', detail: null, clientTime: '2026-11-28T10:00:09.000Z' },
    { op: 'event', sentenceId: null, textHash: null, audioHash: null, source: 'system', detail: 'focus_lost "quoted" भोजन', clientTime: '2026-11-28T10:01:00.000Z' },
    { op: 'insert', sentenceId: 'q2-s1', textHash: texts[3]!.hash, audioHash: null, source: 'keyboard', detail: 'formula', clientTime: '2026-11-28T10:02:00.000Z' },
    { op: 'delete', sentenceId: 'q1-s1', textHash: null, audioHash: null, source: 'command', detail: null, clientTime: '2026-11-28T10:03:00.000Z' },
    // From Phase 2: entries that carry the server's transcript id (included in the fingerprint).
    { op: 'insert', sentenceId: 'q2-s2', textHash: texts[12]!.hash, audioHash: 'c'.repeat(64), source: 'voice', detail: null, clientTime: '2026-11-28T10:03:30.000Z', transcriptId: 't-3f9c2a7b1e' },
    { op: 'insert', sentenceId: 'q2-s3', textHash: texts[11]!.hash, audioHash: 'd'.repeat(64), source: 'command', detail: 'formula', clientTime: '2026-11-28T10:03:40.000Z', transcriptId: 'भोजन-"id"' },
    { op: 'submit', sentenceId: null, textHash: null, audioHash: null, source: 'system', detail: 'time_up', clientTime: '2026-11-28T10:04:00.000Z' },
    // From Phase 4: entries that carry the answer's structure (included in the fingerprint), and moves.
    // Appended after the older entries, so every earlier fingerprint stays exactly the same.
    { op: 'insert', sentenceId: 'q1-s4', textHash: texts[0]!.hash, audioHash: 'e'.repeat(64), source: 'voice', detail: null, clientTime: '2026-11-28T10:05:00.000Z', transcriptId: 't-77aa', layoutHash: L[2] },
    { op: 'move', sentenceId: 'q1-s4', textHash: null, audioHash: 'f'.repeat(64), source: 'command', detail: 'move_up', clientTime: '2026-11-28T10:05:10.000Z', transcriptId: 't-77ab', layoutHash: L[3] },
    { op: 'move', sentenceId: null, textHash: null, audioHash: null, source: 'command', detail: 'new_paragraph', clientTime: '2026-11-28T10:05:20.000Z', layoutHash: L[4] },
    { op: 'delete', sentenceId: 'q1-s4', textHash: null, audioHash: null, source: 'keyboard', detail: null, clientTime: '2026-11-28T10:05:30.000Z', layoutHash: L[1] },
  ];
  const chain: LogEntry[] = [];
  for (const [seq, body] of bodies.entries()) {
    chain.push(await sealEntry({ ...body, sessionId, seq, prevHash: chain.at(-1)?.entryHash ?? GENESIS_HASH }));
  }
  const bodyHashes = await Promise.all(chain.map((e) => computeEntryHash(e)));

  const braille = ['Hello World 42.', 'प्रकाश संश्लेषण क्या है? २०२६', 'Q1. Give two reasons (2 marks).', 'Aarti Sharma\nRoll 12'].map(
    (text) => {
      const cells = toBraille(text);
      return { text, braille: cells, brf: toBrf(cells) };
    },
  );

  // From Phase 6: Ed25519 with a fixed seed. Ed25519 signatures are deterministic, so the server's
  // signer must produce exactly these bytes, and the browser's checker must accept them.
  const seed = Uint8Array.from({ length: 32 }, (_, i) => i);
  const pkcs8 = new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20, ...seed]);
  const jwk = await crypto.subtle.exportKey('jwk', await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, true, ['sign']));
  const publicKey = jwk.x!;
  const keyId = (await sha256Hex(unb64u(publicKey))).slice(0, 16);
  const receipt = { sessionId, seq: 3, entryHash: chain[3]!.entryHash, receivedAt: '2026-11-28T10:01:02.345Z' };
  const seal: SubmissionSeal = {
    type: 'lekhak.submission', v: 1, keyId, sessionId, exam: 'History, Class 10 — मध्यावधि', rollNumber: '12',
    submittedAt: '2026-11-28T11:00:00.000Z', documentHash: texts[0]!.hash, chainHead: chain.at(-1)!.entryHash,
    entries: chain.length, words: [42, 0, 17],
  };
  const sealSignature = await signWithSeed(seed, sealMessage(seal));
  const signing = {
    seed: Array.from(seed, (b) => b.toString(16).padStart(2, '0')).join(''),
    publicKey,
    keyId,
    receipt: { ...receipt, signature: await signWithSeed(seed, receiptMessage(keyId, receipt)) },
    seal,
    sealSignature,
    payload: `${b64u(sealMessage(seal))}.${sealSignature}`,
  };

  const out = { generatedBy: 'packages/contracts/scripts/make-vectors.ts', texts, canonical, chain, bodyHashes, braille, layouts, signing };
  writeFileSync(new URL('../test-vectors.json', import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
  console.log(`wrote ${texts.length} texts, ${canonical.length} JSON values, ${chain.length} log entries, ${braille.length} Braille samples`);
}

await main();
