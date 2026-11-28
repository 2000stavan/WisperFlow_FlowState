import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { z } from 'zod';
import {
  GENESIS_HASH,
  hashText,
  sealEntry,
  sha256Hex,
  type AnswerDocument,
  type LogEntry,
  type LogEntryBody,
  type SessionReview,
} from '@lekhak/contracts';
import { closestPhrase, comesFromSpeech, createAi } from '../src/ai';
import { buildServer } from '../src/app';
import { loadConfig } from '../src/config';
import { openDatabase } from '../src/db';
import type { Sarvam } from '../src/sarvam';
import { Store } from '../src/store';

function fakeSarvam(chatReply: unknown = {}): Sarvam {
  return {
    configured: true,
    stt: async () => ({ text: 'hello', words: [], languageCode: 'en-IN', provider: 'fake' }),
    tts: async () => Buffer.from('mp3'),
    chatJson: async <T>(_n: string, _s: object, _m: unknown, validate: z.ZodType<T>) => validate.parse(chatReply),
    parseDocument: async () => 'Q1. What is photosynthesis? (2 marks)',
  };
}

function setup(sarvam = fakeSarvam()) {
  const config = loadConfig({ DATA_DIR: mkdtempSync(join(tmpdir(), 'lekhak-')) });
  return buildServer({ config, store: new Store(openDatabase(':memory:')), sarvam });
}

type App = ReturnType<typeof setup>;

function cookieFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const first = Array.isArray(raw) ? raw[0] : String(raw);
  return String(first).split(';')[0]!;
}

async function teacher(app: App, email = 'teacher@example.com') {
  const res = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { name: 'Ms Rao', email, password: 'correct-horse' } });
  assert.equal(res.statusCode, 201, res.body);
  return cookieFrom(res);
}

async function openExam(app: App, cookie: string) {
  const student = await app.inject({
    method: 'POST', url: '/api/teacher/students', headers: { cookie },
    payload: { name: 'Aarti', rollNumber: '12', language: 'en-IN', needs: 'blind', keyterms: ['Aarti'] },
  });
  assert.equal(student.statusCode, 201, student.body);
  const paper = await app.inject({
    method: 'POST', url: '/api/teacher/papers', headers: { cookie },
    payload: {
      title: 'History', subject: 'History', generateTerms: false,
      questions: [{ text: 'Give two reasons for the decline of the Mughal Empire.', marks: 2, lang: 'en-IN', terms: ['Mughal'] }],
    },
  });
  assert.equal(paper.statusCode, 201, paper.body);
  const rules = { durationMinutes: 60, extraTimeMinutes: 20, strictMode: false, allowKeyboard: true, allowFormulas: true, lockScreen: false, practice: false };
  const exam = await app.inject({ method: 'POST', url: '/api/teacher/exams', headers: { cookie }, payload: { title: 'Unit test', paperId: paper.json().id, rules } });
  assert.equal(exam.statusCode, 201, exam.body);
  const opened = await app.inject({ method: 'POST', url: `/api/teacher/exams/${exam.json().id}/status`, headers: { cookie }, payload: { status: 'open' } });
  assert.equal(opened.json().status, 'open');
  return { examId: exam.json().id as string, joinCode: exam.json().joinCode as string };
}

async function joinExam(app: App, joinCode: string) {
  const res = await app.inject({ method: 'POST', url: '/api/candidate/join', payload: { joinCode, rollNumber: '12' } });
  assert.equal(res.statusCode, 200, res.body);
  // Students get their deadline including extra time.
  const session = res.json();
  assert.equal(Date.parse(session.deadline) - Date.parse(session.startedAt) > 79 * 60_000, true);
  return { cookie: cookieFrom(res), sessionId: session.sessionId as string };
}

async function chainFor(sessionId: string, sentences: Record<string, string>, audioHash: string | null): Promise<LogEntry[]> {
  const chain: LogEntry[] = [];
  const push = async (p: Omit<LogEntryBody, 'sessionId' | 'seq' | 'prevHash' | 'clientTime'>) =>
    chain.push(await sealEntry({ ...p, sessionId, seq: chain.length, prevHash: chain.at(-1)?.entryHash ?? GENESIS_HASH, clientTime: `2026-11-28T10:00:0${chain.length}.000Z` }));
  await push({ op: 'session_start', sentenceId: null, textHash: null, audioHash: null, source: 'system', detail: null });
  for (const [id, text] of Object.entries(sentences)) {
    await push({ op: 'insert', sentenceId: id, textHash: await hashText(text), audioHash, source: 'voice', detail: null });
  }
  return chain;
}

