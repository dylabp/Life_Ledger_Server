"""Optional W3C Web Push (VAPID) support for LifeLedger Sync Server.

Uses `pywebpush` when installed so iOS 16.4+ Home Screen PWAs (and Android /
desktop browsers) receive real notifications even when completely closed.

Zero-Knowledge Design:
  - Only sends generic wake-up payloads or server/admin alerts.
  - NEVER sees or transmits vault data, balances, notes, or decryption keys.
  - Stores EC P-256 VAPID keys locally at `<DATA_DIR>/vapid_keys.json` (0600).
  - Gracefully degrades when `pywebpush` is not installed (server never crashes).
"""

from __future__ import annotations

import base64
import datetime as dt
import ipaddress
import json
import os
import socket
import threading
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

try:
    from py_vapid import Vapid  # type: ignore
    from pywebpush import WebPushException, webpush  # type: ignore
    from cryptography.hazmat.primitives import serialization  # type: ignore

    _WEBPUSH_AVAILABLE = True
    _IMPORT_ERROR = ""
except Exception as _exc:
    Vapid = None  # type: ignore
    WebPushException = Exception  # type: ignore
    webpush = None  # type: ignore
    serialization = None  # type: ignore
    _WEBPUSH_AVAILABLE = False
    _IMPORT_ERROR = str(_exc)

_KEY_LOCK = threading.Lock()
# py_vapid strictly validates `sub` as a `mailto:user@domain.tld` email address,
# and Apple APNs (web.push.apple.com) rejects `.local` domains (HTTP 400 BadJwtToken).
_DEFAULT_SUBJECT = "mailto:admin@example.com"


def _now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def is_installed() -> bool:
    return bool(_WEBPUSH_AVAILABLE)


def _is_valid_mailto(addr: str) -> bool:
    import re as _re
    s = str(addr or "").strip()
    if s.lower().startswith("mailto:"):
        s = s[7:].strip()
    if not s or s.lower().endswith(".local") or "localhost" in s.lower():
        return False
    return bool(_re.fullmatch(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}", s))


def get_vapid_subject() -> str:
    subj = (os.environ.get("VAPID_SUBJECT") or "").strip()
    if subj:
        if subj.lower().startswith("mailto:") and _is_valid_mailto(subj):
            return "mailto:" + subj[7:].strip()
        if _is_valid_mailto(subj):
            return "mailto:" + subj
        if subj.lower().startswith("https://") and not subj.lower().endswith(".local") and "localhost" not in subj.lower():
            return subj
    # Reuse a valid SMTP contact email if the server operator configured SMTP
    for env_k in ("SMTP_FROM", "SMTP_USER"):
        cand = (os.environ.get(env_k) or "").strip()
        if "<" in cand and ">" in cand:
            cand = cand.split("<", 1)[1].split(">", 1)[0].strip()
        if _is_valid_mailto(cand):
            return "mailto:" + cand
    return _DEFAULT_SUBJECT


def _vapid_path(data_dir: Path | str) -> Path:
    return Path(data_dir) / "vapid_keys.json"


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _extract_public_key_b64url(vapid_obj: Any) -> str:
    pub_raw = vapid_obj.public_key.public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    return _b64url(pub_raw)


def ensure_vapid_keys(data_dir: Path | str) -> dict[str, str]:
    """Load or generate EC P-256 VAPID keys in `<data_dir>/vapid_keys.json` (0600)."""
    if not _WEBPUSH_AVAILABLE:
        return {}
    path = _vapid_path(data_dir)
    with _KEY_LOCK:
        if path.is_file():
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
                priv_pem = str(raw.get("private_pem") or "")
                pub_b64 = str(raw.get("public_key") or "")
                if priv_pem and pub_b64:
                    return {"private_pem": priv_pem, "public_key": pub_b64}
            except Exception:
                pass
        v = Vapid()
        v.generate_keys()
        priv_pem = v.private_key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        ).decode("ascii")
        pub_b64 = _extract_public_key_b64url(v)
        path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "public_key": pub_b64,
            "private_pem": priv_pem,
            "created_at": _now_iso(),
        }
        tmp = path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        try:
            os.chmod(tmp, 0o600)
        except Exception:
            pass
        tmp.replace(path)
        try:
            os.chmod(path, 0o600)
        except Exception:
            pass
        return {"private_pem": priv_pem, "public_key": pub_b64}


