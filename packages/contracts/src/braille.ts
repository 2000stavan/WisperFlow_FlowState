/**
 * Braille output for answer sheets, so students can review their own answers on a
 * Braille display or embosser.
 *
 * - English: uncontracted (grade 1) Unified English Braille.
 * - Devanagari (Hindi, Marathi): Bharati Braille.
 * - BRF: the ASCII Braille file format embossers and Braille displays read.
 */

const cell = (...dots: number[]): string =>
  String.fromCharCode(0x2800 + dots.reduce((bits, d) => bits | (1 << (d - 1)), 0));

const LETTERS: Record<string, string> = {
  a: cell(1), b: cell(1, 2), c: cell(1, 4), d: cell(1, 4, 5), e: cell(1, 5), f: cell(1, 2, 4), g: cell(1, 2, 4, 5),
  h: cell(1, 2, 5), i: cell(2, 4), j: cell(2, 4, 5), k: cell(1, 3), l: cell(1, 2, 3), m: cell(1, 3, 4),
  n: cell(1, 3, 4, 5), o: cell(1, 3, 5), p: cell(1, 2, 3, 4), q: cell(1, 2, 3, 4, 5), r: cell(1, 2, 3, 5),
  s: cell(2, 3, 4), t: cell(2, 3, 4, 5), u: cell(1, 3, 6), v: cell(1, 2, 3, 6), w: cell(2, 4, 5, 6),
  x: cell(1, 3, 4, 6), y: cell(1, 3, 4, 5, 6), z: cell(1, 3, 5, 6),
};
const DIGIT_LETTERS = 'jabcdefghi'; // 0-9 written as a-j after the number sign
const CAPITAL = cell(6);
const NUMBER = cell(3, 4, 5, 6);

const PUNCTUATION: Record<string, string> = {
  ',': cell(2), ';': cell(2, 3), ':': cell(2, 5), '.': cell(2, 5, 6), '?': cell(2, 3, 6), '!': cell(2, 3, 5),
  "'": cell(3), '’': cell(3), '-': cell(3, 6), '“': cell(5) + cell(2, 3, 6), '”': cell(5) + cell(3, 5, 6),
  '"': cell(2, 3, 6), '(': cell(5) + cell(1, 2, 6), ')': cell(5) + cell(3, 4, 5), '/': cell(4, 5, 6) + cell(3, 4),
  '%': cell(4, 6) + cell(3, 5, 6), '+': cell(5) + cell(2, 3, 5), '=': cell(5) + cell(2, 3, 5, 6),
  '×': cell(5) + cell(2, 3, 6), '।': cell(2, 5, 6), '॥': cell(2, 5, 6) + cell(2, 5, 6),
};