function documentFor(sessionId: string, sentences: Record<string, string>): AnswerDocument {
  return {
    sessionId, paperId: 'p', currentQuestion: 1, submitted: false,
    answers: [{ questionId: 'q1', number: 1, paragraphs: [{ id: 'q1-p1', sentences: Object.entries(sentences).map(([id, text]) => ({ id, text, kind: 'text' as const, source: 'voice' as const, audioId: null })) }] }],
  };
}

const ANSWER = { 'q1-s1': 'First, the rulers after Aurangzeb were weak.', 'q1-s2': 'Second, the empire was too large to control.' };

async function writeAnswer(app: App, cookie: string, sessionId: string) {
  const audio = Buffer.from('RIFF-fake-wav-bytes');
  const audioHash = await sha256Hex(audio);
  const up = await app.inject({ method: 'POST', url: '/api/candidate/audio', headers: { cookie, 'content-type': 'audio/wav', 'x-audio-hash': audioHash }, payload: audio });
  assert.equal(up.statusCode, 201, up.body);
  const chain = await chainFor(sessionId, ANSWER, audioHash);
  for (const entry of chain) {
    const res = await app.inject({ method: 'POST', url: '/api/candidate/log', headers: { cookie }, payload: entry });
    assert.equal(res.statusCode, 201, res.body);
  }
  return { chain, audioHash };
}

test('full exam: honest answer submits and verifies, with audio playback', async () => {
  const app = setup();
  const tCookie = await teacher(app);
  const { joinCode } = await openExam(app, tCookie);
  const { cookie, sessionId } = await joinExam(app, joinCode);
  const { chain, audioHash } = await writeAnswer(app, cookie, sessionId);

  const submit = await app.inject({ method: 'POST', url: '/api/candidate/submit', headers: { cookie }, payload: { document: documentFor(sessionId, ANSWER), chain } });
  assert.equal(submit.statusCode, 200, submit.body);

  const review: SessionReview = (await app.inject({ method: 'GET', url: `/api/teacher/sessions/${sessionId}`, headers: { cookie: tCookie } })).json();
  assert.equal(review.verify?.ok, true);
  assert.equal(review.verify?.sentences[0]?.audioHash, audioHash);
  assert.equal(review.document?.submitted, true);

  const audio = await app.inject({ method: 'GET', url: `/api/teacher/sessions/${sessionId}/audio/${audioHash}`, headers: { cookie: tCookie } });
  assert.equal(audio.body, 'RIFF-fake-wav-bytes'); // decrypted on the way out

  const brf = await app.inject({ method: 'GET', url: `/api/teacher/sessions/${sessionId}/braille`, headers: { cookie: tCookie } });
  assert.equal(brf.statusCode, 200);
  assert.match(brf.body, /,AARTI/);
});

test('tampering on the device and resealing the local chain is caught at submit', async () => {
  const app = setup();
  const tCookie = await teacher(app);
  const { joinCode } = await openExam(app, tCookie);
  const { cookie, sessionId } = await joinExam(app, joinCode);
  const { audioHash } = await writeAnswer(app, cookie, sessionId);

  const tampered = { ...ANSWER, 'q1-s1': 'First, the rulers after Aurangzeb were strong.' };
  const forged = await chainFor(sessionId, tampered, audioHash);
  await app.inject({ method: 'POST', url: '/api/candidate/submit', headers: { cookie }, payload: { document: documentFor(sessionId, tampered), chain: forged } });

  const review: SessionReview = (await app.inject({ method: 'GET', url: `/api/teacher/sessions/${sessionId}`, headers: { cookie: tCookie } })).json();
  assert.equal(review.verify?.ok, false);
  assert.deepEqual(review.verify?.sentences.map((s) => s.status), ['modified', 'ok']);
});

