# Handoff: Phases 8, 9 and 10

Written 29 Nov 2026, at commit `3ebdbdd` on branch `phase-7-invigilator-tools` (Phases 4–7 pushed, each on its own stacked branch). Part 1 is for the person; Part 2 is the prompt to give the coding agent. One-time machine setup is in [setup-for-teammate.md](setup-for-teammate.md).

---

## Part 1: your procedure (for the person)

1. **Get the code.** Phases 4–7 are **not on `main` yet**. Each phase is a branch stacked on the one before: `phase-4-voice-cursor` → `phase-5-local-asr` → `phase-6-signed-receipts` → `phase-7-invigilator-tools`. Either merge them into `main` in order (one PR per branch, or one PR from `phase-7-invigilator-tools`), or start from the Phase 7 branch:
   ```bash
   git fetch origin
   git switch -c phase-8-privacy origin/phase-7-invigilator-tools
   ```
   Later: `phase-9-product-plan`, `phase-10-quality`.
2. **Do the one-time setup** in `setup-for-teammate.md` (Sarvam key, installs, first start).
3. **Start your coding agent in the repo root** and paste everything in Part 2, from "You are continuing…" to the end, as the first message.
4. **Answer the agent's questions**, above all the password-reset decision (8.4) before it builds it.
5. **Tell it when to commit and push.** Commits should carry only your name.
6. **If you have a microphone or a phone, use them.** No one has tested a live mic (9.5) or scanned the printed QR with a phone camera. Those results are worth recording.

---

## Part 2: prompt for the coding agent

````text
You are continuing Lekhak, a voice exam scribe (FastAPI + React/TypeScript monorepo). Students who can't use a pen dictate and edit exam answers by voice. Every change is fingerprinted, chained and witnessed by the server, so a teacher can verify the answer is exactly what the student said. Phases 0–7 are done (a few tasks skipped or changed; see the notes). Your job: Phases 8, 9 and 10 in TASKS.md, in that order, one phase at a time.

## 1. Read these first (in this order), before writing any code

1. TASKS.md: the checklist. Phases 8–10 are your scope; read their tasks and "Done when" lines exactly. Also read "Decisions needed" at the top and every "Notes from Phase N" block.
2. docs/implementation/README.md, then architecture.md, then 05- to 08-*.md (Phases 4–7): what exists, why, what was measured, what is still open.
3. docs/implementation/decisions-and-lessons.md: design decisions and every past bug. Don't repeat them.
4. HANDOVER.md and README.md: how to run and test.

Then run the baseline and confirm it is green before you change anything:
  npm run typecheck        # 0 errors
  npm run lint:api         # ruff clean
  npm test                 # 160 tests: API pytest 122, contracts 13, web 25
If anything fails on a clean checkout, stop and report it. Don't build on a red baseline.

## 2. Ground rules

- Work top to bottom: finish Phase 8 and pass its checks before Phase 9, and so on.
- Tick a TASKS.md box only when its "Done when" is verified by a passing test or a real run. If something fails or is changed, leave it unticked (or tick it with the change stated) and write what happened in a "Notes from Phase N" block, as the Phase 5 and 7 notes do. Never claim something works that you didn't run.
- Do not commit or push unless the user asks. Work on the branch the user created. Commits and PRs carry only the user's git identity: no Co-Authored-By trailer or AI attribution.
- Never write secrets to files or logs. The Sarvam key is in apps/api/.env (gitignored), read via Settings. Never print it. Test credentials for a local teacher account go only in apps/api/data/ (gitignored).
- Don't download large models, packages or datasets without telling the user the name, source and size first.
- Ask the user before deciding anything TASKS.md lists under "Decisions needed" (8.4: which email service, or admin-issued reset links).
- After each phase, record it:
  - Add docs/implementation/NN-phase-N-<name>.md (next is 09-phase-8-...). Copy the structure of 08-phase-7-invigilator-tools.md: task-status table, how it works, what was built per file, measurements, tests, live run, problems fixed, open points.
  - Update architecture.md (endpoints, tables, migrations, components), decisions-and-lessons.md, docs/implementation/README.md (index and status table), README.md and HANDOVER.md (test counts, what's built, what's left), and the TASKS.md notes.
  - HANDOVER.md stays "context only": no instructions telling an agent to start coding.

## 3. How the system works (what you must not break)

