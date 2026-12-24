"""Optional Stateless mTLS Proxy for Teller.io Bank Sync (Zero-Storage / Zero-Log).

When the server host configures TELLER_APP_ID, TELLER_CERT_PATH, and TELLER_KEY_PATH
in the server's .env, friends can use Mode B ("Easy Setup / Stateless Proxy") without
registering their own Teller developer account.

Guarantees:
- STRICT endpoint whitelist (no arbitrary URL forwarding / zero SSRF risk).
- Client passes its own Teller access_token per request via X-Teller-Access-Token header.
- Server NEVER logs, caches, persists, or inspects access tokens, bank credentials,
  or transaction JSON payloads. Responses are returned with Cache-Control: no-store.
- Pure Python stdlib (ssl + urllib.request / http.client). Zero external dependencies.
"""

from __future__ import annotations

import base64
import http.client
import json
import os
import re
import ssl
import threading
import datetime as dt
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

TELLER_API_HOST = "api.teller.io"
TELLER_API_PORT = 443
MAX_PROXY_RESPONSE_BYTES = 16 * 1024 * 1024  # 16 MB safety cap

# Strict read/disconnect whitelist for Teller API paths
_ALLOWED_GET_PATTERNS = (
    re.compile(r"^/accounts$"),
    re.compile(r"^/accounts/[a-zA-Z0-9_-]{3,80}$"),
    re.compile(r"^/accounts/[a-zA-Z0-9_-]{3,80}/balances$"),
    re.compile(r"^/accounts/[a-zA-Z0-9_-]{3,80}/transactions$"),
    re.compile(r"^/accounts/[a-zA-Z0-9_-]{3,80}/details$"),
)
_ALLOWED_DELETE_PATTERNS = (
    re.compile(r"^/accounts/[a-zA-Z0-9_-]{3,80}$"),
)
_ALLOWED_QUERY_KEYS = {"count", "from_id"}
_SAFE_TOKEN_RE = re.compile(r"^[a-zA-Z0-9._-]{8,256}$")


def get_proxy_env_config(db_override: dict[str, Any] | None = None) -> dict[str, Any]:
    """Read host Teller proxy configuration (live admin dashboard override takes precedence over .env)."""
    env_app_id = os.environ.get("TELLER_APP_ID", "").strip()
    env_env = os.environ.get("TELLER_ENV", "development").strip().lower()
    env_cert = os.environ.get("TELLER_CERT_PATH", "").strip().strip('"').strip("'")
    env_key = os.environ.get("TELLER_KEY_PATH", "").strip().strip('"').strip("'")
    req_auth_raw = os.environ.get("TELLER_PROXY_REQUIRE_AUTH", "1").strip().lower()
    env_req_auth = req_auth_raw not in ("0", "false", "no", "off")

    source = "env"
    if isinstance(db_override, dict):
        source = "dashboard"
        app_id = str(db_override.get("app_id") or env_app_id).strip()
        env = str(db_override.get("env") or env_env).strip().lower()
        cert_path = str(db_override.get("cert_path") or env_cert).strip().strip('"').strip("'")
        key_path = str(db_override.get("key_path") or env_key).strip().strip('"').strip("'")
        require_auth = bool(db_override.get("require_auth", env_req_auth))
        wanted_on = bool(db_override.get("enabled", False))
    else:
        app_id = env_app_id
        env = env_env
        cert_path = env_cert
        key_path = env_key
        require_auth = env_req_auth
        wanted_on = True

    if env not in ("sandbox", "development", "production"):
        env = "development"
    cert_ok = bool(cert_path and Path(cert_path).is_file())
    key_ok = bool(key_path and Path(key_path).is_file())
    configured = bool(app_id and cert_ok and key_ok)
    enabled = bool(wanted_on and configured)
    return {
        "enabled": enabled,
        "wanted_on": wanted_on,
        "configured": configured,
        "source": source,
        "app_id": app_id if enabled else "",
        "raw_app_id": app_id,
        "env": env,
        "cert_path": cert_path,
        "key_path": key_path,
        "cert_found": cert_ok,
        "key_found": key_ok,
        "require_auth": require_auth,
    }


_STATS_LOCK = threading.Lock()
_PROXY_STATS: dict[str, Any] = {
    "requests_total": 0,
    "requests_ok": 0,
    "requests_err": 0,
    "last_request_at": "",
}


