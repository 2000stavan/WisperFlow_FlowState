/**
 * Phase 4: cursor-based voice editing for students who can't see the screen.
 * Every new command is checked in English and Hindi (TASKS 4.6), then the editor behaviour,
 * then a full "screen off" session: written, reordered and corrected by commands alone.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allSentences, hashLayout, layoutOf, type EditAction, type QuestionPaper } from '@lekhak/contracts';
import {
  appendText,
  applyEdit,
  createEditorState,
  cursorOf,
  diffSentences,
  landmark,
  type EditOutcome,
  type EditorAction,
  type EditorState,
} from '../src/exam/model';
import { parseCommand } from '../src/exam/parser';

const PAPER: QuestionPaper = {
  id: 'p1',
  title: 'Test paper',
  subject: 'History',
  questions: [
    { id: 'q1', number: 1, text: 'Give two reasons for the decline of the Mughal Empire.', marks: 2, lang: 'en-IN', terms: [] },
    { id: 'q2', number: 2, text: 'प्रकाश संश्लेषण क्या है?', marks: 1, lang: 'hi-IN', terms: [] },
  ],
};
const voice = { source: 'voice' as const, audioId: 'a1' };
type ActionBody = EditAction extends infer X ? (X extends EditAction ? Omit<X, 'type'> : never) : never;
const A = (a: ActionBody) => ({ type: 'action', ...a }) as EditAction;

// ── Parsing: every new command, English and Hindi ──────────

const COMMANDS: Array<[string[], EditAction]> = [
  [['Go to sentence 2.', 'go to sentence two', 'वाक्य 2 पर जाओ', 'वाक्य दो पर जाओ', 'वाक्य २ पर जाओ'], A({ action: 'go_to_sentence', number: 2 })],
  [['go to paragraph 2 sentence 3', 'go to sentence three of paragraph two'], A({ action: 'go_to_sentence', number: 3, paragraph: 2 })],
  [['Go to paragraph 1', 'jump to paragraph one', 'पैराग्राफ 1 पर जाओ', 'अनुच्छेद एक पर जाओ'], A({ action: 'go_to_paragraph', number: 1 })],
  [['Go to the start.', 'go to the beginning of my answer', 'शुरू में जाओ', 'शुरुआत पर जाओ'], A({ action: 'go_to', place: 'start' })],
  [['go to the end', 'Go to end of answer', 'अंत में जाओ', 'आखिर में जाओ'], A({ action: 'go_to', place: 'end' })],
  [['next sentence', 'go to the next sentence', 'अगला वाक्य'], A({ action: 'go_to', place: 'next' })],
  [['previous sentence', 'go back a sentence', 'पिछला वाक्य', 'पिछले वाक्य पर जाओ'], A({ action: 'go_to', place: 'previous' })],
  [['read from here', 'Read on.', 'continue reading', 'यहाँ से पढ़ो', 'यहां से पढो'], A({ action: 'read_from_here' })],
  [['read sentence 3', 'read sentence three', 'वाक्य 3 पढ़ो', 'वाक्य तीन पढ़ो'], A({ action: 'read', target: { kind: 'sentence', ref: '3' } })],
  [['read paragraph 2', 'read paragraph two', 'पैराग्राफ 2 पढ़ो', 'अनुच्छेद दो पढ़ो'], A({ action: 'read', target: { kind: 'paragraph', ref: '2' } })],
  [['read this sentence', 'read it again', 'यह वाक्य पढ़ो'], A({ action: 'read', target: { kind: 'sentence', ref: 'this' } })],
  [['read this paragraph', 'read paragraph', 'यह पैराग्राफ पढ़ो'], A({ action: 'read', target: { kind: 'paragraph', ref: 'this' } })],
  [['insert after this', 'Write after that.', 'इसके बाद लिखो', 'इसके बाद जोड़ो'], A({ action: 'insert_after_this' })],
  [['move this sentence up', 'move it up', 'move up', 'यह वाक्य ऊपर करो', 'वाक्य को ऊपर ले जाओ'], A({ action: 'move_sentence', direction: 'up' })],
  [['move this sentence down', 'Move the sentence down.', 'यह वाक्य नीचे करो', 'इस वाक्य को नीचे करो'], A({ action: 'move_sentence', direction: 'down' })],
  [['delete sentence 3', 'delete sentence three', 'delete the third sentence', 'वाक्य 3 हटाओ', 'वाक्य तीन मिटाओ'], A({ action: 'delete', target: { kind: 'sentence', ref: '3' } })],
  [['delete paragraph 2', 'delete the second paragraph', 'पैराग्राफ 2 हटाओ', 'अनुच्छेद दो हटा दो'], A({ action: 'delete', target: { kind: 'paragraph', ref: '2' } })],
  [['delete this sentence', 'delete that', 'यह वाक्य हटाओ'], A({ action: 'delete', target: { kind: 'sentence', ref: 'this' } })],
  [['delete this paragraph', 'यह पैराग्राफ हटाओ'], A({ action: 'delete', target: { kind: 'paragraph', ref: 'this' } })],
  [['delete the last sentence', 'आखिरी वाक्य हटाओ'], A({ action: 'delete', target: { kind: 'sentence', ref: 'last' } })],
  [['delete the last paragraph'], A({ action: 'delete', target: { kind: 'paragraph', ref: 'last' } })],
  [['speak faster', 'Faster.', 'talk a bit quicker', 'तेज़ बोलो', 'जल्दी बोलो'], A({ action: 'set_voice', change: 'faster' })],
  [['speak slower', 'slower please', 'धीरे बोलो'], A({ action: 'set_voice', change: 'slower' })],
  [['normal speed', 'reset the speed', 'सामान्य गति'], A({ action: 'set_voice', change: 'reset_speed' })],
  [['change voice', 'use a different voice', 'आवाज़ बदलो', 'आवाज बदलो'], A({ action: 'set_voice', change: 'next_voice' })],
  [['be brief', 'less detail', 'कम बोलो', 'संक्षेप में बताओ'], A({ action: 'set_voice', change: 'brief' })],
  [['more detail', 'be detailed', 'विस्तार से बताओ', 'ज़्यादा बोलो'], A({ action: 'set_voice', change: 'detailed' })],
  [['normal detail'], A({ action: 'set_voice', change: 'normal' })],
];

test('every new command parses, in English and Hindi', () => {
  for (const [phrases, expected] of COMMANDS) {
    for (const phrase of phrases) assert.deepEqual(parseCommand(phrase), expected, phrase);
  }
  // Existing commands keep their meaning.
  assert.deepEqual(parseCommand('next question'), A({ action: 'next_question' }));
  assert.deepEqual(parseCommand('पिछला प्रश्न'), A({ action: 'previous_question' }));
  assert.deepEqual(parseCommand('read the last sentence'), A({ action: 'read', target: { kind: 'sentence', ref: 'last' } }));
  // An unknown number goes to the AI instead of guessing.
  assert.equal(parseCommand('go to sentence banana'), null);
});

// ── The editor ─────────────────────────────────────────────

function run(state: EditorState, command: string, verbosity: 'brief' | 'normal' | 'detailed' = 'normal'): EditOutcome {
  const action = parseCommand(command);
  assert.ok(action, `"${command}" should parse`);
  return applyEdit(state, action as EditorAction, PAPER, voice, { verbosity });
}

function step(state: EditorState, command: string): EditorState {
  const outcome = run(state, command);
  assert.ok(outcome.kind === 'changed' || outcome.kind === 'navigate', `"${command}" gave ${outcome.kind}: ${'say' in outcome ? outcome.say : ''}`);
  return outcome.state;
}

const texts = (state: EditorState) => allSentences(state.doc).map((s) => s.text);
const paragraphs = (state: EditorState) => state.doc.answers[0]!.paragraphs.map((p) => p.sentences.map((s) => s.text));

function threeSentences(): EditorState {
  return appendText(createEditorState('s1', PAPER), 'One. Two. Three.', voice);
}

test('the cursor starts at the end, so dictation appends as before Phase 4', () => {
  const state = threeSentences();
  assert.deepEqual(cursorOf(state), { at: 'end' });
  assert.equal(landmark(state), 'End of the answer. Paragraph 1, sentence 3 of 3.');
  assert.deepEqual(texts(appendText(state, 'Four.', voice)), ['One.', 'Two.', 'Three.', 'Four.']);
});

test('go to sentence N, then dictation inserts after it (4.3) and the cursor follows', () => {
  let state = step(threeSentences(), 'go to sentence 1');
  assert.equal(landmark(state), 'Paragraph 1, sentence 1 of 3.');
  state = appendText(state, 'One and a half. Still one.', voice);
  assert.deepEqual(texts(state), ['One.', 'One and a half.', 'Still one.', 'Two.', 'Three.']);
  assert.equal(landmark(state), 'Paragraph 1, sentence 3 of 5.');
  // Ids are new, never reused, even though the sentences went in the middle.
  assert.deepEqual(allSentences(state.doc).map((s) => s.id), ['q1-s1', 'q1-s4', 'q1-s5', 'q1-s2', 'q1-s3']);
});

test('landmarks after every move (4.4), with the sentence unless brief', () => {
  const state = threeSentences();
  const normal = run(state, 'go to sentence 2');
  assert.equal(normal.kind === 'navigate' && normal.say, 'Paragraph 1, sentence 2 of 3. Two.');
  const brief = run(state, 'go to sentence 2', 'brief');
  assert.equal(brief.kind === 'navigate' && brief.say, 'Paragraph 1, sentence 2 of 3.');
  const start = run(state, 'go to the start');
  assert.equal(start.kind === 'navigate' && start.say, 'Start of the answer.');
  const tooFar = run(state, 'go to sentence 7');
  assert.deepEqual(tooFar, { kind: 'noop', say: 'Paragraph 1 has 3 sentences.' });
});

test('start, end, next and previous', () => {
  let state = step(threeSentences(), 'go to the start');
  state = appendText(state, 'Zero.', voice);
  assert.deepEqual(texts(state), ['Zero.', 'One.', 'Two.', 'Three.']);
  state = step(state, 'next sentence');
  assert.equal(landmark(state), 'Paragraph 1, sentence 2 of 4.');
  state = step(state, 'previous sentence');
  state = step(state, 'previous sentence');
  assert.equal(landmark(state), 'Start of the answer.');
  state = step(state, 'go to the end');
  assert.deepEqual(cursorOf(state), { at: 'end' });
  state = step(state, 'next sentence');
  assert.deepEqual(cursorOf(state), { at: 'end' });
});

test('read from here, read sentence N, read paragraph N', () => {
  let state = step(threeSentences(), 'new paragraph');
  state = appendText(state, 'Four. Five.', voice);
  state = step(state, 'go to paragraph 1');
  state = step(state, 'next sentence');
  assert.deepEqual(run(state, 'read from here'), { kind: 'say', say: 'Two. Three. Four. Five.', lang: 'en-IN' });
  assert.deepEqual(run(state, 'read sentence 3'), { kind: 'say', say: 'Three.', lang: 'en-IN' });
  assert.deepEqual(run(state, 'read paragraph 2'), { kind: 'say', say: 'Four. Five.', lang: 'en-IN' });
  assert.deepEqual(run(state, 'read this sentence'), { kind: 'say', say: 'Two.', lang: 'en-IN' });
  assert.deepEqual(run(state, 'read paragraph 5'), { kind: 'say', say: 'There is no paragraph 5.', lang: 'en-IN' });
});

test('insert after this says where the next words go, and changes nothing', () => {
  const at = step(threeSentences(), 'go to sentence 2');
  assert.deepEqual(run(at, 'insert after this'), { kind: 'say', say: 'What you say now goes after: Two.', lang: 'en-IN' });
  assert.equal((run(threeSentences(), 'insert after this') as { say: string }).say, 'You are at the end. What you say is added at the end.');
});

test('move this sentence up and down, across paragraphs too', () => {
  let state = step(threeSentences(), 'go to sentence 3');
  state = step(state, 'move this sentence up');
  assert.deepEqual(texts(state), ['One.', 'Three.', 'Two.']);
  assert.equal(landmark(state), 'Paragraph 1, sentence 2 of 3.');
  state = step(state, 'move it up');
  assert.deepEqual(texts(state), ['Three.', 'One.', 'Two.']);
  assert.deepEqual(run(state, 'move up'), { kind: 'noop', say: 'This is already the first sentence.' });
  // Into the next paragraph and back.
  state = step(state, 'go to the end');
  state = step(state, 'new paragraph');
  state = appendText(state, 'Four.', voice);
  state = step(state, 'go to paragraph 1');
  state = step(state, 'go to sentence 3');
  state = step(state, 'move down');
  assert.deepEqual(paragraphs(state), [['Three.', 'One.'], ['Two.', 'Four.']]);
  state = step(state, 'move up');
  assert.deepEqual(paragraphs(state), [['Three.', 'One.', 'Two.'], ['Four.']]);
});

test('a move changes no text, but changes the layout the witness is told about', async () => {
  const before = step(threeSentences(), 'go to sentence 3');
  const outcome = run(before, 'move this sentence up');
  assert.equal(outcome.kind, 'changed');
  const after = (outcome as { state: EditorState }).state;
  assert.deepEqual(diffSentences(before.doc, after.doc), []);
  assert.notEqual(await hashLayout(after.doc), await hashLayout(before.doc));
  assert.deepEqual(layoutOf(after.doc), { '1': [['q1-s1', 'q1-s3', 'q1-s2']] });
  assert.equal((outcome as { movedId?: string }).movedId, 'q1-s3');
});

test('delete sentence N and paragraph N; the cursor moves back to the sentence before', () => {
  let state = step(threeSentences(), 'delete sentence 2');
  assert.deepEqual(texts(state), ['One.', 'Three.']);
  state = step(state, 'go to sentence 2');
  state = step(state, 'delete this sentence');
  assert.deepEqual(texts(state), ['One.']);
  assert.equal(landmark(state), 'Paragraph 1, sentence 1 of 1.');
  state = step(state, 'go to the end');
  state = step(state, 'new paragraph');
  state = appendText(state, 'Two. Three.', voice);
  state = step(state, 'delete paragraph 1');
  assert.deepEqual(paragraphs(state), [['Two.', 'Three.']]);
  assert.deepEqual(run(state, 'delete sentence 9'), { kind: 'noop', say: 'There is no sentence 9 in this paragraph.' });
});

test('new paragraph in the middle splits the paragraph, and dictation starts the new one', () => {
  let state = step(threeSentences(), 'go to sentence 1');
  state = step(state, 'new paragraph');
  assert.deepEqual(paragraphs(state), [['One.'], ['Two.', 'Three.']]);
  state = appendText(state, 'Intro to part two.', voice);
  assert.deepEqual(paragraphs(state), [['One.'], ['Intro to part two.', 'Two.', 'Three.']]);
});

test('replace prefers the sentence at the cursor', () => {
  let state = appendText(createEditorState('s1', PAPER), 'The army was weak. The rulers were weak.', voice);
  state = step(state, 'go to sentence 1');
  state = step(state, 'replace weak with feeble');
  assert.deepEqual(texts(state), ['The army was feeble.', 'The rulers were weak.']);
});

test('Hindi answer: navigate and reorder by Hindi commands', () => {
  let state = step(createEditorState('s1', PAPER), 'next question');
  state = appendText(state, 'पौधे भोजन बनाते हैं। यह प्रकाश संश्लेषण है। इसमें धूप लगती है।', voice);
  state = step(state, 'वाक्य 3 पर जाओ');
  state = step(state, 'यह वाक्य ऊपर करो');
  assert.deepEqual(texts(state).slice(0), ['पौधे भोजन बनाते हैं।', 'इसमें धूप लगती है।', 'यह प्रकाश संश्लेषण है।']);
  assert.deepEqual(run(state, 'यहाँ से पढ़ो'), { kind: 'say', say: 'इसमें धूप लगती है। यह प्रकाश संश्लेषण है।', lang: 'hi-IN' });
  state = step(state, 'वाक्य 1 हटाओ');
  assert.equal(allSentences(state.doc).length, 2);
});

test('cursors are kept per question', () => {
  let state = step(threeSentences(), 'go to sentence 1');
  state = step(state, 'next question');
  assert.deepEqual(cursorOf(state), { at: 'end' });
  state = step(state, 'previous question');
  assert.deepEqual(cursorOf(state), { at: 'sentence', id: 'q1-s1' });
});

// ── Phase check: written, reordered and corrected with the screen off ──

test('screen off: a full answer is written, reordered and corrected by voice commands alone', async () => {
  // Everything below is what a blind student says; nothing is clicked or read off the screen.
  let state = createEditorState('s1', PAPER);
  const said: string[] = [];
  const command = (text: string) => {
    const outcome = run(state, text);
    if ('say' in outcome) said.push(outcome.say);
    if (outcome.kind === 'changed' || outcome.kind === 'navigate') state = outcome.state;
    return outcome;
  };
  state = appendText(state, 'First, the rulers after Akbar were weak. Second, trade moved to the sea.', voice);
  command('new paragraph');
  state = appendText(state, 'Finally, the empire was too large to control.', voice);
  command('go to paragraph 1');
  command('next sentence');
  command('move this sentence down'); // "Second…" goes to the start of paragraph 2
  command('go to paragraph 2');
  command('move this sentence down'); // …and after "Finally…"
  command('replace Akbar with Aurangzeb');
  command('go to paragraph 1');
  state = appendText(state, 'This is the most important reason.', voice);
  command('go to sentence 2');
  command('delete this sentence');
  command('go to sentence 1');
  state = appendText(state, 'It weakened the centre.', voice);
  assert.deepEqual(paragraphs(state), [
    ['First, the rulers after Aurangzeb were weak.', 'It weakened the centre.'],
    ['Finally, the empire was too large to control.', 'Second, trade moved to the sea.'],
  ]);
  assert.deepEqual(run(state, 'read from here'), {
    kind: 'say',
    say: 'It weakened the centre. Finally, the empire was too large to control. Second, trade moved to the sea.',
    lang: 'en-IN',
  });
  // The student always heard where they were.
  assert.ok(said.includes('Paragraph 1, sentence 1 of 2. First, the rulers after Akbar were weak.'));
  assert.ok(said.some((s) => s.startsWith('Moved down. Paragraph 2, sentence 2 of 2.')));
  assert.ok(said.includes('Deleted: This is the most important reason.'));
});
