# Phase 3: ML models (voice checks)

- **Completed:** 28 Nov 2026 (partly; see the task table)
- **Commit:** not committed yet at the time of writing
- **Goal:** prove *who* spoke, catch recordings and machine voices, and stop noise from reaching speech-to-text. Phase 2 proved only that the words were heard.

## Task status

| Task | State | Summary |
| --- | --- | --- |
| 3.1 Model manager | ✅ | Background loading, per-model status in `/api/health`, thread-pool inference |
| 3.2 Silero VAD in the browser | ✅ | Replaces the volume filter; ignores fan, chair and typing noise |
| 3.3 Noise removal | ❌ Done-when failed | Built behind `NOISE_REMOVAL` (off); made Sarvam's results worse in A/B |
| 3.4 Consent screen | ✅ | Shown and read aloud; keyboard only; declining deletes the voiceprint |
| 3.5 Voiceprint | ✅ | ECAPA; 30 s free-talk enrolment; every clip scored; review shows match / check voice |
| 3.6 Second-voice detection | ⏭ Skipped | Needs a Hugging Face token for pyannote |
| 3.7 Anti-spoofing | ⚠️ Built, not fully verified | AASIST; verified on TTS audio files, not on TTS played into a mic |
| 3.8 Invigilator warnings | ✅ | Live "N voice" pill per candidate and a total |

## What was built

### Server (`apps/api/src/lekhak_api/`)

| File | What |
| --- | --- |
| `ml/manager.py` | `ModelManager`: registers models, loads them in the background at start-up, reports status, runs inference in a 2-thread pool. `provide()` injects fakes in tests. |
| `ml/__init__.py` | `default_manager()` registers `vad`, `voiceprint`, `spoof`, `denoise` |
| `ml/audio.py` | WAV bytes ↔ 16 kHz mono float32 |
| `ml/vad.py` | Silero VAD (pip `silero-vad`): seconds of speech in a clip |
| `ml/voiceprint.py` | SpeechBrain ECAPA-TDNN (`speechbrain/spkrec-ecapa-voxceleb`): 192-number voiceprint, cosine similarity |
| `ml/spoof.py` + `ml/aasist_net.py` | AASIST (vendored from clovaai/aasist, MIT licence kept); weights downloaded from GitHub and checked by SHA-256; scores up to three 4-second windows |
| `ml/denoise.py` | DeepFilterNet 3, with a shim for a torchaudio module newer versions removed |
| `services/voice.py` | Consent, enrolment, per-clip analysis, sentence-level voice results, warning counts, `Policy` (thresholds) |
| `migrations/versions/0003_voice_checks.py` | Student: consent (answer, time, wording version), encrypted voiceprint, enrolment seconds and spoof score. Transcript: clip seconds, voice similarity, spoof score. |

**Endpoints:** `POST /api/candidate/voice/consent`, `POST /api/candidate/voice/enrol`. `/api/candidate/stt` now scores each clip on the model threads *while* Sarvam transcribes, so it adds no waiting.

**Contract changes:** `CandidateSession.voice` (`VoiceSetup`), `SentenceVerdict.voice` (`SentenceVoice`: speaker match / check / unchecked, recording ok / suspected / unchecked, with scores), `CandidateStatus.voiceWarnings`, `SessionReview.voiceProfile`, `Health.models`.

Voice results **never change verification**. They are flags for the teacher to listen to.

### Web (`apps/web/src/`)

| File | What |
| --- | --- |
| `pages/VoiceSetup.tsx` | Consent screen (shown and spoken), then the 30-second recording with countdown, level meter, retry and skip |
| `lib/audio/silero.ts` | `SileroSegmenter`: Silero v5 ONNX via `onnxruntime-web` (bundled, no CDN), same `push / flush / reset` interface as the old segmenter |
| `lib/audio/capture.ts` | Uses Silero when it loads, else the volume filter; `recordClip()` for enrolment |
| `pages/teacher/Review.tsx` | "check voice" / "possible recording" tags with scores in the tooltip, a voice-warnings banner, a voiceprint status line |
| `pages/teacher/ExamLive.tsx` | "N voice" pill per candidate and a total |

## How the thresholds were chosen

Real speech: 26 speakers from Mini LibriSpeech dev-clean-2 (openslr.org). Synthetic speech: 20 Sarvam bulbul:v3 voices and 4 macOS voices.

