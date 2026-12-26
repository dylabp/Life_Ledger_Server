/**
 * LifeLedger Mobile PWA — Virtual File Cabinet Module
 * Local-first filing cabinet with:
 *  - Sync DISABLED by default (main setting — opt-in metadata & optional blob sync)
 *  - 6 Cabinet Themes, 5 Mobile Layouts (Drawers, Cards, List, Gallery, Timeline) & 4 Depth Modes
 *  - Interactive 4-Step Setup Wizard + Clear Risk Disclaimers
 *  - Camera / Scan capture + PDF/image/doc upload
 *  - Optional Secondary Passphrase Double Encryption (WebCrypto PBKDF2 + AES-256-GCM, Desktop-compatible!)
 */
window.MobileFileCabinet = (function () {
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const LS_KEY = "ll_m_file_cabinet_local_v1";
  const CAB_THEMES = [
    ["classic_steel", "🗄 Steel"],
    ["oak_study", "🪵 Oak"],
    ["minimal_glass", "🪟 Glass"],
    ["archive_dark", "🌑 Archive"],
    ["blueprint", "📐 Blueprint"],
    ["inherit", "🎨 App Theme"],
  ];
  const CAB_LAYOUTS = [
    ["drawers", "🗄 Drawers"],
    ["grid", "⊞ Cards"],
    ["list", "☰ List"],
    ["gallery", "🖼 Gallery"],
    ["timeline", "◷ Timeline"],
  ];
  const CAB_DEPTHS = [
    ["simple", "Simple"],
    ["basic", "Basic"],
    ["advanced", "Advanced"],
    ["full", "Full"],
  ];
  const STARTERS = [
    ["home", "Home & Lease", "🏠", "#3b82f6", 0],
    ["taxes", "Taxes & IRS", "§", "#8b5cf6", 1],
    ["medical", "Medical & Rx", "🏥", "#ef4444", 1],
    ["auto", "Auto & Titles", "🚗", "#f59e0b", 0],
    ["receipts", "Receipts & Warranties", "🧾", "#10b981", 0],
    ["ids_legal", "IDs & Legal", "🪪", "#0f766e", 1],
    ["school", "School & Certs", "🎓", "#06b6d4", 0],
    ["work", "Work & Paystubs", "💼", "#6366f1", 0],
    ["insurance", "Insurance", "🛡", "#ec4899", 1],
    ["misc", "Scans & Misc", "🗂", "#64748b", 0],
  ];
  const DOC_TYPES = [
    ["scan", "Scan / Paper"], ["receipt", "Receipt"], ["warranty", "Warranty"],
    ["id_legal", "ID / Legal"], ["tax", "Tax Doc"], ["medical", "Medical / Rx"],
    ["auto", "Auto / Title"], ["lease_home", "Home / Lease"], ["insurance", "Insurance"],
    ["work_paystub", "Work / Paystub"], ["school", "School / Cert"], ["other", "Other"],
  ];

  // Runtime-only secondary key (never persisted)
  let _key = null;
  let _keySalt = "";

  const _b64ToBytes = (b64) => {
    const bin = atob(String(b64 || "").split(",").pop().trim());
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  const _bytesToB64 = (bytes) => {
    let bin = "";
    const arr = new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return btoa(bin);
  };
  async function _derive(pass, saltB64, iters = 310000) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: _b64ToBytes(saltB64), iterations: Number(iters || 310000), hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
    );
  }
  async function _makeVerifier(pass) {
    const saltB64 = _bytesToB64(crypto.getRandomValues(new Uint8Array(16)));
    const key = await _derive(pass, saltB64, 310000);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode("LL_CABINET_OK_V1"));
    _key = key; _keySalt = saltB64;
    return { pass_salt: saltB64, pass_iters: 310000, verify_iv: _bytesToB64(iv), verify_ct: _bytesToB64(ct) };
  }
  async function _unlock(pass, sec) {
    const key = await _derive(pass, sec.pass_salt, sec.pass_iters || 310000);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: _b64ToBytes(sec.verify_iv) }, key, _b64ToBytes(sec.verify_ct));
    if (new TextDecoder().decode(pt) !== "LL_CABINET_OK_V1") throw new Error("Incorrect passphrase.");
    _key = key; _keySalt = sec.pass_salt;
  }
  async function _encStr(str) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, _key, new TextEncoder().encode(String(str || "")));
    return { ct: _bytesToB64(ct), enc_iv: _bytesToB64(iv), enc_salt: _keySalt, enc_iters: 310000, enc_alg: "AES-256-GCM" };
  }
  async function _decStr(ctB64, ivB64) {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: _b64ToBytes(ivB64) }, _key, _b64ToBytes(ctB64));
    return new TextDecoder().decode(pt);
  }

  function _readLocal() {
    try {
      const o = JSON.parse(localStorage.getItem(LS_KEY) || "null");
      if (o && typeof o === "object") {
        return {
          drawers: Array.isArray(o.drawers) ? o.drawers : [],
          items: Array.isArray(o.items) ? o.items : [],
          blobs: o.blobs && typeof o.blobs === "object" ? o.blobs : {},
          security: o.security && typeof o.security === "object" ? o.security : { double_enc_enabled: 0 },
        };
      }
    } catch {}
    return { drawers: [], items: [], blobs: {}, security: { double_enc_enabled: 0 } };
  }
  function _saveLocal(data) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(data)); return true; }
    catch { return false; }
  }
  const _nextId = (arr) => arr.reduce((m, x) => Math.max(m, Number(x.id || 0)), 0) + 1;
  const _fmtBytes = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n || 0} B`;

  function _getCfg(readPref) {
    return {
      theme: readPref("cabinet_theme", "classic_steel"),
      layout: readPref("cabinet_layout", "drawers"),
      depth: readPref("cabinet_depth", "basic"),
      syncOn: readPref("cabinet_sync_enabled", "0") === "1",
      blobSyncOn: readPref("cabinet_blob_sync_enabled", "0") === "1",
      wizardDone: readPref("cabinet_wizard_done", "0") === "1",
    };
  }

  function _themeStyle(t) {
    const map = {
      classic_steel: "border-left:4px solid #d4a853;background:rgba(71,85,105,0.16)",
      oak_study: "border-left:4px solid #e5b869;background:rgba(120,74,38,0.18)",
      minimal_glass: "border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.05)",
      archive_dark: "border-left:4px solid #10b981;background:rgba(15,23,42,0.45)",
      blueprint: "border:1px dashed rgba(96,165,250,0.45);background:rgba(30,58,138,0.18)",
      inherit: "",
    };
    return map[t] || "";
  }

  function _loadActiveData(cfg, tbl) {
    if (cfg.syncOn && tbl) {
      const sDr = tbl("file_cabinet_drawers");
      const sIt = tbl("file_cabinet_items");
      const sSec = tbl("file_cabinet_security")[0];
      if (sDr.length || sIt.length || sSec) {
        const loc = _readLocal();
        return { drawers: sDr, items: sIt, blobs: loc.blobs || {}, security: sSec || loc.security };
      }
    }
    return _readLocal();
  }

  function _persistData(data, cfg, state, ensureTable, saveLocal) {
    const ok = _saveLocal(data);
    if (cfg.syncOn && state && state.snapshot && state.snapshot.tables) {
      state.snapshot.tables.file_cabinet_drawers = data.drawers;
      state.snapshot.tables.file_cabinet_items = data.items;
      state.snapshot.tables.file_cabinet_security = [{ id: 1, ...(data.security || {}) }];
      if (cfg.blobSyncOn) {
        state.snapshot.tables.file_cabinet_blobs = Object.entries(data.blobs || {}).map(([item_id, data_base64]) => ({ item_id: Number(item_id), data_base64 }));
      }
      if (saveLocal) saveLocal();
    }
    return ok;
  }

  function renderPage({ state, readPref, tbl, backToMore }) {
    const cfg = _getCfg(readPref);
    const data = _loadActiveData(cfg, tbl);
    const drawers = data.drawers || [];
    const items = data.items || [];
    const q = String(state.mCabSearch || "").trim().toLowerCase();
    const drId = state.mCabDrawer || "__all__";
    const filtered = items.filter((it) => {
      if (drId !== "__all__" && String(it.drawer_id || "") !== String(drId)) return false;
      if (q && !`${it.title} ${it.tags || ""} ${it.notes || ""} ${it.issuer || ""} ${it.doc_type || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const doubleOn = Boolean(data.security && data.security.double_enc_enabled);
    const unlocked = Boolean(_key);

    const listHtml = filtered.length
      ? filtered.map((it) => {
          const dr = drawers.find((d) => String(d.id) === String(it.drawer_id));
          return `<div class="m-row" style="align-items:flex-start;gap:8px">
            <div class="m-row-main">
              <div class="m-row-title">${it.is_starred ? "★ " : ""}${esc(it.title)} ${it.is_double_encrypted ? `<span class="m-pill amber" style="font-size:9px">🔒 2×</span>` : ""}</div>
              <div class="m-row-sub">${esc(it.doc_type || "scan")}${dr ? ` • ${esc(dr.icon)} ${esc(dr.name)}` : ""}${it.doc_date ? ` • ${esc(it.doc_date)}` : ""}${it.size_bytes ? ` • ${_fmtBytes(it.size_bytes)}` : ""}</div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0">
              ${it.has_blob ? `<button type="button" class="m-btn primary sm" style="min-height:28px;padding:2px 8px;font-size:11px" data-mcab-view="${it.id}">View</button>` : ""}
              <button type="button" class="m-btn danger sm" style="min-height:28px;padding:2px 8px;font-size:11px" data-mcab-del="${it.id}">×</button>
            </div>
          </div>`;
        }).join("")
      : `<div class="m-muted" style="font-size:12.5px;padding:8px 0">No files here yet — tap <strong>+ File / Scan</strong> to add one.</div>`;

    return `${backToMore || ""}
      <div class="m-card" style="${_themeStyle(cfg.theme)}">
        <div class="m-card-title">
          <span>🗄 File Cabinet</span>
          <span class="m-pill ${cfg.syncOn ? "green" : "neutral"}" style="font-size:10px">${cfg.syncOn ? (cfg.blobSyncOn ? "☁ Meta+Files" : "☁ Meta Only") : "💾 Local Only"}</span>
        </div>
        <div class="m-row-sub">${drawers.length} drawer(s) • ${items.length} file(s) ${doubleOn ? (unlocked ? "• 🔓 2× Unlocked" : "• 🔒 2× Locked") : ""}</div>
        <div class="m-btn-row" style="flex-wrap:wrap;margin-top:4px">
          <button type="button" class="m-btn primary sm" id="btn-mcab-add">+ File / Scan</button>
          <button type="button" class="m-btn sm" id="btn-mcab-drawer">+ Drawer</button>
          ${doubleOn ? `<button type="button" class="m-btn sm" id="btn-mcab-lock">${unlocked ? "🔒 Lock" : "🔓 Unlock"}</button>` : ""}
          <button type="button" class="m-btn sm" id="btn-mcab-set">⚙ Sync/Sec</button>
          <button type="button" class="m-btn sm" id="btn-mcab-wiz">🧭 Wizard</button>
        </div>
      </div>

      ${!cfg.wizardDone ? `<div class="m-banner warn" id="btn-mcab-wiz-banner" style="cursor:pointer">🧭 <strong>First time?</strong> Tap to run the File Cabinet Setup Wizard (themes, layouts, drawers, sync OFF by default &amp; risk notice).</div>` : ""}

      <div class="m-card" style="padding:10px 12px;gap:8px">
        <input class="m-input" id="mcab-search" value="${esc(state.mCabSearch || "")}" placeholder="Search files, tags, notes…" />
        <div class="m-chip-bar" style="padding:0;flex-wrap:wrap">
          <button type="button" class="m-chip ${drId === "__all__" ? "active" : ""}" data-mcab-dr="__all__">All (${items.length})</button>
          ${drawers.map((d) => `<button type="button" class="m-chip ${String(drId) === String(d.id) ? "active" : ""}" data-mcab-dr="${d.id}">${esc(d.icon)} ${esc(d.name)}</button>`).join("")}
        </div>
      </div>

      <div class="m-card">${listHtml}</div>`;
  }

  function wireEvents({ state, readPref, savePref, tbl, ensureTable, saveLocal, openSheet, closeSheet, toast, rerender }) {
    const cfg = _getCfg(readPref);
    const data = _loadActiveData(cfg, tbl);

    const sInp = document.getElementById("mcab-search");
    if (sInp) sInp.onchange = () => { state.mCabSearch = sInp.value; rerender(); };
    document.querySelectorAll("[data-mcab-dr]").forEach((b) => {
      b.onclick = () => { state.mCabDrawer = b.dataset.mcabDr; rerender(); };
    });

    const openUnlock = (onOk) => {
      openSheet(`<h3>🔓 Unlock Secondary Key</h3>
        <form id="mcab-ul-form" style="display:flex;flex-direction:column;gap:9px">
          <div class="m-muted" style="font-size:12px">Required to access double-encrypted cabinet files.${data.security.hint ? `<br/><strong>Hint:</strong> ${esc(data.security.hint)}` : ""}</div>
          <div class="m-field"><label>Secondary Passphrase</label><input class="m-input" type="password" name="pass" required /></div>
          <div class="m-btn-row"><button type="button" class="m-btn" id="mcab-ul-c">Cancel</button><button type="submit" class="m-btn primary">Unlock</button></div>
        </form>`, { skipAutoMode: true });
      document.getElementById("mcab-ul-c").onclick = closeSheet;
      document.getElementById("mcab-ul-form").onsubmit = async (e) => {
        e.preventDefault();
        try { await _unlock(e.target.pass.value, data.security); closeSheet(); toast("Unlocked ✓"); if (onOk) onOk(); else rerender(); }
        catch { toast("Wrong passphrase.", true); }
      };
    };

    const lockBtn = document.getElementById("btn-mcab-lock");
    if (lockBtn) lockBtn.onclick = () => { if (_key) { _key = null; _keySalt = ""; toast("Key locked."); rerender(); } else openUnlock(); };

    const addDr = document.getElementById("btn-mcab-drawer");
    if (addDr) addDr.onclick = () => {
      openSheet(`<h3>+ New Drawer</h3>
        <form id="mcab-dr-form" style="display:flex;flex-direction:column;gap:9px">
          <div class="m-field"><label>Name</label><input class="m-input" name="name" required placeholder="e.g. Receipts" /></div>
          <div class="m-grid-2"><div class="m-field"><label>Icon</label><input class="m-input" name="icon" value="📁" maxlength="6" /></div><div class="m-field"><label>Color</label><input class="m-input" type="color" name="color_hex" value="#3b82f6" /></div></div>
          <div class="m-btn-row"><button type="button" class="m-btn" id="mcab-dr-c">Cancel</button><button type="submit" class="m-btn primary">Create</button></div>
        </form>`, { skipAutoMode: true });
      document.getElementById("mcab-dr-c").onclick = closeSheet;
      document.getElementById("mcab-dr-form").onsubmit = (e) => {
        e.preventDefault();
        const f = e.target;
        data.drawers.push({ id: _nextId(data.drawers), name: f.name.value.trim(), icon: f.icon.value.trim() || "📁", color_hex: f.color_hex.value });
        _persistData(data, cfg, state, ensureTable, saveLocal);
        closeSheet(); toast("Drawer created ✓"); rerender();
      };
    };

    const addFile = document.getElementById("btn-mcab-add");
    if (addFile) addFile.onclick = () => {
      let chosenB64 = "", chosenName = "", chosenMime = "application/octet-stream", chosenSize = 0;
      const doubleOn = Boolean(data.security && data.security.double_enc_enabled);
      openSheet(`<h3>+ Add File / Scan</h3>
        <form id="mcab-it-form" style="display:flex;flex-direction:column;gap:9px">
          <div class="m-field"><label>Title</label><input class="m-input" name="title" id="mcab-it-title" required placeholder="e.g. Lease Agreement" /></div>
          <div class="m-grid-2">
            <div class="m-field"><label>Type</label><select class="m-select" name="doc_type">${DOC_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></div>
            <div class="m-field"><label>Drawer</label><select class="m-select" name="drawer_id"><option value="">Unfiled</option>${data.drawers.map((d) => `<option value="${d.id}">${esc(d.icon)} ${esc(d.name)}</option>`).join("")}</select></div>
          </div>
          <div class="m-field"><label>Take Scan (Camera) or Pick File</label>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <label class="m-btn sm" style="cursor:pointer">📷 Scan<input type="file" id="mcab-cam" accept="image/*" capture="environment" style="display:none" /></label>
              <label class="m-btn sm" style="cursor:pointer">📎 File<input type="file" id="mcab-file" style="display:none" /></label>
            </div>
            <div id="mcab-fmeta" class="m-muted" style="font-size:11px;margin-top:4px">Stored locally unless Cabinet sync is enabled (max ~2 MB recommended on iOS).</div>
          </div>
          <div class="m-field"><label>Date</label><input class="m-input" type="date" name="doc_date" value="${new Date().toISOString().slice(0, 10)}" /></div>
          <div class="m-field"><label>Tags / Notes</label><input class="m-input" name="notes" placeholder="Optional searchable notes…" /></div>
          ${doubleOn ? `<label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="enc2" checked /><span>🔒 Double-encrypt with secondary passphrase</span></label>` : ""}
          <div class="m-btn-row"><button type="button" class="m-btn" id="mcab-it-c">Cancel</button><button type="submit" class="m-btn primary">Save</button></div>
        </form>`, { skipAutoMode: true });
      const readPick = async (file) => {
        if (!file) return;
        if (file.size > 2.5 * 1024 * 1024) return toast("Keep mobile scans under ~2.5 MB (localStorage limit).", true);
        chosenName = file.name || "scan.jpg"; chosenMime = file.type || "application/octet-stream"; chosenSize = file.size;
        chosenB64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result || "")); r.onerror = rej; r.readAsDataURL(file); });
        document.getElementById("mcab-fmeta").textContent = `Ready: ${chosenName} (${_fmtBytes(chosenSize)})`;
        const t = document.getElementById("mcab-it-title");
        if (t && !t.value.trim()) t.value = chosenName.replace(/\.[^.]+$/, "");
      };
      document.getElementById("mcab-cam").onchange = (e) => readPick(e.target.files && e.target.files[0]);
      document.getElementById("mcab-file").onchange = (e) => readPick(e.target.files && e.target.files[0]);
      document.getElementById("mcab-it-c").onclick = closeSheet;
      document.getElementById("mcab-it-form").onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        const wantEnc = Boolean(f.enc2 && f.enc2.checked);
        let blobVal = chosenB64;
        let encMeta = { is_double_encrypted: 0, enc_iv: "", enc_salt: "", enc_iters: 0, enc_alg: "" };
        if (chosenB64 && wantEnc) {
          if (!_key) { toast("Unlock your secondary key first.", true); openUnlock(); return; }
          const enc = await _encStr(chosenB64);
          blobVal = enc.ct;
          encMeta = { is_double_encrypted: 1, enc_iv: enc.enc_iv, enc_salt: enc.enc_salt, enc_iters: enc.enc_iters, enc_alg: enc.enc_alg };
        }
        const id = _nextId(data.items);
        data.items.unshift({
          id, drawer_id: f.drawer_id.value ? Number(f.drawer_id.value) : null,
          title: f.title.value.trim(), doc_type: f.doc_type.value,
          filename: chosenName, mime_type: chosenMime, size_bytes: chosenSize,
          doc_date: f.doc_date.value, notes: f.notes.value.trim(), has_blob: chosenB64 ? 1 : 0, ...encMeta,
        });
        if (chosenB64) data.blobs[String(id)] = blobVal;
        if (!_persistData(data, cfg, state, ensureTable, saveLocal)) {
          data.items.shift(); delete data.blobs[String(id)];
          return toast("Browser storage full! Remove older scans or use Desktop for large files.", true);
        }
        closeSheet(); toast("Saved to File Cabinet ✓"); rerender();
      };
    };

    const openSettings = () => {
      openSheet(`<h3>⚙ Cabinet Settings &amp; Sync</h3>
        <div class="m-banner warn" style="font-size:11.5px"><strong>⚠ Risk Notice:</strong> Sync is <strong>OFF by default</strong>. Syncing scans uses server storage quota. Losing a <strong>secondary passphrase</strong> makes double-encrypted files permanently unrecoverable.</div>
        <form id="mcab-set-form" style="display:flex;flex-direction:column;gap:9px;margin-top:8px">
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="sync_on" ${cfg.syncOn ? "checked" : ""} /><span>Enable E2EE Sync (Drawers &amp; Metadata)</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="blob_on" ${cfg.blobSyncOn ? "checked" : ""} /><span>Also Sync Files / Scans (uses quota!)</span></label>
          <div class="m-grid-2">
            <div class="m-field"><label>Theme</label><select class="m-select" name="theme">${CAB_THEMES.map(([id, l]) => `<option value="${id}" ${cfg.theme === id ? "selected" : ""}>${l}</option>`).join("")}</select></div>
            <div class="m-field"><label>Layout</label><select class="m-select" name="layout">${CAB_LAYOUTS.map(([id, l]) => `<option value="${id}" ${cfg.layout === id ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          </div>
          <div class="m-field"><label>Optional Secondary Passphrase (2× Enc)</label><input class="m-input" type="password" name="pass" placeholder="Leave blank to keep current" /></div>
          <div class="m-field"><label>Hint (optional)</label><input class="m-input" name="hint" value="${esc(data.security.hint || "")}" /></div>
          <div class="m-btn-row"><button type="button" class="m-btn" id="mcab-set-c">Cancel</button><button type="submit" class="m-btn primary">Save</button></div>
        </form>`, { skipAutoMode: true });
      document.getElementById("mcab-set-c").onclick = closeSheet;
      document.getElementById("mcab-set-form").onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        if (f.pass.value && f.pass.value.length < 4) return toast("Passphrase must be 4+ chars.", true);
        if (f.pass.value) {
          const ver = await _makeVerifier(f.pass.value);
          data.security = { id: 1, double_enc_enabled: 1, hint: f.hint.value.trim(), ...ver };
          _saveLocal(data);
        }
        savePref("cabinet_sync_enabled", f.sync_on.checked ? "1" : "0");
        savePref("cabinet_blob_sync_enabled", (f.sync_on.checked && f.blob_on.checked) ? "1" : "0");
        savePref("cabinet_theme", f.theme.value);
        savePref("cabinet_layout", f.layout.value);
        closeSheet(); toast("Cabinet settings saved ✓"); rerender();
      };
    };
    const setBtn = document.getElementById("btn-mcab-set");
    if (setBtn) setBtn.onclick = openSettings;

    const openWizard = () => {
      openSheet(`<h3>🧭 File Cabinet Setup Wizard</h3>
        <div class="m-banner warn" style="font-size:11.5px">Sync stays <strong>OFF by default</strong> (local only). Optional secondary passphrase double-encrypts files — if lost, those files cannot be recovered.</div>
        <form id="mcab-wz-form" style="display:flex;flex-direction:column;gap:9px;margin-top:8px">
          <div class="m-grid-2">
            <div class="m-field"><label>Complexity</label><select class="m-select" name="depth">${CAB_DEPTHS.map(([id, l]) => `<option value="${id}" ${cfg.depth === id ? "selected" : ""}>${l}</option>`).join("")}</select></div>
            <div class="m-field"><label>Theme</label><select class="m-select" name="theme">${CAB_THEMES.map(([id, l]) => `<option value="${id}" ${cfg.theme === id ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          </div>
          <div class="m-field"><label>Layout</label><select class="m-select" name="layout">${CAB_LAYOUTS.map(([id, l]) => `<option value="${id}" ${cfg.layout === id ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="m-field"><label>Starter Drawers</label><div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;max-height:160px;overflow:auto">${STARTERS.map(([k, n, ic]) => `<label class="m-toggle-row" style="padding:4px 6px;font-size:11.5px"><input type="checkbox" class="m-row-check" name="dr_${k}" ${["home", "taxes", "medical", "receipts", "ids_legal"].includes(k) ? "checked" : ""} /><span>${ic} ${n}</span></label>`).join("")}</div></div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="sync_on" /><span>Enable E2EE Sync (OFF by default)</span></label>
          <div class="m-btn-row"><button type="button" class="m-btn" id="mcab-wz-c">Later</button><button type="submit" class="m-btn primary">Finish ✓</button></div>
        </form>`, { skipAutoMode: true });
      document.getElementById("mcab-wz-c").onclick = closeSheet;
      document.getElementById("mcab-wz-form").onsubmit = (e) => {
        e.preventDefault();
        const f = e.target;
        const existingNames = new Set(data.drawers.map((d) => String(d.name || "").toLowerCase()));
        STARTERS.forEach(([k, n, ic, col, lk]) => {
          if (f[`dr_${k}`] && f[`dr_${k}`].checked && !existingNames.has(n.toLowerCase())) {
            data.drawers.push({ id: _nextId(data.drawers), name: n, icon: ic, color_hex: col, is_locked_hint: lk });
          }
        });
        savePref("cabinet_depth", f.depth.value);
        savePref("cabinet_theme", f.theme.value);
        savePref("cabinet_layout", f.layout.value);
        savePref("cabinet_sync_enabled", f.sync_on.checked ? "1" : "0");
        savePref("cabinet_wizard_done", "1");
        _persistData(data, _getCfg(readPref), state, ensureTable, saveLocal);
        closeSheet(); toast("File Cabinet ready ✓"); rerender();
      };
    };
    const w1 = document.getElementById("btn-mcab-wiz");
    if (w1) w1.onclick = openWizard;
    const w2 = document.getElementById("btn-mcab-wiz-banner");
    if (w2) w2.onclick = openWizard;

    document.querySelectorAll("[data-mcab-view]").forEach((b) => {
      b.onclick = async () => {
        const it = data.items.find((x) => String(x.id) === b.dataset.mcabView);
        if (!it) return;
        if (it.is_double_encrypted && !_key) return openUnlock(() => b.onclick());
        let raw = data.blobs[String(it.id)] || "";
        if (!raw) return toast("File content not stored on this device.", true);
        if (it.is_double_encrypted) raw = await _decStr(raw, it.enc_iv);
        const bytes = _b64ToBytes(raw);
        const SAFE_INLINE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf", "text/plain"]);
        const rawMime = String(it.mime_type || "").toLowerCase();
        const safeMime = SAFE_INLINE.has(rawMime) ? rawMime : "application/octet-stream";
        const url = URL.createObjectURL(new Blob([bytes], { type: safeMime }));
        if (safeMime === "application/octet-stream") {
          const dl = document.createElement("a"); dl.href = url; dl.download = it.filename || it.title || "file";
          document.body.appendChild(dl); dl.click(); dl.remove();
        } else {
          window.open(url, "_blank", "noopener");
        }
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 60000);
      };
    });
    document.querySelectorAll("[data-mcab-del]").forEach((b) => {
      b.onclick = () => {
        if (!confirm("Delete this file?")) return;
        data.items = data.items.filter((x) => String(x.id) !== b.dataset.mcabDel);
        delete data.blobs[b.dataset.mcabDel];
        _persistData(data, cfg, state, ensureTable, saveLocal);
        toast("Deleted."); rerender();
      };
    });
  }

  return { renderPage, wireEvents };
})();
