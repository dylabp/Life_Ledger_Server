/* LifeLedger module catalog: every main app and its sub-tabs, in one place.
 *
 * A "module" is a main app (Health & Wellness, School, Disc Golf, ...) plus its sub-tabs (Meds, Sleep,
 * Homework, Rounds, ...). The desktop sidebar drawers, the top-bar category dropdown, the Health tab
 * bar and the Home / sidebar shortcuts all read THIS list, so no surface hard-codes children.
 * Shared with the mobile PWA (package_pwa.py copies it). Pure data + tiny helpers, no DOM, no deps.
 *
 * App fields: treeKey = the sidebar drawer (.nav-tree-children[data-tree-children]); null = the app has no
 *   drawer and its sub-tabs only appear as in-page tabs (e.g. Accounts & Debts > Credit).
 * Sub fields
 *   key      unique inside the app (shortcut ids are "<app>.<sub>", e.g. "health.meds")
 *   desktop  { view, tab?, tabAlso? }  the desktop view; `tab` is the app's own state.*Tab value
 *   mobile   { tab, attrs? } | null    the mobile tab (+ extra data-* attributes); null = no direct mobile target
 *   gate     which existing switch turns it on (never deletes data when off):
 *              sec  : disabled_sections key that must NOT be disabled
 *              on   : setting that is on unless it equals "false"
 *              opt  : setting that must equal "true" (off by default)
 *              fit  : "workouts" = hidden when fitness_nav_mode is running_only
 */
