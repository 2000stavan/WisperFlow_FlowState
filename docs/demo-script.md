# Lekhak demo script (about 4 minutes; a 3-minute cut is marked ✂)

Updated 30 Nov 2026 for the full build (audit groups A–C, survey items, redesign). One story from start to end: **Aarti, a blind student, writes her history exam by voice, and her teacher can prove every word is hers.** Everything below runs in this build; rehearse the live microphone on the demo laptop itself (see `docs/manual-testing.md`).

**Set up before recording**
- Lekhak running with the Sarvam key: the live link (`docs/deploy-live.md`), or `docker compose up --build` on the demo laptop. `/api/health` shows `"sarvam": true`.
- Teacher account with students "Aarti Desai, roll 12, needs: blind, uses NVDA" and one more. A paper with: Q1 multiple choice ("Which ruler built the Taj Mahal?", options Akbar / Shah Jahan / Aurangzeb / Babur); Q2 "Give two reasons for the decline of the Mughal Empire." (4 marks, about 80 words). An exam from it with the preset "Candidates with disabilities (DEPwD guidelines, 2018)" (extra time filled in). Open it; note the join code.
- Student in a second window (or a phone, or the kiosk in `desktop/kiosk`). Headphones off so the audience hears Lekhak. A backup video of this script, recorded beforehand.

## 1. The problem (20 s)
"In India, blind and dysgraphic students write exams through a human scribe, who can mishear, rephrase or quietly help. Lekhak lets them write by voice, in English, Hindi or Marathi, and proves every word is theirs."
Show the landing page for a second: "Every word, yours."

## 2. Student: join and start (30 s)
1. `/join` → code and roll number → **Join exam**. The recording notice is on the page; ✂ skip reading it out.
2. **Microphone check**: say your name → "I can hear you clearly."
3. **Start**: Lekhak says the paper's shape ("This paper has 2 questions, 5 marks, and 1 hour 20 minutes…") and reads Q1 with its options.

## 3. Answer by voice (70 s)
1. Hold Space (or the phone's "Hold for a command" button): "**answer B**" → "Answer B: Shah Jahan." The option turns green.
2. "**next question**" → Q2 is read, "About 80 words."
3. Speak: "The later Mughal rulers were weak. High taxes made the farmers poor." → the words appear in grey while speaking, then each sentence with a ✓ when the server has witnessed it.
4. Hold Space: "**replace weak with feeble**" → "Replaced."
5. Hold Space: "**how many words**" → "12 words in this answer. Question 2 asks for about 80: about 68 to go."
6. ✂ Hold Space: "**rewrite sentence 2**", then say the new sentence. Or "**formula x squared plus two x**" → read back from the formula itself → "yes".
7. ✂ (Hindi) "मुग़ल साम्राज्य कमज़ोर हो गया।"

## 4. Invigilator (25 s)
Teacher window → the exam's live view: Aarti writing, words, witnessed entries, time left. Send "Ten minutes left" → the student hears it. ✂ Point at the alerts line (a screen reader announces "Aarti (roll 12) is offline", for blind invigilators).

## 5. Submit and verify (45 s)
1. Student: "**submit**", "**yes**". The rating question follows; press 5.
2. Teacher: Aarti's review → **Verified.** Each sentence tagged spoken / voice edit / typed; click one to hear her say it; time per question; her rating.
3. The **answer sheet** QR code → `/verify` on a phone → "Genuine. Signed by this Lekhak server, and matches its record."
4. ✂ Download **Braille (BRF)**: the answer, with the formula in Nemeth Code.

## 6. Try to cheat (30 s)
1. Student window `/exam?demo` → **Tamper** (changes a sentence on the laptop and re-seals it locally) → submit → the review shows it **red: does not match the server copy**.
2. "A modified browser can't add words the student never said either: the server compares every sentence with what it heard itself." ✂ Play a text-to-speech clip into the mic → **possible recording**.

## 7. Built for real exam halls (20 s)
"It runs on one laptop in a hall without internet, and the signed results go to the school's server later, every signature checked. A scribe-assist mode keeps a human scribe honest: each sentence counts only after the student says yes. Students and parents get a page on their rights and a request letter in three languages. 289 automated tests, a browser test of the whole exam, and 100 students writing at once in our load test."

## Fallbacks during the demo
- **Sarvam or the internet down:** with the voice models loaded, the local engine takes over ("Offline recognition"); otherwise switch to the backup video, or use the **Keyboard** box with `/` commands (`/answer B`, `/replace weak with feeble`).
- **A command misheard:** "help", or say it again; or type it.
- **The microphone is blocked:** the microphone check says why; allow it from the icon next to the address bar.
- **Screen reader users:** the **Speech: my screen reader** button stops Lekhak's own voice so NVDA reads everything once.
