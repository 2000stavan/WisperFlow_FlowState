import { z } from 'zod';
import { SealedSubmission } from './signing';
import { AnswerDocument, Language, Question, QuestionPaper } from './document';
import { LogEntry, VerifyResult, WitnessRecord } from './log';

// ── Teachers ─────────────────────────────────────────────────

export const Teacher = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  school: z.string().nullable(),
});
export type Teacher = z.infer<typeof Teacher>;

export const SignupRequest = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
  school: z.string().trim().max(200).optional(),
});
export type SignupRequest = z.infer<typeof SignupRequest>;

export const LoginRequest = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

/** Setting a new password with a one-time reset link an administrator made (TASKS 8.4). */
export const ResetPasswordRequest = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

// ── Students ─────────────────────────────────────────────────

/** A parent's or guardian's consent for a student under 18 (audit C7; DPDP Act 2023, s. 9). */
export const GuardianConsent = z.object({
  name: z.string().trim().min(1).max(120),
  relationship: z.enum(['parent', 'guardian', 'school_authority']),
  method: z.enum(['signed_form', 'in_person', 'email', 'phone']),
  /** The day consent was given, YYYY-MM-DD. */
  givenOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Keeping answer recordings for the teacher, and making a voiceprint. */
  covers: z.array(z.enum(['answer_audio', 'voiceprint'])).min(1).max(2),
  /** A form number or where the signed copy is kept. */
  reference: z.string().trim().max(120).default(''),
  /** When the teacher recorded it (set by the server). */
  recordedAt: z.string().nullish(),
});
export type GuardianConsent = z.infer<typeof GuardianConsent>;

export const StudentInput = z.object({
  name: z.string().trim().min(1).max(120),
  rollNumber: z.string().trim().min(1).max(40),
  language: Language,
  /** Free text from the teacher, e.g. "blind, uses NVDA". */
  needs: z.string().trim().max(300).default(''),
  /** The student's voice profile: names and words recognition should favour for them. */
  keyterms: z.array(z.string().trim().min(1).max(64)).max(50).default([]),
  /** Joining PIN (audit B1): 4 to 8 digits sets it, '' removes it, absent keeps it. */
  pin: z.string().trim().regex(/^(\d{4,8})?$/, 'Use 4 to 8 digits').nullish(),
  /** Under 18 (audit C7). Absent keeps the saved value. */
  minor: z.boolean().nullish(),
  /** A new consent record; absent keeps the saved one; removeGuardian clears it. */
  guardian: GuardianConsent.nullish(),
  removeGuardian: z.boolean().default(false),
});
export type StudentInput = z.infer<typeof StudentInput>;

export const Student = StudentInput.omit({ pin: true, minor: true, guardian: true, removeGuardian: true }).extend({
  minor: z.boolean().default(false),
  guardian: GuardianConsent.nullable().default(null),
  id: z.string(),
  createdAt: z.string(),
  /** The student needs a PIN to join; the PIN itself is never sent back. */
  hasPin: z.boolean().default(false),
});
export type Student = z.infer<typeof Student>;

// ── Papers ───────────────────────────────────────────────────

export const QuestionInput = Question.omit({ id: true, number: true }).extend({
  terms: z.array(z.string().trim().min(1).max(64)).max(50).default([]),
});
export type QuestionInput = z.infer<typeof QuestionInput>;

export const PaperInput = z.object({
  title: z.string().trim().min(1).max(200),
  subject: z.string().trim().max(120).default(''),
  questions: z.array(QuestionInput).min(1).max(100),
  /** Ask the AI to fill in subject terms for questions that have none. */
  generateTerms: z.boolean().default(true),
});
export type PaperInput = z.infer<typeof PaperInput>;

export const Paper = QuestionPaper.extend({ createdAt: z.string(), updatedAt: z.string() });
export type Paper = z.infer<typeof Paper>;

