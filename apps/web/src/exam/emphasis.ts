/**
 * Read-back with emphasis for the words a mishearing changes most (TASKS 5.6).
 *
 * "can" and "can't" differ by one sound, and "fifteen" and "fifty" by two. When an answer is read
 * back, negatives are spoken as a separate, stressed "not", and numbers are repeated digit by digit,
 * so a student who can't see the screen notices the mistake:
 *   "It can't be 15."  ->  "It can NOT be 15, one five."
 * Only what is spoken changes; the written answer stays exactly as dictated.
 */

const NEGATIVES: Array<[RegExp, string]> = [
  [/\bcan(?:'|’)t\b/gi, 'can NOT'],
  [/\bcannot\b/gi, 'can NOT'],
  [/\bwon(?:'|’)t\b/gi, 'will NOT'],
  [/\bshan(?:'|’)t\b/gi, 'shall NOT'],
  [/\b(do|does|did|is|are|was|were|has|have|had|could|should|would|must|need)n(?:'|’)t\b/gi, '$1 NOT'],
  [/\bnot\b/gi, 'NOT'],
  [/\bnever\b/gi, 'NEVER'],
];

const DIGIT_NAMES: Record<string, string> = {
  '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four',
  '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine',
};

/** Devanagari and other Indian digits are read back in the answer's language, one by one. */
function spellDigits(number: string, english: boolean): string {
  const parts = [...number].filter((c) => c !== ',').map((c) => (c === '.' ? (english ? 'point' : '.') : c));
  return english ? parts.map((d) => DIGIT_NAMES[d] ?? d).join(' ') : parts.join(' ');
}

/** The sentence as it should be spoken back to the student. */
export function emphasise(text: string, lang = 'en-IN'): string {
  // A Hindi sentence in an English paper (or the other way round) is read in its own script's terms.
  const english = lang.startsWith('en') && !/\p{Script=Devanagari}/u.test(text);
  let out = text;
  if (english) for (const [pattern, replacement] of NEGATIVES) out = out.replace(pattern, replacement);
  // Numbers with two or more digits (15, 1857, 3.14, ४२) are repeated digit by digit.
  return out.replace(/(?<![\p{Nd}.,])\p{Nd}(?:[\p{Nd}]|[,.](?=\p{Nd}))*\p{Nd}/gu, (n, at: number, all: string) => {
    const pause = /^\s*[\p{L}\p{M}]/u.test(all.slice(at + n.length)) ? ',' : '';
    return `${n}, ${spellDigits(n, english)}${pause}`;
  });
}
