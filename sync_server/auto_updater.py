"""Optional background auto-updater for LifeLedger Sync Server.

Strictly opt-in:
  - `auto_update_main_enabled`: allows automatic updates on `master` / `main`.
  - `dev_auto_update_beta_enabled`: Developer toggle allowing auto-updates on `Beta`.
  - `dev_auto_update_alpha_enabled`: Developer toggle allowing auto-updates on `ALPHA`.

Never touches `data/` or `.env`, refuses to overwrite dirty local edits, and
skips Docker containers. Runs a safety DB backup before applying any update.
"""

from __future__ import annotations

import os
import sys
import threading
import time
from pathlib import Path
from typing import Any

from .updater import get_updater_status, pull_latest, sync_from_github_zip

CHECK_INTERVAL_SECONDS = 900  # 15 minutes
_STARTED = False
_LOCK = threading.Lock()
_META: dict[str, Any] = {
    "running": False,
    "last_check_at": "",
    "last_action": "",
    "last_error": "",
    "pending_restart": False,
    "pending_version": "",
    "pending_branch": "",
}


def get_meta() -> dict[str, Any]:
    return dict(_META)


def is_branch_auto_allowed(branch: str, settings: dict[str, Any]) -> bool:
    b = str(branch or "").strip().lower()
    if b in ("master", "main"):
        return bool(settings.get("auto_update_main_enabled", False))
    if b == "beta":
        return bool(settings.get("dev_auto_update_beta_enabled", False))
    if b == "alpha":
        return bool(settings.get("dev_auto_update_alpha_enabled", False))
    return False


def _restart_process() -> None:
    cmd = [sys.executable, "-m", "sync_server.app", *sys.argv[1:]]
    cwd = str(Path(__file__).resolve().parent.parent)
    if os.name == "posix":
        try:
            os.chdir(cwd)
            os.execv(sys.executable, cmd)
        except Exception:
            pass
    try:
        import subprocess
        pkw: dict[str, Any] = {"cwd": cwd, "start_new_session": True}
        if os.name == "nt":
            pkw["stdout"] = subprocess.DEVNULL
            pkw["stderr"] = subprocess.DEVNULL
            pkw["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)
        subprocess.Popen(cmd, **pkw)
    except Exception:
        pass
    os._exit(0)


def check_and_apply_once(store, *, allow_restart: bool = True) -> dict[str, Any]:
    conn = store.connect()
    try:
        cfg = store.get_settings(conn)
    finally:
        conn.close()
    any_on = bool(
        cfg.get("auto_update_main_enabled")
        or cfg.get("dev_auto_update_beta_enabled")
        or cfg.get("dev_auto_update_alpha_enabled")
    )
    if not any_on:
        return {"checked": False, "reason": "disabled"}

    _META["last_check_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    st = get_updater_status(store, fetch=True)
    if st.get("in_docker"):
        _META["last_action"] = "skipped (docker)"
        return {"checked": True, "updated": False, "reason": "docker"}
    if st.get("fetch_error"):
        _META["last_error"] = str(st.get("fetch_error"))[:160]
        return {"checked": True, "updated": False, "reason": "fetch_error"}

    active_branch = str(st.get("branch") or st.get("default_branch") or "master")
    if not is_branch_auto_allowed(active_branch, cfg):
        _META["last_action"] = f"skipped (branch '{active_branch}' auto-update off)"
        return {"checked": True, "updated": False, "reason": "branch_not_allowed", "branch": active_branch}

    if not st.get("update_available"):
        _META["last_action"] = f"up to date ({active_branch})"
        _META["last_error"] = ""
        return {"checked": True, "updated": False, "reason": "up_to_date", "branch": active_branch}

    if st.get("is_git_repo") and st.get("dirty"):
        _META["last_action"] = "skipped (local dirty edits)"
        return {"checked": True, "updated": False, "reason": "dirty"}

    try:
        if st.get("is_git_repo"):
            res = pull_latest(store, branch=active_branch, force_clean=False)
        else:
            res = sync_from_github_zip(store, branch=active_branch)
        c2 = store.connect()
        try:
            store.log_event(c2, "auto_update_applied", None, None, f"{active_branch} -> {res.get('head_short') or res.get('updated_count') or 'ok'}")
        finally:
            c2.close()
        try:
            from . import repo_archive as ra_mod
            ra_mod.maybe_auto_archive(store, force_check=True)
        except Exception:
            pass
        ver_str = str(res.get("head_short") or res.get("updated_count") or "latest")
        _META["last_action"] = f"updated {active_branch} -> {ver_str}"
        _META["last_error"] = ""
        auto_restart_on = bool(cfg.get("dev_auto_restart_after_update", False))
        if allow_restart and auto_restart_on:
            _META["pending_restart"] = False
            threading.Timer(1.0, _restart_process).start()
        else:
            _META["pending_restart"] = True
            _META["pending_version"] = ver_str
            _META["pending_branch"] = active_branch
        return {"checked": True, "updated": True, "branch": active_branch, "restarting": auto_restart_on, "result": res}
    except Exception as exc:
        _META["last_error"] = str(exc)[:180]
        return {"checked": True, "updated": False, "error": str(exc)}


def start_auto_updater(store) -> None:
    global _STARTED
    with _LOCK:
        if _STARTED:
            return
        _STARTED = True
        _META["running"] = True

    def _loop() -> None:
        time.sleep(45)  # Give server time to settle on startup
        while True:
            try:
                check_and_apply_once(store, allow_restart=True)
            except Exception as exc:
                _META["last_error"] = str(exc)[:160]
            try:
                from . import repo_archive as ra_mod
                ra_mod.maybe_auto_archive(store, force_check=False)
            except Exception:
                pass
            time.sleep(CHECK_INTERVAL_SECONDS)

    t = threading.Thread(target=_loop, daemon=True, name="ll-auto-updater")
    t.start()
