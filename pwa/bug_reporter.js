/* LifeLedger Shared Personal Bug Reporter (Desktop + Mobile PWA).
 * Personal self-hosted issue log — reports sync only to YOUR paired sync server.
 * Zero third-party trackers. User controls exact telemetry level (none/minimal/standard/detailed).
 */
(function () {
  "use strict";

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const _errBuf = [];
  if (!window.__llBugErrHooked) {
    window.__llBugErrHooked = true;
    window.addEventListener("error", (ev) => {
      try {
        _errBuf.push(`${String(ev.message || "Error").slice(0, 140)} @ ${String(ev.filename || "").split("/").pop()}:${ev.lineno || 0}`);
        if (_errBuf.length > 10) _errBuf.shift();
      } catch {}
    });
    window.addEventListener("unhandledrejection", (ev) => {
      try {
        const msg = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : "Unhandled rejection";
        _errBuf.push("Promise: " + String(msg).slice(0, 140));
        if (_errBuf.length > 10) _errBuf.shift();
      } catch {}
    });
  }

  let _cfg = {
    source: "desktop",
    version: "",
    getView: () => "",
    getPrefs: () => ({
      enabled: false,
      fabEnabled: false,
      fabPos: "bottom-left",
      telemetry: "minimal",
      defaultMode: "basic",
      autoSync: true,
    }),
    submitReport: async () => ({ ok: false }),
    listReports: async () => [],
    deleteReport: async () => {},
    toast: (msg) => console.log(msg),
  };

  function collectTelemetry(level) {
    if (level === "none") return {};
    const out = {
      source: _cfg.source,
      app_version: _cfg.version || "",
      view: String(_cfg.getView() || ""),
      ts: new Date().toISOString(),
    };
    if (level === "standard" || level === "detailed") {
      out.screen = `${window.innerWidth}x${window.innerHeight}`;
      out.online = navigator.onLine;
      out.platform = String(navigator.platform || "").slice(0, 48);
      out.layout = document.documentElement.getAttribute("data-layout") || document.documentElement.getAttribute("data-app-layout") || "";
      out.theme = document.documentElement.getAttribute("data-theme") || "";
      out.standalone = Boolean((window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone);
    }
    if (level === "detailed") {
      out.recent_errors = _errBuf.slice(-10);
      if ("Notification" in window) out.notif_permission = Notification.permission;
      if (navigator.serviceWorker && navigator.serviceWorker.controller) out.sw_active = true;
    }
    return out;
  }

  function applyFab() {
    let fab = document.getElementById("ll-bug-fab");
    const prefs = _cfg.getPrefs() || {};
    if (!prefs.enabled || !prefs.fabEnabled) {
      if (fab) fab.remove();
      return;
    }
    if (!fab) {
      fab = document.createElement("button");
      fab.id = "ll-bug-fab";
      fab.type = "button";
      fab.title = "Report a Bug (Personal Issue Log)";
      fab.setAttribute("aria-label", "Report a Bug");
      fab.textContent = "🐛";
      fab.onclick = () => openModal();
      document.body.appendChild(fab);
    }
    const isRight = prefs.fabPos === "bottom-right";
    fab.style.cssText = [
      "position:fixed",
      "bottom:" + (_cfg.source === "mobile" ? "84px" : "20px"),
      isRight ? "right:18px" : "left:18px",
      isRight ? "left:auto" : "right:auto",
      "width:46px",
      "height:46px",
      "border-radius:999px",
      "border:1px solid rgba(255,255,255,0.22)",
      "background:linear-gradient(135deg,#22c55e,#16a34a)",
      "color:#06120b",
      "font-size:20px",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "cursor:pointer",
      "z-index:1100",
      "box-shadow:0 10px 26px rgba(0,0,0,0.42)",
    ].join(";");
  }

  function closeModal() {
    const bd = document.getElementById("ll-bug-modal-bd");
    if (bd) bd.remove();
  }

  function openModal() {
    closeModal();
    const prefs = _cfg.getPrefs() || {};
    if (!prefs.enabled) {
      _cfg.toast("Bug reporting is disabled. Enable it in Settings → Bug Reporter first.", true);
      return;
    }
    let mode = prefs.defaultMode === "advanced" ? "advanced" : "basic";
    let telLvl = prefs.telemetry || "minimal";

    const bd = document.createElement("div");
    bd.id = "ll-bug-modal-bd";
    bd.style.cssText = "position:fixed;inset:0;z-index:1500;background:rgba(4,7,12,0.68);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px";
    bd.onclick = (e) => { if (e.target === bd) closeModal(); };

    const card = document.createElement("div");
    card.style.cssText = "width:min(540px,100%);max-height:88vh;overflow-y:auto;background:var(--surface,#141923);color:var(--text,#f1f5f9);border:1px solid var(--border,rgba(255,255,255,0.14));border-radius:14px;padding:16px;box-shadow:0 24px 60px rgba(0,0,0,0.55);display:flex;flex-direction:column;gap:12px";

    const renderBody = () => {
      const telObj = collectTelemetry(telLvl);
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <div>
            <div style="font-weight:800;font-size:16px">🐛 Bug Reporter</div>
            <div style="font-size:11px;opacity:0.7">Personal issue log — syncs only to your own LifeLedger Sync Server</div>
          </div>
          <button type="button" id="llb-close" style="background:transparent;border:1px solid rgba(255,255,255,0.16);color:inherit;border-radius:8px;width:32px;height:32px;cursor:pointer">✕</button>
        </div>
        <div style="display:flex;gap:6px">
          <button type="button" id="llb-mode-basic" style="flex:1;padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);cursor:pointer;font-weight:700;background:${mode === "basic" ? "var(--accent,#22c55e)" : "transparent"};color:${mode === "basic" ? "#06120b" : "inherit"}">Basic</button>
          <button type="button" id="llb-mode-adv" style="flex:1;padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);cursor:pointer;font-weight:700;background:${mode === "advanced" ? "var(--accent,#22c55e)" : "transparent"};color:${mode === "advanced" ? "#06120b" : "inherit"}">Advanced</button>
        </div>
        <form id="llb-form" style="display:flex;flex-direction:column;gap:10px">
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px">
            <span style="font-weight:600">Title *</span>
            <input id="llb-title" type="text" required maxlength="160" placeholder="Quick summary of the bug…" style="padding:9px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:var(--surface-2,#0f141d);color:inherit;font-size:13.5px" />
          </label>
          ${mode === "advanced" ? `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label style="display:flex;flex-direction:column;gap:4px;font-size:12px">
                <span>Severity</span>
                <select id="llb-sev" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:var(--surface-2,#0f141d);color:inherit">
                  <option value="low">Low</option>
                  <option value="normal" selected>Normal</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
              <label style="display:flex;flex-direction:column;gap:4px;font-size:12px">
                <span>Category</span>
                <select id="llb-cat" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:var(--surface-2,#0f141d);color:inherit">
                  <option value="general">General</option>
                  <option value="ui">UI / Layout</option>
                  <option value="sync">Sync</option>
                  <option value="notifications">Notifications</option>
                  <option value="finance">Finance</option>
                  <option value="mail">Mail</option>
                  <option value="widgets">Widgets</option>
                  <option value="importer">Importer</option>
                  <option value="performance">Performance</option>
                </select>
              </label>
            </div>
            <label style="display:flex;flex-direction:column;gap:4px;font-size:12px">
              <span>Steps to Reproduce (Optional)</span>
              <textarea id="llb-steps" rows="2" maxlength="3000" placeholder="1. Open… 2. Tap…" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:var(--surface-2,#0f141d);color:inherit;font-size:12.5px"></textarea>
            </label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label style="display:flex;flex-direction:column;gap:4px;font-size:12px">
                <span>Expected (Optional)</span>
                <input id="llb-exp" type="text" maxlength="1500" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:var(--surface-2,#0f141d);color:inherit" />
              </label>
              <label style="display:flex;flex-direction:column;gap:4px;font-size:12px">
                <span>Actual (Optional)</span>
                <input id="llb-act" type="text" maxlength="1500" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:var(--surface-2,#0f141d);color:inherit" />
              </label>
            </div>
          ` : ""}
          <label style="display:flex;flex-direction:column;gap:4px;font-size:12px">
            <span>Telemetry Included</span>
            <select id="llb-tel" style="padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:var(--surface-2,#0f141d);color:inherit">
              <option value="none"${telLvl === "none" ? " selected" : ""}>None — zero diagnostics attached</option>
              <option value="minimal"${telLvl === "minimal" ? " selected" : ""}>Minimal — version, source, current view</option>
              <option value="standard"${telLvl === "standard" ? " selected" : ""}>Standard — + screen size, OS, theme/layout</option>
              <option value="detailed"${telLvl === "detailed" ? " selected" : ""}>Detailed — + recent JS errors &amp; notif status</option>
            </select>
          </label>
          ${mode === "advanced" && telLvl !== "none" ? `<details style="font-size:11px"><summary style="cursor:pointer;opacity:0.75">Preview telemetry JSON</summary><pre style="margin-top:6px;padding:8px;border-radius:8px;background:rgba(0,0,0,0.3);overflow-x:auto">${esc(JSON.stringify(telObj, null, 2))}</pre></details>` : ""}
          <button type="submit" id="llb-submit" style="padding:10px 14px;border-radius:9px;border:none;background:var(--accent,#22c55e);color:#06120b;font-weight:800;font-size:13.5px;cursor:pointer">Submit Bug Report</button>
        </form>
      `;

      card.querySelector("#llb-close").onclick = closeModal;
      card.querySelector("#llb-mode-basic").onclick = () => { const t = card.querySelector("#llb-title").value; mode = "basic"; renderBody(); card.querySelector("#llb-title").value = t; };
      card.querySelector("#llb-mode-adv").onclick = () => { const t = card.querySelector("#llb-title").value; mode = "advanced"; renderBody(); card.querySelector("#llb-title").value = t; };
      card.querySelector("#llb-tel").onchange = (e) => { const t = card.querySelector("#llb-title").value; telLvl = e.target.value; renderBody(); card.querySelector("#llb-title").value = t; };
      card.querySelector("#llb-form").onsubmit = async (e) => {
        e.preventDefault();
        const title = (card.querySelector("#llb-title").value || "").trim();
        if (!title) return;
        const btn = card.querySelector("#llb-submit");
        btn.disabled = true;
        btn.textContent = "Sending…";
        const payload = {
          source: _cfg.source,
          title,
          severity: mode === "advanced" ? card.querySelector("#llb-sev").value : "normal",
          category: mode === "advanced" ? card.querySelector("#llb-cat").value : "general",
          steps: mode === "advanced" ? card.querySelector("#llb-steps").value : "",
          expected: mode === "advanced" ? card.querySelector("#llb-exp").value : "",
          actual: mode === "advanced" ? card.querySelector("#llb-act").value : "",
          telemetry_level: telLvl,
          telemetry: collectTelemetry(telLvl),
        };
        try {
          const res = await _cfg.submitReport(payload);
          const syncNote = res && res.synced === false ? " (saved locally — not synced yet)" : " ✓";
          _cfg.toast(`Bug report saved${syncNote}`);
          closeModal();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Submit Bug Report";
          _cfg.toast((err && err.message) || "Could not submit bug report.", true);
        }
      };
      requestAnimationFrame(() => {
        const ti = card.querySelector("#llb-title");
        if (ti) ti.focus();
      });
    };

    bd.appendChild(card);
    document.body.appendChild(bd);
    renderBody();
  }

  function init(cfg) {
    _cfg = Object.assign({}, _cfg, cfg || {});
    applyFab();
  }

  window.LifeLedgerBugReporter = { init, applyFab, openModal, closeModal, collectTelemetry };
})();
