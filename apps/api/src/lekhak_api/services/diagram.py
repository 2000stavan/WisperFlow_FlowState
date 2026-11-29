"""Voice-built diagrams (TASKS 9.2), read on the server.

A diagram sentence holds Mermaid flowchart source in the one shape the web editor writes
(apps/web/src/exam/diagram.ts):

    flowchart LR; n1["Sun"]; n2["Leaf"]; n1 -->|"light"| n2

The server needs it for two things: attestation (every word in a box or arrow label must come from the
student's spoken commands) and plain-text answer sheets and Braille (a spoken-style description).
"""

import re
from dataclasses import dataclass

HEADER = "flowchart LR"
_NODE = re.compile(r'^(n\d+)\["([^"]*)"\]$')
_EDGE = re.compile(r'^(n\d+) -->(?:\|"([^"]*)"\|)? (n\d+)$')


@dataclass
class Diagram:
    nodes: list[tuple[str, str]]  # (id, label)
    edges: list[tuple[str, str, str | None]]  # (from, to, label)

    def labels(self) -> list[str]:
        return [label for _, label in self.nodes] + [label for _, _, label in self.edges if label]


def parse(text: str) -> Diagram | None:
    """The diagram, or None if the text isn't exactly the shape the editor writes."""
    head, *rest = text.split("; ")
    if head != HEADER:
        return None
    d = Diagram([], [])
    ids: set[str] = set()
    for part in rest:
        if node := _NODE.match(part):
            d.nodes.append((node[1], node[2]))
            ids.add(node[1])
        elif edge := _EDGE.match(part):
            d.edges.append((edge[1], edge[3], edge[2]))
        else:
            return None
    if any(a not in ids or b not in ids for a, b, _ in d.edges):
        return None
    return d


def describe(text: str) -> str:
    """The same words the exam page speaks for a diagram."""
    d = parse(text)
    if d is None:
        return "A diagram."
    if not d.nodes:
        return "An empty diagram."
    name = dict(d.nodes)
    count = len(d.nodes)
    boxes = f"{count} {'box' if count == 1 else 'boxes'}: {', '.join(label for _, label in d.nodes)}."
    if d.edges:
        arrows = "; ".join(f"{name[a]} to {name[b]}{f', labelled {label}' if label else ''}" for a, b, label in d.edges)
        boxes += f" {len(d.edges)} {'arrow' if len(d.edges) == 1 else 'arrows'}: {arrows}."
    else:
        boxes += " No arrows yet."
    return f"Diagram with {boxes}"
