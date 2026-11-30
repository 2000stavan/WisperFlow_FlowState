# Lesson mode

- **Built:** 30 Nov 2026, on branch `lesson-mode` (from `main` at `8b42d9d`)
- **Scope agreed:** the core (share, listen, move by voice) plus "ask about it"; the teacher sees questions asked, without names. Quiz, bookmarks and notes, scanning chapters, formulas and Braille download for lessons are left for later.

## What it does

**Teacher** (`/teacher/lessons`, "Lessons" in the sidebar): write or paste a lesson (title, subject, language, text). Lines starting with `#` start sections; without them each paragraph is a section. **Share** gives it a 6-letter code (never the same as an exam's join code); **Stop sharing** retires the code. "Questions asked" shows what students asked, newest first, with no names, and marks the ones the lesson didn't answer.

**Student** (`/lesson`, or "Listen to a lesson" on the home page): type the code (any case, spaces allowed). Lekhak reads "Section 2 of 4: Invasions", then the section in the lesson's language, then goes on to the next until paused; long sections are spoken in pieces at sentence ends. The place is remembered on the device ("Welcome back. You stopped at section 3"). Hold Space (or F13, or the hold button on a phone) and say next, previous, repeat, pause, continue, faster, slower, start again, section N, list the sections, where am I or help, in English, Hindi or Marathi; or ask anything. The same works by typing. In screen-reader mode Lekhak stays quiet and the section goes to the status line instead.

**Answers only from the lesson.** The AI must copy the lesson sentence that answers the question into `quote`; the server accepts it only if 3 in 4 of its words are in one real lesson sentence. Otherwise the student hears a fixed "This lesson doesn't cover that. You could ask your teacher." (English, Hindi, Marathi), never the model's own words. If the model finds nothing but lesson sentences share a key word with the question, it is asked once more with those sentences in front of it. "Explain this section more simply" (and Hindi/Marathi equivalents) rewrites just the current section; too short a result (seen: only the heading) reads the section itself.

**Closed during exams.** Opening a lesson and asking are both refused (403, "Lesson mode is closed while you are taking an exam.") for a student signed in to a running exam: an open lesson would be an open textbook.

## Where

| Part | Files |
| --- | --- |
| Tables | `lessons`, `lesson_questions`; migration `0014_lessons` |
| API | `routers/lessons.py` (teacher CRUD, share, questions; public open and ask); `services/lessons.py` (sections, codes); `services/ai.py` (`lesson_answer`, `_lesson_explain`, `_in_lesson`, `_sentences_about`) |
| Contracts | `Lesson`, `LessonInput`, `PublicLesson`, `LessonAnswer`, `LessonQuestion`, `LessonSection` |
| Web | `pages/teacher/Lessons.tsx`, `pages/Lesson.tsx`, `lib/lesson-commands.ts`; route `/lesson` and `/lesson/:code`; sidebar link; home-page card; styles under "Lesson mode" |

Exam mode is untouched; the only shared changes are an exported number helper in `exam/parser.ts` and a wording parameter on the study-mode exam check.

## How it was verified

- **API** (`tests/test_lessons.py`, 5): sections from headings and paragraphs; another teacher can't see, edit or share a lesson; sharing, opening by a lower-case spaced code, stopping sharing; answers, the fixed reply when there is no quote or a quote not in the lesson, the lesson sentence read when the answer is empty; questions stored without names and counted; explain, with the too-short fallback; closed during a running exam, open to anyone else.
- **Web** (`test/lesson.test.ts`, 3): every command in three languages, section numbers in words and digits, questions passed through; the section intro and list; speech pieces at sentence ends.
- **Live, against Sarvam:** 9 questions × 2 on a 4-section history lesson. Answers from the lesson were right (farmers' revolt, Nadir Shah, Diwans after the retry was added); outside questions (Akbar, photosynthesis) always got "doesn't cover that". Before the quote check the model once answered "Who was Akbar?" from its own knowledge; before the retry it missed "Diwans" from some sections.
- **In the browser:** created, shared, opened by code, commands typed, questions answered, "Welcome back" after a reload, phone width without sideways scrolling.
- **Totals after:** API 218, web 69, contracts 14, kiosk 3; Playwright 3 passed; typecheck and ruff clean.

## Not done / known limits

- Not heard with a real microphone or a phone yet (manual tests, section 12).
- The spoken frame is English; a question in another language than the lesson is usually "not covered".
- The model still sometimes misses an answer that is in the lesson; it can't add one that isn't.
- Later: quiz me, bookmarks and spoken notes, scanning a printed chapter, formulas and Braille download for lessons.
