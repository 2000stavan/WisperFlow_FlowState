/**
 * Voice-built diagrams (TASKS 9.2): "add box Sun", "arrow to Leaf", "arrow from Sun to Leaf labelled light".
 *
 * A diagram is one sentence of the answer (kind 'diagram') whose text is Mermaid flowchart source on one
 * line, so it can be pasted into any Mermaid renderer:
 *
 *     flowchart LR; n1["Sun"]; n2["Leaf"]; n1 -->|"light"| n2
 *
 * Only this exact shape is ever written, so the server can read the labels back and check that every word
 * in them was spoken (services/diagram.py). Lekhak draws its own small preview (DiagramView) instead of
 * bundling Mermaid.
 */

export interface DiagramNode {
  id: string;
  label: string;
}
export interface DiagramEdge {
  from: string;
  to: string;
  label: string | null;
}
export interface Diagram {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export type DiagramOp =
  | { op: 'new' }
  | { op: 'add_box'; label: string }
  | { op: 'remove_box'; label: string }
  | { op: 'arrow'; from: string | null; to: string; via: string | null }
  | { op: 'read' };

const HEADER = 'flowchart LR';

/** Labels are kept to letters, digits, marks, spaces and simple punctuation (no quotes or brackets). */
export function cleanLabel(text: string): string {
  return text
    .normalize('NFC')
    .replace(/["“”[\]{}|<>;`\\]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

export function serialize(d: Diagram): string {
  const parts = [HEADER, ...d.nodes.map((n) => `${n.id}["${n.label}"]`)];
  for (const e of d.edges) parts.push(e.label ? `${e.from} -->|"${e.label}"| ${e.to}` : `${e.from} --> ${e.to}`);
  return parts.join('; ');
}

const NODE = /^(n\d+)\["([^"]*)"\]$/u;
const EDGE = /^(n\d+) -->(?:\|"([^"]*)"\|)? (n\d+)$/u;

export function parseDiagram(text: string): Diagram | null {
  const [head, ...rest] = text.split('; ');
  if (head !== HEADER) return null;
  const d: Diagram = { nodes: [], edges: [] };
  for (const part of rest) {
    const node = part.match(NODE);
    const edge = part.match(EDGE);
    if (node) d.nodes.push({ id: node[1]!, label: node[2]! });
    else if (edge) d.edges.push({ from: edge[1]!, to: edge[3]!, label: edge[2] ?? null });
    else return null;
  }
  return d;
}

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

function findNode(d: Diagram, label: string): DiagramNode | undefined {
  return d.nodes.find((n) => same(n.label, cleanLabel(label)));
}

function addNode(d: Diagram, label: string): DiagramNode {
  const next = Math.max(0, ...d.nodes.map((n) => Number(n.id.slice(1)))) + 1;
  const node = { id: `n${next}`, label: cleanLabel(label) };
  d.nodes.push(node);
  return node;
}

export function describe(d: Diagram): string {
  if (!d.nodes.length) return 'An empty diagram.';
  const name = (id: string) => d.nodes.find((n) => n.id === id)?.label ?? '?';
  const boxes = `${d.nodes.length} ${d.nodes.length === 1 ? 'box' : 'boxes'}: ${d.nodes.map((n) => n.label).join(', ')}.`;
  const arrows = d.edges.length
    ? ` ${d.edges.length} ${d.edges.length === 1 ? 'arrow' : 'arrows'}: ${d.edges
        .map((e) => `${name(e.from)} to ${name(e.to)}${e.label ? `, labelled ${e.label}` : ''}`)
        .join('; ')}.`
    : ' No arrows yet.';
  return `Diagram with ${boxes}${arrows}`;
}

export type DiagramResult = { ok: true; diagram: Diagram; say: string } | { ok: false; say: string };

/** Applies one spoken diagram command. Pure: the caller decides where the diagram lives in the answer. */
export function applyDiagram(current: Diagram | null, op: DiagramOp): DiagramResult {
  if (op.op === 'read') return current ? { ok: true, diagram: current, say: describe(current) } : { ok: false, say: 'There is no diagram here yet. Say: add box, then a name.' };
  if (op.op === 'new') return { ok: true, diagram: { nodes: [], edges: [] }, say: 'New diagram. Say: add box, then a name.' };
  const d: Diagram = current ? structuredClone(current) : { nodes: [], edges: [] };
  switch (op.op) {
    case 'add_box': {
      const label = cleanLabel(op.label);
      if (!label) return { ok: false, say: 'Please say the name for the box.' };
      if (findNode(d, label)) return { ok: false, say: `There is already a box called ${label}.` };
      if (d.nodes.length >= 20) return { ok: false, say: 'A diagram can have up to 20 boxes.' };
      addNode(d, label);
      return { ok: true, diagram: d, say: `Box ${label} added. ${d.nodes.length} ${d.nodes.length === 1 ? 'box' : 'boxes'}.` };
    }
    case 'remove_box': {
      const node = findNode(d, op.label);
      if (!node) return { ok: false, say: `There is no box called ${cleanLabel(op.label)}.` };
      d.nodes = d.nodes.filter((n) => n !== node);
      d.edges = d.edges.filter((e) => e.from !== node.id && e.to !== node.id);
      return { ok: true, diagram: d, say: `Box ${node.label} removed, with its arrows.` };
    }
    case 'arrow': {
      const from = op.from ? findNode(d, op.from) : d.nodes.at(-1);
      if (!from) return { ok: false, say: op.from ? `There is no box called ${cleanLabel(op.from)}.` : 'Add a box first, then say arrow to, and the next box.' };
      const toLabel = cleanLabel(op.to);
      if (!toLabel) return { ok: false, say: 'Which box should the arrow go to?' };
      const existing = findNode(d, toLabel);
      if (!existing && d.nodes.length >= 20) return { ok: false, say: 'A diagram can have up to 20 boxes.' };
      const to = existing ?? addNode(d, toLabel);
      if (to.id === from.id) return { ok: false, say: 'An arrow needs two different boxes.' };
      const via = op.via ? cleanLabel(op.via) || null : null;
      d.edges = d.edges.filter((e) => !(e.from === from.id && e.to === to.id));
      d.edges.push({ from: from.id, to: to.id, label: via });
      return { ok: true, diagram: d, say: `Arrow from ${from.label} to ${to.label}${via ? `, labelled ${via}` : ''}.${existing ? '' : ` Box ${to.label} added.`}` };
    }
  }
}

/** Boxes in columns by how far along the arrows they are (left to right), for the preview. */
export function layout(d: Diagram): Map<string, { col: number; row: number }> {
  const depth = new Map<string, number>(d.nodes.map((n) => [n.id, 0]));
  for (let pass = 0; pass < d.nodes.length; pass++) {
    for (const e of d.edges) {
      const next = (depth.get(e.from) ?? 0) + 1;
      if (next > (depth.get(e.to) ?? 0) && next < d.nodes.length) depth.set(e.to, next);
    }
  }
  const rows = new Map<number, number>();
  const out = new Map<string, { col: number; row: number }>();
  for (const n of d.nodes) {
    const col = depth.get(n.id) ?? 0;
    const row = rows.get(col) ?? 0;
    rows.set(col, row + 1);
    out.set(n.id, { col, row });
  }
  return out;
}
