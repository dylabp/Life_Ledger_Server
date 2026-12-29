#!/usr/bin/env bash
# Build native macOS .app + .dmg + .zip for LifeLedger Server (Apple Silicon arm64 or Intel x64).
# Usage: MAC_ARCH=arm64 ./installers/build_macos_dmg.sh   (or MAC_ARCH=x64)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="LifeLedger Server"
BIN_NAME="LifeLedgerServer"
BUNDLE_ID="com.lifeledger.server"
ELECTRON_VER="${ELECTRON_VER:-v44.13.3}"
MAC_ARCH="${MAC_ARCH:-$(uname -m)}"
if [[ "$MAC_ARCH" == "x86_64" ]]; then MAC_ARCH="x64"; fi
VER="$(python3 -c 'import re, pathlib; m = re.search(r"^SERVER_VERSION\s*=\s*\"([^\"]+)\"", pathlib.Path("'"$ROOT_DIR"'/sync_server/db.py").read_text(), re.M); print(m.group(1) if m else "6.0.0")')"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
OUT_DIR="${OUT_DIR:-$ROOT_DIR/dist}"
mkdir -p "$OUT_DIR"

ELECTRON_DIR="${ELECTRON_DIST_DIR:-}"
if [[ -z "$ELECTRON_DIR" ]]; then
  ZIP_PATH="$WORK/electron-mac.zip"
  URL="https://github.com/electron/electron/releases/download/${ELECTRON_VER}/electron-${ELECTRON_VER}-darwin-${MAC_ARCH}.zip"
  echo "Downloading $URL ..."
  curl -fSL -o "$ZIP_PATH" "$URL"
  ELECTRON_DIR="$WORK/electron-dist"
  mkdir -p "$ELECTRON_DIR"
  ditto -x -k "$ZIP_PATH" "$ELECTRON_DIR"
fi

APP_BUNDLE="$WORK/${APP_NAME}.app"
cp -R "$ELECTRON_DIR/Electron.app" "$APP_BUNDLE"
APP_RES="$APP_BUNDLE/Contents/Resources/app"
mkdir -p "$APP_RES"

python3 "$ROOT_DIR/package_clean.py"
ZIP_CLEAN="$ROOT_DIR/lifeledger-server-portable.zip"
STAGE="$WORK/stage"
mkdir -p "$STAGE"
python3 -c 'import zipfile, sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$ZIP_CLEAN" "$STAGE"
SRC_DIR="$(find "$STAGE" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
cp -R "$SRC_DIR/." "$APP_RES/"
cp "$ROOT_DIR/electron/package.json" "$APP_RES/package.json"
python3 -c '
import json, pathlib
p = pathlib.Path(r"'"$APP_RES"'/package.json")
obj = json.loads(p.read_text())
obj["main"] = "electron/main.js"
obj["version"] = "'"$VER"'"
p.write_text(json.dumps(obj, indent=2) + "\n")
'

ICON_SRC="$ROOT_DIR/electron/icon.png"
if [[ -f "$ICON_SRC" ]] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET="$WORK/AppIcon.iconset"
  mkdir -p "$ICONSET"
  for SZ in 16 32 128 256 512; do
    sips -z "$SZ" "$SZ" "$ICON_SRC" --out "$ICONSET/icon_${SZ}x${SZ}.png" >/dev/null
    SZ2=$((SZ * 2))
    sips -z "$SZ2" "$SZ2" "$ICON_SRC" --out "$ICONSET/icon_${SZ}x${SZ}@2x.png" >/dev/null
  done
  iconutil -c icns "$ICONSET" -o "$APP_BUNDLE/Contents/Resources/AppIcon.icns" || true
fi

PLIST="$APP_BUNDLE/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName $APP_NAME" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string $APP_NAME" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleName $APP_NAME" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $BUNDLE_ID" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VER" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $VER" "$PLIST"
if [[ -f "$APP_BUNDLE/Contents/Resources/AppIcon.icns" ]]; then
  /usr/libexec/PlistBuddy -c "Set :CFBundleIconFile AppIcon.icns" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleIconFile string AppIcon.icns" "$PLIST"
fi

mv "$APP_BUNDLE/Contents/MacOS/Electron" "$APP_BUNDLE/Contents/MacOS/$BIN_NAME"
/usr/libexec/PlistBuddy -c "Set :CFBundleExecutable $BIN_NAME" "$PLIST"
codesign --force --deep --sign - "$APP_BUNDLE" 2>/dev/null || true

DMG_STAGE="$WORK/dmg-root"
mkdir -p "$DMG_STAGE"
cp -R "$APP_BUNDLE" "$DMG_STAGE/"
ln -s /Applications "$DMG_STAGE/Applications"

OUT_DMG="$OUT_DIR/LifeLedger-Server-macOS-${MAC_ARCH}.dmg"
OUT_ZIP="$OUT_DIR/LifeLedger-Server-macOS-${MAC_ARCH}.zip"
rm -f "$OUT_DMG" "$OUT_ZIP"
hdiutil create -volname "$APP_NAME" -srcfolder "$DMG_STAGE" -ov -format UDZO "$OUT_DMG"
ditto -c -k --sequesterRsrc --keepParent "$APP_BUNDLE" "$OUT_ZIP"
ls -lh "$OUT_DMG" "$OUT_ZIP"
