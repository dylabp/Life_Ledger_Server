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
  // GPS geometry + vector sketch: inline SVG of tees, baskets, tee->basket lines and throw paths.
  // No tile requests during cardHtml(); bindCards() lazily paints Esri satellite imagery onto the canvas
  // when a GPS card enters the viewport, falling back gracefully to a styled topographic terrain view.
  // ---------------------------------------------------------------------------------------------------------
  const KM_LAT = 110.57, KM_LNG = 111.32;
  const median = (a) => { const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const okLL = (la, ln) => Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 && !(la === 0 && ln === 0);

  function holeGeo(d) {
    const out = {};
    if (!d) return out;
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

  function filteredGeo(d) {
    if (!d) return null;
    const geo = holeGeo(d);
    const pts = [];
    Object.values(geo).forEach((e) => { if (e.tee) pts.push(e.tee); if (e.pin) pts.push(e.pin); e.shots.forEach((s) => pts.push(s)); });
    if (pts.length < 2) return null;
    // Drop far-away points (a bad GPS fix must not shrink the whole course to a dot).
    const mLa = median(pts.map((p) => p.lat)), mLn = median(pts.map((p) => p.lng)), cos = Math.cos((mLa * Math.PI) / 180);
    const near = (p) => Math.hypot((p.lat - mLa) * KM_LAT, (p.lng - mLn) * KM_LNG * cos) <= 3;
    const keep = pts.filter(near);
    if (keep.length < 2) return null;
    const X = (p) => (p.lng - mLn) * KM_LNG * cos * 1000; // metres east
    const Y = (p) => -(p.lat - mLa) * KM_LAT * 1000; // metres south
    const xs = keep.map(X), ys = keep.map(Y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const spanX = maxX - minX, spanY = maxY - minY;
    if (Math.max(spanX, spanY) < 3) return null; // everything within 3 m: nothing to draw
    const holes = Object.keys(geo).map(Number).sort((a, b) => a - b).map((h) => {
      const e = geo[h];
      const tee = e.tee && near(e.tee) ? e.tee : null;
      const pin = e.pin && near(e.pin) ? e.pin : null;
      const shots = e.shots.filter(near);
      if (!tee && !pin && !shots.length) return null;
      return { h, col: PALETTE[(h - 1) % PALETTE.length], tee, pin, shots };
    }).filter(Boolean);
    if (!holes.length) return null;
    return { holes, keep, mLa, mLn, cos, X, Y, minX, maxX, minY, maxY, spanX, spanY };
  }

  function courseLengthInfo(d, geo) {
    if (!d) return null;
    const unit = d.unit === "m" ? "m" : "ft";
    const pars = cleanPars(d);
    const n = Math.max(pars.length, Array.isArray(d.dists) ? d.dists.length : 0);
    if (!n) return null;
    let sum = 0, known = 0;
    const geoMap = geo || holeGeo(d);
    for (let i = 0; i < n; i++) {
      const dist = holeDist(d, i + 1, geoMap[i + 1]);
      if (dist > 0) { sum += dist; known++; }
    }
    if (!known || !sum) return null;
    const rounded = Math.round(sum);
    return { value: rounded, unit, known, totalHoles: n, partial: known < n };
  }

  function satPayload(fg) {
    if (!fg) return "";
    const r6 = (n) => Math.round(n * 1e6) / 1e6;
    const pt = (p) => [r6(p.lat), r6(p.lng)];
    const payload = {
      b: [
        r6(Math.min(...fg.keep.map((p) => p.lat))),
        r6(Math.min(...fg.keep.map((p) => p.lng))),
        r6(Math.max(...fg.keep.map((p) => p.lat))),
        r6(Math.max(...fg.keep.map((p) => p.lng))),
      ],
      h: fg.holes.map((x) => {
        const row = { n: x.h, c: x.col };
        if (x.tee) row.t = pt(x.tee);
        if (x.pin) row.p = pt(x.pin);
        if (x.shots.length) row.s = x.shots.map(pt);
        return row;
      }),
    };
    return JSON.stringify(payload);
  }

  function sketchSvg(d, o) {
    const fg = filteredGeo(d);
    if (!fg) return "";
    const W = 320, H = 200, PAD = 18;
    const sc = Math.min((W - PAD * 2) / Math.max(fg.spanX, 1), (H - PAD * 2) / Math.max(fg.spanY, 1));
    const ox = (W - fg.spanX * sc) / 2 - fg.minX * sc, oy = (H - fg.spanY * sc) / 2 - fg.minY * sc;
    const sx = (p) => (fg.X(p) * sc + ox).toFixed(1), sy = (p) => (fg.Y(p) * sc + oy).toFixed(1);
    const only = o && o.hole > 0 ? o.hole : 0;
    const labelHoles = fg.holes.length <= 18;
    let g = "";
    fg.holes.forEach((e) => {
      if (only && e.h !== only) return;
      const path = [];
      if (e.tee) path.push(e.tee);
      e.shots.forEach((s) => path.push(s));
      if (e.tee && e.pin) {
        g += `<line class="ll-rc-sk-halo" x1="${sx(e.tee)}" y1="${sy(e.tee)}" x2="${sx(e.pin)}" y2="${sy(e.pin)}"/>`;
        g += `<line class="ll-rc-sk-line" x1="${sx(e.tee)}" y1="${sy(e.tee)}" x2="${sx(e.pin)}" y2="${sy(e.pin)}"/>`;
      }
      if (path.length >= 2) {
        const pts = path.map((p) => `${sx(p)},${sy(p)}`).join(" ");
        g += `<polyline class="ll-rc-sk-phalo" points="${pts}"/>`;
        g += `<polyline class="ll-rc-sk-path" stroke="${e.col}" points="${pts}"/>`;
      }
      e.shots.forEach((s) => { g += `<circle class="ll-rc-sk-dot" cx="${sx(s)}" cy="${sy(s)}" r="2.4" fill="${e.col}"/>`; });
      if (e.tee) g += `<rect class="ll-rc-sk-tee" x="${(Number(sx(e.tee)) - 3.6).toFixed(1)}" y="${(Number(sy(e.tee)) - 3.6).toFixed(1)}" width="7.2" height="7.2" rx="1.8"/>`;
      if (e.pin) {
        g += `<circle class="ll-rc-sk-pin" cx="${sx(e.pin)}" cy="${sy(e.pin)}" r="4.6"/><circle class="ll-rc-sk-pin-in" cx="${sx(e.pin)}" cy="${sy(e.pin)}" r="1.6"/>`;
        if (labelHoles) g += `<text class="ll-rc-sk-num" x="${(Number(sx(e.pin)) + 6.5).toFixed(1)}" y="${(Number(sy(e.pin)) - 5).toFixed(1)}">${e.h}</text>`;
      }
    });
    if (!g) return "";
    return `<svg class="ll-rc-sk" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Course sketch with tees, baskets and throws">${g}</svg>`;
  }

  function topoBackdropSvg() {
    return `<svg class="ll-rc-topo-bg" viewBox="0 0 420 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1">
        <path d="M-20,148 C48,118 96,162 172,126 C248,90 318,144 440,104"/>
        <path d="M-20,122 C54,90 112,138 188,100 C264,62 328,118 440,76"/>
        <path d="M-20,94 C64,62 126,112 204,72 C282,32 338,88 440,48"/>
        <path d="M-20,62 C70,34 134,82 216,42 C298,2 346,56 440,18"/>
        <path d="M40,192 C110,144 176,172 252,136 C328,100 374,140 440,128"/>
        <ellipse cx="326" cy="58" rx="46" ry="26" transform="rotate(-14 326 58)"/>
        <ellipse cx="326" cy="58" rx="28" ry="15" transform="rotate(-14 326 58)"/>
        <ellipse cx="96" cy="116" rx="52" ry="24" transform="rotate(11 96 116)"/>
        <ellipse cx="96" cy="116" rx="30" ry="13" transform="rotate(11 96 116)"/>
      </g>
    </svg>`;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Shaped score cells (colour is never the only signal: shape + number)
  // ---------------------------------------------------------------------------------------------------------
  function cellHtml(v, par, hole) {
    const k = kind(v, par);
    const tip = v > 0 ? `Hole ${hole}: ${v} (par ${par})` : `Hole ${hole}: not played`;
    return `<span class="ll-rc-cell k-${k}" title="${esc(tip)}"><i>${hole}</i><u class="${par !== 3 ? "np" : ""}">${par}</u><b>${v > 0 ? v : "·"}</b></span>`;
  }
  function stripHtml(p, pars) {
    const n = Math.max(pars.length, p.hs.length, 1);
    const rows = [];
    for (let a = 0; a < n; a += 9) {
      const b = Math.min(n, a + 9);
      const lbl = n <= 9 ? `Holes 1–${n}` : (n === 18 ? (a === 0 ? "Front 9" : "Back 9") : `${a + 1}–${b}`);
      let sum = 0, parSum = 0, any = false, cells = "";
      for (let i = a; i < b; i++) {
        const v = p.hs[i] || 0, pr = pars[i] || 3;
        if (v > 0) { sum += v; parSum += pr; any = true; }
        cells += cellHtml(v, pr, i + 1);
      }
      const diffTxt = any ? toPar(sum - parSum) : "";
      const dc = !any ? "" : (sum - parSum < 0 ? " under" : (sum - parSum > 0 ? " over" : ""));
      const totPar = Array.from({ length: b - a }, (_, k) => pars[a + k] || 3).reduce((x, y) => x + y, 0);
      rows.push(`<div class="ll-rc-row"><div class="ll-rc-rh"><span class="ll-rc-rl">${esc(lbl)}</span><span class="ll-rc-rtot">Par ${totPar}${any ? ` <em>${sum}</em> <span class="ll-rc-rdiff${dc}">${esc(diffTxt)}</span>` : ""}</span></div><div class="ll-rc-cells">${cells}</div></div>`);
    }
    const rowCols = n < 9 ? Math.max(n, 6) : 9;
    return `<div class="ll-rc-strip" style="--rc-cols:${rowCols}" role="group" aria-label="Hole by hole scores">${rows.join("")}<div class="ll-rc-legend" aria-hidden="true"><span><i class="b"></i>Birdie</span><span><i class="e"></i>Eagle</span><span><i class="g"></i>Bogey</span><span><i class="d"></i>Dbl+</span></div></div>`;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Rich sports-feed card (Strava / UDisc inspired)
  // ---------------------------------------------------------------------------------------------------------
  const initial = (s) => { const c = Array.from(String(s || "?").trim())[0]; return c ? c.toUpperCase() : "?"; };
  const fmtMin = (m) => `${Math.floor(m / 60) ? `${Math.floor(m / 60)}h ` : ""}${m % 60}m`;
  const fmtComma = (n) => Number(n).toLocaleString("en-US");
  const ico = (path, cls) => `<svg class="${cls || "ll-rc-ico"}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const ICO_CLOCK = ico('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>');
  const ICO_FLAG = ico('<path d="M5 3v18"/><path d="M5 4h11l-2.5 4L16 12H5"/>');
  const ICO_DIST = ico('<path d="M3 12h18"/><path d="M7 8l-4 4 4 4"/><path d="M17 8l4 4-4 4"/>');
  const ICO_CHECK = ico('<path d="M20 6L9 17l-5-5"/>');
  const ICO_SAT = ico('<path d="M13 7L9 3 5 7l4 4"/><path d="M17 11l4 4-4 4-4-4"/><path d="M8 12l4 4"/><path d="M16 8l3-3"/><path d="M9 21a6 6 0 0 1-6-6"/>');
  const ICO_CLOUD = ico('<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>');
  const ICO_WIND = ico('<path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2"/><path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/>');
  const ICO_SHARE = ico('<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/>');
  const ICO_CARD = ico('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18"/><path d="M9 4v16"/>');
  const ICO_MAP = ico('<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>');
  const ICO_CHEV = ico('<path d="M9 6l6 6-6 6"/>', "ll-rc-ico chev");

  function relDate(str) {
    const s = String(str || "").trim();
    if (!s) return "";
    let dt = null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (m) dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    else { const t = Date.parse(s); if (Number.isFinite(t)) dt = new Date(t); }
    if (!dt || Number.isNaN(dt.getTime())) return s;
    const now = new Date();
    const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const d1 = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
    const days = Math.round((d0 - d1) / 86400000);
    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days > 1 && days < 7) return `${days}d ago`;
    if (days >= 7 && days < 14) return "1w ago";
    try {
      const opts = dt.getFullYear() === now.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" };
      return dt.toLocaleDateString(undefined, opts);
    } catch (_) { return s; }
  }

  function distBreakdownHtml(st, st0) {
    if (st && st.n && st.dist) {
      const items = [
        ["ace", "Ace", "Aces"],
        ["eagle", "Eagle", "Eagles"],
        ["bird", "Birdie", "Birdies"],
        ["par", "Par", "Pars"],
        ["bog", "Bogey", "Bogeys"],
        ["dbl", "Dbl+", "Dbl+"],
      ].filter(([k]) => st.dist[k] > 0);
      if (!items.length) return "";
      const bar = `<div class="ll-rc-dbar" role="img" aria-label="${esc(items.map(([k, sg, pl]) => `${st.dist[k]} ${st.dist[k] === 1 ? sg : pl}`).join(", "))}">${items.map(([k, sg, pl]) => `<span class="k-${k}" style="flex:${st.dist[k]}" title="${esc(`${st.dist[k]} ${st.dist[k] === 1 ? sg : pl}`)}"></span>`).join("")}</div>`;
      const counts = `<div class="ll-rc-dcounts">${items.map(([k, sg, pl]) => `<span class="ll-rc-dc k-${k}"><i aria-hidden="true"></i><strong>${st.dist[k]}</strong> ${st.dist[k] === 1 ? sg : pl}</span>`).join("")}</div>`;
      return `<div class="ll-rc-bd">${bar}${counts}</div>`;
    }
    const quick = [];
    if (st0 && st0.aces > 0) quick.push(`<span class="ll-rc-dc k-ace"><i aria-hidden="true"></i><strong>${esc(st0.aces)}</strong> ${Number(st0.aces) === 1 ? "Ace" : "Aces"}</span>`);
    if (st0 && st0.birdies > 0) quick.push(`<span class="ll-rc-dc k-bird"><i aria-hidden="true"></i><strong>${esc(st0.birdies)}</strong> ${Number(st0.birdies) === 1 ? "Birdie" : "Birdies"}</span>`);
    return quick.length ? `<div class="ll-rc-bd"><div class="ll-rc-dcounts">${quick.join("")}</div></div>` : "";
  }

  function statTilesList(st, unit) {
    const out = [];
    if (st.fairway) out.push(["Fairway", `${st.fairway.pct}%`, `${st.fairway.hit}/${st.fairway.n}`]);
    if (st.c1) out.push(["C1 Putt", `${st.c1.pct}%`, `${st.c1.made}/${st.c1.att}`]);
    if (st.c1r) out.push(["C1 Reg", `${st.c1r.pct}%`, `${st.c1r.hit}/${st.c1r.n}`]);
    if (st.scramble) out.push(["Scramble", `${st.scramble.pct}%`, `${st.scramble.made}/${st.scramble.n}`]);
    if (st.c2) out.push(["C2 Putt", `${st.c2.pct}%`, `${st.c2.made}/${st.c2.att}`]);
    if (st.longest_ft) out.push(["Longest", `${fromFt(st.longest_ft, unit)} ${uLbl(unit)}`, ""]);
    if (st.best && out.length < 4) out.push(["Best Hole", `H${st.best.h}`, `${st.best.v}/${st.best.p}`]);
    return out.slice(0, 4);
  }

  function buildShareText(it, ps, diff) {
    const who = (it.author && (it.author.display_name || it.author.username)) || "";
    const parts = [];
    if (who) parts.push(who);
    const course = [it.title || "Disc golf round", it.layout_name || it.subtitle].filter(Boolean).join(" — ");
    parts.push(course);
    const st0 = it.stats || {};
    const scoreBits = [];
    if (diff != null) scoreBits.push(toPar(diff));
    if (st0.score != null) scoreBits.push(`${st0.score}${st0.par != null ? ` / Par ${st0.par}` : ""}`);
    if (scoreBits.length) parts.push(scoreBits.join(" · "));
    if (ps && ps.n && ps.dist) {
      const d = ps.dist;
      const bd = [
        d.ace ? `${d.ace} ace${d.ace === 1 ? "" : "s"}` : "",
        d.eagle ? `${d.eagle} eagle${d.eagle === 1 ? "" : "s"}` : "",
        d.bird ? `${d.bird} birdie${d.bird === 1 ? "" : "s"}` : "",
        d.par ? `${d.par} par${d.par === 1 ? "" : "s"}` : "",
        d.bog ? `${d.bog} bogey${d.bog === 1 ? "" : "s"}` : "",
        d.dbl ? `${d.dbl} dbl+` : "",
      ].filter(Boolean);
      if (bd.length) parts.push(bd.join(", "));
    }
    if (it.date) parts.push(it.date);
    return parts.join(" | ");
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
    const inf = (d && d.info) || {};
    const diff = st0.diff != null ? st0.diff : (ps.n ? ps.toPar : null);
    const dc = diff == null ? "even" : (Number(diff) < 0 ? "under" : (Number(diff) > 0 ? "over" : "even"));
    const fg = d ? filteredGeo(d) : null;
    const sketch = d ? sketchSvg(d) : "";
    const hasGps = !!sketch;
    const hasCard = !!(pl.length && pl[ai] && pl[ai].hs.some((v) => v > 0));
    const lenInfo = d ? courseLengthInfo(d, holeGeo(d)) : null;
    const fmt = inf.format && inf.format !== "singles" ? String(inf.format).replace(/_/g, " ") : (st0.is_scramble ? "scramble" : "");
    const partial = st0.is_partial || !!inf.partial;
    const ratingRaw = num(st0.rating != null ? st0.rating : inf.rating);
    const rating = ratingRaw != null && ratingRaw > 0 && ratingRaw <= 1200 ? Math.round(ratingRaw) : null;
    const dateLabel = relDate(it.date || "");
    const uname = a.username ? `@${String(a.username).replace(/^@+/, "")}` : "";
    const dispName = a.display_name || a.username || "Player";
    const showHandle = uname && norm(a.username) !== norm(dispName);
    const who = c.hideAuthor
      ? `<span class="ll-rc-date" title="${esc(it.date || "")}">${esc(dateLabel || it.date || "")}</span>`
      : `<span class="ll-rc-av" aria-hidden="true">${esc(a.avatar_emoji || "👤")}</span>
         <div class="ll-rc-id">
           <div class="ll-rc-namerow"><span class="ll-rc-name">${c.authorHtml ? c.authorHtml(a) : `<strong>${esc(dispName)}</strong>`}</span>${showHandle ? `<span class="ll-rc-handle">${esc(uname)}</span>` : ""}</div>
           <div class="ll-rc-subrow"><span class="ll-rc-date" title="${esc(it.date || "")}">${esc(dateLabel || it.date || "")}</span>${hasGps && ps.tracked ? `<span class="ll-rc-ver" title="Includes hole scores and logged GPS shots">${ICO_CHECK}GPS Verified</span>` : (ps.tracked ? `<span class="ll-rc-ver" title="Includes shot-by-shot tracking">${ICO_CHECK}Logged</span>` : "")}</div>
         </div>`;
    const chips = [
      it.kind === "ace" || st0.aces > 0 ? `<span class="ll-rc-chip ace">★ ACE</span>` : "",
      partial ? `<span class="ll-rc-chip warn" title="Some holes were not played. Partial rounds never count in stats, records or boards.">${esc(st0.played_holes ? `Partial ${st0.played_holes}/${st0.holes || ""}H` : "Partial")}</span>` : "",
      fmt ? `<span class="ll-rc-chip">${esc(fmt)}</span>` : "",
      it.detail_from ? `<span class="ll-rc-chip mate" title="${esc(`Scorecard & GPS shared from ${it.detail_from}'s round`)}">From ${esc(it.detail_from)}</span>` : "",
    ].join("");
    const courseName = it.title || "Disc golf round";
    const layoutName = it.layout_name || it.subtitle || "";
    const envPills = [
      inf.weather ? `<span class="ll-rc-env">${ICO_CLOUD}${esc(inf.weather)}</span>` : "",
      inf.wind ? `<span class="ll-rc-env">${ICO_WIND}${esc(inf.wind)}</span>` : "",
    ].join("");

    const comp = Array.isArray(c.companions) ? c.companions : [];
    const compHtml = comp.length
      ? `<div class="ll-rc-mates" aria-label="Played with">${comp.slice(0, 4).map((m) => `<span class="ll-rc-mate${m.is_viewer ? " you" : ""}" title="${esc(m.name)}"><i>${m.is_viewer ? "★" : esc(initial(m.name))}</i>${esc(m.is_viewer ? "You" : m.name)}</span>`).join("")}${comp.length > 4 ? `<span class="ll-rc-mate more">+${comp.length - 4}</span>` : ""}</div>`
      : "";

    const scoreNum = st0.score != null ? st0.score : (ps.n ? ps.total : null);
    const parNum = st0.par != null ? st0.par : (pars.length && hasCard ? pl[ai].hs.reduce((s, v, i) => s + (v > 0 ? (pars[i] || 3) : 0), 0) : null);
    const holesNum = st0.holes || (pars.length || 18);
    const metaItems = [
      `<span>${ICO_FLAG}${esc(holesNum)} Holes</span>`,
      ps.duration ? `<span>${ICO_CLOCK}${esc(fmtMin(ps.duration))}</span>` : "",
      lenInfo ? `<span>${ICO_DIST}${esc(fmtComma(lenInfo.value))} ${esc(lenInfo.unit)}${lenInfo.partial ? ` <small>(${lenInfo.known}H)</small>` : ""}</span>` : "",
      ps.ob != null && ps.ob > 0 ? `<span class="ll-rc-ob">${esc(ps.ob)} OB</span>` : "",
      rating != null ? `<span class="ll-rc-rating" title="Round rating">~${esc(rating)}</span>` : "",
    ].filter(Boolean).join("");

    const breakdownHtml = distBreakdownHtml(ps, st0);
    const tiles = (hasCard || hasGps) ? statTilesList(ps, unit) : [];
    const tilesHtml = tiles.length
      ? `<div class="ll-rc-kpis">${tiles.map(([k, v, sub]) => `<div class="ll-rc-kpi"><em>${esc(k)}</em><strong>${esc(v)}</strong>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`).join("")}</div>`
      : "";

    const heroHtml = `<div class="ll-rc-hero">
      <div class="ll-rc-par ${dc}" aria-label="Score to par ${esc(toPar(diff))}">${esc(toPar(diff))}</div>
      <div class="ll-rc-hinfo">
        ${scoreNum != null ? `<div class="ll-rc-total"><strong>${esc(scoreNum)}</strong>${parNum != null ? `<span class="ll-rc-sep">/</span><span>Par ${esc(parNum)}</span>` : `<span class="ll-rc-sep">throws</span>`}</div>` : ""}
        <div class="ll-rc-meta">${metaItems}</div>
      </div>
    </div>`;

    const summaryCol = `<div class="ll-rc-summary">${heroHtml}${compHtml}${breakdownHtml}${tilesHtml}</div>`;

    let mapCardHtml = "";
    if (hasGps) {
      const gpsHolesCount = fg ? fg.holes.length : 0;
      const geoAttr = fg ? ` data-rc-geo="${esc(satPayload(fg))}"` : "";
      const mapOverlays = [
        lenInfo ? `<span><strong>${esc(fmtComma(lenInfo.value))}</strong> ${esc(lenInfo.unit)}</span>` : "",
        gpsHolesCount ? `<span><strong>${esc(gpsHolesCount)}H</strong> mapped</span>` : "",
      ].filter(Boolean).join("");
      const mapCourseMeta = [
        layoutName ? esc(layoutName) : "",
        inf.weather ? esc(inf.weather) : "",
      ].filter(Boolean).join(" · ");
      mapCardHtml = `<div class="ll-rc-map-card"${geoAttr}>
        ${topoBackdropSvg()}
        <canvas class="ll-rc-sat-canvas" aria-hidden="true"></canvas>
        <div class="ll-rc-map-scrim" aria-hidden="true"></div>
        ${sketch}
        <div class="ll-rc-map-top">
          <span class="ll-rc-map-badge">${ICO_SAT}<span data-rc-map-lbl>Course Map</span></span>
          ${mapCourseMeta ? `<span class="ll-rc-map-sub">${mapCourseMeta}</span>` : ""}
        </div>
        ${mapOverlays ? `<div class="ll-rc-map-bot">${mapOverlays}</div>` : ""}
      </div>`;
    }

    const cardPaneHtml = hasCard ? `<div class="ll-rc-cardpane">${stripHtml(pl[ai], pars)}</div>` : "";
    const layoutMode = hasGps && hasCard ? "both" : (hasCard ? "card" : (hasGps ? "map" : "compact"));
    let bodyHtml = "";
    if (layoutMode === "both") {
      bodyHtml = `
        <div class="ll-rc-seg" data-rc-seg role="tablist" aria-label="Round preview">
          <button type="button" role="tab" class="on" data-rc-show="all" aria-selected="true">Both</button>
          <button type="button" role="tab" data-rc-show="card" aria-selected="false">${ICO_CARD}Scorecard</button>
          <button type="button" role="tab" data-rc-show="map" aria-selected="false">${ICO_MAP}GPS Map</button>
        </div>
        <div class="ll-rc-map-wrap">${mapCardHtml}</div>
        <div class="ll-rc-cols">${summaryCol}${cardPaneHtml}</div>`;
    } else if (layoutMode === "card") {
      bodyHtml = `<div class="ll-rc-cols">${summaryCol}${cardPaneHtml}</div>`;
    } else if (layoutMode === "map") {
      bodyHtml = `<div class="ll-rc-cols">${summaryCol}<div class="ll-rc-map-wrap">${mapCardHtml}</div></div>`;
    } else {
      const noneMsg = it.detail_state === "author_off" ? "Scorecard not shared" : (d ? "No hole-by-hole scores shared" : "Scorecard not shared yet");
      bodyHtml = `${summaryCol}<div class="ll-rc-none">${noneMsg}</div>`;
    }

    const shareTxt = buildShareText(it, ps, diff);
    return `<article class="ll-rc" data-rc-layout="${layoutMode}" data-rc-view="${layoutMode === "both" ? "all" : layoutMode}" ${c.openAttr || ""} title="Open round">
      <header class="ll-rc-head">
        <div class="ll-rc-who">${who}</div>
        ${chips ? `<div class="ll-rc-chips">${chips}</div>` : ""}
      </header>
      <div class="ll-rc-courserow">
        <div class="ll-rc-course"><strong>${esc(courseName)}</strong>${layoutName ? `<span class="ll-rc-layout">${esc(layoutName)}</span>` : ""}</div>
        ${envPills ? `<div class="ll-rc-envs">${envPills}</div>` : ""}
      </div>
      <div class="ll-rc-body">${bodyHtml}</div>
      <footer class="ll-rc-foot">
        <div class="ll-rc-kudos">${c.kudosHtml || ""}</div>
        <div class="ll-rc-acts">
          <button type="button" class="ll-rc-act" data-rc-share="1" data-rc-share-txt="${esc(shareTxt)}" title="Copy round summary">${ICO_SHARE}<span>Share</span></button>
          <span class="ll-rc-open"><span>Scorecard</span>${ICO_CHEV}</span>
        </div>
      </footer>
    </article>`;
  }

  // Lazy satellite tile renderer for GPS feed cards (shared cache, IntersectionObserver, graceful topo fallback).
  const _satTileCache = new Map();
  let _satObs = null;
  let _satResizeObs = null;

  function _getSatTile(url, onDone) {
    const hit = _satTileCache.get(url);
    if (hit) {
      if (hit.state === "ok" || hit.state === "err") onDone(hit);
      else hit.cbs.push(onDone);
      return hit;
    }
    if (_satTileCache.size > 140) {
      const oldest = _satTileCache.keys().next().value;
      _satTileCache.delete(oldest);
    }
    const entry = { state: "loading", img: null, cbs: [onDone] };
    _satTileCache.set(url, entry);
    if (typeof Image === "undefined") { entry.state = "err"; return entry; }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => { entry.state = "ok"; entry.img = img; entry.cbs.splice(0).forEach((fn) => fn(entry)); };
    img.onerror = () => { entry.state = "err"; entry.cbs.splice(0).forEach((fn) => fn(entry)); };
    img.src = url;
    return entry;
  }

  function _paintMapCard(card) {
    const MP = global.LifeLedgerMapPicker;
    const canvas = card.querySelector(".ll-rc-sat-canvas");
    const raw = card.getAttribute("data-rc-geo");
    if (!canvas || !raw || !MP || typeof MP.latLngToWorld !== "function" || typeof MP.tileUrl !== "function") {
      card.classList.add("is-topo");
      return;
    }
    let data = null;
    try { data = JSON.parse(raw); } catch (_) { card.classList.add("is-topo"); return; }
    if (!data || !Array.isArray(data.b) || !Array.isArray(data.h)) { card.classList.add("is-topo"); return; }
    const rect = card.getBoundingClientRect();
    const w = Math.round(rect.width || card.clientWidth || 0);
    const h = Math.round(rect.height || card.clientHeight || 0);
    if (w < 40 || h < 40) return;
    const dpr = Math.min((global.devicePixelRatio || 1), 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    card._rcSatW = w;
    const ctx = canvas.getContext("2d");
    if (!ctx) { card.classList.add("is-topo"); return; }

    const [minLat, minLng, maxLat, maxLng] = data.b;
    const cLat = (minLat + maxLat) / 2, cLng = (minLng + maxLng) / 2;
    const padX = w * 0.14, padY = h * 0.2;
    let z = 17;
    for (let tryZ = 17; tryZ >= 12; tryZ--) {
      const p1 = MP.latLngToWorld(maxLat, minLng, tryZ);
      const p2 = MP.latLngToWorld(minLat, maxLng, tryZ);
      if (Math.abs(p2.x - p1.x) <= Math.max(40, w - padX * 2) && Math.abs(p2.y - p1.y) <= Math.max(30, h - padY * 2)) {
        z = tryZ; break;
      }
      z = tryZ;
    }
    const cw = MP.latLngToWorld(cLat, cLng, z);
    const tlX = cw.x - w / 2, tlY = cw.y - h / 2;
    const ts = 256;
    const startTx = Math.floor(tlX / ts), endTx = Math.floor((tlX + w) / ts);
    const startTy = Math.floor(tlY / ts), endTy = Math.floor((tlY + h) / ts);
    const maxTile = 1 << z;

    const drawOverlay = () => {
      const toXY = (pair) => {
        const wp = MP.latLngToWorld(pair[0], pair[1], z);
        return [wp.x - tlX, wp.y - tlY];
      };
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const labelHoles = data.h.length <= 18;
      data.h.forEach((hl) => {
        const tee = hl.t ? toXY(hl.t) : null;
        const pin = hl.p ? toXY(hl.p) : null;
        const shots = Array.isArray(hl.s) ? hl.s.map(toXY) : [];
        if (tee && pin) {
          ctx.beginPath(); ctx.setLineDash([4, 4]);
          ctx.strokeStyle = "rgba(0,0,0,0.55)"; ctx.lineWidth = 3;
          ctx.moveTo(tee[0], tee[1]); ctx.lineTo(pin[0], pin[1]); ctx.stroke();
          ctx.strokeStyle = "rgba(255,255,255,0.88)"; ctx.lineWidth = 1.4;
          ctx.moveTo(tee[0], tee[1]); ctx.lineTo(pin[0], pin[1]); ctx.stroke();
          ctx.setLineDash([]);
        }
        const path = [];
        if (tee) path.push(tee);
        shots.forEach((p) => path.push(p));
        if (path.length >= 2) {
          ctx.beginPath(); ctx.moveTo(path[0][0], path[0][1]);
          for (let i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]);
          ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.lineWidth = 4; ctx.stroke();
          ctx.strokeStyle = hl.c || "#38bdf8"; ctx.lineWidth = 2.2; ctx.stroke();
        }
        shots.forEach((p) => {
          ctx.beginPath(); ctx.arc(p[0], p[1], 3, 0, Math.PI * 2);
          ctx.fillStyle = hl.c || "#38bdf8"; ctx.fill();
          ctx.strokeStyle = "rgba(15,23,42,0.85)"; ctx.lineWidth = 1.2; ctx.stroke();
        });
        if (tee) {
          ctx.fillStyle = "#10b981"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.3;
          ctx.beginPath(); ctx.roundRect ? ctx.roundRect(tee[0] - 4, tee[1] - 4, 8, 8, 2) : ctx.rect(tee[0] - 4, tee[1] - 4, 8, 8);
          ctx.fill(); ctx.stroke();
        }
        if (pin) {
          ctx.beginPath(); ctx.arc(pin[0], pin[1], 5, 0, Math.PI * 2);
          ctx.fillStyle = "#ef4444"; ctx.fill();
          ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.4; ctx.stroke();
          ctx.beginPath(); ctx.arc(pin[0], pin[1], 1.7, 0, Math.PI * 2);
          ctx.fillStyle = "#fff"; ctx.fill();
          if (labelHoles) {
            ctx.font = "700 9px system-ui, -apple-system, sans-serif";
            ctx.strokeStyle = "rgba(0,0,0,0.82)"; ctx.lineWidth = 2.6;
            ctx.strokeText(String(hl.n), pin[0] + 7, pin[1] - 4);
            ctx.fillStyle = "#f8fafc"; ctx.fillText(String(hl.n), pin[0] + 7, pin[1] - 4);
          }
        }
      });
      ctx.restore();
    };

    const drawAll = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      let okCount = 0, errCount = 0, total = 0;
      for (let ty = startTy; ty <= endTy; ty++) {
        if (ty < 0 || ty >= maxTile) continue;
        for (let tx = startTx; tx <= endTx; tx++) {
          const wx = ((tx % maxTile) + maxTile) % maxTile;
          const url = MP.tileUrl("satellite", z, wx, ty);
          total++;
          const ent = _satTileCache.get(url);
          if (ent && ent.state === "ok" && ent.img) {
            ctx.drawImage(ent.img, Math.round(tx * ts - tlX), Math.round(ty * ts - tlY), ts + 1, ts + 1);
            okCount++;
          } else if (ent && ent.state === "err") {
            errCount++;
          }
        }
      }
      if (okCount > 0) {
        drawOverlay();
        card.classList.add("has-sat");
        card.classList.remove("is-topo");
        const lbl = card.querySelector("[data-rc-map-lbl]");
        if (lbl) lbl.textContent = "Satellite";
      } else if (total > 0 && errCount >= total) {
        card.classList.add("is-topo");
        card.classList.remove("has-sat");
      }
    };

    let reqCount = 0;
    for (let ty = startTy; ty <= endTy; ty++) {
      if (ty < 0 || ty >= maxTile) continue;
      for (let tx = startTx; tx <= endTx; tx++) {
        if (reqCount >= 16) break;
        reqCount++;
        const wx = ((tx % maxTile) + maxTile) % maxTile;
        const url = MP.tileUrl("satellite", z, wx, ty);
        _getSatTile(url, () => { if (card.isConnected) drawAll(); });
      }
    }
    drawAll();
  }

  function _copyText(txt, onOk) {
    if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.writeText === "function") {
      global.navigator.clipboard.writeText(txt).then(onOk).catch(() => _fallbackCopy(txt, onOk));
      return;
    }
    _fallbackCopy(txt, onOk);
  }
  function _fallbackCopy(txt, onOk) {
    try {
      const ta = global.document.createElement("textarea");
      ta.value = txt; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;opacity:0;top:-9999px";
      global.document.body.appendChild(ta); ta.select();
      global.document.execCommand("copy");
      global.document.body.removeChild(ta);
      onOk();
    } catch (_) {}
  }

  /** Wire the preview switch, Share button, and lazy satellite preview on every card in `root`. */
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
        if (card) {
          const mc = card.querySelector(".ll-rc-map-card[data-rc-geo]");
          if (mc) global.setTimeout(() => { if (mc.isConnected) _paintMapCard(mc); }, 0);
        }
      });
    });
    root.querySelectorAll("[data-rc-share]").forEach((btn) => {
      if (btn._rcBound) return;
      btn._rcBound = true;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const txt = btn.getAttribute("data-rc-share-txt") || "";
        if (!txt) return;
        _copyText(txt, () => {
          const span = btn.querySelector("span");
          const prev = span ? span.textContent : "";
          btn.classList.add("copied");
          if (span) span.textContent = "Copied!";
          global.setTimeout(() => { btn.classList.remove("copied"); if (span && prev) span.textContent = prev; }, 1600);
        });
      });
    });
    const mapCards = root.querySelectorAll(".ll-rc-map-card[data-rc-geo]");
    if (mapCards.length) {
      if (typeof global.IntersectionObserver === "function") {
        if (!_satObs) {
          _satObs = new global.IntersectionObserver((entries) => {
            entries.forEach((en) => {
              if (!en.isIntersecting) return;
              _satObs.unobserve(en.target);
              _paintMapCard(en.target);
            });
          }, { rootMargin: "160px 0px" });
        }
        mapCards.forEach((mc) => {
          if (mc._rcSatQueued) return;
          mc._rcSatQueued = true;
          _satObs.observe(mc);
        });
      } else {
        mapCards.forEach((mc) => { if (!mc._rcSatQueued) { mc._rcSatQueued = true; _paintMapCard(mc); } });
      }
      if (typeof global.ResizeObserver === "function") {
        if (!_satResizeObs) {
          _satResizeObs = new global.ResizeObserver((entries) => {
            entries.forEach((en) => {
              const el = en.target;
              const nw = Math.round(en.contentRect.width || 0);
              if (el._rcSatW && Math.abs(nw - el._rcSatW) > 28 && nw >= 40) _paintMapCard(el);
            });
          });
        }
        mapCards.forEach((mc) => {
          if (mc._rcResObs) return;
          mc._rcResObs = true;
          _satResizeObs.observe(mc);
        });
      }
    }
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
