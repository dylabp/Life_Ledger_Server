# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

LifeLedger Sync Server: a self-hosted, zero-knowledge E2EE sync relay for the LifeLedger Desktop and Mobile PWA apps. It ships an Admin Console (`/`, from `web/`) and a bundled Mobile PWA (`/m/`, from `pwa/`). The core server is pure Python 3 stdlib + SQLite. `pywebpush` (`requirements.txt`) is the only optional dependency. See `ARCHITECTURE.md` for the per-module table and `README.md` for features and env vars.

## Commands

There is no linter or build step. Tests: `python3 -m unittest discover -s tests`.

- Run: `./run-server.sh` (loads `.env`, uses `.venv/bin/python` if present, runs `python -m sync_server.app`). Defaults to `127.0.0.1:8750`, data in `./data`.
- First-time setup: `scripts/install-server.sh`, then `scripts/setup-admin.sh`. This wraps `python -m sync_server.app --create-admin USERNAME`.
- Toggle mobile access without a restart: `python -m sync_server.app --set-mobile-access block|allow`.
- Syntax check after edits: `python3 -m py_compile sync_server/*.py`, then delete `sync_server/__pycache__`.
- Config is via CLI flags or `SYNC_*` env vars. See `config.example.env` and the argparse block at the bottom of `sync_server/app.py`.
- Package a release zip: `python3 package_clean.py`. It excludes `data/`, `.env`, `.git`, and caches. Every push to `master` triggers `.github/workflows/build-release.yml`, which builds the portable, Linux, Windows (Setup.exe + zip), AppImage/deb/pkg, macOS, and Docker image and publishes release `v<SERVER_VERSION>` once. `Beta`/`ALPHA` pushes build artifacts only. Helper scripts live in `scripts/`; only `run-server.sh` / `run-server.bat` stay in the root.

## Architecture (big picture)

- `sync_server/price_proxy.py` is the optional Shopping List price relay (Kroger store prices, Open Prices hints): `GET /sync/v1/prices/*`, signed-in users only, per-user rate limit, stateless, fixed hosts, TLS 1.3, secret never returned. Keys come from `KROGER_CLIENT_ID` / `KROGER_CLIENT_SECRET` or the Admin Console card (`server_settings` key `price_proxy_config_json`). Tests: `tests/test_price_proxy.py` (fake local upstream via `_BASE_OVERRIDE`).
- `sync_server/app.py` (~5.4k lines) holds everything HTTP: one `SyncHandler(BaseHTTPRequestHandler)` on a threaded server, with giant `do_GET` / `do_POST` dispatch. It also covers security headers/CSP, rate limiting and auto-block, static serving for `/` and `/m/`, the `/sync/v1/*` API, and the `/api/*-proxy/*` stateless relays (`plaid_proxy`, `mail_proxy`, legacy `teller_proxy`).
- `sync_server/db.py` (~5.5k lines) owns the SQLite schema and all data access. It also defines `SERVER_VERSION`. The server only stores opaque ciphertext, wrapped key envelopes, and account metadata. It never stores plaintext passwords, keys, vault data, or proxy credentials.
- Background and optional pieces:
  - `push_scheduler.py` is a 30s daemon thread that fires scheduled pushes.
  - `webpush.py` handles VAPID push and degrades gracefully if `pywebpush` is missing.
  - `updater.py` / `auto_updater.py` implement the admin self-updater (git branches `master`/`Beta`/`ALPHA`, zip updates, and a DB backup before updating).
  - `deps.py` installs dependencies at runtime.
  - `changelog.py` is the in-app changelog, one entry per release.
- `electron/` is a thin desktop wrapper around the Admin Console.
- `installers/` holds the NSIS, deb, Arch, AppImage, and dmg builders.

## Invariants to respect

- `pwa/` is **generated** by `Finance_manager/package_pwa.py` in the companion repo. Never hand-edit it. Edit `Finance_manager/mobile/`, re-run the packager, then commit the output here.
- `web/` (Admin Console) is served under a strict CSP (`script-src 'self'; style-src 'self'`). Do not add inline `style=` attributes or inline `<script>` tags to `web/index.html` or `web/app.js`.
- The server must keep booting and serving core sync when `pywebpush` is absent.
- Never log or store plaintext passwords, Master Passkeys, DEKs, vault data, IMAP credentials, or Plaid tokens. Never touch or package `data/` or `.env`.

## Private plugins
Optional loader for private add-ons kept OUTSIDE git (`SYNC_PLUGINS_DIR` / gitignored `/plugins/`; `SYNC_PLUGINS_DISABLED=a,b` switches some off): `sync_server/plugins.py` (twin of the app's `backend/plugins.py`: keep the cores in step), routes `/sync/v1/plugins` (list), `/sync/v1/plugins/<id>/*` (the plugin's `server_api.py`, signed-in users or admins only) and `/m/plugins/<id>/<file>` (phone UI scripts, open to anyone who can reach `/m/` because a `<script>` cannot send a token: they must hold no secrets). Errors never leave the server except as a generic 500 (detail in the log; admins see status text). `package_pwa.py` never copies plugin files into `pwa/`. Contract and example live in the app repo: `docs/PLUGINS.md`.

## Release / versioning convention

Each commit is a release (`vX.Y.Z: ...`, with `X.Y.Z` as `SERVER_VERSION`). A version bump touches these files together:

- `sync_server/db.py` (`SERVER_VERSION`)
- `sync_server/changelog.py` (new entry)
- `README.md`
- `electron/package.json`
- `installers/LifeLedger-Server.nsi`, `installers/build_arch_pkg.sh`, `installers/build_deb.sh`
- `web/index.html` and `web/app.js` (version strings and cache-busters)
- When the PWA is rebundled: `pwa/*` and `pwa/pwa_version.json`.

The `master` branch is the main release branch (paired with `Finance_manager` `main`).
