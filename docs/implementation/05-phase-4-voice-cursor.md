# Phase 4: Cursor-based voice editing

- **Completed:** 28 Nov 2026
- **Branch:** `phase-4-voice-cursor`
- **Goal:** a student who can't see the screen can move around an answer, insert in the middle, reorder sentences and correct them, all by voice, and always hear where they are. Reordering must stay inside the integrity log: before this phase, sentence **order** was not witnessed at all.

## Task status

| Task | State | Summary |
| --- | --- | --- |
| 4.1 Cursor in the editor model | ✅ | Per-question cursor: end of answer, a sentence, or an (empty) paragraph |
| 4.2 New commands | ✅ | go to sentence N / paragraph N / start / end / next / previous; read from here; read sentence / paragraph N; insert after this; move this sentence up / down; delete sentence / paragraph N |
| 4.3 Dictation at the cursor | ✅ | Dictation and formulas insert after the cursor sentence; the cursor follows |
| 4.4 Spoken landmarks | ✅ | "Paragraph 2, sentence 3 of 4." after every move (English wording only) |
| 4.5 Voice settings | ✅ | "Speak faster / slower / normal speed", "change voice", "be brief / normal / detailed"; saved on the student (migration 0004) |
| 4.6 Tests for every command | ✅ | A table of every command in English and Hindi, plus cursor, landmark and order tests |
| Phase check (screen off) | ✅ | Scripted run through parser, model and controller logic; live typed-command run in the browser verified with order "ok" |

## The order problem and how it is fixed

Before Phase 4 each log entry fingerprinted a sentence's **words** (`textHash`), but nothing said **where** the sentence stood. A modified browser could take genuine, witnessed sentences and submit them in a different order (or move one into another paragraph), and every sentence would still verify.

The fix: an **answer layout hash**.

- `layoutOf(document)` = for each answered question (keyed by its number), the list of non-empty paragraphs, each a list of sentence ids. Empty paragraphs are left out, so "new paragraph" followed by nothing doesn't change the layout.
- `layoutHash = sha256(canonicalJson(layoutOf(document)))`, the same in TypeScript (`packages/contracts/src/hash.ts`) and Python (`services/hashing.py`), checked by shared test vectors.
- Every structural entry (`insert`, `replace`, `delete`, and the new `move`) carries the layout hash of the answer **after** the change. `layoutHash` is an optional field, hashed into the entry only when present, exactly like `transcriptId` in Phase 2, so old entries and their hashes don't change.
- A new log op, **`move`**, records a change of structure with no change of words: moving a sentence up or down, or splitting a paragraph. It carries `sentenceId` (the moved sentence), `detail` (`move_up`, `move_down`, `new_paragraph`, `undo`), the command's `audioHash` / `transcriptId` when spoken, and the new `layoutHash`. It carries no `textHash`: moves need no attestation because no words change.
- The **witness refuses** a structural entry without a `layoutHash`, and a `move` that carries a `textHash`.
- **Verification** (`VerifyResult.layout`): the submitted document's layout hash is compared with the latest witnessed one.
  - `ok`: they match.
  - `modified`: they differ. `verify.ok` becomes false and the review banner says the order was changed outside the exam.
  - `unchecked`: a chain from before Phase 4 that has changes but no layout hashes. It still verifies; the review notes that order wasn't checked.

## What was built

### Contracts (`packages/contracts/src/`)

| File | What |
| --- | --- |
| `log.ts` | `LogOp` gains `move`; `LogEntryBody.layoutHash` (optional); `VerifyResult.layout` (`ok` / `modified` / `unchecked`, default `unchecked`) |
| `hash.ts` | `computeEntryHash` includes `layoutHash` only when present; `layoutOf`, `hashLayout` |
| `actions.ts` | Sentence and paragraph refs accept `this`, `last`, a position (`"3"`) or an id; new actions `go_to_sentence`, `go_to_paragraph`, `go_to` (start / end / next / previous), `read_from_here`, `insert_after_this`, `move_sentence` (up / down), `set_voice` |
| `api.ts` | `TTS_SPEAKERS` (the 37 bulbul:v3 voices), `VOICE_CHOICES` (six voices "change voice" cycles through), `PACE_MIN` / `PACE_MAX`, `SpeechSettings`, `CandidateSession.speech`, `SpeechRequest.pace` / `speaker` |
| `scripts/make-vectors.ts` | 5 layout cases, 4 new chain entries (insert with layout, two moves, delete). The 9 old entries and all old sections are byte-identical. |

### Server (`apps/api/src/lekhak_api/`)

| File | What |
| --- | --- |
| `services/hashing.py` | `layout_of`, `hash_layout`, `latest_layout_hash`; `layoutHash` in the optional fields |
| `services/witness.py` | Refuses structural entries without a layout; computes `verify.layout`; `ok` needs layout ≠ modified |
| `schemas.py` | The pydantic side of every contract change above |
| `models.py`, `migrations/versions/0004_speech_settings.py` | Student: `tts_pace`, `tts_speaker`, `verbosity` |
| `routers/candidate.py` | `POST /api/candidate/voice/settings` (saves and returns `SpeechSettings`) |
| `services/sessions.py` | `CandidateSession.speech` from the student's saved settings |
| `services/sarvam.py` | `tts(..., pace, speaker)`; pace clamped to 0.5–2.0 |
| `routers/public.py` | TTS cache key is now `model|speaker|pace|language|text`, so a faster voice never replays cached normal-speed audio |
| `services/ai.py` | AI fallback knows every new action; missing details (which sentence, which direction) are asked for, never guessed. `delete` / `read` without a number now mean "this" sentence, not the last. |

### Web (`apps/web/src/`)

