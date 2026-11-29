import { useState, type FormEvent } from 'react';
import { LANGUAGE_NAMES, Language, type GuardianConsent, type Student, type StudentInput } from '@lekhak/contracts';
import { GuardianFields, guardianSummary } from '../../components/GuardianFields';
import { RosterImport } from '../../components/RosterImport';
import { ChipsInput } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useLoad } from './Layout';

const EMPTY: StudentInput = { name: '', rollNumber: '', language: 'en-IN', needs: '', keyterms: [], removeGuardian: false };

export function Students() {
  const { data: students, error, reload } = useLoad<Student[]>('/api/teacher/students');
  const [editing, setEditing] = useState<{ id: string | null; input: StudentInput; hasPin?: boolean; guardian?: GuardianConsent | null } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError(null);
    try {
      if (editing.id) await api.put(`/api/teacher/students/${editing.id}`, editing.input);
      else await api.post('/api/teacher/students', editing.input);
      setEditing(null);
      await reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: Student) => {
    if (!window.confirm(`Delete ${s.name} (${s.rollNumber}) and everything about them: exam answers, recordings, transcripts and voiceprint? This cannot be undone. (Use Export first if they asked for a copy.)`)) return;
    setRemoveError(null);
    try {
      await api.del(`/api/teacher/students/${s.id}`);
      await reload();
    } catch (err) {
      setRemoveError(`${s.name} was not deleted. ${errorMessage(err)}`);
    }
  };

  const input = editing?.input;
  const set = (patch: Partial<StudentInput>) => editing && setEditing({ ...editing, input: { ...editing.input, ...patch } });

  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <h1>Students</h1>
          <p>Students join exams with their roll number. Their voice profile helps speech recognition.</p>
        </div>
        {!editing && (
          <button className="btn btn-primary" onClick={() => setEditing({ id: null, input: EMPTY })}>
            Add student
          </button>
        )}
      </header>

      {!editing && <RosterImport onDone={() => void reload()} />}

      {editing && input && (
        <form className="card stack" onSubmit={save}>
          <h2>{editing.id ? 'Edit student' : 'New student'}</h2>
          <div className="form-grid">
            <label className="field">
              <span>Name</span>
              <input className="input" value={input.name} onChange={(e) => set({ name: e.target.value })} required />
            </label>
            <label className="field">
              <span>Roll number</span>
              <input className="input" value={input.rollNumber} onChange={(e) => set({ rollNumber: e.target.value })} required />
            </label>
            <label className="field">
              <span>Main language</span>
              <select className="select" value={input.language} onChange={(e) => set({ language: e.target.value as Language })}>
                {Language.options.map((l) => (
                  <option key={l} value={l}>
                    {LANGUAGE_NAMES[l]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            <span>Joining PIN (optional)</span>
            <input
              className="input"
              inputMode="numeric"
              autoComplete="off"
              value={input.pin ?? ''}
              onChange={(e) => set({ pin: e.target.value.replace(/\D/g, '').slice(0, 8) })}
              placeholder={editing.hasPin ? 'Set: type a new one, or leave empty to keep it' : '4 to 8 digits'}
            />
            <span className="hint">
              With a PIN, knowing this student's roll and the exam code isn't enough to open their exam on another device. Tell the student their PIN privately.
              {editing.hasPin && (
                <>
                  {' '}
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => set({ pin: '' })}>
                    Remove PIN
                  </button>
                </>
              )}
            </span>
          </label>
          <GuardianFields input={input} saved={editing.guardian ?? null} set={set} />
          <label className="field">
            <span>Access needs</span>
            <input className="input" value={input.needs} onChange={(e) => set({ needs: e.target.value })} placeholder="e.g. blind, uses NVDA; 20 minutes extra time" />
          </label>
          <ChipsInput
            label="Voice profile"
            value={input.keyterms}
            onChange={(keyterms) => set({ keyterms })}
            hint="Names and words this student says often (their own name, their village, favourite subjects). Recognition favours them in every exam."
          />
          {formError && (
            <p className="error-text" role="alert">
              {formError}
            </p>
          )}
          <div className="row">
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save student'}
            </button>
            <button type="button" className="btn" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <section className="card">
        {(error || removeError) && (
          <p className="error-text" role="alert">
            {error ?? removeError}
          </p>
        )}
        {!students && !error && (
          <p className="empty" role="status">
            Loading…
          </p>
        )}
        {students?.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Roll</th>
                  <th scope="col">Name</th>
                  <th scope="col">Language</th>
                  <th scope="col">Needs</th>
                  <th scope="col">Voice profile</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id}>
                    <td className="mono">{s.rollNumber}</td>
                    <td>
                      <strong>{s.name}</strong>
                    </td>
                    <td>{LANGUAGE_NAMES[s.language]}</td>
                    <td className="small">
                      {s.needs || <span className="muted">—</span>}
                      {s.minor && (
                        <div>
                          {s.guardian ? (
                            <span className="pill" title={guardianSummary(s.guardian)}>
                              Under 18 · guardian consent recorded
                            </span>
                          ) : (
                            <span className="pill pill-warn">Under 18 · no guardian consent</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="small">{s.keyterms.length ? `${s.keyterms.length} words` : <span className="muted">—</span>}</td>
                    <td>
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn btn-sm" onClick={() =>
                            setEditing({
                              id: s.id,
                              hasPin: s.hasPin,
                              guardian: s.guardian,
                              input: { name: s.name, rollNumber: s.rollNumber, language: s.language, needs: s.needs, keyterms: s.keyterms, minor: s.minor, removeGuardian: false },
                            })
                          }
                          aria-label={`Edit ${s.name}`}>
                          Edit
                        </button>
                        <a className="btn btn-sm" href={`/api/teacher/students/${s.id}/export`} download title="Everything Lekhak holds about this student, as a ZIP" aria-label={`Export data for ${s.name}`}>
                          Export data
                        </a>
                        <button className="btn btn-sm btn-danger" onClick={() => void remove(s)} aria-label={`Delete ${s.name}`}>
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
          students && <p className="empty">No students yet. Add your class to let them join exams.</p>
        )}
      </section>
    </main>
  );
}