export const PaperImport = z.object({
  id: z.string(),
  status: z.enum(['reading', 'structuring', 'done', 'failed']),
  fileName: z.string(),
  error: z.string().nullable(),
  /** The structured draft, ready for the teacher to review before saving. */
  draft: PaperInput.omit({ generateTerms: true }).nullable(),
  createdAt: z.string(),
});
export type PaperImport = z.infer<typeof PaperImport>;

// ── Exams ────────────────────────────────────────────────────

export const ExamRules = z.object({
  durationMinutes: z.number().int().min(1).max(600),
  /** Compensatory time for candidates with disabilities. */
  extraTimeMinutes: z.number().int().min(0).max(300),
  /** Language papers: punctuation must be spoken, no auto-formatting. */
  strictMode: z.boolean(),
  allowKeyboard: z.boolean(),
  allowFormulas: z.boolean(),
  /** Full screen required; leaving it or switching away is logged in the chain. */
  lockScreen: z.boolean(),
  /** Practice runs: a guided tutorial first, results not treated as an exam. */
  practice: z.boolean(),
  /** Survey S11: a human scribe types; each sentence joins the answer only when the student says yes. */
  scribeAssist: z.boolean().optional(),
});
export type ExamRules = z.infer<typeof ExamRules>;

export const RulesProfile = z.object({ id: z.string(), name: z.string(), rules: ExamRules, createdAt: z.string() });
export type RulesProfile = z.infer<typeof RulesProfile>;
export const RulesProfileInput = z.object({ name: z.string().trim().min(1).max(120), rules: ExamRules });

export const ExamStatus = z.enum(['draft', 'open', 'closed']);
export type ExamStatus = z.infer<typeof ExamStatus>;

export const ExamInput = z.object({
  title: z.string().trim().min(1).max(200),
  paperId: z.string(),
  rules: ExamRules,
});
export type ExamInput = z.infer<typeof ExamInput>;

export const Exam = z.object({
  id: z.string(),
  title: z.string(),
  paperId: z.string(),
  paperTitle: z.string(),
  joinCode: z.string(),
  status: ExamStatus,
  rules: ExamRules,
  createdAt: z.string(),
  candidates: z.number().int().nonnegative(),
  submitted: z.number().int().nonnegative(),
  /** Days after closing before the candidates' audio is deleted (TASKS 8.1); null keeps it. */
  audioRetentionDays: z.number().int().min(0).max(3650).nullable(),
  /** When the exam was closed; the retention period counts from here. */
  closedAt: z.string().nullable(),
});
export type Exam = z.infer<typeof Exam>;

export const RetentionRequest = z.object({ audioRetentionDays: z.number().int().min(0).max(3650).nullable() });
export type RetentionRequest = z.infer<typeof RetentionRequest>;

/** One deletion of student data, as the teacher sees it (TASKS 8.1, 8.6). Never answer content. */
export const DeletionRecord = z.object({
  id: z.number().int(),
  examId: z.string().nullable(),
  examTitle: z.string().nullable(),
  student: z.string().nullable(),
  what: z.enum(['audio', 'student', 'exam']),
  reason: z.enum(['retention', 'request']),
  items: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  at: z.string(),
});
export type DeletionRecord = z.infer<typeof DeletionRecord>;

// ── Candidates (students taking an exam) ─────────────────────

export const JoinRequest = z.object({
  joinCode: z.string().trim().toUpperCase().min(4).max(12),
  rollNumber: z.string().trim().min(1).max(40),
  /** Only for students whose teacher set a joining PIN (audit B1). */
  pin: z.string().trim().max(8).nullish(),
});
export type JoinRequest = z.infer<typeof JoinRequest>;

export const VoiceConsent = z.enum(['accepted', 'declined']);
export type VoiceConsent = z.infer<typeof VoiceConsent>;

/** What the exam page needs for the consent screen and the voiceprint recording. */
/** One subject word said by the student before the exam (audit C6). */
/** After submitting (survey S10): how it went, 1 to 5, and anything that went wrong. */
export const FeedbackRequest = z.object({
  rating: z.number().int().min(1).max(5).nullish(),
  comment: z.string().trim().max(2000).default(''),
});
export type FeedbackRequest = z.infer<typeof FeedbackRequest>;
export const Feedback = z.object({ rating: z.number().int().nullable(), comment: z.string(), at: z.string() });
export type Feedback = z.infer<typeof Feedback>;

