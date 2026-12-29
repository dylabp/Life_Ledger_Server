/* LifeLedger — duplicate-transaction rules for the mobile PWA (a pure port of backend/dup_automation.py).
 *
 * window.LL_DUPRULES.classify(txns, opts) groups look-alike transactions into clusters and says, row by row, which are
 * the same purchase recorded twice ("same"), which are real separate purchases ("separate") and which can't be told ("unsure").
 * window.LL_DUPRULES.plan(clusters, opts) lists what the automation would merge. No DOM, no storage: safe to unit-test in node.
 *
 * KEEP IN STEP with classify_duplicate_clusters() in backend/dup_automation.py (tests/test_smart_detector_duplicates.py runs
 * the same fixtures through both). Changing a threshold or rule here means changing it there.
 */
(function (root) {
  "use strict";
  const BANK = new Set(["plaid", "teller"]);
  const C = {
    LOOKBACK_DAYS: 150, AUTO_WINDOW_DAYS: 60, AUTO_MAX_MERGES: 25,
    MAX_DAYS_BANK_PAIR: 2, MAX_DAYS_MIXED_PAIR: 3, MAX_DAYS_RECORDED_PAIR: 2, SAME_SYNC_HOURS: 24,
  };
  const PRIO_EXT = 0, PRIO_BANK = 1;
  const DAY = 86400000;

  const tid = (t) => Number((t && t.id) || 0);
  const dayNum = (raw) => {
    const s = String(raw || "").trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const ms = Date.parse(`${s}T00:00:00Z`);
    return Number.isFinite(ms) ? Math.round(ms / DAY) : null;
  };
  const isoOfDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  const tsMs = (raw) => {
    const s = String(raw || "").trim().replace(" ", "T").slice(0, 19);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s)) return null;
    const ms = Date.parse(`${s}Z`);
    return Number.isFinite(ms) ? ms : null;
  };
  const isBank = (t) => BANK.has(String(t.source || "").toLowerCase()) && !!String(t.external_id || "").trim();
  const isPending = (t) => String(t.status || "").toLowerCase() === "pending";
  const normDesc = (t) => String(t.description || "").toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  const defaultKey = (t) => String(t.merchant || t.description || "").toLowerCase().replace(/#\d+|\b\d{4,}\b|[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 64);

  function edge(a, b, verdict, code, reason, days, keep, remove, prio) {
    return { a: tid(a), b: tid(b), verdict, code, reason, days, keep: keep ? tid(keep) : null, remove: remove ? tid(remove) : null, prio: prio == null ? 9 : prio };
  }

  function relate(a, b, ka, kb, da, db) {
    const days = Math.abs(da - db);
    if (ka && kb && ka !== kb && !ka.includes(kb) && !kb.includes(ka)) return null; // clearly different shops
    const ea = String(a.external_id || "").trim(), eb = String(b.external_id || "").trim();
    const older = tid(a) <= tid(b) ? a : b, newer = older === a ? b : a;
    if (ea && ea === eb) return edge(a, b, "same", "same_bank_id", "Both rows carry the same bank id, so this is one charge saved twice.", days, older, newer, PRIO_EXT);
    const pa = isPending(a), pb = isPending(b);
    if (pa !== pb) return null; // a pending charge that later posts is one purchase settling
    const ba = isBank(a), bb = isBank(b);
    if (ba && bb) {
      if (days > C.MAX_DAYS_BANK_PAIR) return null;
      if (pa && pb) return edge(a, b, "unsure", "both_pending", "Both are still pending, so it is too early to tell.", days);
      const ta = tsMs(a.created_at), tb = tsMs(b.created_at);
      if (ta != null && tb != null && Math.abs(ta - tb) <= C.SAME_SYNC_HOURS * 3600000) {
        return edge(a, b, "separate", "bank_separate", "Your bank listed these as separate charges (each has its own bank id), so they are real repeat purchases.", days);
      }
      return edge(a, b, "unsure", "bank_resync", "Both came from your bank but were saved at different times. That can happen when an account is re-linked.", days);
    }
    if (ba !== bb) {
      if (days > C.MAX_DAYS_MIXED_PAIR) return null;
      if (pa && pb) return edge(a, b, "unsure", "both_pending", "Both are still pending, so it is too early to tell.", days);
      const bank = ba ? a : b, other = ba ? b : a;
      return edge(a, b, "same", "recorded_vs_bank", "One was typed in or imported and the other came from your bank, with the same amount and shop. It is the same purchase recorded twice.", days, bank, other, PRIO_BANK);
    }
    const sameSrc = String(a.source || "manual") === String(b.source || "manual");
    if (days > (sameSrc ? 1 : C.MAX_DAYS_RECORDED_PAIR)) return null;
    const ia = a.import_log_id, ib = b.import_log_id;
    if (ia && ib) {
      if (ia === ib) return edge(a, b, "separate", "same_file", "The same file lists both lines, so they are two real purchases.", days);
      if (days === 0 && normDesc(a) === normDesc(b)) {
        return edge(a, b, "unsure", "import_twice", "The same line appears in two different imports. It could be the same statement imported twice, or another real purchase.", days);
      }
    }
    return edge(a, b, "unsure", "recorded_pair", "Same shop and amount, but nothing shows whether it is one purchase or two (two coffees is possible). Check a receipt.", days);
  }

  /**
   * opts: { today: "YYYY-MM-DD", keyOf(tx)->merchant key, isDismissed(loId, hiId)->bool, protectedReason(tx)->"" | "why" }
   * Returns clusters shaped like the Python ones (fingerprint differs: "dc:<ids>").
   */
  function classify(txns, opts) {
    const o = opts || {};
    const keyOf = o.keyOf || defaultKey;
    const todayN = dayNum(o.today) ?? Math.round(Date.now() / DAY);
    const cutoff = todayN - (o.lookbackDays || C.LOOKBACK_DAYS);
    const buckets = new Map();
    for (const tx of txns || []) {
      if (Number(tx.is_transfer || 0)) continue;
      const d = dayNum(tx.date);
      if (d == null || d < cutoff) continue;
      const cents = Math.round(Math.abs(Number(tx.amount || 0)) * 100);
      if (cents <= 0) continue;
      const k = `${tx.account_id == null ? "" : tx.account_id}|${String(tx.type || "expense").toLowerCase()}|${cents}`;
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push({ d, tx, key: keyOf(tx) });
    }
    const byId = new Map();
    const edges = [];
    buckets.forEach((entries) => {
      if (entries.length < 2) return;
      entries.sort((x, y) => x.d - y.d || tid(x.tx) - tid(y.tx));
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          if (entries[j].d - entries[i].d > C.MAX_DAYS_MIXED_PAIR) break;
          const t1 = entries[i].tx, t2 = entries[j].tx;
          if (tid(t1) === tid(t2)) continue;
          const lo = Math.min(tid(t1), tid(t2)), hi = Math.max(tid(t1), tid(t2));
          if (o.isDismissed && o.isDismissed(lo, hi)) continue;
          const e = relate(t1, t2, entries[i].key, entries[j].key, entries[i].d, entries[j].d);
          if (e) { edges.push(e); byId.set(tid(t1), t1); byId.set(tid(t2), t2); }
        }
      }
    });

    const parent = new Map();
    const find = (x) => { if (!parent.has(x)) parent.set(x, x); while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    edges.forEach((e) => parent.set(find(e.a), find(e.b)));
    const comps = new Map();
    edges.forEach((e) => { const r = find(e.a); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(e); });

    const out = [];
    comps.forEach((ces) => {
      const idSet = new Set();
      ces.forEach((e) => { idSet.add(e.a); idSet.add(e.b); });
      const ids = [...idSet].sort((x, y) => x - y);
      const fp = `dc:${ids.join("-")}`;
      if (o.isClusterDismissed && o.isClusterDismissed(fp)) return;

      const taken = new Set(), merges = [], blocked = new Map();
      const sames = ces.filter((e) => e.verdict === "same").sort((x, y) => x.prio - y.prio || x.days - y.days || x.remove - y.remove || x.keep - y.keep);
      for (const e of sames) {
        if (taken.has(e.keep) || taken.has(e.remove)) continue;
        taken.add(e.keep); taken.add(e.remove);
        const kr = byId.get(e.keep), rr = byId.get(e.remove);
        let why = "";
        if (Number(rr.manual_override || 0) === 1) why = "you edited the copy by hand";
        else if (kr.linked_transaction_id || rr.linked_transaction_id) why = "one of them is linked to a transfer";
        else if (o.protectedReason) why = o.protectedReason(rr) || o.protectedReason(kr) || "";
        if (why) { blocked.set(`${e.a}:${e.b}`, why); continue; }
        merges.push(e);
      }
      const mergeSet = new Set(merges);
      const removed = new Set(merges.map((m) => m.remove));

      const residual = [], unsureReasons = [];
      for (const e of ces) {
        if (removed.has(e.a) || removed.has(e.b) || mergeSet.has(e)) continue;
        if (e.verdict === "same") {
          const why = blocked.get(`${e.a}:${e.b}`);
          residual.push({ ...e, verdict: "unsure", reason: why ? `Needs a look: ${why}.` : "There are more entries than bank charges, so it is not clear which one is the extra." });
        } else residual.push(e);
      }
      residual.forEach((e) => { if (e.verdict === "unsure" && !unsureReasons.includes(e.reason)) unsureReasons.push(e.reason); });
      const sepReasons = residual.filter((e) => e.verdict === "separate").map((e) => e.reason);

      let status, reason;
      if (unsureReasons.length) { status = "unsure"; reason = unsureReasons[0]; }
      else if (merges.length) { status = "same"; reason = merges[0].reason; }
      else { status = "separate"; reason = sepReasons[0] || ""; }

      const involvedUnsure = new Set();
      residual.forEach((e) => { if (e.verdict === "unsure") { involvedUnsure.add(e.a); involvedUnsure.add(e.b); } });
      const keepIds = new Set(merges.map((m) => m.keep));
      const rows = ids.map((i) => {
        const t = byId.get(i);
        const role = removed.has(i) ? "remove" : keepIds.has(i) ? "keep" : involvedUnsure.has(i) ? "check" : "real";
        return { id: i, date: String(t.date || "").slice(0, 10), description: String(t.description || ""), merchant: String(t.merchant || ""),
          category: String(t.category || ""), source: String(t.source || "manual"), status: String(t.status || ""), role };
      });
      const dates = rows.map((r) => r.date).sort();
      const first = byId.get(ids[0]);
      out.push({
        kind: "duplicate_cluster", fingerprint: fp, status, reason,
        amount: Math.round(Math.abs(Number(first.amount || 0)) * 100) / 100, type: String(first.type || "expense"), account_id: first.account_id == null ? null : first.account_id,
        merchant: String(first.merchant || first.description || "").slice(0, 64),
        first_date: dates[0], last_date: dates[dates.length - 1], count: ids.length, rows,
        merges: merges.map((m) => ({ keep_id: m.keep, remove_id: m.remove, code: m.code, reason: m.reason, days_apart: m.days })),
        separate_count: rows.filter((r) => r.role === "real").length,
      });
    });
    out.sort((x, y) => (x.last_date < y.last_date ? 1 : x.last_date > y.last_date ? -1 : x.fingerprint < y.fingerprint ? 1 : -1));
    return out;
  }

  /** What the automation would do now (the dry run). `clusters` come from classify(). */
  function plan(clusters, opts) {
    const o = opts || {};
    const todayN = dayNum(o.today) ?? Math.round(Date.now() / DAY);
    const windowStart = isoOfDay(todayN - C.AUTO_WINDOW_DAYS);
    const wouldMerge = [], needsReview = [], looksSeparate = [];
    const rowById = new Map();
    clusters.forEach((c) => c.rows.forEach((r) => rowById.set(r.id, r)));
    clusters.forEach((c) => {
      const recent = c.first_date >= windowStart;
      if (recent) c.merges.forEach((m) => wouldMerge.push({ ...m, amount: c.amount, merchant: c.merchant, cluster: c.fingerprint, keep: rowById.get(m.keep_id), remove: rowById.get(m.remove_id) }));
      if (c.status === "separate") looksSeparate.push(c);
      else if (c.status === "unsure" || !recent) needsReview.push(c);
    });
    wouldMerge.sort((x, y) => (x.remove.date < y.remove.date ? 1 : x.remove.date > y.remove.date ? -1 : y.remove_id - x.remove_id));
    return {
      would_merge: wouldMerge, looks_separate: looksSeparate, needs_review: needsReview,
      counts: { would_merge: wouldMerge.length, looks_separate: looksSeparate.length, needs_review: needsReview.length, over_cap: Math.max(0, wouldMerge.length - C.AUTO_MAX_MERGES) },
    };
  }

  const api = { classify, plan, C };
  root.LL_DUPRULES = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
