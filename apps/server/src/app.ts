import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  AnswerDocument,
  CleanupRequest,
  CommandRequest,
  ExamInput,
  ExamStatus,
  FormulaRequest,
  JoinRequest,
  Language,
  LogEntry,
  LoginRequest,
  PaperInput,
  RulesProfileInput,
  SignupRequest,
  SpeechRequest,
  StudentInput,
  SubmitRequest,
  UnsureRequest,
  allSentences,
  sha256Hex,
  toBraille,
  toBrf,
  type AnswerDocument as AnswerDocumentT,
  type CandidateSession,
  type CandidateStatus,
  type Question,
  type SessionReview,
  type Student,
  type Teacher,
  type VerifyResult,
} from '@lekhak/contracts';
import { createAi, type Ai } from './ai';
import type { Config } from './config';
import { decrypt, decryptJson, encrypt, encryptJson, hashPassword, sha256, verifyPassword } from './crypto';
import { LiveHub, RateLimiter } from './live';
import { SarvamError, type Sarvam } from './sarvam';
import type { ExamRow, SessionRow, Store } from './store';
import { Witness } from './witness';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const TEACHER_COOKIE = 'lekhak_teacher';
const CANDIDATE_COOKIE = 'lekhak_candidate';
const TEACHER_TTL_HOURS = 24 * 14;
const CANDIDATE_TTL_HOURS = 24;
const UPLOAD_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

export interface Deps {
  config: Config;
  store: Store;
  sarvam: Sarvam;
  ai?: Ai;
  logger?: boolean;
}

export function documentStats(doc: AnswerDocumentT): { questionsAnswered: number; words: number } {
  return {
    questionsAnswered: doc.answers.filter((a) => a.paragraphs.some((p) => p.sentences.length > 0)).length,
    words: allSentences(doc)
      .filter((s) => s.kind !== 'formula')
      .reduce((n, s) => n + s.text.split(/\s+/).filter(Boolean).length, 0),
  };
}

