import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { LANGUAGE_NAMES, Language, PACE_MAX, PACE_MIN, type LessonAnswer, type LessonQuiz, type PublicLesson, type QuizQuestion, type QuizVerdict, type SttResult } from '@lekhak/contracts';
import { Brand, CommandIcon, useTitle } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { SAMPLE_RATE, VoiceCapture } from '../lib/audio/capture';
import { micProblem } from '../lib/audio/mic';
import { encodeWav } from '../lib/audio/wav';
import { LESSON_HELP, lessonLang, lessonSay, parseLessonCommand, parseQuizReply, sectionIntro, sectionList, speechChunks, type LessonCommand, type QuizReply } from '../lib/lesson-commands';
import { DisplayControls, useScreenReader } from '../lib/prefs';
import { earcon, setVoice, speak, stopSpeaking } from '../lib/speech';

/** Lesson mode, student side: /lesson asks for the code; /lesson/CODE plays the lesson. */
export function LessonPage() {
  const { code } = useParams();
  return code ? <LessonPlayer code={code} /> : <LessonCodeForm />;
}

function LessonCodeForm() {
  useTitle('Open a lesson');
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = code.replace(/[\s-]/g, '').toUpperCase();
    if (clean) navigate(`/lesson/${clean}`);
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
            <h1>Open a lesson</h1>
            <p className="muted">Your teacher gives you the lesson code. Lekhak reads the lesson to you, and you can ask about it.</p>
          </div>
          <label className="field">
            <span>Lesson code</span>
            <input className="input code-input" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoFocus required aria-describedby="lesson-code-hint" />
            <span id="lesson-code-hint" className="hint">
              Six letters and numbers, for example L7K2QX.
            </span>
          </label>
          <button className="btn btn-primary btn-lg" disabled={!code.trim()}>
            Open lesson
          </button>
        </form>
      </main>
    </div>
  );
}

const PACES = [0.75, 1, 1.25, 1.5].filter((p) => p >= PACE_MIN && p <= PACE_MAX);

/** "Quiz me": the questions, where the student is, and how each answer went. */
type QuizResult = { verdict: QuizVerdict['verdict'] | 'skipped'; said: string; feedback: string };
type Quiz = { questions: QuizQuestion[]; at: number; section: number | null; results: QuizResult[]; done: boolean };

