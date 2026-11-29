# Phase 8: Privacy and security

- **Completed:** 29 Nov 2026
- **Branch:** `phase-8-privacy` (stacked on `phase-7-invigilator-tools`)
- **Goal:** what a school must have before trusting Lekhak with children's voices and answers. Recordings that don't live forever, keys that limit the damage of a leak, nothing readable left on a shared laptop, a way back in for a teacher who forgot a password, the standard browser defences, and a way to answer "what do you hold about my child?" or "delete it".

## Task status

| Task | State | Summary |
| --- | --- | --- |
| 8.1 Audio retention | ✅ | Per exam: keep, or delete N days after closing; an hourly job deletes the files; every deletion is in the teacher's "Deleted data" log; verification is unaffected |
| 8.2 Envelope encryption | ✅ (signing key not rotated) | A data key per session and per student, wrapped by the master key; `python -m lekhak_api.keys rotate / rewrap / status` |
| 8.3 Browser copy encrypted | ✅ (no copy on plain http) | IndexedDB copy is AES-GCM ciphertext under a per-session key from the server; recovery after reload still works |
| 8.4 Password reset | ✅ admin links | `python -m lekhak_api.admin reset-link email` → one-time 30-minute link; no email service (decision, 29 Nov) |
| 8.5 Headers and CSRF | ✅ | CSP, nosniff, frame denial, referrer policy, COOP, Permissions-Policy, HSTS over HTTPS; double-submit CSRF token; forged `X-Forwarded-For` no longer resets rate limits |
| 8.6 Student export and delete | ✅ | ZIP of everything held (decrypted), and delete that also removes the audio files on disk; logged |

## How it works

### Keys (8.2)
- **Master key**: `APP_SECRET` or `data/secret.key`, as before. It no longer encrypts data; it only wraps data keys.
- **Data keys**: 32 random bytes per exam session (`exam_sessions.data_key`) and per student (`students.data_key`, for the voiceprint). Wrapped as `LKW1 | master key id (8 hex) | nonce | AES-GCM(master, data key, aad = "session:<id>")`. The associated data means a wrapped key can't be copied onto another row.
- **Data**: answers, transcripts, second opinions and audio files are `LKD2 | nonce | AES-GCM(data key, plaintext)`. Data written before Phase 8 (`nonce | ciphertext` under the master key) still reads: `DataKey.decrypt` falls back to the master key and any retired key.
- **No racing keys**: rows from before Phase 8 get their data key at start-up, in one place; a new session gets its key at join, saved together with the sign-in token. So two requests can never each invent a different key for the same row.
- **Rotation** (`python -m lekhak_api.keys rotate`, with the API stopped): the old master key is written to `data/retired-keys/<id>.key` first, then a new `secret.key`; then `rewrap` re-encrypts pre-Phase-8 data under its data key (audio files are replaced atomically) and re-wraps every data key with the new master key. Only 32-byte keys are re-encrypted after that, never the audio. `status` lists the current key, the retired ones, how many data keys each master key wraps, and how many items are still encrypted directly with a master key. When nothing depends on a retired key its file can be deleted (keep a backup). With `APP_SECRET` in the environment, the operator sets the new value, moves the old one to `APP_SECRET_PREVIOUS`, and runs `rewrap`.
- A malformed `APP_SECRET` now stops the server ("must be 64 hexadecimal characters"). Before, it silently fell back to a new key file, and every stored answer became unreadable.

### Retention (8.1)
- `exams.audio_retention_days` (null = keep) and `exams.closed_at` (set when the teacher closes the exam, cleared when reopened). The exam page has a "Recordings" card: keep / delete at closing / 7 / 30 / 90 / 365 days after closing, and the date it will happen.
- `services/retention.py`: `purge_expired_audio` deletes the files of every closed exam past its period, sets `audio_clips.deleted_at` (the row stays as a record) and writes one `deletion_log` line per exam per pass; `retention_loop` runs it every `RETENTION_SECONDS` (default 3600; 0 off). Same pattern as the auto-submit loop.
- Verification uses the witness, transcripts and hashes, never the audio, so a session still verifies after its audio is gone. The review page says when the recordings were deleted; the audio endpoint answers 410 with the reason.

