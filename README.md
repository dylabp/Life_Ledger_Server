# LifeLedger Sync Server (`v1.7.0`)

> **Disclaimer:** Open-source personal project created for fun and self-hosting for myself and friends. Artificial intelligence was used during development. Anyone is free to self-host their own private instance — your data stays completely under your control.

**Current Version:** `v1.7.0` *(adds experimental zero-knowledge **Linked Separate Accounts** `/sync/v1/links/*` + bundles mobile PWA `v3.16.0` at `/m/` with Household & Joint Accounts and collapsible Advanced drawer)*  
**Companion Client App:** **[LifeLedger (`github.com/dylabp/Finance_manager`)](https://github.com/dylabp/Finance_manager)** *(optional zero-knowledge E2EE sync & mobile PWA `v3.16.0` on `main`)*

Standalone, zero-dependency server app for syncing **LifeLedger** across your devices.

- **Pure Python stdlib + isolated SQLite** (no `pip install` needed).
- **Zero-Knowledge End-to-End Encrypted**: stores only account metadata, PBKDF2-SHA256 hashed login passwords, SHA-256 hashed session tokens, wrapped DEK envelopes, and opaque `AES-256-GCM` ciphertext blobs.
- **No shared password & no server-side decryption**: your Sync Encryption Passphrase and 24-word Recovery Key never leave your client device.
- **Approval-gated accounts**: new sign-ups stay `pending` until an admin approves them.
- **Built-in Web Console** (`/`): status, account/device session revocation, connection instructions, a strictly **metadata-only** Admin Console & **Database** inspector tab (per-user usage vs max limits up to **100 GB**, table counts, integrity check, backups), and a resilient Admin Auto-Updater (multi-URL Cloud ZIP + Git `master`/`main` auto-detection).
- **Bundled Mobile PWA** (`/m/`): zero-knowledge mobile web app (`v3.0.0`, all 6 phases) with **6 Focus Presets**, **Shopping List** (aisle-grouped + checkout → expense), **All Categories Explorer (60 tables + KPI grid)**, **4 Data Depth Modes**, **5 Themes + custom hex colors/radius/density/text scale**, **Developer Mode** (experimental layouts & simulators), **Face ID / Touch ID lock**, **Safe & Vault / Passwords lookup**, **client-side Phone Imports**, offline cache, sync queue, smart *No Internet vs. Server Down* heartbeat, and uptime guide.
- **Self-hostable by anyone**: clone this repo on your own home server, VPS, or Docker host to run your own private relay — no third-party account required.

---

## 1. Quick Start (Local Test)

### Linux (CachyOS / Arch / Ubuntu / Debian)
```bash
chmod +x run-server.sh setup-admin.sh
cp config.example.env .env   # optional
./setup-admin.sh dylan       # creates your approved admin account interactively
./run-server.sh              # listens on http://127.0.0.1:8750
```

### Windows
1. Double-click `setup-admin.bat` and create your admin account.
2. Double-click `run-server.bat` to start on `http://127.0.0.1:8750`.

Open `http://127.0.0.1:8750/` in a browser to view the **Web Console**.

> **Tip:** Once your admin account exists, set `SYNC_NO_AUTO_FIRST_ADMIN=1` in `.env` (or pass `--no-auto-first-admin`).

---

## 2. Expose Safely with Cloudflare Tunnel (No Port Forwarding!)

Cloudflare Tunnel gives you **free automatic HTTPS**, zero open router ports, and keeps your home IP hidden. Web Crypto requires HTTPS on non-`localhost` URLs (especially for iPhone PWA later), so this is the easiest safe setup.

### Prerequisites
1. A free **Cloudflare account**.
2. A **domain name** added to Cloudflare DNS (a cheap domain like `.xyz`/`.com` or an existing domain you own — you only need to add a subdomain like `sync.yourdomain.com`).

> If you don't own a domain yet, you can test temporarily with a **Quick Tunnel** (`cloudflared tunnel --url http://127.0.0.1:8750`), which prints a random `https://xxxx.trycloudflare.com` URL — note that URL changes every restart, so use a named tunnel for real daily syncing.

### Option A: Dashboard Setup (Easiest — GUI)
1. **Keep the sync server bound to localhost only**: `SYNC_HOST=127.0.0.1`, `SYNC_PORT=8750`, `SYNC_TRUST_PROXY=1`.
2. Open **Cloudflare Dashboard → Zero Trust → Networks → Tunnels → Create a tunnel**.
3. Choose **Cloudflared**, give it a name (e.g. `lifeledger-home`), and click **Save tunnel**.
4. Select your OS (Linux / Windows / Docker) and copy-paste the single install & run command Cloudflare gives you onto your home server. Wait until the connector shows **Healthy**.
5. Click **Next → Public Hostname**:
   - **Subdomain:** `sync`
   - **Domain:** `yourdomain.com`
   - **Service Type:** `HTTP`
   - **URL:** `127.0.0.1:8750`
6. Click **Save hostname**.
7. Test in your browser: `https://sync.yourdomain.com/sync/v1/health` — you should see `{"ok": true, "e2ee_only": true, ...}`!

### Option B: CLI Setup (Linux / CachyOS / Ubuntu)
```bash
# Install cloudflared:
# Arch/CachyOS: sudo pacman -S cloudflared
# Debian/Ubuntu: see Cloudflare apt repo

cloudflared tunnel login
cloudflared tunnel create lifeledger-sync
cloudflared tunnel route dns lifeledger-sync sync.yourdomain.com
```
Create `~/.cloudflared/config.yml` (replace `<TUNNEL_ID>` and `yourusername`):
```yaml
tunnel: <TUNNEL_ID>
credentials-file: /home/yourusername/.cloudflared/<TUNNEL_ID>.json

ingress:
  - hostname: sync.yourdomain.com
    service: http://127.0.0.1:8750
  - service: http_status:404
```
Run it:
```bash
cloudflared tunnel run lifeledger-sync
```
To run automatically on boot:
```bash
sudo cloudflared service install
```

---

## 3. Recommended Extra Cloudflare Settings

- **SSL/TLS mode:** Keep default `Full (Strict)` / Cloudflare Tunnel handles TLS automatically to the edge.
- **Optional Cloudflare Access (extra gate):** Since you already have individual login + mandatory admin approval + E2EE, Cloudflare Access is optional. Note that **if** you put Cloudflare Access login pages in front of `/sync/v1/*`, the desktop app relay cannot click through a browser SSO page — instead, leave `/sync/v1/*` accessible using this server's own per-user auth & rate limiting (or use a Cloudflare Access **Service Token** later).
- **WAF / Rate limiting (optional free rule):** In **Security → WAF**, you can add a rule protecting `/sync/v1/auth/*` against excessive POST requests.
- **Backups:** Back up `./data/sync_server.db` regularly (e.g. cron/rsync). It holds only encrypted ciphertext and account metadata.
- **Keep `SYNC_TRUST_PROXY=1`** when behind Cloudflare Tunnel so rate limiting sees each client's `CF-Connecting-IP` instead of `127.0.0.1`.

---

## 4. Keep Running 24/7 on Linux (systemd) or Docker

### systemd (recommended on Linux home servers)
```bash
sudo cp lifeledger-sync.service /etc/systemd/system/
sudo nano /etc/systemd/system/lifeledger-sync.service   # update YOUR_USERNAME & path
sudo systemctl daemon-reload
sudo systemctl enable --now lifeledger-sync
sudo systemctl status lifeledger-sync
```

### Docker Compose
```bash
docker compose up -d --build
```
(In `docker-compose.yml`, port `8750` is mapped strictly to `127.0.0.1:8750` on the host so Cloudflare Tunnel can reach it without exposing port `8750` on your LAN/WAN.)

---

## 5. Connecting LifeLedger Desktop
1. Download or clone **[LifeLedger (`github.com/dylabp/Finance_manager`)](https://github.com/dylabp/Finance_manager)** (`ALPHA` branch for `v3.0.1-alpha` mobile PWA, or `main` `v2.6.5+` for desktop E2EE sync).
2. Go to **Settings → Security & Data → Sync & Cloud (E2EE)**.
3. Enter `https://sync.yourdomain.com` (or `http://127.0.0.1:8750` locally), click **Save Server** → **Test Connection**.
4. Sign in with your admin account (or request an account and approve it in the Web Console or Admin Console inside LifeLedger).
5. Create your separate **Sync Encryption Passphrase** and store the 24-word **Recovery Key** safely offline.

---

## 6. iPhone / Mobile PWA (`/m/`)
Starting with **`v0.4`**, this server bundles and serves the zero-knowledge **LifeLedger Mobile PWA** at **`https://sync.yourdomain.com/m/`** — no extra server, port, or Cloudflare Tunnel hostname needed.
- **Approval-gated:** Uses the exact same admin-approval gate as desktop sync (`pending` accounts cannot sign in or sync until approved by the admin).
- **Zero-knowledge & isolated:** Each user's snapshots stay strictly isolated and encrypted (`AES-256-GCM`). Optional **Stay Signed In** saves a **non-extractable Web Crypto `CryptoKey`** in iPhone IndexedDB (never a plaintext password, never sent to the server).
- **Add to Home Screen on iPhone:** Open `https://sync.yourdomain.com/m/` in **Safari** → tap **Share** → **Add to Home Screen**.
- **Updating the PWA bundle:** Edit source inside `Finance_manager/mobile/`, then run `python3 package_pwa.py` inside `Finance_manager` to refresh `Life_Ledger_Server/pwa/`.

---

## 7. Source Code & Updates
- **Server repository (`v0.4`):** [https://github.com/dylabp/Life_Ledger_Server](https://github.com/dylabp/Life_Ledger_Server)
- **Built-in Admin Updater:** Sign in as Admin in the Web Console (`/`) to update via **Git**, **Direct Cloud** (GitHub archive download, no Git needed), or **Drop-In `.zip` Package** — automatically backs up `data/sync_server.db` and skips `data/`, `.env`, `*.db*`, and `*.log`.
- **Desktop / Client repository:** [https://github.com/dylabp/Finance_manager](https://github.com/dylabp/Finance_manager)
- Your `data/`, `.env`, `*.db*`, and logs are automatically ignored by `.gitignore`, so `git pull` updates never touch your encrypted server database.
