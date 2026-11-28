import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emphasise } from '../src/exam/emphasis';

/** TASKS 5.6: negatives and numbers are read back so a mishearing stands out. */
test('negatives are spoken as a stressed, separate NOT', () => {
  assert.equal(emphasise("It can't be done."), 'It can NOT be done.');
  assert.equal(emphasise('I cannot say.'), 'I can NOT say.');
  assert.equal(emphasise("They don't know and won't go."), 'They do NOT know and will NOT go.');
  assert.equal(emphasise('Gandhi was not there.'), 'Gandhi was NOT there.');
  assert.equal(emphasise('He never came.'), 'He NEVER came.');
  assert.equal(emphasise('Knotted notes are fine.'), 'Knotted notes are fine.');
});

test('numbers are repeated digit by digit', () => {
  assert.equal(emphasise("It can't be 15."), 'It can NOT be 15, one five.');
  assert.equal(emphasise('It began in 1857 in Meerut.'), 'It began in 1857, one eight five seven, in Meerut.');
  assert.equal(emphasise('Pi is 3.14 roughly.'), 'Pi is 3.14, three point one four, roughly.');
  assert.equal(emphasise('It costs 1,500 rupees.'), 'It costs 1,500, one five zero zero, rupees.');
  assert.equal(emphasise('Wait 9 days.'), 'Wait 9 days.'); // one digit can't be misheard as another number of digits
  assert.equal(emphasise('Items 3, 4 and 5.'), 'Items 3, 4 and 5.');
});

test('Hindi: digits are repeated in the answer language, words untouched', () => {
  assert.equal(emphasise('यह 1857 में हुआ।', 'hi-IN'), 'यह 1857, 1 8 5 7, में हुआ।');
  assert.equal(emphasise('उत्तर ४२ है।', 'hi-IN'), 'उत्तर ४२, ४ २, है।');
  assert.equal(emphasise('यह सही नहीं है।', 'hi-IN'), 'यह सही नहीं है।');
});
