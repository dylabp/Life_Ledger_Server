/* LifeLedger Mobile PWA — Analytics & Phone/Server Data Usage Dashboard (v3.2.0)
 *
 * Pure zero-dependency SVG/CSS charts + exact storage/quota telemetry so
 * phone-only users get full insight into finances, habits, fitness, and
 * synced storage without ever needing the desktop app or Admin console.
 */
(function (root) {
  "use strict";

  function fmtBytes(b) {
    const n = Math.max(0, Number(b) || 0);
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1073741824) return `${(n / 1048576).toFixed(2)} MB`;
    return `${(n / 1073741824).toFixed(2)} GB`;
  }

  function safeTbl(snapshot, name) {
    const t = snapshot && snapshot.tables;
    return t && Array.isArray(t[name]) ? t[name] : [];
  }

  function computeTableSizes(snapshot) {
    const tablesObj = (snapshot && snapshot.tables) || {};
    const enc = typeof TextEncoder === "function" ? new TextEncoder() : null;
    const byteLen = (s) => (enc ? enc.encode(s).length : s.length);
    const list = [];
    let totalRows = 0;
    Object.keys(tablesObj).forEach((name) => {
      const arr = Array.isArray(tablesObj[name]) ? tablesObj[name] : [];
      const bytes = byteLen(JSON.stringify(arr));
      totalRows += arr.length;
      if (arr.length > 0 || bytes > 2) list.push({ name, rows: arr.length, bytes });
    });
    list.sort((a, b) => b.bytes - a.bytes);
    const totalJsonBytes = snapshot ? byteLen(JSON.stringify(snapshot)) : 0;
    // AES-GCM (16B tag) + Base64 (~4/3) + envelope overhead
    const estBase64Bytes = totalJsonBytes ? Math.ceil((totalJsonBytes + 64) * (4 / 3)) + 256 : 0;
    return { totalJsonBytes, estBase64Bytes, totalRows, activeTables: list.filter((x) => x.rows > 0).length, totalTables: Object.keys(tablesObj).length, tables: list };
  }

  function computeLocalStorageBytes() {
    let totalBytes = 0;
    let appBytes = 0;
    let keyCount = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || "";
        const v = localStorage.getItem(k) || "";
        const sz = (k.length + v.length) * 2;
        totalBytes += sz;
        if (k.startsWith("ll_m_")) {
          appBytes += sz;
          keyCount++;
        }
      }
    } catch {}
    return { totalBytes, appBytes, keyCount };
  }

  async function computeCacheStats() {
    const out = { cacheNames: [], entryCount: 0, totalBytes: 0, supported: "caches" in window };
    if (!out.supported) return out;
    try {
      const keys = await caches.keys();
      const mine = keys.filter((k) => k.startsWith("lifeledger-mobile-"));
      out.cacheNames = mine;
      for (const name of mine) {
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        out.entryCount += reqs.length;
        for (const req of reqs) {
          try {
            const res = await cache.match(req);
            if (!res) continue;
            const cl = res.headers.get("content-length");
            if (cl && Number(cl) > 0) out.totalBytes += Number(cl);
            else {
              const buf = await res.clone().arrayBuffer();
              out.totalBytes += buf.byteLength;
            }
          } catch {}
        }
      }
    } catch {}
    return out;
  }

  function monthKey(iso) {
    const s = String(iso || "");
    return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : "";
  }

  function shortMonthLabel(ym) {
    const [, m] = ym.split("-");
    const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return names[Math.max(0, Math.min(11, Number(m) - 1))] || ym;
  }

  function lastNMonths(n) {
    const d = new Date();
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`);
    }
    return out;
  }

  function weekStartISO(daysAgo) {
    const d = new Date(Date.now() - daysAgo * 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function isIncomeTx(t) {
    return ["income", "deposit", "refund"].includes(String((t && t.type) || "").toLowerCase());
  }

  function isExpenseTx(t) {
    return ["expense", "withdrawal", "bill", "purchase"].includes(String((t && t.type) || "expense").toLowerCase());
  }

  function renderStorageSection(ctx, sizes, lsStats) {
    const { esc, meUsage, storageInfo, cacheStats, pendingQueue, offlineCacheReady, hasSample, connState, heartbeatMs, localRev, dirty } = ctx;
    const srvUsed = meUsage ? Number(meUsage.storage_bytes || 0) : null;
    const srvQuota = meUsage ? Number(meUsage.quota_bytes || 0) : null;
    const srvPct = srvQuota > 0 && srvUsed !== null ? Math.min(100, Math.round((srvUsed / srvQuota) * 1000) / 10) : 0;
    const srvBarCol = srvPct >= 90 ? "var(--red)" : srvPct >= 75 ? "var(--amber)" : "var(--green)";

    const devUsed = storageInfo && storageInfo.usage != null ? Number(storageInfo.usage) : null;
    const devQuota = storageInfo && storageInfo.quota != null ? Number(storageInfo.quota) : null;
    const devPct = devQuota > 0 && devUsed !== null ? Math.min(100, Math.round((devUsed / devQuota) * 1000) / 10) : 0;

    const topTables = sizes.tables.slice(0, 10);
    const maxTblBytes = Math.max(1, ...topTables.map((t) => t.bytes));

    const connPill = connState === "online"
      ? `<span class="m-pill green">Online${heartbeatMs ? ` ${heartbeatMs}ms` : ""}</span>`
      : connState === "offline"
      ? `<span class="m-pill amber">Offline</span>`
      : connState === "server_down"
      ? `<span class="m-pill red">Server Down</span>`
      : `<span class="m-pill neutral">Checking</span>`;

    return `
      <div class="m-card">
        <div class="m-card-title"><span>💾 Phone &amp; Server Data Usage</span>${connPill}</div>
        ${meUsage && srvQuota !== null ? `
          <div class="m-an-meter">
            <div class="m-an-meter-top">
              <strong>Sync Server Quota</strong>
              <span class="m-num">${fmtBytes(srvUsed)} / ${srvQuota > 0 ? fmtBytes(srvQuota) : "Unlimited"} (${srvPct}%)</span>
            </div>
            <div class="m-progress"><span style="width:${srvPct}%;background:${srvBarCol}"></span></div>
            <div class="m-row-sub">Latest server revision: <strong>r${Number(meUsage.latest_rev || localRev || 0)}</strong> • Account: <strong>${esc(meUsage.username || "")}</strong>${meUsage.status ? ` • ${esc(meUsage.status)}` : ""}</div>
          </div>
        ` : `<div class="m-row-sub">Sync Server Quota: <em>${connState === "online" ? "Tap Refresh Stats to fetch live server usage." : "Connect online to check server quota."}</em></div>`}

        ${devUsed !== null ? `
          <div class="m-an-meter">
            <div class="m-an-meter-top">
              <strong>On-Device Storage</strong>
              <span class="m-num">${fmtBytes(devUsed)}${devQuota ? ` / ${fmtBytes(devQuota)}` : ""} (${devPct}%)</span>
            </div>
            <div class="m-progress"><span style="width:${Math.max(devUsed > 0 ? 1 : 0, devPct)}%;background:var(--blue)"></span></div>
            <div class="m-row-sub">Persistence: <strong>${storageInfo.persisted ? "Persisted ✓" : "Best-effort"}</strong> • App Shell Cache: <strong>${offlineCacheReady ? "Ready ✓" : "Pending"}</strong></div>
          </div>
        ` : ""}

        <div class="m-kpi-grid-3">
          <div class="m-kpi-mini"><span>Snapshot</span><strong>${fmtBytes(sizes.totalJsonBytes)}</strong></div>
          <div class="m-kpi-mini"><span>Est. Enc.</span><strong>${fmtBytes(sizes.estBase64Bytes)}</strong></div>
          <div class="m-kpi-mini"><span>Rows</span><strong>${sizes.totalRows.toLocaleString()}</strong></div>
          <div class="m-kpi-mini"><span>SW Cache${cacheStats ? ` (${cacheStats.entryCount})` : ""}</span><strong>${cacheStats ? fmtBytes(cacheStats.totalBytes) : "—"}</strong></div>
          <div class="m-kpi-mini"><span>UI Prefs</span><strong>${fmtBytes(lsStats.appBytes)}</strong></div>
          <div class="m-kpi-mini"><span>Queue</span><strong>${(pendingQueue || []).length}${dirty ? " • dirty" : ""}</strong></div>
        </div>

        ${topTables.length ? `
          <div class="m-an-subhdr">Top Largest Synced Tables (${sizes.activeTables} non-empty of ${sizes.totalTables})</div>
          <div class="m-an-bars">
            ${topTables.map((t) => {
              const pct = Math.max(2, Math.round((t.bytes / maxTblBytes) * 100));
              const share = sizes.totalJsonBytes > 0 ? ((t.bytes / sizes.totalJsonBytes) * 100).toFixed(1) : "0.0";
              return `
                <div class="m-an-bar-row">
                  <div class="m-an-bar-lbl"><span>${esc(t.name)}</span><span class="m-num">${t.rows} rows • ${fmtBytes(t.bytes)} (${share}%)</span></div>
                  <div class="m-an-bar-track"><span style="width:${pct}%"></span></div>
                </div>`;
            }).join("")}
          </div>
        ` : `<div class="m-muted" style="font-size:12.5px">No data tables stored yet.</div>`}

        <div class="m-btn-row">
          <button type="button" class="m-btn sm" id="btn-an-refresh">↻ Refresh Stats</button>
          <button type="button" class="m-btn sm" id="btn-an-export">⬇ Export JSON</button>
        </div>
        ${hasSample ? `<button type="button" class="m-btn danger sm" id="btn-an-clear-sample">🗑 Remove Sample Data</button>` : ""}
      </div>
    `;
  }

  function renderCashFlowCard(ctx) {
    const { snapshot, money } = ctx;
    const txs = safeTbl(snapshot, "transactions");
    const months = lastNMonths(6);
    const map = {};
    months.forEach((m) => { map[m] = { inc: 0, exp: 0 }; });
    txs.forEach((t) => {
      const m = monthKey(t.date);
      if (!map[m]) return;
      const amt = Math.abs(Number(t.amount || 0));
      if (isIncomeTx(t)) map[m].inc += amt;
      else if (isExpenseTx(t)) map[m].exp += amt;
    });
    const maxVal = Math.max(100, ...months.flatMap((m) => [map[m].inc, map[m].exp]));
    const totInc = months.reduce((s, m) => s + map[m].inc, 0);
    const totExp = months.reduce((s, m) => s + map[m].exp, 0);
    const net = totInc - totExp;

    const W = 340, H = 132, padB = 22, padT = 10, plotH = H - padB - padT;
    const slotW = W / months.length;
    const bars = months.map((m, i) => {
      const x0 = i * slotW + 9;
      const bw = Math.max(8, (slotW - 22) / 2);
      const ih = Math.round((map[m].inc / maxVal) * plotH);
      const eh = Math.round((map[m].exp / maxVal) * plotH);
      return `
        <rect x="${x0}" y="${padT + plotH - ih}" width="${bw}" height="${Math.max(ih, map[m].inc > 0 ? 2 : 0)}" rx="3" fill="var(--green)" opacity="0.92"></rect>
        <rect x="${x0 + bw + 3}" y="${padT + plotH - eh}" width="${bw}" height="${Math.max(eh, map[m].exp > 0 ? 2 : 0)}" rx="3" fill="var(--red)" opacity="0.88"></rect>
        <text x="${i * slotW + slotW / 2}" y="${H - 5}" text-anchor="middle" font-size="10" fill="var(--text-muted)">${shortMonthLabel(m)}</text>
      `;
    }).join("");

    return `
      <div class="m-card">
        <div class="m-card-title"><span>📈 6-Month Cash Flow</span><span class="m-pill ${net >= 0 ? "green" : "red"}">${money(net, true)}</span></div>
        <svg class="m-an-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="6-month income and spending chart">
          <line x1="0" y1="${padT + plotH}" x2="${W}" y2="${padT + plotH}" stroke="var(--border-subtle)" stroke-width="1"></line>
          ${bars}
        </svg>
        <div class="m-an-legend">
          <span><i style="background:var(--green)"></i>Income <strong>${money(totInc)}</strong></span>
          <span><i style="background:var(--red)"></i>Spending <strong>${money(totExp)}</strong></span>
        </div>
      </div>
    `;
  }

  function renderNetWorthRatioCard(ctx) {
    const { money, computeNetSummary, computeFinanceStats30d } = ctx;
    const net = computeNetSummary();
    const fin = computeFinanceStats30d();
    const gross = Math.max(1, net.cash + net.invest + net.debt);
    const cashP = Math.round((net.cash / gross) * 100);
    const invP = Math.round((net.invest / gross) * 100);
    const debtP = Math.max(0, 100 - cashP - invP);

    return `
      <div class="m-card">
        <div class="m-card-title"><span>⚖ Balance Breakdown &amp; 30d Savings</span><span class="m-pill ${fin.savingsRate >= 0 ? "green" : "red"}">${fin.savingsRate}% saved</span></div>
        <div class="m-an-stack">
          ${net.cash > 0 ? `<span style="width:${cashP}%;background:var(--green)" title="Cash"></span>` : ""}
          ${net.invest > 0 ? `<span style="width:${invP}%;background:var(--blue)" title="Investments"></span>` : ""}
          ${net.debt > 0 ? `<span style="width:${debtP}%;background:var(--red)" title="Debt"></span>` : ""}
        </div>
        <div class="m-kpi-grid-3">
          <div class="m-kpi-mini"><span>Cash</span><strong class="m-pos">${money(net.cash)}</strong></div>
          <div class="m-kpi-mini"><span>Invest</span><strong style="color:var(--blue)">${money(net.invest)}</strong></div>
          <div class="m-kpi-mini"><span>Debt</span><strong class="m-neg">${money(net.debt)}</strong></div>
        </div>
        <div class="m-row-sub">30d Income: <strong class="m-pos">${money(fin.inc)}</strong> • 30d Spend: <strong class="m-neg">${money(fin.exp)}</strong> • Net: <strong class="${fin.net >= 0 ? "m-pos" : "m-neg"}">${money(fin.net, true)}</strong></div>
      </div>
    `;
  }

  function renderCategorySpendCard(ctx) {
    const { snapshot, esc, money } = ctx;
    const cutoff = weekStartISO(30);
    const byCat = {};
    let total = 0;
    safeTbl(snapshot, "transactions").forEach((t) => {
      if (!isExpenseTx(t)) return;
      if (t.date && t.date < cutoff) return;
      const amt = Math.abs(Number(t.amount || 0));
      const cat = String(t.category || "Other");
      byCat[cat] = (byCat[cat] || 0) + amt;
      total += amt;
    });
    const rows = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (!rows.length) {
      return `<div class="m-card"><div class="m-card-title"><span>🥧 Spending by Category (30d)</span></div><div class="m-muted" style="font-size:12.5px">No expenses recorded in the last 30 days.</div></div>`;
    }
    const maxV = rows[0][1] || 1;
    return `
      <div class="m-card">
        <div class="m-card-title"><span>🥧 Spending by Category (30d)</span><span class="m-pill neutral">${money(total)}</span></div>
        <div class="m-an-bars">
          ${rows.map(([c, amt]) => {
            const w = Math.max(3, Math.round((amt / maxV) * 100));
            const pct = total > 0 ? Math.round((amt / total) * 100) : 0;
            return `
              <div class="m-an-bar-row">
                <div class="m-an-bar-lbl"><span>${esc(c)}</span><span class="m-num">${money(amt)} (${pct}%)</span></div>
                <div class="m-an-bar-track"><span style="width:${w}%;background:var(--amber)"></span></div>
              </div>`;
          }).join("")}
        </div>
      </div>
    `;
  }

  function renderCreditCard(ctx) {
    const { snapshot } = ctx;
    const scores = [...safeTbl(snapshot, "credit_scores")].filter((s) => Number(s.score) > 0).sort((a, b) => String(a.date || "").localeCompare(String(b.date || ""))).slice(-12);
    if (!scores.length) return "";
    const vals = scores.map((s) => Number(s.score));
    const latest = vals[vals.length - 1];
    const delta = vals.length >= 2 ? latest - vals[0] : 0;
    const minV = Math.min(...vals) - 10;
    const maxV = Math.max(...vals) + 10;
    const span = Math.max(10, maxV - minV);
    const W = 320, H = 76, pad = 10;
    const pts = vals.map((v, i) => {
      const x = vals.length === 1 ? W / 2 : pad + (i / (vals.length - 1)) * (W - pad * 2);
      const y = pad + (1 - (v - minV) / span) * (H - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    return `
      <div class="m-card">
        <div class="m-card-title"><span>🛡 Credit Score Trend</span><span class="m-pill ${delta >= 0 ? "green" : "red"}">${latest} (${delta >= 0 ? "+" : ""}${delta})</span></div>
        <svg class="m-an-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Credit score line chart">
          <polyline fill="none" stroke="var(--green)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${pts}"></polyline>
          ${vals.map((v, i) => {
            const x = vals.length === 1 ? W / 2 : pad + (i / (vals.length - 1)) * (W - pad * 2);
            const y = pad + (1 - (v - minV) / span) * (H - pad * 2);
            return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="var(--green)"></circle>`;
          }).join("")}
        </svg>
      </div>
    `;
  }

  function renderRunningCard(ctx) {
    const { snapshot, esc, fmtPace } = ctx;
    const runs = safeTbl(snapshot, "runs");
    const shoes = safeTbl(snapshot, "running_shoes");
    if (!runs.length && !shoes.length) return "";
    const weeks = [];
    for (let i = 7; i >= 0; i--) {
      const start = weekStartISO(i * 7 + 6);
      const end = weekStartISO(i * 7);
      const mi = runs.filter((r) => r.date && r.date >= start && r.date <= end).reduce((s, r) => s + Number(r.distance_mi || 0), 0);
      weeks.push({ lbl: start.slice(5), mi });
    }
    const maxMi = Math.max(5, ...weeks.map((w) => w.mi));
    const totMi = runs.reduce((s, r) => s + Number(r.distance_mi || 0), 0);
    const totSec = runs.reduce((s, r) => s + Number(r.duration_sec ?? r.duration_seconds ?? 0), 0);
    const W = 340, H = 104, padB = 18, padT = 8, plotH = H - padB - padT;
    const slotW = W / weeks.length;
    const bars = weeks.map((w, i) => {
      const bh = Math.round((w.mi / maxMi) * plotH);
      const bw = Math.max(12, slotW - 14);
      const x = i * slotW + (slotW - bw) / 2;
      return `
        <rect x="${x}" y="${padT + plotH - bh}" width="${bw}" height="${Math.max(bh, w.mi > 0 ? 3 : 0)}" rx="3" fill="var(--blue)" opacity="0.9"></rect>
        <text x="${i * slotW + slotW / 2}" y="${H - 4}" text-anchor="middle" font-size="9" fill="var(--text-muted)">${w.lbl}</text>
      `;
    }).join("");

    const shoeHtml = shoes.filter((sh) => sh.active !== 0).map((sh) => {
      const runMi = runs.filter((r) => String(r.shoe_id) === String(sh.id)).reduce((s, r) => s + Number(r.distance_mi || 0), 0);
      const total = Number(sh.initial_miles || 0) + runMi;
      const target = Math.max(50, Number(sh.target_miles || 400));
      const pct = Math.min(100, Math.round((total / target) * 100));
      const col = pct >= 90 ? "var(--red)" : pct >= 75 ? "var(--amber)" : "var(--green)";
      return `
        <div class="m-an-bar-row">
          <div class="m-an-bar-lbl"><span>👟 ${esc(sh.name || sh.brand || "Shoe")}</span><span class="m-num">${total.toFixed(0)} / ${target} mi (${pct}%)</span></div>
          <div class="m-an-bar-track"><span style="width:${pct}%;background:${col}"></span></div>
        </div>`;
    }).join("");

    return `
      <div class="m-card">
        <div class="m-card-title"><span>🏃 Running (Last 8 Weeks)</span><span class="m-pill blue">${totMi.toFixed(1)} mi • ${fmtPace(totSec, totMi)}</span></div>
        <svg class="m-an-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="8-week running mileage chart">
          <line x1="0" y1="${padT + plotH}" x2="${W}" y2="${padT + plotH}" stroke="var(--border-subtle)" stroke-width="1"></line>
          ${bars}
        </svg>
        ${shoeHtml ? `<div class="m-an-bars">${shoeHtml}</div>` : ""}
      </div>
    `;
  }

  function renderDiscGolfCard(ctx) {
    const { snapshot, esc } = ctx;
    const allScores = safeTbl(snapshot, "disc_golf_scores");
    const isRoundPartial = (r, sc) => {
      if (Number(r.is_partial || 0) === 1 || r.is_partial === true) return true;
      if (sc && (Number(sc.is_partial || 0) === 1 || sc.is_partial === true)) return true;
      const parArr = r.hole_pars ? String(r.hole_pars).split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0) : [];
      const expected = Math.max(Number(r.holes_count || r.holes || parArr.length || 18), parArr.length);
      if (sc && sc.hole_scores) {
        const played = String(sc.hole_scores).split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0).length;
        if (played > 0 && played < expected) return true;
      }
      return false;
    };
    const entries = [...safeTbl(snapshot, "disc_golf_rounds")]
      .filter((r) => !Number(r.exclude_from_stats || 0) && !Number(r.is_scramble || 0) && (!r.round_format || String(r.round_format).toLowerCase() === "singles"))
      .map((r) => {
        const scs = allScores.filter((s) => String(s.round_id || "") === String(r.id || ""));
        const me = scs.find((s) => Number(s.is_me || 0) === 1 && !Number(s.is_team || 0)) || null;
        if (scs.length && !me) return null;
        if (isRoundPartial(r, me)) return null;
        const tot = Number((me && me.total_score) ?? r.total_score ?? r.score ?? 0);
        const par = Number(r.course_par ?? r.par ?? 54);
        if (tot <= 0 || par <= 0) return null;
        const diff = (me && me.to_par != null && me.to_par !== "" && Number.isFinite(Number(me.to_par))) ? Number(me.to_par) : (tot - par);
        return { r, diff };
      })
      .filter(Boolean)
      .sort((a, b) => String(a.r.date || "").localeCompare(String(b.r.date || "")))
      .slice(-12);
    if (!entries.length) return "";
    const diffs = entries.map((e) => e.diff);
    const rounds = entries.map((e) => e.r);
    const best = Math.min(...diffs);
    const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const fmtD = (v) => (v === 0 ? "E" : v > 0 ? `+${v}` : `${v}`);
    const maxAbs = Math.max(4, ...diffs.map((d) => Math.abs(d)));
    const W = 340, H = 96, midY = 48, halfH = 32;
    const slotW = W / Math.max(1, diffs.length);
    const bars = diffs.map((d, i) => {
      const bw = Math.min(44, Math.max(10, slotW - 10));
      const x = i * slotW + (slotW - bw) / 2;
      const h = Math.max(3, Math.round((Math.abs(d) / maxAbs) * halfH));
      const y = d <= 0 ? midY - h : midY;
      const col = d < 0 ? "var(--green)" : d === 0 ? "var(--text-muted)" : "var(--red)";
      return `<rect x="${x}" y="${y}" width="${bw}" height="${h}" rx="2.5" fill="${col}"></rect>`;
    }).join("");
    return `
      <div class="m-card">
        <div class="m-card-title"><span>🥏 Disc Golf vs Par</span><span class="m-pill ${avg <= 0 ? "green" : "neutral"}">Avg ${fmtD(Number(avg.toFixed(1)))} • Best ${fmtD(best)}</span></div>
        <svg class="m-an-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Disc golf scores vs par">
          <line x1="0" y1="${midY}" x2="${W}" y2="${midY}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"></line>
          ${bars}
        </svg>
        <div class="m-row-sub">Latest: <strong>${esc(rounds[rounds.length - 1].course_name || rounds[rounds.length - 1].course || "Round")}</strong> (${esc(rounds[rounds.length - 1].date || "")} • ${fmtD(diffs[diffs.length - 1])})</div>
      </div>
    `;
  }

  function renderRoutinesHealthCard(ctx) {
    const { snapshot, esc } = ctx;
    const routines = safeTbl(snapshot, "routines").filter((r) => r.is_active !== 0);
    const logs = safeTbl(snapshot, "routine_logs");
    const wellness = safeTbl(snapshot, "wellness_daily");
    const meds = safeTbl(snapshot, "medications").filter((m) => m.active !== 0);
    if (!routines.length && !wellness.length && !meds.length) return "";

    const days = [];
    for (let i = 13; i >= 0; i--) {
      const iso = weekStartISO(i);
      const done = logs.filter((l) => l.log_date === iso && l.status === "completed").length;
      const denom = Math.max(1, routines.length);
      days.push({ iso, pct: routines.length ? Math.min(100, Math.round((done / denom) * 100)) : 0 });
    }
    const adh = routines.length ? Math.round(days.reduce((s, d) => s + d.pct, 0) / days.length) : 0;

    const avgField = (fn) => {
      const vals = wellness.map(fn).filter((v) => Number.isFinite(v) && v > 0);
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    };
    const avgSleep = avgField((w) => Number(w.sleep_hours));
    const avgSteps = avgField((w) => Number(w.steps));
    const avgWater = avgField((w) => Number(w.water_oz));
    const lowMeds = meds.filter((m) => m.pills_remaining != null && Number(m.pills_remaining) <= 7);

    return `
      <div class="m-card">
        <div class="m-card-title"><span>🔁 Habits, Wellness &amp; Meds</span>${routines.length ? `<span class="m-pill ${adh >= 70 ? "green" : "amber"}">${adh}% 14d</span>` : ""}</div>
        ${routines.length ? `
          <div class="m-an-strip14">
            ${days.map((d) => `<span title="${esc(d.iso)}: ${d.pct}%" style="height:${Math.max(12, d.pct)}%;background:${d.pct >= 80 ? "var(--green)" : d.pct >= 40 ? "var(--amber)" : "var(--surface-2)"}"></span>`).join("")}
          </div>
        ` : ""}
        ${(avgSleep || avgSteps || avgWater) ? `
          <div class="m-kpi-grid-3">
            <div class="m-kpi-mini"><span>Avg Sleep</span><strong>${avgSleep ? avgSleep.toFixed(1) + "h" : "—"}</strong></div>
            <div class="m-kpi-mini"><span>Avg Steps</span><strong>${avgSteps ? Math.round(avgSteps).toLocaleString() : "—"}</strong></div>
            <div class="m-kpi-mini"><span>Avg Water</span><strong>${avgWater ? Math.round(avgWater) + " oz" : "—"}</strong></div>
          </div>
        ` : ""}
        ${lowMeds.length ? `<div class="m-banner warn"><strong>Low Medication Alert:</strong> ${lowMeds.map((m) => `${esc(m.name)} (${m.pills_remaining} left)`).join(", ")}</div>` : (meds.length ? `<div class="m-row-sub">💊 ${meds.length} active medication(s) • all stocked (&gt;7 left).</div>` : "")}
      </div>
    `;
  }

  function renderShoppingSparkCard(ctx) {
    const { snapshot, money } = ctx;
    const shopItems = safeTbl(snapshot, "shopping_items");
    const spark = safeTbl(snapshot, "spark_entries");
    if (!shopItems.length && !spark.length) return "";

    const checked = shopItems.filter((i) => Number(i.is_checked)).length;
    const shopPct = shopItems.length ? Math.round((checked / shopItems.length) * 100) : 0;
    const openEst = shopItems.filter((i) => !Number(i.is_checked)).reduce((s, i) => s + Number(i.est_price || 0) * Math.max(1, Number(i.quantity || 1)), 0);

    const spMi = spark.reduce((s, e) => s + Number(e.mileage || 0), 0);
    const spHrs = spark.reduce((s, e) => s + Number(e.hours_worked || 0), 0);
    const spGross = spark.reduce((s, e) => s + Number(e.gross_pay ?? (Number(e.base_pay || 0) + Number(e.tips || 0) + Number(e.incentives || 0))), 0);
    const spGas = spark.reduce((s, e) => s + Number(e.gas_expense || 0), 0);
    const spNet = spGross - spGas;
    const perHr = spHrs > 0 ? spGross / spHrs : 0;

    return `
      <div class="m-card">
        <div class="m-card-title"><span>🛒 Shopping &amp; Gig Insights</span></div>
        <div class="m-kpi-grid-3">
          <div class="m-kpi-mini"><span>Shop Done</span><strong>${shopItems.length ? `${checked}/${shopItems.length} (${shopPct}%)` : "—"}</strong></div>
          <div class="m-kpi-mini"><span>Open Est.</span><strong>${openEst > 0 ? money(openEst) : "—"}</strong></div>
          <div class="m-kpi-mini"><span>Spark $/hr</span><strong>${perHr > 0 ? money(perHr) : "—"}</strong></div>
        </div>
        ${spark.length ? `<div class="m-row-sub">🚗 Spark: <strong>${spMi.toFixed(1)} mi</strong> • Gross <strong>${money(spGross)}</strong> • Net after gas <strong class="${spNet >= 0 ? "m-pos" : "m-neg"}">${money(spNet)}</strong></div>` : ""}
      </div>
    `;
  }

  function render(ctx) {
    const sizes = computeTableSizes(ctx.snapshot);
    const lsStats = computeLocalStorageBytes();
    const srvQuota = ctx.meUsage && Number(ctx.meUsage.quota_bytes) > 0 ? Number(ctx.meUsage.quota_bytes) : 0;
    const srvUsed = ctx.meUsage ? Number(ctx.meUsage.storage_bytes || 0) : 0;
    const quotaBadge = srvQuota > 0
      ? `<span class="m-pill ${srvUsed / srvQuota > 0.85 ? "amber" : "green"}">${Math.round((srvUsed / srvQuota) * 100)}% quota</span>`
      : `<span class="m-pill green">${fmtBytes(sizes.totalJsonBytes)}</span>`;

    if (!ctx.snapshot) {
      return `
        <div class="m-card m-card-hero">
          <div class="m-card-title"><span>📊 Analytics &amp; Data Usage</span>${quotaBadge}</div>
          <div class="m-muted" style="font-size:13px">Load sample data or start fresh from <strong>Today</strong> / <strong>More</strong> to unlock full charts. Live storage telemetry is shown below.</div>
        </div>
        ${renderStorageSection(ctx, sizes, lsStats)}
      `;
    }

    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>📊 Analytics &amp; Storage</span>${quotaBadge}</div>
        <div class="m-kpi-grid-3">
          <div class="m-kpi-mini"><span>Snapshot</span><strong>${fmtBytes(sizes.totalJsonBytes)}</strong></div>
          <div class="m-kpi-mini"><span>Total Rows</span><strong>${sizes.totalRows.toLocaleString()}</strong></div>
          <div class="m-kpi-mini"><span>Revision</span><strong>r${Number(ctx.localRev || 0)}${ctx.dirty ? "*" : ""}</strong></div>
        </div>
      </div>
      ${renderStorageSection(ctx, sizes, lsStats)}
      ${renderCashFlowCard(ctx)}
      ${renderNetWorthRatioCard(ctx)}
      ${renderCategorySpendCard(ctx)}
      ${renderCreditCard(ctx)}
      ${renderRunningCard(ctx)}
      ${renderDiscGolfCard(ctx)}
      ${renderRoutinesHealthCard(ctx)}
      ${renderShoppingSparkCard(ctx)}
    `;
  }

  function computeLocalStorageBreakdown() {
    const groups = {
      prefs: { label: "App Prefs & Themes", bytes: 0, count: 0 },
      drafts: { label: "Form Drafts", bytes: 0, count: 0 },
      backups: { label: "Backup History Log", bytes: 0, count: 0 },
      mail: { label: "Cached Mail", bytes: 0, count: 0 },
      other: { label: "Other App Keys", bytes: 0, count: 0 },
    };
    let totalBytes = 0;
    let appBytes = 0;
    let keyCount = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || "";
        const v = localStorage.getItem(k) || "";
        const sz = (k.length + v.length) * 2;
        totalBytes += sz;
        if (k.startsWith("ll_m_")) {
          appBytes += sz;
          keyCount++;
          if (k.startsWith("ll_m_draft_")) { groups.drafts.bytes += sz; groups.drafts.count++; }
          else if (k === "ll_m_backup_log" || k === "ll_m_last_backup_at") { groups.backups.bytes += sz; groups.backups.count++; }
          else if (k.includes("mail")) { groups.mail.bytes += sz; groups.mail.count++; }
          else if (["ll_m_theme", "ll_m_theme_mode", "ll_m_focus", "ll_m_mode", "ll_m_density", "ll_m_font_scale", "ll_m_app_layout", "ll_m_mobile_layout", "ll_m_colors"].includes(k)) { groups.prefs.bytes += sz; groups.prefs.count++; }
          else { groups.other.bytes += sz; groups.other.count++; }
        }
      }
    } catch {}
    return { totalBytes, appBytes, keyCount, groups };
  }

  function domainForTable(name) {
    const n = String(name || "").toLowerCase();
    if (/account|transaction|budget|goal|subscription|bill|holding|invest|credit|retirement|401k|ira|tax|debt|loan|paystub|spark|gig|shopping/.test(n)) return "finance";
    if (/checkin|wellness|med|sleep|water|habit|routine|mood|journal|weight/.test(n)) return "wellness";
    if (/disc|run|workout|shoe|course|gps|garmin/.test(n)) return "fitness";
    if (/work|shift|school|class|assignment|exam|grade|vehicle|car|maint|mileage|calendar|event|task|note/.test(n)) return "life";
    if (/vault|password|lockdown|mail|email|security|totp|recovery/.test(n)) return "security";
    return "other";
  }

  function renderDataStoragePage(ctx) {
    const {
      esc, snapshot, localRev, dirty, pendingQueue, connState, heartbeatMs,
      offlineCacheReady, storageInfo, meUsage, cacheStats, backupLog,
      serverUrl, authUser, authRole, lastSyncAt, cloudBackupsCount, cloudMaxBackups,
      cloudRevsCount, showAllTables,
    } = ctx;
    const sizes = computeTableSizes(snapshot);
    const ls = computeLocalStorageBreakdown();
    const bLog = Array.isArray(backupLog) ? backupLog : [];

    const domainMeta = {
      finance: { label: "Finance & Bills", color: "#00c805", bytes: 0, rows: 0 },
      wellness: { label: "Daily & Wellness", color: "#38bdf8", bytes: 0, rows: 0 },
      fitness: { label: "Fitness & Disc Golf", color: "#f59e0b", bytes: 0, rows: 0 },
      life: { label: "Work, School & Life", color: "#a78bfa", bytes: 0, rows: 0 },
      security: { label: "Vault, Security & Mail", color: "#ec4899", bytes: 0, rows: 0 },
      other: { label: "Settings & Other", color: "#64748b", bytes: 0, rows: 0 },
    };
    sizes.tables.forEach((t) => {
      const dm = domainMeta[domainForTable(t.name)] || domainMeta.other;
      dm.bytes += t.bytes;
      dm.rows += t.rows;
    });
    const domains = Object.values(domainMeta).filter((d) => d.bytes > 0 || d.rows > 0);
    const totalDomBytes = Math.max(1, domains.reduce((s, d) => s + d.bytes, 0));

    const srvUsed = meUsage ? Number(meUsage.storage_bytes || 0) : null;
    const srvQuota = meUsage ? Number(meUsage.quota_bytes || 0) : null;
    const srvPct = srvQuota > 0 && srvUsed !== null ? Math.min(100, Math.round((srvUsed / srvQuota) * 1000) / 10) : 0;
    const srvBarCol = srvPct >= 90 ? "var(--red)" : srvPct >= 75 ? "var(--amber)" : "var(--green)";

    const devUsed = storageInfo && storageInfo.usage != null ? Number(storageInfo.usage) : null;
    const devQuota = storageInfo && storageInfo.quota != null ? Number(storageInfo.quota) : null;
    const devPct = devQuota > 0 && devUsed !== null ? Math.min(100, Math.round((devUsed / devQuota) * 1000) / 10) : 0;

    const connPill = connState === "online"
      ? `<span class="m-pill green">Online${heartbeatMs ? ` ${heartbeatMs}ms` : ""}</span>`
      : connState === "offline"
      ? `<span class="m-pill amber">Offline</span>`
      : connState === "server_down"
      ? `<span class="m-pill red">Server Down</span>`
      : `<span class="m-pill neutral">Local Only</span>`;

    const allTbls = showAllTables ? sizes.tables : sizes.tables.filter((t) => t.rows > 0);
    const maxTblBytes = Math.max(1, ...sizes.tables.map((t) => t.bytes));

    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>💽 My Data &amp; Storage</span>${connPill}</div>
        <div class="m-muted" style="font-size:12px">Complete breakdown of what is saved, where it lives on this device &amp; server, and your backup history. Available to all users.</div>
        <div class="m-kpi-grid-3">
          <div class="m-kpi-mini"><span>Snapshot</span><strong>${fmtBytes(sizes.totalJsonBytes)}</strong></div>
          <div class="m-kpi-mini"><span>Total Rows</span><strong>${sizes.totalRows.toLocaleString()}</strong></div>
          <div class="m-kpi-mini"><span>Tables</span><strong>${sizes.activeTables}/${sizes.totalTables}</strong></div>
          <div class="m-kpi-mini"><span>Local Backups</span><strong>${bLog.length}</strong></div>
          <div class="m-kpi-mini"><span>Cache Files</span><strong>${cacheStats ? `${cacheStats.entryCount} (${fmtBytes(cacheStats.totalBytes)})` : "—"}</strong></div>
          <div class="m-kpi-mini"><span>Cloud Rev</span><strong>${authUser ? `r${Number((meUsage && meUsage.latest_rev) || localRev || 0)}` : "Local"}</strong></div>
        </div>
        <div class="m-btn-row" style="flex-wrap:wrap">
          <button type="button" class="m-btn primary sm" id="btn-md-backup">⬇ Save Local Backup</button>
          <button type="button" class="m-btn sm" id="btn-md-refresh">↻ Refresh Stats</button>
          ${authUser ? `<button type="button" class="m-btn sm" id="btn-md-sync">☁ Sync Now</button>` : ""}
        </div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>📍 Where Your Data Is Stored</span></div>
        <div class="m-row" style="flex-direction:column;align-items:flex-start;gap:3px">
          <div style="font-weight:700;font-size:13px">1. Encrypted Device Database (IndexedDB)</div>
          <div class="m-row-sub">Store: <code>lifeledger_pwa</code> • Holds your encrypted snapshot (<strong>${fmtBytes(sizes.estBase64Bytes)}</strong> est. encrypted), keystore, and offline queue (<strong>${(pendingQueue || []).length}</strong> pending${dirty ? " • unsynced edits" : ""}).</div>
          ${devUsed !== null ? `
            <div style="width:100%;margin-top:4px">
              <div class="m-an-meter-top" style="font-size:11.5px"><span>Browser Quota Used</span><span class="m-num">${fmtBytes(devUsed)}${devQuota ? ` / ${fmtBytes(devQuota)}` : ""} (${devPct}%)</span></div>
              <div class="m-progress"><span style="width:${Math.max(devUsed > 0 ? 1 : 0, devPct)}%;background:var(--blue)"></span></div>
            </div>
            <div class="m-row-sub">Persistence: <strong>${storageInfo.persisted ? "Persisted ✓" : "Best-effort (browser may evict if disk is nearly full — keep offline backups!)"}</strong></div>
          ` : `<div class="m-row-sub">Storage estimate unavailable on this browser.</div>`}
        </div>

        <div class="m-row" style="flex-direction:column;align-items:flex-start;gap:3px">
          <div style="font-weight:700;font-size:13px">2. Offline App Shell Cache (Cache Storage)</div>
          <div class="m-row-sub">Status: <strong>${offlineCacheReady ? "Ready Offline ✓" : "Pending"}</strong> • Cached files: <strong>${cacheStats ? cacheStats.entryCount : 0}</strong> (${cacheStats ? fmtBytes(cacheStats.totalBytes) : "—"})</div>
          ${cacheStats && cacheStats.cacheNames.length ? `<div class="m-row-sub">Cache name(s): ${cacheStats.cacheNames.map((n) => `<code>${esc(n)}</code>`).join(", ")}</div>` : ""}
        </div>

        <div class="m-row" style="flex-direction:column;align-items:flex-start;gap:3px">
          <div style="font-weight:700;font-size:13px">3. Local Browser Storage (localStorage)</div>
          <div class="m-row-sub"><strong>${ls.keyCount}</strong> LifeLedger keys using <strong>${fmtBytes(ls.appBytes)}</strong> (total origin: ${fmtBytes(ls.totalBytes)})</div>
          <div style="width:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px;font-size:11.5px;margin-top:3px">
            ${Object.values(ls.groups).map((g) => `<div class="m-muted">${esc(g.label)}: <strong style="color:var(--text)">${g.count} (${fmtBytes(g.bytes)})</strong></div>`).join("")}
          </div>
          <div class="m-btn-row" style="margin-top:6px">
            <button type="button" class="m-btn sm" id="btn-md-clear-drafts">🧹 Clear Safe Drafts &amp; Temp Cache</button>
          </div>
        </div>

        <div class="m-row" style="flex-direction:column;align-items:flex-start;gap:3px;border-bottom:none">
          <div style="font-weight:700;font-size:13px">4. Sync Server (E2EE Cloud)</div>
          ${authUser ? `
            <div class="m-row-sub">Server: <code>${esc(serverUrl || "Same Origin")}</code> • Account: <strong>${esc(authUser)}</strong> (${esc(authRole || "user")})</div>
            <div class="m-row-sub">Last sync: <strong>${esc(lastSyncAt ? String(lastSyncAt).slice(0, 16).replace("T", " ") + " UTC" : "Not yet")}</strong> • Revisions: <strong>${cloudRevsCount != null ? cloudRevsCount : "—"}</strong> • Cloud backups: <strong>${cloudBackupsCount != null ? `${cloudBackupsCount}${cloudMaxBackups ? ` / ${cloudMaxBackups}` : ""}` : "—"}</strong></div>
            ${meUsage && srvQuota !== null ? `
              <div style="width:100%;margin-top:4px">
                <div class="m-an-meter-top" style="font-size:11.5px"><span>Account Cloud Quota</span><span class="m-num">${fmtBytes(srvUsed)} / ${srvQuota > 0 ? fmtBytes(srvQuota) : "Unlimited"} (${srvPct}%)</span></div>
                <div class="m-progress"><span style="width:${Math.max(srvUsed > 0 ? 1 : 0, srvPct)}%;background:${srvBarCol}"></span></div>
              </div>
            ` : ""}
          ` : `<div class="m-row-sub"><em>Not signed in to a Sync Server — 100% of your data lives locally on this device.</em></div>`}
        </div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>📊 Storage Breakdown by Category</span><span class="m-pill neutral">${fmtBytes(sizes.totalJsonBytes)}</span></div>
        ${domains.length ? `
          <div class="m-an-stack" style="margin-bottom:8px">
            ${domains.map((d) => `<span style="width:${Math.max(1.5, (d.bytes / totalDomBytes) * 100).toFixed(1)}%;background:${d.color}" title="${esc(d.label)}: ${fmtBytes(d.bytes)}"></span>`).join("")}
          </div>
          <div style="display:flex;flex-direction:column;gap:6px">
            ${domains.sort((a, b) => b.bytes - a.bytes).map((d) => `
              <div class="m-row" style="padding:5px 0">
                <span style="display:inline-flex;align-items:center;gap:7px;font-size:12.5px"><span style="width:10px;height:10px;border-radius:3px;background:${d.color};display:inline-block"></span><strong>${esc(d.label)}</strong></span>
                <span class="m-num" style="font-size:12px">${d.rows.toLocaleString()} rows • <strong>${fmtBytes(d.bytes)}</strong></span>
              </div>
            `).join("")}
          </div>
        ` : `<div class="m-muted" style="font-size:12.5px">No data recorded yet.</div>`}
      </div>

      <div class="m-card">
        <div class="m-card-title">
          <span>🗄 Every Data Table (${sizes.activeTables} active / ${sizes.totalTables})</span>
          <button type="button" class="m-pill neutral" style="border:none;cursor:pointer" id="btn-md-toggle-empty">${showAllTables ? "Hide Empty" : "Show Empty"}</button>
        </div>
        ${allTbls.length ? `
          <div class="m-an-bars">
            ${allTbls.map((t) => {
              const pct = t.bytes > 0 ? Math.max(2, Math.round((t.bytes / maxTblBytes) * 100)) : 0;
              const share = sizes.totalJsonBytes > 0 ? ((t.bytes / sizes.totalJsonBytes) * 100).toFixed(1) : "0.0";
              return `
                <div class="m-an-bar-row">
                  <div class="m-an-bar-lbl"><span><code>${esc(t.name)}</code></span><span class="m-num">${t.rows} rows • ${fmtBytes(t.bytes)} (${share}%)</span></div>
                  <div class="m-an-bar-track"><span style="width:${pct}%"></span></div>
                </div>`;
            }).join("")}
          </div>
        ` : `<div class="m-muted" style="font-size:12.5px">No tables to show.</div>`}
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>💾 Backup History (${bLog.length} saved from this phone)</span></div>
        ${bLog.length ? `
          <div style="display:flex;flex-direction:column;gap:4px">
            ${bLog.slice(0, 12).map((b) => `
              <div class="m-row" style="padding:5px 0">
                <div style="min-width:0"><div style="font-size:12.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(b.name || "backup.json")}</div><div class="m-row-sub">${esc(String(b.at || "").slice(0, 16).replace("T", " "))} • ${Number(b.rows || 0).toLocaleString()} rows</div></div>
                <strong class="m-num" style="font-size:12px">${fmtBytes(b.bytes || 0)}</strong>
              </div>
            `).join("")}
          </div>
        ` : `<div class="m-muted" style="font-size:12.5px">No local backups exported from this browser yet. Tap <strong>Save Local Backup</strong> above to create your first offline copy!</div>`}
        <div class="m-btn-row" style="margin-top:8px">
          <button type="button" class="m-btn sm" id="btn-md-open-data">🗂 Browse Categories</button>
          <button type="button" class="m-btn sm" id="btn-md-open-analytics">📊 Charts &amp; Analytics</button>
          <button type="button" class="m-btn sm" id="btn-md-sync-log">📋 Sync Log</button>
        </div>
      </div>
    `;
  }

  root.LifeLedgerMobileAnalytics = {
    fmtBytes,
    computeTableSizes,
    computeLocalStorageBytes,
    computeLocalStorageBreakdown,
    computeCacheStats,
    renderDataStoragePage,
    render,
  };
})(typeof window !== "undefined" ? window : globalThis);
