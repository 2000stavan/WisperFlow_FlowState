import type { CandidateStatus } from '@lekhak/contracts';

/** How long a page can go without checking in before it counts as offline (the server uses the same, audit B3). */
export const OFFLINE_MS = 20_000;

export function isOffline(c: CandidateStatus, now: number): boolean {
  return c.state === 'writing' && !!c.lastSeenAt && now - Date.parse(c.lastSeenAt) > OFFLINE_MS;
}

/**
 * What changed for one student that an invigilator must hear about (audit C8): some invigilators are blind,
 * and a screen reader doesn't announce a pill appearing in a table. Short sentences, newest first in the view.
 */
export function alertsFor(before: CandidateStatus | undefined, after: CandidateStatus): string[] {
  const who = `${after.studentName} (roll ${after.rollNumber})`;
  if (!before) return [];
  const out: string[] = [];
  if (before.state !== 'submitted' && after.state === 'submitted') {
    out.push(after.submittedBy === 'server' ? `${who}: time ran out, answers submitted.` : `${who} submitted.`);
  } else if (before.state === 'writing' && after.state === 'time_over') {
    out.push(`${who}: time is over.`);
  }
  if (after.voiceWarnings > before.voiceWarnings) out.push(`${who}: voice warning. Listen to that sentence.`);
  if (after.integrityEvents > before.integrityEvents) out.push(`${who} left the exam screen.`);
  if (after.joins > before.joins) out.push(`${who}: the exam was opened again, on this or another device.`);
  if (before.verified !== false && after.verified === false) out.push(`${who}: the answer does not match the server copy.`);
  if (before.unsynced === 0 && after.unsynced > 0 && after.state === 'writing') out.push(`${who}: changes are waiting to sync.`);
  return out;
}
