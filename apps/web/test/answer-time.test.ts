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

test('the microphone check says what is wrong in words the student can act on (C4)', async () => {
  const { micProblem, peakDb } = await import('../src/lib/audio/mic');
  assert.match(micProblem(null, false), /https/);
  assert.match(micProblem(new DOMException('no', 'NotAllowedError'), true), /blocked the microphone/);
  assert.match(micProblem(new DOMException('no', 'NotFoundError'), true), /No microphone was found/);
  assert.match(micProblem(new DOMException('busy', 'NotReadableError'), true), /Another program/);
  assert.equal(peakDb(new Float32Array(100)), -Infinity);
  assert.ok(Math.abs(peakDb(Float32Array.from([0.1, -0.5, 0.2])) - 20 * Math.log10(0.5)) < 1e-9);
});

test('subject words: up to 10, each once, names and longer terms first (C6)', async () => {
  const { practiceWords, MAX_WORDS } = await import('../src/lib/practice-words');
  const paper = {
    id: 'p', title: 't', subject: 's',
    questions: [
      { id: 'q1', number: 1, text: 'a', marks: 1, lang: 'en-IN' as const, terms: ['tax', 'Aurangzeb', 'jizya'] },
      { id: 'q2', number: 2, text: 'b', marks: 1, lang: 'hi-IN' as const, terms: ['aurangzeb', ...Array.from({ length: 12 }, (_, i) => `term${i}`)] },
    ],
  };
  const words = practiceWords(paper);
  assert.equal(words.length, MAX_WORDS);
  assert.equal(words[0]!.term, 'Aurangzeb');
  assert.equal(words.filter((w) => w.term.toLowerCase() === 'aurangzeb').length, 1);
});

test('the live view says what changed, for invigilators using a screen reader (C8)', async () => {
  const { alertsFor, isOffline } = await import('../src/lib/live-alerts');
  const base = {
    sessionId: 's1', studentName: 'Aarti', rollNumber: '12', state: 'writing', voiceWarnings: 0, integrityEvents: 0, joins: 1,
    verified: null, unsynced: 0, submittedBy: null, lastSeenAt: new Date(0).toISOString(),
  } as unknown as Parameters<typeof alertsFor>[1];
  assert.deepEqual(alertsFor(undefined, base), []);
  assert.deepEqual(alertsFor(base, base), []);
  assert.deepEqual(alertsFor(base, { ...base, voiceWarnings: 1, integrityEvents: 2 }), [
    'Aarti (roll 12): voice warning. Listen to that sentence.',
    'Aarti (roll 12) left the exam screen.',
  ]);
  assert.deepEqual(alertsFor(base, { ...base, state: 'submitted', submittedBy: 'server' }), ['Aarti (roll 12): time ran out, answers submitted.']);
  assert.deepEqual(alertsFor(base, { ...base, unsynced: 3 }), ['Aarti (roll 12): changes are waiting to sync.']);
  assert.equal(isOffline(base, 30_000), true);
  assert.equal(isOffline(base, 10_000), false);
  assert.equal(isOffline({ ...base, state: 'submitted' }, 30_000), false);
});
