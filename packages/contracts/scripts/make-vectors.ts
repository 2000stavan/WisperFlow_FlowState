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
  canonicalJson,
  computeEntryHash,
  hashText,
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

  const out = { generatedBy: 'packages/contracts/scripts/make-vectors.ts', texts, canonical, chain, bodyHashes, braille };
  writeFileSync(new URL('../test-vectors.json', import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
  console.log(`wrote ${texts.length} texts, ${canonical.length} JSON values, ${chain.length} log entries, ${braille.length} Braille samples`);
}

await main();
