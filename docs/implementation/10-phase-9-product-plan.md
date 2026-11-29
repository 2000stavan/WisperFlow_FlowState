# Phase 9: Remaining items from the product plan

- **Completed:** 29 Nov 2026 (9.1 and 9.2; 9.3 built but not run; 9.4 and 9.5 need a person)
- **Branch:** `phase-8-privacy` locally (Phase 8 is pushed as `phase-8`)
- **Goal:** the last product-plan items: a guided practice run, diagrams made by voice, a locked-down exam app, and the two checks only a person can do (a screen reader and a real microphone).

## Task status

| Task | State | Summary |
| --- | --- | --- |
| 9.1 Practice mode with guided exercises | ✅ | On a practice paper Lekhak talks the student through 10 exercises (11 with formulas), notices each one done, praises it and moves on; "skip" and "what should I do" |
| 9.2 Voice-built diagrams | ✅ with a change | "add box Sun", "arrow to Leaf labelled light"; stored as Mermaid flowchart text, attested like a voice edit, read aloud, on answer sheets and in Braille. **Drawn by Lekhak's own small SVG view, not the Mermaid library** |
| 9.3 Desktop kiosk (Electron) | ✅ run in Phase 10 (see 11-phase-10-quality.md) | `desktop/kiosk`: full-screen shell that opens only the Lekhak server; rules tested without Electron; Electron itself (about 100 MB) not downloaded yet |
| 9.4 NVDA pass | ✅ in Phase 10, from NVDA's speech log (see 11-phase-10-quality.md) | Checklist in `docs/handoff/live-tests.md`; double speech expected (Lekhak's voice and the status regions) |
| 9.5 Live microphone | ⏳ needs a person | Protocol and a scoring tool: `python -m lekhak_api.livetest export.zip reference.txt` (WER and voice-flag rates) |

## How it works

### Practice (9.1)
- `exam/practice.ts` (pure): the exercises (say a sentence, read my answer, replace, undo, spell, new paragraph, move around, delete, time left, formula when allowed, help), each with a spoken instruction, a keyboard version and an example phrase. `advance(state, exercises, event)` decides whether something completed the exercise in hand; edits must actually change the answer (an "undo" with nothing to undo doesn't count).
- The controller reports every dictation and every handled command (`run()` wraps `execute()` and notes whether the answer changed). On a match it plays the "saved" sound and says "Well done. Exercise 3 of 10. …". "Skip" / "next exercise" / छोड़ो and "what should I do" / फिर से बताओ are checked before the normal commands, only on practice papers. Progress is kept in `sessionStorage`, so a reload continues where the student was.
- The exam page shows the exercise list (done ✓, skipped ↷, current highlighted) and the current instruction, with its keyboard version, for a helper or teacher watching.
- Tests check that **every example phrase is parsed by the real command parser into an action that completes its exercise**, so the spoken instructions can't drift from the commands.

### Diagrams (9.2)
- Commands (English and Hindi): add box X, arrow (from X) to Y (labelled Z), remove box X, new diagram, read the diagram; `बॉक्स जोड़ो X`, `X से Y तक तीर`, `चित्र पढ़ो`. "Arrow to Leaf" starts from the last box and adds Leaf if it isn't there yet.
- A diagram is one sentence of kind `diagram` whose text is one line of Mermaid: `flowchart LR; n1["Sun"]; n2["Leaf"]; n1 -->|"light"| n2`. Labels are cleaned of quotes, brackets and other characters that could break the line. The diagram at the cursor is changed (a `replace` in the log, detail `diagram`); otherwise a new one is inserted at the cursor.
- **Attestation:** the server parses the text (`services/diagram.py`) and only accepts the exact shape the editor writes; every word of every box and arrow label must come from the transcripts of that sentence's own commands (the same check as voice edits). Typed diagrams are "typed". A label nobody said, or text dressed up as a diagram, is `unattested`.
- **Seen and heard:** `DiagramView` draws boxes in columns by how far along the arrows they are, with labelled arrows (SVG, `role="img"` with the spoken description as its label). Read-backs, answer sheets and Braille use the description: "Diagram with 2 boxes: Sun, Leaf. 1 arrow: Sun to Leaf, labelled light."
- **Why not Mermaid itself:** the library is a large bundle and a new dependency for what is a handful of boxes and arrows; the stored text is Mermaid, so it can be pasted into any Mermaid renderer.
- Contracts: `Sentence.kind` gains `diagram`; `EditAction` gains `diagram` (both languages). No hashing change: the log's `detail` already carries the kind, and the test vectors are untouched. Word counts (live view, seal) count only text sentences now (formulas were already excluded).

### Kiosk (9.3)
- `desktop/kiosk/` (outside the npm workspaces, so the normal install never downloads Electron): `main.cjs` opens `LEKHAK_URL/join` in a kiosk window without menu, developer tools or spell checker; `policy.cjs` allows navigation only within the Lekhak origin (no http downgrade, no look-alike hosts), the microphone only (never the camera) and only for that origin, refuses new windows and downloads, swallows keys that close, reload, print or inspect the window, and leaves on Ctrl+Alt+Shift+Q. If the server is down it shows a message and retries.
- Not yet run: it needs `npm install` in `desktop/kiosk` (Electron, about 100 MB).

### Live tests (9.4, 9.5)
- `docs/handoff/live-tests.md`: what to say (English, Hindi, mixed; quiet and noisy rooms; TTS through a speaker for 3.7), how to export and score, and the NVDA checklist with what to listen for.
- `lekhak_api/livetest.py`: reads a student's export (8.6), pairs each dictation clip (in time order) with the reference lines, and prints word error rate per clip and overall plus "check voice" / "possible recording" counts at the server's thresholds.

## What was built

| File | What |
| --- | --- |
| `apps/web/src/exam/practice.ts` | Exercises, progress, skip and repeat |
| `apps/web/src/exam/controller.ts` | Practice hooks (`run`, `practiceStep`, `practiceWords`), log detail `diagram` |
| `apps/web/src/pages/Exam.tsx` | Practice panel |
| `apps/web/src/exam/diagram.ts` | Diagram model: Mermaid line in and out, commands, description, layout |
| `apps/web/src/exam/parser.ts`, `model.ts` | Diagram commands; diagram case in the editor; read-backs |
| `apps/web/src/components/DiagramView.tsx`, `ui.tsx` | SVG diagram in answers and reviews |
| `packages/contracts/src/actions.ts`, `document.ts`; `apps/api/src/lekhak_api/schemas.py` | `diagram` action and sentence kind |
| `apps/api/src/lekhak_api/services/diagram.py`, `attest.py`, `results.py` | Parse and describe; attest labels; describe on sheets and in Braille |
| `apps/api/src/lekhak_api/services/sessions.py`, `seals.py` | Word counts count text sentences only |
| `apps/api/src/lekhak_api/livetest.py` | Live-mic scoring |
| `desktop/kiosk/` | Electron kiosk and its rules |
| `apps/api/src/lekhak_api/middleware.py` | CSP allows the page's Google Fonts (found blocked in this phase's browser run) |
| `docs/handoff/live-tests.md` | 9.4 and 9.5 instructions and record tables |

