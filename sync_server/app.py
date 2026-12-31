#!/usr/bin/env python3
"""LifeLedger Zero-Knowledge E2EE Sync Server.

Python stdlib + isolated SQLite (+ optional `pywebpush` for closed-app iOS push).
Stores ONLY account identity/approval metadata, hashed credentials, hashed session
tokens, wrapped DEK envelopes, and opaque client-encrypted ciphertext payloads.

Run on your home server behind HTTPS (e.g. Cloudflare Tunnel / Caddy / nginx):
    python3 -m sync_server.app --host 127.0.0.1 --port 8750
"""

from __future__ import annotations

import argparse
import datetime as dt
import getpass
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import threading
import time
import traceback
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

WEB_DIR = Path(__file__).resolve().parent.parent / "web"
PWA_DIR = Path(__file__).resolve().parent.parent / "pwa"
STATIC_FILES: dict[str, tuple[str, str]] = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
    "/about_catalog.js": ("about_catalog.js", "application/javascript; charset=utf-8"),
    "/manifest.webmanifest": ("manifest.webmanifest", "application/manifest+json; charset=utf-8"),
    "/apple-touch-icon.png": ("apple-touch-icon.png", "image/png"),
    "/favicon.ico": ("apple-touch-icon.png", "image/png"),
    "/server-icon.svg": ("server-icon.svg", "image/svg+xml"),
}
PWA_MIME: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
}
CSP_HEADER = (
    "default-src 'self'; script-src 'self'; style-src 'self'; "
    "img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"
)
PWA_CSP_HEADER = (
    "default-src 'self'; script-src 'self' https://cdn.plaid.com https://cdn.teller.io; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: https:; connect-src 'self' https://*.plaid.com https://api.teller.io https://*.teller.io; "
    "frame-src 'self' https://*.plaid.com https://teller.io https://*.teller.io; "
    "worker-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'"
)


_BACKUP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_BACKUP_CODE_ITERS = 60_000
_OTP_RESEND_COOLDOWN_S = 60
_OTP_TTL_MIN = 10
_OTP_MAX_ATTEMPTS = 5
_PENDING_2FA_TTL_MIN = 5
_RESET_TOKEN_TTL_MIN = 15
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _mask_email(email: str) -> str:
    em = str(email or "").strip()
    if "@" not in em:
        return ""
    local, dom = em.split("@", 1)
    if len(local) <= 1:
        masked_local = "*"
    else:
        masked_local = local[0] + ("*" * min(4, len(local) - 1))
    return f"{masked_local}@{dom}"


def _gen_backup_codes(count: int = 8) -> list[str]:
    out = []
    for _ in range(count):
        raw = "".join(_BACKUP_ALPHABET[secrets.randbelow(len(_BACKUP_ALPHABET))] for _ in range(8))
        out.append(f"{raw[:4]}-{raw[4:]}")
    return out


def _norm_backup_code(code: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(code or "").upper())


def _store_new_backup_codes(conn, user_id: int, count: int = 8) -> list[str]:
    codes = _gen_backup_codes(count)
    ts = now_iso()
    conn.execute("DELETE FROM backup_codes WHERE user_id = ?", (int(user_id),))
    for c in codes:
        salt, h, iters = hash_password(_norm_backup_code(c), iterations=_BACKUP_CODE_ITERS)
        conn.execute(
            "INSERT INTO backup_codes (user_id, salt_hex, code_hash, iters, used_at, created_at) VALUES (?, ?, ?, ?, '', ?)",
            (int(user_id), salt, h, iters, ts),
        )
    return codes


def _consume_backup_code(conn, user_id: int, raw_code: str) -> bool:
    norm = _norm_backup_code(raw_code)
    if len(norm) != 8:
        return False
    rows = conn.execute(
        "SELECT id, salt_hex, code_hash, iters FROM backup_codes WHERE user_id = ? AND (used_at = '' OR used_at IS NULL)",
        (int(user_id),),
    ).fetchall()
    for r in rows:
        if verify_password(norm, r["salt_hex"], r["code_hash"], int(r["iters"])):
            cur = conn.execute(
                "UPDATE backup_codes SET used_at = ? WHERE id = ? AND (used_at = '' OR used_at IS NULL)",
                (now_iso(), int(r["id"])),
            )
            return bool(cur.rowcount == 1)
    return False


def _issue_email_otp(conn, user_id: int, to_email: str, purpose: str = "login") -> tuple[bool, str, int]:
    """Create & send a 6-digit Email OTP (10m expiry, 60s resend cooldown, max 5 attempts)."""
    if not mailer.is_smtp_configured():
        return False, "SMTP email service is not configured on this server.", 503
    if not to_email or not _EMAIL_RE.match(to_email):
        return False, "No valid email address is configured for this account.", 400
    now_dt = dt.datetime.now(dt.timezone.utc)
    recent = conn.execute(
        """SELECT id, last_sent_at FROM email_otp_codes
           WHERE user_id = ? AND purpose = ? AND (consumed_at = '' OR consumed_at IS NULL)
           ORDER BY id DESC LIMIT 1""",
        (int(user_id), purpose),
    ).fetchone()
    if recent and recent["last_sent_at"]:
        try:
            prev_dt = dt.datetime.fromisoformat(str(recent["last_sent_at"]).replace("Z", "+00:00"))
            elapsed = (now_dt - prev_dt).total_seconds()
            if elapsed < _OTP_RESEND_COOLDOWN_S:
                wait_s = max(1, int(_OTP_RESEND_COOLDOWN_S - elapsed))
                return False, f"Please wait {wait_s}s before requesting another code.", 429
        except Exception:
            pass
    code = f"{secrets.randbelow(1_000_000):06d}"
    salt, h, iters = hash_password(code, iterations=_BACKUP_CODE_ITERS)
    ts = now_dt.isoformat(timespec="seconds")
    exp = (now_dt + dt.timedelta(minutes=_OTP_TTL_MIN)).isoformat(timespec="seconds")
    # Invalidate earlier unconsumed OTPs for same user & purpose
    conn.execute(
        "UPDATE email_otp_codes SET consumed_at = ? WHERE user_id = ? AND purpose = ? AND (consumed_at = '' OR consumed_at IS NULL)",
        (ts, int(user_id), purpose),
    )
    conn.execute(
        """INSERT INTO email_otp_codes (user_id, purpose, salt_hex, code_hash, iters, attempts, max_attempts, created_at, last_sent_at, expires_at, consumed_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, '')""",
        (int(user_id), purpose, salt, h, iters, _OTP_MAX_ATTEMPTS, ts, ts, exp),
    )
    subj = "Your LifeLedger Verification Code" if purpose == "login" else "Confirm Email 2FA — LifeLedger"
    body_txt = (
        f"Your 6-digit LifeLedger verification code is:\n\n"
        f"    {code}\n\n"
        f"This code expires in {_OTP_TTL_MIN} minutes and can only be used once.\n"
        f"If you did not request this code, change your password immediately."
    )
    ok, msg = mailer.send_email(to_email, subj, body_txt)
    if not ok:
        conn.execute(
            "UPDATE email_otp_codes SET consumed_at = ? WHERE user_id = ? AND purpose = ? AND created_at = ?",
            (ts, int(user_id), purpose, ts),
        )
        return False, msg, 502
    return True, "Verification code sent to your email.", 200


def _verify_email_otp(conn, user_id: int, raw_code: str, purpose: str = "login") -> tuple[bool, str]:
    cand = "".join(ch for ch in str(raw_code or "") if ch.isdigit())
    if len(cand) != 6:
        return False, "Enter the 6-digit verification code."
    row = conn.execute(
        """SELECT * FROM email_otp_codes
           WHERE user_id = ? AND purpose = ? AND (consumed_at = '' OR consumed_at IS NULL)
           ORDER BY id DESC LIMIT 1""",
        (int(user_id), purpose),
    ).fetchone()
    if not row:
        return False, "No active email verification code found. Request a new code."
    if int(row["attempts"]) >= int(row["max_attempts"]):
        return False, "Too many wrong attempts for this code. Request a new code."
    now_dt = dt.datetime.now(dt.timezone.utc)
    try:
        exp_dt = dt.datetime.fromisoformat(str(row["expires_at"]).replace("Z", "+00:00"))
        if now_dt > exp_dt:
            conn.execute("UPDATE email_otp_codes SET consumed_at = ? WHERE id = ?", (now_iso(), int(row["id"])))
            return False, "This email code has expired. Request a new code."
    except Exception:
        return False, "Invalid email code expiry."
    if not verify_password(cand, row["salt_hex"], row["code_hash"], int(row["iters"])):
        conn.execute("UPDATE email_otp_codes SET attempts = attempts + 1 WHERE id = ?", (int(row["id"]),))
        left = max(0, int(row["max_attempts"]) - (int(row["attempts"]) + 1))
        return False, f"Incorrect code ({left} attempt(s) remaining)."
    conn.execute("UPDATE email_otp_codes SET consumed_at = ? WHERE id = ?", (now_iso(), int(row["id"])))
    return True, "ok"


def _resolve_role_on_conn(conn, role_slug: str) -> dict[str, Any]:
    s = str(role_slug or "user").strip().lower()
    if s == "admin":
        r = conn.execute("SELECT name, color FROM roles WHERE LOWER(slug) = 'admin'").fetchone()
        return {
            "role": "admin",
            "role_name": str(r["name"]) if r else "Admin",
            "role_color": str(r["color"]) if r else "#4f8cff",
            "permissions": list(ALL_PERMISSION_KEYS),
            "is_staff": True,
            "is_full_admin": True,
        }
    r = conn.execute("SELECT slug, name, color, permissions_json FROM roles WHERE LOWER(slug) = ?", (s,)).fetchone()
    if not r:
        return {"role": s or "user", "role_name": "User", "role_color": "#6b7280", "permissions": [], "is_staff": False, "is_full_admin": False}
    try:
        raw_p = json.loads(r["permissions_json"] or "[]")
        perms = [str(p) for p in raw_p if str(p) in ALL_PERMISSION_SET] if isinstance(raw_p, list) else []
    except Exception:
        perms = []
    return {
        "role": str(r["slug"]),
        "role_name": str(r["name"] or r["slug"]),
        "role_color": str(r["color"] or "#6b7280"),
        "permissions": perms,
        "is_staff": len(perms) > 0,
        "is_full_admin": False,
    }


def _device_group_key(device_id: Any, device_name: Any) -> str:
    dn = str(device_name or "").strip().lower()
    did = str(device_id or "").strip()
    # Group known generic browser/console logins by device_name so repeated logins don't inflate device count
    if dn in ("web console", "browser", "web browser", "desktop browser", "chrome", "safari", "firefox", "edge"):
        return f"name:{dn}"
    return f"id:{did}" if did else f"name:{dn or 'unknown'}"


def _dedupe_sessions_for_user(conn, user_id: int, keep_session_id: int | None = None) -> int:
    """Revoke older duplicate active sessions sharing the same device_id or generic browser device_name."""
    ts = now_iso()
    rows = conn.execute(
        """SELECT id, device_id, device_name, last_seen_at
           FROM sessions
           WHERE user_id = ? AND (revoked_at = '' OR revoked_at IS NULL)
           ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, last_seen_at DESC, id DESC""",
        (int(user_id), int(keep_session_id or -1)),
    ).fetchall()
    seen_ids: set[str] = set()
    seen_keys: set[str] = set()
    to_revoke: list[int] = []
    for r in rows:
        sid = int(r["id"])
        did = str(r["device_id"] or "").strip()
        gkey = _device_group_key(did, r["device_name"])
        dn_key = f"name:{str(r['device_name'] or '').strip().lower()}"
        is_dup = (gkey in seen_keys) or (bool(did) and f"id:{did}" in seen_ids) or (dn_key in seen_keys)
        if sid == int(keep_session_id or -1):
            is_dup = False
        if is_dup:
            to_revoke.append(sid)
        else:
            seen_keys.add(gkey)
            if did:
                seen_ids.add(f"id:{did}")
            if str(r["device_name"] or "").strip().lower() in ("web console", "browser", "web browser", "desktop browser", "chrome", "safari", "firefox", "edge"):
                seen_keys.add(dn_key)
    if to_revoke:
        ph = ",".join("?" * len(to_revoke))
        conn.execute(f"UPDATE sessions SET revoked_at = ? WHERE id IN ({ph})", [ts, *to_revoke])
    return len(to_revoke)


