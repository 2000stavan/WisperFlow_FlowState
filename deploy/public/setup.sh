#!/usr/bin/env bash
# The live link (D5) on a fresh Ubuntu 22.04 or 24.04 server. The GitHub repo is private, so there are
# two ways to get the code onto the server (docs/deploy-live.md):
#
#   From your laptop (recommended: no GitHub access needed on the server). In the repo, on the laptop:
#     bash deploy/public/send.sh <user>@<server> <branch>
#   It packs that branch (committed files only: no .env, no data), copies it and this script to the server
#   and runs  sudo bash setup.sh --archive <file>  there.
#
#   On the server, from GitHub: copy this file over (scp), then
#     sudo bash setup.sh <branch>
#   It asks for a GitHub token if the repo can't be read without one (GITHUB_TOKEN also works).
#
# It installs Docker, gets the code into /opt/lekhak, asks for the Sarvam key (typed, never shown or logged),
# and starts Lekhak with HTTPS at https://<this server's IP>.sslip.io (or LEKHAK_DOMAIN if you set one).
# Run it again to update; the key in apps/api/.env and the data volume are kept.
set -euo pipefail

ARCHIVE=""
if [ "${1:-}" = "--archive" ]; then
  ARCHIVE="${2:?--archive needs the path of the code archive}"
  BRANCH="(sent from a laptop)"
else
  BRANCH="${1:-main}"
fi
REPO="https://github.com/2000stavan/WisperFlow_FlowState.git"
DIR="/opt/lekhak"

if [ "$(id -u)" != "0" ]; then
  echo "Run with sudo: sudo bash $0 $*" >&2
  exit 1
fi

echo "==> Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi

# A GitHub token goes to git through the environment (not the command line, where `ps` shows it) and is
# never written to /opt/lekhak/.git/config.
git_auth() {
  if [ -n "${GITHUB_TOKEN:-}" ]; then
    local basic
    basic="$(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 | tr -d '\n')"
    GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader \
      GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $basic" git "$@"
  else
    GIT_TERMINAL_PROMPT=0 git "$@"
  fi
}

ask_token() {
  echo "The repo is private. Make a GitHub token that can read it (github.com → Settings → Developer settings →"
  echo "Fine-grained tokens, this repo only, Contents: read-only), or send the code from your laptop instead"
  echo "(bash deploy/public/send.sh, see docs/deploy-live.md)."
  read -r -s -p "GitHub token (not shown): " GITHUB_TOKEN
  echo
  export GITHUB_TOKEN
}

echo "==> Code ($BRANCH)"
if [ -n "$ARCHIVE" ]; then
  # Unpack beside the old copy, keep its .env, then swap; the previous copy stays in /opt/lekhak.previous.
  rm -rf "$DIR.new"
  mkdir -p "$DIR.new"
  tar -xzf "$ARCHIVE" -C "$DIR.new"
  if [ -f "$DIR/apps/api/.env" ]; then
    cp -p "$DIR/apps/api/.env" "$DIR.new/apps/api/.env"
  fi
  rm -rf "$DIR.previous"
  if [ -d "$DIR" ]; then mv "$DIR" "$DIR.previous"; fi
  mv "$DIR.new" "$DIR"
  rm -f "$ARCHIVE"
elif [ -d "$DIR/.git" ]; then
  if ! git_auth -C "$DIR" fetch --quiet origin; then
    [ -n "${GITHUB_TOKEN:-}" ] && { echo "The GitHub token was refused." >&2; exit 1; }
    ask_token
    git_auth -C "$DIR" fetch --quiet origin
  fi
  git -C "$DIR" checkout --quiet "$BRANCH"
  git_auth -C "$DIR" pull --quiet --ff-only origin "$BRANCH"
else
  if [ -d "$DIR" ]; then
    echo "$DIR exists but isn't a git copy (it was sent from a laptop). Send again with send.sh, or move it away." >&2
    exit 1
  fi
  if ! git_auth clone --quiet --branch "$BRANCH" "$REPO" "$DIR" 2>/dev/null; then
    [ -n "${GITHUB_TOKEN:-}" ] && { echo "Couldn't clone $BRANCH with that token (wrong token, or no such branch)." >&2; exit 1; }
    ask_token
    git_auth clone --quiet --branch "$BRANCH" "$REPO" "$DIR"
  fi
fi
unset GITHUB_TOKEN
cd "$DIR"

echo "==> Settings"
ENV_FILE="apps/api/.env"
if [ ! -f "$ENV_FILE" ] || ! grep -q '^SARVAM_API_KEY=.\+' "$ENV_FILE"; then
  read -r -s -p "Sarvam API key (not shown): " KEY
  echo
  cp -n apps/api/.env.example "$ENV_FILE" 2>/dev/null || true
  # Replace the empty key line without putting the key on a command line (it would show in `ps`).
  LEKHAK_KEY="$KEY" python3 - "$ENV_FILE" <<'PY'
import os
import sys
path = sys.argv[1]
key = os.environ["LEKHAK_KEY"].strip()
lines = open(path, encoding="utf-8").read().splitlines()
lines = [l for l in lines if not l.startswith("SARVAM_API_KEY=")]
lines.insert(0, f"SARVAM_API_KEY={key}")
open(path, "w", encoding="utf-8").write("\n".join(lines) + "\n")
PY
  chmod 600 "$ENV_FILE"
  unset KEY
fi

if [ -z "${LEKHAK_DOMAIN:-}" ]; then
  IP="$(curl -fsS https://api.ipify.org || true)"
  if [ -z "$IP" ]; then
    echo "Couldn't find this server's public IP. Set LEKHAK_DOMAIN and run again." >&2
    exit 1
  fi
  LEKHAK_DOMAIN="${IP}.sslip.io"
fi
export LEKHAK_DOMAIN

echo "==> Firewall (if ufw is on): ports 80 and 443"
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 443/udp >/dev/null
fi

echo "==> Building and starting (a few minutes the first time)"
docker compose -f docker-compose.public.yml up -d --build

echo "==> Waiting for https://$LEKHAK_DOMAIN"
for _ in $(seq 1 60); do
  if curl -fsS "https://$LEKHAK_DOMAIN/api/health" >/dev/null 2>&1; then
    echo
    echo "Lekhak is live: https://$LEKHAK_DOMAIN"
    echo "Teachers sign up at https://$LEKHAK_DOMAIN/teacher"
    exit 0
  fi
  sleep 5
done
echo "Not answering yet. Check: docker compose -f docker-compose.public.yml logs caddy lekhak" >&2
exit 1
