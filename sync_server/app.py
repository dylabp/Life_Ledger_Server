#!/usr/bin/env python3
"""LifeLedger Zero-Knowledge E2EE Sync Server (ALPHA-CROSSPLAT).

Pure Python stdlib + isolated SQLite. Zero external dependencies.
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
    "/manifest.webmanifest": ("manifest.webmanifest", "application/manifest+json; charset=utf-8"),
    "/apple-touch-icon.png": ("apple-touch-icon.png", "image/png"),
    "/favicon.ico": ("apple-touch-icon.png", "image/png"),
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
    "default-src 'self'; script-src 'self' https://cdn.teller.io; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data:; connect-src 'self' https://api.teller.io https://*.teller.io; "
    "frame-src 'self' https://teller.io https://*.teller.io; "
    "worker-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'"
)


def _read_pwa_version() -> str:
    vp = PWA_DIR / "pwa_version.json"
    if vp.is_file():
        try:
            return str(json.loads(vp.read_text(encoding="utf-8")).get("pwa_version") or "")
        except Exception:
            pass
    return ""

from .changelog import SERVER_CHANGELOG
from .teller_proxy import forward_teller_request, get_proxy_env_config, get_public_proxy_info
from .db import (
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
    general_limiter = RateLimiter(max_attempts=120, window_seconds=60)
    limiter = RateLimiter(max_attempts=15, window_seconds=300)
    reg_limiter = RateLimiter(max_attempts=3, window_seconds=3600)
    req_slots = threading.BoundedSemaphore(MAX_CONCURRENT_REQUESTS)
    origins = allowed_origins or set()
    req_logs: deque[dict[str, Any]] = deque(maxlen=500)
    req_log_lock = threading.Lock()
    PROBE_PATTERNS = ("/.env", "/wp-admin", "/wp-login", "/phpmyadmin", "/.git", "/etc/passwd", "/cgi-bin", "/actuator", "/config.json", "..", "\\", "%2e%2e", "%00", ".sqlite", ".db")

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
            self.send_header("Permissions-Policy", "geolocation=(), microphone=(), camera=(), usb=()")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            if trust_proxy and (self.headers.get("X-Forwarded-Proto") or "").strip().lower() == "https":
                self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")

        def _preflight_guard(self, is_auth_endpoint: bool = False) -> bool:
            """Check concurrency slot, temp flood block, and global per-IP rate limit."""
            ip = self._client_ip()
            if general_limiter.is_blocked(f"flood:{ip}"):
                self._send_error("Temporarily blocked due to abusive request volume.", 429, {"retry_after": 60})
                return False
            allowed, newly_blocked = general_limiter.allow(f"ip:{ip}", auto_block_strikes=10, block_seconds=900)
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
            if fpath.name in ("index.html", "sw.js", "manifest.webmanifest", "pwa_version.json", "app.js", "styles.css"):
                self.send_header("Cache-Control", "no-cache")
            else:
                self.send_header("Cache-Control", "public, max-age=3600")
            if fpath.name == "sw.js":
                self.send_header("Service-Worker-Allowed", "/m/")
            self._security_headers()
            self.send_header("Content-Security-Policy", PWA_CSP_HEADER)
            self.end_headers()
            self.wfile.write(raw)
            return True

        def _cors_headers(self) -> None:
            origin = (self.headers.get("Origin") or "").strip()
            if origin and origin in origins:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Teller-Access-Token")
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
                is_large = any(path.startswith(p) for p in LARGE_BODY_PATHS)
                if is_large:
                    try:
                        max_bytes = store.get_settings()["max_upload_mb"] * 1024 * 1024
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
            return sess

        def _require_admin(self, conn) -> dict[str, Any] | None:
            sess = self._require_user(conn)
            if not sess:
                return None
            if sess["role"] != "admin":
                self._send_error("Admin privileges required.", 403)
                return None
            return sess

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
            finally:
                req_slots.release()
                try:
                    raw_path = (urlparse(self.path).path or "/")[:160]
                    # Never log Teller account IDs or any proxy sub-path details
                    if raw_path.startswith("/api/teller-proxy/"):
                        raw_path = "/api/teller-proxy/[redacted]"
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

        def _handle_teller_proxy(self, conn, parsed, method: str) -> None:
            path = parsed.path
            if path == "/api/teller-proxy/config" and method == "GET":
                self._send_json(get_public_proxy_info())
                return
            pcfg = get_proxy_env_config()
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
            )
            self.send_response(status)
            self.send_header("Content-Type", ctype if "json" in ctype.lower() else "application/json; charset=utf-8")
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
            if path == "/m" or path.startswith("/m/"):
                self._serve_pwa(path)
                return
            conn = store.connect()
            try:
                if path.startswith("/api/teller-proxy/"):
                    self._handle_teller_proxy(conn, parsed, "GET")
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
                        "approval_required": not pub_su,
                        "teller_proxy": get_public_proxy_info(),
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
                    self._send_json({
                        "user_id": sess["user_id"],
                        "username": sess["username"],
                        "role": sess["role"],
                        "status": sess["status"],
                        "device_id": sess["device_id"],
                        "device_name": sess["device_name"],
                        "session_id": sess["session_id"],
                        "latest_rev": latest_rev,
                        "storage_bytes": used,
                        "quota_bytes": sess["quota_bytes"],
                    })
                    return

                if path == "/sync/v1/devices":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    rows = conn.execute(
                        """SELECT id, device_id, device_name, created_at, last_seen_at, expires_at, revoked_at
                           FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 50""",
                        (sess["user_id"],),
                    ).fetchall()
                    out = [{**dict(r), "is_current": int(r["id"]) == int(sess["session_id"]), "is_active": not r["revoked_at"]} for r in rows]
                    self._send_json({"devices": out})
                    return

                if path == "/sync/v1/keystore":
                    sess = self._require_user(conn)
                    if not sess:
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
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    counts = {"total": 0, "pending": 0, "approved": 0, "rejected": 0, "disabled": 0}
                    for r in conn.execute("SELECT status, COUNT(*) AS cnt FROM users GROUP BY status").fetchall():
                        st = r["status"]
                        counts[st] = int(r["cnt"])
                        counts["total"] += int(r["cnt"])
                    active_sessions = int(conn.execute("SELECT COUNT(*) FROM sessions WHERE revoked_at = '' AND expires_at >= ?", (now_iso(),)).fetchone()[0])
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

                if path == "/sync/v1/admin/backups/settings":
                    adm = self._require_admin(conn)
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

                if path == "/sync/v1/admin/settings":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    self._send_json({"settings": store.get_settings(conn), "metadata_only": True})
                    return

                if path == "/sync/v1/admin/database":
                    adm = self._require_admin(conn)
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
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    self._send_json({
                        "settings": store.get_auto_backup_settings(conn),
                        "backups": store.list_server_backups(),
                    })
                    return

                if path == "/sync/v1/admin/updates/status":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    qs = parse_qs(parsed.query)
                    do_fetch = (qs.get("fetch", ["0"])[0] in ("1", "true", "yes"))
                    req_br = str(qs.get("branch", [""])[0] or "").strip()
                    self._send_json(get_updater_status(store, fetch=do_fetch, target_branch=req_br))
                    return

                if path == "/sync/v1/admin/users":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    # Explicitly select metadata columns only — NEVER touch ciphertext, keys, or hashes.
                    rows = conn.execute(
                        """SELECT u.id, u.username, u.role, u.status, u.quota_bytes,
                                  u.can_sync, u.can_mobile, u.can_backup, u.is_banned, u.ban_reason, u.banned_at, u.last_ip,
                                  u.created_at, u.approved_at, u.last_login_at, u.last_sync_at,
                                  (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.revoked_at = '' AND s.expires_at >= ?) AS active_devices,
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
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    self._send_json({"ip_bans": store.list_ip_bans(conn)})
                    return

                if path == "/sync/v1/admin/mobile-access":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    self._send_json({"mobile_blocked": store.is_mobile_blocked(conn)})
                    return

                if path == "/sync/v1/notifications":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    self._send_json({"notifications": store.list_notifications_for_user(conn, sess["user_id"], sess["role"])})
                    return

                if path == "/sync/v1/admin/notifications":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    self._send_json({
                        "notifications": store.list_all_notifications_admin(conn),
                        "settings": store.get_notif_settings(conn),
                    })
                    return

                if path == "/sync/v1/admin/notifications/settings":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    self._send_json({"settings": store.get_notif_settings(conn)})
                    return

                if path == "/sync/v1/admin/security":
                    adm = self._require_admin(conn)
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
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    rows = conn.execute(
                        """SELECT id, event, actor_user_id, target_user_id, detail, created_at
                           FROM audit_log ORDER BY id DESC LIMIT 100"""
                    ).fetchall()
                    self._send_json({"events": [dict(r) for r in rows]})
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
                if path.startswith("/api/teller-proxy/"):
                    self._handle_teller_proxy(conn, parsed, "DELETE")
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
                    password = str(body.get("password") or "")
                    if not USERNAME_RE.match(username):
                        self._send_error("Username must be 3–32 chars (letters, numbers, ., _, -).")
                        return
                    if len(password) < 8:
                        self._send_error("Password must be at least 8 characters.")
                        return
                    salt, p_hash, iters = hash_password(password)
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
                            """INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                            (username, salt, p_hash, iters, role, status, cfg["default_quota_mb"] * 1024 * 1024, ts, approved_at),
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
                    password = str(body.get("password") or "")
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
                    raw_token = secrets.token_urlsafe(32)
                    t_hash = hash_token(raw_token)
                    ts = now_iso()
                    keep_signed_in = bool(body.get("keep_signed_in"))
                    ttl_days = EXTENDED_SESSION_DAYS if keep_signed_in else SESSION_DAYS
                    exp = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=ttl_days)).isoformat(timespec="seconds")
                    cur = conn.execute(
                        """INSERT INTO sessions (user_id, device_id, device_name, token_hash, created_at, last_seen_at, expires_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?)""",
                        (row["id"], device_id, device_name, t_hash, ts, ts, exp),
                    )
                    conn.execute("UPDATE users SET last_login_at = ?, last_ip = ? WHERE id = ?", (ts, ip[:64], row["id"]))
                    store.log_event(conn, "login_success", int(row["id"]), int(row["id"]), device_name)
                    self._send_json({
                        "ok": True,
                        "token": raw_token,
                        "session_id": int(cur.lastrowid),
                        "device_id": device_id,
                        "device_name": device_name,
                        "expires_at": exp,
                        "user": {
                            "user_id": int(row["id"]),
                            "username": row["username"],
                            "role": row["role"],
                            "status": row["status"],
                        },
                    })
                    return

                if path == "/sync/v1/auth/logout":
                    sess = self._require_user(conn)
                    if not sess:
                        return
                    conn.execute("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?", (now_iso(), sess["session_id"], sess["user_id"]))
                    store.log_event(conn, "logout", sess["user_id"], sess["user_id"], sess["device_name"])
                    self._send_json({"ok": True})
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
                        cur_rev = int(conn.execute("SELECT COALESCE(MAX(rev), 0) FROM sync_blobs WHERE user_id = ?", (sess["user_id"],)).fetchone()[0])
                        if base_rev != cur_rev:
                            conn.execute("ROLLBACK")
                            self._send_error(
                                f"Revision conflict: expected base_rev={cur_rev}, got {base_rev}.",
                                409,
                                {"latest_rev": cur_rev, "expected_base_rev": base_rev},
                            )
                            return
                        used = store.get_user_storage_bytes(conn, sess["user_id"])
                        if used + size_bytes > int(sess["quota_bytes"]):
                            conn.execute("ROLLBACK")
                            self._send_error("Storage quota exceeded.", 413, {"storage_bytes": used, "quota_bytes": int(sess["quota_bytes"])})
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
                        conn.execute("COMMIT")
                    except Exception:
                        conn.execute("ROLLBACK")
                        raise
                    try:
                        q_bytes = max(1, int(sess["quota_bytes"]))
                        if (used + size_bytes) >= int(q_bytes * 0.85) and store.get_notif_settings(conn).get("notif_on_quota_warn", True):
                            pct = min(100, int(((used + size_bytes) / q_bytes) * 100))
                            q_title = f"Storage Quota Warning: {sess['username']}"
                            if not conn.execute("SELECT 1 FROM admin_notifications WHERE title = ? AND created_at >= ? LIMIT 1", (q_title, ts[:10])).fetchone():
                                store.create_notification(
                                    conn,
                                    q_title,
                                    f"User '{sess['username']}' reached {pct}% of their storage quota ({(used + size_bytes) // (1024 * 1024)} MB used).",
                                    severity="warn",
                                    category="system",
                                    audience="admins",
                                    expires_hours=72,
                                )
                    except Exception:
                        pass
                    self._send_json(
                        {"ok": True, "rev": new_rev, "size_bytes": size_bytes, "ciphertext_sha256": actual_sha, "created_at": ts},
                        201,
                    )
                    return

                if path == "/sync/v1/backups":
                    sess = self._require_user(conn)
                    if not sess:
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
                        if used + size_bytes > int(sess["quota_bytes"]):
                            conn.execute("ROLLBACK")
                            self._send_error("Storage quota exceeded.", 413, {"storage_bytes": used, "quota_bytes": int(sess["quota_bytes"])})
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
                    used = store.get_user_storage_bytes(conn, sess["user_id"])
                    if used + size_bytes > int(sess["quota_bytes"]):
                        self._send_error("Storage quota exceeded.", 413)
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
                    self._send_json({"ok": True, "blob_id": bid, "size_bytes": size_bytes}, 201)
                    return

                # --- ADMIN-ONLY SERVER UPDATER (GIT / DIRECT CLOUD / DROP-IN ZIP / RESTART) ---
                if path.startswith("/sync/v1/admin/updates/"):
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    sub = path[len("/sync/v1/admin/updates/"):]
                    try:
                        if sub == "git-init":
                            res = init_git_repo(store, branch=str(body.get("branch") or ""))
                        elif sub == "git-pull":
                            res = pull_latest(store, branch=str(body.get("branch") or ""), force_clean=bool(body.get("force_clean")))
                        elif sub == "git-clean":
                            res = reset_local_code(store)
                        elif sub == "git-checkout":
                            res = checkout_commit(store, sha=str(body.get("sha") or ""), force_clean=bool(body.get("force_clean")))
                        elif sub == "cloud-sync":
                            res = sync_from_github_zip(store, branch=str(body.get("branch") or ""))
                        elif sub == "upload-zip":
                            res = apply_update_zip_base64(store, str(body.get("zip_base64") or ""))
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
                    lid = int(m_lk_post.group(1))
                    uid = int(sess["user_id"])
                    lrow = conn.execute("SELECT * FROM account_links WHERE id = ? AND status = 'accepted'", (lid,)).fetchone()
                    if not lrow or uid not in (int(lrow["requester_user_id"]), int(lrow["target_user_id"])):
                        self._send_error("Link not found or not accepted.", 403)
                        return
                    ct = str(body.get("ciphertext") or "")
                    iv = str(body.get("iv") or "")
                    aad = str(body.get("aad") or "")
                    sha = str(body.get("ciphertext_sha256") or "")
                    if not ct or not iv:
                        self._send_error("Encrypted ciphertext and iv are required.", 400)
                        return
                    next_rev = int(conn.execute("SELECT COALESCE(MAX(rev), 0) FROM link_shared_blobs WHERE link_id = ?", (lid,)).fetchone()[0]) + 1
                    sz = len(ct.encode("utf-8"))
                    conn.execute(
                        "INSERT INTO link_shared_blobs (link_id, rev, sender_user_id, iv, aad, ciphertext, ciphertext_sha256, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        (lid, next_rev, uid, iv, aad, ct, sha, sz, now_iso()),
                    )
                    store.log_event(conn, "link_blob_pushed", uid, None, f"link={lid} r{next_rev} ({sz}B)")
                    self._send_json({"ok": True, "link_id": lid, "rev": next_rev, "size_bytes": sz}, 201)
                    return

                if path == "/sync/v1/admin/database/check":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    chk = conn.execute("PRAGMA integrity_check").fetchall()
                    msgs = [str(r[0]) for r in chk]
                    ok = len(msgs) == 1 and msgs[0].lower() == "ok"
                    store.log_event(conn, "admin_db_check", adm["user_id"], None, "ok" if ok else msgs[0][:80])
                    self._send_json({"ok": ok, "messages": msgs})
                    return

                if path == "/sync/v1/admin/database/backup":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    cfg = store.get_auto_backup_settings(conn)
                    bname = store.run_server_backup("admin-manual", keep_count=max(5, int(cfg["keep_count"])))
                    store.log_event(conn, "admin_db_backup", adm["user_id"], None, bname)
                    self._send_json({"ok": bool(bname), "backup_file": bname})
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
                    pw = str(body.get("password") or "")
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
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    target_uid = int(m_udel.group(1))
                    adm_pw = str(body.get("admin_password") or "")
                    confirm_user = str(body.get("confirm_username") or "").strip()
                    confirm_txt = str(body.get("confirm_text") or "").strip().upper()
                    include_archives = bool(body.get("include_archives", True))
                    arow = conn.execute("SELECT password_salt, password_hash, password_iters FROM users WHERE id = ?", (adm["user_id"],)).fetchone()
                    if not arow or not adm_pw or not verify_password(adm_pw, arow["password_salt"], arow["password_hash"], int(arow["password_iters"])):
                        self._send_error("Admin password is incorrect.", 403)
                        return
                    trow = conn.execute("SELECT username FROM users WHERE id = ?", (target_uid,)).fetchone()
                    if not trow:
                        self._send_error("Target user not found.", 404)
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
                    adm = self._require_admin(conn)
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
                    adm = self._require_admin(conn)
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

                # --- ADMIN ACTIONS (ACCOUNT & SESSION MANAGEMENT ONLY) ---
                if path == "/sync/v1/admin/notifications":
                    adm = self._require_admin(conn)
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

                if path == "/sync/v1/admin/security/clear-logs":
                    adm = self._require_admin(conn)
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
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    cleared = general_limiter.clear_blocks() + limiter.clear_blocks() + reg_limiter.clear_blocks()
                    store.log_event(conn, "admin_sec_blocks_cleared", adm["user_id"], None, f"cleared={cleared}")
                    self._send_json({"ok": True, "cleared": cleared})
                    return

                if path == "/sync/v1/admin/ip-bans":
                    adm = self._require_admin(conn)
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
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    target_uid = int(m_ban.group(1))
                    act = m_ban.group(2)
                    trow = conn.execute("SELECT id, username, last_ip FROM users WHERE id = ?", (target_uid,)).fetchone()
                    if not trow:
                        self._send_error("User not found.", 404)
                        return
                    if act == "ban":
                        if target_uid == adm["user_id"]:
                            self._send_error("You cannot ban your own admin account.", 400)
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
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    target_uid = int(m_adm.group(1))
                    action = m_adm.group(2)
                    trow = conn.execute("SELECT id, username, role, status FROM users WHERE id = ?", (target_uid,)).fetchone()
                    if not trow:
                        self._send_error("User not found.", 404)
                        return
                    ts = now_iso()
                    if action == "approve":
                        conn.execute("UPDATE users SET status = 'approved', approved_at = ? WHERE id = ?", (ts, target_uid))
                    elif action == "reject":
                        conn.execute("UPDATE users SET status = 'rejected' WHERE id = ?", (target_uid,))
                        conn.execute("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at = ''", (ts, target_uid))
                    elif action == "disable":
                        if target_uid == adm["user_id"]:
                            self._send_error("You cannot disable your own admin account.", 400)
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
                if path.startswith("/api/teller-proxy/"):
                    self._handle_teller_proxy(conn, parsed, "DELETE")
                    return
                if path.startswith("/sync/v1/") and self._is_mobile_client() and store.is_mobile_blocked(conn):
                    self._send_mobile_blocked(as_html=False)
                    return
                body = self._read_json(path=path)
                if path == "/sync/v1/keystore":
                    sess = self._require_user(conn)
                    if not sess:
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
                            "PBKDF2-SHA256",
                            max(100_000, int(body.get("kdf_iterations", 310_000))),
                            str(body["kdf_salt"]).strip(),
                            str(body["wrapped_dek_passphrase"]).strip(),
                            str(body["wrapped_dek_passphrase_iv"]).strip(),
                            max(100_000, int(body.get("recovery_kdf_iterations", 310_000))),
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

                if path == "/sync/v1/admin/mobile-access":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    blocked = body.get("blocked") in (True, 1, "1", "true", "on")
                    store.set_mobile_blocked(blocked, conn=conn)
                    self._send_json({"ok": True, "mobile_blocked": blocked})
                    return

                m_perms = re.fullmatch(r"/sync/v1/admin/users/(\d+)/permissions", path)
                if m_perms:
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    target_uid = int(m_perms.group(1))
                    try:
                        updated = store.update_user_permissions(conn, target_uid, body, actor_id=adm["user_id"])
                    except ValueError as exc:
                        self._send_error(str(exc), 400)
                        return
                    self._send_json({"ok": True, "user": updated})
                    return

                m_quota = re.fullmatch(r"/sync/v1/admin/users/(\d+)/quota", path)
                if m_quota:
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    target_uid = int(m_quota.group(1))
                    trow = conn.execute("SELECT id, username FROM users WHERE id = ?", (target_uid,)).fetchone()
                    if not trow:
                        self._send_error("User not found.", 404)
                        return
                    try:
                        qbytes = store.set_user_quota_mb(conn, target_uid, int(body.get("quota_mb", 0)))
                    except (ValueError, TypeError) as exc:
                        self._send_error(str(exc), 400)
                        return
                    store.log_event(conn, "admin_user_quota", adm["user_id"], target_uid, f"{trow['username']}={qbytes // (1024 * 1024)}MB")
                    self._send_json({"ok": True, "user_id": target_uid, "quota_bytes": qbytes, "quota_mb": qbytes // (1024 * 1024)})
                    return

                if path == "/sync/v1/admin/backups/settings":
                    adm = self._require_admin(conn)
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

                if path == "/sync/v1/admin/notifications/settings":
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    cfg_n = store.update_notif_settings(conn, body)
                    store.log_event(conn, "admin_notif_cfg", adm["user_id"], None, json.dumps(cfg_n)[:80])
                    self._send_json({"ok": True, "settings": cfg_n})
                    return

                if path == "/sync/v1/admin/settings":
                    adm = self._require_admin(conn)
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
                if path.startswith("/api/teller-proxy/"):
                    self._handle_teller_proxy(conn, parsed, "DELETE")
                    return
                if path.startswith("/sync/v1/") and self._is_mobile_client() and store.is_mobile_blocked(conn):
                    self._send_mobile_blocked(as_html=False)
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
                m_ndel = re.fullmatch(r"/sync/v1/admin/notifications/(\d+)", path)
                if m_ndel:
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    ok = store.delete_notification(conn, int(m_ndel.group(1)))
                    if not ok:
                        self._send_error("Notification not found.", 404)
                        return
                    self._send_json({"ok": True, "notifications": store.list_all_notifications_admin(conn)})
                    return

                m_ipdel = re.fullmatch(r"/sync/v1/admin/ip-bans/(\d+)", path)
                if m_ipdel:
                    adm = self._require_admin(conn)
                    if not adm:
                        return
                    ok = store.unban_ip(conn, int(m_ipdel.group(1)))
                    if not ok:
                        self._send_error("IP ban not found.", 404)
                        return
                    store.log_event(conn, "admin_ip_unban", adm["user_id"], None, f"id={m_ipdel.group(1)}")
                    self._send_json({"ok": True, "ip_bans": store.list_ip_bans(conn)})
                    return

                m_bdel = re.fullmatch(r"/sync/v1/admin/backups/([A-Za-z0-9._-]+)", path)
                if m_bdel:
                    adm = self._require_admin(conn)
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


def main() -> None:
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
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping sync server...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
