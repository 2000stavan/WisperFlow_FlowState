import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LANGUAGE_NAMES, type Sentence, type SentenceVerdict, type SessionReview } from '@lekhak/contracts';
import { AnswerView } from '../../components/ui';
import { useLoad } from './Layout';

const STATUS_TEXT: Record<SentenceVerdict['status'], string> = {
  ok: 'Matches the server copy',
  modified: 'CHANGED after it was spoken',
  not_witnessed: 'Never received by the server',
  missing: 'Removed from the submitted answer',
};

const EVENT_TEXT: Record<string, string> = {
  focus_lost: 'Left the exam window',
  tab_hidden: 'Switched away from the exam',
  fullscreen_exit: 'Left full screen',
  time_up: 'Time ran out (auto-submitted)',
  formula: 'Formula',
};

/** Verification page: every sentence checked against the witness, with the student's own voice. */
export function Review() {
  const { id } = useParams();
  const { data: review, error, reload } = useLoad<SessionReview>(`/api/teacher/sessions/${id}`);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const verdicts = useMemo(() => new Map((review?.verify?.sentences ?? []).map((v) => [v.sentenceId, v])), [review]);

  if (error) return <main className="page"><p className="banner banner-bad">{error}</p></main>;
  if (!review) return <main className="page"><p className="muted">Loading…</p></main>;

  const play = (hash: string | null, sentenceId: string) => {
    audio.current?.pause();
    if (!hash || playing === sentenceId) {
      setPlaying(null);
      return;
    }
    const el = new Audio(`/api/teacher/sessions/${review.sessionId}/audio/${hash}`);
    el.onended = () => setPlaying(null);
    audio.current = el;
    setPlaying(sentenceId);
    void el.play().catch(() => setPlaying(null));
  };

  const decorate = (s: Sentence) => {
    const v = verdicts.get(s.id);
    const hasAudio = Boolean(v?.audioHash && review.audio.some((a) => a.audioHash === v.audioHash));
    return {
      className: v?.status === 'ok' ? 'sentence-ok' : v ? 'sentence-bad' : '',
      title: `${v ? STATUS_TEXT[v.status] : 'Not checked'}${v?.witnessedAt ? ` · witnessed ${new Date(v.witnessedAt).toLocaleTimeString()}` : ''}${hasAudio ? ' · click to hear the student' : s.source === 'keyboard' ? ' · typed' : ''}`,
      onClick: hasAudio ? () => play(v!.audioHash, s.id) : undefined,
      after: playing === s.id ? <span className="pill pill-accent">▶ playing</span> : null,
    };
  };

  const verify = review.verify;
  const problems = verify?.sentences.filter((s) => s.status !== 'ok') ?? [];
  const events = review.records.filter((r) => r.entry.op === 'event');

  return (
    <main className="page stack">
      <header className="page-header no-print">
        <div>
          <p className="small">
            <Link to={`/teacher/exams/${review.exam.id}`}>← {review.exam.title}</Link>
          </p>
          <h1>
            {review.student.name} <span className="muted">· Roll {review.student.rollNumber}</span>
          </h1>
          <p>
            Started {new Date(review.startedAt).toLocaleString()} ·{' '}
            {review.submittedAt ? `submitted ${new Date(review.submittedAt).toLocaleString()}` : 'not submitted yet'}
          </p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => void reload()}>
            Re-check
          </button>
          <button className="btn" onClick={() => window.print()} disabled={!review.document}>
            Answer sheet (PDF)
          </button>
          <a className="btn" href={`/api/teacher/sessions/${review.sessionId}/braille`} aria-disabled={!review.document}>
            Braille (BRF)
          </a>
        </div>
      </header>

      {!review.document ? (
        <p className="banner">Nothing saved yet.</p>
      ) : verify?.ok ? (
        <div className="banner banner-ok" role="status">
          <strong>Verified.</strong> All {verify.sentences.length} sentences match what the server witnessed while the student spoke. Click any sentence to hear it.
        </div>
      ) : (
        <div className="banner banner-bad" role="alert">
          <strong>Does not match the server copy.</strong> {problems.length} {problems.length === 1 ? 'sentence differs' : 'sentences differ'} from what was
          witnessed{verify?.chainDivergesAt != null ? `; the device’s log differs from entry ${verify.chainDivergesAt}` : ''}. Highlighted in red below.
          {!verify?.serverChainIntact && ' The server log itself failed its check.'}
        </div>
      )}

      {review.document &&
        review.paper.questions.map((q) => {
          const answer = review.document!.answers.find((a) => a.number === q.number);
          return (
            <section className="card stack-sm" key={q.id}>
              <div className="spread">
                <span className="pill pill-accent">
                  Question {q.number} · {q.marks} marks · {LANGUAGE_NAMES[q.lang]}
                </span>
              </div>
              <h2 lang={q.lang}>{q.text}</h2>
              <div className="answer" style={{ fontSize: '1.15rem' }}>
                {answer ? <AnswerView answer={answer} lang={q.lang} decorate={decorate} /> : <p className="muted">No answer.</p>}
              </div>
            </section>
          );
        })}

      {problems.some((p) => p.status === 'missing') && (
        <section className="card">
          <h2>Removed sentences</h2>
          <p className="muted">These were witnessed during the exam but are not in the submitted answer: {problems.filter((p) => p.status === 'missing').map((p) => p.sentenceId).join(', ')}.</p>
        </section>
      )}

      <section className="card stack no-print">
        <div className="spread">
          <h2>Integrity log</h2>
          <span className="muted small">
            {review.records.length} entries, each timestamped by the server · {events.length} screen events
          </span>
        </div>
        <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Received</th>
                <th>Change</th>
                <th>Sentence</th>
                <th>Source</th>
                <th>Fingerprint</th>
              </tr>
            </thead>
            <tbody>
              {review.records.map((r) => (
                <tr key={r.entry.seq}>
                  <td className="mono">{r.entry.seq}</td>
                  <td className="small">{new Date(r.receipt.receivedAt).toLocaleTimeString()}</td>
                  <td>
                    {r.entry.op === 'event' ? (
                      <span className="pill pill-warn">{EVENT_TEXT[r.entry.detail ?? ''] ?? r.entry.detail}</span>
                    ) : (
                      r.entry.op.replace('_', ' ')
                    )}
                  </td>
                  <td className="mono small">{r.entry.sentenceId ?? ''}</td>
                  <td className="small">{r.entry.source}</td>
                  <td className="mono small muted">{r.entry.entryHash.slice(0, 12)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {review.document && (
        <article className="print-only sheet">
          <h1>{review.exam.title}</h1>
          <p>
            {review.student.name} · Roll {review.student.rollNumber}
            <br />
            Submitted {review.submittedAt ? new Date(review.submittedAt).toLocaleString() : '—'}
          </p>
          {review.paper.questions.map((q) => {
            const answer = review.document!.answers.find((a) => a.number === q.number);
            return (
              <section key={q.id}>
                <h2 lang={q.lang}>
                  Q{q.number}. {q.text} ({q.marks})
                </h2>
                {answer && <AnswerView answer={answer} lang={q.lang} />}
              </section>
            );
          })}
          <footer>
            Session {review.sessionId} · {review.records.length} entries witnessed by the server · verification:{' '}
            {verify?.ok ? 'all sentences match' : 'MISMATCH'} (checked {verify ? new Date(verify.checkedAt).toLocaleString() : '—'}).
          </footer>
        </article>
      )}
    </main>
  );
}
