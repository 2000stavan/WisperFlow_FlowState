import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { canonicalJson, checkChain, computeEntryHash, hashLayout, hashText, layoutOf, normalizeText, sha256Hex, toBraille, toBrf, type AnswerDocument, type LogEntry } from '../src/index';

/** The TypeScript side must still produce what test-vectors.json says (the Python side checks the same file). */
const vectors = JSON.parse(readFileSync(new URL('../test-vectors.json', import.meta.url), 'utf8')) as {
  texts: Array<{ text: string; normalized: string; hash: string }>;
  canonical: Array<{ value: unknown; canonical: string; sha256: string }>;
  chain: LogEntry[];
  bodyHashes: string[];
  braille: Array<{ text: string; braille: string; brf: string }>;
  layouts: Array<{ document: Pick<AnswerDocument, 'answers'>; canonical: string; hash: string }>;
};

test('text normalisation and hashing match the vectors', async () => {
  for (const v of vectors.texts) {
    assert.equal(normalizeText(v.text), v.normalized, JSON.stringify(v.text));
    assert.equal(await hashText(v.text), v.hash, JSON.stringify(v.text));
  }
});

test('canonical JSON matches the vectors', async () => {
  for (const v of vectors.canonical) {
    assert.equal(canonicalJson(v.value), v.canonical);
    assert.equal(await sha256Hex(v.canonical), v.sha256);
  }
});

test('the log chain matches the vectors', async () => {
  assert.deepEqual(await checkChain(vectors.chain), { intact: true, brokenAt: null });
  for (const [i, entry] of vectors.chain.entries()) assert.equal(await computeEntryHash(entry), vectors.bodyHashes[i]);
});

test('Braille output matches the vectors', () => {
  for (const v of vectors.braille) {
    assert.equal(toBraille(v.text), v.braille);
    assert.equal(toBrf(v.braille), v.brf);
  }
});

test('answer layouts (order witnessing) match the vectors', async () => {
  assert.ok(vectors.layouts.length >= 5);
  for (const v of vectors.layouts) {
    assert.equal(canonicalJson(layoutOf(v.document)), v.canonical);
    assert.equal(await hashLayout(v.document), v.hash);
  }
});
