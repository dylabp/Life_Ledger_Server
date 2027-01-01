/* Mobile PWA Work tab: Gig/Spark, Shifts, Jobs & Paystubs, Time Off.
 * Offline-first: reads/writes `state.snapshot.tables` (spark_entries, work_shifts, jobs, paystubs,
 * work_time_off) using the same column names as the desktop app, so everything round-trips through sync.
 * Calculations mirror backend/analytics.py (compute_spark_analytics / compute_paystub_analytics).
 */
(function () {
  "use strict";

  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round(n * 100) / 100;
  const sd = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${MON[+m[2] - 1]} ${+m[3]}` : String(iso || ""); };
  const yr = (iso) => String(iso || "").slice(0, 4);
  const t12 = (hhmm) => { const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})/); return m ? `${(+m[1]) % 12 || 12}:${m[2]} ${+m[1] >= 12 ? "PM" : "AM"}` : ""; };
  const PAGE = 25;
  const FREQ = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };

  // View state (module-local; survives re-renders, resets on reload)
  const lim = { gig: PAGE, up: PAGE, past: PAGE, stub: PAGE, off: PAGE };
  let gigYear = null, gigPlat = "all", payYear = null, payJob = "all";
  const resetLimits = () => { lim.gig = lim.up = lim.past = lim.stub = lim.off = PAGE; };

  function setSetting(ctx, k, v) {
    const arr = ctx.ensureTable("settings");
    const hit = arr.find((r) => r.key === k);
    if (hit) hit.value = String(v); else arr.push({ key: k, value: String(v) });
  }
  function secOff(ctx, sec) {
    return String(ctx.sFlag("disabled_sections", "")).split(",").map((x) => x.trim()).includes(sec);
  }
  function taxYear(ctx) { const n = parseInt(ctx.sFlag("tax_year", ""), 10); return Number.isFinite(n) && n > 2000 ? String(n) : String(new Date().getFullYear()); }
  function fnum(ctx, k, d) { const n = parseFloat(ctx.sFlag(k, String(d))); return Number.isFinite(n) ? n : d; }

  /* ===================== GIG / SPARK ===================== */
  function gigCfg(ctx) {
    return {
      mode: ctx.sFlag("mileage_rate_mode", "irs_2026_split"),
      custom: fnum(ctx, "mileage_rate_custom", 0.76),
      pct: fnum(ctx, "tax_savings_pct_spark", 22),
    };
  }
  function mileRate(c, dateStr) {
    if (c.mode === "custom") return Math.max(0, c.custom);
    const y = +String(dateStr).slice(0, 4), m = +String(dateStr).slice(5, 7);
    if (y === 2026) return m < 7 ? 0.725 : 0.76;
    return Math.max(0, c.custom);
  }
  function gigCalc(e, c) {
    const base = num(e.base_pay), tips = num(e.tips), inc = num(e.incentives);
    const gross = base + tips + inc;
    const miles = num(e.mileage), hrs = num(e.hours_worked);
    const exp = num(e.gas_expense) + num(e.other_expenses);
    const rate = mileRate(c, e.week_end || e.week_start);
    const ded = miles * rate;
    const netTax = Math.max(0, gross - ded);
    return {
      e, base, tips, inc, gross, miles, hrs, exp, rate, ded,
      net: gross - exp,
      effHr: hrs > 0 ? gross / hrs : 0,
      netHr: hrs > 0 ? (gross - exp) / hrs : 0,
      perMile: miles > 0 ? gross / miles : 0,
      tipPct: gross > 0 ? tips / gross * 100 : 0,
      setAside: netTax * (c.pct / 100),
    };
  }
  function gigSummary(rows) {
    const S = { n: rows.length, base: 0, tips: 0, inc: 0, gross: 0, miles: 0, hrs: 0, gas: 0, other: 0, ded: 0, aside: 0, trips: 0 };
    rows.forEach((r) => {
      S.base += r.base; S.tips += r.tips; S.inc += r.inc; S.gross += r.gross; S.miles += r.miles; S.hrs += r.hrs;
      S.gas += num(r.e.gas_expense); S.other += num(r.e.other_expenses); S.ded += r.ded; S.aside += r.setAside; S.trips += num(r.e.trips_count);
    });
    S.exp = S.gas + S.other;
    S.better = S.ded >= S.exp ? "mileage" : "actual";
    S.best = Math.max(S.ded, S.exp);
    S.profit = Math.max(0, S.gross - S.best);
    S.se = S.profit * 0.9235 * 0.153;
    S.avgHr = S.hrs > 0 ? S.gross / S.hrs : 0;
    S.netHr = S.hrs > 0 ? (S.gross - S.exp) / S.hrs : 0;
    S.perMile = S.miles > 0 ? S.gross / S.miles : 0;
    S.tipPct = S.gross > 0 ? S.tips / S.gross * 100 : 0;
    S.avgWk = S.n ? S.gross / S.n : 0;
    return S;
  }
  // Same rule as backend/analytics.py `_spark_odo_reminder`: shown Dec 24 - Jan 7, silent once recorded,
  // dismissed, or a real (non-demo) odometer log dated Dec 30 - Jan 2 exists. Re-arms next December.
  function odoReminder(ctx) {
    const t = new Date();
    const done = String(ctx.sFlag("spark_odo_reminder_done_year", "")).trim();
    const dismissed = String(ctx.sFlag("spark_odo_reminder_dismissed_year", "")).trim();
    const y = (t.getMonth() === 0 && t.getDate() <= 7) ? t.getFullYear() - 1 : t.getFullYear();
    const days = Math.round((new Date(y, 11, 31) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000);
    const lo = `${y}-12-30`, hi = `${y + 1}-01-02`;
    const logged = (ctx.tbl("vehicle_odometer_logs") || []).some((r) => !Number(r.is_demo || 0) && String(r.date || "").slice(0, 10) >= lo && String(r.date || "").slice(0, 10) <= hi);
    const isDone = done === String(y) || logged;
    const isDismissed = dismissed === String(y);
    const active = days >= -7 && days <= 7;
    return { year: y, days, isDone, isDismissed, active, urgent: !isDone && !isDismissed && days <= 11 };
  }
  function platInfo(ctx, id) {
    const hit = (ctx.getGigPlatforms() || []).find((p) => p.id === id);
    return hit || { id, emoji: id === "spark" ? "⚡" : "🚗", name: id === "spark" ? "Walmart Spark" : id };
  }

  // --- tiny SVG charts (same look as mobile/analytics.js) ---
  function lineChart(vals, labels, color) {
    const n = vals.length; if (n < 2) return "";
    const W = 340, H = 118, pl = 4, pr = 4, pt = 10, pb = 18, ph = H - pt - pb, pw = W - pl - pr;
    const max = Math.max(1, ...vals);
    const pts = vals.map((v, i) => [pl + i * pw / (n - 1), pt + (1 - v / max) * ph]);
    const line = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const area = `${pl},${pt + ph} ${line} ${pl + pw},${pt + ph}`;
    const last = pts[n - 1];
    return `<svg class="m-an-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend chart">
      <line x1="0" y1="${pt + ph}" x2="${W}" y2="${pt + ph}" stroke="var(--border-subtle)" stroke-width="1"></line>
      <polygon points="${area}" fill="${color}" opacity="0.12"></polygon>
      <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></polyline>
      <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.4" fill="${color}"></circle>
      <text x="${pl}" y="${H - 4}" font-size="10" fill="var(--text-muted)">${esc(labels[0])}</text>
      <text x="${W - pr}" y="${H - 4}" font-size="10" text-anchor="end" fill="var(--text-muted)">${esc(labels[n - 1])}</text>
    </svg>`;
  }
  function stackBars(a, b) {
    const n = a.length; if (n < 2) return "";
    const W = 340, H = 104, pt = 6, pb = 4, ph = H - pt - pb;
    const max = Math.max(1, ...a.map((v, i) => v + b[i]));
    const slot = W / n, bw = Math.max(3, Math.min(14, slot - 3));
    const bars = a.map((v, i) => {
      const ah = Math.round(v / max * ph), bh = Math.round(b[i] / max * ph);
      const x = i * slot + (slot - bw) / 2, y0 = pt + ph;
      return `<rect x="${x.toFixed(1)}" y="${y0 - ah}" width="${bw}" height="${ah}" rx="1.5" fill="var(--green)" opacity="0.9"></rect>` +
        `<rect x="${x.toFixed(1)}" y="${y0 - ah - bh}" width="${bw}" height="${bh}" rx="1.5" fill="var(--blue)" opacity="0.9"></rect>`;
    }).join("");
    return `<svg class="m-an-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Base and bonus versus tips">${bars}</svg>`;
  }

  function renderGig(ctx) {
    const { money } = ctx;
    const c = gigCfg(ctx);
    const all = ctx.tbl("spark_entries").slice().sort((a, b) => String(b.week_start || "").localeCompare(String(a.week_start || "")) || num(b.id) - num(a.id));
    const cur = taxYear(ctx);
    if (!gigYear) gigYear = cur;
    const years = [...new Set([cur, ...all.map((e) => yr(e.week_end || e.week_start)).filter((y) => /^\d{4}$/.test(y))])].sort().reverse();
    if (gigYear !== "all" && !years.includes(gigYear)) gigYear = cur;
    const used = [...new Set(all.map((e) => String(e.platform || "spark")))];
    if (gigPlat !== "all" && !used.includes(gigPlat)) gigPlat = "all";
    const pick = all.filter((e) => (gigPlat === "all" || String(e.platform || "spark") === gigPlat) && (gigYear === "all" || yr(e.week_end || e.week_start) === gigYear));
    const rows = pick.map((e) => gigCalc(e, c));
    const S = gigSummary(rows);
    const yLbl = gigYear === "all" ? "All time" : gigYear;
    const odo = odoReminder(ctx);

    const odoHtml = odo.active && !odo.isDismissed ? `<div class="m-card" style="border-left:4px solid ${odo.isDone ? "var(--green)" : odo.urgent ? "var(--amber)" : "var(--blue)"}">
        <div class="m-row-title">${odo.isDone ? `✅ Dec 31, ${odo.year} odometer photo recorded` : `📸 Record your odometer on Dec 31, ${odo.year}`}${!odo.isDone && odo.days === 0 ? ` <span class="m-pill amber">Due today</span>` : !odo.isDone && odo.days < 0 ? ` <span class="m-pill red">${Math.abs(odo.days)}d overdue</span>` : ""}</div>
        <div class="m-row-sub">${odo.isDone ? "Tax mileage proof is done for the year. This re-arms next December." : "Take a timestamped photo of your car's odometer on December 31 as IRS mileage proof."}</div>
        <div style="margin-top:8px"><button type="button" class="m-btn sm ${odo.isDone ? "" : "primary"}" data-mw-odo="${odo.isDone ? "" : odo.year}">${odo.isDone ? "Undo" : `✓ Mark recorded (${odo.year})`}</button>${odo.isDone ? "" : ` <button type="button" class="m-btn sm" data-mw-odo-dismiss="${odo.year}">Dismiss for ${odo.year}</button>`}</div>
      </div>` : "";

    const chips = `<div class="m-chip-row" style="margin-bottom:8px">${years.map((y) => `<button type="button" class="m-chip ${gigYear === y ? "active" : ""}" data-mw-gyear="${y}">${y}</button>`).join("")}<button type="button" class="m-chip ${gigYear === "all" ? "active" : ""}" data-mw-gyear="all">All</button></div>` +
      (used.length > 1 ? `<div class="m-chip-row" style="margin-bottom:8px"><button type="button" class="m-chip ${gigPlat === "all" ? "active" : ""}" data-mw-gplat="all">All apps</button>${used.map((id) => { const p = platInfo(ctx, id); return `<button type="button" class="m-chip ${gigPlat === id ? "active" : ""}" data-mw-gplat="${esc(id)}">${esc(p.emoji || "🚗")} ${esc(p.name)}</button>`; }).join("")}</div>` : "");

    const kpis = `<div class="m-work-kpis">
      <div class="m-work-kpi"><span>${esc(yLbl)} gross pay</span><strong class="m-pos">${money(S.gross)}</strong><em>Base ${money(S.base + S.inc)} • Tips ${money(S.tips)} (${S.tipPct.toFixed(0)}%)</em></div>
      <div class="m-work-kpi"><span>Miles logged</span><strong>${S.miles.toLocaleString("en-US", { maximumFractionDigits: 1 })} mi</strong><em>Mileage deduction ${money(S.ded)}</em></div>
      <div class="m-work-kpi"><span>Effective rate</span><strong>${money(S.avgHr)}/hr</strong><em>After gas ${money(S.netHr)}/hr • ${money(S.perMile)}/mi</em></div>
      <div class="m-work-kpi"><span>Net taxable profit</span><strong>${money(S.profit)}</strong><em>Est. SE tax ${money(S.se)}</em></div>
    </div>`;

    const trend = rows.slice(0, 26).reverse();
    const showCharts = ctx.state.mode !== "basic" && trend.length >= 2;
    const charts = showCharts ? `<div class="m-card">
        <div class="m-card-title"><span>📈 Weekly gross</span><span class="m-pill neutral">${money(S.avgWk)} avg</span></div>
        ${lineChart(trend.map((r) => r.gross), trend.map((r) => sd(r.e.week_start)), "var(--green)")}
      </div>
      <div class="m-card">
        <div class="m-card-title"><span>Base + bonus vs tips</span></div>
        ${stackBars(trend.map((r) => r.base + r.inc), trend.map((r) => r.tips))}
        <div class="m-an-legend"><span><i style="background:var(--green)"></i>Base + bonus</span><span><i style="background:var(--blue)"></i>Tips</span></div>
      </div>` : "";

    const dedHtml = `<div class="m-card">
      <div class="m-card-title"><span>🧾 Tax deduction check</span><span class="m-pill ${S.better === "mileage" ? "green" : "blue"}">${S.better === "mileage" ? "Mileage is better" : "Actual expenses better"}</span></div>
      <div class="m-row"><span class="m-sec">Gas &amp; vehicle expenses</span><strong class="m-num">${money(S.exp)}</strong></div>
      <div class="m-row"><span class="m-sec">IRS standard mileage deduction</span><strong class="m-num m-pos">${money(S.ded)}</strong></div>
      <div class="m-row"><span class="m-sec">Suggested tax set-aside (${c.pct}%)</span><strong class="m-num">${money(S.aside)}</strong></div>
      <div class="m-row-sub">${S.n} ${S.n === 1 ? "entry" : "entries"}${S.hrs ? ` • ${S.hrs.toFixed(1)} h` : ""}${S.trips ? ` • ${S.trips} trips` : ""}. Full filing view: Tax Center.</div>
    </div>`;

    const shown = rows.slice(0, lim.gig);
    const list = shown.map((r) => {
      const e = r.e, p = platInfo(ctx, String(e.platform || "spark"));
      const daily = e.week_end && e.week_end === e.week_start;
      const range = daily ? sd(e.week_start) : `${sd(e.week_start)} – ${sd(e.week_end || e.week_start)}`;
      const bits = [r.miles ? `${r.miles.toFixed(0)} mi` : "", r.hrs ? `${r.hrs.toFixed(1)}h` : "", r.effHr ? `${money(r.effHr)}/hr` : ""].filter(Boolean).join(" • ");
      return `<div class="m-row m-work-row" data-mw-gig="${esc(e.id)}"><div class="m-row-main"><div class="m-row-title">${esc(p.emoji || "🚗")} ${esc(p.name)}${daily ? ` <span class="m-pill blue" style="font-size:9px;padding:1px 5px">Daily</span>` : ""}${e.synced_transaction_id ? ` <span class="m-pill neutral" style="font-size:9px;padding:1px 5px">Deposit</span>` : ""}</div><div class="m-row-sub">${esc(range)}${bits ? ` • ${esc(bits)}` : ""}</div></div><strong class="m-num m-pos">${money(r.gross)}</strong></div>`;
    }).join("");
    const left = rows.length - shown.length;
    const hist = `<div class="m-card">
      <div class="m-card-title"><span>Earnings history (${rows.length})</span></div>
      ${list || `<div class="m-muted" style="font-size:12.5px">No gig weeks yet${gigYear !== "all" || gigPlat !== "all" ? " for this filter" : ""}. Tap <strong>+ Log</strong> to add one, or <strong>Import CSV</strong> for a Stride export.</div>`}
      ${left > 0 ? `<button type="button" class="m-btn sm m-more-btn" data-mw-more="gig">Show more (${left} left)</button>` : ""}
    </div>`;

    const tools = `<div class="m-card"><div class="m-card-title"><span>🚗 Gig Work</span><div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="m-pill blue" style="border:none;cursor:pointer" id="btn-mw-add-spark">+ Log</button></div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="m-btn sm" data-open-imp="stride">⇪ Import CSV</button><button type="button" class="m-btn sm" data-more-sub="gig_work">⚙ Presets</button></div></div>`;
    return `${tools}${renderDepositCard(ctx)}${odoHtml}${chips}${kpis}${charts}${dedHtml}${hist}`;
  }

  function openGigSheet(ctx, opts) {
    opts = opts || {};
    const { money } = ctx;
    const ex = opts.id != null ? ctx.tbl("spark_entries").find((e) => String(e.id) === String(opts.id)) : null;
    const plats = ctx.getGigPlatforms() || [];
    const enabled = plats.filter((p) => p.enabled);
    let list = enabled.length ? enabled.slice() : plats.slice(0, 1);
    const want = ex ? String(ex.platform || "spark") : (opts.platform || (list[0] && list[0].id) || "spark");
    if (!list.some((p) => p.id === want)) list.push(platInfo(ctx, want));
    const adv = ctx.isAdv();
    const today = ctx.todayISO();
    const v = (x) => (x === 0 || x == null || x === "" ? "" : x);
    const fld = (label, name, val, attrs) => `<div class="m-field"><label>${label}</label><input class="m-input" name="${name}" value="${esc(val)}" ${attrs || ""} /></div>`;
    const nf = (label, name, val, step) => fld(label, name, v(val), `type="number" step="${step || "0.01"}" inputmode="decimal" min="0"`);
    let calcHtml = "";
    if (ex) {
      const r = gigCalc(ex, gigCfg(ctx));
      calcHtml = `<div class="m-card" style="margin:0 0 8px"><div class="m-row-sub" style="line-height:1.6">Gross <strong>${money(r.gross)}</strong> • Mileage deduction <strong>${money(r.ded)}</strong> (${money(r.rate)}/mi)<br>$/hr <strong>${money(r.effHr)}</strong> • $/mi <strong>${money(r.perMile)}</strong> • Tips <strong>${r.tipPct.toFixed(0)}%</strong> • Tax set-aside <strong>${money(r.setAside)}</strong></div></div>`;
    }
    ctx.openSheet(`<h3>${ex ? "Edit gig entry" : `${esc(platInfo(ctx, want).emoji || "🚗")} Log gig work`}</h3>
      ${calcHtml}
      <form id="mw-gig-f" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>App / platform</label><select class="m-select" name="platform">${list.map((p) => `<option value="${esc(p.id)}" ${p.id === want ? "selected" : ""}>${esc(p.emoji || "🚗")} ${esc(p.name)}</option>`).join("")}</select></div>
        <div class="m-grid-2">${fld("Start date", "week_start", ex ? ex.week_start || today : today, 'type="date" required')}${fld("End date", "week_end", ex ? ex.week_end || ex.week_start || today : today, 'type="date" required')}</div>
        <div class="m-grid-2">${nf("Base pay $", "base_pay", ex && ex.base_pay)}${nf("Tips $", "tips", ex && ex.tips)}</div>
        <div class="m-grid-2">${nf("Miles", "mileage", ex && ex.mileage, "0.1")}${nf("Hours", "hours_worked", ex && ex.hours_worked, "0.25")}</div>
        <details class="m-details-card" ${adv || (ex && (num(ex.incentives) || num(ex.gas_expense) || num(ex.other_expenses) || num(ex.trips_count) || ex.notes || ex.odometer_start != null)) ? "open" : ""}>
          <summary>More details <span class="m-muted">▾</span></summary>
          <div style="display:flex;flex-direction:column;gap:9px;margin-top:8px">
            <div class="m-grid-2">${nf("Bonus / incentives $", "incentives", ex && ex.incentives)}${nf("Trips / deliveries", "trips_count", ex && ex.trips_count, "1")}</div>
            <div class="m-grid-2">${nf("Gas $", "gas_expense", ex && ex.gas_expense)}${nf("Other expenses $", "other_expenses", ex && ex.other_expenses)}</div>
            <div class="m-grid-2">${nf("Odometer start", "odometer_start", ex && ex.odometer_start, "0.1")}${nf("Odometer end", "odometer_end", ex && ex.odometer_end, "0.1")}</div>
            <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" rows="2">${esc(ex ? ex.notes || "" : "")}</textarea></div>
          </div>
        </details>
        <div class="m-btn-row">
          ${ex ? `<button type="button" class="m-btn" id="mw-gig-del" style="color:var(--red)">Delete</button>` : `<button type="button" class="m-btn" id="mw-gig-cancel">Cancel</button>`}
          <button type="submit" class="m-btn primary">${ex ? "Save changes" : "Save entry"}</button>
        </div>
      </form>`, { skipAutoMode: true });
    const form = document.getElementById("mw-gig-f");
    const cx = document.getElementById("mw-gig-cancel"); if (cx) cx.onclick = ctx.closeSheet;
    const del = document.getElementById("mw-gig-del");
    if (del) del.onclick = async () => {
      if (!confirm("Delete this gig entry?")) return;
      ctx.state.snapshot.tables.spark_entries = ctx.tbl("spark_entries").filter((e) => String(e.id) !== String(ex.id));
      ctx.closeSheet();
      await ctx.commitLocalEdit("Gig entry deleted");
    };
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const g = (n) => form.elements[n].value;
      if (g("week_end") < g("week_start")) { ctx.toast("End date can't be before the start date.", true); return; }
      const od = (n) => (g(n) === "" ? null : num(g(n)));
      const data = {
        platform: g("platform") || "spark", week_start: g("week_start"), week_end: g("week_end") || g("week_start"),
        base_pay: num(g("base_pay")), tips: num(g("tips")), incentives: num(g("incentives")),
        mileage: num(g("mileage")), hours_worked: num(g("hours_worked")), trips_count: Math.round(num(g("trips_count"))),
        gas_expense: num(g("gas_expense")), other_expenses: num(g("other_expenses")),
        odometer_start: od("odometer_start"), odometer_end: od("odometer_end"), notes: g("notes").trim(),
      };
      if (ex) Object.assign(ex, data);
      else { const arr = ctx.ensureTable("spark_entries"); arr.push({ id: ctx.nextId(arr), ...data, is_demo: 0 }); }
      ctx.closeSheet();
      await ctx.commitLocalEdit(ex ? "Gig entry updated 🚗" : "Gig entry saved 🚗");
    };
  }

  /* ===================== SHIFTS ===================== */
  const shiftDate = (s) => String(s.date || s.shift_date || "").slice(0, 10);
  function calcHours(start, end, brk, override, legacy) {
    if (num(override) > 0) return r2(num(override));
    if (!start && num(legacy) > 0) return r2(num(legacy));
    const a = String(start || "09:00").split(":"), b = String(end || "17:00").split(":");
    let mins = (+b[0] * 60 + +(b[1] || 0)) - (+a[0] * 60 + +(a[1] || 0));
    if (!Number.isFinite(mins)) return 0;
    if (mins <= 0) mins += 1440;
    return r2(Math.max(0, mins - Math.max(0, num(brk))) / 60);
  }
  function shiftInfo(ctx, s) {
    const hrs = calcHours(s.start_time, s.end_time, s.unpaid_break_mins, s.hours_override, s.hours);
    let rate = num(s.hourly_rate);
    if (!rate && s.job_id != null && s.job_id !== "") { const j = ctx.tbl("jobs").find((x) => String(x.id) === String(s.job_id)); if (j) rate = num(j.hourly_rate); }
    return { hrs, rate, pay: hrs * rate };
  }
  const statusPill = (st) => { const k = String(st || "scheduled").toLowerCase(); const cls = k === "completed" ? "green" : k === "missed" || k === "cancelled" ? "red" : "blue"; return `<span class="m-pill ${cls}" style="font-size:9.5px">${esc(k)}</span>`; };

  function renderShifts(ctx) {
    const { money } = ctx;
    const today = ctx.todayISO();
    const all = ctx.tbl("work_shifts");
    const wk = (() => { const d = new Date(); const day = (d.getDay() + 6) % 7; const a = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day); const b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6); const f = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; return [f(a), f(b)]; })();
    const mo = today.slice(0, 7);
    const sum = (arr) => arr.reduce((a, s) => { const i = shiftInfo(ctx, s); const k = String(s.status || "").toLowerCase(); if (k === "missed" || k === "cancelled") return a; return { h: a.h + i.hrs, p: a.p + i.pay, n: a.n + 1 }; }, { h: 0, p: 0, n: 0 });
    const wkS = sum(all.filter((s) => shiftDate(s) >= wk[0] && shiftDate(s) <= wk[1]));
    const moS = sum(all.filter((s) => shiftDate(s).startsWith(mo)));
    const up = all.filter((s) => shiftDate(s) >= today).sort((a, b) => shiftDate(a).localeCompare(shiftDate(b)) || String(a.start_time || "").localeCompare(String(b.start_time || "")));
    const past = all.filter((s) => shiftDate(s) < today).sort((a, b) => shiftDate(b).localeCompare(shiftDate(a)) || num(b.id) - num(a.id));
    const row = (s) => {
      const i = shiftInfo(ctx, s);
      const when = s.start_time ? `${t12(s.start_time)}–${t12(s.end_time)}` : "";
      return `<div class="m-row m-work-row" data-mw-shift="${esc(s.id)}"><div class="m-row-main"><div class="m-row-title">${esc(s.job_name || s.role || s.title || "Shift")} ${statusPill(s.status)}</div><div class="m-row-sub">${esc(sd(shiftDate(s)))}${when ? ` • ${esc(when)}` : ""} • ${i.hrs}h</div></div><strong class="m-num">${i.pay ? money(i.pay) : ""}</strong></div>`;
    };
    const more = (k, total) => (total > lim[k] ? `<button type="button" class="m-btn sm m-more-btn" data-mw-more="${k}">Show more (${total - lim[k]} left)</button>` : "");
    return `<div class="m-card"><div class="m-card-title"><span>💼 Shifts</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" data-mw-new="shift">+ Shift</button></div>
      <div class="m-work-kpis">
        <div class="m-work-kpi"><span>This week</span><strong>${wkS.h.toFixed(1)} h</strong><em>${wkS.n} shift${wkS.n === 1 ? "" : "s"} • ${money(wkS.p)}</em></div>
        <div class="m-work-kpi"><span>This month</span><strong>${moS.h.toFixed(1)} h</strong><em>${moS.n} shift${moS.n === 1 ? "" : "s"} • ${money(moS.p)}</em></div>
      </div></div>
      <div class="m-card"><div class="m-card-title"><span>Upcoming (${up.length})</span></div>${up.slice(0, lim.up).map(row).join("") || `<div class="m-muted" style="font-size:12.5px">Nothing scheduled. Tap <strong>+ Shift</strong>.</div>`}${more("up", up.length)}</div>
      <div class="m-card"><div class="m-card-title"><span>Past shifts (${past.length})</span></div>${past.slice(0, lim.past).map(row).join("") || `<div class="m-muted" style="font-size:12.5px">No past shifts yet.</div>`}${more("past", past.length)}</div>`;
  }

  function jobOptions(ctx, sel) {
    return `<option value="">— none / other —</option>` + ctx.tbl("jobs").map((j) => `<option value="${esc(j.id)}" ${String(sel) === String(j.id) ? "selected" : ""}>${esc(j.name)}</option>`).join("");
  }

  function openShiftSheet(ctx, id) {
    const ex = id != null ? ctx.tbl("work_shifts").find((s) => String(s.id) === String(id)) : null;
    const today = ctx.todayISO();
    const s = ex || { date: today, start_time: "09:00", end_time: "17:00", unpaid_break_mins: 30, status: "scheduled" };
    const v = (x) => (x === 0 || x == null || x === "" ? "" : x);
    const jobs = ctx.tbl("jobs");
    ctx.openSheet(`<h3>${ex ? "Edit shift" : "+ Work shift"}</h3>
      <form id="mw-sh-f" style="display:flex;flex-direction:column;gap:9px">
        ${jobs.length ? `<div class="m-field"><label>Job</label><select class="m-select" name="job_id">${jobOptions(ctx, s.job_id)}</select></div>` : ""}
        <div class="m-field"><label>Job / role name</label><input class="m-input" name="job_name" required value="${esc(s.job_name || s.role || "")}" placeholder="e.g. Barista" /></div>
        <div class="m-field"><label>Date</label><input class="m-input" type="date" name="date" required value="${esc(shiftDate(s) || today)}" /></div>
        <div class="m-grid-2"><div class="m-field"><label>Start</label><input class="m-input" type="time" name="start_time" value="${esc(s.start_time || "09:00")}" /></div><div class="m-field"><label>End</label><input class="m-input" type="time" name="end_time" value="${esc(s.end_time || "17:00")}" /></div></div>
        <div class="m-grid-2"><div class="m-field"><label>Unpaid break (min)</label><input class="m-input" type="number" name="unpaid_break_mins" min="0" step="5" inputmode="numeric" value="${esc(s.unpaid_break_mins ?? 30)}" /></div><div class="m-field"><label>Pay rate $/hr</label><input class="m-input" type="number" name="hourly_rate" min="0" step="0.01" inputmode="decimal" value="${esc(v(s.hourly_rate))}" /></div></div>
        <div class="m-row-sub" id="mw-sh-calc" style="font-weight:700"></div>
        <details class="m-details-card" ${ex && (s.hours_override || s.notes) ? "open" : ""}><summary>More details <span class="m-muted">▾</span></summary><div style="display:flex;flex-direction:column;gap:9px;margin-top:8px">
          <div class="m-field"><label>Status</label><select class="m-select" name="status">${["scheduled", "completed", "missed", "cancelled"].map((k) => `<option ${String(s.status || "scheduled") === k ? "selected" : ""}>${k}</option>`).join("")}</select></div>
          <div class="m-field"><label>Hours override (optional)</label><input class="m-input" type="number" name="hours_override" min="0" step="0.25" inputmode="decimal" value="${esc(v(s.hours_override))}" /></div>
          <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" rows="2">${esc(s.notes || "")}</textarea></div>
        </div></details>
        <div class="m-btn-row">${ex ? `<button type="button" class="m-btn" id="mw-sh-del" style="color:var(--red)">Delete</button>` : `<button type="button" class="m-btn" id="mw-sh-cancel">Cancel</button>`}<button type="submit" class="m-btn primary">${ex ? "Save changes" : "Save shift"}</button></div>
      </form>`, { skipAutoMode: true });
    const f = document.getElementById("mw-sh-f");
    const g = (n) => (f.elements[n] ? f.elements[n].value : ""); // job_id select only exists once a job is set up
    const upd = () => {
      const h = calcHours(g("start_time"), g("end_time"), g("unpaid_break_mins"), g("hours_override"), null);
      const pay = h * num(g("hourly_rate"));
      document.getElementById("mw-sh-calc").textContent = `≈ ${h} h${pay ? ` • ${ctx.money(pay)}` : ""}`;
    };
    f.addEventListener("input", upd); upd();
    if (f.elements.job_id) f.elements.job_id.onchange = () => {
      const j = ctx.tbl("jobs").find((x) => String(x.id) === g("job_id"));
      if (!j) return;
      f.elements.job_name.value = j.name || "";
      if (!num(g("hourly_rate")) && num(j.hourly_rate)) f.elements.hourly_rate.value = j.hourly_rate;
      upd();
    };
    const cx = document.getElementById("mw-sh-cancel"); if (cx) cx.onclick = ctx.closeSheet;
    const del = document.getElementById("mw-sh-del");
    if (del) del.onclick = async () => {
      if (!confirm("Delete this shift?")) return;
      ctx.state.snapshot.tables.work_shifts = ctx.tbl("work_shifts").filter((x) => String(x.id) !== String(ex.id));
      ctx.closeSheet(); await ctx.commitLocalEdit("Shift deleted");
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const jid = g("job_id") ? Number(g("job_id")) : null;
      const data = {
        job_id: Number.isFinite(jid) ? jid : null, job_name: g("job_name").trim(), date: g("date"),
        start_time: g("start_time") || "09:00", end_time: g("end_time") || "17:00",
        unpaid_break_mins: Math.round(num(g("unpaid_break_mins"))), hours_override: g("hours_override") === "" ? null : num(g("hours_override")),
        hourly_rate: num(g("hourly_rate")), status: g("status") || "scheduled", notes: g("notes").trim(),
      };
      if (ex) Object.assign(ex, data);
      else { const arr = ctx.ensureTable("work_shifts"); arr.push({ id: ctx.nextId(arr), ...data, repeat_group: "", is_demo: 0 }); }
      ctx.closeSheet(); await ctx.commitLocalEdit(ex ? "Shift updated 💼" : "Shift saved 💼");
    };
  }

  /* ===================== JOBS & PAYSTUBS ===================== */
  function stubCalc(ctx, p) {
    const gross = num(p.gross_pay), net = num(p.net_pay);
    const taxes = num(p.federal_tax) + num(p.state_tax) + num(p.social_security) + num(p.medicare);
    const hrs = num(p.regular_hours) + num(p.overtime_hours);
    return { gross, net, taxes, hrs, taxPct: gross > 0 ? taxes / gross * 100 : 0 };
  }
  function renderPay(ctx) {
    const { money } = ctx;
    const adv = ctx.isAdv();
    const jobs = ctx.tbl("jobs");
    const all = ctx.tbl("paystubs").slice().sort((a, b) => String(b.pay_date || "").localeCompare(String(a.pay_date || "")) || num(b.id) - num(a.id));
    const cur = taxYear(ctx);
    if (!payYear) payYear = cur;
    const years = [...new Set([cur, ...all.map((p) => yr(p.pay_date)).filter((y) => /^\d{4}$/.test(y))])].sort().reverse();
    if (payYear !== "all" && !years.includes(payYear)) payYear = cur;
    if (payJob !== "all" && !jobs.some((j) => String(j.id) === String(payJob))) payJob = "all";
    const inYear = (p) => payYear === "all" || yr(p.pay_date) === payYear;
    const jobMap = Object.fromEntries(jobs.map((j) => [String(j.id), j]));
    const rows = all.filter((p) => inYear(p) && (payJob === "all" || String(p.job_id) === String(payJob)));

    const T = { n: rows.length, gross: 0, net: 0, fed: 0, st: 0, ss: 0, med: 0, oth: 0, hrs: 0, ot: 0 };
    rows.forEach((p) => { T.gross += num(p.gross_pay); T.net += num(p.net_pay); T.fed += num(p.federal_tax); T.st += num(p.state_tax); T.ss += num(p.social_security); T.med += num(p.medicare); T.oth += num(p.other_deductions); T.hrs += num(p.regular_hours) + num(p.overtime_hours); T.ot += num(p.overtime_hours); });
    const taxes = T.fed + T.st + T.ss + T.med;
    const avgG = T.n ? T.gross / T.n : 0, avgN = T.n ? T.net / T.n : 0;

    // Per-job projections (same rules as compute_paystub_analytics)
    const projFor = (j) => {
      const mine = all.filter((p) => String(p.job_id) === String(j.id) && inYear(p));
      const cnt = mine.length, g = mine.reduce((a, p) => a + num(p.gross_pay), 0);
      const ppy = FREQ[j.pay_frequency || "biweekly"] || 26;
      const avg = cnt ? g / cnt : 0;
      const proj = j.pay_type === "salary" ? (num(j.salary_annual) || avg * ppy) : (cnt ? avg * ppy : num(j.hourly_rate) * num(j.default_hours) * ppy);
      return { cnt, gross: g, proj };
    };
    let projGross;
    if (payJob === "all" && jobs.length) projGross = jobs.filter((j) => Number(j.is_active) !== 0).reduce((a, j) => a + projFor(j).proj, 0);
    else { const j = jobMap[String(payJob)]; projGross = avgG * ((j && FREQ[j.pay_frequency]) || 26); }
    const projNet = payJob === "all" && jobs.length ? projGross * (T.gross > 0 ? T.net / T.gross : 0.78) : avgN * (((jobMap[String(payJob)] || {}).pay_frequency && FREQ[jobMap[String(payJob)].pay_frequency]) || 26);

    const yChips = `<div class="m-chip-row" style="margin-bottom:8px">${years.map((y) => `<button type="button" class="m-chip ${payYear === y ? "active" : ""}" data-mw-pyear="${y}">${y}</button>`).join("")}<button type="button" class="m-chip ${payYear === "all" ? "active" : ""}" data-mw-pyear="all">All</button></div>` +
      (jobs.length > 1 ? `<div class="m-chip-row" style="margin-bottom:8px"><button type="button" class="m-chip ${payJob === "all" ? "active" : ""}" data-mw-pjob="all">All jobs</button>${jobs.map((j) => `<button type="button" class="m-chip ${String(payJob) === String(j.id) ? "active" : ""}" data-mw-pjob="${esc(j.id)}">${esc(j.name)}</button>`).join("")}</div>` : "");

    const jobCards = jobs.map((j) => {
      const pj = projFor(j);
      const rate = j.pay_type === "salary" ? `${money(j.salary_annual)}/yr salary` : `${money(j.hourly_rate)}/hr • ${j.overtime_multiplier || 1.5}× OT`;
      return `<div class="m-row m-work-row" data-mw-job="${esc(j.id)}"><div class="m-row-main"><div class="m-row-title"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${esc(j.color || "#3b82f6")};margin-right:6px"></span>${esc(j.name)}${Number(j.is_active) === 0 ? ` <span class="m-pill neutral" style="font-size:9px">Inactive</span>` : ""}</div><div class="m-row-sub">${esc(rate)} • ${esc(j.pay_frequency || "biweekly")} • ${pj.cnt} stub${pj.cnt === 1 ? "" : "s"}</div></div><div style="text-align:right"><strong class="m-num m-pos">${money(pj.gross)}</strong><div class="m-row-sub">~${money(pj.proj)}/yr</div></div></div>`;
    }).join("");
    const jobsCard = `<div class="m-card"><div class="m-card-title"><span>Your jobs (${jobs.length})</span><button type="button" class="m-pill blue" style="border:none;cursor:pointer" data-mw-new="job">+ Job</button></div>${jobCards || `<div class="m-muted" style="font-size:12.5px">No jobs yet. Tap <strong>+ Job</strong> to save a pay rate and pay schedule.</div>`}</div>`;

    const yl = payYear === "all" ? "All-time" : payYear;
    const kpis = `<div class="m-work-kpis">
      <div class="m-work-kpi"><span>${yl} gross</span><strong class="m-pos">${money(T.gross)}</strong><em>${T.n} stub${T.n === 1 ? "" : "s"} • ${T.hrs.toFixed(1)} h (${T.ot.toFixed(1)} OT)</em></div>
      <div class="m-work-kpi"><span>Take-home net</span><strong>${money(T.net)}</strong><em>Avg check ${money(avgN)}</em></div>
      <div class="m-work-kpi"><span>Projected annual</span><strong>${money(projGross)}</strong><em>Est. net ${money(projNet)}</em></div>
      <div class="m-work-kpi"><span>Taxes withheld</span><strong class="m-neg">${money(taxes)}</strong><em>${T.gross > 0 ? (taxes / T.gross * 100).toFixed(1) : "0.0"}% effective</em></div>
    </div>`;
    const wh = `<div class="m-card"><div class="m-card-title"><span>Withholding breakdown</span></div>
      <div class="m-row"><span class="m-sec">Federal income tax</span><strong class="m-num">${money(T.fed)}</strong></div>
      <div class="m-row"><span class="m-sec">State income tax</span><strong class="m-num">${money(T.st)}</strong></div>
      <div class="m-row"><span class="m-sec">Social Security</span><strong class="m-num">${money(T.ss)}</strong></div>
      <div class="m-row"><span class="m-sec">Medicare</span><strong class="m-num">${money(T.med)}</strong></div>
      <div class="m-row"><span class="m-sec">Other deductions</span><strong class="m-num">${money(T.oth)}</strong></div></div>`;
    const trend = rows.slice(0, 26).reverse();
    const chart = ctx.state.mode !== "basic" && trend.length >= 2 ? `<div class="m-card"><div class="m-card-title"><span>📈 Net pay per check</span><span class="m-pill neutral">${money(avgN)} avg</span></div>${lineChart(trend.map((p) => num(p.net_pay)), trend.map((p) => sd(p.pay_date)), "var(--blue)")}</div>` : "";

    const shown = rows.slice(0, lim.stub);
    const list = shown.map((p) => {
      const j = jobMap[String(p.job_id)]; const c = stubCalc(ctx, p);
      return `<div class="m-row m-work-row" data-mw-stub="${esc(p.id)}"><div class="m-row-main"><div class="m-row-title"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${esc((j && j.color) || "#3b82f6")};margin-right:6px"></span>${esc((j && j.name) || p.employer || "Paycheck")}</div><div class="m-row-sub">${esc(sd(p.pay_date))} • ${esc(sd(p.pay_period_start))}–${esc(sd(p.pay_period_end))}${c.hrs ? ` • ${c.hrs.toFixed(1)}h${num(p.overtime_hours) ? ` (+${num(p.overtime_hours)} OT)` : ""}` : ""}${adv ? ` • ${c.taxPct.toFixed(0)}% tax` : ""}</div></div><div style="text-align:right"><strong class="m-num m-pos">${money(c.net)}</strong><div class="m-row-sub">${money(c.gross)} gross</div></div></div>`;
    }).join("");
    const left = rows.length - shown.length;
    const stubs = `<div class="m-card"><div class="m-card-title"><span>Paystubs (${rows.length})</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" data-mw-new="stub">+ Paystub</button></div>${list || `<div class="m-muted" style="font-size:12.5px">No paystubs for this filter. Tap <strong>+ Paystub</strong> to add one.</div>`}${left > 0 ? `<button type="button" class="m-btn sm m-more-btn" data-mw-more="stub">Show more (${left} left)</button>` : ""}</div>`;
    return `${yChips}${jobsCard}${kpis}${chart}${wh}${stubs}`;
  }

  function openJobSheet(ctx, id) {
    const ex = id != null ? ctx.tbl("jobs").find((j) => String(j.id) === String(id)) : null;
    const j = ex || { name: "", role: "", pay_type: "hourly", hourly_rate: "", salary_annual: "", overtime_multiplier: 1.5, pay_frequency: "biweekly", default_hours: 80, color: "#3b82f6", is_active: 1, notes: "" };
    const v = (x) => (x === 0 || x == null ? "" : x);
    ctx.openSheet(`<h3>${ex ? "Edit job" : "+ Add job"}</h3>
      <form id="mw-job-f" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Job / employer</label><input class="m-input" name="name" required value="${esc(j.name)}" /></div>
        <div class="m-field"><label>Role (optional)</label><input class="m-input" name="role" value="${esc(j.role || "")}" /></div>
        <div class="m-grid-2"><div class="m-field"><label>Pay type</label><select class="m-select" name="pay_type"><option value="hourly" ${j.pay_type !== "salary" ? "selected" : ""}>Hourly</option><option value="salary" ${j.pay_type === "salary" ? "selected" : ""}>Salary</option></select></div>
        <div class="m-field"><label>Pay frequency</label><select class="m-select" name="pay_frequency">${Object.keys(FREQ).map((k) => `<option ${j.pay_frequency === k ? "selected" : ""}>${k}</option>`).join("")}</select></div></div>
        <div class="m-grid-2"><div class="m-field"><label>Hourly rate $</label><input class="m-input" type="number" step="0.01" min="0" inputmode="decimal" name="hourly_rate" value="${esc(v(j.hourly_rate))}" /></div>
        <div class="m-field"><label>Annual salary $</label><input class="m-input" type="number" step="1" min="0" inputmode="decimal" name="salary_annual" value="${esc(v(j.salary_annual))}" /></div></div>
        <div class="m-grid-2"><div class="m-field"><label>Overtime ×</label><input class="m-input" type="number" step="0.05" min="1" inputmode="decimal" name="overtime_multiplier" value="${esc(j.overtime_multiplier ?? 1.5)}" /></div>
        <div class="m-field"><label>Hours per pay period</label><input class="m-input" type="number" step="0.5" min="0" inputmode="decimal" name="default_hours" value="${esc(v(j.default_hours))}" /></div></div>
        <div class="m-grid-2"><div class="m-field"><label>Color</label><input class="m-input" type="color" name="color" value="${esc(j.color || "#3b82f6")}" /></div>
        <label class="m-toggle-row" style="align-self:end"><input type="checkbox" class="m-row-check" name="is_active" ${Number(j.is_active) !== 0 ? "checked" : ""} /><span>Active</span></label></div>
        <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" rows="2">${esc(j.notes || "")}</textarea></div>
        <div class="m-btn-row">${ex ? `<button type="button" class="m-btn" id="mw-job-del" style="color:var(--red)">Delete</button>` : `<button type="button" class="m-btn" id="mw-job-cancel">Cancel</button>`}<button type="submit" class="m-btn primary">${ex ? "Save changes" : "Save job"}</button></div>
      </form>`, { skipAutoMode: true });
    const f = document.getElementById("mw-job-f");
    const g = (n) => f.elements[n].value;
    const cx = document.getElementById("mw-job-cancel"); if (cx) cx.onclick = ctx.closeSheet;
    const del = document.getElementById("mw-job-del");
    if (del) del.onclick = async () => {
      if (!confirm("Delete this job? Its paystubs and shifts stay, but are no longer linked to it.")) return;
      ["paystubs", "work_shifts", "work_time_off"].forEach((t) => ctx.tbl(t).forEach((r) => { if (String(r.job_id) === String(ex.id)) r.job_id = null; }));
      ctx.state.snapshot.tables.jobs = ctx.tbl("jobs").filter((x) => String(x.id) !== String(ex.id));
      ctx.closeSheet(); await ctx.commitLocalEdit("Job deleted");
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const data = {
        name: g("name").trim(), role: g("role").trim(), pay_type: g("pay_type"), pay_frequency: g("pay_frequency"),
        hourly_rate: num(g("hourly_rate")), salary_annual: num(g("salary_annual")),
        overtime_multiplier: Math.max(1, num(g("overtime_multiplier")) || 1.5), default_hours: num(g("default_hours")),
        color: g("color") || "#3b82f6", is_active: f.elements.is_active.checked ? 1 : 0, notes: g("notes").trim(),
      };
      if (ex) {
        const renamed = ex.name !== data.name;
        Object.assign(ex, data);
        if (renamed) ctx.tbl("work_shifts").concat(ctx.tbl("work_time_off")).forEach((r) => { if (String(r.job_id) === String(ex.id)) r.job_name = data.name; });
      } else { const arr = ctx.ensureTable("jobs"); arr.push({ id: ctx.nextId(arr), ...data, is_demo: 0 }); }
      ctx.closeSheet(); await ctx.commitLocalEdit(ex ? "Job updated 💼" : "Job saved 💼");
    };
  }

  function openStubSheet(ctx, id) {
    const ex = id != null ? ctx.tbl("paystubs").find((p) => String(p.id) === String(id)) : null;
    const today = ctx.todayISO();
    const jobs = ctx.tbl("jobs");
    const s = ex || { pay_date: today, pay_period_start: today, pay_period_end: today };
    const adv = ctx.isAdv();
    const v = (x) => (x === 0 || x == null || x === "" ? "" : x);
    const nf = (label, name, val, step) => `<div class="m-field"><label>${label}</label><input class="m-input" type="number" step="${step || "0.01"}" min="0" inputmode="decimal" name="${name}" value="${esc(v(val))}" /></div>`;
    ctx.openSheet(`<h3>${ex ? "Edit paystub" : "+ Paystub"}</h3>
      <form id="mw-stub-f" style="display:flex;flex-direction:column;gap:9px">
        ${jobs.length ? `<div class="m-field"><label>Job</label><select class="m-select" name="job_id">${jobOptions(ctx, s.job_id)}</select></div>` : ""}
        <div class="m-field"><label>Employer</label><input class="m-input" name="employer" required value="${esc(s.employer || "")}" /></div>
        <div class="m-field"><label>Pay date</label><input class="m-input" type="date" name="pay_date" required value="${esc(String(s.pay_date || today).slice(0, 10))}" /></div>
        <div class="m-grid-2"><div class="m-field"><label>Period start</label><input class="m-input" type="date" name="pay_period_start" required value="${esc(String(s.pay_period_start || today).slice(0, 10))}" /></div><div class="m-field"><label>Period end</label><input class="m-input" type="date" name="pay_period_end" required value="${esc(String(s.pay_period_end || today).slice(0, 10))}" /></div></div>
        <div class="m-grid-2">${nf("Regular hours", "regular_hours", s.regular_hours, "0.01")}${nf("Hourly rate $", "regular_rate", s.regular_rate)}</div>
        <div class="m-grid-2">${nf("Gross pay $", "gross_pay", s.gross_pay)}${nf("Net pay $", "net_pay", s.net_pay)}</div>
        <div class="m-grid-2">${nf("Federal tax $", "federal_tax", s.federal_tax)}${nf("State tax $", "state_tax", s.state_tax)}</div>
        <details class="m-details-card" ${adv || (ex && (num(s.overtime_hours) || num(s.bonus_pay) || num(s.social_security) || num(s.medicare) || num(s.other_deductions) || s.notes)) ? "open" : ""}><summary>More details <span class="m-muted">▾</span></summary><div style="display:flex;flex-direction:column;gap:9px;margin-top:8px">
          <div class="m-grid-2">${nf("Overtime hours", "overtime_hours", s.overtime_hours)}${nf("Overtime rate $", "overtime_rate", s.overtime_rate)}</div>
          <div class="m-grid-2">${nf("Bonus $", "bonus_pay", s.bonus_pay)}${nf("Other deductions $", "other_deductions", s.other_deductions)}</div>
          <div class="m-grid-2">${nf("Social Security $", "social_security", s.social_security)}${nf("Medicare $", "medicare", s.medicare)}</div>
          <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" rows="2">${esc(s.notes || "")}</textarea></div>
        </div></details>
        <div class="m-row-sub">Gross and net fill in automatically from hours, rate and taxes until you type your own numbers.</div>
        <div class="m-btn-row">${ex ? `<button type="button" class="m-btn" id="mw-stub-del" style="color:var(--red)">Delete</button>` : `<button type="button" class="m-btn" id="mw-stub-cancel">Cancel</button>`}<button type="submit" class="m-btn primary">${ex ? "Save changes" : "Save paystub"}</button></div>
      </form>`, { skipAutoMode: true });
    const f = document.getElementById("mw-stub-f");
    const g = (n) => f.elements[n].value;
    let grossTouched = !!ex, netTouched = !!ex;
    const auto = () => {
      if (!grossTouched) {
        const gr = num(g("regular_hours")) * num(g("regular_rate")) + num(g("overtime_hours")) * num(g("overtime_rate")) + num(g("bonus_pay"));
        f.elements.gross_pay.value = gr ? r2(gr) : "";
      }
      if (!netTouched) {
        const nt = num(g("gross_pay")) - num(g("federal_tax")) - num(g("state_tax")) - num(g("social_security")) - num(g("medicare")) - num(g("other_deductions"));
        f.elements.net_pay.value = num(g("gross_pay")) ? r2(Math.max(0, nt)) : "";
      }
    };
    f.addEventListener("input", (e) => {
      if (e.target.name === "gross_pay") grossTouched = true;
      if (e.target.name === "net_pay") netTouched = true;
      if (e.target.name !== "net_pay") auto();
    });
    if (f.elements.job_id) f.elements.job_id.onchange = () => {
      const j = ctx.tbl("jobs").find((x) => String(x.id) === g("job_id"));
      if (!j) return;
      f.elements.employer.value = j.name || "";
      if (!num(g("regular_rate")) && num(j.hourly_rate)) f.elements.regular_rate.value = j.hourly_rate;
      if (!num(g("overtime_rate")) && num(j.hourly_rate)) f.elements.overtime_rate.value = r2(num(j.hourly_rate) * (num(j.overtime_multiplier) || 1.5));
      auto();
    };
    const cx = document.getElementById("mw-stub-cancel"); if (cx) cx.onclick = ctx.closeSheet;
    const del = document.getElementById("mw-stub-del");
    if (del) del.onclick = async () => {
      if (!confirm("Delete this paystub?")) return;
      ctx.state.snapshot.tables.paystubs = ctx.tbl("paystubs").filter((x) => String(x.id) !== String(ex.id));
      ctx.closeSheet(); await ctx.commitLocalEdit("Paystub deleted");
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      if (g("pay_period_end") < g("pay_period_start")) { ctx.toast("Period end can't be before the start.", true); return; }
      const jid = g("job_id") ? Number(g("job_id")) : null;
      const data = {
        job_id: Number.isFinite(jid) ? jid : null, employer: g("employer").trim(), pay_date: g("pay_date"),
        pay_period_start: g("pay_period_start"), pay_period_end: g("pay_period_end"),
        regular_hours: num(g("regular_hours")), regular_rate: num(g("regular_rate")), overtime_hours: num(g("overtime_hours")), overtime_rate: num(g("overtime_rate")),
        bonus_pay: num(g("bonus_pay")), gross_pay: num(g("gross_pay")), federal_tax: num(g("federal_tax")), state_tax: num(g("state_tax")),
        social_security: num(g("social_security")), medicare: num(g("medicare")), other_deductions: num(g("other_deductions")), net_pay: num(g("net_pay")),
        notes: g("notes").trim(),
      };
      if (ex) Object.assign(ex, data);
      else { const arr = ctx.ensureTable("paystubs"); arr.push({ id: ctx.nextId(arr), ...data, is_demo: 0 }); }
      ctx.closeSheet(); await ctx.commitLocalEdit(ex ? "Paystub updated 🧾" : "Paystub saved 🧾");
    };
  }

  /* ===================== TIME OFF ===================== */
  function renderOff(ctx) {
    const { money } = ctx;
    const all = ctx.tbl("work_time_off").slice().sort((a, b) => String(b.start_date || "").localeCompare(String(a.start_date || "")) || num(b.id) - num(a.id));
    const shown = all.slice(0, lim.off);
    const cls = (st) => (st === "approved" ? "green" : st === "declined" || st === "cancelled" ? "red" : "amber");
    const list = shown.map((o) => {
      const same = !o.end_date || o.end_date === o.start_date;
      return `<div class="m-row m-work-row" data-mw-off="${esc(o.id)}"><div class="m-row-main"><div class="m-row-title">${esc(o.time_off_type || "PTO")} <span class="m-pill ${cls(String(o.status || "pending"))}" style="font-size:9.5px">${esc(o.status || "pending")}</span></div><div class="m-row-sub">${esc(same ? sd(o.start_date) : `${sd(o.start_date)} – ${sd(o.end_date)}`)}${o.job_name ? ` • ${esc(o.job_name)}` : ""}${o.notes ? ` • ${esc(String(o.notes).slice(0, 40))}` : ""}</div></div><strong class="m-num">${num(o.paid_hours) ? `${num(o.paid_hours)}h` : ""}</strong></div>`;
    }).join("");
    const left = all.length - shown.length;
    return `<div class="m-card"><div class="m-card-title"><span>🏖 Time off (${all.length})</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" data-mw-new="off">+ Time off</button></div>${list || `<div class="m-muted" style="font-size:12.5px">No time off logged. Approved time off overrides your schedule on the Calendar.</div>`}${left > 0 ? `<button type="button" class="m-btn sm m-more-btn" data-mw-more="off">Show more (${left} left)</button>` : ""}</div>`;
  }

  function openOffSheet(ctx, id) {
    const ex = id != null ? ctx.tbl("work_time_off").find((o) => String(o.id) === String(id)) : null;
    const today = ctx.todayISO();
    const o = ex || { start_date: today, end_date: today, time_off_type: "PTO", status: "pending" };
    const v = (x) => (x === 0 || x == null || x === "" ? "" : x);
    const jobs = ctx.tbl("jobs");
    ctx.openSheet(`<h3>${ex ? "Edit time off" : "+ Time off"}</h3>
      <form id="mw-off-f" style="display:flex;flex-direction:column;gap:9px">
        ${jobs.length ? `<div class="m-field"><label>Job</label><select class="m-select" name="job_id">${jobOptions(ctx, o.job_id)}</select></div>` : ""}
        <div class="m-grid-2"><div class="m-field"><label>Type</label><select class="m-select" name="time_off_type">${["PTO", "Vacation", "Sick", "Personal", "Unpaid", "Holiday", "Requested"].map((t) => `<option ${o.time_off_type === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
        <div class="m-field"><label>Status</label><select class="m-select" name="status">${["pending", "approved", "declined", "cancelled"].map((t) => `<option value="${t}" ${o.status === t ? "selected" : ""}>${t}</option>`).join("")}</select></div></div>
        <div class="m-grid-2"><div class="m-field"><label>Start</label><input class="m-input" type="date" name="start_date" required value="${esc(o.start_date || today)}" /></div><div class="m-field"><label>End</label><input class="m-input" type="date" name="end_date" required value="${esc(o.end_date || o.start_date || today)}" /></div></div>
        <div class="m-grid-2"><div class="m-field"><label>Paid hours</label><input class="m-input" type="number" step="0.25" min="0" inputmode="decimal" name="paid_hours" value="${esc(v(o.paid_hours))}" /></div><div class="m-field"><label>Pay rate $/hr</label><input class="m-input" type="number" step="0.01" min="0" inputmode="decimal" name="hourly_rate" value="${esc(v(o.hourly_rate))}" /></div></div>
        <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" rows="2">${esc(o.notes || "")}</textarea></div>
        <div class="m-btn-row">${ex ? `<button type="button" class="m-btn" id="mw-off-del" style="color:var(--red)">Delete</button>` : `<button type="button" class="m-btn" id="mw-off-cancel">Cancel</button>`}<button type="submit" class="m-btn primary">${ex ? "Save changes" : "Save"}</button></div>
      </form>`, { skipAutoMode: true });
    const f = document.getElementById("mw-off-f");
    const g = (n) => f.elements[n].value;
    const cx = document.getElementById("mw-off-cancel"); if (cx) cx.onclick = ctx.closeSheet;
    const del = document.getElementById("mw-off-del");
    if (del) del.onclick = async () => {
      if (!confirm("Delete this time-off entry?")) return;
      ctx.state.snapshot.tables.work_time_off = ctx.tbl("work_time_off").filter((x) => String(x.id) !== String(ex.id));
      ctx.closeSheet(); await ctx.commitLocalEdit("Time off deleted");
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      if (g("end_date") < g("start_date")) { ctx.toast("End date can't be before the start date.", true); return; }
      const jid = g("job_id") ? Number(g("job_id")) : null;
      const job = jid != null ? ctx.tbl("jobs").find((x) => String(x.id) === String(jid)) : null;
      const data = {
        job_id: Number.isFinite(jid) ? jid : null, job_name: job ? job.name : (ex && ex.job_name) || "",
        start_date: g("start_date"), end_date: g("end_date"), time_off_type: g("time_off_type"), status: g("status"),
        paid_hours: num(g("paid_hours")), hourly_rate: num(g("hourly_rate")), notes: g("notes").trim(),
      };
      if (ex) Object.assign(ex, data);
      else { const arr = ctx.ensureTable("work_time_off"); arr.push({ id: ctx.nextId(arr), ...data, is_demo: 0 }); }
      ctx.closeSheet(); await ctx.commitLocalEdit(ex ? "Time off updated 🏖" : "Time off saved 🏖");
    };
  }

  /* ===================== DEPOSIT RECOGNITION (port of backend/gig_platforms.py) ===================== */
  const DEP_KEYWORDS = [
    ["uber_eats", ["uber eats", "ubereats"]],
    ["doordash", ["doordash", "door dash", "dasher"]],
    ["instacart", ["instacart", "maplebear"]],
    ["amazon_flex", ["amazon flex", "amzn flex"]],
    ["grubhub", ["grubhub", "grub hub"]],
    ["shipt", ["shipt"]],
    ["lyft", ["lyft"]],
    ["uber", ["uber technologies", "uber bv", "uber trip", "uber"]],
    ["spark", ["walmart spark", "delivery drivers inc", "delivery drivers", "ddi ", "onepay", "one pay", "one finance", "branch app", "branch messenger", "spark driver", "spark payout", "spark"]],
  ];
  const DEP_GENERIC = ["direct deposit", "ach deposit", "ach credit", "instant pay", "deposit", "payroll", "payout", "walmart", "ddi", "branch", "onepay", "one pay"];
  const DEP_SKIP = ["interest paid", "interest earned", "dividend", "tax refund", "irs treas", "cash back", "cashback", "reward"];
  const DEP_BAD_ACCT = ["credit_card", "car_loan", "student_loan", "loan", "pay_in_4", "mortgage"];
  const DEP_DEFAULT_KW = "spark,onepay,one pay,walmart spark,branch,ddi,doordash,instacart,uber,lyft,grubhub,amazon flex,shipt";

  function depSettings(ctx) {
    const en = String(ctx.sFlag("spark_auto_recognize_deposits", "true")).trim().toLowerCase();
    let mode = String(ctx.sFlag("spark_deposit_mode", "auto")).trim().toLowerCase();
    if (!["auto", "daily", "weekly"].includes(mode)) mode = "auto";
    return { enabled: !["false", "0", "off", "no"].includes(en), mode, acc: String(ctx.sFlag("spark_deposit_account_id", "")).trim() };
  }
  function isOnepayAcct(acc) {
    if (!acc) return false;
    const hay = `${acc.name || ""} ${acc.institution || ""}`.toLowerCase();
    return ["onepay", "one pay", "one finance", "spark", "branch"].some((k) => hay.includes(k));
  }
  function matchDeposit(tx, acc, enabledIds, dedicatedId, extraKws) {
    const hay = `${tx.merchant || ""} ${tx.description || ""} ${tx.notes || ""}`.toLowerCase().replace(/\s+/g, " ").trim();
    const isDedicated = dedicatedId != null && tx.account_id != null && Number(tx.account_id) === dedicatedId;
    const onepay = isOnepayAcct(acc) || isDedicated;
    const instant = ["onepay", "one pay", "one finance", "branch", "instant"].some((k) => hay.includes(k));
    if (DEP_SKIP.some((k) => hay.includes(k))) return [null, false];
    for (const [pid, kws] of DEP_KEYWORDS) {
      if (!enabledIds.has(pid)) continue;
      if (kws.some((k) => hay.includes(k))) return [pid, !!(onepay || instant || pid === "spark")];
    }
    if (enabledIds.has("spark") && onepay && (DEP_GENERIC.some((k) => hay.includes(k)) || isDedicated)) return ["spark", true];
    if (enabledIds.has("spark") && extraKws.length && extraKws.some((k) => k.length >= 3 && hay.includes(k))) return ["spark", !!(onepay || instant)];
    return [null, false];
  }

  /** Finds bank deposits that are gig pay and logs them into spark_entries without duplicates.
   *  Mutates the snapshot (unless dryRun); the caller commits. Returns {skipped, reason, count, total, items}. */
  function scanDeposits(ctx, opts) {
    const dry = !!(opts && opts.dryRun);
    const none = (reason) => ({ ok: true, skipped: true, reason, count: 0, total: 0, items: [] });
    if (secOff(ctx, "spark")) return none("The Gig / Spark module is turned off.");
    const set = depSettings(ctx);
    if (!set.enabled) return none("Deposit auto-recognition is turned off. Switch on Auto-log to use it.");
    const dedicated = /^\d+$/.test(set.acc) ? Number(set.acc) : null;
    const extraKws = String(ctx.sFlag("spark_deposit_keywords", DEP_DEFAULT_KW)).split(",").map((k) => k.trim().toLowerCase()).filter((k) => k.length >= 3);
    const platforms = (ctx.getGigPlatforms() || []).filter((p) => p.enabled);
    if (!platforms.length) return none("No gig apps are switched on. Enable one in Presets first.");
    const pMap = Object.fromEntries(platforms.map((p) => [p.id, p]));
    const enabledIds = new Set(Object.keys(pMap));
    const accMap = new Map(ctx.tbl("accounts").map((a) => [Number(a.id), a]));
    const sp = ctx.ensureTable("spark_entries");

    const seen = new Set(), weekly = new Map(), manual = [];
    sp.forEach((e) => {
      if (!String(e.notes || "").toLowerCase().includes("auto-recognized")) manual.push([String(e.platform || "spark"), String(e.week_start || "").slice(0, 10), String(e.week_end || "").slice(0, 10)]);
    });
    sp.forEach((e) => {
      if (e.synced_transaction_id != null && e.synced_transaction_id !== "") seen.add(Number(e.synced_transaction_id));
      String(e.notes || "").replace(/tx#(\d+)/g, (_, id) => { seen.add(Number(id)); return ""; });
      weekly.set(`${e.platform || "spark"}|${String(e.week_start || "").slice(0, 10)}|${String(e.week_end || "").slice(0, 10)}`, e);
    });

    const txs = ctx.tbl("transactions").filter((t) => {
      const ty = String(t.type || "").toLowerCase();
      return (ty === "income" || ty === "deposit") && Number(t.amount) > 0 && (t.to_account_id == null || t.to_account_id === "") && !num(t.is_transfer) && !["spark", "paystub"].includes(String(t.source || "").toLowerCase());
    }).sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || num(a.id) - num(b.id));

    const items = []; let total = 0, skippedManual = 0;
    for (const tx of txs) {
      const tid = Number(tx.id);
      if (seen.has(tid)) continue;
      const acc = tx.account_id != null ? accMap.get(Number(tx.account_id)) : null;
      if (acc && DEP_BAD_ACCT.includes(String(acc.type || "").toLowerCase())) continue;
      const [pid, onepay] = matchDeposit(tx, acc, enabledIds, dedicated, extraKws);
      if (!pid) continue;
      const pInfo = pMap[pid] || { name: "Walmart Spark", schedule: "weekly" };
      const dstr = String(tx.date || "").slice(0, 10);
      const m = dstr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) continue;
      const amt = r2(Math.abs(num(tx.amount)));
      if (amt <= 0) continue;
      if (manual.some(([mp, ms, me]) => mp === pid && ms <= dstr && dstr <= me)) { skippedManual++; seen.add(tid); continue; }
      const daily = set.mode === "daily" ? true : set.mode === "weekly" ? false : !!(onepay || String(pInfo.schedule || "").toLowerCase() === "daily");
      const label = String(tx.merchant || tx.description || "Deposit").trim().slice(0, 80);
      const noteLine = `Auto-recognized ${pInfo.name || pid} deposit (tx#${tid}): ${label}`;
      let ws = dstr, we = dstr;
      if (!daily) {
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        const mon = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000);
        ws = mon.toISOString().slice(0, 10); we = new Date(mon.getTime() + 6 * 86400000).toISOString().slice(0, 10);
      }
      if (!dry) {
        const key = `${pid}|${ws}|${we}`;
        if (!daily && weekly.has(key)) {
          const ex = weekly.get(key);
          ex.base_pay = r2(num(ex.base_pay) + amt);
          ex.notes = `${String(ex.notes || "").trim()}\n${noteLine}`.trim();
          if (ex.deposit_account_id == null) ex.deposit_account_id = tx.account_id != null ? tx.account_id : null;
        } else {
          const row = { id: ctx.nextId(sp), platform: pid, week_start: ws, week_end: we, base_pay: amt, tips: 0, incentives: 0, mileage: 0, hours_worked: 0, trips_count: 0, gas_expense: 0, other_expenses: 0, deposit_account_id: tx.account_id != null ? tx.account_id : null, synced_transaction_id: tid, notes: noteLine, is_demo: 0 };
          sp.push(row);
          if (!daily) weekly.set(key, row);
        }
        if (num(tx.manual_override) === 0 && ["", "other", "uncategorized", "income", "deposit"].includes(String(tx.category || "").trim().toLowerCase())) {
          tx.category = pid === "spark" ? "Walmart Spark" : String(pInfo.name || "Gig Income");
        }
      }
      seen.add(tid); total += amt;
      items.push({ transaction_id: tid, platform: pid, date: dstr, week_start: ws, week_end: we, mode: daily ? "daily" : "weekly", amount: amt, merchant: label });
    }
    return { ok: true, skipped: false, mode: set.mode, count: items.length, total: r2(total), skippedAlreadyLogged: skippedManual, items };
  }

  /** Auto-logged rows that are counted as pay but are not: your own transfers (e.g. a OnePay withdrawal into your bank) or
   *  repeats of a week you entered by hand. Only auto-logged rows are ever changed; bank transactions are untouched. */
  function findDuplicates(ctx, remove) {
    const rows = ctx.tbl("spark_entries").filter((r) => num(r.is_demo) === 0);
    const isAuto = (r) => String(r.notes || "").toLowerCase().includes("auto-recognized");
    const man = rows.filter((r) => !isAuto(r));
    const txById = new Map(ctx.tbl("transactions").map((t) => [Number(t.id), t]));
    const notPay = (id) => { const t = txById.get(id); if (!t) return false; const ty = String(t.type || "").toLowerCase(); return !!num(t.is_transfer) || (ty !== "income" && ty !== "deposit"); };
    const items = [], plans = [];
    rows.filter(isAuto).forEach((r) => {
      const ws = String(r.week_start).slice(0, 10), we = String(r.week_end).slice(0, 10);
      let tags = [...String(r.notes || "").matchAll(/tx#(\d+)/g)].map((m) => Number(m[1]));
      if (!tags.length && r.synced_transaction_id != null && r.synced_transaction_id !== "") tags = [Number(r.synced_transaction_id)];
      const uniq = [...new Set(tags)], bad = uniq.filter(notPay);
      if (bad.length) {
        const badAmt = r2(bad.reduce((a, id) => a + num((txById.get(id) || {}).amount), 0));
        if (bad.length >= uniq.length || badAmt >= num(r.base_pay) - 0.005) { items.push({ id: r.id, reason: "transfer", amount: r2(num(r.base_pay) + num(r.tips) + num(r.incentives)) }); plans.push({ act: "delete", r }); }
        else { items.push({ id: r.id, reason: "transfer", amount: badAmt }); plans.push({ act: "reduce", r, base: r2(num(r.base_pay) - badAmt), bad }); }
        return;
      }
      if (man.some((m) => m.platform === r.platform && String(m.week_start).slice(0, 10) <= ws && we <= String(m.week_end).slice(0, 10))) {
        items.push({ id: r.id, reason: "overlap", amount: r2(num(r.base_pay) + num(r.tips) + num(r.incentives)) }); plans.push({ act: "delete", r });
      }
    });
    if (remove && plans.length) {
      const del = new Set(plans.filter((p) => p.act === "delete").map((p) => String(p.r.id)));
      plans.filter((p) => p.act === "reduce").forEach((p) => {
        p.r.base_pay = p.base;
        p.r.notes = String(p.r.notes || "").split("\n").filter((ln) => !p.bad.some((id) => ln.includes(`tx#${id}`))).join("\n");
      });
      ctx.state.snapshot.tables.spark_entries = ctx.tbl("spark_entries").filter((r) => !del.has(String(r.id)));
    }
    const tr = items.filter((i) => i.reason === "transfer");
    return { count: items.length, total: r2(items.reduce((a, d) => a + d.amount, 0)), transferCount: tr.length, transferTotal: r2(tr.reduce((a, d) => a + d.amount, 0)), overlapCount: items.length - tr.length, items };
  }

  async function runScan(ctx) {
    const r = scanDeposits(ctx);
    if (r.skipped) { ctx.toast(r.reason, true); return; }
    if (r.count > 0) await ctx.commitLocalEdit(`⚡ Auto-logged ${r.count} gig deposit(s) (${ctx.money(r.total)})!`);
    else ctx.toast("All deposits checked — no new gig payouts found.");
  }
  async function runDedupe(ctx) {
    const pre = findDuplicates(ctx, false);
    if (!pre.count) { ctx.toast("No double-counted earnings found."); return; }
    if (!confirm(`Found ${pre.count} auto-logged deposit row(s) totalling ${ctx.money(pre.total)} that are not new pay:\n${pre.transferCount ? `\n• ${pre.transferCount} (${ctx.money(pre.transferTotal)}) are money you moved between your own accounts (e.g. a OnePay withdrawal into your bank), not earnings.` : ""}${pre.overlapCount ? `\n• ${pre.overlapCount} repeat weeks you entered by hand.` : ""}\n\nRemove these rows from your Spark earnings? Your bank transactions and your own entries are not touched.`)) return;
    findDuplicates(ctx, true);
    await ctx.commitLocalEdit(`✓ Removed ${pre.count} duplicate row(s) — ${ctx.money(pre.total)} no longer double-counted.`);
  }

  let depOpen = false;
  function renderDepositCard(ctx) {
    const set = depSettings(ctx);
    const accts = ctx.tbl("accounts").filter((a) => num(a.is_active ?? 1) !== 0 && a.is_active !== 0 && !DEP_BAD_ACCT.includes(String(a.type || "").toLowerCase()));
    return `<details class="m-card m-details-card" ${depOpen ? "open" : ""}>
      <summary data-mw-depsum="1"><span>⚡ Auto-recognize deposits <span class="m-pill ${set.enabled ? "green" : "neutral"}" style="font-size:9.5px;margin-left:6px">${set.enabled ? "On" : "Off"}</span></span><span class="m-muted">▾</span></summary>
      <div style="display:flex;flex-direction:column;gap:9px;margin-top:8px">
        <div class="m-row-sub">Finds incoming Spark, OnePay, DoorDash, Instacart and other gig payouts in your bank transactions and logs them here without duplicates.${set.enabled ? " It also runs after a bank import or Plaid sync on this phone." : ""}</div>
        <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="mw-dep-auto" ${set.enabled ? "checked" : ""} /><span>Auto-log gig deposits</span></label>
        <div class="m-field"><label>How to log them</label><select class="m-select" id="mw-dep-mode">
          <option value="auto" ${set.mode === "auto" ? "selected" : ""}>Auto (daily for OnePay)</option>
          <option value="daily" ${set.mode === "daily" ? "selected" : ""}>Every day (1 row per deposit)</option>
          <option value="weekly" ${set.mode === "weekly" ? "selected" : ""}>Weekly (Mon–Sun)</option></select></div>
        <div class="m-field"><label>Pay account</label><select class="m-select" id="mw-dep-acc"><option value="">Any cash / checking account</option>${accts.map((a) => `<option value="${esc(a.id)}" ${String(set.acc) === String(a.id) ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="m-btn sm primary" id="btn-mw-scan-spark">↻ Scan deposits now</button></div>
      </div></details>`;
  }

  function handleChange(t, ctx) {
    if (!t || !t.id) return false;
    if (t.id === "mw-dep-auto") { setSetting(ctx, "spark_auto_recognize_deposits", t.checked ? "true" : "false"); ctx.commitLocalEdit(t.checked ? "Gig deposit auto-recognition ON" : "Gig deposit auto-recognition OFF"); return true; }
    if (t.id === "mw-dep-mode") { setSetting(ctx, "spark_deposit_mode", t.value); ctx.commitLocalEdit(`Deposit logging mode: ${t.value}`); return true; }
    if (t.id === "mw-dep-acc") { setSetting(ctx, "spark_deposit_account_id", t.value); ctx.commitLocalEdit(t.value ? "Pay account saved" : "Scanning all checking/cash accounts"); return true; }
    return false;
  }

  /* ===================== OVERVIEW (Work & Gigs landing) ===================== */
  function renderOverview(ctx) {
    const { money } = ctx;
    const today = ctx.todayISO();
    const cur = taxYear(ctx);
    const on = { shifts: !secOff(ctx, "work_schedule"), gig: !secOff(ctx, "spark"), pay: !secOff(ctx, "paystubs") };
    const kpis = [];
    let shiftCard = "", gigCard = "";
    if (on.shifts) {
      const all = ctx.tbl("work_shifts");
      const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const d0 = new Date(); const dow = (d0.getDay() + 6) % 7;
      const wkA = isoOf(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - dow)), wkB = isoOf(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - dow + 6));
      const live = (x) => { const k = String(x.status || "").toLowerCase(); return k !== "missed" && k !== "cancelled"; };
      const wk = all.filter((x) => live(x) && shiftDate(x) >= wkA && shiftDate(x) <= wkB).reduce((a, x) => { const i = shiftInfo(ctx, x); return { h: a.h + i.hrs, p: a.p + i.pay, n: a.n + 1 }; }, { h: 0, p: 0, n: 0 });
      kpis.push(`<div class="m-work-kpi" data-mw-seg="shifts"><span>This week's shifts</span><strong class="m-pos">${money(wk.p)}</strong><em>${wk.h.toFixed(1)} h • ${wk.n} shift${wk.n === 1 ? "" : "s"}</em></div>`);
      const up = all.filter((x) => live(x) && shiftDate(x) >= today).sort((a, b) => shiftDate(a).localeCompare(shiftDate(b)) || String(a.start_time || "").localeCompare(String(b.start_time || ""))).slice(0, 4);
      shiftCard = `<div class="m-card"><div class="m-card-title"><span>💼 Next shifts</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" data-mw-new="shift">+ Shift</button></div>
        ${up.map((x) => `<div class="m-row m-work-row" data-mw-shift="${esc(x.id)}"><div class="m-row-main"><div class="m-row-title">${esc(x.job_name || x.role || x.title || "Shift")}</div><div class="m-row-sub">${esc(sd(shiftDate(x)))}${x.start_time ? ` • ${t12(x.start_time)}–${t12(x.end_time)}` : ""}</div></div></div>`).join("") || `<div class="m-muted" style="font-size:12.5px">No upcoming shifts. Tap <strong>+ Shift</strong> to schedule one and see your estimated pay.</div>`}
      </div>`;
    }
    if (on.gig) {
      const c = gigCfg(ctx);
      const all = ctx.tbl("spark_entries").slice().sort((a, b) => String(b.week_start || "").localeCompare(String(a.week_start || "")) || num(b.id) - num(a.id));
      const rows = all.filter((e) => yr(e.week_end || e.week_start) === cur).map((e) => gigCalc(e, c));
      const S = gigSummary(rows);
      kpis.push(`<div class="m-work-kpi" data-mw-seg="gig"><span>${esc(cur)} gig earnings</span><strong class="m-pos">${money(S.gross)}</strong><em>${S.miles.toLocaleString("en-US", { maximumFractionDigits: 0 })} mi • deduction ${money(S.ded)}</em></div>`);
      const recent = all.slice(0, 3);
      gigCard = `<div class="m-card"><div class="m-card-title"><span>🚗 Latest gig entries</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-mw-add-spark">+ Log</button></div>
        ${recent.map((e) => { const p = platInfo(ctx, String(e.platform || "spark")); const r = gigCalc(e, c); return `<div class="m-row m-work-row" data-mw-gig="${esc(e.id)}"><div class="m-row-main"><div class="m-row-title">${esc(p.emoji || "🚗")} ${esc(p.name)}</div><div class="m-row-sub">${esc(sd(e.week_start))}${e.week_end && e.week_end !== e.week_start ? ` – ${esc(sd(e.week_end))}` : ""}</div></div><strong class="m-num m-pos">${money(r.gross)}</strong></div>`; }).join("") || `<div class="m-muted" style="font-size:12.5px">No gig earnings yet. Tap <strong>+ Log</strong> to record a day or week from Spark, DoorDash, Instacart or any other gig app.</div>`}
      </div>`;
    }
    if (on.pay) {
      const stubs = ctx.tbl("paystubs").filter((p) => yr(p.pay_date) === cur);
      const net = stubs.reduce((a, p) => a + num(p.net_pay), 0), gross = stubs.reduce((a, p) => a + num(p.gross_pay), 0);
      kpis.push(`<div class="m-work-kpi" data-mw-seg="pay"><span>Paystubs net (${esc(cur)})</span><strong>${money(net)}</strong><em>${stubs.length} paystub${stubs.length === 1 ? "" : "s"} • gross ${money(gross)}</em></div>`);
    }
    return `<div class="m-card"><div class="m-card-title"><span>💼 Work &amp; Gigs</span></div>
      <div class="m-work-kpis">${kpis.join("")}</div>
      <div class="m-row-sub" style="margin-top:6px">Shift work and gig driving or deliveries in one place. Tap a number to open its tab.</div></div>
      ${shiftCard}${gigCard}`;
  }

  /* ===================== TAB SHELL ===================== */
  function segments(ctx) {
    const out = [];
    const nOn = [!secOff(ctx, "spark"), !secOff(ctx, "work_schedule"), !secOff(ctx, "paystubs")].filter(Boolean).length;
    if (nOn >= 2) out.push(["overview", "📊 Overview"]);
    if (!secOff(ctx, "spark")) out.push(["gig", "🚗 Gig"]);
    if (!secOff(ctx, "work_schedule")) out.push(["shifts", "💼 Shifts"]);
    if (!secOff(ctx, "paystubs")) out.push(["pay", "🧾 Jobs & Pay"]);
    if (!secOff(ctx, "work_schedule")) out.push(["off", "🏖 Time off"]);
    return out;
  }
  function renderTab(ctx) {
    const segs = segments(ctx);
    if (!segs.length) return `<div class="m-card"><div class="m-row-sub">Work, Gig and Paystubs are turned off. Turn them back on in Settings → Apps &amp; Modules. Your data is kept.</div></div>`;
    let cur = ctx.readPref("work_sub", "overview");
    if (!segs.some((s) => s[0] === cur)) cur = segs[0][0];
    // Subtab bar (subtabs.js); falls back to the old chip row if an older cached shell is missing it.
    const plain = (l) => String(l).replace(/^[^\p{L}\p{N}]+/u, "");
    const bar = segs.length < 2 ? "" : window.LLMSubtabs
      ? window.LLMSubtabs.html(segs.map(([k, l]) => ({ label: plain(l), attrs: `data-mw-seg="${k}"`, active: cur === k })), { label: "Work views", sticky: true })
      : `<div class="m-chip-row m-work-seg">${segs.map(([k, l]) => `<button type="button" class="m-chip ${cur === k ? "active" : ""}" data-mw-seg="${k}">${l}</button>`).join("")}</div>`;
    const body = cur === "overview" ? renderOverview(ctx) : cur === "gig" ? renderGig(ctx) : cur === "shifts" ? renderShifts(ctx) : cur === "pay" ? renderPay(ctx) : renderOff(ctx);
    return bar + body;
  }

  function handleClick(target, ctx) {
    const q = (sel) => target.closest(sel);
    let el;
    if (q("[data-mw-depsum]")) { depOpen = !depOpen; return true; }
    if (q("#btn-mw-scan-spark")) { runScan(ctx); return true; }
    if ((el = q("[data-mw-seg]"))) { ctx.savePref("work_sub", el.dataset.mwSeg); resetLimits(); ctx.render(); return true; }
    if ((el = q("[data-mw-gyear]"))) { gigYear = el.dataset.mwGyear; lim.gig = PAGE; ctx.render(); return true; }
    if ((el = q("[data-mw-gplat]"))) { gigPlat = el.dataset.mwGplat; lim.gig = PAGE; ctx.render(); return true; }
    if ((el = q("[data-mw-pyear]"))) { payYear = el.dataset.mwPyear; lim.stub = PAGE; ctx.render(); return true; }
    if ((el = q("[data-mw-pjob]"))) { payJob = el.dataset.mwPjob; lim.stub = PAGE; ctx.render(); return true; }
    if ((el = q("[data-mw-more]"))) { const k = el.dataset.mwMore; lim[k] = (lim[k] || PAGE) + 50; ctx.render(); return true; }
    if ((el = q("[data-mw-odo-dismiss]"))) { setSetting(ctx, "spark_odo_reminder_dismissed_year", el.dataset.mwOdoDismiss || ""); ctx.commitLocalEdit("Odometer reminder hidden until next December"); return true; }
    if ((el = q("[data-mw-odo]"))) { setSetting(ctx, "spark_odo_reminder_done_year", el.dataset.mwOdo || ""); ctx.commitLocalEdit(el.dataset.mwOdo ? "Odometer photo marked recorded 📸" : "Reminder re-opened"); return true; }
    if ((el = q("[data-mw-gig]"))) { openGigSheet(ctx, { id: el.dataset.mwGig }); return true; }
    if ((el = q("[data-mw-shift]"))) { openShiftSheet(ctx, el.dataset.mwShift); return true; }
    if ((el = q("[data-mw-job]"))) { openJobSheet(ctx, el.dataset.mwJob); return true; }
    if ((el = q("[data-mw-stub]"))) { openStubSheet(ctx, el.dataset.mwStub); return true; }
    if ((el = q("[data-mw-off]"))) { openOffSheet(ctx, el.dataset.mwOff); return true; }
    if ((el = q("[data-mw-new]"))) {
      const k = el.dataset.mwNew;
      if (k === "shift") openShiftSheet(ctx); else if (k === "job") openJobSheet(ctx); else if (k === "stub") openStubSheet(ctx); else if (k === "off") openOffSheet(ctx);
      return true;
    }
    return false;
  }

  window.MobileWork = { renderTab, handleClick, repairDedupe: runDedupe, handleChange, openGigSheet, scanDeposits, findDuplicates, _test: { gigCalc, gigSummary, mileRate, calcHours } };
})();
