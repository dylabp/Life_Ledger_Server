"""Safe admin-only updater for Life_Ledger_Server (Git, Direct Cloud, or Drop-In ZIP).

Pure Python stdlib. Always takes a consistent SQLite online backup before
applying any update and strictly protects data/, .env, databases, and logs.
"""

from __future__ import annotations

import base64
import datetime as dt
import io
import json
import os
import re
import shutil
import sqlite3
import stat
import subprocess
import urllib.error
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath
from typing import Any

from .db import SyncStore

PROJECT_ROOT = Path(__file__).resolve().parent.parent
REPO_DISPLAY = "github.com/dylabp/Life_Ledger_Server"
REPO_HTTPS = "https://github.com/dylabp/Life_Ledger_Server.git"
REPO_ZIP_URL = "https://codeload.github.com/dylabp/Life_Ledger_Server/zip/refs/heads/{branch}"
REPO_ARCHIVE_URL = "https://github.com/dylabp/Life_Ledger_Server/archive/refs/heads/{branch}.zip"
REPO_API_URL = "https://api.github.com/repos/dylabp/Life_Ledger_Server"
DEFAULT_BRANCH = "master"
ALLOWED_BRANCHES = ("master", "main", "Beta", "ALPHA")
BRANCH_LABELS: dict[str, str] = {
    "master": "Stable (master)",
    "main": "Stable (main)",
    "Beta": "Beta (testing)",
    "ALPHA": "Alpha (unstable)",
}
_BRANCH_CANONICAL: dict[str, str] = {b.lower(): b for b in ALLOWED_BRANCHES}
SHA_RE = re.compile(r"^[0-9a-fA-F]{7,40}$")
SAFE_BRANCH_RE = re.compile(r"^[a-zA-Z0-9._/-]{1,48}$")


