import { del, get, set } from 'idb-keyval';
import {
  DEFAULT_SPEECH,
  PACE_MAX,
  PACE_MIN,
  VOICE_CHOICES,
  allSentences,
  hashLayout,
  hashText,
  sealEntry,
  sha256Hex,
  type AttestedSttResult,
  type SttPreview,
  type CandidateSession,
  type ClockStart,
  type EditAction,
  type FormulaResult,
  type LogEntry,
  type Pulse,
  type SecondOpinion,
  type SpeechSettings,
  type UnsureWord,
  type VoiceChange,
  type WitnessReceipt,
  isLocalProvider,
} from '@lekhak/contracts';
import { ApiError, api, errorMessage } from '../lib/api';
import { SAMPLE_RATE, VoiceCapture, type CapturedSegment } from '../lib/audio/capture';
import { encodeWav } from '../lib/audio/wav';
import { IntegrityLog, type LogItem } from '../lib/integrity';
import { isSealedCopy, localCryptoAvailable, openCopy, sealCopy, type SealedCopy } from '../lib/localvault';
import { earcon, setVoice, speak, stopSpeaking } from '../lib/speech';
import { looksLikeMaths, spokenFormula } from './spoken-maths';
import {
  appendFormula,
  appendText,
  rewriteSentence,
  sentenceFor,
  applyEdit,
  countersFor,
  createEditorState,
  currentAnswer,
  currentQuestion,
  diffSentences,
  insertsInMiddle,
  landmark,
  questionIntro,
  strictTranscript,
  type EditorAction,
  type EditorState,
  type SentenceMeta,
  containsWord,
} from './model';
import { emphasise } from './emphasis';
import { HELP_TEXT, parseCommand, repeatRequest } from './parser';
import { MESSAGES, SPEECH_LANG, feedbackLang, type FeedbackLang } from './messages';
import { speakLatex } from './latex-speech';
import { moveWalk, startWalk, walkMove, type FormulaPart, type FormulaWalk, type WalkResult } from './formula-walk';
import { advance, exercisesFor, instruction, practiceCommand, skip, startPractice, type Exercise, type PracticeEvent, type PracticeState } from './practice';

export type InputState = 'off' | 'listening' | 'command' | 'processing';

/** A clip worth keeping for later: no connection, the server busy, or speech recognition briefly unreachable.
 *  Not when recognition isn't set up at all (it would never succeed) or the clip was refused. */
function worthResending(err: unknown): boolean {
  if (!(err instanceof ApiError) || !err.retryable) return false;
  return err.body.code !== 'not_configured';
}

interface WaitingClip {
  mode: CapturedSegment['mode'];
  wav: ArrayBuffer;
  audioHash: string;
  audioId: string;
  question: number;
}

type Pending =
  | { kind: 'submit' }
  | { kind: 'formula'; result: FormulaResult; audioHash: string | null; audioId: string | null; transcriptId: string | null; fromDictation?: boolean }
  /** Deleting a whole paragraph waits for "yes" (A7); a single sentence is deleted at once. */
  | { kind: 'delete'; action: EditAction; audioHash: string | null; audioId: string | null; transcriptId: string | null }
  /** Survey S3: the next dictation replaces this sentence. */
  | { kind: 'rewrite'; sentenceId: string; number: number }
  /** Survey S11: the scribe typed this; it joins the answer when the student says yes. */
  | { kind: 'scribe'; text: string }
  | null;

export interface ExamView {
  phase: 'loading' | 'ready' | 'error' | 'submitted';
  error: string | null;
  session: CandidateSession | null;
  editor: EditorState | null;
  log: LogItem[];
  input: InputState;
  speaking: boolean;
  /** Microphone level, 0–1. */
  level: number;
  message: string;
  heard: string;
  /** Audit B4: what recognition hears so far, while the student is still speaking (shown only). */
  interim: string;
  pending: Pending;
  unsure: UnsureWord[];
  remainingMs: number;
  recentIds: string[];
  saveState: 'saved' | 'saving' | 'offline';
  integrityEvents: number;
  /** The last clip was transcribed on the server's own machine because Sarvam couldn't be reached (TASKS 5.4). */
  offlineRecognition: boolean;
  /** The invigilator stopped this candidate's time (TASKS 7.1). */
  paused: boolean;
  /** The latest announcement from the invigilator, shown until the next one (TASKS 7.2). */
  announcement: string | null;
  /** Guided exercises on a practice paper (TASKS 9.1); null in a real exam. */
  practice: PracticeState | null;
  /** Clips spoken while the server couldn't be reached, waiting to be sent in order (audit A9). */
  waitingClips: number;
}

interface LocalCopy {
  version: 2;
  editor: EditorState;
  log: LogItem[];
}

const localKey = (sessionId: string) => `lekhak:exam:${sessionId}`;

/** The saved copy: encrypted since Phase 8 (TASKS 8.3); a plain version-2 copy from before is still read once. */
async function readLocal(stored: SealedCopy | LocalCopy | undefined, key: string): Promise<LocalCopy | undefined> {
  if (isSealedCopy(stored)) return openCopy<LocalCopy>(key, stored).catch(() => undefined);
  return stored?.version === 2 ? stored : undefined;
}

/** Events logged when the student leaves the exam screen; the invigilator's notices are events too but aren't exits. */
const SCREEN_EXITS = new Set(['tab_hidden', 'focus_lost', 'fullscreen_exit']);

const TWO_ENGINES = 'The two speech engines heard this differently.';

