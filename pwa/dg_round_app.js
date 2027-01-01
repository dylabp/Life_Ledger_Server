/* LifeLedger disc golf "Round App" (Desktop + Mobile shared)
 *
 * Turns a shared disc golf round (feed item / profile round, shape from LifeLedgerCommunity) into
 *   - cardHtml():  a compact UDisc-style card for the Social feed and profile lists (vector GPS sketch + shaped scorecard strip)
 *   - appHtml()/mountApp(): a three-tab mini app (Scorecard / GPS Map / Stats) opened from the card
 * Everything here is string building + pure functions (no network, no tiles). The interactive satellite map is
 * LifeLedgerMapPicker.mountShotMap and only loads inside the opened app.
 * Every user-supplied string goes through esc(): names and notes come from other accounts.
 */
(function (global) {
  "use strict";

  const PALETTE = ["#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#f472b6", "#fb923c", "#2dd4bf", "#60a5fa"];
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  const toPar = (d) => (d == null || d === "" || !Number.isFinite(Number(d)) ? "—" : (Number(d) === 0 ? "E" : (Number(d) > 0 ? `+${Math.round(Number(d))}` : `${Math.round(Number(d))}`)));
  // Hole pars come from other accounts: always render bounded integers, never raw values.
  const cleanPars = (d) => (d && Array.isArray(d.pars) ? d.pars : []).map((n) => { const v = Math.trunc(Number(n)); return v > 0 && v <= 20 ? v : 3; });
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);

  // ---------------------------------------------------------------------------------------------------------
  // Players: one list for both shapes (a group round has detail.group.players, a solo round has detail.scores).
  // Shots exist only where the server/author shared them.
  // ---------------------------------------------------------------------------------------------------------
  function players(d) {
    if (!d) return [];
    const g = d.group && Array.isArray(d.group.players) && d.group.players.length >= 2 ? d.group : null;
    const realShots = (arr) => (Array.isArray(arr) ? arr : []).filter((s) => s && !s.is_practice);
    if (g) {
      return g.players.map((p, i) => ({
        i, name: String(p.name || `Player ${i + 1}`), hs: Array.isArray(p.hole_scores) ? p.hole_scores.map((n) => Number(n) || 0) : [],
        total: Number(p.total || 0) || 0, ob: p.ob != null ? Number(p.ob) || 0 : null, shots: realShots(p.shots),
        isAuthor: !!p.is_author, avatar: p.avatar || "", group: true,
      }));
    }
    const rows = Array.isArray(d.scores) ? d.scores : [];
    let me = rows.findIndex((s) => s && s.is_me);
    if (me < 0) me = 0;
    return rows.map((s, i) => ({
      i, name: String(s.name || `Player ${i + 1}`), hs: Array.isArray(s.hole_scores) ? s.hole_scores.map((n) => Number(n) || 0) : [],
      total: Number(s.total || 0) || 0, ob: s.ob != null ? Number(s.ob) || 0 : null,
      shots: i === me ? realShots(d.shots) : [], isAuthor: i === me, avatar: "", group: false,
    }));
  }
  const authorIndex = (pl) => { const i = pl.findIndex((p) => p.isAuthor); return i >= 0 ? i : 0; };

  // ---------------------------------------------------------------------------------------------------------
  // Score classes / shapes
  // ---------------------------------------------------------------------------------------------------------
  function kind(v, par) {
    if (!(v > 0)) return "none";
    if (v === 1) return "ace";
    const d = v - par;
    if (d <= -2) return "eagle";
    if (d === -1) return "bird";
    if (d === 0) return "par";
    if (d === 1) return "bog";
    return "dbl";
  }

  const PENALTY_LIE = /water|out of bounds|\bob\b|penalty/i;
  const norm = (s) => String(s || "").trim().toLowerCase();

  // ---------------------------------------------------------------------------------------------------------
  // stats(detail, playerIdx): every derived number. A stat with no data is ABSENT (never 0%).
  // ---------------------------------------------------------------------------------------------------------
  function stats(d, idx) {
    const out = { n: 0 };
    const pl = players(d);
    const p = pl[idx == null ? authorIndex(pl) : idx];
    if (!p) return out;
    const pars = cleanPars(d);
    const par = (i) => pars[i] || 3;
    const dist = { ace: 0, eagle: 0, bird: 0, par: 0, bog: 0, dbl: 0 };
    let total = 0, parSum = 0, front = 0, frontN = 0, back = 0, backN = 0, best = null;
    p.hs.forEach((v, i) => {
      if (!(v > 0)) return;
      out.n++; total += v; parSum += par(i);
      dist[kind(v, par(i))]++;
      if (i < 9) { front += v; frontN++; } else if (i < 18) { back += v; backN++; }
      const df = v - par(i);
      if (!best || df < best.d) best = { h: i + 1, v, p: par(i), d: df };
    });
    if (!out.n) return out;
    out.total = p.total || total; out.toPar = total - parSum; out.dist = dist;
    out.birdies = dist.ace + dist.eagle + dist.bird;
    if (frontN) out.front = front;
    if (backN) out.back = back;
    if (best) out.best = best;
    if (d.info && d.info.duration_min > 0) out.duration = Number(d.info.duration_min);

    // Shot based stats need tracked shots for THIS player.
    const byHole = {};
    p.shots.forEach((s) => { if (s.is_mulligan) return; (byHole[s.hole] = byHole[s.hole] || []).push(s); });
    Object.keys(byHole).forEach((h) => byHole[h].sort((a, b) => (a.stroke || 0) - (b.stroke || 0)));
    const holes = Object.keys(byHole).map(Number);
    let pen = 0, fwHit = 0, fwN = 0, c1rHit = 0, c1rN = 0, scrMade = 0, scrN = 0, c1Made = 0, c1Att = 0, c2Made = 0, c2Att = 0, longest = 0;
    holes.forEach((h) => {
      const list = byHole[h];
      const score = p.hs[h - 1] || 0;
      const pr = par(h - 1);
      list.forEach((s) => { if (num(s.dist_ft) > longest) longest = num(s.dist_ft); if (PENALTY_LIE.test(s.lie || "")) pen++; });
      if (!(score > 0)) return;
      const last = list[list.length - 1];
      const penShots = list.filter((s) => PENALTY_LIE.test(s.lie || "")).length;
      // Only trust "who holed out" when the logged strokes add up to the score (no missing throws).
      const complete = (last.stroke || 0) > 0 && (last.stroke === score || (last.stroke < score && score - last.stroke <= penShots));
      const at = (n) => list.find((s) => (s.stroke || 0) === n);
      // Fairway: where throw #2 was taken from (par 4+ only). Unknown/generic lies are skipped, not counted as misses.
      if (pr >= 4) {
        if (score === 1) { fwHit++; fwN++; } else {
          const s2 = at(2);
          if (s2) {
            const l = norm(s2.lie);
            if (/^(fairway|approach|circle 1|circle 2|putt)$/.test(l)) { fwHit++; fwN++; }
            else if (PENALTY_LIE.test(l) || /tree/.test(l)) fwN++;
          }
        }
      }
      // Circle 1 in regulation: on C1 with the (par-1)th throw, or already holed out before it.
      let c1r = null;
      if (score <= pr - 2) c1r = true;
      else { const sx = at(pr - 1); if (sx) { const l = norm(sx.lie); if (/^(circle 1|putt)$/.test(l)) c1r = true; else if (l && l !== "shot") c1r = false; } }
      if (c1r !== null) { c1rN++; if (c1r) c1rHit++; else { scrN++; if (score <= pr) scrMade++; } }
      if (complete) {
        list.forEach((s) => {
          const l = norm(s.lie), made = s === last;
          if (/^(circle 1|putt)$/.test(l)) { c1Att++; if (made) c1Made++; }
          else if (l === "circle 2") { c2Att++; if (made) c2Made++; }
        });
      }
    });
    if (holes.length) {
      out.tracked = holes.length;
      if (longest > 0) out.longest_ft = longest;
      if (fwN >= 3) out.fairway = { hit: fwHit, n: fwN, pct: pct(fwHit, fwN) };
      if (c1rN >= 3) out.c1r = { hit: c1rHit, n: c1rN, pct: pct(c1rHit, c1rN) };
      if (scrN >= 2) out.scramble = { made: scrMade, n: scrN, pct: pct(scrMade, scrN) };
      if (c1Att >= 2) out.c1 = { made: c1Made, att: c1Att, pct: pct(c1Made, c1Att) };
      if (c2Att >= 2) out.c2 = { made: c2Made, att: c2Att, pct: pct(c2Made, c2Att) };
    }
    const obRow = p.ob != null ? p.ob : 0;
    const obAll = Math.max(obRow, pen);
    if (obAll > 0 || holes.length) out.ob = obAll;
    return out;
  }

  const fromFt = (ft, unit) => (unit === "m" ? Math.round(ft * 0.3048) : Math.round(ft));
  const uLbl = (unit) => (unit === "m" ? "m" : "ft");

  // ---------------------------------------------------------------------------------------------------------
  // GPS vector sketch: an inline SVG of tees, baskets, tee->basket lines and throw paths. No tiles, no network.
  // ---------------------------------------------------------------------------------------------------------
  const KM_LAT = 110.57, KM_LNG = 111.32;
  const median = (a) => { const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const okLL = (la, ln) => Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 && !(la === 0 && ln === 0);

  function holeGeo(d) {
    const out = {};
    Object.keys(d.pins || {}).forEach((k) => {
      const hp = d.pins[k]; if (!hp) return;
      const h = Number(k); if (!(h > 0)) return;
      const e = out[h] = out[h] || { tee: null, pin: null, shots: [] };
      const tl = num(hp.tee_lat), tn = num(hp.tee_lng);
      if (tl != null && tn != null && okLL(tl, tn)) e.tee = { lat: tl, lng: tn };
      const pm = hp.pins || {};
      const pk = pm[hp.active] ? hp.active : Object.keys(pm)[0];
      const pv = pk ? pm[pk] : null;
      if (pv && okLL(num(pv.lat), num(pv.lng))) e.pin = { lat: Number(pv.lat), lng: Number(pv.lng) };
    });
    (d.shots || []).forEach((s) => {
      if (!s || s.is_practice || s.is_mulligan || !(s.hole > 0)) return;
      const la = num(s.lat), ln = num(s.lng);
      if (la == null || ln == null || !okLL(la, ln)) return;
      const e = out[s.hole] = out[s.hole] || { tee: null, pin: null, shots: [] };
      e.shots.push({ lat: la, lng: ln, stroke: s.stroke || 0 });
    });
    Object.values(out).forEach((e) => e.shots.sort((a, b) => a.stroke - b.stroke));
    return out;
  }

  function sketchSvg(d, o) {
    if (!d) return "";
    const W = 320, H = 200, PAD = 16;
    const geo = holeGeo(d);
    const pts = [];
    Object.values(geo).forEach((e) => { if (e.tee) pts.push(e.tee); if (e.pin) pts.push(e.pin); e.shots.forEach((s) => pts.push(s)); });
    if (pts.length < 2) return "";
    // Drop far-away points (a bad GPS fix must not shrink the whole course to a dot).
    const mLa = median(pts.map((p) => p.lat)), mLn = median(pts.map((p) => p.lng)), cos = Math.cos((mLa * Math.PI) / 180);
    const near = (p) => Math.hypot((p.lat - mLa) * KM_LAT, (p.lng - mLn) * KM_LNG * cos) <= 3;
    const keep = pts.filter(near);
    if (keep.length < 2) return "";
    const X = (p) => (p.lng - mLn) * KM_LNG * cos * 1000; // metres east
    const Y = (p) => -(p.lat - mLa) * KM_LAT * 1000; // metres south
    const xs = keep.map(X), ys = keep.map(Y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const spanX = maxX - minX, spanY = maxY - minY;
    if (Math.max(spanX, spanY) < 3) return ""; // everything within 3 m: nothing to draw
    const sc = Math.min((W - PAD * 2) / Math.max(spanX, 1), (H - PAD * 2) / Math.max(spanY, 1));
    const ox = (W - spanX * sc) / 2 - minX * sc, oy = (H - spanY * sc) / 2 - minY * sc;
    const sx = (p) => (X(p) * sc + ox).toFixed(1), sy = (p) => (Y(p) * sc + oy).toFixed(1);
    const holeNums = Object.keys(geo).map(Number).sort((a, b) => a - b);
    const only = o && o.hole > 0 ? o.hole : 0;
    const labelHoles = holeNums.length <= 18;
    let g = "";
    holeNums.forEach((h) => {
      if (only && h !== only) return;
      const e = geo[h], col = PALETTE[(h - 1) % PALETTE.length];
      const path = [];
      if (e.tee && near(e.tee)) path.push(e.tee);
      e.shots.filter(near).forEach((s) => path.push(s));
      if (e.tee && e.pin && near(e.tee) && near(e.pin)) g += `<line class="ll-rc-sk-line" x1="${sx(e.tee)}" y1="${sy(e.tee)}" x2="${sx(e.pin)}" y2="${sy(e.pin)}"/>`;
      if (path.length >= 2) g += `<polyline class="ll-rc-sk-path" stroke="${col}" points="${path.map((p) => `${sx(p)},${sy(p)}`).join(" ")}"/>`;
      e.shots.filter(near).forEach((s) => { g += `<circle class="ll-rc-sk-dot" cx="${sx(s)}" cy="${sy(s)}" r="2.2" fill="${col}"/>`; });
      if (e.tee && near(e.tee)) g += `<rect class="ll-rc-sk-tee" x="${(sx(e.tee) - 3.5).toFixed(1)}" y="${(sy(e.tee) - 3.5).toFixed(1)}" width="7" height="7" rx="1.6"/>`;
      if (e.pin && near(e.pin)) {
        g += `<circle class="ll-rc-sk-pin" cx="${sx(e.pin)}" cy="${sy(e.pin)}" r="4.4"/><circle class="ll-rc-sk-pin-in" cx="${sx(e.pin)}" cy="${sy(e.pin)}" r="1.5"/>`;
        if (labelHoles) g += `<text class="ll-rc-sk-num" x="${(Number(sx(e.pin)) + 6).toFixed(1)}" y="${(Number(sy(e.pin)) - 5).toFixed(1)}">${h}</text>`;
      }
    });
    if (!g) return "";
    return `<svg class="ll-rc-sk" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Course sketch with tees, baskets and throws">${g}</svg>`;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Shaped score cells (colour is never the only signal: shape + number)
  // ---------------------------------------------------------------------------------------------------------
  function cellHtml(v, par, hole) {
    const k = kind(v, par);
    const tip = v > 0 ? `Hole ${hole}: ${v} (par ${par})` : `Hole ${hole}: not played`;
    return `<span class="ll-rc-cell k-${k}" title="${esc(tip)}"><i>${hole}</i><b>${v > 0 ? v : "·"}</b></span>`;
  }
  function stripHtml(p, pars) {
    const n = Math.max(pars.length, p.hs.length, 1);
    const rows = [];
    for (let a = 0; a < n; a += 9) {
      const b = Math.min(n, a + 9);
      const lbl = n <= 9 ? `Holes 1–${n}` : (n === 18 ? (a === 0 ? "Front 9" : "Back 9") : `${a + 1}–${b}`);
      let sum = 0, any = false, cells = "";
      for (let i = a; i < b; i++) { const v = p.hs[i] || 0; if (v > 0) { sum += v; any = true; } cells += cellHtml(v, pars[i] || 3, i + 1); }
      rows.push(`<div class="ll-rc-row"><span class="ll-rc-rl">${esc(lbl)}${any ? ` <em>${sum}</em>` : ""}</span><div class="ll-rc-cells">${cells}</div></div>`);
    }
    return `<div class="ll-rc-strip" role="group" aria-label="Hole by hole scores">${rows.join("")}</div>`;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Compact feed / profile card
  // ---------------------------------------------------------------------------------------------------------
  const initial = (s) => { const c = Array.from(String(s || "?").trim())[0]; return c ? c.toUpperCase() : "?"; };
  const fmtMin = (m) => `${Math.floor(m / 60) ? `${Math.floor(m / 60)}h ` : ""}${m % 60}m`;

  function pillList(st, unit) {
    const all = [];
    if (st.birdies > 0) all.push(["Birdies", st.birdies]);
    if (st.c1) all.push(["C1 putting", `${st.c1.pct}%`]);
    if (st.fairway) all.push(["Fairway", `${st.fairway.pct}%`]);
    if (st.best) all.push(["Best hole", `H${st.best.h} · ${st.best.v}/${st.best.p}`]);
    if (st.longest_ft) all.push(["Longest throw", `${fromFt(st.longest_ft, unit)} ${uLbl(unit)}`]);
    if (st.dist && st.dist.par > 0) all.push(["Pars", st.dist.par]);
    return all.slice(0, 3);
  }

  /**
   * item: feed item / profileRoundItem. ctx: { openAttr, kudosHtml, authorHtml(author), hideAuthor, companions }
   * `companions` = LifeLedgerCommunity.feedCompanions(item, viewerMe) output (the caller knows who the viewer is).
   */
  function cardHtml(item, ctx) {
    const it = item || {}, c = ctx || {};
    const a = it.author || {}, st0 = it.stats || {}, d = it.detail || null;
    const pl = d ? players(d) : [];
    const ai = authorIndex(pl);
    const ps = d && pl.length ? stats(d, ai) : { n: 0 };
    const unit = d && d.unit === "m" ? "m" : "ft";
    const pars = d ? cleanPars(d) : [];
    const diff = st0.diff != null ? st0.diff : (ps.n ? ps.toPar : null);
    const dc = diff == null ? "even" : (Number(diff) < 0 ? "under" : (Number(diff) > 0 ? "over" : "even"));
    const sketch = d ? sketchSvg(d) : "";
    const hasCard = !!(pl.length && pl[ai] && pl[ai].hs.some((v) => v > 0));
    const fmt = d && d.info && d.info.format && d.info.format !== "singles" ? String(d.info.format).replace(/_/g, " ") : (st0.is_scramble ? "scramble" : "");
    const partial = st0.is_partial || (d && d.info && d.info.partial);
    const who = c.hideAuthor
      ? `<span class="ll-rc-date">${esc(it.date || "")}</span>`
      : `<span class="ll-rc-av" aria-hidden="true">${esc(a.avatar_emoji || "👤")}</span><span class="ll-rc-name">${c.authorHtml ? c.authorHtml(a) : `<strong>${esc(a.display_name || a.username || "Player")}</strong>`}</span><span class="ll-rc-date">· ${esc(it.date || "")}</span>`;
    const chips = [
      it.kind === "ace" || st0.aces > 0 ? `<span class="ll-rc-chip ace">★ ACE</span>` : "",
      partial ? `<span class="ll-rc-chip warn" title="Some holes were not played. Partial rounds never count in stats, records or boards.">${esc(st0.played_holes ? `Partial ${st0.played_holes}/${st0.holes || ""}H` : "Partial")}</span>` : "",
      fmt ? `<span class="ll-rc-chip">${esc(fmt)}</span>` : "",
    ].join("");
    const comp = Array.isArray(c.companions) ? c.companions : [];
    const compHtml = comp.length
      ? `<div class="ll-rc-mates" aria-label="Played with">${comp.slice(0, 4).map((m) => `<span class="ll-rc-mate${m.is_viewer ? " you" : ""}" title="${esc(m.name)}"><i>${m.is_viewer ? "★" : esc(initial(m.name))}</i>${esc(m.is_viewer ? "You" : m.name)}</span>`).join("")}${comp.length > 4 ? `<span class="ll-rc-mate more">+${comp.length - 4}</span>` : ""}</div>`
      : "";
    const meta = [
      st0.score != null ? `<strong>${esc(st0.score)}</strong> throws` : "",
      st0.par != null ? `par ${esc(st0.par)} · ${esc(st0.holes || 18)} holes` : "",
      ps.duration ? esc(fmtMin(ps.duration)) : "",
    ].filter(Boolean).map((x) => `<span>${x}</span>`).join("");
    const pills = (hasCard || sketch) ? pillList(ps, unit).map(([k, v]) => `<span class="ll-rc-pill"><em>${esc(k)}</em><strong>${esc(v)}</strong></span>`).join("") : "";
    let body = "";
    if (d && (hasCard || sketch)) {
      const cardPane = hasCard ? `<div class="ll-rc-pane card">${stripHtml(pl[ai], pars)}</div>` : "";
      const mapPane = sketch ? `<div class="ll-rc-pane map">${sketch}</div>` : "";
      const both = sketch && hasCard;
      const seg = both
        ? `<div class="ll-rc-seg" data-rc-seg role="tablist" aria-label="Preview"><button type="button" role="tab" class="on" data-rc-show="card" aria-selected="true">Scorecard</button><button type="button" role="tab" data-rc-show="map" aria-selected="false">GPS Map</button></div>`
        : "";
      body = `${seg}<div class="ll-rc-split${both ? " both" : ""}">${mapPane}${cardPane}</div>${pills ? `<div class="ll-rc-pills">${pills}</div>` : ""}`;
    } else {
      body = `<div class="ll-rc-none">${it.detail_state === "author_off" ? "Scorecard not shared" : (d ? "No hole-by-hole scores shared" : "Scorecard not shared yet")}</div>`;
    }
    const sub = [it.title, it.layout_name || it.subtitle].filter(Boolean).map(esc);
    return `<div class="ll-rc" data-rc-view="card" ${c.openAttr || ""} title="Open round">
      <div class="ll-rc-head"><div class="ll-rc-who">${who}</div><div class="ll-rc-chips">${chips}</div></div>
      <div class="ll-rc-course"><strong>${sub[0] || "Disc golf round"}</strong>${sub[1] ? ` <span>· ${sub[1]}</span>` : ""}</div>
      <div class="ll-rc-hero"><div class="ll-rc-par ${dc}" aria-label="Score to par ${esc(toPar(diff))}">${esc(toPar(diff))}</div><div class="ll-rc-meta">${meta}</div>${compHtml}</div>
      ${body}
      <div class="ll-rc-foot"><div class="ll-rc-kudos">${c.kudosHtml || ""}</div><span class="ll-rc-open">Open Round App ›</span></div>
    </div>`;
  }

  /** Wire the Scorecard | GPS Map switch on every card in `root` (stops the click so the card does not open). */
  function bindCards(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("[data-rc-seg]").forEach((seg) => {
      if (seg._rcBound) return;
      seg._rcBound = true;
      seg.addEventListener("click", (e) => {
        e.stopPropagation();
        const b = e.target.closest("[data-rc-show]");
        if (!b) return;
        const card = seg.closest(".ll-rc");
        if (card) card.setAttribute("data-rc-view", b.getAttribute("data-rc-show"));
        seg.querySelectorAll("[data-rc-show]").forEach((x) => { const on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-selected", on ? "true" : "false"); });
      });
    });
  }

  // ---------------------------------------------------------------------------------------------------------
  // Round App (opened from a card)
  // ---------------------------------------------------------------------------------------------------------
  function holeDist(d, h, e) {
    const unit = d.unit === "m" ? "m" : "ft";
    const v = Array.isArray(d.dists) ? Number(d.dists[h - 1]) || 0 : 0;
    if (v > 0) return v;
    const g = e || holeGeo(d)[h];
    const MP = global.LifeLedgerMapPicker;
    if (g && g.tee && g.pin && MP && MP.haversineMeters) {
      const m = MP.haversineMeters(g.tee.lat, g.tee.lng, g.pin.lat, g.pin.lng);
      if (m >= 5) return Math.round(unit === "m" ? m : m * 3.28084);
    }
    return 0;
  }

  function scorePanel(d, idx) {
    const pl = players(d), p = pl[idx];
    if (!p) return `<div class="ll-srd-note">No hole-by-hole scores were shared for this round.</div>`;
    const pars = cleanPars(d);
    const n = Math.max(pars.length, p.hs.length, 1);
    const geo = holeGeo(d);
    const dists = Array.from({ length: n }, (_, i) => holeDist(d, i + 1, geo[i + 1]));
    const showDist = dists.some((x) => x > 0);
    const unit = uLbl(d.unit);
    let rows = "", sum = 0, parSum = 0, secSum = 0, secPar = 0, played = 0;
    const sec = (lbl) => `<tr class="ll-rapp-sub"><td>${lbl}</td><td>${esc(secPar || "")}</td>${showDist ? "<td></td>" : ""}<td><strong>${secSum || "·"}</strong></td><td>${secSum ? esc(toPar(secSum - secPar)) : ""}</td></tr>`;
    for (let i = 0; i < n; i++) {
      const v = p.hs[i] || 0, pr = pars[i] || 3;
      if (v > 0) { sum += v; parSum += pr; secSum += v; secPar += pr; played++; }
      rows += `<tr><td>${i + 1}</td><td>${esc(pr)}</td>${showDist ? `<td>${dists[i] ? `${dists[i]}<small> ${unit}</small>` : "—"}</td>` : ""}<td><span class="ll-rc-sc k-${kind(v, pr)}">${v > 0 ? v : "·"}</span></td><td>${v > 0 ? esc(toPar(v - pr)) : ""}</td></tr>`;
      if (n > 9 && (i + 1) % 9 === 0) {
        rows += sec(n === 18 ? (i + 1 === 9 ? "Out" : "In") : `${i - 7}–${i + 1}`);
        secSum = 0; secPar = 0;
      }
    }
    const total = p.total || sum;
    rows += `<tr class="ll-rapp-tot"><td>Total</td><td>${esc(parSum || pars.reduce((x, y) => x + y, 0))}</td>${showDist ? "<td></td>" : ""}<td><strong>${total || "·"}</strong></td><td>${played ? esc(toPar(sum - parSum)) : ""}</td></tr>`;
    let standings = "", grid = "";
    if (pl.length > 1) {
      const holesPlayed = (x) => x.hs.filter((v) => v > 0).length;
      const tot = (x) => x.total || x.hs.reduce((s, v) => s + v, 0);
      const maxN = Math.max(...pl.map(holesPlayed), 0);
      const ranked = pl.filter((x) => holesPlayed(x) === maxN && tot(x) > 0).map((x) => ({ x, t: tot(x) }));
      const place = (x) => { const r = ranked.find((y) => y.x === x); return r ? 1 + ranked.filter((y) => y.t < r.t).length : 0; };
      standings = `<div class="ll-srd-sec">Players</div><div class="ll-srd-scroll"><table class="ll-srd-tbl"><thead><tr><th class="ll-srd-name">Player</th><th>Place</th><th>Score</th><th>+/-</th></tr></thead><tbody>${pl.map((x) => {
        const t = tot(x), pp = x.hs.reduce((s, v, i) => s + (v > 0 ? (pars[i] || 3) : 0), 0), pn = holesPlayed(x) > 0, pc = place(x);
        return `<tr class="${x.isAuthor ? "ll-srd-me" : ""}"><td class="ll-srd-name">${esc(x.name)}</td><td>${pc || "·"}</td><td><strong>${t || "—"}</strong></td><td>${pn ? esc(toPar(t - pp)) : "—"}</td></tr>`;
      }).join("")}</tbody></table></div>`;
      grid = `<details class="ll-srd-shots"><summary>All players, hole by hole</summary><div class="ll-srd-scroll"><table class="ll-srd-tbl"><thead><tr><th class="ll-srd-name">Player</th>${Array.from({ length: n }, (_, i) => `<th>${i + 1}</th>`).join("")}<th>Tot</th></tr></thead><tbody><tr><td class="ll-srd-name ll-srd-par">Par</td>${Array.from({ length: n }, (_, i) => `<td class="ll-srd-par">${esc(pars[i] || 3)}</td>`).join("")}<td></td></tr>${pl.map((x) => `<tr class="${x.isAuthor ? "ll-srd-me" : ""}"><td class="ll-srd-name">${esc(x.name)}</td>${Array.from({ length: n }, (_, i) => { const v = x.hs[i] || 0; return `<td><span class="ll-rc-sc k-${kind(v, pars[i] || 3)}">${v || "·"}</span></td>`; }).join("")}<td><strong>${tot(x) || ""}</strong></td></tr>`).join("")}</tbody></table></div></details>`;
    }
    return `${standings}<div class="ll-srd-sec">${esc(p.name)} · hole by hole</div><table class="ll-rapp-tbl"><thead><tr><th>Hole</th><th>Par</th>${showDist ? `<th>Dist</th>` : ""}<th>Score</th><th>+/−</th></tr></thead><tbody>${rows}</tbody></table>${grid}`;
  }

  function statsPanel(d, idx) {
    const pl = players(d), p = pl[idx];
    const st = stats(d, idx);
    if (!p || !st.n) return `<div class="ll-srd-note">No hole-by-hole scores were shared, so there are no stats to show.</div>`;
    const unit = d.unit === "m" ? "m" : "ft";
    const labels = [["ace", "Ace"], ["eagle", "Eagle"], ["bird", "Birdie"], ["par", "Par"], ["bog", "Bogey"], ["dbl", "Double+"]];
    const segs = labels.filter(([k]) => st.dist[k] > 0);
    const bar = `<div class="ll-rapp-bar" role="img" aria-label="Scoring distribution">${segs.map(([k, l]) => `<span class="k-${k}" style="flex:${st.dist[k]}" title="${l} ${st.dist[k]}">${st.dist[k]}</span>`).join("")}</div><div class="ll-rapp-legend">${segs.map(([k, l]) => `<span><i class="k-${k}"></i>${l} ${st.dist[k]}</span>`).join("")}</div>`;
    const tile = (k, v, sub) => `<div class="ll-srd-kpi"><span>${esc(k)}</span><strong>${esc(v)}</strong>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
    const tiles = [
      st.fairway ? tile("Fairway", `${st.fairway.pct}%`, `${st.fairway.hit} of ${st.fairway.n}`) : "",
      st.c1r ? tile("C1 in regulation", `${st.c1r.pct}%`, `${st.c1r.hit} of ${st.c1r.n}`) : "",
      st.c1 ? tile("C1 putting", `${st.c1.pct}%`, `${st.c1.made} of ${st.c1.att}`) : "",
      st.c2 ? tile("C2 putting", `${st.c2.pct}%`, `${st.c2.made} of ${st.c2.att}`) : "",
      st.scramble ? tile("Scramble", `${st.scramble.pct}%`, `${st.scramble.made} of ${st.scramble.n}`) : "",
      st.ob != null ? tile("OB", st.ob) : "",
      st.duration ? tile("Round time", fmtMin(st.duration)) : "", // longest throw is already in the Shot analytics block below
    ].join("");
    const S = global.LifeLedgerCommunity && global.LifeLedgerCommunity.srd;
    const sec = S ? S.playerSections(d, cleanPars(d), p.hs, p.shots) : { stats: "", traj: "", shotStats: "", shotList: "" };
    const note = p.shots.length ? "" : `<div class="ll-srd-note">${esc(p.name)} only has a scorecard for this round, so shot stats (fairway, putting, scramble) are not shown.</div>`;
    return `<div class="ll-srd-sec">Scoring</div>${bar}${tiles ? `<div class="ll-srd-sec">Accuracy</div><div class="ll-srd-kpis">${tiles}</div>` : ""}${note}${sec.stats}${sec.traj}${sec.shotStats}${sec.shotList}`;
  }

  function hasMapData(d) {
    const S = global.LifeLedgerCommunity && global.LifeLedgerCommunity.srd;
    return !!(S && S.hasMap({ detail: d }));
  }

  /** The whole app markup (header pieces come from the caller so the popup header stays identical). */
  function appHtml(item, parts) {
    const d = item.detail, pl = players(d), ai = authorIndex(pl), P = parts || {};
    const hasScores = pl.some((p) => p.hs.some((v) => v > 0));
    const hasMap = hasMapData(d);
    const tabs = [hasScores ? ["card", "Scorecard"] : null, hasMap ? ["map", "GPS Map"] : null, hasScores ? ["stats", "Stats"] : null].filter(Boolean);
    const first = tabs.length ? tabs[0][0] : "card";
    const tabBar = tabs.length > 1 ? `<div class="ll-rapp-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-rc-tab="${k}" class="${k === first ? "on" : ""}" aria-selected="${k === first}">${l}</button>`).join("")}</div>` : "";
    const chips = pl.length > 1 ? `<div class="ll-rapp-players" role="tablist" aria-label="Player">${pl.map((p) => `<button type="button" role="tab" data-rc-player="${p.i}" class="${p.i === ai ? "on" : ""}" aria-selected="${p.i === ai}"><span class="ll-srd-dot" style="background:${PALETTE[p.i % PALETTE.length]}"></span>${esc(p.name)}</button>`).join("")}</div>` : "";
    const panel = (k, html) => `<div class="ll-rapp-panel" data-rc-panel="${k}" ${k === first ? "" : "hidden"}>${html}</div>`;
    const body = tabs.length
      ? [hasScores ? panel("card", scorePanel(d, ai)) : "", hasMap ? panel("map", `<div class="ll-rapp-map" data-rc-map></div>`) : "", hasScores ? panel("stats", statsPanel(d, ai)) : ""].join("")
      : `<div class="ll-srd-note">The author shared this round without a scorecard or GPS data.</div>`;
    return `<div class="ll-srd ll-rapp" data-rc-app="1">${P.head || ""}${P.cmNote || ""}${P.info || ""}${P.kpis || ""}${chips}${tabBar}${body}</div>`;
  }

  /** Wire tabs, player chips and the lazy GPS map of an opened app. `root` contains the appHtml output. */
  function mountApp(root, item) {
    // `root` is either the app element itself (desktop modal passes .ll-srd) or a container around it (phone sheet).
    const app = root && root.querySelector && (root.matches("[data-rc-app]") ? root : root.querySelector("[data-rc-app]"));
    if (!app) return null;
    const d = item.detail, pl = players(d);
    const open = app.querySelector("[data-rc-panel]:not([hidden])");
    const S = { player: authorIndex(pl), tab: open ? open.dataset.rcPanel : "", mapKey: null };
    let mapHandle = null;
    const MP = global.LifeLedgerMapPicker;
    function mountMap() {
      const host = app.querySelector("[data-rc-map]");
      if (!host || !MP || typeof MP.mountShotMap !== "function") return;
      const key = String(S.player);
      if (S.mapKey === key && mapHandle) { try { mapHandle.refit(); } catch (_) {} return; }
      S.mapKey = key;
      const p = pl[S.player];
      const activePins = {};
      Object.keys(d.pins || {}).forEach((k) => { if (d.pins[k] && d.pins[k].active) activePins[k] = d.pins[k].active; });
      const shots = (p ? p.shots : []).map((s) => ({ ...s, player_name: p.name }));
      host.innerHTML = "";
      try {
        mapHandle = MP.mountShotMap(host, {
          round: { course_name: item.title || "", date: item.date || "", holes_count: (d.pars || []).length || 18, active_pins_json: activePins, shot_log_json: shots },
          coursePins: d.pins || {}, distUnit: d.unit || "ft", defaultShowShots: true, showAllPins: true,
          height: Math.min(460, Math.max(300, Math.round((global.innerHeight || 700) * 0.5))), gestures: "cooperative",
        });
      } catch (e) { console.warn("round app map", e); }
    }
    function showTab(k) {
      S.tab = k;
      app.querySelectorAll("[data-rc-tab]").forEach((b) => { const on = b.dataset.rcTab === k; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
      app.querySelectorAll("[data-rc-panel]").forEach((pn) => { pn.hidden = pn.dataset.rcPanel !== k; });
      if (k === "map") mountMap();
    }
    function showPlayer(i) {
      S.player = i;
      app.querySelectorAll("[data-rc-player]").forEach((b) => { const on = Number(b.dataset.rcPlayer) === i; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
      const c = app.querySelector('[data-rc-panel="card"]'); if (c) c.innerHTML = scorePanel(d, i);
      const s = app.querySelector('[data-rc-panel="stats"]'); if (s) s.innerHTML = statsPanel(d, i);
      S.mapKey = null;
      if (S.tab === "map") mountMap();
    }
    app.querySelectorAll("[data-rc-tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.rcTab)));
    app.querySelectorAll("[data-rc-player]").forEach((b) => b.addEventListener("click", () => showPlayer(Number(b.dataset.rcPlayer))));
    if (S.tab === "map") mountMap();
    return { showTab, showPlayer };
  }

  global.LLRoundApp = { players, stats, sketchSvg, cardHtml, bindCards, appHtml, mountApp, kind, toPar };
})(typeof window !== "undefined" ? window : globalThis);
