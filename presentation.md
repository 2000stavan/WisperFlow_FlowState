# Lekhak: what to show in the presentation

**One story:** Aarti, a blind student, writes her history exam by voice, and her teacher can prove every word is hers. About 4 minutes live; the parts marked ✂ are cut for a 3-minute version. The step-by-step script is [docs/demo-script.md](docs/demo-script.md); this file is the list of what to show and what to say about it.

## The pitch in one line

"Blind and dysgraphic students in India write exams through a human scribe who can mishear, rephrase or quietly help. Lekhak lets them write by voice, in English, Hindi or Marathi, and proves every word is theirs."

**Why now (one slide):**
- The Government of India's 2025 exam guidelines ask examining bodies to let candidates write **independently with technology**, including voice recognition in Indian languages, and to use fewer scribes. They name scribe collusion as an integrity concern.
- Lekhak is that independent mode, with proof.
- ⚠️ **Say it carefully:** a memo of 30 Dec 2025 put those guidelines on hold until 31 Mar 2026, and what applies after that isn't confirmed. Say "the government's direction is…", not "the law requires…".
- Numbers worth one line each:
  - about 2.1 million identified children with special needs in Indian schools (UDISE+ 2023–24), and far more with undiagnosed writing difficulties;
  - England approves about 49,000 scribe or speech-recognition arrangements a year.

  Both are secondary sources; see `survey.md`.

## Set up before you present

- [ ] The app running with the Sarvam key: the live link, or the demo laptop. `/api/health` shows `"sarvam": true`.
- [ ] A teacher account. Students: "Aarti Desai, roll 12, needs: blind, uses NVDA", plus one more.
- [ ] A paper:
  - Q1 multiple choice: "Which ruler built the Taj Mahal?" (Akbar, Shah Jahan, Aurangzeb, Babur);
  - Q2: "Give two reasons for the decline of the Mughal Empire." (4 marks, about 80 words).
- [ ] An exam from it with the preset "Candidates with disabilities (DEPwD guidelines, 2018)". Open it and note the join code.
- [ ] Two windows: student and teacher's live view. Speakers on, so the audience hears Lekhak.
- [ ] A **new roll number** if you rehearsed with Aarti (the microphone check shows once per device).
- [ ] The **backup video** of the whole demo, recorded beforehand.
- [ ] A phone, to scan the QR code.

## What to show, in order

### 1. The problem (20 s)
- The landing page: "Every word, yours."
- The one-line pitch above.

### 2. Joining (30 s)
- **Join** with code and roll number.
- **Microphone check:** say your name → "I can hear you clearly." It says exactly what's wrong if the mic is blocked or missing.
- **Start:** the questions were hidden until now, so the clock is fair. Lekhak reads the paper's shape ("2 questions, 5 marks…") and then Q1 with its options.

### 3. Writing by voice (70 s), the heart of the demo
Hold **Space** (on a phone, the "Hold for a command" button) for each command:

| Say | Shows |
| --- | --- |
| "answer B" | **Multiple choice by voice:** "Answer B: Shah Jahan." The server checks the student really said B |
| "next question" | Q2 read aloud, with "About 80 words" |
| *(dictate)* "The later Mughal rulers were weak. High taxes made the farmers poor." | **Words appear while speaking** (grey), then each sentence gets a ✓ once the server has witnessed it |
| "replace weak with feeble" | **Editing without the screen** |
| "how many words" | "12 words… about 68 to go" |
| ✂ "rewrite sentence 2", then the new sentence | **Re-dictate a sentence** |
| ✂ "formula v squared equals u squared plus 2 a s", "yes" | **Spoken maths:** read back from the formula itself, then confirmed |
| ✂ "explore formula", "next", "inside", "stop" | **Formula part by part** for a blind student |
| ✂ *(in Hindi)* "मुग़ल साम्राज्य कमज़ोर हो गया।" | **Indian languages** |

Say: "Everything is spoken back, so she never needs to see the screen. Space separates commands from her answer, with its own sounds."

### 4. The invigilator (25 s)
- Teacher's **live view:** Aarti writing, her word count, time left, witnessed entries.
- Send "Ten minutes left": the student hears it.
- ✂ Alerts are read aloud too ("Aarti is offline"), for invigilators who are blind themselves.

### 5. Submit and verify (45 s)
- Student: "submit", "yes". The rating question follows; press 5.
- Teacher: Aarti's review shows **Verified.**
  - Each sentence is tagged spoken, voice edit or typed.
  - Click one to **hear her say it**.
  - Time per question, and her rating.
- The **answer sheet's QR code** → scan with the phone → `/verify` says "Genuine. Signed by this Lekhak server."
- ✂ The **Braille (BRF) download**, with the formula in Nemeth Code.

