# Manual test checklist

Things only a person with a real microphone (and NVDA) can check. Automated tests cover typed input and fake speech recognition; **nothing below has been run with a real microphone** unless a row says so.

Mark each box, write what happened under **Notes**, and open one issue per failure: steps, what you expected, what happened, browser.

## 0. Set-up (about 20 minutes, once)

1. Put the Sarvam key in `apps/api/.env` (copy `apps/api/.env.example`). Never commit it.
2. Install everything, including the voice-model libraries (several GB on disk):

   ```bash
   npm run setup
   ```

3. Build and start **the built app** (use this for all tests, because the dev server can reload the page by itself):

   ```bash
   npm run build -w @lekhak/web
   ```

   ```bash
   uv --directory apps/api run uvicorn lekhak_api.main:app --host 127.0.0.1 --port 8787
   ```

4. On first start the server downloads model weights into `apps/api/data/models`: voice checks about 90 MB, Whisper `small` about 490 MB, command matcher about 470 MB. Wait until `http://localhost:8787/api/health` shows them as ready. (Set `ML_MODELS=` in `.env` to skip them; then skip test 5.)
5. Use Chrome or Edge, a headset or the laptop microphone, and speakers.
6. As teacher at `http://localhost:8787/teacher`, create:
   - an English paper with 2 or more questions and some **Subject vocabulary** (typed, or filled by AI on save);
   - a paper with one **Hindi** and one **Marathi** question;
   - an open exam for each, with **Practice run off**;
   - a **new student (new roll number) for each run**. The microphone check and subject words show only once per exam on a device.

## 1. Microphone check (C4)

Shown to a student with no voiceprint, when speech recognition is on. Answer **No thanks** to the voice check to reach it.

| # | Do | Expect | Pass |
| --- | --- | --- | --- |
| 1.1 | Press Enter, say your name and roll number until the beep | Level meter moves; "I can hear you clearly"; Enter goes on | ☐ |
| 1.2 | New student: mute the microphone, run the check | "I couldn't hear you…"; **Try again** and **Continue anyway** work by keyboard | ☐ |
| 1.3 | Block the microphone (icon next to the address), run the check | Says the browser blocked it and how to allow it | ☐ |
| 1.4 | Unplug or disable every microphone | Says no microphone was found | ☐ |
| 1.5 | Do 1.1 with the screen off | Every step is spoken; Enter and Tab are enough | ☐ |

Notes:

## 2. Subject words (C6)

Follows a successful microphone check (or voiceprint). Needs subject vocabulary on the paper.

| # | Do | Expect | Pass |
| --- | --- | --- | --- |
| 2.1 | Press Enter; say each word after the beep | Up to 10 words, each said once, next one starts by itself | ☐ |
| 2.2 | Say one word clearly wrong on purpose | "heard as …, added to your voice profile"; the teacher's Students page shows the word | ☐ |
| 2.3 | Press Skip part way | Goes straight to the exam | ☐ |
| 2.4 | Finish, then check the answer | None of the practice words is in the answer; no recording of them on the review page | ☐ |

Notes:

## 3. Network drops while speaking (A9)

Use the built app (set-up step 3). **Do not reload the exam page** during this test: waiting recordings are held in the open page only.

| # | Do | Expect | Pass |
| --- | --- | --- | --- |
| 3.1 | Press Start, say one sentence, then stop the server (Ctrl+C) | | ☐ |
| 3.2 | Say two more sentences | Spoken "No connection…"; pill "2 recordings waiting for the network"; "Offline: saved on this device" | ☐ |
| 3.3 | While offline, hold Space and say "delete that" | Nothing is deleted | ☐ |
| 3.4 | Start the server again, wait up to 30 s | Both sentences appear in order; "The connection is back"; the late command is announced, not run | ☐ |
| 3.5 | Watch the teacher's live view during 3.1 to 3.4 | "offline" appears, then clears; "not synced" appears only while something is really waiting | ☐ |
| 3.6 | Submit and open the review | Verified; each sentence plays | ☐ |
| 3.7 | On a second laptop (test 7), turn Wi-Fi off instead of stopping the server | Same as 3.2 to 3.4 | ☐ |

Notes:

## 4. Hindi and Marathi spoken feedback (A3)

