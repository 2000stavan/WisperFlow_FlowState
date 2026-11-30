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

## Fixes after first use (30 Nov)

- **Voice commands seemed dead.** Nothing reached the server: the first press starts the microphone and loads the voice model (a few seconds, plus the permission prompt), so a quick press-and-speak ended before it was ready, with no message; a too-short press was dropped silently; and nothing showed it was listening. Now there is a **Turn on voice commands** button; the first press says "Turning on the microphone…" and then "The microphone is on now…" (or listens at once if the key is still held); a status pill shows **Voice commands on** / **Listening…**; a press under half a second says "Hold the key down while you speak" and sends nothing (`VoiceCapture.cancelCommand`). The microphone callback now calls the latest command handler, so "faster" and "slower" see the current speed. Checked with a simulated microphone (a generated tone, a 1.5 s permission delay): every path, and a real hold reaching `/api/study/stt`.
- **42 sections.** A lesson pasted from a document (no `#`, numbered headings like "1. Weak Successors", one line per paragraph) became one section per line. Numbered heading lines now start sections when there are at least two (a short first line is the title), a heading straight after a heading is joined to it, and without any headings short paragraphs are grouped into sections of about 500 characters. That lesson now has 8 sections.

## Listening in another language (30 Nov)

The student picks **Listen in** (any of the 11 languages; remembered per lesson on the device). The lesson is translated **live** with Sarvam's Mayura model (`SarvamClient.translate`, 900 characters per request at sentence ends), paragraph by paragraph so sections keep their shape, and saved on disk keyed by the lesson text and both languages: the first student waits about 2 seconds, later ones get it at once, and an edited lesson is translated afresh. Nothing is written per lesson. Mayura was chosen after a side-by-side: sarvam-translate:v1 rendered "emperors" as "empresses".

Questions in that language are answered from the **translated** lesson, so the quote check compares like with like and the answer comes in the student's language; the fixed "not covered" reply is written in English, Hindi and Marathi and translated for the others. Lekhak's own phrases ("भाग 2, 4 में से", "पाठ समाप्त", "रुका") are in Hindi or Marathi when the student listens in those; the STT for commands uses the listening language. The page says "Translated by AI from English. If something sounds wrong, check with your teacher."

Found and fixed while testing it live:
- Hindi quotes never matched: the matcher dropped vowel signs ("नादिर" → "न द र"). It now keeps letters, vowel signs and digits in every script.
- The model "quoted" `...` for a question the lesson answers; that now counts as no quote and gets the second try. If both tries fail but a lesson sentence shares the question's key words, that sentence is read ("पाठ में लिखा है: …"): only the lesson's own words.
- A Marathi "Who was Akbar?" matched an unrelated sentence on "होता" ("was"); common Hindi and Marathi words are now ignored when matching.
- A teacher saved English text as Hindi, so no translation into Hindi was possible. The field is now "Language the lesson is written in", with a note that students choose their own listening language, and a warning when the text doesn't fit the language chosen.

Live check (English lesson, questions in Hindi and Marathi): Nadir Shah, Diwans and the farmers' revolt answered; Akbar and photosynthesis refused in Hindi, Marathi and Tamil. Machine translation slips remain (a heading "Weak rulers" came out as "evil-doing rulers"), hence the note on the page.

## Not done / known limits

- Not heard with a real microphone or a phone yet (manual tests, section 12).
- Lekhak's own phrases are English for listening languages other than Hindi and Marathi. Translations are machine translations and can be wrong.
- The model still sometimes misses an answer that is in the lesson; it can't add one that isn't.
- Later: bookmarks and spoken notes, scanning a printed chapter, formulas and Braille download for lessons.

## Quiz me (30 Nov, branch `lesson-quiz`)

The student says **"quiz me"** (मुझसे सवाल पूछो, मेरा टेस्ट लो; मला प्रश्न विचारा, माझी परीक्षा घ्या) for 3 short questions on the section they are on, or **"quiz me on the whole lesson"** for questions across it; or presses **Quiz me** / **Quiz on the whole lesson**. Each question is read; the student holds the key and answers (or types). Lekhak says **Right!**, **Partly right** or **Not quite**, a short note on what was missing, then *"The lesson says: …"* with the sentence the question came from. During a quiz, *skip* (or *next*), *repeat*, *stop the quiz* and *help* move it; anything else, "I don't know" included, is the answer. At the end: "You got 2 of 3 right." Playing the lesson again ends a quiz in progress. The phrases are in English, Hindi and Marathi.

**Questions only from the lesson.** The server picks the sentences (ones with a number or a name, a different few each time, one per section first) and asks the AI for one question per sentence; the answer must be words of that sentence and the question must not give it away. If the AI fails or breaks a rule, the question is that sentence with a gap ("Fill in the gap: In … blank … Nadir Shah invaded Delhi."; "खाली जगह भरिए", "रिकामी जागा भरा"). So a quiz always works, offline too, and never tests something the lesson doesn't say.
- *Why one per sentence:* asked for 3 questions in one call, the model failed 4 times in 5 live (broken JSON twice, an empty list twice). One per sentence: 15 of 15 good. Scored by how many numbers and names a sentence has, every question was "What year…?"; now any fact sentence counts equally and the shuffle decides.

**Judging answers.** The expected answer said anywhere in the reply is right at once (no AI call). Otherwise the AI judges the meaning, ignoring speech-recognition slips. Checked live: "not strong rulers" for *weak* right, "the peacock thrown" right, "a throne" partly, "the powerful nobles" for *Diwans* partly, a wrong name and "I don't know" wrong. Without the AI, the answer's key words decide. A check must quote a sentence of this lesson, so the endpoint isn't a free AI marker.

**For the teacher:** Lessons → **Quiz results**: answers per section, how many right and partly right, and "Go over again" where at least 3 answered and fewer than half were right. Only the section and the verdict are stored (table `lesson_quiz_answers`, migration `0015_lesson_quiz`): no student, device, address or answer. Like the rest of lesson mode, quizzes are closed during a running exam.

- **Where:** `services/ai.py` (`lesson_quiz`, `quiz_check`, `_quiz_sentences`, `_gap_question`, `_by_words`), `routers/lessons.py` (`POST /api/lesson/{code}/quiz`, `POST /api/lesson/{code}/quiz/check`, `GET /api/teacher/lessons/{id}/quiz`), contracts `QuizQuestion`, `LessonQuiz`, `QuizVerdict`, `LessonQuizStat` (and `api-compat.ts` checks for all the lesson types); web `lib/lesson-commands.ts` (`quiz` command, `parseQuizReply`, the quiz phrases), `pages/Lesson.tsx` (quiz card), `pages/teacher/Lessons.tsx` (Quiz results).
- **Tested:** API `test_lesson_quiz.py` (5): questions from lesson sentences, the gap fallback (an answer not in the sentence, an answer given away, AI down; Hindi), judging and the no-AI path, teacher results without names and only for the owner, closed during an exam. Web: the commands and replies in 3 languages, the phrases. Live against Sarvam: generation 15/15 and the judging above. In the browser: a whole-lesson quiz typed through (partly, skip, right, score) and the teacher's results. Migration up, down, up.
- **Totals after:** API 228, web 71, contracts 14; typecheck and ruff clean.
- **Not done:** not heard with a real microphone; a Hindi or Marathi speaker should try a quiz in a translated lesson (manual tests 12.11–12.13).
