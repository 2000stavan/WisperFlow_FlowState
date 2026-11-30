# Architecture (as of Phase 10, 29 Nov 2026)

## What the product is

Lekhak ("Every word, yours") is a voice scribe for exams. Students who can't use a pen speak their answers, edit by voice and submit without a human scribe. Every change is fingerprinted and sent to a witness server as it happens, so a teacher can prove the submitted answer is exactly what the student said.

## Components

| Part | Path | Stack |
| --- | --- | --- |
| API | `apps/api` | FastAPI on Python 3.12 (uv), SQLAlchemy 2 async, Alembic, pydantic v2, httpx, cryptography, sse-starlette; ML: PyTorch, SpeechBrain, Silero VAD, AASIST, DeepFilterNet, faster-whisper, transformers (multilingual-e5-small) |
| Web app | `apps/web` | React 18, TypeScript, Vite 5, react-router-dom, KaTeX, idb-keyval, onnxruntime-web (Silero VAD) |
| Kiosk | `desktop/kiosk` | Electron shell (outside the workspaces), `policy.cjs` rules tested with node |
| Contracts | `packages/contracts` | TypeScript zod contracts, browser-side hashing, Braille, cross-language test vectors |

Monorepo with npm workspaces. `npm run dev` runs the API on `:8787` and Vite on `:5173` (Vite proxies `/api`). In production the API also serves the built web app with an SPA fallback (GET and HEAD). `docker compose up --build` builds one image (web build stage + API with CPU-only PyTorch) and keeps everything the server writes in the `lekhak-data` volume at `/data`.

### API source layout (`apps/api/src/lekhak_api`)

| File / folder | Role |
| --- | --- |
| `config.py` | Settings (pydantic-settings, `apps/api/.env`). Master key from `APP_SECRET` (malformed = start-up error) or generated once into `data/secret.key`; retired keys from `APP_SECRET_PREVIOUS` and `data/retired-keys/` (private to the server user: mode 600, or an `icacls` owner-only ACL on Windows, via `write_private`). Database defaults to `sqlite:///data/lekhak.db`. |
| `db.py` | Async engine (SQLite pragmas), session factory, Alembic upgrade at start-up |
| `models.py` | SQLAlchemy tables (below) |
| `schemas.py` | Pydantic versions of every contract, camelCase aliases |
| `security.py` | AES-256-GCM (with a session's or student's data key, or legacy raw key), scrypt passwords, tokens stored as SHA-256, join codes |
| `middleware.py` | Security headers (CSP, nosniff, frame denial, referrer, COOP, Permissions-Policy, HSTS over HTTPS) and the double-submit CSRF check |
| `loadtest.py` | `python -m lekhak_api.loadtest`: the 100-candidate load test (Phase 10) |
| `livetest.py` | `python -m lekhak_api.livetest export.zip reference.txt`: live-mic word error rate and voice flags (Phase 9.5) |
| `keys.py`, `admin.py` | Command line: `python -m lekhak_api.keys status / rotate / rewrap`, `python -m lekhak_api.admin reset-link` |
| `deps.py` | App state, auth dependencies, `ApiError`, rate limits, cookie names |
| `main.py` | `create_app(settings, sarvam=None)`, lifespan, error handlers, routers, SPA fallback |
| `routers/` | `auth`, `teacher`, `candidate`, `public` |
| `services/` | `witness`, `attest` (were the words heard?), `asr` (two engines: disagreements, hints, offline), `voice` (consent, voiceprints, voice flags, second voice), `hashing`, `signing` (Ed25519 key, receipts, seals), `seals` (seal at submit, public check), `timing` (pause, extra time), `submission` (shared submit, auto-submit loop), `keys` (keyring, data keys, vault), `retention` (audio retention job), `student_data` (export and delete), `roster` (CSV import), `results` (export ZIP), `ai`, `sarvam`, `braille`, `store`, `sessions`, `live`, `files` |
| `migrations/` | Alembic; `0001_initial_schema`, `0002_transcripts`, `0003_voice_checks`, `0004_speech_settings`, `0005_local_recognition`, `0006_signed_submissions`, `0007_invigilator_tools`, `0008_privacy`, `0009_joins` (join count; second-voice seconds) |
| `ml/` | `manager` (background loading, status, thread pool), `vad`, `voiceprint` (ECAPA), `spoof` + `aasist_net` (AASIST), `denoise` (DeepFilterNet), `whisper` (local speech-to-text), `indic` (IndicConformer, offline Indian languages), `diarize` (pyannote second-voice detection), `commands` (e5 command matching), `audio` |

