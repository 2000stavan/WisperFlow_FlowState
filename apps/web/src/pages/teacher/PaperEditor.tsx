import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { LANGUAGE_NAMES, Language, type Paper, type PaperImport, type QuestionInput } from '@lekhak/contracts';
import { ChipsInput } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

interface Draft {
  title: string;
  subject: string;
  questions: QuestionInput[];
}

const blankQuestion = (lang: Language = 'en-IN'): QuestionInput => ({ text: '', marks: 1, lang, terms: [] });

export function PaperEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>({ title: '', subject: '', questions: [blankQuestion()] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [scan, setScan] = useState<PaperImport | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!id) return;
    api
      .get<Paper>(`/api/teacher/papers/${id}`)
      .then((p) => setDraft({ title: p.title, subject: p.subject, questions: p.questions.map(({ text, marks, lang, terms, words, options }) => ({ text, marks, lang, terms, words, options })) }))
      .catch((err) => setError(errorMessage(err)));
  }, [id]);

  // Poll a running scan import until it finishes.
  useEffect(() => {
    if (!scan || scan.status === 'done' || scan.status === 'failed') return;
    const timer = setTimeout(async () => {
      try {
        const next = await api.get<PaperImport>(`/api/teacher/imports/${scan.id}`);
        setScan(next);
        if (next.status === 'done' && next.draft) {
          setDraft({ title: next.draft.title, subject: next.draft.subject, questions: next.draft.questions });
        }
      } catch (err) {
        setError(errorMessage(err));
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [scan]);

  const upload = async (file: File) => {
    setError(null);
    try {
      const started = await api.upload<PaperImport>(`/api/teacher/papers/import?name=${encodeURIComponent(file.name)}`, file, file.type || 'application/pdf');
      setScan(started);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const setQuestion = (index: number, patch: Partial<QuestionInput>) =>
    setDraft({ ...draft, questions: draft.questions.map((q, i) => (i === index ? { ...q, ...patch } : q)) });

  const move = (index: number, delta: number) => {
    const questions = [...draft.questions];
    const [q] = questions.splice(index, 1);
    questions.splice(index + delta, 0, q!);
    setDraft({ ...draft, questions });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('Saving… (AI is preparing vocabulary for each question)');
    setError(null);
    try {
      const body = { ...draft, generateTerms: true };
      const saved = id ? await api.put<Paper>(`/api/teacher/papers/${id}`, body) : await api.post<Paper>('/api/teacher/papers', body);
      setDraft({ title: saved.title, subject: saved.subject, questions: saved.questions.map(({ text, marks, lang, terms, words, options }) => ({ text, marks, lang, terms, words, options })) });
      if (!id) navigate(`/teacher/papers/${saved.id}`, { replace: true });
      setBusy('Saved.');
      setTimeout(() => setBusy(null), 1500);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  const regenerate = async () => {
    if (!id) return;
    setBusy('Asking AI for subject vocabulary…');
    try {
      const saved = await api.post<Paper>(`/api/teacher/papers/${id}/terms`);
      setDraft({ ...draft, questions: saved.questions.map(({ text, marks, lang, terms, words, options }) => ({ text, marks, lang, terms, words, options })) });
      setBusy(null);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!id || !window.confirm('Delete this paper? Exams already created from it keep their own copy.')) return;
    try {
      await api.del(`/api/teacher/papers/${id}`);
      navigate('/teacher/papers');
    } catch (err) {
      setError(`The paper was not deleted. ${errorMessage(err)}`);
    }
  };

  const scanning = scan && (scan.status === 'reading' || scan.status === 'structuring');

  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <h1>{id ? 'Edit paper' : 'New question paper'}</h1>
          <p>Each question gets AI-generated subject vocabulary so speech recognition hears names and terms correctly.</p>
        </div>
        {id && (
          <button className="btn btn-danger" onClick={() => void remove()}>
            Delete paper
          </button>
        )}
      </header>

      {!id && (
        <section className="card stack-sm">
          <h2>Scan a printed paper</h2>
          <p className="muted">Upload a PDF or photo. Sarvam Vision reads it (English and Indian languages) and AI turns it into questions you can check below.</p>
          <div className="row">
            <input ref={fileInput} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            <button className="btn" disabled={Boolean(scanning)} onClick={() => fileInput.current?.click()}>
              Upload PDF or image
            </button>
            {scan && (
              <span className={`pill ${scan.status === 'failed' ? 'pill-bad' : scan.status === 'done' ? 'pill-ok' : 'pill-warn'}`} role="status">
                {scan.status === 'reading' && `Reading ${scan.fileName}…`}
                {scan.status === 'structuring' && 'Finding the questions…'}
                {scan.status === 'done' && 'Done: check the questions below, then save'}
                {scan.status === 'failed' && `Could not read it: ${scan.error}`}
              </span>
            )}
          </div>
        </section>
      )}

      <form className="stack" onSubmit={save}>
        <section className="card stack">
          <div className="form-grid">
            <label className="field">
              <span>Title</span>
              <input className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required placeholder="Class 10 History, Unit 3" />
            </label>
            <label className="field">
              <span>Subject</span>
              <input className="input" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} placeholder="History" />
            </label>
          </div>
        </section>

        {draft.questions.map((q, index) => (
          <section className="card stack" key={index}>
            <div className="spread">
              <h2>Question {index + 1}</h2>
              <div className="row">
                <button type="button" className="btn btn-sm" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move question ${index + 1} up`}>
                  ↑
                </button>
                <button type="button" className="btn btn-sm" disabled={index === draft.questions.length - 1} onClick={() => move(index, 1)} aria-label={`Move question ${index + 1} down`}>
                  ↓
                </button>
                <button type="button" className="btn btn-sm btn-danger" disabled={draft.questions.length === 1} aria-label={`Remove question ${index + 1}`} onClick={() => setDraft({ ...draft, questions: draft.questions.filter((_, i) => i !== index) })}>
                  Remove
                </button>
              </div>
            </div>
            <label className="field">
              <span>Question</span>
              <textarea className="textarea" value={q.text} onChange={(e) => setQuestion(index, { text: e.target.value })} required lang={q.lang} />
            </label>
            <div className="form-grid">
              <label className="field">
                <span>Marks</span>
                <input className="input" type="number" min={0} step={0.5} value={q.marks} onChange={(e) => setQuestion(index, { marks: Number(e.target.value) })} />
              </label>
              <label className="field">
                <span>Words (about)</span>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={5000}
                  step={10}
                  value={q.words ?? ''}
                  placeholder="Optional"
                  onChange={(e) => setQuestion(index, { words: e.target.value ? Math.round(Number(e.target.value)) : null })}
                  aria-describedby={`words-hint-${index}`}
                />
                <span className="hint" id={`words-hint-${index}`}>
                  Read out with the question; the student can ask how many words they have.
                </span>
              </label>
              <label className="field">
                <span>Language</span>
                <select className="select" value={q.lang} onChange={(e) => setQuestion(index, { lang: e.target.value as Language })}>
                  {Language.options.map((l) => (
                    <option key={l} value={l}>
                      {LANGUAGE_NAMES[l]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field">
              <span>Multiple-choice options (optional, one per line)</span>
              <textarea
                className="textarea"
                rows={3}
                lang={q.lang}
                value={(q.options ?? []).join('\n')}
                onChange={(e) => {
                  const lines = e.target.value.split('\n');
                  setQuestion(index, { options: lines.some((l) => l.trim()) ? lines.slice(0, 8) : null });
                }}
                onBlur={() => {
                  const kept = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
                  setQuestion(index, { options: kept.length ? kept : null });
                }}
                aria-describedby={`options-hint-${index}`}
              />
              <span className="hint" id={`options-hint-${index}`}>
                2 to 8 options. They are read out as A, B, C…; the student says &ldquo;answer B&rdquo;. Leave empty for a written answer.
              </span>
            </label>
            <ChipsInput
              label="Subject vocabulary"
              value={q.terms}
              onChange={(terms) => setQuestion(index, { terms })}
              hint={q.terms.length ? 'Used to tune speech recognition for this question.' : 'Leave empty and AI fills this in when you save.'}
            />
          </section>
        ))}

        <div className="row">
          <button type="button" className="btn" onClick={() => setDraft({ ...draft, questions: [...draft.questions, blankQuestion(draft.questions.at(-1)?.lang)] })}>
            Add question
          </button>
          {id && (
            <button type="button" className="btn" onClick={() => void regenerate()} disabled={Boolean(busy)}>
              Regenerate vocabulary with AI
            </button>
          )}
        </div>

        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button className="btn btn-primary btn-lg" disabled={Boolean(busy) || Boolean(scanning)}>
            Save paper
          </button>
          {busy && (
            <span className="muted" role="status">
              {busy}
            </span>
          )}
        </div>
      </form>
    </main>
  );
}
