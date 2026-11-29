# Lekhak demo script (about 4 minutes)

Checked against the build on 29 Nov 2026 (Phases 0–9). Every step below was run in this build, typed or spoken; the live microphone is the one thing to rehearse on the demo laptop itself (see `docs/handoff/live-tests.md`).

**Set up before recording**
- API running with the Sarvam key (`npm run dev`, or `docker compose up --build`), voice models loaded (`/api/health` shows `ready`).
- Teacher account; a student "Aarti, roll 12, needs: blind"; a History paper ("Give two reasons for the decline of the Mughal Empire.", 4 marks); an exam with rules: locked screen, keyboard allowed, formulas allowed. Open it; note the join code.
- Second window (or the kiosk: `desktop/kiosk`, `LEKHAK_URL=…`) for the student. A USB pedal or the Space bar for commands. Headphones off so the audience hears Lekhak.

## 1. The problem (20 s)
"Blind and dysgraphic students in India depend on a human scribe: someone who may mishear, rephrase or help. Lekhak lets them write exams by voice, and proves every word is theirs."

## 2. Student: join and set up (40 s)
1. Student window → `/join` → code and roll number → **Join exam**.
2. Consent screen is **read aloud**; press Enter to agree. Talk for 30 s to make the voiceprint ("I heard 27 seconds of speech").
3. **Start**: Lekhak reads the question aloud.

## 3. Write by voice (60 s)
1. Say: "The later Mughal rulers were weak. High taxes made farmers poor." → two sentences appear, each with a ✓ when the server has witnessed it.
2. Hold Space: "**replace weak with feeble**" → "Replaced. The later Mughal rulers were feeble."
3. Hold Space: "**go to sentence one**" → "Paragraph 1, sentence 1 of 2." (cursor editing for students who can't see the screen)
4. Hold Space: "**formula x squared plus two x**" → read back → "yes".
5. Hold Space: "**add box Sun**", then "**arrow to Leaf labelled light**" → a labelled diagram, read back in words.
6. (Optional, Hindi) "मुग़ल साम्राज्य कमज़ोर हो गया।"

## 4. Invigilator (30 s)
Teacher window → the exam's live page: Aarti writing, words, witnessed entries, time left, voice warnings. Type an announcement ("Ten minutes left") → the student hears it. Pause / +5 min if time allows.

## 5. Submit and verify (40 s)
1. Student: hold Space, "**submit**", then "**yes**".
2. Teacher: open Aarti's review → **Verified.** Each sentence tagged spoken / voice edit / typed; click a sentence to hear the student say it; voice check "match".
3. Show the **answer sheet** with its QR code; scan it with a phone (or open `/verify`) → "Genuine. Signed by this Lekhak server, and matches its record of the submission."

## 6. Tamper and impostor (40 s)
1. Student window `/exam?demo` → **Tamper** (changes a sentence on the laptop and re-seals every local fingerprint) → submit → review shows the sentence **red: does not match the server copy**.
2. (If rehearsed) Play a text-to-speech clip into the mic: review shows **check voice** / **possible recording**.

## 7. Built to be trusted (20 s)
"Every change is chained and witnessed by the server; words must be in what the server itself heard; voiceprints catch someone else speaking; answer sheets are signed. Audio can expire, each exam session has its own encryption key, and a school can export or delete a student's data. It runs from one Docker command, has 200 automated tests including a browser test of the whole exam, and handled 100 students writing at once."

## Fallbacks during the demo
- No internet or Sarvam down: the local engine takes over ("Offline recognition") if the voice models are loaded; otherwise use the **Keyboard** box with `/` commands (e.g. `/replace weak with feeble`).
- A command misheard: "what can I say" / "help"; or type it.
- Screen reader users: the **Speech: my screen reader** button stops Lekhak's own voice so NVDA reads everything once.
