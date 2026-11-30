# Lekhak: the 3-minute video

**One story:** Aarti, a blind student, writes her history exam by voice, her teacher can prove every word is hers, and after school she studies with the same voice. Eight scenes, 3:00 in all. The full live script is [docs/demo-script.md](docs/demo-script.md); this file is the video.

## How to make it fit

- **Record each scene separately**, then join them. Cut every wait: the AI thinking, page loads, typing a code. Nobody needs to watch a spinner.
- **Keep Lekhak's voice in the video**, but set the speed to *Faster* (1.25×) before recording, and cut a reply short once its point is made (the caption carries the rest).
- **Put a caption on every spoken command** ("🎙 answer B"), bottom of the screen, so a judge sees what was said even with the sound low.
- **The narration is about 250 words**: about 2 minutes at a calm pace, which leaves the rest for Lekhak's own voice. Record it after the screen, over the cut video, and leave Lekhak's replies audible in the gaps.
- Zoom the browser to 125% so text reads on a small screen. Hide the bookmarks bar and notifications.
- Timings below are where each scene **ends**. If you run over, the ✂ lines go first.

## The scenes

### 1. The problem · 0:00–0:15
**Screen:** the landing page, "Every word, yours." Slow zoom on the heading.

**Say:** "In India, a blind student writes her exam through a human scribe, someone who can mishear her, rephrase her, or quietly help her. Lekhak lets her write it herself, by voice, and proves every word is hers."

### 2. Joining · 0:15–0:30
**Screen:** `/join` → code and roll number (cut the typing) → the microphone check: she says her name, "I can hear you clearly" → **Start**; Lekhak begins reading "2 questions, 5 marks…".

**Say:** "Aarti joins with a code. Lekhak checks her microphone, and only then shows the paper, so her clock is fair. Everything is read aloud."

### 3. Writing by voice · 0:30–1:25 (the heart of it)
**Screen:** the exam page. She holds **Space** for each command; captions show what she says.

| Time | She says | What it shows |
| --- | --- | --- |
| 0:30 | "answer B" | "Answer B: Shah Jahan." **Multiple choice by voice** |
| 0:38 | "next question" | Q2 read aloud, "about 80 words" |
| 0:45 | *(dictates)* "The later Mughal rulers were weak. High taxes made the farmers poor." | **Words appear while she speaks** (grey), then each sentence gets its ✓ |
| 1:00 | "replace weak with feeble" | **Editing without seeing the screen** |
| 1:08 | "how many words" | "12 words, about 68 to go" |
| 1:14 | *(in Hindi)* "मुग़ल साम्राज्य कमज़ोर हो गया।" | **Indian languages**: Hindi text appears |
| ✂ | "formula v squared equals u squared plus 2 a s", "yes" | Spoken maths, read back from the formula |

**Say (over 0:30–1:25, in the gaps):** "She holds the space bar to give a command, and lets go to write. Multiple choice, moving between questions, live words as she speaks, editing, a word count: all by voice, all spoken back, so she never needs the screen. A tick means the server heard that sentence itself. It works in Hindi and Marathi too."

### 4. The invigilator · 1:25–1:40
**Screen:** the teacher's live view: Aarti's row, word count, time left, witnessed entries. Click **Announce**, "Ten minutes left"; cut to the student window hearing it.

**Say:** "The invigilator follows every student live, and can speak to the whole hall at once."

### 5. Submit and verify · 1:40–2:10
**Screen:** student says "submit", "yes" → teacher opens Aarti's review: **Verified**, each sentence tagged *spoken* or *voice edit*; click one and **hear her say it** → the answer sheet's QR code → scan it with a phone → `/verify`: "Genuine. Signed by this Lekhak server."

**Say:** "When she submits, the teacher sees every sentence with how it was written, and can hear Aarti say it. The printed sheet carries a signed QR code: anyone can check it's genuine."

### 6. Try to cheat · 2:10–2:30 (the strongest moment)
**Screen:** student window at `/exam?demo` → **Tamper (demo)** changes a sentence and re-seals it → submit → the review shows that sentence **red: doesn't match the server copy**. Hold on the red for two seconds.

