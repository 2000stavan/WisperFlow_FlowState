# Phase 7: Invigilator and teacher tools

- **Completed:** 29 Nov 2026
- **Branch:** `phase-7-invigilator-tools` (stacked on `phase-6-signed-receipts`)
- **Goal:** what an invigilator and a teacher need during and after a real exam: control one candidate's clock, speak to the whole room, add a class from a spreadsheet, take everything away in one file, submit for candidates whose laptop died, and get help marking.

## Task status

| Task | State | Summary |
| --- | --- | --- |
| 7.1 Pause, resume, extra time | ✅ | Per candidate, from the live page; the clock stands still while paused; the candidate's page logs each change in the chain |
| 7.2 Announcements | ✅ | Typed by the invigilator, spoken to every candidate within about 5 s, logged in each chain when it arrived |
| 7.3 Roster CSV import | ✅ | Preview with a result per line (to add / already in class / error), then add the good rows |
| 7.4 Results export | ✅ with a change | ZIP: `summary.csv`, an answer sheet per student and a Braille file. Sheets are **HTML** (print to PDF), not PDF: see below |
| 7.5 Server-side auto-submit | ✅ | Every 30 s the server submits sessions past their deadline plus 2 minutes' grace, from the last saved answer; verified and sealed like any submission |
| 7.6 AI marking assistant | ✅ (suggestions under-mark) | Marking scheme per question; AI suggests marks per point with reasons; the teacher edits and saves. Students never see it |

## How it works

### Clock (7.1)
- `exam_sessions.paused_at`: while set, the effective deadline is `deadline + (now - paused_at)`, so the pause costs nothing. On resume the stored deadline moves forward by the pause. Extra time moves it by N minutes. Each change is kept in `exam_sessions.timer_log`.
- While paused, the witness refuses every entry except `event` (the browser still logs what it was told), and `/stt` refuses clips.
- The exam page asks `GET /api/candidate/pulse` every 5 s: deadline, paused, submitted, exam status and new announcements. It says "The invigilator has paused your exam. Your time is stopped", "Your exam has resumed", or "The invigilator gave you 5 more minutes", and logs `event` entries `paused`, `resumed`, `extra_time:5`.
- No new log op or hash change: these are `event` entries with a `detail`. Only `tab_hidden`, `focus_lost` and `fullscreen_exit` count as screen exits (the count used to include every event; found live).

### Announcements (7.2)
`announcements` table; `POST /api/teacher/exams/{id}/announcements`. Candidates get them through the pulse (`after=<last id>`), hear "Announcement from the invigilator: …", see a banner, and log `announcement:<id>`. The last id is kept in `sessionStorage`, so a reload doesn't repeat it.

### Auto-submit (7.5)
`services/submission.py`: `finalise()` is shared by the candidate's `/submit` and the server. `auto_submit_loop` runs in the API process (`AUTO_SUBMIT_SECONDS`, default 30; 0 turns it off; tests use 0 and call `submit_overdue` directly). Paused sessions are skipped. The answer is the last autosave (`/snapshot`); verification uses the witness as always. The live page shows "Auto-submitted"; the review says "Submitted by the server when time ran out". The candidate's page, if still open, switches to "submitted".

### Roster import (7.3)
`POST /api/teacher/students/import {csv, commit}`. Header names are matched loosely (`Name`, `Roll No`, `roll number`…); comma, semicolon or tab; BOM tolerated. Languages may be codes (`hi-IN`, `hi`) or names (`Hindi`). Errors: missing name or roll, unknown language, roll repeated in the file; `exists` for roll numbers already in the class. At most 2000 rows.

### Results export (7.4)
`GET /api/teacher/exams/{id}/export` → `summary.csv` (roll, name, state, submitted at/by, questions, words, verified, voice warnings, marks, out of; UTF-8 with BOM for spreadsheets), `sheets/<roll>.html`, `braille/<roll>.brf`.
**Change from TASKS:** sheets are HTML, not PDF. A server-made PDF needs a PDF library plus embedded fonts for Devanagari and other scripts; the HTML sheet renders every script in any browser and prints to PDF. Each sheet links to its `/verify` page.

### AI marking (7.6)
- Scheme per question on the live page (`PUT /api/teacher/exams/{id}/rubric`), stored in `exams.rubric`.
- On the review page: "Suggest marks with AI" (`POST /api/teacher/sessions/{id}/marking/suggest`) fills marks and reasons; the teacher edits and saves (`PUT …/marks`). Saved marks keep what the AI had suggested. Teacher-only; nothing reaches the candidate.
- The model lists each scheme point the answer earns, with its marks; **code adds them up** and clamps to the question's maximum.

## Measurements: AI marking (Sarvam, live)

Question: two reasons for the decline of the Mughal Empire (4 marks); scheme: 2 marks per valid reason.

