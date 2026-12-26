"""Optional Server-Only Full Git Repository Archive (OFF by default).

Saves complete portable ``.bundle`` archives (all commits, branches, and tags) of
Life_Ledger_Server and/or Finance_manager strictly on the server disk inside
``DATA_DIR/repo_archives/`` so the full history survives if GitHub ever goes down.

Guarantees:
- Never ships inside client app bundles (Finance_manager / portable desktop zip).
- Pure Python stdlib + standard ``git`` CLI (argv lists only, never shell=True).
- Strictly allowlisted HTTPS GitHub repository URLs (zero SSRF / injection risk).
- Strict filename validation & containment inside ``DATA_DIR/repo_archives/``.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any

ALLOWLIST_REPOS: dict[str, dict[str, str]] = {
    "server": {
        "label": "Life_Ledger_Server",
        "url": "https://github.com/dylabp/Life_Ledger_Server.git",
    },
    "app": {
        "label": "Finance_manager",
        "url": "https://github.com/dylabp/Finance_manager.git",
    },
}
_SAFE_BUNDLE_RE = re.compile(r"^(server|app)-\d{8}-\d{6}Z\.bundle$")


def _archives_dir(data_dir: Path) -> Path:
    return Path(data_dir) / "repo_archives"


def _mirrors_dir(data_dir: Path) -> Path:
    return _archives_dir(data_dir) / ".mirrors"


def git_available() -> bool:
    return bool(shutil.which("git"))


def _run_git(args: list[str], cwd: Path | None = None, timeout: int = 300) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=str(cwd) if cwd else None,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def resolve_archive_path(data_dir: Path, filename: str) -> Path | None:
    fn = str(filename or "").strip()
    if not _SAFE_BUNDLE_RE.fullmatch(fn):
        return None
    base = _archives_dir(data_dir).resolve()
    cand = (base / fn).resolve()
    if cand.parent != base or not cand.is_file():
        return None
    return cand


def list_archives(data_dir: Path) -> dict[str, Any]:
    adir = _archives_dir(data_dir)
    files: list[dict[str, Any]] = []
    total_bytes = 0
    latest_by_repo: dict[str, dict[str, Any]] = {}
    if adir.is_dir():
        for p in sorted(adir.glob("*.bundle"), key=lambda x: x.name, reverse=True):
            if not _SAFE_BUNDLE_RE.fullmatch(p.name):
                continue
            try:
                st = p.stat()
            except OSError:
                continue
            repo_key = p.name.split("-", 1)[0]
            info = {
                "filename": p.name,
                "repo_key": repo_key,
                "repo_label": ALLOWLIST_REPOS.get(repo_key, {}).get("label", repo_key),
                "size_bytes": int(st.st_size),
                "created_at": dt.datetime.fromtimestamp(st.st_mtime, tz=dt.timezone.utc).isoformat(timespec="seconds"),
            }
            files.append(info)
            total_bytes += info["size_bytes"]
            if repo_key not in latest_by_repo:
                latest_by_repo[repo_key] = info
    mirrors_bytes = 0
    mdir = _mirrors_dir(data_dir)
    if mdir.is_dir():
        for mp in mdir.rglob("*"):
            if mp.is_file():
                try:
                    mirrors_bytes += int(mp.stat().st_size)
                except OSError:
                    pass
    return {
        "git_available": git_available(),
        "dir": str(adir),
        "count": len(files),
        "total_bytes": total_bytes,
        "mirrors_bytes": mirrors_bytes,
        "total_with_mirrors_bytes": total_bytes + mirrors_bytes,
        "latest_by_repo": latest_by_repo,
        "files": files,
    }


def _prune_repo_bundles(adir: Path, repo_key: str, keep: int, *, keep_all: bool = False) -> int:
    if keep_all:
        return 0
    keep_n = max(1, min(500, int(keep or 5)))
    matches = sorted(
        (p for p in adir.glob(f"{repo_key}-*.bundle") if _SAFE_BUNDLE_RE.fullmatch(p.name)),
        key=lambda x: x.name,
        reverse=True,
    )
    removed = 0
    for old in matches[keep_n:]:
        try:
            old.unlink()
            removed += 1
        except OSError:
            pass
    return removed


def _prune_by_max_bytes(adir: Path, max_mb: int) -> int:
    cap_mb = max(0, int(max_mb or 0))
    if cap_mb <= 0 or not adir.is_dir():
        return 0
    cap_bytes = cap_mb * 1024 * 1024
    bundles = [
        p for p in adir.glob("*.bundle")
        if _SAFE_BUNDLE_RE.fullmatch(p.name)
    ]
    counts: dict[str, int] = {}
    sizes: dict[Path, int] = {}
    total = 0
    for p in bundles:
        try:
            sz = int(p.stat().st_size)
        except OSError:
            continue
        rk = p.name.split("-", 1)[0]
        counts[rk] = counts.get(rk, 0) + 1
        sizes[p] = sz
        total += sz
    if total <= cap_bytes:
        return 0
    # Delete oldest bundles first, while ALWAYS keeping at least the newest bundle per repo
    removed = 0
    for p in sorted(sizes.keys(), key=lambda x: x.name):
        if total <= cap_bytes:
            break
        rk = p.name.split("-", 1)[0]
        if counts.get(rk, 0) <= 1:
            continue
        try:
            p.unlink()
            total -= sizes[p]
            counts[rk] -= 1
            removed += 1
        except OSError:
            pass
    return removed


def _hash_mirror_refs(mirror_path: Path) -> str:
    if not mirror_path.is_dir():
        return ""
    proc = _run_git(["show-ref"], cwd=mirror_path)
    if proc.returncode != 0:
        return ""
    lines = sorted(ln.strip() for ln in (proc.stdout or "").splitlines() if ln.strip())
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def _last_refs_path(data_dir: Path, repo_key: str) -> Path:
    return _mirrors_dir(data_dir) / f"{repo_key}.last_refs"


def _last_auto_check_path(data_dir: Path) -> Path:
    return _archives_dir(data_dir) / ".last_auto_check"


def archive_repo(
    data_dir: Path,
    repo_key: str,
    *,
    keep: int = 5,
    keep_all: bool = False,
    max_mb: int = 0,
    only_if_changed: bool = False,
    source_override: Path | None = None,
) -> dict[str, Any]:
    """Mirror ``repo_key`` and write a complete portable ``.bundle`` containing all refs."""
    rk = str(repo_key or "").strip().lower()
    if rk not in ALLOWLIST_REPOS:
        raise ValueError("Invalid repo key. Must be 'server' or 'app'.")
    if not git_available():
        raise RuntimeError("git CLI is not installed on this server.")

    meta = ALLOWLIST_REPOS[rk]
    url = str(source_override.resolve()) if source_override is not None else meta["url"]
    adir = _archives_dir(data_dir)
    mdir = _mirrors_dir(data_dir)
    adir.mkdir(parents=True, exist_ok=True)
    mdir.mkdir(parents=True, exist_ok=True)
    mirror_path = mdir / f"{rk}.git"

    if mirror_path.is_dir():
        proc = _run_git(["remote", "update", "--prune"], cwd=mirror_path)
        if proc.returncode != 0:
            raise RuntimeError((proc.stderr or proc.stdout or "git remote update failed").strip()[:400])
    else:
        proc = _run_git(["clone", "--mirror", "--", url, str(mirror_path)])
        if proc.returncode != 0:
            raise RuntimeError((proc.stderr or proc.stdout or "git clone --mirror failed").strip()[:400])

    refs_hash = _hash_mirror_refs(mirror_path)
    last_refs_file = _last_refs_path(data_dir, rk)
    has_existing = any(_SAFE_BUNDLE_RE.fullmatch(p.name) for p in adir.glob(f"{rk}-*.bundle"))
    if only_if_changed and has_existing and refs_hash and last_refs_file.is_file():
        prev_hash = last_refs_file.read_text(encoding="utf-8").strip()
        if prev_hash == refs_hash:
            return {
                "ok": True,
                "repo_key": rk,
                "repo_label": meta["label"],
                "skipped_unchanged": True,
                "refs_hash": refs_hash[:12],
            }

    ts = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d-%H%M%SZ")
    out_name = f"{rk}-{ts}.bundle"
    out_path = adir / out_name
    b_proc = _run_git(["bundle", "create", str(out_path), "--all"], cwd=mirror_path)
    if b_proc.returncode != 0 or not out_path.is_file():
        raise RuntimeError((b_proc.stderr or b_proc.stdout or "git bundle create failed").strip()[:400])

    v_proc = _run_git(["bundle", "verify", str(out_path)], cwd=mirror_path)
    verified = v_proc.returncode == 0
    if refs_hash:
        try:
            last_refs_file.write_text(refs_hash, encoding="utf-8")
        except OSError:
            pass
    pruned = _prune_repo_bundles(adir, rk, keep, keep_all=keep_all)
    pruned += _prune_by_max_bytes(adir, max_mb)
    st = out_path.stat()
    return {
        "ok": True,
        "repo_key": rk,
        "repo_label": meta["label"],
        "filename": out_name,
        "size_bytes": int(st.st_size),
        "verified": verified,
        "pruned_count": pruned,
        "refs_hash": refs_hash[:12] if refs_hash else "",
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
    }


def archive_target(
    data_dir: Path,
    target: str = "both",
    *,
    keep: int = 5,
    keep_all: bool = False,
    max_mb: int = 0,
    only_if_changed: bool = False,
    source_overrides: dict[str, Path] | None = None,
) -> dict[str, Any]:
    t = str(target or "both").strip().lower()
    if t not in ("server", "app", "both"):
        raise ValueError("Target must be 'server', 'app', or 'both'.")
    keys = ["server", "app"] if t == "both" else [t]
    results = []
    errors = []
    for k in keys:
        ov = (source_overrides or {}).get(k)
        try:
            results.append(archive_repo(data_dir, k, keep=keep, keep_all=keep_all, max_mb=max_mb, only_if_changed=only_if_changed, source_override=ov))
        except Exception as exc:
            errors.append({"repo_key": k, "error": str(exc)})
    return {
        "ok": len(errors) == 0,
        "target": t,
        "results": results,
        "errors": errors,
        "summary": list_archives(data_dir),
    }


def maybe_auto_archive(
    store,
    *,
    force_check: bool = False,
    interval_seconds: int = 86400,
    source_overrides: dict[str, Path] | None = None,
) -> dict[str, Any]:
    """Check GitHub daily (or immediately after an update) and archive only if refs changed."""
    conn = store.connect()
    try:
        cfg = store.get_settings(conn)
    finally:
        conn.close()
    if not bool(cfg.get("dev_repo_archive_enabled", False)):
        return {"ran": False, "reason": "archive_disabled"}
    if not force_check and not bool(cfg.get("dev_repo_archive_auto_daily", True)):
        return {"ran": False, "reason": "auto_daily_disabled"}
    if not git_available():
        return {"ran": False, "reason": "git_missing"}
    chk_file = _last_auto_check_path(store.data_dir)
    now_ts = time.time()
    if not force_check and chk_file.is_file():
        try:
            last_ts = float(chk_file.read_text(encoding="utf-8").strip())
            if (now_ts - last_ts) < interval_seconds:
                return {"ran": False, "reason": "not_due"}
        except Exception:
            pass
    try:
        chk_file.parent.mkdir(parents=True, exist_ok=True)
        chk_file.write_text(str(int(now_ts)), encoding="utf-8")
    except OSError:
        pass
    res = archive_target(
        store.data_dir,
        target=str(cfg.get("dev_repo_archive_target", "both")),
        keep=int(cfg.get("dev_repo_archive_keep", 5)),
        keep_all=bool(cfg.get("dev_repo_archive_keep_all", False)),
        max_mb=int(cfg.get("dev_repo_archive_max_mb", 0)),
        only_if_changed=True,
        source_overrides=source_overrides,
    )
    created = [r for r in res.get("results", []) if not r.get("skipped_unchanged")]
    skipped = [r for r in res.get("results", []) if r.get("skipped_unchanged")]
    if created:
        c2 = store.connect()
        try:
            store.log_event(
                c2,
                "repo_archive_auto",
                None,
                None,
                f"created={len(created)} skipped={len(skipped)} files={','.join(r.get('filename', '') for r in created)}",
            )
        finally:
            c2.close()
    return {"ran": True, "created": len(created), "skipped_unchanged": len(skipped), "errors": res.get("errors") or []}


def verify_archive(data_dir: Path, filename: str) -> dict[str, Any]:
    p = resolve_archive_path(data_dir, filename)
    if not p:
        raise ValueError("Archive file not found.")
    if not git_available():
        raise RuntimeError("git CLI is not installed on this server.")
    repo_key = p.name.split("-", 1)[0]
    mirror_path = _mirrors_dir(data_dir) / f"{repo_key}.git"
    if mirror_path.is_dir():
        proc = _run_git(["bundle", "verify", str(p)], cwd=mirror_path)
    else:
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            _run_git(["init", "--bare", td])
            proc = _run_git(["bundle", "verify", str(p)], cwd=Path(td))
    return {
        "ok": proc.returncode == 0,
        "filename": p.name,
        "size_bytes": int(p.stat().st_size),
        "detail": ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()[:600],
    }


def delete_archive(data_dir: Path, filename: str) -> bool:
    p = resolve_archive_path(data_dir, filename)
    if not p:
        return False
    p.unlink()
    return True
