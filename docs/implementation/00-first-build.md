# First build: the full app on a Node backend

- **Commit:** `7e363fa` "Lekhak voice scribe: full app with witness server and Sarvam AI"
- **Status:** working, then replaced by FastAPI in Phase 1. The Node source (`apps/server`) is recoverable from this commit.

## Context

Hackathon brief: a product whose main task is done by speaking, focused on India. Of the ideas ranked, the voice exam scribe was chosen. The product definition (features, limitations and their solutions, roadmap, 36-hour schedule, demo script) lives in the shared doc *Voice Scribe: Product Definition*.

Review feedback on the definition led to two design changes before building:
- The fingerprint chain was only stored in the browser, so it could be rewritten. **Fix:** send every fingerprint to the server as it is made (the witness).
- "No typing path" became "voice-first, with a keyboard fallback", and the privacy wording was made consistent.

## What was built

- Monorepo: `packages/contracts` (zod contracts, hashing, Braille), `apps/web` (React/Vite), `apps/server` (Node).
- The whole teacher and student feature set described in [architecture.md](architecture.md): roster, papers with Sarvam Vision import, exams and rules, live view, witness and verification, encrypted answers and audio, Sarvam STT/TTS/LLM, AI command fallback with sound-alike matching, spoken formulas, Braille, study mode.
- A redesigned frontend (the first version looked too rough).
- Requirement from the start: a real working app, nothing hardcoded or simulated, AI wherever it helps.

## Problems found and fixed in this build

- React StrictMode ran the exam controller's set-up twice; set-up made idempotent.
- Misheard words in "replace X with Y" didn't match the answer; added sound-alike matching against the real text.
- LaTeX backslashes were lost in JSON from the model; added `repair_latex`.
- The live view's SSE connection could go silent; added a reconnect watchdog.

These fixes were carried over into the FastAPI port.
