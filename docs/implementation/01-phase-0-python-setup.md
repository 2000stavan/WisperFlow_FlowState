# Phase 0: Python project setup

- **Completed:** 28 Nov 2026
- **Commit:** part of `3648b52`

## Why

We decided to move the backend fully to FastAPI (no hybrid Node + Python), because upcoming work is ML-heavy (voiceprints, local Whisper, diarization, anti-spoofing) and those libraries are Python-first. Running two backends would have doubled the moving parts.

## What was built (TASKS 0.1–0.4)

| Task | Result |
| --- | --- |
| 0.1 Toolchain | `uv` installed; Python pinned to **3.12** (several ML libraries lag on 3.13) |
| 0.2 Layout | `apps/api` with `pyproject.toml`, `src/lekhak_api/` (`main`, `config`, `db`, `models`, `schemas`, `security`, `routers/`, `services/`, `ml/`) and `tests/` |
| 0.3 Dependencies | fastapi, uvicorn, pydantic v2, pydantic-settings, SQLAlchemy 2 (`[asyncio]`) + Alembic, aiosqlite/asyncpg, httpx, cryptography, sse-starlette, python-multipart, pytest, pytest-asyncio, ruff |
| 0.4 Dev scripts | Root `npm run setup` (npm install + `uv sync`) and `npm run dev` (API + web via concurrently); `.claude/launch.json` has `api` (8787) and `web` (5173) |

## Verification

Fresh copy of the repo → `npm run setup` → `npm run dev`: `/api/health` reached through the Vite proxy and the Sarvam key was detected.

## Notes

- Vite listens on `localhost` (IPv6), so checks must use `localhost:5173`, not `127.0.0.1`.
- A leftover uvicorn process from the fresh-copy test held port 8787; it was found and stopped.
