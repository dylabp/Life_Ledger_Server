/* =====================================================================
 * LifeLedger Mobile PWA — iPhone Shortcuts, Webhook Inbox & Apple Health
 *
 * Because iOS PWAs cannot access HealthKit or Apple Wallet directly, this
 * hub provides:
 *   1. Ingest-only Shortcut tokens (cannot read your encrypted vault).
 *   2. Temporary server inbox -> Pull & encrypt into local LifeLedger tables
 *      -> Auto-purge plaintext from the server immediately.
 *   3. On-device Apple Health export.xml / CSV importer.
 *   4. Step-by-step copy-paste guides for every iPhone automation possible:
 *      Apple Health, Apple Pay, Siri Meds, Work Shifts, Gig Logs, Notes,
 *      Reminders, and Health Auto Export app.
 * ===================================================================== */
window.MobileShortcutsHub = (function () {
  "use strict";

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function ensureStore(state) {
    if (!state.shortcutsHub) {
      state.shortcutsHub = {
        loading: false,
        tokens: [],
        inboxCount: 0,
        lastCreatedToken: "",
        lastPullMsg: "",
        healthMsg: "",
        guideOpen: "health",
        err: "",
      };
    }
    return state.shortcutsHub;
  }

  function _origin() {
    return window.location.origin;
  }

  async function refresh(state, api, rerender) {
    const sh = ensureStore(state);
    if (!state.auth || !state.auth.token || !navigator.onLine) return;
    sh.loading = true;
    sh.err = "";
    try {
      const r = await api("/sync/v1/shortcuts/tokens");
      sh.tokens = (r && r.tokens) || [];
      sh.inboxCount = Number((r && r.inbox_count) || 0);
    } catch (e) {
      sh.err = (e && e.message) || "Could not load Shortcut tokens.";
    } finally {
      sh.loading = false;
      rerender();
    }
  }

  function _todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  async function _copy(txt, toast) {
    try {
      await navigator.clipboard.writeText(txt);
      toast("Copied to clipboard ✓");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); toast("Copied to clipboard ✓"); } catch { toast("Copy manually from box", true); }
      ta.remove();
    }
  }

  function _applyItemToDb(item, upsertFn, tblFn) {
    const kind = String(item.kind || "generic").toLowerCase();
    const p = item.payload || {};
    const dt = String(p.date || (p.timestamp ? String(p.timestamp).slice(0, 10) : "") || _todayStr()).slice(0, 10);

    if (kind === "transaction") {
      let amt = Number(String(p.amount ?? 0).replace(/[^0-9.-]/g, ""));
      if (!Number.isFinite(amt)) amt = 0;
      const type = String(p.type || (amt > 0 && p.is_income ? "income" : "expense")).toLowerCase();
      if (type === "expense" && amt > 0) amt = -Math.abs(amt);
      upsertFn("transactions", {
        date: dt,
        merchant: String(p.merchant || p.payee || p.name || "Apple Pay").slice(0, 120),
        amount: amt,
        type,
        category: String(p.category || "Uncategorized").slice(0, 60),
        notes: String(p.notes || (p.card ? `Card: ${p.card}` : "Imported via iPhone Shortcut")).slice(0, 300),
      });
      return "transaction";
    }
    if (kind === "health") {
      const rows = tblFn("wellness_logs");
      const existing = rows.find((r) => String(r.date || "").slice(0, 10) === dt) || {};
      const patch = { ...existing, date: dt };
      if (p.steps != null && p.steps !== "") patch.steps = Number(p.steps) || patch.steps;
      if (p.sleep_hours != null && p.sleep_hours !== "") patch.sleep_hours = Number(p.sleep_hours) || patch.sleep_hours;
      if (p.weight_lbs != null && p.weight_lbs !== "") patch.weight_lbs = Number(p.weight_lbs) || patch.weight_lbs;
      if (p.water_oz != null && p.water_oz !== "") patch.water_oz = Number(p.water_oz) || patch.water_oz;
      if (p.resting_hr != null && p.resting_hr !== "") patch.resting_hr = Number(p.resting_hr) || patch.resting_hr;
      if (p.active_calories != null && p.active_calories !== "") patch.active_calories = Number(p.active_calories) || patch.active_calories;
      if (p.notes) patch.notes = String(p.notes).slice(0, 300);
      upsertFn("wellness_logs", patch);
      return "health";
    }
    if (kind === "workout") {
      upsertFn("workouts", {
        date: dt,
        type: String(p.type || p.workout_type || "Workout").slice(0, 60),
        duration_min: Number(p.duration_min || p.minutes || 0) || 0,
        distance_mi: Number(p.distance_mi || p.distance || 0) || 0,
        calories: Number(p.calories || p.active_calories || 0) || 0,
        notes: String(p.notes || "Imported via iPhone Shortcut").slice(0, 300),
      });
      return "workout";
    }
    if (kind === "medication") {
      const meds = tblFn("medications");
      const nm = String(p.name || p.medication || "").trim().toLowerCase();
      const matched = meds.find((m) => String(m.name || "").toLowerCase().includes(nm));
      upsertFn("medication_logs", {
        medication_id: matched ? matched.id : null,
        medication_name: matched ? matched.name : (String(p.name || "Medication").slice(0, 80)),
        date: dt,
        slot: String(p.slot || "manual").slice(0, 30),
        status: "taken",
        taken_at: String(p.taken_at || new Date().toISOString()).slice(0, 25),
        notes: String(p.notes || "Logged via Siri / Shortcut").slice(0, 200),
      });
      return "medication";
    }
    if (kind === "reminder") {
      upsertFn("reminders", {
        title: String(p.title || p.name || "Shortcut Reminder").slice(0, 140),
        due_date: String(p.due_date || dt).slice(0, 10),
        priority: String(p.priority || "medium"),
        notes: String(p.notes || "").slice(0, 300),
        completed: 0,
      });
      return "reminder";
    }
    if (kind === "note") {
      upsertFn("notes", {
        title: String(p.title || "iPhone Note").slice(0, 140),
        content: String(p.content || p.body || p.text || "").slice(0, 4000),
        category: String(p.category || "Shortcuts").slice(0, 40),
      });
      return "note";
    }
    if (kind === "shift") {
      upsertFn("notes", {
        title: `Shift ${String(p.action || "check-in")} — ${String(p.job_name || "Work")}`,
        content: `Logged via iPhone Shortcut at ${String(p.timestamp || new Date().toISOString())}\n${String(p.notes || "")}`,
        category: "Shifts",
      });
      return "shift";
    }
    if (kind === "gig") {
      upsertFn("notes", {
        title: `Gig Log: ${String(p.platform || "Gig")} (${dt})`,
        content: `Pay: $${Number(p.pay || 0).toFixed(2)} | Tips: $${Number(p.tips || 0).toFixed(2)} | Miles: ${Number(p.miles || 0)} | Hours: ${Number(p.hours || 0)}\n${String(p.notes || "")}`,
        category: "Gig Work",
      });
      return "gig";
    }
    upsertFn("notes", {
      title: `Shortcut Item (${dt})`,
      content: JSON.stringify(p, null, 2).slice(0, 4000),
      category: "Shortcuts",
    });
    return "generic";
  }

  async function pullAndImport(state, api, upsertFn, tblFn, saveLocalFn, toast, rerender) {
    const sh = ensureStore(state);
    if (!state.auth || !state.auth.token) return;
    try {
      const r = await api("/sync/v1/shortcuts/inbox");
      const items = (r && r.items) || [];
      if (!items.length) {
        sh.inboxCount = 0;
        sh.lastPullMsg = "Inbox is empty — nothing queued.";
        toast("Shortcut inbox is empty.");
        rerender();
        return;
      }
      const counts = {};
      const ids = [];
      for (const it of items) {
        const k = _applyItemToDb(it, upsertFn, tblFn);
        counts[k] = (counts[k] || 0) + 1;
        ids.push(it.id);
      }
      if (saveLocalFn) await saveLocalFn();
      await api("/sync/v1/shortcuts/inbox/ack", { method: "POST", body: JSON.stringify({ ids }) });
      sh.inboxCount = 0;
      const summary = Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ");
      sh.lastPullMsg = `Imported & purged from server: ${summary}`;
      toast(`Imported ${items.length} Shortcut item(s) ✓`);
      rerender();
    } catch (e) {
      toast((e && e.message) || "Could not import Shortcut inbox.", true);
    }
  }

  async function importAppleHealthXml(file, upsertFn, tblFn, saveLocalFn, toast, rerender, state) {
    const sh = ensureStore(state);
    if (!file) return;
    try {
      sh.healthMsg = `Reading ${file.name}…`;
      rerender();
      const text = await file.text();
      // Aggregate key Apple Health records by YYYY-MM-DD (last 365 days max to keep mobile snappy)
      const byDay = {};
      const getDay = (d) => { if (!byDay[d]) byDay[d] = { date: d }; return byDay[d]; };
      const reRec = /<Record[^>]*type="([^"]+)"[^>]*startDate="(\d{4}-\d{2}-\d{2})[^"]*"[^>]*value="([^"]+)"/g;
      let m;
      let matched = 0;
      while ((m = reRec.exec(text)) !== null) {
        const tp = m[1];
        const day = m[2];
        const val = Number(m[3]);
        if (!Number.isFinite(val)) continue;
        const row = getDay(day);
        if (tp === "HKQuantityTypeIdentifierStepCount") { row.steps = Math.round((row.steps || 0) + val); matched++; }
        else if (tp === "HKQuantityTypeIdentifierBodyMass") { row.weight_lbs = Math.round(val * 10) / 10; matched++; }
        else if (tp === "HKQuantityTypeIdentifierActiveEnergyBurned") { row.active_calories = Math.round((row.active_calories || 0) + val); matched++; }
        else if (tp === "HKQuantityTypeIdentifierRestingHeartRate") { row.resting_hr = Math.round(val); matched++; }
        else if (tp === "HKQuantityTypeIdentifierDietaryWater") { row.water_oz = Math.round(((row.water_oz || 0) + val) * 10) / 10; matched++; }
      }
      const existing = tblFn("wellness_logs");
      const days = Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date)).slice(-180);
      for (const d of days) {
        const prev = existing.find((r) => String(r.date || "").slice(0, 10) === d.date) || {};
        upsertFn("wellness_logs", { ...prev, ...d });
      }
      // Also parse Workout tags
      const reWk = /<Workout[^>]*workoutActivityType="([^"]+)"[^>]*duration="([^"]+)"[^>]*startDate="(\d{4}-\d{2}-\d{2})/g;
      let wkCnt = 0;
      let wm;
      const wkArr = [];
      while ((wm = reWk.exec(text)) !== null) {
        wkArr.push({
          date: wm[3],
          type: String(wm[1]).replace("HKWorkoutActivityType", ""),
          duration_min: Math.round(Number(wm[2]) || 0),
          notes: "Imported from Apple Health export.xml",
        });
      }
      for (const w of wkArr.slice(-120)) {
        upsertFn("workouts", w);
        wkCnt++;
      }
      if (saveLocalFn) await saveLocalFn();
      sh.healthMsg = `Imported ${days.length} day(s) of Health data (${matched} samples) + ${wkCnt} workout(s)!`;
      toast(sh.healthMsg);
      rerender();
    } catch (e) {
      sh.healthMsg = `Import error: ${(e && e.message) || "Invalid export.xml"}`;
      toast(sh.healthMsg, true);
      rerender();
    }
  }

  function _guides(tokenPreview) {
    const base = _origin();
    const tok = tokenPreview || "YOUR_TOKEN_HERE";
    return [
      {
        id: "health",
        title: "🍎 Apple Health Daily Auto-Sync",
        endpoint: `${base}/sync/v1/ingest/health`,
        token: tok,
        body: `{\n  "date": "2026-12-24",\n  "steps": 8420,\n  "sleep_hours": 7.4,\n  "weight_lbs": 172.5,\n  "active_calories": 480,\n  "resting_hr": 58,\n  "water_oz": 64\n}`,
        steps: [
          "Open Apple Shortcuts → tap + → add 'Find Health Samples' (Steps, today → Sum).",
          "Repeat for Sleep, Weight, Active Energy, Resting Heart Rate, or Water (keep what you track).",
          "Add 'Get Contents of URL' → Method: POST → Request Body: JSON.",
          "Add Header: X-Shortcut-Token = your generated token above.",
          "Under Automation → + → Time of Day (e.g., 10:00 PM daily, Run Immediately).",
        ],
      },
      {
        id: "apple_pay",
        title: "💳 Apple Pay / Wallet Auto-Log",
        endpoint: `${base}/sync/v1/ingest/transaction`,
        token: tok,
        body: `{\n  "merchant": "Merchant (from Shortcut Input)",\n  "amount": -12.50,\n  "card": "Apple Card",\n  "category": "Dining",\n  "notes": "Auto-logged from Apple Pay"\n}`,
        steps: [
          "Open Apple Shortcuts → Automation → + → Transaction.",
          "Pick your cards (Apple Card, Debit, Credit) → set 'Run Immediately'.",
          "Add 'Get Contents of URL' → POST to the endpoint above with your token header.",
          "Map Shortcut Input's Merchant & Amount into the JSON fields (prefix expense with -).",
        ],
      },
      {
        id: "meds",
        title: "💊 Siri: Log Medication Taken",
        endpoint: `${base}/sync/v1/ingest/medication`,
        token: tok,
        body: `{\n  "name": "Morning Meds",\n  "slot": "AM",\n  "notes": "Logged via Siri"\n}`,
        steps: [
          "Create a Shortcut named 'Log Morning Meds'.",
          "Add 'Get Contents of URL' → POST with your token header and JSON body above.",
          "Say 'Hey Siri, Log Morning Meds' or bind it to your iPhone Action Button!",
        ],
      },
      {
        id: "shift",
        title: "🕒 Work Shift Arrive / Leave Auto-Log",
        endpoint: `${base}/sync/v1/ingest/shift`,
        token: tok,
        body: `{\n  "action": "clock_in",\n  "job_name": "Primary Job",\n  "notes": "Auto location trigger"\n}`,
        steps: [
          "Shortcuts → Automation → + → Arrive (pick your workplace address).",
          "POST JSON with action = 'clock_in'. Duplicate with Leave → 'clock_out'.",
        ],
      },
      {
        id: "gig",
        title: "🚗 Gig Driving Quick-Log (Spark / DoorDash)",
        endpoint: `${base}/sync/v1/ingest/gig`,
        token: tok,
        body: `{\n  "platform": "Spark",\n  "pay": 85.00,\n  "tips": 24.50,\n  "miles": 42,\n  "hours": 3.5\n}`,
        steps: [
          "Use 'Ask for Input' for Pay, Tips, Miles & Hours → POST to the endpoint above.",
          "Run from your Home Screen or at the end of a driving block.",
        ],
      },
      {
        id: "reminder",
        title: "☑ Quick Siri Reminder / Note",
        endpoint: `${base}/sync/v1/ingest/reminder`,
        token: tok,
        body: `{\n  "title": "Pick up prescriptions",\n  "due_date": "2026-12-25",\n  "priority": "high"\n}`,
        steps: [
          "Use 'Ask for Input' (or Dictate Text) → POST to /ingest/reminder (or /ingest/note).",
        ],
      },
      {
        id: "hae",
        title: "📲 Health Auto Export App (Optional Live Sync)",
        endpoint: `${base}/sync/v1/ingest/health`,
        token: tok,
        body: `Header: X-Shortcut-Token: ${tok}\nMethod: POST\nURL: ${base}/sync/v1/ingest/health`,
        steps: [
          "If you prefer zero manual Shortcuts, install 'Health Auto Export' from the App Store.",
          "Create a REST API automation pointing to the URL above with the X-Shortcut-Token header.",
          "Set format to JSON — LifeLedger ingests & purges the queue on next open!",
        ],
      },
    ];
  }

  function render(state) {
    const sh = ensureStore(state);
    const signedIn = Boolean(state.auth && state.auth.token);
    if (signedIn && !sh.loading && sh.tokens.length === 0 && !sh.err && navigator.onLine && !sh._didAuto) {
      sh._didAuto = true;
      setTimeout(() => { if (window._llRefreshShortcuts) window._llRefreshShortcuts(); }, 0);
    }
    const guides = _guides(sh.lastCreatedToken);
    const openG = guides.find((g) => g.id === sh.guideOpen) || guides[0];

    return `
      <div class="m-card">
        <div class="m-card-title"><span>⚡ iPhone Shortcuts &amp; Automations</span><span class="m-pill blue">E2EE Safe Queue</span></div>
        <div class="m-row-sub">Apple blocks PWAs from HealthKit &amp; Apple Pay directly — use <strong>iOS Shortcuts</strong> with an <strong>ingest-only token</strong> (cannot read your vault). Items stay in a temporary queue until you tap <strong>Pull &amp; Encrypt</strong>, which saves locally and <strong>deletes</strong> the server copy.</div>
      </div>

      ${signedIn ? `
        <div class="m-card">
          <div class="m-card-title"><span>📥 Shortcut Inbox Queue</span><span class="m-pill ${sh.inboxCount > 0 ? "amber" : "green"}">${sh.inboxCount} queued</span></div>
          ${sh.lastPullMsg ? `<div class="m-pill green" style="white-space:normal;text-align:left;padding:7px 10px">${esc(sh.lastPullMsg)}</div>` : ""}
          <div class="m-btn-row">
            <button type="button" class="m-btn primary sm" id="btn-m-sc-pull">⬇ Pull &amp; Encrypt (${sh.inboxCount})</button>
            <button type="button" class="m-btn sm" id="btn-m-sc-refresh">↻ Refresh</button>
            ${sh.inboxCount > 0 ? `<button type="button" class="m-btn danger sm" id="btn-m-sc-clear">Clear</button>` : ""}
          </div>
        </div>

        <div class="m-card">
          <div class="m-card-title"><span>🔑 Ingest-Only API Tokens (${sh.tokens.length})</span><button type="button" class="m-btn primary sm" id="btn-m-sc-new-tok">＋ New Token</button></div>
          ${sh.err ? `<div class="m-pill red">${esc(sh.err)}</div>` : ""}
          ${sh.lastCreatedToken ? `
            <div style="background:rgba(0,200,5,0.08);border:1px solid rgba(0,200,5,0.35);border-radius:10px;padding:10px;margin:8px 0">
              <div style="font-size:11.5px;font-weight:700;margin-bottom:4px">Copy this token now (shown once):</div>
              <code style="word-break:break-all;font-size:11.5px;display:block;margin-bottom:6px">${esc(sh.lastCreatedToken)}</code>
              <button type="button" class="m-btn primary sm" data-m-sc-copy="${esc(sh.lastCreatedToken)}">📋 Copy Token</button>
            </div>
          ` : ""}
          ${sh.tokens.map((t) => `
            <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--m-border);padding:8px 0;gap:6px">
              <div><strong>${esc(t.label)}</strong><div class="m-row-sub"><code>${esc(t.token_prefix)}…</code>${t.last_used_at ? ` • used ${esc(t.last_used_at.slice(0, 16).replace("T", " "))}` : " • never used"}</div></div>
              <button type="button" class="m-btn danger sm" data-m-sc-revoke="${esc(t.id)}">Revoke</button>
            </div>
          `).join("") || `<div class="m-row-sub">No tokens yet — tap <strong>＋ New Token</strong> to connect Apple Health, Apple Pay, or Siri.</div>`}
        </div>
      ` : `
        <div class="m-card"><div class="m-row-sub">Sign in to your sync server to generate iPhone Shortcut tokens and pull queued items. (You can still use the offline Apple Health XML importer below!)</div></div>
      `}

      <div class="m-card">
        <div class="m-card-title"><span>🍎 Apple Health export.xml Importer</span><span class="m-pill green">100% On-Device</span></div>
        <div class="m-row-sub">On iPhone: <strong>Health → Profile → Export All Health Data</strong> → unzip → pick <code>export.xml</code> below. Imports Steps, Weight, Active Calories, Resting HR, Water &amp; Workouts straight into LifeLedger locally.</div>
        ${sh.healthMsg ? `<div class="m-pill blue" style="white-space:normal;text-align:left;padding:7px 10px">${esc(sh.healthMsg)}</div>` : ""}
        <button type="button" class="m-btn primary sm" id="btn-m-health-xml-pick">📂 Import Apple Health export.xml</button>
        <input type="file" id="inp-m-health-xml" accept=".xml,text/xml" style="display:none" />
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>📖 Step-by-Step iPhone Setup Guides</span></div>
        <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:6px">
          ${guides.map((g) => `<button type="button" class="m-chip ${openG.id === g.id ? "active" : ""}" data-m-sc-guide="${esc(g.id)}" style="white-space:nowrap">${esc(g.title.split(" ").slice(0, 2).join(" "))}</button>`).join("")}
        </div>
        <div style="border-top:1px solid var(--m-border);padding-top:10px;margin-top:6px">
          <div style="font-weight:700;font-size:13.5px;margin-bottom:6px">${esc(openG.title)}</div>
          <ol style="margin:0 0 10px 18px;padding:0;font-size:12px;line-height:1.5">
            ${openG.steps.map((s) => `<li style="margin-bottom:4px">${esc(s)}</li>`).join("")}
          </ol>
          <div style="font-size:11px;font-weight:700;margin-bottom:3px">Endpoint URL (POST)</div>
          <div style="display:flex;gap:6px;align-items:center;margin-bottom:8px">
            <code style="font-size:11px;word-break:break-all;flex:1;padding:6px;border-radius:7px;background:rgba(128,128,128,0.12)">${esc(openG.endpoint)}</code>
            <button type="button" class="m-btn sm" data-m-sc-copy="${esc(openG.endpoint)}">Copy</button>
          </div>
          <div style="font-size:11px;font-weight:700;margin-bottom:3px">Header</div>
          <div style="display:flex;gap:6px;align-items:center;margin-bottom:8px">
            <code style="font-size:11px;word-break:break-all;flex:1;padding:6px;border-radius:7px;background:rgba(128,128,128,0.12)">X-Shortcut-Token: ${esc(openG.token)}</code>
            <button type="button" class="m-btn sm" data-m-sc-copy="${esc(openG.token)}">Copy</button>
          </div>
          <div style="font-size:11px;font-weight:700;margin-bottom:3px">Example JSON Body</div>
          <pre style="font-size:11px;white-space:pre-wrap;padding:8px;border-radius:8px;background:rgba(128,128,128,0.12);margin:0 0 6px;overflow-x:auto">${esc(openG.body)}</pre>
          <button type="button" class="m-btn sm" data-m-sc-copy="${esc(openG.body)}">Copy JSON Template</button>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>ℹ️ What's Still Native-Only on iPhone?</span></div>
        <div class="m-row-sub">Direct background HealthKit API, system-wide Password AutoFill, screen-off GPS run recording, native Lock Screen widgets &amp; Apple Watch apps require a compiled Swift/Xcode app ($99/yr Apple Developer account). Everything else works right here via Shortcuts, Web Push, and <code>.ics</code> alarms!</div>
      </div>
    `;
  }

  function handleClick(target, ctx) {
    const { state, api, upsert, tbl, saveLocal, toast, rerender } = ctx;
    const sh = ensureStore(state);
    if (target.closest("#btn-m-sc-refresh")) { refresh(state, api, rerender); return true; }
    if (target.closest("#btn-m-sc-pull")) { pullAndImport(state, api, upsert, tbl, saveLocal, toast, rerender); return true; }
    if (target.closest("#btn-m-sc-clear")) {
      if (!confirm("Delete all queued Shortcut items on the server without importing?")) return true;
      api("/sync/v1/shortcuts/inbox", { method: "DELETE" })
        .then(() => { sh.inboxCount = 0; toast("Cleared inbox ✓"); rerender(); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (target.closest("#btn-m-sc-new-tok")) {
      const lbl = prompt("Label for this Shortcut token (e.g. Apple Health / Apple Pay):", "iPhone Shortcuts");
      if (lbl === null) return true;
      api("/sync/v1/shortcuts/tokens", { method: "POST", body: JSON.stringify({ label: lbl || "iPhone Shortcuts" }) })
        .then((r) => { sh.lastCreatedToken = r.token || ""; sh.tokens = r.tokens || sh.tokens; toast("Token created — copy it now! ✓"); rerender(); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    const revBtn = target.closest("[data-m-sc-revoke]");
    if (revBtn) {
      if (!confirm("Revoke this token? Any Shortcut using it will stop working.")) return true;
      api(`/sync/v1/shortcuts/tokens/${revBtn.dataset.mScRevoke}`, { method: "DELETE" })
        .then((r) => { sh.tokens = r.tokens || []; toast("Token revoked"); rerender(); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    const cp = target.closest("[data-m-sc-copy]");
    if (cp) { _copy(cp.dataset.mScCopy, toast); return true; }
    const gBtn = target.closest("[data-m-sc-guide]");
    if (gBtn) { sh.guideOpen = gBtn.dataset.mScGuide; rerender(); return true; }
    if (target.closest("#btn-m-health-xml-pick")) {
      const inp = document.getElementById("inp-m-health-xml");
      if (inp) inp.click();
      return true;
    }
    return false;
  }

  return { refresh, render, handleClick, importAppleHealthXml, pullAndImport };
})();
