import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { CandidateStatus, Exam, LiveMessage, QuestionPaper } from '@lekhak/contracts';
import { formatDuration, timeAgo } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { ExamStatusPill } from './Exams';
import { useLoad } from './Layout';

type ExamDetail = Exam & { paper: QuestionPaper };

/** Invigilator view: join code, open/close, and every candidate's progress live. */
export function ExamLive() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: exam, error, setData } = useLoad<ExamDetail>(`/api/teacher/exams/${id}`);
  const [candidates, setCandidates] = useState<Map<string, CandidateStatus>>(new Map());
  const [connected, setConnected] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    let source: EventSource | null = null;
    let lastHeard = Date.now();
    const connect = () => {
      source?.close();
      lastHeard = Date.now();
      source = new EventSource(`/api/teacher/exams/${id}/live`);
      source.onopen = () => setConnected(true);
      source.onerror = () => setConnected(false);
      source.addEventListener('ping', () => (lastHeard = Date.now()));
      source.onmessage = (event) => {
        lastHeard = Date.now();
        const message = JSON.parse(event.data as string) as LiveMessage;
        setCandidates((current) => {
          if (message.type === 'snapshot') return new Map(message.candidates.map((c) => [c.sessionId, c]));
          const next = new Map(current);
          next.set(message.candidate.sessionId, message.candidate);
          return next;
        });
      };
    };
    connect();
    const timer = setInterval(() => {
      setTick((t) => t + 1);
      // The server pings every 15 s; silence for 40 s means the connection died quietly.
      if (Date.now() - lastHeard > 40_000) {
        setConnected(false);
        connect();
      }
    }, 1000);
    return () => {
      source?.close();
      clearInterval(timer);
    };
  }, [id]);

  const setStatus = async (status: Exam['status']) => {
    if (status === 'closed' && !window.confirm('Close the exam? Students still writing can no longer save changes.')) return;
    try {
      const updated = await api.post<Exam>(`/api/teacher/exams/${id}/status`, { status });
      if (exam) setData({ ...exam, ...updated });
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this exam and all its answers? This cannot be undone.')) return;
    await api.del(`/api/teacher/exams/${id}`);
    navigate('/teacher/exams');
  };

  if (error) return <main className="page"><p className="banner banner-bad">{error}</p></main>;
  if (!exam) return <main className="page"><p className="muted">Loading…</p></main>;

  const list = [...candidates.values()].sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));
  const totalMarks = exam.paper.questions.length;

  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <div className="row">
            <h1>{exam.title}</h1>
            <ExamStatusPill status={exam.status} />
          </div>
          <p>
            {exam.paperTitle} · {exam.rules.durationMinutes} min
            {exam.rules.extraTimeMinutes ? ` + ${exam.rules.extraTimeMinutes} min extra` : ''}
            {exam.rules.lockScreen && ' · locked screen'}
            {exam.rules.strictMode && ' · strict mode'}
          </p>
        </div>
        <div className="row">
          {exam.status !== 'open' && (
            <button className="btn btn-primary" onClick={() => void setStatus('open')}>
              {exam.status === 'closed' ? 'Reopen exam' : 'Open exam'}
            </button>
          )}
          {exam.status === 'open' && (
            <button className="btn btn-danger" onClick={() => void setStatus('closed')}>
              Close exam
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => void remove()}>
            Delete
          </button>
        </div>
      </header>
      {actionError && <p className="error-text">{actionError}</p>}

      <section className="card spread">
        <div>
          <span className="label">Join code</span>
          <div className="join-code" aria-label={`Join code ${exam.joinCode.split('').join(' ')}`}>
            {exam.joinCode}
          </div>
          <p className="muted small">
            Students open <strong>{window.location.host}/join</strong> and enter this code with their roll number.
          </p>
        </div>
        <div className="stats" style={{ minWidth: 320 }}>
          <div className="stat">
            <b>{list.filter((c) => c.state === 'writing').length}</b>
            <span>Writing</span>
          </div>
          <div className="stat">
            <b>{list.filter((c) => c.state === 'submitted').length}</b>
            <span>Submitted</span>
          </div>
          <div className="stat">
            <b>{list.reduce((n, c) => n + c.integrityEvents, 0)}</b>
            <span>Screen exits</span>
          </div>
          <div className="stat">
            <b>{list.reduce((n, c) => n + c.voiceWarnings, 0)}</b>
            <span>Voice warnings</span>
          </div>
        </div>
      </section>

      <section className="card stack">
        <div className="spread">
          <h2>Candidates</h2>
          <span className={`pill ${connected ? 'pill-ok' : 'pill-warn'}`}>
            <span className="dot" />
            {connected ? 'Live' : 'Reconnecting…'}
          </span>
        </div>
        {list.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Roll</th>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Time left</th>
                  <th>Last activity</th>
                  <th>Integrity</th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.sessionId} className="clickable" onClick={() => navigate(`/teacher/sessions/${c.sessionId}`)}>
                    <td className="mono">{c.rollNumber}</td>
                    <td>
                      <Link to={`/teacher/sessions/${c.sessionId}`} onClick={(e) => e.stopPropagation()}>
                        <strong>{c.studentName}</strong>
                      </Link>
                    </td>
                    <td>
                      <span className={`pill ${c.state === 'submitted' ? 'pill-ok' : c.state === 'time_over' ? 'pill-bad' : 'pill-warn'}`}>
                        {c.state === 'writing' ? 'Writing' : c.state === 'submitted' ? 'Submitted' : 'Time over'}
                      </span>
                    </td>
                    <td style={{ minWidth: 150 }}>
                      <div className="small">
                        {c.questionsAnswered}/{totalMarks} questions · {c.words} words
                      </div>
                      <div className="progress" aria-hidden="true">
                        <div style={{ width: `${(c.questionsAnswered / Math.max(1, totalMarks)) * 100}%` }} />
                      </div>
                    </td>
                    <td className="mono">{c.state === 'writing' ? formatDuration(Date.parse(c.deadline) - Date.now()) : '—'}</td>
                    <td className="small">{timeAgo(c.lastActivityAt)}</td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <span className="pill">{c.entries} witnessed</span>
                        {c.integrityEvents > 0 && <span className="pill pill-warn">{c.integrityEvents} exits</span>}
                        {c.voiceWarnings > 0 && (
                          <span className="pill pill-warn" title="Clips that didn't match the student's voiceprint or sounded like a recording">
                            {c.voiceWarnings} voice
                          </span>
                        )}
                        {c.verified === true && <span className="pill pill-ok">Verified</span>}
                        {c.verified === false && <span className="pill pill-bad">Mismatch</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">{exam.status === 'open' ? 'Waiting for students to join…' : 'Open the exam to let students join.'}</p>
        )}
      </section>
    </main>
  );
}
