# Lekhak: voice scribe

Students who can't use a pen write their own exam answers by voice, without a human scribe, and every word is provably theirs.
Teachers run the whole exam: class roster, question papers (typed or scanned), exams with join codes, a live invigilator view, and a verification page with the student's own voice behind every sentence.

## Run it

```bash
npm install
npm run dev          # API + witness server on :8787, web app on :5173
```

Open http://localhost:5173.

**Sarvam key.** All AI runs on Sarvam with one key: speech-to-text, Indian-language voices, the language model and document reading. The server reads `SARVAM_API_KEY` from your environment or from `apps/server/.env` (copy `.env.example`). Without a key, typing still works and everything else reports clearly that the key is missing.

**Production:** run `npm run build -w @lekhak/web`, then `npm start -w @lekhak/server`. The server then serves the built app as well. Set `HOST=0.0.0.0` for a classroom network and `SECURE_COOKIES=true` behind HTTPS.

**Local test account** (created during development in `apps/server/data/lekhak.db`): `demo.teacher@lekhak.test` / `lekhak-demo-2026`. Delete `apps/server/data/` to start fresh.

```bash
npm test             # 19 tests: contracts, full exam flow with tamper detection, AI guards, editor and commands
npm run typecheck
```

## What a teacher does

1. **Students:** add the class with roll numbers, main language, access needs and a *voice profile* (names and words recognition should favour).
2. **Question papers:** type questions, or upload a PDF or photo. **Sarvam Vision** reads it and the AI splits it into questions with marks. On save, the AI generates subject vocabulary per question, used to tune speech recognition.
3. **Exams:** choose a paper and rules: duration, extra time, locked screen, strict mode, keyboard fallback, spoken formulas, practice run. Rules can be saved as presets. The exam keeps its own copy of the paper.
4. **Open** the exam and share the join code. The **live view** shows every candidate's progress, time left, witnessed entries and screen exits.
5. **Review:** every sentence is checked against the witness server's copy. Green means it matches, red means it changed after it was spoken. Click a sentence to hear the student say it. Download the answer sheet as PDF (print) or **Braille (BRF)**.

## What a student does

Join with code and roll number, press **Start**, and speak. Hold **Space** (or a USB button or pedal sending F13) for commands, in English or Hindi:
- delete that, undo, new paragraph
- replace X with Y, spell A K B A R
- formula *x squared plus two x equals zero* (read back, then confirm)
- read my answer, read the question, next question, question two
- check words (the AI flags likely mishearings)
- how much time is left, where am I, help
- submit, then yes

If a command isn't recognised, or a word was misheard ("replace **Agba** with Aurangzeb"), the server's AI resolves it against the actual answer. It can never add words the student didn't say.

**Study mode** (`/study`): dictation for notes and homework, with AI tidying (never in exams), read-aloud, and text or Braille download.

## How integrity works

- Every change becomes a chained, fingerprinted log entry (`packages/contracts`), sent at once to the **witness server**. The server stores only fingerprints and stamps each one with its own clock.
- Verification replays the **server's** copy and hashes the submitted text. Editing the answer on the laptop and recomputing every local fingerprint still fails. Try it with the **Tamper (demo)** button, which appears on `/exam?demo`.
- The audio clip behind each sentence is uploaded, checked against its fingerprint, and **encrypted at rest** (AES-256-GCM), along with the answers. Only the owning teacher can play it.
- With a locked screen, leaving full screen or switching tabs is written into the chain as an event.
- The AI only ever returns an `EditAction`. Server code checks that replacement words come from the student's own speech, and resolves misheard words by sound against the real answer.

## Layout

| Path | What it is |
| --- | --- |
| `packages/contracts` | Shared zod schemas and types (transcript, edit actions, answer document, log entry, API), hashing, Braille |
| `apps/server/src/app.ts` | HTTP API: auth, students, papers and imports, presets, exams, live feed (SSE), review, candidate endpoints, speech, study |
| `apps/server/src/witness.ts` | Append-only, server-timestamped log and verification |
| `apps/server/src/ai.ts` | Command interpretation, formulas, unsure words, vocabulary, paper structuring, study cleanup, with guards |
| `apps/server/src/sarvam.ts` | Sarvam client: STT (`saaras:v4`), TTS (`bulbul`), chat (`sarvam-105b`), Document AI |
| `apps/server/src/store.ts`, `db.ts` | SQLite (Node's built-in `node:sqlite`), with migrations |
| `apps/web/src/exam` | Exam controller, editor model, command rules |
| `apps/web/src/lib` | Audio capture and silence filter, integrity log, speech output, display settings |
| `apps/web/src/pages` | Landing, join, exam, study, and teacher pages |

## Not built yet

- **Desktop kiosk app (Electron):** today the lock is browser full-screen plus logged exits.
- **Offline speech recognition:** today speech needs the internet. The witness can already run on a local laptop.
- **Consent screen and automatic deletion of audio after results:** audio is encrypted, but nothing deletes it yet.
- **Verified with:**
  - Automated tests.
  - A full browser run using typed input.
  - Real Sarvam calls for speech-to-text, voices, the language model and Vision.
- **Not yet tested:**
  - A live microphone.
  - Real screen-reader (NVDA) use.
