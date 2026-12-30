/* LifeLedger Mobile: Global Search (window.MobileSearch).
 * Same catalog and ranking as the desktop (static/search_catalog.js = window.LL_SEARCHCAT, static/search_rank.js =
 * window.LL_SEARCHRANK), run over the decrypted local snapshot. Table and column names match the desktop schema.
 * Settings: the synced row `global_search_json` (Settings -> Global Search on the phone, or the desktop card).
 */
(function () {
  "use strict";

  const DEFAULTS = { cats: {}, tabs: true, include_done: true, per_section: 3, remember_tab: false, scope_prefix: true };
  const VIRTUAL = [
    { key: "pages", label: "Pages", icon: "✦", group: "app", default_on: true },
    { key: "settings", label: "Settings", icon: "⚙", group: "app", default_on: true },
  ];
  const ALIASES = { tx: "transactions", txn: "transactions", acct: "accounts", hw: "assignments", homework: "assignments", med: "meds", todo: "reminders", task: "reminders", disc: "discs", dg: "discs", page: "pages", set: "settings", note: "notes", car: "vehicles", job: "work", food: "diet" };
  const CAND = 150;
  const TOP_N = 6;
  const PAGE_N = 40;

  const catalog = () => (window.LL_SEARCHCAT && window.LL_SEARCHCAT.categories) || [];
  const groupsOf = () => (window.LL_SEARCHCAT && window.LL_SEARCHCAT.groups) || [];
  const isoToday = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  /** Search settings from the synced `global_search_json` row, defaults filled in. */
  function cfg(settingsRows) {
    const out = Object.assign({}, DEFAULTS, { cats: {} });
    try {
      const row = (settingsRows || []).find((r) => r.key === "global_search_json");
      const raw = JSON.parse((row && row.value) || "{}");
      if (raw && typeof raw === "object") {
        if (raw.cats && typeof raw.cats === "object") Object.keys(raw.cats).forEach((k) => { out.cats[k] = Boolean(raw.cats[k]); });
        ["tabs", "include_done", "remember_tab", "scope_prefix"].forEach((k) => { if (k in raw) out[k] = Boolean(raw[k]); });
        const ps = parseInt(raw.per_section, 10);
        if (Number.isFinite(ps)) out.per_section = Math.max(1, Math.min(10, ps));
      }
    } catch {}
    return out;
  }

  /** ctx.tabOn(tab) = the phone tab is switched on; ctx.prefOn(key) = a feature pref is "1". */
  function sourceOn(src, ctx) {
    const m = src.m;
    if (!m || m.skip) return false;
    if (m.tab && !ctx.tabOn(m.tab)) return false;
    if (m.feat && !ctx.prefOn(m.feat)) return false;
    return true;
  }

  function categoryAvailable(cat, ctx) {
    return (cat.sources || []).some((s) => sourceOn(s, ctx));
  }

  /** Every category for the settings page: on/off from the user's choice, app_off when the app is hidden on this phone. */
  function categories(ctx) {
    const c = cfg(ctx.settingsRows());
    const gl = {};
    groupsOf().forEach((g) => { gl[g.key] = g.label; });
    gl.app = "Pages & Settings";
    return VIRTUAL.concat(catalog().slice().sort((a, b) => (a.order || 0) - (b.order || 0))).map((k) => ({
      key: k.key, label: k.label, icon: k.icon, group_label: gl[k.group] || "", default_on: k.default_on !== false,
      on: k.key in c.cats ? c.cats[k.key] : k.default_on !== false,
      app_off: Boolean(k.sources) && !categoryAvailable(k, ctx),
    }));
  }

  /* ---------- Row text ---------- */

  const clip = (s, n) => {
    const t = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
    return t.length <= n ? t : t.slice(0, n - 1).trimEnd() + "…";
  };
  const plain = (v) => (v == null ? "" : typeof v === "number" ? String(v) : String(v).trim());

  function part(spec, row, money) {
    if (typeof spec === "string") return plain(row[spec]);
    const names = Array.isArray(spec.c) ? spec.c : [spec.c];
    const v = names.map((n) => row[n]);
    const has = (x) => x != null && x !== "";
    let out;
    switch (spec.fmt) {
      case "money": out = has(v[0]) ? money(v[0]) : ""; break;
      case "progress": out = `${money(v[0] || 0)} / ${money(v[1] || 0)}`; break;
      case "flight": out = v.some((x) => x != null) ? v.map((x) => (x == null ? "—" : String(Number(x)))).join("/") : ""; break;
      case "dose": out = `${plain(v[0])} ${plain(v[1])}`.trim(); break;
      case "range": out = plain(v[0]) || plain(v[1]) ? `${plain(v[0])}–${plain(v[1])}` : ""; break;
      case "odo": out = has(v[0]) ? `${Math.round(Number(v[0]) || 0).toLocaleString("en-US")} mi` : ""; break;
      case "miles": out = has(v[0]) ? `${(Number(v[0]) || 0).toFixed(2)} mi` : ""; break;
      case "join": out = v.filter(has).map((x) => String(x).trim()).join(" ").trim(); break;
      default: out = plain(v[0]);
    }
    return out ? `${spec.pre || ""}${out}${spec.suf || ""}` : "";
  }

  function titleOf(src, row) {
    const parts = [];
    for (const spec of src.title || []) {
      const v = typeof spec === "object" ? (spec.join || []).map((c) => plain(row[c])).filter(Boolean).join(" ") : plain(row[spec]);
      if (!v) continue;
      if (src.title_sep) parts.push(v); else return v;
    }
    return src.title_sep ? parts.join(src.title_sep) : "";
  }

  /* ---------- Search ---------- */

  function scorePages(q, items, key, today, R) {
    const out = [];
    items.forEach((it) => {
      const sc = R.score(q, it.title, [[it.sub || "", 2], [it.kws || "", 2]], null, today, key === "pages" ? 4 : 0);
      if (sc != null) out.push(Object.assign({}, it, { cat: key, score: sc }));
    });
    return out;
  }

  /**
   * Run a query. ctx: {tbl, money, tabOn, prefOn, settingsRows, pages(), settingsItems()}.
   * Returns {byCat: {key: rows}, tabs: [{key,label,icon,count,best}], top: rows}.
   */
  function search(q, ctx, tabOnly) {
    const R = window.LL_SEARCHRANK;
    const out = { byCat: {}, tabs: [], top: [] };
    if (!R || !R.tokens(q).length) return out;
    const c = cfg(ctx.settingsRows());
    const toks = R.tokens(q);
    const today = isoToday();
    const on = (key, def) => (key in c.cats ? c.cats[key] : def !== false);

    catalog().slice().sort((a, b) => (a.order || 0) - (b.order || 0)).forEach((cat) => {
      if (tabOnly && tabOnly !== cat.key) return;
      if (!on(cat.key, cat.default_on)) return;
      const rows = [];
      (cat.sources || []).forEach((src) => {
        if (!sourceOn(src, ctx)) return;
        const data = ctx.tbl(src.table) || [];
        const fieldCols = Object.keys(src.fields || {});
        const st = src.state;
        for (let i = 0; i < data.length; i++) {
          const r = data[i];
          if (!r) continue;
          const title = titleOf(src, r);
          // cheap reject: every token must appear somewhere in the title or a weighted field
          const hay = (title + " " + fieldCols.map((f) => plain(r[f])).join(" ")).toLowerCase();
          let ok = true;
          for (const t of toks) { if (!hay.includes(t)) { ok = false; break; } }
          if (!ok) continue;
          let delta = 0;
          let stv = null;
          if (st) {
            stv = r[st.col];
            delta = Number((st.map || {})[stv == null ? "" : String(stv).trim().toLowerCase()]) || 0;
          }
          if (delta < 0 && !c.include_done) continue;
          const sc = R.score(q, title, fieldCols.map((f) => [r[f], src.fields[f]]), src.date ? r[src.date] : null, today, delta);
          if (sc == null) continue;
          rows.push({
            cat: cat.key, icon: cat.icon, title: clip(title || cat.label, 68),
            sub: clip((src.sub || []).map((s) => part(s, r, ctx.money)).filter(Boolean).join(" • "), 84),
            badge: src.badge && r[src.badge] ? clip(String(r[src.badge]).replace(/_/g, " "), 18) : "",
            id: r.id, status: stv == null ? "" : String(stv), done: delta < 0, score: sc, nav: src.m.nav, raw: r, table: src.table,
          });
        }
      });
      if (rows.length) {
        rows.sort((a, b) => b.score - a.score || String(a.title).toLowerCase().localeCompare(String(b.title).toLowerCase()));
        out.byCat[cat.key] = rows.slice(0, CAND);
      }
    });

    [["pages", ctx.pages ? ctx.pages() : []], ["settings", ctx.settingsItems ? ctx.settingsItems() : []]].forEach(([key, items]) => {
      if (tabOnly && tabOnly !== key) return;
      if (!on(key, true)) return;
      const rows = scorePages(q, items, key, today, R).sort((a, b) => b.score - a.score);
      if (rows.length) out.byCat[key] = rows;
    });

    const meta = (k) => VIRTUAL.find((v) => v.key === k) || catalog().find((x) => x.key === k) || { label: k, icon: "•" };
    out.tabs = Object.keys(out.byCat).map((k) => ({ key: k, label: meta(k).label, icon: meta(k).icon, count: out.byCat[k].length, best: out.byCat[k][0].score }));
    out.tabs.sort((a, b) => b.best - a.best);
    out.top = [].concat(...Object.values(out.byCat).map((rows) => rows.slice(0, 2))).sort((a, b) => b.score - a.score).slice(0, TOP_N);
    return out;
  }

  /** `discs: starfire` jumps to that tab. */
  function parseScope(raw, c) {
    const m = /^([a-z]{2,12}):\s*(.*)$/i.exec(raw);
    if (!m || !c.scope_prefix) return { q: raw, tab: null };
    const p = m[1].toLowerCase();
    const all = VIRTUAL.concat(catalog());
    const hit = ALIASES[p] || (all.find((k) => k.key === p) || all.find((k) => k.label.toLowerCase().split(/[ &]/)[0] === p) || {}).key;
    return hit && all.some((k) => k.key === hit) ? { q: m[2], tab: hit } : { q: raw, tab: null };
  }

  /**
   * Wire a search box to a results area. opts: {input, chipsEl, outEl, ctx, esc, onOpen(row), onGear()}.
   * Re-runs on input (debounced) and on tab/"more" taps; never touches the data.
   */
  function mount(opts) {
    const { input, chipsEl, outEl, ctx, esc } = opts;
    const S = { tab: "all", limit: {}, view: null, q: "", timer: null };
    const gearBtn = `<button type="button" class="m-chip" data-gs-gear="1" style="margin-top:6px">⚙ Choose what's searched</button>`;

    const rowHtml = (r, idx) => `
      <button type="button" class="m-menu-row" data-gs-idx="${idx}" style="border:1px solid var(--border-subtle);border-radius:10px;padding:8px 10px${r.done ? ";opacity:.6" : ""}">
        <span class="m-menu-ico">${esc(r.icon || "•")}</span>
        <span class="m-menu-main"><div class="m-menu-title">${esc(r.title)}</div>${r.sub ? `<div class="m-menu-sub">${esc(r.sub)}</div>` : ""}</span>
        ${r.done ? `<span class="m-pill">${esc(String(r.status || "done").replace(/_/g, " "))}</span>` : r.cat === "discs" && r.status === "in_bag" ? `<span class="m-pill">in bag</span>` : r.badge ? `<span class="m-pill">${esc(r.badge)}</span>` : ""}
        <span class="m-menu-chev">›</span>
      </button>`;

    function paint() {
      const c = cfg(ctx.settingsRows());
      const v = S.view;
      if (!S.q) {
        chipsEl.innerHTML = "";
        outEl.innerHTML = `<div class="m-muted" style="font-size:12px;text-align:center;padding:14px;line-height:1.5">Search everything you've added: money, tasks, notes, discs, classes, vehicles &amp; more.<br/>Tabs appear once you type.<br/>${gearBtn}</div>`;
        bind([]);
        return;
      }
      const tabs = v.tabs;
      const tab = c.tabs ? S.tab : "all";
      const total = tabs.reduce((a, t) => a + t.count, 0);
      chipsEl.innerHTML = c.tabs
        ? `<div style="display:flex;gap:6px;overflow-x:auto;padding:2px 0 8px;scrollbar-width:none">${[`<button type="button" class="m-chip ${tab === "all" ? "active" : ""}" data-gs-tab="all">All ${total}</button>`]
          .concat(tabs.map((t) => `<button type="button" class="m-chip ${tab === t.key ? "active" : ""}" data-gs-tab="${esc(t.key)}" style="white-space:nowrap">${esc(t.icon)} ${esc(t.label)} ${t.count}</button>`)).join("")}</div>`
        : "";
      const items = [];
      const add = (r) => { items.push(r); return rowHtml(r, items.length - 1); };
      let html = "";
      if (tab === "all") {
        const seen = new Set(v.top.map((r) => `${r.cat}:${r.id}:${r.title}`));
        if (v.top.length) { html += `<div class="m-an-subhdr" style="margin:4px 4px 2px">Top hits</div>`; v.top.forEach((r) => { html += add(r); }); }
        tabs.forEach((t) => {
          const rows = v.byCat[t.key].slice(0, c.per_section).filter((r) => !seen.has(`${r.cat}:${r.id}:${r.title}`));
          const inTop = v.top.filter((r) => r.cat === t.key).length;
          if (!rows.length && t.count <= inTop) return;
          html += `<div style="display:flex;justify-content:space-between;align-items:center;margin:8px 4px 2px"><span class="m-an-subhdr" style="margin:0">${esc(t.icon)} ${esc(t.label)} · ${t.count}</span>${t.count > rows.length + inTop ? `<button type="button" class="m-chip" data-gs-tab="${esc(t.key)}">See all →</button>` : ""}</div>`;
          rows.forEach((r) => { html += add(r); });
        });
        if (!items.length) html = `<div class="m-muted" style="font-size:12px;text-align:center;padding:14px">No matches for "${esc(S.q)}".</div>`;
      } else {
        const rows = v.byCat[tab] || [];
        const lim = S.limit[tab] || PAGE_N;
        html += `<div class="m-an-subhdr" style="margin:4px 4px 2px">${rows.length} match${rows.length === 1 ? "" : "es"}</div>`;
        rows.slice(0, lim).forEach((r) => { html += add(r); });
        if (!rows.length) html += `<div class="m-muted" style="font-size:12px;text-align:center;padding:14px">Nothing in this tab matches "${esc(S.q)}". <button type="button" class="m-chip" data-gs-tab="all">Search all →</button></div>`;
        if (rows.length > lim) html += `<button type="button" class="m-chip" data-gs-more="${esc(tab)}" style="margin:6px auto;display:block">Show more (${rows.length - lim} left)</button>`;
      }
      outEl.innerHTML = html + `<div style="text-align:center">${gearBtn}</div>`;
      bind(items);
    }

    function bind(items) {
      const root = chipsEl.parentElement || outEl.parentElement || document;
      root.querySelectorAll("[data-gs-tab]").forEach((b) => { b.onclick = () => { S.tab = b.dataset.gsTab; if (S.tab !== "all" && S.q) S.view = search(S.q, ctx); paint(); }; });
      root.querySelectorAll("[data-gs-more]").forEach((b) => { b.onclick = () => { S.limit[b.dataset.gsMore] = (S.limit[b.dataset.gsMore] || PAGE_N) + PAGE_N; paint(); }; });
      root.querySelectorAll("[data-gs-gear]").forEach((b) => { b.onclick = () => opts.onGear && opts.onGear(); });
      outEl.querySelectorAll("[data-gs-idx]").forEach((b) => { b.onclick = () => opts.onOpen && opts.onOpen(items[Number(b.dataset.gsIdx)]); });
    }

    function run() {
      const c = cfg(ctx.settingsRows());
      const scope = parseScope(String(input.value || "").trim(), c);
      S.q = scope.q.trim();
      if (scope.tab) S.tab = scope.tab;
      S.limit = {};
      S.view = S.q ? search(S.q, ctx) : null;
      paint();
    }

    input.oninput = () => { clearTimeout(S.timer); S.timer = setTimeout(run, 120); };
    paint();
    return { run, setTab: (t) => { S.tab = t; } };
  }

  window.MobileSearch = { cfg, categories, search, mount, defaults: DEFAULTS };
})();
