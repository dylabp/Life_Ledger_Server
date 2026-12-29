#!/usr/bin/env bash
set -euo pipefail

# Builds native CachyOS / Arch Linux package: dist/LifeLedger-Server-CachyOS-Arch-x86_64.pkg.tar.zst
# Install with: sudo pacman -U dist/LifeLedger-Server-CachyOS-Arch-x86_64.pkg.tar.zst

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
VER="$(python3 -c "import re,pathlib; m=re.search(r'^SERVER_VERSION\s*=\s*\"([^\"]+)\"', pathlib.Path('$ROOT_DIR/sync_server/db.py').read_text(), re.M); print(m.group(1) if m else '6.0.119')")"
PKGVER="${VER//-/_}"
STAGE="$ROOT_DIR/dist/arch-stage"
OUT="$ROOT_DIR/dist/LifeLedger-Server-CachyOS-Arch-x86_64.pkg.tar.zst"

rm -rf "$STAGE"
mkdir -p "$STAGE/opt/lifeledger-server" "$STAGE/usr/bin" "$STAGE/usr/share/applications" "$STAGE/usr/share/icons/hicolor/256x256/apps" "$STAGE/usr/share/icons/hicolor/scalable/apps"

python3 - "$ROOT_DIR" "$STAGE/opt/lifeledger-server" <<'PY'
import shutil, sys
from pathlib import Path
src, dst = Path(sys.argv[1]), Path(sys.argv[2])
skip_top = {"data", ".git", ".github", "dist", "build", "__pycache__", "lifeledger-server-portable.zip", ".env", "electron-runtime"}
for p in src.rglob("*"):
    rel = p.relative_to(src)
    if not rel.parts or rel.parts[0] in skip_top or "__pycache__" in rel.parts:
        continue
    if p.suffix in (".pyc", ".db", ".db-wal", ".db-shm", ".log", ".AppImage", ".deb", ".zst"):
        continue
    out = dst / rel
    if p.is_dir(): out.mkdir(parents=True, exist_ok=True)
    else:
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, out)
PY

cat >"$STAGE/usr/bin/lifeledger-server" <<'EOF'
#!/usr/bin/env bash
export SYNC_SERVER_DATA_DIR="${SYNC_SERVER_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/lifeledger-server/data}"
mkdir -p "$SYNC_SERVER_DATA_DIR"
exec /opt/lifeledger-server/scripts/run-server-desktop.sh "$@"
EOF
chmod +x "$STAGE/usr/bin/lifeledger-server" "$STAGE/opt/lifeledger-server/scripts/run-server-desktop.sh" "$STAGE/opt/lifeledger-server/run-server.sh"

cat >"$STAGE/usr/share/applications/lifeledger-server.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=LifeLedger Server
Comment=Self-Hosted Zero-Knowledge Sync Server & Admin Console
Exec=/usr/bin/lifeledger-server
Icon=lifeledger-server
StartupWMClass=lifeledger-server
StartupNotify=true
X-KDE-StartupNotify=true
Terminal=false
Categories=Network;Utility;
EOF

cp "$ROOT_DIR/electron/icon.png" "$STAGE/usr/share/icons/hicolor/256x256/apps/lifeledger-server.png"
cp "$ROOT_DIR/electron/icon.svg" "$STAGE/usr/share/icons/hicolor/scalable/apps/lifeledger-server.svg"

SIZE="$(du -sb "$STAGE" | awk '{print $1}')"
BUILD_DATE="$(date +%s)"

cat >"$STAGE/.PKGINFO" <<EOF
pkgname = lifeledger-server
pkgbase = lifeledger-server
pkgver = ${PKGVER}-1
pkgdesc = LifeLedger Zero-Knowledge Sync Server & Desktop Admin Console
url = https://github.com/dylabp/Life_Ledger_Server
builddate = ${BUILD_DATE}
packager = LifeLedger <local@localhost>
size = ${SIZE}
arch = x86_64
license = MIT
depend = python
optdepend = electron: standalone native desktop window
EOF

mkdir -p "$ROOT_DIR/dist"
(cd "$STAGE" && tar --sort=name --owner=0 --group=0 -cf - .PKGINFO opt usr | zstd -q -f -o "$OUT")
rm -rf "$STAGE"
echo "Built Arch/CachyOS package: $OUT"
