import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looksLikeMaths, spokenFormula } from '../src/exam/spoken-maths';

test('spoken maths in dictation is recognised, so it is written as symbols', () => {
  for (const said of [
    'x squared plus two x equals zero',
    'X squared plus 2x equals 0.',
    'Formula, x squared plus two x equals zero.',
    'two x plus three equals seven',
    'a squared plus b squared equals c squared',
    'v equals u plus a t',
    'the square root of x plus one',
    'y equals m x plus c',
    'one by two plus one by three',
    'sin theta over cos theta equals tan theta',
    '2 + 2 = 4',
  ]) {
    assert.equal(looksLikeMaths(said), true, said);
  }
});

test('prose stays prose, even with a maths word in it', () => {
  for (const said of [
    'The later Mughal rulers were weak.',
    'High taxes made the farmers poor.',
    'The empire grew weak over time.',
    'Nadir Shah took the Peacock Throne in 1739.',
    'There were two reasons for the decline.',
    'Prices went up by ten percent after the war.',
    'plus',
    'equals',
  ]) {
    assert.equal(looksLikeMaths(said), false, said);
  }
});

test('the leading "formula" is not part of the maths', () => {
  assert.equal(spokenFormula('Formula, x squared plus 2x equals 0.'), 'x squared plus 2x equals 0.');
  assert.equal(spokenFormula('x plus one'), 'x plus one');
  // Speech recognition capitalises the first word: a variable stays a lower-case variable.
  assert.equal(spokenFormula('X squared plus 2 x equals 0.'), 'x squared plus 2 x equals 0.');
  assert.equal(spokenFormula('Sin theta equals one'), 'Sin theta equals one');
});
