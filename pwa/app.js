/* LifeLedger Mobile PWA — Phase 1 (v3.0.1-alpha)
 *
 * Zero external dependencies. 100% client-side AES-256-GCM encryption via PulseSyncCrypto.
 * Sync server sees ONLY auth/approval metadata, revision numbers, and opaque ciphertext.
 * Safe & Vault / Passwords stay independently locked; IMAP Mail stays desktop-only.
 */
(function () {
  "use strict";

  const PWA_VERSION = "3.0.1-alpha";
  const Store = window.LifeLedgerPWAStore;
  const Crypto = window.PulseSyncCrypto;

  const LIABILITY_TYPES = new Set([
    "credit_card", "pay_in_4", "student_loan", "car_loan", "loan", "auto_loan", "mortgage", "debt", "personal_loan",
  ]);
  const CASH_TYPES = new Set(["checking", "savings", "deposit", "cash"]);

  const state = {
    screen: "loading", // loading | auth | unlock | app
    tab: "today",      // today | money | tasks | more
    authMode: "login", // login | register
    authMsg: "",
    authErr: "",
    unlockMode: "pass", // pass | recover
    unlockErr: "",
    newRecoveryKey: "",
    keystoreExists: false,
    keystore: null,
    serverHealth: null,
    auth: null,        // { server_url, token, user_id, username, role, device_id, device_name, stay_signed_in, last_rev, last_sync_at }
    snapshot: null,    // Decrypted LifeLedger backup JSON (RAM ONLY)
    localRev: 0,
    dirty: false,
    syncBusy: false,
    syncState: "idle", // idle | ok | busy | err | conflict | offline
    syncMsg: "",
    conflictRemoteRev: 0,
    devices: [],
    updateAvailable: false,
    swReg: null,
  };

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function money(v, signed = false) {
    const n = Number(v || 0);
    const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (n < 0) return `-$${s}`;
    if (signed && n > 0) return `+$${s}`;
    return `$${s}`;
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function detectDeviceName() {
    const ua = navigator.userAgent || "";
    if (/iPhone/i.test(ua)) return "iPhone PWA";
    if (/iPad/i.test(ua)) return "iPad PWA";
    if (/Android/i.test(ua)) return "Android PWA";
    return "Mobile Browser PWA";
  }

  function randomDeviceId() {
    const b = new Uint8Array(8);
    window.crypto.getRandomValues(b);
    return "m-" + Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  function isStandaloneIOS() {
    return Boolean(window.navigator.standalone || window.matchMedia("(display-mode: standalone)").matches);
  }

  function toast(msg, isErr = false) {
    const host = document.getElementById("m-toast-host");
    if (!host) return;
    const el = document.createElement("div");
    el.className = "m-toast" + (isErr ? " err" : "");
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function openSheet(html) {
    const host = document.getElementById("m-modal-host");
    if (!host) return;
    host.innerHTML = `<div class="m-sheet">${html}</div>`;
    host.classList.remove("hidden");
    host.onclick = (e) => { if (e.target === host) closeSheet(); };
  }

  function closeSheet() {
    const host = document.getElementById("m-modal-host");
    if (!host) return;
    host.classList.add("hidden");
    host.innerHTML = "";
  }

  function tbl(name) {
    const t = state.snapshot && state.snapshot.tables;
    return (t && Array.isArray(t[name])) ? t[name] : [];
  }

  async function api(path, opts = {}) {
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (state.auth && state.auth.token && !opts.noAuth) {
      headers.Authorization = `Bearer ${state.auth.token}`;
    }
    const res = await fetch(path, { ...opts, headers, cache: "no-store" });
    const txt = await res.text();
    let data = {};
    try { data = txt ? JSON.parse(txt) : {}; } catch { data = { error: txt || `HTTP ${res.status}` }; }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function saveEncryptedLocalSnapshot() {
    if (!state.snapshot || !Crypto.isUnlocked() || !state.auth) return;
    const enc = await Crypto.encryptBlob(state.snapshot, {
      user_id: state.auth.user_id,
      blob_type: "local_cache",
      rev: state.localRev,
    });
    await Store.setEncryptedSnapshot({
      ...enc,
      rev: state.localRev,
      dirty: state.dirty,
      updated_at: new Date().toISOString(),
    });
  }

  async function loadEncryptedLocalSnapshot() {
    const saved = await Store.getEncryptedSnapshot();
    if (!saved || !Crypto.isUnlocked() || !state.auth) return false;
    try {
      const obj = await Crypto.decryptBlob(saved, {
        user_id: state.auth.user_id,
        blob_type: "local_cache",
      });
      state.snapshot = obj;
      state.localRev = Number(saved.rev || 0);
      state.dirty = Boolean(saved.dirty);
      return true;
    } catch {
      return false;
    }
  }

  async function handleRevokedSession() {
    Crypto.lock();
    await Store.clearDeviceKey().catch(() => {});
    if (state.auth) {
      state.auth = { ...state.auth, token: "" };
      await Store.clearAuth().catch(() => {});
    }
    state.snapshot = null;
    state.authErr = "This device session was revoked or expired. Please sign in again.";
    state.screen = "auth";
    render();
  }

  async function fetchHealth() {
    try {
      state.serverHealth = await api("/sync/v1/health", { noAuth: true });
    } catch {
      state.serverHealth = null;
    }
  }

  async function fetchKeystore() {
    const res = await api("/sync/v1/keystore");
    state.keystoreExists = Boolean(res.exists);
    state.keystore = res.exists ? res.keystore : null;
    return res;
  }

  async function fetchDevices() {
    try {
      const res = await api("/sync/v1/devices");
      state.devices = res.devices || [];
    } catch {}
  }

  async function pullLatestFromServer({ force = false, silent = false } = {}) {
    if (!state.auth || !state.auth.token || !Crypto.isUnlocked()) return false;
    state.syncBusy = true;
    state.syncState = "busy";
    if (!silent) render();
    try {
      const res = await api("/sync/v1/blobs/latest");
      if (!res.exists || !res.blob) {
        state.localRev = 0;
        state.syncState = "ok";
        state.syncMsg = "Connected — no synced snapshot from desktop yet.";
        return false;
      }
      const remoteRev = Number(res.latest_rev || res.blob.rev || 0);
      if (!force && state.dirty && remoteRev > state.localRev) {
        state.syncState = "conflict";
        state.conflictRemoteRev = remoteRev;
        state.syncMsg = `Conflict: desktop is at r${remoteRev}, phone has unsynced edits on r${state.localRev}.`;
        showConflictSheet(remoteRev);
        return false;
      }
      if (!force && !state.dirty && state.snapshot && remoteRev === state.localRev) {
        state.auth.last_sync_at = new Date().toISOString();
        await Store.setAuth(state.auth);
        state.syncState = "ok";
        state.syncMsg = `Up to date (r${remoteRev})`;
        return true;
      }
      const dec = await Crypto.decryptBlob(res.blob, {
        user_id: state.auth.user_id,
        blob_type: "snapshot",
      });
      state.snapshot = dec;
      state.localRev = remoteRev;
      state.dirty = false;
      state.auth.last_rev = remoteRev;
      state.auth.last_sync_at = new Date().toISOString();
      await Store.setAuth(state.auth);
      await saveEncryptedLocalSnapshot();
      state.syncState = "ok";
      state.syncMsg = `Synced r${remoteRev}`;
      if (!silent) toast(`Synced latest snapshot (r${remoteRev})`);
      return true;
    } catch (err) {
      if (err.status === 401) {
        await handleRevokedSession();
        return false;
      }
      if (!navigator.onLine) {
        state.syncState = "offline";
        state.syncMsg = "Offline — using encrypted local copy.";
      } else {
        state.syncState = "err";
        state.syncMsg = err.message;
        if (!silent) toast(err.message, true);
      }
      return false;
    } finally {
      state.syncBusy = false;
      if (state.screen === "app") render();
    }
  }

  async function pushLocalToServer({ overwrite = false, silent = false } = {}) {
    if (!state.auth || !state.auth.token || !Crypto.isUnlocked() || !state.snapshot) return false;
    state.syncBusy = true;
    state.syncState = "busy";
    if (!silent) render();
    try {
      let baseRev = state.localRev;
      if (overwrite) {
        const latest = await api("/sync/v1/blobs/latest");
        baseRev = Number(latest.latest_rev || 0);
      }
      const nextRev = baseRev + 1;
      const enc = await Crypto.encryptBlob(state.snapshot, {
        user_id: state.auth.user_id,
        blob_type: "snapshot",
        rev: nextRev,
      });
      const res = await api("/sync/v1/blobs", {
        method: "POST",
        body: JSON.stringify({
          base_rev: baseRev,
          key_epoch: enc.key_epoch,
          schema_version: Number(state.snapshot.schema_version || 20),
          iv: enc.iv,
          aad: enc.aad,
          ciphertext: enc.ciphertext,
          ciphertext_sha256: enc.ciphertext_sha256,
        }),
      });
      state.localRev = Number(res.rev || nextRev);
      state.dirty = false;
      state.auth.last_rev = state.localRev;
      state.auth.last_sync_at = new Date().toISOString();
      await Store.setAuth(state.auth);
      await saveEncryptedLocalSnapshot();
      state.syncState = "ok";
      state.syncMsg = `Pushed r${state.localRev}`;
      if (!silent) toast(`Saved & synced (r${state.localRev})`);
      return true;
    } catch (err) {
      if (err.status === 401) {
        await handleRevokedSession();
        return false;
      }
      if (err.status === 409) {
        const remoteRev = Number((err.data && err.data.latest_rev) || 0);
        state.syncState = "conflict";
        state.conflictRemoteRev = remoteRev;
        state.syncMsg = `Conflict with server r${remoteRev}.`;
        showConflictSheet(remoteRev);
        return false;
      }
      state.syncState = navigator.onLine ? "err" : "offline";
      state.syncMsg = navigator.onLine ? err.message : "Saved locally — will sync when back online.";
      if (!silent) toast(state.syncMsg, navigator.onLine);
      return false;
    } finally {
      state.syncBusy = false;
      if (state.screen === "app") render();
    }
  }

  async function syncNow() {
    if (state.dirty) {
      await pushLocalToServer();
    } else {
      await pullLatestFromServer();
    }
  }

  function exportDecryptedBackup() {
    if (!state.snapshot) { toast("No snapshot loaded yet.", true); return; }
    const blob = new Blob([JSON.stringify(state.snapshot, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `lifeledger-mobile-backup-${todayISO()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    toast("Exported local JSON backup.");
  }

  function showConflictSheet(remoteRev) {
    openSheet(`
      <h3>Sync Conflict Detected</h3>
      <div class="m-banner warn">
        Your server has newer revision <strong>r${esc(remoteRev)}</strong>, while this iPhone has unsynced edits based on <strong>r${esc(state.localRev)}</strong>. Nothing has been overwritten yet.
      </div>
      <div class="m-btn-row">
        <button type="button" class="m-btn primary" id="cf-use-srv">Use Server (r${esc(remoteRev)})</button>
        <button type="button" class="m-btn danger" id="cf-keep-mine">Keep Mine &amp; Push</button>
      </div>
      <button type="button" class="m-btn sm" id="cf-export">⬇ Export Local JSON First</button>
      <button type="button" class="m-btn sm" id="cf-close">Decide Later</button>
    `);
    document.getElementById("cf-export").onclick = exportDecryptedBackup;
    document.getElementById("cf-close").onclick = closeSheet;
    document.getElementById("cf-use-srv").onclick = async () => {
      closeSheet();
      await pullLatestFromServer({ force: true });
    };
    document.getElementById("cf-keep-mine").onclick = async () => {
      closeSheet();
      await pushLocalToServer({ overwrite: true });
    };
  }

  // Mark snapshot dirty, re-encrypt locally into IndexedDB, and sync in background
  async function commitLocalEdit(msg) {
    state.dirty = true;
    await saveEncryptedLocalSnapshot();
    if (msg) toast(msg);
    render();
    if (navigator.onLine) {
      pushLocalToServer({ silent: true }).catch(() => {});
    } else {
      state.syncState = "offline";
      state.syncMsg = "Saved locally (offline)";
      render();
    }
  }

  // Quick interactive edit helpers (Phase 1: Reminders check-off & Routine quick complete)
  async function toggleReminder(remId, checked) {
    const rows = tbl("reminders");
    const hit = rows.find((r) => String(r.id) === String(remId));
    if (!hit) return;
    hit.is_completed = checked ? 1 : 0;
    hit.completed_at = checked ? new Date().toISOString() : "";
    await commitLocalEdit(checked ? "Reminder completed ✓" : "Reminder reopened");
  }

  async function toggleRoutineToday(routineId, checked) {
    if (!state.snapshot || !state.snapshot.tables) return;
    const t = state.snapshot.tables;
    if (!Array.isArray(t.routine_logs)) t.routine_logs = [];
    const td = todayISO();
    const steps = tbl("routine_steps").filter((s) => String(s.routine_id) === String(routineId)).map((s) => Number(s.id));
    let log = t.routine_logs.find((l) => String(l.routine_id) === String(routineId) && l.log_date === td);
    if (!log) {
      log = {
        id: Date.now(),
        routine_id: Number(routineId),
        log_date: td,
        completed_steps_json: "[]",
        total_steps: steps.length,
        status: "pending",
        duration_mins: 0,
        effort_rating: 0,
        notes: "",
        completed_at: "",
      };
      t.routine_logs.push(log);
    }
    log.status = checked ? "completed" : "pending";
    log.completed_steps_json = JSON.stringify(checked ? steps : []);
    log.completed_at = checked ? new Date().toISOString() : "";
    await commitLocalEdit(checked ? "Routine completed! 🎉" : "Routine unchecked");
  }

  function computeNetSummary() {
    const accs = tbl("accounts");
    let cash = 0, invest = 0, debt = 0;
    accs.forEach((a) => {
      const b = Number(a.balance || 0);
      const t = String(a.type || "").toLowerCase();
      if (LIABILITY_TYPES.has(t)) debt += Math.abs(b);
      else if (CASH_TYPES.has(t)) cash += b;
      else invest += b;
    });
    return { cash, invest, debt, netWorth: cash + invest - debt, accounts: accs };
  }

  function isRoutineDueToday(r) {
    if (Number(r.is_active) === 0) return false;
    const dow = new Date().getDay(); // 0=Sun..6=Sat
    const f = String(r.frequency || "daily").toLowerCase();
    if (f === "daily") return true;
    if (f === "weekdays") return dow >= 1 && dow <= 5;
    if (f === "weekends") return dow === 0 || dow === 6;
    try {
      const days = JSON.parse(r.days_json || "[0,1,2,3,4,5,6]");
      return Array.isArray(days) && days.map(Number).includes(dow);
    } catch { return true; }
  }

  /* ---------------- Renderers ---------------- */

  function renderAuthScreen() {
    const isReg = state.authMode === "register";
    const srvVer = (state.serverHealth && state.serverHealth.version) || "—";
    return `
      <div class="m-auth-wrap">
        <div class="m-auth-head">
          <div class="m-logo-mark">
            <svg viewBox="0 0 28 28" width="28" height="28" fill="none">
              <path d="M3 18 L9 12 L14 16 L22 6 L25 8" stroke="#00C805" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
              <circle cx="22" cy="6" r="2.6" fill="#00C805"/>
            </svg>
          </div>
          <h1>LifeLedger</h1>
          <p>Zero-knowledge personal hub for iPhone. Sync server v${esc(srvVer)} • Private &amp; approval-gated.</p>
        </div>

        <div class="m-card">
          <div class="m-seg">
            <button type="button" class="${!isReg ? "active" : ""}" id="au-tab-login">Sign In</button>
            <button type="button" class="${isReg ? "active" : ""}" id="au-tab-reg">Request Account</button>
          </div>
          ${state.authMsg ? `<div class="m-banner ok">${esc(state.authMsg)}</div>` : ""}
          ${state.authErr ? `<div class="m-banner err">${esc(state.authErr)}</div>` : ""}
          <form id="m-auth-form" style="display:flex;flex-direction:column;gap:12px">
            <div class="m-field">
              <label>Username</label>
              <input class="m-input" name="username" autocomplete="username" autocapitalize="none" required placeholder="yourname" />
            </div>
            <div class="m-field">
              <label>Account Password${isReg ? " (min 8 chars)" : ""}</label>
              <input class="m-input" type="password" name="password" autocomplete="${isReg ? "new-password" : "current-password"}" required placeholder="••••••••" />
            </div>
            <button type="submit" class="m-btn primary" id="m-auth-submit">${isReg ? "Submit Account Request" : "Sign In"}</button>
          </form>
          <div class="m-muted" style="font-size:11.5px;text-align:center">
            ${isReg ? "New accounts start as <strong>Pending</strong> until approved by the server owner." : "Your sync account only authenticates encrypted blobs — it never unlocks your data."}
          </div>
        </div>

        ${!isStandaloneIOS() ? `
          <div class="m-card" style="font-size:12.5px">
            <div class="m-card-title">📲 Install on iPhone</div>
            <div class="m-sec">Open in Safari → tap <strong>Share</strong> → <strong>Add to Home Screen</strong>. This keeps your encrypted offline data &amp; instant login persistent!</div>
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderUnlockScreen() {
    if (state.newRecoveryKey) {
      return `
        <div class="m-auth-wrap">
          <div class="m-auth-head">
            <div class="m-logo-mark"><span style="font-size:26px">🛟</span></div>
            <h1>Save Your Recovery Key</h1>
            <p>Write down these 24 words offline. Your server cannot reset a forgotten passphrase.</p>
          </div>
          <div class="m-card">
            <div class="m-rec-box">${esc(state.newRecoveryKey)}</div>
            <button type="button" class="m-btn primary" id="btn-rec-done">I Saved It — Open LifeLedger</button>
          </div>
        </div>
      `;
    }

    const isRecover = state.unlockMode === "recover";
    const needCreate = !state.keystoreExists;
    return `
      <div class="m-auth-wrap">
        <div class="m-auth-head">
          <div class="m-logo-mark"><span style="font-size:26px">🔐</span></div>
          <h1>${needCreate ? "Create Encryption Key" : "Unlock Your Data"}</h1>
          <p>Signed in as <strong>${esc(state.auth && state.auth.username)}</strong>. Decrypts strictly on this iPhone using AES-256-GCM.</p>
        </div>

        <div class="m-card">
          ${!needCreate ? `
            <div class="m-seg">
              <button type="button" class="${!isRecover ? "active" : ""}" id="uk-tab-pass">Passphrase</button>
              <button type="button" class="${isRecover ? "active" : ""}" id="uk-tab-rec">Recovery Key</button>
            </div>
          ` : ""}
          ${state.unlockErr ? `<div class="m-banner err">${esc(state.unlockErr)}</div>` : ""}
          <form id="m-unlock-form" style="display:flex;flex-direction:column;gap:12px">
            ${isRecover && !needCreate ? `
              <div class="m-field">
                <label>24-Word Recovery Key</label>
                <textarea class="m-textarea" name="recovery_key" required placeholder="word1 word2 word3 …"></textarea>
              </div>
              <div class="m-field">
                <label>New Sync Passphrase (min 10 chars)</label>
                <input class="m-input" type="password" name="passphrase" required placeholder="New passphrase" />
              </div>
            ` : `
              <div class="m-field">
                <label>${needCreate ? "New Sync Encryption Passphrase (min 10 chars)" : "Sync Encryption Passphrase"}</label>
                <input class="m-input" type="password" name="passphrase" autocomplete="off" required placeholder="Use your desktop sync passphrase" />
              </div>
            `}
            <label class="m-toggle-row">
              <input type="checkbox" name="stay_signed_in" checked />
              <span><strong>Stay signed in on this iPhone</strong> — remember an opaque non-extractable key handle so you jump right back in without retyping your passphrase.</span>
            </label>
            <button type="submit" class="m-btn primary" id="m-unlock-btn">${needCreate ? "Create Key & Unlock" : isRecover ? "Recover & Unlock" : "Unlock LifeLedger"}</button>
          </form>
          <button type="button" class="m-btn sm" id="m-unlock-signout">Sign Out / Switch Account</button>
        </div>
      </div>
    `;
  }

  function renderHeader() {
    const titles = { today: "Today", money: "Money", tasks: "Tasks", more: "More" };
    const dotCls = state.syncState === "ok" ? "ok" : state.syncState === "busy" ? "busy" : (state.syncState === "err" || state.syncState === "conflict") ? "err" : "";
    const chipTxt = state.syncBusy ? "Syncing" : state.syncState === "conflict" ? "Conflict" : state.syncState === "offline" ? "Offline" : state.dirty ? "Unsynced" : state.localRev ? `r${state.localRev}` : "Sync";
    return `
      <header class="m-header">
        <div>
          <div class="m-header-title">${titles[state.tab] || "LifeLedger"}</div>
          <div class="m-header-sub">${esc((state.auth && state.auth.username) || "")} • ZERO-KNOWLEDGE</div>
        </div>
        <button type="button" class="m-sync-chip" id="btn-top-sync">
          <span class="m-dot ${dotCls}"></span>
          <span>${esc(chipTxt)}</span>
        </button>
      </header>
    `;
  }

  function renderTodayTab() {
    if (!state.snapshot) {
      return `
        <div class="m-card" style="text-align:center;padding:26px 18px">
          <div style="font-size:38px">☁️</div>
          <div style="font-size:17px;font-weight:800">No Synced Snapshot Yet</div>
          <div class="m-sec" style="font-size:13px">On your desktop LifeLedger app, open <strong>Settings → Sync &amp; Cloud (E2EE)</strong> and push your first encrypted snapshot. Then tap Sync below!</div>
          <button type="button" class="m-btn primary" id="btn-empty-sync">↻ Pull Latest Snapshot</button>
        </div>
      `;
    }
    const net = computeNetSummary();
    const td = todayISO();
    const routines = tbl("routines").filter(isRoutineDueToday);
    const rLogs = tbl("routine_logs").filter((l) => l.log_date === td);
    const rDoneMap = {};
    rLogs.forEach((l) => { rDoneMap[l.routine_id] = l.status === "completed"; });
    const rDoneCnt = routines.filter((r) => rDoneMap[r.id]).length;
    const rPct = routines.length ? Math.round((rDoneCnt / routines.length) * 100) : 0;

    const rems = tbl("reminders").filter((r) => !Number(r.is_completed));
    const remsDue = rems.filter((r) => !r.due_date || r.due_date <= td).slice(0, 5);
    const subs = tbl("subscriptions").filter((s) => (s.status || "active") === "active" && s.next_due_date && s.next_due_date <= td).slice(0, 4);

    return `
      ${state.syncState === "conflict" ? `<div class="m-banner err" id="btn-open-conflict" style="cursor:pointer">⚠ <strong>Sync conflict detected.</strong> Tap to choose Keep Mine or Use Server.</div>` : ""}
      ${state.updateAvailable ? `<div class="m-banner ok" id="btn-apply-pwa-upd" style="cursor:pointer">✨ <strong>New iPhone app version ready.</strong> Tap to reload &amp; update.</div>` : ""}

      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>Net Worth</span><span class="m-pill green">Offline-Ready</span></div>
        <div class="m-hero-val">${money(net.netWorth)}</div>
        <div class="m-kpi-row">
          <div class="m-kpi"><div class="m-kpi-lbl">Cash</div><div class="m-kpi-val m-pos">${money(net.cash)}</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Debt</div><div class="m-kpi-val m-neg">${money(net.debt)}</div></div>
        </div>
      </div>

      ${routines.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>🔁 Routines Today</span><span class="m-num">${rDoneCnt}/${routines.length} (${rPct}%)</span></div>
          <div class="m-progress"><span style="width:${rPct}%"></span></div>
          ${routines.map((r) => `
            <label class="m-row" style="cursor:pointer">
              <div class="m-row-main">
                <div class="m-row-title">${esc(r.icon || "🔁")} ${esc(r.name)}</div>
                <div class="m-row-sub">${esc(r.time_of_day || "anytime")}${r.target_minutes ? ` • ~${r.target_minutes}m` : ""}</div>
              </div>
              <input type="checkbox" class="m-row-check" data-m-rt="${esc(r.id)}" ${rDoneMap[r.id] ? "checked" : ""} />
            </label>
          `).join("")}
        </div>
      ` : ""}

      <div class="m-card">
        <div class="m-card-title"><span>☑ Reminders Due</span><span class="m-pill neutral">${remsDue.length}</span></div>
        ${remsDue.length ? remsDue.map((r) => `
          <label class="m-row" style="cursor:pointer">
            <div class="m-row-main">
              <div class="m-row-title">${esc(r.title)}</div>
              <div class="m-row-sub">${r.due_date ? esc(r.due_date) : "Inbox"}${r.due_time ? ` • ${esc(r.due_time)}` : ""}</div>
            </div>
            <input type="checkbox" class="m-row-check" data-m-rem="${esc(r.id)}" />
          </label>
        `).join("") : `<div class="m-muted" style="font-size:13px">All caught up on reminders today! 🎉</div>`}
      </div>

      ${subs.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>↻ Bills &amp; Subs Due</span><span class="m-pill amber">${subs.length}</span></div>
          ${subs.map((s) => `
            <div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(s.name)}</div>
                <div class="m-row-sub">Due ${esc(s.next_due_date)} • ${s.auto_deduct ? "Auto-Pay" : "Manual"}</div>
              </div>
              <strong class="m-num m-neg">${money(s.amount)}</strong>
            </div>
          `).join("")}
        </div>
      ` : ""}

      <div class="m-muted" style="font-size:11.5px;text-align:center;padding:4px 0">
        Phase 1 Preview • Quick-logging Transaction &amp; Check-In forms arrive in Phase 2 (v3.0.2-alpha).
      </div>
    `;
  }

  function renderMoneyTab() {
    if (!state.snapshot) return renderTodayTab();
    const net = computeNetSummary();
    const txs = [...tbl("transactions")].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.id) - Number(a.id))).slice(0, 25);
    const groups = [
      ["Cash & Checking", net.accounts.filter((a) => CASH_TYPES.has(String(a.type || "").toLowerCase()))],
      ["Investments & Retirement", net.accounts.filter((a) => !CASH_TYPES.has(String(a.type || "").toLowerCase()) && !LIABILITY_TYPES.has(String(a.type || "").toLowerCase()))],
      ["Credit Cards & Debt", net.accounts.filter((a) => LIABILITY_TYPES.has(String(a.type || "").toLowerCase()))],
    ];
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>Total Net Worth</span><span class="m-pill green">${net.accounts.length} accts</span></div>
        <div class="m-hero-val">${money(net.netWorth)}</div>
        <div class="m-kpi-row">
          <div class="m-kpi"><div class="m-kpi-lbl">Investments</div><div class="m-kpi-val">${money(net.invest)}</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Cash</div><div class="m-kpi-val m-pos">${money(net.cash)}</div></div>
        </div>
      </div>
      ${groups.filter(([, arr]) => arr.length).map(([lbl, arr]) => `
        <div class="m-card">
          <div class="m-card-title"><span>${esc(lbl)}</span></div>
          ${arr.map((a) => `
            <div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(a.name)}</div>
                <div class="m-row-sub">${esc(String(a.type || "").replace(/_/g, " "))}</div>
              </div>
              <strong class="m-num ${LIABILITY_TYPES.has(String(a.type || "").toLowerCase()) ? "m-neg" : ""}">${money(a.balance)}</strong>
            </div>
          `).join("")}
        </div>
      `).join("")}
      <div class="m-card">
        <div class="m-card-title"><span>Recent Transactions</span><span class="m-pill neutral">${txs.length}</span></div>
        ${txs.length ? txs.map((t) => {
          const isIn = ["income", "deposit", "refund"].includes(String(t.type || "").toLowerCase());
          return `
            <div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(t.merchant || t.description || "Transaction")}</div>
                <div class="m-row-sub">${esc(t.date || "")} • ${esc(t.category || "Other")}</div>
              </div>
              <strong class="m-num ${isIn ? "m-pos" : "m-neg"}">${isIn ? "+" : "-"}${money(t.amount)}</strong>
            </div>
          `;
        }).join("") : `<div class="m-muted" style="font-size:13px">No transactions yet.</div>`}
      </div>
    `;
  }

  function renderTasksTab() {
    if (!state.snapshot) return renderTodayTab();
    const rems = tbl("reminders").filter((r) => !Number(r.is_completed)).slice(0, 30);
    const assigns = tbl("assignments").filter((a) => (a.status || "todo") !== "done" && (a.status || "todo") !== "completed").slice(0, 15);
    const meds = tbl("medications").filter((m) => Number(m.is_active) !== 0);
    return `
      <div class="m-card">
        <div class="m-card-title"><span>☑ Active Reminders</span><span class="m-pill blue">${rems.length}</span></div>
        ${rems.length ? rems.map((r) => `
          <label class="m-row" style="cursor:pointer">
            <div class="m-row-main">
              <div class="m-row-title">${esc(r.title)}</div>
              <div class="m-row-sub">${esc(r.due_date || "No date")}${r.due_time ? ` • ${esc(r.due_time)}` : ""}</div>
            </div>
            <input type="checkbox" class="m-row-check" data-m-rem="${esc(r.id)}" />
          </label>
        `).join("") : `<div class="m-muted" style="font-size:13px">No open reminders!</div>`}
      </div>

      ${assigns.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>📝 Assignments</span><span class="m-pill amber">${assigns.length}</span></div>
          ${assigns.map((a) => `
            <div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(a.title)}</div>
                <div class="m-row-sub">${esc(a.course_label || "School")} • Due ${esc(a.due_date || "TBD")}</div>
              </div>
              <span class="m-pill neutral">${esc(a.priority || "med")}</span>
            </div>
          `).join("")}
        </div>
      ` : ""}

      ${meds.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>💊 Active Medications</span><span class="m-pill neutral">${meds.length}</span></div>
          ${meds.map((m) => `
            <div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(m.name)}</div>
                <div class="m-row-sub">${esc(m.dosage || "")} • ${esc(m.schedule_type || "daily")}</div>
              </div>
              <span class="m-pill green">Active</span>
            </div>
          `).join("")}
        </div>
      ` : ""}
    `;
  }

  function renderMoreTab() {
    const goals = tbl("goals").slice(0, 8);
    const notes = tbl("notes").slice(0, 8);
    const stay = Boolean(state.auth && state.auth.stay_signed_in);
    return `
      <div class="m-card">
        <div class="m-card-title"><span>🔄 Sync &amp; Encryption</span><span class="m-pill green">v${PWA_VERSION}</span></div>
        <div class="m-row">
          <div class="m-row-main">
            <div class="m-row-title">${esc((state.auth && state.auth.username) || "")}</div>
            <div class="m-row-sub">Rev: r${state.localRev}${state.dirty ? " (unsynced edits)" : ""} • ${esc(state.syncMsg || "Zero-knowledge encrypted")}</div>
          </div>
        </div>
        <div class="m-btn-row">
          <button type="button" class="m-btn primary sm" id="btn-more-sync">↻ Sync Now</button>
          <button type="button" class="m-btn sm" id="btn-more-pull">⬇ Force Pull</button>
        </div>
        <label class="m-toggle-row">
          <input type="checkbox" id="chk-stay-signed-in" ${stay ? "checked" : ""} />
          <span>Stay signed in on this iPhone (non-extractable key in IndexedDB)</span>
        </label>
        <div class="m-btn-row">
          <button type="button" class="m-btn sm" id="btn-more-export">⬇ Export JSON</button>
          <button type="button" class="m-btn sm" id="btn-more-check-upd">✨ Check Update</button>
        </div>
        <div class="m-btn-row">
          <button type="button" class="m-btn sm" id="btn-more-lock">🔒 Lock Now</button>
          <button type="button" class="m-btn danger sm" id="btn-more-forget">Forget Device</button>
        </div>
      </div>

      ${state.devices.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>📱 Signed-In Devices</span></div>
          ${state.devices.filter((d) => d.is_active).map((d) => `
            <div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(d.device_name || "Device")} ${d.is_current ? `<span class="m-pill green">This phone</span>` : ""}</div>
                <div class="m-row-sub">Last seen ${esc((d.last_seen_at || "").slice(0, 16).replace("T", " "))}</div>
              </div>
              ${!d.is_current ? `<button type="button" class="m-btn danger sm" data-revoke-dev="${esc(d.id)}">Revoke</button>` : ""}
            </div>
          `).join("")}
        </div>
      ` : ""}

      ${goals.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>◎ Goals</span></div>
          ${goals.map((g) => {
            const p = g.target_amount > 0 ? Math.min(100, Math.round((Number(g.current_amount || 0) / Number(g.target_amount)) * 100)) : 0;
            return `<div class="m-row" style="flex-direction:column;align-items:stretch;gap:6px">
              <div style="display:flex;justify-content:space-between"><strong>${esc(g.icon || "◎")} ${esc(g.name)}</strong><span class="m-num m-sec">${money(g.current_amount)} / ${money(g.target_amount)}</span></div>
              <div class="m-progress"><span style="width:${p}%"></span></div>
            </div>`;
          }).join("")}
        </div>
      ` : ""}

      ${notes.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>✎ Recent Notes</span></div>
          ${notes.map((n) => `
            <div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(n.title || "Note")}</div>
                <div class="m-row-sub">${esc((n.content || "").slice(0, 72))}</div>
              </div>
            </div>
          `).join("")}
        </div>
      ` : ""}

      <div class="m-card" style="font-size:12.5px">
        <div class="m-card-title"><span>🔒 Extra-Protected &amp; Desktop-Only</span></div>
        <div class="m-sec"><strong>Safe &amp; Vault / Passwords</strong> are encrypted with their own separate passphrase (mobile quick lookup planned in Phase 3).</div>
        <div class="m-sec"><strong>Zero-Storage Mail (IMAP)</strong> runs on desktop LifeLedger only — Safari cannot open raw IMAP/SMTP TCP sockets without routing creds through a server.</div>
      </div>
    `;
  }

  function renderNav() {
    const items = [
      ["today", "☀", "Today"],
      ["money", "◈", "Money"],
      ["tasks", "☑", "Tasks"],
      ["more", "⋯", "More"],
    ];
    return `
      <nav class="m-nav">
        <div class="m-nav-inner">
          ${items.map(([k, ico, lbl]) => `
            <button type="button" class="m-nav-btn ${state.tab === k ? "active" : ""}" data-m-tab="${k}">
              <span class="ico">${ico}</span>
              <span>${lbl}</span>
            </button>
          `).join("")}
        </div>
      </nav>
    `;
  }

  function render() {
    const root = document.getElementById("app");
    if (!root) return;
    if (state.screen === "auth") {
      root.innerHTML = renderAuthScreen();
      bindAuthEvents();
      return;
    }
    if (state.screen === "unlock") {
      root.innerHTML = renderUnlockScreen();
      bindUnlockEvents();
      return;
    }
    if (state.screen === "app") {
      const body = state.tab === "money" ? renderMoneyTab()
        : state.tab === "tasks" ? renderTasksTab()
        : state.tab === "more" ? renderMoreTab()
        : renderTodayTab();
      root.innerHTML = `${renderHeader()}<main class="m-main">${body}</main>${renderNav()}`;
      bindAppEvents();
    }
  }

  /* ---------------- Event Wiring ---------------- */

  function bindAuthEvents() {
    document.getElementById("au-tab-login").onclick = () => { state.authMode = "login"; state.authErr = ""; state.authMsg = ""; render(); };
    document.getElementById("au-tab-reg").onclick = () => { state.authMode = "register"; state.authErr = ""; state.authMsg = ""; render(); };
    document.getElementById("m-auth-form").onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById("m-auth-submit");
      const username = e.target.username.value.trim();
      const password = e.target.password.value;
      btn.disabled = true;
      state.authErr = "";
      state.authMsg = "";
      try {
        if (state.authMode === "register") {
          const res = await api("/sync/v1/auth/register", {
            method: "POST",
            noAuth: true,
            body: JSON.stringify({ username, password }),
          });
          state.authMode = "login";
          state.authMsg = res.message || "Request sent! Waiting for admin approval.";
          render();
          return;
        }
        const devId = (state.auth && state.auth.device_id) || randomDeviceId();
        const res = await api("/sync/v1/auth/login", {
          method: "POST",
          noAuth: true,
          body: JSON.stringify({ username, password, device_id: devId, device_name: detectDeviceName() }),
        });
        state.auth = {
          server_url: window.location.origin,
          token: res.token,
          session_id: res.session_id,
          user_id: res.user.user_id,
          username: res.user.username,
          role: res.user.role,
          device_id: res.device_id,
          device_name: res.device_name,
          stay_signed_in: true,
          last_rev: 0,
          last_sync_at: "",
        };
        await Store.setAuth(state.auth);
        await Store.requestPersistentStorage();
        await fetchKeystore();
        state.unlockErr = "";
        state.screen = "unlock";
        render();
      } catch (err) {
        state.authErr = err.message;
        render();
      }
    };
  }

  function bindUnlockEvents() {
    const doneBtn = document.getElementById("btn-rec-done");
    if (doneBtn) {
      doneBtn.onclick = async () => {
        state.newRecoveryKey = "";
        state.screen = "app";
        render();
        await pullLatestFromServer({ silent: true });
        fetchDevices();
      };
      return;
    }
    const tp = document.getElementById("uk-tab-pass");
    const tr = document.getElementById("uk-tab-rec");
    if (tp) tp.onclick = () => { state.unlockMode = "pass"; state.unlockErr = ""; render(); };
    if (tr) tr.onclick = () => { state.unlockMode = "recover"; state.unlockErr = ""; render(); };
    document.getElementById("m-unlock-signout").onclick = async () => {
      try { await api("/sync/v1/auth/logout", { method: "POST", body: "{}" }); } catch {}
      Crypto.lock();
      await Store.wipeAll();
      state.auth = null;
      state.snapshot = null;
      state.screen = "auth";
      render();
    };
    document.getElementById("m-unlock-form").onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById("m-unlock-btn");
      btn.disabled = true;
      btn.textContent = "Decrypting…";
      state.unlockErr = "";
      const stay = Boolean(e.target.stay_signed_in && e.target.stay_signed_in.checked);
      const pass = e.target.passphrase.value;
      try {
        if (!state.keystoreExists) {
          const created = await Crypto.createKeystore(pass, state.auth.user_id);
          await api("/sync/v1/keystore", { method: "PUT", body: JSON.stringify(created.keystore) });
          state.keystoreExists = true;
          state.keystore = created.keystore;
          state.newRecoveryKey = created.recoveryKey;
        } else if (state.unlockMode === "recover") {
          const recKey = e.target.recovery_key.value;
          const rewrapped = await Crypto.recoverAndRewrap(recKey, pass, state.keystore, state.auth.user_id);
          await api("/sync/v1/keystore", { method: "PUT", body: JSON.stringify(rewrapped) });
          state.keystore = rewrapped;
        } else {
          await Crypto.unlockWithPassphrase(pass, state.keystore, state.auth.user_id);
        }

        state.auth.stay_signed_in = stay;
        await Store.setAuth(state.auth);
        if (stay) {
          await Store.setDeviceKey(Crypto.getRuntimeKey());
          await Store.requestPersistentStorage();
        } else {
          await Store.clearDeviceKey();
        }

        if (state.newRecoveryKey) {
          render();
          return;
        }
        await loadEncryptedLocalSnapshot();
        state.screen = "app";
        render();
        await pullLatestFromServer({ silent: true });
        fetchDevices();
      } catch (err) {
        state.unlockErr = err.message;
        render();
      }
    };
  }

  function bindAppEvents() {
    document.querySelectorAll("[data-m-tab]").forEach((b) => {
      b.onclick = () => { state.tab = b.dataset.mTab; render(); if (state.tab === "more") fetchDevices().then(render); };
    });
    const topSync = document.getElementById("btn-top-sync");
    if (topSync) topSync.onclick = () => syncNow();
    const emptySync = document.getElementById("btn-empty-sync");
    if (emptySync) emptySync.onclick = () => pullLatestFromServer({ force: true });
    const confBtn = document.getElementById("btn-open-conflict");
    if (confBtn) confBtn.onclick = () => showConflictSheet(state.conflictRemoteRev);
    const updBanner = document.getElementById("btn-apply-pwa-upd");
    if (updBanner) updBanner.onclick = () => window.location.reload();

    document.querySelectorAll("[data-m-rem]").forEach((cb) => {
      cb.onchange = () => toggleReminder(cb.dataset.mRem, cb.checked);
    });
    document.querySelectorAll("[data-m-rt]").forEach((cb) => {
      cb.onchange = () => toggleRoutineToday(cb.dataset.mRt, cb.checked);
    });

    const ms = document.getElementById("btn-more-sync");
    if (ms) ms.onclick = () => syncNow();
    const mp = document.getElementById("btn-more-pull");
    if (mp) mp.onclick = () => {
      if (state.dirty && !confirm("Discard unsynced changes on this iPhone and pull the server snapshot?")) return;
      pullLatestFromServer({ force: true });
    };
    const me = document.getElementById("btn-more-export");
    if (me) me.onclick = exportDecryptedBackup;
    const mcu = document.getElementById("btn-more-check-upd");
    if (mcu) mcu.onclick = async () => {
      await fetchHealth();
      if (state.swReg) await state.swReg.update().catch(() => {});
      const remotePwa = (state.serverHealth && state.serverHealth.pwa_version) || PWA_VERSION;
      if (remotePwa !== PWA_VERSION) {
        state.updateAvailable = true;
        toast(`New PWA v${remotePwa} available! Reload to update.`);
        render();
      } else {
        toast(`Up to date (PWA v${PWA_VERSION}).`);
      }
    };
    const stayCb = document.getElementById("chk-stay-signed-in");
    if (stayCb) stayCb.onchange = async () => {
      state.auth.stay_signed_in = stayCb.checked;
      await Store.setAuth(state.auth);
      if (stayCb.checked && Crypto.isUnlocked()) {
        await Store.setDeviceKey(Crypto.getRuntimeKey());
        toast("Stay signed in enabled (non-extractable key saved).");
      } else {
        await Store.clearDeviceKey();
        toast("Device key cleared — you'll enter your passphrase next launch.");
      }
    };
    const ml = document.getElementById("btn-more-lock");
    if (ml) ml.onclick = async () => {
      Crypto.lock();
      state.snapshot = null;
      await fetchKeystore().catch(() => {});
      state.screen = "unlock";
      render();
    };
    const mf = document.getElementById("btn-more-forget");
    if (mf) mf.onclick = async () => {
      if (!confirm("Sign out and wipe ALL local keys & cached snapshots from this iPhone? Your synced server data stays safe.")) return;
      try { await api("/sync/v1/auth/logout", { method: "POST", body: "{}" }); } catch {}
      Crypto.lock();
      await Store.wipeAll();
      state.auth = null;
      state.snapshot = null;
      state.dirty = false;
      state.localRev = 0;
      state.screen = "auth";
      render();
    };
    document.querySelectorAll("[data-revoke-dev]").forEach((b) => {
      b.onclick = async () => {
        if (!confirm("Revoke this device session?")) return;
        try {
          await api(`/sync/v1/devices/${b.dataset.revokeDev}/revoke`, { method: "POST", body: "{}" });
          toast("Device revoked.");
          await fetchDevices();
          render();
        } catch (err) { toast(err.message, true); }
      };
    });
  }

  /* ---------------- Boot & Service Worker ---------------- */

  async function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.register("/m/sw.js", { scope: "/m/" });
      state.swReg = reg;
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller) {
            state.updateAvailable = true;
            if (state.screen === "app") render();
          }
        });
      });
    } catch {}
  }

  async function boot() {
    registerSW();
    await fetchHealth();
    try {
      const savedAuth = await Store.getAuth();
      if (!savedAuth || !savedAuth.token) {
        state.screen = "auth";
        render();
        return;
      }
      state.auth = savedAuth;
      // Fast instant re-entry if user enabled "Stay signed in"
      if (savedAuth.stay_signed_in) {
        const keyHandle = await Store.getDeviceKey();
        if (keyHandle && keyHandle.dek && Crypto.restoreRuntimeKey(keyHandle)) {
          await loadEncryptedLocalSnapshot();
          state.screen = "app";
          render();
          // Background silent refresh + update check
          if (navigator.onLine) {
            pullLatestFromServer({ silent: true });
            fetchDevices();
          }
          return;
        }
      }
      // Otherwise prompt for passphrase (keep account signed in)
      try {
        await fetchKeystore();
      } catch (err) {
        if (err.status === 401) {
          await handleRevokedSession();
          return;
        }
      }
      state.screen = "unlock";
      render();
    } catch (err) {
      state.authErr = err.message;
      state.screen = "auth";
      render();
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.screen === "app" && navigator.onLine) {
      syncNow().catch(() => {});
    }
  });
  window.addEventListener("online", () => {
    if (state.screen === "app") {
      syncNow().catch(() => {});
    }
  });

  boot();
})();
