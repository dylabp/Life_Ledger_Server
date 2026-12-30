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
        goal: "",
        step: 0,
        testMsg: "",
        testOk: false,
        metrics: ["steps"], // daily-health Shortcut: which metrics the person ticked (steps is the beginner default)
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

  const _LIAB_TYPES = new Set(["credit_card", "pay_in_4", "student_loan", "car_loan", "auto_loan", "loan", "mortgage", "debt", "personal_loan"]);

  function _matchShortcutAccount(label, tblFn) {
    const raw = String(label || "").trim().toLowerCase();
    if (!raw) return null;
    const accs = (typeof tblFn === "function" ? tblFn("accounts") : []) || [];
    return accs.find((a) => String(a.name || "").trim().toLowerCase() === raw)
      || accs.find((a) => raw.length >= 3 && String(a.name || "").toLowerCase().includes(raw))
      || accs.find((a) => a.payment_match_code && String(a.payment_match_code).toLowerCase().split(/[,;|]/).some((c) => c.trim().length >= 3 && raw.includes(c.trim())))
      || accs.find((a) => a.mask && String(a.mask).trim().length >= 4 && raw.includes(String(a.mask).trim().toLowerCase()))
      || accs.find((a) => raw.length >= 3 && String(a.institution || "").toLowerCase().includes(raw))
      || null;
  }

  function _applyItemToDb(item, upsertFn, tblFn) {
    const kind = String(item.kind || "generic").toLowerCase();
    const p = item.payload || {};
    const dt = String(p.date || (p.timestamp ? String(p.timestamp).slice(0, 10) : "") || _localDateFromIso(item.created_at) || _todayStr()).slice(0, 10);

    // Health, workouts and runs share one set of rules (aliases, units, de-dup) with the desktop importer.
    const nz = window.LL_SCINGEST ? window.LL_SCINGEST.normalize(item, { today: _todayStr(), localDay: _localDateFromIso }) : null;
    if (nz && nz.table === "wellness_daily") {
      const existing = tblFn("wellness_daily").find((r) => String(r.date || "").slice(0, 10) === nz.row.date) || {};
      upsertFn("wellness_daily", { ...existing, ...nz.row });
      return "health";
    }
    if (nz && nz.table === "wellness_workouts") {
      const key = (x) => `${String(x.date || "").slice(0, 10)}|${String(x.title || "").toLowerCase()}|${Number(x.duration_mins || 0)}`;
      if (tblFn("wellness_workouts").some((x) => key(x) === nz.dedupKey)) return "duplicate";
      upsertFn("wellness_workouts", nz.row);
      return "workout";
    }
    if (nz && nz.table === "runs") {
      if (tblFn("runs").some((x) => x.import_hash === nz.row.import_hash)) return "duplicate";
      upsertFn("runs", { ...nz.row, is_demo: 0, created_at: new Date().toISOString() });
      return "run";
    }

    if (kind === "transaction") {
      const rawAmt = Number(String(p.amount ?? 0).replace(/[^0-9.-]/g, ""));
      const amt = Number.isFinite(rawAmt) ? Math.round(Math.abs(rawAmt) * 100) / 100 : 0;
      let type = String(p.type || "").toLowerCase();
      if (!["expense", "income", "payment", "refund", "deposit", "transfer"].includes(type)) {
        type = (rawAmt > 0 && p.is_income) ? "income" : "expense";
      }
      const matchedAcc = _matchShortcutAccount(p.card || p.account || p.account_name, tblFn);
      const merch = String(p.merchant || p.payee || p.name || "Apple Pay").slice(0, 120);
      const desc = String(p.description || merch).slice(0, 160);
      // Skip a tap that is already stored (the Shortcut fired twice) or that a statement import / bank feed already lists.
      // Rules are shared with the desktop (static/statement_reconcile.js); typed-in rows never swallow a tap.
      const REC = window.LL_STMTREC;
      let tapHash = "";
      if (REC && matchedAcc) {
        const accNum = Number(matchedAcc.id);
        tapHash = REC.tapHash(accNum, p.time || p.tap_time, amt, merch);
        const txs = tblFn("transactions");
        if (tapHash && txs.some((t) => t.import_hash === tapHash)) return "duplicate";
        const setting = (tblFn("settings").find((x) => x && x.key === "import_reconcile_shortcuts") || {}).value;
        if (String(setting == null ? "true" : setting).trim().toLowerCase() !== "false") {
          const claimed = new Set(tblFn("transaction_merge_log").filter((l) => l.reason === REC.REASON_CONFIRMS).map((l) => Number(l.kept_id)));
          const near = txs.filter((t) => Number(t.account_id) === accNum);
          if (REC.alreadyRecorded([{ date: dt, merchant: merch, description: desc, amount: amt, type }], near, claimed).length) return "duplicate";
        }
      }
      upsertFn("transactions", {
        date: dt,
        account_id: matchedAcc ? Number(matchedAcc.id) : null,
        description: desc,
        merchant: merch,
        amount: amt,
        type,
        source: "ios_shortcut",
        status: "posted",
        category: String(p.category || "Uncategorized").slice(0, 60),
        notes: String(p.notes || (p.card ? `Card: ${p.card}` : "Imported via iPhone Shortcut")).slice(0, 300),
        is_demo: 0,
        ...(tapHash ? { import_hash: tapHash } : {}),
      });
      // Update matched account running balance (respecting balance_locked)
      if (matchedAcc && amt > 0 && Number(matchedAcc.balance_locked || 0) !== 1) {
        const isLiab = _LIAB_TYPES.has(String(matchedAcc.type || "").toLowerCase());
        let delta = 0;
        if (isLiab) {
          delta = type === "expense" ? amt : (["payment", "refund", "income", "deposit"].includes(type) ? -amt : 0);
        } else {
          delta = ["income", "deposit", "refund"].includes(type) ? amt : (["expense", "payment"].includes(type) ? -amt : 0);
        }
        if (delta !== 0) {
          const curBal = Number(matchedAcc.balance || 0);
          matchedAcc.balance = Math.round((isLiab ? Math.max(0, curBal + delta) : curBal + delta) * 100) / 100;
        }
      }
      return "transaction";
    }
    if (kind === "balance") {
      const matchedAcc = _matchShortcutAccount(p.card || p.account || p.account_name || p.name, tblFn);
      const nextBal = Number(String(p.balance ?? p.amount ?? "").replace(/[^0-9.-]/g, ""));
      if (matchedAcc && Number.isFinite(nextBal)) {
        const cleanBal = Math.round(nextBal * 100) / 100;
        matchedAcc.balance = cleanBal;
        const snaps = (typeof tblFn === "function" ? tblFn("balance_snapshots") : []) || [];
        const exSnap = snaps.find((s) => Number(s.account_id) === Number(matchedAcc.id) && String(s.date || "").slice(0, 10) === dt);
        if (exSnap) exSnap.balance = cleanBal;
        else upsertFn("balance_snapshots", { date: dt, account_id: Number(matchedAcc.id), balance: cleanBal });
        return "balance";
      }
      upsertFn("notes", {
        title: `Unmatched Balance Update (${dt})`,
        content: `Card/Account: ${String(p.card || p.account || "?")}\nBalance: ${String(p.balance ?? p.amount ?? "?")}`,
        category: "Shortcuts",
      });
      return "generic";
    }
    if (kind === "health") {
      const rows = tblFn("wellness_daily");
      const existing = rows.find((r) => String(r.date || "").slice(0, 10) === dt) || {};
      const patch = { ...existing, date: dt };
      if (p.steps != null && p.steps !== "") patch.steps = Number(p.steps) || patch.steps;
      if (p.sleep_hours != null && p.sleep_hours !== "") patch.sleep_hours = Number(p.sleep_hours) || patch.sleep_hours;
      if (p.weight_lbs != null && p.weight_lbs !== "") patch.weight_lbs = Number(p.weight_lbs) || patch.weight_lbs;
      if (p.weight != null && p.weight !== "") patch.weight_lbs = Number(p.weight) || patch.weight_lbs;
      if (p.water_oz != null && p.water_oz !== "") patch.water_oz = Math.round(Number(p.water_oz)) || patch.water_oz;
      if (p.resting_hr != null && p.resting_hr !== "") patch.resting_hr = Number(p.resting_hr) || patch.resting_hr;
      if (p.active_calories != null && p.active_calories !== "") patch.active_calories = Number(p.active_calories) || patch.active_calories;
      if (p.notes) patch.notes = String(p.notes).slice(0, 300);
      upsertFn("wellness_daily", patch);
      return "health";
    }
    if (kind === "workout") {
      const rawT = String(p.type || p.workout_type || p.title || "Workout").slice(0, 60);
      const lowT = rawT.toLowerCase();
      const wkType = lowT.includes("run") ? "running"
        : lowT.includes("walk") ? "walking"
        : lowT.includes("cycl") || lowT.includes("bike") ? "cycling"
        : lowT.includes("swim") ? "swimming"
        : lowT.includes("yoga") ? "mobility"
        : lowT.includes("strength") || lowT.includes("lift") || lowT.includes("train") ? "strength"
        : "cardio";
      upsertFn("wellness_workouts", {
        date: dt,
        workout_type: wkType,
        title: String(p.title || rawT).slice(0, 80),
        duration_mins: Number(p.duration_mins || p.duration_min || p.minutes || 0) || 0,
        distance_mi: Number(p.distance_mi || p.distance || 0) || 0,
        calories: Number(p.calories || p.active_calories || 0) || 0,
        intensity: String(p.intensity || "moderate").slice(0, 24),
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

  async function pullAndImport(state, api, upsertFn, tblFn, saveLocalFn, toast, rerender, isTabOff, opts) {
    const sh = ensureStore(state);
    const silent = Boolean(opts && opts.silent === true); // background pulls only speak up when they import something
    if (!state.auth || !state.auth.token) return;
    try {
      const r = await api("/sync/v1/shortcuts/inbox");
      const items = (r && r.items) || [];
      if (!items.length) {
        sh.inboxCount = 0;
        sh.lastPullMsg = "Inbox is empty — nothing queued.";
        if (!silent) { toast("Shortcut inbox is empty."); rerender(); }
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
      const summary = Object.entries(counts).map(([k, v]) => (k === "duplicate" ? `${v} already imported` : `${v} ${k}`)).join(", ");
      // Runs are saved even when the Running app is switched off (turning a module off never deletes data); say where they went.
      const hidden = counts.run && typeof isTabOff === "function" && isTabOff("run_log") ? " • Runs saved. Turn on Running in Settings to see them." : "";
      sh.lastPullMsg = `Imported & purged from server: ${summary}${hidden}`;
      toast(`Imported ${items.length} Shortcut item(s) ✓`);
      rerender();
    } catch (e) {
      if (!silent) toast((e && e.message) || "Could not import Shortcut inbox.", true);
    }
  }

  function _xmlAttr(tag, name) {
    const key = `${name}="`;
    const idx = tag.indexOf(key);
    if (idx === -1) return "";
    const start = idx + key.length;
    const end = tag.indexOf('"', start);
    return end === -1 ? "" : tag.slice(start, end);
  }

  function _isoDaysAgo(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function _fmtBytesMb(bytes) {
    const mb = Number(bytes || 0) / (1024 * 1024);
    if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
    return `${mb.toFixed(1)} MB`;
  }

  function _ensureFloatingHealthHud(onCancel) {
    let hud = document.getElementById("m-health-xml-hud");
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "m-health-xml-hud";
      hud.style.cssText =
        "position:fixed;top:max(12px,env(safe-area-inset-top));left:12px;right:12px;z-index:10090;" +
        "background:var(--surface,#111827);color:var(--text,#f8fafc);border:1px solid var(--border,#334155);" +
        "border-radius:14px;padding:10px 12px;box-shadow:0 14px 36px rgba(0,0,0,0.48);font-size:12px;" +
        "display:flex;flex-direction:column;gap:6px";
      hud.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <strong id="m-hx-hud-title" style="font-size:12.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Apple Health Import</strong>
          <button type="button" id="m-hx-hud-act" style="border:1px solid var(--border,#475569);background:var(--surface-2,#1e293b);color:inherit;border-radius:8px;padding:3px 9px;font-size:11px;font-weight:700;cursor:pointer;flex-shrink:0">Cancel</button>
        </div>
        <div id="m-hx-hud-msg" style="font-size:11.5px;line-height:1.35;opacity:.92"></div>
        <div id="m-hx-hud-track" style="height:7px;border-radius:999px;background:rgba(148,163,184,0.22);overflow:hidden">
          <div id="m-hx-hud-bar" style="height:100%;width:0%;background:var(--green,#00c805);transition:width 0.14s linear"></div>
        </div>
      `;
      document.body.appendChild(hud);
    }
    const act = hud.querySelector("#m-hx-hud-act");
    if (act) {
      act.textContent = onCancel ? "Cancel" : "Dismiss";
      act.onclick = onCancel ? onCancel : () => hud.remove();
    }
    hud.style.display = "flex";
    return hud;
  }

  function _updateHealthProgressDom(pct, msg, opts = {}) {
    const tone = opts.tone || "info"; // "info" | "ok" | "err"
    const borderCol = tone === "err" ? "#ef4444" : (tone === "ok" ? "#22c55e" : "var(--border,#334155)");
    const barCol = tone === "err" ? "#ef4444" : (tone === "ok" ? "#22c55e" : "var(--green,#00c805)");

    const txtEl = document.getElementById("m-health-xml-status");
    if (txtEl) {
      txtEl.textContent = msg;
      txtEl.style.display = "";
      txtEl.className = `m-pill ${tone === "err" ? "red" : (tone === "ok" ? "green" : "blue")}`;
    }
    const barWrap = document.getElementById("m-health-xml-prog-wrap");
    if (barWrap) barWrap.style.display = pct >= 0 ? "" : "none";
    const bar = document.getElementById("m-health-xml-bar");
    if (bar && pct >= 0) {
      bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      bar.style.background = barCol;
    }

    const hud = document.getElementById("m-health-xml-hud");
    if (hud) {
      hud.style.borderColor = borderCol;
      const hm = hud.querySelector("#m-hx-hud-msg");
      const hb = hud.querySelector("#m-hx-hud-bar");
      const ht = hud.querySelector("#m-hx-hud-title");
      const ha = hud.querySelector("#m-hx-hud-act");
      const htr = hud.querySelector("#m-hx-hud-track");
      if (ht && opts.title) ht.textContent = opts.title;
      if (hm) hm.textContent = msg;
      if (hb && pct >= 0) {
        hb.style.width = `${Math.max(0, Math.min(100, pct))}%`;
        hb.style.background = barCol;
      }
      if (htr) htr.style.display = pct >= 0 ? "" : "none";
      if (ha && opts.done) {
        ha.textContent = "Dismiss";
        ha.onclick = () => hud.remove();
      }
    }
  }

  function _readBlobChunkWithTimeout(blob, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error("Read timed out — make sure export.xml is downloaded locally on your device (not iCloud Drive) and keep the screen awake."));
      }, timeoutMs);

      const finishOk = (txt) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(String(txt || ""));
      };
      const finishErr = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err || new Error("Could not read file chunk."));
      };

      const useFileReader = () => {
        try {
          const fr = new FileReader();
          fr.onload = () => finishOk(fr.result || "");
          fr.onerror = () => finishErr(fr.error || new Error("FileReader failed."));
          fr.onabort = () => finishErr(new Error("File read aborted."));
          fr.readAsText(blob);
        } catch (e) {
          finishErr(e);
        }
      };

      if (blob && typeof blob.text === "function") {
        try {
          blob.text().then(finishOk, () => useFileReader());
        } catch {
          useFileReader();
        }
      } else {
        useFileReader();
      }
    });
  }

  function _parseAppleHealthDateMs(s) {
    if (!s || s.length < 19) return NaN;
    // "2026-12-26 07:30:00 -0700" -> "2026-12-26T07:30:00-07:00"
    const m = String(s).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\s*([+-]\d{2}):?(\d{2}))?/);
    if (!m) return NaN;
    const tz = m[3] ? `${m[3]}:${m[4]}` : "Z";
    return Date.parse(`${m[1]}T${m[2]}${tz}`);
  }

  async function importAppleHealthXml(file, upsertFn, tblFn, saveLocalFn, toast, rerender, state) {
    const sh = ensureStore(state);
    if (sh.importing) {
      toast("An Apple Health import is already running — watch the top progress bar.");
      return;
    }
    if (!file) {
      toast("No file selected.", true);
      return;
    }
    const fname = String(file.name || "export.xml");
    if (/\.zip$/i.test(fname)) {
      sh.healthMsg = "You picked a .zip file — tap export.zip once in the iOS Files app to unzip it, then select export.xml inside apple_health_export/.";
      _ensureFloatingHealthHud(null);
      _updateHealthProgressDom(-1, sh.healthMsg, { tone: "err", title: "Unzip Required", done: true });
      toast(sh.healthMsg, true);
      rerender();
      return;
    }

    const totalBytes = Number(file.size || 0);
    if (totalBytes <= 0) {
      sh.healthMsg = `${fname} appears to be 0 bytes (empty or still downloading from iCloud Drive). Download it locally first and try again.`;
      _ensureFloatingHealthHud(null);
      _updateHealthProgressDom(-1, sh.healthMsg, { tone: "err", title: "Empty / Unavailable File", done: true });
      toast(sh.healthMsg, true);
      rerender();
      return;
    }

    const totalLabel = _fmtBytesMb(totalBytes);
    const CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB chunks balance speed & tiny RAM even on 2+ GB exports
    const cutoffIso = _isoDaysAgo(365); // Scan last 365d so slightly older exports still populate cleanly; keep latest 180 days
    const byDay = Object.create(null);
    const getDay = (d) => (byDay[d] || (byDay[d] = { date: d }));
    const wkMap = [];
    const wkSeen = new Set();
    let matched = 0;
    let totalRecsSeen = 0;
    let skippedOld = 0;
    let newestDateSeen = "";
    let totalWksSeen = 0;
    let offset = 0;
    let carry = "";
    let chunkIdx = 0;
    let lastUiAt = 0;
    const startedAt = Date.now();

    sh.importing = true;
    sh.cancelRequested = false;
    sh.healthTone = "info";
    sh.healthMsg = `Starting import of ${fname} (${totalLabel})…`;
    _ensureFloatingHealthHud(() => {
      sh.cancelRequested = true;
      _updateHealthProgressDom(
        totalBytes > 0 ? Math.round((offset / totalBytes) * 100) : 0,
        "Cancelling import…",
        { tone: "info", title: "Cancelling…" }
      );
    });
    _updateHealthProgressDom(0, sh.healthMsg, { tone: "info", title: `Importing ${fname} (${totalLabel})` });
    rerender();

    try {
      while (offset < totalBytes) {
        if (sh.cancelRequested) {
          sh.healthTone = "info";
          sh.healthMsg = `Import cancelled at ${_fmtBytesMb(offset)} / ${totalLabel}.`;
          _updateHealthProgressDom(-1, sh.healthMsg, { tone: "info", title: "Import Cancelled", done: true });
          toast("Apple Health import cancelled.");
          return;
        }
        const end = Math.min(offset + CHUNK_BYTES, totalBytes);
        const piece = await _readBlobChunkWithTimeout(file.slice(offset, end), 20000);
        offset = end;
        const combined = carry + piece;
        let splitAt = combined.lastIndexOf(">");
        if (splitAt === -1) {
          carry = combined.length > 524288 ? "" : combined;
        } else {
          const body = combined.slice(0, splitAt + 1);
          carry = combined.slice(splitAt + 1);
          if (carry.length > 524288) carry = "";

          // Scan only <Record ...> tags matching metrics we track (supports space, newline, or tab after <Record)
          let pos = 0;
          while ((pos = body.indexOf("<Record", pos)) !== -1) {
            const nxt = body[pos + 7];
            if (nxt !== " " && nxt !== "\n" && nxt !== "\r" && nxt !== "\t") { pos += 7; continue; }
            const tagEnd = body.indexOf(">", pos);
            if (tagEnd === -1) break;
            const tag = body.slice(pos, tagEnd + 1);
            pos = tagEnd + 1;
            totalRecsSeen++;
            const hasRelevant =
              tag.includes("StepCount") ||
              tag.includes("BodyMass") ||
              tag.includes("ActiveEnergyBurned") ||
              tag.includes("RestingHeartRate") ||
              tag.includes("DietaryWater") ||
              tag.includes("SleepAnalysis");
            if (!hasRelevant) continue;
            const tp = _xmlAttr(tag, "type");
            const sd = _xmlAttr(tag, "startDate");
            const day = sd.slice(0, 10);
            if (day.length !== 10) continue;
            if (day > newestDateSeen) newestDateSeen = day;
            if (day < cutoffIso) { skippedOld++; continue; }

            if (tp === "HKQuantityTypeIdentifierStepCount") {
              const val = Number(_xmlAttr(tag, "value"));
              if (!Number.isFinite(val)) continue;
              const row = getDay(day);
              row.steps = Math.round((row.steps || 0) + val);
              matched++;
            } else if (tp === "HKQuantityTypeIdentifierBodyMass") {
              let val = Number(_xmlAttr(tag, "value"));
              if (!Number.isFinite(val) || val <= 0) continue;
              const u = _xmlAttr(tag, "unit").toLowerCase();
              if (u === "kg") val *= 2.20462;
              else if (u === "g") val /= 453.592;
              const row = getDay(day);
              row.weight_lbs = Math.round(val * 10) / 10;
              matched++;
            } else if (tp === "HKQuantityTypeIdentifierActiveEnergyBurned") {
              const val = Number(_xmlAttr(tag, "value"));
              if (!Number.isFinite(val)) continue;
              const row = getDay(day);
              row.active_calories = Math.round((row.active_calories || 0) + val);
              matched++;
            } else if (tp === "HKQuantityTypeIdentifierRestingHeartRate") {
              const val = Number(_xmlAttr(tag, "value"));
              if (!Number.isFinite(val) || val <= 0) continue;
              const row = getDay(day);
              row.resting_hr = Math.round(val);
              matched++;
            } else if (tp === "HKQuantityTypeIdentifierDietaryWater") {
              let val = Number(_xmlAttr(tag, "value"));
              if (!Number.isFinite(val) || val <= 0) continue;
              const u = _xmlAttr(tag, "unit").toLowerCase();
              if (u === "ml") val *= 0.033814;
              else if (u === "l") val *= 33.814;
              const row = getDay(day);
              row.water_oz = Math.round(((row.water_oz || 0) + val) * 10) / 10;
              matched++;
            } else if (tp === "HKCategoryTypeIdentifierSleepAnalysis") {
              const v = _xmlAttr(tag, "value");
              if (v.includes("Asleep")) {
                const ed = _xmlAttr(tag, "endDate");
                const t0 = _parseAppleHealthDateMs(sd);
                const t1 = _parseAppleHealthDateMs(ed);
                if (Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0) {
                  const hrs = (t1 - t0) / 3600000;
                  if (hrs > 0 && hrs <= 16) {
                    const wkDay = ed.slice(0, 10) >= cutoffIso ? ed.slice(0, 10) : day;
                    const row = getDay(wkDay);
                    row.sleep_hours = Math.round(((row.sleep_hours || 0) + hrs) * 10) / 10;
                    matched++;
                  }
                }
              }
            }
          }

          let wpos = 0;
          while ((wpos = body.indexOf("<Workout", wpos)) !== -1) {
            const wn = body[wpos + 8];
            if (wn !== " " && wn !== "\n" && wn !== "\r" && wn !== "\t") { wpos += 8; continue; }
            const wEnd = body.indexOf(">", wpos);
            if (wEnd === -1) break;
            const wtag = body.slice(wpos, wEnd + 1);
            wpos = wEnd + 1;
            totalWksSeen++;
            const sd = _xmlAttr(wtag, "startDate");
            const day = sd.slice(0, 10);
            if (day.length !== 10) continue;
            if (day > newestDateSeen) newestDateSeen = day;
            if (day < cutoffIso) continue;
            const rawType = _xmlAttr(wtag, "workoutActivityType");
            if (!rawType) continue;
            let dur = Number(_xmlAttr(wtag, "duration") || 0);
            const durU = _xmlAttr(wtag, "durationUnit").toLowerCase();
            if (durU === "s" || durU === "sec") dur /= 60;
            else if (durU === "hr" || durU === "h") dur *= 60;
            const cleanType = rawType.replace("HKWorkoutActivityType", "");
            const prettyTitle = cleanType.replace(/([a-z])([A-Z])/g, "$1 $2").trim() || "Workout";
            const lowT = cleanType.toLowerCase();
            const wkType = lowT.includes("run") ? "running"
              : lowT.includes("walk") ? "walking"
              : lowT.includes("cycl") || lowT.includes("bike") ? "cycling"
              : lowT.includes("swim") ? "swimming"
              : lowT.includes("yoga") || lowT.includes("stretch") ? "mobility"
              : lowT.includes("strength") || lowT.includes("functional") || lowT.includes("core") ? "strength"
              : "cardio";
            const dedupKey = `${sd.slice(0, 16)}|${cleanType}`;
            if (wkSeen.has(dedupKey)) continue;
            wkSeen.add(dedupKey);
            wkMap.push({
              date: day,
              workout_type: wkType,
              title: prettyTitle,
              duration_mins: Math.max(1, Math.round(dur || 0)),
              intensity: "moderate",
              notes: "Imported from Apple Health export.xml",
            });
            if (wkMap.length > 250) wkMap.shift();
          }
        }

        chunkIdx++;
        const now = Date.now();
        if (now - lastUiAt > 120 || offset >= totalBytes) {
          lastUiAt = now;
          const pct = totalBytes > 0 ? Math.round((offset / totalBytes) * 100) : 100;
          const elapsedSec = Math.max(0.2, (now - startedAt) / 1000);
          const mbPerSec = (offset / (1024 * 1024)) / elapsedSec;
          const remSec = mbPerSec > 0.1 ? Math.round(((totalBytes - offset) / (1024 * 1024)) / mbPerSec) : 0;
          const etaTxt = remSec > 0 ? ` • ~${remSec >= 60 ? `${Math.ceil(remSec / 60)}m` : `${remSec}s`} left` : "";
          _updateHealthProgressDom(
            pct,
            `${_fmtBytesMb(offset)} / ${totalLabel} (${pct}%) • ${mbPerSec.toFixed(1)} MB/s${etaTxt} • ${matched.toLocaleString()} samples, ${wkMap.length} workouts`,
            { tone: "info", title: `Importing ${fname} (${pct}%)` }
          );
        }
        if (chunkIdx % 2 === 0 || offset >= totalBytes) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      _updateHealthProgressDom(100, "Saving imported health days locally…", { tone: "info", title: "Finalizing Import…" });
      await new Promise((r) => setTimeout(r, 0));

      const existing = tblFn("wellness_daily");
      const exByDate = new Map();
      for (const r of existing) {
        const k = String(r.date || "").slice(0, 10);
        if (k) exByDate.set(k, r);
      }
      const days = Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date)).slice(-180);
      for (const d of days) {
        const prev = exByDate.get(d.date) || {};
        const merged = { ...prev, ...d };
        if (d.weight_lbs != null) merged.weight_lbs = d.weight_lbs;
        if (d.water_oz != null) merged.water_oz = Math.round(Number(d.water_oz));
        if (merged.notes == null) merged.notes = "Imported from Apple Health";
        upsertFn("wellness_daily", merged);
      }
      const exWks = tblFn("wellness_workouts");
      const exWkKeys = new Set(exWks.map((x) => `${String(x.date || "").slice(0, 10)}|${String(x.title || "").toLowerCase()}|${Number(x.duration_mins || 0)}`));
      let wkCnt = 0;
      for (const w of wkMap.slice(-120)) {
        const k = `${String(w.date || "").slice(0, 10)}|${String(w.title || "").toLowerCase()}|${Number(w.duration_mins || 0)}`;
        if (exWkKeys.has(k)) continue;
        exWkKeys.add(k);
        upsertFn("wellness_workouts", w);
        wkCnt++;
      }
      if (days.length === 0 && wkCnt === 0) {
        sh.healthTone = "err";
        const hint = newestDateSeen
          ? `Newest tracked record found: ${newestDateSeen} (window cutoff: ${cutoffIso}, skipped ${skippedOld.toLocaleString()} older).`
          : `Saw ${totalRecsSeen.toLocaleString()} <Record> tags & ${totalWksSeen.toLocaleString()} <Workout> tags — none matched tracked Apple Health types.`;
        sh.healthMsg = `No new Health data imported from ${totalLabel}. ${hint}`;
        _updateHealthProgressDom(-1, sh.healthMsg, { tone: "err", title: "Nothing Imported (Check Details)", done: true });
        toast(sh.healthMsg, true);
        return;
      }
      _updateHealthProgressDom(100, `Saving ${days.length} days & ${wkCnt} workouts + priority-syncing to server…`, { tone: "info", title: "Priority Syncing…" });
      let syncInfo = null;
      if (saveLocalFn) syncInfo = await saveLocalFn(`Apple Health import (${days.length}d, ${wkCnt}w)`);
      const syncSuffix = syncInfo && syncInfo.synced
        ? ` • Synced to server (r${syncInfo.rev})`
        : (syncInfo && syncInfo.msg ? ` • Saved locally (${syncInfo.msg})` : " • Saved locally");
      sh.healthTone = (syncInfo && syncInfo.synced === false && syncInfo.error) ? "info" : "ok";
      sh.healthMsg = `Imported ${days.length} days (${matched.toLocaleString()} samples) + ${wkCnt} workout(s) from ${totalLabel}${syncSuffix}!`;
      _updateHealthProgressDom(100, sh.healthMsg, { tone: "ok", title: syncInfo && syncInfo.synced ? "Imported & Synced ✓" : "Imported Locally ✓", done: true });
      toast(sh.healthMsg);
    } catch (e) {
      sh.healthTone = "err";
      sh.healthMsg = `Import failed at ${_fmtBytesMb(offset)} / ${totalLabel}: ${(e && e.message) || "Could not read export.xml"}`;
      _updateHealthProgressDom(-1, sh.healthMsg, { tone: "err", title: "Apple Health Import Failed", done: true });
      toast(sh.healthMsg, true);
    } finally {
      sh.importing = false;
      sh.cancelRequested = false;
      const inp = document.getElementById("inp-m-health-xml");
      if (inp) { try { inp.value = ""; } catch {} }
      rerender();
    }
  }

  // ───────────────── Beginner wizard (data lives in the shared static/shortcuts_guides.js) ─────────────────
  const _S = window.LL_SHORTCUTS;
  const _GOALS = _S.goals;
  const _MORE_GOALS = _S.moreGoals;
  const _guides = (tok) => _S.guides(tok, _origin());
  const _wizard = (goal, state) => _S.wizard(goal, _origin(), { metrics: ((state && state.shortcutsHub) || {}).metrics });
  const _describe = _S.describe;
  const _isTest = _S.isTest;
  const _localDateFromIso = _S.localDay;

  function _chips(list) {
    return (list && list.length) ? `<div class="m-wiz-chips">${list.map((c) => `<button type="button" class="m-chip" data-m-sc-copy="${esc(c)}">${esc(c)} ⧉</button>`).join("")}<span class="m-muted" style="font-size:11px">tap to copy the exact name</span></div>` : "";
  }

  function _stepBody(st, sh, signedIn, w) {
    const paras = (st.p || []).map((x) => `<p class="m-wiz-p">${x}</p>`).join("");
    if (st.type === "link") {
      const kind = w.kind;
      const url = sh.lastCreatedToken ? `${_origin()}/sync/v1/ingest/${kind}?token=${encodeURIComponent(sh.lastCreatedToken)}` : "";
      if (!signedIn) return `${paras}<div class="m-pill amber" style="white-space:normal">Sign in to your sync server first (Settings → Account, Sync &amp; Security) to get a private link.</div>`;
      return `${paras}${url ? `
        <div class="m-wiz-link"><code>${esc(url)}</code></div>
        <button type="button" class="m-btn primary" style="width:100%" data-m-sc-copy="${esc(url)}">📋 Copy my private link</button>
        <div class="m-muted" style="font-size:11px;margin-top:6px">Shown once for your safety. Keep this page open while you build the Shortcut.</div>`
        : `<button type="button" class="m-btn primary" style="width:100%" id="btn-m-wiz-link">🔗 Create my private link</button>
           ${sh.tokens.length ? `<div class="m-muted" style="font-size:11px;margin-top:6px">You already have ${sh.tokens.length} link${sh.tokens.length === 1 ? "" : "s"}, but for safety a link can only be shown once at creation. Creating a new one doesn't affect the old.</div>` : ""}`}`;
    }
    if (st.type === "get") {
      return `${paras}<a class="m-btn primary" style="display:block;text-align:center;text-decoration:none" href="${esc(st.url)}" target="_blank" rel="noopener">⬇ Get Shortcut</a>`;
    }
    if (st.type === "test") {
      return `<p class="m-wiz-p">Run your Shortcut once: open it in the Shortcuts app and tap <strong>▶</strong>. We'll watch for it here.</p>
        <div class="m-pill ${sh.testOk ? "green" : "neutral"}" style="white-space:normal;text-align:left;padding:8px 10px;margin-bottom:8px">${esc(sh.testMsg || "Waiting for your Shortcut… (checks automatically)")}</div>
        ${sh.lastPullMsg && sh.testOk ? `<div class="m-muted" style="font-size:11.5px;margin-bottom:8px">${esc(sh.lastPullMsg)}</div>` : ""}
        <div class="m-btn-row"><button type="button" class="m-btn sm" id="btn-m-wiz-check">↻ Check now</button>${w.kind ? `<button type="button" class="m-btn sm" id="btn-m-wiz-sample">Send a sample instead</button>` : ""}</div>
        <div class="m-muted" style="font-size:11px;margin-top:6px">No Shortcut yet? “Send a sample” only checks that your private link works.</div>`;
    }
    if (st.type === "pick") {
      return `${paras}<div class="m-wiz-pick">${(st.metrics || []).map((m) => `<label class="m-wiz-pick-row"><input type="checkbox" data-m-sc-metric="${esc(m.key)}" ${(st.selected || []).includes(m.key) ? "checked" : ""} /><span class="m-wiz-pick-txt"><strong>${m.ico} ${esc(m.label)}</strong><small>${esc(m.sub)}</small></span></label>`).join("")}</div>
        <div class="m-muted" style="font-size:11px;margin-top:6px">Each one you tick adds a short step to the Shortcut. Nothing is sent that you leave unticked.</div>`;
    }
    if (st.type === "file") return `${paras}${W_FILE_PLACEHOLDER}`;
    return `${paras}${_chips(st.chips)}`;
  }
  const W_FILE_PLACEHOLDER = "@@FILE@@";

  function _goalCard(g) {
    return `<button type="button" class="m-wiz-goal" data-m-wiz-goal="${esc(g.id)}"><span class="m-wiz-goal-ico">${g.ico}</span><span class="m-wiz-goal-txt"><strong>${esc(g.title)}</strong><small>${esc(g.sub)}</small></span><span class="m-menu-chev">›</span></button>`;
  }

  function _stopPoll(sh) { if (sh._pt) { clearInterval(sh._pt); sh._pt = null; } }

  async function _checkInbox(ctx, manual) {
    const { state, api, rerender } = ctx;
    const sh = ensureStore(state);
    const w = _wizard(sh.goal, state);
    if (!w || !w.kind || !state.auth || !state.auth.token) return;
    try {
      const r = await api("/sync/v1/shortcuts/inbox");
      const all = (r && r.items) || [];
      sh.inboxCount = all.length;
      // An older sync server files kinds it doesn't know (like "run") as "generic" but keeps payload.kind; match both.
      const eff = (i) => (window.LL_SCINGEST ? window.LL_SCINGEST.effectiveKind(i) : String(i.kind || "").toLowerCase());
      const mine = all.filter((i) => eff(i) === w.kind);
      const real = mine.filter((i) => !_isTest(i));
      const oldSrv = mine.some((i) => String(i.kind || "").toLowerCase() === "generic") ? " (Tip: your sync server is older. Update it so this kind is recognised directly.)" : "";
      if (real.length) {
        sh.testOk = true; sh.testMsg = `✓ We got it: ${_describe(real[real.length - 1])}${oldSrv}`; _stopPoll(sh);
        await pullAndImport(state, api, ctx.upsert, ctx.tbl, ctx.saveLocal, ctx.toast, rerender, ctx.isTabOff);
      } else if (mine.length) {
        sh.testOk = true; sh.testMsg = "✓ Your link works! The sample arrived. Tap Pull now above to import it."; _stopPoll(sh); rerender();
      } else if (manual) {
        sh.testMsg = "Nothing yet. Run your Shortcut once (▶), then check again."; rerender();
      }
    } catch (e) {
      if (manual) { sh.testMsg = (e && e.message) || "Couldn't check the inbox."; rerender(); }
    }
  }

  // Auto-watch the inbox while the Test step is on screen.
  function _syncPoll(ctx) {
    const { state } = ctx;
    const sh = ensureStore(state);
    const w = sh.goal ? _wizard(sh.goal, state) : null;
    const st = w && w.steps[sh.step];
    if (!(st && st.type === "test" && w.kind)) { _stopPoll(sh); return; }
    if (sh._pt) return;
    let ticks = 0;
    sh._pt = setInterval(() => {
      const cur = ensureStore(state);
      if (state.moreSub !== "shortcuts" || ++ticks > 40) { _stopPoll(cur); return; }
      _checkInbox(ctx, false);
    }, 4000);
    _checkInbox(ctx, false);
  }

  function _settingOn(state, key) {
    const t = (state.snapshot && state.snapshot.tables && state.snapshot.tables.settings) || [];
    const r = t.find((x) => x && x.key === key);
    return r ? ["true", "1", "yes", "on"].includes(String(r.value).toLowerCase()) : false;
  }

  function _statusCard(sh, signedIn, autoPull) {
    const hasTok = sh.tokens.length > 0 || Boolean(sh.lastCreatedToken);
    if (!signedIn) return `<div class="m-card"><div class="m-card-title"><span>⚡ iPhone Shortcuts</span><span class="m-pill neutral">Not connected</span></div>
      <div class="m-row-sub">Shortcuts send data from your iPhone to your own LifeLedger server, so you need to be signed in. The one-time Health history import below works without signing in.</div></div>`;
    return `<div class="m-card"><div class="m-card-title"><span>⚡ iPhone Shortcuts</span><span class="m-pill ${hasTok ? "green" : "amber"}">${hasTok ? "Private link ready ✓" : "Not set up yet"}</span></div>
      <div class="m-row-sub">${sh.inboxCount > 0 ? `<strong>${sh.inboxCount} item${sh.inboxCount === 1 ? "" : "s"} waiting</strong> from your iPhone, ready to import.` : (hasTok ? "Nothing waiting. New data from your Shortcuts shows up here." : "Pick a goal below. We'll walk you through it one step at a time.")}</div>
      ${sh.lastPullMsg ? `<div class="m-pill green" style="white-space:normal;text-align:left;padding:7px 10px">${esc(sh.lastPullMsg)}</div>` : ""}
      <div class="m-btn-row">${sh.inboxCount > 0 ? `<button type="button" class="m-btn primary sm" id="btn-m-sc-pull">⬇ Pull now (${sh.inboxCount})</button>` : ""}<button type="button" class="m-btn sm" id="btn-m-sc-refresh">↻ Refresh</button>${sh.inboxCount > 0 ? `<button type="button" class="m-btn danger sm" id="btn-m-sc-clear">Clear</button>` : ""}</div>
      <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="m-sc-autopull" ${autoPull ? "checked" : ""} /><span>Pull my iPhone inbox automatically<br/><span class="m-row-sub">When the app opens or syncs. Purchases wait on your server as plain text until pulled.</span></span></label></div>`;
  }

  function render(state) {
    const sh = ensureStore(state);
    try { if (window._llGetShortcutLinks) _S.setUserLinks(_S.parseUserLinks(window._llGetShortcutLinks())); } catch (_) {}
    const signedIn = Boolean(state.auth && state.auth.token);
    if (signedIn && !sh.loading && sh.tokens.length === 0 && !sh.err && navigator.onLine && !sh._didAuto) {
      sh._didAuto = true;
      setTimeout(() => { if (window._llRefreshShortcuts) window._llRefreshShortcuts(); }, 0);
    }
    const guides = _guides(sh.lastCreatedToken);
    const openG = guides.find((g) => g.id === sh.guideOpen) || guides[0];
    const hasTok = sh.tokens.length > 0 || Boolean(sh.lastCreatedToken);
    const isAdv = state.mode === "advanced" || state.mode === "analyst";
    const w = sh.goal ? _wizard(sh.goal, state) : null;
    let main = "";
    if (w) {
      const n = w.steps.length;
      const i = Math.max(0, Math.min(n - 1, sh.step));
      const st = w.steps[i];
      const body = _stepBody(st, sh, signedIn, w).replace("@@FILE@@", `
        <div id="m-health-xml-status" class="m-pill ${sh.healthTone === "err" ? "red" : (sh.healthTone === "ok" ? "green" : "blue")}" style="white-space:normal;text-align:left;padding:7px 10px;margin-bottom:8px;${sh.healthMsg ? "" : "display:none"}">${esc(sh.healthMsg || "")}</div>
        <div id="m-health-xml-prog-wrap" style="display:${sh.importing ? "" : "none"};height:7px;border-radius:999px;background:rgba(128,128,128,0.2);overflow:hidden;margin-bottom:8px"><div id="m-health-xml-bar" style="height:100%;width:0%;background:var(--green,#00c805);transition:width 0.14s linear"></div></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;position:relative">
          <label for="inp-m-health-xml" class="m-btn primary" id="btn-m-health-xml-pick" style="display:inline-flex;align-items:center;cursor:pointer;${sh.importing ? "opacity:.5;pointer-events:none" : ""}">${sh.importing ? "Importing…" : "📂 Choose export.xml"}</label>
          <input type="file" id="inp-m-health-xml" accept=".xml,text/xml,application/xml" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden" ${sh.importing ? "disabled" : ""} />
        </div>`);
      main = `<div class="m-card m-wiz">
        <div class="m-wiz-top"><button type="button" class="m-btn sm" data-m-wiz="exit">‹ All goals</button><span class="m-muted" style="font-size:12px">${esc(w.g.title)} • Step ${i + 1} of ${n}</span></div>
        <div class="m-wiz-bar"><i style="width:${Math.round(((i + 1) / n) * 100)}%"></i></div>
        <div class="m-wiz-title">${i + 1}. ${esc(st.t || "")}</div>
        ${body}
        <div class="m-btn-row" style="margin-top:12px">
          ${i > 0 ? `<button type="button" class="m-btn" data-m-wiz="back">‹ Back</button>` : ""}
          <button type="button" class="m-btn primary" data-m-wiz="${i >= n - 1 ? "exit" : "next"}" style="flex:1">${i >= n - 1 ? "Done ✓" : "Next ›"}</button>
        </div></div>`;
    } else {
      main = `<div class="m-card"><div class="m-card-title"><span>What do you want to do?</span></div>
        <div class="m-wiz-goals">${_GOALS.map(_goalCard).join("")}</div>
        <details class="m-wiz-more"><summary>More automations</summary><div class="m-wiz-goals" style="margin-top:6px">${_MORE_GOALS.map(_goalCard).join("")}</div></details></div>`;
    }
    return `
      ${_statusCard(sh, signedIn, _settingOn(state, "shortcut_inbox_auto_pull"))}
      ${main}
      <details class="m-card m-details-card" ${isAdv ? "open" : ""}>
        <summary><span>🔧 Private links &amp; full technical reference</span><span class="m-pill neutral">${isAdv ? "Advanced" : "Tap to open ▾"}</span></summary>
        <div class="m-details-body" style="display:flex;flex-direction:column;gap:10px">
          ${window._llGetShortcutLinks ? `<div class="m-card"><div class="m-card-title"><span>Ready-made Shortcut links (optional)</span></div>
            <div class="m-row-sub" style="margin-bottom:6px">Built a Shortcut once and shared it as an iCloud link? Paste it here and the guide shows a one-tap “Get Shortcut” button. Links look like https://www.icloud.com/shortcuts/… Leave empty to use the step-by-step guide.</div>
            ${_S.linkGoals.map(([k, lbl]) => `<div class="m-field"><label>${esc(lbl)}</label><input class="m-input" type="url" data-m-sc-link="${esc(k)}" value="${esc(_S.userLinks()[k] || "")}" placeholder="https://www.icloud.com/shortcuts/…" /></div>`).join("")}
            <button type="button" class="m-btn primary sm" id="btn-m-sc-links-save">Save links</button></div>` : ""}
          ${signedIn ? `
        <div class="m-card">
          <div class="m-card-title"><span>🔑 Private links (${sh.tokens.length})</span><button type="button" class="m-btn primary sm" id="btn-m-sc-new-tok">＋ New Token</button></div>
          <div class="m-row-sub">Each private link is a token. One works for all your Shortcuts. Revoke one to switch it off.</div>
          ${sh.err ? `<div class="m-pill red">${esc(sh.err)}</div>` : ""}
          ${sh.lastCreatedToken ? `
            <div style="background:rgba(0,200,5,0.08);border:1px solid rgba(0,200,5,0.35);border-radius:10px;padding:10px;margin:8px 0">
              <div style="font-size:11.5px;font-weight:700;margin-bottom:4px">📋 Copy this token now (shown once):</div>
              <code style="word-break:break-all;font-size:11.5px;display:block;margin-bottom:8px">${esc(sh.lastCreatedToken)}</code>
              <div class="m-btn-row" style="flex-wrap:wrap">
                <button type="button" class="m-btn primary sm" data-m-sc-copy="${esc(sh.lastCreatedToken)}">Copy Token</button>
                <button type="button" class="m-btn sm" id="btn-m-sc-test-health">🧪 Send Test Health Entry</button>
              </div>
              <div class="m-muted" style="font-size:10.5px;margin-top:5px">Test button sends a tiny sample to your inbox so you can verify everything works before building your Shortcut.</div>
            </div>
          ` : ""}
          ${sh.tokens.map((t) => `
            <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--m-border);padding:8px 0;gap:6px">
              <div><strong>${esc(t.label)}</strong><div class="m-row-sub"><code>${esc(t.token_prefix)}…</code>${t.last_used_at ? ` • used ${esc(t.last_used_at.slice(0, 16).replace("T", " "))}` : " • never used yet"}</div></div>
              <button type="button" class="m-btn danger sm" data-m-sc-revoke="${esc(t.id)}">Revoke</button>
            </div>
          `).join("") || `<div class="m-row-sub">No tokens yet — tap <strong>＋ New Token</strong> above to get started.</div>`}
        </div>
      ` : ""}
      <div class="m-card">
        <div class="m-card-title"><span>📖 All guides (classic step-by-step with header + JSON)</span></div>
        <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:6px">
          ${guides.map((g) => `<button type="button" class="m-chip ${openG.id === g.id ? "active" : ""}" data-m-sc-guide="${esc(g.id)}" style="white-space:nowrap">${esc(g.title.split(" ").slice(0, 2).join(" "))}</button>`).join("")}
        </div>
        <div style="border-top:1px solid var(--m-border);padding-top:10px;margin-top:6px">
          <div style="font-weight:700;font-size:13.5px">${esc(openG.title)}</div>
          ${openG.subtitle ? `<div class="m-muted" style="font-size:11.5px;margin:2px 0 8px">${esc(openG.subtitle)}</div>` : ""}
          <ol style="margin:0 0 10px 18px;padding:0;font-size:12px;line-height:1.55">
            ${openG.steps.map((s) => `<li style="margin-bottom:5px">${esc(s)}</li>`).join("")}
          </ol>
          ${openG.fields && openG.fields.length ? `
            <div style="font-size:11px;font-weight:700;margin-bottom:4px">Exact JSON Field Names</div>
            <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:10px;font-size:11.5px">
              ${openG.fields.map(([k, t, d]) => `<div style="padding:5px 8px;border-radius:7px;background:rgba(128,128,128,0.1)"><code>${esc(k)}</code> <span class="m-muted">(${esc(t)})</span> — ${esc(d)}</div>`).join("")}
            </div>
          ` : ""}
          <div style="font-size:11px;font-weight:700;margin-bottom:3px">Endpoint URL (Method: POST)</div>
          <div style="display:flex;gap:6px;align-items:center;margin-bottom:8px">
            <code style="font-size:11px;word-break:break-all;flex:1;padding:6px;border-radius:7px;background:rgba(128,128,128,0.12)">${esc(openG.endpoint)}</code>
            <button type="button" class="m-btn sm" data-m-sc-copy="${esc(openG.endpoint)}">Copy</button>
          </div>
          <div style="font-size:11px;font-weight:700;margin-bottom:3px">Header (under Show More → Headers)</div>
          <div style="display:grid;grid-template-columns:1fr auto;gap:6px;align-items:center;margin-bottom:4px">
            <code style="font-size:11px;padding:6px;border-radius:7px;background:rgba(128,128,128,0.12)">Key: X-Shortcut-Token</code>
            <button type="button" class="m-btn sm" data-m-sc-copy="X-Shortcut-Token">Copy Key</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr auto;gap:6px;align-items:center;margin-bottom:8px">
            <code style="font-size:11px;word-break:break-all;padding:6px;border-radius:7px;background:rgba(128,128,128,0.12)">Value: ${esc(openG.token)}</code>
            <button type="button" class="m-btn sm" data-m-sc-copy="${esc(openG.token)}">Copy Value</button>
          </div>
          <div style="font-size:11px;font-weight:700;margin-bottom:3px">Example JSON Body (for reference)</div>
          <pre style="font-size:11px;white-space:pre-wrap;padding:8px;border-radius:8px;background:rgba(128,128,128,0.12);margin:0 0 6px;overflow-x:auto">${esc(openG.body)}</pre>
          <button type="button" class="m-btn sm" data-m-sc-copy="${esc(openG.body)}">Copy JSON Template</button>
        </div>
      </div>


        </div>
      </details>
      <details class="m-card m-details-card">
        <summary><span>❓ Troubleshooting &amp; FAQ</span><span class="m-pill neutral">Tap to open ▾</span></summary>
        <div class="m-details-body" style="font-size:12px;line-height:1.5;display:flex;flex-direction:column;gap:6px">
          <div><strong>Shortcut ran, but nothing shows in Wellness:</strong> Open LifeLedger and tap <strong>⬇ Pull &amp; Encrypt</strong> above (or <strong>Pull Shortcut Inbox</strong> on Desktop). Queued items only enter your ledger after you pull them.</div>
          <div><strong>401 / Invalid token error:</strong> Make sure the header Key is spelled exactly <code>X-Shortcut-Token</code> (capital letters and dashes) and the Value is the full token you copied — not the short preview.</div>
          <div><strong>Only one date updates:</strong> Don't hardcode a date string like <code>"2026-12-26"</code>. Use the <strong>Date</strong> action → <strong>Format Date</strong> → Custom <code>yyyy-MM-dd</code>.</div>
          <div><strong>Files won't let me pick export.zip:</strong> Tap <code>export.zip</code> once inside the iOS Files app to unzip it, then select <code>export.xml</code> inside the <code>apple_health_export</code> folder.</div>
        </div>
      </details>


      <div class="m-card">
        <div class="m-card-title"><span>ℹ️ What's Still Native-Only on iPhone?</span></div>
        <div class="m-row-sub">Direct background HealthKit access without Shortcuts, system-wide Password AutoFill, screen-off GPS run recording, native Lock Screen widgets &amp; Apple Watch apps require a compiled Swift/Xcode app ($99/yr Apple Developer account). Everything else works right here!</div>
      </div>

    `;
  }

  function handleClick(target, ctx) {
    const { state, api, upsert, tbl, saveLocal, toast, rerender } = ctx;
    const sh = ensureStore(state);
    // ── Wizard ──
    if (target.closest("#btn-m-sc-links-save") && window._llSetShortcutLinks) {
      const out = {}; let bad = false;
      document.querySelectorAll("[data-m-sc-link]").forEach((i) => { const v = i.value.trim(); if (!v) return; if (_S.isValidIcloud(v)) out[i.dataset.mScLink] = v; else bad = true; });
      if (bad) { toast("That doesn't look like an iCloud Shortcut link (https://www.icloud.com/shortcuts/…).", true); return true; }
      window._llSetShortcutLinks(JSON.stringify(out));
      return true;
    }
    const metricBox = target.closest("[data-m-sc-metric]");
    if (metricBox) {
      const key = metricBox.dataset.mScMetric;
      const cur = _S.pickMetrics(sh.metrics);
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : cur.concat(key);
      if (!next.length) { toast("Pick at least one thing to send.", true); rerender(); return true; }
      sh.metrics = next;
      rerender();
      return true;
    }
    const goalBtn = target.closest("[data-m-wiz-goal]");
    if (goalBtn) { sh.goal = goalBtn.dataset.mWizGoal; sh.step = 0; sh.testMsg = ""; sh.testOk = false; rerender(); _syncPoll(ctx); return true; }
    const wizBtn = target.closest("[data-m-wiz]");
    if (wizBtn) {
      const act = wizBtn.dataset.mWiz;
      const w = sh.goal ? _wizard(sh.goal, state) : null;
      if (act === "exit" || !w) { sh.goal = ""; sh.step = 0; sh.testMsg = ""; sh.testOk = false; }
      else if (act === "next") { sh.step = Math.min(w.steps.length - 1, sh.step + 1); }
      else if (act === "back") { sh.step = Math.max(0, sh.step - 1); }
      rerender(); _syncPoll(ctx); window.scrollTo(0, 0);
      return true;
    }
    if (target.closest("#btn-m-wiz-link")) {
      api("/sync/v1/shortcuts/tokens", { method: "POST", body: JSON.stringify({ label: "iPhone Shortcuts" }) })
        .then((r) => { sh.lastCreatedToken = r.token || ""; sh.tokens = r.tokens || sh.tokens; toast("Private link created ✓"); rerender(); })
        .catch((e) => toast((e && e.message) || "Couldn't create the link.", true));
      return true;
    }
    if (target.closest("#btn-m-wiz-check")) { _checkInbox(ctx, true); return true; }
    if (target.closest("#btn-m-wiz-sample")) {
      const w = sh.goal ? _wizard(sh.goal, state) : null;
      if (!w || !w.kind) return true;
      if (!sh.lastCreatedToken) { toast("Create your private link first (step 1).", true); return true; }
      const sample = _S.sample(w.kind, sh.metrics);
      fetch(`${_origin()}/sync/v1/ingest/${w.kind}?token=${encodeURIComponent(sh.lastCreatedToken)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sample) })
        .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return _checkInbox(ctx, true); })
        .catch((e) => toast(`Test failed: ${(e && e.message) || "check your connection"}`, true));
      return true;
    }
    if (target.closest("#btn-m-sc-refresh")) { refresh(state, api, rerender); return true; }
    const apCb = target.closest("#m-sc-autopull");
    if (apCb && ctx.setSetting) { ctx.setSetting("shortcut_inbox_auto_pull", apCb.checked ? "true" : "false"); return true; }
    if (target.closest("#btn-m-sc-pull")) { pullAndImport(state, api, upsert, tbl, saveLocal, toast, rerender, ctx.isTabOff); return true; }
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
    if (target.closest("#btn-m-sc-test-health")) {
      if (!sh.lastCreatedToken) { toast("Create a new token first to run a live test.", true); return true; }
      fetch(`${_origin()}/sync/v1/ingest/health`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Shortcut-Token": sh.lastCreatedToken },
        body: JSON.stringify({ date: _todayStr(), steps: 100, notes: "LifeLedger test ping — safe to delete" }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          toast("Test entry sent! Tap Pull & Encrypt to verify ✓");
          refresh(state, api, rerender);
        })
        .catch((e) => toast(`Test failed: ${(e && e.message) || "Check server URL"}`, true));
      return true;
    }
    const cp = target.closest("[data-m-sc-copy]");
    if (cp) { _copy(cp.dataset.mScCopy, toast); return true; }
    const gBtn = target.closest("[data-m-sc-guide]");
    if (gBtn) { sh.guideOpen = gBtn.dataset.mScGuide; rerender(); return true; }
    if (target.closest("#btn-m-health-xml-pick")) {
      // Native <label for="inp-m-health-xml"> triggers the picker directly on iOS Safari without double-click issues
      return true;
    }
    return false;
  }

  /** Open the guided setup on a goal (used by the Setup Hub). */
  function preselect(state, goal) { const sh = ensureStore(state); sh.goal = goal || ""; sh.step = 0; sh.testMsg = ""; sh.testOk = false; }

  return { refresh, render, handleClick, importAppleHealthXml, pullAndImport, preselect };
})();
