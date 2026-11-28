# Phase 5: Two speech engines and offline mode

- **Completed:** 28 Nov 2026 (5.2 skipped, see below)
- **Branch:** `phase-5-local-asr` (stacked on `phase-4-voice-cursor`)
- **Goal:** a second, local speech engine that marks words it heard differently from Sarvam without the student asking, and keeps dictation working when Sarvam can't be reached. Commands understood in any Indian language, numbers and negatives read back so mishearings stand out, and the student's own words used as hints for commands.

## Task status

| Task | State | Summary |
| --- | --- | --- |
| 5.1 Local Whisper | ✅ | faster-whisper (int8, CPU) with word probabilities. Default size `small`, because `large-v3-turbo` was slower than real time on a laptop CPU |
| 5.2 IndicConformer | ⏭ Skipped | MIT licence, but gated on Hugging Face; no `HF_TOKEN` |
| 5.3 Two-engine confidence | ✅ | English dictation: disagreements underlined in place about 1.8 s after the words appear; verified in the browser |
| 5.4 Offline mode | ✅ | Any Sarvam failure falls back to the local engine; "Offline recognition" shown; attestation unchanged |
| 5.5 Commands by meaning | ✅ | multilingual-e5-small before the language model: 12 of 17 unseen commands understood, none wrong |
| 5.6 Emphasis in read-backs | ✅ | "can NOT", "15, one five"; not judged by ear |
| 5.7 Answer words as hints | ✅ | 8 of 8 command clips heard right with hints, 6 of 8 without |
| Phase check (Wi-Fi off) | ✅ | Live in the browser with Sarvam blocked: dictated, "Offline recognition", submitted, verified `ok` |

## How the two engines work together

```
clip ──► Sarvam (≈0.4 s) ───────────────► reply to the browser at once (transcriptId, secondOpinion: true)
   └──► Whisper small on the model threads (≈2 s) ──► stored, encrypted, with the transcript
                                                       └─► GET /stt/{id}/second-opinion ──► words underlined
```

- The local engine only runs where it can help: English dictation (`SECOND_OPINION_LANGUAGES=en`). In Hindi it is too weak (below) and would flag correct words.
- The student never waits for it: the reply carries Sarvam's words, and the browser asks for the second opinion afterwards. The server waits up to 30 s for the local engine, then gives up quietly.
- **What counts as a disagreement:** Sarvam's words that the local engine heard differently or not at all. Not counted: the same number written differently ("1789" / "seventeen eighty nine"), hyphenation ("well-planned"), and spelling variants of long words ("civilisation" / "civilization"). Short words that differ by a letter still count ("rebuilt" / "rebuild", "bring" / "being").
- **Offline:** if Sarvam fails for any reason (unreachable, no key, server error, quota), the local engine's words become the transcript, with `provider = local:faster-whisper:small` and its word probabilities as `conf`. The server records it exactly like a Sarvam transcript, so attestation and verification are unchanged. The browser shows "Offline recognition" and "Heard (offline): …".
- Speech output (TTS) still needs Sarvam; offline, the browser's own voice reads instead (unchanged since Phase 1).

## Commands by meaning (5.5)

Order of understanding a spoken command:

1. The browser's rules (English and Hindi).
2. The server: **multilingual-e5-small** compares the command's meaning with example commands, written once (mostly English, a few Hindi). It handles only commands without content: navigation, reading, undo, submit, voice settings.
3. The language model (Sarvam), with all its guards, for everything else (replace, spell, formulas, numbers). Offline, step 3 answers "I only understand the usual commands. Say help to hear them."

e5's similarity scores bunch up between 0.8 and 1.0, so a threshold alone wasn't enough: "delete sentence two" scored 0.94 against "delete this sentence". Two fixes, measured on commands that are *not* among the examples:
- examples of what to **leave to the language model** (commands with words or numbers, and dictation), which win when they are nearest;
- accept a match only at similarity ≥ 0.90 **and** a lead of ≥ 0.015 over any other action.

