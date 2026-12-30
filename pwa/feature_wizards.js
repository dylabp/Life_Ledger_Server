/* LifeLedger — Multi-Step Interactive Guided Setup Studio & Per-Section Engine
 *
 * Zero external dependencies. Shared single source of truth for Desktop & Mobile.
 * Powers:
 *   1. Full 6-step Guided Introduction Studio (Goals -> Region -> Global Look ->
 *      Reminders -> Per-Section Layouts/Colors -> Review & Apply)
 *   2. 15 Independent multi-step per-feature setup wizards (Enable/Mode ->
 *      Layout & Colors w/ live preview -> Features -> Reminders -> Integrations/Review)
 *   3. Global & Regional presets, units, formatting metadata & live section keys.
 */
(function (root) {
  "use strict";

  const SECTION_LAYOUTS = [
    { id: "airy_cards", icon: "▭", label: "Airy Cards", desc: "Spacious rounded cards & calm spacing" },
    { id: "compact_list", icon: "☰", label: "Compact List", desc: "Tight rows & fast scanning, less scroll" },
    { id: "data_grid", icon: "▦", label: "Data Grid", desc: "Multi-column stats & side-by-side panels" },
    { id: "focus_single", icon: "▢", label: "Focus Mode", desc: "Centered single column, minimal noise" },
  ];

  const SECTION_DENSITIES = [
    { id: "cozy", label: "Cozy" },
    { id: "standard", label: "Standard" },
    { id: "compact", label: "Compact" },
  ];

  const ACCENT_SWATCHES = [
    { hex: "", label: "Global Theme" },
    { hex: "#00c805", label: "Emerald" },
    { hex: "#3b82f6", label: "Sky Blue" },
    { hex: "#0ea5e9", label: "Cyan" },
    { hex: "#14b8a6", label: "Teal" },
    { hex: "#a855f7", label: "Violet" },
    { hex: "#ec4899", label: "Pink" },
    { hex: "#f43f5e", label: "Rose" },
    { hex: "#f97316", label: "Orange" },
    { hex: "#f59e0b", label: "Amber" },
    { hex: "#eab308", label: "Gold" },
    { hex: "#64748b", label: "Slate" },
  ];

  const REGIONAL_PRESETS = {
    us: { label: "United States (USD • mi/lb/°F)", currency_symbol: "$", currency_pos: "before", number_format: "1,234.56", date_format: "MM/DD/YYYY", time_format: "12h", week_start: "sunday", distance_unit: "mi", weight_unit: "lb", temp_unit: "F" },
    ca: { label: "Canada (CAD • km/kg/°C)", currency_symbol: "$", currency_pos: "before", number_format: "1,234.56", date_format: "YYYY-MM-DD", time_format: "12h", week_start: "sunday", distance_unit: "km", weight_unit: "kg", temp_unit: "C" },
    uk: { label: "United Kingdom (GBP • mi/kg/°C)", currency_symbol: "£", currency_pos: "before", number_format: "1,234.56", date_format: "DD/MM/YYYY", time_format: "24h", week_start: "monday", distance_unit: "mi", weight_unit: "kg", temp_unit: "C" },
    eu: { label: "Europe (EUR • km/kg/°C)", currency_symbol: "€", currency_pos: "after", number_format: "1.234,56", date_format: "DD.MM.YYYY", time_format: "24h", week_start: "monday", distance_unit: "km", weight_unit: "kg", temp_unit: "C" },
    au: { label: "Australia (AUD • km/kg/°C)", currency_symbol: "A$", currency_pos: "before", number_format: "1,234.56", date_format: "DD/MM/YYYY", time_format: "12h", week_start: "monday", distance_unit: "km", weight_unit: "kg", temp_unit: "C" },
    jp: { label: "Japan (JPY • km/kg/°C)", currency_symbol: "¥", currency_pos: "before", number_format: "1,234", date_format: "YYYY/MM/DD", time_format: "24h", week_start: "sunday", distance_unit: "km", weight_unit: "kg", temp_unit: "C" },
  };

  const REGIONAL_FIELDS = [
    { key: "region_preset", type: "select", label: "Region Preset (quick-fills below)", defaultDesk: "us", defaultMob: "us", options: [["us", "United States (USD • mi/lb/°F)"], ["ca", "Canada (CAD • km/kg/°C)"], ["uk", "United Kingdom (GBP • mi/kg/°C)"], ["eu", "Europe (EUR • km/kg/°C)"], ["au", "Australia (AUD • km/kg/°C)"], ["jp", "Japan (JPY • km/kg/°C)"], ["custom", "Custom"]] },
    { key: "currency_symbol", mobileKey: "currency_sym", type: "select", label: "Currency symbol", defaultDesk: "$", defaultMob: "$", options: [["$", "$ (USD/CAD/AUD)"], ["€", "€ (EUR)"], ["£", "£ (GBP)"], ["¥", "¥ (JPY)"], ["A$", "A$ (AUD)"], ["C$", "C$ (CAD)"], ["CHF ", "CHF"]] },
    { key: "currency_pos", type: "select", label: "Currency placement", defaultDesk: "before", defaultMob: "before", options: [["before", "Before amount ($12.34)"], ["after", "After amount (12.34 €)"]] },
    { key: "number_format", type: "select", label: "Number format", defaultDesk: "1,234.56", defaultMob: "1,234.56", options: [["1,234.56", "1,234.56 (US/UK)"], ["1.234,56", "1.234,56 (EU)"], ["1 234,56", "1 234,56 (FR/Nordic)"], ["1,234", "1,234 (No decimals)"]] },
    { key: "date_format", mobileKey: "date_fmt", type: "select", label: "Date format", defaultDesk: "YYYY-MM-DD", defaultMob: "YYYY-MM-DD", options: [["YYYY-MM-DD", "YYYY-MM-DD (ISO)"], ["MM/DD/YYYY", "MM/DD/YYYY (US)"], ["DD/MM/YYYY", "DD/MM/YYYY (UK/AU)"], ["DD.MM.YYYY", "DD.MM.YYYY (EU)"], ["YYYY/MM/DD", "YYYY/MM/DD (JP)"]] },
    { key: "time_format", type: "select", label: "Time format", defaultDesk: "12h", defaultMob: "12h", options: [["12h", "12-hour (3:30 PM)"], ["24h", "24-hour (15:30)"]] },
    { key: "week_start", type: "select", label: "First day of week", defaultDesk: "sunday", defaultMob: "sunday", options: [["sunday", "Sunday"], ["monday", "Monday"]] },
    { key: "distance_unit", type: "select", label: "Distance unit", defaultDesk: "mi", defaultMob: "mi", options: [["mi", "Miles (mi)"], ["km", "Kilometers (km)"]] },
    { key: "weight_unit", type: "select", label: "Weight unit", defaultDesk: "lb", defaultMob: "lb", options: [["lb", "Pounds (lb)"], ["kg", "Kilograms (kg)"]] },
    { key: "temp_unit", type: "select", label: "Temperature unit", defaultDesk: "F", defaultMob: "F", options: [["F", "Fahrenheit (°F)"], ["C", "Celsius (°C)"]] },
    { key: "user_timezone", type: "text", label: "Timezone (IANA name, optional)", placeholder: "e.g. America/Denver, Europe/London", defaultDesk: "", defaultMob: "" },
  ];

  const GOAL_PRESETS = [
    { id: "everyday", label: "Everyday Starter", icon: "🌟", sections: ["finance", "checkin", "shopping", "sync", "appearance"] },
    { id: "finance_only", label: "Finances Only", icon: "💰", sections: ["finance", "bank_sync", "vault", "sync", "appearance"] },
    { id: "health_life", label: "Health & Wellness", icon: "💊", sections: ["checkin", "medications", "workouts", "shopping", "sync", "appearance"] },
    { id: "gig_driver", label: "Gig Driver / Work", icon: "🚗", sections: ["finance", "gig", "checkin", "bank_sync", "sync", "appearance"] },
    { id: "student", label: "Student Life", icon: "🎓", sections: ["finance", "school", "checkin", "shopping", "mail", "sync", "appearance"] },
    { id: "active_hobbies", label: "Disc Golf & Runner", icon: "🥏", sections: ["disc_golf", "workouts", "checkin", "finance", "sync", "appearance"] },
    { id: "everything", label: "Everything On", icon: "🚀", sections: ["finance", "bank_sync", "mail", "checkin", "medications", "gig", "workouts", "disc_golf", "shopping", "school", "household", "vault", "lockdown", "sync", "appearance"] },
  ];

  const WIZARD_VERSION = "2";

  function secKeys(id) {
    return {
      enabled: `sec_${id}_enabled`,
      layout: `sec_${id}_layout`,
      density: `sec_${id}_density`,
      accent: `sec_${id}_accent`,
      remind: `sec_${id}_remind`,
      remindTime: `sec_${id}_remind_time`,
      quietRespect: `sec_${id}_quiet_respect`,
      done: `setup_v${WIZARD_VERSION}_done_${id}`,
    };
  }

  function makeStyleStep(id, defaultLayout, defaultAccent) {
    const sk = secKeys(id);
    return {
      id: "look",
      title: "Layout & Colors",
      desc: "Pick how this section looks and give it an optional accent color — updates live right away.",
      kind: "style",
      sectionId: id,
      fields: [
        { key: sk.layout, type: "layout", label: "Section Layout", defaultDesk: defaultLayout || "airy_cards", defaultMob: defaultLayout || "airy_cards" },
        { key: sk.density, type: "density", label: "Spacing Density", defaultDesk: "standard", defaultMob: "standard" },
        { key: sk.accent, type: "accent", label: "Section Accent Color", defaultDesk: defaultAccent || "", defaultMob: defaultAccent || "" },
      ],
    };
  }

  function makeReminderStep(id, defaultOn, defaultTime, extraFields) {
    const sk = secKeys(id);
    return {
      id: "reminders",
      title: "Reminders & Alerts",
      desc: "Choose whether this section sends reminders, when they fire, and whether quiet hours apply.",
      fields: [
        { key: sk.remind, type: "toggle", label: "Enable reminders for this section", defaultDesk: defaultOn ? "true" : "false", defaultMob: defaultOn ? "1" : "0" },
        { key: sk.remindTime, type: "time", label: "Preferred reminder time", defaultDesk: defaultTime || "09:00", defaultMob: defaultTime || "09:00" },
        { key: sk.quietRespect, type: "toggle", label: "Respect global Quiet Hours / Do Not Disturb", defaultDesk: "true", defaultMob: "1" },
        ...(extraFields || []),
      ],
    };
  }

  const WIZARDS = [
    {
      id: "mail",
      icon: "✉",
      title: "Mail Client",
      subtitle: "Inbox layout, remote image privacy, offline cache, refresh schedule & password protection.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_mail",
      defaultLayout: "compact_list",
      defaultAccent: "#0ea5e9",
      steps: [
        {
          id: "core", title: "Enable & Provider", desc: "Choose your primary email setup and password protection.",
          fields: [
            { key: "feature_mail_enabled", type: "toggle", label: "Show Mail Client in LifeLedger", defaultDesk: "true", defaultMob: "1" },
            { key: "mail_default_provider", type: "select", label: "Primary email provider", defaultDesk: "gmail", defaultMob: "gmail", options: [["gmail", "Gmail (16-char App Password)"], ["icloud", "iCloud Mail (App-Specific Password)"], ["outlook", "Outlook / Microsoft 365"], ["yahoo", "Yahoo Mail"], ["proton", "Proton Bridge / Custom IMAP"], ["fastmail", "Fastmail / Zoho"]] },
            { key: "mail_default_cred_mode", type: "select", label: "How should App Passwords be unlocked?", defaultDesk: "account_dek", defaultMob: "account_dek", options: [["account_dek", "Link to Online Account key (no extra password)"], ["passphrase", "Separate Mail Master Passphrase (+ optional local save)"], ["none", "Session-only (RAM only, prompt each session)"]] },
          ],
        },
        makeStyleStep("mail", "compact_list", "#0ea5e9"),
        {
          id: "features", title: "Inbox Features & Privacy", desc: "Control remote images, HTML display, threads & offline caching.",
          fields: [
            { key: "email_auto_images", mobileKey: "mail_auto_images", type: "toggle", label: "Auto-load remote images in HTML emails", help: "Off by default to block tracking pixels; turn ON so newsletters look right automatically.", defaultDesk: "false", defaultMob: "0" },
            { key: "mail_local_store", mobileKey: "mail_save_local", type: "toggle", label: "Save mail locally on this device (reduces delay)", help: "Stores cached headers/bodies locally (OFF by default; never uploaded to sync server). Risk: unencrypted local cache on disk/browser storage until cleared.", defaultDesk: "false", defaultMob: "0" },
            { key: "mail_prefer_html", type: "toggle", label: "Prefer rich HTML reader over plain text", defaultDesk: "true", defaultMob: "1" },
            { key: "mail_thread_view", type: "toggle", label: "Group replies into conversation threads", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("mail", false, "08:30", [
          { key: "email_poll_mins", type: "select", label: "Desktop auto-refresh interval", desktopOnly: true, defaultDesk: "5", options: [["0", "Manual refresh only"], ["2", "Every 2 minutes"], ["5", "Every 5 minutes"], ["10", "Every 10 minutes"], ["15", "Every 15 minutes"], ["30", "Every 30 minutes"]] },
          { key: "mail_badge_unread", type: "toggle", label: "Show unread count badge on Mail tab", defaultDesk: "true", defaultMob: "1" },
        ]),
        {
          id: "integrations", title: "Integrations & Finish", desc: "Zero-storage relay, shortcuts & safe defaults.",
          fields: [
            { key: "mail_relay_auto_check", type: "toggle", label: "Auto-check Mobile Mail Relay status on open", defaultDesk: "false", defaultMob: "1" },
            { key: "mail_attach_signature", type: "toggle", label: "Append account signature when composing", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "finance",
      icon: "💰",
      title: "Finances & Budget",
      subtitle: "Layout, colors, budget style, variable bills, transfer matching & protection rules.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_finance",
      defaultLayout: "data_grid",
      defaultAccent: "#00c805",
      steps: [
        {
          id: "core", title: "Mode & Budgeting Style", desc: "Decide how simple or data-rich your money views feel.",
          fields: [
            { key: "sec_finance_enabled", type: "toggle", label: "Enable Finances & Budgeting", defaultDesk: "true", defaultMob: "1" },
            { key: "budget_style", type: "select", label: "Finance detail level", defaultDesk: "basic", defaultMob: "basic", options: [["simple", "Simple (easy totals only)"], ["basic", "Basic (recommended everyday)"], ["advanced", "Advanced (categories + rules)"], ["analyst", "Analyst (max charts & ratios)"]] },
            { key: "pay_frequency", type: "select", label: "Typical pay schedule", defaultDesk: "biweekly", defaultMob: "biweekly", options: [["weekly", "Weekly"], ["biweekly", "Every 2 weeks"], ["semimonthly", "Twice a month"], ["monthly", "Monthly"], ["irregular", "Gig / Irregular"]] },
          ],
        },
        makeStyleStep("finance", "data_grid", "#00c805"),
        {
          id: "features", title: "Smart Finance Rules", desc: "Automation for bills, transfers, balances & installments.",
          fields: [
            { key: "auto_match_transfers", type: "toggle", label: "Auto-match internal transfers & credit card payments", help: "Prevents double-counting transfers in income & spending totals.", defaultDesk: "true", defaultMob: "1" },
            { key: "variable_bills_avg", type: "toggle", label: "Use rolling average on variable bills (electric/gas/water)", defaultDesk: "true", defaultMob: "1" },
            { key: "preserve_manual_overrides", type: "toggle", label: "Lock manually edited balances & transactions against sync overwrite", defaultDesk: "true", defaultMob: "1" },
            { key: "show_credit_utilization", type: "toggle", label: "Show credit utilization gauges on account cards", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("finance", true, "09:00", [
          { key: "bills_due_lead_days", type: "select", label: "Remind before bills are due", defaultDesk: "3", defaultMob: "3", options: [["0", "On due date only"], ["1", "1 day before"], ["3", "3 days before"], ["7", "1 week before"]] },
          { key: "budget_overspend_alert", type: "toggle", label: "Alert when a budget category hits 90%+", defaultDesk: "true", defaultMob: "1" },
        ]),
        {
          id: "integrations", title: "Imports & Tax Links", desc: "Connect CSVs, paystubs, retirement & bank sync preferences.",
          fields: [
            { key: "finance_auto_categorize", type: "toggle", label: "Run merchant categorization rules on imports & sync", defaultDesk: "true", defaultMob: "1" },
            { key: "finance_link_goals", type: "toggle", label: "Allow linking savings goals to real accounts", defaultDesk: "true", defaultMob: "1" },
            { key: "finance_track_investments", type: "toggle", label: "Include 401k / IRA / Brokerage in Net Worth", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "bank_sync",
      icon: "🏦",
      title: "Automatic Bank Sync",
      subtitle: "Connection mode, refresh schedule, account protection & privacy options.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_bank_sync",
      defaultLayout: "airy_cards",
      defaultAccent: "#3b82f6",
      steps: [
        {
          id: "core", title: "Connection Mode", desc: "Choose how bank links connect (always encrypted on sync).",
          fields: [
            { key: "bank_sync_mode", type: "select", label: "Bank sync method", defaultDesk: "direct", defaultMob: "server", options: [["direct", "Direct Personal Plaid Keys (zero server touch)"], ["server", "Server-Assisted Mode (via your Sync Server)"], ["manual", "Manual CSV Imports Only (no bank link)"]] },
          ],
        },
        makeStyleStep("bank_sync", "airy_cards", "#3b82f6"),
        {
          id: "features", title: "Sync Rules & Protection", desc: "Decide how pending transactions and manual edits behave.",
          fields: [
            { key: "bank_sync_interval_hrs", type: "select", label: "Auto-refresh interval", defaultDesk: "6", defaultMob: "6", options: [["0", "Manual only"], ["1", "Every 1 hour"], ["4", "Every 4 hours"], ["6", "Every 6 hours (recommended)"], ["12", "Every 12 hours"], ["24", "Every 24 hours"]] },
            { key: "bank_sync_on_launch", type: "toggle", label: "Refresh banks automatically when app launches", defaultDesk: "true", defaultMob: "0" },
            { key: "bank_sync_protect_balance", type: "toggle", label: "Keep manual balance overrides locked during sync", defaultDesk: "true", defaultMob: "1" },
            { key: "bank_sync_update_pending", type: "toggle", label: "Update pending transactions in-place once posted", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("bank_sync", true, "18:00", [
          { key: "bank_sync_relink_alert", type: "toggle", label: "Notify me when a bank needs 2FA relinking", defaultDesk: "true", defaultMob: "1" },
        ]),
        {
          id: "integrations", title: "Sync Pipeline", desc: "Push imported transactions to Mobile via quiet E2EE sync.",
          fields: [
            { key: "bank_sync_push_e2ee", type: "toggle", label: "Auto-push new transactions via quiet E2EE sync", defaultDesk: "true", defaultMob: "1" },
            { key: "bank_sync_run_transfer_match", type: "toggle", label: "Auto-run cross-account transfer matching after sync", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "checkin",
      icon: "☑",
      title: "Daily Check-In & Alerts",
      subtitle: "Schedule, focus level, included modules, layout & mobile notification style.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_checkin",
      defaultLayout: "focus_single",
      defaultAccent: "#f59e0b",
      steps: [
        {
          id: "core", title: "Schedule & Focus Level", desc: "Decide when and how often LifeLedger checks in with you.",
          fields: [
            { key: "checkin_schedule", type: "select", label: "Preferred check-in schedule", defaultDesk: "evening", defaultMob: "evening", options: [["morning", "Morning (asks last night's sleep)"], ["lunch", "Midday / Lunch"], ["evening", "Evening (end-of-day recap)"], ["split", "Morning + Evening split"]] },
            { key: "focus_level", type: "select", label: "Global Focus Level (interactivity)", defaultDesk: "3", defaultMob: "3", options: [["1", "1 — Silent (no nudges)"], ["2", "2 — Calm (urgent bills/meds only)"], ["3", "3 — Balanced (recommended)"], ["4", "4 — Active (habit & check-in nudges)"], ["5", "5 — High Focus (frequent coaching)"]] },
          ],
        },
        makeStyleStep("checkin", "focus_single", "#f59e0b"),
        {
          id: "features", title: "What Shows in Check-In", desc: "Toggle exactly what appears in your daily one-stop card.",
          fields: [
            { key: "checkin_include_sleep", type: "toggle", label: "Sleep hours & quality", defaultDesk: "true", defaultMob: "1" },
            { key: "checkin_include_mood", type: "toggle", label: "Mood & energy check", defaultDesk: "true", defaultMob: "1" },
            { key: "checkin_include_meds", type: "toggle", label: "Medications due today", defaultDesk: "true", defaultMob: "1" },
            { key: "checkin_include_bills", type: "toggle", label: "Bills due soon", defaultDesk: "true", defaultMob: "1" },
            { key: "checkin_include_work", type: "toggle", label: "Shifts & gig logging reminder", defaultDesk: "true", defaultMob: "1" },
            { key: "checkin_include_school", type: "toggle", label: "Upcoming assignments", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("checkin", true, "20:00", [
          { key: "notif_enabled", type: "toggle", label: "Enable mobile & desktop notifications", help: "On iOS, export .ics Alarms in Check-In for Lock Screen alerts when the app is closed.", defaultDesk: "true", defaultMob: "1" },
        ]),
        {
          id: "integrations", title: "Cross-Feature Hooks", desc: "Tie Check-In smoothly into your calendar & streaks.",
          fields: [
            { key: "checkin_blink_sidebar", type: "toggle", label: "Pulse Check-In indicator until completed today", defaultDesk: "true", defaultMob: "1" },
            { key: "checkin_ask_prev_sleep", type: "toggle", label: "Label sleep prompt as 'Last Night' when answered in evening", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "medications",
      icon: "💊",
      title: "Medications",
      subtitle: "AM/PM split doses, Check-In placement, layout, colors & dose reminders.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_medications",
      defaultLayout: "compact_list",
      defaultAccent: "#ec4899",
      steps: [
        {
          id: "core", title: "Schedule Structure", desc: "Tailor medications for once-daily, twice-daily, or custom schedules.",
          fields: [
            { key: "sec_medications_enabled", type: "toggle", label: "Enable Medications tracking", defaultDesk: "true", defaultMob: "1" },
            { key: "meds_split_am_pm", type: "toggle", label: "Split into Morning / Evening / Custom dose slots", defaultDesk: "true", defaultMob: "1" },
            { key: "meds_only_due_today", type: "toggle", label: "Show only meds due today inside Check-In", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeStyleStep("medications", "compact_list", "#ec4899"),
        {
          id: "features", title: "Tracking Details", desc: "Refills, notes & missed-dose handling.",
          fields: [
            { key: "meds_auto_checkin", type: "toggle", label: "Auto-create a Check-In slot for each timed dose", defaultDesk: "true", defaultMob: "1" },
            { key: "meds_track_refills", type: "toggle", label: "Track remaining supply & refill dates", defaultDesk: "true", defaultMob: "1" },
            { key: "meds_show_dosage", type: "toggle", label: "Show dosage & instructions on card list", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("medications", true, "08:00", [
          { key: "meds_pm_remind_time", type: "time", label: "Evening dose reminder time", defaultDesk: "20:00", defaultMob: "20:00" },
          { key: "meds_bypass_quiet", type: "toggle", label: "Allow critical med alerts during Quiet Hours", defaultDesk: "true", defaultMob: "1" },
        ]),
        {
          id: "integrations", title: "Health & Alerts", desc: "Connect with Wellness & iOS .ics alarms.",
          fields: [
            { key: "meds_show_in_wellness", type: "toggle", label: "Include adherence summary in Wellness view", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "gig",
      icon: "🚗",
      title: "Gig Work & Shifts",
      subtitle: "Spark, DoorDash, Instacart, Uber & W-2 shifts with mileage, layout & reminders.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_gig",
      defaultLayout: "data_grid",
      defaultAccent: "#f97316",
      steps: [
        {
          id: "core", title: "Platforms & Cadence", desc: "Pick your primary gig preset and how often you log.",
          fields: [
            { key: "sec_gig_enabled", type: "toggle", label: "Enable Gig Work & Spark tracker", defaultDesk: "true", defaultMob: "1" },
            { key: "gig_primary_preset", type: "select", label: "Primary platform preset", defaultDesk: "spark", defaultMob: "spark", options: [["spark", "Walmart Spark"], ["doordash", "DoorDash"], ["instacart", "Instacart"], ["uber", "Uber / Uber Eats"], ["lyft", "Lyft"], ["grubhub", "Grubhub"], ["multi", "Multiple platforms"], ["custom", "Custom / W-2 only"]] },
            { key: "gig_log_cadence", type: "select", label: "Logging schedule", defaultDesk: "daily", defaultMob: "daily", options: [["daily", "Every day"], ["sunday", "Every Sunday"], ["weekends", "Weekends only"], ["custom", "Custom / manual"]] },
          ],
        },
        makeStyleStep("gig", "data_grid", "#f97316"),
        {
          id: "features", title: "Pay, Miles & Taxes", desc: "Choose mileage deduction & earnings metrics.",
          fields: [
            { key: "gig_track_mileage", type: "toggle", label: "Track odometer & IRS standard mileage deduction", defaultDesk: "true", defaultMob: "1" },
            { key: "gig_track_tips", type: "toggle", label: "Split base pay vs. tips & incentives", defaultDesk: "true", defaultMob: "1" },
            { key: "gig_show_hourly", type: "toggle", label: "Display effective $/hour & $/mile KPIs", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("gig", true, "21:00", [
          { key: "gig_remind_log", type: "toggle", label: "Remind in Daily Check-In to log shifts / miles", defaultDesk: "true", defaultMob: "1" },
        ]),
        {
          id: "integrations", title: "Importers & Tax Link", desc: "Connect Stride CSVs, vehicles & tax totals.",
          fields: [
            { key: "gig_feed_tax_center", type: "toggle", label: "Feed mileage & 1099 income into Tax Center", defaultDesk: "true", defaultMob: "1" },
            { key: "gig_link_vehicle", type: "toggle", label: "Sync odometer updates to Vehicles maintenance log", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "workouts",
      icon: "🏃",
      title: "Workouts & Running",
      subtitle: "Choose strength, running, or both, plus units, layout, colors & schedule.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_workouts",
      defaultLayout: "data_grid",
      defaultAccent: "#14b8a6",
      steps: [
        {
          id: "core", title: "Activity Focus", desc: "Show workouts, running log, or both together.",
          fields: [
            { key: "sec_workouts_enabled", type: "toggle", label: "Enable Workouts & Running", defaultDesk: "true", defaultMob: "1" },
            { key: "workout_focus", type: "select", label: "Focus mode", defaultDesk: "both", defaultMob: "both", options: [["both", "Both Workouts & Running"], ["workouts", "Strength / Gym Workouts only"], ["running", "Running Log only"]] },
            { key: "distance_unit", type: "select", label: "Distance unit", defaultDesk: "mi", defaultMob: "mi", options: [["mi", "Miles (mi)"], ["km", "Kilometers (km)"]] },
          ],
        },
        makeStyleStep("workouts", "data_grid", "#14b8a6"),
        {
          id: "features", title: "Tracking Options", desc: "Customize vitals, rest days & PR tracking.",
          fields: [
            { key: "track_vitals_with_workouts", type: "toggle", label: "Show vitals (weight, resting HR, steps) alongside workouts", defaultDesk: "true", defaultMob: "1" },
            { key: "workout_track_prs", type: "toggle", label: "Highlight personal records & pace trends", defaultDesk: "true", defaultMob: "1" },
            { key: "workout_separate_running", type: "toggle", label: "Keep Running as its own top-level menu item", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("workouts", false, "17:00"),
        {
          id: "integrations", title: "Fitness Imports", desc: "Garmin, Stride & GPX/TCX import helpers.",
          fields: [
            { key: "workout_import_hints", type: "toggle", label: "Show quick CSV / GPX / TCX import shortcut", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "disc_golf",
      icon: "🥏",
      title: "Disc Golf",
      subtitle: "Player defaults, Live Round Scorecard, disc bag, layout, colors & GPS helper.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_disc_golf",
      defaultLayout: "data_grid",
      defaultAccent: "#eab308",
      steps: [
        {
          id: "core", title: "Player & Round Style", desc: "Personalize scorecards and bag tracking.",
          fields: [
            { key: "feature_disc_golf_enabled", type: "toggle", label: "Enable Disc Golf suite", defaultDesk: "true", defaultMob: "1" },
            { key: "dg_default_player", type: "text", label: "Default player name on scorecards", placeholder: "Your Name", defaultDesk: "", defaultMob: "" },
          ],
        },
        makeStyleStep("disc_golf", "data_grid", "#eab308"),
        {
          id: "features", title: "Scorecard & Bag Features", desc: "UDisc-style live rounds, discs & rotating holes.",
          fields: [
            { key: "dg_live_mode", type: "toggle", label: "Enable Live Round Scorecard mode on Mobile", defaultDesk: "true", defaultMob: "1" },
            { key: "dg_track_discs", type: "toggle", label: "Track disc bag, plastics & flight numbers", defaultDesk: "true", defaultMob: "1" },
            { key: "dg_track_putting", type: "toggle", label: "Track C1/C2 putts & scramble stats", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("disc_golf", false, "10:00"),
        {
          id: "integrations", title: "GPS & UDisc CSV", desc: "Optional live distance & CSV import settings.",
          fields: [
            { key: "dg_gps_enabled", type: "toggle", label: "Enable live GPS pin, tee & shot distance", help: "Uses device location during solo and collab room rounds.", defaultDesk: "true", defaultMob: "1" },
            { key: "dg_udisc_hint", type: "toggle", label: "Show quick UDisc CSV import shortcut", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "shopping",
      icon: "🛒",
      title: "Shopping List",
      subtitle: "Simple checklist vs. budgeted prices, optional smart pricing & tax, layout & colors.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_shopping",
      defaultLayout: "compact_list",
      defaultAccent: "#a855f7",
      steps: [
        {
          id: "core", title: "List Mode", desc: "Pick fast grocery checklist or full budgeted pricing.",
          fields: [
            { key: "sec_shopping_enabled", type: "toggle", label: "Enable Shopping List", defaultDesk: "true", defaultMob: "1" },
            { key: "shopping_simple_mode", type: "toggle", label: "Simple Checklist Mode (hide prices & totals)", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeStyleStep("shopping", "compact_list", "#a855f7"),
        {
          id: "features", title: "Checklist Behavior", desc: "Customize grouping, auto-clear & household sharing.",
          fields: [
            { key: "shopping_group_aisle", type: "toggle", label: "Group items by category / aisle", defaultDesk: "true", defaultMob: "1" },
            { key: "shopping_share_household", type: "toggle", label: "Share lists with Household members", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("shopping", false, "16:30"),
        {
          id: "prices", title: "Prices & Tax (optional)", desc: "Off keeps a plain list. Turn on to remember what you pay and see your trip total before you shop. It never touches your accounts.",
          fields: [
            { key: "feature_shopping_price_history_enabled", type: "toggle", label: "Smart pricing: remember prices, pre-fill them next time, estimate the trip total", defaultDesk: "false", defaultMob: "0" },
            { key: "shopping_tax_rate", type: "text", label: "Sales tax rate % (0 = don't add tax)", placeholder: "0", defaultDesk: "0", defaultMob: "0" },
          ],
        },
      ],
    },
    {
      id: "vault",
      icon: "🔐",
      title: "Safe & Password Vault",
      subtitle: "Unlock mode, auto-lock, rotation alerts, layout, colors & OS integration.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_vault",
      defaultLayout: "compact_list",
      defaultAccent: "#f43f5e",
      steps: [
        {
          id: "core", title: "Protection Mode", desc: "Link to your Online Account key or use a separate passphrase / PIN.",
          fields: [
            { key: "feature_vault_enabled", type: "toggle", label: "Enable Safe & Password Vault", defaultDesk: "true", defaultMob: "1" },
            { key: "vault_default_key_mode", type: "select", label: "Preferred unlock method", defaultDesk: "account_dek", defaultMob: "account_dek", options: [["account_dek", "Link to Online Account key (no extra password)"], ["passphrase", "Separate Master Passphrase (10+ chars recommended)"], ["pin", "Short 4+ digit PIN (with security warning)"]] },
          ],
        },
        makeStyleStep("vault", "compact_list", "#f43f5e"),
        {
          id: "features", title: "Auto-Lock & Alerts", desc: "Control lock timing & password health checks.",
          fields: [
            { key: "vault_auto_lock_mins", type: "select", label: "Auto-lock after inactivity", defaultDesk: "15", defaultMob: "15", options: [["5", "5 minutes"], ["15", "15 minutes"], ["30", "30 minutes"], ["60", "1 hour"], ["0", "Never (manual lock)"]] },
            { key: "vault_warn_days", type: "select", label: "Warranty / expiration warning window", defaultDesk: "60", defaultMob: "60", options: [["14", "14 days"], ["30", "30 days"], ["60", "60 days"], ["90", "90 days"]] },
            { key: "vault_copy_clear_secs", type: "select", label: "Clear clipboard notice timer", defaultDesk: "30", defaultMob: "30", options: [["15", "15 seconds"], ["30", "30 seconds"], ["60", "60 seconds"], ["0", "Off"]] },
          ],
        },
        makeReminderStep("vault", true, "10:00"),
        {
          id: "integrations", title: "Biometrics & Exports", desc: "Scoped biometric prompt & OS password manager format hints.",
          fields: [
            { key: "vault_bio_required", type: "toggle", label: "Require biometric verification when opening Vault (if enabled)", defaultDesk: "false", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "lockdown",
      icon: "🛡",
      title: "Lockdown Ledger",
      subtitle: "Instant privacy envelope, linked key mode, blur rules & protected scopes.",
      platforms: ["desktop"],
      flag: "setup_done_lockdown",
      defaultLayout: "focus_single",
      defaultAccent: "#64748b",
      steps: [
        {
          id: "core", title: "Lock Mode", desc: "Link Lockdown to your Online Account or use a separate passphrase.",
          fields: [
            { key: "feature_lockdown_enabled", type: "toggle", label: "Enable Lockdown Ledger", defaultDesk: "true" },
            { key: "lockdown_default_mode", type: "select", label: "Preferred key mode", defaultDesk: "account_dek", options: [["account_dek", "Link to Online Account key (auto-unlock when signed in)"], ["passphrase", "Separate Lockdown passphrase (+ optional local save)"]] },
          ],
        },
        makeStyleStep("lockdown", "focus_single", "#64748b"),
        {
          id: "features", title: "Privacy Behavior", desc: "Control blurring and hidden metrics while locked.",
          fields: [
            { key: "lockdown_blur_on_lock", type: "toggle", label: "Blur financial totals on overview cards while locked", defaultDesk: "true" },
            { key: "lockdown_auto_on_idle", type: "toggle", label: "Prompt to lock after long inactivity", defaultDesk: "false" },
          ],
        },
        makeReminderStep("lockdown", false, "22:00"),
        {
          id: "integrations", title: "Linked Account Behavior", desc: "Auto-unlock seamlessly when signed into Mode A Single-Password.",
          fields: [
            { key: "lockdown_auto_unlock_linked", type: "toggle", label: "Auto-unlock linked Lockdown when Online Account unlocks", defaultDesk: "true" },
          ],
        },
      ],
    },
    {
      id: "household",
      icon: "👥",
      title: "Household & Joint",
      subtitle: "Solo vs. local second member vs. linked online account, bill split wording & layout.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_household",
      defaultLayout: "airy_cards",
      defaultAccent: "#3b82f6",
      steps: [
        {
          id: "core", title: "Household Mode", desc: "Keep things solo, add a local person, or link a separate online account.",
          fields: [
            { key: "feature_joint_enabled", type: "toggle", label: "Enable Household & Shared features", defaultDesk: "true", defaultMob: "1" },
            { key: "household_mode", type: "select", label: "Sharing setup", defaultDesk: "local", defaultMob: "local", options: [["off", "Solo (hide member pickers everywhere)"], ["local", "Local second household member"], ["online", "Link a separate online account on this server"], ["both", "Both local members & linked online accounts"]] },
          ],
        },
        makeStyleStep("household", "airy_cards", "#3b82f6"),
        {
          id: "features", title: "Splitting & Assignments", desc: "Choose plain-English split wording & per-person pickers.",
          fields: [
            { key: "household_split_style", type: "select", label: "Default bill split calculation", defaultDesk: "full", defaultMob: "full", options: [["full", "Full bill amount (entire charge counts)"], ["share", "Only your share (bill ÷ # people)"]] },
            { key: "household_assign_tx", type: "toggle", label: "Allow assigning transactions & subscriptions per person", defaultDesk: "true", defaultMob: "1" },
            { key: "household_assign_jobs", type: "toggle", label: "Allow assigning jobs & shifts per person", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("household", false, "19:00"),
        {
          id: "integrations", title: "Shared Modules", desc: "Sync shared shopping & bills cleanly across members.",
          fields: [
            { key: "household_share_shopping", type: "toggle", label: "Share Shopping Lists across household", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "school",
      icon: "🎓",
      title: "School & Assignments",
      subtitle: "GPA calculator, courses, loan sync, layout, colors & assignment reminders.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_school",
      defaultLayout: "airy_cards",
      defaultAccent: "#a855f7",
      steps: [
        {
          id: "core", title: "Academic Setup", desc: "Configure school tracking & GPA calculation.",
          fields: [
            { key: "sec_school_enabled", type: "toggle", label: "Enable School & Assignments", defaultDesk: "true", defaultMob: "1" },
            { key: "school_term_style", type: "select", label: "Term system", defaultDesk: "semester", defaultMob: "semester", options: [["semester", "Semesters"], ["quarter", "Quarters"], ["trimester", "Trimesters"], ["rolling", "Trade / Self-paced / Rolling"]] },
          ],
        },
        makeStyleStep("school", "airy_cards", "#a855f7"),
        {
          id: "features", title: "Grades & Loans", desc: "Automate GPA & student aid tracking.",
          fields: [
            { key: "school_track_gpa", type: "toggle", label: "Calculate semester & cumulative GPA automatically", defaultDesk: "true", defaultMob: "1" },
            { key: "school_link_loans", type: "toggle", label: "Roll tuition & aid into linked loan accounts", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("school", true, "16:00", [
          { key: "school_due_lead_days", type: "select", label: "Assignment reminder lead time", defaultDesk: "2", defaultMob: "2", options: [["0", "Day due"], ["1", "1 day before"], ["2", "2 days before"], ["5", "5 days before"]] },
        ]),
        {
          id: "integrations", title: "Daily Flow", desc: "Surface assignments directly where you plan your day.",
          fields: [
            { key: "school_checkin_due", type: "toggle", label: "Show upcoming assignments inside Daily Check-In", defaultDesk: "true", defaultMob: "1" },
          ],
        },
      ],
    },
    {
      id: "sync",
      icon: "🔄",
      title: "Cloud Sync & Backups",
      subtitle: "Quiet smart auto-merge, encrypted backups, offline reminders & update checks.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_sync",
      defaultLayout: "airy_cards",
      defaultAccent: "#0ea5e9",
      steps: [
        {
          id: "core", title: "Sync Mode", desc: "Use zero-knowledge cloud sync or stay 100% local-only.",
          fields: [
            { key: "feature_sync_enabled", type: "toggle", label: "Enable Sync & Online Account features", defaultDesk: "true", defaultMob: "1" },
            { key: "auto_push_edits", type: "toggle", label: "Automatically sync edits while online & unlocked", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeStyleStep("sync", "airy_cards", "#0ea5e9"),
        {
          id: "features", title: "Conflict & Merge Style", desc: "Keep sync calm and distraction-free with full logs & backups.",
          fields: [
            { key: "sync_quiet_merge", type: "toggle", label: "Quiet smart auto-merge (no popups except ambiguous vault/password clashes)", defaultDesk: "true", defaultMob: "1" },
            { key: "sync_backup_before_merge", type: "toggle", label: "Save automatic pre-merge backup before applying remote changes", defaultDesk: "true", defaultMob: "1" },
          ],
        },
        makeReminderStep("sync", true, "12:00", [
          { key: "backup_remind_days", type: "select", label: "Offline JSON backup reminder interval", defaultDesk: "14", defaultMob: "14", options: [["7", "Every 7 days"], ["14", "Every 14 days (recommended)"], ["30", "Every 30 days"], ["0", "Mute reminders"]] },
        ]),
        {
          id: "integrations", title: "Updater & Retention", desc: "Stay informed without being spammed.",
          fields: [
            { key: "hide_update_popup", type: "toggle", label: "Mute launch update pop-up notifications", defaultDesk: "false", defaultMob: "0" },
          ],
        },
      ],
    },
    {
      id: "bills",
      icon: "↻",
      title: "Bills & Subscriptions",
      subtitle: "Variable bill averaging, renewal alerts, Pay-in-4 display, layout & colors.",
      platforms: ["desktop", "mobile"],
      flag: "setup_v2_done_bills",
      defaultLayout: "compact_list",
      defaultAccent: "#f59e0b",
      steps: [
        { id: "core", title: "Bill Style", desc: "Choose how fixed and variable bills behave.", fields: [
          { key: "sec_bills_enabled", type: "toggle", label: "Enable Bills & Subscriptions tracking", defaultDesk: "true", defaultMob: "1" },
          { key: "variable_bills_avg", type: "toggle", label: "Show rolling average on variable bills (electric, gas, water)", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeStyleStep("bills", "compact_list", "#f59e0b"),
        { id: "features", title: "Tracking Options", desc: "Auto-deduct & installment settings.", fields: [
          { key: "auto_process_subscriptions", type: "toggle", label: "Auto-log recurring charges when due date passes", defaultDesk: "false", defaultMob: "0" },
          { key: "bills_show_annual_total", type: "toggle", label: "Show annualized total cost per subscription", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeReminderStep("bills", true, "09:00", [
          { key: "bills_due_lead_days", type: "select", label: "Alert lead time before due date", defaultDesk: "3", defaultMob: "3", options: [["0", "Day due"], ["1", "1 day before"], ["3", "3 days before"], ["7", "1 week before"]] },
        ]),
        { id: "integrations", title: "Check-In & Budget", desc: "Surface upcoming bills where you look daily.", fields: [
          { key: "checkin_include_bills", type: "toggle", label: "Show upcoming bills inside Daily Check-In", defaultDesk: "true", defaultMob: "1" },
        ]},
      ],
    },
    {
      id: "goals",
      icon: "🎯",
      title: "Savings & Debt Goals",
      subtitle: "Progress display, linked accounts, milestone alerts, layout & colors.",
      platforms: ["desktop", "mobile"],
      flag: "setup_v2_done_goals",
      defaultLayout: "airy_cards",
      defaultAccent: "#00c805",
      steps: [
        { id: "core", title: "Goal Mode", desc: "Customize how goals calculate progress.", fields: [
          { key: "sec_goals_enabled", type: "toggle", label: "Enable Goals tracking", defaultDesk: "true", defaultMob: "1" },
          { key: "finance_link_goals", type: "toggle", label: "Link goals directly to live account balances", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeStyleStep("goals", "airy_cards", "#00c805"),
        { id: "features", title: "Milestones", desc: "Display options for payoff & savings goals.", fields: [
          { key: "goals_show_eta", type: "toggle", label: "Show estimated completion date / monthly pace", defaultDesk: "true", defaultMob: "1" },
          { key: "goals_show_pct", type: "toggle", label: "Show percentage bars on goal cards", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeReminderStep("goals", false, "10:00"),
      ],
    },
    {
      id: "investments",
      icon: "📈",
      title: "Investments & Retirement",
      subtitle: "401k, IRA, Roth & brokerage display, net-worth integration, layout & colors.",
      platforms: ["desktop", "mobile"],
      flag: "setup_v2_done_investments",
      defaultLayout: "data_grid",
      defaultAccent: "#14b8a6",
      steps: [
        { id: "core", title: "Portfolio Setup", desc: "Choose how investments integrate with your finances.", fields: [
          { key: "sec_investments_enabled", type: "toggle", label: "Enable Investments, 401k & IRA tracking", defaultDesk: "true", defaultMob: "1" },
          { key: "finance_track_investments", type: "toggle", label: "Include retirement & brokerage in total Net Worth", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeStyleStep("investments", "data_grid", "#14b8a6"),
        { id: "features", title: "Display Preferences", desc: "Contribution tracking & gain/loss details.", fields: [
          { key: "inv_show_cost_basis", type: "toggle", label: "Show cost basis & unrealized gain/loss", defaultDesk: "true", defaultMob: "1" },
          { key: "inv_track_ira_cap", type: "toggle", label: "Track annual IRA / 401k contribution progress", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeReminderStep("investments", false, "16:30"),
      ],
    },
    {
      id: "taxes",
      icon: "🧾",
      title: "Paystubs & Taxes",
      subtitle: "W-2/1099 tracking, tax season indicator, mileage rollup, layout & colors.",
      platforms: ["desktop"],
      flag: "setup_v2_done_taxes",
      defaultLayout: "data_grid",
      defaultAccent: "#64748b",
      steps: [
        { id: "core", title: "Tax Profile", desc: "Match your primary income & filing style.", fields: [
          { key: "sec_taxes_enabled", type: "toggle", label: "Enable Paystubs & Tax Center", defaultDesk: "true" },
          { key: "tax_filing_profile", type: "select", label: "Income profile", defaultDesk: "mixed", options: [["w2", "W-2 Employee"], ["1099", "1099 / Gig / Self-Employed"], ["mixed", "Mixed W-2 + 1099"]] },
        ]},
        makeStyleStep("taxes", "data_grid", "#64748b"),
        { id: "features", title: "Tax Helpers", desc: "Year-round estimate & deduction flags.", fields: [
          { key: "gig_feed_tax_center", type: "toggle", label: "Roll gig mileage & 1099 earnings into Tax Center", defaultDesk: "true" },
          { key: "tax_season_banner", type: "toggle", label: "Highlight Tax Center during tax season", defaultDesk: "true" },
        ]},
        makeReminderStep("taxes", false, "09:00"),
      ],
    },
    {
      id: "credit",
      icon: "📊",
      title: "Credit Score & Monitoring",
      subtitle: "Score tracking, utilization warnings, layout & colors.",
      platforms: ["desktop", "mobile"],
      flag: "setup_v2_done_credit",
      defaultLayout: "airy_cards",
      defaultAccent: "#3b82f6",
      steps: [
        { id: "core", title: "Tracking Mode", desc: "Manual log or optional experimental monitoring hook.", fields: [
          { key: "sec_credit_enabled", type: "toggle", label: "Enable Credit Score tracking", defaultDesk: "true", defaultMob: "1" },
          { key: "show_credit_utilization", type: "toggle", label: "Show credit utilization gauges & tips", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeStyleStep("credit", "airy_cards", "#3b82f6"),
        { id: "features", title: "Thresholds", desc: "Alert before utilization hurts your score.", fields: [
          { key: "credit_util_warn_pct", type: "select", label: "Warn when card utilization exceeds", defaultDesk: "30", defaultMob: "30", options: [["10", "10%"], ["20", "20%"], ["30", "30% (recommended)"], ["50", "50%"]] },
        ]},
        makeReminderStep("credit", false, "10:00"),
      ],
    },
    {
      id: "running",
      icon: "🏃",
      title: "Running Log",
      subtitle: "Standalone distance/pace preferences, shoes/PRs, layout, colors & CSV imports.",
      platforms: ["desktop", "mobile"],
      flag: "setup_v2_done_running",
      defaultLayout: "data_grid",
      defaultAccent: "#0ea5e9",
      steps: [
        { id: "core", title: "Units & Placement", desc: "Independent settings for your Running Log.", fields: [
          { key: "sec_running_enabled", type: "toggle", label: "Enable Running Log", defaultDesk: "true", defaultMob: "1" },
          { key: "distance_unit", type: "select", label: "Distance unit", defaultDesk: "mi", defaultMob: "mi", options: [["mi", "Miles (mi)"], ["km", "Kilometers (km)"]] },
        ]},
        makeStyleStep("running", "data_grid", "#0ea5e9"),
        { id: "features", title: "Stats & Pace", desc: "Choose running metrics displayed on cards.", fields: [
          { key: "running_show_pace", type: "toggle", label: "Show average pace & splits", defaultDesk: "true", defaultMob: "1" },
          { key: "running_track_prs", type: "toggle", label: "Highlight 5K / 10K / distance PRs", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeReminderStep("running", false, "07:00"),
      ],
    },
    {
      id: "calendar",
      icon: "📅",
      title: "Calendar & Planner",
      subtitle: "Week start, shown event types (bills, shifts, meds, school), layout & colors.",
      platforms: ["desktop", "mobile"],
      flag: "setup_v2_done_calendar",
      defaultLayout: "airy_cards",
      defaultAccent: "#3b82f6",
      steps: [
        { id: "core", title: "Calendar Defaults", desc: "Choose how weeks and days line up.", fields: [
          { key: "sec_calendar_enabled", type: "toggle", label: "Enable Calendar & Weekly Planner", defaultDesk: "true", defaultMob: "1" },
          { key: "week_start", type: "select", label: "First day of week", defaultDesk: "sunday", defaultMob: "sunday", options: [["sunday", "Sunday"], ["monday", "Monday"]] },
        ]},
        makeStyleStep("calendar", "airy_cards", "#3b82f6"),
        { id: "features", title: "Visible Event Layers", desc: "Pick what appears on your calendar. You can change these anytime in Settings → Integrations.", fields: [
          { key: "cal_show_bills", type: "toggle", label: "Show upcoming bills & debt due dates", defaultDesk: "true", defaultMob: "1" },
          { key: "cal_show_subscriptions", type: "toggle", label: "Show subscription renewals", defaultDesk: "true", defaultMob: "1" },
          { key: "cal_show_paydays", type: "toggle", label: "Show paydays", defaultDesk: "true", defaultMob: "1" },
          { key: "cal_show_transactions", type: "toggle", label: "Show individual bank transactions (can get busy)", defaultDesk: "true", defaultMob: "1" },
          { key: "cal_show_shifts", type: "toggle", label: "Show work shifts & gig days", defaultDesk: "true", defaultMob: "1" },
          { key: "cal_show_school", type: "toggle", label: "Show assignments & class schedule", defaultDesk: "true", defaultMob: "1" },
          { key: "cal_show_workouts", type: "toggle", label: "Show workouts & runs", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeReminderStep("calendar", false, "08:00"),
      ],
    },
    {
      id: "routines",
      icon: "☑",
      title: "Routines, Tasks & Reminders",
      subtitle: "Streaks, morning/evening routine grouping, layout, colors & alerts.",
      platforms: ["desktop", "mobile"],
      flag: "setup_v2_done_routines",
      defaultLayout: "compact_list",
      defaultAccent: "#14b8a6",
      steps: [
        { id: "core", title: "Routine Style", desc: "Organize tasks and daily habits.", fields: [
          { key: "sec_routines_enabled", type: "toggle", label: "Enable Routines, Tasks & Reminders", defaultDesk: "true", defaultMob: "1" },
          { key: "routines_show_streaks", type: "toggle", label: "Track completion streaks", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeStyleStep("routines", "compact_list", "#14b8a6"),
        { id: "features", title: "Completion Behavior", desc: "Control auto-reset and sorting.", fields: [
          { key: "routines_hide_done", type: "toggle", label: "Collapse completed items until tomorrow", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeReminderStep("routines", true, "08:30"),
      ],
    },
    {
      id: "notes",
      icon: "📝",
      title: "Notes & Folders",
      subtitle: "Default folder view, account linking, layout & colors.",
      platforms: ["desktop"],
      flag: "setup_v2_done_notes",
      defaultLayout: "airy_cards",
      defaultAccent: "#eab308",
      steps: [
        { id: "core", title: "Note Style", desc: "Keep notes clean and easy to search.", fields: [
          { key: "sec_notes_enabled", type: "toggle", label: "Enable Notes", defaultDesk: "true" },
          { key: "notes_allow_account_links", type: "toggle", label: "Allow linking notes to accounts", defaultDesk: "true" },
        ]},
        makeStyleStep("notes", "airy_cards", "#eab308"),
        { id: "features", title: "Editor Options", desc: "Compact list vs. preview cards.", fields: [
          { key: "notes_show_previews", type: "toggle", label: "Show text preview snippet on note cards", defaultDesk: "true" },
        ]},
      ],
    },
    {
      id: "vehicles",
      icon: "🚘",
      title: "Vehicles & Maintenance",
      subtitle: "Odometer tracking, service reminders, gig integration, layout & colors.",
      platforms: ["desktop", "mobile"],
      flag: "setup_v2_done_vehicles",
      defaultLayout: "airy_cards",
      defaultAccent: "#f97316",
      steps: [
        { id: "core", title: "Vehicle Defaults", desc: "Track oil changes, tires, registration & mileage.", fields: [
          { key: "sec_vehicles_enabled", type: "toggle", label: "Enable Vehicles & Maintenance", defaultDesk: "true", defaultMob: "1" },
          { key: "distance_unit", type: "select", label: "Odometer unit", defaultDesk: "mi", defaultMob: "mi", options: [["mi", "Miles (mi)"], ["km", "Kilometers (km)"]] },
        ]},
        makeStyleStep("vehicles", "airy_cards", "#f97316"),
        { id: "features", title: "Service Tracking", desc: "Keep maintenance logs linked cleanly.", fields: [
          { key: "gig_link_vehicle", type: "toggle", label: "Update odometer from gig driving logs", defaultDesk: "true", defaultMob: "1" },
        ]},
        makeReminderStep("vehicles", true, "10:00"),
      ],
    },
    {
      id: "analytics",
      icon: "💽",
      title: "My Data, Storage & Analytics",
      subtitle: "Storage breakdown, chart density, backup reminders, layout & colors.",
      platforms: ["desktop", "mobile"],
      flag: "setup_v2_done_analytics",
      defaultLayout: "data_grid",
      defaultAccent: "#a855f7",
      steps: [
        { id: "core", title: "Analytics View", desc: "Choose how detailed storage & data reports appear.", fields: [
          { key: "analytics_show_empty_tables", type: "toggle", label: "Show empty tables in storage breakdown", defaultDesk: "false", defaultMob: "0" },
        ]},
        makeStyleStep("analytics", "data_grid", "#a855f7"),
        makeReminderStep("analytics", true, "12:00", [
          { key: "backup_remind_days", type: "select", label: "Offline backup reminder interval", defaultDesk: "14", defaultMob: "14", options: [["7", "Every 7 days"], ["14", "Every 14 days"], ["30", "Every 30 days"], ["0", "Mute reminders"]] },
        ]),
      ],
    },
    {
      id: "appearance",
      icon: "🎨",
      title: "Appearance & Global Look",
      subtitle: "Global depth, polarity, accent color, focus level & update notifications.",
      platforms: ["desktop", "mobile"],
      flag: "setup_done_appearance",
      defaultLayout: "airy_cards",
      defaultAccent: "",
      steps: [
        {
          id: "core", title: "Depth & Polarity", desc: "Pick how simple or data-rich LifeLedger feels globally.",
          fields: [
            { key: "default_depth", mobileKey: "mode", type: "select", label: "Default data depth", defaultDesk: "basic", defaultMob: "basic", options: [["simple", "Simple (kid-friendly, minimal)"], ["basic", "Basic (recommended everyday)"], ["advanced", "Advanced (all controls & stats)"], ["analyst", "Analyst (max density & charts)"]] },
            { key: "default_polarity", type: "select", label: "Light / Dark polarity", defaultDesk: "dark", defaultMob: "dark", options: [["dark", "Dark"], ["light", "Light"]] },
          ],
        },
        makeStyleStep("appearance", "airy_cards", ""),
        {
          id: "features", title: "Interactivity & Focus", desc: "Fine-tune notifications & chrome clutter.",
          fields: [
            { key: "focus_level", type: "select", label: "Global Focus Level (1–5)", defaultDesk: "3", defaultMob: "3", options: [["1", "1 — Silent"], ["2", "2 — Calm"], ["3", "3 — Balanced"], ["4", "4 — Active"], ["5", "5 — High Focus"]] },
            { key: "hide_update_popup", type: "toggle", label: "Mute launch update pop-ups", defaultDesk: "false", defaultMob: "0" },
          ],
        },
      ],
    },
  ];

  function getWizard(id) { return WIZARDS.find((w) => w.id === id) || null; }
  function listWizards(platform) { return platform ? WIZARDS.filter((w) => w.platforms.includes(platform)) : WIZARDS.slice(); }
  function isDone(id, settingsGetter) {
    const w = getWizard(id);
    if (!w) return true;
    const sk = secKeys(id);
    const v = settingsGetter ? settingsGetter(sk.done) : "";
    return v === "1" || v === "true" || v === true;
  }
  function markAllDonePatch(platform) {
    const out = {};
    listWizards(platform).forEach((w) => { out[secKeys(w.id).done] = "1"; });
    return out;
  }
  function resetAllDonePatch(platform) {
    const out = {};
    listWizards(platform).forEach((w) => { out[secKeys(w.id).done] = "0"; });
    return out;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function getLayoutLabel(id) {
    const hit = SECTION_LAYOUTS.find((l) => l.id === id);
    return hit ? hit.label : "Airy Cards";
  }

  function renderBannerHtml(id, { isMobile = false, blankHint = "" } = {}) {
    const w = getWizard(id);
    if (!w) return "";
    if (isMobile) {
      return `
        <div class="m-fw-banner" role="note">
          <span class="m-fw-banner-txt">${esc(w.icon)} Set up <strong>${esc(w.title)}</strong></span>
          <div class="m-fw-banner-acts">
            <button type="button" class="m-fw-banner-go" data-fw-open="${esc(w.id)}">Setup</button>
            <button type="button" class="m-fw-banner-x" data-fw-skip="${esc(w.id)}" aria-label="Dismiss setup banner">×</button>
          </div>
        </div>
      `;
    }
    return `
      <div class="card fw-banner">
        <div class="fw-banner-row">
          <div class="fw-banner-copy">
            <div class="fw-banner-title">${esc(w.icon)} Interactive Setup: ${esc(w.title)} <span class="badge badge-blue">${w.steps.length} quick steps</span></div>
            <div class="muted fw-banner-sub">${esc(blankHint || w.subtitle)} <strong style="color:var(--green,#00c805)">✓ Safe — never overwrites existing data.</strong></div>
          </div>
          <div class="fw-banner-btns">
            <button type="button" class="btn btn-primary btn-sm" data-fw-open="${esc(w.id)}">✨ Start Guided Setup</button>
            <button type="button" class="btn btn-ghost btn-sm" data-fw-skip="${esc(w.id)}">Don't Ask Again</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderFieldHtml(f, { isMobile = false, getVal } = {}) {
    const k = isMobile && f.mobileKey ? f.mobileKey : f.key;
    const def = isMobile && f.defaultMob != null ? f.defaultMob : f.defaultDesk;
    const cur = getVal ? getVal(k, def) : def;

    if (f.type === "layout") {
      return `
        <div class="${isMobile ? "m-field" : "form-field full"}">
          <label>${esc(f.label)}</label>
          <div class="fw-layout-grid" data-fw-group="${esc(k)}">
            ${SECTION_LAYOUTS.map((l) => `
              <button type="button" class="fw-layout-card ${cur === l.id ? "active" : ""}" data-fw-pick="${esc(k)}" data-fw-val="${esc(l.id)}">
                <span class="fw-layout-ico">${esc(l.icon)}</span>
                <strong>${esc(l.label)}</strong>
                <span class="fw-layout-desc">${esc(l.desc)}</span>
              </button>
            `).join("")}
          </div>
          <input type="hidden" name="${esc(k)}" value="${esc(cur)}" />
        </div>`;
    }
    if (f.type === "density") {
      return `
        <div class="${isMobile ? "m-field" : "form-field full"}">
          <label>${esc(f.label)}</label>
          <div class="fw-density-row">
            ${SECTION_DENSITIES.map((d) => `<button type="button" class="fw-pill-pick ${cur === d.id ? "active" : ""}" data-fw-pick="${esc(k)}" data-fw-val="${esc(d.id)}">${esc(d.label)}</button>`).join("")}
          </div>
          <input type="hidden" name="${esc(k)}" value="${esc(cur)}" />
        </div>`;
    }
    if (f.type === "accent") {
      const isCustom = cur && !ACCENT_SWATCHES.some((s) => s.hex === cur);
      return `
        <div class="${isMobile ? "m-field" : "form-field full"}">
          <label>${esc(f.label)}</label>
          <div class="fw-swatches">
            ${ACCENT_SWATCHES.map((s) => `
              <button type="button" class="fw-swatch ${cur === s.hex ? "active" : ""} ${!s.hex ? "is-global" : ""}" data-fw-pick="${esc(k)}" data-fw-val="${esc(s.hex)}" title="${esc(s.label)}" ${s.hex ? `style="background:${esc(s.hex)}"` : ""}>${!s.hex ? "G" : ""}</button>
            `).join("")}
            <label class="fw-swatch-custom ${isCustom ? "active" : ""}" title="Custom Color">
              <span>+</span>
              <input type="color" data-fw-color-for="${esc(k)}" value="${esc(/^#[0-9a-f]{6}$/i.test(cur) ? cur : "#3b82f6")}" />
            </label>
          </div>
          <input type="hidden" name="${esc(k)}" value="${esc(cur)}" />
        </div>`;
    }
    if (f.type === "toggle") {
      const checked = cur === true || cur === "1" || cur === "true";
      if (isMobile) {
        return `<label class="m-toggle-row" style="padding:4px 0;min-height:auto"><input type="checkbox" class="m-row-check" name="${esc(k)}" ${checked ? "checked" : ""} /><span><strong>${esc(f.label)}</strong>${f.help ? `<div class="m-row-sub">${esc(f.help)}</div>` : ""}</span></label>`;
      }
      return `<div class="form-field full"><label class="checkbox-row" style="align-items:flex-start;gap:8px"><input type="checkbox" name="${esc(k)}" ${checked ? "checked" : ""} /><span><strong>${esc(f.label)}</strong>${f.help ? `<div class="muted" style="font-size:11.5px;font-weight:400">${esc(f.help)}</div>` : ""}</span></label></div>`;
    }
    if (f.type === "select") {
      const opts = (f.options || []).map(([val, lbl]) => `<option value="${esc(val)}" ${String(cur) === String(val) ? "selected" : ""}>${esc(lbl)}</option>`).join("");
      return `<div class="${isMobile ? "m-field" : "form-field full"}"><label>${esc(f.label)}</label><select class="${isMobile ? "m-select" : ""}" name="${esc(k)}">${opts}</select></div>`;
    }
    if (f.type === "time") {
      return `<div class="${isMobile ? "m-field" : "form-field full"}"><label>${esc(f.label)}</label><input type="time" class="${isMobile ? "m-input" : ""}" name="${esc(k)}" value="${esc(cur || "09:00")}" /></div>`;
    }
    return `<div class="${isMobile ? "m-field" : "form-field full"}"><label>${esc(f.label)}</label><input class="${isMobile ? "m-input" : ""}" name="${esc(k)}" value="${esc(cur || "")}" placeholder="${esc(f.placeholder || "")}" /></div>`;
  }

  function renderPreviewHtml(sectionId, vals) {
    const sk = secKeys(sectionId);
    const w = getWizard(sectionId) || { icon: "✨", title: sectionId };
    const layout = vals[sk.layout] || "airy_cards";
    const density = vals[sk.density] || "standard";
    const accent = vals[sk.accent] || "";
    const styleAttr = accent ? `style="--fw-prev-accent:${esc(accent)}"` : "";
    return `
      <div class="fw-preview" data-prev-layout="${esc(layout)}" data-prev-density="${esc(density)}" ${styleAttr}>
        <div class="fw-preview-hdr">
          <span>${esc(w.icon)} <strong>${esc(w.title)}</strong> Preview</span>
          <span class="fw-preview-tag">${esc(getLayoutLabel(layout))} • ${esc(density)}</span>
        </div>
        <div class="fw-preview-body">
          <div class="fw-preview-card"><strong>Sample Item A</strong><span>Live accent &amp; spacing</span></div>
          <div class="fw-preview-card"><strong>Sample Item B</strong><span>Matches chosen layout</span></div>
          <div class="fw-preview-card"><strong>Sample Item C</strong><span>Saved per section</span></div>
        </div>
      </div>
    `;
  }

  function renderFormFieldsHtml(id, opts = {}) {
    const w = getWizard(id);
    if (!w) return "";
    return w.steps.flatMap((st) => st.fields)
      .filter((f) => !(opts.isMobile && f.desktopOnly))
      .map((f) => renderFieldHtml(f, opts))
      .join("");
  }

  function extractFormValues(id, formEl, { isMobile = false } = {}) {
    const w = getWizard(id);
    if (!w || !formEl) return {};
    const out = {};
    w.steps.flatMap((st) => st.fields).forEach((f) => {
      if (isMobile && f.desktopOnly) return;
      const k = isMobile && f.mobileKey ? f.mobileKey : f.key;
      const input = formEl.elements && formEl.elements[k];
      if (!input) return;
      if (f.type === "toggle") out[k] = input.checked ? (isMobile ? "1" : "true") : (isMobile ? "0" : "false");
      else out[k] = String(input.value || "");
    });
    out[secKeys(id).done] = "1";
    return out;
  }

  function captureStepInputs(step, containerEl, draft, { isMobile = false } = {}) {
    if (!step || !containerEl) return;
    (step.fields || []).forEach((f) => {
      if (isMobile && f.desktopOnly) return;
      const k = isMobile && f.mobileKey ? f.mobileKey : f.key;
      const input = containerEl.querySelector(`[name="${k}"]`);
      if (!input) return;
      if (f.type === "toggle") draft[k] = input.checked ? (isMobile ? "1" : "true") : (isMobile ? "0" : "false");
      else draft[k] = String(input.value || "");
    });
  }

  function getDefaultDraft(id, getVal, { isMobile = false } = {}) {
    const w = getWizard(id);
    const d = {};
    if (!w) return d;
    w.steps.flatMap((st) => st.fields).forEach((f) => {
      if (isMobile && f.desktopOnly) return;
      const k = isMobile && f.mobileKey ? f.mobileKey : f.key;
      const def = isMobile && f.defaultMob != null ? f.defaultMob : f.defaultDesk;
      const cur = getVal ? getVal(k, def) : def;
      d[k] = cur != null ? String(cur) : "";
    });
    return d;
  }

  function hexToRgba(hex, alpha) {
    if (!/^#[0-9a-f]{6}$/i.test(hex || "")) return "";
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  root.LifeLedgerFeatureWizards = {
    WIZARD_VERSION,
    SECTION_LAYOUTS,
    SECTION_DENSITIES,
    ACCENT_SWATCHES,
    REGIONAL_PRESETS,
    REGIONAL_FIELDS,
    GOAL_PRESETS,
    WIZARDS,
    secKeys,
    getWizard,
    listWizards,
    isDone,
    markAllDonePatch,
    resetAllDonePatch,
    getLayoutLabel,
    renderBannerHtml,
    renderFieldHtml,
    renderPreviewHtml,
    renderFormFieldsHtml,
    extractFormValues,
    captureStepInputs,
    getDefaultDraft,
    hexToRgba,
  };
})(typeof window !== "undefined" ? window : globalThis);
