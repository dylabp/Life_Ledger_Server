/* LifeLedger — Degree planner logic (pure data, no DOM/network). Shared by desktop and the mobile PWA.
 * window.LL_DEGREE: termKey(str), progress(requirements, courses), prereqWarnings(courses), planByTerm(courses), SAMPLE_CSV */
(function (root) {
  "use strict";
  const SEASON = { winter: 0, spring: 1, summer: 2, fall: 3, autumn: 3 };
  // "Fall 2026" / "2026 Fall" / "F26" / "Spring '27" -> sortable number (year*10 + season) or null.
  function termKey(raw) {
    const t = String(raw || "").trim().toLowerCase();
    if (!t) return null;
    let y = (t.match(/(20\d\d)/) || [])[1];
    if (!y) { const m2 = t.match(/[a-z]\s*'?(\d\d)\b/); if (m2) y = "20" + m2[1]; }
    const s = Object.keys(SEASON).find((k) => t.includes(k)) || ({ f: "fall", s: "spring", u: "summer", w: "winter" })[t[0]];
    if (!y || s === undefined) return null;
    return Number(y) * 10 + SEASON[s === "fall" || s === "spring" || s === "summer" || s === "winter" ? s : s];
  }
  function progress(requirements, courses) {
    const rows = (requirements || []).map((r) => {
      const cs = (courses || []).filter((c) => String(c.requirement_id) === String(r.id));
      const sum = (st) => cs.filter((c) => c.status === st).reduce((a, c) => a + (Number(c.credits) || 0), 0);
      const done = sum("done"), taking = sum("taking"), planned = sum("planned");
      const need = Number(r.credits_needed) || cs.reduce((a, c) => a + (Number(c.credits) || 0), 0);
      return { id: r.id, name: r.name, need, done, taking, planned, pct: need > 0 ? Math.min(100, (done / need) * 100) : 0, left: Math.max(0, need - done - taking), count: cs.length };
    });
    const need = rows.reduce((a, r) => a + r.need, 0), done = rows.reduce((a, r) => a + Math.min(r.done, r.need || r.done), 0);
    const taking = rows.reduce((a, r) => a + r.taking, 0);
    return { rows, need, done, taking, left: Math.max(0, need - done - taking), pct: need > 0 ? Math.min(100, (done / need) * 100) : 0 };
  }
  // A prerequisite is fine if that course is done, or planned in a strictly earlier term. Unknown prereq codes are flagged "not in your plan".
  function prereqWarnings(courses) {
    const byCode = {};
    const norm = (x) => String(x || "").toUpperCase().replace(/\s+/g, " ").trim();
    (courses || []).forEach((c) => { if (c.code) byCode[norm(c.code)] = c; });
    const out = [];
    (courses || []).forEach((c) => {
      if (c.status === "done") return;
      const mine = termKey(c.planned_term);
      String(c.prereq_codes || "").split(/[,;/]+/).map(norm).filter(Boolean).forEach((code) => {
        const p = byCode[code];
        if (!p) { out.push({ course: c, prereq: code, why: `${code} isn't in your plan yet` }); return; }
        if (p.status === "done") return;
        const pk = termKey(p.planned_term);
        if (mine !== null && pk !== null && pk >= mine) out.push({ course: c, prereq: code, why: `${code} should come before ${c.code || c.name} (it's planned ${p.planned_term || "later"})` });
        else if (pk === null && p.status === "planned") out.push({ course: c, prereq: code, why: `${code} has no term yet` });
      });
    });
    return out;
  }
  function planByTerm(courses) {
    const g = {};
    (courses || []).filter((c) => c.status !== "done" || c.planned_term).forEach((c) => { const k = String(c.planned_term || "").trim() || "Unscheduled"; (g[k] = g[k] || []).push(c); });
    return Object.keys(g).sort((a, b) => (termKey(a) ?? 1e9) - (termKey(b) ?? 1e9) || a.localeCompare(b)).map((term) => ({ term, courses: g[term], credits: g[term].reduce((a, c) => a + (Number(c.credits) || 0), 0) }));
  }
  const SAMPLE_CSV = "Requirement,Code,Name,Credits,Prereqs,Term,Status\nMath core,MATH 1210,Calculus I,4,,Fall 2026,planned\nMath core,MATH 1220,Calculus II,4,MATH 1210,Spring 2027,planned\nMath core,MATH 2210,Differential Equations,3,MATH 1220,Fall 2027,planned\nPhysics,PHYS 2210,Physics for Engineers I,4,MATH 1210,Spring 2027,planned\nEngineering core,ENGR 1000,Intro to Engineering,2,,Fall 2026,planned\nEngineering core,ENGR 2000,Statics,3,PHYS 2210,Fall 2027,planned\nGeneral education,ENGL 1010,Composition,3,,Fall 2026,planned\n";
  root.LL_DEGREE = { termKey, progress, prereqWarnings, planByTerm, SAMPLE_CSV };
})(typeof window !== "undefined" ? window : globalThis);
