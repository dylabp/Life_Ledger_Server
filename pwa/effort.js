/* LifeLedger — workout effort rating (1–10), like Apple Fitness' Effort slider. Pure helpers shared by desktop and mobile.
 * window.LL_EFFORT: label(n), intensityFor(n), sliderHtml(opts), wire(root) */
(function (root) {
  "use strict";
  const LABELS = ["", "Very easy", "Easy", "Easy", "Moderate", "Moderate", "Moderate", "Hard", "Hard", "All out", "All out"];
  const label = (n) => LABELS[Math.max(0, Math.min(10, Math.round(Number(n) || 0)))] || "";
  // Keeps the older low/moderate/high/max intensity field in step with the slider so existing charts and lists still work.
  const intensityFor = (n) => { n = Number(n) || 0; return n <= 3 ? "low" : n <= 6 ? "moderate" : n <= 8 ? "high" : "max"; };
  function sliderHtml(o) {
    const v = Number(o && o.value) || 5, id = (o && o.id) || "effort-slider";
    return `<div class="ll-effort" data-effort-wrap>
      <div style="display:flex;justify-content:space-between;align-items:baseline"><span class="ll-effort-val" data-effort-val>${v} · ${label(v)}</span><span class="muted" style="font-size:11.5px">How hard did it feel?</span></div>
      <input type="range" min="1" max="10" step="1" value="${v}" id="${id}" name="effort" data-effort-input style="width:100%" />
      <div style="display:flex;justify-content:space-between;font-size:10.5px;opacity:.65"><span>Easy</span><span>Moderate</span><span>Hard</span><span>All out</span></div>
      <input type="hidden" name="intensity" value="${intensityFor(v)}" data-effort-intensity />
    </div>`;
  }
  // Call after the form is in the DOM: keeps the label and hidden intensity in sync as the slider moves.
  function wire(scope) {
    (scope || document).querySelectorAll("[data-effort-wrap]").forEach((w) => {
      const inp = w.querySelector("[data-effort-input]"), val = w.querySelector("[data-effort-val]"), it = w.querySelector("[data-effort-intensity]");
      if (!inp) return;
      const upd = () => { val.textContent = `${inp.value} · ${label(inp.value)}`; if (it) it.value = intensityFor(inp.value); };
      inp.addEventListener("input", upd); upd();
    });
  }
  /** Tiny read-only effort bar (1-10) for list rows. */
  function bar(n) {
    const v = Math.max(0, Math.min(10, Number(n) || 0));
    if (!v) return "";
    const col = v >= 9 ? "#ef4444" : v >= 7 ? "#f59e0b" : v >= 4 ? "#22c55e" : "#60a5fa";
    return `<span title="Effort ${v}/10" aria-label="Effort ${v} of 10" style="display:inline-block;vertical-align:middle;width:44px;height:6px;border-radius:3px;background:rgba(128,128,128,.25);overflow:hidden"><span style="display:block;height:100%;width:${v * 10}%;background:${col}"></span></span>`;
  }
  /** Average effort over the last `days` days -> number (1 decimal) or null. rows need {date, effort}. */
  function avg(rows, days, todayIso) {
    const d = new Date(todayIso + "T00:00:00"); d.setDate(d.getDate() - days);
    const from = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const r = (rows || []).filter((w) => Number(w.effort) > 0 && String(w.date) >= from).map((w) => Number(w.effort));
    return r.length ? Math.round((r.reduce((a, b) => a + b, 0) / r.length) * 10) / 10 : null;
  }
  root.LL_EFFORT = { label, intensityFor, sliderHtml, wire, bar, avg };
})(typeof window !== "undefined" ? window : globalThis);
