#!/usr/bin/env bash
# Put the live link up (or update it) from your laptop, without GitHub access on the server.
#
#   bash deploy/public/send.sh <user>@<server> [branch]        (default branch: the one you're on)
#
# Packs the branch's committed files with `git archive` (so no apps/api/.env, no data, nothing uncommitted),
# copies the pack and setup.sh to the server over SSH, and runs setup.sh there with sudo. It may ask for the
# server's sudo password, and on the first run for the Sarvam key (typed on the server, never shown).
# LEKHAK_DOMAIN, LEKHAK_ML and ML_MODELS, if set here, are passed on (see docs/deploy-live.md).
set -euo pipefail

TARGET="${1:?Usage: bash deploy/public/send.sh <user>@<server> [branch]}"
ROOT="$(git rev-parse --show-toplevel)"
BRANCH="${2:-$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)}"
COMMIT="$(git -C "$ROOT" rev-parse --verify --quiet "$BRANCH^{commit}")" || {
  echo "No branch or commit called $BRANCH here. Run git fetch, or check the name." >&2
  exit 1
}
if ! git -C "$ROOT" cat-file -e "$COMMIT:docker-compose.public.yml" 2>/dev/null; then
  echo "$BRANCH has no docker-compose.public.yml, so it can't be put online with this script." >&2
  exit 1
fi
if [ -n "$(git -C "$ROOT" status --porcelain --untracked-files=no)" ] && [ "$BRANCH" = "$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)" ]; then
  echo "Note: you have uncommitted changes. Only committed files are sent." >&2
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
echo "==> Packing $BRANCH (${COMMIT:0:7})"
git -C "$ROOT" archive --format=tar.gz -o "$WORK/lekhak-code.tgz" "$COMMIT"
# From git, not the working copy: on Windows the working copy has CRLF line endings, which bash on the server rejects.
git -C "$ROOT" show "$COMMIT:deploy/public/setup.sh" > "$WORK/lekhak-setup.sh"

echo "==> Copying to $TARGET"
scp -q "$WORK/lekhak-code.tgz" "$WORK/lekhak-setup.sh" "$TARGET:/tmp/"

# Only these settings are passed on, each quoted for the remote shell.
PASS=""
for name in LEKHAK_DOMAIN LEKHAK_ML ML_MODELS; do
  if [ -n "${!name+set}" ]; then PASS+=" $name=$(printf '%q' "${!name}")"; fi
done

echo "==> Setting up on $TARGET"
ssh -t "$TARGET" "sudo env$PASS bash /tmp/lekhak-setup.sh --archive /tmp/lekhak-code.tgz; status=\$?; rm -f /tmp/lekhak-setup.sh; exit \$status"
echo "Sent $BRANCH at ${COMMIT:0:7}."
