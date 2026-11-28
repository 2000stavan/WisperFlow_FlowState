import { z } from 'zod';

/** How the student was speaking when the audio was captured. */
export const InputMode = z.enum(['dictation', 'command']);
export type InputMode = z.infer<typeof InputMode>;

export const TranscriptWord = z.object({
  w: z.string(),
  /** 0–1 when the speech service reports it; null when it doesn't (Sarvam reports none). */
  conf: z.number().min(0).max(1).nullable(),
  /** Seconds from the start of the clip; null when the service could not time the word. */
  start: z.number().nullable(),
  end: z.number().nullable(),
});
export type TranscriptWord = z.infer<typeof TranscriptWord>;

/** What a speech-to-text provider returns to the server, before the client adds its own ids. */
export const SttResult = z.object({
  text: z.string(),
  words: z.array(TranscriptWord),
  languageCode: z.string().nullable(),
  provider: z.string(),
});
export type SttResult = z.infer<typeof SttResult>;

/** What the exam's speech endpoint returns: the transcript plus the server's id for its record of it. */
export const AttestedSttResult = SttResult.extend({ transcriptId: z.string() });
export type AttestedSttResult = z.infer<typeof AttestedSttResult>;

/**
 * Contract 1 — voice pipeline → editor.
 * One event per speech segment (dictation) or per held command key (command).
 */
export const TranscriptEvent = SttResult.extend({
  type: z.literal('transcript'),
  segmentId: z.string(),
  mode: InputMode,
  /** Local id of the audio clip that produced this text. */
  audioId: z.string(),
  /** SHA-256 of the clip's WAV bytes, so the log can tie text to audio. */
  audioHash: z.string().nullable(),
});
export type TranscriptEvent = z.infer<typeof TranscriptEvent>;
