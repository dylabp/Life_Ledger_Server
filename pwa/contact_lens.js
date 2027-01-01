/* LifeLedger — contact lens day counter (shared by desktop and phone).
 *
 * window.LL_LENS keeps the small state in ONE synced setting (`contact_lens_json`), so it needs no database change:
 *   {"start":"YYYY-MM-DD","cycle":14,"prev":{"start":"YYYY-MM-DD"}|null,"history":[{"start":"...","end":"..."}]}
 * Day 1 is the day the pair was opened. Pure functions, no DOM, no storage: safe to unit-test in node.
 */
(function (root) {
  "use strict";
  const DAY = 86400000;
  const MAX_HISTORY = 24;
  const PRESETS = [[1, "Daily"], [14, "2 weeks"], [30, "Monthly"]];

  const isIso = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z"));
  const utc = (iso) => Date.parse(iso + "T00:00:00Z");
  function cycleOf(n) { n = Math.round(Number(n)); return n >= 1 && n <= 365 ? n : 14; }

  function read(settings) {
    let o = {};
    try { o = JSON.parse((settings && settings.contact_lens_json) || "{}") || {}; } catch (e) { o = {}; }
    const hist = Array.isArray(o.history) ? o.history.filter((h) => h && isIso(h.start) && isIso(h.end)).slice(-MAX_HISTORY) : [];
    return {
      start: isIso(o.start) ? o.start : "",
      cycle: cycleOf(o.cycle),
      prev: o.prev && isIso(o.prev.start) ? { start: o.prev.start } : null,
      history: hist,
    };
  }
  function serialize(state) { return JSON.stringify({ start: state.start || "", cycle: cycleOf(state.cycle), prev: state.prev || null, history: (state.history || []).slice(-MAX_HISTORY) }); }

  /** Where the current pair stands today. `set` is false until a start date exists. */
  function status(state, today) {
    const cycle = cycleOf(state && state.cycle);
    if (!state || !isIso(state.start) || !isIso(today)) return { set: false, day: 0, cycle: cycle, daysLeft: cycle, level: "ok", over: 0, pct: 0 };
    const day = Math.max(1, Math.floor((utc(today) - utc(state.start)) / DAY) + 1);
    const daysLeft = cycle - day;
    const level = daysLeft < 0 ? "overdue" : daysLeft === 0 ? "due" : daysLeft <= 2 ? "soon" : "ok";
    return { set: true, day: day, cycle: cycle, daysLeft: daysLeft, level: level, over: Math.max(0, -daysLeft), pct: Math.min(100, Math.round((day / cycle) * 100)) };
  }
  /** One plain-language line, e.g. "Day 9 of 14" / "Change today" / "Overdue by 2 days". */
  function label(st) {
    if (!st.set) return "Not started";
    if (st.level === "overdue") return "Overdue by " + st.over + " day" + (st.over === 1 ? "" : "s");
    if (st.level === "due") return "Change today";
    return "Day " + st.day + " of " + st.cycle;
  }

  /** Short status word for the badge: On track / Replace soon / Change today / Overdue. */
  function badge(st) { return !st.set ? "Not started" : st.level === "overdue" ? "Overdue" : st.level === "due" ? "Change today" : st.level === "soon" ? "Replace soon" : "On track"; }
  /** ISO date of the last day the pair should be worn (day `cycle`). */
  function lastDay(state) {
    if (!state || !isIso(state.start)) return "";
    return new Date(utc(state.start) + (cycleOf(state.cycle) - 1) * DAY).toISOString().slice(0, 10);
  }
  /** Whole days a finished pair was worn. */
  function wornDays(h) { return Math.max(1, Math.round((utc(h.end) - utc(h.start)) / DAY)); }

  /** Opening a fresh pair: the old one goes to history and can be brought back with undo(). */
  function newPair(state, today) {
    const s = read({ contact_lens_json: serialize(state || {}) });
    const hist = s.history.slice();
    if (s.start && s.start !== today) hist.push({ start: s.start, end: today });
    return { start: today, cycle: s.cycle, prev: s.start ? { start: s.start } : null, history: hist.slice(-MAX_HISTORY) };
  }
  function canUndo(state, today) { return !!(state && state.prev && state.start === today); }
  function undo(state) {
    if (!state || !state.prev) return state;
    const hist = (state.history || []).slice();
    if (hist.length && hist[hist.length - 1].start === state.prev.start) hist.pop();
    return { start: state.prev.start, cycle: cycleOf(state.cycle), prev: null, history: hist };
  }
  function setStart(state, iso) {
    if (!isIso(iso)) return state;
    return { start: iso, cycle: cycleOf(state && state.cycle), prev: null, history: (state && state.history) || [] };
  }
  function setCycle(state, n) { return Object.assign({}, state, { cycle: cycleOf(n) }); }

  const api = { PRESETS: PRESETS, MAX_HISTORY: MAX_HISTORY, read: read, serialize: serialize, status: status, label: label, badge: badge, lastDay: lastDay, wornDays: wornDays, newPair: newPair, canUndo: canUndo, undo: undo, setStart: setStart, setCycle: setCycle, isIso: isIso };
  root.LL_LENS = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
