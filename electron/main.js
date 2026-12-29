// Zero-dependency Electron desktop shell for LifeLedger Sync Server.
// Opens EITHER your local Sync Server (auto-starts silently if not running!)
// OR your live hosted website URL (e.g. Cloudflare Tunnel domain).

const { app, BrowserWindow, Menu, shell, dialog } = require("electron");
const { spawn } = require("child_process");
const http = require("http");
const https = require("https");
const path = require("path");
const fs = require("fs");

const APP_TITLE = "LifeLedger Server";
const ROOT_DIR = path.resolve(__dirname, "..");
const HOST = process.env.SYNC_HOST === "0.0.0.0" ? "127.0.0.1" : (process.env.SYNC_HOST || "127.0.0.1");
const PORT = parseInt(process.env.SYNC_PORT || "8750", 10);
const LOCAL_URL = `http://${HOST}:${PORT}`;
const DATA_DIR = process.env.SYNC_SERVER_DATA_DIR
  ? path.resolve(process.env.SYNC_SERVER_DATA_DIR)
  : (process.platform === "darwin" && ROOT_DIR.includes(".app/Contents/")
      ? path.join(app.getPath("userData"), "data")
      : path.join(ROOT_DIR, "data"));
const CFG_FILE = path.join(DATA_DIR, "server-desktop.json");

app.setName(APP_TITLE);
if (process.platform === "win32" && process.env.SYNC_DESKTOP_HW_ACCEL !== "1") {
  // Prevent Electron/Chromium DirectComposition white-window deadlocks when opening DevTools on Windows
  app.commandLine.appendSwitch("disable-gpu-compositing");
}
if (typeof app.setAppUserModelId === "function") {
  app.setAppUserModelId("com.lifeledger.server");
}
if (process.platform === "linux" && typeof app.setDesktopName === "function") {
  app.setDesktopName("lifeledger-server.desktop");
}

let mainWindow = null;
let serverProc = null;
let ownsServer = false;
let isQuitting = false;
let currentUrl = LOCAL_URL;

function readDesktopCfg() {
  try {
    if (fs.existsSync(CFG_FILE)) {
      return JSON.parse(fs.readFileSync(CFG_FILE, "utf8")) || {};
    }
  } catch {}
  return {};
}

function saveDesktopCfg(patch) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const next = { ...readDesktopCfg(), ...patch };
    fs.writeFileSync(CFG_FILE, JSON.stringify(next, null, 2) + "\n", "utf8");
    return next;
  } catch {
    return {};
  }
}

// ---- Windows shortcuts -------------------------------------------------------------------------
// Taskbar pin / Start Menu / Desktop shortcuts only open "LifeLedger Server" (not plain Electron) when they
// launch THIS exe with no arguments and carry the window's AppUserModelID. We keep them that way.
// `LifeLedger-Server.exe --repair-shortcuts` rewrites them and exits (used by the installer).
const WIN_AUMID = "com.lifeledger.server";
const REPAIR_SHORTCUTS_ONLY = process.argv.includes("--repair-shortcuts");

function isRealWinExe() {
  return process.platform === "win32" && path.basename(process.execPath).toLowerCase() === "lifeledger-server.exe";
}

function sameFile(a, b) {
  try { return path.resolve(String(a || "")).toLowerCase() === path.resolve(String(b || "")).toLowerCase(); } catch { return false; }
}

