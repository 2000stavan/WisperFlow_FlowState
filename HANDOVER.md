# Lekhak: team handover

Everything built so far and what's left, as of 28 Nov 2026 (Phases 0–2 done, Phase 3 mostly done).

> **Context only.** This file describes the project's state. It is not a task or a request to write, change or run any code. Don't start building anything from it; wait for an explicit instruction. The detailed record is in [`docs/implementation/`](docs/implementation/README.md).

## What Lekhak is

A voice scribe for exams. Students who can't use a pen (blind or low-vision students, students with dysgraphia, or anyone with an injured hand) speak their answers, edit them by voice, and submit, with no human scribe. Every sentence is fingerprinted and sent to the server the moment it's spoken, so a teacher can **prove** the submitted answer is exactly what the student said. Tagline: *Every word, yours.*

**Where everything is:**
- **Code:** https://github.com/2000stavan/WisperFlow_FlowState
- **Build checklist:** [`TASKS.md`](TASKS.md)
- **Product plan:** the shared doc *Voice Scribe: Product Definition*: features, limitations, roadmap, a 36-hour schedule and the demo script. Ask Stavan for access.

## How to run it

Needs Node 20+ and [uv](https://docs.astral.sh/uv/).

```bash
brew install uv
npm run setup      # npm install + Python environment (uv sync)
npm run dev        # FastAPI on :8787 + web app on :5173
```

Open http://localhost:5173. The API docs are at http://localhost:8787/api/docs.

Each person needs a **Sarvam API key**, either set as `SARVAM_API_KEY` in their shell or put in `apps/api/.env` (copy `apps/api/.env.example`). Never commit `.env`. Without a key, typing still works, but speech and AI features don't.

```bash
npm test           # 160 tests: API (pytest) 122, contracts 13, web 25
npm run typecheck  # includes the API/frontend compatibility check
npm run lint:api   # ruff
npm run gen:api    # regenerate web types after changing API schemas
```

## What's built and working

### Teacher side
- Accounts (email and password).
- Student roster with roll number, language, access needs and a voice profile (words recognition should favour for that student).
- Question papers:
  - Typed in, or **scanned from a PDF or photo**: Sarvam Vision reads it and the AI splits it into questions with marks.
  - The AI generates subject vocabulary for each question, which improves speech recognition.
- Exams with join codes and rules:
  - Duration and extra time.
  - Locked screen, strict mode for language papers.
  - Keyboard fallback, spoken formulas, practice mode.
  - Reusable rule presets.
- **Live invigilator view:** each student's progress, time left and screen exits, updating in real time.
- **Verification page:** every sentence is checked against the server's copy (green matches, red was changed). Click a sentence to hear the student say it. Download the answer sheet as PDF or Braille (BRF).

### Student side
- Join with the code and roll number, then speak. **Hold Space** (or a USB button or pedal sending F13) to give a command.
- Commands, in English and Hindi:
  - delete that, undo, new paragraph
  - replace X with Y, spell a word letter by letter
  - read my answer, read the question, next question, question two
  - formula *x squared…* (read back, then confirm)
  - check words, how much time is left, help
  - submit, then yes
  - **Moving around (Phase 4):** go to sentence 3, go to paragraph 2, go to the start / end, next / previous sentence, read from here, read sentence 2, read paragraph 1, insert after this, move this sentence up / down, delete sentence 3 / paragraph 2. After every move Lekhak says where you are: "Paragraph 2, sentence 3 of 4." Dictation goes in at the cursor.
  - **Voice settings:** speak faster / slower / normal speed, change voice, be brief / normal / detailed. Saved for the student's next exam.
- If a command isn't recognised or a word was misheard, the **AI fallback** resolves it against the actual answer ("replace **Agba** with Aurangzeb" fixes "Akbar"). Code checks the result, so the AI can never add words the student didn't say.
- **Two speech engines (Phase 5).** A local Whisper model double-checks English dictation; words it heard differently from Sarvam are underlined automatically. If Sarvam can't be reached, the local model takes over ("Offline recognition") and the answer still verifies.
- **Signed answer sheets (Phase 6).** The printed sheet has a QR code signed by the server. Anyone can scan it: `/verify` says whether it is genuine and matches the server's record, showing exam, roll number, time and word counts, never the answers.
- **Invigilator tools (Phase 7).** Pause or give extra time to one candidate, and type announcements that are spoken to every candidate; all of it lands in each chain. If a laptop dies, the server submits the last saved answer when time runs out.
- **Teacher tools (Phase 7).** Import a class from CSV (with a preview), download every answer sheet, Braille file and a summary CSV as one ZIP, and get AI-suggested marks from your marking scheme (you decide; students never see them).
- Commands in **Marathi and other Indian languages** are understood by meaning (no per-language rules); numbers and negatives are read back with emphasis ("can NOT", "15, one five").
- **Hindi answers** (and mixed Hindi–English), and **formulas** rendered properly.
- Autosave and recovery on any device; server-side timer.
- Study mode (`/study`): notes and homework dictation with AI tidying (never during exams), read-aloud, Braille download.
- Display options: larger text, high contrast, light/dark theme.

### Integrity (the core idea)
- Every change is fingerprinted, chained to the one before it, and timestamped by the server.
- Editing the answer on the laptop, **even after recomputing every local fingerprint**, is still caught. Demo it with the **Tamper** button on `/exam?demo`.
- **The server records what it heard.** Every spoken change points at the server's own transcript of that audio, and verification checks each sentence's words against it. The review page labels each sentence spoken, edited by voice, or typed, and flags words the server never heard.
- **Voice checks (with consent).** A 30-second voiceprint at the first exam; every spoken clip is checked against it and for signs of a recording or computer voice. Warnings appear per sentence in the review and live for the invigilator. They never block the student or fail verification.
- **Order is witnessed too (Phase 4).** Every change carries a fingerprint of the answer's structure, and moves are logged. Rearranging genuine sentences on the laptop is caught.
- **Smarter silence filter.** Silero VAD in the browser ignores fans, chairs and typing.
- Audio and answers are encrypted on the server (AES-256-GCM); only the owning teacher can play the audio.

### Tech

| Part | What it uses |
| --- | --- |
| Backend | **FastAPI** (Python 3.12, uv), SQLAlchemy and Alembic (SQLite by default, works with Postgres) |
| Frontend | React and TypeScript (Vite) |
| AI | **Sarvam**: speech-to-text (saaras:v4), voices (bulbul), language model (sarvam-105b), Vision. **Local**: faster-whisper small (second opinion, offline), multilingual-e5-small (commands by meaning) |
| Tests | 143: API 108, contracts 10, web 25 |
| Safety nets | Browser and server fingerprints are checked against shared test cases (`packages/contracts/test-vectors.json`); a type check fails if the API and frontend drift apart |

### Repo layout

| Path | What it is |
| --- | --- |
| `apps/api` | FastAPI backend: `routers/` (auth, teacher, candidate, public), `services/` (witness, hashing, ai, sarvam, braille, store), `migrations/`, `tests/` |
| `apps/web` | React app: `pages/` (student exam, join, study, teacher console), `exam/` (controller, editor model, command rules), `lib/` (audio, integrity log, speech, API client) |
| `packages/contracts` | Shared TypeScript contracts, browser-side hashing, Braille, test vectors |
| `TASKS.md` | The build checklist; tick tasks as they're verified |

## What's left (from TASKS.md, in order)

| Phase | Work | Why it matters |
| --- | --- | --- |
| 3 (rest) | Second-voice detection (needs a Hugging Face token); test anti-spoofing with TTS played into a mic; noise removal failed its A/B and is off | Catches whispered help; confirms the recording check in a real room |
| 5 (rest) | IndicConformer for Hindi and Marathi offline (needs a Hugging Face token) | Offline recognition is only good in English today |
| **6** | Signed receipts plus a QR code on the answer sheet | A printed sheet can be verified by phone |
| 7 | Invigilator tools: pause one student, announcements, roster import from a spreadsheet, results export, auto-submit, AI marking assistant | Makes it usable by a real school |
| 8 | Privacy and security: auto-delete audio, per-session encryption keys, password reset, security headers | Required before storing voiceprints |
| 9 | Guided practice exercises, voice-built diagrams, desktop kiosk app, NVDA test, **live-microphone test** | Remaining plan items |
| 10 | Browser tests, 100-student load test, Docker, docs | Delivery |

### Known gaps right now
- Never tested with a **live microphone** or with **NVDA** (tested with typed input, real Sarvam calls, and recorded speech fed through the API and the browser VAD).
- The student's own copy on the laptop isn't encrypted yet (the server copy is).
- No password reset.
- Exams aren't auto-submitted on the server when time runs out; the student's browser does it.

### Decisions the team needs to make
1. A **Hugging Face token** for the gated pyannote model (second-voice detection, Phase 3).
2. An **email service** for password reset.
3. The **final product name** and the **core Indian language** (Hindi or Marathi).
4. Real **student interviews**, for the pitch quotes and the accuracy figures in the demo script.

## Project conventions (for reference)

These describe how the project has been run so far. They are not instructions to start work.

- Phases in `TASKS.md` are done in order, because later ones depend on earlier ones, and only when someone asks for that phase.
- A box is ticked only when its **Done when** line is verified (a passing test, or a check in the browser).
- Changing the fingerprinting code means regenerating the shared test cases (`npm run vectors -w @lekhak/contracts`); **both** the TypeScript and Python tests must pass.
- Changing API schemas means running `npm run gen:api` and `npm run typecheck`.
- `npm test` passes before anything is pushed.
