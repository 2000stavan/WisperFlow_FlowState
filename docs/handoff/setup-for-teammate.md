# One-time setup (do this yourself, before starting the agent)

These steps need you, not the coding agent: keys, installs and checks the agent can't or shouldn't do.

## 1. Tools

| Tool | Version | Get it |
| --- | --- | --- |
| Git | any recent | git-scm.com |
| Node.js | 20 or newer | nodejs.org |
| uv (Python manager) | recent | macOS: `brew install uv`; Windows: `winget install astral-sh.uv`; Linux: `curl -LsSf https://astral.sh/uv/install.sh \| sh` |

uv installs Python 3.12 for the API by itself. Allow about 4 GB of free disk (PyTorch plus about 1 GB of model weights).

## 2. Code

Phases 4–7 are on stacked branches, not on `main` yet:

```bash
git clone https://github.com/2000stavan/WisperFlow_FlowState.git
cd WisperFlow_FlowState
git fetch origin
git switch -c phase-8-privacy origin/phase-7-invigilator-tools
```

(Or merge `phase-4-voice-cursor` → `phase-5-local-asr` → `phase-6-signed-receipts` → `phase-7-invigilator-tools` into `main` first, and branch from `main`.)

## 3. Sarvam API key (required for speech and AI)

1. Get a key at dashboard.sarvam.ai (your own account).
2. Copy the example file and put the key in it:
   ```bash
   cp apps/api/.env.example apps/api/.env
   ```
   Then edit `apps/api/.env`: `SARVAM_API_KEY=your-key`.
3. Never commit `.env` (it's gitignored) and **don't paste the key into the agent chat**. Just tell the agent it's set.

Without a key the app still runs (typing works); speech, voices and AI are off.

## 4. Optional keys

- **`HF_TOKEN`** in `apps/api/.env`: only for the gated Hugging Face models that were skipped (pyannote for 3.6, IndicConformer for 5.2, which would give offline Hindi/Marathi). Accept each model's terms on huggingface.co first.
- **Email service for password reset (8.4):** decide which one (Resend, SendGrid, Gmail SMTP…) or choose admin-issued reset links. If email, create the account and put its key in `apps/api/.env` yourself; tell the agent the variable name, not the value.

## 5. Install and first start

```bash
npm run setup      # npm install + Python packages (several minutes, ~3 GB with PyTorch)
npm run dev        # API on http://127.0.0.1:8787, web app on http://localhost:5173
```

On the first start the API, by itself:
- creates the database `apps/api/data/lekhak.db` and runs all migrations;
- creates `apps/api/data/secret.key` (encryption) and `apps/api/data/signing.key` (answer-sheet signatures). **Back these up and never commit them**: losing `secret.key` makes stored answers and audio unreadable; losing `signing.key` makes printed QR codes unverifiable;
- downloads model weights (~1 GB) into `apps/api/data/models` in the background. Check progress at http://localhost:8787/api/health (each model goes loading → ready). Set `ML_MODELS=` in `.env` to skip them.

## 6. Check it works

```bash
npm run typecheck   # 0 errors
npm run lint:api    # clean
npm test            # 198 tests pass
npm run build -w @lekhak/web && npm run e2e   # 2 browser tests (uses your installed Chrome)
```

Then open http://localhost:5173/teacher, sign up a teacher (any email ending in `.test` is fine for local use), add a student, a paper and an exam, open it, and join from another browser window at /join with the code and roll number.

## 7. Things only you can test

- **Microphone:** nobody has used Lekhak with a live mic yet (9.5). Use Chrome, allow the mic, and dictate.
- **Phone scan:** print or save an answer sheet as PDF (review page → Print), scan its QR code with a phone on the same network. For a phone to reach your laptop, set `HOST=0.0.0.0` in `.env` and run Vite with `--host`.
- **NVDA screen reader** (Windows) for 9.4.

## 8. Windows notes

- Run commands in Git Bash or PowerShell from the repo root.
- If port 8787 stays busy after stopping the API, a leftover `python.exe` is holding it. Find it with `Get-NetTCPConnection -LocalPort 8787`, and stop that process and its child.
