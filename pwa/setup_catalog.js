/* LifeLedger Setup Hub catalog: one list of everything a person can set up, shared by desktop and the phone app.
 *
 * Data plus a few pure helpers only. Live status ("is it set up?") is never stored here: desktop asks
 * GET /api/setup/status (backend/setup_status.py) and the sync server through the existing blind relay,
 * the phone reads its own snapshot. tests/test_setup_hub.py keeps this list and the backend in step.
 *
 * Item fields
 *   id          unique, same id the status sources use
 *   group       core | money | health | life | server (server = shown to server admins only)
 *   essential   counted by the "Finish setup" banner and the progress line (kept to a handful)
 *   platforms   ["desktop","mobile"]; an item missing on a platform shows as "Desktop only" / "Phone only"
 *   desktop     { launch, open } launch = first-time action (state "todo"), open = everything else
 *
 * Launch strings (desktop; resolved in static/app.js launchSetupItem; every kind reuses existing code):
 *   tab:<settingsTab>[:<sub>]    Settings page, optionally an in-page sub-tab (state.settingsSub)
 *   view:<view>[:<subtab>]       an app, optionally on one of its own tabs
 *   wizard:<featureWizardId>     openFeatureWizardModal (static/feature_wizards.js)
 *   fn:<name>                    a named existing modal/wizard (see SETUP_FNS in static/app.js)
 *   external:server              the sync server's own page in the system browser
 * A turned-off item always launches "tab:sections" (Settings > Turn Sections On/Off); the hub never enables anything itself.
 */