export function buildServer(deps: Deps): FastifyInstance {
  const { config, store, sarvam } = deps;
  const ai = deps.ai ?? createAi(sarvam);
  const witness = new Witness(store);
  const live = new LiveHub();
  const aiLimiter = new RateLimiter(60, 60_000);
  const publicLimiter = new RateLimiter(30, 60_000);
  const audioDir = join(config.dataDir, 'audio');
  const ttsDir = join(config.dataDir, 'tts-cache');
  mkdirSync(audioDir, { recursive: true });
  mkdirSync(ttsDir, { recursive: true });

  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 25 * 1024 * 1024, trustProxy: true });
  void app.register(cookie);

  app.addContentTypeParser(['audio/wav', 'audio/x-wav', 'application/octet-stream', ...UPLOAD_TYPES], { parseAs: 'buffer' }, (_req, body, done) =>
    done(null, body),
  );

  app.setErrorHandler((error: Error & { statusCode?: number }, _req, reply) => {
    if (error instanceof z.ZodError) {
      const first = error.issues[0];
      return reply.status(400).send({ error: first ? `${first.path.join('.') || 'request'}: ${first.message}` : 'invalid request', issues: error.issues });
    }
    if (error instanceof HttpError) return reply.status(error.status).send({ error: error.message });
    if (error instanceof SarvamError) return reply.status(error.status).send({ error: error.message, code: error.code });
    if (error.statusCode && error.statusCode < 500) return reply.status(error.statusCode).send({ error: error.message });
    app.log.error(error);
    return reply.status(500).send({ error: 'Something went wrong on the server.' });
  });

  const cookieOptions = (hours: number) => ({
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.secureCookies,
    path: '/',
    maxAge: hours * 3600,
  });

  // ── Auth helpers ─────────────────────────────────────────

  function teacherOf(req: FastifyRequest): Teacher {
    const token = req.cookies[TEACHER_COOKIE];
    const id = token ? store.resolveToken('teacher', token) : null;
    const teacher = id ? store.teacherById(id) : undefined;
    if (!teacher) throw new HttpError(401, 'Please sign in.');
    return teacher;
  }

  function candidateOf(req: FastifyRequest): { session: SessionRow; exam: ExamRow; student: Student } {
    const token = req.cookies[CANDIDATE_COOKIE];
    const sessionId = token ? store.resolveToken('candidate', token) : null;
    const session = sessionId ? store.session(sessionId) : undefined;
    const exam = session ? store.examRow(session.examId) : undefined;
    const student = session && exam ? store.student(exam.teacherId, session.studentId) : undefined;
    if (!session || !exam || !student) throw new HttpError(401, 'Join the exam with your code first.');
    return { session, exam, student };
  }

  function anyUser(req: FastifyRequest): boolean {
    try {
      teacherOf(req);
      return true;
    } catch {
      try {
        candidateOf(req);
        return true;
      } catch {
        return false;
      }
    }
  }

  function limit(limiter: RateLimiter, key: string): void {
    if (!limiter.allow(key)) throw new HttpError(429, 'Too many requests. Wait a minute and try again.');
  }

  const params = <T extends z.ZodRawShape>(shape: T, req: FastifyRequest) => z.object(shape).parse(req.params);
  const uuid = z.string().uuid();

  function ownedExam(teacher: Teacher, examId: string): ExamRow {
    const exam = store.examRow(examId);
    if (!exam || exam.teacherId !== teacher.id) throw new HttpError(404, 'Exam not found.');
    return exam;
  }

  function sessionDocument(session: SessionRow): AnswerDocumentT | null {
    return session.snapshotEnc ? AnswerDocument.parse(decryptJson(config.secretKey, session.snapshotEnc)) : null;
  }

  function candidateStatus(session: SessionRow, student: Student): CandidateStatus {
    const verify = session.verify ? (JSON.parse(session.verify) as VerifyResult) : null;
    return {
      sessionId: session.id,
      studentName: student.name,
      rollNumber: student.rollNumber,
      state: session.submittedAt ? 'submitted' : Date.now() > Date.parse(session.deadline) ? 'time_over' : 'writing',
      questionsAnswered: session.questionsAnswered,
      words: session.words,
      entries: store.entryCount(session.id),
      integrityEvents: store.eventCount(session.id),
      lastActivityAt: session.lastActivityAt,
      startedAt: session.startedAt,
      deadline: session.deadline,
      verified: verify ? verify.ok : null,
    };
  }

  function publishStatus(sessionId: string): void {
    const session = store.session(sessionId);
    const exam = session && store.examRow(session.examId);
    const student = session && exam && store.student(exam.teacherId, session.studentId);
    if (session && exam && student) live.publish(exam.id, { type: 'candidate', candidate: candidateStatus(session, student) });
  }

  function candidateSession(session: SessionRow, exam: ExamRow, student: Student): CandidateSession {
    return {
      sessionId: session.id,
      exam: { id: exam.id, title: exam.title, rules: exam.rules, status: exam.status },
      paper: exam.paper,
      student: { name: student.name, rollNumber: student.rollNumber, language: student.language, keyterms: student.keyterms },
      startedAt: session.startedAt,
      deadline: session.deadline,
      serverTime: new Date().toISOString(),
      submittedAt: session.submittedAt,
      document: sessionDocument(session),
      chain: store.records(session.id),
    };
  }

  async function withTerms(questions: PaperInput['questions'], subject: string, generate: boolean): Promise<Question[]> {
    return Promise.all(
      questions.map(async (q, i) => {
        let terms = q.terms;
        if (generate && terms.length === 0 && sarvam.configured) {
          terms = await ai.termsFor(q.text, subject, q.lang).catch(() => []);
        }
        return { ...q, id: `q${i + 1}`, number: i + 1, terms };
      }),
    );
  }

  // ── Health and auth ──────────────────────────────────────

  app.get('/api/health', async () => ({ ok: true, sarvam: sarvam.configured }));

  app.post('/api/auth/signup', async (req, reply) => {
    limit(publicLimiter, `signup:${req.ip}`);
    const input = SignupRequest.parse(req.body);
    if (store.teacherByEmail(input.email)) throw new HttpError(409, 'An account with this email already exists. Sign in instead.');
    const teacher = store.createTeacher({ ...input, passwordHash: await hashPassword(input.password) });
    reply.setCookie(TEACHER_COOKIE, store.createToken('teacher', teacher.id, TEACHER_TTL_HOURS), cookieOptions(TEACHER_TTL_HOURS));
    return reply.status(201).send(teacher);
  });

  app.post('/api/auth/login', async (req, reply) => {
    limit(publicLimiter, `login:${req.ip}`);
    const input = LoginRequest.parse(req.body);
    const row = store.teacherByEmail(input.email);
    if (!row || !(await verifyPassword(input.password, row.passwordHash))) throw new HttpError(401, 'Email or password is incorrect.');
    reply.setCookie(TEACHER_COOKIE, store.createToken('teacher', row.id, TEACHER_TTL_HOURS), cookieOptions(TEACHER_TTL_HOURS));
    const { passwordHash: _p, ...teacher } = row;
    return teacher;
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[TEACHER_COOKIE];
    if (token) store.deleteToken(token);
    reply.clearCookie(TEACHER_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => teacherOf(req));

  // ── Teacher: students ────────────────────────────────────

  app.get('/api/teacher/students', async (req) => store.listStudents(teacherOf(req).id));

  app.post('/api/teacher/students', async (req, reply) => {
    const teacher = teacherOf(req);
    const input = StudentInput.parse(req.body);
    if (store.studentByRoll(teacher.id, input.rollNumber)) throw new HttpError(409, `Roll number ${input.rollNumber} already exists.`);
    return reply.status(201).send(store.createStudent(teacher.id, input));
  });

  app.put('/api/teacher/students/:id', async (req) => {
    const teacher = teacherOf(req);
    const { id } = params({ id: uuid }, req);
    const input = StudentInput.parse(req.body);
    const clash = store.studentByRoll(teacher.id, input.rollNumber);
    if (clash && clash.id !== id) throw new HttpError(409, `Roll number ${input.rollNumber} already exists.`);
    const student = store.updateStudent(teacher.id, id, input);
    if (!student) throw new HttpError(404, 'Student not found.');
    return student;
  });

  app.delete('/api/teacher/students/:id', async (req) => {
    const { id } = params({ id: uuid }, req);
    if (!store.deleteStudent(teacherOf(req).id, id)) throw new HttpError(404, 'Student not found.');
    return { ok: true };
  });

  // ── Teacher: papers ──────────────────────────────────────

  app.get('/api/teacher/papers', async (req) => store.listPapers(teacherOf(req).id));

  app.get('/api/teacher/papers/:id', async (req) => {
    const { id } = params({ id: uuid }, req);
    const paper = store.paper(teacherOf(req).id, id);
    if (!paper) throw new HttpError(404, 'Paper not found.');
    return paper;
  });

  app.post('/api/teacher/papers', async (req, reply) => {
    const teacher = teacherOf(req);
    const input = PaperInput.parse(req.body);
    const questions = await withTerms(input.questions, input.subject, input.generateTerms);
    return reply.status(201).send(store.savePaper(teacher.id, { title: input.title, subject: input.subject, questions }));
  });

  app.put('/api/teacher/papers/:id', async (req) => {
    const teacher = teacherOf(req);
    const { id } = params({ id: uuid }, req);
    if (!store.paper(teacher.id, id)) throw new HttpError(404, 'Paper not found.');
    const input = PaperInput.parse(req.body);
    const questions = await withTerms(input.questions, input.subject, input.generateTerms);
    return store.savePaper(teacher.id, { id, title: input.title, subject: input.subject, questions });
  });

  app.post('/api/teacher/papers/:id/terms', async (req) => {
    const teacher = teacherOf(req);
    const { id } = params({ id: uuid }, req);
    const paper = store.paper(teacher.id, id);
    if (!paper) throw new HttpError(404, 'Paper not found.');
    limit(aiLimiter, `teacher:${teacher.id}`);
    const questions = await Promise.all(paper.questions.map(async (q) => ({ ...q, terms: await ai.termsFor(q.text, paper.subject, q.lang) })));
    return store.savePaper(teacher.id, { id, title: paper.title, subject: paper.subject, questions });
  });

  app.delete('/api/teacher/papers/:id', async (req) => {
    const { id } = params({ id: uuid }, req);
    if (!store.deletePaper(teacherOf(req).id, id)) throw new HttpError(404, 'Paper not found.');
    return { ok: true };
  });

  /** Scanned paper → Sarvam Vision (text) → AI (questions). Runs in the background; poll the import. */
  app.post('/api/teacher/papers/import', async (req, reply) => {
    const teacher = teacherOf(req);
    limit(aiLimiter, `teacher:${teacher.id}`);
    const contentType = String(req.headers['content-type'] ?? '').split(';')[0]!.trim();
    if (!UPLOAD_TYPES.includes(contentType) || !(req.body instanceof Buffer) || req.body.length === 0) {
      throw new HttpError(400, 'Upload a PDF, PNG, JPEG or WebP file.');
    }
    const { name, language } = z
      .object({ name: z.string().min(1).max(200).default('paper'), language: Language.optional() })
      .parse(req.query);
    const id = store.createImport(teacher.id, name);
    const file = req.body;
    void (async () => {
      try {
        const text = await sarvam.parseDocument(file, contentType, name, language);
        store.updateImport(id, { status: 'structuring' });
        const draft = await ai.structurePaper(text);
        if (draft.questions.length === 0) throw new Error('No questions were found in this file.');
        store.updateImport(id, { status: 'done', draft });
      } catch (err) {
        store.updateImport(id, { status: 'failed', error: (err as Error).message });
      }
    })();
    return reply.status(202).send(store.paperImport(teacher.id, id));
  });

  app.get('/api/teacher/imports/:id', async (req) => {
    const { id } = params({ id: uuid }, req);
    const result = store.paperImport(teacherOf(req).id, id);
    if (!result) throw new HttpError(404, 'Import not found.');
    return result;
  });

  // ── Teacher: rule presets ────────────────────────────────

  app.get('/api/teacher/profiles', async (req) => store.listProfiles(teacherOf(req).id));

  app.post('/api/teacher/profiles', async (req, reply) => {
    const input = RulesProfileInput.parse(req.body);
    return reply.status(201).send(store.createProfile(teacherOf(req).id, input.name, input.rules));
  });

  app.delete('/api/teacher/profiles/:id', async (req) => {
    const { id } = params({ id: uuid }, req);
    if (!store.deleteProfile(teacherOf(req).id, id)) throw new HttpError(404, 'Preset not found.');
    return { ok: true };
  });

  // ── Teacher: exams ───────────────────────────────────────

  app.get('/api/teacher/exams', async (req) => store.listExams(teacherOf(req).id));

  app.post('/api/teacher/exams', async (req, reply) => {
    const teacher = teacherOf(req);
    const input = ExamInput.parse(req.body);
    const paper = store.paper(teacher.id, input.paperId);
    if (!paper) throw new HttpError(404, 'Paper not found.');
    return reply.status(201).send(store.createExam(teacher.id, { title: input.title, paper, rules: input.rules }));
  });

  app.get('/api/teacher/exams/:id', async (req) => {
    const teacher = teacherOf(req);
    const { id } = params({ id: uuid }, req);
    const exam = store.exam(teacher.id, id);
    if (!exam) throw new HttpError(404, 'Exam not found.');
    return { ...exam, paper: ownedExam(teacher, id).paper };
  });

  app.post('/api/teacher/exams/:id/status', async (req) => {
    const teacher = teacherOf(req);
    const { id } = params({ id: uuid }, req);
    const { status } = z.object({ status: ExamStatus }).parse(req.body);
    ownedExam(teacher, id);
    return store.setExamStatus(teacher.id, id, status);
  });

  app.delete('/api/teacher/exams/:id', async (req) => {
    const { id } = params({ id: uuid }, req);
    if (!store.deleteExam(teacherOf(req).id, id)) throw new HttpError(404, 'Exam not found.');
    return { ok: true };
  });

  app.get('/api/teacher/exams/:id/candidates', async (req) => {
    const teacher = teacherOf(req);
    const { id } = params({ id: uuid }, req);
    const exam = ownedExam(teacher, id);
    return store.sessionsForExam(exam.id).flatMap((s) => {
      const student = store.student(teacher.id, s.studentId);
      return student ? [candidateStatus(s, student)] : [];
    });
  });

  /** Live invigilator feed (server-sent events). */
  app.get('/api/teacher/exams/:id/live', async (req, reply) => {
    const teacher = teacherOf(req);
    const { id } = params({ id: uuid }, req);
    const exam = ownedExam(teacher, id);
    reply.hijack();
    reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    const send = (data: unknown) => reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    send({
      type: 'snapshot',
      candidates: store.sessionsForExam(exam.id).flatMap((s) => {
        const student = store.student(teacher.id, s.studentId);
        return student ? [candidateStatus(s, student)] : [];
      }),
    });
    const unsubscribe = live.subscribe(exam.id, send);
    // A named ping the page can see, so it can tell a silent dead connection from a quiet exam.
    const heartbeat = setInterval(() => reply.raw.write('event: ping\ndata: {}\n\n'), 15_000);
    req.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  function reviewSession(teacher: Teacher, sessionId: string): { session: SessionRow; exam: ExamRow; student: Student } {
    const session = store.session(sessionId);
    const exam = session && store.examRow(session.examId);
    if (!session || !exam || exam.teacherId !== teacher.id) throw new HttpError(404, 'Session not found.');
    const student = store.student(teacher.id, session.studentId);
    if (!student) throw new HttpError(404, 'Student not found.');
    return { session, exam, student };
  }

  /** Verification page data: the answer, a fresh check against the witness, the log and the audio list. */
  app.get('/api/teacher/sessions/:id', async (req): Promise<SessionReview> => {
    const teacher = teacherOf(req);
    const { id } = params({ id: uuid }, req);
    const { session, exam, student } = reviewSession(teacher, id);
    const document = sessionDocument(session);
    const verify = document ? await witness.verify(session.id, { document }) : null;
    if (verify && session.submittedAt) store.setVerify(session.id, JSON.stringify(verify));
    return {
      sessionId: session.id,
      exam: { id: exam.id, title: exam.title, rules: exam.rules },
      student,
      paper: exam.paper,
      startedAt: session.startedAt,
      deadline: session.deadline,
      submittedAt: session.submittedAt,
      document,
      verify,
      records: store.records(session.id),
      audio: store.audioList(session.id),
    };
  });

  app.get('/api/teacher/sessions/:id/audio/:hash', async (req, reply) => {
    const teacher = teacherOf(req);
    const { id, hash } = params({ id: uuid, hash: z.string().regex(/^[0-9a-f]{64}$/) }, req);
    reviewSession(teacher, id);
    const file = store.audioFile(id, hash);
    if (!file || !existsSync(file)) throw new HttpError(404, 'Audio not found.');
    return reply.header('content-type', 'audio/wav').header('cache-control', 'private, max-age=3600').send(decrypt(config.secretKey, readFileSync(file)));
  });

  app.get('/api/teacher/sessions/:id/braille', async (req, reply) => {
    const teacher = teacherOf(req);
    const { id } = params({ id: uuid }, req);
    const { session, exam, student } = reviewSession(teacher, id);
    const document = sessionDocument(session);
    if (!document) throw new HttpError(404, 'No answer saved yet.');
    const lines = [`${exam.title}`, `${student.name} (${student.rollNumber})`, ''];
    for (const q of exam.paper.questions) {
      const answer = document.answers.find((a) => a.number === q.number);
      lines.push(`Q${q.number}. ${q.text}`);
      for (const p of answer?.paragraphs ?? []) if (p.sentences.length) lines.push(p.sentences.map((s) => s.text).join(' '));
      lines.push('');
    }
    return reply
      .header('content-type', 'text/plain; charset=utf-8')
      .header('content-disposition', `attachment; filename="answer-${student.rollNumber}.brf"`)
      .send(toBrf(toBraille(lines.join('\n'))));
  });

  // ── Candidates ───────────────────────────────────────────

  app.post('/api/candidate/join', async (req, reply) => {
    limit(publicLimiter, `join:${req.ip}`);
    const input = JoinRequest.parse(req.body);
    const exam = store.examByCode(input.joinCode);
    if (!exam) throw new HttpError(404, 'No exam has that code. Check it with your teacher.');
    if (exam.status !== 'open') throw new HttpError(403, exam.status === 'draft' ? 'This exam has not started yet.' : 'This exam has closed.');
    const student = store.studentByRoll(exam.teacherId, input.rollNumber);
    if (!student) throw new HttpError(404, 'That roll number is not on this exam’s class list.');
    let session = store.sessionFor(exam.id, student.id);
    if (!session) {
      const minutes = exam.rules.durationMinutes + exam.rules.extraTimeMinutes;
      session = store.createSession(exam.id, student.id, new Date(Date.now() + minutes * 60_000));
    }
    reply.setCookie(CANDIDATE_COOKIE, store.createToken('candidate', session.id, CANDIDATE_TTL_HOURS), cookieOptions(CANDIDATE_TTL_HOURS));
    publishStatus(session.id);
    return candidateSession(session, exam, student);
  });

  app.get('/api/candidate/session', async (req) => {
    const { session, exam, student } = candidateOf(req);
    return candidateSession(session, exam, student);
  });

  app.post('/api/candidate/leave', async (req, reply) => {
    const token = req.cookies[CANDIDATE_COOKIE];
    if (token) store.deleteToken(token);
    reply.clearCookie(CANDIDATE_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post('/api/candidate/log', async (req, reply) => {
    const { session, exam } = candidateOf(req);
    if (exam.status === 'closed') throw new HttpError(409, 'This exam has been closed by the teacher.');
    const entry = LogEntry.parse(req.body);
    const result = await witness.append(session.id, entry, { deadline: session.deadline, submitted: Boolean(session.submittedAt) });
    if (!result.ok) {
      const { ok: _ok, status, ...body } = result;
      return reply.status(status).send(body);
    }
    if (!result.duplicate) {
      store.touch(session.id);
      publishStatus(session.id);
    }
    return reply.status(result.duplicate ? 200 : 201).send(result.receipt);
  });

  /** Stores the audio clip behind a sentence, encrypted, after checking its fingerprint. */
  app.post('/api/candidate/audio', async (req, reply) => {
    const { session } = candidateOf(req);
    if (!(req.body instanceof Buffer) || req.body.length === 0) throw new HttpError(400, 'Send the audio as an audio/wav body.');
    const claimed = String(req.headers['x-audio-hash'] ?? '');
    const actual = await sha256Hex(req.body);
    if (claimed !== actual) throw new HttpError(400, 'Audio fingerprint does not match the upload.');
    const dir = join(audioDir, session.id);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${actual}.bin`);
    if (!existsSync(file)) writeFileSync(file, encrypt(config.secretKey, req.body));
    store.addAudio(session.id, actual, file, req.body.length);
    return reply.status(201).send({ audioHash: actual });
  });

  app.post('/api/candidate/snapshot', async (req) => {
    const { session } = candidateOf(req);
    if (session.submittedAt) throw new HttpError(409, 'Already submitted.');
    const { document } = z.object({ document: AnswerDocument }).parse(req.body);
    if (document.sessionId !== session.id) throw new HttpError(400, 'Document belongs to another session.');
    store.saveSnapshot(session.id, encryptJson(config.secretKey, document), documentStats(document));
    publishStatus(session.id);
    return { ok: true };
  });

  app.post('/api/candidate/submit', async (req) => {
    const { session } = candidateOf(req);
    if (session.submittedAt) return { submittedAt: session.submittedAt };
    const { document, chain } = SubmitRequest.parse(req.body);
    if (document.sessionId !== session.id) throw new HttpError(400, 'Document belongs to another session.');
    const final = { ...document, submitted: true };
    const verify = await witness.verify(session.id, { document: final, chain });
    store.saveSnapshot(session.id, encryptJson(config.secretKey, final), documentStats(final));
    store.markSubmitted(session.id, JSON.stringify(verify));
    publishStatus(session.id);
    return { submittedAt: store.session(session.id)!.submittedAt };
  });

  app.post('/api/candidate/stt', async (req) => {
    const { exam, student } = candidateOf(req);
    if (!(req.body instanceof Buffer) || req.body.length === 0) throw new HttpError(400, 'Send the audio as an audio/wav body.');
    const { mode, question } = z
      .object({ mode: z.enum(['dictation', 'command']).default('dictation'), question: z.coerce.number().int().positive().default(1) })
      .parse(req.query);
    const q = exam.paper.questions.find((x) => x.number === question) ?? exam.paper.questions[0]!;
    // Vocabulary comes from the paper (AI-generated per question) plus the student's own voice profile.
    return sarvam.stt(req.body, {
      mode,
      languageCode: mode === 'command' ? 'unknown' : q.lang,
      keyterms: [...q.terms, ...student.keyterms],
      strict: exam.rules.strictMode,
    });
  });

  app.post('/api/candidate/ai/command', async (req) => {
    const { session } = candidateOf(req);
    limit(aiLimiter, `candidate:${session.id}`);
    return ai.interpretCommand(CommandRequest.parse(req.body));
  });

  app.post('/api/candidate/ai/formula', async (req) => {
    const { session, exam } = candidateOf(req);
    if (!exam.rules.allowFormulas) throw new HttpError(403, 'Formulas are not allowed in this exam.');
    limit(aiLimiter, `candidate:${session.id}`);
    return ai.formula(FormulaRequest.parse(req.body).spoken);
  });

  app.post('/api/candidate/ai/unsure', async (req) => {
    const { session } = candidateOf(req);
    limit(aiLimiter, `candidate:${session.id}`);
    const input = UnsureRequest.parse(req.body);
    return { words: await ai.unsureWords(input.question, input.sentences) };
  });

  // ── Speech (any signed-in user; study mode is rate-limited by address) ──

  app.post('/api/speech', async (req, reply) => {
    if (!anyUser(req)) limit(publicLimiter, `speech:${req.ip}`);
    const { text, language } = SpeechRequest.parse(req.body);
    const key = sha256(`${config.ttsModel}|${config.ttsSpeaker}|${language}|${text}`);
    const file = join(ttsDir, `${key}.mp3`);
    if (!existsSync(file)) writeFileSync(file, await sarvam.tts(text, language));
    return reply.header('content-type', 'audio/mpeg').header('cache-control', 'private, max-age=86400').send(readFileSync(file));
  });

  // ── Study mode (no exam; AI tidying allowed) ─────────────

  app.post('/api/study/stt', async (req) => {
    limit(publicLimiter, `study:${req.ip}`);
    if (!(req.body instanceof Buffer) || req.body.length === 0) throw new HttpError(400, 'Send the audio as an audio/wav body.');
    const { lang, mode } = z
      .object({ lang: Language.or(z.literal('unknown')).default('unknown'), mode: z.enum(['dictation', 'command']).default('dictation') })
      .parse(req.query);
    return sarvam.stt(req.body, { mode, languageCode: lang, keyterms: [] });
  });

  app.post('/api/study/cleanup', async (req) => {
    limit(publicLimiter, `study:${req.ip}`);
    const input = CleanupRequest.parse(req.body);
    return { text: await ai.cleanup(input.text, input.language) };
  });

  // ── The built web app (production) ───────────────────────

  if (config.webDist) {
    void app.register(fastifyStatic, { root: config.webDist, wildcard: false });
    app.setNotFoundHandler((req: FastifyRequest, reply: FastifyReply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.status(404).send({ error: 'Not found.' });
    });
  }

  return app;
}
