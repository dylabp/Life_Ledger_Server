/* =====================================================================
 * LifeLedger Mobile PWA — Cycle & Period Tracker (cycle_tracker_mobile.js)
 *
 * Strictly opt-in (`feature_cycle_tracker_enabled` pref / setting, OFF by default).
 * 100% local-first (stored inside encrypted snapshot tables `cycle_logs` &
 * `cycle_contraception`), integrated with Reminders, Check-In & Medications.
 * ===================================================================== */
window.MobileCycleTracker = (function () {
  "use strict";

  const SYMPTOMS = [
    "Cramps", "Bloating", "Headache", "Fatigue", "Back pain", "Breast tenderness",
    "Acne", "Nausea", "Mood swings", "Cravings", "Insomnia", "Hot flashes", "Spotting",
  ];
  const PRESETS = {
    "Mirena": { method: "iud_hormonal", days: 2920, sc: 30 },
    "Kyleena": { method: "iud_hormonal", days: 1825, sc: 30 },
    "Liletta": { method: "iud_hormonal", days: 2920, sc: 30 },
    "Skyla": { method: "iud_hormonal", days: 1095, sc: 30 },
    "Paragard": { method: "iud_copper", days: 3650, sc: 30 },
    "Nexplanon": { method: "implant", days: 1095, sc: 0 },
    "Depo Shot": { method: "injection", days: 84, sc: 0 },
    "Ring": { method: "ring", days: 28, sc: 0 },
    "Pill Pack": { method: "pill", days: 28, sc: 0 },
  };

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function _today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function _addDays(dateStr, days) {
    const d = new Date(String(dateStr).slice(0, 10) + "T12:00:00");
    d.setDate(d.getDate() + Number(days || 0));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function _diffDays(a, b) {
    return Math.round((new Date(a + "T12:00:00") - new Date(b + "T12:00:00")) / 86400000);
  }

  function _parseSyms(lg) {
    if (Array.isArray(lg.symptoms)) return lg.symptoms;
    try { const v = JSON.parse(lg.symptoms_json || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
  }

  function computeSummary(tblFn, readPrefFn) {
    const today = _today();
    const logs = tblFn("cycle_logs").slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const pDates = logs
      .filter((l) => Number(l.is_period_day || 0) === 1 || ["light", "medium", "heavy"].includes(String(l.period_flow || "")))
      .map((l) => String(l.date).slice(0, 10));
    const eps = [];
    for (const ds of pDates) {
      if (!eps.length || _diffDays(ds, eps[eps.length - 1][eps[eps.length - 1].length - 1]) > 3) eps.push([ds]);
      else eps[eps.length - 1].push(ds);
    }
    const lens = [];
    for (let i = 0; i + 1 < eps.length; i++) {
      const df = _diffDays(eps[i + 1][0], eps[i][0]);
      if (df >= 18 && df <= 65) lens.push(df);
    }
    const avgCycle = lens.length ? Math.round(lens.slice(-6).reduce((a, b) => a + b, 0) / lens.slice(-6).length) : Number(readPrefFn("cycle_avg_length", "28")) || 28;
    let cycleDay = null;
    let nextPer = "";
    let daysUntil = null;
    let ovDate = "";
    let phase = "Log first period day";
    if (eps.length) {
      const last = eps[eps.length - 1];
      cycleDay = _diffDays(today, last[0]) + 1;
      let nxt = _addDays(last[0], avgCycle);
      while (_diffDays(nxt, today) < -2) nxt = _addDays(nxt, avgCycle);
      nextPer = nxt;
      daysUntil = _diffDays(nxt, today);
      ovDate = _addDays(nxt, -14);
      if (today <= last[last.length - 1] || cycleDay <= 5) phase = "🩸 Menstrual";
      else if (_diffDays(today, ovDate) >= -5 && _diffDays(today, ovDate) <= 1) phase = "✨ Fertile Window";
      else if (_diffDays(today, ovDate) < -5) phase = "🌱 Follicular";
      else phase = "🌙 Luteal";
    }
    const contra = tblFn("cycle_contraception");
    const meds = tblFn("medications").filter((m) => Number(m.is_active ?? m.active ?? 1) !== 0);
    const mLogsToday = new Set(tblFn("medication_logs").filter((ml) => String(ml.log_date || ml.date || "").slice(0, 10) === today && ml.status === "taken").map((ml) => String(ml.med_id)));
    const linkedIds = new Set(contra.filter((c) => c.linked_med_id).map((c) => String(c.linked_med_id)));
    const kws = ["birth control", "pill", "cycle", "period", "cramp", "pms", "iud", "iron", "prenatal", "folate", "magnesium", "ibuprofen", "naproxen"];
    const relMeds = meds.filter((m) => linkedIds.has(String(m.id)) || kws.some((k) => String(m.name || "").toLowerCase().includes(k)))
      .map((m) => ({ id: m.id, name: m.name, taken: mLogsToday.has(String(m.id)) }));
    return { today, logs, avgCycle, cycleDay, nextPer, daysUntil, ovDate, phase, contra, relMeds };
  }

  function renderCheckinSnippet(tblFn, readPrefFn) {
    const s = computeSummary(tblFn, readPrefFn);
    const todayLog = s.logs.find((l) => String(l.date).slice(0, 10) === s.today);
    return `
      <div class="m-card" style="border-left:3px solid #ef4444">
        <div class="m-card-title"><span>🌸 Cycle Check-In</span><span class="m-pill neutral">${s.cycleDay ? `Day ${s.cycleDay}` : "Start"}</span></div>
        <div class="m-row-sub">${esc(s.phase)}${s.nextPer ? ` • Next in ${s.daysUntil}d` : ""}${todayLog && todayLog.period_flow !== "none" ? ` • Flow: ${esc(todayLog.period_flow)}` : ""}</div>
        <button type="button" class="m-btn sm" data-more-sub="cycle_tracker">Open Cycle Tracker →</button>
      </div>
    `;
  }

  function render(state, tblFn, readPrefFn) {
    const s = computeSummary(tblFn, readPrefFn);
    const selDate = (state.mCycleDate) || s.today;
    const sel = s.logs.find((l) => String(l.date).slice(0, 10) === selDate) || { period_flow: "none", mood: "", pain_level: 0, symptoms_json: "[]", intimacy_logged: 0, intimacy_count: 1, intimacy_protection: "none", bbt: "", lh_test: "none", pregnancy_test: "none", notes: "" };
    const syms = new Set(_parseSyms(sel));
    const meds = tblFn("medications").filter((m) => Number(m.is_active ?? m.active ?? 1) !== 0);
    const discreet = readPrefFn("cycle_privacy_discreet", "1") !== "0";

    return `
      <div class="m-card" style="border-left:4px solid #ef4444">
        <div class="m-card-title"><span>🌸 Cycle &amp; Period Tracker</span><span class="m-pill blue">${esc(s.phase)}</span></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <div class="m-kpi"><div class="m-kpi-label">Cycle Day</div><div class="m-kpi-value">${s.cycleDay || "—"}</div><div class="m-kpi-sub">Avg ${s.avgCycle}d</div></div>
          <div class="m-kpi"><div class="m-kpi-label">Next Period</div><div class="m-kpi-value" style="font-size:15px">${s.nextPer || "—"}</div><div class="m-kpi-sub">${s.daysUntil != null ? `in ${s.daysUntil}d` : ""}</div></div>
        </div>
        <div class="m-btn-row">
          <button type="button" class="m-btn primary sm" id="btn-mcy-sync-rem">🔔 Sync Reminders</button>
          <button type="button" class="m-btn sm" id="btn-mcy-discreet">${discreet ? "🙈 Discreet: ON" : "👁 Explicit: ON"}</button>
        </div>
      </div>

      <form class="m-card" id="mcy-day-form">
        <div class="m-card-title"><span>📝 Log Day</span><input class="m-input" type="date" id="mcy-date-pick" name="date" value="${esc(selDate)}" style="width:auto;padding:4px 8px;font-size:12px" /></div>
        <label class="m-label">Period Flow<select class="m-select" name="period_flow">
          ${[["none", "None"], ["spotting", "Spotting"], ["light", "Light"], ["medium", "Medium"], ["heavy", "Heavy"]].map(([v, l]) => `<option value="${v}" ${(sel.period_flow || "none") === v ? "selected" : ""}>${l}</option>`).join("")}
        </select></label>
        <div class="m-grid-2">
          <label class="m-label">Mood<select class="m-select" name="mood"><option value="">—</option>${["happy", "calm", "energetic", "neutral", "irritable", "anxious", "sad", "stressed"].map((m) => `<option value="${m}" ${sel.mood === m ? "selected" : ""}>${m}</option>`).join("")}</select></label>
          <label class="m-label">Pain (0–10)<input class="m-input" type="number" name="pain_level" min="0" max="10" value="${esc(sel.pain_level || 0)}" /></label>
        </div>
        <div class="m-grid-2">
          <label class="m-label">BBT Temp<input class="m-input" type="number" step="0.01" name="bbt" value="${esc(sel.bbt || "")}" placeholder="97.8" /></label>
          <label class="m-label">LH / Ovulation<select class="m-select" name="lh_test">${[["none", "—"], ["negative", "Neg"], ["high", "High"], ["peak", "Peak"]].map(([v, l]) => `<option value="${v}" ${(sel.lh_test || "none") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;margin:4px 0">
          ${SYMPTOMS.map((sm) => `<label style="font-size:11px;padding:3px 7px;border-radius:999px;border:1px solid var(--m-border);background:${syms.has(sm) ? "rgba(239,68,68,0.18)" : "transparent"}"><input type="checkbox" name="symptoms" value="${esc(sm)}" ${syms.has(sm) ? "checked" : ""} /> ${esc(sm)}</label>`).join("")}
        </div>
        <div style="border-top:1px solid var(--m-border);padding-top:8px;margin-top:4px">
          <label class="m-check-row"><input type="checkbox" name="intimacy_logged" ${Number(sel.intimacy_logged || 0) ? "checked" : ""} /> <strong>❤️ Log Intimacy / Sex</strong></label>
          <div class="m-grid-2">
            <label class="m-label">Protection<select class="m-select" name="intimacy_protection">
              ${[["none", "None"], ["condom", "Condom"], ["pull_out", "Pull-out"], ["iud", "IUD"], ["pill", "Pill"], ["implant", "Implant"], ["ring", "Ring"], ["other", "Other"]].map(([v, l]) => `<option value="${v}" ${(sel.intimacy_protection || "none") === v ? "selected" : ""}>${l}</option>`).join("")}
            </select></label>
            <label class="m-label">Pregnancy Test<select class="m-select" name="pregnancy_test">${[["none", "—"], ["negative", "Negative"], ["faint", "Faint"], ["positive", "Positive"]].map(([v, l]) => `<option value="${v}" ${(sel.pregnancy_test || "none") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          </div>
        </div>
        <label class="m-label">Notes<textarea class="m-input" name="notes" rows="2">${esc(sel.notes || "")}</textarea></label>
        <button type="submit" class="m-btn primary sm">Save Day Log</button>
      </form>

      <div class="m-card">
        <div class="m-card-title"><span>🩹 IUD &amp; Contraception (${s.contra.length})</span><button type="button" class="m-btn primary sm" id="btn-mcy-add-contra">＋ Add</button></div>
        ${s.contra.map((c) => `
          <div style="border-top:1px solid var(--m-border);padding:8px 0">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <strong>${esc(c.brand || c.method)}</strong>
              <span class="m-row-sub">${c.expiration_date ? `exp ${esc(c.expiration_date)}` : ""}</span>
            </div>
            <div class="m-row-sub">Started ${esc(c.start_date)}${c.last_string_check_date ? ` • Last check: ${esc(c.last_string_check_date)}` : ""}</div>
            <div class="m-btn-row" style="margin-top:6px">
              ${Number(c.string_check_interval_days || 0) > 0 ? `<button type="button" class="m-btn sm" data-mcy-chk="${esc(c.id)}">✓ String Check Today</button>` : ""}
              <button type="button" class="m-btn danger sm" data-mcy-del-c="${esc(c.id)}">Remove</button>
            </div>
          </div>
        `).join("") || `<div class="m-row-sub">Tap ＋ Add to track an IUD (Mirena/Kyleena/Paragard), implant, pill, ring, or shot.</div>`}
        ${state.mCycleShowContra ? `
          <form id="mcy-contra-form" style="border-top:1px solid var(--m-border);margin-top:8px;padding-top:8px">
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6px">
              ${Object.keys(PRESETS).map((pn) => `<button type="button" class="m-chip" data-mcy-preset="${esc(pn)}">${esc(pn)}</button>`).join("")}
            </div>
            <label class="m-label">Brand<input class="m-input" name="brand" id="mcy-c-brand" placeholder="Mirena, Kyleena, Paragard…" /></label>
            <label class="m-label">Method<select class="m-select" name="method" id="mcy-c-method">
              ${[["iud_hormonal", "Hormonal IUD"], ["iud_copper", "Copper IUD"], ["implant", "Implant"], ["pill", "Pill"], ["ring", "Ring"], ["patch", "Patch"], ["injection", "Shot"], ["condom", "Condom"]].map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}
            </select></label>
            <div class="m-grid-2">
              <label class="m-label">Start Date<input class="m-input" type="date" name="start_date" id="mcy-c-start" value="${s.today}" required /></label>
              <label class="m-label">Expires<input class="m-input" type="date" name="expiration_date" id="mcy-c-exp" /></label>
            </div>
            <label class="m-label">String Check Days (0=off)<input class="m-input" type="number" name="string_check_interval_days" id="mcy-c-sc" value="30" /></label>
            <label class="m-label">Link Medication<select class="m-select" name="linked_med_id"><option value="">— None —</option>${meds.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("")}</select></label>
            <div class="m-btn-row"><button type="submit" class="m-btn primary sm">Save</button><button type="button" class="m-btn sm" id="btn-mcy-can-c">Cancel</button></div>
          </form>
        ` : ""}
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>💊 Linked Meds Today</span></div>
        ${s.relMeds.map((m) => `<div style="display:flex;justify-content:space-between;padding:5px 0;border-top:1px solid var(--m-border)"><span>${esc(m.name)}</span><span class="m-pill ${m.taken ? "green" : "amber"}">${m.taken ? "Taken ✓" : "Due"}</span></div>`).join("") || `<div class="m-row-sub">Birth control, iron, magnesium, ibuprofen &amp; linked meds auto-appear here.</div>`}
      </div>
    `;
  }

  function handleClick(target, ctx) {
    const { state, tbl, ensureTable, readPref, savePref, commit, toast, rerender } = ctx;
    if (target.closest("#btn-mcy-discreet")) {
      const next = readPref("cycle_privacy_discreet", "1") === "0" ? "1" : "0";
      savePref("cycle_privacy_discreet", next);
      toast(next === "1" ? "Discreet alerts ON" : "Explicit alerts ON");
      rerender(); return true;
    }
    if (target.closest("#btn-mcy-sync-rem")) {
      const s = computeSummary(tbl, readPref);
      const discreet = readPref("cycle_privacy_discreet", "1") !== "0";
      const rems = ensureTable("reminders");
      // Remove incomplete auto cycle reminders
      for (let i = rems.length - 1; i >= 0; i--) {
        if (String(rems[i].notes || "").includes("[auto:cycle_tracker]") && !Number(rems[i].is_completed || rems[i].completed || 0)) rems.splice(i, 1);
      }
      let added = 0;
      const maxId = () => rems.reduce((m, r) => Math.max(m, Number(r.id || 0) || 0), 0);
      if (s.nextPer) {
        rems.push({ id: maxId() + 1, title: discreet ? "Upcoming Cycle Check-In" : `Predicted Period (${s.nextPer})`, due_date: _addDays(s.nextPer, -2), priority: 3, is_completed: 0, notes: `Expected ${s.nextPer} [auto:cycle_tracker]` });
        added++;
      }
      for (const c of s.contra) {
        if (Number(c.string_check_interval_days || 0) > 0) {
          const baseD = c.last_string_check_date || c.start_date || s.today;
          const due = _addDays(baseD, Number(c.string_check_interval_days));
          rems.push({ id: maxId() + 1, title: discreet ? "Monthly Health Check" : `IUD String Check (${c.brand || "IUD"})`, due_date: due, priority: 2, is_completed: 0, notes: "[auto:cycle_tracker]" });
          added++;
        }
      }
      commit(`Synced ${added} cycle reminder(s)!`);
      return true;
    }
    if (target.closest("#btn-mcy-add-contra")) { state.mCycleShowContra = true; rerender(); return true; }
    if (target.closest("#btn-mcy-can-c")) { state.mCycleShowContra = false; rerender(); return true; }
    const pre = target.closest("[data-mcy-preset]");
    if (pre) {
      const p = PRESETS[pre.dataset.mcyPreset];
      if (p) {
        const b = document.getElementById("mcy-c-brand");
        const m = document.getElementById("mcy-c-method");
        const st = document.getElementById("mcy-c-start");
        const ex = document.getElementById("mcy-c-exp");
        const sc = document.getElementById("mcy-c-sc");
        if (b) b.value = pre.dataset.mcyPreset;
        if (m) m.value = p.method;
        if (sc) sc.value = p.sc;
        if (st && ex && st.value) ex.value = _addDays(st.value, p.days);
      }
      return true;
    }
    const chk = target.closest("[data-mcy-chk]");
    if (chk) {
      const arr = ensureTable("cycle_contraception");
      const row = arr.find((x) => String(x.id) === String(chk.dataset.mcyChk));
      if (row) row.last_string_check_date = _today();
      commit("Logged string check today ✓");
      return true;
    }
    const delC = target.closest("[data-mcy-del-c]");
    if (delC) {
      if (!confirm("Remove this contraception record?")) return true;
      const arr = ensureTable("cycle_contraception");
      const idx = arr.findIndex((x) => String(x.id) === String(delC.dataset.mcyDelC));
      if (idx >= 0) arr.splice(idx, 1);
      commit("Removed contraception record");
      return true;
    }
    return false;
  }

  function handleSubmit(form, ctx) {
    const { ensureTable, commit, state } = ctx;
    const fd = new FormData(form);
    if (form.id === "mcy-day-form") {
      const arr = ensureTable("cycle_logs");
      const ds = String(fd.get("date") || _today()).slice(0, 10);
      const flow = String(fd.get("period_flow") || "none");
      const syms = fd.getAll("symptoms").map(String);
      const obj = {
        date: ds,
        period_flow: flow,
        is_period_day: ["light", "medium", "heavy"].includes(flow) ? 1 : 0,
        mood: String(fd.get("mood") || ""),
        pain_level: Number(fd.get("pain_level") || 0),
        bbt: fd.get("bbt") ? Number(fd.get("bbt")) : null,
        lh_test: String(fd.get("lh_test") || "none"),
        pregnancy_test: String(fd.get("pregnancy_test") || "none"),
        symptoms_json: JSON.stringify(syms),
        intimacy_logged: fd.get("intimacy_logged") ? 1 : 0,
        intimacy_count: fd.get("intimacy_logged") ? 1 : 0,
        intimacy_protection: String(fd.get("intimacy_protection") || "none"),
        notes: String(fd.get("notes") || ""),
      };
      const idx = arr.findIndex((r) => String(r.date).slice(0, 10) === ds);
      if (idx >= 0) arr[idx] = { ...arr[idx], ...obj };
      else arr.push({ id: arr.reduce((m, r) => Math.max(m, Number(r.id || 0) || 0), 0) + 1, ...obj });
      commit(`Saved cycle log for ${ds} ✓`);
      return true;
    }
    if (form.id === "mcy-contra-form") {
      const arr = ensureTable("cycle_contraception");
      const maxId = arr.reduce((m, r) => Math.max(m, Number(r.id || 0) || 0), 0);
      arr.push({
        id: maxId + 1,
        method: String(fd.get("method") || "iud_hormonal"),
        brand: String(fd.get("brand") || ""),
        start_date: String(fd.get("start_date") || _today()),
        expiration_date: String(fd.get("expiration_date") || ""),
        string_check_interval_days: Number(fd.get("string_check_interval_days") || 0),
        last_string_check_date: "",
        linked_med_id: fd.get("linked_med_id") || null,
        is_active: 1,
      });
      state.mCycleShowContra = false;
      commit("Saved contraception record ✓");
      return true;
    }
    return false;
  }

  return { render, renderCheckinSnippet, handleClick, handleSubmit, computeSummary };
})();
