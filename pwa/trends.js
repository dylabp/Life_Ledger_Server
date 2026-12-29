/* LifeLedger — Trends (shared by desktop and the mobile PWA). Pure math + a small self-contained renderer.
 * window.LL_TRENDS:
 *   CATALOG, WINDOWS, compute(metricId, tables, windowDays, todayIso) -> result, defaultConfig(modulesOn),
 *   mount(root, ctx)   ctx = { getTables(), modulesOn():Set, mode():string, loadConfig():obj|null, saveConfig(obj), todayIso():string }
 * A trend card is { metric, window (days, 0 = all time), chart: "line"|"bar"|"number" }. Disabled modules never appear (their data is untouched). */
(function (root) {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const day = (d) => String(d || "").slice(0, 10);
  const ms = (iso) => Date.parse(iso + "T00:00:00");
  function addDays(iso, n) { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }

  // module = the settings section / feature that must be ON. "money" is always on.
  // agg: "sum" (totals per day) or "avg" (average of the days that have a value). good: which direction is "better" (or null).
  const CATALOG = [
    { id: "spend", module: "money", icon: "🛒", label: "Spending", unit: "$", agg: "sum", good: "down", what: "Money going out (transfers excluded).", rows: (t) => (t.transactions || []).filter((x) => String(x.type || "expense").toLowerCase() === "expense" && !Number(x.is_transfer || 0)).map((x) => [day(x.date), Math.abs(num(x.amount) || 0)]) },
    { id: "income", module: "money", icon: "💵", label: "Income", unit: "$", agg: "sum", good: "up", what: "Money coming in (transfers excluded).", rows: (t) => (t.transactions || []).filter((x) => String(x.type || "").toLowerCase() === "income" && !Number(x.is_transfer || 0)).map((x) => [day(x.date), Math.abs(num(x.amount) || 0)]) },
    { id: "steps", module: "wellness", icon: "👣", label: "Steps", unit: "", agg: "avg", good: "up", what: "Average steps per day.", rows: (t) => (t.wellness_daily || []).map((x) => [day(x.date), num(x.steps)]) },
    { id: "sleep", module: "wellness", icon: "😴", label: "Sleep", unit: "h", agg: "avg", good: "up", what: "Average hours slept.", rows: (t) => (t.wellness_daily || []).map((x) => [day(x.date), num(x.sleep_hours)]) },
    { id: "weight", module: "wellness", icon: "⚖️", label: "Weight", unit: "lb", agg: "avg", good: null, what: "Average weigh-in.", rows: (t) => (t.wellness_daily || []).map((x) => [day(x.date), num(x.weight_lbs)]) },
    { id: "water", module: "wellness", icon: "💧", label: "Water", unit: "oz", agg: "avg", good: "up", what: "Average water per day.", rows: (t) => (t.wellness_daily || []).map((x) => [day(x.date), num(x.water_oz)]) },
    { id: "mood", module: "wellness", icon: "🙂", label: "Mood", unit: "/5", agg: "avg", good: "up", what: "Average mood rating.", rows: (t) => (t.wellness_daily || []).map((x) => [day(x.date), num(x.mood)]) },
    { id: "energy", module: "wellness", icon: "⚡", label: "Energy", unit: "/5", agg: "avg", good: "up", what: "Average energy rating.", rows: (t) => (t.wellness_daily || []).map((x) => [day(x.date), num(x.energy)]) },
    { id: "workout_min", module: "wellness", icon: "💪", label: "Workout minutes", unit: "min", agg: "sum", good: "up", what: "Total minutes of logged workouts.", rows: (t) => (t.wellness_workouts || []).map((x) => [day(x.date), num(x.duration_mins)]) },
    { id: "effort", module: "wellness", icon: "🔥", label: "Workout effort", unit: "/10", agg: "avg", good: null, what: "Average effort rating of your workouts.", rows: (t) => (t.wellness_workouts || []).map((x) => [day(x.date), num(x.effort)]) },
    { id: "run_miles", module: "running", icon: "🏃", label: "Running miles", unit: "mi", agg: "sum", good: "up", what: "Total miles run.", rows: (t) => (t.runs || []).map((x) => [day(x.date), num(x.distance_mi)]) },
    { id: "dg_vs_par", module: "disc_golf", icon: "🥏", label: "Disc golf score", unit: "vs par", agg: "avg", good: "down", what: "Your average score compared to par (lower is better).", rows: (t) => (t.dg_rounds || []).map((x) => [day(x.date), num(x.vs_par)]) },
    { id: "grade_avg", module: "school", icon: "🎓", label: "Grades", unit: "%", agg: "avg", good: "up", what: "Average grade across graded work.", rows: (t) => (t.grades || []).map((x) => [day(x.date), num(x.out_of) ? Math.round((num(x.score) / num(x.out_of)) * 1000) / 10 : null]) },
    { id: "net_worth", module: "money", icon: "🏦", label: "Net worth (estimated)", unit: "$", agg: "avg", good: "up", what: "Estimated from your account balances and history.", rows: (t) => (t.net_worth || []).map((x) => [day(x.date), num(x.value)]) },
    { id: "study_min", module: "school", icon: "📚", label: "Study time", unit: "min", agg: "sum", good: "up", what: "Total minutes studied.", rows: (t) => (t.school_study_sessions || []).map((x) => [day(x.date), num(x.minutes)]) },
  ];
  const WINDOWS = [[7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "1 year"], [0, "All time"]];
  const byId = (id) => CATALOG.find((m) => m.id === id);

  function dayMap(m, tables) {
    const map = new Map();
    m.rows(tables).forEach(([d, v]) => {
      if (!d || v === null) return;
      const cur = map.get(d) || { sum: 0, n: 0 };
      cur.sum += v; cur.n += 1; map.set(d, cur);
    });
    const out = new Map();
    map.forEach((o, d) => out.set(d, m.agg === "sum" ? o.sum : o.sum / o.n));
    return out;
  }
  function aggregate(m, dm, fromIso, toIso) {
    let s = 0, n = 0;
    dm.forEach((v, d) => { if (d >= fromIso && d <= toIso) { s += v; n += 1; } });
    if (!n) return null;
    return m.agg === "sum" ? s : s / n;
  }
  // Chart points: daily for <=30 days, weekly buckets up to a year, monthly for all time.
  // Totals ("sum" metrics): a bucket with no rows after the first record really is 0 (a day with no spending), so it is
  // a zero, not a gap. Averages stay null when empty and the line bridges them (see linePath).
  function bucketPoints(m, dm, fromIso, toIso, win, firstIso) {
    const size = win && win <= 30 ? 1 : win === 0 ? 30 : 7;
    const pts = [];
    for (let s = fromIso; s <= toIso; s = addDays(s, size)) {
      const e = addDays(s, size - 1) > toIso ? toIso : addDays(s, size - 1);
      let sum = 0, n = 0;
      dm.forEach((v, d) => { if (d >= s && d <= e) { sum += v; n += 1; } });
      const quiet = m.agg === "sum" && firstIso && e >= firstIso ? 0 : null;
      pts.push({ date: s, value: n ? (m.agg === "sum" ? sum : sum / n) : quiet });
    }
    return pts;
  }
  // One continuous path through the buckets that have a value. Empty buckets are skipped, not treated as breaks,
  // so the line runs from one known value to the next instead of splitting into disconnected (often invisible) pieces.
  function linePath(points, x, y) {
    let d = "", started = false;
    points.forEach((p, i) => { if (p.value === null) return; d += `${started ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)} `; started = true; });
    return d;
  }
  function slopeDir(pts) {
    const p = pts.map((x, i) => ({ i, v: x.value })).filter((x) => x.v !== null);
    if (p.length < 3) return "flat";
    const n = p.length, mx = p.reduce((a, b) => a + b.i, 0) / n, my = p.reduce((a, b) => a + b.v, 0) / n;
    const den = p.reduce((a, b) => a + (b.i - mx) * (b.i - mx), 0);
    if (!den || !my) return "flat";
    const slope = p.reduce((a, b) => a + (b.i - mx) * (b.v - my), 0) / den;
    const rel = (slope * (p[p.length - 1].i - p[0].i)) / Math.abs(my);
    return rel >= 0.05 ? "up" : rel <= -0.05 ? "down" : "flat";
  }
  function compute(metricId, tables, win, todayIso) {
    const m = byId(metricId);
    if (!m) return null;
    const dm = dayMap(m, tables);
    let fromIso;
    if (win) fromIso = addDays(todayIso, -(win - 1));
    else { const ds = [...dm.keys()].sort(); fromIso = ds.length ? ds[0] : todayIso; }
    const value = aggregate(m, dm, fromIso, todayIso);
    let prev = null;
    if (win) prev = aggregate(m, dm, addDays(fromIso, -win), addDays(fromIso, -1));
    const delta = value !== null && prev !== null ? value - prev : null;
    const pct = delta !== null && prev ? (delta / Math.abs(prev)) * 100 : null;
    const firstIso = dm.size ? [...dm.keys()].sort()[0] : null;
    const points = bucketPoints(m, dm, fromIso, todayIso, win, firstIso);
    const prevPoints = win ? bucketPoints(m, dm, addDays(fromIso, -win), addDays(fromIso, -1), win, firstIso) : null;
    return { metric: m, value, prev, delta, pct, dir: slopeDir(points), points, prevPoints, count: [...dm.keys()].filter((d) => d >= fromIso && d <= todayIso).length };
  }

  function fmt(v, m) {
    if (v === null || v === undefined) return "—";
    const a = Math.abs(v);
    const s = m.unit === "$" ? "$" + a.toLocaleString("en-US", { maximumFractionDigits: a >= 100 ? 0 : 2 }) : (a >= 1000 ? Math.round(a).toLocaleString("en-US") : String(Math.round(a * 10) / 10)) + (m.unit ? " " + m.unit : "");
    return (v < 0 ? "-" : "") + s;
  }
  function spark(points, chart, w, h, color, prevPoints) {
    const vals = points.map((p) => p.value).filter((v) => v !== null);
    const pv = chart === "line" && prevPoints ? prevPoints.map((p) => p.value).filter((v) => v !== null) : [];
    if (vals.length < 2) return `<div style="height:${h}px;display:flex;align-items:center;font-size:12px;opacity:.6">Not enough data yet</div>`;
    const lo = Math.min(...vals, ...pv, chart === "bar" ? 0 : Infinity), hi = Math.max(...vals, ...pv), span = hi - lo || 1;
    const n = points.length, x = (i) => (n === 1 ? 0 : (i / (n - 1)) * (w - 4) + 2), y = (v) => h - 3 - ((v - lo) / span) * (h - 8);
    if (chart === "bar") {
      const bw = Math.max(2, (w - 4) / n - 2);
      return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none">${points.map((p, i) => p.value === null ? "" : `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${y(p.value).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, h - 3 - y(p.value)).toFixed(1)}" fill="${color}" opacity=".85" rx="1.5"/>`).join("")}</svg>`;
    }
    let prevLine = "";
    if (pv.length >= 2 && prevPoints) {
      const np = prevPoints.length;
      const pd = linePath(prevPoints, (i) => (np === 1 ? 0 : (i / (np - 1)) * (w - 4) + 2), y);
      prevLine = `<path d="${pd}" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.5" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`;
    }
    const d = linePath(points, x, y);
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>${prevLine}</svg>`;
  }
  function tone(r) {
    const g = r.metric.good;
    if (r.dir === "flat" || !g) return "var(--text-muted,#8a8f98)";
    return r.dir === g ? "var(--green,#00c805)" : "var(--red,#ff5000)";
  }
  const ARROW = { up: "↑", down: "↓", flat: "→" };
  const DIRTXT = { up: "trending up", down: "trending down", flat: "holding steady" };

  function cardHtml(spec, r, i, canEdit, adv, total) {
    const m = r.metric, color = tone(r);
    const deltaTxt = r.delta === null ? (spec.window ? "no earlier data to compare" : "") : `${r.delta >= 0 ? "+" : "-"}${fmt(Math.abs(r.delta), m)}${r.pct !== null ? ` (${r.pct >= 0 ? "+" : ""}${r.pct.toFixed(0)}%)` : ""} vs the period before`;
    return `<div class="ll-trend-card" style="border:1px solid var(--border-subtle,rgba(128,128,128,.25));border-radius:14px;padding:12px;background:var(--surface-2,rgba(128,128,128,.08))">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><div><div style="font-weight:700">${m.icon} ${esc(m.label)}</div><div style="font-size:11.5px;opacity:.65">${esc(m.what)}</div></div>
        ${canEdit ? `<div style="display:flex;gap:2px;flex-shrink:0">${i > 0 ? `<button type="button" data-tr-up="${i}" title="Move earlier" aria-label="Move earlier" style="background:none;border:none;color:inherit;opacity:.6;font-size:14px;cursor:pointer">▲</button>` : ""}${i < total - 1 ? `<button type="button" data-tr-down="${i}" title="Move later" aria-label="Move later" style="background:none;border:none;color:inherit;opacity:.6;font-size:14px;cursor:pointer">▼</button>` : ""}<button type="button" data-tr-remove="${i}" title="Remove" style="background:none;border:none;color:inherit;opacity:.6;font-size:16px;cursor:pointer">✕</button></div>` : ""}</div>
      <div style="display:flex;align-items:baseline;gap:8px;margin-top:6px"><span style="font-size:24px;font-weight:800">${esc(fmt(r.value, m))}</span><span style="font-size:12px;opacity:.7">${spec.window ? (m.agg === "sum" ? "total" : "average") : "all time"}</span></div>
      <div style="font-size:12.5px;color:${color};font-weight:600">${r.value === null ? "No data in this window yet" : `${ARROW[r.dir]} ${DIRTXT[r.dir]}`}</div>
      ${deltaTxt ? `<div style="font-size:11.5px;opacity:.75">${esc(deltaTxt)}</div>` : ""}
      ${spec.chart === "number" ? "" : `<div style="margin-top:8px">${spark(r.points, spec.chart, 300, 56, color, adv && spec.compare && spec.chart === "line" ? r.prevPoints : null)}</div>`}
      ${canEdit ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
        <select data-tr-win="${i}" style="font-size:12px">${(WINDOWS.some(([d]) => d === Number(spec.window)) ? WINDOWS : [...WINDOWS, [Number(spec.window), `${Number(spec.window)} days`]]).map(([d, l]) => `<option value="${d}" ${Number(spec.window) === d ? "selected" : ""}>${l}</option>`).join("")}</select>
        <select data-tr-chart="${i}" style="font-size:12px">${[["line", "Line"], ["bar", "Bars"], ["number", "Number"]].map(([k, l]) => `<option value="${k}" ${spec.chart === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        ${adv ? `<label style="font-size:12px;display:flex;align-items:center;gap:4px" title="Draws the period before this one as a dashed line (line charts only)"><input type="checkbox" data-tr-compare="${i}" ${spec.compare ? "checked" : ""}/> Compare</label>
        <label style="font-size:12px;display:flex;align-items:center;gap:4px" title="Type any number of days"><input type="number" min="2" max="1825" placeholder="days" data-tr-custom="${i}" style="width:62px;font-size:12px"/> custom</label>` : ""}
      </div>` : ""}
    </div>`;
  }

  function defaultConfig(modulesOn) {
    const on = (mod) => mod === "money" || (modulesOn && modulesOn.has(mod));
    const wanted = [["spend", 30], ["income", 30], ["steps", 30], ["sleep", 30], ["workout_min", 30], ["run_miles", 90], ["study_min", 30], ["mood", 30]];
    return { v: 1, cards: wanted.filter(([id]) => on(byId(id).module)).slice(0, 4).map(([metric, window]) => ({ metric, window, chart: "line" })) };
  }

  function mount(rootEl, ctx) {
    function load() {
      const c = ctx.loadConfig();
      if (c && Array.isArray(c.cards)) return c;
      return defaultConfig(ctx.modulesOn());
    }
    function draw() {
      const cfg = load(), tables = ctx.getTables(), on = ctx.modulesOn(), today = ctx.todayIso();
      const firstRun = !(ctx.loadConfig() && Array.isArray((ctx.loadConfig() || {}).cards));
      const adv = ["advanced", "analyst"].includes(String(ctx.mode ? ctx.mode() : "basic"));
      const allowed = CATALOG.filter((m) => m.module === "money" || on.has(m.module));
      const cards = cfg.cards.filter((c) => byId(c.metric) && allowed.some((m) => m.id === c.metric));
      const addable = allowed.filter((m) => !cards.some((c) => c.metric === m.id));
      rootEl.innerHTML = `<div style="max-width:1100px">
        <div style="font-size:13px;opacity:.8;margin-bottom:12px;max-width:70ch">See how things are changing over time, across the parts of LifeLedger you use. Pick what you want to watch and for how long. Arrows compare this period with the one right before it.</div>
        ${firstRun ? `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;padding:10px 12px;border:1px solid var(--border-subtle,rgba(128,128,128,.3));border-radius:12px"><span style="font-size:13px"><strong>Pick your trends.</strong> Here is a starter set based on what you have turned on. Use ✕ to remove one, ▲ ▼ to reorder, or “+ Add a trend” below.</span><button type="button" data-tr-keep style="font-size:12px">Keep this set</button></div>` : ""}
        ${cards.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px">${cards.map((c, i) => { const r = compute(c.metric, tables, Number(c.window), today); return cardHtml(c, r, i, true, adv, cards.length); }).join("")}</div>` : `<div style="padding:18px;border:1px dashed rgba(128,128,128,.4);border-radius:14px">Nothing to watch yet. Pick a trend below to get started.</div>`}
        <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          ${addable.length ? `<select data-tr-add-select style="font-size:13px"><option value="">+ Add a trend…</option>${addable.map((m) => `<option value="${m.id}">${m.icon} ${esc(m.label)}</option>`).join("")}</select>` : `<span style="font-size:12.5px;opacity:.7">You're watching everything available.</span>`}
          <button type="button" data-tr-reset style="font-size:12px;background:none;border:none;color:inherit;opacity:.65;text-decoration:underline;cursor:pointer">Reset to starter set</button>
        </div>
        ${adv ? `<div style="margin-top:14px;font-size:12px;opacity:.7">Advanced: turn on more modules in Settings to unlock more trends. Windows run 7 days to all time, or type any number of days. “Compare” draws the period before as a dashed line. “Number” hides the chart.</div>` : ""}
      </div>`;
      const save = (next) => { ctx.saveConfig(next); draw(); };
      const keep = rootEl.querySelector("[data-tr-keep]");
      if (keep) keep.onclick = () => save(load());
      const swap = (i, j) => { const n = load(); const a = cards[i], b = cards[j]; if (!a || !b) return; const ia = n.cards.findIndex((x) => x.metric === a.metric), ib = n.cards.findIndex((x) => x.metric === b.metric); if (ia < 0 || ib < 0) return; [n.cards[ia], n.cards[ib]] = [n.cards[ib], n.cards[ia]]; save(n); };
      rootEl.querySelectorAll("[data-tr-up]").forEach((b) => { b.onclick = () => swap(Number(b.dataset.trUp), Number(b.dataset.trUp) - 1); });
      rootEl.querySelectorAll("[data-tr-down]").forEach((b) => { b.onclick = () => swap(Number(b.dataset.trDown), Number(b.dataset.trDown) + 1); });
      rootEl.querySelectorAll("[data-tr-compare]").forEach((c) => { c.onchange = () => { const n = load(); const spec = cards[Number(c.dataset.trCompare)]; const t = n.cards.find((x) => x.metric === spec.metric); if (t) t.compare = c.checked; save(n); }; });
      rootEl.querySelectorAll("[data-tr-custom]").forEach((c) => { c.onchange = () => { const v = Math.round(Number(c.value)); if (!(v >= 2 && v <= 1825)) return; const n = load(); const spec = cards[Number(c.dataset.trCustom)]; const t = n.cards.find((x) => x.metric === spec.metric); if (t) t.window = v; save(n); }; });
      rootEl.querySelectorAll("[data-tr-remove]").forEach((b) => { b.onclick = () => { const n = load(); const spec = cards[Number(b.dataset.trRemove)]; n.cards = n.cards.filter((c) => c !== n.cards.find((x) => x.metric === spec.metric)); save(n); }; });
      rootEl.querySelectorAll("[data-tr-win]").forEach((s) => { s.onchange = () => { const n = load(); const spec = cards[Number(s.dataset.trWin)]; const t = n.cards.find((x) => x.metric === spec.metric); if (t) t.window = Number(s.value); save(n); }; });
      rootEl.querySelectorAll("[data-tr-chart]").forEach((s) => { s.onchange = () => { const n = load(); const spec = cards[Number(s.dataset.trChart)]; const t = n.cards.find((x) => x.metric === spec.metric); if (t) t.chart = s.value; save(n); }; });
      const add = rootEl.querySelector("[data-tr-add-select]");
      if (add) add.onchange = () => { if (!add.value) return; const n = load(); n.cards.push({ metric: add.value, window: 30, chart: "line" }); save(n); };
      const rs = rootEl.querySelector("[data-tr-reset]");
      if (rs) rs.onclick = () => save(defaultConfig(on));
    }
    draw();
  }

  root.LL_TRENDS = { CATALOG, WINDOWS, compute, defaultConfig, mount, spark, fmt, addDays };
})(typeof window !== "undefined" ? window : globalThis);