def _issue_session(conn, row, device_id: str, device_name: str, keep_signed_in: bool, ip: str) -> dict[str, Any]:
    raw_token = secrets.token_urlsafe(32)
    t_hash = hash_token(raw_token)
    ts = now_iso()
    ttl_days = EXTENDED_SESSION_DAYS if keep_signed_in else SESSION_DAYS
    exp = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=ttl_days)).isoformat(timespec="seconds")
    cur = conn.execute(
        """INSERT INTO sessions (user_id, device_id, device_name, token_hash, created_at, last_seen_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (row["id"], device_id, device_name, t_hash, ts, ts, exp),
    )
    new_sid = int(cur.lastrowid)
    # Automatically collapse duplicate active sessions from this same device/browser
    _dedupe_sessions_for_user(conn, int(row["id"]), keep_session_id=new_sid)
    conn.execute("UPDATE users SET last_login_at = ?, last_ip = ? WHERE id = ?", (ts, ip[:64], row["id"]))
    store_b_cnt = int(conn.execute("SELECT COUNT(*) FROM backup_codes WHERE user_id = ? AND (used_at = '' OR used_at IS NULL)", (row["id"],)).fetchone()[0])
    eff = _resolve_role_on_conn(conn, str(row["role"] or "user"))
    return {
        "ok": True,
        "token": raw_token,
        "session_id": new_sid,
        "device_id": device_id,
        "device_name": device_name,
        "expires_at": exp,
        "backup_codes_remaining": store_b_cnt,
        "user": {
            "user_id": int(row["id"]),
            "username": row["username"],
            "role": eff["role"],
            "role_name": eff["role_name"],
            "role_color": eff["role_color"],
            "permissions": eff["permissions"],
            "is_staff": eff["is_staff"],
            "is_full_admin": eff["is_full_admin"],
            "status": row["status"],
            "auth_mode": row["auth_mode"] or "two_password",
            "auth_salt": row["auth_salt"] or "",
            "auth_iters": int(row["auth_iters"] or 310000),
            "email": row["email"] or "",
            "totp_enabled": bool(row["totp_enabled"]),
            "email_otp_enabled": bool(row["email_otp_enabled"]),
        },
    }


def _read_pwa_version() -> str:
    vp = PWA_DIR / "pwa_version.json"
    if vp.is_file():
        try:
            return str(json.loads(vp.read_text(encoding="utf-8")).get("pwa_version") or "")
        except Exception:
            pass
    return ""

from .changelog import SERVER_CHANGELOG
from . import mailer
from . import mail_proxy
from . import plaid_proxy
from . import price_proxy
from . import plugins as plugins_mod
from . import totp as totp_mod
from . import auto_updater as auto_updater_mod
from . import deps as deps_mod
from . import push_scheduler as push_sched_mod
from . import webpush as webpush_mod
from .teller_proxy import forward_teller_request, get_proxy_env_config, get_public_proxy_info
from .db import (
    ALL_PERMISSIONS,
    ALL_PERMISSION_KEYS,
    ALL_PERMISSION_SET,
    DEFAULT_MAX_BACKUPS,
    DEFAULT_MAX_REVISIONS,
    DEFAULT_QUOTA_BYTES,
    DEFAULT_QUOTA_MB,
    SERVER_VERSION,
    SESSION_DAYS,
    EXTENDED_SESSION_DAYS,
    SyncStore,
    hash_password,
    hash_token,
    now_iso,
    verify_password,
)
from .updater import (
    apply_update_zip_base64,
    checkout_commit,
    get_updater_status,
    init_git_repo,
    install_git_cli,
    pull_latest,
    reset_local_code,
    safe_backup_db,
    sync_from_github_zip,
)

USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,32}$")
SHA256_RE = re.compile(r"^[0-9a-fA-F]{64}$")
BLOB_ID_RE = re.compile(r"^[a-zA-Z0-9._-]{4,96}$")
MAX_CONCURRENT_REQUESTS = 64
MAX_PENDING_USERS = 25
MAX_SMALL_JSON_BYTES = 16 * 1024
MAX_RATE_KEYS = 8000
BLOCKED_PWA_EXTS = {".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".env", ".py", ".pyc", ".sh", ".bat", ".log"}
LARGE_BODY_PATHS = (
    "/sync/v1/blobs",
    "/sync/v1/backups",
    "/sync/v1/attachments",
    "/sync/v1/links/",
    "/sync/v1/admin/updates/upload-zip",
)

# Authenticated JSON endpoints that legitimately exceed the small-body cap but are far below blob size.
# The community profile carries the member's public summary, including optional round detail (scorecards + shot GPS).
MEDIUM_BODY_PATHS = {
    "/sync/v1/community/profile": 3 * 1024 * 1024,
}

ALLOWED_BLOB_KEYS = {"base_rev", "key_epoch", "schema_version", "iv", "aad", "ciphertext", "ciphertext_sha256"}
ALLOWED_BACKUP_KEYS = {"label", "replace_oldest", "key_epoch", "schema_version", "iv", "aad", "ciphertext", "ciphertext_sha256"}
ALLOWED_ATTACHMENT_KEYS = {"key_epoch", "iv", "aad", "ciphertext", "ciphertext_sha256"}
ALLOWED_KEYSTORE_KEYS = {
    "kdf_alg",
    "kdf_iterations",
    "kdf_salt",
    "wrapped_dek_passphrase",
    "wrapped_dek_passphrase_iv",
    "recovery_kdf_iterations",
    "recovery_kdf_salt",
    "wrapped_dek_recovery",
    "wrapped_dek_recovery_iv",
    "key_epoch",
}


class RateLimiter:
    """Bounded sliding-window in-memory rate limiter with temporary auto-block."""

    def __init__(self, max_attempts: int = 20, window_seconds: int = 300, max_keys: int = MAX_RATE_KEYS) -> None:
        self.max_attempts = max_attempts
        self.window = window_seconds
        self.max_keys = max_keys
        self._hits: dict[str, deque[float]] = {}
        self._strikes: dict[str, deque[float]] = {}
        self._blocked_until: dict[str, float] = {}
        self._lock = threading.Lock()

    def _prune_unlocked(self, now: float) -> None:
        if len(self._hits) > self.max_keys:
            stale = [k for k, dq in self._hits.items() if not dq or (now - dq[-1]) > self.window]
            for k in stale[: len(self._hits) // 2 + 1]:
                self._hits.pop(k, None)
            if len(self._hits) > self.max_keys:
                self._hits.clear()
        if len(self._blocked_until) > self.max_keys:
            for k, exp in list(self._blocked_until.items()):
                if exp <= now:
                    self._blocked_until.pop(k, None)

    def is_blocked(self, key: str) -> int:
        """Return remaining block seconds (>0 if blocked), else 0."""
        now = time.monotonic()
        with self._lock:
            exp = self._blocked_until.get(key, 0.0)
            if exp > now:
                return int(exp - now) + 1
            if exp:
                self._blocked_until.pop(key, None)
            return 0

    def block(self, key: str, seconds: int = 900) -> None:
        now = time.monotonic()
        with self._lock:
            self._prune_unlocked(now)
            self._blocked_until[key] = now + max(1, int(seconds))

    def active_blocks(self) -> list[dict[str, Any]]:
        now = time.monotonic()
        out: list[dict[str, Any]] = []
        with self._lock:
            for k, exp in list(self._blocked_until.items()):
                if exp > now:
                    out.append({"key": k, "seconds_left": int(exp - now) + 1})
                else:
                    self._blocked_until.pop(k, None)
        return out

    def clear_blocks(self) -> int:
        with self._lock:
            n = len(self._blocked_until)
            self._blocked_until.clear()
            self._strikes.clear()
            self._hits.clear()
            return n

    def allow(self, key: str, auto_block_strikes: int = 0, block_seconds: int = 900) -> tuple[bool, bool]:
        """Return (allowed, newly_auto_blocked)."""
        now = time.monotonic()
        with self._lock:
            self._prune_unlocked(now)
            exp = self._blocked_until.get(key, 0.0)
            if exp > now:
                return False, False
            if exp:
                self._blocked_until.pop(key, None)
            dq = self._hits.get(key)
            if dq is None:
                dq = deque()
                self._hits[key] = dq
            while dq and (now - dq[0]) > self.window:
                dq.popleft()
            if len(dq) >= self.max_attempts:
                newly_blocked = False
                if auto_block_strikes > 0:
                    stq = self._strikes.get(key)
                    if stq is None:
                        stq = deque()
                        self._strikes[key] = stq
                    while stq and (now - stq[0]) > 600:
                        stq.popleft()
                    stq.append(now)
                    if len(stq) >= auto_block_strikes:
                        self._blocked_until[key] = now + block_seconds
                        stq.clear()
                        newly_blocked = True
                return False, newly_blocked
            dq.append(now)
            return True, False


def make_handler(
    store: SyncStore,
    auto_first_admin: bool = True,
    allowed_origins: set[str] | None = None,
    trust_proxy: bool = False,
):
    general_limiter = RateLimiter(max_attempts=360, window_seconds=60)
    limiter = RateLimiter(max_attempts=15, window_seconds=300)
    reg_limiter = RateLimiter(max_attempts=3, window_seconds=3600)
    price_limiter = RateLimiter(max_attempts=60, window_seconds=60)  # Shopping price lookups, per signed-in user
    req_slots = threading.BoundedSemaphore(MAX_CONCURRENT_REQUESTS)
    origins = allowed_origins or set()
    req_logs: deque[dict[str, Any]] = deque(maxlen=500)
    req_log_lock = threading.Lock()
    gulp_push_last: dict[int, float] = {}
    gulp_push_lock = threading.Lock()
    PROBE_PATTERNS = ("/.env", "/wp-admin", "/wp-login", "/phpmyadmin", "/.git", "/etc/passwd", "/cgi-bin", "/actuator", "/config.json", "..", "\\", "%2e%2e", "%00", ".sqlite", ".db")

    # Server-alert push limiter: one push per (audience, user, tag) per window. Extra alerts inside the window are
    # counted and delivered as ONE "N more alerts" summary when the window ends, so a flood (probe spike, login
    # abuse, many bug reports) can never become a stream of pushes to a phone.
    ALERT_PUSH_WINDOW_S = 600.0
    alert_push_state: dict[tuple[str, int, str], dict[str, Any]] = {}
    alert_push_lock = threading.Lock()

    def _alert_push_flush(key: tuple[str, int, str], base: dict[str, Any], aud_k: str, uid_k: int | None) -> None:
        with alert_push_lock:
            st = alert_push_state.get(key)
            if not st:
                return
            n_more = int(st.get("suppressed") or 0)
            st["suppressed"] = 0
            st["timer"] = None
            if n_more > 0:
                st["last"] = time.monotonic()
        if n_more > 0:
            summary = dict(base)
            summary["title"] = f"LifeLedger: {n_more} more alert{'s' if n_more != 1 else ''}"
            summary["body"] = "Open LifeLedger and check the Notification Center."
            summary["renotify"] = False
            summary.pop("nid", None)  # a summary stands for several alerts, so it marks none of them
            webpush_mod.dispatch_push_async(store, aud_k, summary, user_id=uid_k)

    def _on_notif_created(created: dict[str, Any]) -> None:
        aud = str(created.get("audience") or "admins").lower()
        target_uid = created.get("target_user_id")
        sev = str(created.get("severity") or "info").lower()
        cat = str(created.get("category") or "system").lower()
        uid_k = int(target_uid) if target_uid is not None else None
        payload = {
            "title": str(created.get("title") or "LifeLedger Alert")[:80],
            "body": str(created.get("message") or "Open LifeLedger to view.")[:200],
            "tab": "checkin" if aud == "all" else ("more" if cat != "bug_report" else "more"),
            "url": "/m/",
            "tag": "ll-sec" if sev in ("security", "critical") else ("ll-bug" if cat == "bug_report" else f"ll-{cat}"),
            "renotify": True,
            "nid": created.get("id"),
        }
        # easter_egg and social kudos already have their own throttles at the call site.
        if cat not in ("easter_egg", "social_kudos"):
            key = (aud, uid_k if uid_k is not None else -1, payload["tag"])
            now_m = time.monotonic()
            with alert_push_lock:
                if len(alert_push_state) > 500:
                    for k_old in [k for k, v in alert_push_state.items() if not v.get("timer") and now_m - float(v.get("last") or 0) > 3600]:
                        alert_push_state.pop(k_old, None)
                st = alert_push_state.setdefault(key, {"last": -1e9, "suppressed": 0, "timer": None})
                if now_m - float(st["last"]) < ALERT_PUSH_WINDOW_S:
                    st["suppressed"] = int(st.get("suppressed") or 0) + 1
                    if st.get("timer") is None:
                        delay = max(1.0, ALERT_PUSH_WINDOW_S - (now_m - float(st["last"])) + 1.0)
                        tm = threading.Timer(delay, _alert_push_flush, args=(key, dict(payload), aud, uid_k))
                        tm.daemon = True
                        st["timer"] = tm
                        tm.start()
                    return
                st["last"] = now_m
        webpush_mod.dispatch_push_async(store, aud, payload, user_id=uid_k, critical=(sev == "critical"))

    store.on_notification_created = _on_notif_created

    def _classify_flag(path_s: str, status_code: int) -> tuple[str, str]:
        pl = (path_s or "").lower()
        if any(p in pl for p in PROBE_PATTERNS):
            return "traversal", "security"
        if status_code == 429:
            return "rate_limited", "warn"
        if status_code >= 500:
            return "server_err", "critical"
        if status_code == 401:
            if "/auth/login" in pl:
                return "login_fail", "warn"
            return "auth_denied", "info"
        if status_code == 403:
            return "forbidden", "warn"
        if status_code == 400:
            return "bad_payload", "info"
        return "none", "info"

    class SyncHandler(BaseHTTPRequestHandler):
        server_version = "LifeLedger"
        sys_version = ""
        timeout = 15

        def version_string(self) -> str:
            return "LifeLedger"

        def send_response(self, code: int, message: str | None = None) -> None:
            self._last_status = int(code)
            super().send_response(code, message)

        def log_message(self, format: str, *args: Any) -> None:
            return

        def _security_headers(self) -> None:
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Permissions-Policy", "geolocation=(self), microphone=(), camera=(), usb=()")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            if trust_proxy and (self.headers.get("X-Forwarded-Proto") or "").strip().lower() == "https":
                self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")

        def _is_static_shell_get(self) -> bool:
            if getattr(self, "command", "") != "GET":
                return False
            p = (urlparse(self.path).path or "/")
            if p.startswith("/m/"):
                return True
            return p in ("/", "/index.html", "/app.js", "/styles.css", "/manifest.webmanifest", "/favicon.ico", "/favicon.svg", "/apple-touch-icon.png", "/robots.txt")

        def _preflight_guard(self, is_auth_endpoint: bool = False) -> bool:
            """Check concurrency slot, temp flood block, and global per-IP rate limit."""
            ip = self._client_ip()
            if general_limiter.is_blocked(f"flood:{ip}"):
                self._send_error("Temporarily blocked due to abusive request volume.", 429, {"retry_after": 60})
                return False
            if self._is_static_shell_get():
                return True
            allowed, newly_blocked = general_limiter.allow(f"ip:{ip}", auto_block_strikes=25, block_seconds=900)
            if not allowed:
                if newly_blocked:
                    general_limiter.block(f"flood:{ip}", 900)
                    try:
                        c = store.connect()
                        try:
                            store.log_event(c, "auto_flood_block", None, None, f"ip={ip} (15m temp block)")
                            if store.get_notif_settings(c).get("notif_on_flood_ban", True):
                                store.create_notification(
                                    c,
                                    "Traffic Spike Auto-Blocked",
                                    f"IP {ip} exceeded rate limits repeatedly and was temporarily blocked for 15 minutes.",
                                    severity="security",
                                    category="security",
                                    audience="admins",
                                    expires_hours=48,
                                )
                        finally:
                            c.close()
                    except Exception:
                        pass
                self._send_error("Too many requests. Please slow down.", 429, {"retry_after": 10})
                return False
            return True

        def _serve_web(self, path: str) -> bool:
            entry = STATIC_FILES.get(path)
            if not entry:
                return False
            fname, ctype = entry
            fpath = (WEB_DIR / fname).resolve()
            if not fpath.is_file() or fpath.parent != WEB_DIR.resolve():
                self._send_error("Web asset missing.", 404)
                return True
            raw = fpath.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self._security_headers()
            self.send_header("Content-Security-Policy", CSP_HEADER)
            self.end_headers()
            self.wfile.write(raw)
            return True

        def _is_mobile_client(self) -> bool:
            cli = (self.headers.get("X-LifeLedger-Client") or "").strip().lower()
            if cli in ("mobile", "pwa", "ios"):
                return True
            ref = (self.headers.get("Referer") or "").strip()
            if ref and "/m/" in ref:
                return True
            return False

        def _send_mobile_blocked(self, as_html: bool = False) -> None:
            if as_html:
                raw = (
                    "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"UTF-8\">"
                    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                    "<title>Mobile Access Disabled</title></head><body>"
                    "<h2>Mobile Access Disabled</h2>"
                    "<p>Mobile PWA access is currently blocked by the server administrator.</p>"
                    "</body></html>"
                ).encode("utf-8")
                self.send_response(403)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Content-Security-Policy", CSP_HEADER)
                self.end_headers()
                self.wfile.write(raw)
                return
            self._send_error("Mobile access is currently blocked by the server administrator.", 403)

        def _serve_pwa(self, path: str) -> bool:
            if path == "/m":
                self.send_response(302)
                self.send_header("Location", "/m/")
                self.end_headers()
                return True
            if not path.startswith("/m/"):
                return False
            if store.is_mobile_blocked():
                as_html = path in ("/m/", "/m/index.html") or "text/html" in (self.headers.get("Accept") or "")
                self._send_mobile_blocked(as_html=as_html)
                return True
            if not PWA_DIR.is_dir():
                self._send_error("Mobile PWA bundle not installed on this server yet.", 404)
                return True
            rel_raw = "index.html" if path in ("/m/", "/m/index.html") else path[3:]
            rel = unquote(rel_raw)
            if (
                not rel
                or "\x00" in rel
                or ".." in rel
                or "\\" in rel
                or rel.startswith("/")
                or any(seg.startswith(".") for seg in rel.split("/"))
            ):
                self._send_error("Forbidden.", 403)
                return True
            pwa_root = PWA_DIR.resolve()
            fpath = (pwa_root / rel).resolve()
            if (
                not str(fpath).startswith(str(pwa_root) + os.sep)
                or fpath.suffix.lower() in BLOCKED_PWA_EXTS
                or not fpath.is_file()
            ):
                self._send_error("PWA asset not found.", 404)
                return True
            ctype = PWA_MIME.get(fpath.suffix.lower(), "application/octet-stream")
            raw = fpath.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(raw)))
            if fpath.name in ("index.html", "sw.js", "pwa_version.json"):
                self.send_header("Cache-Control", "no-store, must-revalidate")
            elif fpath.name in ("manifest.webmanifest", "app.js", "styles.css"):
                self.send_header("Cache-Control", "no-cache, must-revalidate")
            else:
                self.send_header("Cache-Control", "public, max-age=3600")
            if fpath.name == "sw.js":
                self.send_header("Service-Worker-Allowed", "/m/")
            self._security_headers()
            self.send_header("Content-Security-Policy", PWA_CSP_HEADER)
            self.end_headers()
            self.wfile.write(raw)
            return True

        def _serve_plugin_asset(self, path: str) -> None:
            """/m/plugins/<id>/<file>: UI scripts of private plugins. A <script src> cannot send a bearer
            token, so assets are open to anyone who can reach /m/ (plugin UI code must hold no secrets;
            private values stay in the plugin's server-side config.env)."""
            if store.is_mobile_blocked():
                self._send_error("Mobile PWA access is turned off on this server.", 403)
                return
            m = re.fullmatch(r"/m/plugins/([a-z0-9_]+)/(.+)", unquote(path))
            host = plugins_mod.get_host(store.data_dir)
            ok_ids = {r["id"] for r in plugins_mod.active(host)}
            found = host.asset(m.group(1), m.group(2)) if m and m.group(1) in ok_ids else None
            if not found:
                self._send_error("Plugin asset not found.", 404)
                return
            fp, ctype = found
            raw = fp.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", f"{ctype}; charset=utf-8" if ctype.startswith(("text/", "application/javascript")) else ctype)
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-cache, must-revalidate")
            self._security_headers()
            self.send_header("Content-Security-Policy", PWA_CSP_HEADER)
            self.end_headers()
            self.wfile.write(raw)

        def _handle_plugins(self, conn, parsed, method: str) -> None:
            """Private plugins: GET /sync/v1/plugins (list) and /sync/v1/plugins/<id>/... (server_api)."""
            sess = self._require_user(conn)
            if not sess:
                return
            host = plugins_mod.get_host(store.data_dir)
            recs = {r["id"]: r for r in plugins_mod.active(host)}
            is_admin = bool(sess.get("is_full_admin") or sess.get("role") == "admin")
            path = parsed.path
            if path == "/sync/v1/plugins":
                if method != "GET":
                    self._send_error("Method not allowed.", 405)
                    return
                items = [host.public(r, show_errors=is_admin) for r in recs.values() if r["status"] == "ok" or is_admin]
                self._send_json({"ok": True, "api": plugins_mod.API_VERSION, "plugins": items})
                return
            m = re.fullmatch(r"/sync/v1/plugins/([a-z0-9_]+)(/.*)?", path)
            rec = recs.get(m.group(1)) if m else None
            if not rec or not rec.get("server_api"):
                self._send_error("Plugin not found.", 404)
                return
            if rec.get("server_api_auth") == "admin" and not is_admin:
                self._send_error("Full Admin privileges required.", 403)
                return
            qs = {k: v[0] for k, v in parse_qs(parsed.query).items() if v}
            body = self._read_json() if method in ("POST", "PUT") else {}
            user = {"id": sess["user_id"], "username": sess.get("username", ""), "role": sess.get("role", ""), "is_admin": is_admin}
            status, out = host.call(rec["id"], "server", method, (m.group(2) or "/").lstrip("/"), qs, body, extra={"user": user})
            self._send_json(out, status)

        def _cors_headers(self) -> None:
            origin = (self.headers.get("Origin") or "").strip()
            if origin and origin in origins:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Teller-Access-Token, X-Plaid-Access-Token, X-Plaid-Client-Id, X-Plaid-Secret, X-Plaid-Env, X-LifeLedger-Allow-Shrink, X-LifeLedger-Keystore-Create-Only, X-LifeLedger-Client, X-Shortcut-Token")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")

        def _send_json(self, data: Any, status: int = 200) -> None:
            raw = json.dumps(data).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self._security_headers()
            self._cors_headers()
            self.end_headers()
            self.wfile.write(raw)

        def _send_error(self, message: str, status: int = 400, extra: dict[str, Any] | None = None) -> None:
            payload: dict[str, Any] = {"error": message}
            if extra:
                payload.update(extra)
            self._send_json(payload, status=status)

        def _read_json(self, max_bytes: int | None = None, path: str = "") -> dict[str, Any]:
            if self.headers.get("Transfer-Encoding"):
                raise ValueError("Chunked transfer encoding is not permitted.")
            if max_bytes is None:
                medium_cap = MEDIUM_BODY_PATHS.get(path)
                is_large = medium_cap is not None or any(path.startswith(p) for p in LARGE_BODY_PATHS)
                if is_large:
                    auth_hdr = (self.headers.get("Authorization") or "").strip()
                    if not auth_hdr.startswith("Bearer ") or len(auth_hdr) < 16:
                        raise PermissionError("Authentication required before uploading large payloads.")
                    _tmp_conn = store.connect()
                    try:
                        _tok_row = _tmp_conn.execute(
                            "SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.revoked_at = '' AND u.status = 'approved' AND COALESCE(u.is_banned, 0) = 0",
                            (hash_token(auth_hdr[7:].strip()),),
                        ).fetchone()
                        if not _tok_row:
                            raise PermissionError("Invalid or revoked authentication token.")
                    finally:
                        _tmp_conn.close()
                    if medium_cap is not None:
                        max_bytes = medium_cap
                    else:
                        try:
                            max_bytes = min(1024, int(store.get_settings()["max_upload_mb"])) * 1024 * 1024
                        except Exception:
                            max_bytes = 256 * 1024 * 1024
                else:
                    max_bytes = MAX_SMALL_JSON_BYTES
            cl_raw = (self.headers.get("Content-Length") or "0").strip()
            if not cl_raw.isdigit():
                raise ValueError("Invalid Content-Length header.")
            length = int(cl_raw)
            if length < 0:
                raise ValueError("Invalid Content-Length header.")
            if length == 0:
                return {}
            if length > max_bytes:
                limit_label = f"{max_bytes // (1024 * 1024)} MB" if max_bytes >= 1024 * 1024 else f"{max_bytes // 1024} KB"
                raise ValueError(f"Payload too large (max {limit_label}).")
            try:
                raw = self.rfile.read(length).decode("utf-8", errors="strict")
                obj = json.loads(raw) if raw.strip() else {}
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise ValueError("Malformed JSON request body.") from exc
            if not isinstance(obj, dict):
                raise ValueError("JSON body must be an object.")
            return obj

        def _client_ip(self) -> str:
            if trust_proxy:
                cf_ip = (self.headers.get("CF-Connecting-IP") or "").strip()
                if cf_ip:
                    return cf_ip[:64]
                xff = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
                if xff:
                    return xff[:64]
            return (self.client_address[0] if self.client_address else "unknown") or "unknown"

        def _auth_session(self, conn) -> dict[str, Any] | None:
            auth = (self.headers.get("Authorization") or "").strip()
            if not auth.startswith("Bearer "):
                return None
            raw_tok = auth[7:].strip()
            if len(raw_tok) < 16:
                return None
            t_hash = hash_token(raw_tok)
            row = conn.execute(
                """SELECT s.id AS session_id, s.user_id, s.device_id, s.device_name,
                          s.expires_at, s.revoked_at, u.username, u.role, u.status, u.quota_bytes
                   FROM sessions s
                   JOIN users u ON u.id = s.user_id
                   WHERE s.token_hash = ?""",
                (t_hash,),
            ).fetchone()
            if not row:
                return None
            if row["revoked_at"]:
                return None
            if row["status"] != "approved":
                return None
            if row["expires_at"] and row["expires_at"] < now_iso():
                return None
            conn.execute("UPDATE sessions SET last_seen_at = ? WHERE id = ?", (now_iso(), row["session_id"]))
            return dict(row)

        def _require_user(self, conn) -> dict[str, Any] | None:
            if store.is_ip_banned(conn, self._client_ip()):
                self._send_error("Access denied: this IP address is banned.", 403)
                return None
            sess = self._auth_session(conn)
            if not sess:
                self._send_error("Authentication required or session revoked.", 401)
                return None
            urow = conn.execute("SELECT is_banned, ban_reason, can_sync, can_mobile, can_backup FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
            if urow:
                if urow["is_banned"]:
                    self._send_error(f"Account banned{': ' + urow['ban_reason'] if urow['ban_reason'] else '.'}", 403)
                    return None
                sess["can_sync"] = bool(urow["can_sync"] if urow["can_sync"] is not None else 1)
                sess["can_mobile"] = bool(urow["can_mobile"] if urow["can_mobile"] is not None else 1)
                sess["can_backup"] = bool(urow["can_backup"] if urow["can_backup"] is not None else 1)
                if self._is_mobile_client() and not sess["can_mobile"]:
                    self._send_error("Mobile PWA access is disabled for your account.", 403)
                    return None
            eff = store.get_user_effective_role(conn, str(sess.get("role") or "user"))
            sess.update(eff)
            return sess

        def _require_admin(self, conn) -> dict[str, Any] | None:
            sess = self._require_user(conn)
            if not sess:
                return None
            if not sess.get("is_full_admin") and sess.get("role") != "admin":
                self._send_error("Full Admin privileges required.", 403)
                return None
            return sess

        def _require_perm(self, conn, perm: str | tuple[str, ...]) -> dict[str, Any] | None:
            """Allow full Admins or any custom/mod role holding at least one of the requested permissions."""
            sess = self._require_user(conn)
            if not sess:
                return None
            if sess.get("is_full_admin") or sess.get("role") == "admin":
                return sess
            needed = (perm,) if isinstance(perm, str) else tuple(perm)
            held = set(sess.get("permissions") or ())
            if any(p in held for p in needed):
                return sess
            self._send_error(f"Missing required role permission ({', '.join(needed)}).", 403)
            return None

        def _require_any_admin_perm(self, conn) -> dict[str, Any] | None:
            sess = self._require_user(conn)
            if not sess:
                return None
            if sess.get("is_full_admin") or sess.get("is_staff"):
                return sess
            self._send_error("Staff/Admin privileges required.", 403)
            return None

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self._security_headers()
            self._cors_headers()
            self.end_headers()

        def _dispatch_guard(self, fn) -> None:
            t0 = time.monotonic()
            self._last_status = 0
            if not req_slots.acquire(blocking=False):
                self._send_error("Server busy. Please retry shortly.", 503, {"retry_after": 5})
                return
            try:
                if not self._preflight_guard():
                    return
                fn()
            except PermissionError as exc:
                self._send_error(str(exc), 401)
            finally:
                req_slots.release()
                try:
                    raw_path = (urlparse(self.path).path or "/")[:160]
                    # Never log Teller account IDs or any proxy sub-path details
                    if raw_path.startswith("/api/teller-proxy/"):
                        raw_path = "/api/teller-proxy/[redacted]"
                    elif raw_path.startswith("/api/plaid-proxy/"):
                        raw_path = "/api/plaid-proxy/[redacted]"
                    elif raw_path.startswith("/api/mail-proxy/"):
                        raw_path = "/api/mail-proxy/[redacted]"
                    elif raw_path.startswith("/sync/v1/ingest"):
                        raw_path = "/sync/v1/ingest/[redacted]"
                    code = int(getattr(self, "_last_status", 0) or 0)
                    # Don't self-spam the security feed with its own polling endpoint
                    if raw_path != "/sync/v1/admin/security" or code >= 400:
                        ip = self._client_ip()
                        ua = (self.headers.get("User-Agent") or "")[:100].replace("\r", "").replace("\n", "")
                        ms = round((time.monotonic() - t0) * 1000.0, 1)
                        flag, sev = _classify_flag(raw_path, code)
                        entry = {
                            "ts": now_iso(),
                            "ip": ip,
                            "method": str(self.command or "GET")[:10],
                            "path": raw_path,
                            "status": code,
                            "ms": ms,
                            "ua": ua,
                            "flag": flag,
                            "severity": sev,
                        }
                        with req_log_lock:
                            req_logs.appendleft(entry)
                        if flag in ("traversal", "rate_limited", "login_fail", "server_err", "forbidden"):
                            try:
                                c_sec = store.connect()
                                try:
                                    store.record_security_event(c_sec, flag, sev, ip, raw_path, entry["method"], code, ua)
                                    if flag == "traversal" and store.get_notif_settings(c_sec).get("notif_on_probe_spike", True):
                                        day_p = entry["ts"][:10]
                                        nt = f"Suspicious Probe Blocked: {ip}"
                                        if not c_sec.execute("SELECT 1 FROM admin_notifications WHERE title = ? AND created_at >= ? LIMIT 1", (nt, day_p)).fetchone():
                                            store.create_notification(c_sec, nt, f"Blocked suspicious request to '{raw_path}' ({code}) from {ip}.", severity="security", category="security", audience="admins", expires_hours=72)
                                finally:
                                    c_sec.close()
                            except Exception:
                                pass
                except Exception:
                    pass

        def do_GET(self) -> None:
            self._dispatch_guard(self._handle_GET)

        def _handle_plaid_proxy(self, conn, parsed, method: str) -> None:
            path = parsed.path
            db_ov = store.get_plaid_proxy_override(conn)
            pcfg = plaid_proxy.get_plaid_env_config(db_override=db_ov)
            if path == "/api/plaid-proxy/config" and method == "GET":
                can_shared = False
                auth_hdr = self.headers.get("Authorization") or ""
                if auth_hdr.lower().startswith("bearer "):
                    tok_h = auth_hdr[7:].strip()
                    if tok_h:
                        srow = conn.execute(
                            "SELECT u.role, u.can_shared_plaid FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.revoked_at = '' AND s.expires_at >= ?",
                            (hash_token(tok_h), now_iso()),
                        ).fetchone()
                        if srow:
                            can_shared = srow["role"] == "admin" or bool(srow["can_shared_plaid"]) or pcfg["share_host_globally"]
                self._send_json(plaid_proxy.get_public_plaid_info(db_override=db_ov, can_use_shared=can_shared))
                return
            if method != "POST":
                self._send_error("Method not allowed.", 405)
                return
            sess = None
            if pcfg["require_auth"]:
                sess = self._require_user(conn)
                if not sess:
                    return
            user_cid = (self.headers.get("X-Plaid-Client-Id") or "").strip()
            user_sec = (self.headers.get("X-Plaid-Secret") or "").strip()
            user_env = (self.headers.get("X-Plaid-Env") or "production").strip().lower()
            using_user_keys = bool(user_cid and user_sec)
            if using_user_keys:
                if not pcfg["allow_user_keys"]:
                    self._send_error("Per-user Plaid key relay is disabled by the server admin.", 403)
                    return
            else:
                if not pcfg["enabled"]:
                    self._send_error("Use your own free Plaid keys (10 free banks per person at dashboard.plaid.com/signup) — enter them in Settings → Bank Sync.", 403)
                    return
                if not pcfg["share_host_globally"]:
                    if not sess:
                        self._send_error("Sign in first or provide your own free Plaid keys.", 401)
                        return
                    perms = store.get_user_permissions(conn, int(sess["user_id"]))
                    if sess.get("role") != "admin" and not perms.get("can_shared_plaid"):
                        self._send_error("This server shares its 10-bank Plaid key by permission only. Paste your own free Plaid keys (10 free banks at dashboard.plaid.com/signup) in Settings → Bank Sync!", 403)
                        return
            sub_path = path[len("/api/plaid-proxy"):]
            body = self._read_json(path=path)
            token = (self.headers.get("X-Plaid-Access-Token") or "").strip()
            uid = sess["user_id"] if sess else "anon"
            status, raw, ctype = plaid_proxy.forward_plaid_request(
                sub_path,
                body,
                token,
                user_id=uid,
                db_override=db_ov,
                override_client_id=user_cid if using_user_keys else "",
                override_secret=user_sec if using_user_keys else "",
                override_env=user_env if using_user_keys else "",
            )
            self.send_response(status)
            self.send_header("Content-Type", ctype if "json" in ctype.lower() else "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self._security_headers()
            self._cors_headers()
            self.end_headers()
            self.wfile.write(raw)

        def _handle_price_proxy(self, conn, parsed) -> None:
            """Optional Shopping price lookups (Kroger store prices, Open Prices hints). Signed-in users only, stateless, off by default."""
            sess = self._require_user(conn)
            if not sess:
                return
            cfg = price_proxy.get_price_config(db_override=store.get_price_proxy_override(conn))
            path = parsed.path
            qs = {k: v[0] for k, v in parse_qs(parsed.query).items() if v}
            if path == "/sync/v1/prices/info":
                self._send_json(price_proxy.get_public_price_info(db_override=store.get_price_proxy_override(conn)))
                return
            allowed, _ = price_limiter.allow(f"price:{sess['user_id']}")
            if not allowed:
                self._send_error("Too many price lookups. Wait a minute and try again.", 429)
                return
            if path == "/sync/v1/prices/kroger/locations":
                status, payload = price_proxy.kroger_locations(cfg, qs.get("zip", ""), price_proxy.clean_limit(qs.get("limit"), 6))
            elif path == "/sync/v1/prices/kroger/products":
                status, payload = price_proxy.kroger_products(
                    cfg, qs.get("term", ""), qs.get("locationId", ""), qs.get("productId", ""), price_proxy.clean_limit(qs.get("limit"), 6))
            elif path == "/sync/v1/prices/openprices":
                status, payload = price_proxy.open_prices(cfg, qs.get("code", ""), price_proxy.clean_limit(qs.get("limit"), 5, 10))
            else:
                self._send_error("Not found", 404)
                return
            self._send_json(payload, status)

        def _handle_teller_proxy(self, conn, parsed, method: str) -> None:
            path = parsed.path
            db_ov = store.get_teller_proxy_override(conn)
            if path == "/api/teller-proxy/config" and method == "GET":
                self._send_json(get_public_proxy_info(db_override=db_ov))
                return
            pcfg = get_proxy_env_config(db_override=db_ov)
            if pcfg["require_auth"]:
                sess = self._require_user(conn)
                if not sess:
                    return
            sub_path = path[len("/api/teller-proxy"):]
            token = (self.headers.get("X-Teller-Access-Token") or "").strip()
            status, raw, ctype = forward_teller_request(
                method,
                sub_path,
                token,
                parse_qs(parsed.query),
                db_override=db_ov,
            )
            self.send_response(status)
            self.send_header("Content-Type", ctype if "json" in ctype.lower() else "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self._security_headers()
            self._cors_headers()
            self.end_headers()
            self.wfile.write(raw)

        def _handle_mail_proxy(self, conn, parsed, method: str) -> None:
            path = parsed.path
            db_ov = store.get_mail_proxy_override(conn)
            if path == "/api/mail-proxy/config" and method == "GET":
                self._send_json(mail_proxy.get_mail_proxy_info(db_override=db_ov))
                return
            mcfg = mail_proxy.get_mail_proxy_env(db_override=db_ov)
            if not mcfg["enabled"]:
                self._send_error("Mobile Mail Relay is disabled on this server (enable it in Admin Dashboard or set MAIL_PROXY_ENABLED=1 in .env).", 503)
                return
            sess = None
            if mcfg["require_auth"]:
                sess = self._require_user(conn)
                if not sess:
                    return
            ip = self._client_ip()
            uid_key = f"u:{sess['user_id']}" if sess else f"ip:{ip}"
            is_send = path == "/api/mail-proxy/send"
            if is_send:
                allowed_m, _ = limiter.allow(f"mail_send:{uid_key}", auto_block_strikes=10, block_seconds=300)
            else:
                allowed_m, _ = general_limiter.allow(f"mail_read:{uid_key}")
            if not allowed_m:
                self._send_error("Too many mail relay requests. Try again shortly.", 429)
                return
            body = self._read_json(max_bytes=256 * 1024 if is_send else 32 * 1024, path=path)
            try:
                if path == "/api/mail-proxy/folders":
                    out = mail_proxy.list_folders(body)
                elif path == "/api/mail-proxy/messages":
                    out = mail_proxy.list_messages(body)
                elif path == "/api/mail-proxy/message":
                    out = mail_proxy.read_message(body)
                elif path == "/api/mail-proxy/flag":
                    out = mail_proxy.update_flags(body)
                elif path == "/api/mail-proxy/send":
                    out = mail_proxy.send_message(body)
                else:
                    self._send_error("Unknown mail proxy endpoint.", 404)
                    return
            except Exception as exc:
                self._send_error(str(exc), 400)
                return
            raw = json.dumps(out).encode("utf-8")
            self._last_status = 200
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self._security_headers()
            self._cors_headers()
            self.end_headers()
            self.wfile.write(raw)

        def _handle_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            if path in STATIC_FILES:
                self._serve_web(path)
                return
            if path.startswith("/m/plugins/"):
                self._serve_plugin_asset(path)
                return
            if path == "/m" or path.startswith("/m/"):
                self._serve_pwa(path)
                return
            conn = store.connect()
            try:
                if path.startswith("/api/plaid-proxy/"):
                    self._handle_plaid_proxy(conn, parsed, "GET")
                    return
                if path.startswith("/api/teller-proxy/"):
                    self._handle_teller_proxy(conn, parsed, "GET")
                    return
                if path.startswith("/api/mail-proxy/"):
                    self._handle_mail_proxy(conn, parsed, "GET")
                    return
                if path.startswith("/sync/v1/prices/"):
                    self._handle_price_proxy(conn, parsed)
                    return
                if path == "/sync/v1/plugins" or path.startswith("/sync/v1/plugins/"):
                    self._handle_plugins(conn, parsed, "GET")
                    return
                if path == "/sync/v1/auth/capabilities":
                    smtp_on = mailer.is_smtp_configured()
                    self._send_json({
                        "ok": True,
                        "smtp_enabled": smtp_on,
                        "mailer": mailer.get_mailer_status(),
                        "totp_supported": True,
                        "email_otp_supported": smtp_on,
                        "email_reset_supported": smtp_on,
                    })
                    return

                if path == "/sync/v1/auth/password-reset/inspect":
                    ip = self._client_ip()
                    allowed_i, _ = general_limiter.allow(f"pri:{ip}")
                    if not allowed_i:
                        self._send_error("Too many requests.", 429)
                        return
                    raw_tok = str((parse_qs(parsed.query).get("token") or [""])[0]).strip()
                    if len(raw_tok) < 20:
                        self._send_json({"ok": False, "valid": False, "error": "Invalid reset token."}, 400)
                        return
                    th = hash_token(raw_tok)
                    trow = conn.execute(
                        "SELECT rt.*, u.auth_mode, u.auth_salt, u.auth_iters FROM password_reset_tokens rt JOIN users u ON u.id = rt.user_id WHERE rt.token_hash = ?",
                        (th,),
                    ).fetchone()
                    if not trow or trow["used_at"]:
                        self._send_json({"ok": False, "valid": False, "error": "Reset link/token is invalid or already used."}, 400)
                        return
                    exp_dt = dt.datetime.fromisoformat(str(trow["expires_at"]).replace("Z", "+00:00"))
                    if dt.datetime.now(dt.timezone.utc) > exp_dt:
                        self._send_json({"ok": False, "valid": False, "error": "Reset link/token has expired."}, 400)
                        return
                    self._send_json({
                        "ok": True,
                        "valid": True,
                        "auth_mode": trow["auth_mode"] or "two_password",
                        "auth_salt": trow["auth_salt"] or "",
                        "auth_iters": int(trow["auth_iters"] or 310000),
                    })
                    return

                if path == "/sync/v1/auth/params":
                    ip = self._client_ip()
                    allowed_p, _ = general_limiter.allow(f"ap:{ip}")
                    if not allowed_p:
                        self._send_error("Too many requests.", 429)
                        return
                    uname = str((parse_qs(parsed.query).get("username") or [""])[0]).strip()
                    row = conn.execute("SELECT auth_mode, auth_salt, auth_iters FROM users WHERE username = ?", (uname,)).fetchone() if uname else None
                    if row and row["auth_mode"] == "single_password" and row["auth_salt"]:
                        self._send_json({
                            "auth_mode": "single_password",
                            "auth_salt": row["auth_salt"],
                            "auth_iters": int(row["auth_iters"] or 310000),
                        })
                    else:
                        # Anti-enumeration: return deterministic dummy salt & default mode
                        import base64 as _b64
                        dummy_key = str(getattr(store, "db_path", "ll")).encode("utf-8")
                        ds = _b64.b64encode(hmac.new(dummy_key, uname.lower().encode("utf-8"), hashlib.sha256).digest()[:16]).decode("ascii")
                        self._send_json({
                            "auth_mode": "two_password",
                            "auth_salt": ds,
                            "auth_iters": 310000,
                        })
                    return

                if path == "/sync/v1/changelog":
                    self._send_json({"version": SERVER_VERSION, "entries": SERVER_CHANGELOG})
                    return

                if path == "/sync/v1/health":
                    cfg = store.get_settings(conn)
                    m_blocked = store.is_mobile_blocked(conn)
                    u_cnt = int(conn.execute("SELECT COUNT(*) FROM users").fetchone()[0])
                    max_u = int(cfg["max_users"])
                    pub_su = bool(cfg["public_signup_enabled"])
                    self._send_json({
                        "ok": True,
                        "service": "LifeLedger E2EE Sync Relay",
                        "version": SERVER_VERSION,
                        "e2ee_only": True,
                        "shared_password": False,
                        "max_revisions": cfg["max_revisions"],
                        "max_backups_per_user": cfg["max_backups_per_user"],
                        "default_quota_mb": cfg["default_quota_mb"],
                        "max_upload_mb": cfg["max_upload_mb"],
                        "max_users": max_u,
                        "user_count": u_cnt,
                        "users_full": bool(max_u > 0 and u_cnt >= max_u),
                        "public_signup_enabled": pub_su,
                        "pwa_enabled": PWA_DIR.is_dir() and not m_blocked,
                        "mobile_blocked": m_blocked,
                        "pwa_version": _read_pwa_version(),
                        "pwa_force_reload_token": (mfr := store.get_mobile_force_reload(conn))["token"],
                        "pwa_force_reload_at": mfr["at"],
                        "approval_required": not pub_su,
                        "smtp_enabled": mailer.is_smtp_configured(),
                        "mail_proxy": mail_proxy.get_mail_proxy_info(db_override=store.get_mail_proxy_override(conn)),
                        "plaid_proxy": plaid_proxy.get_public_plaid_info(db_override=store.get_plaid_proxy_override(conn)),
                        "teller_proxy": get_public_proxy_info(db_override=store.get_teller_proxy_override(conn)),
                    })
                    return

                if path.startswith("/sync/v1/") and self._is_mobile_client() and store.is_mobile_blocked(conn):
                    self._send_mobile_blocked(as_html=False)
                    return


                if path == "/sync/v1/me":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    used = store.get_user_storage_bytes(conn, sess["user_id"])
                    latest_rev = int(conn.execute("SELECT COALESCE(MAX(rev), 0) FROM sync_blobs WHERE user_id = ?", (sess["user_id"],)).fetchone()[0])
                    u_row = conn.execute("SELECT auth_mode, auth_salt, auth_iters, email, totp_enabled, email_otp_enabled FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
                    rem_bc = int(conn.execute("SELECT COUNT(*) FROM backup_codes WHERE user_id = ? AND (used_at = '' OR used_at IS NULL)", (sess["user_id"],)).fetchone()[0])
                    _q_bytes = max(1, int(sess["quota_bytes"]))
                    _q_pct = round((used / _q_bytes) * 100.0, 1)
                    _q_status = "over" if used >= _q_bytes else ("critical" if _q_pct >= 95 else ("warning" if _q_pct >= 80 else "ok"))
                    self._send_json({
                        "user_id": sess["user_id"],
                        "username": sess["username"],
                        "role": sess["role"],
                        "role_name": sess.get("role_name", "User"),
                        "role_color": sess.get("role_color", "#6b7280"),
                        "permissions": sess.get("permissions", []),
                        "is_staff": bool(sess.get("is_staff")),
                        "is_full_admin": bool(sess.get("is_full_admin")),
                        "available_permissions": ALL_PERMISSIONS if sess.get("is_staff") else [],
                        "status": sess["status"],
                        "auth_mode": (u_row["auth_mode"] if u_row else "two_password") or "two_password",
                        "auth_salt": (u_row["auth_salt"] if u_row else "") or "",
                        "auth_iters": int((u_row["auth_iters"] if u_row else 310000) or 310000),
                        "email": (u_row["email"] if u_row else "") or "",
                        "totp_enabled": bool(u_row["totp_enabled"]) if u_row else False,
                        "email_otp_enabled": bool(u_row["email_otp_enabled"]) if u_row else False,
                        "backup_codes_remaining": rem_bc,
                        "smtp_enabled": mailer.is_smtp_configured(),
                        "device_id": sess["device_id"],
                        "device_name": sess["device_name"],
                        "session_id": sess["session_id"],
                        "latest_rev": latest_rev,
                        "storage_bytes": used,
                        "quota_bytes": sess["quota_bytes"],
                        "quota_pct": _q_pct,
                        "quota_status": _q_status,
                    })
                    return

                if path == "/sync/v1/me/2fa":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    u_row = conn.execute("SELECT email, totp_enabled, email_otp_enabled FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
                    rem_bc = int(conn.execute("SELECT COUNT(*) FROM backup_codes WHERE user_id = ? AND (used_at = '' OR used_at IS NULL)", (sess["user_id"],)).fetchone()[0])
                    smtp_on = mailer.is_smtp_configured()
                    self._send_json({
                        "ok": True,
                        "email": (u_row["email"] if u_row else "") or "",
                        "totp_enabled": bool(u_row["totp_enabled"]) if u_row else False,
                        "email_otp_enabled": bool(u_row["email_otp_enabled"]) if u_row else False,
                        "backup_codes_remaining": rem_bc,
                        "smtp_enabled": smtp_on,
                    })
                    return

                if path == "/sync/v1/devices":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    now_s = now_iso()
                    rows = conn.execute(
                        """SELECT id, device_id, device_name, created_at, last_seen_at, expires_at, revoked_at
                           FROM sessions WHERE user_id = ?
                           ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END,
                                    CASE WHEN (revoked_at = '' OR revoked_at IS NULL) AND expires_at >= ? THEN 0 ELSE 1 END,
                                    last_seen_at DESC, id DESC
                           LIMIT 200""",
                        (sess["user_id"], sess["session_id"], now_s),
                    ).fetchall()
                    grouped: dict[str, dict[str, Any]] = {}
                    raw_active = 0
                    revoked_cnt = 0
                    for r in rows:
                        rd = dict(r)
                        is_act = (not rd.get("revoked_at")) and (str(rd.get("expires_at") or "") >= now_s)
                        if is_act:
                            raw_active += 1
                        else:
                            revoked_cnt += 1
                            continue
                        is_cur = int(rd["id"]) == int(sess["session_id"])
                        gkey = _device_group_key(rd.get("device_id"), rd.get("device_name"))
                        if gkey not in grouped:
                            grouped[gkey] = {**rd, "is_current": is_cur, "is_active": True, "duplicate_count": 0}
                        else:
                            grouped[gkey]["duplicate_count"] += 1
                            if is_cur:
                                dup_c = grouped[gkey]["duplicate_count"]
                                grouped[gkey] = {**rd, "is_current": True, "is_active": True, "duplicate_count": dup_c}
                    out = list(grouped.values())
                    dup_total = max(0, raw_active - len(out))
                    self._send_json({
                        "devices": out,
                        "unique_active_count": len(out),
                        "raw_active_count": raw_active,
                        "duplicate_sessions_count": dup_total,
                        "revoked_count": revoked_cnt,
                    })
                    return

                if path == "/sync/v1/keystore":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not sess.get("can_sync", True):
                        self._send_error("Sync permission is disabled for this account.", 403)
                        return
                    row = conn.execute("SELECT * FROM keystores WHERE user_id = ?", (sess["user_id"],)).fetchone()
                    if not row:
                        self._send_json({"exists": False})
                        return
                    d = dict(row)
                    d.pop("user_id", None)
                    self._send_json({"exists": True, "keystore": d})
                    return

                if path == "/sync/v1/blobs/latest":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not sess.get("can_sync", True):
                        self._send_error("Sync permission is disabled for this account.", 403)
                        return
                    row = conn.execute(
                        """SELECT rev, device_id, key_epoch, schema_version, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at
                           FROM sync_blobs WHERE user_id = ? ORDER BY rev DESC LIMIT 1""",
                        (sess["user_id"],),
                    ).fetchone()
                    if not row:
                        self._send_json({"exists": False, "latest_rev": 0})
                        return
                    self._send_json({"exists": True, "latest_rev": int(row["rev"]), "blob": dict(row)})
                    return

                if path == "/sync/v1/blobs":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not sess.get("can_sync", True):
                        self._send_error("Sync permission is disabled for this account.", 403)
                        return
                    rows = conn.execute(
                        """SELECT rev, device_id, key_epoch, schema_version, ciphertext_sha256, size_bytes, created_at
                           FROM sync_blobs WHERE user_id = ? ORDER BY rev DESC LIMIT 50""",
                        (sess["user_id"],),
                    ).fetchall()
                    latest_rev = int(rows[0]["rev"]) if rows else 0
                    self._send_json({"latest_rev": latest_rev, "revisions": [dict(r) for r in rows]})
                    return

                m_blob = re.fullmatch(r"/sync/v1/blobs/(\d+)", path)
                if m_blob:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    rev = int(m_blob.group(1))
                    row = conn.execute(
                        """SELECT rev, device_id, key_epoch, schema_version, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at
                           FROM sync_blobs WHERE user_id = ? AND rev = ?""",
                        (sess["user_id"], rev),
                    ).fetchone()
                    if not row:
                        self._send_error("Revision not found.", 404)
                        return
                    self._send_json({"blob": dict(row)})
                    return

                if path == "/sync/v1/backups":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not sess.get("can_backup", True):
                        self._send_error("Cloud backup permission is disabled for this account.", 403)
                        return
                    cfg = store.get_settings(conn)
                    rows = conn.execute(
                        """SELECT id, label, key_epoch, schema_version, ciphertext_sha256, size_bytes, created_at
                           FROM sync_backups WHERE user_id = ? ORDER BY id DESC""",
                        (sess["user_id"],),
                    ).fetchall()
                    self._send_json({
                        "backups": [dict(r) for r in rows],
                        "count": len(rows),
                        "max_backups": cfg["max_backups_per_user"],
                    })
                    return

                m_bak = re.fullmatch(r"/sync/v1/backups/(\d+)", path)
                if m_bak:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    bid = int(m_bak.group(1))
                    row = conn.execute(
                        """SELECT id, label, key_epoch, schema_version, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at
                           FROM sync_backups WHERE user_id = ? AND id = ?""",
                        (sess["user_id"], bid),
                    ).fetchone()
                    if not row:
                        self._send_error("Backup not found.", 404)
                        return
                    self._send_json({"backup": dict(row)})
                    return

                m_att = re.fullmatch(r"/sync/v1/attachments/([a-zA-Z0-9._-]{4,96})", path)
                if m_att:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    bid = m_att.group(1)
                    row = conn.execute(
                        """SELECT blob_id, key_epoch, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at
                           FROM sync_attachments WHERE user_id = ? AND blob_id = ?""",
                        (sess["user_id"], bid),
                    ).fetchone()
                    if not row:
                        self._send_error("Attachment not found.", 404)
                        return
                    self._send_json({"attachment": dict(row)})
                    return

                # --- MASTER-WHITELISTED SHARED HUNTER CRASH OUT SYNC ---
                if path == "/sync/v1/hunter/status":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    allowed = store.is_hunter_sync_allowed(conn, int(sess["user_id"]))
                    cnt = int(conn.execute("SELECT COUNT(*) FROM shared_hunter_logs").fetchone()[0]) if allowed else 0
                    self._send_json({"ok": True, "allowed": allowed, "count": cnt})
                    return

                if path == "/sync/v1/hunter/logs":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.is_hunter_sync_allowed(conn, int(sess["user_id"])):
                        self._send_error("Account is not on the server master whitelist for Hunter Crash Out sync.", 403)
                        return
                    self._send_json({"ok": True, **store.list_shared_hunter_logs(conn, 250)})
                    return

                if path == "/sync/v1/admin/hunter-sync":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    rows = conn.execute(
                        "SELECT id, username, role, status, can_hunter_sync FROM users ORDER BY username COLLATE NOCASE ASC"
                    ).fetchall()
                    cnt = int(conn.execute("SELECT COUNT(*) FROM shared_hunter_logs").fetchone()[0])
                    self._send_json({"ok": True, "users": [dict(r) for r in rows], "log_count": cnt})
                    return

                # --- OPT-IN COMMUNITY / MEMBER PROFILES (ZERO-KNOWLEDGE SAFE SUMMARY ONLY) ---
                if path == "/sync/v1/community/status":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    cfg_s = store.get_settings(conn)
                    uid_s = int(sess["user_id"])
                    fols = store.list_community_follows(conn, uid_s)
                    self._send_json({
                        "enabled": bool(cfg_s.get("community_enabled", False)),
                        "user_id": uid_s,
                        "my_user_id": uid_s,
                        "my_profile": store.get_community_profile(conn, uid_s),
                        "pending_follow_requests": len(fols["pending_requests"]),
                        "following_count": len([f for f in fols["following"] if f["status"] == "accepted"]),
                        "followers_count": len(fols["followers"]),
                    })
                    return

                if path == "/sync/v1/community/feed":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    qs = parse_qs(parsed.query)
                    filt = (qs.get("filter", ["all"])[0] or "all").strip().lower()
                    lim_r = (qs.get("limit", ["60"])[0] or "60").strip()
                    lim = int(lim_r) if lim_r.isdigit() else 60
                    self._send_json({"items": store.build_community_feed(conn, int(sess["user_id"]), filt=filt, limit=lim)})
                    return

                if path == "/sync/v1/community/leaderboards":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    qs = parse_qs(parsed.query)
                    metric = (qs.get("metric", ["dg_rounds"])[0] or "dg_rounds").strip().lower()
                    self._send_json(store.get_community_leaderboards(conn, int(sess["user_id"]), metric=metric))
                    return

                if path == "/sync/v1/community/follows":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    self._send_json(store.list_community_follows(conn, int(sess["user_id"])))
                    return

                if path == "/sync/v1/community/comments":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    qs = parse_qs(parsed.query)
                    tuid_r = (qs.get("target_user_id", [""])[0] or "").strip()
                    ik = (qs.get("item_key", [""])[0] or "").strip()
                    if not tuid_r.isdigit() or not ik:
                        self._send_error("target_user_id and item_key are required.", 400)
                        return
                    if not store.get_public_community_member(conn, int(tuid_r), int(sess["user_id"])):
                        self._send_error("Profile is private or not found.", 404)
                        return
                    self._send_json({"comments": store.list_community_comments(conn, int(tuid_r), ik)})
                    return

                if path == "/sync/v1/community/kudos":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    qs = parse_qs(parsed.query)
                    tuid_k = (qs.get("target_user_id", [""])[0] or "").strip()
                    ik_k = (qs.get("item_key", [""])[0] or "").strip()
                    if not tuid_k.isdigit() or not ik_k:
                        self._send_error("target_user_id and item_key are required.", 400)
                        return
                    if not store.get_public_community_member(conn, int(tuid_k), int(sess["user_id"])):
                        self._send_error("Profile is private or not found.", 404)
                        return
                    self._send_json({"kudos": store.list_kudos(conn, int(tuid_k), ik_k)})
                    return

                if path == "/sync/v1/community/courses":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    srv_cfg = store.get_settings(conn)
                    if not srv_cfg.get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    self._send_json({
                        "enabled": True,
                        "auto_sync_courses": bool(srv_cfg.get("auto_sync_courses", True)),
                        "courses": store.list_shared_courses(conn),
                    })
                    return

                if path == "/sync/v1/community/course-changes/mine":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    self._send_json({"changes": store.list_my_course_changes(conn, int(sess["user_id"]))})
                    return

                if path == "/sync/v1/community/rounds/pending":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_json({"enabled": False, "tags": []})
                        return
                    self._send_json({
                        "enabled": True,
                        "tags": store.list_pending_round_tags(conn, int(sess["user_id"])),
                        "auto_approved": store.list_approved_unsynced_round_tags(conn, int(sess["user_id"])),
                        "retracted": store.list_retracted_round_tags(conn, int(sess["user_id"])),
                    })
                    return

                # --- DISC GOLF COLLABORATION ROOMS (GET) ---
                if path == "/sync/v1/dg-rooms":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_json({"enabled": False, "rooms": [], "users": []})
                        return
                    self._send_json({
                        "enabled": True,
                        "my_user_id": int(sess["user_id"]),
                        "rooms": store.list_dg_collab_rooms(conn, int(sess["user_id"])),
                        "users": store.list_dg_collab_users(conn, int(sess["user_id"])),
                    })
                    return

                m_dgr_get = re.fullmatch(r"/sync/v1/dg-rooms/(\d+)", path)
                if m_dgr_get:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    room = store.get_dg_collab_room(conn, int(m_dgr_get.group(1)), int(sess["user_id"]))
                    if not room:
                        self._send_error("Collab room not found or access denied.", 404)
                        return
                    self._send_json({"enabled": True, "room": room})
                    return

                if path == "/sync/v1/community/rounds/sent":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_json({"enabled": False, "tags": []})
                        return
                    self._send_json({
                        "enabled": True,
                        "tags": store.list_sent_round_tags(conn, int(sess["user_id"])),
                    })
                    return

                if path == "/sync/v1/community/members":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Member Profiles are disabled by your server admin.", 403)
                        return
                    self._send_json({
                        "enabled": True,
                        "members": store.list_public_community_members(conn, viewer_user_id=int(sess["user_id"])),
                        "dummy_players": store.list_dummy_players(conn, include_claimed=True, include_admin=False),
                    })
                    return

                if path == "/sync/v1/community/dummy-players":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Member Profiles are disabled by your server admin.", 403)
                        return
                    self._send_json({
                        "enabled": True,
                        "dummy_players": store.list_dummy_players(conn, include_claimed=True, include_admin=False),
                    })
                    return

                if path == "/sync/v1/admin/course-changes":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    qs_cc = parse_qs(parsed.query)
                    st_cc = (qs_cc.get("status", ["open"])[0] or "open").strip().lower()
                    if st_cc not in ("open", "auto", "kept", "reverted", "undone", "all"):
                        st_cc = "open"
                    self._send_json({"changes": store.list_course_changes(conn, st_cc), "open_count": store.count_open_course_changes(conn)})
                    return

                if path == "/sync/v1/admin/dummy-players":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    urows = conn.execute(
                        "SELECT id, username, status FROM users WHERE status = 'approved' ORDER BY LOWER(username) ASC"
                    ).fetchall()
                    self._send_json({
                        "dummy_players": store.list_dummy_players(conn, include_claimed=True, include_admin=True),
                        "users": [dict(r) for r in urows],
                    })
                    return

                if path == "/sync/v1/admin/social":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    qs = parse_qs(parsed.query)
                    tag_st = (qs.get("tag_status", ["all"])[0] if isinstance(qs.get("tag_status"), list) else str(qs.get("tag_status") or "all")).strip().lower()
                    self._send_json(store.admin_list_social_overview(conn, tag_status=tag_st))
                    return

                m_comm = re.fullmatch(r"/sync/v1/community/members/(-?\d+)", path)
                if m_comm:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Member Profiles are disabled by your server admin.", 403)
                        return
                    prof = store.get_public_community_member(conn, int(m_comm.group(1)), int(sess["user_id"]))
                    if not prof:
                        self._send_error("Public member profile not found.", 404)
                        return
                    self._send_json({"member": prof})
                    return

                # --- ADMIN ENDPOINTS (STRICTLY ACCOUNT & STORAGE METADATA ONLY) ---
                if path == "/sync/v1/links":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    uid = int(sess["user_id"])
                    rows = conn.execute(
                        """SELECT l.*,
                                  r.username AS req_name,
                                  t.username AS tgt_name
                           FROM account_links l
                           JOIN users r ON r.id = l.requester_user_id
                           JOIN users t ON t.id = l.target_user_id
                           WHERE l.requester_user_id = ? OR l.target_user_id = ?
                           ORDER BY l.id DESC""",
                        (uid, uid),
                    ).fetchall()
                    out = []
                    for r in rows:
                        is_inc = int(r["target_user_id"]) == uid
                        out.append({
                            "id": int(r["id"]),
                            "status": r["status"],
                            "direction": "incoming" if is_inc else "outgoing",
                            "partner_user_id": int(r["requester_user_id"] if is_inc else r["target_user_id"]),
                            "partner_username": r["req_name"] if is_inc else r["tgt_name"],
                            "scopes": json.loads(r["scopes_json"] or "[]"),
                            "created_at": r["created_at"],
                            "updated_at": r["updated_at"],
                        })
                    self._send_json({"links": out})
                    return

                m_lk_blob = re.fullmatch(r"/sync/v1/links/(\d+)/blobs/latest", path)
                if m_lk_blob:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    lid = int(m_lk_blob.group(1))
                    uid = int(sess["user_id"])
                    lrow = conn.execute("SELECT * FROM account_links WHERE id = ? AND status = 'accepted'", (lid,)).fetchone()
                    if not lrow or uid not in (int(lrow["requester_user_id"]), int(lrow["target_user_id"])):
                        self._send_error("Link not found or not accepted.", 403)
                        return
                    brow = conn.execute("SELECT * FROM link_shared_blobs WHERE link_id = ? ORDER BY rev DESC LIMIT 1", (lid,)).fetchone()
                    if not brow:
                        self._send_json({"exists": False, "latest_rev": 0, "blob": None})
                        return
                    self._send_json({"exists": True, "latest_rev": int(brow["rev"]), "blob": dict(brow)})
                    return

                if path == "/sync/v1/admin/overview":
                    adm = self._require_any_admin_perm(conn)
                    if not adm:
                        return
                    counts = {"total": 0, "pending": 0, "approved": 0, "rejected": 0, "disabled": 0}
                    for r in conn.execute("SELECT status, COUNT(*) AS cnt FROM users GROUP BY status").fetchall():
                        st = r["status"]
                        counts[st] = int(r["cnt"])
                        counts["total"] += int(r["cnt"])
                    active_sessions = int(conn.execute("SELECT COUNT(DISTINCT user_id || '|' || CASE WHEN LOWER(TRIM(device_name)) IN ('web console','browser','web browser','desktop browser','chrome','safari','firefox','edge') THEN 'name:' || LOWER(TRIM(device_name)) ELSE COALESCE(NULLIF(device_id, ''), LOWER(TRIM(device_name))) END) FROM sessions WHERE revoked_at = '' AND expires_at >= ?", (now_iso(),)).fetchone()[0])
                    blob_bytes = int(conn.execute("SELECT COALESCE(SUM(size_bytes), 0) FROM sync_blobs").fetchone()[0])
                    att_bytes = int(conn.execute("SELECT COALESCE(SUM(size_bytes), 0) FROM sync_attachments").fetchone()[0])
                    bak_bytes = int(conn.execute("SELECT COALESCE(SUM(size_bytes), 0) FROM sync_backups").fetchone()[0])
                    self._send_json({
                        "users": counts,
                        "active_sessions": active_sessions,
                        "total_storage_bytes": blob_bytes + att_bytes + bak_bytes,
                        "metadata_only": True,
                    })
                    return

                if path == "/sync/v1/admin/roles":
                    adm = self._require_perm(conn, ("manage_roles", "manage_users"))
                    if not adm:
                        return
                    self._send_json({
                        "roles": store.list_roles(conn),
                        "available_permissions": ALL_PERMISSIONS,
                    })
                    return

                if path == "/sync/v1/admin/backups/settings":
                    adm = self._require_perm(conn, "manage_backups")
                    if not adm:
                        return
                    self._send_json({
                        "ok": True,
                        "settings": store.get_auto_backup_settings(conn),
                        "backups": store.list_server_backups(),
                    })
                    return

                if path == "/sync/v1/admin/settings":
                    adm = self._require_perm(conn, ("manage_limits", "manage_updates", "view_database"))
                    if not adm:
                        return
                    self._send_json({"settings": store.get_settings(conn), "metadata_only": True})
                    return

                if path == "/sync/v1/admin/database":
                    adm = self._require_perm(conn, "view_database")
                    if not adm:
                        return
                    qs = parse_qs(parsed.query)
                    uf_raw = (qs.get("user_id", [""])[0] or "").strip()
                    user_filter = int(uf_raw) if uf_raw.isdigit() else None
                    lim_raw = (qs.get("limit", ["80"])[0] or "80").strip()
                    lim = int(lim_raw) if lim_raw.isdigit() else 80
                    self._send_json(store.get_database_overview(conn, user_filter=user_filter, limit=lim))
                    return

                if path == "/sync/v1/admin/backups":
                    adm = self._require_perm(conn, ("manage_backups", "view_database"))
                    if not adm:
                        return
                    self._send_json({
                        "settings": store.get_auto_backup_settings(conn),
                        "backups": store.list_server_backups(),
                    })
                    return

                # --- SERVER-ONLY FULL GIT REPOSITORY ARCHIVE (DEV OPT-IN, OFF BY DEFAULT) ---
                if path == "/sync/v1/admin/repo-archives":
                    adm = self._require_perm(conn, ("manage_backups", "view_database", "manage_updates"))
                    if not adm:
                        return
                    from . import repo_archive as ra_mod
                    st = store.get_settings(conn)
                    info = ra_mod.list_archives(store.data_dir)
                    self._send_json({
                        "enabled": bool(st.get("dev_repo_archive_enabled", False)),
                        "auto_daily": bool(st.get("dev_repo_archive_auto_daily", True)),
                        "target": str(st.get("dev_repo_archive_target", "both")),
                        "keep": int(st.get("dev_repo_archive_keep", 5)),
                        **info,
                    })
                    return

                m_ra_dl = re.fullmatch(r"/sync/v1/admin/repo-archives/([A-Za-z0-9._-]+)/download", path)
                if m_ra_dl:
                    adm = self._require_perm(conn, ("manage_backups", "manage_updates"))
                    if not adm:
                        return
                    from . import repo_archive as ra_mod
                    fpath = ra_mod.resolve_archive_path(store.data_dir, m_ra_dl.group(1))
                    if not fpath:
                        self._send_error("Repo archive not found.", 404)
                        return
                    raw = fpath.read_bytes()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/octet-stream")
                    self.send_header("Content-Disposition", f'attachment; filename="{fpath.name}"')
                    self.send_header("Content-Length", str(len(raw)))
                    self._send_security_headers()
                    self.end_headers()
                    self.wfile.write(raw)
                    return

                if path == "/sync/v1/admin/dependencies":
                    adm = self._require_perm(conn, "manage_updates")
                    if not adm:
                        return
                    self._send_json(deps_mod.get_dependency_status())
                    return

                m_dscr = re.fullmatch(r"/sync/v1/admin/dependencies/script/(install-server\.sh|install-server\.bat|requirements\.txt)", path)
                if m_dscr:
                    adm = self._require_perm(conn, "manage_updates")
                    if not adm:
                        return
                    fname = m_dscr.group(1)
                    root_dir = Path(__file__).resolve().parent.parent
                    fpath = (root_dir / fname) if fname == "requirements.txt" else (root_dir / "scripts" / fname)
                    if not fpath.is_file():
                        self._send_error("Installer script not found.", 404)
                        return
                    data = fpath.read_bytes()
                    self.send_response(200)
                    self._security_headers()
                    self.send_header("Content-Type", "text/plain; charset=utf-8")
                    self.send_header("Content-Disposition", f'attachment; filename="{fname}"')
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return

                if path == "/sync/v1/admin/updates/status":
                    adm = self._require_perm(conn, "manage_updates")
                    if not adm:
                        return
                    qs = parse_qs(parsed.query)
                    do_fetch = (qs.get("fetch", ["0"])[0] in ("1", "true", "yes"))
                    req_br = str(qs.get("branch", [""])[0] or "").strip()
                    res_u = get_updater_status(store, fetch=do_fetch, target_branch=req_br)
                    res_u["auto_updater"] = auto_updater_mod.get_meta()
                    res_u["settings"] = store.get_settings(conn)
                    self._send_json(res_u)
                    return

                if path == "/sync/v1/admin/users":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles", "delete_users", "view_database", "manage_notifications"))
                    if not adm:
                        return
                    # Explicitly select metadata columns only — NEVER touch ciphertext, keys, or hashes.
                    rows = conn.execute(
                        """SELECT u.id, u.username, u.role, u.status, u.quota_bytes,
                                  u.can_sync, u.can_mobile, u.can_backup, u.can_shared_plaid, u.can_hunter_sync, u.is_banned, u.ban_reason, u.banned_at, u.last_ip,
                                  u.created_at, u.approved_at, u.last_login_at, u.last_sync_at,
                                  (SELECT COUNT(DISTINCT CASE WHEN LOWER(TRIM(s.device_name)) IN ('web console','browser','web browser','desktop browser','chrome','safari','firefox','edge') THEN 'name:' || LOWER(TRIM(s.device_name)) ELSE COALESCE(NULLIF(s.device_id, ''), LOWER(TRIM(s.device_name))) END) FROM sessions s WHERE s.user_id = u.id AND s.revoked_at = '' AND s.expires_at >= ?) AS active_devices,
                                  (SELECT COALESCE(MAX(b.rev), 0) FROM sync_blobs b WHERE b.user_id = u.id) AS latest_rev,
                                  (SELECT COUNT(*) FROM sync_blobs b WHERE b.user_id = u.id) AS blob_count,
                                  (SELECT COALESCE(SUM(b.size_bytes), 0) FROM sync_blobs b WHERE b.user_id = u.id) +
                                  (SELECT COALESCE(SUM(k.size_bytes), 0) FROM sync_backups k WHERE k.user_id = u.id) +
                                  (SELECT COALESCE(SUM(a.size_bytes), 0) FROM sync_attachments a WHERE a.user_id = u.id) AS storage_bytes,
                                  (SELECT COUNT(*) FROM sync_backups k WHERE k.user_id = u.id) AS backup_count
                           FROM users u
                           ORDER BY CASE u.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, u.id ASC""",
                        (now_iso(),),
                    ).fetchall()
                    self._send_json({"users": [dict(r) for r in rows], "metadata_only": True})
                    return

                if path == "/sync/v1/admin/ip-bans":
                    adm = self._require_perm(conn, "manage_ip_bans")
                    if not adm:
                        return
                    self._send_json({"ip_bans": store.list_ip_bans(conn)})
                    return

                if path == "/sync/v1/admin/mobile-access":
                    adm = self._require_perm(conn, ("manage_proxies", "manage_updates"))
                    if not adm:
                        return
                    self._send_json({"mobile_blocked": store.is_mobile_blocked(conn)})
                    return

                if path == "/sync/v1/admin/mail-proxy":
                    adm = self._require_perm(conn, ("manage_proxies", "manage_updates"))
                    if not adm:
                        return
                    db_ov = store.get_mail_proxy_override(conn)
                    self._send_json(mail_proxy.get_mail_proxy_info(db_override=db_ov))
                    return

                if path == "/sync/v1/admin/plaid-proxy":
                    adm = self._require_perm(conn, "manage_proxies")
                    if not adm:
                        return
                    p_ov = store.get_plaid_proxy_override(conn)
                    self._send_json(plaid_proxy.get_public_plaid_info(db_override=p_ov, include_admin_fields=True))
                    return

                if path == "/sync/v1/admin/price-proxy":
                    adm = self._require_perm(conn, "manage_proxies")
                    if not adm:
                        return
                    self._send_json(price_proxy.get_public_price_info(db_override=store.get_price_proxy_override(conn), include_admin_fields=True))
                    return

                if path == "/sync/v1/admin/teller-proxy":
                    adm = self._require_perm(conn, "manage_proxies")
                    if not adm:
                        return
                    t_ov = store.get_teller_proxy_override(conn)
                    self._send_json(get_public_proxy_info(db_override=t_ov, include_admin_fields=True))
                    return

                if path == "/sync/v1/notifications":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    notes = store.list_notifications_for_user(conn, sess["user_id"], sess["role"])
                    self._send_json({
                        "notifications": notes,
                        "unread_count": sum(1 for n in notes if not n.get("read")),
                        "state_sync": True,
                    })
                    return

                if path == "/sync/v1/push/status":
                    sess = None
                    auth_hdr = str(self.headers.get("Authorization") or "")
                    if auth_hdr.startswith("Bearer "):
                        raw_tok = auth_hdr[7:].strip()
                        if raw_tok:
                            trow = conn.execute(
                                """SELECT s.id AS session_id, s.user_id, u.role FROM sessions s JOIN users u ON u.id = s.user_id
                                   WHERE s.token_hash = ? AND s.revoked_at = '' AND s.expires_at >= ? AND u.status = 'approved'""",
                                (hash_token(raw_tok), now_iso()),
                            ).fetchone()
                            if trow:
                                sess = dict(trow)
                    st = webpush_mod.get_status(conn, store.data_dir, user_id=sess["user_id"] if sess else None)
                    lims = store.get_push_limits(conn)
                    st["scheduler_enabled"] = bool(lims.get("push_scheduler_enabled", True))
                    st["limits"] = lims
                    st["subscribed"] = bool(st.get("user_subscription_count", 0) > 0) if sess else False
                    # Per-DEVICE answer: is the endpoint the caller asks about registered for this account and bound to
                    # this sign-in? (`subscribed` only says the account has some device.) Absent when no endpoint sent.
                    ep_q = str((parse_qs(urlparse(self.path).query).get("endpoint") or [""])[0]).strip()
                    if ep_q:
                        st["this_device_subscribed"] = bool(sess) and webpush_mod.is_endpoint_bound_to_session(conn, sess["user_id"], ep_q, sess.get("session_id"))
                    # Capability flag: this server understands per-schedule `key` + one-off `on_date` pings.
                    st["dated_schedules"] = True
                    self._send_json(st)
                    return

                if path == "/sync/v1/admin/notifications":
                    adm = self._require_perm(conn, "manage_notifications")
                    if not adm:
                        return
                    self._send_json({
                        "notifications": store.list_all_notifications_admin(conn),
                        "settings": store.get_notif_settings(conn),
                        "webpush": webpush_mod.get_status(conn, store.data_dir, user_id=adm["user_id"]),
                        "push_usage": store.get_push_usage_summary(conn),
                        "scheduler": push_sched_mod.get_scheduler_meta(),
                    })
                    return

                if path == "/sync/v1/shortcuts/tokens":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    inbox_cnt = int(conn.execute("SELECT COUNT(*) FROM shortcut_inbox WHERE user_id = ?", (int(sess["user_id"]),)).fetchone()[0])
                    self._send_json({
                        "tokens": store.list_ingest_tokens(conn, sess["user_id"]),
                        "inbox_count": inbox_cnt,
                    })
                    return

                if path == "/sync/v1/shortcuts/inbox":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    items = store.list_shortcut_inbox(conn, sess["user_id"])
                    self._send_json({"items": items, "count": len(items)})
                    return

                if path == "/sync/v1/push/schedules":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    self._send_json({
                        "schedules": store.list_push_schedules(conn, sess["user_id"]),
                        "limits": store.get_push_limits(conn),
                        "usage_today": store.get_push_usage_today_map(conn).get(int(sess["user_id"]), 0),
                    })
                    return

                if path == "/sync/v1/bug-reports/status":
                    self._send_json({"enabled": store.get_bug_reports_enabled(conn)})
                    return

                if path == "/sync/v1/bug-reports":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    qs = parse_qs(parsed.query)
                    st_f = str((qs.get("status") or [""])[0] or "")
                    is_adm = str(sess.get("role") or "").lower() == "admin"
                    items = store.list_bug_reports(conn, user_id=None if is_adm else sess["user_id"], status=st_f)
                    self._send_json({
                        "enabled": store.get_bug_reports_enabled(conn),
                        "reports": items,
                        "counts": store.get_bug_report_counts(conn) if is_adm else {"open": sum(1 for x in items if x.get("status") == "open"), "total": len(items)},
                    })
                    return

                if path == "/sync/v1/admin/bug-reports":
                    adm = self._require_perm(conn, "view_audit")
                    if not adm:
                        return
                    qs = parse_qs(parsed.query)
                    st_f = str((qs.get("status") or [""])[0] or "")
                    self._send_json({
                        "reports": store.list_bug_reports(conn, user_id=None, status=st_f),
                        "counts": store.get_bug_report_counts(conn),
                    })
                    return

                if path == "/sync/v1/admin/push-usage":
                    adm = self._require_perm(conn, "manage_notifications")
                    if not adm:
                        return
                    self._send_json({
                        **store.get_push_usage_summary(conn),
                        "scheduler": push_sched_mod.get_scheduler_meta(),
                    })
                    return

                if path == "/sync/v1/admin/notifications/settings":
                    adm = self._require_perm(conn, "manage_notifications")
                    if not adm:
                        return
                    self._send_json({"settings": store.get_notif_settings(conn)})
                    return

                if path == "/sync/v1/admin/security":
                    adm = self._require_perm(conn, "view_security")
                    if not adm:
                        return
                    qs = parse_qs(parsed.query)
                    flt = (qs.get("filter", ["all"])[0] or "all").strip().lower()
                    q_s = (qs.get("q", [""])[0] or "").strip().lower()
                    with req_log_lock:
                        all_logs = list(req_logs)
                    status_counts = {"2xx": 0, "3xx": 0, "4xx": 0, "429": 0, "5xx": 0}
                    ip_counts: dict[str, dict[str, Any]] = {}
                    probe_counts: dict[str, int] = {}
                    abnormal_cnt = 0
                    ms_sum = 0.0
                    for r in all_logs:
                        st_c = int(r["status"] or 0)
                        ms_sum += float(r["ms"] or 0.0)
                        if st_c == 429:
                            status_counts["429"] += 1
                        elif 200 <= st_c < 300:
                            status_counts["2xx"] += 1
                        elif 300 <= st_c < 400:
                            status_counts["3xx"] += 1
                        elif 400 <= st_c < 500:
                            status_counts["4xx"] += 1
                        elif st_c >= 500:
                            status_counts["5xx"] += 1
                        is_ab = r["flag"] != "none"
                        if is_ab:
                            abnormal_cnt += 1
                            probe_counts[r["path"]] = probe_counts.get(r["path"], 0) + 1
                        ipc = ip_counts.setdefault(r["ip"], {"ip": r["ip"], "requests": 0, "flagged": 0, "last_seen": r["ts"]})
                        ipc["requests"] += 1
                        if is_ab:
                            ipc["flagged"] += 1
                    top_ips = sorted(ip_counts.values(), key=lambda x: (-x["flagged"], -x["requests"]))[:15]
                    top_probes = sorted([{"path": k, "count": v} for k, v in probe_counts.items()], key=lambda x: -x["count"])[:12]

                    def _match(r: dict[str, Any]) -> bool:
                        if flt == "abnormal" and r["flag"] == "none":
                            return False
                        if flt == "auth" and ("/auth/" not in r["path"] and r["flag"] not in ("login_fail", "auth_denied")):
                            return False
                        if flt == "blocks" and r["flag"] not in ("rate_limited", "forbidden"):
                            return False
                        if flt == "probes" and r["flag"] not in ("traversal", "bad_payload", "server_err"):
                            return False
                        if q_s and (q_s not in r["ip"].lower() and q_s not in r["path"].lower() and q_s not in r["flag"].lower()):
                            return False
                        return True

                    filtered = [r for r in all_logs if _match(r)][:200]
                    blocks = (
                        [{"scope": "flood", **b} for b in general_limiter.active_blocks()]
                        + [{"scope": "login", **b} for b in limiter.active_blocks()]
                        + [{"scope": "register", **b} for b in reg_limiter.active_blocks()]
                    )
                    bans = store.list_ip_bans(conn)
                    sum24 = store.security_summary_24h(conn)
                    posture = [
                        {"label": "Zero-Knowledge Mode", "ok": True, "detail": "Server stores opaque ciphertext & metadata only — zero plaintext data."},
                        {"label": "Sign-Up Access Policy", "ok": not bool(store.get_settings(conn)["public_signup_enabled"]), "detail": "Approval required (safe default)." if not store.get_settings(conn)["public_signup_enabled"] else "PUBLIC SIGN-UP IS ON — anyone with the URL can create an active account (up to Max Users)."},
                        {"label": "Reverse Proxy / HTTPS IP Detection", "ok": bool(trust_proxy), "detail": "trust_proxy=ON (reads CF-Connecting-IP)" if trust_proxy else "trust_proxy=OFF — enable SYNC_TRUST_PROXY=1 behind Cloudflare Tunnel."},
                        {"label": "Rate Limiting & Flood Guard", "ok": True, "detail": "120 req/60s global, 15/5m login, 3/hr register + 15m auto-block."},
                        {"label": "Strict CSP & Traversal Guard", "ok": True, "detail": "Zero inline styles, URL-decoded dotfile/DB/traversal blocking active."},
                        {"label": "Active Temp Auto-Blocks", "ok": len(blocks) == 0, "detail": f"{len(blocks)} IP/key currently auto-blocked." if blocks else "None — traffic looks calm."},
                        {"label": "24h Security Incidents", "ok": (sum24["brute_force_24h"] + sum24["traversal_24h"] + sum24["flood_blocks_24h"]) == 0, "detail": f"{sum24['total_events_24h']} abnormal event(s) in the last 24h."},
                    ]
                    self._send_json({
                        "summary": {
                            "total_recent": len(all_logs),
                            "abnormal_recent": abnormal_cnt,
                            "unique_ips": len(ip_counts),
                            "avg_ms": round(ms_sum / max(1, len(all_logs)), 1),
                            "active_blocks_count": len(blocks),
                            "banned_ips_count": len(bans),
                            **sum24,
                        },
                        "status_counts": status_counts,
                        "top_ips": top_ips,
                        "top_probes": top_probes,
                        "active_blocks": blocks,
                        "requests": filtered,
                        "events": store.list_security_events(conn, limit=100),
                        "posture": posture,
                        "server_version": SERVER_VERSION,
                        "trust_proxy": bool(trust_proxy),
                    })
                    return

                if path == "/sync/v1/admin/audit":
                    adm = self._require_perm(conn, "view_audit")
                    if not adm:
                        return
                    rows = conn.execute(
                        """SELECT id, event, actor_user_id, target_user_id, detail, created_at
                           FROM audit_log ORDER BY id DESC LIMIT 100"""
                    ).fetchall()
                    self._send_json({"events": [dict(r) for r in rows], "enabled": store.is_audit_log_enabled(conn)})
                    return

                self._send_error("Not found.", 404)
            except ValueError as exc:
                self._send_error(str(exc), 400)
            except Exception:
                traceback.print_exc()
                self._send_error("Internal server error.", 500)
            finally:
                conn.close()

        def do_POST(self) -> None:
            self._dispatch_guard(self._handle_POST)

        def _handle_POST(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            conn = store.connect()
            try:
                if path.startswith("/api/plaid-proxy/"):
                    self._handle_plaid_proxy(conn, parsed, "POST")
                    return
                if path.startswith("/api/teller-proxy/"):
                    self._handle_teller_proxy(conn, parsed, "POST")
                    return
                if path.startswith("/api/mail-proxy/"):
                    self._handle_mail_proxy(conn, parsed, "POST")
                    return
                if path.startswith("/sync/v1/plugins/"):
                    self._handle_plugins(conn, parsed, "POST")
                    return
                if path.startswith("/sync/v1/") and self._is_mobile_client() and store.is_mobile_blocked(conn):
                    self._send_mobile_blocked(as_html=False)
                    return

                body = self._read_json(path=path)

                if path == "/sync/v1/auth/register":
                    ip = self._client_ip()
                    if store.is_ip_banned(conn, ip):
                        self._send_error("Access denied: this IP address is banned.", 403)
                        return
                    allowed_reg, _ = reg_limiter.allow(f"reg:{ip}", auto_block_strikes=5, block_seconds=3600)
                    if not allowed_reg:
                        self._send_error("Too many registration attempts from this IP. Try again in an hour.", 429)
                        return
                    username = (body.get("username") or "").strip()
                    req_auth_mode = str(body.get("auth_mode") or "two_password").strip().lower()
                    if req_auth_mode not in ("single_password", "two_password"):
                        self._send_error("Invalid auth_mode.")
                        return
                    email_val = str(body.get("email") or "").strip().lower()[:120]
                    if email_val and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email_val):
                        self._send_error("Invalid email address.")
                        return
                    if not USERNAME_RE.match(username):
                        self._send_error("Username must be 3–32 chars (letters, numbers, ., _, -).")
                        return
                    if req_auth_mode == "single_password":
                        # Client derived auth_hash via PBKDF2+HKDF; server NEVER receives plaintext password!
                        auth_secret = str(body.get("auth_hash") or "").strip()
                        auth_salt_val = str(body.get("auth_salt") or "").strip()
                        auth_iters_val = max(100_000, min(1_000_000, int(body.get("auth_iters") or 310_000)))
                        if len(auth_secret) < 32 or not auth_salt_val:
                            self._send_error("Single-Password Mode requires client-derived auth_hash and auth_salt.")
                            return
                    else:
                        auth_secret = str(body.get("password") or "")
                        auth_salt_val = ""
                        auth_iters_val = 310_000
                        if len(auth_secret) < 8:
                            self._send_error("Password must be at least 8 characters.")
                            return
                    salt, p_hash, iters = hash_password(auth_secret)
                    ts = now_iso()
                    conn.execute("BEGIN IMMEDIATE")
                    try:
                        if conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone():
                            conn.execute("ROLLBACK")
                            self._send_error("Username is already registered.", 409)
                            return
                        total_users = int(conn.execute("SELECT COUNT(*) FROM users").fetchone()[0])
                        pending_users = int(conn.execute("SELECT COUNT(*) FROM users WHERE status = 'pending'").fetchone()[0])
                        cfg = store.get_settings(conn)
                        is_first_admin = (total_users == 0 and auto_first_admin)
                        max_u = int(cfg["max_users"])
                        if not is_first_admin and max_u > 0 and total_users >= max_u:
                            conn.execute("ROLLBACK")
                            store.record_security_event(conn, "signup_limit_hit", "warn", ip, path, "POST", 403, f"max_users={max_u}")
                            self._send_error(f"Server has reached its maximum user limit ({max_u}).", 403)
                            return
                        pub_su = bool(cfg["public_signup_enabled"])
                        if not is_first_admin and not pub_su and pending_users >= MAX_PENDING_USERS:
                            conn.execute("ROLLBACK")
                            self._send_error("Pending registration queue is full. Try again later.", 503)
                            return
                        role = "admin" if is_first_admin else "user"
                        status = "approved" if (is_first_admin or pub_su) else "pending"
                        approved_at = ts if (is_first_admin or pub_su) else ""
                        cur = conn.execute(
                            """INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at, auth_mode, auth_salt, auth_iters, email)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                            (username, salt, p_hash, iters, role, status, cfg["default_quota_mb"] * 1024 * 1024, ts, approved_at, req_auth_mode, auth_salt_val, auth_iters_val, email_val),
                        )
                        uid = int(cur.lastrowid)
                        ev_name = "register_admin_bootstrap" if is_first_admin else ("register_public" if pub_su else "register_pending")
                        store.log_event(conn, ev_name, uid, uid, username)
                        if not is_first_admin and store.get_notif_settings(conn).get("notif_on_pending_user", True):
                            store.create_notification(
                                conn,
                                "New Public Sign-Up" if pub_su else "New Account Request",
                                (
                                    f"User '{username}' joined via public sign-up from {ip} ({total_users + 1}/{max_u or '∞'} users)."
                                    if pub_su
                                    else f"User '{username}' requested access from {ip}. Approve or reject in Admin Console."
                                ),
                                severity="warn" if pub_su else "info",
                                category="security",
                                audience="admins",
                                expires_hours=168,
                            )
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    self._send_json(
                        {
                            "ok": True,
                            "user_id": uid,
                            "username": username,
                            "role": role,
                            "status": status,
                            "message": (
                                "First account created as approved admin! Sign in now."
                                if is_first_admin
                                else (
                                    "Account created and active! Sign in now."
                                    if pub_su
                                    else "Account request submitted — waiting for admin approval before you can sign in."
                                )
                            ),
                        },
                        201,
                    )
                    return

                if path == "/sync/v1/auth/login":
                    ip = self._client_ip()
                    if store.is_ip_banned(conn, ip):
                        self._send_error("Access denied: this IP address is banned.", 403)
                        return
                    username = (body.get("username") or "").strip()
                    password = str(body.get("auth_hash") or body.get("password") or "")
                    allowed_login, newly_blk = limiter.allow(f"login:{ip}:{username.lower()}", auto_block_strikes=3, block_seconds=900)
                    if not allowed_login:
                        if newly_blk and store.get_notif_settings(conn).get("notif_on_login_abuse", True):
                            store.log_event(conn, "login_bruteforce_block", None, None, f"{username} ({ip})")
                            store.create_notification(
                                conn,
                                "Repeated Failed Logins",
                                f"Blocked repeated sign-in attempts for '{username}' from {ip} for 15 minutes.",
                                severity="security",
                                category="security",
                                audience="admins",
                                expires_hours=48,
                            )
                        self._send_error("Too many sign-in attempts. Try again later.", 429)
                        return
                    row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
                    if not row or not verify_password(password, row["password_salt"], row["password_hash"], int(row["password_iters"])):
                        store.log_event(conn, "login_failed", None, int(row["id"]) if row else None, f"{username} ({ip})")
                        self._send_error("Invalid username or password.", 401)
                        return
                    if row["is_banned"] or row["status"] == "banned":
                        self._send_error(f"Your account is banned{': ' + row['ban_reason'] if row['ban_reason'] else '.'}", 403, {"status": "banned"})
                        return
                    if row["status"] == "pending":
                        self._send_error("Your account is pending admin approval.", 403, {"status": "pending"})
                        return
                    if row["status"] == "rejected":
                        self._send_error("Your account registration was rejected.", 403, {"status": "rejected"})
                        return
                    if row["status"] != "approved":
                        self._send_error("Your account has been disabled.", 403, {"status": row["status"]})
                        return
                    if self._is_mobile_client() and not (row["can_mobile"] if row["can_mobile"] is not None else 1):
                        self._send_error("Mobile PWA access is disabled for your account.", 403)
                        return

                    device_id = re.sub(r"[^a-zA-Z0-9._-]", "", str(body.get("device_id") or ""))[:48] or secrets.token_hex(8)
                    device_name = str(body.get("device_name") or "Desktop Device").strip()[:64] or "Desktop Device"
                    keep_signed_in = bool(body.get("keep_signed_in"))
                    # Check if 2FA is active for this account
                    methods: list[str] = []
                    if bool(row["totp_enabled"]) and row["totp_secret_enc"]:
                        methods.append("totp")
                    smtp_on = mailer.is_smtp_configured()
                    if bool(row["email_otp_enabled"]) and smtp_on and row["email"]:
                        methods.append("email")
                    if methods:
                        raw_pending = secrets.token_urlsafe(32)
                        p_hash = hash_token(raw_pending)
                        now_dt = dt.datetime.now(dt.timezone.utc)
                        exp_p = (now_dt + dt.timedelta(minutes=_PENDING_2FA_TTL_MIN)).isoformat(timespec="seconds")
                        conn.execute(
                            """INSERT INTO pending_auth_tokens (user_id, token_hash, device_id, device_name, keep_signed_in, created_at, expires_at, consumed_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, '')""",
                            (row["id"], p_hash, device_id, device_name, 1 if keep_signed_in else 0, now_dt.isoformat(timespec="seconds"), exp_p),
                        )
                        email_sent = False
                        if "email" in methods and "totp" not in methods:
                            email_sent, _, _ = _issue_email_otp(conn, int(row["id"]), str(row["email"]), purpose="login")
                        has_backup = int(conn.execute("SELECT COUNT(*) FROM backup_codes WHERE user_id = ? AND (used_at = '' OR used_at IS NULL)", (row["id"],)).fetchone()[0]) > 0
                        if has_backup:
                            methods.append("backup")
                        store.log_event(conn, "login_2fa_challenge", int(row["id"]), int(row["id"]), f"methods={','.join(methods)}")
                        self._send_json({
                            "ok": True,
                            "requires_2fa": True,
                            "pending_token": raw_pending,
                            "methods": methods,
                            "email_hint": _mask_email(row["email"]) if "email" in methods else "",
                            "email_sent": email_sent,
                            "expires_in_seconds": _PENDING_2FA_TTL_MIN * 60,
                            "user": {
                                "user_id": int(row["id"]),
                                "username": row["username"],
                                "auth_mode": row["auth_mode"] or "two_password",
                                "auth_salt": row["auth_salt"] or "",
                                "auth_iters": int(row["auth_iters"] or 310000),
                            },
                        })
                        return
                    payload = _issue_session(conn, row, device_id, device_name, keep_signed_in, ip)
                    store.log_event(conn, "login_success", int(row["id"]), int(row["id"]), device_name)
                    self._send_json(payload)
                    return

                if path == "/sync/v1/auth/2fa/send-email-otp":
                    ip = self._client_ip()
                    allowed_o, _ = limiter.allow(f"otp_send:{ip}", auto_block_strikes=10, block_seconds=900)
                    if not allowed_o:
                        self._send_error("Too many OTP requests. Try again later.", 429)
                        return
                    raw_p = str(body.get("pending_token") or "").strip()
                    prow = conn.execute("SELECT * FROM pending_auth_tokens WHERE token_hash = ? AND (consumed_at = '' OR consumed_at IS NULL)", (hash_token(raw_p),)).fetchone() if raw_p else None
                    if not prow:
                        self._send_error("Invalid or expired 2FA session.", 401)
                        return
                    exp_dt = dt.datetime.fromisoformat(str(prow["expires_at"]).replace("Z", "+00:00"))
                    if dt.datetime.now(dt.timezone.utc) > exp_dt:
                        self._send_error("2FA session expired. Please sign in again.", 401)
                        return
                    urow = conn.execute("SELECT id, email, email_otp_enabled FROM users WHERE id = ?", (prow["user_id"],)).fetchone()
                    if not urow or not urow["email_otp_enabled"] or not urow["email"]:
                        self._send_error("Email OTP is not enabled for this account.", 400)
                        return
                    ok, msg, code_st = _issue_email_otp(conn, int(urow["id"]), str(urow["email"]), purpose="login")
                    if not ok:
                        self._send_error(msg, code_st)
                        return
                    self._send_json({"ok": True, "message": msg, "email_hint": _mask_email(urow["email"])})
                    return

                if path == "/sync/v1/auth/2fa/verify":
                    ip = self._client_ip()
                    if store.is_ip_banned(conn, ip):
                        self._send_error("Access denied: this IP address is banned.", 403)
                        return
                    allowed_v, _ = limiter.allow(f"2fa_ver:{ip}", auto_block_strikes=8, block_seconds=900)
                    if not allowed_v:
                        self._send_error("Too many 2FA verification attempts. Try again later.", 429)
                        return
                    raw_p = str(body.get("pending_token") or "").strip()
                    method = str(body.get("method") or "totp").strip().lower()
                    code_val = str(body.get("code") or "").strip()
                    prow = conn.execute("SELECT * FROM pending_auth_tokens WHERE token_hash = ? AND (consumed_at = '' OR consumed_at IS NULL)", (hash_token(raw_p),)).fetchone() if raw_p else None
                    if not prow:
                        self._send_error("Invalid or expired 2FA challenge. Please sign in again.", 401)
                        return
                    if int(prow["attempts"] if "attempts" in prow.keys() and prow["attempts"] is not None else 0) >= 5:
                        conn.execute("UPDATE pending_auth_tokens SET consumed_at = ? WHERE id = ?", (now_iso(), int(prow["id"])))
                        self._send_error("Too many failed 2FA attempts. Please sign in again.", 429)
                        return
                    exp_dt = dt.datetime.fromisoformat(str(prow["expires_at"]).replace("Z", "+00:00"))
                    if dt.datetime.now(dt.timezone.utc) > exp_dt:
                        conn.execute("UPDATE pending_auth_tokens SET consumed_at = ? WHERE id = ?", (now_iso(), int(prow["id"])))
                        self._send_error("2FA challenge expired. Please sign in again.", 401)
                        return
                    urow = conn.execute("SELECT * FROM users WHERE id = ?", (prow["user_id"],)).fetchone()
                    if not urow or urow["is_banned"] or urow["status"] != "approved":
                        self._send_error("Account is not active.", 403)
                        return
                    ok_ver = False
                    used_step = 0
                    err_ver = "Invalid verification code."
                    if method == "totp":
                        if not urow["totp_enabled"] or not urow["totp_secret_enc"]:
                            self._send_error("TOTP is not enabled for this account.", 400)
                            return
                        try:
                            secret_b32 = totp_mod.unseal_secret(urow["totp_secret_enc"], totp_mod.load_or_create_totp_key(store.data_dir))
                            last_step = int(urow["totp_last_step"] if "totp_last_step" in urow.keys() and urow["totp_last_step"] is not None else 0)
                            now_step = int(time.time()) // 30
                            for off in (-1, 0, 1):
                                cand_step = now_step + off
                                if cand_step > last_step and totp_mod.verify_totp(secret_b32, code_val, for_time=cand_step * 30, window=0):
                                    ok_ver = True
                                    used_step = cand_step
                                    break
                        except Exception:
                            ok_ver = False
                    elif method == "email":
                        if not urow["email_otp_enabled"]:
                            self._send_error("Email OTP is not enabled for this account.", 400)
                            return
                        ok_ver, err_ver = _verify_email_otp(conn, int(urow["id"]), code_val, purpose="login")
                    elif method == "backup":
                        ok_ver = _consume_backup_code(conn, int(urow["id"]), code_val)
                        if not ok_ver:
                            err_ver = "Invalid or already used backup code."
                    else:
                        self._send_error("Unsupported 2FA method.", 400)
                        return
                    if not ok_ver:
                        conn.execute("UPDATE pending_auth_tokens SET attempts = COALESCE(attempts, 0) + 1 WHERE id = ?", (int(prow["id"]),))
                        store.log_event(conn, "login_2fa_failed", None, int(urow["id"]), f"method={method} ip={ip}")
                        self._send_error(err_ver, 401)
                        return
                    conn.execute("BEGIN IMMEDIATE")
                    try:
                        cur_c = conn.execute(
                            "UPDATE pending_auth_tokens SET consumed_at = ? WHERE id = ? AND (consumed_at = '' OR consumed_at IS NULL)",
                            (now_iso(), int(prow["id"])),
                        )
                        if (cur_c.rowcount or 0) != 1:
                            conn.execute("ROLLBACK")
                            self._send_error("2FA challenge was already used.", 401)
                            return
                        if used_step > 0:
                            conn.execute("UPDATE users SET totp_last_step = ? WHERE id = ?", (used_step, int(urow["id"])))
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    payload = _issue_session(conn, urow, str(prow["device_id"]), str(prow["device_name"]), bool(prow["keep_signed_in"]), ip)
                    store.log_event(conn, "login_2fa_success", int(urow["id"]), int(urow["id"]), f"method={method}")
                    self._send_json(payload)
                    return

                if path == "/sync/v1/auth/password-reset/request":
                    ip = self._client_ip()
                    allowed_pr, _ = reg_limiter.allow(f"pr_req:{ip}", auto_block_strikes=6, block_seconds=3600)
                    if not allowed_pr:
                        self._send_error("Too many password reset requests. Try again later.", 429)
                        return
                    if not mailer.is_smtp_configured():
                        self._send_error("Email password reset is disabled (SMTP is not configured on this server).", 503)
                        return
                    ident = str(body.get("identifier") or body.get("username") or body.get("email") or "").strip()
                    generic_msg = "If a matching account with an email address exists, a 15-minute password reset email has been sent."
                    if not ident:
                        self._send_json({"ok": True, "message": generic_msg})
                        return
                    urow = conn.execute(
                        "SELECT id, username, email, status, is_banned FROM users WHERE LOWER(username) = LOWER(?) OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1",
                        (ident, ident),
                    ).fetchone()
                    if urow and urow["email"] and urow["status"] == "approved" and not urow["is_banned"]:
                        raw_rt = secrets.token_urlsafe(32)
                        rt_hash = hash_token(raw_rt)
                        now_dt = dt.datetime.now(dt.timezone.utc)
                        exp_rt = (now_dt + dt.timedelta(minutes=_RESET_TOKEN_TTL_MIN)).isoformat(timespec="seconds")
                        conn.execute(
                            "INSERT INTO password_reset_tokens (user_id, token_hash, request_ip, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, ?, '')",
                            (int(urow["id"]), rt_hash, ip[:64], now_dt.isoformat(timespec="seconds"), exp_rt),
                        )
                        m_cfg = mailer.get_smtp_config()
                        link_line = (
                            f"Reset Link: {m_cfg['public_base']}/m/?reset_token={raw_rt}\n"
                            if m_cfg.get("public_base")
                            else ""
                        )
                        body_txt = (
                            f"A password reset was requested for your LifeLedger account '{urow['username']}'.\n\n"
                            f"{link_line}"
                            f"Reset Token (valid {_RESET_TOKEN_TTL_MIN} minutes, single use):\n"
                            f"    {raw_rt}\n\n"
                            f"IMPORTANT E2EE NOTICE:\n"
                            f"Resetting your password via email restores account login, but does NOT decrypt your existing vault. "
                            f"To keep your data, enter your Recovery Key after resetting; otherwise you will need to wipe and recreate your vault.\n\n"
                            f"If you did not request this, you can safely ignore this email."
                        )
                        mailer.send_email(str(urow["email"]), "LifeLedger Password Reset (Single-Use Token)", body_txt)
                        store.log_event(conn, "password_reset_requested", None, int(urow["id"]), f"ip={ip}")
                    self._send_json({"ok": True, "message": generic_msg})
                    return

                if path == "/sync/v1/auth/password-reset/confirm":
                    ip = self._client_ip()
                    allowed_pc, _ = limiter.allow(f"pr_conf:{ip}", auto_block_strikes=8, block_seconds=900)
                    if not allowed_pc:
                        self._send_error("Too many reset attempts. Try again later.", 429)
                        return
                    raw_rt = str(body.get("token") or "").strip()
                    if len(raw_rt) < 20:
                        self._send_error("Invalid reset token.", 400)
                        return
                    trow = conn.execute(
                        "SELECT rt.*, u.auth_mode FROM password_reset_tokens rt JOIN users u ON u.id = rt.user_id WHERE rt.token_hash = ?",
                        (hash_token(raw_rt),),
                    ).fetchone()
                    if not trow or trow["used_at"]:
                        self._send_error("Reset token is invalid or already used.", 400)
                        return
                    exp_dt = dt.datetime.fromisoformat(str(trow["expires_at"]).replace("Z", "+00:00"))
                    if dt.datetime.now(dt.timezone.utc) > exp_dt:
                        self._send_error("Reset token has expired. Request a new one.", 400)
                        return
                    auth_mode = str(trow["auth_mode"] or "two_password")
                    if auth_mode == "single_password":
                        new_secret = str(body.get("new_auth_hash") or "").strip()
                        new_salt = str(body.get("new_auth_salt") or "").strip()
                        new_iters = max(100_000, min(1_000_000, int(body.get("new_auth_iters") or 310_000)))
                        if len(new_secret) < 32 or not new_salt:
                            self._send_error("new_auth_hash and new_auth_salt are required in Single-Password Mode.")
                            return
                    else:
                        new_secret = str(body.get("new_password") or "")
                        new_salt = ""
                        new_iters = 310_000
                        if len(new_secret) < 8:
                            self._send_error("New login password must be at least 8 characters.")
                            return
                    ps, ph, pi = hash_password(new_secret)
                    ts = now_iso()
                    conn.execute("BEGIN IMMEDIATE")
                    try:
                        conn.execute(
                            "UPDATE users SET auth_salt=?, auth_iters=?, password_salt=?, password_hash=?, password_iters=? WHERE id=?",
                            (new_salt, new_iters, ps, ph, pi, int(trow["user_id"])),
                        )
                        # Revoke ALL active sessions and invalidate all pending tokens/reset tokens;
                        # NEVER touch keystores or encrypted vault blobs!
                        conn.execute("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND (revoked_at IS NULL OR revoked_at = '')", (ts, int(trow["user_id"])))
                        conn.execute("UPDATE pending_auth_tokens SET consumed_at = ? WHERE user_id = ? AND (consumed_at = '' OR consumed_at IS NULL)", (ts, int(trow["user_id"])))
                        conn.execute("UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND (used_at = '' OR used_at IS NULL)", (ts, int(trow["user_id"])))
                        store.log_event(conn, "password_reset_completed", None, int(trow["user_id"]), "sessions_revoked=all")
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    self._send_json({
                        "ok": True,
                        "auth_mode": auth_mode,
                        "message": "Login password reset and all active sessions revoked. Note: your encrypted vault was NOT modified — sign in and enter your Recovery Key to keep your existing data, or wipe & recreate your vault.",
                    })
                    return

                if path == "/sync/v1/auth/logout":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    conn.execute("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?", (now_iso(), sess["session_id"], sess["user_id"]))
                    # A signed-out device must stop receiving this account's lock-screen pings (they can name meds).
                    webpush_mod.delete_subscriptions_for_session(conn, sess["session_id"])
                    store.log_event(conn, "logout", sess["user_id"], sess["user_id"], sess["device_name"])
                    self._send_json({"ok": True})
                    return

                if path == "/sync/v1/devices/cleanup":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    revoked_dups = _dedupe_sessions_for_user(conn, int(sess["user_id"]), keep_session_id=int(sess["session_id"]))
                    cutoff = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=1)).isoformat(timespec="seconds")
                    cur_pr = conn.execute(
                        "DELETE FROM sessions WHERE user_id = ? AND revoked_at != '' AND revoked_at < ?",
                        (int(sess["user_id"]), cutoff),
                    )
                    pruned = int(cur_pr.rowcount or 0)
                    rem = int(conn.execute(
                        "SELECT COUNT(*) FROM sessions WHERE user_id = ? AND revoked_at = '' AND expires_at >= ?",
                        (int(sess["user_id"]), now_iso()),
                    ).fetchone()[0])
                    store.log_event(conn, "devices_cleanup", int(sess["user_id"]), int(sess["user_id"]), f"revoked={revoked_dups} pruned={pruned}")
                    self._send_json({"ok": True, "revoked_duplicates": revoked_dups, "pruned_revoked": pruned, "active_devices": rem})
                    return

                m_rev = re.fullmatch(r"/sync/v1/devices/(\d+)/revoke", path)
                if m_rev:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    target_sid = int(m_rev.group(1))
                    row = conn.execute("SELECT id, device_name FROM sessions WHERE id = ? AND user_id = ?", (target_sid, sess["user_id"])).fetchone()
                    if not row:
                        self._send_error("Device session not found.", 404)
                        return
                    conn.execute("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?", (now_iso(), target_sid, sess["user_id"]))
                    store.log_event(conn, "device_revoked", sess["user_id"], sess["user_id"], row["device_name"])
                    self._send_json({"ok": True, "revoked_session_id": target_sid})
                    return

                if path == "/sync/v1/blobs":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not sess.get("can_sync", True):
                        self._send_error("Sync permission is disabled for this account.", 403)
                        return
                    extra_keys = set(body.keys()) - ALLOWED_BLOB_KEYS
                    if extra_keys:
                        self._send_error(f"Rejected unexpected non-opaque fields: {', '.join(sorted(extra_keys))}", 400)
                        return
                    iv = str(body.get("iv") or "").strip()
                    aad = str(body.get("aad") or "").strip()
                    ct = str(body.get("ciphertext") or "").strip()
                    sha = str(body.get("ciphertext_sha256") or "").strip().lower()
                    if not iv or not aad or not ct or not SHA256_RE.match(sha):
                        self._send_error("Missing or invalid opaque ciphertext fields (iv, aad, ciphertext, ciphertext_sha256).")
                        return
                    actual_sha = hashlib.sha256(ct.encode("utf-8")).hexdigest()
                    if not hmac.compare_digest(actual_sha, sha):
                        self._send_error("Ciphertext SHA-256 integrity mismatch.", 400)
                        return
                    try:
                        base_rev = int(body.get("base_rev", 0))
                        key_epoch = max(1, int(body.get("key_epoch", 1)))
                        schema_ver = max(1, int(body.get("schema_version", 19)))
                    except Exception:
                        self._send_error("Invalid numeric revision/epoch metadata.")
                        return
                    size_bytes = len(ct.encode("utf-8"))

                    conn.execute("BEGIN IMMEDIATE")
                    try:
                        cur_row = conn.execute(
                            "SELECT COALESCE(MAX(rev), 0) AS r, COALESCE((SELECT size_bytes FROM sync_blobs WHERE user_id = ? ORDER BY rev DESC LIMIT 1), 0) AS sz FROM sync_blobs WHERE user_id = ?",
                            (sess["user_id"], sess["user_id"]),
                        ).fetchone()
                        cur_rev = int(cur_row["r"] or 0)
                        cur_size = int(cur_row["sz"] or 0)
                        if base_rev != cur_rev:
                            conn.execute("ROLLBACK")
                            self._send_error(
                                f"Revision conflict: expected base_rev={cur_rev}, got {base_rev}.",
                                409,
                                {"latest_rev": cur_rev, "expected_base_rev": base_rev},
                            )
                            return
                        allow_shrink = (self.headers.get("X-LifeLedger-Allow-Shrink") or "").strip() == "1"
                        if cur_rev >= 1 and cur_size > 8192 and (size_bytes * 4) < cur_size and not allow_shrink:
                            store.log_event(
                                conn,
                                "blob_shrink_blocked",
                                sess["user_id"],
                                sess["user_id"],
                                f"r{cur_rev} ({cur_size}B) vs attempted ({size_bytes}B)",
                            )
                            conn.execute("COMMIT")
                            self._send_error(
                                f"This would replace server r{cur_rev} ({cur_size}B) with a much smaller copy ({size_bytes}B). If you deleted something on purpose, use Force Push in Sync settings; otherwise pull the latest revision first.",
                                409,
                                {
                                    "code": "shrink_blocked",
                                    "latest_rev": cur_rev,
                                    "latest_size_bytes": cur_size,
                                    "attempted_bytes": size_bytes,
                                },
                            )
                            return
                        used = store.get_user_storage_bytes(conn, sess["user_id"])
                        q_bytes = max(1, int(sess["quota_bytes"]))
                        if used + size_bytes > q_bytes:
                            conn.execute("ROLLBACK")
                            over_by = (used + size_bytes) - q_bytes
                            self._send_error(
                                "Sync storage quota exceeded. This push was denied — your existing server data and local device data were NOT erased.",
                                413,
                                {
                                    "code": "quota_exceeded",
                                    "storage_bytes": used,
                                    "attempted_bytes": size_bytes,
                                    "projected_bytes": used + size_bytes,
                                    "quota_bytes": q_bytes,
                                    "remaining_bytes": max(0, q_bytes - used),
                                    "over_by_bytes": max(0, over_by),
                                    "device_data_preserved": True,
                                },
                            )
                            return
                        new_rev = cur_rev + 1
                        ts = now_iso()
                        conn.execute(
                            """INSERT INTO sync_blobs (user_id, rev, device_id, key_epoch, schema_version, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                            (sess["user_id"], new_rev, sess["device_id"], key_epoch, schema_ver, iv, aad, ct, actual_sha, size_bytes, ts),
                        )
                        # Keep only the latest max_revisions per user (oldest first)
                        live_max_rev = store.get_settings(conn)["max_revisions"]
                        store.prune_user_revisions(conn, sess["user_id"], live_max_rev)
                        conn.execute("UPDATE users SET last_sync_at = ? WHERE id = ?", (ts, sess["user_id"]))
                        new_used = store.get_user_storage_bytes(conn, sess["user_id"])
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    try:
                        q_bytes = max(1, int(sess["quota_bytes"]))
                        if new_used >= int(q_bytes * 0.80) and store.get_notif_settings(conn).get("notif_on_quota_warn", True):
                            pct = min(100, int((new_used / q_bytes) * 100))
                            q_title = f"Storage Quota Warning: {sess['username']}"
                            if not conn.execute("SELECT 1 FROM admin_notifications WHERE title = ? AND created_at >= ? LIMIT 1", (q_title, ts[:10])).fetchone():
                                store.create_notification(
                                    conn,
                                    q_title,
                                    f"User '{sess['username']}' reached {pct}% of their storage quota ({round(new_used / (1024 * 1024), 1)} MB used).",
                                    severity="danger" if pct >= 95 else "warn",
                                    category="system",
                                    audience="admins",
                                    expires_hours=72,
                                )
                    except Exception:
                        pass
                    _q_pct_after = round((new_used / max(1, int(sess["quota_bytes"]))) * 100.0, 1)
                    _q_stat_after = "over" if new_used >= int(sess["quota_bytes"]) else ("critical" if _q_pct_after >= 95 else ("warning" if _q_pct_after >= 80 else "ok"))
                    self._send_json(
                        {
                            "ok": True,
                            "rev": new_rev,
                            "size_bytes": size_bytes,
                            "ciphertext_sha256": actual_sha,
                            "created_at": ts,
                            "storage_bytes": new_used,
                            "quota_bytes": int(sess["quota_bytes"]),
                            "quota_pct": _q_pct_after,
                            "quota_status": _q_stat_after,
                        },
                        201,
                    )
                    return

                if path == "/sync/v1/backups":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not sess.get("can_backup", True):
                        self._send_error("Cloud backup permission is disabled for this account.", 403)
                        return
                    extra_keys = set(body.keys()) - ALLOWED_BACKUP_KEYS
                    if extra_keys:
                        self._send_error(f"Rejected unexpected non-opaque fields: {', '.join(sorted(extra_keys))}", 400)
                        return
                    iv = str(body.get("iv") or "").strip()
                    aad = str(body.get("aad") or "").strip()
                    ct = str(body.get("ciphertext") or "").strip()
                    sha = str(body.get("ciphertext_sha256") or "").strip().lower()
                    label = str(body.get("label") or "").strip()[:64]
                    replace_oldest = bool(body.get("replace_oldest", False))
                    if not iv or not aad or not ct or not SHA256_RE.match(sha):
                        self._send_error("Missing or invalid opaque encrypted backup fields.")
                        return
                    actual_sha = hashlib.sha256(ct.encode("utf-8")).hexdigest()
                    if not hmac.compare_digest(actual_sha, sha):
                        self._send_error("Backup ciphertext SHA-256 mismatch.", 400)
                        return
                    size_bytes = len(ct.encode("utf-8"))
                    key_epoch = max(1, int(body.get("key_epoch", 1)))
                    schema_ver = max(1, int(body.get("schema_version", 19)))

                    conn.execute("BEGIN IMMEDIATE")
                    try:
                        cfg = store.get_settings(conn)
                        max_b = cfg["max_backups_per_user"]
                        if max_b <= 0:
                            conn.execute("ROLLBACK")
                            self._send_error("Cloud backups are disabled by the server admin.", 403)
                            return
                        existing_rows = conn.execute(
                            "SELECT id, size_bytes FROM sync_backups WHERE user_id = ? ORDER BY id ASC",
                            (sess["user_id"],),
                        ).fetchall()
                        if len(existing_rows) >= max_b:
                            if not replace_oldest:
                                conn.execute("ROLLBACK")
                                self._send_error(
                                    f"Maximum of {max_b} cloud backup(s) reached. Delete an old backup or choose Replace Oldest.",
                                    409,
                                    {"count": len(existing_rows), "max_backups": max_b},
                                )
                                return
                            drop_n = len(existing_rows) - max_b + 1
                            for dr in existing_rows[:drop_n]:
                                conn.execute("DELETE FROM sync_backups WHERE id = ? AND user_id = ?", (dr["id"], sess["user_id"]))
                        used = max(0, store.get_user_storage_bytes(conn, sess["user_id"]))
                        q_bytes = max(1, int(sess["quota_bytes"]))
                        if used + size_bytes > q_bytes:
                            conn.execute("ROLLBACK")
                            self._send_error(
                                "Sync storage quota exceeded. Backup upload was denied — your existing backups and local data were NOT erased.",
                                413,
                                {
                                    "code": "quota_exceeded",
                                    "storage_bytes": used,
                                    "attempted_bytes": size_bytes,
                                    "projected_bytes": used + size_bytes,
                                    "quota_bytes": q_bytes,
                                    "remaining_bytes": max(0, q_bytes - used),
                                    "over_by_bytes": max(0, (used + size_bytes) - q_bytes),
                                    "device_data_preserved": True,
                                },
                            )
                            return
                        ts = now_iso()
                        cur = conn.execute(
                            """INSERT INTO sync_backups (user_id, label, key_epoch, schema_version, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                            (sess["user_id"], label or f"Backup {ts[:10]}", key_epoch, schema_ver, iv, aad, ct, actual_sha, size_bytes, ts),
                        )
                        bid = int(cur.lastrowid)
                        store.log_event(conn, "backup_uploaded", sess["user_id"], sess["user_id"], f"id={bid} size={size_bytes}")
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    self._send_json(
                        {"ok": True, "id": bid, "label": label or f"Backup {ts[:10]}", "size_bytes": size_bytes, "max_backups": max_b, "created_at": ts},
                        201,
                    )
                    return

                m_att = re.fullmatch(r"/sync/v1/attachments/([a-zA-Z0-9._-]{4,96})", path)
                if m_att:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    bid = m_att.group(1)
                    extra_keys = set(body.keys()) - ALLOWED_ATTACHMENT_KEYS
                    if extra_keys:
                        self._send_error(f"Rejected unexpected non-opaque fields: {', '.join(sorted(extra_keys))}", 400)
                        return
                    iv = str(body.get("iv") or "").strip()
                    aad = str(body.get("aad") or "").strip()
                    ct = str(body.get("ciphertext") or "").strip()
                    sha = str(body.get("ciphertext_sha256") or "").strip().lower()
                    if not iv or not aad or not ct or not SHA256_RE.match(sha):
                        self._send_error("Invalid encrypted attachment fields.")
                        return
                    actual_sha = hashlib.sha256(ct.encode("utf-8")).hexdigest()
                    if not hmac.compare_digest(actual_sha, sha):
                        self._send_error("Attachment SHA-256 mismatch.", 400)
                        return
                    size_bytes = len(ct.encode("utf-8"))
                    conn.execute("BEGIN IMMEDIATE")
                    try:
                        used = store.get_user_storage_bytes(conn, sess["user_id"])
                        old_row = conn.execute(
                            "SELECT size_bytes FROM sync_attachments WHERE user_id = ? AND blob_id = ?",
                            (sess["user_id"], bid),
                        ).fetchone()
                        old_size = int(old_row["size_bytes"] or 0) if old_row else 0
                        projected = max(0, used - old_size) + size_bytes
                        q_bytes = max(1, int(sess["quota_bytes"]))
                        if projected > q_bytes:
                            conn.execute("ROLLBACK")
                            self._send_error(
                                "Sync storage quota exceeded. Attachment upload was denied — existing server data and local device data were NOT erased.",
                                413,
                                {
                                    "code": "quota_exceeded",
                                    "storage_bytes": used,
                                    "attempted_bytes": size_bytes,
                                    "projected_bytes": projected,
                                    "quota_bytes": q_bytes,
                                    "remaining_bytes": max(0, q_bytes - used),
                                    "over_by_bytes": max(0, projected - q_bytes),
                                    "device_data_preserved": True,
                                },
                            )
                            return
                        conn.execute(
                            """INSERT INTO sync_attachments (user_id, blob_id, key_epoch, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                               ON CONFLICT(user_id, blob_id) DO UPDATE SET
                                 key_epoch=excluded.key_epoch, iv=excluded.iv, aad=excluded.aad,
                                 ciphertext=excluded.ciphertext, ciphertext_sha256=excluded.ciphertext_sha256,
                                 size_bytes=excluded.size_bytes, created_at=excluded.created_at""",
                            (sess["user_id"], bid, max(1, int(body.get("key_epoch", 1))), iv, aad, ct, actual_sha, size_bytes, now_iso()),
                        )
                        new_used = store.get_user_storage_bytes(conn, sess["user_id"])
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    self._send_json({"ok": True, "blob_id": bid, "size_bytes": size_bytes, "storage_bytes": new_used, "quota_bytes": q_bytes}, 201)
                    return

                if path == "/sync/v1/admin/dependencies/install":
                    adm = self._require_perm(conn, "manage_updates")
                    if not adm:
                        return
                    target = str(body.get("target") or "all").strip().lower()
                    res = deps_mod.install_dependency(target)
                    store.log_event(conn, "admin_dep_install", adm["user_id"], None, f"target={target} ok={res.get('ok')}")
                    self._send_json(res, 200 if res.get("ok") else 400)
                    return

                # --- ADMIN-ONLY SERVER UPDATER (GIT / DIRECT CLOUD / DROP-IN ZIP / RESTART) ---
                if path.startswith("/sync/v1/admin/updates/"):
                    adm = self._require_perm(conn, "manage_updates")
                    if not adm:
                        return
                    sub = path[len("/sync/v1/admin/updates/"):]
                    try:
                        if sub == "git-init":
                            res = init_git_repo(store, branch=str(body.get("branch") or ""))
                        elif sub == "install-git":
                            res = install_git_cli()
                        elif sub == "git-pull":
                            res = pull_latest(store, branch=str(body.get("branch") or ""), force_clean=bool(body.get("force_clean")))
                        elif sub == "git-clean":
                            res = reset_local_code(store)
                        elif sub == "git-checkout":
                            res = checkout_commit(store, sha=str(body.get("sha") or ""), force_clean=bool(body.get("force_clean")))
                        elif sub == "cloud-sync":
                            res = sync_from_github_zip(store, branch=str(body.get("branch") or ""), sha=str(body.get("sha") or ""))
                        elif sub == "upload-zip":
                            res = apply_update_zip_base64(store, str(body.get("zip_base64") or ""))
                        elif sub == "force-reload-mobile":
                            fr = store.set_mobile_force_reload(conn)
                            store.log_event(
                                conn,
                                "admin_mobile_force_reload",
                                adm["user_id"],
                                None,
                                f"Queued safe mobile client refresh ({fr['token']})",
                            )
                            self._send_json({
                                "ok": True,
                                "token": fr["token"],
                                "at": fr["at"],
                                "message": "Sent safe refresh signal to all connected mobile clients — app cache reloads automatically with zero data loss.",
                            })
                            return
                        elif sub == "restart":
                            import sys as _sys
                            store.log_event(conn, "admin_server_restart", adm["user_id"], None, "Restart requested via updater")
                            self._send_json({"ok": True, "restarting": True, "message": "Restarting LifeLedger Sync Server..."})

                            def _do_restart() -> None:
                                time.sleep(0.45)
                                cmd = [_sys.executable, "-m", "sync_server.app", *_sys.argv[1:]]
                                cwd = str(Path(__file__).resolve().parent.parent)
                                if os.name == "posix":
                                    try:
                                        os.chdir(cwd)
                                        os.execv(_sys.executable, cmd)
                                    except Exception:
                                        pass
                                try:
                                    import subprocess as _sp
                                    _sp.Popen(cmd, cwd=cwd, start_new_session=True)
                                except Exception:
                                    pass
                                os._exit(0)

                            threading.Thread(target=_do_restart, daemon=True).start()
                            return
                        else:
                            self._send_error("Not found.", 404)
                            return
                        store.log_event(conn, f"admin_update_{sub.replace('-', '_')}", adm["user_id"], None, str(res.get("head_short") or res.get("updated_count") or ""))
                        self._send_json(res)
                    except Exception as exc:
                        self._send_error(str(exc), 400)
                    return

                if path == "/sync/v1/links/request":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    uid = int(sess["user_id"])
                    tname = str(body.get("username") or "").strip()
                    trow = conn.execute("SELECT id, username, status FROM users WHERE username = ? AND status = 'approved'", (tname,)).fetchone()
                    if not trow:
                        self._send_error("Target approved user not found on this server.", 404)
                        return
                    tid = int(trow["id"])
                    if tid == uid:
                        self._send_error("You cannot link your account to itself.", 400)
                        return
                    existing = conn.execute(
                        """SELECT id FROM account_links WHERE status IN ('pending','accepted')
                           AND ((requester_user_id=? AND target_user_id=?) OR (requester_user_id=? AND target_user_id=?))""",
                        (uid, tid, tid, uid),
                    ).fetchone()
                    if existing:
                        self._send_error("A link or pending request already exists with this user.", 409)
                        return
                    scopes = [str(s)[:32] for s in (body.get("scopes") or ["finance", "shopping", "reminders"])][:12]
                    ts = now_iso()
                    cur = conn.execute(
                        "INSERT INTO account_links (requester_user_id, target_user_id, status, scopes_json, created_at, updated_at) VALUES (?, ?, 'pending', ?, ?, ?)",
                        (uid, tid, json.dumps(scopes), ts, ts),
                    )
                    store.log_event(conn, "link_requested", uid, tid, trow["username"])
                    self._send_json({"ok": True, "id": int(cur.lastrowid), "status": "pending"}, 201)
                    return

                m_lk_act = re.fullmatch(r"/sync/v1/links/(\d+)/(accept|reject|revoke)", path)
                if m_lk_act:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    lid = int(m_lk_act.group(1))
                    act = m_lk_act.group(2)
                    uid = int(sess["user_id"])
                    lrow = conn.execute("SELECT * FROM account_links WHERE id = ?", (lid,)).fetchone()
                    if not lrow or uid not in (int(lrow["requester_user_id"]), int(lrow["target_user_id"])):
                        self._send_error("Link not found.", 404)
                        return
                    if act in ("accept", "reject") and int(lrow["target_user_id"]) != uid:
                        self._send_error("Only the invited user can accept or reject.", 403)
                        return
                    new_st = "accepted" if act == "accept" else ("rejected" if act == "reject" else "revoked")
                    conn.execute("UPDATE account_links SET status = ?, updated_at = ? WHERE id = ?", (new_st, now_iso(), lid))
                    store.log_event(conn, f"link_{act}", uid, None, f"link_id={lid}")
                    self._send_json({"ok": True, "id": lid, "status": new_st})
                    return

                m_lk_post = re.fullmatch(r"/sync/v1/links/(\d+)/blobs", path)
                if m_lk_post:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not sess.get("can_sync", True):
                        self._send_error("Sync permission is disabled for this account.", 403)
                        return
                    lid = int(m_lk_post.group(1))
                    uid = int(sess["user_id"])
                    lrow = conn.execute("SELECT * FROM account_links WHERE id = ? AND status = 'accepted'", (lid,)).fetchone()
                    if not lrow or uid not in (int(lrow["requester_user_id"]), int(lrow["target_user_id"])):
                        self._send_error("Link not found or not accepted.", 403)
                        return
                    ct = str(body.get("ciphertext") or "")
                    iv = str(body.get("iv") or "")
                    aad = str(body.get("aad") or "")
                    sha = str(body.get("ciphertext_sha256") or "").strip().lower()
                    if not ct or not iv:
                        self._send_error("Encrypted ciphertext and iv are required.", 400)
                        return
                    actual_sha = hashlib.sha256(ct.encode("utf-8")).hexdigest()
                    if sha and not hmac.compare_digest(actual_sha, sha):
                        self._send_error("Ciphertext SHA-256 integrity mismatch.", 400)
                        return
                    sz = len(ct.encode("utf-8"))
                    conn.execute("BEGIN IMMEDIATE")
                    try:
                        next_rev = int(conn.execute("SELECT COALESCE(MAX(rev), 0) FROM link_shared_blobs WHERE link_id = ?", (lid,)).fetchone()[0]) + 1
                        conn.execute(
                            "INSERT INTO link_shared_blobs (link_id, rev, sender_user_id, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                            (lid, next_rev, uid, iv, aad, ct, actual_sha, sz, now_iso()),
                        )
                        conn.execute(
                            "DELETE FROM link_shared_blobs WHERE link_id = ? AND rev <= ?",
                            (lid, next_rev - 20),
                        )
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    store.log_event(conn, "link_blob_pushed", uid, None, f"link={lid} r{next_rev} ({sz}B)")
                    self._send_json({"ok": True, "link_id": lid, "rev": next_rev, "size_bytes": sz}, 201)
                    return

                if path == "/sync/v1/admin/database/check":
                    adm = self._require_perm(conn, ("view_database", "manage_backups"))
                    if not adm:
                        return
                    chk = conn.execute("PRAGMA integrity_check").fetchall()
                    msgs = [str(r[0]) for r in chk]
                    ok = len(msgs) == 1 and msgs[0].lower() == "ok"
                    store.log_event(conn, "admin_db_check", adm["user_id"], None, "ok" if ok else msgs[0][:80])
                    self._send_json({"ok": ok, "messages": msgs})
                    return

                if path == "/sync/v1/admin/database/backup":
                    adm = self._require_perm(conn, "manage_backups")
                    if not adm:
                        return
                    cfg = store.get_auto_backup_settings(conn)
                    bname = store.run_server_backup("admin-manual", keep_count=max(5, int(cfg["keep_count"])))
                    store.log_event(conn, "admin_db_backup", adm["user_id"], None, bname)
                    self._send_json({"ok": bool(bname), "backup_file": bname})
                    return

                if path == "/sync/v1/me/email":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    em = str(body.get("email") or "").strip().lower()[:120]
                    if em and not _EMAIL_RE.match(em):
                        self._send_error("Please enter a valid email address.")
                        return
                    if not em:
                        # Clearing email automatically turns off Email OTP so user cannot lock themselves out
                        conn.execute("UPDATE users SET email = '', email_otp_enabled = 0 WHERE id = ?", (sess["user_id"],))
                    else:
                        conn.execute("UPDATE users SET email = ? WHERE id = ?", (em, sess["user_id"]))
                    store.log_event(conn, "email_updated", sess["user_id"], sess["user_id"], "cleared" if not em else "set")
                    self._send_json({"ok": True, "email": em})
                    return

                if path == "/sync/v1/me/2fa/totp/setup":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    secret_b32 = totp_mod.generate_totp_secret()
                    sealed = totp_mod.seal_secret(secret_b32, totp_mod.load_or_create_totp_key(store.data_dir))
                    conn.execute("UPDATE users SET totp_pending_enc = ? WHERE id = ?", (sealed, sess["user_id"]))
                    uri = totp_mod.build_otpauth_uri(sess["username"], secret_b32, issuer="LifeLedger")
                    qr_uri = totp_mod.qr_svg_data_uri(uri, box_size=5, border=4)
                    self._send_json({
                        "ok": True,
                        "secret": secret_b32,
                        "otpauth_uri": uri,
                        "qr_svg_data_uri": qr_uri,
                    })
                    return

                if path == "/sync/v1/me/2fa/totp/enable":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    code_val = str(body.get("code") or "").strip()
                    urow = conn.execute("SELECT totp_pending_enc FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
                    if not urow or not urow["totp_pending_enc"]:
                        self._send_error("Start TOTP setup first.")
                        return
                    try:
                        secret_b32 = totp_mod.unseal_secret(urow["totp_pending_enc"], totp_mod.load_or_create_totp_key(store.data_dir))
                    except Exception:
                        self._send_error("Could not read pending TOTP secret; restart setup.", 500)
                        return
                    if not totp_mod.verify_totp(secret_b32, code_val, window=1):
                        self._send_error("Invalid 6-digit authenticator code. Check your phone clock and try again.", 400)
                        return
                    conn.execute(
                        "UPDATE users SET totp_enabled = 1, totp_secret_enc = totp_pending_enc, totp_pending_enc = '' WHERE id = ?",
                        (sess["user_id"],),
                    )
                    rem_bc = int(conn.execute("SELECT COUNT(*) FROM backup_codes WHERE user_id = ? AND (used_at = '' OR used_at IS NULL)", (sess["user_id"],)).fetchone()[0])
                    new_codes = _store_new_backup_codes(conn, sess["user_id"], 8) if rem_bc == 0 else []
                    store.log_event(conn, "2fa_totp_enabled", sess["user_id"], sess["user_id"], "")
                    self._send_json({"ok": True, "totp_enabled": True, "backup_codes": new_codes})
                    return

                if path == "/sync/v1/me/2fa/totp/disable":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    urow = conn.execute("SELECT * FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
                    cred = str(body.get("auth_hash") or body.get("password") or "")
                    code_val = str(body.get("code") or "").strip()
                    authed = False
                    if cred and verify_password(cred, urow["password_salt"], urow["password_hash"], int(urow["password_iters"])):
                        authed = True
                    elif code_val and urow["totp_secret_enc"]:
                        try:
                            s = totp_mod.unseal_secret(urow["totp_secret_enc"], totp_mod.load_or_create_totp_key(store.data_dir))
                            authed = totp_mod.verify_totp(s, code_val, window=1)
                        except Exception:
                            authed = False
                    if not authed:
                        self._send_error("Verify with your current password or 6-digit authenticator code to disable TOTP.", 403)
                        return
                    conn.execute("UPDATE users SET totp_enabled = 0, totp_secret_enc = '', totp_pending_enc = '' WHERE id = ?", (sess["user_id"],))
                    if not urow["email_otp_enabled"]:
                        conn.execute("DELETE FROM backup_codes WHERE user_id = ?", (sess["user_id"],))
                    store.log_event(conn, "2fa_totp_disabled", sess["user_id"], sess["user_id"], "")
                    self._send_json({"ok": True, "totp_enabled": False})
                    return

                if path == "/sync/v1/me/2fa/email/send-setup":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    urow = conn.execute("SELECT email FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
                    em = str(body.get("email") or (urow["email"] if urow else "") or "").strip().lower()[:120]
                    if not em or not _EMAIL_RE.match(em):
                        self._send_error("Save a valid email address first.")
                        return
                    conn.execute("UPDATE users SET email = ? WHERE id = ?", (em, sess["user_id"]))
                    ok, msg, code_st = _issue_email_otp(conn, sess["user_id"], em, purpose="setup")
                    if not ok:
                        self._send_error(msg, code_st)
                        return
                    self._send_json({"ok": True, "message": msg, "email_hint": _mask_email(em)})
                    return

                if path == "/sync/v1/me/2fa/email/enable":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not mailer.is_smtp_configured():
                        self._send_error("Email OTP is disabled (SMTP is not configured on this server).", 503)
                        return
                    code_val = str(body.get("code") or "").strip()
                    ok_v, err_v = _verify_email_otp(conn, sess["user_id"], code_val, purpose="setup")
                    if not ok_v:
                        self._send_error(err_v, 400)
                        return
                    conn.execute("UPDATE users SET email_otp_enabled = 1 WHERE id = ?", (sess["user_id"],))
                    rem_bc = int(conn.execute("SELECT COUNT(*) FROM backup_codes WHERE user_id = ? AND (used_at = '' OR used_at IS NULL)", (sess["user_id"],)).fetchone()[0])
                    new_codes = _store_new_backup_codes(conn, sess["user_id"], 8) if rem_bc == 0 else []
                    store.log_event(conn, "2fa_email_enabled", sess["user_id"], sess["user_id"], "")
                    self._send_json({"ok": True, "email_otp_enabled": True, "backup_codes": new_codes})
                    return

                if path == "/sync/v1/me/2fa/email/disable":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    urow = conn.execute("SELECT * FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
                    cred = str(body.get("auth_hash") or body.get("password") or "")
                    if not cred or not verify_password(cred, urow["password_salt"], urow["password_hash"], int(urow["password_iters"])):
                        self._send_error("Verify your current account password to disable Email OTP.", 403)
                        return
                    conn.execute("UPDATE users SET email_otp_enabled = 0 WHERE id = ?", (sess["user_id"],))
                    if not urow["totp_enabled"]:
                        conn.execute("DELETE FROM backup_codes WHERE user_id = ?", (sess["user_id"],))
                    store.log_event(conn, "2fa_email_disabled", sess["user_id"], sess["user_id"], "")
                    self._send_json({"ok": True, "email_otp_enabled": False})
                    return

                if path == "/sync/v1/me/2fa/backup-codes/regenerate":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    urow = conn.execute("SELECT * FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
                    if not (urow["totp_enabled"] or urow["email_otp_enabled"]):
                        self._send_error("Enable TOTP or Email OTP before generating backup codes.", 400)
                        return
                    cred = str(body.get("auth_hash") or body.get("password") or "")
                    if not cred or not verify_password(cred, urow["password_salt"], urow["password_hash"], int(urow["password_iters"])):
                        self._send_error("Current account password is incorrect.", 403)
                        return
                    codes = _store_new_backup_codes(conn, sess["user_id"], 8)
                    store.log_event(conn, "2fa_backup_codes_regen", sess["user_id"], sess["user_id"], "")
                    self._send_json({"ok": True, "backup_codes": codes})
                    return

                if path == "/sync/v1/me/auth-mode":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    u_row = conn.execute("SELECT * FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
                    if not u_row:
                        self._send_error("User not found.", 404)
                        return
                    cur_secret = str(body.get("current_auth_hash") or body.get("current_password") or "")
                    if not verify_password(cur_secret, u_row["password_salt"], u_row["password_hash"], int(u_row["password_iters"])):
                        self._send_error("Current login credential is incorrect.", 401)
                        return
                    target_mode = str(body.get("target_mode") or "").strip().lower()
                    if target_mode not in ("single_password", "two_password"):
                        self._send_error("target_mode must be 'single_password' or 'two_password'.")
                        return
                    ks = body.get("keystore")
                    if not isinstance(ks, dict):
                        self._send_error("Re-wrapped keystore is required to switch auth modes atomically.")
                        return
                    extra_k = set(ks.keys()) - ALLOWED_KEYSTORE_KEYS
                    if extra_k:
                        self._send_error(f"Unexpected keystore fields: {', '.join(sorted(extra_k))}", 400)
                        return
                    if target_mode == "single_password":
                        new_secret = str(body.get("new_auth_hash") or "").strip()
                        new_salt = str(body.get("new_auth_salt") or "").strip()
                        new_iters = max(100_000, min(1_000_000, int(body.get("new_auth_iters") or 310_000)))
                        if len(new_secret) < 32 or not new_salt:
                            self._send_error("new_auth_hash and new_auth_salt required for single_password mode.")
                            return
                    else:
                        new_secret = str(body.get("new_password") or "")
                        new_salt = ""
                        new_iters = 310_000
                        if len(new_secret) < 8:
                            self._send_error("New login password must be at least 8 characters.")
                            return
                    ps, ph, pi = hash_password(new_secret)
                    k_alg = str(ks.get("kdf_alg") or ("PBKDF2-HKDF-SHA256" if target_mode == "single_password" else "PBKDF2-SHA256"))
                    if k_alg not in ("PBKDF2-SHA256", "PBKDF2-HKDF-SHA256"):
                        k_alg = "PBKDF2-SHA256"
                    conn.execute("BEGIN IMMEDIATE")
                    try:
                        conn.execute(
                            "UPDATE users SET auth_mode=?, auth_salt=?, auth_iters=?, password_salt=?, password_hash=?, password_iters=? WHERE id=?",
                            (target_mode, new_salt, new_iters, ps, ph, pi, sess["user_id"]),
                        )
                        conn.execute(
                            """INSERT INTO keystores (
                                   user_id, kdf_alg, kdf_iterations, kdf_salt,
                                   wrapped_dek_passphrase, wrapped_dek_passphrase_iv,
                                   recovery_kdf_iterations, recovery_kdf_salt,
                                   wrapped_dek_recovery, wrapped_dek_recovery_iv,
                                   key_epoch, updated_at
                               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                               ON CONFLICT(user_id) DO UPDATE SET
                                   kdf_alg=excluded.kdf_alg, kdf_iterations=excluded.kdf_iterations, kdf_salt=excluded.kdf_salt,
                                   wrapped_dek_passphrase=excluded.wrapped_dek_passphrase, wrapped_dek_passphrase_iv=excluded.wrapped_dek_passphrase_iv,
                                   recovery_kdf_iterations=excluded.recovery_kdf_iterations, recovery_kdf_salt=excluded.recovery_kdf_salt,
                                   wrapped_dek_recovery=excluded.wrapped_dek_recovery, wrapped_dek_recovery_iv=excluded.wrapped_dek_recovery_iv,
                                   key_epoch=excluded.key_epoch, updated_at=excluded.updated_at""",
                            (
                                sess["user_id"], k_alg, max(100_000, min(1_000_000, int(ks.get("kdf_iterations", 310_000)))),
                                str(ks.get("kdf_salt") or "").strip(), str(ks.get("wrapped_dek_passphrase") or "").strip(),
                                str(ks.get("wrapped_dek_passphrase_iv") or "").strip(),
                                max(100_000, min(1_000_000, int(ks.get("recovery_kdf_iterations", 310_000)))),
                                str(ks.get("recovery_kdf_salt") or "").strip(), str(ks.get("wrapped_dek_recovery") or "").strip(),
                                str(ks.get("wrapped_dek_recovery_iv") or "").strip(),
                                max(1, int(ks.get("key_epoch", 1))), now_iso(),
                            ),
                        )
                        store.log_event(conn, "auth_mode_switched", sess["user_id"], sess["user_id"], f"mode={target_mode}")
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    self._send_json({"ok": True, "auth_mode": target_mode, "auth_salt": new_salt, "auth_iters": new_iters})
                    return

                if path == "/sync/v1/me/recovery-update-auth":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    new_auth_hash = str(body.get("new_auth_hash") or "").strip()
                    new_auth_salt = str(body.get("new_auth_salt") or "").strip()
                    new_auth_iters = max(100_000, min(1_000_000, int(body.get("new_auth_iters") or 310_000)))
                    ks = body.get("keystore")
                    if len(new_auth_hash) < 32 or not new_auth_salt or not isinstance(ks, dict):
                        self._send_error("new_auth_hash, new_auth_salt, and re-wrapped keystore are required.")
                        return
                    extra_k = set(ks.keys()) - ALLOWED_KEYSTORE_KEYS
                    if extra_k:
                        self._send_error(f"Unexpected keystore fields: {', '.join(sorted(extra_k))}", 400)
                        return
                    if not conn.execute("SELECT 1 FROM keystores WHERE user_id = ?", (sess["user_id"],)).fetchone():
                        self._send_error("No encryption keystore exists for this account; nothing to re-wrap.", 404)
                        return
                    ps, ph, pi = hash_password(new_auth_hash)
                    conn.execute("BEGIN IMMEDIATE")
                    try:
                        conn.execute(
                            "UPDATE users SET auth_mode='single_password', auth_salt=?, auth_iters=?, password_salt=?, password_hash=?, password_iters=? WHERE id=?",
                            (new_auth_salt, new_auth_iters, ps, ph, pi, sess["user_id"]),
                        )
                        # A credential reset invalidates every OTHER signed-in device.
                        conn.execute(
                            "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND (revoked_at IS NULL OR revoked_at = '')",
                            (now_iso(), sess["user_id"], sess["session_id"]),
                        )
                        conn.execute(
                            """UPDATE keystores SET kdf_alg='PBKDF2-HKDF-SHA256', kdf_iterations=?, kdf_salt=?,
                                   wrapped_dek_passphrase=?, wrapped_dek_passphrase_iv=?, updated_at=?
                               WHERE user_id=?""",
                            (
                                max(100_000, min(1_000_000, int(ks.get("kdf_iterations", 310_000)))),
                                str(ks.get("kdf_salt") or "").strip(),
                                str(ks.get("wrapped_dek_passphrase") or "").strip(),
                                str(ks.get("wrapped_dek_passphrase_iv") or "").strip(),
                                now_iso(), sess["user_id"],
                            ),
                        )
                        store.log_event(conn, "recovery_key_auth_reset", sess["user_id"], sess["user_id"], "single_password")
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    self._send_json({"ok": True, "auth_mode": "single_password", "auth_salt": new_auth_salt, "auth_iters": new_auth_iters})
                    return

                if path == "/sync/v1/keystore/reset-archive":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    confirm_txt = str(body.get("confirm_text") or "").strip().upper()
                    if confirm_txt != "RESET KEY":
                        self._send_error('Type "RESET KEY" exactly to archive old encrypted data and reset your encryption key.', 400)
                        return
                    reason = str(body.get("reason") or "forgotten_passphrase").strip()[:80]
                    receipt = store.archive_and_reset_user_vault(conn, sess["user_id"], sess["username"], reason=reason)
                    try:
                        store.record_security_event(
                            conn,
                            "keystore_reset_archived",
                            severity="warn",
                            ip_address=self._client_ip(),
                            path=path,
                            method="POST",
                            status_code=200,
                            detail=f"user={sess['username']} folder={receipt['archive_folder']} blobs={receipt['archived_blobs']}",
                        )
                        if store.get_notif_settings(conn).get("notif_on_admin_action", True):
                            store.create_notification(
                                conn,
                                "Encryption Key Reset (Old Vault Archived)",
                                f"Account '{sess['username']}' archived {receipt['archived_blobs']} encrypted rev(s) into forgotten_vaults/ and started a fresh encryption key.",
                                severity="warn",
                                category="security",
                                audience="admins",
                                expires_hours=168,
                            )
                    except Exception:
                        pass
                    self._send_json(receipt)
                    return

                if path == "/sync/v1/me/delete":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    pw = str(body.get("auth_hash") or body.get("password") or "")
                    confirm_user = str(body.get("confirm_username") or "").strip()
                    confirm_txt = str(body.get("confirm_text") or "").strip().upper()
                    include_archives = bool(body.get("include_archives", True))
                    urow = conn.execute("SELECT password_salt, password_hash, password_iters, username FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
                    if not urow or not pw or not verify_password(pw, urow["password_salt"], urow["password_hash"], int(urow["password_iters"])):
                        self._send_error("Account password is incorrect.", 403)
                        return
                    if confirm_user.lower() != str(urow["username"]).lower():
                        self._send_error(f'Username confirmation must match "{urow["username"]}".', 400)
                        return
                    if confirm_txt != "DELETE MY ACCOUNT":
                        self._send_error('Type "DELETE MY ACCOUNT" exactly to confirm permanent deletion.', 400)
                        return
                    try:
                        receipt = store.permanently_delete_user(conn, sess["user_id"], actor_user_id=sess["user_id"], include_archives=include_archives)
                    except ValueError as ve:
                        self._send_error(str(ve), 400)
                        return
                    try:
                        store.record_security_event(
                            conn,
                            "account_self_deleted",
                            severity="warn",
                            ip_address=self._client_ip(),
                            path=path,
                            method="POST",
                            status_code=200,
                            detail=f"user={receipt['deleted_username']} rem={receipt['remaining_rows']}",
                        )
                    except Exception:
                        pass
                    self._send_json(receipt)
                    return

                m_udel = re.fullmatch(r"/sync/v1/admin/users/(\d+)/delete", path)
                if m_udel:
                    adm = self._require_perm(conn, "delete_users")
                    if not adm:
                        return
                    target_uid = int(m_udel.group(1))
                    adm_pw = str(body.get("admin_auth_hash") or body.get("admin_password") or "")
                    confirm_user = str(body.get("confirm_username") or "").strip()
                    confirm_txt = str(body.get("confirm_text") or "").strip().upper()
                    include_archives = bool(body.get("include_archives", True))
                    arow = conn.execute("SELECT password_salt, password_hash, password_iters FROM users WHERE id = ?", (adm["user_id"],)).fetchone()
                    if not arow or not adm_pw or not verify_password(adm_pw, arow["password_salt"], arow["password_hash"], int(arow["password_iters"])):
                        self._send_error("Password is incorrect.", 403)
                        return
                    trow = conn.execute("SELECT username, role FROM users WHERE id = ?", (target_uid,)).fetchone()
                    if not trow:
                        self._send_error("Target user not found.", 404)
                        return
                    if str(trow["role"] or "").lower() == "admin" and adm.get("role") != "admin":
                        self._send_error("Only full Admins can delete an Admin account.", 403)
                        return
                    if confirm_user.lower() != str(trow["username"]).lower():
                        self._send_error(f'Type the exact target username "{trow["username"]}" to confirm.', 400)
                        return
                    if confirm_txt != "DELETE USER":
                        self._send_error('Type "DELETE USER" exactly to confirm permanent deletion.', 400)
                        return
                    try:
                        receipt = store.permanently_delete_user(conn, target_uid, actor_user_id=adm["user_id"], include_archives=include_archives)
                    except ValueError as ve:
                        self._send_error(str(ve), 400)
                        return
                    try:
                        store.record_security_event(
                            conn,
                            "admin_user_deleted",
                            severity="security",
                            ip_address=self._client_ip(),
                            path=path,
                            method="POST",
                            status_code=200,
                            detail=f"admin={adm['username']} deleted={receipt['deleted_username']} rem={receipt['remaining_rows']}",
                        )
                    except Exception:
                        pass
                    self._send_json(receipt)
                    return

                m_arch_del = re.fullmatch(r"/sync/v1/admin/archives/(\d+)/delete", path)
                if m_arch_del:
                    adm = self._require_perm(conn, "delete_users")
                    if not adm:
                        return
                    aid = int(m_arch_del.group(1))
                    res = store.delete_archived_vault(conn, aid)
                    if not res:
                        self._send_error("Archive not found.", 404)
                        return
                    self._send_json(res)
                    return

                if path == "/sync/v1/admin/backups/run":
                    adm = self._require_perm(conn, "manage_backups")
                    if not adm:
                        return
                    cfg = store.get_auto_backup_settings(conn)
                    bname = store.run_server_backup("auto", keep_count=int(cfg["keep_count"]))
                    store.record_auto_backup_result(conn, bname, "ok (manual trigger)" if bname else "failed")
                    store.log_event(conn, "admin_auto_backup_run", adm["user_id"], None, bname)
                    self._send_json({
                        "ok": bool(bname),
                        "backup_file": bname,
                        "settings": store.get_auto_backup_settings(conn),
                        "backups": store.list_server_backups(),
                    })
                    return

                if path == "/sync/v1/push/subscribe":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    sub = body.get("subscription") if isinstance(body.get("subscription"), dict) else body
                    ua = str(self.headers.get("User-Agent") or body.get("user_agent") or "")
                    try:
                        saved = webpush_mod.save_subscription(conn, sess["user_id"], sub, ua, session_id=sess.get("session_id"))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "push_subscribed", sess["user_id"], sess["user_id"], f"subs={webpush_mod.count_subscriptions(conn, sess['user_id'])}")
                    st = webpush_mod.get_status(conn, store.data_dir, user_id=sess["user_id"])
                    st["subscribed"] = bool(st.get("user_subscription_count", 0) > 0)
                    st["this_device_subscribed"] = True
                    st["dated_schedules"] = True
                    self._send_json({"ok": True, "subscription_id": saved.get("id"), "status": st})
                    return

                if path == "/sync/v1/push/unsubscribe":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    ep = str(body.get("endpoint") or "")
                    removed = webpush_mod.delete_subscription(conn, sess["user_id"], ep)
                    st = webpush_mod.get_status(conn, store.data_dir, user_id=sess["user_id"])
                    st["subscribed"] = bool(st.get("user_subscription_count", 0) > 0)
                    self._send_json({"ok": True, "removed": removed, "status": st})
                    return

                if path == "/sync/v1/bug-reports":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_bug_reports_enabled(conn):
                        self._send_error("Bug reporting is currently disabled on this server.", 403)
                        return
                    try:
                        created = store.create_bug_report(conn, sess["user_id"], str(sess.get("username") or ""), body)
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "bug_report_created", sess["user_id"], sess["user_id"], f"id={created.get('id')} src={created.get('source')}")
                    try:
                        sev_in = str(created.get("severity") or "normal").lower()
                        notif_sev = "critical" if sev_in == "critical" else ("warn" if sev_in == "high" else "info")
                        store.create_notification(
                            conn,
                            title=f"🐛 Bug ({created.get('source')}): {created.get('title', '')[:60]}",
                            message=f"By {created.get('username') or 'user'} • severity={sev_in} • category={created.get('category') or 'general'}",
                            severity=notif_sev,
                            category="bug_report",
                            audience="admins",
                        )
                    except Exception:
                        pass
                    self._send_json({"ok": True, "report": created}, 201)
                    return

                if path == "/sync/v1/shortcuts/tokens":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    tok = store.create_ingest_token(conn, sess["user_id"], str(body.get("label") or "iPhone Shortcut"))
                    self._send_json({"ok": True, **tok, "tokens": store.list_ingest_tokens(conn, sess["user_id"])}, 201)
                    return

                if path == "/sync/v1/shortcuts/inbox/ack":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    ids = body.get("ids") if isinstance(body.get("ids"), list) else None
                    removed = store.ack_shortcut_inbox(conn, sess["user_id"], ids)
                    rem_cnt = int(conn.execute("SELECT COUNT(*) FROM shortcut_inbox WHERE user_id = ?", (int(sess["user_id"]),)).fetchone()[0])
                    self._send_json({"ok": True, "removed": removed, "remaining": rem_cnt})
                    return

                if path == "/sync/v1/ingest" or path.startswith("/sync/v1/ingest/"):
                    qs = parse_qs(parsed.query)
                    raw_tok = ""
                    ah = str(self.headers.get("Authorization") or "").strip()
                    if ah.startswith("Bearer "):
                        raw_tok = ah[7:].strip()
                    if not raw_tok:
                        raw_tok = str(self.headers.get("X-Shortcut-Token") or "").strip()
                    if not raw_tok:
                        raw_tok = str((qs.get("token") or [""])[0] or "").strip()
                    uid = store.verify_ingest_token(conn, raw_tok)
                    if not uid:
                        self._send_error("Invalid or revoked Shortcut ingest token.", 401)
                        return
                    sub_kind = path[len("/sync/v1/ingest/"):].strip("/").lower() if path.startswith("/sync/v1/ingest/") else ""
                    kind = sub_kind or str(body.get("kind") or (qs.get("kind") or ["generic"])[0] or "generic").strip().lower()
                    src = str(body.get("source") or (qs.get("source") or ["ios_shortcut"])[0] or "ios_shortcut").strip()[:40]
                    if isinstance(body.get("items"), list):
                        items_in = [x for x in body["items"] if isinstance(x, dict)]
                    elif isinstance(body, dict) and body:
                        items_in = [body]
                    else:
                        self._send_error("Send a JSON object or { \"items\": [...] } array.", 400)
                        return
                    if not items_in:
                        self._send_error("No items provided.", 400)
                        return
                    try:
                        ids = store.enqueue_shortcut_items(conn, uid, kind, items_in, source=src)
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "shortcut_ingest", uid, uid, f"kind={kind} count={len(ids)}")
                    self._send_json({"ok": True, "queued": len(ids), "ids": ids, "kind": kind}, 201)
                    return

                if path == "/sync/v1/push/test":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not webpush_mod.is_installed():
                        self._send_json(
                            {
                                "ok": False,
                                "sent": 0,
                                "error": "Optional package 'pywebpush' is not installed on this server yet.",
                                "install_hint": "Run scripts/install-server.sh (or scripts\\install-server.bat / pip install -r requirements.txt) and restart.",
                            },
                            503,
                        )
                        return
                    sub_cnt = webpush_mod.count_subscriptions(conn, sess["user_id"])
                    if sub_cnt == 0:
                        self._send_json(
                            {
                                "ok": False,
                                "sent": 0,
                                "error": "No push subscription registered on this server for your account yet. Tap 'Enable Closed-App Push' on your iPhone first.",
                            },
                            400,
                        )
                        return
                    payload = {
                        "title": str(body.get("title") or "LifeLedger Closed-App Push Test 🔔")[:80],
                        "body": str(body.get("body") or "If you see this with LifeLedger closed, iOS Web Push is LIVE! 🎉")[:200],
                        "tab": "checkin",
                        "url": "/m/#tab=checkin",
                        "tag": "ll-test",
                        "renotify": True,
                    }
                    res = webpush_mod.send_push_to_user(conn, store.data_dir, sess["user_id"], payload)
                    store.record_push_usage(conn, sess["user_id"], int(res.get("sent") or 0), int(res.get("failed") or 0), int(res.get("wire_bytes") or 0))
                    if not res.get("ok") and not res.get("error"):
                        res["error"] = res.get("last_error") or "Push delivery failed — re-enable Closed-App Push on your iPhone and verify VAPID_SUBJECT."
                    self._send_json(res, 200 if res.get("ok") else 400)
                    return

                if path == "/sync/v1/easter-egg/gulp":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    uid = int(sess["user_id"])
                    push_ready = bool(webpush_mod.is_installed())
                    sub_cnt = int(webpush_mod.count_subscriptions(conn, uid)) if push_ready else 0
                    now_m = time.monotonic()
                    with gulp_push_lock:
                        last_push = gulp_push_last.get(uid, 0.0)
                        send_push = (now_m - last_push) >= 5.0
                        if send_push:
                            gulp_push_last[uid] = now_m
                    created = store.create_notification(
                        conn,
                        title="LifeLedger",
                        message="*gulp gulp gulp*",
                        severity="info",
                        category="easter_egg",
                        audience="user",
                        target_user_id=uid,
                        created_by=uid,
                        expires_hours=2,
                        replace_existing_for_user=True,
                        skip_push=not send_push,
                    )
                    self._send_json({
                        "ok": True,
                        "message": "*gulp gulp gulp*",
                        "notification_id": created.get("id"),
                        "push_ready": push_ready,
                        "push_subscriptions": sub_cnt,
                        "push_throttled": not send_push,
                    })
                    return

                if path in ("/sync/v1/notifications/read", "/sync/v1/notifications/dismiss"):
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    ids_in = body.get("ids") if isinstance(body.get("ids"), list) else []
                    all_in = body.get("all") in (True, 1, "1", "true")
                    if not ids_in and not all_in:
                        self._send_error("Send {\"ids\": [...]} or {\"all\": true}.", 400)
                        return
                    action_n = "read" if path.endswith("/read") else "dismiss"
                    changed = store.mark_notifications(conn, sess["user_id"], sess["role"], action_n, ids=ids_in[:200], all_=all_in)
                    self._send_json({"ok": True, "changed": changed, "unread_count": store.count_unread_notifications(conn, sess["user_id"], sess["role"])})
                    return

                if path == "/sync/v1/notifications/clear-easter-egg":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    uid = int(sess["user_id"])
                    deleted = store.clear_user_notifications_by_category(conn, uid, "easter_egg")
                    self._send_json({"ok": True, "deleted": deleted})
                    return

                # --- ADMIN / STAFF ACTIONS ---
                if path == "/sync/v1/admin/roles":
                    adm = self._require_perm(conn, "manage_roles")
                    if not adm:
                        return
                    try:
                        created = store.create_role(conn, body, actor_id=adm["user_id"], actor_role=str(adm.get("role") or "user"))
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json({"ok": True, "role": created, "roles": store.list_roles(conn), "available_permissions": ALL_PERMISSIONS}, 201)
                    return

                if path == "/sync/v1/admin/notifications":
                    adm = self._require_perm(conn, "manage_notifications")
                    if not adm:
                        return
                    try:
                        created = store.create_notification(
                            conn,
                            str(body.get("title") or ""),
                            str(body.get("message") or ""),
                            severity=str(body.get("severity") or "info"),
                            category=str(body.get("category") or "announcement"),
                            audience=str(body.get("audience") or "all"),
                            target_user_id=int(body["target_user_id"]) if body.get("target_user_id") not in (None, "") else None,
                            created_by=adm["user_id"],
                            expires_hours=int(body.get("expires_hours") if body.get("expires_hours") not in (None, "") else 168),
                        )
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "admin_notif_sent", adm["user_id"], created.get("target_user_id"), f"[{created.get('severity')}] {created.get('title','')[:60]}")
                    self._send_json({"ok": True, "notification": created, "notifications": store.list_all_notifications_admin(conn)}, 201)
                    return

                if path == "/sync/v1/admin/audit/toggle":
                    adm = self._require_perm(conn, "view_audit")
                    if not adm:
                        return
                    en = body.get("enabled") in (True, 1, "1", "true", "on")
                    if not en:
                        store.log_event(conn, "audit_log_disabled", adm["user_id"], None, "paused by admin", force=True)
                    val = store.set_audit_log_enabled(conn, en)
                    if val:
                        store.log_event(conn, "audit_log_enabled", adm["user_id"], None, "resumed by admin", force=True)
                    self._send_json({"ok": True, "enabled": val})
                    return

                if path == "/sync/v1/admin/audit/clear":
                    adm = self._require_perm(conn, "view_audit")
                    if not adm:
                        return
                    deleted = store.clear_audit_log(conn)
                    self._send_json({"ok": True, "deleted": deleted})
                    return

                if path == "/sync/v1/admin/security/clear-logs":
                    adm = self._require_perm(conn, "view_security")
                    if not adm:
                        return
                    with req_log_lock:
                        req_logs.clear()
                    if body.get("include_events"):
                        store.clear_security_events(conn)
                    store.log_event(conn, "admin_sec_logs_cleared", adm["user_id"], None, "cleared request buffer")
                    self._send_json({"ok": True})
                    return

                if path == "/sync/v1/admin/security/clear-blocks":
                    adm = self._require_perm(conn, "view_security")
                    if not adm:
                        return
                    cleared = general_limiter.clear_blocks() + limiter.clear_blocks() + reg_limiter.clear_blocks()
                    store.log_event(conn, "admin_sec_blocks_cleared", adm["user_id"], None, f"cleared={cleared}")
                    self._send_json({"ok": True, "cleared": cleared})
                    return

                if path == "/sync/v1/admin/ip-bans":
                    adm = self._require_perm(conn, "manage_ip_bans")
                    if not adm:
                        return
                    try:
                        rec = store.ban_ip(conn, str(body.get("ip_address") or ""), str(body.get("reason") or ""), adm["user_id"])
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json({"ok": True, "ban": rec, "ip_bans": store.list_ip_bans(conn)}, 201)
                    return

                m_ban = re.fullmatch(r"/sync/v1/admin/users/(\d+)/(ban|unban)", path)
                if m_ban:
                    adm = self._require_perm(conn, "manage_users")
                    if not adm:
                        return
                    target_uid = int(m_ban.group(1))
                    act = m_ban.group(2)
                    trow = conn.execute("SELECT id, username, role, last_ip FROM users WHERE id = ?", (target_uid,)).fetchone()
                    if not trow:
                        self._send_error("User not found.", 404)
                        return
                    if str(trow["role"] or "").lower() == "admin" and adm.get("role") != "admin":
                        self._send_error("Only full Admins can ban or unban an Admin account.", 403)
                        return
                    if act == "ban":
                        if target_uid == adm["user_id"]:
                            self._send_error("You cannot ban your own account.", 400)
                            return
                        ts = now_iso()
                        reason = str(body.get("reason") or "Banned by admin").strip()[:160]
                        conn.execute("UPDATE users SET is_banned = 1, status = 'banned', ban_reason = ?, banned_at = ? WHERE id = ?", (reason, ts, target_uid))
                        conn.execute("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''", (ts, target_uid))
                        if body.get("ban_ip") and trow["last_ip"]:
                            store.ban_ip(conn, trow["last_ip"], f"Banned user {trow['username']}: {reason}", adm["user_id"])
                        store.log_event(conn, "admin_user_ban", adm["user_id"], target_uid, f"{trow['username']}: {reason}")
                    else:
                        conn.execute("UPDATE users SET is_banned = 0, status = 'approved', ban_reason = '', banned_at = '' WHERE id = ?", (target_uid,))
                        store.log_event(conn, "admin_user_unban", adm["user_id"], target_uid, trow["username"])
                    self._send_json({"ok": True, "user_id": target_uid, "action": act})
                    return

                m_adm = re.fullmatch(r"/sync/v1/admin/users/(\d+)/(approve|reject|disable|enable|revoke-sessions)", path)
                if m_adm:
                    adm = self._require_perm(conn, "manage_users")
                    if not adm:
                        return
                    target_uid = int(m_adm.group(1))
                    action = m_adm.group(2)
                    trow = conn.execute("SELECT id, username, role, status FROM users WHERE id = ?", (target_uid,)).fetchone()
                    if not trow:
                        self._send_error("User not found.", 404)
                        return
                    if str(trow["role"] or "").lower() == "admin" and adm.get("role") != "admin":
                        self._send_error("Only full Admins can manage an Admin account.", 403)
                        return
                    ts = now_iso()
                    if action == "approve":
                        conn.execute("UPDATE users SET status = 'approved', approved_at = ? WHERE id = ?", (ts, target_uid))
                    elif action == "reject":
                        conn.execute("UPDATE users SET status = 'rejected' WHERE id = ?", (target_uid,))
                        conn.execute("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''", (ts, target_uid))
                    elif action == "disable":
                        if target_uid == adm["user_id"]:
                            self._send_error("You cannot disable your own account.", 400)
                            return
                        conn.execute("UPDATE users SET status = 'disabled' WHERE id = ?", (target_uid,))
                        conn.execute("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''", (ts, target_uid))
                    elif action == "enable":
                        conn.execute("UPDATE users SET status = 'approved', approved_at = COALESCE(NULLIF(approved_at,''), ?) WHERE id = ?", (ts, target_uid))
                    elif action == "revoke-sessions":
                        conn.execute("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''", (ts, target_uid))
                    store.log_event(conn, f"admin_{action}", adm["user_id"], target_uid, trow["username"])
                    self._send_json({"ok": True, "user_id": target_uid, "action": action})
                    return

                if path == "/sync/v1/community/courses":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    srv_cfg = store.get_settings(conn)
                    if not srv_cfg.get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    if body.get("auto") and not srv_cfg.get("auto_sync_courses", True):
                        self._send_json({"ok": False, "skipped": True, "auto_sync_courses": False, "error": "Automatic course sync is disabled by your server admin."}, 403)
                        return
                    try:
                        course = store.upsert_shared_course(conn, int(sess["user_id"]), str(sess.get("username") or ""), body)
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "community_course_shared", int(sess["user_id"]), None, f"{course.get('name')} ({course.get('layout')}) v{course.get('version')}")
                    self._send_json({"ok": True, "course": course, "auto_sync_courses": bool(srv_cfg.get("auto_sync_courses", True))})
                    return

                m_ccu = re.fullmatch(r"/sync/v1/community/course-changes/(\d+)/undo", path)
                if m_ccu:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    res_u = store.undo_course_change(conn, int(m_ccu.group(1)), int(sess["user_id"]), str(sess.get("username") or ""))
                    if not res_u:
                        self._send_error("That move can't be undone (not yours, or already decided by an admin).", 404)
                        return
                    store.log_event(conn, "community_course_change_undo", int(sess["user_id"]), None, m_ccu.group(1))
                    self._send_json(res_u)
                    return

                if path == "/sync/v1/community/profile":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    wants_public = bool(body.get("is_public", False))
                    if wants_public and not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Member Profiles are disabled by your server admin.", 403)
                        return
                    try:
                        prof = store.upsert_community_profile(conn, int(sess["user_id"]), body)
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(
                        conn,
                        "community_profile_updated",
                        int(sess["user_id"]),
                        None,
                        f"public={int(prof['is_public'])} dg={int(prof['share_disc_golf'])} run={int(prof['share_running'])} well={int(prof['share_wellness'])}",
                    )
                    self._send_json({"ok": True, "profile": prof})
                    return

                m_fol = re.fullmatch(r"/sync/v1/community/follow/(\d+)", path)
                if m_fol:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    try:
                        res = store.follow_community_member(conn, int(sess["user_id"]), int(m_fol.group(1)))
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json(res)
                    return

                m_fresp = re.fullmatch(r"/sync/v1/community/follows/(\d+)/respond", path)
                if m_fresp:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    try:
                        res = store.respond_follow_request(conn, int(sess["user_id"]), int(m_fresp.group(1)), str(body.get("action") or ""))
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json(res)
                    return

                if path == "/sync/v1/community/reactions":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    tuid = int(body.get("target_user_id") or 0)
                    if not store.get_public_community_member(conn, tuid, int(sess["user_id"])):
                        self._send_error("Profile is private or not found.", 404)
                        return
                    try:
                        res = store.toggle_community_reaction(conn, int(sess["user_id"]), tuid, str(body.get("item_key") or ""), str(body.get("emoji") or "🔥"))
                    except PermissionError as exc:
                        self._send_error(str(exc), 403)
                        return
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json(res)
                    return

                if path == "/sync/v1/community/comments":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    tuid = int(body.get("target_user_id") or 0)
                    if not store.get_public_community_member(conn, tuid, int(sess["user_id"])):
                        self._send_error("Profile is private or not found.", 404)
                        return
                    try:
                        cm = store.add_community_comment(conn, int(sess["user_id"]), tuid, str(body.get("item_key") or ""), str(body.get("body") or ""))
                    except PermissionError as exc:
                        self._send_error(str(exc), 403)
                        return
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json({"ok": True, "comment": cm}, 201)
                    return

                if path == "/sync/v1/community/rounds/tag":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    try:
                        tag = store.create_shared_round_tag(conn, int(sess["user_id"]), str(sess.get("username") or ""), body)
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(
                        conn,
                        "community_round_tagged",
                        int(sess["user_id"]),
                        int(tag.get("to_user_id") or 0) or None,
                        f"{tag.get('course_name')} ({tag.get('date')}) -> @{tag.get('to_username')}",
                    )
                    self._send_json({"ok": True, "tag": tag})
                    return

                if path == "/sync/v1/community/rounds/retract":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    b_rt = body if isinstance(body, dict) else {}
                    res_rt = store.retract_shared_round_tags(conn, int(sess["user_id"]), b_rt.get("tag_ids") or [], b_rt.get("rounds") or [])
                    if res_rt["retracted"] or res_rt["dummy_removed"]:
                        store.log_event(conn, "community_round_retracted", int(sess["user_id"]), None, f"{len(res_rt['retracted'])} tag(s) removed for everyone")
                    self._send_json({"ok": True, **res_rt})
                    return

                if path == "/sync/v1/community/dummy-players/ensure":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    raw_players = body.get("players") if isinstance(body, dict) else []
                    if not isinstance(raw_players, list):
                        self._send_error("players must be a list.", 400)
                        return
                    res_dp = store.ensure_dummy_players(conn, int(sess["user_id"]), raw_players)
                    self._send_json({"ok": True, "results": res_dp})
                    return

                m_dp_stats = re.fullmatch(r"/sync/v1/community/dummy-players/(\d+)/stats", path)
                if m_dp_stats:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    updated_dp = store.update_dummy_player_stats(conn, int(m_dp_stats.group(1)), (body or {}).get("summary") or {})
                    if not updated_dp:
                        self._send_error("Placeholder player not found.", 404)
                        return
                    self._send_json({"ok": True, "dummy": updated_dp})
                    return

                if path == "/sync/v1/admin/course-changes/keep-all":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    n_kept = store.keep_all_course_changes(conn, str(adm.get("username") or "admin"))
                    store.log_event(conn, "admin_course_changes_keep_all", int(adm["user_id"]), None, str(n_kept))
                    self._send_json({"ok": True, "kept": n_kept, "open_count": store.count_open_course_changes(conn)})
                    return

                m_cc = re.fullmatch(r"/sync/v1/admin/course-changes/(\d+)/(revert|keep)", path)
                if m_cc:
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    res_cc = store.resolve_course_change(conn, int(m_cc.group(1)), m_cc.group(2), str(adm.get("username") or "admin"))
                    if not res_cc:
                        self._send_error("Change not found.", 404)
                        return
                    store.log_event(conn, f"admin_course_change_{m_cc.group(2)}", int(adm["user_id"]), None, m_cc.group(1))
                    res_cc["open_count"] = store.count_open_course_changes(conn)
                    self._send_json(res_cc)
                    return

                if path == "/sync/v1/admin/dummy-players":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    nm = str((body or {}).get("display_name") or (body or {}).get("name") or "").strip()
                    if not nm:
                        self._send_error("display_name is required.", 400)
                        return
                    al = (body or {}).get("aliases")
                    if isinstance(al, str):
                        al = [x.strip() for x in al.split(",") if x.strip()]
                    res_dp = store.ensure_dummy_players(conn, int(adm["user_id"]), [{"name": nm, "aliases": al or [], "notes": str((body or {}).get("notes") or "")}])
                    self._send_json({"ok": True, "result": res_dp[0] if res_dp else None})
                    return

                m_adm_dp_link = re.fullmatch(r"/sync/v1/admin/dummy-players/(\d+)/link", path)
                if m_adm_dp_link:
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    try:
                        res_lk = store.link_dummy_player_to_user(conn, int(m_adm_dp_link.group(1)), int((body or {}).get("user_id") or 0), int(adm["user_id"]))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json(res_lk)
                    return

                m_adm_dp_unlink = re.fullmatch(r"/sync/v1/admin/dummy-players/(\d+)/unlink", path)
                if m_adm_dp_unlink:
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    try:
                        res_ul = store.unlink_dummy_player(conn, int(m_adm_dp_unlink.group(1)), int(adm["user_id"]))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json(res_ul)
                    return

                if path == "/sync/v1/admin/dummy-players/merge":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    try:
                        res_mg = store.merge_dummy_players(conn, int((body or {}).get("from_id") or 0), int((body or {}).get("into_id") or 0), int(adm["user_id"]))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json(res_mg)
                    return

                m_adm_dp_ren = re.fullmatch(r"/sync/v1/admin/dummy-players/(\d+)/rename", path)
                if m_adm_dp_ren:
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    al = (body or {}).get("aliases")
                    if isinstance(al, str):
                        al = [x.strip() for x in al.split(",") if x.strip()]
                    try:
                        res_rn = store.rename_dummy_player(conn, int(m_adm_dp_ren.group(1)), str((body or {}).get("display_name") or ""), aliases=al, notes=(body or {}).get("notes"))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json({"ok": True, "dummy": res_rn})
                    return

                m_adm_dp_del = re.fullmatch(r"/sync/v1/admin/dummy-players/(\d+)/delete", path)
                if m_adm_dp_del:
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    ok_d = store.delete_dummy_player(conn, int(m_adm_dp_del.group(1)), int(adm["user_id"]))
                    if not ok_d:
                        self._send_error("Placeholder player not found.", 404)
                        return
                    self._send_json({"ok": True})
                    return

                # --- FULL SOCIAL ADMIN ENDPOINTS ---
                if path == "/sync/v1/admin/social/settings":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    allowed_keys = ("community_enabled", "community_auto_approve_tags", "auto_sync_courses", "auto_import_starter_courses", "course_move_alerts")
                    upd = {k: body[k] for k in allowed_keys if isinstance(body, dict) and k in body}
                    cfg_new = store.update_settings(conn, upd)
                    store.log_event(conn, "admin_social_settings_updated", int(adm["user_id"]), None, json.dumps(upd))
                    self._send_json({
                        "ok": True,
                        "settings": {k: cfg_new.get(k) for k in allowed_keys},
                    })
                    return

                if path == "/sync/v1/admin/social/repair-defaults":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    only_off = bool((body or {}).get("only_empty_or_off", True))
                    updated_cnt = store.admin_reset_social_defaults(conn, only_empty_or_off=only_off)
                    store.log_event(conn, "admin_social_repair_defaults", int(adm["user_id"]), None, f"updated={updated_cnt}")
                    self._send_json({"ok": True, "updated_count": updated_cnt})
                    return

                m_adm_soc_u = re.fullmatch(r"/sync/v1/admin/social/users/(\d+)", path)
                if m_adm_soc_u:
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    try:
                        prof_upd = store.admin_update_user_social_profile(conn, int(m_adm_soc_u.group(1)), body or {})
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "admin_social_profile_updated", int(adm["user_id"]), int(m_adm_soc_u.group(1)), json.dumps(list((body or {}).keys())))
                    self._send_json({"ok": True, "profile": prof_upd})
                    return

                if path == "/sync/v1/admin/social/round-tags/confirm-all":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    cnt_c = store.admin_confirm_all_pending_round_tags(conn, int(adm["user_id"]))
                    self._send_json({"ok": True, "confirmed_count": cnt_c})
                    return

                m_adm_srt_act = re.fullmatch(r"/sync/v1/admin/social/round-tags/(\d+)/(confirm|approve|decline)", path)
                if m_adm_srt_act:
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    try:
                        res_t = store.admin_respond_shared_round_tag(conn, int(m_adm_srt_act.group(1)), m_adm_srt_act.group(2), int(adm["user_id"]))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    if not res_t:
                        self._send_error("Shared round tag not found.", 404)
                        return
                    self._send_json({"ok": True, "tag": res_t})
                    return

                m_adm_srt_del = re.fullmatch(r"/sync/v1/admin/social/round-tags/(\d+)/delete", path)
                if m_adm_srt_del:
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    if not store.admin_delete_shared_round_tag(conn, int(m_adm_srt_del.group(1)), int(adm["user_id"])):
                        self._send_error("Shared round tag not found.", 404)
                        return
                    self._send_json({"ok": True})
                    return

                m_rsyn = re.fullmatch(r"/sync/v1/community/rounds/(\d+)/mark-synced", path)
                if m_rsyn:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    ok_s = store.mark_round_tag_synced(conn, int(m_rsyn.group(1)), int(sess["user_id"]))
                    self._send_json({"ok": ok_s})
                    return
                    return

                # --- MASTER-WHITELISTED SHARED HUNTER CRASH OUT SYNC (POST) ---
                if path == "/sync/v1/hunter/logs":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.is_hunter_sync_allowed(conn, int(sess["user_id"])):
                        self._send_error("Account is not on the server master whitelist for Hunter Crash Out sync.", 403)
                        return
                    try:
                        rec = store.add_shared_hunter_log(conn, int(sess["user_id"]), str(sess["username"]), body or {})
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "hunter_shared_log", int(sess["user_id"]), None, f"topic={rec.get('crashout_topic')}")
                    self._send_json({"ok": True, "log": rec}, 201)
                    return

                m_hres = re.fullmatch(r"/sync/v1/hunter/logs/(\d+)/toggle-resolved", path)
                if m_hres:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.is_hunter_sync_allowed(conn, int(sess["user_id"])):
                        self._send_error("Account is not on the server master whitelist for Hunter Crash Out sync.", 403)
                        return
                    rv = body.get("resolved") if isinstance(body, dict) and "resolved" in body else None
                    rec = store.toggle_shared_hunter_resolved(conn, int(m_hres.group(1)), None if rv is None else bool(rv))
                    if not rec:
                        self._send_error("Shared Hunter log not found.", 404)
                        return
                    self._send_json({"ok": True, "log": rec})
                    return

                m_hdel = re.fullmatch(r"/sync/v1/hunter/logs/(\d+)/delete", path)
                if m_hdel:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.is_hunter_sync_allowed(conn, int(sess["user_id"])):
                        self._send_error("Account is not on the server master whitelist for Hunter Crash Out sync.", 403)
                        return
                    ok = store.delete_shared_hunter_log(conn, int(m_hdel.group(1)))
                    if not ok:
                        self._send_error("Shared Hunter log not found.", 404)
                        return
                    self._send_json({"ok": True})
                    return

                if path == "/sync/v1/admin/hunter-sync/whitelist":
                    adm = self._require_perm(conn, ("manage_users", "manage_roles"))
                    if not adm:
                        return
                    try:
                        t_uid = int(body.get("user_id") or 0)
                    except Exception:
                        self._send_error("Invalid user_id.", 400)
                        return
                    allowed = 1 if body.get("allowed") in (True, 1, "1", "true", "on") else 0
                    cur_u = conn.execute("SELECT id, username FROM users WHERE id = ?", (t_uid,)).fetchone()
                    if not cur_u:
                        self._send_error("User not found.", 404)
                        return
                    conn.execute("UPDATE users SET can_hunter_sync = ? WHERE id = ?", (allowed, t_uid))
                    store.log_event(conn, "admin_hunter_whitelist", int(adm["user_id"]), t_uid, f"allowed={allowed}")
                    self._send_json({"ok": True, "user_id": t_uid, "username": cur_u["username"], "can_hunter_sync": bool(allowed)})
                    return

                # --- DISC GOLF COLLABORATION ROOMS (POST) ---
                if path == "/sync/v1/dg-rooms":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    try:
                        room = store.create_dg_collab_room(conn, int(sess["user_id"]), str(sess.get("username") or ""), body or {})
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "dg_collab_created", int(sess["user_id"]), None, f"room={room.get('room_code')} course={room.get('course_name')}")
                    self._send_json({"ok": True, "room": room}, 201)
                    return

                if path == "/sync/v1/dg-rooms/join-by-code":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    try:
                        room = store.join_dg_collab_room_by_code(conn, str((body or {}).get("room_code") or ""), int(sess["user_id"]), str(sess.get("username") or ""))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json({"ok": True, "room": room})
                    return

                m_dgr_act = re.fullmatch(r"/sync/v1/dg-rooms/(\d+)/(join|decline|ready|invite|settings|start|score|finalize|claim|cancel)", path)
                if m_dgr_act:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    rid = int(m_dgr_act.group(1))
                    act = m_dgr_act.group(2)
                    uid = int(sess["user_id"])
                    uname = str(sess.get("username") or "")
                    b = body or {}
                    try:
                        if act == "join":
                            room = store.join_dg_collab_room(conn, rid, uid, uname)
                            if not room:
                                self._send_error("Collab room not found.", 404); return
                            self._send_json({"ok": True, "room": room})
                        elif act == "decline":
                            store.decline_dg_collab_room(conn, rid, uid)
                            self._send_json({"ok": True})
                        elif act == "ready":
                            room = store.set_dg_collab_ready(conn, rid, uid, bool(b.get("ready", True)), str(b.get("play_mode") or "classic"))
                            if not room:
                                self._send_error("You are not in this room.", 404); return
                            self._send_json({"ok": True, "room": room})
                        elif act == "invite":
                            room = store.invite_dg_collab_members(conn, rid, uid, b.get("user_ids") or [])
                            self._send_json({"ok": True, "room": room})
                        elif act == "settings":
                            room = store.update_dg_collab_settings(conn, rid, uid, b)
                            self._send_json({"ok": True, "room": room})
                        elif act == "start":
                            room = store.start_dg_collab_room(conn, rid, uid)
                            store.log_event(conn, "dg_collab_started", uid, None, f"room={room.get('room_code')}")
                            self._send_json({"ok": True, "room": room})
                        elif act == "score":
                            room = store.submit_dg_collab_score(conn, rid, uid, b)
                            self._send_json({"ok": True, "room": room})
                        elif act == "finalize":
                            room = store.finalize_dg_collab_room(conn, rid, uid)
                            store.log_event(conn, "dg_collab_finalized", uid, None, f"room={room.get('room_code')}")
                            self._send_json({"ok": True, "room": room})
                        elif act == "claim":
                            res = store.claim_dg_collab_room_copy(conn, rid, uid)
                            self._send_json(res)
                        elif act == "cancel":
                            ok = store.cancel_dg_collab_room(conn, rid, uid)
                            if not ok:
                                self._send_error("Room not found.", 404); return
                            self._send_json({"ok": True})
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                    return

                m_rresp = re.fullmatch(r"/sync/v1/community/rounds/(\d+)/respond", path)
                if m_rresp:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    action = str(body.get("action") or "").strip().lower()
                    try:
                        res = store.respond_shared_round_tag(conn, int(m_rresp.group(1)), int(sess["user_id"]), action)
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    if not res:
                        self._send_error("Pending round tag not found or not addressed to you.", 404)
                        return
                    store.log_event(
                        conn,
                        f"community_round_{res.get('status')}",
                        int(sess["user_id"]),
                        int(res.get("from_user_id") or 0) or None,
                        f"tag#{res.get('id')} {res.get('course_name')} ({res.get('date')})",
                    )
                    self._send_json({"ok": True, "tag": res})
                    return

                if path == "/sync/v1/admin/repo-archives/settings":
                    adm = self._require_perm(conn, ("manage_backups", "manage_updates"))
                    if not adm:
                        return
                    b = body or {}
                    patch = {}
                    if "enabled" in b:
                        patch["dev_repo_archive_enabled"] = bool(b.get("enabled"))
                    if "auto_daily" in b:
                        patch["dev_repo_archive_auto_daily"] = bool(b.get("auto_daily"))
                    if "target" in b:
                        patch["dev_repo_archive_target"] = str(b.get("target") or "both").strip().lower()
                    if "keep" in b:
                        patch["dev_repo_archive_keep"] = b.get("keep")
                    if "keep_all" in b:
                        patch["dev_repo_archive_keep_all"] = bool(b.get("keep_all"))
                    if "max_mb" in b:
                        patch["dev_repo_archive_max_mb"] = b.get("max_mb")
                    st = store.update_settings(conn, patch)
                    from . import repo_archive as ra_mod
                    store.log_event(
                        conn,
                        "admin_repo_archive_settings",
                        adm["user_id"],
                        None,
                        f"enabled={st.get('dev_repo_archive_enabled')} target={st.get('dev_repo_archive_target')} keep_all={st.get('dev_repo_archive_keep_all')} max_mb={st.get('dev_repo_archive_max_mb')}",
                    )
                    self._send_json({
                        "ok": True,
                        "enabled": bool(st.get("dev_repo_archive_enabled", False)),
                        "auto_daily": bool(st.get("dev_repo_archive_auto_daily", True)),
                        "target": str(st.get("dev_repo_archive_target", "both")),
                        "keep": int(st.get("dev_repo_archive_keep", 5)),
                        "keep_all": bool(st.get("dev_repo_archive_keep_all", False)),
                        "max_mb": int(st.get("dev_repo_archive_max_mb", 0)),
                        **ra_mod.list_archives(store.data_dir),
                    })
                    return

                if path == "/sync/v1/admin/repo-archives/run":
                    adm = self._require_perm(conn, ("manage_backups", "manage_updates"))
                    if not adm:
                        return
                    from . import repo_archive as ra_mod
                    st = store.get_settings(conn)
                    b = body or {}
                    tgt = str(b.get("target") or st.get("dev_repo_archive_target") or "both").strip().lower()
                    keep = int(b.get("keep") if b.get("keep") not in (None, "") else (st.get("dev_repo_archive_keep") or 5))
                    keep_all = bool(b.get("keep_all") if "keep_all" in b else st.get("dev_repo_archive_keep_all", False))
                    max_mb = int(b.get("max_mb") if b.get("max_mb") not in (None, "") else (st.get("dev_repo_archive_max_mb") or 0))
                    try:
                        res = ra_mod.archive_target(store.data_dir, tgt, keep=keep, keep_all=keep_all, max_mb=max_mb)
                    except (ValueError, RuntimeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "admin_repo_archive_run", adm["user_id"], None, f"target={tgt} ok={res.get('ok')} keep_all={keep_all} max_mb={max_mb}")
                    self._send_json(res)
                    return

                if path == "/sync/v1/admin/repo-archives/verify":
                    adm = self._require_perm(conn, ("manage_backups", "manage_updates"))
                    if not adm:
                        return
                    from . import repo_archive as ra_mod
                    try:
                        res = ra_mod.verify_archive(store.data_dir, str((body or {}).get("filename") or ""))
                    except (ValueError, RuntimeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json(res)
                    return

                self._send_error("Not found.", 404)
            except ValueError as exc:
                self._send_error(str(exc), 400)
            except Exception:
                traceback.print_exc()
                self._send_error("Internal server error.", 500)
            finally:
                conn.close()

        def do_PUT(self) -> None:
            self._dispatch_guard(self._handle_PUT)

        def _handle_PUT(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            conn = store.connect()
            try:
                if path.startswith("/api/plaid-proxy/"):
                    self._handle_plaid_proxy(conn, parsed, "POST")
                    return
                if path.startswith("/api/teller-proxy/"):
                    self._send_error("Method not allowed.", 405)
                    return
                if path.startswith("/api/mail-proxy/"):
                    self._handle_mail_proxy(conn, parsed, "POST")
                    return
                if path.startswith("/sync/v1/") and self._is_mobile_client() and store.is_mobile_blocked(conn):
                    self._send_mobile_blocked(as_html=False)
                    return

                body = self._read_json(path=path)
                if path == "/sync/v1/keystore":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    if not sess.get("can_sync", True):
                        self._send_error("Sync permission is disabled for this account.", 403)
                        return
                    extra_keys = set(body.keys()) - ALLOWED_KEYSTORE_KEYS
                    if extra_keys:
                        self._send_error(f"Rejected unexpected keystore fields: {', '.join(sorted(extra_keys))}", 400)
                        return
                    req = ("kdf_salt", "wrapped_dek_passphrase", "wrapped_dek_passphrase_iv", "recovery_kdf_salt", "wrapped_dek_recovery", "wrapped_dek_recovery_iv")
                    for k in req:
                        if not str(body.get(k) or "").strip():
                            self._send_error(f"Missing required keystore field: {k}")
                            return
                    # Create-only guard: first-time vault setup sends this header so a client that
                    # failed to read an existing keystore can never replace its DEK (which would
                    # orphan every encrypted blob and the recovery key).
                    if (self.headers.get("X-LifeLedger-Keystore-Create-Only") or "").strip() == "1":
                        if conn.execute("SELECT 1 FROM keystores WHERE user_id = ?", (sess["user_id"],)).fetchone():
                            store.log_event(conn, "keystore_create_blocked", sess["user_id"], sess["user_id"], "existing keystore")
                            self._send_error(
                                "An encryption keystore already exists for this account. Sign in and unlock it instead of creating a new one.",
                                409,
                                {"code": "keystore_exists"},
                            )
                            return
                    conn.execute(
                        """INSERT INTO keystores (
                               user_id, kdf_alg, kdf_iterations, kdf_salt,
                               wrapped_dek_passphrase, wrapped_dek_passphrase_iv,
                               recovery_kdf_iterations, recovery_kdf_salt,
                               wrapped_dek_recovery, wrapped_dek_recovery_iv,
                               key_epoch, updated_at
                           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                           ON CONFLICT(user_id) DO UPDATE SET
                               kdf_alg=excluded.kdf_alg,
                               kdf_iterations=excluded.kdf_iterations,
                               kdf_salt=excluded.kdf_salt,
                               wrapped_dek_passphrase=excluded.wrapped_dek_passphrase,
                               wrapped_dek_passphrase_iv=excluded.wrapped_dek_passphrase_iv,
                               recovery_kdf_iterations=excluded.recovery_kdf_iterations,
                               recovery_kdf_salt=excluded.recovery_kdf_salt,
                               wrapped_dek_recovery=excluded.wrapped_dek_recovery,
                               wrapped_dek_recovery_iv=excluded.wrapped_dek_recovery_iv,
                               key_epoch=excluded.key_epoch,
                               updated_at=excluded.updated_at""",
                        (
                            sess["user_id"],
                            str(body.get("kdf_alg") or "PBKDF2-SHA256") if str(body.get("kdf_alg") or "") in ("PBKDF2-SHA256", "PBKDF2-HKDF-SHA256") else "PBKDF2-SHA256",
                            max(100_000, min(1_000_000, int(body.get("kdf_iterations", 310_000)))),
                            str(body["kdf_salt"]).strip(),
                            str(body["wrapped_dek_passphrase"]).strip(),
                            str(body["wrapped_dek_passphrase_iv"]).strip(),
                            max(100_000, min(1_000_000, int(body.get("recovery_kdf_iterations", 310_000)))),
                            str(body["recovery_kdf_salt"]).strip(),
                            str(body["wrapped_dek_recovery"]).strip(),
                            str(body["wrapped_dek_recovery_iv"]).strip(),
                            max(1, int(body.get("key_epoch", 1))),
                            now_iso(),
                        ),
                    )
                    store.log_event(conn, "keystore_updated", sess["user_id"], sess["user_id"], f"epoch={max(1, int(body.get('key_epoch', 1)))}")
                    self._send_json({"ok": True, "key_epoch": max(1, int(body.get("key_epoch", 1)))})
                    return

                m_rput = re.fullmatch(r"/sync/v1/admin/roles/([a-zA-Z0-9_-]+)", path)
                if m_rput:
                    adm = self._require_perm(conn, "manage_roles")
                    if not adm:
                        return
                    try:
                        updated = store.update_role(conn, m_rput.group(1), body, actor_id=adm["user_id"], actor_role=str(adm.get("role") or "user"))
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json({"ok": True, "role": updated, "roles": store.list_roles(conn), "available_permissions": ALL_PERMISSIONS})
                    return

                m_urole = re.fullmatch(r"/sync/v1/admin/users/(\d+)/role", path)
                if m_urole:
                    adm = self._require_perm(conn, "manage_roles")
                    if not adm:
                        return
                    try:
                        res = store.set_user_role(conn, int(m_urole.group(1)), str(body.get("role") or "user"), actor_id=adm["user_id"], actor_role=str(adm.get("role") or "user"))
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json(res)
                    return

                if path == "/sync/v1/admin/mobile-access":
                    adm = self._require_perm(conn, ("manage_proxies", "manage_updates"))
                    if not adm:
                        return
                    raw_blk = body.get("blocked") if "blocked" in body else body.get("mobile_blocked")
                    blocked = raw_blk in (True, 1, "1", "true", "on")
                    store.set_mobile_blocked(blocked, conn=conn)
                    self._send_json({"ok": True, "mobile_blocked": blocked})
                    return

                if path == "/sync/v1/admin/mail-proxy":
                    adm = self._require_perm(conn, ("manage_proxies", "manage_updates"))
                    if not adm:
                        return
                    enabled = body.get("enabled") in (True, 1, "1", "true", "on")
                    store.set_mail_proxy_enabled(enabled, conn=conn, actor_id=adm["user_id"])
                    self._send_json({"ok": True, **mail_proxy.get_mail_proxy_info(db_override=enabled)})
                    return

                if path == "/sync/v1/admin/plaid-proxy":
                    adm = self._require_perm(conn, "manage_proxies")
                    if not adm:
                        return
                    patch: dict[str, Any] = {}
                    if "enabled" in body:
                        patch["enabled"] = body.get("enabled") in (True, 1, "1", "true", "on")
                    if "require_auth" in body:
                        patch["require_auth"] = body.get("require_auth") in (True, 1, "1", "true", "on")
                    if "allow_user_keys" in body:
                        patch["allow_user_keys"] = body.get("allow_user_keys") in (True, 1, "1", "true", "on")
                    if "share_host_globally" in body:
                        patch["share_host_globally"] = body.get("share_host_globally") in (True, 1, "1", "true", "on")
                    for k in ("client_id", "secret", "env"):
                        if k in body:
                            patch[k] = str(body.get(k) or "")
                    saved = store.set_plaid_proxy_config(patch, conn=conn, actor_id=adm["user_id"])
                    self._send_json({"ok": True, **plaid_proxy.get_public_plaid_info(db_override=saved, include_admin_fields=True)})
                    return

                if path == "/sync/v1/admin/price-proxy":
                    adm = self._require_perm(conn, "manage_proxies")
                    if not adm:
                        return
                    patch: dict[str, Any] = {}
                    for k in ("kroger_enabled", "openprices_enabled"):
                        if k in body:
                            patch[k] = body.get(k) in (True, 1, "1", "true", "on")
                    for k in ("kroger_client_id", "kroger_client_secret"):
                        if k in body:
                            patch[k] = str(body.get(k) or "")
                    saved = store.set_price_proxy_config(patch, conn=conn, actor_id=adm["user_id"])
                    price_proxy.clear_token_cache()
                    self._send_json({"ok": True, **price_proxy.get_public_price_info(db_override=saved, include_admin_fields=True)})
                    return

                if path == "/sync/v1/admin/teller-proxy":
                    adm = self._require_perm(conn, "manage_proxies")
                    if not adm:
                        return
                    patch: dict[str, Any] = {}
                    if "enabled" in body:
                        patch["enabled"] = body.get("enabled") in (True, 1, "1", "true", "on")
                    if "require_auth" in body:
                        patch["require_auth"] = body.get("require_auth") in (True, 1, "1", "true", "on")
                    for k in ("app_id", "env", "cert_path", "key_path"):
                        if k in body:
                            patch[k] = str(body.get(k) or "")
                    saved = store.set_teller_proxy_config(patch, conn=conn, actor_id=adm["user_id"])
                    self._send_json({"ok": True, **get_public_proxy_info(db_override=saved, include_admin_fields=True)})
                    return

                m_perms = re.fullmatch(r"/sync/v1/admin/users/(\d+)/permissions", path)
                if m_perms:
                    adm = self._require_perm(conn, "manage_users")
                    if not adm:
                        return
                    target_uid = int(m_perms.group(1))
                    if "role" in body and adm.get("role") != "admin" and "manage_roles" not in (adm.get("permissions") or []):
                        t_cur = conn.execute("SELECT role FROM users WHERE id = ?", (target_uid,)).fetchone()
                        if t_cur and str(body.get("role") or "").strip().lower() != str(t_cur["role"] or "").lower():
                            self._send_error("Missing required role permission (manage_roles).", 403)
                            return
                    try:
                        updated = store.update_user_permissions(conn, target_uid, body, actor_id=adm["user_id"], actor_role=str(adm.get("role") or "user"))
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json({"ok": True, "user": updated})
                    return

                m_quota = re.fullmatch(r"/sync/v1/admin/users/(\d+)/quota", path)
                if m_quota:
                    adm = self._require_perm(conn, "manage_users")
                    if not adm:
                        return
                    target_uid = int(m_quota.group(1))
                    trow = conn.execute("SELECT id, username, role FROM users WHERE id = ?", (target_uid,)).fetchone()
                    if not trow:
                        self._send_error("User not found.", 404)
                        return
                    if str(trow["role"] or "").lower() == "admin" and adm.get("role") != "admin":
                        self._send_error("Only full Admins can change an Admin's quota.", 403)
                        return
                    try:
                        qbytes = store.set_user_quota_mb(conn, target_uid, int(body.get("quota_mb", 0)))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "admin_user_quota", adm["user_id"], target_uid, f"{trow['username']}={qbytes // (1024 * 1024)}MB")
                    self._send_json({"ok": True, "user_id": target_uid, "quota_bytes": qbytes, "quota_mb": qbytes // (1024 * 1024)})
                    return

                if path == "/sync/v1/admin/repo-archives/settings":
                    adm = self._require_perm(conn, ("manage_backups", "manage_updates"))
                    if not adm:
                        return
                    b = body or {}
                    patch = {}
                    if "enabled" in b:
                        patch["dev_repo_archive_enabled"] = bool(b.get("enabled"))
                    if "auto_daily" in b:
                        patch["dev_repo_archive_auto_daily"] = bool(b.get("auto_daily"))
                    if "target" in b:
                        patch["dev_repo_archive_target"] = str(b.get("target") or "both").strip().lower()
                    if "keep" in b:
                        patch["dev_repo_archive_keep"] = b.get("keep")
                    if "keep_all" in b:
                        patch["dev_repo_archive_keep_all"] = bool(b.get("keep_all"))
                    if "max_mb" in b:
                        patch["dev_repo_archive_max_mb"] = b.get("max_mb")
                    st = store.update_settings(conn, patch)
                    from . import repo_archive as ra_mod
                    store.log_event(conn, "admin_repo_archive_settings", adm["user_id"], None, f"enabled={st.get('dev_repo_archive_enabled')} target={st.get('dev_repo_archive_target')}")
                    self._send_json({
                        "ok": True,
                        "enabled": bool(st.get("dev_repo_archive_enabled", False)),
                        "auto_daily": bool(st.get("dev_repo_archive_auto_daily", True)),
                        "target": str(st.get("dev_repo_archive_target", "both")),
                        "keep": int(st.get("dev_repo_archive_keep", 5)),
                        "keep_all": bool(st.get("dev_repo_archive_keep_all", False)),
                        "max_mb": int(st.get("dev_repo_archive_max_mb", 0)),
                        **ra_mod.list_archives(store.data_dir),
                    })
                    return

                if path == "/sync/v1/admin/repo-archives/run":
                    adm = self._require_perm(conn, ("manage_backups", "manage_updates"))
                    if not adm:
                        return
                    from . import repo_archive as ra_mod
                    st = store.get_settings(conn)
                    b = body or {}
                    tgt = str(b.get("target") or st.get("dev_repo_archive_target") or "both").strip().lower()
                    keep = int(b.get("keep") if b.get("keep") not in (None, "") else (st.get("dev_repo_archive_keep") or 5))
                    keep_all = bool(b.get("keep_all") if "keep_all" in b else st.get("dev_repo_archive_keep_all", False))
                    max_mb = int(b.get("max_mb") if b.get("max_mb") not in (None, "") else (st.get("dev_repo_archive_max_mb") or 0))
                    try:
                        res = ra_mod.archive_target(store.data_dir, tgt, keep=keep, keep_all=keep_all, max_mb=max_mb)
                    except (ValueError, RuntimeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "admin_repo_archive_run", adm["user_id"], None, f"target={tgt} ok={res.get('ok')}")
                    self._send_json(res)
                    return

                if path == "/sync/v1/admin/repo-archives/verify":
                    adm = self._require_perm(conn, ("manage_backups", "manage_updates"))
                    if not adm:
                        return
                    from . import repo_archive as ra_mod
                    try:
                        res = ra_mod.verify_archive(store.data_dir, str((body or {}).get("filename") or ""))
                    except (ValueError, RuntimeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json(res)
                    return

                if path == "/sync/v1/admin/backups/settings":
                    adm = self._require_perm(conn, "manage_backups")
                    if not adm:
                        return
                    try:
                        cfg = store.update_auto_backup_settings(conn, body)
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "admin_auto_backup_cfg", adm["user_id"], None, f"enabled={cfg['enabled']} every={cfg['interval_hours']}h keep={cfg['keep_count']}")
                    self._send_json({"ok": True, "settings": cfg, "backups": store.list_server_backups()})
                    return

                if path == "/sync/v1/push/schedules":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    items = body.get("schedules") if isinstance(body.get("schedules"), list) else []
                    try:
                        saved = store.replace_push_schedules(conn, sess["user_id"], items, source=str(body.get("source") or ""))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "push_schedules_updated", sess["user_id"], sess["user_id"], f"count={len(saved)}")
                    self._send_json({
                        "ok": True,
                        "schedules": saved,
                        "limits": store.get_push_limits(conn),
                    })
                    return

                if path == "/sync/v1/admin/bug-reports/settings":
                    adm = self._require_perm(conn, "manage_notifications")
                    if not adm:
                        return
                    en = body.get("enabled") in (True, 1, "1", "true", "on")
                    val = store.set_bug_reports_enabled(conn, en)
                    store.log_event(conn, "bug_reports_toggled", adm["user_id"], adm["user_id"], f"enabled={val}")
                    self._send_json({"ok": True, "enabled": val})
                    return

                m_brput = re.fullmatch(r"/sync/v1/admin/bug-reports/(\d+)", path)
                if m_brput:
                    adm = self._require_perm(conn, "view_audit")
                    if not adm:
                        return
                    updated = store.update_bug_report(conn, int(m_brput.group(1)), body)
                    if not updated:
                        self._send_error("Bug report not found.", 404)
                        return
                    self._send_json({"ok": True, "report": updated})
                    return

                if path == "/sync/v1/admin/push-limits":
                    adm = self._require_perm(conn, "manage_notifications")
                    if not adm:
                        return
                    limits = store.update_push_limits(conn, body)
                    store.log_event(conn, "admin_push_limits", adm["user_id"], None, json.dumps(limits))
                    self._send_json({"ok": True, "limits": limits, "usage": store.get_push_usage_summary(conn)})
                    return

                if path == "/sync/v1/admin/notifications/settings":
                    adm = self._require_perm(conn, "manage_notifications")
                    if not adm:
                        return
                    cfg_n = store.update_notif_settings(conn, body)
                    store.log_event(conn, "admin_notif_cfg", adm["user_id"], None, json.dumps(cfg_n)[:80])
                    self._send_json({"ok": True, "settings": cfg_n})
                    return

                if path == "/sync/v1/community/courses":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    srv_cfg = store.get_settings(conn)
                    if not srv_cfg.get("community_enabled", False):
                        self._send_error("Social / Community sharing is disabled by your server admin.", 403)
                        return
                    if body.get("auto") and not srv_cfg.get("auto_sync_courses", True):
                        self._send_json({"ok": False, "skipped": True, "auto_sync_courses": False, "error": "Automatic course sync is disabled by your server admin."}, 403)
                        return
                    try:
                        course = store.upsert_shared_course(conn, int(sess["user_id"]), str(sess.get("username") or ""), body)
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "community_course_shared", int(sess["user_id"]), None, f"{course.get('name')} ({course.get('layout')}) v{course.get('version')}")
                    self._send_json({"ok": True, "course": course, "auto_sync_courses": bool(srv_cfg.get("auto_sync_courses", True))})
                    return

                if path == "/sync/v1/community/profile":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    wants_public = bool(body.get("is_public", False))
                    if wants_public and not store.get_settings(conn).get("community_enabled", False):
                        self._send_error("Member Profiles are disabled by your server admin.", 403)
                        return
                    try:
                        prof = store.upsert_community_profile(conn, int(sess["user_id"]), body)
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(
                        conn,
                        "community_profile_updated",
                        int(sess["user_id"]),
                        None,
                        f"public={int(prof['is_public'])} dg={int(prof['share_disc_golf'])} run={int(prof['share_running'])} well={int(prof['share_wellness'])}",
                    )
                    self._send_json({"ok": True, "profile": prof})
                    return

                if path == "/sync/v1/admin/settings":
                    adm = self._require_perm(conn, "manage_limits")
                    if not adm:
                        return
                    try:
                        apply_all = bool(body.get("apply_quota_to_users", False))
                        res = store.update_settings(conn, body, apply_quota_to_users=apply_all)
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(
                        conn,
                        "admin_settings_updated",
                        adm["user_id"],
                        None,
                        f"quota={res['default_quota_mb']}MB revs={res['max_revisions']} backups={res['max_backups_per_user']} pruned={res['pruned_revisions']}",
                    )
                    self._send_json({"ok": True, "settings": res})
                    return

                self._send_error("Not found.", 404)
            except ValueError as exc:
                self._send_error(str(exc), 400)
            except Exception:
                traceback.print_exc()
                self._send_error("Internal server error.", 500)
            finally:
                conn.close()

        def do_DELETE(self) -> None:
            self._dispatch_guard(self._handle_DELETE)

        def _handle_DELETE(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            conn = store.connect()
            try:
                if path.startswith("/api/plaid-proxy/"):
                    self._send_error("Method not allowed.", 405)
                    return
                if path.startswith("/api/teller-proxy/"):
                    self._handle_teller_proxy(conn, parsed, "DELETE")
                    return
                if path.startswith("/api/mail-proxy/"):
                    self._send_error("Method not allowed.", 405)
                    return
                if path.startswith("/sync/v1/") and self._is_mobile_client() and store.is_mobile_blocked(conn):
                    self._send_mobile_blocked(as_html=False)
                    return

                m_sc = re.fullmatch(r"/sync/v1/community/courses/(\d+)", path)
                if m_sc:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    ok = store.delete_shared_course(conn, int(m_sc.group(1)), int(sess["user_id"]), is_admin=bool(sess.get("is_full_admin") or str(sess.get("role") or "").lower() == "admin"))
                    if not ok:
                        self._send_error("Shared course not found or not yours to delete.", 404)
                        return
                    conn.commit()
                    self._send_json({"ok": True})
                    return
                m_scdel = re.fullmatch(r"/sync/v1/shortcuts/tokens/(\d+)", path)
                if m_scdel:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    ok = store.revoke_ingest_token(conn, sess["user_id"], int(m_scdel.group(1)))
                    if not ok:
                        self._send_error("Token not found.", 404)
                        return
                    self._send_json({"ok": True, "tokens": store.list_ingest_tokens(conn, sess["user_id"])})
                    return
                if path == "/sync/v1/shortcuts/inbox":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    removed = store.ack_shortcut_inbox(conn, sess["user_id"], None)
                    self._send_json({"ok": True, "removed": removed})
                    return
                if path == "/sync/v1/push/schedules":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    # `?source=phone|desktop` clears just that device's list (plus legacy rows); no source clears everything.
                    src_q = str((parse_qs(urlparse(self.path).query).get("source") or [""])[0])
                    rc = store.clear_push_schedules(conn, sess["user_id"], src_q)
                    self._send_json({"ok": True, "removed": int(rc or 0)})
                    return
                m_brdel = re.fullmatch(r"/sync/v1/bug-reports/(\d+)", path)
                if m_brdel:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    bid = int(m_brdel.group(1))
                    is_adm = str(sess.get("role") or "") == "admin"
                    ok = store.delete_bug_report(conn, bid, user_id=None if is_adm else sess["user_id"])
                    self._send_json({"ok": ok, "deleted_id": bid}, 200 if ok else 404)
                    return
                m_abrdel = re.fullmatch(r"/sync/v1/admin/bug-reports/(\d+)", path)
                if m_abrdel:
                    adm = self._require_perm(conn, "view_audit")
                    if not adm:
                        return
                    bid = int(m_abrdel.group(1))
                    ok = store.delete_bug_report(conn, bid, user_id=None)
                    self._send_json({"ok": ok, "deleted_id": bid}, 200 if ok else 404)
                    return
                m_bak = re.fullmatch(r"/sync/v1/backups/(\d+)", path)
                if m_bak:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    bid = int(m_bak.group(1))
                    row = conn.execute("SELECT id FROM sync_backups WHERE id = ? AND user_id = ?", (bid, sess["user_id"])).fetchone()
                    if not row:
                        self._send_error("Backup not found.", 404)
                        return
                    conn.execute("DELETE FROM sync_backups WHERE id = ? AND user_id = ?", (bid, sess["user_id"]))
                    store.log_event(conn, "backup_deleted", sess["user_id"], sess["user_id"], f"id={bid}")
                    self._send_json({"ok": True, "deleted_id": bid})
                    return
                m_rdel = re.fullmatch(r"/sync/v1/admin/roles/([a-zA-Z0-9_-]+)", path)
                if m_rdel:
                    adm = self._require_perm(conn, "manage_roles")
                    if not adm:
                        return
                    try:
                        res = store.delete_role(conn, m_rdel.group(1), actor_id=adm["user_id"], actor_role=str(adm.get("role") or "user"))
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json({**res, "roles": store.list_roles(conn)})
                    return

                m_ndel = re.fullmatch(r"/sync/v1/admin/notifications/(\d+)", path)
                if m_ndel:
                    adm = self._require_perm(conn, "manage_notifications")
                    if not adm:
                        return
                    ok = store.delete_notification(conn, int(m_ndel.group(1)))
                    if not ok:
                        self._send_error("Notification not found.", 404)
                        return
                    self._send_json({"ok": True, "notifications": store.list_all_notifications_admin(conn)})
                    return

                m_ufol = re.fullmatch(r"/sync/v1/community/follow/(\d+)", path)
                if m_ufol:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    ok = store.unfollow_community_member(conn, int(sess["user_id"]), int(m_ufol.group(1)))
                    self._send_json({"ok": ok})
                    return

                m_cdel = re.fullmatch(r"/sync/v1/community/comments/(\d+)", path)
                if m_cdel:
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    try:
                        ok = store.delete_community_comment(conn, int(m_cdel.group(1)), int(sess["user_id"]), is_admin=(sess.get("role") == "admin"))
                    except PermissionError as exc:
                        self._send_error(str(exc), 403)
                        return
                    if not ok:
                        self._send_error("Comment not found.", 404)
                        return
                    self._send_json({"ok": True})
                    return

                m_ipdel = re.fullmatch(r"/sync/v1/admin/ip-bans/(\d+)", path)
                if m_ipdel:
                    adm = self._require_perm(conn, "manage_ip_bans")
                    if not adm:
                        return
                    ok = store.unban_ip(conn, int(m_ipdel.group(1)))
                    if not ok:
                        self._send_error("IP ban not found.", 404)
                        return
                    store.log_event(conn, "admin_ip_unban", adm["user_id"], None, f"id={m_ipdel.group(1)}")
                    self._send_json({"ok": True, "ip_bans": store.list_ip_bans(conn)})
                    return

                m_radel = re.fullmatch(r"/sync/v1/admin/repo-archives/([A-Za-z0-9._-]+)", path)
                if m_radel:
                    adm = self._require_perm(conn, ("manage_backups", "manage_updates"))
                    if not adm:
                        return
                    from . import repo_archive as ra_mod
                    fname = m_radel.group(1)
                    if not ra_mod.delete_archive(store.data_dir, fname):
                        self._send_error("Repo archive not found.", 404)
                        return
                    store.log_event(conn, "admin_repo_archive_deleted", adm["user_id"], None, fname)
                    self._send_json({"ok": True, "deleted": fname, **ra_mod.list_archives(store.data_dir)})
                    return

                m_bdel = re.fullmatch(r"/sync/v1/admin/backups/([A-Za-z0-9._-]+)", path)
                if m_bdel:
                    adm = self._require_perm(conn, "manage_backups")
                    if not adm:
                        return
                    fname = m_bdel.group(1)
                    try:
                        removed = store.delete_server_backup(fname)
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    if not removed:
                        self._send_error("Backup file not found.", 404)
                        return
                    store.log_event(conn, "admin_backup_deleted", adm["user_id"], None, fname)
                    self._send_json({"ok": True, "deleted": fname, "backups": store.list_server_backups()})
                    return

                self._send_error("Not found.", 404)
            except ValueError as exc:
                self._send_error(str(exc), 400)
            except Exception:
                traceback.print_exc()
                self._send_error("Internal server error.", 500)
            finally:
                conn.close()

    return SyncHandler


def _start_auto_backup_scheduler(store: SyncStore) -> threading.Thread:
    """Background daemon that takes periodic WAL-consistent SQLite backups."""
    def _loop() -> None:
        while True:
            time.sleep(60)
            try:
                conn = store.connect()
                try:
                    cfg = store.get_auto_backup_settings(conn)
                    if not cfg["enabled"]:
                        continue
                    last_s = str(cfg.get("last_backup_at") or "").strip()
                    due = True
                    if last_s:
                        try:
                            last_dt = dt.datetime.fromisoformat(last_s.replace("Z", "+00:00"))
                            if last_dt.tzinfo is None:
                                last_dt = last_dt.replace(tzinfo=dt.timezone.utc)
                            age_hrs = (dt.datetime.now(dt.timezone.utc) - last_dt).total_seconds() / 3600.0
                            due = age_hrs >= float(cfg["interval_hours"])
                        except ValueError:
                            due = True
                    if not due:
                        continue
                    fname = store.run_server_backup("auto", keep_count=int(cfg["keep_count"]))
                    store.record_auto_backup_result(conn, fname, "ok" if fname else "empty")
                    store.log_event(conn, "auto_db_backup", None, None, fname or "failed")
                finally:
                    conn.close()
            except Exception as exc:
                try:
                    conn = store.connect()
                    try:
                        store.record_auto_backup_result(conn, "", f"error: {exc}")
                    finally:
                        conn.close()
                except Exception:
                    pass

    t = threading.Thread(target=_loop, name="lifeledger-auto-backup", daemon=True)
    t.start()
    return t


def _start_terminal_commands(store: SyncStore) -> threading.Thread | None:
    """Interactive terminal commands when running in a live TTY console."""
    if not sys.stdin or not sys.stdin.isatty():
        return None

    def _loop() -> None:
        while True:
            try:
                line = sys.stdin.readline()
                if not line:
                    break
                cmd = line.strip().lower()
                if not cmd:
                    continue
                if cmd in ("block-mobile", "mobile off", "disable-mobile"):
                    store.set_mobile_blocked(True)
                    print("[terminal] Mobile access is now BLOCKED (instant — no restart required).")
                elif cmd in ("allow-mobile", "unblock-mobile", "mobile on", "enable-mobile"):
                    store.set_mobile_blocked(False)
                    print("[terminal] Mobile access is now ALLOWED (instant).")
                elif cmd == "status":
                    mb = "BLOCKED" if store.is_mobile_blocked() else "ALLOWED"
                    print(f"[terminal] Server v{SERVER_VERSION} | Mobile PWA: {mb}")
                elif cmd == "help":
                    print("[terminal] Commands: block-mobile | allow-mobile | status | help")
                else:
                    print(f"[terminal] Unknown command '{cmd}'. Type 'help' for commands.")
            except (EOFError, OSError):
                break
            except Exception as exc:
                print(f"[terminal] Command error: {exc}")

    t = threading.Thread(target=_loop, name="lifeledger-terminal-cmds", daemon=True)
    t.start()
    return t


def run_sync_server(
    host: str = "127.0.0.1",
    port: int = 8750,
    data_dir: str | None = None,
    auto_first_admin: bool = True,
    cors_origins: list[str] | None = None,
    default_quota_mb: int = DEFAULT_QUOTA_MB,
    max_revisions: int = DEFAULT_MAX_REVISIONS,
    trust_proxy: bool = False,
) -> tuple[ThreadingHTTPServer, SyncStore]:
    store = SyncStore(data_dir=data_dir, default_quota_bytes=default_quota_mb * 1024 * 1024, max_revisions=max_revisions)
    handler = make_handler(
        store,
        auto_first_admin=auto_first_admin,
        allowed_origins=set(cors_origins or []),
        trust_proxy=trust_proxy,
    )
    class HardenedHTTPServer(ThreadingHTTPServer):
        daemon_threads = True
        request_queue_size = 64
        allow_reuse_address = True
    server = HardenedHTTPServer((host, port), handler)
    _start_auto_backup_scheduler(store)
    return server, store


def _env_flag(name: str, default: bool = False) -> bool:
    val = os.environ.get(name, "").strip().lower()
    if not val:
        return default
    return val in ("1", "true", "yes", "on")


def _load_dotenv_file(env_path: Path | None = None) -> int:
    """Load key=value pairs from .env into os.environ (never overrides existing env vars).

    Ensures Windows (run-server.bat), systemd, and direct python -m launches all load
    TELLER_*, SMTP_*, MAIL_PROXY_*, and SYNC_* settings identically to run-server.sh.
    """
    candidates = [env_path] if env_path else [Path.cwd() / ".env", Path(__file__).resolve().parent.parent / ".env"]
    loaded = 0
    seen: set[Path] = set()
    for p in candidates:
        if not p:
            continue
        rp = p.resolve()
        if rp in seen or not rp.is_file():
            continue
        seen.add(rp)
        try:
            for raw_line in rp.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                if line.startswith("export "):
                    line = line[7:].strip()
                k, v = line.split("=", 1)
                key = k.strip()
                val = v.strip()
                if not key:
                    continue
                if len(val) >= 2 and val[0] == val[-1] and val[0] in ('"', "'"):
                    val = val[1:-1]
                if key not in os.environ:
                    os.environ[key] = val
                    loaded += 1
        except Exception:
            pass
    return loaded


def main() -> None:
    _load_dotenv_file()
    env_cors = [o.strip() for o in os.environ.get("SYNC_CORS_ORIGINS", "").split(",") if o.strip()]
    parser = argparse.ArgumentParser(description="LifeLedger Zero-Knowledge E2EE Sync Server")
    parser.add_argument("--host", default=os.environ.get("SYNC_HOST", "127.0.0.1"), help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("SYNC_PORT", "8750")), help="Port (default: 8750)")
    parser.add_argument("--data-dir", default=os.environ.get("SYNC_SERVER_DATA_DIR") or None, help="Sync DB directory (default: data)")
    parser.add_argument("--cors-origin", action="append", default=env_cors, help="Allowed origin for future iPhone PWA (repeatable)")
    parser.add_argument("--quota-mb", type=int, default=int(os.environ.get("SYNC_QUOTA_MB", str(DEFAULT_QUOTA_MB))), help="Per-user storage quota in MB (default: 1024 = 1 GB)")
    parser.add_argument("--max-revisions", type=int, default=int(os.environ.get("SYNC_MAX_REVISIONS", str(DEFAULT_MAX_REVISIONS))), help="Encrypted revisions kept per user")
    parser.add_argument("--no-auto-first-admin", action="store_true", default=_env_flag("SYNC_NO_AUTO_FIRST_ADMIN"), help="Require --create-admin even for the very first account")
    parser.add_argument("--trust-proxy", action="store_true", default=_env_flag("SYNC_TRUST_PROXY"), help="Read CF-Connecting-IP / X-Forwarded-For behind Cloudflare Tunnel or reverse proxy")
    parser.add_argument("--create-admin", metavar="USERNAME", help="Create or promote an admin account interactively")
    parser.add_argument("--block-mobile", action="store_true", default=_env_flag("SYNC_BLOCK_MOBILE"), help="Block all mobile PWA (/m/) access on startup (persists)")
    parser.add_argument("--allow-mobile", action="store_true", help="Allow mobile PWA (/m/) access on startup (persists)")
    parser.add_argument("--set-mobile-access", choices=("block", "allow"), help="Toggle mobile access live in the DB and exit (no restart needed)")
    args = parser.parse_args()

    store = SyncStore(data_dir=args.data_dir, default_quota_bytes=args.quota_mb * 1024 * 1024, max_revisions=args.max_revisions)
    if args.set_mobile_access:
        blocked = args.set_mobile_access == "block"
        store.set_mobile_blocked(blocked)
        print(f"Mobile access is now {'BLOCKED' if blocked else 'ALLOWED'} (applied immediately to running server).")
        return
    if args.block_mobile:
        store.set_mobile_blocked(True)
    elif args.allow_mobile:
        store.set_mobile_blocked(False)
    if args.create_admin:
        if not USERNAME_RE.match(args.create_admin):
            raise SystemExit("Invalid username (3-32 chars: letters, numbers, ., _, -).")
        pw = getpass.getpass(f"Password for admin '{args.create_admin}' (min 8 chars): ")
        if len(pw) < 8:
            raise SystemExit("Password must be at least 8 characters.")
        res = store.create_admin_cli(args.create_admin, pw)
        print(f"Admin ready: {res}")
        return

    server, st = run_sync_server(
        host=args.host,
        port=args.port,
        data_dir=args.data_dir,
        auto_first_admin=not args.no_auto_first_admin,
        cors_origins=args.cors_origin,
        default_quota_mb=args.quota_mb,
        max_revisions=args.max_revisions,
        trust_proxy=args.trust_proxy,
    )
    print(f"LifeLedger E2EE Sync Server listening on http://{args.host}:{args.port} (DB: {st.db_path})")
    print("Web Console: http://" + args.host + f":{args.port}/")
    print("Zero-knowledge mode: stores only opaque ciphertext, wrapped key envelopes, and account metadata.")
    if args.trust_proxy:
        print("Proxy mode enabled: reading client IP from CF-Connecting-IP / X-Forwarded-For.")
    print(f"Mobile PWA access: {'BLOCKED' if st.is_mobile_blocked() else 'ALLOWED'} (type 'block-mobile' or 'allow-mobile' anytime)")
    _start_terminal_commands(st)
    push_sched_mod.start_scheduler(st)
    auto_updater_mod.start_auto_updater(st)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping sync server...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
