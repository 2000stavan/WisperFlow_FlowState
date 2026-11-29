import { describe, layout, parseDiagram } from '../exam/diagram';

const BOX_W = 132;
const BOX_H = 40;
const GAP_X = 64;
const GAP_Y = 24;

/**
 * A voice-built diagram (TASKS 9.2), drawn as SVG: boxes in columns by how far along the arrows they are.
 * The source is Mermaid flowchart text; Lekhak draws it itself rather than shipping Mermaid.
 * Screen readers get the same description that is spoken.
 */
export function DiagramView({ source }: { source: string }) {
  const diagram = parseDiagram(source);
  if (!diagram) return <code className="diagram-source">{source}</code>;
  const text = describe(diagram);
  if (!diagram.nodes.length) return <span className="muted">[{text}]</span>;
  const spots = layout(diagram);
  const cols = Math.max(...[...spots.values()].map((s) => s.col)) + 1;
  const rows = Math.max(...[...spots.values()].map((s) => s.row)) + 1;
  const width = cols * BOX_W + (cols - 1) * GAP_X + 16;
  const height = rows * BOX_H + (rows - 1) * GAP_Y + 16;
  const at = (id: string) => {
    const s = spots.get(id) ?? { col: 0, row: 0 };
    return { x: 8 + s.col * (BOX_W + GAP_X), y: 8 + s.row * (BOX_H + GAP_Y) };
  };
  return (
    <span className="diagram" style={{ display: 'block', margin: '8px 0', overflowX: 'auto' }}>
      <svg role="img" aria-label={text} width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <defs>
          <marker id="lekhak-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
          </marker>
        </defs>
        {diagram.edges.map((e, i) => {
          const a = at(e.from);
          const b = at(e.to);
          const forward = b.x >= a.x;
          const x1 = forward ? a.x + BOX_W : a.x;
          const x2 = forward ? b.x : b.x + BOX_W;
          const y1 = a.y + BOX_H / 2;
          const y2 = b.y + BOX_H / 2;
          return (
            <g key={i}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth={1.5} markerEnd="url(#lekhak-arrow)" />
              {e.label && (
                <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} textAnchor="middle" fontSize={12} fill="currentColor">
                  {e.label}
                </text>
              )}
            </g>
          );
        })}
        {diagram.nodes.map((n) => {
          const { x, y } = at(n.id);
          return (
            <g key={n.id}>
              <rect x={x} y={y} width={BOX_W} height={BOX_H} rx={6} fill="none" stroke="currentColor" strokeWidth={1.5} />
              <text x={x + BOX_W / 2} y={y + BOX_H / 2 + 5} textAnchor="middle" fontSize={14} fill="currentColor">
                {n.label.length > 16 ? `${n.label.slice(0, 15)}…` : n.label}
              </text>
            </g>
          );
        })}
      </svg>
    </span>
  );
}