### Web source layout (`apps/web/src`)

| Path | Role |
| --- | --- |
| `pages/Landing.tsx`, `Join.tsx`, `Exam.tsx`, `VoiceSetup.tsx`, `Study.tsx` | Student-facing pages (`VoiceSetup`: consent and voiceprint recording) |
| `pages/Verify.tsx` | Public check of a printed answer sheet's QR code |
| `components/Qr.tsx` | QR code as SVG (`qrcode-generator`) |
| `pages/teacher/` | Auth, Dashboard, Students, Papers, PaperEditor, Exams, ExamNew, ExamLive, Review |
| `exam/controller.ts` | Exam session controller (speech → commands → model → log) |
| `exam/model.ts` | Answer document editor model, with a cursor per question and spoken landmarks |
| `exam/parser.ts` | Rule-based command parser (English and Hindi) |
| `exam/practice.ts` | Guided practice exercises (Phase 9) |
| `exam/diagram.ts`, `components/DiagramView.tsx` | Voice-built diagrams: Mermaid flowchart text, commands, SVG preview (Phase 9) |
| `lib/audio/` | Mic capture, Silero VAD segmenter (`silero.ts`, falls back to the volume segmenter), enrolment recording, WAV encoding |
| `lib/integrity.ts` | Hash-chained log, sync to the witness |
| `lib/speech.ts` | STT/TTS calls; applies the student's pace and voice |
| `lib/api.ts` | API client |
| `lib/api-types.ts`, `openapi.json` | Generated from FastAPI's OpenAPI schema (`npm run gen:api`) |
| `lib/api-compat.ts` | Compile-time check that server types fit the contract types |

## API endpoints

**Auth** (`/api/auth`): `POST /signup`, `POST /login`, `POST /logout`, `GET /me`, `POST /reset` (one-time admin link, Phase 8)

**Teacher** (`/api/teacher`, teacher cookie):
- Students: `GET /students`, `POST /students`, `PUT /students/{id}`, `DELETE /students/{id}`
- Papers: `GET /papers`, `GET /papers/{id}`, `POST /papers`, `PUT /papers/{id}`, `DELETE /papers/{id}`, `POST /papers/{id}/terms` (regenerate vocabulary)
- Import: `POST /papers/import` (PDF/image upload, background job), `GET /imports/{id}` (poll)
- Rule presets: `GET /profiles`, `POST /profiles`, `DELETE /profiles/{id}`
- Exams: `GET /exams`, `POST /exams`, `GET /exams/{id}`, `POST /exams/{id}/status`, `DELETE /exams/{id}`, `GET /exams/{id}/candidates`, `GET /exams/{id}/live` (SSE)
- Review: `GET /sessions/{id}`, `GET /sessions/{id}/audio/{audioHash}`, `GET /sessions/{id}/braille`
- Invigilator (Phase 7): `POST /sessions/{id}/timer` (pause, resume, extend), `POST /exams/{id}/announcements`, `GET /exams/{id}/announcements`, `GET /exams/{id}/export` (ZIP)
- Privacy (Phase 8): `PUT /exams/{id}/retention`, `GET /deletions`, `GET /students/{id}/export` (ZIP); `DELETE /students/{id}` also removes audio files and is logged; `GET /sessions/{id}/audio/{hash}` answers 410 after retention deletion
- Exam box (B8): `GET /exams/{id}/box-export` (signed results for the school server), `POST /box-imports` (checks every seal), `GET /box-imports`, `GET /box-imports/{id}`
- Roster and marking (Phase 7): `POST /students/import` (CSV preview / commit), `PUT /exams/{id}/rubric`, `POST /sessions/{id}/marking/suggest`, `PUT /sessions/{id}/marks`

