# Changelog

A condensed history of the LifeLedger Sync Server, grouped by milestone. The complete per-release notes live in `sync_server/changelog.py` and are served at `GET /sync/v1/changelog`.

Each server release bundles the matching Mobile PWA from the [desktop app repo](https://github.com/dylabp/Finance_manager) (server `X.Y.Z` pairs with app `X+2.Y.Z`), so most entries below mirror the app's [CHANGELOG](https://github.com/dylabp/Finance_manager/blob/main/CHANGELOG.md). Server-side changes are called out separately.

## 11.8.x — Settings for every screen size (2026-12-30)

### Added
- Mobile PWA: Settings in six sections, new gathered pages, and a "Set up on your computer" list.

### Changed
- Phone controls are at least 44px tall. The Personal Hub no longer ships with a preset website.

### Fixed
- Phone Global Search settings and Bug Reporter pages that failed to load.

## 11.7.0 — Private plugins

### Added
- Optional private-plugin loader (`sync_server/plugins.py`, off by default), the server twin of the desktop loader. Plugins live outside the repo, so updates never touch them.

## 11.6.x — AI Assistant

### Added
- Bundles the phone settings and Setup Hub entries for the desktop AI Assistant (streaming chat, read-only data tools, per-area privacy switches, scheduled automations). The server itself never sees AI traffic.

## 11.5.x — Global Search

### Added
- Phone Global Search with the same ranking and category tabs as the desktop, plus a search settings page.

## 11.4.0 — Reminders quick add

### Added
- Quick-add bar, per-reminder alerts and School assignments inside Reminders, on the phone.

## 11.3.x — Bank connections and Repair

### Added
- Settings › Repair page, "Mark paid" for cards and loans, and Keep / Disconnect labels on bank connections.
- Apple Card statement import that confirms Wallet taps instead of duplicating them.

## 11.2.x — Setup Hub and Plaid fixes

### Added
- Setup Hub on the phone and a "Finish setup" reminder.
- Metrics & Trends as one app with Trends and Money tabs.

### Fixed
- Re-linking a bank no longer duplicates accounts, and investment-only banks sync cleanly.
- Spending Breakdown no longer counts brokerage buys, sells and rebalances.

## 11.1.x — Notifications and sync safety

### Changed
- Notifications overhaul: one read state, device-aware pushes, DST-safe pings.

### Fixed
- Unsynced phone edits are never replaced by a pull.

## 10.20–11.0 — One app per area

### Added
- Shortcuts for sleep, weight and runs, cash-advance detection, and Smart Detector automations.
- Shopping List smart pricing, optional and off by default.

### Changed
- Phone apps consolidated the same way as the desktop (Investments, Transactions & Bills, Health, Running, School, Vehicles, Work & Gigs, Reminders & Tasks).
- Automatic GitHub releases and a real Windows installer; the release pipeline stopped building macOS app assets for the desktop app (the server still ships dmg/zip).

### Fixed
- Deletes now stick across devices, including deleting your only items.

## 10.0–10.19 — Social, Mail and duplicates

### Added
- Social is opt-out and automatic, with kudos, comments, friends' rounds and Collab Rooms (`dg-rooms`).
- Phone Mail reader and composer through the optional mail relay.
- Duplicate Merge with Undo.

## 6.x–9.x — Server growth

### Added
- School Manager sync, iPhone Shortcuts setup, Integrations hub, Reminders revamp.
- Admin Console security and traffic monitor, server audit log (on by default), opt-in member profiles and Compare.
- Plaid Free Trial relay replacing the discontinued Teller.io API (Teller kept as legacy).

### Changed
- Full security hardening and a data-safety audit (8.0).

## 1.x–5.x — Foundations (2026-12-18 to 2026-12-25)

### Added
- Zero-knowledge encrypted sync: opaque blobs, wrapped keys, optimistic concurrency, and Mode A / Mode B authentication.
- Admin Console with approval-gated sign-up, quotas, 2FA (TOTP and email OTP) and password reset.
- Multi-branch updater with pre-update backups, the bundled Mobile PWA at `/m/`, and Docker, Windows and Linux packaging.
