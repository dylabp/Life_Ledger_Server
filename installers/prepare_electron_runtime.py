#!/usr/bin/env python3
"""Turn an extracted Electron win32 folder into LifeLedger-Server.exe + loader (CI / installer build).

    python installers/prepare_electron_runtime.py electron-runtime --version 10.21.12

Why: Windows pins whatever program owns the window. A generic electron.exe gets pinned as "Electron";
a program named LifeLedger-Server.exe that needs no arguments gets pinned (and reopened) correctly.
The loader in resources/app just requires ../../../electron/main.js, so code updates apply without a rebuild.
Stdlib only. (Same idea as the desktop app's installers/prepare_electron_runtime.py.)
"""
from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

EXE_NAME = "LifeLedger-Server.exe"
PRODUCT = "LifeLedger Server"

SHIM = r"""// LifeLedger Server loader: starts electron/main.js (found by walking up from here).
const path = require("path");
const fs = require("fs");
let dir = __dirname;
let target = null;
for (let i = 0; i < 6; i++) {
  const cand = path.join(dir, "electron", "main.js");
  if (fs.existsSync(cand)) { target = cand; break; }
  const up = path.dirname(dir);
  if (up === dir) break;
  dir = up;
}
if (target) {
  require(target);
} else {
  const { app, dialog } = require("electron");
  app.whenReady().then(() => {
    dialog.showErrorBox("LifeLedger Server", "Could not find the LifeLedger Server files next to this program.\n\nRun the LifeLedger Server installer again and choose Repair.");
    app.quit();
  });
}
"""


def prepare(runtime_dir: Path, version: str) -> Path:
    src = runtime_dir / "electron.exe"
    dst = runtime_dir / EXE_NAME
    if not dst.is_file():
        if not src.is_file():
            raise SystemExit(f"No electron.exe in {runtime_dir}")
        shutil.move(str(src), str(dst))
    res = runtime_dir / "resources"
    res.mkdir(parents=True, exist_ok=True)
    da = res / "default_app.asar"
    if da.exists():
        da.unlink()
    app_dir = res / "app"
    app_dir.mkdir(parents=True, exist_ok=True)
    pkg = {"name": "lifeledger-server", "productName": PRODUCT, "version": version, "main": "index.js", "private": True}
    (app_dir / "package.json").write_text(json.dumps(pkg, indent=2) + "\n", encoding="utf-8")
    (app_dir / "index.js").write_text(SHIM, encoding="utf-8")
    return dst


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("runtime_dir")
    ap.add_argument("--version", default="0.0.0")
    a = ap.parse_args()
    print(f"Prepared {prepare(Path(a.runtime_dir), a.version)}")


if __name__ == "__main__":
    main()
