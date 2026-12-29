/* Shared iPhone Shortcut inbox normalizer (desktop + Mobile PWA).
 * Pure data → data (no DOM, no network, no storage) so both importers and the unit tests use ONE set of rules:
 * field aliases, unit conversion, duration parsing, date resolution and de-dup keys.
 * Missing/empty fields are never written (so a steps-only Shortcut only touches `steps`); 0 is a real value. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.LL_SCINGEST = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : null), function () {
  "use strict";

  const KIND_OK = new Set(["health", "transaction", "balance", "medication", "reminder", "note", "shift", "gig", "workout", "run", "generic"]);
  const KG_TO_LB = 2.20462, G_TO_LB = 1 / 453.592, ML_TO_OZ = 0.033814, L_TO_OZ = 33.814, KM_TO_MI = 0.621371, M_TO_FT = 3.28084, M_TO_MI = 0.000621371;

  const has = (v) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");
  function num(v) {
    if (!has(v)) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    const cleaned = String(v).replace(/,/g, "").replace(/[^0-9.+-]/g, "");
    if (!/\d/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  const first = (p, keys) => { for (const k of keys) { const n = num(p[k]); if (n !== null) return { k, n }; } return null; };
  const r1 = (n) => Math.round(n * 10) / 10;
  const r2 = (n) => Math.round(n * 100) / 100;
  const str = (v, max) => String(has(v) ? v : "").trim().slice(0, max);

  /** "0:35:12" | "35:12" | "35" | 2112 -> seconds (a bare number is taken as seconds); null if unparseable. */
  function parseDurationSec(v) {
    if (!has(v)) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    const s = String(v).trim();
    if (s.includes(":")) {
      const parts = s.split(":").map((x) => Number(x));
      if (parts.some((x) => !Number.isFinite(x))) return null;
      return parts.reduce((acc, x) => acc * 60 + x, 0);
    }
    return num(s);
  }

  /** Local YYYY-MM-DD for an inbox timestamp (server stamps UTC). */
  function localDay(iso) {
    const raw = String(iso || "").trim();
    if (!raw) return "";
    const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : raw.replace(" ", "T") + "Z");
    if (Number.isNaN(d.getTime())) return "";
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function todayStr(now) {
    const d = now || new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function resolveDate(item, p, opts) {
    const o = opts || {};
    const d = str(p.date, 10) || (has(p.timestamp) ? String(p.timestamp).slice(0, 10) : "") || (o.localDay || localDay)(item && item.created_at) || o.today || todayStr();
    return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : (o.today || todayStr());
  }

  /** Effective kind: an old server stores unknown kinds (e.g. "run") as "generic" but keeps payload.kind. */
  function effectiveKind(item) {
    const k = String((item && item.kind) || "generic").toLowerCase();
    const p = (item && item.payload) || {};
    const pk = String(p.kind || "").toLowerCase();
    if (k === "generic" && pk && pk !== "generic" && KIND_OK.has(pk)) return pk;
    return KIND_OK.has(k) ? k : "generic";
  }

  function workoutType(raw) {
    const t = String(raw || "").toLowerCase();
    return t.includes("run") || t.includes("jog") ? "running"
      : t.includes("walk") || t.includes("hik") ? "walking"
      : t.includes("cycl") || t.includes("bike") ? "cycling"
      : t.includes("swim") ? "swimming"
      : t.includes("yoga") || t.includes("stretch") || t.includes("mobil") ? "mobility"
      : t.includes("strength") || t.includes("lift") || t.includes("train") || t.includes("function") || t.includes("core") ? "strength"
      : "cardio";
  }

  // ── health → wellness_daily (partial patch: only keys that were actually sent) ──
  function health(p, date) {
    const row = { date };
    let n;
    if ((n = first(p, ["steps"])) !== null) row.steps = Math.round(n.n);
    if ((n = first(p, ["sleep_hours", "sleep"])) !== null) row.sleep_hours = r1(n.n);
    else if ((n = first(p, ["sleep_minutes", "sleep_mins", "sleep_min"])) !== null) row.sleep_hours = r1(n.n / 60);
    if ((n = first(p, ["weight_lbs", "weight_lb", "weight"])) !== null) row.weight_lbs = r1(n.n);
    else if ((n = first(p, ["weight_kg"])) !== null) row.weight_lbs = r1(n.n * KG_TO_LB);
    else if ((n = first(p, ["weight_g"])) !== null) row.weight_lbs = r1(n.n * G_TO_LB);
    if ((n = first(p, ["water_oz"])) !== null) row.water_oz = Math.round(n.n);
    else if ((n = first(p, ["water_ml"])) !== null) row.water_oz = Math.round(n.n * ML_TO_OZ);
    else if ((n = first(p, ["water_l"])) !== null) row.water_oz = Math.round(n.n * L_TO_OZ);
    if ((n = first(p, ["resting_hr", "resting_heart_rate"])) !== null) row.resting_hr = Math.round(n.n);
    if ((n = first(p, ["active_calories", "active_energy", "active_kcal"])) !== null) row.active_calories = Math.round(n.n);
    ["energy", "mood", "soreness"].forEach((k) => { const v = first(p, [k]); if (v !== null && v.n >= 1 && v.n <= 5) row[k] = Math.round(v.n); });
    if (has(p.notes)) row.notes = str(p.notes, 300);
    return row;
  }

  function distanceMi(p) {
    let n;
    if ((n = first(p, ["distance_mi", "miles", "distance"])) !== null) return n.n;
    if ((n = first(p, ["distance_km", "km"])) !== null) return n.n * KM_TO_MI;
    if ((n = first(p, ["distance_m"])) !== null) return n.n * M_TO_MI;
    return null;
  }
  function durationSec(p) {
    let n;
    if ((n = first(p, ["duration_sec", "duration_secs", "seconds"])) !== null) return n.n;
    if ((n = first(p, ["duration_mins", "duration_min", "minutes"])) !== null) return n.n * 60;
    if (has(p.duration)) return parseDurationSec(p.duration);
    return null;
  }

  // ── workout → wellness_workouts ──
  function workout(p, date) {
    const rawT = str(p.type || p.workout_type || p.title, 60) || "Workout";
    const secs = durationSec(p);
    const mins = secs !== null ? Math.max(1, Math.round(secs / 60)) : 0;
    const mi = distanceMi(p);
    const row = {
      date,
      workout_type: workoutType(rawT),
      title: str(p.title, 80) || rawT,
      duration_mins: mins,
      intensity: str(p.intensity, 24) || "moderate",
      notes: str(p.notes, 300) || "Imported via iPhone Shortcut",
    };
    if (mi !== null && mi > 0) row.distance_mi = r2(mi);
    const cal = first(p, ["calories", "active_calories"]);
    if (cal !== null) row.calories = Math.round(cal.n);
    const eff = first(p, ["effort"]);
    if (eff !== null && eff.n >= 1 && eff.n <= 10) row.effort = Math.round(eff.n);
    return row;
  }

  // ── run → runs (needs distance > 0 AND duration > 0, otherwise it falls back to a workout) ──
  function run(p, date) {
    const mi = distanceMi(p);
    const secs = durationSec(p);
    if (mi === null || secs === null || !(mi > 0) || !(secs > 0)) return null;
    const dur = Math.round(secs);
    const dist = r2(mi);
    const start = str(p.start_time, 40);
    const row = {
      date,
      start_time: start,
      title: str(p.title, 80) || "Run",
      run_type: str(p.run_type, 24) || "easy",
      distance_mi: dist,
      duration_sec: dur,
      pace_sec_per_mi: r1(dur / dist),
      source: "ios_shortcut",
      notes: str(p.notes, 300) || "Imported via iPhone Shortcut",
      import_hash: `ios_sc:${date}|${start}|${dist.toFixed(2)}|${dur}`,
    };
    let n;
    if ((n = first(p, ["avg_hr", "average_hr", "avg_heart_rate"])) !== null) row.avg_hr = Math.round(n.n);
    if ((n = first(p, ["max_hr", "max_heart_rate"])) !== null) row.max_hr = Math.round(n.n);
    if ((n = first(p, ["avg_cadence", "cadence"])) !== null) row.avg_cadence = Math.round(n.n);
    if ((n = first(p, ["elevation_gain_ft", "elevation_ft"])) !== null) row.elevation_gain_ft = Math.round(n.n);
    else if ((n = first(p, ["elevation_m", "elevation_gain_m"])) !== null) row.elevation_gain_ft = Math.round(n.n * M_TO_FT);
    if ((n = first(p, ["calories", "active_calories"])) !== null) row.calories = Math.round(n.n);
    if ((n = first(p, ["effort_rpe", "effort"])) !== null && n.n >= 1 && n.n <= 10) row.effort_rpe = Math.round(n.n);
    return row;
  }

  /**
   * normalize(item, opts) -> { kind, table, row, dedupKey?, fallback? }
   *   item = { kind, payload, created_at }, opts = { today, localDay }
   * table is one of wellness_daily | wellness_workouts | runs for the health kinds; other kinds return
   * { kind, table: null } so the caller's own branch (transactions, meds, notes, ...) handles them.
   */
  function normalize(item, opts) {
    const p = (item && item.payload) || {};
    const kind = effectiveKind(item);
    const date = resolveDate(item, p, opts);
    if (kind === "health") return { kind, table: "wellness_daily", row: health(p, date) };
    if (kind === "workout") {
      const row = workout(p, date);
      return { kind, table: "wellness_workouts", row, dedupKey: `${date}|${row.title.toLowerCase()}|${row.duration_mins}` };
    }
    if (kind === "run") {
      const r = run(p, date);
      if (r) return { kind, table: "runs", row: r, dedupKey: r.import_hash };
      const row = workout({ ...p, type: p.type || "Running", title: p.title || "Run" }, date);
      return { kind: "workout", table: "wellness_workouts", row, dedupKey: `${date}|${row.title.toLowerCase()}|${row.duration_mins}`, fallback: true };
    }
    return { kind, table: null, row: null, date };
  }

  /** A short human summary for the wizard's "We got it: …" line. */
  function describe(item) {
    const p = (item && item.payload) || {};
    const kind = effectiveKind(item);
    const fmtDur = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };
    if (kind === "health") {
      const r = health(p, "");
      const bits = [];
      if (r.steps != null) bits.push(`${r.steps.toLocaleString("en-US")} steps`);
      if (r.sleep_hours != null) bits.push(`${r.sleep_hours} h sleep`);
      if (r.weight_lbs != null) bits.push(`${r.weight_lbs} lb`);
      if (r.resting_hr != null) bits.push(`${r.resting_hr} bpm resting`);
      if (r.active_calories != null) bits.push(`${r.active_calories} active kcal`);
      if (r.water_oz != null) bits.push(`${r.water_oz} oz water`);
      return bits.length ? bits.join(" · ") : "a health entry";
    }
    if (kind === "run") {
      const r = run(p, "");
      return r ? `${r.distance_mi} mi in ${fmtDur(r.duration_sec)}` : "a run";
    }
    if (kind === "workout") return String(p.type || p.title || "a workout");
    if (kind === "transaction") return `${p.merchant || "a purchase"}${p.amount != null ? ` ($${Number(p.amount).toFixed(2)})` : ""}`;
    if (kind === "medication") return String(p.name || "a medication log");
    return `a ${kind || "new"} item`;
  }

  return { normalize, describe, effectiveKind, parseDurationSec, localDay, todayStr, workoutType, KIND_OK: Array.from(KIND_OK) };
});
