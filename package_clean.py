#!/usr/bin/env python3
"""Create a clean shareable ZIP package of Life_Ledger_Server (excludes data/ and .env)."""

from __future__ import annotations

import argparse
import stat
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT_ZIP = ROOT / "lifeledger-server-portable.zip"
SKIP_DIRS = {"data", "__pycache__", ".git", ".github", "dist", "build", "electron-runtime"}
SKIP_FILES = {".env"}
SKIP_SUFFIXES = (".pyc", ".pyo", ".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".log")
EXEC_FILES = {"run-server.sh", "run-server-desktop.sh", "install-server.sh", "install-server-desktop.sh", "setup-admin.sh", "package_clean.py", "build_appimage.sh", "build_deb.sh", "build_arch_pkg.sh", "build_macos_dmg.sh"}


def main() -> None:
    ap = argparse.ArgumentParser(description="Build the clean portable server zip (never includes data/ or .env).")
    ap.add_argument("--runtime", help="folder to add as electron-runtime/ (a prepared Windows runtime with LifeLedger-Server.exe)")
    ap.add_argument("--out", help="output zip name (default lifeledger-server-portable.zip)")
    args = ap.parse_args()
    out_zip = (ROOT / args.out) if args.out else OUT_ZIP
    runtime = Path(args.runtime).resolve() if args.runtime else None
    count = 0
    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        if runtime and runtime.is_dir():
            for p in sorted(runtime.rglob("*")):
                if p.is_dir():
                    continue
                arcname = str(Path("lifeledger-sync-server") / "electron-runtime" / p.relative_to(runtime))
                zi = zipfile.ZipInfo.from_file(p, arcname=arcname)
                zi.compress_type = zipfile.ZIP_DEFLATED
                zf.writestr(zi, p.read_bytes())
                count += 1
        for p in sorted(ROOT.rglob("*")):
            if p.is_dir() or p == out_zip or p.suffix == ".zip":
                continue
            rel = p.relative_to(ROOT)
            if any(part in SKIP_DIRS for part in rel.parts) or rel.parts[0] == "plugins":  # private plugins folder (top level only; docs/plugins/ examples ship)
                continue
            if rel.name in SKIP_FILES or p.suffix.lower() in SKIP_SUFFIXES:
                continue
            arcname = str(Path("lifeledger-sync-server") / rel)
            zi = zipfile.ZipInfo.from_file(p, arcname=arcname)
            zi.compress_type = zipfile.ZIP_DEFLATED
            mode = p.stat().st_mode
            if rel.name in EXEC_FILES:
                mode |= stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH
            zi.external_attr = (mode & 0xFFFF) << 16
            zf.writestr(zi, p.read_bytes())
            count += 1
    print(f"Created clean server package: {out_zip} ({count} files)")
    print("Your data/ directory and .env were NOT included.")


if __name__ == "__main__":
    main()
