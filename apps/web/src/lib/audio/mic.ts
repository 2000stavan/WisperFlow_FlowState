/** Microphone check helpers (audit C4). */

/** What went wrong with the microphone, in words a student (or the invigilator next to them) can act on. */
export function micProblem(err: unknown, secure: boolean): string {
  if (!secure) {
    return 'The microphone only works when Lekhak is opened over a secure https address, or on the exam server itself. Please tell your invigilator.';
  }
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'The browser has blocked the microphone. Ask your invigilator to allow it for this page (the microphone or lock icon next to the address), then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No microphone was found. Check that it is plugged in, then try again.';
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Another program is using the microphone. Close it, or ask your invigilator, then try again.';
  }
  return 'The microphone is not working. Please tell your invigilator.';
}

/** Peak level of a clip, dBFS. */
export function peakDb(pcm: Float32Array): number {
  let peak = 0;
  for (const s of pcm) peak = Math.max(peak, Math.abs(s));
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}
