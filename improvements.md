# Lekhak: improvements and gaps

An audit of what we set out to build against what is built, as of 29 Nov 2026 (`main` at `1b97311`). Nothing in the code was changed for this file; it only lists what could be done next.

> **Status, 30 Nov 2026 (`main` at `8b5b9bb`).** Groups A, B and C below are built, apart from parts of B4 (a live preview, not true streaming), B6 (no board presets: their circulars weren't read) and C9 (learning from corrections; models trained on one student's speech stay research). Section 2 has a status column; section 1's ⚠️ rows say what closed them. Records: `docs/implementation/12`–`17`. **Still open:** the D items (people and decisions): the live-microphone tests, interviews, the deck and backup video, the facts check, putting the live link online, and rotating the keys after the hackathon. Section 1 below is the audit as written on 29 Nov, with status notes added.

**Sources checked:**
- the *Voice Scribe: Product Definition* doc (all of it: 26 features, 5 principles, 16 limitations, architecture, demo, validation plan, open questions);
- `TASKS.md` (Phases 0–10, the review fixes and the "Later" list);
- `HANDOVER.md` known gaps, `docs/demo-script.md` and the teammate review;
- the code itself, for every item marked below.

**Bottom line:** every feature in the product definition exists in some form, and the integrity core goes further than planned (server attestation, voiceprints, second-voice detection, signed answer sheets). The gaps are mostly in two places:
- **Eyes-free polish:** things a blind student can't see, such as silent unsure-word flags, unspoken errors, missing delete confirmations and English-only feedback.
- **Real exam halls:** the microphone on a classroom network, patchy internet, the study page during exams, and the consent wording.

---

## 1. Requirements check

### The 26 features in the product definition

| # | Feature | Status | Gap, if any |
| --- | --- | --- | --- |
| 1 | Question paper reader | ✅ | "Repeat" re-reads the question only; there is no "repeat what you just said" (see A6) |
| 2 | Word-for-word dictation | ✅ | Silero VAD in the browser, verbatim recognition, no AI rewriting |
| 3 | Two-mode control (held key, own sounds, USB button or pedal) | ✅ | |
| 4 | Voice editing and navigation | ✅ | Goes beyond the plan: cursor, insert in the middle, move sentences |
| 5 | Accuracy safeguards | ✅ (30 Nov: A1) | Words the two engines heard differently are underlined, but **silently**: the plan says "flagged with a tone" (A1) |
| 6 | Integrity log | ✅ | Plus server-attested transcripts and witnessed sentence order |
| 7 | Teacher verification page | ✅ | |
| 8 | Autosave and recovery | ✅ (30 Nov: A5) | Recovery says "Your work is restored: N sentences" but not **where the student was** (A5) |
| 9 | Answer-sheet export | ✅ | Signed seal and QR code; public `/verify` page |
| 10 | English plus Hindi or Marathi | ✅ (30 Nov: A3) | Dictation is fine (Sarvam, offline IndicConformer). Hindi commands have rules; **Marathi commands have no rules** (meaning matcher and LLM only). **Spoken feedback is English only** apart from the question text (A3) |
| 11 | Practice mode | ✅ | Guided exercises |
| 12 | Strict mode | ✅ | |
| 13 | Teacher setup console | ✅ | |
| 14 | Screen reader and low-vision support | ✅ | NVDA run with logged speech; a person should still listen once |
| 15 | Privacy controls | ✅ (30 Nov: A2, C7) | Encryption, retention and teacher-only playback are done. **The consent screen covers only the voiceprint** (A2) |
| 16 | Scanned paper import | ✅ | Sarvam Vision instead of Tesseract |
| 17 | More Indian languages | ⚠️ (30 Nov: feedback and commands in English, Hindi and Marathi only) | 11 languages for dictation (22 offline). Command phrases and feedback are not localised (A3) |
| 18 | Exam-rule profiles | ⚠️ (30 Nov: built-in presets for the 2018 and 2025 DEPwD guidelines; no board presets yet, B6) | Teachers can save presets, but **no built-in board presets** (CBSE, Maharashtra SSC/HSC, universities) (B6) |
| 19 | Locked exam mode | ⚠️ (30 Nov: study mode closed in exams, A4; other apps still an OS job) | Electron kiosk blocks other sites, keys and permissions. **The study page is reachable inside it** (A4), and other apps on the laptop aren't firewalled (an OS-level job) |
| 20 | Invigilator dashboard | ✅ (30 Nov: B3) | Live progress, time, exits, voice warnings and reopenings. **No per-student "not syncing" or "offline" alert** (B3) |
| 21 | Study mode | ✅ (30 Nov: A4) | Built. **"Teachers lock it off during exams" is not built** (A4) |
| 22 | Spoken maths to formula | ✅ (30 Nov: read-back from the LaTeX, C5) | The read-back comes from the same LLM call as the LaTeX (C5) |
| 23 | Offline speech recognition | ✅ | Runs on the server, not in the student's browser. Hindi and Marathi now offline via IndicConformer |
| 24 | Voice-built diagrams | ✅ (preview) | |
| 25 | Braille-ready export | ✅ (preview) | |
| 26 | Personal voice profile | ✅ (30 Nov: C6, C9) | Teacher-entered names and words boost recognition, and the voiceprint exists. The plan's "student reads a few phrases once" is not built (C6) |