Use the Hindi/Marathi paper. A listener who speaks the language should judge each message. Feedback from editing ("Replaced…", positions) is still English by design.

| # | Do (hold Space for commands) | Expect | Pass |
| --- | --- | --- | --- |
| 4.1 | Press Start on the Hindi question | Paper overview and "exam started" in Hindi, natural voice | ☐ |
| 4.2 | Dictate 2 sentences; say "कितने शब्द हुए" | Correct text; word count spoken | ☐ |
| 4.3 | "सारे प्रश्न पढ़ो", then "फिर से बोलो" | Whole paper read; last message repeated | ☐ |
| 4.4 | "सबमिट करो", then "नहीं" | Asks in Hindi; cancels | ☐ |
| 4.5 | Teacher pauses, resumes, adds 5 minutes | Each announced in Hindi | ☐ |
| 4.6 | Marathi question: "किती शब्द झाले", "सगळे प्रश्न वाचा", "पुन्हा सांगा" | Same as above, in Marathi | ☐ |
| 4.7 | "शेवटचे वाक्य पुसा", "पुढचा प्रश्न", "सबमिट करा", "होय" | Each runs first time | ☐ |

Notes (write down any wording a native speaker would change):

## 5. Unsure-word tone (A1, needs the voice models)

English question. `/api/health` must show `whisper` ready.

| # | Do | Expect | Pass |
| --- | --- | --- | --- |
| 5.1 | Dictate sentences with unusual names ("Siraj ud-Daulah met Clive at Plassey") | A few seconds later: a soft falling tone, "N words to check: …", words underlined | ☐ |
| 5.2 | Dictate a plain, easy sentence | No tone | ☐ |
| 5.3 | Hold Space, "check words"; then "replace X with Y" | Words listed; replacement removes the underline | ☐ |
| 5.4 | Say "be brief", repeat 5.1 | Tone still plays, no long sentence | ☐ |
| 5.5 | Judge: can you tell this tone from the "saved" and "error" tones? | Yes | ☐ |

Notes:

## 6. Live microphone and speaker into microphone (D1)

Follow [handoff/live-tests.md](handoff/live-tests.md): 10 clips in a quiet room, again in a noisy room, then text-to-speech played through a speaker. Teacher: Students → **Export data**, then score:

```bash
cd apps/api
uv run python -m lekhak_api.livetest path/to/export.zip path/to/reference.txt
```

| # | Check | Pass |
| --- | --- | --- |
| 6.1 | Quiet run scored and recorded in the table in `live-tests.md` | ☐ |
| 6.2 | Noisy run scored and recorded | ☐ |
| 6.3 | Speaker playback: note whether the review marks it "possible recording" or "check voice" | ☐ |
| 6.4 | No words cut off; fan or typing never starts a clip | ☐ |
| 6.5 | A second person talks during one sentence: is it flagged? ("second voice" needs `HF_TOKEN`) | ☐ |

Notes:

## 7. HTTPS on a second laptop

Follow [hall-https.md](hall-https.md). Installing the hall certificate changes which certificates that laptop trusts: remove it afterwards.

| # | Do | Expect | Pass |
| --- | --- | --- | --- |
| 7.1 | Open `https://<server-address>` on the second laptop | No certificate warning | ☐ |
| 7.2 | Join and press Start | Microphone prompt; dictation works | ☐ |
| 7.3 | Open `http://<server-address>` | Redirects to https | ☐ |
| 7.4 | Run a whole exam from that laptop while watching the live view | Live updates, announcement spoken, submit verified | ☐ |

Notes:

## 8. NVDA run of the student exam

Start NVDA, set **Speech: my screen reader** (top of the page), screen off, keyboard and voice only.

| # | Do | Expect | Pass |
| --- | --- | --- | --- |
| 8.1 | Join page | Page title, each field and hint read; a wrong roll number is announced | ☐ |
| 8.2 | Voice check, microphone check, subject words | Every step reachable; nothing said twice | ☐ |
| 8.3 | Exam page | Title, question, time and "Question 1, 2 sentences" buttons read | ☐ |
| 8.4 | Hold Space to give a command with NVDA running | Command is heard. If NVDA takes the key, switch to focus mode (NVDA+Space) or use an F13 button, and note it | ☐ |
| 8.5 | Activate buttons | **Enter** works. Space is the command key on this page, so it does not press buttons | ☐ |
| 8.6 | Dictate, replace, undo, submit, yes | Each result announced once | ☐ |
| 8.7 | Teacher console: change pages, live view alerts | New heading read on each page; alerts spoken | ☐ |

