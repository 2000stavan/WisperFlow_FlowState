import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerTime, IDLE_CAP_MS, minutesText } from '../src/lib/answer-time';

const at = (min: number) => new Date(Date.UTC(2026, 10, 29, 10, 0) + min * 60_000).toISOString();

test('time and edits per question come from the server timestamps, with long pauses capped (C3)', () => {
  const entries = [
    { seq: 0, op: 'session_start', sentenceId: null, receivedAt: at(0) },
    { seq: 1, op: 'insert', sentenceId: 'q1-s1', receivedAt: at(1) },
    { seq: 2, op: 'insert', sentenceId: 'q1-s2', receivedAt: at(3) },
    { seq: 3, op: 'event', sentenceId: null, receivedAt: at(4) },
    { seq: 4, op: 'insert', sentenceId: 'q2-s1', receivedAt: at(20) }, // a long think: counts as 3 minutes
    { seq: 5, op: 'replace', sentenceId: 'q2-s1', receivedAt: at(21) },
    { seq: 6, op: 'submit', sentenceId: null, receivedAt: at(22) },
  ];
  const time = answerTime(entries, [1, 2, 3]);
  assert.deepEqual(
    time.questions.map((q) => [q.number, q.edits, q.ms / 60_000]),
    [[1, 2, 3], [2, 2, IDLE_CAP_MS / 60_000 + 1], [3, 0, 0]],
  );
  assert.equal(time.usedMs, 21 * 60_000);
  assert.equal(time.questions[2]!.firstAt, null);
  assert.equal(minutesText(0), '–');
  assert.equal(minutesText(20_000), 'under 1 min');
  assert.equal(minutesText(150_000), '3 min');
});
