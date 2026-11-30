/**
 * Stepping through a formula by voice (survey S7). A blind student hears "x squared plus 2 x equals 0" in one
 * go; here they can take it apart instead: the terms one by one ("part 2 of 3: plus 2 x"), then inside a part
 * (a fraction's numerator and denominator, what is under a root, a power, a subscript, a bracket).
 *
 *   explore formula → part 1 of 3 · next / previous · inside / out · stop
 *
 * The parts come from the LaTeX itself, and each is read with the same fixed rules as the read-back
 * (`speakLatex`), so what the student hears is exactly what is written. Nothing here changes the answer.
 */

import { speakLatex, tokenize, type Token } from './latex-speech';
import { normalizeCommand } from './parser';

export type PartLabel =
  | { key: 'part'; n: number; of: number }
  | { key: 'fraction' | 'numerator' | 'denominator' | 'root' | 'rootIndex' | 'inside' | 'power' | 'subscript' | 'brackets' };

export interface FormulaPart {
  label: PartLabel;
  latex: string;
  /** The part read aloud, or null when the reader can't say it exactly. */
  words: string | null;
  children: FormulaPart[];
}

export interface FormulaWalk {
  root: FormulaPart;
  /** Child indexes from the root to the part the student is on. */
  path: number[];
}

export type WalkMove = 'next' | 'previous' | 'in' | 'out' | 'stop';

export type WalkResult =
  | { kind: 'at'; part: FormulaPart }
  | { kind: 'whole'; part: FormulaPart } // the formula has no parts: read it whole
  | { kind: 'last'; part: FormulaPart }
  | { kind: 'first'; part: FormulaPart }
  | { kind: 'nothingInside'; part: FormulaPart }
  | { kind: 'top'; part: FormulaPart }
  | { kind: 'stopped' };

const RELATIONS = new Set(['le', 'leq', 'ge', 'geq', 'neq', 'ne', 'approx', 'equiv', 'propto', 'rightarrow', 'to', 'longrightarrow', 'Rightarrow', 'leftarrow', 'rightleftharpoons', 'leftrightarrow']);
const SIGNS = new Set(['pm', 'mp']);

const isChar = (t: Token | undefined, ...chars: string[]): boolean => t?.kind === 'char' && chars.includes(t.ch);
const isRelation = (t: Token | undefined) => isChar(t, '=', '<', '>') || (t?.kind === 'cmd' && RELATIONS.has(t.name));
const isSign = (t: Token | undefined) => isChar(t, '+', '-', '−') || (t?.kind === 'cmd' && SIGNS.has(t.name));

function toLatex(tokens: Token[]): string {
  let out = '';
  for (const t of tokens) {
    if (t.kind === 'cmd') out += `\\${t.name}${/^[A-Za-z]/.test(t.name) ? ' ' : ''}`;
    else if (t.kind === 'text') out += `\\text{${t.text}}`;
    else if (t.kind === 'num') out += t.text;
    else out += t.ch;
  }
  return out.trim();
}

/** The index just past the group that opens at `i` (`{…}`, `(…)` or `[…]`), or -1 if it never closes. */
function closeOf(tokens: Token[], i: number): number {
  const open = (tokens[i] as { ch: string }).ch;
  const close = open === '{' ? '}' : open === '(' ? ')' : ']';
  let depth = 0;
  for (let j = i; j < tokens.length; j++) {
    if (isChar(tokens[j], open)) depth++;
    else if (isChar(tokens[j], close) && --depth === 0) return j + 1;
  }
  return -1;
}

/** One argument at `i`: a {group} (its inside) or a single token. */
function argument(tokens: Token[], i: number): { inner: Token[]; end: number } | null {
  if (i >= tokens.length) return null;
  if (isChar(tokens[i], '{')) {
    const end = closeOf(tokens, i);
    return end < 0 ? null : { inner: tokens.slice(i + 1, end - 1), end };
  }
  return { inner: [tokens[i]!], end: i + 1 };
}

