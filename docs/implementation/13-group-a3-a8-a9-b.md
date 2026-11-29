# Rest of group A (A3, A8, A9) and group B

- **Completed:** 29 Nov 2026, on top of `group-a-fixes` (`79a51a2`)
- **Branch:** `group-a-b-fixes`
- **Source:** the audit in `improvements.md` (section 2, groups A and B), checked against the code first

## What changed

| # | Fix | Where |
| --- | --- | --- |
| A3 | Lekhak's own spoken feedback (time left, paused, couldn't hear, undone, submit, …) now comes in Hindi and Marathi when that's the student's language, with Marathi command rules (`X ऐवजी Y लिहा`, `शेवटचे वाक्य पुसा`, `पुढचा प्रश्न`, `सबमिट करा`, `होय`/`नाही`, …). The AI's editing feedback is still English | new `exam/messages.ts`; `exam/parser.ts`; `exam/controller.ts` `tr()` / `sayIn()` |
| A8 | HTTPS for the classroom network: Caddy with its own local certificate authority in front of Lekhak, an http→https redirect, secure cookies, and a guide to installing the hall's root certificate on student laptops | `deploy/hall/Caddyfile`, `docker-compose.hall.yml`, `docs/hall-https.md` |
| A9 | When the network drops, spoken clips wait on the page and are resent with backoff (up to 30 s). The student hears that recordings are waiting; late commands are not run but the student is asked to say them again. Not queued when speech isn't configured | `exam/controller.ts` (`queueClip`, `scheduleResend`, `useClip`); pill in `pages/Exam.tsx` |
| B1 | Optional joining PIN per student (4–8 digits, hashed like a password). A missing or wrong PIN gets the same 403 | `schemas.py`, `models.py`, `services/store.py`, `routers/candidate.py`, `Students.tsx`, `Join.tsx` |
| B2 | The exam clock starts when the student presses Start (or first writes), not at join; the gap is capped at 10 minutes | `services/timing.py` `start_clock`, `POST /api/candidate/start` |
| B3 | The invigilator sees "offline 40 s ago" and "3 not synced" per student, from the 5-second pulse | `pulse` in `routers/candidate.py`, `pages/teacher/ExamLive.tsx` |
| B5 | A transcript's words can't be spent twice: if dictated sentences use more of a word than the clip contained, those sentences are unattested | `services/attest.py` `overused`, `services/witness.py` |
| B6 | Built-in rule presets: DEPwD 2018 compensatory time (20 min per hour, sourced), language paper, practice run | `exam/presets.ts`, `ExamNew.tsx` |
| B7 | `python -m lekhak_api.keys rotate-signing`: a new answer-sheet signing key; old printed QR codes still verify through the retired public keys (`/api/public-key` lists them as `previous`) | `services/signing.py`, `services/seals.py`, `keys.py`, contracts `signing.ts` |
| B9 | CI on GitHub Actions: typecheck, ruff, all JS and kiosk tests, pytest (no ML group), build, Playwright | `.github/workflows/ci.yml` |
| B10 | Live-view updates are batched: at most one per student every 0.5 s, built when sent | `services/live.py` `Coalescer`, `_publish_soon` |
| B11 | The load test can dictate real `.wav` clips through speech recognition (`--clips DIR`); `e2e/server.mjs --with-sarvam --port N` keeps the Sarvam key | `loadtest.py`, `e2e/server.mjs` |

Migration `0010_clock_start` adds `exam_sessions.clock_started_at`, `last_seen_at`, `unsynced` and `students.pin_hash` (upgrade → downgrade → upgrade checked on a fresh database).

## Speech load test (B11)

20 candidates at once, 3 spoken sentences each (three 16 kHz SAPI clips), real Sarvam, laptop server, burst (no pause):

| request | count | median | p95 | worst | errors |
| --- | --- | --- | --- | --- | --- |
| stt | 60 | 5.9 s | 9.7 s | 14.0 s | none |
| log | 80 | 0.40 s | 3.4 s | 7.0 s | none |
| submit | 20 | 0.10 s | 0.44 s | 0.55 s | none |

Submitted 20 of 20, verified 20 of 20. This is a worst case: every student speaks at the same instant. Real students pause between sentences, and the recognition time is mostly Sarvam's.

## Not done (from group B)
- **B4** streaming recognition (words appear while speaking): large; needs Sarvam's streaming API.
- **B8** an offline **exam-box** server for halls with no internet that syncs results to the school's server later: large. (An earlier version of this line called it "formula / table boxes"; that was a misreading of `improvements.md`.)

## Not checked in a browser
- A9 resend (needs a microphone or fake audio with the network cut), A3 spoken Hindi/Marathi (the messages are unit-tested, not listened to), A1's tone with the second engine (needs the ML group).

## Tests
- API `tests/test_group_b.py`: B5 ×2, B2 ×2, B3, B10, B7, B1. Full suite 169 passed.
- Web: Marathi commands; every message exists in all three languages; built-in presets. 41 passed. Contracts 14 passed (incl. a retired-key seal).
- Hall HTTPS tested in WSL Docker: 200 with the hall root, Secure cookie and HSTS, 301 from http, refused without the root, real client IP logged.
- Playwright: 3 passed (NVDA spec skipped without NVDA). The PIN hint was reworded so "Roll number" stays one label.