def get_public_vapid_key(data_dir: Path | str) -> str:
    keys = ensure_vapid_keys(data_dir)
    return keys.get("public_key", "")


def _is_safe_push_endpoint(url: str) -> tuple[bool, str]:
    """Validate push endpoint URL (HTTPS only, blocks loopback/private/link-local IPs)."""
    s = str(url or "").strip()
    if len(s) < 12 or len(s) > 1024:
        return False, "Invalid push endpoint length."
    try:
        parsed = urlparse(s)
    except Exception:
        return False, "Invalid push endpoint URL."
    if parsed.scheme != "https":
        return False, "Push endpoint must use HTTPS."
    host = (parsed.hostname or "").strip().lower()
    if not host or host in ("localhost", "127.0.0.1", "::1"):
        return False, "Push endpoint cannot point to localhost."
    try:
        ip_obj = ipaddress.ip_address(host)
        if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_reserved or ip_obj.is_unspecified:
            return False, "Push endpoint cannot use a private or unspecified IP address."
        if getattr(ip_obj, "ipv4_mapped", None) is not None:
            mapped = ip_obj.ipv4_mapped
            if mapped.is_private or mapped.is_loopback or mapped.is_link_local or mapped.is_multicast or mapped.is_reserved or mapped.is_unspecified:
                return False, "Push endpoint cannot use a mapped private IP address."
        return True, ""
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
        if not infos:
            return False, "Push endpoint DNS lookup returned no addresses."
        for info in infos:
            addr = info[4][0]
            ip_obj = ipaddress.ip_address(addr)
            if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_reserved or ip_obj.is_unspecified:
                return False, "Push endpoint resolved to a restricted IP address."
            if getattr(ip_obj, "ipv4_mapped", None) is not None:
                mapped = ip_obj.ipv4_mapped
                if mapped.is_private or mapped.is_loopback or mapped.is_link_local or mapped.is_multicast or mapped.is_reserved or mapped.is_unspecified:
                    return False, "Push endpoint resolved to a restricted IPv4-mapped address."
    except Exception:
        return False, "Could not resolve push endpoint hostname."
    return True, ""


def save_subscription(conn, user_id: int, sub: dict[str, Any], user_agent: str = "", session_id: int | None = None) -> dict[str, Any]:
    """Upsert a browser PushSubscription JSON object for a user, bound to the session that registered it."""
    if not isinstance(sub, dict):
        raise ValueError("Subscription payload must be a JSON object.")
    endpoint = str(sub.get("endpoint") or "").strip()
    ok, reason = _is_safe_push_endpoint(endpoint)
    if not ok:
        raise ValueError(reason)
    keys = sub.get("keys") if isinstance(sub.get("keys"), dict) else {}
    p256dh = str(keys.get("p256dh") or "").strip()
    auth = str(keys.get("auth") or "").strip()
    if len(p256dh) < 16 or len(p256dh) > 256 or len(auth) < 8 or len(auth) > 128:
        raise ValueError("Invalid push subscription keys (p256dh/auth required).")
    ua = str(user_agent or "").strip()[:240]
    ts = _now_iso()
    existing = conn.execute("SELECT user_id, p256dh, auth FROM push_subscriptions WHERE endpoint = ?", (endpoint,)).fetchone()
    if existing and int(existing["user_id"]) != int(user_id):
        # Same phone, different account (sign out / sign in as someone else): only the device that holds this
        # subscription's private keys can present the same p256dh + auth, so that proves it is the same device and
        # the subscription moves to the new account. A different key pair on a known endpoint is refused.
        if str(existing["p256dh"]) != p256dh or str(existing["auth"]) != auth:
            raise ValueError("This push subscription endpoint is already registered to another account.")
        conn.execute("DELETE FROM push_subscriptions WHERE endpoint = ?", (endpoint,))
        existing = None
    sid = int(session_id) if session_id is not None else None
    conn.execute(
        """INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, created_at, last_ok_at, last_error, session_id)
           VALUES (?, ?, ?, ?, ?, ?, '', '', ?)
           ON CONFLICT(endpoint) DO UPDATE SET
               p256dh = excluded.p256dh,
               auth = excluded.auth,
               user_agent = excluded.user_agent,
               last_error = '',
               session_id = excluded.session_id
           WHERE push_subscriptions.user_id = excluded.user_id""",
        (int(user_id), endpoint, p256dh, auth, ua, ts, sid),
    )
    row = conn.execute(
        "SELECT id, user_id, endpoint, user_agent, created_at, last_ok_at, last_error, session_id FROM push_subscriptions WHERE endpoint = ?",
        (endpoint,),
    ).fetchone()
    return dict(row) if row else {}