Repo:
- apps/api: FastAPI, Python 3.12 via uv, SQLAlchemy 2 async, Alembic (SQLite by default), pydantic v2 with camelCase aliases.
- apps/web: React 18, Vite 5, TypeScript.
- packages/contracts: zod contracts, browser-side hashing and signature checks, Braille, cross-language test vectors.

Integrity:
- Every answer change is a LogEntry {sessionId, seq, op, sentenceId, textHash, audioHash, source, detail, clientTime, prevHash, entryHash, transcriptId?, layoutHash?}. entryHash = sha256(canonical JSON of the body). TypeScript (packages/contracts/src/hash.ts) and Python (services/hashing.py) hash identically; optional fields are hashed only when present.
- Entries go to the witness at once (services/witness.py). Verification replays the server's copy only.
- Phase 2: /api/candidate/stt stores the clip and transcript and returns transcriptId; spoken entries must carry it. services/attest.py checks each sentence's words came from the server's transcripts.
- Phase 3: voiceprint and anti-spoofing flags per clip (services/voice.py, ml/). Flags only; they never change verification.
- Phase 4: structural entries carry layoutHash; `move` op; verification compares the order.
- Phase 5: local Whisper second opinion and offline fallback (services/asr.py, ml/whisper.py); e5 command matching (ml/commands.py).
- Phase 6: an Ed25519 key in apps/api/data/signing.key signs every witness receipt and, at submit, a seal (no answer text) stored in exam_sessions.sealed. The printed sheet's QR links to /verify#payload. Public: GET /api/public-key, POST /api/verify-seal. The browser checks signatures with Web Crypto (packages/contracts/src/signing.ts).
- Phase 7: invigilator pause/extra time/announcements reach the exam page via GET /api/candidate/pulse (every 5 s) and are logged by the page as `event` entries (paused, resumed, extra_time:N, announcement:ID). Only tab_hidden, focus_lost and fullscreen_exit count as screen exits. While paused the witness accepts only events. services/submission.py: `finalise` is the one submit path (candidate and server); an auto-submit loop runs in the API process (AUTO_SUBMIT_SECONDS, default 30; tests set 0).
- Encryption at rest today: AES-256-GCM with ONE key from APP_SECRET or apps/api/data/secret.key (security.py: encrypt, decrypt, encrypt_json). Snapshots, transcripts, second opinions, audio files and voiceprints all use it.

When you change contracts:
- Change the zod schema (packages/contracts/src) AND the pydantic schema (apps/api/src/lekhak_api/schemas.py) field for field.
- Run npm run gen:api, add a Fits<> line to apps/web/src/lib/api-compat.ts for any new response type, then npm run typecheck.
- An endpoint returning a bare list/dict or a Response without a model doesn't appear in OpenAPI; give it a typed return.

When you change hashing, LogEntry or signing:
- Update both languages. Add cases to packages/contracts/scripts/make-vectors.ts, run npm run vectors -w @lekhak/contracts, and check the OLD vectors are unchanged (existing chains and signatures must still verify). Both suites must pass.

Database: add a new Alembic revision (next is 0008, down_revision "0007") in apps/api/src/lekhak_api/migrations/versions/. Migrations run at API start-up. Test a downgrade/upgrade round-trip on a COPY of the database: on the real dev database it wipes the new columns' data.

