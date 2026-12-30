"""Optional stateless price-lookup relay for the Shopping List (Kroger + Open Prices). Zero-storage / zero-log.

Off by default. It only does something when the server host adds a free Kroger developer key (developer.kroger.com) and/or
turns on the keyless Open Prices lookups, via .env or the Admin Console.

Why these two and not Walmart: Walmart has no price API an individual self-hoster can get (its Affiliate API needs an approved
publisher account and signed requests, and walmart.com blocks scrapers), so it is intentionally not supported.

Guarantees (same model as plaid_proxy.py):
- STRICT whitelist: three fixed upstream hosts and fixed paths; clients can never choose a URL, host or header (zero SSRF).
- The host's Kroger secret never leaves this module (never returned, never logged). Admin views only get `secret_set`.
- Nothing is stored: no cache of results, no request logs. Only the short-lived Kroger OAuth token is kept in RAM.
- What leaves the server: the search words, a barcode, a store id or a ZIP code, to the provider the user asked about.
  No account, device or personal data is added. Upstream responses are trimmed to the few fields the app needs.
- Pure Python stdlib (ssl + http.client). Zero external dependencies.
"""

from __future__ import annotations

import base64
import datetime as dt
import http.client
import json
import os
import re
import ssl
import threading
import time
from typing import Any
from urllib.parse import urlencode

KROGER_HOST = "api.kroger.com"
OPEN_PRICES_HOST = "prices.openfoodfacts.org"
MAX_RESPONSE_BYTES = 1 * 1024 * 1024
USER_AGENT = "LifeLedger-PriceRelay/1.0 (self-hosted)"  # generic on purpose: no names, emails or server URLs

_ZIP_RE = re.compile(r"^\d{5}$")
_LOCATION_RE = re.compile(r"^[A-Za-z0-9]{3,16}$")
_CODE_RE = re.compile(r"^\d{8,14}$")
_PRODUCT_RE = re.compile(r"^\d{8,14}$")
_TERM_CLEAN_RE = re.compile(r"[^\w\s&'.,%/+-]", re.UNICODE)

# Tests only: map an upstream host to a local fake, e.g. {KROGER_HOST: ("127.0.0.1", 9999, True)}. Empty in production, and
# nothing a client sends can reach it (it is a plain module variable, not read from any request or setting).
_BASE_OVERRIDE: dict[str, tuple[str, int, bool]] = {}

_STATS_LOCK = threading.Lock()
_STATS: dict[str, Any] = {"requests_total": 0, "requests_ok": 0, "requests_err": 0, "last_request_at": ""}
_TOKEN_LOCK = threading.Lock()
_TOKEN: dict[str, Any] = {"value": "", "exp": 0.0, "cid": ""}


