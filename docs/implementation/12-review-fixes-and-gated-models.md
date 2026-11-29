# Review fixes, second-voice detection (3.6) and IndicConformer (5.2)

- **Done:** 29 Nov 2026, after Phase 10 was merged to `main`
- **Why:** a teammate's review of Phases 1–3 found integrity and security holes, and a Hugging Face token unblocked the two tasks skipped for lack of one.

## 1. Review fixes

Checked against the code first; Phase 8 had already fixed the forged `X-Forwarded-For` bypass and the limiter wipe. The rest:

| Finding | Fix | Where |
| --- | --- | --- |
| A second device (or a classmate) could join the same session and keep writing | Each join deletes the session's other candidate sign-ins, so the old device gets 401; `exam_sessions.joins` counts openings and the live view shows "opened N×" | `routers/candidate.py` join, migration `0009`, `ExamLive.tsx` |
| The voiceprint could be re-recorded, or deleted by declining, mid-exam | Consent and enrolment return 409 once the session has a dictation transcript | `_voice_setup_open` in `routers/candidate.py` |
| After a 409 the page kept resending the refused entry and said nothing a blind student could hear | `IntegrityLog` reports a permanent refusal once; the exam page works out why (signed out, another device, submitted) and says it aloud, stopping the microphone | `lib/integrity.ts`, `ExamController.onLogRefused` |
| A sentence's meaning could be flipped by re-sending a dictation transcript in a `replace`, and a reused transcript doubled the word pool | The witness refuses a `voice` `replace` (dictation only adds sentences); attestation counts each transcript once | `services/witness.py`, `services/attest.py` |
| The AI guard allowed near-spellings ("Babur" for "Baber"), which attestation then flagged | New words must be exactly words the student said; sound-alike matching stays for the words being *found* | `comes_from_speech` in `services/ai.py` |
| Whole uploads read into memory; no per-session speech limits | Streaming caps with 413 (clips 2 MB, enrolment 4 MB, imports 20 MB); STT 120/min per session; signed-in TTS 120/min per sign-in; unused `/api/candidate/audio` removed | `read_upload` in `deps.py` |
| Deleting an exam left encrypted audio files on disk | Refused while open with candidates; otherwise deletes the audio folders and logs "exam" in the deletion log | `student_data.delete_exam`, `Privacy.tsx` |

Not done: a teacher "admit" step for rejoins, and CI.

## 2. Second-voice detection (3.6)

`ml/diarize.py`: pyannote/speaker-diarization-3.1 (pyannote.audio 3.4, about 17 MB), run on each clip in the model threads beside Sarvam. Stored as `transcripts.second_voice_seconds`; a sentence shows **second voice** when any of its clips has at least `SECOND_VOICE_SECONDS` (0.5 s) from a second speaker. A flag only.

Measured on Mini LibriSpeech (26 real speakers):

| Second voice threshold | Single-speaker clips flagged (n = 127) | Whisper underneath caught (n = 26) | Quieter second speaker taking a turn caught |
| --- | --- | --- | --- |
| 0.3 s | 0% | 88% | 62% |
| **0.5 s** | **0%** | **81%** | **62%** |
| 1.0 s | 0% | 65% | 54% |

pyannote 3.4 needed three contained adaptations, all in `_adapt_libraries()`:
- **Removed torchaudio names.** torchaudio 2.9+ dropped `AudioMetaData` and `list_audio_backends`. They're stubbed; audio is always passed in memory, so pyannote's file loaders never run.
- **Renamed download argument.** huggingface_hub 1.x renamed `use_auth_token` to `token`, so pyannote's downloads get a wrapper that translates it.
- **Safe checkpoint loading.** PyTorch 2.6+ loads checkpoints with `weights_only=True`. That stays on, and the four plain classes these checkpoints contain are allowed by name.

## 3. IndicConformer (5.2)

`ml/indic.py`: AI4Bharat IndicConformer 600M multilingual (MIT, gated, 2.3 GB of ONNX, about 2.7 GB of RAM). The repository's `trust_remote_code` loader was read and is **not** run. The same steps are done here:
1. the TorchScript preprocessor;
2. the ONNX encoder;
3. the ONNX CTC decoder, with greedy decoding and word probabilities.

The RNNT files aren't downloaded.

`services/asr.local_engine` picks the offline engine by language. IndicConformer handles its 22 Indian languages, with `od-IN` mapped to `or`. Whisper handles English, commands in an unknown language, and Indian languages when IndicConformer isn't loaded. Second opinions (5.3) default to `en,hi,mr`, but Hindi and Marathi only run while IndicConformer is loaded.

On Sarvam TTS clips:

| Language | IndicConformer | Whisper small |
| --- | --- | --- |
| Hindi (4 sentences, 4 voices) | 0% word errors | 61% |
| Marathi (4 sentences) | 7% | 106% |

It runs faster than real time on the M4 CPU.

## Verification

- **Tests:** 159 API (`test_review_fixes.py` 7, `test_gated_models.py` 6, one obsolete test removed), web 37 (`integrity.test.ts` 2), contracts 13, kiosk 3, browser e2e 2; type check and ruff clean.
- **Migration** 0009 ran on the real local database; 0003→0008 had been checked on a copy first.
- **Live, every real model plus Sarvam, English exam:**

  | Clip | Voiceprint | Recording | Second voice |
  | --- | --- | --- | --- |
  | Enrolled student | match | ok | none |
  | Student with a whisper underneath | match | ok | **suspected** (1.5 s) |
  | Another person | **check** | ok | none |
  | Sarvam TTS | **check** | **suspected** (0.999) | none |

  In the same run: re-enrolment after answering got 409; the live view showed 3 warnings before submission; a second join signed the first device out (401) and showed "opened 2 times"; verification stayed green.
- **Live, offline Hindi:** a server with no Sarvam key transcribed two Hindi sentences with IndicConformer (0% word errors), the witness accepted them as attested, and the teacher's review verified.

## Open points

- Real-microphone test (9.5) and TTS played into a mic (3.7) still need a person.
- IndicConformer measured on TTS speech only; real classroom Hindi will be worse.
- With every model loaded the server needs about 4.5 GB of RAM.
