/**
 * LifeLedger Mobile PWA — Workout Plans Module
 * Zero-dependency client-side Workout Plans with CSV / pasted text / best-effort PDF import,
 * Experimental Intensity Scale, Assign to Routine, and 1-tap Log Day to Workouts.
 */
window.MobileWorkoutPlans = (function () {
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const DAY_IDX = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };

  function suggestIntensity(sets, reps, durMins, wtype) {
    const r = String(reps || "").toLowerCase();
    if (r.includes("amrap") || r.includes("failure")) return "RPE 9–10 (Max)";
    const mRng = r.match(/(\d+)\s*[-–]\s*(\d+)/);
    const mNum = r.match(/(\d+)/);
    if (/\b(?:s|sec|secs|second|seconds)\b/.test(r) && mNum) return Number(mNum[1]) >= 60 ? "RPE 7–8 (Endurance)" : "RPE 6–7 (Hold)";
    if (durMins > 0 && !r) return wtype === "hiit" ? "RPE 8–9 (Intervals)" : durMins >= 45 ? "RPE 6–7 (Steady)" : "RPE 5–6 (Moderate)";
    if (mRng || mNum) {
      const avg = mRng ? (Number(mRng[1]) + Number(mRng[2])) / 2 : Number(mNum[1]);
      if (avg <= 5) return "RPE 8–9 (Heavy)";
      if (avg <= 10) return "RPE 7.5–8.5";
      if (avg <= 15) return "RPE 7";
      return "RPE 6–7 (Endur.)";
    }
    return sets >= 4 ? "RPE 7–8" : "";
  }

  function parseCsvLine(line) {
    const out = [];
    let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (inQ && line[i + 1] === '"') { cur += '"'; i++; } else inQ = !inQ; }
      else if (ch === "," && !inQ) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  function parseCsv(text, autoInt = true) {
    const lines = String(text || "").replace(/^\ufeff/, "").split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return [];
    const hdr = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const col = (...names) => hdr.findIndex((h) => names.some((n) => h.includes(n)));
    const iDay = col("day", "split", "session");
    const iEx = col("exercise", "movement", "workout", "name", "activity");
    const iSets = col("sets", "set");
    const iReps = col("reps", "rep");
    const iDur = col("duration", "min", "time");
    const iRest = col("rest");
    const iType = col("type", "category");
    const iInt = col("intensity", "rpe", "rir");
    if (iEx < 0) return [];
    const items = [];
    for (let r = 1; r < lines.length; r++) {
      const cols = parseCsvLine(lines[r]);
      const ex = (cols[iEx] || "").trim();
      if (!ex) continue;
      const sets = iSets >= 0 ? Number((cols[iSets] || "").replace(/[^\d]/g, "")) || 0 : 0;
      const reps = iReps >= 0 ? String(cols[iReps] || "").trim() : "";
      const dur = iDur >= 0 ? Number(((cols[iDur] || "").match(/\d+(?:\.\d+)?/) || [0])[0]) : 0;
      const wt = iType >= 0 && cols[iType] ? cols[iType].toLowerCase() : "strength";
      const inten = (iInt >= 0 ? cols[iInt] : "") || (autoInt ? suggestIntensity(sets, reps, dur, wt) : "");
      items.push({ day_label: (iDay >= 0 && cols[iDay]) || "Day 1", exercise: ex, workout_type: wt, sets, reps, duration_mins: dur, rest_sec: iRest >= 0 ? Number((cols[iRest] || "").replace(/[^\d]/g, "")) || 0 : 0, intensity_scale: inten, target_weight: "", notes: "" });
    }
    return items;
  }

  function parseText(text, autoInt = true) {
    const items = [];
    let curDay = "Day 1";
    const hdrRe = /^(?:#{1,4}\s*|\*{2})?((?:day\s*\d+|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|push|pull|legs|upper|lower|full\s*body|cardio|hiit)[^*\n]{0,36})(?:\*{2})?\s*:?$/i;
    const srRe = /(\d+)\s*(?:sets?\s*(?:of|x|×)\s*|[x×])\s*(\d+(?:\s*[-–]\s*\d+)?(?:\s*(?:s|sec|min|ea|each))?|amrap|failure)/i;
    const durRe = /(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes)\b/i;
    const rpeRe = /(rpe\s*\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?|\d+\s*rir|\d{2,3}\s*%)/i;
    String(text || "").split(/\r?\n/).forEach((raw) => {
      const line = raw.trim();
      if (!line || line.length < 3) return;
      const hm = line.match(hdrRe);
      if (hm && !srRe.test(line)) { curDay = hm[1].replace(/[#*:]+$/g, "").trim().slice(0, 50) || curDay; return; }
      const clean = line.replace(/^(?:[-•*●▪]|\d+[.)])\s+/, "").replace(/\*\*/g, "").trim();
      const sm = clean.match(srRe);
      const dm = clean.match(durRe);
      if (!sm && !dm) return;
      const cut = Math.min(sm ? sm.index : clean.length, dm ? dm.index : clean.length);
      const ex = clean.slice(0, cut).replace(/[ :-–—•|,(]+$/, "").trim() || clean.slice(0, 60);
      if (!ex || ex.length < 2) return;
      const sets = sm ? Number(sm[1]) : 0;
      const reps = sm ? sm[2].trim() : "";
      const dur = dm ? Number(dm[1]) : 0;
      const rm = clean.match(rpeRe);
      const inten = rm ? rm[1].toUpperCase() : (autoInt ? suggestIntensity(sets, reps, dur, "strength") : "");
      items.push({ day_label: curDay, exercise: ex.slice(0, 90), workout_type: "strength", sets, reps, duration_mins: dur, rest_sec: 0, intensity_scale: inten, target_weight: "", notes: "" });
    });
    return items.slice(0, 200);
  }

  async function extractPdfTextClient(file) {
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const raw = new TextDecoder("latin1").decode(buf);
      const found = [];
      const re = /\(((?:\\.|[^\\()])*)\)\s*Tj/g;
      let m;
      while ((m = re.exec(raw)) !== null && found.length < 4000) {
        found.push(m[1].replace(/\\n/g, "\n").replace(/\\\(/g, "(").replace(/\\\)/g, ")"));
      }
      const txt = found.join(" ").replace(/\s{2,}/g, " ").trim();
      if (txt.length >= 25) return { text: txt, note: "Extracted text from PDF (best-effort — verify rows below)." };
      return { text: "", note: "This PDF appears compressed or scanned. For compressed Gemini PDFs, import on Desktop (uses stdlib zlib extraction) or paste the plan text below!" };
    } catch {
      return { text: "", note: "Could not read PDF on device — paste the plan text below or import via Desktop." };
    }
  }

  function renderPlansSection({ tbl, state }) {
    const plans = tbl("workout_plans");
    const allItems = tbl("workout_plan_items");
    const selId = state.mWpSel && plans.some((p) => String(p.id) === String(state.mWpSel)) ? state.mWpSel : (plans[0] ? plans[0].id : null);
    state.mWpSel = selId;
    const sel = plans.find((p) => String(p.id) === String(selId)) || null;

    let body = "";
    if (!sel) {
      body = `<div class="m-card" style="text-align:center;padding:22px 14px">
        <div style="font-size:28px;margin-bottom:6px">📋</div>
        <strong>No Workout Plans Yet</strong>
        <div class="m-muted" style="font-size:12.5px;margin:4px 0 12px">Import a CSV, PDF, or Gemini text plan — assign it straight to Routines &amp; log workouts in 1 tap.</div>
        <div class="m-btn-row"><button type="button" class="m-btn primary sm" id="btn-mwp-import">⇪ Import Plan</button><button type="button" class="m-btn sm" id="btn-mwp-new">+ New Plan</button></div>
      </div>`;
    } else {
      const items = allItems.filter((it) => String(it.plan_id) === String(sel.id));
      const groups = new Map();
      items.forEach((it) => { const k = it.day_label || "Day 1"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); });
      body = `
        <div class="m-card">
          <div class="m-card-title">
            <span>${esc(sel.name)}</span>
            <span class="m-pill blue">${esc(sel.workout_type || "strength")}</span>
          </div>
          <div class="m-row-sub">${sel.schedule_days ? `Schedule: ${esc(sel.schedule_days)} • ` : ""}${items.length} exercises ${sel.intensity_mode ? "• 🧪 Intensity Scale" : ""}</div>
          <div class="m-btn-row" style="flex-wrap:wrap;margin-top:6px">
            ${sel.source_pdf_base64 ? `<button type="button" class="m-btn sm" id="btn-mwp-open-pdf">📄 View PDF</button>` : ""}
            <button type="button" class="m-btn primary sm" id="btn-mwp-add-it">+ Exercise</button>
            <button type="button" class="m-btn sm" id="btn-mwp-rt">${sel.routine_id ? "🔁 Sync Routine" : "🔁 To Routine"}</button>
            <button type="button" class="m-btn danger sm" id="btn-mwp-del">Del</button>
          </div>
          ${Array.from(groups.entries()).map(([dl, list]) => `
            <div style="margin-top:10px;border-top:1px solid var(--border-subtle);padding-top:8px">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <strong style="font-size:13px">${esc(dl)}</strong>
                <button type="button" class="m-pill green" style="border:none;cursor:pointer" data-mwp-log="${esc(dl)}">✓ Log Day</button>
              </div>
              ${list.map((it) => `<div class="m-row" style="padding:6px 0;align-items:flex-start">
                <div class="m-row-main">
                  <div class="m-row-title" style="font-size:13px">${esc(it.exercise)}${it.target_weight ? ` <span class="m-muted" style="font-size:11px;font-weight:400">(${esc(it.target_weight)})</span>` : ""}</div>
                  <div class="m-row-sub">${it.sets || it.reps ? `${it.sets ? it.sets + "×" : ""}${esc(it.reps || "")}` : ""}${it.duration_mins ? ` • ${it.duration_mins}m` : ""}${it.rest_sec ? ` • ${it.rest_sec}s rest` : ""}${it.intensity_scale ? ` • 🧪 ${esc(it.intensity_scale)}` : ""}</div>
                  ${it.notes ? `<details style="margin-top:3px"><summary class="m-muted" style="font-size:11px;cursor:pointer">How to perform</summary><div class="m-row-sub" style="font-size:11.5px;margin-top:2px;line-height:1.35">${esc(it.notes)}</div></details>` : ""}
                </div>
                <button type="button" class="m-btn sm" style="min-height:26px;padding:2px 8px" data-mwp-del-it="${it.id}">×</button>
              </div>`).join("")}
            </div>`).join("")}
          ${sel.raw_import_text ? `<details style="margin-top:10px"><summary class="m-muted" style="font-size:12px;cursor:pointer">📄 Source Text (${esc(sel.source_filename || "imported")})</summary><pre style="white-space:pre-wrap;font-size:11px;max-height:180px;overflow:auto;margin-top:6px">${esc(sel.raw_import_text)}</pre></details>` : ""}
        </div>`;
    }

    return `
      <div class="m-card" style="padding:10px 12px;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
          <strong style="font-size:13.5px">📋 Workout Plans (${plans.length})</strong>
          <div style="display:flex;gap:6px"><button type="button" class="m-btn primary sm" id="btn-mwp-import" style="min-height:28px;padding:2px 9px;font-size:11.5px">⇪ Import</button><button type="button" class="m-btn sm" id="btn-mwp-new" style="min-height:28px;padding:2px 9px;font-size:11.5px">+ New</button></div>
        </div>
        ${plans.length > 1 ? `<div class="m-chip-bar" style="padding:0">${plans.map((p) => `<button type="button" class="m-chip ${String(p.id) === String(selId) ? "active" : ""}" data-mwp-sel="${p.id}">${esc(p.name)}</button>`).join("")}</div>` : ""}
      </div>
      ${body}`;
  }

  function wireEvents({ tbl, ensureTable, nextId, todayISO, state, openSheet, closeSheet, commitLocalEdit, toast, rerender }) {
    const plans = tbl("workout_plans");
    const sel = plans.find((p) => String(p.id) === String(state.mWpSel)) || null;

    document.querySelectorAll("[data-mwp-sel]").forEach((b) => {
      b.onclick = () => { state.mWpSel = Number(b.dataset.mwpSel); rerender(); };
    });

    const openNewPlan = () => {
      openSheet(`<h3>📋 New Workout Plan</h3>
        <form id="mwp-new-form" style="display:flex;flex-direction:column;gap:9px">
          <div class="m-field"><label>Plan Name</label><input class="m-input" name="name" required placeholder="e.g. Starter 3-Day Split" /></div>
          <div class="m-grid-2">
            <div class="m-field"><label>Type</label><select class="m-select" name="workout_type"><option value="strength">Strength</option><option value="hypertrophy">Hypertrophy</option><option value="cardio">Cardio</option><option value="hiit">HIIT</option><option value="hybrid">Hybrid</option><option value="mobility">Mobility</option></select></div>
            <div class="m-field"><label>Days / Wk</label><input class="m-input" type="number" min="1" max="7" name="days_per_week" value="3" /></div>
          </div>
          <div class="m-field"><label>Schedule Days</label><input class="m-input" name="schedule_days" value="Mon, Wed, Fri" /></div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="int_on" checked /><span>🧪 Experimental Intensity Scale</span></label>
          <div class="m-btn-row"><button type="button" class="m-btn" id="mwp-c">Cancel</button><button type="submit" class="m-btn primary">Create</button></div>
        </form>`, { skipAutoMode: true });
      document.getElementById("mwp-c").onclick = closeSheet;
      document.getElementById("mwp-new-form").onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        const arr = ensureTable("workout_plans");
        const id = nextId(arr);
        arr.push({ id, name: f.name.value.trim(), workout_type: f.workout_type.value, days_per_week: Number(f.days_per_week.value || 3), schedule_days: f.schedule_days.value.trim(), intensity_mode: f.int_on.checked ? "rpe" : "", source_kind: "manual", source_filename: "", raw_import_text: "", is_active: 1, created_at: new Date().toISOString() });
        state.mWpSel = id;
        closeSheet();
        await commitLocalEdit("Workout plan created 📋");
      };
    };

    const openImport = () => {
      let parsed = [], rawTxt = "", srcKind = "text", srcName = "";
      openSheet(`<h3>⇪ Import Workout Plan</h3>
        <form id="mwp-imp-form" style="display:flex;flex-direction:column;gap:9px">
          <div class="m-field"><label>Plan Name</label><input class="m-input" name="name" id="mwp-imp-name" required placeholder="e.g. Gemini Workout Plan" /></div>
          <div class="m-field"><label>Upload CSV / PDF / TXT</label><input type="file" id="mwp-imp-file" accept=".csv,.pdf,.txt,text/csv,application/pdf,text/plain" style="font-size:12px" /></div>
          <div class="m-field"><label>Or Paste Plan Text</label><textarea class="m-textarea" id="mwp-imp-txt" rows="4" placeholder="Day 1 - Push&#10;- Bench Press: 4x8-10&#10;- Plank: 3x45s"></textarea></div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="mwp-imp-autoint" checked /><span>🧪 Auto Intensity Scale (Exp.)</span></label>
          <div id="mwp-imp-note" class="m-muted" style="font-size:11.5px"></div>
          <div class="m-btn-row"><button type="button" class="m-btn" id="mwp-imp-parse">Parse</button><button type="submit" class="m-btn primary">Save Plan</button></div>
        </form>`, { skipAutoMode: true });
      const noteEl = document.getElementById("mwp-imp-note");
      document.getElementById("mwp-imp-file").onchange = async (ev) => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        srcName = file.name || "";
        const nm = document.getElementById("mwp-imp-name");
        if (nm && !nm.value.trim()) nm.value = srcName.replace(/\.(csv|pdf|txt)$/i, "");
        const autoInt = Boolean(document.getElementById("mwp-imp-autoint")?.checked);
        if (/\.pdf$/i.test(file.name)) {
          srcKind = "pdf";
          const res = await extractPdfTextClient(file);
          rawTxt = res.text;
          document.getElementById("mwp-imp-txt").value = res.text;
          parsed = res.text ? parseText(res.text, autoInt) : [];
          noteEl.textContent = `${res.note} ${parsed.length ? `(${parsed.length} exercises detected)` : ""}`;
        } else {
          const txt = await file.text();
          rawTxt = txt;
          document.getElementById("mwp-imp-txt").value = txt;
          srcKind = /\.csv$/i.test(file.name) ? "csv" : "text";
          parsed = srcKind === "csv" ? parseCsv(txt, autoInt) : parseText(txt, autoInt);
          noteEl.textContent = `Detected ${parsed.length} exercise(s).`;
        }
      };
      document.getElementById("mwp-imp-parse").onclick = () => {
        const txt = document.getElementById("mwp-imp-txt").value || "";
        const autoInt = Boolean(document.getElementById("mwp-imp-autoint")?.checked);
        rawTxt = txt;
        parsed = /^[^,\n]+,[^,\n]+,/.test(txt.trim().split("\n")[0] || "") ? parseCsv(txt, autoInt) : parseText(txt, autoInt);
        noteEl.textContent = `Detected ${parsed.length} exercise(s).`;
      };
      document.getElementById("mwp-imp-form").onsubmit = async (e) => {
        e.preventDefault();
        const txtNow = document.getElementById("mwp-imp-txt").value || "";
        const autoInt = Boolean(document.getElementById("mwp-imp-autoint")?.checked);
        if (!parsed.length && txtNow.trim()) parsed = /^[^,\n]+,[^,\n]+,/.test(txtNow.trim().split("\n")[0] || "") ? parseCsv(txtNow, autoInt) : parseText(txtNow, autoInt);
        const plansArr = ensureTable("workout_plans");
        const itemsArr = ensureTable("workout_plan_items");
        const pid = nextId(plansArr);
        plansArr.push({ id: pid, name: e.target.name.value.trim(), workout_type: "strength", days_per_week: 3, schedule_days: "Mon, Wed, Fri", intensity_mode: autoInt ? "rpe" : "", source_kind: srcKind, source_filename: srcName, raw_import_text: (rawTxt || txtNow).slice(0, 60000), is_active: 1, created_at: new Date().toISOString() });
        parsed.forEach((it, idx) => itemsArr.push({ id: nextId(itemsArr), plan_id: pid, sort_order: idx, day_of_week: -1, ...it }));
        state.mWpSel = pid;
        closeSheet();
        await commitLocalEdit(`Imported plan (${parsed.length} exercises) 📋`);
      };
    };

    document.querySelectorAll("#btn-mwp-new").forEach((b) => { b.onclick = openNewPlan; });
    document.querySelectorAll("#btn-mwp-import").forEach((b) => { b.onclick = openImport; });
    const openPdfBtn = document.getElementById("btn-mwp-open-pdf");
    if (openPdfBtn && sel && sel.source_pdf_base64) openPdfBtn.onclick = () => {
      try {
        const raw = String(sel.source_pdf_base64).split(",").pop().trim();
        const bin = atob(raw);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        window.open(url, "_blank", "noopener");
      } catch { toast("Could not open attached PDF.", true); }
    };
    const delBtn = document.getElementById("btn-mwp-del");
    if (delBtn && sel) delBtn.onclick = async () => {
      if (!confirm(`Delete "${sel.name}"?`)) return;
      state.snapshot.tables.workout_plans = tbl("workout_plans").filter((p) => String(p.id) !== String(sel.id));
      state.snapshot.tables.workout_plan_items = tbl("workout_plan_items").filter((i) => String(i.plan_id) !== String(sel.id));
      state.mWpSel = null;
      await commitLocalEdit("Workout plan deleted");
    };
    const addItBtn = document.getElementById("btn-mwp-add-it");
    if (addItBtn && sel) addItBtn.onclick = () => {
      openSheet(`<h3>+ Add Exercise</h3>
        <form id="mwp-it-form" style="display:flex;flex-direction:column;gap:9px">
          <div class="m-field"><label>Day Label</label><input class="m-input" name="day_label" value="Day 1" /></div>
          <div class="m-field"><label>Exercise</label><input class="m-input" name="exercise" required placeholder="e.g. Squat" /></div>
          <div class="m-grid-2"><div class="m-field"><label>Sets</label><input class="m-input" type="number" name="sets" value="3" /></div><div class="m-field"><label>Reps / Time</label><input class="m-input" name="reps" value="10" /></div></div>
          <div class="m-field"><label>Intensity Scale (Exp.)</label><input class="m-input" name="intensity_scale" placeholder="Auto if blank" /></div>
          <div class="m-btn-row"><button type="button" class="m-btn" id="mwp-it-c">Cancel</button><button type="submit" class="m-btn primary">Add</button></div>
        </form>`, { skipAutoMode: true });
      document.getElementById("mwp-it-c").onclick = closeSheet;
      document.getElementById("mwp-it-form").onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        const arr = ensureTable("workout_plan_items");
        const sets = Number(f.sets.value || 0);
        const reps = f.reps.value.trim();
        arr.push({ id: nextId(arr), plan_id: sel.id, day_label: f.day_label.value.trim() || "Day 1", exercise: f.exercise.value.trim(), workout_type: sel.workout_type || "strength", sets, reps, duration_mins: 0, rest_sec: 0, intensity_scale: f.intensity_scale.value.trim() || (sel.intensity_mode ? suggestIntensity(sets, reps, 0, "strength") : ""), sort_order: arr.length });
        closeSheet();
        await commitLocalEdit("Exercise added ✓");
      };
    };
    const rtBtn = document.getElementById("btn-mwp-rt");
    if (rtBtn && sel) rtBtn.onclick = async () => {
      const rtArr = ensureTable("routines");
      const dSet = new Set();
      String(sel.schedule_days || "").split(/[,;/ ]+/).forEach((tok) => { const idx = DAY_IDX[tok.trim().toLowerCase()]; if (idx != null) dSet.add(idx); });
      const daysJson = JSON.stringify(dSet.size ? [...dSet].sort() : [1, 3, 5]);
      let r = sel.routine_id ? rtArr.find((x) => String(x.id) === String(sel.routine_id)) : null;
      if (!r) {
        const rid = nextId(rtArr);
        r = { id: rid, name: `Workout: ${sel.name}`, category: "fitness", icon: "💪", color_hex: "#0a84ff", description: sel.goal || "", frequency: "weekly", days_json: daysJson, time_of_day: "morning", is_active: 1 };
        rtArr.push(r);
        sel.routine_id = rid;
      } else {
        r.name = `Workout: ${sel.name}`;
        r.days_json = daysJson;
      }
      await commitLocalEdit("Assigned plan to Routine 🔁");
    };
    document.querySelectorAll("[data-mwp-del-it]").forEach((b) => {
      b.onclick = async () => {
        state.snapshot.tables.workout_plan_items = tbl("workout_plan_items").filter((x) => String(x.id) !== b.dataset.mwpDelIt);
        await commitLocalEdit("Exercise removed");
      };
    });
    document.querySelectorAll("[data-mwp-log]").forEach((b) => {
      b.onclick = async () => {
        if (!sel) return;
        const dl = b.dataset.mwpLog;
        const list = tbl("workout_plan_items").filter((it) => String(it.plan_id) === String(sel.id) && (it.day_label || "Day 1") === dl);
        const wks = ensureTable("wellness_workouts");
        wks.push({
          id: nextId(wks), date: todayISO(), workout_type: sel.workout_type || "strength",
          title: `${sel.name} — ${dl}`, duration_mins: 45, intensity: "moderate",
          exercises: list.map((it) => `${it.exercise} ${it.sets && it.reps ? `${it.sets}x${it.reps}` : it.reps || ""}`).join("\n"),
          notes: `Logged from Workout Plan`,
        });
        await commitLocalEdit(`Logged ${dl} to Workouts 💪`);
      };
    });
  }

  return { renderPlansSection, wireEvents };
})();
