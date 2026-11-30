/**
 * Compile-time guard (TASKS 1.4): every response the FastAPI server sends must fit the
 * contract types the web app uses. If the Python schemas drift, `npm run typecheck` fails here.
 *
 * Regenerate the server types with:  npm run gen:api
 */
import type * as C from '@lekhak/contracts';
import type { components } from './api-types';

type S = components['schemas'];

/** `true` when the server's type can be used wherever the web app expects the contract type. */
type Fits<Server, Client> = [Server] extends [Client] ? true : { error: 'server response does not fit the contract'; server: Server; client: Client };

export const apiCompat: {
  teacher: Fits<S['Teacher'], C.Teacher>;
  student: Fits<S['Student'], C.Student>;
  paper: Fits<S['Paper'], C.Paper>;
  paperImport: Fits<S['PaperImport'], C.PaperImport>;
  rulesProfile: Fits<S['RulesProfile'], C.RulesProfile>;
  exam: Fits<S['Exam'], C.Exam>;
  examDetail: Fits<S['ExamDetail'], C.Exam & { paper: C.QuestionPaper }>;
  candidateSession: Fits<S['CandidateSession'], C.CandidateSession>;
  sessionReview: Fits<S['SessionReview'], C.SessionReview>;
  witnessReceipt: Fits<S['WitnessReceipt'], C.WitnessReceipt>;
  verifyResult: Fits<S['VerifyResult'], C.VerifyResult>;
  sttResult: Fits<S['SttResult'], C.SttResult>;
  attestedSttResult: Fits<S['AttestedSttResult'], C.AttestedSttResult>;
  formulaResult: Fits<S['FormulaResult'], C.FormulaResult>;
  unsureWord: Fits<S['UnsureWord'], C.UnsureWord>;
  commandAction: Fits<NonNullable<S['CommandOutcome']['action']>, C.EditAction>;
  answerDocument: Fits<S['AnswerDocument-Output'], C.AnswerDocument>;
  voiceSetup: Fits<S['VoiceSetup'], C.VoiceSetup>;
  voiceEnrolment: Fits<S['VoiceEnrolment'], C.VoiceEnrolment>;
  speechSettings: Fits<S['SpeechSettings-Output'], C.SpeechSettings>;
  candidateStatus: Fits<S['CandidateStatus'], C.CandidateStatus>;
  secondOpinion: Fits<S['SecondOpinion'], C.SecondOpinion>;
  sealedSubmission: Fits<S['SealedSubmission'], C.SealedSubmission>;
  submitResponse: Fits<S['SubmitResponse'], C.SubmitResponse>;
  publicKey: Fits<S['PublicKey'], C.PublicKey>;
  sealCheck: Fits<S['SealCheck'], C.SealCheck>;
  pulse: Fits<S['Pulse'], C.Pulse>;
  announcement: Fits<S['Announcement'], C.Announcement>;
  rosterImport: Fits<S['RosterImport'], C.RosterImport>;
  markSuggestion: Fits<S['MarkSuggestion'], C.MarkSuggestion>;
  questionMark: Fits<S['QuestionMark'], C.QuestionMark>;
  timerEvent: Fits<S['TimerEvent'], C.TimerEvent>;
  deletionRecord: Fits<S['DeletionRecord'], C.DeletionRecord>;
  clockStart: Fits<S['ClockStart'], C.ClockStart>;
  phraseCheck: Fits<S['PhraseCheck'], C.PhraseCheck>;
  boxImportSummary: Fits<S['BoxImportSummary'], C.BoxImportSummary>;
  feedback: Fits<S['Feedback'], C.Feedback>;
  lesson: Fits<S['Lesson'], C.Lesson>;
  publicLesson: Fits<S['PublicLesson'], C.PublicLesson>;
  lessonAnswer: Fits<S['LessonAnswer'], C.LessonAnswer>;
  lessonQuestion: Fits<S['LessonQuestion'], C.LessonQuestion>;
  lessonQuiz: Fits<S['LessonQuiz'], C.LessonQuiz>;
  quizVerdict: Fits<S['QuizVerdict'], C.QuizVerdict>;
  lessonQuizStat: Fits<S['LessonQuizStat'], C.LessonQuizStat>;
} = {
  teacher: true,
  student: true,
  paper: true,
  paperImport: true,
  rulesProfile: true,
  exam: true,
  examDetail: true,
  candidateSession: true,
  sessionReview: true,
  witnessReceipt: true,
  verifyResult: true,
  sttResult: true,
  attestedSttResult: true,
  formulaResult: true,
  unsureWord: true,
  commandAction: true,
  answerDocument: true,
  voiceSetup: true,
  voiceEnrolment: true,
  speechSettings: true,
  candidateStatus: true,
  secondOpinion: true,
  sealedSubmission: true,
  submitResponse: true,
  publicKey: true,
  sealCheck: true,
  pulse: true,
  announcement: true,
  rosterImport: true,
  markSuggestion: true,
  questionMark: true,
  timerEvent: true,
  deletionRecord: true,
  clockStart: true,
  phraseCheck: true,
  boxImportSummary: true,
  feedback: true,
  lesson: true,
  publicLesson: true,
  lessonAnswer: true,
  lessonQuestion: true,
  lessonQuiz: true,
  quizVerdict: true,
  lessonQuizStat: true,
};
