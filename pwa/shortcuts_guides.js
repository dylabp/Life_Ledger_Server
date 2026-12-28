/* Shared iPhone Shortcut / Apple Health setup data for desktop (Settings → iPhone & Automations) and the Mobile PWA.
 * Pure data + helpers (no DOM, no network). Generic only: nothing here may contain a server URL, token or personal data. */
window.LL_SHORTCUTS = (function () {
  "use strict";
  function guides(tokenPreview, base0) {
    const base = String(base0 || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/+$/, "");
    const tok = tokenPreview || "PASTE_YOUR_TOKEN_HERE";
    return [
      {
        id: "health",
        title: "🍎 Apple Health Daily Auto-Sync (Recommended)",
        subtitle: "Free • ~5 min setup • Runs automatically every night",
        endpoint: `${base}/sync/v1/ingest/health`,
        token: tok,
        body: `{\n  "date": "2026-12-26",\n  "steps": 8420,\n  "sleep_hours": 7.4,\n  "weight_lbs": 172.5,\n  "active_calories": 480,\n  "resting_hr": 58,\n  "water_oz": 64\n}`,
        fields: [
          ["date", "YYYY-MM-DD", "Use Current Date formatted as yyyy-MM-dd (do NOT hardcode a date)."],
          ["steps", "number", "Find Health Samples → Steps → Today → Calculate Statistics: Sum."],
          ["sleep_hours", "number", "Sleep hours (e.g. 7.4). Optional — leave out if you don't track it."],
          ["weight_lbs", "number", "Body Mass → Most Recent (in lb). Optional."],
          ["active_calories", "number", "Active Energy → Today → Sum (in kcal). Optional."],
          ["resting_hr", "number", "Resting Heart Rate → Most Recent (in bpm). Optional."],
          ["water_oz", "number", "Water → Today → Sum (in fl oz). Optional."],
        ],
        steps: [
          "First, tap ＋ New Token above and copy the token (keep this page open).",
          "Open the Apple Shortcuts app on your iPhone → tap ＋ (top right) to make a new Shortcut. Name it 'Sync Health to LifeLedger'.",
          "Add action: 'Date' (defaults to Current Date) → add 'Format Date' → tap Date Format → Custom → type exactly: yyyy-MM-dd",
          "Add your Health metrics (pick only the ones you care about): tap ＋ → search 'Find Health Samples'. Set Type = Steps, Start Date = is Today, then add 'Calculate Statistics' → Sum. Repeat for Weight (Most Recent), Active Energy (Sum), Resting Heart Rate (Most Recent), or Water (Sum).",
          "Add action: 'Get Contents of URL'. Paste the Endpoint URL below into the URL box.",
          "Tap the small arrow ('Show More') on 'Get Contents of URL': set Method = POST.",
          "Under Headers → tap 'Add new field': Key = X-Shortcut-Token   Value = paste your token.",
          "Set Request Body = JSON → add fields using the table below (matching exact lowercase keys: date, steps, weight_lbs, active_calories, resting_hr, water_oz, sleep_hours). Tap the Value box to insert each variable from the steps above.",
          "Tap ▶ Play (bottom right) to test it once. Come back here and tap ↻ Refresh → ⬇ Pull & Encrypt to verify your numbers land in Wellness!",
          "Finally, make it automatic: in Shortcuts go to the Automation tab → ＋ → Time of Day → pick 10:00 PM Daily → select 'Run Immediately' (turn off Notify When Run) → pick 'Sync Health to LifeLedger'.",
        ],
      },
      {
        id: "workout",
        title: "🏃 Apple Health Workouts Log",
        subtitle: "Free • Log a finished workout from Shortcuts or Siri",
        endpoint: `${base}/sync/v1/ingest/workout`,
        token: tok,
        body: `{\n  "date": "2026-12-26",\n  "type": "Running",\n  "duration_min": 35,\n  "distance_mi": 3.2,\n  "calories": 340,\n  "notes": "Synced from iPhone"\n}`,
        fields: [
          ["date", "YYYY-MM-DD", "Use formatted Current Date (yyyy-MM-dd)."],
          ["type", "text", "e.g. Running, Walking, Cycling, Strength."],
          ["duration_min", "number", "Total workout minutes."],
          ["distance_mi", "number", "Miles (optional)."],
          ["calories", "number", "Active calories burned (optional)."],
        ],
        steps: [
          "In Apple Shortcuts, add 'Find All Workouts' (Start Date is Today, Sort by Start Date Latest First, Limit 1).",
          "Add 'Date' → 'Format Date' (Custom: yyyy-MM-dd).",
          "Add 'Get Contents of URL' → paste the Endpoint URL below → Show More → Method: POST.",
          "Headers → Key: X-Shortcut-Token | Value: paste your token.",
          "Request Body → JSON → add the keys shown in the template below and run once to test!",
        ],
      },
      {
        id: "hae",
        title: "📲 Health Auto Export App (Easiest Live Sync)",
        subtitle: "Zero manual Shortcut building • App Store app",
        endpoint: `${base}/sync/v1/ingest/health`,
        token: tok,
        body: `URL: ${base}/sync/v1/ingest/health\nMethod: POST\nHeader Key: X-Shortcut-Token\nHeader Value: ${tok}\nFormat: JSON`,
        fields: [
          ["Format", "JSON", "Set Export Format to JSON in the app."],
          ["Frequency", "Daily / Hourly", "Pick how often it sends updates."],
          ["Header", "X-Shortcut-Token", "Paste your LifeLedger Shortcut token as the value."],
        ],
        steps: [
          "Install 'Health Auto Export - JSON+CSV' from the iPhone App Store.",
          "Open the app → grant Apple Health read access for Steps, Sleep, Weight, Active Energy, Resting HR, Water, and Workouts.",
          "Go to Automations → ＋ → choose REST API.",
          "Paste the Endpoint URL below as the URL and choose JSON format.",
          "Add one Header: Key = X-Shortcut-Token, Value = paste your token above.",
          "Set Sync Cadence (e.g. Daily or every few hours) and tap Test / Sync. Open LifeLedger and tap Pull & Encrypt to ingest your data!",
        ],
      },
      {
        id: "apple_pay",
        title: "💳 Apple Pay / Wallet Auto-Log",
        subtitle: "Logs tap-to-pay & updates Apple Card balance automatically",
        endpoint: `${base}/sync/v1/ingest/transaction`,
        token: tok,
        body: `{\n  "merchant": "Merchant (from Shortcut Input)",\n  "amount": 12.50,\n  "type": "expense",\n  "card": "Apple Card",\n  "category": "Dining",\n  "notes": "Auto-logged from Apple Pay"\n}`,
        fields: [
          ["merchant", "text", "Pick Shortcut Input → Merchant."],
          ["amount", "number", "Dollar amount (positive works; sign is handled by type)."],
          ["type", "text", "expense (default), payment, refund, or income."],
          ["card", "text", "Exact account name (e.g. Apple Card) — links transaction & updates its running balance!"],
          ["category", "text", "Optional category name."],
        ],
        steps: [
          "Open Apple Shortcuts → Automation tab → ＋ → Transaction.",
          "Pick your cards (Apple Card, Debit, Credit) → choose 'Run Immediately'.",
          "Add 'Get Contents of URL' → POST to the Endpoint URL below.",
          "Show More → Header: X-Shortcut-Token = your token. Request Body = JSON.",
          "Set card to 'Apple Card' (matching your account name) so balance updates automatically on pull!",
        ],
      },
      {
        id: "balance",
        title: "💵 Set Apple Card / Account Balance",
        subtitle: "One-tap Shortcut to update your live Wallet balance",
        endpoint: `${base}/sync/v1/ingest/balance`,
        token: tok,
        body: `{\n  "card": "Apple Card",\n  "balance": 142.38,\n  "notes": "Updated from Apple Wallet"\n}`,
        fields: [
          ["card", "text", "Account name, last 4 digits, or Loan # match code (e.g. Apple Card)."],
          ["balance", "number", "Exact balance owed (or checking balance). Also saves a history snapshot!"],
          ["notes", "text", "Optional note."],
        ],
        steps: [
          "Create a new Shortcut named 'Update Apple Card Balance'.",
          "Add 'Ask for Input' (Number) with prompt: 'Current Apple Card balance?'.",
          "Add 'Get Contents of URL' → POST to the Endpoint URL below with X-Shortcut-Token header.",
          "In JSON Body, set card = 'Apple Card' and balance = Provided Input.",
          "Pin to Home Screen or Back Tap for 2-second balance sync anytime!",
        ],
      },
      {
        id: "meds",
        title: "💊 Siri: Log Medication Taken",
        subtitle: "Hands-free voice or Action Button logging",
        endpoint: `${base}/sync/v1/ingest/medication`,
        token: tok,
        body: `{\n  "name": "Morning Meds",\n  "slot": "AM",\n  "notes": "Logged via Siri"\n}`,
        steps: [
          "Create a Shortcut named 'Log Morning Meds'.",
          "Add 'Get Contents of URL' → POST with your X-Shortcut-Token header and JSON body below.",
          "Say 'Hey Siri, Log Morning Meds' or assign it to your iPhone Action Button!",
        ],
      },
      {
        id: "shift",
        title: "🕒 Work Shift Arrive / Leave Auto-Log",
        subtitle: "Location-triggered clock-in & clock-out",
        endpoint: `${base}/sync/v1/ingest/shift`,
        token: tok,
        body: `{\n  "action": "clock_in",\n  "job_name": "Primary Job",\n  "notes": "Auto location trigger"\n}`,
        steps: [
          "Shortcuts → Automation → ＋ → Arrive (pick your workplace address).",
          "POST JSON with action = 'clock_in'. Duplicate with Leave → 'clock_out'.",
        ],
      },
      {
        id: "gig",
        title: "🚗 Gig Driving Quick-Log (Spark / DoorDash)",
        subtitle: "Quick end-of-shift pay & miles logger",
        endpoint: `${base}/sync/v1/ingest/gig`,
        token: tok,
        body: `{\n  "platform": "Spark",\n  "pay": 85.00,\n  "tips": 24.50,\n  "miles": 42,\n  "hours": 3.5\n}`,
        steps: [
          "Use 'Ask for Input' for Pay, Tips, Miles & Hours → POST to the Endpoint URL below.",
          "Run from your Home Screen or at the end of a driving block.",
        ],
      },
      {
        id: "reminder",
        title: "☑ Quick Siri Reminder / Note",
        subtitle: "Voice-capture reminders straight to your inbox",
        endpoint: `${base}/sync/v1/ingest/reminder`,
        token: tok,
        body: `{\n  "title": "Pick up prescriptions",\n  "due_date": "2026-12-26",\n  "priority": "high"\n}`,
        steps: [
          "Use 'Ask for Input' (or Dictate Text) → POST to /ingest/reminder (or /ingest/note).",
          "Use 'Format Date' (yyyy-MM-dd) for due_date so it lands on the right day.",
        ],
      },
    ];
  }


  // ───────────────── Beginner wizard ─────────────────
  // Generic iCloud "Get Shortcut" links go here (Phase 5). Keep them generic: no server URL, token or personal data.
  const ICLOUD_LINKS = { health: "", apple_pay: "", meds: "", workout: "" };
  const _ICLOUD_OK = /^https:\/\/www\.icloud\.com\/shortcuts\/[A-Za-z0-9]+$/;
  // Links each person/self-hoster pastes in Settings (never shipped in the repo). They take priority over the built-in (empty) ones.
  let USER_LINKS = {};
  function setUserLinks(obj) {
    const out = {};
    Object.keys(ICLOUD_LINKS).forEach((k) => { const v = obj && typeof obj[k] === "string" ? obj[k].trim() : ""; if (v && _ICLOUD_OK.test(v)) out[k] = v; });
    USER_LINKS = out;
    return out;
  }
  const parseUserLinks = (raw) => { try { const o = JSON.parse(raw || "{}"); return o && typeof o === "object" ? o : {}; } catch (_) { return {}; } };

  const _GOALS = [
    { id: "history", ico: "🍎", title: "Bring in my Health history", sub: "One-time file • no setup needed • about 2 min" },
    { id: "health", ico: "🌙", title: "Send my steps every night", sub: "Free • about 5 min • then it runs by itself" },
    { id: "apple_pay", ico: "💳", title: "Log Apple Pay purchases", sub: "Free • about 5 min" },
    { id: "meds", ico: "💊", title: "Log meds with Siri", sub: "Free • about 3 min" },
    { id: "workout", ico: "🏃", title: "Log my workouts", sub: "Free • about 5 min" },
  ];
  const _MORE_GOALS = [
    { id: "balance", ico: "💵", title: "Update a card balance", sub: "One tap on your Home Screen" },
    { id: "shift", ico: "🕒", title: "Clock in / out by location", sub: "Arrive / Leave automations" },
    { id: "gig", ico: "🚗", title: "Gig driving quick-log", sub: "Pay, tips & miles" },
    { id: "reminder", ico: "☑", title: "Siri reminder or note", sub: "Say it, it lands in LifeLedger" },
    { id: "hae", ico: "📲", title: "Use the Health Auto Export app", sub: "No Shortcut building needed" },
  ];
  const _KIND = { health: "health", apple_pay: "transaction", meds: "medication", workout: "workout", balance: "balance", shift: "shift", gig: "gig", reminder: "reminder", hae: "health" };
  const _SHORTCUT_NAME = { health: "Send Health to LifeLedger", apple_pay: "Log Apple Pay to LifeLedger", meds: "Log Meds", workout: "Send Workout to LifeLedger" };

  const _LINK_NOTE = "This private link lets your iPhone <strong>send</strong> data to LifeLedger. It can't read anything, and you can switch it off any time under <em>Private links</em> below.";
  const _post = (kind, name, fields, chips, extra) => ({ t: "Add “Get Contents of URL”", p: [
    "Add the action <strong>Get Contents of URL</strong>. Tap the URL box and <strong>paste your private link</strong> (copy it from step 1).",
    "Tap the small arrow <strong>›</strong> to show more: set <strong>Method = POST</strong> and <strong>Request Body = JSON</strong>.",
    fields,
  ].concat(extra ? [extra] : []), chips });

  function wizard(goal, origin) {
    const g = _GOALS.concat(_MORE_GOALS).find((x) => x.id === goal);
    if (!g) return null;
    const kind = _KIND[goal] || "";
    const sc = _SHORTCUT_NAME[goal] || g.title;
    const link = { type: "link", t: "Create your private link", p: [_LINK_NOTE] };
    const test = { type: "test", t: "Test it" };
    if (goal === "history") {
      return { g, kind: "", steps: [
        { t: "Export from the Health app", p: ["Open the <strong>Health</strong> app → tap your <strong>profile picture</strong> (top right) → scroll down → <strong>Export All Health Data</strong> → <strong>Save to Files</strong>."] },
        { t: "Unzip it in Files", p: ["Open the <strong>Files</strong> app and tap <strong>export.zip</strong> once. iPhone unzips it into a folder called <code>apple_health_export</code>."] },
        { type: "file", t: "Pick export.xml", p: ["Tap the button and choose <code>export.xml</code> from that folder. Everything stays on your phone; big files can take a few minutes, so keep the screen on."] },
      ] };
    }
    const icl = USER_LINKS[goal] || ICLOUD_LINKS[goal];
    const auto = {
      health: { t: "Make it automatic", p: ["In Shortcuts open the <strong>Automation</strong> tab → <strong>＋</strong> → <strong>Time of Day</strong> → pick <strong>10:00 PM</strong>, <strong>Daily</strong> → <strong>Run Immediately</strong> → choose “" + sc + "”.", "Want sleep, weight or heart rate too? Open <em>All guides</em> at the bottom."] },
      apple_pay: { t: "Done!", p: ["Now every tap-to-pay with those cards is logged for you. Check the Money tab after your next purchase."] },
      meds: { t: "Use it with Siri", p: ["Say “Hey Siri, " + sc + "”, or assign it to your Action Button or Back Tap."] },
      workout: { t: "Make it automatic", p: ["Shortcuts → <strong>Automation</strong> → <strong>＋</strong> → <strong>Workout</strong> → <strong>Ends</strong> → <strong>Run Immediately</strong> → choose “" + sc + "”."] },
    }[goal];
    if (icl && _ICLOUD_OK.test(icl)) {
      return { g, kind, steps: [link, { type: "get", t: "Get the ready-made Shortcut", url: icl, p: ["Tap the button, then <strong>Add Shortcut</strong>. When it asks for your link, <strong>paste the private link from step 1</strong>."] }, test].concat(auto ? [auto] : []) };
    }
    const dflt = (guideId) => {
      const gd = guides("", origin).find((x) => x.id === guideId);
      const lines = ((gd && gd.steps) || []).filter((x) => !/header|X-Shortcut-Token/i.test(x)).map((x) => x.replace(/the Endpoint URL below/gi, "your private link").replace(/Endpoint URL below/gi, "your private link"));
      return { t: "Build the Shortcut", p: lines.concat(["Paste <strong>your private link</strong> as the URL (from step 1). No header needed. Set <strong>Method = POST</strong> and <strong>Request Body = JSON</strong>."]) };
    };
    const byGoal = {
      health: [
        { t: "Make a new Shortcut", p: ["Open the <strong>Shortcuts</strong> app → tap <strong>＋</strong> → name it <strong>" + sc + "</strong>."] },
        { t: "Read today's steps", p: ["Add <strong>Find Health Samples</strong>: Type = <strong>Steps</strong>, Start Date = <strong>Today</strong>.", "Then add <strong>Calculate Statistics</strong> and choose <strong>Sum</strong>."] },
        _post("health", sc, "Tap <strong>Add new field</strong> → <strong>Number</strong>. Name it <code>steps</code> and, for the value, tap the <strong>Statistics</strong> result.", ["steps"], "No date or header needed. LifeLedger dates it for you."),
        test, auto,
      ],
      apple_pay: [
        { t: "Start an automation", p: ["Shortcuts → <strong>Automation</strong> tab → <strong>＋</strong> → <strong>Transaction</strong>. Pick your cards, choose <strong>Run Immediately</strong>, then <strong>Next</strong> → <strong>New Blank Automation</strong>."] },
        _post("transaction", sc, "Add fields: <code>merchant</code> = <em>Shortcut Input → Merchant</em>, <code>amount</code> = <em>Shortcut Input → Amount</em>, <code>card</code> = the exact name of your account in LifeLedger (for example Apple Card).", ["merchant", "amount", "card"]),
        test, auto,
      ],
      meds: [
        { t: "Make a new Shortcut", p: ["Open <strong>Shortcuts</strong> → <strong>＋</strong> → name it <strong>" + sc + "</strong>."] },
        _post("medication", sc, "Add a <strong>Text</strong> field named <code>name</code> with the medication's name (for example Morning Meds).", ["name"]),
        test, auto,
      ],
      workout: [
        { t: "Make a new Shortcut", p: ["Open <strong>Shortcuts</strong> → <strong>＋</strong> → name it <strong>" + sc + "</strong>.", "Add <strong>Find Workouts</strong> (Sort by Start Date, Latest First, Limit 1)."] },
        _post("workout", sc, "Add fields: <code>type</code> (Text, e.g. Running), <code>duration_min</code> (Number) and optionally <code>distance_mi</code> and <code>calories</code>, using the workout's details.", ["type", "duration_min", "distance_mi", "calories"]),
        test, auto,
      ],
    };
    const base = byGoal[goal] || [dflt(goal), test];
    return { g, kind, steps: [link].concat(base).filter(Boolean) };
  }

  function describe(it) {
    const p = (it && it.payload) || {};
    const k = String((it && it.kind) || "");
    if (k === "health") return p.steps != null ? `${Number(p.steps).toLocaleString()} steps` : "a health entry";
    if (k === "transaction") return `${p.merchant || "a purchase"}${p.amount != null ? ` ($${Number(p.amount).toFixed(2)})` : ""}`;
    if (k === "medication") return String(p.name || "a medication log");
    if (k === "workout") return String(p.type || p.title || "a workout");
    return `a ${k || "new"} item`;
  }
  const isTest = (it) => /LifeLedger test/i.test(String(((it && it.payload) || {}).notes || ((it && it.payload) || {}).merchant || ""));

  // Inbox timestamps are UTC ISO strings; a 10 PM nightly run must land on the LOCAL day it was sent.
  function localDay(iso) {
    const raw = String(iso || "").trim();
    if (!raw) return "";
    const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : raw.replace(" ", "T") + "Z");
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }


  return {
    goals: _GOALS,
    moreGoals: _MORE_GOALS,
    kinds: _KIND,
    iclouds: ICLOUD_LINKS,
    setUserLinks,
    parseUserLinks,
    userLinks: () => ({ ...USER_LINKS }),
    linkGoals: [["health", "🌙 Send my steps every night"], ["apple_pay", "💳 Log Apple Pay purchases"], ["meds", "💊 Log meds with Siri"], ["workout", "🏃 Log my workouts"]],
    isValidIcloud: (v) => _ICLOUD_OK.test(String(v || "").trim()),
    guides,
    wizard,
    describe,
    isTest,
    localDay,
  };
})();