### The 16 known limitations

| # | Limitation | Status |
| --- | --- | --- |
| 1 | "Why not Google or Wispr Flow?" | ✅ In the deck and demo |
| 2 | Speech-to-text invents or polishes words | ✅ VAD, verbatim mode, attestation |
| 3 | Diagrams, maps, heavy maths | ⚠️ As planned: formulas and simple diagrams; maps and free drawing out |
| 4 | No real users validated | ❌ **Interviews not done** (D2); still open on 30 Nov |
| 5 | Speech impairments | ⚠️ As planned: voice profile, now learning from corrections (C9) |
| 6 | Commands confused with content | ✅ (30 Nov: A7) Held key, own sounds, rules first, undo. **"Confirmation before deletes" is not built** (A7) |
| 7 | Mishearings change meaning | ✅ (30 Nov: A1) Emphasised read-back of numbers and negatives is done; the unsure-word **tone** is missing (A1) |
| 8 | Auto spelling in language papers | ✅ Strict mode, plus the exact-words AI guard |
| 9 | Editing long answers without sight | ✅ Structure, landmarks, cursor, practice |
| 10 | Clash with screen readers | ✅ Speech choice (Lekhak voice / my screen reader) |
| 11 | Exam halls without internet | ✅ (30 Nov: A8, B8) The server can run on the invigilator's laptop (Docker), with offline recognition. But a **phone or another laptop on the hall network can't use the microphone over plain http** (A8), and there's no later sync to the school server (B8) |
| 12 | Board approval | Roadmap, as planned |
| 13 | Crash mid-exam | ✅ (30 Nov: A8 gives the hall https, so the local copy works) Encrypted local copy and server copy. On a plain-http classroom address there's no local copy (A8) |
| 14 | Audio of minors (DPDP Act) | ✅ (30 Nov: A2, C7) Encryption, retention and teacher-only playback are done; consent wording incomplete (A2) |
| 15 | Who pays | Outside the code |
| 16 | Tamper by recomputing fingerprints | ✅ Witness, attestation and sealed submissions |