/** Audit B4: the sentence so far, while the student speaks. Shown only; never stored or written. */
export const SttPreview = z.object({ text: z.string() });
export type SttPreview = z.infer<typeof SttPreview>;

/** Audit C9: a word the student corrected; the right word joins their voice profile if it was a mishearing. */
export const CorrectionRequest = z.object({ heard: z.string().max(64).default(''), meant: z.string().min(1).max(64) });
export const CorrectionLearned = z.object({ added: z.boolean() });
export type CorrectionLearned = z.infer<typeof CorrectionLearned>;

export const PhraseCheck = z.object({
  term: z.string(),
  /** What speech recognition heard, without any hints. */
  heard: z.string(),
  matched: z.boolean(),
  /** Misheard, so the word joined the student's voice profile. */
  added: z.boolean(),
});
export type PhraseCheck = z.infer<typeof PhraseCheck>;

export const VoiceSetup = z.object({
  /** False while the voiceprint model is off or still loading: the exam then skips voice set-up. */
  available: z.boolean(),
  consent: VoiceConsent.nullable(),
  enrolled: z.boolean(),
  consentVersion: z.string(),
  /** Under 18 without a guardian's consent to a voiceprint: voice set-up is skipped (audit C7). */
  guardianNeeded: z.boolean().default(false),
});
export type VoiceSetup = z.infer<typeof VoiceSetup>;

export const VoiceEnrolment = z.object({ speechSeconds: z.number(), enrolled: z.boolean() });
export type VoiceEnrolment = z.infer<typeof VoiceEnrolment>;

export const VoiceProfile = z.object({
  consent: VoiceConsent.nullable(),
  consentAt: z.string().nullable(),
  enrolledAt: z.string().nullable(),
  enrolSeconds: z.number().nullable(),
  enrolSpoofScore: z.number().nullable(),
  /** Clips flagged "check voice" or "possible recording". */
  warnings: z.number().int().nonnegative(),
  matchThreshold: z.number(),
  spoofThreshold: z.number(),
  secondVoiceThreshold: z.number().default(0.5),
});
export type VoiceProfile = z.infer<typeof VoiceProfile>;

/**
 * Sarvam bulbul:v3 voices (checked against the live API on 28 Nov 2026). "change voice" steps
 * through VOICE_CHOICES; the server accepts any of TTS_SPEAKERS.
 */
export const TTS_SPEAKERS = [
  'shubh', 'aditya', 'ritu', 'priya', 'neha', 'rahul', 'pooja', 'rohan', 'simran', 'kavya', 'amit', 'dev', 'ishita',
  'shreya', 'ratan', 'varun', 'manan', 'sumit', 'roopa', 'kabir', 'aayan', 'ashutosh', 'advait', 'anand', 'tanya',
  'tarun', 'sunny', 'mani', 'gokul', 'vijay', 'shruti', 'suhani', 'mohit', 'kavitha', 'rehan', 'soham', 'rupali',
] as const;
export const TtsSpeaker = z.enum(TTS_SPEAKERS);
export const VOICE_CHOICES = ['shubh', 'priya', 'aditya', 'ritu', 'rahul', 'neha'] as const;
/** Sarvam's allowed pace range for bulbul:v3. */
export const PACE_MIN = 0.5;
export const PACE_MAX = 2;

/** How the exam speaks to this student (TASKS 4.5), saved on the student so it follows them to every exam. */
export const SpeechSettings = z.object({
  pace: z.number().min(PACE_MIN).max(PACE_MAX),
  /** Null: the server's default voice. */
  speaker: TtsSpeaker.nullable(),
  verbosity: z.enum(['brief', 'normal', 'detailed']),
});
export type SpeechSettings = z.infer<typeof SpeechSettings>;
export const DEFAULT_SPEECH: SpeechSettings = { pace: 1, speaker: null, verbosity: 'normal' };

