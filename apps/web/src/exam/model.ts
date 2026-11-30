import { applyDiagram, describe, parseDiagram, serialize, type DiagramOp } from './diagram';
import { emphasise } from './emphasis';
import { speakLatex } from './latex-speech';
import {
  allSentences,
  normalizeText,
  type AnswerDocument,
  type EditAction,
  type Paragraph,
  type Question,
  type QuestionAnswer,
  type QuestionPaper,
  type Sentence,
  type SpeechSettings,
} from '@lekhak/contracts';

/** Next free sentence/paragraph number per question, so ids are never reused. */
export type IdCounters = Record<number, { s: number; p: number }>;

/**
 * Where the student is in an answer (TASKS 4.1), and so where dictation goes (4.3).
 * end: after the last sentence, following the answer as it grows (the default, and the only
 * behaviour before Phase 4). sentence: on that sentence; new words go right after it.
 * paragraph: at the start of that paragraph; new words go before its first sentence.
 */
export type Cursor = { at: 'end' } | { at: 'sentence'; id: string } | { at: 'paragraph'; id: string };
const END: Cursor = { at: 'end' };

export interface EditorState {
  doc: AnswerDocument;
  counters: IdCounters;
  /** One cursor per question number. Missing means `end`, so saved states from before Phase 4 still load. */
  cursors?: Record<number, Cursor>;
}

export interface SentenceMeta {
  source: Sentence['source'];
  audioId: string | null;
}

export type Verbosity = SpeechSettings['verbosity'];

export interface EditOptions {
  /** How much is said after a command: brief says only where you are. */
  verbosity?: Verbosity;
}

export type EditOutcome =
  | { kind: 'changed'; state: EditorState; say: string; detail?: string; movedId?: string }
  | { kind: 'navigate'; state: EditorState; say: string; lang: Question['lang'] }
  | { kind: 'say'; say: string; lang: Question['lang'] }
  | { kind: 'noop'; say: string };

export function createEditorState(sessionId: string, paper: QuestionPaper): EditorState {
  const counters: IdCounters = {};
  const answers: QuestionAnswer[] = paper.questions.map((q) => {
    counters[q.number] = { s: 0, p: 1 };
    return { questionId: q.id, number: q.number, paragraphs: [{ id: `q${q.number}-p1`, sentences: [] }] };
  });
  return { doc: { sessionId, paperId: paper.id, answers, currentQuestion: 1, submitted: false }, counters };
}

/** Rebuilds id counters from a saved document, so recovery never reuses an id. */
export function countersFor(doc: AnswerDocument, paper: QuestionPaper, witnessedIds: string[] = []): IdCounters {
  const counters: IdCounters = {};
  for (const q of paper.questions) counters[q.number] = { s: 0, p: 1 };
  const bump = (id: string) => {
    const m = /^q(\d+)-([sp])(\d+)$/.exec(id);
    const c = m && counters[Number(m[1])];
    if (c && m) c[m[2] as 's' | 'p'] = Math.max(c[m[2] as 's' | 'p'], Number(m[3]));
  };
  for (const answer of doc.answers) for (const p of answer.paragraphs) {
    bump(p.id);
    for (const s of p.sentences) bump(s.id);
  }
  witnessedIds.forEach(bump);
  return counters;
}

export function currentAnswer(doc: AnswerDocument): QuestionAnswer {
  const answer = doc.answers.find((a) => a.number === doc.currentQuestion);
  if (!answer) throw new Error(`No answer for question ${doc.currentQuestion}`);
  return answer;
}

export function currentQuestion(doc: AnswerDocument, paper: QuestionPaper): Question {
  const q = paper.questions.find((x) => x.number === doc.currentQuestion);
  if (!q) throw new Error(`No question ${doc.currentQuestion}`);
  return q;
}

// ── The cursor ─────────────────────────────────────────────

export function cursorOf(state: EditorState): Cursor {
  return state.cursors?.[state.doc.currentQuestion] ?? END;
}

function setCursor(state: EditorState, cursor: Cursor): void {
  state.cursors = { ...(state.cursors ?? {}), [state.doc.currentQuestion]: cursor };
}

/** A concrete place: paragraph index, and the sentence index the cursor is on (-1: before the first). */
interface Spot {
  p: number;
  s: number;
}

function spotOf(answer: QuestionAnswer, cursor: Cursor): Spot {
  if (cursor.at === 'sentence') {
    for (const [p, paragraph] of answer.paragraphs.entries()) {
      const s = paragraph.sentences.findIndex((x) => x.id === cursor.id);
      if (s >= 0) return { p, s };
    }
  } else if (cursor.at === 'paragraph') {
    const p = answer.paragraphs.findIndex((x) => x.id === cursor.id);
    if (p >= 0) return { p, s: -1 };
  }
  const p = answer.paragraphs.length - 1;
  return { p, s: answer.paragraphs[p]!.sentences.length - 1 };
}

