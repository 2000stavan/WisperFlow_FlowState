import { z } from 'zod';

export const SentenceRef = z.object({
  kind: z.literal('sentence'),
  /** 'last' or a sentence id such as "q1-s3". */
  ref: z.string(),
});
export const ParagraphRef = z.object({
  kind: z.literal('paragraph'),
  /** 'last' or a paragraph id such as "q1-p2". */
  ref: z.string(),
});
export const AnswerRef = z.object({ kind: z.literal('answer') });

export const EditTarget = z.discriminatedUnion('kind', [SentenceRef, ParagraphRef, AnswerRef]);
export type EditTarget = z.infer<typeof EditTarget>;

const action = { type: z.literal('action') };

/**
 * Contract 2 — command parser → editor.
 * The fixed rules and the AI fallback may only ever produce one of these. None carries
 * new answer text except `replace`, `spell` and `write_formula`, whose words must come from
 * the student's own spoken command (the server checks this).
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
  z.object({ ...action, action: z.literal('check_unsure') }),
  z.object({ ...action, action: z.literal('help') }),
  z.object({ ...action, action: z.literal('submit') }),
  z.object({ ...action, action: z.literal('confirm') }),
  z.object({ ...action, action: z.literal('cancel') }),
]);
export type EditAction = z.infer<typeof EditAction>;
export type ActionName = EditAction['action'];
