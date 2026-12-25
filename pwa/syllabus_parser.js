/* Client-side Syllabus Parser for Mobile PWA & Desktop instant previews.
 * Supports TXT, MD, CSV, ICS (Canvas/Blackboard/D2L/Moodle), and pasted text.
 */
(function (global) {
  "use strict";

  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };

  const DEFAULT_TERM_START_MMDD = { Spring: "01-13", Summer: "05-18", Fall: "08-24", Winter: "01-05" };

  function clean(s) {
    return String(s || "").replace(/[ \t]+/g, " ").trim();
  }

  function classifyType(title) {
    const t = String(title || "").toLowerCase();
    if (/\b(final exam|final test|midterm|mid-term|exam|test)\b/.test(t)) return "exam";
    if (/\b(quiz|pop quiz)\b/.test(t)) return "quiz";
    if (/\b(project|presentation|capstone|demo|poster)\b/.test(t)) return "project";
    if (/\b(paper|essay|report|thesis|draft|reflection)\b/.test(t)) return "paper";
    if (/\b(lab|laboratory|practicum|experiment)\b/.test(t)) return "lab";
    if (/\b(reading|chapter|ch\.|textbook)\b/.test(t)) return "reading";
    if (/\b(discussion|forum|post|peer review)\b/.test(t)) return "discussion";
    return "homework";
  }

  function classifyPriority(atype, weight, title) {
    const t = String(title || "").toLowerCase();
    if (atype === "exam" || t.includes("final") || t.includes("midterm") || (weight != null && weight >= 15)) return "high";
    if (atype === "project" || atype === "paper" || (weight != null && weight >= 8)) return "high";
    if (atype === "reading" || atype === "discussion" || (weight != null && weight < 3)) return "low";
    return "medium";
  }

  function isoDate(y, m, d) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  function parseDate(line, defaultYear, term, startDate) {
    let m = line.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
    if (m) {
      const iso = isoDate(Number(m[1]), Number(m[2]), Number(m[3]));
      if (iso) return { iso, matched: m[0] };
    }
    m = line.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (m) {
      const mo = Number(m[1]);
      const dy = Number(m[2]);
      let yr = m[3] ? Number(m[3]) : defaultYear;
      if (yr < 100) yr += 2000;
      if (!m[3] && term && term.toLowerCase() === "fall" && mo <= 2) yr += 1;
      const iso = isoDate(yr, mo, dy);
      if (iso) return { iso, matched: m[0] };
    }
    m = line.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/i);
    if (m) {
      const mo = MONTHS[m[1].toLowerCase().replace(/\.$/, "")] || 0;
      const dy = Number(m[2]);
      let yr = m[3] ? Number(m[3]) : defaultYear;
      if (!m[3] && term && term.toLowerCase() === "fall" && mo <= 2) yr += 1;
      const iso = mo ? isoDate(yr, mo, dy) : null;
      if (iso) return { iso, matched: m[0] };
    }
    if (startDate) {
      m = line.match(/\bweek\s+(\d{1,2})\b/i);
      if (m) {
        const wn = Number(m[1]);
        const sd = new Date(startDate.slice(0, 10) + "T12:00:00Z");
        if (wn >= 1 && wn <= 24 && !Number.isNaN(sd.getTime())) {
          sd.setUTCDate(sd.getUTCDate() + (wn - 1) * 7 + 4);
          return { iso: sd.toISOString().slice(0, 10), matched: m[0] };
        }
      }
    }
    return { iso: null, matched: "" };
  }

  function extractTime(text) {
    const m = String(text || "").match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i);
    if (!m) return "";
    let hh = Number(m[1]);
    const mm = Number(m[2] || 0);
    const ap = m[3].toLowerCase().replace(/\./g, "");
    if (ap === "pm" && hh < 12) hh += 12;
    if (ap === "am" && hh === 12) hh = 0;
    return hh <= 23 && mm <= 59 ? `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}` : "";
  }

  function extractWeight(text) {
    const m = String(text || "").match(/(\d{1,3}(?:\.\d+)?)\s*%/);
    if (!m) return null;
    const v = Number(m[1]);
    return v > 0 && v <= 100 ? Math.round(v * 100) / 100 : null;
  }

  function parseICS(text) {
    const unf = String(text || "").replace(/\r?\n[ \t]/g, "");
    const mc = unf.match(/^X-WR-CALNAME:(.+)$/m);
    const items = [];
    const blocks = unf.split("BEGIN:VEVENT").slice(1);
    blocks.forEach((b) => {
      const end = b.split("END:VEVENT")[0] || "";
      const ms = end.match(/^SUMMARY(?:;[^:]*)?:(.+)$/m);
      if (!ms) return;
      const title = clean(ms[1].replace(/\\,/g, ",").replace(/\\;/g, ";"));
      if (!title) return;
      const md = end.match(/^DTSTART(?:;[^:]*)?:(\d{8})(?:T(\d{2})(\d{2}))?/m);
      const due = md ? `${md[1].slice(0, 4)}-${md[1].slice(4, 6)}-${md[1].slice(6, 8)}` : null;
      const dueTime = md && md[2] && md[3] ? `${md[2]}:${md[3]}` : "";
      const atype = classifyType(title);
      items.push({
        title: title.slice(0, 150), assignment_type: atype,
        priority: classifyPriority(atype, null, title),
        due_date: due, due_time: dueTime, weight_pct: null, est_minutes: atype === "exam" ? 90 : 45,
      });
    });
    return { course: { code: "", name: mc ? clean(mc[1]) : "", credits: 3 }, items, grade_weights: [], warnings: items.length ? [] : ["No calendar events found."] };
  }

  function parseSyllabus(rawText, opts = {}) {
    const text = String(rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    const yr = Number(opts.default_year) || new Date().getFullYear();
    const term = opts.term || "";
    const startDate = opts.start_date || "";
    if (/BEGIN:VCALENDAR/i.test(text.slice(0, 400))) return parseICS(text);

    const lines = text.split("\n").map(clean).filter(Boolean);
    const mCode = text.slice(0, 1200).match(/\b([A-Z]{2,5})[- ]?(\d{3,4}[A-Z]?)\b/);
    const code = mCode ? `${mCode[1]} ${mCode[2]}` : "";
    let name = lines[0] ? lines[0].replace(/\s*[-–:|]*\s*syllabus.*$/i, "").slice(0, 80) : "";
    if (code && name.toUpperCase().includes(code.replace(" ", ""))) {
      name = clean(name.replace(new RegExp(code, "i"), "").replace(/^[-–:|]+|[-–:|]+$/g, "")) || name;
    }
    const items = [];
    const seen = new Set();
    const kw = /\b(hw|homework|assignment|quiz|exam|midterm|mid-term|final|project|paper|essay|lab|report|draft|presentation|discussion|reading|problem\s*set|pset|due)\b/i;
    lines.forEach((ln) => {
      if (ln.length < 5 || ln.length > 220 || !kw.test(ln)) return;
      const { iso, matched } = parseDate(ln, yr, term, startDate);
      if (!iso && !/\b(midterm|final exam|final project|term paper|lab\s*\d+|hw\s*\d+|quiz\s*\d+)\b/i.test(ln)) return;
      let title = matched ? ln.replace(matched, " ") : ln;
      title = clean(title.replace(/^[\s•\-*·]+/, "").replace(/^\s*[:\-–|/,\.]+|\s*[:\-–|/,\.]+$/g, "")).slice(0, 150);
      if (title.length < 3) return;
      const k = `${title.toLowerCase()}|${iso || ""}`;
      if (seen.has(k)) return;
      seen.add(k);
      const wt = extractWeight(ln);
      const atype = classifyType(title);
      items.push({
        title, assignment_type: atype, priority: classifyPriority(atype, wt, title),
        due_date: iso, due_time: extractTime(ln), weight_pct: wt, est_minutes: atype === "exam" ? 90 : 45,
      });
    });
    return {
      course: { code, name, credits: 3 },
      items: items.slice(0, 120),
      grade_weights: [],
      warnings: items.length ? [] : ["No dated assignments auto-detected — add rows manually or paste the schedule table."],
    };
  }

  global.LifeLedgerSyllabusParser = {
    parseSyllabus,
    parseICS,
    classifyType,
    DEFAULT_TERM_START_MMDD,
  };
})(window);
