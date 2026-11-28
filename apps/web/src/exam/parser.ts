import type { EditAction } from '@lekhak/contracts';

/**
 * Fixed rules for spoken commands (English and Hindi). They run instantly and offline.
 * Anything they don't recognise goes to the AI fallback on the server, which is held
 * to the same EditAction contract.
 */

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
};

function toNumber(word: string): number | null {
  const n = Number(word);
  if (Number.isInteger(n) && n > 0) return n;
  return NUMBER_WORDS[word.toLowerCase()] ?? null;
}

/** Drops punctuation the speech service adds, but keeps apostrophes ("can't"). */
export function normalizeCommand(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[.,!?;:"“”।]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "A K B A R", "A-K-B-A-R" or "AKBAR" → "AKBAR". */
function joinLetters(spelled: string): string {
  const tokens = spelled.split(/[\s-]+/).filter(Boolean);
  return (tokens.every((t) => [...t].length === 1) ? tokens.join('') : tokens.join('')).replace(/[^\p{L}\p{N}\p{M}]/gu, '');
}

type Rule = [RegExp, (m: RegExpMatchArray) => EditAction | null];
type ActionBody = EditAction extends infer A ? (A extends EditAction ? Omit<A, 'type'> : never) : never;
const act = (a: ActionBody) => ({ type: 'action', ...a }) as EditAction;

const RULES: Rule[] = [
  // Editing
  [/^(?:replace|change)\s+(.+?)\s+(?:with|to|by)\s+(.+)$/iu, (m) => act({ action: 'replace', find: m[1]!, replaceWith: m[2]! })],
  [/^(?:delete|remove|erase)\s+(?:the\s+|this\s+|that\s+)?(?:last\s+)?paragraph$/iu, () => act({ action: 'delete', target: { kind: 'paragraph', ref: 'last' } })],
  [/^(?:delete|remove|erase|scratch)(?:\s+(?:that|this|it))?(?:\s+(?:the\s+)?last)?(?:\s+(?:sentence|line))?$/iu, () => act({ action: 'delete', target: { kind: 'sentence', ref: 'last' } })],
  [/^(?:new|next)\s+(?:paragraph|para)$/iu, () => act({ action: 'new_paragraph' })],
  [/^undo(?:\s+that)?$/iu, () => act({ action: 'undo' })],
  [/^spell(?:\s+it)?\s+(.+)$/iu, (m) => {
    const letters = joinLetters(m[1]!);
    return letters ? act({ action: 'spell', letters }) : null;
  }],
  [/^(?:write\s+)?(?:a\s+)?(?:formula|equation)\s+(.+)$/iu, (m) => act({ action: 'write_formula', spoken: m[1]! })],

  // Reading back
  [/^read\s+(?:me\s+)?(?:my\s+|the\s+)?(?:whole\s+|full\s+)?answer$/iu, () => act({ action: 'read', target: { kind: 'answer' } })],
  [/^read\s+(?:me\s+)?(?:my\s+|the\s+)?last\s+(?:line|sentence)$/iu, () => act({ action: 'read', target: { kind: 'sentence', ref: 'last' } })],
  [/^read\s+(?:me\s+)?(?:my\s+|the\s+)?(?:last\s+)?paragraph$/iu, () => act({ action: 'read', target: { kind: 'paragraph', ref: 'last' } })],
  [/^check(?:\s+(?:my|the))?(?:\s+unsure)?\s+words$|^check\s+unsure(?:\s+words)?$/iu, () => act({ action: 'check_unsure' })],

  // The paper and the clock
  [/^(?:read|repeat)(?:\s+the)?\s+question$|^repeat(?:\s+that)?$/iu, () => act({ action: 'read_question' })],
  [/^(?:go\s+to\s+|read\s+)?question\s+(?:number\s+)?(\S+)$/iu, (m) => {
    const n = toNumber(m[1]!);
    return n ? act({ action: 'go_to_question', number: n }) : null;
  }],
  [/^next(?:\s+question)?$/iu, () => act({ action: 'next_question' })],
  [/^(?:previous|go\s+back|back)(?:\s+question)?$/iu, () => act({ action: 'previous_question' })],
  [/^where\s+am\s+i$/iu, () => act({ action: 'where_am_i' })],
  [/^(?:how\s+much\s+)?time(?:\s+is)?(?:\s+left|\s+remaining)?$|^how\s+much\s+time(?:\s+is)?\s+left$/iu, () => act({ action: 'time_left' })],
  [/^(?:help|what\s+can\s+i\s+say|commands)$/iu, () => act({ action: 'help' })],

  // Finishing
  [/^submit(?:\s+(?:my\s+)?(?:answers?|paper|exam))?$/iu, () => act({ action: 'submit' })],
  [/^(?:yes|yeah|yep|confirm|yes\s+submit|haan|हाँ|हां|जी\s+हाँ)$/iu, () => act({ action: 'confirm' })],
  [/^(?:no|cancel|stop|नहीं)$/iu, () => act({ action: 'cancel' })],

  // Hindi
  [/^(?:आखिरी|आख़िरी|पिछला|अंतिम)\s+(?:वाक्य|लाइन)\s+(?:हटाओ|हटा\s+दो|मिटाओ|डिलीट\s+करो)$/u, () => act({ action: 'delete', target: { kind: 'sentence', ref: 'last' } })],
  [/^(?:अगला|अगले)\s+(?:प्रश्न|सवाल)$/u, () => act({ action: 'next_question' })],
  [/^पिछला\s+(?:प्रश्न|सवाल)$/u, () => act({ action: 'previous_question' })],
  [/^(?:उत्तर|जवाब)\s+(?:पढ़ो|पढो)$/u, () => act({ action: 'read', target: { kind: 'answer' } })],
  [/^(?:प्रश्न|सवाल)\s+(?:पढ़ो|पढो|दोहराओ)$/u, () => act({ action: 'read_question' })],
  [/^नया\s+(?:पैराग्राफ|अनुच्छेद)$/u, () => act({ action: 'new_paragraph' })],
  [/^(?:कितना\s+)?समय\s+(?:कितना\s+)?बचा(?:\s+है)?$/u, () => act({ action: 'time_left' })],
  [/^(?:मदद|सहायता)$/u, () => act({ action: 'help' })],
  [/^(?:जमा\s+करो|सबमिट\s+करो|सबमिट)$/u, () => act({ action: 'submit' })],
  [/^(?:वापस\s+करो|अनडू)$/u, () => act({ action: 'undo' })],
];

export function parseCommand(text: string): EditAction | null {
  const command = normalizeCommand(text);
  if (!command) return null;
  for (const [pattern, build] of RULES) {
    const match = command.match(pattern);
    if (match) return build(match);
  }
  return null;
}

export const HELP_TEXT =
  'Hold the command key and say: delete that, replace a word with another, spell it, new paragraph, undo, ' +
  'read my answer, read the question, next question, question two, check words, formula followed by the maths, ' +
  'how much time is left, where am I, or submit.';
