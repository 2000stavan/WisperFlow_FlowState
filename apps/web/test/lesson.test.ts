import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLessonCommand, sectionIntro, sectionList, speechChunks } from '../src/lib/lesson-commands';

const SECTIONS = [
  { heading: 'Weak rulers', text: 'After Aurangzeb died, the rulers were weak.' },
  { heading: '', text: 'In 1739 Nadir Shah invaded Delhi. It was a heavy blow.' },
];

test('lesson commands in English, Hindi and Marathi', () => {
  const kind = (said: string) => parseLessonCommand(said)?.kind;
  for (const s of ['next', 'next section', 'अगला', 'पुढचा भाग']) assert.equal(kind(s), 'next', s);
  for (const s of ['previous', 'go back', 'पिछला', 'मागचा']) assert.equal(kind(s), 'previous', s);
  for (const s of ['repeat', 'say that again', 'फिर से', 'पुन्हा']) assert.equal(kind(s), 'repeat', s);
  for (const s of ['pause', 'stop', 'रुको', 'थांबा']) assert.equal(kind(s), 'pause', s);
  for (const s of ['continue', 'play', 'पढ़ो', 'वाचा']) assert.equal(kind(s), 'play', s);
  for (const s of ['faster', 'तेज़', 'जलद']) assert.equal(kind(s), 'faster', s);
  for (const s of ['slower', 'slow down', 'धीरे', 'हळू']) assert.equal(kind(s), 'slower', s);
  for (const s of ['start again', 'from the beginning', 'शुरू से', 'सुरुवातीपासून']) assert.equal(kind(s), 'start', s);
  for (const s of ['list the sections', 'contents', 'सारे भाग', 'सगळे भाग']) assert.equal(kind(s), 'list', s);
  for (const s of ['where am I', 'मैं कहाँ हूँ', 'मी कुठे आहे']) assert.equal(kind(s), 'where', s);
  assert.equal(kind('help'), 'help');
  assert.deepEqual(parseLessonCommand('section three'), { kind: 'section', number: 3 });
  assert.deepEqual(parseLessonCommand('go to section 2.'), { kind: 'section', number: 2 });
  assert.deepEqual(parseLessonCommand('भाग 2'), { kind: 'section', number: 2 });
  // Anything else is a question about the lesson, kept as said.
  assert.deepEqual(parseLessonCommand('What does Diwan mean?'), { kind: 'ask', question: 'What does Diwan mean?' });
  assert.equal(parseLessonCommand('  '), null);
});

test('what is said before a section, and the list of sections', () => {
  assert.equal(sectionIntro(SECTIONS, 0), 'Section 1 of 2: Weak rulers.');
  assert.equal(sectionIntro(SECTIONS, 1), 'Section 2 of 2.');
  // A section without a heading is named by its first sentence.
  assert.equal(sectionList(SECTIONS), '2 sections. 1: Weak rulers. 2: In 1739 Nadir Shah invaded Delhi.');
});

test('long sections are spoken in pieces, split at sentence ends', () => {
  const text = 'One two three. Four five six. Seven eight nine.';
  assert.deepEqual(speechChunks(text, 30), ['One two three. Four five six.', 'Seven eight nine.']);
  assert.deepEqual(speechChunks('x'.repeat(25), 10), ['xxxxxxxxxx', 'xxxxxxxxxx', 'xxxxx']);
  for (const chunk of speechChunks('A sentence. '.repeat(400))) assert.ok(chunk.length <= 1200);
});

test('the teacher is warned when the text does not fit the language chosen', async () => {
  const { languageMismatch } = await import('../src/lib/lesson-commands');
  const english = 'After Aurangzeb died in 1707, the emperors who came after him were weak.';
  const hindi = '1707 में औरंगजेब की मृत्यु के बाद, उनके बाद आए सम्राट कमजोर थे।';
  assert.match(languageMismatch(english, 'hi-IN') ?? '', /looks like English/);
  assert.equal(languageMismatch(english, 'en-IN'), null);
  assert.equal(languageMismatch(hindi, 'hi-IN'), null);
  assert.match(languageMismatch(hindi, 'en-IN') ?? '', /doesn't look like English/);
  assert.equal(languageMismatch('Short', 'hi-IN'), null);
});
