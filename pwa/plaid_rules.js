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

  const api = { hasProduct, isProductUnavailable, normInst, sameInstitution, localTypeFor, matchPlaidRow, matchLocalAccount, PRODUCT_UNAVAILABLE_CODES };
  root.LL_PLAIDRULES = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
