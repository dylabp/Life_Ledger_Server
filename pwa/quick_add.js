/* LifeLedger — quick add for the calendar (shared by desktop and the mobile PWA). Pure text parsing, no network.
 * window.LL_QUICKADD.parse("Dentist Tue 3pm", "2026-12-27") -> { ok, title, date: "YYYY-MM-DD"|null, time: "HH:MM"|"" }
 * Understands: today / tomorrow / tonight, weekday names (next one coming up), "in 3 days|weeks", 3/14, 3/14/27, 2026-03-14,
 * "Mar 14", "14 March", and times like 3pm, 3:30 pm, 15:30, noon. Anything it can't read leaves date null so the caller opens the full form. */
(function (root) {
  "use strict";
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const fromIso = (s) => new Date(s + "T00:00:00");
  const addDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return iso(d); };
  const WD = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
  const MON = { jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11 };
  const validDate = (y, m, d) => { const t = new Date(y, m, d); return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d; };

  function parse(input, todayIso) {
    let t = " " + String(input || "").trim() + " ";
    const today = todayIso || iso(new Date());
    const ty = Number(today.slice(0, 4));
    let date = null, time = "";
    const cut = (re) => { const m = t.match(re); if (m) t = t.replace(re, " "); return m; };

    // ---- time ----
    let m = cut(/\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=[\s,.!?]|$)/i);
    if (m) {
      let h = Number(m[1]) % 12; const mi = Number(m[2] || 0);
      if (/^p/i.test(m[3])) h += 12;
      if (Number(m[1]) >= 1 && Number(m[1]) <= 12 && mi < 60) time = String(h).padStart(2, "0") + ":" + String(mi).padStart(2, "0");
    } else if ((m = cut(/\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=[\s,.!?]|$)/))) {
      time = String(Number(m[1])).padStart(2, "0") + ":" + m[2];
    } else if ((m = cut(/\s(?:at\s+)?(noon|midday)(?=[\s,.!?]|$)/i))) {
      time = "12:00";
    }

    // ---- date ----
    const afterTime = t;
    if ((m = cut(/\s(?:on\s+)?(\d{4})-(\d{2})-(\d{2})(?=[\s,.!?]|$)/))) {
      if (validDate(+m[1], +m[2] - 1, +m[3])) date = `${m[1]}-${m[2]}-${m[3]}`;
    } else if ((m = cut(/\s(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=[\s,.!?]|$)/))) {
      let y = m[3] ? Number(m[3]) : ty; if (m[3] && m[3].length === 2) y += 2000;
      if (validDate(y, +m[1] - 1, +m[2])) {
        date = iso(new Date(y, +m[1] - 1, +m[2]));
        if (!m[3] && date < today) date = iso(new Date(y + 1, +m[1] - 1, +m[2]));
      }
    } else if ((m = cut(/\s(?:on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?=[\s,.!?]|$)/i))) {
      const mo = MON[m[1].toLowerCase()], d = +m[2]; let y = m[3] ? +m[3] : ty;
      if (validDate(y, mo, d)) { date = iso(new Date(y, mo, d)); if (!m[3] && date < today) date = iso(new Date(y + 1, mo, d)); }
    } else if ((m = cut(/\s(?:on\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?=[\s,.!?]|$)/i))) {
      const mo = MON[m[2].toLowerCase()], d = +m[1]; const y = ty;
      if (validDate(y, mo, d)) { date = iso(new Date(y, mo, d)); if (date < today) date = iso(new Date(y + 1, mo, d)); }
    } else if ((m = cut(/\s(?:in\s+)(\d{1,3})\s*(day|days|week|weeks)(?=[\s,.!?]|$)/i))) {
      date = addDays(today, Number(m[1]) * (/^w/i.test(m[2]) ? 7 : 1));
    } else if ((m = cut(/\s(today|tonight|tomorrow|tmrw|tmr)(?=[\s,.!?]|$)/i))) {
      const w = m[1].toLowerCase();
      date = w === "today" || w === "tonight" ? today : addDays(today, 1);
      if (w === "tonight" && !time) time = "19:00";
    } else if ((m = cut(/\s(?:on\s+|next\s+|this\s+)?(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)(?=[\s,.!?]|$)/i))) {
      const want = WD[m[1].toLowerCase()];
      if (want !== undefined) { const cur = fromIso(today).getDay(); let diff = (want - cur + 7) % 7; if (diff === 0) diff = 7; date = addDays(today, diff); }
    }
    if (!date) t = afterTime; // an unreadable date stays in the title
    if (!date && time) date = today;

    // ---- title ----
    let title = t.replace(/\s+/g, " ").trim().replace(/^(?:at|on|for)\s+/i, "").replace(/\s+(?:at|on|for|@)$/i, "").replace(/^[-–,:;]+|[-–,:;]+$/g, "").trim();
    if (title) title = title.charAt(0).toUpperCase() + title.slice(1);
    return { ok: Boolean(title && date), title, date, time };
  }

  // ---- reminders: "Call dentist fri 3pm !high #health" -> { title, date, time, priority, tags[] } ----
  const PRIO = [[/(^|\s)!(urgent|p1)(?=\s|$)/i, 4], [/(^|\s)!(high|p2)(?=\s|$)/i, 3], [/(^|\s)!(med|medium|p3)(?=\s|$)/i, 2], [/(^|\s)!(low|p4)(?=\s|$)/i, 1]];
  function parseReminder(input, todayIso) {
    let t = String(input || "").trim();
    let priority = 0;
    const tags = [];
    t = t.replace(/(^|\s)#([a-zA-Z0-9_-]+)/g, (_, sp, tag) => { const k = tag.toLowerCase(); if (!tags.includes(k)) tags.push(k); return sp; });
    for (const [re, v] of PRIO) { if (re.test(t)) { priority = Math.max(priority, v); t = t.replace(re, "$1"); } }
    const r = parse(t, todayIso);
    return { title: r.title || t.replace(/\s+/g, " ").trim(), date: r.date || "", time: r.time || "", priority, tags };
  }
  // Choices for a date menu: [{ id, label, date }]
  function relDates(todayIso) {
    const today = todayIso || iso(new Date());
    const dow = fromIso(today).getDay();
    const toSat = (6 - dow + 7) % 7 || 7;
    const toMon = (1 - dow + 7) % 7 || 7;
    return [
      { id: "today", label: "Today", date: today },
      { id: "tomorrow", label: "Tomorrow", date: addDays(today, 1) },
      { id: "weekend", label: "This weekend", date: dow === 6 || dow === 0 ? today : addDays(today, toSat) },
      { id: "nextweek", label: "Next week", date: addDays(today, toMon) },
    ];
  }
  // Per-reminder alert. offset: "" (normal behaviour) | none | at | 15m | 1h | 1d.
  // Returns { date: "YYYY-MM-DD", time: "HH:MM" } (local), or null when the normal behaviour / no alert applies.
  // A reminder without a time alerts at 09:00 (the "1d" choice: 09:00 the day before).
  function alertAt(dueDate, dueTime, offset) {
    const off = String(offset || "");
    if (!dueDate || !off || off === "none") return null;
    const d = String(dueDate).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    const tm = /^\d{1,2}:\d{2}/.test(String(dueTime || "")) ? String(dueTime).slice(0, 5).padStart(5, "0") : "09:00";
    const base = new Date(d + "T" + tm + ":00");
    if (isNaN(base)) return null;
    if (off === "15m") base.setMinutes(base.getMinutes() - 15);
    else if (off === "1h") base.setHours(base.getHours() - 1);
    else if (off === "1d") base.setDate(base.getDate() - 1);
    else if (off !== "at") return null;
    return { date: iso(base), time: String(base.getHours()).padStart(2, "0") + ":" + String(base.getMinutes()).padStart(2, "0") };
  }
  root.LL_QUICKADD = { parse, parseReminder, relDates, alertAt };
})(typeof window !== "undefined" ? window : globalThis);
