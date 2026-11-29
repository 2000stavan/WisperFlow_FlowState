# Lekhak: build tasks

The working checklist for moving the backend to **FastAPI (Python)** and adding the planned improvements.

**How we use this file**

- Work top to bottom. Finish and check one phase before starting the next, because later phases depend on earlier ones.
- Tick a box (`- [x]`) only when its **Done when** line is true *and* verified (a test passes, or it was tried in the browser).
- Each phase ends with a **Phase check**. Run it before moving on.
- If a task changes scope, edit it here first, then build.

**Already working (current Node backend, to be replaced):** teacher accounts, roster, papers with Sarvam Vision import, exams and rules, live view, witness and verification, encrypted answers and audio, Sarvam STT/TTS/LLM, AI command fallback with sound-alike matching, spoken formulas, Braille, study mode. All of it must keep working after the move (Phase 1).

---

## Decisions needed before Phase 3 (answer in chat)

- [x] **Hugging Face token:** pyannote speaker diarization (second-voice detection) is a gated model. Someone must accept its terms on huggingface.co and add `HF_TOKEN` to `.env`. Without it, task 3.6 is skipped (it was skipped in Phase 3; can be done later). Done 29 Nov 2026: token added (read access) with the terms of pyannote/speaker-diarization-3.1, pyannote/segmentation-3.0 and IndicConformer accepted; 3.6 and 5.2 built.
- [x] **Password reset email:** which email service (e.g. Resend, SendGrid, Gmail SMTP)? Without one, task 8.4 uses admin-issued reset links instead. Decided 29 Nov 2026: admin-issued links, no email service.
- [ ] **Model sizes:** default is CPU-friendly sizes for the M4 Mac (`large-v3-turbo` for Whisper). Confirm, or choose smaller models for older school laptops.

---

## Phase 0 — Python project setup

- [x] **0.1 Toolchain.** Install `uv`; pin Python **3.12** for the API (several ML libraries lag on 3.13).
  Done when: `uv run python --version` prints 3.12.x inside `apps/api`.
- [x] **0.2 Project layout.** Create `apps/api` with `pyproject.toml`, `src/lekhak_api/` (`main.py`, `config.py`, `db.py`, `models.py`, `schemas.py`, `security.py`, `routers/`, `services/`, `ml/`) and `tests/`.
  Done when: `uv run uvicorn lekhak_api.main:app` serves `GET /api/health`.
- [x] **0.3 Dependencies.** fastapi, uvicorn, pydantic v2, pydantic-settings, SQLAlchemy 2 + Alembic, httpx, cryptography, sse-starlette, python-multipart, pytest, pytest-asyncio.
  Done when: `uv sync` succeeds from a clean clone.
- [x] **0.4 Dev scripts.** Root `npm run dev` starts the FastAPI server and the Vite web app together; `.claude/launch.json` updated.
  Done when: one command starts both, and the web app reaches `/api/health` through the Vite proxy.

**Phase check:** fresh clone → `npm run setup` (npm install + uv sync) + `npm run dev` works. ✅ Passed 28 Nov 2026: clean copy, FastAPI health reached through the Vite proxy, Sarvam key detected.

---

## Phase 1 — FastAPI backend with full feature parity

### 1A. Contracts and hashing (must match the browser exactly)

- [x] **1.1 Pydantic schemas** for every contract and API body: TranscriptEvent, EditAction, AnswerDocument, LogEntry, WitnessReceipt, VerifyRequest/Result, Teacher, Student, Paper, PaperImport, Exam, ExamRules, RulesProfile, CandidateSession, CandidateStatus, LiveMessage, SessionReview, and the AI request/response types.
  Done when: each matches the TypeScript contract field for field (same names, nullability and enums).
- [x] **1.2 Hashing in Python.** `normalize_text` (NFC, single spaces, trim), `canonical_json` (sorted keys, same number and escape formatting as JS `JSON.stringify`), `sha256_hex`, `compute_entry_hash`, `check_chain`, `replay_text_hashes`.
  Done when: task 1.3 passes.
- [x] **1.3 Cross-language test vectors.** A shared `packages/contracts/test-vectors.json`: texts (English, Hindi, combining accents, extra spaces) and log entries with their expected hashes. Both the TS test and the Python test read it.
  Done when: TS and Python produce identical hashes for every vector. **Blocker for everything else:** if hashes differ, verification breaks.
- [x] **1.4 Generated frontend types.** Generate TypeScript types from FastAPI's OpenAPI schema (`openapi-typescript`); the web app uses them for API calls. Keep `packages/contracts` only for browser-side hashing, the model and Braille.
  Done when: `npm run gen:api` regenerates types and the web app type-checks.

### 1B. Core server

- [x] **1.5 Config** with pydantic-settings: `.env`, data directory, auto-generated encryption key (`data/secret.key`, mode 600), Sarvam settings, cookie security, CORS off (same origin).
  Done when: the server starts with no `.env` and creates the key once.
- [x] **1.6 Database.** SQLAlchemy models for teachers, auth tokens, students, papers, paper imports, rule presets, exams, exam sessions, log entries, audio clips. Alembic migration `0001`. SQLite by default; Postgres via `DATABASE_URL`.
  Done when: `alembic upgrade head` creates the schema on SQLite and on Postgres.
