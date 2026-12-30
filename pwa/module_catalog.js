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
        { key: "sleep", label: "Sleep", icon: "😴", desktop: { view: "wellness", tab: "sleep" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="sleep"' }, gate: { sec: "wellness", on: "wellness_sleep_enabled" } },
        { key: "activity", label: "Activity & Steps", icon: "👣", desktop: { view: "wellness", tab: "activity" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="activity"' }, gate: { sec: "wellness", on: "wellness_steps_enabled" } },
        { key: "body", label: "Body & Weight", icon: "⚖️", desktop: { view: "wellness", tab: "body" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="body"' }, gate: { sec: "wellness", on: "wellness_weight_enabled" } },
        { key: "hydration", label: "Hydration", icon: "💧", desktop: { view: "wellness", tab: "hydration" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="hydration"' }, gate: { sec: "wellness", on: "wellness_hydration_enabled" } },
        { key: "mood", label: "Mood & Energy", icon: "🙂", desktop: { view: "wellness", tab: "mood" }, mobile: { tab: "wellness", attrs: 'data-m-well-sub="mood"' }, gate: { sec: "wellness", on: "wellness_mood_enabled" } },
        { key: "workouts", label: "Workouts & Plans", icon: "💪", desktop: { view: "wellness", tab: "workouts", tabAlso: "plans" }, mobile: { tab: "workouts" }, gate: { sec: "wellness", fit: "workouts" } },
        { key: "supplements", label: "Supplements", icon: "🧪", desktop: { view: "wellness", tab: "supplements" }, mobile: null, gate: { sec: "wellness", opt: "wellness_supplements_enabled" } },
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
      key: "disc_golf", label: "Disc Golf", icon: "◎", sbKey: "tree:disc_golf", treeKey: "disc_golf",
      desktop: { view: "disc_golf", tab: "metrics" }, mobile: { tab: "dg_rounds" },
      subs: [
        { key: "metrics", label: "Overview & Metrics", icon: "◎", desktop: { view: "disc_golf", tab: "metrics" }, mobile: { tab: "dg_analytics" }, gate: { sec: "disc_golf" } },
        { key: "rounds", label: "Rounds & Scores", icon: "🥏", desktop: { view: "disc_golf", tab: "rounds" }, mobile: { tab: "dg_rounds" }, gate: { sec: "disc_golf" } },
        { key: "pbs", label: "Personal Bests", icon: "🏆", desktop: { view: "disc_golf", tab: "pbs" }, mobile: { tab: "dg_pbs" }, gate: { sec: "disc_golf" } },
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
      // To-do app with in-page tabs only: no sidebar drawer (treeKey null), one plain entry. Routines lives here as a tab
      // (its own view, so every deep link and timer keeps working) and has no Home tile unless pinned.
      key: "tasks", label: "Reminders & Tasks", icon: "☑", sbKey: "reminders", treeKey: null,
      desktop: { view: "reminders" }, mobile: { tab: "tasks" },
      subs: [
        { key: "reminders", label: "Reminders", icon: "☑", desktop: { view: "reminders" }, mobile: { tab: "tasks" }, gate: { sec: "reminders" } },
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
    return {
      s: s,
      disabled: { has: function (k) { return !!disabled[k]; } },
      fitMode: fm === "workouts_only" || fm === "running_only" ? fm : "separate",
    };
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
    return a.subs.filter(function (sub) { return gateOn(sub.gate, ctx); });
  }

  /** The app that owns a desktop view (wellness, medications, cycle_tracker ... -> health). */
  function appOfView(view) {
    for (var i = 0; i < MODULES.length; i++) {
      for (var j = 0; j < MODULES[i].subs.length; j++) if (MODULES[i].subs[j].desktop.view === view) return MODULES[i];
    }
    return null;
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

  var api = {
    MODULES: MODULES, SIDEBAR_PRESETS: SIDEBAR_PRESETS, BALANCED_MAX_SUBS: BALANCED_MAX_SUBS,
    ctxFromSettings: ctxFromSettings, gateOn: gateOn, getApp: getApp, subsOn: subsOn, appOfView: appOfView,
    subId: subId, findSub: findSub, readSubtabCfg: readSubtabCfg, sidebarMode: sidebarMode,
  };
  root.LL_MODULES = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
