import { Link, useNavigate } from 'react-router-dom';
import type { Exam, ExamStatus } from '@lekhak/contracts';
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
  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <h1>Exams</h1>
          <p>Each exam has a join code. Open it when students are ready, close it when time is up.</p>
        </div>
        <Link className="btn btn-primary" to="/teacher/exams/new">
          New exam
        </Link>
      </header>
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
