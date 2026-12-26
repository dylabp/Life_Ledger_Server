"""Pure-stdlib SMTP email sender for LifeLedger Sync Server (Email OTP 2FA & password reset).

Reads configuration exclusively from environment variables:
  SMTP_HOST            (e.g. smtp.gmail.com)
  SMTP_PORT            (default 587; 465 auto-enables implicit SSL)
  SMTP_USER            (optional for open internal relays)
  SMTP_PASS            (app password / SMTP credential — never logged or exposed)
  SMTP_FROM            (defaults to SMTP_USER if unset)
  SMTP_USE_SSL         (optional "1"/"true" to force implicit SSL)
  SYNC_PUBLIC_BASE_URL (optional base URL for password-reset links)

If SMTP_HOST or SMTP_FROM/SMTP_USER is missing, email features (Email OTP and
Email Password Reset) gracefully report disabled without crashing, while TOTP
authenticator 2FA remains fully functional.
"""

from __future__ import annotations

import os
import smtplib
import ssl
from email.message import EmailMessage
from typing import Any, Callable

_TEST_SENDER: Callable[[str, str, str], tuple[bool, str]] | None = None


def set_test_sender(fn: Callable[[str, str, str], tuple[bool, str]] | None) -> None:
    """Optional test hook (in-process unit tests only) to capture outbound emails."""
    global _TEST_SENDER
    _TEST_SENDER = fn


def _env_bool(name: str, default: bool = False) -> bool:
    v = os.environ.get(name, "").strip().lower()
    if not v:
        return default
    return v in ("1", "true", "yes", "on")


def get_smtp_config() -> dict[str, Any]:
    host = os.environ.get("SMTP_HOST", "").strip()
    port_raw = os.environ.get("SMTP_PORT", "587").strip()
    try:
        port = max(1, min(65535, int(port_raw or 587)))
    except ValueError:
        port = 587
    user = os.environ.get("SMTP_USER", "").strip()
    password = os.environ.get("SMTP_PASS", "")
    from_addr = (os.environ.get("SMTP_FROM", "").strip() or user).strip()
    use_ssl = _env_bool("SMTP_USE_SSL", port == 465)
    public_base = os.environ.get("SYNC_PUBLIC_BASE_URL", "").strip().rstrip("/")
    return {
        "host": host,
        "port": port,
        "user": user,
        "password": password,
        "from_addr": from_addr,
        "use_ssl": use_ssl,
        "public_base": public_base,
    }


def is_smtp_configured() -> bool:
    if _TEST_SENDER is not None:
        return True
    cfg = get_smtp_config()
    return bool(cfg["host"] and cfg["from_addr"])


def get_mailer_status() -> dict[str, Any]:
    """Metadata-only SMTP status (NEVER leaks credentials)."""
    cfg = get_smtp_config()
    enabled = is_smtp_configured()
    return {
        "enabled": enabled,
        "host_configured": bool(cfg["host"]),
        "port": cfg["port"],
        "use_ssl": bool(cfg["use_ssl"]),
        "from_configured": bool(cfg["from_addr"]),
        "test_mode": _TEST_SENDER is not None,
    }


def send_email(to_addr: str, subject: str, body_text: str, timeout: int = 12) -> tuple[bool, str]:
    """Send a plain-text email safely. Never raises or leaks SMTP credentials."""
    dest = (to_addr or "").strip()
    if not dest or "@" not in dest or "\n" in dest or "\r" in dest:
        return False, "Invalid recipient email address."
    if _TEST_SENDER is not None:
        try:
            return _TEST_SENDER(dest, subject, body_text)
        except Exception as exc:
            return False, f"Email dispatch error: {exc}"
    cfg = get_smtp_config()
    if not cfg["host"] or not cfg["from_addr"]:
        return False, "SMTP email service is not configured on this server."

    msg = EmailMessage()
    msg["From"] = cfg["from_addr"]
    msg["To"] = dest
    msg["Subject"] = str(subject or "LifeLedger Notification").replace("\r", " ").replace("\n", " ")[:180]
    msg.set_content(body_text or "")

    ctx = ssl.create_default_context()
    try:
        if cfg["use_ssl"]:
            with smtplib.SMTP_SSL(cfg["host"], cfg["port"], timeout=timeout, context=ctx) as server:
                if cfg["user"] and cfg["password"]:
                    server.login(cfg["user"], cfg["password"])
                server.send_message(msg)
        else:
            with smtplib.SMTP(cfg["host"], cfg["port"], timeout=timeout) as server:
                server.ehlo()
                try:
                    server.starttls(context=ctx)
                    server.ehlo()
                except smtplib.SMTPNotSupportedError:
                    allow_insecure = os.environ.get("SMTP_ALLOW_INSECURE", "").strip().lower() in ("1", "true", "yes")
                    if (cfg["user"] and cfg["password"]) and not allow_insecure:
                        return False, "SMTP server does not support STARTTLS; refusing to send credentials over plaintext."
                if cfg["user"] and cfg["password"]:
                    server.login(cfg["user"], cfg["password"])
                server.send_message(msg)
        return True, "Sent"
    except Exception:
        # Deliberately omit raw exception details that might leak host/auth metadata
        return False, "Failed to deliver email via configured SMTP server."
