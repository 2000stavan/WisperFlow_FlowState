import type { LessonSection } from '@lekhak/contracts';
import { normalizeCommand, toNumber } from '../exam/parser';

/**
 * Lesson mode: what the student says while holding the command key. A few fixed commands move around the lesson
 * (English, Hindi, Marathi); anything else is a question about the lesson, answered from the lesson text.
 */
export type LessonCommand =
  | { kind: 'next' | 'previous' | 'repeat' | 'pause' | 'play' | 'faster' | 'slower' | 'start' | 'list' | 'where' | 'help' }
  | { kind: 'section'; number: number }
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

export function parseLessonCommand(text: string): LessonCommand | null {
  const said = normalizeCommand(text);
  if (!said) return null;
  for (const [pattern, kind] of RULES) if (pattern.test(said)) return { kind } as LessonCommand;
  const m = said.match(SECTION);
  const n = m ? toNumber(m[1]!) : null;
  if (n) return { kind: 'section', number: n };
  return { kind: 'ask', question: text.trim() };
}

/** "Section 2 of 5: Invasions." — what is said before a section is read. */
export function sectionIntro(sections: LessonSection[], index: number): string {
  const s = sections[index];
  if (!s) return '';
  return `Section ${index + 1} of ${sections.length}${s.heading ? `: ${s.heading}` : ''}.`;
}

/** "5 sections. 1: Why the empire grew weak. 2: Invasions. …" */
export function sectionList(sections: LessonSection[]): string {
  const named = sections.map((s, i) => `${i + 1}: ${(s.heading || s.text.split(/(?<=[.!?।])\s/u)[0]!.slice(0, 60)).replace(/[.!?।:]+$/u, '')}`);
  return `${sections.length} ${sections.length === 1 ? 'section' : 'sections'}. ${named.join('. ')}.`;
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
  'list the sections, where am I, or start again. Or ask any question about the lesson, like: what does this word mean?';
