/* LifeLedger — vehicle service-history rules (a pure port of the helpers in backend/vehicle_service.py).
 *
 * window.LL_VEHRULES gives the mobile PWA the same "honest last done" logic as the desktop backend:
 *   effectiveLast(item)             real last service, else the tracking-start baseline (flagged estimated)
 *   isNewer(item, date, miles)      only a NEWER service moves an item's last-done; an item with none always accepts one
 *   recordMatchesItem(rec, item)    linked by maintenance_id, or (unlinked) the same normalised title
 *   latestRecordFor(item, records)  newest record that counts toward the item
 *   findSeedStamps(items, records)  ids whose last-done is a fake "done the day the car was added" stamp
 *   itemsStampedBy(items, rec)      items whose current last-done came from this record (recalc them if it changes)
 *   recomputeItem(item, records)    re-derive last-done from the newest remaining record (or clear it; baseline stays)
 * No DOM, no storage, no clock.
 *
 * KEEP IN STEP with backend/vehicle_service.py (tests/test_vehicle_history.py runs the same fixtures through both).
 */
(function (root) {
  "use strict";

  const d10 = (v) => String(v == null ? "" : v).trim().slice(0, 10);
  const toInt = (v) => {
    if (v == null || String(v).trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  };
  const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  function recordMatchesItem(rec, item) {
    if (rec.maintenance_id != null && rec.maintenance_id !== "") return toInt(rec.maintenance_id) === toInt(item.id);
    const t = norm(rec.title);
    return !!t && t === norm(item.name);
  }

  function effectiveLast(item) {
    const d = d10(item.last_done_date);
    if (d) return { date: d, miles: toInt(item.last_done_miles), estimated: false };
    const b = d10(item.baseline_date);
    if (b) return { date: b, miles: toInt(item.baseline_miles), estimated: true };
    return { date: "", miles: null, estimated: false };
  }

  function isNewer(item, dateS, miles) {
    const lastD = d10(item.last_done_date);
    const lastM = toInt(item.last_done_miles);
    if (!lastD) return true;
    if (dateS > lastD) return true;
    if (dateS < lastD) return false;
    return miles == null || lastM == null || miles >= lastM;
  }

  function latestRecordFor(item, records) {
    let best = null;
    for (const r of records) {
      if (String(r.vehicle_id) !== String(item.vehicle_id) || !d10(r.date) || !recordMatchesItem(r, item)) continue;
      if (!best) { best = r; continue; }
      const a = d10(r.date), b = d10(best.date);
      if (a > b || (a === b && (toInt(r.id) || 0) > (toInt(best.id) || 0))) best = r;
    }
    return best;
  }

  function dayGap(a, b) {
    const x = Date.parse(a + "T00:00:00Z"), y = Date.parse(b + "T00:00:00Z");
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return Math.abs(Math.round((x - y) / 86400000));
  }

  function findSeedStamps(items, records) {
    const groups = new Map();
    const key = (m, d, mi) => `${m.vehicle_id}|${d}|${mi}`;
    for (const m of items) {
      const d = d10(m.last_done_date), mi = toInt(m.last_done_miles);
      if (d && mi != null) groups.set(key(m, d, mi), (groups.get(key(m, d, mi)) || 0) + 1);
    }
    const out = [];
    for (const m of items) {
      const d = d10(m.last_done_date), mi = toInt(m.last_done_miles);
      if (!d || mi == null) continue;
      if (records.some((r) => String(r.vehicle_id) === String(m.vehicle_id) && d10(r.date) === d && recordMatchesItem(r, m))) continue; // a real service backs it
      const created = d10(m.created_at);
      const gap = created ? dayGap(d, created) : null;
      if ((groups.get(key(m, d, mi)) || 0) >= 2 || (gap != null && gap <= 1)) out.push(toInt(m.id));
    }
    return out;
  }

  function stampCameFrom(item, rec) {
    if (d10(item.last_done_date) !== d10(rec.date)) return false;
    const rm = toInt(rec.odometer), im = toInt(item.last_done_miles);
    return rm == null || im === rm;
  }

  function itemsStampedBy(items, rec) {
    return items
      .filter((m) => String(m.vehicle_id) === String(rec.vehicle_id) && recordMatchesItem(rec, m) && stampCameFrom(m, rec))
      .map((m) => toInt(m.id));
  }

  function recomputeItem(item, records) {
    const best = latestRecordFor(item, records);
    item.last_done_date = best ? d10(best.date) : null;
    item.last_done_miles = best ? toInt(best.odometer) : null;
    return item;
  }

  const api = { effectiveLast, isNewer, recordMatchesItem, latestRecordFor, findSeedStamps, itemsStampedBy, stampCameFrom, recomputeItem, norm };
  root.LL_VEHRULES = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
