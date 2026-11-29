import type { EditAction } from '@lekhak/contracts';

/**
 * Practice mode with guided exercises (TASKS 9.1). On a practice paper the student is talked through
 * each command once: Lekhak says what to try, notices when it was done, says so, and moves on.
 * Everything here is pure, so the script can be checked against the real command parser in tests.
 */

export type PracticeEvent =
  | { kind: 'dictated' }
  | { kind: 'action'; action: EditAction['action']; changed: boolean };

export interface Exercise {
  id: string;
  title: string;
  /** Spoken instruction. */
  say: string;
  /** The same thing for the keyboard box (shown on screen). */
  typed: string;
  /** A phrase that does it, used by tests against the real parser. */
  example: string;
  done: (event: PracticeEvent) => boolean;
}

export interface PracticeState {
  index: number;
  completed: string[];
  skipped: string[];
}

const action = (name: EditAction['action'], needsChange = false) => (e: PracticeEvent) =>
  e.kind === 'action' && e.action === name && (!needsChange || e.changed);

const HOLD = 'Hold the space bar and say';

export function exercisesFor(rules: { allowFormulas: boolean }): Exercise[] {
  const list: Exercise[] = [
    {
      id: 'dictate',
      title: 'Say a sentence',
      say: 'First, just speak. Say a sentence, for example: The sun is a star.',
      typed: 'Type a sentence, for example: The sun is a star.',
      example: '',
      done: (e) => e.kind === 'dictated',
    },
    {
      id: 'read',
      title: 'Hear your answer',
      say: `${HOLD}: read my answer.`,
      typed: 'Type /read my answer',
      example: 'read my answer',
      done: action('read'),
    },
    {
      id: 'replace',
      title: 'Replace a word',
      say: `${HOLD}: replace, then a word from your sentence, then with, then a new word. For example: replace star with planet.`,
      typed: 'Type /replace star with planet (use a word from your sentence)',
      example: 'replace star with planet',
      done: action('replace', true),
    },
    {
      id: 'undo',
      title: 'Undo',
      say: `${HOLD}: undo. That puts the word back.`,
      typed: 'Type /undo',
      example: 'undo',
      done: action('undo', true),
    },
    {
      id: 'spell',
      title: 'Spell a word',
      say: `For names and hard words, spell them. ${HOLD}: spell, then the letters. For example: spell S U N.`,
      typed: 'Type /spell S U N',
      example: 'spell S U N',
      done: action('spell', true),
    },
    {
      id: 'paragraph',
      title: 'Start a new paragraph',
      say: `${HOLD}: new paragraph.`,
      typed: 'Type /new paragraph',
      example: 'new paragraph',
      done: action('new_paragraph'),
    },
    {
      id: 'move',
      title: 'Move around',
      say: `${HOLD}: go to sentence one. Lekhak tells you where you are after every move.`,
      typed: 'Type /go to sentence one',
      example: 'go to sentence one',
      done: (e) => e.kind === 'action' && ['go_to_sentence', 'go_to', 'go_to_paragraph', 'where_am_i'].includes(e.action),
    },
    {
      id: 'delete',
      title: 'Delete a sentence',
      say: `${HOLD}: delete that. It removes the sentence you are on. You can always say undo.`,
      typed: 'Type /delete that',
      example: 'delete that',
      done: action('delete', true),
    },
    {
      id: 'time',
      title: 'Ask for the time',
      say: `${HOLD}: how much time is left.`,
      typed: 'Type /how much time is left',
      example: 'how much time is left',
      done: action('time_left'),
    },
  ];
  if (rules.allowFormulas) {
    list.push({
      id: 'formula',
      title: 'Write a formula',
      say: `${HOLD}: formula, then the maths. For example: formula x squared plus two x. Lekhak reads it back; say yes to add it.`,
      typed: 'Type /formula x squared plus two x',
      example: 'formula x squared plus two x',
      done: action('write_formula'),
    });
  }
  list.push({
    id: 'help',
    title: 'Ask for help',
    say: `Last one. Whenever you forget a command, ${HOLD.toLowerCase()}: help.`,
    typed: 'Type /help',
    example: 'help',
    done: action('help'),
  });
  return list;
}

export const startPractice = (): PracticeState => ({ index: 0, completed: [], skipped: [] });

export function current(state: PracticeState, exercises: Exercise[]): Exercise | null {
  return exercises[state.index] ?? null;
}

const FINISHED =
  'Practice complete: you have tried every command. Keep writing as much as you like, or hold the space bar and say submit.';

export function instruction(state: PracticeState, exercises: Exercise[]): string {
  const exercise = current(state, exercises);
  return exercise ? `Exercise ${state.index + 1} of ${exercises.length}. ${exercise.say}` : FINISHED;
}

const PRAISE = ['Well done.', 'Good.', 'That worked.', 'Nice.'];

/** After something happened: did it complete the current exercise? Returns what to say next, or null. */
export function advance(state: PracticeState, exercises: Exercise[], event: PracticeEvent): { state: PracticeState; say: string | null } {
  const exercise = current(state, exercises);
  if (!exercise || !exercise.done(event)) return { state, say: null };
  const next: PracticeState = { ...state, index: state.index + 1, completed: [...state.completed, exercise.id] };
  return { state: next, say: `${PRAISE[state.index % PRAISE.length]} ${instruction(next, exercises)}` };
}

export function skip(state: PracticeState, exercises: Exercise[]): { state: PracticeState; say: string } {
  const exercise = current(state, exercises);
  if (!exercise) return { state, say: FINISHED };
  const next: PracticeState = { ...state, index: state.index + 1, skipped: [...state.skipped, exercise.id] };
  return { state: next, say: `Skipped. ${instruction(next, exercises)}` };
}

/** Practice-only words, checked before the normal commands. */
export function practiceCommand(text: string): 'skip' | 'repeat' | null {
  const t = text.normalize('NFC').toLowerCase().replace(/[.,!?।]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (/^(?:skip(?: (?:this|it|exercise))?|next exercise|छोड़ो|छोडो|आगे बढ़ो)$/u.test(t)) return 'skip';
  if (/^(?:repeat (?:the )?(?:exercise|instructions?)|what should i do|what now|exercise|फिर से बताओ)$/u.test(t)) return 'repeat';
  return null;
}