/** Every sentence of the answer in reading order, with where it is. */
function flat(answer: QuestionAnswer): Array<{ sentence: Sentence; p: number; s: number }> {
  return answer.paragraphs.flatMap((paragraph, p) => paragraph.sentences.map((sentence, s) => ({ sentence, p, s })));
}

/** The sentence the cursor is on, if any ("this"). */
function focusOf(answer: QuestionAnswer, cursor: Cursor): Sentence | null {
  const { p, s } = spotOf(answer, cursor);
  return s >= 0 ? answer.paragraphs[p]!.sentences[s]! : null;
}

/** A 1-based position written as digits ("3"), as cursor commands send it. */
function position(ref: string): number | null {
  return /^\d+$/.test(ref) ? Number(ref) : null;
}

/** Removes empty paragraphs, except the first, the one the cursor is in, and a trailing one the cursor is at. */
function tidy(state: EditorState): void {
  const answer = currentAnswer(state.doc);
  const cursor = cursorOf(state);
  const keep = (paragraph: Paragraph, index: number) =>
    paragraph.sentences.length > 0 ||
    index === 0 ||
    (cursor.at === 'paragraph' && cursor.id === paragraph.id) ||
    (cursor.at === 'end' && index === answer.paragraphs.length - 1);
  answer.paragraphs = answer.paragraphs.filter(keep);
}

/** Spoken landmark (TASKS 4.4), e.g. "Paragraph 2, sentence 3 of 4." */
export function landmark(state: EditorState): string {
  const answer = currentAnswer(state.doc);
  const cursor = cursorOf(state);
  if (!answer.paragraphs.some((p) => p.sentences.length > 0)) return 'The answer is empty.';
  const { p, s } = spotOf(answer, cursor);
  const paragraph = answer.paragraphs[p]!;
  const count = paragraph.sentences.length;
  if (s < 0) {
    if (count === 0) return `Paragraph ${p + 1}, empty.`;
    return p === 0 ? 'Start of the answer.' : `Start of paragraph ${p + 1}.`;
  }
  const where = `Paragraph ${p + 1}, sentence ${s + 1} of ${count}.`;
  return cursor.at === 'end' ? `End of the answer. ${where}` : where;
}

/** How a sentence is read back: formulas announced, numbers and negatives emphasised (TASKS 5.6). */
function spoken(sentence: Sentence): string {
  if (sentence.kind === 'formula') {
    // Read from the LaTeX itself (audit C5), so the student hears what is written, not a summary.
    const said = speakLatex(sentence.text);
    return said ? `Formula: ${said}.` : 'A formula.';
  }
  if (sentence.kind === 'choice') return `Your answer: option ${sentence.text}.`;
  if (sentence.kind === 'diagram') {
    const d = parseDiagram(sentence.text);
    return d ? describe(d) : 'A diagram.';
  }
  return emphasise(sentence.text);
}

/** The landmark, plus the sentence the cursor is on unless the student asked for brief speech. */
function arrived(state: EditorState, verbosity: Verbosity): string {
  const focus = focusOf(currentAnswer(state.doc), cursorOf(state));
  return verbosity === 'brief' || !focus ? landmark(state) : `${landmark(state)} ${spoken(focus)}`;
}

