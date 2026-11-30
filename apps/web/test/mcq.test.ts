import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { QuestionPaper } from '@lekhak/contracts';
import { applyEdit, appendText, chosenOption, createEditorState, diffSentences, questionIntro, unansweredText, type EditorAction } from '../src/exam/model';
import { parseCommand } from '../src/exam/parser';

const PAPER: QuestionPaper = {
  id: 'p1',
  title: 'T',
  subject: 'Science',
  questions: [
    { id: 'q1', number: 1, text: 'Which gas do plants take in?', marks: 1, lang: 'en-IN', terms: [], options: ['Oxygen', 'Carbon dioxide', 'Nitrogen'] },
    { id: 'q2', number: 2, text: 'Explain photosynthesis.', marks: 4, lang: 'en-IN', terms: [] },
    { id: 'q3', number: 3, text: 'पौधे कौन सी गैस लेते हैं?', marks: 1, lang: 'hi-IN', terms: [], options: ['ऑक्सीजन', 'कार्बन डाइऑक्साइड'] },
  ],
};
const voice = { source: 'voice' as const, audioId: 'a1' };

test('"answer B" and its variants parse in English, Hindi and Marathi (S1)', () => {
  for (const [said, letter] of [
    ['answer B', 'B'], ['Answer bee.', 'B'], ['my answer is C', 'C'], ['option two', 'B'], ['choose a', 'A'], ['change my answer to D', 'D'],
    ['change to option 3', 'C'], ['उत्तर बी', 'B'], ['विकल्प दो', 'B'], ['पर्याय सी', 'C'], ['उत्तर २', 'B'],
  ] as const) {
    assert.deepEqual(parseCommand(said), { type: 'action', action: 'choose', option: letter }, said);
  }
  for (const said of ['which questions are unanswered', 'unanswered questions', 'which questions have I not answered yet', 'कौन से प्रश्न बाकी हैं', 'कोणते प्रश्न बाकी आहेत']) {
    assert.equal(parseCommand(said)?.action, 'unanswered', said);
  }
  // Existing commands that start with the same words are unchanged.
  assert.deepEqual(parseCommand('उत्तर पढ़ो'), { type: 'action', action: 'read', target: { kind: 'answer' } });
  assert.equal(parseCommand('read my answer')?.action, 'read');
  assert.equal(parseCommand('question two')?.action, 'go_to_question');
});

test('choosing writes one choice sentence; changing it is a delete and an insert (S1)', () => {
  const start = createEditorState('s1', PAPER);
  const chose = applyEdit(start, parseCommand('answer B') as EditorAction, PAPER, voice);
  assert.ok(chose.kind === 'changed');
  assert.equal(chose.say, 'Answer B: Carbon dioxide.');
  assert.equal(chose.detail, 'choice');
  assert.equal(chosenOption(chose.state.doc.answers[0]!), 'B');
  const changed = applyEdit(chose.state, parseCommand('change to C') as EditorAction, PAPER, voice);
  assert.ok(changed.kind === 'changed' && changed.say === 'Changed from B to C: Nitrogen.');
  const sentences = changed.state.doc.answers[0]!.paragraphs.flatMap((p) => p.sentences);
  assert.deepEqual(sentences.map((s) => [s.kind, s.text]), [['choice', 'C']]);
  assert.deepEqual(diffSentences(chose.state.doc, changed.state.doc).map((c) => c.op).sort(), ['delete', 'insert']);
  // Same option again: nothing changes. Out of range, or a written question: refused.
  assert.equal(applyEdit(changed.state, parseCommand('answer C') as EditorAction, PAPER, voice).kind, 'say');
  assert.equal(applyEdit(start, parseCommand('answer D') as EditorAction, PAPER, voice).kind, 'noop');
  const onQ2 = { ...start, doc: { ...start.doc, currentQuestion: 2 } };
  assert.equal(applyEdit(onQ2, parseCommand('answer A') as EditorAction, PAPER, voice).kind, 'noop');
});

test('the question is read with its options; unanswered questions are listed (S1)', () => {
  assert.equal(
    questionIntro(PAPER.questions[0]!),
    'Question 1. Which gas do plants take in? 1 mark. Options: A, Oxygen. B, Carbon dioxide. C, Nitrogen. To answer, say answer and the letter.',
  );
  assert.match(questionIntro(PAPER.questions[2]!), /विकल्प: A, ऑक्सीजन\. B, कार्बन डाइऑक्साइड\./);
  const start = createEditorState('s1', PAPER);
  assert.equal(unansweredText(start.doc), 'Questions 1, 2 and 3 have no answer yet.');
  const one = applyEdit(start, parseCommand('answer A') as EditorAction, PAPER, voice);
  assert.ok(one.kind === 'changed');
  assert.equal(unansweredText(one.state.doc), 'Questions 2 and 3 have no answer yet.');
  const written = appendText({ ...one.state, doc: { ...one.state.doc, currentQuestion: 2 } }, 'Plants make food.', voice);
  assert.equal(unansweredText(written.doc), 'Question 3 has no answer yet.');
});
