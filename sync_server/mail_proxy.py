"""Optional Stateless Zero-Storage IMAP/SMTP Relay for LifeLedger Mobile PWA.

Because mobile browsers/PWAs cannot open raw TCP sockets for IMAP (993) or SMTP
(465/587), this opt-in relay forwards authenticated requests over TLS ONLY.

Enable explicitly in server .env:
    MAIL_PROXY_ENABLED=1
    MAIL_PROXY_REQUIRE_AUTH=1   (default: 1 — requires LifeLedger Bearer token)

Security & Zero-Knowledge Guarantees:
- OFF by default (MAIL_PROXY_ENABLED=0).
- STRICT SSRF defense: resolves ALL A/AAAA records via getaddrinfo() and blocks
  loopback, RFC1918 private, link-local / cloud metadata, multicast, reserved,
  and unspecified IP addresses (prevents LAN/localhost probing).
- STRICT TLS-only port allowlist:
    IMAP: 993 (ssl) or 143 (starttls)
    SMTP: 465 (ssl) or 587 (starttls)
  Plaintext credential transmission is refused unconditionally.
- ZERO STORAGE / ZERO LOGGING: credentials and message bodies exist strictly in
  the request call stack, never logged, never cached, never written to SQLite.
- Responses always carry Cache-Control: no-store.
- Metadata-only in-memory counters (requests_total, ok, err, sends_ok, last_at).
"""

from __future__ import annotations

import datetime as dt
import email
import email.policy
import email.utils
import imaplib
import ipaddress
import os
import re
import smtplib
import socket
import ssl
import threading
from email.header import decode_header, make_header
from email.message import EmailMessage
from typing import Any

_IMAP_ALLOWED_PORTS = {993: "ssl", 143: "starttls"}
_SMTP_ALLOWED_PORTS = {465: "ssl", 587: "starttls"}
_CONN_TIMEOUT = 18
_MAX_MSG_BYTES = 8 * 1024 * 1024  # 8 MB safety cap per fetched email
_MAX_SEND_BYTES = 200 * 1024      # 200 KB plain-text body cap

_HOST_RE = re.compile(r"^[a-zA-Z0-9.-]{1,253}$")
_UID_RE = re.compile(r"^\d{1,16}$")
_FLAG_LINE_UID = re.compile(rb"UID\s+(\d+)")
_FLAG_LINE_FLAGS = re.compile(rb"FLAGS\s+\(([^)]*)\)")
_LIST_RE = re.compile(r'^\((?P<flags>[^)]*)\)\s+(?P<delim>"(?:\\.|[^"])*"|NIL)\s+(?P<name>.+)$')
_SCRIPT_BAD_RE = re.compile(r"<(script|iframe|object|embed|form|link|meta|noscript|applet|style)[^>]*>.*?</\1>", re.I | re.S)
_VOID_BAD_RE = re.compile(r"<(script|iframe|object|embed|link|meta|base|applet)[^>]*/?>", re.I)
_EVENT_ATTR_RE = re.compile(r'\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)', re.I)
_JS_URL_RE = re.compile(r'(href|src|action|background)\s*=\s*(["\']?)\s*(?:javascript|vbscript|data\s*:\s*text/html):[^"\'>\s]*\2', re.I)

_STATS_LOCK = threading.Lock()
_MAIL_STATS: dict[str, Any] = {
    "requests_total": 0,
    "requests_ok": 0,
    "requests_err": 0,
    "sends_ok": 0,
    "last_request_at": "",
}


def _env_flag(name: str, default: bool = False) -> bool:
    val = os.environ.get(name, "").strip().lower()
    if not val:
        return default
    return val in ("1", "true", "yes", "on")


def get_mail_proxy_env(db_override: bool | None = None) -> dict[str, Any]:
    env_on = _env_flag("MAIL_PROXY_ENABLED", False)
    enabled = env_on if db_override is None else bool(db_override)
    return {
        "enabled": enabled,
        "source": "env" if db_override is None else "dashboard",
        "require_auth": _env_flag("MAIL_PROXY_REQUIRE_AUTH", True),
    }


def is_mail_proxy_enabled(db_override: bool | None = None) -> bool:
    return bool(get_mail_proxy_env(db_override=db_override)["enabled"])


