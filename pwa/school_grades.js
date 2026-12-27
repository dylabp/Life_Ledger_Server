/* LifeLedger — School grade math (pure data, no DOM/network). Shared by desktop and the mobile PWA.
 * window.LL_GRADES:
 *   DEFAULT_SCALE, parseScale(json), letterFor(pct, scale), gpaPoints(letter)
 *   courseGrade(course, categories, grades, opts) -> { pct, letter, graded, weightUsed, cats:[{id,name,weight,pct,count}] }
 *   whatIf(course, categories, grades, categoryId, outOf, targetPct, opts) -> { needed, possible, ... }
 *   Uses only the course's own categories/grades. Categories with no scores yet are left out and the remaining weights
 *   are re-normalised, so a course with one exam scored shows that exam's percentage until more arrives. */
(function (root) {
  "use strict";
  const DEFAULT_SCALE = [[93, "A"], [90, "A-"], [87, "B+"], [83, "B"], [80, "B-"], [77, "C+"], [73, "C"], [70, "C-"], [67, "D+"], [63, "D"], [60, "D-"], [0, "F"]];
  const POINTS = { "A": 4, "A-": 3.7, "B+": 3.3, "B": 3, "B-": 2.7, "C+": 2.3, "C": 2, "C-": 1.7, "D+": 1.3, "D": 1, "D-": 0.7, "F": 0 };

  function parseScale(raw) {
    try {
      const v = typeof raw === "string" ? JSON.parse(raw || "null") : raw;
      if (Array.isArray(v) && v.length) {
        const ok = v.filter((r) => Array.isArray(r) && Number.isFinite(Number(r[0])) && r[1]).map((r) => [Number(r[0]), String(r[1])]);
        if (ok.length) return ok.sort((a, b) => b[0] - a[0]);
      }
    } catch (_) {}
    return DEFAULT_SCALE;
  }
  function letterFor(pct, scale) {
    if (pct == null || !Number.isFinite(pct)) return "";
    const sc = scale || DEFAULT_SCALE;
    for (const [min, l] of sc) if (pct + 1e-9 >= min) return l;
    return sc.length ? sc[sc.length - 1][1] : "";
  }
  function gpaPoints(letter) {
    const k = String(letter || "").trim().toUpperCase();
    return Object.prototype.hasOwnProperty.call(POINTS, k) ? POINTS[k] : null;
  }
  const num = (v) => (v === null || v === undefined || v === "" ? null : (Number.isFinite(Number(v)) ? Number(v) : null));

  // Percentage of one category after dropping the N lowest scores. Returns {pct,count} or null when nothing is scored.
  function catPct(cat, gs) {
    const scored = gs.filter((g) => num(g.score) !== null && Number(g.out_of) > 0)
      .map((g) => ({ s: Number(g.score), o: Number(g.out_of) }));
    if (!scored.length) return null;
    let use = scored;
    const drop = Math.max(0, Math.min(Number(cat && cat.drop_lowest) || 0, scored.length - 1));
    if (drop > 0) use = scored.slice().sort((a, b) => a.s / a.o - b.s / b.o).slice(drop);
    const pts = use.reduce((a, g) => a + g.s, 0), out = use.reduce((a, g) => a + g.o, 0);
    return out > 0 ? { pct: (pts / out) * 100, count: scored.length } : null;
  }

  function courseGrade(course, categories, grades, opts) {
    const scale = (opts && opts.scale) || DEFAULT_SCALE;
    const cid = String(course.id);
    const cats = (categories || []).filter((c) => String(c.course_id) === cid);
    const gs = (grades || []).filter((g) => String(g.course_id) === cid);
    const rows = [];
    let wSum = 0, acc = 0;
    cats.forEach((c) => {
      const cp = catPct(c, gs.filter((g) => String(g.category_id) === String(c.id)));
      rows.push({ id: c.id, name: c.name, weight: Number(c.weight_pct) || 0, pct: cp ? cp.pct : null, count: cp ? cp.count : 0 });
      if (cp && Number(c.weight_pct) > 0) { wSum += Number(c.weight_pct); acc += cp.pct * Number(c.weight_pct); }
    });
    let pct = wSum > 0 ? acc / wSum : null;
    // No weighted categories scored: fall back to a plain total of any uncategorised scores.
    const loose = gs.filter((g) => !cats.some((c) => String(c.id) === String(g.category_id)));
    if (pct === null) {
      const lp = catPct({}, loose);
      if (lp) pct = lp.pct;
    }
    return { pct, letter: letterFor(pct, scale), graded: gs.filter((g) => num(g.score) !== null).length, weightUsed: wSum, totalWeight: cats.reduce((a, c) => a + (Number(c.weight_pct) || 0), 0), cats: rows };
  }

  // "What do I need on <category> (worth outOf points) to finish with targetPct?" Assumes everything else stays as scored,
  // and categories that have no scores yet are ignored (same rule as courseGrade).
  function whatIf(course, categories, grades, categoryId, outOf, targetPct, opts) {
    const cid = String(course.id);
    const cats = (categories || []).filter((c) => String(c.course_id) === cid);
    const gs = (grades || []).filter((g) => String(g.course_id) === cid);
    const target = cats.find((c) => String(c.id) === String(categoryId));
    if (!target || !(Number(outOf) > 0)) return { needed: null, possible: false, reason: "Pick a category and a point value." };
    let wOther = 0, accOther = 0;
    cats.forEach((c) => {
      if (String(c.id) === String(categoryId)) return;
      const cp = catPct(c, gs.filter((g) => String(g.category_id) === String(c.id)));
      if (cp && Number(c.weight_pct) > 0) { wOther += Number(c.weight_pct); accOther += cp.pct * Number(c.weight_pct); }
    });
    const wT = Number(target.weight_pct) || 0;
    if (wT <= 0) return { needed: null, possible: false, reason: "That category has no weight." };
    const tg = gs.filter((g) => String(g.category_id) === String(categoryId) && num(g.score) !== null && Number(g.out_of) > 0);
    const havePts = tg.reduce((a, g) => a + Number(g.score), 0), haveOut = tg.reduce((a, g) => a + Number(g.out_of), 0);
    // total = (accOther + wT * catPct) / (wOther + wT) >= target  =>  catPct >= (target*(wOther+wT) - accOther) / wT
    const needCatPct = (Number(targetPct) * (wOther + wT) - accOther) / wT;
    const needPts = (needCatPct / 100) * (haveOut + Number(outOf)) - havePts;
    const needed = (needPts / Number(outOf)) * 100;
    return { needed, possible: needed <= 100 + 1e-9, already: needed <= 0, needCatPct };
  }

  // Exams, quizzes and tests that are still open and due within `days` (default 21), soonest first, with days remaining.
  function upcomingExams(assignments, todayIso, days) {
    const lim = days || 21, t0 = Date.parse((todayIso || new Date().toISOString().slice(0, 10)) + "T00:00:00");
    return (assignments || [])
      .filter((a) => /^(exam|quiz|test|midterm|final)$/i.test(String(a.assignment_type || "")) && !/^(done|completed|submitted|graded)$/i.test(String(a.status || "")) && a.due_date)
      .map((a) => ({ id: a.id, title: a.title, course: a.course_label || a.course_code || "", date: String(a.due_date).slice(0, 10), time: a.due_time || "", type: String(a.assignment_type).toLowerCase(), days: Math.round((Date.parse(String(a.due_date).slice(0, 10) + "T00:00:00") - t0) / 86400000) }))
      .filter((x) => x.days >= 0 && x.days <= lim)
      .sort((a, b) => a.days - b.days || String(a.time).localeCompare(String(b.time)));
  }

  root.LL_GRADES = { DEFAULT_SCALE, parseScale, letterFor, gpaPoints, courseGrade, whatIf, upcomingExams };
})(typeof window !== "undefined" ? window : globalThis);
