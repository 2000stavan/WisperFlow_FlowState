# Group A fixes: eyes-free and exam-hall gaps

- **Completed:** 29 Nov 2026, on `main` at `1b97311`
- **Branch:** `group-a-fixes`
- **Source:** the audit in `improvements.md` (section 2, group A), checked against the code first

## What changed

| # | Fix | Where |
| --- | --- | --- |
| A1 | When the second engine finds words to check, a soft falling tone plays, and (unless the student chose brief speech) Lekhak says "2 words to check: Agba, Plassy. Hold the key and say check words, or replace." The underline alone was invisible to a blind student | `exam/controller.ts` `checkSecondOpinion`, new `unsure` earcon in `lib/speech.ts` |
| A2 | The consent screen now starts with what every exam records: each spoken answer clip is kept, locked for the teacher, until deleted. It no longer says "nothing is kept" (only that no voiceprint is made), and mentions a parent or teacher for students under 18. The join page shows the same notice. Consent version `2026-11-29` | `pages/VoiceSetup.tsx`, `pages/Join.tsx`, `services/voice.py` |
| A4 | Study mode (speech-to-text and AI tidying) answers 403 to a student whose exam is still open and not submitted; the kiosk refuses `/study` | `routers/public.py` `_not_in_an_exam`, `desktop/kiosk/policy.cjs` |
| A5 | After a reload: "Welcome back. Your work is restored: 3 sentences. Question 2. Paragraph 1, sentence 3 of 3. 14 minutes left.", shown at once and spoken when the student presses Start | `ExamController.welcomeBack`, `start()` |
| A6 | "Repeat that", "say that again", "what did you say" (and फिर से बोलो, पुन्हा सांगा) repeat Lekhak's last words; "repeat the question" still reads the question | `exam/parser.ts` `repeatRequest`, `say()` remembers the last words |
| A7 | Deleting a paragraph asks first: "Delete this paragraph and its 2 sentences? Hold the key and say yes, or no." Single sentences stay instant; undo still works | `execute()`, a `delete` kind of pending confirmation |
| A10 | Errors that were only shown are now spoken: microphone unavailable, "couldn't hear that clearly", could not submit. On a plain-http address the microphone message says why (it needs https or the server itself), part of A8 | `exam/controller.ts` |

Also: `test_gated_models_say_they_need_the_token` failed on any machine without the ML libraries (the model reports "not installed" before the token check); it now accepts either, so a CI run without the ML group passes.

## Not done here (from group A)
- **A3** spoken feedback in Hindi and Marathi, and Marathi command rules (medium).
- **A8** HTTPS for the classroom network (a Caddy compose file and a guide); only the explanatory message is in.
- **A9** keeping and resending clips when the network drops.

## Tests
- API: study mode closed during an open exam, open again after it closes or for visitors; consent version (`tests/test_privacy.py`); the upload-cap test now checks study mode as a visitor.
- Web: "repeat that" in English, Hindi and Marathi is not a paper command; "repeat the question" still is.
- Kiosk: `/study` blocked.
- Browser (`e2e/eyes-free.spec.ts`): the recording notice on the join page; "delete paragraph" waits for yes, "repeat that" repeats the question, "no" cancels, "yes" deletes; after a reload the welcome says where the student is and the minutes left.
- A1's tone needs the local Whisper model (second opinion), not installed on this machine: checked by reading the code path, not run.

Totals: API 161, contracts 13, web 38, kiosk 3, browser 3.
