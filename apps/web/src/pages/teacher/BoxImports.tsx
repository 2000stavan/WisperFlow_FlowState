import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { BoxImportDetail, BoxImportSummary, PublicKey } from '@lekhak/contracts';
import { AnswerView, useTitle } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useLoad } from './Layout';

/**
 * Audit B8, the school's side: import the signed results of an exam run offline on an exam box in the hall.
 * Every seal is checked with the box's key on import; the key ID typed here, read off the box's screen, is
 * what makes the check mean something.
 */
export function BoxImports() {
  useTitle('Exam box imports');
  const { data: imports, error, reload } = useLoad<BoxImportSummary[]>('/api/teacher/box-imports');
  const [file, setFile] = useState<File | null>(null);
  const [keyId, setKeyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [ownKey, setOwnKey] = useState<string | null>(null);

  useEffect(() => {
    api.get<PublicKey>('/api/public-key').then((k) => setOwnKey(k.keyId), () => undefined);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setFormError(null);
    try {
      const bundle = JSON.parse(await file.text()) as unknown;
      await api.post('/api/teacher/box-imports', { bundle, expectedKeyId: keyId });
      setFile(null);
      setKeyId('');
      await reload();
    } catch (err) {
      setFormError(err instanceof SyntaxError ? 'That file is not an exam box download.' : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <h1>Exam box imports</h1>
          <p>Results of exams run offline on a laptop in the hall, brought here with every signature checked.</p>
        </div>
      </header>

      <section className="card stack-sm" aria-labelledby="how-heading">
        <h2 id="how-heading">How it works</h2>
        <ol>
          <li>In the hall, a laptop runs Lekhak without internet: that is the exam box. Students join it over the hall&rsquo;s Wi-Fi.</li>
          <li>
            After the exam, on the exam box, open the exam and press <strong>Download for the school server</strong>. Note the box&rsquo;s{' '}
            <strong>key ID</strong> (on its Exam box imports page).
          </li>
          <li>Here, choose that file and type the key ID. Every answer sheet&rsquo;s signature is checked before anything is saved.</li>
        </ol>
        {ownKey && (
          <p className="small muted">
            This server&rsquo;s own key ID (if it is the exam box): <code>{ownKey}</code>
          </p>
        )}
      </section>

      <form className="card stack-sm" onSubmit={submit} aria-labelledby="import-heading">
        <h2 id="import-heading">Import results</h2>
        <div className="form-grid">
          <label className="field">
            <span>Exam box download (.lekhak-box.json)</span>
            <input className="input" type="file" accept=".json,application/json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
          </label>
          <label className="field">
            <span>Exam box key ID</span>
            <input className="input mono" value={keyId} onChange={(e) => setKeyId(e.target.value)} required autoComplete="off" />
          </label>
        </div>
        {formError && (
          <p className="error-text" role="alert">
            {formError}
          </p>
        )}
        <div className="row">
          <button className="btn btn-primary" disabled={busy || !file || !keyId.trim()}>
            {busy ? 'Checking signatures…' : 'Check and import'}
          </button>
        </div>
      </form>

      <section className="card">
        {error && <p className="error-text">{error}</p>}
        {!imports && !error && (
          <p className="empty" role="status">
            Loading…
          </p>
        )}
        {imports?.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Exam</th>
                  <th scope="col">Answers</th>
                  <th scope="col">Exam box key</th>
                  <th scope="col">Imported</th>
                </tr>
              </thead>
              <tbody>
                {imports.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <Link to={`/teacher/box-imports/${i.id}`}>
                        <strong>{i.examTitle}</strong>
                      </Link>
                    </td>
                    <td>{i.results}</td>
                    <td className="mono small">{i.keyId}</td>
                    <td className="small">{new Date(i.importedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          imports && <p className="empty">Nothing imported yet.</p>
        )}
      </section>
    </main>
  );
}

export function BoxImportView() {
  const { id } = useParams();
  const { data, error } = useLoad<BoxImportDetail>(`/api/teacher/box-imports/${id}`);
  useTitle(data ? `${data.examTitle} · exam box` : 'Exam box import');
  if (error) return <main className="page"><p className="banner banner-bad">{error}</p></main>;
  if (!data) return <main className="page"><p className="muted" role="status">Loading…</p></main>;
  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <p className="small">
            <Link to="/teacher/box-imports">← Exam box imports</Link>
          </p>
          <h1>{data.examTitle}</h1>
          <p>
            {data.results} answers from exam box <code>{data.keyId}</code> · exported {new Date(data.exportedAt).toLocaleString()}
          </p>
        </div>
      </header>
      <p className="banner banner-ok" role="status">
        <strong>Signatures checked.</strong> Every answer below is exactly the one the exam box signed when the student submitted.
      </p>
      {data.rows.map((r) => (
        <section className="card stack-sm" key={r.rollNumber} aria-label={`${r.name}, roll ${r.rollNumber}`}>
          <div className="spread">
            <h2>
              {r.name} <span className="muted">· Roll {r.rollNumber}</span>
            </h2>
            <span className={`pill ${r.verified === false ? 'pill-bad' : 'pill-ok'}`}>
              {r.verified === false ? 'Exam box found a mismatch' : 'Verified on the exam box'}
            </span>
          </div>
          <p className="small muted">
            Submitted {new Date(r.submittedAt).toLocaleString()}
            {r.submittedBy === 'server' ? ' by the exam box when time ran out' : ''}
          </p>
          {data.paper.questions.map((q) => {
            const answer = r.document.answers.find((a) => a.number === q.number);
            return (
              <div key={q.id} className="stack-sm">
                <h3 lang={q.lang}>
                  Q{q.number}. {q.text}
                </h3>
                <div className="answer">{answer ? <AnswerView answer={answer} lang={q.lang} /> : <p className="muted">No answer.</p>}</div>
              </div>
            );
          })}
        </section>
      ))}
    </main>
  );
}