An automated walk-through for lining up NVDA's speech log:

```powershell
$env:NVDA_WALKTHROUGH='1'; $env:PW_HEADED='1'; npx playwright test e2e/nvda.spec.ts
```

Notes:

## 9. Quick pass over the rest

| # | Check | Pass |
| --- | --- | --- |
| 9.1 | Scan a printed question paper (PDF or photo) and save it | ☐ |
| 9.2 | Dictate a formula, hear the read-back, say yes | ☐ |
| 9.3 | Build a diagram by voice ("add box Sun", "arrow to Leaf") | ☐ |
| 9.4 | Print an answer sheet; scan its QR code with a phone (the phone must be able to reach the server address) | ☐ |
| 9.5 | "Suggest marks with AI", change a mark, save | ☐ |
| 9.6 | Reload the exam page mid-exam: "Welcome back" says where you are and the time left | ☐ |
| 9.7 | Study mode: dictate, tidy with AI, read aloud, download | ☐ |
| 9.8 | Join a new student: before Start the question text is hidden ("The questions appear when you press Start…"); Start, or Keyboard, shows it and starts the time | ☐ |

## 10. Survey features (S2, S3, S5, S6, S10, S13)

| # | Check | Expected | Pass |
| --- | --- | --- | --- |
| 10.1 | Dictate three sentences, hold Space and say "rewrite sentence 2", then say a new sentence | "Say the new sentence 2 now…", then "Sentence 2 rewritten."; sentence 2 replaced in place; the review shows **Verified** | ☐ |
| 10.2 | Same in Hindi ("वाक्य 2 फिर से लिखो") and Marathi ("वाक्य 2 पुन्हा लिहा") | Same, with the messages in Hindi or Marathi | ☐ |
| 10.3 | "Rewrite sentence 2", then "cancel" | "Cancelled."; the sentence is kept | ☐ |
| 10.4 | After "check words" finds words, say "read flagged words" | Each word with its sentence number and text, then how to fix it | ☐ |
| 10.5 | Say "skim" on a two-paragraph answer | "Paragraph 1. 1: The later rulers were… 2: …" | ☐ |
| 10.6 | Submit; wait for the rating question; press 4 | The question is spoken after "Submitted" (not over it); "Thank you. You gave 4 out of 5."; the teacher's review shows it | ☐ |
| 10.7 | Submit; "Speak a comment"; say "Two. The fan was too loud." | Rating 2 and the comment reach the teacher | ☐ |
| 10.8 | A Hindi and a Marathi speaker read the request letter on `/rights` and the new spoken messages | Natural and correct; note any wording to change | ☐ |
| 10.9 | Print the letter from `/rights` | Only the letter prints, on one page | ☐ |
| 10.10 | Teacher: Exams → "Create a sample mock exam", open it, join as a student | Practice mode walks the student through the commands; the first question asks for about 50 words | ☐ |
| 10.11 | New exam → preset "Competitive or entrance exam (DEPwD guidelines, 1 Aug 2025)" on a 2-hour exam | 40 minutes extra; the note says it's for job and professional-course exams and was on hold | ☐ |

Notes:

## 11. Multiple choice, phones, scribe-assist, Braille maths, live words, exam box

