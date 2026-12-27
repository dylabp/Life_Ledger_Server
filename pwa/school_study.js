/* LifeLedger — Study time helpers (pure data + a tiny localStorage timer). Shared by desktop and the mobile PWA.
 * window.LL_STUDY: fmtMin, rangeSummary(sessions, courses, todayIso, days), timer.{get,start,stop,elapsedMin}, studyVsGrade(summary, gradePctByCourseId) */
(function (root) {
  "use strict";
  const KEY = "ll_school_timer";
  function fmtMin(m) { m = Math.max(0, Math.round(Number(m) || 0)); const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`; }
  function isoAddDays(iso, n) { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  // Minutes per class over the last `days` days (inclusive of today), plus a total and a 7-day-by-day strip.
  function rangeSummary(sessions, courses, todayIso, days) {
    const n = days || 7, from = isoAddDays(todayIso, -(n - 1));
    const inRange = (sessions || []).filter((s) => String(s.date).slice(0, 10) >= from && String(s.date).slice(0, 10) <= todayIso);
    const byCourse = {};
    inRange.forEach((s) => { const k = s.course_id == null ? "none" : String(s.course_id); byCourse[k] = (byCourse[k] || 0) + (Number(s.minutes) || 0); });
    const rows = Object.keys(byCourse).map((k) => {
      const c = (courses || []).find((x) => String(x.id) === k);
      return { courseId: k === "none" ? null : k, name: c ? (c.code || c.name) : "No class", minutes: byCourse[k] };
    }).sort((a, b) => b.minutes - a.minutes);
    const strip = [];
    for (let i = n - 1; i >= 0; i--) { const d = isoAddDays(todayIso, -i); strip.push({ date: d, minutes: inRange.filter((s) => String(s.date).slice(0, 10) === d).reduce((a, s) => a + (Number(s.minutes) || 0), 0) }); }
    return { total: rows.reduce((a, r) => a + r.minutes, 0), rows, strip };
  }
  function studyVsGrade(summary, gradePctByCourseId) {
    return summary.rows.filter((r) => r.courseId && gradePctByCourseId && gradePctByCourseId[r.courseId] != null).map((r) => ({ name: r.name, minutes: r.minutes, pct: gradePctByCourseId[r.courseId] }));
  }
  const store = () => { try { return root.localStorage; } catch (_) { return null; } };
  const timer = {
    get() { const s = store(); if (!s) return null; try { const v = JSON.parse(s.getItem(KEY) || "null"); return v && v.start ? v : null; } catch (_) { return null; } },
    start(courseId, kind) { const s = store(); if (s) s.setItem(KEY, JSON.stringify({ start: Date.now(), courseId: courseId || null, kind: kind || "study" })); },
    elapsedMin() { const t = timer.get(); return t ? Math.max(0, (Date.now() - t.start) / 60000) : 0; },
    stop() { const t = timer.get(); const s = store(); if (s) s.removeItem(KEY); return t ? { courseId: t.courseId, kind: t.kind, minutes: Math.max(1, Math.round((Date.now() - t.start) / 60000)) } : null; },
  };
  root.LL_STUDY = { fmtMin, rangeSummary, studyVsGrade, timer, isoAddDays };
})(typeof window !== "undefined" ? window : globalThis);
