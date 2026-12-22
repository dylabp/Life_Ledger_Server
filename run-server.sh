#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

export SYNC_SERVER_DATA_DIR="${SYNC_SERVER_DATA_DIR:-$(pwd)/data}"
mkdir -p "$SYNC_SERVER_DATA_DIR"

exec python3 -m sync_server.app "$@"
