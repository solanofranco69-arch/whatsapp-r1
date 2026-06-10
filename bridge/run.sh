#!/usr/bin/env bash
# One-command runner for the WhatsApp R1 bridge.
# Usage:  ./run.sh           (docker, recommended)
#         ./run.sh local     (node directly; needs Node 20+ and ffmpeg on PATH)
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example — set BRIDGE_TOKEN before exposing this service."
fi

mode="${1:-docker}"
if [ "$mode" = "local" ]; then
  command -v node >/dev/null || { echo "Node 20+ required"; exit 1; }
  command -v ffmpeg >/dev/null || echo "WARNING: ffmpeg not found on PATH (voice notes will fail)."
  npm install
  exec npm start
else
  docker compose up --build
fi