// Bharati Braille: vowels and their signs share cells; consonants carry the inherent "a".
const DEVANAGARI: Record<string, string> = {
  अ: cell(1), आ: cell(3, 4, 5), इ: cell(2, 4), ई: cell(3, 5), उ: cell(1, 3, 6), ऊ: cell(1, 2, 5, 6),
  ऋ: cell(5) + cell(1, 2, 3, 5), ए: cell(1, 5), ऐ: cell(3, 4), ओ: cell(1, 3, 5), औ: cell(2, 4, 6),
  'ा': cell(3, 4, 5), 'ि': cell(2, 4), 'ी': cell(3, 5), 'ु': cell(1, 3, 6), 'ू': cell(1, 2, 5, 6), 'ृ': cell(5) + cell(1, 2, 3, 5),
  'े': cell(1, 5), 'ै': cell(3, 4), 'ो': cell(1, 3, 5), 'ौ': cell(2, 4, 6), 'ॉ': cell(3, 4, 5),
  क: cell(1, 3), ख: cell(4, 6), ग: cell(1, 2, 4, 5), घ: cell(1, 2, 6), ङ: cell(3, 4, 6),
  च: cell(1, 4), छ: cell(1, 6), ज: cell(2, 4, 5), झ: cell(3, 5, 6), ञ: cell(2, 5),
  ट: cell(2, 3, 4, 5, 6), ठ: cell(2, 4, 5, 6), ड: cell(1, 2, 4, 6), ढ: cell(1, 2, 3, 4, 5, 6), ण: cell(3, 4, 5, 6),
  त: cell(2, 3, 4, 5), थ: cell(1, 4, 5, 6), द: cell(1, 4, 5), ध: cell(2, 3, 4, 6), न: cell(1, 3, 4, 5),
  प: cell(1, 2, 3, 4), फ: cell(2, 3, 5), ब: cell(1, 2), भ: cell(4, 5), म: cell(1, 3, 4),
  य: cell(1, 3, 4, 5, 6), र: cell(1, 2, 3, 5), ल: cell(1, 2, 3), व: cell(1, 2, 3, 6), ळ: cell(4, 5, 6),
  श: cell(1, 4, 6), ष: cell(1, 2, 3, 4, 6), स: cell(2, 3, 4), ह: cell(1, 2, 5),
  '्': cell(4), 'ं': cell(5, 6), 'ँ': cell(3), 'ः': cell(6), '़': cell(4, 6),
};

const DEVANAGARI_DIGITS = '०१२३४५६७८९';

/** Converts text to Unicode Braille cells (Grade 1 UEB for Latin script, Bharati for Devanagari). */
export function toBraille(text: string): string {
  let out = '';
  let inNumber = false;
  for (const ch of text.normalize('NFC')) {
    const ascii = DEVANAGARI_DIGITS.indexOf(ch);
    const digit = ascii >= 0 ? ascii : /[0-9]/.test(ch) ? Number(ch) : -1;
    if (digit >= 0) {
      if (!inNumber) out += NUMBER;
      out += LETTERS[DIGIT_LETTERS[digit]!]!;
      inNumber = true;
      continue;
    }
    if (inNumber && ch !== '.' && ch !== ',') inNumber = false;

    const lower = ch.toLowerCase();
    if (LETTERS[lower]) {
      out += (ch !== lower ? CAPITAL : '') + LETTERS[lower];
    } else if (DEVANAGARI[ch]) {
      out += DEVANAGARI[ch];
    } else if (PUNCTUATION[ch]) {
      out += PUNCTUATION[ch];
    } else if (/\s/.test(ch)) {
      out += ch === '\n' ? '\n' : ' ';
    } else {
      out += ch; // unknown symbols pass through rather than being dropped silently
    }
  }
  return out;
}

// North American ASCII Braille: index = dot bits (dot 1 = 1 … dot 6 = 32).
const ASCII_BRAILLE = " A1B'K2L@CIF/MSP\"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)=";

/** Lays Unicode Braille out as a BRF file: 40 cells a line, 25 lines a page. */
export function toBrf(braille: string, cellsPerLine = 40, linesPerPage = 25): string {
  const lines: string[] = [];
  for (const paragraph of braille.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ').filter(Boolean)) {
      if (line && line.length + 1 + word.length > cellsPerLine) {
        lines.push(line);
        line = '';
      }
      let rest = word;
      while (rest.length > cellsPerLine) {
        lines.push(rest.slice(0, cellsPerLine));
        rest = rest.slice(cellsPerLine);
      }
      line = line ? `${line} ${rest}` : rest;
    }
    lines.push(line);
  }
  const ascii = lines.map((l) =>
    Array.from(l, (c) => {
      const code = c.charCodeAt(0);
      return code >= 0x2800 && code < 0x2840 ? ASCII_BRAILLE[code - 0x2800] : c === ' ' ? ' ' : '?';
    }).join(''),
  );
  const pages: string[] = [];
  for (let i = 0; i < ascii.length; i += linesPerPage) pages.push(ascii.slice(i, i + linesPerPage).join('\r\n'));
  return pages.join('\r\n\f');
}