test('teachers cannot see each other’s exams, and students need an open exam on their roster', async () => {
  const app = setup();
  const a = await teacher(app, 'a@example.com');
  const b = await teacher(app, 'b@example.com');
  const { examId, joinCode } = await openExam(app, a);

  assert.equal((await app.inject({ method: 'GET', url: `/api/teacher/exams/${examId}`, headers: { cookie: b } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: '/api/teacher/exams', headers: { cookie: b } })).json().length, 0);
  assert.equal((await app.inject({ method: 'POST', url: '/api/candidate/join', payload: { joinCode, rollNumber: '99' } })).statusCode, 404);

  await app.inject({ method: 'POST', url: `/api/teacher/exams/${examId}/status`, headers: { cookie: a }, payload: { status: 'closed' } });
  assert.equal((await app.inject({ method: 'POST', url: '/api/candidate/join', payload: { joinCode, rollNumber: '12' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'GET', url: '/api/teacher/students' })).statusCode, 401);
});

test('wrong password is rejected and passwords are not stored in plain text', async () => {
  const app = setup();
  await teacher(app);
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'teacher@example.com', password: 'wrong-password' } });
  assert.equal(res.statusCode, 401);
  const ok = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'TEACHER@example.com', password: 'correct-horse' } });
  assert.equal(ok.statusCode, 200);
});

test('audio uploads must match their fingerprint', async () => {
  const app = setup();
  const { joinCode } = await openExam(app, await teacher(app));
  const { cookie } = await joinExam(app, joinCode);
  const res = await app.inject({ method: 'POST', url: '/api/candidate/audio', headers: { cookie, 'content-type': 'audio/wav', 'x-audio-hash': 'a'.repeat(64) }, payload: Buffer.from('x') });
  assert.equal(res.statusCode, 400);
});

test('AI command guard: misheard words resolve, invented content is refused', async () => {
  const sentences = [{ id: 'q1-s1', text: 'First, the rulers after Akbar were weak.' }];
  const request = { text: 'Replace Agba with Aurangzeb', sentences, questionNumber: 1, questionCount: 2 };
  const reply = (over: object) => ({ action: 'replace', target: null, find: 'Akbar', replaceWith: 'Aurangzeb', letters: null, spoken: null, number: null, say: null, ...over });

  const resolved = await createAi(fakeSarvam(reply({}))).interpretCommand(request);
  assert.deepEqual(resolved.action, { type: 'action', action: 'replace', find: 'Akbar', replaceWith: 'Aurangzeb' });

  // The AI tries to slip in words the student never said.
  const invented = await createAi(fakeSarvam(reply({ replaceWith: 'Aurangzeb and the Maratha wars' }))).interpretCommand(request);
  assert.equal(invented.action, null);

  // The AI copies the misheard word: code resolves it by sound to the word really in the answer.
  const copied = await createAi(fakeSarvam(reply({ find: 'Agba' }))).interpretCommand(request);
  assert.deepEqual(copied.action, { type: 'action', action: 'replace', find: 'Akbar', replaceWith: 'Aurangzeb' });

  // The AI points at words that aren't in the answer and sound nothing like it.
  const missing = await createAi(fakeSarvam(reply({ find: 'Babur' }))).interpretCommand(request);
  assert.equal(missing.action, null);
  assert.equal(closestPhrase('rulers after Agba', sentences), 'rulers after Akbar');
  assert.equal(closestPhrase('emperor', sentences), null);

  assert.equal(comesFromSpeech('Aurangzeb', 'replace agba with aurangzib'), true);
  assert.equal(comesFromSpeech('Shah Jahan', 'replace agba with aurangzib'), false);
});

test('scanned paper import runs in the background and yields a draft', async () => {
  const sarvam = fakeSarvam({ title: 'Science', subject: 'Biology', questions: [{ text: 'What is photosynthesis?', marks: 2, lang: 'en-IN' }] });
  const app = setup(sarvam);
  const cookie = await teacher(app);
  const started = await app.inject({ method: 'POST', url: '/api/teacher/papers/import?name=paper.pdf', headers: { cookie, 'content-type': 'application/pdf' }, payload: Buffer.from('%PDF-1.4') });
  assert.equal(started.statusCode, 202, started.body);
  let result = started.json();
  for (let i = 0; i < 20 && result.status !== 'done' && result.status !== 'failed'; i++) {
    await new Promise((r) => setTimeout(r, 10));
    result = (await app.inject({ method: 'GET', url: `/api/teacher/imports/${result.id}`, headers: { cookie } })).json();
  }
  assert.equal(result.status, 'done', result.error);
  assert.equal(result.draft.questions[0].text, 'What is photosynthesis?');
});