function LessonPlayer({ code }: { code: string }) {
  const [lesson, setLesson] = useState<PublicLesson | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paceIndex, setPaceIndex] = useState(1);
  const [message, setMessage] = useState('Press Play, or hold the space bar and say a command.');
  const [listening, setListening] = useState(false);
  /** The microphone for voice commands: off until the student turns it on or first holds the key. */
  const [mic, setMic] = useState<'off' | 'starting' | 'on'>('off');
  const [asked, setAsked] = useState<Array<{ question: string; answer: LessonAnswer | null }>>([]);
  const [typed, setTyped] = useState('');
  const [quiz, setQuizState] = useState<Quiz | null>(null);
  const quizRef = useRef<Quiz | null>(null);
  const setQuiz = useCallback((q: Quiz | null) => {
    quizRef.current = q;
    setQuizState(q);
  }, []);
  const screenReader = useScreenReader();
  useTitle(lesson ? `${lesson.title} · Lesson` : 'Lesson');

  const run = useRef(0); // bumped to stop whatever is being read
  const indexRef = useRef(0);
  const capture = useRef<VoiceCapture | null>(null);
  const starting = useRef<Promise<VoiceCapture | null> | null>(null);
  const keyDown = useRef(false);
  const pressedAt = useRef(0);
  const place = `lekhak:lesson:${code}`;
  const langKey = `lekhak:lesson-lang:${code}`;
  /** The language the student listens in; null: the teacher's. Remembered on this device for this lesson. */
  const [listenIn, setListenIn] = useState<Language | null>(() => {
    try {
      const saved = localStorage.getItem(`lekhak:lesson-lang:${code}`);
      return saved && Language.safeParse(saved).success ? (saved as Language) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState<string | null>(null);
  const L = lessonLang(lesson?.language ?? 'en-IN');

  useEffect(() => {
    let live = true;
    setLoading(listenIn ? `Translating the lesson into ${LANGUAGE_NAMES[listenIn]}…` : 'Opening the lesson…');
    api
      .get<PublicLesson>(`/api/lesson/${encodeURIComponent(code)}${listenIn ? `?lang=${listenIn}` : ''}`)
      .then((l) => {
        if (!live) return;
        setLoading(null);
        setLesson(l);
        setQuiz(null); // a quiz in another language no longer fits
        let saved = 0;
        try {
          saved = Number(localStorage.getItem(place) ?? 0) || 0;
        } catch {
          // storage blocked: start at the beginning
        }
        const start = Math.min(Math.max(saved, 0), l.sections.length - 1);
        setIndex(start);
        indexRef.current = start;
        setMessage(
          start > 0
            ? `Welcome back. You stopped at section ${start + 1} of ${l.sections.length}. Press Play to go on.`
            : `${l.sections.length} sections. Press Play, or hold the space bar and say a command.`,
        );
      })
      .catch((err) => {
        if (!live) return;
        setLoading(null);
        if (listenIn) {
          // Translation failed: go back to the teacher's language rather than losing the lesson.
          setListenIn(null);
          setMessage(errorMessage(err));
        } else setError(errorMessage(err));
      });
    return () => {
      live = false;
      run.current++;
      stopSpeaking();
    };
  }, [code, place, listenIn, setQuiz]);

  // The microphone stays on across language changes; it stops only when the student leaves the page.
  useEffect(() => () => capture.current?.stop(), []);

  const chooseLanguage = (value: Language) => {
    const next = lesson && value === lesson.sourceLanguage ? null : value;
    try {
      if (next) localStorage.setItem(langKey, next);
      else localStorage.removeItem(langKey);
    } catch {
      // storage blocked: the choice lasts for this visit
    }
    setListenIn(next);
  };

  useEffect(() => setVoice({ pace: PACES[paceIndex] ?? 1, speaker: null }), [paceIndex]);

  const goTo = useCallback(
    (i: number) => {
      indexRef.current = i;
      setIndex(i);
      try {
        localStorage.setItem(place, String(i));
      } catch {
        // storage blocked: the place just isn't remembered
      }
    },
    [place],
  );

  const stop = useCallback(() => {
    run.current++;
    stopSpeaking();
    setPlaying(false);
  }, []);

  /** Says one thing (stopping the reading); in screen-reader mode it only updates the status line. */
  const say = useCallback(
    async (text: string) => {
      stop();
      setMessage(text);
      await speak(text, lesson?.language ?? 'en-IN');
    },
    [lesson, stop],
  );

  /** Reads from section `from` to the end of the lesson, section by section, until stopped. */
  const readFrom = useCallback(
    async (from: number) => {
      if (!lesson) return;
      stop();
      const q = quizRef.current;
      if (q && !q.done) setQuiz({ ...q, done: true }); // listening again ends a quiz in progress
      const token = ++run.current;
      if (screenReader) {
        // The student's screen reader reads the section on the page; Lekhak's voice stays quiet.
        goTo(from);
        setMessage(`${sectionIntro(lesson.sections, from, L)} ${lesson.sections[from]!.text}`);
        return;
      }
      setPlaying(true);
      for (let i = from; i < lesson.sections.length; i++) {
        goTo(i);
        const s = lesson.sections[i]!;
        setMessage(sectionIntro(lesson.sections, i, L));
        await speak(sectionIntro(lesson.sections, i, L), lesson.language);
        for (const chunk of speechChunks(s.text)) {
          if (run.current !== token) return;
          await speak(chunk, lesson.language);
        }
        if (run.current !== token) return;
      }
      setPlaying(false);
      setMessage(lessonSay(L, 'end'));
      await speak(lessonSay(L, 'end'), lesson.language);
    },
    [L, goTo, lesson, screenReader, setQuiz, stop],
  );

  const ask = useCallback(
    async (question: string) => {
      stop();
      setAsked((a) => [{ question, answer: null }, ...a]);
      setMessage(lessonSay(L, 'looking'));
      try {
        const answer = await api.post<LessonAnswer>(`/api/lesson/${encodeURIComponent(code)}/ask`, {
          question,
          section: indexRef.current,
          language: lesson?.language,
        });
        setAsked((a) => a.map((x, i) => (i === 0 ? { question, answer } : x)));
        await say(answer.answer);
      } catch (err) {
        setAsked((a) => a.slice(1));
        earcon('error');
        await say(errorMessage(err));
      }
    },
    [L, code, lesson, say, stop],
  );

  // ── "Quiz me" ──
  const askQuestion = useCallback(
    async (q: Quiz) => {
      const item = q.questions[q.at];
      if (!item) return;
      await say(`${lessonSay(L, 'quizQuestion', q.at + 1, q.questions.length)} ${item.question}`);
    },
    [L, say],
  );

  /** After an answer or a skip: the next question, or the score. */
  const nextQuestion = useCallback(
    async (q: Quiz) => {
      if (q.at + 1 < q.questions.length) {
        const next = { ...q, at: q.at + 1 };
        setQuiz(next);
        return askQuestion(next);
      }
      const done = { ...q, done: true };
      setQuiz(done);
      const right = q.results.filter((r) => r.verdict === 'right').length;
      earcon('start');
      await say(lessonSay(L, 'score', right, q.questions.length));
    },
    [L, askQuestion, say, setQuiz],
  );

  const startQuiz = useCallback(
    async (whole: boolean) => {
      if (!lesson) return;
      stop();
      const section = whole ? null : indexRef.current;
      setQuiz(null);
      setMessage(lessonSay(L, 'quizMaking'));
      try {
        const made = await api.post<LessonQuiz>(`/api/lesson/${encodeURIComponent(code)}/quiz`, {
          section,
          language: lesson.language,
          count: 3,
        });
        const q: Quiz = { questions: made.questions, at: 0, section, results: [], done: false };
        setQuiz(q);
        await say(lessonSay(L, 'quizStart', made.questions.length, section === null ? null : section + 1));
        if (quizRef.current === q) await askQuestion(q);
      } catch (err) {
        earcon('error');
        await say(errorMessage(err));
      }
    },
    [L, askQuestion, code, lesson, say, setQuiz, stop],
  );

  const quizReply = useCallback(
    async (reply: QuizReply) => {
      const q = quizRef.current;
      const item = q?.questions[q.at];
      if (!q || q.done || !item) return;
      switch (reply.kind) {
        case 'repeat':
          return askQuestion(q);
        case 'help':
          return say(lessonSay(L, 'quizHelp'));
        case 'stop':
          setQuiz({ ...q, done: true });
          return say(lessonSay(L, 'quizStopped'));
        case 'skip': {
          const skipped = { ...q, results: [...q.results, { verdict: 'skipped' as const, said: '', feedback: '' }] };
          setQuiz(skipped);
          await say(`${lessonSay(L, 'skipped')} ${lessonSay(L, 'lessonSays')} ${item.quote}`);
          return nextQuestion(skipped);
        }
        case 'answer': {
          stop();
          setMessage(lessonSay(L, 'checking'));
          try {
            const v = await api.post<QuizVerdict>(`/api/lesson/${encodeURIComponent(code)}/quiz/check`, {
              question: item.question,
              expected: item.answer,
              quote: item.quote,
              said: reply.said,
              section: item.section,
              language: lesson?.language,
            });
            if (quizRef.current !== q) return; // stopped or restarted meanwhile
            const answered = { ...q, results: [...q.results, { verdict: v.verdict, said: reply.said, feedback: v.feedback }] };
            setQuiz(answered);
            earcon(v.verdict === 'right' ? 'saved' : v.verdict === 'partly' ? 'unsure' : 'warning');
            // Right: the lesson sentence is read only when the student's words differ from it; otherwise always,
            // so every answer ends on the lesson's own words.
            const after = v.verdict === 'right' && !v.feedback ? '' : ` ${lessonSay(L, 'lessonSays')} ${item.quote}`;
            await say(`${lessonSay(L, v.verdict)}${v.feedback ? ` ${v.feedback}` : ''}${after}`);
            if (quizRef.current === answered) return nextQuestion(answered);
          } catch (err) {
            earcon('error');
            await say(errorMessage(err));
          }
        }
      }
    },
    [L, askQuestion, code, lesson, nextQuestion, say, setQuiz, stop],
  );

  const handle = useCallback(
    async (command: LessonCommand) => {
      if (!lesson) return;
      const n = lesson.sections.length;
      const i = indexRef.current;
      switch (command.kind) {
        case 'next':
          if (i + 1 >= n) return say(lessonSay(L, 'last'));
          return readFrom(i + 1);
        case 'previous':
          if (i === 0) return say(lessonSay(L, 'first'));
          return readFrom(i - 1);
        case 'repeat':
        case 'play':
          return readFrom(i);
        case 'start':
          return readFrom(0);
        case 'pause':
          stop();
          setMessage(lessonSay(L, 'paused', i + 1));
          return;
        case 'section':
          if (command.number > n) return say(`There is no section ${command.number}. This lesson has ${n} sections.`);
          return readFrom(command.number - 1);
        case 'faster':
        case 'slower': {
          const next = Math.min(Math.max(paceIndex + (command.kind === 'faster' ? 1 : -1), 0), PACES.length - 1);
          setPaceIndex(next);
          setVoice({ pace: PACES[next] ?? 1, speaker: null });
          return say(next === paceIndex ? `That is already the ${command.kind === 'faster' ? 'fastest' : 'slowest'}.` : command.kind === 'faster' ? 'Faster.' : 'Slower.');
        }
        case 'list':
          return say(sectionList(lesson.sections, L));
        case 'where':
          return say(`${sectionIntro(lesson.sections, i, L)} ${lessonSay(L, 'again')}`);
        case 'help':
          return say(LESSON_HELP);
        case 'quiz':
          return startQuiz(command.whole);
        case 'ask':
          return ask(command.question);
      }
    },
    [L, ask, lesson, paceIndex, readFrom, say, startQuiz, stop],
  );

  const handleText = useCallback(
    async (text: string) => {
      // During a quiz, what the student says is the answer (or skip, repeat, stop the quiz).
      if (quizRef.current && !quizRef.current.done) {
        const reply = parseQuizReply(text);
        if (reply) await quizReply(reply);
        return;
      }
      const command = parseLessonCommand(text);
      if (command) await handle(command);
    },
    [handle, quizReply],
  );

  // The microphone outlives renders: it always calls the latest handler, so "faster" sees the current speed.
  const latestHandleText = useRef(handleText);
  const latestLanguage = useRef<string>('en-IN');
  useEffect(() => {
    latestLanguage.current = lesson?.language ?? 'en-IN';
  }, [lesson]);
  useEffect(() => {
    latestHandleText.current = handleText;
  }, [handleText]);

  // ── Voice: hold Space (or the hold button), speak, let go ──
  const startCapture = useCallback(async (): Promise<VoiceCapture | null> => {
    if (capture.current) return capture.current;
    if (starting.current) return starting.current;
    setMic('starting');
    setMessage('Turning on the microphone… If the browser asks, allow it.');
    const c = new VoiceCapture(async ({ pcm, mode }) => {
      if (mode !== 'command') return; // only what is said while holding the key
      setMessage('Heard you, one moment…');
      try {
        const wav = encodeWav(pcm, SAMPLE_RATE);
        const heard = await api.upload<SttResult>(`/api/study/stt?lang=${latestLanguage.current}&mode=command`, wav, 'audio/wav');
        if (heard.text.trim()) await latestHandleText.current(heard.text);
        else await say(lessonSay(lessonLang(latestLanguage.current), 'notCaught'));
      } catch (err) {
        earcon('error');
        await say(errorMessage(err));
      }
    });
    starting.current = c
      .start()
      .then(() => {
        capture.current = c;
        setMic('on');
        return c;
      })
      .catch(async (err) => {
        setMic('off');
        earcon('error');
        await say(micProblem(err, window.isSecureContext));
        return null;
      })
      .finally(() => {
        starting.current = null;
      });
    return starting.current;
  }, [lesson, say]);

  /** "Turn on voice commands": starts the microphone ahead of time, so the first command isn't lost. */
  const turnOnVoice = useCallback(async () => {
    const c = await startCapture();
    if (c) await say('Voice commands are on. Hold the space bar while you speak, then let go.');
  }, [say, startCapture]);

  const commandKey = useCallback(
    async (down: boolean) => {
      if (down) {
        if (keyDown.current) return;
        keyDown.current = true;
        pressedAt.current = Date.now();
        stop();
        const ready = capture.current;
        if (!ready) {
          // First press: the microphone and the voice model take a few seconds to start. Don't lose the student's
          // words silently: say when it's ready, and listen at once if the key is still held.
          setListening(true);
          const c = await startCapture();
          if (!c) {
            keyDown.current = false;
            setListening(false);
            return;
          }
          if (!keyDown.current) {
            setListening(false);
            await say('The microphone is on now. Hold the space bar while you speak, then let go.');
            return;
          }
          pressedAt.current = Date.now();
        }
        earcon('command-on');
        setListening(true);
        setMessage(lessonSay(L, 'listening'));
        (ready ?? capture.current)?.setCommandKey(true);
      } else {
        if (!keyDown.current) return;
        keyDown.current = false;
        setListening(false);
        if (!capture.current) return; // still starting: handled when it's ready
        if (Date.now() - pressedAt.current < 500) {
          // Too short to hold a command: drop it, and say how, instead of "I didn't catch that".
          capture.current.cancelCommand();
          await say(lessonSay(L, 'holdDown'));
          return;
        }
        capture.current.setCommandKey(false);
        earcon('command-off');
      }
    },
    [L, say, startCapture, stop],
  );

  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    const down = (e: KeyboardEvent) => {
      if ((e.code === 'Space' || e.key === 'F13') && !typing(e)) {
        e.preventDefault();
        if (!e.repeat) void commandKey(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if ((e.code === 'Space' || e.key === 'F13') && !typing(e)) {
        e.preventDefault();
        void commandKey(false);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [commandKey]);

  const submitTyped = (e: FormEvent) => {
    e.preventDefault();
    const text = typed.trim();
    if (!text) return;
    setTyped('');
    void handleText(text);
  };

  if (error) {
    return (
      <div className="public">
        <header className="public-top">
          <Brand />
          <DisplayControls />
        </header>
        <main className="public-main">
          <section className="card narrow stack" role="alert">
            <h1>Lesson not found</h1>
            <p>{error}</p>
            <a className="btn btn-primary" href="/lesson">
              Type the code again
            </a>
          </section>
        </main>
      </div>
    );
  }

  const section = lesson?.sections[index];
  return (
    <div className="public">
      <header className="public-top">
        <Brand />
        <DisplayControls />
      </header>
      <main className="public-main stack lesson-page">
        {!lesson ? (
          <p className="empty" role="status">
            {loading ?? 'Opening the lesson…'}
          </p>
        ) : (
          <>
            <div className="spread">
              <div className="stack-sm">
                <span className="pill pill-accent">
                  Lesson{lesson.subject ? ` · ${lesson.subject}` : ''}
                </span>
                <h1>{lesson.title}</h1>
                {lesson.translated && (
                  <p className="small muted">
                    Translated by AI from {LANGUAGE_NAMES[lesson.sourceLanguage]}. If something sounds wrong, check with your teacher.
                  </p>
                )}
              </div>
              <label className="field" style={{ minWidth: 200 }}>
                <span>Listen in</span>
                <select className="select" value={lesson.language} onChange={(e) => chooseLanguage(e.target.value as Language)} disabled={Boolean(loading)}>
                  {Language.options.map((l) => (
                    <option key={l} value={l}>
                      {LANGUAGE_NAMES[l]}
                      {l === lesson.sourceLanguage ? ' (as written)' : ''}
                    </option>
                  ))}
                </select>
                {loading && <span className="hint">{loading}</span>}
              </label>
            </div>

            <div className="lesson-layout">
              <nav className="card lesson-sections" aria-label="Sections">
                <h2 className="small muted">Sections</h2>
                <ol>
                  {lesson.sections.map((s, i) => (
                    <li key={i}>
                      <button type="button" className={i === index ? 'lesson-section-current' : ''} aria-current={i === index ? 'true' : undefined} onClick={() => void readFrom(i)}>
                        <span className="lesson-section-number">{i + 1}</span> {s.heading || s.text.slice(0, 48)}
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>

              <article className="card stack lesson-text" lang={lesson.language} aria-labelledby="lesson-section-heading">
                <p className="small muted">{sectionIntro(lesson.sections, index, L)}</p>
                {section?.heading && <h2 id="lesson-section-heading">{section.heading}</h2>}
                {(section?.text ?? '').split('\n\n').map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </article>
            </div>

            <section className="card stack lesson-controls" aria-label="Listen and ask">
              <div className="row">
                <button className="btn" onClick={() => void handle({ kind: 'previous' })} disabled={index === 0}>
                  Previous
                </button>
                {playing ? (
                  <button className="btn btn-primary btn-lg" onClick={() => void handle({ kind: 'pause' })}>
                    Pause
                  </button>
                ) : (
                  <button className="btn btn-primary btn-lg" onClick={() => void readFrom(index)}>
                    Play
                  </button>
                )}
                <button className="btn" onClick={() => void handle({ kind: 'next' })} disabled={index + 1 >= lesson.sections.length}>
                  Next
                </button>
                <button className="btn" onClick={() => void handle({ kind: 'slower' })}>
                  Slower
                </button>
                <button className="btn" onClick={() => void handle({ kind: 'faster' })}>
                  Faster
                </button>
                <span className="small muted">Speed {PACES[paceIndex]}×</span>
                {mic === 'on' ? (
                  <span className={`pill ${listening ? 'pill-ok' : ''}`} role="status">
                    {listening ? 'Listening…' : 'Voice commands on'}
                  </span>
                ) : (
                  <button className="btn" onClick={() => void turnOnVoice()} disabled={mic === 'starting'}>
                    {mic === 'starting' ? 'Turning on…' : 'Turn on voice commands'}
                  </button>
                )}
                <button className="btn" onClick={() => void startQuiz(false)} title="A few questions on this section">
                  Quiz me
                </button>
                <button className="btn" onClick={() => void startQuiz(true)}>
                  Quiz on the whole lesson
                </button>
                <button
                  type="button"
                  className={`btn hold-button ${listening ? 'hold-button-down' : ''}`}
                  aria-label="Hold to give a command or ask a question"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    void commandKey(true);
                  }}
                  onPointerUp={() => void commandKey(false)}
                  onPointerCancel={() => void commandKey(false)}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <CommandIcon /> {listening ? 'Listening… let go to send' : 'Hold to speak'}
                </button>
              </div>
              <p role="status" aria-live="polite" className="dock-message">
                {message}
              </p>
              <form className="row" onSubmit={submitTyped}>
                <label className="sr-only" htmlFor="lesson-ask">
                  Ask about the lesson, or type a command
                </label>
                <input
                  id="lesson-ask"
                  className="input"
                  style={{ flex: 1, minWidth: 220 }}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={
                    quiz && !quiz.done
                      ? 'Type your answer, or: skip, repeat, stop the quiz'
                      : 'Ask about the lesson (what does Diwan mean?), or type a command (next, section 2, quiz me)'
                  }
                  lang={lesson.language}
                />
                <button className="btn" disabled={!typed.trim()}>
                  {quiz && !quiz.done ? 'Answer' : 'Ask'}
                </button>
              </form>
              <p className="small muted">
                Hold <span className="kbd">Space</span> (or the hold button) and say: next, previous, repeat, pause, faster, slower, section two, list the sections, where am I, quiz me. Or ask any question about the lesson.
              </p>
            </section>

            {quiz && (
              <section className="card stack lesson-quiz" aria-labelledby="lesson-quiz-heading">
                <div className="spread">
                  <h2 id="lesson-quiz-heading">
                    Quiz · {quiz.section === null ? 'whole lesson' : `section ${quiz.section + 1}`}
                  </h2>
                  {quiz.done ? (
                    <span className="pill pill-accent">
                      {quiz.results.filter((r) => r.verdict === 'right').length} of {quiz.questions.length} right
                    </span>
                  ) : (
                    <div className="row">
                      <button className="btn btn-sm" onClick={() => void quizReply({ kind: 'repeat' })}>
                        Repeat question
                      </button>
                      <button className="btn btn-sm" onClick={() => void quizReply({ kind: 'skip' })}>
                        Skip
                      </button>
                      <button className="btn btn-sm" onClick={() => void quizReply({ kind: 'stop' })}>
                        Stop the quiz
                      </button>
                    </div>
                  )}
                </div>
                <ol className="stack-sm lesson-quiz-list">
                  {quiz.questions.map((item, i) => {
                    const r = quiz.results[i];
                    const current = !quiz.done && i === quiz.at;
                    if (!r && !current && !quiz.done) return null; // questions not reached yet stay hidden
                    return (
                      <li key={i} aria-current={current ? 'step' : undefined} className={current ? 'lesson-quiz-current' : ''}>
                        <strong lang={lesson.language}>{item.question}</strong>
                        {r ? (
                          <>
                            <div className="row">
                              <span className={`pill ${r.verdict === 'right' ? 'pill-ok' : r.verdict === 'partly' ? 'pill-warn' : ''}`}>
                                {r.verdict === 'right' ? 'Right' : r.verdict === 'partly' ? 'Partly right' : r.verdict === 'wrong' ? 'Not quite' : 'Skipped'}
                              </span>
                              {r.said && <span className="small">Your answer: {r.said}</span>}
                            </div>
                            {r.feedback && <p className="small" lang={lesson.language}>{r.feedback}</p>}
                            <p className="small muted" lang={lesson.language}>
                              The lesson says: {item.quote}
                            </p>
                          </>
                        ) : current ? (
                          <p className="small muted">Hold the space bar (or the hold button) and say your answer, or type it below.</p>
                        ) : (
                          <p className="small muted">Not answered.</p>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}

            {asked.length > 0 && (
              <section className="card stack" aria-labelledby="lesson-answers">
                <h2 id="lesson-answers">Your questions</h2>
                <ul className="stack-sm lesson-answers">
                  {asked.map((a, i) => (
                    <li key={i}>
                      <strong>{a.question}</strong>
                      <p lang={lesson.language}>{a.answer ? a.answer.answer : 'Looking in the lesson…'}</p>
                      {a.answer && !a.answer.covered && <span className="pill">Not in this lesson</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
