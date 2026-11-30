/**
 * Reads LaTeX aloud in plain English (audit C5). The student confirms a formula by hearing it, so the words must
 * describe exactly what will be written: they're made from the LaTeX itself, by fixed rules, not by the AI call
 * that wrote the LaTeX. Grouping is spoken ("end fraction", "end power") wherever it would otherwise be ambiguous.
 *
 * Covers school maths, physics and chemistry: numbers, letters, operators and relations, powers and subscripts,
 * fractions, roots, brackets, Greek letters, functions (sin, log, …), sums, integrals, limits, arrows, degrees,
 * \text{…}. Anything else returns null, and the caller says it can't read part of the formula.
 */

class Unsupported extends Error {}

const GREEK: Record<string, string> = {
  alpha: 'alpha', beta: 'beta', gamma: 'gamma', delta: 'delta', epsilon: 'epsilon', varepsilon: 'epsilon', zeta: 'zeta',
  eta: 'eta', theta: 'theta', vartheta: 'theta', iota: 'iota', kappa: 'kappa', lambda: 'lambda', mu: 'mu', nu: 'nu',
  xi: 'xi', pi: 'pi', rho: 'rho', sigma: 'sigma', tau: 'tau', upsilon: 'upsilon', phi: 'phi', varphi: 'phi', chi: 'chi',
  psi: 'psi', omega: 'omega', Gamma: 'capital gamma', Delta: 'capital delta', Theta: 'capital theta', Lambda: 'capital lambda',
  Sigma: 'capital sigma', Phi: 'capital phi', Psi: 'capital psi', Omega: 'capital omega', Pi: 'capital pi',
};

const SYMBOLS: Record<string, string> = {
  times: 'times', cdot: 'times', div: 'divided by', pm: 'plus or minus', mp: 'minus or plus', le: 'is less than or equal to',
  leq: 'is less than or equal to', ge: 'is greater than or equal to', geq: 'is greater than or equal to', neq: 'is not equal to',
  ne: 'is not equal to', approx: 'is approximately', equiv: 'is equivalent to', propto: 'is proportional to', infty: 'infinity',
  rightarrow: 'gives', to: 'tends to', longrightarrow: 'gives', Rightarrow: 'implies', leftarrow: 'comes from',
  rightleftharpoons: 'is in equilibrium with', leftrightarrow: 'is equivalent to', degree: 'degrees', circ: 'degrees',
  angle: 'angle', triangle: 'triangle', perp: 'is perpendicular to', parallel: 'is parallel to', therefore: 'therefore',
  because: 'because', in: 'is in', partial: 'partial', nabla: 'del', cdots: 'and so on', ldots: 'and so on', dots: 'and so on',
  percent: 'percent', uparrow: 'gas given off', downarrow: 'precipitate',
};

const FUNCTIONS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'det']);
const FUNCTION_WORDS: Record<string, string> = { ln: 'natural log', lim: 'the limit', det: 'the determinant of', exp: 'exp' };
const IGNORED = new Set(['left', 'right', 'displaystyle', 'mathrm', 'mathbf', 'mathit', 'boldsymbol', ',', ';', ':', '!', ' ', 'quad', 'qquad', 'big', 'Big', 'limits']);
const CHARS: Record<string, string> = {
  '+': 'plus', '-': 'minus', '−': 'minus', '=': 'equals', '<': 'is less than', '>': 'is greater than', '×': 'times', '÷': 'divided by',
  '/': 'divided by', '*': 'times', '(': 'open bracket', ')': 'close bracket', '[': 'open square bracket', ']': 'close square bracket',
  '|': 'bar', '!': 'factorial', '%': 'percent', ',': ',', "'": 'prime', ':': 'is to', '.': 'point',
};

export type Token = { kind: 'cmd'; name: string } | { kind: 'char'; ch: string } | { kind: 'num'; text: string } | { kind: 'letter'; ch: string } | { kind: 'text'; text: string };

export function tokenize(latex: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < latex.length) {
    const c = latex[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (c === '\\') {
      const m = latex.slice(i + 1).match(/^(?:[A-Za-z]+|.)/);
      if (!m) throw new Unsupported('trailing backslash');
      i += 1 + m[0].length;
      if (m[0] === 'text' || m[0] === 'textrm' || m[0] === 'mbox' || m[0] === 'operatorname') {
        const close = latex.indexOf('}', i);
        if (latex[i] !== '{' || close < 0) throw new Unsupported('text');
        out.push({ kind: 'text', text: latex.slice(i + 1, close) });
        i = close + 1;
      } else out.push({ kind: 'cmd', name: m[0] });
    } else if (/[0-9]/.test(c)) {
      const m = latex.slice(i).match(/^[0-9]+(?:\.[0-9]+)?/)!;
      out.push({ kind: 'num', text: m[0] });
      i += m[0].length;
    } else if (/\p{L}/u.test(c)) {
      out.push({ kind: 'letter', ch: c });
      i++;
    } else {
      out.push({ kind: 'char', ch: c });
      i++;
    }
  }
  return out;
}

class Reader {
  private i = 0;
  constructor(private readonly tokens: Token[]) {}

  /** Words up to the end, or up to the `}` that closes the current group. */
  sequence(inGroup = false): string[] {
    const words: string[] = [];
    while (this.i < this.tokens.length) {
      const t = this.tokens[this.i]!;
      if (t.kind === 'char' && t.ch === '}') {
        if (!inGroup) throw new Unsupported('unbalanced }');
        this.i++;
        return words;
      }
      words.push(...this.item());
    }
    if (inGroup) throw new Unsupported('unclosed {');
    return words;
  }

