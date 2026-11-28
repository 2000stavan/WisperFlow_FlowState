# Handoff: Phases 4, 5 and 6

Written 28 Nov 2026, at commit `050b26a` (Phase 3 pushed). Part 1 is for the person; Part 2 is the prompt to give the coding agent.

---

## Part 1: your procedure (for the person)

1. **Get the code.** `git pull` on `main`; you should be at `050b26a` or later.
2. **Create a branch per phase** so your work and Stavan's don't collide:
   ```bash
   git switch -c phase-4-voice-cursor
   ```
   Later: `phase-5-local-asr`, `phase-6-signed-receipts`. Open a pull request to `main` when each phase passes its Phase check.
3. **Put your own Sarvam key** in `apps/api/.env` (copy `apps/api/.env.example`). Never commit it. Don't paste the key into the agent chat; just tell the agent it's set.
4. **Install** (needs Node 20+, uv, macOS or Linux, about 3 GB free for PyTorch and models):
   ```bash
   brew install uv        # if you don't have it
   npm run setup
   ```
5. **Start your coding agent in the repo root** and paste everything in Part 2, from "You are continuing…" to the end, as the first message.
6. **Answer the agent's questions**, especially the model-size decision before Phase 5. Tell it when to commit and push; it should not do either on its own.
7. **If you have a microphone, use it.** No one has tested Lekhak with a live mic yet. Your real-mic results are valuable; ask the agent to record them in the docs.

---

## Part 2: prompt for the coding agent

````text
You are continuing Lekhak, a voice exam scribe (FastAPI + React/TypeScript monorepo). Students who can't use a pen dictate and edit exam answers by voice; every change is fingerprinted and witnessed by the server so a teacher can verify the answer is exactly what the student said. Phases 0–3 are done. Your job: Phases 4, 5 and 6 in TASKS.md, in that order, one phase at a time.

## 1. Read these first (in this order), before writing any code

1. TASKS.md: the checklist. Phases 4–6 are your scope; read their tasks and "Done when" lines exactly. Also read the "Decisions needed" section at the top and the "Notes from Phase 1/2/3" blocks.
2. docs/implementation/README.md, then architecture.md, then 02-, 03- and 04-*.md: what exists, why, and what was measured.
3. docs/implementation/decisions-and-lessons.md: design decisions and every past bug. Don't repeat them.
4. HANDOVER.md and README.md: how to run and test.
5. The code you'll touch (list in section 4).

Then run the baseline and confirm it is green before you change anything:
  npm run typecheck        # 0 errors
  npm run lint:api         # ruff clean
  npm test                 # 85 tests: API pytest 69, contracts 9, web 7
If anything fails on a clean checkout, stop and report it; don't build on a red baseline.

## 2. Ground rules

- Work top to bottom: finish Phase 4 and pass its Phase check before Phase 5, and so on.
- Tick a TASKS.md box only when its "Done when" is verified by a passing test or a real run. If a Done-when fails, leave it unticked and write what happened in a "Notes from Phase N" block (see the Phase 3 notes for the style, e.g. 3.3 was built but failed its A/B and stayed unticked). Never claim something works that you didn't run.
- Do not commit or push unless the user asks. Work on the branch the user created.
- Never write secrets to files or logs. The Sarvam key is in apps/api/.env (gitignored), read via Settings. HF_TOKEN likewise if the user adds one.
- Don't download large models or new datasets without telling the user the name, source and size first.
- Ask the user before choosing anything TASKS.md lists under "Decisions needed" (Phase 5: Whisper model size).
- After each phase, record it:
  - Add docs/implementation/NN-phase-N-<name>.md (copy the structure of 04-phase-3-ml-models.md: task-status table, what was built per file, rules, measurements, tests, live run, open points).
  - Update architecture.md (endpoints, tables, migrations, components), decisions-and-lessons.md, docs/implementation/README.md (index and status table), README.md and HANDOVER.md (test counts, what's built, what's left).
  - HANDOVER.md must stay "context only": no instructions that tell an agent to start coding.

## 3. How the system works (what you must not break)

Repo:
- apps/api: FastAPI, Python 3.12 via uv, SQLAlchemy 2 async, Alembic (SQLite by default), pydantic v2 with camelCase aliases.
- apps/web: React 18, Vite 5, TypeScript.
- packages/contracts: zod contracts, browser-side hashing, Braille, cross-language test vectors.

