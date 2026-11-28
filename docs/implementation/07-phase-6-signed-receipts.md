# Phase 6: Verifiable on paper

- **Completed:** 28 Nov 2026
- **Branch:** `phase-6-signed-receipts` (stacked on `phase-5-local-asr`)
- **Goal:** anyone holding a printed answer sheet can check, from their phone and without signing in, that the Lekhak server really received that submission, from that roll number, at that time.

## Task status

| Task | State | Summary |
| --- | --- | --- |
| 6.1 Signing key | ✅ | Ed25519, made on first start into `data/signing.key` (owner-only, like `secret.key`); `GET /api/public-key` |
| 6.2 Signed receipts and submissions | ✅ | Every witness receipt (log route and review) and every submission seal is signed; the seal is stored with the session |
| 6.3 QR on the answer sheet | ✅ | The printed sheet (print → PDF) carries a QR code linking to `/verify#<payload>`; drawn in the browser, no network |
| 6.4 Public `/verify` page | ✅ | Checks the signature in the browser (Web Crypto) and asks the server whether its record matches; no login, rate-limited |
| Phase check | ✅ | The QR rendered on the review page decoded (OpenCV) to the exact verify link; opened at phone size: "Genuine … matches its record". A copy with the roll number changed: "Not valid. The signature doesn't match: the code was changed." |

## What is signed

Always the canonical JSON (the same `canonicalJson` the hash chain uses) of a small object naming its type, version and key:

```
receipt     {"type":"lekhak.receipt","v":1,"keyId","sessionId","seq","entryHash","receivedAt"}
submission  {"type":"lekhak.submission","v":1,"keyId","sessionId","exam","rollNumber","submittedAt",
             "documentHash","chainHead","entries","words"}
```

- `type` stops a receipt signature being passed off as a submission, or the other way round.
- `keyId` is the first 16 hex characters of the SHA-256 of the raw public key, so a key change is visible.
- The submission seal holds **no answer text**: the SHA-256 of the canonical answer document, the last witnessed `entryHash`, the number of entries and the word count per question. It can be printed and shown to anyone.
- Printed form: `base64url(canonical JSON of the seal) + "." + base64url(signature)`. The QR code holds `{origin}/verify#{payload}`; the payload is in the URL fragment, so it is never sent to a web server's logs by the browser.

## How checking works

```
phone ──scan──► /verify#payload
                 ├─► GET /api/public-key ─► Ed25519 check in the browser (Web Crypto)  → genuine / changed / other key
                 └─► POST /api/verify-seal ─► server: same checks, plus "is this the seal in my record?" → match / mismatch / unknown
```

- The browser's own check needs only the public key, so a sheet can be checked against a published key even if the server's database is gone.
- The server's answer adds `onRecord`: `match` (its stored seal has this signature), `mismatch` (it holds a different seal for this session: ask the exam office) or `unknown`.
- Neither answer contains anything the QR code doesn't already say.
- Web Crypto Ed25519 needs Chrome 137+, Firefox 129+ or Safari 17+. On older browsers the offline check fails and the page says the signature doesn't match; the server's answer still shows. (Not handled specially; see open points.)

## What was built

### Server (`apps/api/src/lekhak_api/`)

| File | What |
| --- | --- |
| `services/signing.py` | `Signer` (load or create the key, sign receipts and seals), `receipt_message`, `verify`, `parse_payload` |
| `services/seals.py` | `seal_submission` (made at submit), `check_seal` (the public check) |
| `routers/candidate.py` | `/log` returns signed receipts; `/submit` seals the submission and returns it (a repeat submit returns the same seal) |
| `routers/teacher.py` | The review's records carry signed receipts; the review includes the seal |
| `routers/public.py` | `GET /api/public-key`, `POST /api/verify-seal` (public rate limit) |
| `services/store.py` | `record_model(row, signer)` signs receipts when given a signer |
| `migrations/versions/0006_signed_submissions.py` | `exam_sessions.sealed` (JSON) |

**Contract changes:** `WitnessReceipt.signature` and `keyId` (optional), `SubmissionSeal`, `SealedSubmission`, `SubmitResponse`, `PublicKey`, `SealCheck`, `SessionReview.sealed`; `packages/contracts/src/signing.ts` with the Web Crypto checker. Test vectors gained a `signing` section (fixed seed; old vectors unchanged).

### Web (`apps/web/src/`)

| File | What |
| --- | --- |
| `components/Qr.tsx` | QR code as SVG with the `qrcode-generator` package (MIT, no dependencies) |
| `pages/Verify.tsx` | The public check page; works at phone width; paste box for codes read some other way |
| `pages/teacher/Review.tsx` | QR and key id on the printed sheet; "Check it now" link on screen |

## Tests

- `apps/api/tests/test_signing.py` (4): receipts verify with the published key and only for their own entry; the seal has no answer text, matches the stored document and is returned again on resubmit; the public check accepts the genuine code (and the full link), refuses a changed roll number, another key and junk; the key survives a restart.
- `test_vectors.py`: the server's signer reproduces the browser's signatures byte for byte from the same seed (Ed25519 is deterministic).
- `packages/contracts/test/signing.test.ts` (3): the Web Crypto checker accepts the vector and refuses tampering, a foreign key and junk.

Total: 151 tests (API 113, contracts 13, web 25).

## Problems found and fixed

| Problem | Fix |
| --- | --- |
| A bare `python` in a shell pipeline started the Windows Store stub and hung | Always the project's venv interpreter |
| The QR code is large (version 20, 105 modules with the link) | Printed at 180 px (about 48 mm), about 0.45 mm per module; decoded fine. Shorter payloads are possible later (see open points) |
| `SessionReview` is declared before `SealedSubmission` in `schemas.py` | Forward reference |

## Open points

- **Key rotation:** one key per server. A rotated key would make old sheets show "a key this server doesn't use"; keeping old public keys (a key list) is the fix, with Phase 8's key rotation.
- **Older browsers** without Web Crypto Ed25519 show "doesn't match" from the offline check; a small pure-JS Ed25519 verifier would fix it.
- **Not scanned with a real phone camera**: the QR was decoded with OpenCV from the rendered page, and the page was opened at phone size in the browser pane.
- The printed sheet comes from the browser's print dialog, not a server-made PDF.