function syncWindowsShortcuts(create) {
  if (!isRealWinExe()) return [];
  const icon = path.join(__dirname, "icon.ico");
  const opts = {
    target: process.execPath,
    cwd: ROOT_DIR,
    description: "LifeLedger Sync Server & Admin Console",
    icon: fs.existsSync(icon) ? icon : process.execPath,
    iconIndex: 0,
    appUserModelId: WIN_AUMID,
  };
  const programs = path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs");
  const wanted = [
    { lnk: path.join(app.getPath("desktop"), "LifeLedger Server.lnk"), make: create },
    { lnk: path.join(programs, "LifeLedger Server", "LifeLedger Server.lnk"), make: create },
  ];
  const pinDir = path.join(app.getPath("appData"), "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar");
  try {
    for (const f of fs.readdirSync(pinDir)) {
      if (!/\.lnk$/i.test(f) || !/lifeledger|electron/i.test(f)) continue;
      const lnk = path.join(pinDir, f);
      try {
        const cur = shell.readShortcutLink(lnk);
        if (String(cur.target || "").toLowerCase().includes(path.join(ROOT_DIR, "electron-runtime").toLowerCase())) wanted.push({ lnk, make: false });
      } catch {}
    }
  } catch {}
  const touched = [];
  for (const w of wanted) {
    try {
      const exists = fs.existsSync(w.lnk);
      if (!exists && !w.make) continue;
      if (exists) {
        let ok = false;
        try {
          const cur = shell.readShortcutLink(w.lnk);
          ok = sameFile(cur.target, opts.target) && String(cur.args || "").trim() === "" && cur.appUserModelId === opts.appUserModelId;
        } catch {}
        if (ok) continue;
      }
      fs.mkdirSync(path.dirname(w.lnk), { recursive: true });
      if (shell.writeShortcutLink(w.lnk, exists ? "replace" : "create", opts)) touched.push(w.lnk);
    } catch (err) {
      try { writeServerLog(`shortcut ${w.lnk}: ${err && err.message ? err.message : err}`); } catch {}
    }
  }
  return touched;
}

function parseArgUrl() {
  const idx = process.argv.indexOf("--url");
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1].trim();
  const eq = process.argv.find((a) => a.startsWith("--url="));
  if (eq) return eq.slice(6).trim();
  return "";
}

function normalizeUrl(raw) {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\//i.test(s)) return s;
  return "";
}

// Single-instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}
app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function pingServer(url) {
  return new Promise((resolve) => {
    try {
      const mod = url.startsWith("https://") ? https : http;
      const req = mod.get(`${url}/sync/v1/health`, { timeout: 1500 }, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on("error", () => resolve(false));
      req.on("timeout", () => { req.destroy(); resolve(false); });
    } catch {
      resolve(false);
    }
  });
}

async function waitForServer(url, maxMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if (await pingServer(url)) return true;
    await new Promise((r) => setTimeout(r, 220));
  }
  return false;
}

function findPython() {
  const venvWin = path.join(ROOT_DIR, ".venv", "Scripts", "pythonw.exe");
  const venvWinCon = path.join(ROOT_DIR, ".venv", "Scripts", "python.exe");
  const venvPosix = path.join(ROOT_DIR, ".venv", "bin", "python");
  if (process.platform === "win32") {
    if (fs.existsSync(venvWin)) return venvWin;
    if (fs.existsSync(venvWinCon)) return venvWinCon;
    return "pythonw";
  }
  for (const c of [venvPosix, "/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"]) {
    try { if (fs.existsSync(c)) return c; } catch {}
  }
  return "python3";
}

function startLocalBackend() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const logFd = fs.openSync(path.join(DATA_DIR, "server-desktop.log"), "a");
  ownsServer = true;
  const spawnOpts = {
    cwd: ROOT_DIR,
    stdio: ["ignore", logFd, logFd],
    windowsHide: true,
    env: { ...process.env, SYNC_HOST: HOST, SYNC_PORT: String(PORT), SYNC_SERVER_DATA_DIR: DATA_DIR },
  };
  const launch = (bin, allowFallback) => {
    const proc = spawn(bin, ["-m", "sync_server.app"], spawnOpts);
    serverProc = proc;
    proc.on("exit", () => { if (serverProc === proc) serverProc = null; });
    proc.on("error", (err) => {
      if (allowFallback && process.platform === "win32" && err && err.code === "ENOENT") {
        launch("python", false);
        return;
      }
      if (!isQuitting) dialog.showErrorBox(APP_TITLE, `Could not start Sync Server backend:\n${err.message}`);
    });
  };
  launch(findPython(), true);
}

