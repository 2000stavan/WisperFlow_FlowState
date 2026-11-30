import { DiagramView } from './DiagramView';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { QuestionAnswer, Sentence } from '@lekhak/contracts';

/** A screen reader reads the page title on arrival, so each page names itself (WCAG 2.4.2). */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · Lekhak`;
  }, [title]);
}

export function Brand({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="brand" aria-label="Lekhak home">
      <b>Lekhak</b>
      <span lang="hi">लेखक</span>
    </Link>
  );
}

export function Formula({ latex }: { latex: string }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, { throwOnError: false, output: 'htmlAndMathml' });
    } catch {
      return null;
    }
  }, [latex]);
  return html ? <span className="formula" dangerouslySetInnerHTML={{ __html: html }} /> : <code className="formula">{latex}</code>;
}

export function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

export function CommandIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h10M4 17h7" />
    </svg>
  );
}

export function SpeakerIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" />
    </svg>
  );
}

/** A list of short terms, typed and added with Enter. */
export function ChipsInput({ value, onChange, label, hint, max = 50 }: { value: string[]; onChange: (v: string[]) => void; label: string; hint?: string; max?: number }) {
  const [draft, setDraft] = useState('');
  const id = useId();
  const add = () => {
    const items = draft
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s.length <= 64 && !value.includes(s));
    if (items.length) onChange([...value, ...items].slice(0, max));
    setDraft('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {value.length > 0 && (
        <div className="chips">
          {value.map((term) => (
            <span className="chip" key={term}>
              {term}
              <button type="button" aria-label={`Remove ${term}`} onClick={() => onChange(value.filter((t) => t !== term))}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <input id={id} aria-describedby={hint ? `${id}-hint` : undefined} className="input" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} onBlur={add} placeholder="Type and press Enter" />
      {hint && (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </div>
  );
}

export interface SentenceDecor {
  className?: string;
  title?: string;
  /** Words to underline inside the sentence, each with its own tooltip. */
  marks?: { word: string; title: string }[];
  onClick?: () => void;
  after?: ReactNode;
}

/** A sentence's text with some words underlined (a word not found marks the whole sentence). */
function Marked({ text, marks }: { text: string; marks?: SentenceDecor['marks'] }) {
  if (!marks?.length) return <>{text}</>;
  const lowered = text.toLocaleLowerCase();
  const located = marks.map((m) => ({ ...m, at: lowered.indexOf(m.word.toLocaleLowerCase()) }));
  const missing = located.filter((m) => m.at < 0).map((m) => m.title);
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const m of located.filter((x) => x.at >= 0).sort((a, b) => a.at - b.at)) {
    if (m.at < offset) continue;
    parts.push(text.slice(offset, m.at));
    parts.push(
      <mark key={m.at} className="word-unsure" title={m.title}>
        {text.slice(m.at, m.at + m.word.length)}
      </mark>,
    );
    offset = m.at + m.word.length;
  }
  parts.push(text.slice(offset));
  return missing.length ? <span className="sentence-unsure" title={missing.join(' ')}>{parts}</span> : <>{parts}</>;
}

/** Renders one question's answer: paragraphs of sentences, formulas typeset. */
export function AnswerView({ answer, lang, decorate }: { answer: QuestionAnswer; lang?: string; decorate?: (s: Sentence) => SentenceDecor }) {
  const paragraphs = answer.paragraphs.filter((p) => p.sentences.length > 0);
  if (paragraphs.length === 0) return <p className="muted">Nothing written yet.</p>;
  return (
    <>
      {paragraphs.map((p) => (
        <p key={p.id} lang={lang}>
          {p.sentences.map((s) => {
            const d = decorate?.(s) ?? {};
            const content =
              s.kind === 'formula' ? (
                <Formula latex={s.text} />
              ) : s.kind === 'diagram' ? (
                <DiagramView source={s.text} />
              ) : s.kind === 'choice' ? (
                <strong className="choice-answer">Answer: {s.text}</strong>
              ) : (
                <Marked text={s.text} marks={d.marks} />
              );
            return (
              <span key={s.id}>
                {d.onClick ? (
                  <span
                    className={`sentence sentence-playable ${d.className ?? ''}`}
                    title={d.title}
                    role="button"
                    tabIndex={0}
                    onClick={d.onClick}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault(); // Space would also scroll the page
                      d.onClick?.();
                    }}
                  >
                    {content}
                  </span>
                ) : (
                  <span className={`sentence ${d.className ?? ''}`} title={d.title}>
                    {content}
                  </span>
                )}
                {d.after}{' '}
              </span>
            );
          })}
        </p>
      ))}
    </>
  );
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function timeAgo(iso: string | null): string {
  if (!iso) return '—';
  const seconds = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  return new Date(iso).toLocaleString();
}
