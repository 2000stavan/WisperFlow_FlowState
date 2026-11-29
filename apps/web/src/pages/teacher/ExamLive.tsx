import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Announcement, CandidateStatus, Exam, LiveMessage, QuestionPaper, RubricItem, TimerChange } from '@lekhak/contracts';
import { RetentionSetting } from '../../components/Privacy';
import { formatDuration, timeAgo } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { alertsFor, isOffline } from '../../lib/live-alerts';
import { ExamStatusPill } from './Exams';
import { useLoad } from './Layout';

type ExamDetail = Exam & { paper: QuestionPaper; rubric?: RubricItem[] };

/** Invigilator view: join code, open/close, and every candidate's progress live. */
export function ExamLive() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: exam, error, setData } = useLoad<ExamDetail>(`/api/teacher/exams/${id}`);
  const [candidates, setCandidates] = useState<Map<string, CandidateStatus>>(new Map());
  const [connected, setConnected] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [draft, setDraft] = useState('');
  const [rubric, setRubric] = useState<Record<number, string> | null>(null);
  const [rubricSaved, setRubricSaved] = useState(false);
  /** Spoken by screen readers as they happen (audit C8); the last few stay visible. */
  const [alerts, setAlerts] = useState<{ at: number; text: string }[]>([]);
  const known = useRef<Map<string, CandidateStatus>>(new Map());
  const offline = useRef<Set<string>>(new Set());
  const raise = (texts: string[]) =>
    texts.length && setAlerts((list) => [...texts.map((text) => ({ at: Date.now(), text })), ...list].slice(0, 8));

  useEffect(() => {
    api.get<Announcement[]>(`/api/teacher/exams/${id}/announcements`).then(setAnnouncements, () => undefined);
  }, [id]);

  useEffect(() => {
    if (exam && rubric === null) setRubric(Object.fromEntries((exam.rubric ?? []).map((r) => [r.number, r.rubric])));
  }, [exam, rubric]);

  const announce = async () => {
    if (!draft.trim()) return;
    try {
      const sent = await api.post<Announcement>(`/api/teacher/exams/${id}/announcements`, { text: draft.trim() });
      setAnnouncements((list) => [...list, sent]);
      setDraft('');
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  const timer = async (c: CandidateStatus, change: TimerChange) => {
    try {
      const updated = await api.post<CandidateStatus>(`/api/teacher/sessions/${c.sessionId}/timer`, change);
      known.current.set(updated.sessionId, updated);
      setCandidates(new Map(known.current));
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  const saveRubric = async () => {
    if (!rubric) return;
    try {
      const questions = Object.entries(rubric).map(([number, text]) => ({ number: Number(number), rubric: text }));
      await api.put(`/api/teacher/exams/${id}/rubric`, { questions });
      setRubricSaved(true);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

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
        if (message.type === 'snapshot') {
          known.current = new Map(message.candidates.map((c) => [c.sessionId, c]));
        } else {
          raise(alertsFor(known.current.get(message.candidate.sessionId), message.candidate));
          known.current.set(message.candidate.sessionId, message.candidate);
        }
        setCandidates(new Map(known.current));
      };
    };
    connect();
    const timer = setInterval(() => {
      setTick((t) => t + 1);
      const now = Date.now();
      for (const c of known.current.values()) {
        const off = isOffline(c, now);
        if (off && !offline.current.has(c.sessionId)) raise([`${c.studentName} (roll ${c.rollNumber}) is offline.`]);
        if (!off && offline.current.has(c.sessionId) && c.state === 'writing') raise([`${c.studentName} (roll ${c.rollNumber}) is back online.`]);
        if (off) offline.current.add(c.sessionId);
        else offline.current.delete(c.sessionId);
      }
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
    if (status === 'closed' && !window.confirm('Close the exam? Students still writing will not be able to save any more changes.')) return;
    try {
      const updated = await api.post<Exam>(`/api/teacher/exams/${id}/status`, { status });
      if (exam) setData({ ...exam, ...updated });
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this exam and all its answers? This cannot be undone.')) return;
    try {
      await api.del(`/api/teacher/exams/${id}`);
      navigate('/teacher/exams');
    } catch (err) {
      setActionError(`The exam was not deleted. ${errorMessage(err)}`);
    }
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
          <a className="btn" href={`/api/teacher/exams/${id}/export`} download>
            Download results
          </a>
          <a
            className="btn"
            href={`/api/teacher/exams/${id}/box-export`}
            download
            title="Running the exam offline in the hall? This file carries the signed answers to the school's server (Exam box imports there)."
          >
            Download for the school server
          </a>
          <button className="btn btn-ghost" onClick={() => void remove()}>
            Delete exam
          </button>
        </div>
      </header>
      {actionError && (
        <p className="error-text" role="alert">
          {actionError}
        </p>
      )}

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

      <section className="card stack" aria-labelledby="announce-heading">
        <h2 id="announce-heading">Announce to everyone</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void announce();
          }}
        >
          <label className="sr-only" htmlFor="announcement">
            Announcement
          </label>
          <input
            id="announcement"
            className="input"
            style={{ flex: 1, minWidth: 220 }}
            maxLength={500}
            value={draft}
            placeholder="e.g. Ten minutes left. Check your answers."
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" disabled={!draft.trim()}>
            Speak to all candidates
          </button>
        </form>
        {announcements.length > 0 && (
          <ul className="small muted">
            {announcements.map((a) => (
              <li key={a.id}>
                {new Date(a.createdAt).toLocaleTimeString()}: {a.text}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card stack">
        <div className="spread">
          <h2>Candidates</h2>
          <span className={`pill ${connected ? 'pill-ok' : 'pill-warn'}`}>
            <span className="dot" />
            {connected ? 'Live' : 'Reconnecting…'}
          </span>
        </div>
        <div role="log" aria-live="polite" aria-label="Alerts" className={alerts.length ? 'stack-sm' : 'sr-only'}>
          {alerts.slice(0, 3).map((a) => (
            <p key={`${a.at}-${a.text}`} className="small banner banner-warn" style={{ margin: 0 }}>
              {new Date(a.at).toLocaleTimeString()} · {a.text}
            </p>
          ))}
        </div>
        {list.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Roll</th>
                  <th scope="col">Student</th>
                  <th scope="col">Status</th>
                  <th scope="col">Progress</th>
                  <th scope="col">Time left</th>
                  <th scope="col">Last activity</th>
                  <th scope="col">Integrity</th>
                  <th scope="col">Time controls</th>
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
                    <td className="mono">
                      {c.paused ? 'Paused' : c.state === 'writing' ? formatDuration(Date.parse(c.deadline) - Date.now()) : '—'}
                    </td>
                    <td className="small">{timeAgo(c.lastActivityAt)}</td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <span className="pill">{c.entries} witnessed</span>
                        {/* Audit B3: a page that stopped checking in (every 5 s) is offline; one that did but still holds changes is not syncing. */}
                        {isOffline(c, Date.now()) && (
                          <span className="pill pill-bad" title="The exam page hasn't reached the server recently: laptop asleep, closed, or off the network. Its work is kept on the laptop.">
                            offline {timeAgo(c.lastSeenAt)}
                          </span>
                        )}
                        {c.state === 'writing' && c.unsynced > 0 && (
                          <span className="pill pill-warn" title="Changes or recordings on the laptop that haven't reached the server yet">
                            {c.unsynced} not synced
                          </span>
                        )}
                        {c.integrityEvents > 0 && <span className="pill pill-warn">{c.integrityEvents} exits</span>}
                        {c.joins > 1 && (
                          <span
                            className="pill pill-warn"
                            title="This exam was opened again (each opening signs the previous device out): a browser restart, or another device. Check with the student."
                          >
                            opened {c.joins}×
                          </span>
                        )}
                        {c.voiceWarnings > 0 && (
                          <span className="pill pill-warn" title="Clips that didn't match the student's voiceprint or sounded like a recording">
                            {c.voiceWarnings} voice
                          </span>
                        )}
                        {c.verified === true && <span className="pill pill-ok">Verified</span>}
                        {c.verified === false && <span className="pill pill-bad">Mismatch</span>}
                        {c.submittedBy === 'server' && <span className="pill" title="Submitted by the server when time ran out">Auto-submitted</span>}
                      </div>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {c.state !== 'submitted' && (
                        <div className="row" style={{ gap: 6 }}>
                          <button
                            className="btn btn-small"
                            aria-label={`${c.paused ? 'Resume' : 'Pause'} ${c.studentName}'s exam`}
                            onClick={() => void timer(c, { action: c.paused ? 'resume' : 'pause' })}
                          >
                            {c.paused ? 'Resume' : 'Pause'}
                          </button>
                          <button
                            className="btn btn-small"
                            aria-label={`Give ${c.studentName} 5 more minutes`}
                            onClick={() => void timer(c, { action: 'extend', minutes: 5 })}
                          >
                            +5 min
                          </button>
                        </div>
                      )}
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

      <section className="card stack" aria-labelledby="rubric-heading">
        <h2 id="rubric-heading">Marking scheme</h2>
        <p className="small muted">
          Optional. Used by the AI marking assistant on each answer's review page; the AI only suggests, you decide. Students never see it.
        </p>
        {exam.paper.questions.map((q) => (
          <div key={q.id} className="stack" style={{ gap: 4 }}>
            <label htmlFor={`rubric-${q.number}`}>
              Q{q.number}. {q.text} ({q.marks})
            </label>
            <textarea
              id={`rubric-${q.number}`}
              className="textarea"
              rows={2}
              maxLength={2000}
              value={rubric?.[q.number] ?? ''}
              onChange={(e) => {
                setRubricSaved(false);
                setRubric({ ...(rubric ?? {}), [q.number]: e.target.value });
              }}
            />
          </div>
        ))}
        <div className="row">
          <button className="btn" onClick={() => void saveRubric()}>
            Save marking scheme
          </button>
          <span className="small muted" role="status">{rubricSaved ? 'Saved.' : ''}</span>
        </div>
      </section>
      <RetentionSetting exam={exam} onChange={(updated) => setData({ ...exam, ...updated })} />
    </main>
  );
}
