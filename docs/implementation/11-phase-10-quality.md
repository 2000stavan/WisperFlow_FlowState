# Phase 10: Quality and delivery (plus finishing 9.3 and 9.4)

- **Completed:** 29 Nov 2026 (10.3 finished the same day on macOS: see the 10.3 section)
- **Branch:** `phase-10` (stacked on `phase-9`)
- **Goal:** prove the whole thing works the way a school would use it: a browser test of the full exam, 100 students at once, one-command delivery, docs and a demo script that match the build. Also: run the kiosk and do the screen-reader pass, both left open in Phase 9.

## Task status

| Task | State | Summary |
| --- | --- | --- |
| 10.1 Playwright end-to-end | ✅ | Teacher sign-up → student → paper → exam → open; student joins, types, `/replace`, submits; review says **Verified.**; plus a CSRF refusal. Runs in the installed Chrome (no browser download) |
| 10.2 Load test, 100 candidates | ✅ with a change | `python -m lekhak_api.loadtest` (asyncio + httpx, not k6/Locust). Found and fixed two real failures; after the fixes 100 of 100 submitted and verified |
| 10.3 Docker Compose | ✅ | `docker compose up --build` on macOS with the voice models loaded in the container; load test, a spoken exam with real Sarvam, and a down/up restart all passed |
| 10.4 README, team guide, demo script | ✅ | `docs/demo-script.md` checked against this build; README, HANDOVER, setup guide updated |
| 9.3 Kiosk (from Phase 9) | ✅ | Electron 45.5 installed and run: Lekhak loads; `window.open` refused; navigating away blocked; microphone granted, camera refused |
| 9.4 NVDA (from Phase 9) | ✅ with a caveat | NVDA 2025.3.2 (portable, silent voice, speech logged) during a keyboard walk-through; found double speech and chatter, fixed with a speech choice; a person should still listen once |

## 10.1 Browser tests

- `playwright.config.ts` + `e2e/server.mjs`: a fresh API (temporary data folder, no models, **no Sarvam key**, so no paid calls) serving the built web app on :8799; Chrome via `channel: 'chrome'` (`PW_CHANNEL=msedge` for Edge), muted.
- `e2e/exam.spec.ts`:
  - **Full exam:** the teacher does everything through the UI; the student joins in a second browser context, opens the keyboard box, writes two sentences, `/replace weak with feeble`, checks "Saved to server", checks the IndexedDB copy is `version 3` ciphertext with no answer text, `/submit`, `/yes`; the teacher sees "Submitted", opens the review, **Verified.**, the corrected sentence, and the CSP header.
  - **CSRF:** a signed-in teacher's change without the token gets 403.
- Headless Chrome may never finish speaking, and the exam page waits for speech, so the test ends each utterance at once (`speechSynthesis.speak` stub).
- `npm run build -w @lekhak/web && npm run e2e`: 2 passed in about 15 s.

## 10.2 Load test

`apps/api/src/lekhak_api/loadtest.py`: creates a teacher, imports N students by CSV, a paper and an open exam; one teacher watches the live feed; N candidates each join, load the session, log `session_start` and one hash-chained `insert` per sentence (with its layout), autosave every 5 sentences, and submit with the chain. Typed entries, so it measures the witness, not speech recognition. `--pause` spaces sentences like dictation.