/** Runs one exam sitting against the real server. React only renders `getState()`. */
export class ExamController {
  private state: ExamView = {
    phase: 'loading',
    error: null,
    session: null,
    editor: null,
    log: [],
    input: 'off',
    speaking: false,
    level: 0,
    message: 'Loading your exam…',
    heard: '',
    interim: '',
    pending: null,
    unsure: [],
    remainingMs: 0,
    recentIds: [],
    saveState: 'saved',
    integrityEvents: 0,
    offlineRecognition: false,
    paused: false,
    announcement: null,
    practice: null,
    waitingClips: 0,
  };
  private exercises: Exercise[] = [];
  /** Clips that couldn't be sent yet, oldest first (A9). Kept in memory: a reload while offline can't recover the page anyway. */
  private waiting: WaitingClip[] = [];
  private resendTimer?: ReturnType<typeof setTimeout>;
  private resendDelay = 3000;
  /** Said once when the student presses Start after a recovery (A5). */
  private restored: string | null = null;
  /** The paper overview (audit C2) is spoken once, on the first Start. */
  private overviewGiven = false;
  /** Minutes the invigilator had added at the last pulse (null before the first: nothing to announce). */
  private extendedMinutes: number | null = null;
  /** The last thing Lekhak said, for "repeat that" (A6). */
  private lastSaid: { text: string; lang: Parameters<typeof speak>[1] } | null = null;
  private readonly listeners = new Set<() => void>();
  private history: EditorState[] = [];
  /** Survey S7: the formula being gone through part by part, if any. Any other command or dictation ends it. */
  private walk: FormulaWalk | null = null;
  private log?: IntegrityLog;
  private capture?: VoiceCapture;
  private work: Promise<unknown> = Promise.resolve();
  private clockOffset = 0;
  private timer?: ReturnType<typeof setInterval>;
  private pulseTimer?: ReturnType<typeof setInterval>;
  private lastAnnouncement = 0;
  private snapshotTimer?: ReturnType<typeof setTimeout>;
  private warned = new Set<number>();
  private segments = 0;
  private lastEventAt = 0;
  private disposed = false;
  /** openPaper() has been asked for once (it is idempotent). */
  private paperRequested = false;
  readonly demo = new URLSearchParams(window.location.search).has('demo');

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): ExamView => this.state;

  private set(patch: Partial<ExamView>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private syncLog = (): void => {
    const items = this.log?.items ?? [];
    this.set({ log: [...items], integrityEvents: items.filter((i) => i.entry.op === 'event' && SCREEN_EXITS.has(i.entry.detail ?? '')).length });
  };

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.work.then(task, task);
    this.work = run.catch((err) => this.report(err));
    return run;
  }

  // ── Start-up and recovery ──────────────────────────────

  async init(): Promise<void> {
    let session: CandidateSession;
    try {
      session = await api.get<CandidateSession>('/api/candidate/session');
    } catch (err) {
      this.set({ phase: 'error', error: err instanceof ApiError && err.status === 401 ? 'not_joined' : errorMessage(err) });
      return;
    }
    if (this.disposed) return;
    this.clockOffset = Date.parse(session.serverTime) - Date.now();
    const send = (entry: LogEntry) => api.post<WitnessReceipt>('/api/candidate/log', entry);

    const serverChain = session.chain;
    const stored = await get<SealedCopy | LocalCopy>(localKey(session.sessionId)).catch(() => undefined);
    const local = await readLocal(stored, session.localKey);
    if (this.disposed) return;
    const localMatches =
      local?.version === 2 &&
      local.log.length >= serverChain.length &&
      serverChain.every((r, i) => local.log[i]?.entry.entryHash === r.entry.entryHash);

    let editor: EditorState;
    let items: LogItem[];
    if (local && localMatches) {
      editor = local.editor;
      items = local.log.map((item, i) => ({ ...item, receipt: serverChain[i]?.receipt ?? item.receipt }));
    } else {
      items = serverChain.map((r) => ({ entry: r.entry, receipt: r.receipt, error: null }));
      const witnessedIds = serverChain.flatMap((r) => (r.entry.sentenceId ? [r.entry.sentenceId] : []));
      editor = session.document
        ? { doc: session.document, counters: countersFor(session.document, session.paper, witnessedIds) }
        : (() => {
            const fresh = createEditorState(session.sessionId, session.paper);
            return { doc: fresh.doc, counters: countersFor(fresh.doc, session.paper, witnessedIds) };
          })();
    }

    this.log = new IntegrityLog(session.sessionId, send, this.syncLog, items, (err) => void this.onLogRefused(err));
    if (session.exam.rules.practice) {
      this.exercises = exercisesFor(session.exam.rules);
      this.set({ practice: this.loadPractice(session.sessionId) });
    }
    setVoice(session.speech ?? DEFAULT_SPEECH);
    const submitted = Boolean(session.submittedAt);
    this.set({
      phase: submitted ? 'submitted' : 'ready',
      session,
      editor: submitted ? { ...editor, doc: { ...editor.doc, submitted: true } } : editor,
      message: submitted
        ? 'This exam is submitted.'
        : allSentences(editor.doc).length
          ? this.welcomeBack(editor, session)
          : 'Press Start when you are ready.',
    });
    this.syncLog();
    if (submitted) return;

    if (items.length === 0) {
      await this.log.append({ op: 'session_start', sentenceId: null, textHash: null, audioHash: null, source: 'system', detail: null });
    }
    void this.log.flush();
    await this.saveLocal();
    this.set({ paused: session.paused });
    this.lastAnnouncement = Number(sessionStorage.getItem(`lekhak:announced:${session.sessionId}`) ?? 0);
    this.startClock();
    this.startPulse();
    this.watchFocus();
  }

  /** After the consent screen or the voiceprint recording. */
  setVoice(voice: CandidateSession['voice']): void {
    if (this.state.session) this.set({ session: { ...this.state.session, voice } });
  }

  dispose(): void {
    this.disposed = true;
    this.capture?.stop();
    this.log?.stop();
    stopSpeaking();
    if (this.timer) clearInterval(this.timer);
    if (this.pulseTimer) clearInterval(this.pulseTimer);
    if (this.resendTimer) clearTimeout(this.resendTimer);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('fullscreenchange', this.onFullscreen);
  }

  // ── Clock ──────────────────────────────────────────────

  private startClock(): void {
    const tick = () => {
      const session = this.state.session;
      if (!session || this.state.phase !== 'ready') return;
      // Paused: the clock stands still (the server moves the deadline on), with no warnings and no submit.
      if (this.state.paused && this.state.remainingMs > 0) return;
      const remainingMs = Date.parse(session.deadline) - (Date.now() + this.clockOffset);
      this.set({ remainingMs: Math.max(0, remainingMs) });
      if (this.state.paused) return;
      for (const minutes of [10, 5, 1]) {
        if (remainingMs <= minutes * 60_000 && remainingMs > (minutes - 1) * 60_000 && !this.warned.has(minutes)) {
          this.warned.add(minutes);
          earcon('warning');
          void this.sayIn('minutesLeft', minutes);
        }
      }
      if (remainingMs <= 0) void this.enqueue(() => this.doSubmit(true));
    };
    tick();
    this.timer = setInterval(tick, 1000);
  }

  // ── The invigilator: pause, extra time, announcements (Phase 7) ──

  private startPulse(): void {
    let pendingBefore = new Set<number>();
    const poll = async () => {
      if (this.disposed || this.state.phase !== 'ready') return;
      try {
        // A change still on its way isn't "not synced": count only those already waiting at the last check,
        // or the invigilator is warned every time a check lands in the middle of a normal save.
        const pending = this.state.log.filter((i) => !i.receipt).map((i) => i.entry.seq);
        const unsynced = pending.filter((seq) => pendingBefore.has(seq)).length + this.waiting.length;
        pendingBefore = new Set(pending);
        const pulse = await api.get<Pulse>(`/api/candidate/pulse?after=${this.lastAnnouncement}&unsynced=${unsynced}`);
        await this.applyPulse(pulse);
      } catch {
        // Offline for a moment: the clock keeps running locally; the next poll catches up.
      }
    };
    void poll();
    this.pulseTimer = setInterval(() => void poll(), 5000);
  }

  private async applyPulse(pulse: Pulse): Promise<void> {
    const session = this.state.session;
    if (!session || this.state.phase !== 'ready') return;
    this.clockOffset = Date.parse(pulse.serverTime) - Date.now();
    if (pulse.submittedAt) {
      this.set({ phase: 'submitted', message: 'Your exam was submitted when the time ran out.' });
      return;
    }
    // Extra time is what the invigilator added, not any later deadline: pressing Start moves the deadline too (B2).
    const addedMinutes = this.extendedMinutes === null ? 0 : pulse.extendedMinutes - this.extendedMinutes;
    this.extendedMinutes = pulse.extendedMinutes;
    this.set({ session: { ...session, deadline: pulse.deadline } });
    if (pulse.paused !== this.state.paused) {
      this.set({ paused: pulse.paused });
      await this.logSystem(pulse.paused ? 'paused' : 'resumed');
      earcon('warning');
      await (pulse.paused ? this.sayIn('paused') : this.sayIn('resumed'));
      if (!pulse.paused) await this.speakLocal(this.formatRemaining());
    } else if (!pulse.paused && addedMinutes > 0) {
      const minutes = addedMinutes;
      for (const m of [...this.warned]) if (Date.parse(pulse.deadline) - Date.now() > m * 60_000) this.warned.delete(m);
      await this.logSystem(`extra_time:${minutes}`);
      earcon('warning');
      await this.speakLocal(`${this.tr('extraTime', minutes)} ${this.formatRemaining()}`);
    }
    for (const a of pulse.announcements) {
      this.lastAnnouncement = a.id;
      sessionStorage.setItem(`lekhak:announced:${session.sessionId}`, String(a.id));
      this.set({ announcement: a.text });
      await this.logSystem(`announcement:${a.id}`);
      earcon('warning');
      await this.sayIn('announcement', a.text);
    }
  }

  /** What the student was told by the invigilator goes into the chain, so the teacher sees when it reached them. */
  private async logSystem(detail: string): Promise<void> {
    await this.log?.append({ op: 'event', sentenceId: null, textHash: null, audioHash: null, source: 'system', detail });
  }

  /** After a reload or a new laptop (A5): what was restored, where the cursor is, and the time left. */
  private welcomeBack(editor: EditorState, session: CandidateSession): string {
    const n = allSentences(editor.doc).length;
    const q = currentQuestion(editor.doc, session.paper);
    const left = Math.max(0, Date.parse(session.deadline) - (Date.now() + this.clockOffset));
    const minutes = Math.ceil(left / 60_000);
    const time = minutes > 1 ? `${minutes} minutes left.` : 'Less than a minute left.';
    const here = session.paper.questions.length > 1 ? `Question ${q.number}. ` : '';
    this.restored = `Welcome back. Your work is restored: ${n} ${n === 1 ? 'sentence' : 'sentences'}. ${here}${landmark(editor)} ${time}`;
    return this.restored;
  }

  /** What to say for one step through a formula (survey S7). */
  private walkSay(result: WalkResult): string {
    const words = (part: FormulaPart) => part.words ?? this.tr('walkUnreadable');
    switch (result.kind) {
      case 'stopped':
        return this.tr('walkStopped');
      case 'whole':
        return this.tr('walkWhole', words(result.part));
      case 'last':
        return this.tr('walkLast');
      case 'first':
        return this.tr('walkFirst');
      case 'nothingInside':
        return this.tr('walkNothingInside');
      case 'top':
        return this.tr('walkTop');
      case 'at': {
        const { label } = result.part;
        const name =
          label.key === 'part'
            ? this.tr('walkPart', label.n, label.of)
            : this.tr(
                ({
                  fraction: 'walkFraction',
                  numerator: 'walkNumerator',
                  denominator: 'walkDenominator',
                  root: 'walkRoot',
                  inside: 'walkInside',
                  rootIndex: 'walkRootIndex',
                  power: 'walkPower',
                  subscript: 'walkSubscript',
                  brackets: 'walkBrackets',
                } as const)[label.key],
              );
        const inside = result.part.children.length ? ` ${this.tr('walkHasInside')}` : '';
        return `${name}: ${words(result.part)}.${inside}`;
      }
    }
  }

  private formatRemaining(): string {
    return this.tr('minutesLeft', Math.ceil(this.state.remainingMs / 60_000));
  }

  // ── Feedback in the question's language (audit A3) ───

  private get feedback(): FeedbackLang {
    const { editor, session } = this.state;
    return editor && session ? feedbackLang(currentQuestion(editor.doc, session.paper).lang) : 'en';
  }

  private get speechLang(): (typeof SPEECH_LANG)[FeedbackLang] {
    return SPEECH_LANG[this.feedback];
  }

  private tr<K extends keyof typeof MESSAGES>(key: K, ...args: Parameters<(typeof MESSAGES)[K]>): string {
    return (MESSAGES[key] as (...a: unknown[]) => Record<FeedbackLang, string>)(...args)[this.feedback];
  }

  private sayIn<K extends keyof typeof MESSAGES>(key: K, ...args: Parameters<(typeof MESSAGES)[K]>): Promise<void> {
    return this.say(this.tr(key, ...args), this.speechLang);
  }

  /** Text already in the feedback language (or made from translated parts), spoken with the matching voice. */
  private speakLocal(text: string): Promise<void> {
    return this.say(text, this.speechLang);
  }

  // ── Locked screen: leaving the exam is recorded in the chain ──

  private watchFocus(): void {
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('fullscreenchange', this.onFullscreen);
  }

  private onVisibility = () => {
    if (document.visibilityState === 'hidden') void this.recordEvent('tab_hidden');
  };
  private onBlur = () => void this.recordEvent('focus_lost');
  private onFullscreen = () => {
    if (!document.fullscreenElement && this.state.session?.exam.rules.lockScreen) void this.recordEvent('fullscreen_exit');
  };

  private async recordEvent(detail: string): Promise<void> {
    const rules = this.state.session?.exam.rules;
    if (!rules?.lockScreen || this.state.phase !== 'ready' || this.state.input === 'off' || !this.log) return;
    if (Date.now() - this.lastEventAt < 1500) return;
    this.lastEventAt = Date.now();
    await this.log.append({ op: 'event', sentenceId: null, textHash: null, audioHash: null, source: 'system', detail });
    this.set({ message: 'Leaving the exam screen was recorded for your teacher.' });
  }

  // ── Listening ──────────────────────────────────────────

  async start(): Promise<void> {
    const { session, editor } = this.state;
    if (!session || !editor || this.state.phase !== 'ready') return;
    if (session.exam.rules.lockScreen && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => undefined);
    }
    this.capture ??= new VoiceCapture(
      (segment) => void this.enqueue(() => this.handleSegment(segment)),
      (db) => {
        if (this.state.input === 'listening' || this.state.input === 'command') this.set({ level: Math.max(0, Math.min(1, (db + 60) / 45)) });
      },
      (pcm) => void this.preview(pcm),
    );
    try {
      await this.capture.start();
    } catch (err) {
      earcon('error');
      const why = window.isSecureContext
        ? `The microphone is not available (${errorMessage(err)}).`
        : 'The microphone only works when Lekhak is opened over a secure https address, or on the exam server itself. Please tell your invigilator.';
      if (session.exam.rules.allowKeyboard) await this.openPaper(); // typing instead: they need the questions
      await this.say(`${why}${session.exam.rules.allowKeyboard ? ' You can type instead.' : ''}`);
      return;
    }
    this.set({ input: 'listening' });
    earcon('start');
    await this.openPaper();
    const q = currentQuestion(editor.doc, session.paper);
    const practice = this.state.practice;
    const intro = this.restored
      ? `${this.restored} Hold the space bar to give a command. `
      : practice
      ? 'This is a practice paper. Lekhak will talk you through each command once. To move on, hold the space bar and say skip; to hear the exercise again, say what should I do. '
      : this.tr('examStarted');
    const firstStart = !this.restored && !practice && !this.overviewGiven && session.paper.questions.length > 1;
    this.restored = null;
    await this.speakLocal(intro);
    if (firstStart) {
      this.overviewGiven = true;
      const { rules } = session.exam;
      const marks = session.paper.questions.reduce((n, x) => n + x.marks, 0);
      await this.sayIn('paperOverview', session.paper.questions.length, marks, rules.durationMinutes + rules.extraTimeMinutes);
    }
    await this.say(questionIntro(q), q.lang);
    if (practice) await this.say(instruction(practice, this.exercises));
  }

  /** Audit B4: one preview at a time; the answer only ever gets the finished clip's witnessed transcript. */
  private previewing = false;
  private previewOff = false;

  private async preview(pcm: Float32Array): Promise<void> {
    const { session, editor } = this.state;
    if (this.previewing || this.previewOff || !session || !editor || this.state.input !== 'listening') return;
    this.previewing = true;
    try {
      const q = currentQuestion(editor.doc, session.paper);
      const heard = await api.upload<SttPreview>(`/api/candidate/stt/preview?question=${q.number}`, encodeWav(pcm, SAMPLE_RATE), 'audio/wav');
      if (heard.text.trim() && this.state.input === 'listening') this.set({ interim: heard.text.trim() });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) this.previewOff = true; // turned off on this server
    } finally {
      this.previewing = false;
    }
  }

  pause(): void {
    this.capture?.stop();
    this.capture = undefined;
    this.set({ input: 'off', level: 0, message: 'Microphone paused. Press Start to continue.' });
  }

  commandKey(down: boolean): void {
    if (!this.capture?.running || this.state.phase !== 'ready') return;
    if (down) {
      stopSpeaking();
      this.capture.setMuted(false);
      earcon('command-on');
      this.set({ input: 'command' });
    } else {
      earcon('command-off');
      this.set({ input: 'listening' });
    }
    this.capture.setCommandKey(down);
  }

  private async handleSegment(segment: CapturedSegment): Promise<void> {
    const { session, editor } = this.state;
    if (!session || !editor || this.state.phase !== 'ready') return;
    if (this.state.interim) this.set({ interim: '' }); // the finished clip's words take over
    if (this.state.paused) {
      await this.sayIn('pausedWait');
      return;
    }
    const wav = encodeWav(segment.pcm, SAMPLE_RATE);
    const audioHash = await sha256Hex(wav);
    const audioId = `a${Date.now().toString(36)}-${++this.segments}`;
    const clip: WaitingClip = { mode: segment.mode, wav, audioHash, audioId, question: editor.doc.currentQuestion };
    // Clips already waiting for the network go first, so sentences stay in the order they were spoken (A9).
    if (this.waiting.length) {
      this.queueClip(clip);
      return;
    }
    const back = this.state.input === 'off' ? 'off' : 'listening';
    this.set({ input: 'processing' });

    // The server transcribes the clip, keeps it (encrypted, for the teacher to replay) and records
    // what it heard. The log then points at that record, so it can't claim words that weren't said.
    try {
      const result = await this.sendClip(clip);
      await this.useClip(clip, result, false);
    } catch (err) {
      if (worthResending(err)) {
        this.queueClip(clip); // no connection (or the server is busy): keep it and send it later
        return;
      }
      earcon('error');
      await this.sayIn('couldntHear', errorMessage(err));
    } finally {
      if (this.state.input === 'processing') this.set({ input: back });
    }
  }

  private sendClip(clip: WaitingClip): Promise<AttestedSttResult> {
    return api.upload<AttestedSttResult>(`/api/candidate/stt?mode=${clip.mode}&question=${clip.question}`, clip.wav, 'audio/wav');
  }

  private queueClip(clip: WaitingClip): void {
    const first = this.waiting.length === 0;
    this.waiting.push(clip);
    this.set({ waitingClips: this.waiting.length });
    if (first) {
      earcon('warning');
      void this.sayIn('offlineQueued');
      this.resendDelay = 3000;
      this.scheduleResend();
    }
  }

  private scheduleResend(): void {
    if (this.resendTimer || this.disposed) return;
    this.resendTimer = setTimeout(() => {
      this.resendTimer = undefined;
      void this.enqueue(() => this.resendWaiting());
    }, this.resendDelay);
  }

  /** Sends waiting clips oldest first; stops at the first that still can't be sent and tries again later. */
  private async resendWaiting(): Promise<void> {
    let sent = 0;
    while (this.waiting.length && !this.disposed) {
      const clip = this.waiting[0]!;
      let result: AttestedSttResult;
      try {
        result = await this.sendClip(clip);
      } catch (err) {
        if (worthResending(err)) {
          this.resendDelay = Math.min(30_000, this.resendDelay * 2);
          this.scheduleResend();
          return;
        }
        this.waiting.shift(); // refused for good (e.g. the exam ended): say so and move on
        this.set({ waitingClips: this.waiting.length });
        earcon('error');
        await this.say(`A recording made while offline could not be used (${errorMessage(err)}).`);
        continue;
      }
      this.waiting.shift();
      this.set({ waitingClips: this.waiting.length });
      sent += 1;
      await this.useClip(clip, result, true);
    }
    if (sent) await this.sayIn('connectionBack', sent);
  }

  /** What the server heard in a clip, written into the answer (dictation) or run (a command). */
  private async useClip(clip: WaitingClip, result: AttestedSttResult, late: boolean): Promise<void> {
    const session = this.state.session;
    if (!session) return;
    const { mode, audioHash, audioId } = clip;
    const text = result.text.trim();
    const offline = isLocalProvider(result.provider);
    if (offline !== this.state.offlineRecognition) this.set({ offlineRecognition: offline });
    if (!text) return;
    this.set({ heard: `${mode === 'command' ? 'Command' : 'Heard'}${offline ? ' (offline)' : ''}: ${text}` });
    if (mode === 'dictation' && !late && session.exam.rules.allowFormulas && !session.exam.rules.strictMode && looksLikeMaths(text)) {
      // Spoken maths is written as symbols, not words: the same read-back and spoken yes as "formula …".
      await this.execute({ action: 'write_formula', spoken: spokenFormula(text) } as EditAction, audioHash, audioId, result.transcriptId);
      const pending = this.state.pending;
      if (pending?.kind === 'formula') this.set({ pending: { ...pending, fromDictation: true } });
      return;
    }
    if (mode === 'dictation') {
      const words = session.exam.rules.strictMode ? strictTranscript(text) : text;
      await this.dictate(words, { source: 'voice', audioId }, audioHash, result.transcriptId);
      // The second engine finishes after this; its doubts arrive without the student asking (TASKS 5.3).
      if (result.secondOpinion) void this.checkSecondOpinion(result.transcriptId, [...this.state.recentIds]);
    } else if (late) {
      // Run late, "delete that" could hit a different sentence than the student meant: ask again instead.
      await this.sayIn('lateCommand', text);
    } else {
      await this.runCommand(text, audioHash, audioId, result.transcriptId);
    }
  }

  /** Marks the words the local engine heard differently in the sentences this clip wrote. */
  private async checkSecondOpinion(transcriptId: string, sentenceIds: string[]): Promise<void> {
    let opinion: SecondOpinion;
    try {
      opinion = await api.get<SecondOpinion>(`/api/candidate/stt/${encodeURIComponent(transcriptId)}/second-opinion`);
    } catch {
      return; // a second opinion is a bonus; never an error for the student
    }
    const editor = this.state.editor;
    if (!opinion.ready || !opinion.words.length || !editor) return;
    const sentences = editor.doc.answers.flatMap((a) => a.paragraphs.flatMap((p) => p.sentences)).filter((s) => sentenceIds.includes(s.id) && s.kind === 'text');
    const found: UnsureWord[] = [];
    for (const word of opinion.words) {
      const sentence = sentences.find((s) => containsWord(s.text, word));
      if (sentence) found.push({ sentenceId: sentence.id, word, reason: TWO_ENGINES });
    }
    if (!found.length) return;
    const known = (u: UnsureWord) => found.some((f) => f.sentenceId === u.sentenceId && f.word === u.word);
    this.set({ unsure: [...this.state.unsure.filter((u) => !known(u)), ...found] });
    // The underline is invisible to a blind student: a tone always, and a short note unless they chose brief (A1).
    earcon('unsure');
    if (this.speech.verbosity !== 'brief') {
      const words = found.map((f) => f.word).join(', ');
      void this.enqueue(() =>
        this.sayIn('wordsToCheck', found.length, words),
      );
    }
  }

  // ── Keyboard fallback ──────────────────────────────────

  /**
   * Shows the questions and starts the exam time (audit B2): the questions stay hidden until the student
   * presses Start or chooses to type, so nobody can read the paper while the clock isn't running.
   */
  async openPaper(): Promise<void> {
    if (this.paperRequested || this.state.session?.clockStartedAt) return;
    this.paperRequested = true;
    let started = new Date().toISOString();
    try {
      const clock = await api.post<ClockStart>('/api/candidate/start');
      started = clock.clockStartedAt ?? started;
      if (this.state.session) this.set({ session: { ...this.state.session, deadline: clock.deadline } });
    } catch {
      // offline: the server starts the clock with the first change it receives
    }
    if (this.state.session) this.set({ session: { ...this.state.session, clockStartedAt: started } });
  }

  typeInput(raw: string): Promise<void> {
    const text = raw.trim();
    const rules = this.state.session?.exam.rules;
    if (!text || !(rules?.allowKeyboard || rules?.scribeAssist)) return Promise.resolve();
    return this.enqueue(async () => {
      await this.openPaper();
      this.set({ heard: `Typed: ${text}` });
      if (text.startsWith('/')) await this.runCommand(text.slice(1), null, null, null);
      else if (rules?.scribeAssist) {
        // Survey S11: read the scribe's words back; the student decides.
        this.set({ pending: { kind: 'scribe', text } });
        earcon('command-on');
        await this.say(this.tr('scribeAsk', text), currentQuestion(this.state.editor!.doc, this.state.session!.paper).lang);
      } else await this.dictate(text, { source: 'keyboard', audioId: null }, null, null);
    });
  }

  goTo(number: number): Promise<void> {
    return this.enqueue(async () => {
      await this.execute({ type: 'action', action: 'go_to_question', number }, null, null, null);
    });
  }

  // ── Editing ────────────────────────────────────────────

  private async dictate(text: string, meta: SentenceMeta, audioHash: string | null, transcriptId: string | null): Promise<void> {
    const editor = this.state.editor;
    if (!editor || this.state.phase !== 'ready') return;
    this.walk = null;
    const pending = this.state.pending;
    if (pending) this.set({ pending: null });
    if (pending?.kind === 'rewrite') {
      // Survey S3: a delete of the old sentence and an insert of the new words, both in the integrity log.
      const next = rewriteSentence(editor, pending.sentenceId, text, meta);
      if (next) {
        await this.commit(next, { source: meta.source, audioHash, transcriptId });
        earcon('saved');
        await this.sayIn('rewritten', pending.number);
        return;
      }
    }
    const middle = insertsInMiddle(editor);
    const next = appendText(editor, text, meta);
    await this.commit(next, { source: meta.source, audioHash, transcriptId });
    earcon('saved');
    // Writing in the middle of an answer: say where the words went, so the student isn't lost (TASKS 4.4).
    const verbosity = this.speech.verbosity;
    if (verbosity === 'detailed') await this.say(`Written: ${emphasise(text)}. ${landmark(next)}`, currentQuestion(next.doc, this.state.session!.paper).lang);
    else if (middle && verbosity === 'normal') await this.say(landmark(next));
    await this.practiceStep({ kind: 'dictated' });
  }

  // ── Practice exercises (TASKS 9.1) ─────────────────────

  private loadPractice(sessionId: string): PracticeState {
    try {
      const saved = JSON.parse(sessionStorage.getItem(`lekhak:practice:${sessionId}`) ?? 'null') as PracticeState | null;
      if (saved && Number.isInteger(saved.index)) return saved;
    } catch {
      // storage blocked or corrupt: start again
    }
    return startPractice();
  }

  private savePractice(state: PracticeState): void {
    this.set({ practice: state });
    try {
      sessionStorage.setItem(`lekhak:practice:${this.state.session!.sessionId}`, JSON.stringify(state));
    } catch {
      // not kept across a reload; the exercises still work
    }
  }

  /** Something happened: if it was the exercise in hand, say well done and what to try next. */
  private async practiceStep(event: PracticeEvent): Promise<void> {
    const practice = this.state.practice;
    if (!practice) return;
    const step = advance(practice, this.exercises, event);
    if (!step.say) return;
    this.savePractice(step.state);
    earcon('saved');
    await this.say(step.say);
  }

  /** "Skip" and "what should I do" on a practice paper; true when handled. */
  private async practiceWords(text: string): Promise<boolean> {
    const practice = this.state.practice;
    const word = practice ? practiceCommand(text) : null;
    if (!practice || !word) return false;
    if (word === 'repeat') {
      await this.say(instruction(practice, this.exercises));
      return true;
    }
    const step = skip(practice, this.exercises);
    this.savePractice(step.state);
    await this.say(step.say);
    return true;
  }

  /** Runs an action and tells the practice exercises whether it did anything. */
  private async run(action: EditAction, audioHash: string | null, audioId: string | null, transcriptId: string | null): Promise<boolean> {
    const before = this.state.editor;
    const handled = await this.execute(action, audioHash, audioId, transcriptId);
    if (handled) await this.practiceStep({ kind: 'action', action: action.action, changed: this.state.editor !== before });
    return handled;
  }

  private get speech(): SpeechSettings {
    return this.state.session?.speech ?? DEFAULT_SPEECH;
  }

  /** "Speak faster", "change voice", "be brief": applied at once and saved on the student (TASKS 4.5). */
  private async changeVoice(change: VoiceChange): Promise<void> {
    const session = this.state.session!;
    const now = this.speech;
    const next: SpeechSettings = { ...now };
    let say: string;
    switch (change) {
      case 'faster':
      case 'slower': {
        const pace = Math.round((now.pace + (change === 'faster' ? 0.25 : -0.25)) * 100) / 100;
        if (pace > PACE_MAX || pace < PACE_MIN) {
          await this.say(change === 'faster' ? 'This is already the fastest speed.' : 'This is already the slowest speed.');
          return;
        }
        next.pace = pace;
        say = change === 'faster' ? 'Speaking faster.' : 'Speaking slower.';
        break;
      }
      case 'reset_speed':
        next.pace = 1;
        say = 'Normal speed.';
        break;
      case 'next_voice': {
        const index = VOICE_CHOICES.indexOf((now.speaker ?? VOICE_CHOICES[0]) as (typeof VOICE_CHOICES)[number]);
        next.speaker = VOICE_CHOICES[(index + 1) % VOICE_CHOICES.length]!;
        say = 'This is my new voice.';
        break;
      }
      default:
        next.verbosity = change;
        say = change === 'brief' ? 'I will be brief.' : change === 'detailed' ? 'I will tell you more, and read back what you dictate.' : 'Normal detail.';
    }
    this.set({ session: { ...session, speech: next } });
    setVoice(next);
    await this.say(say);
    try {
      const saved = await api.post<SpeechSettings>('/api/candidate/voice/settings', next);
      if (this.state.session) this.set({ session: { ...this.state.session, speech: saved } });
    } catch {
      // Still applied for this exam; it just isn't remembered for the next one.
    }
  }

  private async runCommand(text: string, audioHash: string | null, audioId: string | null, transcriptId: string | null): Promise<void> {
    if (await this.practiceWords(text)) return;
    if (repeatRequest(text)) {
      await (this.lastSaid ? this.say(this.lastSaid.text, this.lastSaid.lang) : this.sayIn('nothingToRepeat'));
      return;
    }
    if (this.walk) {
      // Survey S7: "next", "inside"… move within the formula; anything else ends the walk and runs as usual.
      const move = walkMove(text);
      if (move) {
        const { walk, result } = moveWalk(this.walk, move);
        this.walk = walk;
        await this.say(this.walkSay(result), this.speechLang);
        return;
      }
      this.walk = null;
    }
    const ruled = parseCommand(text);
    if (ruled) {
      const handled = await this.run(ruled, audioHash, audioId, transcriptId);
      if (handled || ruled.action !== 'replace') return;
    }
    // Rules didn't understand it, or a replace couldn't find its words (often misheard): ask the AI.
    await this.say(this.tr('letMeCheck'), this.speechLang, false);
    const editor = this.state.editor!;
    const session = this.state.session!;
    try {
      const outcome = await api.post<{ action: EditAction | null; say: string | null }>('/api/candidate/ai/command', {
        text,
        sentences: currentAnswer(editor.doc)
          .paragraphs.flatMap((p) => p.sentences)
          .filter((s) => s.kind === 'text')
          .map((s) => ({ id: s.id, text: s.text })),
        questionNumber: editor.doc.currentQuestion,
        questionCount: session.paper.questions.length,
      });
      if (!outcome.action) {
        earcon('error');
        return this.say(outcome.say ?? `Sorry, I didn't understand: ${text}`);
      }
      await this.run(outcome.action, audioHash, audioId, transcriptId);
    } catch (err) {
      earcon('error');
      await this.sayIn('notUnderstood', errorMessage(err));
    }
  }

  /** Returns false only when an edit found nothing to change. */
  private async execute(
    action: EditAction,
    audioHash: string | null,
    audioId: string | null,
    transcriptId: string | null,
    confirmed = false,
  ): Promise<boolean> {
    const { editor, session, pending } = this.state;
    if (!editor || !session) return true;

    if (action.action === 'confirm' || action.action === 'cancel') {
      if (!pending) {
        await this.sayIn('nothingToConfirm');
        return true;
      }
      this.set({ pending: null });
      if (action.action === 'cancel') {
        await this.sayIn('cancelled');
        return true;
      }
      if (pending.kind === 'scribe') {
        if (!audioHash || !transcriptId) {
          // Only the student's own spoken yes counts; a typed yes would be the scribe confirming themselves.
          this.set({ pending });
          earcon('error');
          await this.sayIn('scribeNeedsVoice');
          return true;
        }
        await this.commit(appendText(editor, pending.text, { source: 'keyboard', audioId }), {
          source: 'command',
          audioHash,
          transcriptId,
          scribe: true,
        });
        earcon('saved');
        await this.sayIn('scribeAdded');
        return true;
      }
      if (pending.kind === 'rewrite') {
        this.set({ pending });
        await this.sayIn('rewriteWaiting', pending.number);
        return true;
      }
      if (pending.kind === 'submit') {
        await this.doSubmit(false);
        return true;
      }
      if (pending.kind === 'delete') {
        return this.execute(pending.action, pending.audioHash, pending.audioId, pending.transcriptId, true);
      }
      await this.commit(appendFormula(editor, pending.result.latex, { source: 'voice', audioId: pending.audioId }), {
        // Maths said while dictating comes from a dictation transcript; "formula …" from a command one.
        source: pending.fromDictation ? 'voice' : 'command',
        audioHash: pending.audioHash,
        transcriptId: pending.transcriptId,
      });
      await this.sayIn('formulaAdded');
      return true;
    }
    if (pending) this.set({ pending: null });

    switch (action.action) {
      case 'undo': {
        const previous = this.history.pop();
        if (!previous) {
          await this.sayIn('nothingToUndo');
          return true;
        }
        const restored: EditorState = {
          doc: { ...structuredClone(previous.doc), currentQuestion: editor.doc.currentQuestion },
          counters: structuredClone(editor.counters),
          cursors: structuredClone(previous.cursors),
        };
        await this.commit(restored, { source: 'command', audioHash, transcriptId, detail: 'undo' }, false);
        await this.sayIn('undone');
        return true;
      }
      case 'submit': {
        const answered = editor.doc.answers.filter((a) => a.paragraphs.some((p) => p.sentences.length)).length;
        this.set({ pending: { kind: 'submit' } });
        await this.sayIn('submitAsk', answered, session.paper.questions.length);
        return true;
      }
      case 'write_formula': {
        if (!session.exam.rules.allowFormulas) {
          await this.say('Formulas are not allowed in this exam.');
          return true;
        }
        const result = await api.post<FormulaResult>('/api/candidate/ai/formula', { spoken: action.spoken, transcriptId });
        this.set({ pending: { kind: 'formula', result, audioHash, audioId, transcriptId } });
        // The read-back is made from the LaTeX that will be written (audit C5), not taken from the same AI reply.
        const said = speakLatex(result.latex);
        await this.say(
          said
            ? `I will write: ${said}. Say yes to add it, or no.`
            : `I will write a formula I can't read out exactly. Roughly: ${result.readBack}. Say yes to add it, or no and say it again more simply.`,
        );
        return true;
      }
      case 'rewrite': {
        const target = sentenceFor(editor, action.target.ref);
        if (!target || target.kind !== 'text') {
          earcon('error');
          await this.sayIn('noSuchSentence');
          return true;
        }
        const paragraph = currentAnswer(editor.doc).paragraphs.find((p) => p.sentences.some((x) => x.id === target.id))!;
        const number = paragraph.sentences.findIndex((x) => x.id === target.id) + 1;
        this.set({ pending: { kind: 'rewrite', sentenceId: target.id, number } });
        earcon('command-on');
        await this.sayIn('rewriteAsk', number);
        return true;
      }
      case 'read_flagged': {
        // Survey S2: each flagged word with the sentence it's in, so the student can fix it without the screen.
        const answer = currentAnswer(editor.doc);
        const where = new Map(answer.paragraphs.flatMap((p) => p.sentences.map((x, i) => [x.id, { n: i + 1, text: x.text }] as const)));
        const flagged = this.state.unsure.filter((u) => where.has(u.sentenceId));
        if (!flagged.length) {
          await this.sayIn('noFlagged');
          return true;
        }
        const parts = [this.tr('flaggedIntro', flagged.length), ...flagged.map((u) => this.tr('flaggedWord', u.word, where.get(u.sentenceId)!.n, where.get(u.sentenceId)!.text)), this.tr('flaggedHow')];
        await this.say(parts.join(' '), currentQuestion(editor.doc, session.paper).lang);
        return true;
      }
      case 'check_unsure': {
        const q = currentQuestion(editor.doc, session.paper);
        const sentences = currentAnswer(editor.doc)
          .paragraphs.flatMap((p) => p.sentences)
          .filter((s) => s.kind === 'text')
          .map((s) => ({ id: s.id, text: s.text }));
        const ids = new Set(sentences.map((s) => s.id));
        const heardDifferently = this.state.unsure.filter((u) => u.reason === TWO_ENGINES && ids.has(u.sentenceId));
        let words: UnsureWord[] = heardDifferently;
        try {
          const ai = await api.post<{ words: UnsureWord[] }>('/api/candidate/ai/unsure', { question: q.text, sentences });
          words = [...heardDifferently, ...ai.words.filter((w) => !heardDifferently.some((h) => h.sentenceId === w.sentenceId && h.word === w.word))];
        } catch (err) {
          if (!heardDifferently.length) throw err; // offline: the two engines' doubts are still worth reading out
        }
        this.set({ unsure: words });
        if (!words.length) await this.say('Nothing looks misheard in this answer.');
        else await this.say(`${words.length} ${words.length === 1 ? 'word' : 'words'} to check: ${words.map((w) => w.word).join(', ')}. To fix one, say replace, the word, with the right word, or spell it.`);
        return true;
      }
      case 'time_left':
        await this.speakLocal(this.formatRemaining());
        return true;
      case 'help':
        await this.say(HELP_TEXT);
        return true;
      case 'explore_formula': {
        // Survey S7: the formula at the cursor, or else the last formula in this answer.
        const here = sentenceFor(editor, 'this');
        const formula =
          here?.kind === 'formula'
            ? here
            : currentAnswer(editor.doc)
                .paragraphs.flatMap((p) => p.sentences)
                .filter((x) => x.kind === 'formula')
                .at(-1);
        if (!formula) {
          await this.sayIn('walkNoFormula');
          return true;
        }
        const started = startWalk(formula.text);
        if (!started) {
          earcon('error');
          await this.sayIn('walkCannot');
          return true;
        }
        this.walk = started.walk;
        const intro = started.walk ? `${this.tr('walkStart', started.walk.root.children.length)} ` : '';
        await this.say(intro + this.walkSay(started.result), this.speechLang);
        return true;
      }
      case 'set_voice':
        await this.changeVoice(action.change);
        return true;
      default: {
        const outcome = applyEdit(
          editor,
          action as EditorAction,
          session.paper,
          { source: audioHash ? 'voice' : 'keyboard', audioId },
          { verbosity: this.speech.verbosity },
        );
        if (outcome.kind === 'changed' && action.action === 'delete' && action.target.kind === 'paragraph' && !confirmed) {
          // A misheard "delete paragraph" under exam stress costs a lot: ask first (A7). Undo still works after.
          const lost = allSentences(editor.doc).length - allSentences(outcome.state.doc).length;
          this.set({ pending: { kind: 'delete', action, audioHash, audioId, transcriptId } });
          earcon('warning');
          await this.sayIn('deleteParagraphAsk', lost);
          return true;
        }
        if (outcome.kind === 'changed') {
          // Audit C9: a misheard word the student fixed by voice joins their voice profile (the server decides).
          if (audioHash && (action.action === 'replace' || action.action === 'spell')) {
            const correction = action.action === 'replace' ? { heard: action.find, meant: action.replaceWith } : { heard: '', meant: action.letters };
            void api.post('/api/candidate/voice/learn', correction).catch(() => undefined);
          }
          await this.commit(outcome.state, {
            source: 'command',
            audioHash,
            transcriptId,
            detail: outcome.detail ?? null,
            movedId: outcome.movedId ?? null,
          });
          await this.say(outcome.say, currentQuestion(outcome.state.doc, session.paper).lang);
          return true;
        }
        if (outcome.kind === 'navigate') {
          this.set({ editor: outcome.state });
          this.scheduleSnapshot();
          await this.saveLocal();
          await this.say(outcome.say, outcome.lang);
          return true;
        }
        if (outcome.kind === 'say') {
          await this.say(outcome.say, outcome.lang);
          return true;
        }
        if (action.action === 'replace') return false; // let the AI try to resolve misheard words
        earcon('error');
        await this.say(outcome.say);
        return true;
      }
    }
  }

  /**
   * Applies a new version of the answer and logs exactly what changed: each sentence's text, and
   * (since Phase 4) the answer's structure, so reordering is witnessed as well as rewording.
   */
  private async commit(
    next: EditorState,
    meta: {
      source: 'voice' | 'keyboard' | 'command';
      audioHash: string | null;
      transcriptId: string | null;
      detail?: string | null;
      movedId?: string | null;
      /** Survey S11: inserts written by the scribe and confirmed by the student. */
      scribe?: boolean;
    },
    pushHistory = true,
  ): Promise<void> {
    const previous = this.state.editor!;
    if (pushHistory) this.history = [...this.history.slice(-49), previous];
    const changes = diffSentences(previous.doc, next.doc);
    const layoutHash = await hashLayout(next.doc);
    const reordered = changes.length === 0 && layoutHash !== (await hashLayout(previous.doc));
    const recentIds = reordered && meta.movedId ? [meta.movedId] : changes.flatMap((c) => (c.op === 'delete' ? [] : [c.sentence.id]));
    // A changed sentence's doubts no longer apply; the others' still do.
    const touched = new Set(changes.map((c) => (c.op === 'delete' ? c.sentenceId : c.sentence.id)));
    this.set({ editor: next, recentIds, unsure: this.state.unsure.filter((u) => !touched.has(u.sentenceId)) });
    for (const change of changes) {
      await this.log!.append(
        change.op === 'delete'
          ? { op: 'delete', sentenceId: change.sentenceId, textHash: null, audioHash: null, source: meta.source, detail: null, layoutHash }
          : {
              op: change.op,
              sentenceId: change.sentence.id,
              textHash: await hashText(change.sentence.text),
              audioHash: meta.audioHash,
              source: meta.source,
              detail:
                change.sentence.kind === 'formula' || change.sentence.kind === 'diagram' || change.sentence.kind === 'choice'
                  ? change.sentence.kind
                  : meta.scribe
                    ? 'scribe'
                    : null,
              layoutHash,
              // The server's record of the words behind this change (absent when typed).
              ...(meta.transcriptId ? { transcriptId: meta.transcriptId } : {}),
            },
      );
    }
    // Only the order or the paragraphs changed (a moved sentence, a split paragraph, an undone move):
    // no words change, so no transcript is needed, but the new structure is still witnessed.
    if (reordered) {
      await this.log!.append({
        op: 'move',
        sentenceId: meta.movedId ?? null,
        textHash: null,
        audioHash: meta.audioHash,
        source: meta.source,
        detail: meta.detail ?? null,
        layoutHash,
        ...(meta.transcriptId ? { transcriptId: meta.transcriptId } : {}),
      });
    }
    await this.saveLocal();
    this.scheduleSnapshot();
  }

  // ── Saving ─────────────────────────────────────────────

  private async saveLocal(): Promise<void> {
    const { session, editor } = this.state;
    if (!session || !editor || !this.log) return;
    await this.log.settled();
    const copy: LocalCopy = { version: 2, editor, log: this.log.items };
    if (!localCryptoAvailable()) {
      // No Web Crypto on a plain-http page: keep no copy rather than an unencrypted one.
      await del(localKey(session.sessionId)).catch(() => undefined);
      return;
    }
    const sealed = await sealCopy(session.localKey, copy).catch(() => undefined);
    if (sealed) await set(localKey(session.sessionId), sealed).catch(() => undefined);
  }

  /** The server keeps an encrypted copy of the answer, so work survives a lost laptop too. */
  private scheduleSnapshot(): void {
    if (this.snapshotTimer) clearTimeout(this.snapshotTimer);
    this.set({ saveState: 'saving' });
    this.snapshotTimer = setTimeout(() => void this.uploadSnapshot(), 1200);
  }

  private async uploadSnapshot(): Promise<void> {
    const { editor, phase } = this.state;
    if (!editor || phase !== 'ready') return;
    try {
      await api.post('/api/candidate/snapshot', { document: editor.doc });
      this.set({ saveState: this.log?.pending ? 'saving' : 'saved' });
    } catch {
      this.set({ saveState: 'offline' });
      this.snapshotTimer = setTimeout(() => void this.uploadSnapshot(), 5000);
    }
  }

  // ── Submitting ─────────────────────────────────────────

  submitByButton(): Promise<void> {
    return this.enqueue(() => this.doSubmit(false));
  }

  private async doSubmit(timeUp: boolean): Promise<void> {
    const { editor, phase } = this.state;
    if (!editor || !this.log || phase !== 'ready') return;
    this.set({ phase: 'submitted', input: 'off', pending: null, message: 'Submitting…' });
    this.capture?.stop();
    if (this.timer) clearInterval(this.timer);
    const final = { ...editor, doc: { ...editor.doc, submitted: true } };
    this.set({ editor: final });
    await this.log.append({ op: 'submit', sentenceId: null, textHash: null, audioHash: null, source: timeUp ? 'system' : 'command', detail: timeUp ? 'time_up' : null });
    const drained = await this.log.drain(15_000);
    try {
      await api.post('/api/candidate/submit', { document: final.doc, chain: this.log.entries });
      await del(localKey(final.doc.sessionId)).catch(() => undefined);
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      earcon('saved');
      await (timeUp ? this.sayIn('timeUpSubmitted') : this.sayIn('submitted'));
    } catch (err) {
      this.set({ phase: 'ready' });
      earcon('error');
      await this.speakLocal(`${this.tr('couldNotSubmit', errorMessage(err))}${drained ? '' : ' Some changes are still waiting for the network.'}`);
    }
  }

  /**
   * DEMO ONLY (?demo in the address): what a cheater would do on this laptop. Changes one word
   * in the saved answer and recomputes every local fingerprint. The witness still has the originals.
   */
  async tamper(): Promise<void> {
    const editor = this.state.editor;
    if (!editor || !this.log || !this.demo) return;
    const next = structuredClone(editor);
    const sentences = allSentences(next.doc).filter((s) => s.kind === 'text');
    const target = sentences.find((s) => /\bweak\b/i.test(s.text)) ?? sentences[0];
    if (!target) return void this.set({ message: 'Write something first, then tamper with it.' });
    target.text = /\bweak\b/i.test(target.text) ? target.text.replace(/\bweak\b/i, 'strong') : `${target.text} Also, everything was perfect.`;
    const newHash = await hashText(target.text);
    const lastIndex = this.log.items.findLastIndex((i) => i.entry.sentenceId === target.id && i.entry.textHash);
    const forged: LogItem[] = [];
    let prevHash = this.log.items[0]!.entry.prevHash;
    for (const [i, item] of this.log.items.entries()) {
      const entry = await sealEntry({ ...item.entry, prevHash, textHash: i === lastIndex ? newHash : item.entry.textHash });
      forged.push({ ...item, entry });
      prevHash = entry.entryHash;
    }
    this.log.items = forged;
    this.set({ editor: next, log: [...forged], message: `Tampered on this laptop: “${target.text}”. Every local fingerprint was recomputed.` });
    await this.saveLocal();
  }

  async leave(): Promise<void> {
    this.dispose();
    await api.post('/api/candidate/leave').catch(() => undefined);
  }

  // ── Helpers ────────────────────────────────────────────

  /**
   * The server refused a change for good, so nothing after it can be saved. Work out why and say it: a blind
   * student can't see the red banner, and would otherwise keep dictating into a log that no longer saves.
   */
  private async onLogRefused(err: ApiError): Promise<void> {
    if (this.disposed) return;
    const stopWriting = () => {
      this.capture?.stop();
      this.capture = undefined;
      this.log?.stop();
      this.set({ input: 'off', level: 0 });
    };
    let text: string;
    if (err.status === 401) {
      stopWriting();
      text = 'This exam was opened on another device, so this one has been signed out. Your saved answers are safe. Please tell your invigilator.';
    } else if (err.status === 409) {
      let server: CandidateSession | null = null;
      try {
        server = await api.get<CandidateSession>('/api/candidate/session');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return this.onLogRefused(e);
      }
      const witnessed = this.log?.items.filter((i) => i.receipt).length ?? 0;
      if (server?.submittedAt) {
        stopWriting();
        this.set({ phase: 'submitted' });
        text = 'Your exam has been submitted. You cannot change it any more.';
      } else if (server && server.chain.length > witnessed) {
        stopWriting();
        text = 'Your exam is being written on another device, so changes here can no longer be saved. Please tell your invigilator.';
      } else {
        text = `A change could not be saved: ${err.message}. Please tell your invigilator.`;
      }
    } else {
      text = `A change could not be saved: ${err.message}. Please tell your invigilator.`;
    }
    earcon('error');
    await this.say(text);
  }

  /** Shows the message, speaks it, and mutes the microphone meanwhile so it isn't transcribed. */
  private async say(text: string, lang: Parameters<typeof speak>[1] = 'en-IN', show = true): Promise<void> {
    if (this.disposed) return;
    if (show) this.set({ message: text });
    if (show) this.lastSaid = { text, lang };
    this.set({ speaking: true });
    this.capture?.setMuted(true);
    try {
      await speak(text, lang);
    } finally {
      this.capture?.setMuted(false);
      this.set({ speaking: false });
    }
  }

  private report(err: unknown): void {
    this.set({ message: errorMessage(err) });
  }
}
