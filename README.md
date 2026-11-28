# Lekhak: voice scribe

Students who can't use a pen write their own exam answers by voice, without a human scribe, and every word is provably theirs.
Teachers run the whole exam: class roster, question papers (typed or scanned), exams with join codes, a live invigilator view, and a verification page with the student's own voice behind every sentence.

Build progress lives in [`TASKS.md`](TASKS.md).

## Run it

Needs Node 20+ and [uv](https://docs.astral.sh/uv/) (`brew install uv`).

```bash
npm run setup        # npm install + Python env for the API (uv sync)
npm run dev          # FastAPI on :8787 + web app on :5173
```

Open http://localhost:5173. API docs: http://localhost:8787/api/docs.

**Sarvam key.** All AI runs on Sarvam with one key: speech-to-text, Indian-language voices, the language model and document reading. The API reads `SARVAM_API_KEY` from your environment or from `apps/api/.env` (copy `apps/api/.env.example`). Without a key, typing still works and AI features say clearly that the key is missing.

**Production:** run `npm run build -w @lekhak/web`, then `uv --directory apps/api run uvicorn lekhak_api.main:app --host 0.0.0.0 --port 8787`. The API then serves the built app too. Set `SECURE_COOKIES=true` behind HTTPS and `DATABASE_URL=postgresql://…` for Postgres; SQLite is the default.

**Voice models.** `npm run setup` installs PyTorch, SpeechBrain, Silero VAD and DeepFilterNet. On first start the API downloads about 90 MB of weights into `apps/api/data/models` in the background; `/api/health` shows each model's status. Set `ML_MODELS=` (empty) to run without them.

**Local test account** (exists only in your local `apps/api/data/lekhak.db`): `demo.teacher@lekhak.test` / `lekhak-demo-2026`. Delete `apps/api/data/` to start fresh.

```bash
npm test             # contracts + web (node:test) and API (pytest): 160 tests
npm run typecheck    # TypeScript, including the server-type compatibility check
npm run lint:api     # ruff
npm run gen:api      # regenerate apps/web/src/lib/api-types.ts from FastAPI's OpenAPI schema
npm run vectors -w @lekhak/contracts   # regenerate the cross-language hash test vectors
```

## What a teacher does

1. **Students:** add the class with roll numbers, main language, access needs and a *voice profile* (names and words recognition should favour).
2. **Question papers:** type questions, or upload a PDF or photo. **Sarvam Vision** reads it and the AI splits it into questions with marks. On save, the AI generates subject vocabulary per question to tune speech recognition.
3. **Exams:** choose a paper and rules: duration, extra time, locked screen, strict mode, keyboard fallback, spoken formulas, practice run. Rules can be saved as presets. The exam keeps its own copy of the paper.
4. **Open** the exam and share the join code. The **live view** shows every candidate's progress, time left, witnessed entries and screen exits.
5. **Review:** every sentence is checked against the witness server's copy. Green matches; red means it changed after it was spoken. Click a sentence to hear the student say it. Download the answer sheet as PDF (print) or **Braille (BRF)**.

## What a student does

Join with code and roll number, press **Start** and speak. Hold **Space** (or a USB button or pedal sending F13) for commands, in English or Hindi:
- delete that, undo, new paragraph
- replace X with Y, spell A K B A R
- formula *x squared plus two x equals zero* (read back, then confirm)
- read my answer, read the question, next question, question two
- check words (the AI flags likely mishearings)
- how much time is left, where am I, help
- go to sentence 3, go to paragraph 2, next / previous sentence, read from here, insert after this, move this sentence up / down (Lekhak says where you are after every move)
- speak faster / slower, change voice, be brief / detailed (remembered for the next exam)
- submit, then yes

If a command isn't recognised, the server first matches it by meaning (multilingual-e5-small, so Marathi, Tamil or Bengali commands work without rules), then asks the AI, which also resolves misheard words ("replace **Agba** with Aurangzeb") against the actual answer. It can never add words the student didn't say.

**Two speech engines.** A local Whisper model (`small`, on the server's CPU) double-checks English dictation: words it heard differently from Sarvam are underlined a moment later, without the student asking. If Sarvam can't be reached, the local model transcribes instead and the page says "Offline recognition". Numbers and negatives are read back with emphasis ("can NOT", "15, one five").

**Study mode** (`/study`): dictation for notes and homework, with AI tidying (never in exams), read-aloud, and text or Braille download.

## How integrity works

- Every change becomes a chained, fingerprinted log entry, sent at once to the **witness**. The server stores only fingerprints and stamps each one with its own clock.
- The browser (TypeScript) and the server (Python) fingerprint identically. `packages/contracts/test-vectors.json` is checked by both test suites, including Hindi, combining accents, invisible spaces and Braille.
- Verification replays the **server's** copy and hashes the submitted text. Editing the answer on the laptop and recomputing every local fingerprint still fails. Try it with the **Tamper (demo)** button on `/exam?demo`.
- **The server records what it heard.** `/api/candidate/stt` keeps each clip and its transcript. Every spoken change in the log carries the server's `transcriptId`, and verification checks each sentence's words against the server's transcripts. Each sentence is labelled spoken, voice edit or typed; words the server never heard are flagged.
- **Voice checks (Phase 3).** With the student's consent (a screen shown and read aloud), a 30-second recording gives an encrypted voiceprint; the recording itself isn't kept. Each spoken clip is scored against it (SpeechBrain ECAPA) and for signs of a recording or computer voice (AASIST). Flags appear per sentence in the review and live for the invigilator. They never block the student or fail verification.
- **Signed answer sheets (Phase 6).** The server signs every receipt and, at submit, a seal of the submission (who, when, fingerprints, word counts, never the answers). The printed sheet carries it as a QR code; scanning it opens `/verify`, which checks the signature on the phone, no sign-in needed.
- **Order is witnessed (Phase 4).** Each change also carries a fingerprint of the answer's structure (which sentence is in which paragraph, in which order), and moves are logged. Rearranging genuine sentences on the laptop fails verification.
- Audio clips and transcripts are **encrypted at rest** (AES-256-GCM), as are the answers. Only the owning teacher can play the audio.
- With a locked screen, leaving full screen or switching tabs is written into the chain.
- The AI only ever returns an `EditAction`. Server code checks that replacement words come from the student's own speech, and resolves misheard words by sound against the real answer.

## Layout

| Path | What it is |
| --- | --- |
| `apps/api` | **FastAPI** backend (Python 3.12, uv): SQLAlchemy + Alembic (SQLite or Postgres), routers, services, tests |
| `apps/api/src/lekhak_api/routers` | `auth`, `teacher` (roster, papers, imports, presets, exams, live feed, review), `candidate`, `public` (health, speech, study) |
| `apps/api/src/lekhak_api/services` | `witness`, `hashing`, `ai` (with guards), `sarvam`, `braille`, `store`, `sessions`, `live` |
| `apps/web` | React web app: student exam, teacher console, verification page, study mode |
| `apps/web/src/lib/api-types.ts` | Types generated from the API's OpenAPI schema; `api-compat.ts` fails the type check if they drift |
| `packages/contracts` | Shared TypeScript contracts, browser-side hashing, Braille, and the cross-language test vectors |

## Status

See [`TASKS.md`](TASKS.md). Phases 0–2 and 4–7 are done (except 5.2) and Phase 3 mostly: the FastAPI backend replaces the old Node server, the server attests every transcript, voice checks (voiceprint, anti-spoofing, browser VAD) are in, and students can edit anywhere in the answer by voice with spoken landmarks, with sentence order witnessed. A local speech engine double-checks dictation and keeps it working offline, and printed answer sheets carry a signed QR code anyone can check. Invigilators can pause, give extra time and make spoken announcements; the server submits for candidates whose laptop died; teachers import rosters from CSV, download all results as a ZIP and get AI-suggested marks. The implementation record is in [`docs/implementation/`](docs/implementation/README.md).
