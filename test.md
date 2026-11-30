# Tests to do by hand (30 Nov)

Everything that can run without a person passes: about 300 automated tests, 3 browser tests, the load test, and the checks I ran by typing (scan import, diagrams, welcome back, questions hidden until Start, formula step-through). What's left needs **a real microphone, speakers, a phone, NVDA, a second laptop or a native speaker**.

Do **Part A** today, in order. Part B if there's time. The full checklist with every row is [docs/manual-testing.md](docs/manual-testing.md); the numbers in brackets point to it.

## Before you start (5 minutes)

1. Start the app (or use the one already running on port 8787):

   ```bash
   npm run build -w @lekhak/web
   ```

   ```bash
   uv --directory apps/api run --no-sync uvicorn lekhak_api.main:app --host 127.0.0.1 --port 8787
   ```

2. Open `http://localhost:8787/api/health`: `"ok": true` and `"sarvam": true`; for test 2, `whisper` is `ready`.
3. Use **Chrome**, the **demo laptop**, a **headset or the laptop microphone**, and **speakers on**.
4. As teacher (`/teacher`), set up once:
   - **students:** a new one for each run (new roll number): the microphone check and subject words show only once per exam on a device;
   - **paper:** Q1 multiple choice ("Which ruler built the Taj Mahal?", options Akbar, Shah Jahan, Aurangzeb, Babur); Q2 "Give two reasons for the decline of the Mughal Empire." (4 marks, about 80 words); **Subject vocabulary**: Plassey, Siraj ud-Daulah, Aurangzeb;
   - **exam:** from that paper, **Practice run off**, **spoken formulas on**; open it and note the join code.
5. Keep the teacher's **live view** open in a second window.

Hold **Space** for every command. Without it, the words are written into the answer.

## Part A: must do today (about 45 minutes)

### A1. The demo path, start to finish

| Step | Do | Expect | Pass | Notes |
| --- | --- | --- | --- | --- |
| 1 | `/join` → code, new roll number → **Join exam** → **No thanks** to the voice check | The microphone check appears | ☐ | |
| 2 | Microphone check: press Enter, say your name and roll number until the beep (1.1) | Level meter moves; "I can hear you clearly" | ☐ | |
| 3 | Subject words: say each word after the beep; say one wrong on purpose (2.1, 2.2) | Next word starts by itself; the wrong one is "added to your voice profile" | ☐ | |
| 4 | **Start** | The paper's shape is spoken, then Q1 with its options (9.8: before Start the question was hidden) | ☐ | |
| 5 | Hold Space: "answer B", then "change to C", then "answer B" (11.1) | "Answer B: Shah Jahan."; "Changed from B to C…" | ☐ | |
| 6 | Hold Space: "next question" | Q2 read; "About 80 words" | ☐ | |
| 7 | Dictate: "The later Mughal rulers were weak. High taxes made the farmers poor." (11.8) | Grey words while you speak; then two sentences with ✓ | ☐ | |
| 8 | Hold Space: "replace weak with feeble" | "Replaced." and the sentence changes | ☐ | |
| 9 | Hold Space: "how many words" | Word count against about 80 | ☐ | |
| 10 | Hold Space: "submit", then "yes" | "Submitted…"; then the rating question (10.6): press 4 → "You gave 4 out of 5" | ☐ | |
| 11 | Teacher: open the student's review (3.6) | **Verified.** Each sentence plays in your voice; rating 4 shown | ☐ | |

### A2. Unsure words (needs `whisper` ready) (5.1–5.3, 10.4)

| Do | Expect | Pass | Notes |
| --- | --- | --- | --- |
| New student. Dictate "Siraj ud-Daulah met Clive at Plassey." | A few seconds later a soft falling tone and "N words to check"; words underlined | ☐ | |
| Dictate a plain sentence: "The sky is blue." | No tone | ☐ | |
| Hold Space: "read flagged words" | Each word with its sentence number | ☐ | |
| Hold Space: "replace X with Y" for a flagged word | The underline goes | ☐ | |
| Can you tell the unsure tone from the "saved" and "error" tones? (5.5) | Yes | ☐ | |

### A3. Editing by voice (10.1, 10.3, 10.5)

| Do | Expect | Pass | Notes |
| --- | --- | --- | --- |
| Dictate three sentences. Hold Space: "rewrite sentence 2", then say a new sentence | "Say the new sentence 2 now…", then "Sentence 2 rewritten." | ☐ | |
| "rewrite sentence 2", then hold Space: "cancel" | "Cancelled."; the sentence is kept | ☐ | |
| Hold Space: "skim" | "1: The later… 2: …" | ☐ | |
| Hold Space: "delete paragraph 1", then "no" | Asks first; nothing deleted | ☐ | |
| Hold Space: "undo" after a change | The change is undone | ☐ | |

### A4. Formulas (9.2, 11.14)

| Do | Expect | Pass | Notes |
| --- | --- | --- | --- |
| Hold Space: "formula v squared equals u squared plus 2 a s", then "yes" | "I will write: v squared equals u squared plus 2 a s…"; "Formula added." | ☐ | |
| Hold Space: "explore formula", then "next", "next", "inside", "stop" | "This formula has 3 parts… Part 1 of 3: v squared", part 2, part 3, "This part has nothing inside", "Finished with the formula" | ☐ | |
| Hold Space: "formula a plus b over 2 c", yes; "explore formula", "inside" | "Part 1… The fraction"; then "The numerator: a plus b" | ☐ | |
| Hold Space: "formula x equals minus b plus or minus the square root of b squared minus 4 a c, all over 2 a" | **Known problem:** the AI usually gets this wrong. Expect "say it again" or a wrong read-back; say "no". Note what happened | ☐ | |

