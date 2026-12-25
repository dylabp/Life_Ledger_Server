/* =====================================================================
 * LifeLedger Shared Year in Review ("Wrapped" / "Replay") Renderer
 * Inspired by Spotify Wrapped & Apple Music Replay.
 *
 * Appears automatically near end of year (Dec 1 – Jan 15), can be forced
 * anytime from Developer Mode (`dev_wrapped_force_enabled`), and can be
 * dismissed for the year with 1 click (`wrapped_dismissed_year`).
 * Works identically on Desktop (API stats) & Mobile PWA (offline snapshot).
 * ===================================================================== */
window.LifeLedgerWrapped = (function () {
  "use strict";

  const GRADIENTS = [
    "linear-gradient(135deg, #0f172a 0%, #312e81 55%, #ec4899 100%)",
    "linear-gradient(135deg, #064e3b 0%, #059669 55%, #84cc16 100%)",
    "linear-gradient(135deg, #4c1d95 0%, #7c3aed 55%, #06b6d4 100%)",
    "linear-gradient(135deg, #1e3a8a 0%, #2563eb 50%, #38bdf8 100%)",
    "linear-gradient(135deg, #7c2d12 0%, #ea580c 55%, #facc15 100%)",
    "linear-gradient(135deg, #831843 0%, #e11d48 55%, #fb7185 100%)",
    "linear-gradient(135deg, #134e4a 0%, #0d9488 55%, #a7f3d0 100%)",
    "linear-gradient(135deg, #1f2937 0%, #4f46e5 55%, #f472b6 100%)",
  ];

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function money(n) {
    const v = Number(n || 0);
    const sign = v < 0 ? "-" : "";
    return `${sign}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  }

  function getActiveYear(now = new Date()) {
    return (now.getMonth() === 0 && now.getDate() <= 15) ? now.getFullYear() - 1 : now.getFullYear();
  }

  function isInWindow(now = new Date()) {
    const m = now.getMonth();
    return m === 11 || (m === 0 && now.getDate() <= 15);
  }

  function shouldShowTab(settings) {
    const s = settings || {};
    const yr = String(getActiveYear());
    const force = String(s.dev_wrapped_force_enabled || "false") === "true" || String(s.dev_wrapped_force_enabled || "0") === "1";
    if (force) return true;
    const dismissed = String(s.wrapped_dismissed_year || "");
    if (dismissed === yr) return false;
    return isInWindow();
  }

  // Offline computation for Mobile PWA directly from encrypted snapshot tables
  function computeFromSnapshot(snapshot, yearOverride, prefs) {
    const now = new Date();
    const yr = Number(yearOverride || getActiveYear(now));
    const prefix = `${yr}-`;
    const tables = (snapshot && snapshot.tables) || {};
    const tbl = (k) => (Array.isArray(tables[k]) ? tables[k] : []);
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const monthlySpend = Array(12).fill(0);
    const monthlyIncome = Array(12).fill(0);
    const monthlyEvents = Array(12).fill(0);
    const bumpM = (d) => {
      const s = String(d || "");
      if (s.startsWith(prefix) && s.length >= 7) {
        const idx = Number(s.slice(5, 7)) - 1;
        if (idx >= 0 && idx < 12) monthlyEvents[idx]++;
      }
    };

    const txs = tbl("transactions").filter((t) => String(t.date || "").startsWith(prefix));
    let income = 0, spend = 0;
    const merchMap = {}, catMap = {}, daySpend = {};
    let biggestTx = null;
    for (const tx of txs) {
      bumpM(tx.date);
      if (Number(tx.is_transfer || 0) === 1) continue;
      const amt = Number(tx.amount || 0);
      const aa = Math.abs(amt);
      const tp = String(tx.type || "").toLowerCase();
      const mi = Number(String(tx.date || "").slice(5, 7)) - 1;
      if (tp === "income" || tp === "deposit" || tp === "refund" || (tp === "" && amt > 0)) {
        income += aa; if (mi >= 0 && mi < 12) monthlyIncome[mi] += aa;
      } else if (tp === "expense" || tp === "payment" || amt < 0) {
        spend += aa; if (mi >= 0 && mi < 12) monthlySpend[mi] += aa;
        const mn = String(tx.merchant || tx.description || "Other").slice(0, 48);
        if (!merchMap[mn]) merchMap[mn] = { name: mn, count: 0, total: 0 };
        merchMap[mn].count++; merchMap[mn].total += aa;
        const ct = String(tx.category || "Other").slice(0, 40);
        catMap[ct] = (catMap[ct] || 0) + aa;
        const ds = String(tx.date || "").slice(0, 10);
        daySpend[ds] = (daySpend[ds] || 0) + aa;
        if (!biggestTx || aa > biggestTx.amount) biggestTx = { merchant: mn, amount: aa, date: ds };
      }
    }
    const netSaved = Math.round((income - spend) * 100) / 100;
    const savingsRate = income > 0 ? Math.round((netSaved / income) * 1000) / 10 : 0;
    const topMerchants = Object.values(merchMap).sort((a, b) => b.count - a.count || b.total - a.total).slice(0, 5);
    const topCategories = Object.entries(catMap).map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total).slice(0, 5);
    const bigDayEnt = Object.entries(daySpend).sort((a, b) => b[1] - a[1])[0];

    const accs = tbl("accounts");
    const liabSet = new Set(["credit_card", "pay_in_4", "student_loan", "car_loan", "auto_loan", "loan", "mortgage", "debt", "personal_loan"]);
    const assetsNow = accs.filter((a) => !liabSet.has(String(a.type || "").toLowerCase())).reduce((s, a) => s + Number(a.balance || 0), 0);
    const debtNow = accs.filter((a) => liabSet.has(String(a.type || "").toLowerCase())).reduce((s, a) => s + Math.abs(Number(a.balance || 0)), 0);
    const goals = tbl("goals");
    const goalsHit = goals.filter((g) => Number(g.target_amount || 0) > 0 && Number(g.current_amount || 0) >= Number(g.target_amount || 0)).length;

    const workouts = tbl("workouts").filter((w) => String(w.date || "").startsWith(prefix));
    workouts.forEach((w) => bumpM(w.date));
    const runs = tbl("runs").filter((r) => String(r.date || "").startsWith(prefix));
    runs.forEach((r) => bumpM(r.date));
    const runMiles = Math.round(runs.reduce((s, r) => s + Number(r.distance_mi || 0), 0) * 10) / 10;
    const wLogs = tbl("wellness_logs").filter((w) => String(w.date || "").startsWith(prefix));
    wLogs.forEach((w) => bumpM(w.date));
    const sleepV = wLogs.map((w) => Number(w.sleep_hours || 0)).filter((v) => v > 0);
    const stepV = wLogs.map((w) => Number(w.steps || 0)).filter((v) => v > 0);

    const medLogs = tbl("medication_logs").filter((m) => String(m.log_date || m.date || "").startsWith(prefix));
    medLogs.forEach((m) => bumpM(m.log_date || m.date));
    const dosesTaken = medLogs.filter((m) => m.status === "taken").length;
    const medById = {};
    tbl("medications").forEach((m) => { medById[String(m.id)] = m.name || "Medication"; });
    const medCnt = {};
    medLogs.filter((m) => m.status === "taken").forEach((m) => { const n = medById[String(m.med_id)] || "Medication"; medCnt[n] = (medCnt[n] || 0) + 1; });
    const topMed = (Object.entries(medCnt).sort((a, b) => b[1] - a[1])[0] || [""])[0];

    const dg = tbl("disc_golf_rounds").filter((r) => String(r.date || "").startsWith(prefix));
    dg.forEach((r) => bumpM(r.date));
    const remsDone = tbl("reminders").filter((r) => Number(r.is_completed || r.completed || 0) === 1 && String(r.completed_at || r.due_date || "").startsWith(prefix)).length;
    const notesCnt = tbl("notes").filter((n) => String(n.created_at || "").startsWith(prefix)).length;
    const peakSpendIdx = monthlySpend.indexOf(Math.max(...monthlySpend));
    const peakActIdx = monthlyEvents.indexOf(Math.max(...monthlyEvents));

    let cycleData = null;
    const cyOn = prefs && String(prefs.feature_cycle_tracker_enabled || "0") === "1";
    if (cyOn) {
      const clogs = tbl("cycle_logs").filter((c) => String(c.date || "").startsWith(prefix));
      if (clogs.length) {
        const sc = {};
        let pd = 0, ic = 0;
        clogs.forEach((c) => {
          bumpM(c.date);
          if (Number(c.is_period_day || 0) || ["light", "medium", "heavy"].includes(String(c.period_flow || ""))) pd++;
          if (Number(c.intimacy_logged || 0)) ic += Math.max(1, Number(c.intimacy_count || 1));
          try { JSON.parse(c.symptoms_json || "[]").forEach((sm) => { sc[sm] = (sc[sm] || 0) + 1; }); } catch {}
        });
        const disc = prefs && String(prefs.cycle_privacy_discreet || "1") !== "0";
        cycleData = { discreet: disc, days_logged: clogs.length, period_days: pd, top_symptoms: Object.entries(sc).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 4), intimacy_total: disc ? 0 : ic };
      }
    }

    const totalEvents = monthlyEvents.reduce((a, b) => a + b, 0) + remsDone + notesCnt;
    const yrs = [...new Set([yr, now.getFullYear(), ...tbl("transactions").map((t) => Number(String(t.date || "").slice(0, 4))).filter((n) => n > 2000)])].sort((a, b) => b - a);
    const archetype = workouts.length * 4 + runMiles * 2 > 30 ? { title: "The Motion Maker", emoji: "🏃", blurb: "Miles, reps, and consistency defined your year." }
      : dg.length >= 5 ? { title: "The Chain Chaser", emoji: "🥏", blurb: "Park days and scorecards made your season." }
      : dosesTaken >= 20 ? { title: "The Ritual Keeper", emoji: "💊", blurb: "Daily care added up to a steady year." }
      : savingsRate >= 15 ? { title: "The Wealth Builder", emoji: "💎", blurb: "You turned smart habits into real breathing room." }
      : { title: "The Life Architect", emoji: "✨", blurb: "Every small log built your year's story." };

    return {
      year: yr,
      available_years: yrs,
      total_events: totalEvents,
      archetype,
      money: { tx_count: txs.length, income, spend, net_saved: netSaved, savings_rate: savingsRate, top_merchants: topMerchants, top_categories: topCategories, biggest_tx: biggestTx, biggest_day: bigDayEnt ? { date: bigDayEnt[0], amount: bigDayEnt[1] } : null, peak_spend_month: spend > 0 ? monthNames[peakSpendIdx] : "", peak_spend_amount: monthlySpend[peakSpendIdx] || 0 },
      accounts: { count: accs.length, assets_now: assetsNow, debt_now: debtNow, net_worth_now: assetsNow - debtNow, net_worth_change: null, goals_total: goals.length, goals_hit: goalsHit },
      work: { paystubs: 0, gross_pay: 0, net_pay: 0 },
      gig: { entries: 0, trips: 0, pay: 0, tips: 0, miles: 0 },
      workouts: { count: workouts.length, minutes: workouts.reduce((s, w) => s + Number(w.duration_min || 0), 0), calories: workouts.reduce((s, w) => s + Number(w.calories || 0), 0), top_type: "" },
      running: { runs: runs.length, miles: runMiles, longest_mi: Math.max(0, ...runs.map((r) => Number(r.distance_mi || 0))) },
      wellness: { days_logged: wLogs.length, avg_sleep: sleepV.length ? Math.round((sleepV.reduce((a, b) => a + b, 0) / sleepV.length) * 10) / 10 : 0, total_steps: Math.round(stepV.reduce((a, b) => a + b, 0)), avg_steps: stepV.length ? Math.round(stepV.reduce((a, b) => a + b, 0) / stepV.length) : 0 },
      medications: { doses_taken: dosesTaken, doses_total: medLogs.length, adherence_pct: medLogs.length ? Math.round((dosesTaken / medLogs.length) * 1000) / 10 : 0, top_med: topMed },
      disc_golf: { rounds: dg.length, best_to_par: null, fav_course: "" },
      cycle: cycleData,
      life: { reminders_done: remsDone, notes: notesCnt, assignments_done: 0, checkins: 0 },
      monthly: monthNames.map((month, i) => ({ month, spend: monthlySpend[i], income: monthlyIncome[i], events: monthlyEvents[i] })),
      peak_activity_month: totalEvents > 0 ? monthNames[peakActIdx] : "",
    };
  }

  function buildSlides(data) {
    const d = data || {};
    const m = d.money || {};
    const a = d.accounts || {};
    const arch = d.archetype || { title: "Your Year", emoji: "✨", blurb: "" };
    const slides = [];

    slides.push({
      eyebrow: `LIFELEDGER ${d.year} WRAPPED`,
      title: `${arch.emoji} ${arch.title}`,
      hero: `${Number(d.total_events || 0).toLocaleString()}`,
      heroSub: "moments, logs & milestones tracked",
      body: `<p style="font-size:15px;opacity:0.92;max-width:460px;margin:10px auto 0">${esc(arch.blurb)}</p>`,
    });

    if ((m.tx_count || 0) > 0) {
      slides.push({
        eyebrow: "YOUR MONEY FLOW",
        title: m.net_saved >= 0 ? "You stayed in the green" : "Big year of spending",
        hero: money(m.net_saved),
        heroSub: `net cash flow (${m.savings_rate || 0}% savings rate)`,
        body: `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;max-width:440px;margin:14px auto 0">
            <div style="background:rgba(255,255,255,0.14);border-radius:14px;padding:12px"><div style="font-size:11px;opacity:0.8">Income In</div><div style="font-size:22px;font-weight:800">${money(m.income)}</div></div>
            <div style="background:rgba(255,255,255,0.14);border-radius:14px;padding:12px"><div style="font-size:11px;opacity:0.8">Total Spent</div><div style="font-size:22px;font-weight:800">${money(m.spend)}</div></div>
          </div>
          ${m.peak_spend_month ? `<div style="margin-top:12px;font-size:13px;opacity:0.9">Peak spending month: <strong>${esc(m.peak_spend_month)}</strong> (${money(m.peak_spend_amount)})</div>` : ""}
        `,
      });
    }

    if ((m.top_merchants || []).length || (m.top_categories || []).length) {
      const maxCat = Math.max(1, ...(m.top_categories || []).map((c) => Number(c.total || 0)));
      slides.push({
        eyebrow: "TOP SPOTS & CATEGORIES",
        title: m.top_merchants && m.top_merchants[0] ? `Most visited: ${m.top_merchants[0].name}` : "Where it went",
        hero: m.top_merchants && m.top_merchants[0] ? `${m.top_merchants[0].count}×` : `${(m.top_categories || []).length}`,
        heroSub: m.top_merchants && m.top_merchants[0] ? `${money(m.top_merchants[0].total)} spent there` : "top categories",
        body: `
          <div style="max-width:460px;margin:14px auto 0;text-align:left;display:flex;flex-direction:column;gap:8px">
            ${(m.top_categories || []).slice(0, 5).map((c) => `
              <div>
                <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:3px"><strong>${esc(c.name)}</strong><span>${money(c.total)}</span></div>
                <div style="height:8px;border-radius:999px;background:rgba(255,255,255,0.2);overflow:hidden"><div style="height:100%;width:${Math.max(6, Math.round((c.total / maxCat) * 100))}%;background:#fff;border-radius:999px"></div></div>
              </div>
            `).join("")}
          </div>
        `,
      });
    }

    if ((a.count || 0) > 0) {
      slides.push({
        eyebrow: "ACCOUNTS & GOALS",
        title: "Where you stand today",
        hero: money(a.net_worth_now),
        heroSub: `current net worth across ${a.count} account(s)`,
        body: `
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;max-width:440px;margin:14px auto 0">
            <div style="background:rgba(255,255,255,0.14);border-radius:14px;padding:12px"><div style="font-size:11px;opacity:0.8">Assets</div><div style="font-size:20px;font-weight:800">${money(a.assets_now)}</div></div>
            <div style="background:rgba(255,255,255,0.14);border-radius:14px;padding:12px"><div style="font-size:11px;opacity:0.8">Goals Hit</div><div style="font-size:20px;font-weight:800">${a.goals_hit || 0} / ${a.goals_total || 0}</div></div>
          </div>
          ${a.net_worth_change != null ? `<div style="margin-top:10px;font-size:13px">Net worth change this year: <strong>${a.net_worth_change >= 0 ? "+" : ""}${money(a.net_worth_change)}</strong></div>` : ""}
        `,
      });
    }

    const wk = d.workouts || {}, rn = d.running || {}, wl = d.wellness || {};
    if (wk.count > 0 || rn.runs > 0 || wl.days_logged > 0) {
      slides.push({
        eyebrow: "HEALTH & MOVEMENT",
        title: "You kept showing up",
        hero: rn.miles > 0 ? `${rn.miles} mi` : `${wk.count}`,
        heroSub: rn.miles > 0 ? `logged across ${rn.runs} run(s)` : `workout(s) • ${wk.minutes || 0} min`,
        body: `
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;max-width:440px;margin:14px auto 0">
            <div style="background:rgba(255,255,255,0.14);border-radius:14px;padding:10px"><div style="font-size:11px;opacity:0.8">Workouts</div><div style="font-size:20px;font-weight:800">${wk.count || 0}</div></div>
            <div style="background:rgba(255,255,255,0.14);border-radius:14px;padding:10px"><div style="font-size:11px;opacity:0.8">Avg Sleep</div><div style="font-size:20px;font-weight:800">${wl.avg_sleep ? `${wl.avg_sleep}h` : "—"}</div></div>
            <div style="background:rgba(255,255,255,0.14);border-radius:14px;padding:10px"><div style="font-size:11px;opacity:0.8">Avg Steps</div><div style="font-size:20px;font-weight:800">${wl.avg_steps ? Number(wl.avg_steps).toLocaleString() : "—"}</div></div>
            <div style="background:rgba(255,255,255,0.14);border-radius:14px;padding:10px"><div style="font-size:11px;opacity:0.8">Longest Run</div><div style="font-size:20px;font-weight:800">${rn.longest_mi ? `${rn.longest_mi} mi` : "—"}</div></div>
          </div>
        `,
      });
    }

    const med = d.medications || {};
    if (med.doses_taken > 0) {
      slides.push({
        eyebrow: "MEDICATIONS & RITUALS",
        title: med.top_med ? `Top ritual: ${med.top_med}` : "Steady routine",
        hero: `${med.doses_taken}`,
        heroSub: `doses logged (${med.adherence_pct || 0}% adherence)`,
        body: `<p style="font-size:14px;opacity:0.9;margin-top:10px">Consistency builds momentum — you showed up for your health ${med.doses_taken} times in ${d.year}.</p>`,
      });
    }

    if (d.cycle && d.cycle.days_logged > 0) {
      slides.push({
        eyebrow: "CYCLE & HEALTH REPLAY",
        title: `${d.cycle.days_logged} days tracked`,
        hero: `${d.cycle.period_days}`,
        heroSub: "period days logged privately on-device",
        body: `
          ${(d.cycle.top_symptoms || []).length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-top:12px">${d.cycle.top_symptoms.map((s) => `<span style="padding:5px 10px;border-radius:999px;background:rgba(255,255,255,0.18);font-size:12px">${esc(s.name)} (${s.count})</span>`).join("")}</div>` : ""}
          ${d.cycle.discreet ? `<div style="font-size:11.5px;opacity:0.75;margin-top:10px">Discreet privacy mode active</div>` : `<div style="font-size:12.5px;opacity:0.9;margin-top:10px">Intimacy logged: ${d.cycle.intimacy_total} time(s)</div>`}
        `,
      });
    }

    const mo = d.monthly || [];
    const maxEv = Math.max(1, ...mo.map((x) => Number(x.events || 0)));
    slides.push({
      eyebrow: "APPLE MUSIC REPLAY STYLE • MONTHLY RHYTHM",
      title: d.peak_activity_month ? `Your peak month was ${d.peak_activity_month}` : `All 12 months of ${d.year}`,
      hero: `${d.year}`,
      heroSub: "activity pulse across the year",
      body: `
        <div style="display:grid;grid-template-columns:repeat(12,1fr);gap:4px;align-items:end;height:120px;max-width:480px;margin:18px auto 6px">
          ${mo.map((x) => `<div style="display:flex;flex-direction:column;align-items:center;height:100%;justify-content:end">
            <div title="${esc(x.month)}: ${x.events} events • ${money(x.spend)}" style="width:100%;height:${Math.max(6, Math.round((Number(x.events || 0) / maxEv) * 90))}%;border-radius:5px 5px 2px 2px;background:rgba(255,255,255,${x.month === d.peak_activity_month ? "0.95" : "0.42"})"></div>
            <span style="font-size:9.5px;opacity:0.8;margin-top:4px">${esc(x.month.slice(0, 1))}</span>
          </div>`).join("")}
        </div>
      `,
    });

    const life = d.life || {}, dg = d.disc_golf || {}, gig = d.gig || {};
    slides.push({
      eyebrow: `SHAREABLE ${d.year} POSTER`,
      title: `${arch.emoji} ${d.year} Summary`,
      hero: arch.title,
      heroSub: `${Number(d.total_events || 0).toLocaleString()} total moments logged`,
      body: `
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;max-width:440px;margin:14px auto 0;text-align:left;font-size:12.5px">
          <div style="background:rgba(0,0,0,0.22);border-radius:12px;padding:10px">💸 Spent: <strong>${money(m.spend)}</strong></div>
          <div style="background:rgba(0,0,0,0.22);border-radius:12px;padding:10px">💎 Saved: <strong>${money(m.net_saved)}</strong></div>
          <div style="background:rgba(0,0,0,0.22);border-radius:12px;padding:10px">🏃 Moves: <strong>${wk.count || 0} wk / ${rn.miles || 0} mi</strong></div>
          <div style="background:rgba(0,0,0,0.22);border-radius:12px;padding:10px">💊 Meds: <strong>${med.doses_taken || 0} doses</strong></div>
          <div style="background:rgba(0,0,0,0.22);border-radius:12px;padding:10px">☑ Done: <strong>${life.reminders_done || 0} rem • ${life.notes || 0} notes</strong></div>
          <div style="background:rgba(0,0,0,0.22);border-radius:12px;padding:10px">🥏/🚗 Extra: <strong>${dg.rounds || 0} dg • ${gig.trips || 0} gig</strong></div>
        </div>
      `,
    });

    return slides;
  }

  function formatShareText(data) {
    const d = data || {};
    const m = d.money || {};
    const a = d.archetype || {};
    return [
      `✨ My ${d.year} LifeLedger Wrapped — ${a.emoji || ""} ${a.title || ""}`,
      `• Total moments logged: ${Number(d.total_events || 0).toLocaleString()}`,
      `• Income: ${money(m.income)} | Spent: ${money(m.spend)} | Net: ${money(m.net_saved)} (${m.savings_rate || 0}%)`,
      m.top_merchants && m.top_merchants[0] ? `• Top spot: ${m.top_merchants[0].name} (${m.top_merchants[0].count}×)` : "",
      d.workouts && d.workouts.count ? `• Workouts: ${d.workouts.count} | Runs: ${d.running.miles} mi` : "",
      d.medications && d.medications.doses_taken ? `• Medication doses logged: ${d.medications.doses_taken} (${d.medications.adherence_pct}%)` : "",
      d.peak_activity_month ? `• Peak month: ${d.peak_activity_month}` : "",
    ].filter(Boolean).join("\n");
  }

  function render(data, uiState) {
    const st = uiState || { idx: 0, grid: false, playing: false };
    const slides = buildSlides(data);
    const idx = Math.max(0, Math.min(slides.length - 1, Number(st.idx || 0)));
    const s = slides[idx];
    const grad = GRADIENTS[idx % GRADIENTS.length];
    const yrs = (data && data.available_years) || [getActiveYear()];

    return `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <strong style="font-size:16px">✨ ${esc(data.year)} Wrapped</strong>
          <select id="wr-year-sel" style="padding:4px 8px;border-radius:8px;border:1px solid rgba(128,128,128,0.35);background:transparent;color:inherit;font-size:12px">
            ${yrs.map((y) => `<option value="${y}" ${Number(y) === Number(data.year) ? "selected" : ""}>${y}</option>`).join("")}
          </select>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" id="btn-wr-grid" style="padding:5px 10px;border-radius:8px;border:1px solid rgba(128,128,128,0.35);background:transparent;color:inherit;cursor:pointer;font-size:12px">${st.grid ? "Story View" : "⊞ All Slides"}</button>
          <button type="button" id="btn-wr-copy" style="padding:5px 10px;border-radius:8px;border:1px solid rgba(128,128,128,0.35);background:transparent;color:inherit;cursor:pointer;font-size:12px">📋 Copy Summary</button>
          <button type="button" id="btn-wr-dismiss" style="padding:5px 10px;border-radius:8px;border:1px solid rgba(239,68,68,0.45);background:rgba(239,68,68,0.1);color:#ef4444;cursor:pointer;font-size:12px">✕ Hide for ${esc(data.year)}</button>
        </div>
      </div>

      ${st.grid ? `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">
          ${slides.map((sl, i) => `
            <div data-wr-jump="${i}" style="background:${GRADIENTS[i % GRADIENTS.length]};color:#fff;border-radius:20px;padding:22px 18px;cursor:pointer;text-align:center;box-shadow:0 12px 30px rgba(0,0,0,0.22)">
              <div style="font-size:10px;letter-spacing:1.4px;font-weight:700;opacity:0.85">${esc(sl.eyebrow)}</div>
              <div style="font-size:28px;font-weight:900;margin:8px 0 4px">${esc(sl.hero)}</div>
              <div style="font-size:12.5px;opacity:0.9">${esc(sl.title)}</div>
            </div>
          `).join("")}
        </div>
      ` : `
        <div style="background:${grad};color:#fff;border-radius:26px;padding:22px 20px 26px;min-height:430px;display:flex;flex-direction:column;justify-content:space-between;text-align:center;box-shadow:0 18px 46px rgba(0,0,0,0.3);position:relative;overflow:hidden">
          <div style="display:flex;gap:4px;margin-bottom:14px">
            ${slides.map((_, i) => `<div style="flex:1;height:4px;border-radius:999px;background:${i <= idx ? "#fff" : "rgba(255,255,255,0.28)"}"></div>`).join("")}
          </div>
          <div style="flex:1;display:flex;flex-direction:column;justify-content:center;padding:8px 6px">
            <div style="font-size:11px;letter-spacing:1.6px;font-weight:800;opacity:0.88">${esc(s.eyebrow)}</div>
            <div style="font-size:22px;font-weight:800;margin-top:8px">${esc(s.title)}</div>
            <div style="font-size:52px;font-weight:900;line-height:1.05;margin:12px 0 4px">${esc(s.hero)}</div>
            <div style="font-size:13.5px;opacity:0.88">${esc(s.heroSub)}</div>
            ${s.body || ""}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;gap:8px">
            <button type="button" id="btn-wr-prev" ${idx === 0 ? "disabled" : ""} style="padding:8px 16px;border-radius:999px;border:none;background:rgba(255,255,255,0.2);color:#fff;font-weight:700;cursor:pointer;opacity:${idx === 0 ? "0.4" : "1"}">‹ Prev</button>
            <button type="button" id="btn-wr-play" style="padding:7px 14px;border-radius:999px;border:1px solid rgba(255,255,255,0.35);background:transparent;color:#fff;font-size:12px;cursor:pointer">${st.playing ? "⏸ Pause" : "▶ Auto-Play"} • ${idx + 1}/${slides.length}</button>
            <button type="button" id="btn-wr-next" ${idx >= slides.length - 1 ? "disabled" : ""} style="padding:8px 16px;border-radius:999px;border:none;background:#fff;color:#111;font-weight:800;cursor:pointer;opacity:${idx >= slides.length - 1 ? "0.4" : "1"}">Next ›</button>
          </div>
        </div>
      `}
    `;
  }

  return {
    getActiveYear,
    isInWindow,
    shouldShowTab,
    computeFromSnapshot,
    buildSlides,
    formatShareText,
    render,
  };
})();