def _record_stat(ok: bool) -> None:
    with _STATS_LOCK:
        _STATS["requests_total"] += 1
        _STATS["requests_ok" if ok else "requests_err"] += 1
        _STATS["last_request_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


# ---------------------------------------------------------------------------------------------------------------- config

def _truthy(v: Any, default: bool = False) -> bool:
    if v is None:
        return default
    return str(v).strip().lower() in ("1", "true", "yes", "on")


def get_price_config(db_override: dict[str, Any] | None = None) -> dict[str, Any]:
    """Live Admin Console override wins over .env. Nothing is enabled unless the host configured it."""
    env_cid = os.environ.get("KROGER_CLIENT_ID", "").strip()
    env_sec = os.environ.get("KROGER_CLIENT_SECRET", "").strip()
    env_op = _truthy(os.environ.get("PRICE_PROXY_OPENPRICES", "0"))
    source = "env"
    if isinstance(db_override, dict):
        source = "dashboard"
        cid = str(db_override.get("kroger_client_id") or env_cid).strip()
        sec = str(db_override.get("kroger_client_secret") or env_sec).strip()
        kroger_wanted = bool(db_override.get("kroger_enabled", True))
        op_on = bool(db_override.get("openprices_enabled", env_op))
    else:
        cid, sec, kroger_wanted, op_on = env_cid, env_sec, True, env_op
    configured = bool(cid and sec)
    return {
        "source": source,
        "kroger_client_id": cid,
        "kroger_client_secret": sec,
        "kroger_configured": configured,
        "kroger_wanted": kroger_wanted,
        "kroger_enabled": bool(configured and kroger_wanted),
        "openprices_enabled": op_on,
    }


def get_public_price_info(db_override: dict[str, Any] | None = None, *, include_admin_fields: bool = False) -> dict[str, Any]:
    """Safe metadata for clients. NEVER returns the secret; the client id only to admins."""
    cfg = get_price_config(db_override)
    with _STATS_LOCK:
        stats = dict(_STATS)
    out: dict[str, Any] = {
        "provider": "price-lookup",
        "zero_storage": True,
        "kroger": {"enabled": cfg["kroger_enabled"], "configured": cfg["kroger_configured"]},
        "openprices": {"enabled": cfg["openprices_enabled"]},
        "any_enabled": bool(cfg["kroger_enabled"] or cfg["openprices_enabled"]),
        "source": cfg["source"],
        "stats": stats,
    }
    if include_admin_fields:
        out["kroger"]["wanted_on"] = cfg["kroger_wanted"]
        out["kroger"]["client_id"] = cfg["kroger_client_id"]
        out["kroger"]["secret_set"] = bool(cfg["kroger_client_secret"])
    return out


# ------------------------------------------------------------------------------------------------------------ validation

def clean_zip(v: Any) -> str:
    s = str(v or "").strip()[:10]
    return s[:5] if _ZIP_RE.fullmatch(s[:5]) and (len(s) == 5 or s[5:6] == "-") else ""


def clean_term(v: Any) -> str:
    s = _TERM_CLEAN_RE.sub(" ", str(v or ""))
    s = " ".join(s.split())[:80]
    return s if len(s) >= 2 else ""


def clean_location_id(v: Any) -> str:
    s = str(v or "").strip()
    return s if _LOCATION_RE.fullmatch(s) else ""


def clean_code(v: Any) -> str:
    s = str(v or "").strip()
    return s if _CODE_RE.fullmatch(s) else ""


def clean_limit(v: Any, default: int = 6, hi: int = 12) -> int:
    try:
        n = int(v)
    except (TypeError, ValueError):
        return default
    return max(1, min(hi, n))


# ----------------------------------------------------------------------------------------------------------------- HTTP

def _http(
    method: str, host: str, path: str, headers: dict[str, str], body: bytes | None = None, *,
    timeout: int = 15, base: tuple[str, int, bool] | None = None,
) -> tuple[int, bytes]:
    """One HTTPS request to a fixed host. `base` = (host, port, use_http) exists only so tests can point at a local fake."""
    h, port, use_http = base or _BASE_OVERRIDE.get(host) or (host, 443, False)
    if use_http:
        conn: http.client.HTTPConnection = http.client.HTTPConnection(h, port, timeout=timeout)
    else:
        ctx = ssl.create_default_context(ssl.Purpose.SERVER_AUTH)
        ctx.minimum_version = ssl.TLSVersion.TLSv1_3  # both fixed upstream hosts support 1.3, so there is no reason to allow older
        conn = http.client.HTTPSConnection(h, port, timeout=timeout, context=ctx)
    try:
        conn.request(method, path, body=body, headers={"User-Agent": USER_AGENT, "Accept": "application/json", **headers})
        resp = conn.getresponse()
        raw = resp.read(MAX_RESPONSE_BYTES + 1)
        if len(raw) > MAX_RESPONSE_BYTES:
            raise ValueError("upstream response too large")
        return resp.status, raw
    finally:
        conn.close()


def _json(raw: bytes) -> Any:
    try:
        return json.loads(raw.decode("utf-8", "replace") or "null")
    except ValueError:
        return None


def _fail(status: int, msg: str) -> tuple[int, dict[str, Any]]:
    _record_stat(False)
    return status, {"error": msg}


def _num(v: Any) -> float:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return 0.0
    return x if x == x and x not in (float("inf"), float("-inf")) else 0.0


# ---------------------------------------------------------------------------------------------------------------- Kroger

def _kroger_token(cfg: dict[str, Any], base: tuple[str, int, bool] | None, force: bool = False) -> str:
    cid, sec = cfg["kroger_client_id"], cfg["kroger_client_secret"]
    with _TOKEN_LOCK:
        if not force and _TOKEN["value"] and _TOKEN["cid"] == cid and _TOKEN["exp"] > time.monotonic() + 60:
            return str(_TOKEN["value"])
    basic = base64.b64encode(f"{cid}:{sec}".encode("utf-8")).decode("ascii")
    status, raw = _http(
        "POST", KROGER_HOST, "/v1/connect/oauth2/token",
        {"Authorization": f"Basic {basic}", "Content-Type": "application/x-www-form-urlencoded"},
        urlencode({"grant_type": "client_credentials", "scope": "product.compact"}).encode("ascii"), base=base,
    )
    data = _json(raw) if status == 200 else None
    tok = str((data or {}).get("access_token") or "") if isinstance(data, dict) else ""
    if not tok:
        raise PermissionError("Kroger rejected the server's developer keys.")
    ttl = max(60.0, _num((data or {}).get("expires_in")) or 1500.0)
    with _TOKEN_LOCK:
        _TOKEN.update({"value": tok, "exp": time.monotonic() + ttl, "cid": cid})
    return tok


def clear_token_cache() -> None:
    with _TOKEN_LOCK:
        _TOKEN.update({"value": "", "exp": 0.0, "cid": ""})


def _kroger_get(cfg: dict[str, Any], path: str, params: dict[str, str], base: tuple[str, int, bool] | None) -> tuple[int, Any]:
    qs = urlencode(params)
    for attempt in (0, 1):
        tok = _kroger_token(cfg, base, force=bool(attempt))
        status, raw = _http("GET", KROGER_HOST, f"{path}?{qs}", {"Authorization": f"Bearer {tok}"}, base=base)
        if status == 401 and attempt == 0:
            continue  # token expired early: fetch a new one once
        return status, _json(raw)
    return 502, None


def normalize_kroger_locations(raw: Any) -> list[dict[str, Any]]:
    rows = raw.get("data") if isinstance(raw, dict) else None
    out = []
    for r in rows if isinstance(rows, list) else []:
        if not isinstance(r, dict) or not r.get("locationId"):
            continue
        a = r.get("address") if isinstance(r.get("address"), dict) else {}
        out.append({
            "id": str(r["locationId"])[:16],
            "name": str(r.get("name") or "")[:80],
            "chain": str(r.get("chain") or "")[:40],
            "address": str(a.get("addressLine1") or "")[:80],
            "city": str(a.get("city") or "")[:40],
            "state": str(a.get("state") or "")[:4],
            "zip": str(a.get("zipCode") or "")[:10],
        })
    return out


def normalize_kroger_products(raw: Any) -> dict[str, Any]:
    """Keep only what the app needs. Items without a usable price are counted, not returned."""
    rows = raw.get("data") if isinstance(raw, dict) else None
    out: list[dict[str, Any]] = []
    no_price = 0
    for r in rows if isinstance(rows, list) else []:
        if not isinstance(r, dict):
            continue
        best = None
        for it in r.get("items") if isinstance(r.get("items"), list) else []:
            pr = it.get("price") if isinstance(it, dict) and isinstance(it.get("price"), dict) else None
            if pr and (_num(pr.get("regular")) > 0 or _num(pr.get("promo")) > 0):
                best = (it, pr)
                break
        if not best:
            no_price += 1
            continue
        it, pr = best
        regular, promo = _num(pr.get("regular")), _num(pr.get("promo"))
        price = promo if 0 < promo < regular or (promo > 0 and regular <= 0) else regular
        out.append({
            "upc": str(r.get("upc") or r.get("productId") or "")[:16],
            "name": str(r.get("description") or "")[:120],
            "brand": str(r.get("brand") or "")[:60],
            "size": str(it.get("size") or "")[:40],
            "regular": round(regular, 2),
            "promo": round(promo, 2),
            "price": round(price, 2),
        })
    return {"results": out, "no_price": no_price}


def kroger_locations(cfg: dict[str, Any], zip_code: str, limit: int = 6, *, base: tuple[str, int, bool] | None = None) -> tuple[int, dict[str, Any]]:
    if not cfg["kroger_enabled"]:
        return _fail(503, "Kroger lookups are not enabled on this server.")
    z = clean_zip(zip_code)
    if not z:
        return _fail(400, "Enter a 5-digit ZIP code.")
    try:
        status, data = _kroger_get(cfg, "/v1/locations", {"filter.zipCode.near": z, "filter.limit": str(clean_limit(limit))}, base)
    except PermissionError as e:
        return _fail(502, str(e))
    except (OSError, ValueError, http.client.HTTPException):
        return _fail(502, "Could not reach Kroger. Try again later.")
    if status != 200:
        return _fail(502 if status >= 500 else status if status in (400, 429) else 502, f"Kroger returned an error ({status}).")
    _record_stat(True)
    return 200, {"ok": True, "stores": normalize_kroger_locations(data)}


def kroger_products(
    cfg: dict[str, Any], term: str = "", location_id: str = "", product_id: str = "", limit: int = 6, *,
    base: tuple[str, int, bool] | None = None,
) -> tuple[int, dict[str, Any]]:
    if not cfg["kroger_enabled"]:
        return _fail(503, "Kroger lookups are not enabled on this server.")
    loc = clean_location_id(location_id)
    if not loc:
        return _fail(400, "Pick a Kroger-family store first (Smart pricing settings).")
    params = {"filter.locationId": loc, "filter.limit": str(clean_limit(limit))}
    pid = str(product_id or "").strip()
    if pid:
        if not _PRODUCT_RE.fullmatch(pid):
            return _fail(400, "Invalid product code.")
        params["filter.productId"] = pid.zfill(13)
    else:
        t = clean_term(term)
        if not t:
            return _fail(400, "Type at least 2 letters to search.")
        params["filter.term"] = t
    try:
        status, data = _kroger_get(cfg, "/v1/products", params, base)
    except PermissionError as e:
        return _fail(502, str(e))
    except (OSError, ValueError, http.client.HTTPException):
        return _fail(502, "Could not reach Kroger. Try again later.")
    if status != 200:
        return _fail(502 if status >= 500 else status if status in (400, 429) else 502, f"Kroger returned an error ({status}).")
    _record_stat(True)
    return 200, {"ok": True, **normalize_kroger_products(data)}


# ----------------------------------------------------------------------------------------------------------- Open Prices

def normalize_open_prices(raw: Any) -> list[dict[str, Any]]:
    """US dollars only. The contributor's username and receipt images are never passed on."""
    rows = raw.get("items") if isinstance(raw, dict) else None
    out = []
    for r in rows if isinstance(rows, list) else []:
        if not isinstance(r, dict) or str(r.get("currency") or "").upper() != "USD" or _num(r.get("price")) <= 0:
            continue
        loc = r.get("location") if isinstance(r.get("location"), dict) else {}
        out.append({
            "price": round(_num(r.get("price")), 2),
            "currency": "USD",
            "date": str(r.get("date") or "")[:10],
            "store": str(loc.get("osm_name") or loc.get("osm_brand") or "")[:80],
            "city": str(loc.get("osm_address_city") or "")[:60],
            "discounted": bool(r.get("price_is_discounted")),
        })
    return out


def open_prices(cfg: dict[str, Any], code: str, limit: int = 5, *, base: tuple[str, int, bool] | None = None) -> tuple[int, dict[str, Any]]:
    if not cfg["openprices_enabled"]:
        return _fail(503, "Open Prices hints are not enabled on this server.")
    c = clean_code(code)
    if not c:
        return _fail(400, "Open Prices needs the product's barcode (8-14 digits).")
    qs = urlencode({"product_code": c, "currency": "USD", "order_by": "-date", "size": str(clean_limit(limit, 5, 10))})
    try:
        status, raw = _http("GET", OPEN_PRICES_HOST, f"/api/v1/prices?{qs}", {}, base=base)
    except (OSError, ValueError, http.client.HTTPException):
        return _fail(502, "Could not reach Open Prices. Try again later.")
    if status != 200:
        return _fail(502, f"Open Prices returned an error ({status}).")
    _record_stat(True)
    return 200, {"ok": True, "prices": normalize_open_prices(_json(raw))}
