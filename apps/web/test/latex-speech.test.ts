import assert from 'node:assert/strict';
import { test } from 'node:test';
import { speakLatex } from '../src/exam/latex-speech';

const CASES: [string, string | null][] = [
  ['x^2 + 2x + 1 = 0', 'x squared plus 2 x plus 1 equals 0'],
  ['\\frac{1}{2}', '1 over 2'],
  ['\\frac12', '1 over 2'],
  ['\\frac{a+b}{c}', 'the fraction a plus b over c end fraction'],
  ['x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', 'x equals the fraction minus b plus or minus the square root of b squared minus 4 a c end root over 2 a end fraction'],
  ['E = mc^2', 'E equals m c squared'],
  ['\\sin^2\\theta + \\cos^2\\theta = 1', 'sin squared theta plus cos squared theta equals 1'],
  ['2H_2 + O_2 \\rightarrow 2H_2O', '2 H sub 2 plus O sub 2 gives 2 H sub 2 O'],
  ['a^{n+1}', 'a to the power n plus 1 end power'],
  ['a^n', 'a to the power n'],
  ['x_{12}', 'x sub 12'],
  ['\\int_0^1 x\\,dx', 'the integral from 0 to 1 of x d x'],
  ['\\sum_{i=1}^{n} i', 'the sum from i equals 1 to n of i'],
  ['90^\\circ', '90 degrees'],
  ['\\lim_{x \\to 0} \\frac{\\sin x}{x}', 'the limit as x tends to 0, the fraction sin x over x end fraction'],
  ['\\sqrt[3]{8}', 'the cube root of 8'],
  ['\\text{speed} = \\frac{\\text{distance}}{\\text{time}}', 'speed equals distance over time'],
  ['\\left( a + b \\right)^2', 'open bracket a plus b close bracket squared'],
  ['3.14', '3.14'],
  ['\\unknowncommand{x}', null],
  ['\\frac{1}{2', null],
];

test('formula read-back is made from the LaTeX by fixed rules (C5)', () => {
  for (const [latex, said] of CASES) assert.equal(speakLatex(latex), said, latex);
});
