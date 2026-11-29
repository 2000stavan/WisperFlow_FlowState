import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Brand, useTitle } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { DisplayControls } from '../../lib/prefs';

export function TeacherAuth() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [form, setForm] = useState({ name: '', school: '', email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useTitle(mode === 'sign-in' ? 'Teacher sign in' : 'Create a teacher account');
  const update = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'sign-in') await api.post('/api/auth/login', { email: form.email, password: form.password });
      else await api.post('/api/auth/signup', { ...form, school: form.school || undefined });
      navigate('/teacher');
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
            <h1>{mode === 'sign-in' ? 'Teacher sign in' : 'Create a teacher account'}</h1>
            <p className="muted">Manage your class, papers and exams.</p>
          </div>
          {mode === 'sign-up' && (
            <>
              <label className="field">
                <span>Your name</span>
                <input className="input" value={form.name} onChange={update('name')} required autoComplete="name" />
              </label>
              <label className="field">
                <span>School (optional)</span>
                <input className="input" value={form.school} onChange={update('school')} autoComplete="organization" />
              </label>
            </>
          )}
          <label className="field">
            <span>Email</span>
            <input className="input" type="email" value={form.email} onChange={update('email')} required autoComplete="email" />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              className="input"
              type="password"
              value={form.password}
              onChange={update('password')}
              required
              minLength={mode === 'sign-up' ? 8 : 1}
              autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
            />
            {mode === 'sign-up' && <span className="hint">At least 8 characters.</span>}
          </label>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary btn-lg" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in')}>
            {mode === 'sign-in' ? 'New here? Create an account' : 'Already have an account? Sign in'}
          </button>
          {mode === 'sign-in' && <p className="hint">Forgot your password? Ask your administrator for a reset link.</p>}
        </form>
      </main>
    </div>
  );
}

/** Opened from a one-time link an administrator made (`python -m lekhak_api.admin reset-link`, TASKS 8.4). */
export function ResetPassword() {
  const navigate = useNavigate();
  useTitle('Reset your password');
  // The token is in the #fragment, so it never reaches the server's logs or another site.
  const [token] = useState(() => window.location.hash.slice(1));
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== again) return setError('The two passwords are different.');
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/auth/reset', { token, password });
      window.history.replaceState(null, '', window.location.pathname); // drop the used token from the address bar
      setDone(true);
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
        {done ? (
          <div className="card narrow stack" role="status">
            <h1>Password changed</h1>
            <p className="muted">You were signed out everywhere. Sign in with your new password.</p>
            <button className="btn btn-primary btn-lg" onClick={() => navigate('/teacher/sign-in')}>
              Sign in
            </button>
          </div>
        ) : !token ? (
          <div className="card narrow stack">
            <h1>Reset your password</h1>
            <p className="muted">Ask your administrator for a password reset link, then open it here.</p>
          </div>
        ) : (
          <form className="card narrow stack" onSubmit={submit}>
            <div className="stack-sm">
              <h1>Choose a new password</h1>
              <p className="muted">This link works once.</p>
            </div>
            <label className="field">
              <span>New password</span>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
              <span className="hint">At least 8 characters.</span>
            </label>
            <label className="field">
              <span>New password again</span>
              <input className="input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} required minLength={8} autoComplete="new-password" />
            </label>
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
            <button className="btn btn-primary btn-lg" disabled={busy}>
              {busy ? 'Please wait…' : 'Set new password'}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