/** Splits on sentence-ending punctuation, including the Devanagari danda (।). */
export function splitSentences(text: string): string[] {
  const clean = normalizeText(text);
  if (!clean) return [];
  return clean
    .split(/(?<=[.?!।])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

const SPOKEN_PUNCTUATION: Array<[RegExp, string]> = [
  [/\s*\b(?:full stop|period)\b\s*/giu, '. '],
  [/\s*\bcomma\b\s*/giu, ', '],
  [/\s*\bquestion mark\b\s*/giu, '? '],
  [/\s*\bexclamation (?:mark|point)\b\s*/giu, '! '],
  [/\s*\b(?:colon)\b\s*/giu, ': '],
  [/\s*\b(?:semicolon|semi colon)\b\s*/giu, '; '],
  [/\s*(?:पूर्ण विराम|पूर्णविराम)\s*/gu, '। '],
  [/\s*(?:अल्पविराम|अल्प विराम)\s*/gu, ', '],
  [/\s*प्रश्नवाचक चिह्न\s*/gu, '? '],
];

/**
 * Strict mode (language papers): the recogniser's own punctuation is removed and only
 * punctuation the student speaks ("comma", "full stop", "पूर्ण विराम") is written.
 */
export function strictTranscript(text: string): string {
  let out = text.replace(/[.,!?;:।]/gu, ' ');
  for (const [pattern, symbol] of SPOKEN_PUNCTUATION) out = out.replace(pattern, symbol);
  return normalizeText(out.replace(/\s+([.,!?;:।])/gu, '$1'));
}

/** Puts new sentences at the cursor (TASKS 4.3). At the end the cursor keeps following the answer. */
function insertAtCursor(state: EditorState, make: (id: string) => Sentence[]): EditorState {
  const next = structuredClone(state);
  const answer = currentAnswer(next.doc);
  const cursor = cursorOf(next);
  const { p, s } = spotOf(answer, cursor);
  const counter = next.counters[answer.number]!;
  const sentences = make('').map((sentence) => {
    counter.s += 1;
    return { ...sentence, id: `q${answer.number}-s${counter.s}` };
  });
  answer.paragraphs[p]!.sentences.splice(s + 1, 0, ...sentences);
  if (cursor.at !== 'end' && sentences.length > 0) setCursor(next, { at: 'sentence', id: sentences.at(-1)!.id });
  return next;
}

/** Adds dictated or typed text, word for word, at the cursor (the end of the answer unless the student moved). */
export function appendText(state: EditorState, text: string, meta: SentenceMeta): EditorState {
  const parts = splitSentences(text);
  if (parts.length === 0) return state;
  return insertAtCursor(state, () => parts.map((part) => ({ id: '', text: part, kind: 'text' as const, ...meta })));
}

/** The sentence a ref names in the current question: 'this', 'last', or a position in the current paragraph (S3). */
export function sentenceFor(state: EditorState, ref: string): Sentence | null {
  return findSentence(currentAnswer(state.doc), cursorOf(state), ref);
}

/**
 * Survey S3: dictated text takes the place of one sentence. The old sentence is removed and the new ones get new
 * ids, so the integrity log records a delete and an insert backed by the new transcript, never an edit in place.
 * null: the sentence isn't there any more, or nothing was heard.
 */
export function rewriteSentence(state: EditorState, sentenceId: string, text: string, meta: SentenceMeta): EditorState | null {
  const parts = splitSentences(text);
  if (parts.length === 0) return null;
  const next = structuredClone(state);
  const answer = currentAnswer(next.doc);
  const counter = next.counters[answer.number]!;
  for (const paragraph of answer.paragraphs) {
    const at = paragraph.sentences.findIndex((s) => s.id === sentenceId);
    if (at < 0) continue;
    const fresh = parts.map((part) => {
      counter.s += 1;
      return { id: `q${answer.number}-s${counter.s}`, text: part, kind: 'text' as const, ...meta };
    });
    paragraph.sentences.splice(at, 1, ...fresh);
    const cursor = cursorOf(next);
    if (cursor.at === 'sentence' && cursor.id === sentenceId) setCursor(next, { at: 'sentence', id: fresh.at(-1)!.id });
    return next;
  }
  return null;
}

/** Survey S2: the first few words of each sentence, with its number in the paragraph. */
export function skimText(answer: QuestionAnswer, words = 4): string {
  const parts: string[] = [];
  answer.paragraphs.forEach((paragraph, p) => {
    if (!paragraph.sentences.length) return;
    if (answer.paragraphs.length > 1) parts.push(`Paragraph ${p + 1}.`);
    paragraph.sentences.forEach((s, i) => {
      const start = s.kind === 'formula' ? 'a formula' : s.kind === 'diagram' ? 'a diagram' : s.kind === 'choice' ? `answer ${s.text}` : s.text.split(/\s+/).slice(0, words).join(' ').replace(/[.,!?;:।]+$/u, '');
      const more = s.kind === 'text' && s.text.split(/\s+/).length > words ? '…' : '';
      parts.push(`${i + 1}: ${start}${more || '.'}`);
    });
  });
  return parts.length ? parts.join(' ') : 'Nothing written yet.';
}

/** Adds a confirmed formula (LaTeX) as its own sentence, at the cursor. */
export function appendFormula(state: EditorState, latex: string, meta: SentenceMeta): EditorState {
  return insertAtCursor(state, () => [{ id: '', text: latex.trim(), kind: 'formula' as const, ...meta }]);
}

/** True when the cursor isn't simply following the end of the answer. */
export function insertsInMiddle(state: EditorState): boolean {
  return cursorOf(state).at !== 'end';
}

export function questionIntro(q: Question): string {
  const devanagari = q.lang === 'hi-IN' || q.lang === 'mr-IN';
  const words = q.words ? (devanagari ? ` लगभग ${q.words} शब्द.` : ` About ${q.words} words.`) : '';
  // Multiple choice (survey S1): each option with its letter, then how to answer.
  const options = q.options?.length
    ? devanagari
      ? ` विकल्प: ${q.options.map((o, i) => `${optionLabel(i)}, ${o}.`).join(' ')} उत्तर देने के लिए कहिए: उत्तर और अक्षर.`
      : ` Options: ${q.options.map((o, i) => `${optionLabel(i)}, ${o}.`).join(' ')} To answer, say answer and the letter.`
    : '';
  return devanagari
    ? `प्रश्न ${q.number}. ${q.text} ${q.marks} अंक.${words}${options}`
    : `Question ${q.number}. ${q.text} ${q.marks} ${q.marks === 1 ? 'mark' : 'marks'}.${words}${options}`;
}

/** 0 → "A" (survey S1). */
export function optionLabel(index: number): string {
  return String.fromCharCode(65 + index);
}

/**
 * Survey S1: the chosen option is a "choice" sentence holding its letter, first in the answer. Changing it removes
 * the old one and adds a new one (a delete and an insert in the log, as every change is).
 */
export function chooseOption(state: EditorState, letter: string, meta: SentenceMeta): EditorState {
  const next = structuredClone(state);
  const answer = currentAnswer(next.doc);
  const counter = next.counters[answer.number]!;
  for (const paragraph of answer.paragraphs) paragraph.sentences = paragraph.sentences.filter((s) => s.kind !== 'choice');
  counter.s += 1;
  answer.paragraphs[0]!.sentences.unshift({ id: `q${answer.number}-s${counter.s}`, text: letter, kind: 'choice', ...meta });
  return next;
}

/** The letter chosen for a question, if any. */
export function chosenOption(answer: QuestionAnswer): string | null {
  return answer.paragraphs.flatMap((p) => p.sentences).find((s) => s.kind === 'choice')?.text ?? null;
}

/** "Questions 2 and 4 have no answer yet." (survey S1) */
export function unansweredText(doc: AnswerDocument): string {
  const empty = doc.answers.filter((a) => !a.paragraphs.some((p) => p.sentences.length)).map((a) => a.number);
  if (!empty.length) return 'Every question has an answer.';
  if (empty.length === 1) return `Question ${empty[0]} has no answer yet.`;
  return `Questions ${empty.slice(0, -1).join(', ')} and ${empty.at(-1)} have no answer yet.`;
}

/** Words written in an answer (text sentences; formulas and diagrams aren't counted). */
export function wordsIn(answer: QuestionAnswer): number {
  return answer.paragraphs
    .flatMap((p) => p.sentences)
    .filter((s) => s.kind === 'text')
    .reduce((n, s) => n + s.text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length, 0);
}

/**
 * About how many words a question asks for (audit C1): the teacher's word guide, or a limit stated in the
 * question ("in about 150 words", "not more than 200 words", "१५० शब्दों में", "150 शब्दांत"). null: none.
 */
export function wordGuide(q: Question): number | null {
  if (q.words) return q.words;
  const text = q.text.replace(/[०-९]/gu, (d) => String(d.charCodeAt(0) - 0x966));
  const m = text.match(/(\d{2,4})\s*(?:(?:-|–|to)\s*\d{2,4}\s*)?(?:words?\b|शब्द)/iu);
  return m ? Number(m[1]) : null;
}

/** "92 words in this answer. Question 3 asks for about 150: about 58 to go." */
export function wordCountText(q: Question, answer: QuestionAnswer): string {
  const n = wordsIn(answer);
  const guide = wordGuide(q);
  if (q.lang === 'mr-IN') {
    const have = `या उत्तरात ${n} शब्द आहेत.`;
    return guide ? `${have} प्रश्न ${q.number} साठी सुमारे ${guide} शब्द अपेक्षित आहेत${n < guide ? `: अजून सुमारे ${guide - n}.` : '.'}` : have;
  }
  if (q.lang === 'hi-IN') {
    const have = `इस उत्तर में ${n} शब्द हैं।`;
    return guide ? `${have} प्रश्न ${q.number} में लगभग ${guide} शब्द चाहिए${n < guide ? `: लगभग ${guide - n} और।` : '।'}` : have;
  }
  const have = `${n} ${n === 1 ? 'word' : 'words'} in this answer.`;
  if (!guide) return have;
  if (n < guide) return `${have} Question ${q.number} asks for about ${guide}: about ${guide - n} to go.`;
  if (n > guide * 1.25) return `${have} Question ${q.number} asks for about ${guide}, so this is ${n - guide} over.`;
  return `${have} Question ${q.number} asks for about ${guide}, so that's about right.`;
}

/** Every question with its marks (audit C2): what a sighted student gets by glancing over the paper. */
export function allQuestionsText(paper: QuestionPaper): string {
  const total = paper.questions.reduce((n, q) => n + q.marks, 0);
  const head = `${paper.questions.length} ${paper.questions.length === 1 ? 'question' : 'questions'}, ${total} marks in all.`;
  return [head, ...paper.questions.map(questionIntro), 'Say question and a number to go to one.'].join(' ');
}

export function answerText(answer: QuestionAnswer): string {
  return answer.paragraphs.flatMap((p) => p.sentences.map((s) => s.text)).join(' ');
}

/** Whether `word` appears in `text` as a whole word, in any script ("art" is not in "start"). */
export function containsWord(text: string, word: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${escapeRegExp(word)}(?![\\p{L}\\p{N}\\p{M}])`, 'iu').test(text);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchCase(found: string, replacement: string): string {
  const first = found.charAt(0);
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

export type EditorAction = Exclude<
  EditAction,
  { action: 'undo' | 'submit' | 'confirm' | 'cancel' | 'write_formula' | 'check_unsure' | 'time_left' | 'help' | 'set_voice' | 'rewrite' | 'read_flagged' | 'explore_formula' }
>;

/** The sentence a delete or read refers to: 'this', 'last', a position in the current paragraph, or an id. */
function findSentence(answer: QuestionAnswer, cursor: Cursor, ref: string): Sentence | null {
  if (ref === 'this') return focusOf(answer, cursor);
  if (ref === 'last') return answer.paragraphs.flatMap((p) => p.sentences).at(-1) ?? null;
  const n = position(ref);
  if (n !== null) return answer.paragraphs[spotOf(answer, cursor).p]!.sentences[n - 1] ?? null;
  return answer.paragraphs.flatMap((p) => p.sentences).find((s) => s.id === ref) ?? null;
}

/** The paragraph index a delete or read refers to, or -1. */
function findParagraph(answer: QuestionAnswer, cursor: Cursor, ref: string): number {
  if (ref === 'this') return spotOf(answer, cursor).p;
  if (ref === 'last') return answer.paragraphs.findLastIndex((p) => p.sentences.length > 0);
  const n = position(ref);
  if (n !== null) return n <= answer.paragraphs.length ? n - 1 : -1;
  return answer.paragraphs.findIndex((p) => p.id === ref);
}

function diagramOp(action: Extract<EditorAction, { action: 'diagram' }>): DiagramOp | null {
  switch (action.op) {
    case 'new':
    case 'read':
      return { op: action.op };
    case 'add_box':
    case 'remove_box':
      return action.label ? { op: action.op, label: action.label } : null;
    case 'arrow':
      return action.to ? { op: 'arrow', from: action.from ?? null, to: action.to, via: action.via ?? null } : null;
  }
}

export function applyEdit(
  state: EditorState,
  action: EditorAction,
  paper: QuestionPaper,
  meta: SentenceMeta,
  options: EditOptions = {},
): EditOutcome {
  const q = currentQuestion(state.doc, paper);
  const verbosity = options.verbosity ?? 'normal';
  const cursor = cursorOf(state);
  switch (action.action) {
    case 'delete': {
      const next = structuredClone(state);
      const answer = currentAnswer(next.doc);
      if (action.target.kind === 'sentence') {
        const target = findSentence(answer, cursor, action.target.ref);
        if (!target) {
          const n = position(action.target.ref);
          return { kind: 'noop', say: n ? `There is no sentence ${n} in this paragraph.` : 'There is no sentence to delete.' };
        }
        const order = flat(answer);
        const index = order.findIndex((x) => x.sentence.id === target.id);
        const { p, s } = order[index]!;
        answer.paragraphs[p]!.sentences.splice(s, 1);
        // The cursor was on the deleted sentence: it moves back to the sentence before.
        if (cursor.at === 'sentence' && cursor.id === target.id) {
          const before = order[index - 1];
          setCursor(next, before ? { at: 'sentence', id: before.sentence.id } : { at: 'paragraph', id: answer.paragraphs[0]!.id });
        }
        tidy(next);
        return {
          kind: 'changed',
          state: next,
          say: verbosity === 'brief' ? 'Deleted.' : `Deleted: ${target.kind === 'formula' ? 'the formula' : target.kind === 'diagram' ? 'the diagram' : target.text}`,
        };
      }
      const p = findParagraph(answer, cursor, action.target.ref);
      if (p < 0 || answer.paragraphs[p]!.sentences.length === 0) {
        const n = position(action.target.ref);
        return { kind: 'noop', say: n ? `There is no paragraph ${n}.` : 'There is no paragraph to delete.' };
      }
      const removed = answer.paragraphs[p]!;
      if (answer.paragraphs.length > 1) answer.paragraphs.splice(p, 1);
      else removed.sentences = [];
      const inRemoved = (c: Cursor) =>
        (c.at === 'paragraph' && c.id === removed.id) || (c.at === 'sentence' && removed.sentences.some((s) => s.id === c.id));
      if (inRemoved(cursor)) setCursor(next, END);
      tidy(next);
      return { kind: 'changed', state: next, say: 'Deleted the paragraph.' };
    }

    case 'replace': {
      const find = normalizeText(action.find);
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${escapeRegExp(find)}(?![\\p{L}\\p{N}\\p{M}])`, 'iu');
      const next = structuredClone(state);
      const answer = currentAnswer(next.doc);
      const sentences = answer.paragraphs.flatMap((p) => p.sentences).filter((s) => s.kind === 'text');
      // The sentence at the cursor first, then from the end of the answer backwards.
      const focus = focusOf(answer, cursorOf(next));
      const order = [...(focus && focus.kind === 'text' ? [focus] : []), ...sentences.reverse().filter((s) => s !== focus)];
      for (const sentence of order) {
        if (!pattern.test(sentence.text)) continue;
        sentence.text = sentence.text.replace(pattern, (found) => matchCase(found, normalizeText(action.replaceWith)));
        return { kind: 'changed', state: next, say: verbosity === 'brief' ? 'Replaced.' : `Replaced. ${sentence.text}` };
      }
      return { kind: 'noop', say: `I couldn't find "${find}" in this answer.` };
    }

    case 'spell': {
      const word = action.letters.charAt(0).toUpperCase() + action.letters.slice(1).toLowerCase();
      const next = appendText(state, word, meta);
      return { kind: 'changed', state: next, say: `Added ${action.letters.split('').join(' ')}: ${word}.` };
    }

    case 'diagram': {
      // Diagrams (TASKS 9.2): the diagram at the cursor is changed; otherwise a new one goes in at the cursor.
      const answer = currentAnswer(state.doc);
      const here = focusOf(answer, cursor);
      const onDiagram = here?.kind === 'diagram' ? parseDiagram(here.text) : null;
      const op = diagramOp(action);
      if (!op) return { kind: 'noop', say: 'Please say the diagram command again.' };
      const result = applyDiagram(op.op === 'new' ? null : onDiagram, op);
      if (!result.ok) return { kind: 'noop', say: result.say };
      if (op.op === 'read') return { kind: 'say', say: result.say, lang: q.lang };
      const text = serialize(result.diagram);
      if (onDiagram && here && op.op !== 'new') {
        const next = structuredClone(state);
        const target = currentAnswer(next.doc).paragraphs.flatMap((p) => p.sentences).find((s) => s.id === here.id)!;
        target.text = text;
        return { kind: 'changed', state: next, say: result.say };
      }
      const next = insertAtCursor(state, () => [{ id: '', text, kind: 'diagram' as const, ...meta }]);
      return { kind: 'changed', state: next, say: result.say };
    }

    case 'new_paragraph': {
      const next = structuredClone(state);
      const answer = currentAnswer(next.doc);
      const counter = next.counters[answer.number]!;
      const fresh = (): Paragraph => {
        counter.p += 1;
        return { id: `q${answer.number}-p${counter.p}`, sentences: [] };
      };
      const { p, s } = spotOf(answer, cursor);
      const paragraph = answer.paragraphs[p]!;
      const atEnd = cursor.at === 'end' || (p === answer.paragraphs.length - 1 && s === paragraph.sentences.length - 1);
      if (atEnd) {
        if (paragraph.sentences.length === 0) return { kind: 'noop', say: 'You are already on a new paragraph.' };
        answer.paragraphs.push(fresh());
        setCursor(next, END);
        return { kind: 'changed', state: next, say: 'New paragraph.' };
      }
      if (s < 0 && paragraph.sentences.length === 0) return { kind: 'noop', say: 'You are already on a new paragraph.' };
      const created = fresh();
      if (s < 0) {
        // At the start of a paragraph: an empty paragraph goes before it.
        answer.paragraphs.splice(p, 0, created);
      } else {
        // In the middle: the sentences after the cursor move into the new paragraph, and what
        // the student says next starts it.
        created.sentences = paragraph.sentences.splice(s + 1);
        answer.paragraphs.splice(p + 1, 0, created);
      }
      setCursor(next, { at: 'paragraph', id: created.id });
      const number = answer.paragraphs.findIndex((x) => x.id === created.id) + 1;
      return { kind: 'changed', state: next, say: `New paragraph. What you say now starts paragraph ${number}.`, detail: 'new_paragraph' };
    }

    case 'read': {
      const answer = currentAnswer(state.doc);
      if (action.target.kind === 'answer') {
        return { kind: 'say', say: answer.paragraphs.flatMap((p) => p.sentences.map((s) => spoken(s))).join(' ') || 'Your answer to this question is empty.', lang: q.lang };
      }
      if (action.target.kind === 'paragraph') {
        const p = findParagraph(answer, cursor, action.target.ref);
        const text = p >= 0 ? answer.paragraphs[p]!.sentences.map((s) => spoken(s)).join(' ') : '';
        const n = position(action.target.ref);
        return { kind: 'say', say: text || (n ? `There is no paragraph ${n}.` : 'There is no paragraph yet.'), lang: q.lang };
      }
      const sentence = findSentence(answer, cursor, action.target.ref);
      const n = position(action.target.ref);
      return {
        kind: 'say',
        say: sentence ? spoken(sentence) : n ? `There is no sentence ${n} in this paragraph.` : 'There is no sentence here yet.',
        lang: q.lang,
      };
    }

    case 'read_from_here': {
      const answer = currentAnswer(state.doc);
      const { p, s } = spotOf(answer, cursor);
      const rest = flat(answer).filter((x) => x.p > p || (x.p === p && x.s >= Math.max(s, 0)));
      return { kind: 'say', say: rest.map((x) => spoken(x.sentence)).join(' ') || 'There is nothing after here.', lang: q.lang };
    }

    case 'read_question':
      return { kind: 'say', say: questionIntro(q), lang: q.lang };

    case 'choose': {
      if (!q.options?.length) return { kind: 'noop', say: 'This question has no options to choose from. Dictate your answer instead.' };
      const index = action.option.charCodeAt(0) - 65;
      if (index >= q.options.length) return { kind: 'noop', say: `There is no option ${action.option}. The options are A to ${optionLabel(q.options.length - 1)}.` };
      const before = chosenOption(currentAnswer(state.doc));
      if (before === action.option) return { kind: 'say', say: `Your answer is already ${action.option}: ${q.options[index]}.`, lang: q.lang };
      return {
        kind: 'changed',
        state: chooseOption(state, action.option, meta),
        say: `${before ? `Changed from ${before} to` : 'Answer'} ${action.option}: ${q.options[index]}.`,
        detail: 'choice',
      };
    }

    case 'unanswered':
      return { kind: 'say', say: unansweredText(state.doc), lang: 'en-IN' };

    case 'skim':
      return { kind: 'say', say: skimText(currentAnswer(state.doc)), lang: q.lang };

    case 'word_count':
      return { kind: 'say', say: wordCountText(q, currentAnswer(state.doc)), lang: q.lang };

    case 'read_all_questions':
      return { kind: 'say', say: allQuestionsText(paper), lang: q.lang };

    case 'go_to_question':
    case 'next_question':
    case 'previous_question': {
      const target =
        action.action === 'go_to_question' ? action.number : state.doc.currentQuestion + (action.action === 'next_question' ? 1 : -1);
      const question = paper.questions.find((x) => x.number === target);
      if (!question) return { kind: 'noop', say: `There is no question ${target}. This paper has ${paper.questions.length} questions.` };
      const next = structuredClone(state);
      next.doc.currentQuestion = target;
      return { kind: 'navigate', state: next, say: questionIntro(question), lang: question.lang };
    }

    case 'go_to_sentence':
    case 'go_to_paragraph':
    case 'go_to': {
      const answer = currentAnswer(state.doc);
      if (!answer.paragraphs.some((p) => p.sentences.length > 0)) return { kind: 'noop', say: 'The answer is empty. Start speaking to write.' };
      let target: Cursor | string;
      if (action.action === 'go_to_sentence') {
        const p = action.paragraph ? action.paragraph - 1 : spotOf(answer, cursor).p;
        const paragraph = answer.paragraphs[p];
        if (!paragraph) target = `There is no paragraph ${action.paragraph}. This answer has ${answer.paragraphs.length}.`;
        else {
          const sentence = paragraph.sentences[action.number - 1];
          target = sentence
            ? { at: 'sentence', id: sentence.id }
            : `Paragraph ${p + 1} has ${paragraph.sentences.length} ${paragraph.sentences.length === 1 ? 'sentence' : 'sentences'}.`;
        }
      } else if (action.action === 'go_to_paragraph') {
        const paragraph = answer.paragraphs[action.number - 1];
        target = !paragraph
          ? `There is no paragraph ${action.number}. This answer has ${answer.paragraphs.length}.`
          : paragraph.sentences[0]
            ? { at: 'sentence', id: paragraph.sentences[0].id }
            : { at: 'paragraph', id: paragraph.id };
      } else {
        const order = flat(answer);
        const { p, s } = spotOf(answer, cursor);
        // Index in reading order of the sentence the cursor is on; for "start of paragraph", half a
        // step before the next sentence (or after the last one, for an empty paragraph at the end).
        const following = order.findIndex((x) => x.p >= p);
        const here = s >= 0 ? order.findIndex((x) => x.p === p && x.s === s) : (following < 0 ? order.length : following) - 0.5;
        const start: Cursor = { at: 'paragraph', id: answer.paragraphs[0]!.id };
        if (action.place === 'start') target = start;
        else if (action.place === 'end') target = END;
        else if (action.place === 'next') {
          const after = order[Math.floor(here) + 1];
          target = after ? { at: 'sentence', id: after.sentence.id } : END;
        } else {
          const before = order[Math.ceil(here) - 1];
          target = before ? { at: 'sentence', id: before.sentence.id } : start;
        }
      }
      if (typeof target === 'string') return { kind: 'noop', say: target };
      const next = structuredClone(state);
      setCursor(next, target);
      return { kind: 'navigate', state: next, say: arrived(next, verbosity), lang: q.lang };
    }

    case 'insert_after_this': {
      const answer = currentAnswer(state.doc);
      const focus = focusOf(answer, cursor);
      const { p } = spotOf(answer, cursor);
      const say =
        cursor.at === 'end'
          ? 'You are at the end. What you say is added at the end.'
          : !focus
            ? `What you say now goes at the start of paragraph ${p + 1}.`
            : verbosity === 'brief'
              ? `What you say now goes after ${landmark(state).replace(/\.$/, '').toLowerCase()}.`
              : `What you say now goes after: ${spoken(focus)}`;
      return { kind: 'say', say, lang: q.lang };
    }

    case 'move_sentence': {
      const next = structuredClone(state);
      const answer = currentAnswer(next.doc);
      const { p, s } = spotOf(answer, cursor);
      const paragraph = answer.paragraphs[p]!;
      const sentence = paragraph.sentences[s];
      if (!sentence) return { kind: 'noop', say: 'Go to a sentence first, then move it.' };
      if (action.direction === 'up') {
        if (s > 0) [paragraph.sentences[s - 1], paragraph.sentences[s]] = [sentence, paragraph.sentences[s - 1]!];
        else if (p > 0) {
          paragraph.sentences.splice(s, 1);
          answer.paragraphs[p - 1]!.sentences.push(sentence);
        } else return { kind: 'noop', say: 'This is already the first sentence.' };
      } else {
        if (s < paragraph.sentences.length - 1) [paragraph.sentences[s + 1], paragraph.sentences[s]] = [sentence, paragraph.sentences[s + 1]!];
        else if (p < answer.paragraphs.length - 1 && answer.paragraphs[p + 1]!.sentences.length > 0) {
          paragraph.sentences.splice(s, 1);
          answer.paragraphs[p + 1]!.sentences.unshift(sentence);
        } else return { kind: 'noop', say: 'This is already the last sentence.' };
      }
      setCursor(next, { at: 'sentence', id: sentence.id });
      tidy(next);
      return { kind: 'changed', state: next, say: `Moved ${action.direction}. ${landmark(next)}`, detail: `move_${action.direction}`, movedId: sentence.id };
    }

    case 'where_am_i': {
      const answer = currentAnswer(state.doc);
      const words = answerText(answer).split(/\s+/).filter(Boolean).length;
      return {
        kind: 'say',
        say: `Question ${q.number} of ${paper.questions.length}. ${landmark(state)} ${words} words in this answer.`,
        lang: 'en-IN',
      };
    }
  }
}

export type SentenceChange = { op: 'insert' | 'replace'; sentence: Sentence } | { op: 'delete'; sentenceId: string };

/** What changed between two versions of the answer, in document order. Drives the integrity log. */
export function diffSentences(before: AnswerDocument, after: AnswerDocument): SentenceChange[] {
  const old = new Map(allSentences(before).map((s) => [s.id, s]));
  const now = new Map(allSentences(after).map((s) => [s.id, s]));
  const changes: SentenceChange[] = [];
  for (const [id, sentence] of now) {
    const previous = old.get(id);
    if (!previous) changes.push({ op: 'insert', sentence });
    else if (normalizeText(previous.text) !== normalizeText(sentence.text)) changes.push({ op: 'replace', sentence });
  }
  for (const id of old.keys()) if (!now.has(id)) changes.push({ op: 'delete', sentenceId: id });
  return changes;
}