/** The exam time began when the student pressed Start (audit B2). */
export const ClockStart = z.object({ deadline: z.string(), clockStartedAt: z.string().nullable() });
export type ClockStart = z.infer<typeof ClockStart>;

export const CandidateSession = z.object({
  sessionId: z.string(),
  exam: z.object({ id: z.string(), title: z.string(), rules: ExamRules, status: ExamStatus }),
  paper: QuestionPaper,
  student: z.object({ name: z.string(), rollNumber: z.string(), language: Language, keyterms: z.array(z.string()) }),
  startedAt: z.string(),
  /** Server-set deadline including extra time. */
  deadline: z.string(),
  serverTime: z.string(),
  submittedAt: z.string().nullable(),
  paused: z.boolean().default(false),
  /** The server's last saved copy of the answer, for recovery on any device. */
  document: AnswerDocument.nullable(),
  /** The server's copy of the chain, so a recovering client continues it exactly. */
  chain: z.array(WitnessRecord),
  voice: VoiceSetup,
  speech: SpeechSettings,
  /** AES-256 key (base64url) for the copy the browser keeps in IndexedDB (TASKS 8.3). Derived from the
   *  session's data key on the server; the browser holds it only in memory and sessionStorage. */
  localKey: z.string(),
  /** When the exam time started (Start pressed, or the first change); null before. The questions show only after it. */
  clockStartedAt: z.string().nullable().default(null),
});
export type CandidateSession = z.infer<typeof CandidateSession>;

export const CandidateStatus = z.object({
  /** When the exam page last checked in, every 5 s while open (audit B3). */
  lastSeenAt: z.string().nullable().default(null),
  /** Changes and recordings not yet on the server at that check-in. */
  unsynced: z.number().int().nonnegative().default(0),
  sessionId: z.string(),
  studentName: z.string(),
  rollNumber: z.string(),
  state: z.enum(['writing', 'submitted', 'time_over']),
  /** The invigilator paused this candidate's time (TASKS 7.1). */
  paused: z.boolean().default(false),
  /** "server" when the server submitted at the deadline (TASKS 7.5). */
  submittedBy: z.string().nullish(),
  questionsAnswered: z.number().int().nonnegative(),
  words: z.number().int().nonnegative(),
  entries: z.number().int().nonnegative(),
  integrityEvents: z.number().int().nonnegative(),
  lastActivityAt: z.string().nullable(),
  startedAt: z.string(),
  deadline: z.string(),
  verified: z.boolean().nullable(),
  /** Clips flagged "check voice" or "possible recording" so far. */
  voiceWarnings: z.number().int().nonnegative(),
  /** Times the exam was opened; each join signs the previous device out (more than 1: reopened elsewhere). */
  joins: z.number().int().positive().default(1),
});
export type CandidateStatus = z.infer<typeof CandidateStatus>;

export const LiveMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('snapshot'), candidates: z.array(CandidateStatus) }),
  z.object({ type: z.literal('candidate'), candidate: CandidateStatus }),
]);
export type LiveMessage = z.infer<typeof LiveMessage>;

export const SessionReview = z.object({
  sessionId: z.string(),
  exam: z.object({ id: z.string(), title: z.string(), rules: ExamRules }),
  student: Student,
  paper: QuestionPaper,
  startedAt: z.string(),
  deadline: z.string(),
  submittedAt: z.string().nullable(),
  document: AnswerDocument.nullable(),
  verify: VerifyResult.nullable(),
  records: z.array(WitnessRecord),
  /** deletedAt: the recording was deleted under the exam's retention setting (TASKS 8.1). */
  audio: z.array(z.object({ audioHash: z.string(), bytes: z.number(), deletedAt: z.string().nullable() })),
  voiceProfile: VoiceProfile,
  sealed: SealedSubmission.nullish(),
  paused: z.boolean().default(false),
  submittedBy: z.string().nullish(),
  timerLog: z.array(z.lazy(() => TimerEvent)).default([]),
  marks: z.array(z.lazy(() => QuestionMark)).default([]),
  rubric: z.array(z.lazy(() => RubricItem)).default([]),
  /** The student's rating and complaint after submitting (survey S10). */
  feedback: z.lazy(() => Feedback).nullable().default(null),
});
export type SessionReview = z.infer<typeof SessionReview>;