# A subscription is deliverable when it predates session binding (NULL) or its session is still signed in.
_LIVE_SUB_SQL = (
    "(ps.session_id IS NULL OR EXISTS (SELECT 1 FROM sessions s WHERE s.id = ps.session_id "
    "AND COALESCE(s.revoked_at, '') = '' AND (s.expires_at = '' OR s.expires_at >= ?)))"
)


def delete_subscriptions_for_session(conn, session_id: int) -> int:
    """Sign-out: stop pushing to the device that session belonged to."""
    rc = conn.execute("DELETE FROM push_subscriptions WHERE session_id = ?", (int(session_id),))
    return int(rc.rowcount or 0)


def is_endpoint_bound_to_session(conn, user_id: int, endpoint: str, session_id: int | None) -> bool:
    """True when this exact device (endpoint) is registered for this user AND bound to the live session asking."""
    ep = str(endpoint or "").strip()
    if not ep or session_id is None:
        return False
    row = conn.execute(
        "SELECT 1 FROM push_subscriptions WHERE user_id = ? AND endpoint = ? AND session_id = ?",
        (int(user_id), ep, int(session_id)),
    ).fetchone()
    return bool(row)


def delete_subscription(conn, user_id: int, endpoint: str = "") -> int:
    ep = str(endpoint or "").strip()
    if ep:
        rc = conn.execute(
            "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
            (int(user_id), ep),
        )
    else:
        rc = conn.execute("DELETE FROM push_subscriptions WHERE user_id = ?", (int(user_id),))
    return int(rc.rowcount or 0)


def list_subscriptions_for_user(conn, user_id: int) -> list[dict[str, Any]]:
    rows = conn.execute(
        f"""SELECT ps.id, ps.user_id, ps.endpoint, ps.p256dh, ps.auth, ps.user_agent, ps.created_at, ps.last_ok_at, ps.last_error
            FROM push_subscriptions ps WHERE ps.user_id = ? AND {_LIVE_SUB_SQL} ORDER BY ps.id DESC""",
        (int(user_id), _now_iso()),
    ).fetchall()
    return [dict(r) for r in rows]


def count_subscriptions(conn, user_id: int | None = None) -> int:
    if user_id is None:
        row = conn.execute(f"SELECT COUNT(*) FROM push_subscriptions ps WHERE {_LIVE_SUB_SQL}", (_now_iso(),)).fetchone()
    else:
        row = conn.execute(
            f"SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = ? AND {_LIVE_SUB_SQL}",
            (int(user_id), _now_iso()),
        ).fetchone()
    return int(row[0] or 0) if row else 0


def get_status(conn, data_dir: Path | str, user_id: int | None = None) -> dict[str, Any]:
    total_subs = count_subscriptions(conn)
    user_subs = count_subscriptions(conn, user_id) if user_id is not None else 0
    if not _WEBPUSH_AVAILABLE:
        return {
            "installed": False,
            "ready": False,
            "public_key": "",
            "subject": get_vapid_subject(),
            "subscription_count": total_subs,
            "user_subscription_count": user_subs,
            "reason": "Optional package 'pywebpush' is not installed on this server yet.",
            "install_hint": "Run scripts/install-server.sh (or scripts\\install-server.bat / pip install -r requirements.txt) and restart.",
            "import_error": _IMPORT_ERROR[:180],
        }
    pub = get_public_vapid_key(data_dir)
    return {
        "installed": True,
        "ready": bool(pub),
        "public_key": pub,
        "subject": get_vapid_subject(),
        "subscription_count": total_subs,
        "user_subscription_count": user_subs,
        "reason": "" if pub else "Failed to initialize VAPID keys.",
        "install_hint": "",
    }


