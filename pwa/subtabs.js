/* LifeLedger Mobile: the in-app subtab bar (window.LLMSubtabs).
 *
 * One component for every "switch view inside this app" row (Disc Golf Rounds / Courses / People ..., School,
 * Vehicles, Health, Running, Money, Work ...). It is an underlined strip on a surface with a bottom divider, so it
 * reads as navigation. Filters, pickers and quick actions stay `.m-chip` buttons.
 *
 *   LLMSubtabs.html(items, opts) -> HTML string ("" when fewer than 2 tabs are visible)
 *     items: [{ label, attrs, active, badge, warn }]  falsy entries are skipped, so gates can stay inline
 *            attrs = trusted data-* attribute string built by the caller (same as the old chip templates)
 *            badge = count/text shown next to the label, warn = badge shown in red (overdue, pending)
 *     opts:  { label: "aria label", sticky: false, inset: false, cls: "" }
 *   LLMSubtabs.enhance(root) -> centre the active tab and toggle the edge fades on every bar under root
 *
 * Click handling stays with each page's existing delegated data-* listener; this file only draws the bar.
 */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function html(items, opts) {
    opts = opts || {};
    var list = (items || []).filter(function (it) { return it && it.label != null; });
    if (list.length < 2) return "";
    var cls = "m-subtabs" +
      (opts.sticky ? " m-subtabs--sticky" : "") +
      (opts.inset ? " m-subtabs--inset" : "") +
      (list.length <= 3 ? " m-subtabs--fit" : "") +
      (opts.cls ? " " + esc(opts.cls) : "");
    var tabs = list.map(function (it) {
      var badge = it.badge !== undefined && it.badge !== null && it.badge !== "" && it.badge !== false
        ? '<span class="m-subtab-badge' + (it.warn ? " warn" : "") + '">' + esc(it.badge) + "</span>"
        : "";
      return '<button type="button" role="tab" aria-selected="' + (it.active ? "true" : "false") + '" class="m-subtab' +
        (it.active ? " is-active" : "") + '" ' + (it.attrs || "") + ">" + esc(it.label) + badge + "</button>";
    }).join("");
    return '<nav class="' + cls + '" aria-label="' + esc(opts.label || "Sections") + '"><div class="m-subtabs-track" role="tablist">' + tabs + "</div></nav>";
  }

  function enhance(root) {
    var scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll(".m-subtabs").forEach(function (nav) {
      // Top of the page = nothing visible before it (or before its wrapper) inside <main>: tuck it flush under the header.
      var top = !nav.classList.contains("m-subtabs--inset");
      for (var node = nav; top && node; node = node.parentElement) {
        for (var p = node.previousElementSibling; p; p = p.previousElementSibling) if (p.offsetHeight > 0) { top = false; break; }
        if (node.parentElement && node.parentElement.classList.contains("m-main")) break;
        if (!node.parentElement) top = false;
      }
      nav.classList.toggle("m-subtabs--top", top);
      // Bleed to the screen edges by exactly the page padding of this layout (it differs per density/layout).
      var main = !nav.classList.contains("m-subtabs--inset") && nav.closest ? nav.closest(".m-main") : null;
      if (main && window.getComputedStyle) {
        var cs = window.getComputedStyle(main);
        var bleed = function (v) { v = parseFloat(v) || 0; return v > 24 ? 0 : v; };  // big gutters (side docks) never bleed
        nav.style.marginLeft = -bleed(cs.paddingLeft) + "px";
        nav.style.marginRight = -bleed(cs.paddingRight) + "px";
        nav.style.marginTop = top ? -(parseFloat(cs.paddingTop) || 0) + "px" : "";
      }
    });
    scope.querySelectorAll(".m-subtabs-track").forEach(function (track) {
      var upd = function () {
        track.dataset.moreR = track.scrollWidth - track.scrollLeft - track.clientWidth > 4 ? "1" : "";
        track.dataset.moreL = track.scrollLeft > 4 ? "1" : "";
      };
      if (!track.dataset.stInit) { track.dataset.stInit = "1"; track.addEventListener("scroll", upd, { passive: true }); }
      var act = track.querySelector(".m-subtab.is-active");
      if (act && track.scrollWidth > track.clientWidth + 4) {
        track.scrollLeft = Math.max(0, act.offsetLeft - (track.clientWidth - act.offsetWidth) / 2);
      }
      upd();
    });
  }

  window.LLMSubtabs = { html: html, enhance: enhance };
})();
