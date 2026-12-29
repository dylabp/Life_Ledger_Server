#!/usr/bin/env python3
"""Print GitHub release notes (markdown) for the current version, taken from the in-app changelog.

    python installers/release_notes.py backend/changelog.py CHANGELOG 12.21.11 app
    python installers/release_notes.py sync_server/changelog.py SERVER_CHANGELOG 10.21.11 server

Stdlib only. If the version has no changelog entry it still prints the download guide.
"""
from __future__ import annotations

import runpy
import sys

APP_DOWNLOADS = """
### Which file do I download?

| You use | Download | Notes |
|---|---|---|
| **Windows** (easiest) | `LifeLedger-Setup.exe` | Installs for you only (no admin). Run it again later to **repair** or uninstall. |
| **Windows** (no install) | `LifeLedger-Windows-portable.zip` | Unzip anywhere, double-click `run.bat`. |
| **Ubuntu / Debian** | `LifeLedger-Ubuntu-amd64.deb` or `LifeLedger-x86_64.AppImage` | AppImage: `chmod +x` it and double-click. |
| **Arch / CachyOS / Manjaro** | `LifeLedger-x86_64.AppImage` or `LifeLedger-CachyOS-Arch-x86_64.pkg.tar.zst` | `sudo pacman -U` for the package. |
| **macOS** | `LifeLedger-macOS-arm64.dmg` (Apple silicon) / `-x64.dmg` (Intel) | Unsigned: right-click, Open the first time. |
| **Anything else** | `lifeledger-portable.zip` | Needs Python 3.10+. Run `run.sh` or `run.bat`. |

Your data lives in the `data` folder (or `~/.local/share/lifeledger/data` for the AppImage) and is never touched by an update, repair or uninstall.
"""

SERVER_DOWNLOADS = """
### Which file do I download?

| You use | Download | Notes |
|---|---|---|
| **Windows** (easiest) | `LifeLedger-Server-Setup.exe` | Installs for you only (no admin). Run it again later to **repair** or uninstall. |
| **Windows** (no install) | `lifeledger-server-windows.zip` | Unzip, double-click `run-server.bat`. |
| **Linux server** | `lifeledger-server-linux.tar.gz` | `./run-server.sh` (see the README for systemd and Docker). |
| **Ubuntu / Debian desktop** | `LifeLedger-Server-Ubuntu-amd64.deb` or the AppImage | |
| **Arch / CachyOS** | `LifeLedger-Server-x86_64.AppImage` or the `.pkg.tar.zst` | |
| **Docker** | `ghcr.io/<owner>/life_ledger_server:latest` | |
| **Anything else** | `lifeledger-server-portable.zip` | Needs Python 3.10+. |

Your data is never touched by an update, repair or uninstall.
"""


def main() -> None:
    path, name, version, kind = sys.argv[1:5]
    entries = runpy.run_path(path).get(name, [])
    entry = next((e for e in entries if e.get("version") == version), None)
    out: list[str] = []
    if entry:
        title = str(entry.get("title", "")).split("—", 1)[-1].strip()
        out.append(f"## {title or 'v' + version}")
        out.append("")
        for h in entry.get("highlights", []):
            out.append(f"- {h}")
    out.append(SERVER_DOWNLOADS if kind == "server" else APP_DOWNLOADS)
    sys.stdout.write("\n".join(out).rstrip() + "\n")


if __name__ == "__main__":
    main()
