# LifeLedger Sync Server (`v10.19.6`)

> **Disclaimer:** Open-source personal project created for fun and self-hosting for myself and friends. Artificial intelligence was used during development. Anyone can self-host their own private instance — your data stays completely under your control.

**Current Version:** `v10.19.6` *(bundles Mobile PWA `v12.19.6` at `/m/`)*  
**Companion Client App:** **[LifeLedger (`github.com/dylabp/Finance_manager`)](https://github.com/dylabp/Finance_manager)** (`v8.2.55`)

---

## What Is This?

**LifeLedger Sync Server** is the optional, self-hosted, **zero-knowledge encrypted relay** that keeps **LifeLedger Desktop** and the **LifeLedger iPhone / Mobile PWA (`/m/`)** in sync across your devices.

- **Closed-App iOS Push (Optional `pywebpush`):** Core server still runs cleanly on pure Python 3 stdlib + SQLite with **zero required external deps**. Install optional `pywebpush>=2.0.0` via `./install-server.sh` / `install-server.bat` (auto-installs Python 3, pip/venv, Git CLI, and `requirements.txt` into `.venv`) to unlock real **W3C Web Push (VAPID/APNs/FCM)** notifications on closed iPhone Home Screen PWAs.
- **Zero-knowledge privacy:** Passwords (in Mode A), Master Passkeys, and encryption keys **never leave your phone or computer**. The server stores only opaque ciphertext, wrapped key envelopes, and account metadata.
- **Approval-gated access:** New sign-ups stay `Pending` until approved by an admin (or opt in to Public Sign-Up with a customizable Max Users cap).
- **Built-in Admin Console (`/`):** Manage users, permissions (`can_shared_plaid`, admin, bans), IP bans, database charts & quotas (up to **100 GB** per user), auto-backups, live **Mobile Mail Relay** / **Plaid Relay** / **Mobile Access** switches, **Security & Traffic Monitor**, **Changelog**, and 1-click **Multi-Branch Auto-Updater** (with Windows Git auto-install!).
- **Built-in Mobile App (`/m/`):** Open `https://your-domain/m/` on your iPhone in Safari → **Share → Add to Home Screen**. Includes overhauled **Settings**, always-visible **Advanced & More Settings**, **My Data & Storage** (for all users, even non-admins), **Household & Shared**, **26+ dual-mode themes (incl. Windows 11/10/8/7/Vista/XP/98)**, and **Redo Interface Setup**.

---

## Quick Start — Portable ZIP *(Recommended)*

### 3-Step Start (Linux / Windows / Docker)
1. **Download** `lifeledger-server-portable.zip`, `lifeledger-server-linux.tar.gz`, or `lifeledger-server-windows.zip` from **[Releases](https://github.com/dylabp/Life_Ledger_Server/releases)** *(or run Docker: `docker run -p 8750:8750 -v ./data:/data ghcr.io/dylabp/life_ledger_server:latest`)*.
2. **Unzip** into a permanent folder (e.g., `C:\lifeledger-server` or `~/lifeledger-server`).
3. **Auto-install dependencies & start the server:**
   - **Windows (PowerShell):** Run `.\install-server.bat` *(auto-installs Python 3.12, Git CLI, `.venv`, and `pywebpush` for closed-app iOS push)*, then `.\setup-admin.bat` (first time), then `.\run-server.bat`.
   - **Linux / macOS:** Run `chmod +x install-server.sh run-server.sh setup-admin.sh && ./install-server.sh && ./setup-admin.sh && ./run-server.sh`.
   - Open `http://127.0.0.1:8750` in your browser! *(The server gracefully works even if `pywebpush` is not installed.)*
4. **Optional Native Desktop App (Electron Window):**
   - Run `./run-server-desktop.sh` (Linux/macOS) or `.\run-server-desktop.bat` (Windows) — opens the Admin Console in a native standalone window with the LifeLedger icon!
   - Use the **Server** menu bar inside the window to switch between your **Local Server** (`http://127.0.0.1:8750`) and your **Live Website URL** (e.g., `https://sync.yourdomain.com`), or open **Mobile PWA (`/m/`)**.
   - On Linux, run `./install-server-desktop.sh` to add **LifeLedger Server** to your application launcher menu.

### Expose Safely via Cloudflare Tunnel (HTTPS — Recommended)
1. Never port-forward HTTP port `8750` directly to the internet.
2. Point a **Cloudflare Tunnel** (or Caddy/nginx TLS proxy) public hostname (e.g. `sync.yourdomain.com`) to `http://127.0.0.1:8750` (or `http://host.docker.internal:8750` if `cloudflared` runs in Docker).
3. Set `SYNC_TRUST_PROXY=1` and `SYNC_NO_AUTO_FIRST_ADMIN=1` once your admin account exists.
4. Connect Desktop (**Settings → Online Account**) and iPhone (`https://sync.yourdomain.com/m/`).

---

## Risks & Self-Hosting Trade-Offs *(Please Read)*

- **Metadata Visibility:** Even with AES-256-GCM zero-knowledge encryption, the server sees metadata (username, IP, login/sync timestamps, device names, encrypted blob sizes).
- **Web-App Trust:** Whoever controls the server serves the `/m/` HTML/JS files to browsers. Only use servers you trust (ideally your own).
- **Volumetric DDoS:** In-process defenses stop bots/scrapers and crashes, but large network-layer DDoS attacks require **Cloudflare Tunnel + Bot Fight Mode + WAF Rate Limiting** in front of the server.
- **Stateless Proxies (Plaid / Mobile Mail / Legacy Teller):** Zero keys, tokens, passwords, or payloads are stored or logged on the server, though active response JSON / mail content streams pass through server RAM. Host-shared Plaid key & Mobile Mail relay are **OFF by default**; per-user Plaid key relay (`PLAID_ALLOW_USER_KEYS`) is **ON** so each friend brings their own 10-bank free key with zero host quota used.
- **90-Day Sessions (`Keep me signed in`):** Anyone holding your unlocked device stays signed in until you sign out or revoke the session.
- **Public Sign-Up (OFF by default):** Turning it ON allows anyone who finds your URL to auto-activate up to `max_users`. Leave OFF for private servers.
- **Short PINs / Account-Linked Vaults on Clients:** Mobile/Desktop clients allow `4+` char Vault PINs (with an explicit warning) and Online-Account-linked Vault keys. Stronger passwords + 2FA are strongly recommended for sensitive secrets.
- **Closed-App Mobile Push:** JS timers/WebSockets stop when iOS closes a PWA; use the built-in **`.ics` iPhone Alarms** export for reliable offline Lock Screen & Apple Watch reminders until W3C Web Push (VAPID) is added.

---

## Built-In Features

### Authentication, E2EE, Linked Accounts & 2FA
- **Two-Mode E2EE Auth:** Supports **Mode B** (separate server login & Master Passkey, default) and **Mode A** (Single-Password HKDF-derived `auth_hash` double-hashed at rest — plaintext password never leaves client). Atomic switching via `/sync/v1/me/auth-mode`.
- **Two-Factor Authentication (2FA):** Pure-stdlib RFC 6238 **TOTP** with built-in QR SVG data URI, optional **Email OTP** (6-digit, 10m expiry, 5-attempt cap, 60s cooldown), and **8 single-use backup codes**.
- **Email Password Reset & Vault Wipe:** Single-use 15m reset links revoke all sessions while never touching encrypted vault blobs (users recover via their 32-char Recovery Key or **Wipe & Reset Vault**). Gracefully disables email flows when SMTP env vars are unset while keeping TOTP fully active.
- **Linked Online Accounts Relay (`/sync/v1/links/*`):** Request, accept, decline, or revoke links between two separate logins on the same server, relaying opaque client-encrypted shared spaces.
- **Non-Admin Data & Quota Visibility:** Authenticated users can inspect their own storage usage, revisions (`/sync/v1/blobs`), and encrypted cloud backups (`/sync/v1/backups`) via the **My Data & Storage** page on both Desktop & Mobile PWA.

### Admin Controls, Remote Updating & Security
- **Admin Console & Database Inspector (metadata only):** Approve/reject/ban users, IP bans, granular per-user permissions (incl. `can_shared_plaid`), customizable quotas (up to **100 GB**), FIFO revision pruning, encrypted cloud backups, scheduled SQLite auto-backups, 14-day activity chart, SVG donut & per-user stacked bars.
- **Multi-Branch Auto-Updater (`master` / `Beta` / `ALPHA`):** Works even on single-branch clones via Git, Direct Cloud ZIP, or uploaded `.zip` with automatic SQLite pre-update backup. Includes **smart Windows Git path discovery**, a **1-click `⬇ Auto-Install Git (Windows)`** button (`winget`), and a step-by-step Windows setup guide. Accessible from **Admin Console (`/`)**, **Desktop App**, and **Mobile PWA (`Role: admin`)**.
- **Live Admin Switches (no restart needed):** Toggle **Mobile Mail Relay**, **Plaid Relay settings**, and **Mobile App Access Kill Switch** (`block-mobile` / `allow-mobile` in server terminal).
- **Security & Traffic Monitor:** Live metadata-only request buffer (last 500 — zero passwords/tokens/ciphertext logged), plain-English posture checklist, status breakdown bar, Top IPs with 1-click **Ban IP**, flagged probes, temp auto-blocks, persistent SQLite `security_events` (bounded 1,000 rows), and JSON export.
- **Admin Notifications & Built-in Changelog:** Broadcast announcements (All Users or Admins Only) to Web Console & Mobile PWA, automatic security/quota alerts, and public `GET /sync/v1/changelog`.

### Optional Zero-Storage Stateless Relays
- **Plaid Free Tier Per-User Relay (`/api/plaid-proxy/*`, ON by default for per-user keys):** Plaid's Free Trial Plan grants **10 live US/Canada banks per developer account ($0/mo, no credit card, no cert files)** — so each person brings their own free keys (6 friends = 60 free banks!).
  1. Sign up at `https://dashboard.plaid.com/signup` *(starts in Sandbox)*.
  2. Visit **`https://dashboard.plaid.com/trial-plan`** to unlock real banks.
  3. Copy `client_id` + **`production`** `secret` *(warning: `/item/remove` does not reset the 10-Item cap)*.
  - Per-user key relay (`PLAID_ALLOW_USER_KEYS=1`, **ON by default**) forwards headers statelessly through RAM with zero storage/logging. Optional host key sharing stays OFF unless you set `PLAID_SHARE_HOST_GLOBALLY=1` or grant **`Shared Plaid Key`** (`can_shared_plaid`) per user.
- **Mobile Mail Relay (`/api/mail-proxy/*`, OFF by default):** Toggle live in Admin Dashboard or set `MAIL_PROXY_ENABLED=1` in `.env`. Enables Mobile PWA to read, search, flag, and send mail over TLS-only IMAP/SMTP (`993/143`, `465/587`) with strict SSRF blocking across all A/AAAA records, Bearer auth, `Cache-Control: no-store`, and zero storage/logging.
- **Teller.io Proxy (`/api/teller-proxy/*`, Deprecated/Legacy):** Kept tucked under Legacy/Deprecated only for existing pre-shutdown certificates.

### Hardening & Cloudflare DDoS Tips
- Built-in defenses: bounded `ThreadingHTTPServer` (`64` concurrent slots, `503` under flood, `15s` slowloris timeout), per-IP rate limits (`120/min` global, `15/5m` login, `3/hr` register) with 15m auto-blocks, `16 KB` non-blob JSON cap, traversal & dotfile blocking, strict CSP, generic `Server: LifeLedger` header, and zero leaked tracebacks.
- **Recommended free Cloudflare rules for public URLs:**
  1. **Security → Bots:** Turn **Bot Fight Mode** ON.
  2. **Security → WAF → Rate limiting rules:** Block `/sync/v1/auth/*` > 10 req / 10s for 10m.
  3. **Security → Settings:** Keep Security Level on *Medium* (*Under Attack* if flooded).
  4. **Zero Trust → Access (optional):** Email OTP gate for private friend-only servers.

---

## Recent Releases

- **`v10.19.6` (Current)** — Fixed deleted items (a car, a round, anything) coming back after syncing another device: each device now remembers what it last agreed on with the server and treats a missing row as a delete. An edit on one device still beats a delete on another; Deleting a round you shared asks whether to delete it just for you or for everyone it was sent to; friends' copies that were auto-added are removed too (Disc Golf settings: Remove rounds friends delete for everyone); Phone no longer overwrites another device's push after a merge Bundles Mobile PWA `v12.19.6`.
- **`v10.19.5`** — New check on the round, run and workout forms: 'Hide this ... from Social'. It stays on your device only: it never shows in the feed or on your profile and is not sent to friends.; Hidden rounds show a 'Hidden from Social' tag. Unticking brings it back. Nothing is ever deleted.; Stored in the synced setting social_hidden_json, so desktop and phone agree. Bundles Mobile PWA `v12.19.5`.
- **`v10.19.4`** — Live round: tapping In Basket away from the marked pin now asks whether it is a different, new or moved pin (skips when GPS is poor, or you're not at the hole). Switch in Disc Golf settings, on by default; Loans and cards: new 'Next payment due (one time)' date on desktop and phone fixes a wrongly skipped month; once you pay it, your normal due day takes over again; Bills: moving a due date earlier now sticks (the old payment that skipped it no longer re-matches) Bundles Mobile PWA `v12.19.4`.
- **`v10.19.3`** — Live round no longer drops the course's saved tee and pin when a round starts, so the pin distance and shot #1 tee distance are right; The 'Shot #1 missing Tee GPS distance' warning only appears for the first shot, and clears (filling the distance) once the tee is marked; When your GPS is miles from the hole the live card says how far away you are instead of a fake distance, shots keep their score but save no distance, and Mark Tee/Pin asks before changing the course Bundles Mobile PWA `v12.19.3`.
- **`v10.19.2`** — Collab live round: the Card tab always shows every player's scores and the leaderboard, not just yours; Only the room owner can override hole pars in a collab round; the owner's changes reach everyone live, and the finished round uses them; Server: additive par_overrides_json on collab rooms; non-owner par changes are ignored Bundles Mobile PWA `v12.19.2`.
- **`v10.19.1`** — Pins and tees you map (or move) on any course sync to the server automatically; every member's copy stays current, including tee-only changes and brand-new courses; Server copy is the latest: moved pins/tees are applied, logged and shown in Admin Console > Social Admin > Course changes with Keep / Revert; New 'Share my course pins & tees with the group' switch (on by default; off pauses sharing, deletes nothing) and admin alert toggle Bundles Mobile PWA `v12.19.1`.
- **`v10.19.0`** — Every feed post (rounds, runs, workouts) now has a Kudos button and comments; kudos replace the old emoji row, and comments open in the post viewer on desktop and mobile; New lifetime kudos stat on My Profile, on each member profile and as a new Boards ranking; Privacy switches: let people give kudos, let people comment, and get notified; turning them off hides the buttons and your lifetime kudos from others and deletes nothing; Kudos notices are batched into one (for example Hunter and 2 others gave kudos to your round); comments notify the post owner; Server adds allow_kudos, allow_comments and notify_social profile columns (additive migration) and a kudos list endpoint Bundles Mobile PWA `v12.19.0`.
- **`v10.18.0`** — Mobile now has a Social tab (Feed, People, Boards, Friends, Privacy, Me) that holds everyone else's rounds, runs and workouts; Disc Golf, Running and Workouts stay personal; Member profiles on mobile switch between Disc Golf, Running and Workouts as read-only views with Compare; Disc Golf People shows only players from your rounds, one You, with an @badge and a Social profile button for linked friends; Workouts appear in the mobile feed and open in the viewer; old DG Social and Run Social shortcuts now open Social; New Social on/off switch on mobile (synced with desktop); turning it off hides Social and never deletes data Bundles Mobile PWA `v12.18.0`.
- **`v10.17.0`** — Disc Golf People tab is now only your own players: one You, @username badges and a Social profile button for linked friends; Disc Golf and Running no longer have a Social sub-tab; Social page opens on the Feed (rounds, runs and workouts) with People, Compare, Boards, Friends, Privacy and My Profile; A friend's profile switches between their Disc Golf, Running and Workouts, a read-only copy of those tabs with rounds, courses, bag, runs, shoes and a Compare tab with rounds you played together; Workouts now show in the Social feed and open in a viewer; New Social on/off switch in Settings (Master Control Center); off hides it and keeps all your data; Fix: Social auto-link stopped completely whenever a round had a guest player (undefined helper) Bundles Mobile PWA `v12.17.0`.
- **`v10.16.0`** — Rounds auto-share to friends even when you type hunter, Hunter M or a misspelling, as long as only one person fits; Guesses show an Undo toast before anything is sent; two close matches ask Who is this player; One You: every spelling of your own name folds into a single person; Friends' rounds saved to your Disc Golf name the sender and link them; Workouts profile data (recent sessions) is shared with the existing Workouts opt-in Bundles Mobile PWA `v12.16.0`.
- **`v10.15.0`** — Sample data is a local preview only and never syncs; Start fresh banner removes only sample records Bundles Mobile PWA `v12.15.0`.
- **`v10.14.1`** — Gig deposit scan now matches desktop: Auto/daily/weekly mode, pay account, skips weeks you logged by hand; New Auto-recognize deposits card on the phone, and it runs after a bank import or Plaid sync; Fix double-counted earnings button removes auto-logged rows that overlap your own entries Bundles Mobile PWA `v12.14.1`.
- **`v10.14.0`** — See every Spark/gig entry with desktop stats, mileage deduction, $/hr and charts; tap to edit or delete; Shifts, Jobs & Paystubs and Time Off on the phone, saved in the desktop format; Fix: shifts added on the phone could stop desktop sync; Tax Center gig pay showed $0; Transactions: Show more, search in every mode, month groups Bundles Mobile PWA `v12.14.0`.
- **`v10.13.0`** — Emails open full screen and fit the phone width, with Text size A-/A+ controls; Cleaner inbox: bigger rows, sender names, short dates, compact toolbar, account options tucked away; Compose is full screen and always shows Subject and Message (they were hidden in Basic mode) Bundles Mobile PWA `v12.13.0`.
- **`v10.12.0`** — Group rounds: when several people played the same round (group lobby, or each recorded their own copy, auto-linked or linked by hand), opening it in Social now shows a 📋 Notecard (standings, combined scorecard, score-to-par chart, who has GPS) plus one tab per player with their own stats, map and shot list.; Mixed data is fine: a player with full shot-by-shot GPS gets their own map, a player with only a scorecard gets a clear 'scorecard only' note, and a player without a LifeLedger account still appears from the card. Only people whose profile you can already see contribute data.; Links made later count: linking or unlinking a player now republishes your rounds so friends see the right people on each card.; Stale profiles are obvious: if a friend's profile only contains rounds you played together, the Rounds tab says they need to open LifeLedger once (v12.10 or newer) to publish their own games.; Mobile People tab: your live-round 'You' and your own name (for example 'Dylan') are one person instead of two, and the Extra / Guest Players list opens by default when it has people. Bundles Mobile PWA `v12.12.0`.
- **`v10.11.0`** — Fixed: Friends you tag on a round (like Tristan and Tarin) now open with the full scorecard, shot list and GPS map. Their own app never recorded those rounds, so there was nothing for it to upload. The server now shows the scorecard & GPS from the cardmate who recorded the same round, only when it provably is the same round (same date and course, plus matching hole scores or player name).; Clear Labelling: Rounds that borrow a cardmate's copy say whose copy it is, and the map shows that player's throws. Rounds still show the old 'hasn't uploaded' note only when nobody has a copy to share.; Respects Privacy: Detail is only borrowed from people whose profile you can already see, and never for a player who turned round detail off.; Fixed Profile Corruption Risk: A friend tagging you on a round could cut a large Social profile (over 64 KB) off mid-way and break it. Profiles are now size-trimmed safely, dropping the oldest round detail first, instead of being truncated. Bundles Mobile PWA `v12.11.0`.
- **`v10.10.0`** — Fixed: Friends' rounds now open with the full scorecard, shot list and GPS map (same detail as your own rounds). Round detail was being rejected by the sync server's 16 KB request cap on profile uploads, so friends saw 'hasn't published the scorecard & GPS map'. The profile upload now accepts up to 3 MB and keeps detail for all 50 recent rounds, dropping the oldest first only if a profile is truly huge.; On By Default For Everyone: Share round detail (and rounds + player names) is switched on for every existing account once by the server. You can still turn it off in Privacy afterwards and that choice sticks.; Open LifeLedger Once: Rounds are end-to-end encrypted, so each person's app uploads its own detail. It re-sends automatically the next time they open the updated app (desktop or mobile).; No More Silent Failures: A rejected Social upload is now logged, and shows an error toast when you tap sync, instead of failing quietly. The feed also carries the reason a round has no detail. Bundles Mobile PWA `v12.10.0`.
- **`v10.9.1`** — Bank/OnePay deposits that fall inside a week you already logged by hand are no longer added again; New 'Fix double-counted earnings' button on the Spark page previews and removes auto-logged duplicate rows (bank transactions and manual entries are never touched) Bundles Mobile PWA `v12.9.1`.
- **`v10.9.0`** — Saving a round (or ending a live round) sends it to the friends on it when their names match Social members; one toast lists anyone it couldn't match; Rounds friends tag you on are added to your Disc Golf automatically (duplicates skipped), with an 'Added from @friend' note; both are opt-out toggles in Disc Golf settings and Social privacy; Server: new auto_accept_round_tags privacy flag (on for everyone, opt out any time); round detail is kept for 20 rounds and viewers now see why a scorecard is missing Bundles Mobile PWA `v12.9.0`.
- **`v10.8.0`** — Settings → iPhone & Automations (and More → Shortcuts on mobile) has a Ready-made Shortcut links section. Build a Shortcut once, share it as an iCloud link, paste it here, and the guided setup shows a one-tap Get Shortcut button. Links are checked, saved with your settings so desktop and phone agree, and nothing is shipped in the app Bundles Mobile PWA `v12.8.0`.
- **`v10.7.0`** — Week view marks today, shows the rest of the week's events below the selected day and folds empty days into one line; Upcoming view always shows a Today card and notes how many quiet days are hidden Bundles Mobile PWA `v12.7.0`.
- **`v10.6.0`** — The Roadmap card now has a Done button on the next step and an Add a step link on every plan, so you can keep a plan moving without opening it (desktop and mobile); Workout lists show a small effort bar next to the effort number; mobile also shows your 7 and 30 day average effort Bundles Mobile PWA `v12.6.0`.
- **`v10.5.0`** — Advanced and Analyst modes can overlay the previous period as a dashed line on any line trend, and type any number of days as the window; Reorder trend cards with up and down arrows; first visit shows a 'Pick your trends' starter prompt; People using more than one module get the Trends page turned on once (it only adds a menu item; switch it off in Settings and it stays off); Mobile Trends can now chart estimated net worth from your saved balance snapshots Bundles Mobile PWA `v12.5.0`.
- **`v10.4.0`** — Mail drafts are now saved encrypted with your Mail passphrase (never as readable text, never on the server). Reopen Compose to Restore or Discard; sending clears it. Fixes a leak where the generic form-draft feature stored compose text unencrypted in the browser, and removes any old copies; Compose shows Sending / Sent / Couldn't send with the plain-language reason right in the window; Basic and Simple mode keep the inbox clean: Compose, Unlock and search, with Clear RAM, Settings and technical counters moved to Advanced. Mobile hides its cache options the same way and gives a clearer empty-inbox message Bundles Mobile PWA `v12.4.0`.
- **`v10.3.2`** — Clearing all data now also removes the 'recently merged' history (it keeps copies of merged transactions), and it is included in the finance lock group so locked records can't be merged around Bundles Mobile PWA `v12.3.2`.
- **`v10.3.1`** — Tapping a weekday (or a toggle) while adding classes in the setup wizard keeps your scroll position, on desktop and mobile Bundles Mobile PWA `v12.3.1`.
- **`v10.3.0`** — Trends can now chart disc golf score vs par, grade average and estimated net worth (each only appears when its module is on; turning a module off hides it and never deletes data); Plans Roadmap: when a plan is slightly or fully behind, it suggests roughly what monthly amount would reach the target date (simple math that ignores interest, so treat it as a guide); Workouts show your average effort for the last 7 and 30 days Bundles Mobile PWA `v12.3.0`.
- **`v10.2.0`** — Mail errors now explain themselves: a rejected login, an app-password requirement, a wrong server name, a timeout, a secure-connection mismatch, a full mailbox, a bad recipient or a locked account each get a plain title, what it means and what to do (with provider-specific app-password steps for Gmail, iCloud, Outlook and Yahoo). The raw technical text stays available under Technical detail; Used for Test Connection, loading mail and sending, on desktop and mobile; Compose hides Cc and Bcc behind a + Add Cc / Bcc link unless they are already filled in; An empty inbox now says what to do next instead of a bare 'no messages matched'. Passwords are still never stored in plain text and the relay is unchanged Bundles Mobile PWA `v12.2.0`.
- **`v10.1.0`** — Type a line like 'Dentist Tue 3pm' or 'Rent due 1/2' and press Add to create an appointment; understands today/tomorrow, weekday names, dates like 3/14 or Mar 14, 'in 2 weeks' and times like 3pm or 15:30. If it can't find a date it opens the full form with your text; A 'What shows here' panel (desktop) and sheet (mobile) puts the Integrations switches right in the calendar, so you can hide bills, school, workouts and more without leaving it. Hiding never deletes anything; A short color/icon legend explains what each kind of date is Bundles Mobile PWA `v12.1.0`.
- **`v10.0.0`** — Possible double charges can now be merged into one with a single tap: the first transaction is kept, any category or notes it was missing are filled in from the second, and the second is removed. Nothing merges on its own; Every merge is saved in a new log (schema 35, additive table) and shows under Recently merged with an Undo button that restores the removed transaction exactly, on desktop and mobile; Tighter matching: a charge that was pending and then posted is no longer flagged, and two rows from the same place only count as doubles on the same or next day; Mobile: 'They're different' answers are now saved in a synced setting so they survive a reinstall and carry across devices Bundles Mobile PWA `v12.0.0`.
- **`v9.9.0`** — Social sharing now starts ON for everyone, including existing accounts (one-time server migration): rounds, round detail, players, bag, courses, runs, PRs and wellness. Every privacy toggle is still there and anything you turn off stays off; Rounds on a player's profile can now be tapped to open the full round (scorecard, shots, map when they share detail), on desktop and mobile; Existing rounds are re-sent once with full detail so friends can open them; Mobile: 'Clean Up' for duplicate saved people now sticks; the extra rows are deactivated instead of being re-imported by sync on the next launch Bundles Mobile PWA `v11.9.0`.
- **`v9.8.0`** — Mobile calendar opens with a one-line explanation and plain names (Upcoming, Appointments, Bills & work); In Basic and Simple modes only the All filter shows, with a Fine-tune button that reveals the other groups; Advanced and Analyst keep every filter; No data or setting changes Bundles Mobile PWA `v11.8.0`.
- **`v9.7.0`** — Adding a mail account opens with a plain 3-step guide (type your email, paste an app password, test and add) on desktop and mobile; Typing your email address picks the right provider automatically (Gmail, iCloud, Outlook, Yahoo, Fastmail, Zoho, GMX) and fills in the server settings; Server host/port/TLS details are folded away for known providers and open automatically for Custom. Nothing about how passwords are stored or relayed changed (still encrypted, never stored in plain text) Bundles Mobile PWA `v11.7.0`.
- **`v9.6.0`** — Calendar tabs use plain names (Month, Week, Day, Upcoming list) and open with a short explanation of where calendar dates come from and where to change it (Settings, Integrations); In Basic and Simple modes the 17 type filter chips are folded away behind a Fine-tune button; the Money / Fitness / School & Life groups stay one tap away. Advanced and Analyst keep everything visible; No data or setting changes; mobile calendar is unchanged for now Bundles Mobile PWA `v11.6.0`.
- **`v9.5.0`** — Financial Plans now open with a Roadmap card: every plan shows On track, Slightly behind, Behind or Done against its target date, with a plain-language reason (for example projected finish month vs your target); Each plan shows its next step (the next unfinished milestone) and a Coming up list of dated milestones, with overdue ones flagged; works on desktop and mobile, tap a plan to open it; Plans with no target date prompt you to add one; plans that can't finish at the current monthly amount say so. No data or schema changes Bundles Mobile PWA `v11.5.0`.
- **`v9.4.0`** — New Trends page (desktop sidebar, mobile More menu), off by default; turn it on in Settings. Pick which trends to watch from spending, income, steps, sleep, weight, water, mood, energy, workout minutes and effort, running miles and study time; Each card shows the total or average for 7 days, 30 days, 90 days, 1 year or all time, a trending up/down/steady arrow, and the change versus the period before; choose line, bars or a plain number; Only modules you have turned on appear; turning one off hides its trends and never deletes data. Your choices are saved in one setting (trends_config), with a small starter set to begin; Adds a read-only /api/trends/data endpoint that returns only dates and numbers (no notes or descriptions) Bundles Mobile PWA `v11.4.0`.
- **`v9.3.0`** — Logging a workout now has an Effort slider from 1 to 10 with plain labels (easy, moderate, hard, all out) on desktop and mobile; The older low/moderate/high/max intensity is kept in step automatically, so existing lists and charts keep working; effort shows in workout lists; Adds an optional effort column to workouts (additive, backward compatible) Bundles Mobile PWA `v11.3.0`.
- **`v9.2.0`** — Every detector now has a plain-language name and a one-line 'what this looks for', on desktop and mobile (Repeating charges, Possible double charges, Fees & surprises, Sort my spending, Money in & cushion, Reminders from your data); A short intro explains that detectors only look and never change anything on their own; Double charges now show a verdict (probably the same purchase recorded twice, could be two real purchases, or a pending charge that settled) with a side-by-side First/Second table showing date, shop and where each came from; Buttons are clearer: 'Remove the second one' (saves a backup first) and 'They're different, keep both' (remembered) Bundles Mobile PWA `v11.2.0`.
- **`v9.1.0`** — The School Overview now opens with a quick row: current grade average, degree progress, study time this week and open assignments (desktop and mobile), each tappable through to its tab Bundles Mobile PWA `v11.1.0`.
- **`v9.0.0`** — New Study & Labs tab in School on desktop and mobile: a study timer (survives reloads) per class, last-7-days summary with a daily bar strip, and manual time logging; Lab and project logs with date, partners and results; Analyst mode adds study time vs. current grade per class; Schema 34 adds two tables (study sessions and lab logs); included in backups, sync and Lockdown, and a deleted class keeps its logs Bundles Mobile PWA `v11.0.0`.
- **`v8.0.0`** — New Degree tab in School on desktop and mobile: group your degree requirements (math, physics, electives...), add the courses in each, and see credits done, in progress and left; Prerequisite warnings when a class is planned before (or without) its prerequisite, plus a plan-by-term view; Paste-in CSV import and a one-tap sample engineering plan to try it; Schema 33 adds two tables (requirements and plan courses); included in backups, sync and Lockdown Bundles Mobile PWA `v10.0.0`.
- **`v7.1.0`** — Upcoming Exams & Quizzes card on the School Overview (desktop and mobile) with days remaining; A numeric grade on an assignment (like 88 or 45/50) now also lands in that class's Grades, matched to the right category; Importing a syllabus now creates the class's grade categories and weights automatically Bundles Mobile PWA `v9.1.0`.
- **`v7.0.0`** — New Grades tab in School on desktop and mobile: set what each kind of work is worth (homework, exams...), enter scores, and see your current weighted grade and letter per class; 'What do I need?' calculator: tells you the score needed on the next exam or final to finish with the grade you want; One-tap 'typical categories' starter, drop-lowest-scores option, and 'use this as my final grade' to feed GPA; Schema 32 adds two tables (grade categories and scores); they are included in backups, sync and Lockdown, and deleting a class removes its grades Bundles Mobile PWA `v9.0.0`.
- **`v6.13.0`** — New School layout setting: bundle School and Assignments into one app with a tab strip (default in Basic and Simple), or keep them as separate sidebar apps (default in Advanced and Analyst); switch any time with the link at the top of the School pages; Nothing is deleted when you switch layouts; it only changes how the same screens are arranged Bundles Mobile PWA `v8.15.0`.
- **`v6.12.1`** — release.py promote ALPHA Beta and promote Beta main fast-forward both repos, run the checks, then push (never force-pushes) Bundles Mobile PWA `v8.14.1`.
- **`v6.12.0`** — The iPhone Home Screen Widget sheet is now four numbered steps: install Scriptable, pick a look, copy the script, paste it and add the widget; Title, size and slot controls moved into a Customize section (open by default in Advanced and Analyst modes) Bundles Mobile PWA `v8.14.0`.
- **`v6.11.0`** — Tapping one of your own Disc Golf rounds on mobile now shows all round data, not just the scorecard: course info with weather, wind and format, players with aces, birdies, bogeys and OB, the full scorecard with Out/In and +/-, highlights, score breakdown, score-to-par line, GPS map with shots and pins, and shot analytics by disc; Your private round notes stay in the sheet (never shared); Edit and Delete are unchanged; every mode sees all the data; Rounds that only have a total score still open fine, and very old score-only rounds keep the previous simple view Bundles Mobile PWA `v8.13.0`.
- **`v6.10.0`** — New Settings tab 📱 iPhone & Automations on desktop with the same guided goals, one-step-at-a-time wizard, private link and automatic test as mobile; the Sync tab card now links to it; Guide and wizard content now lives in one shared file used by both desktop and the mobile app, so they can't drift apart; Desktop pull now files Health Shortcut data into Wellness (it used to become a note) and dates undated items by the local day they were sent; Wellness daily saves no longer blank the day's notes when a later update arrives without notes Bundles Mobile PWA `v8.12.0`.
- **`v6.9.0`** — Mobile Settings → iPhone Shortcuts & Apple Health is now a guided wizard: pick a goal (Health history, nightly steps, Apple Pay, meds with Siri, workouts, and more), then follow one short step at a time with a progress bar; One private link replaces the token header and the date step: create it with a tap, copy it once, paste it into the Shortcut's URL; the link can only add data, never read it; Built-in Test step watches for your Shortcut's data, confirms it ('We got it: 8,420 steps') and imports it automatically; a sample button checks the link without building a Shortcut; Shortcut data without a date is filed under the local day it was sent (mobile and desktop pull), not the day it was pulled or the UTC day; Status card at the top shows setup and waiting items; the old token list, classic guides and FAQ moved under a technical reference that opens by default in Advanced and Analyst modes; Optional ready-made iCloud Shortcut slots are in place and stay hidden until generic links are added Bundles Mobile PWA `v8.11.0`.
- **`v6.8.0`** — Mobile Home: the Settings tile now opens Settings directly instead of the whole More screen; Mobile More: Settings is its own app tile at the top; the old System & Settings group is gone and Help, Updates and Admin sit in a footer; More search also finds individual settings; Mobile Settings page: a Most used group first, then iPhone & Automations (Shortcuts, widget, bank sync) with plain-language descriptions; Advanced & Developer settings stay tucked away unless Advanced detail is on (still found by search) Bundles Mobile PWA `v8.10.0`.
- **`v6.7.0`** — Clicking a Disc Golf round in the Social feed (yours or a friend's, desktop and mobile) now shows the whole round: course info with layout, weather, wind and format, a per-player breakdown (score, +/-, aces, birdies, pars, bogeys, doubles, OB), the scorecard with Out/In and +/-, round highlights, a score breakdown, a score-to-par line, and shot analytics by disc; Your own rounds in the feed get an Open full round button (desktop) that opens the complete local round with notes and analytics; Sync server: shared round detail now also carries weather, wind, format and per-player OB (older clients and servers still work; private round notes are never shared) Bundles Mobile PWA `v8.9.0`.
- **`v6.6.0`** — Vehicles: new Log Past Service (desktop + mobile): record work from the past (e.g. CVT fluid 15,000 miles ago, oil 3 months ago) and the matching maintenance item resets its next-due from that point; only newer services update an item, so back-filling never makes it look more overdue, and your car's odometer is never lowered; Maintenance forms and Check Off accept 'N months/miles ago'; mobile Done now asks for date and mileage and shows service history; Vehicles is now car-only: the Upkeep & Home tab moved out; Home Upkeep lives in Routines as a Home upkeep tab (standalone page when Routines is off) on desktop and mobile, toggled by the Home Upkeep section; One-time migration moves car-looking upkeep items (car wash, tires, oil...) into vehicle maintenance with a backup and a Put them back button; items that can't be matched to one car stay put Bundles Mobile PWA `v8.8.0`.
- **`v6.5.0`** — Daily Check-In (Wrap-up): Basic/Simple get a guided step-by-step flow with autosave and a done screen; Advanced/Analyst get one page with collapsible sections that remember their state; Check-In sections (mood, energy, sleep, water, steps, weight, shift, reflection) can be switched on/off in Settings or Customize; desktop and mobile now share the same setting; hiding never deletes data; Check-In no longer repeats Plan content (bills, assignments); compact Quick log and a link to Plan instead; fixed doubled minus on transaction amounts; Mobile: guided Check-In stepper for Basic/Simple, new Energy field, sections sync with desktop Bundles Mobile PWA `v8.7.0`.
- **`v6.4.0`** — My Day is rebuilt as the Plan half of one Today experience: mode-aware (Basic = a single what-needs-me list, Simple = non-empty cards, Advanced/Analyst = KPIs, paid-early bills and tomorrow previews), empty sections collapse into one 'all clear' line, and a shared Plan | Wrap-up switch connects it with Daily Check-In; Native Reminders (due today/overdue, snoozed ones excluded) now appear in My Day on desktop and phone, controlled by the Integrations hub; gig earnings due also show on desktop; Speed: Life Hub no longer computes My Day twice and loads ~25% faster; My Day stops writing to the database on every page view (early-payment matching now re-runs only when transactions or subscriptions change); Life Hub's Today card now lists your top due items with a Start Wrap-up button; mobile Today tab uses the same reminder rules and shared styling Bundles Mobile PWA `v8.6.0`.
- **`v6.3.1`** — Desktop notes now save automatically ~1s after you stop typing, and are flushed before switching notes/views or closing the window; a status line shows 'Auto-saved ✓'; Mobile notes save as you type (a new note is created on the first keystroke), and closing the editor any way (Done, ✕, Esc, tapping outside) saves and syncs it; Untitled notes get a default title instead of blocking the save Bundles Mobile PWA `v8.5.1`.
- **`v6.3.0`** — New Settings → Integrations hub (desktop) and More → Integrations (mobile): toggle every cross-module feed per destination, with Show everything / Finance-focused / Minimal presets, plain-English descriptions, 'module off' hints and an Advanced/Analyst source × destination grid; Bank transactions can now appear on the desktop Calendar (on by default, matching mobile; hidden from the Planner) and every Calendar layer is now a real toggle that works on desktop and phone; Calendar setup wizard layers (bills, subscriptions, paydays, transactions, shifts, school, workouts) were dead switches; they now control the Calendar; My Day and Reminders feeds are driven by the same shared catalog; synced to the phone; defaults unchanged; no data is ever deleted when a feed is hidden; release.py now validates the integrations catalog before every release Bundles Mobile PWA `v8.5.0`.
- **`v6.2.0`** — Duplicate reminder lists fixed: same-name lists are merged automatically (with a safety backup first), default lists now use fixed ids so devices can never double them, and sync merges collapse duplicates on both desktop and mobile. Creating a list with an existing name is refused.; Reminders now appear on the Calendar (new Reminders filter chip; toggle cal_show_reminders, on by default).; Desktop Reminders: tidier rows with a ⋯ menu (snooze, change icon, delete with confirmation), edit and delete lists, data-mode aware detail (Basic, Simple, Advanced and Analyst), and a narrow-screen layout that shows your reminders before the sidebar.; Mobile Reminders: filter chips (All, Today, Upcoming, Flagged and per list), overdue highlighting, list labels, and List, Repeat and Flag fields in the editor.; Fixed repeating reminders on mobile never creating the next occurrence; completing an overdue repeating reminder now schedules the next future date on desktop and mobile.; Reminders no longer re-run the bank transfer and loan matchers on every page load (throttled to once per 2 minutes). Bundles Mobile PWA `v8.4.0`.
- **`v6.1.0`** — Schema: the app, diagnostics, vault backups and mobile exports now report the real schema version (v31) instead of a hardcoded v28, so sync no longer shows false 'older schema' warnings.; Charts: y-axis labels gain decimals on narrow ranges so ticks like 22.0k-22.4k no longer all read 22k.; Releases: new release.py bumps both repos, changelogs and READMEs, rebundles the PWA, runs checks and pushes. Versioning is now semver (patch = fixes, minor = features, major = schema/sync changes). Bundles Mobile PWA `v8.3.0`.
- **`v6.0.131`** — Maintenance release: bundled Mobile PWA `v8.2.131` and refreshed `ARCHITECTURE.md`.
- **`v6.0.130`** — New opt-in community flag **`share_dg_round_detail`** (default off, additive migration): feed rounds can carry a validated scorecard + shot GPS + pin map so friends can open them. Bundles Mobile PWA `v8.2.130`.
- **`v6.0.129`** — Bundled Mobile PWA `v8.2.129` (Disc Golf cleanup, easy par fix).
- **`v6.0.128`** — Bundled Mobile PWA `v8.2.128` (Disc Golf rounds filter & live round layout).
- **`v6.0.127`** — Bundled Mobile PWA `v8.2.127` (desktop Settings overhaul).
- **`v6.0.38`** — Bundled Mobile PWA `v8.2.36` (shows all Mobile Disc Golf rounds + **`⚠ Partial`** / **`🚫 Excluded`** filters).
- **`v6.0.37`** — Bundled Mobile PWA `v8.2.35` (honest solo best/avg comparison math across Social Hub, Courses & People).
- **`v6.0.36`** — Safe Social Hub v2 migration (`comm_v2_migrated_defaults`), `my_user_id` in `/community/status`, `share_auto_publish` default ON, and bundled Mobile PWA `v8.2.34`.
- **`v6.0.35`** — Bundled Mobile PWA `v8.2.33` (fixed **Edit Home** drag freezes, stuck ghosts & leaked timers).
- **`v6.0.34`** — **Social Hub v2** backend (`community_follows`, `community_reactions`, `community_comments`, Feed, Leaderboards, shared Bags/Rounds/Runs/Shoes/PRs & 15 new server-enforced privacy columns) + bundled Mobile PWA `v8.2.32`.
- **`v6.0.33`** — Bundled Mobile PWA `v8.2.31` (renamed Disc Golf My Bag `backup` label to **Extras**).
- **`v6.0.32`** — Bundled Mobile PWA `v8.2.30` (fixed Server Admin **Database & Backups** inspector + Mobile **Whitelists**, **Backup Schedule**, and **Community / Starter Courses** toggles).
- **`v6.0.31`** — Bundled Mobile PWA `v8.2.29` (**Subsidized / Unsubsidized** loans, deferred future start dates, and **Balance History Graph & Fixer**).
- **`v6.0.30`** — Added user-scoped `POST /sync/v1/easter-egg/gulp` relay & bundled Mobile PWA `v8.2.28` (strictly opt-in Dev Settings Easter Egg module beside Hunter Tracker).
- **`v6.0.29`** — Bundled Mobile PWA `v8.2.27` (Home/More Apps switching & **Apple-style Folders/Groups**).
- **`v6.0.28`** — Bundled Mobile PWA `v8.2.26` parity (Desktop Home & Global Search Changelog icon + subtitle fix).
- **`v6.0.27`** — Added **Force Restart Mobile Clients** to the main **Mobile PWA Access Control** card and bundled Mobile PWA `v8.2.25`.
- **`v6.0.26`** — Auto-seeds **8 verified starter Disc Golf courses** (Rapid City SD, Sioux Falls/Brandon SD, Casper WY) with real Hole 1 / park GPS pins (ON by default, disablable in Admin Settings) + bundled Mobile PWA `v8.2.24`.
- **`v6.0.25`** — Bundled Mobile PWA `v8.2.23` (adds **`No weight listed`** checkbox below disc Weight input).
- **`v6.0.24`** — Added **`📱 Force Restart Mobile Clients`** in Server Updater (`POST /sync/v1/admin/updates/force-reload-mobile` + `pwa_force_reload_token` in `/sync/v1/health`, zero data loss) and bundled Mobile PWA `v8.2.22`.
- **`v6.0.23`** — Bundled Mobile PWA `v8.2.21` (fixes Disc Golf Courses & Stats pulling another player's score).
- **`v6.0.22`** — Bundled Mobile PWA `v8.2.20` (toggleable, configurable **Home Overview** strip, ON by default).
- **`v6.0.21`** — Bundled Mobile PWA `v8.2.19` (social-style **Community Courses** feed with avatars, stat pills, plain-English buttons, and `More ▾` menu).
- **`v6.0.20`** — Bundled Mobile PWA `v8.2.18` (**theme, mode & layout sync** ON by default unless disabled).
- **`v6.0.19`** — Hidden Windows auto-restart subprocess (`CREATE_NO_WINDOW` + `DEVNULL` stdio) and bundled Mobile PWA `v8.2.17` parity.
- **`v6.0.18`** — Bundled Mobile PWA `v8.2.16` (Home Hub **Edit Mode**: drag-and-drop reorder, red `×` hide badges, **`+ Hidden`** restore, and **`🎨 Personalize`** names/icons/colors).
- **`v6.0.17`** — Bundled Mobile PWA `v8.2.15` (repo-style Shared Server Courses with **Merge Pins**, **Overwrite**, and **Push Overwrite** `replace_all: true`).
- **`v6.0.16`** — Native **macOS** support: `build_macos_dmg.sh` + GitHub Actions CI building Apple Silicon (`arm64`) & Intel (`x64`) `.dmg`/`.zip` apps, Homebrew `python3` detection, writable `Application Support` data dir, Dock icon & `activate` reopen.
- **`v6.0.15`** — Bundled Mobile PWA `v8.2.13` (safe recipient `is_me` matching on incoming social round approvals).
- **`v6.0.14`** — Fixed false-positive sync rate-limit lockouts during Mobile PWA reloads & photo uploads (exempt static `/m/*` GET shell assets from API quota, raise `general_limiter` to `360/min` & `auto_block_strikes` to `25`, make Admin **Clear Rate Limits** reset `_hits` immediately).
- **`v6.0.13`** — Bundled Mobile PWA `v8.2.11` (Social **Approve All / Decline All** + **Running Social** pending approvals + opt-in **Auto-Approve Incoming Matches**, off by default).
- **`v6.0.12`** — Bundled Mobile PWA `v8.2.10` (opt-in Disc Golf Flight Path & Range Helper, off by default, Turn → Fade arc + range + throw style mirroring + stability override).
- **`v6.0.11`** — Bundled Mobile PWA `v8.2.9` (Schema `v31`, optional/blank Disc Golf flight numbers & weight).
- **`v6.0.10`** — Bundled Mobile PWA `v8.2.8` (fixes negative number entry on iOS/Mobile for Disc Golf Turn/Fade/Stability, Account Balance, and Starting Checking with `±` toggle buttons).
- **`v6.0.9`** — Bundled Mobile PWA `v8.2.7` (universal typo-tolerant in-page search bars across Disc Golf My Bag/Rounds/Courses/People, Running, Accounts, Bills, Goals, Meds, School, Work, Vehicles, etc.).
- **`v6.0.8`** — Bundled Mobile PWA `v8.2.6` (ranked typo-tolerant search across Settings & More, `Simple / Basic / Advanced / Analyst` mode search entry + always-visible selector in Module Presets).
- **`v6.0.7`** — Fixed Mobile PWA infinite update loop (`no-store` for `index.html`/`sw.js`/`pwa_version.json`, bundled `PWA_VERSION = "8.2.5"`, SW unregister + cache-bust reload).
- **`v6.0.6`** — Bundles **Mobile PWA `v8.2.4`**: fixed Mobile Live Round Tee & Pin GPS saving (`markDirty` fix, tee `localStorage` fallback, hole-index capture & coarse GPS retry).
- **`v6.0.5`** — Bundles **Mobile PWA `v8.2.3`**: consistent **`E`** (Even) formatting everywhere and separated **18-hole** vs **9-hole / non-18** stats & filters.
- **`v6.0.4`** — Bundles **Mobile PWA `v8.2.2`**: separated **Members & Compare**, **My Privacy Settings** (own account only), **Link Imported Players**, and admin-only **Server Admin** button.
- **`v6.0.3`** — Bundles **Mobile PWA `v8.2.1`**: fuzzy canonical/alias social linking across imported, existing & scramble rounds with 1-click **Bulk Link & Send**.
- **`v6.0.2`** — Bundles **Mobile PWA `v8.2.0`** (Schema `v30`): Disc Golf Scramble / Doubles mode, UDisc `Player + Player` auto-detection/backfill, Team Builder, Drive/Approach/Putt attribution, partner synergy & solo PB separation.
- **`v6.0.1`** — Bundles **Mobile PWA `v8.1.0`** (Schema `v29`): advanced medication dose changes, titration/taper ramps, maintenance holds, upcoming 14d banner, and history (`93` core tables).
- **`v6.0.0`** — Major security, E2EE & efficiency audit release: pre-auth large-body guard, proxy verb fix, `can_sync`/`can_backup` enforcement, TOTP replay/race fixes, Web Push ownership check, strict HTML sanitizer, `29` SQLite tables, Electron `v6.0.0`, and bundled Mobile PWA **`v8.0.0`**.
- **`v5.7.15`** — **Privacy & Sign-Up Visibility** section header in Admin Console and bundled Mobile PWA **`v7.10.7`** (dedicated Privacy section & Privacy Center).
- **`v5.7.14`** — Distinct sky-blue server-rack icon suite (`electron/icon.*`, `web/server-icon.svg`) & bundled Mobile PWA **`v7.10.6`** (dynamic icons & Theme Sync).
- **`v5.7.12`–`v5.7.13`** — Built-in **Bug Reports** tab & API (disabled by default; sends admin push alert on submission) & bundled Mobile PWA **`v7.10.4`–`v7.10.5`**.
- **`v5.7.11`** — Closed-app push scheduler 5-min grace window, `/m/#tab=...` routing & retry logic; bundled Mobile PWA **`v7.10.3`**.
- **`v5.7.1`–`v5.7.10`** — Opt-in **Member Profiles & Compare API** (`/sync/v1/community/*`), polished **Simple/Advanced Server Updater**, and bundled Mobile PWA **`v7.9.4`–`v7.10.2`**.
- **`v4.10.0`** — Bundled Mobile PWA **`v6.10.0`** (overhauled Settings with always-visible **Advanced & More Settings** hub & non-destructive **Redo Interface Setup** wizard).
- **`v4.9.1`** — Bundled Mobile PWA **`v6.9.1`** (fixed `applyTheme()` Temporal Dead Zone startup hang).
- **`v4.9.0`** — Bundled Mobile PWA **`v6.9.0`** (reworked Household & Shared hub: Solo / Local / Online / Both, member edit/delete, Decline on linked account requests).
- **`v4.8.0`** — Bundled Mobile PWA **`v6.8.0`** (**My Data & Storage** page for all users) + Windows Git path discovery, `winget` **Auto-Install Git (Windows)** button (`POST /sync/v1/admin/updates/install-git`), and setup guide.
- **`v4.7.0`** — Bundled Mobile PWA **`v6.7.0`** (per-theme Light/Dark toggles + **Windows 11 / 10 / 8 / 7 / Vista / XP / 98** themes).
- **`v4.6.0`** — Bundled Mobile PWA **`v6.6.0`** (Vault Online Account key linking + 4+ char PINs w/ warning).
- **`v4.5.0`** — Bundled Mobile PWA **`v6.5.0`** (Disc Golf Live Round Mode + optional Dev GPS).
- **`v4.1.0`–`v4.4.0`** — **Plaid Free Tier** per-user relay (`PLAID_ALLOW_USER_KEYS`, `can_shared_plaid`, `/trial-plan` guides), Variable Bills, Draft Auto-Save, Smart Forms, Dev Mobile Mail toggle.
- **`v3.0.0`–`v3.7.0`** — Two-Mode E2EE Auth, TOTP/Email OTP 2FA, Mobile Mail Relay, multi-branch updater, remote admin controls & Gig Work/Notifications PWA bundles.

---
---

# Deep Developer Guide

> Technical architecture, security model, API map, CSP rules, environment variables, testing, and packaging notes.

## Architecture & Module Layout

```text
sync_server/
  __init__.py
  app.py          # ThreadingHTTPServer, CSP headers, auth/RBAC, /sync/v1/* API, / & /m/ serving
  db.py           # Isolated SQLite WAL store, SERVER_VERSION, password/token hashing, analytics
  updater.py      # Multi-branch Git / Cloud ZIP / local ZIP updater + Windows Git detect & winget install
  plaid_proxy.py  # Stateless Plaid Free Tier relay (per-user headers default ON, shared host OFF)
  mail_proxy.py   # Optional stateless TLS-only SSRF-protected IMAP/SMTP relay for /m/
  mailer.py       # Optional pure-stdlib SMTP sender (gracefully disabled when unset)
  totp.py         # Pure-stdlib RFC 6238 TOTP, Encrypt-then-MAC sealing & QR SVG generator
  changelog.py    # Structured release history served via GET /sync/v1/changelog
web/
  index.html      # Zero-inline-style Web Console (Account, Admin, Database, Security, Changelog)
  styles.css      # Strictly self-hosted CSS (CSP style-src 'self')
  app.js          # Zero-dependency console client
pwa/              # Bundled output of Finance_manager/package_pwa.py (served at /m/)
package_clean.py  # Builds lifeledger-server-portable.zip (excludes data/, *.db, .env)
```

## Security & CSP Rules

- **Authentication & Isolation:** Salted `PBKDF2-SHA256` with constant-time `hmac.compare_digest`; session tokens stored as `SHA-256` digests. Every user blob/backup/keystore/device route scopes strictly by authenticated `user_id`. Admin routes require `role == "admin"` and never return ciphertext or keys.
- **Optimistic Concurrency:** `POST /sync/v1/blobs` enforces `base_rev == latest_rev` (`409 Conflict` on mismatch).
- **Strict Content Security Policy:**
  - **Admin Console (`/`):** `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'` (**0 inline `style=` attributes**).
  - **Mobile PWA (`/m/`):** allows `'unsafe-inline'` for theme CSS vars, `img-src 'self' data: https:;` for opt-in remote HTML email images inside sandboxed iframes, plus `worker-src 'self'; manifest-src 'self'`.
- **Path & Header Safety:** `_serve_pwa()` runs `unquote()` and blocks `\x00`, `..`, `\\`, dotfiles, and sensitive extensions (`.db`, `.env`, `.py`, `.sh`, `.bat`, `.log`). Emits `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `CORP`/`COOP: same-origin`, and conditional `HSTS` behind `SYNC_TRUST_PROXY=1`.

## API Endpoint Map

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/sync/v1/health` | Public | Server version, E2EE flags, quotas, `pwa_version`, `mobile_blocked`, `mail_proxy_enabled` |
| `GET` | `/sync/v1/changelog` | Public | Server release changelog JSON |
| `GET` | `/sync/v1/auth/params` | Public | Mode A salt/iters lookup (anti-enumeration safe) |
| `GET` | `/sync/v1/auth/capabilities` | Public | SMTP & public registration capability flags |
| `POST` | `/sync/v1/auth/register`, `/login`, `/logout` | Public / User | Account creation, sign-in (`keep_signed_in` 90d), sign-out |
| `POST` | `/sync/v1/auth/2fa/verify`, `/send-email-otp` | Pending Token | Complete 2FA login (TOTP / Email OTP / Backup Code) |
| `POST` | `/sync/v1/auth/password-reset/request`, `/confirm` | Public | Single-use 15m email password reset |
| `GET` | `/sync/v1/me` | User | Identity, role, auth_mode, latest rev, storage used/quota |
| `GET`/`POST` | `/sync/v1/me/2fa/*`, `/auth-mode`, `/recovery-update-auth`, `/delete` | User | Manage 2FA, switch Mode A↔B, rotate recovery-wrapped auth, delete account |
| `GET`/`PUT` | `/sync/v1/keystore` | User | Wrapped DEK envelopes (`by_passkey`, `by_recovery`) |
| `GET`/`POST` | `/sync/v1/blobs`, `/latest`, `/{rev}` | User | Opaque AES-256-GCM snapshot blobs (optimistic locking) |
| `GET`/`POST`/`DELETE` | `/sync/v1/backups`, `/{id}` | User | Encrypted cloud backups |
| `GET`/`POST` | `/sync/v1/devices`, `/{id}/revoke` | User | List/revoke active sessions |
| `GET`/`POST` | `/sync/v1/links`, `/request`, `/{id}/accept\|reject\|revoke`, `/blobs` | User | E2EE Linked Online Accounts relay |
| `GET` | `/sync/v1/notifications` | User | Server broadcasts & security alerts for user |
| `GET`/`POST`/`PUT`/`DELETE` | `/sync/v1/admin/*` | Admin | Overview, users, roles/perms, bans, IP bans, quotas, DB stats, backups, notifications, security logs, `audit` (`toggle`/`clear`), `bug-reports`, `push-limits`, `mail-proxy`, `plaid-proxy`, `mobile-access`, `updates/*` |
| `GET`/`PUT` | `/sync/v1/community/*` | User (opt-in) | Server-gated opt-in Member Profiles & Compare (non-financial stats only) |
| `GET`/`POST` | `/sync/v1/bug-reports` | User (opt-in) | Personal bug reports (disabled by default; notifies admins on submit) |
| `*` | `/api/mail-proxy/*` | User (opt-in) | Stateless TLS-only SSRF-protected IMAP/SMTP relay |
| `*` | `/api/plaid-proxy/*` | User (opt-in) | Stateless Plaid Free Tier relay (per-user keys or permitted shared host key) |
| `*` | `/api/teller-proxy/*` | User (legacy) | Deprecated stateless mTLS Teller.io relay |

## Environment Variables (`config.example.env`)

- **Core:** `SYNC_HOST`, `SYNC_PORT`, `SYNC_SERVER_DATA_DIR`, `SYNC_QUOTA_MB`, `SYNC_MAX_REVISIONS`, `SYNC_NO_AUTO_FIRST_ADMIN`, `SYNC_TRUST_PROXY`, `SYNC_CORS_ORIGINS`.
- **SMTP (optional):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_USE_SSL`, `SYNC_PUBLIC_BASE_URL`.
- **Mobile Mail Relay (optional):** `MAIL_PROXY_ENABLED`, `MAIL_PROXY_REQUIRE_AUTH` *(overridable live via Admin Dashboard)*.
- **Plaid Free Tier Relay (optional):** `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`, `PLAID_REQUIRE_AUTH`, `PLAID_ALLOW_USER_KEYS` *(default `1`)*, `PLAID_SHARE_HOST_GLOBALLY` *(default `0`)* — overridable live via Admin Dashboard + per-user `can_shared_plaid` permission.
- **Teller.io Proxy (deprecated/legacy):** `TELLER_APP_ID`, `TELLER_ENV`, `TELLER_CERT_PATH`, `TELLER_KEY_PATH`, `TELLER_PROXY_REQUIRE_AUTH`.

## Local Development, Testing & Packaging

**Never test against production `data/` or `.env`!**

```bash
# Run isolated server instance
SYNC_SERVER_DATA_DIR=/tmp/ll_srv_dev python3 -m sync_server.app --host 127.0.0.1 --port 8751

# Syntax check
python3 -m py_compile sync_server/*.py
node --check web/app.js

# Re-bundle Mobile PWA from companion repo
python3 /path/to/Finance_manager/package_pwa.py

# Build clean shareable package (excludes data/, *.db, .env)
python3 package_clean.py
```
