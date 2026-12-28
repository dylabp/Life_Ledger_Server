/* Mobile PWA Long-Term Financial Plans View.
 * 100% offline-first & E2EE synced via `financial_plans` and `financial_plan_items`
 * inside `state.snapshot.tables` using the shared `window.FinancialPlansCalc` engine.
 */
(function () {
  "use strict";

  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const money = (v) => "$" + Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money0 = (v) => "$" + Math.round(Number(v || 0)).toLocaleString("en-US");

  let selId = null;
  let whatIf = 0;

  function renderTab(ctx) {
    const { ensureTable, tbl } = ctx;
    const C = window.FinancialPlansCalc;
    if (!C) return `<div class="m-card"><div class="m-row-sub">Financial Plans engine unavailable.</div></div>`;
    const plans = tbl("financial_plans");
    const itemsAll = tbl("financial_plan_items");
    const accounts = tbl("accounts").filter((a) => Number(a.is_active) !== 0);
    const txns = tbl("transactions");
    const subs = tbl("subscriptions");
    const cf = C.computeCashflowBaseline(txns, subs);
    const activeNeed = plans.filter((p) => (p.status || "active") === "active").reduce((s, p) => s + Number(p.monthly_contribution || 0), 0);
    const cushion = cf.surplus30d - activeNeed;
    if (!selId && plans.length) selId = plans[0].id;
    if (selId && !plans.some((p) => String(p.id) === String(selId))) selId = plans.length ? plans[0].id : null;
    const sel = plans.find((p) => String(p.id) === String(selId)) || null;
    const tdy = (() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })();

    const getItems = (pid) => itemsAll.filter((it) => String(it.plan_id) === String(pid));

    let detail = "";
    if (sel) {
      const items = getItems(sel.id);
      const eff = { ...sel, monthly_contribution: Number(sel.monthly_contribution || 0) + whatIf };
      const pr = C.projectPlan(eff, items, accounts);
      const tM = C.PLAN_TYPE_MAP[sel.plan_type] || C.PLAN_TYPES[0];
      const isDebt = sel.plan_type === "debt_payoff";
      const isCar = sel.plan_type === "car_purchase";
      const isSch = sel.plan_type === "school_financing";
      detail = `
        <div class="m-card" style="border-top:3px solid ${esc(sel.color_hex || tM.color)}">
          <div class="m-card-title">
            <span>${esc(sel.icon || tM.icon)} ${esc(sel.name)}</span>
            <span class="m-pill ${sel.depth_mode === "advanced" ? "blue" : "green"}">${sel.depth_mode === "advanced" ? "Adv" : "Basic"}</span>
          </div>
          <div class="m-grid-2">
            ${isDebt ? `
              <div class="m-kpi"><div class="m-kpi-lbl">Total Debt</div><div class="m-kpi-val m-num">${money0(pr.totalDebt)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Debt-Free</div><div class="m-kpi-val">${esc(pr.payoffLabel)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Total Interest</div><div class="m-kpi-val m-num">${money0(pr.totalInterest)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Av vs Sn Int.</div><div class="m-kpi-val" style="font-size:12px">${money0(pr.avalancheInterest)} / ${money0(pr.snowballInterest)}</div></div>
            ` : isCar ? `
              <div class="m-kpi"><div class="m-kpi-lbl">Out-the-Door</div><div class="m-kpi-val m-num">${money0(pr.outTheDoor)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Est. Monthly</div><div class="m-kpi-val m-num">${money(pr.monthlyPayment)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Down Ready</div><div class="m-kpi-val">${esc(pr.payoffLabel)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Loan Interest</div><div class="m-kpi-val m-num">${money0(pr.totalInterest)}</div></div>
            ` : isSch ? `
              <div class="m-kpi"><div class="m-kpi-lbl">Total Cost</div><div class="m-kpi-val m-num">${money0(pr.totalCost)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Free Aid</div><div class="m-kpi-val m-num m-pos">${money0(pr.freeAid)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Net Gap</div><div class="m-kpi-val m-num ${pr.netGap > 0 ? "m-neg" : "m-pos"}">${money0(pr.netGap)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Post-Grad/Mo</div><div class="m-kpi-val m-num">${money(pr.monthlyAfterGrad)}</div></div>
            ` : `
              <div class="m-kpi"><div class="m-kpi-lbl">Starting</div><div class="m-kpi-val m-num">${money0(pr.startBalance)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Projected</div><div class="m-kpi-val m-num m-pos">${money0(pr.finalBalance)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">Target Est.</div><div class="m-kpi-val">${esc(pr.payoffLabel)}</div></div>
              <div class="m-kpi"><div class="m-kpi-lbl">${pr.estMortgagePI ? "Mortgage P&I" : "Interest Earned"}</div><div class="m-kpi-val m-num">${money0(pr.estMortgagePI || pr.totalInterest)}</div></div>
            `}
          </div>
          <div style="margin-top:6px">
            <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:4px"><span>What-If Extra Monthly</span><strong>+${money0(whatIf)}/mo</strong></div>
            <input type="range" id="m-fp-whatif" min="0" max="1000" step="25" value="${whatIf}" style="width:100%" />
            ${C.renderSparkSvg(pr.series, { color: sel.color_hex || tM.color, height: 96 })}
          </div>
          <div class="m-btn-row" style="flex-wrap:wrap;margin-top:6px">
            ${isDebt ? `<button type="button" class="m-btn sm" data-m-fp-imp-debts="${sel.id}">⬇ Pull Debts</button>` : ""}
            ${isSch ? `<button type="button" class="m-btn sm" data-m-fp-imp-school="${sel.id}">⬇ Pull School</button>` : ""}
            <button type="button" class="m-btn sm" data-m-fp-add-item="${sel.id}">+ Item</button>
            <button type="button" class="m-btn sm" data-m-fp-edit="${sel.id}">Edit</button>
            <button type="button" class="m-btn danger sm" data-m-fp-del="${sel.id}">Del</button>
          </div>
          ${items.length ? `<div style="border-top:1px solid var(--border-subtle);margin-top:8px;padding-top:6px;display:flex;flex-direction:column;gap:6px">
            ${items.map((it) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
              <label style="display:flex;align-items:center;gap:6px;min-width:0;flex:1;font-size:13px">
                <input type="checkbox" data-m-fpi-tog="${it.id}" ${it.is_completed ? "checked" : ""} />
                <span style="${it.is_completed ? "text-decoration:line-through;opacity:.6" : ""}">${esc(it.title)} <span class="m-muted" style="font-size:11px">(${esc(it.kind)} • ${money0(it.amount)})</span></span>
              </label>
              <button type="button" class="m-btn sm" style="min-height:26px;padding:2px 7px" data-m-fpi-del="${it.id}">×</button>
            </div>`).join("")}
          </div>` : `<div class="m-row-sub" style="margin-top:6px">No line items yet — tap <strong>+ Item</strong> or pull synced accounts.</div>`}
        </div>`;
    }

    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>🗺️ Financial Plans</span><span class="m-pill green">E2EE Synced</span></div>
        <div class="m-grid-2">
          <div class="m-kpi"><div class="m-kpi-lbl">Plan Need / Mo</div><div class="m-kpi-val m-num">${money0(activeNeed)}</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">30d Cushion</div><div class="m-kpi-val m-num ${cushion >= 0 ? "m-pos" : "m-neg"}">${cushion >= 0 ? "+" : ""}${money0(cushion)}</div></div>
        </div>
        <button type="button" class="m-btn primary sm" id="btn-m-fp-new">+ New Financial Plan</button>
      </div>
      ${!plans.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>Start With a Template</span></div>
          <div class="m-focus-grid">
            ${C.PLAN_TYPES.slice(0, 6).map((t) => `<button type="button" class="m-focus-card" data-m-fp-quick="${t.id}"><strong>${t.icon} ${esc(t.label)}</strong><span>${esc(t.desc)}</span></button>`).join("")}
          </div>
        </div>
      ` : `
        <div class="m-chip-bar">
          ${plans.map((p) => `<button type="button" class="m-chip ${String(p.id) === String(selId) ? "active" : ""}" data-m-fp-sel="${p.id}">${esc(p.icon || "🗺️")} ${esc(p.name)}</button>`).join("")}
        </div>
        ${window.LL_ROADMAP ? window.LL_ROADMAP.html(plans.map((p) => { const its = getItems(p.id); return { plan: p, items: its, st: window.LL_ROADMAP.status(p, its, C.projectPlan(p, its, accounts), tdy) }; }), tdy, { mobile: true }) : ""}
        ${detail}
      `}`;
  }

  function openPlanSheet(existing, ctx) {
    const { openSheet, closeSheet, ensureTable, tbl, nextId, commitLocalEdit, render } = ctx;
    const C = window.FinancialPlansCalc;
    const p = existing ? { ...existing } : {
      name: "", plan_type: "debt_payoff", depth_mode: "basic", status: "active",
      horizon_months: 36, target_amount: "", starting_amount: "", monthly_contribution: "",
      apr_pct: 0, inflation_pct: 0, tax_fees_pct: 7, payoff_strategy: "avalanche",
      down_payment: "", trade_in_value: "", loan_term_months: 60, linked_account_ids: "[]", auto_sync_balances: 1,
    };
    const linkedSet = new Set(C.parseAccountIds(p.linked_account_ids));
    let formMode = p.depth_mode === "advanced" ? "advanced" : "basic";
    const accounts = tbl("accounts").filter((a) => Number(a.is_active) !== 0);

    const drawSheet = () => {
      const isAll = formMode === "all";
      const isAdv = formMode === "advanced" || isAll;
      const showDown = isAll || p.plan_type === "car_purchase" || p.plan_type === "home_purchase";
      const showCar = isAll || p.plan_type === "car_purchase";
      const showDebt = isAll || p.plan_type === "debt_payoff";
      const showLoan = isAll || showCar || p.plan_type === "school_financing" || p.plan_type === "home_purchase";
      const showInfl = isAll || p.plan_type !== "car_purchase";
      openSheet(`
        <h3>${existing ? "Edit Financial Plan" : "New Financial Plan"}</h3>
        <div class="m-seg-row" style="margin-bottom:4px">
          <button type="button" id="m-fp-basic" class="${formMode === "basic" ? "active" : ""}">Basic</button>
          <button type="button" id="m-fp-adv" class="${formMode === "advanced" ? "active" : ""}">Advanced</button>
          <button type="button" id="m-fp-all" class="${formMode === "all" ? "active" : ""}" title="Show every field regardless of plan type">+</button>
        </div>
        <div class="m-muted" style="font-size:10.5px;margin-bottom:6px">${isAll ? "All fields open (ignoring plan type)" : isAdv ? "Type-smart advanced fields" : "Quick setup — tap Advanced or + for more"}</div>
        <form id="m-fp-form" style="display:flex;flex-direction:column;gap:9px;max-height:62dvh;overflow-y:auto">
          <div class="m-field"><label>Plan Type</label>
            <select class="m-select" name="plan_type" id="m-fp-type">
              ${C.PLAN_TYPES.map((t) => `<option value="${t.id}" ${p.plan_type === t.id ? "selected" : ""}>${t.icon} ${esc(t.label)}</option>`).join("")}
            </select>
          </div>
          <div class="m-field"><label>Name</label><input class="m-input" name="name" value="${esc(p.name)}" placeholder="e.g. Debt Free 2028" required /></div>
          <div class="m-grid-2">
            <div class="m-field"><label>${p.plan_type === "car_purchase" ? "Car Price ($)" : "Target ($)"}</label><input class="m-input" type="number" step="0.01" name="target_amount" value="${p.target_amount ?? ""}" /></div>
            <div class="m-field"><label>${p.plan_type === "debt_payoff" ? "Extra/Mo ($)" : "Monthly ($)"}</label><input class="m-input" type="number" step="0.01" name="monthly_contribution" value="${p.monthly_contribution ?? ""}" /></div>
          </div>
          <div class="m-grid-2">
            <div class="m-field"><label>${p.plan_type === "car_purchase" || p.plan_type === "home_purchase" ? "Down Saved ($)" : "Starting ($)"}</label><input class="m-input" type="number" step="0.01" name="starting_amount" value="${p.starting_amount ?? ""}" /></div>
            <div class="m-field"><label>Months</label><input class="m-input" type="number" min="1" max="480" name="horizon_months" value="${p.horizon_months || 36}" /></div>
          </div>
          ${showDebt ? `<div class="m-field"><label>Payoff Strategy</label><select class="m-select" name="payoff_strategy"><option value="avalanche" ${p.payoff_strategy !== "snowball" ? "selected" : ""}>Avalanche (Highest APR first)</option><option value="snowball" ${p.payoff_strategy === "snowball" ? "selected" : ""}>Snowball (Smallest balance first)</option></select></div>` : ""}
          ${showDown ? `<div class="m-field"><label>Down Payment ($)</label><input class="m-input" type="number" step="0.01" name="down_payment" value="${p.down_payment ?? ""}" /></div>` : ""}
          ${showCar ? `<div class="m-field"><label>Trade-In Value ($)</label><input class="m-input" type="number" step="0.01" name="trade_in_value" value="${p.trade_in_value ?? ""}" /></div>` : ""}
          ${isAdv ? `
            <div class="m-grid-2">
              <div class="m-field"><label>APR / APY (%)</label><input class="m-input" type="number" step="0.01" name="apr_pct" value="${p.apr_pct ?? 0}" /></div>
              ${showLoan ? `<div class="m-field"><label>Loan Term (mo)</label><input class="m-input" type="number" min="12" max="480" name="loan_term_months" value="${p.loan_term_months || 60}" /></div>` : `<div></div>`}
            </div>
            <div class="m-grid-2">
              ${showCar ? `<div class="m-field"><label>Tax &amp; Fees (%)</label><input class="m-input" type="number" step="0.1" name="tax_fees_pct" value="${p.tax_fees_pct ?? 7}" /></div>` : ""}
              ${showInfl ? `<div class="m-field"><label>Inflation (%)</label><input class="m-input" type="number" step="0.1" name="inflation_pct" value="${p.inflation_pct ?? 0}" /></div>` : ""}
            </div>
            <div class="m-grid-2">
              <div class="m-field"><label>Status</label><select class="m-select" name="status"><option value="active" ${p.status === "active" ? "selected" : ""}>Active</option><option value="draft" ${p.status === "draft" ? "selected" : ""}>Draft</option><option value="paused" ${p.status === "paused" ? "selected" : ""}>Paused</option><option value="completed" ${p.status === "completed" ? "selected" : ""}>Completed</option></select></div>
              <div class="m-field"><label>Target Date</label><input class="m-input" type="date" name="target_date" value="${esc(p.target_date || "")}" /></div>
            </div>
            ${accounts.length ? `<div class="m-field"><label>Link Live Synced Accounts</label><div class="m-chip-bar" style="flex-wrap:wrap;overflow:visible">${accounts.map((a) => `<label class="m-chip"><input type="checkbox" data-m-fp-acc="${a.id}" ${linkedSet.has(String(a.id)) ? "checked" : ""} /> ${esc(a.name)}</label>`).join("")}</div></div>` : ""}
            <div class="m-field"><label>Notes / Strategy</label><textarea class="m-textarea" name="notes" rows="2" placeholder="Rules, target triggers...">${esc(p.notes || "")}</textarea></div>
          ` : ""}
          <div class="m-btn-row">
            <button type="button" class="m-btn" id="m-fp-cancel">Cancel</button>
            <button type="submit" class="m-btn primary">${existing ? "Save" : "Create"}</button>
          </div>
        </form>`, { skipAutoMode: true });
      const syncTmp = () => {
        const f = document.getElementById("m-fp-form");
        if (!f) return;
        new FormData(f).forEach((v, k) => { p[k] = v; });
        p.depth_mode = formMode === "basic" ? "basic" : "advanced";
        if (f.querySelector("[data-m-fp-acc]")) {
          linkedSet.clear();
          f.querySelectorAll("[data-m-fp-acc]:checked").forEach((c) => linkedSet.add(String(c.dataset.mFpAcc)));
        }
      };
      document.getElementById("m-fp-basic").onclick = () => { syncTmp(); formMode = "basic"; drawSheet(); };
      document.getElementById("m-fp-adv").onclick = () => { syncTmp(); formMode = "advanced"; drawSheet(); };
      document.getElementById("m-fp-all").onclick = () => { syncTmp(); formMode = "all"; drawSheet(); };
      document.getElementById("m-fp-type").onchange = () => { syncTmp(); drawSheet(); };
      document.getElementById("m-fp-cancel").onclick = closeSheet;
      document.getElementById("m-fp-form").onsubmit = async (ev) => {
        ev.preventDefault();
        syncTmp();
        const tM = C.PLAN_TYPE_MAP[p.plan_type] || C.PLAN_TYPES[0];
        const arr = ensureTable("financial_plans");
        const rec = {
          ...(existing || {}),
          name: String(p.name || "").trim(),
          plan_type: p.plan_type,
          depth_mode: formMode === "basic" ? "basic" : "advanced",
          status: p.status || "active",
          horizon_months: Math.max(1, Number(p.horizon_months || 36)),
          start_date: p.start_date || new Date().toISOString().slice(0, 10),
          target_date: p.target_date || "",
          target_amount: Math.max(0, Number(p.target_amount || 0)),
          starting_amount: Math.max(0, Number(p.starting_amount || 0)),
          monthly_contribution: Math.max(0, Number(p.monthly_contribution || 0)),
          apr_pct: Math.max(0, Number(p.apr_pct || 0)),
          inflation_pct: Math.max(0, Number(p.inflation_pct || 0)),
          tax_fees_pct: Math.max(0, Number(p.tax_fees_pct || 7)),
          payoff_strategy: p.payoff_strategy || "avalanche",
          down_payment: Math.max(0, Number(p.down_payment || 0)),
          trade_in_value: Math.max(0, Number(p.trade_in_value || 0)),
          loan_term_months: Math.max(12, Number(p.loan_term_months || 60)),
          linked_account_ids: JSON.stringify(Array.from(linkedSet).map(Number)),
          notes: String(p.notes || "").trim(),
          auto_sync_balances: 1,
          color_hex: tM.color,
          icon: tM.icon,
          updated_at: new Date().toISOString(),
        };
        if (existing) {
          const idx = arr.findIndex((r) => String(r.id) === String(existing.id));
          if (idx >= 0) arr[idx] = rec;
        } else {
          rec.id = nextId(arr);
          arr.push(rec);
          selId = rec.id;
        }
        closeSheet();
        await commitLocalEdit(existing ? `Updated plan "${rec.name}"` : `Created plan "${rec.name}"`);
        render();
      };
    };
    drawSheet();
  }

  function handleClick(target, ctx) {
    const { ensureTable, tbl, nextId, commitLocalEdit, render, openSheet, closeSheet, toast } = ctx;
    const C = window.FinancialPlansCalc;
    if (!C) return false;
    if (target.closest("#btn-m-fp-new")) { openPlanSheet(null, ctx); return true; }
    const qk = target.closest("[data-m-fp-quick]");
    if (qk) { openPlanSheet({ plan_type: qk.dataset.mFpQuick, depth_mode: "basic", horizon_months: qk.dataset.mFpQuick === "retirement" ? 240 : 36, linked_account_ids: "[]", auto_sync_balances: 1 }, ctx); return true; }
    const msDone = target.closest("[data-fp-ms-done]");
    if (msDone) {
      const [, iid] = msDone.dataset.fpMsDone.split("|");
      const row = tbl("financial_plan_items").find((x) => String(x.id) === String(iid));
      if (row) { row.is_completed = 1; commitLocalEdit("Step done ✓"); }
      return true;
    }
    const msAdd = target.closest("[data-fp-ms-add]");
    if (msAdd) {
      const pid = Number(msAdd.dataset.fpMsAdd);
      openSheet(`<h3>Add a step</h3><form id="m-fpms-form" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>What needs to happen?</label><input class="m-input" name="title" required placeholder="e.g. Open a savings account" /></div>
        <div class="m-field"><label>By when (optional)</label><input class="m-input" type="date" name="target_date" /></div>
        <div class="m-btn-row"><button type="button" class="m-btn" id="m-fpms-cancel">Cancel</button><button type="submit" class="m-btn primary">Add step</button></div>
      </form>`);
      document.getElementById("m-fpms-cancel").onclick = closeSheet;
      document.getElementById("m-fpms-form").onsubmit = (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const items = ensureTable("financial_plan_items");
        items.push({ id: nextId(items), plan_id: pid, kind: "milestone", title: String(fd.get("title") || "").trim(), target_date: String(fd.get("target_date") || ""), amount: 0, is_completed: 0 });
        closeSheet();
        commitLocalEdit("Step added");
      };
      return true;
    }
    const roadB = target.closest("[data-fp-road]");
    if (roadB) { selId = roadB.dataset.fpRoad; whatIf = 0; render(); return true; }
    const selB = target.closest("[data-m-fp-sel]");
    if (selB) { selId = selB.dataset.mFpSel; whatIf = 0; render(); return true; }
    const edB = target.closest("[data-m-fp-edit]");
    if (edB) { const p = tbl("financial_plans").find((x) => String(x.id) === String(edB.dataset.mFpEdit)); if (p) openPlanSheet(p, ctx); return true; }
    const dlB = target.closest("[data-m-fp-del]");
    if (dlB) {
      if (!confirm("Delete this financial plan?")) return true;
      const arr = ensureTable("financial_plans");
      const items = ensureTable("financial_plan_items");
      const pid = String(dlB.dataset.mFpDel);
      const keepP = arr.filter((x) => String(x.id) !== pid); arr.length = 0; arr.push(...keepP);
      const keepI = items.filter((x) => String(x.plan_id) !== pid); items.length = 0; items.push(...keepI);
      selId = arr.length ? arr[0].id : null;
      commitLocalEdit("Deleted financial plan");
      return true;
    }
    const impD = target.closest("[data-m-fp-imp-debts]");
    if (impD) {
      const pid = Number(impD.dataset.mFpImpDebts);
      const items = ensureTable("financial_plan_items");
      const existing = new Set(items.filter((i) => Number(i.plan_id) === pid && i.linked_account_id).map((i) => String(i.linked_account_id)));
      let added = 0;
      tbl("accounts").forEach((a) => {
        if (Number(a.is_active) === 0 || !C.LIABILITY_TYPES.has(String(a.type || "").toLowerCase())) return;
        const bal = Math.abs(Number(a.balance || 0));
        if (bal <= 0 || existing.has(String(a.id))) return;
        items.push({ id: nextId(items), plan_id: pid, kind: "debt", title: a.name, amount: bal, monthly_amount: Number(a.monthly_payment || Math.max(15, bal * 0.025)), apr_pct: Number(a.apr || 0), linked_account_id: a.id, is_completed: 0 });
        added++;
      });
      commitLocalEdit(`Imported ${added} debt account(s)!`);
      return true;
    }
    const impS = target.closest("[data-m-fp-imp-school]");
    if (impS) {
      const pid = Number(impS.dataset.mFpImpSchool);
      const items = ensureTable("financial_plan_items");
      const seen = new Set(items.filter((i) => Number(i.plan_id) === pid).map((i) => String(i.title || "").toLowerCase()));
      let added = 0;
      tbl("school_items").forEach((si) => {
        const t = String(si.description || "");
        if (!t || seen.has(t.toLowerCase())) return;
        items.push({ id: nextId(items), plan_id: pid, kind: "tuition", title: t, amount: Math.abs(Number(si.amount || 0)), is_completed: 0 });
        seen.add(t.toLowerCase()); added++;
      });
      tbl("school_aid").forEach((sa) => {
        const t = String(sa.name || "");
        if (!t || seen.has(t.toLowerCase())) return;
        const k = String(sa.aid_type || "").toLowerCase().includes("loan") ? "loan" : "scholarship";
        items.push({ id: nextId(items), plan_id: pid, kind: k, title: t, amount: Math.abs(Number(sa.amount || 0)), apr_pct: Number(sa.interest_rate || 0), is_completed: 0 });
        seen.add(t.toLowerCase()); added++;
      });
      commitLocalEdit(`Imported ${added} school record(s)!`);
      return true;
    }
    const addIt = target.closest("[data-m-fp-add-item]");
    if (addIt) {
      const pid = Number(addIt.dataset.mFpAddItem);
      openSheet(`<h3>Add Plan Item</h3><form id="m-fpi-form" style="display:flex;flex-direction:column;gap:9px">
        <select class="m-select" name="kind"><option value="milestone">Milestone</option><option value="debt">Debt</option><option value="tuition">Tuition</option><option value="scholarship">Scholarship</option><option value="grant">Grant</option><option value="loan">Loan</option><option value="expense">Expense</option></select>
        <input class="m-input" name="title" placeholder="Title" required />
        <input class="m-input" type="number" step="0.01" name="amount" placeholder="Amount ($)" />
        <div class="m-btn-row"><button type="button" class="m-btn" id="m-fpi-cancel">Cancel</button><button type="submit" class="m-btn primary">Add</button></div>
      </form>`);
      document.getElementById("m-fpi-cancel").onclick = closeSheet;
      document.getElementById("m-fpi-form").onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const items = ensureTable("financial_plan_items");
        items.push({ id: nextId(items), plan_id: pid, kind: fd.get("kind"), title: String(fd.get("title") || ""), amount: Number(fd.get("amount") || 0), is_completed: 0 });
        closeSheet();
        await commitLocalEdit("Added plan item!");
        render();
      };
      return true;
    }
    const delIt = target.closest("[data-m-fpi-del]");
    if (delIt) {
      const items = ensureTable("financial_plan_items");
      const keep = items.filter((x) => String(x.id) !== String(delIt.dataset.mFpiDel));
      items.length = 0; items.push(...keep);
      commitLocalEdit("Removed plan item");
      return true;
    }
    return false;
  }

  function handleChange(target, ctx) {
    if (target && target.id === "m-fp-whatif") {
      whatIf = Number(target.value || 0);
      ctx.render();
      return true;
    }
    if (target && target.dataset && target.dataset.mFpiTog) {
      const row = ctx.tbl("financial_plan_items").find((x) => String(x.id) === String(target.dataset.mFpiTog));
      if (row) { row.is_completed = target.checked ? 1 : 0; ctx.commitLocalEdit(target.checked ? "Milestone completed!" : "Milestone reopened"); }
      return true;
    }
    return false;
  }

  window.MobileFinancialPlans = { renderTab, handleClick, handleChange };
})();
