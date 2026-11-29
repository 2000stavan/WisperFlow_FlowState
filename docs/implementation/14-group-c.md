# Group C: new features

- **Completed:** 29 Nov 2026, on top of `group-a-b-fixes` (`7f115c4`)
- **Branch:** `group-c-fixes` (pushed after each item)
- **Source:** the audit in `improvements.md` (section 2, group C)

## What changed

| # | Feature | Where |
| --- | --- | --- |
| C1 | "How many words" (and कितने शब्द हुए, किती शब्द झाले): "12 words in this answer. Question 1 asks for about 30: about 18 to go." The teacher can give each question a word guide; without one, a limit in the question text ("in about 150 words", "१५० शब्दों में") is used. The guide is read out with the question | `exam/model.ts` `wordCountText`, `wordGuide`; `Question.words` in both contracts; `PaperEditor.tsx` |
| C2 | "Read all questions" (सारे प्रश्न पढ़ो, सगळे प्रश्न वाचा) reads the whole paper with marks. On the first Start, a paper with more than one question gets an overview: "This paper has 5 questions, 40 marks, and 1 hour 20 minutes. To hear every question first, …" (English, Hindi, Marathi) | `allQuestionsText`, `messages.ts` `paperOverview`, `controller.start()` |
| C3 | Time per question on the review page: changes, estimated working time (gaps over 3 minutes count as 3) and first/last change, from the server's timestamps; plus minutes used of minutes allowed, with a note when nearly all the time was used | `lib/answer-time.ts`, `Review.tsx` `TimePanel` |
| C4 | Microphone check before the exam for students without a fresh voiceprint: say your name for 4 seconds with a level meter, then "I can hear you clearly" or a specific reason (blocked by the browser, no microphone, another program using it, not https). Skipped when speech recognition is off | `pages/MicCheck.tsx`, `lib/audio/mic.ts` |
| C5 | The formula read-back is made from the LaTeX by fixed rules, not taken from the AI reply that wrote it: "x equals the fraction minus b plus or minus the square root of b squared minus 4 a c end root over 2 a end fraction". Reading the answer now reads formulas too (it used to say only "A formula."). LaTeX it can't read exactly is said so | `exam/latex-speech.ts` |
| C6 | Subject words: Lekhak says up to 10 words from the paper, the student says each back, and every word recognition gets wrong (heard with no hints) joins the student's voice profile. The clip isn't kept and makes no transcript, so it can't become an answer; only before answering | `POST /api/candidate/voice/phrase`, `pages/SubjectWords.tsx`, `lib/practice-words.ts` |
| C7 | Parent or guardian consent for students under 18: who, relationship, how (signed form, in person, email, phone), date, what it covers (answer recordings, voiceprint), form reference; the server adds when it was recorded. Without consent to a voiceprint, voice set-up is skipped and the server refuses it. A roster import keeps the record | `GuardianConsent` in both contracts, `components/GuardianFields.tsx`, `voice.guardian_allows_voiceprint`, migration `0011_guardian_consent` |
| C8 | Teacher console for screen readers and the keyboard: a skip link; focus and the page title move to the new page's heading on navigation; the live view announces what changed ("Aarti (roll 12) is offline", "voice warning", "submitted") in a polite live region, and shows the last three; row buttons say whose they are ("Pause Aarti's exam", "Edit Aarti Desai"); table headers have scope | `Layout.tsx`, `lib/live-alerts.ts`, `ExamLive.tsx`, all teacher tables |

## Bug found and fixed while checking
Since B2, starting the clock moves the deadline later, and the exam page took any later deadline as extra time: it said "The invigilator gave you 1 more minute" after the first sentence. The pulse now sends the minutes the invigilator added in all (`extendedMinutes`), and the page announces only a change in that.

## Not done
- **C9** personalised models for impaired speech: research, not a hackathon task.
- No axe-core audit (it would be a new package); C8 was checked by hand: the accessibility tree, focus after navigation, and the e2e tests.

## Not checked with a real microphone
The browser pane blocks the microphone, so the mic check's success path and the subject-words recording were not run live. The blocked-microphone message, typing instead, and the server side of C6 (with a fake recogniser) were.

## Checked in the browser (server with the Sarvam key)
The guardian form saves and the student list shows "Under 18 · guardian consent recorded"; the microphone check appears and explains the blocked microphone; typed `/how many words` and `/read all questions` answer as above; no false extra-time message; the time panel on the review; focus moves to the heading on navigation.

## Tests
- API `tests/test_group_c.py`: word guide kept and validated; guardian consent recorded, kept through edits, removed; no voiceprint for a minor without it; a misheard subject word joins the profile, only the paper's words, no audio kept; the pulse counts only the invigilator's minutes. Full suite 175 passed.
- Web: word count and guide (English, Hindi, Marathi parsing); read all questions; time per question; microphone messages; subject-word choice; 21 LaTeX read-backs; live alerts. 48 passed.
- Playwright: 3 passed (NVDA spec skipped without NVDA).
