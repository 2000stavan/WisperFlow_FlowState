import { z } from 'zod';
import {
  EditAction,
  Language,
  LANGUAGE_NAMES,
  normalizeText,
  type CommandRequest,
  type FormulaResult,
  type PaperInput,
  type UnsureWord,
} from '@lekhak/contracts';
import type { Sarvam } from './sarvam';

/**
 * Every AI feature, each held to a JSON schema and then checked by code:
 * the AI may interpret what the student said, but it can never add words they didn't say.
 */

const ACTIONS = [
  'delete', 'replace', 'spell', 'write_formula', 'new_paragraph', 'undo', 'read', 'read_question',
  'go_to_question', 'next_question', 'previous_question', 'where_am_i', 'time_left', 'check_unsure', 'help',
  'submit', 'confirm', 'cancel', 'unknown',
] as const;

const nullable = (type: string) => ({ type: [type, 'null'] });

const COMMAND_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['action', 'target', 'find', 'replaceWith', 'letters', 'spoken', 'number', 'say'],
  properties: {
    action: { type: 'string', enum: ACTIONS },
    target: { type: ['string', 'null'], enum: ['sentence', 'paragraph', 'answer', null] },
    find: nullable('string'),
    replaceWith: nullable('string'),
    letters: nullable('string'),
    spoken: nullable('string'),
    number: nullable('integer'),
    say: nullable('string'),
  },
};

const CommandJson = z.object({
  action: z.enum(ACTIONS),
  target: z.enum(['sentence', 'paragraph', 'answer']).nullable(),
  find: z.string().nullable(),
  replaceWith: z.string().nullable(),
  letters: z.string().nullable(),
  spoken: z.string().nullable(),
  number: z.number().int().nullable(),
  say: z.string().nullable(),
});

const words = (text: string): string[] =>
  normalizeText(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean);

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = temp;
    }
  }
  return row[b.length]!;
}

/**
 * A rough sound-alike key for words as speech recognition mishears them, tuned for Indian
 * English and names: voiced/unvoiced pairs merge (g/k, b/p, d/t), vowels after the first drop.
 * "Agba" → "akp", "Akbar" → "akpr".
 */
export function soundKey(word: string): string {
  const w = word.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '');
  if (!w) return '';
  const mapped = w
    .replace(/ph/g, 'f')
    .replace(/(sh|ch|zh)/g, 's')
    .replace(/[gqc]/g, 'k')
    .replace(/b/g, 'p')
    .replace(/d/g, 't')
    .replace(/w/g, 'v')
    .replace(/[zjx]/g, 's')
    .replace(/h/g, '');
  const first = mapped[0] ?? '';
  const rest = mapped.slice(1).replace(/[aeiouy]/g, '');
  return (first + rest).replace(/(.)\1+/g, '$1');
}

/**
 * Finds the phrase in the answer that best matches a misheard one, by sound and spelling.
 * Returns it exactly as written in the answer, or null if nothing is close enough.
 */
export function closestPhrase(misheard: string, sentences: Array<{ text: string }>): string | null {
  const target = misheard.trim().split(/\s+/).filter(Boolean);
  if (target.length === 0 || target.length > 5) return null;
  const targetKey = target.map(soundKey).join(' ');
  const targetLower = target.join(' ').toLowerCase();
  let best: { phrase: string; score: number } | null = null;
  for (const { text } of sentences) {
    const tokens = text.split(/\s+/).map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
    for (let i = 0; i + target.length <= tokens.length; i++) {
      const window = tokens.slice(i, i + target.length);
      const phrase = window.join(' ');
      const key = window.map(soundKey).join(' ');
      const soundDistance = editDistance(key, targetKey) / Math.max(1, Math.max(key.length, targetKey.length));
      const spellDistance = editDistance(phrase.toLowerCase(), targetLower) / Math.max(phrase.length, targetLower.length);
      const sameStart = key[0] === targetKey[0];
      const score = Math.min(soundDistance, spellDistance) + (sameStart ? 0 : 0.3);
      if (score <= 0.4 && (!best || score < best.score)) best = { phrase, score };
    }
  }
  return best?.phrase ?? null;
}

/**
 * Models often write LaTeX like "\rightarrow" inside JSON without doubling the backslash,
 * so JSON turns \r, \t, \f, \b, \n, \v into control characters. Put the commands back.
 */
export function repairLatex(latex: string): string {
  return latex
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(/\f/g, '\\f')
    .replace(/\x08/g, '\\b')
    .replace(/\v/g, '\\v')
    .replace(/\n/g, '\\n')
    .trim();
}

/** "Q1. What is X? (3 marks)" → "What is X?" — numbering and marks live in their own fields. */
export function cleanQuestionText(text: string): string {
  return text
    .trim()
    .replace(/^(?:q(?:uestion)?\.?\s*\d+[a-z]?|प्रश्न\s*\d+|\d+)\s*[.):-]?\s*/iu, '')
    .replace(/\s*[([]\s*\d+(?:\.\d+)?\s*(?:marks?|m|अंक)\s*[)\]]\s*$/iu, '')
    .trim();
}

