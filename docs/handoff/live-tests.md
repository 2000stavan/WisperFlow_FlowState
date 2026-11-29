# Live tests only a person can do (TASKS 9.4 and 9.5)

These need a real laptop, a real microphone and (for 9.4) the NVDA screen reader. Record what happens in the tables below and paste them into `TASKS.md` ("Notes from Phase 9") and `docs/implementation/10-phase-9-product-plan.md`.

Before you start: `apps/api/.env` has `SARVAM_API_KEY`; the API runs (`npm run dev`, or Docker); a teacher, a student and an exam exist; use Chrome or Edge.

## 9.5 Live microphone

### What to say
Make a `reference.txt` with one line per dictated clip, exactly what you will say (lines starting with `#` are ignored). Pause about a second after each line so it becomes its own clip. Suggested set (12 clips):

```
# English
The Mughal empire declined after the death of Aurangzeb.
High taxes and weak rulers made the empire harder to control.
In 1757 the British won the Battle of Plassey.
Photosynthesis turns light, water and carbon dioxide into glucose.
# Hindi
मुग़ल साम्राज्य औरंगज़ेब की मृत्यु के बाद कमज़ोर हो गया।
किसानों पर कर बहुत ज़्यादा था।
प्रकाश संश्लेषण में पौधे सूर्य के प्रकाश से भोजन बनाते हैं।
# Mixed
Akbar ने Fatehpur Sikri बनवाया था।
Plassey की लड़ाई 1757 में हुई थी।
Photosynthesis के लिए chlorophyll ज़रूरी है।
# Commands (hold Space): these are not scored as dictation, just note whether they worked
# replace weak with feeble / undo / go to sentence two / read my answer / add box Sun / arrow to Leaf
```

### How to run it
1. Do it twice: once in a **quiet room**, once in a **noisy room** (fan on, people talking, about 1 m away). Use a new student roll number for each run, so each run is its own export.
2. Join, accept the voice-check consent and record the 30-second voiceprint, press Start, and say the lines.
3. Also try 3 to 5 commands from the last line and note which worked first time.
4. Teacher: Students page → **Export data** for that student. Then:

```bash
cd apps/api
.venv/Scripts/python -m lekhak_api.livetest path/to/lekhak-student-XX.zip path/to/reference.txt
```

It prints the word error rate (WER) per clip and overall, and how many clips got "check voice" or "possible recording".

5. For anti-spoofing (3.7's unfinished Done-when): play two Sarvam or phone text-to-speech clips through a speaker into the mic during one run, and note whether the review page marks them "possible recording" or "check voice".

### Record

| Run | Room | Language | Clips | WER | check voice | possible recording | Commands that worked |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | quiet | English | 4 | | | | |
| 1 | quiet | Hindi | 3 | | | | |
| 1 | quiet | mixed | 3 | | | | |
| 2 | noisy | English | 4 | | | | |
| 2 | noisy | Hindi | 3 | | | | |
| 2 | noisy | mixed | 3 | | | | |
| 3 | TTS through a speaker | | 2 | | | | |

Also note: did the browser's silence filter (Silero) cut off any words? Did a fan or typing ever start a clip by itself?

## 9.4 NVDA screen reader

Install NVDA (nvaccess.org), start it, open the exam in Chrome, and do the whole exam with the screen off or eyes closed, using only the keyboard and voice.

### What to listen for
Lekhak speaks for itself (its own voice). The exam page also has regions a screen reader announces by itself:
- the status line under the microphone (`role="status"`, `aria-live="polite"`): every message Lekhak speaks is also written here;
- "Your answer" (`aria-live="polite"`): changes when a sentence is added;
- the save pill ("Saving…", "Saved to server"), the offline and paused pills (`role="status"`);
- the announcement and conflict banners (`role="alert"`).

So with NVDA on, expect **double speech**: Lekhak says "Replaced. …" and NVDA reads the same text from the status line. That is the main thing to measure and the likely fix (a "screen reader mode" that leaves the talking to NVDA, or that quietens these regions) needs the results first.

### Record

| Step | What NVDA said | What Lekhak said | Double? | Missing or unclear? |
| --- | --- | --- | --- | --- |
| Join page: fields and button labels | | | | |
| Consent screen: is "press Enter to agree" reachable | | | | |
| Press Start, the first question | | | | |
| Dictate a sentence | | | | |
| A command (replace, undo) | | | | |
| "Saved to server" changes | | | | |
| Practice paper: an exercise instruction | | | | |
| A diagram: "add box Sun" (the drawing's label) | | | | |
| Submit, then yes | | | | |

Then tick 9.4 only if nothing is missing and the double speech is fixed or judged acceptable.
