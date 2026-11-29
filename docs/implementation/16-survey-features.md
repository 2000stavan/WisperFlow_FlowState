# Survey features (S-numbers from survey.md)

- **Completed:** 29 Nov 2026, on `review-fixes` (`c322c33`)
- **Branch:** `survey-features` (pushed after each item); pull request into `review-fixes`
- **Source:** the S1–S14 list in `survey.md`, section 3

## Status

| S | What | Status | How it was tested |
| --- | --- | --- | --- |
| S3 | "Rewrite sentence 2" (and वाक्य 2 फिर से लिखो, वाक्य 2 पुन्हा लिहा): the next dictation replaces that sentence | Done | API: a rewritten answer still verifies, and a rewrite claiming words never heard is flagged (`tests/test_survey.py`). Web: parsing in 3 languages; the rewrite is a delete and an insert with a new id, in the same place |
| S2 | "Read flagged words" (each unsure word with its sentence number and text, then how to fix it) and "skim" (the first 4 words of each sentence, numbered) | Done | Web: parsing in 3 languages; skim text; all new messages exist in English, Hindi and Marathi. Not heard with real speech |
| S13 | Preset for competitive and entrance exams under the DEPwD guidelines of 1 Aug 2025: 20 minutes per hour, pro rata | Done, with a caveat | Web: 120 min → 40, 40 min → 14 (pro rata, no rounding to 5). See "Sources" for what was and wasn't read |
| S10 | After submitting: a 1–5 rating (one key press, buttons, or by voice) and an optional spoken or typed complaint, for the teacher | Done | API: only after submit; 400 without a rating or comment; the signed sheet and verification don't change; the comment is stored encrypted. Web: spoken feedback split into rating and comment (English, Hindi). Browser: the full exam test now types a complaint, presses 4, and checks the teacher sees both |
| S5 | `/rights`: what a student can ask for, how to ask, and a printable request letter in English, Hindi and Marathi; linked from the home and join pages | Done | Web: the letter in all 3 languages. Checked in the browser, including the Marathi letter |
| S6 | "Create a sample mock exam" (2 questions, practice mode on) on the Exams page, and the invigilator guide (`docs/invigilator-guide.md`, also at **Invigilator guide** in the teacher console) | Done | Web: the mock paper and rules pass the contracts; the guide explains every live-view warning. Checked in the browser: the button creates the exam and opens its live view; the guide renders |
| S1 | Multiple-choice questions | Not started | Stretch item, left for after the hackathon |
| S7, S11, S12 | Braille maths, scribe-assist mode, phone client | Not started | Too big for the time left |
| S9 | Testing with real students | Not code | |
| S4, S8, S14 | Joining PINs (B1), guardian consent and consent for answer audio (C7, A2), Hindi and Marathi feedback (A3) | Already built | `survey.md` lists them as gaps; see below |

## How each works

- **S3.** "Rewrite sentence N" (or "this", "last") picks the sentence in the current paragraph and waits: "Say the new sentence 2 now. Hold the key and say cancel to keep it." The next dictation calls `rewriteSentence` (`exam/model.ts`): the old sentence is removed and the new words get new ids in the same place, so the integrity log records a delete and an insert backed by the new transcript. Nothing is edited in place. "Yes" while waiting reminds the student; "cancel" keeps the sentence.
- **S2.** "Read flagged words" uses the words already flagged by the second engine and by "check words"; with none, it says to say "check words". "Skim" reads `1: The later rulers were… 2: Trade fell.`, with paragraph numbers when there are several.
- **S10.** `POST /api/candidate/feedback` (`rating` 1–5 and/or `comment`, up to 2000 characters), only after submitting. Stored on `exam_sessions` (`feedback_rating`, `feedback_enc` encrypted with the session key, `feedback_at`; migration `0012_feedback`), apart from the signed submission. The review page shows "Rated N out of 5" and the comment. The student panel speaks its question after "Submitted" (in the question's language), takes keys 1–5, buttons, a text box, or "Speak a comment" (20 seconds through study-mode recognition, which is open after submitting); a spoken number first becomes the rating.
- **S5.** Every statement names its document and paragraph. Nothing is said about the 2018 guidelines' contents, because their text wasn't read (see below).
- **S6.** The mock exam uses the same API as a teacher would; it is created as "Not started", so the teacher opens it when students are ready. The guide's text lives only in `docs/invigilator-guide.md`; the console imports it.

## Sources (S5, S13)

Read in the original PDFs, extracting their text locally:
- DEPwD OM F. No. P-13013/75/2023-Policy-DD-III, **1 Aug 2025**: paras 2 (competitive exams for jobs and professional courses only, not school, college or university exams; the 2018 OM stays for those), 5.A and note (independent writing with technology), 6 (compensatory time with or without a scribe, pro rata). **The minutes figure in para 6(i) didn't survive text extraction**; the preset uses 20 minutes per hour, the figure in the 2022 OM and in DEPwD's letter of 6 Feb 2026 (seen only as quoted on staffnews.in).
- DEPwD OM, **30 Dec 2025**: the 2025 guidelines put on hold; competitive exams notified up to 31.03.2026 follow the 2018 and 2022 guidelines. **What applies after 31 Mar 2026 was not found.**
- DEPwD OM F. No. 29-6/2019-DD-III, **10 Aug 2022** (the copy circulated by AICTE): eligibility, scribe, compensatory time, certificate, scope.
- **Not read:** the 2018 OM (29.08.2018; the copies found were blocked or offline). `survey.md` itself was not available in this session, so its section 5 sources couldn't be cross-checked.

## Fixes to survey.md (to make when it is added to the repo)
`survey.md` wasn't in the repository or attached, so these lines are not yet corrected there:
- S2: the unsure-word tone exists (A1); "check words" lists flagged words; now also "read flagged words" and "skim".
- S4: joining PINs exist (B1).
- S8: guardian consent (C7) and consent covering answer audio (A2) exist.
- S13: presets exist (2018, language paper, practice), now with the 2025 competitive-exam preset.
- S14: Hindi and Marathi spoken feedback and commands exist (A3).

## Not checked with a person
Rewrite and the review commands with real speech; the feedback panel's spoken question and "Speak a comment" with a microphone; the Hindi and Marathi wording (letter, messages) by a native speaker; printing the letter. Rows added to `docs/manual-testing.md`, section 10.

## Tests
API 183 passed (`tests/test_survey.py`: 3); contracts 14; web 57 (`test/survey.test.ts`: 10); kiosk 3; Playwright 3 passed (NVDA spec skipped without NVDA).
