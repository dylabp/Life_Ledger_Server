/* LifeLedger Mobile PWA — Unified Budget & Goals module + inline detector cards.
 * Uses window.LLBudgetCalc, window.LLCategoryMatcher, window.LLBudgetXlsx (all client-side, E2EE safe).
 * Exposes window.MobileBudgetGoals. */
(function () {
  "use strict";

  const SEC_META = [
    ["income", "Expected Income", "💵", "#00c805"],
    ["fixed_expense", "Fixed & Bills", "↻", "#f59e0b"],
    ["variable_expense", "Variable", "🛒", "#38bdf8"],
    ["debt", "Debt Payments", "💳", "#ef4444"],
    ["savings", "Savings Goals", "◎", "#22c55e"],
  ];
  const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const CHART_COLORS = ["#00c805", "#38bdf8", "#a78bfa", "#f59e0b", "#ec4899", "#64748b"];

  let _tab = null;
  let _year = new Date().getFullYear();
  let _month = new Date().getMonth() + 1;
  let _toggles = { income: true, expenses: true, savings: true, remaining: true };
  let _collapsed = {};

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const money = (n) => {
    const v = Number(n || 0);
    const abs = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return v < 0 ? `-$${abs}` : `$${abs}`;
  };

  function statusPill(st, sec) {
    const inc = sec === "income" || sec === "savings" || sec === "debt";
    const map = {
      met: ["green", inc ? "On Goal" : "Met"],
      on_track: ["green", "On Track"],
      watch: ["amber", "Watch"],
      over: ["red", "Over"],
      under: ["amber", "Behind"],
      unplanned: ["neutral", "Unplanned"],
      idle: ["neutral", "—"],
    };
    const [tone, lbl] = map[st] || ["neutral", "—"];
    return `<span class="m-pill ${tone}" style="font-size:10px;padding:1px 6px">${lbl}</span>`;
  }

  function readSettings(ctx) {
    return {
      budget_shift_late_income: ctx.getMobileSetting("budget_shift_late_income", "false"),
      budget_shift_late_income_day: ctx.getMobileSetting("budget_shift_late_income_day", "21"),
      budget_savings_rate_mode: ctx.getMobileSetting("budget_savings_rate_mode", "allocated"),
      budget_starting_year: ctx.getMobileSetting("budget_starting_year", String(new Date().getFullYear())),
    };
  }

  function computeBundle(ctx) {
    if (!window.LLBudgetCalc) return null;
    const tables = {
      budget_lines: ctx.tbl("budget_lines"),
      budgets: ctx.tbl("budgets"),
      goals: ctx.tbl("goals"),
      accounts: ctx.tbl("accounts"),
      subscriptions: ctx.tbl("subscriptions"),
      transactions: ctx.tbl("transactions"),
      categories: ctx.tbl("categories"),
      category_rules: ctx.tbl("category_rules"),
    };
    return window.LLBudgetCalc.computeDashboard(tables, readSettings(ctx), { year: _year, month: _month });
  }

  function renderTrendSvg(series) {
    const rows = series || [];
    let maxVal = 100;
    for (const r of rows) {
      if (_toggles.income) maxVal = Math.max(maxVal, r.income_actual, r.income_budget);
      if (_toggles.expenses) maxVal = Math.max(maxVal, r.expenses_actual + r.debt_actual, r.expenses_budget + r.debt_budget);
      if (_toggles.savings) maxVal = Math.max(maxVal, r.savings_actual, r.savings_budget);
    }
    const W = 360, H = 148, pL = 32, pR = 6, pT = 8, pB = 22, pw = W - pL - pR, ph = H - pT - pB;
    const y = (v) => pT + ph - (Math.max(0, v) / maxVal) * ph;
    const slot = pw / 12;
    const types = [];
    if (_toggles.income) types.push(["income", "#00c805"]);
    if (_toggles.expenses) types.push(["expenses", "#f59e0b"]);
    if (_toggles.savings) types.push(["savings", "#38bdf8"]);
    const bw = Math.max(3, Math.min(8, (slot - 5) / Math.max(1, types.length)));
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const gx = pL + i * slot + 2;
      const op = r.in_focus ? 1 : 0.32;
      types.forEach(([k, col], j) => {
        const act = k === "expenses" ? (r.expenses_actual + r.debt_actual) : r[`${k}_actual`];
        const bud = k === "expenses" ? (r.expenses_budget + r.debt_budget) : r[`${k}_budget`];
        const x = gx + j * (bw + 1);
        const inB = bud > 0 ? Math.min(act, bud) : act;
        const rem = (_toggles.remaining && bud > act) ? (bud - act) : 0;
        const exc = (bud > 0 && act > bud) ? (act - bud) : 0;
        if (inB > 0) out.push(`<rect x="${x.toFixed(1)}" y="${y(inB).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, y(0) - y(inB)).toFixed(1)}" rx="1" fill="${col}" opacity="${op}"/>`);
        if (rem > 0) out.push(`<rect x="${x.toFixed(1)}" y="${y(inB + rem).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, y(inB) - y(inB + rem)).toFixed(1)}" rx="1" fill="var(--m-border)" opacity="${op}"/>`);
        if (exc > 0) out.push(`<rect x="${x.toFixed(1)}" y="${y(inB + exc).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, y(inB) - y(inB + exc)).toFixed(1)}" rx="1" fill="#ef4444" opacity="${op}"/>`);
      });
      if (i % 2 === 0 || r.in_focus) out.push(`<text x="${(pL + i * slot + slot / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="8.5" font-weight="${r.in_focus ? 700 : 400}" fill="var(--m-muted)">${r.label}</text>`);
    }
    const grid = [0, 0.5, 1].map((f) => {
      const val = maxVal * f, gy = y(val);
      return `<line x1="${pL}" y1="${gy.toFixed(1)}" x2="${W - pR}" y2="${gy.toFixed(1)}" stroke="var(--m-border)" stroke-width="0.6"/><text x="${pL - 3}" y="${(gy + 3).toFixed(1)}" text-anchor="end" font-size="8" fill="var(--m-muted)">$${val >= 1000 ? `${Math.round(val / 1000)}k` : Math.round(val)}</text>`;
    }).join("");
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">${grid}${out.join("")}</svg>`;
  }

  function renderMiniDoughnut(items, title) {
    const list = (items || []).filter((x) => Number(x.value || 0) > 0);
    const total = list.reduce((s, x) => s + Number(x.value), 0);
    if (!total) return "";
    const r = 24, circ = 2 * Math.PI * r;
    let off = 0;
    const segs = list.map((it, i) => {
      const len = Math.max(1, (it.value / total) * circ);
      const h = `<circle cx="32" cy="32" r="${r}" fill="none" stroke="${CHART_COLORS[i % CHART_COLORS.length]}" stroke-width="9" stroke-dasharray="${len.toFixed(1)} ${circ.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}" transform="rotate(-90 32 32)"/>`;
      off += len; return h;
    }).join("");
    return `<div class="m-card" style="padding:10px 12px">
      <div class="m-row-sub" style="font-weight:700;margin-bottom:6px">${esc(title)} · ${money(total)}</div>
      <div style="display:flex;align-items:center;gap:10px">
        <svg viewBox="0 0 64 64" width="58" height="58" style="flex:none">${segs}</svg>
        <div style="flex:1;min-width:0">${list.map((it, i) => `<div style="display:flex;justify-content:space-between;font-size:11.5px;gap:6px"><span style="display:flex;align-items:center;gap:5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span style="width:7px;height:7px;border-radius:50%;background:${CHART_COLORS[i % CHART_COLORS.length]};flex:none"></span>${esc(it.label)}</span><span class="m-num m-muted">${money(it.value)}</span></div>`).join("")}</div>
      </div>
    </div>`;
  }

  function renderSummary(b, ctx) {
    const s = b.summary || {}, p = b.period || {};
    const goals = (b.goals && b.goals.goals) || [];
    const almost = goals.filter((g) => !g.is_completed && g.progress_pct >= 85);
    const secHtml = SEC_META.map(([sec, title, ico, col]) => {
      const rows = (b.sections && b.sections[sec]) || [];
      if (!rows.length) return "";
      const secT = rows.reduce((a, r) => a + Number(r.target || 0), 0);
      const secA = rows.reduce((a, r) => a + Number(r.actual || 0), 0);
      const isGoodOver = sec === "income" || sec === "savings" || sec === "debt";
      return `<div class="m-card" style="border-top:3px solid ${col}">
        <div class="m-card-title"><span>${ico} ${esc(title)}</span><span class="m-num m-muted" style="font-size:12px">${money(secA)} / ${money(secT)}</span></div>
        ${rows.map((r) => {
          const pct = r.pct_complete == null ? 0 : Math.min(100, r.pct_complete);
          const barCol = r.status === "over" ? "#ef4444" : (r.status === "watch" || r.status === "under") ? "#f59e0b" : col;
          const delta = r.target > 0 ? (r.excess > 0 ? `${money(r.excess)} ${isGoodOver ? "above" : "over"}` : `${money(r.remaining)} left`) : "No target";
          return `<div class="m-row" style="flex-direction:column;align-items:stretch;gap:4px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
              <strong style="font-size:13px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.name)}</strong>
              <span style="display:flex;align-items:center;gap:5px;flex:none"><span class="m-num" style="font-size:12px">${money(r.actual)}</span>${statusPill(r.status, r.section)}</span>
            </div>
            <div class="m-progress" style="height:6px"><div style="width:${r.target > 0 ? pct : 0}%;background:${barCol};height:100%;border-radius:4px"></div></div>
            <div class="m-row-sub" style="display:flex;justify-content:space-between"><span>${delta}</span><span>${r.target > 0 ? `${r.pct_complete}% of ${money(r.target)}` : ""}</span></div>
          </div>`;
        }).join("")}
      </div>`;
    }).join("");

    const nudges = almost.length ? `<div class="m-card" style="border-left:3px solid #22c55e"><div class="m-card-title"><span>🎯 Almost There</span></div>${almost.map((g) => `<div class="m-row-sub">${esc(g.name)} is at <strong>${Math.round(g.progress_pct)}%</strong> (${money(g.remaining_amount)} to go)!</div>`).join("")}</div>` : "";
    return `
      <div class="m-hstrip">
        <div class="m-hstat"><div class="m-hstat-lbl">Income</div><div class="m-hstat-val m-pos">${money(s.actual_income)}</div></div>
        <div class="m-hstat"><div class="m-hstat-lbl">Total Out</div><div class="m-hstat-val">${money(s.actual_total_out)}</div></div>
        <div class="m-hstat"><div class="m-hstat-lbl">Leftover</div><div class="m-hstat-val ${s.actual_balance >= 0 ? "m-pos" : "m-neg"}">${money(s.actual_balance)}</div></div>
        <div class="m-hstat"><div class="m-hstat-lbl">Save %</div><div class="m-hstat-val">${s.savings_rate == null ? "—" : `${s.savings_rate}%`}</div></div>
      </div>
      ${nudges}
      <div class="m-card">
        <div class="m-card-title"><span>📊 ${p.year} Trend</span><span class="m-muted" style="font-size:11px">${p.pct_elapsed || 0}% elapsed</span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:11px;margin-bottom:6px">
          ${[["income", "Income"], ["expenses", "Exp/Debt"], ["savings", "Savings"], ["remaining", "Rem."]].map(([k, l]) => `<label style="display:flex;align-items:center;gap:3px"><input type="checkbox" data-m-bg-tog="${k}" ${_toggles[k] ? "checked" : ""} />${l}</label>`).join("")}
        </div>
        ${renderTrendSvg(b.monthly_series)}
      </div>
      ${renderMiniDoughnut(b.doughnuts && b.doughnuts.income, "Income Mix")}
      ${renderMiniDoughnut(b.doughnuts && b.doughnuts.expenses, "Spending & Debt Mix")}
      ${renderMiniDoughnut(b.doughnuts && b.doughnuts.savings, "Savings Mix")}
      ${secHtml || `<div class="m-card"><div class="m-muted" style="font-size:13px;text-align:center;padding:10px">No budget targets yet — switch to <strong>Plan</strong> or import your .xlsx sheet.</div></div>`}
    `;
  }

  function renderPlan(b, ctx) {
    const s = b.summary || {}, ss = b.sync_sources || {};
    const goals = (b.goals && b.goals.goals) || [];
    const tbaCls = s.to_be_allocated > 0.01 ? "m-pos" : s.to_be_allocated < -0.01 ? "m-neg" : "";
    const goalListHtml = goals.length ? goals.map((g) => {
      const cur = Number(g.current_amount || 0), tgt = Number(g.target_amount || 0);
      const p = tgt > 0 ? Math.max(0, Math.min(100, Math.round((cur / tgt) * 100))) : 0;
      const rem = Math.max(0, tgt - cur);
      return `<div class="m-row" style="flex-direction:column;align-items:stretch;gap:5px">
        <div style="display:flex;justify-content:space-between;align-items:center"><strong style="font-size:13.5px">${esc(g.icon || "🎯")} ${esc(g.name)}</strong><span class="m-num" style="font-size:12.5px">${money(cur)} / ${money(tgt)} (${p}%)</span></div>
        <div class="m-progress" style="height:7px"><div style="width:${p}%;background:${esc(g.color || "#00c805")};height:100%;border-radius:4px"></div></div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><span class="m-row-sub">${rem > 0 ? `${money(rem)} left` : "Goal reached!"}${g.monthly_needed ? ` · ${money(g.monthly_needed)}/mo` : ""}</span><span style="display:flex;gap:5px"><button type="button" class="m-btn sm" style="min-height:26px;font-size:11px" data-goal-bump="${g.id}|25">+$25</button><button type="button" class="m-btn sm" style="min-height:26px;font-size:11px" data-goal-bump="${g.id}|100">+$100</button></span></div>
      </div>`;
    }).join("") : `<div class="m-row-sub" style="padding:6px 0">No goals yet — tap + Goal above.</div>`;

    const secCards = SEC_META.map(([sec, title, ico, col]) => {
      const rows = ((b.sections && b.sections[sec]) || []).filter((r) => !r.is_unplanned);
      const sum = rows.reduce((a, r) => a + Number(r.target || 0), 0);
      const open = !_collapsed[sec];
      return `<div class="m-card" style="border-top:3px solid ${col}">
        <div class="m-card-title" data-m-bg-sec="${sec}" style="cursor:pointer">
          <span>${open ? "▾" : "▸"} ${ico} ${esc(title)}</span>
          <span style="display:flex;gap:6px;align-items:center"><span class="m-num m-muted" style="font-size:12px">${money(sum)}</span>${sec === "savings" ? `<button type="button" class="m-btn sm" style="min-height:26px;padding:2px 8px;font-size:11px" id="btn-goal-add">+ Goal</button>` : ""}<button type="button" class="m-btn sm" style="min-height:26px;padding:2px 8px;font-size:11px" data-m-bg-add="${sec}">+ Line</button></span>
        </div>
        ${open ? `
          ${rows.map((r) => `<div class="m-row" ${r.is_virtual_legacy ? `data-m-bg-promote="${esc(r.category)}|${esc(r.section)}|${r.monthly_target}"` : `data-m-bg-edit="${r.id}"`} style="cursor:pointer">
            <div class="m-row-main"><div class="m-row-title">${esc(r.name)}${r.has_override ? ` <span class="m-pill blue" style="font-size:9px;padding:1px 4px">custom</span>` : ""}</div><div class="m-row-sub">${esc(r.category)}${r.notes ? ` · ${esc(r.notes)}` : ""}</div></div>
            <strong class="m-num">${money(r.monthly_target)}/mo</strong>
          </div>`).join("") || `<div class="m-row-sub" style="padding:4px 0">No lines yet.</div>`}
          ${sec === "savings" ? `<div style="border-top:1px solid var(--m-border);margin-top:6px;padding-top:6px">${goalListHtml}</div>` : ""}
        ` : ""}
      </div>`;
    }).join("");

    const canPull = (ss.subscriptions || []).length + (ss.debts || []).length + (ss.goals || []).length;
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>${Math.abs(s.to_be_allocated) <= 0.01 ? "Every Dollar Allocated ✓" : (s.to_be_allocated > 0 ? "Left to Allocate" : "Over-Allocated")}</span></div>
        <div class="m-hero-val ${tbaCls}">${money(s.to_be_allocated)}</div>
        <div class="m-row-sub">Income ${money(s.planned_income)} − Out ${money(s.planned_total_out)}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
          ${canPull ? `<button type="button" class="m-btn sm primary" data-m-bg-sync="all">↻ Pull Bills, Debts &amp; Goals (${canPull})</button>` : ""}
          <button type="button" class="m-btn sm" id="btn-m-bg-xlsx">⇪ Import .xlsx</button>
          <input type="file" id="inp-m-bg-xlsx" accept=".xlsx" style="display:none" />
        </div>
      </div>
      ${secCards}
    `;
  }

  function renderAssign(b, ctx) {
    const txns = b.unassigned_txns || [];
    const cats = ctx.tbl("categories").map((c) => c.name).filter(Boolean);
    const lines = [];
    SEC_META.forEach(([sec, label]) => ((b.sections && b.sections[sec]) || []).filter((r) => r.id && r.id > 0).forEach((r) => lines.push({ id: r.id, name: r.name, label })));
    const highCount = txns.filter((t) => t.suggestion && t.suggestion.confidence === "high").length;
    const opts = (sel) => cats.map((c) => `<option value="${esc(c)}" ${c.toLowerCase() === String(sel || "").toLowerCase() ? "selected" : ""}>${esc(c)}</option>`).join("");
    return `
      <div class="m-card">
        <div class="m-card-title"><span>🏷 Assign Transactions</span>${highCount ? `<button type="button" class="m-btn sm primary" id="btn-m-bg-apply-high" style="min-height:26px;font-size:11px">Apply ${highCount} High-Conf.</button>` : ""}</div>
        <div class="m-row-sub">Assign synced/imported deposits &amp; charges. Check Remember to auto-match future transactions.</div>
      </div>
      ${txns.length ? txns.slice(0, 30).map((t) => {
        const s = t.suggestion;
        const pre = (s && s.suggested_category) || t.category;
        const pat = (s && s.suggested_pattern) || (window.LLCategoryMatcher ? window.LLCategoryMatcher.suggestPatternFromTx(t) : "");
        return `<div class="m-card m-bg-asg-card" data-tx-id="${t.id}" style="padding:10px 12px">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
            <div style="min-width:0;flex:1"><div style="font-weight:700;font-size:13px">${esc(t.merchant || t.description)}</div><div class="m-row-sub">${esc(t.date)} · ${esc(t.source)}</div>${s ? `<div style="margin-top:2px"><span class="m-pill ${s.confidence === "high" ? "green" : "amber"}" style="font-size:9.5px;padding:1px 5px">Sug: ${esc(s.suggested_category)}</span> <span class="m-row-sub">${esc(s.reason)}</span></div>` : ""}</div>
            <strong class="m-num ${t.type === "income" ? "m-pos" : "m-neg"}">${t.type === "income" ? "+" : "−"}${money(t.amount)}</strong>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center">
            <select class="m-input m-bg-cat" style="flex:1;min-width:130px">${opts(pre)}</select>
            ${lines.length ? `<select class="m-input m-bg-line" style="flex:1;min-width:120px"><option value="">No line</option>${lines.map((l) => `<option value="${l.id}" ${s && s.budget_line_id === l.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select>` : ""}
          </div>
          <div style="display:flex;gap:6px;align-items:center;margin-top:6px">
            <input class="m-input m-bg-pat" value="${esc(pat)}" placeholder="Rule keyword" style="flex:1;min-width:0" />
            <label style="display:flex;align-items:center;gap:4px;font-size:11.5px;flex:none"><input type="checkbox" class="m-bg-rem" checked />Save rule</label>
            <button type="button" class="m-btn sm primary m-bg-asg-save" style="flex:none">Assign</button>
          </div>
        </div>`;
      }).join("") : `<div class="m-card"><div class="m-muted" style="text-align:center;font-size:13px;padding:10px">All caught up! ✓</div></div>`}
    `;
  }

  function renderTab(ctx) {
    const b = computeBundle(ctx);
    if (!b) return `<div class="m-card"><div class="m-row-sub">Budget engine unavailable.</div></div>`;
    if (!_tab) _tab = b.summary.has_plan ? "summary" : "plan";
    const subHtml = window.LLMSubtabs.html([
      { label: "Summary", attrs: 'data-m-bg-tab="summary"', active: _tab === "summary" },
      { label: "Plan", attrs: 'data-m-bg-tab="plan"', active: _tab === "plan" },
      { label: b.summary.unassigned_count ? `Assign (${b.summary.unassigned_count})` : "Assign", attrs: 'data-m-bg-tab="assign"', active: _tab === "assign" },
    ], { label: "Budget & Goals views", sticky: true });
    const shiftOn = Boolean(b.settings.budget_shift_late_income);
    const bar = `<div style="display:flex;gap:6px;align-items:center;justify-content:space-between;margin:8px 0 10px">
      <div style="display:flex;gap:6px;flex:1">
        <select id="m-bg-mo" class="m-input" style="flex:1"><option value="year" ${_month === "year" ? "selected" : ""}>Total Year</option>${MONTH_ABBR.map((m, i) => `<option value="${i + 1}" ${_month === i + 1 ? "selected" : ""}>${m}</option>`).join("")}</select>
        <select id="m-bg-yr" class="m-input" style="width:82px">${[_year - 1, _year, _year + 1].map((y) => `<option value="${y}" ${_year === y ? "selected" : ""}>${y}</option>`).join("")}</select>
      </div>
      <button type="button" class="m-btn sm" id="btn-m-bg-opts" title="Late-income shift & savings rate">${shiftOn ? "⚙ Shift On" : "⚙"}</button>
    </div>`;
    return subHtml + bar + (_tab === "summary" ? renderSummary(b, ctx) : _tab === "plan" ? renderPlan(b, ctx) : renderAssign(b, ctx));
  }

  function openLineSheet(existing, secDef, ctx) {
    const cats = ctx.tbl("categories").map((c) => c.name).filter(Boolean);
    const ln = existing || { section: secDef || "variable_expense", name: "", category: cats[0] || "Other", monthly_target: 0, notes: "" };
    ctx.openSheet(`
      <div class="m-sheet-title">${existing && existing.id > 0 ? "Edit Budget Line" : "Add Budget Line"}</div>
      <form id="m-bg-line-form" class="m-form">
        <label class="m-field"><span>Name</span><input class="m-input" name="name" required value="${esc(ln.name)}" /></label>
        <label class="m-field"><span>Section</span><select class="m-input" name="section">${SEC_META.map(([k, l]) => `<option value="${k}" ${ln.section === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        <label class="m-field"><span>Category</span><select class="m-input" name="category">${cats.map((c) => `<option value="${esc(c)}" ${c.toLowerCase() === String(ln.category || "").toLowerCase() ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
        <label class="m-field"><span>Monthly Target ($)</span><input class="m-input" type="number" step="0.01" min="0" name="monthly_target" value="${esc(ln.monthly_target || 0)}" /></label>
        <label class="m-field"><span>Notes</span><input class="m-input" name="notes" value="${esc(ln.notes || "")}" /></label>
        <div style="display:flex;gap:8px;margin-top:8px">
          ${existing && existing.id > 0 ? `<button type="button" class="m-btn danger" id="btn-m-bg-del" style="flex:1">Delete</button>` : ""}
          <button type="submit" class="m-btn primary" style="flex:2">Save</button>
        </div>
      </form>
    `);
    const f = document.getElementById("m-bg-line-form");
    if (f) f.onsubmit = async (e) => {
      e.preventDefault();
      const arr = ctx.ensureTable("budget_lines");
      const data = {
        name: String(f.name.value || "").trim(),
        section: f.section.value,
        category: f.category.value,
        monthly_target: Math.max(0, Math.round(Number(f.monthly_target.value || 0) * 100) / 100),
        notes: String(f.notes.value || "").trim(),
        is_active: 1,
        updated_at: new Date().toISOString(),
      };
      if (!data.name) return;
      if (existing && existing.id > 0) {
        const idx = arr.findIndex((x) => Number(x.id) === Number(existing.id));
        if (idx >= 0) Object.assign(arr[idx], data);
      } else {
        arr.push(Object.assign({ id: ctx.nextId(arr), month_overrides_json: "{}", sort_order: 50, linked_goal_id: null, linked_account_id: null, linked_subscription_id: null, created_at: new Date().toISOString() }, data));
      }
      ctx.closeSheet();
      await ctx.commitLocalEdit(existing && existing.id > 0 ? "Budget line updated ✓" : "Budget line added ✓");
    };
    const dBtn = document.getElementById("btn-m-bg-del");
    if (dBtn && existing && existing.id > 0) dBtn.onclick = async () => {
      const arr = ctx.ensureTable("budget_lines");
      const idx = arr.findIndex((x) => Number(x.id) === Number(existing.id));
      if (idx >= 0) arr.splice(idx, 1);
      ctx.closeSheet();
      await ctx.commitLocalEdit("Budget line deleted");
    };
  }

  function openOptionsSheet(ctx) {
    const s = readSettings(ctx);
    ctx.openSheet(`
      <div class="m-sheet-title">Budget Options</div>
      <form id="m-bg-opt-form" class="m-form">
        <label class="m-toggle-row"><input type="checkbox" name="shift" ${String(s.budget_shift_late_income) === "true" || s.budget_shift_late_income === "1" ? "checked" : ""} /><span>Shift late income to next month</span></label>
        <label class="m-field"><span>Starting day of month</span><input class="m-input" type="number" min="1" max="28" name="day" value="${esc(s.budget_shift_late_income_day || 21)}" /></label>
        <label class="m-field"><span>Savings rate formula</span><select class="m-input" name="sr"><option value="allocated" ${s.budget_savings_rate_mode !== "unspent" ? "selected" : ""}>Savings / Income</option><option value="unspent" ${s.budget_savings_rate_mode === "unspent" ? "selected" : ""}>(Income − Expenses) / Income</option></select></label>
        <button type="submit" class="m-btn primary" style="margin-top:8px">Save Options</button>
      </form>
    `);
    const f = document.getElementById("m-bg-opt-form");
    if (f) f.onsubmit = async (e) => {
      e.preventDefault();
      ctx.setMobileSetting("budget_shift_late_income", f.shift.checked ? "true" : "false");
      ctx.setMobileSetting("budget_shift_late_income_day", String(Math.max(1, Math.min(28, Number(f.day.value || 21)))));
      ctx.setMobileSetting("budget_savings_rate_mode", f.sr.value);
      ctx.closeSheet();
      ctx.toast("Budget options saved ✓");
      ctx.render();
    };
  }

  function handleClick(target, ctx) {
    const tb = target.closest("[data-m-bg-tab]");
    if (tb) { _tab = tb.dataset.mBgTab; ctx.render(); return true; }
    const sc = target.closest("[data-m-bg-sec]");
    if (sc && !target.closest("button")) { const k = sc.dataset.mBgSec; _collapsed[k] = !_collapsed[k]; ctx.render(); return true; }
    const addBtn = target.closest("[data-m-bg-add]");
    if (addBtn) { openLineSheet(null, addBtn.dataset.mBgAdd, ctx); return true; }
    const edBtn = target.closest("[data-m-bg-edit]");
    if (edBtn) {
      const hit = ctx.tbl("budget_lines").find((x) => Number(x.id) === Number(edBtn.dataset.mBgEdit));
      if (hit) openLineSheet(hit, hit.section, ctx);
      return true;
    }
    const pr = target.closest("[data-m-bg-promote]");
    if (pr) {
      const [cat, sec, amt] = pr.dataset.mBgPromote.split("|");
      openLineSheet({ name: cat, category: cat, section: sec, monthly_target: Number(amt || 0) }, sec, ctx);
      return true;
    }
    if (target.closest("#btn-m-bg-opts")) { openOptionsSheet(ctx); return true; }
    const syn = target.closest("[data-m-bg-sync]");
    if (syn) {
      (async () => {
        const b = computeBundle(ctx);
        const arr = ctx.ensureTable("budget_lines");
        let added = 0;
        for (const sub of (b.sync_sources.subscriptions || [])) {
          arr.push({ id: ctx.nextId(arr), name: sub.name, section: "fixed_expense", category: sub.category, monthly_target: sub.monthly_amount, month_overrides_json: "{}", linked_subscription_id: sub.id, linked_account_id: null, linked_goal_id: null, is_active: 1, sort_order: 40, notes: "Linked from Bills" });
          added++;
        }
        for (const d of (b.sync_sources.debts || [])) {
          arr.push({ id: ctx.nextId(arr), name: d.name, section: "debt", category: d.type === "credit_card" ? "Credit Card Payment" : "Loan Payment", monthly_target: d.monthly_payment, month_overrides_json: "{}", linked_account_id: d.id, linked_goal_id: null, linked_subscription_id: null, is_active: 1, sort_order: 60, notes: "Linked from Debts" });
          added++;
        }
        for (const g of (b.sync_sources.goals || [])) {
          arr.push({ id: ctx.nextId(arr), name: g.name, section: "savings", category: "Savings", monthly_target: g.monthly_needed, month_overrides_json: "{}", linked_goal_id: g.id, linked_account_id: g.linked_account_id || null, linked_subscription_id: null, is_active: 1, sort_order: 80, notes: "Linked from Goals" });
          added++;
        }
        await ctx.commitLocalEdit(added ? `Linked ${added} item(s) ✓` : "All items already linked.");
      })();
      return true;
    }
    if (target.closest("#btn-m-bg-xlsx")) {
      const inp = document.getElementById("inp-m-bg-xlsx");
      if (inp) inp.click();
      return true;
    }
    const asgBtn = target.closest(".m-bg-asg-save");
    if (asgBtn) {
      const card = asgBtn.closest(".m-bg-asg-card");
      if (!card) return true;
      (async () => {
        const txId = card.dataset.txId;
        const cat = card.querySelector(".m-bg-cat")?.value || "Other";
        const bl = card.querySelector(".m-bg-line")?.value || "";
        const pat = (card.querySelector(".m-bg-pat")?.value || "").trim().toLowerCase();
        const rem = Boolean(card.querySelector(".m-bg-rem")?.checked);
        const tx = ctx.tbl("transactions").find((x) => String(x.id) === String(txId));
        if (tx) { tx.category = cat; tx.manual_override = 1; }
        if (rem && pat) {
          const rules = ctx.ensureTable("category_rules");
          rules.push({ id: ctx.nextId(rules), pattern: pat, keyword: pat, category: cat, tx_type: tx && ["income", "expense", "payment"].includes(tx.type) ? tx.type : "", match_type: "contains", budget_line_id: bl ? Number(bl) : null, source: "learned", priority: 90, enabled: 1 });
        }
        await ctx.commitLocalEdit(`Assigned → ${cat}${rem && pat ? " & saved rule" : ""} ✓`);
      })();
      return true;
    }
    if (target.closest("#btn-m-bg-apply-high")) {
      (async () => {
        const b = computeBundle(ctx);
        const txns = ctx.tbl("transactions");
        let n = 0;
        for (const u of (b.unassigned_txns || [])) {
          if (u.suggestion && u.suggestion.confidence === "high") {
            const tx = txns.find((x) => String(x.id) === String(u.id));
            if (tx && Number(tx.manual_override || 0) !== 1) { tx.category = u.suggestion.suggested_category; n++; }
          }
        }
        await ctx.commitLocalEdit(`Applied ${n} categorization(s) ✓`);
      })();
      return true;
    }
    return false;
  }

  function handleChange(t, ctx) {
    if (t.id === "m-bg-mo") { _month = t.value === "year" ? "year" : Number(t.value); ctx.render(); return true; }
    if (t.id === "m-bg-yr") { _year = Number(t.value); ctx.render(); return true; }
    if (t.dataset && t.dataset.mBgTog) { _toggles[t.dataset.mBgTog] = t.checked; ctx.render(); return true; }
    if (t.id === "inp-m-bg-xlsx" && t.files && t.files[0]) {
      const file = t.files[0];
      (async () => {
        try {
          if (!window.LLBudgetXlsx) throw new Error("Excel parser unavailable.");
          const buf = await file.arrayBuffer();
          const prev = await window.LLBudgetXlsx.parseFile(buf, file.name, ctx.tbl("categories"));
          const lines = prev.lines || [];
          ctx.openSheet(`
            <div class="m-sheet-title">Preview Excel Import</div>
            <div class="m-row-sub" style="margin-bottom:8px">${esc(prev.filename)}</div>
            ${(prev.warnings || []).map((w) => `<div class="m-row-sub" style="padding:6px 8px;border-left:3px solid #f59e0b;margin-bottom:6px">${esc(w)}</div>`).join("")}
            <div style="max-height:220px;overflow:auto;margin-bottom:10px">${lines.map((l) => `<div class="m-row"><span><strong>${esc(l.name)}</strong> <span class="m-pill neutral" style="font-size:9.5px">${esc(l.section)}</span></span><span class="m-num">${money(l.monthly_target)}</span></div>`).join("") || `<div class="m-row-sub">No filled-in rows found.</div>`}</div>
            <div style="display:flex;gap:8px"><button type="button" class="m-btn" id="m-bg-imp-no" style="flex:1">Cancel</button><button type="button" class="m-btn primary" id="m-bg-imp-yes" style="flex:2" ${lines.length || Object.keys(prev.settings || {}).length ? "" : "disabled"}>Import</button></div>
          `);
          document.getElementById("m-bg-imp-no")?.addEventListener("click", () => ctx.closeSheet());
          document.getElementById("m-bg-imp-yes")?.addEventListener("click", async () => {
            Object.entries(prev.settings || {}).forEach(([k, v]) => ctx.setMobileSetting(k, String(v)));
            const bls = ctx.ensureTable("budget_lines");
            const cats = ctx.ensureTable("categories");
            lines.forEach((l) => {
              if (!cats.some((c) => String(c.name || "").toLowerCase() === l.category.toLowerCase())) {
                cats.push({ id: ctx.nextId(cats), name: l.category, icon: "🏷", color_hex: "#3b82f6", cat_group: l.section === "income" ? "income" : l.section === "savings" ? "savings" : l.section === "debt" ? "debt" : l.section === "fixed_expense" ? "bills" : "spending", is_fixed: l.section === "fixed_expense" || l.section === "debt" ? 1 : 0, is_system: 0 });
              }
              bls.push({ id: ctx.nextId(bls), name: l.name, section: l.section, category: l.category, monthly_target: l.monthly_target, month_overrides_json: JSON.stringify(l.month_overrides || {}), is_active: 1, sort_order: 50, notes: "Imported from Excel" });
            });
            ctx.closeSheet();
            await ctx.commitLocalEdit(`Imported ${lines.length} budget line(s) ✓`);
          });
        } catch (err) { ctx.toast(err.message || "Could not read Excel file", true); }
        t.value = "";
      })();
      return true;
    }
    return false;
  }

  function renderInlineBillsCard(ctx) {
    const M = window.LLCategoryMatcher;
    if (!M) return "";
    const txns = ctx.tbl("transactions");
    const subs = ctx.tbl("subscriptions");
    const subKeys = new Set(subs.map((s) => M.normalizeMerchantKey(s.name, s.vendor || "").key).filter(Boolean));
    const groups = new Map();
    for (const tx of txns) {
      if (tx.is_transfer || String(tx.type || "").toLowerCase() !== "expense" || !tx.date) continue;
      const { key, display } = M.normalizeMerchantKey(tx.merchant, tx.description);
      if (!key || subKeys.has(key)) continue;
      if (!groups.has(key)) groups.set(key, { name: display, dates: [], amts: [] });
      const g = groups.get(key);
      g.dates.push(String(tx.date).slice(0, 10));
      g.amts.push(Math.abs(Number(tx.amount || 0)));
    }
    let found = 0;
    for (const g of groups.values()) {
      if (g.dates.length < 3) continue;
      const uniq = Array.from(new Set(g.dates)).sort();
      if (uniq.length < 3) continue;
      const gaps = [];
      for (let i = 1; i < uniq.length; i++) gaps.push((new Date(uniq[i]) - new Date(uniq[i - 1])) / 86400000);
      const med = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
      if ((med >= 5 && med <= 9) || (med >= 12 && med <= 17) || (med >= 25 && med <= 36)) found++;
    }
    if (!found) return "";
    return `<div class="m-card" style="border-left:3px solid #38bdf8"><div class="m-card-title"><span>🔄 ${found} repeating charge${found === 1 ? "" : "s"} spotted</span><button type="button" class="m-pill blue" style="border:none;cursor:pointer" data-m-money-detectors="1">Review ›</button></div><div class="m-row-sub">Found in your transaction history — tap to track in Bills &amp; Subs.</div></div>`;
  }

  function renderInlineLedgerCard(ctx) {
    const M = window.LLCategoryMatcher;
    if (!M) return "";
    const txns = ctx.tbl("transactions").slice(0, 300);
    const rules = ctx.tbl("category_rules");
    const profiles = M.buildMerchantProfiles(txns);
    let sugCount = 0;
    for (const tx of txns) if (M.suggestForTx(tx, rules, profiles)) sugCount++;
    if (!sugCount) return "";
    return `<div class="m-card" style="border-left:3px solid #f59e0b"><div class="m-card-title"><span>🏷 ${sugCount} uncategorized suggestion${sugCount === 1 ? "" : "s"}</span><button type="button" class="m-pill amber" style="border:none;cursor:pointer" data-m-tab="goals">Assign ›</button></div><div class="m-row-sub">Ready from your saved rules &amp; past spending history.</div></div>`;
  }

  window.MobileBudgetGoals = { renderTab, handleClick, handleChange, renderInlineBillsCard, renderInlineLedgerCard };
})();
