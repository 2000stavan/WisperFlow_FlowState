import type { LessonSection } from '@lekhak/contracts';
import { normalizeCommand, toNumber } from '../exam/parser';

/**
 * Lesson mode: what the student says while holding the command key. A few fixed commands move around the lesson
 * (English, Hindi, Marathi); anything else is a question about the lesson, answered from the lesson text.
 */
export type LessonCommand =
  | { kind: 'next' | 'previous' | 'repeat' | 'pause' | 'play' | 'faster' | 'slower' | 'start' | 'list' | 'where' | 'help' }
  | { kind: 'section'; number: number }
  | { kind: 'quiz'; whole: boolean }
  | { kind: 'ask'; question: string };

const RULES: Array<[RegExp, LessonCommand['kind']]> = [
  [/^(?:next|next\s+(?:section|part)|go\s+on|अगला|अगला\s+(?:भाग|हिस्सा)|आगे|पुढचा|पुढचा\s+भाग|पुढे)$/iu, 'next'],
  [/^(?:previous|previous\s+(?:section|part)|back|go\s+back|पिछला|पिछला\s+(?:भाग|हिस्सा)|पीछे|मागचा|मागचा\s+भाग|मागे)$/iu, 'previous'],
  [/^(?:repeat|again|repeat\s+(?:that|this|it)|say\s+(?:that|it)\s+again|फिर\s+से|दोबारा|फिर\s+से\s+पढ़ो|पुन्हा|पुन्हा\s+वाचा)$/iu, 'repeat'],
  [/^(?:pause|stop|wait|hold\s+on|रुको|रुकिए|थांबा|थांब)$/iu, 'pause'],
  [/^(?:play|continue|resume|read|go|start\s+reading|keep\s+reading|पढ़ो|पढो|आगे\s+पढ़ो|चालू|वाचा|पुढे\s+वाचा)$/iu, 'play'],
  [/^(?:faster|speak\s+faster|read\s+faster|तेज़|तेज|तेज़\s+पढ़ो|जलद|जलद\s+वाचा)$/iu, 'faster'],
  [/^(?:slower|speak\s+slower|read\s+slower|slow\s+down|धीरे|धीरे\s+पढ़ो|हळू|हळू\s+वाचा)$/iu, 'slower'],
  [/^(?:(?:go\s+to\s+the\s+|from\s+the\s+)?(?:start|beginning)|start\s+again|read\s+from\s+the\s+(?:start|beginning)|शुरू\s+से|सुरुवातीपासून)$/iu, 'start'],
  [/^(?:list(?:\s+the)?\s+sections|(?:what\s+are\s+the\s+)?sections|contents|table\s+of\s+contents|सारे\s+भाग|सभी\s+भाग|सगळे\s+भाग)$/iu, 'list'],
  [/^(?:where\s+am\s+i|which\s+section(?:\s+am\s+i\s+(?:in|on))?|मैं\s+कहाँ\s+हूँ|मैं\s+कहां\s+हूं|मी\s+कुठे\s+आहे)$/iu, 'where'],
  [/^(?:help|what\s+can\s+i\s+say|मदद|मदत)$/iu, 'help'],
];

const SECTION = /^(?:go\s+to\s+)?(?:section|part|भाग)\s+(\S+)(?:\s+(?:पर\s+जाओ|वर\s+जा))?$/iu;

/** "Quiz me": on the section the student is on, or with "whole lesson", on all of it. */
const QUIZ =
  /^(?:quiz\s+me|test\s+me|quiz|quiz\s+me\s+on\s+this(?:\s+section)?|ask\s+me\s+(?:some\s+)?questions|मुझसे\s+सवाल\s+पूछो|मुझसे\s+प्रश्न\s+पूछो|मेरा\s+टेस्ट\s+लो|मेरी\s+परीक्षा\s+लो|क्विज़|क्विज|मला\s+प्रश्न\s+विचारा|माझी\s+परीक्षा\s+घ्या|माझी\s+चाचणी\s+घ्या)$/iu;