### A5. Network drop (3.1–3.6). Don't reload the exam page during this test

| Do | Expect | Pass | Notes |
| --- | --- | --- | --- |
| Start, say one sentence, then stop the server (Ctrl+C) | | ☐ | |
| Say two more sentences | "No connection…"; "2 recordings waiting for the network" | ☐ | |
| While offline, hold Space: "delete that" | Nothing is deleted | ☐ | |
| Start the server again; wait up to 30 s | Both sentences appear in order; "The connection is back" | ☐ | |
| Teacher's live view during this | "offline" appears, then clears | ☐ | |
| Submit; open the review | Verified; each sentence plays | ☐ | |

### A6. Invigilator (from the live view, during any run)

| Do | Expect | Pass | Notes |
| --- | --- | --- | --- |
| Send the announcement "Ten minutes left" | The student hears it | ☐ | |
| Pause, then resume; add 5 minutes (4.5 in English) | Each is spoken to the student | ☐ | |
| Reload the student's exam page mid-exam (9.6) | "Welcome back…", where you were, time left | ☐ | |

### A7. The cheating demo

| Do | Expect | Pass | Notes |
| --- | --- | --- | --- |
| Open the exam as `/exam?demo`, dictate a sentence, press **Tamper (demo)**, submit | The review shows that sentence **red: doesn't match the server copy** | ☐ | |
| Play a text-to-speech clip from a phone into the microphone (6.3) | Review marks it "possible recording" or "check voice" | ☐ | |
| Print the answer sheet; scan the QR code with a phone (9.4) | `/verify` says "Genuine" (the phone must reach the server address) | ☐ | |

### A8. Lesson mode (new; full list in section 12 of the checklist)

| Do | Expect | Pass | Notes |
| --- | --- | --- | --- |
| Teacher: **Lessons** → New lesson, paste a lesson with `#` headings, Save, **Share** | A 6-letter lesson code | ☐ | |
| In a browser **not** signed in to an exam: `/lesson`, type the code, **Play** | "Section 1 of N…", then the lesson read aloud | ☐ | |
| Hold Space: "next", "section 3", "pause", "where am I" | Each runs; the highlighted section follows | ☐ | |
| Hold Space and ask something the lesson answers, then something it doesn't | A short answer from the lesson; then "This lesson doesn't cover that" | ☐ | |
| Teacher: Questions asked → Show | Your questions, no names | ☐ | |

## Part B: if there's time

| # | Test | Needs | Pass | Notes |
| --- | --- | --- | --- | --- |
| B1 | **Phone** (11.4, 11.5): join, Start, press and hold "Hold for a command", say "read my answer"; then Add to home screen. Needs HTTPS: easiest on the live link | Android phone | ☐ | |
| B2 | **Hindi** (4.1–4.5): Hindi question; "कितने शब्द हुए", "सारे प्रश्न पढ़ो", "फिर से बोलो", "सबमिट करो" then "नहीं"; "उत्तर बी" on a multiple-choice question; "सूत्र भागों में पढ़ो" | Hindi speaker | ☐ | |
| B3 | **Marathi** (4.6, 4.7): "किती शब्द झाले", "सगळे प्रश्न वाचा", "पुन्हा सांगा", "पुढचा प्रश्न", "सबमिट करा" then "होय"; "पर्याय सी" | Marathi speaker | ☐ | |
| B4 | **Rights page** (10.8, 10.9): read the request letter on `/rights` in Hindi and Marathi; print it | Native speakers, printer | ☐ | |
| B5 | **NVDA** (section 8): **Speech: my screen reader**, screen off; join, exam, Space commands, submit | Windows laptop with NVDA | ☐ | |
| B6 | **Second laptop over HTTPS** (section 7) | Second laptop | ☐ | |
| B7 | **Scribe-assist** (11.6, 11.7): exam with Scribe-assist on; the scribe types a sentence, the student says "yes"; then the scribe types "/yes" | Two people | ☐ | |
| B8 | **Study mode** (9.7): dictate notes, **Tidy with AI**, **Read aloud**, download | Microphone, speakers | ☐ | |
| B9 | **Mock exam** (10.10): Exams → "Create a sample mock exam", open it, join | | ☐ | |
| B10 | **Exam box** (11.11, 11.12): laptop A without internet runs an exam → "Download for the school server"; laptop B imports it; then try an edited file | Two laptops | ☐ | |
| B11 | **Looks** (11.13): every page in light, dark, high contrast, large text and phone width | | ☐ | |
| B12 | **Live link** (`docs/deploy-live.md`): `/api/health` on the https address; a teacher signs up; a phone joins | Server | ☐ | |

## Skip unless a judge asks

- Scored 10-clip runs in quiet and noisy rooms (6.1, 6.2).
- Braille maths checked by a transcriber (11.9).

## When something fails

Write under **Notes** what you did, what you expected, what happened and the browser. Then tell me, and I'll fix it on a side branch.
