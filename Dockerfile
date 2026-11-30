# Lekhak: the API (FastAPI) serving the built web app, in one image.
#
#   docker compose up --build          # http://localhost:8787
#
# Build without the voice models (much smaller image; voice checks, local Whisper and command matching
# then report "unavailable" and the rest works):  docker compose build --build-arg LEKHAK_ML=0

# ── 1. Web app ────────────────────────────────────────────
FROM node:22-bookworm-slim AS web
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY packages/contracts packages/contracts
COPY apps/web apps/web
# The teacher's Invigilator guide page imports this file at build time.
COPY docs/invigilator-guide.md docs/invigilator-guide.md
RUN npm run build -w @lekhak/web

# ── 2. API ────────────────────────────────────────────────
FROM python:3.12-slim-bookworm AS api
COPY --from=ghcr.io/astral-sh/uv:0.13.10 /uv /usr/local/bin/uv
# UV_NO_CACHE: the download cache would otherwise stay in the image (about 1.7 GB with the models' libraries).
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_CACHE=1 \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1
WORKDIR /app/apps/api

# 1 = install the voice models' libraries (CPU-only PyTorch, about 1.5 GB); 0 = leave them out.
ARG LEKHAK_ML=1
COPY apps/api/pyproject.toml apps/api/uv.lock apps/api/.python-version ./
RUN if [ "$LEKHAK_ML" = "1" ]; then UV_GROUPS=""; else UV_GROUPS="--no-group ml"; fi \
 && uv sync --frozen --no-dev --no-install-project $UV_GROUPS
COPY apps/api/README.md apps/api/alembic.ini ./
COPY apps/api/src src
RUN if [ "$LEKHAK_ML" = "1" ]; then UV_GROUPS=""; else UV_GROUPS="--no-group ml"; fi \
 && uv sync --frozen --no-dev $UV_GROUPS
COPY --from=web /app/apps/web/dist /app/apps/web/dist

# Everything the server writes (database, keys, audio, model weights) lives in /data: mount a volume there,
# or the database, secret.key and signing.key are lost with the container.
RUN useradd --create-home --uid 1000 lekhak && mkdir -p /data && chown lekhak:lekhak /data
USER lekhak
ENV PATH="/app/apps/api/.venv/bin:$PATH" \
    DATA_DIR=/data \
    HOST=0.0.0.0 \
    PORT=8787 \
    HF_HOME=/data/models/huggingface \
    FORWARDED_ALLOW_IPS=127.0.0.1
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8787/api/health', timeout=4).status == 200 else 1)"

# One worker: the auto-submit loop (TASKS 7.5) and the live feed run inside the API process.
# --proxy-headers: the client address comes from X-Forwarded-For only when the request arrives from an
# address in FORWARDED_ALLOW_IPS (set it to your reverse proxy's address; never "*" on a public port).
CMD ["sh", "-c", "exec uvicorn lekhak_api.main:app --host \"$HOST\" --port \"$PORT\" --workers 1 --proxy-headers"]