def _send_to_rows(conn, data_dir: Path | str, rows: list[dict[str, Any]], payload: dict[str, Any], max_payload_bytes: int = 512) -> dict[str, Any]:
    if not _WEBPUSH_AVAILABLE:
        return {"ok": False, "sent": 0, "failed": 0, "pruned": 0, "payload_bytes": 0, "wire_bytes": 0, "reason": "pywebpush not installed"}
    if not rows:
        return {"ok": True, "sent": 0, "failed": 0, "pruned": 0, "payload_bytes": 0, "wire_bytes": 0}
    keys = ensure_vapid_keys(data_dir)
    priv_pem = keys.get("private_pem") or ""
    if not priv_pem:
        return {"ok": False, "sent": 0, "failed": len(rows), "pruned": 0, "payload_bytes": 0, "wire_bytes": 0, "reason": "Missing VAPID private key"}
    safe_payload = {
        "title": str(payload.get("title") or "LifeLedger")[:80],
        "body": str(payload.get("body") or "You have a new alert — open LifeLedger to view.")[:200],
        "tab": str(payload.get("tab") or "")[:32],
        "url": str(payload.get("url") or "/m/")[:200],
        "tag": str(payload.get("tag") or "ll-push")[:48],
        "renotify": bool(payload.get("renotify", True)),
    }
    try:
        nid = int(payload.get("nid") or 0)
    except (TypeError, ValueError):
        nid = 0
    if nid > 0:
        safe_payload["nid"] = nid  # lets the app mark exactly this server alert read when the notification is tapped
    encoded = json.dumps(safe_payload)
    if len(encoded.encode("utf-8")) > max(128, int(max_payload_bytes or 512)):
        safe_payload["body"] = safe_payload["body"][:80]
        encoded = json.dumps(safe_payload)
    payload_len = len(encoded.encode("utf-8"))
    vapid_obj = None
    if Vapid is not None:
        try:
            vapid_obj = Vapid.from_pem(priv_pem.encode("ascii"))
        except Exception:
            vapid_obj = None
    sent = 0
    failed = 0
    pruned = 0
    last_err = ""
    per_user_sent: dict[int, int] = {}
    per_user_failed: dict[int, int] = {}
    ts = _now_iso()
    for row in rows:
        try:
            row_uid = int(row.get("user_id") or 0)
        except (TypeError, ValueError):
            row_uid = 0
        sub_info = {
            "endpoint": row["endpoint"],
            "keys": {"p256dh": row["p256dh"], "auth": row["auth"]},
        }
        # Fresh claims dict per subscription: pywebpush mutates `vapid_claims` in place (aud/exp).
        # Explicitly include `sub` (mailto:), `aud` (push origin), and `exp` (<24h per Apple APNs spec).
        import time as _time
        ep_parsed = urlparse(str(row["endpoint"] or ""))
        per_claims: dict[str, Any] = {
            "sub": get_vapid_subject(),
            "exp": int(_time.time()) + 12 * 3600,
        }
        if ep_parsed.scheme and ep_parsed.netloc:
            per_claims["aud"] = f"{ep_parsed.scheme}://{ep_parsed.netloc}"
        try:
            webpush(
                subscription_info=sub_info,
                data=encoded,
                vapid_private_key=vapid_obj if vapid_obj is not None else priv_pem,
                vapid_claims=per_claims,
                ttl=3600,
                timeout=8,
            )
            sent += 1
            per_user_sent[row_uid] = per_user_sent.get(row_uid, 0) + 1
            conn.execute(
                "UPDATE push_subscriptions SET last_ok_at = ?, last_error = '' WHERE id = ?",
                (ts, int(row["id"])),
            )
        except WebPushException as exc:
            resp = getattr(exc, "response", None)
            status = getattr(resp, "status_code", None)
            body_txt = ""
            try:
                if resp is not None and getattr(resp, "text", None):
                    body_txt = str(resp.text).strip().replace("\n", " ")[:140]
            except Exception:
                body_txt = ""
            if status in (404, 410):
                conn.execute("DELETE FROM push_subscriptions WHERE id = ?", (int(row["id"]),))
                pruned += 1
                last_err = f"Push subscription expired (HTTP {status}) — please re-enable Closed-App Push."
            else:
                failed += 1
                per_user_failed[row_uid] = per_user_failed.get(row_uid, 0) + 1
                msg = f"Push rejected (HTTP {status or '?'})" + (f": {body_txt}" if body_txt else f": {str(exc)[:140]}")
                last_err = msg[:220]
                conn.execute("UPDATE push_subscriptions SET last_error = ? WHERE id = ?", (last_err, int(row["id"])))
        except Exception as exc:
            failed += 1
            per_user_failed[row_uid] = per_user_failed.get(row_uid, 0) + 1
            msg = str(exc)[:220]
            last_err = msg
            conn.execute("UPDATE push_subscriptions SET last_error = ? WHERE id = ?", (msg, int(row["id"])))
    # Estimate real network wire bytes (encrypted body + HTTP/2 + VAPID JWT headers ~1.2 KB per push)
    wire_bytes = sent * (payload_len + 1200)
    ok = sent > 0 or (failed == 0 and pruned == 0)
    out: dict[str, Any] = {
        "ok": ok,
        "sent": sent,
        "failed": failed,
        "pruned": pruned,
        "payload_bytes": sent * payload_len,
        "wire_bytes": wire_bytes,
        "last_error": last_err,
        "per_user_sent": per_user_sent,
        "per_user_failed": per_user_failed,
        "payload_len": payload_len,
    }
    if not ok:
        out["error"] = last_err or "Push delivery failed."
    return out


