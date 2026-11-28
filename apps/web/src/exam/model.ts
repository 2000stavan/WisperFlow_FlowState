import {
  allSentences,
  normalizeText,
  type AnswerDocument,
  type EditAction,
  type Question,
  type QuestionAnswer,
  type QuestionPaper,
  type Sentence,
} from '@lekhak/contracts';

/** Next free sentence/paragraph number per question, so ids are never reused. */
export type IdCounters = Record<number, { s: number; p: number }>;

export interface EditorState {
  doc: AnswerDocument;
  counters: IdCounters;
}

export interface SentenceMeta {
  source: Sentence['source'];
  audioId: string | null;
}

export type EditOutcome =
  | { kind: 'changed'; state: EditorState; say: string }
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

/** Adds dictated or typed text, word for word, to the end of the current answer. */
export function appendText(state: EditorState, text: string, meta: SentenceMeta): EditorState {
  const parts = splitSentences(text);
  if (parts.length === 0) return state;
  const next = structuredClone(state);
  const answer = currentAnswer(next.doc);
  const paragraph = answer.paragraphs.at(-1)!;
  const counter = next.counters[answer.number]!;
  for (const part of parts) {
    counter.s += 1;
    paragraph.sentences.push({ id: `q${answer.number}-s${counter.s}`, text: part, kind: 'text', ...meta });
  }
  return next;
}

/** Adds a confirmed formula (LaTeX) as its own sentence. */
export function appendFormula(state: EditorState, latex: string, meta: SentenceMeta): EditorState {
  const next = structuredClone(state);
  const answer = currentAnswer(next.doc);
  const counter = next.counters[answer.number]!;
  counter.s += 1;
  answer.paragraphs.at(-1)!.sentences.push({ id: `q${answer.number}-s${counter.s}`, text: latex.trim(), kind: 'formula', ...meta });
  return next;
}

export function questionIntro(q: Question): string {
  const devanagari = q.lang === 'hi-IN' || q.lang === 'mr-IN';
  return devanagari
    ? `प्रश्न ${q.number}. ${q.text} ${q.marks} अंक.`
    : `Question ${q.number}. ${q.text} ${q.marks} ${q.marks === 1 ? 'mark' : 'marks'}.`;
}

export function answerText(answer: QuestionAnswer): string {
  return answer.paragraphs.flatMap((p) => p.sentences.map((s) => s.text)).join(' ');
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
  { action: 'undo' | 'submit' | 'confirm' | 'cancel' | 'write_formula' | 'check_unsure' | 'time_left' | 'help' }
>;

export function applyEdit(state: EditorState, action: EditorAction, paper: QuestionPaper, meta: SentenceMeta): EditOutcome {
  const q = currentQuestion(state.doc, paper);
  switch (action.action) {
    case 'delete': {
      const next = structuredClone(state);
      const answer = currentAnswer(next.doc);
      if (action.target.kind === 'sentence') {
        for (let i = answer.paragraphs.length - 1; i >= 0; i--) {
          const paragraph = answer.paragraphs[i]!;
          const index =
            action.target.ref === 'last'
              ? paragraph.sentences.length - 1
              : paragraph.sentences.findIndex((s) => s.id === action.target.ref);
          if (index < 0) continue;
          const [removed] = paragraph.sentences.splice(index, 1);
          if (paragraph.sentences.length === 0 && i > 0) answer.paragraphs.splice(i, 1);
          return { kind: 'changed', state: next, say: `Deleted: ${removed!.kind === 'formula' ? 'the formula' : removed!.text}` };
        }
        return { kind: 'noop', say: 'There is no sentence to delete.' };
      }
      for (let i = answer.paragraphs.length - 1; i >= 0; i--) {
        const paragraph = answer.paragraphs[i]!;
        const matches = action.target.ref === 'last' ? paragraph.sentences.length > 0 : paragraph.id === action.target.ref;
        if (!matches) continue;
        if (i > 0) answer.paragraphs.splice(i, 1);
        else paragraph.sentences = [];
        return { kind: 'changed', state: next, say: 'Deleted the paragraph.' };
      }
      return { kind: 'noop', say: 'There is no paragraph to delete.' };
    }

    case 'replace': {
      const find = normalizeText(action.find);
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${escapeRegExp(find)}(?![\\p{L}\\p{N}\\p{M}])`, 'iu');
      const next = structuredClone(state);
      const sentences = currentAnswer(next.doc).paragraphs.flatMap((p) => p.sentences).filter((s) => s.kind !== 'formula');
      for (let i = sentences.length - 1; i >= 0; i--) {
        const sentence = sentences[i]!;
        if (!pattern.test(sentence.text)) continue;
        sentence.text = sentence.text.replace(pattern, (found) => matchCase(found, normalizeText(action.replaceWith)));
        return { kind: 'changed', state: next, say: `Replaced. ${sentence.text}` };
      }
      return { kind: 'noop', say: `I couldn't find "${find}" in this answer.` };
    }

    case 'spell': {
      const word = action.letters.charAt(0).toUpperCase() + action.letters.slice(1).toLowerCase();
      const next = appendText(state, word, meta);
      return { kind: 'changed', state: next, say: `Added ${action.letters.split('').join(' ')}: ${word}.` };
    }

    case 'new_paragraph': {
      const next = structuredClone(state);
      const answer = currentAnswer(next.doc);
      if (answer.paragraphs.at(-1)!.sentences.length === 0) return { kind: 'noop', say: 'You are already on a new paragraph.' };
      const counter = next.counters[answer.number]!;
      counter.p += 1;
      answer.paragraphs.push({ id: `q${answer.number}-p${counter.p}`, sentences: [] });
      return { kind: 'changed', state: next, say: 'New paragraph.' };
    }

    case 'read': {
      const answer = currentAnswer(state.doc);
      if (action.target.kind === 'answer') {
        return { kind: 'say', say: answerText(answer) || 'Your answer to this question is empty.', lang: q.lang };
      }
      const paragraphs = answer.paragraphs.filter((p) => p.sentences.length > 0);
      if (action.target.kind === 'paragraph') {
        return { kind: 'say', say: paragraphs.at(-1)?.sentences.map((s) => s.text).join(' ') || 'There is no paragraph yet.', lang: q.lang };
      }
      return { kind: 'say', say: paragraphs.at(-1)?.sentences.at(-1)?.text || 'There is no sentence yet.', lang: q.lang };
    }

    case 'read_question':
      return { kind: 'say', say: questionIntro(q), lang: q.lang };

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

    case 'where_am_i': {
      const answer = currentAnswer(state.doc);
      const words = answerText(answer).split(/\s+/).filter(Boolean).length;
      const sentences = answer.paragraphs.at(-1)!.sentences.length;
      return {
        kind: 'say',
        say: `Question ${q.number} of ${paper.questions.length}. Paragraph ${answer.paragraphs.length}, with ${sentences} ${sentences === 1 ? 'sentence' : 'sentences'}. ${words} words in this answer.`,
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
