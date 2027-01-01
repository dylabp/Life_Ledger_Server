/* LifeLedger Mobile PWA — Client-Side Phone Importers (v3.0.0)
 *
 * 100% browser-local parsing from iPhone Files / Share / Downloads.
 * Plaintext CSV / GPX / TCX / JSON files NEVER touch the sync server —
 * parsed rows are merged into the local snapshot, encrypted with AES-256-GCM,
 * and synced as opaque ciphertext only.
 */
(function (root) {
  "use strict";

  const METERS_TO_MILES = 0.000621371192;
  const METERS_TO_FEET = 3.2808399;

  /* ---------- Shared CSV / Date / Number Helpers ---------- */

  function parseCsv(rawText) {
    const text = String(rawText || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else { inQuotes = false; }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ",") { row.push(field); field = ""; }
        else if (ch === "\n") {
          row.push(field);
          if (row.some((c) => c.trim() !== "")) rows.push(row);
          row = []; field = "";
        } else {
          field += ch;
        }
      }
    }
    row.push(field);
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    return rows;
  }

  function normKey(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  function normSpace(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function cleanNum(val) {
    let s = String(val == null ? "" : val).trim();
    if (!s) return 0;
    s = s.replace(/[$,\s]/g, "").replace(/mi|hrs|hr/gi, "");
    if (s.startsWith("(") && s.endsWith(")")) s = "-" + s.slice(1, -1);
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  function parseDateISO(raw) {
    const s = String(raw || "").trim().split(/[T\s]+/)[0];
    if (!s) return "";
    let m;
    if ((m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s))) {
      return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    }
    if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s))) {
      return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    }
    if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2})$/.exec(s))) {
      const yr = Number(m[3]) >= 70 ? "19" + m[3] : "20" + m[3];
      return `${yr}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    }
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
    return "";
  }

  function weekBoundsISO(dateStr) {
    const d = new Date(dateStr + "T12:00:00");
    const day = d.getDay(); // 0=Sun..6=Sat
    const diff = day === 0 ? -6 : 1 - day; // Monday start
    const mon = new Date(d.getTime() + diff * 86400000);
    const sun = new Date(mon.getTime() + 6 * 86400000);
    const fmt = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    return { week_start: fmt(mon), week_end: fmt(sun) };
  }

  function findCol(headers, candidates, exclude) {
    const exc = exclude || new Set();
    const low = headers.map(normSpace);
    for (const c of candidates) {
      const cn = normSpace(c);
      for (let i = 0; i < low.length; i++) {
        if (!exc.has(i) && low[i] === cn) return i;
      }
    }
    for (const c of candidates) {
      const cn = normSpace(c);
      for (let i = 0; i < low.length; i++) {
        if (!exc.has(i) && low[i].includes(cn)) return i;
      }
    }
    return -1;
  }

  function simpleHash(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c; h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + i; h2 = Math.imul(h2, 0x85ebca6b);
    }
    return ((h1 >>> 0).toString(16).padStart(8, "0")) + ((h2 >>> 0).toString(16).padStart(8, "0"));
  }

  /* ---------- 1. Bank / BHFCU CSV Importer ---------- */

  function cleanMerchantName(raw) {
    let s = String(raw || "").trim();
    if (!s) return "Transaction";
    // Remove leading BHFCU/bank numeric & POS prefixes
    s = s.replace(/^\d{3,8}\s*[-:]\s*/g, "");
    s = s.replace(/^(POS\s+(DEBIT|PURCHASE|RETURN)|DEBIT\s+CARD\s+PURCHASE|DBT\s+CRD|CHECKCARD|ACH\s+(DEBIT|CREDIT|WITHDRAWAL|DEPOSIT)|RECURRING\s+DEBIT|EXT\s+TRANSFER|ONLINE\s+TRANSFER)\s*[-*:]?\s*/i, "");
    s = s.replace(/^(SQ|TST|PP|PAYPAL|SP|AMZN|POS)\s*\*\s*/i, "");
    // Strip trailing card numbers, store refs, phone numbers, state/zip blobs
    s = s.replace(/\s+#?\d{4,}\b/g, "");
    s = s.replace(/\s+\d{2}\/\d{2}(\/\d{2,4})?\b.*$/g, "");
    s = s.replace(/\s+\d{3}[-\s.]?\d{3}[-\s.]?\d{4}\b.*$/g, "");
    s = s.replace(/[-_]+/g, " ");
    s = s.replace(/\s{2,}/g, " ").trim();
    if (!s) return String(raw).trim().slice(0, 48);
    // Title-case if mostly uppercase
    if (s === s.toUpperCase() && s.length > 3) {
      s = s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
    }
    return s.slice(0, 64);
  }

  function detectBankHeaderRow(allRows, maxScan = 25) {
    const kws = ["date", "post", "trans", "amount", "debit", "credit", "withdraw", "deposit", "desc", "merchant", "memo", "payee", "balance", "category", "check", "name"];
    let bestIdx = 0;
    let bestScore = -1;
    const lim = Math.min(maxScan, allRows.length);
    for (let i = 0; i < lim; i++) {
      const r = allRows[i];
      const nonEmpty = r.map((c) => normSpace(c)).filter(Boolean);
      if (nonEmpty.length < 2) continue;
      let score = 0;
      for (const c of nonEmpty) {
        if (kws.some((k) => c.includes(k))) score += 2;
        if (["date", "amount", "description", "memo", "debit", "credit", "merchant", "balance", "transaction date", "post date"].includes(c)) score += 3;
      }
      // Penalize rows that look like numbers/dates
      if (nonEmpty.some((c) => /^\d{4} \d{2} \d{2}$/.test(c))) score -= 2;
      if (score > bestScore) { bestScore = score; bestIdx = i; }
    }
    return bestIdx;
  }

  function autoCategorize(merchant, rawDesc, txType, rules) {
    if (txType === "income") return "Income";
    if (txType === "transfer") return "Transfer";
    const M = (typeof window !== "undefined" && window.LLCategoryMatcher) || (typeof globalThis !== "undefined" && globalThis.LLCategoryMatcher);
    if (M && rules && rules.length) {
      const hit = M.matchRulesForTx({ merchant, description: rawDesc, type: txType }, rules);
      if (hit && hit.category) return hit.category;
    }
    const hay = `${merchant} ${rawDesc}`.toLowerCase();
    for (const rl of (rules || [])) {
      const pat = String(rl.pattern || rl.keyword || rl.match_text || "").trim().toLowerCase();
      const cat = String(rl.category || rl.target_category || "").trim();
      if (!pat || !cat) continue;
      if (hay.includes(pat)) return cat;
    }
    if (/walmart|safeway|hy-vee|kroger|aldi|costco|target|grocery|market/.test(hay)) return "Groceries";
    if (/mcdonald|burger|wendy|taco|pizza|chipotle|starbucks|coffee|diner|grill|cafe|doordash|ubereats|grubhub/.test(hay)) return "Dining & Fast Food";
    if (/shell|conoco|exxon|chevron|sinclair|bp\b|maverik|casey|fuel|gas\b/.test(hay)) return "Gas & Fuel";
    if (/netflix|spotify|hulu|disney|apple\.com|icloud|google|youtube|prime|verizon|t-mobile|at&t|patreon/.test(hay)) return "Phone & Subscriptions";
    if (/rent|lease|apartment|mortgage/.test(hay)) return "Rent & Housing";
    if (/electric|water|power|utility|comcast|xfinity|midco|internet/.test(hay)) return "Utilities & Internet";
    if (/cvs|walgreens|clinic|hospital|dental|pharmacy|doctor|medical/.test(hay)) return "Health & Medical";
    if (/autozone|o'reilly|jiffy|oil change|tire|mechanic|car wash/.test(hay)) return "Auto & Maintenance";
    if (/udisc|innova|discraft|dynamic disc|infinite disc/.test(hay)) return "Hobbies & Disc Golf";
    if (/amazon|ebay|best buy|etsy|nike/.test(hay)) return "Shopping";
    if (/pearson|bookstore|tuition|university|college|school/.test(hay)) return "School & Books";
    return "Other";
  }

  function parseBankCsv(rawText, opts = {}) {
    const allRows = parseCsv(rawText);
    if (allRows.length < 2) throw new Error("CSV needs a header row and at least one transaction row.");
    const hIdx = detectBankHeaderRow(allRows);
    const headers = allRows[hIdx].map((c) => String(c || "").trim());
    const used = new Set();
    const dateCol = findCol(headers, ["posting date", "post date", "transaction date", "trans date", "date"], used);
    if (dateCol >= 0) used.add(dateCol);
    const descCol = findCol(headers, ["description", "merchant", "payee", "name", "memo", "details", "extended description"], used);
    if (descCol >= 0) used.add(descCol);
    const memoCol = findCol(headers, ["memo", "note", "notes", "extended description"], used);
    const amtCol = findCol(headers, ["amount", "amt", "total", "transaction amount"], used);
    const debitCol = amtCol < 0 ? findCol(headers, ["debit", "withdrawal", "withdrawals", "amount debit", "outflow"], used) : -1;
    const creditCol = amtCol < 0 ? findCol(headers, ["credit", "deposit", "deposits", "amount credit", "inflow"], used) : -1;
    const catCol = findCol(headers, ["category", "type"], used);
    // Apple Card's export is positive for charges and negative for payments: the opposite of our convention (shared rules in LL_STMTREC).
    const REC = typeof window !== "undefined" ? window.LL_STMTREC : null;
    const profile = REC ? REC.detectProfile(headers) : "";
    const merchCol = profile ? headers.findIndex((h) => normSpace(h) === "merchant") : -1;
    const typeCol = profile ? headers.findIndex((h) => normSpace(h) === "type") : -1;

    if (dateCol < 0 || descCol < 0 || (amtCol < 0 && debitCol < 0 && creditCol < 0)) {
      throw new Error(`Could not auto-detect Date/Description/Amount columns. Found headers: ${headers.slice(0, 6).join(", ")}`);
    }

    const accountId = opts.accountId ? Number(opts.accountId) : null;
    const invertSign = Boolean(opts.invertSign);
    const existingHashes = opts.existingHashes || new Set();
    const rules = opts.rules || [];
    const txns = [];
    let dupCount = 0;

    for (let i = hIdx + 1; i < allRows.length; i++) {
      const r = allRows[i];
      const dtIso = parseDateISO(r[dateCol]);
      if (!dtIso) continue;
      const rawDesc = String(r[descCol] || "").trim();
      const memo = memoCol >= 0 ? String(r[memoCol] || "").trim() : "";
      const fullDesc = memo && memo !== rawDesc ? `${rawDesc} ${memo}`.trim() : rawDesc;
      if (!fullDesc) continue;

      let signedAmt = 0;
      if (amtCol >= 0) {
        signedAmt = cleanNum(r[amtCol]);
        if (invertSign) signedAmt = -signedAmt;
      } else {
        const deb = debitCol >= 0 ? Math.abs(cleanNum(r[debitCol])) : 0;
        const cred = creditCol >= 0 ? Math.abs(cleanNum(r[creditCol])) : 0;
        signedAmt = cred - deb;
      }
      let typeHint = "";
      if (profile === "apple_card") {
        typeHint = REC.appleCardTypeHint(typeCol >= 0 ? r[typeCol] : "", signedAmt);
        signedAmt = -signedAmt;
      }
      if (Math.abs(signedAmt) < 0.001) continue;

      const apMerchant = profile && merchCol >= 0 ? String(r[merchCol] || "").trim() : "";
      const merchant = apMerchant || cleanMerchantName(rawDesc);
      const isTransfer = /\b(transfer|xfer|from sav|to sav|from chk|to chk|online transfer|payment thank you)\b/i.test(fullDesc);
      const type = isTransfer ? "transfer" : typeHint === "refund" ? "refund" : signedAmt >= 0 ? "income" : "expense";
      const amt = Math.round(Math.abs(signedAmt) * 100) / 100;
      const csvCat = catCol >= 0 ? String(r[catCol] || "").trim() : "";
      const category = (csvCat && csvCat.toLowerCase() !== "debit" && csvCat.toLowerCase() !== "credit")
        ? csvCat
        : autoCategorize(merchant, fullDesc, type, rules);
      const hash = simpleHash(`${dtIso}|${amt.toFixed(2)}|${fullDesc.toLowerCase()}|${accountId || 0}`);
      const isDup = existingHashes.has(hash);
      if (isDup) dupCount++;

      txns.push({
        date: dtIso,
        account_id: accountId,
        description: fullDesc.slice(0, 200),
        merchant,
        category,
        type,
        amount: amt,
        signed_amount: type === "income" || type === "refund" ? amt : -amt,
        source: "mobile_csv",
        import_hash: hash,
        notes: rawDesc !== merchant ? `Raw: ${rawDesc}` : "",
        is_demo: 0,
        is_dup: isDup,
      });
    }

    return {
      format: hIdx > 0 ? `Bank / BHFCU CSV (skipped ${hIdx} metadata row${hIdx === 1 ? "" : "s"})` : "Bank CSV",
      header_row: hIdx + 1,
      headers,
      rows: txns,
      profile,
      dup_count: dupCount,
      new_count: txns.length - dupCount,
    };
  }

  /* ---------- 2. UDisc CSV Importer ---------- */

  function detectTeamMembers(playerName) {
    const raw = String(playerName || "").trim();
    if (!raw) return { members: [], is_cali: false };
    const caliRe = /\(\s*cali(?:fornia)?\s*\)|\bcali(?:fornia)?\b/i;
    const isCali = caliRe.test(raw);
    let cleaned = raw.replace(caliRe, "").replace(/^[\s\-·,]+|[\s\-·,]+$/g, "");
    const splitRe = /\s*\+\s*|\s+&\s+|\s+\/\s+/;
    if (cleaned.includes(":") && splitRe.test(cleaned.split(":", 2)[1] || "")) {
      cleaned = cleaned.split(":").slice(1).join(":").trim();
    }
    if (!splitRe.test(cleaned)) return { members: isCali && cleaned ? [cleaned] : [], is_cali: isCali };
    const bad = new Set(["n/a", "na", "tbd", "none", "?", "-"]);
    const parts = cleaned.split(splitRe).map((x) => x.trim()).filter((x) => x && x.length >= 2 && !bad.has(x.toLowerCase()));
    return { members: parts.length >= 2 ? parts : [], is_cali: isCali };
  }

  function detectRoundFormat(notes = "", layout = "", hasTeam = false) {
    const blob = `${layout || ""} ${notes || ""}`;
    if (/\balternate[\s-]*shot\b|\balt[\s-]*shot\b/i.test(blob)) return { round_format: "alternate", is_scramble: 1 };
    if (/\bworst[\s-]*shot\b/i.test(blob)) return { round_format: "worst_shot", is_scramble: 1 };
    if (/\bbest[\s-]*score\b/i.test(blob)) return { round_format: "best_score", is_scramble: 1 };
    if (hasTeam || /\b(scramble|doubles|best[\s-]*shot|triples)\b/i.test(blob)) return { round_format: "scramble", is_scramble: 1 };
    return { round_format: "singles", is_scramble: 0 };
  }

  function parseUdiscCsv(rawText, existingRoundKeys = new Set()) {
    const allRows = parseCsv(rawText);
    if (allRows.length < 2) throw new Error("UDisc CSV needs a header row and at least one scorecard row.");
    const headers = allRows[0].map((h) => String(h || "").trim());
    const normMap = {};
    headers.forEach((h, i) => { normMap[normKey(h)] = i; });

    const holeCols = [];
    headers.forEach((h, i) => {
      const m = /^hole\s*(\d+)$/i.exec(h);
      if (m) holeCols.push({ num: Number(m[1]), idx: i });
    });
    holeCols.sort((a, b) => a.num - b.num);
    if (!holeCols.length && normMap.total === undefined) {
      throw new Error("This doesn't look like a UDisc CSV (missing Hole columns / Total).");
    }

    const pick = (r, ...aliases) => {
      for (const a of aliases) {
        const idx = normMap[a];
        if (idx !== undefined && r[idx] != null) return String(r[idx]).trim();
      }
      return "";
    };
    const parseIntOrNull = (s) => {
      const v = String(s == null ? "" : s).trim();
      if (!v || /^(—|-|n\/a|dnf|none)$/i.test(v)) return null;
      const n = Math.round(Number(v));
      return Number.isFinite(n) ? n : null;
    };

    const groups = new Map();
    const playersSet = new Set();

    for (let i = 1; i < allRows.length; i++) {
      const r = allRows[i];
      const pname = pick(r, "playername", "player", "name");
      const course = pick(r, "coursename", "course") || "Unknown Course";
      const layout = pick(r, "layoutname", "layout") || "Main";
      const rawDate = pick(r, "startdate", "date", "enddate", "playedon");
      const rdate = parseDateISO(rawDate) || new Date().toISOString().slice(0, 10);
      const stamp = rawDate.trim().length >= 13 ? rawDate.trim().slice(0, 16) : rdate;
      const key = `${course}|${layout}|${stamp}`;
      if (!groups.has(key)) {
        groups.set(key, { course_name: course, layout, date: rdate, par_row: null, players: [], comments: [] });
      }
      const grp = groups.get(key);
      const holes = holeCols.map((hc) => parseIntOrNull(r[hc.idx]));
      const total = parseIntOrNull(pick(r, "total", "score", "totalscore"));
      const plusMinus = parseIntOrNull(pick(r, "plusminus", "pm", "topar", "rel"));
      const comment = pick(r, "comments", "notes", "comment");
      if (comment && !grp.comments.includes(comment)) grp.comments.push(comment);

      if (["par", "course par", "layout par"].includes(pname.toLowerCase())) {
        grp.par_row = holes;
      } else if (pname) {
        playersSet.add(pname);
        grp.players.push({ player_name: pname, total_score: total, plus_minus: plusMinus, holes });
      }
    }

    const rounds = [];
    for (const grp of groups.values()) {
      const hLen = holeCols.length || (grp.par_row ? grp.par_row.length : 18);
      const parList = [];
      for (let i = 0; i < hLen; i++) {
        const pv = grp.par_row && grp.par_row[i] != null && grp.par_row[i] > 0 ? grp.par_row[i] : 3;
        parList.push(pv);
      }
      let activeMax = 0;
      grp.players.forEach((p) => p.holes.forEach((v, idx) => { if (v != null && v > 0) activeMax = Math.max(activeMax, idx + 1); }));
      if (grp.par_row) grp.par_row.forEach((v, idx) => { if (v != null && v > 0) activeMax = Math.max(activeMax, idx + 1); });
      const holeCount = activeMax > 0 ? activeMax : hLen;
      const finalPars = Array.from({ length: holeCount }, (_, i) => parList[i] || 3);
      let cpar = finalPars.reduce((a, b) => a + b, 0);
      const playedIdxUnion = new Set();
      const scores = grp.players.map((p) => {
        // Preserve exact hole index alignment! Never collapse null/0 placeholders onto wrong pars.
        const aligned = Array.from({ length: holeCount }, (_, i) => (p.holes[i] != null && p.holes[i] > 0 ? p.holes[i] : 0));
        const pairs = [];
        aligned.forEach((v, idx) => { if (v > 0) { pairs.push([idx, v]); playedIdxUnion.add(idx); } });
        const hsSum = pairs.reduce((a, [, v]) => a + v, 0);
        const tot = pairs.length ? (pairs.length < holeCount || p.total_score == null || p.total_score === 0 ? hsSum : p.total_score) : (p.total_score != null ? p.total_score : cpar);
        let aces = 0, birdies = 0, pars = 0, bogeys = 0;
        pairs.forEach(([idx, sc]) => {
          const par = finalPars[idx] || 3;
          if (sc === 1) aces++;
          else if (sc < par) birdies++;
          else if (sc === par) pars++;
          else bogeys++;
        });
        if (!pairs.length && p.plus_minus != null && tot > 0) {
          const imp = tot - p.plus_minus;
          if (imp >= 9 && imp <= 200) cpar = imp;
        }
        const lastIdx = pairs.length ? pairs[pairs.length - 1][0] : -1;
        const det = detectTeamMembers(p.player_name);
        const isTeam = det.members.length >= 2;
        return {
          player_name: p.player_name,
          is_team: isTeam ? 1 : 0,
          is_cali: det.is_cali ? 1 : 0,
          team_members: det.members,
          team_members_json: JSON.stringify(det.members),
          total_score: tot,
          hole_scores: lastIdx >= 0 ? aligned.slice(0, lastIdx + 1).join(",") : "",
          aces, birdies, pars, bogeys,
          ob_strokes: 0,
        };
      });
      if (!scores.length) continue;
      let effHoles = finalPars.length;
      let effPar = cpar;
      let effParsOut = finalPars;
      if (playedIdxUnion.size > 0 && playedIdxUnion.size < finalPars.length) {
        const sortedIdx = Array.from(playedIdxUnion).sort((a, b) => a - b);
        effHoles = sortedIdx.length;
        effPar = sortedIdx.reduce((a, i) => a + (finalPars[i] || 3), 0);
        effParsOut = Array.from({ length: Math.max(...sortedIdx) + 1 }, (_, i) => finalPars[i] || 3);
      }
      const firstTot = scores[0].total_score;
      const dupKey = `${grp.date}|${grp.course_name.toLowerCase()}|${grp.layout.toLowerCase()}|${firstTot}`;
      const notesOut = grp.comments.join(" | ") || "Imported from UDisc CSV (iPhone)";
      const hasTeam = scores.some((s) => s.is_team || s.is_cali);
      const fmtInfo = detectRoundFormat(notesOut, grp.layout, hasTeam);
      const teamMeta = {
        teams: scores.filter((s) => s.is_team || s.is_cali).map((s) => ({
          name: s.player_name,
          members: s.team_members || [],
          is_cali: Boolean(s.is_cali),
          is_my_team: false,
        })),
        holes: {},
      };
      rounds.push({
        date: grp.date,
        course_name: grp.course_name,
        layout: grp.layout,
        holes_count: effHoles,
        course_par: effPar,
        hole_pars: effParsOut.join(","),
        round_format: fmtInfo.round_format,
        is_scramble: fmtInfo.is_scramble,
        team_stats_json: JSON.stringify(teamMeta),
        notes: notesOut,
        scores,
        is_dup: existingRoundKeys.has(dupKey),
      });
    }

    return {
      format: "UDisc CSV",
      players: Array.from(playersSet),
      rounds,
      dup_count: rounds.filter((r) => r.is_dup).length,
      new_count: rounds.filter((r) => !r.is_dup).length,
    };
  }

  /* ---------- 3. Stride Mileage / Spark Earnings CSV Importer ---------- */

  function parseStrideOrSparkCsv(rawText, filterPurpose = "all") {
    const allRows = parseCsv(rawText);
    if (allRows.length < 2) throw new Error("CSV needs a header row and at least one data row.");
    const kws = ["date", "day", "week", "miles", "mileage", "distance", "purpose", "deduction", "amount", "income", "earnings", "base", "tips", "tip", "incentive", "hours", "trips", "gas", "expense", "category", "drive"];
    let hIdx = 0, bestScore = -1;
    for (let i = 0; i < Math.min(20, allRows.length); i++) {
      const joined = allRows[i].map(normSpace).filter(Boolean);
      if (joined.length < 2) continue;
      let sc = 0;
      joined.forEach((c) => {
        if (kws.some((k) => c.includes(k))) sc += 2;
        if (["date", "miles", "mileage", "distance", "tips", "base pay", "deduction", "purpose"].includes(c)) sc += 3;
      });
      if (sc > bestScore) { bestScore = sc; hIdx = i; }
    }
    const headers = allRows[hIdx].map((c) => String(c || "").trim());
    const low = headers.map(normSpace);
    const hasAny = (...ws) => low.some((h) => ws.some((w) => h.includes(w)));
    const fmt = hasAny("miles", "mileage", "distance") && (hasAny("deduction", "purpose", "start location", "end location", "start time") || !hasAny("base", "tips", "gross"))
      ? "Stride Mileage Tracker CSV"
      : hasAny("base pay", "tips", "incentive", "spark", "gross")
      ? "Spark / Gig Earnings CSV"
      : "Generic Gig CSV";

    const used = new Set();
    const dCol = findCol(headers, ["week start", "date", "day", "week", "start date"], used);
    if (dCol >= 0) used.add(dCol);
    const miCol = findCol(headers, ["miles", "mileage", "distance", "total miles"], used);
    const purpCol = findCol(headers, ["purpose", "drive type", "category", "type"], used);
    const baseCol = findCol(headers, ["base pay", "base", "earnings", "income", "gross", "pay"], used);
    const tipCol = findCol(headers, ["tips", "tip"], used);
    const incCol = findCol(headers, ["incentives", "incentive", "bonus", "promo"], used);
    const hrCol = findCol(headers, ["hours worked", "hours", "duration"], used);
    const trCol = findCol(headers, ["trips", "trips count", "deliveries", "orders"], used);
    const gasCol = findCol(headers, ["gas", "fuel", "gas expense"], used);
    const noteCol = findCol(headers, ["notes", "note", "memo", "description"], used);

    if (dCol < 0) throw new Error("Could not find a Date column in this Stride/Spark CSV.");

    const buckets = new Map();
    let totalRows = 0, skippedPersonal = 0;

    for (let i = hIdx + 1; i < allRows.length; i++) {
      const r = allRows[i];
      const dtIso = parseDateISO(r[dCol]);
      if (!dtIso) continue;
      const purpose = purpCol >= 0 ? String(r[purpCol] || "").trim().toLowerCase() : "";
      if (filterPurpose === "business" && purpose && /personal|commute|medical|charity/.test(purpose)) {
        skippedPersonal++;
        continue;
      }
      totalRows++;
      const wb = weekBoundsISO(dtIso);
      if (!buckets.has(wb.week_start)) {
        buckets.set(wb.week_start, {
          week_start: wb.week_start,
          week_end: wb.week_end,
          mileage: 0, base_pay: 0, tips: 0, incentives: 0,
          hours_worked: 0, trips_count: 0, gas_expense: 0, other_expenses: 0,
          notes: [],
        });
      }
      const b = buckets.get(wb.week_start);
      if (miCol >= 0) b.mileage += Math.max(0, cleanNum(r[miCol]));
      if (baseCol >= 0) b.base_pay += Math.max(0, cleanNum(r[baseCol]));
      if (tipCol >= 0) b.tips += Math.max(0, cleanNum(r[tipCol]));
      if (incCol >= 0) b.incentives += Math.max(0, cleanNum(r[incCol]));
      if (hrCol >= 0) b.hours_worked += Math.max(0, cleanNum(r[hrCol]));
      if (trCol >= 0) b.trips_count += Math.max(0, Math.round(cleanNum(r[trCol])));
      else if (miCol >= 0 && cleanNum(r[miCol]) > 0) b.trips_count += 1;
      if (gasCol >= 0) b.gas_expense += Math.max(0, cleanNum(r[gasCol]));
      if (noteCol >= 0 && r[noteCol]) {
        const nt = String(r[noteCol]).trim();
        if (nt && b.notes.length < 3 && !b.notes.includes(nt)) b.notes.push(nt);
      }
    }

    const weeks = Array.from(buckets.values())
      .map((w) => ({
        ...w,
        mileage: Math.round(w.mileage * 100) / 100,
        base_pay: Math.round(w.base_pay * 100) / 100,
        tips: Math.round(w.tips * 100) / 100,
        incentives: Math.round(w.incentives * 100) / 100,
        hours_worked: Math.round(w.hours_worked * 100) / 100,
        gas_expense: Math.round(w.gas_expense * 100) / 100,
        notes: w.notes.join("; "),
      }))
      .sort((a, b) => b.week_start.localeCompare(a.week_start));

    const totalMiles = weeks.reduce((a, w) => a + w.mileage, 0);
    const totalPay = weeks.reduce((a, w) => a + w.base_pay + w.tips + w.incentives, 0);
    return { format: fmt, weeks, total_rows: totalRows, skipped_personal: skippedPersonal, total_miles: totalMiles, total_pay: totalPay };
  }

  /* ---------- 4. GPX / Garmin TCX Run Parser ---------- */

  function haversineM(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const p1 = (lat1 * Math.PI) / 180;
    const p2 = (lat2 * Math.PI) / 180;
    const dp = ((lat2 - lat1) * Math.PI) / 180;
    const dl = ((lon2 - lon1) * Math.PI) / 180;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  function childText(el, localName) {
    const all = el.getElementsByTagName("*");
    for (let i = 0; i < all.length; i++) {
      const ln = all[i].localName || all[i].tagName.split(":").pop();
      if (ln === localName && all[i].textContent) return all[i].textContent.trim();
    }
    return "";
  }

  function parseGpsRun(xmlText, filename, existingHashes = new Set()) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(xmlText || ""), "application/xml");
    if (doc.querySelector("parsererror")) throw new Error(`Invalid XML in ${filename}`);
    const isTcx = filename.toLowerCase().endsWith(".tcx") || doc.getElementsByTagName("Trackpoint").length > 0;
    const points = [];
    let title = filename.replace(/\.(gpx|tcx)$/i, "");
    let tcxCals = 0;

    if (isTcx) {
      const notesEl = doc.getElementsByTagName("Notes")[0];
      if (notesEl && notesEl.textContent.trim()) title = notesEl.textContent.trim();
      Array.from(doc.getElementsByTagName("Calories")).forEach((c) => { tcxCals += Number(c.textContent) || 0; });
      const tps = Array.from(doc.getElementsByTagName("Trackpoint"));
      for (const tp of tps) {
        const latS = childText(tp, "LatitudeDegrees");
        const lonS = childText(tp, "LongitudeDegrees");
        const eleS = childText(tp, "AltitudeMeters");
        const distS = childText(tp, "DistanceMeters");
        const timeS = childText(tp, "Time");
        const hrEl = tp.getElementsByTagName("HeartRateBpm")[0];
        const hrS = hrEl ? childText(hrEl, "Value") : "";
        const cadS = childText(tp, "RunCadence") || childText(tp, "Cadence");
        points.push({
          lat: latS ? Number(latS) : null,
          lon: lonS ? Number(lonS) : null,
          ele: eleS ? Number(eleS) : null,
          dist_m: distS ? Number(distS) : null,
          ts: timeS ? new Date(timeS) : null,
          hr: hrS ? Math.round(Number(hrS)) : null,
          cad: cadS ? Math.round(Number(cadS) * (Number(cadS) < 120 ? 2 : 1)) : null,
        });
      }
    } else {
      const trkName = doc.querySelector("trk > name");
      if (trkName && trkName.textContent.trim()) title = trkName.textContent.trim();
      const tps = Array.from(doc.getElementsByTagName("trkpt"));
      for (const tp of tps) {
        const lat = tp.getAttribute("lat");
        const lon = tp.getAttribute("lon");
        const eleS = childText(tp, "ele");
        const timeS = childText(tp, "time");
        const hrS = childText(tp, "hr");
        const cadS = childText(tp, "cad");
        points.push({
          lat: lat != null ? Number(lat) : null,
          lon: lon != null ? Number(lon) : null,
          ele: eleS ? Number(eleS) : null,
          dist_m: null,
          ts: timeS ? new Date(timeS) : null,
          hr: hrS ? Math.round(Number(hrS)) : null,
          cad: cadS ? Math.round(Number(cadS) * (Number(cadS) < 120 ? 2 : 1)) : null,
        });
      }
    }

    if (!points.length) throw new Error(`No GPS trackpoints found in ${filename}.`);
    let distM = 0, movingSec = 0, elapsedSec = 0, elevGainM = 0;
    const hrs = [], cads = [], splits = [];
    let nextMile = 1, splitStartSec = 0, splitStartEle = points[0].ele, splitHrs = [];
    const track = [[
      points[0].lat != null ? Number(points[0].lat.toFixed(6)) : null,
      points[0].lon != null ? Number(points[0].lon.toFixed(6)) : null,
      points[0].ele != null ? Number((points[0].ele * METERS_TO_FEET).toFixed(1)) : null,
      0, points[0].hr, null,
    ]];
    let prev = points[0];
    if (prev.hr) { hrs.push(prev.hr); splitHrs.push(prev.hr); }
    if (prev.cad) cads.push(prev.cad);

    for (let i = 1; i < points.length; i++) {
      const pt = points[i];
      let stepD = 0;
      if (prev.lat != null && prev.lon != null && pt.lat != null && pt.lon != null) {
        stepD = haversineM(prev.lat, prev.lon, pt.lat, pt.lon);
      } else if (pt.dist_m != null && prev.dist_m != null) {
        stepD = Math.max(0, pt.dist_m - prev.dist_m);
      }
      let stepT = 0;
      if (prev.ts && pt.ts && !Number.isNaN(prev.ts.getTime()) && !Number.isNaN(pt.ts.getTime())) {
        stepT = Math.max(0, (pt.ts.getTime() - prev.ts.getTime()) / 1000);
        elapsedSec += stepT;
      }
      if (stepT > 0) {
        const spd = stepD / stepT;
        if (spd >= 0.4 || stepT > 600) movingSec += Math.min(stepT, 600);
      }
      if (prev.ele != null && pt.ele != null) {
        const de = pt.ele - prev.ele;
        if (de > 0.8 && de < 200) elevGainM += de;
      }
      distM += stepD;
      if (pt.hr) { hrs.push(pt.hr); splitHrs.push(pt.hr); }
      if (pt.cad) cads.push(pt.cad);

      const curMi = distM * METERS_TO_MILES;
      if (curMi >= nextMile) {
        const sDur = Math.max(1, Math.round(movingSec - splitStartSec));
        splits.push({
          mile: nextMile,
          duration_sec: sDur,
          pace_sec_per_mi: sDur,
          elev_diff_ft: (pt.ele != null && splitStartEle != null) ? Math.round((pt.ele - splitStartEle) * METERS_TO_FEET) : 0,
          avg_hr: splitHrs.length ? Math.round(splitHrs.reduce((a, b) => a + b, 0) / splitHrs.length) : null,
        });
        nextMile++; splitStartSec = movingSec; splitStartEle = pt.ele; splitHrs = [];
      }
      track.push([
        pt.lat != null ? Number(pt.lat.toFixed(6)) : null,
        pt.lon != null ? Number(pt.lon.toFixed(6)) : null,
        pt.ele != null ? Number((pt.ele * METERS_TO_FEET).toFixed(1)) : null,
        Number(curMi.toFixed(3)),
        pt.hr,
        stepT > 0 && stepD > 0 ? Math.round(stepT / (stepD * METERS_TO_MILES)) : null,
      ]);
      prev = pt;
    }

    // Downsample track to keep encrypted snapshot lean on mobile
    const stride = Math.max(1, Math.ceil(track.length / 300));
    const sampled = track.filter((_, i) => i === 0 || i === track.length - 1 || i % stride === 0);
    const distMi = Math.round(distM * METERS_TO_MILES * 100) / 100;
    const durSec = Math.max(1, Math.round(movingSec || elapsedSec));
    const startTs = points.find((p) => p.ts && !Number.isNaN(p.ts.getTime()))?.ts;
    const dateIso = startTs
      ? `${startTs.getFullYear()}-${String(startTs.getMonth() + 1).padStart(2, "0")}-${String(startTs.getDate()).padStart(2, "0")}`
      : new Date().toISOString().slice(0, 10);
    const startTime = startTs ? `${String(startTs.getHours()).padStart(2, "0")}:${String(startTs.getMinutes()).padStart(2, "0")}` : "";
    const hash = simpleHash(`gps|${dateIso}|${startTime}|${distMi.toFixed(2)}|${Math.round(durSec / 10)}`);

    return {
      date: dateIso,
      start_time: startTime,
      title: title.slice(0, 80),
      run_type: "easy",
      distance_mi: distMi,
      duration_sec: durSec,
      duration_seconds: durSec,
      elapsed_sec: Math.round(elapsedSec || durSec),
      pace_sec_per_mi: distMi > 0 ? Math.round(durSec / distMi) : 0,
      elevation_gain_ft: Math.round(elevGainM * METERS_TO_FEET),
      avg_hr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null,
      max_hr: hrs.length ? Math.max(...hrs) : null,
      avg_cadence: cads.length ? Math.round(cads.reduce((a, b) => a + b, 0) / cads.length) : null,
      calories: tcxCals > 0 ? Math.round(tcxCals) : Math.round(distMi * 105),
      splits_json: JSON.stringify(splits),
      track_json: JSON.stringify(sampled),
      source: isTcx ? "tcx_import" : "gpx_import",
      import_hash: hash,
      notes: `Imported from ${filename} (iPhone)`,
      is_demo: 0,
      is_dup: existingHashes.has(hash),
      point_count: points.length,
    };
  }

  /* ---------- 5. LifeLedger JSON Backup Parser ---------- */

  function parseBackupJson(rawText) {
    let data;
    try { data = JSON.parse(String(rawText || "")); }
    catch { throw new Error("Selected file is not valid JSON."); }
    const tables = data && data.tables ? data.tables : (data && typeof data === "object" && !Array.isArray(data) ? data : null);
    if (!tables || typeof tables !== "object") {
      throw new Error("JSON does not look like a LifeLedger backup (missing tables object).");
    }
    const summary = Object.entries(tables)
      .filter(([, v]) => Array.isArray(v) && v.length > 0)
      .map(([k, v]) => ({ table: k, count: v.length }))
      .sort((a, b) => b.count - a.count);
    return {
      app: data.app || "LifeLedger",
      schema_version: data.schema_version || window.LL_SCHEMA_VERSION || 31,
      exported_at: data.exported_at || "",
      tables,
      summary,
      total_rows: summary.reduce((a, s) => a + s.count, 0),
    };
  }

  root.LifeLedgerMobileImporters = {
    parseCsv,
    cleanMerchantName,
    parseBankCsv,
    parseUdiscCsv,
    detectTeamMembers,
    detectRoundFormat,
    parseStrideOrSparkCsv,
    parseGpsRun,
    parseBackupJson,
  };
})(typeof window !== "undefined" ? window : globalThis);
