import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allSentences, type QuestionPaper } from '@lekhak/contracts';
import {
  appendFormula,
  appendText,
  applyEdit,
  countersFor,
  createEditorState,
  diffSentences,
  splitSentences,
  strictTranscript,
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

function edit(state: EditorState, command: string): EditorState {
  const action = parseCommand(command);
  assert.ok(action, `"${command}" should parse`);
  const outcome = applyEdit(state, action as EditorAction, PAPER, voice);
  assert.ok(outcome.kind === 'changed' || outcome.kind === 'navigate', `"${command}" gave ${outcome.kind}`);
  return outcome.state;
}

test('commands parse to the EditAction contract, in English and Hindi', () => {
  assert.deepEqual(parseCommand('Delete that.'), { type: 'action', action: 'delete', target: { kind: 'sentence', ref: 'this' } });
  assert.deepEqual(parseCommand('Replace Akbar with Aurangzeb.'), { type: 'action', action: 'replace', find: 'Akbar', replaceWith: 'Aurangzeb' });
  // Speech recognition sometimes writes the command in the past tense (seen live with answer hints).
  assert.deepEqual(parseCommand('Replaced Todar Mal with Birbal.'), { type: 'action', action: 'replace', find: 'Todar Mal', replaceWith: 'Birbal' });
  assert.deepEqual(parseCommand('spell A K B A R'), { type: 'action', action: 'spell', letters: 'AKBAR' });
  assert.deepEqual(parseCommand('Formula x squared plus two x equals zero'), { type: 'action', action: 'write_formula', spoken: 'x squared plus two x equals zero' });
  assert.deepEqual(parseCommand('How much time is left?'), { type: 'action', action: 'time_left' });
  assert.deepEqual(parseCommand('check words'), { type: 'action', action: 'check_unsure' });
  assert.deepEqual(parseCommand('आखिरी वाक्य हटाओ।'), { type: 'action', action: 'delete', target: { kind: 'sentence', ref: 'last' } });
  assert.deepEqual(parseCommand('समय कितना बचा है'), { type: 'action', action: 'time_left' });
  assert.equal(parseCommand('The Mughal empire declined'), null);
});

test('splits sentences on English and Hindi punctuation', () => {
  assert.deepEqual(splitSentences('First, they were weak. Second, it was too large.'), ['First, they were weak.', 'Second, it was too large.']);
  assert.deepEqual(splitSentences('पौधे भोजन बनाते हैं। यह प्रकाश संश्लेषण है।'), ['पौधे भोजन बनाते हैं।', 'यह प्रकाश संश्लेषण है।']);
});

test('strict mode keeps only punctuation the student speaks', () => {
  assert.equal(strictTranscript('The empire, was large. full stop'), 'The empire was large.');
  assert.equal(strictTranscript('First comma the rulers were weak full stop'), 'First, the rulers were weak.');
  assert.equal(strictTranscript('पौधे भोजन बनाते हैं पूर्ण विराम'), 'पौधे भोजन बनाते हैं।');
});

test('the demo flow: dictate, fix a word, spell, formula, move on', () => {
  let state = createEditorState('s1', PAPER);
  state = appendText(state, 'First, the rulers after Akbar were weak. Second, the empire was too large to control.', voice);
  state = edit(state, 'Replace Akbar with Aurangzeb');
  state = edit(state, 'spell M A R A T H A S');
  state = appendFormula(state, 'x^2 + 2x = 0', voice);
  assert.deepEqual(allSentences(state.doc).map((s) => `${s.kind}:${s.text}`), [
    'text:First, the rulers after Aurangzeb were weak.',
    'text:Second, the empire was too large to control.',
    'text:Marathas',
    'formula:x^2 + 2x = 0',
  ]);
  state = edit(state, 'next question');
  assert.equal(state.doc.currentQuestion, 2);
  state = appendText(state, 'Photosynthesis वह process है जिसमें पौधे sunlight से भोजन बनाते हैं।', voice);
  assert.equal(state.doc.answers[1]!.paragraphs[0]!.sentences[0]!.id, 'q2-s1');
});

test('a misheard replace finds nothing, so the controller can ask the AI', () => {
  const state = appendText(createEditorState('s1', PAPER), 'The rulers after Akbar were weak.', voice);
  const outcome = applyEdit(state, parseCommand('replace Agba with Aurangzeb') as EditorAction, PAPER, voice);
  assert.equal(outcome.kind, 'noop');
});

test('ids are never reused, even after recovery from a saved document', () => {
  let state = createEditorState('s1', PAPER);
  state = appendText(state, 'One. Two.', voice);
  state = edit(state, 'delete that');
  const recovered = countersFor(state.doc, PAPER, ['q1-s2']);
  assert.equal(recovered[1]!.s, 2);
  state = appendText({ doc: state.doc, counters: recovered }, 'Three.', voice);
  assert.equal(allSentences(state.doc).at(-1)!.id, 'q1-s3');
});

test('diff reports inserts, replacements and deletes for the integrity log', () => {
  const start = appendText(createEditorState('s1', PAPER), 'Alpha. Beta.', voice);
  const edited = edit(start, 'replace Beta with Gamma');
  const removed = appendText(edit(edited, 'delete that'), 'Delta.', voice);
  assert.deepEqual(diffSentences(start.doc, edited.doc).map((c) => c.op), ['replace']);
  assert.deepEqual(
    diffSentences(start.doc, removed.doc).map((c) => (c.op === 'delete' ? `delete ${c.sentenceId}` : `${c.op} ${c.sentence.id}`)),
    ['insert q1-s3', 'delete q1-s2'],
  );
});

test('"repeat that" repeats what Lekhak said; "repeat the question" still reads the question (A6)', async () => {
  const { repeatRequest } = await import('../src/exam/parser');
  for (const said of ['repeat that', 'Repeat.', 'say that again', 'what did you say?', 'फिर से बोलो', 'पुन्हा सांगा']) {
    assert.equal(repeatRequest(said), true, said);
    assert.equal(parseCommand(said), null, `${said} is not a paper command`);
  }
  assert.equal(repeatRequest('repeat the question'), false);
  assert.deepEqual(parseCommand('repeat the question'), { type: 'action', action: 'read_question' });
  assert.deepEqual(parseCommand('read the question'), { type: 'action', action: 'read_question' });
});