**Voiceprint (cosine similarity to a 30 s enrolment):**

| Clip length | Own voice, 1st percentile | Others, 99th percentile | At 0.30: own clips flagged / others passing |
| --- | --- | --- | --- |
| 1.5 s | 0.42 | 0.34 | 0.8% / 1.7% |
| 3 s | 0.59 | 0.36 | 0% / 2.7% |
| 5 s | 0.62 | 0.39 | 0% / 4.1% |
| full clips (~10 s) | 0.49 | 0.38 | 0% / 4.5% |

Chosen: **0.30**, leaning towards fewer false flags on genuine students, since real classroom audio scores lower than studio recordings. TTS voices scored 0.13–0.28 against the closest real enrolment.

**AASIST anti-spoofing (probability of spoofed audio):**

| Threshold | Real human clips flagged | Synthetic voices caught |
| --- | --- | --- |
| 0.80 | 2.3% | 62% |
| **0.90** | **1.5%** | **58%** |
| 0.95 | 0.8% | 42% |

Chosen: **0.90**. All 4 macOS voices and 10 of 20 Sarvam voices were caught. AASIST was trained on 2019-era TTS, so it misses many modern voices; the voiceprint flagged every TTS clip, so the two together are stronger than either alone.

Both thresholds are settings (`VOICE_MATCH_THRESHOLD`, `SPOOF_THRESHOLD`).

## Noise removal A/B (3.3)

Five real recordings, Sarvam STT, word error rate. Noise was added at the stated signal-to-noise ratio.

| Noise | Noisy | After DeepFilterNet |
| --- | --- | --- |
| Fan + hum, 0 dB | 3.7% | 3.7% |
| Babble (3 talkers), 5 dB | 5.3% | 7.9% |
| Fan + hum, −10 dB | 5.1% | 5.8% |
| Babble, 0 dB | 21.6% | 49.7% |

One clip improved (42% → 21%); most got worse. Sarvam already handles noise well, so noise removal stays **off**, and 3.3 stays unticked.

## Browser VAD test (3.2)

Generated sounds pushed through both filters in the browser:

| Sound | Volume filter | Silero |
| --- | --- | --- |
| Speech (4.8 s) | 1 segment | 1 segment (transcribed identically to the whole clip) |
| Speech over a fan | 1 segment (7.5 s, includes fan) | 1 segment (4.5 s) |
| Fan switching on | **10.4 s segment** | nothing |
| Two chair scrapes | **2 segments** | nothing |
| Fast typing | nothing | nothing |

## Live run

Real Sarvam STT, real models, real recordings:
- Consent accepted. An 8-second enrolment was refused ("I heard about 7 seconds of speech; I need at least 15"); a 30-second one gave a voiceprint from 26.6 s of speech.
- Enrolled student, two new clips: match (0.65, 0.40), recording ok.
- Another person: check voice (0.01).
- Sarvam TTS: check voice (0.01), possible recording (0.999). macOS TTS: check voice (0.15), possible recording (1.0).
- The invigilator view showed 3 voice warnings before submission. The review showed the tags; verification stayed green.
- Browser: the consent screen, enrolment step and skip all work by keyboard alone.

## Tests

`apps/api/tests/test_voice.py`, 6 tests with fake models (a "speaker" is a tone, a very high tone counts as machine-made):
- Voice set-up is offered only when the voiceprint model is ready.
- Consent, then enrolment: refused without consent; too little speech gives 422; enough speech enrols.
- Declining turns checks off and deletes the voiceprint.
- Each sentence is checked: match, check voice, possible recording, too short, typed (no check). Warnings are counted live and never fail verification.
- The model manager reports ready / failed / unavailable / disabled.

Total: 85 tests (API 69, contracts 9, web 7).

## Open points

- Not yet tried with a **live microphone**: VAD, enrolment and voice scores in a real room.
- 3.7's Done-when (TTS **played into a mic**) is not yet verified.
- 3.6 needs a Hugging Face token.
- The exam clock keeps running during consent and enrolment (about a minute). Consider starting the clock after set-up.
- The voiceprint has no automatic expiry yet (Phase 8 retention).
- First start downloads about 90 MB of weights into `data/models` (ECAPA from Hugging Face, AASIST from GitHub).
