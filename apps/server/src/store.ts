import type {
  Exam,
  ExamRules,
  ExamStatus,
  Paper,
  PaperImport,
  Question,
  QuestionPaper,
  RulesProfile,
  Student,
  StudentInput,
  Teacher,
  WitnessRecord,
} from '@lekhak/contracts';
import { newId, newJoinCode, newToken, sha256 } from './crypto';
import type { Db } from './db';

type Row = Record<string, unknown>;
const now = () => new Date().toISOString();
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));

export interface TeacherRow extends Teacher {
  passwordHash: string;
}

export interface SessionRow {
  id: string;
  examId: string;
  studentId: string;
  startedAt: string;
  deadline: string;
  submittedAt: string | null;
  snapshotEnc: Uint8Array | null;
  questionsAnswered: number;
  words: number;
  lastActivityAt: string | null;
  verify: string | null;
}

export interface ExamRow {
  id: string;
  teacherId: string;
  paperId: string;
  title: string;
  joinCode: string;
  status: ExamStatus;
  rules: ExamRules;
  paper: QuestionPaper;
  createdAt: string;
}

const toStudent = (r: Row): Student => ({
  id: String(r.id),
  name: String(r.name),
  rollNumber: String(r.roll_number),
  language: String(r.language) as Student['language'],
  needs: String(r.needs),
  keyterms: JSON.parse(String(r.keyterms)) as string[],
  createdAt: String(r.created_at),
});

const toPaper = (r: Row): Paper => ({
  id: String(r.id),
  title: String(r.title),
  subject: String(r.subject),
  questions: JSON.parse(String(r.questions)) as Question[],
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
});

const toExamRow = (r: Row): ExamRow => ({
  id: String(r.id),
  teacherId: String(r.teacher_id),
  paperId: String(r.paper_id),
  title: String(r.title),
  joinCode: String(r.join_code),
  status: String(r.status) as ExamStatus,
  rules: JSON.parse(String(r.rules)) as ExamRules,
  paper: JSON.parse(String(r.paper_snapshot)) as QuestionPaper,
  createdAt: String(r.created_at),
});

const toSession = (r: Row): SessionRow => ({
  id: String(r.id),
  examId: String(r.exam_id),
  studentId: String(r.student_id),
  startedAt: String(r.started_at),
  deadline: String(r.deadline),
  submittedAt: str(r.submitted_at),
  snapshotEnc: (r.snapshot_enc as Uint8Array | null) ?? null,
  questionsAnswered: Number(r.questions_answered),
  words: Number(r.words),
  lastActivityAt: str(r.last_activity_at),
  verify: str(r.verify),
});

export class Store {
  constructor(readonly db: Db) {}

  // ── Teachers and sign-in tokens ──────────────────────────

