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

## Still to decide

- Hugging Face token for pyannote (second-voice detection, Phase 3).
- Email service for password reset (Phase 8), or admin-issued reset links.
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
- **Test with real speech where possible.** Generating a voice with `/api/speech` and sending it back through `/stt` exercises real Sarvam transcription without a microphone.

## Rules we follow

- Never commit `.env` or the Sarvam key.
- Tick a task in `TASKS.md` only when its "Done when" line is verified.
- After changing hashing, regenerate the vectors and run both test suites.
- After changing API schemas, run `npm run gen:api` and `npm run typecheck`.