export const SubmitRequest = z.object({ document: AnswerDocument, chain: z.array(LogEntry) });
export type SubmitRequest = z.infer<typeof SubmitRequest>;

export const SubmitResponse = z.object({ submittedAt: z.string().nullable(), sealed: SealedSubmission.nullish() });
export type SubmitResponse = z.infer<typeof SubmitResponse>;

// ── AI helpers ───────────────────────────────────────────────

export const CommandRequest = z.object({
  text: z.string().min(1).max(500),
  /** The current answer's sentences, so the AI can resolve misheard words against them. */
  sentences: z.array(z.object({ id: z.string(), text: z.string() })).max(400),
  questionNumber: z.number().int().positive(),
  questionCount: z.number().int().positive(),
});
export type CommandRequest = z.infer<typeof CommandRequest>;

export const FormulaRequest = z.object({
  spoken: z.string().min(1).max(500),
  /** The spoken command the formula came from; the server checks the maths words were in it. */
  transcriptId: z.string().max(64).nullish(),
});
export const FormulaResult = z.object({ latex: z.string(), readBack: z.string() });
export type FormulaResult = z.infer<typeof FormulaResult>;

export const UnsureRequest = z.object({
  question: z.string(),
  sentences: z.array(z.object({ id: z.string(), text: z.string() })).max(400),
});
export const UnsureWord = z.object({ sentenceId: z.string(), word: z.string(), reason: z.string() });
export type UnsureWord = z.infer<typeof UnsureWord>;

export const CleanupRequest = z.object({ text: z.string().min(1).max(8000), language: Language });
export const SpeechRequest = z.object({
  text: z.string().min(1).max(2500),
  language: Language,
  pace: z.number().min(PACE_MIN).max(PACE_MAX).nullish(),
  speaker: TtsSpeaker.nullish(),
});
export type SpeechRequest = z.infer<typeof SpeechRequest>;

// ── Invigilator and teacher tools (Phase 7) ─────────────────

export const TimerChange = z.object({ action: z.enum(['pause', 'resume', 'extend']), minutes: z.number().int().min(1).max(180).nullish() });
export type TimerChange = z.infer<typeof TimerChange>;

export const TimerEvent = z.object({ at: z.string(), action: z.enum(['pause', 'resume', 'extend']), minutes: z.number().int().nullish() });
export type TimerEvent = z.infer<typeof TimerEvent>;

export const Announcement = z.object({ id: z.number().int(), text: z.string(), createdAt: z.string() });
export type Announcement = z.infer<typeof Announcement>;

/** Polled by the exam page every few seconds. */
export const Pulse = z.object({
  serverTime: z.string(),
  deadline: z.string(),
  paused: z.boolean(),
  submittedAt: z.string().nullable(),
  examStatus: z.string(),
  announcements: z.array(Announcement),
  /** Minutes the invigilator has added in all; a change is announced (a later deadline alone may be the clock starting). */
  extendedMinutes: z.number().int().nonnegative().default(0),
});
export type Pulse = z.infer<typeof Pulse>;

export const RosterRow = z.object({
  line: z.number().int(),
  name: z.string(),
  rollNumber: z.string(),
  language: z.string(),
  needs: z.string(),
  status: z.enum(['new', 'exists', 'error']),
  error: z.string().nullish(),
});
export type RosterRow = z.infer<typeof RosterRow>;

export const RosterImport = z.object({ rows: z.array(RosterRow), created: z.number().int() });
export type RosterImport = z.infer<typeof RosterImport>;

export const RubricItem = z.object({ number: z.number().int().positive(), rubric: z.string() });
export type RubricItem = z.infer<typeof RubricItem>;