const QUIZ_WHOLE =
  /^(?:(?:quiz|test)\s+me\s+on\s+(?:the\s+)?(?:whole|full|entire)\s+lesson|(?:quiz|test)\s+me\s+on\s+everything|पूरे\s+पाठ\s+(?:से|पर)\s+(?:सवाल|प्रश्न)\s+पूछो|पूरे\s+पाठ\s+का\s+टेस्ट\s+लो|पूर्ण\s+धड्यावर\s+प्रश्न\s+विचारा|पूर्ण\s+धड्याची\s+(?:परीक्षा|चाचणी)\s+घ्या)$/iu;

export function parseLessonCommand(text: string): LessonCommand | null {
  const said = normalizeCommand(text);
  if (!said) return null;
  for (const [pattern, kind] of RULES) if (pattern.test(said)) return { kind } as LessonCommand;
  if (QUIZ_WHOLE.test(said)) return { kind: 'quiz', whole: true };
  if (QUIZ.test(said)) return { kind: 'quiz', whole: false };
  const m = said.match(SECTION);
  const n = m ? toNumber(m[1]!) : null;
  if (n) return { kind: 'section', number: n };
  return { kind: 'ask', question: text.trim() };
}

/**
 * During a quiz, what the student says is an answer, except for a few words that move the quiz: skip (or next),
 * repeat, stop the quiz, help. Everything else, "I don't know" included, is the answer.
 */
export type QuizReply = { kind: 'skip' | 'repeat' | 'stop' | 'help' } | { kind: 'answer'; said: string };

const QUIZ_RULES: Array<[RegExp, 'skip' | 'repeat' | 'stop' | 'help']> = [
  [/^(?:skip|pass|next|next\s+question|skip\s+(?:this|the|this\s+question|the\s+question)|अगला|अगला\s+(?:सवाल|प्रश्न)|छोड़ो|छोड़ दो|पुढचा|पुढचा\s+प्रश्न|सोडा)$/iu, 'skip'],
  [/^(?:repeat|again|repeat\s+(?:the|that|this)(?:\s+question)?|say\s+(?:that|it)\s+again|फिर\s+से|दोबारा|सवाल\s+फिर\s+से|पुन्हा|प्रश्न\s+पुन्हा(?:\s+सांगा)?)$/iu, 'repeat'],
  [/^(?:stop|stop\s+(?:the\s+)?quiz|end\s+(?:the\s+)?quiz|quit|finish|रुको|बंद\s+करो|क्विज़?\s+बंद\s+करो|थांबा|बंद\s+करा)$/iu, 'stop'],
  [/^(?:help|what\s+can\s+i\s+say|मदद|मदत)$/iu, 'help'],
];

export function parseQuizReply(text: string): QuizReply | null {
  const said = normalizeCommand(text);
  if (!said) return null;
  for (const [pattern, kind] of QUIZ_RULES) if (pattern.test(said)) return { kind };
  return { kind: 'answer', said: text.trim() };
}

/** The language Lekhak's own words are said in: Hindi and Marathi lessons get Hindi and Marathi; others English. */
export type LessonLang = 'en' | 'hi' | 'mr';
export function lessonLang(language: string): LessonLang {
  return language.startsWith('hi') ? 'hi' : language.startsWith('mr') ? 'mr' : 'en';
}