| # | Check | Expected | Pass |
| --- | --- | --- | --- |
| 11.1 | Paper with a multiple-choice question; in the exam say "answer B", then "change to C" | Options read with the question; "Answer B: …", then "Changed from B to C: …"; the review shows **Verified** | ☐ |
| 11.2 | Say "उत्तर बी" (Hindi) and "पर्याय सी" (Marathi) | Same | ☐ |
| 11.3 | "Which questions are unanswered?" | Lists the empty questions | ☐ |
| 11.4 | On a phone (Chrome, Android): join, Start, press and hold "Hold for a command", say "read my answer", let go | Command runs; no Space needed | ☐ |
| 11.5 | On the phone: browser menu → Add to home screen; open it | Opens full-screen at the join page | ☐ |
| 11.6 | Exam with **Scribe-assist mode**: the scribe types a sentence; the student holds the key and says "yes" | Read back; added; review shows "Written by the scribe, confirmed by the student", **Verified** | ☐ |
| 11.7 | Same, but the scribe types "/yes" | Refused: "Only the student can confirm…" | ☐ |
| 11.8 | Dictate a long sentence slowly | Grey words appear in the dock while speaking; the final sentence replaces them | ☐ |
| 11.9 | Dictate a formula; download the BRF; a braille transcriber reads it | Formula in Nemeth Code, correct | ☐ |
| 11.10 | Say "Akbar" so it's misheard, then "replace Agba with Akbar"; check Students → Voice profile | "Akbar" added | ☐ |
| 11.11 | Laptop A (exam box, no internet): run an exam, submit, "Download for the school server", note its key ID. Laptop B: Exam box imports → file + key ID | Imported, "Signatures checked", answers shown | ☐ |
| 11.12 | Edit one answer in the downloaded file, import again | Refused: "not the one the exam box signed" | ☐ |
| 11.14 | Dictate *formula v squared equals u squared plus 2 a s*, yes; then *explore formula*, *next*, *next*, *inside*, *stop*; then *next* | Part 1 of 3, part 2, part 3, "nothing inside", "Finished with the formula"; the last *next* goes to the next question. Try it in Hindi or Marathi too (सूत्र भागों में पढ़ो, अगला, बस) | ☐ |
| 11.13 | Look over every page in light, dark, high contrast and large text, and at phone width | Readable, nothing cut off, no sideways scrolling | ☐ |

Notes:

## 12. Lesson mode

| # | Do | Expect | Pass |
| --- | --- | --- | --- |
| 12.1 | Teacher: Lessons → New lesson; paste a lesson with `#` headings; Save; Share | "N sections"; a 6-letter code | ☐ |
| 12.2 | Student (another browser, not in an exam): `/lesson`, type the code | Title, sections list, section 1 shown | ☐ |
| 12.3 | Press Play | "Section 1 of N: …", then the section read in the lesson's language, then the next ones | ☐ |
| 12.3b | Press **Turn on voice commands** (or hold Space once): allow the microphone | "Voice commands on"; holding Space shows "Listening…"; a quick tap says "Hold the key down while you speak" | ☐ |
| 12.4 | Hold Space: "next", "previous", "section 3", "pause", "continue", "slower", "list the sections", "where am I" | Each runs; the highlighted section follows | ☐ |
| 12.5 | Hold Space and ask a question the lesson answers, then one it doesn't (e.g. about another topic) | A short answer from the lesson; then "This lesson doesn't cover that" | ☐ |
| 12.6 | Hold Space: "explain this section more simply" | The current section in simpler words | ☐ |
| 12.7 | Close and reopen the lesson | "Welcome back. You stopped at section …" | ☐ |
| 12.8 | Teacher: Questions asked → Show | The questions, no names; "not in the lesson" marked | ☐ |
| 12.9 | Student signed in to a running exam opens `/lesson/CODE` | "Lesson mode is closed while you are taking an exam." | ☐ |
| 12.9b | English lesson: **Listen in** → Hindi; Play; ask "नादिर शाह ने क्या लिया?" and "अकबर कौन था?" | Hindi text and voice, "भाग 1, 4 में से…"; an answer from the lesson; then "यह पाठ इस बारे में नहीं बताता…". A Hindi speaker judges the translation | ☐ |
| 12.10 | Same in Hindi or Marathi (a Hindi lesson; "अगला", "पुढचा", a question in that language) | Works; a native speaker checks the reading | ☐ |
| 12.11 | Hold Space: "quiz me"; answer question 1 by voice; say "skip"; answer question 3 in other words | 3 questions on this section; "Right!" / "Partly right" / "Not quite" with the lesson sentence; "Skipped"; at the end "You got N of 3 right" | ☐ |
| 12.12 | "quiz me on the whole lesson" (also "मुझसे सवाल पूछो", "मला प्रश्न विचारा"); mid-quiz say "stop the quiz", then "continue" | Questions from different sections; the quiz stops; the lesson reads on | ☐ |
| 12.13 | Teacher: Lessons → Quiz results | Answers per section, how many right; "Go over again" on a section where most were wrong; no names | ☐ |

Notes:
