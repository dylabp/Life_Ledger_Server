/* LifeLedger — Shopping List trip-estimate + price-history rules (a pure port of backend/shopping.py).
 *
 * window.LL_SHOPPRICE: itemKey, estimateTrip, suggestPrice, compareStores, tripStats, cleanUrl, cleanUpc.
 * Nothing here touches accounts or transactions; no DOM, no storage. Used by the mobile PWA (the desktop gets the same numbers
 * from the Python backend).
 *
 * KEEP IN STEP with backend/shopping.py (tests/test_shopping_prices.py runs the same fixtures through both).
 * Sums are plain loops and round2 is floor(x*100+0.5+1e-9)/100 on purpose, so both languages agree to the cent.
 */
(function (root) {
  "use strict";

  function round2(x) {
    const v = Number(x);
    if (!isFinite(v)) return 0;
    return Math.floor(v * 100 + 0.5 + 1e-9) / 100;
  }
  function num(x, dflt) {
    if (dflt === undefined) dflt = 0;
    if (x === null || x === undefined || x === "") return dflt;
    const v = Number(x);
    return isFinite(v) ? v : dflt;
  }

  function itemKey(name) {
    const raw = String(name === null || name === undefined ? "" : name);
    const s = raw.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!s) return raw.trim().toLowerCase();
    const words = s.split(" ");
    const w = words[words.length - 1];
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) words[words.length - 1] = w.slice(0, -1);
    return words.join(" ");
  }

  function itemQty(it) { const q = num(it && it.quantity, 0); return q > 0 ? q : 1; }
  function itemPrice(it) { const p = num(it && it.est_price, 0); return p > 0 ? p : 0; }
  function itemLine(it) { return itemPrice(it) * itemQty(it); }
  function itemTaxable(it) {
    const v = it ? it.taxable : null;
    if (v === null || v === undefined) return true;
    const t = String(v).trim().toLowerCase();
    return !(t === "0" || t === "false" || t === "");
  }
  function sumLines(items) { let t = 0; (items || []).forEach((it) => { t += itemLine(it); }); return t; }

  function estimateTrip(items, taxRate, bufferPct) {
    items = items || [];
    const rate = Math.min(100, Math.max(0, num(taxRate, 0)));
    const buf = Math.min(100, Math.max(0, num(bufferPct, 0)));
    let subtotal = 0, taxableSub = 0, priced = 0;
    items.forEach((it) => {
      const line = itemLine(it);
      if (line > 0) {
        priced += 1;
        subtotal += line;
        if (itemTaxable(it)) taxableSub += line;
      }
    });
    const tax = taxableSub * rate / 100;
    const buffer = (subtotal + tax) * buf / 100;
    return {
      subtotal: round2(subtotal), taxable_subtotal: round2(taxableSub), tax: round2(tax), buffer: round2(buffer),
      total: round2(subtotal + tax + buffer), tax_rate: rate, buffer_pct: buf,
      priced: priced, unpriced: items.length - priced, count: items.length,
    };
  }

  function histSorted(rows) {
    return (rows || []).filter((r) => num(r.unit_price, 0) > 0).sort((a, b) => {
      const da = String(a.observed_date || ""), db = String(b.observed_date || "");
      if (da < db) return -1;
      if (da > db) return 1;
      return Math.trunc(num(a.id, 0)) - Math.trunc(num(b.id, 0));
    });
  }

  function suggestPrice(history, name, store) {
    const key = itemKey(name);
    if (!key) return null;
    const rows = histSorted((history || []).filter((r) => String(r.item_key || "") === key));
    if (!rows.length) return null;
    const st = String(store || "").trim().toLowerCase();
    if (st) {
      const at = rows.filter((r) => String(r.store || "").trim().toLowerCase() === st);
      if (at.length) {
        const r = at[at.length - 1];
        return { price: round2(r.unit_price), store: r.store || "", date: r.observed_date || "", basis: "store" };
      }
    }
    const last = rows.slice(-5);
    const vals = last.map((r) => num(r.unit_price, 0)).sort((a, b) => a - b);
    const n = vals.length;
    const med = n % 2 ? vals[Math.floor(n / 2)] : (vals[n / 2 - 1] + vals[n / 2]) / 2;
    return { price: round2(med), store: "", date: last[last.length - 1].observed_date || "", basis: "median" };
  }

  function compareStores(items, history) {
    items = items || [];
    const keys = items.map((it) => itemKey(it.name));
    const keyset = new Set(keys);
    const rows = histSorted((history || []).filter((r) => keyset.has(String(r.item_key || "")) && String(r.store || "").trim()));
    const latest = new Map();
    const names = new Map();
    rows.forEach((r) => {
      const sk = String(r.store).trim().toLowerCase();
      latest.set(sk + "\u0000" + String(r.item_key), r);
      names.set(sk, String(r.store).trim());
    });
    const out = [];
    names.forEach((label, sk) => {
      let total = 0, priced = 0;
      items.forEach((it, i) => {
        const r = latest.get(sk + "\u0000" + keys[i]);
        if (r) { total += num(r.unit_price, 0) * itemQty(it); priced += 1; }
      });
      if (priced) {
        const n = items.length;
        out.push({ store: label, total: round2(total), priced: priced, count: n, coverage_pct: Math.floor(priced * 100 / n + 0.5) });
      }
    });
    out.sort((a, b) => (b.priced - a.priced) || (a.total - b.total) || (a.store.toLowerCase() < b.store.toLowerCase() ? -1 : a.store.toLowerCase() > b.store.toLowerCase() ? 1 : 0));
    return out;
  }

  function tripStats(trips) {
    trips = trips || [];
    const errs = [];
    trips.forEach((t) => {
      const a = t.actual_total, e = num(t.est_total, 0);
      if (a !== null && a !== undefined && a !== "" && num(a, 0) > 0 && e > 0) errs.push(Math.abs(num(a, 0) - e) / num(a, 0) * 100);
    });
    let avg = null;
    if (errs.length) { let s = 0; errs.forEach((x) => { s += x; }); avg = Math.floor(s / errs.length * 10 + 0.5) / 10; }
    return { trips: trips.length, with_receipt: errs.length, avg_error_pct: avg };
  }

  /* Only plain http(s) product links are kept (never javascript:/data: URLs). */
  function cleanUrl(raw) {
    const u = String(raw || "").trim().slice(0, 300);
    return /^https?:\/\/[^\s<>"']+$/i.test(u) ? u : "";
  }
  function cleanUpc(raw) { return String(raw || "").replace(/[^0-9]/g, "").slice(0, 32); }

  const api = { round2, itemKey, itemQty, itemPrice, itemLine, itemTaxable, sumLines, estimateTrip, suggestPrice, compareStores, tripStats, cleanUrl, cleanUpc };
  root.LL_SHOPPRICE = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