### Other commitments
- **Architecture "streamed over a WebSocket" for live dictation:** *(30 Nov: partly, B4: a preview every 2 seconds, not true streaming)* not done. Clips are sent when the student pauses (B4).
- **"Survives patchy internet":** *(30 Nov: done, A9)* log entries queue and retry, but **an audio clip that fails to upload is lost**; the student is asked to say it again (A9).
- **Validation targets** (95% accuracy on subject terms, 9 in 10 edits without help, time vs. a scribe): not measured with real students (D2).
- **Demo "real voice" clip and the "How accurate is it?" answer:** need interviews and the live-mic test (D1, D2).
- **Open questions:** final name, core language, and the facts to verify with sources (exam guideline text, disability statistics, other countries' rules, the hackathon rubric) are still open (D4).

---

## 2. Improvements, in priority order

Effort: **S** is under 2 hours, **M** is half a day, **L** is a day or more.

### A. Before the demo: eyes-free and exam-hall gaps

| # | Improvement | Why | Where | Effort | Status (30 Nov) |
| --- | --- | --- | --- | --- | --- |
| A1 | **A sound when the app finds an unsure word**, plus a short spoken note ("1 word to check") if the student wants it | Product definition #5 and limitation #7 promise a tone. Today the underline is invisible to a blind student, so they never learn there's something to check unless they ask | `ExamController.checkSecondOpinion` (add an earcon, and speech depending on verbosity) | S | ✅ Done |
| A2 | **Consent and notice that cover the answer audio**, not just the voiceprint | The consent screen says "Only the voiceprint is kept" and "If you say no now, nothing is kept". But every spoken clip is recorded, encrypted and kept for the teacher (until the exam's retention setting deletes it), and is now also checked for a second voice. Under the DPDP Act and our own privacy principle the student should be told plainly (minors: a parent or teacher acknowledgement) | `pages/VoiceSetup.tsx` (`CONSENT_TEXT`), a notice on the join or start screen, `CONSENT_VERSION` | S | ✅ Done |
| A3 | **Spoken feedback in the question's language** (Hindi and Marathi first), and **Marathi command phrases** in the rule parser | Product definition #10 and #17. A Marathi-medium student hears every confirmation in English, and Marathi commands depend on the meaning matcher or LLM (slower; failing offline without the matcher) | `exam/controller.ts` `say(...)` call sites (message table per language); `exam/parser.ts` (Marathi rules like the Hindi ones) | M | ✅ Done |
| A4 | **Block study mode while a student is in an open exam** | Product definition #21: "Teachers lock it off during exams". `/study` and its AI clean-up are on the same site, so they're reachable in the kiosk and during an exam, and with the keyboard allowed a student could paste AI-tidied text | Refuse `/api/study/*` when the request carries a live candidate cookie or comes from an exam's open seat; kiosk: block `/study` | S | ✅ Done |
| A5 | **Recovery says where the student was** ("Welcome back. Question 2, paragraph 1, sentence 3. 14 minutes left.") | Product definition #8 | `ExamController.init` welcome message (reuse `landmark()` and the time) | S | ✅ Done |
| A6 | **"Repeat that" repeats the last thing the app said**; "repeat the question" stays as is | A natural command for blind users; today "repeat" always re-reads the question | `exam/parser.ts`, plus remembering the last spoken text in `say()` | S | ✅ Done |
| A7 | **Confirm before deleting a paragraph or more** ("Delete paragraph 2, 4 sentences? Say yes or no"); single sentences stay instant | Limitation #6 promises confirmation before deletes. Undo exists, but a misheard "delete paragraph" under exam stress is costly | `execute()` in the controller, reusing the `pending` confirm flow used for submit and formulas | S | ✅ Done |
| A8 | **HTTPS for the classroom network** (a local certificate with Caddy and mkcert, or a guide), so other laptops can use the mic | Browsers allow the microphone (and Web Crypto) only on HTTPS or localhost. A student laptop opening `http://192.168.x.x:8787` from the invigilator's machine **can't dictate at all** and keeps no local copy. That's the offline-hall setup the product definition describes | A `docker-compose.hall.yml` with Caddy and an internal CA, plus a one-page guide in `docs/`; the exam page should say clearly when the mic is unavailable for this reason | M | ✅ Done |
| A9 | **Keep and resend clips when the network drops**, instead of asking the student to say it again | Principle "survives patchy internet" and "Nothing is ever lost". Today a failed `/stt` upload loses the clip, and the error is only shown, not spoken | `ExamController.handleSegment`: queue clips (in order) with retry, and `say()` the problem rather than only `set({message})` | M | ✅ Done |
| A10 | **Speak every error**, not just show it (any `set({ message })` after `earcon('error')`) | Eyes-free principle: several failures play the error tone but put the reason only on screen | `exam/controller.ts` (handleSegment and others) | S | ✅ Done |

### B. Integrity, invigilation and robustness

| # | Improvement | Why | Where | Effort | Status (30 Nov) |
| --- | --- | --- | --- | --- | --- |
| B1 | **The invigilator admits rejoins** (or a per-student PIN on the roster) | One device per exam now signs others out, but anyone who knows a roll number can still take over a session. Left open from the teammate review | Join flow, live view (Admit button), roster | M | ✅ Done |
| B2 | **The exam clock starts when the student presses Start** (after consent, voiceprint and the mic check), capped by the exam window | Voice set-up costs about a minute of exam time today; also from the review (start time = first join) | `services/timing.py`, session start | S | ✅ Done |
| B3 | **"Not syncing" and "offline" warnings per student in the live view** (pending log entries, no activity for N seconds while writing) | Product definition #20 promises connection status; an invigilator can't see a student whose laptop went offline | `CandidateStatus` (+ pending count from the client's pulse), `ExamLive.tsx` | M | ✅ Done |
| B4 | **Streaming recognition** (Sarvam's real-time API over a WebSocket) | The architecture planned streaming for low delay; today text appears only after the student pauses (about 1–2 s more) | `lib/audio/capture.ts`, a WebSocket route; already in TASKS "Later" | L | ⚠️ Partly: live preview, not streaming |
| B5 | **Spoken-word budget per dictation transcript** | A transcript can back several sentences; a modified browser could insert the same heard words twice in different sentences (each is contiguous, so it passes). Count each transcript's words once across all sentences | `services/attest.py` (session-wide check at verification) | S | ✅ Done |
| B6 | **Built-in exam-rule presets for common boards** (for example CBSE, Maharashtra SSC/HSC, a university), each citing its source | Product definition #18 names per-board presets. The rules must be checked against the official guidelines first (D4) | Seed presets in `store.py` or a JSON file; teacher picks one | S (after D4) | ⚠️ Partly: DEPwD 2018 and 2025 presets; board presets wait for their circulars |
| B7 | **Rotate the answer-sheet signing key** with the master key, keeping old public keys so printed QR codes still verify | Known gap in HANDOVER | `services/signing.py`, `/api/public-key` (list of key ids) | M | ✅ Done |
| B8 | **"Exam box": an offline hall server that syncs to the school's server later** | Limitation #11 and TASKS "Later": for halls with no internet at all, so results reach the school once online | A sync job that ships sealed sessions and witness logs | L | ✅ Done |
| B9 | **CI on GitHub** (type check, lint, unit tests, a build; ML libraries optional) | From the review; three people now push to `main` | `.github/workflows/ci.yml` | S | ✅ Done |
| B10 | **Batch live-feed updates** and **Postgres for big halls** | Phase 10 notes: per-entry live updates are heavy at 100 students; SQLite is the limit beyond that | `services/live.py`, deployment docs | M | ✅ Done |
| B11 | **Load-test speech recognition** (Sarvam and the local models) with many students | Phase 10 measured syncing only; recognition under load (and Sarvam rate limits) is unknown | `lekhak_api.loadtest` with real clips | M | ✅ Done |

### C. Features worth adding

| # | Feature | Why | Effort | Status (30 Nov) |
| --- | --- | --- | --- | --- |
| C1 | **"How many words" and per-question word or mark guidance** ("Question 3 asks for about 150 words; you have 90") | Long answers are written blind; word limits are common in Indian papers | S | ✅ Done |
| C2 | **"Read all questions"** and a spoken paper overview at the start ("5 questions, 40 marks, 2 hours") | Sighted students skim the paper first; blind students can't | S | ✅ Done |
| C3 | **Answer-time summary for the teacher** (time and edits per question) | Helps teachers judge whether extra time was enough; supports accommodation decisions | S | ✅ Done |
| C4 | **Mic check before the exam** for students who skip the voiceprint (level meter, plus "say your name"), with a clear message when the mic is blocked or not on HTTPS | The product definition's "Tuning" step runs a microphone check; today only the voiceprint step records anything before the exam | S | ✅ Done |
| C5 | **Formula read-back generated from the LaTeX** (for example speech-rule-engine) instead of by the same LLM call | From the review: the student confirms the read-back, so it must describe exactly what will be written | M | ✅ Done |
| C6 | **Student-read phrases for the voice profile** (read 10 subject words once; failures become hints) | Product definition #26 as designed | M | ✅ Done |
| C7 | **Parent or guardian consent record for minors**, stored with the student | DPDP Act requires verifiable parental consent for children's data; today consent is the student's own click | M | ✅ Done |
| C8 | **Accessible teacher console** (keyboard and screen-reader pass), since some teachers and invigilators are themselves visually impaired | Not in the plan, but consistent with the product's purpose | M | ✅ Done |
| C9 | **Personalised models for impaired speech** | Roadmap item in the product definition and TASKS "Later"; research, not a hackathon task | L | ⚠️ Partly: learns from corrections |

### D. Not code: people and decisions

| # | Task | Why | Status (30 Nov) |
| --- | --- | --- | --- |
| D1 | **Live-microphone test (9.5)** and **TTS played through a speaker into the mic (3.7)** | The only paths never run end to end; protocol in `docs/handoff/live-tests.md`, scoring with `python -m lekhak_api.livetest` | ❌ Not done |
| D2 | **Student and teacher interviews** (3–5 students, 1 teacher) and the **validation measures** (95% subject-term accuracy, 9 in 10 edits, time vs. scribe, the "I know what I submitted" rating) | Limitation #4; they supply the pitch quote, the "real voice" demo moment and the "How accurate is it?" answer | ❌ Not done |
| D3 | **Demo rehearsal, backup video and pitch deck** | Product-definition schedule items H32–H34; the deck in Claude is from 28 Nov and predates Phases 4–10 | ⚠️ Demo script rewritten; deck and video not done |
| D4 | **Decide the final name and core language**; **verify the facts with sources** (exam guidelines for candidates with disabilities, statistics, other countries, the hackathon rubric) | Open questions in the product definition; B6 depends on the guidelines | ⚠️ Guidelines checked (file 16); name, language, other facts open |
| D5 | **A live link**, if the judges need one: a server with 4–5 GB of RAM and HTTPS (the Docker image is ready) | Delivery; not needed for local demos | ⚠️ Kit ready (`deploy/public/send.sh`); not online yet |
| D6 | **Rotate the Sarvam and Hugging Face keys** after the hackathon | Both were pasted into a chat | After the hackathon |

---

## 3. Suggested order (29 Nov; on 30 Nov only the D items are left)

1. **Today, all small (S):** A1, A2, A4, A5, A6, A7, A10, then B2 and B9.
2. **Next:** A3, A8, A9 and B3, which make it usable in a real hall without sight.
3. **People, in parallel:** D1–D4.
4. **After the hackathon:** B1, B4–B8, B10, B11, and C1–C9.
