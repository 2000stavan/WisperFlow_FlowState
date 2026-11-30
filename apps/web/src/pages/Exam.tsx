import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { LANGUAGE_NAMES, allSentences, type Sentence, type UnsureWord } from '@lekhak/contracts';
import { AnswerView, Brand, CommandIcon, Formula, MicIcon, SpeakerIcon, formatDuration } from '../components/ui';
import { ExamController, type InputState } from '../exam/controller';
import { preloadVoiceModel } from '../lib/audio/capture';
import { currentQuestion } from '../exam/model';
import { exercisesFor } from '../exam/practice';
import { DisplayControls, useScreenReader } from '../lib/prefs';
import { FeedbackPanel } from './FeedbackPanel';
import { MicCheckScreen } from './MicCheck';
import { SubjectWordsScreen } from './SubjectWords';
import { VoiceSetupScreen } from './VoiceSetup';

const COMMAND_KEYS = new Set(['Space', 'F13']);

const STATUS: Record<InputState | 'speaking', string> = {
  off: 'Microphone off',
  listening: 'Listening: speak your answer',
  command: 'Command: speak, then let go',
  processing: 'Writing…',
  speaking: 'Speaking…',
};

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** One controller per mount: a previous one is disposed and abandons its start-up. */
export function ExamPage() {
  const [controller, setController] = useState<ExamController | null>(null);
  useEffect(() => {
    preloadVoiceModel(); // ready by the time the student presses Start
    const instance = new ExamController();
    setController(instance);
    void instance.init();
    return () => instance.dispose();
  }, []);
  return controller ? <ExamView controller={controller} /> : null;
}

