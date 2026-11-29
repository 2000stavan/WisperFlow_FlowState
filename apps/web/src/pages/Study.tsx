import { del, get, set } from 'idb-keyval';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { LANGUAGE_NAMES, Language, toBraille, toBrf, type SttResult } from '@lekhak/contracts';
import { Brand, MicIcon, useTitle } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { SAMPLE_RATE, VoiceCapture } from '../lib/audio/capture';
import { micProblem } from '../lib/audio/mic';
import { encodeWav } from '../lib/audio/wav';
import { DisplayControls } from '../lib/prefs';
import { earcon, speak, stopSpeaking } from '../lib/speech';

const KEY = 'lekhak:study-notes';

function download(name: string, text: string, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Study mode: dictation for notes and homework. AI tidying is allowed here, never in exams. */
export function StudyPage() {
  useTitle('Study mode');
  const [notes, setNotes] = useState('');
  const [language, setLanguage] = useState<Language>('en-IN');
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const [message, setMessage] = useState('Press Start and speak. Your notes stay on this device.');
  const [busy, setBusy] = useState(false);
  const capture = useRef<VoiceCapture | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    void get<string>(KEY)
      .then((saved) => saved && setNotes(saved))
      .catch(() => undefined)
      .finally(() => (loaded.current = true));
    return () => capture.current?.stop();
  }, []);

  useEffect(() => {
    if (loaded.current) void set(KEY, notes).catch(() => undefined);
  }, [notes]);

  const start = async () => {
    capture.current = new VoiceCapture(
      async ({ pcm }) => {
        try {
          const wav = encodeWav(pcm, SAMPLE_RATE);
          const result = await api.upload<SttResult>(`/api/study/stt?lang=${language}`, wav, 'audio/wav');
          if (result.text.trim()) {
            setNotes((n) => (n ? `${n.trimEnd()} ${result.text.trim()}` : result.text.trim()));
            earcon('saved');
          }
        } catch (err) {
          setMessage(errorMessage(err));
        }
      },
      (db) => setLevel(Math.max(0, Math.min(1, (db + 60) / 45))),
    );
    try {
      await capture.current.start();
      setListening(true);
      setMessage('Listening. Pause briefly between sentences.');
      earcon('start');
    } catch (err) {
      capture.current = null;
      setMessage(micProblem(err, window.isSecureContext));
    }
  };

  const stop = () => {
    capture.current?.stop();
    capture.current = null;
    setListening(false);
    setLevel(0);
    setMessage('Stopped.');
  };

  const tidy = async () => {
    setBusy(true);
    setMessage('Tidying your notes with AI…');
    try {
      const { text } = await api.post<{ text: string }>('/api/study/cleanup', { text: notes, language });
      if (text.trim() === notes.trim()) {
        setMessage('The AI found nothing to tidy. Your notes are unchanged.');
      } else {
        setNotes(text);
        setMessage('Tidied. Read it back to check nothing changed in meaning.');
      }
    } catch (err) {
      setMessage(errorMessage(err));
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
      <main className="public-main stack">
        <div className="spread">
          <div>
            <h1>Study mode</h1>
            <p className="muted">For notes and homework. Not for exams: here the AI may tidy your words.</p>
          </div>
          <label className="field" style={{ minWidth: 200 }}>
            <span>Language</span>
            <select className="select" value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
              {Language.options.map((l) => (
                <option key={l} value={l}>
                  {LANGUAGE_NAMES[l]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="card stack">
          <div className="row">
            <div className={`orb ${listening ? 'orb-listening' : ''}`} style={{ '--level': level, width: 56, height: 56 } as CSSProperties} aria-hidden="true">
              <MicIcon />
            </div>
            {listening ? (
              <button className="btn btn-lg" onClick={stop}>
                Stop
              </button>
            ) : (
              <button className="btn btn-primary btn-lg" onClick={() => void start()}>
                <MicIcon /> Start dictating
              </button>
            )}
            <p role="status" aria-live="polite" className="muted">
              {message}
            </p>
          </div>
          <label className="field">
            <span>Your notes</span>
            <textarea className="textarea" style={{ minHeight: 320, fontSize: '1.15rem' }} value={notes} onChange={(e) => setNotes(e.target.value)} lang={language} />
          </label>
          <div className="row">
            <button className="btn" disabled={!notes.trim() || busy} onClick={() => void tidy()}>
              Tidy with AI
            </button>
            <button className="btn" disabled={!notes.trim()} onClick={() => void speak(notes.slice(0, 2500), language)}>
              Read aloud
            </button>
            <button className="btn" onClick={() => stopSpeaking()}>
              Stop reading
            </button>
            <button className="btn" disabled={!notes.trim()} onClick={() => download('notes.txt', notes)}>
              Download text
            </button>
            <button className="btn" disabled={!notes.trim()} onClick={() => download('notes.brf', toBrf(toBraille(notes)))}>
              Download Braille (BRF)
            </button>
            <button
              className="btn btn-danger"
              disabled={!notes.trim()}
              onClick={() => {
                if (window.confirm('Delete these notes from this device?')) {
                  setNotes('');
                  void del(KEY).catch(() => undefined);
                }
              }}
            >
              Clear
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
