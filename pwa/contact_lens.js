/* LifeLedger — contact lens day & supply counter (shared by desktop and phone).
 *
 * window.LL_LENS keeps the state in ONE synced setting (`contact_lens_json`), so it needs no database change:
 *   {
 *     "start": "YYYY-MM-DD",
 *     "cycle": 30,                       // days per pair (1=daily, 7=weekly, 14=2wk, 30=monthly, 90=quarterly, 365=yearly, or custom 1..365)
 *     "trackEyes": false,                // false = simple pairs count; true = separate left/right lens counts
 *     "pairs": null | 0..999,            // unused pairs left when trackEyes is false (null = not tracking)
 *     "left": null | 0..999,             // unused left lenses when trackEyes is true
 *     "right": null | 0..999,            // unused right lenses when trackEyes is true
 *     "reorderAt": 2,                    // warn when usable pairs <= reorderAt (0 = warn only when out)
 *     "prev": { "start": "...", "pairs": ..., "left": ..., "right": ... } | null,
 *     "history": [{ "start": "...", "end": "..." }]
 *   }
 * Day 1 is the day the pair was opened. Pure functions, no DOM, no storage: safe to unit-test in node.
 */
(function (root) {
  "use strict";
  const DAY = 86400000;
  const MAX_HISTORY = 24;
  const MAX_STOCK = 999;
  const PRESETS = [
    [1, "Daily"],
    [7, "Weekly"],
    [14, "2 weeks"],
    [30, "Monthly"],
    [90, "Quarterly"],
    [365, "Yearly"],
  ];

  const isIso = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z"));
  const utc = (iso) => Date.parse(iso + "T00:00:00Z");
  const addDays = (iso, n) => new Date(utc(iso) + Math.round(n) * DAY).toISOString().slice(0, 10);

  function cycleOf(n) { n = Math.round(Number(n)); return n >= 1 && n <= 365 ? n : 14; }
  function stockOpt(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(MAX_STOCK, n));
  }
  function reorderOf(v) {
    if (v === null || v === undefined || v === "") return 2;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return 2;
    return Math.max(0, Math.min(100, n));
  }

  function _packPrev(p) {
    if (!p || !isIso(p.start)) return null;
    const out = { start: p.start };
    const pv = stockOpt(p.pairs), lv = stockOpt(p.left), rv = stockOpt(p.right);
    if (pv !== null) out.pairs = pv;
    if (lv !== null) out.left = lv;
    if (rv !== null) out.right = rv;
    return out;
  }

  function read(settings) {
    let o = {};
    try { o = JSON.parse((settings && settings.contact_lens_json) || "{}") || {}; } catch (e) { o = {}; }
    const hist = Array.isArray(o.history) ? o.history.filter((h) => h && isIso(h.start) && isIso(h.end)).slice(-MAX_HISTORY) : [];
    const prevRaw = o.prev && isIso(o.prev.start) ? o.prev : null;
    return {
      start: isIso(o.start) ? o.start : "",
      cycle: cycleOf(o.cycle),
      trackEyes: Boolean(o.trackEyes),
      pairs: stockOpt(o.pairs),
      left: stockOpt(o.left),
      right: stockOpt(o.right),
      reorderAt: reorderOf(o.reorderAt),
      prev: _packPrev(prevRaw),
      history: hist,
    };
  }

  function serialize(state) {
    const s = state || {};
    return JSON.stringify({
      start: isIso(s.start) ? s.start : "",
      cycle: cycleOf(s.cycle),
      trackEyes: Boolean(s.trackEyes),
      pairs: stockOpt(s.pairs),
      left: stockOpt(s.left),
      right: stockOpt(s.right),
      reorderAt: reorderOf(s.reorderAt),
      prev: _packPrev(s.prev),
      history: (s.history || []).slice(-MAX_HISTORY),
    });
  }

  /** Where the current pair stands today. `set` is false until a start date exists. */
  function status(state, today) {
    const cycle = cycleOf(state && state.cycle);
    if (!state || !isIso(state.start) || !isIso(today)) {
      return { set: false, day: 0, cycle, daysLeft: cycle, level: "ok", over: 0, pct: 0 };
    }
    const day = Math.max(1, Math.floor((utc(today) - utc(state.start)) / DAY) + 1);
    const daysLeft = cycle - day;
    const soonWin = cycle <= 1 ? 0 : (cycle <= 7 ? 1 : 2);
    const level = daysLeft < 0 ? "overdue" : daysLeft === 0 ? "due" : daysLeft <= soonWin ? "soon" : "ok";
    return { set: true, day, cycle, daysLeft, level, over: Math.max(0, -daysLeft), pct: Math.min(100, Math.round((day / cycle) * 100)) };
  }

  /** Supply / inventory status (null counts mean supply tracking is off). */
  function stockInfo(state, today) {
    const s = read({ contact_lens_json: serialize(state || {}) });
    const st = status(s, today);
    const tracking = s.trackEyes ? (s.left !== null || s.right !== null) : (s.pairs !== null);
    if (!tracking) {
      return {
        tracking: false, trackEyes: s.trackEyes, pairsLeft: null,
        left: s.left, right: s.right, reorderAt: s.reorderAt,
        level: "untracked", runOutDate: "", summary: "Not tracking supply",
      };
    }
    let pairsLeft = 0;
    let outEye = "";
    if (s.trackEyes) {
      const l = s.left === null ? 0 : s.left;
      const r = s.right === null ? 0 : s.right;
      pairsLeft = Math.min(l, r);
      if (l === 0 && r === 0) outEye = "both";
      else if (l === 0) outEye = "left";
      else if (r === 0) outEye = "right";
    } else {
      pairsLeft = s.pairs === null ? 0 : s.pairs;
    }
    const level = pairsLeft === 0 ? "out" : (pairsLeft <= s.reorderAt ? "low" : "ok");
    let runOutDate = "";
    if (isIso(today)) {
      const baseDays = st.set ? Math.max(0, st.daysLeft) : 0;
      const extraDays = pairsLeft * st.cycle;
      runOutDate = addDays(today, baseDays + extraDays);
    }
    let summary = "";
    if (level === "out") {
      summary = outEye === "left" ? "Out of left eye lenses" : outEye === "right" ? "Out of right eye lenses" : "Out of contact lenses";
    } else {
      summary = s.trackEyes
        ? `${pairsLeft} pair${pairsLeft === 1 ? "" : "s"} left (L: ${s.left ?? 0}, R: ${s.right ?? 0})`
        : `${pairsLeft} pair${pairsLeft === 1 ? "" : "s"} left`;
    }
    return {
      tracking: true, trackEyes: s.trackEyes, pairsLeft,
      left: s.left, right: s.right, reorderAt: s.reorderAt,
      level, outEye, runOutDate, summary,
    };
  }

  /** One plain-language line, e.g. "Day 9 of 30" / "Change today" / "Overdue by 2 days". */
  function label(st) {
    if (!st.set) return "Not started";
    if (st.level === "overdue") return "Overdue by " + st.over + " day" + (st.over === 1 ? "" : "s");
    if (st.level === "due") return "Change today";
    return "Day " + st.day + " of " + st.cycle;
  }

  function badge(st) { return !st.set ? "Not started" : st.level === "overdue" ? "Overdue" : st.level === "due" ? "Change today" : st.level === "soon" ? "Replace soon" : "On track"; }
  function stockBadge(si) { return !si || !si.tracking ? "Not tracking" : si.level === "out" ? "Out of stock" : si.level === "low" ? "Low stock" : "In stock"; }

  function lastDay(state) {
    if (!state || !isIso(state.start)) return "";
    return addDays(state.start, cycleOf(state.cycle) - 1);
  }
  function wornDays(h) { return Math.max(1, Math.round((utc(h.end) - utc(h.start)) / DAY)); }

  /** Cycle label helper (e.g. "Monthly (30d)", "14 days"). */
  function cycleLabel(n) {
    const c = cycleOf(n);
    const hit = PRESETS.find(([d]) => d === c);
    return hit ? `${hit[1]} (${c}d)` : `${c} day${c === 1 ? "" : "s"}`;
  }

  /** Opening a fresh pair: saves old start + counts for Undo, decrements stock if tracking. */
  function newPair(state, today) {
    const s = read({ contact_lens_json: serialize(state || {}) });
    const hist = s.history.slice();
    if (s.start && s.start !== today) hist.push({ start: s.start, end: today });
    const next = Object.assign({}, s, {
      start: today,
      prev: _packPrev({ start: s.start || today, pairs: s.pairs, left: s.left, right: s.right }),
      history: hist.slice(-MAX_HISTORY),
    });
    if (s.trackEyes) {
      if (s.left !== null) next.left = Math.max(0, s.left - 1);
      if (s.right !== null) next.right = Math.max(0, s.right - 1);
    } else if (s.pairs !== null) {
      next.pairs = Math.max(0, s.pairs - 1);
    }
    return next;
  }

  function canUndo(state, today) { return !!(state && state.prev && state.prev.start && state.start === today); }
  function undo(state) {
    if (!state || !state.prev) return state;
    const s = read({ contact_lens_json: serialize(state) });
    const hist = s.history.slice();
    if (hist.length && hist[hist.length - 1].start === s.prev.start) hist.pop();
    return Object.assign({}, s, {
      start: s.prev.start,
      pairs: s.prev.pairs !== undefined ? s.prev.pairs : s.pairs,
      left: s.prev.left !== undefined ? s.prev.left : s.left,
      right: s.prev.right !== undefined ? s.prev.right : s.right,
      prev: null,
      history: hist,
    });
  }

  function setStart(state, iso) {
    if (!isIso(iso)) return state;
    return Object.assign({}, read({ contact_lens_json: serialize(state || {}) }), { start: iso, prev: null });
  }
  function setCycle(state, n) {
    return Object.assign({}, read({ contact_lens_json: serialize(state || {}) }), { cycle: cycleOf(n) });
  }
  function setStockMode(state, trackEyes) {
    const s = read({ contact_lens_json: serialize(state || {}) });
    const te = Boolean(trackEyes);
    if (te === s.trackEyes) return s;
    if (te) {
      const base = s.pairs !== null ? s.pairs : 0;
      return Object.assign({}, s, { trackEyes: true, left: s.left !== null ? s.left : base, right: s.right !== null ? s.right : base });
    }
    const minP = (s.left !== null || s.right !== null) ? Math.min(s.left ?? 0, s.right ?? 0) : null;
    return Object.assign({}, s, { trackEyes: false, pairs: minP });
  }
  function setStock(state, val, eye) {
    const s = read({ contact_lens_json: serialize(state || {}) });
    const v = stockOpt(val);
    if (eye === "left") return Object.assign({}, s, { trackEyes: true, left: v });
    if (eye === "right") return Object.assign({}, s, { trackEyes: true, right: v });
    return Object.assign({}, s, { trackEyes: false, pairs: v });
  }
  function adjustStock(state, delta, eye) {
    const s = read({ contact_lens_json: serialize(state || {}) });
    const d = Math.round(Number(delta) || 0);
    if (eye === "left") return Object.assign({}, s, { trackEyes: true, left: Math.max(0, Math.min(MAX_STOCK, (s.left ?? 0) + d)) });
    if (eye === "right") return Object.assign({}, s, { trackEyes: true, right: Math.max(0, Math.min(MAX_STOCK, (s.right ?? 0) + d)) });
    return Object.assign({}, s, { trackEyes: false, pairs: Math.max(0, Math.min(MAX_STOCK, (s.pairs ?? 0) + d)) });
  }
  function setReorderAt(state, n) {
    return Object.assign({}, read({ contact_lens_json: serialize(state || {}) }), { reorderAt: reorderOf(n) });
  }

  /** Unified cross-surface alerts shared by Calendar, Reminders, My Day, and Notifications. */
  function alerts(state, today) {
    if (!isIso(today)) return [];
    const s = read({ contact_lens_json: serialize(state || {}) });
    const st = status(s, today);
    const si = stockInfo(s, today);
    const out = [];
    if (si.tracking && si.level === "out") {
      out.push({
        id: "stock-out", kind: "stock", level: "out", date: today,
        title: `👁 ${si.summary} — reorder now`,
        detail: `0 usable pairs remaining (${cycleLabel(st.cycle)} schedule)`,
        priority: 4,
      });
    } else if (si.tracking && si.level === "low") {
      out.push({
        id: "stock-low", kind: "stock", level: "low", date: today,
        title: `👁 Low on contacts (${si.pairsLeft} pair${si.pairsLeft === 1 ? "" : "s"} left)`,
        detail: si.runOutDate ? `Order soon • supply runs out ~${si.runOutDate}` : "Order soon before you run out",
        priority: 3,
      });
    }
    if (st.set && (st.level === "overdue" || st.level === "due" || st.level === "soon")) {
      const ld = lastDay(s);
      out.push({
        id: "replace-due", kind: "due", level: st.level, date: st.level === "overdue" ? today : ld,
        title: st.level === "overdue" ? `👁 Replace contacts (${st.over}d overdue)` : st.level === "due" ? "👁 Replace contact lenses today" : `👁 Replace contacts in ${st.daysLeft}d`,
        detail: `${cycleLabel(st.cycle)} pair • last day ${ld}`,
        priority: st.level === "overdue" ? 4 : st.level === "due" ? 3 : 2,
      });
    }
    return out;
  }

  const api = {
    PRESETS, MAX_HISTORY, MAX_STOCK,
    read, serialize, status, stockInfo, label, badge, stockBadge,
    lastDay, wornDays, cycleLabel,
    newPair, canUndo, undo, setStart, setCycle,
    setStockMode, setStock, adjustStock, setReorderAt,
    alerts, isIso, addDays,
  };
  root.LL_LENS = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
