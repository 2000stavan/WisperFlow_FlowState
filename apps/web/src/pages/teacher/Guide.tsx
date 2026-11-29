import type { ReactNode } from 'react';
import { useTitle } from '../../components/ui';
import guide from '../../../../../docs/invigilator-guide.md?raw';

/** **bold** and `code` inside a line. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
    part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : part,
  );
}

/** The invigilator guide (survey S6): docs/invigilator-guide.md, shown in the console. Headings, lists, paragraphs. */
export function markdownBlocks(md: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`ul${blocks.length}`}>{list.map((item, i) => <li key={i}>{inline(item)}</li>)}</ul>);
    list = [];
  };
  for (const line of md.split(/\r?\n/)) {
    if (line.startsWith('- ')) {
      list.push(line.slice(2));
      continue;
    }
    flush();
    if (line.startsWith('# ')) blocks.push(<h1 key={blocks.length}>{line.slice(2)}</h1>);
    else if (line.startsWith('## ')) blocks.push(<h2 key={blocks.length}>{line.slice(3)}</h2>);
    else if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line)}</p>);
  }
  flush();
  return blocks;
}

export function Guide() {
  useTitle('Invigilator guide');
  return (
    <main className="page stack">
      <article className="card stack-sm" style={{ maxWidth: 820 }}>
        {markdownBlocks(guide)}
      </article>
    </main>
  );
}