- [x] **1.7 Security.** AES-256-GCM encrypt/decrypt (`cryptography`), scrypt password hashing, random tokens stored as SHA-256 hashes, join codes without look-alike characters.
  Done when: unit tests cover a round trip and a wrong password.
- [x] **1.8 Auth.** httpOnly cookie sessions for teachers (14 days) and candidates (24 hours); FastAPI dependencies `current_teacher` and `current_candidate`.
  Done when: protected routes return 401 without a cookie.
- [x] **1.9 Error handling.** Validation errors → 400 `{error}`; domain errors → their status; Sarvam errors → mapped status; 500 hides internals.
  Done when: the web app shows the same error messages as today.
- [x] **1.10 Rate limiting** for login, signup, join, AI, speech and study (in memory now; Redis-ready interface).
  Done when: the 31st login in a minute returns 429.

### 1C. Endpoints (same paths, so the frontend barely changes)

- [x] **1.11 Auth:** signup, login, logout, me.
- [x] **1.12 Students:** list, create, update, delete (roll numbers unique per teacher).
- [x] **1.13 Papers:** list, get, create, update, delete, regenerate vocabulary; AI vocabulary on save.
- [x] **1.14 Paper import:** upload PDF or image → background task (Sarvam Vision → AI structuring → question cleanup) → poll.
- [x] **1.15 Rule presets:** list, create, delete.
- [x] **1.16 Exams:** list with counts, create (paper snapshot), get, open/close, delete, candidate list.
- [x] **1.17 Live feed:** SSE with snapshot, candidate updates and a ping every 15 s.
- [x] **1.18 Review:** session review with fresh verification, encrypted audio playback, Braille (BRF) download.
- [x] **1.19 Candidates:** join, session, leave, log append (witness), audio upload with fingerprint check, snapshot, submit.
- [x] **1.20 Speech and AI:** candidate STT, AI command, formula, unsure words; `/api/speech` with disk cache; study STT and cleanup.
- [x] **1.21 Serve the built web app** in production, with an SPA fallback.
  Done when (1.11–1.21): every endpoint the web app calls exists with the same request and response shape.

### 1D. Services

- [x] **1.22 Witness service:** append in one DB transaction (seq and prevHash checks, idempotent retries, deadline grace, no entries after submit); verify against the server copy only.
- [x] **1.23 Sarvam client** (async httpx): STT `saaras:v4` with keyterms and word timestamps, TTS `bulbul`, chat with JSON schema and a retry, Document AI job and polling.
- [x] **1.24 AI service port** with every guard: command interpretation, `comes_from_speech`, `sound_key`, `closest_phrase`, `repair_latex`, `clean_question_text`, formula, unsure words, vocabulary, paper structuring, study cleanup.
- [x] **1.25 Braille port:** UEB grade 1 + Bharati Braille + BRF layout, verified against the TS output for the same text.

### 1E. Tests and switch-over

- [x] **1.26 Port all server tests to pytest:** full exam with audio playback, tamper caught at submit, teacher isolation, password checks, audio fingerprint check, AI guards (Agba → Akbar, invented words refused), scanned import.
  Done when: `uv run pytest` passes.
- [x] **1.27 Browser run-through** of the full flow (sign up → student → paper → exam → join → write → misheard replace → formula → tamper → submit → review).
  Done when: the result matches today's Node version.
- [x] **1.28 Remove `apps/server`** (Node), update README, root scripts and CI.
  Done when: the repo has a single backend.

**Phase check:** all pytest and web tests pass; the full browser flow works; nothing calls the old server. ✅ Passed 28 Nov 2026: 68 tests (pytest 52, contracts 9, web 7); full browser run on FastAPI matched the Node version (misheard "Agba" → Aurangzeb via AI, Hindi answer, formula, tamper caught as Mismatch, red sentence in review).

Notes from Phase 1:
- 1.3 vectors cover Hindi, combining accents, NBSP/ideographic/BOM spaces, control characters, U+2028/9 and Braille; Python matched all on the first run.
- 1.6 migration verified on SQLite and on a local Postgres 18.
- Found and fixed during the run-through: Python's email validator rejected `.test` domains (now the same pattern as the web contract); the AI sometimes returned an empty vocabulary list (now retried once).
- 1.28: no CI existed to update; old Node dev data moved out of the repo, source recoverable from commit 7e363fa.

---

## Phase 2 — Close the integrity hole: server-attested transcription

Today the browser decides which text goes with which audio. A modified browser could log words that were never spoken.

- [x] **2.1** The STT endpoint stores each transcript (encrypted) with its audio fingerprint and the clip itself, and returns a server-issued `transcriptId`.
- [x] **2.2** Log entries carry `transcriptId` (contract change on both sides; test vectors regenerated).
- [x] **2.3** Verification checks each inserted sentence came from an attested transcript. Replace, spell and formula edits must come from an attested command transcript. Typed text is labelled "typed".
- [x] **2.4** The review page shows a per-sentence origin: spoken / edited by voice command / typed.
- [x] **2.5** Test: a forged sentence with real audio but invented text is flagged.
  Done when: the new test passes and the honest flow still verifies.

