import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Exam, ExamStatus } from '@lekhak/contracts';
import { api, errorMessage } from '../../lib/api';
import { MOCK_PAPER, MOCK_RULES } from '../../lib/mock-exam';
import { useLoad } from './Layout';

export function ExamStatusPill({ status }: { status: ExamStatus }) {
  const label = { draft: 'Not started', open: 'Open', closed: 'Closed' }[status];
  const tone = { draft: '', open: 'pill-ok', closed: 'pill-bad' }[status];
  return (
    <span className={`pill ${tone}`}>
      <span className="dot" />
      {label}
    </span>
  );
}

export function Exams() {
  const { data: exams, error } = useLoad<Exam[]>('/api/teacher/exams');
  const navigate = useNavigate();
  const [mockError, setMockError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  /** Survey S6: a sample 2-question paper with practice mode on, so students can try Lekhak first. */
  const makeMock = async () => {
    setMaking(true);
    setMockError(null);
    try {
      const paper = await api.post<{ id: string }>('/api/teacher/papers', MOCK_PAPER);
      const exam = await api.post<Exam>('/api/teacher/exams', { title: 'Mock exam: try Lekhak', paperId: paper.id, rules: MOCK_RULES });
      navigate(`/teacher/exams/${exam.id}`);
    } catch (err) {
      setMockError(errorMessage(err));
      setMaking(false);
    }
  };
  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <h1>Exams</h1>
          <p>Each exam has a join code. Open it when students are ready, close it when time is up.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => void makeMock()} disabled={making}>
            {making ? 'Creating…' : 'Create a sample mock exam'}
          </button>
          <Link className="btn btn-primary" to="/teacher/exams/new">
            New exam
          </Link>
        </div>
      </header>
      {mockError && (
        <p className="error-text" role="alert">
          {mockError}
        </p>
      )}
      <section className="card">
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {!exams && !error && (
          <p className="empty" role="status">
            Loading…
          </p>
        )}
        {exams?.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Exam</th>
                  <th scope="col">Status</th>
                  <th scope="col">Join code</th>
                  <th scope="col">Time</th>
                  <th scope="col">Submitted</th>
                </tr>
              </thead>
              <tbody>
                {exams.map((e) => (
                  <tr key={e.id} className="clickable" onClick={() => navigate(`/teacher/exams/${e.id}`)}>
                    <td>
                      <Link to={`/teacher/exams/${e.id}`} onClick={(ev) => ev.stopPropagation()}>
                        <strong>{e.title}</strong>
                      </Link>
                      <div className="small muted">
                        {e.paperTitle}
                        {e.rules.practice && ' · Practice'}
                      </div>
                    </td>
                    <td>
                      <ExamStatusPill status={e.status} />
                    </td>
                    <td className="mono">{e.joinCode}</td>
                    <td className="small">
                      {e.rules.durationMinutes} min{e.rules.extraTimeMinutes ? ` + ${e.rules.extraTimeMinutes}` : ''}
                    </td>
                    <td>
                      {e.submitted} / {e.candidates}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          exams && <p className="empty">No exams yet. Use “New exam” to set one up.</p>
        )}
      </section>
    </main>
  );
}