/** True if every word in `candidate` is (close to) a word the student actually said. */
export function comesFromSpeech(candidate: string, spoken: string): boolean {
  const said = words(spoken);
  return words(candidate).every((w) =>
    said.some((s) => s === w || editDistance(s, w) <= Math.max(1, Math.floor(Math.max(s.length, w.length) * 0.34))),
  );
}

export interface CommandOutcome {
  action: EditAction | null;
  say: string | null;
}

export function createAi(sarvam: Sarvam) {
  return {
    /** The fallback when fixed rules don't understand a command, or a replace can't find its word. */
    async interpretCommand(req: CommandRequest): Promise<CommandOutcome> {
      const answer = req.sentences.map((s) => `[${s.id}] ${s.text}`).join('\n') || '(empty)';
      const json = await sarvam.chatJson('edit_command', COMMAND_SCHEMA, [
        {
          role: 'system',
          content: [
            'You turn a spoken exam command into one structured action for a voice scribe used by students who cannot write.',
            'The command was transcribed by speech recognition and may contain misheard words. Commands may be in English, Hindi or Marathi.',
            'Actions: delete (target sentence|paragraph), replace (find, replaceWith), spell (letters: the word spelled out, joined), write_formula (spoken: the maths as said),',
            'new_paragraph, undo, read (target sentence|paragraph|answer), read_question, go_to_question (number), next_question, previous_question,',
            'where_am_i, time_left, check_unsure, help, submit, confirm (yes), cancel (no). Use "unknown" if the command is unclear, with a short question in "say".',
            'Rules: NEVER write answer content. For replace, "find" must be copied EXACTLY from the answer below, character for character. The command\'s words may be misheard',
            '(for example the student said "Akbar" but it was transcribed as "Agba"), so choose the words IN THE ANSWER that sound most like what was said — never copy a word that is not in the answer;',
            '"replaceWith" must be the student\'s own replacement words. Set unused fields to null.',
          ].join(' '),
        },
        {
          role: 'user',
          content: `Question ${req.questionNumber} of ${req.questionCount}.\nCurrent answer:\n${answer}\n\nSpoken command: "${req.text}"`,
        },
      ], CommandJson, 600);

      const reject = (say: string): CommandOutcome => ({ action: null, say });
      const base = { type: 'action' as const };
      switch (json.action) {
        case 'unknown':
          return reject(json.say ?? `Sorry, I didn't understand: ${req.text}`);
        case 'replace': {
          let find = json.find?.trim() ?? '';
          const replaceWith = json.replaceWith?.trim() ?? '';
          const inAnswer = (phrase: string) => req.sentences.some((s) => s.text.toLowerCase().includes(phrase.toLowerCase()));
          // The model sometimes copies the misheard word; resolve it to what is really in the answer.
          if (find && !inAnswer(find)) find = closestPhrase(find, req.sentences) ?? '';
          if (!find || !inAnswer(find)) return reject("I couldn't find those words in your answer. Try spelling the word, or say the whole sentence again.");
          if (!replaceWith || !comesFromSpeech(replaceWith, req.text)) {
            return reject('Please say the replacement words again.');
          }
          return { action: { ...base, action: 'replace', find, replaceWith }, say: null };
        }
        case 'spell': {
          const letters = (json.letters ?? '').replace(/[^\p{L}\p{N}\p{M}]/gu, '');
          if (!letters || letters.length > 40) return reject('Please spell the word again, letter by letter.');
          return { action: { ...base, action: 'spell', letters }, say: null };
        }
        case 'write_formula': {
          const spoken = json.spoken?.trim() ?? '';
          if (!spoken || !comesFromSpeech(spoken, req.text)) return reject('Please say the formula again.');
          return { action: { ...base, action: 'write_formula', spoken }, say: null };
        }
        case 'delete':
          return {
            action: { ...base, action: 'delete', target: { kind: json.target === 'paragraph' ? 'paragraph' : 'sentence', ref: 'last' } },
            say: null,
          };
        case 'read':
          return {
            action: {
              ...base,
              action: 'read',
              target: json.target === 'answer' || !json.target ? { kind: 'answer' } : { kind: json.target, ref: 'last' },
            },
            say: null,
          };
        case 'go_to_question':
          if (!json.number || json.number < 1 || json.number > req.questionCount) return reject('Which question number?');
          return { action: { ...base, action: 'go_to_question', number: json.number }, say: null };
        default:
          return { action: EditAction.parse({ ...base, action: json.action }), say: null };
      }
    },

    /** Spoken maths → LaTeX, plus a plain-words read-back so the student can confirm it. */
    async formula(spoken: string): Promise<FormulaResult> {
      const result = await sarvam.chatJson(
        'formula',
        {
          type: 'object',
          additionalProperties: false,
          required: ['latex', 'readBack'],
          properties: { latex: { type: 'string' }, readBack: { type: 'string' } },
        },
        [
          {
            role: 'system',
            content:
              'Convert spoken mathematics into LaTeX exactly as said, without solving, simplifying or adding anything. ' +
              'Return "latex" (no $ delimiters) and "readBack": the formula read aloud in plain English words, so a blind student can check it.',
          },
          { role: 'user', content: spoken },
        ],
        z.object({ latex: z.string().min(1).max(500), readBack: z.string().min(1).max(500) }),
        400,
      );
      return { latex: repairLatex(result.latex), readBack: result.readBack };
    },

    /** Words speech recognition probably got wrong, given the question. The student checks each one. */
    async unsureWords(question: string, sentences: Array<{ id: string; text: string }>): Promise<UnsureWord[]> {
      if (sentences.length === 0) return [];
      const result = await sarvam.chatJson(
        'unsure_words',
        {
          type: 'object',
          additionalProperties: false,
          required: ['words'],
          properties: {
            words: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['sentenceId', 'word', 'reason'],
                properties: { sentenceId: { type: 'string' }, word: { type: 'string' }, reason: { type: 'string' } },
              },
            },
          },
        },
        [
          {
            role: 'system',
            content:
              'A student dictated an exam answer and speech recognition transcribed it. List up to 8 words that were most likely MISHEARD ' +
              '(wrong names, wrong subject terms, words that do not fit). Do not judge whether the answer is correct, and do not suggest content. ' +
              'Copy each word exactly as it appears. "reason" is a few words, e.g. "unusual name here".',
          },
          { role: 'user', content: `Question: ${question}\nAnswer:\n${sentences.map((s) => `[${s.id}] ${s.text}`).join('\n')}` },
        ],
        z.object({ words: z.array(z.object({ sentenceId: z.string(), word: z.string(), reason: z.string() })) }),
        800,
      );
      const byId = new Map(sentences.map((s) => [s.id, s.text.toLowerCase()]));
      return result.words.filter((w) => byId.get(w.sentenceId)?.includes(w.word.toLowerCase())).slice(0, 8);
    },

    /** Subject vocabulary that helps speech recognition for one question. */
    async termsFor(question: string, subject: string, language: Language): Promise<string[]> {
      const result = await sarvam.chatJson(
        'terms',
        {
          type: 'object',
          additionalProperties: false,
          required: ['terms'],
          properties: { terms: { type: 'array', items: { type: 'string' } } },
        },
        [
          {
            role: 'system',
            content:
              'List up to 15 specific words or short phrases (names, technical terms, places) a student is likely to SAY when answering this exam question. ' +
              'These tune speech recognition. Include the spelling in the question\'s script and, for Indian-language questions, common English terms too. No generic words.',
          },
          { role: 'user', content: `Subject: ${subject || 'unknown'}\nLanguage: ${LANGUAGE_NAMES[language]}\nQuestion: ${question}` },
        ],
        z.object({ terms: z.array(z.string()) }),
        500,
      );
      return [...new Set(result.terms.map((t) => t.trim()).filter((t) => t && t.length <= 64))].slice(0, 15);
    },

    /** Turns text read from a scanned paper into editable questions. */
    async structurePaper(text: string): Promise<Omit<PaperInput, 'generateTerms'>> {
      const result = await sarvam.chatJson(
        'question_paper',
        {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'subject', 'questions'],
          properties: {
            title: { type: 'string' },
            subject: { type: 'string' },
            questions: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['text', 'marks', 'lang'],
                properties: {
                  text: { type: 'string' },
                  marks: { type: 'number' },
                  lang: { type: 'string', enum: Language.options },
                },
              },
            },
          },
        },
        [
          {
            role: 'system',
            content:
              'Extract the exam questions from this text, read from a scanned question paper. Keep each question\'s wording exactly, ' +
              'in its original language and script. Merge sub-parts into one question only if they share a single mark total. ' +
              'Use 0 marks when none are shown. Ignore instructions, headers and page numbers. Give a short title and the subject.',
          },
          { role: 'user', content: text.slice(0, 30_000) },
        ],
        z.object({
          title: z.string(),
          subject: z.string(),
          questions: z.array(z.object({ text: z.string(), marks: z.number(), lang: Language })),
        }),
        4000,
      );
      return {
        title: result.title.trim() || 'Imported paper',
        subject: result.subject.trim(),
        questions: result.questions
          .map((q) => ({ ...q, text: cleanQuestionText(q.text) }))
          .filter((q) => q.text)
          .map((q) => ({ text: q.text, marks: Math.max(0, q.marks), lang: q.lang, terms: [] })),
      };
    },

    /** Study mode only (never in exams): tidy dictated notes without changing their meaning. */
    async cleanup(text: string, language: Language): Promise<string> {
      const result = await sarvam.chatJson(
        'cleanup',
        { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } },
        [
          {
            role: 'system',
            content:
              `Tidy these dictated study notes in ${LANGUAGE_NAMES[language]}: fix punctuation, obvious recognition errors and filler words ("um", "uh"). ` +
              'Keep the student\'s meaning, wording and order. Do not add facts.',
          },
          { role: 'user', content: text },
        ],
        z.object({ text: z.string() }),
        3000,
      );
      return result.text;
    },
  };
}

export type Ai = ReturnType<typeof createAi>;
