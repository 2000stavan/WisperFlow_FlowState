import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GENESIS_HASH,
  canonicalJson,
  checkChain,
  hashText,
  sealEntry,
  type LogEntry,
  type LogEntryBody,
} from '../src/index';

function body(seq: number, prevHash: string, overrides: Partial<LogEntryBody> = {}): LogEntryBody {
  return {
    sessionId: 's1',
    seq,
    op: seq === 0 ? 'session_start' : 'insert',
    sentenceId: seq === 0 ? null : `q1-s${seq}`,
    textHash: null,
    audioHash: null,
    source: 'system',
    detail: null,
    clientTime: '2026-11-28T10:00:00.000Z',
    prevHash,
    ...overrides,
  };
}

async function buildChain(length: number): Promise<LogEntry[]> {
  const chain: LogEntry[] = [];
  let prev = GENESIS_HASH;
  for (let seq = 0; seq < length; seq++) {
    const entry = await sealEntry(body(seq, prev));
    chain.push(entry);
    prev = entry.entryHash;
  }
  return chain;
}

test('canonicalJson ignores key order', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: 3 } }), canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
});

test('hashText normalises whitespace and Unicode form', async () => {
  assert.equal(await hashText('  The  Mughal empire '), await hashText('The Mughal empire'));
  // "é" as one code point vs "e" + combining accent
  assert.equal(await hashText('café'), await hashText('café'));
  assert.notEqual(await hashText('weak'), await hashText('strong'));
});

test('an untouched chain checks out', async () => {
  assert.deepEqual(await checkChain(await buildChain(5)), { intact: true, brokenAt: null });
});

test('editing one entry without resealing breaks the chain there', async () => {
  const chain = await buildChain(5);
  chain[2] = { ...chain[2]!, textHash: 'f'.repeat(64) };
  assert.deepEqual(await checkChain(chain), { intact: false, brokenAt: 2 });
});

test('a fully resealed (forged) local chain still checks out on its own', async () => {
  // This is why verification must use the witness server's copy, not the device's.
  const forged: LogEntry[] = [];
  let prev = GENESIS_HASH;
  for (const entry of await buildChain(4)) {
    const resealed = await sealEntry({ ...entry, prevHash: prev, textHash: entry.seq === 2 ? 'a'.repeat(64) : entry.textHash });
    forged.push(resealed);
    prev = resealed.entryHash;
  }
  assert.equal((await checkChain(forged)).intact, true);
});
