# Decisions and lessons

## Decisions

| Date | Decision | Reason |
| --- | --- | --- |
| Nov 2026 | Build the voice exam scribe (idea #5) | Clear user need in India, strong demo, speech is the core task |
| Nov 2026 | Send every fingerprint to a witness server as it's made | A chain kept only in the browser can be rewritten |
| Nov 2026 | Voice-first with a keyboard fallback (not "no typing") | Some students and situations need it; typed text is labelled |
| Nov 2026 | TypeScript for the web app; Sarvam for all AI (one key) | Indian languages and voices; one provider keeps setup simple |
| Nov 2026 | Real working app, nothing hardcoded or simulated | Requirement from the team |
| 28 Nov 2026 | Move fully to FastAPI, no hybrid backend | Upcoming ML work is Python-first; two backends double the moving parts |
| 28 Nov 2026 | Python 3.12 | Several ML libraries lag on 3.13 |
| 28 Nov 2026 | Keep the same API paths and shapes in the port | The web app barely changes; parity is easy to check |
| 28 Nov 2026 | Shared hash test vectors checked by both languages | If browser and server hash differently, verification breaks silently |
| 28 Nov 2026 | Generate web types from OpenAPI plus a compile-time fit check | Catches API drift at type-check time instead of in the browser |
| 28 Nov 2026 | The AI only returns an `EditAction`; code checks it | The AI must never add words the student didn't say |
| 28 Nov 2026 | Attest transcripts by server record, not a signed id | The server looks the id up in its own table (scoped to the session), which also gives it the words; a signature would only prove the id was issued |
| 28 Nov 2026 | `transcriptId` hashed only when present | Chains written before Phase 2 keep their fingerprints |
| 28 Nov 2026 | Compare words, not exact text, at verification | The browser splits sentences, capitalises and applies strict-mode punctuation; word comparison is robust to all three without porting that code to Python |
| 28 Nov 2026 | `/stt` stores the audio clip itself | The transcript and the clip it came from are recorded together; one upload instead of two |
| 28 Nov 2026 | Voice checks only flag, never block or fail verification | Models make mistakes; a teacher listening to the clip decides |
| 28 Nov 2026 | Free-talk enrolment, not a read-aloud passage | A blind student can't read a passage; talking about anything for 30 s works for everyone |
| 28 Nov 2026 | Keep only the voiceprint, never the enrolment audio | Less sensitive data; the voiceprint is all the check needs |
| 28 Nov 2026 | Voiceprint threshold 0.30, spoof threshold 0.90 | Measured on 26 real speakers and 24 synthetic voices; both lean towards fewer false flags on honest students |
| 28 Nov 2026 | Noise removal off by default | DeepFilterNet made Sarvam's word errors worse in A/B (babble 0 dB: 22% → 50%) |
| 28 Nov 2026 | Score clips while Sarvam transcribes | Runs in parallel on the model threads, so voice checks add no waiting |
| 28 Nov 2026 | Bundle the VAD model and ONNX runtime, no CDN | Exam halls may be offline |
| 28 Nov 2026 | Models load in the background; features skip checks until ready | The API must start instantly and never wait on a download |
| 28 Nov 2026 | Witness order with a whole-answer layout hash on every structural entry | One hash covers every kind of reorder (move, split, insert in the middle) and verification is a single comparison; per-sentence position fields would need replay logic in both languages |
| 28 Nov 2026 | A new `move` op for order-only changes, with no text hash and no transcript | No words change, so there is nothing to attest; the change still has to be in the chain |
| 28 Nov 2026 | Empty paragraphs are not part of the layout | "New paragraph" then nothing would otherwise make a log entry for no visible change |
| 28 Nov 2026 | Chains without layout hashes report order "unchecked" and still verify | Stored chains from before Phase 4 must keep verifying |
| 28 Nov 2026 | "Delete that" means the sentence at the cursor | With a cursor, "that" is where the student is, not the end of the answer |
| 28 Nov 2026 | Spoken landmarks in English only, for now | Hindi wording needs a native speaker to check; commands are already parsed in both |
| 28 Nov 2026 | "Change voice" cycles six voices; the API accepts all 37 | A spoken list of 37 is unusable; six clear voices covers male and female choices |
| 28 Nov 2026 | Speech settings saved on the student, not the session | The same student needs the same voice in every exam |
| 28 Nov 2026 | Whisper `small` by default, not `large-v3-turbo` | Turbo took 8.5 s per 4 s clip on a laptop CPU; small 2.2 s with the same English accuracy on our clips |
| 28 Nov 2026 | The second opinion arrives after the reply | Even small is slower than Sarvam (0.3 s); waiting would slow every sentence |
| 28 Nov 2026 | Second opinion in English only | Whisper heard Hindi with 25–54% word errors; it would underline correct words |
| 28 Nov 2026 | Fall back to the local engine on any Sarvam failure | A student mid-exam needs words, whatever the reason (network, key, quota) |
| 28 Nov 2026 | e5 matches only commands without content | Words and numbers need the language model's guards; a wrong "submit" or "delete" is worse than asking |
| 28 Nov 2026 | Command hints come from the server's transcripts | The browser could send any words; the server's record is what the student said |
| 28 Nov 2026 | Skip IndicConformer until there's an HF token | Gated model; same situation as pyannote |
| 28 Nov 2026 | Ed25519 signatures from `cryptography`, checked in the browser with Web Crypto | Small keys and signatures (fit a QR code), deterministic (testable with shared vectors), no extra browser library |
| 28 Nov 2026 | The printed seal holds hashes and counts, not answers | The QR code and the public page can be shown to anyone |
| 28 Nov 2026 | The payload travels in the URL fragment (`/verify#…`) | Browsers don't send fragments to servers, so codes don't end up in access logs |
| 29 Nov 2026 | Invigilator actions are logged by the candidate's browser as `event` entries | The chain records when the student was told, with no new log op and no hashing change |
| 29 Nov 2026 | The exam page polls `/pulse` every 5 s instead of a stream | Simple, survives network drops; 5 s is fine for pauses and announcements |
| 29 Nov 2026 | Export answer sheets as HTML, not PDF | Every Indian script renders in a browser; a server PDF needs embedded fonts per script |
| 29 Nov 2026 | AI marking: the model lists points with marks, code adds them | Asked for one number, it contradicted its own reason |
| 29 Nov 2026 | Password reset by admin-issued one-time links, no email service | Decided by the team; works offline and needs no new account |
| 29 Nov 2026 | Envelope encryption: a data key per session and per student | Rotating the master key re-wraps 32-byte keys, not hours of audio; deleting one session's key makes every copy of its data unreadable |
| 29 Nov 2026 | Keep reading pre-Phase-8 data instead of a forced migration | Upgrades never block on re-encrypting audio; `keys rewrap` moves old data when the operator chooses |
| 29 Nov 2026 | Don't rotate the answer-sheet signing key with the master key | Printed QR codes name the signing key; rotating it needs a published list of old public keys |
| 29 Nov 2026 | Retention deletes audio only, counted from when the exam is closed | Verification never needs audio; answers and transcripts are the record |
| 29 Nov 2026 | No local copy on plain-http pages rather than an unencrypted one | Browsers have no Web Crypto there; the server holds every witnessed entry anyway |
| 29 Nov 2026 | Docker before the rest of Phases 8–10 | The live link and Docker template are hackathon deliverables (team decision) |
| 29 Nov 2026 | CPU-only PyTorch on Linux via a uv index; DeepFilterNet in its own group | The default Linux wheel pulls several GB of CUDA; DeepFilterNet has no Windows wheel and is off by default |
| 29 Nov 2026 | Diagrams stored as Mermaid text but drawn by a small SVG view | The Mermaid library is a large bundle for a few boxes and arrows; the text stays portable |
| 29 Nov 2026 | Diagram labels attested like voice edits; only the editor's exact Mermaid shape accepted | A diagram must not become a way to put unspoken words in an answer |
| 29 Nov 2026 | Kiosk outside the npm workspaces | The normal install shouldn't download Electron (about 100 MB) for everyone |
| 29 Nov 2026 | Join limit per seat (address + code + roll) with a high per-address ceiling | A whole exam hall often reaches the server from one address; a per-address limit turned 70 of 100 students away |
| 29 Nov 2026 | Lock SQLite for writing only on the busy write paths | Locking every transaction blocked a request that waits on a background writer |
| 29 Nov 2026 | A speech choice (Lekhak voice / my screen reader) instead of always-live regions | NVDA repeated every message Lekhak spoke |
| 29 Nov 2026 | Browser tests use the installed Chrome | No Playwright browser download; Edge works too |

## Decisions, 29 Nov 2026 (after Phase 10)

| Decision | Reason |
| --- | --- |
| One device per exam session; each join signs the others out | Stops a second device writing into a student's exam; the join count tells the invigilator when it happened |
| Voice set-up locked after the first dictation | A mid-exam re-enrolment would let a helper speak "as" the student |
| A spoken (`voice`) entry may only add a sentence | Dictation never edits; changes need a spoken command, whose words attestation checks |
| The AI may only write words heard exactly | A spelling "correction" puts unsaid words in the answer, which attestation flags anyway |
| Run IndicConformer with our own loader, not `trust_remote_code` | Same steps, no downloaded code executed |
| Second voice flagged at 0.5 s | 0 false flags on 127 single-speaker clips; catches most whispering |
| Hindi/Marathi second opinions only with IndicConformer loaded | Whisper alone (61% word errors in Hindi) would flag correct words |

## Still to decide

- Model sizes for school laptops (default `large-v3-turbo` for Whisper).
- Final product name and core Indian language (Hindi or Marathi).
- Student interviews, for pitch quotes and accuracy figures.

## Lessons

- **Test the exact flow in a browser, not just the tests.** The `.test` email bug and the empty vocabulary list only showed up in the run-through.
- **LLM output is nondeterministic.** Always validate it and have a retry or fallback (empty vocabulary list, LaTeX escapes lost in JSON).
- **JSON eats backslashes.** LaTeX from a model needs repair (`\frac` arrives as a form-feed + `rac`).
- **Hashing must be byte-identical across languages.** Unicode normalisation, odd spaces and number formatting are the usual traps; test vectors catch them.
- **React StrictMode runs effects twice.** Anything with side effects (mic, session set-up) must be idempotent.
- **SSE connections go quiet without errors.** Use pings plus a client-side watchdog.
- **Vite binds to IPv6 `localhost`.** Use `localhost`, not `127.0.0.1`, for checks.
- **Clean up dev servers you start.** A leftover process blocked port 8787.
- **The browser pane dismisses `window.confirm`.** Use the typed `/submit` then `/yes` flow to submit in automated browser checks.
- **Measure before choosing a threshold.** The anti-spoofing model's default 0.5 would have flagged 7.7% of honest clips; 0.9 flags 1.5%.
- **Old models meet new libraries.** DeepFilterNet needed numpy < 2 and a shim for a removed torchaudio module; SpeechBrain and AASIST worked as is.
- **Hugging Face downloads can stall.** Plain `curl -C -` with retries was more reliable than the hub client here.
- **Focus the button the spoken instructions refer to.** The consent screen first focused its heading, so "press Enter to agree" did nothing.
- **Measure on many speakers before trusting a model.** pyannote looked weak on 4 samples (2/4 whispers caught) and good on 26 (81%).
- **New libraries break old models in small ways.** pyannote 3.4 needed three shims (removed names, a renamed argument, PyTorch's safe loading); each was contained rather than downgrading the stack.
- **A model folder is named after its slot.** A test copy in another folder meant a second 2.3 GB download; keep test downloads where the app looks.
- **Test with real speech where possible.** Generating a voice with `/api/speech` and sending it back through `/stt` exercises real Sarvam transcription without a microphone.
- **Words are not the whole answer.** Fingerprinting each sentence's text missed its position; a reorder of genuine sentences verified. Ask what the attacker can change that the hash doesn't cover.
- **Windows needs its own checks.** `chmod 600` does nothing there (use an ACL), SpeechBrain's symlinks need Developer Mode (copy instead), some packages have no wheel (platform marker), and `uvicorn --reload` must not watch `.venv`.
- **Cache keys must include every input.** The TTS cache keyed on text alone would have replayed normal-speed audio after "speak faster".
- **A threshold on similarity scores isn't enough.** e5's scores bunch up near 1; the gap to the next different answer, and examples of what *not* to match, decided it.
- **Check "no difference" rules live.** The spelling-variant rule hid "rebuilt"/"rebuild"; a live clip showed it.
- **Feed real audio into the browser.** Replacing `getUserMedia` with a stream of real TTS exercised VAD, upload, transcription and the UI without a microphone.
- **Check a vendor's current parameter list.** bulbul:v3 rejects the bulbul:v2 speaker names; probing the live API settled the list.
- **A bare `python` can hang a Windows shell.** It may be the Store stub waiting for input; always call the venv's interpreter.
- **Put a type and a key id inside everything you sign.** Otherwise a receipt signature could be presented as a submission, and a rotated key is invisible.
- **Keep what anyone may see separate from what only the teacher sees.** The printed seal holds hashes and counts; the answers never leave the review page.
- **Ask for the reasoning before the number.** A JSON field the model writes first is decided before it has thought; better still, let code do the arithmetic.
- **Counts that mean one thing must filter for it.** "Screen exits" counted every `event`; new kinds of event made it wrong.
- **Migration round-trips on a dev database lose data in the new columns.** Run them on a copy.
- **Killing uvicorn on Windows can leave its worker holding the port.** Kill the child `python.exe` too.
- **Never take the client's address from a header anyone can send.** `X-Forwarded-For` let one client look like forty and beat every rate limit; trust it only from your own proxy.
- **A limiter that empties itself when full can be emptied on purpose.** Drop finished windows, not live ones.
- **A dependency imported at module level is not optional.** The lean Docker image crashed on `import numpy`, which only the ML group installed.
- **`uv run` syncs first.** `npm run gen:api` quietly started a 3 GB ML install on a machine set up without it; call the venv's Python directly there.
- **Copy SQLite with its backup API.** In WAL mode a plain file copy can miss the newest rows (the copy looked empty).
- **Docker layers keep caches.** The uv download cache doubled the image (4.6 GB → 2.6 GB with `UV_NO_CACHE=1`).
- **Keep the old key before writing the new one.** Rotation saves the retired key first, so a crash at any step leaves everything readable.
- **Read the whole console after adding a CSP.** A filtered check passed while the page's own Google Fonts were blocked; it showed up in the next phase.
- **Test the instructions against the parser.** Every spoken practice instruction has an example the tests feed to the real command parser.
- **Load-test the way a hall connects.** One school network means one address; per-address limits that look safe for the internet block a classroom.
- **SQLite WAL: a reader can't become a writer after someone else wrote.** busy_timeout doesn't help; start write transactions with a write.
- **Listen with a screen reader, or read its log.** Live regions plus our own voice meant everything twice; NVDA's IO log showed it without anyone listening.
- **Try deploy instructions from outside.** The live-link setup downloaded from GitHub, but the repo is private: a fresh server got 404. The code is now sent from a laptop (`deploy/public/send.sh`), or fetched with a read-only token.
- **Don't lock what you then wait on.** Taking the write lock for a request that waits for a background writer is a deadlock until the timeout.

## Rules we follow

- Never commit `.env` or the Sarvam key.
- Tick a task in `TASKS.md` only when its "Done when" line is verified.
- After changing hashing, regenerate the vectors and run both test suites.
- After changing API schemas, run `npm run gen:api` and `npm run typecheck`.