def _record_proxy_stat(ok: bool) -> None:
    with _STATS_LOCK:
        _PROXY_STATS["requests_total"] += 1
        if ok:
            _PROXY_STATS["requests_ok"] += 1
        else:
            _PROXY_STATS["requests_err"] += 1
        _PROXY_STATS["last_request_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def get_public_proxy_info(db_override: dict[str, Any] | None = None, *, include_admin_fields: bool = False) -> dict[str, Any]:
    """Safe metadata exposed to clients (cert/key paths only returned when include_admin_fields=True)."""
    cfg = get_proxy_env_config(db_override=db_override)
    reason = ""
    if not cfg["enabled"]:
        if not cfg["wanted_on"] and cfg["source"] == "dashboard":
            reason = "Bank Sync (Teller.io proxy) is turned OFF in Admin Dashboard."
        else:
            missing = []
            if not cfg["raw_app_id"]:
                missing.append("TELLER_APP_ID")
            if not cfg["cert_path"]:
                missing.append("TELLER_CERT_PATH")
            elif not cfg["cert_found"]:
                missing.append("TELLER_CERT_PATH (file not found on server)")
            if not cfg["key_path"]:
                missing.append("TELLER_KEY_PATH")
            elif not cfg["key_found"]:
                missing.append("TELLER_KEY_PATH (file not found on server)")
            reason = "Teller proxy disabled on server — missing: " + ", ".join(missing) + ". Configure in Admin Dashboard or .env."
    with _STATS_LOCK:
        stats_copy = dict(_PROXY_STATS)
    out: dict[str, Any] = {
        "enabled": cfg["enabled"],
        "configured": cfg["configured"],
        "source": cfg["source"],
        "app_id": cfg["app_id"],
        "env": cfg["env"],
        "require_auth": cfg["require_auth"],
        "mode": "proxy",
        "zero_storage": True,
        "has_app_id": bool(cfg["raw_app_id"]),
        "cert_found": cfg["cert_found"],
        "key_found": cfg["key_found"],
        "reason": reason,
        "stats": stats_copy,
    }
    if include_admin_fields:
        out["wanted_on"] = cfg["wanted_on"]
        out["raw_app_id"] = cfg["raw_app_id"]
        out["cert_path"] = cfg["cert_path"]
        out["key_path"] = cfg["key_path"]
    return out


def _build_mtls_context(cert_path: str, key_path: str) -> ssl.SSLContext:
    ctx = ssl.create_default_context(ssl.Purpose.SERVER_AUTH)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(certfile=cert_path, keyfile=key_path)
    return ctx


def _is_path_allowed(method: str, sub_path: str) -> bool:
    m = method.upper()
    if m == "GET":
        return any(p.fullmatch(sub_path) for p in _ALLOWED_GET_PATTERNS)
    if m == "DELETE":
        return any(p.fullmatch(sub_path) for p in _ALLOWED_DELETE_PATTERNS)
    return False


def _sanitize_query(qs: dict[str, list[str]]) -> str:
    clean: dict[str, str] = {}
    for k in _ALLOWED_QUERY_KEYS:
        vals = qs.get(k)
        if not vals:
            continue
        v = str(vals[0]).strip()
        if k == "count":
            if v.isdigit():
                clean[k] = str(max(1, min(500, int(v))))
        elif k == "from_id":
            if re.fullmatch(r"[a-zA-Z0-9_-]{3,80}", v):
                clean[k] = v
    return urlencode(clean)


def forward_teller_request(
    method: str,
    sub_path: str,
    access_token: str,
    query_params: dict[str, list[str]] | None = None,
    *,
    timeout: int = 25,
    db_override: dict[str, Any] | None = None,
    _override_host: str | None = None,
    _override_port: int | None = None,
    _ssl_ctx: ssl.SSLContext | None = None,
) -> tuple[int, bytes, str]:
    """Forward a whitelisted Teller API request over mTLS without logging or storing data.

    Returns (http_status, raw_response_bytes, content_type).
    """
    cfg = get_proxy_env_config(db_override=db_override)
    if _override_host is None and not cfg["enabled"]:
        return 503, json.dumps({"error": "Teller proxy is not configured on this server."}).encode("utf-8"), "application/json"

    m = method.upper()
    if not _is_path_allowed(m, sub_path):
        return 403, json.dumps({"error": "Teller proxy endpoint not permitted."}).encode("utf-8"), "application/json"

    tok = (access_token or "").strip()
    if not tok or not _SAFE_TOKEN_RE.fullmatch(tok):
        return 400, json.dumps({"error": "Missing or invalid X-Teller-Access-Token header."}).encode("utf-8"), "application/json"

    qs = _sanitize_query(query_params or {})
    target_path = f"{sub_path}?{qs}" if qs else sub_path

    # HTTP Basic Auth: access_token as username, empty password
    auth_raw = f"{tok}:".encode("utf-8")
    auth_hdr = "Basic " + base64.b64encode(auth_raw).decode("ascii")

    ctx = _ssl_ctx if _ssl_ctx is not None else _build_mtls_context(cfg["cert_path"], cfg["key_path"])
    host = _override_host or TELLER_API_HOST
    port = _override_port or TELLER_API_PORT

    conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ctx)
    try:
        conn.request(
            m,
            target_path,
            headers={
                "Authorization": auth_hdr,
                "Accept": "application/json",
                "User-Agent": "LifeLedger-Teller-Proxy/3.0",
            },
        )
        resp = conn.getresponse()
        raw = resp.read(MAX_PROXY_RESPONSE_BYTES + 1)
        if len(raw) > MAX_PROXY_RESPONSE_BYTES:
            return 502, json.dumps({"error": "Upstream Teller response exceeded size limit."}).encode("utf-8"), "application/json"
        ctype = resp.getheader("Content-Type") or "application/json"
        _record_proxy_stat(200 <= int(resp.status) < 400)
        return int(resp.status), raw, ctype
    except ssl.SSLError:
        _record_proxy_stat(False)
        return 502, json.dumps({"error": "mTLS handshake failed with Teller.io. Verify server TELLER_CERT_PATH and TELLER_KEY_PATH."}).encode("utf-8"), "application/json"
    except (TimeoutError, OSError):
        _record_proxy_stat(False)
        return 504, json.dumps({"error": "Could not reach Teller.io upstream API."}).encode("utf-8"), "application/json"
    finally:
        # Help drop references immediately
        try:
            conn.close()
        except Exception:
            pass