(function (root) {
  "use strict";

  var GROUPS = [
    { id: "core", label: "Core & Sync", icon: "☁", blurb: "Your account, backups, security and the basics." },
    { id: "money", label: "Money & Imports", icon: "💰", blurb: "Bring your money in: bank sync, files and mail." },
    { id: "health", label: "Health & Shortcuts", icon: "❤", blurb: "iPhone Shortcuts, Garmin and health tracking." },
    { id: "life", label: "Life & Modules", icon: "🧩", blurb: "Choose which parts of LifeLedger you use." },
    { id: "server", label: "Your Sync Server", icon: "🛡", blurb: "Only shown if you run the server.", adminOnly: true },
  ];

  // state -> badge text, badge class (views use the shared .badge-* / .m-pill classes) and whether it counts as "done"
  var STATES = {
    ok: { label: "Configured", cls: "green", done: true },
    todo: { label: "Not set up", cls: "blue", done: false },
    attention: { label: "Needs attention", cls: "amber", done: false },
    off: { label: "Turned off", cls: "neutral", done: false },
    na: { label: "Not available here", cls: "neutral", done: false },
    optional: { label: "Optional", cls: "neutral", done: true },
    pending: { label: "Checking…", cls: "neutral", done: false },
  };

  var D = ["desktop", "mobile"];
  var ITEMS = [
    // ---- Core & Sync ----
    { id: "region", group: "core", icon: "🌍", title: "Region, units & first look", blurb: "Currency, dates, miles or km. Takes one minute.", essential: true, platforms: D, desktop: { launch: "fn:studio", open: "tab:region_setup:region" }, mobile: { launch: "fn:studio", open: "more:regional:region" } },
    { id: "modules", group: "core", icon: "🗂", title: "Choose what to use", blurb: "Turn on only the parts you want. Hiding a part never deletes its data.", essential: true, platforms: D, desktop: { launch: "tab:sections", open: "tab:sections" }, mobile: { launch: "fn:tabs", open: "fn:tabs" } },
    { id: "backups", group: "core", icon: "💾", title: "Backups", blurb: "Automatic copies of your data on this device, so nothing is ever lost.", essential: true, platforms: D, desktop: { launch: "tab:backups", open: "tab:backups" }, mobile: { launch: "more:account", open: "more:account" } },
    { id: "account", group: "core", icon: "👤", title: "Online account & cloud sync", blurb: "Keep your phone and computer in step with end-to-end encryption. Optional: the app works fully offline.", essential: true, platforms: D, desktop: { launch: "fn:easySync", open: "tab:online_account" }, mobile: { launch: "more:account", open: "more:account" } },
    { id: "install_pwa", group: "core", icon: "📲", title: "Add to Home Screen", blurb: "Installed, LifeLedger opens full screen, keeps your data safe offline and can send alerts.", platforms: ["mobile"], mobile: { launch: "fn:install", open: "fn:install" } },
    { id: "face_id", group: "core", icon: "🙂", title: "Face ID / fingerprint unlock", blurb: "Lock LifeLedger on this phone and unlock it with your face or finger.", platforms: ["mobile"], mobile: { launch: "more:account", open: "more:account" } },
    { id: "twofa", group: "core", icon: "🔐", title: "Two-step sign-in", blurb: "Protect your account with an authenticator app.", platforms: D, desktop: { launch: "fn:totp", open: "tab:online_account" }, mobile: { launch: "fn:twofa", open: "fn:twofa" } },
    { id: "notifications", group: "core", icon: "🔔", title: "Notifications & background", blurb: "Choose which alerts you get, and when.", platforms: D, desktop: { launch: "wizard:checkin", open: "tab:notifications" }, mobile: { launch: "more:checkin_notif", open: "more:checkin_notif" } },
    { id: "vault", group: "core", icon: "🗝", title: "Safe & Password Vault", blurb: "An encrypted place for passwords and private notes.", platforms: D, desktop: { launch: "wizard:vault", open: "tab:vault" }, mobile: { launch: "fn:vault", open: "fn:vault" } },
    { id: "lockdown", group: "core", icon: "🛡", title: "Lockdown Ledger", blurb: "Hide balances and private screens behind a passphrase.", platforms: ["desktop"], desktop: { launch: "wizard:lockdown", open: "tab:lockdown" } },
    { id: "household", group: "core", icon: "👥", title: "Household & sharing", blurb: "Share bills and lists with a partner or family.", platforms: D, desktop: { launch: "wizard:household", open: "tab:joint" }, mobile: { launch: "fn:household", open: "fn:household" } },

    { id: "ai_assistant", group: "core", icon: "🤖", title: "AI Assistant", blurb: "Ask about your money, schedule and health. Runs on your computer with a free local model, or with your own API key.", platforms: ["desktop"], desktop: { launch: "view:ai_assistant", open: "view:ai_assistant" } },

    // ---- Money & Imports ----
    { id: "bank_sync", group: "money", icon: "🏦", title: "Bank sync (free, via Plaid)", blurb: "Pull in transactions automatically. The Setup Guide walks you through it.", platforms: D, desktop: { launch: "tab:bank_sync", open: "tab:bank_sync" }, mobile: { launch: "more:bank_sync", open: "more:bank_sync" } },
    { id: "imports", group: "money", icon: "⇪", title: "Import files", blurb: "Bring in CSV, OFX, QFX and 401(k) files from your bank or broker.", platforms: D, desktop: { launch: "tab:imports", open: "tab:imports" }, mobile: { launch: "fn:imports", open: "fn:imports" } },
    { id: "apple_card", group: "money", icon: "🍎", title: "Apple Card", blurb: "Log Wallet taps as you pay, then confirm them from your monthly statement. Nothing is counted twice.", platforms: D, desktop: { launch: "fn:appleCard", open: "fn:appleCard" }, mobile: { launch: "fn:appleCard", open: "fn:appleCard" } },
    { id: "mail", group: "money", icon: "✉", title: "Mail", blurb: "Read your email inside LifeLedger. Nothing is stored on a server.", platforms: D, desktop: { launch: "wizard:mail", open: "tab:mail" }, mobile: { launch: "tab:mail", open: "tab:mail" } },
    { id: "gig", group: "money", icon: "🚗", title: "Gig work & mileage", blurb: "Spark, DoorDash, Instacart, Uber and more.", platforms: D, desktop: { launch: "wizard:gig", open: "tab:gig_work" }, mobile: { launch: "more:gig_work", open: "more:gig_work" } },
    { id: "detectors", group: "money", icon: "🛰", title: "Smart detectors", blurb: "Spot recurring bills, duplicates and fees for you.", platforms: D, desktop: { launch: "tab:finance", open: "tab:finance" }, mobile: { launch: "more:features", open: "more:features" } },
    { id: "shopping_prices", group: "money", icon: "🛒", title: "Shopping prices", blurb: "Remember what you pay and see your trip total before you shop.", platforms: D, desktop: { launch: "wizard:shopping", open: "wizard:shopping" }, mobile: { launch: "wizard:shopping", open: "wizard:shopping" } },

    // ---- Health & Shortcuts ----
    { id: "shortcuts", group: "health", icon: "⚡", title: "iPhone Shortcuts & Apple Health", blurb: "Send steps, sleep, workouts and purchases from your iPhone automatically.", platforms: D, desktop: { launch: "tab:iphone", open: "tab:iphone" }, mobile: { launch: "more:shortcuts", open: "more:shortcuts" } },
    { id: "garmin", group: "health", icon: "⌚", title: "Garmin Connect", blurb: "Pull runs and daily steps and sleep from Garmin once a day.", platforms: ["desktop"], desktop: { launch: "view:running:import", open: "view:running:import" } },
    { id: "activity_imports", group: "health", icon: "🏃", title: "Run & disc golf imports", blurb: "GPX/TCX runs, UDisc scorecards and Stride mileage files.", platforms: D, desktop: { launch: "view:running:import", open: "view:running:import" }, mobile: { launch: "fn:imports", open: "fn:imports" } },
    { id: "meds", group: "health", icon: "💊", title: "Medications", blurb: "Doses, refills and reminders.", platforms: D, desktop: { launch: "wizard:medications", open: "view:medications" }, mobile: { launch: "wizard:medications", open: "tab:meds" } },
    { id: "trackers", group: "health", icon: "🌸", title: "Cycle & diet trackers", blurb: "Private, local-first, and off by default.", platforms: D, desktop: { launch: "tab:general", open: "tab:general" }, mobile: { launch: "more:features", open: "more:features" } },
    { id: "widgets", group: "health", icon: "🧩", title: "Widgets", blurb: "Small always-visible widgets for your desktop or Home Screen.", platforms: D, desktop: { launch: "tab:widgets", open: "tab:widgets" }, mobile: { launch: "fn:iosWidget", open: "fn:iosWidget" } },

    // ---- Life & Modules ----
    { id: "integrations", group: "life", icon: "🔗", title: "Calendar, Reminders & My Day feeds", blurb: "Choose what each page shows from your other parts.", platforms: D, desktop: { launch: "tab:integrations", open: "tab:integrations" }, mobile: { launch: "more:integrations", open: "more:integrations" } },
    { id: "file_cabinet", group: "life", icon: "🗄", title: "Virtual File Cabinet", blurb: "Scans, PDFs and records in drawers, with optional extra encryption.", platforms: D, desktop: { launch: "fn:cabinet", open: "view:file_cabinet" }, mobile: { launch: "fn:cabinet", open: "fn:cabinet" } },
    { id: "school", group: "life", icon: "🎓", title: "School", blurb: "Terms, classes and homework. Import a syllabus to start fast.", platforms: D, desktop: { launch: "fn:semester", open: "view:school" }, mobile: { launch: "fn:semester", open: "tab:school" } },
    { id: "vehicles", group: "life", icon: "🚙", title: "Vehicles", blurb: "Maintenance, mileage and records for each vehicle.", platforms: D, desktop: { launch: "view:vehicles:garage", open: "view:vehicles:garage" }, mobile: { launch: "tab:vehicles", open: "tab:vehicles" } },
    { id: "disc_golf", group: "life", icon: "🥏", title: "Disc golf", blurb: "Live scorecards, your bag and courses.", platforms: D, desktop: { launch: "wizard:disc_golf", open: "view:disc_golf" }, mobile: { launch: "wizard:disc_golf", open: "tab:dg_rounds" } },
    { id: "workouts", group: "life", icon: "💪", title: "Workouts & running", blurb: "Strength plans, runs and personal records.", platforms: D, desktop: { launch: "wizard:workouts", open: "view:wellness:workouts" }, mobile: { launch: "wizard:workouts", open: "tab:workouts" } },
    { id: "social", group: "life", icon: "🌐", title: "Social & sharing", blurb: "Choose what friends can see. Private by default.", platforms: D, desktop: { launch: "tab:social", open: "tab:social" }, mobile: { launch: "tab:social", open: "tab:social" } },

    // ---- Your Sync Server (admins) ----
    { id: "server_admin", group: "server", icon: "🛡", title: "Your sync server", blurb: "The Admin Console: users, relays for Plaid and mail, updates.", platforms: D, desktop: { launch: "external:server", open: "external:server" }, mobile: { launch: "more:server_admin", open: "more:server_admin" } },
  ];

  function itemsFor(platform) {
    return ITEMS.filter(function (it) { return it.platforms.indexOf(platform) >= 0; });
  }
  function getItem(id) {
    for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].id === id) return ITEMS[i];
    return null;
  }
  function essentialsFor(platform) {
    return itemsFor(platform).filter(function (it) { return it.essential; });
  }

  /** {done,total} over the essential items, given statusMap = {id: {state, detail}}. Missing entries count as not done. */
  function progress(platform, statusMap) {
    var es = essentialsFor(platform);
    var done = 0;
    es.forEach(function (it) {
      var st = statusMap && statusMap[it.id] && statusMap[it.id].state;
      if (st && STATES[st] && STATES[st].done) done++;
    });
    return { done: done, total: es.length };
  }

  /** The button text for a row. Off items point at Turn Sections On/Off; the hub never switches anything on itself. */
  function actionLabel(state) {
    if (state === "todo") return "Set up";
    if (state === "attention") return "Fix";
    if (state === "off") return "Turn on…";
    if (state === "pending") return "Open";
    return "Open";
  }

  /** The launch string for an item in a given state (desktop). */
  function launchFor(item, state, platform) {
    var spec = item[platform || "desktop"] || {};
    if (state === "off") return "tab:sections";
    return state === "todo" ? (spec.launch || spec.open || "") : (spec.open || spec.launch || "");
  }

  /** Plain-language one-liner for the page header, e.g. "3 of 4 recommended items are set up". */
  function progressText(p) {
    if (!p.total) return "";
    if (p.done >= p.total) return "All " + p.total + " recommended items are set up. Everything else is optional.";
    return p.done + " of " + p.total + " recommended items are set up";
  }

  var api = {
    GROUPS: GROUPS, STATES: STATES, ITEMS: ITEMS,
    itemsFor: itemsFor, getItem: getItem, essentialsFor: essentialsFor,
    progress: progress, progressText: progressText, actionLabel: actionLabel, launchFor: launchFor,
  };
  root.LL_SETUP = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
