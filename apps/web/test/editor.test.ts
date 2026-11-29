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

test('Marathi commands parse without the AI fallback (A3)', () => {
  const cases: [string, unknown][] = [
    ['हे वाक्य काढा', { type: 'action', action: 'delete', target: { kind: 'sentence', ref: 'this' } }],
    ['शेवटचे वाक्य पुसा', { type: 'action', action: 'delete', target: { kind: 'sentence', ref: 'last' } }],
    ['वाक्य दोन काढा', { type: 'action', action: 'delete', target: { kind: 'sentence', ref: '2' } }],
    ['अकबर ऐवजी औरंगजेब लिहा', { type: 'action', action: 'replace', find: 'अकबर', replaceWith: 'औरंगजेब' }],
    ['नवीन परिच्छेद', { type: 'action', action: 'new_paragraph' }],
    ['पूर्ववत करा', { type: 'action', action: 'undo' }],
    ['पुढचा प्रश्न', { type: 'action', action: 'next_question' }],
    ['प्रश्न तिसरा वर जा', { type: 'action', action: 'go_to_question', number: 3 }],
    ['माझे उत्तर वाचा', { type: 'action', action: 'read', target: { kind: 'answer' } }],
    ['प्रश्न पुन्हा वाचा', { type: 'action', action: 'read_question' }],
    ['किती वेळ बाकी आहे', { type: 'action', action: 'time_left' }],
    ['वाक्य पाच वर जा', { type: 'action', action: 'go_to_sentence', number: 5 }],
    ['मी कुठे आहे', { type: 'action', action: 'where_am_i' }],
    ['सबमिट करा', { type: 'action', action: 'submit' }],
    ['होय', { type: 'action', action: 'confirm' }],
    ['नाही', { type: 'action', action: 'cancel' }],
  ];
  for (const [said, expected] of cases) assert.deepEqual(parseCommand(said), expected, said);
});

test('every spoken message exists in English, Hindi and Marathi (A3)', async () => {
  const { MESSAGES, feedbackLang } = await import('../src/exam/messages');
  assert.equal(feedbackLang('mr-IN'), 'mr');
  assert.equal(feedbackLang('hi-IN'), 'hi');
  assert.equal(feedbackLang('ta-IN'), 'en');
  for (const [key, make] of Object.entries(MESSAGES)) {
    const table = (make as (...a: unknown[]) => Record<string, string>)(2, 'x');
    for (const lang of ['en', 'hi', 'mr']) assert.ok(table[lang]?.trim(), `${key} in ${lang}`);
    assert.notEqual(table.mr, table.en, `${key} is translated`);
  }
  assert.equal(MESSAGES.deleteParagraphAsk(2).mr, 'हा परिच्छेद आणि त्यातील 2 वाक्ये काढायची? बटण दाबून होय किंवा नाही म्हणा.');
});

test('"how many words" counts the answer against the word guide (C1)', async () => {
  const { wordCountText, wordGuide, questionIntro } = await import('../src/exam/model');
  for (const said of ['how many words', 'How many words have I written?', 'word count', 'कितने शब्द हुए', 'किती शब्द झाले']) {
    assert.equal(parseCommand(said)?.action, 'word_count', said);
  }
  const q = { ...PAPER.questions[0]!, words: 10 };
  assert.equal(wordGuide({ ...PAPER.questions[0]!, text: 'Explain photosynthesis in about 150 words.' }), 150);
  assert.equal(wordGuide({ ...PAPER.questions[0]!, text: 'प्रकाश संश्लेषण १०० शब्दों में समझाइए।' }), 100);
  assert.equal(wordGuide(PAPER.questions[0]!), null);
  assert.match(questionIntro(q), /About 10 words\.$/);
  let state = appendText(createEditorState('s1', PAPER), 'Akbar ruled well. The empire was rich.', voice);
  assert.equal(wordCountText(q, state.doc.answers[0]!), '7 words in this answer. Question 1 asks for about 10: about 3 to go.');
  const outcome = applyEdit(state, parseCommand('how many words') as EditorAction, { ...PAPER, questions: [q, PAPER.questions[1]!] }, voice);
  assert.ok(outcome.kind === 'say' && outcome.say.startsWith('7 words'));
  state = appendText(state, 'It fell after Aurangzeb died in seventeen hundred and seven.', voice);
  assert.match(wordCountText(q, state.doc.answers[0]!), /17 words.*7 over/);
});

test('"read all questions" reads the whole paper with its marks (C2)', () => {
  for (const said of ['read all questions', 'Read all the questions.', 'read the paper', 'सारे प्रश्न पढ़ो', 'सगळे प्रश्न वाचा']) {
    assert.equal(parseCommand(said)?.action, 'read_all_questions', said);
  }
  const outcome = applyEdit(createEditorState('s1', PAPER), parseCommand('read all questions') as EditorAction, PAPER, voice);
  assert.ok(outcome.kind === 'say');
  assert.match(outcome.say, /^2 questions, 3 marks in all\. Question 1\. Give two reasons.*प्रश्न 2\./);
});