const WORDS = {
  section: (n: number, of: number) => ({ en: `Section ${n} of ${of}`, hi: `भाग ${n}, ${of} में से`, mr: `भाग ${n}, ${of} पैकी` }),
  sections: (n: number) => ({ en: `${n} ${n === 1 ? 'section' : 'sections'}`, hi: `${n} भाग`, mr: `${n} भाग` }),
  end: () => ({ en: 'End of the lesson.', hi: 'पाठ समाप्त।', mr: 'धडा संपला.' }),
  paused: (n: number) => ({
    en: `Paused at section ${n}. Say "continue" or press Play.`,
    hi: `भाग ${n} पर रुका। आगे पढ़ने के लिए पढ़ो कहिए, या Play दबाइए।`,
    mr: `भाग ${n} वर थांबलो. पुढे ऐकण्यासाठी वाचा म्हणा, किंवा Play दाबा.`,
  }),
  looking: () => ({ en: 'Looking in the lesson…', hi: 'पाठ में देख रहा हूँ…', mr: 'धड्यात पाहत आहे…' }),
  notCaught: () => ({
    en: "I didn't catch that. Hold the key and say it again.",
    hi: 'मैं सुन नहीं पाया। बटन दबाकर फिर से कहिए।',
    mr: 'मला ऐकू आले नाही. बटण दाबून पुन्हा म्हणा.',
  }),
  listening: () => ({ en: 'Listening… let go when you have finished.', hi: 'सुन रहा हूँ… बोलने के बाद बटन छोड़िए।', mr: 'ऐकत आहे… बोलून झाल्यावर बटण सोडा.' }),
  holdDown: () => ({
    en: 'Hold the key down while you speak, then let go.',
    hi: 'बोलते समय बटन दबाए रखिए, फिर छोड़िए।',
    mr: 'बोलताना बटण दाबून ठेवा, मग सोडा.',
  }),
  again: () => ({ en: 'Say "repeat" to hear it again.', hi: 'दोबारा सुनने के लिए फिर से कहिए।', mr: 'पुन्हा ऐकण्यासाठी पुन्हा म्हणा.' }),
  last: () => ({
    en: 'That was the last section. Say "start again", or ask a question.',
    hi: 'यह आखिरी भाग था। शुरू से कहिए, या कोई सवाल पूछिए।',
    mr: 'हा शेवटचा भाग होता. सुरुवातीपासून म्हणा, किंवा प्रश्न विचारा.',
  }),
  first: () => ({ en: 'This is the first section.', hi: 'यह पहला भाग है।', mr: 'हा पहिला भाग आहे.' }),
  quizMaking: () => ({ en: 'Making quiz questions…', hi: 'सवाल बना रहा हूँ…', mr: 'प्रश्न तयार करत आहे…' }),
  quizStart: (n: number, section: number | null) => ({
    en: `Quiz on ${section === null ? 'the whole lesson' : `section ${section}`}: ${n} ${n === 1 ? 'question' : 'questions'}. Hold the key and say your answer. Say "skip", "repeat" or "stop the quiz" at any time.`,
    hi: `${section === null ? 'पूरे पाठ' : `भाग ${section}`} पर ${n} सवाल। बटन दबाकर अपना उत्तर बोलिए। कभी भी अगला, फिर से, या बंद करो कह सकते हैं।`,
    mr: `${section === null ? 'पूर्ण धड्यावर' : `भाग ${section} वर`} ${n} प्रश्न. बटण दाबून तुमचे उत्तर सांगा. कधीही पुढचा, पुन्हा, किंवा थांबा म्हणू शकता.`,
  }),
  quizQuestion: (i: number, n: number) => ({ en: `Question ${i} of ${n}.`, hi: `सवाल ${i}, ${n} में से।`, mr: `प्रश्न ${i}, ${n} पैकी.` }),
  right: () => ({ en: 'Right!', hi: 'सही!', mr: 'बरोबर!' }),
  partly: () => ({ en: 'Partly right.', hi: 'आंशिक रूप से सही।', mr: 'अंशतः बरोबर.' }),
  wrong: () => ({ en: 'Not quite.', hi: 'सही नहीं।', mr: 'बरोबर नाही.' }),
  skipped: () => ({ en: 'Skipped.', hi: 'छोड़ दिया।', mr: 'सोडला.' }),
  lessonSays: () => ({ en: 'The lesson says:', hi: 'पाठ में लिखा है:', mr: 'धड्यात लिहिले आहे:' }),
  checking: () => ({ en: 'Checking your answer…', hi: 'उत्तर जाँच रहा हूँ…', mr: 'उत्तर तपासत आहे…' }),
  score: (right: number, n: number) => ({
    en: `Quiz done. You got ${right} of ${n} right. Say "quiz me" to try again, or "continue" to go on listening.`,
    hi: `क्विज़ पूरा हुआ। ${n} में से ${right} सही। फिर से कोशिश के लिए मुझसे सवाल पूछो कहिए, या सुनने के लिए पढ़ो।`,
    mr: `प्रश्नमंजुषा पूर्ण. ${n} पैकी ${right} बरोबर. पुन्हा प्रयत्नासाठी मला प्रश्न विचारा म्हणा, किंवा ऐकण्यासाठी वाचा.`,
  }),
  quizStopped: () => ({ en: 'Quiz stopped.', hi: 'क्विज़ बंद।', mr: 'प्रश्नमंजुषा थांबवली.' }),
  quizHelp: () => ({
    en: 'Hold the key and say your answer. Or say: skip, repeat the question, or stop the quiz.',
    hi: 'बटन दबाकर उत्तर बोलिए। या कहिए: अगला, फिर से, या बंद करो।',
    mr: 'बटण दाबून उत्तर सांगा. किंवा म्हणा: पुढचा, पुन्हा, किंवा थांबा.',
  }),
} satisfies Record<string, (...args: never[]) => Record<LessonLang, string>>;

