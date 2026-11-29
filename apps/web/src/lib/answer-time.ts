/**
 * Time and edits per question, from the server's witness log (audit C3): helps a teacher judge whether the
 * extra time was enough. Times are when the server received each change, so they can't be set by the device.
 *
 * Time on a question is the sum of the gaps between consecutive changes, given to the question of the later
 * change. A gap longer than IDLE_CAP (thinking, a pause by the invigilator, a break) counts as IDLE_CAP, so
 * these are estimates of working time, not a stopwatch.
 */

export const IDLE_CAP_MS = 3 * 60_000;

export interface TimedEntry {
  seq: number;
  op: string;
  sentenceId: string | null | undefined;
  receivedAt: string;
}

export interface QuestionTime {
  number: number;
  edits: number;
  /** Estimated working time on this question. */
  ms: number;
  firstAt: string | null;
  lastAt: string | null;
}

export interface AnswerTime {
  questions: QuestionTime[];
  /** From the first entry (the exam page starting) to the last change. */
  usedMs: number;
  startedAt: string | null;
  lastAt: string | null;
}

const EDIT_OPS = new Set(['insert', 'replace', 'delete', 'move']);

/** "q3-s12" → 3. */
export function questionOf(sentenceId: string | null | undefined): number | null {
  const m = sentenceId?.match(/^q(\d+)-/);
  return m ? Number(m[1]) : null;
}

export function answerTime(entries: TimedEntry[], questionNumbers: number[]): AnswerTime {
  const sorted = [...entries].sort((a, b) => a.seq - b.seq);
  const byNumber = new Map(questionNumbers.map((n) => [n, { number: n, edits: 0, ms: 0, firstAt: null, lastAt: null } as QuestionTime]));
  let previous: number | null = null;
  let lastEdit: string | null = null;
  for (const e of sorted) {
    const t = Date.parse(e.receivedAt);
    const q = EDIT_OPS.has(e.op) ? questionOf(e.sentenceId) : null;
    const row = q !== null ? byNumber.get(q) : undefined;
    if (row) {
      row.edits += 1;
      if (previous !== null && t >= previous) row.ms += Math.min(t - previous, IDLE_CAP_MS);
      row.firstAt ??= e.receivedAt;
      row.lastAt = e.receivedAt;
      lastEdit = e.receivedAt;
    }
    if (e.op !== 'submit') previous = t;
  }
  const startedAt = sorted[0]?.receivedAt ?? null;
  return {
    questions: [...byNumber.values()],
    usedMs: startedAt && lastEdit ? Math.max(0, Date.parse(lastEdit) - Date.parse(startedAt)) : 0,
    startedAt,
    lastAt: lastEdit,
  };
}

/** 125_000 → "2 min"; under a minute → "under 1 min". */
export function minutesText(ms: number): string {
  if (ms <= 0) return '–';
  const m = Math.round(ms / 60_000);
  return m < 1 ? 'under 1 min' : `${m} min`;
}
