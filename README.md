# LifeLedger Sync Server (`v11.10.6`)

> **Disclaimer:** An open-source personal project made for fun and for self-hosting for myself and friends. AI was used during development. Anyone can run their own private instance, and your data stays under your control. Licensed GPL-3.0.

**Current Version:** `v11.10.6` *(bundles Mobile PWA `v13.10.6` at `/m/`)*  
**Companion Desktop App:** [LifeLedger (`github.com/dylabp/Finance_manager`)](https://github.com/dylabp/Finance_manager) (`v13.10.6`)  
**Full history:** [CHANGELOG.md](CHANGELOG.md) (also served at `GET /sync/v1/changelog`)

---

## What is this?

The optional, self-hosted, **zero-knowledge encrypted relay** that keeps the **LifeLedger desktop app** and the **LifeLedger Mobile PWA** in sync. It is a plain Python 3 + SQLite service with no required third-party packages.

- **Zero-knowledge.** Passwords (in single-password mode), Master Passkeys and encryption keys never leave your devices. The server stores only opaque AES-256-GCM blobs, wrapped key envelopes and account metadata.
- **Approval-gated.** New sign-ups stay *Pending* until an admin approves them. Public sign-up with a user cap is opt-in.
- **Admin Console (`/`).** Users, permissions, bans and IP bans, quotas (up to 100 GB per user), database charts, backups, live relay switches, a security and traffic monitor, the changelog and a one-click updater.
- **Mobile app (`/m/`).** The LifeLedger PWA, served same-origin. Open it in Safari and choose **Share → Add to Home Screen**. It has the same apps as the desktop: Money, Health, Running, Disc Golf, School, Vehicles, Work & Gigs, Reminders & Tasks, Global Search, Setup Hub, Settings and 26+ themes. It auto-syncs with your desktop.
- **Optional stateless relays** for Plaid, IMAP/SMTP mail and legacy Teller. Nothing is stored or logged.
- **Optional closed-app iPhone push** with `pywebpush` (installed by the install script).

> **Never hand-edit `pwa/`.** It is generated from the desktop repo's `mobile/` folder by `package_pwa.py`.

---

## Quick start

### Pick a download

Releases are published automatically from `master` on **[Releases](https://github.com/dylabp/Life_Ledger_Server/releases)**:

| You use | Get |
|---|---|
| **Windows** | `LifeLedger-Server-Setup.exe` (run again to repair), or the portable zip |
| **Linux** | `.deb`, AppImage, Arch `.pkg.tar.zst` or `lifeledger-server-linux.tar.gz` |
| **macOS** | dmg or zip |
| **Docker** | `docker run -p 8750:8750 -v ./data:/data ghcr.io/dylabp/life_ledger_server:latest` |
| **Anything with Python 3.10+** | `lifeledger-server-portable.zip` |

### From a zip or clone

1. Unzip into a permanent folder (for example `~/lifeledger-server`).
2. Install dependencies and create the admin:
   - **Linux / macOS:** `chmod +x run-server.sh scripts/*.sh && scripts/install-server.sh && scripts/setup-admin.sh && ./run-server.sh`
   - **Windows:** `scripts\install-server.bat`, then `scripts\setup-admin.bat`, then `run-server.bat`
3. Open `http://127.0.0.1:8750`. The server works fine without `pywebpush`.

For a native window, run `scripts/run-server-desktop.sh` (or `.bat`). Its **Server** menu switches between your local server and your live URL.

### Put it on the internet safely

1. **Never port-forward `8750` directly.** Use a **Cloudflare Tunnel** (or a Caddy / nginx TLS proxy) pointing your hostname at `http://127.0.0.1:8750`.
2. Set `SYNC_TRUST_PROXY=1`, and `SYNC_NO_AUTO_FIRST_ADMIN=1` once your admin exists.
3. Connect the desktop app (*Settings → Online & Social → Online Account*) and your iPhone (`https://your-host/m/`).

Recommended free Cloudflare rules: turn **Bot Fight Mode** on, rate-limit `/sync/v1/auth/*` (more than 10 requests per 10 s blocks for 10 min), keep Security Level on *Medium*, and optionally gate a private server behind Zero Trust Access.

---

## Risks and trade-offs

- **Metadata is visible:** username, IP, login and sync times, device names, blob sizes.
- **You serve the web app.** Whoever controls the server delivers the `/m/` code to browsers, so only use a server you trust (ideally your own).
- **Volumetric DDoS** needs a network-level shield such as Cloudflare. In-process defences only stop bots, scrapers and floods of slow connections.
- **Relays** (Plaid, mail, Teller) pass data through server RAM without storing or logging it. The shared host Plaid key and the mail relay are **off by default**. Per-user Plaid keys are on.
- **90-day sessions** ("Keep me signed in") last until sign-out or device revoke.
- **Public sign-up is off by default.** Turning it on lets anyone with your URL activate an account up to `max_users`.
- **Short vault PINs** are allowed on clients, with a warning. Use strong passwords and 2FA for sensitive secrets.
- **Closed-app iPhone push** needs `pywebpush` and an installed PWA. The `.ics` alarm export is the offline fallback.

---

## Features

### Accounts and encryption
- **Two auth modes:** separate server login and Master Passkey (Mode B, default), or a single password that derives a separate `auth_hash` and vault key (Mode A). Switch atomically via `/sync/v1/me/auth-mode`.
- **2FA:** RFC 6238 TOTP with a built-in QR code, optional email OTP, and 8 single-use backup codes.
- **Password reset** by emailed single-use link revokes sessions without touching vault blobs. Users recover with their 32-character Recovery Key or *Wipe & Reset Vault*.
- **Linked online accounts** relay opaque shared spaces between two logins on the same server.
- **Users can see their own data:** storage, revisions and encrypted backups, via *My Data & Storage* on desktop and phone.
- **Opt-in extras:** non-financial Social profiles and Compare, and an opt-in bug reporter.

### Admin and updates
- **Admin Console and database inspector** (metadata only), per-user permissions (including `can_shared_plaid`), quotas, FIFO revision pruning, scheduled SQLite backups, and a 14-day activity chart.
- **Updater** for `master` / `Beta` / `ALPHA`: Git, Direct Cloud ZIP or an uploaded zip, with an automatic pre-update SQLite backup and rollback. It works on single-branch clones and finds or installs Git on Windows. Available from the Console, the desktop app and the phone (admin role).
- **Live switches** (no restart) for the Mail Relay, Plaid relay settings and a mobile-access kill switch.
- **Security and Traffic Monitor:** a live buffer of the last 500 requests (no passwords, tokens or ciphertext), a posture checklist, top IPs with one-click ban, flagged probes, temporary auto-blocks, and a bounded `security_events` table.
- **Notifications:** broadcast announcements plus automatic security and quota alerts.
- **Hardening:** 64 concurrent connection slots with `503` under flood, a 15 s slow-connection timeout, per-IP rate limits (120/min global, 15 per 5 min login, 3/hr register) with 15-minute auto-blocks, a 16 KB cap on non-blob JSON, path and dotfile blocking, a strict CSP, and no leaked tracebacks.

### Optional relays
- **Plaid Free Trial relay** (`/api/plaid-proxy/*`). Each person brings their own free keys (about 10 live banks per developer account). Per-user keys are on by default (`PLAID_ALLOW_USER_KEYS=1`). Host-key sharing stays off unless `PLAID_SHARE_HOST_GLOBALLY=1` or an admin grants a user *Shared Plaid Key*.
- **Mobile Mail Relay** (`/api/mail-proxy/*`, off by default). TLS-only IMAP/SMTP with SSRF protection across all A/AAAA records, bearer auth and `no-store`.
- **Shopping List price relay** (`/sync/v1/prices/*`, optional). Signed-in users only, per-user rate limit, fixed upstream hosts over TLS 1.3, and the secret is never returned. Configure with `KROGER_CLIENT_ID` / `KROGER_CLIENT_SECRET` or the Admin Console card.
- **Teller proxy** (`/api/teller-proxy/*`): deprecated, kept for old certificates only.

---

## Recent releases

Newest first. The grouped history is in [CHANGELOG.md](CHANGELOG.md).

- **`v11.10.6` (Current)** — Added cross-module get_summary (also in Lite, still <=8 tools; email gated by sensitive_mail consent and omits body_text) and Python-computed suggest_automations (missing category_rules, untracked recurring charges, 90-day unused modules, overdue reminders). Added holding_price_history, supplements, supplement_logs, and medication_dose_changes to DATA_DOMAINS, plus add_category_rule and add_ai_automation (medium_write) action specs and updated the AI section of finance_manager/CLAUDE.md. Bundles Mobile PWA `v13.10.6`.
- **`v11.10.5`** — Added backend/ai_customize.py with an explicit allowlist of non-secret settings verified against DEFAULT_SETTINGS, theme preset IDs matched to views.js, module keys matched to module_catalog.js, WCAG contrast checks, nearest-key suggestions, and Full-Control run_task actions (bank_sync, server_sync, detector_scan, refresh_prices, run_backup, open_view). Added get_preferences tool (also in Lite), batch update_settings, set_theme, set_modules (applied in-browser via setModuleVisibility/LL_MODULES), vague-request planning prompt guidance, tier-scaled max_batch_actions (Lite 5, Standard 10, Max 20), and Approve All Safe batch button. Allowed disc golf basket-pin setting keys through the secret-key filter. Bundles Mobile PWA `v13.10.5`.
- **`v11.10.4`** — Added backend/ai_safety.py with hard safety boundaries enforced at both queue and commit time at every autonomy level (blocking passwords, vault, file cabinet, API keys/tokens, lockdown/sync credentials, backup/reset routes, and >3 deletes per batch, logging blocks to ai_action_log). Added risk tiers (low_write/medium_write/high_write) to all ACTION_SPECS entries, autonomy scale strict|auto_read|smart|full (default Smart Auto for everyone; legacy auto_all_non_sensitive maps to full) with per-domain overrides in Advanced/Analyst mode, strict-mode read approvals via POST /api/ai/tool_approval, 10-minute backup throttle for auto low_write inserts, log_id on commit_actions_batch, plain-English Review cards with Before->After diff tables and collapsed JSON, Done·Undo cards, and tighter chat layout for 1280x720. Bundles Mobile PWA `v13.10.4`.
- **`v11.10.3`** — Added automatic and overridable AI capability tiers (Lite, Standard, Max) in backend/ai_capability.py. Lite uses a compact prompt and <=8 tools including a grouped money router; Standard ranks and caps tools at 10; Max sends all tools with parallel lookup hints. Hidden valid tools still execute when domain-enabled, and the chat context meter now displays the active tier chip (with an override dropdown in Advanced/Analyst mode). Also fixed a hardcoded subscription ID in test_smart_detector_duplicates.py. Bundles Mobile PWA `v13.10.3`.
- **`v11.10.2`** — Removed standalone Extras (Wrapped & Forms) tab from Settings sidebar; kept general_modules and added extras aliases to General > Extras; Grouped General settings into Everyday Basics, Daily Check-In & Health Goals, and collapsible Goals/Thresholds/Advanced accordion with sticky Save bar; Added dynamic Settings search sub-tab auto-jump and accordion auto-expand; constrained Settings content width to 920px (full width on Developer/Storage); Mobile parity: extras/general_modules redirect to Features & Modules, search keywords updated, and 44px touch targets on Settings rows/back/search Bundles Mobile PWA `v13.10.2`.
- **`v11.10.1`** — Constrained desktop feed width with Strava/UDisc-style split round cards; Lazy Esri satellite preview on GPS cards with styled topographic fallback; omitted completely when no GPS data; Added score distribution bar, stat chips, compact par-annotated scorecard strip, share button, and sleek footer Bundles Mobile PWA `v13.10.1`.
- **`v11.10.0`** — Contact lenses: track remaining supply (simple pairs count or separate Left/Right eye counts) with quick -1/+1/+6/+12/+30 buttons, low-stock threshold, and estimated run-out date; Contact lenses: Daily (1d), Weekly (7d), 2 weeks (14d), Monthly (30d), Quarterly (90d), Yearly (365d) presets plus inline custom days input (no browser prompt); New pair subtracts 1 and Undo restores it; Contact lenses: replacement dates, run-out date, low-stock and out-of-contacts reorder alerts now appear automatically in Reminders, Calendar, My Day, and desktop Notifications (toggleable via Settings -> Integrations); Unified Budget & Goals (#136): merged budgeting into Goals with Plan & Inputs, Summary & Trends, Assign Transactions, zero-dep .xlsx import preview, redistributed inline Smart Detectors, and upgraded auto-categorization (schema v38) Bundles Mobile PWA `v13.10.0`.
- **`v11.9.7`** — Desktop: Edit Home now also edits the sidebar (drag to reorder or move under a header, x to hide, + to show); New per-item 'Show in sidebar' switches in Settings > Home Screen and Sidebar; hiding never turns the app off; Phone: Home icon drag rewritten (long press carries straight into the drag, survives background refreshes, lift feedback, thumb-size badges, edge auto-scroll); Layout settings reorganised: Home Screen, Sidebar and App Layout pages grouped; phone App Layout has Home Screen, Navigation (inline tab list) and Display cards Bundles Mobile PWA `v13.9.7`.
- **`v11.9.6`** — Tool calls written as text are read even after a short sentence or under a change name, with one silent retry if the JSON is broken; AI chat is a fixed-height workspace so the Review Queue and chat history no longer slide under the top bars; Delete a downloaded Ollama model from the AI Assistant (🗑 with a confirm) Bundles Mobile PWA `v13.9.6`.
- **`v11.9.5`** — Settings → Apps & Modules has a Start page picker (My Day stays the default); My Day can now be turned off; the logo and app launch open your start page; If you turn off your start page app it switches back to My Day, or the first app left; Phone opens to the same start page and has the same picker Bundles Mobile PWA `v13.9.5`.
- **`v11.9.4`** — Contact lenses is now its own Health tab, so it highlights correctly on desktop and phone; Bigger Day counter with status badge, progress bar and replace-after date; Schedule chips (Daily, 2 weeks, Monthly, Custom), past pairs list, instant saves that roll back on error; Fixed an unclosed element in the phone lens card Bundles Mobile PWA `v13.9.4`.
- **`v11.9.3`** — Your own name (e.g. from imports) now merges into the single You player; old rows are renamed to You once (#145); Throws and pins only save from a fresh, accurate GPS fix (15 m, waits up to 8 s then flags weak ones); map shows the real accuracy ring and lets you tap to move a throw or pin (#139) Bundles Mobile PWA `v13.9.3`.
- **`v11.9.2`** — Life Hub Overview is now the Overview tab of My Day, and My Day is the locked home page (#143); Planner joins Reminders and Routines as a tab of Tasks & Planner, one sidebar entry, phone too (#144); Old links, saved start pages and Planner Home tiles still work; Planner stays off by default Bundles Mobile PWA `v13.9.2`.
- **`v11.9.1`** — Bills, Pay in 4 and Life Hub leave a $0 amount blank instead of showing $0.00 (stored numbers unchanged); Settings: App & System now sits at the bottom of the section list on desktop and phone; New Contact lens day counter in Health: Day X of your replacement cycle, due and overdue warnings, one-tap New pair with Undo, editable start date; off by default (Settings, Apps & Modules, Health) Bundles Mobile PWA `v13.9.1`.
- **`v11.9.0`** — New Settings → Apps & Modules page on desktop and phone: a main switch per app and a switch per tab (Mood, Sleep, Compare, Courses…), with search and presets; Turning an app off never deletes data and your tab choices are kept for when it comes back; Settings and privacy tabs can never be switched off; Switches sync across devices, and a phone can override them for itself; Health & Wellness groups Sleep, Activity, Body, Hydration and Mood under one Daily tracking tab so the sidebar is shorter; Navigation, search and links skip hidden tabs and fall back to the first visible one; old scattered toggles removed Bundles Mobile PWA `v13.9.0`.
- **`v11.8.9`** — Made in Basket now finishes the hole and moves to the next one; a holed hole is locked (Undo basket reopens it); Live round Essentials view: distance to basket, score and shot tracker, everything else under More (toggle in Settings → Disc Golf); Stats and Analytics merged into one Stats tab; Disc Golf settings moved into Settings; Rounds screen: removed the import button and filters (Search stays); Typed player names never auto-link to Social accounts; pick the friend instead Bundles Mobile PWA `v13.8.9`.
- **`v11.8.8`** — Meds view is now one grid column that cannot grow wider than the screen (iPhone clipping of + buttons, Dose/Hist/Edit, Undo); Includes pending disc golf round app edits Bundles Mobile PWA `v13.8.8`.
- **`v11.8.7`** — Social feed and profile rounds are now rich cards: to-par badge, throws, round time, cardmates, a GPS course sketch and a shaped hole-by-hole strip (side by side on desktop, Scorecard | GPS Map switch on the phone); Open Round App: Scorecard with per-hole distances, GPS Map with hole pills, and Stats (scoring bar, fairway, C1/C2 putting, scramble, OB) with a player selector for cardmates; Maps inside posts no longer trap page scrolling (one finger scrolls, two fingers or Ctrl + wheel move the map); Profile Rounds can show Cards or the classic Table, remembered per device; Shared round detail now carries hole distances and round time (additive; older apps and servers just hide them) Bundles Mobile PWA `v13.8.7`.
- **`v11.8.6`** — Phone: Meds, Check-In and every card with button rows now wrap inside the card at 360-390px instead of running off the right edge; Phone: the floating + button no longer covers the bottom card's buttons; Phone: status pills in row titles (1/2, Due today) are no longer cut off Bundles Mobile PWA `v13.8.6`.
- **`v11.8.5`** — Fixed raw JSON tool calls showing in the AI chat with local models such as qwen2.5-coder: calls the model writes as plain text are now run and the answer comes back in plain English; New compare_spending tool and a period option on query_transactions: the app works out the dates and labels every change UP or DOWN, so small models stop mixing up months and directions; The context chip shows data areas and lookups instead of '0 domains' when the assistant uses tools; a full context window now shows a visible warning Bundles Mobile PWA `v13.8.5`.
- **`v11.8.4`** — Phone: in-app tabs are now an underlined bar pinned under the header instead of bubble chips (Disc Golf, School, Vehicles, Health, Running, Money, Investments, Work, Metrics, Reminders, Social, Setup Hub, Server Admin); Filters and quick actions keep the chip style, so navigation and page content look different Bundles Mobile PWA `v13.8.4`.
- **`v11.8.3`** — Pins and tees you mark during a live round stay in that round; at the finish you choose whether they go on the course (Ask / Always / Never setting), so another player's round on the same course never changes; Collab rooms: anyone can add a pin or tee, only the room leader moves them or picks which is in play; offline finishes are kept and sent when you reconnect; Course sync fixes: two pushes at once no longer lose a pin, admin-decided moves settle instead of re-sending, edits made during a sync are kept, no-op pushes no longer bump the version Bundles Mobile PWA `v13.8.3`.
- **`v11.8.2`** — Phone buttons, chips, header icons, sheets and inputs are at least 44px tall; the Personal Hub no longer ships with a preset website. Bundles Mobile PWA `v13.8.2`.
- **`v11.8.1`** — Settings works on narrow windows and phones, with bigger tap targets and a "Set up on your computer" list.
- **`v11.8.0`** — Settings reorganised into six sections with new gathered pages.
- **`v11.7.0`** — Optional private plugin loader (off by default).
- **`v11.6.x`** — AI Assistant: streaming chat, read-only data tools, per-area privacy switches, scheduled automations.
- **`v11.5.x`** — Global Search overhaul with ranked results and category tabs, now on the phone.
- **`v11.4.0`** — Reminders quick add and alerts, with School assignments in Reminders.
- **`v11.3.x`** — Settings › Repair, clearer bank connection labels, Mark paid, Apple Card statements without duplicates.

---
---

# Developer guide

## Layout

```text
sync_server/
  app.py          ThreadingHTTPServer, CSP, auth / RBAC, /sync/v1/* API, serves / and /m/
  db.py           SQLite WAL store, SERVER_VERSION, password and token hashing, analytics
  updater.py      Git / Cloud ZIP / local ZIP updater + Windows Git detection
  plaid_proxy.py  Stateless Plaid relay (per-user keys on, shared host key off)
  mail_proxy.py   Optional stateless TLS-only SSRF-protected IMAP/SMTP relay
  mailer.py       Optional stdlib SMTP sender (disabled when unset)
  totp.py         RFC 6238 TOTP, sealing, QR SVG
  plugins.py      Private-plugin loader (twin of the desktop app's)
  price_proxy.py  Optional Shopping List price relay
  push_scheduler.py / webpush.py  Closed-app push (degrades without pywebpush)
  changelog.py    Release history served at GET /sync/v1/changelog
web/              Admin Console (no inline styles; CSP style-src 'self')
pwa/              Generated Mobile PWA (served at /m/): do not hand-edit
installers/, scripts/, Dockerfile, docker-compose.yml
tests/            stdlib unittest
```

## Security and CSP

- **Auth and isolation:** salted PBKDF2-SHA256, constant-time compares, session tokens stored as SHA-256 digests. Every blob, backup, keystore and device route is scoped to the authenticated `user_id`. Admin routes need `role == "admin"` and never return ciphertext.
- **Optimistic concurrency:** `POST /sync/v1/blobs` requires `base_rev == latest_rev` and returns `409` otherwise.
- **CSP:** the Console allows only `'self'` (no inline style or script). `/m/` additionally allows inline styles for theme variables and `https:` images (for opt-in remote email images in sandboxed iframes).
- **Paths:** the PWA server decodes the path and blocks `\x00`, `..`, backslashes, dotfiles and sensitive extensions (`.db`, `.env`, `.py`, `.sh`, `.bat`, `.log`). It sends `nosniff`, `X-Frame-Options: DENY` and a no-referrer policy.
- **Compatibility:** old apps talk to new servers and the reverse, so API and sync-format changes must stay additive.

## API map (`/sync/v1/*` unless noted)

| Group | Paths | Auth |
|---|---|---|
| Public | `health`, `changelog`, `auth/params`, `auth/capabilities`, `auth/register`, `auth/login`, `auth/password-reset/*` | none |
| Session | `auth/logout`, `auth/2fa/verify`, `auth/send-email-otp` | user / pending token |
| Account | `me`, `me/2fa/*`, `me/auth-mode`, `me/recovery-update-auth`, `me/delete` | user |
| Data | `keystore`, `blobs` (`/latest`, `/{rev}`), `backups`, `devices`, `notifications` | user |
| Sharing | `links/*`, `community/*` (opt-in), `bug-reports` (opt-in), `dg-rooms/*`, `push/*`, `prices/*`, `plugins/*` | user |
| Admin | `admin/*`: users, roles, bans, quotas, DB stats, backups, notifications, security, audit, push limits, relay switches, `updates/*` | admin |
| Relays (`/api/…`) | `mail-proxy/*`, `plaid-proxy/*`, `teller-proxy/*` (legacy) | user (opt-in) |

## Environment (`config.example.env`)

- **Core:** `SYNC_HOST`, `SYNC_PORT`, `SYNC_SERVER_DATA_DIR`, `SYNC_QUOTA_MB`, `SYNC_MAX_REVISIONS`, `SYNC_NO_AUTO_FIRST_ADMIN`, `SYNC_TRUST_PROXY`, `SYNC_CORS_ORIGINS`
- **SMTP (optional):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_USE_SSL`, `SYNC_PUBLIC_BASE_URL`
- **Mail relay:** `MAIL_PROXY_ENABLED`, `MAIL_PROXY_REQUIRE_AUTH`
- **Plaid relay:** `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`, `PLAID_REQUIRE_AUTH`, `PLAID_ALLOW_USER_KEYS` (default `1`), `PLAID_SHARE_HOST_GLOBALLY` (default `0`)
- **Teller (legacy):** `TELLER_APP_ID`, `TELLER_ENV`, `TELLER_CERT_PATH`, `TELLER_KEY_PATH`, `TELLER_PROXY_REQUIRE_AUTH`

The Console switches for the mail and Plaid relays override these live.

## Run, test, package

**Never test against your real `data/` or `.env`.** Use a scratch directory and a spare port:

```bash
SYNC_SERVER_DATA_DIR=/tmp/ll_srv_dev python3 -m sync_server.app --host 127.0.0.1 --port 8751

python3 -m unittest discover -s tests
python3 -m py_compile sync_server/*.py && node --check web/app.js   # then delete __pycache__

python3 ../finance_manager/package_pwa.py   # rebundle the PWA (siblings: ../finance_manager)
python3 package_clean.py                    # lifeledger-server-portable.zip (excludes data/, *.db, .env)
```

## Releasing

Releases come from the desktop repo, which bumps and pushes both repos together:

```bash
cd ../finance_manager && python3 release.py patch "Title" -n "highlight"   # --dry-run to preview
```

A push to `master` makes CI build and publish the GitHub Release once per version (installers, AppImage, `.deb`, Arch package, macOS dmg/zip, Docker image on GHCR). `Beta` / `ALPHA` pushes build downloadable workflow artifacts only. Keep the updater's rollback support intact.
