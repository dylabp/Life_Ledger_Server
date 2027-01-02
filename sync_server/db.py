"""Isolated SQLite storage for LifeLedger E2EE Sync Server.

Strictly stores account metadata, hashed auth verifiers, hashed session tokens,
wrapped key envelopes, and opaque encrypted blobs. Zero plaintext user data.
"""

from __future__ import annotations

import contextlib
import datetime as dt
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import sqlite3
import time
from pathlib import Path
from typing import Any

SERVER_VERSION = "11.10.6"
PASSWORD_ITERATIONS = 210_000
MAX_QUOTA_MB = 102400            # 100 GB ceiling (customizable per user or globally in Admin)
DEFAULT_QUOTA_MB = 1024          # 1 GB default (customizable 50–102400 MB / 100 GB in Admin)
DEFAULT_QUOTA_BYTES = DEFAULT_QUOTA_MB * 1024 * 1024
DEFAULT_MAX_REVISIONS = 30       # Oldest first pruning (customizable 1–200 in Admin)
DEFAULT_MAX_BACKUPS = 3          # Max encrypted cloud backups per user (customizable 0–10 in Admin)
DEFAULT_MAX_UPLOAD_MB = 256      # Max single HTTP upload body (customizable 10–4096 MB; Cloudflare free plan caps at 100 MB)
SESSION_DAYS = 30
EXTENDED_SESSION_DAYS = 90

# Granular role-based permission keys for Admin / Moderator / Custom Roles
ALL_PERMISSIONS: list[dict[str, str]] = [
    {"key": "manage_users", "label": "Manage Users", "group": "People", "description": "View accounts, approve/reject/disable/enable, ban/unban, quotas, revoke sessions"},
    {"key": "delete_users", "label": "Delete Users & Archives", "group": "People", "description": "Permanently wipe user accounts and forgotten vault archives"},
    {"key": "manage_roles", "label": "Manage Roles", "group": "People", "description": "Create/edit custom roles and assign roles to accounts"},
    {"key": "manage_ip_bans", "label": "IP Bans", "group": "Access", "description": "View, add, and remove server IP bans"},
    {"key": "manage_proxies", "label": "Proxies & Mobile Access", "group": "Access", "description": "Toggle Mobile PWA access, Mail Relay, Plaid Relay, and Teller Proxy"},
    {"key": "manage_limits", "label": "Storage & Signup Limits", "group": "Server", "description": "Edit public signup, max users, quotas, revisions, backups, and upload limits"},
    {"key": "manage_notifications", "label": "Notifications & Push", "group": "Server", "description": "Send/delete broadcasts, notification settings, push usage & limits"},
    {"key": "view_database", "label": "Database Inspector", "group": "Data", "description": "Inspect storage breakdown, table counts, forgotten archives, and object metadata"},
    {"key": "manage_backups", "label": "Server Backups", "group": "Data", "description": "Configure automatic DB backups, run manual backups, and delete backups"},
    {"key": "view_security", "label": "Security & Traffic", "group": "Monitor", "description": "View traffic monitor, request logs, security events, and clear logs/auto-blocks"},
    {"key": "view_audit", "label": "Audit Log", "group": "Monitor", "description": "Read metadata-only admin audit log"},
    {"key": "manage_updates", "label": "Updates & Dependencies", "group": "Server", "description": "Check/install Git & Cloud updates, upload ZIPs, restart server, manage packages"},
]
ALL_PERMISSION_KEYS: tuple[str, ...] = tuple(p["key"] for p in ALL_PERMISSIONS)
ALL_PERMISSION_SET: frozenset[str] = frozenset(ALL_PERMISSION_KEYS)

DEFAULT_SYSTEM_ROLES: list[dict[str, Any]] = [
    {
        "slug": "admin",
        "name": "Admin",
        "color": "#4f8cff",
        "is_system": 1,
        "permissions": list(ALL_PERMISSION_KEYS),
    },
    {
        "slug": "mod",
        "name": "Moderator",
        "color": "#f59e0b",
        "is_system": 1,
        "permissions": ["manage_users", "manage_ip_bans", "manage_notifications", "view_security", "view_audit"],
    },
    {
        "slug": "user",
        "name": "User",
        "color": "#6b7280",
        "is_system": 1,
        "permissions": [],
    },
]

_env_dir = os.environ.get("SYNC_SERVER_DATA_DIR", "").strip()
DEFAULT_DATA_DIR = Path(_env_dir).expanduser().resolve() if _env_dir else (Path(__file__).resolve().parent / "data")


def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def hash_password(password: str, salt_hex: str | None = None, iterations: int = PASSWORD_ITERATIONS) -> tuple[str, str, int]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return salt.hex(), dk.hex(), iterations


def verify_password(password: str, salt_hex: str, expected_hash_hex: str, iterations: int) -> bool:
    _, actual_hex, _ = hash_password(password, salt_hex=salt_hex, iterations=iterations)
    return hmac.compare_digest(actual_hex, expected_hash_hex)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


class SyncStore:
    def __init__(self, data_dir: Path | str | None = None, default_quota_bytes: int = DEFAULT_QUOTA_BYTES, max_revisions: int = DEFAULT_MAX_REVISIONS) -> None:
        self.data_dir = Path(data_dir).expanduser().resolve() if data_dir else DEFAULT_DATA_DIR
        self.db_path = self.data_dir / "sync_server.db"
        self.default_quota_bytes = max(1024 * 1024, int(default_quota_bytes))
        self.max_revisions = max(5, int(max_revisions))
        self.on_notification_created = None
        self.init_db()

    def connect(self) -> sqlite3.Connection:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.data_dir, 0o700)
        except OSError:
            pass
        conn = sqlite3.connect(str(self.db_path), isolation_level=None, timeout=15.0)
        try:
            os.chmod(self.db_path, 0o600)
        except OSError:
            pass
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    @contextlib.contextmanager
    def _txn(self, conn: sqlite3.Connection):
        """One write transaction (BEGIN IMMEDIATE), so a read-modify-write of shared course / room pins can't lose a concurrent
        writer's update (connections are autocommit). Re-entrant: a nested call joins the transaction that is already open."""
        if conn.in_transaction:
            yield
            return
        conn.execute("BEGIN IMMEDIATE")
        try:
            yield
        except BaseException:
            try:
                conn.execute("ROLLBACK")
            except sqlite3.Error:
                pass
            raise
        conn.execute("COMMIT")

    def init_db(self) -> None:
        conn = self.connect()
        try:
            conn.execute(
                """CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    password_salt TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    password_iters INTEGER NOT NULL,
                    role TEXT NOT NULL DEFAULT 'user',
                    status TEXT NOT NULL DEFAULT 'pending',
                    quota_bytes INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    approved_at TEXT DEFAULT '',
                    last_login_at TEXT DEFAULT '',
                    last_sync_at TEXT DEFAULT ''
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    device_id TEXT NOT NULL,
                    device_name TEXT NOT NULL DEFAULT 'Unknown device',
                    token_hash TEXT NOT NULL UNIQUE,
                    created_at TEXT NOT NULL,
                    last_seen_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    revoked_at TEXT DEFAULT '',
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS keystores (
                    user_id INTEGER PRIMARY KEY,
                    kdf_alg TEXT NOT NULL DEFAULT 'PBKDF2-SHA256',
                    kdf_iterations INTEGER NOT NULL,
                    kdf_salt TEXT NOT NULL,
                    wrapped_dek_passphrase TEXT NOT NULL,
                    wrapped_dek_passphrase_iv TEXT NOT NULL,
                    recovery_kdf_iterations INTEGER NOT NULL,
                    recovery_kdf_salt TEXT NOT NULL,
                    wrapped_dek_recovery TEXT NOT NULL,
                    wrapped_dek_recovery_iv TEXT NOT NULL,
                    key_epoch INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS sync_blobs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    rev INTEGER NOT NULL,
                    device_id TEXT NOT NULL,
                    key_epoch INTEGER NOT NULL DEFAULT 1,
                    schema_version INTEGER NOT NULL DEFAULT 19,
                    iv TEXT NOT NULL,
                    aad TEXT NOT NULL,
                    ciphertext TEXT NOT NULL,
                    ciphertext_sha256 TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    UNIQUE(user_id, rev),
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS sync_attachments (
                    user_id INTEGER NOT NULL,
                    blob_id TEXT NOT NULL,
                    key_epoch INTEGER NOT NULL DEFAULT 1,
                    iv TEXT NOT NULL,
                    aad TEXT NOT NULL,
                    ciphertext TEXT NOT NULL,
                    ciphertext_sha256 TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, blob_id),
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS sync_backups (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    label TEXT NOT NULL DEFAULT '',
                    key_epoch INTEGER NOT NULL DEFAULT 1,
                    schema_version INTEGER NOT NULL DEFAULT 19,
                    iv TEXT NOT NULL,
                    aad TEXT NOT NULL,
                    ciphertext TEXT NOT NULL,
                    ciphertext_sha256 TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS server_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS community_profiles (
                    user_id INTEGER PRIMARY KEY,
                    is_public INTEGER NOT NULL DEFAULT 1,
                    display_name TEXT NOT NULL DEFAULT '',
                    avatar_emoji TEXT NOT NULL DEFAULT '👤',
                    bio TEXT NOT NULL DEFAULT '',
                    share_disc_golf INTEGER NOT NULL DEFAULT 1,
                    share_running INTEGER NOT NULL DEFAULT 1,
                    share_wellness INTEGER NOT NULL DEFAULT 1,
                    visibility_mode TEXT NOT NULL DEFAULT 'server',
                    share_dg_bag INTEGER NOT NULL DEFAULT 1,
                    share_dg_extras INTEGER NOT NULL DEFAULT 1,
                    share_dg_rounds INTEGER NOT NULL DEFAULT 1,
                    share_dg_round_players INTEGER NOT NULL DEFAULT 1,
                    share_dg_round_detail INTEGER NOT NULL DEFAULT 1,
                    share_dg_partial_rounds INTEGER NOT NULL DEFAULT 1,
                    share_dg_courses INTEGER NOT NULL DEFAULT 1,
                    share_runs_detail INTEGER NOT NULL DEFAULT 1,
                    share_running_shoes INTEGER NOT NULL DEFAULT 1,
                    share_prs INTEGER NOT NULL DEFAULT 1,
                    share_goals_habits INTEGER NOT NULL DEFAULT 1,
                    show_on_leaderboards INTEGER NOT NULL DEFAULT 1,
                    allow_follows INTEGER NOT NULL DEFAULT 1,
                    hide_from_directory INTEGER NOT NULL DEFAULT 0,
                    allow_round_tags INTEGER NOT NULL DEFAULT 1,
                    auto_accept_round_tags INTEGER NOT NULL DEFAULT 1,
                    share_auto_publish INTEGER NOT NULL DEFAULT 1,
                    allow_kudos INTEGER NOT NULL DEFAULT 1,
                    allow_comments INTEGER NOT NULL DEFAULT 1,
                    notify_social INTEGER NOT NULL DEFAULT 1,
                    summary_json TEXT NOT NULL DEFAULT '{}',
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS course_changes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    course_id INTEGER NOT NULL,
                    course_name TEXT NOT NULL DEFAULT '',
                    layout TEXT NOT NULL DEFAULT '',
                    hole TEXT NOT NULL DEFAULT '',
                    kind TEXT NOT NULL DEFAULT 'pin',
                    item_key TEXT NOT NULL DEFAULT '',
                    action TEXT NOT NULL DEFAULT 'moved',
                    old_json TEXT NOT NULL DEFAULT 'null',
                    new_json TEXT NOT NULL DEFAULT 'null',
                    meters REAL NOT NULL DEFAULT 0,
                    by_user_id INTEGER,
                    by_name TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'open',
                    resolved_by TEXT NOT NULL DEFAULT '',
                    resolved_at TEXT NOT NULL DEFAULT ''
                )"""
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_course_changes_status ON course_changes(status, id)")
            # v11.10.6: one alert per real move. Each open move remembers its admin alert so Keep / Revert / Undo can clear it.
            if "notification_id" not in {r[1] for r in conn.execute("PRAGMA table_info(course_changes)").fetchall()}:
                conn.execute("ALTER TABLE course_changes ADD COLUMN notification_id INTEGER")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_course_changes_item ON course_changes(course_id, hole, kind, item_key, status)")
            conn.execute(
                """CREATE TABLE IF NOT EXISTS shared_courses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    course_key TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    layout TEXT NOT NULL DEFAULT 'Main 18',
                    pin_config TEXT NOT NULL DEFAULT '',
                    holes_count INTEGER NOT NULL DEFAULT 18,
                    course_par INTEGER NOT NULL DEFAULT 54,
                    hole_pars TEXT NOT NULL DEFAULT '',
                    hole_distances TEXT NOT NULL DEFAULT '',
                    hole_labels TEXT NOT NULL DEFAULT '',
                    hole_notes_json TEXT NOT NULL DEFAULT '{}',
                    hole_pins_json TEXT NOT NULL DEFAULT '{}',
                    distance_unit TEXT NOT NULL DEFAULT 'ft',
                    location TEXT NOT NULL DEFAULT '',
                    notes TEXT NOT NULL DEFAULT '',
                    updated_by_user_id INTEGER,
                    updated_by_name TEXT NOT NULL DEFAULT '',
                    version INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS shared_round_tags (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    from_user_id INTEGER NOT NULL,
                    from_username TEXT NOT NULL DEFAULT '',
                    to_user_id INTEGER NOT NULL,
                    to_username TEXT NOT NULL DEFAULT '',
                    course_name TEXT NOT NULL,
                    layout TEXT NOT NULL DEFAULT 'Main 18',
                    date TEXT NOT NULL,
                    holes_count INTEGER NOT NULL DEFAULT 18,
                    course_par INTEGER NOT NULL DEFAULT 54,
                    hole_pars TEXT NOT NULL DEFAULT '',
                    active_pins_json TEXT NOT NULL DEFAULT '{}',
                    weather TEXT NOT NULL DEFAULT '',
                    wind TEXT NOT NULL DEFAULT '',
                    notes TEXT NOT NULL DEFAULT '',
                    scores_json TEXT NOT NULL DEFAULT '[]',
                    shot_log_json TEXT NOT NULL DEFAULT '[]',
                    status TEXT NOT NULL DEFAULT 'pending',
                    created_at TEXT NOT NULL,
                    responded_at TEXT,
                    approved_by_admin INTEGER NOT NULL DEFAULT 0,
                    client_synced_at TEXT,
                    FOREIGN KEY (from_user_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY (to_user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_shared_round_tags_to ON shared_round_tags(to_user_id, status)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_shared_round_tags_from ON shared_round_tags(from_user_id, created_at)"
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS dg_collab_rooms (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_code TEXT NOT NULL UNIQUE,
                    owner_user_id INTEGER NOT NULL,
                    owner_username TEXT NOT NULL DEFAULT '',
                    course_name TEXT NOT NULL,
                    layout TEXT NOT NULL DEFAULT 'Main 18',
                    holes_count INTEGER NOT NULL DEFAULT 18,
                    course_par INTEGER NOT NULL DEFAULT 54,
                    hole_pars TEXT NOT NULL DEFAULT '',
                    hole_distances TEXT NOT NULL DEFAULT '',
                    hole_labels TEXT NOT NULL DEFAULT '',
                    hole_pins_json TEXT NOT NULL DEFAULT '{}',
                    distance_unit TEXT NOT NULL DEFAULT 'ft',
                    round_format TEXT NOT NULL DEFAULT 'singles',
                    track_others_mode INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL DEFAULT 'lobby',
                    created_at TEXT NOT NULL,
                    started_at TEXT,
                    completed_at TEXT,
                    updated_at TEXT NOT NULL,
                    shared_round_json TEXT NOT NULL DEFAULT '{}',
                    FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS dg_collab_room_members (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    room_id INTEGER NOT NULL,
                    user_id INTEGER NOT NULL,
                    username TEXT NOT NULL DEFAULT '',
                    display_name TEXT NOT NULL DEFAULT '',
                    role TEXT NOT NULL DEFAULT 'player',
                    invite_status TEXT NOT NULL DEFAULT 'invited',
                    play_mode TEXT NOT NULL DEFAULT 'classic',
                    self_scores_json TEXT NOT NULL DEFAULT '[]',
                    self_obs_json TEXT NOT NULL DEFAULT '[]',
                    self_shots_json TEXT NOT NULL DEFAULT '[]',
                    other_scores_json TEXT NOT NULL DEFAULT '{}',
                    total_score INTEGER NOT NULL DEFAULT 0,
                    finished INTEGER NOT NULL DEFAULT 0,
                    finished_at TEXT,
                    synced_copy INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    UNIQUE(room_id, user_id),
                    FOREIGN KEY (room_id) REFERENCES dg_collab_rooms(id) ON DELETE CASCADE,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_dg_collab_members_user ON dg_collab_room_members(user_id, invite_status)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_dg_collab_rooms_status ON dg_collab_rooms(status, updated_at)"
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS audit_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event TEXT NOT NULL,
                    actor_user_id INTEGER,
                    target_user_id INTEGER,
                    detail TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS ip_bans (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ip_address TEXT NOT NULL UNIQUE,
                    reason TEXT DEFAULT '',
                    banned_by INTEGER,
                    created_at TEXT NOT NULL
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS admin_notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    severity TEXT NOT NULL DEFAULT 'info',
                    category TEXT NOT NULL DEFAULT 'announcement',
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    audience TEXT NOT NULL DEFAULT 'all',
                    target_user_id INTEGER,
                    created_by INTEGER,
                    created_at TEXT NOT NULL,
                    expires_at TEXT DEFAULT ''
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS security_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_type TEXT NOT NULL,
                    severity TEXT NOT NULL DEFAULT 'info',
                    ip_address TEXT DEFAULT '',
                    path TEXT DEFAULT '',
                    method TEXT DEFAULT '',
                    status_code INTEGER DEFAULT 0,
                    detail TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                )"""
            )
            # Safe additive migrations for v1.5 per-user permissions & bans
            cols = {r[1] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
            for cname, cdef in (
                ("can_sync", "INTEGER NOT NULL DEFAULT 1"),
                ("can_mobile", "INTEGER NOT NULL DEFAULT 1"),
                ("can_backup", "INTEGER NOT NULL DEFAULT 1"),
                ("can_shared_plaid", "INTEGER NOT NULL DEFAULT 0"),
                ("can_hunter_sync", "INTEGER NOT NULL DEFAULT 0"),
                ("totp_last_step", "INTEGER NOT NULL DEFAULT 0"),
                ("is_banned", "INTEGER NOT NULL DEFAULT 0"),
                ("ban_reason", "TEXT DEFAULT ''"),
                ("banned_at", "TEXT DEFAULT ''"),
                ("last_ip", "TEXT DEFAULT ''"),
                ("auth_mode", "TEXT NOT NULL DEFAULT 'two_password'"),
                ("auth_salt", "TEXT DEFAULT ''"),
                ("auth_iters", "INTEGER NOT NULL DEFAULT 310000"),
                ("email", "TEXT DEFAULT ''"),
                ("totp_enabled", "INTEGER NOT NULL DEFAULT 0"),
                ("totp_secret_enc", "TEXT NOT NULL DEFAULT ''"),
                ("totp_pending_enc", "TEXT NOT NULL DEFAULT ''"),
                ("email_otp_enabled", "INTEGER NOT NULL DEFAULT 0"),
            ):
                if cname not in cols:
                    conn.execute(f"ALTER TABLE users ADD COLUMN {cname} {cdef}")
            # Phase 2: 2FA (TOTP + Email OTP + 8 Backup Codes) & Email Password Reset
            conn.execute(
                """CREATE TABLE IF NOT EXISTS backup_codes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    salt_hex TEXT NOT NULL,
                    code_hash TEXT NOT NULL,
                    iters INTEGER NOT NULL DEFAULT 60000,
                    used_at TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS email_otp_codes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    purpose TEXT NOT NULL DEFAULT 'login',
                    salt_hex TEXT NOT NULL,
                    code_hash TEXT NOT NULL,
                    iters INTEGER NOT NULL DEFAULT 60000,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    max_attempts INTEGER NOT NULL DEFAULT 5,
                    created_at TEXT NOT NULL,
                    last_sent_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    consumed_at TEXT DEFAULT '',
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS pending_auth_tokens (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    token_hash TEXT NOT NULL UNIQUE,
                    device_id TEXT NOT NULL,
                    device_name TEXT NOT NULL,
                    keep_signed_in INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    consumed_at TEXT DEFAULT '',
                    attempts INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            pa_cols = {r[1] for r in conn.execute("PRAGMA table_info(pending_auth_tokens)").fetchall()}
            if "attempts" not in pa_cols:
                conn.execute("ALTER TABLE pending_auth_tokens ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0")
            conn.execute(
                """CREATE TABLE IF NOT EXISTS password_reset_tokens (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    token_hash TEXT NOT NULL UNIQUE,
                    request_ip TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    used_at TEXT DEFAULT '',
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            # Experimental zero-knowledge Linked Separate Accounts (v1.7.0)
            conn.execute(
                """CREATE TABLE IF NOT EXISTS account_links (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    requester_user_id INTEGER NOT NULL,
                    target_user_id INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending',
                    scopes_json TEXT NOT NULL DEFAULT '["finance","shopping","reminders"]',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (requester_user_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS link_shared_blobs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    link_id INTEGER NOT NULL,
                    rev INTEGER NOT NULL,
                    sender_user_id INTEGER NOT NULL,
                    iv TEXT NOT NULL,
                    aad TEXT NOT NULL,
                    ciphertext TEXT NOT NULL,
                    ciphertext_sha256 TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    UNIQUE(link_id, rev),
                    FOREIGN KEY (link_id) REFERENCES account_links(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS archived_vaults (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    username TEXT NOT NULL,
                    folder_name TEXT NOT NULL,
                    reason TEXT DEFAULT 'forgotten_passphrase',
                    blob_count INTEGER NOT NULL DEFAULT 0,
                    backup_count INTEGER NOT NULL DEFAULT 0,
                    attachment_count INTEGER NOT NULL DEFAULT 0,
                    total_bytes INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS push_subscriptions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    endpoint TEXT NOT NULL UNIQUE,
                    p256dh TEXT NOT NULL,
                    auth TEXT NOT NULL,
                    user_agent TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    last_ok_at TEXT DEFAULT '',
                    last_error TEXT DEFAULT '',
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id)")
            # Additive: bind each subscription to the session (device sign-in) that registered it, so a signed-out or
            # revoked device stops receiving pushes and a re-login re-binds the same endpoint to the new session.
            psub_cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(push_subscriptions)").fetchall()}
            if "session_id" not in psub_cols:
                conn.execute("ALTER TABLE push_subscriptions ADD COLUMN session_id INTEGER")
            # Per-user read / dismissed state for admin_notifications (one source of truth for every device).
            conn.execute(
                """CREATE TABLE IF NOT EXISTS notification_states (
                    user_id INTEGER NOT NULL,
                    notification_id INTEGER NOT NULL,
                    read_at TEXT NOT NULL DEFAULT '',
                    dismissed_at TEXT NOT NULL DEFAULT '',
                    PRIMARY KEY (user_id, notification_id)
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS push_schedules (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    label TEXT NOT NULL,
                    body TEXT DEFAULT '',
                    category TEXT DEFAULT 'checkin',
                    hhmm TEXT NOT NULL,
                    days_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
                    tz_offset_min INTEGER NOT NULL DEFAULT 0,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    last_sent_local_date TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_push_sched_user ON push_schedules(user_id)")
            # Additive: stable per-schedule key (keeps "already sent today" across re-uploads) and an optional
            # one-off date (data-dependent pings fire only on that local date instead of repeating daily).
            ps_cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(push_schedules)").fetchall()}
            if "sched_key" not in ps_cols:
                conn.execute("ALTER TABLE push_schedules ADD COLUMN sched_key TEXT NOT NULL DEFAULT ''")
            if "on_date" not in ps_cols:
                conn.execute("ALTER TABLE push_schedules ADD COLUMN on_date TEXT NOT NULL DEFAULT ''")
            # Which client uploaded the row ('phone', 'desktop'; '' = an older client). Each source replaces only its own rows,
            # so a phone and a desktop no longer wipe each other's list (which reset "already sent today" for both).
            if "source" not in ps_cols:
                conn.execute("ALTER TABLE push_schedules ADD COLUMN source TEXT NOT NULL DEFAULT ''")
            # IANA zone name (e.g. "America/Denver"). The fixed tz_offset_min goes wrong for half the year after a daylight-saving
            # change until the phone re-uploads; with a zone name the server follows the clock changes itself.
            if "tz_name" not in ps_cols:
                conn.execute("ALTER TABLE push_schedules ADD COLUMN tz_name TEXT NOT NULL DEFAULT ''")
            if "updated_at" not in ps_cols:
                conn.execute("ALTER TABLE push_schedules ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''")
            # Rows written before keys existed get the same fallback key an older client's re-upload resolves to
            # (category|hhmm|label), so that first re-upload after a server upgrade still keeps "already sent today".
            conn.execute("UPDATE push_schedules SET sched_key = substr(category || '|' || hhmm || '|' || label, 1, 96) WHERE sched_key = ''")
            conn.execute(
                """CREATE TABLE IF NOT EXISTS push_usage_daily (
                    day TEXT NOT NULL,
                    user_id INTEGER NOT NULL,
                    pushes_sent INTEGER NOT NULL DEFAULT 0,
                    pushes_failed INTEGER NOT NULL DEFAULT 0,
                    payload_bytes INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (day, user_id)
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS bug_reports (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    username TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL DEFAULT 'mobile',
                    title TEXT NOT NULL,
                    severity TEXT NOT NULL DEFAULT 'normal',
                    category TEXT NOT NULL DEFAULT 'general',
                    steps TEXT NOT NULL DEFAULT '',
                    expected TEXT NOT NULL DEFAULT '',
                    actual TEXT NOT NULL DEFAULT '',
                    telemetry_level TEXT NOT NULL DEFAULT 'minimal',
                    telemetry_json TEXT NOT NULL DEFAULT '{}',
                    status TEXT NOT NULL DEFAULT 'open',
                    admin_notes TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
                )"""
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_bug_reports_status ON bug_reports(status)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_bug_reports_user ON bug_reports(user_id)")
            conn.execute(
                """CREATE TABLE IF NOT EXISTS roles (
                    slug TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    color TEXT NOT NULL DEFAULT '#6b7280',
                    is_system INTEGER NOT NULL DEFAULT 0,
                    permissions_json TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS ingest_tokens (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    label TEXT NOT NULL DEFAULT 'iPhone Shortcut',
                    token_hash TEXT NOT NULL UNIQUE,
                    token_prefix TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    last_used_at TEXT DEFAULT '',
                    revoked_at TEXT DEFAULT '',
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS shortcut_inbox (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    kind TEXT NOT NULL DEFAULT 'generic',
                    source TEXT NOT NULL DEFAULT 'ios_shortcut',
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_shortcut_inbox_user ON shortcut_inbox(user_id, id)")
            conn.execute(
                """CREATE TABLE IF NOT EXISTS shared_hunter_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_by_user_id INTEGER NOT NULL,
                    created_by_username TEXT NOT NULL DEFAULT '',
                    log_date TEXT NOT NULL DEFAULT '',
                    log_time TEXT NOT NULL DEFAULT '',
                    category TEXT NOT NULL DEFAULT 'crashout',
                    crashout_topic TEXT NOT NULL DEFAULT 'Other',
                    activity TEXT NOT NULL DEFAULT 'Full crash out',
                    anger_reason TEXT NOT NULL DEFAULT '',
                    quote_said TEXT NOT NULL DEFAULT '',
                    chaos_level INTEGER NOT NULL DEFAULT 7,
                    duration_mins INTEGER NOT NULL DEFAULT 0,
                    resolved INTEGER NOT NULL DEFAULT 0,
                    client_uid TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                )"""
            )
            conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_shared_hunter_uid ON shared_hunter_logs(created_by_user_id, client_uid) WHERE client_uid != ''")
            # Additive Social / Community v2 privacy columns (zero data loss)
            cp_cols = {r["name"] for r in conn.execute("PRAGMA table_info(community_profiles)").fetchall()}
            for _col_name, _col_def in (
                ("visibility_mode", "TEXT NOT NULL DEFAULT 'server'"),
                ("share_dg_bag", "INTEGER NOT NULL DEFAULT 1"),
                ("share_dg_extras", "INTEGER NOT NULL DEFAULT 1"),
                ("share_dg_rounds", "INTEGER NOT NULL DEFAULT 1"),
                ("share_dg_round_players", "INTEGER NOT NULL DEFAULT 1"),
                ("share_dg_round_detail", "INTEGER NOT NULL DEFAULT 1"),
                ("share_dg_partial_rounds", "INTEGER NOT NULL DEFAULT 1"),
                ("share_dg_courses", "INTEGER NOT NULL DEFAULT 1"),
                ("share_runs_detail", "INTEGER NOT NULL DEFAULT 1"),
                ("share_running_shoes", "INTEGER NOT NULL DEFAULT 1"),
                ("share_prs", "INTEGER NOT NULL DEFAULT 1"),
                ("share_goals_habits", "INTEGER NOT NULL DEFAULT 1"),
                ("show_on_leaderboards", "INTEGER NOT NULL DEFAULT 1"),
                ("allow_follows", "INTEGER NOT NULL DEFAULT 1"),
                ("hide_from_directory", "INTEGER NOT NULL DEFAULT 0"),
                ("allow_round_tags", "INTEGER NOT NULL DEFAULT 1"),
                ("auto_accept_round_tags", "INTEGER NOT NULL DEFAULT 1"),
                ("share_auto_publish", "INTEGER NOT NULL DEFAULT 1"),
                ("allow_kudos", "INTEGER NOT NULL DEFAULT 1"),
                ("allow_comments", "INTEGER NOT NULL DEFAULT 1"),
                ("notify_social", "INTEGER NOT NULL DEFAULT 1"),
            ):
                if _col_name not in cp_cols:
                    conn.execute(f"ALTER TABLE community_profiles ADD COLUMN {_col_name} {_col_def}")
            # Preserve existing users' shared rounds/runs when upgrading from v6.0.33 -> v6.0.34+
            _cm_row = conn.execute("SELECT value FROM server_settings WHERE key = 'comm_v2_migrated_defaults'").fetchone()
            if _cm_row is None:
                conn.execute("UPDATE community_profiles SET share_dg_rounds = 1 WHERE share_disc_golf = 1 AND share_dg_rounds = 0")
                conn.execute("UPDATE community_profiles SET share_runs_detail = 1 WHERE share_running = 1 AND share_runs_detail = 0")
                conn.execute("UPDATE community_profiles SET share_auto_publish = 1 WHERE is_public = 1 AND share_auto_publish = 0")
                conn.execute("INSERT OR REPLACE INTO server_settings (key, value) VALUES ('comm_v2_migrated_defaults', '1')")
            _cm3_row = conn.execute("SELECT value FROM server_settings WHERE key = 'comm_v3_default_dg_run_social'").fetchone()
            if _cm3_row is None:
                # Seed default social profiles (Disc Golf & Running ON) for approved accounts missing a row
                conn.execute(
                    """INSERT OR IGNORE INTO community_profiles (
                           user_id, display_name, is_public, visibility_mode,
                           share_disc_golf, share_dg_rounds, share_running, share_runs_detail,
                           show_on_leaderboards, share_auto_publish, updated_at
                       )
                       SELECT id, username, 1, 'server', 1, 1, 1, 1, 1, 1, datetime('now')
                       FROM users WHERE status = 'approved'"""
                )
                # Turn on Disc Golf & Running social by default for untouched profiles (never overrides explicit Private/Hidden choices)
                conn.execute(
                    """UPDATE community_profiles
                       SET is_public = 1, share_disc_golf = 1, share_dg_rounds = 1,
                           share_running = 1, share_runs_detail = 1,
                           show_on_leaderboards = 1, share_auto_publish = 1
                       WHERE visibility_mode != 'private' AND hide_from_directory = 0
                         AND is_public = 0 AND share_disc_golf = 0 AND share_running = 0"""
                )
                conn.execute("INSERT OR REPLACE INTO server_settings (key, value) VALUES ('comm_v3_default_dg_run_social', '1')")
            _cm4_row = conn.execute("SELECT value FROM server_settings WHERE key = 'comm_v4_fix_old_ddl_defaults'").fetchone()
            if _cm4_row is None:
                # Repair any accounts created after v3 on legacy DBs whose ALTER TABLE column defaults were still 0
                conn.execute(
                    """INSERT OR IGNORE INTO community_profiles (
                           user_id, display_name, is_public, visibility_mode,
                           share_disc_golf, share_dg_rounds, share_running, share_runs_detail,
                           show_on_leaderboards, share_auto_publish, updated_at
                       )
                       SELECT id, username, 1, 'server', 1, 1, 1, 1, 1, 1, datetime('now')
                       FROM users WHERE status = 'approved'"""
                )
                conn.execute(
                    """UPDATE community_profiles
                       SET is_public = 1, share_disc_golf = 1, share_dg_rounds = 1,
                           share_running = 1, share_runs_detail = 1,
                           show_on_leaderboards = 1, share_auto_publish = 1
                       WHERE visibility_mode != 'private' AND hide_from_directory = 0
                         AND COALESCE(summary_json, '{}') IN ('', '{}')
                         AND share_disc_golf = 0 AND share_running = 0"""
                )
                conn.execute("INSERT OR REPLACE INTO server_settings (key, value) VALUES ('comm_v4_fix_old_ddl_defaults', '1')")
            _cm5_row = conn.execute("SELECT value FROM server_settings WHERE key = 'comm_v5_auto_optin_all'").fetchone()
            if _cm5_row is None:
                # Social is opt-OUT: every sharing option starts ON for everyone, including existing profiles.
                # All privacy toggles remain; this runs once, so anything a person turns off afterwards sticks.
                conn.execute(
                    """INSERT OR IGNORE INTO community_profiles (user_id, display_name, updated_at)
                       SELECT id, username, datetime('now') FROM users WHERE status = 'approved'"""
                )
                conn.execute(
                    """UPDATE community_profiles SET
                           is_public = 1, visibility_mode = 'server', hide_from_directory = 0,
                           share_disc_golf = 1, share_running = 1, share_wellness = 1,
                           share_dg_bag = 1, share_dg_extras = 1, share_dg_rounds = 1,
                           share_dg_round_players = 1, share_dg_round_detail = 1, share_dg_courses = 1,
                           share_runs_detail = 1, share_running_shoes = 1, share_prs = 1, share_goals_habits = 1,
                           show_on_leaderboards = 1, allow_follows = 1, allow_round_tags = 1, share_auto_publish = 1"""
                )
                conn.execute("INSERT OR REPLACE INTO server_settings (key, value) VALUES ('comm_v5_auto_optin_all', '1')")
            if conn.execute("SELECT value FROM server_settings WHERE key = 'comm_v6_auto_accept_tags'").fetchone() is None:
                # Rounds friends tag you on are added to your rounds automatically (opt-out). Runs once, so a later opt-out sticks.
                conn.execute("UPDATE community_profiles SET auto_accept_round_tags = 1")
                conn.execute("INSERT OR REPLACE INTO server_settings (key, value) VALUES ('comm_v6_auto_accept_tags', '1')")
            if conn.execute("SELECT value FROM server_settings WHERE key = 'comm_v7_round_detail_all'").fetchone() is None:
                # Friends open each other's rounds with the full scorecard + GPS map by default. Overrides every existing
                # profile once (including earlier opt-outs); runs once, so anything a person turns off afterwards sticks.
                conn.execute(
                    """INSERT OR IGNORE INTO community_profiles (user_id, display_name, updated_at)
                       SELECT id, username, datetime('now') FROM users WHERE status = 'approved'"""
                )
                conn.execute(
                    """UPDATE community_profiles SET
                           share_disc_golf = 1, share_dg_rounds = 1, share_dg_round_players = 1, share_dg_round_detail = 1"""
                )
                conn.execute("INSERT OR REPLACE INTO server_settings (key, value) VALUES ('comm_v7_round_detail_all', '1')")
            # Safe migrations for shared_round_tags admin auto-confirm & client sync tracking
            srt_cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(shared_round_tags)").fetchall()}
            if "approved_by_admin" not in srt_cols:
                conn.execute("ALTER TABLE shared_round_tags ADD COLUMN approved_by_admin INTEGER NOT NULL DEFAULT 0")
            if "client_synced_at" not in srt_cols:
                conn.execute("ALTER TABLE shared_round_tags ADD COLUMN client_synced_at TEXT")
            # Collab rooms: per-hole par overrides that only the room owner may set (additive)
            dcr_cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(dg_collab_rooms)").fetchall()}
            if "par_overrides_json" not in dcr_cols:
                conn.execute("ALTER TABLE dg_collab_rooms ADD COLUMN par_overrides_json TEXT NOT NULL DEFAULT '{}'")
            conn.execute(
                """CREATE TABLE IF NOT EXISTS community_follows (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    follower_id INTEGER NOT NULL,
                    followee_id INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'accepted',
                    created_at TEXT NOT NULL,
                    UNIQUE(follower_id, followee_id),
                    FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY (followee_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS community_reactions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    target_user_id INTEGER NOT NULL,
                    item_key TEXT NOT NULL,
                    actor_user_id INTEGER NOT NULL,
                    emoji TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    UNIQUE(target_user_id, item_key, actor_user_id, emoji),
                    FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS community_comments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    target_user_id INTEGER NOT NULL,
                    item_key TEXT NOT NULL,
                    author_user_id INTEGER NOT NULL,
                    body TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_comm_rx_item ON community_reactions(target_user_id, item_key)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_comm_cm_item ON community_comments(target_user_id, item_key, created_at)")
            # Unclaimed "dummy" player placeholders — strictly separate from `users` (cannot log in or hold keys)
            conn.execute(
                """CREATE TABLE IF NOT EXISTS dummy_players (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    canonical_name TEXT NOT NULL UNIQUE,
                    display_name TEXT NOT NULL,
                    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    avatar_emoji TEXT NOT NULL DEFAULT '👻',
                    aliases_json TEXT NOT NULL DEFAULT '[]',
                    created_by_user_id INTEGER,
                    claimed_user_id INTEGER,
                    summary_json TEXT NOT NULL DEFAULT '{}',
                    notes TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
                    FOREIGN KEY (claimed_user_id) REFERENCES users(id) ON DELETE SET NULL
                )"""
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_dummy_players_claimed ON dummy_players(claimed_user_id)")
            conn.execute(
                """CREATE TABLE IF NOT EXISTS dummy_round_tags (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    from_user_id INTEGER NOT NULL,
                    from_username TEXT NOT NULL DEFAULT '',
                    dummy_player_id INTEGER NOT NULL,
                    course_name TEXT NOT NULL,
                    layout TEXT NOT NULL DEFAULT 'Main 18',
                    date TEXT NOT NULL,
                    holes_count INTEGER NOT NULL DEFAULT 18,
                    course_par INTEGER NOT NULL DEFAULT 54,
                    hole_pars TEXT NOT NULL DEFAULT '',
                    active_pins_json TEXT NOT NULL DEFAULT '{}',
                    weather TEXT NOT NULL DEFAULT '',
                    wind TEXT NOT NULL DEFAULT '',
                    notes TEXT NOT NULL DEFAULT '',
                    scores_json TEXT NOT NULL DEFAULT '[]',
                    shot_log_json TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (from_user_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY (dummy_player_id) REFERENCES dummy_players(id) ON DELETE CASCADE
                )"""
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_dummy_round_tags_dp ON dummy_round_tags(dummy_player_id)")
            ts_seed = now_iso()
            for rdef in DEFAULT_SYSTEM_ROLES:
                conn.execute(
                    """INSERT OR IGNORE INTO roles (slug, name, color, is_system, permissions_json, created_at, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?)""",
                    (rdef["slug"], rdef["name"], rdef["color"], rdef["is_system"], json.dumps(rdef["permissions"]), ts_seed, ts_seed),
                )
            try:
                # Collapse any bloated duplicate easter_egg notifications so at most 1 latest row exists per user
                conn.execute(
                    """DELETE FROM admin_notifications
                       WHERE category = 'easter_egg'
                         AND id NOT IN (
                             SELECT MAX(id) FROM admin_notifications
                             WHERE category = 'easter_egg'
                             GROUP BY COALESCE(target_user_id, -1)
                         )"""
                )
            except Exception:
                pass
            try:
                _aic_row = conn.execute("SELECT value FROM server_settings WHERE key = 'auto_import_starter_courses'").fetchone()
                if _aic_row is None or str(_aic_row["value"]).strip().lower() not in ("0", "false", "no", "off"):
                    from .starter_courses import seed_starter_community_courses
                    seed_starter_community_courses(conn, ts_seed)
            except Exception:
                pass
        finally:
            conn.close()

    def is_ip_banned(self, conn: sqlite3.Connection, ip_address: str) -> dict[str, Any] | None:
        ip = (ip_address or "").strip()
        if not ip:
            return None
        row = conn.execute("SELECT * FROM ip_bans WHERE ip_address = ? LIMIT 1", (ip,)).fetchone()
        return dict(row) if row else None

    def list_ip_bans(self, conn: sqlite3.Connection) -> list[dict[str, Any]]:
        rows = conn.execute("SELECT * FROM ip_bans ORDER BY id DESC").fetchall()
        return [dict(r) for r in rows]

    def ban_ip(self, conn: sqlite3.Connection, ip_address: str, reason: str = "", actor_id: int | None = None) -> dict[str, Any]:
        ip = (ip_address or "").strip()[:64]
        if not ip:
            raise ValueError("IP address is required.")
        ts = now_iso()
        conn.execute(
            """INSERT INTO ip_bans (ip_address, reason, banned_by, created_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(ip_address) DO UPDATE SET reason = excluded.reason, banned_by = excluded.banned_by, created_at = excluded.created_at""",
            (ip, (reason or "").strip()[:160], actor_id, ts),
        )
        self.log_event(conn, "admin_ip_ban", actor_id, None, f"{ip} {reason[:60]}")
        row = conn.execute("SELECT * FROM ip_bans WHERE ip_address = ?", (ip,)).fetchone()
        return dict(row) if row else {}

    def unban_ip(self, conn: sqlite3.Connection, ban_id: int) -> bool:
        rc = conn.execute("DELETE FROM ip_bans WHERE id = ?", (int(ban_id),))
        return int(rc.rowcount or 0) > 0

    def get_notif_settings(self, conn: sqlite3.Connection) -> dict[str, bool]:
        defaults = {
            "notif_on_pending_user": True,
            "notif_on_login_abuse": True,
            "notif_on_flood_ban": True,
            "notif_on_quota_warn": True,
            "notif_on_probe_spike": True,
            "notif_on_backup": False,
            "notif_on_mobile_toggle": True,
        }
        rows = conn.execute("SELECT key, value FROM server_settings WHERE key LIKE 'notif_on_%'").fetchall()
        out = dict(defaults)
        for r in rows:
            if r[0] in out:
                out[r[0]] = str(r[1]).lower() in ("1", "true", "yes", "on")
        return out

    def update_notif_settings(self, conn: sqlite3.Connection, patch: dict[str, Any]) -> dict[str, bool]:
        allowed = {
            "notif_on_pending_user", "notif_on_login_abuse", "notif_on_flood_ban",
            "notif_on_quota_warn", "notif_on_probe_spike", "notif_on_backup", "notif_on_mobile_toggle",
        }
        for k, v in (patch or {}).items():
            if k in allowed:
                val = "1" if bool(v) else "0"
                conn.execute(
                    """INSERT INTO server_settings (key, value) VALUES (?, ?)
                       ON CONFLICT(key) DO UPDATE SET value = excluded.value""",
                    (k, val),
                )
        return self.get_notif_settings(conn)

    def get_push_limits(self, conn: sqlite3.Connection) -> dict[str, Any]:
        defaults = {
            "push_scheduler_enabled": True,
            "push_max_schedules_per_user": 20,
            "push_max_per_user_day": 40,
            "push_max_global_day": 500,
            "push_max_payload_bytes": 512,
        }
        rows = conn.execute("SELECT key, value FROM server_settings WHERE key LIKE 'push_%'").fetchall()
        out: dict[str, Any] = dict(defaults)
        for r in rows:
            k, v = r[0], str(r[1])
            if k == "push_scheduler_enabled":
                out[k] = v.lower() in ("1", "true", "yes", "on")
            elif k in out:
                try:
                    out[k] = int(v)
                except Exception:
                    pass
        return out

    def update_push_limits(self, conn: sqlite3.Connection, patch: dict[str, Any]) -> dict[str, Any]:
        bounds = {
            "push_max_schedules_per_user": (0, 200),
            "push_max_per_user_day": (0, 500),
            "push_max_global_day": (0, 10000),
            "push_max_payload_bytes": (128, 3500),
        }
        for k, v in (patch or {}).items():
            if k == "push_scheduler_enabled":
                conn.execute(
                    """INSERT INTO server_settings (key, value) VALUES (?, ?)
                       ON CONFLICT(key) DO UPDATE SET value = excluded.value""",
                    (k, "1" if bool(v) else "0"),
                )
            elif k in bounds:
                lo, hi = bounds[k]
                iv = max(lo, min(hi, int(v)))
                conn.execute(
                    """INSERT INTO server_settings (key, value) VALUES (?, ?)
                       ON CONFLICT(key) DO UPDATE SET value = excluded.value""",
                    (k, str(iv)),
                )
        return self.get_push_limits(conn)

    def record_push_usage(
        self,
        conn: sqlite3.Connection,
        user_id: int,
        sent: int = 0,
        failed: int = 0,
        payload_bytes: int = 0,
        day_utc: str | None = None,
    ) -> None:
        if not sent and not failed:
            return
        d = day_utc or now_iso()[:10]
        conn.execute(
            """INSERT INTO push_usage_daily (day, user_id, pushes_sent, pushes_failed, payload_bytes)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(day, user_id) DO UPDATE SET
                   pushes_sent = pushes_sent + excluded.pushes_sent,
                   pushes_failed = pushes_failed + excluded.pushes_failed,
                   payload_bytes = payload_bytes + excluded.payload_bytes""",
            (d, int(user_id), int(sent), int(failed), int(payload_bytes)),
        )

    def get_push_usage_today_map(self, conn: sqlite3.Connection, day_utc: str | None = None) -> dict[int, int]:
        d = day_utc or now_iso()[:10]
        rows = conn.execute("SELECT user_id, pushes_sent FROM push_usage_daily WHERE day = ?", (d,)).fetchall()
        return {int(r[0]): int(r[1] or 0) for r in rows}

    def get_push_usage_summary(self, conn: sqlite3.Connection) -> dict[str, Any]:
        today_s = now_iso()[:10]
        cut30 = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=30)).date().isoformat()
        t_row = conn.execute(
            "SELECT COALESCE(SUM(pushes_sent),0), COALESCE(SUM(pushes_failed),0), COALESCE(SUM(payload_bytes),0) FROM push_usage_daily WHERE day = ?",
            (today_s,),
        ).fetchone()
        m_row = conn.execute(
            "SELECT COALESCE(SUM(pushes_sent),0), COALESCE(SUM(pushes_failed),0), COALESCE(SUM(payload_bytes),0) FROM push_usage_daily WHERE day >= ?",
            (cut30,),
        ).fetchone()
        a_row = conn.execute(
            "SELECT COALESCE(SUM(pushes_sent),0), COALESCE(SUM(pushes_failed),0), COALESCE(SUM(payload_bytes),0) FROM push_usage_daily"
        ).fetchone()
        tot_sched = int(conn.execute("SELECT COUNT(*) FROM push_schedules WHERE enabled = 1").fetchone()[0] or 0)
        tot_subs = int(conn.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0] or 0)
        per_user = [
            dict(r)
            for r in conn.execute(
                """SELECT u.id AS user_id, u.username,
                          (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = u.id) AS devices,
                          (SELECT COUNT(*) FROM push_schedules sc WHERE sc.user_id = u.id AND sc.enabled = 1) AS schedules,
                          COALESCE((SELECT pushes_sent FROM push_usage_daily ud WHERE ud.user_id = u.id AND ud.day = ?), 0) AS sent_today,
                          COALESCE((SELECT SUM(pushes_sent) FROM push_usage_daily ud WHERE ud.user_id = u.id AND ud.day >= ?), 0) AS sent_30d,
                          COALESCE((SELECT SUM(payload_bytes) FROM push_usage_daily ud WHERE ud.user_id = u.id AND ud.day >= ?), 0) AS bytes_30d
                   FROM users u
                   WHERE u.status = 'approved'
                   ORDER BY sent_30d DESC, schedules DESC, u.username ASC""",
                (today_s, cut30, cut30),
            ).fetchall()
        ]
        return {
            "today": {"sent": int(t_row[0]), "failed": int(t_row[1]), "bytes": int(t_row[2])},
            "last_30d": {"sent": int(m_row[0]), "failed": int(m_row[1]), "bytes": int(m_row[2])},
            "all_time": {"sent": int(a_row[0]), "failed": int(a_row[1]), "bytes": int(a_row[2])},
            "active_schedules": tot_sched,
            "active_devices": tot_subs,
            "per_user": per_user,
            "limits": self.get_push_limits(conn),
        }

    def list_push_schedules(self, conn: sqlite3.Connection, user_id: int) -> list[dict[str, Any]]:
        rows = conn.execute(
            "SELECT id, label, body, category, hhmm, days_json, tz_offset_min, enabled, last_sent_local_date, sched_key, on_date, source, updated_at, tz_name FROM push_schedules WHERE user_id = ? ORDER BY hhmm ASC, id ASC",
            (int(user_id),),
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            try:
                d["days"] = json.loads(d.pop("days_json", "[]") or "[]")
            except Exception:
                d["days"] = [0, 1, 2, 3, 4, 5, 6]
            d["enabled"] = bool(d.get("enabled", 1))
            out.append(d)
        return out

    @staticmethod
    def _clean_sched_date(raw: Any) -> str:
        s = str(raw or "").strip()[:10]
        if len(s) != 10:
            return ""
        try:
            return dt.date.fromisoformat(s).isoformat()
        except ValueError:
            return ""

    @staticmethod
    def _clean_tz_name(raw: Any) -> str:
        """A valid IANA zone name or '' (never trust the client: unknown names fall back to the numeric offset)."""
        name = str(raw or "").strip()[:64]
        if not name or not re.fullmatch(r"[A-Za-z0-9_+\-]+(?:/[A-Za-z0-9_+\-]+){0,2}", name):
            return ""
        try:
            from zoneinfo import ZoneInfo
            ZoneInfo(name)
        except Exception:
            return ""
        return name

    @staticmethod
    def _clean_sched_source(raw: Any) -> str:
        return re.sub(r"[^a-z0-9_-]", "", str(raw or "").strip().lower())[:16]

    def clear_push_schedules(self, conn: sqlite3.Connection, user_id: int, source: str = "") -> int:
        """Remove a user's schedules: one source (plus legacy rows) when ``source`` is given, otherwise all of them."""
        src = self._clean_sched_source(source)
        if src:
            rc = conn.execute("DELETE FROM push_schedules WHERE user_id = ? AND source IN (?, '')", (int(user_id), src))
        else:
            rc = conn.execute("DELETE FROM push_schedules WHERE user_id = ?", (int(user_id),))
        return int(rc.rowcount or 0)

    def replace_push_schedules(self, conn: sqlite3.Connection, user_id: int, items: list[dict[str, Any]], source: str = "") -> list[dict[str, Any]]:
        """Replace ONE source's schedule list atomically (a user can have a phone list and a desktop list).

        A re-upload must never make a ping fire twice: each item has a stable key (client ``key`` or
        ``category|hhmm|label``) and rows whose key + one-off date are unchanged keep ``last_sent_local_date``.
        """
        limits = self.get_push_limits(conn)
        max_sc = int(limits.get("push_max_schedules_per_user") or 20)
        max_b = int(limits.get("push_max_payload_bytes") or 512)
        if len(items) > max_sc:
            raise ValueError(f"Too many reminder schedules ({len(items)}). Server limit is {max_sc} per user.")
        ts = now_iso()
        prepared: list[tuple[Any, ...]] = []
        seen_ids: set[tuple[str, str]] = set()
        for raw in items:
            if not isinstance(raw, dict):
                continue
            hhmm = str(raw.get("hhmm") or "").strip()[:5]
            if len(hhmm) != 5 or hhmm[2] != ":":
                continue
            label = str(raw.get("label") or "LifeLedger Reminder").strip()[:80]
            body = str(raw.get("body") or "Tap to open LifeLedger.").strip()[:180]
            # Enforce payload byte ceiling
            est_len = len((label + body).encode("utf-8"))
            if est_len > max_b:
                body = body[:max(0, max_b - len(label.encode("utf-8")) - 16)]
            cat = str(raw.get("category") or "checkin").strip()[:24]
            days = raw.get("days") if isinstance(raw.get("days"), list) else [0, 1, 2, 3, 4, 5, 6]
            clean_days = sorted({int(x) for x in days if str(x).isdigit() and 0 <= int(x) <= 6}) or [0, 1, 2, 3, 4, 5, 6]
            try:
                tz_off = max(-840, min(840, int(raw.get("tz_offset_min") or 0)))
            except (TypeError, ValueError):
                tz_off = 0
            en = 1 if raw.get("enabled", True) else 0
            tz_name = self._clean_tz_name(raw.get("tz_name"))
            on_date = self._clean_sched_date(raw.get("on_date"))
            skey = str(raw.get("key") or "").strip()[:96] or f"{cat}|{hhmm}|{label}"[:96]
            ident = (skey, on_date)
            if ident in seen_ids:
                continue
            seen_ids.add(ident)
            prepared.append((label, body, cat, hhmm, json.dumps(clean_days), tz_off, en, skey, on_date, tz_name))
        src = self._clean_sched_source(source)
        conn.execute("BEGIN IMMEDIATE")
        try:
            # A source-aware client also supersedes this user's legacy ('') rows: they were written by an older build
            # of a client that now identifies itself, and would otherwise linger as ghost pings forever.
            scope = (src, "") if src else ("",)
            marks = ",".join("?" * len(scope))
            prev = {
                (str(r["sched_key"] or ""), str(r["on_date"] or "")): str(r["last_sent_local_date"] or "")
                for r in conn.execute(
                    f"SELECT sched_key, on_date, last_sent_local_date FROM push_schedules WHERE user_id = ? AND source IN ({marks})",
                    (int(user_id), *scope),
                ).fetchall()
            }
            conn.execute(f"DELETE FROM push_schedules WHERE user_id = ? AND source IN ({marks})", (int(user_id), *scope))
            for label, body, cat, hhmm, days_json, tz_off, en, skey, on_date, tz_name in prepared:
                conn.execute(
                    """INSERT INTO push_schedules (user_id, label, body, category, hhmm, days_json, tz_offset_min, enabled, last_sent_local_date, created_at, sched_key, on_date, source, updated_at, tz_name)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (int(user_id), label, body, cat, hhmm, days_json, tz_off, en, prev.get((skey, on_date), ""), ts, skey, on_date, src, ts, tz_name),
                )
            conn.execute("COMMIT")
        except Exception:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            raise
        return self.list_push_schedules(conn, user_id)

    def create_notification(
        self,
        conn: sqlite3.Connection,
        title: str,
        message: str,
        severity: str = "info",
        category: str = "announcement",
        audience: str = "all",
        target_user_id: int | None = None,
        created_by: int | None = None,
        expires_hours: int = 168,
        replace_existing_for_user: bool = False,
        skip_push: bool = False,
    ) -> dict[str, Any]:
        t = str(title or "").strip()[:120]
        msg = str(message or "").strip()[:600]
        if not t or not msg:
            raise ValueError("Title and message are required.")
        sev = severity if severity in ("info", "warn", "security", "critical") else ("critical" if severity == "danger" else "info")
        cat = str(category or "announcement").strip()[:32]
        aud = str(audience or "all").strip().lower()
        if aud not in ("all", "admins", "user"):
            aud = "all"
        if aud == "user" and target_user_id is None:
            raise ValueError("target_user_id is required when audience is 'user'.")
        ts = now_iso()
        exp = ""
        if expires_hours and int(expires_hours) > 0:
            exp = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=min(8760, int(expires_hours)))).isoformat(timespec="seconds")
        reuse_id = 0
        if replace_existing_for_user and aud == "user" and target_user_id is not None:
            # Update the existing row in place instead of delete + insert: the notification keeps ONE id, so every
            # device's read/dismiss state stays attached to it. A changed notice is unread again for the user.
            same = conn.execute(
                "SELECT id FROM admin_notifications WHERE category = ? AND audience = 'user' AND target_user_id = ? ORDER BY id DESC",
                (cat, int(target_user_id)),
            ).fetchall()
            if same:
                reuse_id = int(same[0]["id"])
                for extra in same[1:]:
                    conn.execute("DELETE FROM admin_notifications WHERE id = ?", (int(extra["id"]),))
                conn.execute(
                    """UPDATE admin_notifications SET severity = ?, title = ?, message = ?, created_by = ?, created_at = ?, expires_at = ?
                       WHERE id = ?""",
                    (sev, t, msg, created_by, ts, exp, reuse_id),
                )
                conn.execute("DELETE FROM notification_states WHERE notification_id = ?", (reuse_id,))
        if reuse_id:
            new_id = reuse_id
        else:
            cur = conn.execute(
                """INSERT INTO admin_notifications (severity, category, title, message, audience, target_user_id, created_by, created_at, expires_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (sev, cat, t, msg, aud, int(target_user_id) if target_user_id is not None else None, created_by, ts, exp),
            )
            new_id = int(cur.lastrowid)
        # Keep table bounded so spam can never bloat SQLite
        conn.execute(
            "DELETE FROM admin_notifications WHERE id NOT IN (SELECT id FROM admin_notifications ORDER BY id DESC LIMIT 200)"
        )
        conn.execute("DELETE FROM notification_states WHERE notification_id NOT IN (SELECT id FROM admin_notifications)")
        row = conn.execute("SELECT * FROM admin_notifications WHERE id = ?", (new_id,)).fetchone()
        created = dict(row) if row else {}
        if not skip_push:
            cb = getattr(self, "on_notification_created", None)
            if cb and created:
                try:
                    cb(created)
                except Exception:
                    pass
        return created

    def clear_user_notifications_by_category(self, conn: sqlite3.Connection, user_id: int, category: str) -> int:
        cat = str(category or "").strip()[:32]
        if not cat:
            return 0
        rc = conn.execute(
            "DELETE FROM admin_notifications WHERE category = ? AND audience = 'user' AND target_user_id = ?",
            (cat, int(user_id)),
        )
        return int(rc.rowcount or 0)

    def _visible_notifications(self, conn: sqlite3.Connection, user_id: int, role: str, limit: int = 100) -> list[dict[str, Any]]:
        """Every non-expired notification this user may see, newest first, with their own read/dismissed state."""
        now_s = now_iso()
        aud_sql = "audience IN ('all', 'admins')" if role == "admin" else "audience = 'all'"
        rows = conn.execute(
            f"""SELECT n.id, n.severity, n.category, n.title, n.message, n.audience, n.created_at, n.expires_at,
                       COALESCE(st.read_at, '') AS read_at, COALESCE(st.dismissed_at, '') AS dismissed_at
                FROM admin_notifications n
                LEFT JOIN notification_states st ON st.notification_id = n.id AND st.user_id = ?
                WHERE (n.expires_at = '' OR n.expires_at > ?)
                  AND ({aud_sql.replace('audience', 'n.audience')} OR (n.audience = 'user' AND n.target_user_id = ?))
                ORDER BY n.created_at DESC, n.id DESC LIMIT ?""",
            (int(user_id), now_s, int(user_id), max(1, min(200, int(limit)))),
        ).fetchall()
        return [dict(r) for r in rows]

    @staticmethod
    def _notif_key(d: dict[str, Any]) -> tuple[str, str, str]:
        return (str(d.get("category") or ""), str(d.get("title") or ""), str(d.get("message") or ""))

    def list_notifications_for_user(self, conn: sqlite3.Connection, user_id: int, role: str, limit: int = 30) -> list[dict[str, Any]]:
        """Notifications the user has not dismissed, de-duplicated, each with ``read`` (this user's own state)."""
        out: list[dict[str, Any]] = []
        seen_keys: set[tuple[str, str, str]] = set()
        for d in self._visible_notifications(conn, user_id, role):
            if d.get("dismissed_at"):
                continue
            key = self._notif_key(d)
            # Collapse identical repeated alerts so a burst can never spam the client backlog
            if key in seen_keys:
                continue
            seen_keys.add(key)
            d["read"] = bool(d.get("read_at"))
            out.append(d)
        return out[: max(1, min(100, int(limit)))]

    def count_unread_notifications(self, conn: sqlite3.Connection, user_id: int, role: str) -> int:
        return sum(1 for d in self.list_notifications_for_user(conn, user_id, role, limit=100) if not d.get("read"))

    def mark_notifications(
        self, conn: sqlite3.Connection, user_id: int, role: str, action: str, ids: list[Any] | None = None, all_: bool = False
    ) -> int:
        """Mark notifications read or dismissed for ONE user. ``ids`` also covers identical duplicates of those ids.

        Returns how many notifications were changed. Never touches other users' state or the notification itself.
        """
        if action not in ("read", "dismiss"):
            raise ValueError("action must be 'read' or 'dismiss'")
        visible = self._visible_notifications(conn, user_id, role)
        if all_:
            targets = visible
        else:
            want: set[int] = set()
            for x in ids or []:
                try:
                    want.add(int(x))
                except (TypeError, ValueError):
                    continue
            keys = {self._notif_key(d) for d in visible if int(d["id"]) in want}
            targets = [d for d in visible if int(d["id"]) in want or self._notif_key(d) in keys]
        ts = now_iso()
        n = 0
        for d in targets:
            nid = int(d["id"])
            if action == "read":
                if d.get("read_at") or d.get("dismissed_at"):
                    continue
                conn.execute(
                    """INSERT INTO notification_states (user_id, notification_id, read_at) VALUES (?, ?, ?)
                       ON CONFLICT(user_id, notification_id) DO UPDATE SET read_at = excluded.read_at WHERE read_at = ''""",
                    (int(user_id), nid, ts),
                )
            else:
                if d.get("dismissed_at"):
                    continue
                conn.execute(
                    """INSERT INTO notification_states (user_id, notification_id, read_at, dismissed_at) VALUES (?, ?, ?, ?)
                       ON CONFLICT(user_id, notification_id) DO UPDATE SET
                           dismissed_at = excluded.dismissed_at,
                           read_at = CASE WHEN read_at = '' THEN excluded.read_at ELSE read_at END""",
                    (int(user_id), nid, ts, ts),
                )
            n += 1
        return n

    def list_all_notifications_admin(self, conn: sqlite3.Connection, limit: int = 50) -> list[dict[str, Any]]:
        rows = conn.execute(
            "SELECT * FROM admin_notifications ORDER BY id DESC LIMIT ?",
            (max(1, min(200, int(limit))),),
        ).fetchall()
        return [dict(r) for r in rows]

    def delete_notification(self, conn: sqlite3.Connection, notif_id: int) -> bool:
        rc = conn.execute("DELETE FROM admin_notifications WHERE id = ?", (int(notif_id),))
        return int(rc.rowcount or 0) > 0

    def record_security_event(
        self,
        conn: sqlite3.Connection,
        event_type: str,
        severity: str = "warn",
        ip_address: str = "",
        path: str = "",
        method: str = "",
        status_code: int = 0,
        detail: str = "",
    ) -> None:
        sev = severity if severity in ("info", "warn", "security", "critical") else "warn"
        conn.execute(
            """INSERT INTO security_events (event_type, severity, ip_address, path, method, status_code, detail, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                str(event_type or "event")[:40],
                sev,
                str(ip_address or "")[:64],
                str(path or "")[:160],
                str(method or "")[:12],
                int(status_code or 0),
                str(detail or "")[:240],
                now_iso(),
            ),
        )
        # Keep bounded at 1000 rows so attack floods can never bloat SQLite disk usage
        conn.execute(
            "DELETE FROM security_events WHERE id NOT IN (SELECT id FROM security_events ORDER BY id DESC LIMIT 1000)"
        )

    def list_security_events(self, conn: sqlite3.Connection, limit: int = 120) -> list[dict[str, Any]]:
        rows = conn.execute(
            "SELECT * FROM security_events ORDER BY id DESC LIMIT ?",
            (max(1, min(500, int(limit))),),
        ).fetchall()
        return [dict(r) for r in rows]

    def clear_security_events(self, conn: sqlite3.Connection) -> None:
        conn.execute("DELETE FROM security_events")

    def security_summary_24h(self, conn: sqlite3.Connection) -> dict[str, int]:
        cut = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=24)).isoformat(timespec="seconds")
        rows = conn.execute(
            "SELECT event_type, COUNT(*) AS cnt FROM security_events WHERE created_at >= ? GROUP BY event_type",
            (cut,),
        ).fetchall()
        by_type = {r["event_type"]: int(r["cnt"]) for r in rows}
        failed_logins = int(conn.execute("SELECT COUNT(*) FROM audit_log WHERE event = 'login_failed' AND created_at >= ?", (cut,)).fetchone()[0])
        return {
            "total_events_24h": sum(by_type.values()),
            "failed_logins_24h": failed_logins + by_type.get("login_fail", 0),
            "brute_force_24h": by_type.get("brute_force", 0),
            "flood_blocks_24h": by_type.get("flood_block", 0),
            "rate_limited_24h": by_type.get("rate_limited", 0),
            "traversal_24h": by_type.get("traversal", 0),
            "banned_ip_hits_24h": by_type.get("banned_ip", 0),
            "bad_payload_24h": by_type.get("bad_payload", 0),
        }

    # --- Custom Roles & Granular RBAC ---

    # --- iOS Shortcuts / Webhook Ingest Queue (Temporary, Purged on Client Import) ---

    def create_ingest_token(self, conn: sqlite3.Connection, user_id: int, label: str = "iPhone Shortcut") -> dict[str, Any]:
        lbl = str(label or "iPhone Shortcut").strip()[:60] or "iPhone Shortcut"
        raw = "llsc_" + secrets.token_urlsafe(24)
        th = hash_token(raw)
        pref = raw[:12]
        ts = now_iso()
        cur = conn.execute(
            """INSERT INTO ingest_tokens (user_id, label, token_hash, token_prefix, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            (int(user_id), lbl, th, pref, ts),
        )
        self.log_event(conn, "ingest_token_created", int(user_id), int(user_id), lbl)
        return {"id": int(cur.lastrowid), "label": lbl, "token": raw, "token_prefix": pref, "created_at": ts}

    def list_ingest_tokens(self, conn: sqlite3.Connection, user_id: int) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT id, label, token_prefix, created_at, last_used_at, revoked_at
               FROM ingest_tokens WHERE user_id = ? AND revoked_at = '' ORDER BY id DESC""",
            (int(user_id),),
        ).fetchall()
        return [dict(r) for r in rows]

    def revoke_ingest_token(self, conn: sqlite3.Connection, user_id: int, token_id: int) -> bool:
        rc = conn.execute(
            "UPDATE ingest_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at = ''",
            (now_iso(), int(token_id), int(user_id)),
        )
        return int(rc.rowcount or 0) > 0

    def verify_ingest_token(self, conn: sqlite3.Connection, raw_token: str) -> int | None:
        raw = str(raw_token or "").strip()
        if not raw.startswith("llsc_") or len(raw) < 20:
            return None
        row = conn.execute(
            """SELECT it.id, it.user_id FROM ingest_tokens it
               JOIN users u ON u.id = it.user_id
               WHERE it.token_hash = ? AND it.revoked_at = '' AND u.status = 'approved' AND u.is_banned = 0""",
            (hash_token(raw),),
        ).fetchone()
        if not row:
            return None
        conn.execute("UPDATE ingest_tokens SET last_used_at = ? WHERE id = ?", (now_iso(), int(row["id"])))
        return int(row["user_id"])

    def enqueue_shortcut_items(self, conn: sqlite3.Connection, user_id: int, kind: str, items: list[dict[str, Any]], source: str = "ios_shortcut") -> list[int]:
        allowed_kinds = {"health", "transaction", "balance", "medication", "reminder", "note", "shift", "gig", "workout", "run", "generic"}
        k = str(kind or "generic").strip().lower()
        if k not in allowed_kinds:
            k = "generic"
        src = str(source or "ios_shortcut").strip()[:40] or "ios_shortcut"
        ts = now_iso()
        ids: list[int] = []
        for obj in items[:50]:
            if not isinstance(obj, dict):
                continue
            item_k = str(obj.get("kind") or k).strip().lower()
            if item_k not in allowed_kinds:
                item_k = k
            raw_json = json.dumps(obj)
            if len(raw_json.encode("utf-8")) > 32768:
                raise ValueError("Single Shortcut item exceeds 32 KB limit.")
            cur = conn.execute(
                "INSERT INTO shortcut_inbox (user_id, kind, source, payload_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (int(user_id), item_k, src, raw_json, ts),
            )
            ids.append(int(cur.lastrowid))
        # Cap inbox at 500 items per user (prune oldest)
        conn.execute(
            """DELETE FROM shortcut_inbox WHERE user_id = ? AND id NOT IN (
                   SELECT id FROM shortcut_inbox WHERE user_id = ? ORDER BY id DESC LIMIT 500
               )""",
            (int(user_id), int(user_id)),
        )
        return ids

    def list_shortcut_inbox(self, conn: sqlite3.Connection, user_id: int, limit: int = 200) -> list[dict[str, Any]]:
        rows = conn.execute(
            "SELECT id, kind, source, payload_json, created_at FROM shortcut_inbox WHERE user_id = ? ORDER BY id ASC LIMIT ?",
            (int(user_id), max(1, min(500, int(limit)))),
        ).fetchall()
        out = []
        for r in rows:
            try:
                pl = json.loads(r["payload_json"] or "{}")
            except Exception:
                pl = {}
            out.append({"id": int(r["id"]), "kind": r["kind"], "source": r["source"], "payload": pl, "created_at": r["created_at"]})
        return out

    def ack_shortcut_inbox(self, conn: sqlite3.Connection, user_id: int, item_ids: list[int] | None = None) -> int:
        if item_ids is None:
            rc = conn.execute("DELETE FROM shortcut_inbox WHERE user_id = ?", (int(user_id),))
            return int(rc.rowcount or 0)
        clean = [int(i) for i in item_ids if str(i).isdigit()]
        if not clean:
            return 0
        ph = ",".join("?" for _ in clean)
        rc = conn.execute(f"DELETE FROM shortcut_inbox WHERE user_id = ? AND id IN ({ph})", [int(user_id), *clean])
        return int(rc.rowcount or 0)

    def _normalize_role_slug(self, raw: str) -> str:
        import re as _re
        slug = _re.sub(r"[^a-z0-9_-]+", "_", str(raw or "").strip().lower()).strip("_-")
        if len(slug) < 2 or len(slug) > 32:
            raise ValueError("Role key/slug must be 2–32 chars (letters, numbers, _ or -).")
        return slug

    def _row_to_role(self, row: sqlite3.Row) -> dict[str, Any]:
        slug = str(row["slug"])
        if slug == "admin":
            perms = list(ALL_PERMISSION_KEYS)
        else:
            try:
                raw_p = json.loads(row["permissions_json"] or "[]")
                perms = [str(p) for p in raw_p if str(p) in ALL_PERMISSION_SET] if isinstance(raw_p, list) else []
            except Exception:
                perms = []
        return {
            "slug": slug,
            "name": str(row["name"] or slug),
            "color": str(row["color"] or "#6b7280"),
            "is_system": bool(row["is_system"]),
            "permissions": perms,
            "is_staff": len(perms) > 0,
            "created_at": str(row["created_at"] or ""),
            "updated_at": str(row["updated_at"] or ""),
        }

    def list_roles(self, conn: sqlite3.Connection) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT r.*,
                      (SELECT COUNT(*) FROM users u WHERE LOWER(u.role) = LOWER(r.slug)) AS user_count
               FROM roles r
               ORDER BY CASE r.slug WHEN 'admin' THEN 0 WHEN 'mod' THEN 1 WHEN 'user' THEN 2 ELSE 3 END, r.name ASC"""
        ).fetchall()
        out = []
        for r in rows:
            d = self._row_to_role(r)
            d["user_count"] = int(r["user_count"] or 0)
            out.append(d)
        return out

    def get_role(self, conn: sqlite3.Connection, slug: str) -> dict[str, Any] | None:
        s = str(slug or "").strip().lower()
        row = conn.execute("SELECT * FROM roles WHERE LOWER(slug) = ?", (s,)).fetchone()
        return self._row_to_role(row) if row else None

    def get_user_effective_role(self, conn: sqlite3.Connection, role_slug: str) -> dict[str, Any]:
        s = str(role_slug or "user").strip().lower()
        if s == "admin":
            r = self.get_role(conn, "admin")
            return {
                "role": "admin",
                "role_name": (r["name"] if r else "Admin"),
                "role_color": (r["color"] if r else "#4f8cff"),
                "permissions": list(ALL_PERMISSION_KEYS),
                "is_staff": True,
                "is_full_admin": True,
            }
        r = self.get_role(conn, s)
        if not r:
            return {
                "role": s or "user",
                "role_name": "User",
                "role_color": "#6b7280",
                "permissions": [],
                "is_staff": False,
                "is_full_admin": False,
            }
        return {
            "role": r["slug"],
            "role_name": r["name"],
            "role_color": r["color"],
            "permissions": list(r["permissions"]),
            "is_staff": len(r["permissions"]) > 0,
            "is_full_admin": False,
        }

    def create_role(self, conn: sqlite3.Connection, payload: dict[str, Any], actor_id: int | None = None, actor_role: str = "admin") -> dict[str, Any]:
        name = str(payload.get("name") or "").strip()[:40]
        if len(name) < 2:
            raise ValueError("Role name must be at least 2 characters.")
        raw_slug = str(payload.get("slug") or name).strip()
        slug = self._normalize_role_slug(raw_slug)
        if conn.execute("SELECT 1 FROM roles WHERE LOWER(slug) = ?", (slug,)).fetchone():
            raise ValueError(f"Role '{slug}' already exists.")
        color = str(payload.get("color") or "#8b5cf6").strip()[:16]
        if not color.startswith("#") or len(color) not in (4, 7):
            color = "#8b5cf6"
        raw_perms = payload.get("permissions")
        if not isinstance(raw_perms, list):
            raise ValueError("permissions must be a list.")
        perms = sorted({str(p) for p in raw_perms if str(p) in ALL_PERMISSION_SET})
        if actor_role != "admin" and "manage_roles" in perms:
            raise ValueError("Only full Admins can create roles with 'manage_roles' permission.")
        ts = now_iso()
        conn.execute(
            """INSERT INTO roles (slug, name, color, is_system, permissions_json, created_at, updated_at)
               VALUES (?, ?, ?, 0, ?, ?, ?)""",
            (slug, name, color, json.dumps(perms), ts, ts),
        )
        self.log_event(conn, "admin_role_created", actor_id, None, f"{slug} ({len(perms)} perms)")
        return self.get_role(conn, slug) or {}

    def update_role(self, conn: sqlite3.Connection, slug: str, payload: dict[str, Any], actor_id: int | None = None, actor_role: str = "admin") -> dict[str, Any]:
        s = str(slug or "").strip().lower()
        row = conn.execute("SELECT * FROM roles WHERE LOWER(slug) = ?", (s,)).fetchone()
        if not row:
            raise ValueError("Role not found.")
        if s == "admin":
            raise ValueError("The built-in Admin role always has full permissions and cannot be modified.")
        name = str(payload.get("name") if "name" in payload else row["name"]).strip()[:40]
        if len(name) < 2:
            raise ValueError("Role name must be at least 2 characters.")
        color = str(payload.get("color") if "color" in payload else row["color"]).strip()[:16]
        if not color.startswith("#") or len(color) not in (4, 7):
            color = str(row["color"] or "#6b7280")
        if "permissions" in payload:
            raw_perms = payload.get("permissions")
            if not isinstance(raw_perms, list):
                raise ValueError("permissions must be a list.")
            perms = sorted({str(p) for p in raw_perms if str(p) in ALL_PERMISSION_SET})
            if s == "user" and perms:
                raise ValueError("The base 'user' role cannot be granted admin permissions. Create a custom role instead.")
            if actor_role != "admin" and "manage_roles" in perms:
                raise ValueError("Only full Admins can grant 'manage_roles' permission.")
        else:
            perms = self._row_to_role(row)["permissions"]
        conn.execute(
            "UPDATE roles SET name = ?, color = ?, permissions_json = ?, updated_at = ? WHERE LOWER(slug) = ?",
            (name, color, json.dumps(perms), now_iso(), s),
        )
        self.log_event(conn, "admin_role_updated", actor_id, None, f"{s} ({len(perms)} perms)")
        return self.get_role(conn, s) or {}

    def delete_role(self, conn: sqlite3.Connection, slug: str, actor_id: int | None = None, actor_role: str = "admin") -> dict[str, Any]:
        s = str(slug or "").strip().lower()
        row = conn.execute("SELECT * FROM roles WHERE LOWER(slug) = ?", (s,)).fetchone()
        if not row:
            raise ValueError("Role not found.")
        if bool(row["is_system"]):
            raise ValueError("Built-in system roles (admin, mod, user) cannot be deleted.")
        try:
            r_perms = json.loads(row["permissions_json"] or "[]")
        except Exception:
            r_perms = []
        if str(actor_role or "user").lower() != "admin" and "manage_roles" in r_perms:
            raise ValueError("Only full Admins can delete roles that hold manage_roles permission.")
        reassigned = int(conn.execute("UPDATE users SET role = 'user' WHERE LOWER(role) = ?", (s,)).rowcount or 0)
        conn.execute("DELETE FROM roles WHERE LOWER(slug) = ?", (s,))
        self.log_event(conn, "admin_role_deleted", actor_id, None, f"{s} (reassigned={reassigned})")
        return {"ok": True, "deleted": s, "reassigned_users": reassigned}

    def set_user_role(self, conn: sqlite3.Connection, user_id: int, new_role: str, actor_id: int | None = None, actor_role: str = "admin") -> dict[str, Any]:
        uid = int(user_id)
        cur = conn.execute("SELECT id, username, role FROM users WHERE id = ?", (uid,)).fetchone()
        if not cur:
            raise ValueError("User not found.")
        old_role = str(cur["role"] or "user").lower()
        target_role = str(new_role or "user").strip().lower()
        r_obj = self.get_role(conn, target_role)
        if not r_obj:
            raise ValueError(f"Unknown role '{target_role}'.")
        if actor_role != "admin":
            if old_role == "admin" or target_role == "admin":
                raise ValueError("Only full Admins can promote to or modify Admin accounts.")
            if "manage_roles" in r_obj.get("permissions", []):
                raise ValueError("Only full Admins can assign roles with 'manage_roles'.")
        if old_role == "admin" and target_role != "admin":
            if uid == actor_id:
                raise ValueError("You cannot remove your own Admin role.")
            adm_cnt = int(conn.execute("SELECT COUNT(*) FROM users WHERE LOWER(role) = 'admin' AND status = 'approved'").fetchone()[0])
            if adm_cnt <= 1:
                raise ValueError("Cannot demote the last approved Admin account.")
        conn.execute("UPDATE users SET role = ? WHERE id = ?", (target_role, uid))
        self.log_event(conn, "admin_user_role", actor_id, uid, f"{cur['username']}: {old_role} -> {target_role}")
        eff = self.get_user_effective_role(conn, target_role)
        return {"ok": True, "user_id": uid, "username": cur["username"], **eff}

    def get_user_permissions(self, conn: sqlite3.Connection, user_id: int) -> dict[str, Any]:
        row = conn.execute(
            "SELECT id, username, role, status, can_sync, can_mobile, can_backup, can_shared_plaid, can_hunter_sync, is_banned, ban_reason, banned_at, last_ip FROM users WHERE id = ?",
            (int(user_id),),
        ).fetchone()
        if not row:
            return {}
        d = dict(row)
        for k in ("can_sync", "can_mobile", "can_backup", "can_shared_plaid", "can_hunter_sync", "is_banned"):
            d[k] = bool(d.get(k))
        d.update(self.get_user_effective_role(conn, str(d.get("role") or "user")))
        return d

    def update_user_permissions(self, conn: sqlite3.Connection, user_id: int, updates: dict[str, Any], actor_id: int | None = None, actor_role: str = "admin") -> dict[str, Any]:
        cur = conn.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone()
        if not cur:
            raise ValueError("User not found.")
        old_role = str(cur["role"] or "user").lower()
        role = str(updates.get("role") or old_role).strip().lower()
        if role != old_role:
            self.set_user_role(conn, int(user_id), role, actor_id=actor_id, actor_role=actor_role)
        elif old_role == "admin" and actor_role != "admin":
            raise ValueError("Only full Admins can modify Admin accounts.")
        def _bf(key: str, default_val: int = 1) -> int:
            if key not in updates:
                val = cur[key] if key in cur.keys() else None
                return int(val if val is not None else default_val)
            return 1 if updates[key] in (True, 1, "1", "true", "on") else 0
        cs, cm, cb, cp = _bf("can_sync", 1), _bf("can_mobile", 1), _bf("can_backup", 1), _bf("can_shared_plaid", 0)
        ch = _bf("can_hunter_sync", 0)
        conn.execute(
            "UPDATE users SET can_sync = ?, can_mobile = ?, can_backup = ?, can_shared_plaid = ?, can_hunter_sync = ? WHERE id = ?",
            (cs, cm, cb, cp, ch, int(user_id)),
        )
        self.log_event(conn, "admin_user_perms", actor_id, int(user_id), f"role={role} sync={cs} mobile={cm} backup={cb} shared_plaid={cp} hunter_sync={ch}")
        return self.get_user_permissions(conn, int(user_id))

    def is_hunter_sync_allowed(self, conn: sqlite3.Connection, user_id: int) -> bool:
        row = conn.execute("SELECT can_hunter_sync FROM users WHERE id = ?", (int(user_id),)).fetchone()
        return bool(row and int(row["can_hunter_sync"] or 0) == 1)

    def list_shared_hunter_logs(self, conn: sqlite3.Connection, limit: int = 200) -> dict[str, Any]:
        lim = max(1, min(500, int(limit or 200)))
        rows = conn.execute(
            "SELECT * FROM shared_hunter_logs ORDER BY log_date DESC, id DESC LIMIT ?",
            (lim,),
        ).fetchall()
        logs = [dict(r) for r in rows]
        by_topic: dict[str, int] = {}
        by_user: dict[str, int] = {}
        unresolved = 0
        for r in logs:
            if int(r.get("resolved") or 0) != 1:
                unresolved += 1
            tp = str(r.get("crashout_topic") or "Other").strip() or "Other"
            by_topic[tp] = by_topic.get(tp, 0) + 1
            un = str(r.get("created_by_username") or "member").strip() or "member"
            by_user[un] = by_user.get(un, 0) + 1
        top_topic = max(by_topic.items(), key=lambda x: x[1])[0] if by_topic else ""
        return {
            "logs": logs,
            "summary": {
                "total": len(logs),
                "unresolved": unresolved,
                "top_topic": top_topic,
                "by_topic": by_topic,
                "by_user": by_user,
            },
        }

    def add_shared_hunter_log(self, conn: sqlite3.Connection, user_id: int, username: str, data: dict[str, Any]) -> dict[str, Any]:
        client_uid = str(data.get("client_uid") or "").strip()[:80]
        if client_uid:
            existing = conn.execute(
                "SELECT * FROM shared_hunter_logs WHERE created_by_user_id = ? AND client_uid = ?",
                (int(user_id), client_uid),
            ).fetchone()
            if existing:
                return dict(existing)
        tp = str(data.get("crashout_topic") or "Other").strip()[:60] or "Other"
        rsn = str(data.get("anger_reason") or "").strip()[:300]
        act = str(data.get("activity") or (f"Crash Out ({tp}): {rsn}" if rsn else f"Crash Out ({tp})")).strip()[:240]
        cat = str(data.get("category") or "crashout").strip()[:30] or "crashout"
        quote = str(data.get("quote_said") or "").strip()[:240]
        ldate = str(data.get("log_date") or data.get("date") or now_iso()[:10]).strip()[:10]
        ltime = str(data.get("log_time") or data.get("time") or "").strip()[:8]
        chaos = max(1, min(10, int(data.get("chaos_level") or data.get("anger_intensity") or 7)))
        dur = max(0, min(1440, int(data.get("duration_mins") or 0)))
        resolved = 1 if data.get("resolved") in (True, 1, "1", "true") else 0
        ts = now_iso()
        cur = conn.execute(
            """INSERT INTO shared_hunter_logs
               (created_by_user_id, created_by_username, log_date, log_time, category, crashout_topic, activity, anger_reason, quote_said, chaos_level, duration_mins, resolved, client_uid, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (int(user_id), str(username or "")[:64], ldate, ltime, cat, tp, act, rsn, quote, chaos, dur, resolved, client_uid, ts),
        )
        row = conn.execute("SELECT * FROM shared_hunter_logs WHERE id = ?", (int(cur.lastrowid),)).fetchone()
        return dict(row) if row else {}

    def toggle_shared_hunter_resolved(self, conn: sqlite3.Connection, log_id: int, resolved: bool | None = None) -> dict[str, Any] | None:
        cur = conn.execute("SELECT * FROM shared_hunter_logs WHERE id = ?", (int(log_id),)).fetchone()
        if not cur:
            return None
        new_r = (0 if int(cur["resolved"] or 0) == 1 else 1) if resolved is None else (1 if resolved else 0)
        conn.execute("UPDATE shared_hunter_logs SET resolved = ? WHERE id = ?", (new_r, int(log_id)))
        row = conn.execute("SELECT * FROM shared_hunter_logs WHERE id = ?", (int(log_id),)).fetchone()
        return dict(row) if row else None

    def delete_shared_hunter_log(self, conn: sqlite3.Connection, log_id: int) -> bool:
        cur = conn.execute("DELETE FROM shared_hunter_logs WHERE id = ?", (int(log_id),))
        return cur.rowcount > 0

    def is_audit_log_enabled(self, conn: sqlite3.Connection) -> bool:
        row = conn.execute("SELECT value FROM server_settings WHERE key = 'audit_log_enabled'").fetchone()
        if row is None:
            return True
        return str(row["value"]).strip().lower() not in ("0", "false", "no", "off")

    def set_audit_log_enabled(self, conn: sqlite3.Connection, enabled: bool) -> bool:
        val = bool(enabled)
        conn.execute(
            "INSERT INTO server_settings (key, value) VALUES ('audit_log_enabled', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            ("1" if val else "0",),
        )
        return val

    def clear_audit_log(self, conn: sqlite3.Connection) -> int:
        cur = conn.execute("DELETE FROM audit_log")
        return int(cur.rowcount or 0)

    def log_event(self, conn: sqlite3.Connection, event: str, actor_user_id: int | None = None, target_user_id: int | None = None, detail: str = "", force: bool = False) -> None:
        # Strictly metadata only — never log plaintext payloads, passphrases, or tokens.
        if not force and not self.is_audit_log_enabled(conn):
            return
        conn.execute(
            "INSERT INTO audit_log (event, actor_user_id, target_user_id, detail, created_at) VALUES (?, ?, ?, ?, ?)",
            (event, actor_user_id, target_user_id, (detail or "")[:160], now_iso()),
        )

    def create_admin_cli(self, username: str, password: str) -> dict[str, Any]:
        conn = self.connect()
        try:
            salt, h, iters = hash_password(password)
            ts = now_iso()
            conn.execute("BEGIN IMMEDIATE")
            existing = conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone()
            if existing:
                conn.execute(
                    "UPDATE users SET password_salt=?, password_hash=?, password_iters=?, role='admin', status='approved', approved_at=? WHERE id=?",
                    (salt, h, iters, ts, existing["id"]),
                )
                uid = int(existing["id"])
                self.log_event(conn, "cli_promote_admin", None, uid, username)
            else:
                cur = conn.execute(
                    """INSERT INTO users (username, password_salt, password_hash, password_iters, role, status, quota_bytes, created_at, approved_at)
                    VALUES (?, ?, ?, ?, 'admin', 'approved', ?, ?, ?)""",
                    (username, salt, h, iters, self.default_quota_bytes, ts, ts),
                )
                uid = int(cur.lastrowid)
                self.log_event(conn, "cli_create_admin", None, uid, username)
            conn.execute("COMMIT")
            return {"id": uid, "username": username, "role": "admin", "status": "approved"}
        except Exception:
            conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()

    def get_settings(self, conn: sqlite3.Connection | None = None) -> dict[str, Any]:
        own = conn is None
        c = self.connect() if own else conn
        try:
            rows = {r["key"]: r["value"] for r in c.execute("SELECT key, value FROM server_settings").fetchall()}
            def _gi(k: str, default: int, lo: int, hi: int) -> int:
                try:
                    return max(lo, min(hi, int(rows.get(k, default))))
                except (TypeError, ValueError):
                    return default
            def _gb(k: str, default: bool = False) -> bool:
                if k not in rows:
                    return default
                return str(rows.get(k, "")).strip().lower() in ("1", "true", "yes", "on")
            return {
                "default_quota_mb": _gi("default_quota_mb", max(50, round(self.default_quota_bytes / (1024 * 1024))), 50, MAX_QUOTA_MB),
                "max_revisions": _gi("max_revisions", self.max_revisions, 1, 200),
                "max_backups_per_user": _gi("max_backups_per_user", DEFAULT_MAX_BACKUPS, 0, 10),
                "max_upload_mb": _gi("max_upload_mb", DEFAULT_MAX_UPLOAD_MB, 10, 4096),
                "max_users": _gi("max_users", 10, 0, 10000),
                "public_signup_enabled": _gb("public_signup_enabled", False),
                "community_enabled": _gb("community_enabled", False),
                "community_auto_approve_tags": _gb("community_auto_approve_tags", False),
                "auto_import_starter_courses": _gb("auto_import_starter_courses", True),
                "auto_sync_courses": _gb("auto_sync_courses", True),
                "course_move_alerts": _gb("course_move_alerts", True),
                "audit_log_enabled": _gb("audit_log_enabled", True),
                "auto_update_main_enabled": _gb("auto_update_main_enabled", False),
                "dev_auto_update_beta_enabled": _gb("dev_auto_update_beta_enabled", False),
                "dev_auto_update_alpha_enabled": _gb("dev_auto_update_alpha_enabled", False),
                "dev_auto_restart_after_update": _gb("dev_auto_restart_after_update", False),
                "update_restart_prompt_dismissed": _gb("update_restart_prompt_dismissed", False),
                "dev_repo_archive_enabled": _gb("dev_repo_archive_enabled", False),
                "dev_repo_archive_auto_daily": _gb("dev_repo_archive_auto_daily", True),
                "dev_repo_archive_target": str(rows.get("dev_repo_archive_target", "both") or "both").strip().lower()
                if str(rows.get("dev_repo_archive_target", "both") or "both").strip().lower() in ("server", "app", "both")
                else "both",
                "dev_repo_archive_keep": _gi("dev_repo_archive_keep", 5, 1, 500),
                "dev_repo_archive_keep_all": _gb("dev_repo_archive_keep_all", False),
                "dev_repo_archive_max_mb": _gi("dev_repo_archive_max_mb", 0, 0, 102400),
            }
        finally:
            if own:
                c.close()

    def get_mobile_force_reload(self, conn: sqlite3.Connection | None = None) -> dict[str, str]:
        own = conn is None
        c = self.connect() if own else conn
        try:
            rows = {
                r["key"]: str(r["value"] or "")
                for r in c.execute(
                    "SELECT key, value FROM server_settings WHERE key IN ('pwa_force_reload_token', 'pwa_force_reload_at')"
                ).fetchall()
            }
            return {
                "token": rows.get("pwa_force_reload_token", ""),
                "at": rows.get("pwa_force_reload_at", ""),
            }
        finally:
            if own:
                c.close()

    def set_mobile_force_reload(self, conn: sqlite3.Connection) -> dict[str, str]:
        import secrets as _secrets
        import time as _time
        tok = f"{int(_time.time())}-{_secrets.token_hex(4)}"
        at = now_iso()
        conn.execute(
            "INSERT INTO server_settings (key, value) VALUES ('pwa_force_reload_token', ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (tok,),
        )
        conn.execute(
            "INSERT INTO server_settings (key, value) VALUES ('pwa_force_reload_at', ?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (at,),
        )
        conn.commit()
        return {"token": tok, "at": at}

    def update_settings(
        self,
        conn: sqlite3.Connection,
        updates: dict[str, Any],
        apply_quota_to_users: bool = False,
    ) -> dict[str, Any]:
        cur = self.get_settings(conn)
        bounds = {
            "default_quota_mb": (50, MAX_QUOTA_MB),
            "max_revisions": (1, 200),
            "max_backups_per_user": (0, 10),
            "max_upload_mb": (10, 4096),
            "max_users": (0, 10000),
        }
        for key, (lo, hi) in bounds.items():
            if key in updates and updates[key] not in (None, ""):
                val = int(updates[key])
                if val < lo or val > hi:
                    raise ValueError(f"{key} must be between {lo} and {hi}.")
                cur[key] = val
                conn.execute(
                    "INSERT INTO server_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (key, str(val)),
                )
        if "public_signup_enabled" in updates:
            pb = bool(updates["public_signup_enabled"] in (True, 1, "1", "true", "on"))
            cur["public_signup_enabled"] = pb
            conn.execute(
                "INSERT INTO server_settings (key, value) VALUES ('public_signup_enabled', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                ("1" if pb else "0",),
            )
        for bk in (
            "community_enabled",
            "community_auto_approve_tags",
            "auto_import_starter_courses",
            "auto_sync_courses",
            "course_move_alerts",
            "audit_log_enabled",
            "auto_update_main_enabled",
            "dev_auto_update_beta_enabled",
            "dev_auto_update_alpha_enabled",
            "dev_auto_restart_after_update",
            "update_restart_prompt_dismissed",
            "dev_repo_archive_enabled",
            "dev_repo_archive_auto_daily",
            "dev_repo_archive_keep_all",
        ):
            if bk in updates:
                bv = bool(updates[bk] in (True, 1, "1", "true", "on"))
                cur[bk] = bv
                conn.execute(
                    "INSERT INTO server_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (bk, "1" if bv else "0"),
                )
        if "dev_repo_archive_target" in updates:
            rt = str(updates["dev_repo_archive_target"] or "both").strip().lower()
            if rt in ("server", "app", "both"):
                cur["dev_repo_archive_target"] = rt
                conn.execute(
                    "INSERT INTO server_settings (key, value) VALUES ('dev_repo_archive_target', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (rt,),
                )
        if "dev_repo_archive_keep" in updates:
            try:
                rk = max(1, min(500, int(updates["dev_repo_archive_keep"])))
                cur["dev_repo_archive_keep"] = rk
                conn.execute(
                    "INSERT INTO server_settings (key, value) VALUES ('dev_repo_archive_keep', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (str(rk),),
                )
            except (TypeError, ValueError):
                pass
        if "dev_repo_archive_max_mb" in updates:
            try:
                rmb = max(0, min(102400, int(updates["dev_repo_archive_max_mb"])))
                cur["dev_repo_archive_max_mb"] = rmb
                conn.execute(
                    "INSERT INTO server_settings (key, value) VALUES ('dev_repo_archive_max_mb', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (str(rmb),),
                )
            except (TypeError, ValueError):
                pass
        if cur.get("auto_import_starter_courses", True):
            try:
                from .starter_courses import seed_starter_community_courses
                seed_starter_community_courses(conn, now_iso())
            except Exception:
                pass
        pruned_revs = self.prune_all_revisions(conn, cur["max_revisions"])
        updated_users = 0
        if apply_quota_to_users:
            rc = conn.execute("UPDATE users SET quota_bytes = ?", (cur["default_quota_mb"] * 1024 * 1024,))
            updated_users = int(rc.rowcount or 0)
        return {**cur, "pruned_revisions": pruned_revs, "updated_users": updated_users}

    def get_mail_proxy_override(self, conn: sqlite3.Connection | None = None) -> bool | None:
        """Return live admin dashboard override for Mobile Mail Relay, or None to fall back to .env."""
        own = conn is None
        c = self.connect() if own else conn
        try:
            row = c.execute("SELECT value FROM server_settings WHERE key = 'mail_proxy_enabled'").fetchone()
            if not row:
                return None
            return str(row["value"]).strip().lower() in ("1", "true", "yes", "on")
        finally:
            if own:
                c.close()

    def set_mail_proxy_enabled(self, enabled: bool, conn: sqlite3.Connection | None = None, actor_id: int | None = None) -> bool:
        own = conn is None
        c = self.connect() if own else conn
        try:
            val = "1" if enabled else "0"
            c.execute(
                "INSERT INTO server_settings (key, value) VALUES ('mail_proxy_enabled', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (val,),
            )
            self.log_event(c, "admin_mail_proxy_toggle", actor_id, None, "enabled" if enabled else "disabled")
            return bool(enabled)
        finally:
            if own:
                c.close()

    def get_teller_proxy_override(self, conn: sqlite3.Connection | None = None) -> dict[str, Any] | None:
        """Return live admin dashboard override for Teller.io proxy, or None to fall back to .env."""
        own = conn is None
        c = self.connect() if own else conn
        try:
            row = c.execute("SELECT value FROM server_settings WHERE key = 'teller_proxy_config_json'").fetchone()
            if not row or not row["value"]:
                return None
            data = json.loads(str(row["value"]))
            return data if isinstance(data, dict) else None
        except Exception:
            return None
        finally:
            if own:
                c.close()

    def set_teller_proxy_config(self, cfg: dict[str, Any], conn: sqlite3.Connection | None = None, actor_id: int | None = None) -> dict[str, Any]:
        own = conn is None
        c = self.connect() if own else conn
        try:
            cur = self.get_teller_proxy_override(conn=c) or {}
            enabled = bool(cfg["enabled"]) if "enabled" in cfg else bool(cur.get("enabled", False))
            env = str(cfg.get("env", cur.get("env", "development")) or "development").strip().lower()
            if env not in ("sandbox", "development", "production"):
                env = "development"
            out = {
                "enabled": enabled,
                "app_id": str(cfg.get("app_id", cur.get("app_id", "")) or "").strip(),
                "env": env,
                "cert_path": str(cfg.get("cert_path", cur.get("cert_path", "")) or "").strip().strip('"').strip("'"),
                "key_path": str(cfg.get("key_path", cur.get("key_path", "")) or "").strip().strip('"').strip("'"),
                "require_auth": bool(cfg["require_auth"]) if "require_auth" in cfg else bool(cur.get("require_auth", True)),
            }
            c.execute(
                "INSERT INTO server_settings (key, value) VALUES ('teller_proxy_config_json', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (json.dumps(out),),
            )
            self.log_event(c, "admin_teller_proxy_update", actor_id, None, f"enabled={int(enabled)} env={env}")
            if own:
                c.commit()
            return out
        finally:
            if own:
                c.close()

    def get_plaid_proxy_override(self, conn: sqlite3.Connection | None = None) -> dict[str, Any] | None:
        """Return live admin dashboard override for Plaid proxy, or None to fall back to .env."""
        own = conn is None
        c = self.connect() if own else conn
        try:
            row = c.execute("SELECT value FROM server_settings WHERE key = 'plaid_proxy_config_json'").fetchone()
            if not row or not row["value"]:
                return None
            data = json.loads(str(row["value"]))
            return data if isinstance(data, dict) else None
        except Exception:
            return None
        finally:
            if own:
                c.close()

    def set_plaid_proxy_config(self, cfg: dict[str, Any], conn: sqlite3.Connection | None = None, actor_id: int | None = None) -> dict[str, Any]:
        own = conn is None
        c = self.connect() if own else conn
        try:
            cur = self.get_plaid_proxy_override(conn=c) or {}
            enabled = bool(cfg["enabled"]) if "enabled" in cfg else bool(cur.get("enabled", False))
            env = str(cfg.get("env", cur.get("env", "production")) or "production").strip().lower()
            if env not in ("sandbox", "development", "production"):
                env = "production"
            new_secret = str(cfg.get("secret") or "").strip()
            out = {
                "enabled": enabled,
                "client_id": str(cfg.get("client_id", cur.get("client_id", "")) or "").strip(),
                "secret": new_secret if new_secret else str(cur.get("secret") or "").strip(),
                "env": env,
                "require_auth": bool(cfg["require_auth"]) if "require_auth" in cfg else bool(cur.get("require_auth", True)),
                "allow_user_keys": bool(cfg["allow_user_keys"]) if "allow_user_keys" in cfg else bool(cur.get("allow_user_keys", True)),
                "share_host_globally": bool(cfg["share_host_globally"]) if "share_host_globally" in cfg else bool(cur.get("share_host_globally", False)),
            }
            c.execute(
                "INSERT INTO server_settings (key, value) VALUES ('plaid_proxy_config_json', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (json.dumps(out),),
            )
            self.log_event(c, "admin_plaid_proxy_update", actor_id, None, f"enabled={int(enabled)} env={env}")
            if own:
                c.commit()
            return out
        finally:
            if own:
                c.close()

    def get_price_proxy_override(self, conn: sqlite3.Connection | None = None) -> dict[str, Any] | None:
        """Live Admin Console override for the Shopping price-lookup relay, or None to fall back to .env."""
        own = conn is None
        c = self.connect() if own else conn
        try:
            row = c.execute("SELECT value FROM server_settings WHERE key = 'price_proxy_config_json'").fetchone()
            if not row or not row["value"]:
                return None
            data = json.loads(str(row["value"]))
            return data if isinstance(data, dict) else None
        except Exception:
            return None
        finally:
            if own:
                c.close()

    def set_price_proxy_config(self, cfg: dict[str, Any], conn: sqlite3.Connection | None = None, actor_id: int | None = None) -> dict[str, Any]:
        own = conn is None
        c = self.connect() if own else conn
        try:
            cur = self.get_price_proxy_override(conn=c) or {}
            new_secret = str(cfg.get("kroger_client_secret") or "").strip()
            out = {
                "kroger_enabled": bool(cfg["kroger_enabled"]) if "kroger_enabled" in cfg else bool(cur.get("kroger_enabled", True)),
                "kroger_client_id": str(cfg.get("kroger_client_id", cur.get("kroger_client_id", "")) or "").strip()[:120],
                # a blank secret keeps the stored one; it is never sent back to any client
                "kroger_client_secret": (new_secret if new_secret else str(cur.get("kroger_client_secret") or "").strip())[:200],
                "openprices_enabled": bool(cfg["openprices_enabled"]) if "openprices_enabled" in cfg else bool(cur.get("openprices_enabled", False)),
            }
            c.execute(
                "INSERT INTO server_settings (key, value) VALUES ('price_proxy_config_json', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (json.dumps(out),),
            )
            self.log_event(c, "admin_price_proxy_update", actor_id, None, f"kroger={int(out['kroger_enabled'])} openprices={int(out['openprices_enabled'])}")
            if own:
                c.commit()
            return out
        finally:
            if own:
                c.close()

    def is_mobile_blocked(self, conn: sqlite3.Connection | None = None) -> bool:
        own = conn is None
        c = self.connect() if own else conn
        try:
            row = c.execute("SELECT value FROM server_settings WHERE key = 'mobile_access_blocked'").fetchone()
            return bool(row and str(row["value"]).strip().lower() in ("1", "true", "yes", "on"))
        finally:
            if own:
                c.close()

    def set_mobile_blocked(self, blocked: bool, conn: sqlite3.Connection | None = None) -> bool:
        own = conn is None
        c = self.connect() if own else conn
        try:
            val = "1" if blocked else "0"
            c.execute(
                "INSERT INTO server_settings (key, value) VALUES ('mobile_access_blocked', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (val,),
            )
            self.log_event(c, "terminal_mobile_access", None, None, "blocked" if blocked else "allowed")
            return bool(blocked)
        finally:
            if own:
                c.close()

    def get_auto_backup_settings(self, conn: sqlite3.Connection | None = None) -> dict[str, Any]:
        own = conn is None
        c = self.connect() if own else conn
        try:
            rows = {r["key"]: r["value"] for r in c.execute("SELECT key, value FROM server_settings").fetchall()}
            def _gi(k: str, default: int, lo: int, hi: int) -> int:
                try:
                    return max(lo, min(hi, int(rows.get(k, default))))
                except (TypeError, ValueError):
                    return default
            return {
                "enabled": str(rows.get("auto_backup_enabled", "1")).strip().lower() in ("1", "true", "yes", "on"),
                "interval_hours": _gi("auto_backup_interval_hours", 24, 1, 720),
                "keep_count": _gi("auto_backup_keep_count", 7, 1, 90),
                "last_backup_at": str(rows.get("auto_backup_last_at", "")),
                "last_backup_file": str(rows.get("auto_backup_last_file", "")),
                "last_backup_status": str(rows.get("auto_backup_last_status", "")),
            }
        finally:
            if own:
                c.close()

    def update_auto_backup_settings(self, conn: sqlite3.Connection, updates: dict[str, Any]) -> dict[str, Any]:
        if "enabled" in updates:
            val = "1" if updates["enabled"] in (True, 1, "1", "true", "yes", "on") else "0"
            conn.execute(
                "INSERT INTO server_settings (key, value) VALUES ('auto_backup_enabled', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (val,),
            )
        for key, db_key, lo, hi in (
            ("interval_hours", "auto_backup_interval_hours", 1, 720),
            ("keep_count", "auto_backup_keep_count", 1, 90),
        ):
            if key in updates and updates[key] not in (None, ""):
                iv = int(updates[key])
                if iv < lo or iv > hi:
                    raise ValueError(f"{key} must be between {lo} and {hi}.")
                conn.execute(
                    "INSERT INTO server_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (db_key, str(iv)),
                )
        return self.get_auto_backup_settings(conn)

    def record_auto_backup_result(self, conn: sqlite3.Connection, filename: str, status: str) -> None:
        ts = now_iso()
        for k, v in (
            ("auto_backup_last_at", ts),
            ("auto_backup_last_file", filename),
            ("auto_backup_last_status", status[:200]),
        ):
            conn.execute(
                "INSERT INTO server_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (k, str(v)),
            )

    def list_server_backups(self) -> list[dict[str, Any]]:
        bdir = self.data_dir / "backups"
        if not bdir.is_dir():
            return []
        files = sorted(bdir.glob("*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
        out: list[dict[str, Any]] = []
        for p in files:
            try:
                st = p.stat()
                kind = "auto" if "-auto-" in p.name else ("manual" if "manual" in p.name else "pre-update")
                out.append({
                    "filename": p.name,
                    "size_bytes": int(st.st_size),
                    "created_at": dt.datetime.fromtimestamp(st.st_mtime, tz=dt.timezone.utc).isoformat(timespec="seconds"),
                    "kind": kind,
                })
            except OSError:
                continue
        return out

    def run_server_backup(self, reason: str = "auto", keep_count: int = 7) -> str:
        import re as _re
        if not self.db_path.is_file():
            return ""
        bdir = self.data_dir / "backups"
        bdir.mkdir(parents=True, exist_ok=True)
        safe_reason = _re.sub(r"[^a-z0-9-]+", "-", reason.lower()).strip("-") or "auto"
        stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d-%H%M%S")
        fname = f"sync-server-{safe_reason}-{stamp}.db"
        dest_path = bdir / fname
        src = self.connect()
        dst = sqlite3.connect(str(dest_path))
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        if safe_reason == "auto":
            auto_files = sorted(bdir.glob("sync-server-auto-*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
            for p in auto_files[max(1, int(keep_count)):]:
                try:
                    p.unlink()
                except OSError:
                    pass
        else:
            old = sorted(bdir.glob(f"sync-server-{safe_reason}-*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
            for p in old[max(1, int(keep_count)):]:
                try:
                    p.unlink()
                except OSError:
                    pass
        return fname

    def delete_server_backup(self, filename: str) -> bool:
        bdir = (self.data_dir / "backups").resolve()
        clean = Path(filename).name
        if not clean or clean != filename or not clean.endswith(".db"):
            raise ValueError("Invalid backup filename.")
        target = (bdir / clean).resolve()
        if target.parent != bdir or not target.is_file():
            return False
        target.unlink()
        return True

    def prune_user_revisions(self, conn: sqlite3.Connection, user_id: int, max_revisions: int) -> int:
        rows = conn.execute(
            "SELECT rev FROM sync_blobs WHERE user_id = ? ORDER BY rev DESC LIMIT -1 OFFSET ?",
            (user_id, max(1, int(max_revisions))),
        ).fetchall()
        if not rows:
            return 0
        revs = [int(r["rev"]) for r in rows]
        placeholders = ",".join(["?"] * len(revs))
        conn.execute(f"DELETE FROM sync_blobs WHERE user_id = ? AND rev IN ({placeholders})", (user_id, *revs))
        return len(revs)

    def prune_all_revisions(self, conn: sqlite3.Connection, max_revisions: int) -> int:
        total = 0
        for r in conn.execute("SELECT id FROM users").fetchall():
            total += self.prune_user_revisions(conn, int(r["id"]), max_revisions)
        return total

    def get_user_storage_bytes(self, conn: sqlite3.Connection, user_id: int) -> int:
        b1 = int(conn.execute("SELECT COALESCE(SUM(size_bytes), 0) FROM sync_blobs WHERE user_id = ?", (user_id,)).fetchone()[0])
        b2 = int(conn.execute("SELECT COALESCE(SUM(size_bytes), 0) FROM sync_attachments WHERE user_id = ?", (user_id,)).fetchone()[0])
        b3 = int(conn.execute("SELECT COALESCE(SUM(size_bytes), 0) FROM sync_backups WHERE user_id = ?", (user_id,)).fetchone()[0])
        return b1 + b2 + b3

    def set_user_quota_mb(self, conn: sqlite3.Connection, user_id: int, quota_mb: int) -> int:
        q = int(quota_mb)
        if q < 50 or q > MAX_QUOTA_MB:
            raise ValueError(f"quota_mb must be between 50 and {MAX_QUOTA_MB} MB ({MAX_QUOTA_MB // 1024} GB).")
        qbytes = q * 1024 * 1024
        conn.execute("UPDATE users SET quota_bytes = ? WHERE id = ?", (qbytes, int(user_id)))
        return qbytes

    def get_database_overview(self, conn: sqlite3.Connection, user_filter: int | None = None, limit: int = 80) -> dict[str, Any]:
        """Strictly metadata-only database overview — NEVER reads ciphertext, salts, hashes, or keys."""
        def _fsize(p: Path) -> int:
            try:
                return int(p.stat().st_size) if p.is_file() else 0
            except OSError:
                return 0

        db_bytes = _fsize(self.db_path)
        wal_bytes = _fsize(Path(str(self.db_path) + "-wal"))
        shm_bytes = _fsize(Path(str(self.db_path) + "-shm"))
        bdir = self.data_dir / "backups"
        backup_files = sorted(bdir.glob("*.db")) if bdir.is_dir() else []
        backups_dir_bytes = sum(_fsize(p) for p in backup_files)
        try:
            du = shutil.disk_usage(str(self.data_dir))
            disk = {"total_bytes": int(du.total), "used_bytes": int(du.used), "free_bytes": int(du.free)}
        except OSError:
            disk = {"total_bytes": 0, "used_bytes": 0, "free_bytes": 0}

        jm = str(conn.execute("PRAGMA journal_mode").fetchone()[0] or "")
        page_size = int(conn.execute("PRAGMA page_size").fetchone()[0] or 0)
        page_count = int(conn.execute("PRAGMA page_count").fetchone()[0] or 0)
        freelist = int(conn.execute("PRAGMA freelist_count").fetchone()[0] or 0)

        table_names = ["users", "sessions", "keystores", "sync_blobs", "sync_backups", "sync_attachments", "archived_vaults", "ip_bans", "server_settings", "audit_log"]
        table_counts = {t: int(conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]) for t in table_names}
        limits = self.get_settings(conn)

        # 14-day metadata-only upload activity series
        activity_14d: list[dict[str, Any]] = []
        today_utc = dt.datetime.now(dt.timezone.utc).date()
        day_map: dict[str, dict[str, Any]] = {}
        for i in range(13, -1, -1):
            iso = (today_utc - dt.timedelta(days=i)).isoformat()
            entry = {"date": iso, "label": iso[5:], "blobs": 0, "backups": 0, "bytes": 0}
            day_map[iso] = entry
            activity_14d.append(entry)
        cutoff_iso = (today_utc - dt.timedelta(days=13)).isoformat()
        for r in conn.execute("SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS sz FROM sync_blobs WHERE created_at >= ? GROUP BY d", (cutoff_iso,)).fetchall():
            if r["d"] in day_map:
                day_map[r["d"]]["blobs"] = int(r["cnt"])
                day_map[r["d"]]["bytes"] += int(r["sz"])
        for r in conn.execute("SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS sz FROM sync_backups WHERE created_at >= ? GROUP BY d", (cutoff_iso,)).fetchall():
            if r["d"] in day_map:
                day_map[r["d"]]["backups"] = int(r["cnt"])
                day_map[r["d"]]["bytes"] += int(r["sz"])
        avg_blob_row = conn.execute("SELECT COALESCE(AVG(size_bytes), 0), COALESCE(MAX(size_bytes), 0), COUNT(*) FROM sync_blobs").fetchone()
        avg_blob_bytes = int(avg_blob_row[0] or 0)
        max_blob_bytes = int(avg_blob_row[1] or 0)
        total_revs = int(avg_blob_row[2] or 0)

        now = now_iso()
        u_rows = conn.execute(
            """SELECT u.id, u.username, u.role, u.status, u.quota_bytes,
                      u.created_at, u.last_login_at, u.last_sync_at,
                      (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.revoked_at = '' AND s.expires_at >= ?) AS active_sessions,
                      (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id) AS total_sessions,
                      (SELECT COUNT(*) FROM sync_blobs b WHERE b.user_id = u.id) AS blob_count,
                      (SELECT COALESCE(SUM(b.size_bytes), 0) FROM sync_blobs b WHERE b.user_id = u.id) AS blob_bytes,
                      (SELECT COALESCE(MIN(b.rev), 0) FROM sync_blobs b WHERE b.user_id = u.id) AS oldest_rev,
                      (SELECT COALESCE(MAX(b.rev), 0) FROM sync_blobs b WHERE b.user_id = u.id) AS latest_rev,
                      (SELECT COALESCE(MAX(b.created_at), '') FROM sync_blobs b WHERE b.user_id = u.id) AS last_blob_at,
                      (SELECT COUNT(*) FROM sync_backups k WHERE k.user_id = u.id) AS backup_count,
                      (SELECT COALESCE(SUM(k.size_bytes), 0) FROM sync_backups k WHERE k.user_id = u.id) AS backup_bytes,
                      (SELECT COUNT(*) FROM sync_attachments a WHERE a.user_id = u.id) AS attachment_count,
                      (SELECT COALESCE(SUM(a.size_bytes), 0) FROM sync_attachments a WHERE a.user_id = u.id) AS attachment_bytes,
                      (SELECT COUNT(*) FROM keystores ks WHERE ks.user_id = u.id) AS has_keystore,
                      (SELECT COALESCE(ks.key_epoch, 0) FROM keystores ks WHERE ks.user_id = u.id) AS key_epoch,
                      (SELECT COALESCE(ks.updated_at, '') FROM keystores ks WHERE ks.user_id = u.id) AS keystore_updated_at
               FROM users u
               ORDER BY u.id ASC""",
            (now,),
        ).fetchall()

        per_user: list[dict[str, Any]] = []
        tot_blob = tot_bak = tot_att = 0
        for r in u_rows:
            d = dict(r)
            used = int(d["blob_bytes"] or 0) + int(d["backup_bytes"] or 0) + int(d["attachment_bytes"] or 0)
            q = max(1, int(d["quota_bytes"] or self.default_quota_bytes))
            d["used_bytes"] = used
            d["quota_pct"] = round(min(999.0, (used / q) * 100.0), 2)
            d["quota_mb"] = round(q / (1024 * 1024))
            d["has_keystore"] = bool(d["has_keystore"])
            tot_blob += int(d["blob_bytes"] or 0)
            tot_bak += int(d["backup_bytes"] or 0)
            tot_att += int(d["attachment_bytes"] or 0)
            per_user.append(d)

        cap = max(10, min(200, int(limit)))
        items: list[dict[str, Any]] = []
        where_u = "WHERE x.user_id = ?" if user_filter else ""
        params: tuple[Any, ...] = (int(user_filter), cap) if user_filter else (cap,)

        for r in conn.execute(
            f"""SELECT 'snapshot_rev' AS kind, u.username, x.user_id, ('r' || x.rev) AS item_ref,
                       x.device_id AS detail, x.key_epoch, x.schema_version, x.size_bytes,
                       substr(x.ciphertext_sha256, 1, 16) AS sha_prefix, x.created_at
                FROM sync_blobs x JOIN users u ON u.id = x.user_id {where_u}
                ORDER BY x.created_at DESC LIMIT ?""",
            params,
        ).fetchall():
            items.append(dict(r))

        for r in conn.execute(
            f"""SELECT 'backup' AS kind, u.username, x.user_id, ('#' || x.id) AS item_ref,
                       COALESCE(NULLIF(x.label, ''), 'Cloud backup') AS detail, x.key_epoch, x.schema_version, x.size_bytes,
                       substr(x.ciphertext_sha256, 1, 16) AS sha_prefix, x.created_at
                FROM sync_backups x JOIN users u ON u.id = x.user_id {where_u}
                ORDER BY x.created_at DESC LIMIT ?""",
            params,
        ).fetchall():
            items.append(dict(r))

        for r in conn.execute(
            f"""SELECT 'attachment' AS kind, u.username, x.user_id, x.blob_id AS item_ref,
                       'Encrypted attachment' AS detail, x.key_epoch, 0 AS schema_version, x.size_bytes,
                       substr(x.ciphertext_sha256, 1, 16) AS sha_prefix, x.created_at
                FROM sync_attachments x JOIN users u ON u.id = x.user_id {where_u}
                ORDER BY x.created_at DESC LIMIT ?""",
            params,
        ).fetchall():
            items.append(dict(r))

        items.sort(key=lambda it: str(it.get("created_at") or ""), reverse=True)
        # Optional server-only Git repository archive metadata (included in DB Analytics when enabled or archives exist)
        from . import repo_archive as _ra_mod
        _ra_info = _ra_mod.list_archives(self.data_dir)
        _ra_enabled = bool(limits.get("dev_repo_archive_enabled", False))
        _ra_payload: dict[str, Any] = {
            "enabled": _ra_enabled,
            "target": limits.get("dev_repo_archive_target", "both"),
            "keep": int(limits.get("dev_repo_archive_keep", 5)),
            "keep_all": bool(limits.get("dev_repo_archive_keep_all", False)),
            "auto_daily": bool(limits.get("dev_repo_archive_auto_daily", True)),
            "max_mb": int(limits.get("dev_repo_archive_max_mb", 0)),
            "git_available": _ra_info["git_available"],
            "count": _ra_info["count"] if (_ra_enabled or _ra_info["count"] > 0) else 0,
            "total_bytes": _ra_info["total_bytes"] if (_ra_enabled or _ra_info["count"] > 0) else 0,
            "mirrors_bytes": _ra_info.get("mirrors_bytes", 0) if (_ra_enabled or _ra_info["count"] > 0) else 0,
            "files": _ra_info["files"] if (_ra_enabled or _ra_info["count"] > 0) else [],
            "latest_by_repo": _ra_info["latest_by_repo"] if (_ra_enabled or _ra_info["count"] > 0) else {},
        }
        return {
            "metadata_only": True,
            "repo_archives": _ra_payload,
            "db": {
                "path": str(self.db_path),
                "data_dir": str(self.data_dir),
                "db_size_bytes": db_bytes,
                "wal_size_bytes": wal_bytes,
                "shm_size_bytes": shm_bytes,
                "total_db_files_bytes": db_bytes + wal_bytes + shm_bytes,
                "backups_dir_count": len(backup_files),
                "backups_dir_bytes": backups_dir_bytes,
                "journal_mode": jm,
                "page_size": page_size,
                "page_count": page_count,
                "freelist_count": freelist,
                "reclaimable_bytes": freelist * page_size,
            },
            "disk": disk,
            "limits": {
                **limits,
                "max_quota_mb_ceiling": MAX_QUOTA_MB,
            },
            "totals": {
                "blob_bytes": tot_blob,
                "backup_bytes": tot_bak,
                "attachment_bytes": tot_att,
                "stored_bytes": tot_blob + tot_bak + tot_att,
                "total_revs": total_revs,
                "avg_blob_bytes": avg_blob_bytes,
                "max_blob_bytes": max_blob_bytes,
                "mobile_blocked": self.is_mobile_blocked(conn),
                "ip_bans_count": table_counts.get("ip_bans", 0),
                "banned_users": sum(1 for u in per_user if u.get("status") == "banned"),
                "pending_users": sum(1 for u in per_user if u.get("status") == "pending"),
            },
            "activity_14d": activity_14d,
            "table_counts": table_counts,
            "users": per_user,
            "objects": items[:cap],
            "archived_vaults": self.list_archived_vaults(conn),
        }

    def forgotten_vaults_dir(self) -> Path:
        p = self.data_dir / "forgotten_vaults"
        p.mkdir(parents=True, exist_ok=True)
        return p.resolve()

    def _safe_slug(self, text: str) -> str:
        clean = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in str(text or "user"))
        return (clean.strip("_") or "user")[:32]

    def list_archived_vaults(self, conn: sqlite3.Connection) -> list[dict[str, Any]]:
        rows = conn.execute(
            "SELECT id, user_id, username, folder_name, reason, blob_count, backup_count, attachment_count, total_bytes, created_at FROM archived_vaults ORDER BY id DESC"
        ).fetchall()
        out: list[dict[str, Any]] = []
        fdir = self.forgotten_vaults_dir()
        for r in rows:
            d = dict(r)
            fp = (fdir / str(d.get("folder_name") or "")).resolve()
            d["exists_on_disk"] = str(fp).startswith(str(fdir) + os.sep) and fp.is_dir()
            out.append(d)
        return out

    def archive_and_reset_user_vault(
        self,
        conn: sqlite3.Connection,
        user_id: int,
        username: str,
        reason: str = "forgotten_passphrase",
    ) -> dict[str, Any]:
        """Move all encrypted blobs, backups, attachments & old keystore into data/forgotten_vaults/
        and reset the user's active encryption keystore so they can start fresh on the same account.
        Never reads plaintext — only archives opaque AES-256-GCM ciphertext envelopes.
        """
        import json as _json

        uid = int(user_id)
        ts_iso = now_iso()
        ts_slug = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        rand = secrets.token_hex(3)
        folder_name = f"{self._safe_slug(username)}__u{uid}__{ts_slug}__{rand}"
        fdir = self.forgotten_vaults_dir()
        dest = (fdir / folder_name).resolve()
        if not str(dest).startswith(str(fdir) + os.sep):
            raise ValueError("Invalid archive path.")
        dest.mkdir(parents=True, exist_ok=False)

        ks_row = conn.execute("SELECT * FROM keystores WHERE user_id = ?", (uid,)).fetchone()
        blob_rows = conn.execute("SELECT * FROM sync_blobs WHERE user_id = ? ORDER BY rev ASC", (uid,)).fetchall()
        bak_rows = conn.execute("SELECT * FROM sync_backups WHERE user_id = ? ORDER BY id ASC", (uid,)).fetchall()
        att_rows = conn.execute("SELECT * FROM sync_attachments WHERE user_id = ?", (uid,)).fetchall()

        total_bytes = 0
        if ks_row:
            ks_bytes = _json.dumps(dict(ks_row), indent=2).encode("utf-8")
            (dest / "keystore.json").write_bytes(ks_bytes)
            total_bytes += len(ks_bytes)

        if blob_rows:
            bdir = dest / "blobs"
            bdir.mkdir(exist_ok=True)
            for r in blob_rows:
                raw = _json.dumps(dict(r)).encode("utf-8")
                (bdir / f"rev_{int(r['rev'])}.json").write_bytes(raw)
                total_bytes += int(r["size_bytes"] or len(raw))

        if bak_rows:
            kdir = dest / "backups"
            kdir.mkdir(exist_ok=True)
            for r in bak_rows:
                raw = _json.dumps(dict(r)).encode("utf-8")
                (kdir / f"backup_{int(r['id'])}.json").write_bytes(raw)
                total_bytes += int(r["size_bytes"] or len(raw))

        if att_rows:
            adir = dest / "attachments"
            adir.mkdir(exist_ok=True)
            for r in att_rows:
                raw = _json.dumps(dict(r)).encode("utf-8")
                (adir / f"{self._safe_slug(r['blob_id'])}.json").write_bytes(raw)
                total_bytes += int(r["size_bytes"] or len(raw))

        manifest = {
            "username": username,
            "user_id": uid,
            "folder_name": folder_name,
            "reason": str(reason or "forgotten_passphrase")[:80],
            "archived_at": ts_iso,
            "had_keystore": bool(ks_row),
            "blob_count": len(blob_rows),
            "backup_count": len(bak_rows),
            "attachment_count": len(att_rows),
            "total_bytes": total_bytes,
            "note": "Opaque AES-256-GCM ciphertext only. Zero plaintext stored on server.",
        }
        (dest / "manifest.json").write_bytes(_json.dumps(manifest, indent=2).encode("utf-8"))

        # Insert archive record and clear active encrypted records inside transaction
        conn.execute("BEGIN IMMEDIATE")
        try:
            cur = conn.execute(
                """INSERT INTO archived_vaults
                   (user_id, username, folder_name, reason, blob_count, backup_count, attachment_count, total_bytes, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (uid, username, folder_name, manifest["reason"], len(blob_rows), len(bak_rows), len(att_rows), total_bytes, ts_iso),
            )
            archive_id = int(cur.lastrowid)
            conn.execute("DELETE FROM sync_blobs WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM sync_backups WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM sync_attachments WHERE user_id = ?", (uid,))
            conn.execute("DELETE FROM keystores WHERE user_id = ?", (uid,))
            self.log_event(
                conn,
                "keystore_reset_archived",
                uid,
                uid,
                f"folder={folder_name} blobs={len(blob_rows)} baks={len(bak_rows)} atts={len(att_rows)}",
            )
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            shutil.rmtree(dest, ignore_errors=True)
            raise

        return {
            "ok": True,
            "archive_id": archive_id,
            "archive_folder": folder_name,
            "archived_blobs": len(blob_rows),
            "archived_backups": len(bak_rows),
            "archived_attachments": len(att_rows),
            "had_keystore": bool(ks_row),
            "total_bytes": total_bytes,
            "archived_at": ts_iso,
        }

    def delete_archived_vault(self, conn: sqlite3.Connection, archive_id: int) -> dict[str, Any] | None:
        aid = int(archive_id)
        row = conn.execute("SELECT * FROM archived_vaults WHERE id = ?", (aid,)).fetchone()
        if not row:
            return None
        folder_name = str(row["folder_name"] or "")
        fdir = self.forgotten_vaults_dir()
        target = (fdir / folder_name).resolve()
        removed_disk = False
        if folder_name and str(target).startswith(str(fdir) + os.sep) and target.is_dir():
            shutil.rmtree(target)
            removed_disk = True
        conn.execute("DELETE FROM archived_vaults WHERE id = ?", (aid,))
        self.log_event(conn, "archive_deleted", None, row["user_id"], f"folder={folder_name} disk={removed_disk}")
        return {"ok": True, "deleted_id": aid, "folder_name": folder_name, "removed_from_disk": removed_disk}

    def permanently_delete_user(
        self,
        conn: sqlite3.Connection,
        target_user_id: int,
        actor_user_id: int | None = None,
        include_archives: bool = True,
    ) -> dict[str, Any]:
        """Permanently delete a user account and verify 0 remaining rows across every user table."""
        uid = int(target_user_id)
        urow = conn.execute("SELECT id, username, role, status FROM users WHERE id = ?", (uid,)).fetchone()
        if not urow:
            raise ValueError("User not found.")
        if urow["role"] == "admin" and urow["status"] == "approved":
            other_admins = int(
                conn.execute(
                    "SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'approved' AND id != ?",
                    (uid,),
                ).fetchone()[0]
            )
            if other_admins == 0:
                raise ValueError("Cannot delete the last remaining active admin account.")

        uname = str(urow["username"])
        archive_rows = conn.execute(
            "SELECT id, folder_name FROM archived_vaults WHERE user_id = ?",
            (uid,),
        ).fetchall() if include_archives else []
        fdir = self.forgotten_vaults_dir()

        conn.execute("BEGIN IMMEDIATE")
        try:
            wiped = {
                "blobs": int(conn.execute("DELETE FROM sync_blobs WHERE user_id = ?", (uid,)).rowcount or 0),
                "backups": int(conn.execute("DELETE FROM sync_backups WHERE user_id = ?", (uid,)).rowcount or 0),
                "attachments": int(conn.execute("DELETE FROM sync_attachments WHERE user_id = ?", (uid,)).rowcount or 0),
                "keystore": int(conn.execute("DELETE FROM keystores WHERE user_id = ?", (uid,)).rowcount or 0),
                "sessions": int(conn.execute("DELETE FROM sessions WHERE user_id = ?", (uid,)).rowcount or 0),
                "link_blobs": int(conn.execute("DELETE FROM link_shared_blobs WHERE sender_user_id = ?", (uid,)).rowcount or 0),
                "links": int(conn.execute("DELETE FROM account_links WHERE requester_user_id = ? OR target_user_id = ?", (uid, uid)).rowcount or 0),
                "notifications": int(conn.execute("DELETE FROM admin_notifications WHERE target_user_id = ?", (uid,)).rowcount or 0),
                "notification_states": int(conn.execute("DELETE FROM notification_states WHERE user_id = ?", (uid,)).rowcount or 0),
                "backup_codes": int(conn.execute("DELETE FROM backup_codes WHERE user_id = ?", (uid,)).rowcount or 0),
                "email_otps": int(conn.execute("DELETE FROM email_otp_codes WHERE user_id = ?", (uid,)).rowcount or 0),
                "pending_auth": int(conn.execute("DELETE FROM pending_auth_tokens WHERE user_id = ?", (uid,)).rowcount or 0),
                "reset_tokens": int(conn.execute("DELETE FROM password_reset_tokens WHERE user_id = ?", (uid,)).rowcount or 0),
                "push_subscriptions": int(conn.execute("DELETE FROM push_subscriptions WHERE user_id = ?", (uid,)).rowcount or 0),
                "push_schedules": int(conn.execute("DELETE FROM push_schedules WHERE user_id = ?", (uid,)).rowcount or 0),
                "push_usage": int(conn.execute("DELETE FROM push_usage_daily WHERE user_id = ?", (uid,)).rowcount or 0),
                "ingest_tokens": int(conn.execute("DELETE FROM ingest_tokens WHERE user_id = ?", (uid,)).rowcount or 0),
                "shortcut_inbox": int(conn.execute("DELETE FROM shortcut_inbox WHERE user_id = ?", (uid,)).rowcount or 0),
                "archives": int(conn.execute("DELETE FROM archived_vaults WHERE user_id = ?", (uid,)).rowcount or 0) if include_archives else 0,
                "user": int(conn.execute("DELETE FROM users WHERE id = ?", (uid,)).rowcount or 0),
            }
            # Verify 0 remaining rows across every user-scoped table
            remaining = {
                "users": int(conn.execute("SELECT COUNT(*) FROM users WHERE id = ?", (uid,)).fetchone()[0]),
                "sync_blobs": int(conn.execute("SELECT COUNT(*) FROM sync_blobs WHERE user_id = ?", (uid,)).fetchone()[0]),
                "sync_backups": int(conn.execute("SELECT COUNT(*) FROM sync_backups WHERE user_id = ?", (uid,)).fetchone()[0]),
                "sync_attachments": int(conn.execute("SELECT COUNT(*) FROM sync_attachments WHERE user_id = ?", (uid,)).fetchone()[0]),
                "keystores": int(conn.execute("SELECT COUNT(*) FROM keystores WHERE user_id = ?", (uid,)).fetchone()[0]),
                "sessions": int(conn.execute("SELECT COUNT(*) FROM sessions WHERE user_id = ?", (uid,)).fetchone()[0]),
                "backup_codes": int(conn.execute("SELECT COUNT(*) FROM backup_codes WHERE user_id = ?", (uid,)).fetchone()[0]),
                "email_otp_codes": int(conn.execute("SELECT COUNT(*) FROM email_otp_codes WHERE user_id = ?", (uid,)).fetchone()[0]),
                "pending_auth_tokens": int(conn.execute("SELECT COUNT(*) FROM pending_auth_tokens WHERE user_id = ?", (uid,)).fetchone()[0]),
                "password_reset_tokens": int(conn.execute("SELECT COUNT(*) FROM password_reset_tokens WHERE user_id = ?", (uid,)).fetchone()[0]),
                "push_subscriptions": int(conn.execute("SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?", (uid,)).fetchone()[0]),
                "push_schedules": int(conn.execute("SELECT COUNT(*) FROM push_schedules WHERE user_id = ?", (uid,)).fetchone()[0]),
                "account_links": int(conn.execute("SELECT COUNT(*) FROM account_links WHERE requester_user_id = ? OR target_user_id = ?", (uid, uid)).fetchone()[0]),
            }
            if include_archives:
                remaining["archived_vaults"] = int(conn.execute("SELECT COUNT(*) FROM archived_vaults WHERE user_id = ?", (uid,)).fetchone()[0])
            rem_total = sum(remaining.values())
            if rem_total != 0:
                raise RuntimeError(f"Wipe verification failed; remaining rows: {remaining}")
            self.log_event(
                conn,
                "account_deleted_verified",
                actor_user_id if actor_user_id != uid else None,
                None,
                f"deleted_user={uname} blobs={wiped['blobs']} baks={wiped['backups']} atts={wiped['attachments']} archives={wiped['archives']} rem=0",
            )
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise

        dirs_removed = 0
        if include_archives:
            for ar in archive_rows:
                fn = str(ar["folder_name"] or "")
                tp = (fdir / fn).resolve()
                if fn and str(tp).startswith(str(fdir) + os.sep) and tp.is_dir():
                    shutil.rmtree(tp, ignore_errors=True)
                    dirs_removed += 1

        return {
            "ok": True,
            "deleted_username": uname,
            "wiped": wiped,
            "archives_removed_from_disk": dirs_removed,
            "remaining_rows": 0,
            "wipe_verified": True,
        }

    # --- OPT-IN COMMUNITY / PUBLIC MEMBER PROFILES (STRICTLY SEPARATE FROM E2EE VAULTS) ---

    _COMM_PRIV_COLS = (
        "share_disc_golf",
        "share_running",
        "share_wellness",
        "share_dg_bag",
        "share_dg_extras",
        "share_dg_rounds",
        "share_dg_round_players",
        "share_dg_round_detail",
        "share_dg_partial_rounds",
        "share_dg_courses",
        "share_runs_detail",
        "share_running_shoes",
        "share_prs",
        "share_goals_habits",
        "show_on_leaderboards",
        "allow_follows",
        "hide_from_directory",
        "allow_round_tags",
        "auto_accept_round_tags",
        "share_auto_publish",
        "allow_kudos",
        "allow_comments",
        "notify_social",
    )

    _COMM_EMOJIS = ("🔥", "🥏", "👏", "💪", "🏆", "⚡", "🎯")
    KUDOS_EMOJI = "👏"  # Kudos are stored as this reaction, so older clients' claps simply count as kudos.

    @staticmethod
    def _kudos_kind(item_key: str) -> str:
        k = str(item_key or "")
        return "round" if k.startswith("dg:") else ("run" if k.startswith("run:") else ("workout" if k.startswith("wk:") else "post"))

    def _social_prefs(self, conn: sqlite3.Connection, user_id: int) -> dict[str, bool]:
        """allow_kudos / allow_comments / notify_social for one member (missing profile row = everything on)."""
        row = conn.execute(
            "SELECT allow_kudos, allow_comments, notify_social FROM community_profiles WHERE user_id = ?", (int(user_id),)
        ).fetchone()
        g = (lambda k: True if (row is None or row[k] is None) else bool(row[k]))
        return {"allow_kudos": g("allow_kudos"), "allow_comments": g("allow_comments"), "notify_social": g("notify_social")}

    def _display_name_of(self, conn: sqlite3.Connection, user_id: int) -> str:
        r = conn.execute(
            """SELECT u.username, COALESCE(cp.display_name, '') AS dn FROM users u
               LEFT JOIN community_profiles cp ON cp.user_id = u.id WHERE u.id = ?""", (int(user_id),)
        ).fetchone()
        return (str(r["dn"]).strip() or str(r["username"])) if r else "Someone"

    def kudos_totals(self, conn: sqlite3.Connection) -> dict[int, dict[str, int]]:
        """Lifetime kudos per member: received on their posts and given to others (self-kudos never counts)."""
        out: dict[int, dict[str, int]] = {}
        for r in conn.execute(
            """SELECT target_user_id AS uid, COUNT(*) AS c FROM community_reactions
               WHERE emoji = ? AND target_user_id > 0 AND actor_user_id != target_user_id GROUP BY target_user_id""",
            (self.KUDOS_EMOJI,),
        ).fetchall():
            out.setdefault(int(r["uid"]), {"received": 0, "given": 0})["received"] = int(r["c"])
        for r in conn.execute(
            """SELECT actor_user_id AS uid, COUNT(*) AS c FROM community_reactions
               WHERE emoji = ? AND target_user_id > 0 AND actor_user_id != target_user_id GROUP BY actor_user_id""",
            (self.KUDOS_EMOJI,),
        ).fetchall():
            out.setdefault(int(r["uid"]), {"received": 0, "given": 0})["given"] = int(r["c"])
        return out

    def _attach_kudos_totals(self, ser: dict[str, Any], totals: dict[int, dict[str, int]], is_owner: bool) -> None:
        t = totals.get(int(ser.get("user_id") or 0), {"received": 0, "given": 0})
        if is_owner or ser.get("allow_kudos", True):
            ser["kudos_received"] = int(t["received"]); ser["kudos_given"] = int(t["given"])
        else:  # they turned kudos off: their lifetime numbers aren't shown to others
            ser["kudos_received"] = None; ser["kudos_given"] = None

    def list_kudos(self, conn: sqlite3.Connection, target_user_id: int, item_key: str) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT r.actor_user_id AS user_id, u.username, COALESCE(cp.display_name, '') AS display_name,
                      COALESCE(cp.avatar_emoji, '👤') AS avatar_emoji, r.created_at
               FROM community_reactions r JOIN users u ON u.id = r.actor_user_id
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE r.target_user_id = ? AND r.item_key = ? AND r.emoji = ? ORDER BY r.id DESC LIMIT 200""",
            (int(target_user_id), str(item_key or "")[:80], self.KUDOS_EMOJI),
        ).fetchall()
        return [dict(r) for r in rows]

    def _notify_kudos(self, conn: sqlite3.Connection, author_id: int) -> None:
        """One batched notice per author ("Hunter and 2 others gave kudos to your round"). Push at most every 30 min."""
        try:
            cutoff = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=24)).isoformat(timespec="seconds")
            rows = conn.execute(
                """SELECT actor_user_id, item_key FROM community_reactions
                   WHERE target_user_id = ? AND emoji = ? AND actor_user_id != ? AND created_at >= ? ORDER BY id DESC""",
                (int(author_id), self.KUDOS_EMOJI, int(author_id), cutoff),
            ).fetchall()
            if not rows:
                return
            actors: list[int] = []
            for r in rows:
                if int(r["actor_user_id"]) not in actors:
                    actors.append(int(r["actor_user_id"]))
            items = {str(r["item_key"]) for r in rows}
            names = [self._display_name_of(conn, a) for a in actors[:2]]
            who = names[0] if len(actors) == 1 else (f"{names[0]} and {names[1]}" if len(actors) == 2 else f"{names[0]} and {len(actors) - 1} others")
            what = f"your {self._kudos_kind(next(iter(items)))}" if len(items) == 1 else f"{len(items)} of your posts"
            last = getattr(self, "_kudos_push_last", None)
            if last is None:
                last = self._kudos_push_last = {}
            now_m = time.monotonic()
            push_ok = (now_m - last.get(int(author_id), -1e9)) > 1800
            if push_ok:
                last[int(author_id)] = now_m
            self.create_notification(
                conn, title="👏 New kudos", message=f"{who} gave kudos to {what}", severity="info", category="social_kudos",
                audience="user", target_user_id=int(author_id), created_by=None, expires_hours=72,
                replace_existing_for_user=True, skip_push=not push_ok,
            )
        except Exception:
            pass  # notices are best-effort; never block the kudos itself

    def _is_accepted_follower(self, conn: sqlite3.Connection, viewer_id: int, target_id: int) -> bool:
        if int(viewer_id) == int(target_id):
            return True
        row = conn.execute(
            "SELECT 1 FROM community_follows WHERE follower_id = ? AND followee_id = ? AND status = 'accepted' LIMIT 1",
            (int(viewer_id), int(target_id)),
        ).fetchone()
        return bool(row)

    def _can_view_community_profile(self, conn: sqlite3.Connection, row: dict[str, Any], viewer_id: int) -> bool:
        tuid = int(row["user_id"])
        if tuid == int(viewer_id):
            return True
        if not bool(row.get("is_public")):
            return False
        vis = str(row.get("visibility_mode") or "server").strip().lower()
        if vis == "private":
            return False
        if vis == "friends":
            return self._is_accepted_follower(conn, viewer_id, tuid)
        return True

    # Public summary cap (includes optional per-round scorecards + shot GPS for up to 50 rounds).
    _COMM_SUMMARY_MAX_BYTES = 2 * 1024 * 1024

    def _fit_summary_json(self, summary: dict[str, Any]) -> str:
        """Serialize a public summary within the size cap. Round detail is optional, so it is shed from the OLDEST
        rounds first; raises ValueError if it is still too large. Never truncates the JSON text."""
        out = json.dumps(summary, separators=(",", ":"))
        if len(out.encode("utf-8")) <= self._COMM_SUMMARY_MAX_BYTES:
            return out
        try:
            rds = [x for x in (((summary.get("disc_golf") or {}).get("recent_rounds")) or []) if isinstance(x, dict) and "detail" in x]
            for rd in sorted(rds, key=lambda x: str(x.get("date") or "")):
                rd.pop("detail", None)
                rd["detail_state"] = "not_published"
                out = json.dumps(summary, separators=(",", ":"))
                if len(out.encode("utf-8")) <= self._COMM_SUMMARY_MAX_BYTES:
                    return out
        except Exception:
            pass
        if len(out.encode("utf-8")) > self._COMM_SUMMARY_MAX_BYTES:
            raise ValueError(f"Public summary payload exceeds {self._COMM_SUMMARY_MAX_BYTES // (1024 * 1024)} MB limit.")
        return out

    @staticmethod
    def _clean_round_detail(raw: Any, allow_names: bool = False) -> dict[str, Any] | None:
        """Validate/cap the optional shared round detail (scorecard + shot GPS + pins). Returns None if unusable."""
        if not isinstance(raw, dict):
            return None

        def _i(v: Any, lo: int, hi: int) -> int | None:
            try:
                n = int(round(float(v)))
            except Exception:
                return None
            return n if lo <= n <= hi else None

        def _ll(a: Any, b: Any) -> tuple[float, float] | None:
            try:
                la, lo = float(a), float(b)
            except Exception:
                return None
            if not (-90.0 <= la <= 90.0 and -180.0 <= lo <= 180.0):
                return None
            return round(la, 6), round(lo, 6)

        out: dict[str, Any] = {"v": 1}
        pars = [_i(x, 1, 9) for x in (raw.get("pars") or [])[:36]] if isinstance(raw.get("pars"), list) else []
        out["pars"] = [p if p else 3 for p in pars]
        scores = []
        for i, sc in enumerate((raw.get("scores") or [])[:8] if isinstance(raw.get("scores"), list) else []):
            if not isinstance(sc, dict):
                continue
            is_me = bool(sc.get("is_me"))
            nm = str(sc.get("name") or "").strip()[:40] if (allow_names or is_me) else f"Player {i + 1}"
            hs = [(_i(x, 0, 40) or 0) for x in (sc.get("hole_scores") or [])[:36]] if isinstance(sc.get("hole_scores"), list) else []
            row = {"name": nm or f"Player {i + 1}", "is_me": is_me, "hole_scores": hs, "total": _i(sc.get("total"), 0, 999) or 0,
                   "ob": _i(sc.get("ob"), 0, 99) or 0}
            # Optional hint from the author's own link: this row is that account. Only ever a hint (see _round_group_for).
            mid = _i(sc.get("member_id"), 1, 2_000_000_000)
            if mid and not is_me:
                row["member_id"] = mid
            scores.append(row)
        out["scores"] = scores
        shots = []
        for sh in (raw.get("shots") or [])[:120] if isinstance(raw.get("shots"), list) else []:
            if not isinstance(sh, dict):
                continue
            hole = _i(sh.get("hole"), 1, 36)
            if not hole:
                continue
            e: dict[str, Any] = {"hole": hole, "stroke": _i(sh.get("stroke"), 0, 99) or 0, "lie": str(sh.get("lie") or "")[:24], "disc_name": str(sh.get("disc_name") or "")[:40]}
            d = sh.get("dist_ft")
            try:
                if d is not None and float(d) >= 0:
                    e["dist_ft"] = round(float(d), 1)
            except Exception:
                pass
            ll = _ll(sh.get("lat"), sh.get("lng"))
            if ll:
                e["lat"], e["lng"] = ll
            if sh.get("is_mulligan"):
                e["is_mulligan"] = True
            if sh.get("is_practice"):
                e["is_practice"] = True
            shots.append(e)
        out["shots"] = shots
        pins: dict[str, Any] = {}
        if isinstance(raw.get("pins"), dict):
            for k, hp in list(raw["pins"].items())[:36]:
                if not str(k).isdigit() or not isinstance(hp, dict):
                    continue
                he: dict[str, Any] = {"active": str(hp.get("active") or "A")[:6]}
                tee = _ll(hp.get("tee_lat"), hp.get("tee_lng"))
                if tee:
                    he["tee_lat"], he["tee_lng"] = tee
                pm: dict[str, Any] = {}
                for pk, pv in list((hp.get("pins") or {}).items())[:6] if isinstance(hp.get("pins"), dict) else []:
                    if isinstance(pv, dict):
                        ll = _ll(pv.get("lat"), pv.get("lng"))
                        if ll:
                            pm[str(pk)[:6]] = {"lat": ll[0], "lng": ll[1]}
                he["pins"] = pm
                pins[str(k)] = he
        out["pins"] = pins
        out["unit"] = "m" if str(raw.get("unit") or "ft").lower() == "m" else "ft"
        # Optional per-hole distances from the author's course preset (0 = unknown). Additive: old clients never send it.
        if isinstance(raw.get("dists"), list):
            dl = [(_i(x, 0, 3000) or 0) for x in raw["dists"][:36]]
            if any(dl):
                out["dists"] = dl
        info_in = raw.get("info") if isinstance(raw.get("info"), dict) else {}
        info: dict[str, Any] = {}
        for k in ("weather", "wind"):
            v = str(info_in.get(k) or "").strip()[:40]
            if v:
                info[k] = v
        fmt = str(info_in.get("format") or "").strip().lower()[:24]
        if fmt and re.fullmatch(r"[a-z_]+", fmt):
            info["format"] = fmt
        if info_in.get("partial"):
            info["partial"] = True
        dur = _i(info_in.get("duration_min"), 1, 720)
        if dur:
            info["duration_min"] = dur
        if info:
            out["info"] = info
        if not out["scores"] and not out["shots"] and not out["pins"]:
            return None
        return out

    @staticmethod
    def _round_is_partial(rd: dict[str, Any]) -> bool:
        """A shared round entry that was only partly played (holes skipped / not played)."""
        if rd.get("is_partial"):
            return True
        try:
            ph = int(rd.get("played_holes") or 0)
            hc = int(rd.get("holes_count") or 18)
        except (TypeError, ValueError):
            return False
        return 0 < ph < hc

    def _serialize_community_row(self, row: sqlite3.Row | dict[str, Any], include_detail: bool = True, is_owner: bool = False) -> dict[str, Any]:
        d = dict(row)
        is_pub = bool(d.get("is_public"))
        vis = str(d.get("visibility_mode") or "server").strip().lower()
        if vis not in ("private", "friends", "server"):
            vis = "server"
        sdg = bool(d.get("share_disc_golf"))
        srun = bool(d.get("share_running"))
        swel = bool(d.get("share_wellness"))
        sbag = bool(d.get("share_dg_bag"))
        sextras = bool(d.get("share_dg_extras"))
        srounds = bool(d.get("share_dg_rounds"))
        splayers = bool(d.get("share_dg_round_players"))
        sdetail = bool(d.get("share_dg_round_detail"))
        # Partial rounds on the feed: on unless the author switched it off (a missing column / old row counts as on).
        spartial = True if d.get("share_dg_partial_rounds") is None else bool(d.get("share_dg_partial_rounds"))
        scourses = bool(d.get("share_dg_courses"))
        srdet = bool(d.get("share_runs_detail"))
        sshoes = bool(d.get("share_running_shoes"))
        sprs = bool(d.get("share_prs"))
        sgoals = bool(d.get("share_goals_habits"))
        sboards = bool(d.get("show_on_leaderboards"))
        afol = True if d.get("allow_follows") is None else bool(d.get("allow_follows"))
        hdir = bool(d.get("hide_from_directory"))
        atags = True if d.get("allow_round_tags") is None else bool(d.get("allow_round_tags"))
        aaccept = True if d.get("auto_accept_round_tags") is None else bool(d.get("auto_accept_round_tags"))
        sauto = bool(d.get("share_auto_publish"))
        akudos = True if d.get("allow_kudos") is None else bool(d.get("allow_kudos"))
        acomments = True if d.get("allow_comments") is None else bool(d.get("allow_comments"))
        nsocial = True if d.get("notify_social") is None else bool(d.get("notify_social"))

        raw_sum: dict[str, Any] = {}
        try:
            parsed = json.loads(d.get("summary_json") or "{}")
            if isinstance(parsed, dict):
                raw_sum = parsed
        except Exception:
            raw_sum = {}
        summary: dict[str, Any] = {}
        if is_pub or is_owner:
            if (sdg or sbag) and isinstance(raw_sum.get("disc_golf"), dict):
                dg_in = raw_sum["disc_golf"]
                dg: dict[str, Any] = {}
                if sdg:
                    for k in ("rounds_count", "rounds_18_count", "non_18_count", "holes_played", "avg_score", "avg_diff", "best_score", "best_diff", "aces", "birdies", "favorite_course"):
                        if k in dg_in:
                            dg[k] = dg_in[k]
                    if include_detail and srounds and isinstance(dg_in.get("recent_rounds"), list):
                        rds_out = []
                        for rd in dg_in["recent_rounds"][:50]:
                            if not isinstance(rd, dict):
                                continue
                            if rd.get("exclude_from_stats"):
                                continue
                            # Partial rounds stay visible (flagged) unless the author switched them off. They are never part of the stats below.
                            is_part = self._round_is_partial(rd)
                            if is_part and not spartial:
                                continue
                            rc = dict(rd)
                            if is_part:
                                rc["is_partial"] = True
                            self._clean_collab_code(rc)
                            if not splayers:
                                rc.pop("players", None)
                                rc.pop("self_player", None)
                            if sdetail:
                                cd = self._clean_round_detail(rc.get("detail"), splayers)
                                if cd:
                                    rc["detail"] = cd
                                    rc["detail_state"] = "shared"
                                else:
                                    rc.pop("detail", None)
                                    rc["detail_state"] = "not_published"
                            else:
                                rc.pop("detail", None)
                                rc["detail_state"] = "author_off"
                            rds_out.append(rc)
                        dg["recent_rounds"] = rds_out
                    if include_detail and scourses and isinstance(dg_in.get("course_stats"), list):
                        dg["course_stats"] = dg_in["course_stats"][:40]
                    if include_detail and sprs and isinstance(dg_in.get("recent_aces"), list):
                        dg["recent_aces"] = dg_in["recent_aces"][:20]
                if sbag and isinstance(dg_in.get("bag"), dict):
                    b_in = dg_in["bag"]
                    if include_detail:
                        discs_out = []
                        for dc in (b_in.get("discs") or [])[:150]:
                            if not isinstance(dc, dict):
                                continue
                            if str(dc.get("status") or "in_bag") == "backup" and not sextras:
                                continue
                            discs_out.append(dc)
                        dg["bag"] = {
                            "in_bag_count": int(b_in.get("in_bag_count") or 0),
                            "extras_count": int(b_in.get("extras_count") or 0) if sextras else 0,
                            "categories": b_in.get("categories") or {},
                            "stabilities": b_in.get("stabilities") or {},
                            "discs": discs_out,
                        }
                    else:
                        dg["bag_count"] = int(b_in.get("in_bag_count") or 0)
                if dg:
                    summary["disc_golf"] = dg
            if srun and isinstance(raw_sum.get("running"), dict):
                rn_in = raw_sum["running"]
                rn: dict[str, Any] = {}
                for k in ("runs_count", "total_miles", "longest_run_mi", "avg_pace_sec", "avg_pace_str"):
                    if k in rn_in:
                        rn[k] = rn_in[k]
                if include_detail and srdet and isinstance(rn_in.get("recent_runs"), list):
                    rn["recent_runs"] = rn_in["recent_runs"][:40]
                if include_detail and sshoes and isinstance(rn_in.get("shoes"), list):
                    rn["shoes"] = rn_in["shoes"][:25]
                if include_detail and sprs and isinstance(rn_in.get("prs"), dict):
                    rn["prs"] = rn_in["prs"]
                summary["running"] = rn
            if (swel or sgoals) and isinstance(raw_sum.get("wellness"), dict):
                summary["wellness"] = dict(raw_sum["wellness"])
        return {
            "user_id": int(d["user_id"]),
            "username": str(d.get("username") or ""),
            "display_name": str(d.get("display_name") or "").strip(),
            "avatar_emoji": str(d.get("avatar_emoji") or "👤").strip()[:8] or "👤",
            "bio": str(d.get("bio") or "").strip()[:140],
            "is_public": is_pub,
            "visibility_mode": vis,
            "share_disc_golf": sdg,
            "share_running": srun,
            "share_wellness": swel,
            "share_dg_bag": sbag,
            "share_dg_extras": sextras,
            "share_dg_rounds": srounds,
            "share_dg_round_players": splayers,
            "share_dg_round_detail": sdetail,
            "share_dg_partial_rounds": spartial,
            "share_dg_courses": scourses,
            "share_runs_detail": srdet,
            "share_running_shoes": sshoes,
            "share_prs": sprs,
            "share_goals_habits": sgoals,
            "show_on_leaderboards": sboards,
            "allow_follows": afol,
            "hide_from_directory": hdir,
            "allow_round_tags": atags,
            "auto_accept_round_tags": aaccept,
            "share_auto_publish": sauto,
            "allow_kudos": akudos,
            "allow_comments": acomments,
            "notify_social": nsocial,
            "summary": summary,
            "updated_at": str(d.get("updated_at") or ""),
        }

    # ── Cardmate detail ────────────────────────────────────────────────────────────────────────────
    # A round that reached someone's profile through a friend's tag (or from an old app) has no scorecard/GPS of
    # its own, but the cardmate who recorded it usually shares the full detail. When the round came from that cardmate's
    # tag, or both were in the same Collab Room, and it provably is the same round (same date + course, and the same
    # hole scores / name / total), the viewer sees that copy. Never for separate rounds outside a room.
    @staticmethod
    def _cm_norm(v: Any) -> str:
        return re.sub(r"[^a-z0-9]", "", str(v or "").lower())

    @staticmethod
    def _cm_ints(v: Any) -> list[int]:
        if isinstance(v, str):
            v = [x.strip() for x in v.split(",")]
        out: list[int] = []
        for x in (v or []):
            try:
                out.append(int(x))
            except Exception:
                out.append(0)
        while out and out[-1] <= 0:
            out.pop()
        return out

    # ── Collab Room gate ─────────────────────────────────────────────────────────────────────────
    # Two accounts' copies of a round are only ever combined (shared scorecard, each player's own GPS shots, one tab per
    # player) when BOTH were in the same Collab Room. The app stamps a room round with its code (`collab_code`); the code
    # alone proves nothing, so the server also checks that both accounts are joined members of that room. Separate rounds
    # on the same day and course (people keeping their own scores) never merge, whatever names are on the cards.
    @staticmethod
    def _cm_code(v: Any) -> str:
        c = str(v or "").strip().upper()
        return c if re.fullmatch(r"[A-Z0-9]{4,12}", c) else ""

    def _clean_collab_code(self, rc: dict[str, Any]) -> None:
        """Keep `collab_code` on a published round only if it is a well-formed room code (uppercased); otherwise drop it."""
        c = self._cm_code(rc.get("collab_code"))
        if c:
            rc["collab_code"] = c
        else:
            rc.pop("collab_code", None)

    def _collab_rooms_for(self, conn: sqlite3.Connection, sers: list[dict[str, Any]]) -> dict[str, set[int]]:
        """room code -> user ids that are joined/ready members, for every room code found on these profiles' rounds."""
        codes: set[str] = set()
        for ser in sers:
            for rd in ((((ser.get("summary") or {}).get("disc_golf")) or {}).get("recent_rounds") or []):
                if isinstance(rd, dict):
                    c = self._cm_code(rd.get("collab_code"))
                    if c:
                        codes.add(c)
        out: dict[str, set[int]] = {}
        todo = sorted(codes)
        for i in range(0, len(todo), 400):
            chunk = todo[i:i + 400]
            marks = ",".join("?" for _ in chunk)
            for r in conn.execute(
                f"""SELECT UPPER(r.room_code) AS code, m.user_id
                    FROM dg_collab_rooms r JOIN dg_collab_room_members m ON m.room_id = r.id
                    WHERE UPPER(r.room_code) IN ({marks}) AND m.invite_status IN ('joined', 'ready')""",
                chunk,
            ).fetchall():
                out.setdefault(str(r["code"]), set()).add(int(r["user_id"]))
        return out

    def _same_room(self, rooms: dict[str, set[int]] | None, code_a: Any, uid_a: int, code_b: Any, uid_b: int) -> bool:
        a, b = self._cm_code(code_a), self._cm_code(code_b)
        if not a or a != b or not rooms or int(uid_a) == int(uid_b):
            return False
        members = rooms.get(a) or set()
        return int(uid_a) in members and int(uid_b) in members

    def _cardmate_index(self, sers: list[dict[str, Any]]) -> dict[tuple[str, str], list[tuple[int, dict[str, Any], dict[str, Any]]]]:
        """Index every visible, already-serialized round that carries real detail by (date, course)."""
        idx: dict[tuple[str, str], list[tuple[int, dict[str, Any], dict[str, Any]]]] = {}
        for ser in sers:
            uid = int(ser.get("user_id") or 0)
            dg = ((ser.get("summary") or {}).get("disc_golf")) or {}
            for rd in (dg.get("recent_rounds") or []):
                if not isinstance(rd, dict) or rd.get("detail_state") == "cardmate":
                    continue
                det = rd.get("detail")
                if not isinstance(det, dict) or not det.get("scores"):
                    continue
                idx.setdefault((str(rd.get("date") or "").strip(), self._cm_norm(rd.get("course_name"))), []).append((uid, ser, rd))
        return idx

    def _attach_cardmate_detail(self, conn: sqlite3.Connection, ser: dict[str, Any], index: dict[tuple[str, str], list[tuple[int, dict[str, Any], dict[str, Any]]]], rooms: dict[str, set[int]] | None = None) -> int:
        """Fill rounds with no detail of their own from a cardmate's copy. Only from the account that tagged this round to me
        (the explicit "send my round" share) or from someone in the same Collab Room, and only when the evidence matches."""
        if not index:
            return 0
        sub_uid = int(ser.get("user_id") or 0)
        dg = ((ser.get("summary") or {}).get("disc_golf"))
        if not isinstance(dg, dict):
            return 0
        pending = [r for r in (dg.get("recent_rounds") or []) if isinstance(r, dict) and not r.get("detail") and r.get("detail_state") == "not_published"]
        if not pending:
            return 0
        tag_ids = sorted({int(r["from_shared_tag_id"]) for r in pending if str(r.get("from_shared_tag_id") or "").isdigit() and int(r["from_shared_tag_id"]) > 0})
        tagger: dict[int, int] = {}
        if tag_ids:
            try:
                marks = ",".join("?" for _ in tag_ids)
                for tr in conn.execute(f"SELECT id, from_user_id FROM shared_round_tags WHERE id IN ({marks})", tag_ids).fetchall():
                    tagger[int(tr["id"])] = int(tr["from_user_id"])
            except Exception:
                tagger = {}
        dn = str(ser.get("display_name") or "").strip()
        my_names = {self._cm_norm(ser.get("username")), self._cm_norm(dn), self._cm_norm(dn.split()[0] if dn.split() else "")}
        my_names.discard("")
        attached = 0
        for rnd in pending:
            pref_owner = tagger.get(int(rnd.get("from_shared_tag_id") or 0), 0)
            cands = [
                c for c in index.get((str(rnd.get("date") or "").strip(), self._cm_norm(rnd.get("course_name"))), [])
                if c[0] != sub_uid and ((pref_owner and c[0] == pref_owner) or self._same_room(rooms, rnd.get("collab_code"), sub_uid, c[2].get("collab_code"), c[0]))
            ]
            if not cands:
                continue
            my_hs = self._cm_ints(rnd.get("hole_scores"))
            my_total = int(rnd.get("total_score") or 0)
            # (score, owner id, owner serialized, owner round, row index in that round's card)
            best: list[tuple[int, int, dict[str, Any], dict[str, Any], int]] = []
            for (ouid, oser, orn) in cands:
                rows = (orn.get("detail") or {}).get("scores") or []
                for ri, sc in enumerate(rows):
                    if not isinstance(sc, dict):
                        continue
                    pts = 0
                    if my_hs and self._cm_ints(sc.get("hole_scores")) == my_hs:
                        pts += 100
                    if not sc.get("is_me") and self._cm_norm(sc.get("name")) in my_names:
                        pts += 10
                    if my_total > 0 and int(sc.get("total") or 0) == my_total:
                        pts += 5
                    # Accept only on real evidence: identical hole scores, a name match, or (as the sole candidate round) an equal total.
                    if pts >= 10 or (pts == 5 and len(cands) == 1):
                        best.append((pts + (1 if ouid == pref_owner else 0), ouid, oser, orn, ri))
            if not best:
                continue
            top = max(b[0] for b in best)
            tops = [b for b in best if b[0] == top]
            # One owner with several equally good cards/rows for this round -> ambiguous, attach nothing.
            if len({(b[1], id(b[3]), b[4]) for b in tops if b[1] == tops[0][1]}) > 1:
                continue
            tops.sort(key=lambda b: (b[1] != pref_owner, b[1]))
            _score, ouid, oser, orn, ri = tops[0]
            det = json.loads(json.dumps(orn["detail"]))
            owner_name = str(oser.get("display_name") or oser.get("username") or "A cardmate")
            for row in det.get("scores") or []:
                if row.get("is_me"):
                    nm = self._cm_norm(row.get("name"))
                    if nm in ("", "you", "me") or re.fullmatch(r"player\d+", nm):
                        row["name"] = owner_name[:40]
                row["is_me"] = False
            target = det["scores"][ri]
            target["is_me"] = True
            tnm = self._cm_norm(target.get("name"))
            if tnm in ("", "you", "me") or re.fullmatch(r"player\d+", tnm):
                target["name"] = (dn or str(ser.get("username") or "Player"))[:40]
            rnd["detail"] = det
            rnd["detail_state"] = "cardmate"
            rnd["detail_from"] = owner_name
            attached += 1
        return attached

    def _attach_cardmate_detail_for(self, conn: sqlite3.Connection, ser: dict[str, Any], viewer_id: int) -> None:
        """Member-profile view: build the index from every profile the viewer may see, then attach to this one."""
        dg = ((ser.get("summary") or {}).get("disc_golf")) or {}
        if not any(isinstance(r, dict) and not r.get("detail") and r.get("detail_state") == "not_published" for r in (dg.get("recent_rounds") or [])):
            return
        sers: list[dict[str, Any]] = []
        for row in conn.execute(
            """SELECT u.id AS user_id, u.username, cp.*
               FROM community_profiles cp
               JOIN users u ON u.id = cp.user_id
               WHERE cp.is_public = 1 AND u.status = 'approved'"""
        ).fetchall():
            rd2 = dict(row)
            uid2 = int(rd2["user_id"])
            if uid2 == int(ser.get("user_id") or 0):
                continue
            if uid2 != int(viewer_id) and not self._can_view_community_profile(conn, rd2, viewer_id):
                continue
            sers.append(self._serialize_community_row(rd2, include_detail=True, is_owner=(uid2 == int(viewer_id))))
        self._attach_cardmate_detail(conn, ser, self._cardmate_index(sers), self._collab_rooms_for(conn, sers + [ser]))

    # ── Round groups (one tab per player in the app) ─────────────────────────────────────────────
    # A round's detail is author-centred: every player's hole scores, but GPS shots only from the author. When several
    # people recorded the same round in the SAME COLLAB ROOM (each their own copy), build one participant list from
    # every copy the viewer may see. Outside a room nothing merges: a card's named players come only from that card. Each participant carries their OWN shots when their app
    # shared them, otherwise just the scorecard. Runtime only, never stored.
    def _cm_user_names(self, ser: dict[str, Any]) -> set[str]:
        dn = str(ser.get("display_name") or "").strip()
        names = {self._cm_norm(ser.get("username")), self._cm_norm(dn), self._cm_norm(dn.split()[0] if dn.split() else "")}
        names.discard("")
        return names

    @staticmethod
    def _cm_generic_name(nm: str) -> bool:
        return nm in ("", "you", "me") or bool(re.fullmatch(r"player\d+", nm))

    def _light_index(self, sers: list[dict[str, Any]]) -> dict[tuple[str, str], list[tuple[int, dict[str, Any], dict[str, Any]]]]:
        """Rounds with NO detail of their own (tag-merged or old apps), by (date, course). They carry no shots, but they prove
        which account a card row belongs to, so a guest row can be linked to its member."""
        idx: dict[tuple[str, str], list[tuple[int, dict[str, Any], dict[str, Any]]]] = {}
        for ser in sers:
            uid = int(ser.get("user_id") or 0)
            for rd in ((((ser.get("summary") or {}).get("disc_golf")) or {}).get("recent_rounds") or []):
                if not isinstance(rd, dict):
                    continue
                if isinstance(rd.get("detail"), dict) and rd.get("detail_state") != "cardmate":
                    continue
                idx.setdefault((str(rd.get("date") or "").strip(), self._cm_norm(rd.get("course_name"))), []).append((uid, ser, rd))
        return idx

    def _round_group_for(self, ser: dict[str, Any], rnd: dict[str, Any], index: dict[tuple[str, str], list[tuple[int, dict[str, Any], dict[str, Any]]]], light: dict[tuple[str, str], list[tuple[int, dict[str, Any], dict[str, Any]]]] | None = None, rooms: dict[str, set[int]] | None = None) -> dict[str, Any] | None:
        det = rnd.get("detail")
        if not isinstance(det, dict):
            return None
        rows = [r for r in (det.get("scores") or []) if isinstance(r, dict)]
        me_row = next((r for r in rows if r.get("is_me")), None)
        if not rows or me_row is None:
            return None
        sub_uid = int(ser.get("user_id") or 0)
        own = rnd.get("detail_state") != "cardmate"
        key = (str(rnd.get("date") or "").strip(), self._cm_norm(rnd.get("course_name")))
        # Only copies recorded in the SAME Collab Room may be combined with this round (see the Collab Room gate above).
        all_cands = [c for c in index.get(key, []) if self._same_room(rooms, rnd.get("collab_code"), sub_uid, c[2].get("collab_code"), c[0])]
        sub_hs = [h for h in (self._cm_ints(r.get("hole_scores")) for r in rows) if h]
        sub_other_names = {self._cm_norm(r.get("name")) for r in rows if not r.get("is_me")}
        sub_names = self._cm_user_names(ser)

        # 1) Which other accounts recorded this same round? Best copy per account; ties for one account are ambiguous -> skipped.
        best_by_uid: dict[int, list[tuple[int, dict[str, Any], dict[str, Any]]]] = {}
        best_pts: dict[int, int] = {}
        for (ouid, oser, orn) in all_cands:
            if ouid == sub_uid:
                continue
            orows = [r for r in ((orn.get("detail") or {}).get("scores") or []) if isinstance(r, dict)]
            if not any(r.get("is_me") for r in orows):
                continue
            pts = 0
            for r in orows:
                h = self._cm_ints(r.get("hole_scores"))
                if h and h in sub_hs:
                    pts += 100
                    break
            onames = self._cm_user_names(oser)
            if onames & {n for n in sub_other_names if not self._cm_generic_name(n)}:
                pts += 10
            if sub_names & {self._cm_norm(r.get("name")) for r in orows if not r.get("is_me") and not self._cm_generic_name(self._cm_norm(r.get("name")))}:
                pts += 10
            if pts < 10:
                continue
            if pts > best_pts.get(ouid, 0):
                best_pts[ouid] = pts
                best_by_uid[ouid] = [(ouid, oser, orn)]
            elif pts == best_pts.get(ouid, 0):
                best_by_uid[ouid].append((ouid, oser, orn))
        seeds = [v[0] for v in best_by_uid.values() if len(v) == 1]

        def _hs(row: dict[str, Any]) -> list[int]:
            out: list[int] = []
            for x in (row.get("hole_scores") or []):
                try:
                    out.append(int(x))
                except Exception:
                    out.append(0)
            return out

        parts: list[dict[str, Any]] = []

        def _user_part(uid: int, user: dict[str, Any], row: dict[str, Any], shots: list[Any], is_own_card: bool) -> dict[str, Any]:
            return {
                "user_id": uid, "username": str(user.get("username") or ""),
                "name": str(user.get("display_name") or user.get("username") or "Player")[:40],
                "avatar": str(user.get("avatar_emoji") or "\U0001F464")[:8],
                "is_author": uid == sub_uid, "hole_scores": _hs(row), "total": int(row.get("total") or 0), "ob": int(row.get("ob") or 0),
                "shots": [x for x in shots if isinstance(x, dict)] if is_own_card else [],
                "_names": self._cm_user_names(user),
            }

        parts.append(_user_part(sub_uid, ser, me_row, det.get("shots") or [], own))
        for (ouid, oser, orn) in seeds:
            orows = [r for r in ((orn.get("detail") or {}).get("scores") or []) if isinstance(r, dict)]
            orow = next((r for r in orows if r.get("is_me")), None)
            if orow is not None and not any(p["user_id"] == ouid for p in parts):
                parts.append(_user_part(ouid, oser, orow, (orn.get("detail") or {}).get("shots") or [], True))

        def _find(row: dict[str, Any]) -> dict[str, Any] | None:
            mid = int(row.get("member_id") or 0)
            if mid:
                for p in parts:
                    if p["user_id"] == mid:
                        return p
            h = self._cm_ints(row.get("hole_scores"))
            if h:
                for p in parts:
                    if self._cm_ints(p["hole_scores"]) == h:
                        return p
            nm = self._cm_norm(row.get("name"))
            if not self._cm_generic_name(nm):
                for p in parts:
                    if nm in p["_names"]:
                        return p
            return None

        sources: list[tuple[list[dict[str, Any]], bool]] = [([r for r in rows if not r.get("is_me")], True)]
        for (_ouid, _oser, orn) in seeds:
            sources.append(([r for r in ((orn.get("detail") or {}).get("scores") or []) if isinstance(r, dict) and not r.get("is_me")], False))
        for srows, _is_sub in sources:
            for row in srows:
                p = _find(row)
                nm = str(row.get("name") or "").strip()[:40]
                if p is not None:
                    if not p["hole_scores"] and _hs(row):
                        p["hole_scores"] = _hs(row)
                        p["total"] = p["total"] or int(row.get("total") or 0)
                    if p["user_id"] is None and nm and self._cm_generic_name(self._cm_norm(p["name"])) and not self._cm_generic_name(self._cm_norm(nm)):
                        p["name"] = nm
                    if p["user_id"] is None and nm:
                        p["_names"].add(self._cm_norm(nm))
                    continue
                if len(parts) >= 8:
                    continue
                mid = int(row.get("member_id") or 0)
                hinted = next(((u, us, rn2) for (u, us, rn2) in all_cands if u == mid and mid != sub_uid), None) if mid else None
                if hinted is not None and not any(q["user_id"] == mid for q in parts):
                    hrows = [r for r in ((hinted[2].get("detail") or {}).get("scores") or []) if isinstance(r, dict)]
                    hrow = next((r for r in hrows if r.get("is_me")), None)
                    if hrow is not None:
                        parts.append(_user_part(mid, hinted[1], hrow, (hinted[2].get("detail") or {}).get("shots") or [], True))
                        continue
                # Not in the same room: the author's own link still says WHO this row is (identity only), but that account's
                # separate round is never pulled in. The row keeps the scores typed on THIS card and carries no shots.
                if mid and mid != sub_uid and not any(q["user_id"] == mid for q in parts):
                    ident = next((us for (u, us, _r) in index.get(key, []) if u == mid), None) or next((us for (u, us, _r) in (light or {}).get(key, []) if u == mid), None)
                    if ident is not None:
                        parts.append({"user_id": mid, "username": str(ident.get("username") or ""),
                                      "name": str(ident.get("display_name") or ident.get("username") or nm or "Player")[:40],
                                      "avatar": str(ident.get("avatar_emoji") or "\U0001F464")[:8], "is_author": False,
                                      "hole_scores": _hs(row), "total": int(row.get("total") or 0), "ob": int(row.get("ob") or 0), "shots": [],
                                      "_names": self._cm_user_names(ident) | ({self._cm_norm(nm)} - {""})})
                        continue
                parts.append({"user_id": None, "username": "", "name": nm or f"Player {len(parts) + 1}", "avatar": "", "is_author": False,
                              "hole_scores": _hs(row), "total": int(row.get("total") or 0), "ob": int(row.get("ob") or 0), "shots": [],
                              "_names": {self._cm_norm(nm)} - {""}})
        # Link leftover guest rows to members who have a matching round but shared no detail (identity only, no shots).
        if light:
            used = {p["user_id"] for p in parts if p["user_id"]}
            for p in parts:
                if p["user_id"] is not None:
                    continue
                h = self._cm_ints(p["hole_scores"])
                pn = self._cm_norm(p["name"])
                hits = []
                for (u, us, lr) in light.get(key, []):
                    if u in used or u == sub_uid:
                        continue
                    lh = self._cm_ints(lr.get("hole_scores"))
                    if (h and lh == h) or (not self._cm_generic_name(pn) and pn in self._cm_user_names(us) and int(lr.get("total_score") or 0) == p["total"] > 0):
                        hits.append((u, us))
                if len(hits) == 1:
                    u, us = hits[0]
                    used.add(u)
                    p.update({"user_id": u, "username": str(us.get("username") or ""), "name": str(us.get("display_name") or us.get("username") or p["name"])[:40],
                              "avatar": str(us.get("avatar_emoji") or "\U0001F464")[:8]})
        if len(parts) < 2:
            return None
        for p in parts:
            p.pop("_names", None)
            shots = p["shots"]
            p["has_gps"] = any(x.get("lat") is not None and x.get("lng") is not None for x in shots)
            p["shots_count"] = len(shots)
            p["source"] = "own" if shots or p["user_id"] in {sub_uid if own else -1, *[u for (u, _s, _r) in seeds]} else "scorecard"
        # Course layout: fill pins/pars from the best copy when the subject's own detail lacks them.
        if not det.get("pins"):
            best_pins: dict[str, Any] = {}
            for (_u, _s, orn) in seeds:
                pn = (orn.get("detail") or {}).get("pins") or {}
                if isinstance(pn, dict) and len(pn) > len(best_pins):
                    best_pins = pn
            if best_pins:
                det["pins"] = json.loads(json.dumps(best_pins))
        if not det.get("pars"):
            for (_u, _s, orn) in seeds:
                pr = (orn.get("detail") or {}).get("pars")
                if isinstance(pr, list) and pr:
                    det["pars"] = list(pr)
                    break
        parts.sort(key=lambda p: (not p["is_author"], not p["has_gps"], p["user_id"] is None))
        return {"players": parts, "any_gps": any(p["has_gps"] for p in parts)}

    def _attach_round_groups(self, ser: dict[str, Any], index: dict[tuple[str, str], list[tuple[int, dict[str, Any], dict[str, Any]]]], limit: int = 25, light: dict[tuple[str, str], list[tuple[int, dict[str, Any], dict[str, Any]]]] | None = None, rooms: dict[str, set[int]] | None = None) -> int:
        dg = ((ser.get("summary") or {}).get("disc_golf"))
        if not isinstance(dg, dict) or not index:
            return 0
        n = 0
        for rnd in (dg.get("recent_rounds") or [])[:limit]:
            if not isinstance(rnd, dict) or not isinstance(rnd.get("detail"), dict):
                continue
            try:
                grp = self._round_group_for(ser, rnd, index, light, rooms)
            except Exception:
                grp = None
            if grp:
                rnd["detail"]["group"] = grp
                n += 1
        return n

    def _attach_round_groups_for(self, conn: sqlite3.Connection, ser: dict[str, Any], viewer_id: int) -> None:
        """Member-profile view: index every profile the viewer may see, INCLUDING the one being viewed, then group its rounds."""
        dg = ((ser.get("summary") or {}).get("disc_golf")) or {}
        if not any(isinstance(r, dict) and isinstance(r.get("detail"), dict) for r in (dg.get("recent_rounds") or [])):
            return
        sers: list[dict[str, Any]] = [ser]
        for row in conn.execute(
            """SELECT u.id AS user_id, u.username, cp.*
               FROM community_profiles cp
               JOIN users u ON u.id = cp.user_id
               WHERE cp.is_public = 1 AND u.status = 'approved'"""
        ).fetchall():
            rd2 = dict(row)
            uid2 = int(rd2["user_id"])
            if uid2 == int(ser.get("user_id") or 0):
                continue
            if uid2 != int(viewer_id) and not self._can_view_community_profile(conn, rd2, viewer_id):
                continue
            sers.append(self._serialize_community_row(rd2, include_detail=True, is_owner=(uid2 == int(viewer_id))))
        self._attach_round_groups(ser, self._cardmate_index(sers), light=self._light_index(sers), rooms=self._collab_rooms_for(conn, sers))

    def get_community_profile(self, conn: sqlite3.Connection, user_id: int) -> dict[str, Any]:
        row = conn.execute(
            """SELECT u.id AS user_id, u.username, cp.is_public, cp.display_name, cp.avatar_emoji, cp.bio,
                      cp.share_disc_golf, cp.share_running, cp.share_wellness,
                      cp.visibility_mode, cp.share_dg_bag, cp.share_dg_extras, cp.share_dg_rounds,
                      cp.share_dg_round_players, cp.share_dg_round_detail, cp.share_dg_partial_rounds, cp.share_dg_courses, cp.share_runs_detail,
                      cp.share_running_shoes, cp.share_prs, cp.share_goals_habits,
                      cp.show_on_leaderboards, cp.allow_follows, cp.hide_from_directory,
                      cp.allow_round_tags, cp.auto_accept_round_tags, cp.share_auto_publish,
                      cp.allow_kudos, cp.allow_comments, cp.notify_social,
                      COALESCE(cp.summary_json, '{}') AS summary_json,
                      COALESCE(cp.updated_at, '') AS updated_at
               FROM users u
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE u.id = ?""",
            (int(user_id),),
        ).fetchone()
        if not row:
            return {
                "user_id": int(user_id),
                "username": "",
                "display_name": "",
                "avatar_emoji": "👤",
                "bio": "",
                "is_public": True,
                "visibility_mode": "server",
                "share_disc_golf": True,
                "share_running": True,
                "share_wellness": True,
                "share_dg_bag": True,
                "share_dg_extras": True,
                "share_dg_rounds": True,
                "share_dg_round_players": True,
                "share_dg_round_detail": True,
                "share_dg_partial_rounds": True,
                "share_dg_courses": True,
                "share_runs_detail": True,
                "share_running_shoes": True,
                "share_prs": True,
                "share_goals_habits": True,
                "show_on_leaderboards": True,
                "allow_follows": True,
                "hide_from_directory": False,
                "allow_round_tags": True,
                "auto_accept_round_tags": True,
                "share_auto_publish": True,
                "allow_kudos": True,
                "allow_comments": True,
                "notify_social": True,
                "summary": {},
                "updated_at": "",
            }
        if row["is_public"] is None:
            conn.execute(
                """INSERT OR IGNORE INTO community_profiles (
                       user_id, display_name, is_public, visibility_mode,
                       share_disc_golf, share_dg_rounds, share_running, share_runs_detail,
                       show_on_leaderboards, share_auto_publish, updated_at
                   ) VALUES (?, ?, 1, 'server', 1, 1, 1, 1, 1, 1, ?)""",
                (int(user_id), str(row["username"] or ""), now_iso()),
            )
            row = conn.execute(
                """SELECT u.id AS user_id, u.username, cp.is_public, cp.display_name, cp.avatar_emoji, cp.bio,
                          cp.share_disc_golf, cp.share_running, cp.share_wellness,
                          cp.visibility_mode, cp.share_dg_bag, cp.share_dg_extras, cp.share_dg_rounds,
                          cp.share_dg_round_players, cp.share_dg_round_detail, cp.share_dg_partial_rounds, cp.share_dg_courses, cp.share_runs_detail,
                          cp.share_running_shoes, cp.share_prs, cp.share_goals_habits,
                          cp.show_on_leaderboards, cp.allow_follows, cp.hide_from_directory,
                          cp.allow_round_tags, cp.auto_accept_round_tags, cp.share_auto_publish,
                          cp.allow_kudos, cp.allow_comments, cp.notify_social,
                          COALESCE(cp.summary_json, '{}') AS summary_json,
                          COALESCE(cp.updated_at, '') AS updated_at
                   FROM users u
                   LEFT JOIN community_profiles cp ON cp.user_id = u.id
                   WHERE u.id = ?""",
                (int(user_id),),
            ).fetchone()
        ser_me = self._serialize_community_row(row, include_detail=True, is_owner=True)
        try:
            self._attach_kudos_totals(ser_me, self.kudos_totals(conn), True)
        except Exception:
            pass
        return ser_me

    def upsert_community_profile(self, conn: sqlite3.Connection, user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        cur = self.get_community_profile(conn, user_id)
        is_pub = bool(payload["is_public"]) if "is_public" in payload else cur["is_public"]
        vis = str(payload.get("visibility_mode", cur.get("visibility_mode") or "server") or "server").strip().lower()
        if vis not in ("private", "friends", "server"):
            vis = "server"
        if vis == "private":
            is_pub = False
        display_name = str(payload.get("display_name", cur["display_name"]) or "").strip()[:48]
        avatar_emoji = str(payload.get("avatar_emoji", cur["avatar_emoji"]) or "👤").strip()[:8] or "👤"
        bio = str(payload.get("bio", cur["bio"]) or "").strip()[:140]
        flags: dict[str, bool] = {}
        for k in self._COMM_PRIV_COLS:
            flags[k] = bool(payload[k]) if k in payload else bool(cur.get(k, k in ("allow_follows", "allow_round_tags", "auto_accept_round_tags", "share_auto_publish", "allow_kudos", "allow_comments", "notify_social", "share_dg_partial_rounds")))

        incoming_sum = payload.get("summary")
        if not isinstance(incoming_sum, dict):
            incoming_sum = cur.get("summary") or {}

        # Strictly strip any category/sub-field the user opted out of (or wipe everything when private)
        clean_sum: dict[str, Any] = {}
        if is_pub:
            if (flags["share_disc_golf"] or flags["share_dg_bag"]) and isinstance(incoming_sum.get("disc_golf"), dict):
                dg_in = incoming_sum["disc_golf"]
                dg_out: dict[str, Any] = {}
                if flags["share_disc_golf"]:
                    for k in ("rounds_count", "rounds_18_count", "non_18_count", "holes_played", "avg_score", "avg_diff", "best_score", "best_diff", "aces", "birdies", "favorite_course"):
                        if k in dg_in:
                            dg_out[k] = dg_in[k]
                    if flags["share_dg_rounds"] and isinstance(dg_in.get("recent_rounds"), list):
                        rds = []
                        for rd in dg_in["recent_rounds"][:50]:
                            if not isinstance(rd, dict):
                                continue
                            if rd.get("exclude_from_stats"):
                                continue
                            is_part = self._round_is_partial(rd)
                            if is_part and not flags["share_dg_partial_rounds"]:
                                continue
                            rc = dict(rd)
                            if is_part:
                                rc["is_partial"] = True
                            self._clean_collab_code(rc)
                            if not flags["share_dg_round_players"]:
                                rc.pop("players", None)
                                rc.pop("self_player", None)
                            cd = self._clean_round_detail(rc.get("detail"), flags["share_dg_round_players"]) if flags["share_dg_round_detail"] else None
                            if cd:
                                rc["detail"] = cd
                                rc["detail_state"] = "shared"
                            else:
                                rc.pop("detail", None)
                                # Tell viewers WHY there is no detail: the author switched it off vs. it simply was not published (old app, size, or older than the newest rounds).
                                rc["detail_state"] = "author_off" if not flags["share_dg_round_detail"] else "not_published"
                            rds.append(rc)
                        dg_out["recent_rounds"] = rds
                    if flags["share_dg_courses"] and isinstance(dg_in.get("course_stats"), list):
                        dg_out["course_stats"] = dg_in["course_stats"][:40]
                    if flags["share_prs"] and isinstance(dg_in.get("recent_aces"), list):
                        dg_out["recent_aces"] = dg_in["recent_aces"][:20]
                if flags["share_dg_bag"] and isinstance(dg_in.get("bag"), dict):
                    b_in = dg_in["bag"]
                    discs = []
                    for dc in (b_in.get("discs") or [])[:150]:
                        if not isinstance(dc, dict):
                            continue
                        if str(dc.get("status") or "in_bag") == "backup" and not flags["share_dg_extras"]:
                            continue
                        # Never store photos or purchase prices server-side
                        dc_clean = {k: v for k, v in dc.items() if k not in ("photo_data", "price", "notes")}
                        discs.append(dc_clean)
                    dg_out["bag"] = {
                        "in_bag_count": int(b_in.get("in_bag_count") or 0),
                        "extras_count": int(b_in.get("extras_count") or 0) if flags["share_dg_extras"] else 0,
                        "categories": b_in.get("categories") or {},
                        "stabilities": b_in.get("stabilities") or {},
                        "discs": discs,
                    }
                if dg_out:
                    clean_sum["disc_golf"] = dg_out
            if flags["share_running"] and isinstance(incoming_sum.get("running"), dict):
                rn_in = incoming_sum["running"]
                rn_out: dict[str, Any] = {}
                for k in ("runs_count", "total_miles", "longest_run_mi", "avg_pace_sec", "avg_pace_str"):
                    if k in rn_in:
                        rn_out[k] = rn_in[k]
                if flags["share_runs_detail"] and isinstance(rn_in.get("recent_runs"), list):
                    rn_out["recent_runs"] = rn_in["recent_runs"][:40]
                if flags["share_running_shoes"] and isinstance(rn_in.get("shoes"), list):
                    rn_out["shoes"] = [
                        {k: v for k, v in sh.items() if k not in ("price", "photo_data")}
                        for sh in rn_in["shoes"][:25] if isinstance(sh, dict)
                    ]
                if flags["share_prs"] and isinstance(rn_in.get("prs"), dict):
                    rn_out["prs"] = dict(rn_in["prs"])
                clean_sum["running"] = rn_out
            if (flags["share_wellness"] or flags["share_goals_habits"]) and isinstance(incoming_sum.get("wellness"), dict):
                clean_sum["wellness"] = dict(incoming_sum["wellness"])

        sum_json = self._fit_summary_json(clean_sum)
        now_s = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
        conn.execute(
            """INSERT INTO community_profiles (
                   user_id, is_public, visibility_mode, display_name, avatar_emoji, bio,
                   share_disc_golf, share_running, share_wellness,
                   share_dg_bag, share_dg_extras, share_dg_rounds, share_dg_round_players, share_dg_round_detail, share_dg_partial_rounds, share_dg_courses,
                   share_runs_detail, share_running_shoes, share_prs, share_goals_habits,
                   show_on_leaderboards, allow_follows, hide_from_directory, allow_round_tags, auto_accept_round_tags, share_auto_publish,
                   allow_kudos, allow_comments, notify_social,
                   summary_json, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(user_id) DO UPDATE SET
                   is_public=excluded.is_public,
                   visibility_mode=excluded.visibility_mode,
                   display_name=excluded.display_name,
                   avatar_emoji=excluded.avatar_emoji,
                   bio=excluded.bio,
                   share_disc_golf=excluded.share_disc_golf,
                   share_running=excluded.share_running,
                   share_wellness=excluded.share_wellness,
                   share_dg_bag=excluded.share_dg_bag,
                   share_dg_extras=excluded.share_dg_extras,
                   share_dg_rounds=excluded.share_dg_rounds,
                   share_dg_round_players=excluded.share_dg_round_players,
                   share_dg_round_detail=excluded.share_dg_round_detail,
                   share_dg_partial_rounds=excluded.share_dg_partial_rounds,
                   share_dg_courses=excluded.share_dg_courses,
                   share_runs_detail=excluded.share_runs_detail,
                   share_running_shoes=excluded.share_running_shoes,
                   share_prs=excluded.share_prs,
                   share_goals_habits=excluded.share_goals_habits,
                   show_on_leaderboards=excluded.show_on_leaderboards,
                   allow_follows=excluded.allow_follows,
                   hide_from_directory=excluded.hide_from_directory,
                   allow_round_tags=excluded.allow_round_tags,
                   auto_accept_round_tags=excluded.auto_accept_round_tags,
                   share_auto_publish=excluded.share_auto_publish,
                   allow_kudos=excluded.allow_kudos,
                   allow_comments=excluded.allow_comments,
                   notify_social=excluded.notify_social,
                   summary_json=excluded.summary_json,
                   updated_at=excluded.updated_at""",
            (
                int(user_id),
                1 if is_pub else 0,
                vis,
                display_name,
                avatar_emoji,
                bio,
                1 if flags["share_disc_golf"] else 0,
                1 if flags["share_running"] else 0,
                1 if flags["share_wellness"] else 0,
                1 if flags["share_dg_bag"] else 0,
                1 if flags["share_dg_extras"] else 0,
                1 if flags["share_dg_rounds"] else 0,
                1 if flags["share_dg_round_players"] else 0,
                1 if flags["share_dg_round_detail"] else 0,
                1 if flags["share_dg_partial_rounds"] else 0,
                1 if flags["share_dg_courses"] else 0,
                1 if flags["share_runs_detail"] else 0,
                1 if flags["share_running_shoes"] else 0,
                1 if flags["share_prs"] else 0,
                1 if flags["share_goals_habits"] else 0,
                1 if flags["show_on_leaderboards"] else 0,
                1 if flags["allow_follows"] else 0,
                1 if flags["hide_from_directory"] else 0,
                1 if flags["allow_round_tags"] else 0,
                1 if flags["auto_accept_round_tags"] else 0,
                1 if flags["share_auto_publish"] else 0,
                1 if flags["allow_kudos"] else 0,
                1 if flags["allow_comments"] else 0,
                1 if flags["notify_social"] else 0,
                sum_json,
                now_s,
            ),
        )
        return self.get_community_profile(conn, user_id)

    def _follow_status_map(self, conn: sqlite3.Connection, viewer_id: int) -> tuple[dict[int, str], set[int]]:
        outgoing: dict[int, str] = {}
        incoming: set[int] = set()
        for r in conn.execute("SELECT followee_id, status FROM community_follows WHERE follower_id = ?", (int(viewer_id),)).fetchall():
            outgoing[int(r["followee_id"])] = str(r["status"])
        for r in conn.execute("SELECT follower_id FROM community_follows WHERE followee_id = ? AND status = 'accepted'", (int(viewer_id),)).fetchall():
            incoming.add(int(r["follower_id"]))
        return outgoing, incoming

    def list_public_community_members(self, conn: sqlite3.Connection, viewer_user_id: int | None = None) -> list[dict[str, Any]]:
        # Ensure every approved account has a profile row with explicit social-ON defaults (ignores legacy DDL defaults)
        conn.execute(
            """INSERT OR IGNORE INTO community_profiles (
                   user_id, display_name, is_public, visibility_mode,
                   share_disc_golf, share_dg_rounds, share_running, share_runs_detail,
                   show_on_leaderboards, share_auto_publish, updated_at
               )
               SELECT id, username, 1, 'server', 1, 1, 1, 1, 1, 1, ?
               FROM users WHERE status = 'approved'""",
            (now_iso(),),
        )
        # Ensure any already-approved shared round tags are reflected in each recipient's social summary
        try:
            t_users = conn.execute(
                "SELECT DISTINCT to_user_id FROM shared_round_tags WHERE status = 'approved'"
            ).fetchall()
            for tu in t_users:
                self._backfill_approved_tags_into_profile(conn, int(tu["to_user_id"]))
        except Exception:
            pass
        rows = conn.execute(
            """SELECT u.id AS user_id, u.username, cp.*,
                      (SELECT COUNT(*) FROM community_follows f WHERE f.followee_id = u.id AND f.status = 'accepted') AS followers_count
               FROM community_profiles cp
               JOIN users u ON u.id = cp.user_id
               WHERE cp.is_public = 1 AND u.status = 'approved'
               ORDER BY LOWER(COALESCE(NULLIF(cp.display_name, ''), u.username)) ASC"""
        ).fetchall()
        out_map, in_set = self._follow_status_map(conn, viewer_user_id) if viewer_user_id else ({}, set())
        k_tot = self.kudos_totals(conn)
        result: list[dict[str, Any]] = []
        for r in rows:
            rd = dict(r)
            tuid = int(rd["user_id"])
            is_owner = viewer_user_id is not None and tuid == int(viewer_user_id)
            if bool(rd.get("hide_from_directory")) and not is_owner and out_map.get(tuid) != "accepted":
                continue
            can_full = True if viewer_user_id is None else self._can_view_community_profile(conn, rd, viewer_user_id)
            ser = self._serialize_community_row(rd, include_detail=False, is_owner=is_owner)
            if not can_full:
                ser["summary"] = {}
                ser["locked_friends_only"] = True
            else:
                ser["locked_friends_only"] = False
            ser["followers_count"] = int(rd.get("followers_count") or 0)
            ser["follow_status"] = out_map.get(tuid, "")
            ser["is_following"] = out_map.get(tuid) == "accepted"
            ser["is_mutual"] = out_map.get(tuid) == "accepted" and tuid in in_set
            ser["is_self"] = bool(is_owner)
            ser["is_dummy"] = False
            self._attach_kudos_totals(ser, k_tot, bool(is_owner))
            result.append(ser)
        # Also include unclaimed dummy placeholder players so anyone can compare against them immediately
        try:
            d_rows = conn.execute(
                "SELECT * FROM dummy_players WHERE claimed_user_id IS NULL ORDER BY LOWER(display_name) ASC"
            ).fetchall()
            for dr in d_rows:
                result.append(self._serialize_dummy_player(dr, include_detail=False))
        except Exception:
            pass
        return result

    def get_public_community_member(self, conn: sqlite3.Connection, target_user_id: int, viewer_user_id: int) -> dict[str, Any] | None:
        if int(target_user_id) < 0:
            dr = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (-int(target_user_id),)).fetchone()
            if not dr:
                return None
            if dr["claimed_user_id"] is not None:
                real = self.get_public_community_member(conn, int(dr["claimed_user_id"]), viewer_user_id)
                if real:
                    real["claimed_from_dummy_id"] = int(dr["id"])
                    return real
            return self._serialize_dummy_player(dr, include_detail=True)
        row = conn.execute(
            """SELECT u.id AS user_id, u.username, cp.*,
                      (SELECT COUNT(*) FROM community_follows f WHERE f.followee_id = u.id AND f.status = 'accepted') AS followers_count
               FROM community_profiles cp
               JOIN users u ON u.id = cp.user_id
               WHERE cp.user_id = ? AND u.status = 'approved'""",
            (int(target_user_id),),
        ).fetchone()
        if not row:
            return None
        try:
            self._backfill_approved_tags_into_profile(conn, int(target_user_id))
            row = conn.execute(
                """SELECT u.id AS user_id, u.username, cp.*,
                          (SELECT COUNT(*) FROM community_follows f WHERE f.followee_id = u.id AND f.status = 'accepted') AS followers_count
                   FROM community_profiles cp
                   JOIN users u ON u.id = cp.user_id
                   WHERE cp.user_id = ? AND u.status = 'approved'""",
                (int(target_user_id),),
            ).fetchone()
        except Exception:
            pass
        rd = dict(row)
        is_owner = int(target_user_id) == int(viewer_user_id)
        if not is_owner and not self._can_view_community_profile(conn, rd, viewer_user_id):
            return None
        ser = self._serialize_community_row(rd, include_detail=True, is_owner=is_owner)
        try:
            self._attach_cardmate_detail_for(conn, ser, int(viewer_user_id))
        except Exception:
            pass
        try:
            self._attach_round_groups_for(conn, ser, int(viewer_user_id))
        except Exception:
            pass
        out_map, in_set = self._follow_status_map(conn, viewer_user_id)
        ser["followers_count"] = int(rd.get("followers_count") or 0)
        ser["follow_status"] = out_map.get(int(target_user_id), "")
        ser["is_following"] = out_map.get(int(target_user_id)) == "accepted"
        ser["is_mutual"] = out_map.get(int(target_user_id)) == "accepted" and int(target_user_id) in in_set
        ser["reactions"] = self.get_reactions_for_user(conn, int(target_user_id), int(viewer_user_id))
        self._attach_kudos_totals(ser, self.kudos_totals(conn), is_owner)
        return ser

    def follow_community_member(self, conn: sqlite3.Connection, follower_id: int, followee_id: int) -> dict[str, Any]:
        if int(followee_id) < 0:
            raise ValueError("Unclaimed placeholder players cannot be followed until they sign up.")
        if int(follower_id) == int(followee_id):
            raise ValueError("You cannot follow yourself.")
        target = conn.execute(
            """SELECT u.id, u.status, COALESCE(cp.is_public, 0) AS is_public,
                      COALESCE(cp.visibility_mode, 'server') AS visibility_mode,
                      COALESCE(cp.allow_follows, 1) AS allow_follows
               FROM users u LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE u.id = ?""",
            (int(followee_id),),
        ).fetchone()
        if not target or str(target["status"]) != "approved":
            raise ValueError("Member not found.")
        if not bool(target["allow_follows"]):
            raise ValueError("This member has disabled new follow requests.")
        vis = str(target["visibility_mode"] or "server").lower()
        status = "pending" if (vis == "friends" or not bool(target["is_public"])) else "accepted"
        conn.execute(
            """INSERT INTO community_follows (follower_id, followee_id, status, created_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(follower_id, followee_id) DO UPDATE SET status=excluded.status""",
            (int(follower_id), int(followee_id), status, now_iso()),
        )
        return {"ok": True, "followee_id": int(followee_id), "status": status}

    def unfollow_community_member(self, conn: sqlite3.Connection, follower_id: int, followee_id: int) -> bool:
        cur = conn.execute("DELETE FROM community_follows WHERE follower_id = ? AND followee_id = ?", (int(follower_id), int(followee_id)))
        return cur.rowcount > 0

    def respond_follow_request(self, conn: sqlite3.Connection, owner_id: int, follower_id: int, action: str) -> dict[str, Any]:
        act = str(action or "").strip().lower()
        if act in ("approve", "accept"):
            cur = conn.execute(
                "UPDATE community_follows SET status = 'accepted' WHERE followee_id = ? AND follower_id = ?",
                (int(owner_id), int(follower_id)),
            )
            if cur.rowcount == 0:
                raise ValueError("Follow request not found.")
            return {"ok": True, "status": "accepted"}
        conn.execute("DELETE FROM community_follows WHERE followee_id = ? AND follower_id = ?", (int(owner_id), int(follower_id)))
        return {"ok": True, "status": "declined"}

    def list_community_follows(self, conn: sqlite3.Connection, user_id: int) -> dict[str, Any]:
        def _q(sql: str) -> list[dict[str, Any]]:
            return [dict(r) for r in conn.execute(sql, (int(user_id),)).fetchall()]
        following = _q(
            """SELECT u.id AS user_id, u.username, COALESCE(cp.display_name, '') AS display_name,
                      COALESCE(cp.avatar_emoji, '👤') AS avatar_emoji, f.status, f.created_at
               FROM community_follows f
               JOIN users u ON u.id = f.followee_id
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE f.follower_id = ? ORDER BY f.created_at DESC"""
        )
        followers = _q(
            """SELECT u.id AS user_id, u.username, COALESCE(cp.display_name, '') AS display_name,
                      COALESCE(cp.avatar_emoji, '👤') AS avatar_emoji, f.status, f.created_at
               FROM community_follows f
               JOIN users u ON u.id = f.follower_id
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE f.followee_id = ? AND f.status = 'accepted' ORDER BY f.created_at DESC"""
        )
        pending = _q(
            """SELECT u.id AS user_id, u.username, COALESCE(cp.display_name, '') AS display_name,
                      COALESCE(cp.avatar_emoji, '👤') AS avatar_emoji, f.status, f.created_at
               FROM community_follows f
               JOIN users u ON u.id = f.follower_id
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE f.followee_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC"""
        )
        return {"following": following, "followers": followers, "pending_requests": pending}

    def get_reactions_for_user(self, conn: sqlite3.Connection, target_user_id: int, viewer_user_id: int) -> dict[str, Any]:
        rows = conn.execute(
            "SELECT item_key, emoji, actor_user_id FROM community_reactions WHERE target_user_id = ?",
            (int(target_user_id),),
        ).fetchall()
        out: dict[str, dict[str, Any]] = {}
        for r in rows:
            ik = str(r["item_key"])
            em = str(r["emoji"])
            bucket = out.setdefault(ik, {})
            entry = bucket.setdefault(em, {"count": 0, "mine": False})
            entry["count"] += 1
            if int(r["actor_user_id"]) == int(viewer_user_id):
                entry["mine"] = True
        return out

    def toggle_community_reaction(self, conn: sqlite3.Connection, actor_id: int, target_user_id: int, item_key: str, emoji: str) -> dict[str, Any]:
        if int(target_user_id) < 0:
            raise ValueError("Reactions are only enabled for signed-up accounts.")
        ik = str(item_key or "").strip()[:80]
        em = str(emoji or "🔥").strip()[:8]
        if not ik:
            raise ValueError("item_key is required.")
        if em not in self._COMM_EMOJIS:
            raise ValueError("Unsupported reaction emoji.")
        if int(actor_id) == int(target_user_id) and em == self.KUDOS_EMOJI:
            raise ValueError("You can't give kudos to your own post.")
        if int(actor_id) != int(target_user_id) and not self._social_prefs(conn, int(target_user_id))["allow_kudos"]:
            raise PermissionError("This member has turned off kudos.")
        exists = conn.execute(
            "SELECT id FROM community_reactions WHERE target_user_id = ? AND item_key = ? AND actor_user_id = ? AND emoji = ?",
            (int(target_user_id), ik, int(actor_id), em),
        ).fetchone()
        if exists:
            conn.execute("DELETE FROM community_reactions WHERE id = ?", (int(exists["id"]),))
            active = False
        else:
            conn.execute(
                "INSERT INTO community_reactions (target_user_id, item_key, actor_user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)",
                (int(target_user_id), ik, int(actor_id), em, now_iso()),
            )
            active = True
        cnt = int(conn.execute(
            "SELECT COUNT(*) FROM community_reactions WHERE target_user_id = ? AND item_key = ? AND emoji = ?",
            (int(target_user_id), ik, em),
        ).fetchone()[0])
        if active and em == self.KUDOS_EMOJI and int(actor_id) != int(target_user_id) and self._social_prefs(conn, int(target_user_id))["notify_social"]:
            self._notify_kudos(conn, int(target_user_id))
        return {"ok": True, "active": active, "emoji": em, "count": cnt, "item_key": ik}

    def list_community_comments(self, conn: sqlite3.Connection, target_user_id: int, item_key: str) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT c.id, c.target_user_id, c.item_key, c.author_user_id, c.body, c.created_at,
                      u.username, COALESCE(cp.display_name, '') AS display_name, COALESCE(cp.avatar_emoji, '👤') AS avatar_emoji
               FROM community_comments c
               JOIN users u ON u.id = c.author_user_id
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE c.target_user_id = ? AND c.item_key = ?
               ORDER BY c.id ASC LIMIT 100""",
            (int(target_user_id), str(item_key or "")[:80]),
        ).fetchall()
        return [dict(r) for r in rows]

    def add_community_comment(self, conn: sqlite3.Connection, author_id: int, target_user_id: int, item_key: str, body: str) -> dict[str, Any]:
        if int(target_user_id) < 0:
            raise ValueError("Comments are only enabled for signed-up accounts.")
        ik = str(item_key or "").strip()[:80]
        txt = str(body or "").strip()[:240]
        if not ik or not txt:
            raise ValueError("Comment text is required.")
        if int(author_id) != int(target_user_id) and not self._social_prefs(conn, int(target_user_id))["allow_comments"]:
            raise PermissionError("This member has turned off comments.")
        cur = conn.execute(
            "INSERT INTO community_comments (target_user_id, item_key, author_user_id, body, created_at) VALUES (?, ?, ?, ?, ?)",
            (int(target_user_id), ik, int(author_id), txt, now_iso()),
        )
        conn.execute(
            """DELETE FROM community_comments WHERE target_user_id = ? AND item_key = ?
               AND id NOT IN (SELECT id FROM community_comments WHERE target_user_id = ? AND item_key = ? ORDER BY id DESC LIMIT 100)""",
            (int(target_user_id), ik, int(target_user_id), ik),
        )
        row = conn.execute(
            """SELECT c.id, c.target_user_id, c.item_key, c.author_user_id, c.body, c.created_at,
                      u.username, COALESCE(cp.display_name, '') AS display_name, COALESCE(cp.avatar_emoji, '👤') AS avatar_emoji
               FROM community_comments c JOIN users u ON u.id = c.author_user_id
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE c.id = ?""",
            (int(cur.lastrowid),),
        ).fetchone()
        if int(author_id) != int(target_user_id) and self._social_prefs(conn, int(target_user_id))["notify_social"]:
            try:
                who = self._display_name_of(conn, int(author_id))
                snip = txt if len(txt) <= 80 else txt[:79] + "…"
                self.create_notification(
                    conn, title="💬 New comment", message=f"{who} commented on your {self._kudos_kind(ik)}: “{snip}”",
                    severity="info", category="social_comment", audience="user", target_user_id=int(target_user_id),
                    created_by=None, expires_hours=72,
                )
            except Exception:
                pass
        return dict(row) if row else {}

    def delete_community_comment(self, conn: sqlite3.Connection, comment_id: int, actor_id: int, is_admin: bool = False) -> bool:
        row = conn.execute("SELECT id, author_user_id, target_user_id FROM community_comments WHERE id = ?", (int(comment_id),)).fetchone()
        if not row:
            return False
        if not is_admin and int(actor_id) not in (int(row["author_user_id"]), int(row["target_user_id"])):
            raise PermissionError("You can only delete your own comments or comments on your profile.")
        conn.execute("DELETE FROM community_comments WHERE id = ?", (int(comment_id),))
        return True

    def build_community_feed(self, conn: sqlite3.Connection, viewer_id: int, filt: str = "all", limit: int = 60) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT u.id AS user_id, u.username, cp.*
               FROM community_profiles cp
               JOIN users u ON u.id = cp.user_id
               WHERE cp.is_public = 1 AND u.status = 'approved'"""
        ).fetchall()
        out_map, _ = self._follow_status_map(conn, viewer_id)
        f = str(filt or "all").strip().lower()
        items: list[dict[str, Any]] = []
        cmt_counts = {
            (int(r["target_user_id"]), str(r["item_key"])): int(r["cnt"])
            for r in conn.execute("SELECT target_user_id, item_key, COUNT(*) AS cnt FROM community_comments GROUP BY target_user_id, item_key").fetchall()
        }
        kudos_map: dict[tuple[int, str], dict[str, Any]] = {}
        for kr in conn.execute(
            """SELECT r.target_user_id, r.item_key, r.actor_user_id, COALESCE(NULLIF(cp.display_name, ''), u.username) AS nm
               FROM community_reactions r JOIN users u ON u.id = r.actor_user_id
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE r.emoji = ? AND r.actor_user_id != r.target_user_id ORDER BY r.id DESC""",
            (self.KUDOS_EMOJI,),
        ).fetchall():
            kb = kudos_map.setdefault((int(kr["target_user_id"]), str(kr["item_key"])), {"count": 0, "mine": False, "names": []})
            kb["count"] += 1
            if int(kr["actor_user_id"]) == int(viewer_id):
                kb["mine"] = True
            if len(kb["names"]) < 3:
                kb["names"].append(str(kr["nm"]))
        _no_kudos = {"count": 0, "mine": False, "names": []}
        rx_all = conn.execute("SELECT target_user_id, item_key, emoji, actor_user_id FROM community_reactions").fetchall()
        rx_map: dict[tuple[int, str], dict[str, Any]] = {}
        for r in rx_all:
            k = (int(r["target_user_id"]), str(r["item_key"]))
            b = rx_map.setdefault(k, {})
            e = b.setdefault(str(r["emoji"]), {"count": 0, "mine": False})
            e["count"] += 1
            if int(r["actor_user_id"]) == int(viewer_id):
                e["mine"] = True

        # Serialize everything the viewer may see first, so a round with no detail of its own can borrow the
        # scorecard/GPS of a cardmate who recorded it (see _attach_cardmate_detail).
        vis_sers: dict[int, dict[str, Any]] = {}
        for r0 in rows:
            rd0 = dict(r0)
            uid0 = int(rd0["user_id"])
            if uid0 != int(viewer_id) and not self._can_view_community_profile(conn, rd0, viewer_id):
                continue
            vis_sers[uid0] = self._serialize_community_row(rd0, include_detail=True, is_owner=(uid0 == int(viewer_id)))
        cm_index = self._cardmate_index(list(vis_sers.values()))
        rooms = self._collab_rooms_for(conn, list(vis_sers.values()))
        for ser0 in vis_sers.values():
            try:
                self._attach_cardmate_detail(conn, ser0, cm_index, rooms)
            except Exception:
                pass
        light_index = self._light_index(list(vis_sers.values()))
        for ser0 in vis_sers.values():
            try:
                self._attach_round_groups(ser0, cm_index, light=light_index, rooms=rooms)
            except Exception:
                pass

        for r in rows:
            rd = dict(r)
            uid = int(rd["user_id"])
            is_owner = uid == int(viewer_id)
            if not is_owner and not self._can_view_community_profile(conn, rd, viewer_id):
                continue
            if f == "following" and not is_owner and out_map.get(uid) != "accepted":
                continue
            ser = vis_sers.get(uid) or self._serialize_community_row(rd, include_detail=True, is_owner=is_owner)
            author = {
                "user_id": uid,
                "username": ser["username"],
                "display_name": ser["display_name"] or ser["username"],
                "avatar_emoji": ser["avatar_emoji"],
                "is_self": bool(is_owner),
            }
            dg = (ser["summary"] or {}).get("disc_golf") or {}
            rn = (ser["summary"] or {}).get("running") or {}
            if f in ("all", "following", "disc_golf", "aces"):
                for idx, rnd in enumerate((dg.get("recent_rounds") or [])[:15]):
                    if rnd.get("exclude_from_stats"):
                        continue
                    # Partial rounds appear on the feed flagged (a partial round with an ace is still an ace card);
                    # the serializer already dropped them if the author turned that off.
                    rnd_partial = self._round_is_partial(rnd)
                    if f == "aces" and int(rnd.get("aces") or 0) <= 0:
                        continue
                    ikey = f"dg:{rnd.get('date','')}:{rnd.get('course_name','')[:24]}:{rnd.get('total_score',0)}"
                    items.append({
                        "kind": "ace" if int(rnd.get("aces") or 0) > 0 else "disc_golf_round",
                        "item_key": ikey,
                        "date": str(rnd.get("date") or ""),
                        "author": author,
                        "title": f"{rnd.get('course_name') or 'Disc Golf Round'}",
                        "subtitle": str(rnd.get("layout") or ""),
                        "stats": {
                            "holes": rnd.get("holes_count") or 18,
                            "score": rnd.get("total_score"),
                            "par": rnd.get("par"),
                            "diff": rnd.get("diff"),
                            "aces": int(rnd.get("aces") or 0),
                            "birdies": int(rnd.get("birdies") or 0),
                            "is_scramble": bool(rnd.get("is_scramble")),
                            "is_partial": rnd_partial,
                            **({"played_holes": int(rnd.get("played_holes") or 0)} if rnd_partial else {}),
                        },
                        "players": rnd.get("players") or [],
                        **({"self_player": str(rnd["self_player"])[:64]} if rnd.get("self_player") else {}),
                        "layout_name": str(rnd.get("layout") or ""),
                        **({"detail": rnd["detail"]} if isinstance(rnd.get("detail"), dict) else {}),
                        "detail_state": str(rnd.get("detail_state") or ("shared" if isinstance(rnd.get("detail"), dict) else "")),
                        **({"detail_from": str(rnd["detail_from"])} if rnd.get("detail_from") else {}),
                        "reactions": rx_map.get((uid, ikey), {}),
                        "kudos": kudos_map.get((uid, ikey), _no_kudos),
                        "allow_kudos": bool(ser.get("allow_kudos", True)),
                        "allow_comments": bool(ser.get("allow_comments", True)),
                        "comments_count": cmt_counts.get((uid, ikey), 0),
                    })
            if f in ("all", "following", "running"):
                for run in (rn.get("recent_runs") or [])[:12]:
                    ikey = f"run:{run.get('date','')}:{run.get('distance_mi',0)}:{run.get('duration_min',0)}"
                    items.append({
                        "kind": "run",
                        "item_key": ikey,
                        "date": str(run.get("date") or ""),
                        "author": author,
                        "title": str(run.get("title") or "Run"),
                        "subtitle": str(run.get("shoe") or ""),
                        "stats": {
                            "distance_mi": run.get("distance_mi"),
                            "duration_min": run.get("duration_min"),
                            "pace_str": run.get("pace_str") or "—",
                            "elevation_ft": run.get("elevation_ft"),
                        },
                        "reactions": rx_map.get((uid, ikey), {}),
                        "kudos": kudos_map.get((uid, ikey), _no_kudos),
                        "allow_kudos": bool(ser.get("allow_kudos", True)),
                        "allow_comments": bool(ser.get("allow_comments", True)),
                        "comments_count": cmt_counts.get((uid, ikey), 0),
                    })
            if f in ("all", "following", "workouts") and (ser.get("share_wellness") or f == "workouts"):
                wl = (ser["summary"] or {}).get("wellness") or {}
                for wk in (wl.get("recent_workouts") or [])[:10]:
                    if not isinstance(wk, dict):
                        continue
                    wdate = str(wk.get("date") or "")[:10]
                    wtype = str(wk.get("type") or "Workout")[:24]
                    try:
                        wdur = int(wk.get("duration_min")) if wk.get("duration_min") is not None else None
                    except (TypeError, ValueError):
                        wdur = None
                    try:
                        weff = int(wk.get("effort")) if wk.get("effort") is not None else None
                    except (TypeError, ValueError):
                        weff = None
                    ikey = f"wk:{wdate}:{wtype}:{wdur or 0}"
                    items.append({
                        "kind": "workout",
                        "item_key": ikey,
                        "date": wdate,
                        "author": author,
                        "title": str(wk.get("title") or wtype)[:48],
                        "subtitle": wtype,
                        "stats": {"duration_min": wdur, "effort": weff},
                        "reactions": rx_map.get((uid, ikey), {}),
                        "kudos": kudos_map.get((uid, ikey), _no_kudos),
                        "allow_kudos": bool(ser.get("allow_kudos", True)),
                        "allow_comments": bool(ser.get("allow_comments", True)),
                        "comments_count": cmt_counts.get((uid, ikey), 0),
                    })
        items.sort(key=lambda x: str(x.get("date") or ""), reverse=True)
        return items[:max(10, min(120, int(limit)))]

    def get_community_leaderboards(self, conn: sqlite3.Connection, viewer_id: int, metric: str = "dg_rounds") -> dict[str, Any]:
        rows = conn.execute(
            """SELECT u.id AS user_id, u.username, cp.*
               FROM community_profiles cp
               JOIN users u ON u.id = cp.user_id
               WHERE cp.is_public = 1 AND cp.show_on_leaderboards = 1 AND u.status = 'approved'"""
        ).fetchall()
        m = str(metric or "dg_rounds").strip().lower()
        k_tot = self.kudos_totals(conn) if m == "kudos" else {}
        entries: list[dict[str, Any]] = []
        for r in rows:
            rd = dict(r)
            uid = int(rd["user_id"])
            if uid != int(viewer_id) and not self._can_view_community_profile(conn, rd, viewer_id):
                continue
            ser = self._serialize_community_row(rd, include_detail=False, is_owner=(uid == int(viewer_id)))
            dg = (ser["summary"] or {}).get("disc_golf") or {}
            rn = (ser["summary"] or {}).get("running") or {}
            wl = (ser["summary"] or {}).get("wellness") or {}
            val = None
            disp = ""
            if m == "kudos" and ser.get("allow_kudos", True):
                val = int((k_tot.get(uid) or {}).get("received", 0)); disp = f"{val} kudos"
            elif m == "dg_rounds" and ser["share_disc_golf"]:
                val = int(dg.get("rounds_count") or 0); disp = f"{val} rds"
            elif m == "dg_best" and ser["share_disc_golf"] and dg.get("best_diff") is not None:
                val = float(dg["best_diff"]); disp = "E" if val == 0 else (f"+{int(val)}" if val > 0 else f"{int(val)}")
            elif m == "dg_avg" and ser["share_disc_golf"] and dg.get("avg_diff") is not None:
                val = float(dg["avg_diff"]); disp = "E" if val == 0 else (f"+{val:.1f}" if val > 0 else f"{val:.1f}")
            elif m == "dg_aces" and ser["share_disc_golf"]:
                val = int(dg.get("aces") or 0); disp = f"{val} aces"
            elif m == "dg_birdies" and ser["share_disc_golf"]:
                val = int(dg.get("birdies") or 0); disp = f"{val} birdies"
            elif m == "run_miles" and ser["share_running"]:
                val = float(rn.get("total_miles") or 0); disp = f"{val:.1f} mi"
            elif m == "run_longest" and ser["share_running"]:
                val = float(rn.get("longest_run_mi") or 0); disp = f"{val:.2f} mi"
            elif m == "run_pace" and ser["share_running"] and int(rn.get("avg_pace_sec") or 0) > 0:
                val = int(rn["avg_pace_sec"]); disp = str(rn.get("avg_pace_str") or "—")
            elif m == "workouts_30d" and (ser["share_wellness"] or ser["share_goals_habits"]):
                val = int(wl.get("workouts_30d") or 0); disp = f"{val} workouts"
            elif m == "streak" and (ser["share_wellness"] or ser["share_goals_habits"]):
                val = int(wl.get("active_streak_days") or 0); disp = f"{val}d streak"
            if val is None:
                continue
            entries.append({
                "user_id": uid,
                "username": ser["username"],
                "display_name": ser["display_name"] or ser["username"],
                "avatar_emoji": ser["avatar_emoji"],
                "value": val,
                "display": disp,
                "is_me": uid == int(viewer_id),
            })
        asc = m in ("dg_best", "dg_avg", "run_pace")
        entries.sort(key=lambda e: e["value"], reverse=not asc)
        for i, e in enumerate(entries, start=1):
            e["rank"] = i
        return {"metric": m, "entries": entries[:50]}

    # ---------- Personal Bug Reports (Self-Hosted Only) ----------

    def get_bug_reports_enabled(self, conn: sqlite3.Connection) -> bool:
        row = conn.execute("SELECT value FROM server_settings WHERE key = 'bug_reports_enabled'").fetchone()
        if not row:
            return False
        return str(row[0] or "").strip().lower() in ("1", "true", "yes", "on")

    def set_bug_reports_enabled(self, conn: sqlite3.Connection, enabled: bool) -> bool:
        val = "true" if enabled else "false"
        conn.execute(
            "INSERT INTO server_settings (key, value) VALUES ('bug_reports_enabled', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (val,),
        )
        return bool(enabled)

    def _serialize_bug_report(self, row: sqlite3.Row) -> dict[str, Any]:
        d = dict(row)
        try:
            d["telemetry"] = json.loads(d.pop("telemetry_json", "{}") or "{}")
        except Exception:
            d["telemetry"] = {}
        return d

    def create_bug_report(
        self,
        conn: sqlite3.Connection,
        user_id: int | None,
        username: str,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        title = str(payload.get("title") or "").strip()[:160]
        if not title:
            raise ValueError("Bug report title is required.")
        source = str(payload.get("source") or "mobile").strip().lower()
        if source not in ("desktop", "mobile", "server"):
            source = "mobile"
        severity = str(payload.get("severity") or "normal").strip().lower()
        if severity not in ("low", "normal", "high", "critical"):
            severity = "normal"
        category = str(payload.get("category") or "general").strip().lower()[:32]
        tel_lvl = str(payload.get("telemetry_level") or "minimal").strip().lower()
        if tel_lvl not in ("none", "minimal", "standard", "detailed"):
            tel_lvl = "minimal"
        tel_raw = payload.get("telemetry") if isinstance(payload.get("telemetry"), dict) else {}
        if tel_lvl == "none":
            tel_raw = {}
        tel_json = json.dumps(tel_raw)
        if len(tel_json) > 16000:
            raise ValueError("Telemetry payload exceeds 16 KB limit.")
        ts = now_iso()
        cur = conn.execute(
            """INSERT INTO bug_reports (
                user_id, username, source, title, severity, category,
                steps, expected, actual, telemetry_level, telemetry_json,
                status, admin_notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '', ?, ?)""",
            (
                int(user_id) if user_id is not None else None,
                str(username or "")[:64],
                source,
                title,
                severity,
                category,
                str(payload.get("steps") or "").strip()[:3000],
                str(payload.get("expected") or "").strip()[:1500],
                str(payload.get("actual") or "").strip()[:1500],
                tel_lvl,
                tel_json,
                ts,
                ts,
            ),
        )
        row = conn.execute("SELECT * FROM bug_reports WHERE id = ?", (int(cur.lastrowid),)).fetchone()
        return self._serialize_bug_report(row) if row else {}

    def list_bug_reports(self, conn: sqlite3.Connection, user_id: int | None = None, status: str = "", limit: int = 100) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if user_id is not None:
            clauses.append("user_id = ?")
            params.append(int(user_id))
        st = str(status or "").strip().lower()
        if st in ("open", "triaged", "fixed", "closed"):
            clauses.append("status = ?")
            params.append(st)
        where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        params.append(max(1, min(250, int(limit))))
        rows = conn.execute(f"SELECT * FROM bug_reports {where} ORDER BY id DESC LIMIT ?", params).fetchall()
        return [self._serialize_bug_report(r) for r in rows]

    def get_bug_report_counts(self, conn: sqlite3.Connection) -> dict[str, int]:
        counts = {"all": 0, "open": 0, "triaged": 0, "fixed": 0, "closed": 0}
        for r in conn.execute("SELECT status, COUNT(*) AS cnt FROM bug_reports GROUP BY status").fetchall():
            st = str(r["status"] or "")
            c = int(r["cnt"] or 0)
            counts["all"] += c
            if st in counts:
                counts[st] = c
        return counts

    def update_bug_report(self, conn: sqlite3.Connection, report_id: int, payload: dict[str, Any]) -> dict[str, Any] | None:
        row = conn.execute("SELECT * FROM bug_reports WHERE id = ?", (int(report_id),)).fetchone()
        if not row:
            return None
        cur = dict(row)
        status = str(payload.get("status") or cur["status"]).strip().lower()
        if status not in ("open", "triaged", "fixed", "closed"):
            status = cur["status"]
        notes = str(payload.get("admin_notes") if "admin_notes" in payload else cur["admin_notes"]).strip()[:2000]
        conn.execute(
            "UPDATE bug_reports SET status = ?, admin_notes = ?, updated_at = ? WHERE id = ?",
            (status, notes, now_iso(), int(report_id)),
        )
        updated = conn.execute("SELECT * FROM bug_reports WHERE id = ?", (int(report_id),)).fetchone()
        return self._serialize_bug_report(updated) if updated else None

    def delete_bug_report(self, conn: sqlite3.Connection, report_id: int, user_id: int | None = None) -> bool:
        if user_id is not None:
            rc = conn.execute("DELETE FROM bug_reports WHERE id = ? AND user_id = ?", (int(report_id), int(user_id))).rowcount
        else:
            rc = conn.execute("DELETE FROM bug_reports WHERE id = ?", (int(report_id),)).rowcount
        return bool(rc and rc > 0)

    # ---------- Shared Community Courses (Rotating Pins + GPS Sync) ----------

    def _course_key(self, name: str, layout: str) -> str:
        return f"{str(name or '').strip().lower()}|{str(layout or 'Main 18').strip().lower()}"

    def _merge_hole_pins(self, existing: dict[str, Any], incoming: dict[str, Any], replace_all: bool = False) -> dict[str, Any]:
        def _extract_pins(hval: dict[str, Any]) -> dict[str, Any]:
            out_p: dict[str, Any] = {}
            for key in ("pins", "positions"):
                m = hval.get(key)
                if isinstance(m, dict):
                    for pk, pv in m.items():
                        if isinstance(pv, dict):
                            prev = out_p.get(pk) if isinstance(out_p.get(pk), dict) else {}
                            out_p[str(pk)] = {**prev, **pv}
            return out_p

        if replace_all or not existing:
            if not isinstance(incoming, dict):
                return {}
            norm: dict[str, Any] = {}
            for hkey, hval in incoming.items():
                if not isinstance(hval, dict):
                    continue
                entry = dict(hval)
                merged_p = _extract_pins(hval)
                if merged_p:
                    entry["pins"] = merged_p
                entry.pop("positions", None)
                norm[str(hkey)] = entry
            return norm
        out: dict[str, Any] = json.loads(json.dumps(existing))
        for hkey, hval in (incoming or {}).items():
            if not isinstance(hval, dict):
                continue
            cur = out.get(hkey) if isinstance(out.get(hkey), dict) else {"active": "A", "pins": {}}
            cur_pos = _extract_pins(cur)
            inc_pos = _extract_pins(hval)
            for pk, pv in inc_pos.items():
                prev = cur_pos.get(pk) if isinstance(cur_pos.get(pk), dict) else {}
                # Static-after-placement (first-write-wins): never overwrite an existing pin's lat/lng during merge
                has_prev_ll = prev.get("lat") is not None and prev.get("lng") is not None
                lat_v = prev.get("lat") if has_prev_ll else pv.get("lat")
                lng_v = prev.get("lng") if has_prev_ll else pv.get("lng")
                # Preserve explicit user-linked per-pin par (par_set=True) so e.g. Pin B=Par 4 syncs cleanly while new/unlinked pins stay Par 3
                if pv.get("par_set") and pv.get("par") is not None:
                    par_v = int(pv["par"])
                    par_set_v = True
                elif prev.get("par_set") and prev.get("par") is not None:
                    par_v = int(prev["par"])
                    par_set_v = True
                elif prev.get("par") in (None, 3) and pv.get("par") not in (None, 3):
                    par_v = int(pv["par"])
                    par_set_v = bool(pv.get("par_set"))
                else:
                    par_v = int(prev.get("par") if prev.get("par") is not None else (pv.get("par") if pv.get("par") is not None else 3))
                    par_set_v = False
                merged = {
                    "par": par_v,
                    "dist": int(prev.get("dist") if prev.get("dist") not in (None, 0) else (pv.get("dist") if pv.get("dist") is not None else 0)),
                    "note": str(prev.get("note") if prev.get("note") not in (None, "") else (pv.get("note") if pv.get("note") not in (None, "") else "")),
                    "lat": lat_v,
                    "lng": lng_v,
                }
                if par_set_v:
                    merged["par_set"] = True
                cur_pos[pk] = merged
            if cur_pos:
                cur["pins"] = cur_pos
            cur.pop("positions", None)
            if not cur.get("active") and hval.get("active"):
                cur["active"] = str(hval["active"])
            # Static-after-placement: never overwrite an existing tee coordinate during merge
            if (cur.get("tee_lat") is None or cur.get("tee_lng") is None) and hval.get("tee_lat") is not None and hval.get("tee_lng") is not None:
                cur["tee_lat"] = hval.get("tee_lat")
                cur["tee_lng"] = hval.get("tee_lng")
            # Optional challenge / extra tees (e.g. {"Main": {...}, "Challenge": {"lat": ..., "lng": ..., "note": ...}})
            inc_tees = hval.get("tees")
            if isinstance(inc_tees, dict) and inc_tees:
                cur_tees = cur.get("tees") if isinstance(cur.get("tees"), dict) else {}
                for tk, tv in inc_tees.items():
                    if not isinstance(tv, dict):
                        continue
                    tname = str(tk or "").strip()[:24]
                    if not tname:
                        continue
                    prev_t = cur_tees.get(tname) if isinstance(cur_tees.get(tname), dict) else {}
                    has_tll = prev_t.get("lat") is not None and prev_t.get("lng") is not None
                    cur_tees[tname] = {
                        "lat": prev_t.get("lat") if has_tll else tv.get("lat"),
                        "lng": prev_t.get("lng") if has_tll else tv.get("lng"),
                        "note": str(prev_t.get("note") or tv.get("note") or "")[:120],
                    }
                cur["tees"] = cur_tees
                if not cur.get("active_tee") and hval.get("active_tee"):
                    cur["active_tee"] = str(hval["active_tee"])[:24]
            if hval.get("source") and not cur.get("source"):
                cur["source"] = str(hval["source"])
            out[hkey] = cur
        return out

    @staticmethod
    def _pins_of(hval: Any) -> dict[str, Any]:
        """A hole entry's pins as one {letter: pin} map (accepts both the `pins` and the live `positions` spelling)."""
        out: dict[str, Any] = {}
        if isinstance(hval, dict):
            for key in ("pins", "positions"):
                m = hval.get(key)
                if isinstance(m, dict):
                    for pk, pv in m.items():
                        if isinstance(pv, dict):
                            out[str(pk)] = {**out.get(str(pk), {}), **pv}
        return out

    def _only_new_items(self, existing: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
        """The part of `incoming` the course does not have a location for yet (new pins, tees, named tees). Nothing that would MOVE
        an existing item: used to pass a collab room's marks to the shared course without writing a stale copy back over newer spots."""
        ex = existing if isinstance(existing, dict) else {}
        out: dict[str, Any] = {}
        for hkey, hval in (incoming or {}).items():
            if not isinstance(hval, dict):
                continue
            hk = str(hkey)
            cur = ex.get(hk) if isinstance(ex.get(hk), dict) else {}
            cur_pins = self._pins_of(cur)
            entry: dict[str, Any] = {}
            pins = {pk: pv for pk, pv in self._pins_of(hval).items() if self._has_ll(pv) and not self._has_ll(cur_pins.get(pk))}
            if pins:
                entry["pins"] = pins
            if hval.get("tee_lat") is not None and hval.get("tee_lng") is not None and (cur.get("tee_lat") is None or cur.get("tee_lng") is None):
                entry["tee_lat"], entry["tee_lng"] = hval["tee_lat"], hval["tee_lng"]
            cur_tees = cur.get("tees") if isinstance(cur.get("tees"), dict) else {}
            if isinstance(hval.get("tees"), dict):
                tees = {}
                for tk, tv in hval["tees"].items():
                    tname = str(tk or "").strip()[:24]
                    if tname and isinstance(tv, dict) and self._has_ll(tv) and not self._has_ll(cur_tees.get(tname)):
                        tees[tname] = {"lat": tv["lat"], "lng": tv["lng"], "note": str(tv.get("note") or "")[:120]}
                if tees:
                    entry["tees"] = tees
            if entry:
                out[hk] = entry
        return out

    def _merge_room_pins(self, existing: dict[str, Any], incoming: dict[str, Any], is_owner: bool) -> dict[str, Any]:
        """Collab-room pins/tees. Everyone can ADD what the room lacks (the first spot placed stays, so players never overwrite each
        other). Only the room OWNER (the leader) can MOVE an already-marked pin/tee or change which pin/tee is in play, the same rule
        as hole par overrides. Old apps send the same payload, so they get the same rules."""
        ex = existing if isinstance(existing, dict) else {}
        inc = incoming if isinstance(incoming, dict) else {}
        out = self._merge_hole_pins(ex, inc, replace_all=False)
        if not is_owner:
            return out
        for hkey, hval in inc.items():
            cur = out.get(str(hkey))
            if not isinstance(hval, dict) or not isinstance(cur, dict):
                continue
            cur_pins = cur.get("pins") if isinstance(cur.get("pins"), dict) else {}
            for pk, pv in self._pins_of(hval).items():
                prev = cur_pins.get(pk)
                if isinstance(prev, dict) and self._has_ll(prev) and self._has_ll(pv) \
                        and self._meters_between(prev["lat"], prev["lng"], pv["lat"], pv["lng"]) > self.MOVE_THRESHOLD_M:
                    prev["lat"], prev["lng"] = pv["lat"], pv["lng"]
                    try:
                        if pv.get("dist") not in (None, 0, ""):
                            prev["dist"] = int(pv["dist"])
                    except (TypeError, ValueError):
                        pass
            if hval.get("tee_lat") is not None and hval.get("tee_lng") is not None and cur.get("tee_lat") is not None and cur.get("tee_lng") is not None \
                    and self._meters_between(cur["tee_lat"], cur["tee_lng"], hval["tee_lat"], hval["tee_lng"]) > self.MOVE_THRESHOLD_M:
                cur["tee_lat"], cur["tee_lng"] = hval["tee_lat"], hval["tee_lng"]
            cur_tees = cur.get("tees") if isinstance(cur.get("tees"), dict) else {}
            if isinstance(hval.get("tees"), dict):
                for tk, tv in hval["tees"].items():
                    prev_t = cur_tees.get(str(tk or "").strip()[:24])
                    if isinstance(prev_t, dict) and isinstance(tv, dict) and self._has_ll(prev_t) and self._has_ll(tv) \
                            and self._meters_between(prev_t["lat"], prev_t["lng"], tv["lat"], tv["lng"]) > self.MOVE_THRESHOLD_M:
                        prev_t["lat"], prev_t["lng"] = tv["lat"], tv["lng"]
            act = str(hval.get("active") or "").strip()[:8]
            if act and act in cur_pins:
                cur["active"] = act
            act_t = str(hval.get("active_tee") or "").strip()[:24]
            if act_t and (act_t == "Main" or act_t in cur_tees):
                cur["active_tee"] = act_t
        return out

    def list_shared_courses(self, conn: sqlite3.Connection) -> list[dict[str, Any]]:
        rows = conn.execute("SELECT * FROM shared_courses ORDER BY name ASC, layout ASC").fetchall()
        out = []
        for r in rows:
            d = dict(r)
            try:
                d["hole_pins"] = json.loads(d.get("hole_pins_json") or "{}")
            except Exception:
                d["hole_pins"] = {}
            out.append(d)
        return out

    # ---- Delta sync: the server copy is the latest; real moves are recorded so admins can keep or revert them ----
    MOVE_THRESHOLD_M = 3.0  # smaller shifts are GPS jitter, not a move

    @staticmethod
    def _meters_between(a_lat: Any, a_lng: Any, b_lat: Any, b_lng: Any) -> float:
        try:
            import math
            la1, lo1, la2, lo2 = (float(a_lat), float(a_lng), float(b_lat), float(b_lng))
            r = 6371000.0
            p1, p2 = math.radians(la1), math.radians(la2)
            dp, dl = p2 - p1, math.radians(lo2 - lo1)
            h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
            return 2 * r * math.asin(min(1.0, math.sqrt(h)))
        except Exception:
            return 0.0

    @staticmethod
    def _has_ll(d: Any) -> bool:
        return isinstance(d, dict) and d.get("lat") is not None and d.get("lng") is not None

    def _apply_pin_deltas(self, existing: dict[str, Any], incoming: dict[str, Any], ignore: Any = None, ignored_out: list[dict[str, Any]] | None = None) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        """Apply a client's *changed* tees/pins on top of the server copy. Returns (merged, change records).

        `ignore(hole, kind, key, new_spot)` (optional) returns True for a move that must not be applied: a device that has not
        caught up is echoing a move an admin already kept or reverted. Those items are appended to `ignored_out` so the caller can
        tell the device its move was not taken (it then adopts the server's spot instead of re-sending it forever)."""
        out: dict[str, Any] = json.loads(json.dumps(existing if isinstance(existing, dict) else {}))
        changes: list[dict[str, Any]] = []

        def _skip(hole: str, kind: str, key: str, lat: Any, lng: Any) -> bool:
            try:
                hit = bool(ignore and ignore(hole, kind, key, {"lat": lat, "lng": lng}))
            except Exception:
                return False
            if hit and ignored_out is not None:
                ignored_out.append({"hole": hole, "kind": kind, "key": key})
            return hit

        def _rec(hole: str, kind: str, key: str, old: Any, new: Any) -> None:
            if old is None:
                changes.append({"hole": hole, "kind": kind, "key": key, "action": "added", "old": None, "new": new, "meters": 0.0})
            else:
                m = self._meters_between(old.get("lat"), old.get("lng"), new.get("lat"), new.get("lng"))
                changes.append({"hole": hole, "kind": kind, "key": key, "action": "moved", "old": old, "new": new, "meters": round(m, 1)})

        for hkey, hval in (incoming or {}).items():
            if not isinstance(hval, dict):
                continue
            hk = str(hkey)
            cur = out.get(hk) if isinstance(out.get(hk), dict) else {}
            cur_pins = {}
            for pk in ("pins", "positions"):
                if isinstance(cur.get(pk), dict):
                    for k2, v2 in cur[pk].items():
                        if isinstance(v2, dict):
                            cur_pins[str(k2)] = {**cur_pins.get(str(k2), {}), **v2}
            cur.pop("positions", None)
            inc_pins: dict[str, Any] = {}
            for pk in ("pins", "positions"):
                if isinstance(hval.get(pk), dict):
                    for k2, v2 in hval[pk].items():
                        if isinstance(v2, dict):
                            inc_pins[str(k2)] = {**inc_pins.get(str(k2), {}), **v2}
            # pins
            for pk, pv in inc_pins.items():
                prev = cur_pins.get(pk) if isinstance(cur_pins.get(pk), dict) else None
                new_item = dict(prev or {})
                for f in ("par", "dist", "note", "par_set"):
                    if f in pv and pv[f] is not None:
                        new_item[f] = pv[f]
                if self._has_ll(pv):
                    if prev is None or not self._has_ll(prev):
                        new_item["lat"], new_item["lng"] = pv["lat"], pv["lng"]
                        _rec(hk, "pin", pk, None, {"lat": pv["lat"], "lng": pv["lng"]})
                    elif self._meters_between(prev["lat"], prev["lng"], pv["lat"], pv["lng"]) > self.MOVE_THRESHOLD_M and not _skip(hk, "pin", pk, pv["lat"], pv["lng"]):
                        _rec(hk, "pin", pk, {k: prev.get(k) for k in ("lat", "lng", "par", "dist", "note", "par_set") if prev.get(k) is not None},
                             {"lat": pv["lat"], "lng": pv["lng"]})
                        new_item["lat"], new_item["lng"] = pv["lat"], pv["lng"]
                if new_item:
                    new_item.setdefault("par", 3)
                    cur_pins[pk] = new_item
            if cur_pins:
                cur["pins"] = cur_pins
            # the hole's main tee
            if hval.get("tee_lat") is not None and hval.get("tee_lng") is not None:
                old_t = {"lat": cur["tee_lat"], "lng": cur["tee_lng"]} if (cur.get("tee_lat") is not None and cur.get("tee_lng") is not None) else None
                if old_t is None:
                    cur["tee_lat"], cur["tee_lng"] = hval["tee_lat"], hval["tee_lng"]
                    _rec(hk, "tee", "", None, {"lat": hval["tee_lat"], "lng": hval["tee_lng"]})
                elif self._meters_between(old_t["lat"], old_t["lng"], hval["tee_lat"], hval["tee_lng"]) > self.MOVE_THRESHOLD_M and not _skip(hk, "tee", "", hval["tee_lat"], hval["tee_lng"]):
                    _rec(hk, "tee", "", old_t, {"lat": hval["tee_lat"], "lng": hval["tee_lng"]})
                    cur["tee_lat"], cur["tee_lng"] = hval["tee_lat"], hval["tee_lng"]
            # named tees (Main / Challenge / ...)
            if isinstance(hval.get("tees"), dict):
                cur_tees = cur.get("tees") if isinstance(cur.get("tees"), dict) else {}
                for tk, tv in hval["tees"].items():
                    if not isinstance(tv, dict):
                        continue
                    tname = str(tk or "").strip()[:24]
                    if not tname:
                        continue
                    prev_t = cur_tees.get(tname) if isinstance(cur_tees.get(tname), dict) else None
                    entry = dict(prev_t or {})
                    if tv.get("note") is not None:
                        entry["note"] = str(tv.get("note") or "")[:120]
                    if self._has_ll(tv):
                        if prev_t is None or not self._has_ll(prev_t):
                            entry["lat"], entry["lng"] = tv["lat"], tv["lng"]
                            _rec(hk, "tee", tname, None, {"lat": tv["lat"], "lng": tv["lng"]})
                        elif self._meters_between(prev_t["lat"], prev_t["lng"], tv["lat"], tv["lng"]) > self.MOVE_THRESHOLD_M and not _skip(hk, "tee", tname, tv["lat"], tv["lng"]):
                            _rec(hk, "tee", tname, {"lat": prev_t.get("lat"), "lng": prev_t.get("lng")}, {"lat": tv["lat"], "lng": tv["lng"]})
                            entry["lat"], entry["lng"] = tv["lat"], tv["lng"]
                    if entry:
                        cur_tees[tname] = entry
                if cur_tees:
                    cur["tees"] = cur_tees
            if not cur.get("active") and hval.get("active"):
                cur["active"] = str(hval["active"])
            if not cur.get("active_tee") and hval.get("active_tee"):
                cur["active_tee"] = str(hval["active_tee"])[:24]
            if not cur.get("source") and hval.get("source"):
                cur["source"] = str(hval["source"])
            if cur:
                out[hk] = cur
        return out, changes

    ECHO_WINDOW_DAYS = 7  # a device that has not caught up may re-send a move an admin already decided for about this long

    def _clear_course_alerts(self, conn: sqlite3.Connection, notification_ids: Any) -> None:
        """Delete admin alerts that no longer point at any open move (after Keep / Revert / Undo / moved back)."""
        for nid in {int(n) for n in (notification_ids or []) if n}:
            still = conn.execute("SELECT 1 FROM course_changes WHERE status = 'open' AND notification_id = ? LIMIT 1", (nid,)).fetchone()
            if not still:
                conn.execute("DELETE FROM admin_notifications WHERE id = ? AND category = 'course_move'", (nid,))

    def _course_echo_checker(self, conn: sqlite3.Connection, course_id: int):
        """Returns ignore(hole, kind, key, spot) for _apply_pin_deltas: True when `spot` is a stale device re-sending a decided move
        (reverted -> the spot that was reverted away; kept -> the spot before the kept move), so an admin's decision sticks."""
        cutoff = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=self.ECHO_WINDOW_DAYS)).isoformat(timespec="seconds")

        def ignore(hole: str, kind: str, key: str, spot: dict[str, Any]) -> bool:
            rows = conn.execute(
                """SELECT status, old_json, new_json FROM course_changes
                   WHERE course_id = ? AND hole = ? AND kind = ? AND item_key = ? AND action = 'moved'
                     AND status IN ('kept', 'reverted') AND resolved_at >= ? ORDER BY id DESC LIMIT 5""",
                (int(course_id), str(hole), str(kind), str(key or ""), cutoff),
            ).fetchall()
            for r in rows:
                try:
                    ref = json.loads(r["new_json"] if r["status"] == "reverted" else r["old_json"])
                except Exception:
                    continue
                if self._has_ll(ref) and self._meters_between(ref["lat"], ref["lng"], spot["lat"], spot["lng"]) <= self.MOVE_THRESHOLD_M:
                    return True
            return False

        return ignore

    def _record_course_changes(self, conn: sqlite3.Connection, course_id: int, name: str, layout: str, user_id: int, username: str, changes: list[dict[str, Any]]) -> int:
        """Log tee/pin adds (history) and moves (open, with ONE admin alert per real move). Returns the number of new moves.

        Moving the same item again updates its open move (no new alert); moving it back to where it was closes the move."""
        new_moves: list[int] = []
        touched_alerts: list[int] = []
        ts = now_iso()
        for c in changes:
            if c["action"] != "moved":
                conn.execute(
                    """INSERT INTO course_changes (course_id, course_name, layout, hole, kind, item_key, action, old_json, new_json,
                           meters, by_user_id, by_name, created_at, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (int(course_id), name, layout, str(c["hole"]), c["kind"], str(c["key"]), c["action"],
                     json.dumps(c["old"]), json.dumps(c["new"]), float(c["meters"]), int(user_id), str(username or "")[:64], ts, "auto"),
                )
                continue
            open_row = conn.execute(
                """SELECT * FROM course_changes WHERE course_id = ? AND hole = ? AND kind = ? AND item_key = ? AND action = 'moved' AND status = 'open'
                   ORDER BY id DESC LIMIT 1""",
                (int(course_id), str(c["hole"]), c["kind"], str(c["key"])),
            ).fetchone()
            if open_row:
                try:
                    orig = json.loads(open_row["old_json"] or "null")
                except Exception:
                    orig = None
                if self._has_ll(orig) and self._meters_between(orig["lat"], orig["lng"], c["new"]["lat"], c["new"]["lng"]) <= self.MOVE_THRESHOLD_M:
                    # moved back to where it started: nothing to review any more
                    conn.execute("UPDATE course_changes SET status='undone', resolved_by=?, resolved_at=? WHERE id=?", (str(username or "")[:64], ts, int(open_row["id"])))
                else:
                    m = self._meters_between(orig["lat"], orig["lng"], c["new"]["lat"], c["new"]["lng"]) if self._has_ll(orig) else float(c["meters"])
                    conn.execute(
                        "UPDATE course_changes SET new_json=?, meters=?, by_user_id=?, by_name=?, created_at=? WHERE id=?",
                        (json.dumps(c["new"]), round(float(m), 1), int(user_id), str(username or "")[:64], ts, int(open_row["id"])),
                    )
                if open_row["notification_id"]:
                    touched_alerts.append(int(open_row["notification_id"]))
                continue
            cur = conn.execute(
                """INSERT INTO course_changes (course_id, course_name, layout, hole, kind, item_key, action, old_json, new_json,
                       meters, by_user_id, by_name, created_at, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (int(course_id), name, layout, str(c["hole"]), c["kind"], str(c["key"]), c["action"],
                 json.dumps(c["old"]), json.dumps(c["new"]), float(c["meters"]), int(user_id), str(username or "")[:64], ts, "open"),
            )
            new_moves.append(int(cur.lastrowid))
        # keep history bounded
        conn.execute("DELETE FROM course_changes WHERE id NOT IN (SELECT id FROM course_changes ORDER BY id DESC LIMIT 2000)")
        if new_moves and self.get_settings(conn).get("course_move_alerts", True):
            try:
                mv = [c for c in changes if c["action"] == "moved"]
                fresh = [c for c in mv if conn.execute(
                    "SELECT 1 FROM course_changes WHERE id IN (%s) AND hole = ? AND kind = ? AND item_key = ?" % ",".join("?" * len(new_moves)),
                    (*new_moves, str(c["hole"]), c["kind"], str(c["key"])),
                ).fetchone()]
                def _lbl(c):
                    what = ("Tee" if not c["key"] else f"Tee {c['key']}") if c["kind"] == "tee" else f"Pin {c['key']}"
                    return f"{what} on Hole {c['hole']} moved {int(round(c['meters'] * 3.281))} ft"
                if fresh:
                    msg = f"{_lbl(fresh[0])} at {name}" if len(fresh) == 1 else f"{len(fresh)} tees/pins moved at {name}"
                    note = self.create_notification(
                        conn, title="📍 Course pin/tee moved", message=f"{msg} by @{username or 'someone'}. Open Admin Console → Social Admin → Course changes to keep or revert.",
                        severity="warn", category="course_move", audience="admins", created_by=int(user_id), expires_hours=336,
                    )
                    nid = int((note or {}).get("id") or 0)
                    if nid:
                        conn.execute("UPDATE course_changes SET notification_id = ? WHERE id IN (%s)" % ",".join("?" * len(new_moves)), (nid, *new_moves))
            except Exception:
                pass
        if touched_alerts:
            self._clear_course_alerts(conn, touched_alerts)
        return len(new_moves)

    def list_course_changes(self, conn: sqlite3.Connection, status: str = "open", limit: int = 200) -> list[dict[str, Any]]:
        st = str(status or "open").lower()
        if st == "all":
            rows = conn.execute("SELECT * FROM course_changes ORDER BY id DESC LIMIT ?", (int(limit),)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM course_changes WHERE status = ? ORDER BY id DESC LIMIT ?", (st, int(limit))).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            for k in ("old_json", "new_json"):
                try:
                    d[k.replace("_json", "")] = json.loads(d.pop(k) or "null")
                except Exception:
                    d[k.replace("_json", "")] = None
            d["feet"] = int(round(float(d.get("meters") or 0) * 3.281))
            out.append(d)
        return out

    def count_open_course_changes(self, conn: sqlite3.Connection) -> int:
        return int(conn.execute("SELECT COUNT(*) FROM course_changes WHERE status = 'open'").fetchone()[0])

    def _restore_course_item(self, conn: sqlite3.Connection, row: sqlite3.Row, by_label: str) -> bool:
        """Put the old tee/pin back on the shared course (or remove it if it was an addition). False if the course is gone."""
        crow = conn.execute("SELECT * FROM shared_courses WHERE id = ?", (int(row["course_id"]),)).fetchone()
        if not crow:
            return False
        try:
            pins = json.loads(crow["hole_pins_json"] or "{}")
        except Exception:
            pins = {}
        old = json.loads(row["old_json"] or "null")
        hole = pins.get(str(row["hole"])) if isinstance(pins.get(str(row["hole"])), dict) else {}
        key = str(row["item_key"] or "")
        if row["kind"] == "pin":
            pm = hole.get("pins") if isinstance(hole.get("pins"), dict) else {}
            if old is None:
                pm.pop(key, None)
            else:
                pm[key] = old
            hole["pins"] = pm
        elif key == "":
            if old is None:
                hole.pop("tee_lat", None); hole.pop("tee_lng", None)
            else:
                hole["tee_lat"], hole["tee_lng"] = old.get("lat"), old.get("lng")
        else:
            tm = hole.get("tees") if isinstance(hole.get("tees"), dict) else {}
            if old is None:
                tm.pop(key, None)
            else:
                tm[key] = {**(tm.get(key) if isinstance(tm.get(key), dict) else {}), "lat": old.get("lat"), "lng": old.get("lng")}
            hole["tees"] = tm
        pins[str(row["hole"])] = hole
        conn.execute(
            "UPDATE shared_courses SET hole_pins_json = ?, version = version + 1, updated_at = ?, updated_by_name = ? WHERE id = ?",
            (json.dumps(pins)[:64000], now_iso(), f"{str(by_label)[:40]} (revert)", int(row["course_id"])),
        )
        return True

    def resolve_course_change(self, conn: sqlite3.Connection, change_id: int, action: str, admin_name: str) -> dict[str, Any] | None:
        with self._txn(conn):
            return self._resolve_course_change(conn, change_id, action, admin_name)

    def _resolve_course_change(self, conn: sqlite3.Connection, change_id: int, action: str, admin_name: str) -> dict[str, Any] | None:
        row = conn.execute("SELECT * FROM course_changes WHERE id = ?", (int(change_id),)).fetchone()
        if not row:
            return None
        ts = now_iso()
        nid = row["notification_id"]
        if action == "keep":
            conn.execute("UPDATE course_changes SET status='kept', resolved_by=?, resolved_at=? WHERE id=?", (str(admin_name)[:64], ts, int(change_id)))
            self._clear_course_alerts(conn, [nid])
            return {"ok": True, "status": "kept"}
        # revert: put the old tee/pin back on the shared course (or remove it if it was an addition)
        if not self._restore_course_item(conn, row, admin_name):
            conn.execute("UPDATE course_changes SET status='kept', resolved_by=?, resolved_at=? WHERE id=?", (str(admin_name)[:64], ts, int(change_id)))
            self._clear_course_alerts(conn, [nid])
            return {"ok": True, "status": "kept", "note": "Course no longer exists."}
        conn.execute("UPDATE course_changes SET status='reverted', resolved_by=?, resolved_at=? WHERE id=?", (str(admin_name)[:64], ts, int(change_id)))
        self._clear_course_alerts(conn, [nid])
        return {"ok": True, "status": "reverted"}

    def keep_all_course_changes(self, conn: sqlite3.Connection, admin_name: str) -> int:
        nids = [r[0] for r in conn.execute("SELECT DISTINCT notification_id FROM course_changes WHERE status = 'open' AND notification_id IS NOT NULL").fetchall()]
        cur = conn.execute("UPDATE course_changes SET status='kept', resolved_by=?, resolved_at=? WHERE status='open'", (str(admin_name)[:64], now_iso()))
        self._clear_course_alerts(conn, nids)
        return int(cur.rowcount or 0)

    def list_my_course_changes(self, conn: sqlite3.Connection, user_id: int, days: int = 14) -> list[dict[str, Any]]:
        """The caller's own still-open moves, so a member can undo an accidental tap."""
        cutoff = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=int(days))).isoformat(timespec="seconds")
        rows = conn.execute(
            "SELECT * FROM course_changes WHERE status = 'open' AND action = 'moved' AND by_user_id = ? AND created_at >= ? ORDER BY id DESC LIMIT 100",
            (int(user_id), cutoff),
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            for k in ("old_json", "new_json"):
                try:
                    d[k.replace("_json", "")] = json.loads(d.pop(k) or "null")
                except Exception:
                    d[k.replace("_json", "")] = None
            d["feet"] = int(round(float(d.get("meters") or 0) * 3.281))
            d.pop("notification_id", None)
            out.append(d)
        return out

    def undo_course_change(self, conn: sqlite3.Connection, change_id: int, user_id: int, username: str) -> dict[str, Any] | None:
        with self._txn(conn):
            return self._undo_course_change(conn, change_id, user_id, username)

    def _undo_course_change(self, conn: sqlite3.Connection, change_id: int, user_id: int, username: str) -> dict[str, Any] | None:
        """The member who made a still-open move puts it back. None = not found / not theirs / already decided."""
        row = conn.execute(
            "SELECT * FROM course_changes WHERE id = ? AND status = 'open' AND action = 'moved' AND by_user_id = ?", (int(change_id), int(user_id)),
        ).fetchone()
        if not row:
            return None
        self._restore_course_item(conn, row, f"@{username or 'member'}")
        conn.execute("UPDATE course_changes SET status='undone', resolved_by=?, resolved_at=? WHERE id=?", (str(username or "")[:64], now_iso(), int(change_id)))
        self._clear_course_alerts(conn, [row["notification_id"]])
        return {"ok": True, "status": "undone"}

    def _find_shared_course(self, conn: sqlite3.Connection, name: str, layout: str) -> sqlite3.Row | None:
        row = conn.execute("SELECT * FROM shared_courses WHERE course_key = ?", (self._course_key(name, layout),)).fetchone()
        if not row:
            row = conn.execute(
                "SELECT * FROM shared_courses WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND LOWER(TRIM(layout)) = LOWER(TRIM(?)) ORDER BY id ASC LIMIT 1",
                (name, layout),
            ).fetchone()
        return row

    def upsert_shared_course(self, conn: sqlite3.Connection, user_id: int, username: str, payload: dict[str, Any]) -> dict[str, Any]:
        # One transaction around read + merge + write: two players saving the same course at the same moment must both land.
        with self._txn(conn):
            return self._upsert_shared_course(conn, user_id, username, payload)

    def _upsert_shared_course(self, conn: sqlite3.Connection, user_id: int, username: str, payload: dict[str, Any]) -> dict[str, Any]:
        name = str(payload.get("name") or "").strip()[:120]
        if not name:
            raise ValueError("Course name is required.")
        layout = str(payload.get("layout") or "Main 18").strip()[:64]
        key = self._course_key(name, layout)
        hc = max(1, min(36, int(payload.get("holes_count") or 18)))
        replace_all = bool(payload.get("replace_all", False))
        existing_row = self._find_shared_course(conn, name, layout)
        ex_pins: dict[str, Any] = {}
        if existing_row:
            try:
                ex_pins = json.loads(existing_row["hole_pins_json"] or "{}")
            except Exception:
                ex_pins = {}
        raw_pins = payload.get("hole_pins_json")
        if isinstance(raw_pins, str):
            try:
                inc_pins = json.loads(raw_pins or "{}")
            except Exception:
                inc_pins = {}
        elif isinstance(raw_pins, dict):
            inc_pins = raw_pins
        else:
            inc_pins = {}
        delta_mode = bool(payload.get("delta", False))
        pin_changes: list[dict[str, Any]] = []
        ignored: list[dict[str, Any]] = []
        if delta_mode:
            merged_pins, pin_changes = self._apply_pin_deltas(
                ex_pins, inc_pins,
                ignore=self._course_echo_checker(conn, int(existing_row["id"])) if existing_row else None,
                ignored_out=ignored,
            )
        elif replace_all and existing_row:
            # "Share my version as the newest": every item of mine goes onto the server copy (moves are logged so an admin can keep
            # or revert them), and holes/pins the server has but I don't stay: this can never wipe other people's work.
            merged_pins, pin_changes = self._apply_pin_deltas(ex_pins, inc_pins)
        else:
            merged_pins = self._merge_hole_pins(ex_pins, inc_pins, replace_all=replace_all)
        hp_str = str(payload.get("hole_pars") or "").strip()
        hp_vals = [int(x) for x in hp_str.split(",") if x.strip().isdigit()][:hc] if hp_str else []
        if len(hp_vals) == hc:
            cpar = sum(hp_vals)
        else:
            ex_hp = [int(x) for x in str(existing_row["hole_pars"] or "").split(",") if x.strip().isdigit()][:hc] if (existing_row and not hp_str) else []
            # a push that carries no pars keeps the course's own pars (and total) instead of resetting them
            cpar = sum(ex_hp) if len(ex_hp) == hc else int(payload.get("course_par") or hc * 3)
        hn_raw = payload.get("hole_notes_json")
        hn_str = json.dumps(hn_raw) if isinstance(hn_raw, dict) else (str(hn_raw).strip() if hn_raw else "{}")
        ts = now_iso()
        if existing_row:
            fields = (
                name, layout,
                str(payload.get("pin_config") or existing_row["pin_config"] or "").strip()[:48],
                hc, cpar, hp_str or existing_row["hole_pars"] or "",
                str(payload.get("hole_distances") or existing_row["hole_distances"] or "").strip(),
                str(payload.get("hole_labels") or existing_row["hole_labels"] or "").strip(),
                hn_str if hn_str != "{}" else (existing_row["hole_notes_json"] or "{}"),
                "m" if str(payload.get("distance_unit") or existing_row["distance_unit"] or "ft").lower() == "m" else "ft",
                str(payload.get("location") or existing_row["location"] or "").strip()[:120],
                str(payload.get("notes") or existing_row["notes"] or "").strip()[:500],
            )
            current = (
                existing_row["name"], existing_row["layout"], existing_row["pin_config"], int(existing_row["holes_count"] or 0),
                int(existing_row["course_par"] or 0), existing_row["hole_pars"] or "", existing_row["hole_distances"] or "",
                existing_row["hole_labels"] or "", existing_row["hole_notes_json"] or "{}", existing_row["distance_unit"] or "ft",
                existing_row["location"] or "", existing_row["notes"] or "",
            )
            cid = int(existing_row["id"])
            if merged_pins == ex_pins and fields == current:
                pass  # nothing changed: no new version, and "updated by" stays with whoever really last changed it
            else:
                ver = int(existing_row["version"] or 1) + 1
                conn.execute(
                    """UPDATE shared_courses SET
                        name=?, layout=?, pin_config=?, holes_count=?, course_par=?, hole_pars=?,
                        hole_distances=?, hole_labels=?, hole_notes_json=?, hole_pins_json=?,
                        distance_unit=?, location=?, notes=?, updated_by_user_id=?,
                        updated_by_name=?, version=?, updated_at=?
                       WHERE id=?""",
                    (*fields[:9], json.dumps(merged_pins)[:64000], *fields[9:], int(user_id), str(username or "")[:64], ver, ts, cid),
                )
        else:
            cur = conn.execute(
                """INSERT INTO shared_courses (
                    course_key, name, layout, pin_config, holes_count, course_par, hole_pars,
                    hole_distances, hole_labels, hole_notes_json, hole_pins_json,
                    distance_unit, location, notes, updated_by_user_id, updated_by_name,
                    version, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
                (
                    key, name, layout,
                    str(payload.get("pin_config") or "").strip()[:48],
                    hc, cpar, hp_str,
                    str(payload.get("hole_distances") or "").strip(),
                    str(payload.get("hole_labels") or "").strip(),
                    hn_str, json.dumps(merged_pins)[:64000],
                    "m" if str(payload.get("distance_unit") or "ft").lower() == "m" else "ft",
                    str(payload.get("location") or "").strip()[:120],
                    str(payload.get("notes") or "").strip()[:500],
                    int(user_id), str(username or "")[:64], ts,
                ),
            )
            cid = int(cur.lastrowid)
        moves = 0
        if pin_changes:
            moves = self._record_course_changes(conn, cid, name, layout, int(user_id), str(username or ""), pin_changes)
        row = conn.execute("SELECT * FROM shared_courses WHERE id=?", (cid,)).fetchone()
        out_c = dict(row) if row else {}
        if out_c:
            try:
                out_c["hole_pins"] = json.loads(out_c.get("hole_pins_json") or "{}")
            except Exception:
                out_c["hole_pins"] = {}
            out_c["moves"] = moves
            out_c["ignored"] = ignored
        return out_c

    def delete_shared_course(self, conn: sqlite3.Connection, course_id: int, user_id: int, is_admin: bool = False) -> bool:
        if is_admin:
            rc = conn.execute("DELETE FROM shared_courses WHERE id = ?", (int(course_id),)).rowcount
        else:
            rc = conn.execute("DELETE FROM shared_courses WHERE id = ? AND updated_by_user_id = ?", (int(course_id), int(user_id))).rowcount
        return bool(rc and rc > 0)

    def _hydrate_round_tag(self, row: sqlite3.Row | None) -> dict[str, Any]:
        if not row:
            return {}
        d = dict(row)
        try:
            d["scores"] = json.loads(d.get("scores_json") or "[]")
        except Exception:
            d["scores"] = []
        try:
            d["shot_log"] = json.loads(d.get("shot_log_json") or "[]")
        except Exception:
            d["shot_log"] = []
        try:
            d["active_pins"] = json.loads(d.get("active_pins_json") or "{}")
        except Exception:
            d["active_pins"] = {}
        return d

    def create_shared_round_tag(self, conn: sqlite3.Connection, from_user_id: int, from_username: str, payload: dict[str, Any]) -> dict[str, Any]:
        to_user_id = int(payload.get("to_user_id") or 0)
        if not to_user_id:
            raise ValueError("Target user is required.")
        if to_user_id == int(from_user_id):
            raise ValueError("You cannot tag yourself on a round.")
        # If tagging an unclaimed dummy player (negative synthetic ID), store in dummy_round_tags until claimed (or forward if already claimed!)
        if to_user_id < 0:
            dp_row = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (-to_user_id,)).fetchone()
            if not dp_row:
                raise ValueError("Placeholder player not found.")
            if dp_row["claimed_user_id"] is not None:
                payload = dict(payload)
                payload["to_user_id"] = int(dp_row["claimed_user_id"])
                return self.create_shared_round_tag(conn, from_user_id, from_username, payload)
            return self._create_dummy_round_tag(conn, from_user_id, from_username, dp_row, payload)
        target = conn.execute("SELECT id, username, status FROM users WHERE id = ?", (to_user_id,)).fetchone()
        if not target or str(target["status"] or "") != "approved":
            raise ValueError("Target user not found or not approved.")
        tp_row = conn.execute("SELECT allow_round_tags, auto_accept_round_tags FROM community_profiles WHERE user_id = ?", (to_user_id,)).fetchone()
        if tp_row is not None and not bool(tp_row["allow_round_tags"]):
            raise ValueError("This member has turned off round tagging in their privacy settings.")
        course_name = str(payload.get("course_name") or "").strip()[:120]
        if not course_name:
            raise ValueError("Course name is required.")
        layout = str(payload.get("layout") or "Main 18").strip()[:64]
        date = str(payload.get("date") or now_iso()[:10]).strip()[:20]
        hc = max(1, min(36, int(payload.get("holes_count") or 18)))
        hp_str = str(payload.get("hole_pars") or "").strip()[:200]
        hp_vals = [int(x) for x in hp_str.split(",") if x.strip().isdigit()][:hc] if hp_str else []
        cpar = sum(hp_vals) if len(hp_vals) == hc else max(1, int(payload.get("course_par") or hc * 3))
        raw_scores = payload.get("scores")
        if isinstance(raw_scores, str):
            try:
                raw_scores = json.loads(raw_scores or "[]")
            except Exception:
                raw_scores = []
        if not isinstance(raw_scores, list) or not raw_scores:
            raise ValueError("At least one player score is required.")
        clean_scores = []
        for sc in raw_scores[:16]:
            if not isinstance(sc, dict):
                continue
            pname = str(sc.get("player_name") or "").strip()[:80]
            if not pname:
                continue
            clean_scores.append({
                "player_name": pname,
                "is_me": 1 if sc.get("is_me") else 0,
                "is_recipient": 1 if sc.get("is_recipient") else 0,
                "total_score": int(sc.get("total_score") or 0),
                "hole_scores": str(sc.get("hole_scores") or "").strip()[:240],
                "aces": int(sc.get("aces") or 0),
                "birdies": int(sc.get("birdies") or 0),
                "pars": int(sc.get("pars") or 0),
                "bogeys": int(sc.get("bogeys") or 0),
                "doubles": int(sc.get("doubles") or 0),
                "triples": int(sc.get("triples") or 0),
                "fly_bogeys": int(sc.get("fly_bogeys") or 0),
                "ob_strokes": int(sc.get("ob_strokes") or 0),
                "notes": str(sc.get("notes") or "").strip()[:200],
            })
        if not clean_scores:
            raise ValueError("At least one valid player score is required.")
        ap_raw = payload.get("active_pins_json")
        ap_str = json.dumps(ap_raw) if isinstance(ap_raw, dict) else (str(ap_raw).strip()[:8000] if ap_raw else "{}")
        sl_raw = payload.get("shot_log_json")
        sl_str = json.dumps(sl_raw)[:48000] if isinstance(sl_raw, list) else (str(sl_raw).strip()[:48000] if sl_raw else "[]")

        # Raise safe cap on scores & shot log and treat duplicate pending invites idempotently with clear status
        dup = conn.execute(
            """SELECT id FROM shared_round_tags
               WHERE from_user_id = ? AND to_user_id = ? AND lower(course_name) = lower(?) AND date = ? AND status IN ('pending', 'approved')""",
            (int(from_user_id), to_user_id, course_name, date),
        ).fetchone()
        if dup:
            raise ValueError(f"Already shared with @{target['username']} for this course and date.")

        # Approved straight away when the server admin says so OR the recipient accepts tagged rounds automatically (default on).
        recipient_auto = True if tp_row is None else bool(tp_row["auto_accept_round_tags"])
        auto_confirm = bool(self.get_settings(conn).get("community_auto_approve_tags", False)) or recipient_auto
        init_status = "approved" if auto_confirm else "pending"
        ts = now_iso()
        cur = conn.execute(
            """INSERT INTO shared_round_tags (
                from_user_id, from_username, to_user_id, to_username,
                course_name, layout, date, holes_count, course_par, hole_pars,
                active_pins_json, weather, wind, notes, scores_json, shot_log_json,
                status, created_at, responded_at, approved_by_admin
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                int(from_user_id), str(from_username or "")[:64],
                to_user_id, str(target["username"] or "")[:64],
                course_name, layout, date, hc, cpar, hp_str,
                ap_str,
                str(payload.get("weather") or "").strip()[:60],
                str(payload.get("wind") or "").strip()[:60],
                str(payload.get("notes") or "").strip()[:500],
                json.dumps(clean_scores)[:24000],
                sl_str,
                init_status,
                ts,
                ts if auto_confirm else None,
                1 if auto_confirm else 0,
            ),
        )
        row = conn.execute("SELECT * FROM shared_round_tags WHERE id = ?", (int(cur.lastrowid),)).fetchone()
        if auto_confirm and row:
            self._merge_approved_round_into_profile_summary(conn, row)
        return self._hydrate_round_tag(row)

    def list_approved_unsynced_round_tags(self, conn: sqlite3.Connection, to_user_id: int) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT * FROM shared_round_tags
               WHERE to_user_id = ? AND status = 'approved' AND approved_by_admin = 1
                 AND COALESCE(client_synced_at, '') = ''
               ORDER BY created_at DESC LIMIT 50""",
            (int(to_user_id),),
        ).fetchall()
        return [self._hydrate_round_tag(r) for r in rows]

    def mark_round_tag_synced(self, conn: sqlite3.Connection, tag_id: int, to_user_id: int) -> bool:
        cur = conn.execute(
            "UPDATE shared_round_tags SET client_synced_at = ? WHERE id = ? AND to_user_id = ?",
            (now_iso(), int(tag_id), int(to_user_id)),
        )
        return cur.rowcount > 0

    def list_pending_round_tags(self, conn: sqlite3.Connection, to_user_id: int) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT * FROM shared_round_tags
               WHERE to_user_id = ? AND status = 'pending'
               ORDER BY created_at DESC LIMIT 50""",
            (int(to_user_id),),
        ).fetchall()
        return [self._hydrate_round_tag(r) for r in rows]

    def list_sent_round_tags(self, conn: sqlite3.Connection, from_user_id: int) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT * FROM shared_round_tags
               WHERE from_user_id = ?
               ORDER BY created_at DESC LIMIT 50""",
            (int(from_user_id),),
        ).fetchall()
        return [self._hydrate_round_tag(r) for r in rows]

    def respond_shared_round_tag(self, conn: sqlite3.Connection, tag_id: int, user_id: int, action: str) -> dict[str, Any] | None:
        act = str(action or "").strip().lower()
        if act not in ("approve", "decline"):
            raise ValueError("Action must be 'approve' or 'decline'.")
        row = conn.execute(
            "SELECT * FROM shared_round_tags WHERE id = ? AND to_user_id = ?",
            (int(tag_id), int(user_id)),
        ).fetchone()
        if not row:
            return None
        if row["status"] != "pending":
            return self._hydrate_round_tag(row)
        new_status = "approved" if act == "approve" else "declined"
        ts = now_iso()
        conn.execute(
            "UPDATE shared_round_tags SET status = ?, responded_at = ? WHERE id = ? AND to_user_id = ?",
            (new_status, ts, int(tag_id), int(user_id)),
        )
        updated = conn.execute("SELECT * FROM shared_round_tags WHERE id = ?", (int(tag_id),)).fetchone()
        if new_status == "approved" and updated:
            self._merge_approved_round_into_profile_summary(conn, updated)
        return self._hydrate_round_tag(updated)

    def list_retracted_round_tags(self, conn: sqlite3.Connection, to_user_id: int) -> list[dict[str, Any]]:
        """Tags the sender took back (delete for everyone) that this recipient's device hasn't processed yet."""
        rows = conn.execute(
            """SELECT id, from_user_id, from_username, to_user_id, course_name, layout, date
               FROM shared_round_tags
               WHERE to_user_id = ? AND status = 'retracted' AND COALESCE(client_synced_at, '') = ''
               ORDER BY responded_at DESC LIMIT 50""",
            (int(to_user_id),),
        ).fetchall()
        return [dict(r) for r in rows]

    def retract_shared_round_tags(self, conn: sqlite3.Connection, from_user_id: int, tag_ids: list[Any], rounds: list[Any] | None = None) -> dict[str, Any]:
        """The sender deletes a shared round for everyone: only their own tags can be retracted.

        Each tag becomes 'retracted' (the recipient's app then removes its copy and marks it synced), the round
        is dropped from the recipient's published Social summary right away, and any queued placeholder-player
        tags for the same round are deleted. Nothing else of the recipient's data is touched.
        """
        ids: list[int] = []
        for x in (tag_ids or [])[:60]:
            try:
                ids.append(int(x))
            except (TypeError, ValueError):
                continue
        retracted: list[int] = []
        ts = now_iso()
        for tid in ids:
            row = conn.execute("SELECT * FROM shared_round_tags WHERE id = ? AND from_user_id = ?", (tid, int(from_user_id))).fetchone()
            if not row or str(row["status"] or "") == "retracted":
                continue
            was_approved = str(row["status"] or "") == "approved"
            conn.execute(
                "UPDATE shared_round_tags SET status = 'retracted', responded_at = ?, client_synced_at = NULL WHERE id = ?",
                (ts, tid),
            )
            retracted.append(tid)
            if was_approved:
                self._remove_round_from_profile_summary(conn, int(row["to_user_id"]), tid, str(row["course_name"] or ""), str(row["layout"] or "Main 18"), str(row["date"] or ""))
        dummies = 0
        for rd in (rounds or [])[:60]:
            if not isinstance(rd, dict):
                continue
            course = str(rd.get("course_name") or "").strip()
            date_s = str(rd.get("date") or "").strip()[:20]
            if not course or not date_s:
                continue
            try:
                dummies += conn.execute(
                    "DELETE FROM dummy_round_tags WHERE from_user_id = ? AND lower(course_name) = lower(?) AND date = ?",
                    (int(from_user_id), course, date_s),
                ).rowcount or 0
            except Exception:
                pass
        return {"retracted": retracted, "dummy_removed": dummies}

    def _remove_round_from_profile_summary(self, conn: sqlite3.Connection, user_id: int, tag_id: int, course: str, layout: str, date_s: str) -> bool:
        """Drop one round (matched by its shared-tag id, or by date + course + layout) from a published summary."""
        try:
            cp = conn.execute("SELECT summary_json FROM community_profiles WHERE user_id = ?", (int(user_id),)).fetchone()
            if not cp:
                return False
            summ = json.loads(cp["summary_json"] or "{}")
            dg = summ.get("disc_golf") if isinstance(summ, dict) else None
            if not isinstance(dg, dict):
                return False
            recent = [r for r in (dg.get("recent_rounds") or []) if isinstance(r, dict)]
            key = (date_s.strip(), course.strip().lower(), layout.strip().lower())

            def _hit(r: dict[str, Any]) -> bool:
                if int(r.get("from_shared_tag_id") or 0) == int(tag_id):
                    return True
                return (str(r.get("date") or "").strip(), str(r.get("course_name") or "").strip().lower(), str(r.get("layout") or "Main 18").strip().lower()) == key

            kept = [r for r in recent if not _hit(r)]
            removed = len(recent) - len(kept)
            if not removed:
                return False
            removed_complete = len([r for r in recent if _hit(r) and not self._round_is_partial(r)])  # partial rounds were never counted
            dg["recent_rounds"] = kept
            dg["rounds_count"] = max(0, int(dg.get("rounds_count") or 0) - removed_complete)
            summ["disc_golf"] = dg
            conn.execute("UPDATE community_profiles SET summary_json = ?, updated_at = ? WHERE user_id = ?", (json.dumps(summ), now_iso(), int(user_id)))
            return True
        except Exception:
            return False

    # ------------------------------------------------------------------
    # Multiplayer Disc Golf Collaboration Rooms
    # ------------------------------------------------------------------
    def _gen_dg_room_code(self, conn: sqlite3.Connection) -> str:
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        for _ in range(30):
            code = "".join(secrets.choice(alphabet) for _ in range(6))
            if not conn.execute("SELECT 1 FROM dg_collab_rooms WHERE room_code = ?", (code,)).fetchone():
                return code
        return secrets.token_hex(3).upper()

    def _safe_json_loads(self, raw: Any, default: Any) -> Any:
        if isinstance(raw, (list, dict)):
            return raw
        try:
            v = json.loads(str(raw or ""))
            return v if type(v) is type(default) else default
        except Exception:
            return default

    def _dg_room_user_label(self, conn: sqlite3.Connection, user_id: int, fallback_username: str = "") -> tuple[str, str]:
        row = conn.execute(
            """SELECT u.username, cp.display_name
               FROM users u
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE u.id = ?""",
            (int(user_id),),
        ).fetchone()
        if not row:
            u = str(fallback_username or "").strip()[:64]
            return u, u
        uname = str(row["username"] or fallback_username or "").strip()[:64]
        dname = str(row["display_name"] or uname).strip()[:64]
        return uname, dname

    def _compute_dg_collab_comparison(self, holes_count: int, members: list[dict[str, Any]]) -> dict[str, Any]:
        """Compare each player's own recorded hole scores against what other players recorded for them."""
        by_uid = {int(m["user_id"]): m for m in members if m.get("invite_status") in ("joined", "ready")}
        players_cmp: list[dict[str, Any]] = []
        total_mismatches = 0
        for target_uid, target_m in by_uid.items():
            own_sc = target_m.get("self_scores") or []
            reports: list[dict[str, Any]] = []
            hole_diffs: list[dict[str, Any]] = []
            for rep_uid, rep_m in by_uid.items():
                if rep_uid == target_uid:
                    continue
                other_map = rep_m.get("other_scores") or {}
                rep_sc = other_map.get(str(target_uid))
                if not isinstance(rep_sc, list) or not any(v not in (None, "", 0) for v in rep_sc):
                    continue
                rep_tot = sum(int(v) for v in rep_sc[:holes_count] if str(v).isdigit() and int(v) > 0)
                own_tot = sum(int(v) for v in own_sc[:holes_count] if str(v).isdigit() and int(v) > 0)
                reports.append({
                    "reporter_user_id": rep_uid,
                    "reporter_name": rep_m.get("display_name") or rep_m.get("username") or f"User {rep_uid}",
                    "scores": rep_sc[:holes_count],
                    "total_score": rep_tot,
                    "total_diff": rep_tot - own_tot if (own_tot > 0 and rep_tot > 0) else 0,
                })
            for h in range(holes_count):
                own_v = own_sc[h] if h < len(own_sc) and str(own_sc[h]).isdigit() and int(own_sc[h]) > 0 else None
                rep_vals = []
                any_diff = False
                for r in reports:
                    rv = r["scores"][h] if h < len(r["scores"]) and str(r["scores"][h]).isdigit() and int(r["scores"][h]) > 0 else None
                    if rv is not None:
                        rep_vals.append({"reporter": r["reporter_name"], "score": int(rv)})
                        if own_v is not None and int(rv) != int(own_v):
                            any_diff = True
                if any_diff:
                    total_mismatches += 1
                    hole_diffs.append({"hole": h + 1, "self_score": int(own_v) if own_v is not None else None, "reported": rep_vals})
            players_cmp.append({
                "user_id": target_uid,
                "name": target_m.get("display_name") or target_m.get("username") or f"User {target_uid}",
                "self_scores": own_sc[:holes_count],
                "self_total": int(target_m.get("total_score") or 0),
                "reports": reports,
                "hole_mismatches": hole_diffs,
            })
        return {
            "total_mismatches": total_mismatches,
            "all_match": total_mismatches == 0,
            "players": players_cmp,
        }

    def _clean_par_overrides(self, raw: Any, hc: int) -> dict[str, int]:
        """Normalise {"hole_number": par} (holes 1..hc, par 1..9). Anything else is dropped."""
        if isinstance(raw, str):
            raw = self._safe_json_loads(raw, {})
        out: dict[str, int] = {}
        if isinstance(raw, dict):
            for k, v in raw.items():
                try:
                    hk, pv = int(k), int(v)
                except Exception:
                    continue
                if 1 <= hk <= hc and 1 <= pv <= 9:
                    out[str(hk)] = pv
        return out

    def _build_dg_collab_shared_round(self, room: dict[str, Any], members: list[dict[str, Any]]) -> dict[str, Any]:
        hc = max(1, min(36, int(room.get("holes_count") or 18)))
        par_toks = [int(x.strip()) for x in str(room.get("hole_pars") or "").split(",") if x.strip().isdigit() and int(x.strip()) > 0]
        pars = [par_toks[i] if i < len(par_toks) else 3 for i in range(hc)]
        for hk, pv in self._clean_par_overrides(room.get("par_overrides") or room.get("par_overrides_json"), hc).items():
            pars[int(hk) - 1] = pv
        cpar = sum(pars)
        active_members = [m for m in members if m.get("invite_status") in ("joined", "ready")]
        scores_out: list[dict[str, Any]] = []
        combined_shots: list[dict[str, Any]] = []
        for m in active_members:
            raw_sc = m.get("self_scores") or []
            raw_obs = m.get("self_obs") or []
            hs: list[int] = []
            for i in range(hc):
                v = raw_sc[i] if i < len(raw_sc) else None
                try:
                    iv = int(v) if v not in (None, "") else 0
                except Exception:
                    iv = 0
                hs.append(iv if iv > 0 else 0)
            played_pairs = [(i, v) for i, v in enumerate(hs) if v > 0]
            aces = birdies = pars_hit = bogeys = doubles = triples = fly_bogeys = 0
            for i, sc_v in played_pairs:
                pv = pars[i] if i < len(pars) else 3
                df = sc_v - pv
                if sc_v == 1:
                    aces += 1
                elif df < 0:
                    birdies += 1
                elif df == 0:
                    pars_hit += 1
                else:
                    bogeys += 1
                    if df == 2:
                        doubles += 1
                    elif df == 3:
                        triples += 1
                    elif df >= 4:
                        fly_bogeys += 1
            tot = sum(v for _, v in played_pairs)
            obs_tot = sum(int(x) for x in raw_obs[:hc] if str(x).isdigit())
            p_label = m.get("display_name") or m.get("username") or f"User {m['user_id']}"
            scores_out.append({
                "user_id": int(m["user_id"]),
                "username": str(m.get("username") or ""),
                "player_name": p_label,
                "play_mode": str(m.get("play_mode") or "classic"),
                "total_score": tot,
                "hole_scores": ",".join(str(v) if v > 0 else "" for v in hs),
                "played_holes": len(played_pairs),
                "is_partial": len(played_pairs) > 0 and len(played_pairs) < hc,
                "aces": aces,
                "birdies": birdies,
                "pars": pars_hit,
                "bogeys": bogeys,
                "doubles": doubles,
                "triples": triples,
                "fly_bogeys": fly_bogeys,
                "ob_strokes": obs_tot,
            })
            for sh in (m.get("self_shots") or [])[:300]:
                if isinstance(sh, dict):
                    sc_copy = dict(sh)
                    sc_copy["player_user_id"] = int(m["user_id"])
                    sc_copy["player_name"] = p_label
                    combined_shots.append(sc_copy)
        out: dict[str, Any] = {
            "room_id": int(room["id"]),
            "room_code": str(room.get("room_code") or ""),
            "date": str(room.get("completed_at") or room.get("started_at") or room.get("created_at") or now_iso())[:10],
            "course_name": str(room.get("course_name") or ""),
            "layout": str(room.get("layout") or f"Main {hc}"),
            "holes_count": hc,
            "course_par": cpar,
            "hole_pars": ",".join(str(x) for x in pars),
            "hole_distances": str(room.get("hole_distances") or ""),
            "hole_labels": str(room.get("hole_labels") or ""),
            "hole_pins_json": str(room.get("hole_pins_json") or "{}"),
            "distance_unit": str(room.get("distance_unit") or "ft"),
            "round_format": str(room.get("round_format") or "singles"),
            "track_others_mode": bool(int(room.get("track_others_mode") or 0)),
            "scores": scores_out,
            "shot_log": combined_shots[:600],
            "completed_at": str(room.get("completed_at") or now_iso()),
        }
        if out["track_others_mode"]:
            out["comparison"] = self._compute_dg_collab_comparison(hc, members)
        return out

    def _hydrate_dg_room(self, conn: sqlite3.Connection, row: sqlite3.Row | dict[str, Any], viewer_id: int, include_members: bool = True) -> dict[str, Any]:
        r = dict(row)
        rid = int(r["id"])
        track_others = bool(int(r.get("track_others_mode") or 0))
        d: dict[str, Any] = {
            "id": rid,
            "room_code": str(r.get("room_code") or ""),
            "owner_user_id": int(r["owner_user_id"]),
            "owner_username": str(r.get("owner_username") or ""),
            "is_owner": int(r["owner_user_id"]) == int(viewer_id),
            "course_name": str(r.get("course_name") or ""),
            "layout": str(r.get("layout") or "Main 18"),
            "holes_count": int(r.get("holes_count") or 18),
            "course_par": int(r.get("course_par") or 54),
            "hole_pars": str(r.get("hole_pars") or ""),
            "hole_distances": str(r.get("hole_distances") or ""),
            "hole_labels": str(r.get("hole_labels") or ""),
            "hole_pins_json": str(r.get("hole_pins_json") or "{}"),
            "par_overrides": self._clean_par_overrides(r.get("par_overrides_json"), int(r.get("holes_count") or 18)),
            "distance_unit": str(r.get("distance_unit") or "ft"),
            "round_format": str(r.get("round_format") or "singles"),
            "track_others_mode": track_others,
            "status": str(r.get("status") or "lobby"),
            "created_at": str(r.get("created_at") or ""),
            "started_at": r.get("started_at"),
            "completed_at": r.get("completed_at"),
            "updated_at": str(r.get("updated_at") or ""),
            "shared_round": self._safe_json_loads(r.get("shared_round_json"), {}),
        }
        if include_members:
            mrows = conn.execute(
                "SELECT * FROM dg_collab_room_members WHERE room_id = ? ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, id ASC",
                (rid,),
            ).fetchall()
            members: list[dict[str, Any]] = []
            for mr in mrows:
                md = dict(mr)
                uid = int(md["user_id"])
                m_obj: dict[str, Any] = {
                    "user_id": uid,
                    "username": str(md.get("username") or ""),
                    "display_name": str(md.get("display_name") or md.get("username") or ""),
                    "role": str(md.get("role") or "player"),
                    "invite_status": str(md.get("invite_status") or "invited"),
                    "play_mode": str(md.get("play_mode") or "classic"),
                    "self_scores": self._safe_json_loads(md.get("self_scores_json"), []),
                    "self_obs": self._safe_json_loads(md.get("self_obs_json"), []),
                    "self_shots": self._safe_json_loads(md.get("self_shots_json"), []) if (uid == int(viewer_id) or d["status"] == "completed") else [],
                    "shots_count": len(self._safe_json_loads(md.get("self_shots_json"), [])),
                    "total_score": int(md.get("total_score") or 0),
                    "finished": bool(int(md.get("finished") or 0)),
                    "finished_at": md.get("finished_at"),
                    "synced_copy": bool(int(md.get("synced_copy") or 0)),
                    "is_me": uid == int(viewer_id),
                    "updated_at": str(md.get("updated_at") or ""),
                }
                if track_others:
                    m_obj["other_scores"] = self._safe_json_loads(md.get("other_scores_json"), {})
                members.append(m_obj)
            d["members"] = members
            me_m = next((m for m in members if m["user_id"] == int(viewer_id)), None)
            d["my_member"] = me_m
            active_ms = [m for m in members if m["invite_status"] in ("joined", "ready")]
            d["joined_count"] = len(active_ms)
            d["ready_count"] = sum(1 for m in active_ms if m["invite_status"] == "ready")
            d["finished_count"] = sum(1 for m in active_ms if m["finished"])
            if track_others:
                d["comparison"] = self._compute_dg_collab_comparison(d["holes_count"], members)
        return d

    def list_dg_collab_users(self, conn: sqlite3.Connection, exclude_user_id: int) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT u.id AS user_id, u.username, cp.display_name, cp.avatar_emoji
               FROM users u
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE u.status = 'approved' AND u.id != ?
               ORDER BY COALESCE(NULLIF(cp.display_name, ''), u.username) COLLATE NOCASE ASC
               LIMIT 200""",
            (int(exclude_user_id),),
        ).fetchall()
        return [
            {
                "user_id": int(r["user_id"]),
                "username": str(r["username"] or ""),
                "display_name": str(r["display_name"] or r["username"] or ""),
                "avatar_emoji": str(r["avatar_emoji"] or "👤"),
            }
            for r in rows
        ]

    def list_dg_collab_rooms(self, conn: sqlite3.Connection, user_id: int) -> list[dict[str, Any]]:
        rows = conn.execute(
            """SELECT r.* FROM dg_collab_rooms r
               WHERE r.owner_user_id = ?
                  OR EXISTS (SELECT 1 FROM dg_collab_room_members m WHERE m.room_id = r.id AND m.user_id = ? AND m.invite_status != 'declined')
               ORDER BY CASE r.status WHEN 'active' THEN 0 WHEN 'lobby' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END,
                        r.updated_at DESC
               LIMIT 40""",
            (int(user_id), int(user_id)),
        ).fetchall()
        return [self._hydrate_dg_room(conn, r, int(user_id), include_members=True) for r in rows]

    def get_dg_collab_room(self, conn: sqlite3.Connection, room_id: int, viewer_id: int) -> dict[str, Any] | None:
        row = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        if not row:
            return None
        is_member = (
            int(row["owner_user_id"]) == int(viewer_id)
            or conn.execute(
                "SELECT 1 FROM dg_collab_room_members WHERE room_id = ? AND user_id = ?",
                (int(room_id), int(viewer_id)),
            ).fetchone() is not None
        )
        if not is_member:
            return None
        return self._hydrate_dg_room(conn, row, int(viewer_id), include_members=True)

    def create_dg_collab_room(self, conn: sqlite3.Connection, owner_user_id: int, owner_username: str, payload: dict[str, Any]) -> dict[str, Any]:
        course_name = str(payload.get("course_name") or "").strip()[:100]
        if not course_name:
            raise ValueError("Course name is required.")
        hc = max(1, min(36, int(payload.get("holes_count") or 18)))
        layout = str(payload.get("layout") or f"Main {hc}").strip()[:60]
        hp_raw = payload.get("hole_pars")
        if isinstance(hp_raw, list):
            pars = [max(1, min(9, int(x or 3))) for x in hp_raw[:hc]]
        else:
            pars = [max(1, min(9, int(x.strip()))) for x in str(hp_raw or "").split(",") if x.strip().isdigit()][:hc]
        while len(pars) < hc:
            pars.append(3)
        cpar = sum(pars)
        hd_raw = payload.get("hole_distances")
        hd_str = ",".join(str(x) for x in hd_raw[:hc]) if isinstance(hd_raw, list) else str(hd_raw or "").strip()[:400]
        hl_raw = payload.get("hole_labels")
        hl_str = ",".join(str(x).strip()[:8] for x in hl_raw[:hc]) if isinstance(hl_raw, list) else str(hl_raw or "").strip()[:300]
        pins_raw = payload.get("hole_pins_json") or payload.get("hole_pins") or "{}"
        pins_str = json.dumps(pins_raw)[:48000] if isinstance(pins_raw, (dict, list)) else str(pins_raw)[:48000]
        dist_unit = "m" if str(payload.get("distance_unit") or "ft").lower() == "m" else "ft"
        rnd_fmt = str(payload.get("round_format") or "singles").strip().lower()[:24] or "singles"
        # ALWAYS off by default unless room owner explicitly enables track_others_mode
        track_others = 1 if bool(payload.get("track_others_mode", False)) else 0
        play_mode = "shots" if str(payload.get("play_mode") or "classic").lower() == "shots" else "classic"
        code = self._gen_dg_room_code(conn)
        ts = now_iso()
        cur = conn.execute(
            """INSERT INTO dg_collab_rooms (
                room_code, owner_user_id, owner_username, course_name, layout, holes_count,
                course_par, hole_pars, hole_distances, hole_labels, hole_pins_json,
                distance_unit, round_format, track_others_mode, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'lobby', ?, ?)""",
            (
                code, int(owner_user_id), str(owner_username or "")[:64], course_name, layout, hc,
                cpar, ",".join(str(x) for x in pars), hd_str, hl_str, pins_str,
                dist_unit, rnd_fmt, track_others, ts, ts,
            ),
        )
        rid = int(cur.lastrowid)
        ou, od = self._dg_room_user_label(conn, int(owner_user_id), owner_username)
        conn.execute(
            """INSERT INTO dg_collab_room_members (
                room_id, user_id, username, display_name, role, invite_status, play_mode, updated_at
            ) VALUES (?, ?, ?, ?, 'owner', 'joined', ?, ?)""",
            (rid, int(owner_user_id), ou, od, play_mode, ts),
        )
        invited_ids = payload.get("invited_user_ids") or []
        if isinstance(invited_ids, list):
            seen = {int(owner_user_id)}
            for raw_uid in invited_ids[:16]:
                try:
                    tuid = int(raw_uid)
                except Exception:
                    continue
                if tuid in seen or tuid <= 0:
                    continue
                seen.add(tuid)
                tu = conn.execute("SELECT id, username FROM users WHERE id = ? AND status = 'approved'", (tuid,)).fetchone()
                if not tu:
                    continue
                un, dn = self._dg_room_user_label(conn, tuid, str(tu["username"] or ""))
                conn.execute(
                    """INSERT OR IGNORE INTO dg_collab_room_members (
                        room_id, user_id, username, display_name, role, invite_status, play_mode, updated_at
                    ) VALUES (?, ?, ?, ?, 'player', 'invited', 'classic', ?)""",
                    (rid, tuid, un, dn, ts),
                )
        row = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (rid,)).fetchone()
        return self._hydrate_dg_room(conn, row, int(owner_user_id), include_members=True)

    def join_dg_collab_room(self, conn: sqlite3.Connection, room_id: int, user_id: int, username: str) -> dict[str, Any] | None:
        row = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        if not row:
            return None
        if row["status"] == "cancelled":
            raise ValueError("This room was cancelled.")
        ts = now_iso()
        un, dn = self._dg_room_user_label(conn, int(user_id), username)
        existing = conn.execute(
            "SELECT id, invite_status FROM dg_collab_room_members WHERE room_id = ? AND user_id = ?",
            (int(room_id), int(user_id)),
        ).fetchone()
        if existing:
            if existing["invite_status"] in ("invited", "declined"):
                conn.execute(
                    "UPDATE dg_collab_room_members SET invite_status = 'joined', username = ?, display_name = ?, updated_at = ? WHERE id = ?",
                    (un, dn, ts, int(existing["id"])),
                )
        else:
            conn.execute(
                """INSERT INTO dg_collab_room_members (
                    room_id, user_id, username, display_name, role, invite_status, play_mode, updated_at
                ) VALUES (?, ?, ?, ?, 'player', 'joined', 'classic', ?)""",
                (int(room_id), int(user_id), un, dn, ts),
            )
        conn.execute("UPDATE dg_collab_rooms SET updated_at = ? WHERE id = ?", (ts, int(room_id)))
        return self.get_dg_collab_room(conn, int(room_id), int(user_id))

    def join_dg_collab_room_by_code(self, conn: sqlite3.Connection, code: str, user_id: int, username: str) -> dict[str, Any]:
        c = str(code or "").strip().upper()
        if len(c) < 4:
            raise ValueError("Enter a valid room code.")
        row = conn.execute("SELECT id FROM dg_collab_rooms WHERE UPPER(room_code) = ?", (c,)).fetchone()
        if not row:
            raise ValueError("No collab room found with that code.")
        res = self.join_dg_collab_room(conn, int(row["id"]), int(user_id), username)
        if not res:
            raise ValueError("Could not join room.")
        return res

    def decline_dg_collab_room(self, conn: sqlite3.Connection, room_id: int, user_id: int) -> bool:
        ts = now_iso()
        cur = conn.execute(
            "UPDATE dg_collab_room_members SET invite_status = 'declined', updated_at = ? WHERE room_id = ? AND user_id = ? AND role != 'owner'",
            (ts, int(room_id), int(user_id)),
        )
        return cur.rowcount > 0

    def set_dg_collab_ready(self, conn: sqlite3.Connection, room_id: int, user_id: int, ready: bool, play_mode: str = "classic") -> dict[str, Any] | None:
        m = conn.execute(
            "SELECT * FROM dg_collab_room_members WHERE room_id = ? AND user_id = ?",
            (int(room_id), int(user_id)),
        ).fetchone()
        if not m:
            return None
        pm = "shots" if str(play_mode or "").lower() == "shots" else "classic"
        st = "ready" if ready else "joined"
        ts = now_iso()
        conn.execute(
            "UPDATE dg_collab_room_members SET invite_status = ?, play_mode = ?, updated_at = ? WHERE id = ?",
            (st, pm, ts, int(m["id"])),
        )
        conn.execute("UPDATE dg_collab_rooms SET updated_at = ? WHERE id = ?", (ts, int(room_id)))
        return self.get_dg_collab_room(conn, int(room_id), int(user_id))

    def invite_dg_collab_members(self, conn: sqlite3.Connection, room_id: int, owner_user_id: int, user_ids: list[Any]) -> dict[str, Any]:
        row = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        if not row:
            raise ValueError("Room not found.")
        if int(row["owner_user_id"]) != int(owner_user_id):
            raise ValueError("Only the room owner can invite players.")
        ts = now_iso()
        for raw_uid in (user_ids or [])[:16]:
            try:
                tuid = int(raw_uid)
            except Exception:
                continue
            if tuid <= 0:
                continue
            tu = conn.execute("SELECT id, username FROM users WHERE id = ? AND status = 'approved'", (tuid,)).fetchone()
            if not tu:
                continue
            un, dn = self._dg_room_user_label(conn, tuid, str(tu["username"] or ""))
            conn.execute(
                """INSERT OR IGNORE INTO dg_collab_room_members (
                    room_id, user_id, username, display_name, role, invite_status, play_mode, updated_at
                ) VALUES (?, ?, ?, ?, 'player', 'invited', 'classic', ?)""",
                (int(room_id), tuid, un, dn, ts),
            )
        conn.execute("UPDATE dg_collab_rooms SET updated_at = ? WHERE id = ?", (ts, int(room_id)))
        return self._hydrate_dg_room(conn, row, int(owner_user_id), include_members=True)

    def update_dg_collab_settings(self, conn: sqlite3.Connection, room_id: int, owner_user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        row = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        if not row:
            raise ValueError("Room not found.")
        if int(row["owner_user_id"]) != int(owner_user_id):
            raise ValueError("Only the room owner can update room settings.")
        if row["status"] in ("completed", "cancelled"):
            raise ValueError("Cannot edit a finished or cancelled room.")
        track_others = int(row["track_others_mode"] or 0)
        if "track_others_mode" in payload:
            track_others = 1 if bool(payload.get("track_others_mode")) else 0
        ts = now_iso()
        conn.execute(
            "UPDATE dg_collab_rooms SET track_others_mode = ?, updated_at = ? WHERE id = ?",
            (track_others, ts, int(room_id)),
        )
        updated = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        return self._hydrate_dg_room(conn, updated, int(owner_user_id), include_members=True)

    def start_dg_collab_room(self, conn: sqlite3.Connection, room_id: int, owner_user_id: int) -> dict[str, Any]:
        row = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        if not row:
            raise ValueError("Room not found.")
        if int(row["owner_user_id"]) != int(owner_user_id):
            raise ValueError("Only the room owner can start the round.")
        if row["status"] == "active":
            return self._hydrate_dg_room(conn, row, int(owner_user_id), include_members=True)
        if row["status"] != "lobby":
            raise ValueError("Room is not in lobby state.")
        ts = now_iso()
        conn.execute(
            "UPDATE dg_collab_rooms SET status = 'active', started_at = ?, updated_at = ? WHERE id = ?",
            (ts, ts, int(room_id)),
        )
        updated = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        return self._hydrate_dg_room(conn, updated, int(owner_user_id), include_members=True)

    def submit_dg_collab_score(self, conn: sqlite3.Connection, room_id: int, user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        # Players push at the same time all round: read + merge + write of the room's pins must not interleave.
        with self._txn(conn):
            return self._submit_dg_collab_score(conn, room_id, user_id, payload)

    def _mirror_room_pins_to_course(self, conn: sqlite3.Connection, row: sqlite3.Row, user_id: int, hc: int, room_pins_json: str) -> None:
        """Older apps (no `client_course_sync`) rely on the room to carry their marks to the shared course. Only NEW items go across,
        never a move and never the room's pars/distances/labels, so a stale or temporarily edited room copy can't overwrite the course."""
        scfg = self.get_settings(conn)
        if not (scfg.get("community_enabled", False) and scfg.get("auto_sync_courses", True)):
            return
        urow = conn.execute("SELECT username FROM users WHERE id = ?", (int(user_id),)).fetchone()
        uname = str((urow["username"] if urow else "") or "")
        layout = row["layout"] or "Main 18"
        crow = self._find_shared_course(conn, str(row["course_name"] or ""), str(layout))
        room_pins = self._safe_json_loads(room_pins_json, {})
        if crow:
            new_only = self._only_new_items(self._safe_json_loads(crow["hole_pins_json"], {}), room_pins if isinstance(room_pins, dict) else {})
            if not new_only:
                return
            self.upsert_shared_course(conn, int(user_id), uname, {
                "name": row["course_name"], "layout": layout, "holes_count": hc, "hole_pins_json": new_only, "delta": True,
            })
        else:
            self.upsert_shared_course(conn, int(user_id), uname, {
                "name": row["course_name"], "layout": layout, "holes_count": hc, "hole_pars": row["hole_pars"] or "",
                "hole_distances": row["hole_distances"] or "", "hole_labels": row["hole_labels"] or "",
                "hole_pins_json": room_pins_json, "distance_unit": row["distance_unit"] or "ft",
            })

    def _submit_dg_collab_score(self, conn: sqlite3.Connection, room_id: int, user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        row = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        if not row:
            raise ValueError("Room not found.")
        if row["status"] == "cancelled":
            raise ValueError("Room was cancelled.")
        m = conn.execute(
            "SELECT * FROM dg_collab_room_members WHERE room_id = ? AND user_id = ?",
            (int(room_id), int(user_id)),
        ).fetchone()
        if not m:
            raise ValueError("You are not a member of this room.")
        hc = max(1, min(36, int(row["holes_count"] or 18)))
        track_others = bool(int(row["track_others_mode"] or 0))
        raw_sc = payload.get("self_scores")
        clean_sc: list[int | None] = []
        if isinstance(raw_sc, list):
            for i in range(hc):
                v = raw_sc[i] if i < len(raw_sc) else None
                try:
                    iv = int(v) if v not in (None, "") else 0
                except Exception:
                    iv = 0
                clean_sc.append(iv if 1 <= iv <= 30 else None)
        else:
            clean_sc = self._safe_json_loads(m["self_scores_json"], [])
        raw_obs = payload.get("self_obs")
        clean_obs = [max(0, min(20, int(x or 0))) for x in raw_obs[:hc]] if isinstance(raw_obs, list) else self._safe_json_loads(m["self_obs_json"], [])
        raw_shots = payload.get("self_shots")
        clean_shots = [s for s in raw_shots[:300] if isinstance(s, dict)] if isinstance(raw_shots, list) else self._safe_json_loads(m["self_shots_json"], [])
        pm = "shots" if str(payload.get("play_mode") or m["play_mode"] or "classic").lower() == "shots" else "classic"
        tot = sum(int(v) for v in clean_sc if isinstance(v, int) and v > 0)
        other_json = str(m["other_scores_json"] or "{}")
        if track_others and isinstance(payload.get("other_scores"), dict):
            clean_other: dict[str, list[int | None]] = {}
            for k, arr in list(payload["other_scores"].items())[:20]:
                if not str(k).isdigit() or int(k) == int(user_id) or not isinstance(arr, list):
                    continue
                c_arr: list[int | None] = []
                for i in range(hc):
                    vv = arr[i] if i < len(arr) else None
                    try:
                        ivv = int(vv) if vv not in (None, "") else 0
                    except Exception:
                        ivv = 0
                    c_arr.append(ivv if 1 <= ivv <= 30 else None)
                clean_other[str(int(k))] = c_arr
            other_json = json.dumps(clean_other)[:24000]
        finished = 1 if payload.get("finished") else int(m["finished"] or 0)
        ts = now_iso()
        fin_at = ts if (finished and not m["finished_at"]) else m["finished_at"]
        inv_st = m["invite_status"] if m["invite_status"] in ("joined", "ready") else "joined"
        conn.execute(
            """UPDATE dg_collab_room_members SET
                invite_status = ?, play_mode = ?, self_scores_json = ?, self_obs_json = ?,
                self_shots_json = ?, other_scores_json = ?, total_score = ?,
                finished = ?, finished_at = ?, updated_at = ?
               WHERE id = ?""",
            (
                inv_st, pm, json.dumps(clean_sc)[:4000], json.dumps(clean_obs)[:2000],
                json.dumps(clean_shots)[:64000], other_json, tot,
                finished, fin_at, ts, int(m["id"]),
            ),
        )
        # Hole par overrides: ONLY the room owner may set them (everyone else's value is ignored).
        if isinstance(payload.get("par_overrides"), dict) and int(row["owner_user_id"]) == int(user_id) and row["status"] in ("lobby", "active"):
            new_ovr = self._clean_par_overrides(payload.get("par_overrides"), hc)
            if new_ovr != self._clean_par_overrides(row["par_overrides_json"], hc):
                conn.execute(
                    "UPDATE dg_collab_rooms SET par_overrides_json = ?, updated_at = ? WHERE id = ?",
                    (json.dumps(new_ovr), ts, int(room_id)),
                )
        # Live tee/pin updates: everyone can ADD what the room lacks; only the room owner can MOVE a pin/tee or change which one is in play.
        inc_pins_raw = payload.get("hole_pins") if isinstance(payload.get("hole_pins"), dict) else None
        if inc_pins_raw is None and payload.get("hole_pins_json"):
            inc_pins_raw = self._safe_json_loads(payload.get("hole_pins_json"), {})
        if isinstance(inc_pins_raw, dict) and inc_pins_raw:
            ex_room_pins = self._safe_json_loads(row["hole_pins_json"], {})
            ex_room_pins = ex_room_pins if isinstance(ex_room_pins, dict) else {}
            leader = int(row["owner_user_id"]) == int(user_id) and row["status"] in ("lobby", "active")
            merged_room_pins = self._merge_room_pins(ex_room_pins, inc_pins_raw, leader)
            if merged_room_pins != ex_room_pins:
                new_room_pins_json = json.dumps(merged_room_pins)[:64000]
                conn.execute("UPDATE dg_collab_rooms SET hole_pins_json = ?, updated_at = ? WHERE id = ?", (new_room_pins_json, ts, int(room_id)))
                # Apps that manage the course themselves (client_course_sync) save to it at the end of the round; older apps rely on this.
                if not payload.get("client_course_sync"):
                    conn.execute("SAVEPOINT room_mirror")
                    try:
                        self._mirror_room_pins_to_course(conn, row, int(user_id), hc, new_room_pins_json)
                        conn.execute("RELEASE room_mirror")
                    except Exception:
                        conn.execute("ROLLBACK TO room_mirror")
                        conn.execute("RELEASE room_mirror")
        # Auto-complete when every joined/ready member has finished
        active_ms = conn.execute(
            "SELECT finished FROM dg_collab_room_members WHERE room_id = ? AND invite_status IN ('joined', 'ready')",
            (int(room_id),),
        ).fetchall()
        if row["status"] == "active" and active_ms and all(int(x["finished"] or 0) == 1 for x in active_ms):
            fresh_row = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone() or row
            hydrated = self._hydrate_dg_room(conn, fresh_row, int(user_id), include_members=True)
            shared_round = self._build_dg_collab_shared_round(hydrated, hydrated["members"])
            conn.execute(
                "UPDATE dg_collab_rooms SET status = 'completed', completed_at = ?, shared_round_json = ?, updated_at = ? WHERE id = ?",
                (ts, json.dumps(shared_round)[:128000], ts, int(room_id)),
            )
        else:
            conn.execute("UPDATE dg_collab_rooms SET updated_at = ? WHERE id = ?", (ts, int(room_id)))
        return self.get_dg_collab_room(conn, int(room_id), int(user_id)) or {}

    def finalize_dg_collab_room(self, conn: sqlite3.Connection, room_id: int, owner_user_id: int) -> dict[str, Any]:
        row = conn.execute("SELECT * FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        if not row:
            raise ValueError("Room not found.")
        if int(row["owner_user_id"]) != int(owner_user_id):
            raise ValueError("Only the room owner can finalize the round.")
        ts = now_iso()
        hydrated = self._hydrate_dg_room(conn, row, int(owner_user_id), include_members=True)
        shared_round = self._build_dg_collab_shared_round(hydrated, hydrated["members"])
        conn.execute(
            "UPDATE dg_collab_rooms SET status = 'completed', completed_at = ?, shared_round_json = ?, updated_at = ? WHERE id = ?",
            (ts, json.dumps(shared_round)[:128000], ts, int(room_id)),
        )
        return self.get_dg_collab_room(conn, int(room_id), int(owner_user_id)) or {}

    def claim_dg_collab_room_copy(self, conn: sqlite3.Connection, room_id: int, user_id: int) -> dict[str, Any]:
        room = self.get_dg_collab_room(conn, int(room_id), int(user_id))
        if not room:
            raise ValueError("Room not found or access denied.")
        sr = room.get("shared_round") or {}
        if not sr or not sr.get("scores"):
            sr = self._build_dg_collab_shared_round(room, room.get("members") or [])
        oriented_scores = []
        for sc in sr.get("scores") or []:
            sc_c = dict(sc)
            sc_c["is_me"] = 1 if int(sc.get("user_id") or 0) == int(user_id) else 0
            oriented_scores.append(sc_c)
        sr_out = dict(sr)
        sr_out["scores"] = oriented_scores
        ts = now_iso()
        conn.execute(
            "UPDATE dg_collab_room_members SET synced_copy = 1, updated_at = ? WHERE room_id = ? AND user_id = ?",
            (ts, int(room_id), int(user_id)),
        )
        return {"ok": True, "room_id": int(room_id), "room_code": room["room_code"], "shared_round": sr_out}

    def cancel_dg_collab_room(self, conn: sqlite3.Connection, room_id: int, owner_user_id: int) -> bool:
        row = conn.execute("SELECT owner_user_id FROM dg_collab_rooms WHERE id = ?", (int(room_id),)).fetchone()
        if not row:
            return False
        if int(row["owner_user_id"]) != int(owner_user_id):
            raise ValueError("Only the room owner can cancel this room.")
        ts = now_iso()
        conn.execute("UPDATE dg_collab_rooms SET status = 'cancelled', updated_at = ? WHERE id = ?", (ts, int(room_id)))
        return True

    # ------------------------------------------------------------------
    # Unclaimed Dummy / Placeholder Player Accounts (Admin-managed)
    # Strictly isolated from `users` — ZERO login, session, or E2EE keys
    # ------------------------------------------------------------------

    @staticmethod
    def _canon_player_key(name: str) -> str:
        s = re.sub(r"\(\s*cali(?:fornia)?\s*\)", " ", str(name or ""), flags=re.I)
        s = re.sub(r"[^a-z0-9\s]+", " ", s.lower())
        return " ".join(s.split())

    def _unique_dummy_username(self, conn: sqlite3.Connection, display_name: str) -> str:
        slug = re.sub(r"[^a-z0-9]+", "_", str(display_name or "player").lower()).strip("_")[:28] or "player"
        base = f"guest_{slug}"
        cand = base
        idx = 2
        while conn.execute("SELECT 1 FROM dummy_players WHERE LOWER(username) = LOWER(?)", (cand,)).fetchone() or \
              conn.execute("SELECT 1 FROM users WHERE LOWER(username) = LOWER(?)", (cand,)).fetchone():
            cand = f"{base}_{idx}"
            idx += 1
        return cand

    def _serialize_dummy_player(self, row: sqlite3.Row | dict[str, Any], include_detail: bool = True, include_admin: bool = False) -> dict[str, Any]:
        d = dict(row)
        dp_id = int(d["id"])
        try:
            aliases = json.loads(d.get("aliases_json") or "[]")
            if not isinstance(aliases, list):
                aliases = []
        except Exception:
            aliases = []
        try:
            raw_sum = json.loads(d.get("summary_json") or "{}")
            if not isinstance(raw_sum, dict):
                raw_sum = {}
        except Exception:
            raw_sum = {}
        out_sum = dict(raw_sum)
        if not include_detail and isinstance(out_sum.get("disc_golf"), dict):
            dg_s = dict(out_sum["disc_golf"])
            dg_s.pop("recent_rounds", None)
            out_sum["disc_golf"] = dg_s
        claimed_uid = int(d["claimed_user_id"]) if d.get("claimed_user_id") is not None else None
        out: dict[str, Any] = {
            "dummy_id": dp_id,
            "user_id": claimed_uid if claimed_uid is not None else -dp_id,
            "username": str(d.get("username") or f"guest_{dp_id}"),
            "display_name": str(d.get("display_name") or f"Player {dp_id}"),
            "canonical_name": str(d.get("canonical_name") or ""),
            "avatar_emoji": str(d.get("avatar_emoji") or "👻"),
            "bio": "Unclaimed placeholder player — an admin can link this to a real account once they sign up." if claimed_uid is None else "",
            "is_dummy": claimed_uid is None,
            "is_unclaimed": claimed_uid is None,
            "claimed_user_id": claimed_uid,
            "aliases": [str(a) for a in aliases if str(a).strip()],
            "is_public": True,
            "share_disc_golf": bool(isinstance(raw_sum.get("disc_golf"), dict)),
            "share_running": bool(isinstance(raw_sum.get("running"), dict)),
            "share_dg_rounds": True,
            "allow_follows": False,
            "allow_round_tags": True,
            "locked_friends_only": False,
            "followers_count": 0,
            "follow_status": "",
            "is_following": False,
            "is_mutual": False,
            "summary": out_sum,
            "updated_at": str(d.get("updated_at") or ""),
        }
        if include_admin:
            out["created_by_user_id"] = int(d["created_by_user_id"]) if d.get("created_by_user_id") is not None else None
            out["notes"] = str(d.get("notes") or "")
            out["created_at"] = str(d.get("created_at") or "")
            out["claimed_username"] = str(d.get("claimed_username") or "")
            out["created_by_username"] = str(d.get("created_by_username") or "")
            out["pending_tags_count"] = int(d.get("pending_tags_count") or 0)
        return out

    def _merge_dummy_summary(self, existing_raw: str, incoming: dict[str, Any] | None) -> str:
        try:
            cur = json.loads(existing_raw or "{}")
            if not isinstance(cur, dict):
                cur = {}
        except Exception:
            cur = {}
        if not isinstance(incoming, dict) or not incoming:
            return json.dumps(cur)[:64000]
        if isinstance(incoming.get("disc_golf"), dict):
            inc_dg = incoming["disc_golf"]
            cur_dg = cur.get("disc_golf") if isinstance(cur.get("disc_golf"), dict) else {}
            if int(inc_dg.get("rounds_count") or 0) >= int(cur_dg.get("rounds_count") or 0):
                clean_dg = {k: inc_dg[k] for k in ("rounds_count", "rounds_18_count", "non_18_count", "holes_played", "avg_score", "avg_diff", "best_score", "best_diff", "aces", "birdies", "favorite_course", "recent_rounds") if k in inc_dg}
                if isinstance(clean_dg.get("recent_rounds"), list):
                    clean_dg["recent_rounds"] = [r for r in clean_dg["recent_rounds"][:50] if isinstance(r, dict) and not r.get("is_partial") and not r.get("exclude_from_stats")]
                cur["disc_golf"] = clean_dg
        return json.dumps(cur)[:64000]

    def _create_dummy_round_tag(self, conn: sqlite3.Connection, from_user_id: int, from_username: str, dp_row: sqlite3.Row, payload: dict[str, Any]) -> dict[str, Any]:
        course_name = str(payload.get("course_name") or "").strip()[:120]
        if not course_name:
            raise ValueError("Course name is required.")
        layout = str(payload.get("layout") or "Main 18").strip()[:64]
        date = str(payload.get("date") or now_iso()[:10]).strip()[:20]
        hc = max(1, min(36, int(payload.get("holes_count") or 18)))
        hp_str = str(payload.get("hole_pars") or "").strip()[:200]
        hp_vals = [int(x) for x in hp_str.split(",") if x.strip().isdigit()][:hc] if hp_str else []
        cpar = sum(hp_vals) if len(hp_vals) == hc else max(1, int(payload.get("course_par") or hc * 3))
        raw_scores = payload.get("scores")
        if isinstance(raw_scores, str):
            try:
                raw_scores = json.loads(raw_scores or "[]")
            except Exception:
                raw_scores = []
        if not isinstance(raw_scores, list) or not raw_scores:
            raise ValueError("At least one player score is required.")
        clean_scores = []
        for sc in raw_scores[:16]:
            if not isinstance(sc, dict):
                continue
            pname = str(sc.get("player_name") or "").strip()[:80]
            if not pname:
                continue
            clean_scores.append({
                "player_name": pname,
                "is_me": 1 if sc.get("is_me") else 0,
                "is_recipient": 1 if sc.get("is_recipient") else 0,
                "total_score": int(sc.get("total_score") or 0),
                "hole_scores": str(sc.get("hole_scores") or "").strip()[:240],
                "aces": int(sc.get("aces") or 0), "birdies": int(sc.get("birdies") or 0),
                "pars": int(sc.get("pars") or 0), "bogeys": int(sc.get("bogeys") or 0),
                "doubles": int(sc.get("doubles") or 0), "triples": int(sc.get("triples") or 0),
                "fly_bogeys": int(sc.get("fly_bogeys") or 0), "ob_strokes": int(sc.get("ob_strokes") or 0),
                "notes": str(sc.get("notes") or "").strip()[:200],
            })
        dup = conn.execute(
            "SELECT id FROM dummy_round_tags WHERE from_user_id = ? AND dummy_player_id = ? AND lower(course_name) = lower(?) AND date = ?",
            (int(from_user_id), int(dp_row["id"]), course_name, date),
        ).fetchone()
        if dup:
            raise ValueError(f"Already queued for @{dp_row['username']} (awaiting claim).")
        ap_raw = payload.get("active_pins_json")
        ap_str = json.dumps(ap_raw) if isinstance(ap_raw, dict) else (str(ap_raw).strip()[:8000] if ap_raw else "{}")
        sl_raw = payload.get("shot_log_json")
        sl_str = json.dumps(sl_raw)[:48000] if isinstance(sl_raw, list) else (str(sl_raw).strip()[:48000] if sl_raw else "[]")
        ts = now_iso()
        cur = conn.execute(
            """INSERT INTO dummy_round_tags (
                from_user_id, from_username, dummy_player_id,
                course_name, layout, date, holes_count, course_par, hole_pars,
                active_pins_json, weather, wind, notes, scores_json, shot_log_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                int(from_user_id), str(from_username or "")[:64], int(dp_row["id"]),
                course_name, layout, date, hc, cpar, hp_str, ap_str,
                str(payload.get("weather") or "").strip()[:60],
                str(payload.get("wind") or "").strip()[:60],
                str(payload.get("notes") or "").strip()[:500],
                json.dumps(clean_scores)[:24000], sl_str, ts,
            ),
        )
        return {
            "id": int(cur.lastrowid), "to_user_id": -int(dp_row["id"]), "to_username": str(dp_row["username"]),
            "dummy_player_id": int(dp_row["id"]), "course_name": course_name, "date": date,
            "status": "awaiting_claim", "created_at": ts,
        }

    def list_dummy_players(self, conn: sqlite3.Connection, include_claimed: bool = True, include_admin: bool = False) -> list[dict[str, Any]]:
        where = "" if include_claimed else "WHERE dp.claimed_user_id IS NULL"
        rows = conn.execute(
            f"""SELECT dp.*,
                       u_claim.username AS claimed_username,
                       u_cre.username AS created_by_username,
                       (SELECT COUNT(*) FROM dummy_round_tags t WHERE t.dummy_player_id = dp.id) AS pending_tags_count
                FROM dummy_players dp
                LEFT JOIN users u_claim ON u_claim.id = dp.claimed_user_id
                LEFT JOIN users u_cre ON u_cre.id = dp.created_by_user_id
                {where}
                ORDER BY (dp.claimed_user_id IS NOT NULL) ASC, LOWER(dp.display_name) ASC"""
        ).fetchall()
        return [self._serialize_dummy_player(r, include_detail=include_admin, include_admin=include_admin) for r in rows]

    def ensure_dummy_players(self, conn: sqlite3.Connection, actor_user_id: int | None, players: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Match each player against real approved users first, then existing dummy players, else create an unclaimed placeholder."""
        real_rows = conn.execute(
            """SELECT u.id AS user_id, u.username, COALESCE(cp.display_name, '') AS display_name,
                      COALESCE(cp.avatar_emoji, '👤') AS avatar_emoji
               FROM users u
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE u.status = 'approved'"""
        ).fetchall()
        real_by_key: dict[str, dict[str, Any]] = {}
        for rr in real_rows:
            d = dict(rr)
            for cand in (d["username"], d["display_name"]):
                ck = self._canon_player_key(cand)
                if ck and ck not in real_by_key:
                    real_by_key[ck] = d

        existing_dummies = [dict(r) for r in conn.execute("SELECT * FROM dummy_players").fetchall()]
        dummy_by_key: dict[str, dict[str, Any]] = {}
        for dr in existing_dummies:
            dummy_by_key[str(dr["canonical_name"])] = dr
            try:
                for al in json.loads(dr.get("aliases_json") or "[]"):
                    ak = self._canon_player_key(str(al))
                    if ak and ak not in dummy_by_key:
                        dummy_by_key[ak] = dr
            except Exception:
                pass

        ts = now_iso()
        results: list[dict[str, Any]] = []
        for item in (players or [])[:100]:
            if not isinstance(item, dict):
                continue
            raw_name = str(item.get("name") or "").strip()[:80]
            ck = self._canon_player_key(raw_name)
            if not ck or ck in ("you", "me", "player", "guest"):
                continue
            raw_aliases = item.get("aliases") if isinstance(item.get("aliases"), list) else []
            alias_list = [str(a).strip()[:80] for a in raw_aliases if str(a).strip()]
            if raw_name not in alias_list:
                alias_list.insert(0, raw_name)
            alias_keys = [self._canon_player_key(a) for a in alias_list if self._canon_player_key(a)]
            inc_sum = item.get("summary") if isinstance(item.get("summary"), dict) else None

            # 1. Real approved user match
            real_hit = real_by_key.get(ck)
            if not real_hit:
                for ak in alias_keys:
                    if ak in real_by_key:
                        real_hit = real_by_key[ak]
                        break
            if real_hit:
                results.append({
                    "input_name": raw_name, "matched": "user", "is_dummy": False,
                    "user_id": int(real_hit["user_id"]), "username": str(real_hit["username"]),
                    "display_name": str(real_hit["display_name"] or real_hit["username"]),
                    "avatar_emoji": str(real_hit["avatar_emoji"] or "👤"),
                    "aliases": alias_list,
                })
                continue

            # 2. Existing dummy player match (canonical or alias)
            dp_hit = dummy_by_key.get(ck)
            if not dp_hit:
                for ak in alias_keys:
                    if ak in dummy_by_key:
                        dp_hit = dummy_by_key[ak]
                        break
            if dp_hit:
                dp_id = int(dp_hit["id"])
                try:
                    cur_al = json.loads(dp_hit.get("aliases_json") or "[]")
                    if not isinstance(cur_al, list):
                        cur_al = []
                except Exception:
                    cur_al = []
                merged_al = list(dict.fromkeys([*(str(x).strip() for x in cur_al if str(x).strip()), *alias_list]))[:40]
                new_sum = self._merge_dummy_summary(str(dp_hit.get("summary_json") or "{}"), inc_sum)
                conn.execute(
                    "UPDATE dummy_players SET aliases_json = ?, summary_json = ?, updated_at = ? WHERE id = ?",
                    (json.dumps(merged_al), new_sum, ts, dp_id),
                )
                dp_hit["aliases_json"] = json.dumps(merged_al)
                dp_hit["summary_json"] = new_sum
                for a in merged_al:
                    ak = self._canon_player_key(a)
                    if ak:
                        dummy_by_key[ak] = dp_hit
                if dp_hit.get("claimed_user_id") is not None:
                    c_uid = int(dp_hit["claimed_user_id"])
                    u_real = conn.execute(
                        """SELECT u.id AS user_id, u.username, COALESCE(cp.display_name, '') AS display_name,
                                  COALESCE(cp.avatar_emoji, '👤') AS avatar_emoji
                           FROM users u LEFT JOIN community_profiles cp ON cp.user_id = u.id WHERE u.id = ?""",
                        (c_uid,),
                    ).fetchone()
                    if u_real:
                        results.append({
                            "input_name": raw_name, "matched": "claimed", "is_dummy": False, "dummy_id": dp_id,
                            "user_id": int(u_real["user_id"]), "username": str(u_real["username"]),
                            "display_name": str(u_real["display_name"] or u_real["username"]),
                            "avatar_emoji": str(u_real["avatar_emoji"] or "👤"),
                            "aliases": merged_al,
                        })
                        continue
                ser = self._serialize_dummy_player(dp_hit, include_detail=False)
                ser["input_name"] = raw_name
                ser["matched"] = "dummy"
                results.append(ser)
                continue

            # 3. Create new unclaimed placeholder
            uname = self._unique_dummy_username(conn, raw_name)
            new_sum = self._merge_dummy_summary("{}", inc_sum)
            cur = conn.execute(
                """INSERT INTO dummy_players (
                    canonical_name, display_name, username, avatar_emoji, aliases_json,
                    created_by_user_id, claimed_user_id, summary_json, notes, created_at, updated_at
                ) VALUES (?, ?, ?, '👻', ?, ?, NULL, ?, ?, ?, ?)""",
                (ck, raw_name, uname, json.dumps(alias_list[:40]), actor_user_id, new_sum, str(item.get("notes") or "")[:240], ts, ts),
            )
            new_row = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (int(cur.lastrowid),)).fetchone()
            nr_d = dict(new_row)
            dummy_by_key[ck] = nr_d
            for ak in alias_keys:
                dummy_by_key[ak] = nr_d
            ser = self._serialize_dummy_player(nr_d, include_detail=False)
            ser["input_name"] = raw_name
            ser["matched"] = "created"
            results.append(ser)
        return results

    def update_dummy_player_stats(self, conn: sqlite3.Connection, dummy_id: int, summary: dict[str, Any]) -> dict[str, Any] | None:
        row = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (int(dummy_id),)).fetchone()
        if not row:
            return None
        new_sum = self._merge_dummy_summary(str(row["summary_json"] or "{}"), summary)
        ts = now_iso()
        conn.execute("UPDATE dummy_players SET summary_json = ?, updated_at = ? WHERE id = ?", (new_sum, ts, int(dummy_id)))
        updated = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (int(dummy_id),)).fetchone()
        return self._serialize_dummy_player(updated, include_detail=True) if updated else None

    def link_dummy_player_to_user(self, conn: sqlite3.Connection, dummy_id: int, target_user_id: int, actor_id: int | None = None) -> dict[str, Any]:
        dp = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (int(dummy_id),)).fetchone()
        if not dp:
            raise ValueError("Placeholder player not found.")
        u = conn.execute("SELECT id, username, status FROM users WHERE id = ?", (int(target_user_id),)).fetchone()
        if not u or str(u["status"] or "") != "approved":
            raise ValueError("Target user not found or not approved.")
        ts = now_iso()
        conn.execute("UPDATE dummy_players SET claimed_user_id = ?, updated_at = ? WHERE id = ?", (int(u["id"]), ts, int(dummy_id)))
        # Migrate queued round tags into the real user's pending Approvals inbox
        queued = conn.execute("SELECT * FROM dummy_round_tags WHERE dummy_player_id = ?", (int(dummy_id),)).fetchall()
        migrated = 0
        for qt in queued:
            if int(qt["from_user_id"]) == int(u["id"]):
                conn.execute("DELETE FROM dummy_round_tags WHERE id = ?", (int(qt["id"]),))
                continue
            dup = conn.execute(
                "SELECT id FROM shared_round_tags WHERE from_user_id = ? AND to_user_id = ? AND lower(course_name) = lower(?) AND date = ? AND status = 'pending'",
                (int(qt["from_user_id"]), int(u["id"]), qt["course_name"], qt["date"]),
            ).fetchone()
            if not dup:
                conn.execute(
                    """INSERT INTO shared_round_tags (
                        from_user_id, from_username, to_user_id, to_username,
                        course_name, layout, date, holes_count, course_par, hole_pars,
                        active_pins_json, weather, wind, notes, scores_json, shot_log_json,
                        status, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)""",
                    (
                        int(qt["from_user_id"]), qt["from_username"], int(u["id"]), str(u["username"]),
                        qt["course_name"], qt["layout"], qt["date"], int(qt["holes_count"]), int(qt["course_par"]),
                        qt["hole_pars"], qt["active_pins_json"], qt["weather"], qt["wind"], qt["notes"],
                        qt["scores_json"], qt["shot_log_json"], qt["created_at"],
                    ),
                )
                migrated += 1
            conn.execute("DELETE FROM dummy_round_tags WHERE id = ?", (int(qt["id"]),))
        self.log_event(conn, "admin_dummy_linked", actor_id, int(u["id"]), f"dummy={dummy_id} ({dp['display_name']}) -> @{u['username']} migrated_tags={migrated}")
        updated = conn.execute(
            """SELECT dp.*, u_claim.username AS claimed_username, u_cre.username AS created_by_username, 0 AS pending_tags_count
               FROM dummy_players dp
               LEFT JOIN users u_claim ON u_claim.id = dp.claimed_user_id
               LEFT JOIN users u_cre ON u_cre.id = dp.created_by_user_id
               WHERE dp.id = ?""",
            (int(dummy_id),),
        ).fetchone()
        return {"ok": True, "migrated_tags": migrated, "dummy": self._serialize_dummy_player(updated, include_detail=True, include_admin=True)}

    def unlink_dummy_player(self, conn: sqlite3.Connection, dummy_id: int, actor_id: int | None = None) -> dict[str, Any]:
        dp = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (int(dummy_id),)).fetchone()
        if not dp:
            raise ValueError("Placeholder player not found.")
        conn.execute("UPDATE dummy_players SET claimed_user_id = NULL, updated_at = ? WHERE id = ?", (now_iso(), int(dummy_id)))
        self.log_event(conn, "admin_dummy_unlinked", actor_id, None, f"dummy={dummy_id} ({dp['display_name']})")
        return {"ok": True, "dummy_id": int(dummy_id)}

    def merge_dummy_players(self, conn: sqlite3.Connection, from_id: int, into_id: int, actor_id: int | None = None) -> dict[str, Any]:
        if int(from_id) == int(into_id):
            raise ValueError("Pick two different placeholder players to merge.")
        src = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (int(from_id),)).fetchone()
        dst = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (int(into_id),)).fetchone()
        if not src or not dst:
            raise ValueError("Placeholder player not found.")
        try:
            sa = json.loads(src["aliases_json"] or "[]")
        except Exception:
            sa = []
        try:
            da = json.loads(dst["aliases_json"] or "[]")
        except Exception:
            da = []
        merged_al = list(dict.fromkeys([*(str(x).strip() for x in da if str(x).strip()), str(dst["display_name"]), str(src["display_name"]), *(str(x).strip() for x in sa if str(x).strip())]))[:60]
        try:
            src_sum = json.loads(src["summary_json"] or "{}")
        except Exception:
            src_sum = {}
        new_sum = self._merge_dummy_summary(str(dst["summary_json"] or "{}"), src_sum)
        claimed = dst["claimed_user_id"] if dst["claimed_user_id"] is not None else src["claimed_user_id"]
        ts = now_iso()
        conn.execute(
            "UPDATE dummy_players SET aliases_json = ?, summary_json = ?, claimed_user_id = ?, updated_at = ? WHERE id = ?",
            (json.dumps(merged_al), new_sum, claimed, ts, int(into_id)),
        )
        conn.execute("UPDATE dummy_round_tags SET dummy_player_id = ? WHERE dummy_player_id = ?", (int(into_id), int(from_id)))
        conn.execute("DELETE FROM dummy_players WHERE id = ?", (int(from_id),))
        self.log_event(conn, "admin_dummy_merged", actor_id, None, f"from={from_id} ({src['display_name']}) -> into={into_id} ({dst['display_name']})")
        return {"ok": True, "into_id": int(into_id), "aliases": merged_al}

    def rename_dummy_player(self, conn: sqlite3.Connection, dummy_id: int, display_name: str, aliases: list[str] | None = None, notes: str | None = None) -> dict[str, Any]:
        dp = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (int(dummy_id),)).fetchone()
        if not dp:
            raise ValueError("Placeholder player not found.")
        dn = str(display_name or dp["display_name"]).strip()[:80]
        ck = self._canon_player_key(dn)
        if not ck:
            raise ValueError("Valid display name required.")
        conflict = conn.execute("SELECT id FROM dummy_players WHERE canonical_name = ? AND id != ?", (ck, int(dummy_id))).fetchone()
        if conflict:
            raise ValueError(f"Another placeholder already uses '{dn}'. Use Merge instead.")
        try:
            cur_al = json.loads(dp["aliases_json"] or "[]")
        except Exception:
            cur_al = []
        new_al = list(dict.fromkeys([str(a).strip()[:80] for a in (aliases if aliases is not None else cur_al) if str(a).strip()]))[:60]
        if dn not in new_al:
            new_al.insert(0, dn)
        new_notes = str(notes if notes is not None else dp["notes"] or "")[:240]
        conn.execute(
            "UPDATE dummy_players SET canonical_name = ?, display_name = ?, aliases_json = ?, notes = ?, updated_at = ? WHERE id = ?",
            (ck, dn, json.dumps(new_al), new_notes, now_iso(), int(dummy_id)),
        )
        updated = conn.execute("SELECT * FROM dummy_players WHERE id = ?", (int(dummy_id),)).fetchone()
        return self._serialize_dummy_player(updated, include_detail=True, include_admin=True)

    def delete_dummy_player(self, conn: sqlite3.Connection, dummy_id: int, actor_id: int | None = None) -> bool:
        row = conn.execute("SELECT id, display_name FROM dummy_players WHERE id = ?", (int(dummy_id),)).fetchone()
        if not row:
            return False
        conn.execute("DELETE FROM dummy_players WHERE id = ?", (int(dummy_id),))
        self.log_event(conn, "admin_dummy_deleted", actor_id, None, f"dummy={dummy_id} ({row['display_name']})")
        return True

    # ------------------------------------------------------------------
    # Full Social Admin Panel Helpers (Staff / Admin Metadata + Round Confirmation)
    # ------------------------------------------------------------------
    def admin_list_social_overview(self, conn: sqlite3.Connection, tag_status: str = "all") -> dict[str, Any]:
        # Make sure every approved account has a profile row with explicit social-ON defaults
        conn.execute(
            """INSERT OR IGNORE INTO community_profiles (
                   user_id, display_name, is_public, visibility_mode,
                   share_disc_golf, share_dg_rounds, share_running, share_runs_detail,
                   show_on_leaderboards, allow_round_tags, share_auto_publish, updated_at
               )
               SELECT id, username, 1, 'server', 1, 1, 1, 1, 1, 1, 1, ?
               FROM users WHERE status = 'approved'""",
            (now_iso(),),
        )
        try:
            t_users = conn.execute(
                "SELECT DISTINCT to_user_id FROM shared_round_tags WHERE status = 'approved'"
            ).fetchall()
            for tu in t_users:
                self._backfill_approved_tags_into_profile(conn, int(tu["to_user_id"]))
        except Exception:
            pass
        scfg = self.get_settings(conn)
        urows = conn.execute(
            """SELECT u.id AS user_id, u.username, u.role, u.status, u.created_at,
                      cp.is_public, cp.display_name, cp.avatar_emoji, cp.bio, cp.visibility_mode,
                      cp.share_disc_golf, cp.share_dg_rounds, cp.share_dg_bag, cp.share_dg_extras,
                      cp.share_dg_round_players, cp.share_dg_round_detail, cp.share_dg_partial_rounds, cp.share_dg_courses,
                      cp.share_running, cp.share_runs_detail, cp.share_running_shoes,
                      cp.share_prs, cp.share_wellness, cp.share_goals_habits,
                      cp.show_on_leaderboards, cp.allow_follows, cp.hide_from_directory,
                      cp.allow_round_tags, cp.auto_accept_round_tags, cp.share_auto_publish,
                      COALESCE(cp.summary_json, '{}') AS summary_json,
                      COALESCE(cp.updated_at, '') AS profile_updated_at,
                      (SELECT MAX(sb.created_at) FROM sync_blobs sb WHERE sb.user_id = u.id) AS last_sync_at,
                      (SELECT MAX(sb.rev) FROM sync_blobs sb WHERE sb.user_id = u.id) AS latest_rev,
                      (SELECT COUNT(*) FROM community_follows cf WHERE cf.followee_id = u.id AND cf.status = 'accepted') AS followers_count,
                      (SELECT COUNT(*) FROM community_follows cf WHERE cf.follower_id = u.id AND cf.status = 'accepted') AS following_count,
                      (SELECT COUNT(*) FROM shared_round_tags st WHERE st.to_user_id = u.id AND st.status = 'pending') AS pending_in_tags,
                      (SELECT COUNT(*) FROM shared_round_tags st WHERE st.from_user_id = u.id) AS sent_tags
               FROM users u
               LEFT JOIN community_profiles cp ON cp.user_id = u.id
               WHERE u.status = 'approved'
               ORDER BY LOWER(u.username) ASC"""
        ).fetchall()
        users_out: list[dict[str, Any]] = []
        pub_cnt = with_data_cnt = empty_cnt = dg_cnt = run_cnt = 0
        for r in urows:
            rd = dict(r)
            try:
                sm = json.loads(rd.get("summary_json") or "{}")
                if not isinstance(sm, dict):
                    sm = {}
            except Exception:
                sm = {}
            dg = sm.get("disc_golf") if isinstance(sm.get("disc_golf"), dict) else {}
            rn = sm.get("running") if isinstance(sm.get("running"), dict) else {}
            dg_rds = int(dg.get("rounds_count") or 0)
            rn_cnt = int(rn.get("runs_count") or 0)
            has_sum = bool(sm) and (dg_rds > 0 or rn_cnt > 0 or bool(dg.get("recent_rounds")) or bool(rn.get("recent_runs")) or float(rn.get("total_miles") or 0) > 0)
            is_pub = bool(rd.get("is_public"))
            sh_dg = bool(rd.get("share_disc_golf"))
            sh_rn = bool(rd.get("share_running"))
            if is_pub:
                pub_cnt += 1
            if has_sum:
                with_data_cnt += 1
            else:
                empty_cnt += 1
            if sh_dg:
                dg_cnt += 1
            if sh_rn:
                run_cnt += 1
            users_out.append({
                "user_id": int(rd["user_id"]),
                "username": str(rd.get("username") or ""),
                "role": str(rd.get("role") or "user"),
                "display_name": str(rd.get("display_name") or rd.get("username") or ""),
                "avatar_emoji": str(rd.get("avatar_emoji") or "👤"),
                "is_public": is_pub,
                "visibility_mode": str(rd.get("visibility_mode") or "server"),
                "share_disc_golf": sh_dg,
                "share_dg_rounds": bool(rd.get("share_dg_rounds")),
                "share_dg_bag": bool(rd.get("share_dg_bag")),
                "share_dg_extras": bool(rd.get("share_dg_extras")),
                "share_dg_round_players": bool(rd.get("share_dg_round_players")),
                "share_dg_round_detail": bool(rd.get("share_dg_round_detail")),
                "share_dg_partial_rounds": True if rd.get("share_dg_partial_rounds") is None else bool(rd.get("share_dg_partial_rounds")),
                "share_dg_courses": bool(rd.get("share_dg_courses")),
                "share_running": sh_rn,
                "share_runs_detail": bool(rd.get("share_runs_detail")),
                "share_running_shoes": bool(rd.get("share_running_shoes")),
                "share_prs": bool(rd.get("share_prs")),
                "share_wellness": bool(rd.get("share_wellness")),
                "share_goals_habits": bool(rd.get("share_goals_habits")),
                "show_on_leaderboards": bool(rd.get("show_on_leaderboards")),
                "allow_follows": bool(rd.get("allow_follows")),
                "hide_from_directory": bool(rd.get("hide_from_directory")),
                "allow_round_tags": bool(rd.get("allow_round_tags")),
                "share_auto_publish": bool(rd.get("share_auto_publish")),
                "profile_updated_at": str(rd.get("profile_updated_at") or ""),
                "last_sync_at": str(rd.get("last_sync_at") or ""),
                "latest_rev": int(rd.get("latest_rev") or 0),
                "has_summary": has_sum,
                "dg_rounds_count": dg_rds,
                "dg_best_diff": dg.get("best_diff"),
                "dg_avg_diff": dg.get("avg_diff"),
                "dg_aces": int(dg.get("aces") or 0),
                "run_count": rn_cnt,
                "run_miles": float(rn.get("total_miles") or 0),
                "followers_count": int(rd.get("followers_count") or 0),
                "following_count": int(rd.get("following_count") or 0),
                "pending_in_tags": int(rd.get("pending_in_tags") or 0),
                "sent_tags": int(rd.get("sent_tags") or 0),
            })

        tf = str(tag_status or "all").strip().lower()
        if tf in ("pending", "approved", "declined"):
            trows = conn.execute(
                "SELECT * FROM shared_round_tags WHERE status = ? ORDER BY created_at DESC LIMIT 120",
                (tf,),
            ).fetchall()
        else:
            trows = conn.execute(
                "SELECT * FROM shared_round_tags ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 120"
            ).fetchall()
        tags_out = []
        for tr in trows:
            ht = self._hydrate_round_tag(tr)
            if ht:
                ht["approved_by_admin"] = bool(tr["approved_by_admin"]) if "approved_by_admin" in tr.keys() else False
                ht["client_synced_at"] = str(tr["client_synced_at"] or "") if "client_synced_at" in tr.keys() else ""
                tags_out.append(ht)

        cnt_rows = conn.execute(
            "SELECT status, COUNT(*) AS cnt, SUM(CASE WHEN status = 'approved' AND approved_by_admin = 1 AND COALESCE(client_synced_at, '') = '' THEN 1 ELSE 0 END) AS unsynced FROM shared_round_tags GROUP BY status"
        ).fetchall()
        tag_counts = {"pending": 0, "approved": 0, "declined": 0, "unsynced_approved": 0}
        for cr in cnt_rows:
            st = str(cr["status"] or "")
            if st in tag_counts:
                tag_counts[st] = int(cr["cnt"] or 0)
            tag_counts["unsynced_approved"] += int(cr["unsynced"] or 0)

        return {
            "settings": {
                "community_enabled": bool(scfg.get("community_enabled", False)),
                "community_auto_approve_tags": bool(scfg.get("community_auto_approve_tags", False)),
                "auto_sync_courses": bool(scfg.get("auto_sync_courses", True)),
                "course_move_alerts": bool(scfg.get("course_move_alerts", True)),
                "auto_import_starter_courses": bool(scfg.get("auto_import_starter_courses", True)),
            },
            "stats": {
                "total_users": len(users_out),
                "public_users": pub_cnt,
                "with_data_users": with_data_cnt,
                "empty_users": empty_cnt,
                "dg_sharing_users": dg_cnt,
                "run_sharing_users": run_cnt,
                "pending_tags": tag_counts["pending"],
                "approved_tags": tag_counts["approved"],
                "declined_tags": tag_counts["declined"],
                "unsynced_approved_tags": tag_counts["unsynced_approved"],
            },
            "users": users_out,
            "round_tags": tags_out,
        }

    def admin_update_user_social_profile(self, conn: sqlite3.Connection, target_user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
        u = conn.execute("SELECT id, username FROM users WHERE id = ?", (int(target_user_id),)).fetchone()
        if not u:
            raise ValueError("User not found.")
        cur = self.get_community_profile(conn, int(target_user_id))
        merged = dict(cur)
        allowed_bools = (
            "is_public", "share_disc_golf", "share_dg_rounds", "share_dg_bag", "share_dg_extras",
            "share_dg_round_players", "share_dg_round_detail", "share_dg_partial_rounds", "share_dg_courses", "share_running", "share_runs_detail",
            "share_running_shoes", "share_prs", "share_wellness", "share_goals_habits",
            "show_on_leaderboards", "allow_follows", "hide_from_directory", "allow_round_tags",
            "share_auto_publish",
        )
        for bk in allowed_bools:
            if bk in payload:
                merged[bk] = bool(payload[bk] in (True, 1, "1", "true", "on"))
        if "visibility_mode" in payload:
            vm = str(payload["visibility_mode"] or "server").strip().lower()
            if vm in ("server", "friends", "private"):
                merged["visibility_mode"] = vm
                if vm == "private":
                    merged["is_public"] = False
                elif vm in ("server", "friends") and "is_public" not in payload:
                    merged["is_public"] = True
        if "display_name" in payload:
            merged["display_name"] = str(payload["display_name"] or u["username"] or "").strip()[:64]
        if "avatar_emoji" in payload:
            merged["avatar_emoji"] = str(payload["avatar_emoji"] or "👤").strip()[:8]
        # Preserve existing summary_json untouched
        existing_row = conn.execute("SELECT summary_json FROM community_profiles WHERE user_id = ?", (int(target_user_id),)).fetchone()
        if existing_row and existing_row["summary_json"]:
            try:
                merged["summary"] = json.loads(existing_row["summary_json"] or "{}")
            except Exception:
                pass
        return self.upsert_community_profile(conn, int(target_user_id), merged)

    def admin_reset_social_defaults(self, conn: sqlite3.Connection, only_empty_or_off: bool = True) -> int:
        ts = now_iso()
        conn.execute(
            """INSERT OR IGNORE INTO community_profiles (
                   user_id, display_name, is_public, visibility_mode,
                   share_disc_golf, share_dg_rounds, share_running, share_runs_detail,
                   show_on_leaderboards, allow_round_tags, share_auto_publish, updated_at
               )
               SELECT id, username, 1, 'server', 1, 1, 1, 1, 1, 1, 1, ?
               FROM users WHERE status = 'approved'""",
            (ts,),
        )
        if only_empty_or_off:
            cur = conn.execute(
                """UPDATE community_profiles
                   SET is_public = 1, visibility_mode = 'server', hide_from_directory = 0,
                       share_disc_golf = 1, share_dg_rounds = 1, share_running = 1, share_runs_detail = 1,
                       show_on_leaderboards = 1, allow_round_tags = 1, share_auto_publish = 1, updated_at = ?
                   WHERE user_id IN (SELECT id FROM users WHERE status = 'approved')
                     AND (is_public = 0 OR visibility_mode != 'server' OR hide_from_directory = 1
                          OR share_disc_golf = 0 OR share_dg_rounds = 0 OR share_running = 0
                          OR share_runs_detail = 0 OR allow_round_tags = 0 OR share_auto_publish = 0)""",
                (ts,),
            )
            return int(cur.rowcount or 0)
        cur = conn.execute(
            """UPDATE community_profiles
               SET is_public = 1, visibility_mode = 'server', hide_from_directory = 0,
                   share_disc_golf = 1, share_dg_rounds = 1, share_running = 1, share_runs_detail = 1,
                   show_on_leaderboards = 1, allow_round_tags = 1, share_auto_publish = 1, updated_at = ?
               WHERE user_id IN (SELECT id FROM users WHERE status = 'approved')""",
            (ts,),
        )
        return int(cur.rowcount or 0)

    def _merge_approved_round_into_profile_summary(self, conn: sqlite3.Connection, tag_row: sqlite3.Row | dict[str, Any]) -> bool:
        """Merge an approved shared_round_tags row directly into the recipient's social profile summary_json."""
        try:
            tr = dict(tag_row)
            to_uid = int(tr.get("to_user_id") or 0)
            if to_uid <= 0 or str(tr.get("status") or "") != "approved":
                return False
            # Ensure profile row exists with social-ON defaults
            u_row = conn.execute("SELECT id, username, status FROM users WHERE id = ?", (to_uid,)).fetchone()
            if not u_row or str(u_row["status"] or "") != "approved":
                return False
            conn.execute(
                """INSERT OR IGNORE INTO community_profiles (
                       user_id, display_name, is_public, visibility_mode,
                       share_disc_golf, share_dg_rounds, share_running, share_runs_detail,
                       show_on_leaderboards, allow_round_tags, share_auto_publish, updated_at
                   ) VALUES (?, ?, 1, 'server', 1, 1, 1, 1, 1, 1, 1, ?)""",
                (to_uid, str(u_row["username"] or ""), now_iso()),
            )
            cp = conn.execute(
                "SELECT display_name, summary_json, share_dg_partial_rounds FROM community_profiles WHERE user_id = ?",
                (to_uid,),
            ).fetchone()
            if not cp:
                return False
            scores = json.loads(tr.get("scores_json") or "[]")
            if not isinstance(scores, list) or not scores:
                return False
            cands = {str(u_row["username"] or "").strip().lower(), str(cp["display_name"] or "").strip().lower()}
            cands.discard("")
            rec_sc = next((s for s in scores if isinstance(s, dict) and s.get("is_recipient")), None)
            if not rec_sc:
                rec_sc = next(
                    (s for s in scores if isinstance(s, dict) and not s.get("is_me") and str(s.get("player_name") or "").strip().lower() in cands),
                    None,
                )
            if not rec_sc:
                return False
            hc = max(1, int(tr.get("holes_count") or 18))
            cpar = max(1, int(tr.get("course_par") or hc * 3))
            tot_sc = int(rec_sc.get("total_score") or 0)
            if tot_sc <= 0:
                return False
            hs_raw = str(rec_sc.get("hole_scores") or "").strip()
            new_is_partial = False
            played_n = 0
            played_par = cpar
            if hs_raw:
                toks = hs_raw.split(",")
                played_pairs = [(i, int(x.strip())) for i, x in enumerate(toks) if x.strip().isdigit() and int(x.strip()) > 0]
                if 0 < len(played_pairs) < hc:
                    # A partial round is listed on the profile / feed, flagged, but it never touches the stats, bests or boards below.
                    # (If its owner switched partial rounds off, it is simply not added.)
                    if cp["share_dg_partial_rounds"] is not None and not cp["share_dg_partial_rounds"]:
                        return False
                    par_toks = [int(x) for x in str(tr.get("hole_pars") or "").split(",") if x.strip().isdigit() and int(x.strip()) > 0]
                    played_n = len(played_pairs)
                    played_par = sum(par_toks[i] if i < len(par_toks) else 3 for i, _ in played_pairs)
                    tot_sc = sum(v for _, v in played_pairs)
                    new_is_partial = True
            date_s = str(tr.get("date") or "").strip()
            course = str(tr.get("course_name") or "").strip()
            layout = str(tr.get("layout") or "Main 18").strip()
            if not date_s or not course:
                return False
            try:
                cur_sum = json.loads(cp["summary_json"] or "{}")
                if not isinstance(cur_sum, dict):
                    cur_sum = {}
            except Exception:
                cur_sum = {}
            dg = cur_sum.get("disc_golf") if isinstance(cur_sum.get("disc_golf"), dict) else {}
            recent = [r for r in (dg.get("recent_rounds") or []) if isinstance(r, dict)]
            dedup_key = (date_s, course.lower(), layout.lower())
            existing_keys = {
                (str(r.get("date") or "").strip(), str(r.get("course_name") or "").strip().lower(), str(r.get("layout") or "Main 18").strip().lower())
                for r in recent
            }
            if dedup_key in existing_keys:
                return False
            # The tagger wrote this scorecard, so their own row may just say "You". Name it, so the recipient's feed card
            # lists them as a real companion; the recipient's own row (rec_sc) is the round's author on this profile.
            tagger_nm = str(tr.get("from_username") or "").strip()
            players = []
            for s in scores:
                if not isinstance(s, dict):
                    continue
                nm = str(s.get("player_name") or "").strip()
                if not nm:
                    continue
                if s.get("is_me") and tagger_nm and nm.lower() in ("you", "me", "myself"):
                    nm = tagger_nm
                players.append(nm)
            self_nm = str((rec_sc or {}).get("player_name") or "").strip()[:64]
            new_rd = {
                "date": date_s,
                "course_name": course,
                "layout": layout,
                "holes_count": hc,
                "par": cpar,
                "total_score": tot_sc,
                "diff": tot_sc - cpar,
                "aces": int(rec_sc.get("aces") or 0),
                "birdies": int(rec_sc.get("birdies") or 0),
                "hole_scores": hs_raw,
                "players": players,
                "from_shared_tag_id": int(tr.get("id") or 0),
            }
            if self_nm:
                new_rd["self_player"] = self_nm
            if new_is_partial:
                new_rd.update({"par": played_par, "diff": tot_sc - played_par, "is_partial": True, "played_holes": played_n})
            recent.append(new_rd)
            recent.sort(key=lambda r: (str(r.get("date") or ""), str(r.get("course_name") or "")), reverse=True)
            recent = recent[:50]
            # Recompute aggregate stats cleanly only from COMPLETE rounds: partial rounds are listed but never counted.
            complete = [r for r in recent if not self._round_is_partial(r)]
            full_18 = [r for r in complete if int(r.get("holes_count") or 18) == 18 and int(r.get("total_score") or 0) > 0]
            stat_pool = full_18 if full_18 else [r for r in complete if int(r.get("total_score") or 0) > 0]
            prev_cnt = int(dg.get("rounds_count") or 0)
            dg["recent_rounds"] = recent
            if not new_is_partial:
                dg["rounds_count"] = max(prev_cnt, len(complete))
                dg["rounds_18_count"] = max(int(dg.get("rounds_18_count") or 0), len(full_18))
                dg["non_18_count"] = max(int(dg.get("non_18_count") or 0), len(complete) - len(full_18))
            if stat_pool and not new_is_partial:
                tot_sc_sum = sum(int(r.get("total_score") or 0) for r in stat_pool)
                tot_df_sum = sum(int(r.get("diff") or 0) for r in stat_pool)
                best_rd = min(stat_pool, key=lambda r: int(r.get("diff") or 0))
                if prev_cnt < len(complete):
                    dg["avg_score"] = round(tot_sc_sum / len(stat_pool), 1)
                    dg["avg_diff"] = round(tot_df_sum / len(stat_pool), 1)
                if dg.get("best_diff") is None or int(best_rd.get("diff") or 0) < int(dg.get("best_diff")):
                    dg["best_diff"] = int(best_rd.get("diff") or 0)
                    dg["best_score"] = int(best_rd.get("total_score") or 0)
                dg["aces"] = max(int(dg.get("aces") or 0), sum(int(r.get("aces") or 0) for r in complete))
                dg["birdies"] = max(int(dg.get("birdies") or 0), sum(int(r.get("birdies") or 0) for r in complete))
                dg["holes_played"] = max(int(dg.get("holes_played") or 0), sum(int(r.get("holes_count") or 18) for r in complete))
                if not dg.get("favorite_course"):
                    c_counts: dict[str, int] = {}
                    for r in complete:
                        cn = str(r.get("course_name") or "").strip()
                        if cn:
                            c_counts[cn] = c_counts.get(cn, 0) + 1
                    if c_counts:
                        dg["favorite_course"] = max(c_counts, key=c_counts.get)
            cur_sum["disc_golf"] = dg
            conn.execute(
                "UPDATE community_profiles SET summary_json = ?, updated_at = ? WHERE user_id = ?",
                (self._fit_summary_json(cur_sum), now_iso(), to_uid),
            )
            return True
        except Exception:
            return False

    def _backfill_approved_tags_into_profile(self, conn: sqlite3.Connection, to_user_id: int) -> int:
        rows = conn.execute(
            "SELECT * FROM shared_round_tags WHERE to_user_id = ? AND status = 'approved' ORDER BY date ASC, id ASC",
            (int(to_user_id),),
        ).fetchall()
        merged = 0
        for r in rows:
            if self._merge_approved_round_into_profile_summary(conn, r):
                merged += 1
        return merged

    def admin_respond_shared_round_tag(self, conn: sqlite3.Connection, tag_id: int, action: str, actor_id: int | None = None) -> dict[str, Any] | None:
        act = str(action or "").strip().lower()
        if act not in ("confirm", "approve", "decline"):
            raise ValueError("Action must be 'confirm' or 'decline'.")
        row = conn.execute("SELECT * FROM shared_round_tags WHERE id = ?", (int(tag_id),)).fetchone()
        if not row:
            return None
        new_status = "approved" if act in ("confirm", "approve") else "declined"
        ts = now_iso()
        conn.execute(
            "UPDATE shared_round_tags SET status = ?, responded_at = ?, approved_by_admin = ? WHERE id = ?",
            (new_status, ts, 1 if new_status == "approved" else 0, int(tag_id)),
        )
        updated = conn.execute("SELECT * FROM shared_round_tags WHERE id = ?", (int(tag_id),)).fetchone()
        if new_status == "approved" and updated:
            self._merge_approved_round_into_profile_summary(conn, updated)
        self.log_event(conn, f"admin_round_tag_{new_status}", actor_id, int(row["to_user_id"]), f"tag#{tag_id} {row['course_name']} ({row['date']})")
        ht = self._hydrate_round_tag(updated)
        if ht:
            ht["approved_by_admin"] = bool(updated["approved_by_admin"])
            ht["client_synced_at"] = str(updated["client_synced_at"] or "")
        return ht

    def admin_confirm_all_pending_round_tags(self, conn: sqlite3.Connection, actor_id: int | None = None) -> int:
        pend_rows = conn.execute("SELECT * FROM shared_round_tags WHERE status = 'pending'").fetchall()
        ts = now_iso()
        cur = conn.execute(
            "UPDATE shared_round_tags SET status = 'approved', responded_at = ?, approved_by_admin = 1 WHERE status = 'pending'",
            (ts,),
        )
        cnt = int(cur.rowcount or 0)
        for pr in pend_rows:
            d = dict(pr)
            d["status"] = "approved"
            self._merge_approved_round_into_profile_summary(conn, d)
        if cnt:
            self.log_event(conn, "admin_round_tags_confirm_all", actor_id, None, f"confirmed={cnt}")
        return cnt

    def admin_delete_shared_round_tag(self, conn: sqlite3.Connection, tag_id: int, actor_id: int | None = None) -> bool:
        row = conn.execute("SELECT id, course_name, date FROM shared_round_tags WHERE id = ?", (int(tag_id),)).fetchone()
        if not row:
            return False
        conn.execute("DELETE FROM shared_round_tags WHERE id = ?", (int(tag_id),))
        self.log_event(conn, "admin_round_tag_deleted", actor_id, None, f"tag#{tag_id} {row['course_name']} ({row['date']})")
        return True