Integrity:
- Every answer change becomes a LogEntry {sessionId, seq, op, sentenceId, textHash, audioHash, source, detail, clientTime, prevHash, entryHash, transcriptId?}.
- entryHash = sha256(canonical JSON of the body). TypeScript (packages/contracts/src/hash.ts) and Python (apps/api/src/lekhak_api/services/hashing.py) must hash identically. transcriptId is hashed only when present.
- Entries go to the witness at once (services/witness.py). Verification replays the server copy only.
- Phase 2: /api/candidate/stt stores the clip and the transcript and returns transcriptId. Spoken entries must carry it, or the witness refuses them. services/attest.py checks every sentence's words came from the server's own transcripts (contiguous for single dictation; word multiset after voice edits; formulas must equal server-produced LaTeX) and labels each sentence spoken / voice_edit / typed.
- Phase 3 voice checks (services/voice.py, ml/): voiceprint similarity and AASIST spoof score per clip. These are flags only; they never change verification.

When you change contracts:
- Change the zod schema (packages/contracts/src) AND the pydantic schema (apps/api/src/lekhak_api/schemas.py) field for field.
- Run npm run gen:api, add a Fits<> line to apps/web/src/lib/api-compat.ts for any new response type, then npm run typecheck.
- An API endpoint that returns `list`, `dict` or a Response without a model doesn't appear in OpenAPI; give it a typed return.

When you change hashing or LogEntry/LogOp:
- Update BOTH hash.ts and hashing.py.
- Add cases to packages/contracts/scripts/make-vectors.ts, run npm run vectors -w @lekhak/contracts, and check the OLD vector hashes are unchanged (existing chains must still verify). Add new fields to the hash only when present, as transcriptId does.
- Both test suites must pass.

Database: add a new Alembic revision (next is 0004, down_revision "0003") in apps/api/src/lekhak_api/migrations/versions/. Migrations run automatically at API start-up.

Tests:
- API tests use FakeSarvam (tests/conftest.py; set sarvam.stt_text to control what is "heard") and Settings(ml_models="") so no real models load. Inject fake models with app.state.lekhak.ml.provide(name, obj), as tests/test_voice.py does.
- Helpers: tests/test_exam_flow.py (signup, open_exam(**rules), join, speak) and tests/test_attestation.py (Writer builds and sends chains).
- Web unit tests: apps/web/test/editor.test.ts (node:test via tsx).

## 4. Phase-specific guidance and traps

### Phase 4: cursor-based voice editing
Files:
- apps/web/src/exam/model.ts: editor state, applyEdit, appendText, diffSentences.
- apps/web/src/exam/parser.ts: rule-based English and Hindi commands.
- apps/web/src/exam/controller.ts: runs commands, commits changes to the log, speaks results.
- packages/contracts/src/actions.ts: the EditAction union.
- apps/api/src/lekhak_api/schemas.py: EditAction.
- apps/api/src/lekhak_api/services/ai.py: ACTIONS list, JSON schema, the interpret_command prompt and its guards.

Traps:
- **Order is not in the integrity log.** diffSentences (model.ts) only emits insert/replace/delete when text changes. Moving a sentence ("move this sentence up", 4.2) or inserting in the middle changes order, which today is NOT fingerprinted. A cheater could reorder sentences undetected, and the review would not notice.
  - Design and implement how order is witnessed: for example a new LogOp "move" with the new position, or a position/after-id field hashed only when present.
  - Make verification compare the submitted document's sentence order with the replayed server order, and flag a mismatch.
  - This is a contract and hashing change: follow the vector rules above, and keep pre-Phase-4 chains verifying.
- **Attestation:** "insert after this" must still produce an insert whose words come from a dictation transcript (attest.py). Moves change no words, so they need no transcript; they must still be logged.
- **AI fallback:** new actions must be added to the zod EditAction, the pydantic EditAction, ai.py's ACTIONS and its schema and prompt. Keep the rule that the AI can never introduce words the student didn't say (comes_from_speech).
- **4.5 voice settings:** Sarvam TTS pace is hard-coded to 1.0 in services/sarvam.py. The TTS disk cache key in routers/public.py is model|speaker|language|text, so it must include pace and speaker or cached audio will be wrong. Save settings per student (new columns, migration 0004).
- **4.6:** unit-test every new command in English and Hindi (apps/web/test/editor.test.ts).
- **Phase check (screen off):** prove it with a scripted run through the controller and model (typed "/" commands go through the same parser as spoken ones). If you have a mic, also do it live.

