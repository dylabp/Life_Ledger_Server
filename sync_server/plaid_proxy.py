"""Optional Stateless Proxy for Plaid Free-Tier Bank Sync (Zero-Storage / Zero-Log).

When the server host configures PLAID_CLIENT_ID and PLAID_SECRET (either in the
Admin Dashboard or in .env), approved friends can use Mode B ("Easy Proxy")
without creating their own Plaid developer account.

Guarantees:
- STRICT endpoint whitelist (no arbitrary URL forwarding / zero SSRF risk).
- Host's PLAID_SECRET stays strictly on the server (never returned to clients).
- Client passes its own Plaid access_token per request via X-Plaid-Access-Token header
  (or receives it once from /item/public_token/exchange with Cache-Control: no-store).
- Server NEVER logs, caches, persists, or inspects access tokens, bank credentials,
  or transaction JSON payloads.
- Pure Python stdlib (ssl + http.client). Zero external dependencies.
"""

from __future__ import annotations

import datetime as dt
import http.client
import json
import os
import re
import ssl
import threading
from typing import Any

PLAID_HOSTS: dict[str, str] = {
    "sandbox": "sandbox.plaid.com",
    "development": "development.plaid.com",
    "production": "production.plaid.com",
}
MAX_PROXY_RESPONSE_BYTES = 16 * 1024 * 1024  # 16 MB safety cap
_ALLOWED_PATHS = frozenset({
    "/link/token/create",
    "/item/public_token/exchange",
    "/accounts/get",
    "/accounts/balance/get",
    "/transactions/sync",
    "/investments/holdings/get",
    "/investments/transactions/get",
    "/item/remove",
})
_LINK_PRODUCTS = ("transactions", "auth", "investments", "liabilities")
_SAFE_TOKEN_RE = re.compile(r"^[a-zA-Z0-9._:-]{8,256}$")

_STATS_LOCK = threading.Lock()
_PROXY_STATS: dict[str, Any] = {
    "requests_total": 0,
    "requests_ok": 0,
    "requests_err": 0,
    "last_request_at": "",
}


