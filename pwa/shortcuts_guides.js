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
          ["sleep_minutes", "number", "Alternative to sleep_hours if Shortcuts shows your sleep in minutes. Send one or the other."],
          ["weight_kg", "number", "Alternative to weight_lbs for kilograms. LifeLedger converts it."],
          ["water_ml", "number", "Alternative to water_oz for millilitres. LifeLedger converts it."],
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
          ["duration_sec", "number", "Alternative to duration_min when Shortcuts gives seconds."],
          ["distance_km", "number", "Alternative to distance_mi for kilometres. LifeLedger converts it."],
        ],
        steps: [
          "In Apple Shortcuts, add 'Find All Workouts' (Start Date is Today, Sort by Start Date Latest First, Limit 1).",
          "Add 'Date' → 'Format Date' (Custom: yyyy-MM-dd).",
          "Add 'Get Contents of URL' → paste the Endpoint URL below → Show More → Method: POST.",
          "Headers → Key: X-Shortcut-Token | Value: paste your token.",
          "Request Body → JSON → add the keys shown in the template below and run once to test!",
          "Running? Use the 'Log my runs' guide instead: it saves to the Running app with pace, heart rate and de-duplication.",
        ],
      },
      {
        id: "run",
        title: "🏃‍♂️ Log a Run to the Running app",
        subtitle: "Free • Runs after each Apple Watch run • saved with pace & heart rate",
        endpoint: `${base}/sync/v1/ingest/run`,
        token: tok,
        body: `{\n  "kind": "run",\n  "date": "2026-12-26",\n  "start_time": "07:15",\n  "distance_mi": 3.1,\n  "duration_sec": 1720,\n  "avg_hr": 151,\n  "calories": 310\n}`,
        fields: [
          ["kind", "text", "Always the text run. Keeps it working on older sync servers too."],
          ["date", "YYYY-MM-DD", "Optional. Leave out and LifeLedger uses the day it arrives."],
          ["distance_mi", "number", "Miles. Or send distance_km (kilometres) instead."],
          ["duration_sec", "number", "Seconds. Or duration_min (minutes), or duration as 0:28:40."],
          ["start_time", "text", "Optional, e.g. 07:15. Helps tell two runs on the same day apart."],
          ["avg_hr / max_hr", "number", "Optional heart rate in bpm."],
          ["calories", "number", "Optional active calories."],
          ["elevation_gain_ft / elevation_m", "number", "Optional climb."],
        ],
        steps: [
          "Add 'Find Workouts': Workout Type is Running, Sort by Start Date (Latest First), Limit 1.",
          "Add 'Get Details of Workouts' for Distance and Duration (add Average Heart Rate and Active Energy if you like).",
          "Add 'Get Contents of URL' → paste the Endpoint URL below → Show More → Method: POST.",
          "Headers → Key: X-Shortcut-Token | Value: paste your token.",
          "Request Body → JSON → add the keys shown in the template below. A run needs both a distance and a duration; without them it is saved as a plain workout instead.",
          "Make it automatic: Automation → ＋ → Workout → Ends → Run Immediately.",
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
        body: `{\n  "merchant": "Merchant (from Shortcut Input)",\n  "amount": 12.50,\n  "type": "expense",\n  "card": "Apple Card",\n  "category": "Dining",\n  "time": "2026-12-30T14:05:00",\n  "notes": "Auto-logged from Apple Pay"\n}`,
        fields: [
          ["merchant", "text", "Pick Shortcut Input → Merchant."],
          ["amount", "number", "Dollar amount (positive works; sign is handled by type)."],
          ["type", "text", "expense (default), payment, refund, or income."],
          ["card", "text", "Exact account name (e.g. Apple Card) — links transaction & updates its running balance!"],
          ["category", "text", "Optional category name."],
          ["time", "text", "Optional: Current Date as ISO 8601. If Wallet fires twice for one tap, LifeLedger stores it once."],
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
  const ICLOUD_LINKS = { health: "", apple_pay: "", meds: "", workout: "", run: "" };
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
    { id: "health", ico: "🌙", title: "Send my daily health every night", sub: "Steps, sleep, weight & more • pick what you want • about 5 min" },
    { id: "apple_pay", ico: "💳", title: "Log Apple Pay purchases", sub: "Free • about 5 min" },
    { id: "meds", ico: "💊", title: "Log meds with Siri", sub: "Free • about 3 min" },
    { id: "workout", ico: "🏋️", title: "Log my workouts", sub: "Free • about 5 min" },
    { id: "run", ico: "🏃‍♂️", title: "Log my runs", sub: "Goes to the Running app • about 5 min" },
  ];
  const _MORE_GOALS = [
    { id: "balance", ico: "💵", title: "Update a card balance", sub: "One tap on your Home Screen" },
    { id: "shift", ico: "🕒", title: "Clock in / out by location", sub: "Arrive / Leave automations" },
    { id: "gig", ico: "🚗", title: "Gig driving quick-log", sub: "Pay, tips & miles" },
    { id: "reminder", ico: "☑", title: "Siri reminder or note", sub: "Say it, it lands in LifeLedger" },
    { id: "hae", ico: "📲", title: "Use the Health Auto Export app", sub: "No Shortcut building needed" },
  ];
  const _KIND = { health: "health", apple_pay: "transaction", meds: "medication", workout: "workout", run: "run", balance: "balance", shift: "shift", gig: "gig", reminder: "reminder", hae: "health" };
  const _SHORTCUT_NAME = { health: "Send Health to LifeLedger", apple_pay: "Log Apple Pay to LifeLedger", meds: "Log Meds", workout: "Send Workout to LifeLedger", run: "Send Run to LifeLedger" };

  // What the daily-health Shortcut can send. Each entry becomes one tick box, one "Read …" step and its JSON field(s).
  // `chips` are the exact key names the person types into the Shortcut; `sample` is what "Send a sample" posts.
  const HEALTH_METRICS = [
    { key: "steps", ico: "👟", label: "Steps", sub: "Total for today", def: true, chips: ["steps"], field: "Name it <code>steps</code> (Number) and use the <strong>Statistics</strong> result.", sample: { steps: 100 },
      read: ["Add <strong>Find Health Samples</strong>: Type = <strong>Steps</strong>, Start Date = <strong>Today</strong>.", "Then add <strong>Calculate Statistics</strong> and choose <strong>Sum</strong>."] },
    { key: "sleep", ico: "😴", label: "Sleep", sub: "Last night", chips: ["sleep_hours", "sleep_minutes"], field: "Name it <code>sleep_hours</code> if the result is in hours, or <code>sleep_minutes</code> if it is in minutes (use whichever your Shortcut shows).", sample: { sleep_hours: 7.5 },
      read: ["Add <strong>Find Health Samples</strong>: Type = <strong>Sleep</strong>, Start Date is in the last <strong>1 day</strong>.", "Tap <strong>Add Filter</strong> → <strong>Value</strong> is not <strong>In Bed</strong> and not <strong>Awake</strong>, so only real sleep counts.", "Add <strong>Calculate Statistics</strong> → <strong>Sum</strong>. It may show minutes or hours; the next step covers both."] },
    { key: "weight", ico: "⚖️", label: "Weight", sub: "Most recent", chips: ["weight_lbs", "weight_kg"], field: "Name it <code>weight_lbs</code> for pounds or <code>weight_kg</code> for kilograms, matching what the result shows.", sample: { weight_lbs: 170 },
      read: ["Add <strong>Find Health Samples</strong>: Type = <strong>Weight</strong>, Sort by Start Date (Latest First), Limit <strong>1</strong>."] },
    { key: "resting_hr", ico: "❤️", label: "Resting heart rate", sub: "Most recent", chips: ["resting_hr"], field: "Name it <code>resting_hr</code> (Number).", sample: { resting_hr: 60 },
      read: ["Add <strong>Find Health Samples</strong>: Type = <strong>Resting Heart Rate</strong>, Sort by Start Date (Latest First), Limit <strong>1</strong>."] },
    { key: "active_calories", ico: "🔥", label: "Active calories", sub: "Total for today", chips: ["active_calories"], field: "Name it <code>active_calories</code> (Number).", sample: { active_calories: 400 },
      read: ["Add <strong>Find Health Samples</strong>: Type = <strong>Active Energy</strong>, Start Date = <strong>Today</strong>.", "Then add <strong>Calculate Statistics</strong> → <strong>Sum</strong>."] },
    { key: "water", ico: "💧", label: "Water", sub: "Total for today", chips: ["water_oz", "water_ml"], field: "Name it <code>water_oz</code> for fluid ounces or <code>water_ml</code> for millilitres.", sample: { water_oz: 64 },
      read: ["Add <strong>Find Health Samples</strong>: Type = <strong>Water</strong>, Start Date = <strong>Today</strong>.", "Then add <strong>Calculate Statistics</strong> → <strong>Sum</strong>."] },
  ];
  /** Only known keys, in catalog order; never empty (steps is the beginner default). */
  const pickMetrics = (sel) => {
    const want = new Set(Array.isArray(sel) ? sel : []);
    const out = HEALTH_METRICS.filter((m) => want.has(m.key)).map((m) => m.key);
    return out.length ? out : HEALTH_METRICS.filter((m) => m.def).map((m) => m.key);
  };

  const _LINK_NOTE = "This private link lets your iPhone <strong>send</strong> data to LifeLedger. It can't read anything, and you can switch it off any time under <em>Private links</em> below.";
  const _post = (kind, name, fields, chips, extra) => ({ t: "Add “Get Contents of URL”", p: [
    "Add the action <strong>Get Contents of URL</strong>. Tap the URL box and <strong>paste your private link</strong> (copy it from step 1).",
    "Tap the small arrow <strong>›</strong> to show more: set <strong>Method = POST</strong> and <strong>Request Body = JSON</strong>.",
    fields,
  ].concat(extra ? [extra] : []), chips });

  function wizard(goal, origin, opts) {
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
      health: { t: "Make it automatic", p: ["In Shortcuts open the <strong>Automation</strong> tab → <strong>＋</strong> → <strong>Time of Day</strong> → pick <strong>10:00 PM</strong>, <strong>Daily</strong> → <strong>Run Immediately</strong> → choose “" + sc + "”.", "Want to add or drop a metric later? Come back to this goal, change the ticks and edit the same Shortcut."] },
      run: { t: "Make it automatic", p: ["Shortcuts → <strong>Automation</strong> → <strong>＋</strong> → <strong>Workout</strong> → <strong>Ends</strong> → <strong>Run Immediately</strong> → choose “" + sc + "”.", "Your runs then show up in the Running app after you pull them in. Nothing is lost if the Running app is turned off; it just stays hidden."] },
      apple_pay: { t: "Done!", p: ["Now every tap-to-pay with those cards is logged for you. Check the Money tab after your next purchase.", "When your monthly statement arrives, import it (Setup Hub → Apple Card). Matching purchases are confirmed, not duplicated."] },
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
    const sel = pickMetrics(opts && opts.metrics);
    const chosen = HEALTH_METRICS.filter((m) => sel.includes(m.key));
    const byGoal = {
      health: [
        { type: "pick", t: "Choose what to send", p: ["Tick everything you want LifeLedger to keep each day. Just <strong>Steps</strong> is a fine start; you can come back and add more."], metrics: HEALTH_METRICS.map((m) => ({ key: m.key, ico: m.ico, label: m.label, sub: m.sub })), selected: sel },
        { t: "Make a new Shortcut", p: ["Open the <strong>Shortcuts</strong> app → tap <strong>＋</strong> → name it <strong>" + sc + "</strong>."] },
      ].concat(chosen.map((m, i) => ({ t: `Read ${m.label.toLowerCase()}`, p: (chosen.length > 1 ? [`<em>Metric ${i + 1} of ${chosen.length}.</em> Keep each “Calculate Statistics” result; you'll use it in the last step.`] : []).concat(m.read) })))
        .concat([
          _post("health", sc, "Tap <strong>Add new field</strong> → <strong>Number</strong> once for each line below, and for the value tap the matching result:<br>" + chosen.map((m) => `${m.ico} <strong>${m.label}</strong>: ${m.field}`).join("<br>"), chosen.reduce((a, m) => a.concat(m.chips), []), "No date or header needed. LifeLedger dates it for you. Leave out any metric you didn't tick."),
          test, auto,
        ]),
      run: [
        { t: "Make a new Shortcut", p: ["Open <strong>Shortcuts</strong> → <strong>＋</strong> → name it <strong>" + sc + "</strong>.", "Add <strong>Find Workouts</strong>: Workout Type is <strong>Running</strong>, Sort by Start Date (Latest First), Limit <strong>1</strong>.", "Add <strong>Get Details of Workouts</strong> for <strong>Distance</strong> and <strong>Duration</strong>. Add <strong>Average Heart Rate</strong> and <strong>Active Energy</strong> too if you want them."] },
        _post("run", sc, "Add a <strong>Text</strong> field named <code>kind</code> with the value <code>run</code>. Then add Number fields: <code>distance_mi</code> (or <code>distance_km</code>) and <code>duration_sec</code> (or <code>duration_min</code>). Optional: <code>avg_hr</code>, <code>calories</code>.", ["kind", "distance_mi", "distance_km", "duration_sec", "duration_min", "avg_hr", "calories"], "A run needs <strong>both</strong> a distance and a duration. Without them it is saved as a plain workout instead, so nothing is lost."),
        test, auto,
      ],
      apple_pay: [
        { t: "Start an automation", p: ["Shortcuts → <strong>Automation</strong> tab → <strong>＋</strong> → <strong>Transaction</strong>. Pick your cards, choose <strong>Run Immediately</strong>, then <strong>Next</strong> → <strong>New Blank Automation</strong>."] },
        _post("transaction", sc, "Add fields: <code>merchant</code> = <em>Shortcut Input → Merchant</em>, <code>amount</code> = <em>Shortcut Input → Amount</em>, <code>card</code> = the exact name of your account in LifeLedger (for example Apple Card). Optional: <code>time</code> = <em>Current Date</em> (format ISO 8601) so a double-fired tap is stored once.", ["merchant", "amount", "card", "time"], "Tap-to-pay only: online purchases, refunds and payments never fire this. Import your monthly statement to fill those in. The statement then <strong>confirms</strong> the taps you logged instead of adding them twice."),
        test, auto,
      ],
      meds: [
        { t: "Make a new Shortcut", p: ["Open <strong>Shortcuts</strong> → <strong>＋</strong> → name it <strong>" + sc + "</strong>."] },
        _post("medication", sc, "Add a <strong>Text</strong> field named <code>name</code> with the medication's name (for example Morning Meds).", ["name"]),
        test, auto,
      ],
      workout: [
        { t: "Make a new Shortcut", p: ["Open <strong>Shortcuts</strong> → <strong>＋</strong> → name it <strong>" + sc + "</strong>.", "Add <strong>Find Workouts</strong> (Sort by Start Date, Latest First, Limit 1)."] },
        _post("workout", sc, "Add fields: <code>type</code> (Text, e.g. Strength), <code>duration_min</code> (Number, or <code>duration_sec</code> if Shortcuts gives seconds) and optionally <code>distance_mi</code> (or <code>distance_km</code>) and <code>calories</code>, using the workout's details.", ["type", "duration_min", "duration_sec", "distance_mi", "distance_km", "calories"], "Logging runs? Use <em>Log my runs</em> instead, so they land in the Running app with pace and heart rate."),
        test, auto,
      ],
    };
    const base = byGoal[goal] || [dflt(goal), test];
    return { g, kind, steps: [link].concat(base).filter(Boolean) };
  }

  function describe(it) {
    // The shared normalizer knows every alias/unit, so the wizard's "We got it: …" matches what actually gets imported.
    if (typeof window !== "undefined" && window.LL_SCINGEST && window.LL_SCINGEST.describe) { try { return window.LL_SCINGEST.describe(it); } catch (_) { /* fall through */ } }
    const p = (it && it.payload) || {};
    const k = String((it && it.kind) || "");
    if (k === "health") return p.steps != null ? `${Number(p.steps).toLocaleString()} steps` : "a health entry";
    if (k === "transaction") return `${p.merchant || "a purchase"}${p.amount != null ? ` ($${Number(p.amount).toFixed(2)})` : ""}`;
    if (k === "medication") return String(p.name || "a medication log");
    if (k === "workout") return String(p.type || p.title || "a workout");
    return `a ${k || "new"} item`;
  }
  const isTest = (it) => /LifeLedger test/i.test(String(((it && it.payload) || {}).notes || ((it && it.payload) || {}).merchant || ""));

  /** The tiny test payload the wizard's "Send a sample" posts. Always carries the "LifeLedger test" marker so isTest() spots it. */
  function sample(kind, metrics) {
    const note = "LifeLedger test — safe to delete";
    if (kind === "health") {
      const sel = pickMetrics(metrics);
      return Object.assign({}, ...HEALTH_METRICS.filter((m) => sel.includes(m.key)).map((m) => m.sample), { notes: note });
    }
    if (kind === "run") return { kind: "run", distance_mi: 0.1, duration_sec: 60, notes: note };
    return ({
      transaction: { merchant: "LifeLedger test", amount: 0.01, type: "expense", notes: note },
      medication: { name: "Test", notes: note },
      workout: { type: "Walking", duration_min: 1, notes: note },
    })[kind] || { notes: note };
  }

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
    linkGoals: [["health", "🌙 Send my daily health every night"], ["apple_pay", "💳 Log Apple Pay purchases"], ["meds", "💊 Log meds with Siri"], ["workout", "🏋️ Log my workouts"], ["run", "🏃‍♂️ Log my runs"]],
    healthMetrics: HEALTH_METRICS,
    pickMetrics,
    sample,
    isValidIcloud: (v) => _ICLOUD_OK.test(String(v || "").trim()),
    guides,
    wizard,
    describe,
    isTest,
    localDay,
  };
})();
