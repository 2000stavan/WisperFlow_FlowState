import { useEffect, useRef, useState } from 'react';
import type { VoiceEnrolment, VoiceSetup } from '@lekhak/contracts';
import { api, errorMessage } from '../lib/api';
import { SAMPLE_RATE, recordClip } from '../lib/audio/capture';
import { encodeWav } from '../lib/audio/wav';
import { earcon, speak, stopSpeaking } from '../lib/speech';

const ENROL_SECONDS = 30;

/** Shown and read aloud before any voiceprint is made (TASKS 3.4). Keep in step with CONSENT_VERSION on the server. */
const CONSENT_TEXT = [
  'First, what every exam records: each time you speak an answer, the recording is kept, locked so only your teacher can play it, so they can check any sentence. It is deleted when your teacher says, or when you ask your teacher. This happens whatever you choose below.',
  'Now the question. Lekhak can also check that your answers are spoken by you. To do this it makes a voiceprint: a set of numbers that describes how your voice sounds. You talk for 30 seconds, once. Only the voiceprint is kept from that, not the recording.',
  'During the exam, each spoken sentence is then compared with your voiceprint and checked for a second voice, or signs of a recording or a computer voice. Why: so nobody can claim that someone else answered for you. A warning never stops your exam; your teacher listens to that sentence again.',
  'Your voiceprint is kept for your next exams until your teacher deletes your record; you can ask them to at any time. If you say no, no voiceprint is made, and you take the exam exactly as normal. If you are under 18, a parent or your teacher should know about this.',
];

const PROMPT =
  'Please talk for 30 seconds about anything: your school, your favourite subject, or what you did today. Keep talking until you hear the second beep.';

type Step = 'consent' | 'ready' | 'recording' | 'checking' | 'done';

/** Consent, then the 30-second voiceprint recording. Either step can be declined or skipped. */
export function VoiceSetupScreen({ setup, onChange, onFinish }: { setup: VoiceSetup; onChange: (v: VoiceSetup) => void; onFinish: () => void }) {
  const [step, setStep] = useState<Step>(setup.consent === 'accepted' ? 'ready' : 'consent');
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  /** The main button of each step has focus, so Enter does what the spoken instructions say. */
  const primary = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    primary.current?.focus();
    const text = step === 'consent' ? `Voice check. ${CONSENT_TEXT.join(' ')} Press Enter to agree, or Tab, then Enter, to say no.` : step === 'ready' ? `${PROMPT} Press Enter to start recording.` : null;
    if (text) void speak(text);
    return () => stopSpeaking();
  }, [step]);

  const answer = async (accepted: boolean) => {
    stopSpeaking();
    setError(null);
    try {
      const next = await api.post<VoiceSetup>('/api/candidate/voice/consent', { accepted, version: setup.consentVersion });
      onChange(next);
      if (accepted) setStep('ready');
      else onFinish();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const record = async () => {
    stopSpeaking();
    setError(null);
    setStep('recording');
    earcon('start');
    try {
      const pcm = await recordClip(ENROL_SECONDS, (db, s) => {
        setLevel(Math.max(0, Math.min(1, (db + 60) / 45)));
        setElapsed(s);
      });
      earcon('command-off');
      setStep('checking');
      const result = await api.upload<VoiceEnrolment>('/api/candidate/voice/enrol', encodeWav(pcm, SAMPLE_RATE), 'audio/wav');
      onChange({ ...setup, consent: 'accepted', enrolled: result.enrolled });
      setStep('done');
      earcon('saved');
      await speak('Thank you. Your voiceprint is ready. You can start the exam.');
      onFinish();
    } catch (err) {
      earcon('error');
      const message = errorMessage(err);
      setError(message);
      setStep('ready');
      void speak(`${message} Press Enter to record again, or Tab to skip.`);
    }
  };

  return (
    <div className="public">
      <main className="public-main">
        <section className="card stack" style={{ maxWidth: 680, margin: '0 auto' }} aria-labelledby="voice-heading">
          <span className="pill pill-accent">Before you start · optional</span>
          <h1 id="voice-heading">
            {step === 'consent' ? 'Voice check' : 'Your voiceprint'}
          </h1>

          {step === 'consent' && (
            <>
              {CONSENT_TEXT.map((p) => (
                <p key={p}>{p}</p>
              ))}
              <div className="row">
                <button ref={primary} className="btn btn-primary btn-lg" onClick={() => void answer(true)}>
                  Yes, make my voiceprint
                </button>
                <button className="btn btn-lg" onClick={() => void answer(false)}>
                  No thanks
                </button>
              </div>
            </>
          )}

          {(step === 'ready' || step === 'recording' || step === 'checking') && (
            <>
              <p>{PROMPT}</p>
              <p className="muted small">
                Or read this aloud: “I am taking my exam with Lekhak. I will speak my answers clearly, one sentence at a time, and I will check
                them before I submit. My school is in India, and my favourite subject is the one I enjoy learning most.”
              </p>
              {step === 'recording' && (
                <div className="stack-sm" role="status" aria-live="polite">
                  <div className="progress" aria-hidden="true">
                    <div style={{ width: `${(elapsed / ENROL_SECONDS) * 100}%` }} />
                  </div>
                  <p>
                    Recording… {Math.max(0, Math.ceil(ENROL_SECONDS - elapsed))} seconds left
                    <span className="level" aria-hidden="true" style={{ display: 'inline-block', width: 80, height: 8, marginLeft: 12, background: 'var(--bg-sunk)', borderRadius: 4 }}>
                      <span style={{ display: 'block', height: '100%', width: `${level * 100}%`, background: 'var(--accent)', borderRadius: 4 }} />
                    </span>
                  </p>
                </div>
              )}
              {step === 'checking' && <p role="status">Making your voiceprint…</p>}
              {error && (
                <p className="banner banner-bad" role="alert">
                  {error}
                </p>
              )}
              <div className="row">
                <button ref={primary} className="btn btn-primary btn-lg" disabled={step !== 'ready'} onClick={() => void record()}>
                  {error ? 'Record again' : 'Start recording'}
                </button>
                <button className="btn btn-lg" disabled={step !== 'ready'} onClick={onFinish}>
                  Skip for now
                </button>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
