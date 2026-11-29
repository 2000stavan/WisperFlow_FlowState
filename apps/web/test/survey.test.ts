import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { QuestionPaper } from '@lekhak/contracts';
import { appendText, createEditorState, diffSentences, rewriteSentence, sentenceFor, skimText } from '../src/exam/model';
import { parseCommand } from '../src/exam/parser';
import { MESSAGES } from '../src/exam/messages';

const PAPER: QuestionPaper = {
  id: 'p1',
  title: 'T',
  subject: 'History',
  questions: [{ id: 'q1', number: 1, text: 'Why did the Mughal empire decline?', marks: 5, lang: 'en-IN', terms: [] }],
};
const voice = { source: 'voice' as const, audioId: 'a1' };

test('"rewrite sentence 2" parses in English, Hindi and Marathi (S3)', () => {
  const two = { type: 'action', action: 'rewrite', target: { kind: 'sentence', ref: '2' } };
  for (const said of ['rewrite sentence 2', 'Rewrite sentence two.', 'redo sentence number 2', 'वाक्य 2 फिर से लिखो', 'वाक्य दो दोबारा लिखो', 'वाक्य 2 पुन्हा लिहा']) {
    assert.deepEqual(parseCommand(said), two, said);
  }
  assert.deepEqual(parseCommand('rewrite this sentence'), { type: 'action', action: 'rewrite', target: { kind: 'sentence', ref: 'this' } });
  assert.deepEqual(parseCommand('redo the last sentence'), { type: 'action', action: 'rewrite', target: { kind: 'sentence', ref: 'last' } });
  // "delete sentence 2" is still a delete
  assert.equal(parseCommand('delete sentence 2')?.action, 'delete');
});

test('a rewrite is a delete and an insert in the same place, never an edit in place (S3)', () => {
  const state = appendText(createEditorState('s1', PAPER), 'The rulers were weak. Taxes were hi. Trade fell.', voice);
  const target = sentenceFor(state, '2')!;
  assert.equal(target.text, 'Taxes were hi.');
  const next = rewriteSentence(state, target.id, 'Taxes were high.', { source: 'voice', audioId: 'a2' })!;
  const sentences = next.doc.answers[0]!.paragraphs[0]!.sentences;
  assert.deepEqual(sentences.map((s) => s.text), ['The rulers were weak.', 'Taxes were high.', 'Trade fell.']);
  assert.notEqual(sentences[1]!.id, target.id);
  const ops = diffSentences(state.doc, next.doc).map((c) => c.op).sort();
  assert.deepEqual(ops, ['delete', 'insert']);
  assert.equal(rewriteSentence(state, target.id, '   ', voice), null);
  assert.equal(rewriteSentence(state, 'q1-s99', 'Hello.', voice), null);
});

test('"read flagged words" and "skim" parse, and skim gives numbered sentence starts (S2)', () => {
  for (const said of ['read flagged words', 'read the unsure words', 'which words might be wrong', 'संदिग्ध शब्द पढ़ो', 'संशयित शब्द वाचा']) {
    assert.equal(parseCommand(said)?.action, 'read_flagged', said);
  }
  for (const said of ['skim', 'skim my answer', 'quick overview', 'झलक दो', 'थोडक्यात सांगा']) assert.equal(parseCommand(said)?.action, 'skim', said);
  const state = appendText(createEditorState('s1', PAPER), 'The later rulers were very weak indeed. Trade fell.', voice);
  assert.equal(skimText(state.doc.answers[0]!), '1: The later rulers were… 2: Trade fell.');
  assert.equal(skimText(createEditorState('s1', PAPER).doc.answers[0]!), 'Nothing written yet.');
});