  /** One argument: a {group} or a single token (`x^2`, `\frac12`). */
  private argument(): { words: string[]; simple: boolean; raw: string | null } {
    const t = this.tokens[this.i];
    if (!t) throw new Unsupported('missing argument');
    if (t.kind === 'char' && t.ch === '{') {
      this.i++;
      const start = this.i;
      const words = this.sequence(true);
      const inner = this.tokens.slice(start, this.i - 1);
      const one = inner.length === 1 ? inner[0]! : null;
      return { words, simple: inner.length === 1 || (inner.length === 2 && inner[0]!.kind === 'char' && inner[0]!.ch === '-'), raw: one ? rawOf(one) : null };
    }
    if (t.kind === 'num' && t.text.length > 1 && !t.text.includes('.')) {
      // \frac12: the argument is one digit
      this.tokens.splice(this.i, 1, { kind: 'num', text: t.text[0]! }, { kind: 'num', text: t.text.slice(1) });
    }
    const one = this.tokens[this.i]!;
    return { words: this.item(), simple: true, raw: rawOf(one) };
  }

  private item(): string[] {
    const t = this.tokens[this.i++]!;
    switch (t.kind) {
      case 'num':
        return [t.text];
      case 'letter':
        return [t.ch];
      case 'text':
        return [t.text.trim()].filter(Boolean);
      case 'char': {
        if (t.ch === '{') {
          return this.sequence(true);
        }
        if (t.ch === '^') return this.power();
        if (t.ch === '_') {
          const sub = this.argument();
          return sub.simple ? ['sub', ...sub.words] : ['sub', ...sub.words, 'end sub'];
        }
        if (t.ch === '&' || t.ch === '~') return [];
        const word = CHARS[t.ch];
        if (word === undefined) throw new Unsupported(`character ${t.ch}`);
        return [word];
      }
      case 'cmd':
        return this.command(t.name);
    }
  }

  private power(): string[] {
    const p = this.argument();
    if (p.raw === '2') return ['squared'];
    if (p.raw === '3') return ['cubed'];
    if (p.raw === '\\circ') return ['degrees'];
    if (p.raw === "'" || (p.words.length === 1 && p.words[0] === 'prime')) return ['prime'];
    return p.simple ? ['to the power', ...p.words] : ['to the power', ...p.words, 'end power'];
  }

  private command(name: string): string[] {
    if (IGNORED.has(name)) return [];
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      const top = this.argument();
      const bottom = this.argument();
      return top.simple && bottom.simple ? [...top.words, 'over', ...bottom.words] : ['the fraction', ...top.words, 'over', ...bottom.words, 'end fraction'];
    }
    if (name === 'sqrt') {
      let index: string[] | null = null;
      const next = this.tokens[this.i];
      if (next?.kind === 'char' && next.ch === '[') {
        this.i++;
        const start = this.i;
        while (this.i < this.tokens.length && !(this.tokens[this.i]!.kind === 'char' && (this.tokens[this.i] as { ch: string }).ch === ']')) this.i++;
        index = new Reader(this.tokens.slice(start, this.i)).sequence();
        this.i++;
      }
      const body = this.argument();
      const root = index ? (index.join(' ') === '3' ? 'the cube root of' : `the root ${index.join(' ')} of`) : 'the square root of';
      return body.simple ? [root, ...body.words] : [root, ...body.words, 'end root'];
    }
    if (name === 'sum' || name === 'prod' || name === 'int' || name === 'oint') {
      const words = [name === 'sum' ? 'the sum' : name === 'prod' ? 'the product' : 'the integral'];
      for (const mark of ['_', '^'] as const) {
        const t = this.tokens[this.i];
        if (t?.kind === 'char' && t.ch === mark) {
          this.i++;
          words.push(mark === '_' ? 'from' : 'to', ...this.argument().words);
        }
      }
      words.push('of');
      return words;
    }
    if (name === 'vec') return ['vector', ...this.argument().words];
    if (name === 'bar' || name === 'overline') return [...this.argument().words, 'bar'];
    if (name === 'hat') return [...this.argument().words, 'hat'];
    if (name === 'dot') return [...this.argument().words, 'dot'];
    if (FUNCTIONS.has(name)) {
      const word = FUNCTION_WORDS[name] ?? name;
      if (name === 'lim') {
        const t = this.tokens[this.i];
        if (t?.kind === 'char' && t.ch === '_') {
          this.i++;
          return [word, 'as', ...this.argument().words, ','];
        }
      }
      return [word];
    }
    if (GREEK[name]) return [GREEK[name]!];
    if (SYMBOLS[name]) return [SYMBOLS[name]!];
    if (name === '%') return ['percent'];
    if (name === '{' || name === '}') return [name === '{' ? 'open brace' : 'close brace'];
    throw new Unsupported(`\\${name}`);
  }
}

function rawOf(t: Token): string | null {
  return t.kind === 'num' ? t.text : t.kind === 'letter' ? t.ch : t.kind === 'char' ? t.ch : t.kind === 'cmd' ? `\\${t.name}` : null;
}

/** "x^2 + \frac{1}{2}" → "x squared plus 1 over 2". null: something this reader can't say exactly. */
export function speakLatex(latex: string): string | null {
  try {
    const words = new Reader(tokenize(latex.replace(/^\$+|\$+$/g, ''))).sequence();
    const text = words
      .join(' ')
      .replace(/\s+,/g, ',')
      .replace(/\s+/g, ' ')
      .replace(/^,\s*|,\s*$/g, '')
      .trim();
    return text || null;
  } catch (err) {
    if (err instanceof Unsupported) return null;
    throw err;
  }
}
