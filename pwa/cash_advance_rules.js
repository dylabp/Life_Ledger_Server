/* LifeLedger — cash-advance detection rules (a pure port of backend/cash_advance.py: detect_cash_advances).
 *
 * window.LL_CASHADV.detect(txns, accounts, opts) returns findings: card advances (paired transfer, "CASH ADVANCE" text, ATM cash),
 * their fees / interest, and advances from apps (EarnIn, Dave, ...) with their repayments. Nothing is changed here; each finding's
 * `changes` ({id: {category, type, is_transfer, to_account_id}}) and `create` say what applying it would do. No DOM, no storage.
 *
 * KEEP IN STEP with backend/cash_advance.py (tests/test_cash_advance.py runs the same fixtures through both).
 * Changing a rule, a window or a regex here means changing it there.
 */
(function (root) {
  "use strict";
  const CASH_CAT = "Cash Advance";
  const FEE_CAT = "Cash Advance Fees & Interest";
  const LOOKBACK_DAYS = 365, APP_REPAY_DAYS = 45, FEE_WINDOW_BEFORE = 1, FEE_WINDOW_AFTER = 3, FEE_FLAT_CAP = 15.0, FEE_PCT_CAP = 0.10, ORPHAN_MIN_AMOUNT = 20.0;
  const CARD = new Set(["credit_card"]);
  const CASH = new Set(["checking", "savings", "cash", "deposit"]);
  const INFLOW = new Set(["income", "deposit", "refund"]);
  const OUTFLOW = new Set(["expense", "payment"]);
  const GENERIC = new Set(["", "other", "uncategorized", "none", "general", "misc", "miscellaneous", "income", "transfer", "credit card payment", "debt & loan payment", "bank fees & interest"]);
  const FEE_RE = /\bcash\s*adv(?:ance)?\b[\s.\-:*]*(?:fee|fees|chg|charge|interest|int|finance)\b|\badvance\s*fee\b/i;
  const STRONG_RE = /\bcash\s*adv(?:ance)?\b|\bconvenience\s*che(?:ck|que)s?\b|\bcash\s*disbursement\b/i;
  const EXCL_RE = /\badvance\s*auto\b|\bbalance\s*transfer\b|\bcash\s*back\b|\bcashback\b/i;
  const ATM_WORD_RE = /\batm\b/i, ATM_CTX_RE = /withdraw|\bw\/?d\b|\bcash\b/i, ATM_FEE_RE = /\bfee\b|\bsurcharge\b/i, CASH_WITHDRAWAL_RE = /\bcash\s*withdrawal\b/i;
  const PAIR_HINT_RE = /transfer|xfer|advance|\bfrom\s+(?:loan|card|credit|visa|mastercard|mc|amex|discover)|loan|\bshare\b|home\s*banking/i;
  const APP_PATTERNS = [
    ["earnin", /\bearnin\b/i], ["brigit", /\bbrigit\b/i], ["moneylion", /\bmoney\s*lion\b/i], ["klover", /\bklover\b/i],
    ["cleo", /\bcleo\s*(?:ai\s*)?(?:advance|cash)\b/i], ["floatme", /\bfloat\s*me\b/i], ["dave", /\bdave\s*(?:inc|\.com|extra\s*cash|advance)/i],
    ["albert", /\balbert\s*(?:instant|advance)/i], ["empower", /\bempower\s*(?:advance|cash)\b/i], ["varo", /\bvaro\s*advance\b/i],
  ];
  const DAY = 86400000;
  const r2 = (x) => Math.round(x * 100) / 100;
  const parseDay = (raw) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw || "").trim());
    if (!m) return null;
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return Number.isNaN(ms) ? null : Math.round(ms / DAY);
  };
  const isoOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);
  const appOf = (text) => { for (const [n, rx] of APP_PATTERNS) if (rx.test(text)) return n; return null; };
  const isAtm = (text) => { if (ATM_FEE_RE.test(text)) return false; return (ATM_WORD_RE.test(text) && ATM_CTX_RE.test(text)) || CASH_WITHDRAWAL_RE.test(text); };
  const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const parseKeywords = (raw) => {
    const out = [];
    String(raw || "").split(/[,;\n]/).forEach((p) => { const k = p.trim().toLowerCase().split(/\s+/).join(" "); if (k.length >= 3 && !out.includes(k)) out.push(k); });
    return out.slice(0, 30);
  };

  function detect(txns, accounts, opts) {
    opts = opts || {};
    const todayDay = opts.today != null ? opts.today : (() => { const n = new Date(); return Math.round(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / DAY); })();
    const cutoff = todayDay - (opts.lookbackDays != null ? opts.lookbackDays : LOOKBACK_DAYS);
    const kws = (opts.keywords || []).filter(Boolean).map((k) => String(k).toLowerCase());
    const dis = new Set(opts.dismissed || []);
    const isLocked = typeof opts.isLocked === "function" ? opts.isLocked : null;
    const accType = {}, accName = {};
    (accounts || []).forEach((a) => { const id = Number(a.id); if (!Number.isNaN(id)) { accType[id] = String(a.type || "").trim().toLowerCase(); accName[id] = String(a.name || ""); } });
    const numOrNull = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

    const rows = new Map();
    (txns || []).forEach((t) => {
      const id = Number(t.id); const day = parseDay(t.date); const amt = Math.abs(Number(t.amount || 0));
      if (Number.isNaN(id) || day === null || Number.isNaN(amt) || day < cutoff || amt < 0.005) return;
      const aid = numOrNull(t.account_id);
      rows.set(id, {
        id, day, aid, to: numOrNull(t.to_account_id), atype: aid !== null ? (accType[aid] || "") : "",
        type: String(t.type || "").trim().toLowerCase(), amt, cat: String(t.category || "").trim(),
        text: `${t.description || ""} ${t.merchant || ""}`.toLowerCase(), label: String(t.description || t.merchant || "").split(/\s+/).filter(Boolean).join(" "), tr: Number(t.is_transfer || 0) === 1,
        link: numOrNull(t.linked_transaction_id), mo: Number(t.manual_override || 0) === 1,
      });
    });
    const ordered = [...rows.keys()].sort((a, b) => a - b).map((k) => rows.get(k));
    const cashL = CASH_CAT.toLowerCase(), feeL = FEE_CAT.toLowerCase();
    const ok = (r) => !r.mo && !(isLocked && isLocked(r.id, isoOf(r.day)));
    const findings = [];
    const claimed = new Set();
    const advPool = [];
    const idsSorted = (a) => a.slice().sort((x, y) => x - y);

    function finding(subtype, conf, ids, r0, changes, reason, ttl, extra) {
      extra = extra || {};
      return {
        kind: "cash_advance", subtype, confidence: conf, transaction_ids: idsSorted(ids), fee_ids: idsSorted(extra.fee_ids || []),
        repayment_id: extra.repayment_id != null ? extra.repayment_id : null, date: isoOf(r0.day), amount: r2(r0.amt), account_id: r0.aid,
        account_name: r0.aid !== null ? (accName[r0.aid] || "") : "", title: ttl, reason, changes, create: extra.create || [], _auto: !!extra.auto,
      };
    }
    const catChange = (r, category, extra) => { const d = {}; if (r.cat.toLowerCase() !== category.toLowerCase()) d.category = category; return Object.assign(d, extra || {}); };
    const nonEmpty = (o) => Object.keys(o).length > 0;

    // 1) structural pairs
    ordered.forEach((r) => {
      if (!CARD.has(r.atype) || r.type !== "expense" || !r.tr || r.link === null) return;
      const p = rows.get(r.link);
      if (!p || !CASH.has(p.atype) || Math.abs(p.amt - r.amt) > 0.005) return;
      if (!(INFLOW.has(p.type) || (p.type === "payment" && p.to === r.aid))) return;
      if (FEE_RE.test(r.text) || EXCL_RE.test(r.text + " " + p.text)) return;
      const changes = {};
      if (ok(r)) { const ch = catChange(r, CASH_CAT); if (nonEmpty(ch)) changes[r.id] = ch; }
      if (ok(p)) { const ch = catChange(p, CASH_CAT, p.type === "payment" ? { type: "income", to_account_id: null } : {}); if (nonEmpty(ch)) changes[p.id] = ch; }
      claimed.add(r.id); claimed.add(p.id);
      const entry = { r, f: null };
      advPool.push(entry);
      if (!nonEmpty(changes)) return;
      const both = r.text + " " + p.text;
      const hinted = PAIR_HINT_RE.test(both) || STRONG_RE.test(both);
      const f = finding("card_pair", hinted ? "high" : "medium", [r.id, p.id], r, changes,
        hinted ? "Money moved from your card into a cash account" : "A card charge and a deposit of the same amount were matched as a transfer",
        `Cash advance: card → ${accName[p.aid] || "account"}`, { auto: hinted });
      entry.f = f;
      findings.push(f);
    });
    ordered.forEach((r) => {
      if (CARD.has(r.atype) && r.type === "expense" && r.cat.toLowerCase() === cashL && !claimed.has(r.id)) { advPool.push({ r, f: null }); claimed.add(r.id); }
    });

    // 2) text on a card
    ordered.forEach((r) => {
      if (claimed.has(r.id) || !CARD.has(r.atype) || r.type !== "expense") return;
      if (FEE_RE.test(r.text) || EXCL_RE.test(r.text)) return;
      const strong = STRONG_RE.test(r.text) || kws.some((k) => r.text.includes(k));
      const atm = !strong && isAtm(r.text);
      if (!(strong || atm) || !ok(r)) return;
      const ch = catChange(r, CASH_CAT);
      claimed.add(r.id);
      const f = finding(strong ? "card_text" : "card_cash", strong ? "high" : "medium", [r.id], r, nonEmpty(ch) ? { [r.id]: ch } : {},
        strong ? "Your card statement calls this a cash advance" : "A cash withdrawal on a credit card is billed as a cash advance",
        `Cash advance: ${r.label.slice(0, 48) || "card"}`, { auto: strong });
      advPool.push({ r, f });
      if (nonEmpty(ch)) findings.push(f);
    });

    // 3) fees / interest
    const feeRows = ordered.filter((r) => (CARD.has(r.atype) || r.atype === "") && FEE_RE.test(r.text) && r.cat.toLowerCase() !== feeL);
    const usedFee = new Set();
    feeRows.forEach((fr) => {
      if (fr.type !== "expense") return;
      let best = null;
      advPool.forEach((adv) => {
        const ar = adv.r;
        if (fr.aid === null || ar.aid !== fr.aid) return;
        const gap = fr.day - ar.day;
        if (gap < -FEE_WINDOW_BEFORE || gap > FEE_WINDOW_AFTER) return;
        if (fr.amt > Math.max(FEE_PCT_CAP * ar.amt, FEE_FLAT_CAP) + 0.005) return;
        const key = [Math.abs(gap), ar.id];
        if (best === null || key[0] < best.key[0] || (key[0] === best.key[0] && key[1] < best.key[1])) best = { key, adv };
      });
      if (best === null || !ok(fr)) return;
      const adv = best.adv;
      usedFee.add(fr.id);
      if (adv.f !== null) {
        adv.f.fee_ids = idsSorted(adv.f.fee_ids.concat([fr.id]));
        adv.f.transaction_ids = idsSorted(adv.f.transaction_ids.concat([fr.id]));
        adv.f.changes[fr.id] = { category: FEE_CAT };
      } else {
        findings.push(finding("fee", "high", [fr.id], fr, { [fr.id]: { category: FEE_CAT } }, "Fee for a cash advance you already marked", `Cash advance fee: $${fr.amt.toFixed(2)}`, { fee_ids: [fr.id], auto: true }));
      }
    });
    feeRows.forEach((fr) => {
      if (usedFee.has(fr.id) || !ok(fr)) return;
      if ((INFLOW.has(fr.type) || fr.type === "payment") && CARD.has(fr.atype)) {
        findings.push(finding("fee_reversal", "high", [fr.id], fr, { [fr.id]: { category: FEE_CAT, type: "refund" } }, "A cash advance fee or interest was credited back", `Cash advance fee reversed: $${fr.amt.toFixed(2)}`, { fee_ids: [fr.id], auto: true }));
        return;
      }
      if (fr.type !== "expense") return;
      let orphan = null;
      if (fr.aid !== null && CARD.has(fr.atype)) {
        const cands = ordered.filter((c) => c.aid === fr.aid && c.type === "expense" && !claimed.has(c.id) && c.id !== fr.id && !usedFee.has(c.id) && !FEE_RE.test(c.text)
          && c.cat.toLowerCase() !== cashL && c.cat.toLowerCase() !== feeL && (fr.day - c.day) >= 0 && (fr.day - c.day) <= 1 && c.amt >= ORPHAN_MIN_AMOUNT
          && fr.amt <= Math.max(FEE_PCT_CAP * c.amt, FEE_FLAT_CAP) + 0.005 && ok(c));
        cands.sort((a, b) => (b.amt - a.amt) || (a.id - b.id));
        if (cands.length && (cands.length === 1 || cands[0].amt - cands[1].amt > 0.005)) orphan = cands[0];
      }
      if (orphan !== null) {
        const fp = `ca:cash_like:${idsSorted([orphan.id, fr.id]).join("-")}`;
        if (!dis.has(fp)) {
          const ch = catChange(orphan, CASH_CAT);
          const chs = nonEmpty(ch) ? { [orphan.id]: ch, [fr.id]: { category: FEE_CAT } } : { [fr.id]: { category: FEE_CAT } };
          findings.push(finding("cash_like", "medium", [orphan.id, fr.id], orphan, chs,
            "This card was charged a cash advance fee the same day, so this purchase was probably billed as a cash advance (money transfer, money order, casino, ...)",
            `Possible cash advance: ${orphan.label.slice(0, 40)}`, { fee_ids: [fr.id] }));
          claimed.add(orphan.id);
          return;
        }
      }
      findings.push(finding("fee", CARD.has(fr.atype) ? "high" : "medium", [fr.id], fr, { [fr.id]: { category: FEE_CAT } }, "Cash advance fee or interest", `Cash advance fee: $${fr.amt.toFixed(2)}`, { fee_ids: [fr.id], auto: CARD.has(fr.atype) }));
    });

    // 4) advance apps
    const apps = [];
    ordered.forEach((r) => {
      if (!CASH.has(r.atype) || !INFLOW.has(r.type) || claimed.has(r.id)) return;
      let app = appOf(r.text);
      if (r.cat.toLowerCase() === cashL && r.tr && r.link === null) { if (app) apps.push({ r, app, f: null, closed: false }); return; }
      if (r.tr || EXCL_RE.test(r.text) || !ok(r)) return;
      if (app === null && STRONG_RE.test(r.text) && !FEE_RE.test(r.text)) app = "unknown";
      if (app === null) return;
      const f = finding("app_advance", "medium", [r.id], r, { [r.id]: { category: CASH_CAT, is_transfer: 1 } },
        `A deposit from ${app !== "unknown" ? title(app) : "a cash-advance service"}: borrowed money, not income`,
        `Cash advance deposit: ${app !== "unknown" ? title(app) : r.label.slice(0, 40)}`);
      apps.push({ r, app, f, closed: false });
      findings.push(f);
      claimed.add(r.id);
    });
    apps.sort((a, b) => (a.r.day - b.r.day) || (a.r.id - b.r.id));
    ordered.forEach((r) => {
      if (!CASH.has(r.atype) || !OUTFLOW.has(r.type) || r.tr || claimed.has(r.id)) return;
      const app = appOf(r.text);
      if (!app || !ok(r)) return;
      let match = null;
      for (const a of apps) {
        if (a.closed || a.app !== app) continue;
        const gap = r.day - a.r.day;
        if (gap >= 0 && gap <= APP_REPAY_DAYS && r.amt >= a.r.amt - 0.005) { match = a; break; }
      }
      if (match === null) return;
      match.closed = true;
      claimed.add(r.id);
      const excess = r2(r.amt - match.r.amt);
      const create = excess > 0.005 ? [{ date: isoOf(r.day), description: `Cash advance tip / fee (${title(app)})`, category: FEE_CAT, type: "expense", amount: excess, account_id: null, for: r.id }] : [];
      const rch = { category: CASH_CAT, is_transfer: 1 };
      if (match.f !== null) {
        match.f.repayment_id = r.id;
        match.f.transaction_ids = idsSorted(match.f.transaction_ids.concat([r.id]));
        match.f.changes[r.id] = rch;
        match.f.create = match.f.create.concat(create);
      } else {
        findings.push(finding("app_repayment", "medium", [r.id, match.r.id], r, { [r.id]: rch }, `Paying back a ${title(app)} advance: not spending (the tip or fee below is)`, `Cash advance repayment: ${title(app)}`, { repayment_id: r.id, create }));
      }
    });

    // finish
    const out = [];
    findings.forEach((f) => {
      if (!nonEmpty(f.changes) && !f.create.length) return;
      f.fingerprint = `ca:${f.subtype}:` + f.transaction_ids.join("-");
      if (dis.has(f.fingerprint)) return;
      const catsOk = Object.keys(f.changes).every((i) => !rows.has(Number(i)) || GENERIC.has(rows.get(Number(i)).cat.toLowerCase()));
      f.auto_ok = !!(f._auto && f.confidence === "high" && catsOk);
      delete f._auto;
      out.push(f);
    });
    out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.transaction_ids[0] - a.transaction_ids[0]));
    return out;
  }

  /** Apply a finding to a row array in place (mobile). Returns the before/after snapshots so the run can be undone. */
  function applyToRows(finding, rowsById, createRow) {
    const before = [];
    Object.keys(finding.changes).forEach((k) => {
      const row = rowsById.get(Number(k));
      if (!row || Number(row.manual_override || 0) === 1) return;
      const ch = finding.changes[k]; const b = {}, a = {};
      Object.keys(ch).forEach((c) => { b[c] = row[c] === undefined ? null : row[c]; a[c] = ch[c]; row[c] = ch[c]; });
      before.push({ id: Number(k), before: b, after: a });
    });
    const created = [];
    (finding.create || []).forEach((c) => { const id = createRow(c); if (id != null) created.push(id); });
    return { before, created };
  }

  const api = { detect, parseKeywords, applyToRows, CASH_CAT, FEE_CAT, LOOKBACK_DAYS };
  root.LL_CASHADV = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