def send_push_to_user(conn, data_dir: Path | str, user_id: int, payload: dict[str, Any], max_payload_bytes: int = 512) -> dict[str, Any]:
    rows = list_subscriptions_for_user(conn, user_id)
    return _send_to_rows(conn, data_dir, rows, payload, max_payload_bytes=max_payload_bytes)


def _admin_rows(conn) -> list[dict[str, Any]]:
    return [
        dict(r)
        for r in conn.execute(
            """SELECT ps.id, ps.user_id, ps.endpoint, ps.p256dh, ps.auth
               FROM push_subscriptions ps
               JOIN users u ON u.id = ps.user_id
               WHERE u.role = 'admin' AND u.status = 'approved' AND """ + _LIVE_SUB_SQL,
            (_now_iso(),),
        ).fetchall()
    ]


def _all_rows(conn) -> list[dict[str, Any]]:
    return [
        dict(r)
        for r in conn.execute(
            """SELECT ps.id, ps.user_id, ps.endpoint, ps.p256dh, ps.auth
               FROM push_subscriptions ps
               JOIN users u ON u.id = ps.user_id
               WHERE u.status = 'approved' AND """ + _LIVE_SUB_SQL,
            (_now_iso(),),
        ).fetchall()
    ]


def send_push_to_admins(conn, data_dir: Path | str, payload: dict[str, Any]) -> dict[str, Any]:
    return _send_to_rows(conn, data_dir, _admin_rows(conn), payload)


def send_push_to_all(conn, data_dir: Path | str, payload: dict[str, Any]) -> dict[str, Any]:
    return _send_to_rows(conn, data_dir, _all_rows(conn), payload)


def dispatch_push_async(store, audience: str, payload: dict[str, Any], user_id: int | None = None, critical: bool = False) -> None:
    """Best-effort non-blocking push dispatch for server broadcasts & security alerts.

    Honors the same admin-set daily caps as scheduled pings and records usage, so an alert storm can never
    become an unbounded stream of pushes. ``critical`` alerts bypass the caps (but are still counted).
    """
    if not _WEBPUSH_AVAILABLE:
        return
    aud = str(audience or "admins").lower()

    def _run() -> None:
        try:
            conn = store.connect()
            try:
                limits = store.get_push_limits(conn)
                max_bytes = int(limits.get("push_max_payload_bytes") or 512)
                if aud == "user" and user_id is not None:
                    rows = list_subscriptions_for_user(conn, int(user_id))
                elif aud == "all":
                    rows = _all_rows(conn)
                else:
                    rows = _admin_rows(conn)
                if not critical:
                    usage = store.get_push_usage_today_map(conn)
                    if sum(usage.values()) >= int(limits.get("push_max_global_day", 500)):
                        return
                    cap = int(limits.get("push_max_per_user_day", 40))
                    rows = [r for r in rows if usage.get(int(r.get("user_id") or 0), 0) < cap]
                if not rows:
                    return
                res = _send_to_rows(conn, store.data_dir, rows, payload, max_payload_bytes=max_bytes)
                per_len = int(res.get("payload_len") or 0) + 1200
                for uid_k in set(res.get("per_user_sent", {})) | set(res.get("per_user_failed", {})):
                    n_ok = int(res.get("per_user_sent", {}).get(uid_k, 0))
                    n_bad = int(res.get("per_user_failed", {}).get(uid_k, 0))
                    store.record_push_usage(conn, int(uid_k), n_ok, n_bad, n_ok * per_len)
            finally:
                conn.close()
        except Exception:
            pass

    t = threading.Thread(target=_run, daemon=True)
    t.start()