**Say:** "Now someone edits her answer on the laptop and re-signs it. Lekhak catches it: that sentence doesn't match what the server heard. Words she never said can't get in."

### 7. Learning, not just exams · 2:30–2:50
**Screen:** `/lesson` → the lesson code → **Play**: "Section 1 of 3: Weak rulers…" (2 s) → she holds Space, asks "What does Diwan mean?" → an answer from the lesson → she says **"quiz me"** → "Question 1 of 3…" → she answers → **"Right!"** and "The lesson says: …".

**Say:** "Lekhak isn't only for exam day. Teachers share lessons; students listen, ask questions answered only from the teacher's material, and say 'quiz me' to test themselves, all by voice. The teacher sees which sections the class found hard."

> **Quiz me is on the branch `lesson-quiz`.** Merge it into `main` before recording. Without it, end the scene on the Diwan answer and cut "and say 'quiz me' to test themselves".

### 8. Built for real exam halls · 2:50–3:00
**Screen:** a closing card with four lines, one after another, then the logo and the live link:
- Works without internet, results synced later
- English, Hindi, Marathi
- Every answer signed and verifiable
- 300+ automated tests

**Say:** "It runs on a single laptop with no internet, in three languages, with every answer signed. Lekhak: every word, yours."

## Set up before recording

- [ ] The app running with the Sarvam key; `/api/health` shows `"sarvam": true`. Voice speed **Faster**.
- [ ] A teacher account. Students: "Aarti Desai, roll 12, needs: blind, uses NVDA".
- [ ] A paper: Q1 multiple choice "Which ruler built the Taj Mahal?" (Akbar, Shah Jahan, Aurangzeb, Babur); Q2 "Give two reasons for the decline of the Mughal Empire." (4 marks, about 80 words).
- [ ] An exam from it (preset "Candidates with disabilities (DEPwD guidelines, 2018)"), opened; note the join code.
- [ ] A **new roll number for each take** (the microphone check shows once per device).
- [ ] A lesson shared with a code, with `#` headings, for example:
  ```
  # Weak rulers
  After Aurangzeb died in 1707, the emperors who came after him were weak. Powerful nobles, called Diwans, controlled the court.
  # Invasions
  In 1739 Nadir Shah of Persia invaded Delhi and took away the Peacock Throne.
  # New powers
  The British East India Company won the Battle of Plassey in 1757 and slowly took control of Bengal.
  ```
- [ ] Two browser windows (student, teacher) and a phone for the QR scan; screen recorder at 1080p; a quiet room for the voice.
- [ ] Rehearse scene 3 once: it is the longest and the one judges remember.

## If a judge asks afterwards

**What else it does** (one line each, not in the video): server-attested transcripts and a hash-chained witness log; voiceprint, second-voice and recording detection; one device per exam; scribe-assist mode where each sentence counts only after the student's spoken yes; spoken maths explored part by part; Braille download with Nemeth Code; screen-reader mode, high contrast, large text, phone app; scanned paper import; DEPwD rule presets, pause and extra time; AI-suggested marks (only a suggestion); a rights page with a request letter; encryption per session, consent (guardian consent for minors), recordings that expire; offline exam box; a local Whisper engine without internet.

| Question | Honest answer |
| --- | --- |
| "How accurate is it?" | Only measured on a few clean recorded sentences, offline: Hindi 0% word errors on both; Marathi 0% on one and 40% on the other. Real teenagers in a noisy room is the next test |
| "Has a real student used it?" | Not yet. Interviews and a trial with real students are the next step |
| "Why not Google or Wispr Flow?" | They polish and rewrite your words. An exam needs exactly what was said, plus proof of who said it |
| "Can a student cheat with a recording?" | Every sentence is checked against her voiceprint, for a second voice and for a recording; a flag sends it to the teacher to listen |
| "Does it work without internet?" | Yes, on a hall laptop with the local engines; results sync later |
| "Is it legal for board exams?" | Boards decide. The government's 2025 guidelines favour independent writing with technology (on hold until 31 Mar 2026; say "the direction is…", not "the law requires…"). We built to their rules |