/** One of Lekhak's own phrases in the lesson's language. */
export function lessonSay<K extends keyof typeof WORDS>(lang: LessonLang, key: K, ...args: Parameters<(typeof WORDS)[K]>): string {
  return (WORDS[key] as (...a: unknown[]) => Record<LessonLang, string>)(...args)[lang];
}

const STOP: Record<LessonLang, string> = { en: '.', hi: '।', mr: '.' };

/** "Section 2 of 5: Invasions." — what is said before a section is read. */
export function sectionIntro(sections: LessonSection[], index: number, lang: LessonLang = 'en'): string {
  const s = sections[index];
  if (!s) return '';
  return `${lessonSay(lang, 'section', index + 1, sections.length)}${s.heading ? `: ${s.heading}` : ''}${STOP[lang]}`;
}

/** "5 sections. 1: Why the empire grew weak. 2: Invasions. …" */
export function sectionList(sections: LessonSection[], lang: LessonLang = 'en'): string {
  const named = sections.map((s, i) => `${i + 1}: ${(s.heading || s.text.split(/(?<=[.!?।])\s/u)[0]!.slice(0, 60)).replace(/[.!?।:]+$/u, '')}`);
  return `${lessonSay(lang, 'sections', sections.length)}${STOP[lang]} ${named.join(`${STOP[lang]} `)}${STOP[lang]}`;
}

/** Splits text into pieces short enough for one spoken request, at sentence ends where possible. */
export function speechChunks(text: string, max = 1200): string[] {
  const sentences = text.split(/(?<=[.!?।])\s+/u).filter(Boolean);
  const out: string[] = [];
  let current = '';
  for (const s of sentences) {
    if (current && (current + ' ' + s).length > max) {
      out.push(current);
      current = s;
    } else current = current ? `${current} ${s}` : s;
    while (current.length > max) {
      out.push(current.slice(0, max));
      current = current.slice(max);
    }
  }
  if (current) out.push(current);
  return out;
}

export const LESSON_HELP =
  'Hold the space bar, or the hold button, and say: next, previous, repeat, pause, continue, faster, slower, section two, ' +
  'list the sections, where am I, or start again. Say "quiz me" for a few questions on this section, or "quiz me on the whole lesson". ' +
  'Or ask any question about the lesson, like: what does this word mean?';

/** A warning when the text's script doesn't fit the language chosen (seen: English text saved as Hindi, so no
 *  student could get a translation into Hindi). Only English uses the Latin alphabet among our languages. */
export function languageMismatch(text: string, language: string): string | null {
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  const indic = (text.match(/[\u0900-\u0DFF]/g) ?? []).length;
  if (latin + indic < 40) return null;
  const english = language.startsWith('en');
  if (!english && latin / (latin + indic) > 0.8) {
    return 'This text looks like English. Choose English here: students can still choose Hindi or another language to listen in.';
  }
  if (english && indic / (latin + indic) > 0.5) return "This text doesn't look like English. Choose the language it is written in.";
  return null;
}