## Tests

- `apps/web/test/practice.test.ts` (4): every example phrase parses into a completing action; a full run in order with praise; an edit that changed nothing doesn't count; skip and repeat in English and Hindi.
- `apps/web/test/diagram.test.ts` (4): commands parse (English, Hindi) without disturbing editing commands; "add box Sun, arrow to Leaf labelled light" builds one diagram sentence and the second command is a `replace`; mistakes explained, not applied; round trip, cleaning, removal, layout, refusing other Mermaid shapes.
- `apps/api/tests/test_diagrams.py` (6): a spoken diagram verifies as a voice edit and the Braille has no Mermaid source; an unspoken label and text dressed up as a diagram are unattested; a typed diagram is "typed"; server parse and describe match the page; live-test scoring.
- `desktop/kiosk/test/policy.test.cjs` (3): navigation, permissions, keys.

Total: 198 tests (API 147, contracts 13, web 35, kiosk 3).

## Live run (built app, browser pane, keyboard input)

- Practice paper: "Practice: exercise 1 of 10" on joining; typing a sentence → "Well done. Exercise 2 of 10. Hold the space bar and say: read my answer."; `/read my answer` → "Good. Exercise 3 of 10…"; replace counted; `/skip` → "Skipped. Exercise 5 of 10…"; the panel showed ✓ ✓ ✓ ↷ and the current exercise.
- `/add box Sun`, then `/arrow to Leaf labelled light` → "Arrow from Sun to Leaf, labelled light. Box Leaf added." and the SVG (Sun → Leaf, "light") in the answer; the same drawing on the teacher's review page; submit verified (both sentences "typed", as typed).
- Found and fixed: the Phase 8 CSP blocked the page's Google Fonts stylesheet; after the fix the fonts load (checked with `document.fonts`).

## Problems found and fixed

| Problem | Fix |
| --- | --- |
| CSP from Phase 8 blocked `fonts.googleapis.com`, so pages fell back to system fonts | `style-src` and `font-src` allow Google Fonts; header test checks it |
| `node --test test/` didn't find the kiosk tests on Windows | Name the test file |

## Open points

- 9.3: run the kiosk on a real exam laptop after `npm install` in `desktop/kiosk`.
- 9.4: expected double speech with NVDA (status regions repeat what Lekhak says); measure first, then decide on a "screen reader mode".
- 9.5: the live-mic numbers.
- Diagrams are flowcharts only (boxes and arrows); no other diagram types. The AI command fallback doesn't produce diagram commands (only the fixed rules do).
- The fonts come from Google: an offline exam hall gets system fonts (self-hosting them would fix that).