/** Splits at the top level before each relation and each + or − that starts a new term ("= −3" stays one). */
function terms(tokens: Token[]): Token[][] {
  const out: Token[][] = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (isChar(t, '{', '(', '[')) depth++;
    else if (isChar(t, '}', ')', ']')) depth--;
    else if (depth === 0 && i > start) {
      const before = tokens[i - 1];
      const startsTerm = isRelation(t) || (isSign(t) && !isRelation(before) && !isSign(before) && !isChar(before, '^', '_'));
      if (startsTerm) {
        out.push(tokens.slice(start, i));
        start = i;
      }
    }
  }
  out.push(tokens.slice(start));
  return out.filter((x) => x.length);
}

function part(label: PartLabel, tokens: Token[]): FormulaPart {
  const latex = toLatex(tokens);
  const split = terms(tokens);
  let children: FormulaPart[];
  if (split.length > 1) {
    children = split.map((t, i) => part({ key: 'part', n: i + 1, of: split.length }, t));
  } else {
    const found = pieces(tokens);
    // A part that is just one fraction (or root…) goes straight to that piece's parts: no empty level.
    children = found.length === 1 && found[0]!.whole && found[0]!.part.children.length ? found[0]!.part.children : found.map((f) => f.part);
  }
  return { label, latex, words: speakLatex(latex), children };
}

/** The structures inside one term: fractions, roots, powers, subscripts and brackets. */
function pieces(tokens: Token[]): { part: FormulaPart; whole: boolean }[] {
  const out: { part: FormulaPart; whole: boolean }[] = [];
  // "= \frac{a}{b}" is still just the fraction: a leading relation or sign doesn't count against "whole".
  let lead = 0;
  while (lead < tokens.length && (isRelation(tokens[lead]) || isSign(tokens[lead]))) lead++;
  let i = lead;
  while (i < tokens.length) {
    const t = tokens[i]!;
    const start = i;
    if (t.kind === 'cmd' && (t.name === 'frac' || t.name === 'dfrac' || t.name === 'tfrac')) {
      const top = argument(tokens, i + 1);
      const bottom = top && argument(tokens, top.end);
      if (!top || !bottom) break;
      i = bottom.end;
      const children = [part({ key: 'numerator' }, top.inner), part({ key: 'denominator' }, bottom.inner)];
      const latex = toLatex(tokens.slice(start, i));
      out.push({ part: { label: { key: 'fraction' }, latex, words: speakLatex(latex), children }, whole: start === lead && i === tokens.length });
    } else if (t.kind === 'cmd' && t.name === 'sqrt') {
      let j = i + 1;
      let index: Token[] | null = null;
      if (isChar(tokens[j], '[')) {
        const end = closeOf(tokens, j);
        if (end < 0) break;
        index = tokens.slice(j + 1, end - 1);
        j = end;
      }
      const body = argument(tokens, j);
      if (!body) break;
      i = body.end;
      const children = [part({ key: 'inside' }, body.inner), ...(index ? [part({ key: 'rootIndex' }, index)] : [])];
      const latex = toLatex(tokens.slice(start, i));
      out.push({ part: { label: { key: 'root' }, latex, words: speakLatex(latex), children }, whole: start === lead && i === tokens.length });
    } else if (isChar(t, '^', '_')) {
      const arg = argument(tokens, i + 1);
      if (!arg) break;
      i = arg.end;
      // x^2 or x_1 is read in one word; only a longer power or subscript is worth going into.
      if (arg.inner.length > 1) out.push({ part: part({ key: isChar(t, '^') ? 'power' : 'subscript' }, arg.inner), whole: false });
    } else if (isChar(t, '(', '[')) {
      const end = closeOf(tokens, i);
      if (end < 0) break;
      const inner = tokens.slice(i + 1, end - 1);
      i = end;
      if (inner.length > 1) out.push({ part: part({ key: 'brackets' }, inner), whole: start === lead && i === tokens.length });
    } else if (isChar(t, '{')) {
      const end = closeOf(tokens, i);
      i = end < 0 ? tokens.length : end;
    } else {
      i++;
    }
  }
  return out;
}