**Candidate** (`/api/candidate`, candidate cookie): `POST /join`, `GET /session`, `POST /leave`, `POST /log`, `POST /audio`, `POST /snapshot`, `POST /submit`, `GET /pulse` (clock, pause, new announcements; polled every 5 s), `POST /stt` (stores the clip and transcript, returns `transcriptId`; falls back to the local engine when Sarvam fails), `GET /stt/{id}/second-opinion` (words the local engine heard differently), `POST /ai/command`, `POST /ai/formula` (takes `transcriptId`), `POST /ai/unsure`, `POST /voice/consent`, `POST /voice/enrol`, `POST /voice/settings` (pace, speaker, verbosity), `POST /start` (starts the clock, B2), `POST /voice/phrase` (subject words, C6), `POST /feedback` (rating and complaint after submitting, survey S10), `POST /voice/learn` (a corrected word joins the voice profile, C9), `POST /stt/preview` (words while speaking, shown only, B4)

**Public** (`/api`): `GET /health` (includes each model's status), `POST /speech` (TTS with pace and speaker; disk cache keyed by model, speaker, pace, language and text), `POST /study/stt`, `POST /study/cleanup`, `GET /lesson/{code}` and `POST /lesson/{code}/ask` (lesson mode; closed to a student in a running exam), `GET /public-key` (Ed25519 key that signs receipts and answer sheets), `POST /verify-seal` (is a printed code genuine and on record?)

Errors are always `{ "error": "..." }`. Validation errors are 400 with `field: message`. Rate limits apply to login, signup, join, reset, AI, speech and study, keyed on the connection's address (uvicorn `--proxy-headers` with `FORWARDED_ALLOW_IPS` behind a proxy). Every POST/PUT/PATCH/DELETE with a sign-in cookie needs `X-CSRF-Token` equal to the `lekhak_csrf` cookie (login, sign-up, join and reset exempt).

## Database tables

`lessons` (a teacher's lesson text and its share code) and `lesson_questions` (questions asked about it, with no student, device or address), `teachers`, `auth_tokens`, `students` (unique roll number per teacher via `roll_number_key`), `papers`, `paper_imports`, `rule_profiles`, `exams` (holds `paper_snapshot`, a copy of the paper at creation, and `rubric`), `exam_sessions` (with `sealed`: the signed submission; `paused_at`, `timer_log`, `submitted_by`, `marks`; `feedback_rating`, encrypted `feedback_enc`, `feedback_at` after submitting, survey S10), `announcements`, `log_entries` (primary key `session_id + seq`), `box_imports` (exam-box results, encrypted, B8), `audio_clips` (with `deleted_at` after retention), `deletion_log` (what was deleted, when, why: no content), `transcripts` (what the server heard: kind, audio fingerprint, encrypted text, source transcript for formulas, clip seconds, voice similarity, spoof score, the engine that heard it, and the local engine's encrypted second opinion). Students also hold voice consent (answer, time, wording version), an encrypted voiceprint, and speech settings (`tts_pace`, `tts_speaker`, `verbosity`). Sessions and students each hold a wrapped `data_key`; exams hold `audio_retention_days` and `closed_at`.

SQLite by default; Postgres via `DATABASE_URL` (migration verified on Postgres 18.3). On SQLite the busy write paths (witness, autosave, join, transcripts, submit) call `Store.write_lock()`, so concurrent writers wait for the lock instead of failing (found by the load test).

## Integrity design

- Every change in the editor becomes a **LogEntry**: `sessionId, seq, op, sentenceId, textHash, audioHash, source, detail, clientTime, prevHash, entryHash`, plus `transcriptId` for spoken changes and `layoutHash` for structural changes (each hashed only when present).
- `entryHash = sha256(canonicalJson(entry without entryHash))`, and `prevHash` links to the previous entry, forming a chain.
- Text is normalised (NFC, single spaces, trimmed) before hashing. Canonical JSON uses sorted keys and the same number/escape formatting as JS `JSON.stringify`.
- TypeScript and Python must hash identically. `packages/contracts/test-vectors.json` (English, Hindi, combining accents, NBSP/ideographic/BOM spaces, control characters, U+2028/9, Braille) is checked by both test suites.
- Each entry is sent to the **witness** at once. The witness appends inside one transaction (seq and prevHash checks, idempotent retries, deadline grace, nothing after submit), stamps server time, and uses a per-session lock plus the primary key as a guard.
- **Verification replays the server's copy only** and compares it with the submitted text. Editing the answer locally, even with every local hash recomputed, shows up as a mismatch. Demo: the Tamper button on `/exam?demo`.
- Audio clips are fingerprint-checked on upload. Audio and answers are encrypted at rest with AES-256-GCM. Only the owning teacher can play audio.
- With a locked screen, leaving full screen or switching tabs is written into the chain.

- **Server-attested transcription (Phase 2).** `/stt` records what the server heard. Spoken log entries must carry a `transcriptId` for this session and this audio, or the witness refuses them. Verification gives each sentence an **origin** (spoken / voice edit / typed) and marks it `unattested` if its words aren't in the server's transcripts of its own history, or if it was typed where the keyboard isn't allowed. Formulas must be exactly the LaTeX the server produced. Details: [03-phase-2-attested-transcription.md](03-phase-2-attested-transcription.md).

- **Voice checks (Phase 3).** With the student's consent, a 30-second enrolment gives an encrypted ECAPA voiceprint. Every clip is scored during transcription: similarity to the voiceprint (flag "check voice" below 0.30) and AASIST spoof probability (flag "possible recording" at 0.90 or above). Flags show per sentence in the review and as a live count for the invigilator. They **never** change verification. Details and measurements: [04-phase-3-ml-models.md](04-phase-3-ml-models.md).

- **Order witnessing (Phase 4).** Every `insert`, `replace`, `delete` and the new `move` op carries `layoutHash`: the hash of the answer's structure after the change (per question, its non-empty paragraphs as lists of sentence ids). `move` logs a change of order with no change of words (no `textHash`, no attestation needed). The witness refuses structural entries without a layout. Verification compares the submitted document's layout with the latest witnessed one: `layout` is `ok`, `modified` (verification fails) or `unchecked` (chains from before Phase 4, which still verify). Details: [05-phase-4-voice-cursor.md](05-phase-4-voice-cursor.md).

- **Two speech engines (Phase 5).** The local Whisper engine hears English dictation alongside Sarvam; words it heard differently are underlined after the reply, never delaying it. When Sarvam fails, the local engine's words are the transcript (`provider = local:…`), recorded and attested like any other. Commands are matched by meaning (e5) before the language model. Details: [06-phase-5-local-asr.md](06-phase-5-local-asr.md).

- **Signatures (Phase 6).** An Ed25519 key, made on first start (`data/signing.key`), signs every witness receipt and, at submit, a seal of the submission: exam, roll number, time, document hash, chain head, entry count and words per question, never answer text. The printed sheet carries the seal as a QR code linking to `/verify#payload`; the page checks the signature in the browser with the public key and asks the server whether the seal is the one on record. Details: [07-phase-6-signed-receipts.md](07-phase-6-signed-receipts.md).

- **Invigilator actions (Phase 7).** Pause, resume, extra time and announcements reach the candidate's page through `/pulse` and are logged by it as `event` entries (`paused`, `resumed`, `extra_time:N`, `announcement:ID`), so the chain shows when the student was told. While paused, the witness accepts only `event` entries. The server submits sessions past deadline + 2 min grace from the last autosave, through the same `finalise` as a normal submit. Details: [08-phase-7-invigilator-tools.md](08-phase-7-invigilator-tools.md).

- **Diagrams (Phase 9).** A sentence of kind `diagram` holds a one-line Mermaid flowchart built by voice; its log entries carry detail `diagram`. Verification accepts only the editor's exact shape and checks every box and arrow label against that sentence's own command transcripts (`services/diagram.py`).

- **Privacy (Phase 8). Envelope encryption: each session's answer, transcripts and audio are encrypted with its own data key (`LKD2` format); data keys are wrapped by the master key (`LKW1`, with the row id as associated data); data from before Phase 8 still reads. Rotation re-wraps data keys only. Audio can expire per exam after closing; deletions are logged; the browser's IndexedDB copy is AES-GCM under a per-session key derived from the data key. Details: [09-phase-8-privacy.md](09-phase-8-privacy.md).

## AI (all Sarvam, one key)

| Use | Model / endpoint |
| --- | --- |
| Speech-to-text | `saaras:v4`, modes verbatim/transcribe, `keyterms`, word timestamps (no confidence scores) |
| Text-to-speech | `bulbul:v3`, speaker `shubh` by default (37 voices, student's choice), pace 0.5–2.0, mp3 |
| Language model | `sarvam-105b` via `/v2/chat/completions`, strict `json_schema`, `reasoning_effort: low` |
| Document reading | `/doc-ai/v1/job/parse`, then poll status, then results |
| Local (no network) | faster-whisper `small` (second opinion on English dictation; all speech-to-text when Sarvam fails), multilingual-e5-small (commands by meaning) |

AI is used for: command interpretation fallback, formula to LaTeX, unsure-word checks, per-question vocabulary, paper structuring after import, study-mode cleanup (never in exams), lesson answers (only from the lesson: the model quotes the answering sentence and the server checks it is in the lesson, else a fixed "not covered" reply; one retry shown the lesson sentences that share the question's key words).

### Guards around the AI

The AI only ever returns an `EditAction`; code decides whether to apply it.

- `comes_from_speech`: replacement words must be within edit distance `max(1, floor(len × 0.34))` of what the student said, so the AI cannot add words.
- `sound_key` / `closest_phrase`: resolve a misheard target by sound against the real answer ("replace Agba with Aurangzeb" finds "Akbar").
- `repair_latex`: restores backslash sequences that JSON turned into control characters (`\r`, `\t`, `\f`, `\b`, `\v`, `\n`).
- `clean_question_text`: tidies questions from scanned papers.
- Vocabulary generation is retried once if the model returns an empty list.

## Student features

Join with code and roll number; hold Space (or a USB button/pedal sending F13) for commands, in English and Hindi: delete that, undo, new paragraph, replace X with Y, spell letter by letter, read my answer/question, next question, question N, formula (read back, then confirm), check words, time left, where am I, help, submit then yes. Hindi and mixed answers; rendered formulas; autosave and recovery; server timer; cursor editing (go to sentence / paragraph N, start, end, next, previous; read from here; insert after this; move this sentence up / down; delete or read sentence / paragraph N) with spoken landmarks; rewrite sentence N, read flagged words, skim (survey S2, S3); a rating and complaint after submitting (S10); the Your rights page at `/rights` (S5); voice settings (speak faster / slower, change voice, be brief / detailed), saved per student; study mode at `/study`; larger text, high contrast, light/dark theme.

## Teacher features

Accounts; roster with roll number, language, access needs and voice profile; papers typed or scanned (Sarvam Vision + AI structuring); AI vocabulary per question; exams with join codes and rules (duration, extra time, locked screen, strict mode, keyboard fallback, spoken formulas, practice mode) and reusable presets; live SSE view (progress, time left, witnessed entries, screen exits, ping every 15 s); review with per-sentence verification (green/red), audio playback, PDF and Braille (BRF) download, and the student's feedback (S10); a sample mock exam and the invigilator guide at `/teacher/guide` (S6).

## Tests and checks

| Command | What |
| --- | --- |
| `npm test` | 289 tests: API pytest 212, contracts 14, web 60, kiosk 3 |
| `npm run e2e` | Playwright, 3 browser tests (the full exam with feedback, eyes-free editing, CSRF) in the installed Chrome, plus an NVDA walk-through skipped without NVDA (build the web app first) |
| `python -m lekhak_api.loadtest URL` | N candidates join, write, sync and submit at once; latency per request type |
| `npm run typecheck` | TypeScript including `api-compat.ts` |
| `npm run lint:api` | ruff |
| `npm run gen:api` | Regenerate web types from OpenAPI |
| `npm run vectors -w @lekhak/contracts` | Regenerate the hash test vectors |

API tests use `FakeSarvam` (no network) and a real lifespan through `httpx.ASGITransport`.
