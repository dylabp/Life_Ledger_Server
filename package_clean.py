#!/usr/bin/env python3
"""Create a clean shareable ZIP package of Life_Ledger_Server (excludes data/ and .env)."""

from __future__ import annotations

import stat
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT_ZIP = ROOT / "lifeledger-server-portable.zip"
SKIP_DIRS = {"data", "__pycache__", ".git", ".github", "dist", "build"}
SKIP_FILES = {".env"}
SKIP_SUFFIXES = (".pyc", ".pyo", ".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".log")
EXEC_FILES = {"run-server.sh", "run-server-desktop.sh", "install-server.sh", "install-server-desktop.sh", "setup-admin.sh", "package_clean.py"}


def main() -> None:
    count = 0
    with zipfile.ZipFile(OUT_ZIP, "w", zipfile.ZIP_DEFLATED) as zf:
        for p in sorted(ROOT.rglob("*")):
            if p.is_dir() or p == OUT_ZIP:
                continue
            rel = p.relative_to(ROOT)
            if any(part in SKIP_DIRS for part in rel.parts):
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
    print(f"Created clean server package: {OUT_ZIP} ({count} files)")
    print("Your data/ directory and .env were NOT included.")


if __name__ == "__main__":
    main()
