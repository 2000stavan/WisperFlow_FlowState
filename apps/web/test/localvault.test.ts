import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSealedCopy, localCryptoAvailable, openCopy, sealCopy } from '../src/lib/localvault';

// 32 bytes, base64url without padding, as the server sends `localKey`.
const KEY = Buffer.alloc(32, 7).toString('base64url');
const OTHER = Buffer.alloc(32, 8).toString('base64url');

test('the browser copy is encrypted and opens again with the same key', async () => {
  assert.equal(localCryptoAvailable(), true);
  const copy = { version: 2, editor: { doc: { text: 'मुग़ल साम्राज्य was weak.' } }, log: [{ seq: 0 }] };
  const sealed = await sealCopy(KEY, copy);
  assert.ok(isSealedCopy(sealed));
  assert.ok(!sealed.data.includes('weak') && !JSON.stringify(sealed).includes('मुग़ल'));
  assert.deepEqual(await openCopy(KEY, sealed), copy);
  const again = await sealCopy(KEY, copy);
  assert.notEqual(again.iv, sealed.iv); // a fresh nonce every save
});

test('a wrong key or a changed copy does not open', async () => {
  const sealed = await sealCopy(KEY, { version: 2, editor: {}, log: [] });
  await assert.rejects(openCopy(OTHER, sealed));
  const flipped = Buffer.from(sealed.data, 'base64');
  flipped[0] = (flipped[0] ?? 0) ^ 1;
  await assert.rejects(openCopy(KEY, { ...sealed, data: flipped.toString('base64') }));
  assert.equal(isSealedCopy({ version: 2, editor: {}, log: [] }), false);
});