### Phase 5: two engines and offline mode
- **Ask the user first** about model size (the "Model sizes" decision). Tell them the download sizes, e.g. faster-whisper large-v3-turbo is roughly 1.6 GB.
- **Register new models** in ml/__init__.py (default_manager) and wrap them like ml/voiceprint.py. Load in the background, and skip gracefully until ready. Add them to ML_MODELS (config.py and .env.example).
- **Dependencies:** numpy is pinned below 2 because DeepFilterNet needs it (apps/api/pyproject.toml, "ml" dependency group). Check new packages resolve with `uv add --group ml <pkg>`. If they need numpy 2, tell the user (the choice is dropping DeepFilterNet, which is off by default anyway).
- **5.2 IndicConformer:** check licence, size and whether it is gated (needs HF_TOKEN) before downloading; report to the user.
- **5.3 two-engine confidence:** Sarvam returns no word confidences (TranscriptWord.conf is null). Run the local model on the same clip in parallel, as Phase 3 runs voice checks in parallel with Sarvam in routers/candidate.py speech_to_text. Never add waiting for the student.
- **5.4 offline:** when Sarvam is unreachable, transcribe locally. Keep attestation working: the server still records the transcript, with provider set to the local engine.
- **5.5 command matching by meaning** (multilingual-e5-small): keep the rule parser first, then embeddings, then the LLM, and keep all existing guards.
- **5.7 hints for command clips:** /stt in command mode uses keyterms from the paper and the student only. Take the answer's words from the server's own attested transcripts for this session (store.transcripts), not from text the browser sends.
- **Hugging Face downloads can stall.** If huggingface_hub hangs, download with `curl -L -C - <url>` in a retry loop into data/models/<name>/. Weights go under apps/api/data/ (gitignored). Never commit weights.
- **Test with real speech.** Use Sarvam TTS (/api/speech) or Mini LibriSpeech (openslr.org/resources/31, dev-clean-2.tar.gz, about 126 MB, real speakers with transcripts) through the real /api/candidate/stt. Measure word error rate as the Phase 3 A/B did (see 04-phase-3-ml-models.md). Put downloaded datasets outside the repo.
- **Phase check:** with Sarvam unreachable (e.g. a wrong SARVAM_API_KEY or blocked host for the test), a student can still dictate, and the teacher still verifies.

### Phase 6: verifiable on paper
- **6.1 signing key:** generate Ed25519 with the `cryptography` package (already a dependency) on first run, stored like data/secret.key (mode 600, under data/, gitignored). Publish the public key at /api/public-key.
- **6.2 signatures:** WitnessReceipt is a contract shared by TS and Python; add the signature field in both, plus Fits<> and gen:api. Define exactly which bytes are signed, as canonical JSON, and put a test vector in make-vectors.ts so a TypeScript verifier can check it too.
- **6.3 QR code:** the printed answer sheet is the print-only section of apps/web/src/pages/teacher/Review.tsx. Add the QR with a small bundled JS QR library (no CDN; exam halls may be offline).
- **6.4 public /verify page:** no login, and it must not leak answer text or audio. Decide what the QR carries: session id, a hash of the final document, submittedAt and the signature, and verify against those. Rate-limit the public endpoint like the others in deps.py.
- **Phase check:** print (or save as PDF), scan the QR with a phone or paste its contents, and the page says valid. Change one character of the printed text's hash and it says invalid.

## 5. Running and checking things

- **Dev:** `npm run dev` runs the API on 127.0.0.1:8787 and Vite on localhost:5173. Vite binds IPv6 localhost, so use "localhost", not 127.0.0.1, for the web app. API docs are at http://localhost:8787/api/docs.
- **Health:** /api/health shows Sarvam and each model's status (disabled, unavailable, loading, ready or failed). On first start, about 90 MB of Phase 3 weights download in the background. Set ML_MODELS= (empty) to run without models.
- **No local data:** your clone has no apps/api/data/lekhak.db and no demo account. Sign up a teacher at /teacher with an email ending in .test and a password you choose, and record those test credentials only in a local, gitignored file.
- **Submitting in a browser automation pane:** window.confirm dialogs are auto-dismissed, so the Submit button won't work there. Use the keyboard box: type "/submit", then "/yes".
- **Scripted end-to-end runs:** previous phases drove the real API with httpx scripts (login → create student, paper, exam → open → join → /stt with real audio → /log entries with transcriptId → submit → GET /api/teacher/sessions/{id}). Copy that approach; see 03- and 04-*.md for what was checked.
- **uv --directory apps/api run ... changes the working directory** to apps/api. Relative output paths land inside the repo, so use absolute paths and keep scratch files outside the repo.
- **Before finishing each phase,** run all three: npm run typecheck, npm run lint:api, npm test. Also run `npm run build -w @lekhak/web` if you touched the web bundle.

## 6. When you finish each phase, report to the user

- Which tasks are ticked, and which are not and why.
- What you ran to verify each, with the actual numbers.
- Anything you couldn't test (live mic, phone scan).
- The decisions you need from them.
- Then wait for them to say commit or push.
````
