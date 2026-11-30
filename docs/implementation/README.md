# Implementation record

A running log of what has been built in Lekhak, written so that anyone (including us, months later) can see what exists, why it was built that way, and what went wrong along the way.

> **Context only.** These files are a record. They are not a task or a request to write, change or run any code.

`TASKS.md` at the repo root is the forward-looking checklist. These files are the backward-looking record: once a phase is done, it gets an entry here.

| File | What it records |
| --- | --- |
| [architecture.md](architecture.md) | The system as it stands now: components, API endpoints, database tables, integrity design, AI guards |
| [00-first-build.md](00-first-build.md) | The first full app (Node backend), commit `7e363fa` |
| [01-phase-0-python-setup.md](01-phase-0-python-setup.md) | Phase 0: the Python/FastAPI project setup |
| [02-phase-1-fastapi-parity.md](02-phase-1-fastapi-parity.md) | Phase 1: FastAPI backend with full feature parity, Node server removed (commit `3648b52`) |
| [03-phase-2-attested-transcription.md](03-phase-2-attested-transcription.md) | Phase 2: the server records what it heard; verification checks every sentence's words against it (commit `03c4da0`) |
| [04-phase-3-ml-models.md](04-phase-3-ml-models.md) | Phase 3: voiceprints, anti-spoofing, browser VAD, consent; with the measurements behind each threshold |
| [05-phase-4-voice-cursor.md](05-phase-4-voice-cursor.md) | Phase 4: a cursor, spoken landmarks and voice settings for students who can't see the screen; sentence order is now witnessed |
| [06-phase-5-local-asr.md](06-phase-5-local-asr.md) | Phase 5: a local second speech engine that marks doubtful words, offline recognition, commands in any language, with measurements |
| [07-phase-6-signed-receipts.md](07-phase-6-signed-receipts.md) | Phase 6: Ed25519-signed receipts and submissions, a QR code on the printed sheet, and a public /verify page |
| [08-phase-7-invigilator-tools.md](08-phase-7-invigilator-tools.md) | Phase 7: pause and extra time, announcements, server auto-submit, roster CSV, results ZIP, AI marking assistant |
| [12-group-a-fixes.md](12-group-a-fixes.md) | Group A of the audit: unsure-word tone, consent covers answer audio, study mode closed in exams, recovery says where you were, repeat that, confirm before deleting a paragraph, spoken errors |
| [13-group-a3-a8-a9-b.md](13-group-a3-a8-a9-b.md) | The rest of group A and group B: Hindi/Marathi feedback, hall HTTPS, clips resent after a drop, joining PINs, clock from Start, offline warnings, word reuse caught, presets, key rotation, CI, batched live view, speech load test |
| [14-group-c.md](14-group-c.md) | Group C: how many words, read all questions, time per question, microphone check, formula read-back from the LaTeX, subject words, guardian consent, accessible teacher console |
| [15-demo-polish.md](15-demo-polish.md) | Demo polish: page states and labels, three bugs, limitations, the manual test checklist |
| [18-lesson-mode.md](18-lesson-mode.md) | Lesson mode: teachers share lessons by code; students listen, move by voice and ask questions answered only from the lesson |
| [17-remaining-features-and-redesign.md](17-remaining-features-and-redesign.md) | Multiple choice, phones, learning from corrections, scribe-assist, Braille maths, words while speaking, offline exam box, and the redesign |
| [16-survey-features.md](16-survey-features.md) | Survey features: rewrite a sentence, read flagged words and skim, 2025 competitive-exam preset, feedback after submitting, Your rights page, mock exam and invigilator guide |
| [11-phase-10-quality.md](11-phase-10-quality.md) | Phase 10: Playwright browser tests, the 100-candidate load test and its two fixes, the kiosk and NVDA runs, the demo script |
| [12-review-fixes-and-gated-models.md](12-review-fixes-and-gated-models.md) | After Phase 10: fixes from the teammate review, second-voice detection (3.6) and IndicConformer (5.2), with measurements |
| [10-phase-9-product-plan.md](10-phase-9-product-plan.md) | Phase 9: guided practice exercises, voice-built diagrams, the Electron kiosk, and the live-test kit for NVDA and the microphone |
| [09-phase-8-privacy.md](09-phase-8-privacy.md) | Phase 8: audio retention, data keys per session with master key rotation, encrypted browser copy, admin reset links, security headers and CSRF, student export and delete (plus Docker, done early) |
| [decisions-and-lessons.md](decisions-and-lessons.md) | Design decisions with reasons, and bugs found with their fixes |

## Status at a glance (29 Nov 2026)

| Phase | State |
| --- | --- |
| First build (Node) | Done, then replaced |
| 0. Python project setup | ✅ Done |
| 1. FastAPI parity | ✅ Done |
| 2. Server-attested transcription | ✅ Done |
| 3. ML models (VAD, noise, voiceprint, diarization, anti-spoofing) | ⚠️ Mostly done: 3.3 failed its A/B (off), 3.6 built 29 Nov (file 12), 3.7 needs a mic test |
| 4. Cursor-based voice editing | ✅ Done (no live-mic test of spoken commands yet) |
| 5. Local Whisper, offline mode, multilingual commands | ✅ Done; 5.2 (IndicConformer) built 29 Nov (file 12) |
| 6. Signed receipts and QR verification | ✅ Done (QR decoded from the page, not yet scanned with a phone camera) |
| 7. Invigilator and teacher tools | ✅ Done (sheets exported as HTML, not PDF; AI marks under-mark) |
| 8. Privacy and security hardening | ✅ Done (signing key not rotated; no local copy on plain http) |
| 9. Remaining product-plan items | ✅ Done except 9.5 (live microphone needs a person); 9.4 via NVDA's speech log |
| 10. Quality and delivery | ✅ Done (10.3 `docker compose up` verified with the voice models on 29 Nov) |
| Review fixes; 3.6 and 5.2 | ✅ Done 29 Nov (see file 12) |
| Audit groups A and B | ✅ Done 29 Nov except B4, B8 (see files 12, 13) |
| Audit group C | ✅ Done 29 Nov except C9 (see file 14) |
| Survey S2, S3, S5, S6, S10, S13 | ✅ Done 29 Nov (see file 16) |
| Lesson mode | ✅ Done 30 Nov (see file 18); not heard with a real microphone yet |
| Survey S1, S7, S11, S12; audit B4, B8, C9; redesign | ✅ Done 29 Nov (C9: learning from corrections; models for impaired speech stay research) (see file 17) |

## Adding an entry

When a phase is finished:

1. Add `NN-phase-N-short-name.md` with: date, commit, what was built (by task number from `TASKS.md`), how it was verified, problems found and fixed, and anything left open.
2. Update [architecture.md](architecture.md) if endpoints, tables or the design changed.
3. Add any new decision or bug to [decisions-and-lessons.md](decisions-and-lessons.md).
4. Update the status table above.
