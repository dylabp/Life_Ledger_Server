"""Runtime dependency inspection & post-install setup for LifeLedger Sync Server.

Checks Python 3, pip/venv, Git CLI, and optional `pywebpush` (closed-app iOS push).
Allows installing missing components directly from Admin Console Settings even
after initial installation.
"""

from __future__ import annotations

import importlib
import importlib.metadata
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
REQUIREMENTS_FILE = PROJECT_ROOT / "requirements.txt"


def _detect_pkg_manager() -> str:
    if os.name == "nt":
        return "winget" if shutil.which("winget") else ""
    for pm in ("apt-get", "pacman", "dnf", "yum", "zypper", "apk", "brew"):
        if shutil.which(pm):
            return pm
    return ""


def _run(cmd: list[str], timeout: int = 120) -> subprocess.CompletedProcess[str]:
    kw: dict[str, Any] = {"capture_output": True, "text": True, "timeout": timeout}
    if os.name == "nt":
        kw["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
    return subprocess.run(cmd, **kw)


def _find_git_bin() -> str | None:
    found = shutil.which("git")
    if found:
        return found
    if os.name == "nt":
        for p in (
            r"C:\Program Files\Git\cmd\git.exe",
            r"C:\Program Files\Git\bin\git.exe",
            r"C:\Program Files (x86)\Git\cmd\git.exe",
            os.path.expandvars(r"%LOCALAPPDATA%\Programs\Git\cmd\git.exe"),
        ):
            if p and os.path.isfile(p):
                return p
    return None


def _short_err(res: subprocess.CompletedProcess[str], fallback: str) -> str:
    raw = (res.stderr or res.stdout or fallback).strip()
    lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    return " | ".join(lines[:3])[:280] if lines else fallback


def _git_install_hint(pm: str) -> str:
    if os.name == "nt":
        return "winget install -e --id Git.Git"
    return {
        "apt-get": "sudo apt-get update && sudo apt-get install -y git",
        "pacman": "sudo pacman -S --noconfirm git",
        "dnf": "sudo dnf install -y git",
        "yum": "sudo yum install -y git",
        "zypper": "sudo zypper install -y git",
        "apk": "sudo apk add git",
        "brew": "brew install git",
    }.get(pm, "Install git via your OS package manager or https://git-scm.com")


def _in_venv() -> bool:
    return bool(getattr(sys, "base_prefix", sys.prefix) != sys.prefix)


def _venv_python() -> Path:
    if os.name == "nt":
        return PROJECT_ROOT / ".venv" / "Scripts" / "python.exe"
    return PROJECT_ROOT / ".venv" / "bin" / "python"


def _check_pip() -> tuple[bool, str]:
    try:
        res = _run([sys.executable, "-m", "pip", "--version"], timeout=10)
        if res.returncode == 0:
            first = (res.stdout or "").strip().splitlines()[0] if (res.stdout or "").strip() else "pip ok"
            parts = first.split()
            ver = parts[1] if len(parts) > 1 else first
            return True, ver
    except Exception:
        pass
    return False, ""


def _check_pywebpush() -> tuple[bool, str, str]:
    try:
        import pywebpush  # type: ignore  # noqa: F401
        import py_vapid  # type: ignore  # noqa: F401
        import cryptography  # type: ignore  # noqa: F401

        try:
            ver = importlib.metadata.version("pywebpush")
        except Exception:
            ver = "installed"
        return True, ver, ""
    except Exception as exc:
        return False, "", str(exc)[:180]


def get_dependency_status() -> dict[str, Any]:
    pm = _detect_pkg_manager()
    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    py_ok = sys.version_info >= (3, 10)
    in_venv = _in_venv()
    venv_py = _venv_python()
    has_venv_mod = False
    try:
        import venv  # noqa: F401

        has_venv_mod = True
    except Exception:
        pass

    pip_ok, pip_ver = _check_pip()
    git_bin = _find_git_bin()
    git_ver = ""
    if git_bin:
        try:
            gres = _run([git_bin, "--version"], timeout=8)
            if gres.returncode == 0:
                git_ver = (gres.stdout or "").strip().replace("git version ", "")
        except Exception:
            git_ver = "installed"

    wp_ok, wp_ver, wp_err = _check_pywebpush()

    items = [
        {
            "id": "python",
            "label": "Python 3 Runtime",
            "required": True,
            "installed": py_ok,
            "version": py_ver,
            "detail": f"{sys.executable}" + (" (inside .venv)" if in_venv else ""),
            "can_install": False,
            "install_cmd": "winget install -e --id Python.Python.3.12" if os.name == "nt" else "Install Python 3.10+ via OS package manager",
        },
        {
            "id": "pip",
            "label": "pip (Python Package Installer)",
            "required": False,
            "installed": pip_ok,
            "version": pip_ver,
            "detail": ("venv module ready" if has_venv_mod else "venv module missing (python3-venv)"),
            "can_install": not pip_ok,
            "install_cmd": f"{sys.executable} -m ensurepip --upgrade",
        },
        {
            "id": "git",
            "label": "Git CLI (Branch Updater & Rollback)",
            "required": False,
            "installed": bool(git_bin),
            "version": git_ver,
            "detail": git_bin or "Not found in PATH",
            "can_install": not bool(git_bin),
            "install_cmd": _git_install_hint(pm),
        },
        {
            "id": "pywebpush",
            "label": "pywebpush (Closed-App iOS Web Push)",
            "required": False,
            "installed": wp_ok,
            "version": wp_ver,
            "detail": "Ready for APNs/FCM VAPID push" if wp_ok else (wp_err or "Not installed in active Python environment"),
            "can_install": not wp_ok,
            "install_cmd": f"{sys.executable} -m pip install -r requirements.txt",
        },
    ]

    missing = [it["id"] for it in items if not it["installed"]]
    return {
        "ok": True,
        "platform": sys.platform,
        "is_windows": os.name == "nt",
        "pkg_manager": pm,
        "in_venv": in_venv,
        "venv_exists": venv_py.is_file(),
        "items": items,
        "missing": missing,
        "all_ready": len(missing) == 0,
    }


def _install_pip() -> dict[str, Any]:
    ok, ver = _check_pip()
    if ok:
        return {"ok": True, "target": "pip", "message": f"pip {ver} is already installed."}
    try:
        res = _run([sys.executable, "-m", "ensurepip", "--upgrade"], timeout=90)
        if res.returncode == 0:
            ok2, ver2 = _check_pip()
            if ok2:
                return {"ok": True, "target": "pip", "message": f"pip {ver2} installed!"}
        return {"ok": False, "target": "pip", "message": _short_err(res, "Could not install pip automatically. Run 'scripts/install-server.sh' or install python3-pip.")}
    except Exception as exc:
        return {"ok": False, "target": "pip", "message": f"pip install failed: {exc}"}


def _install_git() -> dict[str, Any]:
    existing = _find_git_bin()
    if existing:
        return {"ok": True, "target": "git", "message": f"Git CLI is already installed ({existing})."}
    pm = _detect_pkg_manager()
    if os.name == "nt":
        if pm != "winget":
            return {"ok": False, "target": "git", "message": "winget not found. Download Git from https://git-scm.com/download/win or run scripts\\install-server.bat."}
        try:
            res = _run([pm, "install", "--id", "Git.Git", "-e", "--source", "winget", "--accept-package-agreements", "--accept-source-agreements", "--silent"], timeout=240)
            found = _find_git_bin()
            if found:
                return {"ok": True, "target": "git", "message": f"Git CLI installed at {found}!"}
            return {"ok": False, "target": "git", "message": _short_err(res, "winget finished but git.exe wasn't detected yet. Restart the server.")}
        except Exception as exc:
            return {"ok": False, "target": "git", "message": f"Could not run winget: {exc}"}

    # POSIX: only attempt unattended install if root or passwordless sudo is available
    is_root = hasattr(os, "geteuid") and os.geteuid() == 0
    prefix: list[str] = []
    if not is_root:
        if pm == "brew":
            prefix = []
        elif shutil.which("sudo"):
            try:
                ck = _run(["sudo", "-n", "true"], timeout=5)
                if ck.returncode == 0:
                    prefix = ["sudo", "-n"]
                else:
                    return {"ok": False, "target": "git", "manual_cmd": _git_install_hint(pm), "message": f"Needs admin password to install Git CLI. Run in terminal: {_git_install_hint(pm)}"}
            except Exception:
                return {"ok": False, "target": "git", "manual_cmd": _git_install_hint(pm), "message": f"Run in terminal: {_git_install_hint(pm)}"}
        else:
            return {"ok": False, "target": "git", "manual_cmd": _git_install_hint(pm), "message": f"Run in terminal: {_git_install_hint(pm)}"}

    cmds = {
        "apt-get": [prefix + ["apt-get", "update", "-y"], prefix + ["apt-get", "install", "-y", "git"]],
        "pacman": [prefix + ["pacman", "-Sy", "--noconfirm", "git"]],
        "dnf": [prefix + ["dnf", "install", "-y", "git"]],
        "yum": [prefix + ["yum", "install", "-y", "git"]],
        "zypper": [prefix + ["zypper", "--non-interactive", "install", "git"]],
        "apk": [prefix + ["apk", "add", "--no-cache", "git"]],
        "brew": [["brew", "install", "git"]],
    }.get(pm)
    if not cmds:
        return {"ok": False, "target": "git", "manual_cmd": _git_install_hint(pm), "message": "No supported package manager detected. Install Git manually."}
    try:
        for cmd in cmds:
            res = _run(cmd, timeout=180)
            if res.returncode != 0:
                return {"ok": False, "target": "git", "manual_cmd": _git_install_hint(pm), "message": _short_err(res, "Package install failed.")}
    except Exception as exc:
        return {"ok": False, "target": "git", "manual_cmd": _git_install_hint(pm), "message": str(exc)}
    found = _find_git_bin()
    return {"ok": bool(found), "target": "git", "message": f"Git CLI installed at {found}!" if found else "Git install ran; click Recheck or restart."}


def _install_pywebpush() -> dict[str, Any]:
    wp_ok, wp_ver, _ = _check_pywebpush()
    if wp_ok:
        return {"ok": True, "target": "pywebpush", "message": f"pywebpush {wp_ver} is already installed and ready!"}
    pip_ok, _ = _check_pip()
    if not pip_ok:
        pr = _install_pip()
        if not pr.get("ok"):
            return {"ok": False, "target": "pywebpush", "message": "pip is required first. " + pr.get("message", "")}
    args = [sys.executable, "-m", "pip", "install"]
    if not _in_venv():
        args.append("--user")
    if REQUIREMENTS_FILE.is_file():
        args.extend(["-r", str(REQUIREMENTS_FILE)])
    else:
        args.append("pywebpush>=2.0.0")
    try:
        res = _run(args, timeout=240)
        if res.returncode != 0 and "--user" in args and "externally-managed-environment" in ((res.stderr or "") + (res.stdout or "")):
            return {
                "ok": False,
                "target": "pywebpush",
                "manual_cmd": "scripts/install-server.sh",
                "message": "System Python is externally managed (PEP 668). Run scripts/install-server.sh once to create .venv and install pywebpush, then restart.",
            }
        if res.returncode != 0:
            return {"ok": False, "target": "pywebpush", "message": _short_err(res, "pip install pywebpush failed.")}
    except Exception as exc:
        return {"ok": False, "target": "pywebpush", "message": f"pip install failed: {exc}"}

    # Reload sync_server.webpush so closed-app push activates right away without restart if possible
    restart_needed = False
    try:
        importlib.invalidate_caches()
        wp_mod = sys.modules.get("sync_server.webpush")
        if wp_mod is not None:
            importlib.reload(wp_mod)
    except Exception:
        restart_needed = True

    wp_ok2, wp_ver2, _ = _check_pywebpush()
    if wp_ok2:
        msg = f"pywebpush {wp_ver2} installed! Closed-app iOS Web Push is now LIVE."
        if restart_needed:
            msg += " Restart the server once to finish activating."
        return {"ok": True, "target": "pywebpush", "restart_needed": restart_needed, "message": msg}
    return {
        "ok": True,
        "target": "pywebpush",
        "restart_needed": True,
        "message": "pywebpush installed! Click Restart Server once so Python loads the new package.",
    }


def install_dependency(target: str = "all") -> dict[str, Any]:
    t = str(target or "all").strip().lower()
    if t == "pip":
        res = _install_pip()
        return {**res, "status": get_dependency_status()}
    if t == "git":
        res = _install_git()
        return {**res, "status": get_dependency_status()}
    if t == "pywebpush":
        res = _install_pywebpush()
        return {**res, "status": get_dependency_status()}
    if t == "all":
        results = []
        st = get_dependency_status()
        for mid in st["missing"]:
            if mid == "pip":
                results.append(_install_pip())
            elif mid == "git":
                results.append(_install_git())
            elif mid == "pywebpush":
                results.append(_install_pywebpush())
        if not results:
            return {"ok": True, "target": "all", "message": "All dependencies are already installed!", "results": [], "status": st}
        all_ok = all(r.get("ok") for r in results)
        summary = " • ".join(str(r.get("message") or "") for r in results if r.get("message"))
        return {"ok": all_ok, "target": "all", "message": summary[:420], "results": results, "status": get_dependency_status()}
    return {"ok": False, "target": t, "message": f"Unknown dependency target: {t}", "status": get_dependency_status()}
