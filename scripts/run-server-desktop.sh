#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

find_electron() {
  if [ -n "${SYNC_ELECTRON:-}" ] && [ -x "$SYNC_ELECTRON" ]; then
    echo "$SYNC_ELECTRON"
    return 0
  fi
  if command -v electron >/dev/null 2>&1; then
    command -v electron
    return 0
  fi
  local best=""
  for cand in /usr/lib/electron*/electron; do
    if [ -x "$cand" ]; then
      best="$cand"
    fi
  done
  if [ -n "$best" ]; then
    echo "$best"
    return 0
  fi
  return 1
}

if [ -f "$APP_DIR/electron/main.js" ] && ELECTRON_BIN="$(find_electron)"; then
  exec "$ELECTRON_BIN" --class=lifeledger-server --name=lifeledger-server "$APP_DIR/electron" "$@"
fi

# Fallback: start server locally (if not running) and open in Chromium/Brave app mode or default browser
echo "System Electron not found — falling back to browser standalone app window."
URL="${SYNC_DESKTOP_URL:-http://127.0.0.1:${SYNC_PORT:-8750}}"
if command -v chromium >/dev/null 2>&1; then
  chromium --app="$URL" >/dev/null 2>&1 &
elif command -v google-chrome >/dev/null 2>&1; then
  google-chrome --app="$URL" >/dev/null 2>&1 &
elif command -v brave >/dev/null 2>&1; then
  brave --app="$URL" >/dev/null 2>&1 &
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1 &
fi
exec "$APP_DIR/run-server.sh"