/** The parts of a formula, or null when its LaTeX can't be read. */
export function formulaParts(latex: string): FormulaPart | null {
  try {
    const tokens = tokenize(latex.replace(/^\$+|\$+$/g, ''));
    if (!tokens.length) return null;
    return part({ key: 'part', n: 1, of: 1 }, tokens);
  } catch {
    return null;
  }
}

function at(walk: FormulaWalk, path = walk.path): FormulaPart {
  let p = walk.root;
  for (const i of path) p = p.children[i]!;
  return p;
}

/** Starts on the first part; a formula with no parts is read whole and the walk ends. null: it can't be read. */
export function startWalk(latex: string): { walk: FormulaWalk | null; result: WalkResult } | null {
  const root = formulaParts(latex);
  if (!root || (!root.children.length && !root.words)) return null;
  if (!root.children.length) return { walk: null, result: { kind: 'whole', part: root } };
  const walk = { root, path: [0] };
  return { walk, result: { kind: 'at', part: at(walk) } };
}

export function moveWalk(walk: FormulaWalk, move: WalkMove): { walk: FormulaWalk | null; result: WalkResult } {
  if (move === 'stop') return { walk: null, result: { kind: 'stopped' } };
  const here = at(walk);
  const parentPath = walk.path.slice(0, -1);
  const index = walk.path[walk.path.length - 1]!;
  const siblings = at(walk, parentPath).children;
  switch (move) {
    case 'next':
      if (index + 1 >= siblings.length) return { walk, result: { kind: 'last', part: here } };
      return step(walk, [...parentPath, index + 1]);
    case 'previous':
      if (index === 0) return { walk, result: { kind: 'first', part: here } };
      return step(walk, [...parentPath, index - 1]);
    case 'in':
      if (!here.children.length) return { walk, result: { kind: 'nothingInside', part: here } };
      return step(walk, [...walk.path, 0]);
    case 'out':
      if (!parentPath.length) return { walk, result: { kind: 'top', part: here } };
      return step(walk, parentPath);
  }
}

function step(walk: FormulaWalk, path: number[]): { walk: FormulaWalk; result: WalkResult } {
  const next = { root: walk.root, path };
  return { walk: next, result: { kind: 'at', part: at(next) } };
}

/** The moves, said while stepping through a formula (English, Hindi, Marathi). Anything else ends the walk. */
const MOVES: [RegExp, WalkMove][] = [
  [/^(?:next|next\s+part|forward|अगला|अगला\s+(?:हिस्सा|भाग)|आगे|पुढे|पुढचा|पुढचा\s+भाग)$/iu, 'next'],
  [/^(?:previous|previous\s+part|back|go\s+back|पिछला|पिछला\s+(?:हिस्सा|भाग)|पीछे|मागे|मागचा|मागचा\s+भाग)$/iu, 'previous'],
  [/^(?:in|inside|go\s+in|go\s+inside|open\s+it|अंदर|अंदर\s+जाओ|भीतर|आत|आत\s+जा)$/iu, 'in'],
  [/^(?:out|go\s+out|up|go\s+up|बाहर|बाहर\s+आओ|ऊपर|बाहेर|बाहेर\s+या|वर)$/iu, 'out'],
  [/^(?:stop|done|finish|exit|बस|रुको|बंद\s+करो|थांबा|बास|पुरे)$/iu, 'stop'],
];

export function walkMove(text: string): WalkMove | null {
  const said = normalizeCommand(text);
  return MOVES.find(([pattern]) => pattern.test(said))?.[1] ?? null;
}
