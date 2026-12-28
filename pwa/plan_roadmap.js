/* LifeLedger — Plans Roadmap (shared by desktop and mobile). Pure status + timeline math plus small HTML helpers.
 * window.LL_ROADMAP: status(plan, items, proj, todayIso), timeline(rows, todayIso), html(rows, todayIso, opts) */
(function (root) {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const iso10 = (s) => String(s || "").slice(0, 10);
  function addMonths(iso, n) { const d = new Date(iso + "T00:00:00"); d.setMonth(d.getMonth() + n); return d.toISOString ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : iso; }
  function daysBetween(a, b) { return Math.round((Date.parse(b + "T00:00:00") - Date.parse(a + "T00:00:00")) / 86400000); }
  const monthLabel = (iso) => new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" });
  function finishMonths(proj) {
    if (!proj) return null;
    for (const k of ["reachedMonth", "months", "downSaveMonths"]) if (proj[k] !== undefined && proj[k] !== null && Number.isFinite(Number(proj[k]))) return Number(proj[k]);
    if (proj.kind === "school_financing") return proj.netGap <= 0 ? 0 : null;
    return null;
  }
  function milestones(items) {
    return (items || []).filter((it) => it.kind === "milestone" || iso10(it.target_date)).slice().sort((a, b) => (iso10(a.target_date) || "9999").localeCompare(iso10(b.target_date) || "9999") || (a.sort_order || 0) - (b.sort_order || 0));
  }
  function nextStep(plan, items) {
    const open = milestones(items).filter((it) => !Number(it.is_completed));
    return open.length ? open[0] : null;
  }
  /** state: done | on_track | at_risk | behind | no_target | no_finish */
  function status(plan, items, proj, today) {
    const ms = finishMonths(proj);
    const startIso = iso10(plan.start_date) || today;
    const finishIso = ms !== null ? addMonths(startIso, ms) : null;
    const target = iso10(plan.target_date);
    const next = nextStep(plan, items);
    const out = { finishIso, target, next, state: "no_target", label: "Add a target date", tone: "muted", why: "" };
    if (plan.status === "completed" || Number(proj && proj.progressPct) >= 100 || ms === 0) { out.state = "done"; out.label = "Done 🎉"; out.tone = "green"; out.why = "You've reached this goal."; return out; }
    if (plan.status === "paused") { out.state = "no_target"; out.label = "Paused"; out.tone = "muted"; out.why = "Paused plans aren't tracked."; return out; }
    if (!finishIso) {
      out.state = "no_finish"; out.label = "Needs a bigger monthly amount"; out.tone = "red";
      out.why = "At the current monthly amount this won't finish. Raise the monthly amount or lower the target.";
      return out;
    }
    if (!target) { out.why = `On the current path it finishes around ${monthLabel(finishIso)}. Add a target date to see if that's on time.`; return out; }
    const late = daysBetween(target, finishIso);
    if (late <= 0) { out.state = "on_track"; out.label = "On track"; out.tone = "green"; out.why = `Projected ${monthLabel(finishIso)}, before your ${monthLabel(target)} target.`; }
    else if (late <= 90) { out.state = "at_risk"; out.label = "Slightly behind"; out.tone = "amber"; out.why = `Projected ${monthLabel(finishIso)}, about ${Math.max(1, Math.round(late / 30))} month(s) after your ${monthLabel(target)} target.`; }
    else { out.state = "behind"; out.label = "Behind"; out.tone = "red"; out.why = `Projected ${monthLabel(finishIso)}, about ${Math.round(late / 30)} months after your ${monthLabel(target)} target. A higher monthly amount would close the gap.`; }
    // Simple, honest suggestion (ignores interest, so it errs on the high side): what monthly amount would hit the target on time.
    if (out.state === "at_risk" || out.state === "behind") {
      const tgt = Number(plan.target_amount) || 0, cur = Number(plan.monthly_contribution) || 0;
      const pct = Number(proj && proj.progressPct); const left = tgt > 0 && Number.isFinite(pct) ? tgt * (1 - Math.min(100, Math.max(0, pct)) / 100) : 0;
      const monthsLeft = Math.max(1, Math.round(daysBetween(today, target) / 30.44));
      if (left > 0 && cur > 0 && daysBetween(today, target) > 0) {
        const need = Math.ceil(left / monthsLeft);
        if (need > cur) { out.suggestMonthly = need; out.why += ` Roughly $${need.toLocaleString("en-US")} a month (instead of $${Math.round(cur).toLocaleString("en-US")}) would reach it by the target date.`; }
      }
    }
    return out;
  }
  /** rows: [{plan, items}] -> flat list of dated milestones with a state: done | overdue | soon | later */
  function timeline(rows, today) {
    const ev = [];
    rows.forEach((r) => milestones(r.items).forEach((it) => {
      const d = iso10(it.target_date); if (!d) return;
      const done = !!Number(it.is_completed), diff = daysBetween(today, d);
      ev.push({ date: d, title: it.title, plan: r.plan.name, icon: r.plan.icon || "🗺️", state: done ? "done" : diff < 0 ? "overdue" : diff <= 30 ? "soon" : "later", days: diff });
    }));
    return ev.sort((a, b) => a.date.localeCompare(b.date));
  }
  const TONE = { green: "var(--green,#00c805)", amber: "#f59e0b", red: "var(--red,#ff5000)", muted: "var(--text-muted,#8a8f98)" };
  const DOT = { done: "✅", overdue: "⚠️", soon: "🟡", later: "⚪" };
  /** rows: [{plan, items, st}]; opts.mobile -> uses m-card styling. Returns card HTML (empty string when there is nothing to show). */
  function html(rows, today, opts) {
    const o = opts || {};
    const act = rows.filter((r) => (r.plan.status || "active") !== "archived");
    if (!act.length) return "";
    const ev = timeline(act, today).filter((e) => e.state !== "done").slice(0, 8);
    const list = act.map((r) => `<div data-fp-road="${esc(r.plan.id)}" style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid rgba(128,128,128,.2);cursor:pointer">
        <div style="min-width:0"><div style="font-weight:700">${esc(r.plan.icon || "🗺️")} ${esc(r.plan.name)}</div>
        <div style="font-size:12px;opacity:.75">${esc(r.st.why)}</div>
        ${r.st.next ? `<div style="font-size:12px;margin-top:2px"><strong>Next step:</strong> ${esc(r.st.next.title)}${iso10(r.st.next.target_date) ? ` (by ${esc(monthLabel(iso10(r.st.next.target_date)))})` : ""} <button type="button" data-fp-ms-done="${esc(r.plan.id)}|${esc(r.st.next.id)}" title="Mark this step done" style="font-size:11.5px;padding:2px 8px;border-radius:8px;border:1px solid rgba(128,128,128,.4);background:none;color:inherit;cursor:pointer">✓ Done</button></div>` : ""}
        <div style="margin-top:3px"><button type="button" data-fp-ms-add="${esc(r.plan.id)}" style="font-size:11.5px;padding:2px 8px;border-radius:8px;border:1px solid rgba(128,128,128,.4);background:none;color:inherit;cursor:pointer">+ Add a step</button></div></div>
        <span style="white-space:nowrap;font-size:12px;font-weight:800;color:${TONE[r.st.tone]}">${esc(r.st.label)}</span></div>`).join("");
    const tl = ev.length ? `<div style="margin-top:10px"><div style="font-weight:700;font-size:12.5px;margin-bottom:4px">Coming up</div>${ev.map((e) => `<div style="display:flex;gap:8px;font-size:12.5px;padding:2px 0"><span>${DOT[e.state]}</span><span style="min-width:74px;opacity:.7">${esc(monthLabel(e.date))}</span><span>${esc(e.title)} <span style="opacity:.6">• ${esc(e.plan)}</span>${e.state === "overdue" ? ' <strong style="color:' + TONE.red + '">overdue</strong>' : ""}</span></div>`).join("")}</div>` : "";
    const cls = o.mobile ? "m-card" : "card";
    return `<div class="${cls}" style="margin-bottom:14px"><div class="${o.mobile ? "m-card-title" : "card-title"}">🧭 Roadmap</div>
      <div style="font-size:12.5px;opacity:.75;margin-bottom:4px">Where each plan stands against its target date, and what to do next. Tap a plan to open it.</div>${list}${tl}</div>`;
  }
  root.LL_ROADMAP = { status, timeline, html, milestones, finishMonths, addMonths };
})(typeof window !== "undefined" ? window : globalThis);
