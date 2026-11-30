#!/usr/bin/env bash
# The live link (D5) on a fresh Ubuntu 22.04 or 24.04 server, in one go:
#
#   curl -fsSL https://raw.githubusercontent.com/2000stavan/WisperFlow_FlowState/<branch>/deploy/public/setup.sh -o setup.sh
#   sudo bash setup.sh <branch>
#
# It installs Docker, gets the code, asks for the Sarvam key (typed, never shown or logged), and starts Lekhak
# with HTTPS at https://<this server's IP>.sslip.io (or LEKHAK_DOMAIN if you set one). Run it again to update.
set -euo pipefail

BRANCH="${1:-main}"
REPO="https://github.com/2000stavan/WisperFlow_FlowState.git"
DIR="/opt/lekhak"

if [ "$(id -u)" != "0" ]; then
  echo "Run with sudo: sudo bash setup.sh $BRANCH" >&2
  exit 1
fi

echo "==> Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi

echo "==> Code ($BRANCH)"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch --quiet origin
  git -C "$DIR" checkout --quiet "$BRANCH"
  git -C "$DIR" pull --quiet --ff-only origin "$BRANCH"
else
  git clone --quiet --branch "$BRANCH" "$REPO" "$DIR"
fi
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