def normalize_branch(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    return _BRANCH_CANONICAL.get(s.lower(), s)

SKIP_DIRS = {"data", ".git", "__pycache__"}
SKIP_FILES = {".env"}
SKIP_SUFFIXES = (".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".log", ".pyc", ".pyo")
EXEC_FILES = {"run-server.sh", "run-server-desktop.sh", "install-server.sh", "install-server-desktop.sh", "setup-admin.sh"}


def _find_git_bin() -> str | None:
    """Locate git CLI even on Windows when PATH hasn't refreshed after installation."""
    found = shutil.which("git")
    if found:
        return found
    if os.name == "nt":
        for c in (
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Git" / "cmd" / "git.exe",
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Git" / "bin" / "git.exe",
            Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Git" / "cmd" / "git.exe",
            Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Git" / "cmd" / "git.exe",
            Path(os.environ.get("USERPROFILE", "")) / "scoop" / "apps" / "git" / "current" / "cmd" / "git.exe",
        ):
            if c and c.is_file():
                return str(c)
    return None


def _git(args: list[str], timeout: int = 25) -> subprocess.CompletedProcess[str]:
    git_bin = _find_git_bin() or "git"
    kw: dict[str, Any] = dict(
        cwd=str(PROJECT_ROOT),
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    if os.name == "nt":
        kw["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
    return subprocess.run(
        [
            git_bin,
            "-c", f"safe.directory={PROJECT_ROOT.resolve()}",
            "-c", "core.fileMode=false",
            "-c", "core.autocrlf=false",
            *args,
        ],
        **kw,
    )


def install_git_cli() -> dict[str, Any]:
    """Best-effort auto-install of Git CLI on Windows (winget)."""
    existing = _find_git_bin()
    if existing:
        return {"ok": True, "already_installed": True, "git_path": existing, "message": f"Git CLI is already installed ({existing})."}
    if os.name != "nt":
        return {"ok": False, "message": "Auto-install is for Windows (winget). On Linux run 'sudo pacman -S git' or 'sudo apt install git'."}
    winget = shutil.which("winget")
    if not winget:
        return {"ok": False, "message": "winget not found. Download Git from https://git-scm.com/download/win, install with defaults, and restart the server."}
    try:
        res = subprocess.run(
            [winget, "install", "--id", "Git.Git", "-e", "--source", "winget", "--accept-package-agreements", "--accept-source-agreements", "--silent"],
            capture_output=True, text=True, timeout=240,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000),
        )
    except Exception as exc:
        return {"ok": False, "message": f"Could not run winget: {exc}"}
    found = _find_git_bin()
    if found:
        return {"ok": True, "git_path": found, "message": f"Git CLI installed at {found}! Click Connect to GitHub to link this server folder."}
    return {"ok": False, "message": f"winget exited ({res.returncode}) before git.exe appeared. Restart the server or install from https://git-scm.com/download/win."}


def _short_git_err(res: subprocess.CompletedProcess[str], fallback: str) -> str:
    raw = (res.stderr or res.stdout or fallback).strip()
    lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    if not lines:
        return fallback
    summary = " | ".join(lines[:3])
    if len(lines) > 3:
        summary += f" (+{len(lines) - 3} more lines)"
    return summary[:320]


def _is_git_repo() -> bool:
    return (PROJECT_ROOT / ".git").exists()


def _clear_pycache() -> None:
    for p in list(PROJECT_ROOT.rglob("__pycache__")):
        if ".git" in p.parts or "data" in p.parts:
            continue
        try:
            shutil.rmtree(p)
        except OSError:
            pass


def _dirty_code_files() -> list[str]:
    res = _git(["diff", "--ignore-cr-at-eol", "--name-only"])
    staged = _git(["diff", "--cached", "--ignore-cr-at-eol", "--name-only"])
    names: set[str] = set()
    for out in (res.stdout or "", staged.stdout or ""):
        for ln in out.splitlines():
            p = ln.strip()
            if not p:
                continue
            if p.startswith("data/") or p == ".env" or "__pycache__" in p or p.endswith(SKIP_SUFFIXES):
                continue
            names.add(p)
    return sorted(names)


def _prepare_clean_worktree(force_clean: bool) -> None:
    dirty = _dirty_code_files()
    if not dirty:
        _clear_pycache()
        return
    if not force_clean:
        sample = ", ".join(dirty[:4])
        more = f" (+{len(dirty) - 4} more)" if len(dirty) > 4 else ""
        raise RuntimeError(
            f"Uncommitted local code edits detected ({sample}{more}). "
            "Use 'Reset Local Code' or confirm Force Update to overwrite code files (data/ & .env stay safe)."
        )
    _clear_pycache()
    _git(["reset", "--hard", "HEAD"])


def _ensure_local_excludes() -> None:
    excl = PROJECT_ROOT / ".git" / "info" / "exclude"
    excl.parent.mkdir(parents=True, exist_ok=True)
    existing = excl.read_text(encoding="utf-8", errors="ignore") if excl.is_file() else ""
    must_have = ["data/", ".env", "*.db", "*.db-wal", "*.db-shm", "*.sqlite", "*.sqlite3", "*.log", "__pycache__/", "*.pyc"]
    lines = [ln.strip() for ln in existing.splitlines()]
    added = [p for p in must_have if p not in lines]
    if added:
        body = (existing.rstrip("\n") + "\n" if existing.strip() else "") + "\n".join(added) + "\n"
        excl.write_text(body, encoding="utf-8")


def safe_backup_db(store: SyncStore, reason: str = "pre-update", keep_count: int = 10) -> str:
    """Create a WAL-consistent SQLite online backup inside <data_dir>/backups/."""
    try:
        if not store.db_path.is_file():
            return ""
        bdir = store.data_dir / "backups"
        bdir.mkdir(parents=True, exist_ok=True)
        safe_reason = re.sub(r"[^a-z0-9-]+", "-", reason.lower()).strip("-") or "pre-update"
        stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
        fname = f"sync-server-{safe_reason}-{stamp}.db"
        dest_path = bdir / fname

        src = store.connect()
        dst = sqlite3.connect(str(dest_path))
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()

        # Prune oldest backups beyond keep_count
        old = sorted(bdir.glob("sync-server-*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
        for p in old[max(1, keep_count):]:
            try:
                p.unlink()
            except OSError:
                pass
        return fname
    except Exception:
        return ""


def _fetch_all_branches(timeout: int = 25) -> subprocess.CompletedProcess[str]:
    """Fetch ALL remote branches even if this server folder was cloned with --single-branch."""
    # Ensure config refspec isn't pinned to a single branch when possible
    try:
        _git(["config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"], timeout=10)
    except Exception:
        pass
    return _git(["fetch", "origin", "--prune", "+refs/heads/*:refs/remotes/origin/*"], timeout=timeout)


def _resolve_existing_remote_ref(branch: str) -> str:
    """Return the exact existing origin/<branch> name, checking ALLOWED_BRANCHES canonical/case variants."""
    norm = normalize_branch(branch)
    cands = [norm] if norm else []
    if norm:
        for v in (norm.lower(), norm.upper(), norm.capitalize()):
            if v not in cands:
                cands.append(v)
    if norm == "master" and "main" not in cands:
        cands.append("main")
    for c in cands:
        if c and _git(["rev-parse", "--verify", f"origin/{c}"]).returncode == 0:
            return c
    return ""


def _detect_remote_branch(preferred: str = "") -> str:
    """Detect the real branch on origin (prefers requested, then origin/HEAD, then master/main)."""
    pref_hit = _resolve_existing_remote_ref(preferred) if preferred else ""
    if pref_hit:
        return pref_hit
    sym = (_git(["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]).stdout or "").strip()
    if sym.startswith("origin/"):
        b = sym[len("origin/"):]
        if b in ALLOWED_BRANCHES:
            return b
    for cand in ("master", "main"):
        if _git(["rev-parse", "--verify", f"origin/{cand}"]).returncode == 0:
            return cand
    return DEFAULT_BRANCH


def _collect_branch_tips(active_branch: str) -> list[dict[str, Any]]:
    tips: list[dict[str, Any]] = []
    for b in ("master", "Beta", "ALPHA"):
        resolved = _resolve_existing_remote_ref(b)
        entry: dict[str, Any] = {
            "id": b,
            "label": BRANCH_LABELS.get(b, b),
            "exists": bool(resolved),
            "ref": f"origin/{resolved}" if resolved else "",
            "short": "",
            "subject": "",
            "date": "",
            "ahead": 0,
            "behind": 0,
            "is_active": normalize_branch(active_branch) == b,
        }
        if resolved:
            ref = f"origin/{resolved}"
            tip = _git(["rev-parse", "--short", ref])
            if tip.returncode == 0:
                entry["short"] = tip.stdout.strip()
                entry["subject"] = (_git(["log", "-1", "--format=%s", ref]).stdout or "").strip()[:90]
                entry["date"] = (_git(["log", "-1", "--format=%ci", ref]).stdout or "").strip()[:16]
            ab = _git(["rev-list", "--left-right", "--count", f"HEAD...{ref}"])
            if ab.returncode == 0:
                parts = ab.stdout.strip().split()
                if len(parts) == 2:
                    entry["ahead"], entry["behind"] = int(parts[0]), int(parts[1])
        tips.append(entry)
    return tips


def _cloud_state_path(store: SyncStore) -> Path:
    return store.data_dir / "cloud_update_state.json"


def _load_cloud_state(store: SyncStore) -> dict[str, Any]:
    p = _cloud_state_path(store)
    try:
        if p.is_file():
            d = json.loads(p.read_text(encoding="utf-8"))
            return d if isinstance(d, dict) else {}
    except Exception:
        pass
    return {}


def _save_cloud_state(store: SyncStore, branch: str, sha: str, msg: str = "") -> None:
    try:
        store.data_dir.mkdir(parents=True, exist_ok=True)
        _cloud_state_path(store).write_text(
            json.dumps({
                "branch": branch,
                "sha": sha,
                "short": sha[:7],
                "message": msg[:120],
                "updated_at": __import__("datetime").datetime.now().isoformat(timespec="seconds"),
            }, indent=2) + "\n",
            encoding="utf-8",
        )
    except Exception:
        pass


def _fetch_cloud_branch_commits(branch: str, limit: int = 20) -> list[dict[str, Any]]:
    import urllib.parse as _up
    url = f"{REPO_API_URL}/commits?sha={_up.quote(branch)}&per_page={max(1, min(40, int(limit)))}"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "LifeLedger-Server-Updater/6.0", "Accept": "application/vnd.github+json"},
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        raw = json.loads(resp.read(1024 * 1024).decode("utf-8", errors="ignore"))
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        sha = str(item.get("sha") or "")
        if not sha:
            continue
        cobj = item.get("commit") or {}
        subj = str(cobj.get("message") or "").splitlines()[0].strip()[:120]
        dt_s = str(((cobj.get("committer") or {}).get("date")) or ((cobj.get("author") or {}).get("date")) or "")[:16].replace("T", " ")
        out.append({"sha": sha, "short": sha[:7], "subject": subj, "date": dt_s})
    return out


def _populate_cloud_status(store: SyncStore, info: dict[str, Any], fetch: bool = False, limit: int = 20, target_branch: str = "") -> dict[str, Any]:
    st = _load_cloud_state(store)
    cur_br = normalize_branch(str(st.get("branch") or DEFAULT_BRANCH)) or DEFAULT_BRANCH
    tgt = normalize_branch(target_branch) or cur_br
    cur_sha = str(st.get("sha") or "")
    info["cloud_mode"] = True
    info["branch"] = cur_br
    info["target_branch"] = tgt
    info["head_short"] = cur_sha[:7] if cur_sha else ""
    info["is_branch_switch"] = bool(tgt and tgt != cur_br)
    if fetch:
        tips = []
        commits = []
        rem_brs = []
        fetch_err = ""
        for br in ("master", "Beta", "ALPHA"):
            try:
                c_list = _fetch_cloud_branch_commits(br, limit=limit if br == tgt else 3)
                if c_list:
                    rem_brs.append(br)
                    tip = c_list[0]
                    behind = 0
                    if br == tgt and cur_sha and cur_sha != tip["sha"]:
                        for i, cm in enumerate(c_list):
                            if cm["sha"] == cur_sha:
                                behind = i
                                break
                        if behind == 0:
                            behind = 1
                    tips.append({
                        "branch": br,
                        "label": BRANCH_LABELS.get(br, br),
                        "exists": True,
                        "short": tip["short"],
                        "sha": tip["sha"],
                        "subject": tip["subject"],
                        "date": tip["date"],
                        "ahead": 0,
                        "behind": behind,
                    })
                    if br == tgt:
                        info["tip_short"] = tip["short"]
                        info["tip_subject"] = tip["subject"]
                        info["tip_date"] = tip["date"]
                        info["behind"] = behind
                        info["update_available"] = bool(cur_sha and tip["sha"] != cur_sha)
                        commits = [{**cm, "is_head": bool(cur_sha and cm["sha"] == cur_sha)} for cm in c_list]
                else:
                    tips.append({"branch": br, "label": BRANCH_LABELS.get(br, br), "exists": False})
            except Exception as exc:
                tips.append({"branch": br, "label": BRANCH_LABELS.get(br, br), "exists": False, "error": str(exc)[:120]})
                if not fetch_err:
                    fetch_err = str(exc)[:180]
        info["branch_tips"] = tips
        info["remote_branches"] = rem_brs
        info["commits"] = commits
        info["fetch_error"] = fetch_err
    return info


def get_updater_status(store: SyncStore, fetch: bool = False, limit: int = 20, target_branch: str = "") -> dict[str, Any]:
    git_bin = _find_git_bin()
    in_docker = Path("/.dockerenv").exists()
    req_target = normalize_branch(target_branch)
    if req_target and req_target not in ALLOWED_BRANCHES:
        req_target = ""
    base_info: dict[str, Any] = {
        "repo_display": REPO_DISPLAY,
        "remote_url": REPO_HTTPS,
        "default_branch": DEFAULT_BRANCH,
        "target_branch": req_target or DEFAULT_BRANCH,
        "available_branches": [{"id": b, "label": BRANCH_LABELS.get(b, b)} for b in ("master", "Beta", "ALPHA")],
        "remote_branches": [],
        "branch_tips": [],
        "is_branch_switch": False,
        "diverged": False,
        "in_docker": in_docker,
        "git_available": bool(git_bin),
        "git_path": git_bin or "",
        "is_windows": os.name == "nt",
        "winget_available": bool(shutil.which("winget")) if os.name == "nt" else False,
        "is_git_repo": False,
        "can_connect_git": bool(git_bin),
        "can_direct_cloud": True,
        "can_package_zip": True,
        "branch": "",
        "detached": False,
        "head_short": "",
        "dirty": False,
        "dirty_files": [],
        "behind": 0,
        "ahead": 0,
        "update_available": False,
        "tip_short": "",
        "tip_subject": "",
        "tip_date": "",
        "fetch_error": "",
        "commits": [],
        "message": "",
    }
    if not git_bin:
        base_info["message"] = "Git CLI not installed — Direct Cloud Updater is active with full master / Beta / ALPHA checking & commit rollback! (data/ & .env stay safe.)"
        return _populate_cloud_status(store, base_info, fetch=fetch, limit=limit, target_branch=req_target)
    if not _is_git_repo():
        base_info["message"] = "Direct Cloud Updater is active with full master / Beta / ALPHA checking & commit rollback! Click Connect to GitHub anytime to use Git."
        return _populate_cloud_status(store, base_info, fetch=fetch, limit=limit, target_branch=req_target)

    base_info["is_git_repo"] = True
    if fetch:
        fr = _fetch_all_branches(timeout=25)
        if fr.returncode != 0:
            base_info["fetch_error"] = (fr.stderr or fr.stdout or "Fetch failed.").strip()[:220]

    remote_url = (_git(["remote", "get-url", "origin"]).stdout or "").strip() or REPO_HTTPS
    head_sha = (_git(["rev-parse", "HEAD"]).stdout or "").strip()
    head_short = (_git(["rev-parse", "--short", "HEAD"]).stdout or "").strip()
    branch_out = (_git(["symbolic-ref", "--short", "-q", "HEAD"]).stdout or "").strip()
    detached = branch_out == ""
    cur_branch = "HEAD (detached)" if detached else branch_out
    dirty_files = _dirty_code_files()

    base_info.update({
        "remote_url": remote_url,
        "branch": cur_branch,
        "detached": detached,
        "head_short": head_short,
        "dirty": bool(dirty_files),
        "dirty_files": dirty_files[:12],
    })

    remote_brs = [
        b for b in ALLOWED_BRANCHES
        if _git(["rev-parse", "--verify", f"origin/{b}"]).returncode == 0
    ]
    base_info["remote_branches"] = remote_brs
    base_info["branch_tips"] = _collect_branch_tips(branch_out)

    req_resolved = _resolve_existing_remote_ref(req_target) if req_target else ""
    ref_branch = req_resolved or _detect_remote_branch(branch_out if branch_out and SAFE_BRANCH_RE.match(branch_out) else "")
    base_info["default_branch"] = ref_branch
    base_info["target_branch"] = req_target or ref_branch
    is_switch = bool(req_target and (detached or normalize_branch(branch_out) != normalize_branch(req_target)))
    base_info["is_branch_switch"] = is_switch
    if req_target and not req_resolved:
        avail = ", ".join(remote_brs) or "none"
        base_info["message"] = f"Remote branch '{req_target}' was not found on origin (available: {avail}). Push '{req_target}' to GitHub first."
    ref = f"origin/{ref_branch}"
    tip = _git(["rev-parse", "--short", ref])
    base_info["fetched_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    if tip.returncode == 0 and (not req_target or req_resolved):
        ab = _git(["rev-list", "--left-right", "--count", f"HEAD...{ref}"])
        ahead = behind = 0
        if ab.returncode == 0:
            parts = ab.stdout.strip().split()
            if len(parts) == 2:
                ahead, behind = int(parts[0]), int(parts[1])
        base_info["tip_short"] = tip.stdout.strip()
        base_info["tip_subject"] = (_git(["log", "-1", "--format=%s", ref]).stdout or "").strip()
        base_info["tip_date"] = (_git(["log", "-1", "--format=%ci", ref]).stdout or "").strip()[:16]
        base_info["ahead"] = ahead
        base_info["behind"] = behind
        base_info["diverged"] = ahead > 0 and behind > 0
        base_info["update_available"] = behind > 0 or (is_switch and ahead > 0)
        if behind == 0 and ahead == 0 and not dirty_files:
            if is_switch:
                base_info["message"] = f"Active {cur_branch} ({head_short}) is at the exact same commit as origin/{ref_branch}."
            else:
                base_info["message"] = f"Already up to date on {cur_branch} ({head_short} matches origin/{ref_branch})."
        elif behind > 0 and ahead > 0:
            base_info["message"] = (
                f"Branch history differs from origin/{ref_branch} ({ahead} ahead, {behind} behind: "
                f"{head_short} vs {tip.stdout.strip()}). Click Update via Git to switch cleanly to origin/{ref_branch} (data/ & .env stay safe)."
            )
        elif ahead > 0 and behind == 0:
            base_info["message"] = (
                f"Active {cur_branch} ({head_short}) is {ahead} commit(s) ahead of origin/{ref_branch} ({tip.stdout.strip()})."
                + (f" Note: origin/{ref_branch} may not have been updated yet." if is_switch else "")
            )

    log_res = _git(["log", "--date-order", f"-n{max(5, min(50, limit))}", "--format=%H|%h|%ci|%s|%D", "HEAD", "--remotes=origin"])
    commits: list[dict[str, Any]] = []
    if log_res.returncode == 0:
        seen: set[str] = set()
        for ln in log_res.stdout.splitlines():
            parts = ln.split("|", 4)
            if len(parts) < 4:
                continue
            sha = parts[0]
            if sha in seen:
                continue
            seen.add(sha)
            commits.append({
                "sha": sha,
                "short": parts[1],
                "date": parts[2][:16],
                "subject": parts[3],
                "refs": parts[4].strip() if len(parts) > 4 else "",
                "is_head": sha == head_sha,
            })
    base_info["commits"] = commits
    return base_info


def reset_local_code(store: SyncStore) -> dict[str, Any]:
    if not _find_git_bin() or not _is_git_repo():
        raise RuntimeError("Git repository is not available in this folder.")
    backup_file = safe_backup_db(store, "pre-code-reset")
    _clear_pycache()
    res = _git(["reset", "--hard", "HEAD"])
    if res.returncode != 0:
        raise RuntimeError((res.stderr or res.stdout or "Reset failed.").strip())
    short = (_git(["rev-parse", "--short", "HEAD"]).stdout or "").strip()
    return {
        "ok": True,
        "head_short": short,
        "backup_file": backup_file,
        "message": f"Local tracked code reset cleanly to {short}. Your data/ & .env were NOT touched.",
    }


def init_git_repo(store: SyncStore, branch: str = "") -> dict[str, Any]:
    req_br = normalize_branch(branch)
    if req_br and req_br not in ALLOWED_BRANCHES:
        raise ValueError(f"Unsupported branch '{req_br}'. Allowed: {', '.join(ALLOWED_BRANCHES)}.")
    if not _find_git_bin():
        raise RuntimeError("Git CLI is not installed. Use Direct Cloud Update or ZIP Package instead.")

    backup_file = safe_backup_db(store, "pre-git-connect")
    if not _is_git_repo():
        ir = _git(["init"])
        if ir.returncode != 0:
            raise RuntimeError((ir.stderr or ir.stdout or "git init failed.").strip())
    _ensure_local_excludes()
    if _git(["remote", "get-url", "origin"]).returncode == 0:
        _git(["remote", "set-url", "origin", REPO_HTTPS])
    else:
        rr = _git(["remote", "add", "origin", REPO_HTTPS])
        if rr.returncode != 0:
            raise RuntimeError((rr.stderr or rr.stdout or "Failed to add origin remote.").strip())

    fr = _fetch_all_branches(timeout=40)
    if fr.returncode != 0:
        raise RuntimeError(_short_git_err(fr, "Failed to fetch from GitHub."))
    br = _detect_remote_branch(req_br)
    _clear_pycache()
    # Point HEAD directly at the branch and reset hard — avoids EVERY "untracked working tree files" checkout abort
    sym = _git(["symbolic-ref", "HEAD", f"refs/heads/{br}"])
    if sym.returncode != 0:
        raise RuntimeError(_short_git_err(sym, f"Failed to select branch {br}."))
    rst = _git(["reset", "--hard", f"origin/{br}"], timeout=30)
    if rst.returncode != 0:
        raise RuntimeError(_short_git_err(rst, f"Failed to sync worktree to origin/{br}."))
    _git(["branch", f"--set-upstream-to=origin/{br}", br])
    short = (_git(["rev-parse", "--short", "HEAD"]).stdout or "").strip()
    return {
        "ok": True,
        "branch": br,
        "head_short": short,
        "backup_file": backup_file,
        "message": f"Connected to GitHub ({br} @ {short})! data/ & .env stayed safe. Restart server to load new code.",
    }


def pull_latest(store: SyncStore, branch: str = "", force_clean: bool = False) -> dict[str, Any]:
    if not _find_git_bin() or not _is_git_repo():
        raise RuntimeError("Git repository is not available in this folder.")
    req_br = normalize_branch(branch)
    if req_br and req_br not in ALLOWED_BRANCHES:
        raise ValueError(f"Unsupported branch '{req_br}'. Allowed: {', '.join(ALLOWED_BRANCHES)}.")

    _ensure_local_excludes()
    fr = _fetch_all_branches(timeout=30)
    if fr.returncode != 0:
        raise RuntimeError(_short_git_err(fr, "Failed to fetch from GitHub."))
    cur_branch = (_git(["symbolic-ref", "--short", "-q", "HEAD"]).stdout or "").strip()
    if req_br:
        resolved_br = _resolve_existing_remote_ref(req_br)
        if not resolved_br:
            avail = ", ".join(b for b in ALLOWED_BRANCHES if _git(["rev-parse", "--verify", f"origin/{b}"]).returncode == 0) or "none"
            raise RuntimeError(f"Branch '{req_br}' does not exist on origin yet (available: {avail}).")
        br = resolved_br
    else:
        br = _detect_remote_branch(cur_branch)
    switching = (not cur_branch) or (normalize_branch(cur_branch) != normalize_branch(br))

    backup_file = safe_backup_db(store, "pre-git-update")
    _prepare_clean_worktree(force_clean=force_clean)
    if switching or force_clean:
        # Cleanly align local tracking branch to origin/<br> (handles detached HEAD, stale local branch, and diverged branch switches)
        chk = _git(["checkout", "-B", br, f"origin/{br}"], timeout=30)
        if chk.returncode != 0:
            err_txt = (chk.stderr or chk.stdout or "").lower()
            if force_clean or "untracked working tree files" in err_txt:
                _git(["symbolic-ref", "HEAD", f"refs/heads/{br}"])
                rst = _git(["reset", "--hard", f"origin/{br}"], timeout=30)
                if rst.returncode != 0:
                    raise RuntimeError(_short_git_err(rst, "Branch switch reset failed."))
            else:
                raise RuntimeError(_short_git_err(chk, "Branch switch failed. Try 'Reset Local Code' or Direct Cloud Update."))
    else:
        mr = _git(["merge", "--ff-only", f"origin/{br}"], timeout=25)
        if mr.returncode != 0:
            rst = _git(["reset", "--hard", f"origin/{br}"], timeout=30)
            if rst.returncode != 0:
                raise RuntimeError(
                    f"Fast-forward update paused: {_short_git_err(mr, 'history diverged')} "
                    "Tip: Direct Cloud Update works cleanly anytime without Git conflicts."
                )
    _git(["branch", f"--set-upstream-to=origin/{br}", br])
    short = (_git(["rev-parse", "--short", "HEAD"]).stdout or "").strip()
    return {
        "ok": True,
        "branch": br,
        "head_short": short,
        "backup_file": backup_file,
        "message": (f"Switched & updated to {br} ({short}) via Git!" if switching else f"Updated {br} to {short} via Git!") + " Restart server to apply changes.",
    }


def checkout_commit(store: SyncStore, sha: str, force_clean: bool = False) -> dict[str, Any]:
    s = (sha or "").strip()
    if not SHA_RE.match(s):
        raise ValueError("Invalid commit hash.")
    if not _find_git_bin() or not _is_git_repo():
        raise RuntimeError("Git repository is not available in this folder.")
    backup_file = safe_backup_db(store, "pre-rollback")
    _prepare_clean_worktree(force_clean=force_clean)
    _clear_pycache()
    res = _git(["checkout", "--detach", s])
    if res.returncode != 0:
        res = _git(["checkout", "--force", "--detach", s])
    if res.returncode != 0:
        raise RuntimeError((res.stderr or res.stdout or "Failed to checkout commit.").strip())
    short = (_git(["rev-parse", "--short", "HEAD"]).stdout or "").strip()
    return {
        "ok": True,
        "head_short": short,
        "detached": True,
        "backup_file": backup_file,
        "message": f"Rolled back to commit {short} (detached HEAD). Backup saved! Restart server to apply.",
    }


def apply_update_zip_bytes(store: SyncStore, zip_bytes: bytes, reason: str = "pre-zip-update") -> dict[str, Any]:
    if not zip_bytes:
        raise ValueError("Empty ZIP archive.")
    if len(zip_bytes) > 30 * 1024 * 1024:
        raise ValueError("Update package too large (max 30 MB).")

    backup_file = safe_backup_db(store, reason)
    updated_count = 0
    skipped_count = 0
    root_resolved = PROJECT_ROOT.resolve()
    MAX_ZIP_MEMBERS = 2000
    MAX_FILE_BYTES = 20 * 1024 * 1024
    MAX_TOTAL_BYTES = 120 * 1024 * 1024
    extracted_bytes = 0

    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        members = [m for m in zf.infolist() if not m.is_dir()]
        if not members:
            raise ValueError("ZIP package contains no files.")
        if len(members) > MAX_ZIP_MEMBERS:
            raise ValueError(f"ZIP package has too many files ({len(members)} > {MAX_ZIP_MEMBERS}).")

        # Detect single top-level wrapper folder (e.g., Life_Ledger_Server-main/)
        top_parts = set()
        for m in members:
            pp = PurePosixPath(m.filename.replace("\\", "/"))
            if pp.parts:
                top_parts.add(pp.parts[0])
        strip_prefix = len(top_parts) == 1 and any(len(PurePosixPath(m.filename.replace("\\", "/")).parts) > 1 for m in members)

        for m in members:
            # Skip symlinks (ZipInfo external_attr unix mode check)
            mode_attr = (m.external_attr >> 16) & 0o170000
            if mode_attr == 0o120000:
                skipped_count += 1
                continue
            pp = PurePosixPath(m.filename.replace("\\", "/"))
            parts = pp.parts[1:] if strip_prefix else pp.parts
            if not parts:
                continue
            if any(pt in ("..", "", ".") for pt in parts) or pp.is_absolute() or ":" in parts[0]:
                skipped_count += 1
                continue
            if any(pt in SKIP_DIRS for pt in parts):
                skipped_count += 1
                continue
            fname = parts[-1]
            if fname in SKIP_FILES or fname.lower().endswith(SKIP_SUFFIXES):
                skipped_count += 1
                continue

            dest = (root_resolved.joinpath(*parts)).resolve()
            if not dest.is_relative_to(root_resolved):
                skipped_count += 1
                continue
            # Refuse if any existing parent component inside project root is a symlink
            cur_chk = root_resolved
            symlink_parent = False
            for part in parts[:-1]:
                cur_chk = cur_chk / part
                if cur_chk.is_symlink():
                    symlink_parent = True
                    break
            if symlink_parent:
                skipped_count += 1
                continue
            if int(m.file_size or 0) > MAX_FILE_BYTES:
                raise ValueError(f"ZIP member exceeds per-file limit (20 MB): {fname}")
            if extracted_bytes + int(m.file_size or 0) > MAX_TOTAL_BYTES:
                raise ValueError("ZIP package exceeds total uncompressed safety limit (120 MB).")
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.with_suffix(dest.suffix + ".upd_tmp")
            file_written = 0
            with zf.open(m, "r") as src_f, open(tmp, "wb") as dst_f:
                while True:
                    chunk = src_f.read(65536)
                    if not chunk:
                        break
                    file_written += len(chunk)
                    extracted_bytes += len(chunk)
                    if file_written > MAX_FILE_BYTES or extracted_bytes > MAX_TOTAL_BYTES:
                        dst_f.close()
                        tmp.unlink(missing_ok=True)
                        raise ValueError("ZIP package exceeded uncompressed safety limit while extracting.")
                    dst_f.write(chunk)
            if fname in EXEC_FILES:
                try:
                    os.chmod(tmp, tmp.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
                except OSError:
                    pass
            tmp.replace(dest)
            updated_count += 1

    _clear_pycache()
    return {
        "ok": True,
        "updated_count": updated_count,
        "skipped_count": skipped_count,
        "backup_file": backup_file,
        "message": f"Updated {updated_count} server file(s) (skipped {skipped_count} protected/data file(s)). Backup saved! Restart server to apply.",
    }


def apply_update_zip_base64(store: SyncStore, zip_base64: str) -> dict[str, Any]:
    raw = (zip_base64 or "").strip()
    if "," in raw and raw.startswith("data:"):
        raw = raw.split(",", 1)[1]
    if not raw:
        raise ValueError("Missing ZIP file data.")
    try:
        zip_bytes = base64.b64decode(raw, validate=False)
    except Exception:
        raise ValueError("Invalid base64 ZIP payload.")
    return apply_update_zip_bytes(store, zip_bytes, reason="pre-pkg-update")


def _fetch_github_default_branch() -> str:
    req = urllib.request.Request(
        REPO_API_URL,
        headers={
            "User-Agent": "LifeLedger-Server-Updater/6.0",
            "Accept": "application/vnd.github+json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read(256 * 1024).decode("utf-8", errors="ignore"))
            b = str(data.get("default_branch") or "").strip()
            if b and SAFE_BRANCH_RE.match(b):
                return b
    except Exception:
        pass
    return ""


def _fmt_http_err(exc: Exception) -> str:
    if isinstance(exc, urllib.error.HTTPError):
        return f"HTTP {exc.code} {exc.reason}"
    return str(exc)


def sync_from_github_zip(store: SyncStore, branch: str = "", sha: str = "") -> dict[str, Any]:
    req_br = normalize_branch(branch)
    if req_br and req_br not in ALLOWED_BRANCHES:
        raise ValueError(f"Unsupported branch '{req_br}'. Allowed: {', '.join(ALLOWED_BRANCHES)}.")
    target_sha = str(sha or "").strip()
    if target_sha and not re.fullmatch(r"[0-9a-fA-F]{7,40}", target_sha):
        raise ValueError("Invalid commit SHA for Cloud rollback.")
    if target_sha:
        req = urllib.request.Request(
            f"https://codeload.github.com/dylabp/Life_Ledger_Server/zip/{target_sha}",
            headers={"User-Agent": "LifeLedger-Server-Updater/6.0", "Accept": "application/zip,*/*"},
        )
        with urllib.request.urlopen(req, timeout=40) as resp:
            raw_sha_zip = resp.read(30 * 1024 * 1024 + 1)
        if raw_sha_zip[:2] != b"PK":
            raise RuntimeError(f"GitHub did not return a valid ZIP for commit {target_sha[:7]}.")
        res = apply_update_zip_bytes(store, raw_sha_zip, reason=f"pre-cloud-{target_sha[:7]}")
        use_br = req_br or str(_load_cloud_state(store).get("branch") or DEFAULT_BRANCH)
        _save_cloud_state(store, use_br, target_sha, "Cloud rollback")
        res["branch"] = use_br
        res["head_short"] = target_sha[:7]
        res["message"] = f"Rolled back/updated {res['updated_count']} file(s) via Cloud ZIP to {use_br} @ {target_sha[:7]} (data/ & .env untouched). Restart server to apply!"
        return res
    # If user explicitly picked Beta/ALPHA, try exact canonical + case variants ONLY (never silently fall back to master/main!)
    if req_br in ("Beta", "ALPHA"):
        candidates = [req_br]
        for alt in (req_br.lower(), req_br.upper(), req_br.capitalize()):
            if alt not in candidates:
                candidates.append(alt)
    else:
        candidates = []
        for cand in ([req_br] if req_br else []) + ["master", "main"]:
            if cand and cand not in candidates:
                candidates.append(cand)
    zip_bytes = None
    br = DEFAULT_BRANCH
    used_url = ""
    errors: list[str] = []

    def _try_branch(cand: str) -> bytes | None:
        nonlocal br, used_url
        for tmpl in (REPO_ZIP_URL, REPO_ARCHIVE_URL):
            url = tmpl.format(branch=cand)
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": "LifeLedger-Server-Updater/6.0",
                    "Accept": "application/zip,*/*",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=40) as resp:
                    raw = resp.read(30 * 1024 * 1024 + 1)
                    if raw[:2] != b"PK":
                        errors.append(f"{cand} ({url}): response was not a ZIP archive")
                        continue
                    br = cand
                    used_url = url
                    return raw
            except Exception as exc:
                errors.append(f"{cand} ({_fmt_http_err(exc)})")
        return None

    for cand in candidates:
        zip_bytes = _try_branch(cand)
        if zip_bytes is not None:
            break
    if zip_bytes is None and req_br not in ("Beta", "ALPHA"):
        api_br = _fetch_github_default_branch()
        if api_br and api_br not in candidates:
            zip_bytes = _try_branch(api_br)
    if zip_bytes is None:
        detail = "; ".join(errors[-4:]) if errors else "unknown network error"
        if req_br in ("Beta", "ALPHA"):
            raise RuntimeError(
                f"Branch '{req_br}' could not be downloaded from {REPO_DISPLAY} ({detail}). "
                f"Make sure the '{req_br}' branch has been pushed to GitHub, or switch to Stable (master) / use Drop-In ZIP."
            )
        raise RuntimeError(
            f"Could not download update ZIP from {REPO_DISPLAY} ({detail}). "
            "If this server has limited outbound HTTPS, download lifeledger-server-portable.zip from GitHub and use the Drop-In ZIP Package Updater."
        )
    res = apply_update_zip_bytes(store, zip_bytes, reason="pre-cloud-update")
    rec_sha = ""
    rec_msg = ""
    try:
        latest = _fetch_cloud_branch_commits(br, limit=1)
        if latest:
            rec_sha = latest[0]["sha"]
            rec_msg = latest[0]["subject"]
    except Exception:
        pass
    if rec_sha:
        _save_cloud_state(store, br, rec_sha, rec_msg)
    res["branch"] = br
    res["head_short"] = rec_sha[:7] if rec_sha else ""
    res["source_url"] = used_url
    res["message"] = f"Updated {res['updated_count']} file(s) directly from GitHub '{br}'" + (f" @ {rec_sha[:7]}" if rec_sha else "") + " (data/ & .env untouched). Restart server to apply!"
    return res
