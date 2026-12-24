# LifeLedger Sync Server (`v3.7.0`)

> **Disclaimer:** Open-source personal project created for fun and self-hosting for myself and friends. Artificial intelligence was used during development. Anyone can self-host their own private instance — your data stays completely under your control.

**Current Version:** `v3.7.0` *(bundles Mobile PWA `v5.8.0` at `/m/`)*  
**Companion Client App:** **[LifeLedger (`github.com/dylabp/Finance_manager`)](https://github.com/dylabp/Finance_manager)** (`v5.8.0`)

---

## What Is This?

**LifeLedger Sync Server** is the optional, self-hosted, **zero-knowledge encrypted relay** that lets **LifeLedger Desktop** and the **LifeLedger iPhone / Mobile PWA (`/m/`)** stay in sync across your devices.

- **Zero external dependencies:** Pure Python 3 standard library + SQLite (no `pip install`, no Postgres, no Redis).
- **Zero-knowledge privacy:** Your passphrase and encryption keys **never leave your phone or computer**. The server only ever stores encrypted blobs, wrapped key envelopes, and account metadata.
- **Approval-gated access:** New sign-ups stay `Pending` until an admin approves them — perfect for running privately for yourself and friends.
- **Built-in Web Console (`/`):** Manage your account & devices, view the **built-in Changelog**, inspect metadata-only **Admin** & **Database** charts/quotas (up to 100 GB per user), configure auto-backups, ban abusive users/IPs, toggle mobile access, and update the server in 1 click.
- **Built-in Mobile App (`/m/`):** Open `https://your-domain/m/` on your iPhone in Safari → **Share → Add to Home Screen**.

---

## Quick Start — Portable ZIP *(Recommended)*

### 3-Step Start (Linux / Windows)
1. **Download** `lifeledger-server-portable.zip`, `lifeledger-server-linux.tar.gz`, or `lifeledger-server-windows.zip` from **[Releases](https://github.com/dylabp/Life_Ledger_Server/releases)** (or run via Docker: `docker run -p 8750:8750 -v ./data:/data ghcr.io/dylabp/life_ledger_server:latest`).
2. **Unzip** into a permanent folder (e.g., `C:\lifeledger-server` or `~/lifeledger-server`).
3. **Start the server:**
   - **Windows (PowerShell):** `.\run-server.bat` *(first time: `.\setup-admin.bat` to create your admin login)*.
   - **Linux:** `chmod +x run-server.sh setup-admin.sh && ./setup-admin.sh && ./run-server.sh`.
   - Open `http://127.0.0.1:8750` in your browser!

### Expose Safely via Cloudflare Tunnel (HTTPS — Recommended)
1. Never port-forward HTTP port `8750` directly to the internet.
2. Point a **Cloudflare Tunnel** (or Caddy/nginx TLS proxy) public hostname (e.g. `sync.yourdomain.com`) to `http://127.0.0.1:8750` (or `http://host.docker.internal:8750` if `cloudflared` runs in Docker).
3. Set `SYNC_TRUST_PROXY=1` and `SYNC_NO_AUTO_FIRST_ADMIN=1` once your admin account exists.
4. Connect Desktop (**Settings → Sync & Cloud**) and iPhone (`https://sync.yourdomain.com/m/`).

---

## Risks & Self-Hosting Trade-Offs *(Please Read)*
- **Metadata Visibility:** Even with zero-knowledge AES-256-GCM encryption, the server sees account metadata (username, IP, login/sync timestamps, device names, encrypted blob sizes).
- **Web-App Trust:** Anyone who controls the server also serves the `/m/` HTML/JS files to browsers. Only use servers you trust (ideally your own).
- **Volumetric DDoS:** In-process rate limiting stops bots/scrapers and crashes, but large network-layer DDoS attacks require **Cloudflare Tunnel + Bot Fight Mode + WAF Rate Limiting** in front of the server.
- **90-Day Sessions (`Keep me signed in`):** Convenient, but anyone with access to your unlocked device stays signed in until you sign out or revoke the session.
- **Public Sign-Up (OFF by default):** Turning it ON allows anyone who discovers your URL to register an active account immediately (up to `max_users`) and consume storage quota. Leave OFF for private family/friend servers.
- **Closed-App Mobile Push:** JS timers/WebSockets stop when iOS closes a PWA; use `.ics` iPhone Alarms for guaranteed offline Lock Screen reminders until VAPID Web Push is added.

---

## Built-In Features

- **Account & Devices:** Approval-gated registration, optional 90-day *"Keep me signed in"* sessions, instant per-device revocation.
- **Admin Console & Database Inspector (metadata only):** Approve/reject/ban users, IP bans, granular per-user permissions, customizable quotas (up to **100 GB**), max revisions (FIFO pruning), up to **3 cloud backups/user**, max upload size, scheduled SQLite auto-backups, 14-day activity chart, SVG donut & per-user stacked bars.
- **Mobile Access Kill Switch:** Block/re-enable `/m/` and mobile API access straight from Admin UI or the server terminal.
- **Built-in Changelog Tab (`v2.0.0`):** Public read-only release history filterable by **All / Releases / Updates**.
- **Two-Mode E2EE Auth, 2FA & Email Reset (`v3.2.0`):** Supports Mode B (separate login & Master Passkey) and Mode A (Single-Password HKDF-derived `auth_hash` double-hashed at rest), optional pure-stdlib SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_USE_SSL`, `SYNC_PUBLIC_BASE_URL`), RFC 6238 TOTP with built-in QR SVG data URI, Email OTP (6-digit, 10m expiry, 5-attempt cap, 60s cooldown), 8 single-use backup codes, and single-use 15m Email Password Reset (revokes all sessions; never touches encrypted vault blobs).
- **Optional Stateless Mobile Mail Relay (`v3.4.0`, `/api/mail-proxy/*`):** Toggle ON/OFF live from **Admin Dashboard → Mobile Mail Relay Control** (no restart needed) or set `MAIL_PROXY_ENABLED=1` in `.env` (OFF by default). Lets Mobile PWA read, search, flag, and send email via TLS-only IMAP/SMTP (`993/143`, `465/587`) with strict SSRF blocking, Bearer auth, `Cache-Control: no-store`, and zero storage/logging of passwords or message content.
- **Admin Auto-Updater (`v3.2.0`):** Switch cleanly between **Stable (`master`)**, **Beta (`testing`)**, and **Alpha (`unstable`)** channels (even on single-branch clones) via Git, Direct Cloud ZIP, or uploaded `.zip` with live all-3-branch status chips and automatic SQLite backup before updating.
- **Optional Stateless Teller.io Proxy (`v3.0.0`, `/api/teller-proxy/*`):** Let friends use **Mode B — Easy Setup / Stateless Proxy** without registering their own Teller developer account. Add `TELLER_APP_ID`, `TELLER_ENV`, `TELLER_CERT_PATH`, `TELLER_KEY_PATH`, and `TELLER_PROXY_REQUIRE_AUTH=1` to `.env`. The server forwards strictly whitelisted Teller endpoints over mTLS using the client's `X-Teller-Access-Token` header, returns `Cache-Control: no-store`, scrubs sub-paths from RAM request logs, and **never logs, caches, or stores** tokens, bank credentials, or transaction JSON.
- **Linked Accounts Relay:** Let two separate logins share an opaque client-encrypted space without revealing plaintext to the server.
- **`v2.4.0` Note on Closed-App Mobile Push:** JavaScript timers & WebSockets pause when a phone closes a PWA. Real closed-app alerts require W3C Web Push (**VAPID via Apple APNs/FCM**), which is not bundled in this zero-dependency stdlib-only server yet. The bundled PWA includes `sw.js` `push` / `notificationclick` listeners ready for future VAPID support, plus **1-tap `.ics` iPhone Alarms** for guaranteed offline Lock Screen & Apple Watch reminders today.
- **Public Sign-Up Toggle & Max Users (`v2.8.0`):** Leave **Public Sign-Up** OFF (default) for approval-only access, or turn it ON to let anyone auto-activate up to your customizable **Max Users** cap.
- **Security & Traffic Monitor (`v2.7.0`, Admin Only):** Live request buffer (last 500, metadata only — zero passwords/tokens/ciphertext logged), plain-English posture checklist, status breakdown bar, Top Client IPs with 1-click **Ban IP**, flagged probes tracker, temp auto-block manager, persistent SQLite `security_events` (bounded 1,000 rows), JSON export, auto-refresh, and beginner cybersecurity glossary.
- **Admin Notifications & Security Alerts (`v2.3.0`):** Broadcast announcements (All Users or Admins Only) straight to Web Console & Mobile PWA, plus automatic security alerts for new pending sign-ups, repeated failed logins, traffic-spike auto-blocks, and users reaching 85% storage quota.
- **Hardened Against Abuse & Automated Attacks (`v2.3.0`):** Bounded concurrency (`64` slots), per-IP flood/login/registration rate limits with 15-minute auto-blocks, strict payload caps, traversal & dotfile blocking, full security headers, generic `Server: LifeLedger` header, and zero leaked tracebacks.

### Cloudflare Free DDoS & WAF Protection *(Recommended for Public URLs)*
> **Honest note:** No single Python app running on a home PC can absorb massive volumetric (network-layer) DDoS attacks on its own. Put **Cloudflare Tunnel** in front of this server (never port-forward port `8750`), then enable these free Cloudflare rules:
> 1. **Security → Bots:** Turn **Bot Fight Mode** ON.
> 2. **Security → WAF → Rate limiting rules:** Add a free rule (e.g., `/sync/v1/auth/*` > 10 req / 10s → Block for 10m).
> 3. **Security → Settings:** Keep **Security Level** on *Medium* (or *Under Attack* if ever flooded).
> 4. **Zero Trust → Access (optional):** Put an email OTP gate in front of your hostname if you only share it with a few friends.

---
---

# Deep Developer Guide

> Technical architecture, security model, API map, CSP rules, testing, and packaging notes.

## Architecture & Module Layout

```text
sync_server/
  __init__.py
  app.py         # ThreadingHTTPServer, CSP headers, auth/RBAC, /sync/v1/* API, / & /m/ serving
  db.py          # Isolated SQLite WAL store, SERVER_VERSION, password/token hashing, analytics
  updater.py     # Safe Git / Cloud ZIP / local ZIP updater with pre-update DB backup
  mailer.py      # Optional pure-stdlib SMTP sender (gracefully disabled when unset)
  mail_proxy.py  # Optional stateless TLS-only SSRF-protected IMAP/SMTP relay for /m/
  totp.py        # Pure-stdlib RFC 6238 TOTP, Encrypt-then-MAC sealing & QR SVG generator
  changelog.py   # Structured release history served via GET /sync/v1/changelog
web/
  index.html     # Zero-inline-style Web Console (Account, Admin, Database, Connect, Changelog)
  styles.css     # Strictly self-hosted CSS (CSP style-src 'self')
  app.js         # Zero-dependency console client
pwa/             # Bundled output of Finance_manager/package_pwa.py (served at /m/)
package_clean.py # Builds lifeledger-server-portable.zip (excludes data/, *.db, .env)
```

## Security & Zero-Knowledge Model

- **Authentication:** Passwords hashed with `PBKDF2-SHA256` (salted, constant-time `hmac.compare_digest`). Session tokens stored strictly as `SHA-256` digests (`sessions` table).
- **Strict Authorization & Isolation:** Every `/sync/v1/blobs*`, `/sync/v1/backups*`, `/sync/v1/keystore`, and `/sync/v1/devices*` query scopes explicitly by authenticated `user_id`. Admin endpoints verify `role == "admin"` and NEVER return ciphertext bodies or encryption keys.
- **Optimistic Concurrency:** `POST /sync/v1/blobs` enforces `base_rev == latest_rev` and returns `409 Conflict` on mismatch so devices never silently overwrite each other.
- **Strict Content Security Policy:**
  - Web Console (`/`): `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'` (**0 inline `style=` attributes**).
  - Mobile PWA (`/m/`): adds `'unsafe-inline'` for theme/appearance CSS variables plus `worker-src 'self'; manifest-src 'self'`.
- **Rate Limiting & Abuse Controls (`v2.3.0`):**
  - Bounded `ThreadingHTTPServer` (`daemon_threads=True`, `request_queue_size=64`, `timeout=15`, `BoundedSemaphore(64)` returning `503` when saturated).
  - Bounded sliding-window `RateLimiter` (`MAX_RATE_KEYS=8000` with pruning): global `120 req/60s/IP` (auto-block 15m on 10 strikes), login `15 attempts/300s/IP+user` (auto-block 15m on 3 strikes), registration `3/hr/IP` (`MAX_PENDING_USERS=25`).
  - `_read_json(path=...)` rejects `Transfer-Encoding` (chunked), malformed/negative `Content-Length`, invalid UTF-8/JSON, and caps all non-blob routes at `16 KB`.
  - `_serve_pwa()` runs `unquote()` and blocks `\x00`, `..`, `\\`, dotfiles, and sensitive extensions (`.db`, `.env`, `.py`, `.sh`, `.bat`, `.log`).
  - Security response headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `CORP: same-origin`, `COOP: same-origin`, and conditional `HSTS` behind `SYNC_TRUST_PROXY=1` + HTTPS.
  - Generic `Server: LifeLedger` (`sys_version = ""`) and generic `500` error bodies (no stack traces or filesystem paths leaked to clients).
- **Admin Notifications (`v2.3.0`):** `admin_notifications` table (bounded to 200 rows) + `GET /sync/v1/notifications`, `GET/POST /sync/v1/admin/notifications`, `DELETE /sync/v1/admin/notifications/{id}`, and `GET/PUT /sync/v1/admin/notifications/settings`.

## API Endpoint Map

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/sync/v1/health` | Public | Server version, E2EE flags, quotas, `pwa_version`, `mobile_blocked` |
| `GET` | `/sync/v1/changelog` | Public | Server release changelog JSON |
| `POST` | `/sync/v1/auth/register` | Public | Request new account (`pending` until approved) |
| `POST` | `/sync/v1/auth/login` | Public | Sign in (optional `keep_signed_in` 90d TTL) |
| `POST` | `/sync/v1/auth/logout` | User | Revoke current session |
| `GET` | `/sync/v1/me` | User | Identity, role, latest rev, storage used/quota |
| `GET` / `PUT` | `/sync/v1/keystore` | User | Wrapped DEK envelope |
| `GET` / `POST` | `/sync/v1/blobs`, `/latest`, `/{rev}` | User | Opaque AES-256-GCM snapshot blobs (optimistic locking) |
| `GET` / `POST` / `DELETE` | `/sync/v1/backups`, `/{id}` | User | Up to 3 encrypted cloud backups |
| `GET` / `POST` | `/sync/v1/devices`, `/{id}/revoke` | User | List/revoke active sessions |
| `GET` / `POST` | `/sync/v1/links`, `/request`, `/{id}/accept\|revoke`, `/blobs` | User | E2EE Linked Accounts relay |
| `GET` / `POST` / `PUT` | `/sync/v1/admin/*` | Admin | Metadata-only overview, users, approvals, bans, IP bans, settings, DB stats, backups, mobile access, updater |

## Environment Variables (`config.example.env`)

- `SYNC_SERVER_DATA_DIR` — Override SQLite data directory (default: `data/`).
- `SYNC_HOST` / `SYNC_PORT` — Bind address/port (default: `127.0.0.1:8750`).
- `SYNC_TRUST_PROXY=1` — Honor `CF-Connecting-IP` / `X-Forwarded-For` behind Cloudflare Tunnel or reverse proxy.
- `SYNC_NO_AUTO_FIRST_ADMIN=1` — Require CLI (`setup-admin.sh`/`.bat`) for admin accounts.
- `SYNC_CORS_ORIGINS` — Optional comma-separated allowed origins.

## Local Development, Testing & Packaging

**Never test against production `data/` or `.env`!**

```bash
# Run isolated server instance
SYNC_SERVER_DATA_DIR=/tmp/ll_srv_dev python3 -m sync_server.app --host 127.0.0.1 --port 8751

# Syntax check
python3 -m py_compile sync_server/*.py
node --check web/app.js

# Build clean shareable package (excludes data/, *.db, .env)
python3 package_clean.py
```

## Updating Bundled Mobile PWA

From the companion `Finance_manager` repository:

```bash
python3 /path/to/Finance_manager/package_pwa.py
```

That copies `mobile/` into `pwa/` and updates `pwa/pwa_version.json` atomically.
