/* Statement reconciliation (desktop + Mobile PWA): a card statement CONFIRMS purchases an iPhone Shortcut already logged,
 * instead of copying them. Pure data -> data (no DOM, no network, no storage).
 *
 * KEEP IN STEP with backend/statement_reconcile.py: tests/test_statement_reconcile.py runs the same fixtures through both.
 * Changing a threshold or rule here means changing it there.
 *
 *   exact  = same account, same direction, same cents, same shop, 0-3 days apart (confirmed automatically)
 *   likely = same shop and direction, <= 1 day apart, statement higher by up to 30% (tip) or the tap was a $1.00 gas hold
 *   one to one: a tapped purchase confirms at most one statement line, so two real coffees stay two.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.LL_STMTREC = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : null), function () {
  "use strict";

  const C = { EXACT_DAYS: 3, LIKELY_DAYS: 1, TIP_MAX_RATIO: 0.30, GAS_HOLD: 1.00, GAS_HOLD_MAX: 150.00, MIN_KEY_LEN: 3 };
  const SHORTCUT_SOURCE = "ios_shortcut";
  const REASON_CONFIRMS = "statement_confirms_shortcut";
  const COMPLETE_SOURCES = new Set(["csv_import", "mobile_csv", "ofx_import", "json_import", "tsv_import", "plaid", "teller"]);
  const IN_TYPES = new Set(["income", "deposit", "refund"]);
  const OUT_TYPES = new Set(["expense", "payment"]);
  const NOISE_RE = /(#\d+|\*+[a-z0-9]+|\b\d{4,}\b|\s+x{2,}\d*|\s+inc\.?|\s+llc\.?|\s+corp\.?|\s+pos\b|\s+debit\b|\s+ach\b)/gi;
  const NON_ALNUM_RE = /[^a-z0-9 ]+/g;
  const STOP = new Set(["the", "and", "store", "shop", "pay", "payment", "purchase", "card"]);

  const normHeader = (h) => String(h == null ? "" : h).trim().toLowerCase().replace(/\s+/g, " ");

  /** "apple_card" when the CSV header row is Apple Card's export (Clearing Date + Merchant + Amount (USD)), else "". */
  function detectProfile(headers) {
    const hs = new Set((headers || []).map(normHeader));
    return hs.has("clearing date") && hs.has("merchant") && hs.has("amount (usd)") ? "apple_card" : "";
  }

  function detectProfileText(content) {
    const low = String(content || "").slice(0, 2500).toLowerCase();
    if (low.includes("clearing date") && low.includes("amount (usd)") && low.includes("merchant")) return "apple_card";
    const m = /<org>([^<\r\n]+)/.exec(low);
    return m && m[1].includes("apple") ? "apple_card" : "";
  }

  /** Our transaction type for one Apple Card line, or "" to keep the importer's default. Apple's file is positive for
   *  charges and negative for money back to the card. Only a merchant credit is hinted as a refund; a card payment keeps
   *  the default (income on the card side) so the transfer matcher can pair it with checking. */
  function appleCardTypeHint(typeValue, signedFileAmount) {
    const t = String(typeValue == null ? "" : typeValue).trim().toLowerCase();
    if (t === "credit" || (signedFileAmount < 0 && !["purchase", "installment", "interest", "debit", "payment"].includes(t))) return "refund";
    return "";
  }

  function merchantKey(...texts) {
    let base = "";
    for (const t of texts) {
      const s = String(t == null ? "" : t).trim();
      if (s) { base = s; break; }
    }
    let key = base.toLowerCase().replace(NOISE_RE, " ").replace(NON_ALNUM_RE, " ").replace(/\s+/g, " ").trim();
    return key.slice(0, 64);
  }

  function firstWord(key) {
    for (const w of key.split(/\s+/)) if (w && !STOP.has(w) && w.length >= 4) return w;
    return "";
  }

  function keysMatch(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.length >= C.MIN_KEY_LEN && b.length >= C.MIN_KEY_LEN && (a.includes(b) || b.includes(a))) return true;
    const fa = firstWord(a), fb = firstWord(b);
    return !!fa && fa === fb;
  }

  function shopKeys(tx) {
    const out = [];
    for (const src of [tx.merchant, tx.description]) {
      const k = merchantKey(src);
      if (k && !out.includes(k)) out.push(k);
    }
    return out;
  }
  const sameShop = (a, b) => shopKeys(a).some((x) => shopKeys(b).some((y) => keysMatch(x, y)));

  function direction(type) {
    const t = String(type == null || type === "" ? "expense" : type).trim().toLowerCase();
    return IN_TYPES.has(t) ? 1 : (OUT_TYPES.has(t) ? -1 : 0);
  }
  const cents = (amount) => { const n = Math.abs(Number(amount || 0)); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
  function dayNumber(raw) {
    const s = String(raw == null ? "" : raw).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const ms = Date.parse(`${s}T00:00:00Z`);
    return Number.isFinite(ms) ? Math.round(ms / 86400000) : null;
  }

  /** { tier: 0 exact | 1 likely, gap, note } or null */
  function tierOf(stmt, cand) {
    const sd = dayNumber(stmt.date), cd = dayNumber(cand.date);
    if (sd == null || cd == null) return null;
    const gap = Math.abs(sd - cd);
    if (gap > C.EXACT_DAYS) return null;
    const ds = direction(stmt.type), dc = direction(cand.type);
    if (ds === 0 || ds !== dc) return null;
    if (!sameShop(stmt, cand)) return null;
    const sc = cents(stmt.amount), cc = cents(cand.amount);
    if (sc <= 0 || cc <= 0) return null;
    if (sc === cc) return { tier: 0, gap, note: "" };
    if (gap > C.LIKELY_DAYS) return null;
    if (cc === Math.round(C.GAS_HOLD * 100) && sc > cc && sc <= Math.round(C.GAS_HOLD_MAX * 100)) return { tier: 1, gap, note: "gas hold" };
    if (sc > cc && (sc - cc) <= cc * C.TIP_MAX_RATIO) return { tier: 1, gap, note: "tip" };
    return null;
  }

  const r2 = (n) => Math.round(Math.abs(Number(n || 0)) * 100) / 100;

  /** Pair statement lines with tapped purchases already in the ledger, one to one.
   *  -> [{row_index, tx_id, tier: "exact"|"likely", days, stmt_amount, tx_amount, note}] sorted by row_index. */
  function reconcile(statementRows, candidates) {
    const edges = [];
    (statementRows || []).forEach((s, i) => {
      if (s.is_duplicate || s.include === false) return;
      (candidates || []).forEach((c) => {
        const t = tierOf(s, c);
        if (t) edges.push([t.tier, t.gap, i, Number(c.id || 0), t.note]);
      });
    });
    edges.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
    const usedRows = new Set(), usedTx = new Set(), out = [];
    const byId = new Map((candidates || []).map((c) => [Number(c.id || 0), c]));
    for (const [tier, gap, i, tid, note] of edges) {
      if (usedRows.has(i) || usedTx.has(tid)) continue;
      usedRows.add(i); usedTx.add(tid);
      out.push({ row_index: i, tx_id: tid, tier: tier === 0 ? "exact" : "likely", days: gap, stmt_amount: r2(statementRows[i].amount), tx_amount: r2(byId.get(tid).amount), note });
    }
    return out.sort((a, b) => a.row_index - b.row_index);
  }

  /** Indexes of tapped purchases (`items`) that an existing complete row (statement import or bank feed) already records.
   *  Exact matches only, one to one; rows in `claimedIds` already confirmed an earlier tap and cannot absorb another. */
  function alreadyRecorded(items, existing, claimedIds) {
    const claimed = new Set(claimedIds ? Array.from(claimedIds).map(Number) : []);
    const pool = (existing || []).filter((e) => COMPLETE_SOURCES.has(String(e.source || "").toLowerCase()) && !claimed.has(Number(e.id || 0)));
    const edges = [];
    (items || []).forEach((it, i) => {
      pool.forEach((e) => {
        const t = tierOf(it, e);
        if (t && t.tier === 0) edges.push([t.gap, i, Number(e.id || 0)]);
      });
    });
    edges.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    const usedItems = new Set(), usedRows = new Set();
    for (const [, i, eid] of edges) {
      if (usedItems.has(i) || usedRows.has(eid)) continue;
      usedItems.add(i); usedRows.add(eid);
    }
    return Array.from(usedItems).sort((a, b) => a - b);
  }

  /** Stable id for one Wallet firing so the same tap logged twice is stored once. "" when the Shortcut sent no time. */
  function tapHash(accountId, when, amount, merchant) {
    const w = String(when == null ? "" : when).trim();
    if (!w) return "";
    const minute = w.replace(/ /g, "T").replace(/[^0-9T]/g, "").slice(0, 13);
    if (!/^\d{8}T\d{4}$/.test(minute)) return "";
    return `ios_tap:${Number(accountId || 0)}|${minute}|${cents(amount)}|${merchantKey(merchant)}`;
  }

  // Plain-language copy for the Apple Card setup screen (desktop modal + phone sheet share it).
  const APPLE_CARD_GUIDE = {
    intro: "Apple Card has no bank link, so LifeLedger uses two simple tools together. Taps are logged the moment you pay, and your monthly statement then confirms them instead of adding them again.",
    tapTitle: "1. Log taps as you pay",
    tapBody: "An iPhone Shortcut runs each time you tap to pay and sends the purchase here. It only sees tap-to-pay purchases, and the amount can differ slightly from the final charge (tips, gas pumps).",
    statementTitle: "2. Import your monthly statement",
    statementSteps: [
      "On your iPhone open Wallet, tap Apple Card, then Card Balance.",
      "Pick a monthly statement and tap Export Transactions. Choose CSV (or OFX).",
      "Save it to Files, then import it here. LifeLedger recognises the Apple Card format, so you do not need to flip any signs.",
    ],
    statementBody: "The statement also brings in everything taps cannot see: online and in-app purchases, subscriptions, refunds, interest and payments.",
    reconcileLabel: "Confirm tapped purchases from the statement",
    reconcileHelp: "On by default. A statement line that matches a purchase you tapped replaces it instead of adding a second copy. You can undo any of it.",
    autoPullLabel: "Pull my iPhone inbox automatically",
    autoPullHelp: "Off by default. Purchases wait on your sync server, as plain text because a Shortcut cannot encrypt, until the app pulls them. Turn this on to pull on launch and every 15 minutes while you are signed in.",
  };

  return { C, APPLE_CARD_GUIDE, SHORTCUT_SOURCE, REASON_CONFIRMS, COMPLETE_SOURCES: Array.from(COMPLETE_SOURCES), detectProfile, detectProfileText, appleCardTypeHint, merchantKey, keysMatch, reconcile, alreadyRecorded, tapHash, cents, direction };
});