export const MarkSuggestion = z.object({ number: z.number().int(), marks: z.number(), outOf: z.number(), reason: z.string() });
export type MarkSuggestion = z.infer<typeof MarkSuggestion>;

export const QuestionMark = z.object({
  number: z.number().int(),
  marks: z.number(),
  reason: z.string().default(''),
  /** What the AI had suggested, if the teacher asked; kept for the record. */
  suggested: z.number().nullish(),
  outOf: z.number(),
});
export type QuestionMark = z.infer<typeof QuestionMark>;

// ── Offline exam box (audit B8) ──────────────────────────────

export const BoxResult = z.object({
  name: z.string(),
  rollNumber: z.string(),
  submittedAt: z.string(),
  submittedBy: z.string().nullable().default(null),
  verified: z.boolean().nullable().default(null),
  payload: z.string(),
  document: AnswerDocument,
});
export type BoxResult = z.infer<typeof BoxResult>;
export const BoxImportSummary = z.object({
  id: z.string(),
  examTitle: z.string(),
  keyId: z.string(),
  importedAt: z.string(),
  exportedAt: z.string(),
  results: z.number().int(),
});
export type BoxImportSummary = z.infer<typeof BoxImportSummary>;
export const BoxImportDetail = BoxImportSummary.extend({ paper: QuestionPaper, rows: z.array(BoxResult) });
export type BoxImportDetail = z.infer<typeof BoxImportDetail>;

// ── Lesson mode ──────────────────────────────────────────────

export const LessonSection = z.object({ heading: z.string(), text: z.string() });
export type LessonSection = z.infer<typeof LessonSection>;

export const LessonInput = z.object({
  title: z.string().trim().min(1).max(200),
  subject: z.string().trim().max(120).default(''),
  language: Language,
  /** Plain text; lines starting with # are section headings, otherwise each paragraph is a section. */
  text: z.string().trim().min(1).max(100_000),
});
export type LessonInput = z.infer<typeof LessonInput>;

export const Lesson = z.object({
  id: z.string(),
  title: z.string(),
  subject: z.string(),
  language: Language,
  text: z.string(),
  /** The code students type at /lesson; null while it isn't shared. */
  shareCode: z.string().nullable(),
  sections: z.array(LessonSection),
  questionCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Lesson = z.infer<typeof Lesson>;

export const PublicLesson = z.object({
  code: z.string(),
  title: z.string(),
  subject: z.string(),
  /** The language the sections are in: the student's choice when translated, else the teacher's. */
  language: Language,
  /** The language the teacher wrote the lesson in. */
  sourceLanguage: Language,
  /** True when the sections are a machine translation of the teacher's lesson. */
  translated: z.boolean(),
  sections: z.array(LessonSection),
});
export type PublicLesson = z.infer<typeof PublicLesson>;

export const LessonAnswer = z.object({ answer: z.string(), covered: z.boolean() });
export type LessonAnswer = z.infer<typeof LessonAnswer>;

/** A question a student asked about a lesson, kept for the teacher without any name. */
export const LessonQuestion = z.object({ question: z.string(), section: z.number().int(), covered: z.boolean(), createdAt: z.string() });
export type LessonQuestion = z.infer<typeof LessonQuestion>;

/** "Quiz me" in lesson mode: short questions, each from one lesson sentence (checked by the server). */
export const QuizQuestion = z.object({ question: z.string(), answer: z.string(), quote: z.string(), section: z.number().int() });
export type QuizQuestion = z.infer<typeof QuizQuestion>;
export const LessonQuiz = z.object({ questions: z.array(QuizQuestion) });
export type LessonQuiz = z.infer<typeof LessonQuiz>;
export const QuizVerdict = z.object({ verdict: z.enum(['right', 'partly', 'wrong']), feedback: z.string() });
export type QuizVerdict = z.infer<typeof QuizVerdict>;
/** How a class did on one section's quiz questions; no names. */
export const LessonQuizStat = z.object({ section: z.number().int(), answered: z.number().int(), right: z.number().int(), partly: z.number().int() });
export type LessonQuizStat = z.infer<typeof LessonQuizStat>;
