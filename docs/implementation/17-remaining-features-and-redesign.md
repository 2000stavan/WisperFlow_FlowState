# The rest of the list, and the redesign

- **Completed:** 29 Nov 2026, on top of `survey-features`
- **Branch:** `remaining-features` (pushed after each item)
- **Source:** what was left after file 16: survey S1, S7, S11, S12; audit B4, B8, C9; then a redesign of the interface

## What was built

| Item | What | Where | How it was tested |
| --- | --- | --- | --- |
| S1 | **Multiple-choice questions.** A teacher adds 2–8 options to a question. They are read out as A, B, C…; the student says "answer B", "option two", "change to C" (or उत्तर बी, पर्याय सी), or clicks an option. "Which questions are unanswered?" lists the empty ones. The choice is a `choice` sentence in the answer; the server accepts it only if the student's own command recording names the letter, the option number or the option's words | `Question.options`, `choose` / `unanswered` actions, `exam/model.ts` `chooseOption`, `attest.choice_heard` | API (`test_mcq.py`, 8): a choice verifies only when said; another letter, a non-option or a typed choice in a voice-only exam is flagged. Web (`mcq.test.ts`): parsing in 3 languages; change of answer is a delete and an insert. Checked in the browser |
| S12 | **Phones and tablets.** On a touch screen the exam has a large "Hold for a command" button (press, speak, let go) instead of Space, and the hint says so. The app can be installed ("Add to home screen"): manifest and icons, no service worker, so an exam is never served from a stale cache | `pages/Exam.tsx`, `public/manifest.webmanifest` | Checked at phone size; manifest served as `application/manifest+json` |
| C9 | **The voice profile learns from corrections** (the part that fits now; models trained on one student's speech stay research). When a student fixes a misheard word by voice ("replace Agba with Akbar") or spells it out, the right word joins their voice profile. Changes of wording ("weak" → "feeble") don't count | `POST /api/candidate/voice/learn`, `is_mishearing` | API: mishearing vs rewording; words added once |
| S11 | **Scribe-assist mode** (an exam rule). A human scribe types what the student says; each sentence is read back and joins the answer only when the student holds the key and says yes in their own voice. Verified as origin `scribe` ("Written by the scribe, confirmed by the student"); refused without the spoken yes or outside this mode | `ExamRules.scribeAssist`, `attest.sentence_origin`, controller `scribe` pending | API (`test_scribe.py`, 6): yes in English, Hindi, Marathi; no, missing, wrong mode |
| S7 | **Maths in Braille.** In the BRF download, formulas are written in Nemeth Code between the Nemeth opening and closing indicators (numbers, operators, fractions, powers, roots, Greek letters, brackets, degrees, arrows); anything else stays as its LaTeX. Multiple-choice options and answers are in the BRF too. On screen, formulas already carry MathML for screen readers | `services/nemeth.py`, `results.answer_lines(braille=True)` | API (`test_nemeth.py`, 8), including the real BRF download. **A braille transcriber should check real sheets** |
| B4 | **Words appear while speaking.** Every 2 seconds of speech the sentence so far is sent for a quick preview and shown in the dock, in grey. Previews are never stored, make no transcript and can't become part of the answer; the finished clip goes through the normal witnessed path. `LIVE_PREVIEW=false` turns it off (it costs extra Sarvam calls) | `POST /api/candidate/stt/preview`, `VoiceCapture` `onPreview` | API (`test_live_preview.py`): text returned, nothing stored, off switch, refused after submit. Not heard with a real microphone |
| B8 | **Offline exam box.** A laptop in the hall runs the exam without internet. Afterwards its teacher presses "Download for the school server" (every submitted answer with its signed seal). On the school's server, Exam box imports takes the file and the box's key ID (read off the box's screen); every seal is checked against the box's key, and every answer against the hash it was sealed with. One bad sheet rejects the file. Imports are encrypted at rest | `services/exambox.py`, `GET /api/teacher/exams/{id}/box-export`, `POST/GET /api/teacher/box-imports`, table `box_imports` (migration 0013) | API (`test_exam_box.py`, 3): import works; a changed answer, a forged signature or the wrong key ID is refused; other teachers can't see it |

Also: migration `0012_feedback` (file 16) and `0013_exam_box`; the paper editor has an options box per question; exam rules have a scribe-assist switch.

## Redesign

The interface keeps what it was built for (low vision first, every control by keyboard and voice) and now looks like a finished product:

- **Design system** (`styles.css`): Atkinson Hyperlegible Next (more weights for a clear type scale; the original font stays as a fallback) and its Mono for codes and the timer; warm paper and ink with one saffron accent; layered surfaces with hairline borders and soft shadows; a 3-pixel focus ring on everything; consistent spacing, radii and states for buttons, inputs, pills, banners and tables. Light, dark, high-contrast and large-text variants for every token.
- **Motion:** pages rise in, the "Live" dot and the listening microphone breathe, new sentences settle, dialogs fade in. All of it stops when the system asks for reduced motion.
- **Landing page:** a clear hero with the two main actions, three facts (witnessed words, three languages, made for blind students), the four ways in, and how an exam works in three steps.
- **Teacher console:** an icon sidebar in two groups (Teach, Exam day), the signed-in teacher with an initial, figure cards with loading placeholders on the overview, tables with sticky headers that scroll inside their card.
- **Exam page:** a frosted top bar with the timer in a pill (it pulses red when time is low), the voice dock as a floating panel, option letters as badges.
- **Phones:** the sidebar becomes a scrolling tab row with Sign out at the top; no page scrolls sideways (checked at 375 px); the dock sits at the bottom edge.

No class names were removed, so every page and test kept working. Checked in the browser: landing, join, overview, live view, exam page (multiple choice), dark mode, high contrast and phone width.

## Not checked with a person
Multiple choice, scribe-assist and live preview with a real microphone; the hold button on a real phone; Nemeth output by a braille transcriber; an exam box on a second laptop. See `docs/manual-testing.md`, section 11.

## Tests
API 212, contracts 14, web 60, kiosk 3; Playwright 3 passed (NVDA spec skipped without NVDA). Typecheck and ruff clean.

## Added 30 Nov: going through a formula part by part (S7)

"Explore formula" (or "read the formula in parts"; सूत्र भागों में पढ़ो; सूत्र भागांमध्ये वाचा) takes the formula at the cursor, or the last one in the answer, and reads it a part at a time: the terms first ("Part 2 of 3: plus 2 x"), then, with *inside*, a fraction's numerator and denominator, what is under a root, a longer power or subscript, or what is in brackets. *next*, *previous*, *inside*, *out* and *stop* move around (also in Hindi and Marathi); any other command or dictation ends it, so *next* means the next question again. Each part is read with the read-back rules (`speakLatex`), so it matches what is written; nothing in the answer changes.

- **Where:** `exam/formula-walk.ts` (the parts and the moves), the `explore_formula` action (contracts, server action lists, meaning-matcher examples), `controller.ts` (`walk`, `walkSay`), 18 messages in `messages.ts`.
- **Tested:** web `test/formula-walk.test.ts` (5: splitting, inside parts, every move and edge, commands in 3 languages, messages in 3 languages); API: the AI fallback can return it. In the browser on the built app: English, Marathi, a Hindi command ending the walk, and *next* after *stop* going to the next question. Not heard with a real microphone (row 11.14).
- **Found while testing:** the AI writes long spoken formulas badly. The quadratic formula failed in all 13 tries (MathML junk, replies cut off, and wrong maths), in two phrasings, with the current prompt and with a clearer one with examples. The read-back from the LaTeX catches it; a better formula prompt or model is a follow-up.
- **Tests after:** API 213, contracts 14, web 66, kiosk 3; typecheck and ruff clean.
