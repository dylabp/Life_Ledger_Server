/* LifeLedger Zero-Dependency Satellite Map Pin & Tee Picker (Desktop)
 *
 * Uses HTML5 Canvas + standard Web Mercator slippy tiles:
 *   - Satellite: Esri World Imagery (no API key required)
 *   - Street:    OpenStreetMap (fallback toggle)
 * Supports drag-to-pan, scroll-wheel zoom, click-to-drop Tee/Pin markers,
 * live Haversine distance line, Prev/Next hole stepping, place/lat,lng search,
 * and browser GPS centering.
 */
(function (global) {
  "use strict";

  const TILE_SIZE = 256;
  const MIN_ZOOM = 3;
  const MAX_ZOOM = 21;
  const SAT_NATIVE_MAX_ZOOM = 18;
  const STR_NATIVE_MAX_ZOOM = 19;

  function _drawSlippyTiles(ctx, layer, zoom, topLeftX, topLeftY, w, h, getTile) {
    const nativeMax = layer === "street" ? STR_NATIVE_MAX_ZOOM : SAT_NATIVE_MAX_ZOOM;
    const tileZ = Math.min(zoom, nativeMax);
    const overScale = Math.pow(2, zoom - tileZ); // 1, 2, 4, 8
    const drawSize = TILE_SIZE * overScale;
    const startTx = Math.floor(topLeftX / drawSize);
    const endTx = Math.floor((topLeftX + w) / drawSize);
    const startTy = Math.floor(topLeftY / drawSize);
    const endTy = Math.floor((topLeftY + h) / drawSize);
    for (let ty = startTy; ty <= endTy; ty++) {
      for (let tx = startTx; tx <= endTx; tx++) {
        const t = getTile(layer, tileZ, tx, ty);
        if (t && t.loaded) {
          ctx.drawImage(
            t.img,
            Math.round(tx * drawSize - topLeftX),
            Math.round(ty * drawSize - topLeftY),
            Math.ceil(drawSize),
            Math.ceil(drawSize)
          );
        }
      }
    }
  }

  function latLngToWorld(lat, lng, z) {
    const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat)));
    const scale = TILE_SIZE * Math.pow(2, z);
    const x = ((Number(lng) + 180) / 360) * scale;
    const sinLat = Math.sin((clampedLat * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  function worldToLatLng(wx, wy, z) {
    const scale = TILE_SIZE * Math.pow(2, z);
    const lng = (wx / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lng };
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const p1 = (lat1 * Math.PI) / 180;
    const p2 = (lat2 * Math.PI) / 180;
    const dp = ((lat2 - lat1) * Math.PI) / 180;
    const dl = ((lng2 - lng1) * Math.PI) / 180;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  function tileUrl(layer, z, tx, ty) {
    if (layer === "street") {
      return `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`;
    }
    // Esri World Imagery expects /{z}/{y}/{x}
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
  }

  function round6(n) {
    return Math.round(Number(n) * 1000000) / 1000000;
  }

  /** Ground metres per screen pixel at this latitude / zoom (Web Mercator, 256 px tiles). */
  function metersPerPixel(lat, zoom) {
    return (40075016.686 * Math.cos((Number(lat) * Math.PI) / 180)) / (TILE_SIZE * Math.pow(2, Number(zoom)));
  }

  /* GPS fix quality gate (issue #139). A throw or pin is only saved from a FRESH fix that is accurate enough; the phone collects
   * samples (watchPosition + one-shot reads with maximumAge 0) and asks pick() what to use.
   *   samples: [{ lat, lng, accM, ts }]  ts = the fix's own timestamp (ms), NOT when we looked at it
   *   -> { status: "good" | "low" | "none", pos: { lat, lng, accM, ts } | null, n }
   * good = at least one fresh sample within goodM; the result averages the recent good samples taken from the same spot
   *        (weighted 1/acc^2) so one noisy sample never becomes a throw. low = only weak fresh samples: the best one.
   * none = nothing fresh (a cached or stale fix is never returned). */
  const gpsFix = {
    GOOD_M: 15,
    FRESH_MS: 5000,
    pick(samples, nowMs, o) {
      o = o || {};
      const goodM = Number(o.goodM) > 0 ? Number(o.goodM) : 15;
      const freshMs = o.freshMs == null ? 5000 : Number(o.freshMs);
      const valid = (Array.isArray(samples) ? samples : []).filter((x) =>
        x && isFinite(x.lat) && isFinite(x.lng) && isFinite(x.accM) && x.accM > 0 && isFinite(x.ts) && nowMs - x.ts <= freshMs);
      if (!valid.length) return { status: "none", pos: null, n: 0 };
      const good = valid.filter((x) => x.accM <= goodM);
      if (good.length) {
        const newest = Math.max.apply(null, good.map((x) => x.ts));
        const recent = good.filter((x) => newest - x.ts <= 4000);
        const best = recent.reduce((a, b) => (b.accM < a.accM ? b : a));
        const radius = Math.max(5, best.accM * 2);
        const cluster = recent.filter((x) => haversineMeters(x.lat, x.lng, best.lat, best.lng) <= radius);
        let wsum = 0, la = 0, ln = 0;
        cluster.forEach((x) => { const w = 1 / (x.accM * x.accM); wsum += w; la += x.lat * w; ln += x.lng * w; });
        return { status: "good", pos: { lat: round6(la / wsum), lng: round6(ln / wsum), accM: best.accM, ts: newest }, n: cluster.length };
      }
      const best = valid.reduce((a, b) => (b.accM < a.accM ? b : a));
      return { status: "low", pos: { lat: best.lat, lng: best.lng, accM: best.accM, ts: best.ts }, n: 1 };
    },
  };

  function openMapPicker(opts) {
    const holesCount = Math.max(1, Number(opts.holesCount || 18));
    let holeIdx = Math.max(0, Math.min(holesCount - 1, Number(opts.holeIdx || 0)));
    const distUnit = String(opts.distUnit || "ft").toLowerCase() === "m" ? "m" : "ft";
    const ensureEntry = opts.ensureHolePinEntry;
    const onApply = opts.onApply;
    const toast = opts.toast || function () {};
    const courseName = String(opts.courseName || "Course");

    let layer = "satellite"; // "satellite" | "street"
    let dropMode = opts.startMode === "tee" ? "tee" : "pin"; // "tee" | "pin"
    let center = { lat: 39.8283, lng: -98.5795 };
    let zoom = 4;
    const undoStack = [];
    const PIN_LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];

    const centerOnHole = (idx, allowFallback) => {
      const pe = ensureEntry(idx);
      const pos = (pe.positions && pe.positions[pe.active]) || {};
      if (pe.tee_lat != null && pe.tee_lng != null) {
        center = { lat: Number(pe.tee_lat), lng: Number(pe.tee_lng) };
        zoom = Math.max(zoom, 17);
        return true;
      }
      if (pos.lat != null && pos.lng != null) {
        center = { lat: Number(pos.lat), lng: Number(pos.lng) };
        zoom = Math.max(zoom, 17);
        return true;
      }
      if (!allowFallback) return false;
      for (let k = 0; k < holesCount; k++) {
        const e = ensureEntry(k);
        const p = (e.positions && e.positions[e.active]) || {};
        if (e.tee_lat != null && e.tee_lng != null) {
          center = { lat: Number(e.tee_lat), lng: Number(e.tee_lng) };
          zoom = 17;
          return true;
        }
        if (p.lat != null && p.lng != null) {
          center = { lat: Number(p.lat), lng: Number(p.lng) };
          zoom = 17;
          return true;
        }
      }
      return false;
    };
    const foundLocal = centerOnHole(holeIdx, true);

    const old = document.getElementById("ll-dg-map-overlay");
    if (old) old.remove();

    const overlay = document.createElement("div");
    overlay.id = "ll-dg-map-overlay";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:10050;background:rgba(5,9,18,0.84);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:12px";

    overlay.innerHTML = `
      <div style="width:min(1000px,100%);height:min(780px,94vh);background:var(--bg-card,#111827);border:1px solid var(--border,#273244);border-radius:16px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,0.55)">
        <div style="padding:10px 14px;border-bottom:1px solid var(--border,#273244);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0">
            <strong style="font-size:15px">🛰 ${courseName}</strong>
            <span id="llm-hole-badge" style="display:inline-flex;align-items:center;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:800;background:rgba(56,189,248,0.18);border:1px solid rgba(56,189,248,0.5);color:#bae6fd">Hole ${holeIdx + 1} / ${holesCount}</span>
            <span id="llm-dist-badge" style="font-size:12px;font-weight:700;color:#fde047"></span>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-shrink:0">
            <button type="button" class="btn btn-ghost btn-sm" id="llm-prev">‹ Prev</button>
            <button type="button" class="btn btn-ghost btn-sm" id="llm-next">Next ›</button>
            <button type="button" class="btn btn-ghost btn-sm" id="llm-close" aria-label="Close">✕</button>
          </div>
        </div>

        <div style="padding:7px 12px;border-bottom:1px solid var(--border-subtle,#1f2937);background:var(--surface-2,#0f172a);display:flex;flex-direction:column;gap:6px">
          <div id="llm-hole-strip" style="display:flex;gap:4px;overflow-x:auto;padding-bottom:2px"></div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <div style="display:flex;gap:4px;align-items:center">
              <button type="button" class="btn btn-sm" id="llm-mode-tee">🏁 Drop Tee</button>
              <button type="button" class="btn btn-sm" id="llm-mode-pin">🎯 Drop Pin A</button>
            </div>
            <div id="llm-tee-bar" style="display:flex;gap:3px;align-items:center"></div>
            <div id="llm-pin-bar" style="display:flex;gap:3px;align-items:center"></div>
            <div style="display:flex;gap:4px">
              <button type="button" class="btn btn-ghost btn-sm" id="llm-layer-sat">Sat</button>
              <button type="button" class="btn btn-ghost btn-sm" id="llm-layer-str">Street</button>
              <button type="button" class="btn btn-ghost btn-sm" id="llm-fit-all" title="Fit all mapped holes">Fit</button>
            </div>
            <form id="llm-search-form" style="display:flex;gap:5px;flex:1;min-width:175px">
              <input id="llm-search-inp" placeholder="Search park/address or paste lat,lng…" style="flex:1;min-width:110px;padding:4px 8px;font-size:12px;border-radius:8px;border:1px solid var(--border,#334155);background:var(--bg-elevated,#1e293b);color:inherit" value="${foundLocal ? "" : courseName}" />
              <button type="submit" class="btn btn-ghost btn-sm">Go</button>
            </form>
            <button type="button" class="btn btn-ghost btn-sm" id="llm-my-gps" title="Center on your GPS">📡 GPS</button>
          </div>
        </div>

        <div style="position:relative;flex:1;min-height:360px;background:#0b1220;overflow:hidden;user-select:none">
          <canvas id="llm-canvas" style="width:100%;height:100%;display:block;cursor:crosshair;touch-action:none"></canvas>
          <div style="position:absolute;top:12px;right:12px;display:flex;flex-direction:column;gap:4px">
            <button type="button" class="btn btn-sm" id="llm-zoom-in" style="width:32px;height:32px;padding:0;background:rgba(15,23,42,0.88);border:1px solid rgba(255,255,255,0.2);color:#fff">+</button>
            <button type="button" class="btn btn-sm" id="llm-zoom-out" style="width:32px;height:32px;padding:0;background:rgba(15,23,42,0.88);border:1px solid rgba(255,255,255,0.2);color:#fff">−</button>
          </div>
          <div id="llm-status" style="position:absolute;left:12px;bottom:10px;background:rgba(10,15,28,0.84);color:#e2e8f0;padding:4px 10px;border-radius:8px;font-size:11px;pointer-events:none">
            Click map to place/move marker • Drag to pan • ←/→ arrows switch holes
          </div>
          <div id="llm-offline" style="display:none;position:absolute;top:12px;left:12px;background:rgba(120,53,15,0.92);color:#fef3c7;padding:5px 10px;border-radius:8px;font-size:11.5px">
            Map tiles unavailable (offline or blocked) — you can still paste <code>lat,lng</code> above.
          </div>
        </div>

        <div style="padding:9px 14px;border-top:1px solid var(--border,#273244);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <div id="llm-coords" style="font-family:var(--mono,monospace);font-size:11px;color:var(--text-sec,#cbd5e1)"></div>
            <label id="llm-pin-par-wrap" style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-sec,#cbd5e1)" title="Link a par specifically to the active pin (new pins default to Par 3)">
              <span id="llm-pin-par-lbl">Pin Par:</span>
              <select id="llm-pin-par" style="padding:2px 6px;font-size:11px;border-radius:6px;border:1px solid var(--border,#334155);background:var(--bg-elevated,#1e293b);color:inherit">
                <option value="2">Par 2</option>
                <option value="3">Par 3</option>
                <option value="4">Par 4</option>
                <option value="5">Par 5</option>
                <option value="6">Par 6</option>
              </select>
            </label>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            <button type="button" class="btn btn-ghost btn-sm" id="llm-undo" disabled>↩ Undo</button>
            <button type="button" class="btn btn-ghost btn-sm" id="llm-clear-tee" title="Reset only this hole's tee">Clear Tee</button>
            <button type="button" class="btn btn-ghost btn-sm" id="llm-clear-pin" title="Reset only the active pin">Clear Pin</button>
            <button type="button" class="btn btn-ghost btn-sm" id="llm-clear-hole" title="Clear tee and active pin on this hole">Clear Hole</button>
            <button type="button" class="btn btn-primary btn-sm" id="llm-done">✓ Apply &amp; Done</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const canvas = overlay.querySelector("#llm-canvas");
    const ctx = canvas.getContext("2d");
    const tileCache = new Map();
    let tileErrors = 0;

    function snapshotHole(idx) {
      const pe = ensureEntry(idx);
      const posCopy = {};
      Object.entries(pe.positions || {}).forEach(([k, v]) => { posCopy[k] = v ? { ...v } : v; });
      return { idx, tee_lat: pe.tee_lat, tee_lng: pe.tee_lng, active: pe.active, positions: posCopy };
    }
    function pushUndo(idx) {
      undoStack.push(snapshotHole(idx));
      if (undoStack.length > 40) undoStack.shift();
    }

    function getTile(l, z, tx, ty) {
      const maxIdx = Math.pow(2, z);
      if (ty < 0 || ty >= maxIdx) return null;
      const wx = ((tx % maxIdx) + maxIdx) % maxIdx;
      const key = `${l}:${z}:${wx}:${ty}`;
      const existing = tileCache.get(key);
      if (existing) return existing;
      const img = new Image();
      img.crossOrigin = "anonymous";
      const entry = { img, loaded: false, failed: false };
      tileCache.set(key, entry);
      img.onload = () => {
        entry.loaded = true;
        entry.failed = false;
        const off = overlay.querySelector("#llm-offline");
        if (off) off.style.display = "none";
        draw();
      };
      img.onerror = () => {
        entry.failed = true;
        tileErrors += 1;
        if (tileErrors >= 4) {
          const off = overlay.querySelector("#llm-offline");
          if (off) off.style.display = "block";
        }
      };
      img.src = tileUrl(l, z, wx, ty);
      return entry;
    }

    function renderHoleStrip() {
      const strip = overlay.querySelector("#llm-hole-strip");
      if (!strip) return;
      strip.innerHTML = Array.from({ length: holesCount }, (_, i) => {
        const e = ensureEntry(i);
        const pos = (e.positions && e.positions[e.active]) || {};
        const hasT = e.tee_lat != null && e.tee_lng != null;
        const hasP = pos.lat != null && pos.lng != null;
        const isCur = i === holeIdx;
        const dotT = hasT ? `<span style="display:inline-block;width:5px;height:5px;border-radius:50%;background:#10b981;margin-left:3px"></span>` : "";
        const dotP = hasP ? `<span style="display:inline-block;width:5px;height:5px;border-radius:50%;background:#ef4444;margin-left:2px"></span>` : "";
        return `<button type="button" data-llm-h="${i}" style="flex-shrink:0;white-space:nowrap;padding:3px 8px;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;border:1px solid ${isCur ? "#38bdf8" : "rgba(148,163,184,0.28)"};background:${isCur ? "rgba(56,189,248,0.22)" : "rgba(15,23,42,0.55)"};color:${isCur ? "#f0f9ff" : "#cbd5e1"}">H${i + 1}${dotT}${dotP}</button>`;
      }).join("");
      strip.querySelectorAll("[data-llm-h]").forEach((b) => {
        b.onclick = () => {
          holeIdx = Number(b.dataset.llmH);
          centerOnHole(holeIdx, false);
          updateUi();
          draw();
        };
      });
      const curBtn = strip.querySelector(`[data-llm-h="${holeIdx}"]`);
      if (curBtn && curBtn.scrollIntoView) { try { curBtn.scrollIntoView({ inline: "center", block: "nearest" }); } catch (_) {} }
    }

    function renderPinBar() {
      const bar = overlay.querySelector("#llm-pin-bar");
      if (!bar) return;
      const pe = ensureEntry(holeIdx);
      pe.positions = pe.positions && typeof pe.positions === "object" ? pe.positions : { A: { par: 3, dist: 0, note: "", lat: null, lng: null } };
      const keys = Object.keys(pe.positions);
      if (!keys.length) { pe.positions.A = { par: 3, dist: 0, note: "", lat: null, lng: null }; keys.push("A"); }
      if (!pe.active || !pe.positions[pe.active]) pe.active = keys[0];
      const nextL = PIN_LETTERS.find((lt) => !keys.includes(lt));
      bar.innerHTML = keys.map((k) => {
        const hasLL = pe.positions[k] && pe.positions[k].lat != null && pe.positions[k].lng != null;
        const active = pe.active === k;
        return `<button type="button" data-llm-pk="${k}" style="padding:2px 7px;border-radius:7px;font-size:11px;font-weight:800;cursor:pointer;border:1px solid ${active ? "#ef4444" : "rgba(148,163,184,0.3)"};background:${active ? "rgba(239,68,68,0.22)" : "transparent"};color:${active ? "#fecaca" : "#cbd5e1"}">${k}${hasLL ? "✓" : ""}</button>`;
      }).join("") + (nextL ? `<button type="button" id="llm-add-pin" style="padding:2px 7px;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer;border:1px dashed rgba(148,163,184,0.45);background:transparent;color:#94a3b8" title="Add Pin ${nextL}">+ ${nextL}</button>` : "");
      bar.querySelectorAll("[data-llm-pk]").forEach((b) => {
        b.onclick = () => {
          pe.active = b.dataset.llmPk;
          dropMode = "pin";
          updateUi();
          draw();
        };
      });
      const addBtn = bar.querySelector("#llm-add-pin");
      if (addBtn) addBtn.onclick = () => {
        pushUndo(holeIdx);
        pe.positions[nextL] = { par: 3, dist: 0, note: "", lat: null, lng: null };
        pe.active = nextL;
        dropMode = "pin";
        toast(`Hole ${holeIdx + 1}: switched to new Pin ${nextL} — click map to place`);
        updateUi();
        draw();
      };
    }

    function _getActiveTeeObj(pe) {
      if (pe.tees && typeof pe.tees === "object" && pe.active_tee && pe.active_tee !== "Main" && pe.tees[pe.active_tee]) {
        return pe.tees[pe.active_tee];
      }
      return { lat: pe.tee_lat, lng: pe.tee_lng };
    }

    function renderTeeBar() {
      const bar = overlay.querySelector("#llm-tee-bar");
      if (!bar) return;
      const pe = ensureEntry(holeIdx);
      const tMap = (pe.tees && typeof pe.tees === "object") ? pe.tees : {};
      const extraKeys = Object.keys(tMap).filter((k) => k !== "Main");
      const activeTee = (pe.active_tee && (pe.active_tee === "Main" || tMap[pe.active_tee])) ? pe.active_tee : "Main";
      const mainHas = pe.tee_lat != null && pe.tee_lng != null;
      const pills = extraKeys.length
        ? [`<button type="button" data-llm-tk="Main" style="padding:2px 6px;border-radius:7px;font-size:10.5px;font-weight:800;cursor:pointer;border:1px solid ${activeTee === "Main" ? "#10b981" : "rgba(148,163,184,0.3)"};background:${activeTee === "Main" ? "rgba(16,185,129,0.2)" : "transparent"};color:${activeTee === "Main" ? "#a7f3d0" : "#cbd5e1"}">Main${mainHas ? "✓" : ""}</button>`]
            .concat(extraKeys.map((k) => {
              const tv = tMap[k] || {};
              const has = tv.lat != null && tv.lng != null;
              const act = activeTee === k;
              return `<button type="button" data-llm-tk="${k}" style="padding:2px 6px;border-radius:7px;font-size:10.5px;font-weight:800;cursor:pointer;border:1px solid ${act ? "#f59e0b" : "rgba(148,163,184,0.3)"};background:${act ? "rgba(245,158,11,0.22)" : "transparent"};color:${act ? "#fde68a" : "#cbd5e1"}">${k}${has ? "✓" : ""}</button>`;
            }))
        : [];
      bar.innerHTML = pills.join("") + `<button type="button" id="llm-add-tee" style="padding:2px 6px;border-radius:7px;font-size:10.5px;font-weight:700;cursor:pointer;border:1px dashed rgba(245,158,11,0.45);background:transparent;color:#fbbf24" title="Add optional challenge/long tee">+ Tee</button>`;
      bar.querySelectorAll("[data-llm-tk]").forEach((b) => {
        b.onclick = () => {
          pe.active_tee = b.dataset.llmTk;
          dropMode = "tee";
          updateUi();
          draw();
        };
      });
      const addT = bar.querySelector("#llm-add-tee");
      if (addT) addT.onclick = () => {
        const defNm = extraKeys.includes("Challenge") ? "Long" : "Challenge";
        bar.innerHTML = `<span style="font-size:10.5px;color:#fbbf24;font-weight:700">New Tee:</span>`
          + `<input type="text" id="llm-add-tee-inp" maxlength="20" value="${defNm}" placeholder="Challenge / Long / Pro" style="width:110px;padding:2px 6px;font-size:11px;border-radius:6px;border:1px solid rgba(245,158,11,0.55);background:rgba(15,23,42,0.92);color:#fef3c7" />`
          + `<button type="button" id="llm-add-tee-ok" style="padding:2px 7px;border-radius:6px;font-size:10.5px;font-weight:800;cursor:pointer;border:1px solid #f59e0b;background:rgba(245,158,11,0.28);color:#fde68a">Add</button>`
          + `<button type="button" id="llm-add-tee-cancel" style="padding:2px 6px;border-radius:6px;font-size:10.5px;cursor:pointer;border:1px solid rgba(148,163,184,0.3);background:transparent;color:#cbd5e1">×</button>`;
        const inp = bar.querySelector("#llm-add-tee-inp");
        const commitTee = () => {
          const clean = String((inp && inp.value) || "").trim().slice(0, 20);
          if (!clean || clean.toLowerCase() === "main") { renderTeeBar(); return; }
          pushUndo(holeIdx);
          pe.tees = (pe.tees && typeof pe.tees === "object") ? pe.tees : {};
          if (!pe.tees.Main && pe.tee_lat != null && pe.tee_lng != null) pe.tees.Main = { lat: pe.tee_lat, lng: pe.tee_lng };
          if (!pe.tees[clean]) pe.tees[clean] = { lat: null, lng: null, note: "" };
          pe.active_tee = clean;
          dropMode = "tee";
          toast(`Hole ${holeIdx + 1}: click map to place ${clean} tee`);
          updateUi();
          draw();
        };
        if (inp) {
          inp.focus();
          inp.select();
          inp.onkeydown = (e) => {
            if (e.key === "Enter") { e.preventDefault(); commitTee(); }
            else if (e.key === "Escape") { e.preventDefault(); renderTeeBar(); }
          };
        }
        const okBtn = bar.querySelector("#llm-add-tee-ok");
        const cnBtn = bar.querySelector("#llm-add-tee-cancel");
        if (okBtn) okBtn.onclick = commitTee;
        if (cnBtn) cnBtn.onclick = () => renderTeeBar();
      };
    }

    function updateUi() {
      const pe = ensureEntry(holeIdx);
      pe.positions = pe.positions && typeof pe.positions === "object" ? pe.positions : { A: { par: 3, dist: 0, note: "", lat: null, lng: null } };
      const pos = pe.positions[pe.active] || {};
      const actTee = _getActiveTeeObj(pe);
      const actTeeName = (pe.active_tee && pe.active_tee !== "Main" && pe.tees && pe.tees[pe.active_tee]) ? pe.active_tee : "";
      const hasTee = actTee && actTee.lat != null && actTee.lng != null;
      const hasPin = pos.lat != null && pos.lng != null;
      renderTeeBar();
      overlay.querySelector("#llm-hole-badge").textContent = `Hole ${holeIdx + 1} / ${holesCount} • Pin ${pe.active}${actTeeName ? ` • ${actTeeName} Tee` : ""}`;
      const mt = overlay.querySelector("#llm-mode-tee");
      const mp = overlay.querySelector("#llm-mode-pin");
      mt.className = `btn btn-sm ${dropMode === "tee" ? "btn-primary" : "btn-ghost"}`;
      const tLbl = actTeeName ? `${actTeeName} Tee` : "Tee";
      mt.textContent = hasTee ? `🏁 Move ${tLbl}` : `🏁 Drop ${tLbl}`;
      mp.className = `btn btn-sm ${dropMode === "pin" ? "btn-primary" : "btn-ghost"}`;
      mp.textContent = hasPin ? `🎯 Move Pin ${pe.active}` : `🎯 Drop Pin ${pe.active}`;
      overlay.querySelector("#llm-layer-sat").className = `btn btn-sm ${layer === "satellite" ? "btn-primary" : "btn-ghost"}`;
      overlay.querySelector("#llm-layer-str").className = `btn btn-sm ${layer === "street" ? "btn-primary" : "btn-ghost"}`;
      const prevBtn = overlay.querySelector("#llm-prev");
      const nextBtn = overlay.querySelector("#llm-next");
      prevBtn.disabled = holeIdx <= 0;
      nextBtn.disabled = holeIdx >= holesCount - 1;
      prevBtn.style.opacity = holeIdx <= 0 ? "0.4" : "1";
      nextBtn.style.opacity = holeIdx >= holesCount - 1 ? "0.4" : "1";

      const undoBtn = overlay.querySelector("#llm-undo");
      const ctBtn = overlay.querySelector("#llm-clear-tee");
      const cpBtn = overlay.querySelector("#llm-clear-pin");
      const chBtn = overlay.querySelector("#llm-clear-hole");
      undoBtn.disabled = undoStack.length === 0;
      undoBtn.style.opacity = undoStack.length === 0 ? "0.4" : "1";
      ctBtn.disabled = !hasTee;
      ctBtn.style.opacity = hasTee ? "1" : "0.4";
      cpBtn.textContent = `Clear Pin ${pe.active}`;
      cpBtn.disabled = !hasPin;
      cpBtn.style.opacity = hasPin ? "1" : "0.4";
      chBtn.disabled = !hasTee && !hasPin;
      chBtn.style.opacity = (hasTee || hasPin) ? "1" : "0.4";

      const tTxt = hasTee ? `${round6(pe.tee_lat)}, ${round6(pe.tee_lng)}` : "—";
      const pTxt = hasPin ? `${round6(pos.lat)}, ${round6(pos.lng)}` : "—";
      overlay.querySelector("#llm-coords").textContent = `🏁 Tee: ${tTxt}   |   🎯 Pin ${pe.active}: ${pTxt}`;
      const pParSel = overlay.querySelector("#llm-pin-par");
      const pParLbl = overlay.querySelector("#llm-pin-par-lbl");
      if (pParSel) pParSel.value = String((pos && pos.par) ? pos.par : 3);
      if (pParLbl) pParLbl.textContent = `Pin ${pe.active} Par:`;

      let dBadge = "";
      if (hasTee && hasPin) {
        const m = haversineMeters(Number(pe.tee_lat), Number(pe.tee_lng), Number(pos.lat), Number(pos.lng));
        const val = distUnit === "m" ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`;
        dBadge = `Tee → Pin: ${val}`;
      }
      overlay.querySelector("#llm-dist-badge").textContent = dBadge;
      renderHoleStrip();
      renderPinBar();
    }

    function drawMarker(x, y, fill, label, small) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, small ? 8 : 13, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = small ? 1.5 : 2.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = small ? "bold 9px system-ui,sans-serif" : "bold 10.5px system-ui,sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x, y + 0.5);
      ctx.restore();
    }

    function draw() {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(100, Math.floor(rect.width));
      const h = Math.max(100, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#0b1220";
      ctx.fillRect(0, 0, w, h);

      const cw = latLngToWorld(center.lat, center.lng, zoom);
      const topLeftX = cw.x - w / 2;
      const topLeftY = cw.y - h / 2;
      _drawSlippyTiles(ctx, layer, zoom, topLeftX, topLeftY, w, h, getTile);

      const toScreen = (lat, lng) => {
        const wp = latLngToWorld(lat, lng, zoom);
        return { x: wp.x - topLeftX, y: wp.y - topLeftY };
      };

      // Faint context markers for all other mapped holes
      for (let i = 0; i < holesCount; i++) {
        if (i === holeIdx) continue;
        const e = ensureEntry(i);
        const p = (e.positions && e.positions[e.active]) || {};
        if (e.tee_lat != null && e.tee_lng != null) {
          const s = toScreen(e.tee_lat, e.tee_lng);
          drawMarker(s.x, s.y, "rgba(16,185,129,0.58)", `${i + 1}`, true);
        }
        if (p.lat != null && p.lng != null) {
          const s = toScreen(p.lat, p.lng);
          drawMarker(s.x, s.y, "rgba(239,68,68,0.58)", `${i + 1}`, true);
        }
      }

      // Active hole alternate pins (purple)
      const pe = ensureEntry(holeIdx);
      Object.entries(pe.positions || {}).forEach(([pk, pv]) => {
        if (pk === pe.active || !pv || pv.lat == null || pv.lng == null) return;
        const s = toScreen(pv.lat, pv.lng);
        drawMarker(s.x, s.y, "#a855f7", String(pk).slice(0, 2), true);
      });

      // Active hole challenge / extra tees (amber)
      if (pe.tees && typeof pe.tees === "object") {
        Object.entries(pe.tees).forEach(([tk, tv]) => {
          if (tk === "Main" || !tv || tv.lat == null || tv.lng == null) return;
          const s = toScreen(tv.lat, tv.lng);
          drawMarker(s.x, s.y, "#f59e0b", String(tk).slice(0, 2).toUpperCase(), pe.active_tee !== tk);
        });
      }

      // Active hole line + Tee + Pin
      const pos = (pe.positions && pe.positions[pe.active]) || {};
      const hasTee = pe.tee_lat != null && pe.tee_lng != null;
      const hasPin = pos.lat != null && pos.lng != null;
      if (hasTee && hasPin) {
        const ts = toScreen(pe.tee_lat, pe.tee_lng);
        const ps = toScreen(pos.lat, pos.lng);
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([7, 5]);
        ctx.moveTo(ts.x, ts.y);
        ctx.lineTo(ps.x, ps.y);
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();

        const m = haversineMeters(Number(pe.tee_lat), Number(pe.tee_lng), Number(pos.lat), Number(pos.lng));
        const txt = distUnit === "m" ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`;
        const mx = (ts.x + ps.x) / 2;
        const my = (ts.y + ps.y) / 2;
        ctx.save();
        ctx.font = "bold 11.5px system-ui,sans-serif";
        const tw = ctx.measureText(txt).width + 12;
        ctx.fillStyle = "rgba(10,15,28,0.88)";
        ctx.fillRect(mx - tw / 2, my - 11, tw, 22);
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(mx - tw / 2, my - 11, tw, 22);
        ctx.fillStyle = "#fef08a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, mx, my);
        ctx.restore();
      }
      if (hasTee) {
        const ts = toScreen(pe.tee_lat, pe.tee_lng);
        drawMarker(ts.x, ts.y, "#10b981", `T`, false);
      }
      if (hasPin) {
        const ps = toScreen(pos.lat, pos.lng);
        drawMarker(ps.x, ps.y, "#ef4444", String(pe.active || "P").slice(0, 2), false);
      }
    }

    let dragging = false;
    let moved = false;
    let startX = 0, startY = 0, startWorld = null;

    canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      startWorld = latLngToWorld(center.lat, center.lng, zoom);
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
      center = worldToLatLng(startWorld.x - dx, startWorld.y - dy, zoom);
      draw();
    });
    canvas.addEventListener("pointerup", (e) => {
      if (!dragging) return;
      dragging = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
      if (!moved) {
        const rect = canvas.getBoundingClientRect();
        const cw = latLngToWorld(center.lat, center.lng, zoom);
        const wx = cw.x - rect.width / 2 + (e.clientX - rect.left);
        const wy = cw.y - rect.height / 2 + (e.clientY - rect.top);
        const ll = worldToLatLng(wx, wy, zoom);
        const pe = ensureEntry(holeIdx);
        if (dropMode === "tee") {
          const isExtra = pe.active_tee && pe.active_tee !== "Main" && pe.tees && pe.tees[pe.active_tee];
          const target = isExtra ? pe.tees[pe.active_tee] : pe;
          const curLat = isExtra ? target.lat : pe.tee_lat;
          const curLng = isExtra ? target.lng : pe.tee_lng;
          const tName = isExtra ? `${pe.active_tee} Tee` : "Tee";
          if (curLat != null && curLng != null) {
            const ok = window.confirm(`Hole ${holeIdx + 1} ${tName} is already marked (${round6(curLat)}, ${round6(curLng)}).\n\nOverwrite it with the new spot?`);
            if (!ok) return;
          }
          pushUndo(holeIdx);
          if (isExtra) {
            target.lat = round6(ll.lat);
            target.lng = round6(ll.lng);
            toast(`Hole ${holeIdx + 1} ${tName} set (${target.lat}, ${target.lng})`);
          } else {
            pe.tee_lat = round6(ll.lat);
            pe.tee_lng = round6(ll.lng);
            if (pe.tees && pe.tees.Main) { pe.tees.Main.lat = pe.tee_lat; pe.tees.Main.lng = pe.tee_lng; }
            toast(`Hole ${holeIdx + 1} Tee set (${pe.tee_lat}, ${pe.tee_lng})`);
          }
        } else {
          pe.positions = pe.positions || {};
          const curP = pe.positions[pe.active];
          if (curP && curP.lat != null && curP.lng != null) {
            const ok = window.confirm(`Hole ${holeIdx + 1} Pin ${pe.active} is already marked (${round6(curP.lat)}, ${round6(curP.lng)}).\n\nOverwrite it with the new spot?`);
            if (!ok) return;
          }
          pushUndo(holeIdx);
          pe.positions[pe.active] = { ...(curP || {}), lat: round6(ll.lat), lng: round6(ll.lng) };
          toast(`Hole ${holeIdx + 1} Pin ${pe.active} set (${round6(ll.lat)}, ${round6(ll.lng)})`);
        }
        updateUi();
        draw();
      }
    });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom + (e.deltaY < 0 ? 1 : -1)));
      draw();
    }, { passive: false });

    const onKeyDown = (e) => {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
      if (e.key === "ArrowLeft" && holeIdx > 0) {
        holeIdx -= 1; centerOnHole(holeIdx, false); updateUi(); draw();
      } else if (e.key === "ArrowRight" && holeIdx < holesCount - 1) {
        holeIdx += 1; centerOnHole(holeIdx, false); updateUi(); draw();
      } else if (e.key === "Escape") {
        closeAll();
      }
    };

    const closeAll = () => {
      overlay.remove();
      window.removeEventListener("resize", draw);
      window.removeEventListener("keydown", onKeyDown);
      if (onApply) onApply();
    };
    overlay.querySelector("#llm-close").onclick = closeAll;
    overlay.querySelector("#llm-done").onclick = closeAll;
    overlay.querySelector("#llm-mode-tee").onclick = () => { dropMode = "tee"; updateUi(); };
    overlay.querySelector("#llm-mode-pin").onclick = () => { dropMode = "pin"; updateUi(); };
    overlay.querySelector("#llm-layer-sat").onclick = () => { layer = "satellite"; tileErrors = 0; updateUi(); draw(); };
    overlay.querySelector("#llm-layer-str").onclick = () => { layer = "street"; tileErrors = 0; updateUi(); draw(); };
    overlay.querySelector("#llm-zoom-in").onclick = () => { zoom = Math.min(MAX_ZOOM, zoom + 1); draw(); };
    overlay.querySelector("#llm-zoom-out").onclick = () => { zoom = Math.max(MIN_ZOOM, zoom - 1); draw(); };
    overlay.querySelector("#llm-fit-all").onclick = () => {
      const pts = [];
      for (let i = 0; i < holesCount; i++) {
        const e = ensureEntry(i);
        if (e.tee_lat != null && e.tee_lng != null) pts.push({ lat: Number(e.tee_lat), lng: Number(e.tee_lng) });
        Object.values(e.positions || {}).forEach((p) => { if (p && p.lat != null && p.lng != null) pts.push({ lat: Number(p.lat), lng: Number(p.lng) }); });
      }
      if (!pts.length) { toast("No mapped points to fit yet."); return; }
      const rect = canvas.getBoundingClientRect();
      const f = fitPoints(pts, rect.width || 700, rect.height || 440);
      center = f.center; zoom = f.zoom; draw();
    };
    overlay.querySelector("#llm-prev").onclick = () => {
      if (holeIdx <= 0) return;
      holeIdx -= 1;
      centerOnHole(holeIdx, false);
      updateUi(); draw();
    };
    overlay.querySelector("#llm-next").onclick = () => {
      if (holeIdx >= holesCount - 1) return;
      holeIdx += 1;
      centerOnHole(holeIdx, false);
      updateUi(); draw();
    };
    overlay.querySelector("#llm-undo").onclick = () => {
      const snap = undoStack.pop();
      if (!snap) return;
      const pe = ensureEntry(snap.idx);
      pe.tee_lat = snap.tee_lat;
      pe.tee_lng = snap.tee_lng;
      pe.active = snap.active;
      pe.positions = snap.positions;
      holeIdx = snap.idx;
      toast(`Undid last change on Hole ${holeIdx + 1}`);
      updateUi(); draw();
    };
    overlay.querySelector("#llm-clear-tee").onclick = () => {
      const pe = ensureEntry(holeIdx);
      if (pe.tee_lat == null && pe.tee_lng == null) return;
      pushUndo(holeIdx);
      pe.tee_lat = null;
      pe.tee_lng = null;
      toast(`Cleared Hole ${holeIdx + 1} Tee — click map to place new Tee`);
      updateUi(); draw();
    };
    overlay.querySelector("#llm-clear-pin").onclick = () => {
      const pe = ensureEntry(holeIdx);
      const pos = pe.positions && pe.positions[pe.active];
      if (!pos || (pos.lat == null && pos.lng == null)) return;
      pushUndo(holeIdx);
      pos.lat = null;
      pos.lng = null;
      toast(`Cleared Hole ${holeIdx + 1} Pin ${pe.active} — click map to place new Pin ${pe.active}`);
      updateUi(); draw();
    };
    overlay.querySelector("#llm-clear-hole").onclick = () => {
      const pe = ensureEntry(holeIdx);
      pushUndo(holeIdx);
      pe.tee_lat = null;
      pe.tee_lng = null;
      if (pe.positions && pe.positions[pe.active]) {
        pe.positions[pe.active].lat = null;
        pe.positions[pe.active].lng = null;
      }
      toast(`Cleared Hole ${holeIdx + 1} Tee & Pin ${pe.active}`);
      updateUi(); draw();
    };
    const pinParEl = overlay.querySelector("#llm-pin-par");
    if (pinParEl) {
      pinParEl.addEventListener("change", () => {
        const pe = ensureEntry(holeIdx);
        pe.positions = pe.positions || {};
        pe.positions[pe.active] = { ...(pe.positions[pe.active] || {}), par: Number(pinParEl.value) || 3, par_set: true };
        toast(`Linked Hole ${holeIdx + 1} Pin ${pe.active} → Par ${pinParEl.value}`);
        updateUi();
      });
    }
    overlay.querySelector("#llm-my-gps").onclick = () => {
      if (!navigator.geolocation) { toast("Geolocation not supported.", true); return; }
      toast("📡 Getting GPS location…");
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          center = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          zoom = 18;
          draw();
        },
        (err) => toast(err.message || "Could not get GPS fix.", true),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
      );
    };
    overlay.querySelector("#llm-search-form").onsubmit = async (e) => {
      e.preventDefault();
      const q = String(overlay.querySelector("#llm-search-inp").value || "").trim();
      if (!q) return;
      const llMatch = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
      if (llMatch) {
        center = { lat: parseFloat(llMatch[1]), lng: parseFloat(llMatch[2]) };
        zoom = 18;
        draw();
        return;
      }
      try {
        toast(`Searching "${q}"…`);
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
        const arr = await res.json();
        if (Array.isArray(arr) && arr.length) {
          center = { lat: parseFloat(arr[0].lat), lng: parseFloat(arr[0].lon) };
          zoom = 17;
          draw();
        } else {
          toast("Location not found — try pasting lat,lng directly.", true);
        }
      } catch (_) {
        toast("Search unavailable offline — paste lat,lng directly.", true);
      }
    };

    window.addEventListener("resize", draw);
    window.addEventListener("keydown", onKeyDown);
    updateUi();
    requestAnimationFrame(draw);
  }

  const FLIGHT_COLORS = ["#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#f472b6", "#fb923c", "#2dd4bf", "#60a5fa"];

  // fo (optional): { pad: px margin around the points (default 76), single: zoom when only one point (default 18) }
  function fitPoints(points, width, height, fo) {
    const o = fo || {};
    if (!points.length) return { center: { lat: 39.8283, lng: -98.5795 }, zoom: 4 };
    if (points.length === 1) return { center: { lat: points[0].lat, lng: points[0].lng }, zoom: o.single || 18 };
    let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    points.forEach((p) => {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    });
    const pad = o.pad != null ? Number(o.pad) : 76;
    const availW = Math.max(120, width - pad * 2);
    const availH = Math.max(120, height - pad * 2);
    let chosenZoom = 18;
    for (let z = 19; z >= MIN_ZOOM; z--) {
      const a = latLngToWorld(maxLat, minLng, z);
      const b = latLngToWorld(minLat, maxLng, z);
      if (Math.abs(b.x - a.x) <= availW && Math.abs(b.y - a.y) <= availH) {
        chosenZoom = z;
        break;
      }
    }
    return {
      center: { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 },
      zoom: chosenZoom,
    };
  }

  function drawArrowLine(ctx, x1, y1, x2, y2, color, width, dashed) {
    ctx.save();
    ctx.beginPath();
    if (dashed) ctx.setLineDash([7, 5]);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 3;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.setLineDash([]);
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len > 28) {
      const ax = x2 - Math.cos(ang) * 14;
      const ay = y2 - Math.sin(ang) * 14;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - 9 * Math.cos(ang - 0.52), ay - 9 * Math.sin(ang - 0.52));
      ctx.lineTo(ax - 9 * Math.cos(ang + 0.52), ay - 9 * Math.sin(ang + 0.52));
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.restore();
  }

  function drawDistPill(ctx, x, y, text, color) {
    ctx.save();
    ctx.font = "bold 10.5px system-ui,sans-serif";
    const tw = ctx.measureText(text).width + 10;
    ctx.fillStyle = "rgba(9,14,26,0.9)";
    ctx.fillRect(x - tw / 2, y - 9, tw, 18);
    ctx.strokeStyle = color || "#fde047";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x - tw / 2, y - 9, tw, 18);
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + 0.5);
    ctx.restore();
  }

  function _normalizeHoleEntry(coursePins, activePins, h) {
    const hp = (coursePins && (coursePins[String(h)] || coursePins[h])) || null;
    const pkeyOverride = activePins && (activePins[String(h)] || activePins[h]);
    if (!hp || typeof hp !== "object") return { tee: null, pin: null, pinKey: pkeyOverride || "A", altPins: [] };
    const tee = hp.tee_lat != null && hp.tee_lng != null && isFinite(Number(hp.tee_lat)) && isFinite(Number(hp.tee_lng))
      ? { lat: Number(hp.tee_lat), lng: Number(hp.tee_lng) }
      : null;
    const pinsMap = (hp.pins && typeof hp.pins === "object")
      ? hp.pins
      : ((hp.positions && typeof hp.positions === "object") ? hp.positions : {});
    const pinKeys = Object.keys(pinsMap);
    const pkey = pkeyOverride || hp.active || pinKeys[0] || "A";
    const posObj = pinsMap[pkey] || (pinKeys.length ? pinsMap[pinKeys[0]] : null) || {};
    const pin = posObj && posObj.lat != null && posObj.lng != null && isFinite(Number(posObj.lat)) && isFinite(Number(posObj.lng))
      ? { lat: Number(posObj.lat), lng: Number(posObj.lng) }
      : null;
    const altPins = [];
    pinKeys.forEach((k) => {
      if (k === pkey && pin) return;
      const po = pinsMap[k];
      if (po && po.lat != null && po.lng != null && isFinite(Number(po.lat)) && isFinite(Number(po.lng))) {
        altPins.push({ key: k, lat: Number(po.lat), lng: Number(po.lng) });
      }
    });
    return { tee, pin, pinKey: pkey, altPins };
  }

  function _collectShots(round, extraShots) {
    let arr = [];
    try { arr = typeof round.shot_log_json === "string" ? JSON.parse(round.shot_log_json || "[]") : (round.shot_log_json || []); } catch (_) {}
    if (!Array.isArray(arr)) arr = [];
    const out = arr.filter((s) => s && typeof s === "object").map((s) => ({ ...s }));
    if (Array.isArray(extraShots)) {
      extraShots.forEach((s) => { if (s && typeof s === "object") out.push({ ...s }); });
    }
    return out;
  }

  function _collectHoleNums(coursePins, allShots, minHoles) {
    const set = new Set();
    allShots.forEach((s) => { const n = Number(s && s.hole); if (n > 0) set.add(n); });
    Object.keys(coursePins || {}).forEach((k) => { if (/^\d+$/.test(k) && Number(k) > 0) set.add(Number(k)); });
    if (minHoles && Number(minHoles) > 0) {
      for (let i = 1; i <= Number(minHoles); i++) set.add(i);
    }
    return Array.from(set).sort((a, b) => a - b);
  }

  function _formatDist(meters, distUnit) {
    return distUnit === "m" ? `${Math.round(meters)}m` : `${Math.round(meters * 3.28084)}ft`;
  }

  function _filterShots(allShots, f) {
    return allShots
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => {
        if (f.hole > 0 && Number(s.hole) !== f.hole) return false;
        if (f.disc && String(s.disc_name || "").trim() !== f.disc) return false;
        if (f.lie && String(s.lie || "").trim() !== f.lie) return false;
        if (f.player && String(s.player_name || "You").trim() !== f.player) return false;
        return true;
      });
  }

  function _drawCanvasScene(ctx, canvas, state, tileCache, getTile, opts) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width || opts.fallbackW || 620));
    const h = Math.max(120, Math.floor(rect.height || opts.fallbackH || 340));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0b1220";
    ctx.fillRect(0, 0, w, h);

    const cw = latLngToWorld(state.center.lat, state.center.lng, state.zoom);
    const lx = cw.x - w / 2;
    const ly = cw.y - h / 2;
    _drawSlippyTiles(ctx, state.layer, state.zoom, lx, ly, w, h, getTile);
    const toSc = (lat, lng) => {
      const wp = latLngToWorld(lat, lng, state.zoom);
      return { x: wp.x - lx, y: wp.y - ly };
    };
    const drawDot = (x, y, fill, lbl, rad, ring) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = ring ? 2.6 : 2;
      ctx.strokeStyle = ring || "#fff";
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.font = `bold ${rad >= 11 ? 9.5 : 8}px system-ui,sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(lbl), x, y + 0.5);
      ctx.restore();
    };

    const hits = [];
    const hList = state.filterHole > 0 ? [state.filterHole] : state.holeNums;
    const filteredPairs = _filterShots(state.allShots, {
      hole: state.filterHole,
      disc: state.filterDisc,
      lie: state.filterLie,
      player: state.filterPlayer,
    });

    hList.forEach((hn) => {
      const col = FLIGHT_COLORS[(hn - 1) % FLIGHT_COLORS.length];
      const tp = _normalizeHoleEntry(state.coursePins, state.activePins, hn);

      // Dashed Tee -> Pin line
      if (state.showLine && tp.tee && tp.pin) {
        const a = toSc(tp.tee.lat, tp.tee.lng);
        const b = toSc(tp.pin.lat, tp.pin.lng);
        drawArrowLine(ctx, a.x, a.y, b.x, b.y, "rgba(255,255,255,0.42)", 2, true);
        if (state.showDist && state.filterHole > 0) {
          const hm = haversineMeters(tp.tee.lat, tp.tee.lng, tp.pin.lat, tp.pin.lng);
          if (hm >= 4) drawDistPill(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2 - 12, `Hole ${_formatDist(hm, state.distUnit)}`, "#0f172a");
        }
      }

      // Shot flight paths & dots
      if (state.showShots) {
        const hShots = filteredPairs.filter(({ s }) => Number(s.hole) === hn && s.lat != null && s.lng != null);
        // Group by player so collab rounds connect each player's shots cleanly
        const byPlayer = new Map();
        hShots.forEach((pair) => {
          const pk = String(pair.s.player_name || "You");
          if (!byPlayer.has(pk)) byPlayer.set(pk, []);
          byPlayer.get(pk).push(pair);
        });
        const pKeys = Array.from(byPlayer.keys());
        pKeys.forEach((pk, pIdx) => {
          const pCol = pKeys.length > 1 ? FLIGHT_COLORS[(pIdx * 3) % FLIGHT_COLORS.length] : col;
          let prevPt = tp.tee;
          byPlayer.get(pk).forEach(({ s, idx }) => {
            const curPt = { lat: Number(s.lat), lng: Number(s.lng) };
            const curSc = toSc(curPt.lat, curPt.lng);
            const isPrac = Boolean(s.is_practice && s.is_mulligan);
            if (prevPt && !s.is_mulligan) {
              const pSc = toSc(prevPt.lat, prevPt.lng);
              const isHi = state.highlightIdx === idx;
              drawArrowLine(ctx, pSc.x, pSc.y, curSc.x, curSc.y, pCol, isHi ? 5 : 3.2, false);
              if (state.showDist) {
                const m = haversineMeters(prevPt.lat, prevPt.lng, curPt.lat, curPt.lng);
                if (m >= 4) drawDistPill(ctx, (pSc.x + curSc.x) / 2, (pSc.y + curSc.y) / 2, _formatDist(m, state.distUnit), pCol);
              }
            } else if (isPrac && tp.tee) {
              const tSc = toSc(tp.tee.lat, tp.tee.lng);
              drawArrowLine(ctx, tSc.x, tSc.y, curSc.x, curSc.y, "#a855f7", 2, true);
              if (state.showDist) {
                const m = haversineMeters(tp.tee.lat, tp.tee.lng, curPt.lat, curPt.lng);
                if (m >= 4) drawDistPill(ctx, (tSc.x + curSc.x) / 2, (tSc.y + curSc.y) / 2, _formatDist(m, state.distUnit), "#a855f7");
              }
            }
            const isHi = state.highlightIdx === idx;
            const rad = isHi ? 12 : (isPrac ? 8.5 : 9.5);
            drawDot(curSc.x, curSc.y, isHi ? "#fde047" : (isPrac ? "#9333ea" : pCol), isPrac ? "P" : String(s.stroke || 1), rad, isHi ? "#0f172a" : "#fff");
            hits.push({ kind: "shot", x: curSc.x, y: curSc.y, r: rad + 6, shot: s, idx, hole: hn });
            if (!s.is_mulligan) prevPt = curPt;
          });
        });
      }

      // Alternate / inactive Pins
      if (state.showAllPins && tp.altPins.length) {
        tp.altPins.forEach((ap) => {
          const ps = toSc(ap.lat, ap.lng);
          drawDot(ps.x, ps.y, "#a855f7", ap.key, 9, "#e9d5ff");
          hits.push({ kind: "pin", x: ps.x, y: ps.y, r: 14, hole: hn, pinKey: ap.key, active: false, lat: ap.lat, lng: ap.lng });
        });
      }

      // Tee marker
      if (state.showTees && tp.tee) {
        const a = toSc(tp.tee.lat, tp.tee.lng);
        const teeLbl = state.filterHole === 0 && hList.length > 1 ? String(hn) : "T";
        drawDot(a.x, a.y, "#10b981", teeLbl, 10.5);
        hits.push({ kind: "tee", x: a.x, y: a.y, r: 16, hole: hn, lat: tp.tee.lat, lng: tp.tee.lng });
      }

      // Active Pin marker
      if (state.showPins && tp.pin) {
        const b = toSc(tp.pin.lat, tp.pin.lng);
        drawDot(b.x, b.y, "#ef4444", tp.pinKey, 10.5);
        hits.push({ kind: "pin", x: b.x, y: b.y, r: 16, hole: hn, pinKey: tp.pinKey, active: true, lat: tp.pin.lat, lng: tp.pin.lng });
      }
    });

    // Live GPS user dot (for live round / collab room GPS tab)
    if (state.showUser && state.userPos && state.userPos.lat != null && state.userPos.lng != null) {
      const up = toSc(Number(state.userPos.lat), Number(state.userPos.lng));
      if (state.filterHole > 0) {
        const tp = _normalizeHoleEntry(state.coursePins, state.activePins, state.filterHole);
        if (tp.pin && state.showLine) {
          const bp = toSc(tp.pin.lat, tp.pin.lng);
          drawArrowLine(ctx, up.x, up.y, bp.x, bp.y, "rgba(56,189,248,0.85)", 2, true);
          if (state.showDist) {
            const um = haversineMeters(Number(state.userPos.lat), Number(state.userPos.lng), tp.pin.lat, tp.pin.lng);
            if (um >= 2) drawDistPill(ctx, (up.x + bp.x) / 2, (up.y + bp.y) / 2, `You → ${_formatDist(um, state.distUnit)}`, "#0284c7");
          }
        }
      }
      ctx.save();
      // The halo is the REAL accuracy radius at this zoom (amber when weaker than 15 m), so a bad fix is visible on the map.
      const accM = Number(state.userPos.accM) > 0 ? Number(state.userPos.accM) : (Number(state.userPos.accFt) > 0 ? Number(state.userPos.accFt) / 3.28084 : 0);
      const accPx = accM > 0 ? Math.max(10, Math.min(600, accM / metersPerPixel(Number(state.userPos.lat), state.zoom))) : 16;
      const weak = accM > gpsFix.GOOD_M;
      ctx.beginPath();
      ctx.arc(up.x, up.y, accPx, 0, Math.PI * 2);
      ctx.fillStyle = weak ? "rgba(251,191,36,0.18)" : "rgba(56,189,248,0.22)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = weak ? "rgba(251,191,36,0.9)" : "rgba(56,189,248,0.7)";
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(up.x, up.y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = "#38bdf8";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.restore();
    }

    return hits;
  }

  function _formatHitInfo(hit, distUnit) {
    if (!hit) return "";
    if (hit.kind === "tee") {
      return `<strong>🟢 Hole ${hit.hole} Tee</strong> • <span style="opacity:.8">${round6(hit.lat)}, ${round6(hit.lng)}</span>`;
    }
    if (hit.kind === "pin") {
      return `<strong>${hit.active ? "🔴" : "🟣"} Hole ${hit.hole} Pin ${hit.pinKey}${hit.active ? " (Active)" : " (Alt)"}</strong> • <span style="opacity:.8">${round6(hit.lat)}, ${round6(hit.lng)}</span>`;
    }
    const s = hit.shot || {};
    const dStr = Number(s.dist_ft || 0) > 0
      ? (distUnit === "m" ? `${Math.round(Number(s.dist_ft) / 3.28084)} m` : `${s.dist_ft} ft`)
      : "";
    const parts = [
      `<strong>H${s.hole} #${s.stroke || 1} • ${String(s.lie || "Shot")}</strong>`,
      s.player_name ? `👤 ${s.player_name}` : "",
      s.disc_name ? `🥏 ${s.disc_name}` : "",
      dStr ? `📏 ${dStr}` : "",
      s.tag ? `🏷 ${s.tag}` : "",
    ].filter(Boolean);
    return parts.join(" • ");
  }

  function _buildFilterBarHtml(meta, state, prefix) {
    const toggleBtn = (key, label, active) =>
      `<button type="button" data-${prefix}-tog="${key}" style="padding:3px 8px;border-radius:999px;font-size:11px;font-weight:700;cursor:pointer;border:1px solid ${active ? "#38bdf8" : "rgba(148,163,184,0.32)"};background:${active ? "rgba(56,189,248,0.2)" : "transparent"};color:${active ? "#e0f2fe" : "inherit"};white-space:nowrap">${label}</button>`;
    const hasSelects = meta.discs.length > 0 || meta.lies.length > 0 || meta.players.length > 1;
    return `
      <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
        ${toggleBtn("showShots", `🎯 Shots (${state.allShots.length})`, state.showShots)}
        ${toggleBtn("showTees", "🟢 Tees", state.showTees)}
        ${toggleBtn("showPins", "🔴 Pins", state.showPins)}
        ${meta.hasAltPins ? toggleBtn("showAllPins", "🟣 All Pins", state.showAllPins) : ""}
        ${toggleBtn("showLine", "┄ Line", state.showLine)}
        ${toggleBtn("showDist", "📏 Dist", state.showDist)}
        ${state.userPos ? toggleBtn("showUser", "📍 You", state.showUser) : ""}
      </div>
      ${hasSelects ? `<div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-top:5px">
        ${meta.players.length > 1 ? `<select data-${prefix}-sel="filterPlayer" style="padding:3px 7px;border-radius:8px;font-size:11px;border:1px solid var(--border,#334155);background:var(--surface,#0f172a);color:var(--text,#f8fafc)">
          <option value="">All Players (${meta.players.length})</option>
          ${meta.players.map((p) => `<option value="${String(p).replace(/"/g, "&quot;")}" ${state.filterPlayer === p ? "selected" : ""}>${p}</option>`).join("")}
        </select>` : ""}
        ${meta.discs.length > 0 ? `<select data-${prefix}-sel="filterDisc" style="padding:3px 7px;border-radius:8px;font-size:11px;border:1px solid var(--border,#334155);background:var(--surface,#0f172a);color:var(--text,#f8fafc)">
          <option value="">All Discs (${meta.discs.length})</option>
          ${meta.discs.map((d) => `<option value="${String(d).replace(/"/g, "&quot;")}" ${state.filterDisc === d ? "selected" : ""}>${d}</option>`).join("")}
        </select>` : ""}
        ${meta.lies.length > 0 ? `<select data-${prefix}-sel="filterLie" style="padding:3px 7px;border-radius:8px;font-size:11px;border:1px solid var(--border,#334155);background:var(--surface,#0f172a);color:var(--text,#f8fafc)">
          <option value="">All Lies (${meta.lies.length})</option>
          ${meta.lies.map((l) => `<option value="${String(l).replace(/"/g, "&quot;")}" ${state.filterLie === l ? "selected" : ""}>${l}</option>`).join("")}
        </select>` : ""}
      </div>` : ""}
    `;
  }

  function _extractMeta(state) {
    const discs = Array.from(new Set(state.allShots.map((s) => String(s.disc_name || "").trim()).filter(Boolean))).sort();
    const lies = Array.from(new Set(state.allShots.map((s) => String(s.lie || "").trim()).filter(Boolean))).sort();
    const players = Array.from(new Set(state.allShots.map((s) => String(s.player_name || "You").trim()).filter(Boolean))).sort();
    let hasAltPins = false;
    state.holeNums.forEach((h) => {
      if (_normalizeHoleEntry(state.coursePins, state.activePins, h).altPins.length > 0) hasAltPins = true;
    });
    return { discs, lies, players, hasAltPins };
  }

  function openShotMap(opts) {
    const round = opts.round || {};
    const distUnit = String(opts.distUnit || "ft").toLowerCase() === "m" ? "m" : "ft";
    const coursePins = opts.coursePins || {};
    let activePins = {};
    try { activePins = typeof round.active_pins_json === "string" ? JSON.parse(round.active_pins_json || "{}") : (round.active_pins_json || {}); } catch (_) {}
    const allShots = _collectShots(round, opts.extraShots);
    const holeNums = _collectHoleNums(coursePins, allShots, round.holes_count);

    const state = {
      coursePins,
      activePins,
      allShots,
      holeNums,
      distUnit,
      filterHole: opts.hole ? Number(opts.hole) : 0,
      filterDisc: "",
      filterLie: "",
      filterPlayer: "",
      showShots: allShots.length > 0,
      showTees: true,
      showPins: true,
      showAllPins: false,
      showLine: true,
      showDist: true,
      showUser: Boolean(opts.userPos),
      userPos: opts.userPos || null,
      layer: "satellite",
      highlightIdx: -1,
      center: { lat: 39.8283, lng: -98.5795 },
      zoom: 16,
    };
    const meta = _extractMeta(state);
    const isNarrow = window.innerWidth < 720;

    const old = document.getElementById("ll-dg-shotmap-overlay");
    if (old) old.remove();

    const overlay = document.createElement("div");
    overlay.id = "ll-dg-shotmap-overlay";
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:10060;background:rgba(5,9,18,0.86);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:" + (isNarrow ? "6px" : "16px");

    overlay.innerHTML = `
      <div style="width:min(1100px,100%);height:${isNarrow ? "96dvh" : "min(780px,92vh)"};background:var(--bg-card,#111827);border:1px solid var(--border,#273244);border-radius:16px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,0.55)">
        <div style="padding:10px 14px;border-bottom:1px solid var(--border,#273244);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div style="min-width:0">
            <strong style="font-size:14.5px">🛰 GPS Map — Shots, Tees &amp; Pins</strong>
            <span class="muted" style="font-size:11.5px;margin-left:6px">${String(round.course_name || "Round")} • ${String(round.date || "")}</span>
          </div>
          <div style="display:flex;gap:5px;align-items:center">
            <button type="button" class="btn btn-sm btn-primary" id="llsm-sat">Satellite</button>
            <button type="button" class="btn btn-sm btn-ghost" id="llsm-str">Street</button>
            <button type="button" class="btn btn-sm btn-ghost" id="llsm-fit">Fit</button>
            <button type="button" class="btn btn-sm btn-ghost" id="llsm-close">✕</button>
          </div>
        </div>
        <div style="padding:7px 12px;border-bottom:1px solid var(--border-subtle,#1f2937);background:var(--surface-2,#0f172a);display:flex;flex-direction:column;gap:6px">
          <div style="display:flex;gap:4px;overflow-x:auto;padding-bottom:2px" id="llsm-hole-bar">
            <button type="button" class="btn btn-sm ${state.filterHole === 0 ? "btn-primary" : "btn-ghost"}" style="white-space:nowrap;flex-shrink:0" data-llsm-h="0">All (${holeNums.length})</button>
            ${holeNums.map((h) => `<button type="button" class="btn btn-sm ${state.filterHole === h ? "btn-primary" : "btn-ghost"}" style="white-space:nowrap;flex-shrink:0" data-llsm-h="${h}">H${h}</button>`).join("")}
          </div>
          <div id="llsm-filter-bar">${_buildFilterBarHtml(meta, state, "llsm")}</div>
        </div>
        <div style="flex:1;display:grid;${isNarrow ? "grid-template-rows:56% 44%;grid-template-columns:1fr" : "grid-template-columns:1fr 275px"};min-height:0">
          <div style="position:relative;background:#0b1220;overflow:hidden;min-height:220px">
            <canvas id="llsm-canvas" style="width:100%;height:100%;display:block;cursor:grab;touch-action:none"></canvas>
            <div style="position:absolute;top:10px;right:10px;display:flex;flex-direction:column;gap:4px">
              <button type="button" class="btn btn-sm" id="llsm-zi" style="width:32px;height:32px;padding:0;background:rgba(15,23,42,0.88);border:1px solid rgba(255,255,255,0.2);color:#fff">+</button>
              <button type="button" class="btn btn-sm" id="llsm-zo" style="width:32px;height:32px;padding:0;background:rgba(15,23,42,0.88);border:1px solid rgba(255,255,255,0.2);color:#fff">−</button>
            </div>
            <div id="llsm-info" style="position:absolute;left:10px;right:52px;bottom:10px;background:rgba(10,15,28,0.88);color:#e2e8f0;padding:5px 10px;border-radius:8px;font-size:11px;display:none"></div>
          </div>
          <div style="${isNarrow ? "border-top" : "border-left"}:1px solid var(--border,#273244);overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:6px;background:var(--bg-elevated,#0f172a)" id="llsm-side"></div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const canvas = overlay.querySelector("#llsm-canvas");
    const infoEl = overlay.querySelector("#llsm-info");
    const ctx = canvas.getContext("2d");
    const tileCache = new Map();
    let lastHits = [];

    function getVisiblePoints() {
      const pts = [];
      const hList = state.filterHole > 0 ? [state.filterHole] : state.holeNums;
      hList.forEach((h) => {
        const tp = _normalizeHoleEntry(state.coursePins, state.activePins, h);
        if (state.showTees && tp.tee) pts.push(tp.tee);
        if (state.showPins && tp.pin) pts.push(tp.pin);
        if (state.showAllPins) tp.altPins.forEach((ap) => pts.push({ lat: ap.lat, lng: ap.lng }));
      });
      if (state.showShots) {
        _filterShots(state.allShots, { hole: state.filterHole, disc: state.filterDisc, lie: state.filterLie, player: state.filterPlayer }).forEach(({ s }) => {
          if (s.lat != null && s.lng != null) pts.push({ lat: Number(s.lat), lng: Number(s.lng) });
        });
      }
      if (state.showUser && state.userPos && state.userPos.lat != null) pts.push({ lat: Number(state.userPos.lat), lng: Number(state.userPos.lng) });
      return pts;
    }

    function refit() {
      const rect = canvas.getBoundingClientRect();
      const fitted = fitPoints(getVisiblePoints(), rect.width || 700, rect.height || 440);
      state.center = fitted.center;
      state.zoom = fitted.zoom;
    }

    function getTile(l, z, tx, ty) {
      const maxIdx = Math.pow(2, z);
      if (ty < 0 || ty >= maxIdx) return null;
      const wx = ((tx % maxIdx) + maxIdx) % maxIdx;
      const key = `${l}:${z}:${wx}:${ty}`;
      if (tileCache.has(key)) return tileCache.get(key);
      const img = new Image();
      img.crossOrigin = "anonymous";
      const e = { img, loaded: false };
      tileCache.set(key, e);
      img.onload = () => { e.loaded = true; draw(); };
      img.src = tileUrl(l, z, wx, ty);
      return e;
    }

    function draw() {
      lastHits = _drawCanvasScene(ctx, canvas, state, tileCache, getTile, { fallbackW: 700, fallbackH: 440 });
    }

    function renderFilterBar() {
      const fb = overlay.querySelector("#llsm-filter-bar");
      if (!fb) return;
      fb.innerHTML = _buildFilterBarHtml(meta, state, "llsm");
      fb.querySelectorAll("[data-llsm-tog]").forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.llsmTog;
          state[k] = !state[k];
          renderFilterBar();
          renderSidebar();
          draw();
        };
      });
      fb.querySelectorAll("[data-llsm-sel]").forEach((sel) => {
        sel.onchange = () => {
          state[sel.dataset.llsmSel] = sel.value;
          state.highlightIdx = -1;
          renderSidebar();
          refit();
          draw();
        };
      });
    }

    function renderSidebar() {
      const side = overlay.querySelector("#llsm-side");
      const vis = _filterShots(state.allShots, { hole: state.filterHole, disc: state.filterDisc, lie: state.filterLie, player: state.filterPlayer });
      const pinCards = [];
      if (state.showTees || state.showPins || state.showAllPins) {
        (state.filterHole > 0 ? [state.filterHole] : state.holeNums).forEach((h) => {
          const tp = _normalizeHoleEntry(state.coursePins, state.activePins, h);
          if ((state.showTees && tp.tee) || (state.showPins && tp.pin) || (state.showAllPins && tp.altPins.length)) {
            pinCards.push({ h, tp });
          }
        });
      }
      let html = "";
      if (state.showShots) {
        html += `<div class="muted" style="font-size:11px;font-weight:700;padding:0 2px">${vis.length} Shot(s) — tap to focus</div>`;
        html += vis.length ? vis.map(({ s, idx }) => {
          const hCol = FLIGHT_COLORS[(Number(s.hole || 1) - 1) % FLIGHT_COLORS.length];
          const hasGps = s.lat != null && s.lng != null;
          const dStr = Number(s.dist_ft || 0) > 0 ? (distUnit === "m" ? `${Math.round(Number(s.dist_ft) / 3.28084)} m` : `${s.dist_ft} ft`) : "";
          const isMiss = !s.is_mulligan && !s.ignore_missing && Number(s.stroke || 1) === 1 && hasGps && !(Number(s.dist_ft) > 0);
          return `<button type="button" data-llsm-shot="${idx}" style="text-align:left;padding:7px 9px;border-radius:9px;border:1px solid ${state.highlightIdx === idx ? hCol : "var(--border-subtle,#1f2937)"};background:${state.highlightIdx === idx ? "rgba(56,189,248,0.14)" : "var(--surface-2,#111827)"};color:inherit;cursor:pointer;display:flex;flex-direction:column;gap:2px;font-size:11.5px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
              <strong><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${hCol};margin-right:5px"></span>H${s.hole} #${s.stroke || 1} • ${String(s.lie || "Shot")}</strong>
              <span style="font-weight:700;color:${dStr ? "#fde047" : "#94a3b8"}">${dStr || (hasGps ? "GPS" : "—")}</span>
            </div>
            <div class="muted" style="font-size:10.5px">${s.player_name ? `👤 ${s.player_name} • ` : ""}${s.disc_name ? `🥏 ${s.disc_name}` : "No disc"}${s.tag ? ` • ${s.tag}` : ""}${isMiss ? " • ⚠ No tee dist" : ""}</div>
          </button>`;
        }).join("") : `<div class="muted" style="font-size:11.5px;padding:4px 2px">No shots match current filters.</div>`;
      }
      if (pinCards.length) {
        html += `<div class="muted" style="font-size:11px;font-weight:700;padding:6px 2px 0">Tees &amp; Pins (${pinCards.length} hole${pinCards.length === 1 ? "" : "s"})</div>`;
        html += pinCards.map(({ h, tp }) => {
          const hm = (tp.tee && tp.pin) ? haversineMeters(tp.tee.lat, tp.tee.lng, tp.pin.lat, tp.pin.lng) : 0;
          return `<button type="button" data-llsm-jump-h="${h}" style="text-align:left;padding:6px 9px;border-radius:9px;border:1px solid var(--border-subtle,#1f2937);background:var(--surface-2,#111827);color:inherit;cursor:pointer;font-size:11px">
            <strong>H${h}</strong> ${tp.tee ? "🟢 Tee" : "⚪ No Tee"} • ${tp.pin ? `🔴 Pin ${tp.pinKey}` : "⚪ No Pin"}${hm ? ` • <strong>${_formatDist(hm, distUnit)}</strong>` : ""}${tp.altPins.length ? ` • +${tp.altPins.length} alt` : ""}
          </button>`;
        }).join("");
      }
      side.innerHTML = html || `<div class="muted" style="font-size:12px;padding:12px">Enable a layer filter above to inspect map items.</div>`;
      side.querySelectorAll("[data-llsm-shot]").forEach((b) => {
        b.onclick = () => {
          state.highlightIdx = Number(b.dataset.llsmShot);
          const sh = state.allShots[state.highlightIdx];
          if (sh && sh.lat != null && sh.lng != null) {
            state.center = { lat: Number(sh.lat), lng: Number(sh.lng) };
            state.zoom = Math.max(state.zoom, 18);
            infoEl.innerHTML = _formatHitInfo({ kind: "shot", shot: sh }, distUnit);
            infoEl.style.display = "block";
          }
          renderSidebar();
          draw();
        };
      });
      side.querySelectorAll("[data-llsm-jump-h]").forEach((b) => {
        b.onclick = () => {
          state.filterHole = Number(b.dataset.llsmJumpH);
          overlay.querySelectorAll("[data-llsm-h]").forEach((x) => { x.className = `btn btn-sm ${Number(x.dataset.llsmH) === state.filterHole ? "btn-primary" : "btn-ghost"}`; });
          refit(); renderSidebar(); draw();
        };
      });
    }

    let dragging = false, moved = false, sx = 0, sy = 0, sw = null;
    canvas.addEventListener("pointerdown", (e) => { dragging = true; moved = false; sx = e.clientX; sy = e.clientY; sw = latLngToWorld(state.center.lat, state.center.lng, state.zoom); canvas.style.cursor = "grabbing"; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > 5) moved = true;
      state.center = worldToLatLng(sw.x - (e.clientX - sx), sw.y - (e.clientY - sy), state.zoom);
      draw();
    });
    canvas.addEventListener("pointerup", (e) => {
      dragging = false;
      canvas.style.cursor = "grab";
      if (!moved) {
        const rect = canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const hit = [...lastHits].reverse().find((ht) => Math.hypot(px - ht.x, py - ht.y) <= ht.r);
        if (hit) {
          if (hit.kind === "shot") state.highlightIdx = hit.idx;
          infoEl.innerHTML = _formatHitInfo(hit, distUnit);
          infoEl.style.display = "block";
          renderSidebar(); draw();
        } else {
          infoEl.style.display = "none";
        }
      }
    });
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); state.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, state.zoom + (e.deltaY < 0 ? 1 : -1))); draw(); }, { passive: false });

    overlay.querySelector("#llsm-close").onclick = () => { overlay.remove(); window.removeEventListener("resize", draw); };
    overlay.querySelector("#llsm-sat").onclick = () => { state.layer = "satellite"; overlay.querySelector("#llsm-sat").className = "btn btn-sm btn-primary"; overlay.querySelector("#llsm-str").className = "btn btn-sm btn-ghost"; draw(); };
    overlay.querySelector("#llsm-str").onclick = () => { state.layer = "street"; overlay.querySelector("#llsm-str").className = "btn btn-sm btn-primary"; overlay.querySelector("#llsm-sat").className = "btn btn-sm btn-ghost"; draw(); };
    overlay.querySelector("#llsm-fit").onclick = () => { refit(); draw(); };
    overlay.querySelector("#llsm-zi").onclick = () => { state.zoom = Math.min(MAX_ZOOM, state.zoom + 1); draw(); };
    overlay.querySelector("#llsm-zo").onclick = () => { state.zoom = Math.max(MIN_ZOOM, state.zoom - 1); draw(); };
    overlay.querySelectorAll("[data-llsm-h]").forEach((b) => {
      b.onclick = () => {
        state.filterHole = Number(b.dataset.llsmH);
        state.highlightIdx = -1;
        infoEl.style.display = "none";
        overlay.querySelectorAll("[data-llsm-h]").forEach((x) => { x.className = `btn btn-sm ${Number(x.dataset.llsmH) === state.filterHole ? "btn-primary" : "btn-ghost"}`; });
        refit(); renderSidebar(); draw();
      };
    });

    window.addEventListener("resize", draw);
    renderFilterBar();
    renderSidebar();
    requestAnimationFrame(() => { refit(); draw(); });
  }

  function mountShotMap(containerEl, opts) {
    if (!containerEl) return null;
    let round = opts.round || {};
    let distUnit = String(opts.distUnit || "ft").toLowerCase() === "m" ? "m" : "ft";
    let coursePins = opts.coursePins || {};
    const height = Math.max(220, Number(opts.height || 340));
    // "cooperative": one finger / plain wheel scroll the page; two fingers or Ctrl+wheel move the map (feed-safe).
    const coop = opts.gestures === "cooperative";
    let activePins = {};
    try { activePins = typeof round.active_pins_json === "string" ? JSON.parse(round.active_pins_json || "{}") : (round.active_pins_json || {}); } catch (_) {}
    const allShots = _collectShots(round, opts.extraShots);
    const holeNums = _collectHoleNums(coursePins, allShots, round.holes_count);

    const state = {
      coursePins,
      activePins,
      allShots,
      holeNums,
      distUnit,
      filterHole: opts.hole ? Number(opts.hole) : 0,
      filterDisc: "",
      filterLie: "",
      filterPlayer: "",
      showShots: allShots.length > 0 || Boolean(opts.defaultShowShots),
      showTees: true,
      showPins: true,
      showAllPins: Boolean(opts.showAllPins),
      showLine: true,
      showDist: true,
      showUser: Boolean(opts.userPos),
      userPos: opts.userPos || null,
      layer: "satellite",
      highlightIdx: -1,
      center: { lat: 39.8283, lng: -98.5795 },
      zoom: 16,
    };
    const meta = _extractMeta(state);

    containerEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <div style="display:flex;gap:4px;overflow-x:auto;max-width:100%;padding-bottom:2px" class="msh-hole-bar">
          <button type="button" class="btn btn-sm ${state.filterHole === 0 ? "btn-primary" : "btn-ghost"}" data-msh-h="0" style="padding:2px 8px;min-height:26px;font-size:11px;white-space:nowrap;flex-shrink:0">All (${holeNums.length})</button>
          ${holeNums.map((h) => `<button type="button" class="btn btn-sm ${state.filterHole === h ? "btn-primary" : "btn-ghost"}" data-msh-h="${h}" style="padding:2px 7px;min-height:26px;font-size:11px;white-space:nowrap;flex-shrink:0">H${h}</button>`).join("")}
        </div>
        <div style="display:flex;gap:4px;flex-shrink:0">
          <button type="button" class="btn btn-sm btn-primary" data-msh-lay="satellite" style="padding:2px 8px;min-height:26px;font-size:11px">Sat</button>
          <button type="button" class="btn btn-sm btn-ghost" data-msh-lay="street" style="padding:2px 8px;min-height:26px;font-size:11px">Map</button>
          <button type="button" class="btn btn-sm btn-ghost" data-msh-fit="1" style="padding:2px 7px;min-height:26px;font-size:11px">Fit</button>
          <button type="button" class="btn btn-sm btn-ghost" data-msh-full="1" style="padding:2px 8px;min-height:26px;font-size:11px">⤢ Full</button>
        </div>
      </div>
      <div class="msh-filter-bar" style="margin-bottom:7px">${_buildFilterBarHtml(meta, state, "msh")}</div>
      <div style="position:relative;height:${height}px;border-radius:10px;overflow:hidden;border:1px solid var(--border,#273244);background:#0b1220">
        <canvas class="msh-canvas" style="width:100%;height:100%;display:block;cursor:grab;touch-action:${coop ? "pan-y" : "none"}"></canvas>
        ${coop ? `<div class="msh-hint" style="position:absolute;left:50%;top:10px;transform:translateX(-50%);background:rgba(10,15,28,0.9);color:#e2e8f0;padding:5px 11px;border-radius:999px;font-size:11px;pointer-events:none;opacity:0;transition:opacity .2s;white-space:nowrap">Ctrl + scroll to zoom · two fingers to move</div>` : ""}
        <div style="position:absolute;top:8px;right:8px;display:flex;flex-direction:column;gap:3px">
          <button type="button" class="btn btn-sm" data-msh-zi="1" style="width:28px;height:28px;padding:0;background:rgba(15,23,42,0.86);border:1px solid rgba(255,255,255,0.2);color:#fff">+</button>
          <button type="button" class="btn btn-sm" data-msh-zo="1" style="width:28px;height:28px;padding:0;background:rgba(15,23,42,0.86);border:1px solid rgba(255,255,255,0.2);color:#fff">−</button>
        </div>
        <div class="msh-info" style="position:absolute;left:8px;right:44px;bottom:8px;background:rgba(10,15,28,0.86);color:#e2e8f0;padding:4px 9px;border-radius:7px;font-size:10.5px;pointer-events:none">
          🟢 Tee • 🔴 Pin • Tap marker for details • Drag to pan
        </div>
        <div class="msh-act" style="position:absolute;left:8px;bottom:42px;display:none;gap:6px"></div>
      </div>
    `;
    const canvas = containerEl.querySelector(".msh-canvas");
    const infoEl = containerEl.querySelector(".msh-info");
    const actEl = containerEl.querySelector(".msh-act");
    const ctx = canvas.getContext("2d");
    const tileCache = new Map();
    let lastHits = [];

    // Tap-to-move (issue #139): tap your own throw / a tee / a pin, press ✥ Move, then tap where it really was. Taps, not drags:
    // dragging a marker fights with panning the map on a phone. opts.onMove(hit, {lat, lng}) persists it.
    const editable = Boolean(opts.editable && typeof opts.onMove === "function");
    let ownCount = _collectShots(round, null).length;
    let moveTarget = null;
    let selHit = null;
    const actBtnStyle = "border:1px solid rgba(255,255,255,0.25);background:rgba(15,23,42,0.92);color:#fff;border-radius:999px;padding:6px 12px;font-size:12px;min-height:32px;cursor:pointer";
    const hideAct = () => { if (actEl) { actEl.style.display = "none"; actEl.innerHTML = ""; } };
    const offerMove = (hit) => {
      selHit = null;
      if (!editable || !actEl || !hit || (hit.kind !== "shot" && hit.kind !== "tee" && hit.kind !== "pin")) { hideAct(); return; }
      const h2 = { ...hit, own: hit.kind === "shot" ? hit.idx < ownCount : true };
      if (h2.kind === "shot" && !h2.own) { hideAct(); return; }
      if (typeof opts.canMove === "function" && !opts.canMove(h2)) { hideAct(); return; }
      selHit = h2;
      actEl.style.display = "flex";
      actEl.innerHTML = `<button type="button" data-msh-move="1" style="${actBtnStyle}">✥ Move</button>`;
      actEl.querySelector("[data-msh-move]").onclick = () => {
        moveTarget = selHit;
        canvas.style.cursor = "crosshair";
        infoEl.innerHTML = "<strong>✥ Tap the map where it really was</strong>";
        actEl.innerHTML = `<button type="button" data-msh-movecancel="1" style="${actBtnStyle}">Cancel</button>`;
        actEl.querySelector("[data-msh-movecancel]").onclick = () => { moveTarget = null; canvas.style.cursor = "grab"; hideAct(); infoEl.innerHTML = _formatHitInfo(selHit, state.distUnit); };
      };
    };
    const doMove = (px, py, rect) => {
      const w = Math.max(120, Math.floor(rect.width || 620));
      const h = Math.max(120, Math.floor(rect.height || height));
      const cw = latLngToWorld(state.center.lat, state.center.lng, state.zoom);
      const ll = worldToLatLng(cw.x - w / 2 + px, cw.y - h / 2 + py, state.zoom);
      const pos = { lat: round6(ll.lat), lng: round6(ll.lng) };
      const t = moveTarget;
      moveTarget = null;
      canvas.style.cursor = "grab";
      hideAct();
      if (t.kind === "shot") {
        const o = state.allShots[t.idx];
        if (o) { o.lat = pos.lat; o.lng = pos.lng; }
      } else {
        const hk = String(t.hole);
        const e = state.coursePins[hk] || (state.coursePins[hk] = {});
        if (t.kind === "tee") { e.tee_lat = pos.lat; e.tee_lng = pos.lng; }
        else {
          const m = (e.pins && typeof e.pins === "object") ? e.pins : ((e.positions && typeof e.positions === "object") ? e.positions : (e.pins = {}));
          m[t.pinKey] = { ...(m[t.pinKey] || {}), lat: pos.lat, lng: pos.lng };
        }
      }
      try { opts.onMove(t, pos); } catch (err) { console.warn("map move failed", err); }
      infoEl.innerHTML = `<strong>Moved ✓</strong> <span style="opacity:.8">${pos.lat}, ${pos.lng}</span>`;
      draw();
    };

    const getPts = () => {
      const pts = [];
      (state.filterHole > 0 ? [state.filterHole] : state.holeNums).forEach((h) => {
        const tp = _normalizeHoleEntry(state.coursePins, state.activePins, h);
        if (state.showTees && tp.tee) pts.push(tp.tee);
        if (state.showPins && tp.pin) pts.push(tp.pin);
        if (state.showAllPins) tp.altPins.forEach((ap) => pts.push({ lat: ap.lat, lng: ap.lng }));
      });
      if (state.showShots) {
        _filterShots(state.allShots, { hole: state.filterHole, disc: state.filterDisc, lie: state.filterLie, player: state.filterPlayer }).forEach(({ s }) => {
          if (s.lat != null && s.lng != null) pts.push({ lat: Number(s.lat), lng: Number(s.lng) });
        });
      }
      if (state.showUser && state.userPos && state.userPos.lat != null) pts.push({ lat: Number(state.userPos.lat), lng: Number(state.userPos.lng) });
      return pts;
    };
    const refit = () => {
      const rect = canvas.getBoundingClientRect();
      const f = fitPoints(getPts(), rect.width || 620, height, { pad: opts.fitPad, single: opts.fitSingle });
      state.center = f.center;
      state.zoom = f.zoom;
    };
    const getTile = (l, z, tx, ty) => {
      const maxIdx = Math.pow(2, z);
      if (ty < 0 || ty >= maxIdx) return null;
      const wx = ((tx % maxIdx) + maxIdx) % maxIdx;
      const key = `${l}:${z}:${wx}:${ty}`;
      if (tileCache.has(key)) return tileCache.get(key);
      const img = new Image();
      img.crossOrigin = "anonymous";
      const e = { img, loaded: false };
      tileCache.set(key, e);
      img.onload = () => { e.loaded = true; draw(); };
      img.src = tileUrl(l, z, wx, ty);
      return e;
    };
    const draw = () => {
      lastHits = _drawCanvasScene(ctx, canvas, state, tileCache, getTile, { fallbackW: 620, fallbackH: height });
    };
    const bindFilters = () => {
      const fb = containerEl.querySelector(".msh-filter-bar");
      if (!fb) return;
      fb.innerHTML = _buildFilterBarHtml(_extractMeta(state), state, "msh");
      fb.querySelectorAll("[data-msh-tog]").forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.mshTog;
          state[k] = !state[k];
          bindFilters();
          draw();
        };
      });
      fb.querySelectorAll("[data-msh-sel]").forEach((sel) => {
        sel.onchange = () => {
          state[sel.dataset.mshSel] = sel.value;
          state.highlightIdx = -1;
          refit();
          draw();
        };
      });
    };

    let drag = false, moved = false, sx = 0, sy = 0, sw = null;
    const touches = new Map(); // active touch pointers (cooperative mode)
    let pinch = null, hintTimer = null;
    const hintEl = containerEl.querySelector(".msh-hint");
    const showHint = () => { if (!hintEl) return; hintEl.style.opacity = "1"; clearTimeout(hintTimer); hintTimer = setTimeout(() => { hintEl.style.opacity = "0"; }, 1400); };
    const tDist = () => { const p = [...touches.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
    const tMid = () => { const p = [...touches.values()]; return { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 }; };
    canvas.addEventListener("pointerdown", (e) => {
      if (coop && e.pointerType === "touch") {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2) { const m = tMid(); pinch = { d: tDist(), z: state.zoom, mx: m.x, my: m.y, w: latLngToWorld(state.center.lat, state.center.lng, state.zoom) }; drag = false; canvas.style.touchAction = "none"; }
        else showHint();
        return; // one finger: the browser scrolls the page
      }
      drag = true; moved = false; sx = e.clientX; sy = e.clientY; sw = latLngToWorld(state.center.lat, state.center.lng, state.zoom); canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (coop && e.pointerType === "touch") {
        if (!touches.has(e.pointerId)) return;
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch && touches.size >= 2) {
          const m = tMid();
          const nz = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(pinch.z + Math.log2(tDist() / pinch.d))));
          const k = Math.pow(2, nz - pinch.z);
          state.zoom = nz;
          state.center = worldToLatLng(pinch.w.x * k - (m.x - pinch.mx), pinch.w.y * k - (m.y - pinch.my), nz);
          draw();
        }
        return;
      }
      if (!drag) return;
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > 5) moved = true;
      state.center = worldToLatLng(sw.x - (e.clientX - sx), sw.y - (e.clientY - sy), state.zoom);
      draw();
    });
    const endTouch = (e) => {
      if (!(coop && e.pointerType === "touch")) return false;
      touches.delete(e.pointerId);
      if (touches.size < 2) { pinch = null; canvas.style.touchAction = "pan-y"; }
      return true;
    };
    canvas.addEventListener("pointercancel", (e) => { endTouch(e); drag = false; });
    canvas.addEventListener("pointerup", (e) => {
      const wasTouch = coop && e.pointerType === "touch";
      const single = wasTouch && touches.size === 1;
      if (endTouch(e) && !single) return;
      drag = false;
      // A tap (touch: single finger that never scrolled) still selects a marker.
      if (!moved && (!wasTouch || single)) {
        const rect = canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        if (moveTarget) { doMove(px, py, rect); return; }
        const hit = [...lastHits].reverse().find((ht) => Math.hypot(px - ht.x, py - ht.y) <= ht.r);
        if (hit) {
          state.highlightIdx = hit.kind === "shot" ? hit.idx : -1;
          infoEl.innerHTML = _formatHitInfo(hit, state.distUnit);
          offerMove(hit);
          draw();
        }
      }
    });
    canvas.addEventListener("wheel", (e) => {
      if (coop && !(e.ctrlKey || e.metaKey)) { showHint(); return; } // let the page scroll
      e.preventDefault();
      state.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, state.zoom + (e.deltaY < 0 ? 1 : -1)));
      draw();
    }, { passive: false });

    containerEl.querySelectorAll("[data-msh-h]").forEach((b) => {
      b.onclick = () => {
        state.filterHole = Number(b.dataset.mshH);
        state.highlightIdx = -1;
        containerEl.querySelectorAll("[data-msh-h]").forEach((x) => { x.className = `btn btn-sm ${Number(x.dataset.mshH) === state.filterHole ? "btn-primary" : "btn-ghost"}`; });
        if (typeof opts.onHoleChange === "function") opts.onHoleChange(state.filterHole);
        refit(); draw();
      };
    });
    containerEl.querySelectorAll("[data-msh-lay]").forEach((b) => {
      b.onclick = () => {
        state.layer = b.dataset.mshLay;
        containerEl.querySelectorAll("[data-msh-lay]").forEach((x) => { x.className = `btn btn-sm ${x.dataset.mshLay === state.layer ? "btn-primary" : "btn-ghost"}`; });
        draw();
      };
    });
    const ziBtn = containerEl.querySelector("[data-msh-zi]");
    const zoBtn = containerEl.querySelector("[data-msh-zo]");
    const fitBtn = containerEl.querySelector("[data-msh-fit]");
    const fullBtn = containerEl.querySelector("[data-msh-full]");
    if (ziBtn) ziBtn.onclick = () => { state.zoom = Math.min(MAX_ZOOM, state.zoom + 1); draw(); };
    if (zoBtn) zoBtn.onclick = () => { state.zoom = Math.max(MIN_ZOOM, state.zoom - 1); draw(); };
    if (fitBtn) fitBtn.onclick = () => { refit(); draw(); };
    if (fullBtn) fullBtn.onclick = () => openShotMap({ round, coursePins: state.coursePins, extraShots: opts.extraShots, distUnit: state.distUnit, hole: state.filterHole, userPos: state.userPos });

    bindFilters();
    requestAnimationFrame(() => { refit(); draw(); });

    return {
      update(next) {
        if (!next) return;
        if (next.userPos !== undefined) {
          const hadUser = Boolean(state.userPos);
          state.userPos = next.userPos;
          if (!hadUser && state.userPos) { state.showUser = true; bindFilters(); }
        }
        if (next.coursePins) state.coursePins = next.coursePins;
        if (next.activePins) state.activePins = next.activePins;
        if (next.round) { round = next.round; state.allShots = _collectShots(round, next.extraShots); ownCount = _collectShots(round, null).length; bindFilters(); }
        draw();
      },
      centerOn(lat, lng, z) {
        if (lat == null || lng == null) return;
        state.center = { lat: Number(lat), lng: Number(lng) };
        if (z) state.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
        draw();
      },
      refit() { refit(); draw(); },
    };
  }

  function openCourseMap(opts) {
    const course = opts.course || {};
    let pins = {};
    try { pins = typeof course.hole_pins_json === "string" ? JSON.parse(course.hole_pins_json || "{}") : (course.hole_pins_json || {}); } catch (_) {}
    const fakeRound = {
      course_name: course.name || "Course",
      date: course.layout || "Main 18",
      active_pins_json: "{}",
      shot_log_json: JSON.stringify(
        Object.keys(pins)
          .filter((k) => /^\d+$/.test(k))
          .map((k) => ({ hole: Number(k), stroke: 1, lie: "Hole Overview", lat: null, lng: null }))
      ),
    };
    openShotMap({ round: fakeRound, coursePins: pins, distUnit: course.distance_unit || "ft" });
  }

  global.LifeLedgerMapPicker = {
    open: openMapPicker,
    openShotMap,
    mountShotMap,
    openCourseMap,
    latLngToWorld,
    worldToLatLng,
    tileUrl,
    haversineMeters,
    metersPerPixel,
    gpsFix,
  };
})(window);