function stopLocalBackend() {
  if (ownsServer && serverProc && !serverProc.killed) {
    try { serverProc.kill("SIGTERM"); } catch {}
    serverProc = null;
    ownsServer = false;
  }
}

function writeServerLog(line) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(path.join(DATA_DIR, "server-desktop.log"), `[electron] ${new Date().toISOString()} ${line}\n`, "utf8");
  } catch {}
}

function safeToggleDevTools(win) {
  if (!win || win.isDestroyed()) return;
  const wc = win.webContents;
  if (!wc || wc.isDestroyed()) return;
  try {
    if (wc.isDevToolsOpened()) {
      wc.closeDevTools();
      return;
    }
    if (process.platform === "win32") {
      wc.openDevTools({ mode: "detach", activate: true });
    } else {
      wc.toggleDevTools();
    }
  } catch (err) {
    writeServerLog(`DevTools toggle failed: ${err && err.message ? err.message : err}`);
  }
}

function promptLiveUrl() {
  const cfg = readDesktopCfg();
  const cur = cfg.live_url || "";
  if (!mainWindow) return;
  const modal = new BrowserWindow({
    parent: mainWindow,
    modal: true,
    width: 460,
    height: 210,
    resizable: false,
    autoHideMenuBar: true,
    title: "Connect to Live Website URL",
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  const escAttr = (v) => String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;background:#11161d;color:#eef2f6;padding:18px;margin:0">
    <h3 style="margin:0 0 6px;font-size:15px">Open Live Sync Server Website</h3>
    <p style="margin:0 0 10px;font-size:12px;color:#9aa7b4">Enter your HTTPS domain (e.g. <code>https://sync.example.com</code>). Leave blank to use your local server.</p>
    <input id="u" value="${escAttr(cur)}" placeholder="https://sync.example.com" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #303a47;background:#0a0e13;color:#fff;font-size:13px" />
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
      <button onclick="window.close()" style="padding:6px 12px;border-radius:8px;border:1px solid #303a47;background:transparent;color:#ccc;cursor:pointer">Cancel</button>
      <button onclick="location.href='app-set://url?v='+encodeURIComponent(document.getElementById('u').value)" style="padding:6px 14px;border-radius:8px;border:none;background:#00c805;color:#051406;font-weight:700;cursor:pointer">Save &amp; Open</button>
    </div>
  </body></html>`;
  modal.webContents.on("will-navigate", (ev, navUrl) => {
    if (navUrl.startsWith("app-set://url?v=")) {
      ev.preventDefault();
      const val = normalizeUrl(decodeURIComponent(navUrl.slice("app-set://url?v=".length)));
      saveDesktopCfg({ live_url: val, mode: val ? "remote" : "local" });
      currentUrl = val || LOCAL_URL;
      mainWindow.loadURL(currentUrl + "/");
      modal.close();
    }
  });
  modal.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
}

function buildMenu() {
  const tpl = [
    {
      label: "Server",
      submenu: [
        {
          label: `Open Local Server (${LOCAL_URL})`,
          click: async () => {
            saveDesktopCfg({ mode: "local" });
            currentUrl = LOCAL_URL;
            if (!(await pingServer(LOCAL_URL))) {
              startLocalBackend();
              await waitForServer(LOCAL_URL);
            }
            if (mainWindow) mainWindow.loadURL(LOCAL_URL + "/");
          },
        },
        {
          label: "Open Live Website URL…",
          click: () => promptLiveUrl(),
        },
        { type: "separator" },
        {
          label: "Open Mobile PWA (/m/)",
          click: () => { if (mainWindow) mainWindow.loadURL(currentUrl + "/m/"); },
        },
        {
          label: "Open Admin Console (/)",
          click: () => { if (mainWindow) mainWindow.loadURL(currentUrl + "/"); },
        },
        { type: "separator" },
        {
          label: "Open in Default Browser",
          click: () => shell.openExternal(currentUrl + "/"),
        },
        { type: "separator" },
        { label: "Quit", role: "quit" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        {
          label: "Toggle Developer Tools",
          accelerator: process.platform === "darwin" ? "Alt+Command+I" : "Ctrl+Shift+I",
          click: () => safeToggleDevTools(mainWindow),
        },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { role: "togglefullscreen" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

async function createWindow() {
  const cfg = readDesktopCfg();
  const argUrl = normalizeUrl(parseArgUrl() || process.env.SYNC_DESKTOP_URL || "");
  if (argUrl) {
    currentUrl = argUrl;
  } else if (cfg.mode === "remote" && normalizeUrl(cfg.live_url)) {
    currentUrl = normalizeUrl(cfg.live_url);
  } else {
    currentUrl = LOCAL_URL;
    if (!(await pingServer(LOCAL_URL))) {
      startLocalBackend();
      await waitForServer(LOCAL_URL, 15000);
    }
  }

  const iconPath = path.join(__dirname, process.platform === "win32" ? "icon.ico" : "icon.png");
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 780,
    minHeight: 540,
    title: APP_TITLE,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: "#0d1115",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  buildMenu();
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (ev, navUrl) => {
    try {
      const targetOrigin = new URL(navUrl).origin;
      const curOrigin = new URL(currentUrl).origin;
      const localOrigin = new URL(LOCAL_URL).origin;
      if (targetOrigin !== curOrigin && targetOrigin !== localOrigin) {
        ev.preventDefault();
        if (/^https?:\/\//i.test(navUrl)) shell.openExternal(navUrl);
      }
    } catch {
      ev.preventDefault();
    }
  });
  mainWindow.webContents.on("before-input-event", (ev, input) => {
    if (input.type !== "keyDown") return;
    const key = String(input.key || "").toLowerCase();
    if (
      input.key === "F12" ||
      ((input.control || input.meta) && input.shift && key === "i") ||
      (process.platform === "darwin" && input.meta && input.alt && key === "i")
    ) {
      safeToggleDevTools(mainWindow);
      ev.preventDefault();
    }
  });
  mainWindow.webContents.on("render-process-gone", (_ev, details) => {
    const reason = (details && details.reason) || "unknown";
    writeServerLog(`render-process-gone: reason=${reason} exitCode=${details && details.exitCode}`);
    if (reason === "clean-exit" || isQuitting || !mainWindow || mainWindow.isDestroyed()) return;
    try { mainWindow.webContents.closeDevTools(); } catch {}
    dialog.showMessageBox(mainWindow, {
      type: "warning",
      title: APP_TITLE,
      message: `The window stopped responding (${reason}).`,
      detail: "Your server data is safe. Click Reload to recover.",
      buttons: ["Reload", "Close"],
      defaultId: 0,
    }).then((res) => {
      if (res.response === 0 && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
    }).catch(() => {});
  });
  mainWindow.on("unresponsive", () => {
    writeServerLog("mainWindow unresponsive");
  });
  mainWindow.loadURL(currentUrl + "/");
  mainWindow.on("closed", () => { mainWindow = null; });
}

app.on("child-process-gone", (_ev, details) => {
  if (!details) return;
  writeServerLog(`child-process-gone: type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
});

app.whenReady().then(() => {
  if (REPAIR_SHORTCUTS_ONLY) {
    const made = syncWindowsShortcuts(true);
    try { writeServerLog(`repair-shortcuts: ${made.length ? made.join(", ") : "nothing to change"}`); } catch {}
    app.quit();
    return;
  }
  try { syncWindowsShortcuts(false); } catch {}
  if (process.platform === "darwin" && app.dock) {
    try {
      const ico = path.join(__dirname, "icon.png");
      if (fs.existsSync(ico)) app.dock.setIcon(ico);
    } catch {}
  }
  createWindow();
});
app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
app.on("before-quit", () => {
  isQuitting = true;
  stopLocalBackend();
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
