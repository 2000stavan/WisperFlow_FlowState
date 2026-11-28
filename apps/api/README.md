# Lekhak API (FastAPI)

The Python backend: accounts, roster, papers, exams, the witness and verification, Sarvam AI and the ML models.
See the root `README.md` to run everything and `TASKS.md` for build progress.

```bash
uv sync                                   # install
uv run uvicorn lekhak_api.main:app --reload --port 8787
uv run pytest                             # tests
```

API docs while running: http://localhost:8787/api/docs
