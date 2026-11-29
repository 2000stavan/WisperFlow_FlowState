import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { b64u, canonicalJson, checkPayload, receiptMessage, verifySignature, type PublicKey } from '../src';

const v = JSON.parse(readFileSync(new URL('../test-vectors.json', import.meta.url), 'utf8')).signing;
const key: PublicKey = { algorithm: 'Ed25519', keyId: v.keyId, publicKey: v.publicKey, previous: [] };

test('a genuine printed code checks out offline', async () => {
  const result = await checkPayload(v.payload, key);
  assert.equal(result.valid, true);
  assert.deepEqual(result.seal, v.seal);
  assert.equal((await checkPayload(`https://school.example/verify#${v.payload}`, key)).valid, true);
});

test('a changed code, a foreign key or junk does not', async () => {
  const forged = { ...v.seal, rollNumber: '13' };
  const tampered = `${b64u(new TextEncoder().encode(canonicalJson(forged)))}.${v.sealSignature}`;
  const r = await checkPayload(tampered, key);
  assert.equal(r.valid, false);
  assert.match(r.reason!, /changed/);
  assert.equal((await checkPayload(v.payload, { ...key, keyId: '0'.repeat(16) })).valid, false);
  for (const junk of ['', 'hello', 'a.b', '!!.??']) assert.equal((await checkPayload(junk, key)).seal, null);
});

test('receipts verify, and only for their own entry', async () => {
  const r = v.receipt;
  assert.equal(await verifySignature(v.publicKey, receiptMessage(v.keyId, r), r.signature), true);
  assert.equal(await verifySignature(v.publicKey, receiptMessage(v.keyId, { ...r, seq: r.seq + 1 }), r.signature), false);
});

test('a sheet signed before a key rotation still checks out with the retired key (audit B7)', async () => {
  const rotated: PublicKey = {
    algorithm: 'Ed25519',
    keyId: 'ffffffffffffffff',
    publicKey: 'A'.repeat(43),
    previous: [{ keyId: v.keyId, publicKey: v.publicKey }],
  };
  assert.equal((await checkPayload(v.payload, rotated)).valid, true);
  const unknown: PublicKey = { ...rotated, previous: [] };
  assert.equal((await checkPayload(v.payload, unknown)).valid, false);
});
