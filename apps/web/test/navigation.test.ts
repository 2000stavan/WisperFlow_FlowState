import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCommand } from '../src/exam/parser';

test('moving between questions works in everyday phrasings, instantly and offline', () => {
  for (const said of [
    'next question', 'next', 'go to next question', 'Go to the next question.', 'move on to the next question', 'move to the next one',
    'take me to the next question', 'skip this question', 'next q', 'अगले प्रश्न पर जाओ', 'अगला प्रश्न', 'पुढच्या प्रश्नावर जा', 'पुढचा प्रश्न',
  ]) {
    assert.equal(parseCommand(said)?.action, 'next_question', said);
  }
  for (const said of [
    'previous question', 'go back', 'go to the previous question', 'go back to the previous question', 'go back one question',
    'पिछले प्रश्न पर जाओ', 'मागच्या प्रश्नावर जा',
  ]) {
    assert.equal(parseCommand(said)?.action, 'previous_question', said);
  }
  assert.deepEqual(parseCommand('go to question 3'), { type: 'action', action: 'go_to_question', number: 3 });
  // Not taken over: "skip" alone (the practice tour) and "the last question" (could mean the final one).
  assert.equal(parseCommand('skip'), null);
  assert.equal(parseCommand('go to the last question'), null);
});
