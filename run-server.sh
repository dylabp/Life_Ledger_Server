#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

if [ ! -x ".venv/bin/python" ] && ! command -v python3 >/dev/null 2>&1; then
  if [ -x "./scripts/install-server.sh" ]; then
    echo "Python 3 missing — running scripts/install-server.sh..."
    ./scripts/install-server.sh
  else
    echo "ERROR: python3 not found. Run scripts/install-server.sh first." >&2
    exit 1
  fi
fi

PY_BIN="python3"
if [ -x ".venv/bin/python" ]; then
  PY_BIN=".venv/bin/python"
fi

export SYNC_SERVER_DATA_DIR="${SYNC_SERVER_DATA_DIR:-$(pwd)/data}"
mkdir -p "$SYNC_SERVER_DATA_DIR"

exec "$PY_BIN" -m sync_server.app "$@"
