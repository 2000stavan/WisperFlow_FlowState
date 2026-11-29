import { useEffect, useRef, useState } from 'react';
import type { PhraseCheck, QuestionPaper } from '@lekhak/contracts';
import { api, errorMessage } from '../lib/api';
import { SAMPLE_RATE, recordClip } from '../lib/audio/capture';
import { encodeWav } from '../lib/audio/wav';
import { practiceWords } from '../lib/practice-words';
import { earcon, speak, stopSpeaking } from '../lib/speech';

type Lang = Parameters<typeof speak>[1];

const SECONDS = 3;
type Step = 'intro' | 'word' | 'listening' | 'sending' | 'done';

/**
 * Before the exam (audit C6): Lekhak says each subject word, the student says it back, and every word speech
 * recognition gets wrong joins the student's voice profile. Optional, and skipped when there are no words.
 */
export function SubjectWordsScreen({ paper, onFinish }: { paper: QuestionPaper; onFinish: () => void }) {
  const words = practiceWords(paper);
  const [step, setStep] = useState<Step>('intro');
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<PhraseCheck[]>([]);
  const [error, setError] = useState<string | null>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const word = words[index];

  useEffect(() => {
    if (!words.length) onFinish();
  }, [words.length, onFinish]);

  useEffect(() => {
    primary.current?.focus();
    if (step === 'intro') {
      void speak(`Optional: teach Lekhak ${words.length} words from this paper. Lekhak says each word, and you say it back after the beep. Press Enter to start, or Tab, then Enter, to skip.`);
    } else if (step === 'done') {
      const added = results.filter((r) => r.added).length;
      void speak(`${added ? `${added} ${added === 1 ? 'word was' : 'words were'} added to your voice profile.` : 'Lekhak heard every word correctly.'} Press Enter to go to the exam.`);
    }
    return () => stopSpeaking();
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  const sayWord = async () => {
    if (!word) return;
    setError(null);
    setStep('word');
    await speak(`Say: ${word.term}`, word.lang as Lang);
    setStep('listening');
    earcon('start');
    try {
      const pcm = await recordClip(SECONDS, () => undefined);
      earcon('command-off');
      setStep('sending');
      const result = await api.upload<PhraseCheck>(`/api/candidate/voice/phrase?term=${encodeURIComponent(word.term)}`, encodeWav(pcm, SAMPLE_RATE), 'audio/wav');
      setResults((r) => [...r, result]);
      earcon(result.matched ? 'saved' : 'unsure');
      if (index + 1 >= words.length) setStep('done');
      else {
        setIndex(index + 1);
        setStep('word');
      }
    } catch (err) {
      earcon('error');
      const message = errorMessage(err);
      setError(message);
      setStep('word');
      void speak(`${message} Press Enter to try this word again, or Tab to skip the rest.`);
    }
  };

  useEffect(() => {
    // After the first word, the next one starts by itself: the student only listens and speaks.
    if (step === 'word' && index > 0 && !error) void sayWord();
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!words.length) return null;
  const busy = step === 'listening' || step === 'sending' || (step === 'word' && !error && index > 0);
  return (
    <div className="public">
      <main className="public-main">
        <section className="card stack" style={{ maxWidth: 680, margin: '0 auto' }} aria-labelledby="words-heading">
          <span className="pill pill-accent">Before you start · optional</span>
          <h1 id="words-heading">Subject words</h1>
          <p>
            Lekhak says {words.length} words from this paper, one at a time. Say each one back after the beep. Any word it gets wrong is added to
            your voice profile, so it hears it right in your answers.
          </p>
          {step !== 'intro' && step !== 'done' && word && (
            <p role="status" aria-live="polite">
              Word {index + 1} of {words.length}: <strong lang={word.lang}>{word.term}</strong>
              {step === 'listening' ? ' · listening…' : step === 'sending' ? ' · checking…' : ''}
            </p>
          )}
          {results.length > 0 && (
            <ul className="small" aria-label="Words so far">
              {results.map((r) => (
                <li key={r.term}>
                  {r.term}: {r.matched ? 'heard correctly' : r.added ? `heard as “${r.heard || 'nothing'}”, added to your voice profile` : `heard as “${r.heard || 'nothing'}”`}
                </li>
              ))}
            </ul>
          )}
          {error && (
            <p className="banner banner-bad" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            {step === 'done' ? (
              <button ref={primary} className="btn btn-primary btn-lg" onClick={onFinish}>
                Go to the exam
              </button>
            ) : (
              <>
                <button ref={primary} className="btn btn-primary btn-lg" disabled={busy} onClick={() => void sayWord()}>
                  {step === 'intro' ? 'Start' : 'Try this word again'}
                </button>
                <button className="btn btn-lg" disabled={step === 'listening' || step === 'sending'} onClick={onFinish}>
                  Skip
                </button>
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
