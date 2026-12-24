/* LifeLedger — Shared Guided Feature Setup Wizards (Zero Dependencies)
 *
 * Single source of truth for per-feature first-time setup across Desktop & Mobile.
 * Automatically offered on any account (new OR existing) where a feature is still
 * blank / unconfigured (setup_done_<feature> !== "1"), and re-runnable anytime.
 */
(function (root) {
  "use strict";

  const WIZARDS = [
    {
      id: "mail",
      icon: "✉",
      title: "Mail Client Setup",
      subtitle: "Configure privacy, offline caching, image loading & password protection for your inbox.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_mail",
      fields: [
        { key: "email_auto_images", mobileKey: "mail_auto_images", type: "toggle", label: "Auto-load remote images in HTML emails", help: "Makes newsletters look right automatically (off by default to stop tracking pixels).", defaultDesk: "false", defaultMob: "0" },
        { key: "email_cache_local", mobileKey: "mail_save_local", type: "toggle", label: "Save mail locally for instant offline loading", help: "Stores cached headers/bodies strictly on this device (never uploaded to sync server).", defaultDesk: "true", defaultMob: "1" },
        { key: "email_poll_mins", type: "select", label: "Desktop auto-refresh interval", desktopOnly: true, defaultDesk: "5", options: [["0", "Manual only"], ["2", "Every 2 minutes"], ["5", "Every 5 minutes"], ["10", "Every 10 minutes"], ["15", "Every 15 minutes"], ["30", "Every 30 minutes"]] },
        { key: "mail_default_cred_mode", type: "select", label: "Default App Password protection", defaultDesk: "account_dek", defaultMob: "account_dek", options: [["account_dek", "Link to Online Account key (no extra password)"], ["passphrase", "Separate Mail Master Passphrase (+ optional local save)"], ["none", "Session-only (RAM only, ask each time)"]] },
        { key: "mail_default_provider", type: "select", label: "Primary email provider", defaultDesk: "gmail", defaultMob: "gmail", options: [["gmail", "Gmail (App Password required)"], ["icloud", "iCloud Mail (App-Specific Password)"], ["outlook", "Outlook / Microsoft 365"], ["yahoo", "Yahoo Mail"], ["proton", "Proton Bridge / Custom IMAP"]] },
      ],
    },
    {
      id: "finance",
      icon: "💰",
      title: "Finances & Budget Setup",
      subtitle: "Set your currency, starter categories, variable bills & automatic transfer matching.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_finance",
      fields: [
        { key: "currency_symbol", type: "select", label: "Currency symbol", defaultDesk: "$", defaultMob: "$", options: [["$", "$ (USD/CAD/AUD)"], ["€", "€ (EUR)"], ["£", "£ (GBP)"], ["¥", "¥ (JPY)"], ["CHF ", "CHF"]] },
        { key: "week_start", type: "select", label: "Week starts on", defaultDesk: "sunday", defaultMob: "sunday", options: [["sunday", "Sunday"], ["monday", "Monday"]] },
        { key: "auto_match_transfers", type: "toggle", label: "Auto-match internal transfers & credit card payments", help: "Prevents double-counting transfers between your own accounts in spending/income totals.", defaultDesk: "true", defaultMob: "1" },
        { key: "variable_bills_avg", type: "toggle", label: "Show rolling average on variable bills (electric, gas, water)", help: "Estimates upcoming variable bills from previous actual payments.", defaultDesk: "true", defaultMob: "1" },
        { key: "preserve_manual_overrides", type: "toggle", label: "Protect manual balances & edited transactions from sync overwrite", help: "Locks rows you edited manually so imports never clobber your fixes.", defaultDesk: "true", defaultMob: "1" },
        { key: "budget_style", type: "select", label: "Default budgeting view", defaultDesk: "basic", defaultMob: "basic", options: [["simple", "Simple (easy totals only)"], ["basic", "Basic (recommended)"], ["advanced", "Advanced (categories + rules)"], ["analyst", "Analyst (max charts & ratios)"]] },
      ],
    },
    {
      id: "bank_sync",
      icon: "🏦",
      title: "Automatic Bank Sync Setup",
      subtitle: "Choose how bank connections sync and how often transactions refresh.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_bank_sync",
      fields: [
        { key: "bank_sync_mode", type: "select", label: "Connection mode", defaultDesk: "direct", defaultMob: "server", options: [["direct", "Direct Personal Keys (Plaid Sandbox/Personal, zero server touch)"], ["server", "Server-Assisted (via your Sync Server)"], ["manual", "Manual CSV imports only (no bank link)"]] },
        { key: "bank_sync_interval_hrs", type: "select", label: "Auto-refresh interval", defaultDesk: "6", defaultMob: "6", options: [["0", "Manual only"], ["1", "Every 1 hour"], ["4", "Every 4 hours"], ["6", "Every 6 hours (recommended)"], ["12", "Every 12 hours"], ["24", "Every 24 hours"]] },
        { key: "bank_sync_on_launch", type: "toggle", label: "Sync banks automatically when app launches", defaultDesk: "true", defaultMob: "0" },
        { key: "bank_sync_protect_balance", type: "toggle", label: "Keep manual balance fixes locked during bank sync", defaultDesk: "true", defaultMob: "1" },
      ],
    },
    {
      id: "checkin",
      icon: "☑",
      title: "Daily Check-In & Notifications Setup",
      subtitle: "Personalize check-in timing, focus level & mobile reminders.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_checkin",
      fields: [
        { key: "checkin_schedule", type: "select", label: "When do you usually check in?", defaultDesk: "evening", defaultMob: "evening", options: [["morning", "Morning (asks about last night's sleep)"], ["lunch", "Midday / Lunch"], ["evening", "Evening (full day recap)"], ["split", "Morning + Evening split"]] },
        { key: "notif_enabled", type: "toggle", label: "Enable notifications & reminders", help: "ON by default on mobile; on iOS export .ics Alarms for Lock Screen alerts when closed.", defaultDesk: "true", defaultMob: "1" },
        { key: "focus_level", type: "select", label: "Focus Level (how interactive LifeLedger is)", defaultDesk: "3", defaultMob: "3", options: [["1", "1 — Silent (no nudges)"], ["2", "2 — Calm (only urgent bills/meds)"], ["3", "3 — Balanced (recommended)"], ["4", "4 — Active (check-in + habit nudges)"], ["5", "5 — High Focus (frequent coaching)"]] },
        { key: "checkin_include_sleep", type: "toggle", label: "Ask about sleep quality & hours", defaultDesk: "true", defaultMob: "1" },
        { key: "checkin_include_mood", type: "toggle", label: "Ask about mood & energy", defaultDesk: "true", defaultMob: "1" },
      ],
    },
    {
      id: "medications",
      icon: "💊",
      title: "Medications Setup",
      subtitle: "Customize dose schedules & how meds show up inside Daily Check-In.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_medications",
      fields: [
        { key: "meds_split_am_pm", type: "toggle", label: "Group medications into Morning / Evening / Custom slots", help: "Great if you take meds twice a day.", defaultDesk: "true", defaultMob: "1" },
        { key: "meds_only_due_today", type: "toggle", label: "Show only meds due today in Daily Check-In", help: "Keeps your Check-In uncluttered.", defaultDesk: "true", defaultMob: "1" },
        { key: "meds_auto_checkin", type: "toggle", label: "Auto-create a Check-In slot for timed doses", defaultDesk: "true", defaultMob: "1" },
        { key: "meds_notify", type: "toggle", label: "Send notifications at scheduled dose times", defaultDesk: "true", defaultMob: "1" },
      ],
    },
    {
      id: "gig",
      icon: "🚗",
      title: "Gig Work & Shifts Setup",
      subtitle: "Set up Walmart Spark, DoorDash, Instacart, Uber, Stride or custom gig tracking.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_gig",
      fields: [
        { key: "gig_primary_preset", type: "select", label: "Primary gig platform preset", defaultDesk: "spark", defaultMob: "spark", options: [["spark", "Walmart Spark"], ["doordash", "DoorDash"], ["instacart", "Instacart"], ["uber", "Uber / Uber Eats"], ["lyft", "Lyft"], ["multi", "Multiple platforms"], ["custom", "Custom / W-2 only"]] },
        { key: "gig_log_cadence", type: "select", label: "How often do you log miles & pay?", defaultDesk: "daily", defaultMob: "daily", options: [["daily", "Every day"], ["sunday", "Every Sunday"], ["weekends", "Weekends only"], ["custom", "Custom schedule / manual"]] },
        { key: "gig_track_mileage", type: "toggle", label: "Track odometer & IRS standard mileage deduction", defaultDesk: "true", defaultMob: "1" },
        { key: "gig_remind_log", type: "toggle", label: "Remind me in Daily Check-In to log shifts / miles", defaultDesk: "true", defaultMob: "1" },
      ],
    },
    {
      id: "workouts",
      icon: "🏃",
      title: "Workouts & Running Setup",
      subtitle: "Choose strength workouts, running log, or both together.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_workouts",
      fields: [
        { key: "workout_focus", type: "select", label: "What do you want to track?", defaultDesk: "both", defaultMob: "both", options: [["both", "Both Workouts & Running"], ["workouts", "Strength / Gym Workouts only"], ["running", "Running Log only"]] },
        { key: "distance_unit", type: "select", label: "Preferred distance unit", defaultDesk: "mi", defaultMob: "mi", options: [["mi", "Miles (mi)"], ["km", "Kilometers (km)"]] },
        { key: "track_vitals_with_workouts", type: "toggle", label: "Include vitals (weight, resting HR, steps) alongside workouts", defaultDesk: "true", defaultMob: "1" },
      ],
    },
    {
      id: "disc_golf",
      icon: "🥏",
      title: "Disc Golf Setup",
      subtitle: "Configure your bag, scorecard mode & optional GPS hole distance.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_disc_golf",
      fields: [
        { key: "dg_default_player", type: "text", label: "Default player name on scorecards", placeholder: "Your Name", defaultDesk: "", defaultMob: "" },
        { key: "dg_live_mode", type: "toggle", label: "Enable Live Round Scorecard mode on Mobile", help: "Hole-by-hole UDisc-style scorecard with player stats.", defaultDesk: "true", defaultMob: "1" },
        { key: "dg_gps_enabled", type: "toggle", label: "Enable GPS distance-to-basket helper (experimental)", help: "Uses device location only during active rounds.", defaultDesk: "false", defaultMob: "0" },
        { key: "dg_track_discs", type: "toggle", label: "Track disc bag & flight numbers", defaultDesk: "true", defaultMob: "1" },
      ],
    },
    {
      id: "shopping",
      icon: "🛒",
      title: "Shopping List Setup",
      subtitle: "Use a simple checklist or track prices & budgets into your transactions.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_shopping",
      fields: [
        { key: "shopping_simple_mode", type: "toggle", label: "Simple Checklist Mode (hide prices & totals)", help: "Great for fast grocery runs — turn off anytime to budget prices.", defaultDesk: "true", defaultMob: "1" },
        { key: "shopping_checkout_to_tx", type: "toggle", label: "Offer to record checked-out total as a transaction", defaultDesk: "true", defaultMob: "1" },
      ],
    },
    {
      id: "vault",
      icon: "🔐",
      title: "Safe & Password Vault Setup",
      subtitle: "Protect passwords, warranties & private files with AES-256-GCM encryption.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_vault",
      fields: [
        { key: "vault_default_key_mode", type: "select", label: "Preferred unlock method", defaultDesk: "account_dek", defaultMob: "account_dek", options: [["account_dek", "Link to Online Account key (no extra password)"], ["passphrase", "Separate Master Passphrase (10+ chars recommended)"], ["pin", "Short 4+ digit PIN (with security warning)"]] },
        { key: "vault_auto_lock_mins", type: "select", label: "Auto-lock after inactivity", defaultDesk: "15", defaultMob: "15", options: [["5", "5 minutes"], ["15", "15 minutes"], ["30", "30 minutes"], ["60", "1 hour"], ["0", "Never (manual lock)"]] },
        { key: "vault_warn_days", type: "select", label: "Warranty / expiration warning window", defaultDesk: "60", defaultMob: "60", options: [["14", "14 days"], ["30", "30 days"], ["60", "60 days"], ["90", "90 days"]] },
      ],
    },
    {
      id: "lockdown",
      icon: "🛡",
      title: "Lockdown Ledger Setup",
      subtitle: "Hide sensitive records behind an encrypted envelope when stepping away.",
      platforms: ["desktop"],
      flag: "setup_done_lockdown",
      fields: [
        { key: "lockdown_default_mode", type: "select", label: "Preferred lock key", defaultDesk: "account_dek", options: [["account_dek", "Link to Online Account key (auto-unlock when signed in)"], ["passphrase", "Separate Lockdown passphrase (+ optional local save)"]] },
        { key: "lockdown_blur_on_lock", type: "toggle", label: "Blur financial totals on overview cards while locked", defaultDesk: "true" },
      ],
    },
    {
      id: "household",
      icon: "👥",
      title: "Household & Joint Accounts Setup",
      subtitle: "Track solo, add a local household member, or link a separate online account.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_household",
      fields: [
        { key: "household_mode", type: "select", label: "Household mode", defaultDesk: "local", defaultMob: "local", options: [["off", "Solo (Off — hide member pickers)"], ["local", "Local second household member"], ["online", "Link a separate online account on this server"], ["both", "Both local members & linked online accounts"]] },
        { key: "household_split_style", type: "select", label: "Default bill split wording & math", defaultDesk: "full", defaultMob: "full", options: [["full", "Full bill amount (entire charge counts)"], ["share", "Only your share (bill ÷ # people)"]] },
        { key: "household_assign_tx", type: "toggle", label: "Allow assigning transactions & subscriptions per person", defaultDesk: "true", defaultMob: "1" },
      ],
    },
    {
      id: "school",
      icon: "🎓",
      title: "School & Assignments Setup",
      subtitle: "Track courses, GPA, due dates & tuition/student loans.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_school",
      fields: [
        { key: "school_track_gpa", type: "toggle", label: "Calculate semester & cumulative GPA automatically", defaultDesk: "true", defaultMob: "1" },
        { key: "school_checkin_due", type: "toggle", label: "Show upcoming assignments in Daily Check-In", defaultDesk: "true", defaultMob: "1" },
        { key: "school_link_loans", type: "toggle", label: "Sync student aid / loans to loan accounts", defaultDesk: "true", defaultMob: "1" },
      ],
    },
    {
      id: "sync",
      icon: "🔄",
      title: "Cloud Sync & Backups Setup",
      subtitle: "Configure quiet smart merging, offline backup reminders & E2EE behavior.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_sync",
      fields: [
        { key: "sync_quiet_merge", type: "toggle", label: "Quiet smart auto-merge (no popups except vault/password clashes)", help: "Logs & backs up every override in the Sync Change Log automatically.", defaultDesk: "true", defaultMob: "1" },
        { key: "auto_push_edits", type: "toggle", label: "Automatically push edits while online & unlocked", defaultDesk: "true", defaultMob: "1" },
        { key: "backup_remind_days", type: "select", label: "Offline backup reminder interval", defaultDesk: "14", defaultMob: "14", options: [["7", "Every 7 days"], ["14", "Every 14 days (recommended)"], ["30", "Every 30 days"], ["0", "Mute reminders"]] },
      ],
    },
    {
      id: "appearance",
      icon: "🎨",
      title: "Appearance & Layout Setup",
      subtitle: "Pick how simple or data-rich LifeLedger feels on this device.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_appearance",
      fields: [
        { key: "default_depth", type: "select", label: "Interface depth", defaultDesk: "basic", defaultMob: "basic", options: [["simple", "Simple (kid-friendly, minimal clutter)"], ["basic", "Basic (recommended everyday layout)"], ["advanced", "Advanced (all modules & stats)"], ["analyst", "Analyst (max density & charts)"]] },
        { key: "default_polarity", type: "select", label: "Light / Dark polarity", defaultDesk: "dark", defaultMob: "dark", options: [["dark", "Dark"], ["light", "Light"]] },
        { key: "hide_update_popup", type: "toggle", label: "Mute update pop-up notifications", defaultDesk: "false", defaultMob: "0" },
      ],
    },
  ];

  function getWizard(id) {
    return WIZARDS.find((w) => w.id === id) || null;
  }

  function listWizards(platform) {
    if (!platform) return WIZARDS.slice();
    return WIZARDS.filter((w) => w.platforms.includes(platform));
  }

  function isDone(id, settingsGetter) {
    const w = getWizard(id);
    if (!w) return true;
    const v = settingsGetter ? settingsGetter(w.flag) : "";
    return v === "1" || v === "true" || v === true;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function renderBannerHtml(id, { isMobile = false, blankHint = "" } = {}) {
    const w = getWizard(id);
    if (!w) return "";
    if (isMobile) {
      return `
        <div class="m-card" style="border:1px solid rgba(59,130,246,0.45);background:rgba(59,130,246,0.08)">
          <div class="m-card-title"><span>${esc(w.icon)} Set Up ${esc(w.title.replace(" Setup", ""))}</span><span class="m-pill blue">New</span></div>
          <div class="m-muted" style="font-size:12px;line-height:1.4">${esc(blankHint || w.subtitle)}</div>
          <div class="m-btn-row">
            <button type="button" class="m-btn primary sm" data-fw-open="${esc(w.id)}">✨ Start Guided Setup</button>
            <button type="button" class="m-btn sm" data-fw-skip="${esc(w.id)}">Use Defaults</button>
          </div>
        </div>
      `;
    }
    return `
      <div class="card" style="border:1px solid rgba(59,130,246,0.4);background:rgba(59,130,246,0.06);margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div style="min-width:220px;flex:1">
            <div style="font-weight:800;font-size:14px">${esc(w.icon)} Guided Setup: ${esc(w.title)}</div>
            <div class="muted" style="font-size:12px;margin-top:2px">${esc(blankHint || w.subtitle)}</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-primary btn-sm" data-fw-open="${esc(w.id)}">✨ Start Setup</button>
            <button type="button" class="btn btn-ghost btn-sm" data-fw-skip="${esc(w.id)}">Skip / Use Defaults</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderFormFieldsHtml(id, { isMobile = false, getVal } = {}) {
    const w = getWizard(id);
    if (!w) return "";
    const fields = w.fields.filter((f) => !(isMobile && f.desktopOnly));
    return fields.map((f) => {
      const k = isMobile && f.mobileKey ? f.mobileKey : f.key;
      const def = isMobile && f.defaultMob != null ? f.defaultMob : f.defaultDesk;
      const cur = getVal ? getVal(k, def) : def;
      if (f.type === "toggle") {
        const checked = cur === true || cur === "1" || cur === "true";
        if (isMobile) {
          return `<label class="m-toggle-row" style="padding:4px 0;min-height:auto"><input type="checkbox" class="m-row-check" name="${esc(k)}" ${checked ? "checked" : ""} /><span><strong>${esc(f.label)}</strong>${f.help ? `<div class="m-row-sub">${esc(f.help)}</div>` : ""}</span></label>`;
        }
        return `<div class="form-field full"><label class="checkbox-row" style="align-items:flex-start;gap:8px"><input type="checkbox" name="${esc(k)}" ${checked ? "checked" : ""} /><span><strong>${esc(f.label)}</strong>${f.help ? `<div class="muted" style="font-size:11.5px;font-weight:400">${esc(f.help)}</div>` : ""}</span></label></div>`;
      }
      if (f.type === "select") {
        const opts = (f.options || []).map(([val, lbl]) => `<option value="${esc(val)}" ${String(cur) === String(val) ? "selected" : ""}>${esc(lbl)}</option>`).join("");
        if (isMobile) return `<div class="m-field"><label>${esc(f.label)}</label><select class="m-select" name="${esc(k)}">${opts}</select></div>`;
        return `<div class="form-field full"><label>${esc(f.label)}</label><select name="${esc(k)}">${opts}</select></div>`;
      }
      if (isMobile) return `<div class="m-field"><label>${esc(f.label)}</label><input class="m-input" name="${esc(k)}" value="${esc(cur || "")}" placeholder="${esc(f.placeholder || "")}" /></div>`;
      return `<div class="form-field full"><label>${esc(f.label)}</label><input name="${esc(k)}" value="${esc(cur || "")}" placeholder="${esc(f.placeholder || "")}" /></div>`;
    }).join("");
  }

  function extractFormValues(id, formEl, { isMobile = false } = {}) {
    const w = getWizard(id);
    if (!w || !formEl) return {};
    const out = {};
    w.fields.forEach((f) => {
      if (isMobile && f.desktopOnly) return;
      const k = isMobile && f.mobileKey ? f.mobileKey : f.key;
      const input = formEl.elements && formEl.elements[k];
      if (!input) return;
      if (f.type === "toggle") out[k] = input.checked ? (isMobile ? "1" : "true") : (isMobile ? "0" : "false");
      else out[k] = String(input.value || "");
    });
    out[w.flag] = "1";
    return out;
  }

  root.LifeLedgerFeatureWizards = {
    WIZARDS,
    getWizard,
    listWizards,
    isDone,
    renderBannerHtml,
    renderFormFieldsHtml,
    extractFormValues,
  };
})(typeof window !== "undefined" ? window : globalThis);