### Browser copy (8.3)
- `CandidateSession.localKey`: HMAC-SHA256 of the session id under the session's data key, base64url. The same on every load, and useless for anything else: it can't open server data.
- `lib/localvault.ts`: `sealCopy` / `openCopy` with Web Crypto AES-GCM; stored as `{version: 3, iv, data}`. The controller reads a sealed copy (or a plain version-2 copy from before, once) and writes only sealed copies.
- Without Web Crypto (a plain-http address that isn't localhost) the page keeps **no** local copy rather than an unencrypted one. The server still has every witnessed entry and the last autosave.

### Password reset (8.4)
- `python -m lekhak_api.admin reset-link teacher@school.in --base-url https://lekhak.example.in` (or `docker compose exec lekhak python -m lekhak_api.admin …`) prints `…/teacher/reset#<token>`. The token is in the fragment, so it never reaches server logs or another site's referrer; it is stored as SHA-256 (`auth_tokens`, kind `reset`), valid 30 minutes, and making a new link cancels the old one.
- `POST /api/auth/reset {token, password}` sets the password, deletes the reset token and every teacher sign-in token of that account (signed out everywhere). The `/teacher/reset` page asks for the password twice and then removes the token from the address bar. The sign-in page says to ask the administrator.

### Headers and CSRF (8.5)
- `middleware.py`, plain ASGI (so the live SSE feed still streams):
  - `Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob: data:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. `/api/docs` gets Swagger's CDN.
  - `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy: microphone=(self), camera=(), geolocation=(), payment=(), usb=()`, and `Strict-Transport-Security` when `SECURE_COOKIES=true`.
- CSRF double submit: every response without one sets a readable `lekhak_csrf` cookie; a POST/PUT/PATCH/DELETE under `/api/` that carries a teacher or candidate cookie must send the same value in `X-CSRF-Token`, else 403. Exempt: login, sign-up, join, reset (they create the sign-in) and any request without a sign-in cookie (no authority to forge). `lib/api.ts` adds the header; the test client does too.
- **Client address**: `client_ip()` read `X-Forwarded-For` from anyone, so rotating it beat every rate limit (a review probe: 40 wrong logins, 0 refused). It now uses `request.client.host`; behind a proxy, uvicorn's `--proxy-headers` fills that in only for requests from `FORWARDED_ALLOW_IPS`. The limiter also no longer clears every window when it reaches 10,000 keys (which a flood of keys could use to reset a victim's limit); it drops only finished windows.

### Student data (8.6)
- `GET /api/teacher/students/{id}/export`: `README.txt`, `student.json` (profile, consent and wording version, voiceprint numbers with date and spoof score, speech settings) and `exams/<exam>-<id>/` with `session.json` (times, submitted by, marks, verification, seal, timer log), `answer.json`, `log.json` (witness entries with receipt times), `transcripts.json` (what the server heard and the second opinion, decrypted) and `audio/<hash>.wav` (decrypted; absent once deleted under retention).
- `DELETE /api/teacher/students/{id}` now removes `data/audio/<session>/` folders too (the database cascade doesn't reach files) and logs "name (roll) and N exam records, X bytes, deleted on request". The students page has "Export data" and a stronger delete confirmation.

## What was built

### Server (`apps/api/src/lekhak_api/`)

| File | What |
| --- | --- |
| `services/keys.py` | `Keyring` (current + retired master keys, wrap/unwrap by key id), `DataKey`, `Vault`, start-up key fill-in |
| `keys.py` | `python -m lekhak_api.keys status / rotate / rewrap` |
| `security.py` | `encrypt` / `decrypt` accept a `DataKey` |
| `config.py` | `APP_SECRET_PREVIOUS`, `RETENTION_SECONDS`, `keyring()`, `retired_keys_dir`; malformed `APP_SECRET` is an error |
| `services/retention.py` | Retention pass and loop |
| `services/student_data.py` | Export ZIP, delete with files |
| `admin.py` | `python -m lekhak_api.admin reset-link` |
| `middleware.py` | Security headers and CSRF |
| `routers/auth.py` | `POST /api/auth/reset` |
| `routers/teacher.py` | `PUT /exams/{id}/retention`, `GET /deletions`, `GET /students/{id}/export`; delete student with files; close sets `closed_at`; audio 410 after deletion |
| `routers/candidate.py`, `routers/teacher.py`, `services/submission.py` | Every encrypt/decrypt through the session's or student's data key |
| `services/sessions.py` | `localKey` in the candidate session |
| `deps.py`, `services/live.py` | Client address from the connection; limiter keeps live windows |
| `migrations/versions/0008_privacy.py` | `exam_sessions.data_key`, `students.data_key`, `exams.audio_retention_days`, `exams.closed_at`, `audio_clips.deleted_at`, `deletion_log` |

**Contracts:** `Exam.audioRetentionDays`, `Exam.closedAt`, `RetentionRequest`, `DeletionRecord`, `SessionReview.audio[].deletedAt`, `CandidateSession.localKey`, `ResetPasswordRequest`. No hashing or signing change; vectors untouched.

### Web (`apps/web/src/`)

| File | What |
| --- | --- |
| `lib/localvault.ts` | Seal and open the IndexedDB copy |
| `exam/controller.ts` | Reads and writes only sealed copies |
| `lib/api.ts` | `X-CSRF-Token` on every change |
| `components/Privacy.tsx` | Recordings (retention) card, "Deleted data" log |
| `pages/teacher/ExamLive.tsx`, `Dashboard.tsx`, `Students.tsx`, `Review.tsx` | Retention card, deletion log, Export data / Delete, "recordings deleted" note |
| `pages/teacher/Auth.tsx`, `main.tsx` | `/teacher/reset` page; hint on the sign-in page |

## Tests

`apps/api/tests/test_privacy.py`, 18 tests:
- 8.2: each session has its own wrapped key and the master key alone opens none of the answer, transcripts or audio; pre-Phase-8 data still reads; rotate + rewrap moves everything to the new key, and after **deleting the old key file** the review still verifies and the audio still plays; a wrapped key can't move to another row, and a missing master key is named; a malformed `APP_SECRET` stops start-up.
- 8.1: nothing deleted while open or within the period; deleted once after it; file gone, 410, `deletedAt`, verification still ok, origins unchanged; one log line, visible only to its teacher; no setting keeps audio; reopening resets the clock; negative days refused.
- 8.3: the browser key is stable per session and different between sessions.
- 8.4: link works once; old sign-in ends; old password refused, new one works; only the newest link works; a reset token is not a sign-in token; unknown email; expired link refused.
- 8.5: headers on every response, no `'unsafe-eval'`; HSTS and Secure cookie only over HTTPS; forged change without the header 403, wrong header 403, reads need nothing, correct header works, sign-in exempt; public requests unaffected; rotating `X-Forwarded-For` no longer escapes the login limit; a flood of keys doesn't reset a victim's window.
- 8.6: export has the profile, decrypted answer, transcripts, audio, log and seal; another teacher gets 404; delete removes rows in five tables and the audio folder, and logs it.

`apps/web/test/localvault.test.ts`, 2 tests: round trip with Hindi, no plaintext in the stored copy, a fresh nonce per save; wrong key and a flipped byte refused.

Plus: the built web app answers HEAD requests (uptime monitors).

Total: 181 tests (API 141, contracts 13, web 27).

## Live run (built app served by the API, browser pane)

- `/api/health` and every page carry the CSP; in the page, `WebAssembly.compile` worked, a blob worker ran, `eval` was refused. No CSP errors in the console across landing, join, exam and teacher pages.
- A teacher change sent without the header: 403. Sign-up, student, paper, exam and opening it with the header: 201s. The student joined and typed a sentence: "Saved to server" (the app's own requests carry the token).
- IndexedDB held one entry `{version: 3, iv, data}` (2,220 characters of ciphertext, no answer text, no log). Reload: "Welcome back. Your work is restored: 1 sentences."
- Exam page: retention set to 30 days; "The countdown starts when you close the exam." Export: a 2.3 KB ZIP with `student.json` and `answer.json`.
- `python -m lekhak_api.keys status` on the dev database: one current key, the session's data key under it, nothing encrypted directly with the master key.
- Migration 0008 down to 0007 and up again on a copy of the dev database (made with SQLite's backup API): every row kept.

## Problems found and fixed

| Problem | Fix |
| --- | --- |
| Rate limits trusted `X-Forwarded-For` from anyone (found in an earlier review: 40 forged logins, 0 refused) | Address from the connection; uvicorn `--proxy-headers` for a real proxy |
| The limiter cleared every window at 10,000 keys | Drops only finished windows |
| A malformed `APP_SECRET` silently made a new key | Start-up error |
| Deleting a student left their audio files on disk | Folders removed with the student |
| `numpy` was only in the ML group, but the voice-check code imports it, so the API crashed without the ML libraries (found building the lean Docker image) | `numpy` and `soundfile` are core dependencies |
| `npm run gen:api` uses `uv run`, which installs the whole ML group (about 3 GB) first | Run it with the venv's Python when the ML group isn't wanted (noted for the team) |
| A file copy of the SQLite database missed the WAL, so the copy looked empty | Copy with the SQLite backup API |

## Open points

- The Phase 6 signing key is not rotated (printed QR codes name its key id; rotating needs a published list of old public keys).
- On a plain-http classroom address there is no local copy (no Web Crypto); serve over HTTPS, or use localhost.
- Retention covers audio only. Answers, transcripts, voiceprints and the witness log are kept until the exam or student is deleted.
- Deleting a student is permanent and removes their witnessed records; the deletion log keeps only who, when and how much.
- Not tested with the voice models loaded (the ML libraries weren't installed on this Windows machine); the voiceprint path through `vault.student` is covered by the existing voice tests with fake models.
