import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allSentences, type QuestionPaper } from '@lekhak/contracts';
import { applyDiagram, describe, layout, parseDiagram, serialize } from '../src/exam/diagram';
import { appendText, applyEdit, createEditorState, diffSentences, type EditorAction, type EditorState } from '../src/exam/model';
import { parseCommand } from '../src/exam/parser';

const PAPER: QuestionPaper = {
  id: 'p1',
  title: 'Science',
  subject: 'Science',
  questions: [{ id: 'q1', number: 1, text: 'Draw the flow of energy in photosynthesis.', marks: 3, lang: 'en-IN', terms: [] }],
};
const voice = { source: 'voice' as const, audioId: 'a1' };

function run(state: EditorState, command: string) {
  const action = parseCommand(command);
  assert.ok(action, `"${command}" should parse`);
  return applyEdit(state, action as EditorAction, PAPER, voice);
}

test('the diagram commands parse, in English and Hindi', () => {
  assert.deepEqual(parseCommand('Add box Sun.'), { type: 'action', action: 'diagram', op: 'add_box', label: 'Sun' });
  assert.deepEqual(parseCommand('draw a box called green leaf'), { type: 'action', action: 'diagram', op: 'add_box', label: 'green leaf' });
  assert.deepEqual(parseCommand('arrow to Leaf'), { type: 'action', action: 'diagram', op: 'arrow', from: null, to: 'Leaf', via: null });
  assert.deepEqual(parseCommand('arrow from Sun to Leaf labelled light'), { type: 'action', action: 'diagram', op: 'arrow', from: 'Sun', to: 'Leaf', via: 'light' });
  assert.deepEqual(parseCommand('remove box Sun'), { type: 'action', action: 'diagram', op: 'remove_box', label: 'Sun' });
  assert.deepEqual(parseCommand('new diagram'), { type: 'action', action: 'diagram', op: 'new' });
  assert.deepEqual(parseCommand('read the diagram'), { type: 'action', action: 'diagram', op: 'read' });
  assert.deepEqual(parseCommand('बॉक्स जोड़ो सूरज'), { type: 'action', action: 'diagram', op: 'add_box', label: 'सूरज' });
  assert.deepEqual(parseCommand('सूरज से पत्ती तक तीर'), { type: 'action', action: 'diagram', op: 'arrow', from: 'सूरज', to: 'पत्ती', via: null });
  // Ordinary editing commands are unchanged.
  assert.deepEqual(parseCommand('delete sentence 2'), { type: 'action', action: 'delete', target: { kind: 'sentence', ref: '2' } });
  assert.deepEqual(parseCommand('replace star with planet'), { type: 'action', action: 'replace', find: 'star', replaceWith: 'planet' });
});

test('"add box Sun, arrow to Leaf" builds one diagram sentence of Mermaid source', () => {
  let state = appendText(createEditorState('s1', PAPER), 'Plants make food from light.', voice);
  const first = run(state, 'add box Sun');
  assert.equal(first.kind, 'changed');
  state = first.kind === 'changed' ? first.state : state;
  const arrow = run(state, 'arrow to Leaf labelled light');
  assert.equal(arrow.kind, 'changed');
  assert.match(arrow.kind === 'changed' ? arrow.say : '', /Arrow from Sun to Leaf, labelled light\. Box Leaf added\./);
  const before = state;
  state = arrow.kind === 'changed' ? arrow.state : state;

  const sentences = allSentences(state.doc);
  assert.equal(sentences.length, 2); // the prose sentence and one diagram
  const diagram = sentences[1]!;
  assert.equal(diagram.kind, 'diagram');
  assert.equal(diagram.text, 'flowchart LR; n1["Sun"]; n2["Leaf"]; n1 -->|"light"| n2');
  // The second command changed the same sentence: the log gets a replace, not a new sentence.
  assert.deepEqual(diffSentences(before.doc, state.doc).map((c) => c.op), ['replace']);

  const read = run(state, 'read the diagram');
  assert.equal(read.kind, 'say');
  assert.equal(read.kind === 'say' ? read.say : '', 'Diagram with 2 boxes: Sun, Leaf. 1 arrow: Sun to Leaf, labelled light.');
});

test('mistakes are explained, not applied', () => {
  const empty = createEditorState('s1', PAPER);
  assert.match(run(empty, 'arrow to Leaf').say, /Add a box first/);
  assert.match(run(empty, 'read the diagram').say, /no diagram here yet/);
  let state = empty;
  for (const c of ['add box Sun']) {
    const o = run(state, c);
    state = o.kind === 'changed' ? o.state : state;
  }
  assert.match(run(state, 'add box sun').say, /already a box called sun/i);
  assert.match(run(state, 'remove box Moon').say, /no box called Moon/);
  assert.match(run(state, 'arrow from Sun to Sun').say, /two different boxes/);
});

test('round trip, removal, cleaning and layout', () => {
  let d = applyDiagram(null, { op: 'add_box', label: 'Water "H2O" [liquid]' });
  assert.ok(d.ok);
  const source = serialize(d.diagram);
  assert.equal(source, 'flowchart LR; n1["Water H2O liquid"]'); // nothing that could break the Mermaid line
  assert.deepEqual(parseDiagram(source), d.diagram);
  d = applyDiagram(d.diagram, { op: 'arrow', from: null, to: 'Cloud', via: null });
  assert.ok(d.ok);
  d = applyDiagram(d.diagram, { op: 'arrow', from: 'Cloud', to: 'Rain', via: null });
  assert.ok(d.ok);
  const spots = layout(d.diagram);
  assert.deepEqual([...spots.values()].map((s) => s.col), [0, 1, 2]);
  d = applyDiagram(d.diagram, { op: 'remove_box', label: 'cloud' });
  assert.ok(d.ok);
  assert.equal(describe(d.diagram), 'Diagram with 2 boxes: Water H2O liquid, Rain. No arrows yet.');
  assert.equal(parseDiagram('flowchart LR; alert(1)'), null);
  assert.equal(parseDiagram('graph TD; A-->B'), null);
});
