/* LifeLedger — Plaid decision rules for the mobile PWA (a pure port of backend/plaid_rules.py).
 *
 * window.LL_PLAIDRULES answers three questions without touching the DOM, storage or network:
 *   - hasProduct(): may we call this product's endpoints on the Item? (no /transactions/sync on an investments-only Item)
 *   - isProductUnavailable(): is this Plaid error "the Item just lacks that product" (not a broken connection)?
 *   - matchPlaidRow() / matchLocalAccount(): is a freshly linked Plaid account one we already know? (re-link = update, not duplicate)
 *
 * KEEP IN STEP with backend/plaid_rules.py (tests/test_plaid_relink.py runs the same cases through both).
 */
(function (root) {
  "use strict";

  const PRODUCT_UNAVAILABLE_CODES = new Set([
    "PRODUCTS_NOT_SUPPORTED", "NO_AUTH_ACCOUNTS", "NO_TRANSACTION_ACCOUNTS", "NO_INVESTMENT_ACCOUNTS",
    "PRODUCT_NOT_READY", "PRODUCT_NOT_ENABLED", "INVALID_PRODUCT", "ADDITIONAL_CONSENT_REQUIRED",
  ]);

  const s = (v) => (v === null || v === undefined ? "" : String(v));
  const lowerSet = (arr) => new Set((Array.isArray(arr) ? arr : []).map((v) => s(v).trim().toLowerCase()).filter(Boolean));
  const eq = (a, b) => s(a).trim().toLowerCase() === s(b).trim().toLowerCase();

  function isProductUnavailable(code, message) {
    if (PRODUCT_UNAVAILABLE_CODES.has(s(code).toUpperCase())) return true;
    return s(message).toLowerCase().includes("user consent to access");
  }

  function hasProduct(product, products, consented, txSupported) {
    const p = s(product).trim().toLowerCase();
    if (p === "transactions" && txSupported !== null && txSupported !== undefined && ["0", "false", "False"].includes(s(txSupported))) return false;
    const have = new Set([...lowerSet(products), ...lowerSet(consented)]);
    if (!have.size) return true; // nothing known yet: try once and learn
    return have.has(p);
  }

  function normInst(name) {
    return s(name).toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  function sameInstitution(nameA, idA, nameB, idB) {
    const ia = s(idA).trim(), ib = s(idB).trim();
    if (ia && ib) return ia === ib;
    const na = normInst(nameA), nb = normInst(nameB);
    return Boolean(na) && na === nb;
  }

  function localTypeFor(pType, pSubtype) {
    const t = s(pType).toLowerCase(), st = s(pSubtype).toLowerCase();
    if (t === "credit" || st.includes("credit")) return "credit_card";
    if (t === "loan") {
      if (st.includes("student")) return "student_loan";
      if (st.includes("auto")) return "car_loan";
      if (st.includes("mortgage")) return "mortgage";
      return "loan";
    }
    if (t === "investment") {
      if (st.includes("roth") && !st.includes("401")) return "roth_ira";
      if (["401k", "401(k)", "403b", "457b", "tsp", "pension", "retirement"].some((k) => st.includes(k))) return "401k";
      if (["ira", "sep", "simple", "rollover", "keogh"].some((k) => st.includes(k))) return "traditional_ira";
      if (st.includes("crypto")) return "crypto";
      return "brokerage";
    }
    if (st.includes("savings") || st.includes("money market") || st.includes("cd")) return "savings";
    return "checking";
  }

  /** acc = {account_id, persistent_account_id, name, type, subtype, mask}; rows = [{key, account_id, persistent_account_id, name, type, subtype, mask, inst_name, inst_id}] -> key | null */
  function matchPlaidRow(acc, instName, instId, rows) {
    const aid = s(acc.account_id).trim(), pid = s(acc.persistent_account_id).trim();
    if (aid) {
      const hit = rows.find((r) => s(r.account_id).trim() === aid);
      if (hit) return hit.key;
    }
    if (pid) {
      const hits = rows.filter((r) => s(r.persistent_account_id).trim() === pid);
      if (hits.length === 1) return hits[0].key;
    }
    const mask = s(acc.mask).trim();
    let cands = rows.filter((r) => sameInstitution(instName, instId, r.inst_name, r.inst_id)
      && eq(r.type, acc.type) && eq(r.subtype, acc.subtype) && (mask ? eq(r.mask, mask) : true));
    if (cands.length > 1 || (cands.length === 1 && !mask)) cands = cands.filter((r) => eq(r.name, acc.name));
    return cands.length === 1 ? cands[0].key : null;
  }

  // ---- twins, ordering, adoption (a "twin" = a second Plaid row for the same real bank account) ----
  const TS_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
  /** linked_at is always YYYY-MM-DDTHH:MM:SSZ (UTC) on every device, so string order is time order; anything else = unknown */
  function cleanTs(v) { const x = s(v).trim(); return TS_RE.test(x) ? x : ""; }
  /** An Item we can keep syncing: active, or an error that only says "this Item lacks a product" */
  function enrollmentHealthy(status, lastError) {
    const st = (s(status).trim().toLowerCase()) || "active";
    if (st === "active") return true;
    if (st === "error") return isProductUnavailable("", s(lastError));
    return false;
  }
  /** a, b = {persistent_account_id, name, type, subtype, mask, inst_name, inst_id}. Strict: this decides which row is deleted. */
  function sameRealAccount(a, b) {
    const pa = s(a.persistent_account_id).trim(), pb = s(b.persistent_account_id).trim();
    if (pa && pb) return pa === pb;
    const mask = s(a.mask).trim();
    return Boolean(mask) && eq(a.mask, b.mask) && sameInstitution(a.inst_name, a.inst_id, b.inst_name, b.inst_id)
      && eq(a.type, b.type) && eq(a.subtype, b.subtype) && eq(a.name, b.name);
  }
  /** rows = [{key, linked, healthy, weight, synced, linked_at}] -> key. linked, healthy, history weight, synced, newest link, highest key. */
  function pickKeeper(rows) {
    if (!rows || !rows.length) return null;
    const rank = (r) => [r.linked ? 1 : 0, r.healthy ? 1 : 0, Number(r.weight || 0), r.synced ? 1 : 0, cleanTs(r.linked_at), typeof r.key === "number" ? r.key : 0];
    const cmp = (x, y) => { for (let i = 0; i < x.length; i++) { if (x[i] < y[i]) return -1; if (x[i] > y[i]) return 1; } return 0; };
    let best = rows[0];
    for (const r of rows) if (cmp(rank(r), rank(best)) > 0) best = r;
    return best.key;
  }
  /** owner, incoming = {linked_at, status}. A fresh Link always may; a synced bundle only when provably newer, or the owner is broken. */
  function mayTakeOver(owner, incoming, via) {
    if ((via || "bundle") === "link") return true;
    const oAt = cleanTs(owner && owner.linked_at), iAt = cleanTs(incoming && incoming.linked_at);
    if (iAt && iAt > oAt) return true;
    return s(owner && owner.status).trim().toLowerCase() === "needs_relink" && (s(incoming && incoming.status).trim().toLowerCase() || "active") === "active";
  }
  const txCents = (v) => { const n = Number(v || 0); return Number.isFinite(n) ? Math.round(Math.abs(n) * 100) : 0; };
  const txDesc = (v) => s(v).toLowerCase().replace(/[^a-z0-9]+/g, "");
  /** An older row that is the same transaction under a different Plaid id. -> existing id | null */
  function findAdoptable(newTx, existing, claimed, returnedIds) {
    const done = new Set((claimed || []).map((c) => s(c)));
    const live = new Set((returnedIds || []).map((x) => s(x)));
    const nid = s(newTx.external_id);
    const keyOf = (r) => `${s(r.date).slice(0, 10)}|${txCents(r.amount)}|${s(r.type).toLowerCase()}|${txDesc(r.description)}`;
    const key = keyOf(newTx);
    for (const r of existing || []) {
      if (done.has(s(r.id))) continue;
      const rid = s(r.external_id);
      if (rid === nid || live.has(rid)) continue;
      if (keyOf(r) === key) return r.id;
    }
    return null;
  }

  /** pa = {name, type, subtype, mask}; locals = [{id, name, institution, type, mask, is_active}]; taken = local ids already owned -> id | null */
  function matchLocalAccount(pa, instName, locals, taken) {
    const takenSet = new Set((taken || []).map((t) => s(t)));
    const ltype = localTypeFor(pa.type, pa.subtype);
    const mask = s(pa.mask).trim();
    const name = s(pa.name).trim();
    let cands = locals.filter((a) => !takenSet.has(s(a.id))
      && Number(a.is_active === null || a.is_active === undefined ? 1 : a.is_active) === 1
      && sameInstitution(instName, "", a.institution, "")
      && eq(a.type, ltype)
      && (mask ? eq(a.mask, mask) : true));
    const named = (a) => {
      const an = s(a.name).trim().toLowerCase(), base = name.toLowerCase();
      return Boolean(base) && (an === base || an === `${base} (••${mask})`.toLowerCase());
    };
    if (cands.length > 1 || (cands.length === 1 && !mask)) cands = cands.filter(named);
    return cands.length === 1 ? cands[0].id : null;
  }

  /**
   * Display only: tells the user which connections to keep and which are safe to disconnect.
   * enrs = [{id?, institution_name, status, last_error, accounts:[{local_account_id, sync_enabled, last_four, type, subtype, last_synced_at}], linked_at|created_at}]
   * Returns one entry per input, same order: {verdict: working|reconnect|extra, keep, label, hint, linked, total, dupAccounts, group}.
   * "extra" = nothing uses it any more (old copy, no accounts, or a second connection to a bank whose accounts all live on another one).
   */
  function describeConnections(enrs) {
    const list = Array.isArray(enrs) ? enrs : [];
    const info = list.map((e, i) => {
      const accs = Array.isArray(e.accounts) ? e.accounts : [];
      const linked = accs.filter((a) => a && a.local_account_id).length;
      const seen = new Map(); let dup = 0;
      accs.forEach((a) => {
        const k = [s(a.type), s(a.subtype), s(a.last_four)].join("|").toLowerCase();
        if (!s(a.last_four).trim()) return;
        seen.set(k, (seen.get(k) || 0) + 1);
      });
      seen.forEach((n) => { if (n > 1) dup += n - 1; });
      return { i, e, accs, linked, dup, healthy: enrollmentHealthy(e.status, e.last_error), group: normInst(e.institution_name) };
    });
    const byGroup = new Map();
    info.forEach((x) => { if (!byGroup.has(x.group)) byGroup.set(x.group, []); byGroup.get(x.group).push(x); });
    const keeperOf = new Map();
    byGroup.forEach((rows, g) => {
      const key = pickKeeper(rows.map((x) => ({ key: x.i, linked: x.linked > 0, healthy: x.healthy && s(x.e.status) !== "replaced", weight: x.linked,
        synced: x.accs.some((a) => s(a.last_synced_at)), linked_at: x.e.linked_at || "" })));
      keeperOf.set(g, key);
    });
    return info.map((x) => {
      const st = s(x.e.status).toLowerCase();
      const sibs = byGroup.get(x.group).length;
      const isKeeper = keeperOf.get(x.group) === x.i;
      const base = { linked: x.linked, total: x.accs.length, dupAccounts: x.dup, group: x.group, siblings: sibs };
      if (st === "replaced") return { ...base, verdict: "extra", keep: false, label: "Old copy · safe to disconnect", hint: "A newer connection to this bank took over its accounts. Nothing uses this one." };
      if (!x.accs.length) return { ...base, verdict: "extra", keep: false, label: "Empty · safe to disconnect", hint: "No accounts are left on this connection. Your accounts and history are on another connection." };
      if (sibs > 1 && !isKeeper && x.linked === 0) return { ...base, verdict: "extra", keep: false, label: "Extra copy · safe to disconnect", hint: "None of its accounts are linked to yours. The same accounts are on the connection marked Keep." };
      if (!x.healthy) return { ...base, verdict: "reconnect", keep: isKeeper, label: "Needs reconnect", hint: "The bank asked you to sign in again. Reconnect keeps your accounts and history." };
      const keepNote = sibs > 1 && isKeeper ? "Keep this one. " : "";
      return { ...base, verdict: "working", keep: true, label: sibs > 1 && isKeeper ? "Working · keep" : "Working", hint: `${keepNote}${x.linked} of ${x.accs.length} account${x.accs.length === 1 ? "" : "s"} linked to yours${x.dup ? `; ${x.dup} look${x.dup === 1 ? "s" : ""} like a copy` : ""}.` };
    });
  }

  const api = {
    hasProduct, isProductUnavailable, normInst, sameInstitution, localTypeFor, matchPlaidRow, matchLocalAccount,
    cleanTs, enrollmentHealthy, describeConnections, sameRealAccount, pickKeeper, mayTakeOver, findAdoptable, PRODUCT_UNAVAILABLE_CODES,
  };
  root.LL_PLAIDRULES = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
