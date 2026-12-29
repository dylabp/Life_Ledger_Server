#!/usr/bin/env bash
set -euo pipefail

# Creates an application menu shortcut (.desktop) for LifeLedger Server Desktop (Electron wrapper)
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DESK_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$DESK_DIR"
cat >"$DESK_DIR/lifeledger-server.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=LifeLedger Server
Comment=Admin Console for LifeLedger Sync Server (Local or Live Website)
Exec=$APP_DIR/scripts/run-server-desktop.sh
Icon=$APP_DIR/electron/icon.png
StartupWMClass=lifeledger-server
Terminal=false
Categories=Network;Utility;
EOF
chmod +x "$APP_DIR/scripts/run-server-desktop.sh"
echo "Installed menu shortcut: $DESK_DIR/lifeledger-server.desktop"
