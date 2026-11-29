import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCommand } from '../src/exam/parser';
import { advance, exercisesFor, instruction, practiceCommand, skip, startPractice, type PracticeEvent } from '../src/exam/practice';

test('every exercise example is a real command that completes it', () => {
  for (const exercise of exercisesFor({ allowFormulas: true })) {
    if (exercise.id === 'dictate') {
      assert.ok(exercise.done({ kind: 'dictated' }));
      continue;
    }
    const parsed = parseCommand(exercise.example);
    assert.ok(parsed, `"${exercise.example}" should parse`);
    assert.ok(exercise.done({ kind: 'action', action: parsed.action, changed: true }), `"${exercise.example}" should complete ${exercise.id}`);
  }
});

test('a practice run goes through every exercise in order, with spoken feedback', () => {
  const exercises = exercisesFor({ allowFormulas: false });
  assert.ok(!exercises.some((e) => e.id === 'formula')); // only when the exam allows formulas
  let state = startPractice();
  assert.match(instruction(state, exercises), /^Exercise 1 of 10\. First, just speak/);

  // The wrong thing doesn't count.
  const wrong = advance(state, exercises, { kind: 'action', action: 'help', changed: false });
  assert.equal(wrong.say, null);

  const events: PracticeEvent[] = [
    { kind: 'dictated' },
    ...exercises.slice(1).map((e) => ({ kind: 'action' as const, action: parseCommand(e.example)!.action, changed: true })),
  ];
  for (const [i, event] of events.entries()) {
    const step = advance(state, exercises, event);
    assert.ok(step.say, `step ${i} should be praised`);
    state = step.state;
  }
  assert.equal(state.completed.length, exercises.length);
  assert.match(instruction(state, exercises), /Practice complete/);
});

test('an edit that changed nothing does not complete it (nothing to undo)', () => {
  const exercises = exercisesFor({ allowFormulas: false });
  const state = { index: exercises.findIndex((e) => e.id === 'undo'), completed: [], skipped: [] };
  assert.equal(advance(state, exercises, { kind: 'action', action: 'undo', changed: false }).say, null);
  assert.ok(advance(state, exercises, { kind: 'action', action: 'undo', changed: true }).say);
});

test('skip and repeat, in English and Hindi', () => {
  assert.equal(practiceCommand('Skip.'), 'skip');
  assert.equal(practiceCommand('next exercise'), 'skip');
  assert.equal(practiceCommand('छोड़ो'), 'skip');
  assert.equal(practiceCommand('what should I do?'), 'repeat');
  assert.equal(practiceCommand('फिर से बताओ'), 'repeat');
  assert.equal(practiceCommand('undo'), null);
  const exercises = exercisesFor({ allowFormulas: false });
  const step = skip(startPractice(), exercises);
  assert.deepEqual(step.state.skipped, ['dictate']);
  assert.match(step.say, /^Skipped\. Exercise 2 of 10/);
});

test('built-in presets: 20 minutes per hour of extra time, in multiples of 5 (audit B6)', async () => {
  const { BUILT_IN_PRESETS, compensatoryMinutes } = await import('../src/exam/presets');
  assert.equal(compensatoryMinutes(180), 60); // a 3-hour paper
  assert.equal(compensatoryMinutes(90), 30);
  assert.equal(compensatoryMinutes(40), 15); // 13.3 rounds up to 15
  assert.equal(compensatoryMinutes(10), 5); // never less than 5
  const base = { durationMinutes: 120, extraTimeMinutes: 0, strictMode: false, allowKeyboard: true, allowFormulas: true, lockScreen: true, practice: false };
  assert.equal(BUILT_IN_PRESETS.find((p) => p.id === 'builtin:depwd-2018')!.apply(base).extraTimeMinutes, 40);
  const language = BUILT_IN_PRESETS.find((p) => p.id === 'builtin:language-paper')!.apply(base);
  assert.equal(language.strictMode, true);
  assert.equal(language.allowKeyboard, false);
});
