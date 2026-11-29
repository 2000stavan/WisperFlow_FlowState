import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { recordClip } from '../lib/audio/capture';
import { micProblem, peakDb } from '../lib/audio/mic';
import { earcon, speak, stopSpeaking } from '../lib/speech';

const SECONDS = 4;
/** Peak level (dBFS) a voice at normal distance reaches easily; below it we heard nothing useful. */
const HEARD_DB = -42;

type Step = 'checking-server' | 'ready' | 'listening' | 'heard' | 'quiet' | 'failed';

/**
 * Microphone check before the exam (audit C4), for students who don't record a voiceprint: say your name
 * for a few seconds, with a level meter, then a clear answer. Skipped when speech recognition is off.
 */
export function MicCheckScreen({ onFinish, allowKeyboard }: { onFinish: (speechOn: boolean) => void; allowKeyboard: boolean }) {
  const [step, setStep] = useState<Step>('checking-server');
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const primary = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let gone = false;
    api
      .get<{ sarvam: boolean }>('/api/health')
      .then((h) => {
        if (gone) return;
        if (h.sarvam) setStep('ready');
        else onFinish(false); // no speech recognition in this exam: nothing to check
      })
      .catch(() => !gone && setStep('ready'));
    return () => {
      gone = true;
    };
  }, [onFinish]);

  useEffect(() => {
    primary.current?.focus();
    const text =
      step === 'ready'
        ? 'Microphone check. Press Enter, then say your name and roll number until you hear the beep.'
        : step === 'heard'
          ? 'I can hear you clearly. Press Enter to go to the exam.'
          : step === 'quiet'
            ? "I couldn't hear you. Move closer to the microphone and check it isn't muted. Press Enter to try again, or Tab, then Enter, to continue anyway."
            : step === 'failed' && problem
              ? `${problem} Press Enter to try again${allowKeyboard ? ', or Tab, then Enter, to type instead' : ''}.`
              : null;
    if (text) void speak(text);
    return () => stopSpeaking();
  }, [step, problem, allowKeyboard]);

  const listen = async () => {
    stopSpeaking();
    setProblem(null);
    if (!window.isSecureContext) {
      setProblem(micProblem(null, false));
      setStep('failed');
      earcon('error');
      return;
    }
    setStep('listening');
    earcon('start');
    try {
      const pcm = await recordClip(SECONDS, (db) => setLevel(Math.max(0, Math.min(1, (db + 60) / 45))));
      earcon('command-off');
      setLevel(0);
      if (peakDb(pcm) >= HEARD_DB) {
        setStep('heard');
        earcon('saved');
      } else {
        setStep('quiet');
        earcon('warning');
      }
    } catch (err) {
      earcon('error');
      setProblem(micProblem(err, true));
      setStep('failed');
    }
  };

  if (step === 'checking-server') return null;
  const message =
    step === 'heard'
      ? 'I can hear you clearly.'
      : step === 'quiet'
        ? "I couldn't hear you. Move closer to the microphone and check it isn't muted."
        : step === 'failed'
          ? problem
          : null;

  return (
    <div className="public">
      <main className="public-main">
        <section className="card stack" style={{ maxWidth: 680, margin: '0 auto' }} aria-labelledby="mic-heading">
          <span className="pill pill-accent">Before you start</span>
          <h1 id="mic-heading">Microphone check</h1>
          <p>Press the button, then say your name and roll number until you hear the beep ({SECONDS} seconds).</p>
          <div className="stack-sm">
            <span className="small muted" id="mic-level-label">
              Sound level
            </span>
            <div
              className="progress"
              role="meter"
              aria-labelledby="mic-level-label"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(level * 100)}
            >
              <div style={{ width: `${level * 100}%` }} />
            </div>
          </div>
          {step === 'listening' && <p role="status">Listening…</p>}
          {message && (
            <p className={step === 'heard' ? 'banner banner-ok' : 'banner banner-bad'} role={step === 'heard' ? 'status' : 'alert'}>
              {message}
            </p>
          )}
          <div className="row">
            {step === 'heard' ? (
              <button ref={primary} className="btn btn-primary btn-lg" onClick={() => onFinish(true)}>
                Go to the exam
              </button>
            ) : (
              <button ref={primary} className="btn btn-primary btn-lg" disabled={step === 'listening'} onClick={() => void listen()}>
                {step === 'ready' ? 'Check my microphone' : 'Try again'}
              </button>
            )}
            {step !== 'heard' && (
              <button className="btn btn-lg" disabled={step === 'listening'} onClick={() => onFinish(step !== 'failed')}>
                {step === 'failed' && allowKeyboard ? 'Type instead' : 'Continue anyway'}
              </button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
