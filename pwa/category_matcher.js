/* LifeLedger — shared auto-categorization engine (pure JS mirror of backend/category_matcher.py).
 * Exposes window.LLCategoryMatcher (also safe in Node via globalThis). */
(function (root) {
  "use strict";

  const UNCATEGORIZED = new Set(["", "other", "other income", "uncategorized", "none", "general", "misc", "miscellaneous"]);
  const VALID_MATCH_TYPES = new Set(["contains", "word", "exact", "starts_with", "regex"]);
  const VALID_SOURCES = new Set(["manual", "learned", "system"]);
  const SOURCE_W = { manual: 300, learned: 200, system: 100 };
  const MATCH_W = { exact: 60, word: 45, starts_with: 38, regex: 30, contains: 20 };

  const NOISE_RE = /(#\s*\d+|\*+[a-z0-9]+|\b\d{4,}\b|\bsq\s*\*|\btst\s*\*|\bpp\s*\*|\bsp\s+|\bpaypal\s*\*|\s+x{2,}\d*|\s+inc\.?|\s+llc\.?|\s+ltd\.?|\s+corp\.?|\s+co\.?|\b(?:pos|debit|ach|web|pmt|pymt|purchase|withdrawal|deposit|recurring|autopay|auto\s*pay)\b|\.com\b|\.net\b|\.org\b)/gi;
  const OFX_PREFIX_RE = /^\s*(?:\d{6,16}\[\s*\]?|\d{1,2}[/-]\d{1,2}\s+)?(?:withdrawal|deposit|ext\.?\s*withdrawal|electronic\s+(?:withdrawal|deposit)|ach\s+(?:debit|credit|withdrawal|deposit)|pos\s+(?:debit|purchase)|purchase\s+visa|recurring\s+(?:withdrawal|payment))[\s:–—-]*/i;
  const NESTED_QUANT_RE = /\([^)]*[+*][^)]*\)[+*?]/;
  const STATE_TAIL_RE = /\s+(?:[a-z]{2}|usa|us)\s*$/;

  function isUncategorized(cat) {
    return UNCATEGORIZED.has(String(cat || "").trim().toLowerCase());
  }

  function stripPrefix(raw) {
    return String(raw || "").replace(OFX_PREFIX_RE, "").trim();
  }

  function normalizeMerchantKey(merchant, description) {
    const rm = String(merchant || "").trim();
    const rd = String(description || "").trim();
    const base = rm || rd;
    const stripped = stripPrefix(base) || base;
    let key = stripped.toLowerCase().replace(NOISE_RE, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
    key = key.replace(STATE_TAIL_RE, "").trim();
    if (key.length < 2) key = stripped.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
    return { key: key.slice(0, 64), display: (stripped || rd || "Unknown").slice(0, 64).trim() };
  }

  function suggestPatternFromTx(tx) {
    const { key } = normalizeMerchantKey(tx && tx.merchant, tx && tx.description);
    if (!key) return "";
    const toks = key.split(/\s+/).filter((t) => t.length >= 2 && !/^\d+$/.test(t));
    return (toks.length ? toks.slice(0, 3).join(" ") : key).slice(0, 48);
  }

  function validateRegex(pat) {
    const p = String(pat || "").trim();
    if (!p) return "Pattern cannot be empty.";
    if (p.length > 120) return "Regex pattern must be 120 characters or fewer.";
    if (NESTED_QUANT_RE.test(p)) return "Nested quantifiers in regex are not allowed.";
    try { new RegExp(p, "i"); } catch (e) { return `Invalid regex: ${e.message}`; }
    return null;
  }

  function normDir(txType) {
    const t = String(txType || "expense").trim().toLowerCase();
    if (["income", "deposit", "refund", "paycheck", "dividend", "interest"].includes(t)) return "income";
    if (t === "transfer") return "transfer";
    return "expense";
  }

  function escRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function matchesPattern(pat, matchType, haystack, normKey, rawMerchant) {
    const p = String(pat || "").trim();
    if (!p) return false;
    const mt = VALID_MATCH_TYPES.has(matchType) ? matchType : "contains";
    const pl = p.toLowerCase();
    const rmLow = String(rawMerchant || "").trim().toLowerCase();
    if (mt === "exact") return normKey === pl || rmLow === pl || haystack.trim() === pl;
    if (mt === "starts_with") return normKey.startsWith(pl) || rmLow.startsWith(pl);
    if (mt === "word") {
      try { return new RegExp(`(^|[^a-z0-9])${escRe(pl)}([^a-z0-9]|$)`, "i").test(haystack); } catch { return false; }
    }
    if (mt === "regex") {
      if (p.length > 120 || NESTED_QUANT_RE.test(p)) return false;
      try { return new RegExp(p, "i").test(haystack); } catch { return false; }
    }
    return haystack.includes(pl);
  }

  function scoreRuleMatch(rule, ctx) {
    if (!rule || rule.enabled === 0 || rule.enabled === false || rule.enabled === "0") return null;
    const pat = String(rule.pattern || rule.keyword || "").trim();
    if (!pat) return null;
    const txType = String(ctx.tx_type || "expense").toLowerCase();
    const rType = String(rule.tx_type || rule.type || "").trim().toLowerCase();
    if (rType && rType !== txType && !(rType === "expense" && txType === "payment")) return null;
    if (rule.account_id != null && rule.account_id !== "" && Number(rule.account_id) !== Number(ctx.account_id)) return null;
    const absAmt = Math.abs(Number(ctx.amount || 0));
    if (rule.min_amount != null && rule.min_amount !== "" && absAmt < Number(rule.min_amount) - 1e-6) return null;
    if (rule.max_amount != null && rule.max_amount !== "" && absAmt > Number(rule.max_amount) + 1e-6) return null;
    const mt = VALID_MATCH_TYPES.has(String(rule.match_type || "contains").toLowerCase()) ? String(rule.match_type || "contains").toLowerCase() : "contains";
    if (!matchesPattern(pat, mt, ctx.haystack, ctx.normKey, ctx.rawMerchant)) return null;
    const src = VALID_SOURCES.has(String(rule.source || "manual").toLowerCase()) ? String(rule.source || "manual").toLowerCase() : "manual";
    const prio = Math.max(0, Math.min(200, Number(rule.priority || 50) || 50));
    return (SOURCE_W[src] || 200) + (MATCH_W[mt] || 20) + prio + Math.min(30, pat.length)
      + (rule.account_id != null && rule.account_id !== "" ? 40 : 0)
      + ((rule.min_amount != null && rule.min_amount !== "") || (rule.max_amount != null && rule.max_amount !== "") ? 25 : 0)
      + (rType ? 15 : 0);
  }

  function matchRulesForTx(tx, rules) {
    const { key } = normalizeMerchantKey(tx && tx.merchant, tx && tx.description);
    const haystack = [tx && tx.merchant, stripPrefix(tx && tx.description), tx && tx.description, key].filter(Boolean).join(" ").toLowerCase();
    const ctx = {
      haystack,
      normKey: key,
      rawMerchant: String((tx && tx.merchant) || ""),
      tx_type: String((tx && (tx.tx_type || tx.type)) || "expense"),
      account_id: tx && tx.account_id,
      amount: (tx && tx.amount) || 0,
    };
    let best = null, bestScore = -1;
    for (const r of (rules || [])) {
      const sc = scoreRuleMatch(r, ctx);
      if (sc != null && sc > bestScore) {
        bestScore = sc;
        const src = VALID_SOURCES.has(String(r.source || "manual").toLowerCase()) ? String(r.source || "manual").toLowerCase() : "manual";
        const mt = VALID_MATCH_TYPES.has(String(r.match_type || "contains").toLowerCase()) ? String(r.match_type || "contains").toLowerCase() : "contains";
        const pat = String(r.pattern || r.keyword || "");
        best = {
          rule_id: r.id != null ? Number(r.id) : null,
          pattern: pat,
          match_type: mt,
          category: String(r.category || "Other"),
          tx_type: String(r.tx_type || r.type || "") || ctx.tx_type,
          is_tax_deductible: r.is_tax_deductible ? 1 : 0,
          budget_line_id: r.budget_line_id != null && r.budget_line_id !== "" ? Number(r.budget_line_id) : null,
          source: src,
          score: sc,
          confidence: (src === "manual" || src === "learned" || ["exact", "word", "starts_with"].includes(mt) || sc >= 280) ? "high" : "medium",
          reason: `Matches ${mt.replace("_", " ")} rule '${pat}'`,
        };
      }
    }
    return best;
  }

  function median(nums) {
    if (!nums.length) return 0;
    const s = nums.slice().sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  function buildMerchantProfiles(txns) {
    const buckets = new Map();
    for (const tx of (txns || [])) {
      if (tx.is_transfer) continue;
      const cat = String(tx.category || "").trim();
      if (isUncategorized(cat)) continue;
      const { key, display } = normalizeMerchantKey(tx.merchant, tx.description);
      if (!key || key.length < 2) continue;
      const dir = normDir(tx.type);
      if (dir === "transfer") continue;
      const bk = `${key}|${dir}`;
      if (!buckets.has(bk)) buckets.set(bk, []);
      buckets.get(bk).push({ category: cat, amount: Math.abs(Number(tx.amount || 0)), manual: Number(tx.manual_override || 0) === 1, display });
    }
    const out = new Map();
    for (const [bk, items] of buckets.entries()) {
      const weights = {}, counts = {}, manualCounts = {}, catAmts = {};
      for (const it of items) {
        weights[it.category] = (weights[it.category] || 0) + (it.manual ? 2 : 1);
        counts[it.category] = (counts[it.category] || 0) + 1;
        if (it.manual) manualCounts[it.category] = (manualCounts[it.category] || 0) + 1;
        if (it.amount > 0) (catAmts[it.category] = catAmts[it.category] || []).push(it.amount);
      }
      let topCat = "", topW = -1, totalW = 0;
      for (const [c, w] of Object.entries(weights)) { totalW += w; if (w > topW) { topW = w; topCat = c; } }
      const share = totalW > 0 ? topW / totalW : 0;
      const topN = counts[topCat] || 0;
      const manN = manualCounts[topCat] || 0;
      let conf = null;
      if ((topN >= 3 && share >= 0.85) || (manN >= 2 && share >= 0.99)) conf = "high";
      else if (topN >= 2 && share >= 0.70) conf = "medium";
      else if (manN >= 1 && topN === 1 && items.length === 1) conf = "low";
      else continue;
      const med = median(catAmts[topCat] || []);
      out.set(bk, {
        category: topCat,
        display: items[0].display,
        count: topN,
        total: items.length,
        share: Math.round(share * 1000) / 1000,
        median_amount: Math.round(med * 100) / 100,
        confidence: conf,
      });
    }
    return out;
  }

  function suggestForTx(tx, rules, profiles, opts = {}) {
    if (!tx || tx.is_transfer || Number(tx.manual_override || 0) === 1) return null;
    const curCat = String(tx.category || "").trim();
    if (!opts.allowAlreadyCategorized && !isUncategorized(curCat)) return null;
    const rm = matchRulesForTx(tx, rules);
    const amt = Math.abs(Number(tx.amount || 0));
    const { key, display } = normalizeMerchantKey(tx.merchant, tx.description);
    if (rm && (!isUncategorized(rm.category) || rm.budget_line_id)) {
      if (opts.allowAlreadyCategorized && rm.category.toLowerCase() === curCat.toLowerCase() && !rm.budget_line_id) return null;
      return {
        transaction_id: Number(tx.id || 0),
        date: String(tx.date || ""),
        merchant: display,
        description: String(tx.description || "").slice(0, 120),
        amount: Math.round(amt * 100) / 100,
        tx_type: String(tx.type || "expense"),
        current_category: curCat || "Other",
        suggested_category: rm.category,
        budget_line_id: rm.budget_line_id,
        rule_id: rm.rule_id,
        confidence: rm.confidence,
        source: `rule:${rm.source}`,
        reason: rm.reason,
        suggested_pattern: rm.pattern,
      };
    }
    const dir = normDir(tx.type);
    const prof = profiles && profiles.get(`${key}|${dir}`);
    if (!prof) return null;
    if (opts.allowAlreadyCategorized && prof.category.toLowerCase() === curCat.toLowerCase()) return null;
    let conf = prof.confidence;
    let reason = `${prof.count} past '${prof.display}' ${dir}s (${Math.round(prof.share * 100)}%)`;
    if (prof.median_amount > 0 && amt > 0 && Math.abs(amt - prof.median_amount) / prof.median_amount <= 0.15 && prof.count >= 2) {
      if (conf === "medium") conf = "high";
      reason += ` • similar amount (~$${Math.round(prof.median_amount)})`;
    }
    return {
      transaction_id: Number(tx.id || 0),
      date: String(tx.date || ""),
      merchant: display,
      description: String(tx.description || "").slice(0, 120),
      amount: Math.round(amt * 100) / 100,
      tx_type: String(tx.type || "expense"),
      current_category: curCat || "Other",
      suggested_category: prof.category,
      budget_line_id: null,
      rule_id: null,
      confidence: conf,
      source: "history",
      reason,
      suggested_pattern: suggestPatternFromTx(tx),
    };
  }

  root.LLCategoryMatcher = {
    UNCATEGORIZED,
    VALID_MATCH_TYPES,
    isUncategorized,
    normalizeMerchantKey,
    suggestPatternFromTx,
    validateRegex,
    scoreRuleMatch,
    matchRulesForTx,
    buildMerchantProfiles,
    suggestForTx,
  };
})(typeof window !== "undefined" ? window : globalThis);
