import { useState } from 'react';
import type { MarkSuggestion, QuestionMark, SessionReview } from '@lekhak/contracts';
import { api, errorMessage } from '../lib/api';

interface Row {
  marks: string;
  reason: string;
  suggested: number | null;
}

/** Marks for one answer sheet (TASKS 7.6): the AI may suggest, the teacher decides and saves. */
export function MarkingPanel({ review, onSaved }: { review: SessionReview; onSaved: () => void }) {
  const questions = review.paper.questions;
  const [rows, setRows] = useState<Record<number, Row>>(() =>
    Object.fromEntries(
      questions.map((q) => {
        const saved = review.marks.find((m) => m.number === q.number);
        return [q.number, { marks: saved ? String(saved.marks) : '', reason: saved?.reason ?? '', suggested: saved?.suggested ?? null }];
      }),
    ),
  );
  const [busy, setBusy] = useState<'suggest' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  if (!review.submittedAt) return null;
  const total = questions.reduce((n, q) => n + q.marks, 0);
  const given = Object.values(rows).reduce((n, r) => n + (Number(r.marks) || 0), 0);

  const suggest = async () => {
    setBusy('suggest');
    setError(null);
    try {
      const { suggestions } = await api.post<{ suggestions: MarkSuggestion[] }>(`/api/teacher/sessions/${review.sessionId}/marking/suggest`);
      setRows((current) => {
        const next = { ...current };
        for (const s of suggestions) next[s.number] = { marks: String(s.marks), reason: s.reason, suggested: s.marks };
        return next;
      });
      setSaved(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    setError(null);
    try {
      const marks = questions
        .filter((q) => rows[q.number]!.marks.trim() !== '')
        .map((q) => ({ number: q.number, marks: Number(rows[q.number]!.marks), reason: rows[q.number]!.reason, suggested: rows[q.number]!.suggested }));
      await api.put<QuestionMark[]>(`/api/teacher/sessions/${review.sessionId}/marks`, { marks });
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="card stack no-print" aria-labelledby="marking-heading">
      <div className="spread">
        <h2 id="marking-heading">Marks</h2>
        <button className="btn" disabled={busy !== null} onClick={() => void suggest()}>
          {busy === 'suggest' ? 'Asking the AI…' : 'Suggest marks with AI'}
        </button>
      </div>
      <p className="small muted">
        The AI follows the exam’s marking scheme and ignores spelling from speech recognition. It only suggests: you decide what is saved.
        Students never see marks or reasons here.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Question</th>
              <th scope="col">Marks</th>
              <th scope="col">Reason</th>
            </tr>
          </thead>
          <tbody>
            {questions.map((q) => {
              const row = rows[q.number]!;
              return (
                <tr key={q.id}>
                  <td>Q{q.number}</td>
                  <td>
                    <input
                      className="input marks-input"
                      type="number"
                      min={0}
                      max={q.marks}
                      step={0.5}
                      aria-label={`Marks for question ${q.number}, out of ${q.marks}`}
                      value={row.marks}
                      onChange={(e) => {
                        setSaved(false);
                        setRows({ ...rows, [q.number]: { ...row, marks: e.target.value } });
                      }}
                    />{' '}
                    / {q.marks}
                    {row.suggested !== null && <div className="small muted">AI: {row.suggested}</div>}
                  </td>
                  <td>
                    <textarea
                      className="textarea"
                      rows={2}
                      aria-label={`Reason for question ${q.number}`}
                      value={row.reason}
                      onChange={(e) => {
                        setSaved(false);
                        setRows({ ...rows, [q.number]: { ...row, reason: e.target.value } });
                      }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button className="btn btn-primary" disabled={busy !== null} onClick={() => void save()}>
          Save marks
        </button>
        <span className="small">
          Total {given} / {total}
        </span>
        <span className="small muted" role="status">{saved ? 'Saved.' : ''}</span>
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
