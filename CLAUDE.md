# CLAUDE.md — life_ledger_server (sync server + Admin Console + bundled PWA)

Server-specific guidance. Cross-repo rules (release flow, versions, ports, PWA pipeline, secrets, legacy names, public-repo rules) are in the workspace root `CLAUDE.md`; don't restate them here. Don't write exact `X.Y.Z` strings in this file (`release.py` rewrites versions repo-wide): read `SERVER_VERSION` in `sync_server/db.py`.

## What this is
Self-hosted, zero-knowledge E2EE sync relay for the LifeLedger desktop app and Mobile PWA. Ships an Admin Console (`/`, from `web/`) and the bundled PWA (`/m/`, from `pwa/`). Core is pure Python 3 stdlib + SQLite; `pywebpush` (`requirements.txt`) is the only optional dependency. Per-module table: `ARCHITECTURE.md`; features and env vars: `README.md`, `config.example.env`.

## Commands
No linter or build step.
```bash
./run-server.sh                          # loads .env, uses .venv/bin/python if present; 127.0.0.1:8750, data in ./data
python3 -m sync_server.app --data-dir <scratch> --port <spare>   # for tests: never the real data/ or live 8750
python3 -m unittest discover -s tests    # stdlib unittest
python3 -m py_compile sync_server/*.py   # then delete sync_server/__pycache__
scripts/install-server.sh && scripts/setup-admin.sh              # first-time setup (wraps --create-admin USERNAME)
python -m sync_server.app --set-mobile-access block|allow        # toggle phone access without restart
python3 package_clean.py                 # release zip; excludes data/, .env, .git, caches
```
Config is CLI flags or `SYNC_*` env vars (argparse block at the bottom of `sync_server/app.py`). Helper scripts live in `scripts/`; only `run-server.sh` / `run-server.bat` stay in the root. Releases are cut from the app repo (`finance_manager/release.py`), which also rebundles `pwa/`. CI (`.github/workflows/build-release.yml`) publishes `v<SERVER_VERSION>` once per version from `master`, including macOS dmg/zip and the Docker image on GHCR; `Beta`/`ALPHA` build artifacts only.

## Architecture
- `sync_server/app.py` (~5.7k lines): one `SyncHandler(BaseHTTPRequestHandler)` on a threaded server with giant `do_GET` / `do_POST` dispatch. Covers security headers/CSP, rate limiting + auto-block, static serving for `/` and `/m/`, the `/sync/v1/*` API and the stateless `/api/*-proxy/*` relays. Grep, never read whole.
- `sync_server/db.py` (~7.1k lines): SQLite schema and all data access; defines `SERVER_VERSION`. Stores only opaque ciphertext, wrapped key envelopes and account metadata. Never plaintext passwords, keys, vault data or proxy credentials.
- API groups under `/sync/v1/`: `auth`, `keystore`, `blobs`, `backups`, `devices`, `links`, `community`, `dg-rooms`, `push`, `plugins`, `prices`, `admin`. Notification/round-state logic is tested by `test_notification_states`, `test_round_*`, `test_partial_rounds`, `test_rev_rollover`.
- Stateless relays: `plaid_proxy.py`, `mail_proxy.py` (+ `mailer.py`), `teller_proxy.py` (legacy), `price_proxy.py`.
  - `price_proxy.py` = optional Shopping List price relay (`GET /sync/v1/prices/*`, signed-in users, per-user rate limit, fixed hosts, TLS 1.3, secret never returned). Keys from `KROGER_CLIENT_ID` / `KROGER_CLIENT_SECRET` or the Admin Console card (`server_settings` key `price_proxy_config_json`). Test with a fake local upstream (`_BASE_OVERRIDE`).
  - Plaid relay is blind: it never keeps access tokens. Item/account matching and dedup logic lives in the app (`plaid_rules`), not here.
- Background/optional: `push_scheduler.py` (30 s daemon), `webpush.py` (VAPID; degrades if `pywebpush` is missing), `totp.py` (2FA), `updater.py` / `auto_updater.py` (admin self-updater: git branches `master`/`Beta`/`ALPHA`, zip updates, DB backup before updating; **keep rollback working**), `repo_archive.py`, `deps.py`, `starter_courses.py`, `changelog.py` (one entry per release).
- `electron/` is a thin desktop wrapper around the Admin Console (version pinned by `env.ELECTRON_VERSION` in the workflow, kept in step with the app). `installers/` holds NSIS, deb, Arch, AppImage, dmg builders.
- Old apps and new servers must keep working together: API/format changes are additive.

## Invariants
- `pwa/` is **generated** by `finance_manager/package_pwa.py`. Never hand-edit; edit `finance_manager/mobile/` (or the shared `static/` file), repackage, commit the output here. `web/about_catalog.js` is mirrored the same way.
- `web/` is served under a strict CSP (`script-src 'self'; style-src 'self'`): no inline `style=` or `<script>` in `web/index.html` / `web/app.js`.
- The server must keep booting and serving core sync when `pywebpush` is absent.
- Never log or store plaintext passwords, Master Passkeys, DEKs, vault data, IMAP creds or Plaid tokens. Never touch or package `data/` or `.env`. Error detail stays in the log; clients get generic 500s.
- Course pins & rooms: all read-modify-write goes through `_txn` (BEGIN IMMEDIATE); echo-ignored moves come back in `ignored`; a room's pins merge fill-only except the owner (`_merge_room_pins`). Guarded by `test_course_pin_sync`, `test_dg_room_pins`.
- Tests: stdlib, made-up fixtures only (no real names, ids or digits). Run server tests against scratch data dirs.

## Private plugins
Loader for private add-ons kept OUTSIDE git (`SYNC_PLUGINS_DIR` / gitignored `/plugins/`; `SYNC_PLUGINS_DISABLED=a,b` switches some off): `sync_server/plugins.py` (twin of the app's `backend/plugins.py`: keep the cores in step), routes `/sync/v1/plugins` (list), `/sync/v1/plugins/<id>/*` (plugin `server_api.py`, signed-in users or admins) and `/m/plugins/<id>/<file>` (phone UI scripts, open to anyone who can reach `/m/`: they must hold no secrets). `package_pwa.py` never copies plugin files into `pwa/`. Contract and example: the app repo's `docs/PLUGINS.md`.

## Version bump touches (done by `release.py`; never hand-bump)
`sync_server/db.py` (`SERVER_VERSION`), `sync_server/changelog.py`, `README.md`, `electron/package.json`, `installers/LifeLedger-Server.nsi`, `installers/build_arch_pkg.sh`, `installers/build_deb.sh`, `web/index.html` + `web/app.js` (version strings and cache-busters), and `pwa/*` + `pwa/pwa_version.json` when the PWA is rebundled. Branch: `master` pairs with the app's `main`.