| File | What |
| --- | --- |
| `exam/model.ts` | Cursor per question (`cursors` in editor state); `landmark()`; inserts at the cursor; every new action; moves across paragraph boundaries |
| `exam/parser.ts` | English and Hindi rules for every new command; ordinals ("third"), Hindi number words, Devanagari digits and common mishearings ("to", "for", "won") |
| `exam/controller.ts` | Attaches `layoutHash` to every structural entry; logs a `move` when only the structure changed; speaks landmarks (after middle inserts at normal verbosity, after every dictation at detailed); `changeVoice()` |
| `lib/speech.ts` | Sends pace and speaker to `/api/speech`; the browser fallback voice uses the pace too |
| `pages/teacher/Review.tsx` | Banner when the order was modified; a note when order was unchecked |

## Rules

- "Move this sentence up" at the first sentence of a paragraph moves it to the end of the previous paragraph (and down at the last moves it into the next). At the very start or end it says so and changes nothing.
- After "delete sentence N" the cursor goes to the sentence before it.
- "New paragraph" in the middle of a paragraph splits it at the cursor (a logged `move` with detail `new_paragraph`).
- Undo restores the cursors too, and is logged like any other change (`move` with detail `undo` if only order changed).
- Verbosity:
  - `brief`: short confirmations ("Deleted.", "Replaced."), and only the landmark after a move.
  - `normal`: the landmark plus the sentence arrived at, and a landmark after inserting in the middle.
  - `detailed`: also reads back every dictated sentence with its landmark.
- "Change voice" cycles through six bulbul:v3 voices (shubh, priya, aditya, ritu, rahul, neha). Pace steps by 0.25 between 0.5 and 2.0.

## Measurements

- Sarvam bulbul:v3, probed live: 37 speakers are accepted (the bulbul:v2 names such as `anushka` are rejected), and pace is accepted from 0.5 to 2.0.

## Tests

- `packages/contracts/test/vectors.test.ts`: layout vectors (5 cases) and the extended chain.
- `apps/api/tests/test_order.py`, 7 tests: a spoken move verifies in its new order; reordering outside the exam is caught (words alone would pass); moving a sentence into another paragraph is caught; a logged paragraph split verifies; the witness refuses missing layouts and a move with a text hash; a pre-Phase-4 chain reports `unchecked` and still verifies; `latest_layout_hash`.
- `apps/api/tests/test_cursor.py`: voice settings saved and carried to the next exam (bad pace or a v2 speaker gives 400, no session gives 401); AI fallback for every cursor action, and refusals when a detail is missing.
- `apps/api/tests/test_exam_flow.py`: the speech cache keeps each pace and voice apart.
- `apps/api/tests/test_vectors.py`: layout vectors on the Python side.
- `apps/web/test/cursor.test.ts`, 15 tests: a table of every command in English and Hindi; cursor moves and landmarks; dictation in the middle; moves across paragraphs; a move changes the layout but no words; cursors kept per question; and the **screen-off** test: a whole answer written, reordered, corrected and read back using only commands and spoken feedback.

Total: 130 tests (API 98, contracts 10, web 22).

## Live run

Real Sarvam TTS, real models, typed `/` commands (they go through the same parser as speech):
- Wrote two sentences, `/new paragraph`, a third sentence, `/go to paragraph 1`, `/next sentence`, `/move this sentence down` (heard "Moved down. Paragraph 2, sentence 1 of 2."), `/move it down`, `/replace Akbar with Aurangzeb`.
- `/speak faster` and `/change voice`: `/api/candidate/voice/settings` returned 200 and the session then reported pace 1.25, speaker priya.
- `/where am i`: "Question 1 of 1. Paragraph 2, sentence 2 of 2. 21 words in this answer."
- Submitted with `/submit`, `/yes`. The log held: session_start, 3 inserts, 2 moves (`move_down`, with layout hashes), a replace, submit. The teacher review: `ok: true`, `layout: "ok"`, sentences in the new order.

## Problems found and fixed

| Problem | Fix |
| --- | --- |
| On Windows the server's secret key file was created world-readable (`test_encryption_key` failed at baseline: mode 666) | `config.write_private()`: mode 600 on POSIX, `icacls /inheritance:r /grant:r <user>:F` on Windows. Phase 6 reuses it for the signing key. |
| `deepfilterlib` has no Windows wheel and needs a Rust toolchain, so `uv sync` failed | `deepfilternet` gets the marker `sys_platform != 'win32'` (noise removal is off anyway, 3.3). Lock changed only in markers. |
| `uvicorn --reload` watched `.venv`, restarted when models loaded, and hung on Windows | `dev:api` uses `--reload-dir src`. Reloads with models loaded are still unreliable on Windows; restart by hand after source edits. |
| ECAPA failed with WinError 1314: SpeechBrain symlinks weights from the Hugging Face cache, and Windows refuses symlinks without Developer Mode | `local_strategy=LocalStrategy.COPY` |
| The TTS cache key had no pace or speaker | Added both (the handoff's trap) |
| "Delete that" deleted the last sentence, not the one at the cursor | `ref: 'this'` (and the AI fallback's default is `this`) |

## Open points

- **No live microphone** was used: spoken commands were checked through the parser tests and typed commands, not real speech recognition of each command.
- Landmarks and confirmations are spoken in **English only**, even for Hindi answers.
- A Hindi student's command words are parsed, but Sarvam's Hindi TTS of the English landmark was not judged by a Hindi speaker.
- Moving a sentence to a **specific** position ("move this after sentence 1") is not supported; only up / down, one step at a time.
- Order is witnessed per whole answer document. A tampered order is reported, but the review doesn't yet show *which* sentences moved.