**Phase check:** tamper test and forged-transcript test are both caught; the honest exam verifies. ✅ Passed 28 Nov 2026: 80 tests (pytest 64, contracts 9, web 7); live run with real Sarvam speech (TTS → STT): honest dictation "spoken", "replace weak with feeble" "voice edit", forged sentence "unattested", typed sentence "typed", a spoken entry without a transcript refused; browser exam with the tamper demo still caught as "modified".

Notes from Phase 2:
- 2.1: the id is not signed. The server looks it up in its own table, scoped to the session, which is stronger than a signature (it also gives the server the words). `/api/candidate/stt` now stores the clip too, so the browser no longer uploads audio separately.
- 2.2: `transcriptId` is left out of the fingerprint when absent, so chains written before Phase 2 still verify. The witness refuses a spoken insert/replace with no `transcriptId`, one from another session or other audio, and a dictation transcript used as a command (or the reverse).
- 2.3: a sentence dictated in one go must be a contiguous run of the transcript's words; after voice edits, its words must all come from the transcripts in its own history (spelled letters count as a word); a formula must be exactly the LaTeX the server produced from the command, and `/ai/formula` refuses maths words that weren't said. Typed text is attested only where the exam allows the keyboard. Comparison ignores case and punctuation, including strict-mode spoken punctuation.
- Limits: this proves the words were heard by the server, not who said them (Phase 3: voiceprint, anti-spoofing). Words reordered across several voice edits of one sentence aren't caught, only words that were never said.
- Seen, not changed: the review page re-verifies without the device's chain, so "the device's log differs from entry N" only shows from the check made at submit time until the teacher opens the review.

---

## Phase 3 — ML models (inside the FastAPI app)

- [x] **3.1 Model manager.** Lazy download and load at startup, a `ml/` folder per model, health shows which models are loaded; heavy inference runs in a thread pool so requests don't block.
- [x] **3.2 Silero VAD in the browser** (Silero v5 ONNX from `@ricky0123/vad-web`, run with `onnxruntime-web`) replaces the volume-based filter, with the same segment interface.
  Done when: a fan or keyboard noise produces no segments; speech still does.
- [ ] **3.3 Noise removal** (DeepFilterNet) applied to audio before STT, behind a setting.
  Done when: a noisy clip transcribes better than without it (manual A/B on 5 clips).
- [x] **3.4 Consent screen** (required before any voiceprint): the student hears and accepts what is recorded, why, and when it is deleted; consent stored with a timestamp.
- [x] **3.5 Voiceprint enrolment and checks** (SpeechBrain ECAPA `speechbrain/spkrec-ecapa-voxceleb`): a 30-second enrolment at the first exam; each sentence's audio scored against it.
  Done when: the review page shows "voice matches" or "check voice" per sentence. A mismatch only flags, never blocks.
- [x] **3.6 Second-voice detection** (pyannote speaker diarization; needs `HF_TOKEN`): flags clips where two speakers are present.
- [ ] **3.7 Anti-spoofing** (AASIST, pretrained on ASVspoof 2019): flags recorded or AI-generated audio.
  Done when: playing a TTS clip into the mic is flagged in review.
- [x] **3.8 Invigilator view** shows voice warnings live (the count per candidate).

**Phase check:** a demo run where an honest student is green, and a replayed or TTS clip is flagged. ⚠️ Partly passed 28 Nov 2026: live run with real Sarvam STT and the real models, using real recordings (Mini LibriSpeech) and TTS: the enrolled student matched (0.65, 0.40), another person was "check voice" (0.01), Sarvam and macOS TTS clips were "check voice" and "possible recording" (0.999, 1.0); the invigilator view showed 3 voice warnings; verification stayed green. Not yet done with a live microphone or a TTS clip played through a speaker.