  createTeacher(input: { name: string; email: string; school?: string; passwordHash: string }): Teacher {
    const id = newId();
    this.db
      .prepare('INSERT INTO teachers (id, name, email, school, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, input.name, input.email, input.school ?? null, input.passwordHash, now());
    return { id, name: input.name, email: input.email, school: input.school ?? null };
  }

  teacherByEmail(email: string): TeacherRow | undefined {
    const r = this.db.prepare('SELECT * FROM teachers WHERE email = ?').get(email) as Row | undefined;
    return r && { id: String(r.id), name: String(r.name), email: String(r.email), school: str(r.school), passwordHash: String(r.password_hash) };
  }

  teacherById(id: string): Teacher | undefined {
    const r = this.db.prepare('SELECT id, name, email, school FROM teachers WHERE id = ?').get(id) as Row | undefined;
    return r && { id: String(r.id), name: String(r.name), email: String(r.email), school: str(r.school) };
  }

  createToken(kind: 'teacher' | 'candidate', subjectId: string, ttlHours: number): string {
    const token = newToken();
    const created = new Date();
    this.db
      .prepare('INSERT INTO auth_tokens (token_hash, kind, subject_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(token), kind, subjectId, created.toISOString(), new Date(created.getTime() + ttlHours * 3_600_000).toISOString());
    return token;
  }

  resolveToken(kind: 'teacher' | 'candidate', token: string): string | null {
    const r = this.db
      .prepare('SELECT subject_id FROM auth_tokens WHERE token_hash = ? AND kind = ? AND expires_at > ?')
      .get(sha256(token), kind, now()) as Row | undefined;
    return r ? String(r.subject_id) : null;
  }

  deleteToken(token: string): void {
    this.db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(sha256(token));
  }

  // ── Students ─────────────────────────────────────────────

  listStudents(teacherId: string): Student[] {
    return (this.db.prepare('SELECT * FROM students WHERE teacher_id = ? ORDER BY roll_number').all(teacherId) as Row[]).map(toStudent);
  }

  student(teacherId: string, id: string): Student | undefined {
    const r = this.db.prepare('SELECT * FROM students WHERE teacher_id = ? AND id = ?').get(teacherId, id) as Row | undefined;
    return r && toStudent(r);
  }

  studentByRoll(teacherId: string, rollNumber: string): Student | undefined {
    const r = this.db
      .prepare('SELECT * FROM students WHERE teacher_id = ? AND lower(roll_number) = lower(?)')
      .get(teacherId, rollNumber) as Row | undefined;
    return r && toStudent(r);
  }

  createStudent(teacherId: string, input: StudentInput): Student {
    const id = newId();
    this.db
      .prepare('INSERT INTO students (id, teacher_id, name, roll_number, language, needs, keyterms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, teacherId, input.name, input.rollNumber, input.language, input.needs, JSON.stringify(input.keyterms), now());
    return this.student(teacherId, id)!;
  }

  updateStudent(teacherId: string, id: string, input: StudentInput): Student | undefined {
    this.db
      .prepare('UPDATE students SET name = ?, roll_number = ?, language = ?, needs = ?, keyterms = ? WHERE teacher_id = ? AND id = ?')
      .run(input.name, input.rollNumber, input.language, input.needs, JSON.stringify(input.keyterms), teacherId, id);
    return this.student(teacherId, id);
  }

  deleteStudent(teacherId: string, id: string): boolean {
    return Number(this.db.prepare('DELETE FROM students WHERE teacher_id = ? AND id = ?').run(teacherId, id).changes) > 0;
  }

  // ── Papers ───────────────────────────────────────────────

  listPapers(teacherId: string): Paper[] {
    return (this.db.prepare('SELECT * FROM papers WHERE teacher_id = ? ORDER BY updated_at DESC').all(teacherId) as Row[]).map(toPaper);
  }

  paper(teacherId: string, id: string): Paper | undefined {
    const r = this.db.prepare('SELECT * FROM papers WHERE teacher_id = ? AND id = ?').get(teacherId, id) as Row | undefined;
    return r && toPaper(r);
  }

  savePaper(teacherId: string, paper: { id?: string; title: string; subject: string; questions: Question[] }): Paper {
    const id = paper.id ?? newId();
    const t = now();
    if (paper.id) {
      this.db
        .prepare('UPDATE papers SET title = ?, subject = ?, questions = ?, updated_at = ? WHERE teacher_id = ? AND id = ?')
        .run(paper.title, paper.subject, JSON.stringify(paper.questions), t, teacherId, id);
    } else {
      this.db
        .prepare('INSERT INTO papers (id, teacher_id, title, subject, questions, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, teacherId, paper.title, paper.subject, JSON.stringify(paper.questions), t, t);
    }
    return this.paper(teacherId, id)!;
  }

  deletePaper(teacherId: string, id: string): boolean {
    return Number(this.db.prepare('DELETE FROM papers WHERE teacher_id = ? AND id = ?').run(teacherId, id).changes) > 0;
  }

  createImport(teacherId: string, fileName: string): string {
    const id = newId();
    this.db
      .prepare("INSERT INTO paper_imports (id, teacher_id, file_name, status, created_at) VALUES (?, ?, ?, 'reading', ?)")
      .run(id, teacherId, fileName, now());
    return id;
  }

  updateImport(id: string, patch: { status: PaperImport['status']; error?: string | null; draft?: unknown }): void {
    this.db
      .prepare('UPDATE paper_imports SET status = ?, error = ?, draft = ? WHERE id = ?')
      .run(patch.status, patch.error ?? null, patch.draft === undefined ? null : JSON.stringify(patch.draft), id);
  }

  paperImport(teacherId: string, id: string): PaperImport | undefined {
    const r = this.db.prepare('SELECT * FROM paper_imports WHERE teacher_id = ? AND id = ?').get(teacherId, id) as Row | undefined;
    return (
      r && {
        id: String(r.id),
        status: String(r.status) as PaperImport['status'],
        fileName: String(r.file_name),
        error: str(r.error),
        draft: r.draft ? (JSON.parse(String(r.draft)) as PaperImport['draft']) : null,
        createdAt: String(r.created_at),
      }
    );
  }

  // ── Rule profiles ────────────────────────────────────────

  listProfiles(teacherId: string): RulesProfile[] {
    return (this.db.prepare('SELECT * FROM rule_profiles WHERE teacher_id = ? ORDER BY name').all(teacherId) as Row[]).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      rules: JSON.parse(String(r.rules)) as ExamRules,
      createdAt: String(r.created_at),
    }));
  }

  createProfile(teacherId: string, name: string, rules: ExamRules): RulesProfile {
    const id = newId();
    const createdAt = now();
    this.db
      .prepare('INSERT INTO rule_profiles (id, teacher_id, name, rules, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, teacherId, name, JSON.stringify(rules), createdAt);
    return { id, name, rules, createdAt };
  }

  deleteProfile(teacherId: string, id: string): boolean {
    return Number(this.db.prepare('DELETE FROM rule_profiles WHERE teacher_id = ? AND id = ?').run(teacherId, id).changes) > 0;
  }

  // ── Exams ────────────────────────────────────────────────

  private examSummary(row: ExamRow): Exam {
    const counts = this.db
      .prepare('SELECT count(*) AS n, count(submitted_at) AS s FROM exam_sessions WHERE exam_id = ?')
      .get(row.id) as Row;
    return {
      id: row.id,
      title: row.title,
      paperId: row.paperId,
      paperTitle: row.paper.title,
      joinCode: row.joinCode,
      status: row.status,
      rules: row.rules,
      createdAt: row.createdAt,
      candidates: Number(counts.n),
      submitted: Number(counts.s),
    };
  }

  listExams(teacherId: string): Exam[] {
    return (this.db.prepare('SELECT * FROM exams WHERE teacher_id = ? ORDER BY created_at DESC').all(teacherId) as Row[])
      .map(toExamRow)
      .map((e) => this.examSummary(e));
  }

  examRow(id: string): ExamRow | undefined {
    const r = this.db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as Row | undefined;
    return r && toExamRow(r);
  }

  exam(teacherId: string, id: string): Exam | undefined {
    const row = this.examRow(id);
    return row && row.teacherId === teacherId ? this.examSummary(row) : undefined;
  }

  examByCode(joinCode: string): ExamRow | undefined {
    const r = this.db.prepare('SELECT * FROM exams WHERE join_code = ?').get(joinCode) as Row | undefined;
    return r && toExamRow(r);
  }

  createExam(teacherId: string, input: { title: string; paper: Paper; rules: ExamRules }): Exam {
    const id = newId();
    let joinCode = newJoinCode();
    while (this.examByCode(joinCode)) joinCode = newJoinCode();
    const { createdAt: _c, updatedAt: _u, ...snapshot } = input.paper;
    this.db
      .prepare(
        "INSERT INTO exams (id, teacher_id, paper_id, title, join_code, status, rules, paper_snapshot, created_at) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?)",
      )
      .run(id, teacherId, input.paper.id, input.title, joinCode, JSON.stringify(input.rules), JSON.stringify(snapshot), now());
    return this.exam(teacherId, id)!;
  }

  setExamStatus(teacherId: string, id: string, status: ExamStatus): Exam | undefined {
    this.db.prepare('UPDATE exams SET status = ? WHERE teacher_id = ? AND id = ?').run(status, teacherId, id);
    return this.exam(teacherId, id);
  }

  deleteExam(teacherId: string, id: string): boolean {
    return Number(this.db.prepare('DELETE FROM exams WHERE teacher_id = ? AND id = ?').run(teacherId, id).changes) > 0;
  }

  // ── Exam sessions ────────────────────────────────────────

  sessionFor(examId: string, studentId: string): SessionRow | undefined {
    const r = this.db.prepare('SELECT * FROM exam_sessions WHERE exam_id = ? AND student_id = ?').get(examId, studentId) as Row | undefined;
    return r && toSession(r);
  }

  session(id: string): SessionRow | undefined {
    const r = this.db.prepare('SELECT * FROM exam_sessions WHERE id = ?').get(id) as Row | undefined;
    return r && toSession(r);
  }

  sessionsForExam(examId: string): SessionRow[] {
    return (this.db.prepare('SELECT * FROM exam_sessions WHERE exam_id = ? ORDER BY started_at').all(examId) as Row[]).map(toSession);
  }

  createSession(examId: string, studentId: string, deadline: Date): SessionRow {
    const id = newId();
    this.db
      .prepare('INSERT INTO exam_sessions (id, exam_id, student_id, started_at, deadline) VALUES (?, ?, ?, ?, ?)')
      .run(id, examId, studentId, now(), deadline.toISOString());
    return this.session(id)!;
  }

  saveSnapshot(id: string, enc: Uint8Array, stats: { questionsAnswered: number; words: number }): void {
    this.db
      .prepare('UPDATE exam_sessions SET snapshot_enc = ?, questions_answered = ?, words = ?, last_activity_at = ? WHERE id = ?')
      .run(enc, stats.questionsAnswered, stats.words, now(), id);
  }

  markSubmitted(id: string, verify: string): void {
    this.db.prepare('UPDATE exam_sessions SET submitted_at = ?, verify = ? WHERE id = ?').run(now(), verify, id);
  }

  setVerify(id: string, verify: string): void {
    this.db.prepare('UPDATE exam_sessions SET verify = ? WHERE id = ?').run(verify, id);
  }

  touch(id: string): void {
    this.db.prepare('UPDATE exam_sessions SET last_activity_at = ? WHERE id = ?').run(now(), id);
  }

  // ── Witnessed log ────────────────────────────────────────

  records(sessionId: string): WitnessRecord[] {
    return (this.db.prepare('SELECT entry, received_at FROM log_entries WHERE session_id = ? ORDER BY seq').all(sessionId) as Row[]).map(
      (r) => {
        const entry = JSON.parse(String(r.entry)) as WitnessRecord['entry'];
        return {
          entry,
          receipt: { sessionId, seq: entry.seq, entryHash: entry.entryHash, receivedAt: String(r.received_at) },
        };
      },
    );
  }

  lastRecord(sessionId: string): { seq: number; entryHash: string; op: string } | undefined {
    const r = this.db
      .prepare('SELECT seq, entry_hash, op FROM log_entries WHERE session_id = ? ORDER BY seq DESC LIMIT 1')
      .get(sessionId) as Row | undefined;
    return r && { seq: Number(r.seq), entryHash: String(r.entry_hash), op: String(r.op) };
  }

  recordAt(sessionId: string, seq: number): { entryHash: string; receivedAt: string } | undefined {
    const r = this.db
      .prepare('SELECT entry_hash, received_at FROM log_entries WHERE session_id = ? AND seq = ?')
      .get(sessionId, seq) as Row | undefined;
    return r && { entryHash: String(r.entry_hash), receivedAt: String(r.received_at) };
  }

  insertRecord(record: WitnessRecord): void {
    this.db
      .prepare('INSERT INTO log_entries (session_id, seq, entry, entry_hash, op, received_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(record.entry.sessionId, record.entry.seq, JSON.stringify(record.entry), record.entry.entryHash, record.entry.op, record.receipt.receivedAt);
  }

  eventCount(sessionId: string): number {
    return Number((this.db.prepare("SELECT count(*) AS n FROM log_entries WHERE session_id = ? AND op = 'event'").get(sessionId) as Row).n);
  }

  entryCount(sessionId: string): number {
    return Number((this.db.prepare('SELECT count(*) AS n FROM log_entries WHERE session_id = ?').get(sessionId) as Row).n);
  }

  // ── Audio ────────────────────────────────────────────────

  addAudio(sessionId: string, audioHash: string, file: string, bytes: number): void {
    this.db
      .prepare('INSERT OR IGNORE INTO audio_clips (session_id, audio_hash, file, bytes, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(sessionId, audioHash, file, bytes, now());
  }

  audioFile(sessionId: string, audioHash: string): string | undefined {
    const r = this.db.prepare('SELECT file FROM audio_clips WHERE session_id = ? AND audio_hash = ?').get(sessionId, audioHash) as Row | undefined;
    return r ? String(r.file) : undefined;
  }

  audioList(sessionId: string): Array<{ audioHash: string; bytes: number }> {
    return (this.db.prepare('SELECT audio_hash, bytes FROM audio_clips WHERE session_id = ? ORDER BY created_at').all(sessionId) as Row[]).map((r) => ({
      audioHash: String(r.audio_hash),
      bytes: Number(r.bytes),
    }));
  }
}
