import { useState } from 'react';
import type { RosterImport as Result } from '@lekhak/contracts';
import { api, errorMessage } from '../lib/api';

/** Add a class from a CSV file (TASKS 7.3): preview every row, then add the ones without problems. */
export function RosterImport({ onDone }: { onDone: () => void }) {
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<number | null>(null);

  const check = async (text: string) => {
    setError(null);
    setAdded(null);
    try {
      setPreview(await api.post<Result>('/api/teacher/students/import', { csv: text }));
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const commit = async () => {
    if (!csv) return;
    try {
      const result = await api.post<Result>('/api/teacher/students/import', { csv, commit: true });
      setAdded(result.created);
      setPreview(null);
      setCsv(null);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const good = preview?.rows.filter((r) => r.status === 'new').length ?? 0;
  return (
    <section className="card stack" aria-labelledby="roster-heading">
      <h2 id="roster-heading">Import a class from a CSV file</h2>
      <p className="small muted">
        Columns: <code>name</code>, <code>roll number</code>, and optionally <code>language</code> (e.g. Hindi or hi-IN), <code>needs</code>,{' '}
        <code>keyterms</code> (separated by <code>|</code>). Nothing is added until you confirm.
      </p>
      <label className="btn file-btn" style={{ alignSelf: 'flex-start' }}>
        Choose CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const text = await file.text();
            setFileName(file.name);
            setCsv(text);
            await check(text);
            e.target.value = '';
          }}
        />
      </label>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {added !== null && (
        <p className="banner banner-ok" role="status">
          Added {added} {added === 1 ? 'student' : 'students'}.
        </p>
      )}
      {preview && (
        <>
          <p role="status">
            {fileName}: {good} to add, {preview.rows.length - good} with problems (they won’t be added).
          </p>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Line</th>
                  <th scope="col">Roll</th>
                  <th scope="col">Name</th>
                  <th scope="col">Language</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} className={r.status === 'new' ? '' : 'roster-error'}>
                    <td>{r.line}</td>
                    <td className="mono">{r.rollNumber}</td>
                    <td>{r.name}</td>
                    <td>{r.language}</td>
                    <td>{r.status === 'new' ? 'Will be added' : r.error}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button className="btn btn-primary" disabled={!good} onClick={() => void commit()}>
              Add {good} {good === 1 ? 'student' : 'students'}
            </button>
            <button className="btn btn-ghost" onClick={() => setPreview(null)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </section>
  );
}
