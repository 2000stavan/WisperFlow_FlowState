/**
 * Spoken maths in dictation. When a dictated clip is maths ("x squared plus two x equals zero"), it is written as a
 * formula (x² + 2x = 0), never as those words: the clip goes through the same path as the "formula …" command, so
 * Lekhak reads back what will be written and adds it only after a spoken yes, and the server checks the formula
 * came from what it heard. Prose that merely uses a maths word ("the empire grew weak over time") stays prose.
 */

/** Words that make a phrase maths: operations, relations and functions. */
const OPERATORS = new Set(
  (
    'plus minus times into multiplied divided over equals equal equals squared cubed power powers root roots raised ' +
    'sqrt factorial percent modulus mod integral derivative differentiate sin sine cos cosine tan tangent log ln ' +
    'greater less fraction'
  ).split(' '),
);

/** Words that can sit inside maths without being operators: numbers, letters, constants, joining words. */
const MATHS_WORDS = new Set(
  (
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen ' +
    'seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand half quarter ' +
    'pi theta alpha beta gamma delta lambda sigma mu omega infinity degrees degree bracket brackets open close ' +
    'by to the of is than or a b c x y z n m k p q r t u v w square cube nth th formula negative positive point ' +
    'and dx dy d'
  ).split(' '),
);

const FORMULA_PREFIX = /^\s*(?:formula|equation|write the formula|write the equation)\s*[:,.-]?\s*/i;

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[.,;:!?"“”'’]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** A token that is maths on its own: digits, a single letter, 2x, x2, x^2, or a symbol. */
function mathsToken(t: string): boolean {
  return /^(?:\d+(?:\.\d+)?[a-z]?|[a-z]\d*|[a-z]\^\d+|[=+\-*/^<>()²³√π×÷]+)$/.test(t);
}

/**
 * True when the clip is maths rather than prose: it has at least one operation or relation, and almost every word
 * is part of the maths (numbers, letters, operators, the small joining words of spoken maths).
 */
export function looksLikeMaths(text: string): boolean {
  const all = tokens(text.replace(FORMULA_PREFIX, ''));
  if (all.length < 3) return false;
  const hasOperator = all.some((t) => OPERATORS.has(t) || /[=+^×÷√²³]/.test(t));
  if (!hasOperator) return false;
  const maths = all.filter((t) => OPERATORS.has(t) || MATHS_WORDS.has(t) || mathsToken(t)).length;
  // Letters and joining words alone ("a", "the", "is") don't make maths: there must be a number or a variable too.
  const hasValue = all.some(
    (t) => /\d/.test(t) || /^[b-hj-z]$/.test(t) || /^(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|pi|theta|half)$/.test(t),
  );
  return hasValue && maths / all.length >= 0.85;
}

/**
 * What to turn into the formula: the clip without a leading "formula", and a variable at the very start in lower case
 * (speech recognition capitalises the first word of a sentence, so "x squared…" arrived as "X squared…").
 */
export function spokenFormula(text: string): string {
  return text
    .replace(FORMULA_PREFIX, '')
    .trim()
    .replace(/^([A-Z])(?=\s)/, (m) => m.toLowerCase());
}
