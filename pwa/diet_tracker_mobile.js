/* Full-fledged local-first Diet, Macro, Hydration & Fasting Tracker for LifeLedger Mobile PWA.
 * Disabled by default (More -> Settings -> Apps & Modules -> Health -> Diet Tracker).
 * Reads/writes exact synced tables: diet_entries, diet_foods, diet_goals, diet_fasts.
 */
window.MobileDietTracker = (function () {
  "use strict";

  const _st = { tab: "today", q: "", cat: "all", date: "" };
  const MEALS = [
    ["breakfast", "🌅 Breakfast"],
    ["lunch", "☀️ Lunch"],
    ["dinner", "🌙 Dinner"],
    ["snack", "🍎 Snacks"],
    ["drink", "🥤 Drinks"],
  ];

  // Compact offline staples catalog (matches backend/diet_tracker.py core entries)
  const STAPLES = [
    { name: "Egg (Large)", serving_size: "1 egg", calories: 72, protein_g: 6.3, carbs_g: 0.4, fat_g: 4.8, category: "protein" },
    { name: "Chicken Breast (cooked)", serving_size: "4 oz", calories: 187, protein_g: 35.2, carbs_g: 0, fat_g: 4.1, category: "protein" },
    { name: "Ground Beef 90/10", serving_size: "4 oz", calories: 243, protein_g: 30.0, carbs_g: 0, fat_g: 13.0, category: "protein" },
    { name: "Ground Turkey 93/7", serving_size: "4 oz", calories: 170, protein_g: 26.0, carbs_g: 0, fat_g: 7.0, category: "protein" },
    { name: "Salmon (cooked)", serving_size: "4 oz", calories: 234, protein_g: 25.2, carbs_g: 0, fat_g: 14.0, category: "protein" },
    { name: "Tuna Can (in water)", serving_size: "5 oz", calories: 120, protein_g: 28.0, carbs_g: 0, fat_g: 1.0, category: "protein" },
    { name: "Whey Protein Scoop", serving_size: "1 scoop", calories: 120, protein_g: 24.0, carbs_g: 3.0, fat_g: 1.5, category: "protein" },
    { name: "Protein Shake (RTD)", serving_size: "11 oz", calories: 160, protein_g: 30.0, carbs_g: 4.0, fat_g: 3.0, category: "drink" },
    { name: "Greek Yogurt (nonfat)", serving_size: "1 cup", calories: 100, protein_g: 17.0, carbs_g: 6.0, fat_g: 0.7, category: "dairy" },
    { name: "Cottage Cheese (2%)", serving_size: "1/2 cup", calories: 90, protein_g: 12.0, carbs_g: 4.0, fat_g: 2.5, category: "dairy" },
    { name: "Cheddar Cheese", serving_size: "1 oz", calories: 114, protein_g: 7.0, carbs_g: 0.4, fat_g: 9.4, category: "dairy" },
    { name: "Oatmeal (dry)", serving_size: "1/2 cup", calories: 150, protein_g: 5.0, carbs_g: 27.0, fat_g: 3.0, category: "grain" },
    { name: "White Rice (cooked)", serving_size: "1 cup", calories: 205, protein_g: 4.3, carbs_g: 45.0, fat_g: 0.4, category: "grain" },
    { name: "Brown Rice (cooked)", serving_size: "1 cup", calories: 216, protein_g: 5.0, carbs_g: 45.0, fat_g: 1.8, category: "grain" },
    { name: "Whole Wheat Bread", serving_size: "1 slice", calories: 81, protein_g: 4.0, carbs_g: 14.0, fat_g: 1.1, category: "grain" },
    { name: "Pasta (cooked)", serving_size: "1 cup", calories: 220, protein_g: 8.1, carbs_g: 43.0, fat_g: 1.3, category: "grain" },
    { name: "Banana (medium)", serving_size: "1 banana", calories: 105, protein_g: 1.3, carbs_g: 27.0, fat_g: 0.4, category: "produce" },
    { name: "Apple (medium)", serving_size: "1 apple", calories: 95, protein_g: 0.5, carbs_g: 25.0, fat_g: 0.3, category: "produce" },
    { name: "Avocado (half)", serving_size: "1/2 med", calories: 120, protein_g: 1.5, carbs_g: 6.4, fat_g: 11.0, category: "produce" },
    { name: "Broccoli (steamed)", serving_size: "1 cup", calories: 55, protein_g: 3.7, carbs_g: 11.2, fat_g: 0.6, category: "produce" },
    { name: "Sweet Potato", serving_size: "1 med", calories: 103, protein_g: 2.3, carbs_g: 24.0, fat_g: 0.2, category: "produce" },
    { name: "Peanut Butter", serving_size: "2 tbsp", calories: 188, protein_g: 8.0, carbs_g: 6.0, fat_g: 16.0, category: "snack" },
    { name: "Almonds", serving_size: "1 oz", calories: 164, protein_g: 6.0, carbs_g: 6.1, fat_g: 14.2, category: "snack" },
    { name: "Protein Bar", serving_size: "1 bar", calories: 210, protein_g: 20.0, carbs_g: 22.0, fat_g: 7.0, category: "snack" },
    { name: "Chicken Burrito Bowl", serving_size: "1 bowl", calories: 650, protein_g: 46.0, carbs_g: 62.0, fat_g: 22.0, category: "meal" },
    { name: "Turkey Sandwich", serving_size: "1 sand.", calories: 380, protein_g: 28.0, carbs_g: 40.0, fat_g: 12.0, category: "meal" },
    { name: "Cheese Pizza Slice", serving_size: "1 slice", calories: 285, protein_g: 12.0, carbs_g: 36.0, fat_g: 10.0, category: "meal" },
    { name: "Black Coffee", serving_size: "12 oz", calories: 5, protein_g: 0.3, carbs_g: 0, fat_g: 0, category: "drink" },
  ];

  function esc(v) {
    return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function getGoals(tbl) {
    const g = (tbl("diet_goals") || [])[0];
    return g || { id: 1, daily_calories: 2000, protein_g: 150, carbs_g: 200, fat_g: 65, water_goal_oz: 80, goal_mode: "maintain", diet_style: "balanced" };
  }

  function fmtDur(mins) {
    const m = Math.max(0, Math.floor(Number(mins || 0)));
    return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
  }

  function bar(val, target, col, lbl, unit) {
    const v = Math.max(0, Number(val || 0));
    const t = Math.max(1, Number(target || 1));
    const pct = Math.min(100, (v / t) * 100).toFixed(0);
    return `<div>
      <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:2px"><strong>${esc(lbl)}</strong><span class="m-muted">${Math.round(v)}/${Math.round(t)}${unit}</span></div>
      <div class="m-progress" style="height:6px"><span style="width:${pct}%;background:${col}"></span></div>
    </div>`;
  }

  function render({ tbl, state }) {
    const dStr = _st.date || todayISO();
    const g = getGoals(tbl);
    const entries = tbl("diet_entries").filter((e) => String(e.date || "").slice(0, 10) === dStr);
    const foods = tbl("diet_foods");
    const fasts = tbl("diet_fasts");
    const activeFast = fasts.find((f) => f.status === "active");
    const burned = tbl("wellness_workouts").filter((w) => String(w.date || "").slice(0, 10) === dStr).reduce((s, w) => s + Number(w.calories || 0), 0);

    const tot = entries.reduce((acc, e) => ({
      cal: acc.cal + Number(e.calories || 0),
      p: acc.p + Number(e.protein_g || 0),
      c: acc.c + Number(e.carbs_g || 0),
      f: acc.f + Number(e.fat_g || 0),
      w: acc.w + Number(e.water_oz || 0),
    }), { cal: 0, p: 0, c: 0, f: 0, w: 0 });
    const rem = Math.round(Number(g.daily_calories || 2000) - tot.cal + burned);
    const calPct = Math.min(100, (tot.cal / Math.max(1, Number(g.daily_calories || 2000))) * 100);

    const tabs = `<div class="m-chip-bar" style="padding:0 0 8px;flex-wrap:wrap">
      ${[["today", "📅 Today"], ["foods", "🍳 Foods"], ["fast", activeFast ? "⏱ Fast ●" : "⏱ Fast"], ["goals", "🎯 Goals"]].map(([k, l]) => `<button type="button" class="m-chip ${_st.tab === k ? "active" : ""}" data-mdiet-tab="${k}">${l}</button>`).join("")}
    </div>`;

    let body = "";
    if (_st.tab === "foods") {
      const q = (_st.q || "").toLowerCase();
      const customHits = foods.filter((f) => !q || `${f.name} ${f.brand || ""}`.toLowerCase().includes(q));
      const stapHits = STAPLES.filter((f) => !q || f.name.toLowerCase().includes(q));
      body = `
        <div class="m-card" style="gap:8px">
          <div style="display:flex;gap:8px">
            <input class="m-input" type="search" id="mdiet-food-q" placeholder="Search foods…" value="${esc(_st.q)}" style="flex:1" />
            <button type="button" class="m-btn primary sm" id="mdiet-btn-new-food">+ New</button>
          </div>
          ${customHits.length ? `<div class="m-an-subhdr">My Saved Foods (${customHits.length})</div>${customHits.map((f) => `
            <div class="m-row">
              <div class="m-row-main"><div class="m-row-title">${esc(f.name)}</div><div class="m-row-sub">${esc(f.serving_size || "1 srv")} • ${Math.round(f.calories || 0)} kcal • P${Math.round(f.protein_g || 0)}/C${Math.round(f.carbs_g || 0)}/F${Math.round(f.fat_g || 0)}</div></div>
              <button type="button" class="m-btn primary sm" style="min-height:30px;padding:2px 10px" data-mdiet-log-food="${esc(f.id)}">+</button>
            </div>`).join("")}` : ""}
          <div class="m-an-subhdr">Offline Staples (${stapHits.length})</div>
          ${stapHits.map((f) => {
            const idx = STAPLES.indexOf(f);
            return `<div class="m-row">
              <div class="m-row-main"><div class="m-row-title">${esc(f.name)}</div><div class="m-row-sub">${esc(f.serving_size)} • ${f.calories} kcal • P${Math.round(f.protein_g)}/C${Math.round(f.carbs_g)}/F${Math.round(f.fat_g)}</div></div>
              <button type="button" class="m-btn sm" style="min-height:30px;padding:2px 10px" data-mdiet-log-staple="${idx}">+ Log</button>
            </div>`;
          }).join("")}
        </div>`;
    } else if (_st.tab === "fast") {
      let elMins = 0, pct = 0, remMins = 0;
      if (activeFast) {
        elMins = Math.max(0, Math.floor((Date.now() - new Date(activeFast.start_at).getTime()) / 60000));
        const tgt = Math.max(60, Number(activeFast.target_hours || 16) * 60);
        remMins = Math.max(0, tgt - elMins);
        pct = Math.min(100, (elMins / tgt) * 100);
      }
      body = `
        <div class="m-card" style="gap:8px;border-left:4px solid ${activeFast ? "#f59e0b" : "var(--border)"}">
          <div class="m-card-title"><span>⏱ Intermittent Fasting</span>${activeFast ? `<span class="m-pill amber">${Math.round(pct)}%</span>` : ""}</div>
          ${activeFast ? `
            <div class="m-hero-val" style="font-size:28px">${fmtDur(elMins)}</div>
            <div class="m-muted" style="font-size:12px">Goal ${activeFast.target_hours}h • Remaining ${fmtDur(remMins)}</div>
            <div class="m-progress"><span style="width:${pct.toFixed(1)}%;background:#f59e0b"></span></div>
            <div class="m-btn-row">
              <button type="button" class="m-btn primary sm" data-mdiet-stop-fast="${esc(activeFast.id)}|completed">✓ Complete</button>
              <button type="button" class="m-btn sm" data-mdiet-stop-fast="${esc(activeFast.id)}|cancelled">Cancel</button>
            </div>` : `
            <div class="m-btn-row" style="flex-wrap:wrap">
              ${[["16:8", 16], ["18:6", 18], ["20:4", 20], ["OMAD", 23]].map(([l, h]) => `<button type="button" class="m-btn primary sm" data-mdiet-start-fast="${h}|${l}">▶ ${l}</button>`).join("")}
            </div>`}
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>History</span></div>
          ${fasts.filter((f) => f.status !== "active").slice(0, 12).map((f) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(f.fast_type || `${f.target_hours}h`)}</div><div class="m-row-sub">${esc((f.start_at || "").replace("T", " "))}</div></div><span class="m-pill ${f.status === "completed" ? "green" : "neutral"}">${esc(f.status)}</span></div>`).join("") || `<div class="m-muted" style="font-size:12px">No fasts completed yet.</div>`}
        </div>`;
    } else if (_st.tab === "goals") {
      body = `
        <div class="m-card">
          <div class="m-card-title"><span>🎯 Daily Nutrition Goals</span></div>
          <form id="mdiet-goals-form" style="display:flex;flex-direction:column;gap:9px">
            <div class="m-grid-2">
              <div class="m-field"><label>Daily Calories</label><input class="m-input" type="number" name="daily_calories" value="${esc(g.daily_calories)}" /></div>
              <div class="m-field"><label>Water (oz)</label><input class="m-input" type="number" name="water_goal_oz" value="${esc(g.water_goal_oz)}" /></div>
            </div>
            <div class="m-grid-3">
              <div class="m-field"><label>Protein (g)</label><input class="m-input" type="number" name="protein_g" value="${esc(g.protein_g)}" /></div>
              <div class="m-field"><label>Carbs (g)</label><input class="m-input" type="number" name="carbs_g" value="${esc(g.carbs_g)}" /></div>
              <div class="m-field"><label>Fat (g)</label><input class="m-input" type="number" name="fat_g" value="${esc(g.fat_g)}" /></div>
            </div>
            <button type="submit" class="m-btn primary sm">Save Goals ✓</button>
          </form>
        </div>`;
    } else {
      body = `
        <div class="m-card m-card-hero" style="border-left:4px solid ${rem < 0 ? "#ef4444" : "var(--green)"}">
          <div class="m-card-title">
            <span>🥗 ${esc(dStr)}</span>
            <input type="date" id="mdiet-date" value="${esc(dStr)}" style="background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:2px 6px;font-size:12px" />
          </div>
          <div style="display:flex;justify-content:space-between;align-items:baseline">
            <div class="m-hero-val" style="font-size:28px;color:${rem < 0 ? "#ef4444" : "var(--green)"}">${rem} kcal left</div>
            <span class="m-muted" style="font-size:11.5px">${Math.round(tot.cal)} / ${Math.round(g.daily_calories)}${burned ? ` (+${Math.round(burned)})` : ""}</span>
          </div>
          <div class="m-progress"><span style="width:${calPct.toFixed(1)}%;background:${rem < 0 ? "#ef4444" : "var(--green)"}"></span></div>
          <div class="m-grid-3" style="margin-top:8px">
            ${bar(tot.p, g.protein_g, "#3b82f6", "P", "g")}
            ${bar(tot.c, g.carbs_g, "#f59e0b", "C", "g")}
            ${bar(tot.f, g.fat_g, "#ec4899", "F", "g")}
          </div>
          <div style="margin-top:8px">${bar(tot.w, g.water_goal_oz, "#06b6d4", "Water", " oz")}</div>
          <div class="m-chip-bar" style="padding:6px 0 0;flex-wrap:wrap">
            <button type="button" class="m-chip" data-mdiet-water="8">+8oz</button>
            <button type="button" class="m-chip" data-mdiet-water="16">+16oz</button>
            <button type="button" class="m-chip" id="mdiet-btn-copy-yest">⧉ Copy Yest.</button>
            <button type="button" class="m-chip active" data-mdiet-add-meal="breakfast">+ Log Food</button>
          </div>
        </div>
        ${MEALS.map(([mk, ml]) => {
          const items = entries.filter((e) => (e.meal_type || "snack") === mk);
          const mkCal = Math.round(items.reduce((s, e) => s + Number(e.calories || 0), 0));
          return `<div class="m-card" style="gap:6px">
            <div class="m-card-title"><span>${ml} <span class="m-muted" style="font-size:11.5px">(${mkCal} kcal)</span></span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-mdiet-add-meal="${mk}">+ Add</button></div>
            ${items.length ? items.map((e) => `<div class="m-row">
              <div class="m-row-main"><div class="m-row-title">${esc(e.name)}</div><div class="m-row-sub">P${Math.round(e.protein_g || 0)} / C${Math.round(e.carbs_g || 0)} / F${Math.round(e.fat_g || 0)}${e.water_oz ? ` • ${e.water_oz}oz` : ""}</div></div>
              <div style="display:flex;align-items:center;gap:6px"><strong>${Math.round(e.calories || 0)}</strong><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-mdiet-del-entry="${esc(e.id)}">×</button></div>
            </div>`).join("") : `<div class="m-muted" style="font-size:12px">Nothing logged.</div>`}
          </div>`;
        }).join("")}`;
    }
    return `${tabs}${body}`;
  }

  function openLogSheet(mealType, preset, ctx) {
    const { openSheet, closeSheet, ensureTable, nextId, commitLocalEdit } = ctx;
    const p = preset || {};
    const dStr = _st.date || todayISO();
    openSheet(`
      <h3>🥗 Log Food / Meal</h3>
      <form id="mdiet-entry-form" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-grid-2">
          <div class="m-field"><label>Meal</label><select class="m-select" name="meal_type">${MEALS.map(([k, l]) => `<option value="${k}" ${mealType === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
          <div class="m-field"><label>Date</label><input class="m-input" type="date" name="date" value="${esc(dStr)}" /></div>
        </div>
        <div class="m-field"><label>Name *</label><input class="m-input" name="name" required value="${esc(p.name || "")}" placeholder="e.g. Chicken Rice Bowl" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Calories</label><input class="m-input" type="number" name="calories" value="${esc(p.calories ?? 0)}" /></div>
          <div class="m-field"><label>Water (oz)</label><input class="m-input" type="number" name="water_oz" value="${esc(p.water_oz ?? 0)}" /></div>
        </div>
        <div class="m-grid-3">
          <div class="m-field"><label>Protein (g)</label><input class="m-input" type="number" step="0.1" name="protein_g" value="${esc(p.protein_g ?? 0)}" /></div>
          <div class="m-field"><label>Carbs (g)</label><input class="m-input" type="number" step="0.1" name="carbs_g" value="${esc(p.carbs_g ?? 0)}" /></div>
          <div class="m-field"><label>Fat (g)</label><input class="m-input" type="number" step="0.1" name="fat_g" value="${esc(p.fat_g ?? 0)}" /></div>
        </div>
        <div class="m-btn-row"><button type="button" class="m-btn" id="mdiet-ef-cancel">Cancel</button><button type="submit" class="m-btn primary">Log ✓</button></div>
      </form>`);
    document.getElementById("mdiet-ef-cancel").onclick = closeSheet;
    document.getElementById("mdiet-entry-form").onsubmit = (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const arr = ensureTable("diet_entries");
      arr.push({
        id: nextId(arr), date: f.date.value || dStr, time: new Date().toTimeString().slice(0, 5),
        meal_type: f.meal_type.value || "snack", name: f.name.value.trim(), servings: 1, serving_unit: p.serving_size || "serving",
        calories: Number(f.calories.value || 0), protein_g: Number(f.protein_g.value || 0),
        carbs_g: Number(f.carbs_g.value || 0), fat_g: Number(f.fat_g.value || 0),
        water_oz: Number(f.water_oz.value || 0), fiber_g: 0, sugar_g: 0, sodium_mg: 0,
      });
      closeSheet();
      commitLocalEdit("Food logged ✓");
    };
  }

  function handleClick(target, ctx) {
    const { ensureTable, nextId, commitLocalEdit, toast, render: repaint } = ctx;
    const tb = target.closest("[data-mdiet-tab]");
    if (tb) { _st.tab = tb.dataset.mdietTab; repaint(); return true; }
    const wt = target.closest("[data-mdiet-water]");
    if (wt) {
      const oz = Number(wt.dataset.mdietWater);
      const arr = ensureTable("diet_entries");
      arr.push({ id: nextId(arr), date: _st.date || todayISO(), time: new Date().toTimeString().slice(0, 5), meal_type: "drink", name: "Water", servings: 1, serving_unit: `${oz} oz`, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, water_oz: oz });
      commitLocalEdit(`+${oz} oz water 💧`);
      return true;
    }
    if (target.closest("#mdiet-btn-copy-yest")) {
      const dStr = _st.date || todayISO();
      const d = new Date(`${dStr}T12:00:00`); d.setDate(d.getDate() - 1);
      const prev = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const arr = ensureTable("diet_entries");
      const src = arr.filter((e) => String(e.date || "").slice(0, 10) === prev);
      src.forEach((e) => arr.push({ ...e, id: nextId(arr), date: dStr }));
      if (src.length) commitLocalEdit(`Copied ${src.length} meal(s) ✓`);
      else toast("No meals logged yesterday.");
      return true;
    }
    const am = target.closest("[data-mdiet-add-meal]");
    if (am) { openLogSheet(am.dataset.mdietAddMeal, null, ctx); return true; }
    const de = target.closest("[data-mdiet-del-entry]");
    if (de) {
      const arr = ensureTable("diet_entries");
      const idx = arr.findIndex((x) => String(x.id) === String(de.dataset.mdietDelEntry));
      if (idx >= 0) { arr.splice(idx, 1); commitLocalEdit("Entry deleted."); }
      return true;
    }
    const lf = target.closest("[data-mdiet-log-food]");
    if (lf) {
      const f = ensureTable("diet_foods").find((x) => String(x.id) === String(lf.dataset.mdietLogFood));
      if (f) openLogSheet("lunch", f, ctx);
      return true;
    }
    const ls = target.closest("[data-mdiet-log-staple]");
    if (ls) {
      const f = STAPLES[Number(ls.dataset.mdietLogStaple)];
      if (f) openLogSheet("lunch", f, ctx);
      return true;
    }
    if (target.closest("#mdiet-btn-new-food")) {
      ctx.openSheet(`<h3>🍳 Add Custom Food</h3>
        <form id="mdiet-new-food-form" style="display:flex;flex-direction:column;gap:8px">
          <div class="m-field"><label>Name *</label><input class="m-input" name="name" required /></div>
          <div class="m-grid-2"><div class="m-field"><label>Serving Size</label><input class="m-input" name="serving_size" value="1 serving" /></div><div class="m-field"><label>Calories</label><input class="m-input" type="number" name="calories" value="0" /></div></div>
          <div class="m-grid-3"><div class="m-field"><label>P (g)</label><input class="m-input" type="number" step="0.1" name="protein_g" value="0" /></div><div class="m-field"><label>C (g)</label><input class="m-input" type="number" step="0.1" name="carbs_g" value="0" /></div><div class="m-field"><label>F (g)</label><input class="m-input" type="number" step="0.1" name="fat_g" value="0" /></div></div>
          <button type="submit" class="m-btn primary">Save Food</button>
        </form>`);
      document.getElementById("mdiet-new-food-form").onsubmit = (ev) => {
        ev.preventDefault();
        const f = ev.target;
        const arr = ensureTable("diet_foods");
        arr.push({ id: nextId(arr), name: f.name.value.trim(), serving_size: f.serving_size.value.trim() || "1 serving", calories: Number(f.calories.value || 0), protein_g: Number(f.protein_g.value || 0), carbs_g: Number(f.carbs_g.value || 0), fat_g: Number(f.fat_g.value || 0), category: "other", is_favorite: 0, use_count: 0 });
        ctx.closeSheet();
        commitLocalEdit("Food saved ✓");
      };
      return true;
    }
    const sf = target.closest("[data-mdiet-start-fast]");
    if (sf) {
      const [h, l] = sf.dataset.mdietStartFast.split("|");
      const arr = ensureTable("diet_fasts");
      arr.forEach((f) => { if (f.status === "active") { f.status = "cancelled"; f.end_at = new Date().toISOString().slice(0, 16); } });
      arr.push({ id: nextId(arr), start_at: new Date().toISOString().slice(0, 16), end_at: "", target_hours: Number(h), fast_type: l, status: "active" });
      commitLocalEdit(`Started ${l} fast ⏱`);
      return true;
    }
    const stp = target.closest("[data-mdiet-stop-fast]");
    if (stp) {
      const [fid, st] = stp.dataset.mdietStopFast.split("|");
      const hit = ensureTable("diet_fasts").find((x) => String(x.id) === String(fid));
      if (hit) { hit.status = st; hit.end_at = new Date().toISOString().slice(0, 16); commitLocalEdit(st === "completed" ? "Fast completed 🎉" : "Fast cancelled."); }
      return true;
    }
    return false;
  }

  function handleChange(target, ctx) {
    if (target.id === "mdiet-date") { _st.date = target.value; ctx.render(); return true; }
    if (target.id === "mdiet-food-q") { _st.q = target.value; ctx.render(); return true; }
    return false;
  }

  function handleSubmit(form, ctx) {
    if (form.id !== "mdiet-goals-form") return false;
    const arr = ctx.ensureTable("diet_goals");
    const rec = {
      id: 1,
      daily_calories: Number(form.daily_calories.value || 2000),
      protein_g: Number(form.protein_g.value || 150),
      carbs_g: Number(form.carbs_g.value || 200),
      fat_g: Number(form.fat_g.value || 65),
      water_goal_oz: Number(form.water_goal_oz.value || 80),
      goal_mode: "maintain",
      diet_style: "balanced",
    };
    if (arr.length) Object.assign(arr[0], rec);
    else arr.push(rec);
    ctx.commitLocalEdit("Diet goals saved ✓");
    return true;
  }

  function renderCheckinSummary(tbl, td) {
    const g = getGoals(tbl);
    const items = tbl("diet_entries").filter((e) => String(e.date || "").slice(0, 10) === td);
    const cal = Math.round(items.reduce((s, e) => s + Number(e.calories || 0), 0));
    const p = Math.round(items.reduce((s, e) => s + Number(e.protein_g || 0), 0));
    return `<div class="m-card m-ci-sec" style="border-left:4px solid #10b981;padding:10px 12px">
      <div class="m-card-title"><span>🥗 Diet Today</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-jump-more="diet_tracker">Open ›</button></div>
      <div style="font-size:12.5px"><strong>${cal}</strong> / ${Math.round(g.daily_calories || 2000)} kcal • P ${p}g • ${items.length} entr${items.length === 1 ? "y" : "ies"}</div>
    </div>`;
  }

  return { render, handleClick, handleChange, handleSubmit, renderCheckinSummary };
})();
