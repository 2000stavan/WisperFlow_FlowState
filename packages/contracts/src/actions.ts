import { z } from 'zod';

/**
 * `ref` is 'this' (the sentence or paragraph at the cursor), 'last', a 1-based position written
 * as digits ("3": the third sentence of the current paragraph, or the third paragraph of the
 * answer), or an id such as "q1-s3". Ids always contain a letter, so the two never collide.
 */
export const SentenceRef = z.object({
  kind: z.literal('sentence'),
  ref: z.string(),
});
export const ParagraphRef = z.object({
  kind: z.literal('paragraph'),
  ref: z.string(),
});
export const AnswerRef = z.object({ kind: z.literal('answer') });

export const EditTarget = z.discriminatedUnion('kind', [SentenceRef, ParagraphRef, AnswerRef]);
export type EditTarget = z.infer<typeof EditTarget>;

/** Where "go to start / end / next / previous" moves the cursor. next and previous are sentences. */
export const Place = z.enum(['start', 'end', 'next', 'previous']);
export type Place = z.infer<typeof Place>;

/**
 * Voice settings (TASKS 4.5): speaking pace, the voice itself, and how much is said after each
 * command (brief: only where you are; normal: also the sentence; detailed: also reads back dictation).
 */
export const VoiceChange = z.enum(['faster', 'slower', 'reset_speed', 'next_voice', 'brief', 'normal', 'detailed']);
export type VoiceChange = z.infer<typeof VoiceChange>;

const action = { type: z.literal('action') };

/**
 * Contract 2 — command parser → editor.
 * The fixed rules and the AI fallback may only ever produce one of these. None carries
 * new answer text except `replace`, `spell` and `write_formula`, whose words must come from
 * the student's own spoken command (the server checks this). Cursor commands only move the
 * place where dictation goes; dictation itself is still the only way to add words.
 */
export const EditAction = z.discriminatedUnion('action', [
  z.object({ ...action, action: z.literal('delete'), target: z.union([SentenceRef, ParagraphRef]) }),
  z.object({ ...action, action: z.literal('replace'), find: z.string().min(1), replaceWith: z.string() }),
  /** Appends a word spelled letter by letter. */
  z.object({ ...action, action: z.literal('spell'), letters: z.string().min(1) }),
  /** Spoken maths, e.g. "x squared plus two x equals zero"; turned into LaTeX and read back. */
  z.object({ ...action, action: z.literal('write_formula'), spoken: z.string().min(1) }),
  z.object({ ...action, action: z.literal('new_paragraph') }),
  z.object({ ...action, action: z.literal('undo') }),
  z.object({ ...action, action: z.literal('read'), target: EditTarget }),
  z.object({ ...action, action: z.literal('read_question') }),
  z.object({ ...action, action: z.literal('go_to_question'), number: z.number().int().positive() }),
  z.object({ ...action, action: z.literal('next_question') }),
  z.object({ ...action, action: z.literal('previous_question') }),
  z.object({ ...action, action: z.literal('where_am_i') }),
  z.object({ ...action, action: z.literal('time_left') }),
  /** "How many words": the words in this answer, against the question's word guide if it has one (audit C1). */
  z.object({ ...action, action: z.literal('word_count') }),
  /** "Rewrite sentence 2" (survey S3): the next dictation replaces that sentence, as a delete and a new insert. */
  z.object({ ...action, action: z.literal('rewrite'), target: SentenceRef }),
  /** "Read flagged words" (survey S2): each unsure word with its sentence. */
  z.object({ ...action, action: z.literal('read_flagged') }),
  /** "Skim" (survey S2): the first words of each sentence with its number. */
  z.object({ ...action, action: z.literal('skim') }),
  /** "Explore formula" (survey S7): step through the formula at the cursor, or the last one, part by part. */
  z.object({ ...action, action: z.literal('explore_formula') }),
  /** "Answer B" on a multiple-choice question (survey S1). */
  z.object({ ...action, action: z.literal('choose'), option: z.string().regex(/^[A-H]$/) }),
  /** "Which questions are unanswered?" (survey S1). */
  z.object({ ...action, action: z.literal('unanswered') }),
  /** "Read all questions": every question with its marks, as a sighted student skims the paper (audit C2). */
  z.object({ ...action, action: z.literal('read_all_questions') }),
  z.object({ ...action, action: z.literal('check_unsure') }),
  z.object({ ...action, action: z.literal('help') }),
  z.object({ ...action, action: z.literal('submit') }),
  z.object({ ...action, action: z.literal('confirm') }),
  z.object({ ...action, action: z.literal('cancel') }),
  // ── Phase 4: the cursor ──
  /** Sentence N of the current paragraph, or of paragraph `paragraph` when given. */
  z.object({ ...action, action: z.literal('go_to_sentence'), number: z.number().int().positive(), paragraph: z.number().int().positive().nullish() }),
  z.object({ ...action, action: z.literal('go_to_paragraph'), number: z.number().int().positive() }),
  z.object({ ...action, action: z.literal('go_to'), place: Place }),
  /** Reads from the cursor to the end of the answer. */
  z.object({ ...action, action: z.literal('read_from_here') }),
  /** Keeps the cursor here: what the student dictates next goes after this sentence. */
  z.object({ ...action, action: z.literal('insert_after_this') }),
  z.object({ ...action, action: z.literal('move_sentence'), direction: z.enum(['up', 'down']) }),
  z.object({ ...action, action: z.literal('set_voice'), change: VoiceChange }),
  // ── Phase 9: voice-built diagrams ──
  /** "add box Sun", "arrow from Sun to Leaf labelled light", "remove box Sun", "new diagram", "read the diagram".
   *  Box and arrow labels are the student's own words (the server checks them like replacements). */
  z.object({
    ...action,
    action: z.literal('diagram'),
    op: z.enum(['new', 'add_box', 'remove_box', 'arrow', 'read']),
    label: z.string().nullish(),
    from: z.string().nullish(),
    to: z.string().nullish(),
    via: z.string().nullish(),
  }),
]);
export type EditAction = z.infer<typeof EditAction>;
export type ActionName = EditAction['action'];