### 6. Try to cheat (30 s), the strongest moment
- Student window at `/exam?demo` → **Tamper (demo)** changes a sentence on the laptop and re-seals it → submit → the review shows it **red: doesn't match the server copy**.
- Say: "A modified browser can't add words she never said either: the server compares every sentence with what it heard itself."
- ✂ Play a text-to-speech clip into the microphone → **possible recording**.

### 6b. ✂ Lesson mode (30 s, optional)
- Teacher: **Lessons** → the shared lesson's code.
- Student: `/lesson` → the code → **Play**: "Section 1 of 4: Weak rulers…".
- Hold Space: "section 3", then ask "What does Diwan mean?" → an answer from the lesson. Then ask "Who was Akbar?" → "This lesson doesn't cover that".
- Say: "Lekhak isn't only for exams. Teachers share lessons, and students listen and ask, with answers only from the teacher's own material."

### 7. Built for real exam halls (20 s, spoken over the review page)
- **No internet:** runs on one laptop in the hall; signed results go to the school's server later, every signature checked (the offline exam box).
- **Patchy network:** recordings wait and are resent, and nothing is lost. A reload says "Welcome back" and where she was.
- **Scribe-assist mode** keeps a human scribe honest: each sentence counts only after the student says yes in her own voice.
- **A rights page** with a printable request letter, in three languages.
- About 300 automated tests, a browser test of the whole exam, and 100 students writing at once in our load test.

## Features to mention (not to demo)

If a judge asks "what else does it do?":

**Integrity**
- Server-attested transcripts.
- Hash-chained witness log.
- A voiceprint check, and detection of a second voice or a recording.
- One device per exam.
- Joining PINs.
- Ed25519-signed answer sheets with a public verify page.

**For the student**
- Practice mode, with guided exercises.
- Study mode for homework, with AI tidying (closed during exams).
- "Read flagged words" and "skim".
- The unsure-word tone.
- Spell mode.
- Voice settings: faster, slower, brief, detailed.
- Voice-built diagrams.
- Screen-reader mode for NVDA.
- High contrast and large text.
- The phone app (add to home screen).
- The voice profile learns from the student's corrections.

**For the teacher**
- Scanned paper import (Sarvam Vision).
- Roster from CSV.
- Exam-rule presets (DEPwD 2018 and 2025, language paper).
- Pause and extra time.
- Announcements.
- Auto-submit if a laptop dies.
- Results ZIP.
- AI-suggested marks (only a suggestion).
- A sample mock exam and an invigilator guide.

**Privacy**
- Lesson mode: shared by code, read section by section, questions answered only from the lesson (checked against the lesson text), closed during exams; the teacher sees questions asked without names.
- An encryption key per session.
- Recordings expire when the teacher chooses.
- Consent covers the voiceprint and the answer audio.
- Guardian consent for minors.
- Student data export and delete.

**Offline**
- A local Whisper engine double-checks dictation and takes over without internet.
- IndicConformer for Indian languages offline.

**Runs anywhere:** Docker in one command, HTTPS for a hall network, the live link, and a locked kiosk app.

## If a judge asks a hard question

| Question | Honest answer |
| --- | --- |
| "How accurate is it?" | Only measured on a few clean recorded sentences, offline: Hindi 0% word errors on both; Marathi 0% on one and 40% on the other (ळ heard as ल, among others). Real teenagers speaking Hinglish in a noisy room is the next test; research says that's where errors rise |
| "Has a real student used it?" | Not yet. Interviews and a real-student trial are the next step |
| "Why not Google or Wispr Flow?" | They polish and rewrite your words. An exam needs exactly what was said, plus proof of who said it |
| "What if the AI writes a formula wrong?" | The read-back comes from the formula itself, so the student hears exactly what will be written and can say no. Long formulas (like the quadratic) are still unreliable |
| "Can a student cheat with a recording?" | Every sentence is checked against her voiceprint, for a second voice and for a recording; a flag sends it to the teacher to listen |
| "Does it work without internet?" | Yes, on a hall laptop with the local engines; results sync later |
| "Is it legal for board exams?" | Boards decide. The government's direction favours independent writing with technology; we built to its rules (encryption, consent, extra time) |

## If something goes wrong on stage

- **Sarvam or the internet is down:** with the voice models loaded, the local engine takes over ("Offline recognition"). Otherwise play the backup video, or use the **Keyboard** box with `/` commands (`/answer B`, `/replace weak with feeble`).
- **A command is misheard:** say it again, or type it.
- **The microphone is blocked:** the microphone check says why; allow it from the icon next to the address bar.
- **The screen reader talks over Lekhak:** press **Speech: my screen reader**.
