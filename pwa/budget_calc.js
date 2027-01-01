/* LifeLedger — pure client-side Unified Budget & Goals computation engine.
 * Mirrors backend/budget_engine.py so Mobile PWA computes everything locally on-device with zero server plaintext.
 * Exposes window.LLBudgetCalc. */
(function (root) {
  "use strict";

  const SECTIONS = ["income", "fixed_expense", "variable_expense", "debt", "savings"];
  const DEBT_TYPES = new Set(["credit_card", "auto_loan", "student_loan", "personal_loan", "mortgage", "pay_in_4", "loan", "debt", "medical_debt"]);
  const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const INV_CATS = new Set(["investment", "ira", "401k", "brokerage", "retirement", "crypto"]);
  const WEEKS_PER_MONTH = 52 / 12;

  function monthlyEquiv(amount, freq, customDays) {
    const a = Number(amount || 0);
    const f = String(freq || "monthly").toLowerCase();
    if (f === "weekly") return a * (52 / 12);
    if (f === "biweekly") return a * (26 / 12);
    if (f === "quarterly") return a / 3;
    if (f === "semiannual") return a / 6;
    if (f === "annual" || f === "yearly") return a / 12;
    if (f === "custom_days") return a * (30.4375 / Math.max(1, Number(customDays || 30)));
    return a;
  }

  function effectiveYm(dateStr, txType, shiftOn, shiftDay) {
    const s = String(dateStr || "").trim().slice(0, 10);
    if (s.length < 7) return "";
    const ym = s.slice(0, 7);
    if (shiftOn && ["income", "deposit", "paycheck"].includes(String(txType || "").toLowerCase()) && s.length === 10) {
      const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
      if (d >= shiftDay) {
        const ny = m === 12 ? y + 1 : y;
        const nm = m === 12 ? 1 : m + 1;
        return `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}`;
      }
    }
    return ym;
  }

  function parseOverrides(raw) {
    if (!raw) return {};
    let src = raw;
    if (typeof raw === "string") {
      try { src = JSON.parse(raw || "{}"); } catch { return {}; }
    }
    if (!src || typeof src !== "object") return {};
    const out = {};
    for (const [k, v] of Object.entries(src)) {
      const ks = String(k).slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ks) && Number.isFinite(Number(v))) out[ks] = Math.max(0, Math.round(Number(v) * 100) / 100);
    }
    return out;
  }

  function targetForYm(line, ym) {
    const ov = line._overrides || {};
    if (Object.prototype.hasOwnProperty.call(ov, ym)) return [Number(ov[ym] || 0), true];
    return [Number(line.monthly_target || 0), false];
  }

  function targetForPeriod(line, year, month) {
    if (month != null) return targetForYm(line, `${year}-${String(month).padStart(2, "0")}`);
    let sum = 0, anyOv = false;
    for (let m = 1; m <= 12; m++) {
      const [t, o] = targetForYm(line, `${year}-${String(m).padStart(2, "0")}`);
      sum += t;
      if (o) anyOv = true;
    }
    return [Math.round(sum * 100) / 100, anyOv];
  }

  function lineStatus(sec, target, actual, pctElapsed) {
    if (target <= 0 && actual <= 0) return ["idle", null];
    if (target <= 0) return [["income", "savings", "debt"].includes(sec) ? "met" : "watch", null];
    const pct = (actual / target) * 100;
    const delta = Math.round((pct - pctElapsed) * 10) / 10;
    if (["income", "savings", "debt"].includes(sec)) {
      if (pct >= 100) return ["met", delta];
      if (pct >= Math.max(0, pctElapsed - 12)) return ["on_track", delta];
      if (pct >= Math.max(0, pctElapsed - 30)) return ["watch", delta];
      return ["under", delta];
    }
    if (pct > 100) return ["over", delta];
    if (pct >= Math.max(90, pctElapsed + 15)) return ["watch", delta];
    return ["on_track", delta];
  }

  function topDoughnut(items) {
    const ranked = (items || []).filter((x) => Number(x.actual || 0) > 0).sort((a, b) => b.actual - a.actual);
    const top = ranked.slice(0, 5).map((x) => ({ label: x.name, value: Math.round(x.actual * 100) / 100 }));
    const other = ranked.slice(5).reduce((s, x) => s + Number(x.actual || 0), 0);
    if (other > 0.01) top.push({ label: "Other", value: Math.round(other * 100) / 100 });
    return top;
  }

  function computeDashboard(tables, settings, opts = {}) {
    const now = new Date();
    const yr = Number(opts.year || now.getFullYear());
    const isYear = opts.month == null || opts.month === "year" || opts.month === "all";
    const mo = isYear ? null : Math.max(1, Math.min(12, Number(opts.month)));
    const s = settings || {};
    const shiftOn = String(s.budget_shift_late_income || "false").toLowerCase() === "true" || s.budget_shift_late_income === "1";
    const shiftDay = Math.max(1, Math.min(28, Number(s.budget_shift_late_income_day || 21) || 21));
    const srMode = String(s.budget_savings_rate_mode || "allocated").toLowerCase() === "unspent" ? "unspent" : "allocated";
    const cfg = {
      budget_shift_late_income: shiftOn,
      budget_shift_late_income_day: shiftDay,
      budget_savings_rate_mode: srMode,
      budget_starting_year: Number(s.budget_starting_year || now.getFullYear()) || now.getFullYear(),
    };

    const daysInPeriod = isYear ? (((yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0) ? 366 : 365) : new Date(yr, mo, 0).getDate();
    let daysPassed = daysInPeriod;
    if (isYear) {
      if (yr > now.getFullYear()) daysPassed = 0;
      else if (yr === now.getFullYear()) daysPassed = Math.floor((now - new Date(yr, 0, 0)) / 86400000);
    } else {
      const curKey = now.getFullYear() * 12 + (now.getMonth() + 1);
      const selKey = yr * 12 + mo;
      if (selKey > curKey) daysPassed = 0;
      else if (selKey === curKey) daysPassed = now.getDate();
    }
    const pctElapsed = daysInPeriod ? Math.round((daysPassed / daysInPeriod) * 1000) / 10 : 0;
    const periodLabel = isYear ? `${yr} (Total Year)` : `${MONTH_NAMES[mo - 1]} ${yr}`;

    const catMeta = new Map();
    for (const c of (tables.categories || [])) catMeta.set(String(c.name || "").trim().toLowerCase(), c);

    const rawLines = (tables.budget_lines || [])
      .filter((ln) => ln.is_active !== 0 && ln.is_active !== false)
      .map((ln) => Object.assign({}, ln, { _overrides: parseOverrides(ln.month_overrides_json), is_virtual_legacy: false }));
    const coveredCats = new Set(rawLines.map((ln) => String(ln.category || "").trim().toLowerCase()));
    const legacy = (tables.budgets || []).filter((b) => Number(b.weekly_limit || 0) > 0);
    for (const b of legacy) {
      const cname = String(b.category || "").trim();
      if (!cname || coveredCats.has(cname.toLowerCase())) continue;
      const cm = catMeta.get(cname.toLowerCase()) || {};
      const sec = cm.cat_group === "debt" ? "debt" : cm.cat_group === "savings" ? "savings" : cm.cat_group === "income" ? "income" : (cm.is_fixed || cm.cat_group === "bills" ? "fixed_expense" : "variable_expense");
      rawLines.push({
        id: -Number(b.id || 1),
        name: cname,
        section: sec,
        category: cname,
        monthly_target: Math.round(Number(b.weekly_limit) * WEEKS_PER_MONTH * 100) / 100,
        _overrides: {},
        is_virtual_legacy: true,
        notes: "From weekly category budget",
      });
    }

    const goalsRaw = tables.goals || [];
    const goalAccMap = new Map();
    const goalsOut = goalsRaw.map((g) => {
      const tgt = Math.max(0, Number(g.target_amount || 0));
      const cur = Number(g.current_amount || 0);
      const rem = Math.max(0, tgt - cur);
      const done = tgt > 0 && cur >= tgt;
      const pct = tgt > 0 ? Math.max(0, Math.min(100, Math.round((cur / tgt) * 1000) / 10)) : 0;
      let daysLeft = null, moNeed = null, wkNeed = null;
      if (g.target_date && !done) {
        const td = new Date(String(g.target_date).slice(0, 10) + "T00:00:00");
        daysLeft = Math.round((td - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
        if (daysLeft > 0) {
          wkNeed = Math.round((rem / Math.max(1, daysLeft / 7)) * 100) / 100;
          moNeed = Math.round((rem / Math.max(1, daysLeft / 30.4375)) * 100) / 100;
        }
      }
      if (g.linked_account_id) goalAccMap.set(Number(g.id), Number(g.linked_account_id));
      return Object.assign({}, g, { remaining_amount: Math.round(rem * 100) / 100, progress_pct: pct, is_completed: done, days_left: daysLeft, monthly_needed: moNeed, weekly_needed: wkNeed });
    });

    const M = root.LLCategoryMatcher;
    const rules = (tables.category_rules || []).filter((r) => r.enabled !== 0 && r.enabled !== false);
    const allTxns = (tables.transactions || []).slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.id || 0) - Number(a.id || 0)));
    const profiles = M ? M.buildMerchantProfiles(allTxns.slice(0, 400)) : new Map();

    const byId = new Map(), byCatSec = new Map(), byCatAny = new Map(), debtByAcc = new Map(), savByAcc = new Map();
    for (const ln of rawLines) {
      if (Number(ln.id) > 0) byId.set(Number(ln.id), ln);
      const cl = String(ln.category || "").trim().toLowerCase();
      if (cl) {
        if (!byCatSec.has(`${cl}|${ln.section}`)) byCatSec.set(`${cl}|${ln.section}`, ln);
        if (!byCatAny.has(cl)) byCatAny.set(cl, ln);
      }
      if (ln.section === "debt" && ln.linked_account_id) debtByAcc.set(Number(ln.linked_account_id), ln);
      if (ln.section === "savings") {
        const aid = ln.linked_account_id || goalAccMap.get(Number(ln.linked_goal_id || 0));
        if (aid) savByAcc.set(Number(aid), ln);
      }
    }

    const lineMoAct = new Map();
    const secMoAct = {};
    for (const k of SECTIONS) secMoAct[k] = new Array(13).fill(0);
    const unmapped = new Map();

    for (const tx of allTxns) {
      const tType = String(tx.type || "expense").toLowerCase();
      const isXfer = Number(tx.is_transfer || 0) === 1;
      const amt = Math.abs(Number(tx.amount || 0));
      if (amt <= 0) continue;
      const ym = effectiveYm(tx.date, tType, shiftOn, shiftDay);
      if (!ym.startsWith(`${yr}-`)) continue;
      const mNum = Number(ym.slice(5, 7));
      const inPeriod = isYear || mNum === mo;
      const cat = String(tx.category || "Other").trim();
      const catLow = cat.toLowerCase();
      const toAcc = tx.to_account_id != null && tx.to_account_id !== "" ? Number(tx.to_account_id) : null;

      let matched = null, effSec = null;
      if (isXfer && toAcc != null) {
        if (debtByAcc.has(toAcc)) { matched = debtByAcc.get(toAcc); effSec = "debt"; }
        else if (savByAcc.has(toAcc)) { matched = savByAcc.get(toAcc); effSec = "savings"; }
        else continue;
      } else if (isXfer) {
        continue;
      } else {
        const rm = M ? M.matchRulesForTx(tx, rules) : null;
        if (rm && rm.budget_line_id && byId.has(rm.budget_line_id)) {
          matched = byId.get(rm.budget_line_id);
          effSec = matched.section;
        } else if (["income", "deposit", "paycheck", "dividend", "interest"].includes(tType)) {
          const cand = byCatSec.get(`${catLow}|income`) || byCatAny.get(catLow);
          matched = cand && cand.section === "income" ? cand : null;
          effSec = "income";
        } else if (tType === "payment" && tx.account_id != null && debtByAcc.has(Number(tx.account_id))) {
          matched = debtByAcc.get(Number(tx.account_id));
          effSec = "debt";
        } else if (INV_CATS.has(catLow) || (catMeta.get(catLow) || {}).cat_group === "savings") {
          matched = byCatSec.get(`${catLow}|savings`) || byCatAny.get(catLow) || null;
          effSec = "savings";
        } else {
          const cand = byCatSec.get(`${catLow}|fixed_expense`) || byCatSec.get(`${catLow}|variable_expense`) || byCatSec.get(`${catLow}|debt`) || byCatAny.get(catLow);
          matched = cand && cand.section !== "income" ? cand : null;
          effSec = matched ? matched.section : ((catMeta.get(catLow) || {}).cat_group === "debt" || tType === "payment" ? "debt" : ((catMeta.get(catLow) || {}).is_fixed || (catMeta.get(catLow) || {}).cat_group === "bills" ? "fixed_expense" : "variable_expense"));
        }
      }
      if (effSec) secMoAct[effSec][mNum] += amt;
      if (matched) {
        const lid = Number(matched.id);
        if (!lineMoAct.has(lid)) lineMoAct.set(lid, new Array(13).fill(0));
        lineMoAct.get(lid)[mNum] += amt;
      } else if (inPeriod && effSec) {
        const uk = `${effSec}|${cat}`;
        unmapped.set(uk, (unmapped.get(uk) || 0) + amt);
      }
    }

    const sectionsOut = {};
    const totPlan = {}, totAct = {};
    for (const k of SECTIONS) { sectionsOut[k] = []; totPlan[k] = 0; totAct[k] = 0; }

    for (const ln of rawLines) {
      const sec = SECTIONS.includes(ln.section) ? ln.section : "variable_expense";
      const [tgt, isOv] = targetForPeriod(ln, yr, mo);
      const arr = lineMoAct.get(Number(ln.id)) || [];
      const act = Math.round((isYear ? arr.reduce((a, b) => a + b, 0) : Number(arr[mo] || 0)) * 100) / 100;
      const [status, paceDelta] = lineStatus(sec, tgt, act, pctElapsed);
      totPlan[sec] += tgt;
      totAct[sec] += act;
      sectionsOut[sec].push({
        id: Number(ln.id),
        name: ln.name,
        section: sec,
        category: ln.category,
        monthly_target: Math.round(Number(ln.monthly_target || 0) * 100) / 100,
        target: Math.round(tgt * 100) / 100,
        actual: act,
        remaining: Math.round(Math.max(0, tgt - act) * 100) / 100,
        excess: Math.round(Math.max(0, act - tgt) * 100) / 100,
        pct_complete: tgt > 0 ? Math.round((act / tgt) * 1000) / 10 : null,
        status,
        pace_delta: paceDelta,
        has_override: isOv,
        month_overrides: ln._overrides,
        linked_goal_id: ln.linked_goal_id || null,
        linked_account_id: ln.linked_account_id || null,
        linked_subscription_id: ln.linked_subscription_id || null,
        notes: ln.notes || "",
        is_virtual_legacy: Boolean(ln.is_virtual_legacy),
      });
    }

    for (const [uk, amt] of Array.from(unmapped.entries()).sort((a, b) => b[1] - a[1])) {
      if (amt <= 0.01) continue;
      const sep = uk.indexOf("|");
      const sec = uk.slice(0, sep), cat = uk.slice(sep + 1);
      totAct[sec] += amt;
      sectionsOut[sec].push({ id: null, name: cat, section: sec, category: cat, monthly_target: 0, target: 0, actual: Math.round(amt * 100) / 100, remaining: 0, excess: Math.round(amt * 100) / 100, pct_complete: null, status: "unplanned", pace_delta: null, is_unplanned: true });
    }

    const r2 = (x) => Math.round(Number(x || 0) * 100) / 100;
    const pInc = r2(totPlan.income), aInc = r2(totAct.income);
    const pExp = r2(totPlan.fixed_expense + totPlan.variable_expense), aExp = r2(totAct.fixed_expense + totAct.variable_expense);
    const pDebt = r2(totPlan.debt), aDebt = r2(totAct.debt);
    const pSav = r2(totPlan.savings), aSav = r2(totAct.savings);
    const pOut = r2(pExp + pDebt + pSav), aOut = r2(aExp + aDebt + aSav);
    const sr = aInc > 0 ? Math.round(((srMode === "unspent" ? (aInc - aExp - aDebt) : aSav) / aInc) * 1000) / 10 : null;

    const monthlySeries = [];
    for (let m = 1; m <= 12; m++) {
      const mym = `${yr}-${String(m).padStart(2, "0")}`;
      monthlySeries.push({
        month: m, ym: mym, label: MONTH_ABBR[m - 1],
        income_budget: r2(rawLines.filter((l) => l.section === "income").reduce((s0, l) => s0 + targetForYm(l, mym)[0], 0)),
        income_actual: r2(secMoAct.income[m]),
        expenses_budget: r2(rawLines.filter((l) => l.section === "fixed_expense" || l.section === "variable_expense").reduce((s0, l) => s0 + targetForYm(l, mym)[0], 0)),
        expenses_actual: r2(secMoAct.fixed_expense[m] + secMoAct.variable_expense[m]),
        debt_budget: r2(rawLines.filter((l) => l.section === "debt").reduce((s0, l) => s0 + targetForYm(l, mym)[0], 0)),
        debt_actual: r2(secMoAct.debt[m]),
        savings_budget: r2(rawLines.filter((l) => l.section === "savings").reduce((s0, l) => s0 + targetForYm(l, mym)[0], 0)),
        savings_actual: r2(secMoAct.savings[m]),
        in_focus: isYear || m === mo,
      });
    }

    const linkedSubs = new Set(rawLines.map((l) => l.linked_subscription_id).filter(Boolean).map(Number));
    const linkedAccs = new Set(rawLines.map((l) => l.linked_account_id).filter(Boolean).map(Number));
    const linkedGoals = new Set(rawLines.map((l) => l.linked_goal_id).filter(Boolean).map(Number));

    const unassigned = [];
    for (const tx of allTxns.slice(0, 400)) {
      if (Number(tx.is_transfer || 0) === 1) continue;
      const cl = String(tx.category || "").trim().toLowerCase();
      const needs = (M ? M.isUncategorized(cl) : (cl === "" || cl === "other")) || (!byCatAny.has(cl) && rawLines.length > 0 && ["plaid", "teller", "csv", "ofx", "qfx"].includes(String(tx.source || "").toLowerCase()));
      if (!needs) continue;
      unassigned.push({
        id: tx.id, date: tx.date || "", merchant: String(tx.merchant || tx.description || "").slice(0, 64),
        description: String(tx.description || "").slice(0, 120), amount: r2(Math.abs(Number(tx.amount || 0))),
        type: String(tx.type || "expense"), category: String(tx.category || "Other"), source: String(tx.source || "manual"),
        suggestion: M ? M.suggestForTx(tx, rules, profiles) : null,
      });
      if (unassigned.length >= 60) break;
    }

    return {
      settings: cfg,
      period: { year: yr, month: mo, is_year: isYear, label: periodLabel, days_in_period: daysInPeriod, days_passed: daysPassed, pct_elapsed: pctElapsed, target_ym: mo ? `${yr}-${String(mo).padStart(2, "0")}` : "" },
      summary: {
        has_plan: rawLines.some((l) => !l.is_virtual_legacy) || legacy.length > 0,
        planned_income: pInc, actual_income: aInc,
        planned_fixed: r2(totPlan.fixed_expense), actual_fixed: r2(totAct.fixed_expense),
        planned_variable: r2(totPlan.variable_expense), actual_variable: r2(totAct.variable_expense),
        planned_expenses: pExp, actual_expenses: aExp,
        planned_debt: pDebt, actual_debt: aDebt,
        planned_savings: pSav, actual_savings: aSav,
        planned_total_out: pOut, actual_total_out: aOut,
        to_be_allocated: r2(pInc - pOut), actual_balance: r2(aInc - aOut),
        savings_rate: sr, savings_rate_mode: srMode,
        unassigned_count: unassigned.length,
        line_count: rawLines.filter((l) => !l.is_virtual_legacy).length,
      },
      sections: sectionsOut,
      doughnuts: {
        income: topDoughnut(sectionsOut.income),
        expenses: topDoughnut(sectionsOut.fixed_expense.concat(sectionsOut.variable_expense, sectionsOut.debt)),
        savings: topDoughnut(sectionsOut.savings),
      },
      monthly_series: monthlySeries,
      sync_sources: {
        subscriptions: (tables.subscriptions || []).filter((sub) => ["active", "trial"].includes(String(sub.status || "active")) && !linkedSubs.has(Number(sub.id)) && String(sub.tx_type || "expense") !== "income")
          .map((sub) => ({ id: sub.id, name: sub.name, category: sub.category || "Phone & Subscriptions", monthly_amount: r2(monthlyEquiv(sub.amount, sub.frequency || sub.billing_cycle, sub.custom_days)) })),
        debts: (tables.accounts || []).filter((a) => DEBT_TYPES.has(a.type) && a.is_active !== 0 && !linkedAccs.has(Number(a.id)) && Number(a.balance || 0) > 0)
          .map((a) => ({ id: a.id, name: a.name, type: a.type, balance: r2(a.balance), apr: Number(a.apr || 0), monthly_payment: r2(a.monthly_payment || 0) })),
        goals: goalsOut.filter((g) => !g.is_completed && !linkedGoals.has(Number(g.id)))
          .map((g) => ({ id: g.id, name: g.name, monthly_needed: r2(g.monthly_needed || 0), remaining_amount: r2(g.remaining_amount || 0), linked_account_id: g.linked_account_id || null })),
      },
      unassigned_txns: unassigned,
      goals: { goals: goalsOut, summary: { total_goals: goalsOut.length, active_goals: goalsOut.filter((g) => !g.is_completed).length, completed_goals: goalsOut.filter((g) => g.is_completed).length } },
    };
  }

  root.LLBudgetCalc = { SECTIONS, DEBT_TYPES, MONTH_NAMES, MONTH_ABBR, monthlyEquiv, effectiveYm, parseOverrides, computeDashboard };
})(typeof window !== "undefined" ? window : globalThis);
