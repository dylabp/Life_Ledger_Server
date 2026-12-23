/* LifeLedger Mobile PWA — v3.0.0 (All 6 Phases Complete)
 *
 * Focus Presets (All-Around, Finance, Disc Golf, Running, Health & Routines, All Data Hub)
 * 4 Data Depth Modes (Simple / Basic / Advanced / Analyst) + Full Color/Layout Customization
 * Shopping List (aisle-grouped + Expense Checkout), Safe & Vault / Passwords, Client-Side Imports,
 * Face ID / Touch ID Lock, Offline Cache, Sync Queue, Smart Heartbeat & Developer Mode.
 * Zero external dependencies. 100% client-side AES-256-GCM encryption.
 */
(function () {
  "use strict";

  const PWA_VERSION = "3.5.0";
  const Store = window.LifeLedgerPWAStore;
  const Crypto = window.PulseSyncCrypto;
  const VaultCrypto = window.PulseVaultCrypto;
  const Importers = window.LifeLedgerMobileImporters;
  const Starter = window.LifeLedgerMobileStarter;
  const Analytics = window.LifeLedgerMobileAnalytics;

  const THEMES = [
    ["robinhood", "Robinhood", "#00c805"],
    ["obsidian", "Obsidian", "#00c805"],
    ["apple", "Apple Dark", "#0a84ff"],
    ["apple_frosted", "Apple Light", "#0071e3"],
    ["vista", "Vista Aero", "#1d8ee6"],
    ["catppuccin", "Catppuccin", "#cba6f7"],
    ["tokyo_night", "Tokyo Night", "#7aa2f7"],
    ["dracula", "Dracula", "#50fa7b"],
    ["gruvbox", "Gruvbox", "#b8bb26"],
    ["solarized_dark", "Solarized", "#2aa198"],
    ["forest_sage", "Forest Sage", "#4ade80"],
    ["sunset_synth", "Synthwave", "#f472b6"],
    ["nord", "Nord Calm", "#88c0d0"],
    ["midnight", "Midnight", "#22d3ee"],
    ["light", "Light Minimal", "#00a804"],
    ["paper_sepia", "Paper Sepia", "#2d6a4f"],
  ];

  const APP_LAYOUTS = [
    ["bottom_bar", "Bottom Bar", "Classic iOS"],
    ["floating_dock", "Floating Dock", "Rounded Pill"],
    ["top_tabs", "Top Tabs", "Ribbon Nav"],
    ["two_col", "2-Col Grid", "Dense Side-by-Side"],
    ["bento", "Wide Bento", "iPad / Desktop"],
    ["compact_list", "Compact List", "Ultra Tight"],
    ["terminal", "Terminal", "Mono Dashed"],
  ];

  function readJsonPref(k, fallback) {
    try { const raw = localStorage.getItem("ll_m_" + k); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
  }
  function saveJsonPref(k, obj) {
    try { localStorage.setItem("ll_m_" + k, JSON.stringify(obj)); } catch {}
  }

  const CUSTOM_COLOR_KEYS = [
    ["green", "Accent", "--green", "#00c805"],
    ["bg", "Background", "--bg", "#0b0f14"],
    ["surface", "Card", "--surface", "#131922"],
    ["surface2", "Card 2", "--surface-2", "#1a2230"],
    ["border", "Border", "--border", "#253042"],
    ["text", "Text", "--text", "#f3f6fa"],
    ["muted", "Muted", "--text-muted", "#728096"],
    ["red", "Negative", "--red", "#ff5040"],
    ["amber", "Warning", "--amber", "#f5b942"],
    ["blue", "Info / Blue", "--blue", "#3b82f6"],
  ];

  function applyAppearancePrefs() {
    const root = document.documentElement;
    const custom = readJsonPref("colors", {});
    CUSTOM_COLOR_KEYS.forEach(([k, , cssVar]) => {
      if (custom && custom[k]) root.style.setProperty(cssVar, custom[k]);
      else root.style.removeProperty(cssVar);
    });
    const rad = readPref("radius", "16");
    root.style.setProperty("--radius", `${rad}px`);
    const scale = Number(readPref("font_scale", "100")) || 100;
    document.body.style.fontSize = `${Math.round(15 * (scale / 100) * 10) / 10}px`;
    root.setAttribute("data-density", readPref("density", "standard"));
    root.setAttribute("data-dev-layout", readPref("dev_layout", "standard"));
    root.setAttribute("data-app-layout", readPref("app_layout", "bottom_bar"));
    root.style.setProperty("--m-card-gap", `${Math.max(4, Math.min(28, Number(readPref("card_gap", "12")) || 12))}px`);
    root.style.setProperty("--m-card-pad", `${Math.max(6, Math.min(28, Number(readPref("card_pad", "14")) || 14))}px`);
    root.setAttribute("data-hide-fab", readPref("hide_fab", "0"));
    root.setAttribute("data-hide-sub", readPref("hide_sub", "0"));
    root.setAttribute("data-hide-rev", readPref("hide_rev", "0"));
    root.setAttribute("data-hide-nav-lbl", readPref("hide_nav_lbl", "0"));
    const ffMap = {
      system: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif',
      rounded: '"SF Pro Rounded", "Nunito", ui-rounded, system-ui, sans-serif',
      serif: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
      mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    };
    const ff = readPref("font_family", "system");
    root.style.setProperty("--font", ffMap[ff] || ffMap.system);
    document.body.style.fontFamily = ffMap[ff] || ffMap.system;
    const bgImg = readPref("bg_image", "").trim();
    if (bgImg) {
      const val = (bgImg.includes("gradient(") || bgImg.includes("url(")) ? bgImg : `url("${bgImg.replace(/"/g, "")}")`;
      document.body.style.backgroundImage = val;
      document.body.style.backgroundSize = "cover";
      document.body.style.backgroundAttachment = "fixed";
    } else {
      document.body.style.backgroundImage = "";
    }
    let mCss = document.getElementById("ll-m-user-css");
    const rawCss = readPref("custom_css", "");
    if (rawCss.trim()) {
      if (!mCss) { mCss = document.createElement("style"); mCss.id = "ll-m-user-css"; document.head.appendChild(mCss); }
      mCss.textContent = rawCss;
    } else if (mCss) {
      mCss.remove();
    }
  }

  function applyTheme(themeKey) {
    const valid = THEMES.some(([k]) => k === themeKey) ? themeKey : "robinhood";
    document.documentElement.setAttribute("data-theme", valid);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", valid === "light" ? "#f4f6f9" : valid === "catppuccin" ? "#1e1e2e" : valid === "midnight" ? "#060b18" : "#0b0f14");
    }
    applyAppearancePrefs();
    return valid;
  }

  const LIABILITY_TYPES = new Set([
    "credit_card", "pay_in_4", "student_loan", "car_loan", "loan", "auto_loan", "mortgage", "debt", "personal_loan",
  ]);
  const CASH_TYPES = new Set(["checking", "savings", "deposit", "cash"]);

  const FOCUS_PRESETS = {
    all: {
      label: "All-Around Hub",
      icon: "✦",
      desc: "Finance, tasks, shopping & health together",
      tabs: [
        ["today", "☀", "Today"],
        ["money", "◈", "Money"],
        ["shopping", "🛒", "Shop"],
        ["tasks", "☑", "Tasks"],
        ["more", "⋯", "More"],
      ],
    },
    finance: {
      label: "Finance App",
      icon: "💰",
      desc: "Balances, spending, bills & goals",
      tabs: [
        ["today", "◈", "Overview"],
        ["money", "⇄", "Accounts"],
        ["bills", "↻", "Bills"],
        ["goals", "◎", "Goals"],
        ["more", "⋯", "More"],
      ],
    },
    disc_golf: {
      label: "Disc Golf App",
      icon: "🥏",
      desc: "Rounds, hole-by-hole scoring, bag & PBs",
      tabs: [
        ["dg_rounds", "🥏", "Rounds"],
        ["dg_bag", "🎒", "Bag"],
        ["dg_pbs", "🏆", "PBs"],
        ["more", "⋯", "More"],
      ],
    },
    running: {
      label: "Running App",
      icon: "🏃",
      desc: "Runs, mileage, pace, shoes & PBs",
      tabs: [
        ["run_log", "🏃", "Runs"],
        ["run_shoes", "👟", "Shoes"],
        ["run_pbs", "🏆", "PBs"],
        ["more", "⋯", "More"],
      ],
    },
    health: {
      label: "Health & Routines",
      icon: "♥",
      desc: "Routines, timer, meds & daily wellness",
      tabs: [
        ["today", "☀", "Today"],
        ["routines", "🔁", "Routines"],
        ["meds", "💊", "Meds"],
        ["wellness", "♥", "Wellness"],
        ["more", "⋯", "More"],
      ],
    },
    desktop_all: {
      label: "All Data Hub",
      icon: "🗂",
      desc: "Every synced LifeLedger category in one place",
      tabs: [
        ["today", "☀", "Today"],
        ["data", "🗂", "All Data"],
        ["money", "◈", "Money"],
        ["tasks", "☑", "Tasks"],
        ["more", "⋯", "More"],
      ],
    },
  };

  const MODE_LIST = ["simple", "basic", "advanced", "analyst"];
  const DEFAULT_CATS = ["Groceries", "Dining & Fast Food", "Gas & Fuel", "Auto & Maintenance", "Phone & Subscriptions", "Rent & Housing", "Utilities & Internet", "Entertainment", "Health & Medical", "Shopping", "School & Books", "Income", "Transfer", "Other"];

  function readPref(k, fallback) {
    try { return localStorage.getItem("ll_m_" + k) || fallback; } catch { return fallback; }
  }
  function savePref(k, v) {
    try { localStorage.setItem("ll_m_" + k, String(v)); } catch {}
  }

  const state = {
    screen: "loading",
    theme: applyTheme(readPref("theme", "robinhood")),
    bioUnlocked: false,
    bioErr: "",
    hiddenAt: 0,
    focus: FOCUS_PRESETS[readPref("focus", "all")] ? readPref("focus", "all") : "all",
    mode: MODE_LIST.includes(readPref("mode", "basic")) ? readPref("mode", "basic") : "basic",
    tab: "today",
    authMode: "login",
    authMsg: "",
    authErr: "",
    unlockMode: "pass",
    unlockErr: "",
    newRecoveryKey: "",
    keystoreExists: false,
    keystore: null,
    serverHealth: null,
    auth: null,
    snapshot: null,
    localRev: 0,
    dirty: false,
    syncBusy: false,
    syncState: "idle",
    syncMsg: "",
    connState: "checking", // "online" | "offline" | "server_down" | "checking"
    connErr: "",
    lastHeartbeatAt: "",
    heartbeatMs: 0,
    pendingQueue: [],
    offlineCacheReady: false,
    storageInfo: null,
    meUsage: null,
    cacheStats: null,
    dataSearch: "",
    shopListId: 0,
    devUnlocked: false,
    conflictRemoteRev: 0,
    devices: [],
    updateAvailable: false,
    swReg: null,
    rtTimers: {}, // routine_id -> { secs, running }
  };

  function ensureValidTab() {
    if (state.tab === "data" || state.tab === "shopping" || state.tab === "analytics") return;
    const preset = FOCUS_PRESETS[state.focus] || FOCUS_PRESETS.all;
    if (!preset.tabs.some(([k]) => k === state.tab)) {
      state.tab = preset.tabs[0][0];
    }
  }
  ensureValidTab();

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
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function nextId(arr) {
    let max = 0;
    (arr || []).forEach((x) => { const n = Number(x && x.id); if (Number.isFinite(n) && n > max) max = n; });
    return max + 1;
  }

  function ensureTable(name) {
    if (!state.snapshot) state.snapshot = { app: "LifeLedger", schema_version: 20, exported_at: new Date().toISOString(), tables: {} };
    if (!state.snapshot.tables) state.snapshot.tables = {};
    if (!Array.isArray(state.snapshot.tables[name])) state.snapshot.tables[name] = [];
    return state.snapshot.tables[name];
  }

  function tbl(name) {
    const t = state.snapshot && state.snapshot.tables;
    return (t && Array.isArray(t[name])) ? t[name] : [];
  }

  function catNames() {
    const rows = tbl("categories").map((c) => c.name).filter(Boolean);
    return rows.length ? rows : DEFAULT_CATS;
  }

  function fmtPace(secs, distMi) {
    if (!secs || !distMi || distMi <= 0) return "—";
    const spm = secs / distMi;
    const m = Math.floor(spm / 60);
    const s = Math.round(spm % 60);
    return `${m}:${String(s).padStart(2, "0")}/mi`;
  }

  function fmtDur(secs) {
    const s = Math.max(0, Math.round(Number(secs) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}:${String(r).padStart(2, "0")}`;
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

  function isSimple() { return state.mode === "simple"; }
  function isAdv() { return state.mode === "advanced" || state.mode === "analyst"; }
  function isAnalyst() { return state.mode === "analyst"; }

  function toast(msg, isErr = false) {
    const host = document.getElementById("m-toast-host");
    if (!host) return;
    const el = document.createElement("div");
    el.className = "m-toast" + (isErr ? " err" : "");
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => el.remove(), 3200);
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

  async function api(path, opts = {}) {
    const headers = { "Content-Type": "application/json", "X-LifeLedger-Client": "mobile", ...(opts.headers || {}) };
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
      const obj = await Crypto.decryptBlob(saved, { user_id: state.auth.user_id, blob_type: "local_cache" });
      state.snapshot = obj;
      state.localRev = Number(saved.rev || 0);
      state.dirty = Boolean(saved.dirty);
      return true;
    } catch { return false; }
  }

  async function handleRevokedSession() {
    Crypto.lock();
    await Store.clearDeviceKey().catch(() => {});
    await Store.clearAuth().catch(() => {});
    state.auth = null;
    state.snapshot = null;
    state.authErr = "This device session was revoked or expired. Please sign in again.";
    state.screen = "auth";
    render();
  }

  async function checkOfflineReadiness() {
    try {
      if ("caches" in window) {
        state.offlineCacheReady = await caches.has("lifeledger-mobile-" + PWA_VERSION);
      }
      if (Store.getStorageEstimate) {
        state.storageInfo = await Store.getStorageEstimate();
      }
      if (Store.getSyncQueue) {
        state.pendingQueue = await Store.getSyncQueue();
      }
    } catch {}
  }

  async function enqueuePendingOp(label) {
    try {
      const q = Array.isArray(state.pendingQueue) ? state.pendingQueue.slice(-24) : [];
      q.push({ label: String(label || "Local edit").slice(0, 72), at: new Date().toISOString(), base_rev: state.localRev });
      state.pendingQueue = q;
      if (Store.setSyncQueue) await Store.setSyncQueue(q);
    } catch {}
  }

  async function clearPendingOps() {
    state.pendingQueue = [];
    try { if (Store.clearSyncQueue) await Store.clearSyncQueue(); } catch {}
  }

  async function fetchHealth() {
    if (!navigator.onLine) {
      state.connState = "offline";
      state.connErr = "Device reports no internet connection.";
      state.serverHealth = null;
      return false;
    }
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
    const t0 = Date.now();
    try {
      const res = await fetch("/sync/v1/health", { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.serverHealth = data;
      state.connState = "online";
      state.connErr = "";
      state.heartbeatMs = Math.max(1, Date.now() - t0);
      state.lastHeartbeatAt = new Date().toISOString();
      if (data && data.pwa_version && data.pwa_version !== PWA_VERSION) state.updateAvailable = true;
      return true;
    } catch (err) {
      state.serverHealth = null;
      state.connState = navigator.onLine ? "server_down" : "offline";
      state.connErr = (err && err.name === "AbortError") ? "Timed out after 6s" : ((err && err.message) || "Could not reach sync server");
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchKeystore() {
    const res = await api("/sync/v1/keystore");
    state.keystoreExists = Boolean(res.exists);
    state.keystore = res.exists ? res.keystore : null;
    return res;
  }

  async function fetchDevices() {
    try { state.devices = (await api("/sync/v1/devices")).devices || []; } catch {}
  }

  async function loadAnalyticsUsage() {
    await checkOfflineReadiness();
    if (Analytics && Analytics.computeCacheStats) {
      try { state.cacheStats = await Analytics.computeCacheStats(); } catch {}
    }
    if (state.auth && state.auth.token && navigator.onLine) {
      try {
        const me = await api("/sync/v1/me");
        state.meUsage = me && me.user ? me.user : me;
      } catch {}
    }
    if (state.screen === "app" && state.tab === "analytics") render();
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
        state.syncMsg = "Connected — no desktop snapshot yet.";
        return false;
      }
      const remoteRev = Number(res.latest_rev || res.blob.rev || 0);
      if (!force && state.dirty && remoteRev > state.localRev) {
        state.syncState = "conflict";
        state.conflictRemoteRev = remoteRev;
        state.syncMsg = `Conflict: server r${remoteRev} vs local edits on r${state.localRev}.`;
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
      const dec = await Crypto.decryptBlob(res.blob, { user_id: state.auth.user_id, blob_type: "snapshot" });
      state.snapshot = dec;
      state.localRev = remoteRev;
      state.dirty = false;
      await clearPendingOps();
      state.auth.last_rev = remoteRev;
      state.auth.last_sync_at = new Date().toISOString();
      await Store.setAuth(state.auth);
      await saveEncryptedLocalSnapshot();
      state.syncState = "ok";
      state.syncMsg = `Synced r${remoteRev}`;
      if (!silent) toast(`Synced latest snapshot (r${remoteRev})`);
      return true;
    } catch (err) {
      if (err.status === 401) { await handleRevokedSession(); return false; }
      state.syncState = navigator.onLine ? "err" : "offline";
      state.syncMsg = navigator.onLine ? err.message : "Offline — using encrypted local copy.";
      if (!silent && navigator.onLine) toast(err.message, true);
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
      const enc = await Crypto.encryptBlob(state.snapshot, { user_id: state.auth.user_id, blob_type: "snapshot", rev: nextRev });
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
      await clearPendingOps();
      state.auth.last_rev = state.localRev;
      state.auth.last_sync_at = new Date().toISOString();
      await Store.setAuth(state.auth);
      await saveEncryptedLocalSnapshot();
      state.syncState = "ok";
      state.syncMsg = `Pushed r${state.localRev}`;
      if (!silent) toast(`Saved & synced (r${state.localRev})`);
      return true;
    } catch (err) {
      if (err.status === 401) { await handleRevokedSession(); return false; }
      if (err.status === 409) {
        const remoteRev = Number((err.data && err.data.latest_rev) || 0);
        state.syncState = "conflict";
        state.conflictRemoteRev = remoteRev;
        state.syncMsg = `Conflict with server r${remoteRev}.`;
        showConflictSheet(remoteRev);
        return false;
      }
      state.syncState = navigator.onLine ? "err" : "offline";
      state.syncMsg = navigator.onLine ? err.message : "Saved locally (offline).";
      if (!silent) toast(state.syncMsg, navigator.onLine);
      return false;
    } finally {
      state.syncBusy = false;
      if (state.screen === "app") render();
    }
  }

  async function syncNow() {
    if (state.dirty) await pushLocalToServer();
    else await pullLatestFromServer();
  }

  async function commitLocalEdit(msg) {
    state.dirty = true;
    await enqueuePendingOp(msg || "Local change");
    await saveEncryptedLocalSnapshot();
    if (msg) toast(msg);
    render();
    if (navigator.onLine) pushLocalToServer({ silent: true }).catch(() => {});
    else { state.connState = "offline"; state.syncState = "offline"; state.syncMsg = "Saved locally (offline)"; render(); }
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
      <div class="m-banner warn">Server is at <strong>r${esc(remoteRev)}</strong>, this phone has unsynced edits from <strong>r${esc(state.localRev)}</strong>. Nothing overwritten yet.</div>
      <div class="m-btn-row">
        <button type="button" class="m-btn primary" id="cf-use-srv">Use Server (r${esc(remoteRev)})</button>
        <button type="button" class="m-btn danger" id="cf-keep-mine">Keep Mine &amp; Push</button>
      </div>
      <button type="button" class="m-btn sm" id="cf-export">⬇ Export Local JSON First</button>
      <button type="button" class="m-btn sm" id="cf-close">Decide Later</button>
    `);
    document.getElementById("cf-export").onclick = exportDecryptedBackup;
    document.getElementById("cf-close").onclick = closeSheet;
    document.getElementById("cf-use-srv").onclick = async () => { closeSheet(); await pullLatestFromServer({ force: true }); };
    document.getElementById("cf-keep-mine").onclick = async () => { closeSheet(); await pushLocalToServer({ overwrite: true }); };
  }

  /* ---------------- Local Domain Helpers ---------------- */

  function computeNetSummary() {
    const accs = tbl("accounts");
    let cash = 0, invest = 0, debt = 0;
    accs.forEach((a) => {
      const b = Number(a.balance || 0);
      if (LIABILITY_TYPES.has(String(a.type || "").toLowerCase())) debt += Math.abs(b);
      else if (CASH_TYPES.has(String(a.type || "").toLowerCase())) cash += b;
      else invest += b;
    });
    return { cash, invest, debt, netWorth: cash + invest - debt, accounts: accs };
  }

  function computeFinanceStats30d() {
    const cut = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    let inc = 0, exp = 0;
    const byCat = {};
    tbl("transactions").forEach((t) => {
      if ((t.date || "") < cut) return;
      const amt = Number(t.amount || 0);
      const ty = String(t.type || "").toLowerCase();
      if (["income", "deposit", "refund"].includes(ty)) inc += amt;
      else if (ty === "expense") {
        exp += amt;
        const c = t.category || "Other";
        byCat[c] = (byCat[c] || 0) + amt;
      }
    });
    const savingsRate = inc > 0 ? Math.round(((inc - exp) / inc) * 100) : 0;
    const topCats = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return { inc, exp, net: inc - exp, savingsRate, topCats };
  }

  function adjustAccountBal(accId, txType, amount) {
    if (!accId || !amount) return;
    const a = tbl("accounts").find((x) => String(x.id) === String(accId));
    if (!a) return;
    const isLiab = LIABILITY_TYPES.has(String(a.type || "").toLowerCase());
    let delta = 0;
    if (isLiab) {
      if (txType === "expense") delta = amount;
      else if (["payment", "refund", "income", "deposit"].includes(txType)) delta = -amount;
    } else {
      if (["income", "deposit", "refund"].includes(txType)) delta = amount;
      else if (["expense", "payment"].includes(txType)) delta = -amount;
    }
    a.balance = Math.round((isLiab ? Math.max(0, Number(a.balance || 0) + delta) : Number(a.balance || 0) + delta) * 100) / 100;
  }

  function isRoutineDue(r, dateStr) {
    if (Number(r.is_active) === 0) return false;
    const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
    const dow = d.getDay();
    const f = String(r.frequency || "daily").toLowerCase();
    if (f === "daily") return true;
    if (f === "weekdays") return dow >= 1 && dow <= 5;
    if (f === "weekends") return dow === 0 || dow === 6;
    try {
      const days = JSON.parse(r.days_json || "[0,1,2,3,4,5,6]");
      return Array.isArray(days) && days.map(Number).includes(dow);
    } catch { return true; }
  }

  function ensureRoutineTimerTick() {
    if (window.__llRtTick) return;
    window.__llRtTick = setInterval(() => {
      const active = Object.entries(state.rtTimers).some(([, t]) => t && t.running);
      if (!active) { clearInterval(window.__llRtTick); window.__llRtTick = null; return; }
      Object.entries(state.rtTimers).forEach(([rid, t]) => {
        if (!t || !t.running) return;
        t.secs = (Number(t.secs) || 0) + 1;
        const el = document.querySelector(`[data-m-rt-disp="${rid}"]`);
        if (el) el.textContent = fmtDur(t.secs);
      });
    }, 1000);
  }

  function openQuickAddPicker() {
    const f = state.focus;
    const opts = f === "disc_golf"
      ? [["dg-round", "🥏 Log Disc Golf Round"], ["rem", "☑ Add Reminder"], ["note", "✎ Add Note"]]
      : f === "running"
      ? [["run", "🏃 Log Run"], ["workout", "💪 Log Workout"], ["note", "✎ Add Note"]]
      : f === "health"
      ? [["checkin", "✓ Daily Check-In"], ["routine", "🔁 New Routine"], ["workout", "💪 Log Workout"], ["vitals", "♥ Daily Vitals"], ["med-add", "💊 Add Medication"]]
      : f === "finance"
      ? [["tx", "⇄ Transaction / Transfer"], ["checkin", "✓ Daily Check-In"], ["rem", "☑ Add Reminder"], ["note", "✎ Add Note"]]
      : [
          ["tx", "⇄ Transaction / Transfer"],
          ["checkin", "✓ Daily Check-In"],
          ["rem", "☑ Add Reminder"],
          ["routine", "🔁 New Routine"],
          ["workout", "💪 Log Workout"],
          ["run", "🏃 Log Run"],
          ["dg-round", "🥏 Log Disc Golf Round"],
          ["shop", "🛒 Add Shopping Item"],
          ["note", "✎ Add Note"],
          ["import", "⇪ Import from Files"],
        ];
    openSheet(`
      <h3>Quick Add</h3>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${opts.map(([k, lbl]) => `<button type="button" class="m-btn" style="justify-content:flex-start" data-qa="${k}">${lbl}</button>`).join("")}
      </div>
      <button type="button" class="m-btn sm" id="qa-cancel">Cancel</button>
    `);
    document.getElementById("qa-cancel").onclick = closeSheet;
    document.querySelectorAll("[data-qa]").forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.qa;
        if (k === "tx") openTxSheet();
        else if (k === "checkin") openCheckinSheet();
        else if (k === "rem") openReminderSheet();
        else if (k === "routine") openRoutineSheet();
        else if (k === "workout") openWorkoutSheet();
        else if (k === "vitals") openVitalsSheet();
        else if (k === "run") openRunSheet();
        else if (k === "dg-round") openDiscRoundSheet();
        else if (k === "shop") { state.tab = "shopping"; render(); setTimeout(() => document.getElementById("m-shop-inp")?.focus(), 80); }
        else if (k === "note") openNoteSheet();
        else if (k === "med-add") openAddMedSheet();
        else if (k === "import") openImportHubSheet();
      };
    });
  }

  /* ---------------- Touch-First Forms (Bottom Sheets) ---------------- */

  function openModeFocusSheet() {
    openSheet(`
      <h3>Mode &amp; App Focus</h3>
      <div class="m-field">
        <label>Data Depth Mode</label>
        <div class="m-mode-bar">
          ${MODE_LIST.map((m) => `<button type="button" class="${state.mode === m ? "active" : ""}" data-mf-mode="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join("")}
        </div>
      </div>
      <div class="m-field">
        <label>App Focus Theme</label>
        <div class="m-focus-grid">
          ${Object.entries(FOCUS_PRESETS).map(([k, p]) => `
            <button type="button" class="m-focus-card ${state.focus === k ? "active" : ""}" data-mf-focus="${k}">
              <strong>${p.icon} ${esc(p.label)}</strong>
              <span>${esc(p.desc)}</span>
            </button>
          `).join("")}
        </div>
      </div>
      <button type="button" class="m-btn primary" id="mf-done">Done</button>
    `);
    document.querySelectorAll("[data-mf-mode]").forEach((b) => {
      b.onclick = () => { state.mode = b.dataset.mfMode; savePref("mode", state.mode); openModeFocusSheet(); };
    });
    document.querySelectorAll("[data-mf-focus]").forEach((b) => {
      b.onclick = () => { state.focus = b.dataset.mfFocus; savePref("focus", state.focus); ensureValidTab(); openModeFocusSheet(); };
    });
    document.getElementById("mf-done").onclick = () => { closeSheet(); render(); };
  }

  function openTxSheet() {
    const accs = tbl("accounts");
    const cats = catNames();
    openSheet(`
      <h3>Log Transaction / Transfer</h3>
      <form id="m-tx-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-grid-2">
          <div class="m-field"><label>Type</label>
            <select class="m-select" name="type" id="mtx-type">
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="transfer">Transfer</option>
              <option value="payment">Payment</option>
              <option value="refund">Refund</option>
            </select>
          </div>
          <div class="m-field"><label>Amount ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="amount" required placeholder="0.00" /></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Date</label><input class="m-input" type="date" name="date" value="${todayISO()}" required /></div>
          <div class="m-field"><label>Category</label><select class="m-select" name="category">${cats.map((c) => `<option>${esc(c)}</option>`).join("")}</select></div>
        </div>
        <div class="m-field"><label id="mtx-acc-lbl">Account</label>
          <select class="m-select" name="account_id">
            <option value="">— No account —</option>
            ${accs.map((a) => `<option value="${a.id}">${esc(a.name)} (${money(a.balance)})</option>`).join("")}
          </select>
        </div>
        <div class="m-field hidden" id="mtx-to-wrap"><label>To Account</label>
          <select class="m-select" name="to_account_id">
            <option value="">— Select destination —</option>
            ${accs.map((a) => `<option value="${a.id}">${esc(a.name)} (${money(a.balance)})</option>`).join("")}
          </select>
        </div>
        <div class="m-field"><label>Merchant / Description</label><input class="m-input" name="description" required placeholder="e.g. Groceries, Gas, Paycheck" /></div>
        ${isAdv() ? `<div class="m-field"><label>Notes</label><input class="m-input" name="notes" placeholder="Optional details" /></div>` : ""}
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mtx-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Save</button>
        </div>
      </form>
    `);
    const tSel = document.getElementById("mtx-type");
    tSel.onchange = () => {
      const isTr = tSel.value === "transfer";
      document.getElementById("mtx-to-wrap").classList.toggle("hidden", !isTr);
      document.getElementById("mtx-acc-lbl").textContent = isTr ? "From Account" : "Account";
    };
    document.getElementById("mtx-cancel").onclick = closeSheet;
    document.getElementById("m-tx-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const amt = Math.round(Math.max(0, Number(f.amount.value || 0)) * 100) / 100;
      const ty = f.type.value;
      const accId = f.account_id.value ? Number(f.account_id.value) : null;
      const toAccId = f.to_account_id.value ? Number(f.to_account_id.value) : null;
      if (ty === "transfer" && (!accId || !toAccId || accId === toAccId)) {
        toast("Pick two different accounts for a transfer.", true);
        return;
      }
      const txs = ensureTable("transactions");
      txs.push({
        id: nextId(txs),
        date: f.date.value || todayISO(),
        type: ty,
        amount: amt,
        account_id: accId,
        to_account_id: ty === "transfer" ? toAccId : null,
        category: ty === "transfer" ? "Transfer" : f.category.value,
        merchant: f.description.value.trim(),
        description: f.description.value.trim(),
        status: "cleared",
        notes: f.notes ? f.notes.value.trim() : "",
      });
      if (ty === "transfer") {
        adjustAccountBal(accId, "expense", amt);
        adjustAccountBal(toAccId, "income", amt);
      } else {
        adjustAccountBal(accId, ty, amt);
      }
      closeSheet();
      await commitLocalEdit(ty === "transfer" ? "Transfer saved ⇄" : "Transaction logged ✓");
    };
  }

  function openCheckinSheet() {
    const td = todayISO();
    const curW = tbl("wellness_daily").find((w) => w.date === td) || {};
    const curC = tbl("daily_checkins").find((c) => c.date === td) || {};
    const spent = tbl("transactions").filter((t) => t.date === td && t.type === "expense").reduce((s, t) => s + Number(t.amount || 0), 0);
    openSheet(`
      <h3>✓ Daily Check-In (${td})</h3>
      <div class="m-banner ok">Today's spending so far: <strong>${money(spent)}</strong></div>
      <form id="m-ci-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-grid-2">
          <div class="m-field"><label>Sleep (hrs)</label><input class="m-input" type="number" step="0.1" name="sleep_hours" value="${esc(curW.sleep_hours ?? "")}" placeholder="7.5" /></div>
          <div class="m-field"><label>Water (oz)</label><input class="m-input" type="number" name="water_oz" value="${esc(curW.water_oz ?? "")}" placeholder="64" /></div>
        </div>
        <div class="m-grid-3">
          <div class="m-field"><label>Steps</label><input class="m-input" type="number" name="steps" value="${esc(curW.steps ?? "")}" placeholder="8000" /></div>
          <div class="m-field"><label>Weight</label><input class="m-input" type="number" step="0.1" name="weight" value="${esc(curW.weight ?? "")}" placeholder="lbs" /></div>
          <div class="m-field"><label>Mood (1–5)</label><input class="m-input" type="number" min="1" max="5" name="mood" value="${esc(curW.mood ?? "")}" placeholder="4" /></div>
        </div>
        <div class="m-field"><label>Actual Shift Hours (optional)</label><input class="m-input" type="number" step="0.25" name="actual_hours" value="${esc(curC.actual_shift_hours ?? "")}" placeholder="Leave blank for scheduled" /></div>
        <div class="m-field"><label>Reflection / Notes</label><textarea class="m-textarea" name="notes" placeholder="How did today go?">${esc(curC.notes || curW.notes || "")}</textarea></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mci-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Complete Check-In</button>
        </div>
      </form>
    `);
    document.getElementById("mci-cancel").onclick = closeSheet;
    document.getElementById("m-ci-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const wTbl = ensureTable("wellness_daily");
      let w = wTbl.find((x) => x.date === td);
      if (!w) { w = { id: nextId(wTbl), date: td }; wTbl.push(w); }
      if (f.sleep_hours.value !== "") w.sleep_hours = Number(f.sleep_hours.value);
      if (f.water_oz.value !== "") w.water_oz = Number(f.water_oz.value);
      if (f.steps.value !== "") w.steps = Number(f.steps.value);
      if (f.weight.value !== "") w.weight = Number(f.weight.value);
      if (f.mood.value !== "") w.mood = Number(f.mood.value);
      w.notes = f.notes.value.trim();

      const cTbl = ensureTable("daily_checkins");
      let c = cTbl.find((x) => x.date === td);
      if (!c) { c = { id: nextId(cTbl), date: td }; cTbl.push(c); }
      c.completed_at = new Date().toISOString();
      c.notes = f.notes.value.trim();
      if (f.actual_hours.value !== "") c.actual_shift_hours = Number(f.actual_hours.value);

      closeSheet();
      await commitLocalEdit("Daily Check-In completed! 🎉");
    };
  }

  function openReminderSheet(existing = null) {
    const r = existing || { title: "", priority: 0, due_date: todayISO(), due_time: "", notes: "" };
    openSheet(`
      <h3>${existing ? "Edit Reminder" : "New Reminder"}</h3>
      <form id="m-rem-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Title</label><input class="m-input" name="title" required value="${esc(r.title || "")}" placeholder="What do you need to do?" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Due Date</label><input class="m-input" type="date" name="due_date" value="${esc(r.due_date || "")}" /></div>
          <div class="m-field"><label>Time</label><input class="m-input" type="time" name="due_time" value="${esc(r.due_time || "")}" /></div>
        </div>
        <div class="m-field"><label>Priority</label>
          <select class="m-select" name="priority">
            <option value="0" ${Number(r.priority || 0) === 0 ? "selected" : ""}>None</option>
            <option value="1" ${Number(r.priority) === 1 ? "selected" : ""}>Low (!)</option>
            <option value="2" ${Number(r.priority) === 2 ? "selected" : ""}>Medium (!!)</option>
            <option value="3" ${Number(r.priority) === 3 ? "selected" : ""}>High (!!!)</option>
            <option value="4" ${Number(r.priority) === 4 ? "selected" : ""}>Urgent (!!!!)</option>
          </select>
        </div>
        <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" placeholder="Optional details">${esc(r.notes || "")}</textarea></div>
        <div class="m-btn-row">
          ${existing ? `<button type="button" class="m-btn danger sm" id="mrem-del">Delete</button>` : `<button type="button" class="m-btn" id="mrem-cancel">Cancel</button>`}
          <button type="submit" class="m-btn primary">${existing ? "Save" : "Add Reminder"}</button>
        </div>
      </form>
    `);
    const cBtn = document.getElementById("mrem-cancel");
    if (cBtn) cBtn.onclick = closeSheet;
    const dBtn = document.getElementById("mrem-del");
    if (dBtn) dBtn.onclick = async () => {
      if (!confirm("Delete this reminder?")) return;
      const arr = ensureTable("reminders");
      state.snapshot.tables.reminders = arr.filter((x) => String(x.id) !== String(existing.id));
      closeSheet();
      await commitLocalEdit("Reminder deleted.");
    };
    document.getElementById("m-rem-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("reminders");
      if (existing) {
        Object.assign(existing, { title: f.title.value.trim(), due_date: f.due_date.value, due_time: f.due_time.value, priority: Number(f.priority.value), notes: f.notes.value.trim() });
      } else {
        arr.push({ id: nextId(arr), title: f.title.value.trim(), due_date: f.due_date.value, due_time: f.due_time.value, priority: Number(f.priority.value), notes: f.notes.value.trim(), is_completed: 0, subtasks_json: "[]", tags: "" });
      }
      closeSheet();
      await commitLocalEdit(existing ? "Reminder updated." : "Reminder added ✓");
    };
  }

  function openRoutineSheet() {
    openSheet(`
      <h3>New Routine</h3>
      <form id="m-rt-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Name</label><input class="m-input" name="name" required placeholder="e.g. Morning Reset, Push Day" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Category</label>
            <select class="m-select" name="category">
              <option value="morning">☀ Morning</option>
              <option value="evening">🌙 Evening</option>
              <option value="chores">🧹 Chores</option>
              <option value="workout">🏋 Workout</option>
              <option value="study">📚 Study</option>
              <option value="daily">🔁 Daily</option>
            </select>
          </div>
          <div class="m-field"><label>Time of Day</label>
            <select class="m-select" name="time_of_day">
              <option value="morning">Morning</option>
              <option value="afternoon">Afternoon</option>
              <option value="evening">Evening</option>
              <option value="anytime">Anytime</option>
            </select>
          </div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Frequency</label>
            <select class="m-select" name="frequency">
              <option value="daily">Every Day</option>
              <option value="weekdays">Weekdays</option>
              <option value="weekends">Weekends</option>
            </select>
          </div>
          <div class="m-field"><label>Target (mins)</label><input class="m-input" type="number" name="target_minutes" value="20" /></div>
        </div>
        <div class="m-field"><label>Steps (one per line)</label><textarea class="m-textarea" name="steps" placeholder="Drink water&#10;Stretch 5m&#10;Review My Day"></textarea></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mrt-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Create Routine</button>
        </div>
      </form>
    `);
    document.getElementById("mrt-cancel").onclick = closeSheet;
    document.getElementById("m-rt-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const icons = { morning: "☀", evening: "🌙", chores: "🧹", workout: "🏋", study: "📚", daily: "🔁" };
      const rArr = ensureTable("routines");
      const rid = nextId(rArr);
      rArr.push({
        id: rid, name: f.name.value.trim(), category: f.category.value, icon: icons[f.category.value] || "🔁",
        color_hex: "#10b981", description: "", frequency: f.frequency.value, days_json: "[0,1,2,3,4,5,6]",
        time_of_day: f.time_of_day.value, scheduled_time: "", target_minutes: Number(f.target_minutes.value) || 0, is_active: 1,
      });
      const sArr = ensureTable("routine_steps");
      let sid = nextId(sArr);
      f.steps.value.split("\n").map((s) => s.trim()).filter(Boolean).forEach((title, idx) => {
        sArr.push({ id: sid++, routine_id: rid, title, detail: "", duration_mins: 0, sets_reps: "", sort_order: idx, is_required: 1 });
      });
      closeSheet();
      await commitLocalEdit("Routine created 🔁");
    };
  }

  function openWorkoutSheet() {
    openSheet(`
      <h3>Log Workout</h3>
      <form id="m-wk-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Title</label><input class="m-input" name="title" required placeholder="e.g. Lift, Core, Walk" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Type</label><select class="m-select" name="workout_type"><option>strength</option><option>cardio</option><option>mobility</option><option>sports</option><option>walk</option><option>other</option></select></div>
          <div class="m-field"><label>Duration (min)</label><input class="m-input" type="number" name="duration_mins" value="40" required /></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Date</label><input class="m-input" type="date" name="date" value="${todayISO()}" /></div>
          <div class="m-field"><label>Intensity</label><select class="m-select" name="intensity"><option>light</option><option selected>moderate</option><option>high</option></select></div>
        </div>
        <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" placeholder="Sets, reps, how it felt"></textarea></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mwk-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Save Workout</button>
        </div>
      </form>
    `);
    document.getElementById("mwk-cancel").onclick = closeSheet;
    document.getElementById("m-wk-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("wellness_workouts");
      arr.push({ id: nextId(arr), date: f.date.value || todayISO(), title: f.title.value.trim(), workout_type: f.workout_type.value, duration_mins: Number(f.duration_mins.value) || 0, intensity: f.intensity.value, notes: f.notes.value.trim() });
      closeSheet();
      await commitLocalEdit("Workout logged 💪");
    };
  }

  function openVitalsSheet() {
    const td = todayISO();
    const cur = tbl("wellness_daily").find((w) => w.date === td) || {};
    openSheet(`
      <h3>Daily Vitals (${td})</h3>
      <form id="m-vt-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-grid-2">
          <div class="m-field"><label>Sleep (hrs)</label><input class="m-input" type="number" step="0.1" name="sleep_hours" value="${esc(cur.sleep_hours ?? "")}" /></div>
          <div class="m-field"><label>Weight</label><input class="m-input" type="number" step="0.1" name="weight" value="${esc(cur.weight ?? "")}" /></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Water (oz)</label><input class="m-input" type="number" name="water_oz" value="${esc(cur.water_oz ?? "")}" /></div>
          <div class="m-field"><label>Steps</label><input class="m-input" type="number" name="steps" value="${esc(cur.steps ?? "")}" /></div>
        </div>
        <div class="m-field"><label>Mood (1–5)</label><input class="m-input" type="number" min="1" max="5" name="mood" value="${esc(cur.mood ?? "")}" /></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mvt-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Save Vitals</button>
        </div>
      </form>
    `);
    document.getElementById("mvt-cancel").onclick = closeSheet;
    document.getElementById("m-vt-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("wellness_daily");
      let w = arr.find((x) => x.date === td);
      if (!w) { w = { id: nextId(arr), date: td }; arr.push(w); }
      ["sleep_hours", "weight", "water_oz", "steps", "mood"].forEach((k) => { if (f[k].value !== "") w[k] = Number(f[k].value); });
      closeSheet();
      await commitLocalEdit("Vitals updated ♥");
    };
  }

  function openRunSheet() {
    const shoes = tbl("running_shoes");
    openSheet(`
      <h3>🏃 Log Run</h3>
      <form id="m-run-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Title</label><input class="m-input" name="title" value="Easy Run" required /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Distance (mi)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="distance_mi" required placeholder="3.10" /></div>
          <div class="m-field"><label>Duration (min)</label><input class="m-input" type="number" step="0.1" inputmode="decimal" name="duration_min" required placeholder="26.5" /></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Date</label><input class="m-input" type="date" name="date" value="${todayISO()}" /></div>
          <div class="m-field"><label>Run Type</label><select class="m-select" name="run_type"><option>easy</option><option>tempo</option><option>interval</option><option>long</option><option>race</option><option>recovery</option></select></div>
        </div>
        ${shoes.length ? `<div class="m-field"><label>Shoes</label><select class="m-select" name="shoe_id"><option value="">— None —</option>${shoes.map((s) => `<option value="${s.id}">${esc(s.name || s.model || "Shoe")}</option>`).join("")}</select></div>` : ""}
        <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" placeholder="Weather, splits, how legs felt"></textarea></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mrun-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Save Run</button>
        </div>
      </form>
    `);
    document.getElementById("mrun-cancel").onclick = closeSheet;
    document.getElementById("m-run-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const dist = Number(f.distance_mi.value || 0);
      const secs = Math.round(Number(f.duration_min.value || 0) * 60);
      const arr = ensureTable("runs");
      arr.push({
        id: nextId(arr), date: f.date.value || todayISO(), title: f.title.value.trim(),
        distance_mi: dist, duration_seconds: secs, run_type: f.run_type.value,
        shoe_id: f.shoe_id && f.shoe_id.value ? Number(f.shoe_id.value) : null,
        notes: f.notes.value.trim(),
      });
      closeSheet();
      await commitLocalEdit(`Run saved (${dist.toFixed(2)} mi • ${fmtPace(secs, dist)}) 🏃`);
    };
  }

  function openDiscRoundSheet() {
    let byHole = false;
    let customPar = false;
    let holeCount = 18;
    const renderDgForm = () => {
      const boxes = byHole ? Array.from({ length: holeCount }, (_, i) => `
        <div class="m-hole-box">
          <strong>H${i + 1}</strong>
          <input type="number" min="1" max="15" value="3" data-dg-sc="${i}" aria-label="Hole ${i + 1} score" />
          ${customPar ? `<input type="number" min="2" max="6" value="3" data-dg-par="${i}" style="font-size:11px;min-height:24px;color:var(--text-muted)" title="Par" />` : ""}
        </div>`).join("") : "";
      openSheet(`
        <h3>🥏 Log Disc Golf Round</h3>
        <form id="m-dg-form" style="display:flex;flex-direction:column;gap:10px">
          <div class="m-field"><label>Course Name</label><input class="m-input" name="course" required placeholder="e.g. Jackson Park" /></div>
          <div class="m-grid-2">
            <div class="m-field"><label>Date</label><input class="m-input" type="date" name="date" value="${todayISO()}" /></div>
            <div class="m-field"><label>Holes</label><select class="m-select" id="mdg-holes"><option value="9" ${holeCount === 9 ? "selected" : ""}>9</option><option value="18" ${holeCount === 18 ? "selected" : ""}>18</option><option value="27" ${holeCount === 27 ? "selected" : ""}>27</option></select></div>
          </div>
          <label class="m-toggle-row"><input type="checkbox" id="mdg-byhole" ${byHole ? "checked" : ""} /><span>Score hole-by-hole</span></label>
          ${byHole ? `
            <label class="m-toggle-row"><input type="checkbox" id="mdg-cpar" ${customPar ? "checked" : ""} /><span>Customize par per hole (default Par 3)</span></label>
            <div class="m-hole-grid">${boxes}</div>
          ` : `
            <div class="m-grid-2">
              <div class="m-field"><label>Total Score</label><input class="m-input" type="number" name="total_score" required value="54" /></div>
              <div class="m-field"><label>Course Par</label><input class="m-input" type="number" name="par_total" required value="${holeCount * 3}" /></div>
            </div>
          `}
          <div class="m-btn-row">
            <button type="button" class="m-btn" id="mdg-cancel">Cancel</button>
            <button type="submit" class="m-btn primary">Save Round</button>
          </div>
        </form>
      `);
      document.getElementById("mdg-holes").onchange = (e) => { holeCount = Number(e.target.value); renderDgForm(); };
      document.getElementById("mdg-byhole").onchange = (e) => { byHole = e.target.checked; renderDgForm(); };
      const cp = document.getElementById("mdg-cpar");
      if (cp) cp.onchange = (e) => { customPar = e.target.checked; renderDgForm(); };
      document.getElementById("mdg-cancel").onclick = closeSheet;
      document.getElementById("m-dg-form").onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        let total = 0, parTot = holeCount * 3;
        if (byHole) {
          parTot = 0;
          document.querySelectorAll("[data-dg-sc]").forEach((inp, i) => {
            total += Number(inp.value || 3);
            const pInp = document.querySelector(`[data-dg-par="${i}"]`);
            parTot += Number(pInp ? pInp.value : 3);
          });
        } else {
          total = Number(f.total_score.value || 54);
          parTot = Number(f.par_total.value || holeCount * 3);
        }
        const arr = ensureTable("disc_golf_rounds");
        arr.push({ id: nextId(arr), date: f.date.value || todayISO(), course: f.course.value.trim(), holes: holeCount, score: total, par: parTot, total_score: total, notes: "" });
        const diff = total - parTot;
        closeSheet();
        await commitLocalEdit(`Round saved: ${total} (${diff === 0 ? "E" : diff > 0 ? "+" + diff : diff}) 🥏`);
      };
    };
    renderDgForm();
  }

  function openAddMedSheet() {
    openSheet(`
      <h3>💊 Add Medication</h3>
      <form id="m-med-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Name</label><input class="m-input" name="name" required placeholder="e.g. Vitamin D, Ibuprofen" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Dosage</label><input class="m-input" name="dosage" placeholder="e.g. 2000 IU" /></div>
          <div class="m-field"><label>Schedule</label><select class="m-select" name="schedule_type"><option value="daily">Daily</option><option value="as_needed">As Needed</option><option value="weekly">Weekly</option></select></div>
        </div>
        <div class="m-field"><label>Pills Remaining (optional)</label><input class="m-input" type="number" name="pills_remaining" placeholder="30" /></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mmed-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Save</button>
        </div>
      </form>
    `);
    document.getElementById("mmed-cancel").onclick = closeSheet;
    document.getElementById("m-med-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("medications");
      arr.push({
        id: nextId(arr), name: f.name.value.trim(), dosage: f.dosage.value.trim(),
        schedule_type: f.schedule_type.value, is_active: 1,
        pills_remaining: f.pills_remaining.value !== "" ? Number(f.pills_remaining.value) : null,
      });
      closeSheet();
      await commitLocalEdit("Medication added 💊");
    };
  }

  function openNoteSheet(existing = null) {
    const n = existing || { title: "", content: "" };
    openSheet(`
      <h3>${existing ? "Edit Note" : "New Note"}</h3>
      <form id="m-note-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Title</label><input class="m-input" name="title" required value="${esc(n.title || "")}" placeholder="Note title" /></div>
        <div class="m-field"><label>Content</label><textarea class="m-textarea" name="content" rows="6" placeholder="Write your note…">${esc(n.content || "")}</textarea></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mn-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Save Note</button>
        </div>
      </form>
    `);
    document.getElementById("mn-cancel").onclick = closeSheet;
    document.getElementById("m-note-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("notes");
      if (existing) { existing.title = f.title.value.trim(); existing.content = f.content.value; }
      else arr.push({ id: nextId(arr), title: f.title.value.trim(), content: f.content.value, updated_at: new Date().toISOString() });
      closeSheet();
      await commitLocalEdit("Note saved ✎");
    };
  }

  /* ---------------- Quick Toggle Actions ---------------- */

  async function toggleReminder(remId, checked) {
    const hit = tbl("reminders").find((r) => String(r.id) === String(remId));
    if (!hit) return;
    hit.is_completed = checked ? 1 : 0;
    hit.completed_at = checked ? new Date().toISOString() : "";
    await commitLocalEdit(checked ? "Reminder done ✓" : "Reminder reopened");
  }

  async function toggleRoutineStep(routineId, stepId, checked) {
    const lArr = ensureTable("routine_logs");
    const td = todayISO();
    const steps = tbl("routine_steps").filter((s) => String(s.routine_id) === String(routineId));
    const reqIds = steps.filter((s) => Number(s.is_required) !== 0).map((s) => Number(s.id));
    let log = lArr.find((l) => String(l.routine_id) === String(routineId) && l.log_date === td);
    if (!log) {
      log = { id: nextId(lArr), routine_id: Number(routineId), log_date: td, completed_steps_json: "[]", total_steps: steps.length, status: "pending", duration_mins: 0, effort_rating: 0, notes: "", completed_at: "" };
      lArr.push(log);
    }
    let comp = [];
    try { comp = JSON.parse(log.completed_steps_json || "[]").map(Number); } catch { comp = []; }
    const sid = Number(stepId);
    if (checked && !comp.includes(sid)) comp.push(sid);
    if (!checked) comp = comp.filter((x) => x !== sid);
    const target = reqIds.length ? reqIds : steps.map((s) => Number(s.id));
    const allDone = target.length > 0 && target.every((id) => comp.includes(id));
    log.completed_steps_json = JSON.stringify(comp);
    log.status = allDone ? "completed" : comp.length ? "in_progress" : "pending";
    log.completed_at = allDone ? new Date().toISOString() : "";
    await commitLocalEdit(allDone ? "Routine complete! 🎉" : "");
  }

  async function toggleRoutineComplete(routineId, checked) {
    const lArr = ensureTable("routine_logs");
    const td = todayISO();
    const stepIds = tbl("routine_steps").filter((s) => String(s.routine_id) === String(routineId)).map((s) => Number(s.id));
    let log = lArr.find((l) => String(l.routine_id) === String(routineId) && l.log_date === td);
    if (!log) {
      log = { id: nextId(lArr), routine_id: Number(routineId), log_date: td, completed_steps_json: "[]", total_steps: stepIds.length, status: "pending", duration_mins: 0, effort_rating: 0, notes: "", completed_at: "" };
      lArr.push(log);
    }
    const tm = state.rtTimers[routineId];
    if (checked && tm && tm.secs >= 30) { log.duration_mins = Math.max(1, Math.round(tm.secs / 60)); tm.running = false; }
    log.status = checked ? "completed" : "pending";
    log.completed_steps_json = JSON.stringify(checked ? stepIds : []);
    log.completed_at = checked ? new Date().toISOString() : "";
    await commitLocalEdit(checked ? "Routine completed! 🎉" : "Routine unchecked");
  }

  async function logMedDose(medId, status) {
    const med = tbl("medications").find((m) => String(m.id) === String(medId));
    if (!med) return;
    const logs = ensureTable("medication_logs");
    logs.push({ id: nextId(logs), med_id: Number(medId), log_date: todayISO(), taken_at: new Date().toISOString(), status });
    if (status === "taken" && med.pills_remaining != null && Number(med.pills_remaining) > 0) {
      med.pills_remaining = Math.round((Number(med.pills_remaining) - 1) * 100) / 100;
    }
    await commitLocalEdit(status === "taken" ? `Took ${med.name} 💊` : `Skipped ${med.name}`);
  }

  /* ---------------- View Renderers ---------------- */

  function renderAuthScreen() {
    const isReg = state.authMode === "register";
    const srvVer = (state.serverHealth && state.serverHealth.version) || "—";
    return `
      <div class="m-auth-wrap">
        <div class="m-auth-head">
          <div class="m-logo-mark"><svg viewBox="0 0 28 28" width="28" height="28" fill="none"><path d="M3 18 L9 12 L14 16 L22 6 L25 8" stroke="#00C805" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="22" cy="6" r="2.6" fill="#00C805"/></svg></div>
          <h1>LifeLedger</h1>
          <p>Zero-knowledge personal hub for iPhone. Sync server v${esc(srvVer)} • Approval-gated.</p>
        </div>
        <div class="m-card">
          <div class="m-seg">
            <button type="button" class="${!isReg ? "active" : ""}" id="au-tab-login">Sign In</button>
            <button type="button" class="${isReg ? "active" : ""}" id="au-tab-reg">Request Account</button>
          </div>
          ${state.authMsg ? `<div class="m-banner ok">${esc(state.authMsg)}</div>` : ""}
          ${state.authErr ? `<div class="m-banner err">${esc(state.authErr)}</div>` : ""}
          <form id="m-auth-form" style="display:flex;flex-direction:column;gap:12px">
            <div class="m-field"><label>Username</label><input class="m-input" name="username" autocomplete="username" autocapitalize="none" required placeholder="yourname" /></div>
            <div class="m-field"><label>Account Password${isReg ? " (min 8 chars)" : ""}</label><input class="m-input" type="password" name="password" autocomplete="${isReg ? "new-password" : "current-password"}" required placeholder="••••••••" /></div>
            <button type="submit" class="m-btn primary" id="m-auth-submit">${isReg ? "Submit Account Request" : "Sign In"}</button>
          </form>
        </div>
        ${!isStandaloneIOS() ? `<div class="m-card" style="font-size:12.5px"><div class="m-card-title">📲 Install on iPhone</div><div class="m-sec">Open in Safari → <strong>Share</strong> → <strong>Add to Home Screen</strong> for persistent encrypted offline storage.</div></div>` : ""}
      </div>
    `;
  }

  function renderUnlockScreen() {
    if (state.newRecoveryKey) {
      return `
        <div class="m-auth-wrap">
          <div class="m-auth-head"><div class="m-logo-mark"><span style="font-size:26px">🛟</span></div><h1>Save Your Recovery Key</h1><p>Write down these 24 words offline.</p></div>
          <div class="m-card"><div class="m-rec-box">${esc(state.newRecoveryKey)}</div><button type="button" class="m-btn primary" id="btn-rec-done">I Saved It — Open LifeLedger</button></div>
        </div>
      `;
    }
    const isRecover = state.unlockMode === "recover";
    const needCreate = !state.keystoreExists;
    return `
      <div class="m-auth-wrap">
        <div class="m-auth-head"><div class="m-logo-mark"><span style="font-size:26px">🔐</span></div><h1>${needCreate ? "Create Encryption Key" : "Unlock Your Data"}</h1><p>Signed in as <strong>${esc(state.auth && state.auth.username)}</strong> • Decrypts on-device only.</p></div>
        <div class="m-card">
          ${!needCreate ? `<div class="m-seg"><button type="button" class="${!isRecover ? "active" : ""}" id="uk-tab-pass">Passphrase</button><button type="button" class="${isRecover ? "active" : ""}" id="uk-tab-rec">Recovery Key</button></div>` : ""}
          ${state.unlockErr ? `<div class="m-banner err">${esc(state.unlockErr)}</div>` : ""}
          <form id="m-unlock-form" style="display:flex;flex-direction:column;gap:12px">
            ${isRecover && !needCreate ? `
              <div class="m-field"><label>24-Word Recovery Key</label><textarea class="m-textarea" name="recovery_key" required></textarea></div>
              <div class="m-field"><label>New Passphrase (min 10 chars)</label><input class="m-input" type="password" name="passphrase" required /></div>
            ` : `<div class="m-field"><label>${needCreate ? "New Sync Passphrase (min 10 chars)" : "Sync Encryption Passphrase"}</label><input class="m-input" type="password" name="passphrase" autocomplete="off" required /></div>`}
            <label class="m-toggle-row"><input type="checkbox" name="stay_signed_in" checked /><span><strong>Stay signed in</strong> (non-extractable key handle in IndexedDB)</span></label>
            <button type="submit" class="m-btn primary" id="m-unlock-btn">${needCreate ? "Create Key & Unlock" : isRecover ? "Recover & Unlock" : "Unlock LifeLedger"}</button>
          </form>
          <button type="button" class="m-btn sm" id="m-unlock-signout">Sign Out / Switch Account</button>
        </div>
      </div>
    `;
  }

  /* ---------------- Phase 4: Safe & Vault / Passwords + WebAuthn ---------------- */

  function b64ToBuf(b64) {
    const bin = atob(String(b64 || ""));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8.buffer;
  }
  function bufToB64(buf) {
    const u8 = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return btoa(s);
  }
  const BIO_SCOPES = [
    ["whole_app", "Entire App (on launch & reopen)"],
    ["vault", "Safe & Vault / Passwords"],
    ["money", "Money, Accounts & Bills tabs"],
    ["analytics", "Analytics & Storage Usage tab"],
    ["exports", "Export JSON Backup"],
    ["security", "Force Pull / Forget Device"],
  ];
  const BIO_DEFAULT_SCOPES = { whole_app: true, vault: true, money: false, analytics: false, exports: false, security: false };
  const _bioPassedAt = {}; // scope -> epoch ms

  function getBioScopes() {
    const saved = readJsonPref("bio_scopes", null);
    if (!saved || typeof saved !== "object") return { ...BIO_DEFAULT_SCOPES };
    const out = {};
    BIO_SCOPES.forEach(([k]) => { out[k] = Boolean(saved[k]); });
    return out;
  }
  function getBioTimeoutSecs() {
    const v = Number(readPref("bio_timeout_s", "60"));
    return Number.isFinite(v) && v >= 0 ? v : 60;
  }
  function hasBioEnabled() {
    return Boolean(readPref("bio_cred_id", ""));
  }
  function hasBioScope(scope) {
    if (!hasBioEnabled()) return false;
    return Boolean(getBioScopes()[scope]);
  }
  async function requireBioScope(scope, label, onSuccess) {
    if (!hasBioScope(scope)) { onSuccess(); return; }
    const ttlMs = getBioTimeoutSecs() * 1000;
    if (ttlMs > 0 && _bioPassedAt[scope] && (Date.now() - _bioPassedAt[scope]) < ttlMs) {
      onSuccess();
      return;
    }
    const ok = await verifyBiometricLock();
    if (ok) {
      _bioPassedAt[scope] = Date.now();
      onSuccess();
    } else {
      toast(`Face ID / Touch ID required to access ${label}.`, true);
    }
  }
  async function isBioAvailable() {
    try {
      return Boolean(window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
    } catch { return false; }
  }
  async function enableBiometricLock() {
    if (!window.PublicKeyCredential) { toast("Face ID / Touch ID is unavailable in this browser.", true); return false; }
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const userId = crypto.getRandomValues(new Uint8Array(16));
      const cred = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: "LifeLedger Mobile" },
          user: { id: userId, name: (state.auth && state.auth.username) || "user", displayName: (state.auth && state.auth.username) || "LifeLedger User" },
          pubKeyCredParams: [{ alg: -7, type: "public-key" }, { alg: -257, type: "public-key" }],
          authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
          timeout: 60000,
        },
      });
      if (cred && cred.rawId) {
        savePref("bio_cred_id", bufToB64(cred.rawId));
        state.bioUnlocked = true;
        toast("Face ID / Touch ID lock enabled!");
        return true;
      }
    } catch (err) {
      toast((err && err.message) || "Biometric setup cancelled.", true);
    }
    return false;
  }
  async function verifyBiometricLock() {
    const cid = readPref("bio_cred_id", "");
    if (!cid || !window.PublicKeyCredential) return false;
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{ id: b64ToBuf(cid), type: "public-key" }],
          userVerification: "required",
          timeout: 60000,
        },
      });
      return true;
    } catch { return false; }
  }
  function renderBioLockScreen() {
    return `
      <div class="m-bio-screen">
        <div class="m-bio-card">
          <div class="m-bio-icon">🔐</div>
          <h2 style="margin:0;font-size:20px">LifeLedger Locked</h2>
          <div class="m-muted" style="font-size:13px">Verify with Face ID / Touch ID to reopen your encrypted data.</div>
          ${state.bioErr ? `<div class="m-banner err">${esc(state.bioErr)}</div>` : ""}
          <button type="button" class="m-btn primary" id="btn-bio-unlock">Unlock with Face ID / Touch ID</button>
          <button type="button" class="m-btn sm" id="btn-bio-fallback">Use Sync Passphrase Instead</button>
        </div>
      </div>
    `;
  }

  function copyWithClearHint(text, label) {
    if (!text) return;
    navigator.clipboard.writeText(String(text)).then(() => {
      toast(`${label} copied! Clear clipboard soon.`);
    }).catch(() => {
      toast(`Could not copy ${label} — select text manually.`, true);
    });
  }

  function pwMissingFields(d) {
    const miss = [];
    if (!String(d.title || "").trim()) miss.push("name");
    if (!String(d.username || "").trim()) miss.push("username");
    if (!String(d.password || "").trim()) miss.push("password");
    if (!String(d.url || "").trim()) miss.push("url");
    return miss;
  }

  function openVaultSheet(initialScope = "password") {
    if (!VaultCrypto) { toast("Vault crypto module missing — reload app.", true); return; }
    const cfgs = tbl("vault_config");
    const cfg = cfgs[0] || null;
    if (!cfg || !cfg.kdf_salt) {
      openSheet(`
        <h3>🔐 Set Up Safe &amp; Vault on Phone</h3>
        <div class="m-muted" style="font-size:12.5px">No PC app needed! Create your separate <strong>Vault passphrase</strong> (AES-256-GCM • PBKDF2-SHA256) to encrypt passwords, warranties &amp; private docs right on this phone. It is synced strictly encrypted.</div>
        <div class="m-banner warn" style="font-size:11.5px">Use a strong passphrase you will remember (10+ characters recommended). We cannot recover a forgotten Vault passphrase.</div>
        <div id="mv-setup-err" class="m-banner err hidden"></div>
        <form id="mv-setup-form" style="display:flex;flex-direction:column;gap:9px">
          <div class="m-field"><label>Vault Master Passphrase (or 6+ digit PIN)</label><input class="m-input" type="password" name="secret" required minlength="4" autocomplete="new-password" placeholder="At least 10 chars recommended" /></div>
          <div class="m-field"><label>Confirm Passphrase</label><input class="m-input" type="password" name="confirm" required minlength="4" autocomplete="new-password" placeholder="Repeat passphrase" /></div>
          <div class="m-field"><label>Hint (optional — stored unencrypted inside synced vault config)</label><input class="m-input" name="hint" placeholder="Optional memory hint" /></div>
          <div class="m-btn-row">
            <button type="button" class="m-btn" id="mv-close-empty">Cancel</button>
            <button type="submit" class="m-btn primary" id="mv-setup-btn">Create Vault</button>
          </div>
        </form>
      `);
      document.getElementById("mv-close-empty").onclick = closeSheet;
      document.getElementById("mv-setup-form").onsubmit = async (e) => {
        e.preventDefault();
        const errBox = document.getElementById("mv-setup-err");
        const s1 = e.target.secret.value;
        const s2 = e.target.confirm.value;
        const hint = e.target.hint.value.trim();
        if (s1 !== s2) { errBox.textContent = "Passphrases do not match."; errBox.classList.remove("hidden"); return; }
        const btn = document.getElementById("mv-setup-btn");
        btn.disabled = true; btn.textContent = "Creating…";
        try {
          const newCfg = await VaultCrypto.setup(s1, { hint });
          const cfgArr = ensureTable("vault_config");
          cfgArr.splice(0, cfgArr.length, { id: 1, ...newCfg, created_at: new Date().toISOString() });
          await commitLocalEdit("Safe & Vault created on phone 🔐");
          openVaultSheet(initialScope);
        } catch (err) {
          errBox.textContent = (err && err.message) || "Could not create Vault.";
          errBox.classList.remove("hidden");
          btn.disabled = false; btn.textContent = "Create Vault";
        }
      };
      return;
    }

    let scope = initialScope;
    let search = "";
    const revealedIds = new Set();

    const renderVaultUnlock = (errMsg = "") => {
      const isPin = cfg.secret_kind === "pin";
      openSheet(`
        <h3>🔐 Unlock Safe &amp; Vault</h3>
        <div class="m-muted" style="font-size:12px">Uses your <strong>separate Vault ${isPin ? "PIN" : "passphrase"}</strong> (AES-256-GCM • PBKDF2-SHA256). Held strictly in RAM and auto-locked when closed.</div>
        ${isPin ? `<div class="m-banner warn" style="font-size:11.5px">PIN mode gives weaker offline brute-force resistance than a 10+ char passphrase.</div>` : ""}
        ${cfg.hint ? `<div class="m-row-sub">Hint: <em>${esc(cfg.hint)}</em></div>` : ""}
        ${errMsg ? `<div class="m-banner err">${esc(errMsg)}</div>` : ""}
        <form id="mv-unlock-form" style="display:flex;flex-direction:column;gap:10px">
          <input class="m-input" type="password" name="secret" placeholder="Vault ${isPin ? "PIN" : "Master Passphrase"}" required autocomplete="off" />
          <div class="m-btn-row">
            <button type="button" class="m-btn" id="mv-unlock-cancel">Cancel</button>
            <button type="submit" class="m-btn primary" id="mv-unlock-btn">Unlock Vault</button>
          </div>
        </form>
      `);
      document.getElementById("mv-unlock-cancel").onclick = closeSheet;
      document.getElementById("mv-unlock-form").onsubmit = async (e) => {
        e.preventDefault();
        const btn = document.getElementById("mv-unlock-btn");
        btn.disabled = true; btn.textContent = "Decrypting…";
        try {
          await VaultCrypto.unlock(e.target.secret.value, cfg);
          renderVaultList();
        } catch (err) {
          renderVaultUnlock(err.message || "Incorrect Vault passphrase.");
        }
      };
    };

    const renderAddVaultItem = () => {
      if (scope === "password") {
        openSheet(`
          <h3>+ Add Password Login</h3>
          <form id="mv-add-pw" style="display:flex;flex-direction:column;gap:8px">
            <div class="m-field"><label>Site / App Name</label><input class="m-input" name="title" required placeholder="e.g. GitHub" /></div>
            <div class="m-field"><label>Username / Email</label><input class="m-input" name="username" placeholder="you@example.com" /></div>
            <div class="m-field"><label>Password</label><input class="m-input" name="password" placeholder="Strong unique password" /></div>
            <div class="m-field"><label>URL / App</label><input class="m-input" name="url" placeholder="https://..." /></div>
            <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" placeholder="Optional 2FA notes"></textarea></div>
            <div class="m-btn-row">
              <button type="button" class="m-btn" id="mv-add-back">← Back</button>
              <button type="submit" class="m-btn primary">Encrypt &amp; Save</button>
            </div>
          </form>
        `);
        document.getElementById("mv-add-back").onclick = renderVaultList;
        document.getElementById("mv-add-pw").onsubmit = async (e) => {
          e.preventDefault();
          const f = e.target;
          const payload = { title: f.title.value.trim(), username: f.username.value.trim(), password: f.password.value, url: f.url.value.trim(), notes: f.notes.value.trim(), category: "other" };
          const enc = await VaultCrypto.encryptJson(payload);
          const arr = ensureTable("vault_items");
          arr.push({ id: nextId(arr), vault_scope: "password", item_kind: "password", iv: enc.iv, ciphertext: enc.ciphertext, has_file: 0, file_size_enc: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
          await commitLocalEdit("Login encrypted & saved 🔐");
          renderVaultList();
        };
      } else {
        openSheet(`
          <h3>+ Add Safe Note / Warranty</h3>
          <form id="mv-add-safe" style="display:flex;flex-direction:column;gap:8px">
            <div class="m-field"><label>Title</label><input class="m-input" name="title" required placeholder="e.g. TV Warranty" /></div>
            <div class="m-grid-2">
              <div class="m-field"><label>Type</label><select class="m-select" name="kind"><option value="note">Secure Note</option><option value="warranty">Warranty</option><option value="id">ID / Doc</option><option value="policy">Policy</option></select></div>
              <div class="m-field"><label>Expires</label><input class="m-input" type="date" name="expiration_date" /></div>
            </div>
            <div class="m-field"><label>Merchant / Issuer</label><input class="m-input" name="merchant" placeholder="Optional" /></div>
            <div class="m-field"><label>Serial / Reference</label><input class="m-input" name="serial_number" placeholder="Optional" /></div>
            <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" placeholder="Encrypted locally with AES-256-GCM"></textarea></div>
            <div class="m-btn-row">
              <button type="button" class="m-btn" id="mv-add-back">← Back</button>
              <button type="submit" class="m-btn primary">Encrypt &amp; Save</button>
            </div>
          </form>
        `);
        document.getElementById("mv-add-back").onclick = renderVaultList;
        document.getElementById("mv-add-safe").onsubmit = async (e) => {
          e.preventDefault();
          const f = e.target;
          const payload = { title: f.title.value.trim(), merchant: f.merchant.value.trim(), serial_number: f.serial_number.value.trim(), expiration_date: f.expiration_date.value, notes: f.notes.value.trim() };
          const enc = await VaultCrypto.encryptJson(payload);
          const arr = ensureTable("vault_items");
          arr.push({ id: nextId(arr), vault_scope: "safe", item_kind: f.kind.value, iv: enc.iv, ciphertext: enc.ciphertext, has_file: 0, file_size_enc: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
          await commitLocalEdit("Safe item encrypted & saved 🔐");
          renderVaultList();
        };
      }
    };

    const renderVaultList = async () => {
      if (!VaultCrypto.isUnlocked()) return renderVaultUnlock();
      const rawItems = tbl("vault_items").filter((it) => {
        const sc = String(it.vault_scope || "safe").toLowerCase();
        return scope === "password" ? sc.startsWith("pass") : sc === "safe";
      });
      const decrypted = [];
      for (const it of rawItems) {
        try {
          const data = await VaultCrypto.decryptJson(it.iv, it.ciphertext);
          decrypted.push({ it, data });
        } catch {
          decrypted.push({ it, data: { title: "(Could not decrypt)", _err: true } });
        }
      }
      const q = search.trim().toLowerCase();
      const filtered = decrypted.filter(({ data }) => {
        if (!q) return true;
        return `${data.title || ""} ${data.username || ""} ${data.url || ""} ${data.merchant || ""} ${data.notes || ""}`.toLowerCase().includes(q);
      });

      const listHtml = filtered.length ? filtered.map(({ it, data }) => {
        if (scope === "password") {
          const miss = data._err ? [] : pwMissingFields(data);
          const isRev = revealedIds.has(String(it.id));
          return `
            <div class="m-card" style="padding:10px;gap:6px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                <strong style="font-size:14px">${esc(data.title || "Untitled Login")}</strong>
                ${miss.length ? `<span class="m-pill amber">Missing: ${esc(miss.join(", "))}</span>` : `<span class="m-pill green">Complete</span>`}
              </div>
              ${data.username ? `<div class="m-row-sub">${esc(data.username)}</div>` : ""}
              ${data.password ? `<div class="m-vault-pw-box">${isRev ? esc(data.password) : "••••••••••••"}</div>` : ""}
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${data.username ? `<button type="button" class="m-btn sm" style="min-height:28px;font-size:11px;padding:2px 8px" data-mv-copy="${esc(data.username)}" data-mv-lbl="Username">Copy User</button>` : ""}
                ${data.password ? `<button type="button" class="m-btn sm" style="min-height:28px;font-size:11px;padding:2px 8px" data-mv-copy="${esc(data.password)}" data-mv-lbl="Password">Copy Pass</button>` : ""}
                ${data.password ? `<button type="button" class="m-btn sm" style="min-height:28px;font-size:11px;padding:2px 8px" data-mv-rev="${esc(it.id)}">${isRev ? "Hide" : "Show"}</button>` : ""}
              </div>
            </div>`;
        }
        return `
          <div class="m-card" style="padding:10px;gap:4px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
              <strong style="font-size:14px">${esc(data.title || "Safe Item")}</strong>
              <span class="m-pill neutral">${esc(it.item_kind || "item")}</span>
            </div>
            ${data.merchant || data.serial_number ? `<div class="m-row-sub">${esc(data.merchant || "")}${data.serial_number ? ` • #${esc(data.serial_number)}` : ""}</div>` : ""}
            ${data.expiration_date ? `<div class="m-row-sub">Expires: <strong>${esc(data.expiration_date)}</strong></div>` : ""}
            ${data.notes ? `<div class="m-row-sub" style="white-space:pre-wrap">${esc(data.notes)}</div>` : ""}
          </div>`;
      }).join("") : `<div class="m-muted" style="text-align:center;font-size:13px;padding:12px">No matching items found.</div>`;

      openSheet(`
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <h3 style="margin:0">🔐 Vault &amp; Passwords</h3>
          <button type="button" class="m-btn danger sm" style="min-height:28px;padding:2px 9px;font-size:11px" id="mv-lock-now">Lock</button>
        </div>
        <div class="m-mode-bar" style="grid-template-columns:1fr 1fr">
          <button type="button" class="${scope === "password" ? "active" : ""}" data-mv-scope="password">🔑 Passwords</button>
          <button type="button" class="${scope === "safe" ? "active" : ""}" data-mv-scope="safe">🗄 Safe Items</button>
        </div>
        <input class="m-input" id="mv-search" placeholder="Search…" value="${esc(search)}" />
        <div style="display:flex;flex-direction:column;gap:8px;max-height:46dvh;overflow-y:auto">${listHtml}</div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mv-close">Close</button>
          <button type="button" class="m-btn primary" id="mv-add">+ Add ${scope === "password" ? "Login" : "Item"}</button>
        </div>
      `);
      document.getElementById("mv-lock-now").onclick = () => { VaultCrypto.lock(); toast("Vault locked."); closeSheet(); };
      document.getElementById("mv-close").onclick = closeSheet;
      document.getElementById("mv-add").onclick = renderAddVaultItem;
      document.querySelectorAll("[data-mv-scope]").forEach((b) => {
        b.onclick = () => { scope = b.dataset.mvScope; renderVaultList(); };
      });
      const si = document.getElementById("mv-search");
      si.oninput = () => { search = si.value; renderVaultList(); };
      document.querySelectorAll("[data-mv-copy]").forEach((b) => {
        b.onclick = () => copyWithClearHint(b.dataset.mvCopy, b.dataset.mvLbl);
      });
      document.querySelectorAll("[data-mv-rev]").forEach((b) => {
        b.onclick = () => {
          const id = b.dataset.mvRev;
          if (revealedIds.has(id)) revealedIds.delete(id);
          else revealedIds.add(id);
          renderVaultList();
        };
      });
    };

    if (VaultCrypto.isUnlocked()) renderVaultList();
    else renderVaultUnlock();
  }

  function bindPullToRefresh() {
    const pill = document.getElementById("m-ptr-pill");
    if (!pill || window.__llPtrBound) return;
    window.__llPtrBound = true;
    let startY = 0, pulling = false, dist = 0;
    window.addEventListener("touchstart", (e) => {
      if (state.screen !== "app" || window.scrollY > 2) return;
      if (!document.getElementById("m-modal-host").classList.contains("hidden")) return;
      startY = e.touches[0].clientY;
      pulling = true; dist = 0;
    }, { passive: true });
    window.addEventListener("touchmove", (e) => {
      if (!pulling) return;
      dist = Math.max(0, e.touches[0].clientY - startY);
      if (dist > 20 && window.scrollY <= 2) {
        const y = Math.min(68, dist * 0.65);
        pill.classList.add("show");
        pill.style.transform = `translateX(-50%) translateY(${y - 20}px)`;
        pill.textContent = dist >= 78 ? "↻ Release to sync" : "↓ Pull to sync";
      }
    }, { passive: true });
    window.addEventListener("touchend", async () => {
      if (!pulling) return;
      pulling = false;
      if (dist >= 78) {
        pill.textContent = "Syncing…";
        await syncNow().catch(() => {});
      }
      pill.classList.remove("show");
      pill.style.transform = "translateX(-50%) translateY(-60px)";
    }, { passive: true });
  }

  /* ---------------- Phase 3: Client-Side Phone Importers ---------------- */

  function openImportHubSheet(initialKind = "") {
    if (!Importers) { toast("Importers failed to load — reload app.", true); return; }
    if (initialKind) return openImporterDetailSheet(initialKind);
    openSheet(`
      <h3>⇪ Import from iPhone Files</h3>
      <div class="m-muted" style="font-size:12px">100% private &amp; browser-local — files are parsed on your phone, encrypted with AES-256-GCM, and never sent in plaintext to the server.</div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button type="button" class="m-btn" style="justify-content:flex-start" data-imp-kind="bank">🏦 Bank / BHFCU CSV (Transactions)</button>
        <button type="button" class="m-btn" style="justify-content:flex-start" data-imp-kind="udisc">🥏 UDisc CSV (Disc Golf Scorecards)</button>
        <button type="button" class="m-btn" style="justify-content:flex-start" data-imp-kind="stride">🚗 Stride Mileage / Spark CSV</button>
        <button type="button" class="m-btn" style="justify-content:flex-start" data-imp-kind="gps">🏃 GPX / Garmin TCX (Runs + Route)</button>
        <button type="button" class="m-btn" style="justify-content:flex-start" data-imp-kind="json">📦 LifeLedger JSON Backup</button>
      </div>
      <button type="button" class="m-btn sm" id="imp-hub-close">Close</button>
    `);
    document.getElementById("imp-hub-close").onclick = closeSheet;
    document.querySelectorAll("[data-imp-kind]").forEach((b) => {
      b.onclick = () => openImporterDetailSheet(b.dataset.impKind);
    });
  }

  function openImporterDetailSheet(kind) {
    const meta = {
      bank: { title: "🏦 Import Bank / BHFCU CSV", accept: ".csv,.txt", multi: false, hint: "Auto-skips bank metadata rows, cleans merchant names, applies category rules, and skips duplicates." },
      udisc: { title: "🥏 Import UDisc CSV", accept: ".csv,.txt", multi: false, hint: "Supports classic & modern UDisc exports, keeps exact Par rows and hole-by-hole scores." },
      stride: { title: "🚗 Import Stride / Spark CSV", accept: ".csv,.txt", multi: false, hint: "Groups trips into Mon–Sun weekly spark_entries rows (miles, pay, tips, hours, gas)." },
      gps: { title: "🏃 Import GPX / TCX Runs", accept: ".gpx,.tcx,.xml", multi: true, hint: "Select one or more GPX/TCX files from iPhone Files — calculates pace, splits, elevation & HR." },
      json: { title: "📦 Import JSON Backup", accept: ".json", multi: false, hint: "Restore or merge any LifeLedger .json backup file." },
    }[kind];
    if (!meta) return openImportHubSheet();

    const accs = tbl("accounts");
    let parsedState = null;
    let lastRawFiles = null;

    const renderView = () => {
      let optsHtml = "";
      if (kind === "bank") {
        optsHtml = `
          <div class="m-field"><label>Target Account</label>
            <select class="m-select" id="imp-acc-id">
              <option value="">— No account —</option>
              ${accs.map((a) => `<option value="${a.id}">${esc(a.name)} (${money(a.balance)})</option>`).join("")}
            </select>
          </div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="imp-invert" /><span>Invert signs (if charges show positive)</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="imp-upd-bal" checked /><span>Update account balance automatically</span></label>
        `;
      } else if (kind === "stride") {
        optsHtml = `
          <div class="m-grid-2">
            <div class="m-field"><label>Purpose Filter</label><select class="m-select" id="imp-st-filt"><option value="business">Business Only</option><option value="all">All Drives</option></select></div>
            <div class="m-field"><label>Existing Weeks</label><select class="m-select" id="imp-st-mode"><option value="add">Add onto week</option><option value="replace_miles">Replace miles</option><option value="skip_existing">Skip existing</option></select></div>
          </div>
        `;
      } else if (kind === "json") {
        optsHtml = `
          <div class="m-field"><label>Restore Mode</label><select class="m-select" id="imp-js-mode"><option value="replace">Replace current snapshot</option><option value="merge">Merge new rows only</option></select></div>
        `;
      }

      let previewHtml = "";
      if (parsedState) {
        if (kind === "bank") {
          const sample = parsedState.rows.slice(0, 6).map((r) => `
            <div class="m-row">
              <div class="m-row-main"><div class="m-row-title">${esc(r.merchant)} ${r.is_dup ? '<span class="m-pill neutral">dup</span>' : ""}</div><div class="m-row-sub">${esc(r.date)} • ${esc(r.category)}</div></div>
              <strong class="m-num ${r.type === "income" ? "m-pos" : "m-neg"}">${money(r.signed_amount, true)}</strong>
            </div>`).join("");
          previewHtml = `<div class="m-card" style="padding:10px;gap:6px"><div class="m-row-sub"><strong>${esc(parsedState.format)}</strong> • ${parsedState.new_count} new • ${parsedState.dup_count} duplicate(s) skipped</div>${sample}</div>`;
        } else if (kind === "udisc") {
          const pOpts = (parsedState.players || []).map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join("");
          previewHtml = `<div class="m-card" style="padding:10px;gap:6px">
            <div class="m-row-sub"><strong>${parsedState.new_count}</strong> new round(s) • ${parsedState.dup_count} duplicate(s) skipped</div>
            ${parsedState.players.length > 1 ? `<div class="m-field"><label>Mark as "Me"</label><select class="m-select" id="imp-dg-me">${pOpts}</select></div>` : ""}
            ${parsedState.rounds.slice(0, 5).map((r) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(r.course_name)} ${r.is_dup ? '<span class="m-pill neutral">dup</span>' : ""}</div><div class="m-row-sub">${esc(r.date)} • ${esc(r.layout)} • ${r.holes_count}h (Par ${r.course_par})</div></div><strong class="m-num">${r.scores[0]?.total_score ?? ""}</strong></div>`).join("")}
          </div>`;
        } else if (kind === "stride") {
          previewHtml = `<div class="m-card" style="padding:10px;gap:6px">
            <div class="m-row-sub"><strong>${esc(parsedState.format)}</strong> • ${parsedState.weeks.length} week(s) • <strong>${parsedState.total_miles.toFixed(1)} mi</strong> • ${money(parsedState.total_pay)}${parsedState.skipped_personal ? ` • ${parsedState.skipped_personal} personal skipped` : ""}</div>
            ${parsedState.weeks.slice(0, 5).map((w) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">Week of ${esc(w.week_start)}</div><div class="m-row-sub">${w.trips_count} trips • ${w.hours_worked.toFixed(1)}h</div></div><strong class="m-num">${w.mileage.toFixed(1)} mi</strong></div>`).join("")}
          </div>`;
        } else if (kind === "gps") {
          const newRuns = parsedState.filter((r) => !r.is_dup).length;
          previewHtml = `<div class="m-card" style="padding:10px;gap:6px">
            <div class="m-row-sub"><strong>${newRuns}</strong> new run(s) • ${parsedState.length - newRuns} duplicate(s) skipped</div>
            ${parsedState.slice(0, 5).map((r) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(r.title)} ${r.is_dup ? '<span class="m-pill neutral">dup</span>' : ""}</div><div class="m-row-sub">${esc(r.date)} • ${fmtPace(r.duration_sec, r.distance_mi)} • ${r.elevation_gain_ft} ft</div></div><strong class="m-num">${r.distance_mi.toFixed(2)} mi</strong></div>`).join("")}
          </div>`;
        } else if (kind === "json") {
          previewHtml = `<div class="m-card" style="padding:10px;gap:6px">
            <div class="m-row-sub"><strong>${esc(parsedState.app)}</strong> • Schema v${esc(parsedState.schema_version)} • ${parsedState.total_rows} rows across ${parsedState.summary.length} tables</div>
            <div style="display:flex;flex-wrap:wrap;gap:4px">${parsedState.summary.slice(0, 10).map((s) => `<span class="m-pill neutral">${esc(s.table)}: ${s.count}</span>`).join("")}</div>
          </div>`;
        }
      }

      openSheet(`
        <h3>${meta.title}</h3>
        <div class="m-muted" style="font-size:12px">${meta.hint}</div>
        ${optsHtml}
        <div class="m-field">
          <label>Choose file from iPhone Files / Downloads</label>
          <input class="m-input" type="file" id="imp-file-in" accept="${meta.accept}" ${meta.multi ? "multiple" : ""} />
        </div>
        ${previewHtml}
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="imp-back">← Back</button>
          <button type="button" class="m-btn primary" id="imp-commit" ${parsedState ? "" : "disabled"}>Import &amp; Sync</button>
        </div>
      `);

      document.getElementById("imp-back").onclick = () => openImportHubSheet();
      const fileIn = document.getElementById("imp-file-in");

      const parseFiles = async (files) => {
        try {
          if (kind === "bank") {
            const text = await files[0].text();
            const accId = document.getElementById("imp-acc-id")?.value || "";
            const inv = Boolean(document.getElementById("imp-invert")?.checked);
            const hashes = new Set(tbl("transactions").map((t) => t.import_hash).filter(Boolean));
            parsedState = Importers.parseBankCsv(text, { accountId: accId, invertSign: inv, existingHashes: hashes, rules: tbl("category_rules") });
          } else if (kind === "udisc") {
            const text = await files[0].text();
            const rKeys = new Set(tbl("disc_golf_rounds").map((r) => {
              const nm = String(r.course_name || r.course || "").toLowerCase();
              const ly = String(r.layout || "main").toLowerCase();
              const sc = r.total_score != null ? r.total_score : (r.score != null ? r.score : "");
              return `${r.date}|${nm}|${ly}|${sc}`;
            }));
            parsedState = Importers.parseUdiscCsv(text, rKeys);
          } else if (kind === "stride") {
            const text = await files[0].text();
            const filt = document.getElementById("imp-st-filt")?.value || "business";
            parsedState = Importers.parseStrideOrSparkCsv(text, filt);
          } else if (kind === "gps") {
            const hashes = new Set(tbl("runs").map((r) => r.import_hash).filter(Boolean));
            const out = [];
            for (const fl of files) {
              const text = await fl.text();
              out.push(Importers.parseGpsRun(text, fl.name, hashes));
            }
            parsedState = out;
          } else if (kind === "json") {
            const text = await files[0].text();
            parsedState = Importers.parseBackupJson(text);
          }
          renderView();
        } catch (err) {
          parsedState = null;
          toast(err.message || "Could not parse file.", true);
        }
      };

      fileIn.onchange = () => {
        if (fileIn.files && fileIn.files.length) {
          lastRawFiles = Array.from(fileIn.files);
          parseFiles(lastRawFiles);
        }
      };
      ["imp-acc-id", "imp-invert", "imp-st-filt"].forEach((id) => {
        const node = document.getElementById(id);
        if (node) node.onchange = () => { if (lastRawFiles) parseFiles(lastRawFiles); };
      });

      const commitBtn = document.getElementById("imp-commit");
      if (commitBtn) commitBtn.onclick = async () => {
        if (!parsedState) return;
        let msg = "";
        if (kind === "bank") {
          const arr = ensureTable("transactions");
          const updBal = Boolean(document.getElementById("imp-upd-bal")?.checked);
          let added = 0;
          parsedState.rows.forEach((r) => {
            if (r.is_dup) return;
            const { is_dup, signed_amount, ...clean } = r;
            arr.push({ id: nextId(arr), ...clean });
            if (updBal && clean.account_id) adjustAccountBal(clean.account_id, clean.type === "income" ? clean.amount : -clean.amount);
            added++;
          });
          msg = `Imported ${added} transaction(s) (${parsedState.dup_count} duplicate(s) skipped) 🏦`;
        } else if (kind === "udisc") {
          const rArr = ensureTable("disc_golf_rounds");
          const sArr = ensureTable("disc_golf_scores");
          const meSel = document.getElementById("imp-dg-me")?.value || parsedState.players[0] || "";
          let added = 0;
          parsedState.rounds.forEach((rd) => {
            if (rd.is_dup) return;
            const rid = nextId(rArr);
            const meScore = rd.scores.find((s) => s.player_name === meSel) || rd.scores[0];
            rArr.push({
              id: rid, date: rd.date, course_name: rd.course_name, course: rd.course_name,
              layout: rd.layout, holes_count: rd.holes_count, holes: rd.holes_count,
              course_par: rd.course_par, par: rd.course_par, hole_pars: rd.hole_pars,
              total_score: meScore ? meScore.total_score : rd.course_par,
              score: meScore ? meScore.total_score : rd.course_par,
              notes: rd.notes, is_demo: 0,
            });
            rd.scores.forEach((sc) => {
              sArr.push({ id: nextId(sArr), round_id: rid, is_me: sc.player_name === meSel ? 1 : 0, ...sc, notes: "", is_demo: 0 });
            });
            added++;
          });
          msg = `Imported ${added} UDisc round(s) 🥏`;
        } else if (kind === "stride") {
          const arr = ensureTable("spark_entries");
          const mode = document.getElementById("imp-st-mode")?.value || "add";
          let ins = 0, upd = 0, skp = 0;
          parsedState.weeks.forEach((w) => {
            const ex = arr.find((x) => x.week_start === w.week_start);
            if (ex) {
              if (mode === "skip_existing") { skp++; return; }
              if (mode === "replace_miles") ex.mileage = w.mileage;
              else {
                ex.mileage = Math.round((Number(ex.mileage || 0) + w.mileage) * 100) / 100;
                ex.base_pay = Math.round((Number(ex.base_pay || 0) + w.base_pay) * 100) / 100;
                ex.tips = Math.round((Number(ex.tips || 0) + w.tips) * 100) / 100;
                ex.incentives = Math.round((Number(ex.incentives || 0) + w.incentives) * 100) / 100;
                ex.hours_worked = Math.round((Number(ex.hours_worked || 0) + w.hours_worked) * 100) / 100;
                ex.trips_count = Number(ex.trips_count || 0) + w.trips_count;
                ex.gas_expense = Math.round((Number(ex.gas_expense || 0) + w.gas_expense) * 100) / 100;
              }
              upd++;
            } else {
              arr.push({ id: nextId(arr), ...w });
              ins++;
            }
          });
          msg = `Stride/Spark: ${ins} added, ${upd} updated${skp ? `, ${skp} skipped` : ""} 🚗`;
        } else if (kind === "gps") {
          const arr = ensureTable("runs");
          let added = 0;
          parsedState.forEach((rn) => {
            if (rn.is_dup) return;
            const { is_dup, point_count, ...clean } = rn;
            arr.push({ id: nextId(arr), ...clean });
            added++;
          });
          msg = `Imported ${added} GPS run(s) 🏃`;
        } else if (kind === "json") {
          const mode = document.getElementById("imp-js-mode")?.value || "replace";
          if (mode === "replace") {
            if (!confirm(`Replace your current synced snapshot with ${parsedState.total_rows} rows from this JSON backup?`)) return;
            state.snapshot = { app: "LifeLedger", schema_version: parsedState.schema_version, exported_at: new Date().toISOString(), tables: parsedState.tables };
            msg = `Restored backup (${parsedState.total_rows} rows) 📦`;
          } else {
            let added = 0;
            Object.entries(parsedState.tables).forEach(([tname, rows]) => {
              if (!Array.isArray(rows)) return;
              const dst = ensureTable(tname);
              const existingIds = new Set(dst.map((x) => x && x.id).filter((id) => id != null));
              rows.forEach((r) => {
                if (r && r.id != null && existingIds.has(r.id)) return;
                dst.push(r && r.id != null ? r : { id: nextId(dst), ...r });
                added++;
              });
            });
            msg = `Merged ${added} new row(s) from backup 📦`;
          }
        }
        closeSheet();
        await commitLocalEdit(msg);
      };
    };
    renderView();
  }

  function renderHeader() {
    const preset = FOCUS_PRESETS[state.focus] || FOCUS_PRESETS.all;
    const hit = preset.tabs.find(([k]) => k === state.tab);
    const title = hit ? hit[2] : "LifeLedger";
    const dotCls = state.syncState === "ok" ? "ok" : state.syncState === "busy" ? "busy" : (state.syncState === "err" || state.syncState === "conflict") ? "err" : "";
    const chipTxt = state.syncBusy ? "…" : state.syncState === "conflict" ? "Conflict" : state.syncState === "offline" ? "Offline" : state.dirty ? "Dirty" : state.localRev ? `r${state.localRev}` : "Sync";
    const connBanner = state.connState === "offline"
      ? `<div class="m-banner warn" style="margin:0 14px 8px"><strong>📡 Offline (No Internet):</strong> Working from your encrypted local cache. Changes are queued (${state.pendingQueue.length}) and will sync automatically when you reconnect.</div>`
      : state.connState === "server_down"
      ? `<div class="m-banner err" style="margin:0 14px 8px;display:flex;justify-content:space-between;align-items:center;gap:8px"><div><strong>⚠ Server Unreachable:</strong> ${esc(state.connErr || "PC/server or Cloudflare Tunnel may be off/restarting.")} Local edits stay safe.</div><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11px;flex-shrink:0" id="btn-banner-retry">Retry</button></div>`
      : "";
    return `
      <header class="m-header">
        <div>
          <div class="m-header-title">${esc(title)}</div>
          <div class="m-header-sub">${esc(preset.label)} • ${esc((state.auth && state.auth.username) || "")}</div>
        </div>
        <div class="m-header-actions">
          <button type="button" class="m-mode-chip" id="btn-mode-chip">${esc(state.mode)}</button>
          <button type="button" class="m-sync-chip" id="btn-top-sync"><span class="m-dot ${dotCls}"></span><span>${esc(chipTxt)}</span></button>
        </div>
      </header>
      ${connBanner}
    `;
  }

  function openFirstRunWizard() {
    if (!Starter) { toast("Setup module failed to load — reload app.", true); return; }
    openSheet(`
      <h3>🚀 Start Fresh on Your Phone</h3>
      <div class="m-muted" style="font-size:12px">No PC or desktop setup needed — choose a starter preset below. Everything encrypts locally with AES-256-GCM and syncs to your server.</div>
      <form id="m-setup-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Your Name</label><input class="m-input" name="userName" value="${esc((state.auth && state.auth.username) || "You")}" required /></div>
        <div class="m-field"><label>Starter Preset</label>
          <select class="m-select" name="preset">
            <option value="all">✦ All-Around Hub (Checking + Groceries + Daily Reset)</option>
            <option value="finance">💰 Finance Starter (Checking + Categories + Rules)</option>
            <option value="disc_golf">🥏 Disc Golf Tracker</option>
            <option value="running">🏃 Running Log</option>
            <option value="health">♥ Health &amp; Routines</option>
            <option value="clean">🧱 Clean Slate (Blank, minimal)</option>
          </select>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Starting Checking ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="startingBalance" placeholder="0.00" /></div>
          <div class="m-field"><label>Categories &amp; Rules</label>
            <select class="m-select" name="categoryTier">
              <option value="basic">Basic (14 cats)</option>
              <option value="advanced">Advanced (25 cats)</option>
              <option value="none">Clean Slate (0)</option>
            </select>
          </div>
        </div>
        <label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="simpleShopping" /><span>Use simple checklist-only Shopping List (no prices)</span></label>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="msw-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Create &amp; Sync</button>
        </div>
      </form>
    `);
    document.getElementById("msw-cancel").onclick = closeSheet;
    document.getElementById("m-setup-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const preset = f.preset.value;
      const simpleShop = Boolean(f.simpleShopping.checked);
      state.snapshot = Starter.buildStarterSnapshot({
        userName: f.userName.value.trim(),
        preset,
        startingBalance: f.startingBalance.value || 0,
        categoryTier: f.categoryTier.value,
        simpleShopping: simpleShop,
      });
      if (simpleShop) savePref("shop_simple", "1");
      if (FOCUS_PRESETS[preset]) { state.focus = preset; savePref("focus", preset); }
      ensureValidTab();
      closeSheet();
      await commitLocalEdit("LifeLedger initialized! 🎉");
    };
  }

  function renderTodayTab() {
    if (!state.snapshot) {
      return `
        <div class="m-card m-card-hero" style="text-align:center;padding:24px 16px;gap:12px">
          <div style="font-size:40px">✦</div>
          <div style="font-size:20px;font-weight:800">Welcome to LifeLedger</div>
          <div class="m-sec" style="font-size:13px">Start right here on your phone — no PC app required! Pick a setup option below, or pull an existing sync.</div>
          <button type="button" class="m-btn primary" id="btn-empty-wizard">🚀 Start Fresh Setup Wizard</button>
          <button type="button" class="m-btn" id="btn-empty-sample">🧪 Load Sample Data (Explore)</button>
          <div class="m-grid-2">
            <button type="button" class="m-btn sm" data-open-imp="json">📦 Import Backup</button>
            <button type="button" class="m-btn sm" id="btn-empty-sync">↻ Pull Sync</button>
          </div>
        </div>
      `;
    }
    const net = computeNetSummary();
    const fin = computeFinanceStats30d();
    const td = todayISO();
    const routines = tbl("routines").filter((r) => isRoutineDue(r, td));
    const rLogs = tbl("routine_logs").filter((l) => l.log_date === td);
    const rDoneMap = {};
    rLogs.forEach((l) => { rDoneMap[l.routine_id] = l.status === "completed"; });
    const rDoneCnt = routines.filter((r) => rDoneMap[r.id]).length;
    const rPct = routines.length ? Math.round((rDoneCnt / routines.length) * 100) : 0;
    const remsDue = tbl("reminders").filter((r) => !Number(r.is_completed) && (!r.due_date || r.due_date <= td)).slice(0, isSimple() ? 4 : 6);
    const subs = tbl("subscriptions").filter((s) => (s.status || "active") === "active" && s.next_due_date && s.next_due_date <= td).slice(0, 4);

    return `
      ${state.syncState === "conflict" ? `<div class="m-banner err" id="btn-open-conflict" style="cursor:pointer">⚠ <strong>Sync conflict detected.</strong> Tap to resolve.</div>` : ""}
      ${state.updateAvailable ? `<div class="m-banner ok" id="btn-apply-pwa-upd" style="cursor:pointer">✨ <strong>New iPhone app version ready.</strong> Tap to reload.</div>` : ""}

      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>Net Worth</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-open-ci">✓ Check-In</button></div>
        <div class="m-hero-val">${money(net.netWorth)}</div>
        <div class="m-kpi-row">
          <div class="m-kpi"><div class="m-kpi-lbl">Cash</div><div class="m-kpi-val m-pos">${money(net.cash)}</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Debt</div><div class="m-kpi-val m-neg">${money(net.debt)}</div></div>
        </div>
      </div>

      ${isAnalyst() ? `
        <div class="m-hstrip">
          <div class="m-hstat"><div class="m-hstat-lbl">30d Income</div><div class="m-hstat-val m-pos">${money(fin.inc)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">30d Spending</div><div class="m-hstat-val m-neg">${money(fin.exp)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Savings Rate</div><div class="m-hstat-val">${fin.savingsRate}%</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Routines Today</div><div class="m-hstat-val">${rPct}%</div></div>
        </div>
        <button type="button" class="m-btn sm" id="btn-today-analytics" style="width:100%">📊 Open Full Analytics &amp; Storage Usage →</button>
      ` : ""}

      ${routines.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>🔁 Routines Today</span><span class="m-num">${rDoneCnt}/${routines.length}</span></div>
          <div class="m-progress"><span style="width:${rPct}%"></span></div>
          ${routines.map((r) => `
            <label class="m-row" style="cursor:pointer">
              <div class="m-row-main"><div class="m-row-title">${esc(r.icon || "🔁")} ${esc(r.name)}</div><div class="m-row-sub">${esc(r.time_of_day || "anytime")}${r.target_minutes ? ` • ~${r.target_minutes}m` : ""}</div></div>
              <input type="checkbox" class="m-row-check" data-m-rt="${esc(r.id)}" ${rDoneMap[r.id] ? "checked" : ""} />
            </label>
          `).join("")}
        </div>
      ` : ""}

      <div class="m-card">
        <div class="m-card-title"><span>☑ Reminders Due</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" id="btn-quick-rem">+ Add</button></div>
        ${remsDue.length ? remsDue.map((r) => `
          <div class="m-row">
            <div class="m-row-main" data-m-rem-edit="${esc(r.id)}" style="cursor:pointer"><div class="m-row-title">${esc(r.title)}</div><div class="m-row-sub">${r.due_date ? esc(r.due_date) : "Inbox"}${r.due_time ? ` • ${esc(r.due_time)}` : ""}</div></div>
            <input type="checkbox" class="m-row-check" data-m-rem="${esc(r.id)}" />
          </div>
        `).join("") : `<div class="m-muted" style="font-size:13px">All caught up today! 🎉</div>`}
      </div>

      ${subs.length && !isSimple() ? `
        <div class="m-card">
          <div class="m-card-title"><span>↻ Bills Due</span><span class="m-pill amber">${subs.length}</span></div>
          ${subs.map((s) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(s.name)}</div><div class="m-row-sub">${esc(s.next_due_date)}</div></div><strong class="m-num m-neg">${money(s.amount)}</strong></div>`).join("")}
        </div>
      ` : ""}
    `;
  }

  function renderMoneyTab() {
    const net = computeNetSummary();
    const fin = computeFinanceStats30d();
    const txs = [...tbl("transactions")].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.id) - Number(a.id))).slice(0, isAdv() ? 40 : 20);
    const groups = [
      ["Cash & Checking", net.accounts.filter((a) => CASH_TYPES.has(String(a.type || "").toLowerCase()))],
      ["Investments & Retirement", net.accounts.filter((a) => !CASH_TYPES.has(String(a.type || "").toLowerCase()) && !LIABILITY_TYPES.has(String(a.type || "").toLowerCase()))],
      ["Credit Cards & Debt", net.accounts.filter((a) => LIABILITY_TYPES.has(String(a.type || "").toLowerCase()))],
    ];
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>Net Worth</span><div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end"><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" id="btn-money-add-acc">+ Account</button><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-open-imp="bank">⇪ Import</button><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-money-add-tx">+ Tx</button></div></div>
        <div class="m-hero-val">${money(net.netWorth)}</div>
        <div class="m-kpi-row">
          <div class="m-kpi"><div class="m-kpi-lbl">Cash</div><div class="m-kpi-val m-pos">${money(net.cash)}</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Debt</div><div class="m-kpi-val m-neg">${money(net.debt)}</div></div>
        </div>
      </div>
      ${isAnalyst() ? `
        <div class="m-hstrip">
          <div class="m-hstat"><div class="m-hstat-lbl">30d Net</div><div class="m-hstat-val ${fin.net >= 0 ? "m-pos" : "m-neg"}">${money(fin.net, true)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Savings Rate</div><div class="m-hstat-val">${fin.savingsRate}%</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Investments</div><div class="m-hstat-val">${money(net.invest)}</div></div>
        </div>
        ${fin.topCats.length ? `<div class="m-card"><div class="m-card-title"><span>Top Categories (30d)</span></div>${fin.topCats.map(([c, amt]) => `<div class="m-row"><span class="m-row-title">${esc(c)}</span><strong class="m-num m-neg">${money(amt)}</strong></div>`).join("")}</div>` : ""}
      ` : ""}
      ${groups.filter(([, arr]) => arr.length).map(([lbl, arr]) => `
        <div class="m-card">
          <div class="m-card-title"><span>${esc(lbl)}</span></div>
          ${arr.map((a) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(a.name)}</div><div class="m-row-sub">${esc(String(a.type || "").replace(/_/g, " "))}</div></div><strong class="m-num ${LIABILITY_TYPES.has(String(a.type || "").toLowerCase()) ? "m-neg" : ""}">${money(a.balance)}</strong></div>`).join("")}
        </div>
      `).join("")}
      <div class="m-card">
        <div class="m-card-title"><span>Recent Transactions</span><span class="m-pill neutral">${txs.length}</span></div>
        ${txs.length ? txs.map((t) => {
          const isIn = ["income", "deposit", "refund"].includes(String(t.type || "").toLowerCase());
          return `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(t.merchant || t.description || "Transaction")}</div><div class="m-row-sub">${esc(t.date || "")} • ${esc(t.category || "Other")}${isAdv() && t.notes ? ` • ${esc(t.notes)}` : ""}</div></div><strong class="m-num ${isIn ? "m-pos" : "m-neg"}">${isIn ? "+" : "-"}${money(t.amount)}</strong></div>`;
        }).join("") : `<div class="m-muted" style="font-size:13px">Tap + Transaction to log your first entry!</div>`}
      </div>
    `;
  }

  function renderBillsTab() {
    const subs = tbl("subscriptions");
    const active = subs.filter((s) => (s.status || "active") === "active" && s.active !== 0);
    const monthly = active.reduce((sum, s) => {
      const a = Number(s.amount || 0);
      const f = String(s.frequency || s.billing_cycle || "monthly");
      if (f === "weekly") return sum + a * 4.33;
      if (f === "biweekly") return sum + a * 2.17;
      if (f === "annual" || f === "yearly") return sum + a / 12;
      if (f === "quarterly") return sum + a / 3;
      return sum + a;
    }, 0);
    const annual = monthly * 12;
    const avgBill = active.length ? monthly / active.length : 0;
    const td = todayISO();
    const soon = active.filter((s) => s.next_due_date && s.next_due_date >= td && s.next_due_date <= new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)).length;
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>Est. Monthly Bills &amp; Subs</span></div>
        <div class="m-hero-val m-neg">${money(monthly)}</div>
        <div class="m-muted" style="font-size:12px">${active.length} active recurring items${soon ? ` • ${soon} due in 7d` : ""}</div>
      </div>
      ${isAdv() ? `
        <div class="m-hstrip">
          <div class="m-hstat"><div class="m-hstat-lbl">Annualized</div><div class="m-hstat-val m-neg">${money(annual)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Avg / Item</div><div class="m-hstat-val">${money(avgBill)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Daily Cost</div><div class="m-hstat-val">${money(annual / 365)}</div></div>
        </div>
      ` : ""}
      <div class="m-card">
        <div class="m-card-title"><span>All Subscriptions &amp; Bills</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" id="btn-sub-add">+ Sub</button></div>
        ${subs.length ? subs.map((s) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(s.name)}</div><div class="m-row-sub">Due ${esc(s.next_due_date || "—")} • ${esc(s.frequency || s.billing_cycle || "monthly")}</div></div><strong class="m-num m-neg">${money(s.amount)}</strong></div>`).join("") : `<div class="m-muted" style="font-size:13px">No subscriptions yet — tap + Sub to add one.</div>`}
      </div>
    `;
  }

  function renderGoalsTab() {
    const goals = tbl("goals");
    const totSaved = goals.reduce((s, g) => s + Number(g.current_amount || 0), 0);
    const totTarget = goals.reduce((s, g) => s + Number(g.target_amount || 0), 0);
    const totPct = totTarget > 0 ? Math.min(100, Math.round((totSaved / totTarget) * 100)) : 0;
    return `
      ${isAdv() && goals.length ? `
        <div class="m-hstrip">
          <div class="m-hstat"><div class="m-hstat-lbl">Total Saved</div><div class="m-hstat-val m-pos">${money(totSaved)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Total Goal</div><div class="m-hstat-val">${money(totTarget)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Overall</div><div class="m-hstat-val">${totPct}%</div></div>
        </div>
      ` : ""}
      <div class="m-card">
        <div class="m-card-title"><span>◎ Savings Goals</span><div style="display:flex;gap:6px;align-items:center"><span class="m-pill green">${goals.length}</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" id="btn-goal-add">+ Goal</button></div></div>
        ${goals.length ? goals.map((g) => {
          const cur = Number(g.current_amount || 0), tgt = Number(g.target_amount || 0);
          const p = tgt > 0 ? Math.min(100, Math.round((cur / tgt) * 100)) : 0;
          const rem = Math.max(0, tgt - cur);
          return `<div class="m-row" style="flex-direction:column;align-items:stretch;gap:6px"><div style="display:flex;justify-content:space-between"><strong>${esc(g.icon || "◎")} ${esc(g.name)}</strong><span class="m-num m-sec">${money(cur)} / ${money(tgt)} (${p}%)</span></div><div class="m-progress"><span style="width:${p}%"></span></div>${isAnalyst() ? `<div class="m-row-sub">Remaining: ${money(rem)}${g.target_date ? ` • Target ${esc(g.target_date)}` : ""}</div>` : ""}</div>`;
        }).join("") : `<div class="m-muted" style="font-size:13px">No goals yet — tap + Goal to create one.</div>`}
      </div>
    `;
  }

  function renderTasksTab() {
    const allRems = tbl("reminders");
    const rems = allRems.filter((r) => !Number(r.is_completed) && !Number(r.completed));
    const doneCnt = allRems.length - rems.length;
    const td = todayISO();
    const overdue = rems.filter((r) => r.due_date && r.due_date < td).length;
    const highP = rems.filter((r) => Number(r.priority) >= 3 || String(r.priority || "").toLowerCase() === "high").length;
    const assigns = tbl("assignments").filter((a) => !["done", "completed"].includes(String(a.status || "todo")));
    return `
      ${isAdv() && allRems.length ? `
        <div class="m-hstrip">
          <div class="m-hstat"><div class="m-hstat-lbl">Open</div><div class="m-hstat-val">${rems.length}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Overdue</div><div class="m-hstat-val ${overdue ? "m-neg" : "m-pos"}">${overdue}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">High Prio</div><div class="m-hstat-val">${highP}</div></div>
          ${isAnalyst() ? `<div class="m-hstat"><div class="m-hstat-lbl">Done Rate</div><div class="m-hstat-val m-pos">${Math.round((doneCnt / allRems.length) * 100)}%</div></div>` : ""}
        </div>
      ` : ""}
      <div class="m-card">
        <div class="m-card-title"><span>☑ Reminders (${rems.length})</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" id="btn-quick-rem">+ Add</button></div>
        ${rems.length ? rems.map((r) => `
          <div class="m-row">
            <div class="m-row-main" data-m-rem-edit="${esc(r.id)}" style="cursor:pointer">
              <div class="m-row-title">${Number(r.priority) >= 3 || String(r.priority || "").toLowerCase() === "high" ? "🔴 " : ""}${esc(r.title)}</div>
              <div class="m-row-sub">${esc(r.due_date || "No date")}${r.due_time ? ` • ${esc(r.due_time)}` : ""}</div>
            </div>
            <input type="checkbox" class="m-row-check" data-m-rem="${esc(r.id)}" />
          </div>
        `).join("") : `<div class="m-muted" style="font-size:13px">No open reminders! 🎉</div>`}
      </div>
      ${assigns.length && !isSimple() ? `<div class="m-card"><div class="m-card-title"><span>📝 Assignments</span><span class="m-pill amber">${assigns.length}</span></div>${assigns.map((a) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(a.title)}</div><div class="m-row-sub">${esc(a.course_label || "School")} • Due ${esc(a.due_date || "TBD")}</div></div><span class="m-pill neutral">${esc(a.priority || "med")}</span></div>`).join("")}</div>` : ""}
    `;
  }

  function renderRoutinesTab() {
    const td = todayISO();
    const routines = tbl("routines").filter((r) => isRoutineDue(r, td));
    const allLogs = tbl("routine_logs");
    const todayLogs = {};
    allLogs.filter((l) => l.log_date === td).forEach((l) => { todayLogs[l.routine_id] = l; });
    const allSteps = tbl("routine_steps");
    const doneCnt = routines.filter((r) => todayLogs[r.id] && todayLogs[r.id].status === "completed").length;
    const pct = routines.length ? Math.round((doneCnt / routines.length) * 100) : 0;

    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>🔁 Today's Routines</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-rt-new">+ New</button></div>
        <div class="m-hero-val">${doneCnt}/${routines.length} (${pct}%)</div>
        <div class="m-progress"><span style="width:${pct}%"></span></div>
      </div>

      ${isAnalyst() && routines.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>30-Day Heatmap</span></div>
          <div class="m-hm-strip">
            ${Array.from({ length: 30 }, (_, idx) => {
              const d = new Date(); d.setDate(d.getDate() - (29 - idx));
              const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
              const hit = allLogs.filter((l) => l.log_date === ds && l.status === "completed").length;
              const bg = hit === 0 ? "var(--surface-2)" : hit === 1 ? "rgba(0,200,5,0.35)" : "var(--green)";
              const fg = hit >= 2 ? "#041104" : "var(--text-muted)";
              return `<div class="m-hm-c" style="background:${bg};color:${fg}">${d.getDate()}</div>`;
            }).join("")}
          </div>
        </div>
      ` : ""}

      ${routines.length ? routines.map((r) => {
        const lg = todayLogs[r.id] || {};
        const isDone = lg.status === "completed";
        let comp = [];
        try { comp = JSON.parse(lg.completed_steps_json || "[]").map(Number); } catch { comp = []; }
        const rSteps = allSteps.filter((s) => String(s.routine_id) === String(r.id));
        const tm = state.rtTimers[r.id] || { secs: 0, running: false };
        return `
          <div class="m-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <div><strong style="font-size:15px">${esc(r.icon || "🔁")} ${esc(r.name)}</strong><div class="m-row-sub">${esc(r.time_of_day || "anytime")}${r.target_minutes ? ` • ~${r.target_minutes}m` : ""}</div></div>
              <div style="display:flex;gap:5px;align-items:center">
                ${!isSimple() ? `<span class="m-timer-pill ${tm.running ? "running" : ""}" data-m-rt-disp="${r.id}">${fmtDur(tm.secs)}</span><button type="button" class="m-btn sm" style="min-height:30px;padding:2px 8px" data-m-rt-tm="${r.id}">${tm.running ? "⏸" : "▶"}</button>` : ""}
              </div>
            </div>
            ${rSteps.length ? `<div style="display:flex;flex-direction:column;gap:5px">${rSteps.map((s) => {
              const ck = isDone || comp.includes(Number(s.id));
              return `<label class="m-step-row ${ck ? "checked" : ""}"><input type="checkbox" class="m-row-check" style="width:20px;height:20px" data-m-rt-step="${r.id}|${s.id}" ${ck ? "checked" : ""} /><span class="m-step-t" style="flex:1">${esc(s.title)}</span>${s.sets_reps ? `<span class="m-pill neutral">${esc(s.sets_reps)}</span>` : ""}</label>`;
            }).join("")}</div>` : ""}
            <div class="m-btn-row">
              <button type="button" class="m-btn sm ${isDone ? "" : "primary"}" data-m-rt-btn="${r.id}|${isDone ? "0" : "1"}">${isDone ? "↺ Undo" : "✓ Complete"}</button>
            </div>
          </div>
        `;
      }).join("") : `<div class="m-card" style="text-align:center"><div class="m-muted">No routines due today. Tap + New to build one!</div></div>`}
    `;
  }

  function renderMedsTab() {
    const meds = tbl("medications").filter((m) => Number(m.is_active) !== 0);
    const td = todayISO();
    const tLogs = tbl("medication_logs").filter((l) => l.log_date === td);
    return `
      <div class="m-card">
        <div class="m-card-title"><span>💊 Medications (${meds.length})</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" id="btn-med-add">+ Add</button></div>
        ${meds.length ? meds.map((m) => {
          const taken = tLogs.filter((l) => String(l.med_id) === String(m.id) && l.status === "taken").length;
          const low = m.pills_remaining != null && Number(m.pills_remaining) <= 7;
          return `<div class="m-row" style="flex-direction:column;align-items:stretch;gap:8px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <div><div class="m-row-title">${esc(m.name)} ${taken ? `<span class="m-pill green">Taken ×${taken}</span>` : ""} ${low ? `<span class="m-pill red">Low: ${m.pills_remaining}</span>` : ""}</div><div class="m-row-sub">${esc(m.dosage || "")} • ${esc(m.schedule_type || "daily")}${m.pills_remaining != null ? ` • ${m.pills_remaining} left` : ""}</div></div>
            </div>
            <div class="m-btn-row">
              <button type="button" class="m-btn primary sm" data-m-med="${m.id}|taken">✓ Take</button>
              <button type="button" class="m-btn sm" data-m-med="${m.id}|skipped">Skip</button>
            </div>
          </div>`;
        }).join("") : `<div class="m-muted" style="font-size:13px">No active medications. Tap + Add to track meds or supplements.</div>`}
      </div>
    `;
  }

  function renderWellnessTab() {
    const td = todayISO();
    const daily = tbl("wellness_daily").find((w) => w.date === td) || {};
    const wks = [...tbl("wellness_workouts")].sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 12);
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>♥ Today's Vitals</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-w-vitals">Update</button></div>
        <div class="m-kpi-row">
          <div class="m-kpi"><div class="m-kpi-lbl">Sleep</div><div class="m-kpi-val">${daily.sleep_hours ?? "—"}h</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Steps</div><div class="m-kpi-val">${daily.steps ?? "—"}</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Water</div><div class="m-kpi-val">${daily.water_oz ?? "—"} oz</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Weight</div><div class="m-kpi-val">${daily.weight ?? "—"}</div></div>
        </div>
      </div>
      <div class="m-card">
        <div class="m-card-title"><span>Workouts</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" id="btn-w-add">+ Log</button></div>
        ${wks.length ? wks.map((w) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(w.title)}</div><div class="m-row-sub">${esc(w.date)} • ${esc(w.workout_type)} • ${esc(w.intensity)}</div></div><strong>${w.duration_mins}m</strong></div>`).join("") : `<div class="m-muted" style="font-size:13px">No workouts logged yet.</div>`}
      </div>
    `;
  }

  function renderDiscGolfTab(sub) {
    const rounds = [...tbl("disc_golf_rounds")].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const discs = tbl("disc_golf_discs");
    if (sub === "dg_bag") {
      return `<div class="m-card"><div class="m-card-title"><span>🎒 Disc Bag (${discs.length})</span></div>${discs.length ? discs.map((d) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(d.name || d.mold || "Disc")}</div><div class="m-row-sub">${esc(d.plastic || "")}${d.speed != null ? ` • ${d.speed}/${d.glide}/${d.turn}/${d.fade}` : ""}${d.stability_override ? ` • ${esc(d.stability_override)}` : ""}</div></div><span class="m-pill neutral">${esc(d.disc_type || "disc")}</span></div>`).join("") : `<div class="m-muted" style="font-size:13px">No discs in bag yet.</div>`}</div>`;
    }
    if (sub === "dg_pbs") {
      const best = rounds.length ? Math.min(...rounds.map((r) => (Number(r.score || r.total_score || 99) - Number(r.par || 54)))) : null;
      const avg = rounds.length ? (rounds.reduce((s, r) => s + (Number(r.score || r.total_score || 54) - Number(r.par || 54)), 0) / rounds.length).toFixed(1) : "—";
      return `<div class="m-card m-card-hero"><div class="m-card-title"><span>🏆 Disc Golf PBs</span></div><div class="m-kpi-row"><div class="m-kpi"><div class="m-kpi-lbl">Best vs Par</div><div class="m-kpi-val m-pos">${best == null ? "—" : best === 0 ? "E" : best > 0 ? "+" + best : best}</div></div><div class="m-kpi"><div class="m-kpi-lbl">Avg vs Par</div><div class="m-kpi-val">${avg}</div></div></div><div class="m-muted" style="font-size:12px">${rounds.length} rounds tracked</div></div>`;
    }
    return `
      <div class="m-card"><div class="m-card-title"><span>🥏 Recent Rounds</span><div style="display:flex;gap:6px"><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" data-open-imp="udisc">⇪ UDisc</button><button type="button" class="m-btn primary sm" style="min-height:28px;padding:2px 10px;font-size:11.5px" id="btn-dg-add">+ Round</button></div></div>
        ${rounds.length ? rounds.slice(0, 20).map((r) => {
          const sc = Number(r.score || r.total_score || 0), p = Number(r.par || (Number(r.holes || 18) * 3)), d = sc - p;
          return `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(r.course || "Course")}</div><div class="m-row-sub">${esc(r.date || "")} • ${r.holes || 18} holes</div></div><strong class="m-num ${d <= 0 ? "m-pos" : "m-neg"}">${sc} (${d === 0 ? "E" : d > 0 ? "+" + d : d})</strong></div>`;
        }).join("") : `<div class="m-muted" style="font-size:13px">No rounds yet — tap + Round to log!</div>`}
      </div>
    `;
  }

  function renderRunningTab(sub) {
    const runs = [...tbl("runs")].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const shoes = tbl("running_shoes");
    if (sub === "run_shoes") {
      return `<div class="m-card"><div class="m-card-title"><span>👟 Running Shoes</span></div>${shoes.length ? shoes.map((s) => {
        const used = runs.filter((r) => String(r.shoe_id) === String(s.id)).reduce((sum, r) => sum + Number(r.distance_mi || 0), 0) + Number(s.initial_miles || 0);
        const max = Number(s.max_miles || 400);
        const p = Math.min(100, Math.round((used / max) * 100));
        return `<div class="m-row" style="flex-direction:column;align-items:stretch;gap:6px"><div style="display:flex;justify-content:space-between"><strong>${esc(s.name || s.model || "Shoe")}</strong><span class="m-num m-sec">${used.toFixed(1)} / ${max} mi</span></div><div class="m-progress"><span style="width:${p}%;background:${p > 85 ? "var(--red)" : "var(--green)"}"></span></div></div>`;
      }).join("") : `<div class="m-muted" style="font-size:13px">No shoes added yet.</div>`}</div>`;
    }
    if (sub === "run_pbs") {
      const totMi = runs.reduce((s, r) => s + Number(r.distance_mi || 0), 0);
      const longest = runs.length ? Math.max(...runs.map((r) => Number(r.distance_mi || 0))) : 0;
      return `<div class="m-card m-card-hero"><div class="m-card-title"><span>🏆 Running Stats &amp; PBs</span></div><div class="m-kpi-row"><div class="m-kpi"><div class="m-kpi-lbl">Total Miles</div><div class="m-kpi-val m-pos">${totMi.toFixed(1)}</div></div><div class="m-kpi"><div class="m-kpi-lbl">Longest Run</div><div class="m-kpi-val">${longest.toFixed(2)} mi</div></div></div><div class="m-muted" style="font-size:12px">${runs.length} runs logged</div></div>`;
    }
    return `
      <div class="m-card"><div class="m-card-title"><span>🏃 Runs</span><div style="display:flex;gap:6px"><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" data-open-imp="gps">⇪ GPX</button><button type="button" class="m-btn primary sm" style="min-height:28px;padding:2px 10px;font-size:11.5px" id="btn-run-add">+ Run</button></div></div>
        ${runs.length ? runs.slice(0, 20).map((r) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(r.title || "Run")}</div><div class="m-row-sub">${esc(r.date || "")} • ${fmtPace(r.duration_seconds, r.distance_mi)} • ${esc(r.run_type || "easy")}</div></div><strong class="m-num">${Number(r.distance_mi || 0).toFixed(2)} mi</strong></div>`).join("") : `<div class="m-muted" style="font-size:13px">No runs logged yet — tap + Run!</div>`}
      </div>
    `;
  }

  /* ---------------- All Data Explorer (Every Synced Category) ---------------- */

  const DESKTOP_SECTIONS = [
    { group: "Finance", items: [
      ["accounts", "🏦", "Accounts"], ["transactions", "⇄", "Transactions"], ["budgets", "📊", "Budgets"],
      ["categories", "🏷", "Categories"], ["category_rules", "⚙", "Auto-Rules"], ["balance_snapshots", "📸", "Balance Snapshots"],
      ["import_logs", "⇪", "Import Logs"],
    ]},
    { group: "Bills & Credit", items: [
      ["subscriptions", "↻", "Subscriptions"], ["subscription_charges", "💳", "Sub Charges"], ["credit_scores", "📈", "Credit Scores"],
    ]},
    { group: "Investing & Retirement", items: [
      ["holdings", "💹", "Holdings"], ["holding_price_history", "📉", "Price History"], ["ira_contributions", "🏛", "IRA Contributions"],
      ["four01k_contributions", "🪴", "401(k) Contributions"], ["four01k_holdings", "📦", "401(k) Holdings"],
    ]},
    { group: "Work & Gig", items: [
      ["jobs", "💼", "Jobs"], ["work_shifts", "🕒", "Work Shifts"], ["work_time_off", "🏖", "Time Off / PTO"],
      ["paystubs", "🧾", "Paystubs"], ["spark_entries", "🚗", "Spark / Stride Weeks"],
    ]},
    { group: "School", items: [
      ["school_semesters", "🎓", "Semesters"], ["school_courses", "📚", "Courses"], ["assignments", "📝", "Assignments"],
      ["school_items", "🎒", "School Items"], ["school_aid", "💰", "Financial Aid"],
    ]},
    { group: "Vehicles & Home", items: [
      ["vehicles", "🚙", "Vehicles"], ["vehicle_odometer_logs", "⏲", "Odometer Logs"],
      ["vehicle_maintenance", "🔧", "Maintenance"], ["vehicle_records", "📄", "Vehicle Records"], ["upkeep_items", "🏠", "Home Upkeep"],
    ]},
    { group: "Planning & Life", items: [
      ["planner_blocks", "🗓", "Planner Blocks"], ["planner_daily", "📋", "Planner Daily"], ["appointments", "📅", "Appointments"],
      ["calendar_feeds", "🔗", "Calendar Feeds"], ["external_events", "📆", "Synced Events"], ["reminders", "☑", "Reminders"],
      ["reminder_lists", "📑", "Reminder Lists"], ["shopping_lists", "🛒", "Shopping Lists"], ["shopping_items", "🧺", "Shopping Items"],
      ["goals", "◎", "Goals"], ["daily_checkins", "✓", "Daily Check-Ins"],
      ["notes", "✎", "Notes"], ["note_folders", "📁", "Note Folders"],
    ]},
    { group: "Health & Fitness", items: [
      ["routines", "🔁", "Routines"], ["routine_steps", "🪜", "Routine Steps"], ["routine_logs", "📊", "Routine Logs"],
      ["medications", "💊", "Medications"], ["medication_logs", "✓", "Med Logs"], ["wellness_daily", "♥", "Wellness Daily"],
      ["wellness_workouts", "💪", "Workouts"], ["runs", "🏃", "Runs"], ["running_shoes", "👟", "Running Shoes"],
      ["personal_best_overrides", "🏆", "PB Overrides"],
    ]},
    { group: "Disc Golf", items: [
      ["disc_golf_discs", "🥏", "Bag / Discs"], ["disc_golf_rounds", "📋", "Rounds"], ["disc_golf_scores", "🎯", "Hole Scores"],
    ]},
    { group: "System & Vault Metadata", items: [
      ["settings", "⚙", "Settings"], ["vault_config", "🔐", "Vault Config"], ["vault_items", "🗄", "Vault Items (Enc)"],
      ["vault_files", "📎", "Vault Files (Enc)"],
    ]},
  ];

  function openTableInspectorSheet(tableName, label) {
    const rows = tbl(tableName);
    const fmtRowTitle = (r) => r.name || r.title || r.course_name || r.course || r.merchant || r.description || r.mold || r.label || r.week_start || r.date || r.log_date || `#${r.id ?? ""}`;
    const fmtRowSub = (r) => {
      const parts = [];
      if (r.date || r.due_date || r.week_start || r.log_date) parts.push(r.date || r.due_date || r.week_start || r.log_date);
      if (r.category) parts.push(r.category);
      if (r.status) parts.push(r.status);
      if (r.layout) parts.push(r.layout);
      if (r.course_par != null) parts.push(`Par ${r.course_par}`);
      if (r.distance_mi != null) parts.push(`${Number(r.distance_mi).toFixed(2)} mi`);
      if (r.mileage != null) parts.push(`${Number(r.mileage).toFixed(1)} mi`);
      if (r.score != null && !r.credit_score) parts.push(`Score ${r.score}`);
      return parts.slice(0, 4).join(" • ");
    };
    const fmtRowRight = (r) => {
      if (r.balance != null) return money(r.balance);
      if (r.amount != null) return money(r.amount);
      if (r.total_score != null) return String(r.total_score);
      if (r.target_amount != null) return money(r.target_amount);
      if (r.gross_pay != null) return money(r.gross_pay);
      if (r.base_pay != null) return money(Number(r.base_pay) + Number(r.tips || 0));
      if (r.score != null && r.bureau) return String(r.score);
      return "";
    };
    const body = rows.length
      ? rows.slice().reverse().slice(0, 60).map((r) => `
          <div class="m-row">
            <div class="m-row-main">
              <div class="m-row-title">${esc(fmtRowTitle(r))}</div>
              <div class="m-row-sub">${esc(fmtRowSub(r) || Object.keys(r).slice(0, 3).map((k) => `${k}: ${String(r[k] ?? "").slice(0, 20)}`).join(" • "))}</div>
            </div>
            ${fmtRowRight(r) ? `<strong class="m-num">${esc(fmtRowRight(r))}</strong>` : ""}
          </div>`).join("")
      : `<div class="m-muted" style="text-align:center;padding:18px">No rows saved in this section yet.</div>`;

    openSheet(`
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <h3 style="margin:0">${esc(label)}</h3>
        <span class="m-pill neutral">${rows.length} rows</span>
      </div>
      <div style="max-height:56dvh;overflow-y:auto;display:flex;flex-direction:column;gap:2px">${body}</div>
      ${rows.length > 60 ? `<div class="m-muted" style="font-size:11px;text-align:center">Showing newest 60 of ${rows.length} rows.</div>` : ""}
      <button type="button" class="m-btn sm" id="dt-insp-close">Close</button>
    `);
    document.getElementById("dt-insp-close").onclick = closeSheet;
  }

  function renderAllDataTab() {
    const q = (state.dataSearch || "").trim().toLowerCase();
    const totalRows = DESKTOP_SECTIONS.reduce((sum, g) => sum + g.items.reduce((s, [t]) => s + tbl(t).length, 0), 0);
    const net = computeNetSummary();
    const fin = computeFinanceStats30d();
    const subs = tbl("subscriptions").filter((s) => s.active !== 0);
    const moSubs = subs.reduce((a, s) => a + (String(s.billing_cycle || "").includes("year") ? Number(s.amount || 0) / 12 : Number(s.amount || 0)), 0);
    const goals = tbl("goals");
    const assignsOpen = tbl("assignments").filter((a) => !a.completed && a.status !== "done").length;
    const runsMi = tbl("runs").reduce((a, r) => a + Number(r.distance_mi || 0), 0);
    const dgRounds = tbl("disc_golf_rounds");
    const dgAvg = dgRounds.length ? (dgRounds.reduce((a, r) => a + (Number(r.total_score ?? r.score ?? 0) - Number(r.course_par ?? r.par ?? 54)), 0) / dgRounds.length).toFixed(1) : "—";
    const medsActive = tbl("medications").filter((m) => m.active !== 0).length;
    const sparkMi = tbl("spark_entries").reduce((a, w) => a + Number(w.mileage || 0), 0);
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>🗂 All Categories Explorer</span><div style="display:flex;gap:6px"><button type="button" class="m-pill blue" style="border:none;cursor:pointer" id="btn-all-open-analytics">📊 Analytics</button><span class="m-pill green">${totalRows} rows</span></div></div>
        <div class="m-kpi-grid-3">
          <div class="m-kpi-mini"><span>Net Worth</span><strong class="${net.netWorth >= 0 ? "m-pos" : "m-neg"}">${money(net.netWorth)}</strong></div>
          <div class="m-kpi-mini"><span>30d Spend</span><strong class="m-neg">${money(fin.exp)}</strong></div>
          <div class="m-kpi-mini"><span>Mo. Subs</span><strong>${money(moSubs)}</strong></div>
          <div class="m-kpi-mini"><span>Goals</span><strong>${goals.length} active</strong></div>
          <div class="m-kpi-mini"><span>Homework</span><strong>${assignsOpen} open</strong></div>
          <div class="m-kpi-mini"><span>Runs</span><strong>${runsMi.toFixed(1)} mi</strong></div>
          <div class="m-kpi-mini"><span>DG Avg</span><strong>${dgAvg === "—" ? "—" : (Number(dgAvg) > 0 ? "+" + dgAvg : dgAvg)}</strong></div>
          <div class="m-kpi-mini"><span>Meds</span><strong>${medsActive} active</strong></div>
          <div class="m-kpi-mini"><span>Spark Mi</span><strong>${sparkMi.toFixed(0)} mi</strong></div>
        </div>
        <input class="m-input" id="m-data-search" placeholder="Search all ${DESKTOP_SECTIONS.reduce((a, g) => a + g.items.length, 0)} categories…" value="${esc(state.dataSearch || "")}" />
      </div>
      ${DESKTOP_SECTIONS.map((g) => {
        const items = g.items.filter(([, , lbl]) => !q || g.group.toLowerCase().includes(q) || lbl.toLowerCase().includes(q));
        if (!items.length) return "";
        return `
          <div class="m-card">
            <div class="m-card-title"><span>${esc(g.group)}</span></div>
            <div class="m-grid-2">
              ${items.map(([t, ico, lbl]) => {
                const cnt = tbl(t).length;
                return `<button type="button" class="m-btn sm" style="justify-content:space-between" data-open-tbl="${esc(t)}" data-open-tbl-lbl="${esc(ico + " " + lbl)}"><span>${ico} ${esc(lbl)}</span><span class="m-pill ${cnt ? "green" : "neutral"}">${cnt}</span></button>`;
              }).join("")}
            </div>
          </div>`;
      }).join("")}
      <div class="m-card" style="font-size:12px">
        <div class="m-row-sub"><strong>Need Passwords / Warranties?</strong> Tap below (separate Vault passphrase required).</div>
        <div class="m-grid-2">
          <button type="button" class="m-btn sm" data-open-vault="password">🔑 Passwords</button>
          <button type="button" class="m-btn sm" data-open-vault="safe">🗄 Safe Items</button>
        </div>
      </div>
    `;
  }

  function openDevModeSheet() {
    if (!state.devUnlocked) {
      openSheet(`
        <h3>⚠ Developer Mode Warning</h3>
        <div class="m-banner warn">Experimental controls in Developer Mode can override layouts, flush cached app shells, or simulate network states. Your encrypted synced data stays protected unless you explicitly wipe it.</div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="dev-warn-cancel">Cancel</button>
          <button type="button" class="m-btn primary" id="dev-warn-enter">I Understand — Enter</button>
        </div>
      `);
      document.getElementById("dev-warn-cancel").onclick = closeSheet;
      document.getElementById("dev-warn-enter").onclick = () => { state.devUnlocked = true; openDevModeSheet(); };
      return;
    }

    const tablesObj = (state.snapshot && state.snapshot.tables) || {};
    const tableKeys = Object.keys(tablesObj).sort();
    const snapBytes = state.snapshot ? JSON.stringify(state.snapshot).length : 0;
    const lsCount = (() => { try { return Object.keys(localStorage).filter((k) => k.startsWith("ll_m_")).length; } catch { return 0; } })();
    const curLayout = readPref("dev_layout", "standard");
    const layoutOpts = [
      ["standard", "Standard Mobile"],
      ["dense_data", "Dense Data-Rich"],
      ["wide_bento", "Wide Bento"],
      ["two_col", "2-Column Grid"],
      ["terminal", "Terminal Mono"],
    ];

    openSheet(`
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <h3 style="margin:0">🛠 Developer Mode</h3>
        <span class="m-pill amber">v${PWA_VERSION}</span>
      </div>
      <div class="m-field">
        <label>Experimental Layout Override</label>
        <div class="m-focus-grid">
          ${layoutOpts.map(([k, lbl]) => `<button type="button" class="m-focus-card ${curLayout === k ? "active" : ""}" data-dev-layout="${k}"><strong>${esc(lbl)}</strong></button>`).join("")}
        </div>
      </div>
      <div class="m-card" style="padding:10px;gap:4px;font-size:12px">
        <div class="m-row-sub">Rev: <strong>r${state.localRev}</strong> • Dirty: <strong>${state.dirty}</strong> • Queue: <strong>${state.pendingQueue.length}</strong></div>
        <div class="m-row-sub">Conn: <strong>${esc(state.connState)}</strong> (${state.heartbeatMs || 0}ms) • Snapshot: <strong>${(snapBytes / 1024).toFixed(1)} KB</strong></div>
        <div class="m-row-sub">Local Prefs: <strong>${lsCount}</strong> keys • Tables: <strong>${tableKeys.length}</strong></div>
      </div>
      <div class="m-grid-2">
        <button type="button" class="m-btn sm" id="dev-sim-offline">Sim Offline</button>
        <button type="button" class="m-btn sm" id="dev-sim-down">Sim Server Down</button>
        <button type="button" class="m-btn sm" id="dev-sim-upd">Test Update Banner</button>
        <button type="button" class="m-btn sm" id="dev-hb-now">Force Heartbeat</button>
      </div>
      <div class="m-grid-2">
        <button type="button" class="m-btn sm" id="dev-flush-sw">Flush SW Cache</button>
        <button type="button" class="m-btn danger sm" id="dev-reset-ui">Reset UI Prefs</button>
      </div>
      <div class="m-field">
        <label>Raw Snapshot Tables (${tableKeys.length})</label>
        <div style="max-height:160px;overflow-y:auto;display:flex;flex-wrap:wrap;gap:5px">
          ${tableKeys.map((tk) => `<button type="button" class="m-pill ${(tablesObj[tk] || []).length ? "green" : "neutral"}" style="border:none;cursor:pointer" data-dev-tbl="${esc(tk)}">${esc(tk)}: ${(tablesObj[tk] || []).length}</button>`).join("") || `<span class="m-muted" style="font-size:12px">No snapshot loaded.</span>`}
        </div>
      </div>
      <button type="button" class="m-btn sm" id="dev-close">Close</button>
    `);
    document.getElementById("dev-close").onclick = closeSheet;
    document.querySelectorAll("[data-dev-layout]").forEach((b) => {
      b.onclick = () => { savePref("dev_layout", b.dataset.devLayout); applyAppearancePrefs(); render(); openDevModeSheet(); };
    });
    document.getElementById("dev-sim-offline").onclick = () => { state.connState = "offline"; state.connErr = "Simulated offline"; closeSheet(); render(); };
    document.getElementById("dev-sim-down").onclick = () => { state.connState = "server_down"; state.connErr = "Simulated server down"; closeSheet(); render(); };
    document.getElementById("dev-sim-upd").onclick = () => { state.updateAvailable = true; closeSheet(); render(); };
    document.getElementById("dev-hb-now").onclick = async () => { await fetchHealth(); toast(`Heartbeat: ${state.connState} (${state.heartbeatMs}ms)`); openDevModeSheet(); };
    document.getElementById("dev-flush-sw").onclick = async () => {
      if ("caches" in window) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); }
      toast("SW shell cache cleared — reload to re-cache.");
    };
    document.getElementById("dev-reset-ui").onclick = () => {
      ["colors", "radius", "density", "font_scale", "dev_layout", "hide_fab", "hide_sub", "hide_rev", "hide_nav_lbl"].forEach((k) => {
        try { localStorage.removeItem("ll_m_" + k); } catch {}
      });
      applyAppearancePrefs();
      toast("UI customization reset.");
      closeSheet(); render();
    };
    document.querySelectorAll("[data-dev-tbl]").forEach((b) => {
      b.onclick = () => openTableInspectorSheet(b.dataset.devTbl, b.dataset.devTbl);
    });
  }

  /* ---------------- Mobile Shopping List (Synced w/ Finance & Reminders) ---------------- */

  const M_SHOP_UNITS = new Set(["lb", "lbs", "oz", "g", "kg", "gal", "qt", "pt", "l", "ml", "pk", "pack", "bag", "box", "can", "btl", "bottle", "jar", "ct", "doz", "roll", "x"]);
  function mGuessAisle(name) {
    const low = String(name || "").toLowerCase();
    if (/apple|banana|orange|berry|grape|lemon|lime|avocado|lettuce|spinach|tomato|onion|garlic|potato|carrot|broccoli|pepper|cucumber/.test(low)) return "Produce";
    if (/milk|egg|butter|cheese|yogurt|cream/.test(low)) return "Dairy & Eggs";
    if (/chicken|beef|steak|pork|bacon|sausage|turkey|ham|salmon|tuna|shrimp|fish/.test(low)) return "Meat & Deli";
    if (/bread|bagel|bun|roll|tortilla|muffin/.test(low)) return "Bakery";
    if (/frozen|ice cream|pizza|fries|waffle/.test(low)) return "Frozen";
    if (/water|soda|coffee|tea|juice|gatorade|energy|celsius|cola/.test(low)) return "Drinks";
    if (/chip|cracker|cookie|pretzel|popcorn|granola|candy|chocolate|salsa/.test(low)) return "Snacks";
    if (/paper towel|toilet paper|soap|detergent|sponge|trash bag|foil|dish|cleaner|batter|bulb|wipes/.test(low)) return "Household";
    if (/shampoo|toothpaste|toothbrush|deodorant|lotion|razor|vitamin|medicine|ibuprofen/.test(low)) return "Personal Care";
    if (/rice|pasta|noodle|sauce|soup|bean|cereal|oat|flour|sugar|salt|oil|ketchup|mayo/.test(low)) return "Pantry";
    return "Other";
  }
  function mParseShopItem(raw) {
    const s = String(raw || "").trim();
    const m = /^(\d+(?:\.\d+)?)\s*x?\s+([a-zA-Z]+)\s+(.+)$/.exec(s);
    if (m && M_SHOP_UNITS.has(m[2].toLowerCase())) {
      return { name: m[3].trim(), quantity: Number(m[1]), unit: m[2].toLowerCase(), aisle: mGuessAisle(m[3]) };
    }
    const m2 = /^(\d+(?:\.\d+)?)\s*x?\s+(.+)$/.exec(s);
    if (m2) return { name: m2[2].trim(), quantity: Number(m2[1]), unit: "", aisle: mGuessAisle(m2[2]) };
    return { name: s, quantity: 1, unit: "", aisle: mGuessAisle(s) };
  }
  function ensureMobileShopList() {
    const lists = ensureTable("shopping_lists");
    if (lists.length) return lists;
    lists.push({ id: 1, name: "Groceries", icon: "🛒", store: "Walmart", color_hex: "#00c805", is_active: 1, sort_order: 0 });
    return lists;
  }
  function renderShoppingTab() {
    const simpleShop = isSimple() || readPref("shop_simple", "0") === "1";
    const lists = tbl("shopping_lists").length ? tbl("shopping_lists") : [{ id: 1, name: "Groceries", icon: "🛒", store: "Walmart" }];
    const active = lists.find((l) => Number(l.id) === Number(state.shopListId)) || lists[0];
    const items = tbl("shopping_items").filter((it) => Number(it.list_id) === Number(active.id));
    const openIts = items.filter((x) => !x.is_checked);
    const chkIts = items.filter((x) => x.is_checked);
    const estOpen = openIts.reduce((a, x) => a + Number(x.est_price || 0) * Math.max(1, Number(x.quantity || 1)), 0);
    const estChk = chkIts.reduce((a, x) => a + Number(x.est_price || 0) * Math.max(1, Number(x.quantity || 1)), 0);
    const byAisle = {};
    openIts.forEach((it) => { const a = it.aisle || "Other"; (byAisle[a] = byAisle[a] || []).push(it); });
    const rowHtml = (it) => {
      const qtyTxt = Number(it.quantity || 1) !== 1 || it.unit ? `${it.quantity}${it.unit ? " " + it.unit : "×"}` : "";
      const val = Number(it.est_price || 0) * Math.max(1, Number(it.quantity || 1));
      return `
        <div class="m-row">
          <input type="checkbox" class="m-row-check" data-ms-tog="${esc(it.id)}" ${it.is_checked ? "checked" : ""} />
          <div class="m-row-main" style="${it.is_checked ? "text-decoration:line-through;opacity:0.55" : ""}">
            <div class="m-row-title">${esc(it.name)}</div>
            ${!simpleShop && (qtyTxt || it.store) ? `<div class="m-row-sub">${[qtyTxt, it.store].filter(Boolean).map(esc).join(" • ")}</div>` : (qtyTxt ? `<div class="m-row-sub">${esc(qtyTxt)}</div>` : "")}
          </div>
          ${!simpleShop && val > 0 ? `<strong class="m-num" style="font-size:12.5px">${money(val)}</strong>` : ""}
          <button type="button" class="m-btn danger sm" style="min-height:28px;padding:2px 8px;font-size:11px" data-ms-del="${esc(it.id)}">✕</button>
        </div>`;
    };
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>${esc(active.icon || "🛒")} ${esc(active.name)}</span><span class="m-pill green">${openIts.length} open</span></div>
        ${!simpleShop ? `
        <div class="m-kpi-row">
          <div class="m-kpi"><div class="m-kpi-lbl">Est. Cart</div><div class="m-kpi-val">${money(estOpen)}</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Checked</div><div class="m-kpi-val m-pos">${money(estChk)}</div></div>
        </div>` : ""}
        <div class="m-chip-row">
          ${lists.map((l) => `<button type="button" class="m-chip ${Number(l.id) === Number(active.id) ? "active" : ""}" data-ms-list="${esc(l.id)}">${esc(l.icon || "🛒")} ${esc(l.name)}</button>`).join("")}
          <button type="button" class="m-chip" id="btn-ms-new-list">+ List</button>
        </div>
        <form id="m-shop-form" style="display:flex;gap:6px">
          <input class="m-input" id="m-shop-inp" placeholder='Add item (e.g. "2 gal Milk")…' required style="flex:1" />
          <button type="submit" class="m-btn primary sm">+</button>
        </form>
        ${!isSimple() ? `<label class="m-toggle-row" style="font-size:12px"><input type="checkbox" class="m-row-check" id="chk-ms-simple" ${simpleShop ? "checked" : ""} /><span>Simple checklist only (hide prices)</span></label>` : ""}
        ${chkIts.length ? `<div class="m-btn-row">${!simpleShop ? `<button type="button" class="m-btn primary sm" id="btn-ms-checkout">💳 Log → Expense</button>` : ""}<button type="button" class="m-btn sm" id="btn-ms-clear">Clear Checked</button></div>` : ""}
      </div>
      ${Object.keys(byAisle).sort().map((aisle) => `
        <div class="m-card">
          <div class="m-card-title"><span>${esc(aisle)}</span><span class="m-pill neutral">${byAisle[aisle].length}</span></div>
          ${byAisle[aisle].map(rowHtml).join("")}
        </div>
      `).join("") || `<div class="m-card" style="text-align:center"><div class="m-muted">List is empty — add items above!</div></div>`}
      ${chkIts.length ? `<div class="m-card"><div class="m-card-title"><span>Checked Off (${chkIts.length})</span></div>${chkIts.map(rowHtml).join("")}</div>` : ""}
    `;
  }

  function openMobileShopCheckoutSheet() {
    const lists = ensureMobileShopList();
    const active = lists.find((l) => Number(l.id) === Number(state.shopListId)) || lists[0];
    const items = tbl("shopping_items").filter((it) => Number(it.list_id) === Number(active.id) && it.is_checked);
    if (!items.length) return;
    const est = items.reduce((a, x) => a + Number(x.est_price || 0) * Math.max(1, Number(x.quantity || 1)), 0);
    const accs = tbl("accounts");
    openSheet(`
      <h3>💳 Log Checked → Expense</h3>
      <form id="ms-chk-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Total Amount ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="amount" required value="${est > 0 ? est.toFixed(2) : ""}" placeholder="0.00" /></div>
        <div class="m-field"><label>Store / Merchant</label><input class="m-input" name="merchant" value="${esc(active.store || active.name)}" required /></div>
        <div class="m-field"><label>Account</label><select class="m-select" name="account_id"><option value="">— No account —</option>${accs.map((a) => `<option value="${a.id}">${esc(a.name)} (${money(a.balance)})</option>`).join("")}</select></div>
        <label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="clear_checked" checked /><span>Clear checked items after logging</span></label>
        <div class="m-btn-row"><button type="button" class="m-btn" id="ms-chk-cancel">Cancel</button><button type="submit" class="m-btn primary">Log Expense</button></div>
      </form>
    `);
    document.getElementById("ms-chk-cancel").onclick = closeSheet;
    document.getElementById("ms-chk-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const amt = Math.round(Math.max(0, Number(f.amount.value || 0)) * 100) / 100;
      const accId = f.account_id.value ? Number(f.account_id.value) : null;
      const txArr = ensureTable("transactions");
      txArr.push({
        id: nextId(txArr), date: todayISO(), account_id: accId,
        description: `Shopping Trip: ${f.merchant.value.trim()}`,
        merchant: f.merchant.value.trim(), category: "Groceries",
        type: "expense", amount: amt, source: "mobile_shopping",
        notes: `Items: ${items.map((x) => x.name).slice(0, 8).join(", ")}`, is_demo: 0,
      });
      if (accId) adjustAccountBal(accId, "expense", amt);
      if (f.clear_checked.checked) {
        state.snapshot.tables.shopping_items = tbl("shopping_items").filter((it) => !(Number(it.list_id) === Number(active.id) && it.is_checked));
      }
      closeSheet();
      await commitLocalEdit(`Logged ${money(amt)} shopping expense 🛒`);
    };
  }

  function renderMoreTab() {
    const notes = tbl("notes").slice(0, 6);
    const stay = Boolean(state.auth && state.auth.stay_signed_in);
    const connBadge = state.connState === "online"
      ? `<span class="m-pill green">Online ${state.heartbeatMs ? state.heartbeatMs + "ms" : ""}</span>`
      : state.connState === "offline"
      ? `<span class="m-pill amber">No Internet</span>`
      : state.connState === "server_down"
      ? `<span class="m-pill red">Server Down</span>`
      : `<span class="m-pill neutral">Checking</span>`;
    const usageMb = state.storageInfo && state.storageInfo.usage ? (state.storageInfo.usage / 1048576).toFixed(2) + " MB" : "—";
    const srvUrl = `${window.location.origin}/sync/v1/health`;
    return `
      <div class="m-card">
        <div class="m-card-title"><span>🚀 Setup, Sample Data &amp; Start Fresh</span>${Starter && Starter.hasSampleData(state.snapshot) ? `<span class="m-pill amber">Sample Active</span>` : ""}</div>
        <div class="m-row-sub">Use LifeLedger completely standalone on your phone — load demo data to explore or start fresh with presets anytime.</div>
        <div class="m-grid-2">
          <button type="button" class="m-btn sm" id="btn-more-wizard">🚀 Start Fresh</button>
          <button type="button" class="m-btn sm" id="btn-more-sample">🧪 Load Sample</button>
        </div>
        ${Starter && Starter.hasSampleData(state.snapshot) ? `<button type="button" class="m-btn danger sm" id="btn-more-clear-sample">🗑 Remove Sample Data</button>` : ""}
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>📊 Analytics &amp; Storage Usage</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-open-analytics">Open →</button></div>
        <div class="m-row-sub">Cash flow charts, spending breakdown, running/disc golf trends, habit adherence, plus live phone &amp; server storage quota usage.</div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>🗂 Full Data Explorer</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-open-all-data">Open All →</button></div>
        <div class="m-row-sub">Browse every synced LifeLedger category with live KPIs (401k, Investing, School, Vehicles, Paystubs, Spark, Planner, Health, Disc Golf, Vault metadata &amp; more).</div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>🎨 App Focus &amp; Data Mode</span></div>
        <div class="m-mode-bar">
          ${MODE_LIST.map((m) => `<button type="button" class="${state.mode === m ? "active" : ""}" data-more-mode="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join("")}
        </div>
        <div class="m-focus-grid">
          ${Object.entries(FOCUS_PRESETS).map(([k, p]) => `
            <button type="button" class="m-focus-card ${state.focus === k ? "active" : ""}" data-more-focus="${k}">
              <strong>${p.icon} ${esc(p.label)}</strong>
              <span>${esc(p.desc)}</span>
            </button>
          `).join("")}
        </div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>🔄 Sync &amp; Encryption</span><span class="m-pill green">v${PWA_VERSION}</span></div>
        <div class="m-row-sub">Signed in as <strong>${esc((state.auth && state.auth.username) || "")}</strong> • r${state.localRev}${state.dirty ? " (unsynced)" : ""} • ${esc(state.syncMsg || "Zero-knowledge")}</div>
        <div class="m-btn-row"><button type="button" class="m-btn primary sm" id="btn-more-sync">↻ Sync Now</button><button type="button" class="m-btn sm" id="btn-more-pull">⬇ Force Pull</button></div>
        <label class="m-toggle-row"><input type="checkbox" id="chk-stay-signed-in" ${stay ? "checked" : ""} /><span>Stay signed in (non-extractable key in IndexedDB)</span></label>
        <div class="m-btn-row"><button type="button" class="m-btn sm" id="btn-more-export">⬇ Export JSON</button><button type="button" class="m-btn sm" id="btn-more-check-upd">✨ Check Update</button></div>
        <div class="m-btn-row"><button type="button" class="m-btn sm" id="btn-more-lock">🔒 Lock</button><button type="button" class="m-btn danger sm" id="btn-more-forget">Forget Device</button></div>
      </div>

      ${state.devices.length ? `<div class="m-card"><div class="m-card-title"><span>📱 Devices</span></div>${state.devices.filter((d) => d.is_active).map((d) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(d.device_name || "Device")} ${d.is_current ? `<span class="m-pill green">This phone</span>` : ""}</div><div class="m-row-sub">${esc((d.last_seen_at || "").slice(0, 16).replace("T", " "))}</div></div>${!d.is_current ? `<button type="button" class="m-btn danger sm" data-revoke-dev="${esc(d.id)}">Revoke</button>` : ""}</div>`).join("")}</div>` : ""}

      <div class="m-card">
        <div class="m-card-title"><span>✎ Notes</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" id="btn-note-add">+ Note</button></div>
        ${notes.length ? notes.map((n) => `<div class="m-row" data-m-note-edit="${esc(n.id)}" style="cursor:pointer"><div class="m-row-main"><div class="m-row-title">${esc(n.title || "Note")}</div><div class="m-row-sub">${esc((n.content || "").slice(0, 70))}</div></div></div>`).join("") : `<div class="m-muted" style="font-size:13px">No notes yet.</div>`}
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>⇪ Import Data (Local / Encrypted)</span><span class="m-pill green">Phase 3</span></div>
        <div class="m-row-sub">Pick files directly from iPhone Files — parsed locally, never uploaded in plaintext.</div>
        <div class="m-grid-2">
          <button type="button" class="m-btn sm" data-open-imp="bank">🏦 Bank / BHFCU</button>
          <button type="button" class="m-btn sm" data-open-imp="udisc">🥏 UDisc CSV</button>
          <button type="button" class="m-btn sm" data-open-imp="stride">🚗 Stride / Spark</button>
          <button type="button" class="m-btn sm" data-open-imp="gps">🏃 GPX / TCX</button>
        </div>
        <button type="button" class="m-btn sm" data-open-imp="json">📦 Restore / Merge JSON Backup</button>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>🔐 Safe &amp; Vault / Passwords</span><span class="m-pill neutral">Separate Key</span></div>
        <div class="m-row-sub">Quick encrypted lookup using your Vault passphrase (RAM-only, auto-locks).</div>
        <div class="m-grid-2">
          <button type="button" class="m-btn primary sm" data-open-vault="password">🔑 Passwords</button>
          <button type="button" class="m-btn sm" data-open-vault="safe">🗄 Safe Items</button>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>🎨 Themes &amp; Custom Theme Editor</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" id="btn-reset-colors">Reset</button></div>
        <div class="m-theme-grid">
          ${THEMES.map(([k, lbl, color]) => `
            <button type="button" class="m-theme-chip ${state.theme === k ? "active" : ""}" data-more-theme="${k}">
              <span class="m-theme-dot" style="background:${color}"></span>
              <span>${esc(lbl)}</span>
            </button>
          `).join("")}
        </div>
        <div class="m-an-subhdr">Full 10-Color Custom Palette</div>
        <div class="m-color-grid">
          ${CUSTOM_COLOR_KEYS.map(([k, lbl, , defHex]) => {
            const cur = (readJsonPref("colors", {}) || {})[k] || defHex;
            return `<label class="m-color-row"><span>${esc(lbl)}</span><input type="color" data-custom-color="${k}" value="${esc(cur)}" /></label>`;
          }).join("")}
        </div>
        <div class="m-btn-row">
          <input class="m-input" id="m-save-theme-name" placeholder="Name custom theme…" style="min-height:36px;font-size:13px" />
          <button type="button" class="m-btn primary sm" id="btn-m-save-theme">Save</button>
        </div>
        <div class="m-saved-list">
          ${(readJsonPref("saved_themes", []) || []).map((t, i) => `<span class="m-saved-chip"><button type="button" style="background:none;border:none;color:var(--text);font-weight:700;cursor:pointer" data-m-load-th="${i}">🎨 ${esc(t.name)}</button><button type="button" style="background:none;border:none;color:var(--text-muted);cursor:pointer" data-m-del-th="${i}">×</button></span>`).join("")}
        </div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>🧩 App Layout &amp; Custom Layout Editor</span><span class="m-pill green">v3.5</span></div>
        <div class="m-focus-grid">
          ${APP_LAYOUTS.map(([k, lbl, sub]) => `
            <button type="button" class="m-focus-card ${readPref("app_layout", "bottom_bar") === k ? "active" : ""}" data-app-layout="${k}">
              <strong>${esc(lbl)}</strong>
              <span>${esc(sub)}</span>
            </button>
          `).join("")}
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Card Gap: <strong id="m-lbl-gap">${esc(readPref("card_gap", "12"))}px</strong></label><input type="range" min="4" max="28" step="2" id="m-rng-gap" value="${esc(readPref("card_gap", "12"))}" /></div>
          <div class="m-field"><label>Card Pad: <strong id="m-lbl-pad">${esc(readPref("card_pad", "14"))}px</strong></label><input type="range" min="6" max="28" step="2" id="m-rng-pad" value="${esc(readPref("card_pad", "14"))}" /></div>
        </div>
        <div class="m-btn-row">
          <input class="m-input" id="m-save-ly-name" placeholder="Name custom layout…" style="min-height:36px;font-size:13px" />
          <button type="button" class="m-btn primary sm" id="btn-m-save-ly">Save</button>
        </div>
        <div class="m-saved-list">
          ${(readJsonPref("saved_layouts", []) || []).map((l, i) => `<span class="m-saved-chip"><button type="button" style="background:none;border:none;color:var(--text);font-weight:700;cursor:pointer" data-m-load-ly="${i}">🧩 ${esc(l.name)}</button><button type="button" style="background:none;border:none;color:var(--text-muted);cursor:pointer" data-m-del-ly="${i}">×</button></span>`).join("")}
        </div>
        <div class="m-field"><label>Card Corner Radius</label>
          <div class="m-seg-row">
            ${[["6", "Sharp"], ["12", "Soft"], ["16", "Round"], ["24", "Pill"]].map(([v, lbl]) => `<button type="button" class="${readPref("radius", "16") === v ? "active" : ""}" data-pref-radius="${v}">${lbl}</button>`).join("")}
          </div>
        </div>
        <div class="m-field"><label>Layout Density</label>
          <div class="m-seg-row">
            ${[["cozy", "Cozy"], ["standard", "Normal"], ["compact", "Compact"], ["ultra", "Ultra"]].map(([v, lbl]) => `<button type="button" class="${readPref("density", "standard") === v ? "active" : ""}" data-pref-density="${v}">${lbl}</button>`).join("")}
          </div>
        </div>
        <div class="m-field"><label>Text Size</label>
          <div class="m-seg-row">
            ${[["90", "90%"], ["100", "100%"], ["110", "110%"], ["120", "120%"]].map(([v, lbl]) => `<button type="button" class="${readPref("font_scale", "100") === v ? "active" : ""}" data-pref-scale="${v}">${lbl}</button>`).join("")}
          </div>
        </div>
        <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_fab" ${readPref("hide_fab", "0") === "1" ? "checked" : ""} /><span>Hide floating + Quick Add button</span></label>
        <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_sub" ${readPref("hide_sub", "0") === "1" ? "checked" : ""} /><span>Hide header subtitle line</span></label>
        <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_rev" ${readPref("hide_rev", "0") === "1" ? "checked" : ""} /><span>Hide sync revision pill in header</span></label>
        <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_nav_lbl" ${readPref("hide_nav_lbl", "0") === "1" ? "checked" : ""} /><span>Icon-only bottom navigation bar</span></label>
        <div class="m-an-subhdr" style="margin-top:6px">✨ Limitless Studio (v3.4)</div>
        <div class="m-seg-row">
          ${[["accessible", "Simple+"], ["minimal", "Minimal"], ["balanced", "Default"], ["power", "Max Data"]].map(([k, lbl]) => `<button type="button" data-m-clutter="${k}">${lbl}</button>`).join("")}
        </div>
        <div class="m-field"><label>Font Family</label>
          <div class="m-seg-row">
            ${[["system", "Sans"], ["rounded", "Round"], ["serif", "Serif"], ["mono", "Mono"]].map(([v, lbl]) => `<button type="button" class="${readPref("font_family", "system") === v ? "active" : ""}" data-pref-font="${v}">${lbl}</button>`).join("")}
          </div>
        </div>
        <div class="m-field"><label>Background Gradient / Image URL</label>
          <input class="m-input" id="m-bg-image" value="${esc(readPref("bg_image", ""))}" placeholder="e.g. linear-gradient(#0b1e13, #070a0f)" />
        </div>
        <div class="m-field"><label>Custom CSS Override</label>
          <textarea class="m-textarea" id="m-custom-css" style="font-family:ui-monospace,monospace;font-size:12px;min-height:66px" placeholder="/* .m-card { border-width: 1px; } */">${esc(readPref("custom_css", ""))}</textarea>
        </div>
        <div class="m-btn-row">
          <button type="button" class="m-btn primary sm" id="btn-m-save-studio">Save Studio</button>
          <button type="button" class="m-btn sm" id="btn-m-exp-theme">⬇ Export</button>
          <label class="m-btn sm" style="cursor:pointer;margin:0">⬆ Import<input type="file" id="inp-m-imp-theme" accept=".json,application/json" style="display:none" /></label>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>🧬 Face ID / Touch ID Lock</span>${hasBioEnabled() ? `<span class="m-pill green">Active</span>` : `<span class="m-pill neutral">Off</span>`}</div>
        <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="chk-bio-lock" ${hasBioEnabled() ? "checked" : ""} /><span>Enable Face ID / Touch ID protection</span></label>
        ${hasBioEnabled() ? `
          <div class="m-an-subhdr" style="margin-top:4px">Choose What Requires Biometrics</div>
          ${BIO_SCOPES.map(([k, lbl]) => `
            <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-bio-scope="${k}" ${getBioScopes()[k] ? "checked" : ""} /><span>${esc(lbl)}</span></label>
          `).join("")}
          <div class="m-field" style="margin-top:4px"><label>Re-lock Timeout</label>
            <div class="m-seg-row">
              ${[["0", "Always"], ["60", "1 min"], ["300", "5 min"], ["900", "15 min"]].map(([v, lbl]) => `<button type="button" class="${String(getBioTimeoutSecs()) === v ? "active" : ""}" data-bio-ttl="${v}">${lbl}</button>`).join("")}
            </div>
          </div>
        ` : ""}
        <div class="m-row-sub" style="font-size:11.5px">Protect the entire app OR only selected features. Uses WebAuthn platform biometrics on iPhone Safari/PWA.</div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>📡 Offline, Queue &amp; Server Health</span>${connBadge}</div>
        <div class="m-row-sub">App Shell Cache: <strong>${state.offlineCacheReady ? "Ready ✓" : "Caching…"}</strong> • Local Storage: <strong>${esc(usageMb)}</strong></div>
        <div class="m-row-sub">Last Heartbeat: <strong>${state.lastHeartbeatAt ? esc(state.lastHeartbeatAt.slice(11, 19) + " UTC") : "—"}</strong>${state.connErr ? ` • ${esc(state.connErr)}` : ""}</div>
        <div class="m-row-sub">Pending Queue: <strong>${state.pendingQueue.length}</strong> unsynced edit(s)</div>
        ${state.pendingQueue.length ? `<div style="display:flex;flex-direction:column;gap:4px">${state.pendingQueue.slice(-4).map((q) => `<div class="m-row-sub">• ${esc(q.label)} (${esc((q.at || "").slice(11, 19))})</div>`).join("")}</div>` : ""}
        <div class="m-btn-row">
          <button type="button" class="m-btn sm" id="btn-more-heartbeat">↻ Test Server</button>
          <button type="button" class="m-btn primary sm" id="btn-more-retry-q">${state.dirty ? "↑ Push Queue" : "↻ Sync Now"}</button>
        </div>
        <div style="font-size:11.5px;border-top:1px solid var(--border-subtle);padding-top:8px" class="m-muted">
          <strong>Get Alerts When Your Server Is Down (Optional):</strong> Add free monitoring in <strong>UptimeRobot</strong>, <strong>Freshping</strong>, or <strong>Healthchecks.io</strong> pointing to <code>${esc(srvUrl)}</code> (keyword: <code>"ok": true</code>) to receive iPhone push alerts even when LifeLedger is closed.
        </div>
      </div>

      <div class="m-card">
        <div class="m-card-title"><span>🛠 Developer Mode</span><span class="m-pill amber">Advanced</span></div>
        <div class="m-row-sub">Experimental layout overrides (Bento, 2-Column, Dense Data, Terminal Mono), raw snapshot table inspector, and offline/server-down simulators.</div>
        <button type="button" class="m-btn sm" id="btn-open-dev-mode">${state.devUnlocked ? "Open Developer Tools →" : "⚠ Enter Developer Mode"}</button>
      </div>

      <div class="m-card" style="font-size:12px">
        <div class="m-sec"><strong>IMAP Mail:</strong> PC/Linux app only (zero-storage live RAM client).</div>
      </div>
    `;
  }

  function openAddAccountSheet() {
    openSheet(`
      <h3>+ Add Account</h3>
      <form id="m-acc-form" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Account Name</label><input class="m-input" name="name" required placeholder="e.g. Main Checking" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Type</label>
            <select class="m-select" name="type">
              <option value="checking">Checking</option>
              <option value="savings">Savings</option>
              <option value="cash">Cash</option>
              <option value="credit_card">Credit Card</option>
              <option value="roth_ira">Roth IRA</option>
              <option value="brokerage">Brokerage</option>
              <option value="401k">401(k)</option>
              <option value="loan">Loan / Debt</option>
            </select>
          </div>
          <div class="m-field"><label>Starting Balance</label><input class="m-input" type="number" step="0.01" name="balance" value="0" /></div>
        </div>
        <div class="m-btn-row"><button type="button" class="m-btn" id="m-acc-cancel">Cancel</button><button type="submit" class="m-btn primary">Save Account</button></div>
      </form>
    `);
    document.getElementById("m-acc-cancel").onclick = closeSheet;
    document.getElementById("m-acc-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("accounts");
      arr.push({ id: nextId(arr), name: f.name.value.trim(), type: f.type.value, balance: Math.round(Number(f.balance.value || 0) * 100) / 100, is_demo: 0 });
      closeSheet();
      await commitLocalEdit("Account added 🏦");
    };
  }

  function openAddGoalSheet() {
    openSheet(`
      <h3>+ Add Savings Goal</h3>
      <form id="m-goal-form" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Goal Name</label><input class="m-input" name="name" required placeholder="e.g. Emergency Fund" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Target ($)</label><input class="m-input" type="number" step="0.01" min="0" name="target_amount" required placeholder="1000" /></div>
          <div class="m-field"><label>Saved So Far ($)</label><input class="m-input" type="number" step="0.01" min="0" name="current_amount" value="0" /></div>
        </div>
        <div class="m-field"><label>Target Date (optional)</label><input class="m-input" type="date" name="target_date" /></div>
        <div class="m-btn-row"><button type="button" class="m-btn" id="m-goal-cancel">Cancel</button><button type="submit" class="m-btn primary">Save Goal</button></div>
      </form>
    `);
    document.getElementById("m-goal-cancel").onclick = closeSheet;
    document.getElementById("m-goal-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("goals");
      arr.push({ id: nextId(arr), name: f.name.value.trim(), icon: "◎", target_amount: Math.max(0, Number(f.target_amount.value || 0)), current_amount: Math.max(0, Number(f.current_amount.value || 0)), target_date: f.target_date.value || "", is_demo: 0 });
      closeSheet();
      await commitLocalEdit("Goal created ◎");
    };
  }

  function openAddSubSheet() {
    openSheet(`
      <h3>+ Add Subscription / Bill</h3>
      <form id="m-sub-form" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Name</label><input class="m-input" name="name" required placeholder="e.g. Spotify, Internet" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Amount ($)</label><input class="m-input" type="number" step="0.01" min="0" name="amount" required placeholder="14.99" /></div>
          <div class="m-field"><label>Cycle</label>
            <select class="m-select" name="frequency">
              <option value="monthly">Monthly</option>
              <option value="weekly">Weekly</option>
              <option value="biweekly">Biweekly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Yearly</option>
            </select>
          </div>
        </div>
        <div class="m-field"><label>Next Due Date</label><input class="m-input" type="date" name="next_due_date" value="${todayISO()}" /></div>
        <div class="m-btn-row"><button type="button" class="m-btn" id="m-sub-cancel">Cancel</button><button type="submit" class="m-btn primary">Save Sub</button></div>
      </form>
    `);
    document.getElementById("m-sub-cancel").onclick = closeSheet;
    document.getElementById("m-sub-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("subscriptions");
      const freq = f.frequency.value;
      arr.push({ id: nextId(arr), name: f.name.value.trim(), amount: Math.max(0, Number(f.amount.value || 0)), frequency: freq, billing_cycle: freq, next_due_date: f.next_due_date.value || todayISO(), status: "active", active: 1, is_demo: 0 });
      closeSheet();
      await commitLocalEdit("Subscription added ↻");
    };
  }

  function renderAnalyticsTab() {
    if (!Analytics) return `<div class="m-card"><div class="m-muted">Analytics module missing — reload app.</div></div>`;
    return Analytics.render({
      snapshot: state.snapshot,
      localRev: state.localRev,
      dirty: state.dirty,
      pendingQueue: state.pendingQueue,
      connState: state.connState,
      heartbeatMs: state.heartbeatMs,
      offlineCacheReady: state.offlineCacheReady,
      storageInfo: state.storageInfo,
      meUsage: state.meUsage,
      cacheStats: state.cacheStats,
      hasSample: Boolean(Starter && Starter.hasSampleData(state.snapshot)),
      esc,
      money,
      fmtPace,
      computeNetSummary,
      computeFinanceStats30d,
    });
  }

  function renderNav() {
    const preset = FOCUS_PRESETS[state.focus] || FOCUS_PRESETS.all;
    const cols = preset.tabs.length;
    return `
      <nav class="m-nav">
        <div class="m-nav-inner" style="grid-template-columns:repeat(${cols},1fr)">
          ${preset.tabs.map(([k, ico, lbl]) => `<button type="button" class="m-nav-btn ${state.tab === k ? "active" : ""}" data-m-tab="${k}"><span class="ico">${ico}</span><span>${lbl}</span></button>`).join("")}
        </div>
      </nav>
    `;
  }

  function render() {
    const root = document.getElementById("app");
    if (!root) return;
    if (state.screen === "auth") { root.innerHTML = renderAuthScreen(); bindAuthEvents(); return; }
    if (state.screen === "unlock") { root.innerHTML = renderUnlockScreen(); bindUnlockEvents(); return; }
    if (state.screen === "bio") {
      root.innerHTML = renderBioLockScreen();
      document.getElementById("btn-bio-unlock").onclick = async () => {
        const ok = await verifyBiometricLock();
        if (ok) { state.bioUnlocked = true; state.bioErr = ""; state.screen = "app"; render(); }
        else { state.bioErr = "Verification failed or cancelled — try again or use your passphrase."; render(); }
      };
      document.getElementById("btn-bio-fallback").onclick = async () => {
        Crypto.lock(); state.snapshot = null; await fetchKeystore().catch(() => {}); state.screen = "unlock"; render();
      };
      return;
    }
    if (state.screen === "app") {
      ensureValidTab();
      const t = state.tab;
      const body = t === "money" ? renderMoneyTab()
        : t === "data" ? renderAllDataTab()
        : t === "analytics" ? renderAnalyticsTab()
        : t === "shopping" ? renderShoppingTab()
        : t === "bills" ? renderBillsTab()
        : t === "goals" ? renderGoalsTab()
        : t === "tasks" ? renderTasksTab()
        : t === "health" ? `${renderRoutinesTab()}${renderMedsTab()}${renderWellnessTab()}`
        : t === "routines" ? renderRoutinesTab()
        : t === "meds" ? renderMedsTab()
        : t === "wellness" ? renderWellnessTab()
        : t.startsWith("dg_") ? renderDiscGolfTab(t)
        : t.startsWith("run_") ? renderRunningTab(t)
        : t === "more" ? renderMoreTab()
        : renderTodayTab();
      root.innerHTML = `${renderHeader()}<main class="m-main">${body}</main><button type="button" class="m-fab" id="btn-m-fab" aria-label="Quick Add">+</button>${renderNav()}`;
      bindAppEvents();
    }
  }

  /* ---------------- Event Binding ---------------- */

  function bindAuthEvents() {
    document.getElementById("au-tab-login").onclick = () => { state.authMode = "login"; state.authErr = ""; state.authMsg = ""; render(); };
    document.getElementById("au-tab-reg").onclick = () => { state.authMode = "register"; state.authErr = ""; state.authMsg = ""; render(); };
    document.getElementById("m-auth-form").onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById("m-auth-submit");
      btn.disabled = true;
      state.authErr = ""; state.authMsg = "";
      try {
        const username = e.target.username.value.trim();
        const password = e.target.password.value;
        if (state.authMode === "register") {
          const res = await api("/sync/v1/auth/register", { method: "POST", noAuth: true, body: JSON.stringify({ username, password }) });
          state.authMode = "login";
          state.authMsg = res.message || "Request sent! Waiting for admin approval.";
          render();
          return;
        }
        const devId = (state.auth && state.auth.device_id) || randomDeviceId();
        const res = await api("/sync/v1/auth/login", { method: "POST", noAuth: true, body: JSON.stringify({ username, password, device_id: devId, device_name: detectDeviceName() }) });
        state.auth = { server_url: window.location.origin, token: res.token, session_id: res.session_id, user_id: res.user.user_id, username: res.user.username, role: res.user.role, device_id: res.device_id, device_name: res.device_name, stay_signed_in: true, last_rev: 0, last_sync_at: "" };
        await Store.setAuth(state.auth);
        await Store.requestPersistentStorage();
        await fetchKeystore();
        state.unlockErr = "";
        state.screen = "unlock";
        render();
      } catch (err) { state.authErr = err.message; render(); }
    };
  }

  function bindUnlockEvents() {
    const doneBtn = document.getElementById("btn-rec-done");
    if (doneBtn) {
      doneBtn.onclick = async () => { state.newRecoveryKey = ""; state.screen = "app"; render(); await pullLatestFromServer({ silent: true }); fetchDevices(); };
      return;
    }
    const tp = document.getElementById("uk-tab-pass");
    const tr = document.getElementById("uk-tab-rec");
    if (tp) tp.onclick = () => { state.unlockMode = "pass"; state.unlockErr = ""; render(); };
    if (tr) tr.onclick = () => { state.unlockMode = "recover"; state.unlockErr = ""; render(); };
    document.getElementById("m-unlock-signout").onclick = async () => {
      try { await api("/sync/v1/auth/logout", { method: "POST", body: "{}" }); } catch {}
      Crypto.lock(); await Store.wipeAll(); state.auth = null; state.snapshot = null; state.screen = "auth"; render();
    };
    document.getElementById("m-unlock-form").onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById("m-unlock-btn");
      btn.disabled = true; btn.textContent = "Decrypting…";
      state.unlockErr = "";
      const stay = Boolean(e.target.stay_signed_in && e.target.stay_signed_in.checked);
      const pass = e.target.passphrase.value;
      try {
        if (!state.keystoreExists) {
          const created = await Crypto.createKeystore(pass, state.auth.user_id);
          await api("/sync/v1/keystore", { method: "PUT", body: JSON.stringify(created.keystore) });
          state.keystoreExists = true; state.keystore = created.keystore; state.newRecoveryKey = created.recoveryKey;
        } else if (state.unlockMode === "recover") {
          const rewrapped = await Crypto.recoverAndRewrap(e.target.recovery_key.value, pass, state.keystore, state.auth.user_id);
          await api("/sync/v1/keystore", { method: "PUT", body: JSON.stringify(rewrapped) });
          state.keystore = rewrapped;
        } else {
          await Crypto.unlockWithPassphrase(pass, state.keystore, state.auth.user_id);
        }
        state.auth.stay_signed_in = stay;
        await Store.setAuth(state.auth);
        if (stay) { await Store.setDeviceKey(Crypto.getRuntimeKey()); await Store.requestPersistentStorage(); }
        else await Store.clearDeviceKey();
        if (state.newRecoveryKey) { render(); return; }
        await loadEncryptedLocalSnapshot();
        state.screen = "app"; render();
        await pullLatestFromServer({ silent: true }); fetchDevices();
      } catch (err) { state.unlockErr = err.message; render(); }
    };
  }

  function bindAppEvents() {
    document.querySelectorAll("[data-m-tab]").forEach((b) => {
      b.onclick = () => {
        const nextTab = b.dataset.mTab;
        const go = () => { state.tab = nextTab; render(); if (state.tab === "more") fetchDevices().then(render); };
        if (nextTab === "money" || nextTab === "bills" || nextTab === "goals") {
          requireBioScope("money", "Money & Bills", go);
        } else {
          go();
        }
      };
    });
    const modeChip = document.getElementById("btn-mode-chip");
    if (modeChip) modeChip.onclick = openModeFocusSheet;
    const fab = document.getElementById("btn-m-fab");
    if (fab) fab.onclick = openQuickAddPicker;
    const topSync = document.getElementById("btn-top-sync");
    if (topSync) topSync.onclick = syncNow;
    const bannerRetry = document.getElementById("btn-banner-retry");
    if (bannerRetry) bannerRetry.onclick = async () => { await fetchHealth(); if (state.connState === "online") await syncNow(); render(); };
    const openAllData = document.getElementById("btn-open-all-data");
    if (openAllData) openAllData.onclick = () => { state.tab = "data"; render(); };
    const goAnalytics = () => requireBioScope("analytics", "Analytics & Storage", () => { state.tab = "analytics"; render(); loadAnalyticsUsage(); });
    ["btn-open-analytics", "btn-all-open-analytics", "btn-today-analytics"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.onclick = goAnalytics;
    });
    const anRef = document.getElementById("btn-an-refresh");
    if (anRef) anRef.onclick = async () => { await fetchHealth(); await loadAnalyticsUsage(); toast("Stats refreshed ✓"); };
    const anExp = document.getElementById("btn-an-export");
    if (anExp) anExp.onclick = () => requireBioScope("exports", "JSON Export", exportDecryptedBackup);
    const anClr = document.getElementById("btn-an-clear-sample");
    if (anClr) anClr.onclick = async () => {
      if (!Starter || !confirm("Remove all sample demo items? Your own real items will stay untouched.")) return;
      const cnt = Starter.clearSampleData(state.snapshot);
      await commitLocalEdit(`Removed ${cnt} sample item(s) ✓`);
    };
    const mAddAcc = document.getElementById("btn-money-add-acc");
    if (mAddAcc) mAddAcc.onclick = openAddAccountSheet;
    const mAddGoal = document.getElementById("btn-goal-add");
    if (mAddGoal) mAddGoal.onclick = openAddGoalSheet;
    const mAddSub = document.getElementById("btn-sub-add");
    if (mAddSub) mAddSub.onclick = openAddSubSheet;
    // Mobile Shopping List bindings
    document.querySelectorAll("[data-ms-list]").forEach((b) => {
      b.onclick = () => { state.shopListId = Number(b.dataset.msList); render(); };
    });
    const msNewList = document.getElementById("btn-ms-new-list");
    if (msNewList) msNewList.onclick = () => {
      openSheet(`
        <h3>+ New Shopping List</h3>
        <form id="ms-nl-form" style="display:flex;flex-direction:column;gap:10px">
          <div class="m-field"><label>List Name</label><input class="m-input" name="name" required placeholder="e.g. Costco, Target" /></div>
          <div class="m-field"><label>Default Store</label><input class="m-input" name="store" placeholder="Optional" /></div>
          <div class="m-btn-row"><button type="button" class="m-btn" id="ms-nl-cancel">Cancel</button><button type="submit" class="m-btn primary">Create</button></div>
        </form>
      `);
      document.getElementById("ms-nl-cancel").onclick = closeSheet;
      document.getElementById("ms-nl-form").onsubmit = async (e) => {
        e.preventDefault();
        const arr = ensureMobileShopList();
        const nid = nextId(arr);
        arr.push({ id: nid, name: e.target.name.value.trim(), icon: "🛒", store: e.target.store.value.trim(), color_hex: "#00c805", is_active: 1, sort_order: arr.length });
        state.shopListId = nid;
        closeSheet();
        await commitLocalEdit("Shopping list created 🛒");
      };
    };
    const msForm = document.getElementById("m-shop-form");
    if (msForm) msForm.onsubmit = async (e) => {
      e.preventDefault();
      const inp = document.getElementById("m-shop-inp");
      const raw = (inp.value || "").trim();
      if (!raw) return;
      const lists = ensureMobileShopList();
      const active = lists.find((l) => Number(l.id) === Number(state.shopListId)) || lists[0];
      state.shopListId = active.id;
      const p = mParseShopItem(raw);
      const arr = ensureTable("shopping_items");
      arr.push({ id: nextId(arr), list_id: active.id, name: p.name, quantity: p.quantity, unit: p.unit, aisle: p.aisle, store: active.store || "", est_price: 0, priority: "normal", is_checked: 0, notes: "" });
      inp.value = "";
      await commitLocalEdit(`Added ${p.name} 🛒`);
    };
    document.querySelectorAll("[data-ms-tog]").forEach((cb) => {
      cb.onchange = async () => {
        const it = tbl("shopping_items").find((x) => String(x.id) === cb.dataset.msTog);
        if (!it) return;
        it.is_checked = cb.checked ? 1 : 0;
        it.checked_at = cb.checked ? new Date().toISOString() : "";
        await commitLocalEdit(cb.checked ? "Checked off ✓" : "Unchecked");
      };
    });
    document.querySelectorAll("[data-ms-del]").forEach((b) => {
      b.onclick = async () => {
        state.snapshot.tables.shopping_items = tbl("shopping_items").filter((x) => String(x.id) !== b.dataset.msDel);
        await commitLocalEdit("Item removed");
      };
    });
    const msClr = document.getElementById("btn-ms-clear");
    if (msClr) msClr.onclick = async () => {
      const lists = ensureMobileShopList();
      const active = lists.find((l) => Number(l.id) === Number(state.shopListId)) || lists[0];
      state.snapshot.tables.shopping_items = tbl("shopping_items").filter((x) => !(Number(x.list_id) === Number(active.id) && x.is_checked));
      await commitLocalEdit("Cleared checked items");
    };
    const msChk = document.getElementById("btn-ms-checkout");
    if (msChk) msChk.onclick = openMobileShopCheckoutSheet;
    const dataSearch = document.getElementById("m-data-search");
    if (dataSearch) dataSearch.oninput = () => {
      state.dataSearch = dataSearch.value;
      const pos = dataSearch.selectionStart || dataSearch.value.length;
      render();
      const next = document.getElementById("m-data-search");
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
    };
    document.querySelectorAll("[data-open-tbl]").forEach((b) => {
      b.onclick = () => openTableInspectorSheet(b.dataset.openTbl, b.dataset.openTblLbl);
    });
    const moreHb = document.getElementById("btn-more-heartbeat");
    if (moreHb) moreHb.onclick = async () => {
      const ok = await fetchHealth();
      await checkOfflineReadiness();
      toast(ok ? `Server online (${state.heartbeatMs} ms)` : (state.connState === "offline" ? "No internet connection" : `Server unreachable: ${state.connErr}`), !ok);
      render();
    };
    const moreRq = document.getElementById("btn-more-retry-q");
    if (moreRq) moreRq.onclick = async () => { await fetchHealth(); await syncNow(); await checkOfflineReadiness(); render(); };
    const emptySync = document.getElementById("btn-empty-sync");
    if (emptySync) emptySync.onclick = () => pullLatestFromServer({ force: true });
    const emptyWiz = document.getElementById("btn-empty-wizard");
    if (emptyWiz) emptyWiz.onclick = openFirstRunWizard;
    const emptySample = document.getElementById("btn-empty-sample");
    if (emptySample) emptySample.onclick = async () => {
      if (!Starter) return;
      state.snapshot = Starter.buildSampleSnapshot((state.auth && state.auth.username) || "Demo User");
      await commitLocalEdit("Loaded sample data! 🧪");
    };
    const moreWiz = document.getElementById("btn-more-wizard");
    if (moreWiz) moreWiz.onclick = openFirstRunWizard;
    const moreSample = document.getElementById("btn-more-sample");
    if (moreSample) moreSample.onclick = async () => {
      if (!Starter) return;
      if (state.snapshot && !confirm("Replace current data with fresh sample data? (Export a backup first if needed.)")) return;
      state.snapshot = Starter.buildSampleSnapshot((state.auth && state.auth.username) || "Demo User");
      await commitLocalEdit("Sample data loaded! 🧪");
    };
    const moreClearSample = document.getElementById("btn-more-clear-sample");
    if (moreClearSample) moreClearSample.onclick = async () => {
      if (!Starter || !confirm("Remove all sample demo items? Your own real items will stay untouched.")) return;
      const cnt = Starter.clearSampleData(state.snapshot);
      await commitLocalEdit(`Removed ${cnt} sample item(s) ✓`);
    };
    const msSimpleChk = document.getElementById("chk-ms-simple");
    if (msSimpleChk) msSimpleChk.onchange = () => {
      savePref("shop_simple", msSimpleChk.checked ? "1" : "0");
      render();
    };
    const confBtn = document.getElementById("btn-open-conflict");
    if (confBtn) confBtn.onclick = () => showConflictSheet(state.conflictRemoteRev);
    const updBanner = document.getElementById("btn-apply-pwa-upd");
    if (updBanner) updBanner.onclick = () => window.location.reload();

    const ciBtn = document.getElementById("btn-open-ci");
    if (ciBtn) ciBtn.onclick = openCheckinSheet;
    const addTxBtn = document.getElementById("btn-money-add-tx");
    if (addTxBtn) addTxBtn.onclick = openTxSheet;
    const qRem = document.getElementById("btn-quick-rem");
    if (qRem) qRem.onclick = () => openReminderSheet();
    const rtNew = document.getElementById("btn-rt-new");
    if (rtNew) rtNew.onclick = openRoutineSheet;
    const medAdd = document.getElementById("btn-med-add");
    if (medAdd) medAdd.onclick = openAddMedSheet;
    const wAdd = document.getElementById("btn-w-add");
    if (wAdd) wAdd.onclick = openWorkoutSheet;
    const wVit = document.getElementById("btn-w-vitals");
    if (wVit) wVit.onclick = openVitalsSheet;
    const dgAdd = document.getElementById("btn-dg-add");
    if (dgAdd) dgAdd.onclick = openDiscRoundSheet;
    const runAdd = document.getElementById("btn-run-add");
    if (runAdd) runAdd.onclick = openRunSheet;
    const nAdd = document.getElementById("btn-note-add");
    if (nAdd) nAdd.onclick = () => openNoteSheet();
    document.querySelectorAll("[data-open-imp]").forEach((b) => {
      b.onclick = () => openImportHubSheet(b.dataset.openImp || "");
    });
    document.querySelectorAll("[data-open-vault]").forEach((b) => {
      b.onclick = () => requireBioScope("vault", "Safe & Vault", () => openVaultSheet(b.dataset.openVault || "password"));
    });
    document.querySelectorAll("[data-more-theme]").forEach((b) => {
      b.onclick = () => { state.theme = applyTheme(b.dataset.moreTheme); savePref("theme", state.theme); render(); };
    });
    const resetCols = document.getElementById("btn-reset-colors");
    if (resetCols) resetCols.onclick = () => { try { localStorage.removeItem("ll_m_colors"); } catch {} applyAppearancePrefs(); toast("Colors reset to theme."); render(); };
    document.querySelectorAll("[data-custom-color]").forEach((inp) => {
      inp.oninput = () => {
        const cur = readJsonPref("colors", {});
        cur[inp.dataset.customColor] = inp.value;
        saveJsonPref("colors", cur);
        applyAppearancePrefs();
      };
    });
    document.querySelectorAll("[data-pref-radius]").forEach((b) => {
      b.onclick = () => { savePref("radius", b.dataset.prefRadius); applyAppearancePrefs(); render(); };
    });
    document.querySelectorAll("[data-pref-density]").forEach((b) => {
      b.onclick = () => { savePref("density", b.dataset.prefDensity); applyAppearancePrefs(); render(); };
    });
    document.querySelectorAll("[data-pref-scale]").forEach((b) => {
      b.onclick = () => { savePref("font_scale", b.dataset.prefScale); applyAppearancePrefs(); render(); };
    });
    document.querySelectorAll("[data-pref-tog]").forEach((cb) => {
      cb.onchange = () => { savePref(cb.dataset.prefTog, cb.checked ? "1" : "0"); applyAppearancePrefs(); };
    });
    document.querySelectorAll("[data-pref-font]").forEach((b) => {
      b.onclick = () => { savePref("font_family", b.dataset.prefFont); applyAppearancePrefs(); render(); };
    });
    document.querySelectorAll("[data-app-layout]").forEach((b) => {
      b.onclick = () => { savePref("app_layout", b.dataset.appLayout); applyAppearancePrefs(); toast("Layout updated 🧩"); render(); };
    });
    const mGap = document.getElementById("m-rng-gap");
    if (mGap) {
      mGap.oninput = () => { const l = document.getElementById("m-lbl-gap"); if (l) l.textContent = `${mGap.value}px`; savePref("card_gap", mGap.value); applyAppearancePrefs(); };
    }
    const mPad = document.getElementById("m-rng-pad");
    if (mPad) {
      mPad.oninput = () => { const l = document.getElementById("m-lbl-pad"); if (l) l.textContent = `${mPad.value}px`; savePref("card_pad", mPad.value); applyAppearancePrefs(); };
    }
    const mSaveTh = document.getElementById("btn-m-save-theme");
    if (mSaveTh) mSaveTh.onclick = () => {
      const name = (document.getElementById("m-save-theme-name")?.value || "").trim();
      if (!name) { toast("Enter a name for your theme.", true); return; }
      const list = readJsonPref("saved_themes", []) || [];
      list.push({ name, theme: state.theme, colors: readJsonPref("colors", {}), radius: readPref("radius", "16"), font_family: readPref("font_family", "system"), bg_image: readPref("bg_image", ""), custom_css: readPref("custom_css", "") });
      saveJsonPref("saved_themes", list);
      toast(`Saved theme "${name}" 🎨`); render();
    };
    document.querySelectorAll("[data-m-load-th]").forEach((b) => {
      b.onclick = () => {
        const t = (readJsonPref("saved_themes", []) || [])[Number(b.dataset.mLoadTh)]; if (!t) return;
        savePref("theme", t.theme || "robinhood"); saveJsonPref("colors", t.colors || {});
        savePref("radius", t.radius || "16"); savePref("font_family", t.font_family || "system");
        savePref("bg_image", t.bg_image || ""); savePref("custom_css", t.custom_css || "");
        state.theme = applyTheme(t.theme || "robinhood"); toast(`Applied "${t.name}" ✨`); render();
      };
    });
    document.querySelectorAll("[data-m-del-th]").forEach((b) => {
      b.onclick = () => { const list = (readJsonPref("saved_themes", []) || []).filter((_, i) => i !== Number(b.dataset.mDelTh)); saveJsonPref("saved_themes", list); render(); };
    });
    const mSaveLy = document.getElementById("btn-m-save-ly");
    if (mSaveLy) mSaveLy.onclick = () => {
      const name = (document.getElementById("m-save-ly-name")?.value || "").trim();
      if (!name) { toast("Enter a name for your layout.", true); return; }
      const list = readJsonPref("saved_layouts", []) || [];
      list.push({ name, app_layout: readPref("app_layout", "bottom_bar"), density: readPref("density", "standard"), card_gap: readPref("card_gap", "12"), card_pad: readPref("card_pad", "14"), font_scale: readPref("font_scale", "100"), hide_fab: readPref("hide_fab", "0"), hide_sub: readPref("hide_sub", "0"), hide_rev: readPref("hide_rev", "0"), hide_nav_lbl: readPref("hide_nav_lbl", "0") });
      saveJsonPref("saved_layouts", list);
      toast(`Saved layout "${name}" 🧩`); render();
    };
    document.querySelectorAll("[data-m-load-ly]").forEach((b) => {
      b.onclick = () => {
        const l = (readJsonPref("saved_layouts", []) || [])[Number(b.dataset.mLoadLy)]; if (!l) return;
        ["app_layout","density","card_gap","card_pad","font_scale","hide_fab","hide_sub","hide_rev","hide_nav_lbl"].forEach((k) => { if (l[k] != null) savePref(k, l[k]); });
        applyAppearancePrefs(); toast(`Applied "${l.name}" 🧩`); render();
      };
    });
    document.querySelectorAll("[data-m-del-ly]").forEach((b) => {
      b.onclick = () => { const list = (readJsonPref("saved_layouts", []) || []).filter((_, i) => i !== Number(b.dataset.mDelLy)); saveJsonPref("saved_layouts", list); render(); };
    });
    document.querySelectorAll("[data-m-clutter]").forEach((b) => {
      b.onclick = () => {
        const p = b.dataset.mClutter;
        if (p === "accessible") { state.mode = "simple"; savePref("mode", "simple"); savePref("font_scale", "110"); savePref("density", "cozy"); savePref("hide_fab", "0"); savePref("hide_nav_lbl", "0"); }
        else if (p === "minimal") { state.mode = "basic"; savePref("mode", "basic"); savePref("hide_sub", "1"); savePref("hide_rev", "1"); savePref("hide_fab", "1"); savePref("hide_nav_lbl", "1"); savePref("density", "standard"); }
        else if (p === "power") { state.mode = "analyst"; savePref("mode", "analyst"); savePref("font_scale", "90"); savePref("density", "ultra"); savePref("hide_sub", "0"); savePref("hide_rev", "0"); savePref("hide_fab", "0"); savePref("hide_nav_lbl", "0"); }
        else { state.mode = "basic"; savePref("mode", "basic"); savePref("font_scale", "100"); savePref("density", "standard"); savePref("hide_sub", "0"); savePref("hide_rev", "0"); savePref("hide_fab", "0"); savePref("hide_nav_lbl", "0"); }
        applyAppearancePrefs(); toast(`Applied ${p} preset!`); render();
      };
    });
    const mSaveSt = document.getElementById("btn-m-save-studio");
    if (mSaveSt) mSaveSt.onclick = () => {
      savePref("bg_image", (document.getElementById("m-bg-image")?.value || "").trim());
      savePref("custom_css", document.getElementById("m-custom-css")?.value || "");
      applyAppearancePrefs(); toast("Saved Limitless Studio ✨");
    };
    const mExpTh = document.getElementById("btn-m-exp-theme");
    if (mExpTh) mExpTh.onclick = () => {
      const data = {};
      try { Object.keys(localStorage).filter((k) => k.startsWith("ll_m_") && !k.includes("bio_")).forEach((k) => { data[k] = localStorage.getItem(k); }); } catch {}
      const blob = new Blob([JSON.stringify({ app: "LifeLedgerMobile", type: "mobile_theme_v1", prefs: data }, null, 2)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "lifeledger-mobile-theme.json"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      toast("Exported mobile theme JSON ✓");
    };
    const mImpTh = document.getElementById("inp-m-imp-theme");
    if (mImpTh) mImpTh.onchange = async () => {
      const f = mImpTh.files && mImpTh.files[0]; if (!f) return;
      try {
        const obj = JSON.parse(await f.text());
        const prefs = (obj && obj.prefs) || {};
        Object.keys(prefs).forEach((k) => { if (k.startsWith("ll_m_") && !k.includes("bio_")) localStorage.setItem(k, String(prefs[k])); });
        state.theme = applyTheme(readPref("theme", "robinhood"));
        toast("Imported mobile theme ✨"); render();
      } catch (err) { toast("Import failed: " + err.message, true); }
      finally { mImpTh.value = ""; }
    };
    const devBtn = document.getElementById("btn-open-dev-mode");
    if (devBtn) devBtn.onclick = openDevModeSheet;
    const bioChk = document.getElementById("chk-bio-lock");
    if (bioChk) bioChk.onchange = async () => {
      if (bioChk.checked) {
        const avail = await isBioAvailable();
        if (!avail) { bioChk.checked = false; toast("Face ID / Touch ID isn't available on this device/browser.", true); return; }
        const ok = await enableBiometricLock();
        if (!ok) bioChk.checked = false;
        else render();
      } else {
        savePref("bio_cred_id", "");
        Object.keys(_bioPassedAt).forEach((k) => delete _bioPassedAt[k]);
        toast("Biometric lock disabled.");
        render();
      }
    };
    document.querySelectorAll("[data-bio-scope]").forEach((cb) => {
      cb.onchange = () => {
        const cur = getBioScopes();
        cur[cb.dataset.bioScope] = cb.checked;
        saveJsonPref("bio_scopes", cur);
        delete _bioPassedAt[cb.dataset.bioScope];
        toast("Biometric protection updated.");
      };
    });
    document.querySelectorAll("[data-bio-ttl]").forEach((btn) => {
      btn.onclick = () => {
        savePref("bio_timeout_s", btn.dataset.bioTtl);
        toast("Re-lock timeout saved.");
        render();
      };
    });
    bindPullToRefresh();

    document.querySelectorAll("[data-m-rem]").forEach((cb) => { cb.onchange = () => toggleReminder(cb.dataset.mRem, cb.checked); });
    document.querySelectorAll("[data-m-rem-edit]").forEach((el) => {
      el.onclick = () => { const hit = tbl("reminders").find((x) => String(x.id) === el.dataset.mRemEdit); if (hit) openReminderSheet(hit); };
    });
    document.querySelectorAll("[data-m-note-edit]").forEach((el) => {
      el.onclick = () => { const hit = tbl("notes").find((x) => String(x.id) === el.dataset.mNoteEdit); if (hit) openNoteSheet(hit); };
    });
    document.querySelectorAll("[data-m-rt]").forEach((cb) => { cb.onchange = () => toggleRoutineComplete(cb.dataset.mRt, cb.checked); });
    document.querySelectorAll("[data-m-rt-btn]").forEach((b) => {
      b.onclick = () => { const [rid, val] = b.dataset.mRtBtn.split("|"); toggleRoutineComplete(rid, val === "1"); };
    });
    document.querySelectorAll("[data-m-rt-step]").forEach((cb) => {
      cb.onchange = () => { const [rid, sid] = cb.dataset.mRtStep.split("|"); toggleRoutineStep(rid, sid, cb.checked); };
    });
    document.querySelectorAll("[data-m-rt-tm]").forEach((b) => {
      b.onclick = () => {
        const rid = b.dataset.mRtTm;
        if (!state.rtTimers[rid]) state.rtTimers[rid] = { secs: 0, running: false };
        state.rtTimers[rid].running = !state.rtTimers[rid].running;
        if (state.rtTimers[rid].running) ensureRoutineTimerTick();
        render();
      };
    });
    document.querySelectorAll("[data-m-med]").forEach((b) => {
      b.onclick = () => { const [mid, st] = b.dataset.mMed.split("|"); logMedDose(mid, st); };
    });
    document.querySelectorAll("[data-more-mode]").forEach((b) => {
      b.onclick = () => { state.mode = b.dataset.moreMode; savePref("mode", state.mode); render(); };
    });
    document.querySelectorAll("[data-more-focus]").forEach((b) => {
      b.onclick = () => { state.focus = b.dataset.moreFocus; savePref("focus", state.focus); ensureValidTab(); render(); };
    });

    const ms = document.getElementById("btn-more-sync");
    if (ms) ms.onclick = syncNow;
    const mp = document.getElementById("btn-more-pull");
    if (mp) mp.onclick = () => requireBioScope("security", "Force Pull", () => { if (state.dirty && !confirm("Discard unsynced phone changes?")) return; pullLatestFromServer({ force: true }); });
    const me = document.getElementById("btn-more-export");
    if (me) me.onclick = () => requireBioScope("exports", "JSON Export", exportDecryptedBackup);
    const mcu = document.getElementById("btn-more-check-upd");
    if (mcu) mcu.onclick = async () => {
      await fetchHealth();
      if (state.swReg) await state.swReg.update().catch(() => {});
      const remotePwa = (state.serverHealth && state.serverHealth.pwa_version) || PWA_VERSION;
      if (remotePwa !== PWA_VERSION) { state.updateAvailable = true; toast(`New PWA v${remotePwa} ready!`); render(); }
      else toast(`Up to date (PWA v${PWA_VERSION}).`);
    };
    const stayCb = document.getElementById("chk-stay-signed-in");
    if (stayCb) stayCb.onchange = async () => {
      state.auth.stay_signed_in = stayCb.checked;
      await Store.setAuth(state.auth);
      if (stayCb.checked && Crypto.isUnlocked()) { await Store.setDeviceKey(Crypto.getRuntimeKey()); toast("Stay signed in enabled."); }
      else { await Store.clearDeviceKey(); toast("Device key cleared."); }
    };
    const ml = document.getElementById("btn-more-lock");
    if (ml) ml.onclick = async () => { Crypto.lock(); state.snapshot = null; await fetchKeystore().catch(() => {}); state.screen = "unlock"; render(); };
    const mf = document.getElementById("btn-more-forget");
    if (mf) mf.onclick = () => requireBioScope("security", "Forget Device", async () => {
      if (!confirm("Sign out and wipe local keys & cached snapshots from this iPhone?")) return;
      try { await api("/sync/v1/auth/logout", { method: "POST", body: "{}" }); } catch {}
      Crypto.lock(); await Store.wipeAll(); state.auth = null; state.snapshot = null; state.dirty = false; state.localRev = 0; state.screen = "auth"; render();
    });
    document.querySelectorAll("[data-revoke-dev]").forEach((b) => {
      b.onclick = async () => {
        if (!confirm("Revoke this device session?")) return;
        try { await api(`/sync/v1/devices/${b.dataset.revokeDev}/revoke`, { method: "POST", body: "{}" }); toast("Device revoked."); await fetchDevices(); render(); }
        catch (err) { toast(err.message, true); }
      };
    });
  }

  async function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.register("/m/sw.js", { scope: "/m/" });
      state.swReg = reg;
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller) { state.updateAvailable = true; if (state.screen === "app") render(); }
        });
      });
    } catch {}
  }

  async function boot() {
    registerSW();
    await checkOfflineReadiness();
    await fetchHealth();
    if (!window.__llHbTimer) {
      window.__llHbTimer = setInterval(async () => {
        if (document.visibilityState === "visible" && state.screen === "app") {
          const prev = state.connState;
          await fetchHealth();
          if (state.connState !== prev) render();
        }
      }, 45000);
    }
    try {
      const savedAuth = await Store.getAuth();
      if (!savedAuth || !savedAuth.token) { state.screen = "auth"; render(); return; }
      state.auth = savedAuth;
      if (savedAuth.stay_signed_in) {
        const keyHandle = await Store.getDeviceKey();
        if (keyHandle && keyHandle.dek && Crypto.restoreRuntimeKey(keyHandle)) {
          await loadEncryptedLocalSnapshot();
          if (hasBioScope("whole_app") && !state.bioUnlocked) { state.screen = "bio"; render(); return; }
          state.screen = "app"; render();
          if (navigator.onLine) {
            pullLatestFromServer({ silent: true }); fetchDevices();
            if (state.serverHealth && state.serverHealth.pwa_version && state.serverHealth.pwa_version !== PWA_VERSION) {
              state.updateAvailable = true; render();
            }
          }
          return;
        }
      }
      try { await fetchKeystore(); } catch (err) { if (err.status === 401) { await handleRevokedSession(); return; } }
      state.screen = "unlock"; render();
    } catch (err) { state.authErr = err.message; state.screen = "auth"; render(); }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      state.hiddenAt = Date.now();
      if (VaultCrypto && VaultCrypto.isUnlocked()) VaultCrypto.lock();
    } else if (document.visibilityState === "visible" && state.screen === "app") {
      if (hasBioScope("whole_app") && state.hiddenAt && (Date.now() - state.hiddenAt) > (getBioTimeoutSecs() * 1000)) {
        state.bioUnlocked = false;
        Object.keys(_bioPassedAt).forEach((k) => delete _bioPassedAt[k]);
        state.screen = "bio"; render(); return;
      }
      if (navigator.onLine) syncNow().catch(() => {});
    }
  });
  window.addEventListener("online", () => { if (state.screen === "app") syncNow().catch(() => {}); });
  boot();
})();
