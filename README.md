# Lekhak: voice scribe

Students who can't use a pen write their own exam answers by voice, without a human scribe, and every word is provably theirs.
Teachers run the whole exam: class roster, question papers (typed or scanned), exams with join codes, a live invigilator view, and a verification page with the student's own voice behind every sentence.

**Try it live: [lekhak-scribe.duckdns.org](https://lekhak-scribe.duckdns.org)**
- Teachers: [/teacher](https://lekhak-scribe.duckdns.org/teacher) (sign up, add a class, open an exam)
- Students: [/join](https://lekhak-scribe.duckdns.org/join) with the exam code, or [/lesson](https://lekhak-scribe.duckdns.org/lesson) with a lesson code
- Use Chrome or Edge and allow the microphone.

![A student's exam page: the question, the answer with each sentence saved to the server, and the voice controls](docs/images/student-exam.png)

## Features

- **Write by voice** in Indian languages: dictate, correct, move and read back sentences, formulas and simple diagrams without seeing the screen.
- **Proof of authorship:** the server records what it heard, checks every sentence against it, and signs the answer sheet with a QR code anyone can verify.
- **Exam-day safety:** encrypted copy on the laptop, recordings resent after a network drop, "welcome back" after a reload, extra-time presets.
- **Teacher console:** class roster, typed or scanned papers, live invigilator view, review with the student's audio, AI-suggested marks.
- **Lesson mode:** a teacher shares a lesson with a code; the student listens section by section, moves around by voice, and asks questions answered only from the lesson.
- **Accessibility:** spoken feedback (English, Hindi, Marathi), earcons, high contrast, larger text, screen-reader mode.

![The teacher's review page: a verified answer](docs/images/teacher-review.png)

Build progress lives in [`TASKS.md`](TASKS.md). What still needs a person with a microphone is in the [manual test checklist](docs/manual-testing.md).

## Run it

Needs Node 20+ and [uv](https://docs.astral.sh/uv/) (macOS `brew install uv`; Windows `winget install astral-sh.uv` or `pip install uv`).

```bash
npm run setup        # npm install + Python env for the API (uv sync)
npm run dev          # FastAPI on :8787 + web app on :5173
```

Open http://localhost:5173. API docs: http://localhost:8787/api/docs.

**Online with HTTPS** (the live link): one script on a fresh Ubuntu server, no domain needed. See [docs/deploy-live.md](docs/deploy-live.md). The live link above runs this way on an Oracle Cloud free-tier server.

From a fresh clone: `npm run setup` installs several GB of voice-model libraries, and the first start downloads about 1 GB of model weights. For a quick start without them, run `npm ci` and `uv --directory apps/api sync --no-group ml`, and put `ML_MODELS=` in `apps/api/.env`. (`npm run dev` uses `uv run`, which installs the libraries anyway; the empty `ML_MODELS` stops the weight download.)

**Sarvam key.** All AI runs on Sarvam with one key: speech-to-text, Indian-language voices, the language model and document reading. The API reads `SARVAM_API_KEY` from your environment or from `apps/api/.env` (copy `apps/api/.env.example`). Without a key, typing still works and AI features say clearly that the key is missing.

**Production:** run `npm run build -w @lekhak/web`, then `uv --directory apps/api run uvicorn lekhak_api.main:app --host 0.0.0.0 --port 8787`. The API then serves the built app too. Set `SECURE_COOKIES=true` behind HTTPS and `DATABASE_URL=postgresql://…` for Postgres; SQLite is the default.

**Docker (one command):** it starts without any key or `.env` file (speech, voices and AI then say the key is not set). To turn them on, copy `.env.example` to `.env` and put in your `SARVAM_API_KEY`. Then

```bash
docker compose up --build            # http://localhost:8787 (API + built web app, one container; reads .env or apps/api/.env, not your shell)
```

Everything the server keeps (database, `secret.key`, `signing.key`, audio, model weights) is in the `lekhak-data` volume, so it survives restarts and rebuilds; back it up. The default image is the light one (about 550 MB; Sarvam does the speech). `LEKHAK_ML=1 docker compose up --build` adds the on-device voice models (CPU-only PyTorch, about 2.7–3 GB; choose them with `ML_MODELS`, for example `vad,voiceprint,spoof,whisper`). Behind HTTPS set `SECURE_COOKIES=true`, and set `FORWARDED_ALLOW_IPS` to your reverse proxy's address so rate limits see the real client address. The container runs one API worker (the auto-submit and retention jobs run inside it).

**Administration** (on the server, or `docker compose exec lekhak …`):

```bash
python -m lekhak_api.admin reset-link teacher@school.in --base-url https://your.host   # one-time password reset link (30 min)
python -m lekhak_api.keys status     # which master key protects what
python -m lekhak_api.keys rotate     # new master key; data keys are re-wrapped (stop the API first)
```

**Voice models.** `npm run setup` installs PyTorch, SpeechBrain, Silero VAD, faster-whisper, transformers and pyannote.audio (noise removal, DeepFilterNet, is a separate `uv sync --group denoise`). `uv sync --no-group ml` skips them all (tests use fakes; `npm test`, `test:api` and `lint:api` don't reinstall them). Note `npm run dev` and `npm run gen:api` use `uv run`, which installs the ML group first. On first start the API downloads its model weights into `apps/api/data/models` in the background: about 1 GB (voiceprint 85 MB, anti-spoofing 1 MB, Whisper `small` 464 MB, command matcher 465 MB). With `HF_TOKEN` set (and the model terms accepted on Hugging Face) it also loads second-voice detection (pyannote, small) and IndicConformer for offline Indian languages (2.3 GB, about 2.7 GB of RAM). `/api/health` shows each model's status. Set `ML_MODELS=` (empty) to run without them.

**Local test account** (exists only in your local `apps/api/data/lekhak.db`): `demo.teacher@lekhak.test` / `lekhak-demo-2026`. Delete `apps/api/data/` to start fresh.

```bash
npm test             # contracts, web and kiosk (node:test) and API (pytest): 241 tests
npm run e2e          # Playwright: the full exam in your installed Chrome (run `npm run build -w @lekhak/web` first)
uv --directory apps/api run python -m lekhak_api.loadtest http://127.0.0.1:8799   # 100 candidates at once, on a fresh server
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

Join with code and roll number, press **Start** and speak. Hold **Space** (or a USB button or pedal sending F13) for commands, in English, Hindi or Marathi:
- delete that, undo, new paragraph
- replace X with Y, spell A K B A R
- formula *x squared plus two x equals zero* (read back, then confirm)
- *explore formula*, then *next*, *previous*, *inside*, *out*, *stop*: go through a formula part by part (numerator, denominator, under a root, a power)
- read my answer, read the question, next question, question two
- rewrite sentence 2 (then say the new sentence), skim, read flagged words
- answer B, change to C, which questions are unanswered (multiple choice)
- check words (the AI flags likely mishearings)
- how much time is left, where am I, help
- go to sentence 3, go to paragraph 2, next / previous sentence, read from here, insert after this, move this sentence up / down (Lekhak says where you are after every move)
- speak faster / slower, change voice, be brief / detailed (remembered for the next exam)
- submit, then yes

If a command isn't recognised, the server first matches it by meaning (multilingual-e5-small, so Marathi, Tamil or Bengali commands work without rules), then asks the AI, which also resolves misheard words ("replace **Agba** with Aurangzeb") against the actual answer. It can never add words the student didn't say.

**Two speech engines.** A local Whisper model (`small`, on the server's CPU) double-checks English dictation: words it heard differently from Sarvam are underlined a moment later, without the student asking. If Sarvam can't be reached, the local model transcribes instead and the page says "Offline recognition". Numbers and negatives are read back with emphasis ("can NOT", "15, one five").

After submitting, the student can rate the exam from 1 to 5 and leave a spoken or typed complaint for the teacher. **Your rights** (`/rights`) explains what help a student can ask for in exams, with a request letter to print in English, Hindi or Marathi.

**Study mode** (`/study`): dictation for notes and homework, with AI tidying (never in exams), read-aloud, and text or Braille download.

**Lesson mode** (`/lesson`): the teacher writes or pastes a lesson under **Lessons** (lines starting with `#`, or numbered heading lines like "1. Causes", start sections) and shares it with a code. The student types the code; Lekhak reads the lesson section by section and remembers where they stopped. Hold Space (or the hold button) and say next, previous, repeat, pause, continue, faster, slower, section 2, list the sections, where am I or start again (English, Hindi or Marathi), or ask a question. Answers come only from the lesson: the AI must quote the lesson sentence that answers it, the server checks that sentence is really in the lesson, and otherwise the student hears "This lesson doesn't cover that". "Explain this section more simply" rewrites just that section. The student can **listen in another language**: an English lesson is translated live into Hindi, Marathi or any of the 11 languages (saved after the first time), and questions are asked and answered in that language. The teacher sees the questions asked, without names. Lesson mode is closed while the student is signed in to a running exam.

## How integrity works

- Every change becomes a chained, fingerprinted log entry, sent at once to the **witness**. The witness keeps only fingerprints, each stamped with the server's own clock. (The server also keeps, encrypted, the answer, the audio, the transcripts and the voiceprint; see below.)
- The browser (TypeScript) and the server (Python) fingerprint identically. `packages/contracts/test-vectors.json` is checked by both test suites, including Hindi, combining accents, invisible spaces and Braille.
- Verification replays the **server's** copy and hashes the submitted text. Editing the answer on the laptop and recomputing every local fingerprint still fails. Try it with the **Tamper (demo)** button on `/exam?demo`.
- **The server records what it heard.** `/api/candidate/stt` keeps each clip and its transcript. Every spoken change in the log carries the server's `transcriptId`, and verification checks each sentence's words against the server's transcripts. Each sentence is labelled spoken, voice edit or typed; words the server never heard are flagged.
- **Voice checks (Phase 3).** With the student's consent (a screen shown and read aloud), a 30-second recording gives an encrypted voiceprint; the recording itself isn't kept. Each spoken clip is scored against it (SpeechBrain ECAPA) and for signs of a recording or computer voice (AASIST). Flags appear per sentence in the review and live for the invigilator. They never block the student or fail verification.
- **Signed answer sheets (Phase 6).** The server signs every receipt and, at submit, a seal of the submission (who, when, fingerprints, word counts, never the answers). The printed sheet carries it as a QR code; scanning it opens `/verify`, which checks the signature on the phone, no sign-in needed.
- **Order is witnessed (Phase 4).** Each change also carries a fingerprint of the answer's structure (which sentence is in which paragraph, in which order), and moves are logged. Rearranging genuine sentences on the laptop fails verification.
- Audio clips and transcripts are **encrypted at rest** (AES-256-GCM), as are the answers, each session under **its own data key** wrapped by the master key, so the master key can be rotated without re-encrypting audio (Phase 8). Only the owning teacher can play the audio.
- **Privacy (Phase 8).** Per exam, recordings can be deleted a set number of days after the exam closes (verification doesn't need them); every deletion is logged for the teacher. The exam page's copy in the browser is encrypted. A teacher can export everything held about a student as a ZIP, or delete it all. CSP and other security headers on every response, and a CSRF token on every change.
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

## Known limitations

- **Words while speaking are a preview**: the sentence so far every 2 seconds, then the final words when you pause (true streaming recognition isn't used).
- **Exam box imports are a signed record**, not a full copy: the school server checks every answer against the box's signature, but the box's witness log stays on the box.
- **Lesson mode:** a lesson heard in another language is a machine translation (Sarvam Mayura) and can be wrong; the page says so. Lekhak's own phrases ("Section 2 of 4") are in Hindi or Marathi when listening in those, otherwise English. The AI sometimes misses an answer that is in the lesson (it then says the lesson doesn't cover it); it can't add outside knowledge. No scanning of printed chapters yet.
- **Impaired speech:** the voice profile learns from each student's corrections, but there are no recognition models trained on one student's speech. That is future research.
- **Braille maths** uses the basic Nemeth Code; a braille transcriber should check real sheets.
- **Long spoken formulas are often written wrong by the AI** (the quadratic formula failed in all 13 tries on 30 Nov, in two phrasings and with two prompts; short ones like *v squared equals u squared plus 2 a s* work). The read-back comes from the LaTeX, so the student hears the mistake and says no, but they then can't enter that formula by voice.
- Not yet tested by a person with a real microphone: the microphone check, subject words, resending after a network drop, Hindi and Marathi spoken feedback, the unsure-word tone, a second laptop over HTTPS ([checklist](docs/manual-testing.md)). No tests with blind students yet.
- Spoken editing feedback ("Replaced…", positions, skim) and the AI's feedback are English only; other messages are English, Hindi and Marathi.
- The Your rights page summarises the 2022 and 2025 Government of India guidelines; what applies to competitive exams after 31 Mar 2026 wasn't confirmed, and the 2018 guidelines are linked, not summarised.
- **Study mode is closed only for the browser signed in to the exam.** The same student in another browser or a private window can still open `/study` during the exam; only the locked kiosk (`desktop/kiosk`) blocks it.
- **The questions are hidden on the exam page until Start**, so the paper isn't read before the clock runs. The paper is still sent to the browser when the student joins, so someone using the browser's developer tools could read it early.
- Recordings waiting for the network are held in the open page: reloading or closing it before they are sent loses them (written sentences are kept).
- Space is the command key on the exam page, so buttons there are pressed with Enter.
- Speech, voices and AI need Sarvam and the internet. Without them, typing works, and the local Whisper model can recognise speech.
- AI-suggested marks tend to be low, and are only suggestions. Bulk results export HTML sheets, not PDF.
- One server process; no automated accessibility audit (axe) has been run.

## Status

See [`TASKS.md`](TASKS.md). Phases 0–10 are done, including second-voice detection (3.6) and offline Indian-language recognition with IndicConformer (5.2), plus the audit fixes (groups A–C), the survey features (S1–S3, S5–S7, S10–S13), words while speaking (B4, a preview rather than true streaming), the offline exam box (B8), learning from corrections (C9; models trained on one student's speech stay research), and a redesigned interface. Phase 3's noise removal (3.3) failed its A/B test and is off; 3.7 and 9.5 still need a real-microphone test. In short: the FastAPI backend replaces the old Node server, the server attests every transcript, voice checks (voiceprint, anti-spoofing, browser VAD) are in, and students can edit anywhere in the answer by voice with spoken landmarks, with sentence order witnessed. A local speech engine double-checks dictation and keeps it working offline, and printed answer sheets carry a signed QR code anyone can check. Invigilators can pause, give extra time and make spoken announcements; the server submits for candidates whose laptop died; teachers import rosters from CSV, download all results as a ZIP and get AI-suggested marks. Recordings can expire per exam, each session has its own encryption key, the browser's copy is encrypted, passwords are reset by admin links, and a student's data can be exported or deleted on request. It runs in Docker with one command. Practice papers talk students through every command, students can build simple labelled diagrams by voice, and an Electron kiosk (`desktop/kiosk`) locks an exam laptop to Lekhak. It has a browser test of the whole exam, handled 100 students writing at once, and works with NVDA (choose "Speech: my screen reader"). The demo is in [`docs/demo-script.md`](docs/demo-script.md). The implementation record is in [`docs/implementation/`](docs/implementation/README.md).
