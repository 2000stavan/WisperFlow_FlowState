import { Link } from 'react-router-dom';
import type { DeletionRecord, Exam, Paper, Student } from '@lekhak/contracts';
import { ClockIcon, ExamIcon, PaperIcon, UsersIcon } from '../../components/icons';
import { DeletionLog } from '../../components/Privacy';
import { useLoad, useTeacher } from './Layout';
import { ExamStatusPill } from './Exams';

export function Dashboard() {
  const teacher = useTeacher();
  const exams = useLoad<Exam[]>('/api/teacher/exams');
  const papers = useLoad<Paper[]>('/api/teacher/papers');
  const students = useLoad<Student[]>('/api/teacher/students');
  const deletions = useLoad<DeletionRecord[]>('/api/teacher/deletions');
  const open = exams.data?.filter((e) => e.status === 'open') ?? [];

  const steps = [
    { done: (students.data?.length ?? 0) > 0, label: 'Add your students', to: '/teacher/students' },
    { done: (papers.data?.length ?? 0) > 0, label: 'Create or scan a question paper', to: '/teacher/papers/new' },
    { done: (exams.data?.length ?? 0) > 0, label: 'Set up an exam', to: '/teacher/exams/new' },
  ];

  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <h1>Hello, {teacher.name}</h1>
          <p>Here’s what’s happening in your exams.</p>
        </div>
        <Link className="btn btn-primary" to="/teacher/exams/new">
          New exam
        </Link>
      </header>

      <section className="stats" aria-label="At a glance">
        {[
          { label: 'Exams open now', value: exams.data ? open.length : null, icon: <ClockIcon /> },
          { label: 'Candidates so far', value: exams.data?.reduce((n, e) => n + e.candidates, 0) ?? null, icon: <ExamIcon /> },
          { label: 'Question papers', value: papers.data?.length ?? null, icon: <PaperIcon /> },
          { label: 'Students', value: students.data?.length ?? null, icon: <UsersIcon /> },
        ].map((s) => (
          <div className="card stat" key={s.label}>
            {s.icon}
            {s.value === null ? <span className="skeleton" style={{ width: 56, height: 40 }} aria-hidden="true" /> : <b>{s.value}</b>}
            <span>{s.label}</span>
          </div>
        ))}
      </section>

      {[exams, papers, students].some((l) => l.error) && (
        <p className="banner banner-bad" role="alert">
          Couldn’t load everything: {exams.error ?? papers.error ?? students.error}
        </p>
      )}

      {exams.data && papers.data && students.data && steps.some((s) => !s.done) && (
        <section className="card stack-sm">
          <h2>Getting started</h2>
          <ol className="stack-sm" style={{ paddingLeft: 20, margin: 0 }}>
            {steps.map((s) => (
              <li key={s.label}>
                {s.done ? <span className="muted">✓ {s.label}</span> : <Link to={s.to}>{s.label}</Link>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="card stack">
        <div className="spread">
          <h2>Recent exams</h2>
          <Link to="/teacher/exams">All exams</Link>
        </div>
        {exams.data?.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Exam</th>
                  <th scope="col">Status</th>
                  <th scope="col">Code</th>
                  <th scope="col">Submitted</th>
                </tr>
              </thead>
              <tbody>
                {exams.data.slice(0, 5).map((e) => (
                  <tr key={e.id}>
                    <td>
                      <Link to={`/teacher/exams/${e.id}`}>{e.title}</Link>
                      <div className="small muted">{e.paperTitle}</div>
                    </td>
                    <td>
                      <ExamStatusPill status={e.status} />
                    </td>
                    <td className="mono">{e.joinCode}</td>
                    <td>
                      {e.submitted} / {e.candidates}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty" role="status">
            {exams.data ? 'No exams yet. Use “New exam” to set one up.' : exams.error ? 'Exams couldn’t be loaded.' : 'Loading…'}
          </p>
        )}
      </section>

      <DeletionLog records={deletions.data ?? []} />
    </main>
  );
}