**First run (100 × 20, as fast as possible):** 70 of 100 joins refused (429) and "database is locked" 500s.
1. **Join limit:** 30 per minute per address. A whole hall usually reaches the server from one address (school network, or a classroom server), so 70 students were turned away. Now: 10 per minute per seat (address + code + roll number) and 600 per minute per address (still stops code guessing).
2. **SQLite "database is locked":** in WAL mode a transaction that has read cannot become a writer after another writer committed; SQLite fails at once (busy_timeout doesn't apply). `Store.write_lock()` ends any read transaction and starts with a write that changes nothing, so the transaction waits its turn for the lock; used by the witness, autosave, join, transcript storage and submit. (Taking the lock on *every* transaction was tried first and broke the second-opinion request, which waits on a background writer.) busy_timeout raised to 30 s.

**After the fixes** (one uvicorn worker, SQLite, this Windows laptop, no models):

| Run | Requests | Join median / p95 | Log entry median / p95 / worst | Autosave median / p95 | Submit median / p95 | Errors | Verified |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 100 × 20, as fast as possible | 2,800 in 119 s (23/s) | 2.6 s / 7.4 s | 3.1 s / 10.9 s / 26 s | 2.5 s / 9.9 s | 1.3 s / 6.1 s | none | 100 of 100 |
| 100 × 10, a sentence every ~5 s (dictation pace) | 1,600 in 75 s | 2.5 s / 7.1 s | **220 ms** / 2.0 s / 9.1 s | 180 ms / 1.2 s | 170 ms / 0.5 s | none | 100 of 100 |

At dictation pace the witness keeps up comfortably; the slow moment is 100 students joining in the same second (median 2.5 s). The burst run is a worst case (2,000 sentences in two minutes). For bigger halls: Postgres (`DATABASE_URL`) and a lighter live-feed update per entry (open point). Speech recognition under load was not measured (it needs Sarvam calls or the local Whisper model per clip).

## 9.3 Kiosk, run

`desktop/kiosk`: `npm install` (Electron 45.5.0, 373 MB unpacked), then `LEKHAK_SMOKE=1` (a hidden window that runs the same code without kiosk mode, tries to escape and quits) against the local server:

```
loaded http://localhost:8787/join · title "Lekhak · Voice Scribe" · window.open → null
location → https://example.com/ … still http://localhost:8787/join
microphone: granted · camera: refused (NotAllowedError)
```

Full-screen kiosk mode itself was not shown on screen (it would take over the machine until Ctrl+Alt+Shift+Q).

## 9.4 NVDA, run

NVDA 2025.3.2 (signed by NV Access), as a portable copy in a temporary folder, with the **silence** voice and speech logged (`IO` level), during a keyboard walk-through in headed Chrome (`e2e/nvda.spec.ts`, `NVDA_WALKTHROUGH=1`). NVDA was quit after each run.

**What NVDA said before the fix:**
- Join page fine: "Exam code, Six letters and numbers, for example K7M2QX, edit, required"; "Roll number, edit, required".
- **Double speech:** every Lekhak message ("Replaced. The later Mughal rulers were feeble.", "Box Sun added. 1 box.", "Submitted…") came from Lekhak's own voice and again from NVDA reading the status line.
- **Chatter:** each sentence also produced "Saving 1…", the sentence, "Your answer", "Saved to server".

**Fix:** a speech choice in the display controls: **Speech: Lekhak voice** (default; the status line and answer aren't live regions, so NVDA stays quiet for messages) or **Speech: my screen reader** (Lekhak doesn't speak; NVDA reads the status line and new sentences). The save pill is announced only when offline. The exam page's title names the exam.

**After the fix, the same walk-through:**
- Lekhak voice: NVDA said nothing on the exam page apart from focus; no repeats.
- My screen reader: NVDA read "The later Mughal rulers were weak.", "Replaced. The later Mughal rulers were feeble.", "Diagram with 1 box: Sun. No arrows yet.", "Box Sun added. 1 box." once each (a replaced sentence is also read from "Your answer").

Caveat: this is NVDA's own log of what it would say, not a blind student using it; browse-mode navigation and real dictation with NVDA running weren't tried.

## What was built

| File | What |
| --- | --- |
| `playwright.config.ts`, `e2e/server.mjs`, `e2e/exam.spec.ts`, `e2e/nvda.spec.ts` | Browser tests and the NVDA walk-through |
| `apps/api/src/lekhak_api/loadtest.py` | Load test |
| `apps/api/src/lekhak_api/services/store.py` (`write_lock`), `witness.py`, `routers/candidate.py`, `services/submission.py`, `db.py` | SQLite writers wait instead of failing |
| `apps/api/src/lekhak_api/deps.py`, `routers/candidate.py` | Join limits per seat and per address |
| `apps/web/src/lib/prefs.tsx`, `lib/speech.ts`, `pages/Exam.tsx` | Speech choice; live regions follow it; quiet save pill; page title |
| `desktop/kiosk/main.cjs` | `LEKHAK_SMOKE=1` |
| `docs/demo-script.md` | The demo, checked against this build |

## Tests

200: API 147, contracts 13, web 35, kiosk 3, browser (Playwright) 2. `npm test` runs all but the browser tests (`npm run e2e`, after building the web app).

## Problems found and fixed

| Problem | Fix |
| --- | --- |
| 70 of 100 students couldn't join (429): the join limit was per address | Per seat, with a high per-address ceiling |
| "database is locked" under 100 writers (SQLite WAL lock upgrade) | `write_lock()` on the busy write paths |
| `BEGIN IMMEDIATE` on every transaction blocked the second-opinion request behind its own background writer | Only on the write paths |
| NVDA double speech and save-status chatter | Speech choice; live regions follow it |
| NVDA ignored a hand-written settings file (missing `schemaVersion`) and started with its real voice | `schemaVersion = 18`; quit at once and restarted silent |
| Playwright `getByLabel('Question')` matched "Move question 1 up" | Exact labels |

## 10.3 Docker Compose (finished on macOS)

Run 29 Nov 2026 on macOS (Docker Desktop 29.8, Compose v5.6, Apple M4, linux/arm64): `docker compose up --build` built the image in 2 min 41 s (2.31 GB, CPU-only PyTorch) and served health 200 with Sarvam connected; inside the container the voice models downloaded into the volume (1.1 GB) and all five enabled models reached `ready` (vad, voiceprint, spoof, whisper, commands; 1.46 GB RAM). Load test against the container: 30 × 10, 480 requests, no errors, 30/30 verified. A spoken exam through the container with real Sarvam STT: consent, a 30 s enrolment (26.6 s of speech), the enrolled student `match` (0.6546, identical to the host), another speaker `check`, a TTS clip `check`; verified. After `docker compose down` and `up`: models reloaded from the volume without downloading, the review still verified, the audio decrypted (200), `secret.key` and `signing.key` mode 600, CSP served, and the browser compiled the bundled VAD WebAssembly under that CSP. Note: Compose reads the Sarvam key from `apps/api/.env` only; a key exported in your shell is not passed into the container.

## Open points

- 9.5 live microphone (a person, the demo laptop).
- Live-feed updates per log entry are heavy at 100 students (several queries each); batch them.
- Postgres for halls much bigger than 100.
- A person listening with NVDA, including browse mode.