def _record_stat(ok: bool) -> None:
    with _STATS_LOCK:
        _PROXY_STATS["requests_total"] += 1
        if ok:
            _PROXY_STATS["requests_ok"] += 1
        else:
            _PROXY_STATS["requests_err"] += 1
        _PROXY_STATS["last_request_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def get_plaid_env_config(db_override: dict[str, Any] | None = None) -> dict[str, Any]:
    """Read Plaid proxy config (live admin dashboard override takes precedence over .env)."""
    env_cid = os.environ.get("PLAID_CLIENT_ID", "").strip()
    env_sec = os.environ.get("PLAID_SECRET", "").strip()
    env_env = os.environ.get("PLAID_ENV", "production").strip().lower()
    req_raw = os.environ.get("PLAID_PROXY_REQUIRE_AUTH", "1").strip().lower()
    env_req_auth = req_raw not in ("0", "false", "no", "off")
    user_keys_raw = os.environ.get("PLAID_ALLOW_USER_KEYS", "1").strip().lower()
    env_allow_user_keys = user_keys_raw not in ("0", "false", "no", "off")
    share_raw = os.environ.get("PLAID_SHARE_HOST_GLOBALLY", "0").strip().lower()
    env_share_globally = share_raw in ("1", "true", "yes", "on")

    source = "env"
    if isinstance(db_override, dict):
        source = "dashboard"
        client_id = str(db_override.get("client_id") or env_cid).strip()
        secret = str(db_override.get("secret") or env_sec).strip()
        env = str(db_override.get("env") or env_env).strip().lower()
        require_auth = bool(db_override.get("require_auth", env_req_auth))
        allow_user_keys = bool(db_override.get("allow_user_keys", env_allow_user_keys))
        share_host_globally = bool(db_override.get("share_host_globally", env_share_globally))
        wanted_on = bool(db_override.get("enabled", False))
    else:
        client_id = env_cid
        secret = env_sec
        env = env_env
        require_auth = env_req_auth
        allow_user_keys = env_allow_user_keys
        share_host_globally = env_share_globally
        wanted_on = True

    if env not in PLAID_HOSTS:
        env = "production"
    configured = bool(client_id and secret)
    enabled = bool(wanted_on and configured)
    return {
        "enabled": enabled,
        "wanted_on": wanted_on,
        "configured": configured,
        "source": source,
        "client_id": client_id,
        "secret": secret,
        "env": env,
        "require_auth": require_auth,
        "allow_user_keys": allow_user_keys,
        "share_host_globally": share_host_globally,
    }


def get_public_plaid_info(db_override: dict[str, Any] | None = None, *, include_admin_fields: bool = False, can_use_shared: bool = False) -> dict[str, Any]:
    """Safe metadata exposed to clients (NEVER returns secret to anyone; client_id only to admin)."""
    cfg = get_plaid_env_config(db_override=db_override)
    reason = ""
    if not cfg["enabled"] and not cfg["allow_user_keys"]:
        reason = "Plaid Bank Sync relay is disabled on this server."
    elif not cfg["enabled"]:
        reason = "Use your own free Plaid keys (10 free banks per person at dashboard.plaid.com/signup) — stateless relay is ready!"
    elif not can_use_shared and not cfg["share_host_globally"]:
        reason = "Bring your own free Plaid keys (10 free banks/person at dashboard.plaid.com/signup), or ask the admin to grant Shared Host Key access."
    with _STATS_LOCK:
        stats_copy = dict(_PROXY_STATS)
    out: dict[str, Any] = {
        "enabled": cfg["enabled"],
        "shared_host_enabled": cfg["enabled"],
        "allow_user_keys": cfg["allow_user_keys"],
        "share_host_globally": cfg["share_host_globally"],
        "can_use_shared": bool(cfg["enabled"] and (can_use_shared or cfg["share_host_globally"])),
        "configured": cfg["configured"],
        "source": cfg["source"],
        "env": cfg["env"],
        "require_auth": cfg["require_auth"],
        "mode": "proxy",
        "provider": "plaid",
        "zero_storage": True,
        "has_client_id": bool(cfg["client_id"]),
        "has_secret": bool(cfg["secret"]),
        "reason": reason,
        "stats": stats_copy,
    }
    if include_admin_fields:
        out["wanted_on"] = cfg["wanted_on"]
        out["client_id"] = cfg["client_id"]
        out["secret_set"] = bool(cfg["secret"])
    return out


def forward_plaid_request(
    sub_path: str,
    body: dict[str, Any],
    access_token: str = "",
    *,
    user_id: int | str = "anon",
    timeout: int = 30,
    db_override: dict[str, Any] | None = None,
    override_client_id: str = "",
    override_secret: str = "",
    override_env: str = "",
    _override_host: str | None = None,
    _override_port: int | None = None,
    _use_http: bool = False,
) -> tuple[int, bytes, str]:
    """Forward a whitelisted Plaid API POST request without logging or storing data.

    When override_client_id and override_secret are provided (per-user keys sent per
    request over HTTPS), the server acts purely as a stateless CORS relay and never
    touches the host's shared 10-Item Plaid keys.
    """
    cfg = get_plaid_env_config(db_override=db_override)
    using_user_keys = bool(override_client_id and override_secret)
    if using_user_keys:
        if not cfg["allow_user_keys"]:
            return 403, json.dumps({"error": "Per-user Plaid key relay is disabled on this server."}).encode("utf-8"), "application/json"
        active_cid = override_client_id.strip()
        active_sec = override_secret.strip()
        active_env = (override_env or "production").strip().lower()
        if active_env not in PLAID_HOSTS:
            active_env = "production"
    else:
        if _override_host is None and not cfg["enabled"]:
            return 503, json.dumps({"error": "Host shared Plaid key is disabled. Paste your own free Plaid keys (10 free banks/person at dashboard.plaid.com/signup)."}).encode("utf-8"), "application/json"
        active_cid = cfg["client_id"]
        active_sec = cfg["secret"]
        active_env = cfg["env"]

    if sub_path not in _ALLOWED_PATHS:
        return 403, json.dumps({"error": "Plaid proxy endpoint not permitted."}).encode("utf-8"), "application/json"

    in_body = body if isinstance(body, dict) else {}
    out_body: dict[str, Any] = {
        "client_id": active_cid,
        "secret": active_sec,
    }

    if sub_path == "/link/token/create":
        cname = str(in_body.get("client_name") or "LifeLedger")[:30]
        products = in_body.get("products") if isinstance(in_body.get("products"), list) else ["transactions"]
        clean_prods = [str(p) for p in products if str(p) in ("transactions", "auth", "investments", "liabilities")][:4] or ["transactions"]
        countries = in_body.get("country_codes") if isinstance(in_body.get("country_codes"), list) else ["US"]
        clean_cc = [str(c).upper()[:2] for c in countries if len(str(c)) == 2][:5] or ["US"]
        out_body.update({
            "client_name": cname,
            "language": str(in_body.get("language") or "en")[:5],
            "country_codes": clean_cc,
            "user": {"client_user_id": f"ll_u_{re.sub(r'[^a-zA-Z0-9_-]', '', str(user_id))[:40] or 'local'}"},
            "products": clean_prods,
        })
        # Extra consent (e.g. bank transactions on an Item that was linked for investments only). Whitelisted,
        # never overlapping `products` (Plaid rejects overlap).
        extra_raw = in_body.get("additional_consented_products") if isinstance(in_body.get("additional_consented_products"), list) else []
        extra = [p for p in dict.fromkeys(str(x).strip().lower() for x in extra_raw) if p in _LINK_PRODUCTS][:4]
        if in_body.get("access_token") and _SAFE_TOKEN_RE.fullmatch(str(in_body["access_token"]).strip()):
            # Update/relink mode for an existing bank item: no `products`, consent goes in additional_consented_products
            out_body["access_token"] = str(in_body["access_token"]).strip()
            out_body.pop("products", None)
            if extra:
                out_body["additional_consented_products"] = extra
        else:
            extra = [p for p in extra if p not in clean_prods]
            if extra:
                out_body["additional_consented_products"] = extra
    elif sub_path == "/item/public_token/exchange":
        pt = str(in_body.get("public_token") or "").strip()
        if not pt or not _SAFE_TOKEN_RE.fullmatch(pt):
            return 400, json.dumps({"error": "Missing or invalid public_token."}).encode("utf-8"), "application/json"
        out_body["public_token"] = pt
    else:
        tok = (access_token or str(in_body.get("access_token") or "")).strip()
        if not tok or not _SAFE_TOKEN_RE.fullmatch(tok):
            return 400, json.dumps({"error": "Missing or invalid X-Plaid-Access-Token header."}).encode("utf-8"), "application/json"
        out_body["access_token"] = tok
        if sub_path == "/transactions/sync":
            if in_body.get("cursor"):
                out_body["cursor"] = str(in_body["cursor"])[:512]
            cnt = in_body.get("count")
            if isinstance(cnt, int) and 1 <= cnt <= 500:
                out_body["count"] = cnt
        elif sub_path == "/investments/transactions/get":
            sd = str(in_body.get("start_date") or "").strip()[:10]
            ed = str(in_body.get("end_date") or "").strip()[:10]
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", sd):
                out_body["start_date"] = sd
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", ed):
                out_body["end_date"] = ed
            opts_in = in_body.get("options")
            if isinstance(opts_in, dict):
                clean_opts: dict[str, Any] = {}
                if isinstance(opts_in.get("count"), int) and 1 <= opts_in["count"] <= 500:
                    clean_opts["count"] = opts_in["count"]
                if isinstance(opts_in.get("offset"), int) and 0 <= opts_in["offset"] <= 50000:
                    clean_opts["offset"] = opts_in["offset"]
                if clean_opts:
                    out_body["options"] = clean_opts

    raw_req = json.dumps(out_body).encode("utf-8")
    host = _override_host or PLAID_HOSTS[active_env]
    port = _override_port or (80 if _use_http else 443)
    conn: http.client.HTTPConnection
    if _use_http:
        conn = http.client.HTTPConnection(host, port, timeout=timeout)
    else:
        ctx = ssl.create_default_context(ssl.Purpose.SERVER_AUTH)
        ctx.minimum_version = ssl.TLSVersion.TLSv1_2
        conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ctx)
    try:
        conn.request(
            "POST",
            sub_path,
            body=raw_req,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "LifeLedger-Plaid-Proxy/6.0",
            },
        )
        resp = conn.getresponse()
        raw = resp.read(MAX_PROXY_RESPONSE_BYTES + 1)
        if len(raw) > MAX_PROXY_RESPONSE_BYTES:
            return 502, json.dumps({"error": "Upstream Plaid response exceeded size limit."}).encode("utf-8"), "application/json"
        ctype = resp.getheader("Content-Type") or "application/json"
        _record_stat(200 <= int(resp.status) < 400)
        return int(resp.status), raw, ctype
    except (TimeoutError, OSError):
        _record_stat(False)
        return 504, json.dumps({"error": "Could not reach Plaid upstream API."}).encode("utf-8"), "application/json"
    finally:
        try:
            conn.close()
        except Exception:
            pass