(function (root) {
  "use strict";

  var MODULES = [
    {
      key: "health", label: "Health & Wellness", icon: "♥", sbKey: "tree:wellness", treeKey: "wellness",
      desktop: { view: "wellness", tab: "metrics" }, mobile: { tab: "wellness" },
      subs: [
        { key: "overview", label: "Overview", icon: "♥", desktop: { view: "wellness", tab: "metrics" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="overview"' }, gate: { sec: "wellness" } },
        { key: "sleep", label: "Sleep", icon: "😴", desktop: { view: "wellness", tab: "sleep" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="sleep"' }, gate: { sec: "wellness", on: "wellness_sleep_enabled" }, group: "tracking" },
        { key: "activity", label: "Activity & Steps", icon: "👣", desktop: { view: "wellness", tab: "activity" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="activity"' }, gate: { sec: "wellness", on: "wellness_steps_enabled" }, group: "tracking" },
        { key: "body", label: "Body & Weight", icon: "⚖️", desktop: { view: "wellness", tab: "body" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="body"' }, gate: { sec: "wellness", on: "wellness_weight_enabled" }, group: "tracking" },
        { key: "hydration", label: "Hydration", icon: "💧", desktop: { view: "wellness", tab: "hydration" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="hydration"' }, gate: { sec: "wellness", on: "wellness_hydration_enabled" }, group: "tracking" },
        { key: "mood", label: "Mood & Energy", icon: "🙂", desktop: { view: "wellness", tab: "mood" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="mood"' }, gate: { sec: "wellness", on: "wellness_mood_enabled" }, group: "tracking" },
        { key: "workouts", label: "Workouts & Plans", icon: "💪", desktop: { view: "wellness", tab: "workouts", tabAlso: "plans" }, mobile: { tab: "workouts" }, gate: { sec: "wellness", fit: "workouts" } },
        { key: "supplements", label: "Supplements", icon: "🧪", desktop: { view: "wellness", tab: "supplements" }, mobile: null, gate: { sec: "wellness", opt: "wellness_supplements_enabled" } },
        { key: "contacts", label: "Contact lenses", icon: "👁", desktop: { view: "wellness", tab: "lenses" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="lenses"' }, gate: { sec: "wellness", opt: "feature_contact_lens_enabled" } },
        { key: "meds", label: "Medications", icon: "💊", desktop: { view: "medications" }, mobile: { tab: "meds" }, gate: { sec: "medications" } },
        { key: "cycle", label: "Cycle Tracker", icon: "🌸", desktop: { view: "cycle_tracker" }, mobile: null, gate: { opt: "feature_cycle_tracker_enabled" } },
        { key: "diet", label: "Diet Tracker", icon: "🥗", desktop: { view: "diet_tracker" }, mobile: null, gate: { opt: "feature_diet_tracker_enabled" } },
      ],
    },
    {
      key: "school", label: "School & Homework", icon: "🎓", sbKey: "tree:school", treeKey: "school",
      desktop: { view: "school", tab: "overview" }, mobile: { tab: "school" },
      subs: [
        { key: "overview", label: "Overview", icon: "🎓", desktop: { view: "school", tab: "overview" }, mobile: { tab: "school", attrs: 'data-m-school-sub="overview"' }, gate: { sec: "school" } },
        { key: "assignments", label: "Homework", icon: "📝", desktop: { view: "school", tab: "assignments" }, mobile: { tab: "school", attrs: 'data-m-school-sub="assignments"' }, gate: { sec: "assignments" } },
        { key: "schedule", label: "Schedule", icon: "🗓", desktop: { view: "school", tab: "schedule" }, mobile: { tab: "school", attrs: 'data-m-school-sub="schedule"' }, gate: { sec: "school" } },
        { key: "classes", label: "Classes", icon: "📚", desktop: { view: "school", tab: "classes" }, mobile: { tab: "school", attrs: 'data-m-school-sub="classes"' }, gate: { sec: "school" } },
        { key: "grades", label: "Grades", icon: "📈", desktop: { view: "school", tab: "grades" }, mobile: { tab: "school", attrs: 'data-m-school-sub="grades"' }, gate: { sec: "school" } },
        { key: "degree", label: "Degree", icon: "🎯", desktop: { view: "school", tab: "degree" }, mobile: { tab: "school", attrs: 'data-m-school-sub="degree"' }, gate: { sec: "school" } },
        { key: "study", label: "Study & Labs", icon: "⏱", desktop: { view: "school", tab: "study" }, mobile: { tab: "school", attrs: 'data-m-school-sub="study"' }, gate: { sec: "school" } },
        { key: "costs", label: "Costs & Aid", icon: "💰", desktop: { view: "school", tab: "costs" }, mobile: { tab: "school", attrs: 'data-m-school-sub="terms"' }, gate: { sec: "school" } },
      ],
    },
    {
      key: "disc_golf", label: "Disc Golf", icon: "🥏", sbKey: "tree:disc_golf", treeKey: "disc_golf",
      desktop: { view: "disc_golf", tab: "metrics" }, mobile: { tab: "dg_rounds" },
      subs: [
        { key: "metrics", label: "Overview & Metrics", icon: "🥏", desktop: { view: "disc_golf", tab: "metrics" }, mobile: { tab: "dg_analytics" }, gate: { sec: "disc_golf" } },
        { key: "rounds", label: "Rounds & Scores", icon: "📋", desktop: { view: "disc_golf", tab: "rounds" }, mobile: { tab: "dg_rounds" }, gate: { sec: "disc_golf" } },
        { key: "pbs", label: "Stats", icon: "🏆", desktop: { view: "disc_golf", tab: "pbs" }, mobile: { tab: "dg_pbs" }, gate: { sec: "disc_golf" } },
        { key: "bag", label: "My Bag", icon: "🎒", desktop: { view: "disc_golf", tab: "bag" }, mobile: { tab: "dg_bag" }, gate: { sec: "disc_golf" } },
      ],
    },
    {
      key: "vehicles", label: "Vehicles", icon: "🚗", sbKey: "tree:vehicles", treeKey: "vehicles",
      desktop: { view: "vehicles", tab: "garage" }, mobile: { tab: "vehicles" },
      subs: [
        { key: "garage", label: "Garage", icon: "🚗", desktop: { view: "vehicles", tab: "garage" }, mobile: { tab: "vehicles", attrs: 'data-m-veh-sub="garage"' }, gate: { sec: "vehicles" } },
        { key: "maintenance", label: "Maintenance", icon: "🔧", desktop: { view: "vehicles", tab: "maintenance" }, mobile: { tab: "vehicles", attrs: 'data-m-veh-sub="maintenance"' }, gate: { sec: "vehicles" } },
        { key: "records", label: "Service Records", icon: "🧾", desktop: { view: "vehicles", tab: "records" }, mobile: { tab: "vehicles", attrs: 'data-m-veh-sub="records"' }, gate: { sec: "vehicles" } },
      ],
    },
    {
      key: "taxes", label: "Taxes", icon: "§", sbKey: "tree:taxes", treeKey: "taxes",
      desktop: { view: "tax_center" }, mobile: null,
      subs: [
        { key: "center", label: "Tax Center", icon: "§", desktop: { view: "tax_center" }, mobile: null, gate: { sec: "taxes" } },
        { key: "estimator", label: "Tax Estimator", icon: "🧮", desktop: { view: "taxes" }, mobile: null, gate: { sec: "taxes" } },
      ],
    },
    {
      // Money app with in-page tabs only: no sidebar drawer (treeKey null), one plain entry. Credit lives here as a tab.
      key: "accounts", label: "Accounts & Debts", icon: "▤", sbKey: "accounts", treeKey: null,
      desktop: { view: "accounts", tab: "accounts" }, mobile: { tab: "money" },
      subs: [
        { key: "accounts", label: "Accounts", icon: "▤", desktop: { view: "accounts", tab: "accounts" }, mobile: { tab: "money" }, gate: {} },
        { key: "credit", label: "Credit", icon: "★", desktop: { view: "accounts", tab: "credit" }, mobile: { tab: "money", attrs: 'data-m-money-sub="credit"' }, gate: { sec: "credit" } },
      ],
    },
    {
      // To-do app with in-page tabs only: no sidebar drawer (treeKey null), one plain entry. Planner and Routines live here as tabs
      // (each keeps its own view, so every deep link and timer keeps working) and have no Home tile unless pinned.
      key: "tasks", label: "Tasks & Planner", icon: "☑", sbKey: "reminders", treeKey: null,
      desktop: { view: "reminders" }, mobile: { tab: "tasks" },
      subs: [
        { key: "reminders", label: "Reminders", icon: "☑", desktop: { view: "reminders" }, mobile: { tab: "tasks" }, gate: { sec: "reminders" } },
        { key: "planner", label: "Planner", icon: "🗓", desktop: { view: "planner" }, mobile: { tab: "planner" }, gate: { sec: "planner" } },
        { key: "routines", label: "Routines", icon: "🔁", desktop: { view: "routines" }, mobile: { tab: "routines" }, gate: { sec: "routines" } },
      ],
    },
  ];

  var SIDEBAR_PRESETS = {
    clean: { label: "Clean", desc: "No sub-tabs in the sidebar. Use the tabs inside each page and the top-bar menu." },
    balanced: { label: "Balanced", desc: "An arrow only for apps with a few sub-tabs. Big apps (Health, School) stay one tidy entry." },
    detailed: { label: "Detailed", desc: "An arrow on every app so each sub-tab is one click away in the sidebar." },
  };
  var BALANCED_MAX_SUBS = 5;

  function parseJson(raw, fallback) {
    try { var v = JSON.parse(raw || ""); return v && typeof v === "object" ? v : fallback; } catch (e) { return fallback; }
  }

  /** Build the gate context from the settings object the app already holds. */
  function ctxFromSettings(settings) {
    var s = settings || {};
    var disabled = {};
    String(s.disabled_sections || "").split(",").forEach(function (x) { x = x.trim(); if (x) disabled[x] = true; });
    var fm = s.fitness_nav_mode;
    var mv = readVisibility(s);
    var off = {};
    mv.subs_off.forEach(function (id) { off[id] = true; });
    return {
      s: s,
      disabled: { has: function (k) { return !!disabled[k]; } },
      fitMode: fm === "workouts_only" || fm === "running_only" ? fm : "separate",
      mv: mv,
      subsOff: { has: function (id) { return !!off[id]; } },
    };
  }

  /** `module_visibility_json`: { v:1, subs_off:["disc_golf.courses"], saved:{ work:["spark","paystubs"] } } (empty = everything on). */
  function readVisibility(settings) {
    var raw = parseJson(settings && settings.module_visibility_json, {});
    var subsOff = [];
    if (Array.isArray(raw.subs_off)) raw.subs_off.forEach(function (id) { if (typeof id === "string" && subsOff.indexOf(id) < 0) subsOff.push(id); });
    var saved = {};
    if (raw.saved && typeof raw.saved === "object") {
      Object.keys(raw.saved).forEach(function (k) { if (Array.isArray(raw.saved[k])) saved[k] = raw.saved[k].filter(function (x) { return typeof x === "string"; }); });
    }
    return { v: 1, subs_off: subsOff, saved: saved };
  }

  function gateOn(gate, ctx) {
    var g = gate || {};
    var s = (ctx && ctx.s) || {};
    if (g.sec && ctx.disabled.has(g.sec)) return false;
    if (g.on && s[g.on] === "false") return false;
    if (g.opt && s[g.opt] !== "true") return false;
    if (g.fit === "workouts" && ctx.fitMode === "running_only") return false;
    return true;
  }

  function getApp(key) {
    for (var i = 0; i < MODULES.length; i++) if (MODULES[i].key === key || MODULES[i].treeKey === key) return MODULES[i];
    return null;
  }

  /** Sub-tabs of an app that are switched on right now. */
  function subsOn(app, ctx) {
    var a = typeof app === "string" ? getApp(app) : app;
    if (!a) return [];
    return a.subs.filter(function (sub) { return gateOn(sub.gate, ctx) && !(ctx.subsOff && ctx.subsOff.has(a.key + "." + sub.key)); });
  }

  /** The app that owns a desktop view (wellness, medications, cycle_tracker ... -> health). */
  function appOfView(view) {
    for (var i = 0; i < MODULES.length; i++) {
      for (var j = 0; j < MODULES[i].subs.length; j++) if (MODULES[i].subs[j].desktop.view === view) return MODULES[i];
    }
    return null;
  }

  /** A run of related tabs shown as ONE entry in the sidebar and the tab bar (Health: Sleep, Activity, Body, Hydration, Mood ->
   *  "Daily tracking"). Returns [{sub}] or [{group, icon, label, members, first}]; a group with a single tab on is shown as that tab. */
  var GROUP_LABELS = { tracking: ["📊", "Daily tracking"] };
  function groupedSubs(subs) {
    var out = [], seen = {};
    subs.forEach(function (s) {
      var g = s.group || "";
      var members = g ? subs.filter(function (x) { return x.group === g; }) : [];
      if (!g || members.length < 2 || !GROUP_LABELS[g]) { out.push({ sub: s }); return; }
      if (seen[g]) return;
      seen[g] = true;
      out.push({ group: g, icon: GROUP_LABELS[g][0], label: GROUP_LABELS[g][1], members: members, first: members[0] });
    });
    return out;
  }

  function subId(app, sub) { return app.key + "." + sub.key; }

  /** Find an app + sub by its shortcut id ("health.meds"). */
  function findSub(id) {
    var parts = String(id || "").split(".");
    var app = getApp(parts[0]);
    if (!app) return null;
    for (var i = 0; i < app.subs.length; i++) if (app.subs[i].key === parts[1]) return { app: app, sub: app.subs[i] };
    return null;
  }

  /** Sidebar sub-tab setting `sidebar_subtabs_json`: { preset, apps:{ <appKey>: "arrow"|"off" }, pins:[ "<app>.<sub>" ] }.
   *  `pins` = sub-tabs popped out as their own sidebar entry (off by default). */
  function readSubtabCfg(settings) {
    var raw = parseJson(settings && settings.sidebar_subtabs_json, {});
    var preset = SIDEBAR_PRESETS[raw.preset] ? raw.preset : "balanced";
    var apps = {};
    if (raw.apps && typeof raw.apps === "object") {
      Object.keys(raw.apps).forEach(function (k) { if (raw.apps[k] === "arrow" || raw.apps[k] === "off") apps[k] = raw.apps[k]; });
    }
    var pins = [];
    if (Array.isArray(raw.pins)) raw.pins.forEach(function (id) { if (typeof id === "string" && findSub(id) && pins.indexOf(id) < 0) pins.push(id); });
    return { preset: preset, apps: apps, pins: pins };
  }

  /** "arrow" = the app has a closed-by-default drawer in the sidebar; "off" = one plain entry. */
  function sidebarMode(app, cfg) {
    var a = typeof app === "string" ? getApp(app) : app;
    if (!a) return "off";
    if (cfg.apps[a.key]) return cfg.apps[a.key];
    if (cfg.preset === "clean") return "off";
    if (cfg.preset === "detailed") return "arrow";
    return a.subs.length > BALANCED_MAX_SUBS ? "off" : "arrow";
  }


  /* ======================================================================================================
   * Apps & Modules: ONE registry of every app and its tabs for Settings → Apps & Modules, the nav and the
   * route guard (desktop + phone). The switches themselves are the settings that already sync and that the
   * backend already gates on (disabled_sections, feature_*, wellness_*_enabled, fitness_nav_mode); only tabs
   * that never had a key are stored in `module_visibility_json.subs_off`. Turning an app off NEVER touches
   * its tab choices or its data.
   *
   * Switch specs (`master` / sub `own`):  {sec}  on unless the section is in disabled_sections
   *   {on}  on unless the setting is "false"   {opt}  on only when "true"
   *   {feat, dflt, alias}  like opt, or like on when dflt is true (alias = older key kept in step)
   *   {fit:"workouts"}  fitness_nav_mode   [a, b]  = all of them
   * An app's `master` may be {parts:[spec,...]} (a merged app: on while ANY part is on) or {locked:true}.
   * ====================================================================================================== */
  var GROUPS = [
    ["core", "Core"], ["daily", "Daily life"], ["money", "Money"], ["work", "Work"], ["school", "School"],
    ["health", "Health & Sports"], ["vehicles", "Vehicles"], ["social", "Social"], ["tools", "Tools"], ["system", "System features"],
  ];
  var SEC = function (k) { return { sec: k }; };
  var FEAT = function (k, dflt, alias) { return { feat: k, dflt: !!dflt, alias: alias || "" }; };
  function T(key, label, icon, tab, extra) {
    var o = { key: key, label: label, icon: icon, desktop: { view: "", tab: tab } };
    if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
    return o;
  }
  function tabs(view, list) { list.forEach(function (t) { t.desktop.view = view; }); return list; }

  var VIS_DEFS = [
    { key: "my_day", label: "My Day", icon: "☀", group: "core", desc: "What is due today, plus an Overview of everything. Your start page unless you pick another in Start page.", master: SEC("my_day"), views: ["my_day", "complete_overview"], subs: tabs("my_day", [
      T("today", "Today", "☀", "today", { locked: true }),
      T("overview", "Overview", "✦", "overview", { locked: true }),
    ]) },
    { key: "overview", label: "Finance Dashboard", icon: "◈", group: "core", desc: "Balances, spending and plans at a glance.", master: { locked: true }, views: ["overview", "financial_plans"], subs: tabs("overview", [
      T("dashboard", "Dashboard", "◈", "dashboard", { locked: true }),
      T("plans", "Financial Plans", "🗺️", "plans", { own: SEC("financial_plans") }),
    ]) },
    { key: "transactions", label: "Transactions & Bills", icon: "⇄", group: "core", desc: "Your ledger, bills and imports.", master: { locked: true }, views: ["transactions", "subscriptions", "smart_detectors"], subs: tabs("transactions", [
      T("ledger", "Ledger", "⇄", "ledger", { locked: true }),
      T("bills", "Bills & Subscriptions", "↻", "bills", { own: SEC("subscriptions") }),
      T("import", "Import", "⇪", "import"),
      T("detectors", "Smart Detectors", "🛰️", "detectors", { own: { opt: "exp_smart_detectors_enabled" } }),
    ]) },
    { key: "accounts", mod: "accounts", group: "core", desc: "Bank, card and loan accounts.", master: { locked: true }, locked: ["accounts"], subOwn: { credit: SEC("credit") }, views: ["accounts", "credit"] },

    { key: "daily_checkin", label: "Daily Check-In", icon: "✓", group: "daily", desc: "Quick daily log of habits, sleep and mood.", master: SEC("daily_checkin"), views: ["daily_checkin"], subs: [] },
    { key: "calendar", label: "Calendar", icon: "📅", group: "daily", desc: "Every date in one calendar.", master: SEC("calendar"), views: ["calendar"], subs: [] },
    { key: "tasks", mod: "tasks", group: "daily", desc: "To-dos, day planner, chores and home upkeep.", master: { parts: [SEC("reminders"), SEC("planner"), SEC("routines")] }, subOwn: { reminders: SEC("reminders"), planner: SEC("planner"), routines: SEC("routines") }, views: ["reminders", "planner", "routines"],
      extra: [{ key: "upkeep", label: "Home Upkeep", icon: "🏠", own: SEC("schedule"), nav: false, desktop: { view: "routines", tab: "" } }] },
    { key: "shopping", label: "Shopping List", icon: "🛒", group: "daily", desc: "Grocery and shopping lists.", master: SEC("shopping"), views: ["shopping"], subs: [] },
    { key: "notes", label: "Notes", icon: "✎", group: "daily", desc: "Folders, tags and linked notes.", master: SEC("notes"), views: ["notes"], subs: [] },
    { key: "email", label: "Mail", icon: "✉", group: "daily", desc: "Built-in email client (nothing stored on disk).", master: FEAT("feature_mail_enabled", false), views: ["email"], subs: [] },

    { key: "metrics", label: "Metrics & Trends", icon: "∿", group: "money", desc: "Charts and analytics.", master: { parts: [FEAT("feature_trends_enabled", false), SEC("metrics")] }, views: ["metrics", "trends"], subs: tabs("metrics", [
      T("trends", "Trends", "📈", "trends", { own: FEAT("feature_trends_enabled", false) }),
      T("money", "Money", "💰", "money", { own: SEC("metrics") }),
    ]) },
    { key: "investments", label: "Investments & Retirement", icon: "↗", group: "money", desc: "Stocks, IRAs and 401(k).", master: { parts: [SEC("investments"), SEC("k401")] }, views: ["investments", "k401"], subs: tabs("investments", [
      T("overview", "Overview", "↗", "overview"),
      T("stocks", "Stocks & IRAs", "📊", "stocks", { own: SEC("investments") }),
      T("k401", "401(k)", "🏛", "k401", { own: SEC("k401") }),
    ]) },
    { key: "goals", label: "Budget & Goals", icon: "◎", group: "money", desc: "Monthly budget, trends, Excel import, and savings targets.", master: SEC("goals"), views: ["goals"], subs: [] },
    { key: "taxes", mod: "taxes", group: "money", desc: "Filing checklist and tax estimates.", master: SEC("taxes"), views: ["tax_center", "taxes"] },

    { key: "work", label: "Work & Gigs", icon: "💼", group: "work", desc: "Shifts, gig earnings, jobs and pay.", master: { parts: [SEC("work_schedule"), SEC("spark"), SEC("paystubs")] }, views: ["work", "spark", "paystubs", "work_schedule"], subs: tabs("work", [
      T("overview", "Overview", "💼", "overview"),
      T("shifts", "Shifts & Time off", "◴", "shifts", { own: SEC("work_schedule") }),
      T("gigs", "Gigs", "⚡", "gigs", { own: SEC("spark") }),
      T("pay", "Jobs & Pay", "◫", "pay", { own: SEC("paystubs") }),
    ]) },

    { key: "school", mod: "school", group: "school", desc: "Classes, grades, degree plan and homework.", master: { parts: [SEC("school"), SEC("assignments")] }, subOwn: { assignments: SEC("assignments") }, views: ["school", "assignments"] },

    { key: "health", mod: "health", group: "health", desc: "Sleep, activity, body, mood, workouts, meds and more.", master: { parts: [SEC("wellness"), SEC("medications")], primaryOnly: true }, locked: ["overview"], views: ["wellness", "medications", "cycle_tracker", "diet_tracker"] },
    { key: "running", label: "Running", icon: "🏃", group: "health", desc: "GPS runs, splits, PBs and shoes.", master: SEC("running"), views: ["running"], subs: tabs("running", [
      T("metrics", "Overview", "🏃", "metrics"), T("activities", "Runs", "📋", "activities"), T("pbs", "Personal Bests", "🏆", "pbs"),
      T("shoes", "Shoes", "👟", "shoes"), T("import", "Import", "⇪", "import"),
    ]) },
    { key: "disc_golf", mod: "disc_golf", group: "health", desc: "Rounds, courses, bag and stats.", master: SEC("disc_golf"), views: ["disc_golf"],
      extra: [
        { key: "courses", label: "Courses", icon: "📍", desktop: { view: "disc_golf", tab: "courses" }, nav: false },
        { key: "people", label: "People", icon: "👥", desktop: { view: "disc_golf", tab: "people" }, nav: false },
      ] },

    { key: "vehicles", mod: "vehicles", group: "vehicles", desc: "Garage, maintenance and service records.", master: SEC("vehicles"), views: ["vehicles"] },

    { key: "social", label: "Social", icon: "🌐", group: "social", desc: "Friends, feed and comparisons. Privacy stays reachable.", master: FEAT("feature_social_enabled", true), views: ["social"], subs: tabs("social", [
      T("feed", "Feed", "📰", "feed"), T("members", "People", "🌐", "members"), T("compare", "Compare", "⚔", "compare"),
      T("boards", "Boards", "🏆", "boards"), T("friends", "Friends", "👥", "friends"),
      T("privacy", "Privacy", "🔒", "privacy", { locked: true }), T("profile", "My Profile", "👤", "profile", { locked: true }),
    ]) },

    { key: "passwords", label: "Passwords", icon: "🔑", group: "tools", desc: "Zero-knowledge password manager.", master: SEC("passwords"), views: ["passwords"], subs: [] },
    { key: "file_cabinet", label: "File Cabinet", icon: "🗄", group: "tools", desc: "Files, scans and receipts.", master: SEC("file_cabinet"), views: ["file_cabinet"], subs: [] },
    { key: "ai_assistant", label: "AI Assistant", icon: "🤖", group: "tools", desc: "Ask about your data with a local model or your own key.", master: FEAT("feature_ai_assistant_enabled", false, "dev_ai_integration_enabled"), views: ["ai_assistant"], subs: [] },
    { key: "household", label: "Household & Shared", icon: "👥", group: "tools", desc: "Household members and shared accounts.", master: FEAT("feature_joint_enabled", false), views: ["household"], subs: [] },
    { key: "plugins", label: "Plugins", icon: "🧰", group: "tools", desc: "Private add-ons.", master: FEAT("feature_plugins_enabled", false), views: [], subs: [] },
    { key: "everything", label: "Everything Archive", icon: "∞", group: "tools", desc: "Full database view.", master: [SEC("everything"), FEAT("dev_everything_tab_enabled", false)], views: ["everything"], subs: [] },

    { key: "sync", label: "Cloud Sync (E2EE)", icon: "🔄", group: "system", desc: "Encrypted backup and multi-device sync.", master: FEAT("feature_sync_enabled", true), views: [], subs: [] },
    { key: "lockdown", label: "Lockdown Ledger", icon: "🛡️", group: "system", desc: "Lock chosen data with a passphrase.", master: FEAT("feature_lockdown_enabled", false), views: [], subs: [] },
    { key: "notifications", label: "Notifications & Autostart", icon: "🔔", group: "system", desc: "Desktop reminders and background login.", master: FEAT("feature_notifications_enabled", true), views: [], subs: [] },
    { key: "hub_viewer", label: "Personal Hub Viewer", icon: "🌐", group: "system", desc: "Launcher for custom sites and maps.", master: FEAT("feature_hub_viewer_enabled", false), views: [], subs: [] },
    { key: "dev_mode", label: "Developer Mode", icon: "🧪", group: "system", desc: "SQLite inspector and diagnostics.", master: FEAT("feature_dev_mode_enabled", false), views: [], subs: [] },
    { key: "legacy_vault", label: "Legacy Safe & Vault", icon: "🔐", group: "system", desc: "Old vault (data kept; use File Cabinet).", master: FEAT("dev_legacy_vault_enabled", false), views: ["safe_vault"], subs: [] },
  ];

  /** Phone tab -> { app, sub }. A missing sub = the whole app. Unlisted tabs (today, divisions, more, data, ...) are core. */
  var MOBILE_MAP = {
    checkin: ["daily_checkin"], calendar: ["calendar"], planner: ["tasks", "planner"], bills: ["transactions", "bills"], plans: ["overview", "plans"],
    goals: ["goals"], shopping: ["shopping"], tasks: ["tasks", "reminders"], routines: ["tasks", "routines"],
    meds: ["health", "meds"], wellness: ["health"], workouts: ["health", "workouts"],
    dg_rounds: ["disc_golf", "rounds"], dg_analytics: ["disc_golf", "metrics"], dg_pbs: ["disc_golf", "pbs"], dg_bag: ["disc_golf", "bag"],
    dg_courses: ["disc_golf", "courses"], dg_people: ["disc_golf", "people"],
    run_log: ["running", "activities"], run_shoes: ["running", "shoes"], run_pbs: ["running", "pbs"],
    social: ["social"], work: ["work"], school: ["school"], vehicles: ["vehicles"], invest: ["investments"], mail: ["email"],
    analytics: ["metrics", "money"], everything: ["everything"],
  };

  var APPS = VIS_DEFS.map(function (d) {
    var a = { key: d.key, group: d.group, desc: d.desc || "", master: d.master, views: (d.views || []).slice(), mod: d.mod || "", label: d.label || "", icon: d.icon || "", subs: [] };
    if (d.mod) {
      var m = getApp(d.mod);
      a.label = m.label; a.icon = m.icon;
      var prim = d.master && d.master.sec ? d.master.sec : (d.master && d.master.parts && d.master.parts[0] ? d.master.parts[0].sec : "");
      a.subs = m.subs.map(function (ms) {
        var g = ms.gate || {}, own = (d.subOwn && d.subOwn[ms.key]) || null;
        if (!own) {
          if (g.on) own = { on: g.on }; else if (g.opt) own = { opt: g.opt };
          else if (g.fit) own = { fit: g.fit }; else if (g.sec && g.sec !== prim) own = SEC(g.sec);
        }
        return { key: ms.key, label: ms.label, icon: ms.icon, desktop: ms.desktop, own: own, group: ms.group || "", locked: !!(d.locked && d.locked.indexOf(ms.key) >= 0), nav: true, gate: ms.gate };
      });
      (d.extra || []).forEach(function (x) { a.subs.push({ key: x.key, label: x.label, icon: x.icon, desktop: x.desktop, own: x.own || null, group: "", locked: false, nav: x.nav !== false }); });
    } else {
      a.subs = (d.subs || []).map(function (x) { return { key: x.key, label: x.label, icon: x.icon, desktop: x.desktop, own: x.own || null, group: "", locked: !!x.locked, nav: true }; });
    }
    return a;
  });

  function appDef(key) { for (var i = 0; i < APPS.length; i++) if (APPS[i].key === key) return APPS[i]; return null; }
  function subDef(app, key) { var a = typeof app === "string" ? appDef(app) : app; if (!a) return null; for (var i = 0; i < a.subs.length; i++) if (a.subs[i].key === key) return a.subs[i]; return null; }

  function specOn(spec, ctx) {
    var s = (ctx && ctx.s) || {};
    if (!spec) return true;
    if (Array.isArray(spec)) return spec.every(function (x) { return specOn(x, ctx); });
    if (spec.sec) return !ctx.disabled.has(spec.sec);
    if (spec.on) return s[spec.on] !== "false";
    if (spec.opt) return s[spec.opt] === "true";
    if (spec.fit) return ctx.fitMode !== "running_only";
    if (spec.feat) {
      if (spec.alias && s[spec.alias] === "true") return true;
      return spec.dflt ? s[spec.feat] !== "false" : s[spec.feat] === "true";
    }
    return true;
  }
  function specId(spec) { return Array.isArray(spec) ? spec.map(specId).join("+") : (spec.sec ? "sec:" + spec.sec : (spec.feat || spec.on || spec.opt || "fit")); }

  /** The app's master switch state (a merged app is on while ANY part is on). */
  function appOn(appKey, ctx) {
    var a = appDef(appKey);
    if (!a) return true;
    var m = a.master || {};
    if (m.locked) return true;
    if (m.parts) return m.parts.some(function (p) { return specOn(p, ctx); });
    return specOn(m, ctx);
  }
  function subOn(appKey, subKey, ctx) {
    var a = appDef(appKey), sub = subDef(a, subKey);
    if (!a || !sub) return true;
    if (sub.locked) return a.mod && sub.gate ? gateOn(sub.gate, ctx) : appOn(a.key, ctx); // can't be switched off, but still needs its app
    if (ctx.subsOff && ctx.subsOff.has(a.key + "." + sub.key)) return false;
    if (a.mod && sub.gate) return gateOn(sub.gate, ctx); // existing gates already include the app's own switch
    return appOn(a.key, ctx) && specOn(sub.own, ctx);
  }
  /** What the user chose for a tab, ignoring whether its app is on right now (so an app's tab choices are shown as kept while it is off). */
  function subChoice(appKey, subKey, ctx) {
    var a = appDef(appKey), sub = subDef(a, subKey);
    if (!a || !sub || sub.locked) return true;
    if (ctx.subsOff && ctx.subsOff.has(a.key + "." + sub.key)) return false;
    return sub.own ? specOn(sub.own, ctx) : true;
  }
  function visibleSubs(appKey, ctx) {
    var a = appDef(appKey);
    return a ? a.subs.filter(function (s) { return subOn(a.key, s.key, ctx); }) : [];
  }
  /** Shown in the nav at all: core, or at least one tab on, or (no tabs) its own switch. */
  function appVisible(appKey, ctx) {
    var a = appDef(appKey);
    if (!a) return true;
    if (a.master && a.master.locked) return true;
    return a.subs.length ? visibleSubs(a.key, ctx).length > 0 : appOn(a.key, ctx);
  }
  function tabCounts(appKey, ctx) {
    var a = appDef(appKey);
    return { on: a ? visibleSubs(a.key, ctx).length : 0, total: a ? a.subs.length : 0 };
  }

  /** Apps you can pick as the start page: on, with a screen of their own (system switches like Sync have none). */
  function homeChoices(ctx) {
    return APPS.filter(function (a) { return a.views.length && a.group !== "system" && appVisible(a.key, ctx); })
      .map(function (a) { return { app: a.key, view: a.views[0], label: a.label, icon: a.icon, group: a.group }; });
  }
  function homeOk(view, ctx) {
    var a = appOfViewVis(view);
    return !!a && a.group !== "system" && a.views.length > 0 && appVisible(a.key, ctx);
  }
  /** The start page: the saved choice while its app is on, else My Day, else the first app that is on (never a blank or switched-off route). */
  function homeView(ctx) {
    var want = (ctx && ctx.s && ctx.s.default_start_view) || "my_day";
    if (homeOk(want, ctx)) return want;
    if (homeOk("my_day", ctx)) return "my_day";
    var c = homeChoices(ctx);
    return c.length ? c[0].view : "my_day";
  }
  /** Where a view that was turned off should land: the user's start page (My Day unless they chose another). */
  function fallbackView(ctx) { return ctx ? homeView(ctx) : "my_day"; }

  function appOfViewVis(view) {
    for (var i = 0; i < APPS.length; i++) if (APPS[i].views.indexOf(view) >= 0) return APPS[i];
    for (var j = 0; j < APPS.length; j++) for (var k = 0; k < APPS[j].subs.length; k++) if (APPS[j].subs[k].desktop && APPS[j].subs[k].desktop.view === view) return APPS[j];
    return null;
  }
  function subForRoute(app, view, tab) {
    var exact = null, byView = null;
    app.subs.forEach(function (s) {
      var d = s.desktop || {};
      if (d.view !== view) return;
      if (!byView) byView = s;
      if (tab && (d.tab === tab || d.tabAlso === tab) && !exact) exact = s;
    });
    return exact || (byView && !byView.desktop.tab ? byView : null);
  }
  /** Fix a route that points at something switched off: a hidden tab -> the app's first tab that is on; a hidden app -> the home view. */
  function resolveRoute(route, ctx) {
    var r = { view: route.view, tab: route.tab || "", changed: false };
    var app = appOfViewVis(r.view);
    if (!app || (app.master && app.master.locked && !app.subs.length)) return r;
    if (!appVisible(app.key, ctx)) return { view: fallbackView(ctx), tab: "", changed: true };
    var cur = subForRoute(app, r.view, r.tab);
    if (cur && !subOn(app.key, cur.key, ctx)) {
      var vis = visibleSubs(app.key, ctx).filter(function (s) { return s.desktop && s.desktop.view && s.nav !== false; });
      var t = vis[0] || visibleSubs(app.key, ctx).filter(function (s) { return s.desktop && s.desktop.view; })[0];
      if (!t) return { view: fallbackView(ctx), tab: "", changed: true };
      return { view: t.desktop.view, tab: t.desktop.tab || "", changed: true };
    }
    return r;
  }
  function appOfMobileTab(tab) {
    var m = MOBILE_MAP[tab];
    return m ? { app: m[0], sub: m[1] || "" } : null;
  }
  /** Is a phone tab switched on by the shared settings? Unmapped (core) tabs are always on. */
  function mobileOn(tab, ctx) {
    var m = appOfMobileTab(tab);
    if (!m) return true;
    return m.sub ? subOn(m.app, m.sub, ctx) : appVisible(m.app, ctx);
  }

  /* ---- writing a switch: granular changes, so the phone can keep its own copy of just what it overrides ----
   * change = {t:"sec",k,on} | {t:"key",k,v} | {t:"sub",id,on} | {t:"saved",k,list|null} */
  function writeSpec(spec, on, ctx, out) {
    if (Array.isArray(spec)) { spec.forEach(function (x) { writeSpec(x, on, ctx, out); }); return; }
    if (spec.sec) out.push({ t: "sec", k: spec.sec, on: on });
    else if (spec.fit) out.push({ t: "key", k: "fitness_nav_mode", v: on ? (ctx.fitMode === "running_only" ? "separate" : ctx.fitMode) : "running_only" });
    else {
      var key = spec.feat || spec.on || spec.opt;
      out.push({ t: "key", k: key, v: on ? "true" : "false" });
      if (spec.alias) out.push({ t: "key", k: spec.alias, v: on ? "true" : "false" });
    }
  }
  /** A tab that only exists while its app is on (so turning it on must turn the app on). Meds and merged-app parts carry their own switch. */
  function dependsOnMaster(a, sub) {
    var m = a.master || {};
    if (m.locked) return false;
    if (m.parts) return !sub.own || !m.parts.some(function (p) { return specId(p) === specId(sub.own); });
    if (a.mod) return !!(sub.gate && m.sec && sub.gate.sec === m.sec);
    return !Array.isArray(m) || true;
  }
  /** Changes for one switch. req = {app, sub?, on, force?} (force skips the keep-one-tab rule for the old phone wizards). Returns {changes, refused?}. Locked switches and the last tab that is on are refused. */
  function changesFor(ctx, req) {
    var r = changesForRaw(ctx, req);
    if (r.refused || req.sub || req.on) return r;
    // Switching an app off: if it was the start page, save the new one (My Day, else the first app left) so nothing is left pointing at it.
    var stored = (ctx.s && ctx.s.default_start_view) || "my_day";
    var ctx2 = ctxFromSettings(applyChanges(ctx.s, r.changes).settings);
    if (!homeOk(stored, ctx2)) r.changes.push({ t: "key", k: "default_start_view", v: homeView(ctx2) });
    return r;
  }
  function changesForRaw(ctx, req) {
    var a = appDef(req.app), out = [];
    if (!a) return { changes: [], refused: "unknown" };
    var on = !!req.on;
    if (req.sub) {
      var sub = subDef(a, req.sub);
      if (!sub) return { changes: [], refused: "unknown" };
      if (sub.locked) return { changes: [], refused: "locked" };
      if (!on && !req.force) {
        var left = visibleSubs(a.key, ctx).filter(function (s) { return s.key !== sub.key; });
        if (a.subs.length > 1 && !left.length && subOn(a.key, sub.key, ctx)) return { changes: [], refused: "last_tab" };
      }
      if (on && !appOn(a.key, ctx) && dependsOnMaster(a, sub)) out = out.concat(changesFor(ctx, { app: a.key, on: true }).changes);
      if (sub.own) writeSpec(sub.own, on, ctx, out);
      else out.push({ t: "sub", id: a.key + "." + sub.key, on: on });
      return { changes: out };
    }
    var m = a.master || {};
    if (m.locked) return { changes: [], refused: "locked" };
    if (m.parts) {
      var cur = appOn(a.key, ctx);
      if (!on) {
        var wasOn = m.parts.filter(function (p) { return specOn(p, ctx); });
        if (cur) out.push({ t: "saved", k: a.key, list: wasOn.map(specId) });
        m.parts.forEach(function (p) { writeSpec(p, false, ctx, out); });
      } else {
        var saved = ctx.mv && ctx.mv.saved && ctx.mv.saved[a.key];
        m.parts.forEach(function (p, i) {
          var take = saved && saved.length ? saved.indexOf(specId(p)) >= 0 : (!m.primaryOnly || i === 0);
          if (take) writeSpec(p, true, ctx, out);
        });
        out.push({ t: "saved", k: a.key, list: null });
      }
      return { changes: out };
    }
    writeSpec(m, on, ctx, out);
    return { changes: out };
  }
  /** Apply changes to a settings object. Returns { patch, settings }: `patch` = only the settings keys that changed (PUT /api/settings). */
  function applyChanges(settings, changes) {
    var s = settings || {};
    var dis = {}; String(s.disabled_sections || "").split(",").forEach(function (x) { x = x.trim(); if (x) dis[x] = true; });
    var mv = readVisibility(s), patch = {}, secTouched = false, mvTouched = false;
    (changes || []).forEach(function (c) {
      if (c.t === "sec") { secTouched = true; if (c.on) delete dis[c.k]; else dis[c.k] = true; }
      else if (c.t === "key") patch[c.k] = c.v;
      else if (c.t === "sub") { mvTouched = true; var i = mv.subs_off.indexOf(c.id); if (c.on && i >= 0) mv.subs_off.splice(i, 1); else if (!c.on && i < 0) mv.subs_off.push(c.id); }
      else if (c.t === "saved") { mvTouched = true; if (c.list && c.list.length) mv.saved[c.k] = c.list; else delete mv.saved[c.k]; }
    });
    if (secTouched) patch.disabled_sections = Object.keys(dis).sort().join(",");
    if (mvTouched) patch.module_visibility_json = JSON.stringify({ v: 1, subs_off: mv.subs_off, saved: mv.saved });
    return { patch: patch, settings: Object.assign({}, s, patch) };
  }
  /** Phone overrides: a map of changes keyed by what they change; layered on top of the synced settings. */
  function changeId(c) { return c.t + ":" + (c.k || c.id); }
  function overlayAdd(overlay, changes) { var o = Object.assign({}, overlay || {}); (changes || []).forEach(function (c) { o[changeId(c)] = c; }); return o; }
  function effectiveSettings(settings, overlay) {
    var list = Object.keys(overlay || {}).map(function (k) { return overlay[k]; });
    return list.length ? applyChanges(settings, list).settings : (settings || {});
  }

  var api = {
    MODULES: MODULES, SIDEBAR_PRESETS: SIDEBAR_PRESETS, BALANCED_MAX_SUBS: BALANCED_MAX_SUBS,
    ctxFromSettings: ctxFromSettings, gateOn: gateOn, getApp: getApp, subsOn: subsOn, appOfView: appOfView,
    subId: subId, findSub: findSub, groupedSubs: groupedSubs, readSubtabCfg: readSubtabCfg, sidebarMode: sidebarMode,
    GROUPS: GROUPS, APPS: APPS, MOBILE_MAP: MOBILE_MAP, readVisibility: readVisibility, appDef: appDef, subDef: subDef,
    specOn: specOn, appOn: appOn, subOn: subOn, subChoice: subChoice, visibleSubs: visibleSubs, appVisible: appVisible, tabCounts: tabCounts,
    appOfViewVis: appOfViewVis, fallbackView: fallbackView, homeView: homeView, homeChoices: homeChoices, resolveRoute: resolveRoute, appOfMobileTab: appOfMobileTab, mobileOn: mobileOn,
    changesFor: changesFor, applyChanges: applyChanges, overlayAdd: overlayAdd, effectiveSettings: effectiveSettings,
  };
  root.LL_MODULES = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
