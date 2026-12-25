/* Shared Long-Term Financial Plan Projection Engine & SVG Chart Helper.
 * Zero external dependencies — used by BOTH Desktop (static/) and Mobile PWA (pwa/).
 */
(function (root) {
  "use strict";

  const LIABILITY_TYPES = new Set([
    "credit_card", "auto_loan", "student_loan", "personal_loan", "mortgage", "pay_in_4", "loan", "debt", "medical_debt",
  ]);
  const CASH_TYPES = new Set(["checking", "savings", "cash", "hysa", "deposit", "money_market"]);
  const INVEST_TYPES = new Set(["brokerage", "roth_ira", "traditional_ira", "401k", "ira", "hsa", "crypto", "investment"]);

  const PLAN_TYPES = [
    { id: "debt_payoff", label: "Get Out of Debt", icon: "💳", color: "#ef4444", desc: "Avalanche vs Snowball payoff timeline, extra payment slider & interest saved" },
    { id: "school_financing", label: "School & College", icon: "🎓", color: "#6366f1", desc: "Tuition, housing, scholarships, grants, net gap & post-grad loan payments" },
    { id: "car_purchase", label: "Car Purchase", icon: "🚗", color: "#f59e0b", desc: "Price, trade-in, down payment savings plan, sales tax & monthly loan cost" },
    { id: "savings", label: "Big Savings / Emergency", icon: "🎯", color: "#10b981", desc: "Emergency fund, travel, wedding or big purchase with APY compounding" },
    { id: "home_purchase", label: "Home Down Payment", icon: "🏠", color: "#0ea5e9", desc: "Target home price, down payment, closing costs & estimated mortgage P&I" },
    { id: "retirement", label: "Retirement / Wealth", icon: "📈", color: "#a855f7", desc: "Long-term 10–40 yr compounding with optional inflation-adjusted value" },
    { id: "custom", label: "Custom Life Plan", icon: "🗺️", color: "#14b8a6", desc: "Flexible multi-milestone plan mixing savings, expenses, debts & phases" },
  ];

  const PLAN_TYPE_MAP = Object.fromEntries(PLAN_TYPES.map((p) => [p.id, p]));

  function num(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function addMonthsISO(startIso, months) {
    const base = startIso && /^\d{4}-\d{2}-\d{2}/.test(startIso) ? new Date(startIso.slice(0, 10) + "T12:00:00Z") : new Date();
    base.setUTCMonth(base.getUTCMonth() + Math.max(0, Math.round(months || 0)));
    return base.toISOString().slice(0, 7);
  }

  function fmtMonthShort(ym) {
    if (!ym || ym.length < 7) return "";
    const [y, m] = ym.split("-");
    const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const idx = Math.max(0, Math.min(11, Number(m) - 1));
    return `${names[idx]} ${y}`;
  }

  function pmt(principal, annualAprPct, termMonths) {
    const P = Math.max(0, num(principal));
    const n = Math.max(1, Math.round(num(termMonths, 60)));
    const r = Math.max(0, num(annualAprPct)) / 100 / 12;
    if (r === 0) return P / n;
    return (P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  }

  function parseAccountIds(raw) {
    if (Array.isArray(raw)) return raw.map((x) => String(x));
    try {
      const arr = JSON.parse(raw || "[]");
      return Array.isArray(arr) ? arr.map((x) => String(x)) : [];
    } catch {
      return [];
    }
  }

  function liveBalanceForPlan(plan, accounts) {
    const ids = new Set(parseAccountIds(plan.linked_account_ids));
    if (!ids.size || !Array.isArray(accounts)) return null;
    let total = 0;
    let matched = 0;
    accounts.forEach((a) => {
      if (ids.has(String(a.id))) {
        total += Math.abs(num(a.balance));
        matched++;
      }
    });
    return matched ? total : null;
  }

  function projectSavings(plan, overrideStart = null) {
    const startBal = overrideStart != null ? Math.max(0, num(overrideStart)) : Math.max(0, num(plan.starting_amount));
    const target = Math.max(0, num(plan.target_amount));
    const contrib = Math.max(0, num(plan.monthly_contribution));
    const r = Math.max(0, num(plan.apr_pct)) / 100 / 12;
    const infl = Math.max(0, num(plan.inflation_pct)) / 100 / 12;
    const horizon = Math.max(6, Math.min(480, Math.round(num(plan.horizon_months, 36))));
    const startIso = plan.start_date || new Date().toISOString().slice(0, 10);

    let bal = startBal;
    let realBal = startBal;
    let contributed = startBal;
    let totalInterest = 0;
    let reachedMonth = startBal >= target && target > 0 ? 0 : null;
    const series = [{ month: 0, label: fmtMonthShort(addMonthsISO(startIso, 0)), value: Number(bal.toFixed(2)), realValue: Number(realBal.toFixed(2)) }];

    for (let m = 1; m <= horizon; m++) {
      const interest = bal * r;
      bal += interest + contrib;
      totalInterest += interest;
      contributed += contrib;
      realBal = infl > 0 ? bal / Math.pow(1 + infl, m) : bal;
      if (reachedMonth === null && target > 0 && bal >= target) reachedMonth = m;
      if (m <= 60 || m % Math.max(1, Math.floor(horizon / 48)) === 0 || m === horizon) {
        series.push({ month: m, label: fmtMonthShort(addMonthsISO(startIso, m)), value: Number(bal.toFixed(2)), realValue: Number(realBal.toFixed(2)) });
      }
    }

    // Estimate months beyond horizon if not yet reached
    let estFinishMonths = reachedMonth;
    if (estFinishMonths === null && target > bal && (contrib > 0 || r > 0)) {
      let b2 = bal;
      for (let m = horizon + 1; m <= 600; m++) {
        b2 = b2 * (1 + r) + contrib;
        if (b2 >= target) { estFinishMonths = m; break; }
      }
    }

    return {
      kind: "savings",
      startBalance: Number(startBal.toFixed(2)),
      finalBalance: Number(bal.toFixed(2)),
      finalRealBalance: Number(realBal.toFixed(2)),
      totalContributed: Number(contributed.toFixed(2)),
      totalInterest: Number(totalInterest.toFixed(2)),
      reachedMonth: estFinishMonths,
      payoffLabel: estFinishMonths !== null ? fmtMonthShort(addMonthsISO(startIso, estFinishMonths)) : "Over 50 yrs",
      progressPct: target > 0 ? Math.min(100, Math.round((startBal / target) * 100)) : 0,
      monthlyNeededForTarget: target > startBal && horizon > 0 ? Number(((target - startBal) / horizon).toFixed(2)) : 0,
      series,
    };
  }

  function _simDebtStrategy(rawDebts, extraMonthly, strategy, startIso) {
    const debts = rawDebts
      .map((d) => ({
        name: String(d.name || "Debt"),
        bal: Math.max(0, num(d.balance)),
        apr: Math.max(0, num(d.apr)),
        minPmt: Math.max(10, num(d.minPayment || d.balance * 0.025)),
      }))
      .filter((d) => d.bal > 0.01);
    if (!debts.length) return { months: 0, totalInterest: 0, payoffOrder: [], series: [{ month: 0, label: fmtMonthShort(addMonthsISO(startIso, 0)), value: 0 }], payoffLabel: "Debt Free!" };

    let totalInt = 0;
    const payoffOrder = [];
    const totalMinPool = debts.reduce((s, d) => s + d.minPmt, 0);
    const budget = totalMinPool + Math.max(0, num(extraMonthly));
    const maxMonths = 360;
    const initTotal = debts.reduce((s, d) => s + d.bal, 0);
    const series = [{ month: 0, label: fmtMonthShort(addMonthsISO(startIso, 0)), value: Number(initTotal.toFixed(2)) }];
    let months = 0;

    while (months < maxMonths && debts.some((d) => d.bal > 0.01)) {
      months++;
      // Accrue monthly interest
      debts.forEach((d) => {
        if (d.bal <= 0.01) return;
        const mi = d.bal * (d.apr / 100 / 12);
        d.bal += mi;
        totalInt += mi;
      });
      // Pay minimums
      let avail = budget;
      debts.forEach((d) => {
        if (d.bal <= 0.01) return;
        const pay = Math.min(d.bal, d.minPmt);
        d.bal -= pay;
        avail -= pay;
        if (d.bal <= 0.01) { d.bal = 0; if (!payoffOrder.includes(d.name)) payoffOrder.push(`${d.name} (mo ${months})`); }
      });
      // Direct remaining snow/avalanche surplus
      const active = debts.filter((d) => d.bal > 0.01);
      if (strategy === "snowball") active.sort((a, b) => a.bal - b.bal);
      else active.sort((a, b) => b.apr - a.apr);
      for (const d of active) {
        if (avail <= 0.01) break;
        const extra = Math.min(d.bal, avail);
        d.bal -= extra;
        avail -= extra;
        if (d.bal <= 0.01) { d.bal = 0; if (!payoffOrder.includes(d.name)) payoffOrder.push(`${d.name} (mo ${months})`); }
      }
      const rem = debts.reduce((s, d) => s + d.bal, 0);
      if (months <= 48 || months % 3 === 0 || rem <= 0.01) {
        series.push({ month: months, label: fmtMonthShort(addMonthsISO(startIso, months)), value: Number(rem.toFixed(2)) });
      }
    }
    return {
      months,
      totalInterest: Number(totalInt.toFixed(2)),
      payoffOrder,
      series,
      payoffLabel: debts.some((d) => d.bal > 0.01) ? "30+ yrs" : fmtMonthShort(addMonthsISO(startIso, months)),
    };
  }

  function projectDebtPayoff(plan, items, accounts) {
    const startIso = plan.start_date || new Date().toISOString().slice(0, 10);
    const accById = new Map((accounts || []).map((a) => [String(a.id), a]));
    let debts = [];

    // Use explicit debt line items when present (auto-refresh balance if linked & auto_sync_balances is on)
    const debtItems = (items || []).filter((it) => it.kind === "debt" && !it.is_completed);
    if (debtItems.length) {
      debts = debtItems.map((it) => {
        const linked = it.linked_account_id && plan.auto_sync_balances !== 0 ? accById.get(String(it.linked_account_id)) : null;
        return {
          name: it.title,
          balance: linked ? Math.abs(num(linked.balance)) : Math.abs(num(it.amount)),
          apr: linked && linked.apr != null && num(linked.apr) > 0 ? num(linked.apr) : num(it.apr_pct || plan.apr_pct),
          minPayment: linked && num(linked.monthly_payment) > 0 ? num(linked.monthly_payment) : Math.max(0, num(it.monthly_amount)),
        };
      });
    } else if (parseAccountIds(plan.linked_account_ids).length) {
      const ids = new Set(parseAccountIds(plan.linked_account_ids));
      debts = (accounts || [])
        .filter((a) => ids.has(String(a.id)) && Math.abs(num(a.balance)) > 0)
        .map((a) => ({
          name: a.name,
          balance: Math.abs(num(a.balance)),
          apr: num(a.apr || plan.apr_pct),
          minPayment: Math.max(15, num(a.monthly_payment || Math.abs(num(a.balance)) * 0.025)),
        }));
    }
    if (!debts.length) {
      const bal = Math.max(0, num(plan.starting_amount || plan.target_amount));
      if (bal > 0) {
        debts = [{ name: plan.name || "Total Debt", balance: bal, apr: num(plan.apr_pct), minPayment: Math.max(25, bal * 0.025) }];
      }
    }

    const totalDebt = debts.reduce((s, d) => s + d.balance, 0);
    const totalMin = debts.reduce((s, d) => s + Math.max(10, d.minPayment || d.balance * 0.025), 0);
    const extra = Math.max(0, num(plan.monthly_contribution));
    const strategy = plan.payoff_strategy === "snowball" ? "snowball" : "avalanche";
    const av = _simDebtStrategy(debts, extra, "avalanche", startIso);
    const sn = _simDebtStrategy(debts, extra, "snowball", startIso);
    const chosen = strategy === "snowball" ? sn : av;
    const baseMinOnly = _simDebtStrategy(debts, 0, strategy, startIso);

    return {
      kind: "debt_payoff",
      strategy,
      debtCount: debts.length,
      totalDebt: Number(totalDebt.toFixed(2)),
      totalMinPayment: Number(totalMin.toFixed(2)),
      monthlyBudget: Number((totalMin + extra).toFixed(2)),
      extraMonthly: Number(extra.toFixed(2)),
      months: chosen.months,
      payoffLabel: chosen.payoffLabel,
      totalInterest: chosen.totalInterest,
      interestSavedVsMin: Number(Math.max(0, baseMinOnly.totalInterest - chosen.totalInterest).toFixed(2)),
      avalancheInterest: av.totalInterest,
      snowballInterest: sn.totalInterest,
      avalancheMonths: av.months,
      snowballMonths: sn.months,
      payoffOrder: chosen.payoffOrder,
      series: chosen.series,
      progressPct: num(plan.target_amount) > 0 && num(plan.target_amount) >= totalDebt ? Math.min(100, Math.round(((num(plan.target_amount) - totalDebt) / num(plan.target_amount)) * 100)) : 0,
    };
  }

  function projectCarPurchase(plan, overrideSaved = null) {
    const price = Math.max(0, num(plan.target_amount));
    const taxPct = Math.max(0, num(plan.tax_fees_pct, 7));
    const taxFees = price * (taxPct / 100);
    const outTheDoor = price + taxFees;
    const down = Math.max(0, num(plan.down_payment));
    const trade = Math.max(0, num(plan.trade_in_value));
    const saved = overrideSaved != null ? Math.max(0, num(overrideSaved)) : Math.max(0, num(plan.starting_amount));
    const contrib = Math.max(0, num(plan.monthly_contribution));
    const term = Math.max(12, Math.min(96, Math.round(num(plan.loan_term_months, 60))));
    const apr = Math.max(0, num(plan.apr_pct, 6.5));
    const loanAmount = Math.max(0, outTheDoor - down - trade);
    const monthlyPmt = pmt(loanAmount, apr, term);
    const totalLoanPaid = monthlyPmt * term;
    const totalInterest = Math.max(0, totalLoanPaid - loanAmount);
    const downGap = Math.max(0, down - saved);
    const downSaveMonths = downGap <= 0 ? 0 : contrib > 0 ? Math.ceil(downGap / contrib) : null;
    const startIso = plan.start_date || new Date().toISOString().slice(0, 10);
    const series = [];
    const showM = Math.max(12, Math.min(60, (downSaveMonths || 24) + 6));
    for (let m = 0; m <= showM; m += showM > 36 ? 2 : 1) {
      series.push({ month: m, label: fmtMonthShort(addMonthsISO(startIso, m)), value: Number(Math.min(down || outTheDoor, saved + contrib * m).toFixed(2)) });
    }
    return {
      kind: "car_purchase",
      price: Number(price.toFixed(2)),
      taxFees: Number(taxFees.toFixed(2)),
      outTheDoor: Number(outTheDoor.toFixed(2)),
      downPayment: Number(down.toFixed(2)),
      tradeIn: Number(trade.toFixed(2)),
      savedTowardsDown: Number(saved.toFixed(2)),
      downGap: Number(downGap.toFixed(2)),
      downSaveMonths,
      payoffLabel: downSaveMonths === 0 ? "Ready Now!" : downSaveMonths !== null ? fmtMonthShort(addMonthsISO(startIso, downSaveMonths)) : "Set monthly $",
      loanAmount: Number(loanAmount.toFixed(2)),
      monthlyPayment: Number(monthlyPmt.toFixed(2)),
      totalInterest: Number(totalInterest.toFixed(2)),
      totalCost: Number((totalLoanPaid + down + trade).toFixed(2)),
      progressPct: down > 0 ? Math.min(100, Math.round((saved / down) * 100)) : 0,
      series,
    };
  }

  function projectSchoolPlan(plan, items) {
    const list = items || [];
    const costKinds = new Set(["tuition", "expense"]);
    const aidKinds = new Set(["scholarship", "grant", "funding"]);
    const loanKinds = new Set(["loan", "debt"]);
    let totalCost = list.filter((i) => costKinds.has(i.kind)).reduce((s, i) => s + Math.abs(num(i.amount)), 0);
    if (totalCost === 0) totalCost = Math.max(0, num(plan.target_amount));
    const freeAid = list.filter((i) => aidKinds.has(i.kind)).reduce((s, i) => s + Math.abs(num(i.amount)), 0);
    const loans = list.filter((i) => loanKinds.has(i.kind)).reduce((s, i) => s + Math.abs(num(i.amount)), 0);
    const cashSaved = Math.max(0, num(plan.starting_amount));
    const term = Math.max(12, Math.min(240, Math.round(num(plan.loan_term_months, 120))));
    const apr = Math.max(0, num(plan.apr_pct, 5.5));
    const monthlyContrib = Math.max(0, num(plan.monthly_contribution));
    const horizon = Math.max(1, Math.round(num(plan.horizon_months, 24)));
    const projectedCash = cashSaved + monthlyContrib * horizon;
    const netGap = Math.max(0, totalCost - freeAid - loans - projectedCash);
    const totalBorrowed = loans + netGap;
    const monthlyAfterGrad = totalBorrowed > 0 ? pmt(totalBorrowed, apr, term) : 0;
    const startIso = plan.start_date || new Date().toISOString().slice(0, 10);
    const series = [];
    for (let m = 0; m <= Math.min(48, horizon); m += Math.max(1, Math.floor(horizon / 16))) {
      series.push({ month: m, label: fmtMonthShort(addMonthsISO(startIso, m)), value: Number((freeAid + cashSaved + monthlyContrib * m).toFixed(2)) });
    }
    return {
      kind: "school_financing",
      totalCost: Number(totalCost.toFixed(2)),
      freeAid: Number(freeAid.toFixed(2)),
      plannedLoans: Number(loans.toFixed(2)),
      cashSaved: Number(cashSaved.toFixed(2)),
      projectedCash: Number(projectedCash.toFixed(2)),
      netGap: Number(netGap.toFixed(2)),
      totalBorrowed: Number(totalBorrowed.toFixed(2)),
      monthlyAfterGrad: Number(monthlyAfterGrad.toFixed(2)),
      payoffLabel: netGap <= 0 ? "Fully Funded!" : `Gap: $${netGap.toFixed(0)}`,
      progressPct: totalCost > 0 ? Math.min(100, Math.round(((freeAid + loans + cashSaved) / totalCost) * 100)) : 0,
      series,
    };
  }

  function projectPlan(plan, items, accounts) {
    const t = plan.plan_type || "savings";
    const liveBal = plan.auto_sync_balances !== 0 ? liveBalanceForPlan(plan, accounts) : null;
    if (t === "debt_payoff") return projectDebtPayoff(plan, items, accounts);
    if (t === "car_purchase") return projectCarPurchase(plan, liveBal);
    if (t === "school_financing") return projectSchoolPlan(plan, items);
    if (t === "home_purchase") {
      const sv = projectSavings({ ...plan, target_amount: plan.down_payment > 0 ? plan.down_payment : plan.target_amount }, liveBal);
      const loanAmt = Math.max(0, num(plan.target_amount) - (num(plan.down_payment) || num(plan.target_amount) * 0.2));
      sv.estMortgagePI = Number(pmt(loanAmt, num(plan.apr_pct) > 0 ? 6.5 : 6.5, num(plan.loan_term_months, 360)).toFixed(2));
      sv.estLoanAmount = Number(loanAmt.toFixed(2));
      return sv;
    }
    return projectSavings(plan, liveBal);
  }

  function computeCashflowBaseline(transactions, subscriptions) {
    const cut = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    let inc = 0;
    let exp = 0;
    (transactions || []).forEach((tx) => {
      if (Number(tx.is_transfer) === 1) return;
      if (String(tx.date || "") < cut) return;
      const amt = Math.abs(num(tx.amount));
      if (String(tx.type || "").toLowerCase() === "income") inc += amt;
      else if (String(tx.type || "").toLowerCase() === "expense") exp += amt;
    });
    const billsMonthly = (subscriptions || [])
      .filter((s) => String(s.status || "") === "active" && String(s.tx_type || "expense") === "expense")
      .reduce((sum, s) => {
        const amt = Math.abs(num(s.amount)) / (s.charge_mode === "share" ? Math.max(1, num(s.split_count, 1)) : 1);
        const f = String(s.frequency || "monthly");
        const mult = f === "weekly" ? 52 / 12 : f === "biweekly" ? 26 / 12 : f === "quarterly" ? 1 / 3 : f === "semiannual" ? 1 / 6 : f === "annual" ? 1 / 12 : 1;
        return sum + amt * mult;
      }, 0);
    return {
      income30d: Number(inc.toFixed(2)),
      expense30d: Number(exp.toFixed(2)),
      surplus30d: Number((inc - exp).toFixed(2)),
      monthlyBillsEst: Number(billsMonthly.toFixed(2)),
    };
  }

  function renderSparkSvg(series, opts) {
    const pts = Array.isArray(series) ? series.filter((p) => Number.isFinite(Number(p.value))) : [];
    if (pts.length < 2) return `<div class="muted" style="font-size:11.5px;padding:8px 0">Add a starting balance or monthly amount to see the projection curve.</div>`;
    const w = (opts && opts.width) || 320;
    const h = (opts && opts.height) || 96;
    const color = (opts && opts.color) || "#10b981";
    const pad = 8;
    const vals = pts.map((p) => Number(p.value));
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(1, maxV - minV);
    const xy = pts.map((p, i) => [
      pad + (i / (pts.length - 1)) * (w - pad * 2),
      h - pad - ((Number(p.value) - minV) / span) * (h - pad * 2),
    ]);
    const lineD = xy.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const areaD = `${lineD} L${xy[xy.length - 1][0].toFixed(1)},${h - pad} L${xy[0][0].toFixed(1)},${h - pad} Z`;
    const lblStart = pts[0].label || "";
    const lblEnd = pts[pts.length - 1].label || "";
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" style="display:block;overflow:visible">
      <path d="${areaD}" fill="${color}" fill-opacity="0.16"></path>
      <path d="${lineD}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"></path>
    </svg>
    <div style="display:flex;justify-content:space-between;font-size:10.5px;opacity:.75;margin-top:2px">
      <span>${lblStart}: $${Math.round(vals[0]).toLocaleString("en-US")}</span>
      <span>${lblEnd}: $${Math.round(vals[vals.length - 1]).toLocaleString("en-US")}</span>
    </div>`;
  }

  root.FinancialPlansCalc = {
    LIABILITY_TYPES,
    CASH_TYPES,
    INVEST_TYPES,
    PLAN_TYPES,
    PLAN_TYPE_MAP,
    pmt,
    parseAccountIds,
    liveBalanceForPlan,
    projectSavings,
    projectDebtPayoff,
    projectCarPurchase,
    projectSchoolPlan,
    projectPlan,
    computeCashflowBaseline,
    renderSparkSvg,
  };
})(typeof window !== "undefined" ? window : globalThis);