Notes from Phase 3:
- 3.1: `ml/manager.py` loads models in the background at start-up and reports `disabled / unavailable / loading / ready / failed` per model in `/api/health`; inference runs in a two-thread pool. Weights live in `data/models/<name>` (ECAPA from Hugging Face, AASIST from GitHub with a SHA-256 check, Silero inside its pip package). The `ml` dependency group installs by default; with `ML_MODELS=` empty the app runs without them. `numpy` is held at 1.26 because DeepFilterNet requires numpy < 2.
- 3.2: tested in the browser on generated sounds. Old volume filter: a fan switching on sent a 10.4 s segment and chair scrapes sent 2; Silero sent nothing for fan, chair or fast typing, and passed speech alone and over a fan. The speech segment transcribed exactly like the whole clip (no clipped words). Falls back to the volume filter if the model can't load. Not yet tried with a live microphone.
- 3.3: built (`NOISE_REMOVAL=true`, off by default) but **the Done-when failed**. A/B on 5 real recordings with Sarvam: fan at 0 dB 3.7% → 3.7% word errors, babble at 5 dB 5.3% → 7.9%, fan at −10 dB 5.1% → 5.8%, babble at 0 dB 21.6% → 49.7% (one clip improved 42% → 21%, others got worse). Sarvam already copes with noise; keep it off. DeepFilterNet 0.5.6 needs a small shim for a torchaudio module newer versions removed.
- 3.4: shown and read aloud before the exam; Enter agrees, Tab then Enter declines; declining deletes any voiceprint and the exam goes on normally. Stored on the student with time and wording version. The exam clock (which starts at join) keeps running during set-up, about a minute.
- 3.5: the student talks freely for 30 s (a passage is offered for sighted students), because a blind student can't read a passage aloud. Needs at least 15 s of speech (Silero VAD on the server), else asks again; only the voiceprint is kept, encrypted, never the recording. Each clip is scored during transcription (no extra waiting). Threshold 0.30 chosen on 26 real speakers: own clips flagged 0–0.8% (1.5–5 s clips), other speakers passing 2–4%.
- 3.6: built 29 Nov 2026 (after Phase 10, once the token existed). pyannote/speaker-diarization-3.1 via pyannote.audio 3.4, about 17 MB of weights, 0.3 s per 8 s clip on the CPU, run beside Sarvam like the other voice checks. Flag at ≥ 0.5 s of a second speaker: 0 of 127 single-speaker clips flagged; 81% of 2 s whispers underneath and 62% of a quieter second speaker taking a turn caught (26 real speakers, Mini LibriSpeech). Live with the real model: a clip with someone whispering under the enrolled student was flagged (1.5 s) while its voiceprint still matched, which is the case no other check catches. pyannote 3.4 needed three contained adaptations (removed torchaudio names, renamed `use_auth_token`, and four classes allowed for PyTorch's safe checkpoint loading instead of turning that off); see `ml/diarize.py`.
- 3.7: built and working on TTS sent as audio files; **not yet verified by playing TTS through a speaker into a mic**, which is what the Done-when asks. On 130 real human clips 1.5% scored ≥ 0.90 (the threshold); 58% of 24 synthetic voices were caught (all 4 macOS voices, 10 of 20 Sarvam voices). AASIST was trained on 2019-era voices, so newer TTS often passes: treat it as one signal, alongside the voiceprint (which flagged every TTS clip).
- 3.8: per-candidate "N voice" pill and a total in the live view; a warning is published to the live feed as soon as the clip is transcribed.

---

## Phase 4 — Cursor-based voice editing (for students who can't see the screen)

- [x] **4.1** Add a cursor to the editor model: current question, paragraph and sentence.
- [x] **4.2** New commands: go to sentence N / paragraph N / start / end; read from here; read sentence N; read paragraph N; insert after this; move this sentence up/down; delete sentence N / paragraph N.
- [x] **4.3** Dictation inserts at the cursor, not only at the end.
- [x] **4.4** Spoken landmarks: "paragraph 2, sentence 3 of 4" after every move.
- [x] **4.5** Voice settings: "speak faster" or "slower", voice choice, verbosity; saved per student.
- [x] **4.6** Unit tests for every new command (English and Hindi).

**Phase check:** a full answer can be written, reordered and corrected with the screen off. ✅ (scripted screen-off test in `apps/web/test/cursor.test.ts`, plus a live typed-command run in the browser that verified with order "ok")

Notes from Phase 4:
- Order is now witnessed. Every insert / replace / delete carries `layoutHash` (the answer's paragraphs as lists of sentence ids, empty paragraphs left out), and a new `move` op logs changes of order with no change of words. The witness refuses structural entries without a layout. Verification compares the submitted layout with the last witnessed one: `ok`, `modified` (fails verification), or `unchecked` for chains from before Phase 4 (still verify). Optional field, hashed only when present: old vectors are unchanged.
- 4.1–4.3: the cursor is kept per question; dictation and formulas insert after the cursor sentence. "Move up / down" crosses paragraph boundaries. "Delete that" now means the sentence at the cursor, not the last one.
- 4.4: landmarks are spoken in English only, also during Hindi answers.
- 4.5: pace 0.5–2.0 in steps of 0.25, six voices to cycle through (all 37 bulbul:v3 voices are accepted by the API), verbosity brief / normal / detailed. Saved on the student (migration 0004), so the next exam starts the same. The TTS cache key now includes pace and speaker.
- 4.6: every command is in a table test in English and Hindi. Not measured with real speech: no live microphone was used, so spoken-command recognition rates are unknown.
- Windows set-up fixes found on the way: the secret key file is now private on Windows too (`icacls`), `deepfilternet` is skipped on Windows (no wheel), `dev:api` reloads only `src`, ECAPA copies its weights instead of symlinking.

---

## Phase 5 — Better recognition: two engines and offline mode

- [x] **5.1 Local Whisper** (`faster-whisper`, `large-v3-turbo`) with word probabilities.
- [x] **5.2 IndicConformer** (`ai4bharat/indic-conformer-600m-multilingual`) for Marathi and other Indian languages offline (check licence and size first).
- [x] **5.3 Two-engine confidence:** run Sarvam and the local model on each clip; words where they disagree become "unsure" automatically.
  Done when: unsure words are underlined without the student asking.
- [x] **5.4 Offline mode:** if Sarvam is unreachable, the local model is used; the UI says "offline recognition".
- [x] **5.5 Command matching by meaning** (`intfloat/multilingual-e5-small`): commands work in Marathi and other languages without per-language rules; the LLM stays as fallback.
- [x] **5.6 Numbers and negatives read back with emphasis** ("can NOT", "fifteen, one-five").
- [x] **5.7 Answer words as hints** for command clips, so "replace Akbar" is heard right first time.

**Phase check:** with Wi-Fi off, a student can still dictate (local model), and the teacher later verifies normally. ✅ (live in the browser, with Sarvam blocked by a dead proxy: dictation recognised locally, "Offline recognition" shown, submitted, verified `ok`)

Notes from Phase 5:
- 5.1: built with `faster-whisper` (CTranslate2, int8, CPU) and word probabilities. The default size is **`small`**, not `large-v3-turbo`: on this 12-core laptop CPU, small took about 0.5x real time and turbo about 2x real time (8.5 s for a 4 s clip), too slow to help during an exam. `WHISPER_MODEL=large-v3-turbo` still works on faster machines. Weights: small 486 MB, turbo 1.6 GB, downloaded into `data/models/whisper/<size>`.
- 5.2: built 29 Nov 2026 once `HF_TOKEN` existed. MIT licence, 2.3 GB of ONNX weights (CTC path only; the RNNT files are skipped), about 2.7 GB of RAM. The repository's `trust_remote_code` loader is not run: `ml/indic.py` does the same steps (TorchScript preprocessor, ONNX encoder, ONNX CTC decoder, greedy decoding) and adds word probabilities. On Sarvam TTS clips: Hindi 0% word errors (Whisper small 61%), Marathi 7% (Whisper small 106%), faster than real time. Offline recognition now uses it for the 22 Indian languages it covers and Whisper for English and commands; Hindi and Marathi second opinions (5.3) are on only when it is loaded. Live: a server with no Sarvam key transcribed two Hindi sentences perfectly, and the teacher's review verified them.
- 5.3: the local engine hears each English dictation clip alongside Sarvam; Sarvam's reply goes back at once (about 0.4 s live) and the comparison follows (about 1.8 s), so the student never waits. Number formats ("1789" / "seventeen eighty nine") and spelling variants of long words are not counted as disagreement. Verified in the browser with real Sarvam TTS fed in as the microphone: "phloem" and "rupee" were underlined without asking ("rupee" was really wrong: the clip said "rupiya"). English only (`SECOND_OPINION_LANGUAGES=en`), because in Hindi the local engine would flag correct words. On 52 real-speaker clips (LibriSpeech, 947 words) it underlined 1.8% of words; 5 of those 17 were real Sarvam mistakes, catching 5 of Sarvam's 13. A useful but noisy hint; most false underlines were rare names Whisper small misheard.
- 5.4: any Sarvam failure (unreachable, no key, server error, quota) falls back to the local engine; the transcript is stored with `provider = local:faster-whisper:small`, so attestation and verification work unchanged. Server speech (TTS) is unavailable offline; the browser's own voice takes over, as before.
- 5.5: multilingual-e5-small, examples written once (mostly English, a few Hindi), plus "leave it to the language model" examples for commands with content or numbers. Accepted only at similarity ≥ 0.90 and a lead of ≥ 0.015 over any other action. On commands not in the examples (Marathi, Kannada, Telugu, Punjabi, English): 12 of 17 understood, **0 wrong**, 5 left to the language model; without the lead rule 4 of 17 ran the wrong action. About 20 ms per command. Offline, a command it can't match gets "I only understand the usual commands".
- 5.6: read-backs (read sentence / paragraph / answer, read from here, "Written: …") say "can NOT", "do NOT", and repeat numbers digit by digit ("15, one five"; Hindi digits in the answer's language). The written answer is unchanged. Not judged by ear: whether bulbul stresses a capitalised NOT is unknown; the separate word and the repeated digits are certain.
- 5.7: command clips get the student's own earlier words as hints (from the server's attested transcripts, never the browser). Live with Sarvam on 8 command clips naming words from an answer: 8 of 8 heard right with hints, 6 of 8 without ("Holkars" was "whole cars", "rupiya" was "rupaya"). Hints made Sarvam write "Replaced …" twice, so the command rules now accept "replaced".

---

## Phase 6 — Verifiable on paper

- [x] **6.1** An Ed25519 signing key generated on first run; the public key is published at `/api/public-key`.
- [x] **6.2** Every witness receipt and every submitted session is signed.
- [x] **6.3** The answer-sheet PDF carries a QR code with the session id and signature.
- [x] **6.4** A public `/verify` page: scan or paste → checks the signature and shows the result, with no login.
  Done when: a printed answer sheet can be verified by phone. ✅ (the QR code on the printed sheet decoded to the verify link; at phone size the page said "Genuine … matches its record"; with the roll number changed, "Not valid")

Notes from Phase 6:
- 6.1: the key is made once into `data/signing.key` (owner-only). `GET /api/public-key` gives the raw key (base64url) and its id (first 16 hex of its SHA-256).
- 6.2: receipts are signed when returned by `/log` and in the teacher's review; the submission seal (exam, roll number, time, document hash, chain head, entry count, words per question, no answer text) is signed at submit and stored in `exam_sessions.sealed`.
- 6.3: the printed sheet (the browser's print, saved as PDF) carries the QR code; it links to `/verify#<payload>`. Not yet scanned with a real phone camera; decoded with OpenCV from the rendered page.
- 6.4: the page checks the signature itself (Web Crypto Ed25519) and asks `POST /api/verify-seal` whether the server's record matches. Older browsers without Ed25519 in Web Crypto can't do the offline check.

---

## Phase 7 — Invigilator and teacher tools

- [x] **7.1** Pause and resume one candidate's timer; add extra time to one candidate (logged in the chain).
- [x] **7.2** Broadcast announcements: typed by the invigilator, spoken to every candidate.
- [x] **7.3** Roster import from a CSV file, with a preview and error rows.
- [x] **7.4** Results export: a ZIP of all answer sheets (PDF + BRF) plus a CSV summary (roll, words, verified, voice flags).
- [x] **7.5** Server-side auto-submit when time runs out (candidates whose laptop closed).
- [x] **7.6** AI marking assistant (teacher-only): the teacher writes a rubric, the AI suggests marks with reasons, the teacher accepts or edits.

Notes from Phase 7:
- 7.1: pause stops the candidate's clock (effective deadline slides) and the witness accepts only `event` entries while paused; resume moves the deadline by the pause; extra time per candidate. The candidate's page hears it via `/api/candidate/pulse` (every 5 s), says it aloud and logs `paused` / `resumed` / `extra_time:N` events. Verified live.
- 7.2: announcements spoken and shown to every candidate, logged as `announcement:<id>`; not repeated after a reload. Verified live. Spoken as typed (no translation).
- 7.3: CSV preview then import; loose header names, language names or codes, per-line errors. Verified with tests and a live preview.
- 7.4: ZIP with `summary.csv`, answer sheets and Braille. **Sheets are HTML (print to PDF), not PDF**: a server PDF would need embedded fonts for every Indian script.
- 7.5: the API submits sessions 2 minutes past their deadline every 30 s (`AUTO_SUBMIT_SECONDS`), from the last autosave, verified and sealed; paused sessions are skipped. Verified live (laptop "closed", deadline moved back: submitted by the server within 30 s).
- 7.6: marking scheme per question, AI suggestions per point (summed in code), teacher edits and saves; students never see it. Live with Sarvam the suggestions rank answers correctly but under-mark (1 per point where the scheme said 2).

---

## Phase 8 — Privacy and security

- [x] **8.1** Retention settings per exam (e.g. delete audio 30 days after results); a scheduled deletion job; deletion logged.
- [x] **8.2** A separate data key per session (envelope encryption); master key rotation.
- [x] **8.3** Encrypt the copy saved in the browser (IndexedDB) with a per-session key from the server.
- [x] **8.4** Password reset (email or admin link, per the decision above). Decided 29 Nov 2026: admin-issued links.
- [x] **8.5** Security headers (CSP, HSTS behind HTTPS), CSRF token for state-changing requests.
- [x] **8.6** Data export and delete for a student, on request.

**Phase check:** ✅ Passed 29 Nov 2026: 181 tests (API pytest 141, contracts 13, web 27), ruff and type check clean; migration 0008 down/up on a copy of the dev database kept every row; built app in the browser: CSP allows WebAssembly and blob workers and blocks `eval`, no CSP errors in the console, a request without the CSRF header got 403 while the app's own requests saved, the IndexedDB copy was `version 3` ciphertext with no answer text and a reload restored the work, retention setting saved, student export downloaded as a ZIP.

Notes from Phase 8:
- 8.1: per exam, "keep the students' audio" (keep / delete at closing / 7 / 30 / 90 / 365 days after closing), counted from `exams.closed_at` (set when the teacher closes the exam, cleared on reopen). `services/retention.py` runs every hour (`RETENTION_SECONDS`, 0 turns it off; tests call `purge_expired_audio` directly). Files are deleted, `audio_clips.deleted_at` is set, and one line per pass goes into `deletion_log` (shown on the teacher's dashboard as "Deleted data"). Verification still passes after deletion (it never used the audio); the review page says when the recordings were deleted and the audio endpoint answers 410. Only audio is deleted: answers, transcripts and the witness log stay.
- 8.2: every session (and every student, for the voiceprint) has its own 32-byte data key, wrapped by the master key with AES-GCM and the row id as associated data (`LKW1 | key id | nonce | ciphertext`), stored in `data_key`. New data is `LKD2 | nonce | ciphertext` under the data key; data from before Phase 8 (nonce | ciphertext under the master key) still reads. Rows from before get a data key at start-up. `python -m lekhak_api.keys rotate` makes a new master key, keeps the old one in `data/retired-keys/`, re-encrypts pre-Phase-8 data under its data key and re-wraps every data key (it re-encrypts no audio after that). `status` shows what each key still protects; `rewrap` does the same for an `APP_SECRET` changed by hand (old value in `APP_SECRET_PREVIOUS`). A malformed `APP_SECRET` now stops the server instead of silently creating a new key. **The Phase 6 signing key is not rotated**: printed QR codes carry its key id, and rotating it needs a published list of old public keys; left for later.
- 8.3: the server derives a per-session browser key from the session's data key (HMAC, sent as `CandidateSession.localKey`); the page encrypts its IndexedDB copy with Web Crypto AES-GCM (`lib/localvault.ts`), keeping the key only in memory. Recovery works as before because the page always fetches the session first. A plain version-2 copy from before is read once and then replaced. **On a plain-http address (not localhost) browsers have no Web Crypto**, so the page keeps no local copy rather than an unencrypted one; the server still holds every witnessed entry and the last autosave.
- 8.4: `python -m lekhak_api.admin reset-link teacher@school.in --base-url https://…` prints a one-time link (30 minutes, token in the `#fragment`, stored hashed as a `reset` token; only the newest link works). `/teacher/reset` sets the new password; every sign-in of that teacher ends. No email service needed.
- 8.5: ASGI middleware (`middleware.py`, SSE keeps streaming) adds CSP, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP, a Permissions-Policy (microphone for the page itself only) and HSTS when `SECURE_COOKIES=true`. CSRF: double-submit `lekhak_csrf` cookie + `X-CSRF-Token` header on every POST/PUT/PATCH/DELETE that carries a sign-in cookie (sign-in, sign-up, join and reset are exempt; requests with no sign-in cookie carry no authority). `/api/docs` gets a looser CSP for Swagger's CDN. Also fixed: rate limits read `X-Forwarded-For` from anyone (40 forged logins, 0 refused); now `request.client.host`, with uvicorn `--proxy-headers` trusting only `FORWARDED_ALLOW_IPS`; and the limiter no longer clears every window when it fills up. Not done: per-request CSP nonces (none needed: no inline scripts).
- 8.6: students page "Export data" → ZIP with `student.json` (profile, consent, voiceprint numbers, speech settings) and per exam the answer, the witness log, decrypted transcripts and second opinions, the recordings, marks, verification and seal. "Delete" removes the student, their sessions, logs, transcripts, clips **and the audio files on disk** (the database cascade doesn't reach files), and logs one line (name, roll, number of exams, bytes). Export and delete are teacher-only and limited to the teacher's own students.

---

## Phase 9 — Remaining items from the product plan

- [x] **9.1** Practice mode with guided exercises (try each command once, with spoken feedback).
- [x] **9.2** Voice-built diagrams preview: "add box Sun, arrow to Leaf" → a simple labelled diagram (Mermaid). Changed: stored as Mermaid text, drawn by Lekhak's own SVG view (no Mermaid library).
- [x] **9.3** Desktop kiosk app (Electron) that only opens Lekhak and the server. Run in Phase 10 (Electron 45.5): loads Lekhak, blocks other sites and new windows, microphone only.
- [x] **9.4** Screen-reader pass with NVDA: labels, live regions, no double speech. Done in Phase 10 with NVDA's speech log (silent voice); double speech and chatter found and fixed. A person should still listen once.
- [ ] **9.5** Live-microphone test on a real laptop (English, Hindi, mixed; quiet and noisy room). Needs a person: protocol in `docs/handoff/live-tests.md`, scoring with `python -m lekhak_api.livetest`.

**Phase check:** ⚠️ Partly passed 29 Nov 2026: 198 tests (API 147, contracts 13, web 35, kiosk 3), ruff and type check clean; built app in the browser: a practice paper walked through its exercises with spoken feedback, skip worked, and a typed `add box Sun` / `arrow to Leaf labelled light` drew the diagram on the exam and review pages and verified. 9.3, 9.4 and 9.5 wait for Electron's download and for a person.

Notes from Phase 9:
- 9.1: `exam/practice.ts`: 10 exercises (11 when formulas are allowed); the controller reports dictation and every handled command (and whether it changed the answer); a match is praised and the next exercise spoken; "skip" / "what should I do" (and Hindi) on practice papers only; progress survives a reload (sessionStorage); a panel lists the exercises. Tests prove each instructed phrase is a real command that completes its exercise.
- 9.2: one sentence of kind `diagram` holds a one-line Mermaid flowchart; commands in English and Hindi; the server only accepts the editor's exact shape and checks every label word against that sentence's own command transcripts (typed diagrams are "typed"); read aloud, on answer sheets and in Braille as a description. **Change:** drawn by a small built-in SVG view instead of the Mermaid library (a large bundle for a few boxes); the stored text is still Mermaid. No hashing change.
- 9.3: `desktop/kiosk` (outside the npm workspaces so the normal install doesn't fetch Electron): kiosk window, same-origin navigation only, microphone only, no new windows or downloads, blocked close/reload/print/devtools keys, invigilator exit Ctrl+Alt+Shift+Q, retry page when the server is down. Policy tested with node; the app itself not yet run.
- 9.4 / 9.5: not done here (need NVDA and a real microphone). `docs/handoff/live-tests.md` has the scripts and record tables; `python -m lekhak_api.livetest export.zip reference.txt` scores word errors and voice flags from a student's export. Expect double speech with NVDA (the status regions repeat what Lekhak says).
- Found while testing: the Phase 8 CSP blocked the page's Google Fonts; fixed (fonts allowed in `style-src`/`font-src`).

---

## Phase 10 — Quality and delivery

- [x] **10.1** Playwright end-to-end test of the full exam flow (teacher + student, typed input).
- [x] **10.2** Load test: 100 simultaneous candidates writing and syncing (k6 or Locust). Changed: our own asyncio tool, `python -m lekhak_api.loadtest`.
- [x] **10.3** Docker Compose: API + built web app, one command.
  Built early (29 Nov, before Phase 8, as the live link needs it): `Dockerfile` + `docker-compose.yml`. Verified with `docker build` and `docker run` (WSL Docker Engine): health ok, CSP and CSRF cookie on pages, keys mode 600, a typed exam submitted, and after `docker restart` the review still verified from the volume. Verified 29 Nov 2026 on macOS (Docker Desktop 29.8, Compose v5.6, Apple M4, linux/arm64): `docker compose up --build` built the image in 2 min 41 s (2.31 GB, CPU-only PyTorch) and served health 200 with Sarvam connected; inside the container the voice models downloaded into the volume (1.1 GB) and all five enabled models reached `ready` (vad, voiceprint, spoof, whisper, commands; 1.46 GB RAM). Load test against the container: 30 × 10, 480 requests, no errors, 30/30 verified. A spoken exam through the container with real Sarvam STT: consent, a 30 s enrolment (26.6 s of speech), the enrolled student `match` (0.6546, identical to the host), another speaker `check`, a TTS clip `check`; verified. After `docker compose down` and `up`: models reloaded from the volume without downloading, the review still verified, the audio decrypted (200), `secret.key` and `signing.key` mode 600, CSP served, and the browser compiled the bundled VAD WebAssembly under that CSP. Note: Compose reads the Sarvam key from `apps/api/.env` only; a key exported in your shell is not passed into the container.
- [x] **10.4** README and team guide updated; demo script re-checked against the new features.

**Phase check:** ✅ Passed 29 Nov 2026: 200 tests (API 147, contracts 13, web 35, kiosk 3, browser 2); 100 candidates submitted and verified with no errors after two fixes; kiosk and NVDA runs done; `docker compose up` run with the voice models in the container (10.3).

Notes from Phase 10:
- 10.1: `npm run build -w @lekhak/web && npm run e2e`: a fresh API (temp data, no models, no Sarvam key) and the installed Chrome. The full exam through the UI (sign up, roster, paper, exam, join, type, `/replace`, submit, review **Verified.**, encrypted browser copy, CSP header) and a CSRF refusal. Speech is stubbed so headless Chrome doesn't wait on it.
- 10.2: `python -m lekhak_api.loadtest URL --candidates 100 --sentences 20 [--pause 5]`. First run: 70 of 100 joins refused (the join limit was per address, and a hall shares one) and SQLite "database is locked" 500s (WAL lock upgrade). Fixed: join limit per seat (10/min) with 600/min per address; `Store.write_lock()` on the busy write paths. After: 100 × 20 burst, 2,800 requests, no errors, 100/100 verified (log median 3.1 s, p95 10.9 s); at dictation pace (a sentence every ~5 s) log median 220 ms, p95 2.0 s, 100/100 verified. Speech recognition under load not measured.
- 10.3: `docker compose up --build` verified on macOS with the voice models (see 10.3 above).
- 10.4: `docs/demo-script.md` (the demo, step by step, with fallbacks); README, HANDOVER and the setup guide updated.
- 9.3 / 9.4 finished here: the kiosk ran (`LEKHAK_SMOKE=1`: loaded, `window.open` refused, navigation away blocked, mic granted, camera refused); NVDA 2025.3.2 portable with a silent voice and its speech log showed double speech (Lekhak's voice plus the status line) and "Saving…/Saved" chatter after every sentence. Fixed with **Speech: Lekhak voice / my screen reader** (live regions follow the choice) and a quiet save pill; re-run showed one announcement per message in screen-reader mode and none in Lekhak-voice mode.

---

## Review fixes (29 Nov 2026, from the teammate review of Phases 1–3)

- [x] **One device per exam:** a new join signs every other device out of the session; the number of joins shows to the invigilator ("opened 2×") and in the candidate list.
- [x] **Voice set-up locked once answering starts:** consent and the voiceprint can't be changed (re-recorded or declined) after the first dictation.
- [x] **Refused changes are spoken:** when the server refuses a change for good (signed out, another device writing, submitted), the exam page says so aloud and stops, instead of silently saving nothing.
- [x] **Attestation:** a reused transcript counts once; a spoken (`voice`) entry can only add a sentence, never rewrite one.
- [x] **AI guard:** words the AI writes in (replace, formula) must be exactly words the student said; no spelling "corrections", including in strict mode.
- [x] **Limits:** uploads capped (clips 2 MB, enrolment 4 MB, imports 20 MB; 413 above), speech-to-text 120 a minute per session, signed-in text-to-speech 120 a minute per sign-in; the unused `/api/candidate/audio` upload removed.
- [x] **Deleting an exam:** refused while it is open with candidates; otherwise removes the audio files too and writes a line to the deletion log.
- [x] **Smaller:** the VAD code loads only when the microphone starts (its own 80 KB chunk); README and two phase records corrected.

Already fixed by Phase 8: `X-Forwarded-For` no longer trusted for rate limits, and the limiter no longer forgets every window when full. Not done: a teacher "admit" step for rejoins, CI.

**Check:** ✅ 29 Nov 2026: 159 API tests (7 new for these fixes, 6 for the gated models, 1 obsolete audio-upload test removed), web 37 (2 new), contracts 13, kiosk 3, browser e2e 2; live with every real model and Sarvam: re-enrolment after answering refused (409), a second join signed the first device out (401) and the live view showed "opened 2 times".

---

## Later (not in this round)

Live streaming transcripts (Sarvam real-time API) · the "exam box" offline hall server that syncs later · Postgres + Redis + object storage at scale · school and admin accounts · personalised models for impaired speech.
