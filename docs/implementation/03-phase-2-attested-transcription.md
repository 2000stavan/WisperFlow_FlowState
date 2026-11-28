# Phase 2: Server-attested transcription

- **Completed:** 28 Nov 2026
- **Commit:** not committed yet at the time of writing
- **Goal:** close the integrity hole where the browser decided which text went with which audio, so a modified browser could log words that were never spoken.

## The idea

The server already transcribes every clip, so it now **keeps its own record** of what it heard. Every spoken change in the log points at that record (`transcriptId`), and verification checks that each sentence's words are in what the server heard.

```
browser ──audio──▶ /api/candidate/stt ──▶ Sarvam STT
                         │ stores: clip (encrypted), transcript (encrypted), audio fingerprint
                         ▼
browser ◀── text + transcriptId
browser ──log entry {textHash, audioHash, transcriptId}──▶ witness (checks the id belongs to this session and this audio)
review  ──▶ verify: hash matches? AND words come from the server's transcripts?
```

## What was built (TASKS 2.1–2.5)

| Task | What |
| --- | --- |
| 2.1 | New table `transcripts` (migration `0002`): id, session, kind (`dictation` / `command` / `formula`), audio fingerprint, encrypted text, source transcript (for formulas). `/api/candidate/stt` stores the clip and the transcript and returns `AttestedSttResult` (the STT result plus `transcriptId`). |
| 2.2 | `transcriptId` on `LogEntry` in TypeScript and Python. Included in the fingerprint only when present, so older chains still verify (the first six test-vector hashes are unchanged; two new vectors carry an id). The witness refuses spoken edits without a valid id. |
| 2.3 | `services/attest.py` decides each sentence's origin and whether its words were heard. `SentenceVerdict` gains `origin` and the status `unattested`. `/ai/formula` takes `transcriptId`, refuses maths words that weren't said, and records the LaTeX it produced. |
| 2.4 | Review page: "voice edit" / "typed" tags on sentences, origin in each sentence's tooltip, a count line (e.g. "2 spoken · 1 edited by voice command · 1 typed"), a separate banner for "words the server never heard", and "heard" in the log table. |
| 2.5 | `apps/api/tests/test_attestation.py`, 12 tests (below). |

### Web app changes
- `exam/controller.ts` passes the `transcriptId` from STT through dictation, commands, undo and formulas into each log entry, and no longer uploads audio separately.
- `lib/api-compat.ts` checks `AttestedSttResult` against the contract.

## Rules the server applies

**When an entry arrives (witness):**
- A `voice` insert/replace, or a `command` insert/replace with audio, must carry a `transcriptId`.
- The transcript must belong to this session, have the same audio fingerprint as the entry, and be the right kind (`voice` ↔ dictation, `command` ↔ command).

**At verification, per sentence** (its history = every insert/replace of that sentence id on the server):

| Case | Check |
| --- | --- |
| Dictated in one go | Its words are a contiguous run of the transcript's words (also tried with spoken punctuation like "comma" removed, for strict mode) |
| Changed by voice commands (replace, spell, undo) | Every word is in the transcripts of its own history, no more times than heard; spelled letters ("A K B A R") count as the word |
| Formula | Exactly the LaTeX the server produced from a command in its history |
| Any typed edit in its history | Origin "typed"; attested only if the exam allows the keyboard |
| Claims audio but has no valid transcript | `unattested` |

Words are compared case-insensitively and without punctuation (Unicode letters, digits and combining marks, so Hindi works).

## Tests

`tests/test_attestation.py`:
- Real audio with invented text → `unattested` (the 2.5 case).
- Real words reordered into a different meaning ("did not win" → "did win … not") → `unattested`.
- Honest dictation split into two sentences → verifies.
- Hindi and strict-mode spoken punctuation → verify.
- "replace Agba with Aurangzeb" → verifies as a voice edit.
- A replace that writes words that weren't said → `unattested`.
- Spelled word → verifies.
- Formula: unspoken maths words refused; produced LaTeX verifies, a different LaTeX → `unattested`.
- Typed text → "typed"; `unattested` when the keyboard isn't allowed.
- Witness refuses: no transcript id, other audio, invented id, dictation used as command.
- One student can't use another student's transcript.
- Unit tests for the word helpers.

Existing tests were updated to speak through `/stt` (the fake recogniser now returns configurable text).

## Verification

- 80 tests pass (API 64, contracts 9, web 7); type check and ruff clean.
- Migration `0002` ran on the existing local database at start-up.
- **Live run with real Sarvam** (`/api/speech` voice → WAV → `/api/candidate/stt`):

  | Sentence | Result |
  | --- | --- |
  | Dictated "The rulers after Aurangzeb were weak.", then "replace weak with feeble" | ok, voice edit |
  | "The empire was too large to control." | ok, spoken |
  | Audio said "Trade routes moved to the sea", log claimed "Trade routes were never a problem." | **unattested** |
  | Typed sentence | ok, typed |
  | Spoken entry sent without a transcript id | refused by the witness |

- **Browser:** the review page shows the tags, count line and "never heard" banner. A student exam with typed input, a typed replace, the tamper demo and submit was still caught as "modified".

## Limits and open points

- Proves the words were heard by the server, **not who said them**. Replayed or synthetic audio is Phase 3 (voiceprint, anti-spoofing).
- After several voice edits to one sentence, words are checked as a set, so reordering heard words isn't caught.
- Sessions written before Phase 2 have spoken entries without transcripts, so they now show as `unattested`.
- Seen, not changed: the review page re-verifies without the device's chain, which drops "the device's log differs from entry N".
- The live microphone path in a real browser is still untested; the live check used generated speech through the API.