Tests:
- API tests use FakeSarvam (tests/conftest.py; sarvam.stt_text controls what is "heard", sarvam.chat_reply what the language model returns) and Settings(ml_models="", auto_submit_seconds=0). Inject fake models with app.state.lekhak.ml.provide(name, obj).
- Helpers: tests/test_exam_flow.py (signup, open_exam(**rules), join, speak), tests/test_attestation.py (Writer builds and sends chains; sitting(), dictate()), tests/test_invigilator.py (set_deadline).
- Web unit tests: apps/web/test/*.test.ts (node:test via tsx). Contracts: packages/contracts/test/.

## 4. Phase-specific guidance and traps

### Phase 8: privacy and security
- 8.1 retention: a per-exam setting (e.g. delete audio N days after results) and a scheduled job. Follow the auto-submit loop's pattern (services/submission.py: a loop started in main.py's lifespan, a setting to turn it off, tests that call the pass directly). Log every deletion somewhere the teacher can see. Deleting audio must not break verification: verification uses transcripts and hashes, not audio, but check the review page and /audio endpoint handle missing files.
- 8.2 envelope encryption: a data key per session, wrapped by the master key. Existing rows are encrypted directly with the master key, so you need a format/version marker and a migration path (old rows keep working, or are re-encrypted by a migration). Master key rotation means re-wrapping data keys, not re-encrypting everything. Audio files on disk (apps/api/data/audio/) are encrypted too. Decide whether the Phase 6 signing key rotates as well; if it does, /verify must keep old public keys (a key list by keyId), or old printed sheets stop verifying.
- 8.3 IndexedDB copy: the browser keeps a recovery copy in IndexedDB (exam/controller.ts saveLocal, idb-keyval). Encrypt it with a per-session key from the server (Web Crypto AES-GCM). Recovery after a reload must still work. Think about what happens offline.
- 8.4 password reset: ASK THE USER which way first (email service, or admin-issued links). Tokens: single use, short expiry, stored hashed like the other tokens (security.py token_hash).
- 8.5 security headers and CSRF: auth is cookie-based (samesite=lax), and the teacher live view uses SSE. A strict CSP must still allow what the app uses: onnxruntime-web WebAssembly for the browser VAD ('wasm-unsafe-eval'), blob: workers, KaTeX fonts and styles, inline style attributes in React, and audio from /api. Test the built app (npm run build -w @lekhak/web; the API serves apps/web/dist) as well as the Vite dev server. The /verify page and the public endpoints need no CSRF token.
- 8.6 student data export and delete: include transcripts, audio, voiceprint, sessions and marks. Deleting a student cascades in the database, but audio files on disk are not deleted by the database.

### Phase 9: remaining product-plan items
- 9.1 practice mode: an exam rule `practice` already exists; build guided exercises on top of the exam controller and parser (exam/parser.ts, exam/model.ts).
- 9.2 diagrams: Mermaid in the browser is a large bundle; load it lazily. Diagrams need a place in the answer document and the log. That changes contracts and possibly hashing: follow the vector rules.
- 9.3 Electron kiosk: keep it a thin shell around the web app; don't fork the UI.
- 9.4 NVDA pass: needs a Windows machine with NVDA. Record what was heard.
- 9.5 live mic: needs a real microphone and a person. Record word error rates and voice-flag rates as Phases 3 and 5 did.

### Phase 10: quality and delivery
- 10.1 Playwright: window.confirm is auto-dismissed in automation; submit through the keyboard box ("/submit", then "/yes").
- 10.2 load test: Whisper (Phase 5) uses 4 CPU threads per clip; with many candidates the second opinion lags. Run with ML_MODELS= for the sync/witness load, and separately measure /stt. The auto-submit loop must run in only one worker: with several uvicorn workers, add a lock or run it in one place.
- 10.3 Docker: models download into apps/api/data/models on first start (about 1 GB); mount apps/api/data as a volume so keys (secret.key, signing.key), the database and models survive restarts.
- 10.4 docs: re-check the demo script against Phases 4–7.

## 5. Running and checking things

- Dev: npm run dev runs the API on 127.0.0.1:8787 and Vite on localhost:5173 (Vite binds IPv6 localhost; use "localhost"). API docs: http://localhost:8787/api/docs.
- Health: /api/health shows Sarvam and each model's status. First start downloads about 1 GB of model weights in the background (voice checks ~90 MB, Whisper small ~490 MB, command matcher ~470 MB). ML_MODELS= (empty) runs without models.
- No local data in a fresh clone: sign up a teacher at /teacher with an email ending in .test; keep those test credentials only in apps/api/data/ (gitignored).
- Scripted end-to-end runs drive the real API with httpx (login → student, paper, exam → open → join → /stt or keyboard /log entries → submit → GET /api/teacher/sessions/{id}). tests/test_attestation.py's Writer can be imported for this (PYTHONPATH=apps/api).
- uvicorn --reload is unreliable on Windows: after server changes, stop the API and start it again. When killing uvicorn on Windows, also kill its child python.exe or port 8787 stays taken.
- Before finishing each phase run npm run typecheck, npm run lint:api, npm test, and npm run build -w @lekhak/web if you touched the web app.

## 6. When you finish each phase, report to the user

- Which tasks are ticked, which are not, and why.
- What you ran to verify each, with the actual numbers.
- Anything you couldn't test (live mic, phone scan, NVDA).
- The decisions you need from them.
- Then wait for them to say commit or push.
````
