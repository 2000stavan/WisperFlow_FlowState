/** The second engine's doubtful words must mark the sentence that really has them (audit A1). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { containsWord } from '../src/exam/model';

test('a doubtful word is matched only as a whole word, in any script', () => {
  assert.equal(containsWord('The start of it.', 'art'), false);
  assert.equal(containsWord('We study modern art.', 'Art'), true);
  assert.equal(containsWord('Clive won at Plassey, in 1757.', 'plassey'), true);
  assert.equal(containsWord('Mughalsarai is a town.', 'Mughal'), false);
  assert.equal(containsWord('प्लासी की लड़ाई', 'प्लासी'), true);
  assert.equal(containsWord('किसानों पर कर', 'किसान'), false);
});
