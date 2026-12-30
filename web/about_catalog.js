/* LifeLedger — Complete About Hub & Full Feature Catalog (Zero Dependencies)
 *
 * Shared across Desktop, Mobile PWA, and Sync Server Admin Console.
 * Uses class names ONLY (zero inline style= attributes) so Server CSP stays strict.
 */
(function (root) {
  "use strict";

  const FEATURE_SECTIONS = [
    {
      id: "finances",
      icon: "💰",
      title: "Core Finances, Budgeting & Banking",
      wizardId: "finance",
      items: [
        ["Accounts & Net Worth", "Checking, savings, cash, credit cards, loans, brokerage, retirement (401k/IRA/Roth), and custom assets with full net-worth history."],
        ["Transactions Ledger", "Manual entry, split categories, merchant search, pending vs. posted status, conditional fields (basic vs. full developer fields), and draft autosave."],
        ["Variable Bills & Auto-Average", "Mark utility/electric bills as variable; displays rolling average of prior actual payments and asks exact amount when marking paid."],
        ["Recurring Bills & Subscriptions", "Monthly/annual/custom renewal tracking, due-date alerts, utilization view, and Pay-in-4 installment support."],
        ["Budgets, Goals & Cash Flow", "Category budgets, savings/debt goals linked to real accounts, income vs. expense summaries, and analyst forecasting charts."],
        ["Paystubs, Taxes & Debt", "W-2/1099 paystubs, withholdings, IRS mileage estimates, debt payoff view, and student loan linking."],
        ["Investments & Holdings", "Stock/ETF/IRA/401k positions, shares, average cost basis, drop-in existing balances, and contribution logging."],
        ["Merchant Rules & Auto-Categorization", "Keyword/regex rules engine to categorize transactions automatically during imports and sync."],
        ["CSV / OFX / QFX / JSON Importers", "Flexible bank statement imports with column mapping, Chase/Amex/Fidelity/Vanguard/Apple Card support, and duplicate detection."],
        ["Cross-Account Transfer & CC Matching", "Automatically pairs opposite-sign transfers and credit card payments within ±4 days so totals are never double-counted, with 1-click link/unlink."],
        ["Immutable & Protected Records", "Lock manually edited account balances (balance_locked) or transactions (manual_override) so bank syncs and imports never overwrite your fixes."],
        ["Automatic Bank Sync (Plaid)", "Personal/Sandbox Plaid keys directly on client or server-assisted mode with configurable refresh intervals, sync-on-launch, and legacy Teller deprecation."],
        ["Credit (tab of Accounts & Debts)", "Log your Experian, Equifax and TransUnion scores yourself and see them over time next to live utilization from your credit card accounts. Scores are never estimated; no credit bureau access is needed."],
      ],
    },
    {
      id: "life",
      icon: "📋",
      title: "Everyday Life, Work, School & Household",
      wizardId: "checkin",
      items: [
        ["Daily Check-In Hub", "One-stop daily tab combining sleep, mood, energy, medications due today, shifts, bills, assignments, and workouts."],
        ["Customizable Check-In Schedules", "Morning (last night's sleep), Lunch, Evening, or split Morning + Evening check-ins with tailored reminders."],
        ["Calendar, Reminders & Tasks", "Full calendar view on Desktop & Mobile, due-date reminders, and recurring routines with habit streaks (Routines is a tab inside Reminders & Tasks)."],
        ["Shopping List (Simple & Budgeted)", "Fast checklist mode (no prices) or budgeted mode with an estimated trip total. It never touches your accounts or transactions."],
        ["Notes", "Folders, tags, search, and account linking for everyday notes."],
        ["Multi-Platform Gig Tracker", "Walmart Spark preset plus DoorDash, Instacart, Uber/Uber Eats, Lyft, Grubhub, Amazon Flex, Shipt, Stride, or custom platforms."],
        ["Flexible Gig Cadence & Mileage", "Log miles/pay daily, every Sunday, weekends, or custom days with odometer tracking and IRS deduction math."],
        ["Work & Shifts", "Shift schedule, hourly rates, overtime, PTO/time-off tracking, and per-person assignment."],
        ["School & Assignments", "Courses, semesters, automatic GPA calculator, assignment due dates inside Check-In, and student loan/aid sync."],
        ["Household & Joint Accounts", "4 modes: Solo (Off), Local second household member, Link a separate online account on the same server, or Both — with per-person assignment and full vs. share split wording."],
      ],
    },
    {
      id: "health",
      icon: "🏃",
      title: "Health, Wellness, Fitness & Hobbies",
      wizardId: "medications",
      items: [
        ["Medications (Twice-Daily & Due Today)", "Morning/Evening/custom dose slots, exact dose-time reminders, and automatic Check-In integration showing only meds due today."],
        ["Sleep & Vitals", "Sleep hours/quality, weight, resting heart rate, steps, and Apple Health-style wellness breakdown."],
        ["Workouts & Running Log", "Track strength/gym workouts (in Health & Wellness) and runs (its own Running app under Sports & Activities) in miles or kilometers, with CSV import (Garmin/Stride)."],
        ["Disc Golf Suite", "Disc bag & flight numbers, courses & rotating holes, player stats, UDisc CSV import, Mobile Live Round Scorecard, and optional GPS distance-to-basket (Dev)."],
        ["Personal Hub & World Maps", "Optional embedded access to your custom domain (e.g. hub.pizzahouse.games, map.pizzahouse.games) directly from Desktop."],
        ["Anger / Hunter Tracker (Dev)", "Optional specialized behavior/mood tracker tab when enabled."],
      ],
    },
    {
      id: "mail",
      icon: "✉",
      title: "Zero-Storage Mail Client (Desktop & Mobile)",
      wizardId: "mail",
      items: [
        ["Unified IMAP/SMTP Inbox", "Multiple email accounts with color badges, folders, search, unread filter, compose, reply, and signatures."],
        ["Provider Presets & App Password Guides", "Gmail, iCloud, Outlook/M365, Yahoo, Proton Bridge, Fastmail, Zoho, and custom TLS servers with built-in step-by-step App Password guides."],
        ["Zero-Storage Privacy Relay", "Desktop connects directly; Mobile routes through your Server's SSRF-protected TLS-only Mail Relay (toggleable in Server Admin, zero disk logging)."],
        ["Local Offline Mail Cache", "Optional per-device cache so mail loads instantly without re-fetching every time (never uploaded to sync server)."],
        ["Remote HTML Image Toggle", "Block tracking pixels by default or enable auto-load images per device so HTML emails look right."],
        ["Unified Key Linking & Local Save", "Link Mail App Passwords to your Online Account key (zero extra password when signed in), use a separate passphrase, or save a non-extractable local key offline."],
      ],
    },
    {
      id: "security",
      icon: "🔐",
      title: "Security, Vaults, Encryption & Recovery",
      wizardId: "vault",
      items: [
        ["End-to-End Encryption (E2EE)", "AES-256-GCM + PBKDF2-SHA256 + HKDF domain separation. The Sync Server never receives plaintext passwords, master passkeys, or decrypted data."],
        ["Safe & Documents Vault", "Encrypted private notes, warranties, policies, expiration alerts, and encrypted file attachments."],
        ["Password Bank & OS Integration", "Encrypted logins, generator, strength scoring, CSV import/export compatible with iOS, Linux, and Windows password managers, plus optional 4+ digit PIN with honest offline warning."],
        ["Lockdown Ledger", "Hide/encrypt selected financial/personal scopes behind a quick lock with blur support and auto-unlock when linked to your Online Account key."],
        ["Offline Local Key Saving", "Every encrypted feature (Mail, Vault, Lockdown, Sync) supports non-extractable Web Crypto CryptoKey handles in IndexedDB — works offline even with NO sync account."],
        ["Single-Password vs. Two-Password Mode", "Choose Mode A (one password derives auth_hash + vault_key via HKDF) or Mode B (separate login password + Master Passkey), switchable anytime."],
        ["32-Char Recovery Key & Email Reset", "Client-side DEK recovery wrap, optional SMTP forgot-password flow, and clear warnings explaining what email reset does and does not decrypt."],
        ["Two-Factor Authentication (2FA)", "RFC 6238 Authenticator App (TOTP + QR), rate-limited Email OTP, and 8 single-use hashed backup codes."],
        ["Forgotten Passkey Archive & Account Deletion", "Move forgotten encrypted vaults safely into data/forgotten_vaults/ to start fresh without losing your account, plus multi-hurdle local/server account wipe."],
        ["Biometric Lock (Scoped)", "Protect the whole app or only specific sensitive features (Vault, Exports, Analytics, Security) on supported devices."],
      ],
    },
    {
      id: "sync",
      icon: "🔄",
      title: "Quiet Smart Sync, Data & Backups",
      wizardId: "sync",
      items: [
        ["Quiet Smart Row-Level Auto-Merge", "Combines additions from both devices silently, resolves minor edits automatically, and only prompts on ambiguous encrypted password/vault secret clashes."],
        ["Automatic Pre-Merge Backups", "Encrypted IndexedDB pre-merge backups on Mobile (zero plaintext) and automatic pre-sync SQLite backups in data/backups/ on Desktop."],
        ["Sync Change Log", "View every auto-merge, overridden field diff (secrets redacted), backup filename, and export pre-merge backups anytime."],
        ["My Data & Storage Hub", "Available to ALL users (even non-admins): exact row/byte breakdown by category and table, cache locations, backup history, and cloud quota."],
        ["Offline JSON Backups & Reminders", "One-tap offline JSON export with gentle reminders when un-synced or running browser-only on mobile."],
        ["3-Branch Auto-Updater", "Checks main/master, Beta, and ALPHA channels (every 10 minutes, disablable) with update pop-up controls and Windows winget Git CLI auto-install."],
      ],
    },
    {
      id: "custom",
      icon: "🎨",
      title: "Customization, Accessibility & Setup Wizards",
      wizardId: "appearance",
      items: [
        ["Multi-Step Guided Setup Studio", "Full 6-step interactive introduction (Goals → Region & Units → Global Look → Reminders → Per-Section Layouts/Colors → Review) plus 15 independent multi-step per-feature wizards with live mini previews."],
        ["Per-Section Layouts, Densities & Colors", "Independently set Airy Cards, Compact List, Data Grid, or Focus Mode, Cozy/Standard/Compact density, and custom accent color per section (plus sidebar tinting on Desktop)."],
        ["Regional, Locale & Unit Settings", "1-click country presets (US, CA, UK, EU, AU, JP) plus currency symbol/placement, number format, date/time format (12h/24h), week start, mi/km, lb/kg, °F/°C, and timezone."],
        ["Mobile Updates & Version Status", "Compare installed PWA against Sync Server & GitHub (main/Beta/ALPHA), safe Refresh App Shell without losing data, recent server changelog, and honest PWA rollback note."],
        ["Redo Interface Setup Wizard", "Non-destructively switch layout, depth, theme, and modules without touching your saved records."],
        ["4 Depth Levels & 5 Focus Levels", "Simple / Basic / Advanced / Analyst data density, plus Focus Levels 1 (Silent) through 5 (High Focus) controlling notification frequency."],
        ["Per-Theme Light/Dark Polarity", "Light and Dark variants for every theme including Robinhood, Obsidian, Catppuccin, Tokyo Night, Dracula, Gruvbox, Apple, Vista, and Windows 11/10/8/7/XP/98."],
        ["Custom Theme, Layout & Menu Editor", "Customize colors, border radius, blur, fonts, button shapes, sidebar ordering, custom CSS, and 1–8 Mobile bottom navigation tabs."],
        ["Master Feature Switches", "Completely hide unused modules (Sync, Lockdown, Mail, Vault, Joint, Disc Golf, Running, Gig, Dev Mode) so the app stays uncluttered."],
        ["Mobile Notifications & iOS Alarms", "ON by default with live iOS diagnostics, Service Worker delivery, tap-to-open deep-linking, Notification Center Inbox, and offline .ics iPhone Alarms."],
        ["Active Risk Warnings", "Red risk summary at the bottom of Settings clearly calling out any enabled feature that introduces privacy, storage, or security trade-offs."],
        ["Built-In Help & Sample Data Packs", "CSV export guides, Email App Password guides, Plaid setup guides, and optional sample packs pulled on demand in Developer Mode."],
      ],
    },
    {
      id: "server",
      icon: "🖥",
      title: "Sync Server & Admin Console",
      items: [
        ["Zero-Knowledge Blob Relay", "Stores encrypted snapshots, revision history, attachments, and encrypted backups (configurable retention & quotas) with zero access to plaintext data."],
        ["Public Signup & Max Users", "Public registration is OFF by default; admins can toggle it and enforce a max user cap."],
        ["Per-User Permissions & Moderation", "Role management (admin/user), per-user quotas, ban/IP ban controls, session revocation, and multi-hurdle account deletion."],
        ["Server Security Dashboard", "Live request logs, abnormal activity detection, rate limiting, DDoS/SSRF/CSP protections (0 inline styles), and customizable admin mobile alerts."],
        ["Database Visuals & Auto-Backups", "Charts & storage analytics inside the Admin Console plus configurable automated SQLite database backups."],
        ["Live Server Feature Toggles", "Toggle Mobile App Server Access, Mobile Mail Relay, Bank Sync, and SMTP status directly from the Admin Console without restarting."],
        ["Built-In Server Changelog & Mobile Admin Updates", "View server/PWA history directly in-app and update the server from mobile when signed in as admin."],
        ["Dedicated Privacy Center & Toggleable Audit Log", "Top-level Privacy section across Desktop & Mobile consolidating visibility, masking, tracking pixels, local cache, telemetry, unencrypted push warnings, and metadata-only Server Audit Log toggle (ON by default)."],
        ["Personal Bug Reporter (Off by Default)", "Optional personal issue log across Desktop, Mobile, and Server with Basic/Advanced modes, 4 telemetry levels, optional corner button, and admin push alerts on new submissions."],
        ["Widgets, Global Search, Autostart & Dynamic Icons", "Desktop Settings → Widgets tab (4 KDE Plasma 6 widgets incl. Bottom Bar Strip + Windows Rainmeter skins), toggleable Global Search (Ctrl+K across 22 tables), 3-mode Autostart (Off / Background / Full App), dynamic theme-synced icons (12 presets + custom upload, distinct server-rack icon), and opt-in Theme Sync."],
        ["Bundled Mobile PWA (/m/)", "Root console serves the admin web app while /m/ serves the installable iPhone/Android PWA from a single zero-dependency server process."],
      ],
    },
  ];

  const DISCLAIMERS = [
    ["Zero-Knowledge & Local-First", "LifeLedger uses pure Python stdlib + SQLite + vanilla JS/CSS with zero external runtime dependencies. Your data stays on your device unless you explicitly opt in to Cloud Sync."],
    ["No Warranty / Personal Project", "LifeLedger is built and tested for personal use and small self-hosted setups. Always keep independent offline backups before major updates or changes."],
    ["iOS Closed-App Notifications", "Apple iOS freezes web-app JS timers when a PWA is fully closed. Use the built-in .ics iPhone Alarms export for guaranteed offline Lock Screen & Watch alerts."],
    ["Browser Storage Risk (Mobile-Only)", "Running in a browser tab without Add to Home Screen allows Safari/browsers to evict local cache. Install to Home Screen and export periodic offline JSON backups."],
    ["Non-Extractable Device Keys", "When 'Remember key' is enabled on any device, only an opaque non-extractable Web Crypto CryptoKey handle is stored in IndexedDB — never your raw passphrase. Anyone with unlocked access to that device can open LifeLedger until you lock/forget the key."],
    ["External Server & Mail Relay Metadata", "Even though synced blobs are always AES-256-GCM encrypted, a sync server still sees account metadata (username, IP, timestamps, blob size). Mobile Mail Relay holds TLS IMAP/SMTP traffic strictly in RAM during requests and never logs or writes messages to disk."],
  ];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function renderAboutHtml({
    variant = "desktop", // "desktop" | "mobile" | "server"
    appVersion = "",
    serverVersion = "",
    pwaVersion = "",
    schemaVersion = "30",
    tableCount = "93",
    search = "",
    getWizardDone = null,
  } = {}) {
    const q = String(search || "").trim().toLowerCase();
    const filtered = FEATURE_SECTIONS.map((sec) => ({
      ...sec,
      items: sec.items.filter(([t, d]) => !q || sec.title.toLowerCase().includes(q) || t.toLowerCase().includes(q) || d.toLowerCase().includes(q)),
    })).filter((sec) => sec.items.length > 0);
    const totalFeatures = FEATURE_SECTIONS.reduce((n, s) => n + s.items.length, 0);

    const metaCards = variant === "server" ? [
      ["Server Version", serverVersion ? `v${serverVersion}` : "—"],
      ["Bundled Mobile PWA", pwaVersion ? `v${pwaVersion}` : "—"],
      ["Client Repo", "Finance_manager"],
      ["Stack", "Python stdlib + SQLite"],
    ] : [
      ["App / PWA Version", appVersion ? `v${appVersion}` : (pwaVersion ? `v${pwaVersion}` : "—")],
      ["Companion Server", serverVersion ? `v${serverVersion}` : "Life_Ledger_Server"],
      ["Database Schema", `v${schemaVersion} (${tableCount} tables)`],
      ["Stack", "Zero-Dep Python + JS"],
    ];

    if (variant === "server") {
      return `
        <div class="about-hub">
          <div class="card about-hero">
            <h3>About LifeLedger &amp; Sync Server <span class="badge badge-blue">${esc(serverVersion ? `v${serverVersion}` : "")}</span></h3>
            <p class="muted small">Complete reference of every feature, privacy guarantee, security control, and companion app module across the entire LifeLedger ecosystem (${totalFeatures} documented features).</p>
            <div class="about-meta-grid">
              ${metaCards.map(([k, v]) => `<div class="about-meta-item"><span class="muted small">${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}
            </div>
            <div class="about-links-row">
              <a class="btn btn-sm btn-ghost" href="https://github.com/dylabp/Finance_manager" target="_blank" rel="noopener">Finance_manager (GitHub)</a>
              <a class="btn btn-sm btn-ghost" href="https://github.com/dylabp/Life_Ledger_Server" target="_blank" rel="noopener">Life_Ledger_Server (GitHub)</a>
              <a class="btn btn-sm btn-primary" href="/m/">Open Mobile App (/m/)</a>
            </div>
            <input type="search" id="srv-about-search" class="about-search" placeholder="Search all ${totalFeatures} features…" value="${esc(search)}" autocomplete="off" />
          </div>
          ${filtered.map((sec) => `
            <div class="card about-sec">
              <h4>${esc(sec.icon)} ${esc(sec.title)} <span class="badge badge-neutral">${sec.items.length}</span></h4>
              <div class="about-feat-list">
                ${sec.items.map(([t, d]) => `<div class="about-feat-row"><strong>${esc(t)}</strong><div class="muted small">${esc(d)}</div></div>`).join("")}
              </div>
            </div>
          `).join("") || `<div class="card"><div class="muted small">No features matched your search.</div></div>`}
          <div class="card about-sec">
            <h4>⚠ Privacy, Security &amp; Testing Disclaimers</h4>
            <div class="about-feat-list">
              ${DISCLAIMERS.map(([t, d]) => `<div class="about-feat-row"><strong>${esc(t)}</strong><div class="muted small">${esc(d)}</div></div>`).join("")}
            </div>
          </div>
        </div>
      `;
    }

    if (variant === "mobile") {
      return `
        <div class="m-card">
          <div class="m-card-title"><span>ℹ About LifeLedger</span><span class="m-pill blue">${esc(appVersion ? `v${appVersion}` : "")}</span></div>
          <div class="m-muted" style="font-size:12px;line-height:1.45">Everything LifeLedger can do across Mobile, Desktop &amp; Sync Server — all ${totalFeatures} features listed with zero omissions.</div>
          <div class="m-grid-2" style="margin-top:4px">
            ${metaCards.map(([k, v]) => `<div class="m-mini-stat"><div class="m-row-sub">${esc(k)}</div><strong>${esc(v)}</strong></div>`).join("")}
          </div>
          <input type="search" class="m-input" id="m-about-search" placeholder="Search all ${totalFeatures} features…" value="${esc(search)}" autocomplete="off" />
        </div>
        ${filtered.map((sec) => {
          const wDone = sec.wizardId && getWizardDone ? getWizardDone(sec.wizardId) : null;
          return `
            <details class="m-card m-details-card" ${q ? "open" : ""}>
              <summary><span>${esc(sec.icon)} ${esc(sec.title)}</span><span class="m-pill neutral">${sec.items.length}</span></summary>
              <div class="m-details-body" style="gap:8px">
                ${sec.wizardId ? `<button type="button" class="m-btn sm ${wDone ? "" : "primary"}" data-fw-open="${esc(sec.wizardId)}">${wDone ? "↻ Re-run Guided Setup" : "✨ Run Guided Setup"}</button>` : ""}
                ${sec.items.map(([t, d]) => `<div style="border-top:1px solid var(--border);padding-top:6px"><strong style="font-size:12.5px">${esc(t)}</strong><div class="m-row-sub">${esc(d)}</div></div>`).join("")}
              </div>
            </details>
          `;
        }).join("") || `<div class="m-card"><div class="m-muted">No features matched your search.</div></div>`}
        <div class="m-card">
          <div class="m-card-title"><span>⚠ Privacy, Risks &amp; Disclaimers</span></div>
          <div style="display:flex;flex-direction:column;gap:7px">
            ${DISCLAIMERS.map(([t, d]) => `<div><strong style="font-size:12px;color:#fca5a5">${esc(t)}</strong><div class="m-row-sub">${esc(d)}</div></div>`).join("")}
          </div>
        </div>
      `;
    }

    // Desktop
    return `
      <div class="card" style="margin-bottom:14px">
        <div class="card-header">
          <div>
            <div class="card-title">ℹ About LifeLedger <span class="badge badge-green">${esc(appVersion ? `v${appVersion}` : "")}</span></div>
            <div class="card-subtitle">Complete feature directory, architecture, security model &amp; privacy notes (${totalFeatures} documented features)</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <a class="btn btn-ghost btn-sm" href="https://github.com/dylabp/Finance_manager" target="_blank" rel="noopener">Finance_manager ↗</a>
            <a class="btn btn-ghost btn-sm" href="https://github.com/dylabp/Life_Ledger_Server" target="_blank" rel="noopener">Life_Ledger_Server ↗</a>
          </div>
        </div>
        <div class="grid g-4" style="margin-bottom:12px">
          ${metaCards.map(([k, v]) => `<div style="padding:10px 12px;background:var(--surface-2);border:1px solid var(--border-subtle);border-radius:10px"><div class="muted" style="font-size:11px">${esc(k)}</div><strong style="font-size:13px">${esc(v)}</strong></div>`).join("")}
        </div>
        <input type="search" id="desk-about-search" placeholder="Search all ${totalFeatures} features (e.g. mail, plaid, spark, 2fa, disc golf, backup)…" value="${esc(search)}" autocomplete="off" style="width:100%" />
      </div>
      ${filtered.map((sec) => {
        const wDone = sec.wizardId && getWizardDone ? getWizardDone(sec.wizardId) : null;
        return `
          <div class="card" style="margin-bottom:12px">
            <div class="card-header">
              <div>
                <div class="card-title">${esc(sec.icon)} ${esc(sec.title)} <span class="badge badge-neutral" style="font-size:10px">${sec.items.length}</span></div>
              </div>
              ${sec.wizardId ? `<button type="button" class="btn ${wDone ? "btn-ghost" : "btn-primary"} btn-sm" data-fw-open="${esc(sec.wizardId)}">${wDone ? "↻ Re-run Setup" : "✨ Guided Setup"}</button>` : ""}
            </div>
            <div class="grid g-2" style="gap:10px">
              ${sec.items.map(([t, d]) => `<div style="padding:9px 11px;background:var(--surface-2);border:1px solid var(--border-subtle);border-radius:9px"><div style="font-weight:700;font-size:12.5px">${esc(t)}</div><div class="muted" style="font-size:11.5px;margin-top:2px;line-height:1.4">${esc(d)}</div></div>`).join("")}
            </div>
          </div>
        `;
      }).join("") || `<div class="card"><div class="muted" style="padding:12px">No features matched your search.</div></div>`}
      <div class="card">
        <div class="card-header"><div class="card-title">⚠ Privacy, Security &amp; Testing Disclaimers</div></div>
        <div class="grid g-2" style="gap:10px">
          ${DISCLAIMERS.map(([t, d]) => `<div style="padding:9px 11px;background:var(--surface-2);border:1px solid rgba(239,68,68,0.28);border-radius:9px"><div style="font-weight:700;font-size:12.5px;color:var(--neg,#ef4444)">${esc(t)}</div><div class="muted" style="font-size:11.5px;margin-top:2px;line-height:1.4">${esc(d)}</div></div>`).join("")}
        </div>
      </div>
    `;
  }

  root.LifeLedgerAboutCatalog = {
    FEATURE_SECTIONS,
    DISCLAIMERS,
    renderAboutHtml,
  };
})(typeof window !== "undefined" ? window : globalThis);
