/* LifeLedger Global Search ranking (window.LL_SEARCHRANK).
 * Mirror of backend/search_rank.py: keep them in step (tests/test_search.py runs both on the same cases).
 * Integer maths only so both sides agree exactly. Shared by the desktop palette and the phone search sheet.
 */
(function (root) {
  "use strict";

  function norm(s) {
    return String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9+]+/g, " ").trim();
  }

  function tokens(q) {
    const n = norm(q);
    return n ? n.split(" ") : [];
  }

  function withinEditDist1(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, diff = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++diff > 1) return false;
      if (a.length === b.length && i + 1 < a.length && j + 1 < b.length && a[i] === b[j + 1] && a[i + 1] === b[j]) { i += 2; j += 2; }
      else if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else { i++; j++; }
    }
    return diff + (a.length - i) + (b.length - j) <= 1;
  }

  function fuzzy(t, words) {
    return t.length >= 5 && words.some((w) => w.length >= 4 && withinEditDist1(t, w));
  }

  function titleScore(t, tn, words) {
    if (tn === t) return 100;
    if (tn.startsWith(t)) return 60;
    if (words.some((w) => w.startsWith(t))) return 40;
    if (tn.includes(t)) return 25;
    if (fuzzy(t, words)) return 19;
    return 0;
  }

  function fieldScore(t, text, weight) {
    const fn = norm(text);
    if (!fn) return 0;
    const words = fn.split(" ");
    if (words.some((w) => w.startsWith(t))) return 4 * weight;
    if (fn.includes(t)) return 3 * weight;
    if (fuzzy(t, words)) return 2 * weight;
    return 0;
  }

  const ISO = /^(\d{4})-(\d{2})-(\d{2})/;
  function dayNumber(iso, todayIso) {
    const m = ISO.exec(String(iso || "")), t = ISO.exec(String(todayIso || ""));
    if (!m || !t) return null;
    const mk = (x) => {
      const y = Number(x[1]), mo = Number(x[2]), d = Number(x[3]);
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
      return Math.round(dt.getTime() / 86400000);
    };
    const a = mk(m), b = mk(t);
    return a == null || b == null ? null : a - b;
  }

  function recencyBonus(dateIso, todayIso) {
    const d = dayNumber(dateIso, todayIso);
    if (d == null) return 0;
    if (d <= 0) {
      const age = -d;
      return age <= 90 ? Math.floor((10 * (90 - age)) / 90) : 0;
    }
    return d <= 30 ? 8 : 0;
  }

  /** Score one record, or null when it does not match. fields = [[text, weight], ...]. */
  function score(query, title, fields, date, today, delta) {
    const toks = tokens(query);
    if (!toks.length) return null;
    const tn = norm(title);
    const twords = tn ? tn.split(" ") : [];
    const flist = (fields || []).map((f) => [f[0], Number(f[1]) | 0]);
    let total = 0;
    for (const t of toks) {
      let best = tn ? titleScore(t, tn, twords) : 0;
      for (const [text, w] of flist) {
        const s = fieldScore(t, text, w);
        if (s > best) best = s;
      }
      if (best <= 0) return null;
      total += best;
    }
    const qn = toks.join(" ");
    if (tn && tn === qn && toks.length > 1) total += 50;
    else if (tn && toks.length > 1 && tn.includes(qn)) total += 30;
    return total + recencyBonus(date, today) + (Number(delta) | 0);
  }

  const api = { norm, tokens, withinEditDist1, score, recencyBonus, dayNumber };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.LL_SEARCHRANK = api;
})(typeof window !== "undefined" ? window : globalThis);
