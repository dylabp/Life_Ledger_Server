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
  root.LL_EFFORT = { label, intensityFor, sliderHtml, wire };
})(typeof window !== "undefined" ? window : globalThis);
