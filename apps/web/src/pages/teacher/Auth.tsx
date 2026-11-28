import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Brand } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { DisplayControls } from '../../lib/prefs';

export function TeacherAuth() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [form, setForm] = useState({ name: '', school: '', email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
        </form>
      </main>
    </div>
  );
}