function ExamView({ controller }: { controller: ExamController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const reader = useScreenReader();
  const examTitle = state.session?.exam.title;
  useEffect(() => {
    // A screen reader announces the page title on arrival; "Lekhak" alone said nothing about the exam.
    if (examTitle) document.title = `${examTitle} · Exam · Lekhak`;
  }, [examTitle]);
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const [showTyping, setShowTyping] = useState(false);
  const [voiceSetupDone, setVoiceSetupDone] = useState(false);
  /** The microphone check (audit C4) runs once per exam on this device; a voiceprint recording also proves the mic. */
  const sessionId = state.session?.sessionId;
  const [micChecked, setMicChecked] = useState(false);
  const [speechOn, setSpeechOn] = useState(false);
  const micDone = useCallback((speech: boolean) => {
    setMicChecked(true);
    setSpeechOn(speech);
    try {
      if (sessionId) sessionStorage.setItem(`lekhak.mic.${sessionId}`, '1');
    } catch {
      // private window: the check may run again after a reload, which is harmless
    }
  }, [sessionId]);
  /** Subject words (audit C6): offered once per exam on this device, after the microphone check. */
  const [wordsPractised, setWordsPractised] = useState(false);
  const wordsDone = useCallback(() => {
    setWordsPractised(true);
    try {
      if (sessionId) sessionStorage.setItem(`lekhak.words.${sessionId}`, '1');
    } catch {
      // private window: offered again after a reload, which is harmless
    }
  }, [sessionId]);
  const typer = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!COMMAND_KEYS.has(e.code) || isTyping(e.target)) return;
      e.preventDefault();
      if (!e.repeat) controller.commandKey(true);
    };
    const up = (e: KeyboardEvent) => {
      if (!COMMAND_KEYS.has(e.code) || isTyping(e.target)) return;
      e.preventDefault();
      controller.commandKey(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [controller]);

  const witnessed = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const item of state.log) if (item.entry.sentenceId) map.set(item.entry.sentenceId, Boolean(item.receipt));
    return map;
  }, [state.log]);
  const unsureBySentence = useMemo(() => {
    const map = new Map<string, UnsureWord[]>();
    for (const u of state.unsure) map.set(u.sentenceId, [...(map.get(u.sentenceId) ?? []), u]);
    return map;
  }, [state.unsure]);

  if (state.phase === 'error' && state.error === 'not_joined') return <Navigate to="/join" replace />;

  const { session, editor } = state;
  if (!session || !editor) {
    return (
      <div className="public">
        <header className="public-top">
          <Brand />
        </header>
        <main className="public-main">
          <p className={state.phase === 'error' ? 'banner banner-bad' : 'banner'} role={state.phase === 'error' ? 'alert' : 'status'}>
            {state.phase === 'error' ? state.error : state.message}
          </p>
          {state.phase === 'error' && (
            <div className="row" style={{ marginTop: 16 }}>
              <button className="btn btn-primary btn-lg" autoFocus onClick={() => window.location.reload()}>
                Try again
              </button>
              <Link className="btn btn-lg" to="/join">
                Join again
              </Link>
            </div>
          )}
        </main>
      </div>
    );
  }

  const voice = session.voice;
  const needsVoiceSetup =
    !voiceSetupDone && state.phase === 'ready' && state.input === 'off' && voice.available && (voice.consent === null || (voice.consent === 'accepted' && !voice.enrolled));
  if (needsVoiceSetup) {
    return <VoiceSetupScreen setup={voice} onChange={(v) => controller.setVoice(v)} onFinish={() => setVoiceSetupDone(true)} />;
  }
  const micCheckedBefore = (() => {
    try {
      return sessionStorage.getItem(`lekhak.mic.${session.sessionId}`) === '1';
    } catch {
      return false;
    }
  })();
  const needsMicCheck =
    !micChecked &&
    !micCheckedBefore &&
    !voice.enrolled &&
    state.phase === 'ready' &&
    state.input === 'off' &&
    allSentences(editor.doc).length === 0;
  if (needsMicCheck) return <MicCheckScreen onFinish={micDone} allowKeyboard={session.exam.rules.allowKeyboard} />;
  const wordsBefore = (() => {
    try {
      return sessionStorage.getItem(`lekhak.words.${session.sessionId}`) === '1';
    } catch {
      return false;
    }
  })();
  // Only after a microphone check that ran here (it found speech recognition on), or a fresh voiceprint.
  const needsWords =
    !wordsPractised && !wordsBefore && (speechOn || (voiceSetupDone && voice.enrolled)) && !session.exam.rules.practice &&
    state.phase === 'ready' && state.input === 'off' && allSentences(editor.doc).length === 0;
  if (needsWords) return <SubjectWordsScreen paper={session.paper} onFinish={wordsDone} />;

  const rules = session.exam.rules;
  // Lekhak's own voice says every message; with "my screen reader" chosen, the status line is announced instead,
  // never both (found with NVDA, TASKS 9.4).
  const live = reader ? 'polite' : 'off';
  const question = currentQuestion(editor.doc, session.paper);
  const answer = editor.doc.answers.find((a) => a.number === question.number)!;
  const submitted = state.phase === 'submitted';
  // The questions show only once the exam time is running (audit B2), or after submitting.
  const paperOpen = submitted || Boolean(session.clockStartedAt);
  const pending = state.log.filter((i) => !i.receipt).length;
  const conflict = state.log.find((i) => i.error && !i.receipt && /extend|submitted|time/.test(i.error));
  const status = state.speaking ? 'speaking' : state.input;

  const decorate = (s: Sentence) => ({
    className: state.recentIds.includes(s.id) ? 'sentence-new' : '',
    // Each doubtful word is underlined in place, with the reason on hover (TASKS 5.3).
    marks: unsureBySentence.get(s.id)?.map((u) => ({ word: u.word, title: `Check “${u.word}”: ${u.reason}` })),
    after: (
      <sup className={`witness-tick ${witnessed.get(s.id) ? 'ok' : ''}`} aria-hidden="true" title={witnessed.get(s.id) ? 'Saved to server' : 'Saving…'}>
        {witnessed.get(s.id) ? '✓' : '…'}
      </sup>
    ),
  });

  const onType = (e: FormEvent) => {
    e.preventDefault();
    void controller.typeInput(typed);
    setTyped('');
    typer.current?.focus();
  };

  return (
    <div className="exam">
      <header className="exam-top no-print">
        <div className="row">
          <Brand to="/exam" />
          <div>
            <strong>{session.exam.title}</strong>
            <p className="small muted">
              {session.student.name} · Roll {session.student.rollNumber}
              {rules.practice && ' · Practice'}
            </p>
          </div>
        </div>
        <div className="row">
          {/* Only trouble is announced: "Saving…" / "Saved" after every sentence was constant chatter in NVDA. */}
          <span className={`pill ${state.saveState === 'offline' ? 'pill-bad' : pending ? 'pill-warn' : 'pill-ok'}`} role={state.saveState === 'offline' ? 'status' : undefined}>
            <span className="dot" />
            {state.saveState === 'offline' ? 'Offline: saved on this device' : pending ? `Saving ${pending}…` : 'Saved to server'}
          </span>
          {state.waitingClips > 0 && (
            <span className="pill pill-warn" title="Spoken while the exam server couldn't be reached; sent in order when it's back">
              <span className="dot" />
              {state.waitingClips} {state.waitingClips === 1 ? 'recording' : 'recordings'} waiting for the network
            </span>
          )}
          {state.offlineRecognition && (
            <span className="pill pill-warn" role="status" title="Sarvam can't be reached; speech is recognised on the exam server itself">
              <span className="dot" />
              Offline recognition
            </span>
          )}
          {state.paused && !submitted && (
            <span className="pill pill-warn" role="status">
              <span className="dot" />
              Paused by the invigilator
            </span>
          )}
          {!submitted && (
            <span role="timer" className={`timer ${state.remainingMs < 5 * 60_000 ? 'timer-low' : ''}`} aria-label={`Time left ${formatDuration(state.remainingMs)}`}>
              {formatDuration(state.remainingMs)}
            </span>
          )}
          <DisplayControls />
        </div>
        {state.announcement && !submitted && (
          <div className="banner banner-warn" role="alert">
            <strong>Announcement:</strong> {state.announcement}
          </div>
        )}
      </header>

      {conflict && <p className="banner banner-bad" role="alert" style={{ margin: 16 }}>The server refused a change: {conflict.error}</p>}
      {rules.scribeAssist && !submitted && (
        <p className="banner no-print" style={{ margin: 16 }}>
          <strong>Scribe-assist mode.</strong> The scribe types what the student says. Each sentence is read back, and joins the answer only when the
          student holds the key and says yes.
        </p>
      )}
      {state.practice && !submitted && <PracticePanel rules={rules} practice={state.practice} keyboard={rules.allowKeyboard} />}
      {submitted && (
        <div className="no-print" style={{ margin: 16 }}>
          <FeedbackPanel questionLang={question.lang} />
        </div>
      )}

      <div className="exam-body no-print">
        <nav className="qnav" aria-label="Questions">
          {session.paper.questions.map((q) => {
            const a = editor.doc.answers.find((x) => x.number === q.number);
            const count = a?.paragraphs.reduce((n, p) => n + p.sentences.length, 0) ?? 0;
            return (
              <button
                key={q.id}
                aria-current={q.number === question.number}
                disabled={submitted || !paperOpen}
                aria-label={`Question ${q.number}, ${count ? `${count} ${count === 1 ? 'sentence' : 'sentences'}` : 'not answered'}`}
                onClick={() => void controller.goTo(q.number)}
              >
                <span>Q{q.number}</span>
                <span className="done">{count ? `${count} ✓` : '—'}</span>
              </button>
            );
          })}
        </nav>

        <main className="question-card" aria-labelledby="question-title">
          <div className="spread">
            <span className="pill pill-accent">
              Question {question.number} of {session.paper.questions.length} · {question.marks} {question.marks === 1 ? 'mark' : 'marks'} · {LANGUAGE_NAMES[question.lang]}
            </span>
            {state.integrityEvents > 0 && <span className="pill pill-warn">{state.integrityEvents} screen exits recorded</span>}
          </div>
          {paperOpen ? (
            <>
              <h1 className="question-text" id="question-title" lang={question.lang}>
                {question.text}
              </h1>
              {question.options?.length ? (
                <ol className="options" aria-label="Options" lang={question.lang}>
                  {question.options.map((o, i) => {
                    const letter = String.fromCharCode(65 + i);
                    const chosen = answer.paragraphs.some((p) => p.sentences.some((s) => s.kind === 'choice' && s.text === letter));
                    return (
                      <li key={letter} className={chosen ? 'option option-chosen' : 'option'}>
                        {rules.allowKeyboard && !submitted ? (
                          <button type="button" className="option-button" aria-pressed={chosen} onClick={() => void controller.typeInput(`/answer ${letter}`)}>
                            <b>{letter}</b> {o}
                          </button>
                        ) : (
                          <span>
                            <b>{letter}</b> {o}
                            {chosen && <span className="sr-only"> (your answer)</span>}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              ) : null}
            </>
          ) : (
            <h1 className="question-text muted" id="question-title">
              The questions appear when you press Start{rules.allowKeyboard ? ' (or Keyboard, to type)' : ''}. Your exam time starts then.
            </h1>
          )}
          <section className="answer" aria-label="Your answer" aria-live={live}>
            <AnswerView answer={answer} lang={question.lang} decorate={decorate} />
          </section>
          {state.unsure.length > 0 && (
            <div className="banner banner-warn" style={{ marginTop: 16 }}>
              <strong>Words to check:</strong> {state.unsure.map((u) => `“${u.word}”`).join(', ')}
            </div>
          )}
          {state.pending?.kind === 'formula' && (
            <div className="banner" style={{ marginTop: 16 }}>
              Add this formula? <Formula latex={state.pending.result.latex} /> <span className="muted">({state.pending.result.readBack})</span>
            </div>
          )}
        </main>
      </div>

      <section className="dock no-print" aria-label="Voice controls">
        <div className="dock-inner">
          <div className={`orb orb-${status}`} style={{ '--level': state.level } as CSSProperties} aria-hidden="true">
            {status === 'command' ? <CommandIcon /> : status === 'speaking' ? <SpeakerIcon /> : <MicIcon />}
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="dock-status">{submitted ? 'Submitted' : STATUS[status]}</div>
            <p className="dock-message" role={reader ? 'status' : undefined} aria-live={live}>
              {state.message}
            </p>
            {state.interim && (
              // Audit B4: the words as they are spoken. Hidden from screen readers: the finished sentence is announced instead.
              <p className="dock-interim" aria-hidden="true">
                {state.interim}…
              </p>
            )}
            {state.heard && <p className="dock-heard">{state.heard}</p>}
            {showTyping && (rules.allowKeyboard || rules.scribeAssist) && !submitted && (
              <form className="typer" onSubmit={onType}>
                <label htmlFor="typer" className="sr-only">
                  Type a sentence, or start with / for a command
                </label>
                <input
                  id="typer"
                  ref={typer}
                  className="input"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={rules.scribeAssist ? 'Scribe: type what the student says' : 'Type a sentence, or /replace Akbar with Aurangzeb'}
                  autoComplete="off"
                  autoFocus
                />
                <button className="btn" disabled={!typed.trim()}>
                  Add
                </button>
              </form>
            )}
          </div>
          <div className="row dock-actions">
            {!submitted && state.input !== 'off' && (
              // Survey S12: phones and tablets have no Space bar. Press and hold this instead; release to send.
              <button
                type="button"
                className={`btn btn-lg hold-button ${status === 'command' ? 'hold-button-down' : ''}`}
                aria-label="Hold to give a command"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  controller.commandKey(true);
                }}
                onPointerUp={() => controller.commandKey(false)}
                onPointerCancel={() => controller.commandKey(false)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <CommandIcon /> {status === 'command' ? 'Listening… release to send' : 'Hold for a command'}
              </button>
            )}
            {submitted ? (
              <button className="btn btn-primary btn-lg" onClick={() => void controller.leave().then(() => navigate('/'))}>
                Finish
              </button>
            ) : (
              <>
                {state.input === 'off' ? (
                  <button className="btn btn-primary btn-lg" onClick={() => void controller.start()}>
                    <MicIcon /> Start
                  </button>
                ) : (
                  <button className="btn btn-lg" onClick={() => controller.pause()}>
                    Pause
                  </button>
                )}
                {(rules.allowKeyboard || rules.scribeAssist) && (
                  <button
                    className="btn"
                    aria-pressed={showTyping}
                    onClick={() => {
                      if (!showTyping) void controller.openPaper();
                      setShowTyping(!showTyping);
                    }}
                  >
                    Keyboard
                  </button>
                )}
                <button
                  className="btn"
                  onClick={() => {
                    if (window.confirm('Submit your answers now? You cannot change them afterwards.')) void controller.submitByButton();
                  }}
                >
                  Submit
                </button>
                {controller.demo && (
                  <button className="btn btn-danger" onClick={() => void controller.tamper()} title="Demo: what a cheater would do on this laptop">
                    Tamper (demo)
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        {!submitted && (
          <p className="small muted" style={{ maxWidth: 1180, margin: '10px auto 0' }}>
            <span className="hint-keys">
              Hold <span className="kbd">Space</span> (or a USB button sending F13) to give a command. Say “help” while holding it to hear all
              commands.
            </span>
            <span className="hint-touch">After Start, press and hold “Hold for a command”, speak, then let go. Say “help” to hear all commands.</span>
          </p>
        )}
      </section>
    </div>
  );
}


/** The guided exercises on a practice paper (TASKS 9.1). Spoken by the controller; shown here for sighted helpers. */
function PracticePanel({ rules, practice, keyboard }: { rules: { allowFormulas: boolean }; practice: { index: number; completed: string[]; skipped: string[] }; keyboard: boolean }) {
  const exercises = exercisesFor(rules);
  const current = exercises[practice.index];
  return (
    <section className="card practice no-print" aria-label="Practice exercises" style={{ margin: 16 }}>
      <div className="spread">
        <strong>{current ? `Practice: exercise ${practice.index + 1} of ${exercises.length}` : 'Practice complete'}</strong>
        <span className="small muted">Say “skip” to move on, “what should I do” to hear it again.</span>
      </div>
      {current && (
        <p style={{ margin: '8px 0' }}>
          <strong>{current.title}.</strong> {current.say}
          {keyboard && <span className="hint"> {current.typed}</span>}
        </p>
      )}
      <ol className="row small" style={{ flexWrap: 'wrap', gap: 6, listStyle: 'none', padding: 0, margin: 0 }}>
        {exercises.map((e, i) => {
          const state = practice.completed.includes(e.id) ? 'done' : practice.skipped.includes(e.id) ? 'skipped' : i === practice.index ? 'now' : 'todo';
          return (
            <li key={e.id} className={`pill ${state === 'done' ? 'pill-ok' : state === 'now' ? 'pill-accent' : ''}`} aria-current={state === 'now' ? 'step' : undefined}>
              {state === 'done' ? '✓ ' : state === 'skipped' ? '↷ ' : ''}
              {e.title}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
