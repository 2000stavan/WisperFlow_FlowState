import { useEffect, useState } from 'react';
import { checkPayload, type PublicKey, type SealCheck, type SubmissionSeal } from '@lekhak/contracts';
import { Brand, useTitle } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { DisplayControls } from '../lib/prefs';

/** Where the answer-sheet QR code leads (TASKS 6.4): anyone can check a printed sheet, without signing in. */
export function verifyLink(payload: string): string {
  return `${window.location.origin}/verify#${payload}`;
}

interface Outcome {
  /** Checked here, in the browser, with the server's public key. */
  offline: { valid: boolean; reason: string | null; seal: SubmissionSeal | null };
  /** The server's answer, including whether its own record matches; null if it couldn't be reached. */
  server: SealCheck | null;
  serverError: string | null;
}

async function check(payload: string): Promise<Outcome> {
  const key = await api.get<PublicKey>('/api/public-key');
  const offline = await checkPayload(payload, key);
  try {
    const server = await api.post<SealCheck>('/api/verify-seal', { payload });
    return { offline, server, serverError: null };
  } catch (err) {
    return { offline, server: null, serverError: errorMessage(err) };
  }
}

export function VerifyPage() {
  useTitle('Check an answer sheet');
  const [payload, setPayload] = useState(() => decodeURIComponent(window.location.hash.slice(1)));
  const [typed, setTyped] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!payload) return;
    setOutcome(null);
    setError(null);
    check(payload).then(setOutcome, (err) => setError(errorMessage(err)));
  }, [payload]);

  const seal = outcome?.offline.seal;
  const valid = outcome ? outcome.offline.valid && outcome.server?.valid !== false : false;
  const onRecord = outcome?.server?.onRecord ?? 'unknown';

  return (
    <div className="public">
      <header className="public-top">
        <Brand />
        <DisplayControls />
      </header>
      <main className="public-main verify-page stack">
        <h1>Check an answer sheet</h1>
        <p className="muted">
          Scan the QR code printed on a Lekhak answer sheet. This page checks the server’s signature on it. It shows who submitted, when and how
          many words, never the answers.
        </p>

        {!payload && <p>No code yet: scan one, or paste its text below.</p>}
        {payload && !outcome && !error && <p role="status">Checking…</p>}
        {error && (
          <div className="banner banner-bad" role="alert">
            Couldn’t check: {error}
          </div>
        )}

        {outcome && (
          <section className="card stack" aria-live="polite">
            {valid ? (
              <div className="banner banner-ok" role="status">
                <strong>Genuine.</strong> Signed by this Lekhak server
                {onRecord === 'match' ? ', and matches its record of the submission.' : '.'}
              </div>
            ) : (
              <div className="banner banner-bad" role="alert">
                <strong>Not valid.</strong> {outcome.offline.reason ?? outcome.server?.reason}
              </div>
            )}
            {valid && onRecord === 'mismatch' && (
              <div className="banner banner-warn" role="alert">
                The signature is good, but the server now holds a different submission for this session. Ask the exam office.
              </div>
            )}
            {valid && outcome.serverError && <p className="small muted">The server’s record couldn’t be checked ({outcome.serverError}).</p>}
            {seal && (
              <dl className="seal-facts">
                <dt>Exam</dt>
                <dd>{seal.exam}</dd>
                <dt>Roll number</dt>
                <dd>{seal.rollNumber}</dd>
                <dt>Submitted</dt>
                <dd>{new Date(seal.submittedAt).toLocaleString()}</dd>
                <dt>Words per question</dt>
                <dd>{seal.words.map((w, i) => `Q${i + 1}: ${w}`).join(' · ')}</dd>
                <dt>Witnessed entries</dt>
                <dd>{seal.entries}</dd>
                <dt>Answer fingerprint</dt>
                <dd className="mono small">{seal.documentHash.slice(0, 16)}…</dd>
              </dl>
            )}
            {seal && !valid && <p className="small muted">These details come from the code itself and can’t be trusted.</p>}
          </section>
        )}

        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            // A whole link or just the code after the # both work.
            const text = typed.trim();
            const code = text.slice(text.lastIndexOf('#') + 1);
            if (code) {
              window.location.hash = code;
              setPayload(code);
            }
          }}
        >
          <label htmlFor="payload">Or paste the code’s text</label>
          <textarea id="payload" className="textarea" rows={3} value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button className="btn" type="submit">
            Check
          </button>
        </form>
      </main>
    </div>
  );
}