| Unseen commands (Marathi, Kannada, Telugu, Punjabi, English) | Without the lead rule | With it |
| --- | --- | --- |
| Understood correctly | 13 of 17 | 12 of 17 |
| Wrong action | **4** (one of them "submit") | **0** |
| Left to the language model | 0 | 5 |

Live: "पुढचा प्रश्न", "माझं उत्तर वाचा", "किती वेळ उरला आहे" each resolved in about 20 ms without a language-model call. A longer English phrasing went to the language model (870 ms).

## What was built

### Server (`apps/api/src/lekhak_api/`)

| File | What |
| --- | --- |
| `ml/whisper.py` | `LocalWhisper`: faster-whisper, int8 on CPU, word timestamps and probabilities, subject words as hot-words; downloads its weights on first start |
| `ml/commands.py` | `E5Commands`: example bank, "leave to the language model" examples, `understand()` with the two thresholds |
| `ml/__init__.py` | Registers `whisper` and `commands`; both in the default `ML_MODELS` |
| `services/asr.py` | `disagreements`, `answer_hints`, `local_transcribe`, `as_stt_result`, `word_error_rate` (for measurements) |
| `routers/candidate.py` | `/stt`: hints for command clips, second opinion in parallel, offline fallback; new `GET /stt/{id}/second-opinion` |
| `services/ai.py` | `interpret_command`: meaning match first, then the language model; offline answer when the language model can't be reached |
| `migrations/versions/0005_local_recognition.py` | Transcript: `provider`, `second_text_enc` (the local engine's words, encrypted) |
| `config.py` | `WHISPER_MODEL`, `WHISPER_THREADS`, `SECOND_OPINION_LANGUAGES`, `SECOND_OPINION_WAIT_SECONDS` |

**Contract changes:** `AttestedSttResult.secondOpinion`, `SecondOpinion { ready, words }`, `isLocalProvider()`.

### Web (`apps/web/src/`)

| File | What |
| --- | --- |
| `exam/controller.ts` | Fetches the second opinion after each dictation and marks the words; keeps doubts until their sentence changes; "check words" includes them (and still works offline); offline state |
| `components/ui.tsx` | `AnswerView` underlines individual words (`marks`), each with its reason on hover |
| `pages/Exam.tsx` | Word-level underlines; "Offline recognition" pill |
| `exam/emphasis.ts` | `emphasise()`: negatives as a stressed separate word, numbers repeated digit by digit |
| `exam/model.ts` | Every read-back goes through `emphasise()` |
| `exam/parser.ts` | Accepts "replaced X with Y" (speech recognition's past tense, seen live) |

## Measurements

### Speed on this laptop (12-core CPU, 4 threads for Whisper)

| Engine | Per 4-second clip | Real-time factor |
| --- | --- | --- |
| Sarvam saaras:v4 | 0.3 s | (network) |
| Whisper small | 2.2 s (1.8 s for a 6.9 s LibriSpeech clip) | 0.3–0.5 |
| Whisper large-v3-turbo | 8.5 s | 2.0 (slower than speech) |

### Word errors and disagreement

Real speakers: Mini LibriSpeech dev-clean-2 (openslr.org), 2 clips from each of 26 speakers, 52 clips, 947 words. "Real mistake" means Sarvam's word differs from the reference transcript (judged with the same rules as the engines' comparison, so number formats don't count).

| | Whisper small (default) | Whisper large-v3-turbo |
| --- | --- | --- |
| Sarvam word errors | 1.8% | 1.8% |
| Local engine word errors | 2.9% | 1.8% |
| Words flagged | 17 (1.8% of words) | 9 (0.9%) |
| Flags that were real Sarvam mistakes | 5 of 17 | 5 of 9 |
| Sarvam's real mistakes caught | 5 of 13 | 5 of 13 |
| Time per 6.9 s clip | 1.8 s | 7.0 s |

**What this means:** on clean read English, Sarvam is already very good, and the second opinion is a useful but noisy hint: about 1 word in 55 is underlined, and roughly 1 in 3 underlines is a real mistake. Most false underlines are rare names that Whisper small misheard (Shimerda, Verloc, Don Quixote); names are also where a student most needs to check. Turbo halves the false underlines but is too slow on this CPU. Classroom audio (noise, Indian-accented English) was not measured; that is where the second opinion should matter more.

Sarvam TTS clips (10 English, 8 Hindi sentences written for exams, four voices):

| Clips | Sarvam | Whisper small | Whisper large-v3-turbo |
| --- | --- | --- | --- |
| English | 5.8% | 3.8% | 3.8% |
| Hindi | 2.9% | 54.4% | 25.0% |

Sarvam's English figure is inflated by number formats: the reference says "1789", Sarvam wrote "seventeen eighty nine".

### Hints for command clips (5.7)

Eight command clips naming words from an answer (Holkars, rupiya, Peshwas, Todar Mal…), real Sarvam: 6 of 8 heard right without hints ("whole cars", "rupaya"), 8 of 8 with them.

## Live runs

- **Second opinion, browser:** real Sarvam TTS fed into the exam page in place of the microphone (browser VAD, `/stt`, log, second opinion, all real). "phloem" and "rupee" were underlined automatically with the reason on hover; the "Words to check" banner listed both. Clips where the engines agreed got no marks.
- **Offline, browser:** the API restarted with Sarvam blocked by a dead proxy. The next clip was recognised locally ("Offline recognition" shown), witnessed, and the exam submitted with `/submit`, `/yes`. Teacher review: `ok: true`, all 7 sentences `spoken`.
- **Offline, scripted:** local transcript in 2.7 s with word probabilities 0.95–1.0; a Marathi command still worked; a replace went to the "usual commands" answer.

## Tests

`apps/api/tests/test_two_engines.py`, 10 tests (fake Whisper and fake matcher):
- Disagreements are marked, arrive after the reply, are stored encrypted, and need the candidate's own session.
- No second opinion where the local engine is weak, or for commands.
- Offline: no local engine gives 502; with one, the transcript is local, attests, and verifies.
- Command clips get the answer's words as hints, from the server's records.
- `disagreements` and `answer_hints` units; commands by meaning come before the language model; offline and quota errors.

`apps/web/test/emphasis.test.ts`, 3 tests. `editor.test.ts`: "Replaced X with Y".

Total: 143 tests (API 108, contracts 10, web 25).

## Problems found and fixed

| Problem | Fix |
| --- | --- |
| "Mrs" / "missus" flagged on real speakers | Common written forms count as the same word |
| Whisper large-v3-turbo slower than real time on the CPU | Default `small`; size is a setting |
| e5 scores bunch up; "delete sentence two" matched "delete this sentence" | "Leave to the language model" examples plus a lead rule |
| Number formats and hyphens flagged as disagreements | Not counted |
| "rebuilt" / "rebuild" not flagged (seen live) | The spelling-variant rule applies only to words of 8+ letters |
| faster-whisper's own file decoder breaks with PyAV 19 | The app passes decoded 16 kHz arrays; the decoder is never used |
| Every edit and every "go to" cleared the unsure marks | Only a changed sentence loses its marks |
| Sarvam wrote "Replaced X with Y" with hints | The rule accepts "replaced" / "changed" |

## Open points

- **Hindi and Marathi offline** need IndicConformer (5.2): set `HF_TOKEN` and accept the model's terms on Hugging Face.
- No **live microphone** yet: all audio was TTS or recorded speech.
- The emphasis wording was not listened to.
- Whisper uses 4 CPU threads per clip; with many students on one server, the second opinion will lag. One server per room, or a GPU, would be needed for large rooms (Phase 10 load test).
