import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formulaParts, moveWalk, startWalk, walkMove, type FormulaPart, type FormulaWalk } from '../src/exam/formula-walk';
import { MESSAGES } from '../src/exam/messages';
import { parseCommand } from '../src/exam/parser';

/** The tree as "label: words" lines, indented by depth. */
const outline = (p: FormulaPart, depth = 0): string[] => [
  `${'  '.repeat(depth)}${p.label.key === 'part' ? `part ${p.label.n}/${p.label.of}` : p.label.key}: ${p.words}`,
  ...p.children.flatMap((c) => outline(c, depth + 1)),
];

test('a formula splits into its terms, each read with the read-back rules (survey S7)', () => {
  assert.deepEqual(outline(formulaParts('x^2 + 2x = 0')!).slice(1), ['  part 1/3: x squared', '  part 2/3: plus 2 x', '  part 3/3: equals 0']);
  // "= −3" is one part: a sign right after a relation doesn't start a new term.
  assert.deepEqual(outline(formulaParts('y = -3')!).slice(1), ['  part 1/2: y', '  part 2/2: equals minus 3']);
});

test('inside a part: numerator and denominator, under a root, a power, brackets', () => {
  assert.deepEqual(outline(formulaParts('x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}')!).slice(1), [
    '  part 1/2: x',
    '  part 2/2: equals the fraction minus b plus or minus the square root of b squared minus 4 a c end root over 2 a end fraction',
    '    numerator: minus b plus or minus the square root of b squared minus 4 a c end root',
    '      part 1/2: minus b',
    '      part 2/2: plus or minus the square root of b squared minus 4 a c end root',
    '        inside: b squared minus 4 a c',
    '          part 1/2: b squared',
    '          part 2/2: minus 4 a c',
    '    denominator: 2 a',
  ]);
  assert.deepEqual(outline(formulaParts('e^{x+1}')!).slice(1, 2), ['  power: x plus 1']);
  assert.deepEqual(outline(formulaParts('2(x+3) = 10')!).slice(2, 3), ['    brackets: x plus 3']);
  // x^2 is one word ("squared"): nothing to go into.
  assert.equal(formulaParts('x^2')!.children.length, 0);
});

test('moving: next, previous, inside, out, stop, and the edges', () => {
  const started = startWalk('\\frac{a+b}{2} = c')!;
  let walk = started.walk as FormulaWalk;
  assert.equal(started.result.kind === 'at' && started.result.part.words, 'the fraction a plus b over 2 end fraction');

  const go = (move: Parameters<typeof moveWalk>[1]) => {
    const r = moveWalk(walk, move);
    if (r.walk) walk = r.walk;
    return r.result.kind === 'at' ? `${r.result.part.label.key}: ${r.result.part.words}` : r.result.kind;
  };
  assert.equal(go('previous'), 'first');
  assert.equal(go('out'), 'top');
  assert.equal(go('in'), 'numerator: a plus b');
  assert.equal(go('next'), 'denominator: 2');
  assert.equal(go('next'), 'last');
  assert.equal(go('in'), 'nothingInside');
  assert.equal(go('out'), 'part: the fraction a plus b over 2 end fraction');
  assert.equal(go('next'), 'part: equals c');
  assert.equal(moveWalk(walk, 'stop').walk, null);

  // A formula with no parts is read whole, and no walk is kept.
  const single = startWalk('x')!;
  assert.equal(single.walk, null);
  assert.equal(single.result.kind, 'whole');
  assert.equal(startWalk('\\unknowncommand{'), null);
});

test('the commands, in English, Hindi and Marathi', () => {
  for (const said of ['explore formula', 'explore the formula', 'step through the equation', 'read the formula in parts', 'formula part by part', 'सूत्र भागों में पढ़ो', 'सूत्र भागांमध्ये वाचा']) {
    assert.equal(parseCommand(said)?.action, 'explore_formula', said);
  }
  // Writing a formula still works, including one that starts with "in".
  assert.equal(parseCommand('formula x squared')?.action, 'write_formula');
  assert.deepEqual(
    ['next', 'next part', 'अगला', 'पुढचा', 'previous', 'पिछला', 'मागचा', 'inside', 'अंदर', 'आत', 'out', 'बाहर', 'बाहेर', 'stop', 'बस', 'थांबा'].map(walkMove),
    ['next', 'next', 'next', 'next', 'previous', 'previous', 'previous', 'in', 'in', 'in', 'out', 'out', 'out', 'stop', 'stop', 'stop'],
  );
  assert.equal(walkMove('delete that'), null);
});

test('every step-through message exists in all three languages', () => {
  for (const [key, make] of Object.entries(MESSAGES).filter(([k]) => k.startsWith('walk'))) {
    const table = (make as (...a: unknown[]) => Record<string, string>)(2, 3);
    for (const lang of ['en', 'hi', 'mr']) assert.ok(table[lang]?.trim(), `${key} ${lang}`);
  }
});
