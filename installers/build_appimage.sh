#!/usr/bin/env bash
set -euo pipefail

# Builds a self-contained Linux AppImage for LifeLedger Sync Server
# Usage: ./installers/build_appimage.sh

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
APPDIR="$DIST_DIR/LifeLedgerServer.AppDir"
OUT_APPIMAGE="${OUT_APPIMAGE:-$DIST_DIR/LifeLedger-Server-x86_64.AppImage}"

rm -rf "$APPDIR"
mkdir -p "$APPDIR/usr/lib/lifeledger-server" "$APPDIR/usr/share/icons/hicolor/256x256/apps" "$APPDIR/usr/share/icons/hicolor/scalable/apps"

python3 - "$ROOT_DIR" "$APPDIR/usr/lib/lifeledger-server" <<'PY'
import shutil, sys
from pathlib import Path

src = Path(sys.argv[1])
dst = Path(sys.argv[2])
skip_top = {"data", ".git", ".github", "dist", "build", "__pycache__", "lifeledger-server-portable.zip", ".env", "electron-runtime"}

for p in src.rglob("*"):
    rel = p.relative_to(src)
    if not rel.parts:
        continue
    if rel.parts[0] in skip_top or "__pycache__" in rel.parts:
        continue
    if p.suffix in (".pyc", ".db", ".db-wal", ".db-shm", ".log", ".AppImage", ".deb", ".zst"):
        continue
    out = dst / rel
    if p.is_dir():
        out.mkdir(parents=True, exist_ok=True)
    else:
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, out)
PY

ELECTRON_SRC="${ELECTRON_DIST_DIR:-}"
if [ -z "$ELECTRON_SRC" ]; then
  for cand in /usr/lib/electron*; do
    if [ -x "$cand/electron" ]; then
      ELECTRON_SRC="$cand"
    fi
  done
fi
if [ -n "$ELECTRON_SRC" ] && [ -d "$ELECTRON_SRC" ]; then
  echo "Bundling Electron runtime from: $ELECTRON_SRC"
  mkdir -p "$APPDIR/usr/lib/electron"
  cp -a "$ELECTRON_SRC/." "$APPDIR/usr/lib/electron/"
  chmod +x "$APPDIR/usr/lib/electron/electron"
else
  echo "Note: No Electron runtime directory found; AppRun will use system electron or python3."
fi

cat >"$APPDIR/AppRun" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
HERE="$(dirname "$(readlink -f "$0")")"
APP_ROOT="$HERE/usr/lib/lifeledger-server"
export SYNC_SERVER_DATA_DIR="${SYNC_SERVER_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/lifeledger-server/data}"
export LIFELEDGER_APPIMAGE="1"
mkdir -p "$SYNC_SERVER_DATA_DIR"

if [ -x "$HERE/usr/lib/electron/electron" ]; then
  exec "$HERE/usr/lib/electron/electron" --no-sandbox --class=lifeledger-server --name=lifeledger-server "$APP_ROOT/electron" "$@"
fi
if command -v electron >/dev/null 2>&1; then
  exec electron --class=lifeledger-server --name=lifeledger-server "$APP_ROOT/electron" "$@"
fi
exec bash "$APP_ROOT/run-server.sh" "$@"
EOF
chmod +x "$APPDIR/AppRun"

cat >"$APPDIR/lifeledger-server.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=LifeLedger Server
Comment=Self-Hosted Zero-Knowledge Sync Server & Admin Console
Exec=AppRun
Icon=lifeledger-server
StartupWMClass=lifeledger-server
StartupNotify=true
X-KDE-StartupNotify=true
Terminal=false
Categories=Network;Utility;
EOF

if [ -f "$ROOT_DIR/electron/icon.png" ]; then
  cp "$ROOT_DIR/electron/icon.png" "$APPDIR/lifeledger-server.png"
  cp "$ROOT_DIR/electron/icon.png" "$APPDIR/usr/share/icons/hicolor/256x256/apps/lifeledger-server.png"
  ln -sf lifeledger-server.png "$APPDIR/.DirIcon"
fi
if [ -f "$ROOT_DIR/electron/icon.svg" ]; then
  cp "$ROOT_DIR/electron/icon.svg" "$APPDIR/usr/share/icons/hicolor/scalable/apps/lifeledger-server.svg"
fi

APPIMAGETOOL="${APPIMAGETOOL:-$(command -v appimagetool || true)}"
if [ -z "$APPIMAGETOOL" ]; then
  echo "AppDir staged at $APPDIR (install appimagetool to pack .AppImage)"
  exit 1
fi

mkdir -p "$DIST_DIR"
ARCH=x86_64 "$APPIMAGETOOL" --no-appstream "$APPDIR" "$OUT_APPIMAGE"
chmod +x "$OUT_APPIMAGE"
echo "Built AppImage: $OUT_APPIMAGE"
