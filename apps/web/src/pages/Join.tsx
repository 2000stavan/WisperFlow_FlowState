import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Brand, useTitle } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { DisplayControls } from '../lib/prefs';

export function JoinPage() {
  useTitle('Join your exam');
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/candidate/join', { joinCode, rollNumber, pin: pin || undefined });
      navigate('/exam');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="public">
      <header className="public-top">
        <Brand />
        <DisplayControls />
      </header>
      <main className="public-main">
        <form className="card narrow stack" onSubmit={submit}>
          <div className="stack-sm">
            <h1>Join your exam</h1>
            <p className="muted">Your teacher or invigilator gives you the exam code.</p>
            <p className="small">
              <Link to="/rights">Your rights in exams</Link>: extra time, a scribe or a computer, and how to ask.
            </p>
            <p className="hint">
              When you speak your answers, each recording is kept, locked so only your teacher can play it, until your teacher deletes it.
            </p>
          </div>
          <label className="field">
            <span>Exam code</span>
            <input
              className="input code-input"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              maxLength={12}
              autoComplete="off"
              autoFocus
              required
              aria-describedby="code-hint"
            />
            <span className="hint" id="code-hint">
              Six letters and numbers, for example K7M2QX.
            </span>
          </label>
          <label className="field">
            <span>Roll number</span>
            <input className="input" value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} required autoComplete="off" />
          </label>
          <label className="field">
            <span>PIN (only if your teacher gave you one)</span>
            <input className="input" value={pin} onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))} inputMode="numeric" autoComplete="off" />
          </label>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary btn-lg" disabled={busy || joinCode.length < 4 || !rollNumber.trim()}>
            {busy ? 'Joining…' : 'Join exam'}
          </button>
        </form>
      </main>
    </div>
  );
}