| Prompt shape | Answer with 2 valid reasons (expected 4) | Answer with 1 valid reason + nonsense (expected 2) |
| --- | --- | --- |
| One number, `marks` before `reason` | 0 (reason said "4 marks") | — |
| One number, `reason` first | 4, 2, 4 (one run's number disagreed with its reason) | — |
| Points with marks, summed in code (kept) | 2, 2, 2 (+1 empty reply, retried) | 1, 1 |

The kept version is consistent (the total always matches the listed points) and ranks answers correctly, but **gives 1 mark per point where the scheme says 2**. The teacher sees each credited point and its marks, and decides. Better prompting (or a stronger model) is an open point.

## What was built

### Server (`apps/api/src/lekhak_api/`)

| File | What |
| --- | --- |
| `services/timing.py` | Effective deadline, pause / resume / extend |
| `services/submission.py` | `finalise` (shared submit), `submit_overdue`, `auto_submit_loop` |
| `services/roster.py` | CSV parsing and row checks |
| `services/results.py` | Answer sheet HTML, summary CSV, ZIP; `answer_lines` (shared with the Braille download) |
| `services/ai.py` | `suggest_mark` (points summed in code, one retry on an empty reply) |
| `routers/candidate.py` | `GET /pulse`; pause checks in `/log` and `/stt`; `/submit` uses `finalise` |
| `routers/teacher.py` | Timer, announcements, roster import, export, rubric, marking suggest, marks; review adds `paused`, `submittedBy`, `timerLog`, `marks`, `rubric` |
| `services/store.py` | Announcements; `count_screen_exits` |
| `migrations/versions/0007_invigilator_tools.py` | `exam_sessions.paused_at`, `timer_log`, `submitted_by`, `marks`; `exams.rubric`; `announcements` table |
| `main.py`, `config.py` | Auto-submit loop, `AUTO_SUBMIT_SECONDS` |

**Contracts:** `Pulse`, `Announcement`, `TimerChange`, `TimerEvent`, `RosterRow`, `RosterImport`, `RubricItem`, `MarkSuggestion`, `QuestionMark`; `CandidateStatus.paused/submittedBy`, `CandidateSession.paused`, `SessionReview` additions. No hashing change; vectors untouched.

### Web (`apps/web/src/`)

| File | What |
| --- | --- |
| `exam/controller.ts` | Pulse every 5 s; pause (clock frozen, clips refused with a spoken reason), extra time, announcements; each logged as an `event` |
| `pages/Exam.tsx` | "Paused by the invigilator" pill, announcement banner |
| `pages/teacher/ExamLive.tsx` | Announce box, Pause/Resume and +5 min per candidate, "Download results", marking scheme |
| `components/RosterImport.tsx`, `pages/teacher/Students.tsx` | CSV preview and import |
| `components/MarkingPanel.tsx`, `pages/teacher/Review.tsx` | Marks with AI suggestions; auto-submit and timer notes |

## Tests

`apps/api/tests/test_invigilator.py`, 9 tests: pause stops the clock and writing but allows events, and isn't counted as a screen exit; resume and extend move the deadline and are recorded; another teacher can't touch the timer; announcements arrive once; the server submits overdue sessions once (verified, sealed) and leaves paused and in-grace ones; roster preview and import with every error kind; the ZIP's contents; marking (clamped, saved with the suggestion, over-maximum refused, before submit refused, invisible to students).

Total: 160 tests (API 122, contracts 13, web 25).

## Live run (browser pane, real API and Sarvam)

- Joined as a student; the teacher paused: within 5 s the exam page showed "Paused by the invigilator", the announcement banner appeared, and the chain got `paused`, `announcement:1`. Resume and +5 min: the timer went from 29:45 to 34:39; chain `resumed`, `extra_time:5`; teacher's timer log `pause, resume, extend:5`.
- Reloading while paused: clock held at 34:20 for 8 s; the old announcement wasn't repeated.
- Typed an answer, left the page, moved the deadline 5 minutes into the past: within 30 s the server submitted it (`submitted_by = server`, verified, sealed, 16 words).
- Export: a 1.6 KB ZIP from the live page's endpoint. Roster preview: Marathi recognised, missing roll reported.

## Problems found and fixed

| Problem | Fix |
| --- | --- |
| Invigilator notices counted as screen exits ("2 screen exits recorded") | Only the three exit details count, in the browser and on the server |
| After a reload while paused the timer showed 0:00 | The clock is computed once, then held while paused |
| AI mark disagreed with its own reason | Points with marks, summed in code |
| A stale uvicorn worker kept port 8787 after its parent was killed | Kill the orphaned `python.exe` child too |

## Open points

- AI marking under-marks (1 per point where the scheme says 2); the teacher decides, but a better prompt is worth trying.
- Answer sheets are HTML, not PDF (above).
- The pulse is polling (5 s); a candidate-side event stream would be quicker but needs reconnection handling.
- Announcements are spoken in English text as typed; no translation for Hindi-medium candidates.
- Auto-submit runs inside the API process: with several API workers each would run it (harmless: it only submits unsubmitted sessions, but they could race). One worker, or a lock, for Phase 10's deployment.