def _record_stat(ok: bool, is_send: bool = False) -> None:
    with _STATS_LOCK:
        _MAIL_STATS["requests_total"] += 1
        if ok:
            _MAIL_STATS["requests_ok"] += 1
            if is_send:
                _MAIL_STATS["sends_ok"] += 1
        else:
            _MAIL_STATS["requests_err"] += 1
        _MAIL_STATS["last_request_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def get_mail_proxy_info(db_override: bool | None = None) -> dict[str, Any]:
    cfg = get_mail_proxy_env(db_override=db_override)
    with _STATS_LOCK:
        stats_copy = dict(_MAIL_STATS)
    return {
        "enabled": cfg["enabled"],
        "source": cfg["source"],
        "require_auth": cfg["require_auth"],
        "zero_storage": True,
        "tls_only": True,
        "imap_ports": sorted(_IMAP_ALLOWED_PORTS.keys()),
        "smtp_ports": sorted(_SMTP_ALLOWED_PORTS.keys()),
        "stats": stats_copy,
    }


def _is_forbidden_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped:
        ip_obj = ip_obj.ipv4_mapped
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def validate_public_mail_host(host: str, port: int, kind: str) -> tuple[str, int, str]:
    """Validate hostname, port, TLS mode, and reject all private/internal IPs (SSRF guard)."""
    h = (host or "").strip().lower().rstrip(".")
    if not h or not _HOST_RE.match(h) or ".." in h or h in ("localhost", "ip6-localhost"):
        raise ValueError(f"Invalid {kind.upper()} hostname.")
    if h.endswith((".local", ".internal", ".localhost")):
        raise ValueError(f"Private/local {kind.upper()} hostnames are blocked by SSRF policy.")
    allowed = _IMAP_ALLOWED_PORTS if kind == "imap" else _SMTP_ALLOWED_PORTS
    try:
        p = int(port)
    except (TypeError, ValueError):
        raise ValueError(f"Invalid {kind.upper()} port.")
    if p not in allowed:
        raise ValueError(f"{kind.upper()} port {p} is not allowed (allowed TLS ports: {sorted(allowed.keys())}).")

    # Block raw forbidden IP literals immediately before DNS
    try:
        lit = ipaddress.ip_address(h)
        if _is_forbidden_ip(lit):
            raise ValueError(f"Private/loopback {kind.upper()} IP addresses are blocked by SSRF policy.")
    except ValueError as ve:
        if "blocked by SSRF" in str(ve):
            raise

    # Resolve all records and block if ANY resolves to private/internal space
    try:
        infos = socket.getaddrinfo(h, p, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise ValueError(f"Could not resolve {kind.upper()} host '{h}'.")
    if not infos:
        raise ValueError(f"Could not resolve {kind.upper()} host '{h}'.")
    for info in infos:
        addr = info[4][0]
        try:
            ip_obj = ipaddress.ip_address(addr)
        except ValueError:
            raise ValueError(f"Resolved invalid IP address for {kind.upper()} host.")
        if _is_forbidden_ip(ip_obj):
            raise ValueError(f"Host '{h}' resolves to a private/internal IP and is blocked by SSRF policy.")
    return h, p, allowed[p]


def _safe_header(raw: Any) -> str:
    if not raw:
        return ""
    try:
        return str(make_header(decode_header(str(raw)))).strip()[:400]
    except Exception:
        return str(raw).strip()[:400]


from html import escape as _html_esc
from html.parser import HTMLParser

_ALLOWED_HTML_TAGS = {
    "a", "abbr", "b", "blockquote", "br", "caption", "code", "col", "colgroup",
    "div", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "li",
    "ol", "p", "pre", "s", "small", "span", "strong", "sub", "sup", "table",
    "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul",
}
_VOID_HTML_TAGS = {"br", "hr", "img", "col"}
_DROP_CONTENT_TAGS = {"script", "style", "iframe", "object", "embed", "applet", "svg", "math", "template", "noscript", "head", "title"}
_ALLOWED_ATTRS = {
    "a": {"href", "title"},
    "img": {"src", "alt", "title", "width", "height"},
    "td": {"colspan", "rowspan", "align"},
    "th": {"colspan", "rowspan", "align"},
    "col": {"span", "width"},
    "*": {"style", "align", "valign", "dir"},
}


def _is_safe_url(val: str, allow_data_img: bool = False) -> bool:
    u = re.sub(r"[\x00-\x20]+", "", str(val or "")).lower()
    if u.startswith(("https://", "http://", "mailto:", "#", "/")):
        return True
    if allow_data_img and u.startswith("data:image/") and not u.startswith("data:image/svg"):
        return True
    return False


class _StrictHTMLSanitizer(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self._drop_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        if t in _DROP_CONTENT_TAGS:
            self._drop_depth += 1
            return
        if self._drop_depth > 0 or t not in _ALLOWED_HTML_TAGS:
            return
        allowed = _ALLOWED_ATTRS.get(t, set()) | _ALLOWED_ATTRS["*"]
        parts: list[str] = []
        for k, v in attrs:
            ak = (k or "").lower()
            if not ak or ak.startswith("on") or ak not in allowed:
                continue
            val = "" if v is None else str(v)
            if ak == "href" and not _is_safe_url(val, allow_data_img=False):
                continue
            if ak == "src" and not _is_safe_url(val, allow_data_img=True):
                continue
            if ak == "style":
                vl = val.lower()
                if any(bad in vl for bad in ("url(", "expression", "javascript:", "vbscript:", "@import", "behavior:")):
                    continue
            parts.append(f' {ak}="{_html_esc(val, quote=True)}"')
        if t == "a":
            parts.append(' rel="noopener noreferrer"')
        self.out.append(f"<{t}{''.join(parts)}>")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in _DROP_CONTENT_TAGS:
            if self._drop_depth > 0:
                self._drop_depth -= 1
            return
        if self._drop_depth > 0 or t not in _ALLOWED_HTML_TAGS or t in _VOID_HTML_TAGS:
            return
        self.out.append(f"</{t}>")

    def handle_data(self, data: str) -> None:
        if self._drop_depth == 0:
            self.out.append(_html_esc(data, quote=False))


def _sanitize_html(html: str) -> str:
    raw = str(html or "")[:350_000]
    p = _StrictHTMLSanitizer()
    try:
        p.feed(raw)
        p.close()
    except Exception:
        return _html_esc(raw[:50_000], quote=False)
    return "".join(p.out)[:300_000]


def _imap_quote_folder(folder: str) -> str:
    clean = str(folder or "INBOX").strip().replace("\r", "").replace("\n", "")
    if not clean or len(clean) > 120:
        clean = "INBOX"
    escaped = clean.replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def _open_imap(creds: dict[str, Any]) -> imaplib.IMAP4:
    host, port, mode = validate_public_mail_host(
        str(creds.get("imap_host") or ""),
        creds.get("imap_port", 993),
        "imap",
    )
    user = str(creds.get("username") or "").strip()
    pw = str(creds.get("password") or "")
    if not user or not pw:
        raise ValueError("Mail username and App Password are required.")
    ctx = ssl.create_default_context()
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    if mode == "ssl":
        imap: imaplib.IMAP4 = imaplib.IMAP4_SSL(host, port, ssl_context=ctx, timeout=_CONN_TIMEOUT)
    else:
        imap = imaplib.IMAP4(host, port, timeout=_CONN_TIMEOUT)
        imap.starttls(ssl_context=ctx)
    imap.login(user, pw)
    return imap


def _open_smtp(creds: dict[str, Any]) -> smtplib.SMTP:
    host, port, mode = validate_public_mail_host(
        str(creds.get("smtp_host") or ""),
        creds.get("smtp_port", 465),
        "smtp",
    )
    user = str(creds.get("username") or "").strip()
    pw = str(creds.get("password") or "")
    if not user or not pw:
        raise ValueError("Mail username and App Password are required.")
    ctx = ssl.create_default_context()
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    if mode == "ssl":
        smtp: smtplib.SMTP = smtplib.SMTP_SSL(host, port, timeout=_CONN_TIMEOUT, context=ctx)
    else:
        smtp = smtplib.SMTP(host, port, timeout=_CONN_TIMEOUT)
        smtp.ehlo()
        smtp.starttls(context=ctx)
        smtp.ehlo()
    smtp.login(user, pw)
    return smtp


def list_folders(body: dict[str, Any]) -> dict[str, Any]:
    imap = None
    try:
        imap = _open_imap(body)
        typ, data = imap.list()
        folders: list[dict[str, Any]] = []
        if typ == "OK" and data:
            for item in data[:80]:
                line = item.decode("utf-8", errors="replace") if isinstance(item, bytes) else str(item)
                m = _LIST_RE.match(line.strip())
                if not m:
                    continue
                flags = m.group("flags") or ""
                if "\\noselect" in flags.lower():
                    continue
                raw_name = m.group("name").strip()
                if raw_name.startswith('"') and raw_name.endswith('"'):
                    raw_name = raw_name[1:-1].replace('\\"', '"').replace("\\\\", "\\")
                folders.append({"name": raw_name, "flags": flags.strip()})
        if not any(f["name"].upper() == "INBOX" for f in folders):
            folders.insert(0, {"name": "INBOX", "flags": ""})
        _record_stat(True)
        return {"ok": True, "folders": folders}
    except Exception as exc:
        _record_stat(False)
        raise RuntimeError(_friendly_err(exc))
    finally:
        if imap is not None:
            try:
                imap.logout()
            except Exception:
                pass


def list_messages(body: dict[str, Any]) -> dict[str, Any]:
    imap = None
    try:
        folder = str(body.get("folder") or "INBOX").strip() or "INBOX"
        limit = max(1, min(40, int(body.get("limit") or 25)))
        search_q = str(body.get("search") or "").strip().replace("\r", "").replace("\n", "")[:80]
        unread_only = bool(body.get("unread_only"))
        imap = _open_imap(body)
        typ, _ = imap.select(_imap_quote_folder(folder), readonly=True)
        if typ != "OK":
            raise ValueError(f"Could not open folder '{folder}'.")
        criteria = ["UNSEEN"] if unread_only else ["ALL"]
        if search_q:
            safe_q = search_q.replace("\\", "").replace('"', "")
            criteria.extend(["OR", "SUBJECT", f'"{safe_q}"', "FROM", f'"{safe_q}"'])
        typ, data = imap.uid("search", None, *criteria)
        if typ != "OK" or not data or not data[0]:
            _record_stat(True)
            return {"ok": True, "folder": folder, "total": 0, "messages": []}
        all_uids = [u for u in data[0].split() if u]
        total = len(all_uids)
        picked = list(reversed(all_uids[-limit:]))
        messages: list[dict[str, Any]] = []
        if picked:
            uid_set = b",".join(picked)
            ftyp, fdata = imap.uid("fetch", uid_set, "(UID FLAGS RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID)])")
            if ftyp == "OK" and fdata:
                by_uid: dict[str, dict[str, Any]] = {}
                for part in fdata:
                    if not isinstance(part, tuple) or len(part) < 2:
                        continue
                    meta_b, hdr_b = part[0] or b"", part[1] or b""
                    um = _FLAG_LINE_UID.search(meta_b)
                    if not um:
                        continue
                    uid_str = um.group(1).decode("ascii", errors="ignore")
                    fm = _FLAG_LINE_FLAGS.search(meta_b)
                    flags_txt = fm.group(1).decode("ascii", errors="ignore") if fm else ""
                    msg = email.message_from_bytes(hdr_b, policy=email.policy.default)
                    by_uid[uid_str] = {
                        "uid": uid_str,
                        "from": _safe_header(msg.get("From")),
                        "to": _safe_header(msg.get("To")),
                        "subject": _safe_header(msg.get("Subject")) or "(No subject)",
                        "date": str(msg.get("Date") or "")[:64],
                        "message_id": str(msg.get("Message-ID") or "")[:180],
                        "seen": "\\seen" in flags_txt.lower(),
                        "flagged": "\\flagged" in flags_txt.lower(),
                    }
                for u in picked:
                    us = u.decode("ascii", errors="ignore")
                    if us in by_uid:
                        messages.append(by_uid[us])
        _record_stat(True)
        return {"ok": True, "folder": folder, "total": total, "messages": messages}
    except Exception as exc:
        _record_stat(False)
        raise RuntimeError(_friendly_err(exc))
    finally:
        if imap is not None:
            try:
                imap.logout()
            except Exception:
                pass


def read_message(body: dict[str, Any]) -> dict[str, Any]:
    imap = None
    try:
        folder = str(body.get("folder") or "INBOX").strip() or "INBOX"
        uid = str(body.get("uid") or "").strip()
        if not _UID_RE.match(uid):
            raise ValueError("Invalid message UID.")
        imap = _open_imap(body)
        typ, _ = imap.select(_imap_quote_folder(folder), readonly=True)
        if typ != "OK":
            raise ValueError(f"Could not open folder '{folder}'.")
        typ, fdata = imap.uid("fetch", uid, "(FLAGS BODY.PEEK[])")
        if typ != "OK" or not fdata:
            raise ValueError("Message not found.")
        raw_bytes = b""
        flags_txt = ""
        for part in fdata:
            if isinstance(part, tuple) and len(part) >= 2:
                fm = _FLAG_LINE_FLAGS.search(part[0] or b"")
                if fm:
                    flags_txt = fm.group(1).decode("ascii", errors="ignore")
                raw_bytes = part[1] or b""
                break
        if not raw_bytes:
            raise ValueError("Message body is empty.")
        if len(raw_bytes) > _MAX_MSG_BYTES:
            raise ValueError("Message exceeds 8 MB mobile relay limit.")
        msg = email.message_from_bytes(raw_bytes, policy=email.policy.default)
        text_parts: list[str] = []
        html_parts: list[str] = []
        attachments: list[dict[str, Any]] = []
        if msg.is_multipart():
            for part in msg.walk():
                disp = str(part.get_content_disposition() or "").lower()
                fname = part.get_filename()
                ctype = str(part.get_content_type() or "").lower()
                if disp == "attachment" or fname:
                    pl = part.get_payload(decode=True) or b""
                    attachments.append({"filename": _safe_header(fname or "attachment"), "content_type": ctype, "size": len(pl)})
                elif ctype == "text/plain":
                    try:
                        text_parts.append(part.get_content())
                    except Exception:
                        pass
                elif ctype == "text/html":
                    try:
                        html_parts.append(part.get_content())
                    except Exception:
                        pass
        else:
            ctype = str(msg.get_content_type() or "").lower()
            try:
                content = msg.get_content()
                if ctype == "text/html":
                    html_parts.append(content)
                else:
                    text_parts.append(content)
            except Exception:
                pass
        plain = "\n\n".join(str(p) for p in text_parts if p)[:200_000]
        raw_html = "\n".join(str(p) for p in html_parts if p)
        safe_html = _sanitize_html(raw_html) if raw_html else ""
        if not plain and safe_html:
            plain = re.sub(r"<[^>]+>", " ", safe_html)
            plain = re.sub(r"\s+", " ", plain).strip()[:200_000]
        _record_stat(True)
        return {
            "ok": True,
            "message": {
                "uid": uid,
                "folder": folder,
                "from": _safe_header(msg.get("From")),
                "to": _safe_header(msg.get("To")),
                "cc": _safe_header(msg.get("Cc")),
                "subject": _safe_header(msg.get("Subject")) or "(No subject)",
                "date": str(msg.get("Date") or "")[:64],
                "message_id": str(msg.get("Message-ID") or "")[:180],
                "seen": "\\seen" in flags_txt.lower(),
                "flagged": "\\flagged" in flags_txt.lower(),
                "text": plain,
                "html": safe_html,
                "attachments": attachments[:25],
            },
        }
    except Exception as exc:
        _record_stat(False)
        raise RuntimeError(_friendly_err(exc))
    finally:
        if imap is not None:
            try:
                imap.logout()
            except Exception:
                pass


def update_flags(body: dict[str, Any]) -> dict[str, Any]:
    imap = None
    try:
        folder = str(body.get("folder") or "INBOX").strip() or "INBOX"
        uid = str(body.get("uid") or "").strip()
        action = str(body.get("action") or "").strip().lower()
        if not _UID_RE.match(uid):
            raise ValueError("Invalid message UID.")
        imap = _open_imap(body)
        typ, _ = imap.select(_imap_quote_folder(folder), readonly=False)
        if typ != "OK":
            raise ValueError(f"Could not open folder '{folder}'.")
        if action == "mark_read":
            imap.uid("store", uid, "+FLAGS", r"(\Seen)")
        elif action == "mark_unread":
            imap.uid("store", uid, "-FLAGS", r"(\Seen)")
        elif action == "star":
            imap.uid("store", uid, "+FLAGS", r"(\Flagged)")
        elif action == "unstar":
            imap.uid("store", uid, "-FLAGS", r"(\Flagged)")
        elif action == "delete":
            imap.uid("store", uid, "+FLAGS", r"(\Deleted)")
            imap.expunge()
        elif action == "move":
            dest = str(body.get("target_folder") or "").strip()
            if not dest:
                raise ValueError("target_folder is required for move.")
            typ_c, _ = imap.uid("copy", uid, _imap_quote_folder(dest))
            if typ_c != "OK":
                raise ValueError(f"Could not copy message to '{dest}'.")
            imap.uid("store", uid, "+FLAGS", r"(\Deleted)")
            imap.expunge()
        else:
            raise ValueError("Unsupported mail action.")
        _record_stat(True)
        return {"ok": True, "uid": uid, "action": action}
    except Exception as exc:
        _record_stat(False)
        raise RuntimeError(_friendly_err(exc))
    finally:
        if imap is not None:
            try:
                imap.logout()
            except Exception:
                pass


def send_message(body: dict[str, Any]) -> dict[str, Any]:
    smtp = None
    try:
        from_addr = str(body.get("from_address") or body.get("username") or "").strip()
        display_name = str(body.get("display_name") or "").strip().replace("\r", " ").replace("\n", " ")[:80]
        to_raw = str(body.get("to") or "").strip()
        cc_raw = str(body.get("cc") or "").strip()
        subject = str(body.get("subject") or "").replace("\r", " ").replace("\n", " ").strip()[:240]
        text_body = str(body.get("body") or "")
        in_reply_to = str(body.get("in_reply_to") or "").replace("\r", "").replace("\n", "").strip()[:200]
        if not from_addr or "@" not in from_addr:
            raise ValueError("Valid sender email address is required.")
        to_list = [a.strip() for a in re.split(r"[,;]", to_raw) if a.strip() and "@" in a]
        if not to_list:
            raise ValueError("At least one valid recipient (To) email address is required.")
        cc_list = [a.strip() for a in re.split(r"[,;]", cc_raw) if a.strip() and "@" in a]
        if len(to_list) + len(cc_list) > 20:
            raise ValueError("Too many recipients (max 20 per email on mobile relay).")
        if len(text_body.encode("utf-8")) > _MAX_SEND_BYTES:
            raise ValueError("Email body is too large (max 200 KB).")

        msg = EmailMessage()
        msg["From"] = email.utils.formataddr((display_name, from_addr)) if display_name else from_addr
        msg["To"] = ", ".join(to_list)
        if cc_list:
            msg["Cc"] = ", ".join(cc_list)
        msg["Subject"] = subject or "(No subject)"
        msg["Date"] = email.utils.formatdate(localtime=True)
        if in_reply_to:
            msg["In-Reply-To"] = in_reply_to
            msg["References"] = in_reply_to
        sig = str(body.get("signature") or "").strip()
        full_body = f"{text_body}\n\n--\n{sig}" if sig else text_body
        msg.set_content(full_body)

        smtp = _open_smtp(body)
        smtp.send_message(msg)
        _record_stat(True, is_send=True)
        return {"ok": True, "message": f"Email sent to {', '.join(to_list)}!"}
    except Exception as exc:
        _record_stat(False, is_send=True)
        raise RuntimeError(_friendly_err(exc))
    finally:
        if smtp is not None:
            try:
                smtp.quit()
            except Exception:
                pass


def _friendly_err(exc: Exception) -> str:
    txt = str(exc or "").strip()
    if "SSRF" in txt or "port" in txt.lower() or "resolve" in txt.lower() or "required" in txt.lower() or "recipient" in txt.lower():
        return txt[:240]
    if isinstance(exc, imaplib.IMAP4.error) or isinstance(exc, smtplib.SMTPAuthenticationError):
        return "Mail login rejected — double-check your username and App Password."
    return (txt or "Mail relay request failed.")[:240]
