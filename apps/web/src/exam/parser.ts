import type { EditAction } from '@lekhak/contracts';

/**
 * Fixed rules for spoken commands (English and Hindi). They run instantly and offline.
 * Anything they don't recognise goes to the AI fallback on the server, which is held
 * to the same EditAction contract.
 */

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8,
  ninth: 9, tenth: 10, to: 2, too: 2, for: 4, won: 1,
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
  पहला: 1, पहले: 1, दूसरा: 2, दूसरे: 2, तीसरा: 3, तीसरे: 3, चौथा: 4, चौथे: 4, पांचवां: 5, पाँचवाँ: 5,
  // Marathi (A3): दोन, पाच, सहा, नऊ, दहा differ from Hindi; पहिला, दुसरा, तिसरा are the ordinals
  दोन: 2, पाच: 5, सहा: 6, नऊ: 9, दहा: 10, पहिला: 1, पहिले: 1, पहिल्या: 1, दुसरा: 2, दुसरे: 2, दुसऱ्या: 2, तिसरा: 3, तिसरे: 3, तिसऱ्या: 3,
};

/** "3", "३", "three", "third", "तीसरा" → 3. Also the usual mishearings ("to", "for"). */
export function toNumber(word: string): number | null {
  const digits = word.replace(/[०-९]/gu, (d) => String(d.charCodeAt(0) - 0x966));
  const n = Number(digits);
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

/** Builds an action from a spoken number, or gives up (null: the AI fallback tries). */
const numbered = (word: string | undefined, build: (n: number) => ActionBody) => {
  const n = word ? toNumber(word) : null;
  return n ? act(build(n)) : null;
};

const GO = String.raw`(?:go\s+(?:to|back\s+to)|goto|jump\s+to|move\s+to|take\s+me\s+to)`;
const READ_HI = '(?:पढ़ो|पढो|पढ़िए|सुनाओ)';
const GO_HI = '(?:पर\\s+|में\\s+)?(?:जाओ|चलो|जाइए)';
const DELETE_HI = '(?:हटाओ|हटा\\s+दो|मिटाओ|डिलीट\\s+करो)';
const PARA_HI = '(?:पैराग्राफ|पैरा|अनुच्छेद)';
const hi = (pattern: string) => new RegExp(`^${pattern}$`, 'u');
const mr = hi;
const DELETE_MR = '(?:काढा|पुसा|काढून\\s+टाका|डिलीट\\s+करा)';

const BOX_HI = '(?:बॉक्स|डिब्बा)';

/** "b", "bee", "बी", "2", "two", "दो" → "B" (survey S1). */
const OPTION_WORDS: Record<string, string> = {
  a: 'A', ay: 'A', ए: 'A', b: 'B', bee: 'B', be: 'B', बी: 'B', c: 'C', see: 'C', sea: 'C', सी: 'C', d: 'D', dee: 'D', डी: 'D',
  e: 'E', ई: 'E', f: 'F', एफ: 'F', g: 'G', जी: 'G', h: 'H', एच: 'H',
};
function optionLetter(word: string): string | null {
  const w = word.toLowerCase();
  if (OPTION_WORDS[w]) return OPTION_WORDS[w]!;
  const n = toNumber(w);
  return n && n <= 8 ? String.fromCharCode(64 + n) : null;
}
const choose = (word: string | undefined) => {
  const letter = word ? optionLetter(word) : null;
  return letter ? act({ action: 'choose', option: letter }) : null;
};

const OPT = String.raw`([a-h]|ay|bee|be|see|sea|dee|[1-8]|one|two|three|four|five|six|seven|eight|first|second|third|fourth|ए|बी|सी|डी|ई|एफ|जी|एच|एक|दो|तीन|चार|दोन|पाच|पांच|[१-८])`;

const RULES: Rule[] = [
  // Multiple choice (survey S1): before the other rules, so "option two" isn't read as something else
  [new RegExp(String.raw`^(?:(?:my\s+)?answer(?:\s+is)?|option|choose|choice|select|pick|tick)\s+(?:option\s+|letter\s+)?${OPT}$`, 'iu'), (m) => choose(m[1])],
  [new RegExp(String.raw`^change\s+(?:my\s+)?(?:answer\s+|choice\s+)?to\s+(?:option\s+)?${OPT}$`, 'iu'), (m) => choose(m[1])],
  [new RegExp(String.raw`^(?:उत्तर|विकल्प|ऑप्शन|पर्याय)\s+${OPT}(?:\s+(?:है|चुनो|आहे|निवडा))?$`, 'u'), (m) => choose(m[1])],
  [/^(?:which|what)\s+questions?\s+(?:are\s+|is\s+|have\s+i\s+)?(?:still\s+)?(?:unanswered|left|not\s+answered|empty)(?:\s+yet)?$|^unanswered(?:\s+questions)?$/iu, () =>
    act({ action: 'unanswered' })],
  [/^(?:कौन\s+से|कौनसे)\s+(?:प्रश्न|सवाल)\s+(?:बाकी|छूटे|खाली)(?:\s+हैं)?$/u, () => act({ action: 'unanswered' })],
  [/^कोणते\s+प्रश्न\s+(?:बाकी|राहिले|रिकामे)(?:\s+आहेत)?$/u, () => act({ action: 'unanswered' })],
  // Diagrams (Phase 9): before the delete rules, so "remove box Sun" is a diagram command
  [/^(?:add|draw|make|put)\s+(?:a\s+)?box\s+(?:called\s+|named\s+|for\s+|saying\s+)?(.+)$/iu, (m) => act({ action: 'diagram', op: 'add_box', label: m[1]! })],
  [/^(?:add\s+|draw\s+)?(?:an\s+)?arrow\s+(?:from\s+(.+?)\s+)?to\s+(.+?)(?:\s+(?:labelled|labeled|saying|marked|called)\s+(.+))?$/iu, (m) =>
    act({ action: 'diagram', op: 'arrow', from: m[1] ?? null, to: m[2]!, via: m[3] ?? null })],
  [/^(?:remove|delete|erase)\s+(?:the\s+)?box\s+(?:called\s+|named\s+)?(.+)$/iu, (m) => act({ action: 'diagram', op: 'remove_box', label: m[1]! })],
  [/^(?:new|start\s+a|start\s+(?:a\s+)?new|draw\s+a)\s+diagram$/iu, () => act({ action: 'diagram', op: 'new' })],
  [/^(?:read|describe)\s+(?:me\s+)?(?:the\s+|my\s+|this\s+)?diagram$/iu, () => act({ action: 'diagram', op: 'read' })],
  [hi(`${BOX_HI}\\s+(?:जोड़ो|जोडो|बनाओ)\\s+(.+)`), (m) => act({ action: 'diagram', op: 'add_box', label: m[1]! })],
  [hi(`(.+?)\\s+(?:का|के)\\s+${BOX_HI}\\s+(?:जोड़ो|जोडो|बनाओ)`), (m) => act({ action: 'diagram', op: 'add_box', label: m[1]! })],
  [hi('(.+?)\\s+से\\s+(.+?)\\s+(?:तक\\s+)?(?:तीर|ऐरो)(?:\\s+(?:बनाओ|जोड़ो|जोडो))?'), (m) =>
    act({ action: 'diagram', op: 'arrow', from: m[1]!, to: m[2]!, via: null })],
  [hi('(?:चित्र|आरेख|डायग्राम)\\s+(?:पढ़ो|पढो)'), () => act({ action: 'diagram', op: 'read' })],

  // Saying a sentence again (survey S3): before the delete rules, so "rewrite sentence 2" isn't misread
  [/^(?:rewrite|redo|re-?dictate|re-?write|say\s+again)\s+(?:the\s+)?sentence\s+(?:number\s+)?(\S+)$/iu, (m) =>
    /^(?:this|that)$/i.test(m[1]!)
      ? act({ action: 'rewrite', target: { kind: 'sentence', ref: 'this' } })
      : /^last$/i.test(m[1]!)
        ? act({ action: 'rewrite', target: { kind: 'sentence', ref: 'last' } })
        : numbered(m[1], (n) => ({ action: 'rewrite', target: { kind: 'sentence', ref: String(n) } }))],
  [/^(?:rewrite|redo|re-?dictate)\s+(?:this|that|it)(?:\s+sentence)?$|^(?:rewrite|redo)\s+(?:the\s+)?(?:last|current)\s+sentence$/iu, (m) =>
    act({ action: 'rewrite', target: { kind: 'sentence', ref: /\blast\b/i.test(m[0]) ? 'last' : 'this' } })],
  [hi('वाक्य\\s+(?:नंबर\\s+|संख्या\\s+)?(\\S+)\\s+(?:फिर\\s+से|दोबारा)\\s+(?:लिखो|बोलूँगा|बोलूंगी|लिखना\\s+है)'), (m) =>
    numbered(m[1], (n) => ({ action: 'rewrite', target: { kind: 'sentence', ref: String(n) } }))],
  [hi('(?:यह|ये|इस)\\s+वाक्य\\s+(?:को\\s+)?(?:फिर\\s+से|दोबारा)\\s+लिखो'), () => act({ action: 'rewrite', target: { kind: 'sentence', ref: 'this' } })],
  [mr('वाक्य\\s+(?:क्रमांक\\s+)?(\\S+)\\s+पुन्हा\\s+(?:लिहा|सांगतो|सांगते)'), (m) =>
    numbered(m[1], (n) => ({ action: 'rewrite', target: { kind: 'sentence', ref: String(n) } }))],
  [mr('(?:हे|हा)\\s+वाक्य\\s+पुन्हा\\s+लिहा'), () => act({ action: 'rewrite', target: { kind: 'sentence', ref: 'this' } })],
  // Eyes-free review (survey S2)
  [/^(?:read|list|tell\s+me)\s+(?:the\s+|my\s+)?(?:flagged|unsure|doubtful|marked)\s+words$|^which\s+words\s+(?:are|might\s+be)\s+(?:wrong|unsure|flagged)$/iu, () =>
    act({ action: 'read_flagged' })],
  [/^skim(?:\s+(?:my|the|this))?(?:\s+answer)?$|^(?:quick|short)\s+(?:overview|summary)$/iu, () => act({ action: 'skim' })],
  [/^(?:संदिग्ध|शक\s+वाले|गलत)\s+शब्द\s+(?:पढ़ो|पढो|बताओ)$/u, () => act({ action: 'read_flagged' })],
  [/^(?:उत्तर\s+)?(?:झलक|सरसरी\s+नज़र|सरसरी\s+नजर)(?:\s+(?:दो|दिखाओ|सुनाओ))?$/u, () => act({ action: 'skim' })],
  [/^(?:शंका\s+असलेले|संशयित|चुकीचे)\s+शब्द\s+(?:वाचा|सांगा)$/u, () => act({ action: 'read_flagged' })],
  [/^(?:उत्तराची\s+)?(?:झलक|थोडक्यात)(?:\s+(?:वाचा|सांगा))?$/u, () => act({ action: 'skim' })],

  // Editing
  [/^(?:replaced?|changed?)\s+(.+?)\s+(?:with|to|by)\s+(.+)$/iu, (m) => act({ action: 'replace', find: m[1]!, replaceWith: m[2]! })],
  [/^(?:delete|remove|erase)\s+paragraph\s+(?:number\s+)?(\S+)$/iu, (m) => numbered(m[1], (n) => ({ action: 'delete', target: { kind: 'paragraph', ref: String(n) } }))],
  [/^(?:delete|remove|erase)\s+(?:the\s+)?(\S+)\s+paragraph$/iu, (m) =>
    /^(?:last|this|that)$/i.test(m[1]!)
      ? act({ action: 'delete', target: { kind: 'paragraph', ref: m[1]!.toLowerCase() === 'last' ? 'last' : 'this' } })
      : numbered(m[1], (n) => ({ action: 'delete', target: { kind: 'paragraph', ref: String(n) } }))],
  [/^(?:delete|remove|erase)\s+paragraph$/iu, () => act({ action: 'delete', target: { kind: 'paragraph', ref: 'this' } })],
  [/^(?:delete|remove|erase)\s+sentence\s+(?:number\s+)?(\S+)$/iu, (m) => numbered(m[1], (n) => ({ action: 'delete', target: { kind: 'sentence', ref: String(n) } }))],
  [/^(?:delete|remove|erase)\s+(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+sentence$/iu, (m) =>
    numbered(m[1], (n) => ({ action: 'delete', target: { kind: 'sentence', ref: String(n) } }))],
  // "delete that" / "delete this sentence": the sentence at the cursor. "delete the last sentence": the last one.
  [/^(?:delete|remove|erase|scratch)(?:\s+(?:that|this|it))?(?:\s+(?:the\s+)?last)?(?:\s+(?:sentence|line))?$/iu, (m) =>
    act({ action: 'delete', target: { kind: 'sentence', ref: /\blast\b/i.test(m[0]) ? 'last' : 'this' } })],
  [/^(?:new|next)\s+(?:paragraph|para)$/iu, () => act({ action: 'new_paragraph' })],
  [/^undo(?:\s+that)?$/iu, () => act({ action: 'undo' })],
  [/^spell(?:\s+it)?\s+(.+)$/iu, (m) => {
    const letters = joinLetters(m[1]!);
    return letters ? act({ action: 'spell', letters }) : null;
  }],
  // Survey S7: before "formula …", which would write "in parts" as maths.
  [/^(?:(?:explore|step\s+through|go\s+through)\s+(?:the\s+|this\s+|my\s+)?(?:formula|equation)|(?:read\s+)?(?:the\s+|this\s+)?(?:formula|equation)\s+(?:in\s+parts|by\s+parts|part\s+by\s+part))$/iu,
    () => act({ action: 'explore_formula' })],
  [/^(?:सूत्र|फ़ॉर्मूला|फॉर्मूला)\s+(?:भागों|हिस्सों|टुकड़ों)\s+में\s+(?:पढ़ो|पढो|सुनाओ)$/u, () => act({ action: 'explore_formula' })],
  [/^(?:सूत्र|फॉर्म्युला)\s+(?:भागांमध्ये|भागशः|तुकड्यांमध्ये)\s+(?:वाचा|सांगा)$/u, () => act({ action: 'explore_formula' })],
  [/^(?:write\s+)?(?:a\s+)?(?:formula|equation)\s+(.+)$/iu, (m) => act({ action: 'write_formula', spoken: m[1]! })],

  // Moving around the answer (Phase 4)
  [new RegExp(String.raw`^${GO}\s+(?:the\s+)?(start|beginning|top)(?:\s+of\s+(?:the\s+|my\s+)?answer)?$`, 'iu'), () => act({ action: 'go_to', place: 'start' })],
  [new RegExp(String.raw`^${GO}\s+(?:the\s+)?(end|bottom)(?:\s+of\s+(?:the\s+|my\s+)?answer)?$`, 'iu'), () => act({ action: 'go_to', place: 'end' })],
  [new RegExp(String.raw`^(?:${GO}\s+(?:the\s+)?)?(next|previous)\s+(?:sentence|line)$`, 'iu'), (m) => act({ action: 'go_to', place: m[1]!.toLowerCase() as 'next' | 'previous' })],
  [/^(?:go\s+)?(?:back|up)\s+(?:a|one)\s+sentence$/iu, () => act({ action: 'go_to', place: 'previous' })],
  [/^(?:go\s+)?(?:forward|down)\s+(?:a|one)\s+sentence$/iu, () => act({ action: 'go_to', place: 'next' })],
  [new RegExp(String.raw`^${GO}\s+paragraph\s+(?:number\s+)?(\S+)(?:\s+sentence\s+(?:number\s+)?(\S+))?$`, 'iu'), (m) => {
    const p = toNumber(m[1]!);
    if (!p) return null;
    if (!m[2]) return act({ action: 'go_to_paragraph', number: p });
    return numbered(m[2], (n) => ({ action: 'go_to_sentence', number: n, paragraph: p }));
  }],
  [new RegExp(String.raw`^${GO}\s+sentence\s+(?:number\s+)?(\S+)(?:\s+(?:of|in)\s+paragraph\s+(\S+))?$`, 'iu'), (m) => {
    const p = m[2] ? toNumber(m[2]) : null;
    if (m[2] && !p) return null;
    return numbered(m[1], (n) => ({ action: 'go_to_sentence', number: n, ...(p ? { paragraph: p } : {}) }));
  }],
  [/^read\s+(?:on|from\s+here|from\s+the\s+cursor)$|^(?:continue|keep)\s+reading$/iu, () => act({ action: 'read_from_here' })],
  [/^(?:insert|write|add|continue)\s+(?:after\s+(?:this|that|it|here)|here)$/iu, () => act({ action: 'insert_after_this' })],
  [/^move\s+(?:this\s+|that\s+|the\s+)?(?:sentence\s+|line\s+|it\s+)?(up|down)$/iu, (m) => act({ action: 'move_sentence', direction: m[1]!.toLowerCase() as 'up' | 'down' })],

  // Reading back
  [/^read\s+(?:me\s+)?(?:my\s+|the\s+)?(?:whole\s+|full\s+)?answer$/iu, () => act({ action: 'read', target: { kind: 'answer' } })],
  [/^read\s+(?:me\s+)?(?:my\s+|the\s+)?last\s+(?:line|sentence)$/iu, () => act({ action: 'read', target: { kind: 'sentence', ref: 'last' } })],
  [/^read\s+(?:me\s+)?(?:my\s+|the\s+)?last\s+paragraph$/iu, () => act({ action: 'read', target: { kind: 'paragraph', ref: 'last' } })],
  [/^read\s+(?:me\s+)?(?:this\s+|the\s+current\s+|current\s+)?(?:sentence|line)$|^read\s+(?:it|that)(?:\s+again)?$/iu, () => act({ action: 'read', target: { kind: 'sentence', ref: 'this' } })],
  [/^read\s+(?:me\s+)?(?:my\s+|this\s+|the\s+current\s+|current\s+|the\s+)?paragraph$/iu, () => act({ action: 'read', target: { kind: 'paragraph', ref: 'this' } })],
  [/^read\s+(?:me\s+)?sentence\s+(?:number\s+)?(\S+)$/iu, (m) => numbered(m[1], (n) => ({ action: 'read', target: { kind: 'sentence', ref: String(n) } }))],
  [/^read\s+(?:me\s+)?paragraph\s+(?:number\s+)?(\S+)$/iu, (m) => numbered(m[1], (n) => ({ action: 'read', target: { kind: 'paragraph', ref: String(n) } }))],
  [/^check(?:\s+(?:my|the))?(?:\s+unsure)?\s+words$|^check\s+unsure(?:\s+words)?$/iu, () => act({ action: 'check_unsure' })],

  // Voice settings (Phase 4)
  [/^(?:speak|talk|read)\s+(?:a\s+(?:bit|little)\s+)?(faster|quicker|slower)$|^(faster|quicker|slower)(?:\s+please)?$/iu, (m) =>
    act({ action: 'set_voice', change: /slower/i.test(m[0]) ? 'slower' : 'faster' })],
  [/^(?:normal|reset(?:\s+the)?)\s+(?:speed|pace)$|^speak\s+(?:at\s+)?normal\s+speed$/iu, () => act({ action: 'set_voice', change: 'reset_speed' })],
  [/^(?:change|next|different|another|switch)\s+(?:the\s+)?voice$|^(?:use\s+)?(?:a\s+)?(?:different|another)\s+voice$/iu, () => act({ action: 'set_voice', change: 'next_voice' })],
  [/^(?:be\s+)?(?:brief|shorter)$|^less\s+detail$|^(?:say|speak|talk)\s+less$/iu, () => act({ action: 'set_voice', change: 'brief' })],
  [/^(?:more|full)\s+detail$|^(?:be\s+)?detailed$|^(?:say|speak|talk)\s+more$/iu, () => act({ action: 'set_voice', change: 'detailed' })],
  [/^normal\s+(?:detail|verbosity)$/iu, () => act({ action: 'set_voice', change: 'normal' })],

  // The paper and the clock
  // "Repeat that" repeats what Lekhak last said (handled by the exam page, see repeatRequest); this is the question.
  [/^(?:read|repeat)(?:\s+the)?\s+question$/iu, () => act({ action: 'read_question' })],
  [/^(?:go\s+to\s+|read\s+)?question\s+(?:number\s+)?(\S+)$/iu, (m) => {
    const n = toNumber(m[1]!);
    return n ? act({ action: 'go_to_question', number: n }) : null;
  }],
  [/^next(?:\s+question)?$/iu, () => act({ action: 'next_question' })],
  [/^(?:previous|go\s+back|back)(?:\s+question)?$/iu, () => act({ action: 'previous_question' })],
  // "go to the next question", "move on to the next question", "skip this question", "go back to the previous one":
  // instant and offline, not via the AI fallback
  // (A bare "skip" is the practice tour's "move on"; "the last question" could mean the final one: neither is here.)
  [/^(?:(?:please\s+)?(?:go|move|skip|jump|take\s+me)(?:\s+on)?\s+to\s+(?:the\s+)?next(?:\s+(?:question|one|q))?|next\s+q|skip\s+(?:this\s+|the\s+)?question)$/iu, () =>
    act({ action: 'next_question' })],
  [/^(?:(?:please\s+)?(?:go|move|jump|take\s+me)(?:\s+back)?\s+to\s+(?:the\s+)?(?:previous|earlier)(?:\s+(?:question|one|q))?|previous\s+q|go\s+back\s+(?:a|one)\s+question)$/iu, () =>
    act({ action: 'previous_question' })],
  [/^(?:अगले|अगला)\s+(?:प्रश्न|सवाल)\s+(?:पर\s+)?(?:जाओ|चलो|जाइए)$/u, () => act({ action: 'next_question' })],
  [/^(?:पिछले|पिछला)\s+(?:प्रश्न|सवाल)\s+(?:पर\s+)?(?:जाओ|चलो|जाइए)$/u, () => act({ action: 'previous_question' })],
  [/^(?:पुढच्या|पुढील)\s+प्रश्नावर\s+जा$/u, () => act({ action: 'next_question' })],
  [/^(?:मागच्या|मागील)\s+प्रश्नावर\s+जा$/u, () => act({ action: 'previous_question' })],
  [/^where\s+am\s+i$/iu, () => act({ action: 'where_am_i' })],
  [/^(?:how\s+much\s+)?time(?:\s+is)?(?:\s+left|\s+remaining)?$|^how\s+much\s+time(?:\s+is)?\s+left$/iu, () => act({ action: 'time_left' })],
  [/^(?:help|what\s+can\s+i\s+say|commands)$/iu, () => act({ action: 'help' })],
  [/^(?:how\s+many\s+words(?:\s+(?:have\s+i\s+(?:written|got)|is\s+(?:it|this|my\s+answer)|so\s+far|in\s+(?:this|my)\s+answer))?|word\s+count|count\s+(?:the\s+|my\s+)?words)$/iu, () => act({ action: 'word_count' })],
  [/^(?:read|list)\s+(?:me\s+)?(?:all|every|all\s+the)\s+questions?$|^read\s+(?:me\s+)?the\s+(?:whole\s+)?paper$|^what\s+are\s+the\s+questions$/iu, () => act({ action: 'read_all_questions' })],

  // Finishing
  [/^submit(?:\s+(?:my\s+)?(?:answers?|paper|exam))?$/iu, () => act({ action: 'submit' })],
  [/^(?:yes|yeah|yep|confirm|yes\s+submit|haan|हाँ|हां|जी\s+हाँ)$/iu, () => act({ action: 'confirm' })],
  [/^(?:no|cancel|stop|नहीं)$/iu, () => act({ action: 'cancel' })],

  // Hindi
  [/^(?:आखिरी|आख़िरी|पिछला|अंतिम)\s+(?:वाक्य|लाइन)\s+(?:हटाओ|हटा\s+दो|मिटाओ|डिलीट\s+करो)$/u, () => act({ action: 'delete', target: { kind: 'sentence', ref: 'last' } })],
  [hi(`(?:यह|ये|इस)\\s+वाक्य\\s+(?:को\\s+)?${DELETE_HI}`), () => act({ action: 'delete', target: { kind: 'sentence', ref: 'this' } })],
  [hi(`वाक्य\\s+(?:नंबर\\s+|संख्या\\s+)?(\\S+)\\s+(?:को\\s+)?${DELETE_HI}`), (m) => numbered(m[1], (n) => ({ action: 'delete', target: { kind: 'sentence', ref: String(n) } }))],
  [hi(`(?:यह|ये|इस)\\s+${PARA_HI}\\s+(?:को\\s+)?${DELETE_HI}`), () => act({ action: 'delete', target: { kind: 'paragraph', ref: 'this' } })],
  [hi(`${PARA_HI}\\s+(?:नंबर\\s+|संख्या\\s+)?(\\S+)\\s+(?:को\\s+)?${DELETE_HI}`), (m) => numbered(m[1], (n) => ({ action: 'delete', target: { kind: 'paragraph', ref: String(n) } }))],
  [/^(?:अगला|अगले)\s+(?:प्रश्न|सवाल)$/u, () => act({ action: 'next_question' })],
  [/^पिछला\s+(?:प्रश्न|सवाल)$/u, () => act({ action: 'previous_question' })],
  [/^(?:उत्तर|जवाब)\s+(?:पढ़ो|पढो)$/u, () => act({ action: 'read', target: { kind: 'answer' } })],
  [/^(?:प्रश्न|सवाल)\s+(?:पढ़ो|पढो|दोहराओ)$/u, () => act({ action: 'read_question' })],
  [/^नया\s+(?:पैराग्राफ|अनुच्छेद)$/u, () => act({ action: 'new_paragraph' })],
  [/^(?:कितना\s+)?समय\s+(?:कितना\s+)?बचा(?:\s+है)?$/u, () => act({ action: 'time_left' })],
  [/^(?:मदद|सहायता)$/u, () => act({ action: 'help' })],
  [/^(?:कितने\s+शब्द(?:\s+(?:हुए|हो\s+गए|लिखे))?|शब्द\s+गिनो)$/u, () => act({ action: 'word_count' })],
  [/^(?:सारे|सभी|सब)\s+(?:प्रश्न|सवाल)\s+(?:पढ़ो|पढो|सुनाओ)$/u, () => act({ action: 'read_all_questions' })],
  [/^(?:जमा\s+करो|सबमिट\s+करो|सबमिट)$/u, () => act({ action: 'submit' })],
  [/^(?:वापस\s+करो|अनडू)$/u, () => act({ action: 'undo' })],
  // Hindi: the cursor
  [hi(`(?:शुरू|शुरुआत|शुरूआत|आरंभ)\\s+${GO_HI}`), () => act({ action: 'go_to', place: 'start' })],
  [hi(`(?:अंत|आखिर|आख़िर|आखिरी)\\s+${GO_HI}`), () => act({ action: 'go_to', place: 'end' })],
  [hi(`(?:अगला\\s+वाक्य|अगले\\s+वाक्य\\s+${GO_HI})`), () => act({ action: 'go_to', place: 'next' })],
  [hi(`(?:पिछला\\s+वाक्य|पिछले\\s+वाक्य\\s+${GO_HI})`), () => act({ action: 'go_to', place: 'previous' })],
  [hi(`वाक्य\\s+(?:नंबर\\s+|संख्या\\s+)?(\\S+)\\s+${GO_HI}`), (m) => numbered(m[1], (n) => ({ action: 'go_to_sentence', number: n }))],
  [hi(`${PARA_HI}\\s+(?:नंबर\\s+|संख्या\\s+)?(\\S+)\\s+${GO_HI}`), (m) => numbered(m[1], (n) => ({ action: 'go_to_paragraph', number: n }))],
  [hi(`(?:यहाँ|यहां)\\s+से\\s+${READ_HI}`), () => act({ action: 'read_from_here' })],
  [hi(`(?:यह|ये)\\s+वाक्य\\s+${READ_HI}`), () => act({ action: 'read', target: { kind: 'sentence', ref: 'this' } })],
  [hi(`(?:यह|ये)\\s+${PARA_HI}\\s+${READ_HI}`), () => act({ action: 'read', target: { kind: 'paragraph', ref: 'this' } })],
  [hi(`वाक्य\\s+(?:नंबर\\s+|संख्या\\s+)?(\\S+)\\s+${READ_HI}`), (m) => numbered(m[1], (n) => ({ action: 'read', target: { kind: 'sentence', ref: String(n) } }))],
  [hi(`${PARA_HI}\\s+(?:नंबर\\s+|संख्या\\s+)?(\\S+)\\s+${READ_HI}`), (m) => numbered(m[1], (n) => ({ action: 'read', target: { kind: 'paragraph', ref: String(n) } }))],
  [hi('(?:इसके|इस\\s+वाक्य\\s+के)\\s+बाद\\s+(?:लिखो|जोड़ो|जोडो|लिखना\\s+है)'), () => act({ action: 'insert_after_this' })],
  [hi('(?:(?:यह|ये|इस)\\s+)?(?:वाक्य\\s+)?(?:को\\s+)?(ऊपर|नीचे)\\s+(?:करो|ले\\s+जाओ|खिसकाओ|कर\\s+दो)'), (m) =>
    act({ action: 'move_sentence', direction: m[1] === 'ऊपर' ? 'up' : 'down' })],
  // Marathi (audit A3): the same everyday commands, so Marathi-medium students don't depend on the AI fallback
  [/^(.+?)\s+(?:च्या\s+)?ऐवजी\s+(.+?)\s+(?:लिहा|टाका|ठेवा)$/u, (m) => act({ action: 'replace', find: m[1]!, replaceWith: m[2]! })],
  [mr(`(?:हे|हा|या)\\s+वाक्य\\s+${DELETE_MR}`), () => act({ action: 'delete', target: { kind: 'sentence', ref: 'this' } })],
  [mr(`(?:शेवटचे|शेवटचा|मागचे)\\s+वाक्य\\s+${DELETE_MR}`), () => act({ action: 'delete', target: { kind: 'sentence', ref: 'last' } })],
  [mr(`वाक्य\\s+(?:क्रमांक\\s+)?(\\S+)\\s+${DELETE_MR}`), (m) => numbered(m[1], (n) => ({ action: 'delete', target: { kind: 'sentence', ref: String(n) } }))],
  [mr(`(?:हा|हे)\\s+परिच्छेद\\s+${DELETE_MR}`), () => act({ action: 'delete', target: { kind: 'paragraph', ref: 'this' } })],
  [/^नवीन\s+परिच्छेद$/u, () => act({ action: 'new_paragraph' })],
  [/^(?:पूर्ववत\s+करा|अनडू\s+करा)$/u, () => act({ action: 'undo' })],
  [/^(?:पुढचा|पुढील)\s+प्रश्न$/u, () => act({ action: 'next_question' })],
  [/^(?:मागचा|मागील)\s+प्रश्न$/u, () => act({ action: 'previous_question' })],
  [mr('प्रश्न\\s+(?:क्रमांक\\s+)?(\\S+)\\s+(?:वर\\s+)?(?:जा|उघडा)'), (m) => numbered(m[1], (n) => ({ action: 'go_to_question', number: n }))],
  [/^(?:माझे\s+)?उत्तर\s+(?:वाचा|वाचून\s+दाखवा)$/u, () => act({ action: 'read', target: { kind: 'answer' } })],
  [/^प्रश्न\s+(?:पुन्हा\s+)?(?:वाचा|वाचून\s+दाखवा)$/u, () => act({ action: 'read_question' })],
  [/^(?:किती\s+)?वेळ\s+(?:किती\s+)?(?:बाकी|उरला|शिल्लक)(?:\s+आहे)?$/u, () => act({ action: 'time_left' })],
  [/^(?:सबमिट|जमा)\s+करा$/u, () => act({ action: 'submit' })],
  [/^(?:होय|हो)$/u, () => act({ action: 'confirm' })],
  [/^(?:नाही|रद्द\s+करा)$/u, () => act({ action: 'cancel' })],
  [mr('वाक्य\\s+(?:क्रमांक\\s+)?(\\S+)\\s+(?:वर\\s+)?जा'), (m) => numbered(m[1], (n) => ({ action: 'go_to_sentence', number: n }))],
  [/^(?:सुरुवातीला|सुरुवातीस)\s+जा$/u, () => act({ action: 'go_to', place: 'start' })],
  [/^(?:शेवटी|शेवटाला)\s+जा$/u, () => act({ action: 'go_to', place: 'end' })],
  [/^(?:पुढचे|पुढील)\s+वाक्य$/u, () => act({ action: 'go_to', place: 'next' })],
  [/^(?:मागचे|मागील)\s+वाक्य$/u, () => act({ action: 'go_to', place: 'previous' })],
  [/^(?:मी\s+कुठे\s+आहे|मी\s+कुठे)$/u, () => act({ action: 'where_am_i' })],
  [/^(?:मदत|मदत\s+करा)$/u, () => act({ action: 'help' })],
  [/^(?:किती\s+शब्द(?:\s+(?:झाले|लिहिले))?|शब्द\s+मोजा)$/u, () => act({ action: 'word_count' })],
  [/^(?:सगळे|सर्व)\s+प्रश्न\s+(?:वाचा|वाचून\s+दाखवा)$/u, () => act({ action: 'read_all_questions' })],
  [mr(`(?:बॉक्स|डबा)\\s+(?:जोडा|बनवा)\\s+(.+)`), (m) => act({ action: 'diagram', op: 'add_box', label: m[1]! })],
  // Hindi: voice settings
  [hi('(?:तेज़|तेज|जल्दी)\\s+(?:बोलो|पढ़ो|पढो|बोलिए)'), () => act({ action: 'set_voice', change: 'faster' })],
  [hi('(?:धीरे|धीमे|धीमा)\\s+(?:बोलो|पढ़ो|पढो|बोलिए)'), () => act({ action: 'set_voice', change: 'slower' })],
  [hi('(?:सामान्य|नॉर्मल)\\s+(?:गति|स्पीड)'), () => act({ action: 'set_voice', change: 'reset_speed' })],
  [hi('(?:आवाज़|आवाज)\\s+बदलो'), () => act({ action: 'set_voice', change: 'next_voice' })],
  [hi('(?:कम|संक्षेप\\s+में)\\s+(?:बोलो|बताओ)'), () => act({ action: 'set_voice', change: 'brief' })],
  [hi('(?:ज़्यादा|ज्यादा|विस्तार\\s+से)\\s+(?:बोलो|बताओ)'), () => act({ action: 'set_voice', change: 'detailed' })],
];

/** "Repeat that", "say that again", "what did you say" (and Hindi, Marathi): repeat Lekhak's last words (A6). */
export function repeatRequest(text: string): boolean {
  return /^(?:repeat(?:\s+(?:that|it|please))?|say\s+(?:that|it)\s+again|what\s+did\s+you\s+say|pardon|sorry\s+what|फिर\s+से\s+(?:बोलो|बोलिए|कहो)|दोबारा\s+(?:बोलो|बोलिए|कहो)|पुन्हा\s+(?:सांगा|बोला))$/iu.test(normalizeCommand(text));
}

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
  'read my answer, skim, read the question, read all questions, how many words, repeat that, next question, question two, check words, read flagged words, ' +
  'rewrite sentence two, answer B on a multiple-choice question, which questions are unanswered, formula followed by the maths, ' +
  'explore formula (then next, previous, inside, out, stop), ' +
  'how much time is left, where am I, or submit. To move around: go to sentence two, go to paragraph one, ' +
  'next sentence, previous sentence, go to the start or end, read from here, insert after this, ' +
  'move this sentence up or down, delete sentence three. Say speak faster, slower, change voice, or be brief.';
