# Demo polish and manual test checklist

- **Completed:** 29 Nov 2026, on top of `group-c-fixes` (`7c7e175`)
- **Branch:** `finish-polish`

## What changed
- Every page has its own title; teacher pages show loading, error and empty states; failed deletions are reported; errors are announced.
- Server errors without a message are explained in words. The exam page's load error offers **Try again** and **Join again**.
- Accessibility: the word-list inputs (voice profile, subject vocabulary) have labels; question buttons say how many sentences they hold; the new-exam page without papers has a heading; Space on a playable sentence no longer scrolls.
- README: features, screenshots, quick start without the voice models, known limitations.
- [manual-testing.md](../manual-testing.md): the checks that need a microphone, a second laptop or NVDA.
- `LEKHAK_ML=0 docker compose build` now works (the compose file no longer forces the models in).

## Bugs found and fixed
- The second-opinion check matched parts of words ("art" in "start"): `\p` in a template string had lost its backslash. Now `containsWord`, with a test.
- The invigilator was told "changes are waiting to sync" when a check-in landed during a normal save. Only changes already waiting at the previous check-in count now.
- Pasting a whole verify link into `/verify` failed; both the link and the code work.

## Left as limitations
B4 (streaming recognition) and B8 (an offline exam-box server for halls with no internet that syncs results to the school's server later) were not started: large changes to the attested path a day before the deadline. C9 is future research.

## Checked
API 175, contracts 14, web 49, kiosk 3, Playwright 3 (NVDA spec skipped). All screens reachable without a microphone were walked in Chrome. `npm run dev` served the app from a fresh clone with the voice models off. `LEKHAK_ML=0 docker compose up --build` from that clone gave a healthy 534 MB container that served the app and created a teacher account; The default image with the voice-model libraries (3.02 GB) was then built, and with the local weights mounted and downloads off, VAD, voiceprint, anti-spoofing, Whisper and command matching all reported ready, both in the container and outside it. No speech was run through them.
