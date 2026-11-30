import { useState, type FormEvent } from 'react';
import { LANGUAGE_NAMES, type Language, type Lesson, type LessonInput, type LessonQuestion, type LessonQuizStat } from '@lekhak/contracts';
import { api, errorMessage } from '../../lib/api';
import { languageMismatch } from '../../lib/lesson-commands';
import { useLoad } from './Layout';

const EMPTY: LessonInput = { title: '', subject: '', language: 'en-IN', text: '' };


/**
 * Lesson mode, teacher side: write or paste a lesson, share it with a code, and see what students asked about it
 * (no names). Students open it at /lesson, listen section by section and ask questions by voice.
 */
export function Lessons() {
  const { data: lessons, error, reload } = useLoad<Lesson[]>('/api/teacher/lessons');
  const [editing, setEditing] = useState<{ id: string | null; input: LessonInput } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [questionsFor, setQuestionsFor] = useState<Lesson | null>(null);
  const [questions, setQuestions] = useState<LessonQuestion[] | null>(null);
  const [quizFor, setQuizFor] = useState<Lesson | null>(null);
  const [quizStats, setQuizStats] = useState<LessonQuizStat[] | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setMessage(null);
    try {
      const saved = editing.id
        ? await api.put<Lesson>(`/api/teacher/lessons/${editing.id}`, editing.input)
        : await api.post<Lesson>('/api/teacher/lessons', editing.input);
      setEditing(null);
      setMessage(`Saved “${saved.title}”: ${saved.sections.length} ${saved.sections.length === 1 ? 'section' : 'sections'}.`);
      await reload();
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const share = async (lesson: Lesson, shared: boolean) => {
    try {
      const updated = await api.post<Lesson>(`/api/teacher/lessons/${lesson.id}/share`, { shared });
      setMessage(shared ? `“${updated.title}” is shared. Students open /lesson and type ${updated.shareCode}.` : `“${updated.title}” is no longer shared.`);
      await reload();
    } catch (err) {
      setMessage(errorMessage(err));
    }
  };

  const remove = async (lesson: Lesson) => {
    if (!window.confirm(`Delete the lesson “${lesson.title}” and the questions asked about it? This can't be undone.`)) return;
    try {
      await api.del(`/api/teacher/lessons/${lesson.id}`);
      setEditing(null);
      if (questionsFor?.id === lesson.id) setQuestionsFor(null);
      if (quizFor?.id === lesson.id) setQuizFor(null);
      setMessage(`Deleted “${lesson.title}”.`);
      await reload();
    } catch (err) {
      setMessage(errorMessage(err));
    }
  };

  const showQuestions = async (lesson: Lesson) => {
    setQuestionsFor(lesson);
    setQuestions(null);
    try {
      setQuestions(await api.get<LessonQuestion[]>(`/api/teacher/lessons/${lesson.id}/questions`));
    } catch (err) {
      setMessage(errorMessage(err));
    }
  };

  const showQuiz = async (lesson: Lesson) => {
    setQuizFor(lesson);
    setQuizStats(null);
    try {
      setQuizStats(await api.get<LessonQuizStat[]>(`/api/teacher/lessons/${lesson.id}/quiz`));
    } catch (err) {
      setMessage(errorMessage(err));
    }
  };

  const set = (patch: Partial<LessonInput>) => editing && setEditing({ ...editing, input: { ...editing.input, ...patch } });

  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <h1>Lessons</h1>
          <p>Share a lesson with a code. Students listen to it section by section and ask about it by voice.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing({ id: null, input: EMPTY })}>
          New lesson
        </button>
      </header>

      {message && (
        <p className="banner" role="status">
          {message}
        </p>
      )}

      {editing && (
        <form className="card stack" onSubmit={save} aria-labelledby="lesson-editor">
          <h2 id="lesson-editor">{editing.id ? 'Edit lesson' : 'New lesson'}</h2>
          <div className="form-grid">
            <label className="field">
              <span>Title</span>
              <input className="input" value={editing.input.title} onChange={(e) => set({ title: e.target.value })} required placeholder="The decline of the Mughal Empire" />
            </label>
            <label className="field">
              <span>Subject</span>
              <input className="input" value={editing.input.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="History" />
            </label>
          </div>
          <label className="field">
            <span>Language the lesson is written in</span>
            <select className="select" value={editing.input.language} onChange={(e) => set({ language: e.target.value as Language })}>
              {Object.entries(LANGUAGE_NAMES).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
            <span className="hint">Students choose the language they listen in; Lekhak translates the lesson for them.</span>
            {languageMismatch(editing.input.text, editing.input.language) && (
              <span className="error-text" role="alert">
                {languageMismatch(editing.input.text, editing.input.language)}
              </span>
            )}
          </label>
          <label className="field">
            <span>Lesson text</span>
            <textarea
              className="textarea"
              rows={14}
              value={editing.input.text}
              onChange={(e) => set({ text: e.target.value })}
              required
              lang={editing.input.language}
              aria-describedby="lesson-text-hint"
              placeholder={'# Why the empire grew weak\nAfter Aurangzeb died in 1707, the rulers who came after him were weak…\n\n# Invasions\nIn 1739 Nadir Shah invaded Delhi…'}
            />
            <span id="lesson-text-hint" className="hint">
              Start a line with # (or a number, like “1. Causes”) to begin a new section. Students move between sections by voice.
            </span>
          </label>
          <div className="row">
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save lesson'}
            </button>
            <button type="button" className="btn" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <section className="card">
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {!lessons && !error && (
          <p className="empty" role="status">
            Loading…
          </p>
        )}
        {lessons?.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Lesson</th>
                  <th scope="col">Language</th>
                  <th scope="col">Sections</th>
                  <th scope="col">Lesson code</th>
                  <th scope="col">Questions asked</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {lessons.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <strong>{l.title}</strong>
                      <div className="small muted">{l.subject}</div>
                    </td>
                    <td className="small">{LANGUAGE_NAMES[l.language]}</td>
                    <td>{l.sections.length}</td>
                    <td>{l.shareCode ? <span className="mono">{l.shareCode}</span> : <span className="small muted">Not shared</span>}</td>
                    <td>
                      {l.questionCount ? (
                        <button className="btn btn-sm" onClick={() => void showQuestions(l)}>
                          {l.questionCount} · Show
                        </button>
                      ) : (
                        <span className="small muted">None yet</span>
                      )}
                    </td>
                    <td>
                      <div className="row">
                        <button className="btn btn-sm" onClick={() => setEditing({ id: l.id, input: { title: l.title, subject: l.subject, language: l.language, text: l.text } })}>
                          Edit
                        </button>
                        <button className="btn btn-sm" onClick={() => void showQuiz(l)}>
                          Quiz results
                        </button>
                        <button className="btn btn-sm" onClick={() => void share(l, !l.shareCode)}>
                          {l.shareCode ? 'Stop sharing' : 'Share'}
                        </button>
                        <button className="btn btn-sm btn-danger" onClick={() => void remove(l)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          lessons && <p className="empty">No lessons yet. Use “New lesson” to write or paste one.</p>
        )}
      </section>

      {quizFor && (
        <section className="card stack" aria-labelledby="lesson-quiz-results">
          <div className="spread">
            <h2 id="lesson-quiz-results">Quiz results for “{quizFor.title}”</h2>
            <button className="btn btn-sm" onClick={() => setQuizFor(null)}>
              Close
            </button>
          </div>
          <p className="small muted">
            Students say “quiz me” while listening. How their answers went, section by section; no names or answers are kept. Sections where fewer than half are right may need going over in class.
          </p>
          {!quizStats ? (
            <p className="empty" role="status">
              Loading…
            </p>
          ) : quizStats.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Section</th>
                    <th scope="col">Answers</th>
                    <th scope="col">Right</th>
                    <th scope="col">Partly right</th>
                    <th scope="col">
                      <span className="sr-only">Note</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {quizStats.map((s) => {
                    const sec = quizFor.sections[s.section];
                    const share = s.answered ? Math.round((100 * s.right) / s.answered) : 0;
                    return (
                      <tr key={s.section}>
                        <td>
                          {s.section + 1}
                          {sec ? `. ${sec.heading || sec.text.slice(0, 48)}` : ''}
                        </td>
                        <td>{s.answered}</td>
                        <td>
                          {s.right} ({share}%)
                        </td>
                        <td>{s.partly}</td>
                        <td>{s.answered >= 3 && share < 50 ? <span className="pill pill-warn">Go over again</span> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty">No quiz answers yet.</p>
          )}
        </section>
      )}

      {questionsFor && (
        <section className="card stack" aria-labelledby="lesson-questions">
          <div className="spread">
            <h2 id="lesson-questions">Questions about “{questionsFor.title}”</h2>
            <button className="btn btn-sm" onClick={() => setQuestionsFor(null)}>
              Close
            </button>
          </div>
          <p className="small muted">What students asked, newest first. No names are kept. Questions the lesson didn't answer may show what to add.</p>
          {!questions ? (
            <p className="empty" role="status">
              Loading…
            </p>
          ) : questions.length ? (
            <ul className="stack-sm" style={{ paddingLeft: 18 }}>
              {questions.map((q, i) => (
                <li key={i}>
                  {q.question}{' '}
                  <span className="small muted">
                    · section {q.section + 1}
                    {!q.covered && ' · not in the lesson'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">No questions yet.</p>
          )}
        </section>
      )}
    </main>
  );
}
