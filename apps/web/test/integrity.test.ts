import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry, WitnessReceipt } from '@lekhak/contracts';
import { ApiError } from '../src/lib/api';
import { IntegrityLog } from '../src/lib/integrity';

const receipt = (e: LogEntry): WitnessReceipt => ({ sessionId: e.sessionId, seq: e.seq, entryHash: e.entryHash, receivedAt: 'now' });
const entry = { op: 'event', sentenceId: null, textHash: null, audioHash: null, source: 'system', detail: 'x' } as const;

test('a refused entry is reported once, and nothing after it is sent', async () => {
  const sent: number[] = [];
  const refused: Array<[number | null, number]> = [];
  const log = new IntegrityLog(
    's1',
    async (e) => {
      sent.push(e.seq);
      if (e.seq === 1) throw new ApiError('entry does not extend the witnessed chain', 409, { expectedSeq: 3 });
      return receipt(e);
    },
    () => {},
    [],
    (err, e) => refused.push([err.status, e.seq]),
  );
  await log.append(entry);
  await log.append(entry);
  await log.append(entry);
  await log.drain(50);
  await log.flush();
  await log.flush();
  assert.deepEqual(refused, [[409, 1]]); // reported once, however often it is retried
  assert.ok(!sent.includes(2)); // order kept: entry 2 never overtakes the refused entry 1
  assert.equal(log.pending, 2);
});

test('network failures are retried, not reported as refusals', async () => {
  const refused: unknown[] = [];
  const log = new IntegrityLog(
    's2',
    async () => {
      throw new ApiError('offline', null);
    },
    () => {},
    [],
    () => refused.push(1),
  );
  await log.append(entry);
  await log.drain(20);
  log.stop();
  assert.equal(refused.length, 0);
});