test('the new spoken messages exist in English, Hindi and Marathi (S2, S3)', () => {
  for (const key of ['rewriteAsk', 'rewritten', 'noSuchSentence', 'rewriteWaiting', 'noFlagged', 'flaggedIntro', 'flaggedWord', 'flaggedHow'] as const) {
    const table = (MESSAGES[key] as (...a: unknown[]) => Record<string, string>)(2, 3, 'x');
    for (const lang of ['en', 'hi', 'mr']) assert.ok(table[lang]?.trim(), `${key}.${lang}`);
  }
});

test('the 2025 competitive-exam preset gives 20 minutes per hour, pro rata, with a status warning (S13)', async () => {
  const { BUILT_IN_PRESETS, proRataMinutes } = await import('../src/exam/presets');
  assert.equal(proRataMinutes(180), 60);
  assert.equal(proRataMinutes(40), 14); // 13.3, pro rata: no rounding to 5 as in 2018
  const preset = BUILT_IN_PRESETS.find((p) => p.id === 'builtin:depwd-2025-competitive')!;
  const rules = { durationMinutes: 120, extraTimeMinutes: 0, strictMode: false, allowKeyboard: true, allowFormulas: true, lockScreen: true, practice: false };
  assert.equal(preset.apply(rules).extraTimeMinutes, 40);
  assert.match(preset.note, /not school or university/);
  assert.match(preset.note, /on hold/);
});

test('spoken feedback: a rating first, then the complaint (S10)', async () => {
  const { splitSpokenFeedback } = await import('../src/lib/feedback');
  assert.deepEqual(splitSpokenFeedback('Four. The fan was too loud.'), { rating: 4, comment: 'The fan was too loud.' });
  assert.deepEqual(splitSpokenFeedback('2 out of 5 the reader was slow'), { rating: 2, comment: 'the reader was slow' });
  assert.deepEqual(splitSpokenFeedback('तीन। आवाज़ धीमी थी'), { rating: 3, comment: 'आवाज़ धीमी थी' });
  assert.deepEqual(splitSpokenFeedback('The headphones hurt.'), { rating: null, comment: 'The headphones hurt.' });
});

test('the request letter fills in the student’s details and needs in all three languages (S5)', async () => {
  const { requestLetter } = await import('../src/lib/rights-letter');
  const fields = { name: 'Aarti Desai', roll: '12', exam: 'SSC Board 2027', to: 'The Principal', disability: 'blindness', needs: ['time', 'computer'] as ('time' | 'computer')[], date: '29/11/2026' };
  for (const lang of ['en', 'hi', 'mr'] as const) {
    const text = requestLetter(lang, fields).join('\n');
    assert.match(text, /Aarti Desai/);
    assert.match(text, /SSC Board 2027/);
    assert.equal(text.split('\n').filter((l) => l.startsWith('• ')).length, 2, lang);
  }
  assert.match(requestLetter('en', fields).join('\n'), /compensatory \(extra\) time/);
  assert.match(requestLetter('en', { ...fields, name: '', needs: [] }).join('\n'), /________/);
});

test('the mock exam is a valid paper and practice-mode rules; the guide explains every live-view warning (S6)', async () => {
  const { ExamRules, PaperInput } = await import('@lekhak/contracts');
  const { MOCK_PAPER, MOCK_RULES } = await import('../src/lib/mock-exam');
  assert.ok(PaperInput.safeParse(MOCK_PAPER).success);
  assert.equal(MOCK_PAPER.questions.length, 2);
  assert.ok(ExamRules.safeParse(MOCK_RULES).success && MOCK_RULES.practice && !MOCK_RULES.lockScreen);
  const { readFileSync } = await import('node:fs');
  const guide = readFileSync(new URL('../../../docs/invigilator-guide.md', import.meta.url), 'utf8');
  for (const label of ['witnessed', 'offline', 'not synced', 'exits', 'opened 2×', 'voice', 'Verified', 'Mismatch', 'Auto-submitted', 'Pause', '+5 min', 'PIN']) {
    assert.ok(guide.includes(label), label);
  }
});
