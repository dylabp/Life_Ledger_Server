/* LifeLedger Disc Golf Flight Path & Range Helper
 * Off by default (`dg_flight_helper_enabled`). Shows first & second flight
 * direction (Turn -> Fade), estimated distance range, and a mini flight-path
 * SVG arc based on flight numbers, stability override, and throw style.
 */
(function () {
  "use strict";

  const GEAR_CATS = new Set([
    "mini_marker", "towel", "retriever", "grip_bag", "rangefinder",
    "umbrella", "stool", "accessory",
  ]);

  const THROW_STYLES = [
    ["rhbh", "RHBH (Right Backhand)"],
    ["lhbh", "LHBH (Left Backhand)"],
    ["rhfh", "RHFH (Right Forehand)"],
    ["lhfh", "LHFH (Left Forehand)"],
  ];

  function toNum(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function round5(n) {
    return Math.round(n / 5) * 5;
  }

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function computeRange(speed, glide) {
    if (speed === null) return null;
    const sp = Math.max(1, Math.min(15, speed));
    const gl = glide === null ? 4 : Math.max(1, Math.min(7, glide));
    // Smooth curve matching typical rec -> intermediate arm speeds
    const baseMin = 135 + Math.pow(sp - 1, 0.78) * 26 + (gl - 4) * 9;
    const baseMax = 200 + Math.pow(sp - 1, 0.80) * 32 + (gl - 4) * 12;
    const mn = round5(Math.max(80, baseMin));
    const mx = round5(Math.max(mn + 30, baseMax));
    return { min: mn, max: mx, label: `~${mn}–${mx} ft` };
  }

  function renderFlightSvg(turnEff, fadeEff, rightOnTurn) {
    // Coords in 26x36 viewBox: tee at bottom center (13, 32)
    const dir = rightOnTurn ? 1 : -1;
    const midShift = Math.max(-9, Math.min(9, -turnEff * 2.5)) * dir;
    const endShift = Math.max(-10, Math.min(10, midShift - fadeEff * 2.8 * dir));
    const cx1 = 13 + midShift * 1.15;
    const cx2 = 13 + midShift * 1.25;
    const ex = 13 + endShift;
    const col = turnEff <= -2 ? "#38bdf8" : fadeEff >= 3 ? "#f87171" : "#34d399";
    return `<svg class="dg-fh-svg" viewBox="0 0 26 36" width="22" height="30" aria-hidden="true">` +
      `<line x1="13" y1="32" x2="13" y2="4" stroke="currentColor" stroke-opacity="0.16" stroke-dasharray="2 2" stroke-width="1"/>` +
      `<path d="M 13 32 C ${cx1.toFixed(1)} 23, ${cx2.toFixed(1)} 13, ${ex.toFixed(1)} 5" fill="none" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/>` +
      `<circle cx="13" cy="32" r="2.2" fill="currentColor" fill-opacity="0.45"/>` +
      `<circle cx="${ex.toFixed(1)}" cy="5" r="2.3" fill="${col}"/>` +
      `</svg>`;
  }

  function compute(disc, throwStyle) {
    if (!disc) return { available: false };
    const cat = String(disc.category_override || disc.category || disc.disc_type || "").toLowerCase();
    if (disc.is_gear || GEAR_CATS.has(cat)) return { available: false };

    const sp = toNum(disc.speed);
    const gl = toNum(disc.glide);
    const tn = toNum(disc.turn);
    const fd = toNum(disc.fade);
    const ov = String(disc.stability_override || "").trim();
    const hasTF = tn !== null || fd !== null;

    if (sp === null && !hasTF && !ov) {
      return { available: false, unlisted: true };
    }

    const style = String(throwStyle || "rhbh").toLowerCase();
    // RHBH and LHFH turn Right & fade Left; LHBH and RHFH mirror
    const rightOnTurn = style === "rhbh" || style === "lhfh";
    const tWord = rightOnTurn ? "Right" : "Left";
    const tArr = rightOnTurn ? "→" : "←";
    const fWord = rightOnTurn ? "Left" : "Right";
    const fArr = rightOnTurn ? "←" : "→";

    let turnEff = tn !== null ? tn : 0;
    let fadeEff = fd !== null ? fd : (hasTF ? 0 : 1);
    let overrideApplied = false;

    if (ov === "Understable") {
      overrideApplied = true;
      turnEff = hasTF ? Math.min(turnEff - 1.5, -1.5) : -2.5;
      fadeEff = hasTF ? Math.max(0.5, fadeEff - 1.0) : 1.0;
    } else if (ov === "Overstable") {
      overrideApplied = true;
      turnEff = hasTF ? Math.max(turnEff + 1.0, 0) : 0;
      fadeEff = hasTF ? Math.max(fadeEff + 1.0, 2.5) : 3.0;
    } else if (ov === "Stable / Neutral") {
      overrideApplied = true;
      turnEff = hasTF ? Math.max(-1, Math.min(0, turnEff)) : -0.5;
      fadeEff = hasTF ? Math.max(0.5, Math.min(1.5, fadeEff)) : 1.0;
    }

    let firstDir = "";
    if (turnEff <= -2.5) firstDir = `${tArr}${tArr} Strong ${tWord}`;
    else if (turnEff <= -1.25) firstDir = `${tArr} ${tWord}`;
    else if (turnEff <= -0.5) firstDir = `${tArr} Slight ${tWord}`;
    else if (turnEff >= 0.5) firstDir = `${fArr} Holds / Early ${fWord}`;
    else firstDir = "Straight";

    let secondDir = "";
    if (fadeEff >= 3.0) secondDir = `${fArr} Hard ${fWord}`;
    else if (fadeEff >= 1.5) secondDir = `${fArr} ${fWord}`;
    else if (fadeEff >= 0.5) secondDir = `${fArr} Soft ${fWord}`;
    else secondDir = "Straight finish";

    let summary = "";
    if (hasTF || ov) {
      if (firstDir === "Straight" && secondDir === "Straight finish") {
        summary = "Straight flight & finish";
      } else if (firstDir === "Straight") {
        summary = `Straight, then ${secondDir}`;
      } else if (secondDir === "Straight finish") {
        summary = `${firstDir}, straight finish`;
      } else {
        summary = `${firstDir}, then ${secondDir}`;
      }
    } else {
      summary = "Turn/fade unlisted";
    }

    const range = computeRange(sp, gl);
    const svg = (hasTF || ov) ? renderFlightSvg(turnEff, fadeEff, rightOnTurn) : "";
    const parts = [summary];
    if (range) parts.push(range.label);
    return {
      available: true,
      style,
      overrideApplied,
      overrideLabel: overrideApplied ? ov : "",
      firstDir,
      secondDir,
      summary,
      range,
      svg,
      badgeText: parts.join(" • "),
    };
  }

  function renderHtml(disc, throwStyle, compact) {
    const info = compute(disc, throwStyle);
    if (!info.available) return "";
    const ovTag = info.overrideApplied ? ` <span class="dg-fh-ov" title="Adjusted for Stability Override">(${esc(info.overrideLabel)}*)</span>` : "";
    if (compact) {
      return `<div class="dg-fh-row">${info.svg}<div class="dg-fh-txt"><strong>${esc(info.summary)}</strong>${ovTag}${info.range ? `<span class="dg-fh-rng"> • ${esc(info.range.label)}</span>` : ""}</div></div>`;
    }
    const styleLbl = String(info.style || "rhbh").toUpperCase();
    return `<div class="dg-fh-card">${info.svg}<div class="dg-fh-txt"><div class="dg-fh-line"><strong>${esc(info.summary)}</strong>${ovTag}</div><div class="dg-fh-meta">${info.range ? `Est. ${esc(info.range.label)} • ` : ""}${esc(styleLbl)} guide</div></div></div>`;
  }

  window.LifeLedgerFlightHelper = {
    THROW_STYLES,
    compute,
    computeRange,
    renderHtml,
  };
})();
