/* LifeLedger Mobile PWA
 *
 * Focus Presets (All-Around, Finance, Disc Golf, Running, Health & Routines, All Data Hub)
 * 4 Data Depth Modes (Simple / Basic / Advanced / Analyst) + Full Color/Layout Customization
 * Shopping List (aisle-grouped + Expense Checkout), Safe & Vault / Passwords, Mail (IndexedDB cache),
 * Plaid Live Bank Sync, Medication Plans & Tapers, Closed-App iOS Web Push (VAPID via server pywebpush),
 * Client-Side Imports, Face ID / Touch ID Lock, Offline Cache, Sync Queue & Smart Heartbeat.
 * Zero external runtime dependencies. 100% client-side AES-256-GCM encryption.
 */
(function () {
  "use strict";

  const PWA_VERSION = "6.26.0";
  const LOCAL_SCHEMA_VERSION = 27;
  const Store = window.LifeLedgerPWAStore;
  const Crypto = window.PulseSyncCrypto;
  const VaultCrypto = window.PulseVaultCrypto;
  const MailCrypto = window.PulseMailCrypto;
  const Importers = window.LifeLedgerMobileImporters;
  const Starter = window.LifeLedgerMobileStarter;
  const Analytics = window.LifeLedgerMobileAnalytics;

  const THEMES = [
    ["obsidian", "Clean", "#00c805", "#00a804", "dark", "core"],
    ["robinhood", "Robinhood", "#00c805", "#00a804", "dark", "core"],
    ["apple_frosted", "Apple Frosted", "#30d158", "#0071e3", "light", "core"],
    ["catppuccin", "Catppuccin", "#cba6f7", "#40a02b", "dark", "core"],
    ["tokyo_night", "Tokyo Night", "#7aa2f7", "#2e7de9", "dark", "core"],
    ["dracula", "Dracula", "#50fa7b", "#1ea84f", "dark", "core"],
    ["gruvbox", "Gruvbox", "#b8bb26", "#79740e", "dark", "core"],
    ["solarized_dark", "Solarized", "#2aa198", "#2aa198", "dark", "core"],
    ["forest_sage", "Forest Sage", "#4ade80", "#16a34a", "dark", "core"],
    ["sunset_synth", "Synthwave", "#f472b6", "#db2777", "dark", "core"],
    ["nord", "Nord Calm", "#88c0d0", "#5e81ac", "dark", "core"],
    ["midnight", "Midnight", "#22d3ee", "#0284c7", "dark", "core"],
    ["paper_sepia", "Paper Sepia", "#58b384", "#2d6a4f", "light", "core"],
    ["everforest", "Everforest", "#a7c080", "#6b8e23", "dark", "core"],
    ["rose_pine", "Rosé Pine", "#9ccfd8", "#286983", "dark", "core"],
    ["ayu_mirage", "Ayu Mirage", "#ffcc66", "#d97706", "dark", "core"],
    ["ocean_breeze", "Ocean Breeze", "#38bdf8", "#0284c7", "light", "core"],
    ["espresso", "Espresso", "#d4a373", "#9c6644", "dark", "core"],
    ["cyber_mint", "Cyber Mint", "#00f5d4", "#009c88", "dark", "core"],
    ["slate_indigo", "Slate Indigo", "#818cf8", "#4f46e5", "dark", "core"],
    ["warm_sand", "Warm Sand", "#69b88d", "#2d6a4f", "light", "core"],
    ["win11", "Windows 11", "#60cdff", "#0067c0", "light", "windows"],
    ["win10", "Windows 10", "#0078d4", "#0078d4", "dark", "windows"],
    ["win8", "Windows 8", "#00aba9", "#00aba9", "dark", "windows"],
    ["win7", "Windows 7 Aero", "#4da6ff", "#1f77c5", "light", "windows"],
    ["vista", "Vista Aero", "#38b6ff", "#1d8ee6", "light", "windows"],
    ["winxp", "Windows XP", "#5cb846", "#3c9a2e", "light", "windows"],
    ["win98", "Windows 98", "#20b2aa", "#000080", "light", "windows"],
  ];
  const MOBILE_LIGHT_DEFAULT = new Set(["apple_frosted", "vista", "paper_sepia", "ocean_breeze", "warm_sand", "win11", "win7", "winxp", "win98"]);
  function resolveMobileThemeMode(rawTheme, rawMode) {
    let t = rawTheme || "obsidian";
    let inferred = null;
    if (t === "light") { t = "obsidian"; inferred = "light"; }
    else if (t === "apple") { t = "apple_frosted"; inferred = "dark"; }
    else if (t === "apple_frosted_dark") { t = "apple_frosted"; inferred = "dark"; }
    const valid = THEMES.some(([k]) => k === t) ? t : "obsidian";
    const mode = (rawMode === "light" || rawMode === "dark")
      ? rawMode
      : inferred || (MOBILE_LIGHT_DEFAULT.has(valid) ? "light" : "dark");
    return { theme: valid, mode };
  }
  function getMobileThemeLabel(themeKey) {
    const hit = THEMES.find(([k]) => k === themeKey);
    return hit ? hit[1] : String(themeKey || "Clean");
  }

  const APP_LAYOUTS = [
    ["airy_cards", "Airy Spacious", "Calm & Open (Default)"],
    ["bottom_bar", "Bottom Bar", "Classic iOS (1–5 Tabs)"],
    ["power_8", "8-Tab Power Bar", "Max Desktop-Like Bar"],
    ["scroll_rail", "Scrollable Rail", "Swipe Up to 8 Tabs"],
    ["floating_dock", "Floating Dock", "Rounded Capsule"],
    ["pill_nav", "Pill Nav", "Soft Active Pill"],
    ["icon_only", "Icon-Only Bar", "Minimal Compact Bar"],
    ["editorial", "Editorial Feed", "Wide & Readable"],
    ["top_tabs", "Top Tabs", "Ribbon Nav"],
    ["two_col", "2-Col Grid", "Side-by-Side"],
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
    root.setAttribute("data-app-layout", readPref("app_layout", "airy_cards"));
    root.setAttribute("data-mobile-layout", readPref("mobile_layout", "clean"));
    const rawGap = readPref("card_gap", "");
    const rawPad = readPref("card_pad", "");
    if (rawGap) root.style.setProperty("--m-card-gap", `${Math.max(4, Math.min(28, Number(rawGap) || 16))}px`);
    else root.style.removeProperty("--m-card-gap");
    if (rawPad) root.style.setProperty("--m-card-pad", `${Math.max(6, Math.min(28, Number(rawPad) || 18))}px`);
    else root.style.removeProperty("--m-card-pad");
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

  function applyTheme(themeKey, modeOverride) {
    const savedMode = (typeof readPref === "function") ? readPref("theme_mode", "") : "";
    const { theme: valid, mode } = resolveMobileThemeMode(themeKey, modeOverride || savedMode);
    document.documentElement.setAttribute("data-theme", valid);
    document.documentElement.setAttribute("data-mode", mode);
    try { if (typeof state === "object" && state) state.themeMode = mode; } catch {}
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      let tcol = mode === "light" ? "#f4f6f9" : "#0b0f14";
      try {
        const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
        if (bg && (bg.startsWith("#") || bg.startsWith("rgb"))) tcol = bg;
      } catch {}
      metaTheme.setAttribute("content", tcol);
    }
    applyAppearancePrefs();
    return valid;
  }

  const LIABILITY_TYPES = new Set([
    "credit_card", "pay_in_4", "student_loan", "car_loan", "loan", "auto_loan", "mortgage", "debt", "personal_loan",
  ]);
  const CASH_TYPES = new Set(["checking", "savings", "deposit", "cash"]);

  const FOCUS_PRESETS = {
    daily: {
      group: "main",
      label: "Daily Focus",
      icon: "☀",
      desc: "Default: Today, Check-In, Shop, Meds & More",
      tabs: [
        ["today", "☀", "Today"],
        ["checkin", "✓", "Check-In"],
        ["shopping", "🛒", "Shop"],
        ["meds", "💊", "Meds"],
        ["more", "⋯", "More"],
      ],
    },
    divisions: {
      group: "hybrid",
      label: "Home Grid",
      icon: "⊞",
      desc: "Pick a life area from a clean tile grid",
      tabs: [
        ["divisions", "⊞", "Home"],
        ["today", "☀", "Today"],
        ["shopping", "🛒", "Shop"],
        ["more", "⋯", "More"],
      ],
    },
    div_hybrid: {
      group: "hybrid",
      label: "Home + Hub Mix",
      icon: "✦",
      desc: "Home grid plus Today, Money & Shop tabs",
      tabs: [
        ["divisions", "⊞", "Home"],
        ["today", "☀", "Today"],
        ["money", "◈", "Money"],
        ["shopping", "🛒", "Shop"],
        ["more", "⋯", "More"],
      ],
    },
    div_sports: {
      group: "hybrid",
      label: "Home + Sports Mix",
      icon: "🏅",
      desc: "Home grid plus Disc Golf, Running & Health tabs",
      tabs: [
        ["divisions", "⊞", "Home"],
        ["dg_rounds", "🥏", "Rounds"],
        ["run_log", "🏃", "Runs"],
        ["wellness", "♥", "Health"],
        ["more", "⋯", "More"],
      ],
    },
    all: {
      group: "everyday",
      label: "All-Around Life",
      icon: "◈",
      desc: "Today, Money, Shop, Tasks & More",
      tabs: [
        ["today", "☀", "Today"],
        ["money", "◈", "Money"],
        ["shopping", "🛒", "Shop"],
        ["tasks", "☑", "Tasks"],
        ["more", "⋯", "More"],
      ],
    },
    no_workout: {
      group: "everyday",
      label: "Everyday (No Workouts)",
      icon: "🧘",
      desc: "Clean everyday hub — hides Running, Disc Golf & Workouts",
      tabs: [
        ["today", "☀", "Today"],
        ["money", "◈", "Money"],
        ["shopping", "🛒", "Shop"],
        ["tasks", "☑", "Tasks"],
        ["more", "⋯", "More"],
      ],
    },
    essentials: {
      group: "everyday",
      label: "Essentials (No Vault Lock)",
      icon: "📋",
      desc: "Simple accounts, bills, notes & reminders without extra vault prompts",
      tabs: [
        ["today", "☀", "Today"],
        ["money", "◈", "Money"],
        ["tasks", "☑", "Tasks"],
        ["shopping", "🛒", "Shop"],
        ["more", "⋯", "More"],
      ],
    },
    finance: {
      group: "classic",
      label: "Finance",
      icon: "💰",
      desc: "Dedicated money view (Overview, Accounts, Bills, Goals)",
      tabs: [
        ["today", "◈", "Overview"],
        ["money", "⇄", "Accounts"],
        ["bills", "↻", "Bills"],
        ["goals", "◎", "Goals"],
        ["more", "⋯", "More"],
      ],
    },
    health: {
      group: "classic",
      label: "Health & Routines",
      icon: "♥",
      desc: "Dedicated routines, timer, meds & daily wellness",
      tabs: [
        ["today", "☀", "Today"],
        ["routines", "🔁", "Routines"],
        ["meds", "💊", "Meds"],
        ["wellness", "♥", "Wellness"],
        ["more", "⋯", "More"],
      ],
    },
    disc_golf: {
      group: "classic",
      label: "Disc Golf",
      icon: "🥏",
      desc: "Dedicated rounds, bag, courses, teammates & stats",
      tabs: [
        ["dg_rounds", "🥏", "Rounds"],
        ["dg_bag", "🎒", "Bag"],
        ["dg_pbs", "🏆", "Stats"],
        ["more", "⋯", "More"],
      ],
    },
    running: {
      group: "classic",
      label: "Running",
      icon: "🏃",
      desc: "Dedicated runs, mileage, pace, shoes & PBs",
      tabs: [
        ["run_log", "🏃", "Runs"],
        ["run_shoes", "👟", "Shoes"],
        ["run_pbs", "🏆", "PBs"],
        ["more", "⋯", "More"],
      ],
    },
    sports: {
      group: "classic",
      label: "Running & Disc Golf",
      icon: "🏅",
      desc: "Combined Running & Disc Golf tracker (Runs, Rounds, Bag, PBs)",
      tabs: [
        ["run_log", "🏃", "Runs"],
        ["dg_rounds", "🥏", "Rounds"],
        ["dg_bag", "🎒", "Bag"],
        ["run_pbs", "🏆", "PBs"],
        ["more", "⋯", "More"],
      ],
    },
  };

  function renderFocusPresetGroups(activeFocus, attrName, showBadges = true) {
    const groups = [
      ["main", "Main Starting Layout"],
      ["everyday", "All-Around & Everyday"],
      ["classic", "Focused Single-Area Apps"],
      ["hybrid", "Home Grid & Hybrids"],
    ];
    return groups.map(([gk, glbl]) => {
      const items = Object.entries(FOCUS_PRESETS).filter(([, p]) => p.group === gk);
      return `
        <div class="m-an-subhdr" style="margin-top:8px">${esc(glbl)}</div>
        <div class="m-focus-grid">
          ${items.map(([k, pr]) => {
            const pc = getPresetCfg(k);
            const adv = pc.depth === "advanced" || pc.depth === "analyst";
            return `
              <button type="button" class="m-focus-card ${activeFocus === k ? "active" : ""}" ${attrName}="${k}">
                <strong>${pr.icon} ${esc(pr.label)}</strong>
                <span>${esc(pr.desc)}</span>
                ${showBadges ? `<div style="display:flex;gap:5px;margin-top:4px;flex-wrap:wrap">
                  ${gk === "main" ? `<span class="m-pill blue" style="font-size:9px">Default</span>` : ""}
                  <span class="m-pill ${adv ? "green" : "neutral"}" style="font-size:9px">${adv ? "Advanced" : "Basic"}</span>
                  <span class="m-pill neutral" style="font-size:9px" data-open-preset-cfg="${k}">⚙ Options</span>
                </div>` : ""}
              </button>`;
          }).join("")}
        </div>`;
    }).join("");
  }

  const ALL_MOBILE_TABS = [
    ["today", "☀", "Today"],
    ["checkin", "✓", "Check-In"],
    ["calendar", "📅", "Calendar"],
    ["planner", "🗓", "Planner"],
    ["divisions", "⊞", "Home"],
    ["money", "◈", "Money"],
    ["bills", "↻", "Bills"],
    ["goals", "◎", "Goals"],
    ["shopping", "🛒", "Shop"],
    ["tasks", "☑", "Tasks"],
    ["routines", "🔁", "Routines"],
    ["meds", "💊", "Meds"],
    ["wellness", "♥", "Wellness"],
    ["dg_rounds", "🥏", "Rounds"],
    ["dg_bag", "🎒", "Bag"],
    ["dg_pbs", "🏆", "DG Stats"],
    ["run_log", "🏃", "Runs"],
    ["run_shoes", "👟", "Shoes"],
    ["run_pbs", "🏆", "Run PBs"],
    ["work", "💼", "Work"],
    ["school", "🎓", "School"],
    ["vehicles", "🚗", "Vehicles"],
    ["invest", "📈", "Invest"],
    ["mail", "✉", "Mail"],
    ["data", "🗂", "Data"],
    ["analytics", "📊", "Analytics"],
    ["everything", "∞", "Everything"],
    ["more", "⋯", "More"],
  ];

  function getDisabledTabs() {
    const arr = readJsonPref("disabled_tabs", []);
    return new Set(Array.isArray(arr) ? arr : []);
  }
  function isTabDisabled(k) {
    if (!k || k === "more") return false; // Always keep More/Settings reachable
    return getDisabledTabs().has(k);
  }
  function saveDisabledTabs(setOrArr) {
    const clean = [...new Set(Array.from(setOrArr).filter((k) => k && k !== "more"))];
    saveJsonPref("disabled_tabs", clean);
  }

  function openDisableTabsSheet() {
    const toggleable = ALL_MOBILE_TABS.filter(([k]) => k !== "more");
    const dis = getDisabledTabs();
    openSheet(`
      <h3>🚫 Show / Hide Entire Tabs</h3>
      <div class="m-muted" style="font-size:12.5px">Turn off any feature you don't use. Hidden tabs disappear from your bottom bar, Home grid, and menus — works in Basic &amp; Advanced modes.</div>
      <div style="display:flex;flex-direction:column;gap:8px;max-height:48dvh;overflow-y:auto">
        ${toggleable.map(([k, ico, lbl]) => `
          <label class="m-toggle-row">
            <input type="checkbox" class="m-row-check" data-dis-tab-toggle="${esc(k)}" ${!dis.has(k) ? "checked" : ""} />
            <span>${ico} ${esc(lbl)}</span>
          </label>
        `).join("")}
      </div>
      <div class="m-btn-row">
        <button type="button" class="m-btn" id="btn-dis-tabs-reset">Show All</button>
        <button type="button" class="m-btn primary" id="btn-dis-tabs-done">Done</button>
      </div>
    `);
    document.querySelectorAll("[data-dis-tab-toggle]").forEach((cb) => {
      cb.onchange = () => {
        const cur = getDisabledTabs();
        if (cb.checked) cur.delete(cb.dataset.disTabToggle);
        else cur.add(cb.dataset.disTabToggle);
        saveDisabledTabs(cur);
      };
    });
    document.getElementById("btn-dis-tabs-reset").onclick = () => {
      saveDisabledTabs([]);
      toast("All tabs enabled ✓");
      openDisableTabsSheet();
    };
    document.getElementById("btn-dis-tabs-done").onclick = () => {
      closeSheet();
      if (isTabDisabled(state.tab)) state.tab = getActiveNavTabs(state.focus)[0][0] || "more";
      render();
    };
  }

  function getActiveNavTabs(focusKey) {
    const fk = focusKey || state.focus || "divisions";
    const dis = getDisabledTabs();
    const savedMap = readJsonPref("custom_nav_map", {}) || {};
    const custom = savedMap[fk];
    let list;
    if (Array.isArray(custom) && custom.length) {
      const lookup = {};
      ALL_MOBILE_TABS.forEach((t) => { lookup[t[0]] = t; });
      const resolved = custom.map((k) => lookup[k]).filter(Boolean);
      list = resolved.length ? resolved : (FOCUS_PRESETS[fk] || FOCUS_PRESETS.divisions).tabs;
    } else {
      list = (FOCUS_PRESETS[fk] || FOCUS_PRESETS.divisions).tabs;
    }
    const filtered = list.filter(([k]) => k === "more" || !dis.has(k));
    return filtered.length ? filtered : [["more", "⋯", "More"]];
  }

  function saveCustomNavTabs(focusKey, keys) {
    const fk = focusKey || state.focus || "all";
    const savedMap = readJsonPref("custom_nav_map", {}) || {};
    if (!keys || !keys.length) delete savedMap[fk];
    else savedMap[fk] = keys.slice(0, 8);
    saveJsonPref("custom_nav_map", savedMap);
  }

  const NAV_BAR_SIZE_PRESETS = {
    "1": { label: "1 Tab (Minimal)", tabs: ["today"] },
    "3": { label: "3 Tabs (Simple)", tabs: ["today", "money", "more"] },
    "5": { label: "5 Tabs (Classic)", tabs: ["today", "checkin", "shopping", "meds", "more"] },
    "6": { label: "6 Tabs (+ Mail)", tabs: ["today", "checkin", "money", "shopping", "mail", "more"] },
    "8": { label: "8 Tabs (Max Bar)", tabs: ["today", "checkin", "money", "shopping", "mail", "tasks", "wellness", "more"] },
  };

  function openNavEditorSheet() {
    const fk = state.focus || "all";
    const pLabel = (FOCUS_PRESETS[fk] && FOCUS_PRESETS[fk].label) || "Current Preset";
    let selected = getActiveNavTabs(fk).map(([k]) => k);
    const renderEditor = () => {
      const lookup = {};
      ALL_MOBILE_TABS.forEach((t) => { lookup[t[0]] = t; });
      const available = ALL_MOBILE_TABS.filter(([k]) => !selected.includes(k));
      openSheet(`
        <h3>🧭 Customize Bottom Bar (1–8 Tabs)</h3>
        <div class="m-muted" style="font-size:12px">Pick <strong>1 to 8 tabs</strong> for <strong>${esc(pLabel)}</strong>. If you remove "More", a quick <code>⋯</code> button stays in the top header so Settings is always reachable.</div>
        <div class="m-an-subhdr">Quick Size Presets</div>
        <div class="m-chip-bar" style="flex-wrap:wrap;overflow:visible">
          ${Object.entries(NAV_BAR_SIZE_PRESETS).map(([cnt, p]) => `<button type="button" class="m-chip" data-nav-size-preset="${cnt}">${esc(p.label)}</button>`).join("")}
        </div>
        <div class="m-an-subhdr">Active Bottom Tabs (${selected.length}/8)</div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:28dvh;overflow-y:auto">
          ${selected.map((k, idx) => {
            const t = lookup[k] || [k, "•", k];
            return `<div class="m-row" style="background:var(--surface-2);border-radius:10px;padding:7px 10px;border:none">
              <div class="m-row-main"><strong style="font-size:13.5px">${t[1]} ${esc(t[2])}</strong></div>
              <div style="display:flex;gap:4px">
                ${idx > 0 ? `<button type="button" class="m-btn sm" style="min-height:28px;padding:2px 8px" data-nav-up="${idx}">↑</button>` : ""}
                ${idx < selected.length - 1 ? `<button type="button" class="m-btn sm" style="min-height:28px;padding:2px 8px" data-nav-dn="${idx}">↓</button>` : ""}
                ${selected.length > 1 ? `<button type="button" class="m-btn danger sm" style="min-height:28px;padding:2px 8px" data-nav-rm="${esc(k)}">✕</button>` : ""}
              </div>
            </div>`;
          }).join("")}
        </div>
        <div class="m-an-subhdr">Add a Tab (${Math.max(0, 8 - selected.length)} slot${8 - selected.length === 1 ? "" : "s"} left)</div>
        <div class="m-chip-bar" style="flex-wrap:wrap;overflow:visible">
          ${available.map(([k, ico, lbl]) => `<button type="button" class="m-chip" data-nav-add="${esc(k)}">+ ${ico} ${esc(lbl)}</button>`).join("")}
        </div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="btn-nav-reset">Reset Default</button>
          <button type="submit" class="m-btn primary" id="btn-nav-save">Save Bar</button>
        </div>
      `);
      document.querySelectorAll("[data-nav-size-preset]").forEach((b) => {
        b.onclick = () => {
          const p = NAV_BAR_SIZE_PRESETS[b.dataset.navSizePreset];
          if (!p) return;
          selected = p.tabs.filter((k) => k === "more" || !isTabDisabled(k));
          if (!selected.length) selected = ["more"];
          renderEditor();
        };
      });
      document.querySelectorAll("[data-nav-up]").forEach((b) => {
        b.onclick = () => { const i = Number(b.dataset.navUp); [selected[i - 1], selected[i]] = [selected[i], selected[i - 1]]; renderEditor(); };
      });
      document.querySelectorAll("[data-nav-dn]").forEach((b) => {
        b.onclick = () => { const i = Number(b.dataset.navDn); [selected[i + 1], selected[i]] = [selected[i], selected[i + 1]]; renderEditor(); };
      });
      document.querySelectorAll("[data-nav-rm]").forEach((b) => {
        b.onclick = () => { selected = selected.filter((x) => x !== b.dataset.navRm); renderEditor(); };
      });
      document.querySelectorAll("[data-nav-add]").forEach((b) => {
        b.onclick = () => { if (selected.length >= 8) { toast("Max 8 bottom tabs — remove one first.", true); return; } selected.push(b.dataset.navAdd); renderEditor(); };
      });
      document.getElementById("btn-nav-reset").onclick = () => { saveCustomNavTabs(fk, null); toast("Bottom bar reset to default."); closeSheet(); render(); };
      document.getElementById("btn-nav-save").onclick = () => { saveCustomNavTabs(fk, selected); toast(`Bottom bar saved (${selected.length} tab${selected.length === 1 ? "" : "s"}) ✓`); closeSheet(); render(); };
    };
    renderEditor();
  }

  const PRESET_DEFAULT_CFG = {
    all: { depth: "basic", show_cashflow: true, show_bills_due: true, show_routines: true },
    no_workout: { depth: "basic", show_cashflow: true, show_bills_due: true, show_routines: false },
    essentials: { depth: "basic", show_cashflow: true, show_bills_due: true, show_routines: false },
    divisions: { depth: "basic", show_badges: true, show_quick_bar: true },
    div_hybrid: { depth: "basic", show_badges: true, show_quick_bar: true },
    div_sports: { depth: "advanced", show_badges: true, show_quick_bar: true },
    finance: { depth: "basic", show_cashflow: true, show_top_cats: true, show_debt_ratio: true, show_bill_forecasts: true, show_goal_topups: true },
    disc_golf: { depth: "advanced", show_flight: true, show_stability: true, show_courses: true, show_leaderboard: true, show_scorecards: true, show_weather: true },
    running: { depth: "advanced", show_weekly_chart: true, show_pace_trend: true, show_shoe_alerts: true, show_riegel: true, show_hr_fields: true, show_teammates: true },
    sports: { depth: "advanced", show_flight: true, show_stability: true, show_courses: true, show_weekly_chart: true, show_pace_trend: true, show_shoe_alerts: true },
    health: { depth: "basic", show_timers: true, show_streaks: true, show_vitals_strip: true },
    desktop_all: { depth: "advanced" },
  };

  function getPresetCfg(presetKey) {
    const k = presetKey || state.focus || "all";
    const allSaved = readJsonPref("preset_cfg", {}) || {};
    const def = PRESET_DEFAULT_CFG[k] || { depth: state.mode === "simple" ? "basic" : state.mode };
    return { ...def, ...(allSaved[k] || {}) };
  }
  function savePresetCfg(presetKey, patch) {
    const k = presetKey || state.focus || "all";
    const allSaved = readJsonPref("preset_cfg", {}) || {};
    allSaved[k] = { ...getPresetCfg(k), ...patch };
    saveJsonPref("preset_cfg", allSaved);
    if (patch.depth) {
      state.mode = patch.depth;
      savePref("mode", patch.depth);
    }
  }
  function activePresetKeyForTab(t) {
    if (t && t.startsWith("dg_")) return "disc_golf";
    if (t && t.startsWith("run_")) return "running";
    if (t === "money" || t === "bills" || t === "goals") return "finance";
    if (t === "divisions") return "divisions";
    if (t === "routines" || t === "meds" || t === "wellness" || t === "health" || t === "checkin") return "health";
    return state.focus || "all";
  }
  function isPresetAdv(presetKey) {
    const d = getPresetCfg(presetKey).depth;
    return d === "advanced" || d === "analyst";
  }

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
    theme: applyTheme(readPref("theme", "obsidian"), readPref("theme_mode", "")),
    themeMode: resolveMobileThemeMode(readPref("theme", "obsidian"), readPref("theme_mode", "")).mode,
    bioUnlocked: false,
    bioErr: "",
    hiddenAt: 0,
    focus: FOCUS_PRESETS[readPref("focus", "daily")] ? readPref("focus", "daily") : "daily",
    mode: MODE_LIST.includes(readPref("mode", "basic")) ? readPref("mode", "basic") : "basic",
    tab: "today",
    authMode: "login",
    regVaultMode: "two_password",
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
    srvNotifications: [],
    srvNotifBanner: null,
    webPushStatus: null,
    webPushSubscribed: false,
    serverDeps: null,
    helpSearch: "",
    settingsSearch: "",
    calMonth: todayISO().slice(0, 7),
    calSelected: todayISO(),
    dataSearch: "",
    everythingSearch: "",
    activeDivision: "",
    prevTab: "",
    moreSub: "",
    txFilter: "all",
    txSearch: "",
    runTypeFilter: "",
    dgCourseFilter: "",
    shopListId: 0,
    devUnlocked: false,
    conflictRemoteRev: 0,
    devices: [],
    updateAvailable: false,
    swReg: null,
    srvAdmin: { loading: false, status: null, branch: "", mailProxy: null, mobileBlocked: null, err: "", busy: false, lastMsg: "" },
    rtTimers: {}, // routine_id -> { secs, running }
  };

  function isServerAdmin() {
    if (window.MobileServerAdmin && window.MobileServerAdmin.isStaff(state)) return true;
    return Boolean(state.auth && state.auth.token && state.auth.role === "admin");
  }

  function normalizeSrvBranch(br) {
    const raw = String(br || "").trim();
    const low = raw.toLowerCase();
    if (low === "beta") return "Beta";
    if (low === "alpha") return "ALPHA";
    if (low === "main" || low === "master") return "master";
    return raw || "master";
  }

  function getSelectedSrvBranch() {
    if (state.srvAdmin && state.srvAdmin.branch) return normalizeSrvBranch(state.srvAdmin.branch);
    try {
      const saved = localStorage.getItem("ll_m_srv_upd_branch") || "";
      if (saved) return normalizeSrvBranch(saved);
    } catch {}
    const st = state.srvAdmin && state.srvAdmin.status;
    if (st && st.branch && !st.detached) return normalizeSrvBranch(st.branch);
    return "master";
  }

  async function refreshMobileAuthRole() {
    if (!state.auth || !state.auth.token || !navigator.onLine) return;
    try {
      const me = await api("/sync/v1/me");
      const u = (me && me.user) ? me.user : me;
      if (u && state.auth) {
        let changed = false;
        if (u.role && u.role !== state.auth.role) { state.auth.role = u.role; changed = true; }
        if (u.role_name !== undefined && u.role_name !== state.auth.role_name) { state.auth.role_name = u.role_name; changed = true; }
        if (u.role_color !== undefined && u.role_color !== state.auth.role_color) { state.auth.role_color = u.role_color; changed = true; }
        if (Array.isArray(u.permissions) && JSON.stringify(u.permissions) !== JSON.stringify(state.auth.permissions || [])) { state.auth.permissions = u.permissions; changed = true; }
        if (typeof u.is_staff === "boolean" && u.is_staff !== state.auth.is_staff) { state.auth.is_staff = u.is_staff; changed = true; }
        if (typeof u.is_full_admin === "boolean" && u.is_full_admin !== state.auth.is_full_admin) { state.auth.is_full_admin = u.is_full_admin; changed = true; }
        if (changed) {
          await Store.setAuth(state.auth).catch(() => {});
          safeBgRender();
        }
      }
      if (u) state.meUsage = u;
    } catch {}
  }

  async function loadMobileServerAdmin(fetchRemote = false) {
    if (!isServerAdmin()) return;
    const sa = state.srvAdmin;
    sa.loading = true;
    sa.err = "";
    safeBgRender();
    try {
      const reqBr = getSelectedSrvBranch();
      const qs = `?branch=${encodeURIComponent(reqBr)}${fetchRemote ? "&fetch=1" : ""}`;
      const [uRes, mRes, mbRes] = await Promise.all([
        api(`/sync/v1/admin/updates/status${qs}`),
        api("/sync/v1/admin/mail-proxy").catch(() => null),
        api("/sync/v1/admin/mobile-access").catch(() => null),
      ]);
      sa.status = uRes || null;
      if (!sa.branch && uRes && uRes.branch && !uRes.detached) {
        sa.branch = normalizeSrvBranch(uRes.branch);
      }
      if (mRes) sa.mailProxy = mRes;
      if (mbRes && typeof mbRes.mobile_blocked === "boolean") sa.mobileBlocked = mbRes.mobile_blocked;
      if (uRes && uRes.fetch_error) sa.err = uRes.fetch_error;
      else sa.err = "";
    } catch (err) {
      sa.err = err.message || "Could not load server admin status.";
    } finally {
      sa.loading = false;
      safeBgRender();
    }
  }

  async function runMobileServerAdminAction(sub, payload, fallbackMsg) {
    if (!isServerAdmin()) return;
    const sa = state.srvAdmin;
    sa.busy = true;
    sa.err = "";
    sa.lastMsg = "";
    safeBgRender();
    try {
      const res = await api(`/sync/v1/admin/updates/${sub}`, {
        method: "POST",
        body: JSON.stringify(payload || {}),
      });
      const msg = (res && res.message) || fallbackMsg || "Done!";
      sa.lastMsg = msg;
      toast(msg);
      await loadMobileServerAdmin(false);
    } catch (err) {
      sa.err = err.message || "Server update failed.";
      toast(sa.err, true);
    } finally {
      sa.busy = false;
      safeBgRender();
    }
  }

  async function triggerMobileServerRestart() {
    if (!isServerAdmin()) return;
    if (!confirm("Restart the LifeLedger Sync Server now? Connected apps reconnect automatically in ~2–5 seconds.")) return;
    const sa = state.srvAdmin;
    sa.busy = true;
    sa.err = "";
    safeBgRender();
    try {
      await api("/sync/v1/admin/updates/restart", { method: "POST", body: "{}" });
      sa.lastMsg = "Restarting server… checking health shortly.";
      toast("Restarting server…");
      let tries = 0;
      const poll = async () => {
        tries += 1;
        const ok = await fetchHealth();
        if (ok) {
          sa.busy = false;
          sa.lastMsg = `Server back online (v${(state.serverHealth && state.serverHealth.version) || "?"})!`;
          toast(sa.lastMsg);
          await loadMobileServerAdmin(false);
          return;
        }
        if (tries < 10) setTimeout(poll, 1200);
        else {
          sa.busy = false;
          sa.err = "Server is still restarting or unreachable. Tap Refresh in a moment.";
          safeBgRender();
        }
      };
      setTimeout(poll, 2200);
    } catch (err) {
      sa.busy = false;
      sa.err = err.message || "Restart failed.";
      toast(sa.err, true);
      safeBgRender();
    }
  }

  function handleMobileServerZipUpload(file) {
    if (!file || !isServerAdmin()) return;
    if (!String(file.name || "").toLowerCase().endsWith(".zip")) {
      toast("Please choose a .zip server update package.", true);
      return;
    }
    if (!confirm(`Apply server update package "${file.name}"? A SQLite backup runs first; data/, .env, *.db*, and *.log stay safe.`)) return;
    const reader = new FileReader();
    reader.onload = async () => {
      await runMobileServerAdminAction("upload-zip", { zip_base64: String(reader.result || "") }, `Applied ${file.name}!`);
    };
    reader.onerror = () => toast("Could not read selected .zip file.", true);
    reader.readAsDataURL(file);
  }

  function getFitnessMode() {
    const local = localStorage.getItem("ll_m_fitness_nav_mode");
    if (local) return local;
    const hit = tbl("settings").find((r) => r.key === "fitness_nav_mode");
    return (hit && hit.value) ? String(hit.value) : "combined";
  }

  function sFlag(k, fallback = "true") {
    const hit = tbl("settings").find((r) => r.key === k);
    return hit && hit.value !== undefined && hit.value !== null && String(hit.value) !== ""
      ? String(hit.value)
      : fallback;
  }

  function ensureValidTab() {
    if (["data", "mydata", "mail", "checkin", "calendar", "planner", "work", "school", "vehicles", "invest", "shopping", "analytics", "everything", "divisions", "dg_rounds", "dg_bag", "dg_pbs", "dg_live", "run_log", "run_shoes", "run_pbs", "money", "bills", "goals", "tasks", "routines", "meds", "wellness", "workouts", "health", "today", "more"].includes(state.tab)) return;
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
    if (readPref("privacy_blur", "0") === "1") return "••••";
    const sym = readPref("currency_sym", "$");
    const n = Number(v || 0);
    const abs = Math.abs(n);
    const compact = readPref("compact_nums", "0") === "1";
    let s;
    if (compact && abs >= 1000000) s = (abs / 1000000).toFixed(2).replace(/\.00$/, "") + "M";
    else if (compact && abs >= 1000) s = (abs / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    else s = abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (n < 0) return `-${sym}${s}`;
    if (signed && n > 0) return `+${sym}${s}`;
    return `${sym}${s}`;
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

  /* Universal Temporary Form Draft Auto-Save (24h localStorage TTL, zero server upload) */
  const M_DRAFT_PREFIX = "ll_m_draft_v1_";
  const M_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
  let _lastMSheetSubmit = { id: "", ts: 0 };
  let _restoringMDraft = false;

  function _isMDraftEligible(form) {
    if (!form || !form.id || form.dataset.noDraft === "1") return false;
    if (form.querySelector('input[type="password"]')) return false;
    if (/auth|login|register|unlock|recover|2fa|totp|otp|passkey|reset|wipe|del-acct|recgen|swmode|m-ma-|plaid-keys|plaid-paste|plaid-edit|teller|search|import|email-upd|tx-edit|credit-helper/i.test(form.id)) return false;
    const h = (form.closest(".m-sheet") && form.closest(".m-sheet").querySelector("h3") && form.closest(".m-sheet").querySelector("h3").textContent) || "";
    if (/^(edit|✎|delete|confirm|remove|unlock|lock|verify)/i.test(h.trim())) return false;
    return true;
  }
  function _readMDraft(fid) {
    try {
      const raw = localStorage.getItem(M_DRAFT_PREFIX + fid);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || !obj.values || !obj.ts || (Date.now() - obj.ts > M_DRAFT_TTL_MS)) {
        localStorage.removeItem(M_DRAFT_PREFIX + fid);
        return null;
      }
      return obj;
    } catch { return null; }
  }
  function _clearMDraft(fid) { if (fid) try { localStorage.removeItem(M_DRAFT_PREFIX + fid); } catch {} }
  function _saveMDraft(form) {
    if (_restoringMDraft || !_isMDraftEligible(form)) return;
    const values = {};
    let hasAny = false;
    form.querySelectorAll("input, select, textarea").forEach((el) => {
      if (!el.name || el.type === "password" || el.type === "file" || el.type === "hidden" || el.type === "submit" || el.type === "button") return;
      if (el.type === "checkbox") values[el.name] = { __cb: true, checked: Boolean(el.checked) };
      else if (el.type === "radio") { if (el.checked) values[el.name] = { __rd: true, value: el.value }; }
      else {
        values[el.name] = el.value;
        if (String(el.value || "").trim() !== "" && el.tagName !== "SELECT") hasAny = true;
      }
    });
    if (hasAny || Object.keys(values).some((k) => values[k] && (values[k].__cb || values[k].__rd))) {
      try { localStorage.setItem(M_DRAFT_PREFIX + form.id, JSON.stringify({ values, ts: Date.now() })); } catch {}
    }
  }
  function _restoreMDraft(form) {
    if (!_isMDraftEligible(form)) return;
    const draft = _readMDraft(form.id);
    if (!draft) return;
    const vals = draft.values || {};
    const keys = Object.keys(vals);
    if (!keys.length) return;
    let changed = false;
    _restoringMDraft = true;
    try {
      if (vals.type !== undefined) {
        const tyEl = form.querySelector('[name="type"]');
        if (tyEl && typeof vals.type === "string" && tyEl.value !== vals.type) {
          tyEl.value = vals.type;
          tyEl.dispatchEvent(new Event("change", { bubbles: true }));
          changed = true;
        }
      }
      keys.forEach((k) => {
        if (k === "type") return;
        const v = vals[k];
        if (v && v.__cb) {
          const cb = form.querySelector(`input[type="checkbox"][name="${k.replace(/"/g, "")}"]`);
          if (cb && cb.checked !== Boolean(v.checked)) { cb.checked = Boolean(v.checked); changed = true; }
        } else if (v && v.__rd) {
          const rd = form.querySelector(`input[type="radio"][name="${k.replace(/"/g, "")}"][value="${String(v.value).replace(/"/g, "")}"]`);
          if (rd && !rd.checked) { rd.checked = true; rd.dispatchEvent(new Event("change", { bubbles: true })); changed = true; }
        } else {
          const el = form.querySelector(`[name="${k.replace(/"/g, "")}"]`);
          if (el && el.type !== "password" && el.type !== "file" && el.type !== "hidden" && el.value !== String(v ?? "")) {
            el.value = String(v ?? "");
            if (el.tagName === "SELECT") el.dispatchEvent(new Event("change", { bubbles: true }));
            changed = true;
          }
        }
      });
    } finally { _restoringMDraft = false; }
    if (!changed) return;
    const mins = Math.max(0, Math.round((Date.now() - Number(draft.ts || 0)) / 60000));
    const age = mins < 1 ? "just now" : mins < 60 ? `${mins}m ago` : `${Math.round(mins / 60)}h ago`;
    const banner = document.createElement("div");
    banner.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:8px;background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.42);font-size:12px";
    banner.innerHTML = `<span>📝 Restored draft (${esc(age)})</span><button type="button" style="background:none;border:none;color:#f87171;font-weight:700;cursor:pointer;padding:0" data-m-discard-draft="1">Discard</button>`;
    form.insertBefore(banner, form.firstChild);
    banner.querySelector("[data-m-discard-draft]").onclick = () => {
      _clearMDraft(form.id);
      form.reset();
      const tyEl = form.querySelector('[name="type"]');
      if (tyEl) tyEl.dispatchEvent(new Event("change", { bubbles: true }));
      banner.remove();
      toast("Draft discarded.");
    };
  }
  document.addEventListener("input", (e) => { const f = e.target && e.target.closest && e.target.closest("#m-modal-host form"); if (f) _saveMDraft(f); }, true);
  document.addEventListener("change", (e) => { const f = e.target && e.target.closest && e.target.closest("#m-modal-host form"); if (f) _saveMDraft(f); }, true);
  document.addEventListener("submit", (e) => { const f = e.target && e.target.closest && e.target.closest("#m-modal-host form"); if (f && f.id) _lastMSheetSubmit = { id: f.id, ts: Date.now() }; }, true);

  function openSheet(html) {
    const host = document.getElementById("m-modal-host");
    if (!host) return;
    host.innerHTML = `<div class="m-sheet" role="dialog" aria-modal="true"><div class="m-sheet-close-bar"><button type="button" class="m-sheet-x" id="m-sheet-x-close" aria-label="Close">×</button></div>${html}</div>`;
    host.classList.remove("hidden");
    const xBtn = document.getElementById("m-sheet-x-close");
    if (xBtn) xBtn.onclick = closeSheet;
    host.onclick = (e) => { if (e.target === host) closeSheet(); };
    const sForm = host.querySelector("form");
    if (sForm) queueMicrotask(() => { if (document.body.contains(sForm)) _restoreMDraft(sForm); });
  }

  function isTextInputFocused() {
    const el = document.activeElement;
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(el.isContentEditable);
  }

  function updateSyncChipInPlace() {
    const chip = document.getElementById("btn-top-sync");
    if (!chip) return;
    const dotCls = state.syncState === "ok" ? "ok" : state.syncState === "busy" ? "busy" : (state.syncState === "err" || state.syncState === "conflict") ? "err" : "";
    const chipTxt = state.syncBusy ? "…" : state.syncState === "conflict" ? "Conflict" : state.syncState === "offline" ? "Offline" : state.dirty ? "Dirty" : state.localRev ? `r${state.localRev}` : "Sync";
    chip.innerHTML = `<span class="m-dot ${dotCls}"></span><span>${esc(chipTxt)}</span>`;
  }

  function safeBgRender() {
    // NEVER wipe the DOM while the user is focused inside a text box, textarea, or select on mobile!
    if (isTextInputFocused()) {
      state._renderPending = true;
      updateSyncChipInPlace();
      return;
    }
    state._renderPending = false;
    render();
  }

  function closeSheet() {
    const host = document.getElementById("m-modal-host");
    if (!host) return;
    const f = host.querySelector("form");
    if (f && f.id && _lastMSheetSubmit.id === f.id && (Date.now() - _lastMSheetSubmit.ts) < 15000) {
      _clearMDraft(f.id);
      _lastMSheetSubmit = { id: "", ts: 0 };
    }
    host.classList.add("hidden");
    host.innerHTML = "";
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const host = document.getElementById("m-modal-host");
      if (host && !host.classList.contains("hidden")) closeSheet();
    }
  });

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
      if (data && data.pwa_version && data.pwa_version !== PWA_VERSION) {
        state.updateAvailable = true;
        state.versionWarning = `Server bundles Mobile PWA v${data.pwa_version} while this copy is v${PWA_VERSION}. Sync still works safely — reload/update when convenient.`;
      } else {
        state.versionWarning = "";
      }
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
        const u = me && me.user ? me.user : me;
        state.meUsage = u;
        if (u && u.role && state.auth && u.role !== state.auth.role) {
          state.auth.role = u.role;
          Store.setAuth(state.auth).catch(() => {});
        }
      } catch {}
      try {
        const bks = await api("/sync/v1/backups");
        state.cloudBackupsCount = Array.isArray(bks && bks.backups) ? bks.backups.length : 0;
        state.cloudMaxBackups = bks && bks.max_backups != null ? Number(bks.max_backups) : 3;
      } catch {}
      try {
        const rvs = await api("/sync/v1/blobs");
        state.cloudRevsCount = Array.isArray(rvs && rvs.blobs) ? rvs.blobs.length : (rvs && rvs.count != null ? Number(rvs.count) : null);
      } catch {}
    }
    if (state.screen === "app" && (state.tab === "analytics" || state.tab === "mydata")) render();
  }

  const IMPORTANT_SYNC_TABLES = new Set([
    "accounts", "transactions", "subscriptions", "goals", "holdings", "paystubs",
    "spark_entries", "disc_golf_rounds", "runs", "safe_items", "password_items",
  ]);
  const IMPORTANT_SYNC_FIELDS = new Set([
    "balance", "amount", "credit_limit", "target_amount", "current_amount", "shares",
    "avg_cost", "gross_pay", "net_pay", "total_score", "distance_mi", "ciphertext", "password",
  ]);
  // Only prompt the user when an encrypted password or vault secret clashes with no clear newer timestamp.
  // Everything else auto-merges silently with a backup + entry in the Sync Change Log.
  const CRITICAL_PROMPT_TABLES = new Set(["safe_items", "password_items"]);
  const CRITICAL_PROMPT_FIELDS = new Set(["ciphertext", "password"]);
  function getSyncChangeLog() {
    try { const arr = JSON.parse(localStorage.getItem("ll_m_sync_log") || "[]"); return Array.isArray(arr) ? arr : []; } catch { return []; }
  }
  function pushSyncChangeLog(entry) {
    try {
      const arr = getSyncChangeLog();
      arr.unshift({ at: new Date().toISOString(), ...entry });
      localStorage.setItem("ll_m_sync_log", JSON.stringify(arr.slice(0, 40)));
    } catch {}
  }
  function _syncNormRow(r) {
    if (!r || typeof r !== "object") return JSON.stringify(r);
    const copy = {};
    Object.keys(r).sort().forEach((k) => {
      if (k === "updated_at" || k === "last_synced_at") return;
      copy[k] = r[k];
    });
    return JSON.stringify(copy);
  }
  function _syncTs(r) {
    const raw = r && (r.updated_at || r.last_synced_at || r.completed_at || r.created_at || r.date);
    const ms = raw ? Date.parse(String(raw)) : 0;
    return Number.isFinite(ms) ? ms : 0;
  }
  function smartMergeSnapshots(localSnap, remoteSnap, preferSide = "newer") {
    const lt = (localSnap && localSnap.tables) || {};
    const rt = (remoteSnap && remoteSnap.tables) || {};
    const allNames = new Set([...Object.keys(lt), ...Object.keys(rt)]);
    const mergedTables = {};
    let addedFromRemote = 0, addedFromLocal = 0, autoResolved = 0, localWon = 0;
    const importantOverrides = [];
    let hasAmbiguous = false;

    allNames.forEach((tn) => {
      const lArr = Array.isArray(lt[tn]) ? lt[tn] : [];
      const rArr = Array.isArray(rt[tn]) ? rt[tn] : [];
      const isSettings = tn === "settings";
      const keyOf = (row) => isSettings ? `k:${row && row.key}` : (row && row.id != null ? `id:${row.id}` : `j:${_syncNormRow(row)}`);
      const lMap = new Map();
      const rMap = new Map();
      lArr.forEach((r) => lMap.set(keyOf(r), r));
      rArr.forEach((r) => rMap.set(keyOf(r), r));
      const out = [];
      const seen = new Set();
      rMap.forEach((rRow, k) => {
        seen.add(k);
        if (!lMap.has(k)) {
          out.push(rRow);
          addedFromRemote++;
          return;
        }
        const lRow = lMap.get(k);
        if (_syncNormRow(lRow) === _syncNormRow(rRow)) {
          out.push(rRow);
          return;
        }
        // Row differs on both sides — compare timestamps & importance
        const lTs = _syncTs(lRow), rTs = _syncTs(rRow);
        const winner = preferSide === "local" ? "local" : preferSide === "remote" ? "remote" : (lTs && rTs && lTs !== rTs ? (lTs > rTs ? "local" : "remote") : "local");
        const diffs = [];
        const fKeys = new Set([...Object.keys(lRow || {}), ...Object.keys(rRow || {})]);
        fKeys.forEach((fk) => {
          if (fk === "updated_at" || fk === "last_synced_at") return;
          if (JSON.stringify(lRow[fk]) !== JSON.stringify(rRow[fk])) {
            diffs.push({ field: fk, local: lRow[fk], remote: rRow[fk] });
          }
        });
        const isImpTable = IMPORTANT_SYNC_TABLES.has(tn);
        const isImpField = diffs.some((d) => IMPORTANT_SYNC_FIELDS.has(d.field));
        const isCriticalClash = CRITICAL_PROMPT_TABLES.has(tn) && diffs.some((d) => CRITICAL_PROMPT_FIELDS.has(d.field));
        const tsAmbiguous = !(lTs && rTs && Math.abs(lTs - rTs) > 1000);
        if (winner === "local") localWon++;
        if (isImpTable && isImpField) {
          importantOverrides.push({
            table: tn,
            id: isSettings ? rRow.key : rRow.id,
            label: String(lRow.name || rRow.name || lRow.merchant || rRow.merchant || lRow.title || rRow.title || `${tn} #${rRow.id || ""}`),
            winner,
            ambiguous: isCriticalClash && tsAmbiguous,
            diffs: diffs.slice(0, 4),
            overridden_backup: winner === "local" ? rRow : lRow,
          });
          if (isCriticalClash && tsAmbiguous) hasAmbiguous = true;
        } else {
          autoResolved++;
        }
        out.push(winner === "local" ? lRow : rRow);
      });
      lMap.forEach((lRow, k) => {
        if (!seen.has(k)) {
          out.push(lRow);
          addedFromLocal++;
        }
      });
      mergedTables[tn] = out;
    });

    const schemaV = Math.max(Number(localSnap && localSnap.schema_version || 0), Number(remoteSnap && remoteSnap.schema_version || 0)) || LOCAL_SCHEMA_VERSION;
    const summaryParts = [];
    if (addedFromRemote) summaryParts.push(`+${addedFromRemote} from server`);
    if (addedFromLocal) summaryParts.push(`+${addedFromLocal} kept local`);
    if (autoResolved) summaryParts.push(`${autoResolved} minor updated`);
    if (importantOverrides.length) summaryParts.push(`${importantOverrides.length} important backed up`);
    return {
      merged: { ...(remoteSnap || {}), schema_version: schemaV, tables: mergedTables },
      addedFromRemote,
      addedFromLocal,
      autoResolved,
      localWon,
      importantOverrides,
      hasAmbiguous,
      summary: summaryParts.length ? summaryParts.join(" • ") : "Already in sync",
    };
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
      if (!force && !state.dirty && state.snapshot && remoteRev === state.localRev) {
        state.auth.last_sync_at = new Date().toISOString();
        await Store.setAuth(state.auth);
        state.syncState = "ok";
        state.syncMsg = `Up to date (r${remoteRev})`;
        return true;
      }
      const dec = await Crypto.decryptBlob(res.blob, { user_id: state.auth.user_id, blob_type: "snapshot" });
      if (!force && state.dirty && state.snapshot && remoteRev > state.localRev) {
        // Smart auto-merge: combine non-conflicting changes silently, back up & log overrides,
        // and only prompt if an important financial/security field has an ambiguous clash!
        const prevLocalRev = state.localRev;
        const m = smartMergeSnapshots(state.snapshot, dec, "newer");
        try { localStorage.setItem("ll_m_pre_merge_backup_meta", JSON.stringify({ at: new Date().toISOString(), remoteRev, localRev: prevLocalRev, summary: m.summary })); } catch {}
        try {
          if (Store.setPreMergeBackup && Crypto.encryptBlob) {
            const bakEnc = await Crypto.encryptBlob(state.snapshot, { user_id: state.auth.user_id, blob_type: "pre_merge_backup", rev: prevLocalRev });
            await Store.setPreMergeBackup(bakEnc);
          }
        } catch {}
        if (m.hasAmbiguous) {
          pushSyncChangeLog({ remoteRev, localRev: prevLocalRev, action: "prompted", summary: m.summary, overrides: m.importantOverrides });
          state.syncState = "conflict";
          state.conflictRemoteRev = remoteRev;
          state.lastMergePreview = m;
          state.syncMsg = `Needs review: ${m.importantOverrides.filter((o) => o.ambiguous).length} vault/password clash(es) vs r${remoteRev}.`;
          if (!silent) showConflictSheet(remoteRev);
          return false;
        }
        state.snapshot = m.merged;
        if (isMobilePlaidSyncEnabled() || getMobileSetting("plaid_sync_keys_e2ee", "0") === "true") {
          try { const rb = _getMobileSnapSetting(dec, "plaid_e2ee_bundle"); if (rb) mergeMobilePlaidSyncBundle(JSON.parse(rb)); } catch {}
        }
        state.localRev = remoteRev;
        await saveEncryptedLocalSnapshot();
        pushSyncChangeLog({ remoteRev, localRev: prevLocalRev, action: "auto_merged", summary: m.summary, overrides: m.importantOverrides });
        let pushed = true;
        if (m.addedFromLocal > 0 || m.localWon > 0) {
          state.syncBusy = false;
          pushed = await pushLocalToServer({ overwrite: true, silent: true });
        } else {
          state.dirty = false;
          await clearPendingOps();
          state.auth.last_rev = remoteRev;
          state.auth.last_sync_at = new Date().toISOString();
          await Store.setAuth(state.auth);
          state.syncState = "ok";
          state.syncMsg = `Merged r${remoteRev}`;
        }
        if (!silent) {
          toast(`Auto-merged (${m.summary})${m.importantOverrides.length ? " — logged & backed up" : " ✓"}`);
        }
        return pushed;
      }
      const remSchema = Number(dec && dec.schema_version || 0);
      if (remSchema && remSchema !== LOCAL_SCHEMA_VERSION) {
        state.versionWarning = remSchema > LOCAL_SCHEMA_VERSION
          ? `Note: synced data uses a newer schema (v${remSchema} vs mobile v${LOCAL_SCHEMA_VERSION}). Your data stays safe — update the app when convenient.`
          : `Note: synced data uses an older schema (v${remSchema} vs mobile v${LOCAL_SCHEMA_VERSION}). Compatible records loaded safely.`;
      } else if (!(state.serverHealth && state.serverHealth.pwa_version && state.serverHealth.pwa_version !== PWA_VERSION)) {
        state.versionWarning = "";
      }
      state.snapshot = dec;
      if (isMobilePlaidSyncEnabled() || _getMobileSnapSetting(dec, "plaid_sync_keys_e2ee") === "true" || _getMobileSnapSetting(dec, "plaid_sync_keys_e2ee") === "1") {
        try { const rb = _getMobileSnapSetting(dec, "plaid_e2ee_bundle"); if (rb) mergeMobilePlaidSyncBundle(JSON.parse(rb)); } catch {}
      }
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
      if (state.screen === "app") safeBgRender();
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
      if (isMobilePlaidSyncEnabled()) {
        setMobileSetting("plaid_e2ee_bundle", JSON.stringify(buildMobilePlaidSyncBundle()));
      } else {
        const sArr = state.snapshot && state.snapshot.tables && state.snapshot.tables.settings;
        if (Array.isArray(sArr)) {
          const ix = sArr.findIndex((r) => r && r.key === "plaid_e2ee_bundle");
          if (ix >= 0) sArr.splice(ix, 1);
        }
      }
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
        // Attempt smart auto-merge before bothering the user!
        state.syncBusy = false;
        const mergedOk = await pullLatestFromServer({ force: false, silent });
        if (mergedOk) return true;
        state.syncState = "conflict";
        state.conflictRemoteRev = remoteRev;
        state.syncMsg = `Needs review with server r${remoteRev}.`;
        return false;
      }
      state.syncState = navigator.onLine ? "err" : "offline";
      state.syncMsg = navigator.onLine ? err.message : "Saved locally (offline).";
      if (!silent) toast(state.syncMsg, navigator.onLine);
      return false;
    } finally {
      state.syncBusy = false;
      if (state.screen === "app") safeBgRender();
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
    if (readPref("auto_push_edits", "1") !== "1") return;
    if (navigator.onLine) pushLocalToServer({ silent: true }).catch(() => {});
    else { state.connState = "offline"; state.syncState = "offline"; state.syncMsg = "Saved locally (offline)"; render(); }
  }

  function getBackupStatus() {
    const lastIso = readPref("last_backup_at", "");
    const lastMs = lastIso ? Date.parse(lastIso) : 0;
    const daysAgo = lastMs ? Math.floor((Date.now() - lastMs) / 86400000) : null;
    const snoozeMs = Number(readPref("backup_snooze_until", "0") || 0);
    const muted = readPref("hide_backup_reminder", "0") === "1";
    const mobileOnly = !state.localRev || Number(state.localRev) === 0 || readPref("auto_push_edits", "1") !== "1";
    const hasData = Boolean(
      state.snapshot &&
      (tbl("transactions").length + tbl("accounts").length + tbl("reminders").length + tbl("medications").length + tbl("notes").length + tbl("disc_golf_rounds").length + tbl("runs").length) > 0
    );
    const overdue = daysAgo === null || daysAgo >= 14;
    const showCard = hasData && !muted && Date.now() >= snoozeMs && overdue;
    return { lastIso, daysAgo, muted, mobileOnly, hasData, overdue, showCard };
  }

  function exportDecryptedBackup() {
    if (!state.snapshot) { toast("No snapshot loaded yet.", true); return; }
    const jsonStr = JSON.stringify(state.snapshot, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const fname = `lifeledger-mobile-backup-${todayISO()}.json`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fname;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    const nowIso = new Date().toISOString();
    savePref("last_backup_at", nowIso);
    savePref("backup_snooze_until", "0");
    try {
      const log = readJsonPref("backup_log", []);
      const rowCount = Object.values((state.snapshot && state.snapshot.tables) || {}).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
      log.unshift({ at: nowIso, name: fname, bytes: blob.size || jsonStr.length, rows: rowCount });
      saveJsonPref("backup_log", log.slice(0, 30));
    } catch {}
    toast("Exported offline JSON backup ✓");
    if (state.screen === "app") safeBgRender();
  }

  function _fmtSyncVal(field, val) {
    if (field === "ciphertext" || field === "password") return "(encrypted)";
    const s = String(val);
    return s.length > 48 ? s.slice(0, 48) + "…" : s;
  }

  function openSyncChangeLogSheet() {
    const log = getSyncChangeLog();
    let bakMeta = null;
    try { bakMeta = JSON.parse(localStorage.getItem("ll_m_pre_merge_backup_meta") || "null"); } catch {}
    openSheet(`
      <h3>📋 Sync Change Log</h3>
      <div class="m-muted" style="font-size:12px">Smart merge keeps non-conflicting edits automatically, backs up overridden data, and records changes here so you can review or recover anytime.</div>
      ${bakMeta ? `<div class="m-banner ok" style="font-size:11.5px">Latest encrypted pre-merge backup: <strong>${esc(String(bakMeta.at || "").slice(0, 16).replace("T", " "))} UTC</strong> (r${esc(bakMeta.localRev)} vs r${esc(bakMeta.remoteRev)})</div>` : ""}
      ${log.length ? `<div style="display:flex;flex-direction:column;gap:8px;max-height:52vh;overflow-y:auto">
        ${log.slice(0, 25).map((e) => {
          const badge = e.action === "auto_merged" ? "Auto-merged" : e.action === "user_auto_merged" ? "Merged" : "Prompted";
          const ov = Array.isArray(e.overrides) ? e.overrides : [];
          return `<div class="m-card" style="padding:10px;font-size:11.5px;gap:4px">
            <div class="m-row" style="padding:0;border-bottom:none"><strong>${esc(badge)} (r${esc(e.localRev)} ↔ r${esc(e.remoteRev)})</strong><span class="m-muted">${esc(String(e.at || "").slice(0, 16).replace("T", " "))}</span></div>
            <div class="m-muted">${esc(e.summary || "—")}</div>
            ${ov.slice(0, 5).map((o) => `<div style="padding-top:3px;border-top:1px solid var(--border)"><strong>${esc(o.table)}: ${esc(o.label)}</strong> <span class="m-muted">(kept ${esc(o.winner)})</span>${(o.diffs || []).map((d) => `<div class="m-muted">${esc(d.field)}: phone <code>${esc(_fmtSyncVal(d.field, d.local))}</code> vs srv <code>${esc(_fmtSyncVal(d.field, d.remote))}</code></div>`).join("")}</div>`).join("")}
          </div>`;
        }).join("")}
      </div>` : `<div class="m-card" style="padding:12px;font-size:12px"><span class="m-muted">No auto-merges or overrides logged yet on this device.</span></div>`}
      <div class="m-btn-row">
        <button type="button" class="m-btn primary sm" id="btn-scl-export-bak">⬇ Export Pre-Merge Backup</button>
        ${log.length ? `<button type="button" class="m-btn danger sm" id="btn-scl-clear">Clear Log</button>` : ""}
      </div>
      <button type="button" class="m-btn sm" id="btn-scl-close">Close</button>
    `);
    document.getElementById("btn-scl-close").onclick = closeSheet;
    const clrBtn = document.getElementById("btn-scl-clear");
    if (clrBtn) clrBtn.onclick = () => { try { localStorage.removeItem("ll_m_sync_log"); } catch {} closeSheet(); toast("Sync log cleared ✓"); };
    const expBtn = document.getElementById("btn-scl-export-bak");
    if (expBtn) expBtn.onclick = async () => {
      try {
        if (!Store.getPreMergeBackup) return toast("Pre-merge backup unavailable.", true);
        const enc = await Store.getPreMergeBackup();
        if (!enc) return toast("No pre-merge backup stored yet.");
        if (!Crypto.isUnlocked()) return toast("Unlock your vault first to decrypt the backup.", true);
        const dec = await Crypto.decryptBlob(enc, { user_id: state.auth.user_id, blob_type: "pre_merge_backup" });
        const jsonStr = JSON.stringify(dec, null, 2);
        const blob = new Blob([jsonStr], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `lifeledger-pre-merge-backup-${todayISO()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        toast("Exported pre-merge backup ✓");
      } catch (err) { toast(err.message || "Failed to export backup.", true); }
    };
  }

  function showConflictSheet(remoteRev) {
    const localSync = (state.auth && state.auth.last_sync_at) ? String(state.auth.last_sync_at).slice(0, 16).replace("T", " ") + " UTC" : "—";
    const mp = state.lastMergePreview;
    const ambList = (mp && Array.isArray(mp.importantOverrides)) ? mp.importantOverrides.filter((o) => o.ambiguous) : [];
    openSheet(`
      <h3>⚠️ Encrypted Vault Clash Needs Review</h3>
      <div class="m-banner warn">All normal edits and financial changes auto-merge silently to the Sync Log, but <strong>${ambList.length || "1+"} encrypted password/vault record(s)</strong> changed on both devices without a clear newer timestamp. A backup of your phone copy has already been saved.</div>
      ${ambList.length ? `<div class="m-card" style="padding:10px;font-size:11.5px;gap:5px;max-height:180px;overflow-y:auto">
        ${ambList.slice(0, 8).map((o) => `<div><strong>${esc(o.table)}: ${esc(o.label)}</strong>${o.diffs.map((d) => `<div class="m-muted">${esc(d.field)}: phone <code>${esc(_fmtSyncVal(d.field, d.local))}</code> vs server <code>${esc(_fmtSyncVal(d.field, d.remote))}</code></div>`).join("")}</div>`).join("")}
      </div>` : `<div class="m-card" style="padding:10px;font-size:12px;gap:4px">
        <div class="m-row" style="padding:4px 0"><span class="m-muted">This Phone Base Rev</span><strong>r${esc(state.localRev)} (${state.pendingQueue.length} pending edit${state.pendingQueue.length === 1 ? "" : "s"})</strong></div>
        <div class="m-row" style="padding:4px 0"><span class="m-muted">Server Latest Rev</span><strong>r${esc(remoteRev)}</strong></div>
        <div class="m-row" style="padding:4px 0"><span class="m-muted">Last Synced</span><strong>${esc(localSync)}</strong></div>
      </div>`}
      ${mp ? `<button type="button" class="m-btn primary" id="cf-auto-merge">✨ Keep Newer &amp; Back Up Overridden</button>` : ""}
      <div class="m-btn-row">
        <button type="button" class="m-btn ${mp ? "" : "primary"}" id="cf-use-srv">Keep Server (r${esc(remoteRev)})</button>
        <button type="button" class="m-btn danger" id="cf-keep-mine">Keep This Phone</button>
      </div>
      <div id="cf-diff-area" class="hidden"></div>
      <button type="button" class="m-btn sm" id="cf-inspect">🔍 Unlock &amp; Compare Details</button>
      <button type="button" class="m-btn sm" id="cf-export">⬇ Export Local JSON First</button>
      <button type="button" class="m-btn sm" id="cf-close">Decide Later</button>
    `);
    document.getElementById("cf-export").onclick = exportDecryptedBackup;
    document.getElementById("cf-close").onclick = closeSheet;
    const autoBtn = document.getElementById("cf-auto-merge");
    if (autoBtn && mp) {
      autoBtn.onclick = async () => {
        closeSheet();
        state.snapshot = mp.merged;
        state.localRev = remoteRev;
        state.lastMergePreview = null;
        await saveEncryptedLocalSnapshot();
        pushSyncChangeLog({ remoteRev, localRev: state.localRev, action: "user_auto_merged", summary: mp.summary, overrides: mp.importantOverrides });
        const ok = await pushLocalToServer({ overwrite: true, silent: true });
        if (ok) toast(`Auto-merged (${mp.summary}) — overridden values backed up in Sync Log! ✓`);
      };
    }
    document.getElementById("cf-use-srv").onclick = async () => { closeSheet(); state.lastMergePreview = null; await pullLatestFromServer({ force: true }); };
    document.getElementById("cf-keep-mine").onclick = async () => { closeSheet(); state.lastMergePreview = null; await pushLocalToServer({ overwrite: true }); };
    document.getElementById("cf-inspect").onclick = async () => {
      const area = document.getElementById("cf-diff-area");
      area.classList.remove("hidden");
      area.innerHTML = `<form id="cf-pw-form" style="display:flex;gap:6px"><input class="m-input" type="password" id="cf-pw-inp" placeholder="Enter sync passphrase…" required style="min-height:38px;font-size:13px" /><button type="submit" class="m-btn primary sm">Compare</button></form>`;
      document.getElementById("cf-pw-form").onsubmit = async (e) => {
        e.preventDefault();
        const pw = document.getElementById("cf-pw-inp").value;
        try {
          await fetchKeystore();
          await Crypto.unlockWithPassphrase(pw, state.keystore, state.auth.user_id);
          const res = await api("/sync/v1/blobs/latest");
          const remSnap = await Crypto.decryptBlob(res.blob, { user_id: state.auth.user_id, blob_type: "snapshot" });
          const lt = (state.snapshot && state.snapshot.tables) || {};
          const rt = (remSnap && remSnap.tables) || {};
          const keys = [...new Set([...Object.keys(lt), ...Object.keys(rt)])].sort();
          const diffs = keys.map((k) => [k, (lt[k] || []).length, (rt[k] || []).length]).filter(([, a, b]) => a !== b);
          area.innerHTML = diffs.length
            ? `<div class="m-card" style="padding:9px;font-size:11.5px;gap:3px"><strong>Record Count Differences (Phone vs Server)</strong>${diffs.map(([k, a, b]) => `<div class="m-row" style="padding:2px 0"><span>${esc(k)}</span><span>${a} vs <strong>${b}</strong></span></div>`).join("")}</div>`
            : `<div class="m-banner ok" style="font-size:12px">Same table counts — individual fields or timestamps were edited.</div>`;
        } catch (err) {
          area.innerHTML = `<div class="m-banner err" style="font-size:12px">${esc(err.message)}</div>`;
        }
      };
    };
  }

  function openResetKeyArchiveSheet() {
    openSheet(`
      <h3>♻ Forgot Passphrase &amp; Recovery Key?</h3>
      <div class="m-banner warn" style="font-size:12px;line-height:1.45">
        <strong>Your old data is NOT destroyed on the server.</strong> The sync server will move your existing encrypted revisions, backups, attachments, and old keystore safely into <code>data/forgotten_vaults/</code> — so if you ever remember your passphrase or find your 24-word recovery key, it's still preserved.
      </div>
      <div class="m-muted" style="font-size:12px">This keeps your exact same username &amp; login password, wipes this phone's locked cache, and lets you create a brand-new encryption passphrase &amp; 24-word recovery key immediately.</div>
      <form id="m-reset-key-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label for="mrk-confirm">Type <code>RESET KEY</code> to confirm</label><input class="m-input" id="mrk-confirm" name="confirm_text" required autocomplete="off" autocapitalize="characters" placeholder="RESET KEY" /></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mrk-cancel">Cancel</button>
          <button type="submit" class="m-btn primary" id="mrk-go">Archive &amp; Start Fresh</button>
        </div>
      </form>
    `);
    document.getElementById("mrk-cancel").onclick = closeSheet;
    document.getElementById("m-reset-key-form").onsubmit = async (e) => {
      e.preventDefault();
      const confirm_text = (e.target.confirm_text.value || "").trim().toUpperCase();
      if (confirm_text !== "RESET KEY") { toast('Type "RESET KEY" exactly to continue.', true); return; }
      const goBtn = document.getElementById("mrk-go");
      goBtn.disabled = true; goBtn.textContent = "Archiving…";
      try {
        const res = await api("/sync/v1/keystore/reset-archive", {
          method: "POST",
          body: JSON.stringify({ confirm_text: "RESET KEY", reason: "mobile_forgotten_passphrase" }),
        });
        Crypto.lock();
        if (Store.clearEncryptedSnapshot) await Store.clearEncryptedSnapshot().catch(() => {});
        if (Store.clearDeviceKey) await Store.clearDeviceKey().catch(() => {});
        if (Store.clearSyncQueue) await Store.clearSyncQueue().catch(() => {});
        state.snapshot = null;
        state.pendingQueue = [];
        state.dirty = false;
        state.localRev = 0;
        state.keystoreExists = false;
        state.keystore = null;
        state.unlockMode = "pass";
        state.unlockErr = "";
        state.screen = "unlock";
        closeSheet();
        toast(`Archived ${res.archived_blobs || 0} rev(s) into forgotten_vaults/. Create your new passphrase!`);
        render();
      } catch (err) {
        goBtn.disabled = false; goBtn.textContent = "Archive & Start Fresh";
        toast(err.message, true);
      }
    };
  }

  function openWipeLocalSheet() {
    openSheet(`
      <h3>🗑 Wipe Local Phone Data Only</h3>
      <div class="m-muted" style="font-size:12.5px">Clears this phone's encrypted snapshot, offline queue, saved keys, and preferences. Your sync server account and synced data stay completely untouched.</div>
      <form id="m-wipe-local-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label for="mwl-confirm">Type <code>WIPE LOCAL</code> to confirm</label><input class="m-input" id="mwl-confirm" name="confirm_text" required autocomplete="off" autocapitalize="characters" placeholder="WIPE LOCAL" /></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mwl-cancel">Cancel</button>
          <button type="submit" class="m-btn danger">Wipe This Phone</button>
        </div>
      </form>
    `);
    document.getElementById("mwl-cancel").onclick = closeSheet;
    document.getElementById("m-wipe-local-form").onsubmit = async (e) => {
      e.preventDefault();
      if ((e.target.confirm_text.value || "").trim().toUpperCase() !== "WIPE LOCAL") { toast('Type "WIPE LOCAL" exactly.', true); return; }
      Crypto.lock();
      await Store.wipeAll().catch(() => {});
      try { Object.keys(localStorage).filter((k) => k.startsWith("ll_m_")).forEach((k) => localStorage.removeItem(k)); } catch {}
      try { if ("caches" in window) { const ks = await caches.keys(); await Promise.all(ks.filter((k) => k.startsWith("lifeledger-mobile-")).map((k) => caches.delete(k))); } } catch {}
      state.auth = null; state.snapshot = null; state.dirty = false; state.localRev = 0; state.pendingQueue = []; state.screen = "auth";
      closeSheet();
      toast("Local phone data completely wiped ✓");
      render();
    };
  }

  function openDeleteAccountSheet() {
    const uname = (state.auth && state.auth.username) || "";
    openSheet(`
      <h3>⚠ Delete Account &amp; Wipe All Data</h3>
      <div class="m-banner err" style="font-size:12px;line-height:1.45">
        <strong>Permanent &amp; Irreversible:</strong> Deletes your account, sessions, keystore, encrypted sync revisions, cloud backups, and attachments on the server, verifies <strong>0 rows remain</strong>, and wipes all local data from this phone.
      </div>
      <form id="m-del-acct-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label for="mda-pw">Current Account Password</label><input class="m-input" id="mda-pw" type="password" name="password" required autocomplete="current-password" placeholder="Enter your account password" /></div>
        <div class="m-field"><label for="mda-user">Confirm Exact Username (<code>${esc(uname)}</code>)</label><input class="m-input" id="mda-user" type="text" name="confirm_username" required autocomplete="off" autocapitalize="none" placeholder="${esc(uname)}" /></div>
        <div class="m-field"><label for="mda-confirm">Type <code>DELETE MY ACCOUNT</code></label><input class="m-input" id="mda-confirm" type="text" name="confirm_text" required autocomplete="off" autocapitalize="characters" placeholder="DELETE MY ACCOUNT" /></div>
        <label class="m-toggle-row" for="mda-arch"><input type="checkbox" class="m-row-check" id="mda-arch" name="include_archives" checked /><span>Also permanently delete any <code>forgotten_vaults/</code> archives</span></label>
        <label class="m-toggle-row" for="mda-ack"><input type="checkbox" class="m-row-check" id="mda-ack" required /><span>I understand my data will be permanently wiped and cannot be recovered.</span></label>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mda-cancel">Cancel</button>
          <button type="submit" class="m-btn danger" id="mda-go">Permanently Delete</button>
        </div>
      </form>
    `);
    document.getElementById("mda-cancel").onclick = closeSheet;
    document.getElementById("m-del-acct-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const goBtn = document.getElementById("mda-go");
      goBtn.disabled = true; goBtn.textContent = "Wiping…";
      try {
        const isSingle = (state.auth && state.auth.auth_mode) === "single_password" && Boolean(state.auth.auth_salt);
        const delBody = {
          confirm_username: f.confirm_username.value.trim(),
          confirm_text: f.confirm_text.value.trim(),
          include_archives: Boolean(f.include_archives && f.include_archives.checked),
        };
        if (isSingle) {
          const d = await Crypto.deriveLinkedKeys(f.password.value, state.auth.auth_salt, state.auth.auth_iters);
          delBody.auth_hash = d.auth_hash;
        } else {
          delBody.password = f.password.value;
        }
        const res = await api("/sync/v1/me/delete", {
          method: "POST",
          body: JSON.stringify(delBody),
        });
        Crypto.lock();
        await Store.wipeAll().catch(() => {});
        try { Object.keys(localStorage).filter((k) => k.startsWith("ll_m_")).forEach((k) => localStorage.removeItem(k)); } catch {}
        try { if ("caches" in window) { const ks = await caches.keys(); await Promise.all(ks.filter((k) => k.startsWith("lifeledger-mobile-")).map((k) => caches.delete(k))); } } catch {}
        state.auth = null; state.snapshot = null; state.dirty = false; state.localRev = 0; state.pendingQueue = [];
        state.authMsg = `Account "${res.deleted_username}" permanently deleted. Verified 0 rows remaining on server & device wiped.`;
        state.authErr = "";
        state.screen = "auth";
        closeSheet();
        render();
      } catch (err) {
        goBtn.disabled = false; goBtn.textContent = "Permanently Delete";
        toast(err.message, true);
      }
    };
  }

  function openRegenerateRecoverySheet() {
    const isSingle = (state.auth && state.auth.auth_mode) === "single_password" && Boolean(state.auth.auth_salt);
    openSheet(`
      <h3>🛟 Recovery Key</h3>
      <div class="m-muted" style="font-size:12px;line-height:1.45">For zero-knowledge security, your original recovery key is <strong>never stored anywhere in plaintext</strong>. Re-enter your ${isSingle ? "account password" : "sync encryption passphrase"} below to generate a brand-new 32-character Recovery Key for your <strong>exact same data</strong>.</div>
      <div id="m-recgen-err" class="m-banner err hidden"></div>
      <form id="m-recgen-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>${isSingle ? "Account Password" : "Sync Encryption Passphrase"}</label><input class="m-input" type="password" id="m-recgen-pw" required autocomplete="current-password" placeholder="Enter your password" /></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="m-recgen-cancel">Cancel</button>
          <button type="submit" class="m-btn primary" id="m-recgen-go">Generate New Key</button>
        </div>
      </form>
    `);
    document.getElementById("m-recgen-cancel").onclick = closeSheet;
    document.getElementById("m-recgen-form").onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("m-recgen-err");
      const btn = document.getElementById("m-recgen-go");
      errBox.classList.add("hidden");
      btn.disabled = true; btn.textContent = "Verifying…";
      try {
        await fetchKeystore();
        const pw = document.getElementById("m-recgen-pw").value;
        let out;
        if (isSingle) {
          const d = await Crypto.deriveLinkedKeys(pw, state.auth.auth_salt, state.auth.auth_iters);
          out = await Crypto.regenerateRecoveryKeyWithVaultKey(d.vault_key, state.keystore, state.auth.user_id);
        } else {
          out = await Crypto.regenerateRecoveryKey(pw, state.keystore, state.auth.user_id);
        }
        await api("/sync/v1/keystore", { method: "PUT", body: JSON.stringify(out.keystore) });
        state.keystore = out.keystore;
        openSheet(`
          <h3>🛟 Save Your New 32-Char Recovery Key</h3>
          <div class="m-banner ok" style="font-size:12px">Old recovery key invalidated. Save this 32-character key somewhere safe offline.</div>
          <div class="m-rec-box" style="font-family:monospace;font-size:14px;letter-spacing:0.06em;text-align:center">${esc(out.recoveryKey)}</div>
          <div class="m-btn-row">
            <button type="button" class="m-btn" id="m-rec-copy">📋 Copy Key</button>
            <button type="button" class="m-btn primary" id="m-rec-ok">I Saved It</button>
          </div>
        `);
        document.getElementById("m-rec-copy").onclick = async () => {
          try { await navigator.clipboard.writeText(out.recoveryKey); toast("Recovery key copied!"); } catch { toast("Select & copy manually."); }
        };
        document.getElementById("m-rec-ok").onclick = closeSheet;
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove("hidden");
        btn.disabled = false; btn.textContent = "Generate New Key";
      }
    };
  }

  function openSwitchAuthModeSheet() {
    const curMode = (state.auth && state.auth.auth_mode) === "single_password" ? "single_password" : "two_password";
    const targetMode = curMode === "single_password" ? "two_password" : "single_password";
    openSheet(`
      <h3>⇄ Switch to ${targetMode === "single_password" ? "Single-Password Mode" : "Two-Password Mode"}</h3>
      <div class="m-banner ${targetMode === "single_password" ? "warn" : "ok"}" style="font-size:11.5px;line-height:1.45">
        ${targetMode === "single_password"
          ? "Convenient one-step login &amp; unlock. Risk: if your login password is compromised, your vault is too (2FA strongly recommended). Email resets still cannot recover your vault without your Recovery Key."
          : "Separates your server login password from your local-only Master Passkey for maximum protection if your login password is compromised."}
      </div>
      <div id="m-swmode-err" class="m-banner err hidden"></div>
      <form id="m-swmode-form" style="display:flex;flex-direction:column;gap:10px">
        ${curMode === "single_password" ? `
          <div class="m-field"><label>Current Single Password</label><input class="m-input" type="password" name="cur_password" required autocomplete="current-password" /></div>
        ` : `
          <div class="m-field"><label>Current Login Password</label><input class="m-input" type="password" name="cur_password" required autocomplete="current-password" /></div>
          <div class="m-field"><label>Current Master Passphrase</label><input class="m-input" type="password" name="cur_passkey" required autocomplete="current-password" /></div>
        `}
        ${targetMode === "single_password" ? `
          <div class="m-field"><label>New Single Password (min 8 chars)</label><input class="m-input" type="password" name="new_password" required minlength="8" autocomplete="new-password" /></div>
          <div class="m-field"><label>Confirm New Password</label><input class="m-input" type="password" name="new_password_confirm" required minlength="8" autocomplete="new-password" /></div>
        ` : `
          <div class="m-field"><label>New Login Password (min 8 chars)</label><input class="m-input" type="password" name="new_password" required minlength="8" autocomplete="new-password" /></div>
          <div class="m-field"><label>New Master Passphrase / PIN (10+ rec, 4+ min)</label><input class="m-input" type="password" name="new_passkey" required minlength="4" autocomplete="new-password" /></div>
        `}
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="m-swmode-cancel">Cancel</button>
          <button type="submit" class="m-btn primary" id="m-swmode-go">Switch Mode</button>
        </div>
      </form>
    `);
    document.getElementById("m-swmode-cancel").onclick = closeSheet;
    document.getElementById("m-swmode-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const errBox = document.getElementById("m-swmode-err");
      const btn = document.getElementById("m-swmode-go");
      errBox.classList.add("hidden");
      btn.disabled = true; btn.textContent = "Re-wrapping…";
      try {
        if (targetMode === "single_password" && f.new_password.value !== f.new_password_confirm.value) {
          throw new Error("New passwords do not match.");
        }
        await fetchKeystore();
        let curVaultKey = null;
        const payload = { target_mode: targetMode };
        if (curMode === "single_password") {
          const curD = await Crypto.deriveLinkedKeys(f.cur_password.value, state.auth.auth_salt, state.auth.auth_iters);
          payload.current_auth_hash = curD.auth_hash;
          curVaultKey = curD.vault_key;
        } else {
          payload.current_password = f.cur_password.value;
        }
        let newD = null; let newSalt = ""; const newIters = Crypto.PBKDF2_ITERS;
        if (targetMode === "single_password") {
          newSalt = Crypto.generateAuthSalt();
          newD = await Crypto.deriveLinkedKeys(f.new_password.value, newSalt, newIters);
          payload.new_auth_hash = newD.auth_hash;
          payload.new_auth_salt = newSalt;
          payload.new_auth_iters = newIters;
        } else {
          payload.new_password = f.new_password.value;
        }
        const updatedKs = await Crypto.rewrapCurrentKeystore({
          currentMode: curMode,
          currentPasskey: f.cur_passkey ? f.cur_passkey.value : "",
          currentVaultKey: curVaultKey,
          targetMode,
          newVaultKey: newD ? newD.vault_key : null,
          newPassphrase: f.new_passkey ? f.new_passkey.value : "",
          newSaltB64: newSalt,
          newIters,
          keystore: state.keystore,
          userId: state.auth.user_id,
        });
        payload.keystore = updatedKs;
        await api("/sync/v1/me/auth-mode", { method: "POST", body: JSON.stringify(payload) });
        state.keystore = updatedKs;
        state.auth.auth_mode = targetMode;
        state.auth.auth_salt = newSalt;
        state.auth.auth_iters = newIters;
        await Store.setAuth(state.auth);
        closeSheet();
        toast(`Switched to ${targetMode === "single_password" ? "Single-Password Mode" : "Two-Password Mode"} ✓`);
        render();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove("hidden");
        btn.disabled = false; btn.textContent = "Switch Mode";
      }
    };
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
      if (Number(t.is_transfer) === 1) return; // Exclude matched transfers & CC payments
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

  // Client-side cross-account transfer & credit-card payment matcher (mirrors backend/transfer_matcher.py)
  const TRANSFER_KWS = ["PAYMENT", "AUTOPAY", "TRANSFER", "THANK YOU", "ONLINE PMT", "CR CD", "CREDIT CRD", "CARD PMT", "XFER", "EPAY", "PAYOFF"];
  function txSignedCashflow(t, accTypeMap) {
    const amt = Math.abs(Number(t.amount || 0));
    if (amt < 0.005) return null;
    const ty = String(t.type || "").toLowerCase();
    const isLiab = LIABILITY_TYPES.has(String(accTypeMap[String(t.account_id)] || "").toLowerCase());
    if (["income", "deposit", "refund"].includes(ty)) return +amt;
    if (ty === "payment") return isLiab ? +amt : -amt;
    if (ty === "expense") return -amt;
    return null;
  }
  function txKwScore(t) {
    const hay = `${t.description || ""} ${t.merchant || ""} ${t.category || ""}`.toUpperCase();
    return TRANSFER_KWS.reduce((n, kw) => n + (hay.includes(kw) ? 1 : 0), 0);
  }
  function matchMobileTransfers(focusIds = null, dayWindow = 4) {
    const accTypeMap = {};
    tbl("accounts").forEach((a) => { accTypeMap[String(a.id)] = String(a.type || ""); });
    const unlinked = tbl("transactions").filter((t) => !Number(t.is_transfer) && !t.linked_transaction_id && t.account_id != null && t.account_id !== "");
    const parsed = new Map();
    const byCents = new Map();
    unlinked.forEach((t) => {
      const sig = txSignedCashflow(t, accTypeMap);
      const dtMs = Date.parse(String(t.date || "").slice(0, 10) + "T12:00:00Z");
      if (sig === null || Number.isNaN(dtMs)) return;
      parsed.set(String(t.id), { t, sig, day: Math.round(dtMs / 86400000), aid: String(t.account_id) });
      const cents = Math.round(Math.abs(sig) * 100);
      if (!byCents.has(cents)) byCents.set(cents, []);
      byCents.get(cents).push(String(t.id));
    });
    const focusSet = focusIds ? new Set(focusIds.map(String)) : null;
    const paired = new Set();
    let pairs = 0;
    for (const [idA, a] of parsed.entries()) {
      if (paired.has(idA) || (focusSet && !focusSet.has(idA))) continue;
      const cents = Math.round(Math.abs(a.sig) * 100);
      const cands = (byCents.get(cents) || []).filter((idB) => {
        if (idB === idA || paired.has(idB)) return false;
        const b = parsed.get(idB);
        return b && b.aid !== a.aid && Math.abs(a.sig + b.sig) <= 0.005 && Math.abs(a.day - b.day) <= dayWindow;
      });
      if (!cands.length) continue;
      let chosen = null;
      if (cands.length === 1) {
        chosen = cands[0];
      } else {
        const kwA = txKwScore(a.t);
        const scored = cands.map((idB) => ({ idB, kw: txKwScore(parsed.get(idB).t) + kwA, dd: Math.abs(a.day - parsed.get(idB).day) }))
          .sort((x, y) => (y.kw - x.kw) || (x.dd - y.dd));
        if (scored[0].kw > 0 && scored.filter((s) => s.kw === scored[0].kw).length === 1) chosen = scored[0].idB;
      }
      if (chosen) {
        const b = parsed.get(chosen);
        // Symmetric ambiguity guard: if `b` has multiple unlinked opposite-sign candidates,
        // require a clear keyword winner pointing back to `a` (never pair arbitrarily by order).
        if (cands.length === 1) {
          const rev = (byCents.get(cents) || []).filter((rid) => {
            if (rid === chosen || paired.has(rid)) return false;
            const r = parsed.get(rid);
            return r && r.aid !== b.aid && Math.abs(r.sig + b.sig) <= 0.005 && Math.abs(r.day - b.day) <= dayWindow;
          });
          if (rev.length > 1) {
            const kwB = txKwScore(b.t);
            const rScored = rev.map((rid) => ({ rid, kw: txKwScore(parsed.get(rid).t) + kwB, dd: Math.abs(b.day - parsed.get(rid).day) }))
              .sort((x, y) => (y.kw - x.kw) || (x.dd - y.dd));
            if (rScored[0].kw === 0 || rScored.filter((s) => s.kw === rScored[0].kw).length > 1 || rScored[0].rid !== idA) {
              continue;
            }
          }
        }
        a.t.is_transfer = 1; a.t.linked_transaction_id = b.t.id;
        b.t.is_transfer = 1; b.t.linked_transaction_id = a.t.id;
        paired.add(idA); paired.add(chosen); pairs += 1;
      }
    }
    return pairs;
  }
  function unlinkMobileTransfer(txId) {
    const txs = tbl("transactions");
    const tx = txs.find((x) => String(x.id) === String(txId));
    if (!tx) return false;
    const otherId = tx.linked_transaction_id;
    tx.is_transfer = 0; tx.linked_transaction_id = null;
    if (otherId != null) {
      const ot = txs.find((x) => String(x.id) === String(otherId));
      if (ot) { ot.is_transfer = 0; ot.linked_transaction_id = null; }
    }
    return true;
  }

  // Per-User Free Plaid Bank Sync (Local keys & tokens stay strictly in localStorage — NEVER stored on server or in snapshot!)
  function getMobilePlaidCfg() {
    try {
      const o = JSON.parse(localStorage.getItem("ll_m_plaid_cfg") || "{}");
      const env = ["production", "sandbox", "development"].includes(o.env) ? o.env : "production";
      return {
        client_id: String(o.client_id || "").trim(),
        secret: String(o.secret || "").trim(),
        env,
      };
    } catch { return { client_id: "", secret: "", env: "production" }; }
  }
  function saveMobilePlaidCfg(cfg) {
    try {
      const clean = {
        client_id: String((cfg && cfg.client_id) || "").trim(),
        secret: String((cfg && cfg.secret) || "").trim(),
        env: ["production", "sandbox", "development"].includes(cfg && cfg.env) ? cfg.env : "production",
      };
      localStorage.setItem("ll_m_plaid_cfg", JSON.stringify(clean));
    } catch {}
  }
  function getMobilePlaidEnrs() {
    try { const arr = JSON.parse(localStorage.getItem("ll_m_plaid_enrs") || "[]"); return Array.isArray(arr) ? arr : []; } catch { return []; }
  }
  function saveMobilePlaidEnrs(list) {
    try { localStorage.setItem("ll_m_plaid_enrs", JSON.stringify(list || [])); } catch {}
  }
  function isMobilePlaidSyncEnabled() {
    return getMobileSetting("plaid_sync_keys_e2ee", "0") === "1" || getMobileSetting("plaid_sync_keys_e2ee", "0") === "true";
  }
  function buildMobilePlaidSyncBundle() {
    const cfg = getMobilePlaidCfg();
    return {
      v: 1,
      updated_at: new Date().toISOString(),
      client_id: cfg.client_id || "",
      secret: cfg.secret || "",
      env: cfg.env || "production",
      enrollments: getMobilePlaidEnrs(),
    };
  }
  function mergeMobilePlaidSyncBundle(bundle) {
    if (!bundle || typeof bundle !== "object") return false;
    let changed = false;
    const curCfg = getMobilePlaidCfg();
    if ((!curCfg.client_id && bundle.client_id) || (!curCfg.secret && bundle.secret)) {
      saveMobilePlaidCfg({
        client_id: curCfg.client_id || bundle.client_id || "",
        secret: curCfg.secret || bundle.secret || "",
        env: curCfg.client_id ? curCfg.env : (bundle.env || "production"),
      });
      changed = true;
    }
    const curEnrs = getMobilePlaidEnrs();
    const remEnrs = Array.isArray(bundle.enrollments) ? bundle.enrollments : [];
    for (const re of remEnrs) {
      if (!re || !re.access_token) continue;
      const dup = curEnrs.some((x) => x.access_token === re.access_token || (re.item_id && x.item_id === re.item_id));
      if (!dup) {
        curEnrs.push(re);
        changed = true;
      }
    }
    if (changed) saveMobilePlaidEnrs(curEnrs);
    return changed;
  }
  async function fetchMobilePlaidProxyConfig() {
    try {
      const headers = { "Accept": "application/json" };
      if (state.auth && state.auth.token) headers["Authorization"] = `Bearer ${state.auth.token}`;
      const r = await fetch("/api/plaid-proxy/config", { headers, cache: "no-store" });
      if (!r.ok) return { enabled: false, error: `HTTP ${r.status}` };
      return await r.json();
    } catch (err) {
      return { enabled: false, error: err.message || "Unreachable" };
    }
  }
  async function mobilePlaidReq(path, body = {}, accessToken = "") {
    const cfg = getMobilePlaidCfg();
    const headers = { "Content-Type": "application/json", "Accept": "application/json" };
    if (state.auth && state.auth.token) headers["Authorization"] = `Bearer ${state.auth.token}`;
    if (accessToken) headers["X-Plaid-Access-Token"] = accessToken;
    // Always send user's own free Plaid keys when saved locally (0 host quota used, never stored on server!)
    if (cfg.client_id && cfg.secret) {
      headers["X-Plaid-Client-Id"] = cfg.client_id;
      headers["X-Plaid-Secret"] = cfg.secret;
      headers["X-Plaid-Env"] = cfg.env || "production";
    }
    const r = await fetch(`/api/plaid-proxy${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body || {}),
      cache: "no-store",
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const code = String((data && data.error_code) || "");
      const msg = (data && (data.error_message || data.display_message || (typeof data.error === "string" ? data.error : data.error && data.error.message))) || `HTTP ${r.status}`;
      const e = new Error(msg);
      e.status = r.status;
      e.code = code;
      e.needs_relink = ["ITEM_LOGIN_REQUIRED", "INVALID_ACCESS_TOKEN", "ITEM_NOT_FOUND"].includes(code);
      throw e;
    }
    return data;
  }
  function loadPlaidLinkWidget() {
    if (window.Plaid) return Promise.resolve(window.Plaid);
    return new Promise((resolve, reject) => {
      const ex = document.getElementById("ll-m-plaid-js");
      if (ex) {
        ex.addEventListener("load", () => window.Plaid ? resolve(window.Plaid) : reject(new Error("Plaid Link failed to initialize.")));
        ex.addEventListener("error", () => reject(new Error("Could not load Plaid Link widget.")));
        return;
      }
      const s = document.createElement("script");
      s.id = "ll-m-plaid-js";
      s.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
      s.async = true;
      s.onload = () => window.Plaid ? resolve(window.Plaid) : reject(new Error("Plaid Link failed to initialize."));
      s.onerror = () => reject(new Error("Could not load Plaid Link widget (use Paste Token instead)."));
      document.head.appendChild(s);
    });
  }
  function _mapMobilePlaidType(pType, pSubtype) {
    const t = String(pType || "").toLowerCase();
    const st = String(pSubtype || "").toLowerCase();
    if (t === "credit" || st.includes("credit")) return "credit_card";
    if (t === "loan") {
      if (st.includes("student")) return "student_loan";
      if (st.includes("auto")) return "car_loan";
      if (st.includes("mortgage")) return "mortgage";
      return "loan";
    }
    if (t === "investment") return "brokerage";
    if (st.includes("saving") || st.includes("money market") || st.includes("cd")) return "savings";
    return "checking";
  }
  function _matchMobilePlaidCategory(desc, merchant, txType, rules) {
    if (txType === "income") return "Income";
    if (txType === "payment") return "Credit Card Payment";
    const hay = `${desc || ""} ${merchant || ""}`.toLowerCase();
    for (const rl of (rules || [])) {
      const pat = String(rl.pattern || rl.keyword || rl.match_text || "").trim().toLowerCase();
      const cat = String(rl.category || rl.target_category || "").trim();
      if (pat && cat && hay.includes(pat)) return cat;
    }
    return "Other";
  }
  async function createMissingMobilePlaidAccounts(ei) {
    if (!state.snapshot) { toast("Load or create your ledger first.", true); return; }
    const list = getMobilePlaidEnrs();
    const enr = list[ei];
    if (!enr) return;
    const accs = ensureTable("accounts");
    let created = 0;
    for (const a of (enr.accounts || [])) {
      if (a.local_account_id) continue;
      const nid = nextId(accs);
      const ltype = _mapMobilePlaidType(a.type, a.subtype);
      const name = a.last_four ? `${a.name} (••${a.last_four})` : a.name;
      accs.push({ id: nid, name, institution: enr.institution_name || "", type: ltype, balance: 0, last_four: a.last_four || "", mask: a.last_four || "", is_active: 1, is_demo: 0 });
      a.local_account_id = String(nid);
      a.sync_enabled = true;
      created += 1;
    }
    if (created) {
      saveMobilePlaidEnrs(list);
      await commitLocalEdit(`Added ${created} Plaid account(s) from ${enr.institution_name} ✓`);
    } else {
      toast("All accounts are already linked!");
    }
  }
  async function openMobilePlaidConnect() {
    const cfg = getMobilePlaidCfg();
    const hasOwn = Boolean(cfg.client_id && cfg.secret);
    const info = state.plaidProxyInfo || await fetchMobilePlaidProxyConfig();
    state.plaidProxyInfo = info;
    if (hasOwn && info && info.allow_user_keys === false) {
      toast("Per-user Plaid relay is disabled by the server admin.", true); return;
    }
    if (!hasOwn && !(info && info.can_use_shared)) {
      toast("Paste your own free Plaid keys below (10 free banks at dashboard.plaid.com/signup) or ask admin for Shared Plaid Key access.", true);
      render(); return;
    }
    try {
      toast("Opening Plaid Link…");
      const lt = await mobilePlaidReq("/link/token/create", {
        client_name: "LifeLedger Mobile",
        language: "en",
        country_codes: ["US"],
        user: { client_user_id: "ll_mobile_local" },
        products: ["transactions"],
      });
      if (!lt || !lt.link_token) { toast("Plaid did not return a link_token.", true); return; }
      const Plaid = await loadPlaidLinkWidget();
      Plaid.create({
        token: lt.link_token,
        onSuccess: async (publicToken, metadata) => {
          try {
            const ex = await mobilePlaidReq("/item/public_token/exchange", { public_token: publicToken });
            const tok = String(ex.access_token || "").trim();
            if (!tok) throw new Error("No access_token returned.");
            const accResp = await mobilePlaidReq("/accounts/get", {}, tok);
            const rawAccs = Array.isArray(accResp.accounts) ? accResp.accounts : [];
            const inst = (metadata && metadata.institution && metadata.institution.name) || "Connected Bank";
            const enrs = getMobilePlaidEnrs();
            enrs.push({
              id: `pl_${Date.now()}`,
              institution_name: inst,
              access_token: tok,
              item_id: String(ex.item_id || (accResp.item && accResp.item.item_id) || ""),
              sync_cursor: "",
              status: "active",
              last_error: "",
              accounts: rawAccs.map((a) => ({
                account_id: String(a.account_id || ""),
                name: String(a.name || a.official_name || "Account"),
                type: String(a.type || ""),
                subtype: String(a.subtype || ""),
                last_four: String(a.mask || ""),
                sync_enabled: true,
                local_account_id: "",
                last_synced_at: "",
              })).filter((a) => a.account_id),
            });
            saveMobilePlaidEnrs(enrs);
            toast(`Connected ${inst} (${rawAccs.length} account(s))! Tap + Add Missing below.`);
            render();
          } catch (err) { toast(err.message, true); }
        },
        onExit: (err) => { if (err && err.error_message) toast(err.error_message, true); },
      }).open();
    } catch (err) { toast(err.message, true); }
  }
  function openMobilePlaidPasteTokenSheet() {
    openSheet(`
      <h3>Paste Plaid Access Token</h3>
      <form id="m-plaid-paste-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-muted" style="font-size:12px">Token stays strictly in this phone's localStorage and is never stored on the server.</div>
        <div><label class="m-label">Institution Name</label><input class="m-input" name="inst" placeholder="e.g. Chase, Discover" /></div>
        <div><label class="m-label">Plaid Access Token</label><input class="m-input" name="token" placeholder="access-production-..." required autocomplete="off" /></div>
        <button type="submit" class="m-btn primary">Connect Token</button>
      </form>
    `);
    document.getElementById("m-plaid-paste-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const instIn = ev.target.inst.value.trim();
      const tok = ev.target.token.value.trim();
      if (!tok) return;
      try {
        const accResp = await mobilePlaidReq("/accounts/get", {}, tok);
        const rawAccs = Array.isArray(accResp.accounts) ? accResp.accounts : [];
        const inst = instIn || "Connected Bank";
        const enrs = getMobilePlaidEnrs();
        enrs.push({
          id: `pl_${Date.now()}`,
          institution_name: inst,
          access_token: tok,
          item_id: String((accResp.item && accResp.item.item_id) || ""),
          sync_cursor: "",
          status: "active",
          last_error: "",
          accounts: rawAccs.map((a) => ({
            account_id: String(a.account_id || ""),
            name: String(a.name || a.official_name || "Account"),
            type: String(a.type || ""),
            subtype: String(a.subtype || ""),
            last_four: String(a.mask || ""),
            sync_enabled: true,
            local_account_id: "",
            last_synced_at: "",
          })).filter((a) => a.account_id),
        });
        saveMobilePlaidEnrs(enrs);
        closeSheet();
        toast(`Connected ${inst} (${rawAccs.length} account(s))!`);
        render();
      } catch (err) { toast(err.message, true); }
    };
  }
  function openMobilePlaidEditSheet(ei) {
    const enrs = getMobilePlaidEnrs();
    const enr = enrs[ei];
    if (!enr) return;
    const localAccs = tbl("accounts");
    const accs = enr.accounts || [];
    const unmapped = accs.filter((a) => !a.local_account_id).length;
    openSheet(`
      <h3>✎ Edit ${esc(enr.institution_name || "Plaid Bank")}</h3>
      <form id="m-plaid-edit-form" style="display:flex;flex-direction:column;gap:10px">
        <div><label class="m-label">Bank Name</label><input class="m-input" name="inst_name" value="${esc(enr.institution_name || "")}" required /></div>
        ${enr.last_error ? `<div class="m-banner warn" style="font-size:11.5px">${esc(enr.last_error)}</div>` : ""}
        <div class="m-label">Accounts (${accs.length})</div>
        ${accs.map((a, ai) => `
          <div style="border:1px solid var(--border);border-radius:10px;padding:8px 10px;display:flex;flex-direction:column;gap:6px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <label class="m-toggle-row" style="padding:0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" data-m-plaid-tog="${ei}|${ai}" ${a.sync_enabled ? "checked" : ""} /><strong>${esc(a.name)} ${a.last_four ? `••${esc(a.last_four)}` : ""}</strong></label>
              <span class="m-muted" style="font-size:10.5px">${esc(a.subtype || a.type || "")}</span>
            </div>
            <select class="m-select" data-m-plaid-map="${ei}|${ai}" style="min-height:36px;font-size:12.5px">
              <option value="">— Map to local Money account —</option>
              ${localAccs.map((la) => `<option value="${la.id}" ${String(a.local_account_id) === String(la.id) ? "selected" : ""}>${esc(la.name)} (${esc(la.type)})</option>`).join("")}
            </select>
          </div>`).join("")}
        ${unmapped ? `<button type="button" class="m-btn primary sm" id="btn-m-pl-addmiss">+ Add ${unmapped} Missing Account${unmapped === 1 ? "" : "s"}</button>` : ""}
        <details style="font-size:12px">
          <summary style="cursor:pointer;font-weight:700">Replace Access Token / Relink</summary>
          <div style="margin-top:8px"><label class="m-label">New Plaid Access Token (optional)</label><input class="m-input" name="new_tok" placeholder="access-production-..." autocomplete="off" /></div>
        </details>
        <div class="m-btn-row">
          <button type="submit" class="m-btn primary">Save</button>
          <button type="button" class="m-btn" id="btn-m-pl-del" style="color:#f87171">Disconnect</button>
        </div>
      </form>
    `);
    const am = document.getElementById("btn-m-pl-addmiss");
    if (am) am.onclick = async () => { closeSheet(); await createMissingMobilePlaidAccounts(ei); };
    document.getElementById("btn-m-pl-del").onclick = async () => {
      if (!confirm(`Disconnect "${enr.institution_name}" from this phone? Historical transactions stay safe.`)) return;
      try { if (enr.access_token) await mobilePlaidReq("/item/remove", {}, enr.access_token); } catch {}
      saveMobilePlaidEnrs(getMobilePlaidEnrs().filter((_, i) => i !== ei));
      closeSheet(); toast("Bank disconnected."); render();
    };
    document.getElementById("m-plaid-edit-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const list = getMobilePlaidEnrs();
      const cur = list[ei];
      if (!cur) return;
      cur.institution_name = ev.target.inst_name.value.trim() || cur.institution_name;
      const newTok = ev.target.new_tok ? ev.target.new_tok.value.trim() : "";
      if (newTok) {
        try {
          const accResp = await mobilePlaidReq("/accounts/get", {}, newTok);
          const rawAccs = Array.isArray(accResp.accounts) ? accResp.accounts : [];
          const byId = Object.fromEntries((cur.accounts || []).map((x) => [x.account_id, x]));
          cur.access_token = newTok;
          cur.sync_cursor = "";
          cur.status = "active";
          cur.last_error = "";
          cur.accounts = rawAccs.map((a) => {
            const aid = String(a.account_id || "");
            const old = byId[aid];
            return {
              account_id: aid,
              name: String(a.name || a.official_name || "Account"),
              type: String(a.type || ""),
              subtype: String(a.subtype || ""),
              last_four: String(a.mask || ""),
              sync_enabled: old ? old.sync_enabled : true,
              local_account_id: old ? old.local_account_id : "",
              last_synced_at: old ? old.last_synced_at : "",
            };
          }).filter((a) => a.account_id);
        } catch (err) { toast(err.message, true); return; }
      }
      saveMobilePlaidEnrs(list);
      closeSheet(); toast("Bank updated!"); render();
    };
  }
  // Developer toggles: smart context-aware form fields & sync-overwrite protection
  function _readDevFlag(key, fallback = false) {
    try {
      const local = localStorage.getItem("ll_m_" + key);
      if (local === "true" || local === "1") return true;
      if (local === "false" || local === "0") return false;
    } catch {}
    const row = tbl("settings").find((r) => r.key === key);
    if (row && row.value != null && row.value !== "") {
      return ["true", "1", "yes", "on"].includes(String(row.value).toLowerCase());
    }
    return fallback;
  }
  function isDevShowAllFormFields() { return _readDevFlag("dev_show_all_form_fields", false); }
  function isDevSyncOverwriteManual() { return _readDevFlag("dev_sync_allow_overwrite_manual", false); }
  function isDevMobileMailEnabled() { return _readDevFlag("dev_mobile_mail_enabled", false); }
  function isDevCreditHelperEnabled() { return _readDevFlag("dev_credit_sync_helper_enabled", false); }
  function isDevEverythingTabEnabled() { return _readDevFlag("dev_everything_tab_enabled", false); }
  function isDevDgGpsEnabled() { return _readDevFlag("dev_dg_gps_enabled", false); }
  function compareSemver(a, b) {
    const parse = (v) => {
      const s = String(v || "").trim().replace(/^v/i, "");
      const [core, pre] = s.split("-", 2);
      const nums = core.split(".").map((n) => parseInt(n, 10) || 0);
      while (nums.length < 3) nums.push(0);
      return { nums, pre: pre || "" };
    };
    const pa = parse(a), pb = parse(b);
    for (let i = 0; i < 3; i++) {
      if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] < pb.nums[i] ? -1 : 1;
    }
    if (pa.pre === pb.pre) return 0;
    if (!pa.pre) return 1;
    if (!pb.pre) return -1;
    return pa.pre < pb.pre ? -1 : 1;
  }

  async function checkMobileUpdatesFull({ checkGithub = true } = {}) {
    state.updCheckBusy = true;
    state.updCheckErr = "";
    safeBgRender();
    try {
      await fetchHealth();
      if (state.swReg && state.swReg.update) await state.swReg.update().catch(() => {});
      if (checkGithub && navigator.onLine) {
        const branch = readPref("upd_branch", "main") || "main";
        const ghBranch = branch === "main" ? "master" : branch;
        const url = `https://raw.githubusercontent.com/dylabp/Life_Ledger_Server/${encodeURIComponent(ghBranch)}/pwa/pwa_version.json`;
        const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const t = ctrl ? setTimeout(() => ctrl.abort(), 7000) : null;
        try {
          const r = await fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
          if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
          const j = await r.json();
          state.ghUpdateInfo = {
            branch,
            pwa_version: j.pwa_version || "",
            bundled_at: j.bundled_at || "",
            checked_at: new Date().toISOString(),
          };
          if (j.pwa_version && compareSemver(PWA_VERSION, j.pwa_version) < 0) {
            state.updateAvailable = true;
          }
        } catch (err) {
          state.updCheckErr = (err && err.name === "AbortError") ? "GitHub check timed out." : ((err && err.message) || "Could not check GitHub.");
        } finally {
          if (t) clearTimeout(t);
        }
      }
      state.lastUpdCheckAt = new Date().toISOString();
    } finally {
      state.updCheckBusy = false;
      if (state.screen === "app") safeBgRender();
    }
  }

  async function loadMobileChangelog() {
    state.mClBusy = true;
    safeBgRender();
    try {
      const r = await fetch("/sync/v1/changelog", { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      state.mChangelog = Array.isArray(d.entries) ? d.entries.slice(0, 8) : (Array.isArray(d.changelog) ? d.changelog.slice(0, 8) : []);
    } catch {
      state.mChangelog = [];
    } finally {
      state.mClBusy = false;
      if (state.screen === "app") safeBgRender();
    }
  }

  async function refreshMobileAppShell() {
    toast("Refreshing app shell (data stays safe)…");
    try {
      if (typeof caches !== "undefined" && caches.keys) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith("lifeledger-mobile-")).map((k) => caches.delete(k)));
      }
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
    } catch {}
    window.location.reload();
  }

  function isAutoUpdateCheck10mEnabled() { return _readDevFlag("auto_update_check_10m", true); }
  function scheduleMobileAutoUpdate10m() {
    if (window.__llMAutoUpdTimer) {
      clearInterval(window.__llMAutoUpdTimer);
      window.__llMAutoUpdTimer = null;
    }
    if (!isAutoUpdateCheck10mEnabled()) return;
    window.__llMAutoUpdTimer = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      await fetchHealth();
      const remotePwa = state.serverHealth && state.serverHealth.pwa_version;
      if (remotePwa && remotePwa !== PWA_VERSION && window.__llNotifiedPwaVer !== remotePwa) {
        window.__llNotifiedPwaVer = remotePwa;
        state.updateAvailable = true;
        const isBetaV = /beta/i.test(remotePwa);
        const isAlphaV = /alpha/i.test(remotePwa);
        const autoOn = isAlphaV
          ? readPref("dev_auto_update_alpha_enabled", "0") === "1"
          : isBetaV
            ? readPref("dev_auto_update_beta_enabled", "0") === "1"
            : readPref("auto_update_main_enabled", "0") === "1";
        if (autoOn) {
          toast(`Auto-updating mobile app to v${remotePwa}…`);
          setTimeout(() => refreshMobileAppShell(), 1200);
          return;
        }
        toast(`New app update v${remotePwa} available! Tap banner to update.`);
        safeBgRender();
      }
    }, 10 * 60 * 1000);
  }
  function computeMobileSubDisplay(s) {
    const baseAmt = Number(s.amount || 0);
    const isVar = Number(s.is_variable || 0) === 1 || s.is_variable === true;
    const hist = tbl("subscription_charges").filter((c) => String(c.subscription_id) === String(s.id));
    if (isVar && hist.length > 0) {
      const avg = Math.round((hist.reduce((acc, c) => acc + Number(c.amount || 0), 0) / hist.length) * 100) / 100;
      return { displayAmt: avg, isVar: true, isAvg: true, count: hist.length, baseAmt };
    }
    return { displayAmt: baseAmt, isVar, isAvg: false, count: hist.length, baseAmt };
  }
  function advanceMobileDueDate(dateIso, freq) {
    const d = new Date((dateIso || todayISO()).slice(0, 10) + "T12:00:00");
    if (Number.isNaN(d.getTime())) return todayISO();
    const f = String(freq || "monthly").toLowerCase();
    if (f === "weekly") d.setDate(d.getDate() + 7);
    else if (f === "biweekly") d.setDate(d.getDate() + 14);
    else if (f === "quarterly") d.setMonth(d.getMonth() + 3);
    else if (f === "semiannual") d.setMonth(d.getMonth() + 6);
    else if (f === "annual" || f === "yearly") d.setFullYear(d.getFullYear() + 1);
    else d.setMonth(d.getMonth() + 1);
    return d.toISOString().slice(0, 10);
  }
  function parseMobileCreditAlert(rawText) {
    const txt = String(rawText || "");
    const score = (txt.match(/\b([3-8]\d{2})\b/g) || []).map(Number).find((n) => n >= 300 && n <= 850) || null;
    const low = txt.toLowerCase();
    const bureau = low.includes("transunion") ? "transunion" : low.includes("equifax") ? "equifax" : "experian";
    const model = low.includes("vantage") ? "VantageScore 3.0" : (low.includes("fico 9") ? "FICO 9" : "FICO 8");
    const dateM = txt.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    const deltaM = txt.match(/\(([+-]\d{1,3})\)/);
    return { score, bureau, model, date: dateM ? dateM[1] : todayISO(), delta: deltaM ? deltaM[1] : "" };
  }
  function openCreditSyncHelperSheet() {
    openSheet(`
      <h3>★ Credit Monitoring Helper</h3>
      <div class="m-banner warn" style="font-size:11.5px">Equifax, Experian &amp; TransUnion don't offer free personal APIs (FCRA + business vetting required; Plaid Trial excludes Consumer Report). Use these free local helpers instead!</div>
      <form id="m-credit-helper-form" data-no-draft="1" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Paste Credit Alert Text</label><textarea class="m-textarea" name="alert_text" rows="3" placeholder="Your Experian FICO Score is 742 (+8)"></textarea></div>
        <button type="button" class="m-btn primary sm" id="btn-m-ch-parse">⚡ Parse &amp; Save Score</button>
        <div class="m-field"><label>Bulk CSV Lines (date,bureau,score,model)</label><textarea class="m-textarea" name="csv_lines" rows="2" placeholder="2026-12-01,experian,742,FICO 8"></textarea></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn sm" id="btn-m-ch-csv">⇪ Import Lines</button>
          <button type="button" class="m-btn sm" id="btn-m-ch-remind">🔔 Monthly Reminder</button>
        </div>
        <div class="m-muted" style="font-size:11px;text-align:center">Free official reports: <a href="https://www.annualcreditreport.com" target="_blank" rel="noopener">AnnualCreditReport.com</a></div>
        <button type="button" class="m-btn sm" id="btn-m-ch-close">Close</button>
      </form>
    `);
    document.getElementById("btn-m-ch-close").onclick = closeSheet;
    document.getElementById("btn-m-ch-parse").onclick = async () => {
      if (!state.snapshot) { toast("Load or create your ledger first.", true); return; }
      const f = document.getElementById("m-credit-helper-form");
      const p = parseMobileCreditAlert(f.alert_text.value);
      if (!p.score) { toast("No valid score (300–850) found in text.", true); return; }
      const arr = ensureTable("credit_scores");
      arr.push({ id: nextId(arr), date: p.date, bureau: p.bureau, score: p.score, model: p.model, source: "Alert Text Parser", notes: p.delta ? `Change: ${p.delta}` : "", is_demo: 0 });
      f.alert_text.value = "";
      await commitLocalEdit(`Saved ${p.bureau.toUpperCase()} ${p.score} (${p.model}) ★`);
    };
    document.getElementById("btn-m-ch-csv").onclick = async () => {
      if (!state.snapshot) { toast("Load or create your ledger first.", true); return; }
      const f = document.getElementById("m-credit-helper-form");
      const lines = String(f.csv_lines.value || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const arr = ensureTable("credit_scores");
      let added = 0;
      for (const ln of lines) {
        const parts = ln.split(",").map((s) => s.trim());
        const sc = parseInt(parts[2], 10);
        if (parts.length < 3 || Number.isNaN(sc) || sc < 300 || sc > 850) continue;
        arr.push({ id: nextId(arr), date: parts[0] || todayISO(), bureau: (parts[1] || "experian").toLowerCase(), score: sc, model: parts[3] || "FICO 8", source: "CSV Quick Import", is_demo: 0 });
        added += 1;
      }
      if (added) { f.csv_lines.value = ""; await commitLocalEdit(`Imported ${added} credit score(s) ★`); }
      else toast("No valid rows (expected: YYYY-MM-DD,bureau,score,model).", true);
    };
    document.getElementById("btn-m-ch-remind").onclick = async () => {
      if (!state.snapshot) { toast("Load or create your ledger first.", true); return; }
      const d = new Date(); d.setMonth(d.getMonth() + 1);
      const rems = ensureTable("reminders");
      rems.push({ id: nextId(rems), title: "Check free credit score (AnnualCreditReport / Experian)", due_date: d.toISOString().slice(0, 10), category: "Finance", is_done: 0, recurrence: "monthly", notes: "Paste alert text into Credit Monitoring Helper." });
      await commitLocalEdit("Monthly credit check reminder added 🔔");
    };
  }
  async function setDevFlag(key, val) {
    const str = val ? "true" : "false";
    try { localStorage.setItem("ll_m_" + key, str); } catch {}
    if (state.snapshot) {
      const s = ensureTable("settings");
      const hit = s.find((r) => r.key === key);
      if (hit) hit.value = str;
      else s.push({ key, value: str });
      const msg = key === "dev_show_all_form_fields"
        ? (val ? "Show all form fields: ON" : "Smart form fields restored")
        : key === "dev_mobile_mail_enabled"
          ? (val ? "Mobile Mail Client enabled (Dev Mode) ✉" : "Mobile Mail Client hidden.")
          : key === "dev_credit_sync_helper_enabled"
            ? (val ? "Credit Monitoring Helper enabled (Dev Beta) ★" : "Credit Monitoring Helper hidden.")
            : key === "dev_everything_tab_enabled"
              ? (val ? "Everything Archive tab enabled ∞" : "Everything Archive tab hidden.")
              : key === "dev_dg_gps_enabled"
                ? (val ? "Disc Golf GPS enabled (Dev Beta) 📍" : "Disc Golf GPS disabled.")
                : key === "auto_update_check_10m"
                ? (val ? "Auto-checking for updates every 10m 🔄" : "10m auto update check disabled.")
                : (val ? "Warning: sync can overwrite manual edits" : "Manual edits protected from sync 🔒");
      await commitLocalEdit(msg);
    } else {
      toast(val ? "Enabled locally." : "Disabled locally.");
    }
  }
  function isMobileAccountSyncLinked(accId) {
    const target = String(accId);
    const check = (enrs) => enrs.some((e) => (e.accounts || []).some((a) => String(a.local_account_id) === target));
    return check(getMobilePlaidEnrs()) || check(getMobileTellerEnrs());
  }
  function _isSyncedTxObj(tx) {
    if (!tx) return false;
    return ["plaid", "teller", "csv", "ofx", "qfx"].includes(String(tx.source || "").toLowerCase()) || Boolean(tx.external_id) || Number(tx.manual_override) === 1;
  }
  const MOBILE_ACCOUNT_TYPES = [
    ["checking", "Checking"],
    ["savings", "Savings"],
    ["deposit", "Deposit / Pending"],
    ["cash", "Cash Wallet"],
    ["roth_ira", "Roth IRA"],
    ["traditional_ira", "Traditional IRA"],
    ["brokerage", "Stock Brokerage"],
    ["401k", "401(k)"],
    ["crypto", "Crypto"],
    ["credit_card", "Credit Card"],
    ["pay_in_4", "Pay in 4 (BNPL)"],
    ["student_loan", "Student Loan"],
    ["car_loan", "Car Loan"],
    ["loan", "Personal / Other Loan"],
  ];

  function matchMobileLoanPayments(requireEnabled = true) {
    if (requireEnabled && readPref("exp_auto_loan_payment_enabled", "0") !== "1") return 0;
    const liabTypes = new Set(["credit_card", "pay_in_4", "student_loan", "car_loan", "auto_loan", "loan", "mortgage", "debt", "personal_loan"]);
    const kwList = ["LOAN", "AUTO", "CAR ", "VEHICLE", "FINANCE", "PAYMENT", "AUTOPAY", "ONLINE PMT", "PMT", "MORTGAGE", "STUDENT", "AFFIRM", "KLARNA", "AFTERPAY"];
    const accs = tbl("accounts");
    const accTypeById = {};
    for (const a of accs) accTypeById[Number(a.id)] = String(a.type || "").toLowerCase();
    const loans = accs.filter((a) => liabTypes.has(String(a.type || "").toLowerCase()) && Number(a.is_active ?? 1) !== 0 && Number(a.monthly_payment || 0) > 0);
    if (!loans.length) return 0;
    const txs = tbl("transactions");
    const genericCats = new Set(["", "other", "uncategorized", "transfer", "general"]);
    let count = 0;
    for (const tx of txs) {
      if (Number(tx.is_transfer || 0) === 1 || tx.linked_transaction_id || tx.to_account_id) continue;
      if (Number(tx.manual_override || 0) === 1) continue;
      const tp = String(tx.type || "").toLowerCase();
      if (tp !== "expense" && tp !== "payment") continue;
      const amt = Math.abs(Number(tx.amount || 0));
      if (amt < 0.01) continue;
      const aid = Number(tx.account_id || 0);
      const hay = `${tx.description || ""} ${tx.merchant || ""} ${tx.category || ""}`.toUpperCase();
      const cands = [];
      for (const ln of loans) {
        if (Number(ln.id) === aid) continue;
        const mp = Number(ln.monthly_payment || 0);
        if (Math.abs(amt - mp) > Math.max(0.05, mp * 0.005)) continue;
        let score = 0;
        for (const kw of kwList) if (hay.includes(kw)) score += 1;
        for (const src of [ln.name || "", ln.institution || ""]) {
          for (const w of String(src).toUpperCase().split(/[\s_-]+/)) {
            if (w.length >= 3 && !["THE", "AND", "FOR", "LOAN", "BANK", "CARD", "AUTO"].includes(w) && hay.includes(w)) score += 3;
          }
        }
        cands.push({ loan: ln, score });
      }
      if (!cands.length) continue;
      let chosen = null;
      if (cands.length === 1) {
        const lType = String(cands[0].loan.type || "").toLowerCase();
        if (lType === "credit_card") {
          if (cands[0].score > 0) chosen = cands[0].loan;
        } else if (cands[0].score > 0) {
          chosen = cands[0].loan;
        }
      } else {
        cands.sort((a, b) => b.score - a.score);
        if (cands[0].score > 0 && cands[0].score > cands[1].score) chosen = cands[0].loan;
      }
      if (!chosen) continue;
      tx.type = "payment";
      tx.to_account_id = Number(chosen.id);
      if (genericCats.has(String(tx.category || "").trim().toLowerCase())) tx.category = "Debt & Loan Payment";
      const tag = `[Auto-matched payment → ${chosen.name}]`;
      if (!String(tx.notes || "").includes(tag)) tx.notes = `${String(tx.notes || "").trim()} ${tag}`.trim();
      count++;
    }
    return count;
  }

  async function syncMobilePlaidAll() {
    if (!state.snapshot) { toast("Load or create your ledger first.", true); return; }
    const enrs = getMobilePlaidEnrs();
    if (!enrs.length) { toast("No Plaid banks connected on this phone yet.", true); return; }
    const txs = ensureTable("transactions");
    const accsTbl = tbl("accounts");
    const rules = tbl("category_rules");
    const allowOverwrite = isDevSyncOverwriteManual();
    let imported = 0, updated = 0, removed = 0, skippedProtected = 0, balancesUpdated = 0;
    const balLockedSeen = new Set();
    const touched = [];
    const errs = [];
    for (const enr of enrs) {
      const mapped = {};
      for (const a of (enr.accounts || [])) {
        if (a.sync_enabled && a.local_account_id && a.account_id) mapped[a.account_id] = a;
      }
      if (!Object.keys(mapped).length) continue;
      let cursor = String(enr.sync_cursor || "");
      let hasMore = true;
      let pages = 0;
      try {
        while (hasMore && pages < 10) {
          pages += 1;
          const payload = { count: 250 };
          if (cursor) payload.cursor = cursor;
          const res = await mobilePlaidReq("/transactions/sync", payload, enr.access_token);
          const upserts = [...(res.added || []), ...(res.modified || [])];
          for (const rt of upserts) {
            const ma = mapped[String(rt.account_id || "")];
            if (!ma) continue;
            const rawExt = String(rt.transaction_id || "").trim();
            if (!rawExt) continue;
            const rawAmt = Number(rt.amount || 0);
            if (!Number.isFinite(rawAmt) || Math.abs(rawAmt) < 0.005) continue;
            const extId = `plaid:${rawExt}`;
            const localId = Number(ma.local_account_id);
            const localAcc = accsTbl.find((x) => Number(x.id) === localId);
            const isBalLocked = !allowOverwrite && Boolean(localAcc && Number(localAcc.balance_locked || 0) === 1);
            const isLiab = LIABILITY_TYPES.has(String((localAcc && localAcc.type) || ma.type || "").toLowerCase());
            // Plaid sign convention: positive = outflow/charge, negative = inflow/payment/refund
            const ty = rawAmt > 0 ? "expense" : (isLiab ? "payment" : "income");
            const amt = Math.round(Math.abs(rawAmt) * 100) / 100;
            const dt = String(rt.date || rt.authorized_date || todayISO()).slice(0, 10);
            const desc = String(rt.name || rt.merchant_name || "Transaction").trim();
            const merchant = String(rt.merchant_name || desc).trim().slice(0, 120);
            const st = rt.pending ? "pending" : "posted";
            const ex = txs.find((x) => Number(x.account_id) === localId && x.external_id === extId);
            if (ex) {
              if (!allowOverwrite && Number(ex.manual_override || 0) === 1) {
                skippedProtected += 1;
                continue;
              }
              if (isBalLocked) balLockedSeen.add(localId);
              else adjustAccountBal(localId, ex.type, -Number(ex.amount || 0));
              ex.date = dt; ex.description = desc; ex.merchant = merchant; ex.type = ty; ex.amount = amt; ex.status = st;
              if (!isBalLocked) adjustAccountBal(localId, ty, amt);
              touched.push(ex.id);
              updated += 1;
            } else {
              const nid = nextId(txs);
              txs.push({
                id: nid, date: dt, account_id: localId, description: desc, merchant,
                category: _matchMobilePlaidCategory(desc, merchant, ty, rules),
                type: ty, amount: amt, source: "plaid", status: st, external_id: extId,
                is_transfer: 0, linked_transaction_id: null, notes: "", manual_override: 0, is_demo: 0,
              });
              if (isBalLocked) balLockedSeen.add(localId);
              else adjustAccountBal(localId, ty, amt);
              touched.push(nid);
              imported += 1;
            }
          }
          for (const rem of (res.removed || [])) {
            const rid = `plaid:${String(rem.transaction_id || "").trim()}`;
            const idx = txs.findIndex((x) => x.external_id === rid);
            if (idx >= 0) {
              const ex = txs[idx];
              if (!allowOverwrite && Number(ex.manual_override || 0) === 1) {
                skippedProtected += 1;
                continue;
              }
              const remAcc = accsTbl.find((x) => Number(x.id) === Number(ex.account_id));
              if (!allowOverwrite && remAcc && Number(remAcc.balance_locked || 0) === 1) balLockedSeen.add(Number(ex.account_id));
              else adjustAccountBal(ex.account_id, ex.type, -Number(ex.amount || 0));
              txs.splice(idx, 1);
              removed += 1;
            }
          }
          cursor = String(res.next_cursor || cursor);
          hasMore = Boolean(res.has_more);
        }
        enr.sync_cursor = cursor;
        enr.status = "active";
        enr.last_error = "";
        const ts = new Date().toISOString().slice(0, 19);
        for (const a of Object.values(mapped)) a.last_synced_at = ts;
        // Pull LIVE balances from Plaid (/accounts/balance/get -> fallback /accounts/get)
        try {
          let bRes = null;
          try { bRes = await mobilePlaidReq("/accounts/balance/get", {}, enr.access_token); }
          catch { bRes = await mobilePlaidReq("/accounts/get", {}, enr.access_token); }
          for (const pa of (bRes && bRes.accounts) || []) {
            const ma = mapped[String(pa.account_id || "")];
            if (!ma) continue;
            const curBal = pa.balances && pa.balances.current;
            if (curBal === null || curBal === undefined || !Number.isFinite(Number(curBal))) continue;
            const balVal = Math.round(Number(curBal) * 100) / 100;
            const localAcc = accsTbl.find((x) => Number(x.id) === Number(ma.local_account_id));
            if (!localAcc) continue;
            if (!allowOverwrite && Number(localAcc.balance_locked || 0) === 1) {
              balLockedSeen.add(Number(localAcc.id));
              continue;
            }
            if (Math.abs(Number(localAcc.balance || 0) - balVal) >= 0.005) {
              localAcc.balance = balVal;
              balancesUpdated += 1;
            }
          }
        } catch {}
      } catch (err) {
        enr.status = err.needs_relink ? "needs_relink" : "error";
        enr.last_error = err.message || String(err);
        errs.push(`${enr.institution_name}: ${enr.last_error}`);
      }
    }
    saveMobilePlaidEnrs(enrs);
    const matched = touched.length ? matchMobileTransfers(touched) : 0;
    const matchedLoans = matchMobileLoanPayments(true);
    const protNote = [balancesUpdated ? `${balancesUpdated} live bal` : "", matchedLoans ? `${matchedLoans} loan pmt` : "", skippedProtected ? `${skippedProtected} protected skipped` : "", balLockedSeen.size ? `${balLockedSeen.size} locked bal preserved` : ""].filter(Boolean).join(", ");
    if (imported || updated || removed || matched || matchedLoans || balancesUpdated) {
      await commitLocalEdit(`Plaid Sync: +${imported} new, ${updated} updated, ${removed} removed, ${matched} transfer pair(s)${protNote ? ` • ${protNote}` : ""}`);
    } else if (errs.length) {
      toast(errs[0], true);
      render();
    } else {
      toast(protNote ? `Plaid Sync complete — ${protNote}` : "Plaid Sync complete — already up to date!");
      render();
    }
  }

  // Legacy / Deprecated Teller.io helpers (kept strictly for old certificates; tokens stay in localStorage)
  function getMobileTellerEnrs() {
    try { const arr = JSON.parse(localStorage.getItem("ll_m_teller_enrollments") || "[]"); return Array.isArray(arr) ? arr : []; } catch { return []; }
  }
  function saveMobileTellerEnrs(list) {
    try { localStorage.setItem("ll_m_teller_enrollments", JSON.stringify(list || [])); } catch {}
  }
  async function fetchMobileTellerProxyConfig() {
    try {
      const r = await fetch("/api/teller-proxy/config", { cache: "no-store" });
      if (!r.ok) return { enabled: false, error: `HTTP ${r.status}` };
      return await r.json();
    } catch (err) {
      return { enabled: false, error: err.message || "Unreachable" };
    }
  }
  async function mobileTellerReq(path, accessToken) {
    const headers = { "Accept": "application/json", "X-Teller-Access-Token": accessToken };
    if (state.auth && state.auth.token) headers["Authorization"] = `Bearer ${state.auth.token}`;
    const r = await fetch(`/api/teller-proxy${path}`, { headers, cache: "no-store" });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (data && data.error && (typeof data.error === "string" ? data.error : data.error.message)) || `HTTP ${r.status}`;
      const e = new Error(msg); e.status = r.status; throw e;
    }
    return data;
  }
  function loadTellerConnectWidget() {
    if (window.TellerConnect) return Promise.resolve(window.TellerConnect);
    return new Promise((resolve, reject) => {
      const ex = document.getElementById("ll-m-teller-js");
      if (ex) { ex.addEventListener("load", () => resolve(window.TellerConnect)); ex.addEventListener("error", () => reject(new Error("Could not load Teller Connect."))); return; }
      const s = document.createElement("script");
      s.id = "ll-m-teller-js"; s.src = "https://cdn.teller.io/connect/connect.js"; s.async = true;
      s.onload = () => window.TellerConnect ? resolve(window.TellerConnect) : reject(new Error("TellerConnect failed to load."));
      s.onerror = () => reject(new Error("Could not load Teller Connect widget (use Paste Token instead)."));
      document.head.appendChild(s);
    });
  }
  function openMobileEditBankSheet(ei) {
    const enrs = getMobileTellerEnrs();
    const enr = enrs[ei];
    if (!enr) return;
    const localAccs = tbl("accounts");
    const accs = enr.accounts || [];
    const unmapped = accs.filter((a) => !a.local_account_id).length;
    openSheet(`
      <h3>✎ Edit ${esc(enr.institution_name || "Bank")}</h3>
      <form id="m-teller-edit-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Bank Name</label><input class="m-input" name="inst_name" value="${esc(enr.institution_name || "")}" required /></div>
        <div class="m-field"><label>Linked Accounts (${accs.length})</label>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:220px;overflow-y:auto">
            ${accs.map((a, ai) => `
              <div class="m-card" style="padding:9px;gap:6px">
                <label class="m-toggle-row" style="padding:0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" data-m-teller-tog="${ei}|${ai}" ${a.sync_enabled ? "checked" : ""} /><strong>${esc(a.name)} ${a.last_four ? `••••${esc(a.last_four)}` : ""}</strong></label>
                <select class="m-select" data-m-teller-map="${ei}|${ai}" style="min-height:36px;font-size:12.5px">
                  <option value="">— Not linked yet —</option>
                  ${localAccs.map((la) => `<option value="${la.id}" ${String(a.local_account_id) === String(la.id) ? "selected" : ""}>${esc(la.name)} (${esc(la.type)})</option>`).join("")}
                </select>
              </div>`).join("") || `<div class="m-muted" style="font-size:12px">No accounts found.</div>`}
          </div>
          ${unmapped ? `<button type="button" class="m-btn sm" id="btn-m-ed-create-all" style="margin-top:6px">+ Add All ${unmapped} Missing Account(s)</button>` : ""}
        </div>
        <details>
          <summary style="font-size:12px;color:var(--text-sec);cursor:pointer">Reconnect / Replace Token (2FA relink)</summary>
          <div class="m-field" style="margin-top:6px"><input class="m-input" type="password" name="new_tok" placeholder="Paste new token_… (optional)" /></div>
        </details>
        <div class="m-btn-row">
          <button type="button" class="m-btn danger sm" id="btn-m-ed-del">Remove Bank</button>
          <button type="submit" class="m-btn primary sm">Save Bank</button>
        </div>
      </form>
    `);
    const cAll = document.getElementById("btn-m-ed-create-all");
    if (cAll) cAll.onclick = async () => {
      await createMissingMobileTellerAccounts(ei);
      openMobileEditBankSheet(ei);
    };
    document.getElementById("btn-m-ed-del").onclick = () => {
      if (!confirm(`Remove "${enr.institution_name}" from this phone? Historical transactions stay safe.`)) return;
      saveMobileTellerEnrs(getMobileTellerEnrs().filter((_, i) => i !== ei));
      closeSheet(); toast("Bank removed."); render();
    };
    document.getElementById("m-teller-edit-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const list = getMobileTellerEnrs();
      const cur = list[ei];
      if (!cur) return;
      cur.institution_name = ev.target.inst_name.value.trim() || cur.institution_name;
      const newTok = ev.target.new_tok ? ev.target.new_tok.value.trim() : "";
      if (newTok) {
        try {
          const accsRes = await mobileTellerReq("/accounts", newTok);
          cur.access_token = newTok;
          cur.status = "active"; cur.last_error = "";
          if (Array.isArray(accsRes)) {
            const byId = Object.fromEntries((cur.accounts || []).map((x) => [x.id, x]));
            cur.accounts = accsRes.map((a) => ({
              id: a.id, name: a.name || "Account", type: a.type || "", subtype: a.subtype || "", last_four: a.last_four || "",
              sync_enabled: byId[a.id] ? byId[a.id].sync_enabled : true,
              local_account_id: byId[a.id] ? byId[a.id].local_account_id : "",
            }));
          }
        } catch (err) { toast(err.message, true); return; }
      }
      saveMobileTellerEnrs(list);
      closeSheet(); toast("Bank updated!"); render();
    };
  }

  async function createMissingMobileTellerAccounts(ei) {
    if (!state.snapshot) { toast("Load or create your ledger first.", true); return; }
    const list = getMobileTellerEnrs();
    const enr = list[ei];
    if (!enr) return;
    const accs = ensureTable("accounts");
    let created = 0;
    for (const a of (enr.accounts || [])) {
      if (a.local_account_id) continue;
      const nid = nextId(accs);
      const tLow = String(a.type || "").toLowerCase();
      const sLow = String(a.subtype || "").toLowerCase();
      const ltype = tLow === "credit" ? "credit_card" : (sLow.includes("saving") ? "savings" : "checking");
      const name = a.last_four ? `${a.name} (${a.last_four})` : a.name;
      accs.push({ id: nid, name, institution: enr.institution_name || "", type: ltype, balance: 0, mask: a.last_four || "", is_active: 1 });
      a.local_account_id = String(nid); a.sync_enabled = true;
      created += 1;
    }
    if (created) {
      saveMobileTellerEnrs(list);
      await commitLocalEdit(`Added ${created} account(s) from ${enr.institution_name} ✓`);
    } else {
      toast("All accounts are already linked!");
    }
  }

  async function syncMobileTellerAll() {
    if (!state.snapshot) { toast("Load or create your ledger first.", true); return; }
    const enrs = getMobileTellerEnrs();
    if (!enrs.length) { toast("No banks connected on this phone yet.", true); return; }
    const txs = ensureTable("transactions");
    const accsTbl = tbl("accounts");
    const allowOverwrite = isDevSyncOverwriteManual();
    let imported = 0, updated = 0, touched = [];
    const errs = [];
    for (const enr of enrs) {
      for (const acc of (enr.accounts || [])) {
        if (!acc.sync_enabled || !acc.local_account_id) continue;
        const localAcc = accsTbl.find((x) => String(x.id) === String(acc.local_account_id));
        const isBalLocked = !allowOverwrite && Boolean(localAcc && Number(localAcc.balance_locked || 0) === 1);
        try {
          const rows = await mobileTellerReq(`/accounts/${encodeURIComponent(acc.id)}/transactions?count=150`, enr.access_token);
          if (!Array.isArray(rows)) continue;
          const isCredit = String(acc.type || "").toLowerCase() === "credit";
          for (const rt of rows) {
            const extId = String(rt.id || "").trim();
            if (!extId) continue;
            const signedRaw = Number(rt.amount || 0);
            const amt = Math.round(Math.abs(signedRaw) * 100) / 100;
            const st = String(rt.status || "posted").toLowerCase() === "pending" ? "pending" : "posted";
            const desc = String(rt.description || "Bank transaction").trim();
            const dt = String(rt.date || todayISO()).slice(0, 10);
            const ty = isCredit ? (signedRaw < 0 ? (desc.toLowerCase().includes("pay") ? "payment" : "refund") : "expense") : (signedRaw > 0 ? "income" : "expense");
            const existing = txs.find((x) => String(x.account_id) === String(acc.local_account_id) && x.external_id === extId);
            if (existing) {
              if (!allowOverwrite && Number(existing.manual_override || 0) === 1) continue;
              if (String(existing.status || "").toLowerCase() === "pending" && st === "posted") {
                if (!isBalLocked) adjustAccountBal(acc.local_account_id, existing.type, -Number(existing.amount || 0));
                existing.status = "posted"; existing.date = dt; existing.amount = amt; existing.description = desc; existing.type = ty;
                if (!isBalLocked) adjustAccountBal(acc.local_account_id, ty, amt);
                touched.push(existing.id); updated += 1;
              }
            } else {
              const nid = nextId(txs);
              txs.push({
                id: nid, date: dt, account_id: Number(acc.local_account_id), description: desc,
                merchant: (rt.details && rt.details.counterparty && rt.details.counterparty.name) || desc,
                category: (rt.details && rt.details.category ? String(rt.details.category).replace(/_/g, " ") : "Other"),
                type: ty, amount: amt, source: "teller", status: st, external_id: extId,
                is_transfer: 0, linked_transaction_id: null, notes: "", manual_override: 0,
              });
              if (!isBalLocked) adjustAccountBal(acc.local_account_id, ty, amt);
              touched.push(nid); imported += 1;
            }
          }
          acc.last_synced_at = new Date().toISOString().slice(0, 19);
          enr.status = "active"; enr.last_error = "";
        } catch (err) {
          enr.status = (err.status === 401 || err.status === 403) ? "needs_relink" : "error";
          enr.last_error = err.message || String(err);
          errs.push(`${enr.institution_name}: ${enr.last_error}`);
        }
      }
    }
    saveMobileTellerEnrs(enrs);
    const matched = touched.length ? matchMobileTransfers(touched) : 0;
    if (imported || updated || matched) {
      await commitLocalEdit(`Bank Sync: +${imported} new, ${updated} posted, ${matched} transfer pair(s)`);
    } else if (errs.length) {
      toast(errs[0], true);
      render();
    } else {
      toast("Bank Sync complete — already up to date!");
      render();
    }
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
    const curPk = activePresetKeyForTab(state.tab);
    const curCfg = getPresetCfg(curPk);
    openSheet(`
      <h3>Mode, Focus &amp; Preset Settings</h3>
      <div class="m-field">
        <label>${esc((FOCUS_PRESETS[curPk] && FOCUS_PRESETS[curPk].label) || curPk)} Depth</label>
        <div class="m-depth-toggle" style="width:100%;display:grid;grid-template-columns:1fr 1fr">
          <button type="button" class="${curCfg.depth === "basic" || curCfg.depth === "simple" ? "active" : ""}" data-mf-depth="basic">Basic</button>
          <button type="button" class="${curCfg.depth === "advanced" || curCfg.depth === "analyst" ? "active" : ""}" data-mf-depth="advanced">Advanced</button>
        </div>
        <button type="button" class="m-btn sm" style="margin-top:6px" id="mf-open-preset-opts">⚙ Customize ${esc((FOCUS_PRESETS[curPk] && FOCUS_PRESETS[curPk].label) || "Preset")} Options…</button>
      </div>
      <div class="m-field">
        <label>Global Data Depth Mode</label>
        <div class="m-mode-bar">
          ${MODE_LIST.map((m) => `<button type="button" class="${state.mode === m ? "active" : ""}" data-mf-mode="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join("")}
        </div>
      </div>
      <div class="m-field">
        <label>App Focus Layout</label>
        ${renderFocusPresetGroups(state.focus, "data-mf-focus", false)}
      </div>
      <button type="button" class="m-btn sm" id="mf-edit-nav">🧭 Customize Bottom Navigation Bar…</button>
      <button type="button" class="m-btn primary" id="mf-done">Done</button>
    `);
    document.getElementById("mf-edit-nav").onclick = openNavEditorSheet;
    document.querySelectorAll("[data-mf-depth]").forEach((b) => {
      b.onclick = () => { savePresetCfg(curPk, { depth: b.dataset.mfDepth }); openModeFocusSheet(); };
    });
    const po = document.getElementById("mf-open-preset-opts");
    if (po) po.onclick = () => openPresetSettingsSheet(curPk);
    document.querySelectorAll("[data-mf-mode]").forEach((b) => {
      b.onclick = () => { state.mode = b.dataset.mfMode; savePref("mode", state.mode); savePresetCfg(curPk, { depth: state.mode }); openModeFocusSheet(); };
    });
    document.querySelectorAll("[data-mf-focus]").forEach((b) => {
      b.onclick = () => { state.focus = b.dataset.mfFocus; savePref("focus", state.focus); const p = FOCUS_PRESETS[state.focus]; if (p) state.tab = p.tabs[0][0]; openModeFocusSheet(); };
    });
    document.getElementById("mf-done").onclick = () => { closeSheet(); render(); };
  }

  function openPresetSettingsSheet(presetKey) {
    const k = presetKey || activePresetKeyForTab(state.tab);
    const p = FOCUS_PRESETS[k] || FOCUS_PRESETS.all;
    const cfg = getPresetCfg(k);
    const optMap = {
      disc_golf: [
        ["show_scorecards", "Hole-by-hole steppers & full scorecards"],
        ["show_leaderboard", "Player leaderboard & head-to-head wins"],
        ["show_courses", "Course breakdown & average vs par"],
        ["show_flight", "Disc flight numbers (speed/glide/turn/fade)"],
        ["show_stability", "Bag stability & speed balance bars"],
        ["show_weather", "Weather, wind & OB strokes fields"],
      ],
      running: [
        ["show_weekly_chart", "Weekly mileage bar chart (8 weeks)"],
        ["show_pace_trend", "Recent pace trend indicators"],
        ["show_shoe_alerts", "Shoe mileage wear alerts (85%+)"],
        ["show_riegel", "Estimated 5K / 10K / Half PRs (Riegel)"],
        ["show_hr_fields", "HR, cadence, elevation & RPE fields"],
        ["show_teammates", "Running buddies / teammates chips"],
      ],
      finance: [
        ["show_cashflow", "30d income / spend / savings rate strip"],
        ["show_top_cats", "Top spending categories breakdown"],
        ["show_debt_ratio", "Debt-to-asset ratio meter"],
        ["show_bill_forecasts", "Annualized & daily bill cost strip"],
        ["show_goal_topups", "Quick +$25 / +$100 goal top-up buttons"],
      ],
      health: [
        ["show_timers", "Inline routine countdown timers"],
        ["show_streaks", "Adherence progress bars"],
        ["show_vitals_strip", "Daily vitals KPI summary"],
      ],
      divisions: [
        ["show_badges", "Live counts & key stats on Home area cards"],
        ["show_quick_bar", "Top quick-action chips (Check-In, + Round, + Run, Shop)"],
      ],
      all: [
        ["show_cashflow", "30d cash flow mini strip"],
        ["show_bills_due", "Upcoming bills due card"],
        ["show_routines", "Daily routines card on Today"],
      ],
    };
    const opts = optMap[k] || [];
    openSheet(`
      <h3>${p.icon} ${esc(p.label)} Settings</h3>
      <div class="m-field">
        <label>Preset View Mode</label>
        <div class="m-depth-toggle" style="width:100%;display:grid;grid-template-columns:1fr 1fr">
          <button type="button" class="${cfg.depth !== "advanced" && cfg.depth !== "analyst" ? "active" : ""}" data-ps-depth="basic">Basic (Clean &amp; Fast)</button>
          <button type="button" class="${cfg.depth === "advanced" || cfg.depth === "analyst" ? "active" : ""}" data-ps-depth="advanced">Advanced (Full Detail)</button>
        </div>
      </div>
      ${opts.length ? `
        <div class="m-field">
          <label>Feature Toggles</label>
          <div style="display:flex;flex-direction:column;gap:6px">
            ${opts.map(([ok, olbl]) => `
              <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-ps-opt="${ok}" ${cfg[ok] !== false ? "checked" : ""} /><span>${esc(olbl)}</span></label>
            `).join("")}
          </div>
        </div>
      ` : ""}
      <div class="m-btn-row">
        <button type="button" class="m-btn" id="ps-all-presets">All Presets</button>
        <button type="button" class="m-btn primary" id="ps-done">Done</button>
      </div>
    `);
    document.querySelectorAll("[data-ps-depth]").forEach((b) => {
      b.onclick = () => { savePresetCfg(k, { depth: b.dataset.psDepth }); openPresetSettingsSheet(k); };
    });
    document.querySelectorAll("[data-ps-opt]").forEach((cb) => {
      cb.onchange = () => { savePresetCfg(k, { [cb.dataset.psOpt]: cb.checked }); };
    });
    document.getElementById("ps-all-presets").onclick = openModeFocusSheet;
    document.getElementById("ps-done").onclick = () => { closeSheet(); render(); };
  }

  /* ---------------- People / Teammates & Course Presets ---------------- */

  function getSavedPeople(sport) {
    const arr = tbl("saved_people");
    return arr.filter((p) => {
      if (p.is_active === 0) return false;
      if (!sport) return true;
      let sp = [];
      try { sp = Array.isArray(p.sports) ? p.sports : JSON.parse(p.sports_json || '["disc_golf","running"]'); } catch { sp = ["disc_golf", "running"]; }
      return !sp.length || sp.includes(sport);
    });
  }

  function getKnownPlayers(sport) {
    const saved = getSavedPeople(sport);
    const seen = new Set(saved.map((p) => String(p.name || "").trim().toLowerCase()));
    const extra = [];
    if (!sport || sport === "disc_golf") {
      tbl("disc_golf_scores").forEach((s) => {
        const nm = String(s.player_name || "").trim();
        if (nm && !seen.has(nm.toLowerCase())) {
          seen.add(nm.toLowerCase());
          extra.push({ id: null, name: nm, is_me: s.is_me ? 1 : 0, color_hex: s.is_me ? "#00c805" : "#3b82f6", fromHistory: true });
        }
      });
    }
    return [...saved, ...extra];
  }

  function getKnownCourses() {
    const saved = tbl("disc_golf_courses").filter((c) => c.is_active !== 0);
    const seen = new Set(saved.map((c) => String(c.name || "").trim().toLowerCase()));
    const extra = [];
    tbl("disc_golf_rounds").forEach((r) => {
      const nm = String(r.course_name || r.course || "").trim();
      if (nm && !seen.has(nm.toLowerCase())) {
        seen.add(nm.toLowerCase());
        const hc = Number(r.holes_count || r.holes || 18);
        const cp = Number(r.course_par || r.par || hc * 3);
        extra.push({ id: null, name: nm, layout: r.layout || "Main 18", holes_count: hc, course_par: cp, hole_pars: r.hole_pars || "", location: "", fromHistory: true });
      }
    });
    return [...saved, ...extra];
  }

  function openPeopleManagerSheet(defaultSport = "disc_golf", onCloseRefresh = null) {
    const people = tbl("saved_people").filter((p) => p.is_active !== 0);
    const parseSports = (p) => { try { return Array.isArray(p.sports) ? p.sports : JSON.parse(p.sports_json || '["disc_golf","running"]'); } catch { return ["disc_golf", "running"]; } };
    openSheet(`
      <h3>👥 People &amp; Teammate Presets</h3>
      <div class="m-muted" style="font-size:12px">Save friends &amp; teammates once — tap to add them to Disc Golf rounds or Running logs like a course preset.</div>
      <div style="max-height:36dvh;overflow-y:auto;display:flex;flex-direction:column;gap:6px">
        ${people.length ? people.map((p) => {
          const sp = parseSports(p);
          return `<div class="m-row" style="background:var(--surface-2);border-radius:10px;padding:8px 10px;border:none">
            <div class="m-row-main">
              <div class="m-row-title"><span class="m-person-dot" style="background:${esc(p.color_hex || "#3b82f6")};margin-right:6px"></span>${esc(p.name)}${p.is_me ? ` <span class="m-pill green" style="font-size:9px">Me</span>` : ""}</div>
              <div class="m-row-sub">${p.nickname ? esc(p.nickname) + " • " : ""}${sp.map((x) => x === "disc_golf" ? "🥏 DG" : x === "running" ? "🏃 Run" : x).join(" • ")}</div>
            </div>
            <button type="button" class="m-btn danger sm" style="min-height:28px;padding:2px 9px" data-del-person="${p.id}">✕</button>
          </div>`;
        }).join("") : `<div class="m-muted" style="font-size:12.5px;text-align:center;padding:10px">No saved people yet — add your first teammate below!</div>`}
      </div>
      <form id="m-add-person-form" style="display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--border-subtle);padding-top:10px">
        <div class="m-grid-2">
          <div class="m-field"><label>Name</label><input class="m-input" name="name" required placeholder="e.g. Alex" /></div>
          <div class="m-field"><label>Nickname (opt)</label><input class="m-input" name="nickname" placeholder="e.g. Lefty" /></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Tag Color</label><input class="m-input" type="color" name="color_hex" value="#3b82f6" style="padding:4px;height:40px" /></div>
          <label class="m-toggle-row" style="margin-top:16px"><input type="checkbox" class="m-row-check" name="is_me" /><span>This is Me</span></label>
        </div>
        <div style="display:flex;gap:10px">
          <label class="m-toggle-row" style="flex:1"><input type="checkbox" class="m-row-check" name="sp_dg" ${defaultSport === "disc_golf" || !defaultSport ? "checked" : ""} /><span>🥏 Disc Golf</span></label>
          <label class="m-toggle-row" style="flex:1"><input type="checkbox" class="m-row-check" name="sp_run" ${defaultSport === "running" || !defaultSport ? "checked" : ""} /><span>🏃 Running</span></label>
        </div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mp-close">Done</button>
          <button type="submit" class="m-btn primary">+ Save Person</button>
        </div>
      </form>
    `);
    document.getElementById("mp-close").onclick = () => { closeSheet(); if (onCloseRefresh) onCloseRefresh(); else render(); };
    document.querySelectorAll("[data-del-person]").forEach((b) => {
      b.onclick = async () => {
        state.snapshot.tables.saved_people = tbl("saved_people").filter((x) => String(x.id) !== b.dataset.delPerson);
        await commitLocalEdit("Person removed");
        openPeopleManagerSheet(defaultSport, onCloseRefresh);
      };
    });
    document.getElementById("m-add-person-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const sports = [];
      if (f.sp_dg.checked) sports.push("disc_golf");
      if (f.sp_run.checked) sports.push("running");
      const arr = ensureTable("saved_people");
      arr.push({
        id: nextId(arr),
        name: f.name.value.trim(),
        nickname: f.nickname.value.trim(),
        sports_json: JSON.stringify(sports.length ? sports : ["disc_golf", "running"]),
        is_me: f.is_me.checked ? 1 : 0,
        color_hex: f.color_hex.value || "#3b82f6",
        default_notes: "",
        is_active: 1,
      });
      await commitLocalEdit(`Saved ${f.name.value.trim()} 👥`);
      openPeopleManagerSheet(defaultSport, onCloseRefresh);
    };
  }

  function openCourseManagerSheet(onCloseRefresh = null) {
    const courses = tbl("disc_golf_courses").filter((c) => c.is_active !== 0);
    openSheet(`
      <h3>📍 Course Presets</h3>
      <div class="m-muted" style="font-size:12px">Save your favorite courses once — tap a course pill while logging a round to auto-fill holes &amp; pars!</div>
      <div style="max-height:34dvh;overflow-y:auto;display:flex;flex-direction:column;gap:6px">
        ${courses.length ? courses.map((c) => `
          <div class="m-row" style="background:var(--surface-2);border-radius:10px;padding:8px 10px;border:none">
            <div class="m-row-main">
              <div class="m-row-title">${esc(c.name)}</div>
              <div class="m-row-sub">${esc(c.layout || "Main 18")} • ${c.holes_count || 18} holes • Par ${c.course_par || 54}${c.location ? ` • ${esc(c.location)}` : ""}</div>
            </div>
            <button type="button" class="m-btn danger sm" style="min-height:28px;padding:2px 9px" data-del-course="${c.id}">✕</button>
          </div>`).join("") : `<div class="m-muted" style="font-size:12.5px;text-align:center;padding:10px">No saved course presets yet — add one below!</div>`}
      </div>
      <form id="m-add-course-form" style="display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--border-subtle);padding-top:10px">
        <div class="m-field"><label>Course Name</label><input class="m-input" name="name" required placeholder="e.g. Jackson Park" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Layout</label><input class="m-input" name="layout" value="Main 18" /></div>
          <div class="m-field"><label>Location (opt)</label><input class="m-input" name="location" placeholder="City / Park" /></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Holes</label><select class="m-select" name="holes_count"><option value="9">9</option><option value="18" selected>18</option><option value="24">24</option><option value="27">27</option></select></div>
          <div class="m-field"><label>Course Par</label><input class="m-input" type="number" name="course_par" value="54" /></div>
        </div>
        <div class="m-field"><label>Custom Hole Pars (comma-sep, optional)</label><input class="m-input" name="hole_pars" placeholder="3,3,4,3,3,3,..." /></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mc-close">Done</button>
          <button type="submit" class="m-btn primary">+ Save Course</button>
        </div>
      </form>
    `);
    document.getElementById("mc-close").onclick = () => { closeSheet(); if (onCloseRefresh) onCloseRefresh(); else render(); };
    document.querySelectorAll("[data-del-course]").forEach((b) => {
      b.onclick = async () => {
        state.snapshot.tables.disc_golf_courses = tbl("disc_golf_courses").filter((x) => String(x.id) !== b.dataset.delCourse);
        await commitLocalEdit("Course preset removed");
        openCourseManagerSheet(onCloseRefresh);
      };
    });
    document.getElementById("m-add-course-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const hc = Number(f.holes_count.value || 18);
      const hpStr = f.hole_pars.value.trim();
      const parsedPars = hpStr ? hpStr.split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0) : [];
      const cp = parsedPars.length ? parsedPars.reduce((a, b) => a + b, 0) : Number(f.course_par.value || hc * 3);
      const arr = ensureTable("disc_golf_courses");
      arr.push({ id: nextId(arr), name: f.name.value.trim(), layout: f.layout.value.trim() || "Main 18", holes_count: hc, course_par: cp, hole_pars: parsedPars.join(","), location: f.location.value.trim(), notes: "", is_active: 1 });
      await commitLocalEdit(`Saved course "${f.name.value.trim()}" 📍`);
      openCourseManagerSheet(onCloseRefresh);
    };
  }

  function openTxSheet() {
    const accs = tbl("accounts");
    const cats = catNames();
    const devAll = isDevShowAllFormFields();
    const adv = isAdv();
    openSheet(`
      <h3>Log Transaction / Transfer</h3>
      <form id="m-tx-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-grid-2">
          <div class="m-field"><label>Type</label>
            <select class="m-select" name="type" id="mtx-type">
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="payment">Payment</option>
              <option value="transfer">Transfer</option>
              <option value="investment">Investment</option>
              <option value="deposit">Deposit</option>
              <option value="refund">Refund</option>
            </select>
          </div>
          <div class="m-field"><label>Amount ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="amount" required placeholder="0.00" /></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Date</label><input class="m-input" type="date" name="date" value="${todayISO()}" required /></div>
          <div class="m-field" id="mtx-cat-wrap"><label>Category</label><select class="m-select" name="category">${cats.map((c) => `<option>${esc(c)}</option>`).join("")}</select></div>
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
        <div class="m-field" id="mtx-status-wrap"><label>Status</label><select class="m-select" name="status"><option value="cleared">Cleared</option><option value="pending">Pending</option><option value="posted">Posted</option></select></div>
        <div class="m-field" id="mtx-notes-wrap"><label>Notes</label><input class="m-input" name="notes" placeholder="Optional details" /></div>
        <label class="m-toggle-row" id="mtx-ded-wrap" style="padding:2px 0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" name="is_tax_deductible" /><span>Tax deductible (1099 / business)</span></label>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mtx-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Save</button>
        </div>
      </form>
    `);
    const tSel = document.getElementById("mtx-type");
    const applyMTxVis = () => {
      const ty = tSel.value;
      const isTr = ty === "transfer";
      document.getElementById("mtx-to-wrap").classList.toggle("hidden", !(isTr || devAll));
      document.getElementById("mtx-cat-wrap").classList.toggle("hidden", !(!isTr || devAll));
      document.getElementById("mtx-status-wrap").classList.toggle("hidden", !(adv || devAll));
      document.getElementById("mtx-notes-wrap").classList.toggle("hidden", !(adv || devAll));
      document.getElementById("mtx-ded-wrap").classList.toggle("hidden", !(devAll || (adv && ["expense", "refund"].includes(ty))));
      document.getElementById("mtx-acc-lbl").textContent = isTr ? "From Account" : (ty === "income" || ty === "deposit" ? "Deposit To" : (ty === "payment" ? "Payment Account" : (ty === "investment" ? "Investment / Source Account" : "Account")));
    };
    tSel.onchange = applyMTxVis;
    applyMTxVis();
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
        status: (adv || devAll) && f.status ? f.status.value : "cleared",
        notes: (adv || devAll) && f.notes ? f.notes.value.trim() : "",
        is_tax_deductible: (devAll || (adv && ["expense", "refund"].includes(ty))) && f.is_tax_deductible && f.is_tax_deductible.checked ? 1 : 0,
        manual_override: 0,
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

  function getCiSetting(key, fallback) {
    const local = localStorage.getItem("ll_m_" + key);
    if (local !== null && local !== "") return local;
    const hit = tbl("settings").find((r) => r.key === key);
    return hit && hit.value != null && hit.value !== "" ? String(hit.value) : fallback;
  }

  function getCiFieldsSet() {
    const raw = getCiSetting("checkin_fields", "sleep,water,steps,weight,mood,shift,reflection");
    return new Set(String(raw).split(",").map((s) => s.trim()).filter(Boolean));
  }

  function exportCheckinIcsAlarms() {
    const sched = getCiSetting("checkin_schedule", "evening");
    const tMorn = getCiSetting("checkin_morning_time", "08:30");
    const tMid = getCiSetting("checkin_midday_time", "12:30");
    const tEve = getCiSetting("checkin_reminder_time", "20:00");
    const today = todayISO().replace(/-/g, "");
    const events = [];
    const pushEv = (uid, title, desc, hhmm, rrule = "RRULE:FREQ=DAILY") => {
      const [hh, mm] = String(hhmm || "09:00").split(":");
      const dt = `${today}T${String(hh || "09").padStart(2, "0")}${String(mm || "00").padStart(2, "0")}00`;
      events.push([
        "BEGIN:VEVENT",
        `UID:${uid}@lifeledger`,
        `DTSTAMP:${today}T120000Z`,
        `DTSTART:${dt}`,
        rrule,
        `SUMMARY:${title}`,
        `DESCRIPTION:${desc}`,
        "BEGIN:VALARM",
        "TRIGGER:PT0M",
        "ACTION:DISPLAY",
        `DESCRIPTION:${title}`,
        "END:VALARM",
        "END:VEVENT",
      ].join("\r\n"));
    };
    if (sched === "morning" || sched === "split") pushEv("ll-ci-morning", "LifeLedger: Morning Check-In", "Log last night's sleep, mood & morning plan.", tMorn);
    if (sched === "midday") pushEv("ll-ci-midday", "LifeLedger: Lunch Check-In", "Log last night's sleep (if missed), water & midday energy.", tMid);
    if (sched === "evening" || sched === "split" || sched === "custom") pushEv("ll-ci-evening", "LifeLedger: Evening Check-In", "Log water, steps, shift hours & quick reflection.", tEve);
    if (readPref("notif_meds", "1") === "1") {
      tbl("medications").filter((m) => m.active !== 0 && m.is_active !== 0 && m.times_of_day).slice(0, 6).forEach((m) => {
        const firstTime = String(m.times_of_day).split(",")[0].trim();
        if (/^\d{1,2}:\d{2}$/.test(firstTime)) {
          pushEv(`ll-med-${m.id}`, `Med: ${m.name}`, String(m.dosage || "Scheduled dose"), firstTime);
        }
      });
    }
    if (readPref("notif_gig", "1") === "1") {
      const ICS_D = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
      getMobileGigPlatforms().filter((p) => p.enabled && p.schedule !== "off").forEach((p) => {
        const rr = p.schedule === "daily"
          ? "RRULE:FREQ=DAILY"
          : p.schedule === "custom_days"
          ? `RRULE:FREQ=WEEKLY;BYDAY=${((p.custom_days || [0]).map((d) => ICS_D[Number(d) % 7]).join(",") || "SU")}`
          : `RRULE:FREQ=WEEKLY;BYDAY=${ICS_D[Number(p.weekly_day || 0) % 7]}`;
        pushEv(`ll-gig-${p.id}`, `${p.emoji || "🚗"} Log ${p.name}`, `Record ${p.name} miles, pay & tips in LifeLedger.`, p.reminder_time || "19:00", rr);
      });
    }
    if (readPref("notif_routines", "1") === "1" && tbl("routines").some((r) => r.is_active !== 0)) {
      pushEv("ll-routines", "LifeLedger: Daily Routines", "Check off today's active routines & chores.", readPref("notif_routines_time", "18:30"));
    }
    if (readPref("notif_workouts", "0") === "1") {
      pushEv("ll-workouts", "LifeLedger: Workout / Run", "Log today's workout or run.", readPref("notif_workouts_time", "17:30"));
    }
    if (!events.length) { toast("No alarms selected to export.", true); return; }
    const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LifeLedger//Mobile Reminders//EN", ...events, "END:VCALENDAR"].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "lifeledger-alarms.ics";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    toast("Downloaded iPhone alarms (.ics) — tap to add to Calendar!");
  }

  function notifSevRank(sev) {
    const s = String(sev || "info").toLowerCase();
    return s === "critical" ? 4 : s === "security" ? 3 : s === "warn" ? 2 : 1;
  }

  function isInNotifQuietHours() {
    if (readPref("notif_quiet_enabled", "0") !== "1") return false;
    const now = new Date();
    const cur = now.getHours() * 60 + now.getMinutes();
    const toMins = (s, fb) => {
      const m = String(s || fb).match(/^(\d{1,2}):(\d{2})$/);
      return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
    };
    const start = toMins(readPref("notif_quiet_start", "22:00"), "22:00");
    const end = toMins(readPref("notif_quiet_end", "07:30"), "07:30");
    if (start === end) return false;
    return start < end ? (cur >= start && cur < end) : (cur >= start || cur < end);
  }

  function readSeenSrvNotifs() {
    try { const arr = JSON.parse(localStorage.getItem("ll_m_seen_srv_notifs") || "[]"); return Array.isArray(arr) ? arr : []; } catch { return []; }
  }
  function markSrvNotifSeen(id) {
    const seen = readSeenSrvNotifs();
    if (!seen.includes(id)) {
      seen.push(id);
      try { localStorage.setItem("ll_m_seen_srv_notifs", JSON.stringify(seen.slice(-200))); } catch {}
    }
  }

  async function pollServerNotifications(forceShow = false) {
    if (!state.auth || !state.auth.token || !navigator.onLine) return [];
    try {
      const res = await api("/sync/v1/notifications");
      const list = Array.isArray(res && res.notifications) ? res.notifications : [];
      state.srvNotifications = list;
      const delivery = readPref("notif_delivery", "both");
      const minRank = notifSevRank(readPref("notif_min_sev", "info"));
      const allowAdmin = readPref("notif_admin", "1") === "1";
      const allowSec = readPref("notif_security", "1") === "1";
      const seen = readSeenSrvNotifs();
      const eligible = list.filter((n) => {
        const isSec = n.severity === "security" || n.category === "security";
        if (isSec && !allowSec) return false;
        if (!isSec && !allowAdmin) return false;
        return notifSevRank(n.severity) >= minRank;
      });
      const unseen = eligible.filter((n) => !seen.includes(n.id));
      if (unseen.length && (delivery === "both" || delivery === "banner" || forceShow)) {
        state.srvNotifBanner = unseen[0];
        if (state.screen === "app") render();
      } else if (!unseen.length && state.srvNotifBanner && !list.some((n) => n.id === state.srvNotifBanner.id)) {
        state.srvNotifBanner = null;
      }
      if (unseen.length && (delivery === "both" || delivery === "push")) {
        const newest = unseen[0];
        const alertedKey = "ll_m_srv_alerted_" + newest.id;
        try {
          if (!localStorage.getItem(alertedKey)) {
            localStorage.setItem(alertedKey, "1");
            await sendMobileNotification(newest.title || "LifeLedger Alert", newest.message || "", { severity: newest.severity });
          }
        } catch {}
      }
      return list;
    } catch {
      return state.srvNotifications || [];
    }
  }

  // Shared Multi-Platform Gig Work helpers (Spark is default preset)
  const GIG_DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const DEFAULT_MOBILE_GIG = [
    { id: "spark", name: "Walmart Spark", emoji: "⚡", color: "#0071ce", enabled: true, schedule: "weekly", weekly_day: 0, custom_days: [0, 5, 6], reminder_time: "19:00", track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true },
    { id: "doordash", name: "DoorDash", emoji: "🚗", color: "#ff3008", enabled: false, schedule: "weekly", weekly_day: 0, custom_days: [0, 5, 6], reminder_time: "20:00", track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true },
    { id: "instacart", name: "Instacart", emoji: "🛒", color: "#43b02a", enabled: false, schedule: "weekly", weekly_day: 0, custom_days: [0, 6], reminder_time: "19:30", track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true },
    { id: "uber_eats", name: "Uber Eats", emoji: "🍔", color: "#06c167", enabled: false, schedule: "weekly", weekly_day: 0, custom_days: [0, 5, 6], reminder_time: "20:00", track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true },
    { id: "uber", name: "Uber Rideshare", emoji: "🚘", color: "#374151", enabled: false, schedule: "weekly", weekly_day: 0, custom_days: [0, 5, 6], reminder_time: "20:00", track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true },
    { id: "lyft", name: "Lyft", emoji: "💗", color: "#ff00bf", enabled: false, schedule: "weekly", weekly_day: 0, custom_days: [0, 5, 6], reminder_time: "20:00", track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true },
    { id: "grubhub", name: "Grubhub", emoji: "🥡", color: "#f63440", enabled: false, schedule: "weekly", weekly_day: 0, custom_days: [0, 5, 6], reminder_time: "20:00", track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true },
    { id: "amazon_flex", name: "Amazon Flex", emoji: "📦", color: "#ff9900", enabled: false, schedule: "weekly", weekly_day: 0, custom_days: [0, 3, 6], reminder_time: "19:00", track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true },
    { id: "shipt", name: "Shipt", emoji: "🛍", color: "#00a86b", enabled: false, schedule: "weekly", weekly_day: 0, custom_days: [0, 6], reminder_time: "19:30", track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true },
    { id: "stride", name: "Stride Mileage", emoji: "🛣", color: "#0ea5e9", enabled: false, schedule: "weekly", weekly_day: 0, custom_days: [0], reminder_time: "19:00", track_miles: true, track_pay: false, track_tips: false, track_hours: false, track_trips: false },
  ];
  const GIG_PACK_ALLOW = {
    spark_only: ["spark"],
    food_delivery: ["doordash", "uber_eats", "grubhub"],
    grocery_delivery: ["spark", "instacart", "shipt"],
    rideshare: ["uber", "lyft"],
    multi_app: ["spark", "doordash", "instacart", "uber_eats", "stride"],
    none: [],
  };
  function getMobileGigPlatforms() {
    const row = tbl("settings").find((r) => r.key === "gig_platforms_json");
    if (row && row.value) {
      try {
        const arr = JSON.parse(row.value);
        if (Array.isArray(arr) && arr.length) return arr;
      } catch {}
    }
    try {
      const loc = JSON.parse(localStorage.getItem("ll_m_gig_platforms") || "[]");
      if (Array.isArray(loc) && loc.length) return loc;
    } catch {}
    return DEFAULT_MOBILE_GIG.map((p) => ({ ...p }));
  }
  async function saveMobileGigPlatforms(list, presetName) {
    try { localStorage.setItem("ll_m_gig_platforms", JSON.stringify(list)); } catch {}
    const stArr = ensureTable("settings");
    const upsert = (k, v) => {
      const hit = stArr.find((r) => r.key === k);
      if (hit) hit.value = String(v);
      else stArr.push({ key: k, value: String(v) });
    };
    upsert("gig_platforms_json", JSON.stringify(list));
    if (presetName !== undefined) upsert("gig_active_preset", presetName);
    await commitLocalEdit("Gig settings saved 🚗");
  }
  function isMobileGigDueOnDate(p, dObj) {
    if (!p || !p.enabled || p.schedule === "off") return false;
    if (p.schedule === "daily") return true;
    const wd = dObj.getDay();
    if (p.schedule === "weekly") return wd === Number(p.weekly_day || 0);
    if (p.schedule === "custom_days") return (p.custom_days || []).map(Number).includes(wd);
    return false;
  }
  function getDueMobileGigReminders() {
    const disSec = (tbl("settings").find((r) => r.key === "disabled_sections") || {}).value || "";
    if (String(disSec).split(",").map((x) => x.trim()).includes("spark")) return [];
    const now = new Date();
    const td = todayISO();
    const wkStart = (() => { const d = new Date(); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return d.toISOString().slice(0, 10); })();
    const entries = tbl("spark_entries");
    return getMobileGigPlatforms().filter((p) => p.enabled && isMobileGigDueOnDate(p, now)).filter((p) => {
      const match = (e) => String(e.platform || "spark") === p.id;
      if (p.schedule === "daily") return !entries.some((e) => match(e) && (e.week_start === td || e.week_end === td));
      return !entries.some((e) => match(e) && ((e.week_end && e.week_end >= wkStart) || (e.week_start && e.week_start >= wkStart)));
    });
  }
  function openMobileGigLogSheet(defaultPlatId = "") {
    const all = getMobileGigPlatforms();
    const enabled = all.filter((p) => p.enabled);
    const list = enabled.length ? enabled : all.slice(0, 1);
    const sel = defaultPlatId || (list[0] && list[0].id) || "spark";
    const selObj = all.find((p) => p.id === sel) || list[0];
    openSheet(`<h3>${esc(selObj.emoji || "🚗")} Log Gig Work</h3>
      <form id="m-gig-log-f" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Platform</label><select class="m-select" name="platform">${list.map((p) => `<option value="${esc(p.id)}" ${p.id === sel ? "selected" : ""}>${esc(p.emoji || "🚗")} ${esc(p.name)}</option>`).join("")}</select></div>
        <div class="m-grid-2"><div class="m-field"><label>Start / Date</label><input class="m-input" type="date" name="week_start" value="${todayISO()}" /></div><div class="m-field"><label>End Date</label><input class="m-input" type="date" name="week_end" value="${todayISO()}" /></div></div>
        <div class="m-grid-2"><input class="m-input" type="number" step="0.01" name="base_pay" placeholder="Base Pay $" /><input class="m-input" type="number" step="0.01" name="tips" placeholder="Tips $" /></div>
        <div class="m-grid-2"><input class="m-input" type="number" step="0.1" name="mileage" placeholder="Miles" /><input class="m-input" type="number" step="0.25" name="hours_worked" placeholder="Hours" /></div>
        <input class="m-input" type="number" step="1" name="trips_count" placeholder="Trips / Deliveries (optional)" />
        <button type="submit" class="m-btn primary">Save Gig Entry</button>
      </form>`);
    document.getElementById("m-gig-log-f").onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const arr = ensureTable("spark_entries");
      arr.push({
        id: nextId(arr),
        platform: f.platform.value || "spark",
        week_start: f.week_start.value,
        week_end: f.week_end.value || f.week_start.value,
        base_pay: Number(f.base_pay.value || 0),
        tips: Number(f.tips.value || 0),
        mileage: Number(f.mileage.value || 0),
        hours_worked: Number(f.hours_worked.value || 0),
        trips_count: Number(f.trips_count.value || 0),
      });
      closeSheet();
      await commitLocalEdit("Gig entry saved 🚗");
    };
  }

  // Mobile Notification Center / Inbox (stores alert history, snooze & jump targets locally)
  function readNotifInbox() {
    try { const arr = JSON.parse(localStorage.getItem("ll_m_notif_inbox_v1") || "[]"); return Array.isArray(arr) ? arr : []; } catch { return []; }
  }
  function saveNotifInbox(arr) {
    try { localStorage.setItem("ll_m_notif_inbox_v1", JSON.stringify((arr || []).slice(0, 80))); } catch {}
  }
  function pushNotifInbox(title, body, opts = {}) {
    const arr = readNotifInbox();
    const id = `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    arr.unshift({
      id,
      title: String(title || "Alert"),
      body: String(body || ""),
      severity: String(opts.severity || "info"),
      category: String(opts.category || "general"),
      nav: String(opts.nav || ""),
      ts: new Date().toISOString(),
      read: false,
    });
    saveNotifInbox(arr);
  }
  function getUnreadNotifCount() {
    const localUnread = readNotifInbox().filter((x) => !x.read).length;
    const seenSrv = readSeenSrvNotifs();
    const srvUnread = (state.srvNotifications || []).filter((n) => !seenSrv.includes(n.id)).length;
    return localUnread + srvUnread;
  }
  function isNotifSnoozed(slot) {
    try {
      const map = JSON.parse(localStorage.getItem("ll_m_notif_snooze") || "{}");
      const until = Number(map[slot] || 0);
      return until > Date.now();
    } catch { return false; }
  }
  function snoozeNotifSlot(slot, mins) {
    try {
      const map = JSON.parse(localStorage.getItem("ll_m_notif_snooze") || "{}");
      map[slot] = Date.now() + (mins * 60000);
      localStorage.setItem("ll_m_notif_snooze", JSON.stringify(map));
    } catch {}
    toast(`Snoozed for ${mins >= 1440 ? "24h" : mins >= 60 ? `${Math.round(mins / 60)}h` : `${mins}m`} 💤`);
  }
  function openMobileNotifCenter() {
    const inbox = readNotifInbox();
    const srvList = (state.srvNotifications || []).slice(0, 10);
    openSheet(`
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <h3 style="margin:0">🔔 Notification Center</h3>
        <div style="display:flex;gap:6px">
          <button type="button" class="m-pill blue" style="border:none;cursor:pointer" id="btn-nc-read-all">Mark Read</button>
          <button type="button" class="m-pill neutral" style="border:none;cursor:pointer" id="btn-nc-clear">Clear</button>
        </div>
      </div>
      <div class="m-btn-row" style="margin:6px 0">
        <button type="button" class="m-btn sm" id="btn-nc-test">🔔 Send Test</button>
        <button type="button" class="m-btn sm" data-nc-snooze-all="60">💤 Snooze 1h</button>
        <button type="button" class="m-btn sm" data-nc-open-set="1">⚙ Settings</button>
      </div>
      ${srvList.length ? `<div class="m-an-subhdr">Server &amp; Security Alerts</div>${srvList.map((n) => `
        <div class="m-row" style="flex-direction:column;align-items:flex-start;gap:4px">
          <div style="display:flex;justify-content:space-between;width:100%;gap:6px;align-items:center">
            <strong style="font-size:13px">${esc(n.title)}</strong>
            <span class="m-pill ${(n.severity === "critical" || n.severity === "security") ? "red" : n.severity === "warn" ? "amber" : "blue"}">${esc(n.severity || "info")}</span>
          </div>
          <div class="m-row-sub">${esc(n.message)}</div>
        </div>`).join("")}` : ""}
      <div class="m-an-subhdr">Recent Phone Alerts (${inbox.length})</div>
      <div style="max-height:46dvh;overflow-y:auto;display:flex;flex-direction:column;gap:6px">
        ${inbox.length ? inbox.map((it) => `
          <div class="m-card" style="padding:10px;gap:5px;border-left:3px solid ${it.read ? "var(--border-subtle)" : it.severity === "critical" ? "var(--red)" : "var(--blue)"}">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline">
              <strong style="font-size:13px">${esc(it.title)}</strong>
              <span class="m-muted" style="font-size:10.5px">${esc((it.ts || "").slice(11, 16))}</span>
            </div>
            <div class="m-row-sub">${esc(it.body)}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px">
              ${it.nav ? `<button type="button" class="m-pill blue" style="border:none;cursor:pointer" data-nc-jump="${esc(it.nav)}">Open →</button>` : ""}
              <button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-nc-snooze="${esc(it.category || "global")}|60">Snooze 1h</button>
              <button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-nc-snooze="${esc(it.category || "global")}|1440">Tomorrow</button>
            </div>
          </div>`).join("") : `<div class="m-muted" style="font-size:12px;text-align:center;padding:16px">All caught up — no recent notifications yet.</div>`}
      </div>
    `);
    document.getElementById("btn-nc-read-all").onclick = () => {
      saveNotifInbox(readNotifInbox().map((x) => ({ ...x, read: true })));
      (state.srvNotifications || []).forEach((n) => markSrvNotifSeen(n.id));
      state.srvNotifBanner = null;
      toast("Marked all read ✓");
      openMobileNotifCenter();
      render();
    };
    document.getElementById("btn-nc-clear").onclick = () => { saveNotifInbox([]); toast("Cleared alert history."); openMobileNotifCenter(); render(); };
    document.getElementById("btn-nc-test").onclick = () => { sendMobileNotification("LifeLedger Test Alert", "Notification Center & alerts are working! 🎉", { force: true, category: "test", nav: "checkin" }); openMobileNotifCenter(); };
    document.querySelectorAll("[data-nc-snooze-all]").forEach((b) => b.onclick = () => { snoozeNotifSlot("global", Number(b.dataset.ncSnoozeAll || 60)); closeSheet(); });
    document.querySelectorAll("[data-nc-snooze]").forEach((b) => b.onclick = () => { const [sl, m] = b.dataset.ncSnooze.split("|"); snoozeNotifSlot(sl, Number(m || 60)); });
    document.querySelectorAll("[data-nc-jump]").forEach((b) => b.onclick = () => {
      const nv = b.dataset.ncJump; closeSheet();
      if (nv === "gig_work") { state.tab = "more"; state.moreSub = "gig_work"; }
      else if (nv === "account") { state.tab = "more"; state.moreSub = "account"; }
      else state.tab = nv;
      render();
    });
    document.querySelectorAll("[data-nc-open-set]").forEach((b) => b.onclick = () => { closeSheet(); state.tab = "more"; state.moreSub = "checkin_notif"; render(); });
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const b64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(b64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  async function _getActiveSwReg() {
    let reg = state.swReg;
    if ((!reg || !reg.pushManager) && navigator.serviceWorker && navigator.serviceWorker.ready) {
      try {
        reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((r) => setTimeout(() => r(null), 2500)),
        ]);
        if (reg) state.swReg = reg;
      } catch {}
    }
    return reg || null;
  }

  async function fetchWebPushStatus({ autoSync = false } = {}) {
    if (!navigator.onLine) return state.webPushStatus;
    try {
      const st = await api("/sync/v1/push/status");
      state.webPushStatus = st;
      let localSub = null;
      const reg = await _getActiveSwReg();
      if (reg && reg.pushManager && typeof reg.pushManager.getSubscription === "function") {
        try { localSub = await reg.pushManager.getSubscription(); } catch {}
      }
      state.webPushSubscribed = Boolean(localSub && st.subscribed);
      if (autoSync && st.ready && state.auth && state.auth.token && ("Notification" in window) && Notification.permission === "granted" && readPref("notif_enabled", "1") === "1") {
        if (localSub) {
          if (!st.subscribed) {
            try {
              await api("/sync/v1/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: localSub.toJSON ? localSub.toJSON() : localSub }) });
              state.webPushSubscribed = true;
            } catch {}
          }
        } else if (readPref("notif_webpush_optout", "0") !== "1") {
          await subscribeMobileWebPush({ silent: true });
        }
      }
      return st;
    } catch {
      return state.webPushStatus;
    }
  }

  async function subscribeMobileWebPush({ silent = false } = {}) {
    try {
      if (!state.auth || !state.auth.token) {
        if (!silent) toast("Sign in to your sync server first to enable closed-app push.", true);
        return false;
      }
      if (!("Notification" in window) || typeof Notification.requestPermission !== "function") {
        if (!silent) toast("On iPhone, tap Share → Add to Home Screen (iOS 16.4+) first to unlock Web Push.", true);
        return false;
      }
      if (Notification.permission !== "granted") {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") {
          if (!silent) toast("Notifications not granted. Allow in iOS Settings → Notifications → LifeLedger.", true);
          return false;
        }
      }
      const st = await api("/sync/v1/push/status");
      state.webPushStatus = st;
      if (!st || !st.ready || !st.public_key) {
        if (!silent) toast((st && st.reason) || "Install pywebpush on the sync server first (run install-server script).", true);
        return false;
      }
      const reg = await _getActiveSwReg();
      if (!reg || !reg.pushManager || typeof reg.pushManager.subscribe !== "function") {
        if (!silent) toast("PushManager unavailable. Open LifeLedger from your iPhone Home Screen (iOS 16.4+).", true);
        return false;
      }
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(st.public_key),
        });
      }
      const payload = sub.toJSON ? sub.toJSON() : sub;
      const saved = await api("/sync/v1/push/subscribe", {
        method: "POST",
        body: JSON.stringify({ subscription: payload }),
      });
      state.webPushStatus = saved.status || st;
      state.webPushSubscribed = true;
      savePref("notif_webpush_optout", "0");
      savePref("notif_bg_mode", "webpush");
      savePref("notif_prompt_dismissed", "1");
      if (!silent) {
        toast("Closed-app iOS Web Push enabled! Sending real test push… 🔔");
        render();
      }
      return true;
    } catch (err) {
      if (!silent) toast("Closed-app push setup failed: " + (err && err.message ? err.message : "check server & HTTPS"), true);
      return false;
    }
  }

  async function unsubscribeMobileWebPush() {
    try {
      const reg = await _getActiveSwReg();
      let ep = "";
      if (reg && reg.pushManager) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          ep = sub.endpoint || "";
          await sub.unsubscribe().catch(() => {});
        }
      }
      if (state.auth && state.auth.token) {
        await api("/sync/v1/push/unsubscribe", { method: "POST", body: JSON.stringify({ endpoint: ep }) }).catch(() => {});
      }
      state.webPushSubscribed = false;
      savePref("notif_webpush_optout", "1");
      toast("Closed-app Web Push disabled on this device.");
      render();
    } catch (err) {
      toast("Could not disable Web Push: " + (err && err.message || "error"), true);
    }
  }

  function buildMobilePushSchedules(includeTitles) {
    const tzOff = new Date().getTimezoneOffset();
    const out = [];
    const add = (label, body, category, hhmm, days) => {
      const t = String(hhmm || "").trim().slice(0, 5);
      if (t.length !== 5 || t[2] !== ":") return;
      out.push({
        label: String(label).slice(0, 80),
        body: String(body).slice(0, 180),
        category,
        hhmm: t,
        days: Array.isArray(days) && days.length ? days : [0, 1, 2, 3, 4, 5, 6],
        tz_offset_min: tzOff,
        enabled: true,
      });
    };
    if (readPref("notif_checkin", "1") === "1") {
      add(
        includeTitles ? "Daily Check-In Reminder" : "LifeLedger Check-In",
        includeTitles ? "Review meds, bills, shifts & daily check-in." : "Open LifeLedger for your scheduled check-in.",
        "checkin",
        readPref("checkin_time", "20:00"),
        [0, 1, 2, 3, 4, 5, 6]
      );
    }
    if (readPref("notif_meds", "1") === "1") {
      tbl("medications").filter((m) => Number(m.is_active ?? m.active ?? 1) !== 0).forEach((m) => {
        const slots = getMedSlots(m);
        slots.forEach((sl) => {
          if (/^\d{2}:\d{2}$/.test(String(sl))) {
            add(
              includeTitles ? `Take ${m.name}` : "Medication Reminder",
              includeTitles ? `${getMedDosageText(m) || "Scheduled dose"}` : "Time for a scheduled medication.",
              "meds",
              sl,
              [0, 1, 2, 3, 4, 5, 6]
            );
          }
        });
      });
    }
    if (readPref("notif_gig", "1") === "1") {
      getMobileGigPlatforms().filter((g) => g.enabled).forEach((g) => {
        const days = g.schedule === "daily" ? [0, 1, 2, 3, 4, 5, 6]
          : g.schedule === "custom" ? ((g.custom_days || []).map(Number))
          : [Number(g.weekly_day ?? 0)];
        add(
          includeTitles ? `Log ${g.name} Earnings` : "Earnings Log Reminder",
          includeTitles ? `Record ${g.name} miles & pay.` : "Time to log your gig/job earnings.",
          "gig",
          g.reminder_time || "19:00",
          days.length ? days : [0]
        );
      });
    }
    return out;
  }

  async function syncMobilePushSchedulesToServer() {
    if (!state.auth || !state.auth.token) {
      toast("Sign in to your sync server first.", true);
      return;
    }
    if (readPref("push_locked_broadcast_enabled", "0") !== "1") {
      await clearMobilePushSchedulesFromServer();
      return;
    }
    const incTitles = readPref("push_locked_broadcast_titles", "0") === "1";
    const schedules = buildMobilePushSchedules(incTitles);
    try {
      const res = await api("/sync/v1/push/schedules", {
        method: "PUT",
        body: JSON.stringify({ schedules }),
      });
      const lim = (res && res.limits && res.limits.push_max_schedules_per_user) || 20;
      toast(`Synced ${(res.schedules || []).length}/${lim} locked-screen ping(s) to server ✓`);
      render();
    } catch (err) {
      toast((err && err.message) || "Could not sync push schedule.", true);
    }
  }

  async function clearMobilePushSchedulesFromServer() {
    if (!state.auth || !state.auth.token) return;
    try {
      await api("/sync/v1/push/schedules", { method: "DELETE" });
      toast("Cleared unencrypted push schedule from server ✓");
      render();
    } catch (err) {
      toast((err && err.message) || "Could not clear schedule.", true);
    }
  }

  async function testMobileWebPush() {
    try {
      if (!state.webPushSubscribed) {
        const ok = await subscribeMobileWebPush({ silent: false });
        if (!ok) return;
      }
      const res = await api("/sync/v1/push/test", {
        method: "POST",
        body: JSON.stringify({
          title: "LifeLedger Closed-App Push Live! 🎉",
          body: "Lock your iPhone or close the app — real APNs/Web Push delivery works!",
        }),
      });
      if (res && res.sent > 0) {
        toast(`Real Web Push sent to ${res.sent} device(s)! Check your Lock Screen 🔔`);
      } else {
        toast((res && (res.last_error || res.error)) || "Push sent, but no active devices accepted it.", true);
      }
    } catch (err) {
      toast((err && err.message) || "Server Web Push test failed.", true);
    }
  }

  async function fetchMobileServerDeps() {
    if (!state.auth || !state.auth.token || state.auth.role !== "admin" || !navigator.onLine) return null;
    try {
      const res = await api("/sync/v1/admin/dependencies");
      state.serverDeps = res;
      return res;
    } catch {
      return state.serverDeps;
    }
  }

  async function installMobileServerDep(target = "all") {
    try {
      toast(`Installing ${target} on server…`);
      const res = await api("/sync/v1/admin/dependencies/install", {
        method: "POST",
        body: JSON.stringify({ target }),
      });
      if (res && res.status) state.serverDeps = res.status;
      await fetchWebPushStatus({ autoSync: false });
      toast((res && (res.message || res.error)) || "Done!", !(res && res.ok));
      render();
    } catch (err) {
      toast((err && err.message) || "Server install failed.", true);
    }
  }

  async function sendMobileNotification(title, body, opts = {}) {
    const delivery = readPref("notif_delivery", "both");
    const sev = String(opts.severity || "info").toLowerCase();
    const cat = String(opts.category || "general");
    const isCrit = sev === "critical" || sev === "security";
    const isMed = cat === "meds";
    const bypassQuiet = (isCrit && readPref("notif_quiet_bypass_crit", "1") === "1") || (isMed && readPref("notif_quiet_bypass_meds", "1") === "1");
    const quiet = isInNotifQuietHours() && !bypassQuiet;
    if (!opts.skipInbox) pushNotifInbox(title, body, { severity: sev, category: cat, nav: opts.nav || "" });
    if (delivery === "silent" || (quiet && !opts.force) || (!isCrit && !opts.force && isNotifSnoozed("global"))) {
      if (opts.force) toast(title + ": " + body);
      return false;
    }
    const vPat = readPref("notif_vibrate_pattern", readPref("notif_vibrate", "1") === "1" ? "short" : "off");
    if (vPat !== "off" && !quiet && navigator.vibrate) {
      const patMap = { short: [90], double: [90, 60, 90], pulse: [180, 60, 180, 60, 120] };
      try { navigator.vibrate(isCrit ? patMap.pulse : (patMap[vPat] || patMap.short)); } catch {}
    }
    if (delivery === "banner") {
      toast(title + ": " + body);
      return true;
    }
    if (!("Notification" in window) || Notification.permission !== "granted") {
      toast(title + ": " + body);
      return false;
    }
    const navTarget = String(opts.nav || "");
    const notifOpts = {
      body,
      icon: "/m/apple-touch-icon.png",
      badge: "/m/apple-touch-icon.png",
      tag: isCrit ? "ll-sec" : `ll-${cat}`,
      renotify: Boolean(opts.force || isCrit || isMed),
      data: { tab: navTarget, url: navTarget ? `/m/#tab=${encodeURIComponent(navTarget)}` : "/m/" },
    };
    try {
      let reg = state.swReg;
      if ((!reg || !reg.showNotification) && navigator.serviceWorker && navigator.serviceWorker.ready) {
        try { reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 1500))]); } catch {}
      }
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title, notifOpts);
      } else {
        new Notification(title, { body, icon: "/m/apple-touch-icon.png" });
      }
      if (opts.force) toast(title + ": " + body);
      return true;
    } catch {
      toast(title + ": " + body);
      return false;
    }
  }

  // 5-Level Focus / Interactivity System (controls reminder cooldowns & Today nudges)
  const FOCUS_LEVELS = [
    { level: 1, icon: "🔕", label: "Silent", short: "Silent", repeatMins: 0, essentialsOnly: true, showNudges: false, focusBanner: false, desc: "Badges only. No pop-up reminders or non-critical nudges." },
    { level: 2, icon: "🌙", label: "Calm", short: "Calm", repeatMins: 240, essentialsOnly: true, showNudges: true, focusBanner: false, desc: "Essentials only (due meds & security alerts). 4-hour cooldown." },
    { level: 3, icon: "⚖️", label: "Balanced", short: "Balanced", repeatMins: 90, essentialsOnly: false, showNudges: true, focusBanner: false, desc: "Normal check-in, meds & bill reminders. 90-min cooldown." },
    { level: 4, icon: "⚡", label: "Active", short: "Active", repeatMins: 30, essentialsOnly: false, showNudges: true, focusBanner: true, desc: "Frequent check-in, med & overdue nudges every 30 min." },
    { level: 5, icon: "🔥", label: "High Focus", short: "Max", repeatMins: 15, essentialsOnly: false, showNudges: true, focusBanner: true, desc: "Most interactive — 15-min follow-ups & Focus Banner for unfinished items." },
  ];

  function getFocusLevel() {
    const raw = parseInt(readPref("focus_level", "3"), 10);
    return (raw >= 1 && raw <= 5) ? raw : 3;
  }

  function getFocusLevelCfg(lvl) {
    const n = lvl != null ? Number(lvl) : getFocusLevel();
    return FOCUS_LEVELS.find((x) => x.level === n) || FOCUS_LEVELS[2];
  }

  function setFocusLevel(lvl) {
    const n = Math.max(1, Math.min(5, parseInt(lvl, 10) || 3));
    savePref("focus_level", String(n));
    const cfg = getFocusLevelCfg(n);
    toast(`${cfg.icon} Focus Level ${n}: ${cfg.label}`);
    return cfg;
  }

  function openFocusLevelSheet() {
    const cur = getFocusLevel();
    const curCfg = getFocusLevelCfg(cur);
    openSheet(`
      <h3>🎯 Focus Level</h3>
      <div class="m-row-sub">Controls how proactive and interactive LifeLedger is — higher levels notify you more frequently about unfinished daily items. (Quiet Hours still apply.)</div>
      <div class="m-focus-grid" style="margin:6px 0">
        ${FOCUS_LEVELS.map((f) => `
          <button type="button" class="m-focus-btn ${f.level === cur ? "active" : ""}" data-focus-lvl="${f.level}" data-focus-close="1">
            <span class="ico">${f.icon}</span>
            <span>${esc(f.short)}</span>
            <span class="lvl">Lv ${f.level}</span>
          </button>`).join("")}
      </div>
      <div class="m-card" style="padding:10px 12px;gap:4px">
        <div style="font-size:13px;font-weight:700">${curCfg.icon} Level ${curCfg.level} — ${esc(curCfg.label)}</div>
        <div class="m-row-sub">${esc(curCfg.desc)}</div>
        <div class="m-muted" style="font-size:11px">Repeat cadence: <strong>${curCfg.repeatMins ? `Every ${curCfg.repeatMins} min` : "Off (Silent)"}</strong></div>
      </div>
      <button type="button" class="m-btn sm" data-more-sub="checkin_notif">⚙ Open Full Alert Settings</button>
    `);
  }

  function checkScheduledMobileReminders() {
    if (readPref("notif_enabled", "1") !== "1") return;
    const fCfg = getFocusLevelCfg();
    if (fCfg.level === 1) return; // Silent / Minimal — never fire proactive notifications
    const hasOsPerm = ("Notification" in window) && Notification.permission === "granted";
    const delivery = readPref("notif_delivery", "both");
    // Even if OS permission isn't granted yet, still log to Inbox & show in-app banners when delivery allows
    if (!hasOsPerm && delivery === "push") return;
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const td = todayISO();
    const sched = getCiSetting("checkin_schedule", "evening");
    const ciDone = tbl("daily_checkins").some((c) => c.date === td && c.completed_at);
    const repeatMs = Math.max(15, fCfg.repeatMins || 90) * 60000;
    const maybeFire = (slot, targetTime, title, body, allowRepeat = false, meta = {}) => {
      if (targetTime && hhmm < targetTime) return;
      const key = `ll_m_nf_${td}_${slot}`;
      try {
        const prevRaw = localStorage.getItem(key);
        if (prevRaw) {
          if (!allowRepeat || fCfg.level < 4) return;
          const prevTs = Number(prevRaw);
          if (Number.isFinite(prevTs) && prevTs > 1000 && (Date.now() - prevTs) < repeatMs) return;
          if (!Number.isFinite(prevTs) || prevTs <= 1000) return;
        }
        localStorage.setItem(key, String(Date.now()));
      } catch { return; }
      sendMobileNotification(title, body, meta);
    };
    const digestMode = readPref("notif_digest_mode", "0") === "1";
    const digestItems = [];
    const dispatch = (slot, targetTime, title, body, allowRepeat, cat, nav) => {
      if (isNotifSnoozed(cat) || isNotifSnoozed("global")) return;
      if (digestMode && cat !== "meds" && cat !== "security") {
        if (targetTime && hhmm < targetTime) return;
        digestItems.push(`${title}: ${body}`);
        return;
      }
      maybeFire(slot, targetTime, title, body, allowRepeat, { category: cat, nav });
    };
    const canRepeat = fCfg.level >= 4;
    if (!fCfg.essentialsOnly && readPref("notif_checkin", "1") === "1" && !ciDone) {
      if (sched === "morning" || sched === "split") dispatch("ci_m", getCiSetting("checkin_morning_time", "08:30"), "Morning Check-In", "Log last night's sleep & set your day.", canRepeat, "checkin", "checkin");
      if (sched === "midday") dispatch("ci_l", getCiSetting("checkin_midday_time", "12:30"), "Lunch Check-In", "Quick midday check-in (and last night's sleep if missed).", canRepeat, "checkin", "checkin");
      if (sched === "evening" || sched === "split" || sched === "custom") dispatch("ci_e", getCiSetting("checkin_reminder_time", "20:00"), "Evening Check-In", "Wrap up water, steps, shift hours & notes.", canRepeat, "checkin", "checkin");
    }
    if (readPref("checkin_auto_meds", "1") === "1" && readPref("notif_meds", "1") === "1") {
      const mLogsToday = tbl("medication_logs").filter((l) => String(l.log_date || l.date || "").slice(0, 10) === td);
      tbl("medications").filter((m) => m.active !== 0 && m.is_active !== 0 && isMedDueToday(m)).forEach((m) => {
        const done = mLogsToday.some((l) => medLogMatches(l, m.id) && (l.status === "taken" || l.status === "skipped"));
        if (done) return;
        const times = String(m.times_of_day || "").split(",").map((s) => s.trim()).filter((s) => /^\d{1,2}:\d{2}$/.test(s));
        times.forEach((tm) => {
          const padTm = tm.length === 4 ? "0" + tm : tm;
          dispatch(`med_${m.id}_${padTm}`, padTm, `💊 Med Check-In: ${m.name}`, `${m.dosage_display || m.dosage || "Scheduled dose"} due at ${padTm}`, canRepeat, "meds", "checkin");
        });
      });
    }
    if (!fCfg.essentialsOnly && readPref("notif_gig", "1") === "1") {
      getDueMobileGigReminders().forEach((gp) => {
        dispatch(`gig_${gp.id}`, gp.reminder_time || "19:00", `${gp.emoji || "🚗"} ${gp.name} Log Due`, gp.schedule === "daily" ? `Log today's ${gp.name} miles & pay.` : `Log this week's ${gp.name} miles & pay.`, canRepeat, "gig", "work");
      });
    }
    if (!fCfg.essentialsOnly && readPref("notif_routines", "1") === "1") {
      const rtCnt = tbl("routines").filter((r) => r.is_active !== 0).length;
      if (rtCnt) dispatch("routines_daily", readPref("notif_routines_time", "18:30"), "🔁 Daily Routines", `${rtCnt} active routine${rtCnt === 1 ? "" : "s"} waiting today.`, false, "routines", "routines");
    }
    if (!fCfg.essentialsOnly && readPref("notif_workouts", "0") === "1") {
      const wDone = tbl("workouts").some((w) => String(w.date || "").slice(0, 10) === td) || tbl("runs").some((r) => String(r.date || "").slice(0, 10) === td);
      if (!wDone) dispatch("workout_daily", readPref("notif_workouts_time", "17:30"), "💪 Workout Reminder", "Ready to log today's workout or run?", false, "workouts", "workouts");
    }
    if (!fCfg.essentialsOnly && readPref("notif_shopping", "0") === "1") {
      const shCnt = tbl("shopping_items").filter((i) => !Number(i.is_checked || i.checked)).length;
      if (shCnt) dispatch("shopping_daily", "17:00", "🛒 Shopping List", `${shCnt} unchecked item${shCnt === 1 ? "" : "s"} on your list.`, false, "shopping", "shopping");
    }
    if (!fCfg.essentialsOnly && readPref("notif_bills", "1") === "1") {
      const lead = Number(readPref("notif_bills_lead_days", "1"));
      const cut = new Date(); cut.setDate(cut.getDate() + lead); const cutIso = cut.toISOString().slice(0, 10);
      const dueB = tbl("subscriptions").filter((s) => (s.status || "active") === "active" && s.active !== 0 && s.next_due_date && s.next_due_date <= cutIso);
      if (dueB.length) dispatch("bills_lead", "09:30", `💳 ${dueB.length} Bill${dueB.length === 1 ? "" : "s"} Due Soon`, dueB.slice(0, 2).map((b) => b.name || b.title).join(", "), false, "bills", "bills");
    }
    if (!fCfg.essentialsOnly && readPref("notif_school", "1") === "1") {
      const sLead = Number(readPref("notif_school_lead_days", "1"));
      const sCut = new Date(); sCut.setDate(sCut.getDate() + sLead); const sCutIso = sCut.toISOString().slice(0, 10);
      const dueA = tbl("assignments").filter((a) => a.status !== "completed" && a.due_date && String(a.due_date).slice(0, 10) <= sCutIso);
      if (dueA.length) dispatch("school_lead", "10:00", `🎓 ${dueA.length} Assignment${dueA.length === 1 ? "" : "s"} Due`, dueA.slice(0, 2).map((a) => a.title).join(", "), false, "school", "school");
    }
    if (digestMode && digestItems.length) {
      maybeFire("digest_daily", "18:00", `📋 Daily Digest (${digestItems.length})`, digestItems.slice(0, 3).join(" • "), false, { category: "digest", nav: "checkin" });
    }
    // Levels 4 & 5: proactive unfinished daily item follow-ups
    if (fCfg.level >= 4) {
      const remCnt = tbl("reminders").filter((r) => !Number(r.is_completed) && r.due_date && r.due_date <= td).length;
      const billCnt = tbl("subscriptions").filter((s) => (s.status || "active") === "active" && s.active !== 0 && s.next_due_date && s.next_due_date <= td).length;
      const asgCnt = tbl("assignments").filter((a) => a.status !== "completed" && a.due_date && String(a.due_date).slice(0, 10) <= td).length;
      const parts = [];
      if (readPref("notif_reminders", "1") === "1" && remCnt) parts.push(`${remCnt} reminder${remCnt > 1 ? "s" : ""}`);
      if (readPref("notif_bills", "1") === "1" && billCnt) parts.push(`${billCnt} bill${billCnt > 1 ? "s" : ""}`);
      if (asgCnt) parts.push(`${asgCnt} assignment${asgCnt > 1 ? "s" : ""}`);
      if (parts.length && (fCfg.level === 5 || hhmm >= "10:00")) {
        maybeFire(`focus_unfinished_${fCfg.level}`, fCfg.level === 5 ? "08:00" : "10:00", `${fCfg.icon} Focus Check-In (${fCfg.label})`, `Still open today: ${parts.join(" • ")}. Tap Check-In to finish!`, true);
      }
    }
  }

  function openCheckinSheet() {
    const td = todayISO();
    const curW = tbl("wellness_daily").find((w) => w.date === td) || {};
    const curC = tbl("daily_checkins").find((c) => c.date === td) || {};
    const spent = tbl("transactions").filter((t) => t.date === td && t.type === "expense").reduce((s, t) => s + Number(t.amount || 0), 0);
    const sched = getCiSetting("checkin_schedule", "evening");
    const fields = getCiFieldsSet();
    const hr = new Date().getHours();
    const isAfternoonOrEve = hr >= 12 || sched === "evening";
    const sleepMissing = curW.sleep_hours == null || curW.sleep_hours === "";
    const sleepLabel = isAfternoonOrEve && sleepMissing ? "Sleep — last night (hrs)" : "Sleep (hrs)";
    const periodBadge = hr < 12 ? "Morning" : hr < 16 ? "Midday / Lunch" : "Evening";
    const autoMeds = readPref("checkin_auto_meds", "1") === "1";
    const dueMeds = autoMeds ? tbl("medications").filter((m) => m.active !== 0 && m.is_active !== 0 && isMedDueToday(m)) : [];
    const mLogsTd = tbl("medication_logs").filter((l) => String(l.log_date || l.date || "").slice(0, 10) === td);
    const customPrompts = String(readPref("checkin_custom_items", "") || "").split(/\n|,/).map((s) => s.trim()).filter(Boolean);
    const medsCiHtml = dueMeds.length
      ? `<div class="m-card" style="padding:10px;gap:6px">
          <div style="font-size:12px;font-weight:700">💊 Medications Due Today (${dueMeds.length})</div>
          ${dueMeds.map((m) => {
            const slots = getMedSlots(m);
            return slots.map((slot) => {
              const lg = findSlotLog(mLogsTd, m, slot, slots.length);
              const st = lg ? lg.status : "";
              return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:12px">
                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><strong>${esc(m.name)}</strong> <span class="m-muted">${esc(fmtSlotTime(slot))}</span></span>
                <span style="display:flex;gap:4px;flex-shrink:0">
                  <button type="button" class="m-pill ${st === "taken" ? "green" : "neutral"}" style="border:none;cursor:pointer" data-ci-med="${esc(m.id)}|${st === "taken" ? "undo" : "taken"}|${esc(slot)}">${st === "taken" ? "Taken ✓" : "Take"}</button>
                  ${st !== "taken" ? `<button type="button" class="m-pill ${st === "skipped" ? "amber" : "neutral"}" style="border:none;cursor:pointer" data-ci-med="${esc(m.id)}|${st === "skipped" ? "undo" : "skipped"}|${esc(slot)}">${st === "skipped" ? "Undo" : "Skip"}</button>` : ""}
                </span>
              </div>`;
            }).join("");
          }).join("")}
        </div>`
      : "";
    openSheet(`
      <h3>✓ Daily Check-In <span class="m-pill neutral" style="font-size:10px;vertical-align:middle">${esc(periodBadge)}</span></h3>
      <div class="m-banner ok">Today's spending so far: <strong>${money(spent)}</strong></div>
      ${medsCiHtml}
      ${isAfternoonOrEve && sleepMissing && fields.has("sleep") ? `<div class="m-muted" style="font-size:11.5px;margin-top:-4px">Tip: sleep wasn't logged earlier today — enter <strong>last night's</strong> hours slept below.</div>` : ""}
      <form id="m-ci-form" style="display:flex;flex-direction:column;gap:10px">
        ${customPrompts.length ? `<div class="m-field"><label>Custom Check-In Prompts</label><div style="display:flex;flex-direction:column;gap:4px">${customPrompts.map((p, i) => `<label class="m-toggle-row" style="padding:5px 8px"><input type="checkbox" class="m-row-check" name="ci_custom_${i}" ${curC["custom_" + i] ? "checked" : ""} /><span>${esc(p)}</span></label>`).join("")}</div></div>` : ""}
        ${(fields.has("sleep") || fields.has("water")) ? `<div class="m-grid-2">
          ${fields.has("sleep") ? `<div class="m-field"><label>${esc(sleepLabel)}</label><input class="m-input" type="number" step="0.1" name="sleep_hours" value="${esc(curW.sleep_hours ?? "")}" placeholder="7.5" /></div>` : ""}
          ${fields.has("water") ? `<div class="m-field"><label>Water (oz)</label><input class="m-input" type="number" name="water_oz" value="${esc(curW.water_oz ?? "")}" placeholder="64" /></div>` : ""}
        </div>` : ""}
        ${(fields.has("steps") || fields.has("weight") || fields.has("mood")) ? `<div class="m-grid-3">
          ${fields.has("steps") ? `<div class="m-field"><label>Steps</label><input class="m-input" type="number" name="steps" value="${esc(curW.steps ?? "")}" placeholder="8000" /></div>` : ""}
          ${fields.has("weight") ? `<div class="m-field"><label>Weight</label><input class="m-input" type="number" step="0.1" name="weight" value="${esc(curW.weight ?? "")}" placeholder="lbs" /></div>` : ""}
          ${fields.has("mood") ? `<div class="m-field"><label>Mood (1–5)</label><input class="m-input" type="number" min="1" max="5" name="mood" value="${esc(curW.mood ?? "")}" placeholder="4" /></div>` : ""}
        </div>` : ""}
        ${fields.has("shift") ? `<div class="m-field"><label>Actual Shift Hours (optional)</label><input class="m-input" type="number" step="0.25" name="actual_hours" value="${esc(curC.actual_shift_hours ?? "")}" placeholder="Leave blank for scheduled" /></div>` : ""}
        ${fields.has("reflection") ? `<div class="m-field"><label>Reflection / Notes</label><textarea class="m-textarea" name="notes" placeholder="How did today go?">${esc(curC.notes || curW.notes || "")}</textarea></div>` : ""}
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="mci-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Complete Check-In</button>
        </div>
      </form>
    `);
    document.getElementById("mci-cancel").onclick = closeSheet;
    document.querySelectorAll("[data-ci-med]").forEach((btn) => {
      btn.onclick = async () => {
        const [mid, st, slot] = btn.dataset.ciMed.split("|");
        await logMedDose(mid, st, slot || "");
        openCheckinSheet();
      };
    });
    document.getElementById("m-ci-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const wTbl = ensureTable("wellness_daily");
      let w = wTbl.find((x) => x.date === td);
      if (!w) { w = { id: nextId(wTbl), date: td }; wTbl.push(w); }
      if (f.sleep_hours && f.sleep_hours.value !== "") w.sleep_hours = Number(f.sleep_hours.value);
      if (f.water_oz && f.water_oz.value !== "") w.water_oz = Number(f.water_oz.value);
      if (f.steps && f.steps.value !== "") w.steps = Number(f.steps.value);
      if (f.weight && f.weight.value !== "") w.weight = Number(f.weight.value);
      if (f.mood && f.mood.value !== "") w.mood = Number(f.mood.value);
      if (f.notes) w.notes = f.notes.value.trim();

      const cTbl = ensureTable("daily_checkins");
      let c = cTbl.find((x) => x.date === td);
      if (!c) { c = { id: nextId(cTbl), date: td }; cTbl.push(c); }
      c.completed_at = new Date().toISOString();
      if (f.notes) c.notes = f.notes.value.trim();
      if (f.actual_hours && f.actual_hours.value !== "") c.actual_shift_hours = Number(f.actual_hours.value);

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

  function parseRunDurInput(raw) {
    const s = String(raw || "").trim();
    if (!s) return 0;
    if (s.includes(":")) {
      const parts = s.split(":").map((x) => parseFloat(x) || 0);
      if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
      if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
    }
    return Math.round(parseFloat(s) * 60);
  }
  function fmtRunSecs(r) {
    return Number(r.duration_sec ?? r.duration_seconds ?? 0);
  }

  function openRunSheet(existing = null) {
    const shoes = tbl("running_shoes").filter((s) => s.status !== "retired" || (existing && String(existing.shoe_id) === String(s.id)));
    const buddies = getKnownPlayers("running");
    const runCfg = getPresetCfg("running");
    let formMode = existing && (existing.avg_hr || existing.elevation_gain_ft || existing.effort_rpe || existing.avg_cadence) ? "advanced" : (isPresetAdv("running") ? "advanced" : "basic");
    let selectedMates = [];
    if (existing) {
      try {
        selectedMates = Array.isArray(existing.teammates) ? [...existing.teammates] : JSON.parse(existing.teammates_json || "[]");
      } catch { selectedMates = []; }
    }
    const initDurStr = existing ? fmtDur(fmtRunSecs(existing)) : "";
    const draft = existing ? { ...existing, duration_input: initDurStr } : { title: "Easy Run", date: todayISO(), run_type: "easy", surface: "road", distance_mi: "", duration_input: "" };

    const renderRunForm = () => {
      openSheet(`
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <h3 style="margin:0">🏃 ${existing ? "Edit Run" : "Log Run"}</h3>
          <div class="m-depth-toggle">
            <button type="button" class="${formMode === "basic" ? "active" : ""}" id="mrun-m-basic">Basic</button>
            <button type="button" class="${formMode === "advanced" ? "active" : ""}" id="mrun-m-adv">Advanced</button>
          </div>
        </div>
        <div id="mrun-live-pace" class="m-pill green" style="align-self:flex-start">Pace: —</div>
        <form id="m-run-form" style="display:flex;flex-direction:column;gap:9px">
          <div class="m-field"><label>Title</label><input class="m-input" name="title" value="${esc(draft.title || "Easy Run")}" required /></div>
          <div class="m-grid-2">
            <div class="m-field"><label>Distance (mi)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="distance_mi" required value="${esc(draft.distance_mi ?? "")}" placeholder="3.10" /></div>
            <div class="m-field"><label>Time (mm:ss or min)</label><input class="m-input" name="duration_input" required value="${esc(draft.duration_input || "")}" placeholder="26:30" /></div>
          </div>
          <div class="m-grid-2">
            <div class="m-field"><label>Date</label><input class="m-input" type="date" name="date" value="${esc(draft.date || todayISO())}" /></div>
            <div class="m-field"><label>Run Type</label><select class="m-select" name="run_type">${["easy", "long", "tempo", "intervals", "race", "trail", "recovery", "treadmill"].map((t) => `<option value="${t}" ${(draft.run_type || "easy") === t ? "selected" : ""}>${t[0].toUpperCase() + t.slice(1)}</option>`).join("")}</select></div>
          </div>
          ${runCfg.show_teammates !== false ? `
            <div class="m-field">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <label>Ran With (optional buddies)</label>
                <button type="button" class="m-pill neutral" style="border:none;cursor:pointer;font-size:10px" id="mrun-manage-ppl">+ Manage</button>
              </div>
              <div class="m-chip-bar">
                ${buddies.length ? buddies.filter((b) => !b.is_me).map((b) => {
                  const on = selectedMates.some((m) => String(m).toLowerCase() === String(b.name).toLowerCase());
                  return `<button type="button" class="m-chip ${on ? "active" : ""}" data-run-mate="${esc(b.name)}"><span class="m-person-dot" style="background:${esc(b.color_hex || "#3b82f6")}"></span>${esc(b.name)}</button>`;
                }).join("") : `<span class="m-muted" style="font-size:11.5px">Tap "+ Manage" to save running buddies.</span>`}
              </div>
            </div>
          ` : ""}
          ${formMode === "advanced" ? `
            <div class="m-grid-2">
              <div class="m-field"><label>Shoe</label><select class="m-select" name="shoe_id"><option value="">— None —</option>${shoes.map((s) => `<option value="${s.id}" ${String(draft.shoe_id || "") === String(s.id) ? "selected" : ""}>${esc(s.name || s.model || "Shoe")}</option>`).join("")}</select></div>
              <div class="m-field"><label>Surface</label><select class="m-select" name="surface">${["road", "trail", "track", "treadmill", "mixed"].map((sf) => `<option value="${sf}" ${(draft.surface || "road") === sf ? "selected" : ""}>${sf[0].toUpperCase() + sf.slice(1)}</option>`).join("")}</select></div>
            </div>
            <div class="m-grid-2">
              <div class="m-field"><label>Start Time</label><input class="m-input" type="time" name="start_time" value="${esc(draft.start_time || "")}" /></div>
              <div class="m-field"><label>Elevation Gain (ft)</label><input class="m-input" type="number" inputmode="numeric" name="elevation_gain_ft" value="${esc(draft.elevation_gain_ft ?? "")}" placeholder="140" /></div>
            </div>
            <div class="m-grid-2">
              <div class="m-field"><label>Avg HR (bpm)</label><input class="m-input" type="number" inputmode="numeric" name="avg_hr" value="${esc(draft.avg_hr ?? "")}" placeholder="152" /></div>
              <div class="m-field"><label>Max HR (bpm)</label><input class="m-input" type="number" inputmode="numeric" name="max_hr" value="${esc(draft.max_hr ?? "")}" placeholder="175" /></div>
            </div>
            <div class="m-grid-2">
              <div class="m-field"><label>Cadence (spm)</label><input class="m-input" type="number" inputmode="numeric" name="avg_cadence" value="${esc(draft.avg_cadence ?? "")}" placeholder="172" /></div>
              <div class="m-field"><label>Effort RPE (1–10)</label><input class="m-input" type="number" min="1" max="10" name="effort_rpe" value="${esc(draft.effort_rpe ?? "")}" placeholder="6" /></div>
            </div>
            <div class="m-grid-2">
              <div class="m-field"><label>Weather</label><input class="m-input" name="weather" value="${esc(draft.weather || "")}" placeholder="58°F Clear" /></div>
              <div class="m-field"><label>Route / Location</label><input class="m-input" name="location" value="${esc(draft.location || "")}" placeholder="Park loop" /></div>
            </div>
          ` : ""}
          <div class="m-field"><label>Notes</label><textarea class="m-textarea" name="notes" placeholder="How legs felt, splits…">${esc(draft.notes || "")}</textarea></div>
          <div class="m-btn-row">
            ${existing ? `<button type="button" class="m-btn danger" id="mrun-del">Delete</button>` : `<button type="button" class="m-btn" id="mrun-cancel">Cancel</button>`}
            <button type="submit" class="m-btn primary">${existing ? "Save Changes" : "Save Run"}</button>
          </div>
        </form>
      `);
      const form = document.getElementById("m-run-form");
      const saveDraft = () => {
        draft.title = form.title.value; draft.distance_mi = form.distance_mi.value; draft.duration_input = form.duration_input.value;
        draft.date = form.date.value; draft.run_type = form.run_type.value; draft.notes = form.notes.value;
        if (form.shoe_id) draft.shoe_id = form.shoe_id.value;
        if (form.surface) draft.surface = form.surface.value;
        if (form.start_time) draft.start_time = form.start_time.value;
        if (form.elevation_gain_ft) draft.elevation_gain_ft = form.elevation_gain_ft.value;
        if (form.avg_hr) draft.avg_hr = form.avg_hr.value;
        if (form.max_hr) draft.max_hr = form.max_hr.value;
        if (form.avg_cadence) draft.avg_cadence = form.avg_cadence.value;
        if (form.effort_rpe) draft.effort_rpe = form.effort_rpe.value;
        if (form.weather) draft.weather = form.weather.value;
        if (form.location) draft.location = form.location.value;
      };
      const updatePace = () => {
        const d = Number(form.distance_mi.value || 0);
        const s = parseRunDurInput(form.duration_input.value);
        document.getElementById("mrun-live-pace").textContent = d > 0 && s > 0 ? `Pace: ${fmtPace(s, d)}` : "Pace: —";
      };
      form.distance_mi.oninput = updatePace;
      form.duration_input.oninput = updatePace;
      updatePace();
      document.getElementById("mrun-m-basic").onclick = () => { saveDraft(); formMode = "basic"; renderRunForm(); };
      document.getElementById("mrun-m-adv").onclick = () => { saveDraft(); formMode = "advanced"; renderRunForm(); };
      const mp = document.getElementById("mrun-manage-ppl");
      if (mp) mp.onclick = () => { saveDraft(); openPeopleManagerSheet("running", () => openRunSheet(existing)); };
      document.querySelectorAll("[data-run-mate]").forEach((b) => {
        b.onclick = () => {
          saveDraft();
          const nm = b.dataset.runMate;
          const idx = selectedMates.findIndex((x) => String(x).toLowerCase() === nm.toLowerCase());
          if (idx >= 0) selectedMates.splice(idx, 1); else selectedMates.push(nm);
          renderRunForm();
        };
      });
      const cancelBtn = document.getElementById("mrun-cancel");
      if (cancelBtn) cancelBtn.onclick = closeSheet;
      const delBtn = document.getElementById("mrun-del");
      if (delBtn) delBtn.onclick = async () => {
        if (!confirm("Delete this run?")) return;
        state.snapshot.tables.runs = tbl("runs").filter((x) => String(x.id) !== String(existing.id));
        closeSheet();
        await commitLocalEdit("Run deleted");
      };
      form.onsubmit = async (e) => {
        e.preventDefault();
        saveDraft();
        const dist = Number(draft.distance_mi || 0);
        const secs = parseRunDurInput(draft.duration_input);
        if (dist <= 0 || secs <= 0) { toast("Enter valid distance and time (e.g. 26:30).", true); return; }
        const rec = {
          date: draft.date || todayISO(),
          start_time: draft.start_time || "",
          title: (draft.title || "Run").trim(),
          run_type: draft.run_type || "easy",
          distance_mi: Math.round(dist * 100) / 100,
          duration_sec: secs,
          pace_sec_per_mi: Math.round((secs / dist) * 10) / 10,
          elevation_gain_ft: Number(draft.elevation_gain_ft || 0),
          avg_hr: draft.avg_hr ? Number(draft.avg_hr) : null,
          max_hr: draft.max_hr ? Number(draft.max_hr) : null,
          avg_cadence: draft.avg_cadence ? Number(draft.avg_cadence) : null,
          calories: Math.round(dist * 105),
          shoe_id: draft.shoe_id ? Number(draft.shoe_id) : null,
          effort_rpe: draft.effort_rpe ? Number(draft.effort_rpe) : null,
          weather: (draft.weather || "").trim(),
          surface: draft.surface || "road",
          location: (draft.location || "").trim(),
          teammates_json: JSON.stringify(selectedMates),
          source: formMode === "advanced" ? "manual_advanced" : "manual_basic",
          notes: (draft.notes || "").trim(),
        };
        const arr = ensureTable("runs");
        if (existing) {
          const hit = arr.find((x) => String(x.id) === String(existing.id));
          if (hit) Object.assign(hit, rec);
        } else {
          arr.push({ id: nextId(arr), ...rec });
        }
        closeSheet();
        await commitLocalEdit(`${existing ? "Run updated" : "Run saved"} (${dist.toFixed(2)} mi • ${fmtPace(secs, dist)}) 🏃`);
      };
    };
    renderRunForm();
  }

  function openShoeSheet(existing = null) {
    openSheet(`
      <h3>👟 ${existing ? "Edit Shoe" : "Add Running Shoe"}</h3>
      <form id="m-shoe-form" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Shoe Name / Model</label><input class="m-input" name="name" required value="${esc((existing && existing.name) || "")}" placeholder="e.g. Pegasus 41" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Brand</label><input class="m-input" name="brand" value="${esc((existing && existing.brand) || "")}" placeholder="Nike" /></div>
          <div class="m-field"><label>Status</label><select class="m-select" name="status"><option value="active" ${!existing || existing.status === "active" ? "selected" : ""}>Active</option><option value="retired" ${existing && existing.status === "retired" ? "selected" : ""}>Retired</option></select></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Initial Miles</label><input class="m-input" type="number" step="0.1" name="initial_miles" value="${esc((existing && existing.initial_miles) || 0)}" /></div>
          <div class="m-field"><label>Max Miles</label><input class="m-input" type="number" step="10" name="max_miles" value="${esc((existing && existing.max_miles) || 400)}" /></div>
        </div>
        <div class="m-btn-row">
          ${existing ? `<button type="button" class="m-btn danger" id="msh-del">Delete</button>` : `<button type="button" class="m-btn" id="msh-cancel">Cancel</button>`}
          <button type="submit" class="m-btn primary">Save Shoe</button>
        </div>
      </form>
    `);
    const cancel = document.getElementById("msh-cancel");
    if (cancel) cancel.onclick = closeSheet;
    const del = document.getElementById("msh-del");
    if (del) del.onclick = async () => {
      if (!confirm("Delete this shoe?")) return;
      state.snapshot.tables.running_shoes = tbl("running_shoes").filter((x) => String(x.id) !== String(existing.id));
      closeSheet();
      await commitLocalEdit("Shoe deleted");
    };
    document.getElementById("m-shoe-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const rec = { name: f.name.value.trim(), brand: f.brand.value.trim(), status: f.status.value, initial_miles: Number(f.initial_miles.value || 0), max_miles: Number(f.max_miles.value || 400), color_hex: (existing && existing.color_hex) || "#ff5000", notes: "" };
      const arr = ensureTable("running_shoes");
      if (existing) {
        const hit = arr.find((x) => String(x.id) === String(existing.id));
        if (hit) Object.assign(hit, rec);
      } else {
        arr.push({ id: nextId(arr), ...rec });
      }
      closeSheet();
      await commitLocalEdit(existing ? "Shoe updated 👟" : "Shoe added 👟");
    };
  }

  function openDiscSheet(existing = null) {
    openSheet(`
      <h3>🥏 ${existing ? "Edit Disc" : "Add Disc to Bag"}</h3>
      <form id="m-disc-form" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Disc Mold / Name</label><input class="m-input" name="name" required value="${esc((existing && (existing.name || existing.mold)) || "")}" placeholder="e.g. Buzzz, Destroyer" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Brand</label><input class="m-input" name="brand" value="${esc((existing && existing.brand) || "")}" placeholder="Innova, Discraft…" /></div>
          <div class="m-field"><label>Plastic</label><input class="m-input" name="plastic" value="${esc((existing && existing.plastic) || "")}" placeholder="Star, ESP…" /></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Category</label><select class="m-select" name="category">${["putter", "approach", "midrange", "fairway", "distance"].map((c) => `<option value="${c}" ${(existing && (existing.category || existing.disc_type)) === c ? "selected" : ""}>${c[0].toUpperCase() + c.slice(1)}</option>`).join("")}</select></div>
          <div class="m-field"><label>Status</label><select class="m-select" name="status">${["in_bag", "backup", "lost", "retired"].map((s) => `<option value="${s}" ${(existing ? existing.status : "in_bag") === s ? "selected" : ""}>${s.replace("_", " ")}</option>`).join("")}</select></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Speed / Glide</label><div style="display:flex;gap:6px"><input class="m-input" type="number" step="0.5" name="speed" value="${esc(existing && existing.speed != null ? existing.speed : 5)}" /><input class="m-input" type="number" step="0.5" name="glide" value="${esc(existing && existing.glide != null ? existing.glide : 4)}" /></div></div>
          <div class="m-field"><label>Turn / Fade</label><div style="display:flex;gap:6px"><input class="m-input" type="number" step="0.5" name="turn" value="${esc(existing && existing.turn != null ? existing.turn : 0)}" /><input class="m-input" type="number" step="0.5" name="fade" value="${esc(existing && existing.fade != null ? existing.fade : 1)}" /></div></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Weight (g)</label><input class="m-input" type="number" name="weight_g" value="${esc((existing && existing.weight_g) || "")}" placeholder="175" /></div>
          <div class="m-field"><label>Aces / Price ($)</label><div style="display:flex;gap:6px"><input class="m-input" type="number" name="aces" value="${esc((existing && existing.aces) || 0)}" title="Aces" /><input class="m-input" type="number" step="0.01" name="price" value="${esc((existing && existing.price) || "")}" placeholder="$" /></div></div>
        </div>
        <div class="m-btn-row">
          ${existing ? `<button type="button" class="m-btn danger" id="mdisc-del">Delete</button>` : `<button type="button" class="m-btn" id="mdisc-cancel">Cancel</button>`}
          <button type="submit" class="m-btn primary">Save Disc</button>
        </div>
      </form>
    `);
    const cancel = document.getElementById("mdisc-cancel");
    if (cancel) cancel.onclick = closeSheet;
    const del = document.getElementById("mdisc-del");
    if (del) del.onclick = async () => {
      if (!confirm("Delete this disc?")) return;
      state.snapshot.tables.disc_golf_discs = tbl("disc_golf_discs").filter((x) => String(x.id) !== String(existing.id));
      closeSheet();
      await commitLocalEdit("Disc deleted");
    };
    document.getElementById("m-disc-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const rec = {
        name: f.name.value.trim(), brand: f.brand.value.trim(), plastic: f.plastic.value.trim(),
        category: f.category.value, disc_type: f.category.value, status: f.status.value,
        speed: Number(f.speed.value || 5), glide: Number(f.glide.value || 4),
        turn: Number(f.turn.value || 0), fade: Number(f.fade.value || 1),
        weight_g: f.weight_g.value ? Number(f.weight_g.value) : null,
        aces: Number(f.aces.value || 0),
        price: f.price.value ? Number(f.price.value) : null,
        color_hex: (existing && existing.color_hex) || "#3b82f6", notes: "",
      };
      const arr = ensureTable("disc_golf_discs");
      if (existing) {
        const hit = arr.find((x) => String(x.id) === String(existing.id));
        if (hit) Object.assign(hit, rec);
      } else {
        arr.push({ id: nextId(arr), ...rec });
      }
      closeSheet();
      await commitLocalEdit(existing ? "Disc updated 🥏" : "Disc added to bag 🥏");
    };
  }

  function dgScoreCls(val, par) {
    if (!val) return "";
    if (val === 1) return "sc-ace";
    const d = val - par;
    if (d <= -2) return "sc-eagle";
    if (d === -1) return "sc-birdie";
    if (d === 0) return "sc-par";
    if (d === 1) return "sc-bogey";
    return "sc-dbl";
  }

  function openDiscRoundSheet(existing = null) {
    const courses = getKnownCourses();
    const knownPlayers = getKnownPlayers("disc_golf");
    const dgCfg = getPresetCfg("disc_golf");
    let formMode = existing && (existing.weather || existing.wind || (tbl("disc_golf_scores").filter((s) => String(s.round_id) === String(existing.id)).length > 1)) ? "advanced" : (isPresetAdv("disc_golf") ? "advanced" : "basic");
    let holeCount = Number((existing && (existing.holes_count || existing.holes)) || 18);
    let byHole = existing ? Boolean(existing.hole_pars) || tbl("disc_golf_scores").some((s) => String(s.round_id) === String(existing.id) && (s.hole_scores || "").trim()) : Boolean(dgCfg.show_scorecards !== false && isPresetAdv("disc_golf"));
    let customPar = Boolean(existing && existing.hole_pars && existing.hole_pars.split(",").some((p) => Number(p) !== 3));
    let holePars = (() => {
      if (existing && existing.hole_pars) {
        const ps = existing.hole_pars.split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0);
        if (ps.length) return Array.from({ length: holeCount }, (_, i) => ps[i] || 3);
      }
      return Array.from({ length: holeCount }, () => 3);
    })();
    const meDefault = (knownPlayers.find((p) => p.is_me) || {}).name || (state.auth && state.auth.username) || "Me";
    let players = (() => {
      if (existing) {
        const sc = tbl("disc_golf_scores").filter((s) => String(s.round_id) === String(existing.id));
        if (sc.length) {
          return sc.map((s) => {
            const hs = (s.hole_scores || "").split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0);
            return {
              name: s.player_name, is_me: Boolean(s.is_me),
              total_score: Number(s.total_score || holeCount * 3),
              ob_strokes: Number(s.ob_strokes || 0),
              hole_scores: Array.from({ length: holeCount }, (_, i) => hs[i] || holePars[i] || 3),
            };
          });
        }
        return [{ name: meDefault, is_me: true, total_score: Number(existing.score || existing.total_score || holeCount * 3), ob_strokes: 0, hole_scores: [...holePars] }];
      }
      return [{ name: meDefault, is_me: true, total_score: holeCount * 3, ob_strokes: 0, hole_scores: [...holePars] }];
    })();
    let activePlayerIdx = 0;
    const meta = {
      course_name: existing ? (existing.course_name || existing.course || "") : "",
      layout: existing ? (existing.layout || "Main 18") : "Main 18",
      date: existing ? (existing.date || todayISO()) : todayISO(),
      weather: existing ? (existing.weather || "") : "",
      wind: existing ? (existing.wind || "") : "",
      notes: existing ? (existing.notes || "") : "",
    };

    const resizeAllHoles = (nextCount) => {
      holeCount = Number(nextCount) || 18;
      holePars = Array.from({ length: holeCount }, (_, i) => holePars[i] || 3);
      players.forEach((p) => {
        p.hole_scores = Array.from({ length: holeCount }, (_, i) => p.hole_scores[i] || holePars[i] || 3);
      });
    };

    const renderDgForm = () => {
      if (activePlayerIdx >= players.length) activePlayerIdx = Math.max(0, players.length - 1);
      const ap = players[activePlayerIdx] || players[0];
      const totPar = holePars.reduce((a, b) => a + b, 0);
      const apTot = byHole ? ap.hole_scores.reduce((a, b) => a + b, 0) : Number(ap.total_score || totPar);
      const apDiff = apTot - totPar;

      openSheet(`
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <h3 style="margin:0">🥏 ${existing ? "Edit Round" : "Log Disc Golf Round"}</h3>
          <div class="m-depth-toggle">
            <button type="button" class="${formMode === "basic" ? "active" : ""}" id="mdg-m-basic">Basic</button>
            <button type="button" class="${formMode === "advanced" ? "active" : ""}" id="mdg-m-adv">Advanced</button>
          </div>
        </div>
        <form id="m-dg-form" style="display:flex;flex-direction:column;gap:9px">
          <div class="m-field">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <label>Course Preset</label>
              <button type="button" class="m-pill neutral" style="border:none;cursor:pointer;font-size:10px" id="mdg-manage-courses">+ Courses</button>
            </div>
            ${courses.length ? `<div class="m-chip-bar">${courses.map((c, idx) => `<button type="button" class="m-chip ${meta.course_name.toLowerCase() === c.name.toLowerCase() ? "active" : ""}" data-dg-preset-course="${idx}">📍 ${esc(c.name)} (${c.holes_count}h)</button>`).join("")}</div>` : ""}
            <input class="m-input" id="mdg-course-inp" required value="${esc(meta.course_name)}" placeholder="Course name (e.g. Jackson Park)" />
          </div>
          <div class="m-grid-2">
            <div class="m-field"><label>Date</label><input class="m-input" type="date" id="mdg-date" value="${esc(meta.date)}" /></div>
            <div class="m-field"><label>Holes</label><select class="m-select" id="mdg-holes"><option value="9" ${holeCount === 9 ? "selected" : ""}>9 holes</option><option value="18" ${holeCount === 18 ? "selected" : ""}>18 holes</option><option value="24" ${holeCount === 24 ? "selected" : ""}>24 holes</option><option value="27" ${holeCount === 27 ? "selected" : ""}>27 holes</option></select></div>
          </div>
          ${formMode === "advanced" ? `
            <div class="m-grid-2">
              <div class="m-field"><label>Layout</label><input class="m-input" id="mdg-layout" value="${esc(meta.layout)}" placeholder="Main 18" /></div>
              <div class="m-field"><label>Weather / Wind</label><input class="m-input" id="mdg-weather" value="${esc(meta.weather)}" placeholder="70°F, calm" /></div>
            </div>
          ` : ""}
          <div class="m-field">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <label>Players / Teammates (${players.length})</label>
              <button type="button" class="m-pill neutral" style="border:none;cursor:pointer;font-size:10px" id="mdg-manage-ppl">+ People</button>
            </div>
            <div class="m-chip-bar">
              ${knownPlayers.map((kp) => {
                const inRound = players.some((p) => p.name.toLowerCase() === kp.name.toLowerCase());
                return `<button type="button" class="m-chip ${inRound ? "active" : ""}" data-dg-toggle-person="${esc(kp.name)}" data-dg-is-me="${kp.is_me ? 1 : 0}"><span class="m-person-dot" style="background:${esc(kp.color_hex || "#3b82f6")}"></span>${esc(kp.name)}${kp.is_me ? " ★" : ""}</button>`;
              }).join("")}
            </div>
          </div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="mdg-byhole" ${byHole ? "checked" : ""} /><span>Score hole-by-hole (live tap steppers)</span></label>
          ${byHole ? `
            ${players.length > 1 ? `<div class="m-chip-bar">${players.map((p, pi) => {
              const pTot = p.hole_scores.reduce((a, b) => a + b, 0);
              const pd = pTot - totPar;
              return `<button type="button" class="m-chip ${pi === activePlayerIdx ? "active" : ""}" data-dg-ap="${pi}">${esc(p.name)}: ${pTot} (${pd === 0 ? "E" : pd > 0 ? "+" + pd : pd})</button>`;
            }).join("")}</div>` : ""}
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px">
              <strong>${esc(ap.name)} — ${apTot} (${apDiff === 0 ? "E" : apDiff > 0 ? "+" + apDiff : apDiff})</strong>
              <label style="display:flex;align-items:center;gap:6px;color:var(--text-muted);cursor:pointer"><input type="checkbox" class="m-row-check" id="mdg-cpar" ${customPar ? "checked" : ""} />Custom par</label>
            </div>
            <div class="m-hole-stepper-list">
              ${Array.from({ length: holeCount }, (_, i) => {
                const v = ap.hole_scores[i] || holePars[i] || 3;
                const hp = holePars[i] || 3;
                return `<div class="m-hole-stepper-row">
                  <div class="m-hole-badge">H${i + 1} <span class="m-muted" style="font-weight:600;font-size:10.5px">P${hp}</span></div>
                  ${customPar ? `<button type="button" class="m-btn sm" style="min-height:26px;padding:2px 7px;font-size:10.5px" data-dg-par-tog="${i}">Par ${hp}</button>` : ""}
                  <div class="m-stepper">
                    <button type="button" data-dg-dec="${i}">−</button>
                    <span class="m-stepper-val ${dgScoreCls(v, hp)}">${v}</span>
                    <button type="button" data-dg-inc="${i}">+</button>
                  </div>
                </div>`;
              }).join("")}
            </div>
          ` : `
            <div style="display:flex;flex-direction:column;gap:7px">
              ${players.map((p, pi) => `
                <div class="m-grid-2" style="align-items:center;background:var(--surface-2);padding:7px 9px;border-radius:10px">
                  <strong style="font-size:13px">${esc(p.name)}</strong>
                  <input class="m-input" type="number" style="min-height:36px" data-dg-qtot="${pi}" value="${p.total_score}" aria-label="Score for ${esc(p.name)}" />
                </div>
              `).join("")}
            </div>
            <div class="m-field"><label>Course Par</label><input class="m-input" type="number" id="mdg-cpar-tot" value="${totPar}" /></div>
          `}
          ${formMode === "advanced" ? `<div class="m-field"><label>Notes</label><textarea class="m-textarea" id="mdg-notes" style="min-height:48px" placeholder="Disc highlights, wind notes…">${esc(meta.notes)}</textarea></div>` : ""}
          <div class="m-btn-row">
            ${existing ? `<button type="button" class="m-btn danger" id="mdg-del">Delete</button>` : `<button type="button" class="m-btn" id="mdg-cancel">Cancel</button>`}
            <button type="submit" class="m-btn primary">${existing ? "Save Round" : "Save Round"}</button>
          </div>
        </form>
      `);
      const syncMeta = () => {
        const ci = document.getElementById("mdg-course-inp"); if (ci) meta.course_name = ci.value;
        const di = document.getElementById("mdg-date"); if (di) meta.date = di.value;
        const li = document.getElementById("mdg-layout"); if (li) meta.layout = li.value;
        const wi = document.getElementById("mdg-weather"); if (wi) meta.weather = wi.value;
        const ni = document.getElementById("mdg-notes"); if (ni) meta.notes = ni.value;
      };
      document.getElementById("mdg-m-basic").onclick = () => { syncMeta(); formMode = "basic"; renderDgForm(); };
      document.getElementById("mdg-m-adv").onclick = () => { syncMeta(); formMode = "advanced"; renderDgForm(); };
      document.getElementById("mdg-manage-courses").onclick = () => { syncMeta(); openCourseManagerSheet(() => openDiscRoundSheet(existing)); };
      document.getElementById("mdg-manage-ppl").onclick = () => { syncMeta(); openPeopleManagerSheet("disc_golf", () => openDiscRoundSheet(existing)); };
      document.querySelectorAll("[data-dg-preset-course]").forEach((b) => {
        b.onclick = () => {
          syncMeta();
          const c = courses[Number(b.dataset.dgPresetCourse)];
          if (!c) return;
          meta.course_name = c.name;
          meta.layout = c.layout || "Main 18";
          holeCount = Number(c.holes_count || 18);
          if (c.hole_pars) {
            const ps = c.hole_pars.split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0);
            holePars = Array.from({ length: holeCount }, (_, i) => ps[i] || 3);
            customPar = holePars.some((x) => x !== 3);
          } else {
            holePars = Array.from({ length: holeCount }, () => 3);
          }
          players.forEach((p) => { p.hole_scores = [...holePars]; p.total_score = Number(c.course_par || holePars.reduce((a, b) => a + b, 0)); });
          renderDgForm();
        };
      });
      document.querySelectorAll("[data-dg-toggle-person]").forEach((b) => {
        b.onclick = () => {
          syncMeta();
          const nm = b.dataset.dgTogglePerson;
          const idx = players.findIndex((p) => p.name.toLowerCase() === nm.toLowerCase());
          if (idx >= 0) {
            if (players.length > 1) players.splice(idx, 1);
          } else {
            players.push({ name: nm, is_me: b.dataset.dgIsMe === "1", total_score: holePars.reduce((a, b) => a + b, 0), ob_strokes: 0, hole_scores: [...holePars] });
          }
          renderDgForm();
        };
      });
      document.querySelectorAll("[data-dg-ap]").forEach((b) => {
        b.onclick = () => { syncMeta(); activePlayerIdx = Number(b.dataset.dgAp); renderDgForm(); };
      });
      document.querySelectorAll("[data-dg-dec]").forEach((b) => {
        b.onclick = () => { syncMeta(); const i = Number(b.dataset.dgDec); ap.hole_scores[i] = Math.max(1, (ap.hole_scores[i] || 3) - 1); renderDgForm(); };
      });
      document.querySelectorAll("[data-dg-inc]").forEach((b) => {
        b.onclick = () => { syncMeta(); const i = Number(b.dataset.dgInc); ap.hole_scores[i] = Math.min(15, (ap.hole_scores[i] || 3) + 1); renderDgForm(); };
      });
      document.querySelectorAll("[data-dg-par-tog]").forEach((b) => {
        b.onclick = () => { syncMeta(); const i = Number(b.dataset.dgParTog); holePars[i] = holePars[i] === 5 ? 3 : holePars[i] + 1; renderDgForm(); };
      });
      document.querySelectorAll("[data-dg-qtot]").forEach((inp) => {
        inp.oninput = () => { players[Number(inp.dataset.dgQtot)].total_score = Number(inp.value || 0); };
      });
      document.getElementById("mdg-holes").onchange = (e) => { syncMeta(); resizeAllHoles(e.target.value); renderDgForm(); };
      document.getElementById("mdg-byhole").onchange = (e) => { syncMeta(); byHole = e.target.checked; renderDgForm(); };
      const cp = document.getElementById("mdg-cpar");
      if (cp) cp.onchange = (e) => { syncMeta(); customPar = e.target.checked; renderDgForm(); };
      const cancelBtn = document.getElementById("mdg-cancel");
      if (cancelBtn) cancelBtn.onclick = closeSheet;
      const delBtn = document.getElementById("mdg-del");
      if (delBtn) delBtn.onclick = async () => {
        if (!confirm("Delete this round and its scores?")) return;
        state.snapshot.tables.disc_golf_rounds = tbl("disc_golf_rounds").filter((x) => String(x.id) !== String(existing.id));
        state.snapshot.tables.disc_golf_scores = tbl("disc_golf_scores").filter((x) => String(x.round_id) !== String(existing.id));
        closeSheet();
        await commitLocalEdit("Round deleted");
      };
      document.getElementById("m-dg-form").onsubmit = async (e) => {
        e.preventDefault();
        syncMeta();
        if (!meta.course_name.trim()) { toast("Enter a course name.", true); return; }
        const cparInput = document.getElementById("mdg-cpar-tot");
        const parTot = byHole ? holePars.reduce((a, b) => a + b, 0) : Number((cparInput && cparInput.value) || holeCount * 3);
        const roundsArr = ensureTable("disc_golf_rounds");
        const scoresArr = ensureTable("disc_golf_scores");
        const meObj = players.find((p) => p.is_me) || players[0];
        const meTot = byHole ? meObj.hole_scores.reduce((a, b) => a + b, 0) : Number(meObj.total_score || parTot);
        const rdRec = {
          date: meta.date || todayISO(),
          course_name: meta.course_name.trim(),
          course: meta.course_name.trim(),
          layout: (meta.layout || "Main 18").trim(),
          holes_count: holeCount,
          holes: holeCount,
          course_par: parTot,
          par: parTot,
          hole_pars: byHole ? holePars.join(",") : "",
          score: meTot,
          total_score: meTot,
          weather: (meta.weather || "").trim(),
          wind: (meta.wind || "").trim(),
          notes: (meta.notes || "").trim(),
        };
        let rid;
        if (existing) {
          rid = existing.id;
          const hit = roundsArr.find((x) => String(x.id) === String(rid));
          if (hit) Object.assign(hit, rdRec);
          state.snapshot.tables.disc_golf_scores = scoresArr.filter((s) => String(s.round_id) !== String(rid));
        } else {
          rid = nextId(roundsArr);
          roundsArr.push({ id: rid, ...rdRec });
        }
        const liveScores = ensureTable("disc_golf_scores");
        players.forEach((p) => {
          const hs = byHole ? p.hole_scores.slice(0, holeCount) : [];
          const tot = byHole ? hs.reduce((a, b) => a + b, 0) : Number(p.total_score || parTot);
          liveScores.push({
            id: nextId(liveScores),
            round_id: rid,
            player_name: p.name.trim(),
            is_me: p.is_me ? 1 : 0,
            total_score: tot,
            hole_scores: byHole ? hs.join(",") : "",
            aces: byHole ? hs.filter((x) => x === 1).length : 0,
            birdies: byHole ? hs.filter((x, i) => x > 1 && x < (holePars[i] || 3)).length : 0,
            pars: byHole ? hs.filter((x, i) => x === (holePars[i] || 3)).length : 0,
            bogeys: byHole ? hs.filter((x, i) => x > (holePars[i] || 3)).length : 0,
            ob_strokes: Number(p.ob_strokes || 0),
            notes: "",
          });
        });
        const diff = meTot - parTot;
        closeSheet();
        await commitLocalEdit(`Round saved: ${meTot} (${diff === 0 ? "E" : diff > 0 ? "+" + diff : diff}) • ${players.length} player(s) 🥏`);
      };
    };
    renderDgForm();
  }

  function getMedDosageText(m) {
    if (!m) return "";
    if (m.dosage) return String(m.dosage);
    if (m.dosage_amount != null && m.dosage_amount !== "") {
      return `${Number(m.dosage_amount)}${m.dosage_unit ? " " + m.dosage_unit : ""}`.trim();
    }
    return m.dosage_unit ? String(m.dosage_unit) : "";
  }

  function parseMedDays(m) {
    const raw = m && (m.days_json ?? m.days_of_week ?? m.days);
    if (Array.isArray(raw)) return raw.map(Number).filter((n) => n >= 0 && n <= 6);
    if (typeof raw === "string" && raw.trim()) {
      try {
        const parsed = raw.trim().startsWith("[") ? JSON.parse(raw) : raw.split(",");
        if (Array.isArray(parsed)) return parsed.map(Number).filter((n) => !Number.isNaN(n) && n >= 0 && n <= 6);
      } catch {}
    }
    return [0, 1, 2, 3, 4, 5, 6];
  }

  function normSlotTime(raw) {
    const s = String(raw || "").trim();
    const match = s.match(/^(\d{1,2}):(\d{2})/);
    if (!match) return "";
    const hh = Math.min(23, Math.max(0, Number(match[1])));
    const mm = Math.min(59, Math.max(0, Number(match[2])));
    return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  }

  function getMedSlots(m) {
    if (!m) return [];
    const st = String(m.schedule_type || "daily").toLowerCase();
    if (st === "as_needed" || st === "prn") return [];
    let raw = [];
    if (Array.isArray(m.times)) raw = m.times;
    else if (typeof m.times_json === "string" && m.times_json.trim()) {
      try { const p = JSON.parse(m.times_json); if (Array.isArray(p)) raw = p; } catch {}
    } else if (typeof m.times_of_day === "string" && m.times_of_day.trim()) {
      raw = m.times_of_day.split(/[,;\n]/);
    }
    const clean = [...new Set(raw.map(normSlotTime).filter(Boolean))].sort();
    if (clean.length) return clean;
    if (st === "twice_daily") return ["08:00", "20:00"];
    if (st === "three_daily") return ["08:00", "14:00", "20:00"];
    if (st === "four_daily") return ["08:00", "12:00", "16:00", "20:00"];
    return ["08:00"];
  }

  function fmtSlotTime(hhmm) {
    const norm = normSlotTime(hhmm);
    if (!norm) return String(hhmm || "Dose");
    const [hStr, mStr] = norm.split(":");
    const h = Number(hStr);
    const ap = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${mStr} ${ap}`;
  }

  function getMedSlotLabel(hhmm) {
    const norm = normSlotTime(hhmm);
    if (!norm) return "Dose";
    const h = Number(norm.split(":")[0]);
    const period = h < 11 ? "Morning" : h < 15 ? "Midday" : h < 18 ? "Afternoon" : h < 21 ? "Evening" : "Bedtime";
    return `${period} · ${fmtSlotTime(norm)}`;
  }

  function medScheduleSummary(m) {
    if (!m) return "Daily";
    const st = String(m.schedule_type || "daily").toLowerCase();
    if (st === "as_needed" || st === "prn") return "As Needed (PRN)";
    const slots = getMedSlots(m);
    const tStr = slots.map(fmtSlotTime).join(", ");
    if (st === "one_time" || st === "once") {
      const dt = String(m.start_date || m.due_date || "").slice(0, 10);
      return `One-Time${dt ? " • " + dt : ""}${tStr ? " • " + tStr : ""}`;
    }
    if (st === "weekly" || st === "days") {
      const dn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const ds = parseMedDays(m).map((d) => dn[d]).filter(Boolean).join(", ");
      return `Weekly (${ds || "—"})${tStr ? " • " + tStr : ""}`;
    }
    if (st === "interval") {
      return `Every ${m.interval_hours || 24}h${tStr ? " • " + tStr : ""}`;
    }
    const freq = slots.length === 2 ? "Twice Daily" : slots.length === 3 ? "3× Daily" : slots.length === 4 ? "4× Daily" : slots.length > 4 ? `${slots.length}× Daily` : "Daily";
    return tStr ? `${freq} • ${tStr}` : freq;
  }

  function findSlotLog(logsToday, m, slot, totalSlots) {
    const target = String(slot || "");
    const matches = (logsToday || []).filter((l) => medLogMatches(l, m) && (String(l.scheduled_slot || "") === target || (!l.scheduled_slot && totalSlots === 1)));
    return matches.length ? matches[matches.length - 1] : null;
  }

  function inferMedFreqOption(m) {
    const st = String((m && m.schedule_type) || "daily").toLowerCase();
    if (st === "as_needed" || st === "prn") return "as_needed";
    if (st === "weekly" || st === "days") return "weekly";
    if (st === "one_time" || st === "once") return "one_time";
    const slots = getMedSlots(m);
    if (st === "twice_daily" || slots.length === 2) return "twice";
    if (st === "three_daily" || slots.length === 3) return "three";
    if (st === "four_daily" || slots.length === 4) return "four";
    return "once";
  }

  function openAddMedSheet(existing = null) {
    const m = existing || {};
    const td = todayISO();
    const initFreq = inferMedFreqOption(existing);
    const initSlots = existing ? getMedSlots(m) : ["08:00"];
    const initDays = new Set(existing ? parseMedDays(m) : [0, 1, 2, 3, 4, 5, 6]);
    const colorOpts = ["#0a84ff", "#00c805", "#f43f5e", "#a78bfa", "#f5b942", "#06b6d4", "#f97316", "#ec4899"];
    const curColor = m.color_hex || "#0a84ff";
    const withFood = Number(m.take_with_food ?? m.with_food ?? 0) === 1;
    const isAct = Number(m.is_active ?? m.active ?? 1) !== 0;

    openSheet(`
      <h3>💊 ${existing ? `Edit ${esc(m.name)}` : "Add Medication"}</h3>
      <form id="m-med-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Name</label><input class="m-input" name="name" required value="${esc(m.name || "")}" placeholder="e.g. Lisinopril, Vitamin D3, Ibuprofen" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>Dosage Amount</label><input class="m-input" type="number" step="any" name="dosage_amount" value="${m.dosage_amount != null && m.dosage_amount !== "" ? esc(m.dosage_amount) : ""}" placeholder="e.g. 20" /></div>
          <div class="m-field"><label>Unit</label><select class="m-select" name="dosage_unit">
            ${["mg", "mcg", "g", "mL", "IU", "pill", "puff", "drop", "unit"].map((u) => `<option value="${u}" ${(m.dosage_unit || "mg") === u ? "selected" : ""}>${u}</option>`).join("")}
          </select></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Type</label><select class="m-select" name="med_type">
            ${[["prescription", "Prescription"], ["otc", "OTC"], ["supplement", "Supplement"], ["vitamin", "Vitamin"]].map(([v, l]) => `<option value="${v}" ${(m.med_type || "prescription") === v ? "selected" : ""}>${l}</option>`).join("")}
          </select></div>
          <div class="m-field"><label>Form</label><select class="m-select" name="form">
            ${["tablet", "capsule", "liquid", "gummy", "injection", "inhaler", "patch", "drops", "cream", "other"].map((fm) => `<option value="${fm}" ${(m.form || "tablet") === fm ? "selected" : ""}>${fm[0].toUpperCase() + fm.slice(1)}</option>`).join("")}
          </select></div>
        </div>
        <div class="m-field">
          <label>Frequency</label>
          <select class="m-select" name="freq_mode" id="mmed-freq">
            <option value="once" ${initFreq === "once" ? "selected" : ""}>Once Daily</option>
            <option value="twice" ${initFreq === "twice" ? "selected" : ""}>Twice Daily (AM + PM)</option>
            <option value="three" ${initFreq === "three" ? "selected" : ""}>3× Daily</option>
            <option value="four" ${initFreq === "four" ? "selected" : ""}>4× Daily</option>
            <option value="weekly" ${initFreq === "weekly" ? "selected" : ""}>Specific Days of Week</option>
            <option value="as_needed" ${initFreq === "as_needed" ? "selected" : ""}>As Needed (PRN)</option>
            <option value="one_time" ${initFreq === "one_time" ? "selected" : ""}>One-Time Dose</option>
          </select>
        </div>
        <div id="mmed-times-wrap" class="m-field" style="${initFreq === "as_needed" ? "display:none" : ""}">
          <label>Dose Time(s)</label>
          <div class="m-chip-bar" style="padding:0 0 6px;flex-wrap:wrap">
            <button type="button" class="m-chip" data-mmed-preset="08:00">8 AM</button>
            <button type="button" class="m-chip" data-mmed-preset="08:00,20:00">AM+PM (8/8)</button>
            <button type="button" class="m-chip" data-mmed-preset="09:00,21:00">AM+PM (9/9)</button>
            <button type="button" class="m-chip" data-mmed-preset="08:00,14:00,20:00">3× (8/2/8)</button>
            <button type="button" class="m-chip" data-mmed-preset="21:00">Bedtime</button>
          </div>
          <div id="mmed-slots-list" style="display:flex;flex-direction:column;gap:6px"></div>
          <button type="button" class="m-btn sm" id="mmed-add-slot" style="align-self:flex-start;margin-top:4px">+ Add Dose Time</button>
        </div>
        <div id="mmed-days-wrap" class="m-field" style="${initFreq === "weekly" ? "" : "display:none"}">
          <label>Days of Week</label>
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            ${["S", "M", "T", "W", "T", "F", "S"].map((dl, idx) => `<button type="button" class="m-chip ${initDays.has(idx) ? "active" : ""}" data-mmed-day="${idx}" style="min-width:36px;justify-content:center">${dl}</button>`).join("")}
          </div>
        </div>
        <div id="mmed-date-wrap" class="m-field" style="${initFreq === "one_time" ? "" : "display:none"}">
          <label>Scheduled Date</label>
          <input class="m-input" type="date" name="start_date" value="${esc(m.start_date || td)}" />
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Supply Left (pills)</label><input class="m-input" type="number" step="any" name="pills_remaining" value="${m.pills_remaining != null ? esc(m.pills_remaining) : ""}" placeholder="30" /></div>
          <div class="m-field"><label>Low Alert At</label><input class="m-input" type="number" step="any" name="refill_remind_at" value="${m.refill_remind_at != null ? esc(m.refill_remind_at) : 7}" placeholder="7" /></div>
        </div>
        <div class="m-field"><label>Purpose / Instructions</label><input class="m-input" name="purpose" value="${esc(m.purpose || m.instructions || "")}" placeholder="e.g. Blood pressure, Allergy, Sleep" /></div>
        <div class="m-field">
          <label>Color Tag</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${colorOpts.map((hx) => `<button type="button" class="m-color-dot ${curColor === hx ? "active" : ""}" data-mmed-color="${hx}" style="background:${hx}" aria-label="${hx}"></button>`).join("")}
          </div>
          <input type="hidden" name="color_hex" id="mmed-color-val" value="${esc(curColor)}" />
        </div>
        <label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="take_with_food" ${withFood ? "checked" : ""} /><span>Take with food / meal</span></label>
        ${existing ? `<label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="is_active" ${isAct ? "checked" : ""} /><span>Active (show in today's schedule)</span></label>` : ""}
        <div class="m-field"><label>Notes (optional)</label><textarea class="m-textarea" name="notes" rows="2" placeholder="Rx #, doctor, side effects…">${esc(m.notes || "")}</textarea></div>
        <div class="m-btn-row">
          ${existing ? `<button type="button" class="m-btn" id="mmed-del" style="color:var(--red);border-color:rgba(255,80,64,0.4)">Delete</button>` : `<button type="button" class="m-btn" id="mmed-cancel">Cancel</button>`}
          <button type="submit" class="m-btn primary">${existing ? "Save Changes" : "Save Medication"}</button>
        </div>
      </form>
    `);

    let editSlots = initSlots.length ? [...initSlots] : ["08:00"];
    const editDays = new Set(initDays);
    const slotsList = document.getElementById("mmed-slots-list");
    const renderSlotRows = () => {
      if (!slotsList) return;
      slotsList.innerHTML = editSlots.map((tm, i) => `
        <div style="display:flex;gap:6px;align-items:center">
          <input type="time" class="m-input mmed-slot-inp" data-slot-idx="${i}" value="${esc(tm)}" style="flex:1" />
          <span class="m-muted" style="font-size:11.5px;min-width:66px;text-align:right">${esc(getMedSlotLabel(tm).split(" · ")[0])}</span>
          ${editSlots.length > 1 ? `<button type="button" class="m-btn sm" data-mmed-rm-slot="${i}" style="min-height:36px;padding:0 10px">×</button>` : ""}
        </div>`).join("");
      slotsList.querySelectorAll(".mmed-slot-inp").forEach((inp) => {
        inp.onchange = () => {
          const idx = Number(inp.dataset.slotIdx);
          if (inp.value) editSlots[idx] = normSlotTime(inp.value) || inp.value;
          renderSlotRows();
        };
      });
      slotsList.querySelectorAll("[data-mmed-rm-slot]").forEach((btn) => {
        btn.onclick = () => {
          editSlots.splice(Number(btn.dataset.mmedRmSlot), 1);
          if (!editSlots.length) editSlots = ["08:00"];
          renderSlotRows();
        };
      });
    };
    renderSlotRows();

    const freqSel = document.getElementById("mmed-freq");
    const timesWrap = document.getElementById("mmed-times-wrap");
    const daysWrap = document.getElementById("mmed-days-wrap");
    const dateWrap = document.getElementById("mmed-date-wrap");
    freqSel.onchange = () => {
      const fv = freqSel.value;
      timesWrap.style.display = fv === "as_needed" ? "none" : "";
      daysWrap.style.display = fv === "weekly" ? "" : "none";
      dateWrap.style.display = fv === "one_time" ? "" : "none";
      if (fv === "once") editSlots = ["08:00"];
      else if (fv === "twice") editSlots = ["08:00", "20:00"];
      else if (fv === "three") editSlots = ["08:00", "14:00", "20:00"];
      else if (fv === "four") editSlots = ["08:00", "12:00", "16:00", "20:00"];
      renderSlotRows();
    };
    document.getElementById("mmed-add-slot").onclick = () => {
      const nextDef = editSlots.includes("08:00") ? (editSlots.includes("20:00") ? "14:00" : "20:00") : "08:00";
      editSlots.push(nextDef);
      renderSlotRows();
    };
    document.querySelectorAll("[data-mmed-preset]").forEach((btn) => {
      btn.onclick = () => {
        editSlots = btn.dataset.mmedPreset.split(",").map(normSlotTime).filter(Boolean);
        if (editSlots.length === 2 && freqSel.value !== "weekly") freqSel.value = "twice";
        else if (editSlots.length === 3 && freqSel.value !== "weekly") freqSel.value = "three";
        else if (editSlots.length === 1 && freqSel.value !== "weekly" && freqSel.value !== "one_time") freqSel.value = "once";
        renderSlotRows();
      };
    });
    document.querySelectorAll("[data-mmed-day]").forEach((btn) => {
      btn.onclick = () => {
        const d = Number(btn.dataset.mmedDay);
        if (editDays.has(d)) editDays.delete(d); else editDays.add(d);
        btn.classList.toggle("active", editDays.has(d));
      };
    });
    document.querySelectorAll("[data-mmed-color]").forEach((btn) => {
      btn.onclick = () => {
        document.getElementById("mmed-color-val").value = btn.dataset.mmedColor;
        document.querySelectorAll("[data-mmed-color]").forEach((b) => b.classList.toggle("active", b === btn));
      };
    });
    const cancelBtn = document.getElementById("mmed-cancel");
    if (cancelBtn) cancelBtn.onclick = closeSheet;
    const delBtn = document.getElementById("mmed-del");
    if (delBtn) delBtn.onclick = async () => {
      if (!confirm(`Delete "${m.name}" and keep past logs?`)) return;
      const arr = ensureTable("medications");
      const idx = arr.findIndex((x) => String(x.id) === String(m.id));
      if (idx >= 0) arr.splice(idx, 1);
      closeSheet();
      await commitLocalEdit(`Deleted ${m.name}`);
    };
    if (window.LifeLedgerMedCatalog && window.LifeLedgerMedCatalog.attachAutocomplete) {
      window.LifeLedgerMedCatalog.attachAutocomplete(document.getElementById("m-med-form"));
    }
    document.getElementById("m-med-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const fv = f.freq_mode.value;
      const schedType = (fv === "once" || fv === "twice" || fv === "three" || fv === "four") ? "daily" : fv;
      const cleanSlots = fv === "as_needed" ? [] : [...new Set(editSlots.map(normSlotTime).filter(Boolean))].sort();
      const doseAmt = f.dosage_amount.value !== "" ? Number(f.dosage_amount.value) : null;
      const doseUnit = f.dosage_unit.value || "mg";
      const dosageStr = doseAmt != null ? `${doseAmt} ${doseUnit}` : "";
      const daysArr = [...editDays].sort((a, b) => a - b);
      const payload = {
        name: f.name.value.trim(),
        med_type: f.med_type.value || "prescription",
        form: f.form.value || "tablet",
        dosage_amount: doseAmt,
        dosage_unit: doseUnit,
        dosage: dosageStr,
        schedule_type: schedType,
        times_json: JSON.stringify(cleanSlots.length ? cleanSlots : (fv === "as_needed" ? [] : ["08:00"])),
        times_of_day: cleanSlots.join(","),
        days_json: JSON.stringify(daysArr.length ? daysArr : [0, 1, 2, 3, 4, 5, 6]),
        start_date: fv === "one_time" ? (f.start_date.value || td) : (m.start_date || td),
        color_hex: f.color_hex.value || "#0a84ff",
        icon: m.icon || "💊",
        pills_remaining: f.pills_remaining.value !== "" ? Number(f.pills_remaining.value) : null,
        refill_remind_at: f.refill_remind_at.value !== "" ? Number(f.refill_remind_at.value) : 7,
        purpose: f.purpose.value.trim(),
        instructions: f.purpose.value.trim(),
        take_with_food: f.take_with_food.checked ? 1 : 0,
        with_food: f.take_with_food.checked ? 1 : 0,
        notes: f.notes.value.trim(),
        is_active: existing ? (f.is_active && f.is_active.checked ? 1 : 0) : 1,
      };
      const arr = ensureTable("medications");
      if (existing) Object.assign(existing, payload);
      else arr.push({ id: nextId(arr), ...payload, created_at: new Date().toISOString() });
      closeSheet();
      await commitLocalEdit(existing ? `Updated ${payload.name} 💊` : `Added ${payload.name} 💊`);
    };
  }

  function openNoteSheet(existing = null) {
    const n = existing || { title: "", content: "", is_pinned: 0 };
    const initWords = (String(n.content || "").trim().match(/\S+/g) || []).length;
    openSheet(`
      <form id="m-note-form" class="m-note-fs-form">
        <div class="m-note-fs-top">
          <button type="button" class="m-btn sm" id="mn-cancel">‹ Done</button>
          <span class="m-muted" id="mn-wc" style="font-size:11.5px">${initWords} word${initWords === 1 ? "" : "s"}</span>
          <button type="submit" class="m-btn primary sm">Save</button>
        </div>
        <input class="m-note-fs-title" name="title" required value="${esc(n.title || "")}" placeholder="Note title…" />
        <textarea class="m-note-fs-body" name="content" id="mn-body" placeholder="Start writing…">${esc(n.content || "")}</textarea>
        <div class="m-note-fs-foot">
          <label class="m-toggle-row" style="padding:0;min-height:auto;gap:6px;font-size:12px"><input type="checkbox" class="m-row-check" name="is_pinned" ${n.is_pinned ? "checked" : ""} /><span>Pin</span></label>
          ${existing ? `<button type="button" class="m-btn danger sm" id="mn-del" style="margin-left:auto">Delete</button>` : ""}
        </div>
      </form>
    `);
    const sheetEl = document.querySelector("#m-modal-host .m-sheet");
    if (sheetEl) sheetEl.classList.add("m-sheet-fullscreen");
    const restoreSheet = () => { if (sheetEl) sheetEl.classList.remove("m-sheet-fullscreen"); };
    const closeNote = () => { restoreSheet(); closeSheet(); };
    document.getElementById("mn-cancel").onclick = closeNote;
    const bodyEl = document.getElementById("mn-body");
    const wcEl = document.getElementById("mn-wc");
    if (bodyEl && wcEl) {
      bodyEl.oninput = () => {
        const c = (bodyEl.value.trim().match(/\S+/g) || []).length;
        wcEl.textContent = `${c} word${c === 1 ? "" : "s"}`;
      };
      if (existing) setTimeout(() => bodyEl.focus(), 60);
    }
    const delBtn = document.getElementById("mn-del");
    if (delBtn && existing) delBtn.onclick = async () => {
      if (!confirm("Delete this note?")) return;
      const arr = ensureTable("notes");
      const ix = arr.findIndex((x) => String(x.id) === String(existing.id));
      if (ix >= 0) arr.splice(ix, 1);
      closeNote();
      await commitLocalEdit("Note deleted");
    };
    document.getElementById("m-note-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("notes");
      const pinned = f.is_pinned && f.is_pinned.checked ? 1 : 0;
      if (existing) { existing.title = f.title.value.trim(); existing.content = f.content.value; existing.is_pinned = pinned; existing.updated_at = new Date().toISOString(); }
      else arr.push({ id: nextId(arr), title: f.title.value.trim(), content: f.content.value, is_pinned: pinned, updated_at: new Date().toISOString() });
      closeNote();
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

  async function logMedDose(medId, status, slot = "") {
    const med = tbl("medications").find((m) => String(m.id) === String(medId));
    if (!med) return;
    const logs = ensureTable("medication_logs");
    const td = todayISO();
    const now = new Date();
    const logTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const iso = now.toISOString();
    const slots = getMedSlots(med);
    const normSlot = slot ? (slot === "prn" ? "prn" : (normSlotTime(slot) || slot)) : (slots[0] || "");

    const adjustSupply = (delta) => {
      if (med.pills_remaining == null || med.pills_remaining === "") return;
      med.pills_remaining = Math.max(0, Math.round((Number(med.pills_remaining) + delta) * 100) / 100);
    };

    if (status === "prn") {
      logs.push({
        id: nextId(logs), med_id: Number(medId), log_date: td, log_time: logTime,
        scheduled_slot: "prn", status: "taken", dose_taken: 1, notes: "", created_at: iso, taken_at: iso,
      });
      adjustSupply(-1);
      await commitLocalEdit(`Logged ${med.name} (PRN) 💊`);
      return;
    }

    const matchIdx = logs.findIndex((l) =>
      String(l.log_date || l.date || "").slice(0, 10) === td &&
      medLogMatches(l, med) &&
      (String(l.scheduled_slot || "") === String(normSlot) || (!l.scheduled_slot && slots.length <= 1))
    );
    const prev = matchIdx >= 0 ? logs[matchIdx] : null;

    if (status === "undo") {
      if (normSlot === "prn") {
        // Remove latest PRN log for today
        for (let i = logs.length - 1; i >= 0; i--) {
          const l = logs[i];
          if (String(l.log_date || l.date || "").slice(0, 10) === td && medLogMatches(l, med) && l.scheduled_slot === "prn") {
            logs.splice(i, 1);
            adjustSupply(1);
            await commitLocalEdit(`Undid ${med.name} PRN dose`);
            return;
          }
        }
        return;
      }
      if (!prev) return;
      logs.splice(matchIdx, 1);
      if (prev.status === "taken") adjustSupply(1);
      await commitLocalEdit(`Reset ${med.name}${normSlot ? " (" + fmtSlotTime(normSlot) + ")" : ""}`);
      return;
    }

    if (prev) {
      if (prev.status === status) {
        toast(`Already marked ${status} for ${normSlot ? fmtSlotTime(normSlot) : med.name}`);
        return;
      }
      if (prev.status === "taken" && status === "skipped") adjustSupply(1);
      else if (prev.status !== "taken" && status === "taken") adjustSupply(-1);
      prev.status = status;
      prev.scheduled_slot = normSlot;
      prev.log_time = logTime;
      prev.taken_at = iso;
    } else {
      logs.push({
        id: nextId(logs), med_id: Number(medId), log_date: td, log_time: logTime,
        scheduled_slot: normSlot, status, dose_taken: 1, notes: "", created_at: iso, taken_at: iso,
      });
      if (status === "taken") adjustSupply(-1);
    }
    const label = normSlot ? ` (${fmtSlotTime(normSlot)})` : "";
    await commitLocalEdit(status === "taken" ? `Took ${med.name}${label} 💊` : `Skipped ${med.name}${label}`);
  }

  function advanceBillingDate(dateStr, freq) {
    const base = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? new Date(dateStr + "T12:00:00") : new Date();
    const f = String(freq || "monthly").toLowerCase();
    if (f.includes("week") && f.includes("bi")) base.setDate(base.getDate() + 14);
    else if (f.includes("week")) base.setDate(base.getDate() + 7);
    else if (f.includes("quarter")) base.setMonth(base.getMonth() + 3);
    else if (f.includes("year") || f.includes("annual")) base.setFullYear(base.getFullYear() + 1);
    else base.setMonth(base.getMonth() + 1);
    return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}-${String(base.getDate()).padStart(2, "0")}`;
  }

  async function markBillPaidToday(subId) {
    const sub = tbl("subscriptions").find((s) => String(s.id) === String(subId));
    if (!sub) return;
    const td = todayISO();
    const txArr = ensureTable("transactions");
    txArr.push({
      id: nextId(txArr),
      date: td,
      merchant: sub.name || "Bill",
      description: `Bill paid via Check-In (${sub.frequency || "monthly"})`,
      amount: Math.abs(Number(sub.amount || 0)),
      type: "expense",
      category: sub.category || "Bills & Subscriptions",
      account_id: sub.account_id || null,
      created_at: new Date().toISOString(),
    });
    sub.last_paid_date = td;
    sub.next_due_date = advanceBillingDate(sub.next_due_date || td, sub.frequency || sub.billing_cycle || "monthly");
    await commitLocalEdit(`Marked ${sub.name} paid ✓`);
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
            <div class="m-field"><label for="au-username">Username</label><input class="m-input" id="au-username" type="text" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" required placeholder="yourname" /></div>
            <div class="m-field"><label for="au-password">${isReg && state.regVaultMode === "single_password" ? "Password (Login + Vault, min 8 chars)" : `Account Password${isReg ? " (min 8 chars)" : ""}`}</label><div class="m-pw-wrap"><input class="m-input" id="au-password" type="password" name="password" autocomplete="${isReg ? "new-password" : "current-password"}" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" required placeholder="••••••••" /><button type="button" class="m-pw-toggle" data-toggle-pw="au-password" aria-label="Show or hide password">Show</button></div></div>
            ${isReg ? `
              <div class="m-field"><label for="au-email">Email (optional — 2FA &amp; reset)</label><input class="m-input" id="au-email" type="email" name="email" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="you@example.com" /></div>
              <div class="m-field"><label for="au-vault-mode">Password Mode</label><select class="m-select" id="au-vault-mode" name="auth_mode"><option value="two_password" ${state.regVaultMode !== "single_password" ? "selected" : ""}>Mode B — Two-Password (Separate Login &amp; Vault)</option><option value="single_password" ${state.regVaultMode === "single_password" ? "selected" : ""}>Mode A — Single-Password (One-Step Login &amp; Unlock)</option></select></div>
              ${state.regVaultMode === "single_password" ? `<div class="m-banner warn" style="font-size:11.5px;line-height:1.45">Convenient one-step login &amp; unlock. Risk: if your login password is compromised, your vault is too (2FA strongly recommended). Email resets still cannot recover your vault without your Recovery Key.</div>` : ""}
            ` : ""}
            ${!isReg ? `<label class="m-toggle-row" for="au-keep-login"><input type="checkbox" class="m-row-check" id="au-keep-login" name="keep_signed_in" ${readPref("keep_login", "1") !== "0" ? "checked" : ""} /><span><strong>Keep me signed in</strong> on this phone (90 days)</span></label>` : ""}
            <button type="submit" class="m-btn primary" id="m-auth-submit">${isReg ? "Submit Account Request" : "Sign In"}</button>
            ${!isReg ? `<button type="button" class="m-btn sm" id="btn-au-forgot-pw" style="width:100%">🔑 Forgot Password? (Email Reset)</button>` : ""}
          </form>
        </div>
        <div class="m-banner warn" style="font-size:12px;line-height:1.45">
          <strong>🌐 External Server &amp; Privacy Notice:</strong> This mobile web app loads from and connects to <code>${esc(window.location.host)}</code>. Your data stays <strong>local on this device</strong> except when syncing. Whether you know the server admin or not, syncing sends data to an external server — it is <strong>ALWAYS encrypted on your phone (AES-256-GCM)</strong> before upload (the server never sees plaintext or keys, only metadata like username, IP, timestamps &amp; size).
        </div>
        ${!isStandaloneIOS() ? `<div class="m-card" style="font-size:12.5px"><div class="m-card-title">📲 Install on iPhone</div><div class="m-sec">Open in Safari → <strong>Share</strong> → <strong>Add to Home Screen</strong> for persistent encrypted offline storage.</div></div>` : ""}
        <div class="m-muted" style="text-align:center;font-size:11.5px;margin-top:4px">LifeLedger Mobile <strong>v${PWA_VERSION}</strong></div>
      </div>
    `;
  }

  function render2FAScreen() {
    const ch = state.pending2fa || { methods: ["totp"], user: {} };
    const methods = Array.isArray(ch.methods) ? ch.methods : ["totp"];
    const curMethod = state.twofaMethod && methods.includes(state.twofaMethod) ? state.twofaMethod : methods[0] || "totp";
    return `
      <div class="m-auth-wrap">
        <div class="m-auth-head"><div class="m-logo-mark"><span style="font-size:26px">🛡</span></div><h1>Two-Factor Check</h1><p>Signing in as <strong>${esc((ch.user && ch.user.username) || "")}</strong>${ch.email_hint ? ` • ${esc(ch.email_hint)}` : ""}.</p></div>
        <div class="m-card">
          ${state.twofaErr ? `<div class="m-banner err">${esc(state.twofaErr)}</div>` : ""}
          ${state.twofaMsg ? `<div class="m-banner ok">${esc(state.twofaMsg)}</div>` : ""}
          <form id="m-2fa-form" style="display:flex;flex-direction:column;gap:12px">
            <div class="m-field">
              <label for="m-2fa-method">Verification Method</label>
              <select class="m-select" id="m-2fa-method" name="method">
                ${methods.includes("totp") ? `<option value="totp" ${curMethod === "totp" ? "selected" : ""}>Authenticator App (6-digit TOTP)</option>` : ""}
                ${methods.includes("email") ? `<option value="email" ${curMethod === "email" ? "selected" : ""}>Email OTP (6-digit code)</option>` : ""}
                ${methods.includes("backup") ? `<option value="backup" ${curMethod === "backup" ? "selected" : ""}>Single-Use Backup Code (XXXX-XXXX)</option>` : ""}
              </select>
            </div>
            ${curMethod === "email" ? `<button type="button" class="m-btn sm" id="btn-m-2fa-send-email">✉ Send / Resend Email Code</button>` : ""}
            <div class="m-field"><label for="m-2fa-code">Verification Code</label><input class="m-input" id="m-2fa-code" type="text" name="code" autocomplete="one-time-code" required placeholder="${curMethod === "backup" ? "XXXX-XXXX" : "123456"}" /></div>
            <button type="submit" class="m-btn primary" id="btn-m-2fa-submit">Verify &amp; Sign In</button>
            <button type="button" class="m-btn sm" id="btn-m-2fa-cancel">Cancel</button>
          </form>
        </div>
        <div class="m-muted" style="text-align:center;font-size:11.5px">Your vault key remains strictly in RAM until verification succeeds.</div>
      </div>
    `;
  }

  function bind2FAEvents() {
    const ch = state.pending2fa;
    if (!ch) { state.screen = "auth"; render(); return; }
    const msel = document.getElementById("m-2fa-method");
    if (msel) msel.onchange = () => { state.twofaMethod = msel.value; state.twofaErr = ""; render(); };
    const sbtn = document.getElementById("btn-m-2fa-send-email");
    if (sbtn) {
      sbtn.onclick = async () => {
        sbtn.disabled = true;
        state.twofaErr = ""; state.twofaMsg = "";
        try {
          const r = await api("/sync/v1/auth/2fa/send-email-otp", { method: "POST", noAuth: true, body: JSON.stringify({ pending_token: ch.pending_token }) });
          state.twofaMsg = r.message || "Email verification code sent!";
        } catch (err) {
          state.twofaErr = err.message;
        }
        render();
      };
    }
    document.getElementById("btn-m-2fa-cancel").onclick = () => {
      Crypto.clearPendingVaultKey();
      state.pending2fa = null; state.twofaErr = ""; state.twofaMsg = ""; state.screen = "auth"; render();
    };
    document.getElementById("m-2fa-form").onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById("btn-m-2fa-submit");
      btn.disabled = true;
      state.twofaErr = ""; state.twofaMsg = "";
      try {
        const res = await api("/sync/v1/auth/2fa/verify", {
          method: "POST",
          noAuth: true,
          body: JSON.stringify({
            pending_token: ch.pending_token,
            method: e.target.method.value,
            code: e.target.code.value.trim(),
          }),
        });
        const pvk = Crypto.getPendingVaultKey();
        Crypto.clearPendingVaultKey();
        const keepLogin = Boolean(ch.keepLogin);
        state.pending2fa = null;
        state.auth = {
          server_url: window.location.origin,
          token: res.token,
          session_id: res.session_id,
          user_id: res.user.user_id,
          username: res.user.username,
          role: res.user.role,
          auth_mode: res.user.auth_mode || "two_password",
          auth_salt: res.user.auth_salt || "",
          auth_iters: Number(res.user.auth_iters || Crypto.PBKDF2_ITERS),
          email: res.user.email || "",
          totp_enabled: Boolean(res.user.totp_enabled),
          email_otp_enabled: Boolean(res.user.email_otp_enabled),
          backup_codes_remaining: Number(res.backup_codes_remaining || 0),
          device_id: res.device_id,
          device_name: res.device_name,
          stay_signed_in: keepLogin,
          last_rev: 0,
          last_sync_at: "",
        };
        await Store.setAuth(state.auth);
        await Store.requestPersistentStorage();
        await fetchKeystore();
        state.unlockErr = "";
        if (pvk && state.auth.auth_mode === "single_password") {
          if (!state.keystoreExists) {
            const created = await Crypto.createKeystoreWithVaultKey(pvk, state.auth.user_id, null, state.auth.auth_salt, state.auth.auth_iters);
            await api("/sync/v1/keystore", { method: "PUT", body: JSON.stringify(created.keystore) });
            state.keystoreExists = true; state.keystore = created.keystore; state.newRecoveryKey = created.recoveryKey;
            if (keepLogin) await Store.setDeviceKey(Crypto.getRuntimeKey());
            state.screen = "unlock"; render(); return;
          }
          await Crypto.unlockWithVaultKey(pvk, state.keystore, state.auth.user_id);
          if (keepLogin) await Store.setDeviceKey(Crypto.getRuntimeKey());
          else await Store.clearDeviceKey();
          await loadEncryptedLocalSnapshot();
          state.screen = "app"; render();
          await pullLatestFromServer({ silent: true }); fetchDevices(); return;
        }
        state.screen = "unlock"; render();
      } catch (err) {
        state.twofaErr = err.message;
        render();
      }
    };
  }

  function openMobileBackupCodesSheet(codes) {
    const formatted = (codes || []).join("\n");
    openSheet(`
      <h3>🛟 Save Your 8 Backup Codes</h3>
      <div class="m-banner warn" style="font-size:11.5px">Single-use codes stored hashed on the server — shown <strong>only once</strong>.</div>
      <pre class="m-rec-box" style="font-family:monospace;font-size:13.5px;text-align:center;line-height:1.7">${esc(formatted)}</pre>
      <div class="m-btn-row">
        <button type="button" class="m-btn" id="m-bc-copy">📋 Copy</button>
        <button type="button" class="m-btn primary" id="m-bc-done">I Saved Them</button>
      </div>
    `);
    document.getElementById("m-bc-copy").onclick = async () => { try { await navigator.clipboard.writeText(formatted); toast("Copied!"); } catch { toast("Copy manually."); } };
    document.getElementById("m-bc-done").onclick = closeSheet;
  }

  async function openMobileEmailResetSheet(prefillToken) {
    let smtpOn = true;
    try { const cap = await api("/sync/v1/auth/capabilities", { method: "GET", noAuth: true }); smtpOn = Boolean(cap.smtp_enabled); } catch {}
    openSheet(`
      <h3>🔑 Forgot Password? (Email Reset)</h3>
      <div class="m-banner warn" style="font-size:11.5px;line-height:1.45">Resetting your password via email restores account login, but does NOT decrypt your existing vault. To keep your data, enter your Recovery Key after resetting; otherwise you will need to wipe and recreate your vault.</div>
      ${!smtpOn ? `<div class="m-muted" style="font-size:12px">SMTP email service is not configured on this server yet. Use an already-unlocked device with your Recovery Key or contact the server admin.</div><button type="button" class="m-btn" id="m-pr-close">Close</button>` : `
        <div id="m-pr-err" class="m-banner err hidden"></div>
        <div id="m-pr-ok" class="m-banner ok hidden"></div>
        <form id="m-pr-req" style="display:flex;flex-direction:column;gap:8px">
          <div class="m-field"><label>Username or Email</label><input class="m-input" type="text" name="identifier" required placeholder="yourname or you@example.com" /></div>
          <button type="submit" class="m-btn primary sm">Send 15-Min Reset Email</button>
        </form>
        <form id="m-pr-conf" style="display:flex;flex-direction:column;gap:8px;margin-top:10px;border-top:1px solid var(--border-subtle);padding-top:10px">
          <div class="m-field"><label>Reset Token</label><input class="m-input" type="text" name="token" required minlength="20" value="${esc(prefillToken || "")}" placeholder="Paste token from email" /></div>
          <div class="m-field"><label>New Password (min 8 chars)</label><input class="m-input" type="password" name="new_password" required minlength="8" autocomplete="new-password" /></div>
          <button type="submit" class="m-btn sm">Reset Password &amp; Revoke Sessions</button>
        </form>
      `}
    `);
    const cl = document.getElementById("m-pr-close");
    if (cl) cl.onclick = closeSheet;
    const errEl = document.getElementById("m-pr-err");
    const okEl = document.getElementById("m-pr-ok");
    const reqF = document.getElementById("m-pr-req");
    if (reqF) reqF.onsubmit = async (e) => {
      e.preventDefault(); errEl.classList.add("hidden"); okEl.classList.add("hidden");
      try {
        const r = await api("/sync/v1/auth/password-reset/request", { method: "POST", noAuth: true, body: JSON.stringify({ identifier: e.target.identifier.value.trim() }) });
        okEl.textContent = r.message || "Reset email sent if matching!"; okEl.classList.remove("hidden");
      } catch (err) { errEl.textContent = err.message; errEl.classList.remove("hidden"); }
    };
    const cnfF = document.getElementById("m-pr-conf");
    if (cnfF) cnfF.onsubmit = async (e) => {
      e.preventDefault(); errEl.classList.add("hidden"); okEl.classList.add("hidden");
      try {
        const tok = e.target.token.value.trim();
        const np = e.target.new_password.value;
        const insp = await api(`/sync/v1/auth/password-reset/inspect?token=${encodeURIComponent(tok)}`, { method: "GET", noAuth: true });
        if (!insp || !insp.valid) throw new Error((insp && insp.error) || "Invalid reset token.");
        const body = { token: tok };
        if (insp.auth_mode === "single_password") {
          const ns = Crypto.generateAuthSalt();
          const d = await Crypto.deriveLinkedKeys(np, ns, Crypto.PBKDF2_ITERS);
          body.new_auth_hash = d.auth_hash; body.new_auth_salt = ns; body.new_auth_iters = Crypto.PBKDF2_ITERS;
        } else body.new_password = np;
        await api("/sync/v1/auth/password-reset/confirm", { method: "POST", noAuth: true, body: JSON.stringify(body) });
        closeSheet();
        state.authMsg = "Password reset! Sign in now and enter your Recovery Key to keep your existing vault.";
        state.authErr = "";
        try { window.history.replaceState({}, "", window.location.pathname); } catch {}
        render();
      } catch (err) { errEl.textContent = err.message; errEl.classList.remove("hidden"); }
    };
  }

  async function openMobileTwoFASheet() {
    let info = { email: "", totp_enabled: false, email_otp_enabled: false, backup_codes_remaining: 0, smtp_enabled: false };
    try { info = await api("/sync/v1/me/2fa"); } catch {}
    const isSingle = Boolean(state.auth && state.auth.auth_mode === "single_password" && state.auth.auth_salt);
    openSheet(`
      <h3>🛡 Two-Factor Auth &amp; Email</h3>
      <div class="m-muted" style="font-size:11.5px;line-height:1.4">SMTP Email: <strong>${info.smtp_enabled ? "Configured ✓" : "Not configured (TOTP still works offline)"}</strong> • Backup codes: <strong>${info.backup_codes_remaining || 0}/8</strong></div>
      <div id="m-2fa-m-err" class="m-banner err hidden"></div>
      <form id="m-email-upd-form" style="display:flex;gap:8px;align-items:center">
        <input class="m-input" type="email" name="email" value="${esc(info.email || "")}" placeholder="you@example.com" style="flex:1" />
        <button type="submit" class="m-btn sm">Save</button>
      </form>
      <div class="m-btn-row">
        ${info.totp_enabled
          ? `<button type="button" class="m-btn danger sm" id="m-totp-dis">Disable TOTP</button>`
          : `<button type="button" class="m-btn primary sm" id="m-totp-setup">📱 Set Up TOTP</button>`}
        ${info.email_otp_enabled
          ? `<button type="button" class="m-btn danger sm" id="m-eotp-dis">Disable Email OTP</button>`
          : `<button type="button" class="m-btn sm" id="m-eotp-en" ${!info.smtp_enabled ? "disabled" : ""}>✉ Enable Email OTP</button>`}
      </div>
      ${(info.totp_enabled || info.email_otp_enabled) ? `<button type="button" class="m-btn sm" id="m-bc-regen" style="width:100%">↻ Regenerate 8 Backup Codes</button>` : ""}
      <button type="button" class="m-btn sm" id="m-2fa-m-close">Done</button>
    `);
    const errEl = document.getElementById("m-2fa-m-err");
    const showErr = (m) => { errEl.textContent = m; errEl.classList.remove("hidden"); };
    document.getElementById("m-2fa-m-close").onclick = closeSheet;
    document.getElementById("m-email-upd-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api("/sync/v1/me/email", { method: "PUT", body: JSON.stringify({ email: e.target.email.value.trim() }) });
        state.auth.email = r.email || ""; await Store.setAuth(state.auth);
        toast("Email saved ✓"); openMobileTwoFASheet();
      } catch (err) { showErr(err.message); }
    };
    const ts = document.getElementById("m-totp-setup");
    if (ts) ts.onclick = async () => {
      try {
        const setup = await api("/sync/v1/me/2fa/totp/setup", { method: "POST", body: "{}" });
        openSheet(`
          <h3>📱 Set Up Authenticator App</h3>
          <div style="display:flex;flex-direction:column;align-items:center;gap:8px">
            <img src="${esc(setup.qr_svg_data_uri)}" alt="TOTP QR Code" width="176" height="176" style="background:#fff;padding:6px;border-radius:10px" />
            <code style="font-size:12px;letter-spacing:0.06em;word-break:break-all;text-align:center">${esc(setup.secret)}</code>
          </div>
          <div id="m-ts-err" class="m-banner err hidden"></div>
          <form id="m-ts-form" style="display:flex;flex-direction:column;gap:8px">
            <input class="m-input" type="text" name="code" required inputmode="numeric" maxlength="6" placeholder="Enter 6-digit code" />
            <button type="submit" class="m-btn primary">Activate TOTP</button>
          </form>
        `);
        document.getElementById("m-ts-form").onsubmit = async (e) => {
          e.preventDefault();
          try {
            const en = await api("/sync/v1/me/2fa/totp/enable", { method: "POST", body: JSON.stringify({ code: e.target.code.value.trim() }) });
            toast("TOTP 2FA enabled ✓");
            if (en.backup_codes && en.backup_codes.length) openMobileBackupCodesSheet(en.backup_codes);
            else openMobileTwoFASheet();
          } catch (err) { const te = document.getElementById("m-ts-err"); te.textContent = err.message; te.classList.remove("hidden"); }
        };
      } catch (err) { showErr(err.message); }
    };
    const td = document.getElementById("m-totp-dis");
    if (td) td.onclick = async () => {
      const code = prompt("Enter a current 6-digit TOTP code to disable TOTP:") || "";
      if (!code.trim()) return;
      try { await api("/sync/v1/me/2fa/totp/disable", { method: "POST", body: JSON.stringify({ code: code.trim() }) }); toast("TOTP disabled."); openMobileTwoFASheet(); }
      catch (err) { showErr(err.message); }
    };
    const ee = document.getElementById("m-eotp-en");
    if (ee) ee.onclick = async () => {
      try {
        await api("/sync/v1/me/2fa/email/send-setup", { method: "POST", body: JSON.stringify({ email: info.email }) });
        const code = prompt("Enter the 6-digit confirmation code sent to your email:") || "";
        if (!code.trim()) return;
        const en = await api("/sync/v1/me/2fa/email/enable", { method: "POST", body: JSON.stringify({ code: code.trim() }) });
        toast("Email OTP enabled ✓");
        if (en.backup_codes && en.backup_codes.length) openMobileBackupCodesSheet(en.backup_codes);
        else openMobileTwoFASheet();
      } catch (err) { showErr(err.message); }
    };
    const ed = document.getElementById("m-eotp-dis");
    if (ed) ed.onclick = async () => {
      const pw = prompt("Confirm your current account password to disable Email OTP:") || "";
      if (!pw) return;
      try {
        const body = isSingle ? { auth_hash: (await Crypto.deriveLinkedKeys(pw, state.auth.auth_salt, state.auth.auth_iters)).auth_hash } : { password: pw };
        await api("/sync/v1/me/2fa/email/disable", { method: "POST", body: JSON.stringify(body) });
        toast("Email OTP disabled."); openMobileTwoFASheet();
      } catch (err) { showErr(err.message); }
    };
    const br = document.getElementById("m-bc-regen");
    if (br) br.onclick = async () => {
      const pw = prompt("Confirm your current account password to generate 8 new backup codes:") || "";
      if (!pw) return;
      try {
        const body = isSingle ? { auth_hash: (await Crypto.deriveLinkedKeys(pw, state.auth.auth_salt, state.auth.auth_iters)).auth_hash } : { password: pw };
        const res = await api("/sync/v1/me/2fa/backup-codes/regenerate", { method: "POST", body: JSON.stringify(body) });
        openMobileBackupCodesSheet(res.backup_codes || []);
      } catch (err) { showErr(err.message); }
    };
  }

  function renderUnlockScreen() {
    if (state.newRecoveryKey) {
      return `
        <div class="m-auth-wrap">
          <div class="m-auth-head"><div class="m-logo-mark"><span style="font-size:26px">🛟</span></div><h1>Save Your Recovery Key</h1><p>Write down this 32-character key offline.</p></div>
          <div class="m-card"><div class="m-rec-box" style="font-family:monospace;font-size:14px;letter-spacing:0.06em;text-align:center">${esc(state.newRecoveryKey)}</div><button type="button" class="m-btn primary" id="btn-rec-done">I Saved It — Open LifeLedger</button></div>
        </div>
      `;
    }
    const isRecover = state.unlockMode === "recover";
    const needCreate = !state.keystoreExists;
    const isSingle = Boolean(state.auth && state.auth.auth_mode === "single_password");
    return `
      <div class="m-auth-wrap">
        <div class="m-auth-head"><div class="m-logo-mark"><span style="font-size:26px">🔐</span></div><h1>${needCreate ? "Create Encryption Key" : "Unlock Your Data"}</h1><p>Signed in as <strong>${esc(state.auth && state.auth.username)}</strong> • ${isSingle ? "Single-Password Mode" : "Decrypts on-device only"}.</p></div>
        <div class="m-card">
          ${!needCreate ? `<div class="m-seg"><button type="button" class="${!isRecover ? "active" : ""}" id="uk-tab-pass">${isSingle ? "Password" : "Passphrase"}</button><button type="button" class="${isRecover ? "active" : ""}" id="uk-tab-rec">Recovery Key</button></div>` : ""}
          ${state.unlockErr ? `<div class="m-banner err">${esc(state.unlockErr)}</div>` : ""}
          <form id="m-unlock-form" style="display:flex;flex-direction:column;gap:12px">
            ${isRecover && !needCreate ? `
              <div class="m-field"><label for="uk-recovery-key">32-Char Recovery Key (or legacy 24 words)</label><textarea class="m-textarea" id="uk-recovery-key" name="recovery_key" autocapitalize="none" autocorrect="off" spellcheck="false" required placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></textarea></div>
              <div class="m-field"><label for="uk-passphrase">${isSingle ? "New Password (min 8 chars)" : "New Passphrase (min 10 chars)"}</label><div class="m-pw-wrap"><input class="m-input" id="uk-passphrase" type="password" name="passphrase" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" required placeholder="Enter new password" /><button type="button" class="m-pw-toggle" data-toggle-pw="uk-passphrase" aria-label="Show or hide passphrase">Show</button></div></div>
            ` : `<div class="m-field"><label for="uk-passphrase">${isSingle ? "Account Password (Unlocks Vault)" : needCreate ? "New Sync Passphrase (min 10 chars)" : "Sync Encryption Passphrase"}</label><div class="m-pw-wrap"><input class="m-input" id="uk-passphrase" type="password" name="passphrase" autocomplete="${needCreate ? "new-password" : "current-password"}" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" required placeholder="Enter password" /><button type="button" class="m-pw-toggle" data-toggle-pw="uk-passphrase" aria-label="Show or hide passphrase">Show</button></div></div>`}
            <label class="m-toggle-row" for="uk-stay-signed-in"><input type="checkbox" class="m-row-check" id="uk-stay-signed-in" name="stay_signed_in" checked /><span><strong>Stay signed in</strong> (non-extractable key handle in IndexedDB)</span></label>
            <button type="submit" class="m-btn primary" id="m-unlock-btn">${needCreate ? "Create Key & Unlock" : isRecover ? "Recover & Unlock" : "Unlock LifeLedger"}</button>
          </form>
          <button type="button" class="m-btn sm" id="m-unlock-signout">Sign Out / Switch Account</button>
          ${!needCreate ? `<button type="button" class="m-btn danger sm" id="btn-uk-reset-vault" style="width:100%">Forgot both? Archive Old Data &amp; Start Fresh</button>` : ""}
        </div>
        <div class="m-muted" style="text-align:center;font-size:11.5px;margin-top:4px">LifeLedger Mobile <strong>v${PWA_VERSION}</strong></div>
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

  function confirmMobileShortPin(secret, label = "this lock") {
    const s = String(secret || "");
    const digitsOnly = /^\d+$/.test(s);
    if (s.length < 8 || (digitsOnly && s.length < 10)) {
      return confirm(`⚠ Short PIN Warning (${s.length} chars)\n\nA short ${digitsOnly ? "PIN" : "passphrase"} for ${label} is still encrypted with AES-256-GCM, but anyone who copies your database can brute-force it offline.\n\nLink to your Online Account key or use 10+ chars for strong security. Continue anyway?`);
    }
    return true;
  }

  function openVaultSheet(initialScope = "password") {
    if (!VaultCrypto) { toast("Vault crypto module missing — reload app.", true); return; }
    const cfgs = tbl("vault_config");
    const cfg = cfgs[0] || null;
    const acctHandle = Crypto && Crypto.getRuntimeKey ? Crypto.getRuntimeKey() : null;
    if (!cfg || !cfg.kdf_salt) {
      const hasAcct = Boolean(acctHandle && acctHandle.dek);
      openSheet(`
        <h3>🔐 Set Up Safe &amp; Vault</h3>
        <div class="m-muted" style="font-size:12px">Protects passwords, warranties &amp; private docs with AES-256-GCM. Synced strictly encrypted.</div>
        <div id="mv-setup-err" class="m-banner err hidden"></div>
        <form id="mv-setup-form" style="display:flex;flex-direction:column;gap:9px">
          ${hasAcct ? `
            <div style="background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.35);border-radius:10px;padding:9px 10px;display:flex;flex-direction:column;gap:6px;font-size:12.5px">
              <label class="m-toggle-row" style="padding:0;min-height:auto;gap:8px"><input type="radio" name="key_source" value="account_dek" checked /><span><strong>🔗 Link to Online Account Key</strong> (no separate password!)</span></label>
              <label class="m-toggle-row" style="padding:0;min-height:auto;gap:8px"><input type="radio" name="key_source" value="passphrase" /><span><strong>🔑 Separate Passphrase or 4+ digit PIN</strong></span></label>
            </div>
          ` : `<input type="hidden" name="key_source" value="passphrase" />`}
          <div class="m-field ${hasAcct ? "hidden" : ""}" id="mv-sec-wrap"><label>Vault Passphrase (10+ rec) or Short PIN (4+ chars)</label><input class="m-input" type="password" name="secret" id="mv-sec-inp" ${hasAcct ? "" : "required"} minlength="4" autocomplete="new-password" placeholder="4+ digit PIN allowed w/ warning" /></div>
          <div class="m-field ${hasAcct ? "hidden" : ""}" id="mv-con-wrap"><label>Confirm Passphrase / PIN</label><input class="m-input" type="password" name="confirm" id="mv-con-inp" ${hasAcct ? "" : "required"} minlength="4" autocomplete="new-password" placeholder="Repeat secret" /></div>
          <label class="m-toggle-row ${hasAcct ? "hidden" : ""}" id="mv-rem-wrap" style="padding:2px 0;min-height:auto;font-size:12px"><input type="checkbox" class="m-row-check" name="remember_key" id="mv-rem-inp" /><span>Remember key on this phone (non-extractable local key — works without sync)</span></label>
          <div class="m-field"><label>Hint (optional — stored unencrypted)</label><input class="m-input" name="hint" placeholder="Optional memory hint" /></div>
          <div class="m-btn-row">
            <button type="button" class="m-btn" id="mv-close-empty">Cancel</button>
            <button type="submit" class="m-btn primary" id="mv-setup-btn">Create Vault</button>
          </div>
        </form>
      `);
      const sForm = document.getElementById("mv-setup-form");
      sForm.querySelectorAll('input[name="key_source"]').forEach((r) => {
        r.onchange = () => {
          const useAcct = sForm.querySelector('input[name="key_source"]:checked')?.value === "account_dek";
          document.getElementById("mv-sec-wrap").classList.toggle("hidden", useAcct);
          document.getElementById("mv-con-wrap").classList.toggle("hidden", useAcct);
          const rw = document.getElementById("mv-rem-wrap");
          if (rw) rw.classList.toggle("hidden", useAcct);
          document.getElementById("mv-sec-inp").required = !useAcct;
          document.getElementById("mv-con-inp").required = !useAcct;
        };
      });
      document.getElementById("mv-close-empty").onclick = closeSheet;
      sForm.onsubmit = async (e) => {
        e.preventDefault();
        const errBox = document.getElementById("mv-setup-err");
        const checkedSrc = sForm.querySelector('input[name="key_source"]:checked');
        const useAcct = checkedSrc ? checkedSrc.value === "account_dek" : false;
        const hint = e.target.hint.value.trim();
        if (!useAcct) {
          const s1 = e.target.secret.value;
          const s2 = e.target.confirm.value;
          if (s1 !== s2) { errBox.textContent = "Passphrases / PINs do not match."; errBox.classList.remove("hidden"); return; }
          if (!confirmMobileShortPin(s1, "Safe & Password Vault")) return;
        }
        const btn = document.getElementById("mv-setup-btn");
        btn.disabled = true; btn.textContent = useAcct ? "Linking…" : "Creating…";
        try {
          const newCfg = useAcct
            ? await VaultCrypto.setupWithAccountKey(acctHandle.dek, { hint, user_id: acctHandle.user_id })
            : await VaultCrypto.setup(e.target.secret.value, { hint });
          if (!useAcct && Store.setVaultKey) {
            const remCb = document.getElementById("mv-rem-inp");
            const kh = VaultCrypto.getKeyHandle && VaultCrypto.getKeyHandle();
            if (remCb && remCb.checked && kh && kh.key) await Store.setVaultKey(kh.key, newCfg.kdf_salt, newCfg.secret_kind);
            else if (Store.clearVaultKey) await Store.clearVaultKey();
          }
          const cfgArr = ensureTable("vault_config");
          cfgArr.splice(0, cfgArr.length, { id: 1, ...newCfg, created_at: new Date().toISOString() });
          await commitLocalEdit(useAcct ? "Vault linked to Online Account key 🔗" : "Safe & Vault created on phone 🔐");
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
      if (cfg.secret_kind === "account_dek") {
        const handle = Crypto && Crypto.getRuntimeKey ? Crypto.getRuntimeKey() : null;
        if (handle && handle.dek && VaultCrypto.unlockWithAccountKey) {
          VaultCrypto.unlockWithAccountKey(handle.dek, cfg).then(() => renderVaultList()).catch((err) => {
            openSheet(`<h3>🔐 Vault Linked to Account</h3><div class="m-banner err">${esc(err.message || "Could not unlock with account key.")}</div><button type="button" class="m-btn" id="mv-unlock-cancel">Close</button>`);
            document.getElementById("mv-unlock-cancel").onclick = closeSheet;
          });
          return;
        }
        openSheet(`<h3>🔐 Vault Linked to Account</h3><div class="m-muted" style="font-size:12.5px">This Vault is linked to your Online Account key. Unlock your Online Account first, then reopen Vault.</div><button type="button" class="m-btn primary" id="mv-unlock-cancel">OK</button>`);
        document.getElementById("mv-unlock-cancel").onclick = closeSheet;
        return;
      }
      if (cfg.secret_kind !== "account_dek" && Store.getVaultKey && VaultCrypto.restoreWithKey && !errMsg) {
        Store.getVaultKey().then((saved) => {
          if (saved && saved.key && (!saved.kdf_salt || !cfg.kdf_salt || saved.kdf_salt === cfg.kdf_salt)) {
            VaultCrypto.restoreWithKey(saved.key, cfg).then(() => renderVaultList()).catch(() => {});
          }
        }).catch(() => {});
      }
      const isPin = cfg.secret_kind === "pin";
      openSheet(`
        <h3>🔐 Unlock Safe &amp; Vault</h3>
        <div class="m-muted" style="font-size:12px">Uses your <strong>separate Vault ${isPin ? "PIN" : "passphrase"}</strong> (AES-256-GCM • PBKDF2-SHA256). Held strictly in RAM and auto-locked when closed.</div>
        ${isPin ? `<div class="m-banner warn" style="font-size:11.5px">PIN mode gives weaker offline brute-force resistance than a 10+ char passphrase.</div>` : ""}
        ${cfg.hint ? `<div class="m-row-sub">Hint: <em>${esc(cfg.hint)}</em></div>` : ""}
        ${errMsg ? `<div class="m-banner err">${esc(errMsg)}</div>` : ""}
        <form id="mv-unlock-form" style="display:flex;flex-direction:column;gap:10px">
          <input class="m-input" type="password" name="secret" placeholder="Vault ${isPin ? "PIN" : "Master Passphrase"}" required autocomplete="off" />
          <label class="m-toggle-row" style="padding:2px 0;min-height:auto;font-size:12px"><input type="checkbox" class="m-row-check" name="remember_key" id="mv-unlock-rem" /><span>Remember key on this phone (non-extractable local key)</span></label>
          <div class="m-btn-row">
            <button type="button" class="m-btn" id="mv-unlock-cancel">Cancel</button>
            <button type="submit" class="m-btn primary" id="mv-unlock-btn">Unlock Vault</button>
          </div>
          <button type="button" class="m-btn sm" id="mv-forget-key">Forget saved local key</button>
        </form>
      `);
      document.getElementById("mv-unlock-cancel").onclick = closeSheet;
      const fgBtn = document.getElementById("mv-forget-key");
      if (fgBtn) fgBtn.onclick = async () => { if (Store.clearVaultKey) await Store.clearVaultKey(); toast("Cleared saved Vault key from this phone."); };
      document.getElementById("mv-unlock-form").onsubmit = async (e) => {
        e.preventDefault();
        const btn = document.getElementById("mv-unlock-btn");
        btn.disabled = true; btn.textContent = "Decrypting…";
        try {
          await VaultCrypto.unlock(e.target.secret.value, cfg);
          if (Store.setVaultKey) {
            const remCb = document.getElementById("mv-unlock-rem");
            const kh = VaultCrypto.getKeyHandle && VaultCrypto.getKeyHandle();
            if (remCb && remCb.checked && kh && kh.key) await Store.setVaultKey(kh.key, cfg.kdf_salt, cfg.secret_kind);
            else if (Store.clearVaultKey) await Store.clearVaultKey();
          }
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
          <h3>+ Add Safe Item</h3>
          <form id="mv-add-safe" style="display:flex;flex-direction:column;gap:8px">
            <div style="display:flex;gap:8px;align-items:flex-end">
              <div class="m-field" style="flex:1"><label>Type</label><select class="m-select" name="kind" id="mv-safe-kind"><option value="note">📝 Secure Note</option><option value="warranty">🧾 Warranty</option><option value="id">🪪 ID / Doc</option><option value="policy">📄 Policy</option><option value="recovery">🛟 Recovery Codes</option></select></div>
              <button type="button" class="m-btn sm" id="mv-safe-all-tog" title="Show all fields regardless of type" style="min-height:42px;font-weight:800">+</button>
            </div>
            <div class="m-field"><label>Title</label><input class="m-input" name="title" required placeholder="e.g. TV Warranty" /></div>
            <div class="m-field" data-mv-f="expiration_date"><label>Expires / Renews</label><input class="m-input" type="date" name="expiration_date" /></div>
            <div class="m-field" data-mv-f="merchant"><label id="mv-merch-lbl">Merchant / Issuer</label><input class="m-input" name="merchant" placeholder="Optional" /></div>
            <div class="m-field" data-mv-f="serial_number"><label>Serial / Reference</label><input class="m-input" name="serial_number" placeholder="Optional" /></div>
            <div class="m-field"><label id="mv-notes-lbl">Notes</label><textarea class="m-textarea" name="notes" rows="5" placeholder="Encrypted locally with AES-256-GCM"></textarea></div>
            <div class="m-btn-row">
              <button type="button" class="m-btn" id="mv-add-back">← Back</button>
              <button type="submit" class="m-btn primary">Encrypt &amp; Save</button>
            </div>
          </form>
        `);
        const mvForm = document.getElementById("mv-add-safe");
        const mvKind = document.getElementById("mv-safe-kind");
        const mvAllBtn = document.getElementById("mv-safe-all-tog");
        let mvShowAll = isDevShowAllFormFields();
        const applyMvFields = () => {
          const k = mvKind.value;
          const set = (f, on) => { const el = mvForm.querySelector(`[data-mv-f="${f}"]`); if (el) el.classList.toggle("hidden", !on); };
          document.getElementById("mv-merch-lbl").textContent = k === "recovery" ? "Service / Account" : k === "policy" || k === "id" ? "Issuer / Insurer" : "Merchant";
          document.getElementById("mv-notes-lbl").textContent = k === "recovery" ? "Recovery Codes / Keys" : k === "note" ? "Encrypted Note" : "Notes";
          set("expiration_date", mvShowAll || ["warranty", "id", "policy"].includes(k));
          set("merchant", mvShowAll || ["warranty", "id", "policy", "recovery"].includes(k));
          set("serial_number", mvShowAll || ["warranty", "policy"].includes(k));
          mvAllBtn.classList.toggle("primary", mvShowAll);
        };
        mvKind.onchange = applyMvFields;
        mvAllBtn.onclick = () => { mvShowAll = !mvShowAll; applyMvFields(); };
        applyMvFields();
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
      if (!e.touches || e.touches.length !== 1) return;
      const tgt = e.target && e.target.closest ? e.target : null;
      if (tgt && tgt.closest("input, textarea, select, label, button, a, summary, [contenteditable]")) return;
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

  function headerTitleForState() {
    const t = state.tab;
    if (t === "divisions") return state.activeDivision ? state.activeDivision : "Home";
    if (t === "more") {
      const mMap = {
        settings: "Settings",
        more_settings: "Advanced & More",
        regional: "Region & Setup Studio",
        updates: "Updates & Version",
        about: "About & Features",
        focus: "Layouts & Tabs",
        data: "Data & Reports",
        appearance: "Appearance",
        checkin_notif: "Check-In & Alerts",
        account: "Account & Security",
        gig_work: "Gig Work",
        server_admin: "Server Admin",
      shortcuts: "iPhone Shortcuts",
      cycle_tracker: "Cycle Tracker",
      wrapped: "Year Wrapped",
        adv_prefs: "Advanced Preferences",
        help: "Help & Import Guides",
        notes: "Notes",
      };
      return mMap[state.moreSub] || "More";
    }
    const map = {
      today: "Today", checkin: "Daily Check-In", calendar: "Calendar", planner: "Planner", work: "Work & Spark", school: "School", vehicles: "Vehicles", invest: "Investments & Credit", mail: "Mail", money: "Money", bills: "Bills", goals: "Goals",
      shopping: "Shopping", tasks: "Tasks", routines: "Routines", meds: "Meds",
      wellness: "Wellness & Vitals", workouts: "Workouts", health: "Health", dg_rounds: "Disc Golf",
      dg_bag: "Disc Bag", dg_pbs: "DG Stats", run_log: "Running",
      run_shoes: "Shoes", run_pbs: "Run PBs", data: "All Categories",
      analytics: "Analytics", mydata: "My Data & Storage", everything: "Everything",
    };
    return map[t] || "LifeLedger";
  }

  function renderHeader(showBack = false) {
    const title = headerTitleForState();
    const dotCls = state.syncState === "ok" ? "ok" : state.syncState === "busy" ? "busy" : (state.syncState === "err" || state.syncState === "conflict") ? "err" : "";
    const chipTxt = state.syncBusy ? "…" : state.syncState === "conflict" ? "Conflict" : state.syncState === "offline" ? "Offline" : state.dirty ? "Dirty" : state.localRev ? `r${state.localRev}` : "Sync";
    const connBanner = state.connState === "offline"
      ? `<div class="m-banner warn" style="margin:0 16px 8px"><strong>📡 Offline:</strong> Working from your local cache. Changes are queued (${state.pendingQueue.length}) and will sync when you reconnect.</div>`
      : state.connState === "server_down"
      ? `<div class="m-banner err" style="margin:0 16px 8px;display:flex;justify-content:space-between;align-items:center;gap:8px"><div><strong>⚠ Server Unreachable:</strong> ${esc(state.connErr || "Server may be off or restarting.")} Local edits stay safe.</div><button type="button" class="m-btn sm" style="min-height:30px;padding:3px 10px;font-size:11.5px;flex-shrink:0" id="btn-banner-retry">Retry</button></div>`
      : "";
    const srvNB = state.srvNotifBanner;
    const srvNotifHtml = srvNB
      ? `<div class="m-banner ${(srvNB.severity === "critical" || srvNB.severity === "security") ? "err" : srvNB.severity === "warn" ? "warn" : "ok"}" style="margin:0 16px 8px;display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
          <div style="min-width:0"><strong>${(srvNB.severity === "critical" || srvNB.severity === "security") ? "🛡 " : "📣 "}${esc(srvNB.title)}</strong><div style="font-size:11.5px;margin-top:2px;opacity:.92">${esc(srvNB.message)}</div></div>
          <button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11px;flex-shrink:0" id="btn-srv-notif-dismiss" aria-label="Dismiss">×</button>
        </div>`
      : "";
    return `
      <header class="m-header">
        <div class="m-header-left" style="display:flex;align-items:center;gap:6px">
          ${showBack ? `<button type="button" class="m-hdr-back" id="btn-hdr-back" aria-label="Back">‹</button>` : ""}
          <div style="min-width:0">
            <div class="m-header-title">${esc(title)}</div>
            <div class="m-header-sub">${esc((state.auth && state.auth.username) || "LifeLedger")} • v${PWA_VERSION}</div>
          </div>
        </div>
        <div class="m-header-actions">
          ${!getActiveNavTabs(state.focus).some(([k]) => k === "more") ? `<button type="button" class="m-hdr-more" id="btn-hdr-jump-more" aria-label="Open More &amp; Settings">≡</button>` : ""}
          ${(() => { const uc = getUnreadNotifCount(); return `<button type="button" class="m-hdr-more" id="btn-hdr-notif" aria-label="Notification Center" style="position:relative">🔔${uc ? `<span style="position:absolute;top:-2px;right:-2px;min-width:15px;height:15px;border-radius:999px;background:var(--red,#ef4444);color:#fff;font-size:9.5px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 3px">${uc > 9 ? "9+" : uc}</span>` : ""}</button>`; })()}
          <button type="button" class="m-sync-chip" id="btn-top-sync"><span class="m-dot ${dotCls}"></span><span>${esc(chipTxt)}</span></button>
          <button type="button" class="m-hdr-more" id="btn-hdr-opts" aria-label="Section options &amp; advanced">⋯</button>
        </div>
      </header>
      ${connBanner}
      ${srvNotifHtml}
    `;
  }

  function openInterfaceSetupWizard() {
    const curMode = state.themeMode || "dark";
    const curHh = sFlag("feature_joint_enabled") === "false" ? "off" : sFlag("household_mode", "local");
    const themeChoices = [
      ["obsidian", "Clean"], ["robinhood", "Robinhood"], ["apple_frosted", "Apple Frosted"],
      ["catppuccin", "Catppuccin"], ["nord", "Nord Calm"], ["tokyo_night", "Tokyo Night"],
      ["win11", "Windows 11"], ["win10", "Windows 10"], ["win8", "Windows 8"],
      ["win7", "Windows 7 Aero"], ["vista", "Vista Aero"], ["winxp", "Windows XP"], ["win98", "Windows 98"],
    ];
    openSheet(`
      <h3>🧭 Redo Interface Setup</h3>
      <div class="m-muted" style="font-size:12px">Pick how LifeLedger looks &amp; feels. <strong>All your accounts, bills, and history stay 100% untouched.</strong></div>
      <form id="m-iface-wiz-form" style="display:flex;flex-direction:column;gap:11px">
        <div class="m-field"><label>1. Home Layout / Focus</label>
          <select class="m-select" name="focus">
            ${Object.entries(FOCUS_PRESETS).map(([k, p]) => `<option value="${k}" ${state.focus === k ? "selected" : ""}>${esc(p.icon || "")} ${esc(p.label)} — ${esc(p.desc || "")}</option>`).join("")}
          </select>
        </div>
        <div class="m-field"><label>2. Data Depth (How Much Detail Shows)</label>
          <select class="m-select" name="depth">
            <option value="simple" ${state.mode === "simple" ? "selected" : ""}>Simple — Big buttons, calm essentials</option>
            <option value="basic" ${state.mode === "basic" ? "selected" : ""}>Basic — Clean everyday view (Recommended)</option>
            <option value="advanced" ${state.mode === "advanced" ? "selected" : ""}>Advanced — Full fields &amp; extra controls</option>
            <option value="analyst" ${state.mode === "analyst" ? "selected" : ""}>Analyst — Maximum charts &amp; metrics</option>
          </select>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>3. Theme</label>
            <select class="m-select" name="theme">
              ${themeChoices.map(([k, lbl]) => `<option value="${k}" ${state.theme === k ? "selected" : ""}>${esc(lbl)}</option>`).join("")}
            </select>
          </div>
          <div class="m-field"><label>Light / Dark</label>
            <select class="m-select" name="themeMode">
              <option value="dark" ${curMode === "dark" ? "selected" : ""}>☾ Dark</option>
              <option value="light" ${curMode === "light" ? "selected" : ""}>☀ Light</option>
            </select>
          </div>
        </div>
        <div class="m-field"><label>4. Household Mode</label>
          <select class="m-select" name="householdMode">
            <option value="off" ${curHh === "off" ? "selected" : ""}>Solo (Household Off)</option>
            <option value="local" ${curHh === "local" ? "selected" : ""}>Local Members (Same Account)</option>
            <option value="online" ${curHh === "online" ? "selected" : ""}>Linked Online Accounts (Same Server)</option>
            <option value="both" ${curHh === "both" ? "selected" : ""}>Both Local + Online Linked</option>
          </select>
        </div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="miw-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Apply Interface</button>
        </div>
      </form>
    `);
    document.getElementById("miw-cancel").onclick = closeSheet;
    document.getElementById("m-iface-wiz-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const newFocus = FOCUS_PRESETS[f.focus.value] ? f.focus.value : "daily";
      const newDepth = MODE_LIST.includes(f.depth.value) ? f.depth.value : "basic";
      const newTheme = f.theme.value;
      const newThemeMode = f.themeMode.value === "light" ? "light" : "dark";
      const newHh = f.householdMode.value;
      state.focus = newFocus; savePref("focus", newFocus);
      state.mode = newDepth; savePref("mode", newDepth);
      savePref("theme_mode", newThemeMode); state.themeMode = newThemeMode;
      state.theme = applyTheme(newTheme, newThemeMode); savePref("theme", state.theme);
      if (state.snapshot) {
        const st = ensureTable("settings");
        const setKV = (k, v) => { const idx = st.findIndex((r) => r.key === k); if (idx >= 0) st[idx].value = v; else st.push({ key: k, value: v }); };
        setKV("household_mode", newHh);
        setKV("feature_joint_enabled", newHh === "off" ? "false" : "true");
        await commitLocalEdit(`Interface updated: ${FOCUS_PRESETS[newFocus].label} • ${getMobileThemeLabel(state.theme)} (${newThemeMode}) ✓`);
      } else {
        toast(`Interface updated: ${FOCUS_PRESETS[newFocus].label} ✓`);
      }
      closeSheet();
      render();
    };
  }

  function openFirstRunWizard() {
    if (!Starter) { toast("Setup module failed to load — reload app.", true); return; }
    openSheet(`
      <h3>🚀 Start Fresh on Your Phone</h3>
      <div class="m-muted" style="font-size:12px">Start fresh right on your phone — pick a starter layout below. Everything encrypts locally with AES-256-GCM and syncs securely.</div>
      <form id="m-setup-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Your Name</label><input class="m-input" name="userName" value="${esc((state.auth && state.auth.username) || "You")}" required /></div>
        <div class="m-field"><label>Starter Preset</label>
          <select class="m-select" name="preset">
            <option value="daily">☀ Daily Focus (Default — Today, Shop, Tasks, Meds &amp; More)</option>
            <option value="all">◈ All-Around Life (Today, Money, Shop, Tasks)</option>
            <option value="no_workout">🧘 Everyday (No Workouts — Hides Running &amp; Disc Golf)</option>
            <option value="essentials">📋 Essentials (No Extra Vault Lock Prompts)</option>
            <option value="finance">💰 Finance (Overview, Accounts, Bills, Goals)</option>
            <option value="health">♥ Health &amp; Routines</option>
            <option value="disc_golf">🥏 Disc Golf Tracker</option>
            <option value="running">🏃 Running Log</option>
            <option value="sports">🏅 Running &amp; Disc Golf Combined</option>
            <option value="divisions">⊞ Home Grid (Choose a Life Area First)</option>
            <option value="div_hybrid">✦ Home + Hub Mix</option>
            <option value="div_sports">🏅 Home + Sports Mix</option>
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
    const advHome = isPresetAdv("all") || isAnalyst();
    const hCfg = getPresetCfg("all");
    const remsDue = tbl("reminders").filter((r) => !Number(r.is_completed) && (!r.due_date || r.due_date <= td)).slice(0, advHome ? 6 : 4);
    const subsDue = tbl("subscriptions").filter((s) => (s.status || "active") === "active" && s.active !== 0 && s.next_due_date && s.next_due_date <= new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)).slice(0, 4);
    const medsAct = tbl("medications").filter((m) => isMedDueToday(m, td));
    const medLogsTd = tbl("medication_logs").filter((l) => String(l.log_date || "").slice(0, 10) === td && l.status === "taken");
    const medTakenSet = new Set(medLogsTd.map((l) => String(l.med_id ?? l.medication_id ?? "")));
    const shopOpenCnt = tbl("shopping_items").filter((i) => !Number(i.is_checked)).length;
    const cashAccs = net.accounts.filter((a) => CASH_TYPES.has(String(a.type || "").toLowerCase())).slice(0, 3);
    const ciToday = tbl("daily_checkins").find((c) => c.date === td) || null;
    const wellToday = tbl("wellness_daily").find((w) => w.date === td) || {};
    const ciDone = Boolean(ciToday && (ciToday.completed_at || ciToday.mood_label || ciToday.reflection));
    const disSecSetting = (tbl("settings").find((r) => r.key === "disabled_sections") || {}).value || "";
    const sparkDisabled = String(disSecSetting).split(",").map((x) => x.trim()).includes("spark");
    const sparkRemSetting = (tbl("settings").find((r) => r.key === "my_day_remind_spark") || {}).value;
    const sparkHiddenByFocus = ["disc_golf", "running", "sports", "health"].includes(state.focus);
    const sparkRemOn = !sparkDisabled && !sparkHiddenByFocus && String(sparkRemSetting ?? "true").toLowerCase() !== "false";
    const wkStartIso = (() => { const d = new Date(); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return d.toISOString().slice(0, 10); })();
    const sparkLoggedWk = tbl("spark_entries").some((e) => (e.week_end && e.week_end >= wkStartIso) || (e.week_start && e.week_start >= wkStartIso));

    const fCfg = getFocusLevelCfg();
    const openRemsTd = remsDue.filter((r) => !r.due_date || r.due_date <= td).length;
    const focusUnfin = [];
    if (!ciDone) focusUnfin.push("Check-In");
    if (medsAct.length > medTakenSet.size) focusUnfin.push(`${medsAct.length - medTakenSet.size} med${medsAct.length - medTakenSet.size === 1 ? "" : "s"}`);
    if (routines.length > rDoneCnt) focusUnfin.push(`${routines.length - rDoneCnt} routine${routines.length - rDoneCnt === 1 ? "" : "s"}`);
    if (openRemsTd) focusUnfin.push(`${openRemsTd} reminder${openRemsTd === 1 ? "" : "s"}`);

    const relinkBanks = [...getMobilePlaidEnrs(), ...getMobileTellerEnrs()].filter((e) => e.status === "needs_relink");
    const liveRd = getDgLiveRound();
    return `
      ${liveRd ? `<div class="m-banner ok" id="btn-resume-dg-live" style="cursor:pointer">🥏 <strong>Live round in progress:</strong> ${esc(liveRd.course_name)} • Hole ${Number(liveRd.hole_idx || 0) + 1}/${liveRd.holes_count} — Tap to resume!</div>` : ""}
      ${state.syncState === "conflict" ? `<div class="m-banner err" id="btn-open-conflict" style="cursor:pointer">⚠ <strong>Sync conflict detected.</strong> Tap to resolve.</div>` : ""}
      ${state.updateAvailable ? `<div class="m-banner ok" id="btn-apply-pwa-upd" style="cursor:pointer">✨ <strong>New app version ready.</strong> Tap to reload.</div>` : ""}
      ${relinkBanks.length ? `<div class="m-banner warn" data-more-sub="bank_sync" style="cursor:pointer">🏦 <strong>Bank needs reconnect:</strong> ${esc(relinkBanks.map((b) => b.institution_name || "Bank").join(", "))}. Tap to edit &amp; relink.</div>` : ""}

      ${fCfg.focusBanner && focusUnfin.length ? `
        <div class="m-card" style="border-left:4px solid var(--amber);padding:11px 14px;gap:6px;background:rgba(245,185,66,0.08)">
          <div class="m-card-title"><span>${fCfg.icon} Focus Level ${fCfg.level} — ${esc(fCfg.label)}</span><button type="button" class="m-focus-pill lvl-${fCfg.level}" data-open-focus-lvl="1">Lv ${fCfg.level} ▾</button></div>
          <div class="m-row-sub">Left today: <strong>${esc(focusUnfin.join(" • "))}</strong>. Checking in every ${fCfg.repeatMins} min until done.</div>
          <button type="button" class="m-btn primary sm" data-m-tab="checkin">Open Check-In →</button>
        </div>
      ` : ""}

      <div class="m-card m-card-hero" style="border-color:${ciDone ? "rgba(0,200,5,0.45)" : "rgba(245,185,66,0.55)"}">
        <div class="m-card-title">
          <span style="font-size:15px">✓ Daily Check-In</span>
          <span style="display:flex;align-items:center;gap:6px">
            <button type="button" class="m-focus-pill lvl-${fCfg.level}" data-open-focus-lvl="1" title="Change Focus Level">${fCfg.icon} Lv ${fCfg.level}</button>
            <span class="m-pill ${ciDone ? "green" : "amber"}">${ciDone ? "Done Today ✓" : "Pending"}</span>
          </span>
        </div>
        <div class="m-row-sub" style="font-size:13px">${ciDone ? "You checked in today! Tap below to update mood, sleep, or actual shift hours." : "Take 30 seconds to log sleep, steps, water, mood &amp; today's shift hours."}</div>
        <div class="m-kpi-grid-3">
          <div class="m-kpi-mini"><span>Sleep</span><strong>${wellToday.sleep_hours ? `${wellToday.sleep_hours}h` : "—"}</strong></div>
          <div class="m-kpi-mini"><span>Steps</span><strong>${wellToday.steps ? Number(wellToday.steps).toLocaleString() : "—"}</strong></div>
          <div class="m-kpi-mini"><span>Shift Hrs</span><strong>${ciToday && ciToday.actual_shift_hours != null ? `${ciToday.actual_shift_hours}h` : "—"}</strong></div>
        </div>
        <button type="button" class="m-btn ${ciDone ? "" : "primary"}" id="btn-open-ci" style="width:100%;min-height:46px">${ciDone ? "Update Daily Check-In" : "Start Daily Check-In →"}</button>
      </div>

      ${(() => {
        if (!fCfg.showNudges) return "";
        const bak = getBackupStatus();
        if (!bak.showCard) return "";
        const ageTxt = bak.daysAgo === null ? "No offline backup exported yet." : `Last offline backup was ${bak.daysAgo} day${bak.daysAgo === 1 ? "" : "s"} ago.`;
        const scopeTxt = bak.mobileOnly
          ? "Using mobile only? Data cached in a website or phone browser can be cleared by Safari, iOS updates, or a lost phone."
          : "Even with cloud sync, an offline JSON copy protects against losing both your passphrase and recovery key.";
        return `
        <div class="m-card" style="border-left:4px solid var(--blue);padding:12px 14px;gap:8px">
          <div class="m-card-title"><span>💾 Quick Offline Backup</span><span class="m-pill ${bak.daysAgo === null ? "amber" : "neutral"}">${bak.daysAgo === null ? "Recommended" : `${bak.daysAgo}d ago`}</span></div>
          <div class="m-row-sub">${esc(ageTxt)} ${esc(scopeTxt)}</div>
          <div class="m-btn-row">
            <button type="button" class="m-btn primary sm" id="btn-bak-now">⬇ Back Up Now</button>
            <button type="button" class="m-btn sm" id="btn-bak-snooze">Later (14d)</button>
          </div>
          <button type="button" class="m-btn sm" id="btn-bak-mute" style="min-height:30px;padding:3px 10px;font-size:11.5px;background:transparent;border-color:transparent;color:var(--text-muted)">Don't show again (re-enable in Settings)</button>
        </div>`;
      })()}

      ${(() => {
        if (readPref("notif_enabled", "1") !== "1") return "";
        if (readPref("notif_prompt_dismissed", "0") === "1") return "";
        const supported = ("Notification" in window) && typeof Notification.requestPermission === "function";
        const perm = supported ? Notification.permission : "unsupported";
        if (perm === "granted") return "";
        const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        const standalone = isStandaloneIOS();
        const isDenied = perm === "denied";
        const needsHomeScreen = isIOS && !standalone && !supported;
        return `<div class="m-card" style="border-left:4px solid var(--blue);gap:8px;padding:12px 14px">
          <div class="m-card-title"><span>🔔 Turn On Mobile Notifications</span><span class="m-pill ${isDenied ? "red" : "blue"}">${isDenied ? "Blocked" : needsHomeScreen ? "Add to Home" : "Recommended"}</span></div>
          <div class="m-row-sub">${
            isDenied
              ? "Notifications are blocked in your browser/OS. On iPhone open <strong>Settings → Notifications → LifeLedger → Allow Notifications</strong>."
              : needsHomeScreen
              ? "On iPhone, Apple requires adding LifeLedger to your Home Screen first (<strong>Share → Add to Home Screen</strong>, iOS 16.4+) to unlock push alerts. You can also export native <strong>iPhone Alarms (.ics)</strong> right now!"
              : "Get instant reminders for daily check-ins, meds, bills due, gig logs, assignments &amp; security alerts."
          }</div>
          <div class="m-btn-row" style="flex-wrap:wrap">
            ${(!isDenied && !needsHomeScreen && supported) ? `<button type="button" class="m-btn primary sm" id="btn-m-notif-enable">🔔 Enable Notifications</button>` : ""}
            <button type="button" class="m-btn sm" id="btn-today-notif-ics">📅 iPhone Alarms (.ics)</button>
            <button type="button" class="m-btn sm" data-more-sub="checkin_notif">⚙ Alert Settings</button>
            <button type="button" class="m-btn sm" id="btn-today-notif-dismiss" style="background:transparent;border-color:transparent;color:var(--text-muted)">Not now</button>
          </div>
        </div>`;
      })()}

      ${(() => {
        if (!fCfg.showNudges || ["disc_golf", "running", "sports", "health"].includes(state.focus)) return "";
        const dueGigs = getDueMobileGigReminders();
        if (!dueGigs.length) return "";
        return dueGigs.map((gp) => `
          <div class="m-card" style="border-left:4px solid ${esc(gp.color || "var(--amber)")};padding:12px 14px;gap:6px">
            <div class="m-card-title"><span>${esc(gp.emoji || "🚗")} ${esc(gp.name)} Log Due</span><span class="m-pill amber">${gp.schedule === "daily" ? "Today" : "This Week"}</span></div>
            <div class="m-row-sub">${gp.schedule === "daily" ? `Record today's ${esc(gp.name)} miles &amp; pay.` : `Record this week's ${esc(gp.name)} miles &amp; pay.`}</div>
            <div class="m-btn-row">
              <button type="button" class="m-btn primary sm" data-open-gig-log="${esc(gp.id)}">+ Log ${esc(gp.name)}</button>
              <button type="button" class="m-btn sm" data-open-imp="stride">⇪ Import CSV</button>
            </div>
          </div>`).join("");
      })()}

      <div class="m-card">
        <div class="m-card-title"><span>Financial Glimpse</span></div>
        <div class="m-hero-val" style="font-size:28px">${money(net.netWorth)}</div>
        <div class="m-kpi-row">
          <div class="m-kpi"><div class="m-kpi-lbl">Cash</div><div class="m-kpi-val m-pos">${money(net.cash)}</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Debt</div><div class="m-kpi-val m-neg">${money(net.debt)}</div></div>
        </div>
        ${cashAccs.length ? `<div style="display:flex;flex-direction:column;gap:2px;margin-top:4px;border-top:1px solid var(--border-subtle);padding-top:8px">
          ${cashAccs.map((a) => `<div style="display:flex;justify-content:space-between;font-size:13px"><span class="m-sec">${esc(a.name)}</span><strong class="m-num">${money(a.balance)}</strong></div>`).join("")}
        </div>` : ""}
        <button type="button" class="m-btn sm" data-m-tab="money" style="margin-top:4px">View Accounts &amp; Balances ›</button>
      </div>

      ${subsDue.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>↻ Due Soon (7d)</span><span class="m-pill amber">${subsDue.length}</span></div>
          ${subsDue.map((s) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(s.name)}</div><div class="m-row-sub">Due ${esc(s.next_due_date)}</div></div><strong class="m-num m-neg">${money(s.amount)}</strong></div>`).join("")}
        </div>
      ` : ""}

      <div class="m-card">
        <div class="m-card-title"><span>☑ Reminders Due</span><button type="button" class="m-btn sm" style="min-height:30px;padding:3px 10px;font-size:12px" id="btn-quick-rem">+ Add</button></div>
        ${remsDue.length ? remsDue.map((r) => `
          <div class="m-row">
            <div class="m-row-main" data-m-rem-edit="${esc(r.id)}" style="cursor:pointer"><div class="m-row-title">${esc(r.title)}</div><div class="m-row-sub">${r.due_date ? esc(r.due_date) : "Inbox"}${r.due_time ? ` • ${esc(r.due_time)}` : ""}</div></div>
            <input type="checkbox" class="m-row-check" data-m-rem="${esc(r.id)}" />
          </div>
        `).join("") : `<div class="m-muted" style="font-size:13px">All caught up today! 🎉</div>`}
      </div>

      ${medsAct.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>💊 Medications Today</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-tab="meds">All ›</button></div>
          ${medsAct.slice(0, 4).map((m) => {
            const slots = getMedSlots(m);
            const takenCnt = slots.filter((sl) => {
              const lg = findSlotLog(medLogsTd, m, sl, slots.length);
              return lg && lg.status === "taken";
            }).length;
            const nextPending = slots.find((sl) => !findSlotLog(medLogsTd, m, sl, slots.length));
            const allDone = takenCnt >= slots.length;
            return `<div class="m-row">
              <div class="m-row-main"><div class="m-row-title">${esc(m.name)} ${slots.length > 1 ? `<span class="m-pill ${allDone ? "green" : "amber"}" style="font-size:10px">${takenCnt}/${slots.length}</span>` : ""}</div><div class="m-row-sub">${esc(getMedDosageText(m) || "Daily")}${nextPending ? ` • Next ${esc(fmtSlotTime(nextPending))}` : ""}</div></div>
              ${allDone ? `<span class="m-pill green">Done ✓</span>` : `<button type="button" class="m-btn primary sm" style="min-height:30px;padding:3px 11px;font-size:12px" data-m-med-slot="${esc(m.id)}|taken|${esc(nextPending || slots[0] || "")}">Take${slots.length > 1 && nextPending ? " " + esc(fmtSlotTime(nextPending).replace(":00 ", "")) : ""}</button>`}
            </div>`;
          }).join("")}
        </div>
      ` : ""}

      ${routines.length && hCfg.show_routines !== false ? `
        <div class="m-card">
          <div class="m-card-title"><span>🔁 Routines Today</span><span class="m-num">${rDoneCnt}/${routines.length}</span></div>
          <div class="m-progress"><span style="width:${rPct}%"></span></div>
          ${routines.slice(0, advHome ? 20 : 4).map((r) => `
            <label class="m-row" style="cursor:pointer">
              <div class="m-row-main"><div class="m-row-title">${esc(r.icon || "🔁")} ${esc(r.name)}</div></div>
              <input type="checkbox" class="m-row-check" data-m-rt="${esc(r.id)}" ${rDoneMap[r.id] ? "checked" : ""} />
            </label>
          `).join("")}
        </div>
      ` : ""}

      ${shopOpenCnt > 0 ? `<button type="button" class="m-btn" data-m-tab="shopping" style="justify-content:space-between"><span>🛒 Shopping List</span><span class="m-pill green">${shopOpenCnt} left ›</span></button>` : ""}
    `;
  }

  function renderMoneyTab() {
    const net = computeNetSummary();
    const fin = computeFinanceStats30d();
    const fCfg = getPresetCfg("finance");
    const adv = isPresetAdv("finance");
    const q = (state.txSearch || "").trim().toLowerCase();
    const tf = state.txFilter || "all";
    const allTxs = [...tbl("transactions")].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || (Number(b.id) - Number(a.id)));
    const filteredTxs = allTxs.filter((t) => {
      const ty = String(t.type || "").toLowerCase();
      const isIn = ["income", "deposit", "refund"].includes(ty);
      const isXfer = Number(t.is_transfer) === 1 || ty === "transfer";
      if (tf === "in" && (!isIn || isXfer)) return false;
      if (tf === "out" && (isIn || isXfer)) return false;
      if (tf === "transfer" && !isXfer) return false;
      if (tf === "pending" && String(t.status || "").toLowerCase() !== "pending") return false;
      if (q && !`${t.merchant || ""} ${t.description || ""} ${t.category || ""} ${t.notes || ""}`.toLowerCase().includes(q)) return false;
      return true;
    }).slice(0, adv ? 60 : 20);
    const groups = [
      ["Cash & Checking", net.accounts.filter((a) => CASH_TYPES.has(String(a.type || "").toLowerCase()))],
      ["Investments & Retirement", net.accounts.filter((a) => !CASH_TYPES.has(String(a.type || "").toLowerCase()) && !LIABILITY_TYPES.has(String(a.type || "").toLowerCase()))],
      ["Credit Cards & Debt", net.accounts.filter((a) => LIABILITY_TYPES.has(String(a.type || "").toLowerCase()))],
    ];
    const assetsTot = Math.max(0.01, net.cash + Math.max(0, net.invest));
    const debtRatio = Math.min(100, Math.round((Math.abs(net.debt) / assetsTot) * 100));
    const maxCat = fin.topCats.length ? Math.max(...fin.topCats.map(([, a]) => a), 1) : 1;
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>Net Worth</span></div>
        <div class="m-hero-val">${money(net.netWorth)}</div>
        <div class="m-kpi-row">
          <div class="m-kpi"><div class="m-kpi-lbl">Cash</div><div class="m-kpi-val m-pos">${money(net.cash)}</div></div>
          <div class="m-kpi"><div class="m-kpi-lbl">Debt</div><div class="m-kpi-val m-neg">${money(net.debt)}</div></div>
        </div>
        <div class="m-btn-row" style="margin-top:4px;flex-wrap:wrap">
          <button type="button" class="m-btn primary sm" id="btn-money-add-tx">+ Transaction</button>
          <button type="button" class="m-btn sm" id="btn-money-add-acc">+ Account</button>
          <button type="button" class="m-btn sm" data-open-imp="bank">⇪ Import</button>
          <button type="button" class="m-btn sm" id="btn-m-plaid-sync" title="Sync connected Plaid banks">🏦 Sync</button>
        </div>
      </div>
      ${adv && fCfg.show_cashflow !== false ? `
        <div class="m-hstrip">
          <div class="m-hstat"><div class="m-hstat-lbl">30d Income</div><div class="m-hstat-val m-pos">${money(fin.inc)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">30d Spend</div><div class="m-hstat-val m-neg">${money(fin.exp)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">30d Net</div><div class="m-hstat-val ${fin.net >= 0 ? "m-pos" : "m-neg"}">${money(fin.net, true)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Savings Rate</div><div class="m-hstat-val">${fin.savingsRate}%</div></div>
        </div>
      ` : ""}
      ${adv && fCfg.show_debt_ratio !== false && net.accounts.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>Debt-to-Asset Ratio</span><strong class="m-num ${debtRatio > 50 ? "m-neg" : "m-pos"}">${debtRatio}%</strong></div>
          <div class="m-progress"><span style="width:${debtRatio}%;background:${debtRatio > 50 ? "var(--red)" : "var(--amber)"}"></span></div>
          <div class="m-row-sub">Investments: ${money(net.invest)} • Cash: ${money(net.cash)} • Debt: ${money(net.debt)}</div>
        </div>
      ` : ""}
      ${adv && fCfg.show_top_cats !== false && fin.topCats.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>Top Categories (30d)</span></div>
          <div class="m-an-bars">
            ${fin.topCats.map(([c, amt]) => `<div class="m-an-bar-row"><div class="m-an-bar-lbl"><span>${esc(c)}</span><strong class="m-num m-neg">${money(amt)}</strong></div><div class="m-an-bar-track"><span style="width:${Math.round((amt / maxCat) * 100)}%;background:var(--red)"></span></div></div>`).join("")}
          </div>
        </div>
      ` : ""}
      ${groups.filter(([, arr]) => arr.length).map(([lbl, arr]) => `
        <div class="m-card">
          <div class="m-card-title"><span>${esc(lbl)}</span><span class="m-pill neutral">${arr.length}</span></div>
          ${arr.map((a) => `<div class="m-row" data-m-edit-acc="${a.id}" style="cursor:pointer"><div class="m-row-main"><div class="m-row-title">${esc(a.name)}${Number(a.balance_locked) === 1 ? ` <span class="m-pill amber" style="font-size:9px;padding:1px 5px">🔒 Locked</span>` : ""}</div><div class="m-row-sub">${esc(String(a.type || "").replace(/_/g, " "))} • Tap to edit</div></div><strong class="m-num ${LIABILITY_TYPES.has(String(a.type || "").toLowerCase()) ? "m-neg" : ""}">${money(a.balance)}</strong></div>`).join("")}
        </div>
      `).join("")}
      <div class="m-card">
        <div class="m-card-title"><span>Recent Transactions</span><span style="display:flex;align-items:center;gap:6px"><button type="button" class="m-pill blue" style="border:none;cursor:pointer" id="btn-m-match-transfers" title="Match internal transfers &amp; CC payments">⇄ Match</button><span class="m-pill neutral">${filteredTxs.length}</span></span></div>
        ${adv ? `
          <div class="m-chip-bar">
            ${[["all", "All"], ["out", "Expenses"], ["in", "Income"], ["transfer", "Transfers"], ["pending", "Pending"]].map(([k, lbl]) => `<button type="button" class="m-chip ${tf === k ? "active" : ""}" data-tx-filter="${k}">${lbl}</button>`).join("")}
          </div>
          <input class="m-input" id="m-tx-search" placeholder="Search merchant, category, notes…" value="${esc(state.txSearch || "")}" style="min-height:36px;font-size:13px" />
        ` : ""}
        ${filteredTxs.length ? filteredTxs.map((t) => {
          const isIn = ["income", "deposit", "refund"].includes(String(t.type || "").toLowerCase());
          const isXfer = Number(t.is_transfer) === 1;
          const isPend = String(t.status || "").toLowerCase() === "pending";
          return `<div class="m-row" data-m-tx-open="${t.id}" style="cursor:pointer"><div class="m-row-main"><div class="m-row-title">${esc(t.merchant || t.description || "Transaction")}${isPend ? ` <span class="m-pill amber" style="font-size:9px;padding:1px 5px">Pending</span>` : ""}${isXfer ? ` <span class="m-pill neutral" style="font-size:9px;padding:1px 5px">⇄ Transfer</span>` : ""}${Number(t.manual_override) === 1 ? ` <span class="m-pill amber" style="font-size:9px;padding:1px 5px">🔒</span>` : ""}</div><div class="m-row-sub">${esc(t.date || "")} • ${esc(t.category || "Other")}${adv && t.notes ? ` • ${esc(t.notes)}` : ""}</div></div><strong class="m-num ${isIn ? "m-pos" : "m-neg"}" style="${isXfer ? "opacity:.68" : ""}">${isIn ? "+" : "-"}${money(t.amount)}</strong></div>`;
        }).join("") : `<div class="m-muted" style="font-size:13px">No matching transactions. Tap + Transaction to log one!</div>`}
      </div>
    `;
  }

  function renderBillsTab() {
    const subs = tbl("subscriptions");
    const active = subs.filter((s) => (s.status || "active") === "active" && s.active !== 0);
    const monthly = active.reduce((sum, s) => {
      const a = computeMobileSubDisplay(s).displayAmt;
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
      ${isPresetAdv("finance") && getPresetCfg("finance").show_bill_forecasts !== false ? `
        <div class="m-hstrip">
          <div class="m-hstat"><div class="m-hstat-lbl">Annualized</div><div class="m-hstat-val m-neg">${money(annual)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Avg / Item</div><div class="m-hstat-val">${money(avgBill)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Daily Cost</div><div class="m-hstat-val">${money(annual / 365)}</div></div>
        </div>
      ` : ""}
      <div class="m-card">
        <div class="m-card-title"><span>All Subscriptions &amp; Bills</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" id="btn-sub-add">+ Sub</button></div>
        ${subs.length ? subs.map((s) => {
          const d = computeMobileSubDisplay(s);
          const badge = d.isAvg ? `<span class="m-pill amber" style="font-size:9px;padding:1px 5px">Avg</span>` : d.isVar ? `<span class="m-pill neutral" style="font-size:9px;padding:1px 5px">Var Est.</span>` : "";
          const subLbl = d.isAvg ? ` • Avg of ${d.count} bill${d.count === 1 ? "" : "s"}` : (d.isVar ? " • Variable" : "");
          return `<div class="m-row" data-m-pay-sub="${s.id}" style="cursor:pointer"><div class="m-row-main"><div class="m-row-title">${esc(s.name)} ${badge}</div><div class="m-row-sub">Due ${esc(s.next_due_date || "—")} • ${esc(s.frequency || s.billing_cycle || "monthly")}${subLbl} • Tap to pay</div></div><strong class="m-num m-neg">${money(d.displayAmt)}</strong></div>`;
        }).join("") : `<div class="m-muted" style="font-size:13px">No subscriptions yet — tap + Sub to add one.</div>`}
      </div>
    `;
  }

  function renderGoalsTab() {
    const goals = tbl("goals");
    const adv = isPresetAdv("finance");
    const fCfg = getPresetCfg("finance");
    const totSaved = goals.reduce((s, g) => s + Number(g.current_amount || 0), 0);
    const totTarget = goals.reduce((s, g) => s + Number(g.target_amount || 0), 0);
    const totPct = totTarget > 0 ? Math.max(0, Math.min(100, Math.round((totSaved / totTarget) * 100))) : 0;
    return `
      ${adv && goals.length ? `
        <div class="m-hstrip">
          <div class="m-hstat"><div class="m-hstat-lbl">Total Saved</div><div class="m-hstat-val ${totSaved < 0 ? "m-neg" : "m-pos"}">${money(totSaved)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Total Goal</div><div class="m-hstat-val">${money(totTarget)}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Overall</div><div class="m-hstat-val">${totPct}%</div></div>
        </div>
      ` : ""}
      <div class="m-card">
        <div class="m-card-title"><span>◎ Savings Goals</span><div style="display:flex;gap:6px;align-items:center"><span class="m-pill green">${goals.length}</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" id="btn-goal-add">+ Goal</button></div></div>
        ${goals.length ? goals.map((g) => {
          const cur = Number(g.current_amount || 0), tgt = Number(g.target_amount || 0);
          const p = tgt > 0 ? Math.max(0, Math.min(100, Math.round((cur / tgt) * 100))) : 0;
          const rem = Math.max(0, tgt - cur);
          const isNeg = cur < 0;
          return `<div class="m-row" style="flex-direction:column;align-items:stretch;gap:6px">
            <div style="display:flex;justify-content:space-between"><strong>${esc(g.icon || "◎")} ${esc(g.name)}</strong><span class="m-num ${isNeg ? "m-neg" : "m-sec"}">${money(cur)} / ${money(tgt)} (${p}%)</span></div>
            <div class="m-progress"><span style="width:${p}%${isNeg ? ";background:var(--red)" : ""}"></span></div>
            ${adv ? `<div class="m-row-sub">${isNeg ? `Overdrawn • ` : ""}Remaining: ${money(rem)}${g.target_date ? ` • Target ${esc(g.target_date)}` : ""}</div>` : ""}
            ${adv && fCfg.show_goal_topups !== false ? `<div style="display:flex;gap:6px"><button type="button" class="m-btn sm" style="min-height:28px;font-size:11px" data-goal-bump="${g.id}|25">+$25</button><button type="button" class="m-btn sm" style="min-height:28px;font-size:11px" data-goal-bump="${g.id}|100">+$100</button></div>` : ""}
          </div>`;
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

  function renderMedSlotRowsHtml(m, tLogs, compact = false) {
    const slots = getMedSlots(m);
    if (!slots.length) return "";
    return `<div class="m-med-slots">${slots.map((slot) => {
      const lg = findSlotLog(tLogs, m, slot, slots.length);
      const st = lg ? lg.status : "pending";
      const lbl = compact ? fmtSlotTime(slot) : getMedSlotLabel(slot);
      const takenTime = lg && lg.log_time ? ` • Logged ${fmtSlotTime(lg.log_time)}` : "";
      return `
        <div class="m-med-slot-row ${st}">
          <div class="m-med-slot-info">
            <span class="m-med-slot-time">${esc(lbl)}</span>
            <span class="m-row-sub">${st === "taken" ? `Taken ✓${esc(takenTime)}` : st === "skipped" ? "Skipped" : (Number(m.take_with_food ?? m.with_food) ? "Take with food" : "Due today")}</span>
          </div>
          <div class="m-med-slot-acts">
            ${st === "pending"
              ? `<button type="button" class="m-btn primary sm" style="min-height:32px;padding:3px 11px;font-size:12px" data-m-med-slot="${esc(m.id)}|taken|${esc(slot)}">✓ Take</button>
                 <button type="button" class="m-btn sm" style="min-height:32px;padding:3px 9px;font-size:11.5px" data-m-med-slot="${esc(m.id)}|skipped|${esc(slot)}">Skip</button>`
              : `<span class="m-pill ${st === "taken" ? "green" : "amber"}">${st === "taken" ? "Taken" : "Skipped"}</span>
                 <button type="button" class="m-btn sm" style="min-height:30px;padding:2px 8px;font-size:11px" data-m-med-slot="${esc(m.id)}|undo|${esc(slot)}">↺ Undo</button>`}
          </div>
        </div>`;
    }).join("")}</div>`;
  }

  function computeMobileMedPlanState(pr, focusStr) {
    let rawSteps = [];
    try {
      rawSteps = Array.isArray(pr.steps) ? pr.steps : JSON.parse(pr.steps_json || "[]");
      if (!Array.isArray(rawSteps)) rawSteps = [];
    } catch { rawSteps = []; }
    const steps = rawSteps.filter((s) => s && typeof s === "object").map((s, i) => ({
      label: String(s.label || `Step ${i + 1}`).trim(),
      duration_days: Math.max(1, Number(s.duration_days || 1)),
      dosage: String(s.dosage || "").trim(),
      times: Array.isArray(s.times) ? s.times.map(String).filter(Boolean) : String(s.times || "").split(",").map((x) => x.trim()).filter(Boolean),
      with_food: Boolean(s.with_food),
      instructions: String(s.instructions || "").trim(),
    }));
    const startStr = String(pr.start_date || focusStr).slice(0, 10);
    const parseIso = (s) => new Date(`${s}T12:00:00`);
    const fmtIso = (d) => d.toISOString().slice(0, 10);
    const startD = parseIso(startStr);
    const focusD = parseIso(focusStr);
    const totalDays = steps.reduce((sum, s) => sum + s.duration_days, 0);
    const elapsed = Math.round((focusD - startD) / 86400000);
    const repeatLoop = Boolean(Number(pr.repeat_loop || 0) || pr.repeat_loop === true);
    const isActive = Number(pr.is_active ?? 1) !== 0;
    const endD = new Date(startD.getTime() + Math.max(0, totalDays - 1) * 86400000);
    let status = "active", activeStep = null, nextStep = null, stepIndex = -1, dayInStep = 0, daysLeft = 0, pct = 0, cycleNum = 1;
    if (!steps.length || totalDays <= 0) status = "empty";
    else if (!isActive) status = "paused";
    else if (elapsed < 0) { status = "upcoming"; nextStep = steps[0]; daysLeft = Math.abs(elapsed); }
    else if (repeatLoop) {
      const pos = elapsed % totalDays;
      cycleNum = Math.floor(elapsed / totalDays) + 1;
      pct = Math.round(((pos + 1) / totalDays) * 100);
      let cur = 0;
      for (let i = 0; i < steps.length; i++) {
        if (pos < cur + steps[i].duration_days) {
          stepIndex = i; activeStep = steps[i]; dayInStep = (pos - cur) + 1; daysLeft = steps[i].duration_days - dayInStep + 1;
          nextStep = steps.length > 1 ? steps[(i + 1) % steps.length] : steps[i];
          break;
        }
        cur += steps[i].duration_days;
      }
    } else if (elapsed >= totalDays) { status = "completed"; pct = 100; }
    else {
      pct = Math.round(((elapsed + 1) / totalDays) * 100);
      let cur = 0;
      for (let i = 0; i < steps.length; i++) {
        if (elapsed < cur + steps[i].duration_days) {
          stepIndex = i; activeStep = steps[i]; dayInStep = (elapsed - cur) + 1; daysLeft = steps[i].duration_days - dayInStep + 1;
          nextStep = (i + 1 < steps.length) ? steps[i + 1] : null;
          break;
        }
        cur += steps[i].duration_days;
      }
    }
    let cd = new Date(startD.getTime());
    const timeline = steps.map((s, i) => {
      const sd = fmtIso(cd);
      const ed = new Date(cd.getTime() + (s.duration_days - 1) * 86400000);
      const edStr = fmtIso(ed);
      cd = new Date(ed.getTime() + 86400000);
      return { ...s, start_date: sd, end_date: edStr, is_current: status === "active" && i === stepIndex, is_done: status === "completed" || (status === "active" && !repeatLoop && i < stepIndex) };
    });
    const medObj = pr.med_id ? tbl("medications").find((m) => String(m.id) === String(pr.med_id)) : null;
    return {
      ...pr,
      steps, timeline, total_days: totalDays, end_date: fmtIso(endD),
      status, active_step: activeStep, next_step: nextStep, step_index: stepIndex,
      day_in_step: dayInStep, days_left: daysLeft, pct, cycle_num: cycleNum,
      repeat_loop: repeatLoop, is_active: isActive,
      med_name: medObj ? medObj.name : "", med_icon: medObj ? (medObj.icon || "💊") : "📋",
    };
  }

  function openMedPlanSheet(plan = null, isTemplate = false) {
    const isEdit = Boolean(plan && plan.id && !isTemplate);
    const meds = tbl("medications");
    const steps = (plan && Array.isArray(plan.steps) && plan.steps.length)
      ? plan.steps.map((s) => ({ ...s, times: Array.isArray(s.times) ? [...s.times] : String(s.times || "").split(",").map((x) => x.trim()).filter(Boolean) }))
      : [
          { label: "Phase 1", duration_days: 7, dosage: "", times: ["08:00"], with_food: false, instructions: "" },
          { label: "Phase 2", duration_days: 7, dosage: "", times: ["08:00"], with_food: false, instructions: "" },
        ];
    const renderSteps = () => steps.map((s, i) => `
      <div class="m-card" style="padding:10px;gap:6px;background:var(--surface-2);margin:0">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong style="font-size:12.5px">Step ${i + 1}</strong>
          ${steps.length > 1 ? `<button type="button" class="m-btn sm" style="min-height:26px;padding:1px 8px;font-size:11px;color:var(--red)" data-mp-rm="${i}">×</button>` : ""}
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Label</label><input class="m-input" data-mp-i="${i}" data-mp-f="label" value="${esc(s.label || "")}" placeholder="e.g. Week 1 — 40 mg" /></div>
          <div class="m-field"><label>Days</label><input class="m-input" type="number" min="1" max="3650" data-mp-i="${i}" data-mp-f="duration_days" value="${Number(s.duration_days || 7)}" /></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>Dose</label><input class="m-input" data-mp-i="${i}" data-mp-f="dosage" value="${esc(s.dosage || "")}" placeholder="e.g. 20 mg" /></div>
          <div class="m-field"><label>Times</label><input class="m-input" data-mp-i="${i}" data-mp-f="times" value="${esc((s.times || []).join(", "))}" placeholder="08:00, 20:00" /></div>
        </div>
        <div class="m-field"><label>Instructions</label><input class="m-input" data-mp-i="${i}" data-mp-f="instructions" value="${esc(s.instructions || "")}" placeholder="e.g. Take with food; then switch" /></div>
        <label class="m-toggle-row" style="padding:2px 0"><input type="checkbox" class="m-row-check" data-mp-i="${i}" data-mp-f="with_food" ${s.with_food ? "checked" : ""} /><span>🍽 Take with food</span></label>
      </div>`).join("");

    openSheet(`
      <div class="m-card-title"><span>${isEdit ? "Edit Medication Plan" : "New Medication Plan"}</span></div>
      <div class="m-field"><label>Plan Name *</label><input class="m-input" id="mp-name" value="${esc(plan?.name || "")}" placeholder="e.g. Prednisone Taper" /></div>
      <div class="m-grid-2">
        <div class="m-field"><label>Type</label>
          <select class="m-select" id="mp-type">
            ${[["taper", "Taper (Step Down)"], ["titration", "Titration (Ramp Up)"], ["course", "Course"], ["cycle", "On/Off Cycle"], ["custom", "Custom"]].map(([v, l]) => `<option value="${v}" ${(plan?.plan_type || "taper") === v ? "selected" : ""}>${l}</option>`).join("")}
          </select>
        </div>
        <div class="m-field"><label>Start Date</label><input class="m-input" type="date" id="mp-start" value="${esc(plan?.start_date || todayISO())}" /></div>
      </div>
      <div class="m-field"><label>Link Medication (Optional)</label>
        <select class="m-select" id="mp-med">
          <option value="">— Standalone Plan —</option>
          ${meds.map((m) => `<option value="${esc(m.id)}" ${String(plan?.med_id || "") === String(m.id) ? "selected" : ""}>${esc(m.icon || "💊")} ${esc(m.name)}</option>`).join("")}
        </select>
      </div>
      <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="mp-loop" ${plan?.repeat_loop ? "checked" : ""} /><span>Repeat continuously as a cycle</span></label>
      <div style="display:flex;justify-content:space-between;align-items:center;margin:8px 0 6px">
        <strong style="font-size:13px">Steps (in order)</strong>
        <button type="button" class="m-btn sm" id="btn-mp-add-step">+ Add Step</button>
      </div>
      <div id="mp-steps-host" style="display:flex;flex-direction:column;gap:8px">${renderSteps()}</div>
      <div class="m-field" style="margin-top:8px"><label>Overall Notes</label><input class="m-input" id="mp-notes" value="${esc(plan?.notes || "")}" placeholder="Optional doctor notes" /></div>
      <div class="m-btn-row" style="margin-top:12px">
        <button type="button" class="m-btn primary" id="btn-mp-save">${isEdit ? "Save Plan" : "Create Plan"}</button>
        ${isEdit ? `<button type="button" class="m-btn danger" id="btn-mp-del">Delete</button>` : ""}
      </div>
    `);
    const host = document.getElementById("mp-steps-host");
    const syncDom = () => {
      if (!host) return;
      host.querySelectorAll("[data-mp-i]").forEach((el) => {
        const i = Number(el.dataset.mpI), f = el.dataset.mpF;
        if (!steps[i]) return;
        if (f === "with_food") steps[i][f] = Boolean(el.checked);
        else if (f === "duration_days") steps[i][f] = Math.max(1, Number(el.value || 1));
        else if (f === "times") steps[i][f] = String(el.value || "").split(",").map((x) => x.trim()).filter(Boolean);
        else steps[i][f] = el.value;
      });
    };
    const repaint = () => {
      if (!host) return;
      host.innerHTML = renderSteps();
      host.querySelectorAll("[data-mp-rm]").forEach((b) => { b.onclick = () => { syncDom(); steps.splice(Number(b.dataset.mpRm), 1); repaint(); }; });
    };
    repaint();
    const addB = document.getElementById("btn-mp-add-step");
    if (addB) addB.onclick = () => { syncDom(); steps.push({ label: `Step ${steps.length + 1}`, duration_days: 7, dosage: "", times: ["08:00"], with_food: false, instructions: "" }); repaint(); };
    const delB = document.getElementById("btn-mp-del");
    if (delB) delB.onclick = () => {
      if (!confirm("Delete this medication plan?")) return;
      const arr = ensureTable("medication_plans");
      const idx = arr.findIndex((x) => String(x.id) === String(plan.id));
      if (idx >= 0) arr.splice(idx, 1);
      closeSheet();
      commitLocalEdit("Medication plan deleted");
    };
    const saveB = document.getElementById("btn-mp-save");
    if (saveB) saveB.onclick = () => {
      syncDom();
      const name = (document.getElementById("mp-name").value || "").trim();
      if (!name) return toast("Plan name is required.", true);
      const arr = ensureTable("medication_plans");
      const medVal = document.getElementById("mp-med").value;
      const rec = {
        id: isEdit ? plan.id : nextId("medication_plans"),
        name,
        plan_type: document.getElementById("mp-type").value || "taper",
        start_date: document.getElementById("mp-start").value || todayISO(),
        med_id: medVal ? (Number(medVal) || medVal) : null,
        repeat_loop: document.getElementById("mp-loop").checked ? 1 : 0,
        color_hex: plan?.color_hex || "#30d158",
        notes: (document.getElementById("mp-notes").value || "").trim(),
        steps_json: JSON.stringify(steps),
        is_active: isEdit ? (plan.is_active ? 1 : 0) : 1,
        created_at: isEdit ? (plan.created_at || new Date().toISOString()) : new Date().toISOString(),
      };
      if (isEdit) {
        const idx = arr.findIndex((x) => String(x.id) === String(plan.id));
        if (idx >= 0) arr[idx] = rec; else arr.push(rec);
      } else arr.push(rec);
      closeSheet();
      commitLocalEdit(isEdit ? "Plan updated ✓" : "Medication plan saved ✓");
    };
  }

  function renderMedsTab() {
    const allMeds = tbl("medications");
    const td = todayISO();
    const tLogs = tbl("medication_logs").filter((l) => String(l.log_date || l.date || "").slice(0, 10) === td);
    const activeMeds = allMeds.filter((m) => Number(m.is_active ?? m.active ?? 1) !== 0);
    const dueMeds = activeMeds.filter((m) => isMedDueToday(m, td));
    const prnMeds = activeMeds.filter((m) => ["as_needed", "prn"].includes(String(m.schedule_type || "").toLowerCase()));
    const inactiveOrLater = allMeds.filter((m) => !dueMeds.includes(m) && !prnMeds.includes(m));

    let totalDoses = 0;
    let doneDoses = 0;
    dueMeds.forEach((m) => {
      const slots = getMedSlots(m);
      totalDoses += slots.length;
      slots.forEach((sl) => {
        const lg = findSlotLog(tLogs, m, sl, slots.length);
        if (lg && (lg.status === "taken" || lg.status === "skipped")) doneDoses += 1;
      });
    });
    const pct = totalDoses ? Math.round((doneDoses / totalDoses) * 100) : 0;

    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title">
          <span>💊 Today's Medications</span>
          <button type="button" class="m-btn primary sm" style="min-height:30px;padding:3px 11px;font-size:12px" id="btn-med-add">+ Add</button>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:baseline">
          <div class="m-hero-val" style="font-size:26px">${totalDoses ? `${doneDoses} / ${totalDoses} doses` : `${activeMeds.length} active`}</div>
          <span class="m-pill ${totalDoses && doneDoses >= totalDoses ? "green" : totalDoses ? "amber" : "neutral"}">${totalDoses ? `${pct}% done` : "No scheduled doses"}</span>
        </div>
        ${totalDoses ? `<div class="m-progress"><span style="width:${pct}%"></span></div>` : ""}
      </div>

      ${dueMeds.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>Scheduled Today (${dueMeds.length})</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-tab="checkin">Check-In ›</button></div>
          <div style="display:flex;flex-direction:column;gap:10px">
            ${dueMeds.map((m) => {
              const slots = getMedSlots(m);
              const takenCnt = slots.filter((sl) => {
                const lg = findSlotLog(tLogs, m, sl, slots.length);
                return lg && lg.status === "taken";
              }).length;
              const remindAt = m.refill_remind_at != null ? Number(m.refill_remind_at) : 7;
              const low = m.pills_remaining != null && m.pills_remaining !== "" && Number(m.pills_remaining) <= remindAt;
              const doseTxt = getMedDosageText(m);
              return `
                <div class="m-med-card" style="--med-c:${esc(m.color_hex || "var(--blue)")}">
                  <div class="m-med-head">
                    <div style="min-width:0;flex:1">
                      <div class="m-row-title" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                        <span>${esc(m.icon || "💊")} ${esc(m.name)}</span>
                        ${doseTxt ? `<span class="m-pill neutral" style="font-size:10px">${esc(doseTxt)}</span>` : ""}
                        ${slots.length > 1 ? `<span class="m-pill ${takenCnt >= slots.length ? "green" : "blue"}" style="font-size:10px">${takenCnt}/${slots.length} today</span>` : ""}
                        ${low ? `<span class="m-pill red" style="font-size:10px">Low: ${m.pills_remaining} left</span>` : ""}
                      </div>
                      <div class="m-row-sub">${esc(medScheduleSummary(m))}${(m.purpose || m.instructions) ? ` • ${esc(m.purpose || m.instructions)}` : ""}${m.pills_remaining != null && m.pills_remaining !== "" && !low ? ` • ${m.pills_remaining} left` : ""}</div>
                    </div>
                    <div style="display:flex;gap:5px;flex-shrink:0">
                      ${low ? `<button type="button" class="m-btn sm" style="min-height:28px;padding:2px 8px;font-size:11px;color:var(--amber);border-color:var(--amber)" data-m-med-refill="${esc(m.id)}">+30</button>` : ""}
                      <button type="button" class="m-btn sm" style="min-height:28px;padding:2px 8px;font-size:11px" data-m-med-edit="${esc(m.id)}">Edit</button>
                    </div>
                  </div>
                  ${renderMedSlotRowsHtml(m, tLogs, false)}
                </div>`;
            }).join("")}
          </div>
        </div>
      ` : `<div class="m-card" style="text-align:center"><div class="m-muted" style="font-size:13px">No scheduled medications due today. Tap <strong>+ Add</strong> to set up daily, twice-daily (AM/PM), or weekly schedules.</div></div>`}

      ${prnMeds.length ? `
        <div class="m-card">
          <div class="m-card-title"><span>⚡ As Needed / PRN (${prnMeds.length})</span></div>
          <div style="display:flex;flex-direction:column;gap:8px">
            ${prnMeds.map((m) => {
              const prnToday = tLogs.filter((l) => medLogMatches(l, m) && l.status === "taken").length;
              const low = m.pills_remaining != null && m.pills_remaining !== "" && Number(m.pills_remaining) <= Number(m.refill_remind_at ?? 7);
              return `
                <div class="m-row" style="gap:8px">
                  <div class="m-row-main">
                    <div class="m-row-title">${esc(m.icon || "💊")} ${esc(m.name)} ${prnToday ? `<span class="m-pill green" style="font-size:10px">×${prnToday} today</span>` : ""} ${low ? `<span class="m-pill red" style="font-size:10px">Low: ${m.pills_remaining}</span>` : ""}</div>
                    <div class="m-row-sub">${esc(getMedDosageText(m) || "As needed")}${m.pills_remaining != null && m.pills_remaining !== "" ? ` • ${m.pills_remaining} left` : ""}</div>
                  </div>
                  <div style="display:flex;gap:5px;flex-shrink:0">
                    ${prnToday ? `<button type="button" class="m-btn sm" style="min-height:30px;padding:2px 8px;font-size:11px" data-m-med-slot="${esc(m.id)}|undo|prn">↺</button>` : ""}
                    <button type="button" class="m-btn primary sm" style="min-height:30px;padding:3px 10px;font-size:12px" data-m-med-slot="${esc(m.id)}|prn|prn">+ Log</button>
                    <button type="button" class="m-btn sm" style="min-height:30px;padding:2px 8px;font-size:11px" data-m-med-edit="${esc(m.id)}">Edit</button>
                  </div>
                </div>`;
            }).join("")}
          </div>
        </div>
      ` : ""}

      ${inactiveOrLater.length ? `
        <details class="m-card m-ci-details">
          <summary><span>Paused / Not Due Today (${inactiveOrLater.length})</span><span class="m-muted" style="font-size:12px">Tap to view</span></summary>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
            ${inactiveOrLater.map((m) => {
              const paused = Number(m.is_active ?? m.active ?? 1) === 0;
              return `<div class="m-row">
                <div class="m-row-main">
                  <div class="m-row-title">${esc(m.icon || "💊")} ${esc(m.name)} ${paused ? `<span class="m-pill neutral" style="font-size:10px">Paused</span>` : ""}</div>
                  <div class="m-row-sub">${esc(getMedDosageText(m))}${getMedDosageText(m) ? " • " : ""}${esc(medScheduleSummary(m))}</div>
                </div>
                <div style="display:flex;gap:5px">
                  ${m.pills_remaining != null && Number(m.pills_remaining) <= 7 ? `<button type="button" class="m-btn sm" style="min-height:28px;padding:2px 8px;font-size:11px" data-m-med-refill="${esc(m.id)}">+30</button>` : ""}
                  <button type="button" class="m-btn sm" style="min-height:28px;padding:2px 8px;font-size:11px" data-m-med-edit="${esc(m.id)}">Edit</button>
                </div>
              </div>`;
            }).join("")}
          </div>
        </details>
      ` : ""}

      ${(() => {
        const plans = tbl("medication_plans").map((p) => computeMobileMedPlanState(p, td));
        return `<div class="m-card" style="gap:8px">
          <div class="m-card-title"><span>📋 Plans &amp; Tapers (${plans.length})</span><button type="button" class="m-btn primary sm" style="min-height:28px;padding:2px 10px;font-size:11.5px" id="btn-m-med-plan-add">+ Plan</button></div>
          <div class="m-chip-row">
            <button type="button" class="m-chip" data-m-plan-tpl="taper">↘ Taper</button>
            <button type="button" class="m-chip" data-m-plan-tpl="titration">↗ Ramp</button>
            <button type="button" class="m-chip" data-m-plan-tpl="course">⏱ Course</button>
            <button type="button" class="m-chip" data-m-plan-tpl="cycle">↻ 5/2 Cycle</button>
          </div>
          ${plans.length ? plans.map((p) => {
            const st = p.active_step;
            return `<div class="m-med-card" style="--med-c:${esc(p.color_hex || "var(--green)")};padding:10px;gap:5px">
              <div class="m-med-head">
                <div style="min-width:0;flex:1">
                  <div class="m-row-title" style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
                    <span>${esc(p.med_icon || "📋")} ${esc(p.name)}</span>
                    <span class="m-pill ${p.status === "active" ? "green" : p.status === "upcoming" ? "blue" : "neutral"}" style="font-size:10px">${esc(p.status)}${p.repeat_loop && p.status === "active" ? ` #${p.cycle_num}` : ""}</span>
                  </div>
                  <div class="m-row-sub">${p.status === "active" && st
                    ? `<strong>Step ${p.step_index + 1}/${p.steps.length}: ${esc(st.label)}</strong>${st.dosage ? ` • ${esc(st.dosage)}` : ""} • Day ${p.day_in_step}/${st.duration_days}${p.next_step ? ` • Next: ${esc(p.next_step.label)}` : ""}`
                    : `${esc(p.start_date)} • ${p.total_days}d (${p.steps.length} step${p.steps.length === 1 ? "" : "s"})`}</div>
                  ${p.status === "active" && st && st.instructions ? `<div style="font-size:11.5px;margin-top:2px">📝 ${esc(st.instructions)}</div>` : ""}
                </div>
                <div style="display:flex;gap:4px;flex-shrink:0">
                  ${p.med_id && p.status === "active" && st ? `<button type="button" class="m-btn primary sm" style="min-height:28px;padding:2px 9px;font-size:11px" data-m-plan-log="${esc(p.med_id)}|${esc(st.dosage || st.label || "")}">✓</button>` : ""}
                  <button type="button" class="m-btn sm" style="min-height:28px;padding:2px 8px;font-size:11px" data-m-plan-edit="${esc(p.id)}">Edit</button>
                </div>
              </div>
              <div class="m-progress"><span style="width:${Math.min(100, Math.max(0, p.pct || 0))}%"></span></div>
            </div>`;
          }).join("") : `<div class="m-muted" style="font-size:12px">Multi-week tapers, courses, or custom step-by-step instructions. Tap a template or <strong>+ Plan</strong> to start.</div>`}
        </div>`;
      })()}
    `;
  }

  function renderCheckinTab() {
    const td = todayISO();
    const hr = new Date().getHours();
    const periodBadge = hr < 12 ? "Morning" : hr < 16 ? "Midday" : "Evening";
    const sched = getCiSetting("checkin_schedule", "evening");
    const fields = getCiFieldsSet();
    const curW = tbl("wellness_daily").find((w) => w.date === td) || {};
    const curC = tbl("daily_checkins").find((c) => c.date === td) || {};
    const ciDone = Boolean(curC.completed_at);
    const isAfternoonOrEve = hr >= 12 || sched === "evening";
    const sleepMissing = curW.sleep_hours == null || curW.sleep_hours === "";
    const sleepLabel = isAfternoonOrEve && sleepMissing ? "Sleep — last night (hrs)" : "Sleep (hrs)";
    const customPrompts = String(readPref("checkin_custom_items", "") || "").split(/\n|,/).map((s) => s.trim()).filter(Boolean);

    const autoMeds = readPref("checkin_auto_meds", "1") === "1";
    const dueMeds = autoMeds ? tbl("medications").filter((m) => isMedDueToday(m, td)) : [];
    const mLogsTd = tbl("medication_logs").filter((l) => String(l.log_date || l.date || "").slice(0, 10) === td);
    let medTot = 0, medDone = 0;
    dueMeds.forEach((m) => {
      const slots = getMedSlots(m);
      medTot += slots.length;
      slots.forEach((sl) => {
        const lg = findSlotLog(mLogsTd, m, sl, slots.length);
        if (lg && (lg.status === "taken" || lg.status === "skipped")) medDone += 1;
      });
    });

    const shiftsTd = tbl("work_shifts").filter((s) => String(s.shift_date || s.date || "").slice(0, 10) === td);
    const shiftsDone = shiftsTd.filter((s) => s.status === "completed" || s.confirmed).length;

    const activeSubs = tbl("subscriptions").filter((s) => (s.status || "active") === "active" && s.active !== 0 && s.next_due_date);
    const threeAgo = (() => { const d = new Date(); d.setDate(d.getDate() - 3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
    const billsTd = activeSubs.filter((s) => s.next_due_date === td || (s.next_due_date < td && s.next_due_date >= threeAgo));

    const asgTd = tbl("assignments").filter((a) => {
      const dd = String(a.due_date || "").slice(0, 10);
      return dd === td || (dd && dd < td && a.status !== "completed");
    });
    const asgDone = asgTd.filter((a) => a.status === "completed").length;

    const routinesTd = tbl("routines").filter((r) => isRoutineDue(r, td));
    const rLogsTd = tbl("routine_logs").filter((l) => l.log_date === td);
    const rDoneMap = {};
    rLogsTd.forEach((l) => { rDoneMap[l.routine_id] = l.status === "completed"; });
    const rDone = routinesTd.filter((r) => rDoneMap[r.id]).length;

    const remsTd = tbl("reminders").filter((r) => !Number(r.is_completed) && r.due_date && r.due_date <= td);

    const noWork = state.focus === "no_workout";
    const wkTd = tbl("wellness_workouts").filter((w) => String(w.date || "").slice(0, 10) === td);
    const runTd = tbl("runs").filter((r) => String(r.date || r.run_date || "").slice(0, 10) === td);
    const fitDone = wkTd.length + runTd.length;

    const dueGigsCi = getDueMobileGigReminders();
    const totItems = medTot + shiftsTd.length + dueGigsCi.length + billsTd.length + asgTd.length + routinesTd.length + remsTd.length + 1;
    const doneItems = medDone + shiftsDone + asgDone + rDone + (ciDone ? 1 : 0);
    const pct = totItems ? Math.round((doneItems / totItems) * 100) : 0;

    const chips = [];
    if (medTot) chips.push(["ci-sec-meds", `💊 ${medDone}/${medTot}`, medDone >= medTot]);
    if (dueGigsCi.length) chips.push(["ci-sec-gigs", `🚗 ${dueGigsCi.length} gig${dueGigsCi.length > 1 ? "s" : ""}`, false]);
    if (shiftsTd.length) chips.push(["ci-sec-shifts", `💼 ${shiftsDone}/${shiftsTd.length}`, shiftsDone >= shiftsTd.length]);
    if (billsTd.length) chips.push(["ci-sec-bills", `↻ ${billsTd.length} bill${billsTd.length > 1 ? "s" : ""}`, false]);
    if (asgTd.length) chips.push(["ci-sec-asg", `🎓 ${asgDone}/${asgTd.length}`, asgDone >= asgTd.length]);
    if (routinesTd.length) chips.push(["ci-sec-rt", `🔁 ${rDone}/${routinesTd.length}`, rDone >= routinesTd.length]);
    if (remsTd.length) chips.push(["ci-sec-rem", `☑ ${remsTd.length} due`, false]);
    if (!noWork && fitDone) chips.push(["ci-sec-fit", `💪 ${fitDone} logged`, true]);

    const vitSummary = [
      curW.sleep_hours != null && curW.sleep_hours !== "" ? `Sleep ${curW.sleep_hours}h` : "",
      curW.mood ? `Mood ${curW.mood}/5` : "",
      curW.water_oz ? `${curW.water_oz}oz` : "",
    ].filter(Boolean).join(" • ");

    const fCfgCi = getFocusLevelCfg();
    return `
      <div class="m-card m-card-hero" style="border-color:${ciDone ? "rgba(0,200,5,0.45)" : "var(--border)"}">
        <div class="m-card-title">
          <span>✓ ${esc(periodBadge)} Check-In</span>
          <span style="display:flex;align-items:center;gap:6px">
            <button type="button" class="m-focus-pill lvl-${fCfgCi.level}" data-open-focus-lvl="1" title="Focus Level">${fCfgCi.icon} Lv ${fCfgCi.level}</button>
            <span class="m-pill ${ciDone && (!medTot || medDone >= medTot) ? "green" : "amber"}">${esc(td)}</span>
          </span>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
          <div class="m-hero-val" style="font-size:26px">${doneItems} / ${totItems} done</div>
          <span class="m-muted" style="font-size:12px;font-weight:700">${pct}%</span>
        </div>
        <div class="m-progress"><span style="width:${pct}%"></span></div>
        ${chips.length ? `<div class="m-ci-chips">${chips.map(([id, lbl, ok]) => `<button type="button" class="m-ci-jump ${ok ? "done" : ""}" data-ci-jump="${id}">${lbl}</button>`).join("")}</div>` : ""}
      </div>

      ${dueMeds.length ? `
        <div class="m-card m-ci-sec" id="ci-sec-meds" style="border-left:4px solid #f43f5e">
          <div class="m-card-title"><span>💊 Medications Due (${medDone}/${medTot})</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-tab="meds">All ›</button></div>
          <div style="display:flex;flex-direction:column;gap:8px">
            ${dueMeds.map((m) => `
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
                  <strong style="font-size:13.5px">${esc(m.icon || "💊")} ${esc(m.name)}</strong>
                  <span class="m-muted" style="font-size:11.5px">${esc(getMedDosageText(m))}</span>
                </div>
                ${renderMedSlotRowsHtml(m, mLogsTd, true)}
              </div>`).join("")}
          </div>
        </div>
      ` : ""}

      ${dueGigsCi.length ? `
        <div class="m-card m-ci-sec" id="ci-sec-gigs" style="border-left:4px solid var(--amber)">
          <div class="m-card-title"><span>🚗 Gig &amp; Earnings Due (${dueGigsCi.length})</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-more-sub="gig_work">Schedule ›</button></div>
          <div style="display:flex;flex-direction:column;gap:8px">
            ${dueGigsCi.map((gp) => `<div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(gp.emoji || "🚗")} ${esc(gp.name)} Earnings &amp; Miles</div>
                <div class="m-row-sub">${gp.schedule === "daily" ? "Daily log reminder" : gp.schedule === "weekly" ? "Weekly log reminder (e.g. Sundays)" : "Scheduled log reminder"}</div>
              </div>
              <button type="button" class="m-btn primary sm" style="min-height:32px;padding:3px 11px;font-size:12px" data-open-gig-log="${esc(gp.id)}">+ Log</button>
            </div>`).join("")}
          </div>
        </div>
      ` : ""}

      ${shiftsTd.length ? `
        <div class="m-card m-ci-sec" id="ci-sec-shifts" style="border-left:4px solid var(--blue)">
          <div class="m-card-title"><span>💼 Work Shifts Today (${shiftsDone}/${shiftsTd.length})</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-tab="work">Work ›</button></div>
          ${shiftsTd.map((s) => {
            const done = Boolean(s.status === "completed" || s.confirmed);
            return `<div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(s.role || s.title || "Shift")}</div>
                <div class="m-row-sub">${s.hours ? `${s.hours}h` : "Scheduled"}${s.hourly_rate ? ` • ${money(s.hourly_rate)}/hr` : ""}</div>
              </div>
              <button type="button" class="m-btn sm ${done ? "" : "primary"}" style="min-height:32px;padding:3px 11px;font-size:12px" data-ci-shift-tog="${esc(s.id)}">${done ? "✓ Worked" : "Mark Worked"}</button>
            </div>`;
          }).join("")}
        </div>
      ` : ""}

      ${billsTd.length ? `
        <div class="m-card m-ci-sec" id="ci-sec-bills" style="border-left:4px solid var(--amber)">
          <div class="m-card-title"><span>↻ Bills Due (${billsTd.length})</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-tab="bills">Bills ›</button></div>
          ${billsTd.map((s) => {
            const overdue = s.next_due_date < td;
            return `<div class="m-row">
              <div class="m-row-main">
                <div class="m-row-title">${esc(s.name)} ${overdue ? `<span class="m-pill red" style="font-size:10px">Overdue</span>` : ""}</div>
                <div class="m-row-sub">${money(s.amount || 0)} • Due ${esc(s.next_due_date)}</div>
              </div>
              <button type="button" class="m-btn primary sm" style="min-height:32px;padding:3px 11px;font-size:12px" data-ci-bill-paid="${esc(s.id)}">Mark Paid</button>
            </div>`;
          }).join("")}
        </div>
      ` : ""}

      ${asgTd.length ? `
        <div class="m-card m-ci-sec" id="ci-sec-asg" style="border-left:4px solid #a78bfa">
          <div class="m-card-title"><span>🎓 Assignments Due (${asgDone}/${asgTd.length})</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-tab="school">School ›</button></div>
          ${asgTd.map((a) => {
            const ck = a.status === "completed";
            return `<label class="m-row" style="cursor:pointer">
              <input type="checkbox" class="m-row-check" data-asg-tog="${esc(a.id)}" ${ck ? "checked" : ""} />
              <div class="m-row-main">
                <div class="m-row-title" style="${ck ? "text-decoration:line-through;opacity:.6" : ""}">${esc(a.title || "Assignment")}</div>
                <div class="m-row-sub">${esc(a.course || "")}${a.due_date && a.due_date < td && !ck ? " • Overdue" : ""}</div>
              </div>
            </label>`;
          }).join("")}
        </div>
      ` : ""}

      ${routinesTd.length ? `
        <div class="m-card m-ci-sec" id="ci-sec-rt" style="border-left:4px solid var(--green)">
          <div class="m-card-title"><span>🔁 Routines (${rDone}/${routinesTd.length})</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-tab="routines">All ›</button></div>
          ${routinesTd.map((r) => `
            <label class="m-row" style="cursor:pointer">
              <div class="m-row-main"><div class="m-row-title">${esc(r.icon || "🔁")} ${esc(r.name)}</div></div>
              <input type="checkbox" class="m-row-check" data-m-rt="${esc(r.id)}" ${rDoneMap[r.id] ? "checked" : ""} />
            </label>`).join("")}
        </div>
      ` : ""}

      ${remsTd.length ? `
        <div class="m-card m-ci-sec" id="ci-sec-rem" style="border-left:4px solid #06b6d4">
          <div class="m-card-title"><span>☑ Reminders Due (${remsTd.length})</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-tab="tasks">Tasks ›</button></div>
          ${remsTd.slice(0, 8).map((r) => `
            <div class="m-row">
              <div class="m-row-main" data-m-rem-edit="${esc(r.id)}" style="cursor:pointer">
                <div class="m-row-title">${esc(r.title)}</div>
                <div class="m-row-sub">${r.due_date < td ? `Overdue (${esc(r.due_date)})` : "Due today"}${r.due_time ? ` • ${esc(r.due_time)}` : ""}</div>
              </div>
              <input type="checkbox" class="m-row-check" data-m-rem="${esc(r.id)}" />
            </div>`).join("")}
        </div>
      ` : ""}

      ${!noWork ? `
        <div class="m-card m-ci-sec" id="ci-sec-fit">
          <div class="m-card-title"><span>💪 Workouts &amp; Runs Today</span>${fitDone ? `<span class="m-pill green">${fitDone} logged</span>` : ""}</div>
          ${fitDone ? `
            <div style="display:flex;flex-direction:column;gap:6px">
              ${wkTd.map((w) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">💪 ${esc(w.title || "Workout")}</div><div class="m-row-sub">${esc(w.workout_type || "")}${w.duration_mins ? ` • ${w.duration_mins}m` : ""}</div></div><span class="m-pill green">Done ✓</span></div>`).join("")}
              ${runTd.map((r) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">🏃 ${esc(r.title || "Run")}</div><div class="m-row-sub">${r.distance_mi || r.distance ? `${r.distance_mi || r.distance} mi` : "Logged"}</div></div><span class="m-pill green">Done ✓</span></div>`).join("")}
            </div>` : `<div class="m-muted" style="font-size:12.5px">Nothing logged yet today.</div>`}
          <div class="m-btn-row">
            <button type="button" class="m-btn sm" id="btn-ci-add-wk">+ Log Workout</button>
            <button type="button" class="m-btn sm" data-m-tab="run_log">🏃 Running</button>
          </div>
        </div>
      ` : ""}

      <details class="m-card m-ci-details" ${ciDone ? "" : "open"}>
        <summary>
          <span>♥ Vitals, Mood &amp; Reflection</span>
          <span class="m-pill ${ciDone ? "green" : "neutral"}" style="font-size:10.5px">${ciDone ? (vitSummary || "Saved ✓") : "Open"}</span>
        </summary>
        <form id="m-ci-tab-form" style="display:flex;flex-direction:column;gap:10px;margin-top:10px">
          ${isAfternoonOrEve && sleepMissing && fields.has("sleep") ? `<div class="m-muted" style="font-size:11.5px">Enter <strong>last night's</strong> hours slept below.</div>` : ""}
          ${customPrompts.length ? `<div class="m-field"><label>Custom Prompts</label><div style="display:flex;flex-direction:column;gap:4px">${customPrompts.map((p, i) => `<label class="m-toggle-row" style="padding:5px 8px"><input type="checkbox" class="m-row-check" name="ci_custom_${i}" ${curC["custom_" + i] ? "checked" : ""} /><span>${esc(p)}</span></label>`).join("")}</div></div>` : ""}
          ${(fields.has("sleep") || fields.has("water")) ? `<div class="m-grid-2">
            ${fields.has("sleep") ? `<div class="m-field"><label>${esc(sleepLabel)}</label><input class="m-input" type="number" step="0.1" name="sleep_hours" value="${esc(curW.sleep_hours ?? "")}" placeholder="7.5" /></div>` : ""}
            ${fields.has("water") ? `<div class="m-field"><label>Water (oz)</label><input class="m-input" type="number" name="water_oz" value="${esc(curW.water_oz ?? "")}" placeholder="64" /></div>` : ""}
          </div>` : ""}
          ${(fields.has("steps") || fields.has("weight") || fields.has("mood")) ? `<div class="m-grid-3">
            ${fields.has("steps") ? `<div class="m-field"><label>Steps</label><input class="m-input" type="number" name="steps" value="${esc(curW.steps ?? "")}" placeholder="8000" /></div>` : ""}
            ${fields.has("weight") ? `<div class="m-field"><label>Weight</label><input class="m-input" type="number" step="0.1" name="weight" value="${esc(curW.weight ?? "")}" placeholder="lbs" /></div>` : ""}
            ${fields.has("mood") ? `<div class="m-field"><label>Mood (1–5)</label><input class="m-input" type="number" min="1" max="5" name="mood" value="${esc(curW.mood ?? "")}" placeholder="4" /></div>` : ""}
          </div>` : ""}
          ${fields.has("shift") ? `<div class="m-field"><label>Actual Shift Hours (optional)</label><input class="m-input" type="number" step="0.25" name="actual_hours" value="${esc(curC.actual_shift_hours ?? "")}" placeholder="Leave blank for scheduled" /></div>` : ""}
          ${fields.has("reflection") ? `<div class="m-field"><label>Reflection / Notes</label><textarea class="m-textarea" name="notes" rows="2" placeholder="How did today go?">${esc(curC.notes || curW.notes || "")}</textarea></div>` : ""}
          <button type="submit" class="m-btn primary">${ciDone ? "Update Check-In" : "Complete Daily Check-In ✓"}</button>
        </form>
      </details>

      <div class="m-card" style="padding:12px">
        <div class="m-chip-bar" style="padding:0;flex-wrap:wrap">
          <button type="button" class="m-chip" id="btn-ci-add-rem">+ Reminder</button>
          <button type="button" class="m-chip" id="btn-ci-add-tx">+ Expense</button>
          <button type="button" class="m-chip" data-more-sub="checkin_notif">⚙ Customize</button>
        </div>
      </div>
    `;
  }

  function renderWorkoutsTab() {
    const fitMode = getFitnessMode();
    const wks = [...tbl("wellness_workouts")].sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 20);
    const pillBar = fitMode === "combined" ? `
      <div class="m-card" style="padding:10px 12px;gap:8px">
        <div class="m-chip-bar" style="padding:0">
          <button type="button" class="m-chip active" data-m-tab="workouts">💪 Workouts</button>
          <button type="button" class="m-chip" data-m-tab="run_log">🏃 Running</button>
          <button type="button" class="m-chip" data-m-tab="wellness">♥ Vitals</button>
        </div>
      </div>` : "";
    return `${pillBar}
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>💪 Workouts</span><button type="button" class="m-btn primary sm" style="min-height:30px;padding:2px 11px;font-size:12px" id="btn-w-add">+ Log Workout</button></div>
        <div class="m-row-sub">${wks.length} workout(s) logged</div>
      </div>
      <div class="m-card">
        ${wks.length ? wks.map((w) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(w.title)}</div><div class="m-row-sub">${esc(w.date)} • ${esc(w.workout_type)} • ${esc(w.intensity)}</div></div><strong>${w.duration_mins}m</strong></div>`).join("") : `<div class="m-muted" style="font-size:13px">No workouts logged yet. Tap + Log Workout to start!</div>`}
      </div>`;
  }

  function isMedDueToday(m, td) {
    if (!m || m.active === 0 || m.is_active === 0) return false;
    const dStr = td || todayISO();
    const stDate = String(m.start_date || "").slice(0, 10);
    const enDate = String(m.end_date || "").slice(0, 10);
    const st = String(m.schedule_type || "daily").toLowerCase();
    if (st === "as_needed" || st === "prn") return false;
    if (st === "one_time" || st === "once" || st === "specific_date") {
      const target = String(m.start_date || m.due_date || "").slice(0, 10);
      return !target || target === dStr;
    }
    if (stDate && dStr < stDate) return false;
    if (enDate && dStr > enDate) return false;
    if (st === "weekly" || st === "days") {
      const days = parseMedDays(m);
      if (days.length) {
        const dow = new Date(dStr + "T12:00:00").getDay();
        return days.includes(dow);
      }
    }
    if (st === "interval" && stDate) {
      const sd = new Date(stDate + "T12:00:00");
      const cd = new Date(dStr + "T12:00:00");
      const diffDays = Math.round((cd - sd) / 86400000);
      const stepDays = Math.max(1, Math.round(Number(m.interval_hours || 24) / 24));
      return diffDays >= 0 && diffDays % stepDays === 0;
    }
    return true;
  }

  function medLogMatches(l, m) {
    const mid = m && typeof m === "object" ? m.id : m;
    return String(l.med_id ?? l.medication_id ?? "") === String(mid);
  }

  function renderWellnessTab() {
    const td = todayISO();
    const daily = tbl("wellness_daily").find((w) => w.date === td) || {};
    const fitMode = getFitnessMode();
    const medsDue = tbl("medications").filter((m) => isMedDueToday(m, td));
    const medLogsTd = tbl("medication_logs").filter((l) => String(l.log_date || "").slice(0, 10) === td && l.status === "taken");
    const medsTakenCnt = medsDue.filter((m) => medLogsTd.some((l) => medLogMatches(l, m))).length;
    const ciToday = tbl("daily_checkins").find((c) => c.date === td) || {};
    const wkCount = tbl("wellness_workouts").length;
    const runCount = tbl("runs").length;
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>♥ Health Summary</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-w-vitals">Update</button></div>
        <div class="m-muted" style="font-size:12px">Organized like Apple Health — only medications due today appear here.</div>
      </div>

      <div class="m-grid-2">
        <div class="m-card" style="border-left:3px solid #a78bfa;padding:12px">
          <div class="m-kpi-lbl">😴 Sleep (last night)</div>
          <div class="m-kpi-val" style="font-size:22px">${daily.sleep_hours != null ? `${daily.sleep_hours}h` : "—"}</div>
          <div class="m-row-sub">${daily.sleep_hours != null ? "Logged today" : "Tap Update to log"}</div>
        </div>
        <div class="m-card" style="border-left:3px solid #06b6d4;padding:12px">
          <div class="m-kpi-lbl">💧 Hydration</div>
          <div class="m-kpi-val" style="font-size:22px">${daily.water_oz != null ? `${daily.water_oz} oz` : "—"}</div>
          <div class="m-row-sub">Today's water</div>
        </div>
        <div class="m-card" style="border-left:3px solid var(--blue);padding:12px">
          <div class="m-kpi-lbl">👣 Steps</div>
          <div class="m-kpi-val" style="font-size:22px">${daily.steps != null ? Number(daily.steps).toLocaleString() : "—"}</div>
          <div class="m-row-sub">Daily activity</div>
        </div>
        <div class="m-card" style="border-left:3px solid var(--amber);padding:12px">
          <div class="m-kpi-lbl">⚖️ Body / Weight</div>
          <div class="m-kpi-val" style="font-size:22px">${daily.weight != null ? `${daily.weight}` : "—"}</div>
          <div class="m-row-sub">Latest check-in</div>
        </div>
      </div>

      <div class="m-card" style="border-left:3px solid var(--green)">
        <div class="m-card-title"><span>🙂 Mind &amp; Mood</span><span class="m-pill neutral">${daily.mood ? `${daily.mood}/5` : "—"}</span></div>
        <div class="m-row-sub">${ciToday.notes ? esc(ciToday.notes) : "Log mood, energy & reflection in Daily Check-In."}</div>
      </div>

      <div class="m-card" style="border-left:3px solid #f43f5e">
        <div class="m-card-title"><span>💊 Medications Due Today</span><span class="m-pill ${medsDue.length && medsTakenCnt >= medsDue.length ? "green" : "amber"}">${medsTakenCnt}/${medsDue.length}</span></div>
        ${medsDue.length
          ? medsDue.map((m) => {
              const slots = getMedSlots(m);
              const takenCnt = slots.filter((sl) => {
                const lg = findSlotLog(medLogsTd, m, sl, slots.length);
                return lg && lg.status === "taken";
              }).length;
              const nextPending = slots.find((sl) => !findSlotLog(medLogsTd, m, sl, slots.length));
              return `<div class="m-row">
                <div class="m-row-main"><div class="m-row-title">${esc(m.name)} ${slots.length > 1 ? `<span class="m-pill ${takenCnt >= slots.length ? "green" : "amber"}" style="font-size:10px">${takenCnt}/${slots.length}</span>` : ""}</div><div class="m-row-sub">${esc(getMedDosageText(m) || medScheduleSummary(m))}</div></div>
                ${takenCnt >= slots.length ? `<span class="m-pill green">Done ✓</span>` : `<button type="button" class="m-btn primary sm" style="min-height:30px;padding:3px 11px;font-size:12px" data-m-med-slot="${esc(m.id)}|taken|${esc(nextPending || slots[0] || "")}">Take${slots.length > 1 && nextPending ? " " + esc(fmtSlotTime(nextPending).replace(":00 ", "")) : ""}</button>`}
              </div>`;
            }).join("")
          : `<div class="m-muted" style="font-size:12.5px">No medications due today.</div>`}
        <button type="button" class="m-btn sm" data-m-tab="meds" style="margin-top:4px">All Medications &amp; Schedules ›</button>
      </div>

      ${state.focus === "no_workout" ? "" : `
        <div class="m-card" style="padding:12px">
          <div class="m-card-title"><span>💪 Activity &amp; Training</span></div>
          <div class="m-chip-bar" style="padding:0">
            ${fitMode !== "running_only" ? `<button type="button" class="m-chip" data-m-tab="workouts">💪 Workouts (${wkCount}) →</button>` : ""}
            ${fitMode !== "workouts_only" ? `<button type="button" class="m-chip" data-m-tab="run_log">🏃 Running (${runCount}) →</button>` : ""}
          </div>
        </div>`}`;
  }

  /* ---------- Mobile Disc Golf Live Round Mode (UDisc-style scorecard + optional Dev GPS) ---------- */
  const DG_LIVE_KEY = "ll_m_dg_live_round";
  const DG_PINS_KEY = "ll_m_dg_pins";
  let _dgGpsWatchId = null;
  let _dgLastPos = null;
  let _dgThrowStart = null;
  let _dgViewMode = "play"; // "play" | "scorecard"

  function getDgLiveRound() {
    try {
      const o = JSON.parse(localStorage.getItem(DG_LIVE_KEY) || "null");
      return (o && Array.isArray(o.players) && o.holes_count > 0) ? o : null;
    } catch { return null; }
  }
  function saveDgLiveRound(rd) {
    try {
      if (!rd) localStorage.removeItem(DG_LIVE_KEY);
      else localStorage.setItem(DG_LIVE_KEY, JSON.stringify(rd));
    } catch {}
  }
  function _dgCoursePinKey(name, layout) {
    return `${String(name || "").trim().toLowerCase()}|${String(layout || "main 18").trim().toLowerCase()}`;
  }
  function getAllDgPins() {
    try { const o = JSON.parse(localStorage.getItem(DG_PINS_KEY) || "{}"); return (o && typeof o === "object") ? o : {}; } catch { return {}; }
  }
  function getDgCoursePins(courseName, layout) {
    return getAllDgPins()[_dgCoursePinKey(courseName, layout)] || {};
  }
  function saveDgHolePin(courseName, layout, holeNum, lat, lng) {
    const all = getAllDgPins();
    const key = _dgCoursePinKey(courseName, layout);
    all[key] = all[key] || {};
    all[key][String(holeNum)] = { lat: Number(lat), lng: Number(lng) };
    try { localStorage.setItem(DG_PINS_KEY, JSON.stringify(all)); } catch {}
  }
  function _haversineFeet(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    const meters = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return { meters, feet: Math.round(meters * 3.28084) };
  }
  function _bearingDeg(lat1, lon1, lat2, lon2) {
    const p1 = lat1 * Math.PI / 180, p2 = lat2 * Math.PI / 180;
    const dl = (lon2 - lon1) * Math.PI / 180;
    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function stopDgGpsWatch() {
    if (_dgGpsWatchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(_dgGpsWatchId); } catch {}
    }
    _dgGpsWatchId = null;
  }
  function ensureDgGpsWatch() {
    if (!isDevDgGpsEnabled() || !navigator.geolocation || _dgGpsWatchId !== null) return;
    try {
      _dgGpsWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          _dgLastPos = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accFt: Math.round((pos.coords.accuracy || 0) * 3.28084),
          };
          if (state.tab === "dg_live") _updateDgGpsCardDom();
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 12000 }
      );
    } catch {}
  }
  function _updateDgGpsCardDom() {
    const rd = getDgLiveRound();
    const box = document.getElementById("dg-gps-live-readout");
    if (!rd || !box) return;
    if (!_dgLastPos) { box.innerHTML = `<span class="m-muted" style="font-size:12px">Acquiring GPS signal…</span>`; return; }
    const pin = getDgCoursePins(rd.course_name, rd.layout)[String(rd.hole_idx + 1)];
    const throwLine = _dgThrowStart
      ? `<div class="m-muted" style="font-size:11.5px">Throw dist: <strong>${_haversineFeet(_dgThrowStart.lat, _dgThrowStart.lng, _dgLastPos.lat, _dgLastPos.lng).feet} ft</strong></div>`
      : "";
    if (!pin) {
      box.innerHTML = `<div class="m-muted" style="font-size:12px">GPS ready (±${_dgLastPos.accFt} ft) • No basket pin mapped for Hole ${rd.hole_idx + 1} yet.</div>${throwLine}`;
      return;
    }
    const d = _haversineFeet(_dgLastPos.lat, _dgLastPos.lng, pin.lat, pin.lng);
    const brg = Math.round(_bearingDeg(_dgLastPos.lat, _dgLastPos.lng, pin.lat, pin.lng));
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
        <div>
          <div class="dg-gps-dist">${d.feet} <span style="font-size:14px;font-weight:600;color:var(--text-sec)">ft (${Math.round(d.meters)} m)</span></div>
          <div class="m-muted" style="font-size:11px">Bearing ${brg}° • Accuracy ±${_dgLastPos.accFt} ft</div>
          ${throwLine}
        </div>
        <div class="dg-gps-arrow" style="transform:rotate(${brg}deg)" title="Compass bearing to basket">↑</div>
      </div>`;
  }
  function openDgImportPinsSheet(courseName, layout, onDone) {
    openSheet(`
      <h3>⇪ Import Basket GPS Pins</h3>
      <div class="m-banner warn" style="font-size:11.5px">UDisc has no public API for course coordinates. Walk to each basket and tap <strong>Save Basket GPS</strong> in Live Round Mode, or paste <code>hole,lat,lng</code> lines below (e.g. from UDisc Map Manager support CSV or Google Maps).</div>
      <form id="m-dg-pins-form" data-no-draft="1" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-grid-2">
          <div class="m-field"><label>Course</label><input class="m-input" name="course" value="${esc(courseName || "")}" required placeholder="Jackson Park" /></div>
          <div class="m-field"><label>Layout</label><input class="m-input" name="layout" value="${esc(layout || "Main 18")}" required /></div>
        </div>
        <div class="m-field"><label>CSV Lines (<code>hole,lat,lng</code>)</label><textarea class="m-textarea" name="csv" rows="5" placeholder="1,44.0805,-103.2310&#10;2,44.0812,-103.2304"></textarea></div>
        <div class="m-btn-row"><button type="button" class="m-btn" id="m-dgpin-cancel">Cancel</button><button type="submit" class="m-btn primary">Import Pins</button></div>
      </form>
    `);
    document.getElementById("m-dgpin-cancel").onclick = closeSheet;
    document.getElementById("m-dg-pins-form").onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const cn = f.course.value.trim();
      const ly = f.layout.value.trim() || "Main 18";
      let cnt = 0;
      String(f.csv.value || "").split(/\r?\n/).forEach((ln) => {
        const ps = ln.split(",").map((s) => s.trim());
        const h = parseInt(ps[0], 10);
        const lat = parseFloat(ps[1]);
        const lng = parseFloat(ps[2]);
        if (h >= 1 && h <= 36 && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          saveDgHolePin(cn, ly, h, lat, lng);
          cnt += 1;
        }
      });
      if (!cnt) { toast("No valid hole,lat,lng rows found.", true); return; }
      closeSheet();
      toast(`Imported ${cnt} basket pin(s) for ${cn} 📍`);
      if (onDone) onDone();
    };
  }
  function _dgScoreLabel(score, par) {
    if (score === 1) return { lbl: "ACE!", cls: "eagle", pill: "green" };
    const d = score - par;
    if (d <= -2) return { lbl: "EAGLE", cls: "eagle", pill: "green" };
    if (d === -1) return { lbl: "BIRDIE", cls: "birdie", pill: "green" };
    if (d === 0) return { lbl: "PAR", cls: "", pill: "neutral" };
    if (d === 1) return { lbl: "BOGEY", cls: "bogey", pill: "amber" };
    if (d === 2) return { lbl: "DOUBLE", cls: "double", pill: "red" };
    return { lbl: `+${d}`, cls: "double", pill: "red" };
  }
  function openDgStartLiveSheet() {
    const courses = getKnownCourses();
    const knownPpl = getKnownPlayers("disc_golf");
    let selCourseIdx = courses.length ? 0 : -1;
    let customName = "";
    let customHoles = 18;
    let selectedNames = new Set(["You"]);
    const renderSetup = () => {
      const picked = selCourseIdx >= 0 ? courses[selCourseIdx] : null;
      openSheet(`
        <h3>▶ Start Live Round</h3>
        <div class="m-muted" style="font-size:12px">UDisc-style full-focus scorecard — pick a preset course &amp; who's playing with you. Progress auto-saves after every tap.</div>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:6px">
          ${courses.length ? `
            <div class="m-field">
              <label>Preset Courses (${courses.length})</label>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${courses.map((c, ci) => `<button type="button" class="m-chip ${selCourseIdx === ci ? "active" : ""}" data-dgl-course="${ci}">${esc(c.name)} (${c.holes_count || 18})</button>`).join("")}
                <button type="button" class="m-chip ${selCourseIdx === -1 ? "active" : ""}" data-dgl-course="-1">Custom</button>
              </div>
            </div>
          ` : ""}
          ${selCourseIdx === -1 ? `
            <div class="m-grid-2">
              <div class="m-field"><label>Course Name</label><input class="m-input" id="dgl-cname" value="${esc(customName)}" placeholder="e.g. Jackson Park" /></div>
              <div class="m-field"><label>Holes</label><select class="m-select" id="dgl-choles"><option value="9" ${customHoles === 9 ? "selected" : ""}>9</option><option value="18" ${customHoles === 18 ? "selected" : ""}>18</option><option value="27" ${customHoles === 27 ? "selected" : ""}>27</option></select></div>
            </div>
          ` : `<div class="m-card" style="padding:9px 11px;font-size:12px"><strong>${esc(picked.name)}</strong> • ${esc(picked.layout || "Main 18")} • ${picked.holes_count || 18} holes (Par ${picked.course_par || (picked.holes_count || 18) * 3})</div>`}
          <div class="m-field">
            <label>Players (${selectedNames.size})</label>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="m-chip ${selectedNames.has("You") ? "active" : ""}" data-dgl-ppl="You">You</button>
              ${knownPpl.filter((p) => p.name && p.name.toLowerCase() !== "you").map((p) => `<button type="button" class="m-chip ${selectedNames.has(p.name) ? "active" : ""}" data-dgl-ppl="${esc(p.name)}">${esc(p.name)}</button>`).join("")}
            </div>
            <div style="display:flex;gap:6px;margin-top:6px">
              <input class="m-input" id="dgl-guest-inp" placeholder="Add guest player…" style="min-height:36px;font-size:13px" />
              <button type="button" class="m-btn sm" id="dgl-guest-add">＋</button>
            </div>
          </div>
          <div class="m-btn-row">
            <button type="button" class="m-btn" id="dgl-cancel">Cancel</button>
            <button type="button" class="m-btn primary" id="dgl-start">▶ Start Round</button>
          </div>
        </div>
      `);
      document.querySelectorAll("[data-dgl-course]").forEach((b) => {
        b.onclick = () => {
          const cn = document.getElementById("dgl-cname");
          if (cn) customName = cn.value;
          selCourseIdx = Number(b.dataset.dglCourse);
          renderSetup();
        };
      });
      const ch = document.getElementById("dgl-choles");
      if (ch) ch.onchange = () => { customHoles = Number(ch.value || 18); };
      document.querySelectorAll("[data-dgl-ppl]").forEach((b) => {
        b.onclick = () => {
          const nm = b.dataset.dglPpl;
          if (selectedNames.has(nm)) { if (selectedNames.size > 1) selectedNames.delete(nm); }
          else selectedNames.add(nm);
          renderSetup();
        };
      });
      document.getElementById("dgl-guest-add").onclick = () => {
        const inp = document.getElementById("dgl-guest-inp");
        const nm = (inp && inp.value || "").trim();
        if (!nm) return;
        selectedNames.add(nm);
        renderSetup();
      };
      document.getElementById("dgl-cancel").onclick = closeSheet;
      document.getElementById("dgl-start").onclick = () => {
        const cnInp = document.getElementById("dgl-cname");
        const c = selCourseIdx >= 0 ? courses[selCourseIdx] : null;
        const cName = c ? c.name : (cnInp ? cnInp.value.trim() : customName.trim());
        if (!cName) { toast("Pick a course or enter a name.", true); return; }
        const hCnt = c ? Number(c.holes_count || 18) : customHoles;
        const ps = c && c.hole_pars ? String(c.hole_pars).split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0) : [];
        const holePars = Array.from({ length: hCnt }, (_, i) => ps[i] || 3);
        const players = Array.from(selectedNames).map((nm) => ({
          name: nm,
          is_me: nm.toLowerCase() === "you",
          scores: Array(hCnt).fill(null),
          obs: Array(hCnt).fill(0),
        }));
        if (!players.some((p) => p.is_me)) players[0].is_me = true;
        const live = {
          started_at: new Date().toISOString(),
          date: todayISO(),
          course_name: cName,
          layout: c ? (c.layout || "Main 18") : `Main ${hCnt}`,
          holes_count: hCnt,
          hole_pars: holePars,
          hole_idx: 0,
          players,
        };
        saveDgLiveRound(live);
        _dgViewMode = "play";
        _dgThrowStart = null;
        closeSheet();
        state.tab = "dg_live";
        render();
        window.scrollTo(0, 0);
      };
    };
    renderSetup();
  }
  function renderDgLiveRound() {
    const rd = getDgLiveRound();
    if (!rd) { state.tab = "dg_rounds"; return renderDiscGolfTab("dg_rounds"); }
    ensureDgGpsWatch();
    const hIdx = Math.max(0, Math.min(rd.holes_count - 1, Number(rd.hole_idx || 0)));
    const hNum = hIdx + 1;
    const hPar = Number(rd.hole_pars[hIdx] || 3);
    const fmtR = (d) => (d === 0 ? "E" : d > 0 ? `+${d}` : String(d));
    const statsForPlayer = (p) => {
      let played = 0, total = 0, parThru = 0, aces = 0, birdies = 0, pars = 0, bogeys = 0, obs = 0;
      for (let i = 0; i < rd.holes_count; i++) {
        const sc = p.scores[i];
        const pr = Number(rd.hole_pars[i] || 3);
        obs += Number((p.obs && p.obs[i]) || 0);
        if (sc !== null && sc !== undefined) {
          played += 1; total += sc; parThru += pr;
          if (sc === 1) aces += 1;
          else if (sc < pr) birdies += 1;
          else if (sc === pr) pars += 1;
          else bogeys += 1;
        }
      }
      return { played, total, rel: total - parThru, aces, birdies, pars, bogeys, obs };
    };
    const me = rd.players.find((p) => p.is_me) || rd.players[0];
    const meSt = statsForPlayer(me);
    const ranked = [...rd.players].map((p) => ({ name: p.name, is_me: p.is_me, ...statsForPlayer(p) })).sort((a, b) => a.rel - b.rel || a.total - b.total);
    const gpsOn = isDevDgGpsEnabled();
    const hasPin = Boolean(getDgCoursePins(rd.course_name, rd.layout)[String(hNum)]);
    const body = _dgViewMode === "scorecard" ? `
      <div class="m-card" style="padding:10px">
        <div class="m-card-title"><span>📋 Live Scorecard</span><button type="button" class="m-btn sm" id="dgl-mode-play">← Hole ${hNum}</button></div>
        <div class="dg-sc-grid-wrap">
          <table class="dg-sc-table">
            <thead>
              <tr><th class="name">Player</th><th>+/-</th><th>Tot</th>${Array.from({ length: rd.holes_count }, (_, i) => `<th data-dgl-jump="${i}" style="cursor:pointer;${i === hIdx ? "color:var(--green)" : ""}">${i + 1}</th>`).join("")}</tr>
              <tr><th class="name m-muted">Par</th><th></th><th class="m-muted">${rd.hole_pars.reduce((a, b) => a + Number(b || 3), 0)}</th>${rd.hole_pars.map((pr, i) => `<th class="m-muted" data-dgl-jump="${i}" style="cursor:pointer">${pr}</th>`).join("")}</tr>
            </thead>
            <tbody>
              ${rd.players.map((p) => {
                const st = statsForPlayer(p);
                return `<tr><td class="name">${esc(p.name)}</td><td style="font-weight:700;color:${st.rel < 0 ? "#4ade80" : st.rel > 0 ? "#fbbf24" : "inherit"}">${st.played ? fmtR(st.rel) : "—"}</td><td>${st.played ? st.total : "—"}</td>${p.scores.map((sc, i) => {
                  const pr = Number(rd.hole_pars[i] || 3);
                  if (sc === null || sc === undefined) return `<td class="m-muted" data-dgl-jump="${i}" style="cursor:pointer">·</td>`;
                  const lb = _dgScoreLabel(sc, pr);
                  return `<td data-dgl-jump="${i}" style="cursor:pointer"><span class="dg-mark ${lb.cls}">${sc}</span></td>`;
                }).join("")}</tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div class="m-card" style="padding:10px">
        <div class="m-card-title"><span>🏆 Leaderboard</span></div>
        ${ranked.map((r, i) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${i + 1}. ${esc(r.name)}${r.is_me ? " (You)" : ""}</div><div class="m-row-sub">Thru ${r.played}/${rd.holes_count} • ${r.birdies}🐦 ${r.pars} Par ${r.bogeys} Bog${r.obs ? ` • ${r.obs} OB` : ""}</div></div><strong class="m-num" style="color:${r.rel < 0 ? "#4ade80" : r.rel > 0 ? "#fbbf24" : "inherit"}">${r.played ? `${fmtR(r.rel)} (${r.total})` : "E"}</strong></div>`).join("")}
      </div>
    ` : `
      <div class="dg-hole-strip" id="dgl-hole-strip">
        ${Array.from({ length: rd.holes_count }, (_, i) => {
          const sc = me.scores[i];
          const pr = Number(rd.hole_pars[i] || 3);
          const stCls = sc === null || sc === undefined ? "" : (sc < pr ? "bird" : sc === pr ? "" : sc === pr + 1 ? "bog" : "dbl");
          return `<button type="button" class="dg-hole-pill ${stCls} ${i === hIdx ? "cur" : ""}" data-dgl-jump="${i}">${i + 1}</button>`;
        }).join("")}
      </div>
      <div class="m-card" style="padding:11px 13px;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <button type="button" class="m-btn sm" id="dgl-prev" ${hIdx === 0 ? "disabled" : ""}>← Prev</button>
          <div style="text-align:center">
            <div style="font-size:20px;font-weight:800;line-height:1.1">HOLE ${hNum}</div>
            <button type="button" class="m-pill neutral" id="dgl-par-cycle" style="border:none;cursor:pointer;margin-top:3px">Par ${hPar} (tap to change)</button>
          </div>
          <button type="button" class="m-btn sm" id="dgl-next" ${hIdx >= rd.holes_count - 1 ? "disabled" : ""}>Next →</button>
        </div>
        <div class="m-hstrip" style="margin-top:2px">
          <div class="m-hstat"><div class="m-hstat-lbl">Score</div><div class="m-hstat-val" style="color:${meSt.rel < 0 ? "#4ade80" : meSt.rel > 0 ? "#fbbf24" : "inherit"}">${meSt.played ? fmtR(meSt.rel) : "E"}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Thru</div><div class="m-hstat-val">${meSt.played}/${rd.holes_count}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Birdies</div><div class="m-hstat-val">${meSt.birdies + meSt.aces}</div></div>
          <div class="m-hstat"><div class="m-hstat-lbl">Bogeys+</div><div class="m-hstat-val">${meSt.bogeys}</div></div>
        </div>
      </div>
      ${gpsOn ? `
        <div class="m-card" style="padding:10px 12px;gap:8px;border-left:4px solid var(--blue)">
          <div class="m-card-title"><span>📍 GPS Distance (Dev Beta)</span><span class="m-pill ${hasPin ? "green" : "neutral"}">${hasPin ? "Pin Mapped ✓" : "No Pin"}</span></div>
          <div id="dg-gps-live-readout"><span class="m-muted" style="font-size:12px">Acquiring GPS signal…</span></div>
          <div class="m-btn-row" style="flex-wrap:wrap">
            <button type="button" class="m-btn sm" id="dgl-save-pin">🎯 Save Basket GPS</button>
            <button type="button" class="m-btn sm" id="dgl-mark-throw">${_dgThrowStart ? "↺ Reset Throw" : "📍 Mark Tee / Throw"}</button>
            <button type="button" class="m-btn sm" id="dgl-imp-pins">⇪ Pin CSV</button>
          </div>
        </div>
      ` : ""}
      ${rd.players.map((p, pi) => {
        const sc = p.scores[hIdx];
        const shown = sc === null || sc === undefined ? hPar : sc;
        const lb = sc === null || sc === undefined ? { lbl: "TAP ± TO SCORE", pill: "neutral" } : _dgScoreLabel(sc, hPar);
        const st = statsForPlayer(p);
        const obVal = Number((p.obs && p.obs[hIdx]) || 0);
        return `<div class="dg-player-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <div>
              <strong style="font-size:15px">${esc(p.name)}${p.is_me ? " (You)" : ""}</strong>
              <div class="m-muted" style="font-size:11.5px">${st.played ? `${fmtR(st.rel)} (${st.total} thru ${st.played})` : "Not started"}</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center">
              <button type="button" class="m-pill ${obVal ? "red" : "neutral"}" style="border:none;cursor:pointer" data-dgl-ob="${pi}">OB${obVal ? ` ×${obVal}` : ""}</button>
              <span class="m-pill ${lb.pill}">${lb.lbl}</span>
            </div>
          </div>
          <div class="dg-score-ctl">
            <button type="button" class="dg-pm-btn" data-dgl-dec="${pi}" aria-label="Minus stroke">−</button>
            <div class="dg-score-mid">
              <div class="dg-score-big" style="${sc === null || sc === undefined ? "opacity:0.45" : ""}">${shown}</div>
              <div class="m-muted" style="font-size:10.5px">Par ${hPar}</div>
            </div>
            <button type="button" class="dg-pm-btn plus" data-dgl-inc="${pi}" aria-label="Plus stroke">+</button>
          </div>
        </div>`;
      }).join("")}
    `;
    return `
      <div class="dg-live-shell">
        <div class="dg-live-top">
          <button type="button" class="m-btn sm" id="dgl-exit">‹ Exit</button>
          <div style="text-align:center;min-width:0;flex:1">
            <div style="font-weight:800;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(rd.course_name)}</div>
            <div class="m-muted" style="font-size:11px">${esc(rd.layout)} • ${rd.holes_count} holes</div>
          </div>
          <button type="button" class="m-btn sm" id="dgl-mode-toggle">${_dgViewMode === "scorecard" ? "Play" : "Card"}</button>
        </div>
        ${body}
        <div class="m-btn-row" style="margin-top:4px">
          <button type="button" class="m-btn danger sm" id="dgl-discard">Discard</button>
          <button type="button" class="m-btn primary" id="dgl-finish">✓ Finish &amp; Save Round</button>
        </div>
      </div>`;
  }
  function bindDgLiveEvents() {
    const rd = getDgLiveRound();
    if (!rd) return;
    if (isDevDgGpsEnabled()) _updateDgGpsCardDom();
    const vib = () => { try { if (navigator.vibrate) navigator.vibrate(10); } catch {} };
    const exBtn = document.getElementById("dgl-exit");
    if (exBtn) exBtn.onclick = () => { stopDgGpsWatch(); state.tab = "dg_rounds"; render(); };
    const mtBtn = document.getElementById("dgl-mode-toggle");
    if (mtBtn) mtBtn.onclick = () => { _dgViewMode = _dgViewMode === "scorecard" ? "play" : "scorecard"; render(); };
    const mpBtn = document.getElementById("dgl-mode-play");
    if (mpBtn) mpBtn.onclick = () => { _dgViewMode = "play"; render(); };
    const pv = document.getElementById("dgl-prev");
    if (pv) pv.onclick = () => { rd.hole_idx = Math.max(0, rd.hole_idx - 1); _dgThrowStart = null; saveDgLiveRound(rd); render(); };
    const nx = document.getElementById("dgl-next");
    if (nx) nx.onclick = () => { rd.hole_idx = Math.min(rd.holes_count - 1, rd.hole_idx + 1); _dgThrowStart = null; saveDgLiveRound(rd); render(); };
    const pc = document.getElementById("dgl-par-cycle");
    if (pc) pc.onclick = () => { rd.hole_pars[rd.hole_idx] = rd.hole_pars[rd.hole_idx] >= 5 ? 3 : rd.hole_pars[rd.hole_idx] + 1; saveDgLiveRound(rd); render(); };
    document.querySelectorAll("[data-dgl-jump]").forEach((b) => {
      b.onclick = () => { rd.hole_idx = Number(b.dataset.dglJump); _dgViewMode = "play"; _dgThrowStart = null; saveDgLiveRound(rd); render(); };
    });
    document.querySelectorAll("[data-dgl-dec]").forEach((b) => {
      b.onclick = () => {
        const p = rd.players[Number(b.dataset.dglDec)];
        const pr = Number(rd.hole_pars[rd.hole_idx] || 3);
        const cur = p.scores[rd.hole_idx];
        p.scores[rd.hole_idx] = cur === null || cur === undefined ? Math.max(1, pr - 1) : Math.max(1, cur - 1);
        vib(); saveDgLiveRound(rd); render();
      };
    });
    document.querySelectorAll("[data-dgl-inc]").forEach((b) => {
      b.onclick = () => {
        const p = rd.players[Number(b.dataset.dglInc)];
        const pr = Number(rd.hole_pars[rd.hole_idx] || 3);
        const cur = p.scores[rd.hole_idx];
        p.scores[rd.hole_idx] = cur === null || cur === undefined ? pr : Math.min(15, cur + 1);
        vib(); saveDgLiveRound(rd); render();
      };
    });
    document.querySelectorAll("[data-dgl-ob]").forEach((b) => {
      b.onclick = () => {
        const p = rd.players[Number(b.dataset.dglOb)];
        p.obs = p.obs || Array(rd.holes_count).fill(0);
        p.obs[rd.hole_idx] = (Number(p.obs[rd.hole_idx] || 0) + 1) % 4;
        vib(); saveDgLiveRound(rd); render();
      };
    });
    const spBtn = document.getElementById("dgl-save-pin");
    if (spBtn) spBtn.onclick = () => {
      if (!_dgLastPos) { toast("Waiting for GPS lock…", true); return; }
      saveDgHolePin(rd.course_name, rd.layout, rd.hole_idx + 1, _dgLastPos.lat, _dgLastPos.lng);
      toast(`Saved basket GPS for Hole ${rd.hole_idx + 1} (±${_dgLastPos.accFt} ft) 📍`);
      render();
    };
    const mtThrow = document.getElementById("dgl-mark-throw");
    if (mtThrow) mtThrow.onclick = () => {
      if (_dgThrowStart) { _dgThrowStart = null; toast("Throw marker cleared."); }
      else if (!_dgLastPos) { toast("Waiting for GPS lock…", true); return; }
      else { _dgThrowStart = { ..._dgLastPos }; toast("Throw start marked — walk to your disc! 🥏"); }
      render();
    };
    const impPin = document.getElementById("dgl-imp-pins");
    if (impPin) impPin.onclick = () => openDgImportPinsSheet(rd.course_name, rd.layout, () => render());
    const discBtn = document.getElementById("dgl-discard");
    if (discBtn) discBtn.onclick = () => {
      if (!confirm("Discard this live round? Scores will not be saved.")) return;
      stopDgGpsWatch();
      saveDgLiveRound(null);
      state.tab = "dg_rounds";
      toast("Live round discarded.");
      render();
    };
    const finBtn = document.getElementById("dgl-finish");
    if (finBtn) finBtn.onclick = async () => {
      if (!state.snapshot) { toast("Load or create your ledger first.", true); return; }
      const parTot = rd.hole_pars.reduce((a, b) => a + Number(b || 3), 0);
      const meP = rd.players.find((p) => p.is_me) || rd.players[0];
      const fillHole = (p, i) => (p.scores[i] === null || p.scores[i] === undefined) ? Number(rd.hole_pars[i] || 3) : Number(p.scores[i]);
      const meHs = Array.from({ length: rd.holes_count }, (_, i) => fillHole(meP, i));
      const meTot = meHs.reduce((a, b) => a + b, 0);
      const roundsArr = ensureTable("disc_golf_rounds");
      const rid = nextId(roundsArr);
      roundsArr.push({
        id: rid,
        date: rd.date || todayISO(),
        course_name: rd.course_name,
        course: rd.course_name,
        layout: rd.layout || `Main ${rd.holes_count}`,
        holes_count: rd.holes_count,
        holes: rd.holes_count,
        course_par: parTot,
        par: parTot,
        hole_pars: rd.hole_pars.join(","),
        score: meTot,
        total_score: meTot,
        weather: "",
        wind: "",
        notes: "Logged via Live Round Mode",
        is_demo: 0,
      });
      const scoresArr = ensureTable("disc_golf_scores");
      rd.players.forEach((p) => {
        const hs = Array.from({ length: rd.holes_count }, (_, i) => fillHole(p, i));
        let aces = 0, birdies = 0, pars = 0, bogeys = 0;
        hs.forEach((sc, i) => {
          const pr = Number(rd.hole_pars[i] || 3);
          if (sc === 1) aces += 1;
          else if (sc < pr) birdies += 1;
          else if (sc === pr) pars += 1;
          else bogeys += 1;
        });
        const obs = (p.obs || []).reduce((a, b) => a + Number(b || 0), 0);
        scoresArr.push({
          id: nextId(scoresArr),
          round_id: rid,
          player_name: p.name,
          is_me: p.is_me ? 1 : 0,
          total_score: hs.reduce((a, b) => a + b, 0),
          hole_scores: hs.join(","),
          aces, birdies, pars, bogeys, ob_strokes: obs,
          notes: "",
          is_demo: 0,
        });
      });
      stopDgGpsWatch();
      saveDgLiveRound(null);
      state.tab = "dg_rounds";
      const rel = meTot - parTot;
      await commitLocalEdit(`Saved ${rd.course_name}: ${rel === 0 ? "E" : rel > 0 ? `+${rel}` : rel} (${meTot}) 🥏`);
    };
  }

  function renderDiscGolfTab(sub) {
    const dgCfg = getPresetCfg("disc_golf");
    const adv = isPresetAdv("disc_golf");
    const rounds = [...tbl("disc_golf_rounds")].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const allScores = tbl("disc_golf_scores");
    const discs = tbl("disc_golf_discs");
    const courses = getKnownCourses();
    const people = getKnownPlayers("disc_golf");
    const scoresFor = (rid) => allScores.filter((s) => String(s.round_id) === String(rid));
    const fmtPar = (d) => (d === 0 ? "E" : d > 0 ? `+${d}` : String(d));

    const headerStrip = `
      <div class="m-card" style="padding:10px 12px;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
          <div class="m-chip-bar" style="padding:0">
            <button type="button" class="m-chip ${sub === "dg_rounds" ? "active" : ""}" data-m-tab="dg_rounds">Rounds</button>
            <button type="button" class="m-chip ${sub === "dg_bag" ? "active" : ""}" data-m-tab="dg_bag">Bag (${discs.length})</button>
            <button type="button" class="m-chip ${sub === "dg_pbs" ? "active" : ""}" data-m-tab="dg_pbs">Stats</button>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="m-btn primary sm" id="btn-dg-live-start">${getDgLiveRound() ? "▶ Resume Round" : "▶ Play Round"}</button>
          <button type="button" class="m-btn sm" id="btn-dg-add">+ Log Past</button>
          <button type="button" class="m-btn sm" id="btn-dg-courses">📍 Courses (${courses.length})</button>
          <button type="button" class="m-btn sm" id="btn-dg-people">👥 People (${people.length})</button>
        </div>
      </div>
    `;

    if (sub === "dg_bag") {
      const inBag = discs.filter((d) => (d.status || "in_bag") === "in_bag");
      const stab = { Overstable: 0, Neutral: 0, Understable: 0 };
      const spd = { "1–4 Putt/App": 0, "5–6 Mid": 0, "7–9 Fairway": 0, "10+ Dist": 0 };
      inBag.forEach((d) => {
        const net = Number(d.turn || 0) + Number(d.fade || 0);
        if (net >= 2) stab.Overstable++; else if (net <= -1) stab.Understable++; else stab.Neutral++;
        const sp = Number(d.speed || 5);
        if (sp <= 4) spd["1–4 Putt/App"]++; else if (sp <= 6) spd["5–6 Mid"]++; else if (sp <= 9) spd["7–9 Fairway"]++; else spd["10+ Dist"]++;
      });
      return `${headerStrip}
        ${adv && dgCfg.show_stability !== false && inBag.length ? `
          <div class="m-card">
            <div class="m-card-title"><span>Stability &amp; Speed Balance</span><span class="m-pill neutral">${inBag.length} in bag</span></div>
            <div class="m-kpi-grid-3">
              ${Object.entries(stab).map(([k, v]) => `<div class="m-kpi-mini"><span>${k}</span><strong>${v} discs</strong></div>`).join("")}
            </div>
            <div class="m-an-bars" style="margin-top:4px">
              ${Object.entries(spd).map(([k, v]) => `<div class="m-an-bar-row"><div class="m-an-bar-lbl"><span>${k}</span><strong>${v}</strong></div><div class="m-an-bar-track"><span style="width:${Math.round((v / Math.max(1, inBag.length)) * 100)}%"></span></div></div>`).join("")}
            </div>
          </div>
        ` : ""}
        <div class="m-card">
          <div class="m-card-title"><span>🎒 Disc Bag (${discs.length})</span><button type="button" class="m-btn primary sm" style="min-height:28px;padding:2px 10px;font-size:11.5px" id="btn-dg-add-disc">+ Disc</button></div>
          ${discs.length ? discs.map((d) => `
            <div class="m-row" data-dg-edit-disc="${d.id}" style="cursor:pointer">
              <div class="m-row-main">
                <div class="m-row-title">${esc(d.name || d.mold || "Disc")}${d.brand ? ` <span class="m-muted" style="font-size:11px">(${esc(d.brand)})</span>` : ""}</div>
                <div class="m-row-sub">${esc(d.plastic || "")}${dgCfg.show_flight !== false && d.speed != null ? ` • ${d.speed}/${d.glide}/${d.turn}/${d.fade}` : ""}${d.weight_g ? ` • ${d.weight_g}g` : ""}${d.aces ? ` • ${d.aces} ace` : ""}</div>
              </div>
              <span class="m-pill ${(d.status || "in_bag") === "in_bag" ? "green" : "neutral"}">${esc((d.category || d.disc_type || "disc").replace("_", " "))}</span>
            </div>`).join("") : `<div class="m-muted" style="font-size:13px">No discs in bag yet — tap + Disc!</div>`}
        </div>`;
    }

    if (sub === "dg_pbs") {
      const diffs = rounds.map((r) => {
        const sc = scoresFor(r.id);
        const me = sc.find((s) => s.is_me) || sc[0];
        const tot = me ? Number(me.total_score || 0) : Number(r.score || r.total_score || 0);
        const par = Number(r.course_par || r.par || (Number(r.holes_count || r.holes || 18) * 3));
        return tot - par;
      });
      const best = diffs.length ? Math.min(...diffs) : null;
      const avg = diffs.length ? (diffs.reduce((a, b) => a + b, 0) / diffs.length).toFixed(1) : "—";
      const totBird = allScores.filter((s) => s.is_me).reduce((a, s) => a + Number(s.birdies || 0), 0);
      const totAces = allScores.filter((s) => s.is_me).reduce((a, s) => a + Number(s.aces || 0), 0);
      // Player leaderboard
      const pMap = {};
      rounds.forEach((r) => {
        const par = Number(r.course_par || r.par || 54);
        const scs = scoresFor(r.id);
        const winScore = scs.length ? Math.min(...scs.map((s) => Number(s.total_score || 999))) : 999;
        scs.forEach((s) => {
          const k = String(s.player_name || "").trim();
          if (!k) return;
          if (!pMap[k]) pMap[k] = { name: k, rounds: 0, wins: 0, sum: 0, best: 999, is_me: Boolean(s.is_me), birdies: 0 };
          const d = Number(s.total_score || par) - par;
          pMap[k].rounds++;
          pMap[k].sum += d;
          pMap[k].best = Math.min(pMap[k].best, d);
          pMap[k].birdies += Number(s.birdies || 0);
          if (scs.length > 1 && Number(s.total_score || 999) === winScore) pMap[k].wins++;
        });
      });
      const leaders = Object.values(pMap).sort((a, b) => (a.sum / a.rounds) - (b.sum / b.rounds));
      // Course breakdown
      const cMap = {};
      rounds.forEach((r) => {
        const cn = r.course_name || r.course || "Course";
        const par = Number(r.course_par || r.par || 54);
        const scs = scoresFor(r.id);
        const me = scs.find((s) => s.is_me) || scs[0];
        const tot = me ? Number(me.total_score || par) : Number(r.score || r.total_score || par);
        const d = tot - par;
        if (!cMap[cn]) cMap[cn] = { name: cn, rounds: 0, sum: 0, best: 999 };
        cMap[cn].rounds++; cMap[cn].sum += d; cMap[cn].best = Math.min(cMap[cn].best, d);
      });
      const cRows = Object.values(cMap).sort((a, b) => b.rounds - a.rounds);

      return `${headerStrip}
        <div class="m-card m-card-hero">
          <div class="m-card-title"><span>🏆 Disc Golf Stats &amp; PBs</span></div>
          <div class="m-kpi-row">
            <div class="m-kpi"><div class="m-kpi-lbl">Best vs Par</div><div class="m-kpi-val m-pos">${best == null ? "—" : fmtPar(best)}</div></div>
            <div class="m-kpi"><div class="m-kpi-lbl">Avg vs Par</div><div class="m-kpi-val">${avg === "—" ? "—" : (Number(avg) > 0 ? "+" + avg : avg)}</div></div>
          </div>
          <div class="m-muted" style="font-size:12px">${rounds.length} rounds • ${totBird} birdies • ${totAces} aces • ${courses.length} courses</div>
        </div>
        ${adv && dgCfg.show_leaderboard !== false && leaders.length ? `
          <div class="m-card">
            <div class="m-card-title"><span>👥 Player Leaderboard</span></div>
            ${leaders.map((p) => {
              const av = (p.sum / p.rounds).toFixed(1);
              return `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(p.name)} ${p.is_me ? `<span class="m-pill green" style="font-size:9px">You</span>` : ""}</div><div class="m-row-sub">${p.rounds} rd • ${p.wins} win${p.wins === 1 ? "" : "s"} • Best ${fmtPar(p.best)} • ${p.birdies} 🐦</div></div><strong class="m-num ${Number(av) <= 0 ? "m-pos" : "m-neg"}">${Number(av) > 0 ? "+" + av : av}</strong></div>`;
            }).join("")}
          </div>
        ` : ""}
        ${adv && dgCfg.show_courses !== false && cRows.length ? `
          <div class="m-card">
            <div class="m-card-title"><span>📍 Course Breakdown</span></div>
            ${cRows.map((c) => {
              const av = (c.sum / c.rounds).toFixed(1);
              return `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(c.name)}</div><div class="m-row-sub">${c.rounds} round${c.rounds === 1 ? "" : "s"} • Best ${fmtPar(c.best)}</div></div><strong class="m-num ${Number(av) <= 0 ? "m-pos" : "m-neg"}">${Number(av) > 0 ? "+" + av : av}</strong></div>`;
            }).join("")}
          </div>
        ` : ""}`;
    }

    const cf = (state.dgCourseFilter || "").trim().toLowerCase();
    const visibleRounds = rounds.filter((r) => !cf || String(r.course_name || r.course || "").toLowerCase() === cf);

    return `${headerStrip}
      ${courses.length > 1 ? `<div class="m-chip-bar"><button type="button" class="m-chip ${!cf ? "active" : ""}" data-dg-cfilter="">All Courses</button>${courses.map((c) => `<button type="button" class="m-chip ${cf === c.name.toLowerCase() ? "active" : ""}" data-dg-cfilter="${esc(c.name)}">${esc(c.name)}</button>`).join("")}</div>` : ""}
      <div class="m-card">
        <div class="m-card-title"><span>🥏 Rounds (${visibleRounds.length})</span><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 9px;font-size:11.5px" data-open-imp="udisc">⇪ UDisc</button></div>
        ${visibleRounds.length ? visibleRounds.slice(0, 30).map((r) => {
          const scs = scoresFor(r.id);
          const me = scs.find((s) => s.is_me) || scs[0];
          const sc = me ? Number(me.total_score || 0) : Number(r.score || r.total_score || 0);
          const p = Number(r.course_par || r.par || (Number(r.holes_count || r.holes || 18) * 3));
          const d = sc - p;
          const parArr = (r.hole_pars || "").split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0);
          const hasHoles = scs.some((s) => (s.hole_scores || "").trim());
          const scHtml = adv && dgCfg.show_scorecards !== false && hasHoles ? `
            <div class="m-dg-scorecard-scroll">
              <table class="m-dg-sc-tbl">
                <thead><tr><th>Player</th>${Array.from({ length: Number(r.holes_count || 18) }, (_, i) => `<th>${i + 1}</th>`).join("")}<th>Tot</th></tr></thead>
                <tbody>
                  <tr><td class="m-muted">Par</td>${Array.from({ length: Number(r.holes_count || 18) }, (_, i) => `<td class="m-muted">${parArr[i] || 3}</td>`).join("")}<td>${p}</td></tr>
                  ${scs.map((s) => {
                    const hs = (s.hole_scores || "").split(",").map((x) => parseInt(x.trim(), 10) || 0);
                    return `<tr><td>${esc(s.player_name)}</td>${Array.from({ length: Number(r.holes_count || 18) }, (_, i) => `<td class="${dgScoreCls(hs[i], parArr[i] || 3)}">${hs[i] || "—"}</td>`).join("")}<td><strong>${s.total_score}</strong></td></tr>`;
                  }).join("")}
                </tbody>
              </table>
            </div>` : "";
          return `<div class="m-row" style="flex-direction:column;align-items:stretch;gap:4px">
            <div style="display:flex;justify-content:space-between;align-items:center;cursor:pointer" data-dg-edit-round="${r.id}">
              <div class="m-row-main">
                <div class="m-row-title">${esc(r.course_name || r.course || "Course")}</div>
                <div class="m-row-sub">${esc(r.date || "")} • ${r.holes_count || r.holes || 18}h${r.layout ? ` • ${esc(r.layout)}` : ""}${scs.length > 1 ? ` • ${scs.length} players` : ""}</div>
              </div>
              <strong class="m-num ${d <= 0 ? "m-pos" : "m-neg"}">${sc} (${fmtPar(d)})</strong>
            </div>
            ${scHtml}
          </div>`;
        }).join("") : `<div class="m-muted" style="font-size:13px">No rounds yet — tap + Round to score!</div>`}
      </div>
    `;
  }

  function renderRunningTab(sub) {
    const runCfg = getPresetCfg("running");
    const adv = isPresetAdv("running");
    const runs = [...tbl("runs")].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const shoes = tbl("running_shoes");
    const buddies = getKnownPlayers("running");

    const fitMode = getFitnessMode();
    const headerStrip = `
      <div class="m-card" style="padding:10px 12px;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
          <div class="m-chip-bar" style="padding:0">
            ${fitMode === "combined" ? `<button type="button" class="m-chip" data-m-tab="workouts">💪 Workouts</button>` : ""}
            <button type="button" class="m-chip ${sub === "run_log" ? "active" : ""}" data-m-tab="run_log">Runs</button>
            <button type="button" class="m-chip ${sub === "run_shoes" ? "active" : ""}" data-m-tab="run_shoes">Shoes (${shoes.length})</button>
            <button type="button" class="m-chip ${sub === "run_pbs" ? "active" : ""}" data-m-tab="run_pbs">PBs</button>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="m-btn primary sm" id="btn-run-add">+ Run</button>
          <button type="button" class="m-btn sm" id="btn-run-people">👥 Buddies (${buddies.length})</button>
          <button type="button" class="m-btn sm" data-open-imp="gps">⇪ GPX</button>
        </div>
      </div>
    `;

    if (sub === "run_shoes") {
      return `${headerStrip}
        <div class="m-card">
          <div class="m-card-title"><span>👟 Running Shoes</span><button type="button" class="m-btn primary sm" style="min-height:28px;padding:2px 10px;font-size:11.5px" id="btn-run-add-shoe">+ Shoe</button></div>
          ${shoes.length ? shoes.map((s) => {
            const used = runs.filter((r) => String(r.shoe_id) === String(s.id)).reduce((sum, r) => sum + Number(r.distance_mi || 0), 0) + Number(s.initial_miles || 0);
            const max = Number(s.max_miles || 400);
            const p = Math.min(100, Math.round((used / max) * 100));
            return `<div class="m-row" style="flex-direction:column;align-items:stretch;gap:6px;cursor:pointer" data-run-edit-shoe="${s.id}">
              <div style="display:flex;justify-content:space-between;align-items:center"><strong>${esc(s.name || s.model || "Shoe")} ${s.status === "retired" ? `<span class="m-pill neutral" style="font-size:9px">Retired</span>` : (runCfg.show_shoe_alerts !== false && p >= 85 ? `<span class="m-pill red" style="font-size:9px">Replace soon</span>` : "")}</strong><span class="m-num m-sec">${used.toFixed(1)} / ${max} mi (${p}%)</span></div>
              <div class="m-progress"><span style="width:${p}%;background:${p > 85 ? "var(--red)" : "var(--green)"}"></span></div>
            </div>`;
          }).join("") : `<div class="m-muted" style="font-size:13px">No shoes added yet — tap + Shoe!</div>`}
        </div>`;
    }

    if (sub === "run_pbs") {
      const totMi = runs.reduce((s, r) => s + Number(r.distance_mi || 0), 0);
      const totSecs = runs.reduce((s, r) => s + fmtRunSecs(r), 0);
      const longest = runs.length ? Math.max(...runs.map((r) => Number(r.distance_mi || 0))) : 0;
      const totElev = runs.reduce((s, r) => s + Number(r.elevation_gain_ft || 0), 0);
      const bestPaceRun = runs.filter((r) => Number(r.distance_mi || 0) >= 1 && fmtRunSecs(r) > 0).sort((a, b) => (fmtRunSecs(a) / Number(a.distance_mi)) - (fmtRunSecs(b) / Number(b.distance_mi)))[0];
      const riegelEst = (targetMi) => {
        if (!bestPaceRun) return "—";
        const d1 = Number(bestPaceRun.distance_mi || 1);
        const t1 = fmtRunSecs(bestPaceRun);
        const est = t1 * Math.pow(targetMi / d1, 1.06);
        return fmtDur(Math.round(est));
      };
      // 8-week bars
      const weekBars = [];
      const now = new Date();
      for (let w = 7; w >= 0; w--) {
        const d0 = new Date(now);
        d0.setDate(d0.getDate() - w * 7 - ((d0.getDay() + 6) % 7));
        const d1 = new Date(d0); d1.setDate(d1.getDate() + 6);
        const s0 = d0.toISOString().slice(0, 10), s1 = d1.toISOString().slice(0, 10);
        const mi = runs.filter((r) => r.date >= s0 && r.date <= s1).reduce((a, r) => a + Number(r.distance_mi || 0), 0);
        weekBars.push({ label: s0.slice(5), mi });
      }
      const maxWk = Math.max(1, ...weekBars.map((b) => b.mi));
      return `${headerStrip}
        <div class="m-card m-card-hero">
          <div class="m-card-title"><span>🏆 Running Stats &amp; PBs</span></div>
          <div class="m-kpi-row">
            <div class="m-kpi"><div class="m-kpi-lbl">Total Miles</div><div class="m-kpi-val m-pos">${totMi.toFixed(1)}</div></div>
            <div class="m-kpi"><div class="m-kpi-lbl">Longest Run</div><div class="m-kpi-val">${longest.toFixed(2)} mi</div></div>
          </div>
          <div class="m-muted" style="font-size:12px">${runs.length} runs • ${fmtPace(totSecs, totMi)} avg • ${Math.round(totElev)} ft elev</div>
        </div>
        ${adv && runCfg.show_riegel !== false && bestPaceRun ? `
          <div class="m-card">
            <div class="m-card-title"><span>⏱ Estimated PRs (Riegel)</span></div>
            <div class="m-kpi-grid-3">
              <div class="m-kpi-mini"><span>Est. 5K</span><strong>${riegelEst(3.107)}</strong></div>
              <div class="m-kpi-mini"><span>Est. 10K</span><strong>${riegelEst(6.214)}</strong></div>
              <div class="m-kpi-mini"><span>Est. Half</span><strong>${riegelEst(13.109)}</strong></div>
            </div>
          </div>
        ` : ""}
        ${adv && runCfg.show_weekly_chart !== false ? `
          <div class="m-card">
            <div class="m-card-title"><span>📊 Weekly Mileage (8 Weeks)</span></div>
            <div style="display:grid;grid-template-columns:repeat(8,1fr);gap:4px;height:78px;align-items:end;padding-top:6px">
              ${weekBars.map((b) => `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;height:100%;justify-content:flex-end">
                <span style="font-size:9px;color:var(--text-muted)">${b.mi > 0 ? b.mi.toFixed(0) : ""}</span>
                <div style="width:100%;height:${Math.max(4, Math.round((b.mi / maxWk) * 48))}px;border-radius:4px 4px 1px 1px;background:${b.mi > 0 ? "var(--green)" : "var(--surface-2)"}"></div>
                <span style="font-size:8.5px;color:var(--text-muted)">${b.label}</span>
              </div>`).join("")}
            </div>
          </div>
        ` : ""}`;
    }

    const rtf = state.runTypeFilter || "";
    const visRuns = runs.filter((r) => !rtf || (r.run_type || "easy") === rtf);
    return `${headerStrip}
      <div class="m-chip-bar">
        ${[["", "All"], ["easy", "Easy"], ["long", "Long"], ["tempo", "Tempo"], ["intervals", "Intervals"], ["race", "Race"], ["trail", "Trail"]].map(([k, lbl]) => `<button type="button" class="m-chip ${rtf === k ? "active" : ""}" data-run-tfilter="${k}">${lbl}</button>`).join("")}
      </div>
      <div class="m-card">
        <div class="m-card-title"><span>🏃 Runs (${visRuns.length})</span><span class="m-pill neutral">${visRuns.reduce((s, r) => s + Number(r.distance_mi || 0), 0).toFixed(1)} mi</span></div>
        ${visRuns.length ? visRuns.slice(0, 30).map((r) => {
          let mates = [];
          try { mates = Array.isArray(r.teammates) ? r.teammates : JSON.parse(r.teammates_json || "[]"); } catch { mates = []; }
          return `<div class="m-row" data-run-edit="${r.id}" style="cursor:pointer">
            <div class="m-row-main">
              <div class="m-row-title">${esc(r.title || "Run")}${mates.length ? ` <span class="m-pill blue" style="font-size:9px">👥 ${esc(mates.join(", "))}</span>` : ""}</div>
              <div class="m-row-sub">${esc(r.date || "")} • ${fmtPace(fmtRunSecs(r), r.distance_mi)} • ${esc(r.run_type || "easy")}${adv && r.avg_hr ? ` • ♥${r.avg_hr}` : ""}${adv && r.elevation_gain_ft ? ` • ↑${Math.round(r.elevation_gain_ft)}ft` : ""}</div>
            </div>
            <strong class="m-num">${Number(r.distance_mi || 0).toFixed(2)} mi</strong>
          </div>`;
        }).join("") : `<div class="m-muted" style="font-size:13px">No runs logged yet — tap + Run!</div>`}
      </div>
    `;
  }

  /* ---------------- Divisions Home Preset (like Desktop Simple Home) ---------------- */

  function renderDivisionsTab() {
    const net = computeNetSummary();
    const runs = tbl("runs");
    const dgRounds = tbl("disc_golf_rounds");
    const remsOpen = tbl("reminders").filter((r) => !Number(r.is_completed)).length;
    const shopOpen = tbl("shopping_items").filter((i) => !Number(i.is_checked)).length;
    const medsAct = tbl("medications").filter((m) => m.active !== 0).length;
    const assignsOpen = tbl("assignments").filter((a) => !a.completed && a.status !== "done").length;
    const vehs = tbl("vehicles").length;
    const totalAll = DESKTOP_SECTIONS.reduce((sum, g) => sum + g.items.reduce((s, [t]) => s + tbl(t).length, 0), 0);

    const DIVISIONS = [
      { key: "Finance", icon: "◈", grad: "linear-gradient(135deg,#22c55e,#15803d)", stat: money(net.netWorth), meta: "Accounts, spending, bills, goals", links: [["money", "Accounts & Tx"], ["bills", "Bills & Subs"], ["goals", "Savings Goals"]] },
      { key: "Disc Golf", icon: "🥏", grad: "linear-gradient(135deg,#84cc16,#4d7c0f)", stat: `${dgRounds.length} rounds`, meta: "Scoring, courses, teammates & bag", links: [["dg_rounds", "Rounds & Score"], ["dg_bag", "My Bag"], ["dg_pbs", "Stats & PBs"], ["__courses", "📍 Course Presets"], ["__dg_people", "👥 Teammates"]] },
      { key: "Running", icon: "🏃", grad: "linear-gradient(135deg,#fc4c02,#c23b00)", stat: `${runs.reduce((a, r) => a + Number(r.distance_mi || 0), 0).toFixed(1)} mi`, meta: "Runs, shoes, pace, buddies & PBs", links: [["run_log", "Runs Log"], ["run_shoes", "Shoes"], ["run_pbs", "PBs & Charts"], ["__run_people", "👥 Buddies"]] },
      { key: "Health & Routines", icon: "♥", grad: "linear-gradient(135deg,#f43f5e,#be123c)", stat: `${medsAct} active meds`, meta: "Routines, timers, meds & wellness", links: [["routines", "Routines"], ["meds", "Medications"], ["wellness", "Wellness & Workouts"], ["__checkin", "✓ Daily Check-In"]] },
      { key: "Tasks & Life", icon: "☑", grad: "linear-gradient(135deg,#0a84ff,#0051c7)", stat: `${remsOpen} due • ${shopOpen} shop`, meta: "Reminders, shopping, notes & calendar", links: [["tasks", "Reminders & Notes"], ["shopping", "Shopping List"], ["today", "Today Hub"]] },
      { key: "Work & School", icon: "🎓", grad: "linear-gradient(135deg,#6366f1,#4338ca)", stat: `${assignsOpen} homework`, meta: "Paystubs, Spark, shifts & school", links: [["data", "Browse Work & School"], ["__tbl:assignments", "📝 Assignments"], ["__tbl:paystubs", "🧾 Paystubs"], ["__tbl:spark_entries", "⚡ Spark Earnings"]] },
      { key: "Vehicles & Home", icon: "🚗", grad: "linear-gradient(135deg,#ef4444,#b91c1c)", stat: `${vehs} vehicle${vehs === 1 ? "" : "s"}`, meta: "Maintenance, odometer & upkeep", links: [["__tbl:vehicles", "🚙 Vehicles"], ["__tbl:vehicle_maintenance", "🔧 Maintenance"], ["__tbl:upkeep_items", "🏠 Home Upkeep"]] },
      { key: "Everything & Tools", icon: "∞", grad: "linear-gradient(135deg,#a855f7,#7e22ce)", stat: `${totalAll} total rows`, meta: "Full data scroll, analytics & vault", links: [isDevEverythingTabEnabled() ? ["everything", "∞ Everything Page"] : null, ["data", "🗂 All Categories"], ["analytics", "📊 Analytics"], ["__vault", "🔐 Safe & Vault"], ["__import", "⇪ Import Files"]].filter(Boolean) },
    ];

    if (state.activeDivision) {
      const div = DIVISIONS.find((d) => d.key === state.activeDivision);
      const dis = getDisabledTabs();
      const visLinks = div.links.filter(([target]) => target.startsWith("__") || !dis.has(target));
      if (div) {
        const branchMap = { Finance: "finance", "Disc Golf": "disc_golf", Running: "running", "Health & Routines": "health", "Tasks & Life": "all" };
        const branchKey = branchMap[div.key];
        return `
          <div class="m-card m-card-hero">
            <div style="display:flex;align-items:center;gap:12px">
              <button type="button" class="m-btn sm" id="btn-div-back">‹ Home</button>
              <div class="m-div-ico" style="background:${div.grad};width:36px;height:36px;font-size:18px">${div.icon}</div>
              <div>
                <div style="font-size:18px;font-weight:800">${esc(div.key)}</div>
                <div class="m-muted" style="font-size:11.5px">${esc(div.stat)} • ${esc(div.meta)}</div>
              </div>
            </div>
          </div>
          <div class="m-card">
            <div class="m-card-title"><span>Choose a Tool</span></div>
            <div style="display:flex;flex-direction:column;gap:10px">
              ${visLinks.map(([target, lbl]) => `<button type="button" class="m-btn" style="justify-content:space-between" data-div-link="${esc(target)}"><span>${esc(lbl)}</span><span class="m-muted">→</span></button>`).join("")}
            </div>
          </div>
        `;
      }
    }

    const dCfg = getPresetCfg("divisions");
    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>⊞ Life Areas</span></div>
        <div class="m-muted" style="font-size:13px">Pick an area to jump in.</div>
        ${dCfg.show_quick_bar !== false ? `
          <div class="m-chip-bar">
            <button type="button" class="m-chip active" id="btn-div-ci">✓ Check-In</button>
            ${state.focus === "no_workout" ? "" : `<button type="button" class="m-chip" id="btn-div-dg">+ Round</button><button type="button" class="m-chip" id="btn-div-run">+ Run</button>`}
            <button type="button" class="m-chip" data-m-tab="shopping">🛒 Shop</button>
          </div>
        ` : ""}
      </div>
      <div class="m-div-grid">
        ${DIVISIONS.filter((d) => {
          if (state.focus === "no_workout" && (d.key === "Disc Golf" || d.key === "Running")) return false;
          return d.links.some(([t]) => t.startsWith("__") || !isTabDisabled(t));
        }).map((d) => `
          <button type="button" class="m-div-card" data-open-div="${esc(d.key)}">
            <div class="m-div-ico" style="background:${d.grad}">${d.icon}</div>
            <div class="m-div-title">${esc(d.key)}</div>
            ${dCfg.show_badges !== false ? `<div class="m-div-stat">${esc(d.stat)}</div>` : ""}
            <div class="m-div-meta">${esc(d.meta)}</div>
          </button>
        `).join("")}
      </div>
    `;
  }

  /* ---------------- Everything Tab (Full Top-to-Bottom Scrollable Data Dump) ---------------- */

  function renderEverythingTab() {
    if (!isDevEverythingTabEnabled()) {
      return `
        <div class="m-card" style="gap:10px">
          <div class="m-card-title"><span>∞ Everything Archive</span><span class="m-pill amber">Developer Mode</span></div>
          <div class="m-row-sub">The scrollable <strong>Everything</strong> archive tab is now tucked inside <strong>Developer Mode</strong> to keep the main app clean. Enable it below whenever you want to use it.</div>
          <div class="m-btn-row">
            <button type="button" class="m-btn primary" id="btn-m-ev-enable-dev">Enable Everything (Dev Mode)</button>
            <button type="button" class="m-btn" id="btn-m-ev-open-dev">🛠 Developer Mode</button>
          </div>
        </div>`;
    }
    const q = (state.everythingSearch || "").trim().toLowerCase();
    const net = computeNetSummary();
    const fin = computeFinanceStats30d();
    const totalTables = DESKTOP_SECTIONS.reduce((a, g) => a + g.items.length, 0);
    const allCounts = DESKTOP_SECTIONS.reduce((sum, g) => sum + g.items.reduce((s, [t]) => s + tbl(t).length, 0), 0);
    const runsMi = tbl("runs").reduce((a, r) => a + Number(r.distance_mi || 0), 0);
    const dgRds = tbl("disc_golf_rounds").length;
    const fmtVal = (v) => {
      if (v === null || v === undefined || v === "") return "";
      if (typeof v === "object") return JSON.stringify(v).slice(0, 120);
      const s = String(v);
      return s.length > 140 ? s.slice(0, 140) + "…" : s;
    };

    const sectionsHtml = DESKTOP_SECTIONS.map((g) => {
      const grpId = "m-ev-" + g.group.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const tableBlocks = g.items.map(([tName, ico, lbl]) => {
        const rawRows = tbl(tName);
        const rows = q
          ? rawRows.filter((r) => lbl.toLowerCase().includes(q) || g.group.toLowerCase().includes(q) || JSON.stringify(r).toLowerCase().includes(q))
          : rawRows;
        if (q && !rows.length) return "";
        if (!q && !rows.length) return "";
        return `
          <div style="margin-top:8px">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px solid var(--border)">
              <strong style="font-size:13px">${ico} ${esc(lbl)}</strong>
              <span class="m-pill green">${rows.length}</span>
            </div>
            ${rows.map((r) => {
              const title = r.name || r.title || r.course_name || r.course || r.merchant || r.description || r.mold || r.label || r.week_start || r.date || r.log_date || r.key || `#${r.id ?? ""}`;
              const entries = Object.entries(r).filter(([k, v]) => !["is_demo", "track_json", "splits_json", "ciphertext", "encrypted_blob", "password_enc", "imap_password"].includes(k) && v !== null && v !== undefined && v !== "");
              return `<div class="m-ev-row">
                <div style="font-size:13px;font-weight:700">${esc(String(title))}</div>
                <div class="m-ev-kv-grid">
                  ${entries.slice(0, 14).map(([k, v]) => `<div>${esc(k)}: <b>${esc(fmtVal(v))}</b></div>`).join("")}
                </div>
              </div>`;
            }).join("")}
          </div>`;
      }).join("");
      if (!tableBlocks.trim()) return "";
      return `<div class="m-card m-ev-section" id="${grpId}">
        <div class="m-card-title"><span>${esc(g.group)}</span></div>
        ${tableBlocks}
      </div>`;
    }).join("");

    return `
      <div class="m-card m-card-hero">
        <div class="m-card-title"><span>∞ Everything — Full Data View</span><span class="m-pill green">${allCounts} rows</span></div>
        <div class="m-muted" style="font-size:12px">Scroll straight down to inspect every record across all ${totalTables} tables in full detail.</div>
        <div class="m-kpi-grid-3">
          <div class="m-kpi-mini"><span>Net Worth</span><strong class="${net.netWorth >= 0 ? "m-pos" : "m-neg"}">${money(net.netWorth)}</strong></div>
          <div class="m-kpi-mini"><span>30d Spend</span><strong class="m-neg">${money(fin.exp)}</strong></div>
          <div class="m-kpi-mini"><span>Runs</span><strong>${runsMi.toFixed(1)} mi</strong></div>
          <div class="m-kpi-mini"><span>DG Rounds</span><strong>${dgRds}</strong></div>
          <div class="m-kpi-mini"><span>Goals</span><strong>${tbl("goals").length}</strong></div>
          <div class="m-kpi-mini"><span>People</span><strong>${tbl("saved_people").length}</strong></div>
        </div>
        <input class="m-input" id="m-ev-search" placeholder="Filter everything (merchant, course, person, note, date…)" value="${esc(state.everythingSearch || "")}" />
        <div class="m-chip-bar">
          ${DESKTOP_SECTIONS.map((g) => {
            const grpId = "m-ev-" + g.group.toLowerCase().replace(/[^a-z0-9]+/g, "-");
            const cnt = g.items.reduce((s, [t]) => s + tbl(t).length, 0);
            if (!cnt) return "";
            return `<button type="button" class="m-chip" data-ev-jump="${grpId}">${esc(g.group)} (${cnt})</button>`;
          }).join("")}
        </div>
        <div class="m-btn-row">
          <button type="button" class="m-btn sm" id="btn-ev-export">⬇ Export JSON</button>
          <button type="button" class="m-btn sm" id="btn-ev-print">🖨 Print</button>
        </div>
      </div>
      ${sectionsHtml || `<div class="m-card"><div class="m-muted" style="text-align:center;padding:18px">No records match "${esc(q)}".</div></div>`}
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
      ["paystubs", "🧾", "Paystubs"], ["spark_entries", "⚡", "Spark Earnings"],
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
      ["disc_golf_discs", "🥏", "Bag / Discs"], ["disc_golf_courses", "📍", "Course Presets"], ["disc_golf_rounds", "📋", "Rounds"], ["disc_golf_scores", "🎯", "Hole Scores"],
    ]},
    { group: "People & Presets", items: [
      ["saved_people", "👥", "People / Teammates"],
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
        <button type="button" class="m-btn danger sm" id="dev-reset-ui">↺ Reset Experimental &amp; UI</button>
      </div>
      <div class="m-card" style="padding:10px;gap:8px">
        <div class="m-card-title" style="font-size:13px"><span>✉ Mobile Mail Client (Beta)</span><span class="m-pill ${state.mailProxyInfo && state.mailProxyInfo.enabled ? "green" : "amber"}">${state.mailProxyInfo === undefined || state.mailProxyInfo === null ? "Relay…" : state.mailProxyInfo.enabled ? "Relay ON ✓" : "Relay Off"}</span></div>
        <div class="m-row-sub">Zero-storage IMAP/SMTP mail client (AES-256-GCM App Passwords, read/compose/reply, HTML sandbox, opt-in phone cache). Requires <strong>Mobile Mail Relay Control</strong> enabled in Server Admin Console (<code>/</code>).</div>
        <div class="m-grid-2">
          <button type="button" class="m-btn sm ${isDevMobileMailEnabled() ? "primary" : ""}" id="dev-toggle-mail">Mail Client: ${isDevMobileMailEnabled() ? "ON" : "OFF"}</button>
          ${isDevMobileMailEnabled() ? `<button type="button" class="m-btn sm" id="dev-open-mail">✉ Open Mail →</button>` : `<button type="button" class="m-btn sm" id="dev-mail-chk-relay">↻ Check Relay</button>`}
        </div>
      </div>
      <div class="m-card" style="padding:10px;gap:8px">
        <div class="m-card-title" style="font-size:13px"><span>★ Credit Monitoring Helper (Dev)</span><span class="m-pill neutral">Local Only</span></div>
        <div class="m-row-sub">No free personal Equifax/Experian/TransUnion live API exists (FCRA/business-only). Use the local alert text parser, CSV quick import &amp; monthly check reminder.</div>
        <div class="m-grid-2">
          <button type="button" class="m-btn sm ${isDevCreditHelperEnabled() ? "primary" : ""}" id="dev-toggle-credit">Credit Helper: ${isDevCreditHelperEnabled() ? "ON" : "OFF"}</button>
          ${isDevCreditHelperEnabled() ? `<button type="button" class="m-btn sm" id="dev-open-credit">⚡ Open Helper →</button>` : `<button type="button" class="m-btn sm" id="dev-open-credit-quick">Preview Parser</button>`}
        </div>
      </div>
      <div class="m-card" style="padding:10px;gap:8px">
        <div class="m-card-title" style="font-size:13px"><span>🥏 Disc Golf GPS (Dev Beta)</span><span class="m-pill ${isDevDgGpsEnabled() ? "green" : "neutral"}">${isDevDgGpsEnabled() ? "GPS ON" : "OFF"}</span></div>
        <div class="m-row-sub">Adds live phone GPS distance &amp; bearing to the basket inside Live Round Mode. <em>Note: UDisc has no public API — tap Save Basket GPS at each pin once, or import a <code>hole,lat,lng</code> CSV.</em></div>
        <div class="m-grid-2">
          <button type="button" class="m-btn sm ${isDevDgGpsEnabled() ? "primary" : ""}" id="dev-toggle-dg-gps">GPS Distance: ${isDevDgGpsEnabled() ? "ON" : "OFF"}</button>
          <button type="button" class="m-btn sm" id="dev-dg-imp-pins">⇪ Import Pin CSV</button>
        </div>
      </div>
      <div class="m-card" style="padding:10px;gap:8px">
        <div class="m-card-title" style="font-size:13px"><span>∞ Everything Tab &amp; 10m Auto-Update</span><span class="m-pill neutral">Preferences</span></div>
        <div class="m-row-sub">Keep the scrollable <strong>Everything</strong> archive tucked in Dev Mode, and toggle automatic 10-minute background update checks.</div>
        <div class="m-grid-2">
          <button type="button" class="m-btn sm ${isDevEverythingTabEnabled() ? "primary" : ""}" id="dev-toggle-ev">Everything: ${isDevEverythingTabEnabled() ? "ON" : "OFF"}</button>
          <button type="button" class="m-btn sm ${isAutoUpdateCheck10mEnabled() ? "primary" : ""}" id="dev-toggle-upd10m">10m Check: ${isAutoUpdateCheck10mEnabled() ? "ON" : "OFF"}</button>
        </div>
        ${isDevEverythingTabEnabled() ? `<button type="button" class="m-btn sm" id="dev-open-ev">∞ Open Everything Archive →</button>` : ""}
      </div>
      <div class="m-card" style="padding:10px;gap:8px">
        <div class="m-card-title" style="font-size:13px"><span>🧩 Smart Forms &amp; Sync Protection</span><span class="m-pill neutral">Overrides</span></div>
        <div class="m-row-sub">Default: forms hide irrelevant fields (installments only show on Pay in 4) and manual edits to synced balances/transactions are protected from overwrite.</div>
        <div class="m-grid-2">
          <button type="button" class="m-btn sm ${isDevShowAllFormFields() ? "primary" : ""}" id="dev-toggle-all-fields">All Fields: ${isDevShowAllFormFields() ? "ON" : "OFF (Smart)"}</button>
          <button type="button" class="m-btn sm ${isDevSyncOverwriteManual() ? "danger" : ""}" id="dev-toggle-sync-ow">Overwrite: ${isDevSyncOverwriteManual() ? "ON ⚠" : "OFF 🔒"}</button>
        </div>
      </div>
      <div class="m-card" style="padding:10px;gap:8px">
        <div class="m-card-title" style="font-size:13px"><span>🎭 Sample Data Packs (GitHub)</span><span class="m-pill blue">On-Demand</span></div>
        <div class="m-row-sub">Not auto-downloaded. Browse niche setups (Student, Disc Golf, Runner, Gig Driver, Household, Minimal) from GitHub to preview each layout.</div>
        <button type="button" class="m-btn primary sm" id="dev-open-packs">⬇ Browse GitHub Sample Packs</button>
      </div>
      <div class="m-card" style="padding:10px;gap:8px">
        <div class="m-card-title" style="font-size:13px"><span>🧪 Hidden &amp; Joke Tabs</span><span class="m-pill neutral">Off by default</span></div>
        <div class="m-grid-2">
          <button type="button" class="m-btn sm ${readPref("anger_mgmt_enabled", "false") === "true" ? "primary" : ""}" id="dev-toggle-anger">🧘 Anger Mgmt: ${readPref("anger_mgmt_enabled", "false") === "true" ? "ON" : "OFF"}</button>
          <button type="button" class="m-btn sm ${readPref("hunter_tracker_enabled", "false") === "true" ? "primary" : ""}" id="dev-toggle-hunter">🕵️ Hunter: ${readPref("hunter_tracker_enabled", "false") === "true" ? "ON" : "OFF"}</button>
        </div>
        ${readPref("anger_mgmt_enabled", "false") === "true" ? `<button type="button" class="m-btn sm" id="dev-open-anger">🧘 Open Anger Management →</button>` : ""}
        ${readPref("hunter_tracker_enabled", "false") === "true" ? `<button type="button" class="m-btn sm" id="dev-open-hunter">🕵️ Open Hunter Tracker (Joke) →</button>` : ""}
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
    const devPacksBtn = document.getElementById("dev-open-packs");
    if (devPacksBtn) devPacksBtn.onclick = openSamplePacksSheet;
    if (state.mailProxyInfo === undefined) {
      state.mailProxyInfo = null;
      fetchMailProxyConfig().then(() => { if (document.getElementById("dev-toggle-mail")) openDevModeSheet(); });
    }
    const devMailBtn = document.getElementById("dev-toggle-mail");
    if (devMailBtn) devMailBtn.onclick = async () => { await setDevFlag("dev_mobile_mail_enabled", !isDevMobileMailEnabled()); render(); openDevModeSheet(); };
    const devOpenMailBtn = document.getElementById("dev-open-mail");
    if (devOpenMailBtn) devOpenMailBtn.onclick = () => { closeSheet(); state.tab = "mail"; state.moreSub = ""; render(); window.scrollTo(0, 0); };
    const devChkRelayBtn = document.getElementById("dev-mail-chk-relay");
    if (devChkRelayBtn) devChkRelayBtn.onclick = async () => { const info = await fetchMailProxyConfig(); toast(info.enabled ? "Server Mail Relay is ON ✓" : "Server Mail Relay is OFF — toggle it in Server Admin Console (/).", !info.enabled); openDevModeSheet(); };
    const devAllFBtn = document.getElementById("dev-toggle-all-fields");
    if (devAllFBtn) devAllFBtn.onclick = async () => { await setDevFlag("dev_show_all_form_fields", !isDevShowAllFormFields()); openDevModeSheet(); };
    const devCredBtn = document.getElementById("dev-toggle-credit");
    if (devCredBtn) devCredBtn.onclick = async () => { await setDevFlag("dev_credit_sync_helper_enabled", !isDevCreditHelperEnabled()); openDevModeSheet(); };
    const devOpenCred = document.getElementById("dev-open-credit") || document.getElementById("dev-open-credit-quick");
    if (devOpenCred) devOpenCred.onclick = openCreditSyncHelperSheet;
    const devEvBtn = document.getElementById("dev-toggle-ev");
    if (devEvBtn) devEvBtn.onclick = async () => { await setDevFlag("dev_everything_tab_enabled", !isDevEverythingTabEnabled()); render(); openDevModeSheet(); };
    const devDgGpsBtn = document.getElementById("dev-toggle-dg-gps");
    if (devDgGpsBtn) devDgGpsBtn.onclick = async () => { const next = !isDevDgGpsEnabled(); if (!next) stopDgGpsWatch(); await setDevFlag("dev_dg_gps_enabled", next); openDevModeSheet(); };
    const devDgImp = document.getElementById("dev-dg-imp-pins");
    if (devDgImp) devDgImp.onclick = () => openDgImportPinsSheet("", "Main 18");
    const devOpenEv = document.getElementById("dev-open-ev");
    if (devOpenEv) devOpenEv.onclick = () => { closeSheet(); state.tab = "everything"; state.moreSub = ""; render(); window.scrollTo(0, 0); };
    const devUpd10Btn = document.getElementById("dev-toggle-upd10m");
    if (devUpd10Btn) devUpd10Btn.onclick = async () => { await setDevFlag("auto_update_check_10m", !isAutoUpdateCheck10mEnabled()); scheduleMobileAutoUpdate10m(); openDevModeSheet(); };
    const devOwBtn = document.getElementById("dev-toggle-sync-ow");
    if (devOwBtn) devOwBtn.onclick = async () => { await setDevFlag("dev_sync_allow_overwrite_manual", !isDevSyncOverwriteManual()); openDevModeSheet(); };
    document.getElementById("dev-toggle-anger").onclick = () => {
      const next = readPref("anger_mgmt_enabled", "false") === "true" ? "false" : "true";
      savePref("anger_mgmt_enabled", next);
      toast(next === "true" ? "Anger Management enabled!" : "Anger Management disabled.");
      openDevModeSheet();
    };
    document.getElementById("dev-toggle-hunter").onclick = () => {
      const next = readPref("hunter_tracker_enabled", "false") === "true" ? "false" : "true";
      savePref("hunter_tracker_enabled", next);
      toast(next === "true" ? "Hunter Tracker enabled (Dev Mode only)!" : "Hunter Tracker disabled.");
      openDevModeSheet();
    };
    const oa = document.getElementById("dev-open-anger");
    if (oa) oa.onclick = openAngerSheet;
    const oh = document.getElementById("dev-open-hunter");
    if (oh) oh.onclick = openHunterSheet;
    document.getElementById("dev-flush-sw").onclick = async () => {
      if ("caches" in window) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); }
      toast("SW shell cache cleared — reload to re-cache.");
    };
    document.getElementById("dev-reset-ui").onclick = () => {
      ["colors", "radius", "density", "font_scale", "dev_layout", "app_layout", "mobile_layout", "card_gap", "card_pad", "font_family", "bg_image", "custom_css", "hide_fab", "hide_sub", "hide_rev", "hide_nav_lbl"].forEach((k) => {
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

  function openAngerSheet() {
    const logs = tbl("anger_logs").slice().reverse();
    const today = todayISO();
    const well = tbl("wellness_daily").find((w) => w.date === today);
    openSheet(`
      <div style="display:flex;justify-content:space-between;align-items:center">
        <h3 style="margin:0">🧘 Anger Management</h3>
        <span class="m-pill green">${logs.length} logs</span>
      </div>
      <div class="m-card" style="padding:10px;font-size:12px">
        <strong>Box Breathing (4-4-4-4)</strong>
        <div class="m-muted" id="m-ang-breath-txt">Inhale 4s • Hold 4s • Exhale 4s • Hold 4s</div>
        <div style="display:flex;gap:8px;margin-top:6px">
          <button type="button" class="m-btn primary sm" id="m-ang-breath-go">▶ Start 60s Pause</button>
          <button type="button" class="m-btn sm" id="m-ang-reframe">💡 Reframe</button>
        </div>
        <div class="m-muted" id="m-ang-reframe-out" style="margin-top:6px;font-style:italic"></div>
      </div>
      ${well ? `<div class="m-muted" style="font-size:11.5px">Today's Wellness: Sleep ${esc(well.sleep_hours ?? "—")}h • Mood ${esc(well.mood ?? "—")}/5 • Energy ${esc(well.energy ?? "—")}/5</div>` : ""}
      <form id="m-ang-form" style="display:flex;flex-direction:column;gap:8px">
        <div class="m-grid-2">
          <div class="m-field"><label>Trigger</label><select name="trigger_category"><option value="work">Work</option><option value="traffic">Traffic</option><option value="finance">Finance</option><option value="disc_golf">Disc Golf</option><option value="sleep">Tired/Hangry</option><option value="hunter">Hunter Being Late</option><option value="other">Other</option></select></div>
          <div class="m-field"><label>Intensity (1-10)</label><input type="number" name="intensity_before" min="1" max="10" value="6" /></div>
        </div>
        <div class="m-field"><label>What happened?</label><input name="situation" required placeholder="Short note…" /></div>
        <div class="m-field"><label>Coping used</label><input name="coping_strategy" placeholder="Breathing, walk, pause…" /></div>
        <button type="submit" class="m-btn primary sm">+ Log Incident</button>
      </form>
      <div style="max-height:160px;overflow-y:auto;display:flex;flex-direction:column;gap:6px">
        ${logs.slice(0, 12).map((r) => `<div class="m-card" style="padding:8px;font-size:12px"><div><strong>${esc(r.situation || r.trigger_category)}</strong> <span class="m-pill ${Number(r.intensity_before) >= 7 ? "red" : "amber"}">${esc(r.intensity_before)}/10</span></div><div class="m-muted">${esc(r.date)} • ${esc(r.coping_strategy || "—")}</div></div>`).join("") || `<div class="m-muted" style="font-size:12px">No incidents logged yet.</div>`}
      </div>
      <button type="button" class="m-btn sm" id="m-ang-back">← Dev Mode</button>
    `);
    document.getElementById("m-ang-back").onclick = openDevModeSheet;
    document.getElementById("m-ang-breath-go").onclick = () => {
      let s = 60;
      const el = document.getElementById("m-ang-breath-txt");
      const iv = setInterval(() => {
        s -= 1;
        if (!document.getElementById("m-ang-breath-txt") || s <= 0) { clearInterval(iv); if (el) el.textContent = "Pause complete! Take one more slow exhale."; return; }
        el.textContent = `Pause before reacting: ${s}s remaining…`;
      }, 1000);
    };
    const rf = ["Will this matter in 7 days?", "What's the smallest calm next step?", "Drop your shoulders & unclench your jaw.", "Am I reacting to this moment or today's stress?"];
    document.getElementById("m-ang-reframe").onclick = () => { document.getElementById("m-ang-reframe-out").textContent = rf[Math.floor(Math.random() * rf.length)]; };
    document.getElementById("m-ang-form").onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const arr = ensureTable("anger_logs");
      arr.push({ id: nextId(arr), date: todayISO(), time: new Date().toTimeString().slice(0, 5), trigger_category: fd.get("trigger_category"), intensity_before: Number(fd.get("intensity_before") || 6), situation: fd.get("situation"), coping_strategy: fd.get("coping_strategy"), notes: "" });
      markDirty();
      toast("Incident logged!");
      openAngerSheet();
    };
  }

  function openHunterSheet() {
    const logs = tbl("hunter_logs").slice().reverse();
    const status = readPref("hunter_status", 'Definitely "5 minutes away"');
    const cLabel = { late: "⏰ Late", spark: "⚡ Spark", electrician: "🔌 Elec.", crashout: "🤬 Crashout", smoke: "🌿 Smoke", party: "🍺 Party", unhinged: "🤪 Unhinged", showed_up: "🏆 Showed" };
    openSheet(`
      <div style="display:flex;justify-content:space-between;align-items:center">
        <h3 style="margin:0">🕵️ Hunter Tracker</h3>
        <span class="m-pill amber">Lore • Dev</span>
      </div>
      <div class="m-card" style="padding:10px;font-size:12px">
        <div>Status: <strong>${esc(status)}</strong></div>
        <div class="m-muted" style="margin-top:4px">ETA Translator: 5 mins claimed ≈ 27–48 mins IRL</div>
        <div class="m-grid-2" style="margin-top:8px">
          <button type="button" class="m-btn sm" data-mh-q="late">⏰ "5 min away"</button>
          <button type="button" class="m-btn sm" data-mh-q="spark">⚡ Spark</button>
          <button type="button" class="m-btn sm" data-mh-q="electrician">🔌 Electrician</button>
          <button type="button" class="m-btn sm" data-mh-q="crashout">🤬 Crashout</button>
          <button type="button" class="m-btn sm" data-mh-q="smoke">🌿 Smoke Sesh</button>
          <button type="button" class="m-btn sm" data-mh-q="party">🍺 Drinks/Party</button>
          <button type="button" class="m-btn sm" data-mh-q="unhinged">🤪 Unhinged</button>
          <button type="button" class="m-btn primary sm" data-mh-q="showed_up">🏆 Showed Up!</button>
        </div>
        <button type="button" class="m-btn sm" id="m-hun-exc" style="margin-top:6px">🎲 Random Excuse / Quote</button>
        <div class="m-muted" id="m-hun-exc-out" style="margin-top:4px;font-style:italic"></div>
      </div>
      <div style="max-height:200px;overflow-y:auto;display:flex;flex-direction:column;gap:6px">
        ${logs.slice(0, 20).map((r) => `<div class="m-card" style="padding:8px;font-size:12px"><div><strong>${esc(r.activity)}</strong> <span class="m-pill neutral" style="font-size:9px">${esc(cLabel[r.category || "late"] || "⏰ Late")}</span></div><div class="m-muted">${esc(r.date)} • Chaos ${esc(r.chaos_level ?? 5)}/10 • ${esc(r.location || "Taco Bell?")}</div></div>`).join("") || `<div class="m-muted" style="font-size:12px">No lore logged yet.</div>`}
      </div>
      <button type="button" class="m-btn sm" id="m-hun-back">← Dev Mode</button>
    `);
    document.getElementById("m-hun-back").onclick = openDevModeSheet;
    const QM = {
      late: ['Claimed "5 minutes away"', "Probably Taco Bell", 5, 32, 0, 4, 'Definitely "5 minutes away"'],
      spark: ["Spark delivery shift chaos", "Walmart lot", 10, 35, 0, 6, "Doing a Spark Run (Allegedly)"],
      electrician: ["Electrician school session", "Trade school lab", 5, 20, 1, 5, "In Electrician School (Barely Awake)"],
      crashout: ["Full crashout / freakout", "Blast zone", 0, 0, 1, 9, "Full Crashout / Freakout Mode"],
      smoke: ["Smoke sesh / baked", "Couch HQ", 5, 45, 0, 5, "Baked on the Couch"],
      party: ["Drinks / party mode", "Somewhere loud", 10, 40, 1, 8, "Drinks / Party Mode"],
      unhinged: ["Unhinged lore moment", "Unknown", 5, 30, 1, 10, "Unhinged Side Quest"],
      showed_up: ["Actually showed up! (Historic)", "IRL", 5, 5, 1, 1, "Actually On Time (RARE)"],
    };
    document.querySelectorAll("[data-mh-q]").forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.mhQ; const p = QM[k]; if (!p) return;
        const arr = ensureTable("hunter_logs");
        arr.push({ id: nextId(arr), date: todayISO(), activity: p[0], category: k, location: p[1], promised_mins: p[2], actual_delay_mins: p[3], actually_showed: p[4], chaos_level: p[5] });
        savePref("hunter_status", p[6]);
        markDirty(); toast(`Logged: ${p[0]}`); openHunterSheet();
      };
    });
    const exc = ['"Walking out the door rn"', '"Spark sent me 20 miles for $9"', '"Tripped the breaker in class"', '"Phone died"', '"Just one drink bro"', '"Forgot what day it was"', '"Thought we said 8?"'];
    document.getElementById("m-hun-exc").onclick = () => { document.getElementById("m-hun-exc-out").textContent = exc[Math.floor(Math.random() * exc.length)]; };
  }

  function renderMoreTab() {
    const sub = state.moreSub || "";
    const sAdv = readPref("settings_adv", "0") === "1" || isAnalyst();
    const notes = tbl("notes").slice(0, 12);
    const stay = Boolean(state.auth && state.auth.stay_signed_in);
    const curPreset = FOCUS_PRESETS[state.focus] || FOCUS_PRESETS.daily;
    const navLabels = getActiveNavTabs(state.focus).map(([, , lbl]) => lbl).join(", ");
    const connBadge = state.connState === "online"
      ? `<span class="m-pill green">Online</span>`
      : state.connState === "offline"
      ? `<span class="m-pill amber">Offline</span>`
      : state.connState === "server_down"
      ? `<span class="m-pill red">Server Down</span>`
      : `<span class="m-pill neutral">Checking</span>`;
    const usageMb = state.storageInfo && state.storageInfo.usage ? (state.storageInfo.usage / 1048576).toFixed(2) + " MB" : "—";
    const srvUrl = `${window.location.origin}/sync/v1/health`;
    const backToMore = `<button type="button" class="m-sub-back" data-more-sub="">‹ More</button>`;
    const backToSettings = `<button type="button" class="m-sub-back" data-more-sub="settings">‹ Settings</button>`;
    const depthBar = `
      <div class="m-card" style="padding:12px 14px;flex-direction:row;align-items:center;justify-content:space-between">
        <div>
          <div style="font-size:13.5px;font-weight:700">Settings Detail</div>
          <div class="m-muted" style="font-size:11.5px">${sAdv ? "Showing all advanced options" : "Simple, easy-to-read view"}</div>
        </div>
        <div class="m-depth-toggle">
          <button type="button" class="${!sAdv ? "active" : ""}" data-settings-depth="basic">Basic</button>
          <button type="button" class="${sAdv ? "active" : ""}" data-settings-depth="advanced">Advanced</button>
        </div>
      </div>`;

    const MOBILE_SETTINGS_SEARCH_ITEMS = [
      { id: "iface_wiz", attr: 'id="btn-redo-iface-setup"', ico: "🧭", title: "Redo Interface Setup", sub: "Re-pick layout, depth, theme & household (keeps all data)", kws: "redo reset interface setup wizard onboarding preset start over layout theme" },
      { id: "focus", attr: 'data-more-sub="focus"', ico: "📐", title: "Layouts & Bottom Tabs", sub: `${curPreset.label} • Bottom bar & hide tabs`, kws: "preset focus layout tabs bottom bar reorder hide finance disc golf running health workout everyday essentials all-around fitness mode" },
      { id: "appearance", attr: 'data-more-sub="appearance"', ico: "🎨", title: "Appearance & Themes", sub: `${THEMES.length} themes (Light & Dark), phone layout & text size`, kws: "mobile layout phone formatting clutter roomy dense clean theme color palette dark light obsidian robinhood catppuccin apple vista windows win11 win10 win8 win7 winxp win98 sepia dracula gruvbox tokyo midnight text size font radius corners gap pad gradient wallpaper custom css layout studio save theme" },
      { id: "checkin_notif", attr: 'data-more-sub="checkin_notif"', ico: "🔔", title: "Check-In & Notifications", sub: `Focus Lv ${getFocusLevel()} (${getFocusLevelCfg().label}) • Schedule & iOS alarms`, kws: "focus level interactivity silent calm balanced active high focus cooldown frequency repeat nudge morning lunch evening split custom check-in sleep water steps weight mood reflection medication auto meds notifications push alerts ics iphone calendar alarms quiet hours do not disturb vibrate haptic admin broadcasts security alerts" },
      { id: "account", attr: 'data-more-sub="account"', ico: "🔒", title: "Account, Sync & Security", sub: sAdv ? "Sync, Face ID, 2FA, devices & dev tools" : "Sync, sign-in, Face ID & backup", kws: "sync cloud e2ee encrypted sign in stay signed in keep signed in biometric face id touch id lock timeout backup offline json export recovery key forgotten passkey reset key archive delete account wipe local devices revoke update popup developer mode sample packs sql" },
      { id: "mydata", attr: 'data-m-tab="mydata"', ico: "💽", title: "My Data & Storage", sub: "Breakdown, cache locations, backups & cloud quota", kws: "my data storage indexeddb localstorage cache backups quota space breakdown" },
      { id: "household", attr: 'id="btn-more-joint"', ico: "👥", title: "Household & Shared", sub: "Solo / Local members / Linked online accounts", kws: "household joint shared family partner split linked accounts same server" },
      { id: "more_settings", attr: 'data-more-sub="more_settings"', ico: "⚙", title: "Advanced & More Settings", sub: "All deeper controls, Plaid, Gig presets, Courses & Admin", kws: "advanced more settings developer admin plaid gig spark courses people start fresh" },
      ...(isServerAdmin() ? [{ id: "server_admin", attr: 'data-more-sub="server_admin"', ico: "🛠", title: "Server Updates & Admin", sub: "Update server, branches, restart & relay", kws: "admin server update updater git pull branch beta alpha master cloud zip package restart rollback mail relay mobile access block roles permissions mod" }] : []),
      { id: "shortcuts", attr: 'data-more-sub="shortcuts"', ico: "⚡", title: "iPhone Shortcuts & Apple Health", sub: "Auto-sync Health, Apple Pay, Siri & XML import", kws: "ios iphone shortcuts apple health healthkit export xml apple pay wallet transaction siri action button webhook token automation sleep steps weight workouts shift gig" },
      ...(readPref("feature_cycle_tracker_enabled", "0") === "1" ? [{ id: "cycle_tracker", attr: 'data-more-sub="cycle_tracker"', ico: "🌸", title: "Cycle & Period Tracker", sub: "Period, fertility, symptoms, intimacy, IUD & meds", kws: "period cycle tracker ovulation fertility iud contraception mirena kyleena paragard birth control pill intimacy sex cramps symptoms" }] : []),
      { id: "wrapped", attr: 'data-more-sub="wrapped"', ico: "✨", title: "Year in Review (Wrapped)", sub: "Spotify Wrapped / Replay style summary of your year", kws: "wrapped replay year in review summary stats spotify apple music 2026" },
      { id: "gig_work", attr: 'data-more-sub="gig_work"', ico: "🚗", title: "Gig Work & Presets", sub: `${getMobileGigPlatforms().filter((p) => p.enabled).length} platform(s) • Spark, DoorDash, Instacart…`, kws: "gig spark walmart doordash instacart uber lyft grubhub amazon flex shipt stride mileage pay tips preset sunday daily custom days reminder" },
      { id: "bank_sync", attr: 'data-more-sub="bank_sync"', ico: "🏦", title: "Bank Sync (Free • Plaid)", sub: "Free auto bank sync ($0/mo, no certs) & transfers", kws: "plaid bank sync automatic free trial proxy access token connect bank chase capital one amex credit card pending posted transfer matching teller deprecated" },
      { id: "adv_prefs", attr: 'data-more-sub="adv_prefs"', ico: "🎛", title: "App Behavior & Preferences", sub: "Startup tab, currency, privacy mask & reset", kws: "startup default tab currency privacy mask hide balances auto push auto sync resume fab header nav labels spark reminder reset" },
      { id: "help", attr: 'data-more-sub="help"', ico: "❓", title: "Help & Import Guides", sub: "CSVs, email app passwords, privacy & FAQ", kws: "help guide faq csv import chase bank apple card amex udisc stride garmin email app password gmail icloud yahoo outlook microsoft 365 proton bridge fastmail zoho push closed app privacy offline backup safari" },
      { id: "people", attr: 'data-m-open-sheet="people"', ico: "🏃", title: "People & Teammates", sub: `${tbl("saved_people").length} saved for Disc Golf & Running`, kws: "people teammates friends disc golf running" },
      { id: "courses", attr: 'data-m-open-sheet="courses"', ico: "📍", title: "Disc Golf Courses", sub: `${tbl("disc_golf_courses").length} saved course preset(s)`, kws: "disc golf courses preset holes par rotating jackson park" },
    ];
    window.__llSettingsSearchItems = MOBILE_SETTINGS_SEARCH_ITEMS;

    if (sub === "more_settings") {
      return `${backToSettings}${depthBar}
        <div class="m-card" style="padding:12px 14px">
          <div class="m-card-title"><span>⚙ Advanced &amp; More Settings</span><span class="m-pill neutral">All Tools</span></div>
          <div class="m-muted" style="font-size:12px">Power controls, specialized integrations, and setup tools — always reachable here regardless of Basic/Advanced mode.</div>
        </div>
        <div class="m-menu-group">
          <button type="button" class="m-menu-row" data-more-sub="adv_prefs">
            <span class="m-menu-ico">🎛</span>
            <span class="m-menu-main"><div class="m-menu-title">App Behavior &amp; Preferences</div><div class="m-menu-sub">Startup tab, currency, privacy mask, sync behavior &amp; reset</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-more-sub="gig_work">
            <span class="m-menu-ico">🚗</span>
            <span class="m-menu-main"><div class="m-menu-title">Gig Work &amp; Presets</div><div class="m-menu-sub">${getMobileGigPlatforms().filter((p) => p.enabled).length} platform(s) • Spark, DoorDash, Instacart &amp; schedules</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-more-sub="updates">
            <span class="m-menu-ico">🔄</span>
            <span class="m-menu-main"><div class="m-menu-title">Updates &amp; Version Status</div><div class="m-menu-sub">Running v${esc(PWA_VERSION)} • Check if behind Server or GitHub</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-more-sub="bank_sync">
            <span class="m-menu-ico">🏦</span>
            <span class="m-menu-main"><div class="m-menu-title">Bank Sync (Free • Plaid)</div><div class="m-menu-sub">$0/mo Plaid Trial Plan • Connect banks &amp; cards</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          ${window.LifeLedgerWrapped && window.LifeLedgerWrapped.shouldShowTab({ dev_wrapped_force_enabled: readPref("dev_wrapped_force_enabled", "0"), wrapped_dismissed_year: readPref("wrapped_dismissed_year", "") }) ? `<button type="button" class="m-menu-row" data-more-sub="wrapped">
            <span class="m-menu-ico">✨</span>
            <span class="m-menu-main"><div class="m-menu-title">${window.LifeLedgerWrapped.getActiveYear()} Year Wrapped</div><div class="m-menu-sub">Spotify Wrapped / Apple Music Replay style story</div></span>
            <span class="m-menu-chev">›</span>
          </button>` : ""}
          <div class="m-menu-row" style="cursor:default">
            <span class="m-menu-ico">✨</span>
            <span class="m-menu-main"><div class="m-menu-title">Force-Show Year Wrapped (Dev)</div><div class="m-menu-sub">Preview anytime outside Dec 1 – Jan 15</div></span>
            <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="chk-m-wrapped-force" ${readPref("dev_wrapped_force_enabled", "0") === "1" ? "checked" : ""} /></label>
          </div>
          <div class="m-menu-row" style="cursor:default">
            <span class="m-menu-ico">🔗</span>
            <span class="m-menu-main"><div class="m-menu-title">Quick-Pay / Bank App Links (Exp.)</div><div class="m-menu-sub">Phase 1: deep links (<code>chase://</code>, <code>venmo://</code>, portals) on accounts &amp; bills</div></span>
            <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="chk-m-quick-links" ${readPref("exp_quick_links_enabled", "0") === "1" ? "checked" : ""} /></label>
          </div>
          ${readPref("exp_quick_links_enabled", "0") === "1" ? `<button type="button" class="m-menu-row" data-more-sub="quick_links">
            <span class="m-menu-ico">↗</span>
            <span class="m-menu-main"><div class="m-menu-title">Manage Quick-Pay Links</div><div class="m-menu-sub">Assign app deep links or web URLs to any account or bill</div></span>
            <span class="m-menu-chev">›</span>
          </button>` : ""}
          <div class="m-menu-row" style="cursor:default">
            <span class="m-menu-ico">🛰️</span>
            <span class="m-menu-main"><div class="m-menu-title">Smart Detectors &amp; Automations (Exp.)</div><div class="m-menu-sub">On-device recurring bills, duplicates, fees, credit, meds &amp; budget alerts</div></span>
            <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="chk-m-smart-detectors" ${readPref("exp_smart_detectors_enabled", "0") === "1" ? "checked" : ""} /></label>
          </div>
          ${readPref("exp_smart_detectors_enabled", "0") === "1" ? `<button type="button" class="m-menu-row" data-more-sub="smart_detectors">
            <span class="m-menu-ico">🔎</span>
            <span class="m-menu-main"><div class="m-menu-title">Open Smart Detectors</div><div class="m-menu-sub">Review detected bills, duplicates, fee alerts &amp; life watchers</div></span>
            <span class="m-menu-chev">›</span>
          </button>` : ""}
          <button type="button" class="m-menu-row" data-more-sub="shortcuts">
            <span class="m-menu-ico">⚡</span>
            <span class="m-menu-main"><div class="m-menu-title">iPhone Shortcuts &amp; Apple Health</div><div class="m-menu-sub">Sync Health, Apple Pay, Siri, Shifts &amp; import export.xml</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <div class="m-menu-row" style="cursor:default">
            <span class="m-menu-ico">🌸</span>
            <span class="m-menu-main"><div class="m-menu-title">Cycle &amp; Period Tracker</div><div class="m-menu-sub">Optional (off by default) — IUD, meds, reminders &amp; logs</div></span>
            <label style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="chk-m-cycle-enabled" ${readPref("feature_cycle_tracker_enabled", "0") === "1" ? "checked" : ""} /></label>
          </div>
          ${readPref("feature_cycle_tracker_enabled", "0") === "1" ? `<button type="button" class="m-menu-row" data-more-sub="cycle_tracker">
            <span class="m-menu-ico">🩸</span>
            <span class="m-menu-main"><div class="m-menu-title">Open Cycle Tracker</div><div class="m-menu-sub">Predictions, symptoms, intimacy, IUD &amp; linked meds</div></span>
            <span class="m-menu-chev">›</span>
          </button>` : ""}
          ${isServerAdmin() ? `<button type="button" class="m-menu-row" data-more-sub="server_admin">
            <span class="m-menu-ico">🛠</span>
            <span class="m-menu-main"><div class="m-menu-title">Server Updates &amp; Admin</div><div class="m-menu-sub">Git / Cloud / ZIP updater, restart &amp; live toggles</div></span>
            <span class="m-menu-chev">›</span>
          </button>` : ""}
        </div>
        <div class="m-menu-group">
          <button type="button" class="m-menu-row" id="btn-more-people">
            <span class="m-menu-ico">🏃</span>
            <span class="m-menu-main"><div class="m-menu-title">People &amp; Teammates</div><div class="m-menu-sub">${tbl("saved_people").length} saved for Disc Golf &amp; Running</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" id="btn-more-courses">
            <span class="m-menu-ico">📍</span>
            <span class="m-menu-main"><div class="m-menu-title">Disc Golf Courses</div><div class="m-menu-sub">${tbl("disc_golf_courses").length} saved course preset(s)</div></span>
            <span class="m-menu-chev">›</span>
          </button>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🚀 Setup &amp; Sample Data</span>${Starter && Starter.hasSampleData(state.snapshot) ? `<span class="m-pill amber">Sample Active</span>` : ""}</div>
          <div class="m-muted" style="font-size:12px">Use <strong>Redo Interface Setup</strong> to change look/layout safely, or Start Fresh to create a brand-new starter dataset.</div>
          <div class="m-btn-row" style="flex-wrap:wrap">
            <button type="button" class="m-btn primary sm" id="btn-redo-iface-setup">🧭 Redo Interface Setup</button>
            <button type="button" class="m-btn sm" id="btn-more-wizard">🚀 Start Fresh Data</button>
            <button type="button" class="m-btn sm" id="btn-more-sample">🧪 Load Sample</button>
          </div>
          ${Starter && Starter.hasSampleData(state.snapshot) ? `<button type="button" class="m-btn danger sm" id="btn-more-clear-sample">🗑 Remove Sample Data</button>` : ""}
        </div>`;
    }

    if (sub === "settings") {
      const sq = (state.settingsSearch || "").trim().toLowerCase();
      const sTerms = sq ? sq.split(/\s+/).filter(Boolean) : [];
      const curHh = sFlag("feature_joint_enabled") === "false" ? "Solo (Off)" : (sFlag("household_mode", "local") === "online" ? "Online Linked" : sFlag("household_mode", "local") === "both" ? "Local + Online" : "Local");
      const curTm = (state.themeMode || "dark") === "light" ? "Light" : "Dark";
      const renderSearchRes = () => {
        if (!sq) return "";
        const hits = MOBILE_SETTINGS_SEARCH_ITEMS.filter((it) => {
          const hay = (it.title + " " + it.sub + " " + it.kws).toLowerCase();
          return sTerms.every((t) => hay.includes(t));
        });
        if (!hits.length) return `<div class="m-card"><div class="m-search-empty">No settings matched "${esc(state.settingsSearch.trim())}".</div></div>`;
        return `<div class="m-menu-group">${hits.map((it) => {
          const kwHit = it.kws.split(/\s+/).filter((w) => sTerms.some((t) => w.includes(t))).slice(0, 3);
          return `<button type="button" class="m-menu-row" ${it.attr}>
            <span class="m-menu-ico">${it.ico}</span>
            <span class="m-menu-main">
              <div class="m-menu-title">${esc(it.title)}</div>
              <div class="m-menu-sub">${esc(it.sub)}</div>
              ${kwHit.length ? `<div class="m-search-match">Matches: ${esc(kwHit.join(", "))}</div>` : ""}
            </span>
            <span class="m-menu-chev">›</span>
          </button>`;
        }).join("")}</div>`;
      };
      return `${backToMore}
        <div class="m-card" style="padding:10px 12px;gap:6px">
          <input class="m-input" type="search" id="m-settings-search" placeholder="Search any setting (theme, backup, plaid, gmail…)" value="${esc(state.settingsSearch || "")}" style="min-height:40px" autocomplete="off" />
        </div>
        <div id="m-settings-search-results">${renderSearchRes()}</div>
        <div id="m-settings-default-lists" style="${sq ? "display:none" : ""}">
        <div class="m-card m-card-hero" style="gap:9px">
          <div class="m-card-title">
            <span>✨ Your Setup</span>
            <button type="button" class="m-pill neutral" id="btn-settings-quick-mode" style="border:none;cursor:pointer">${curTm === "Dark" ? "☀ Switch to Light" : "☾ Switch to Dark"}</button>
          </div>
          <div class="m-muted" style="font-size:12px">${esc(curPreset.label)} • ${esc(getMobileThemeLabel(state.theme))} (${curTm}) • ${state.mode[0].toUpperCase() + state.mode.slice(1)} • ${esc(curHh)}</div>
          <button type="button" class="m-btn primary sm" id="btn-redo-iface-setup">🧭 Redo Interface Setup (keeps all data)</button>
        </div>

        <div class="m-an-subhdr" style="margin:6px 4px 4px">Look &amp; Feel</div>
        <div class="m-menu-group">
          <button type="button" class="m-menu-row" data-more-sub="focus">
            <span class="m-menu-ico">📐</span>
            <span class="m-menu-main"><div class="m-menu-title">Layouts &amp; Bottom Tabs</div><div class="m-menu-sub">${esc(curPreset.label)} • Pick tabs &amp; hide sections</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-more-sub="appearance">
            <span class="m-menu-ico">🎨</span>
            <span class="m-menu-main"><div class="m-menu-title">Appearance &amp; Themes</div><div class="m-menu-sub">${esc(getMobileThemeLabel(state.theme))} (${curTm}) • ${THEMES.length} themes &amp; text size</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-more-sub="checkin_notif">
            <span class="m-menu-ico">🔔</span>
            <span class="m-menu-main"><div class="m-menu-title">Check-In &amp; Notifications</div><div class="m-menu-sub">Focus Lv ${getFocusLevel()} (${esc(getFocusLevelCfg().label)}) • Schedule &amp; alarms</div></span>
            <span class="m-menu-chev">›</span>
          </button>
        </div>

        <div class="m-an-subhdr" style="margin:10px 4px 4px">Account, Data &amp; Sharing</div>
        <div class="m-menu-group">
          <button type="button" class="m-menu-row" data-more-sub="account">
            <span class="m-menu-ico">🔒</span>
            <span class="m-menu-main"><div class="m-menu-title">Account, Sync &amp; Security</div><div class="m-menu-sub">Sign-in, Face ID, 2FA, recovery &amp; backup</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" id="btn-open-mydata">
            <span class="m-menu-ico">💽</span>
            <span class="m-menu-main"><div class="m-menu-title">My Data &amp; Storage</div><div class="m-menu-sub">Breakdown, cache locations, backups &amp; quota</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" id="btn-more-joint">
            <span class="m-menu-ico">👥</span>
            <span class="m-menu-main"><div class="m-menu-title">Household &amp; Shared</div><div class="m-menu-sub">${esc(curHh)} • Local members or linked online accounts</div></span>
            <span class="m-menu-chev">›</span>
          </button>
        </div>

        <div class="m-an-subhdr" style="margin:10px 4px 4px">More &amp; Help</div>
        <div class="m-menu-group">
          <button type="button" class="m-menu-row" data-more-sub="regional">
            <span class="m-menu-ico">🌍</span>
            <span class="m-menu-main"><div class="m-menu-title">Region, Units &amp; Setup Studio</div><div class="m-menu-sub">Full guided tour, locale/units &amp; per-section layout/colors</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-more-sub="more_settings">
            <span class="m-menu-ico">⚙</span>
            <span class="m-menu-main"><div class="m-menu-title">Advanced &amp; More Settings</div><div class="m-menu-sub">Behavior, Plaid bank sync, Gig presets, Courses &amp; Admin</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-more-sub="help">
            <span class="m-menu-ico">❓</span>
            <span class="m-menu-main"><div class="m-menu-title">Help &amp; Import Guides</div><div class="m-menu-sub">CSVs, app passwords, push alerts &amp; FAQ</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-more-sub="updates">
            <span class="m-menu-ico">🔄</span>
            <span class="m-menu-main"><div class="m-menu-title">Updates &amp; Version</div><div class="m-menu-sub">v${esc(PWA_VERSION)}${state.updateAvailable ? " • Update available!" : " • Check Server & GitHub"}</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-more-sub="about">
            <span class="m-menu-ico">ℹ</span>
            <span class="m-menu-main"><div class="m-menu-title">About &amp; Full Feature List</div><div class="m-menu-sub">Version, architecture, security &amp; all features</div></span>
            <span class="m-menu-chev">›</span>
          </button>
        </div>
        </div>
        ${(() => {
          const risks = [];
          risks.push(["External Sync Server", `This mobile app loads from & syncs encrypted blobs to ${window.location.host}. Data is AES-256-GCM encrypted, but the server sees metadata (username, IP, timestamps, size).`]);
          if (stay) risks.push(["Keep Me Signed In (90d)", "Your saved key handle lets anyone with this unlocked phone open LifeLedger until you sign out or revoke the device."]);
          if (!hasBioEnabled()) risks.push(["Biometric Lock Off", "Face ID / Touch ID is not required when opening the app."]);
          if (readPref("hide_update_popup", "0") === "1") risks.push(["Update Pop-Up Muted", "You may miss security or bug-fix updates when new versions arrive."]);
          const bakR = getBackupStatus();
          if (bakR.daysAgo === null) risks.push(["No Offline Backup Yet", "Website/browser cache can be wiped if you clear Safari data, lose your phone, or forget your passkey. Export a JSON copy in Account & Security."]);
          else if (bakR.daysAgo >= 30) risks.push([`Offline Backup Older Than ${bakR.daysAgo}d`, "Consider exporting a fresh JSON backup to Files or iCloud Drive."]);
          if (bakR.mobileOnly && !isStandaloneIOS()) risks.push(["Browser Tab Storage Risk", "Running in a browser tab instead of Add to Home Screen lets iOS Safari evict local cached data after 7 days of inactivity."]);
          if (readPref("auto_push_edits", "1") !== "1") risks.push(["Auto-Push Disabled", "Edits stay only on this phone until you manually tap Sync."]);
          if (readPref("notif_quiet_enabled", "0") === "1" && readPref("notif_quiet_bypass_crit", "1") !== "1") risks.push(["Quiet Hours Block Security Alerts", "Critical security alerts will be silenced during quiet hours."]);
          if (readPref("custom_css", "").trim()) risks.push(["Custom CSS Active", "Custom styles can accidentally hide buttons or break layout on phone."]);
          if (state.devUnlocked) risks.push(["Developer Mode Unlocked", "Raw table inspector and experimental tools can modify/break data if misused."]);
          return `<details class="m-card m-details-card m-risk-card">
            <summary><span>⚠ Active Risks (${risks.length})</span><span class="m-pill red">Review ▾</span></summary>
            <div class="m-details-body" style="font-size:12px;line-height:1.4">
              ${risks.map(([t, d]) => `<div><strong style="color:#fca5a5">${esc(t)}:</strong> <span class="m-sec">${esc(d)}</span></div>`).join("")}
            </div>
          </details>`;
        })()}
        <div class="m-muted" style="text-align:center;font-size:11.5px;margin-top:4px">LifeLedger Mobile <strong>v${PWA_VERSION}</strong></div>`;
    }

    if (sub === "focus") {
      return `${backToSettings}${depthBar}
        <div class="m-card">
          <div class="m-card-title"><span>🧭 Bottom Bar (1–8 Tabs) &amp; Hidden Tabs</span></div>
          <div class="m-row-sub">Active (${getActiveNavTabs(state.focus).length}/8): <strong>${esc(navLabels)}</strong></div>
          <div class="m-btn-row">
            <button type="button" class="m-btn primary sm" id="btn-more-nav-edit">Customize Bottom Bar</button>
            <button type="button" class="m-btn sm" id="btn-more-dis-tabs">Show / Hide Tabs (${getDisabledTabs().size} off)</button>
          </div>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>💪 Workouts &amp; Running Layout</span></div>
          <div class="m-row-sub">Choose whether Workouts &amp; Running share one hub, sit separately, or show just one.</div>
          <div class="m-seg-row">
            ${[["combined", "Combined"], ["separate", "Separate"], ["workouts_only", "Workouts"], ["running_only", "Running"]].map(([v, lbl]) => `<button type="button" class="${getFitnessMode() === v ? "active" : ""}" data-fit-mode="${v}">${lbl}</button>`).join("")}
          </div>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🎯 Layouts</span></div>
          <div class="m-row-sub">Choose how your app is arranged. Changes apply quietly right away.</div>
          ${renderFocusPresetGroups(state.focus, "data-more-focus", true)}
          ${sAdv ? `
            <div class="m-field" style="margin-top:8px"><label>Global Data Depth</label>
              <div class="m-mode-bar">
                ${MODE_LIST.map((m) => `<button type="button" class="${state.mode === m ? "active" : ""}" data-more-mode="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join("")}
              </div>
            </div>
          ` : ""}
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🚀 Setup &amp; Sample Data</span>${Starter && Starter.hasSampleData(state.snapshot) ? `<span class="m-pill amber">Sample Active</span>` : ""}</div>
          <div class="m-btn-row">
            <button type="button" class="m-btn sm" id="btn-more-wizard">🚀 Start Fresh</button>
            <button type="button" class="m-btn sm" id="btn-more-sample">🧪 Load Sample</button>
          </div>
          ${Starter && Starter.hasSampleData(state.snapshot) ? `<button type="button" class="m-btn danger sm" id="btn-more-clear-sample">🗑 Remove Sample Data</button>` : ""}
        </div>`;
    }

    if (sub === "data") {
      return `${backToMore}
        <div class="m-menu-group">
          <button type="button" class="m-menu-row" id="btn-open-mydata">
            <span class="m-menu-ico">💽</span>
            <span class="m-menu-main"><div class="m-menu-title">My Data &amp; Storage</div><div class="m-menu-sub">Breakdown, cache locations, backups &amp; cloud quota</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          ${!isTabDisabled("data") ? `<button type="button" class="m-menu-row" id="btn-open-all-data">
            <span class="m-menu-ico">🗂</span>
            <span class="m-menu-main"><div class="m-menu-title">All Categories</div><div class="m-menu-sub">Browse accounts, school, vehicles, work &amp; more</div></span>
            <span class="m-menu-chev">›</span>
          </button>` : ""}
          ${!isTabDisabled("analytics") ? `<button type="button" class="m-menu-row" id="btn-open-analytics">
            <span class="m-menu-ico">📊</span>
            <span class="m-menu-main"><div class="m-menu-title">Analytics &amp; Trends</div><div class="m-menu-sub">Cash flow, spending, running &amp; storage usage</div></span>
            <span class="m-menu-chev">›</span>
          </button>` : ""}
          ${isDevEverythingTabEnabled() && !isTabDisabled("everything") ? `<button type="button" class="m-menu-row" data-m-tab="everything">
            <span class="m-menu-ico">∞</span>
            <span class="m-menu-main"><div class="m-menu-title">Everything (Full Page)</div><div class="m-menu-sub">Scroll top-to-bottom through every saved record</div></span>
            <span class="m-menu-chev">›</span>
          </button>` : ""}
          ${!isTabDisabled("divisions") ? `<button type="button" class="m-menu-row" data-m-tab="divisions">
            <span class="m-menu-ico">⊞</span>
            <span class="m-menu-main"><div class="m-menu-title">Home Grid</div><div class="m-menu-sub">Browse all life areas in one clean grid</div></span>
            <span class="m-menu-chev">›</span>
          </button>` : ""}
        </div>
        ${state.focus === "essentials" ? `
        <div class="m-card" style="padding:10px 12px">
          <div class="m-row-sub">Your main synced data (accounts, bills, notes, reminders) stays easy to reach without extra prompts. <strong>Vault &amp; Passwords</strong> below are optional and use a separate passphrase only if you open them.</div>
        </div>` : ""}
        <div class="m-menu-group">
          <button type="button" class="m-menu-row" data-open-vault="password">
            <span class="m-menu-ico">🔑</span>
            <span class="m-menu-main"><div class="m-menu-title">Passwords <span class="m-pill neutral" style="font-size:9.5px">Optional</span></div><div class="m-menu-sub">Uses a separate Vault passphrase</div></span>
            <span class="m-menu-chev">›</span>
          </button>
          <button type="button" class="m-menu-row" data-open-vault="safe">
            <span class="m-menu-ico">🗄</span>
            <span class="m-menu-main"><div class="m-menu-title">Safe &amp; Vault <span class="m-pill neutral" style="font-size:9.5px">Optional</span></div><div class="m-menu-sub">Private IDs, warranties &amp; secure notes</div></span>
            <span class="m-menu-chev">›</span>
          </button>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>⇪ Import Files</span></div>
          <div class="m-row-sub">Parsed privately on your phone — never uploaded in plaintext.</div>
          <div class="m-grid-2">
            <button type="button" class="m-btn sm" data-open-imp="bank">🏦 Bank / BHFCU</button>
            <button type="button" class="m-btn sm" data-open-imp="udisc">🥏 UDisc CSV</button>
            <button type="button" class="m-btn sm" data-open-imp="stride">🚗 Stride / Spark</button>
            <button type="button" class="m-btn sm" data-open-imp="gps">🏃 GPX / TCX</button>
          </div>
          <button type="button" class="m-btn sm" data-open-imp="json">📦 Restore / Merge JSON Backup</button>
        </div>`;
    }

    if (sub === "notes") {
      return `${backToMore}
        <div class="m-card">
          <div class="m-card-title"><span>✎ Notes</span><button type="button" class="m-btn primary sm" style="min-height:30px;padding:3px 11px;font-size:12px" id="btn-note-add">+ Note</button></div>
          ${notes.length ? notes.map((n) => `<div class="m-row" data-m-note-edit="${esc(n.id)}" style="cursor:pointer"><div class="m-row-main"><div class="m-row-title">${esc(n.title || "Note")}</div><div class="m-row-sub">${esc((n.content || "").slice(0, 75))}</div></div></div>`).join("") : `<div class="m-muted" style="font-size:13px">No notes yet.</div>`}
        </div>`;
    }

    if (sub === "appearance") {
      const mLay = readPref("mobile_layout", "clean");
      const mLayouts = [
        ["clean", "Clean Phone", "Balanced spacing & tap targets (default)"],
        ["roomy", "Roomy / Simple", "Full-width buttons, 1-column cards"],
        ["dense", "Dense / Data", "Tighter rows, fits more on screen"],
        ["desktop_like", "Follow App Layout", "Skip phone reflow (tablets/wide)"],
      ];
      return `${backToSettings}${depthBar}
        <div class="m-card">
          <div class="m-card-title"><span>📱 Mobile Display Layout</span><span class="m-pill blue">Phone Only</span></div>
          <div class="m-row-sub">Controls phone spacing, column count &amp; button wrapping <strong>separately</strong> from your App Layout preset and Desktop.</div>
          <div class="m-mlay-grid">
            ${mLayouts.map(([k, lbl, dsc]) => `
              <button type="button" class="m-focus-card ${mLay === k ? "active" : ""}" data-mobile-layout-opt="${k}">
                <strong>${esc(lbl)}</strong><span>${esc(dsc)}</span>
              </button>
            `).join("")}
          </div>
        </div>
        <div class="m-card">
          <div class="m-card-title" style="flex-wrap:wrap;gap:6px">
            <span>🎨 Theme <span class="m-pill neutral" style="font-size:10px">${THEMES.length} • Light &amp; Dark</span></span>
            <div style="display:flex;gap:6px;align-items:center">
              <div class="m-theme-mode-seg" role="group" aria-label="Theme Light or Dark mode">
                <button type="button" class="${(state.themeMode || "dark") === "light" ? "active" : ""}" data-m-theme-mode="light">☀ Light</button>
                <button type="button" class="${(state.themeMode || "dark") === "dark" ? "active" : ""}" data-m-theme-mode="dark">☾ Dark</button>
              </div>
              ${sAdv ? `<button type="button" class="m-pill neutral" style="border:none;cursor:pointer" id="btn-reset-colors">Reset</button>` : ""}
            </div>
          </div>
          <div class="m-muted" style="font-size:11px;margin-bottom:4px">Every theme has both <strong>☀ Light</strong> and <strong>☾ Dark</strong> — tap the active theme again or its mini ☀/☾ switch.</div>
          <div class="m-theme-grid">
            <div class="m-theme-subhdr">Core &amp; Aesthetic Themes</div>
            ${THEMES.filter((t) => t[5] !== "windows").map(([k, lbl, dkCol, ltCol]) => {
              const isAct = state.theme === k;
              const curM = state.themeMode || "dark";
              const dotCol = curM === "light" ? (ltCol || dkCol) : dkCol;
              return `
              <div role="button" tabindex="0" class="m-theme-chip ${isAct ? "active" : ""}" data-more-theme="${k}">
                <span class="m-theme-chip-main">
                  <span class="m-theme-dot" style="background:${dotCol}"></span>
                  <span class="m-theme-chip-lbl">${esc(lbl)}</span>
                </span>
                <span class="m-chip-modes">
                  <button type="button" class="m-chip-mode-btn ${isAct && curM === "light" ? "active" : ""}" data-more-theme-mode="${k}:light" aria-label="${esc(lbl)} Light">☀</button>
                  <button type="button" class="m-chip-mode-btn ${isAct && curM === "dark" ? "active" : ""}" data-more-theme-mode="${k}:dark" aria-label="${esc(lbl)} Dark">☾</button>
                </span>
              </div>`;
            }).join("")}
            <div class="m-theme-subhdr">Windows Eras (11 • 10 • 8 • 7 • Vista • XP • 98)</div>
            ${THEMES.filter((t) => t[5] === "windows").map(([k, lbl, dkCol, ltCol]) => {
              const isAct = state.theme === k;
              const curM = state.themeMode || "dark";
              const dotCol = curM === "light" ? (ltCol || dkCol) : dkCol;
              return `
              <div role="button" tabindex="0" class="m-theme-chip ${isAct ? "active" : ""}" data-more-theme="${k}">
                <span class="m-theme-chip-main">
                  <span class="m-theme-dot" style="background:${dotCol}"></span>
                  <span class="m-theme-chip-lbl">${esc(lbl)}</span>
                </span>
                <span class="m-chip-modes">
                  <button type="button" class="m-chip-mode-btn ${isAct && curM === "light" ? "active" : ""}" data-more-theme-mode="${k}:light" aria-label="${esc(lbl)} Light">☀</button>
                  <button type="button" class="m-chip-mode-btn ${isAct && curM === "dark" ? "active" : ""}" data-more-theme-mode="${k}:dark" aria-label="${esc(lbl)} Dark">☾</button>
                </span>
              </div>`;
            }).join("")}
          </div>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🧩 App Layout</span></div>
          <div class="m-focus-grid">
            ${APP_LAYOUTS.map(([k, lbl, lbSub]) => `
              <button type="button" class="m-focus-card ${readPref("app_layout", "airy_cards") === k ? "active" : ""}" data-app-layout="${k}">
                <strong>${esc(lbl)}</strong><span>${esc(lbSub)}</span>
              </button>
            `).join("")}
          </div>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>Aa Readability</span></div>
          <div class="m-field"><label>Text Size</label>
            <div class="m-seg-row">
              ${[["90", "Small"], ["100", "Normal"], ["110", "Large"], ["120", "XL"]].map(([v, lbl]) => `<button type="button" class="${readPref("font_scale", "100") === v ? "active" : ""}" data-pref-scale="${v}">${lbl}</button>`).join("")}
            </div>
          </div>
          <div class="m-field"><label>Spacing</label>
            <div class="m-seg-row">
              ${[["cozy", "Roomy"], ["standard", "Normal"], ["compact", "Compact"], ["ultra", "Tight"]].map(([v, lbl]) => `<button type="button" class="${readPref("density", "standard") === v ? "active" : ""}" data-pref-density="${v}">${lbl}</button>`).join("")}
            </div>
          </div>
          <div class="m-muted" style="font-size:11px">Header, FAB &amp; nav-label visibility toggles live in <strong>Advanced Preferences</strong>.</div>
        </div>
        ${sAdv ? `
          <div class="m-card">
            <div class="m-card-title"><span>🎨 Custom 10-Color Palette</span></div>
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
            <div class="m-card-title"><span>🧩 Layout Studio</span></div>
            <div class="m-grid-2">
              <div class="m-field"><label>Card Gap: <strong id="m-lbl-gap">${esc(readPref("card_gap", "16"))}px</strong></label><input type="range" min="4" max="28" step="2" id="m-rng-gap" value="${esc(readPref("card_gap", "16"))}" /></div>
              <div class="m-field"><label>Card Pad: <strong id="m-lbl-pad">${esc(readPref("card_pad", "18"))}px</strong></label><input type="range" min="6" max="28" step="2" id="m-rng-pad" value="${esc(readPref("card_pad", "18"))}" /></div>
            </div>
            <div class="m-field"><label>Corners</label><div class="m-seg-row">${[["6", "Sharp"], ["12", "Soft"], ["16", "Round"], ["24", "Pill"]].map(([v, lbl]) => `<button type="button" class="${readPref("radius", "16") === v ? "active" : ""}" data-pref-radius="${v}">${lbl}</button>`).join("")}</div></div>
            <div class="m-field"><label>Font</label><div class="m-seg-row">${[["system", "Sans"], ["rounded", "Round"], ["serif", "Serif"], ["mono", "Mono"]].map(([v, lbl]) => `<button type="button" class="${readPref("font_family", "system") === v ? "active" : ""}" data-pref-font="${v}">${lbl}</button>`).join("")}</div></div>
            <div class="m-muted" style="font-size:11px">Header, FAB &amp; nav-label visibility toggles live cleanly in <strong>Advanced Preferences</strong> (no duplicates).</div>
            <div class="m-field"><label>Background Gradient / Image URL</label><input class="m-input" id="m-bg-image" value="${esc(readPref("bg_image", ""))}" placeholder="e.g. linear-gradient(#0b1e13, #070a0f)" /></div>
            <div class="m-field"><label>Custom CSS Override</label><textarea class="m-textarea" id="m-custom-css" style="font-family:ui-monospace,monospace;font-size:12px;min-height:66px">${esc(readPref("custom_css", ""))}</textarea></div>
            <div class="m-btn-row">
              <button type="button" class="m-btn primary sm" id="btn-m-save-studio">Save Studio</button>
              <button type="button" class="m-btn sm" id="btn-m-exp-theme">⬇ Export</button>
              <label class="m-btn sm" style="cursor:pointer;margin:0">⬆ Import<input type="file" id="inp-m-imp-theme" accept=".json,application/json" style="display:none" /></label>
            </div>
            <div class="m-btn-row" style="margin-top:4px">
              <input class="m-input" id="m-save-ly-name" placeholder="Save layout preset…" style="min-height:36px;font-size:13px" />
              <button type="button" class="m-btn sm" id="btn-m-save-ly">Save Layout</button>
            </div>
            <div class="m-saved-list">
              ${(readJsonPref("saved_layouts", []) || []).map((l, i) => `<span class="m-saved-chip"><button type="button" style="background:none;border:none;color:var(--text);font-weight:700;cursor:pointer" data-m-load-ly="${i}">🧩 ${esc(l.name)}</button><button type="button" style="background:none;border:none;color:var(--text-muted);cursor:pointer" data-m-del-ly="${i}">×</button></span>`).join("")}
            </div>
          </div>
        ` : ""}`;
    }

    if (sub === "checkin_notif") {
      const sched = getCiSetting("checkin_schedule", "evening");
      const tMorn = getCiSetting("checkin_morning_time", "08:30");
      const tMid = getCiSetting("checkin_midday_time", "12:30");
      const tEve = getCiSetting("checkin_reminder_time", "20:00");
      const fSet = getCiFieldsSet();
      const notifSupported = ("Notification" in window);
      const notifPerm = notifSupported ? Notification.permission : "unsupported";
      const fieldOpts = [
        ["sleep", "Sleep (last night)"], ["water", "Water (oz)"], ["steps", "Steps"],
        ["weight", "Weight"], ["mood", "Mood (1–5)"], ["shift", "Actual Shift Hrs"], ["reflection", "Notes / Reflection"],
      ];
      const fCfgN = getFocusLevelCfg();
      return `${backToSettings}
        <div class="m-card" style="border-color:rgba(245,185,66,0.4)">
          <div class="m-card-title"><span>🎯 Focus Level (Interactivity)</span><span class="m-pill ${fCfgN.level >= 4 ? "amber" : fCfgN.level === 1 ? "neutral" : "green"}">Lv ${fCfgN.level} • ${esc(fCfgN.label)}</span></div>
          <div class="m-row-sub">Controls how often LifeLedger nudges you. Higher levels notify more frequently about unfinished check-ins, meds, and daily tasks.</div>
          <div class="m-focus-lvl-grid">
            ${FOCUS_LEVELS.map((f) => `
              <button type="button" class="m-focus-btn ${f.level === fCfgN.level ? "active" : ""}" data-focus-lvl="${f.level}">
                <span class="ico">${f.icon}</span>
                <span>${esc(f.short)}</span>
                <span class="lvl">Lv ${f.level}</span>
              </button>`).join("")}
          </div>
          <div class="m-muted" style="font-size:11.5px;line-height:1.4">
            ${fCfgN.icon} <strong>${esc(fCfgN.label)}:</strong> ${esc(fCfgN.desc)}
            <br/>Cooldown: <strong>${fCfgN.repeatMins ? `Every ${fCfgN.repeatMins} min` : "Off (Silent)"}</strong>
          </div>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>✓ Daily Check-In Timing</span><span class="m-pill blue">${esc(sched)}</span></div>
          <div class="m-row-sub">Pick when you prefer to check in. If you check in during the afternoon/evening without logging sleep earlier, it clearly asks for <strong>last night's sleep</strong>.</div>
          <form id="m-ci-cfg-form" style="display:flex;flex-direction:column;gap:10px">
            <div class="m-field"><label>Check-In Schedule</label>
              <select class="m-select" name="checkin_schedule">
                <option value="morning" ${sched === "morning" ? "selected" : ""}>Morning (best for sleep + plan)</option>
                <option value="midday" ${sched === "midday" ? "selected" : ""}>Midday / Lunch</option>
                <option value="evening" ${sched === "evening" ? "selected" : ""}>Evening (sleep = night before)</option>
                <option value="split" ${sched === "split" ? "selected" : ""}>Split (Morning + Evening)</option>
                <option value="custom" ${sched === "custom" ? "selected" : ""}>Custom Time</option>
              </select>
            </div>
            <div class="m-grid-3">
              <div class="m-field"><label>Morning</label><input class="m-input" type="time" name="checkin_morning_time" value="${esc(tMorn)}" /></div>
              <div class="m-field"><label>Lunch</label><input class="m-input" type="time" name="checkin_midday_time" value="${esc(tMid)}" /></div>
              <div class="m-field"><label>Evening</label><input class="m-input" type="time" name="checkin_reminder_time" value="${esc(tEve)}" /></div>
            </div>
            <div class="m-field"><label>Fields Shown in Check-In</label>
              <div class="m-check-grid">
                ${fieldOpts.map(([k, lbl]) => `<label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check ci-fld-cb" value="${k}" ${fSet.has(k) ? "checked" : ""} /><span>${esc(lbl)}</span></label>`).join("")}
              </div>
            </div>
            <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="checkin_auto_meds" ${readPref("checkin_auto_meds", "1") === "1" ? "checked" : ""} /><span>Auto-create Medication Check-Ins (even if it's the only item at that time)</span></label>
            <div class="m-field"><label>Custom Check-In Questions (comma or newline separated)</label>
              <input class="m-input" name="checkin_custom_items" id="inp-ci-custom" value="${esc(readPref("checkin_custom_items", ""))}" placeholder="e.g. Took creatine?, Stretched today?, Highlight?" />
            </div>
            <button type="submit" class="m-btn primary sm">Save Check-In Settings</button>
          </form>
        </div>
        <div class="m-card" style="border-left:4px solid var(--blue)">
          <div class="m-card-title"><span>🔔 Mobile &amp; iOS Notifications</span><span class="m-pill ${notifPerm === "granted" ? "green" : notifPerm === "denied" ? "red" : "amber"}">${esc(notifPerm)}</span></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;font-size:11px">
            <span class="m-pill ${isStandaloneIOS() ? "green" : "neutral"}">Home Screen: ${isStandaloneIOS() ? "Yes ✓" : "Browser Tab"}</span>
            <span class="m-pill ${state.swReg ? "green" : "neutral"}">SW: ${state.swReg ? "Ready ✓" : "Loading"}</span>
            <span class="m-pill ${readPref("notif_enabled", "1") === "1" ? "green" : "neutral"}">Alerts: ${readPref("notif_enabled", "1") === "1" ? "ON (Default)" : "OFF"}</span>
          </div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="notif_enabled" ${readPref("notif_enabled", "1") === "1" ? "checked" : ""} /><span><strong>Enable Mobile Notifications</strong> (Inbox, haptics &amp; reminders — ON by default)</span></label>
          <div class="m-row-sub">Browser push works in iOS 16.4+ Home Screen PWAs while active/open. For <strong>guaranteed Lock Screen &amp; Apple Watch alerts</strong> even when the app is completely closed (Apple freezes background JS timers), tap <strong>Export iPhone Alarms (.ics)</strong> below!</div>
          <div class="m-btn-row" style="flex-wrap:wrap">
            <button type="button" class="m-btn primary sm" id="btn-m-notif-enable">${notifPerm === "granted" ? "iOS Permission Granted ✓" : "🔔 Allow iOS Notifications"}</button>
            <button type="button" class="m-btn sm" id="btn-m-notif-inbox">📬 Inbox (${getUnreadNotifCount()})</button>
            <button type="button" class="m-btn sm" id="btn-m-notif-test">🔔 Test Alert</button>
          </div>
          <div class="m-grid-2">
            <div class="m-field"><label>Delivery Style</label>
              <select class="m-select" id="sel-notif-delivery">
                <option value="both" ${readPref("notif_delivery", "both") === "both" ? "selected" : ""}>Banner + Push</option>
                <option value="banner" ${readPref("notif_delivery", "both") === "banner" ? "selected" : ""}>In-App Banner Only</option>
                <option value="push" ${readPref("notif_delivery", "both") === "push" ? "selected" : ""}>Device Push Only</option>
                <option value="silent" ${readPref("notif_delivery", "both") === "silent" ? "selected" : ""}>Silent (Log Only)</option>
              </select>
            </div>
            <div class="m-field"><label>Haptic Pattern</label>
              <select class="m-select" id="sel-notif-vibrate">
                <option value="short" ${readPref("notif_vibrate_pattern", "short") === "short" ? "selected" : ""}>Short Tap</option>
                <option value="double" ${readPref("notif_vibrate_pattern", "short") === "double" ? "selected" : ""}>Double Buzz</option>
                <option value="pulse" ${readPref("notif_vibrate_pattern", "short") === "pulse" ? "selected" : ""}>Strong Pulse</option>
                <option value="off" ${readPref("notif_vibrate_pattern", "short") === "off" ? "selected" : ""}>Off</option>
              </select>
            </div>
          </div>
          <div class="m-grid-2">
            <div class="m-field"><label>Admin Alert Priority</label>
              <select class="m-select" id="sel-notif-min-sev">
                <option value="info" ${readPref("notif_min_sev", "info") === "info" ? "selected" : ""}>All (Info+)</option>
                <option value="warn" ${readPref("notif_min_sev", "info") === "warn" ? "selected" : ""}>Warnings+</option>
                <option value="security" ${readPref("notif_min_sev", "info") === "security" ? "selected" : ""}>Security+</option>
                <option value="critical" ${readPref("notif_min_sev", "info") === "critical" ? "selected" : ""}>Critical Only</option>
              </select>
            </div>
            <div class="m-field"><label>Bills Lead Notice</label>
              <select class="m-select" id="sel-notif-bills-lead">
                ${[["0", "Same Day"], ["1", "1 Day Before"], ["3", "3 Days Before"], ["7", "7 Days Before"]].map(([v, l]) => `<option value="${v}" ${readPref("notif_bills_lead_days", "1") === v ? "selected" : ""}>${l}</option>`).join("")}
              </select>
            </div>
          </div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="notif_digest_mode" ${readPref("notif_digest_mode", "0") === "1" ? "checked" : ""} /><span>Daily Digest Mode (bundle non-urgent alerts into 1 summary)</span></label>
          <div class="m-field"><label>Alert Categories</label>
            <div class="m-check-grid">
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_gig" ${readPref("notif_gig", "1") === "1" ? "checked" : ""} /><span>Gig Platforms</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_checkin" ${readPref("notif_checkin", "1") === "1" ? "checked" : ""} /><span>Check-In</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_meds" ${readPref("notif_meds", "1") === "1" ? "checked" : ""} /><span>Medications</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_routines" ${readPref("notif_routines", "1") === "1" ? "checked" : ""} /><span>Routines</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_workouts" ${readPref("notif_workouts", "0") === "1" ? "checked" : ""} /><span>Workouts</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_shopping" ${readPref("notif_shopping", "0") === "1" ? "checked" : ""} /><span>Shopping List</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_bills" ${readPref("notif_bills", "1") === "1" ? "checked" : ""} /><span>Bills Due</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_school" ${readPref("notif_school", "1") === "1" ? "checked" : ""} /><span>Assignments</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_reminders" ${readPref("notif_reminders", "1") === "1" ? "checked" : ""} /><span>Reminders</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_security" ${readPref("notif_security", "1") === "1" ? "checked" : ""} /><span>Security Alerts</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_admin" ${readPref("notif_admin", "1") === "1" ? "checked" : ""} /><span>Admin Broadcasts</span></label>
              <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_updates" ${readPref("notif_updates", "1") === "1" ? "checked" : ""} /><span>App Updates</span></label>
            </div>
          </div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="notif_quiet_enabled" ${readPref("notif_quiet_enabled", "0") === "1" ? "checked" : ""} /><span>Enable Quiet Hours (Do Not Disturb)</span></label>
          <div class="m-grid-2">
            <div class="m-field"><label for="inp-notif-qstart">Quiet Start</label><input class="m-input" type="time" id="inp-notif-qstart" value="${esc(readPref("notif_quiet_start", "22:00"))}" /></div>
            <div class="m-field"><label for="inp-notif-qend">Quiet End</label><input class="m-input" type="time" id="inp-notif-qend" value="${esc(readPref("notif_quiet_end", "07:30"))}" /></div>
          </div>
          <div class="m-check-grid">
            <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_quiet_bypass_crit" ${readPref("notif_quiet_bypass_crit", "1") === "1" ? "checked" : ""} /><span>Bypass for Security</span></label>
            <label class="m-toggle-row" style="padding:6px 4px"><input type="checkbox" class="m-row-check" data-pref-tog="notif_quiet_bypass_meds" ${readPref("notif_quiet_bypass_meds", "1") === "1" ? "checked" : ""} /><span>Bypass for Meds</span></label>
          </div>
          <button type="button" class="m-btn sm" id="btn-m-export-ics" style="width:100%">📅 Export iPhone Alarms (.ics — Check-In, Meds &amp; Gig Days)</button>
          <button type="button" class="m-btn sm" id="btn-m-notif-reset" style="width:100%">↺ Reset Notification Defaults</button>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🌙 Closed-App iOS Push (VAPID Web Push)</span><span class="m-pill ${state.webPushSubscribed ? "green" : (state.webPushStatus && state.webPushStatus.ready) ? "blue" : "amber"}">${state.webPushSubscribed ? "LIVE" : (state.webPushStatus && state.webPushStatus.ready) ? "Ready" : (state.webPushStatus && !state.webPushStatus.installed) ? "Server Setup" : "Check"}</span></div>
          <div class="m-row-sub">${
            state.webPushSubscribed
              ? "This device is subscribed to zero-knowledge <strong>W3C Web Push (APNs/FCM)</strong> — server alerts wake your iPhone Lock Screen even when LifeLedger is completely closed!"
              : (state.webPushStatus && state.webPushStatus.ready)
              ? "Your server has <code>pywebpush</code> ready! Tap <strong>Enable Closed-App Push</strong> below to receive real alerts even when closed (iPhone requires <em>Share → Add to Home Screen</em>, iOS 16.4+)."
              : (state.webPushStatus && !state.webPushStatus.installed)
              ? "Optional library <code>pywebpush</code> is not installed on your sync server yet. Run <code>./install-server.sh</code> or <code>install-server.bat</code> on the server and restart — or use <strong>iPhone Alarms (.ics)</strong> right now."
              : "Tap <strong>Enable Closed-App Push</strong> to link this Home Screen PWA to your sync server's zero-knowledge Web Push (powered by <code>pywebpush</code>)."
          }</div>
          <div class="m-btn-row" style="flex-wrap:wrap">
            ${!state.webPushSubscribed
              ? `<button type="button" class="m-btn primary sm" id="btn-m-webpush-enable">🚀 Enable Closed-App Push</button>`
              : `<button type="button" class="m-btn sm" id="btn-m-webpush-test">🔔 Send Real Test Push</button>
                 <button type="button" class="m-btn sm" id="btn-m-webpush-disable">Disable</button>`}
            <button type="button" class="m-btn sm" id="btn-m-webpush-check">↻ Check Server</button>
          </div>
          <div class="m-field"><label>Closed-App Alert Strategy</label>
            <select class="m-select" id="sel-notif-bg-mode">
              <option value="webpush" ${readPref("notif_bg_mode", "webpush") === "webpush" ? "selected" : ""}>Closed-App Web Push (VAPID via Server pywebpush)</option>
              <option value="ics" ${readPref("notif_bg_mode", "webpush") === "ics" ? "selected" : ""}>iPhone Calendar Alarms (.ics — 100% offline &amp; private)</option>
              <option value="resume" ${readPref("notif_bg_mode", "webpush") === "resume" ? "selected" : ""}>On Open &amp; Resume only (Zero push servers)</option>
            </select>
          </div>
          <div style="border:1px solid rgba(245,158,11,0.55);background:rgba(245,158,11,0.08);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:6px">
            <label class="m-toggle-row" style="padding:0"><input type="checkbox" class="m-row-check" id="chk-m-push-locked-bcast" ${readPref("push_locked_broadcast_enabled", "0") === "1" ? "checked" : ""} /><strong>Broadcast scheduled reminders when locked/closed</strong></label>
            <div class="m-row-sub" style="color:var(--amber)"><strong>⚠ Privacy warning:</strong> When ON, your reminder clock times, days, and chosen labels <strong>(nothing else — zero balances, transactions, notes, or keys)</strong> are stored <strong>unencrypted</strong> on your sync server so it can wake your iPhone even after swiping up to close the app.</div>
            ${readPref("push_locked_broadcast_enabled", "0") === "1" ? `
              <div class="m-field"><label>What gets sent unencrypted</label>
                <select class="m-select" id="sel-m-push-bcast-titles">
                  <option value="0" ${readPref("push_locked_broadcast_titles", "0") === "0" ? "selected" : ""}>Generic labels only (Recommended — e.g. "Medication Reminder")</option>
                  <option value="1" ${readPref("push_locked_broadcast_titles", "0") === "1" ? "selected" : ""}>Include reminder titles (e.g. Med/Gig names — leaves encryption!)</option>
                </select>
              </div>
              <div class="m-btn-row" style="flex-wrap:wrap">
                <button type="button" class="m-btn primary sm" id="btn-m-push-sched-sync">↻ Sync Schedule to Server</button>
                <button type="button" class="m-btn sm" id="btn-m-push-sched-clear">Clear from Server</button>
              </div>
            ` : ""}
          </div>
          <button type="button" class="m-btn sm" data-more-sub="help">❓ Read Full Push &amp; Privacy Guide</button>
        </div>
        ${(state.auth && state.auth.role === "admin") ? (() => {
          const sd = state.serverDeps;
          const items = (sd && Array.isArray(sd.items)) ? sd.items : [];
          const miss = items.filter((it) => !it.installed && it.can_install);
          return `<div class="m-card">
            <div class="m-card-title"><span>🛠 Server Dependencies (Admin)</span><span class="m-pill ${!sd ? "blue" : miss.length ? "amber" : "green"}">${!sd ? "Tap Check" : miss.length ? `${miss.length} Missing` : "All Ready"}</span></div>
            <div class="m-row-sub">Check or install Python packages (<code>pip</code>, <code>git</code>, <code>pywebpush</code>) on your sync server right from your phone.</div>
            ${items.length ? `<div style="display:flex;flex-direction:column;gap:6px;margin-top:4px">${items.map((it) => `<div class="m-row" style="padding:6px 0"><div class="m-row-main"><div class="m-row-title" style="font-size:13px">${esc(it.label)}</div><div class="m-row-sub">${esc((it.version ? it.version + " • " : "") + (it.detail || ""))}</div></div>${it.installed ? `<span class="m-pill green">OK</span>` : (it.can_install ? `<button type="button" class="m-btn primary sm" data-m-srv-dep-install="${esc(it.id)}">Install</button>` : `<span class="m-pill amber">Manual</span>`)}</div>`).join("")}</div>` : ""}
            <div class="m-btn-row" style="flex-wrap:wrap;margin-top:6px">
              <button type="button" class="m-btn sm" id="btn-m-srv-deps-check">↻ Check Server Deps</button>
              ${miss.length ? `<button type="button" class="m-btn primary sm" id="btn-m-srv-deps-install-all">⬇ Install Missing</button>` : ""}
            </div>
          </div>`;
        })() : ""}
        <div class="m-card">
          <div class="m-card-title"><span>📣 Server Alerts &amp; Broadcasts</span><button type="button" class="m-pill blue" style="border:none;cursor:pointer" id="btn-m-srv-notifs-refresh">↻ Check Now</button></div>
          ${(state.srvNotifications || []).length
            ? state.srvNotifications.slice(0, 5).map((n) => `<div class="m-row" style="flex-direction:column;align-items:flex-start;gap:3px">
                <div style="display:flex;justify-content:space-between;width:100%;gap:6px;align-items:center"><strong style="font-size:13px">${esc(n.title)}</strong><span class="m-pill ${(n.severity === "critical" || n.severity === "security") ? "red" : n.severity === "warn" ? "amber" : "blue"}">${esc(n.severity || "info")}</span></div>
                <div class="m-row-sub">${esc(n.message)}</div>
              </div>`).join("")
            : `<div class="m-muted" style="font-size:12px">No active server notifications.</div>`}
        </div>`;
    }

    if (sub === "gig_work") {
      const plats = getMobileGigPlatforms();
      const activePreset = (tbl("settings").find((r) => r.key === "gig_active_preset") || {}).value || "spark_only";
      const packs = [
        ["spark_only", "⚡ Spark Only"],
        ["food_delivery", "🍔 Food"],
        ["grocery_delivery", "🛒 Grocery"],
        ["rideshare", "🚘 Rides"],
        ["multi_app", "🚀 Multi-App"],
        ["none", "Off"],
      ];
      return `${backToSettings}
        <div class="m-card">
          <div class="m-card-title"><span>🚗 Gig Platforms &amp; Presets</span><span class="m-pill green">${plats.filter((p) => p.enabled).length} on</span></div>
          <div class="m-row-sub">Spark is now a preset alongside DoorDash, Instacart, Uber, Lyft, Grubhub, Amazon Flex, Shipt, Stride &amp; custom platforms. Pick one or multiple — schedules sync to Desktop &amp; Phone Alarms.</div>
          <div class="m-chip-row" style="margin-top:4px">
            ${packs.map(([id, lbl]) => `<button type="button" class="m-chip ${activePreset === id ? "active" : ""}" data-m-gig-preset="${id}">${lbl}</button>`).join("")}
          </div>
        </div>
        ${plats.map((p, idx) => {
          const cDays = new Set((p.custom_days || []).map(Number));
          return `
          <div class="m-card" style="gap:8px;border-left:4px solid ${p.enabled ? esc(p.color || "var(--green)") : "var(--border-subtle)"}">
            <label class="m-toggle-row" style="padding:2px 0"><input type="checkbox" class="m-row-check" data-m-gig-idx="${idx}" data-m-gig-tog="enabled" ${p.enabled ? "checked" : ""} /><strong style="font-size:14px">${esc(p.emoji || "🚗")} ${esc(p.name)}</strong></label>
            ${p.enabled ? `
            <div class="m-grid-2">
              <div class="m-field"><label>Log Cadence</label>
                <select class="m-select" data-m-gig-idx="${idx}" data-m-gig-sel="schedule">
                  <option value="daily" ${p.schedule === "daily" ? "selected" : ""}>Every Day</option>
                  <option value="weekly" ${p.schedule === "weekly" ? "selected" : ""}>Weekly</option>
                  <option value="custom_days" ${p.schedule === "custom_days" ? "selected" : ""}>Custom Days</option>
                  <option value="off" ${p.schedule === "off" ? "selected" : ""}>Manual Only</option>
                </select>
              </div>
              <div class="m-field"><label>Reminder Time</label><input class="m-input" type="time" data-m-gig-idx="${idx}" data-m-gig-sel="reminder_time" value="${esc(p.reminder_time || "19:00")}" /></div>
            </div>
            ${p.schedule === "weekly" ? `<div class="m-field"><label>Day of Week</label><select class="m-select" data-m-gig-idx="${idx}" data-m-gig-sel="weekly_day">${GIG_DAY_LABELS.map((dl, di) => `<option value="${di}" ${Number(p.weekly_day || 0) === di ? "selected" : ""}>Every ${dl}</option>`).join("")}</select></div>` : ""}
            ${p.schedule === "custom_days" ? `<div class="m-chip-row">${GIG_DAY_LABELS.map((dl, di) => `<button type="button" class="m-chip ${cDays.has(di) ? "active" : ""}" data-m-gig-cday="${idx}|${di}">${dl}</button>`).join("")}</div>` : ""}
            <button type="button" class="m-btn primary sm" data-open-gig-log="${esc(p.id)}">+ Log ${esc(p.name)}</button>` : ""}
          </div>`;
        }).join("")}
        <div class="m-card">
          <div class="m-card-title"><span>＋ Add Custom Platform</span></div>
          <form id="m-gig-add-custom" style="display:flex;flex-direction:column;gap:8px">
            <div class="m-grid-2"><input class="m-input" name="emoji" value="🚚" placeholder="Emoji" /><input class="m-input" name="name" required placeholder="e.g. Roadie" /></div>
            <div class="m-grid-2"><select class="m-select" name="schedule"><option value="daily">Every Day</option><option value="weekly" selected>Every Sunday</option><option value="custom_days">Custom Days</option></select><input class="m-input" type="time" name="reminder_time" value="19:00" /></div>
            <button type="submit" class="m-btn primary sm">Add Custom Platform</button>
          </form>
        </div>`;
    }

    if (sub === "bank_sync") {
      const pCfg = getMobilePlaidCfg();
      const hasOwnKeys = Boolean(pCfg.client_id && pCfg.secret);
      const plEnrs = getMobilePlaidEnrs();
      const enrs = getMobileTellerEnrs();
      const localAccs = tbl("accounts");
      const bsAdv = readPref("bank_sync_adv", "0") === "1";
      const plInfo = state.plaidProxyInfo;
      if (plInfo === undefined) {
        state.plaidProxyInfo = null;
        fetchMobilePlaidProxyConfig().then((info) => { state.plaidProxyInfo = info; if (state.moreSub === "bank_sync") safeBgRender(); });
      }
      const pInfo = state.tellerProxyInfo;
      if (pInfo === undefined) {
        state.tellerProxyInfo = null;
        fetchMobileTellerProxyConfig().then((info) => { state.tellerProxyInfo = info; if (state.moreSub === "bank_sync") safeBgRender(); });
      }
      const canShared = Boolean(plInfo && plInfo.can_use_shared);
      const allowUserKeys = !plInfo || plInfo.allow_user_keys !== false;
      const plaidActive = (hasOwnKeys && allowUserKeys) || canShared;
      const badgeCls = hasOwnKeys && allowUserKeys ? "green" : (canShared ? "blue" : "amber");
      const badgeTxt = hasOwnKeys && allowUserKeys ? "My Own Keys ✓" : (canShared ? "Shared Host Key ✓" : (plInfo ? "Keys Needed" : "Checking…"));
      const proxyReady = Boolean(pInfo && pInfo.enabled);
      return `${backToSettings}
        <div class="m-card" style="padding:12px 14px;flex-direction:row;align-items:center;justify-content:space-between">
          <div>
            <div style="font-size:13.5px;font-weight:700">Bank Sync View</div>
            <div class="m-muted" style="font-size:11.5px">${bsAdv ? "Showing keys, tokens &amp; manual controls" : "Simple list — paste your free key &amp; add banks"}</div>
          </div>
          <div class="m-depth-toggle">
            <button type="button" class="${!bsAdv ? "active" : ""}" data-bs-depth="basic">Basic</button>
            <button type="button" class="${bsAdv ? "active" : ""}" data-bs-depth="advanced">Advanced</button>
          </div>
        </div>
        <div class="m-card" style="padding:12px 14px">
          <div class="m-card-title"><span>🧪 Auto-Recognize Loan Payments</span><span class="m-pill amber">Experimental</span></div>
          <div class="m-row-sub">When OFF (default), nothing is auto-retagged. When ON, synced outflows matching a loan's <strong>Monthly Payment</strong> (e.g. $260 car loan) are tagged as a Loan Payment without altering synced loan balances.</div>
          <div class="m-btn-row">
            <button type="button" class="m-btn ${readPref("exp_auto_loan_payment_enabled", "0") === "1" ? "primary" : ""} sm" id="btn-m-exp-loan-toggle">${readPref("exp_auto_loan_payment_enabled", "0") === "1" ? "Auto Loan Payments: ON" : "Auto Loan Payments: OFF"}</button>
            <button type="button" class="m-btn sm" id="btn-m-exp-loan-scan">⚡ Scan Now</button>
          </div>
        </div>
        <div class="m-card" style="border-left:4px solid var(--green)">
          <div class="m-card-title"><span>🏦 Free Bank Sync (Plaid)</span><span class="m-pill ${badgeCls}">${badgeTxt}</span></div>
          <div class="m-row-sub">
            ${hasOwnKeys && allowUserKeys
              ? `Using <strong>YOUR OWN free Plaid keys</strong> (<code>${esc(pCfg.env)}</code>, 10 free live banks, <strong>0 host quota used</strong>). Relayed statelessly through server RAM — never stored or logged on the server.`
              : canShared
                ? `Approved by server admin to use the host's shared 10-bank Plaid key (<code>${esc(plInfo.env || "production")}</code>).`
                : `Each person gets <strong>10 free live US/Canada banks ($0/mo, no credit card, no cert files)</strong> — <strong>6 friends = 60 free banks!</strong> Paste your own free Plaid keys below.`}
          </div>
          ${plInfo && !allowUserKeys && hasOwnKeys ? `<div class="m-banner warn" style="font-size:11.5px">Per-user Plaid key relay is disabled by your server admin.</div>` : ""}
          ${plInfo && !hasOwnKeys && !canShared && plInfo.reason ? `<div class="m-banner warn" style="font-size:11.5px">${esc(plInfo.reason)}</div>` : ""}
          <div class="m-btn-row" style="margin-top:6px;flex-wrap:wrap">
            <button type="button" class="m-btn primary sm" id="btn-m-plaid-connect" ${plaidActive ? "" : "disabled"}>＋ Add a Bank</button>
            <button type="button" class="m-btn sm" id="btn-m-plaid-sync" ${plEnrs.length ? "" : "disabled"}>↻ Sync Now</button>
            <button type="button" class="m-btn sm" id="btn-m-plaid-refresh">↻ Check Server</button>
          </div>
          ${bsAdv ? `
            <div class="m-btn-row" style="margin-top:4px;flex-wrap:wrap">
              <button type="button" class="m-btn sm" id="btn-m-plaid-paste" ${plaidActive ? "" : "disabled"}>Paste Token</button>
              <button type="button" class="m-btn sm" id="btn-m-match-transfers">⇄ Match Transfers</button>
            </div>` : ""}
        </div>
        <details class="m-card" ${!hasOwnKeys && !canShared ? "open" : (bsAdv ? "open" : "")}>
          <summary style="cursor:pointer;font-weight:700;font-size:13px;list-style:none">🔑 Your Free Plaid Keys (Local Only — Never Stored on Server)</summary>
          <form id="m-plaid-keys-form" style="display:flex;flex-direction:column;gap:8px;margin-top:10px">
            <div class="m-muted" style="font-size:11.5px">Saved strictly in this phone's <code>localStorage</code>. Browser security (CORS) requires routing via <code>/api/plaid-proxy/*</code> in server RAM — zero storage, zero logging, 0 host quota used.</div>
            <div><label class="m-label">Plaid Client ID</label><input class="m-input" name="client_id" value="${esc(pCfg.client_id)}" placeholder="Paste client_id from Plaid Dashboard" autocomplete="off" /></div>
            <div><label class="m-label">Plaid Secret ${pCfg.secret ? "(saved — leave blank to keep)" : ""}</label><input class="m-input" type="password" name="secret" placeholder="${pCfg.secret ? "•••••••• (saved locally)" : "Paste production/sandbox secret"}" autocomplete="new-password" /></div>
            <div>
              <label class="m-label">Environment</label>
              <select class="m-select" name="env">
                <option value="production" ${pCfg.env === "production" ? "selected" : ""}>production (Real Banks — Free Trial, 10 Live)</option>
                <option value="sandbox" ${pCfg.env === "sandbox" ? "selected" : ""}>sandbox (Test Banks Only)</option>
              </select>
            </div>
            <div class="m-btn-row">
              <button type="submit" class="m-btn primary sm">Save Keys Locally</button>
              ${hasOwnKeys ? `<button type="button" class="m-btn sm" id="btn-m-plaid-clear-keys" style="color:#f87171">Clear Keys</button>` : ""}
            </div>
            <div class="m-banner warn" style="font-size:11.5px;margin-top:4px;line-height:1.4">
              <label class="m-toggle-row" style="padding:0;min-height:auto;gap:8px">
                <input type="checkbox" class="m-row-check" id="chk-m-plaid-sync-e2ee" ${isMobilePlaidSyncEnabled() ? "checked" : ""} />
                <span><strong>Sync Plaid keys &amp; banks via E2EE (OFF by default)</strong></span>
              </label>
              <div style="margin-top:4px">Encrypted client-side (AES-256-GCM) inside your sync snapshot so Desktop &amp; Mobile share added banks automatically. <strong>Risk:</strong> anyone who unlocks your E2EE vault can access these Plaid API keys &amp; bank read tokens.</div>
            </div>
          </form>
        </details>
        ${plEnrs.length ? plEnrs.map((e, ei) => {
          const accs = e.accounts || [];
          const unmap = accs.filter((a) => !a.local_account_id).length;
          const onCnt = accs.filter((a) => a.sync_enabled && a.local_account_id).length;
          return `<div class="m-card" style="gap:8px">
            <div class="m-card-title">
              <span>🏛 ${esc(e.institution_name || "Connected Bank")}</span>
              <span style="display:flex;gap:6px;align-items:center">
                <span class="m-pill ${e.status === "active" ? "green" : "amber"}">${e.status === "active" ? "Connected ✓" : "Needs Reconnect"}</span>
                ${bsAdv ? `<button type="button" class="m-pill red" style="border:none;cursor:pointer" data-m-plaid-del="${ei}">Remove</button>` : ""}
              </span>
            </div>
            <div class="m-muted" style="font-size:11.5px">${onCnt}/${accs.length} account${accs.length === 1 ? "" : "s"} syncing</div>
            ${e.last_error ? `<div class="m-muted" style="font-size:11px;color:#fbbf24">${esc(e.last_error)}</div>` : ""}
            ${!bsAdv ? `
              <div style="display:flex;gap:5px;flex-wrap:wrap">
                ${accs.map((a) => `<span class="m-pill ${a.local_account_id && a.sync_enabled ? "neutral" : "amber"}" style="font-size:10px">${esc(a.name)}${a.last_four ? ` ••${esc(a.last_four)}` : ""}</span>`).join("")}
              </div>
              <div class="m-btn-row">
                ${unmap ? `<button type="button" class="m-btn primary sm" data-m-plaid-addmiss="${ei}">+ Add ${unmap} Missing</button>` : ""}
                <button type="button" class="m-btn sm" data-m-plaid-edit="${ei}">✎ Edit</button>
              </div>
            ` : `
              ${accs.map((a, ai) => `
                <div class="m-row" style="flex-direction:column;align-items:stretch;gap:6px">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                    <label class="m-toggle-row" style="padding:0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" data-m-plaid-tog="${ei}|${ai}" ${a.sync_enabled ? "checked" : ""} /><strong>${esc(a.name)} ${a.last_four ? `••••${esc(a.last_four)}` : ""}</strong></label>
                    <span class="m-muted" style="font-size:11px">${esc(a.subtype || a.type || "")}</span>
                  </div>
                  <select class="m-select" data-m-plaid-map="${ei}|${ai}" style="min-height:36px;font-size:12.5px">
                    <option value="">— Map to local account —</option>
                    ${localAccs.map((la) => `<option value="${la.id}" ${String(a.local_account_id) === String(la.id) ? "selected" : ""}>${esc(la.name)} (${esc(la.type)})</option>`).join("")}
                  </select>
                </div>`).join("")}
              <div class="m-btn-row">
                ${unmap ? `<button type="button" class="m-btn primary sm" data-m-plaid-addmiss="${ei}">+ Add ${unmap} Missing</button>` : ""}
                <button type="button" class="m-btn sm" data-m-plaid-edit="${ei}">✎ Edit</button>
              </div>
            `}
          </div>`;
        }).join("") : `<div class="m-card"><div class="m-muted" style="font-size:12.5px">No Plaid banks added directly on this phone yet. Transactions synced on Desktop also appear here automatically via E2EE!</div></div>`}
        <details class="m-card" ${!plEnrs.length && !hasOwnKeys && !canShared ? "open" : ""}>
          <summary style="cursor:pointer;font-weight:700;font-size:13px;list-style:none">📖 4-Step Free Setup Guide (Personal Use → Trial Plan)</summary>
          <div class="m-row-sub" style="margin-top:8px;line-height:1.5">
            <strong>1. Why your own key?</strong> Plaid's free Trial Plan allows <strong>10 live bank logins per account</strong> (6 friends = 60 free banks!). Server per-user relay is <strong>ON by default</strong> — zero server setup needed.<br/>
            <strong>2. Sign Up Free (Starts in Sandbox):</strong> Go to <code>dashboard.plaid.com/signup</code> (no credit card). Choosing <em>Personal use</em> drops you into <strong>Sandbox</strong> (fake data) first — that's normal.<br/>
            <strong>3. Unlock Real Banks:</strong> While signed in, visit <strong><code>dashboard.plaid.com/trial-plan</code></strong> (approval is usually automated in under a minute for US/Canada).<br/>
            <strong>4. Copy the <code>production</code> secret</strong> (<em>NOT</em> <code>sandbox</code>!) from <strong>Developers → Keys</strong>, paste above, tap <strong>Save Keys Locally</strong> → <strong>＋ Add a Bank</strong>! <em>(⚠ <code>/item/remove</code> does <strong>not</strong> reset the 10-Item Trial cap — use <code>sandbox</code> if just testing. CSV / OFX / QFX import is always free &amp; unlimited.)</em>
          </div>
        </details>
        <details class="m-card">
          <summary style="cursor:pointer;font-weight:700;font-size:13px;list-style:none">🕰 Legacy / Deprecated: Teller.io (API Shut Down)</summary>
          <div class="m-row-sub" style="margin:6px 0 8px">Teller.io discontinued its developer API. Only kept for old certificates (${proxyReady ? "proxy active" : "proxy off"} • ${enrs.length} legacy bank${enrs.length === 1 ? "" : "s"}).</div>
          <div class="m-btn-row" style="margin-bottom:8px">
            <button type="button" class="m-btn sm" id="btn-m-teller-connect">＋ Legacy Add</button>
            <button type="button" class="m-btn sm" id="btn-m-teller-sync" ${enrs.length ? "" : "disabled"}>↻ Sync Legacy</button>
            <button type="button" class="m-btn sm" id="btn-m-teller-paste">Paste Legacy Token</button>
          </div>
          ${enrs.length ? enrs.map((e, ei) => `
            <div style="border:1px solid var(--border);border-radius:10px;padding:8px 10px;margin-top:6px">
              <div class="m-card-title"><span>🏛 ${esc(e.institution_name || "Legacy Bank")}</span><span style="display:flex;gap:6px"><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-m-teller-edit="${ei}">Edit</button><button type="button" class="m-pill red" style="border:none;cursor:pointer" data-m-teller-del="${ei}">Remove</button></span></div>
              ${(e.accounts || []).map((a, ai) => `
                <div style="display:flex;flex-direction:column;gap:4px;margin-top:6px">
                  <label class="m-toggle-row" style="padding:0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" data-m-teller-tog="${ei}|${ai}" ${a.sync_enabled ? "checked" : ""} /><strong>${esc(a.name)} ${a.last_four ? `••${esc(a.last_four)}` : ""}</strong></label>
                  <select class="m-select" data-m-teller-map="${ei}|${ai}" style="min-height:34px;font-size:12px">
                    <option value="">— Map to local account —</option>
                    ${localAccs.map((la) => `<option value="${la.id}" ${String(a.local_account_id) === String(la.id) ? "selected" : ""}>${esc(la.name)} (${esc(la.type)})</option>`).join("")}
                  </select>
                </div>`).join("")}
            </div>`).join("") : `<div class="m-muted" style="font-size:12px">No legacy Teller banks stored on this phone.</div>`}
        </details>`;
    }

    if (sub === "account") {
      const bakStat = getBackupStatus();
      const bakBadge = bakStat.daysAgo === null ? `<span class="m-pill amber">No Backup</span>` : bakStat.daysAgo >= 30 ? `<span class="m-pill amber">${bakStat.daysAgo}d ago</span>` : `<span class="m-pill green">${bakStat.daysAgo === 0 ? "Today" : `${bakStat.daysAgo}d ago`}</span>`;
      const isSingle = (state.auth && state.auth.auth_mode) === "single_password";
      return `${backToSettings}${depthBar}
        <details class="m-notice-details">
          <summary><span>🌐 External Server &amp; E2EE Privacy Notice</span><span>▾</span></summary>
          This mobile app loads from <code>${esc(window.location.host)}</code>. Your data stays <strong>local on this phone</strong> except when syncing — it is <strong>ALWAYS encrypted on-device (AES-256-GCM)</strong> before upload. The server only sees ciphertext + metadata (username, IP, timestamps, size), never plaintext or your key.
        </details>
        <div class="m-card">
          <div class="m-card-title"><span>🔄 Account &amp; Sync</span>${connBadge}</div>
          <div class="m-row-sub">Signed in as <strong>${esc((state.auth && state.auth.username) || "")}</strong> • v${PWA_VERSION}</div>
          <div class="m-btn-row">
            <button type="button" class="m-btn primary sm" id="btn-more-sync">↻ Sync Now</button>
            <button type="button" class="m-btn sm" id="btn-more-check-upd">✨ Check Update</button>
          </div>
          <label class="m-toggle-row" for="chk-stay-signed-in"><input type="checkbox" class="m-row-check" id="chk-stay-signed-in" ${stay ? "checked" : ""} /><span>Keep me signed in on this phone</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_update_popup" ${readPref("hide_update_popup", "0") === "1" ? "checked" : ""} /><span>Don't show update pop-up on launch</span></label>
          <button type="button" class="m-btn sm" id="btn-more-lock" style="width:100%">🔒 Lock App</button>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🛡 Security, 2FA &amp; Key Mode</span><span class="m-pill ${isSingle ? "amber" : "green"}">${isSingle ? "Mode A" : "Mode B"}</span></div>
          <div class="m-row-sub">${isSingle ? "Single-Password Mode (one-step login &amp; unlock)" : "Two-Password Mode (separate login &amp; vault key)"}</div>
          <div class="m-stack-btns">
            <button type="button" class="m-btn sm" id="btn-more-2fa">🛡 Two-Factor Auth (TOTP / Email / Backup Codes)</button>
            <button type="button" class="m-btn sm" id="btn-more-switch-mode">⇄ Switch Password Mode (${isSingle ? "Mode A → B" : "Mode B → A"})</button>
            <button type="button" class="m-btn sm" id="btn-more-recgen">🛟 Generate New 32-Char Recovery Key</button>
          </div>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>💾 Offline Backups &amp; Storage</span>${bakBadge}</div>
          <div class="m-row-sub">Last backup: <strong>${bakStat.lastIso ? esc(bakStat.lastIso.slice(0, 10)) : "Never"}</strong> • ${isStandaloneIOS() ? "Home Screen PWA" : "Browser Tab"}${bakStat.mobileOnly ? " • Mobile-Only" : ""}</div>
          <button type="button" class="m-btn primary sm" id="btn-more-export" style="width:100%">⬇ Export Offline JSON Backup</button>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_backup_reminder" ${readPref("hide_backup_reminder", "0") === "1" ? "checked" : ""} /><span>Mute offline backup reminder on Today</span></label>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🧬 Face ID / Touch ID</span>${hasBioEnabled() ? `<span class="m-pill green">On</span>` : `<span class="m-pill neutral">Off</span>`}</div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="chk-bio-lock" ${hasBioEnabled() ? "checked" : ""} /><span>Require Face ID / Touch ID</span></label>
          ${hasBioEnabled() && sAdv ? `
            <div class="m-an-subhdr" style="margin-top:4px">Protect Specific Areas</div>
            ${BIO_SCOPES.map(([k, lbl]) => `<label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-bio-scope="${k}" ${getBioScopes()[k] ? "checked" : ""} /><span>${esc(lbl)}</span></label>`).join("")}
            <div class="m-field"><label>Auto-lock Timeout</label><div class="m-seg-row">${[["0", "Always"], ["60", "1 min"], ["300", "5 min"], ["900", "15 min"]].map(([v, lbl]) => `<button type="button" class="${String(getBioTimeoutSecs()) === v ? "active" : ""}" data-bio-ttl="${v}">${lbl}</button>`).join("")}</div></div>
          ` : ""}
        </div>
        ${sAdv ? `
          <details class="m-card m-details-card">
            <summary><span>🛡 Lockdown Ledger</span><span class="m-pill neutral">${isSingle ? "Auto" : "Info"} ▾</span></summary>
            <div class="m-details-body"><div class="m-row-sub">${isSingle
              ? "<strong>Mode A (Single-Password):</strong> Your Online Account password doubles as your vault key, so account-linked Lockdown Ledger auto-unlocks automatically on desktop &amp; phone sign-in (no separate master passphrase)."
              : "<strong>Mode B (Two-Password):</strong> Your Online Account password signs you in only. Lockdown Ledger requires your <strong>separate Master Passphrase</strong> unless you opt in to <strong>Keep me signed in</strong> on this device."}</div></div>
          </details>
          ${state.devices.length ? `<details class="m-card m-details-card"><summary><span>📱 Signed-In Devices (${state.devices.filter((d) => d.is_active).length})</span><span class="m-pill neutral">Manage ▾</span></summary><div class="m-details-body">${state.devices.filter((d) => d.is_active).map((d) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(d.device_name || "Device")} ${d.is_current ? `<span class="m-pill green">This phone</span>` : ""}</div><div class="m-row-sub">${esc((d.last_seen_at || "").slice(0, 16).replace("T", " "))}</div></div>${!d.is_current ? `<button type="button" class="m-btn danger sm" data-revoke-dev="${esc(d.id)}">Revoke</button>` : ""}</div>`).join("")}</div></details>` : ""}
          <details class="m-card m-details-card">
            <summary><span>📡 Server Diagnostics</span><span class="m-pill neutral">r${state.localRev} ▾</span></summary>
            <div class="m-details-body">
              <div class="m-row-sub">Offline Cache: <strong>${state.offlineCacheReady ? "Ready" : "Caching…"}</strong> • Storage: <strong>${esc(usageMb)}</strong></div>
              <div class="m-row-sub">Heartbeat: <strong>${state.lastHeartbeatAt ? esc(state.lastHeartbeatAt.slice(11, 19) + " UTC") : "—"}</strong> • Queue: <strong>${state.pendingQueue.length}</strong></div>
              <div class="m-btn-row">
                <button type="button" class="m-btn sm" id="btn-more-heartbeat">↻ Test Server</button>
                <button type="button" class="m-btn sm" id="btn-more-pull">⬇ Force Pull</button>
              </div>
              <button type="button" class="m-btn primary sm" id="btn-more-retry-q" style="width:100%">${state.dirty ? "↑ Push Pending Queue" : "↻ Sync Now"}</button>
              <div style="font-size:11px;border-top:1px solid var(--border-subtle);padding-top:8px;word-break:break-all" class="m-muted">Health URL: <code>${esc(srvUrl)}</code></div>
            </div>
          </details>
          <div class="m-card">
            <div class="m-card-title"><span>🛠 Developer Mode</span><span class="m-pill amber">Advanced</span></div>
            <div class="m-row-sub">Experimental layouts, raw table inspector &amp; offline simulators.</div>
            <button type="button" class="m-btn sm" id="btn-open-dev-mode" style="width:100%">${state.devUnlocked ? "Open Developer Tools →" : "Enter Developer Mode"}</button>
          </div>
        ` : ""}
        ${isServerAdmin() ? `
        <div class="m-card">
          <div class="m-card-title"><span>🛠 Server Admin</span><span class="m-pill green">Admin</span></div>
          <div class="m-row-sub">Update the sync server (Git, Cloud, ZIP), switch branches, restart, or toggle mobile access &amp; mail relay from your phone.</div>
          <div class="m-btn-row" style="margin-top:8px;flex-wrap:wrap">
            <button type="button" class="m-btn ${readPref("auto_update_main_enabled", "0") === "1" ? "primary" : ""} sm" id="btn-m-auto-upd-main">${readPref("auto_update_main_enabled", "0") === "1" ? "✓ Auto-Update (main): ON" : "Auto-Update (main): OFF"}</button>
            <button type="button" class="m-btn ${readPref("dev_auto_update_beta_enabled", "0") === "1" ? "primary" : ""} sm" id="btn-m-auto-upd-beta">${readPref("dev_auto_update_beta_enabled", "0") === "1" ? "⚠ Dev Auto Beta: ON" : "Dev Auto Beta: OFF"}</button>
            <button type="button" class="m-btn ${readPref("dev_auto_update_alpha_enabled", "0") === "1" ? "danger" : ""} sm" id="btn-m-auto-upd-alpha">${readPref("dev_auto_update_alpha_enabled", "0") === "1" ? "🔥 Dev Auto ALPHA: ON" : "Dev Auto ALPHA: OFF"}</button>
          </div>
          <button type="button" class="m-btn primary sm" data-more-sub="server_admin" style="width:100%;margin-top:8px">Open Server Updates &amp; Controls →</button>
        </div>` : ""}
        <details class="m-card m-details-card m-danger-card">
          <summary><span>⚠ Recovery, Sign Out &amp; Danger Zone</span><span class="m-pill red">Expand ▾</span></summary>
          <div class="m-details-body m-stack-btns">
            <button type="button" class="m-btn sm" id="btn-more-reset-key" style="color:var(--amber);border-color:rgba(245,185,66,0.45)">♻ Wipe &amp; Reset Vault (Archive Old)</button>
            <button type="button" class="m-btn danger sm" id="btn-more-forget">Sign Out &amp; Forget Device</button>
            <button type="button" class="m-btn danger sm" id="btn-more-wipe-local">🗑 Wipe Local Phone Data Only</button>
            <button type="button" class="m-btn danger sm" id="btn-more-del-account">⚠ Delete Account &amp; Wipe Sync Data</button>
          </div>
        </details>`;
    }

    if (sub === "smart_detectors") {
      const txns = tbl("transactions").filter((t) => !t.is_transfer);
      const subs = tbl("subscriptions");
      const accs = tbl("accounts").filter((a) => Number(a.is_active) !== 0);
      const meds = tbl("medications").filter((m) => Number(m.is_active) !== 0 && m.pills_remaining != null);
      const goals = tbl("goals").filter((g) => Number(g.target_amount) > 0);
      const normM = (t) => String(t.merchant || t.description || "").toLowerCase().replace(/#\d+|\b\d{4,}\b|[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 48);
      const todayMs = Date.now();
      const dayMs = 86400000;
      const disKey = "ll_m_sd_dismissed";
      let disSet = new Set();
      try { disSet = new Set(JSON.parse(localStorage.getItem(disKey) || "[]")); } catch {}

      // 1. Recurring bills detector (on-device)
      const groups = new Map();
      txns.forEach((t) => {
        if (String(t.type || "").toLowerCase() !== "expense") return;
        const amt = Math.abs(Number(t.amount || 0));
        const dMs = Date.parse(String(t.date || "").slice(0, 10));
        const k = normM(t);
        if (!amt || !dMs || k.length < 3) return;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push({ dMs, date: String(t.date || "").slice(0, 10), amt, disp: String(t.merchant || t.description || k).slice(0, 42), cat: t.category || "Phone & Subscriptions", accId: t.account_id || null });
      });
      const recBills = [];
      groups.forEach((arr, k) => {
        arr.sort((a, b) => a.dMs - b.dMs);
        const dedup = [];
        arr.forEach((it) => { if (!dedup.length || (it.dMs - dedup[dedup.length - 1].dMs) / dayMs > 2) dedup.push(it); });
        if (dedup.length < 2) return;
        const gaps = [];
        for (let i = 1; i < dedup.length; i++) gaps.push((dedup[i].dMs - dedup[i - 1].dMs) / dayMs);
        gaps.sort((a, b) => a - b);
        const medGap = gaps[Math.floor(gaps.length / 2)];
        let freq = ""; let step = 30;
        if (medGap >= 5 && medGap <= 9 && dedup.length >= 3) { freq = "weekly"; step = 7; }
        else if (medGap >= 12 && medGap <= 17) { freq = "biweekly"; step = 14; }
        else if (medGap >= 25 && medGap <= 36) { freq = "monthly"; step = 30; }
        else if (medGap >= 80 && medGap <= 102) { freq = "quarterly"; step = 91; }
        else if (medGap >= 345 && medGap <= 385) { freq = "annual"; step = 365; }
        if (!freq) return;
        const last = dedup[dedup.length - 1];
        if ((todayMs - last.dMs) / dayMs > Math.max(45, step * 2.2)) return;
        const already = subs.some((s) => {
          const sn = String(s.name || s.vendor || "").toLowerCase().replace(/[^a-z0-9]/g, "");
          const kn = k.replace(/[^a-z0-9]/g, "");
          return sn && kn && (sn === kn || (sn.length >= 4 && kn.length >= 4 && (sn.includes(kn) || kn.includes(sn))));
        });
        if (already) return;
        const fp = `rec:${k}:${freq}`;
        if (disSet.has(fp)) return;
        const avg = dedup.reduce((s, x) => s + x.amt, 0) / dedup.length;
        const minA = Math.min(...dedup.map((x) => x.amt));
        const maxA = Math.max(...dedup.map((x) => x.amt));
        const nextDue = new Date(last.dMs + step * dayMs).toISOString().slice(0, 10);
        recBills.push({ fp, name: last.disp, freq, amount: Number(avg.toFixed(2)), isVar: (maxA - minA) / Math.max(avg, 0.01) > 0.15, count: dedup.length, cat: last.cat, accId: last.accId, nextDue });
      });

      // 2. Duplicate detector (within 2 days, exact amount & same account)
      const dups = [];
      const recentTx = txns.filter((t) => { const ms = Date.parse(String(t.date || "").slice(0, 10)); return ms && (todayMs - ms) / dayMs <= 120; });
      const bk = new Map();
      recentTx.forEach((t) => {
        const key = `${t.account_id || ""}|${t.type || "expense"}|${Math.round(Math.abs(Number(t.amount || 0)) * 100)}`;
        if (!bk.has(key)) bk.set(key, []);
        bk.get(key).push(t);
      });
      bk.forEach((arr) => {
        if (arr.length < 2) return;
        for (let i = 0; i < arr.length; i++) {
          for (let j = i + 1; j < arr.length; j++) {
            const a = arr[i], b = arr[j];
            const da = Date.parse(String(a.date || "").slice(0, 10)), db = Date.parse(String(b.date || "").slice(0, 10));
            if (Math.abs(da - db) / dayMs > 2) continue;
            const ka = normM(a), kb = normM(b);
            if (ka && kb && ka !== kb && !ka.includes(kb) && !kb.includes(ka)) continue;
            const fp = `dup:${Math.min(Number(a.id || 0), Number(b.id || 0))}:${Math.max(Number(a.id || 0), Number(b.id || 0))}`;
            if (disSet.has(fp)) continue;
            dups.push({ fp, a, b, amt: Math.abs(Number(a.amount || 0)) });
          }
        }
      });

      // 3. Fee alerts (last 60 days)
      const feeRe = /\b(overdraft|nsf\s*fee|late\s*fee|atm\s*fee|maintenance\s*fee|annual\s*fee|wire\s*fee|foreign\s*transaction\s*fee)\b/i;
      const fees = recentTx.filter((t) => String(t.type || "") === "expense" && feeRe.test(`${t.merchant || ""} ${t.description || ""}`) && !disSet.has(`fee:${t.id}`)).slice(0, 15);

      // 4. Cross-app life alerts (credit utilization, low meds, goals near target)
      const life = [];
      accs.forEach((a) => {
        if (a.type === "credit_card" && Number(a.credit_limit) > 0 && Number(a.balance) > 0) {
          const util = (Number(a.balance) / Number(a.credit_limit)) * 100;
          if (util >= 30) life.push({ sev: util >= 70 ? "red" : "amber", title: `${a.name} utilization ${Math.round(util)}%`, sub: `$${Number(a.balance).toFixed(2)} of $${Number(a.credit_limit).toFixed(2)} limit` });
        }
      });
      meds.forEach((m) => {
        const thr = m.refill_remind_at != null ? Number(m.refill_remind_at) : 7;
        if (Number(m.pills_remaining) <= thr) life.push({ sev: Number(m.pills_remaining) <= 2 ? "red" : "amber", title: `Refill soon: ${m.name}`, sub: `${m.pills_remaining} left (threshold ${thr})` });
      });
      goals.forEach((g) => {
        const pct = (Number(g.current_amount || 0) / Number(g.target_amount)) * 100;
        if (pct >= 85 && pct < 100) life.push({ sev: "green", title: `Almost there: ${g.name} (${Math.round(pct)}%)`, sub: `$${Number(g.current_amount || 0).toFixed(2)} of $${Number(g.target_amount).toFixed(2)}` });
      });

      return `${backToSettings}
        <div class="m-card">
          <div class="m-card-title"><span>🛰️ Smart Detectors &amp; Automations</span><span class="m-pill amber">Experimental</span></div>
          <div class="m-row-sub">100% on-device scan across <strong>${txns.length}</strong> synced transactions. Nothing is deleted or overwritten automatically.</div>
          ${disSet.size ? `<button type="button" class="m-btn sm" id="btn-m-sd-restore" style="margin-top:8px">↺ Restore Dismissed (${disSet.size})</button>` : ""}
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🔄 Recurring Bills / Subs (${recBills.length})</span></div>
          ${recBills.map((b, i) => `<div style="border-top:1px solid var(--m-border);padding:8px 0">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><strong>${esc(b.name)}</strong><span class="m-pill">${esc(b.freq)}</span></div>
            <div class="m-row-sub">${b.count} charges • $${b.amount.toFixed(2)}${b.isVar ? " (var)" : ""} • Next est. ${esc(b.nextDue)}</div>
            <div style="display:flex;gap:6px;margin-top:6px">
              <button type="button" class="m-btn primary sm" data-m-sd-add-sub="${encodeURIComponent(JSON.stringify(b))}">+ Track Bill</button>
              <button type="button" class="m-btn sm" data-m-sd-dis="${esc(b.fp)}">Dismiss</button>
            </div>
          </div>`).join("") || `<div class="m-row-sub">No untracked recurring bills detected.</div>`}
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>👯 Possible Duplicates (${dups.length})</span></div>
          ${dups.slice(0, 20).map((d) => `<div style="border-top:1px solid var(--m-border);padding:8px 0">
            <strong>$${d.amt.toFixed(2)}</strong>
            <div class="m-row-sub">${esc(d.a.date)} ${esc(d.a.merchant || d.a.description)}</div>
            <div class="m-row-sub">${esc(d.b.date)} ${esc(d.b.merchant || d.b.description)}</div>
            <div style="display:flex;gap:6px;margin-top:6px">
              <button type="button" class="m-btn sm" data-m-sd-dis="${esc(d.fp)}">Keep Both</button>
            </div>
          </div>`).join("") || `<div class="m-row-sub">No duplicate pairs detected.</div>`}
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🚨 Fee Alerts (${fees.length})</span></div>
          ${fees.map((f) => `<div style="border-top:1px solid var(--m-border);padding:8px 0;display:flex;justify-content:space-between;align-items:center;gap:6px">
            <div><strong>${esc(f.merchant || f.description)}</strong><div class="m-row-sub">${esc(f.date)} • $${Math.abs(Number(f.amount || 0)).toFixed(2)}</div></div>
            <button type="button" class="m-btn sm" data-m-sd-dis="fee:${f.id}">Dismiss</button>
          </div>`).join("") || `<div class="m-row-sub">No bank/penalty fees detected recently.</div>`}
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🧠 Life &amp; Account Watchers (${life.length})</span></div>
          ${life.map((l) => `<div style="border-top:1px solid var(--m-border);padding:8px 0">
            <span class="m-pill ${l.sev}">${esc(l.title)}</span>
            <div class="m-row-sub" style="margin-top:2px">${esc(l.sub)}</div>
          </div>`).join("") || `<div class="m-row-sub">All clear across credit cards, meds &amp; goals!</div>`}
        </div>`;
    }

    if (sub === "quick_links") {
      const accs = tbl("accounts");
      const subs = tbl("subscriptions");
      const safeHref = (u) => {
        const s = String(u || "").trim();
        if (/^(https?|chase|capitalone|amex|discover|bofa|wellsfargo|citi|sofi|usbank|paypal|venmo|cashapp|shoebox):\/\//i.test(s)) return s;
        return "";
      };
      return `${backToSettings}
        <div class="m-card">
          <div class="m-card-title"><span>🔗 Quick-Pay &amp; Bank App Links</span><span class="m-pill amber">Phase 1 Exp.</span></div>
          <div class="m-row-sub">Assign a web portal (<code>https://...</code>) or iPhone app link (<code>chase://</code>, <code>venmo://</code>, <code>capitalone://</code>, <code>shoebox://</code>) to jump straight to paying a bill or opening an account.</div>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🏦 Accounts (${accs.length})</span></div>
          ${accs.map((a) => {
            const href = safeHref(a.pay_url);
            return `<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--m-border);padding:8px 0;gap:6px">
              <div style="min-width:0"><strong>${esc(a.name)}</strong><div class="m-row-sub" style="overflow:hidden;text-overflow:ellipsis">${esc(a.pay_url || "No link set")}</div></div>
              <div style="display:flex;gap:6px;white-space:nowrap">
                ${href ? `<a class="m-btn primary sm" href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">↗ ${esc(a.pay_label || "Open")}</a>` : ""}
                <button type="button" class="m-btn sm" data-m-ql-set="accounts:${a.id}" data-m-ql-name="${esc(a.name)}" data-m-ql-url="${esc(a.pay_url || "")}" data-m-ql-lbl="${esc(a.pay_label || "")}">Edit</button>
              </div>
            </div>`;
          }).join("") || `<div class="m-row-sub">No accounts yet.</div>`}
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🧾 Bills &amp; Subscriptions (${subs.length})</span></div>
          ${subs.map((sb) => {
            const href = safeHref(sb.pay_url);
            return `<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--m-border);padding:8px 0;gap:6px">
              <div style="min-width:0"><strong>${esc(sb.name)}</strong><div class="m-row-sub" style="overflow:hidden;text-overflow:ellipsis">${esc(sb.pay_url || "No link set")}</div></div>
              <div style="display:flex;gap:6px;white-space:nowrap">
                ${href ? `<a class="m-btn primary sm" href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">↗ Pay</a>` : ""}
                <button type="button" class="m-btn sm" data-m-ql-set="subscriptions:${sb.id}" data-m-ql-name="${esc(sb.name)}" data-m-ql-url="${esc(sb.pay_url || "")}" data-m-ql-lbl="${esc(sb.pay_label || "")}">Edit</button>
              </div>
            </div>`;
          }).join("") || `<div class="m-row-sub">No bills yet.</div>`}
        </div>`;
    }

    if (sub === "wrapped") {
      const LW = window.LifeLedgerWrapped;
      if (!LW) return `${backToSettings}<div class="m-card"><div class="m-row-sub">Wrapped unavailable.</div></div>`;
      if (!state.mWrapUi) state.mWrapUi = { idx: 0, grid: false, playing: false, year: LW.getActiveYear() };
      const data = LW.computeFromSnapshot(state.snapshot, state.mWrapUi.year, {
        feature_cycle_tracker_enabled: readPref("feature_cycle_tracker_enabled", "0"),
        cycle_privacy_discreet: readPref("cycle_privacy_discreet", "1"),
      });
      state._lastMWrapped = data;
      return `${backToSettings}<div style="padding:4px 0">${LW.render(data, state.mWrapUi)}</div>`;
    }

    if (sub === "cycle_tracker") {
      if (window.MobileCycleTracker) {
        return `${backToSettings}${window.MobileCycleTracker.render(state, tbl, readPref)}`;
      }
      return `${backToSettings}<div class="m-card"><div class="m-row-sub">Cycle Tracker unavailable.</div></div>`;
    }

    if (sub === "shortcuts") {
      if (window.MobileShortcutsHub) {
        window._llRefreshShortcuts = () => window.MobileShortcutsHub.refresh(state, api, safeBgRender);
        return `${backToSettings}${window.MobileShortcutsHub.render(state)}`;
      }
      return `${backToSettings}<div class="m-card"><div class="m-row-sub">Shortcuts Hub unavailable.</div></div>`;
    }

    if (sub === "server_admin") {
      if (!isServerAdmin()) {
        return `${backToSettings}<div class="m-card"><div class="m-card-title"><span>🔒 Staff / Admin Only</span></div><div class="m-row-sub">Server controls are restricted to Admin, Moderator, or custom-role accounts.</div></div>`;
      }
      const msa = window.MobileServerAdmin;
      if (msa && !state.srvAdminExtra && navigator.onLine) {
        setTimeout(() => msa.loadTab(state, api, safeBgRender, "overview"), 0);
      }
      const sa = state.srvAdmin || {};
      const u = sa.status || null;
      const canUpd = msa ? msa.hasPerm(state, "manage_updates") : true;
      if (canUpd && msa && state.srvAdminExtra && state.srvAdminExtra.tab === "updates" && !u && !sa.loading && !sa.err && navigator.onLine) {
        setTimeout(() => loadMobileServerAdmin(false), 0);
      }
      const targetBr = getSelectedSrvBranch();
      const srvVer = (state.serverHealth && state.serverHealth.version) || "—";
      const mp = sa.mailProxy;
      const mbBlocked = sa.mobileBlocked;
      const busyDis = sa.busy ? "disabled" : "";
      const tips = (u && Array.isArray(u.branch_tips)) ? u.branch_tips : [];
      const commits = (u && Array.isArray(u.commits)) ? u.commits : [];
      let bannerCls = "neutral";
      let bannerTxt = sa.loading ? "Checking server updater status…" : "Tap Check Updates to fetch latest GitHub commits.";
      if (sa.err) { bannerCls = "red"; bannerTxt = sa.err; }
      else if (u) {
        if (u.in_docker) { bannerCls = "amber"; bannerTxt = "Running in Docker — in-place edits work, though rebuilding/pulling the image persists cleanly."; }
        else if (u.update_available) { bannerCls = "amber"; bannerTxt = `Update ready on ${u.branch}: ${u.behind} commit(s) (${u.head_short} → ${u.tip_short} — ${u.tip_subject})`; }
        else if (u.is_git_repo && u.dirty) { bannerCls = "amber"; bannerTxt = `Local code edits: ${(u.dirty_files || []).join(", ")}. data/ & .env are safe.`; }
        else if (u.message) { bannerCls = "blue"; bannerTxt = u.message; }
        else { bannerCls = "green"; bannerTxt = `Up to date on ${u.branch || u.default_branch || "master"}${u.head_short ? ` (${u.head_short})` : ""}.`; }
      }
      const updatesHtml = `
        <div class="m-card">
          <div class="m-card-title"><span>🛠 Server Updater</span><span class="m-pill ${sa.busy ? "amber" : "green"}">v${esc(srvVer)}</span></div>
          <div class="m-row-sub">
            Host: <code>${esc(window.location.host)}</code>
            ${u && u.is_git_repo ? ` • Branch: <strong>${esc(u.branch)}</strong> • HEAD: <code>${esc(u.head_short)}</code>` : ""}
          </div>
          <div class="m-pill ${bannerCls}" style="white-space:normal;text-align:left;line-height:1.35;padding:8px 10px;border-radius:10px;font-weight:600">${esc(bannerTxt)}</div>
          ${sa.lastMsg ? `<div class="m-pill green" style="white-space:normal;text-align:left;line-height:1.35;padding:7px 10px;border-radius:10px">${esc(sa.lastMsg)}</div>` : ""}
          <div class="m-btn-row">
            <button type="button" class="m-btn primary sm" id="btn-m-srv-check" ${busyDis}>↻ Check Updates</button>
            <button type="button" class="m-btn sm" id="btn-m-srv-restart" ${busyDis}>⟳ Restart</button>
          </div>
          ${tips.length ? `
          <div class="m-an-subhdr" style="margin-top:4px">Branch Channel</div>
          <div class="m-branch-grid">
            ${tips.map((bt) => {
              const isTgt = normalizeSrvBranch(bt.id) === targetBr;
              const cls = `m-branch-chip${bt.is_active ? " is-active" : isTgt ? " is-target" : ""}`;
              const badge = !bt.exists
                ? `<span class="m-pill neutral">Missing</span>`
                : bt.is_active
                ? `<span class="m-pill green">Active</span>`
                : bt.behind > 0
                ? `<span class="m-pill amber">+${esc(bt.behind)}</span>`
                : `<span class="m-pill blue">${esc(bt.short || "OK")}</span>`;
              const subTxt = bt.exists ? `${bt.short} • ${bt.date} — ${bt.subject}` : "Not pushed on origin yet";
              return `<button type="button" class="${cls}" data-m-srv-branch="${esc(bt.id)}">
                <div class="m-branch-chip-top"><span>${esc(bt.label || bt.id)}</span>${badge}</div>
                <div class="m-branch-chip-sub">${esc(subTxt)}</div>
              </button>`;
            }).join("")}
          </div>` : `
          <div class="m-field" style="margin-top:4px"><label>Target Branch</label>
            <div class="m-seg-row">
              ${[["master", "Release"], ["Beta", "Beta"], ["ALPHA", "Alpha"]].map(([id, lbl]) => `<button type="button" class="${targetBr === id ? "active" : ""}" data-m-srv-branch="${id}">${lbl}</button>`).join("")}
            </div>
          </div>`}
          <div class="m-stack-btns" style="margin-top:4px">
            ${u && u.is_git_repo ? `<button type="button" class="m-btn primary sm" id="btn-m-srv-git-pull" ${busyDis}>⬇ Pull Latest via Git (${esc(targetBr)})</button>` : ""}
            ${u && u.git_available && !u.is_git_repo ? `<button type="button" class="m-btn primary sm" id="btn-m-srv-git-init" ${busyDis}>🔗 Connect to GitHub (${esc(targetBr)})</button>` : ""}
            ${u && u.is_git_repo && u.dirty ? `<button type="button" class="m-btn sm" id="btn-m-srv-git-clean" ${busyDis}>🧹 Reset Local Code Edits</button>` : ""}
            <button type="button" class="m-btn sm" id="btn-m-srv-cloud" ${busyDis}>☁ Direct Cloud Update (${esc(targetBr)})</button>
            <button type="button" class="m-btn sm" id="btn-m-srv-zip-pick" ${busyDis}>📦 Upload Update Package (.zip)</button>
            <input type="file" id="m-srv-zip-input" accept=".zip,application/zip" style="display:none" />
          </div>
          <div class="m-muted" style="font-size:11px;line-height:1.35">Your <code>data/</code>, SQLite DB, and <code>.env</code> are never overwritten. A consistent DB backup runs before every update. Restart after applying code updates.</div>
        </div>
        ${commits.length ? `
        <details class="m-card m-details-card">
          <summary><span>↩ Recent Commits &amp; Rollback (${commits.length})</span><span class="m-pill neutral">Expand ▾</span></summary>
          <div class="m-details-body">
            ${commits.slice(0, 12).map((cm) => `<div class="m-row" style="padding:6px 0">
              <div class="m-row-main">
                <div class="m-row-title"><code>${esc(cm.short)}</code> ${cm.is_head ? `<span class="m-pill green">HEAD</span>` : ""} ${esc(cm.subject)}</div>
                <div class="m-row-sub">${esc(cm.date)}${cm.refs ? ` • ${esc(cm.refs)}` : ""}</div>
              </div>
              ${cm.is_head ? "" : `<button type="button" class="m-btn sm" data-m-srv-rollback="${esc(cm.sha)}" data-m-srv-short="${esc(cm.short)}" ${busyDis}>↩</button>`}
            </div>`).join("")}
          </div>
        </details>` : ""}
        <div class="m-card">
          <div class="m-card-title"><span>⚡ Live Server Switches</span><span class="m-pill neutral">No Restart</span></div>
          <div class="m-row" style="padding:4px 0">
            <div class="m-row-main">
              <div class="m-row-title">Mobile Mail Relay</div>
              <div class="m-row-sub">${mp ? (mp.enabled ? `ON (${mp.source === "dashboard" ? "dashboard" : ".env"}) • TLS-only, zero storage` : `OFF (${mp.source === "dashboard" ? "dashboard" : ".env"})`) : "Tap Check Updates to inspect"}</div>
            </div>
            <button type="button" class="m-btn ${mp && mp.enabled ? "primary" : ""} sm" id="btn-m-srv-toggle-mail" ${busyDis}>${mp && mp.enabled ? "ON" : "OFF"}</button>
          </div>
          <div class="m-row" style="padding:4px 0">
            <div class="m-row-main">
              <div class="m-row-title">Mobile App Access</div>
              <div class="m-row-sub">${mbBlocked === true ? "BLOCKED (mobile clients locked out)" : mbBlocked === false ? "ALLOWED" : "Tap Check Updates to inspect"}</div>
            </div>
            <button type="button" class="m-btn ${mbBlocked === true ? "danger" : "primary"} sm" id="btn-m-srv-toggle-mobile" ${busyDis}>${mbBlocked === true ? "Blocked" : "Allowed"}</button>
          </div>
          <a class="m-btn sm" href="/" target="_blank" rel="noopener noreferrer" style="width:100%;text-align:center;text-decoration:none">Open Full Admin Console (/) ↗</a>
        </div>`;
      if (msa) {
        return `${backToSettings}${msa.renderTabsStrip(state)}${msa.renderSectionBody(state, updatesHtml)}`;
      }
      return `${backToSettings}${updatesHtml}`;
    }

    if (sub === "adv_prefs") {
      const defTab = readPref("default_tab", "today");
      const currSym = readPref("currency_sym", "$");
      const dateFmt = readPref("date_fmt", "YYYY-MM-DD");
      const wkStart = readPref("week_start", "sunday");
      return `${backToSettings}${depthBar}
        <div class="m-card">
          <div class="m-card-title"><span>🚀 Startup &amp; Navigation</span><span class="m-pill blue">Advanced</span></div>
          <div class="m-field"><label>Default Opening Tab</label>
            <select class="m-select" id="sel-adv-deftab">
              ${[["today", "Today"], ["money", "Money"], ["shopping", "Shopping"], ["tasks", "Tasks"], ["wellness", "Health & Wellness"], ["workouts", "Workouts"], ["run_log", "Running"], ["dg_rounds", "Disc Golf"], ["more", "More"]].map(([v, l]) => `<option value="${v}" ${defTab === v ? "selected" : ""}>${l}</option>`).join("")}
            </select>
          </div>
          <div class="m-field"><label>Start Week On</label>
            <select class="m-select" id="sel-adv-wkstart">
              <option value="sunday" ${wkStart === "sunday" ? "selected" : ""}>Sunday</option>
              <option value="monday" ${wkStart === "monday" ? "selected" : ""}>Monday</option>
            </select>
          </div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="confirm_delete" ${readPref("confirm_delete", "1") === "1" ? "checked" : ""} /><span>Confirm before deleting items</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_nav_lbl" ${readPref("hide_nav_lbl", "0") === "1" ? "checked" : ""} /><span>Icon-only bottom navigation bar</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_fab" ${readPref("hide_fab", "0") === "1" ? "checked" : ""} /><span>Hide floating + quick-add button</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="chk-m-adv-fw-auto" ${getMobileSetting("wizard_auto_prompt_enabled", "1") !== "0" ? "checked" : ""} /><span>Auto-prompt Guided Setup on first visit to each feature</span></label>
          <div class="m-btn-row" style="margin-top:4px">
            <button type="button" class="m-btn sm" id="btn-m-adv-fw-mark">✓ Mark All Seen</button>
            <button type="button" class="m-btn sm" id="btn-m-adv-fw-reset">↻ Reset Walkthroughs</button>
          </div>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>💵 Display, Numbers &amp; Privacy</span></div>
          <div class="m-grid-2">
            <div class="m-field"><label>Currency Symbol</label>
              <select class="m-select" id="sel-adv-curr">
                ${["$", "€", "£", "¥", "C$", "A$"].map((s) => `<option value="${s}" ${currSym === s ? "selected" : ""}>${s}</option>`).join("")}
              </select>
            </div>
            <div class="m-field"><label>Date Format</label>
              <select class="m-select" id="sel-adv-datefmt">
                <option value="YYYY-MM-DD" ${dateFmt === "YYYY-MM-DD" ? "selected" : ""}>2026-12-23</option>
                <option value="MM/DD/YYYY" ${dateFmt === "MM/DD/YYYY" ? "selected" : ""}>12/23/2026</option>
                <option value="DD/MM/YYYY" ${dateFmt === "DD/MM/YYYY" ? "selected" : ""}>23/12/2026</option>
              </select>
            </div>
          </div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="compact_nums" ${readPref("compact_nums", "0") === "1" ? "checked" : ""} /><span>Compact large money amounts ($1.2k / $3.4M)</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="privacy_blur" ${readPref("privacy_blur", "0") === "1" ? "checked" : ""} /><span>Privacy Mask (hide all amounts as ••••)</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_sub" ${readPref("hide_sub", "0") === "1" ? "checked" : ""} /><span>Hide username/version header subtitle</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_rev" ${readPref("hide_rev", "0") === "1" ? "checked" : ""} /><span>Hide sync badge in header</span></label>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🔄 Sync &amp; Storage Behavior</span></div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="auto_push_edits" ${readPref("auto_push_edits", "1") === "1" ? "checked" : ""} /><span>Auto-push encrypted snapshot after every edit</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="auto_sync_resume" ${readPref("auto_sync_resume", "1") === "1" ? "checked" : ""} /><span>Auto-sync when app resumes</span></label>
          <div class="m-row-sub">Pending offline queue: <strong>${state.pendingQueue.length}</strong> • Local revision: <strong>r${state.localRev}</strong> • Cache: <strong>${esc(usageMb)}</strong></div>
          <div class="m-btn-row">
            <button type="button" class="m-btn sm" id="btn-adv-clear-q">Clear Sync Queue</button>
            <button type="button" class="m-btn danger sm" id="btn-adv-reset-prefs">Reset Preferences</button>
          </div>
          <div class="m-btn-row" style="margin-top:6px">
            <button type="button" class="m-btn sm" id="btn-adv-reset-key" style="color:var(--amber);border-color:rgba(245,185,66,0.45)">♻ Reset Key &amp; Archive</button>
            <button type="button" class="m-btn danger sm" id="btn-adv-del-account">⚠ Delete Account</button>
          </div>
          <div class="m-muted" style="font-size:11px">Resetting preferences restores UI/display toggles only. <strong>Reset Key</strong> moves old locked sync data into <code>forgotten_vaults/</code> on the server so you can start fresh on this same account.</div>
        </div>`;
    }

    if (sub === "regional") {
      const FW = window.LifeLedgerFeatureWizards;
      if (!FW) return `<div class="m-card"><div class="m-muted">Setup engine missing — reload app.</div></div>`;
      const ws = FW.listWizards("mobile");
      const doneCnt = ws.filter((w) => FW.isDone(w.id, getMobileSetting)).length;
      return `
        <div class="m-card" style="border-left:4px solid var(--green)">
          <div class="m-card-title"><span>🧭 Full Guided Setup Studio</span><span class="m-pill green">${doneCnt}/${ws.length} ready</span></div>
          <div class="m-muted" style="font-size:12px">Interactive 6-step walkthrough: choose your sections, region &amp; units, global look &amp; focus level, reminders, and per-section layouts &amp; colors. <strong>Never overwrites existing data.</strong></div>
          <button type="button" class="m-btn primary" id="btn-m-launch-studio">✨ Launch Full Setup Tour</button>
          <label class="m-toggle-row" style="padding:2px 0;min-height:auto;font-size:12px"><input type="checkbox" class="m-row-check" id="chk-m-fw-autoprompt" ${getMobileSetting("wizard_auto_prompt_enabled", "1") !== "0" ? "checked" : ""} /><span>Auto-prompt walkthrough on first visit to each feature</span></label>
          <div class="m-btn-row">
            <button type="button" class="m-btn sm" id="btn-m-fw-mark-all">✓ Mark All Seen</button>
            <button type="button" class="m-btn sm" id="btn-m-fw-reset-all">↻ Reset Walkthroughs</button>
          </div>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🌍 Region, Locale &amp; Units</span></div>
          <form id="m-region-form" style="display:flex;flex-direction:column;gap:9px">
            ${FW.REGIONAL_FIELDS.map((f) => FW.renderFieldHtml(f, { isMobile: true, getVal: (k, def) => getMobileSetting(k, def) })).join("")}
            <button type="submit" class="m-btn primary sm">Save Regional &amp; Unit Settings</button>
          </form>
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>🎛 Per-Section Setup Hub (${ws.length})</span></div>
          <div style="display:flex;flex-direction:column;gap:8px">
            ${ws.map((w) => {
              const sk = FW.secKeys(w.id);
              const done = FW.isDone(w.id, getMobileSetting);
              const lay = getMobileSetting(sk.layout, w.defaultLayout || "airy_cards");
              const acc = getMobileSetting(sk.accent, "");
              return `
                <div style="border:1px solid var(--border);border-radius:10px;padding:9px 10px;display:flex;flex-direction:column;gap:6px">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                    <strong style="display:flex;align-items:center;gap:6px;font-size:13px"><span class="fw-hub-dot" style="background:${esc(acc || "var(--blue,#3b82f6)")}"></span>${esc(w.icon)} ${esc(w.title)}</strong>
                    <span class="m-pill ${done ? "green" : "blue"}">${done ? "✓ Ready" : "Setup"}</span>
                  </div>
                  <div class="m-row-sub">${esc(FW.getLayoutLabel(lay))} • ${acc ? esc(acc) : "Global Color"}</div>
                  <button type="button" class="m-btn sm ${done ? "" : "primary"}" data-fw-open="${esc(w.id)}">${done ? "↻ Customize (" + w.steps.length + " steps)" : "✨ Start Guided Setup"}</button>
                </div>`;
            }).join("")}
          </div>
        </div>
      `;
    }

    if (sub === "updates") {
      const h = state.serverHealth || {};
      const srvVer = h.version || "";
      const srvPwa = h.pwa_version || "";
      const srvCmp = srvPwa ? compareSemver(PWA_VERSION, srvPwa) : null;
      const gh = state.ghUpdateInfo || null;
      const ghBranch = readPref("upd_branch", "main") || "main";
      const ghCmp = (gh && gh.pwa_version) ? compareSemver(PWA_VERSION, gh.pwa_version) : null;
      const statusPill = (cmp) => cmp === null ? `<span class="m-pill neutral">—</span>`
        : cmp < 0 ? `<span class="m-pill amber">Behind</span>`
        : cmp > 0 ? `<span class="m-pill blue">Ahead</span>`
        : `<span class="m-pill green">Up to Date ✓</span>`;
      const cl = Array.isArray(state.mChangelog) ? state.mChangelog : null;
      return `
        <div class="m-card">
          <div class="m-card-title"><span>🔄 Mobile Updates &amp; Version Status</span>${srvCmp !== null ? statusPill(srvCmp) : `<span class="m-pill neutral">${state.connState === "online" ? "Online" : "Offline"}</span>`}</div>
          <div class="m-row"><div class="m-row-main"><div class="m-row-title">This Phone (Installed PWA)</div><div class="m-row-sub">${isStandaloneIOS() ? "Home Screen App (Standalone)" : "Browser Tab"} • Data stays safe on refresh</div></div><strong>v${esc(PWA_VERSION)}</strong></div>
          <div class="m-row"><div class="m-row-main"><div class="m-row-title">Connected Sync Server</div><div class="m-row-sub">${srvVer ? `Server v${esc(srvVer)} • Bundles PWA v${esc(srvPwa || "?")}` : "Not reachable / offline"}</div></div>${statusPill(srvCmp)}</div>
          <div class="m-row"><div class="m-row-main"><div class="m-row-title">Latest on GitHub (<code>${esc(ghBranch)}</code>)</div><div class="m-row-sub">${gh && gh.pwa_version ? `v${esc(gh.pwa_version)} • checked ${esc(String(gh.checked_at || "").slice(11, 16))} UTC` : (state.updCheckErr ? esc(state.updCheckErr) : "Tap Check Now to compare")}</div></div>${statusPill(ghCmp)}</div>
          <div class="m-btn-row">
            <button type="button" class="m-btn primary sm" id="btn-m-upd-check" ${state.updCheckBusy ? "disabled" : ""}>${state.updCheckBusy ? "Checking…" : "↻ Check Now"}</button>
            <button type="button" class="m-btn sm" id="btn-m-upd-refresh">⚡ Refresh App Shell</button>
          </div>
          ${state.lastUpdCheckAt ? `<div class="m-muted" style="font-size:11px">Last checked: ${esc(String(state.lastUpdCheckAt).slice(0, 16).replace("T", " "))} UTC</div>` : ""}
        </div>

        <div class="m-card">
          <div class="m-card-title"><span>⚙ Update Preferences</span></div>
          <div class="m-field">
            <label>Compare against GitHub branch</label>
            <select class="m-select" id="sel-m-upd-branch">
              ${[["main", "Main (Stable Releases)"], ["Beta", "Beta (Testing)"], ["ALPHA", "ALPHA (Bleeding Edge)"]].map(([v, l]) => `<option value="${v}" ${ghBranch === v ? "selected" : ""}>${l}</option>`).join("")}
            </select>
          </div>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="chk-m-upd-10m" ${isAutoUpdateCheck10mEnabled() ? "checked" : ""} /><span>Auto-check server version every 10 minutes</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="hide_update_popup" ${readPref("hide_update_popup", "0") === "1" ? "checked" : ""} /><span>Mute launch update pop-up</span></label>
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="notif_updates" ${readPref("notif_updates", "1") === "1" ? "checked" : ""} /><span>Show notification when an update is available</span></label>
        </div>

        ${isServerAdmin() ? `
        <div class="m-card">
          <div class="m-card-title"><span>🛠 Admin: Update the Sync Server</span></div>
          <div class="m-muted" style="font-size:12px">Since you're an admin, you can pull the latest Server &amp; bundled Mobile PWA directly from your phone.</div>
          <button type="button" class="m-btn primary sm" data-more-sub="server_admin">Open Server Updates &amp; Admin →</button>
        </div>` : ""}

        <div class="m-card">
          <div class="m-card-title"><span>📜 Recent Changes</span><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" id="btn-m-upd-cl">${state.mClBusy ? "…" : (cl ? "↻" : "Load")}</button></div>
          ${cl && cl.length ? `<div style="display:flex;flex-direction:column;gap:8px">${cl.map((e) => `<div style="border-top:1px solid var(--border);padding-top:6px"><div style="display:flex;justify-content:space-between;font-size:12.5px"><strong>v${esc(e.version || "")}</strong><span class="m-muted">${esc(e.date || "")}</span></div><div class="m-row-sub">${esc(e.title || "")}</div></div>`).join("")}</div>` : `<div class="m-muted" style="font-size:12px">Tap <strong>Load</strong> to view recent server &amp; mobile release notes.</div>`}
        </div>

        <div class="m-card">
          <div class="m-card-title"><span>ℹ How Mobile Updates &amp; Rollbacks Work</span></div>
          <div class="m-muted" style="font-size:12px;line-height:1.45">
            LifeLedger Mobile runs as a web app / PWA served by your Sync Server. <strong>Refresh App Shell</strong> clears only cached UI files (never your encrypted data) so you immediately load the server's latest version.<br/><br/>
            <strong>Rollbacks:</strong> Local rollbacks aren't supported on mobile browsers/PWAs. If you ever need to roll back, revert your Sync Server version first and tap <strong>Refresh App Shell</strong> above.
          </div>
          <div class="m-btn-row" style="margin-top:6px">
            <a class="m-btn sm" href="https://github.com/dylabp/Life_Ledger_Server/releases" target="_blank" rel="noopener">Server Releases ↗</a>
            <a class="m-btn sm" href="https://github.com/dylabp/Finance_manager/releases" target="_blank" rel="noopener">Desktop Releases ↗</a>
          </div>
        </div>
      `;
    }

    if (sub === "about") {
      const AC = window.LifeLedgerAboutCatalog;
      if (!AC) return `<div class="m-card"><div class="m-muted">About catalog module missing — reload app.</div></div>`;
      return AC.renderAboutHtml({
        variant: "mobile",
        appVersion: PWA_VERSION,
        serverVersion: (state.serverHealth && state.serverHealth.version) || "4.17.0",
        schemaVersion: String(LOCAL_SCHEMA_VERSION || 27),
        tableCount: "73",
        search: state.aboutSearch || "",
        getWizardDone: (id) => (window.LifeLedgerFeatureWizards ? window.LifeLedgerFeatureWizards.isDone(id, getMobileSetting) : false),
      });
    }

    if (sub === "help") {
      const q = (state.helpSearch || "").trim().toLowerCase();
      const guides = [
        ["start", "🚀 Getting Started & Offline Storage", "How LifeLedger Mobile works on iPhone, Android, and desktop browsers", `
          <ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px;line-height:1.55">
            <li><strong>Install on iPhone:</strong> Open in Safari → tap <strong>Share</strong> → <strong>Add to Home Screen</strong>. That gives full-screen mode and safer persistent offline storage.</li>
            <li><strong>Local-first encryption:</strong> Your database is stored inside this device's encrypted IndexedDB. Changes work offline and queue safely until you reconnect.</li>
            <li><strong>Settings Detail toggle:</strong> Inside Settings, flip <strong>Basic / Advanced</strong> anytime to keep things calm or unlock all power-user controls.</li>
          </ul>`],
        ["import_how", "📲 How to Import CSV / GPX / OFX on iPhone", "Step-by-step phone import flow with preview & duplicate detection", `
          <ol style="margin:6px 0 0;padding-left:18px;font-size:12.5px;line-height:1.55">
            <li>Export your file from your bank, app, or website (CSV, OFX, QFX, GPX, or TCX).</li>
            <li>On iPhone, tap <strong>Share → Save to Files</strong> (iCloud Drive or <em>On My iPhone → Downloads</em>).</li>
            <li>Open LifeLedger → tap <strong>⇪ Import Files</strong> below (or <strong>More → Data, Reports &amp; Everything → Import Files</strong>).</li>
            <li>Pick the importer type, select the file from Files, review the preview (duplicates are auto-flagged!), and confirm.</li>
          </ol>`],
        ["banks", "🏦 Banks & Credit Cards (CSV / OFX / QFX)", "Exact export steps for Chase, BofA, Capital One, Wells Fargo, Citi, Discover & Amex", `
          <ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px;line-height:1.55">
            <li><strong>Chase:</strong> Sign in on web (Safari Desktop Mode) → Account → <em>Download account activity</em> → choose <strong>CSV</strong> or <strong>QFX</strong>.</li>
            <li><strong>Capital One:</strong> Account → <em>Download transactions</em> → select date range → <strong>CSV</strong>.</li>
            <li><strong>Bank of America:</strong> Account → <em>Download</em> → choose <strong>Microsoft Excel / CSV</strong> or <strong>Quicken (QFX)</strong>.</li>
            <li><strong>Wells Fargo:</strong> Account → <em>Download Account Activity</em> → <strong>CSV</strong> or <strong>QFX</strong>.</li>
            <li><strong>Discover / Amex / Citi:</strong> Statements &amp; Activity → <em>Export / Download</em> → <strong>CSV</strong>.</li>
            <li><em>Tip:</em> Most bank mobile apps hide CSV export — open the bank's website in Safari if you don't see Download.</li>
          </ul>`],
        ["budget", "📊 Budgeting & 401(k) / Brokerage Apps", "Mint, Monarch, YNAB, Rocket Money, Fidelity, Vanguard, Schwab & Robinhood", `
          <ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px;line-height:1.55">
            <li><strong>Mint archive / Monarch / YNAB / Rocket Money:</strong> Settings → <em>Export Data / Transactions (CSV)</em>. Import via <strong>Bank / Transactions CSV</strong>.</li>
            <li><strong>Fidelity / Vanguard / Schwab / Empower (401k):</strong> Activity &amp; Orders / Balances → <em>Download CSV</em>. Best imported on <strong>Desktop → 401(k)</strong> (syncs to your phone automatically!).</li>
            <li><strong>Robinhood:</strong> Account → <em>Reports &amp; Statements</em> → Account Statements / CSV activity export.</li>
          </ul>`],
        ["running", "🏃 Running & GPS (Garmin, Strava, Apple Health)", "Getting GPX, TCX, and CSV workouts into LifeLedger", `
          <ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px;line-height:1.55">
            <li><strong>Garmin Connect:</strong> Open the run on <em>connect.garmin.com</em> → tap the ⚙️ gear icon → <strong>Export to GPX</strong> or <strong>Export to TCX</strong> (or Activities list → <em>Export CSV</em>).</li>
            <li><strong>Strava:</strong> Open an activity on web → <code>⋯</code> → <strong>Export GPX</strong>. For full history: Settings → My Account → <em>Download or Delete Your Account → Request Your Archive</em>.</li>
            <li><strong>Apple Health:</strong> Apple's raw <code>export.xml</code> is huge and not ideal for phones — use <strong>Strava</strong>, <strong>Garmin</strong>, or <strong>HealthFit</strong> to export clean GPX/CSV runs.</li>
          </ul>`],
        ["udisc", "🥏 Disc Golf (UDisc CSV)", "Export every scorecard and hole score from UDisc", `
          <ol style="margin:6px 0 0;padding-left:18px;font-size:12.5px;line-height:1.55">
            <li>Open the <strong>UDisc</strong> app → tap <strong>More</strong> (bottom right).</li>
            <li>Tap <strong>Scorecards → Export Scorecards to CSV</strong> (email or Save to Files).</li>
            <li>Import with <strong>UDisc CSV</strong> inside LifeLedger — players, pars, courses &amp; duplicates are detected automatically.</li>
          </ol>`],
        ["gig", "🚗 Gig Work (Stride & Spark Driver)", "Mileage logs, expenses & weekly earnings", `
          <ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px;line-height:1.55">
            <li><strong>Stride:</strong> Open Stride → <em>Tax Summary / Reports</em> → <strong>Send Me My Report (CSV)</strong> → save the attached CSV to Files and import via <strong>Stride CSV</strong>.</li>
            <li><strong>Spark Driver:</strong> Spark doesn't offer a built-in CSV export — record weekly earnings quickly in <strong>Today / Work</strong> (or turn on the Spark reminder in Check-In settings).</li>
          </ul>`],
        ["privacy", "🔒 External Server, E2EE & Metadata Privacy", "Exactly what leaves your device vs what never leaves", `
          <div style="font-size:12.5px;line-height:1.55;margin-top:6px">
            <p style="margin:0 0 6px"><strong>Yes — this mobile app accesses an external server</strong> (<code>${esc(window.location.host)}</code>) to load its web files and sync snapshots. Your data stays <strong>local on your phone</strong> unless you sync.</p>
            <p style="margin:0 0 6px"><strong>Always encrypted before upload:</strong> Whether you know the server admin or not, all personal records, accounts, notes, and vault items are encrypted on-device with <strong>AES-256-GCM</strong> before leaving your phone.</p>
            <ul style="margin:0;padding-left:18px">
              <li><strong>Server CAN see (metadata only):</strong> Username, account role/status, IP address, login/sync timestamps, device names, and total encrypted size.</li>
              <li><strong>Server can NEVER see:</strong> Balances, transactions, notes, meds, vault passwords, encryption passphrase, or your decryption key.</li>
              <li><strong>Want zero external server at all?</strong> Use LifeLedger Desktop in local-only mode.</li>
            </ul>
          </div>`],
        ["push", "🔔 Notifications & Closed-App Push Explained", "Real iPhone closed-app push via pywebpush (VAPID/APNs) + offline .ics alarms", `
          <div style="font-size:12.5px;line-height:1.55;margin-top:6px">
            <p style="margin:0 0 6px"><strong>How closed-app iPhone alerts work:</strong> Normal JavaScript timers stop when iOS closes a PWA, so LifeLedger now supports real <strong>W3C Web Push (VAPID via Apple APNs / Google FCM)</strong> using optional <code>pywebpush</code> on your Sync Server.</p>
            <ul style="margin:0;padding-left:18px">
              <li><strong>iPhone requirement:</strong> Add LifeLedger via <strong>Safari → Share → Add to Home Screen</strong> (iOS 16.4+), open it from the icon, then tap <strong>Enable Closed-App Push</strong> in <em>Settings → Check-In &amp; Notifications</em>.</li>
              <li><strong>Server setup:</strong> Run <code>./install-server.sh</code> (Linux/macOS) or <code>install-server.bat</code> (Windows) to auto-install Python, Git CLI, and <code>pywebpush</code>. VAPID keys auto-generate locally with <code>0600</code> permissions.</li>
              <li><strong>Zero-knowledge guarantee:</strong> Only generic wake-up text and server/admin alerts are sent through APNs/FCM — never your balances, transactions, notes, or decryption keys.</li>
              <li><strong>Offline backup option:</strong> Tap <strong>Export iPhone Alarms (.ics)</strong> anytime for recurring local Lock Screen &amp; Apple Watch reminders without any server.</li>
            </ul>
          </div>`],
        ["mobile_backup", "💾 Mobile-Only Offline Backups & Browser Risks", "Why saving a JSON copy matters if you don't use Desktop sync", `
          <div style="font-size:12.5px;line-height:1.55;margin-top:6px">
            <p style="margin:0 0 6px">If you use LifeLedger <strong>only on your phone</strong>, your data lives inside the browser's encrypted <code>IndexedDB</code> storage (plus encrypted sync blobs if enabled).</p>
            <ul style="margin:0;padding-left:18px">
              <li><strong>Why offline backups matter:</strong> Clearing Safari/browser website data, removing the Home Screen icon, losing your phone, or forgetting both your passphrase &amp; 24-word recovery key can erase cached website data.</li>
              <li><strong>iPhone tip:</strong> Always install via <strong>Safari → Share → Add to Home Screen</strong>. Plain browser tabs can be evicted by iOS Safari after ~7 days of inactivity.</li>
              <li><strong>How to back up in 5 seconds:</strong> Open <em>Settings → Account &amp; Security → Export Offline JSON Backup</em>, then choose <strong>Save to Files</strong>.</li>
            </ul>
          </div>`],
        ["bank_sync_teller", "🏦 Automatic Bank Sync (Teller.io)", "3-step setup, Basic vs Advanced, and transfer matching", `
          <div style="font-size:12.5px;line-height:1.55;margin-top:6px">
            <p style="margin:0 0 6px"><strong>Easiest way:</strong> Connect your bank once on <strong>Desktop</strong> (<em>Settings → Bank Sync</em>). Transactions encrypt locally and show up here automatically via E2EE sync.</p>
            <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:5px">
              <li><strong>Directly on Phone (Mode B Stateless Proxy):</strong> If your sync server host enabled Teller in <code>.env</code>, open <em>Settings → Bank Sync → ＋ Add a Bank</em>. No bank password or token is ever stored on the server (JSON passes through RAM during sync).</li>
              <li><strong>Edit &amp; Relink:</strong> Tap <em>✎ Edit</em> on any bank card to rename it, toggle accounts, tap <em>+ Add Missing</em>, or paste a fresh token if your bank requests 2FA.</li>
              <li><strong>Automatic Transfer Matching:</strong> Checking outflows &amp; credit card payments (±4 days, opposite sign) link as <strong>⇄ Transfer</strong> so they never double-count in 30d income, spending, or categories.</li>
            </ul>
          </div>`],
        ["email_app_passwords", "📧 Email App Passwords (Gmail, iCloud, Outlook…)", "Step-by-step setup to connect email services safely (Desktop &amp; Mobile Mail)", `
          <div style="font-size:12.5px;line-height:1.55;margin-top:6px">
            <p style="margin:0 0 6px">Most email providers block your regular login password for IMAP/SMTP apps. Create a dedicated <strong>App Password</strong> instead (requires 2-Step Verification / 2FA):</p>
            <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px">
              <li><strong>Gmail / Google Workspace:</strong> Turn on 2-Step Verification → open <code>myaccount.google.com/apppasswords</code> → create a password named <em>LifeLedger</em> → paste the 16-letter code (IMAP: <code>imap.gmail.com:993</code>).</li>
              <li><strong>iCloud Mail (Apple):</strong> Sign in at <code>account.apple.com</code> → <em>Sign-In and Security → App-Specific Passwords</em> → generate a code (IMAP: <code>imap.mail.me.com:993</code>).</li>
              <li><strong>Yahoo Mail:</strong> Open <code>login.yahoo.com/account/security</code> → <em>Generate and manage app passwords</em> → copy the code (IMAP: <code>imap.mail.yahoo.com:993</code>).</li>
              <li><strong>Outlook / Hotmail / Live:</strong> Open <code>account.live.com/proofs/AppPassword</code> (personal accounts may disable basic IMAP passwords and require OAuth2; Microsoft 365 work accounts may need admin IMAP enabled).</li>
              <li><strong>Proton Mail:</strong> Requires the official <strong>Proton Mail Bridge</strong> app running locally on your computer (<code>127.0.0.1</code> IMAP <code>1143</code> / SMTP <code>1025</code>).</li>
              <li><strong>Fastmail:</strong> <em>Settings → Privacy &amp; Security → App Passwords → New App Password</em> (enable IMAP &amp; SMTP).</li>
              <li><strong>Zoho Mail:</strong> <em>My Account → Security → App Passwords</em> (enable IMAP Access in Zoho Mail settings).</li>
            </ul>
            <p style="margin:8px 0 0" class="m-muted">Note: App Passwords work in both Desktop Mail and Mobile Mail (when the sync server enables <code>MAIL_PROXY_ENABLED=1</code>). Credentials stay client-encrypted with AES-256-GCM and are never stored on the server.</p>
          </div>`],
        ["faq", "🛠 Troubleshooting & Recovery FAQ", "Sync conflicts, recovery key, offline queue & cache fixes", `
          <ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px;line-height:1.55">
            <li><strong>Sync Conflict?</strong> Another device uploaded a newer revision first. Pull the latest snapshot or review changes before pushing so nothing gets overwritten silently.</li>
            <li><strong>Forgot passphrase?</strong> Use your <strong>24-word Recovery Key</strong> on the Unlock screen — without either, zero-knowledge encryption means nobody (not even the admin) can recover your data.</li>
            <li><strong>Server Unreachable?</strong> Keep using LifeLedger normally! Edits stay saved &amp; queued locally and upload when the server returns.</li>
            <li><strong>UI looks stale after an update?</strong> Open <em>Account &amp; Security → Check Update</em>, then swipe-close and reopen the app.</li>
          </ul>`],
      ];
      const shown = q ? guides.filter(([, title, desc, html]) => (title + " " + desc + " " + html).toLowerCase().includes(q)) : guides;
      return `${backToSettings}
        <div class="m-card" style="padding:12px">
          <input class="m-input" id="m-help-search" placeholder="Search guides (Chase, UDisc, Stride, push, privacy…)" value="${esc(state.helpSearch || "")}" style="min-height:40px" />
          <div class="m-btn-row" style="margin-top:8px">
            <button type="button" class="m-btn primary sm" id="btn-help-open-imp">⇪ Open Importer</button>
            <button type="button" class="m-btn sm" data-more-sub="checkin_notif">🔔 Alerts Setup</button>
          </div>
        </div>
        ${shown.map(([id, title, desc, html]) => `
          <details class="m-card" style="padding:12px 14px" ${q || id === "import_how" ? "open" : ""}>
            <summary style="cursor:pointer;list-style:none">
              <div style="font-size:14px;font-weight:700">${title}</div>
              <div class="m-muted" style="font-size:11.5px;margin-top:2px">${esc(desc)}</div>
            </summary>
            <div style="border-top:1px solid var(--border-subtle);margin-top:8px;padding-top:6px">${html}</div>
          </details>`).join("") || `<div class="m-card"><div class="m-muted" style="font-size:12.5px">No help guides matched "${esc(q)}".</div></div>`}
        <div class="m-muted" style="text-align:center;font-size:11.5px;margin-top:4px">LifeLedger Mobile <strong>v${PWA_VERSION}</strong> • Zero-Knowledge E2EE</div>`;
    }

    // Root More tab — Desktop-parity categorized hub with instant search, List/Grid toggle & collapsible zones
    const moreView = readPref("more_view", "list") === "grid" ? "grid" : "list";
    const openZones = new Set(readJsonPref("more_open_zones", ["daily", "money", "tools"]) || []);
    const showJoint = sFlag("feature_joint_enabled") !== "false";
    const angerOn = readPref("anger_enabled", "0") === "1" || sFlag("feature_anger_enabled") === "true";
    const hunterOn = readPref("hunter_enabled", "0") === "1" || sFlag("feature_hunter_enabled") === "true";
    const fm = getFitnessMode();
    const noWork = state.focus === "no_workout";
    const moreZones = [
      {
        id: "daily", ico: "☀", label: "Daily Hub",
        items: [
          !isTabDisabled("today") && { ico: "☀", title: "Today / My Day", sub: "Daily snapshot & priorities", attr: 'data-m-tab="today"', kws: "today overview home my day dashboard" },
          !isTabDisabled("checkin") && { ico: "✓", title: "Daily Check-In", sub: "Meds, shifts, bills, vitals & mood", attr: 'data-m-tab="checkin"', kws: "daily check in checkin sleep meds mood" },
          !isTabDisabled("calendar") && { ico: "📅", title: "Calendar", sub: "Monthly bills, shifts & reminders", attr: 'data-m-tab="calendar"', kws: "calendar month schedule events dates" },
          !isTabDisabled("planner") && { ico: "🗓", title: "7-Day Planner", sub: "Rolling agenda across life", attr: 'data-m-tab="planner"', kws: "planner week agenda upcoming" },
          !isTabDisabled("tasks") && { ico: "☑", title: "Reminders & Tasks", sub: "To-dos, due dates & quick checks", attr: 'data-m-tab="tasks"', kws: "tasks reminders todo checklist" },
          !isTabDisabled("routines") && { ico: "🔁", title: "Routines", sub: "Chores, habits & timers", attr: 'data-m-tab="routines"', kws: "routines habits chores timers" },
          !isTabDisabled("shopping") && { ico: "🛒", title: "Shopping List", sub: "Aisles, checklist & checkout", attr: 'data-m-tab="shopping"', kws: "shopping grocery list buy" },
          { ico: "✎", title: "Notes", sub: `${tbl("notes").length} saved note(s)`, attr: 'data-more-sub="notes"', kws: "notes scratchpad journal memos" },
          isDevMobileMailEnabled() && !isTabDisabled("mail") && { ico: "✉", title: "Mail (Dev Beta)", sub: `${tbl("email_accounts").length} account(s) • Stateless relay`, attr: 'data-m-tab="mail"', kws: "mail email inbox send compose reply imap smtp gmail icloud" },
        ].filter(Boolean),
      },
      {
        id: "money", ico: "◈", label: "Money & Wealth",
        items: [
          !isTabDisabled("money") && { ico: "◈", title: "Money & Accounts", sub: "Balances, transactions & transfers", attr: 'data-m-tab="money"', kws: "money finance accounts transactions debts checking credit card" },
          !isTabDisabled("bills") && { ico: "↻", title: "Bills & Subscriptions", sub: "Upcoming recurring charges", attr: 'data-m-tab="bills"', kws: "bills subscriptions recurring autopay" },
          !isTabDisabled("goals") && { ico: "◎", title: "Savings Goals", sub: "Targets, progress & top-ups", attr: 'data-m-tab="goals"', kws: "goals savings emergency fund" },
          !isTabDisabled("invest") && { ico: "📈", title: "IRAs, Stocks & 401(k)", sub: "Portfolio, retirement & credit", attr: 'data-m-tab="invest"', kws: "invest ira stocks 401k retirement portfolio" },
          { ico: "★", title: "Credit Monitoring", sub: `${tbl("credit_scores").length} score snapshot(s)`, attr: 'data-more-open-tbl="credit_scores" data-more-open-tbl-lbl="Credit Monitoring"', kws: "credit score monitoring fico utilization" },
          { ico: "🏦", title: "Bank Sync (Free • Plaid)", sub: `${getMobilePlaidEnrs().length + getMobileTellerEnrs().length} bank(s) connected`, attr: 'data-more-sub="bank_sync"', kws: "bank sync plaid free trial automatic connect chase amex teller legacy" },
        ].filter(Boolean),
      },
      {
        id: "work", ico: "💼", label: "Work & Taxes",
        items: [
          !isTabDisabled("work") && { ico: "💼", title: "Jobs, Shifts & Spark", sub: "Paystubs, schedule, PTO & gig pay", attr: 'data-m-tab="work"', kws: "work jobs paystubs shifts pto time off spark walmart gig" },
          { ico: "§", title: "Tax Center & Summary", sub: "Live YTD gross, withheld & rate", attr: 'data-more-open-tax="1"', kws: "taxes tax center estimator withheld w2 1099 spark" },
        ].filter(Boolean),
      },
      {
        id: "life", ico: "🎓", label: "Life & School",
        items: [
          !isTabDisabled("school") && { ico: "🎓", title: "School & Assignments", sub: "Semesters, classes & due dates", attr: 'data-m-tab="school"', kws: "school college classes semesters assignments homework" },
          !isTabDisabled("vehicles") && { ico: "🚗", title: "Vehicles & Upkeep", sub: "Odometer, gas & maintenance", attr: 'data-m-tab="vehicles"', kws: "vehicles cars odometer maintenance oil gas" },
          { ico: "◷", title: "Home & Appointments", sub: `${tbl("appointments").length} scheduled item(s)`, attr: 'data-more-open-tbl="appointments" data-more-open-tbl-lbl="Upkeep & Appointments"', kws: "appointments upkeep home dentist doctor" },
              showJoint && { ico: "👥", title: "Household & Shared", sub: `${tbl("household_members").length} member(s) • Local or linked online`, attr: 'id="btn-more-joint"', kws: "household joint family shared linked accounts" },
          showJoint && { ico: "🔗", title: "Linked Online Accounts", sub: "Connect separate logins on this sync server", attr: 'id="btn-more-links"', kws: "linked online accounts partner server household" },
        ].filter(Boolean),
      },
      {
        id: "health", ico: "♥", label: "Health & Hobbies",
        items: [
          !isTabDisabled("wellness") && { ico: "♥", title: "Health & Wellness", sub: "Sleep, vitals, water, steps & mood", attr: 'data-m-tab="wellness"', kws: "health wellness sleep water steps weight mood" },
          !isTabDisabled("meds") && { ico: "💊", title: "Medications", sub: "Due today, AM/PM & refill logs", attr: 'data-m-tab="meds"', kws: "meds medications pills prescriptions refill" },
          !noWork && fm !== "running_only" && { ico: "💪", title: fm === "combined" ? "Workouts & Running" : "Workouts", sub: fm === "combined" ? "Strength, cardio, runs, shoes & PBs" : "Strength & cardio logs", attr: 'data-m-tab="workouts"', kws: "workouts gym lifting cardio exercise" },
          !noWork && !isTabDisabled("run_log") && fm !== "workouts_only" && fm !== "combined" && { ico: "🏃", title: "Running Log", sub: "Runs, shoes, buddies & PBs", attr: 'data-m-tab="run_log"', kws: "running run log pace miles strava garmin shoes" },
          !noWork && !isTabDisabled("dg_rounds") && { ico: "🥏", title: "Disc Golf", sub: "Rounds, courses, bag & stats", attr: 'data-m-tab="dg_rounds"', kws: "disc golf rounds udisc courses bag scorecards" },
          angerOn && { ico: "🧘", title: "Anger Management", sub: "Pause timer, reframe & logs", attr: 'data-more-open-anger="1"', kws: "anger management breathing calm log" },
          hunterOn && { ico: "🕵️", title: "Hunter Tracker", sub: "Lore, ETA translator & chaos log", attr: 'data-more-open-hunter="1"', kws: "hunter tracker lore chaos spark electrician" },
        ].filter(Boolean),
      },
      {
        id: "tools", ico: "🔐", label: "Tools & Security",
        items: [
          { ico: "🔐", title: "Safe & Vault", sub: "Encrypted notes, docs & warranties", attr: 'data-more-open-vault="safe"', kws: "safe vault encrypted documents ids warranties" },
          { ico: "🔑", title: "Passwords", sub: "Encrypted login manager", attr: 'data-more-open-vault="password"', kws: "passwords logins vault keychain" },
          { ico: "💽", title: "My Data & Storage", sub: "Exact breakdown, cache locations, backups & quota", attr: 'data-m-tab="mydata"', kws: "my data storage cache indexeddb localstorage backups quota space breakdown" },
          !isTabDisabled("analytics") && { ico: "📊", title: "Analytics & Insights", sub: "Charts, trends & storage usage", attr: 'data-m-tab="analytics"', kws: "analytics charts reports trends storage" },
          { ico: "🗂", title: "Data & CSV Imports", sub: "Browse tables & import files", attr: 'data-more-sub="data"', kws: "data import csv json backup udisc stride" },
          isDevEverythingTabEnabled() && !isTabDisabled("everything") && { ico: "∞", title: "Everything Archive", sub: "Search across all records", attr: 'data-m-tab="everything"', kws: "everything all records search archive" },
        ].filter(Boolean),
      },
      {
        id: "system", ico: "⚙", label: "System & Settings",
        items: [
          { ico: "⚙", title: "All Settings", sub: `Themes, alerts, sync & v${PWA_VERSION}`, attr: 'data-more-sub="settings"', kws: "settings preferences rules options" },
          { ico: "🧭", title: "Layouts & 1–8 Bottom Tabs", sub: `${curPreset.label} • Bar style & hidden tabs`, attr: 'data-more-sub="focus"', kws: "layouts bottom bar 8 tabs nav reorder hide" },
          { ico: "🎨", title: "Appearance & Mobile Layout", sub: "Phone density, themes & colors", attr: 'data-more-sub="appearance"', kws: "appearance theme mobile layout roomy dense colors" },
          { ico: "🔒", title: "Account, Sync & 2FA", sub: "Mode A/B, TOTP, recovery & backup", attr: 'data-more-sub="account"', kws: "account sync 2fa totp email otp recovery backup" },
          ...(isServerAdmin() ? [{ ico: "🛠", title: "Server Updates & Admin", sub: "Update server, restart & toggles", attr: 'data-more-sub="server_admin"', kws: "admin server update git cloud zip restart mail relay mobile access" }] : []),
          { ico: "❓", title: "Help & Guides", sub: "CSVs, app passwords & FAQ", attr: 'data-more-sub="help"', kws: "help guide faq app password csv" },
        ],
      },
    ];
    window.__llMoreSearchItems = moreZones.flatMap((z) => z.items.map((it) => ({ ...it, zone: z.label })));
    const mq = (state.moreSearch || "").trim().toLowerCase();
    const renderItem = (it) => moreView === "grid"
      ? `<button type="button" class="m-more-tile" ${it.attr}><span class="ico">${it.ico}</span><span class="lbl">${esc(it.title)}</span><span class="sub">${esc(it.sub)}</span></button>`
      : `<button type="button" class="m-menu-row" ${it.attr}><span class="m-menu-ico">${it.ico}</span><span class="m-menu-main"><div class="m-menu-title">${esc(it.title)}</div><div class="m-menu-sub">${esc(it.sub)}</div></span><span class="m-menu-chev">›</span></button>`;
    const renderSearchMatches = () => {
      if (!mq) return "";
      const terms = mq.split(/\s+/).filter(Boolean);
      const hits = window.__llMoreSearchItems.filter((it) => terms.every((t) => (it.title + " " + it.sub + " " + it.kws + " " + it.zone).toLowerCase().includes(t)));
      if (!hits.length) return `<div class="m-card"><div class="m-search-empty">No sections matched "${esc(state.moreSearch.trim())}".</div></div>`;
      return moreView === "grid"
        ? `<div class="m-card" style="padding:6px"><div class="m-more-grid">${hits.map(renderItem).join("")}</div></div>`
        : `<div class="m-menu-group">${hits.map(renderItem).join("")}</div>`;
    };
    return `
      <div class="m-more-toolbar">
        <input class="m-input" type="search" id="m-more-search" placeholder="Search all features (mail, tax, vault, meds…)" value="${esc(state.moreSearch || "")}" autocomplete="off" />
        <div class="m-more-view-tog" role="group" aria-label="More section view">
          <button type="button" class="${moreView === "list" ? "active" : ""}" data-more-view="list" title="List view">≡</button>
          <button type="button" class="${moreView === "grid" ? "active" : ""}" data-more-view="grid" title="Tile grid view">⊞</button>
        </div>
      </div>
      <div class="m-more-jump-bar">
        ${moreZones.map((z) => `<button type="button" class="m-chip" data-more-jump-zone="${z.id}">${z.ico} ${esc(z.label.split(" ")[0])}</button>`).join("")}
      </div>
      <div id="m-more-search-results">${renderSearchMatches()}</div>
      <div id="m-more-zones-wrap" style="display:${mq ? "none" : "flex"};flex-direction:column;gap:10px">
        ${moreZones.map((z) => `
          <details class="m-more-zone" id="m-zone-${z.id}" data-more-zone-det="${z.id}" ${openZones.has(z.id) ? "open" : ""}>
            <summary>
              <span class="m-more-zone-left"><span>${z.ico}</span><span>${esc(z.label)}</span></span>
              <span class="m-more-zone-cnt">${z.items.length} ▾</span>
            </summary>
            <div class="m-more-zone-body">
              ${moreView === "grid" ? `<div class="m-more-grid">${z.items.map(renderItem).join("")}</div>` : `<div class="m-menu-group">${z.items.map(renderItem).join("")}</div>`}
            </div>
          </details>
        `).join("")}
      </div>
      ${state.versionWarning ? `<div class="m-banner warn" style="margin-top:8px;font-size:12px">ℹ️ ${esc(state.versionWarning)}</div>` : ""}
      <div class="m-muted" style="text-align:center;font-size:11.5px;margin-top:4px">LifeLedger Mobile <strong>v${PWA_VERSION}</strong> • Full Desktop Parity</div>
    `;
  }

  function openMobileTaxSummarySheet() {
    const yr = new Date().getFullYear();
    const yrStr = String(yr);
    const paystubs = tbl("paystubs").filter((p) => String(p.pay_date || p.date || "").startsWith(yrStr));
    const spark = tbl("spark_shifts").filter((s) => String(s.date || "").startsWith(yrStr));
    const grossPay = paystubs.reduce((s, p) => s + Number(p.gross_pay || 0), 0);
    const fedTax = paystubs.reduce((s, p) => s + Number(p.federal_tax || 0), 0);
    const stateTax = paystubs.reduce((s, p) => s + Number(p.state_tax || 0), 0);
    const ficaTax = paystubs.reduce((s, p) => s + Number(p.social_security || 0) + Number(p.medicare || 0), 0);
    const netPay = paystubs.reduce((s, p) => s + Number(p.net_pay || 0), 0);
    const gigGross = spark.reduce((s, r) => s + Number(r.earnings || r.total_pay || r.amount || 0), 0);
    const totWithheld = fedTax + stateTax + ficaTax;
    const effRate = grossPay > 0 ? ((totWithheld / grossPay) * 100).toFixed(1) : "0.0";
    openSheet(`
      <h3>§ Tax Summary (${yr})</h3>
      <div class="m-muted" style="font-size:12px">Computed live from your local synced paystubs &amp; Spark/gig shifts. For full federal bracket projections, open Desktop → Taxes.</div>
      <div class="m-card" style="padding:12px;gap:6px">
        <div class="m-row"><span class="m-sec">W-2 Gross Pay (${paystubs.length} stub${paystubs.length === 1 ? "" : "s"})</span><strong class="m-num">${money(grossPay)}</strong></div>
        <div class="m-row"><span class="m-sec">Federal / State / FICA Withheld</span><strong class="m-num m-neg">${money(totWithheld)}</strong></div>
        <div class="m-row"><span class="m-sec">Effective Withholding Rate</span><strong class="m-num">${effRate}%</strong></div>
        <div class="m-row"><span class="m-sec">W-2 Net Take-Home</span><strong class="m-num m-pos">${money(netPay)}</strong></div>
        <div class="m-row"><span class="m-sec">Gig / Spark Gross (${spark.length} shift${spark.length === 1 ? "" : "s"})</span><strong class="m-num">${money(gigGross)}</strong></div>
        <div class="m-row"><span class="m-sec">Est. 15–22% Set-Aside for Gig</span><strong class="m-num">${money(gigGross * 0.2)}</strong></div>
      </div>
      <button type="button" class="m-btn primary" id="m-tax-close">Done</button>
    `);
    document.getElementById("m-tax-close").onclick = closeSheet;
  }

  /* ---------------- Mobile Mail (Zero-Storage Stateless Relay + mailto Fallback) ---------------- */

  const MAIL_PRESETS = {
    gmail: { label: "Gmail", imap_host: "imap.gmail.com", imap_port: 993, smtp_host: "smtp.gmail.com", smtp_port: 465 },
    icloud: { label: "iCloud Mail", imap_host: "imap.mail.me.com", imap_port: 993, smtp_host: "smtp.mail.me.com", smtp_port: 587 },
    outlook: { label: "Outlook / 365", imap_host: "outlook.office365.com", imap_port: 993, smtp_host: "smtp.office365.com", smtp_port: 587 },
    yahoo: { label: "Yahoo Mail", imap_host: "imap.mail.yahoo.com", imap_port: 993, smtp_host: "smtp.mail.yahoo.com", smtp_port: 465 },
    fastmail: { label: "Fastmail", imap_host: "imap.fastmail.com", imap_port: 993, smtp_host: "smtp.fastmail.com", smtp_port: 465 },
    zoho: { label: "Zoho Mail", imap_host: "imap.zoho.com", imap_port: 993, smtp_host: "smtp.zoho.com", smtp_port: 465 },
    gmx: { label: "GMX Mail", imap_host: "imap.gmx.com", imap_port: 993, smtp_host: "mail.gmx.com", smtp_port: 465 },
    custom: { label: "Custom TLS", imap_host: "", imap_port: 993, smtp_host: "", smtp_port: 465 },
  };
  const MAIL_CACHE_KEY = "ll_m_mail_cache_v1";
  let _mailPwCache = {}; // RAM ONLY: accountId -> decrypted App Password
  let _mailCacheMem = null; // Async-hydrated IndexedDB mirror for 0ms reads
  let _mailCacheReady = false;

  async function hydrateMailCacheFromIdb() {
    try {
      if (Store.getMailCache) {
        const idb = await Store.getMailCache();
        if (idb && typeof idb === "object") {
          _mailCacheMem = idb;
          _mailCacheReady = true;
          return _mailCacheMem;
        }
      }
    } catch {}
    // Migrate legacy localStorage cache into IndexedDB once
    try {
      const raw = localStorage.getItem(MAIL_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          _mailCacheMem = parsed;
          if (Store.setMailCache) Store.setMailCache(parsed).catch(() => {});
          try { localStorage.removeItem(MAIL_CACHE_KEY); } catch {}
          _mailCacheReady = true;
          return _mailCacheMem;
        }
      }
    } catch {}
    _mailCacheMem = { folders: {}, lists: {}, bodies: {}, bodyOrder: [] };
    _mailCacheReady = true;
    return _mailCacheMem;
  }

  function isMailCacheEnabled() { return readPref("mail_save_local", "0") === "1"; }
  function isMailAutoImagesEnabled() { return readPref("mail_auto_images", "0") === "1"; }
  function readMailCache() {
    if (_mailCacheMem && typeof _mailCacheMem === "object") return _mailCacheMem;
    if (!_mailCacheReady) hydrateMailCacheFromIdb().catch(() => {});
    try { const raw = localStorage.getItem(MAIL_CACHE_KEY); if (raw) { _mailCacheMem = JSON.parse(raw); return _mailCacheMem; } } catch {}
    return { folders: {}, lists: {}, bodies: {}, bodyOrder: [] };
  }
  function writeMailCache(obj) {
    _mailCacheMem = obj;
    if (Store.setMailCache) {
      Store.setMailCache(obj).catch(() => {});
    } else {
      try { localStorage.setItem(MAIL_CACHE_KEY, JSON.stringify(obj)); } catch {}
    }
  }
  function clearLocalMailCache() {
    _mailCacheMem = { folders: {}, lists: {}, bodies: {}, bodyOrder: [] };
    try { localStorage.removeItem(MAIL_CACHE_KEY); } catch {}
    if (Store.clearMailCache) Store.clearMailCache().catch(() => {});
    state.mailShowingCached = false;
  }
  function countLocalCachedMail() {
    const c = readMailCache();
    const listsCnt = Object.values(c.lists || {}).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
    const bodyCnt = Object.keys(c.bodies || {}).length;
    return { listsCnt, bodyCnt };
  }
  function loadCachedListForActive() {
    if (!isMailCacheEnabled()) return false;
    const acc = getActiveMailAccount();
    if (!acc) return false;
    const folder = state.mailFolder || "INBOX";
    const c = readMailCache();
    if (Array.isArray(c.folders && c.folders[acc.id])) state.mailFolders = c.folders[acc.id];
    const key = `${acc.id}|${folder}`;
    if (Array.isArray(c.lists && c.lists[key])) {
      state.mailMessages = c.lists[key];
      state.mailShowingCached = true;
      return true;
    }
    return false;
  }
  function prepareEmailHtml(rawHtml, allowRemote) {
    const src = String(rawHtml || "");
    if (!src) return { html: "", blockedCount: 0 };
    if (allowRemote) return { html: src, blockedCount: 0 };
    let blockedCount = 0;
    const safe = src.replace(/(<img\b[^>]*?)\bsrc\s*=\s*(["'])\s*https?:\/\/[^"']*\2/gi, (_, pre) => {
      blockedCount += 1;
      return `${pre}data-blocked-img="1" alt="[Image blocked]"`;
    });
    return { html: safe, blockedCount };
  }

  function lockMailSession() {
    _mailPwCache = {};
    if (MailCrypto) MailCrypto.lock();
    state.mailMessages = [];
    state.mailFolders = [];
    state.mailShowingCached = false;
    state.mailErr = "";
  }

  async function fetchMailProxyConfig() {
    try {
      const r = await api("/api/mail-proxy/config");
      state.mailProxyInfo = r || { enabled: false };
    } catch {
      state.mailProxyInfo = { enabled: false };
    }
    return state.mailProxyInfo;
  }

  function getActiveMailAccount() {
    const accs = tbl("email_accounts").filter((a) => a.is_enabled !== 0 && a.is_enabled !== false);
    if (!accs.length) return null;
    const hit = accs.find((a) => String(a.id) === String(state.mailAccId));
    return hit || accs[0];
  }

  function isAcctLinkedMail(acc) {
    if (MailCrypto && MailCrypto.isAccountLinked) return MailCrypto.isAccountLinked(acc);
    return Boolean(acc && (acc.cred_enc_mode === "account_dek" || String(acc.cred_salt || "").startsWith("account_dek:")));
  }

  async function getMailCredsForAccount(acc) {
    if (!acc) throw new Error("No email account selected.");
    let pw = _mailPwCache[acc.id];
    if (!pw) {
      if (isAcctLinkedMail(acc)) {
        const ah = Crypto && Crypto.getRuntimeKey ? Crypto.getRuntimeKey() : null;
        if (!ah || !ah.dek || !MailCrypto || !MailCrypto.decryptSecretWithAccountKey) {
          throw new Error("Unlock your Online Account to access this linked mail account.");
        }
        pw = await MailCrypto.decryptSecretWithAccountKey(acc, ah.dek);
        _mailPwCache[acc.id] = pw;
      } else if (acc.cred_enc_mode === "passphrase" && acc.cred_salt && Store.getMailKeys && MailCrypto && MailCrypto.decryptSecretWithKey) {
        const sk = (MailCrypto.getSessionSaltKey && MailCrypto.getSessionSaltKey(acc.cred_salt)) || ((await Store.getMailKeys())[acc.cred_salt] || {}).key;
        if (sk) {
          pw = await MailCrypto.decryptSecretWithKey(acc, sk);
          MailCrypto.setSessionSaltKey(acc.cred_salt, sk);
          _mailPwCache[acc.id] = pw;
        }
      }
      if (!pw) {
        if (!MailCrypto || !MailCrypto.isUnlocked()) throw new Error("Unlock Mail with your Mail Master Passphrase first.");
        pw = await MailCrypto.decryptSecret(acc);
        _mailPwCache[acc.id] = pw;
      }
    }
    return {
      imap_host: acc.imap_host,
      imap_port: Number(acc.imap_port || 993),
      smtp_host: acc.smtp_host,
      smtp_port: Number(acc.smtp_port || 465),
      username: acc.username || acc.email_address,
      password: pw,
      from_address: acc.email_address,
      display_name: acc.display_name || "",
      signature: acc.signature || "",
    };
  }

  async function tryAutoUnlockMobileMail() {
    if (!MailCrypto) return false;
    const accs = tbl("email_accounts").filter((a) => a.is_enabled !== 0 && a.is_enabled !== false && a.cred_ciphertext);
    if (!accs.length) return false;
    const ah = Crypto && Crypto.getRuntimeKey ? Crypto.getRuntimeKey() : null;
    const savedKeys = Store.getMailKeys ? await Store.getMailKeys() : {};
    let count = 0;
    for (const acc of accs) {
      if (_mailPwCache[acc.id]) { count++; continue; }
      try {
        if (isAcctLinkedMail(acc) && ah && ah.dek && MailCrypto.decryptSecretWithAccountKey) {
          _mailPwCache[acc.id] = await MailCrypto.decryptSecretWithAccountKey(acc, ah.dek);
          count++;
        } else if (!isAcctLinkedMail(acc) && acc.cred_salt && savedKeys[acc.cred_salt] && savedKeys[acc.cred_salt].key && MailCrypto.decryptSecretWithKey) {
          _mailPwCache[acc.id] = await MailCrypto.decryptSecretWithKey(acc, savedKeys[acc.cred_salt].key);
          MailCrypto.setSessionSaltKey(acc.cred_salt, savedKeys[acc.cred_salt].key);
          count++;
        }
      } catch {}
    }
    return count > 0;
  }

  function isMobileMailUnlocked() {
    return Boolean((MailCrypto && MailCrypto.isUnlocked()) || Object.keys(_mailPwCache).length > 0);
  }

  async function refreshMobileMail() {
    const acc = getActiveMailAccount();
    if (!acc) return;
    if (!state.mailProxyInfo || !state.mailProxyInfo.enabled) return;
    if (!isMobileMailUnlocked()) {
      const ok = await tryAutoUnlockMobileMail();
      if (!ok) return;
    }
    state.mailBusy = true;
    state.mailErr = "";
    safeBgRender();
    try {
      const creds = await getMailCredsForAccount(acc);
      const [fRes, mRes] = await Promise.all([
        api("/api/mail-proxy/folders", { method: "POST", body: JSON.stringify(creds) }).catch(() => null),
        api("/api/mail-proxy/messages", { method: "POST", body: JSON.stringify({ ...creds, folder: state.mailFolder || "INBOX", limit: 25, search: state.mailSearch || "", unread_only: Boolean(state.mailUnreadOnly) }) }),
      ]);
      if (fRes && Array.isArray(fRes.folders)) state.mailFolders = fRes.folders;
      state.mailMessages = (mRes && mRes.messages) || [];
      state.mailTotal = Number((mRes && mRes.total) || state.mailMessages.length);
      state.mailShowingCached = false;
      if (isMailCacheEnabled() && !state.mailSearch && !state.mailUnreadOnly) {
        const mc = readMailCache();
        mc.folders = mc.folders || {}; mc.lists = mc.lists || {};
        mc.folders[acc.id] = state.mailFolders;
        mc.lists[`${acc.id}|${state.mailFolder || "INBOX"}`] = state.mailMessages.slice(0, 120);
        writeMailCache(mc);
      }
    } catch (err) {
      state.mailErr = err.message || "Could not load emails.";
    } finally {
      state.mailBusy = false;
      if (state.tab === "mail") safeBgRender();
    }
  }

  async function openMailUnlockSheet(onUnlocked) {
    state.mailManuallyLocked = false;
    const autoOk = await tryAutoUnlockMobileMail();
    const activeAcc = getActiveMailAccount();
    if (autoOk && (!activeAcc || _mailPwCache[activeAcc.id])) {
      toast("Mail unlocked automatically! ✓");
      if (onUnlocked) onUnlocked();
      else refreshMobileMail();
      return;
    }
    if (activeAcc && isAcctLinkedMail(activeAcc)) {
      const ah = Crypto && Crypto.getRuntimeKey ? Crypto.getRuntimeKey() : null;
      openSheet(`
        <h3>🔗 Mail Linked to Online Account</h3>
        <div class="m-muted" style="font-size:12.5px">${ah && ah.dek ? "This mail account is linked to your Online Account key, but it could not be decrypted with the current key. If you rotated or reset your Online Account key, tap <strong>Edit Account</strong> and re-save your App Password once." : "This mail account is linked to your Online Account key. Unlock your Online Account and Mail opens automatically with zero extra password."}</div>
        <button type="button" class="m-btn primary" id="m-mu-cancel">OK</button>
      `);
      document.getElementById("m-mu-cancel").onclick = closeSheet;
      return;
    }
    openSheet(`
      <h3>🔓 Unlock Mobile Mail</h3>
      <div class="m-muted" style="font-size:12px">Enter your <strong>Mail Master Passphrase</strong> (the same one used on Desktop). Decrypted App Passwords stay strictly in volatile RAM and wipe when you lock Mail or LifeLedger.</div>
      <div id="m-mu-err" class="m-banner err hidden"></div>
      <form id="m-mu-form" style="display:flex;flex-direction:column;gap:10px">
        <div class="m-field"><label>Mail Master Passphrase (min 4 chars)</label><input class="m-input" type="password" name="passphrase" required minlength="4" autocomplete="current-password" /></div>
        <label class="m-toggle-row" style="padding:2px 0;min-height:auto;font-size:12px"><input type="checkbox" class="m-row-check" name="remember_mail_key" id="m-mu-rem" /><span>Remember key on this phone (non-extractable local key)</span></label>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="m-mu-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">Unlock Mail</button>
        </div>
        <button type="button" class="m-btn sm" id="m-mu-forget">Forget saved Mail keys</button>
      </form>
    `);
    document.getElementById("m-mu-cancel").onclick = closeSheet;
    const fgM = document.getElementById("m-mu-forget");
    if (fgM) fgM.onclick = async () => { if (Store.clearMailKeys) await Store.clearMailKeys(); toast("Cleared saved Mail keys from this phone."); };
    document.getElementById("m-mu-form").onsubmit = async (e) => {
      e.preventDefault();
      const pw = e.target.passphrase.value;
      const remember = Boolean(e.target.remember_mail_key && e.target.remember_mail_key.checked);
      const errEl = document.getElementById("m-mu-err");
      errEl.classList.add("hidden");
      try {
        MailCrypto.setSessionPassphrase(pw);
        const acc = getActiveMailAccount();
        if (acc && acc.cred_ciphertext) {
          const dec = await MailCrypto.decryptSecret(acc);
          _mailPwCache[acc.id] = dec;
          if (remember && Store.setMailKey && MailCrypto.deriveMailKey && acc.cred_salt) {
            const mk = await MailCrypto.deriveMailKey(pw, acc.cred_salt, acc.cred_iters);
            await Store.setMailKey(acc.cred_salt, mk, acc.cred_iters);
            MailCrypto.setSessionSaltKey(acc.cred_salt, mk);
          }
        }
        closeSheet();
        toast("Mail unlocked in RAM ✓");
        if (onUnlocked) onUnlocked();
        else refreshMobileMail();
      } catch (err) {
        MailCrypto.lock();
        errEl.textContent = err.message || "Incorrect Mail Master Passphrase.";
        errEl.classList.remove("hidden");
      }
    };
  }

  function openMailAccountSheet(existingAcc) {
    const ah = Crypto && Crypto.getRuntimeKey ? Crypto.getRuntimeKey() : null;
    const hasAcctKey = Boolean(ah && ah.dek);
    if (!hasAcctKey && !isMobileMailUnlocked()) {
      openMailUnlockSheet(() => openMailAccountSheet(existingAcc));
      return;
    }
    const a = existingAcc || { provider: "gmail", imap_host: "imap.gmail.com", imap_port: 993, smtp_host: "smtp.gmail.com", smtp_port: 465, label: "", email_address: "", display_name: "", signature: "", cred_enc_mode: hasAcctKey ? "account_dek" : "passphrase" };
    const defMode = isAcctLinkedMail(a) || (hasAcctKey && !existingAcc) ? "account_dek" : "passphrase";
    openSheet(`
      <h3>${existingAcc ? "✎ Edit Mail Account" : "＋ Add Mail Account"}</h3>
      <div class="m-muted" style="font-size:11.5px">Your App Password is encrypted client-side (AES-256-GCM) before saving or syncing. Need an App Password? Check <strong>Help → Email App Passwords</strong>.</div>
      <div id="m-ma-err" class="m-banner err hidden"></div>
      <form id="m-ma-form" style="display:flex;flex-direction:column;gap:9px">
        ${hasAcctKey ? `
          <div style="background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.35);border-radius:10px;padding:9px 10px;display:flex;flex-direction:column;gap:6px;font-size:12px">
            <label class="m-toggle-row" style="padding:0;min-height:auto;gap:8px"><input type="radio" name="cred_mode_choice" value="account_dek" ${defMode === "account_dek" ? "checked" : ""} /><span><strong>🔗 Link to Online Account Key</strong> (unlocks automatically when signed in!)</span></label>
            <label class="m-toggle-row" style="padding:0;min-height:auto;gap:8px"><input type="radio" name="cred_mode_choice" value="passphrase" ${defMode === "passphrase" ? "checked" : ""} /><span><strong>🔑 Separate Mail Master Passphrase</strong></span></label>
          </div>
        ` : `<input type="hidden" name="cred_mode_choice" value="passphrase" />`}
        <div id="m-ma-pass-wrap" class="${defMode === "account_dek" ? "hidden" : ""}" style="display:flex;flex-direction:column;gap:6px">
          ${!(MailCrypto && MailCrypto.isUnlocked()) ? `<div class="m-field"><label>Mail Master Passphrase (min 4 chars)</label><input class="m-input" type="password" name="master_passphrase" placeholder="Set or enter Mail Master Passphrase" autocomplete="off" /></div>` : ""}
          <label class="m-toggle-row" style="padding:2px 0;min-height:auto;font-size:12px"><input type="checkbox" class="m-row-check" name="remember_mail_key" id="m-ma-rem" /><span>Remember key on this phone (non-extractable local key)</span></label>
        </div>
        <div class="m-field"><label>Provider</label><select class="m-select" name="provider" id="m-ma-prov">${Object.entries(MAIL_PRESETS).map(([k, p]) => `<option value="${k}" ${a.provider === k ? "selected" : ""}>${esc(p.label)}</option>`).join("")}</select></div>
        <div class="m-field"><label>Label</label><input class="m-input" name="label" value="${esc(a.label || "")}" placeholder="Personal Gmail" required /></div>
        <div class="m-field"><label>Email Address</label><input class="m-input" type="email" name="email_address" value="${esc(a.email_address || "")}" placeholder="you@gmail.com" required /></div>
        <div class="m-field"><label>${existingAcc ? "App Password (leave blank to keep)" : "App Password"}</label><input class="m-input" type="password" name="app_password" ${existingAcc ? "" : "required"} autocomplete="off" placeholder="16-char App Password" /></div>
        <div class="m-grid-2">
          <div class="m-field"><label>IMAP Host</label><input class="m-input" name="imap_host" id="m-ma-ih" value="${esc(a.imap_host || "")}" required /></div>
          <div class="m-field"><label>IMAP Port</label><select class="m-select" name="imap_port" id="m-ma-ip"><option value="993" ${Number(a.imap_port) === 993 ? "selected" : ""}>993 (SSL)</option><option value="143" ${Number(a.imap_port) === 143 ? "selected" : ""}>143 (STARTTLS)</option></select></div>
        </div>
        <div class="m-grid-2">
          <div class="m-field"><label>SMTP Host</label><input class="m-input" name="smtp_host" id="m-ma-sh" value="${esc(a.smtp_host || "")}" required /></div>
          <div class="m-field"><label>SMTP Port</label><select class="m-select" name="smtp_port" id="m-ma-sp"><option value="465" ${Number(a.smtp_port) === 465 ? "selected" : ""}>465 (SSL)</option><option value="587" ${Number(a.smtp_port) === 587 ? "selected" : ""}>587 (STARTTLS)</option></select></div>
        </div>
        <div class="m-field"><label>Signature (optional)</label><input class="m-input" name="signature" value="${esc(a.signature || "")}" placeholder="Sent from LifeLedger" /></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="m-ma-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">${existingAcc ? "Save Changes" : "Add Account"}</button>
        </div>
        ${existingAcc ? `<button type="button" class="m-btn danger sm" id="m-ma-del" style="width:100%">Delete This Account</button>` : ""}
      </form>
    `);
    document.getElementById("m-ma-cancel").onclick = closeSheet;
    const maFormEl = document.getElementById("m-ma-form");
    maFormEl.querySelectorAll('input[name="cred_mode_choice"]').forEach((r) => {
      r.onchange = () => {
        const picked = maFormEl.querySelector('input[name="cred_mode_choice"]:checked')?.value || "passphrase";
        const pwWrap = document.getElementById("m-ma-pass-wrap");
        if (pwWrap) pwWrap.classList.toggle("hidden", picked !== "passphrase");
      };
    });
    document.getElementById("m-ma-prov").onchange = (ev) => {
      const p = MAIL_PRESETS[ev.target.value];
      if (!p || !p.imap_host) return;
      document.getElementById("m-ma-ih").value = p.imap_host;
      document.getElementById("m-ma-ip").value = String(p.imap_port);
      document.getElementById("m-ma-sh").value = p.smtp_host;
      document.getElementById("m-ma-sp").value = String(p.smtp_port);
    };
    const delBtn = document.getElementById("m-ma-del");
    if (delBtn) delBtn.onclick = async () => {
      if (!confirm(`Remove "${existingAcc.label}" from LifeLedger?`)) return;
      const arr = ensureTable("email_accounts");
      const idx = arr.findIndex((r) => String(r.id) === String(existingAcc.id));
      if (idx >= 0) arr.splice(idx, 1);
      delete _mailPwCache[existingAcc.id];
      closeSheet();
      await commitLocalEdit("Mail account removed.");
    };
    document.getElementById("m-ma-form").onsubmit = async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("m-ma-err");
      errEl.classList.add("hidden");
      try {
        const fd = new FormData(e.target);
        const appPw = String(fd.get("app_password") || "").trim();
        let env = existingAcc ? {
          cred_enc_mode: existingAcc.cred_enc_mode, cred_salt: existingAcc.cred_salt,
          cred_iters: existingAcc.cred_iters, cred_iv: existingAcc.cred_iv, cred_ciphertext: existingAcc.cred_ciphertext,
        } : null;
        if (appPw) {
          const pickedMode = e.target.querySelector('input[name="cred_mode_choice"]:checked')?.value || "passphrase";
          const remember = Boolean(e.target.remember_mail_key && e.target.remember_mail_key.checked);
          if (pickedMode === "account_dek") {
            if (!ah || !ah.dek || !MailCrypto.encryptSecretWithAccountKey) throw new Error("Unlock your Online Account first to link this mail account.");
            env = await MailCrypto.encryptSecretWithAccountKey(appPw, ah.dek, ah.user_id);
          } else {
            const mp = String(fd.get("master_passphrase") || "").trim();
            if (!MailCrypto.isUnlocked()) {
              if (mp.length < 4) throw new Error("Enter a Mail Master Passphrase (min 4 chars) or link to your Online Account.");
              MailCrypto.setSessionPassphrase(mp);
            }
            env = await MailCrypto.encryptSecret(appPw, mp || undefined);
            if (remember && mp && Store.setMailKey && MailCrypto.deriveMailKey && env.cred_salt) {
              const mk = await MailCrypto.deriveMailKey(mp, env.cred_salt, env.cred_iters);
              await Store.setMailKey(env.cred_salt, mk, env.cred_iters);
              MailCrypto.setSessionSaltKey(env.cred_salt, mk);
            }
          }
        }
        if (!env || !env.cred_ciphertext) throw new Error("App Password is required.");
        const arr = ensureTable("email_accounts");
        const rec = {
          id: existingAcc ? existingAcc.id : nextId(arr),
          label: String(fd.get("label") || "").trim(),
          email_address: String(fd.get("email_address") || "").trim(),
          display_name: existingAcc ? (existingAcc.display_name || "") : "",
          provider: String(fd.get("provider") || "custom"),
          imap_host: String(fd.get("imap_host") || "").trim(),
          imap_port: Number(fd.get("imap_port") || 993),
          imap_tls: Number(fd.get("imap_port") || 993) === 143 ? "starttls" : "ssl",
          smtp_host: String(fd.get("smtp_host") || "").trim(),
          smtp_port: Number(fd.get("smtp_port") || 465),
          smtp_tls: Number(fd.get("smtp_port") || 465) === 587 ? "starttls" : "ssl",
          username: String(fd.get("email_address") || "").trim(),
          signature: String(fd.get("signature") || "").trim(),
          color_hex: "#3b82f6",
          is_default: existingAcc ? existingAcc.is_default : (arr.length === 0 ? 1 : 0),
          is_enabled: 1,
          ...env,
          sort_order: existingAcc ? (existingAcc.sort_order || 0) : arr.length,
          updated_at: new Date().toISOString(),
        };
        if (existingAcc) {
          const i = arr.findIndex((r) => String(r.id) === String(existingAcc.id));
          if (i >= 0) arr[i] = { ...arr[i], ...rec };
        } else {
          rec.created_at = rec.updated_at;
          arr.push(rec);
        }
        if (appPw) _mailPwCache[rec.id] = appPw;
        state.mailAccId = rec.id;
        closeSheet();
        await commitLocalEdit(existingAcc ? "Mail account updated ✓" : "Mail account added ✓");
        refreshMobileMail();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove("hidden");
      }
    };
  }

  function openMailComposeSheet(prefill = {}) {
    const accs = tbl("email_accounts").filter((a) => a.is_enabled !== 0 && a.is_enabled !== false);
    const active = getActiveMailAccount();
    const relayOn = Boolean(state.mailProxyInfo && state.mailProxyInfo.enabled);
    openSheet(`
      <h3>✉ ${prefill.in_reply_to ? "Reply" : "Compose Email"}</h3>
      <div id="m-mc-err" class="m-banner err hidden"></div>
      <form id="m-mc-form" style="display:flex;flex-direction:column;gap:9px">
        ${accs.length ? `<div class="m-field"><label>From</label><select class="m-select" name="acc_id">${accs.map((a) => `<option value="${esc(a.id)}" ${active && String(a.id) === String(active.id) ? "selected" : ""}>${esc(a.label)} (${esc(a.email_address)})</option>`).join("")}</select></div>` : ""}
        <div class="m-field"><label>To</label><input class="m-input" name="to" required value="${esc(prefill.to || "")}" placeholder="recipient@example.com" /></div>
        <div class="m-field"><label>Cc (optional)</label><input class="m-input" name="cc" value="${esc(prefill.cc || "")}" placeholder="cc@example.com" /></div>
        <div class="m-field"><label>Subject</label><input class="m-input" name="subject" value="${esc(prefill.subject || "")}" placeholder="Subject" /></div>
        <div class="m-field"><label>Message</label><textarea class="m-textarea" name="body" rows="6" placeholder="Write your message…">${esc(prefill.body || "")}</textarea></div>
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="m-mc-mailto">Open in Mail App</button>
          <button type="submit" class="m-btn primary" id="m-mc-send" ${relayOn && accs.length ? "" : "disabled"}>${relayOn ? "Send Email" : "Relay Off"}</button>
        </div>
        ${!relayOn ? `<div class="m-muted" style="font-size:11px">Server Mail Relay is OFF — enable <strong>Mobile Mail Relay Control</strong> in your Server Admin Console (<code>/</code>). Tap <strong>Open in Mail App</strong> to send immediately via iPhone Mail.</div>` : ""}
      </form>
    `);
    document.getElementById("m-mc-mailto").onclick = () => {
      const f = document.getElementById("m-mc-form");
      const to = encodeURIComponent(f.to.value.trim());
      const subj = encodeURIComponent(f.subject.value.trim());
      const body = encodeURIComponent(f.body.value);
      window.location.href = `mailto:${to}?subject=${subj}&body=${body}`;
    };
    document.getElementById("m-mc-form").onsubmit = async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("m-mc-err");
      const btn = document.getElementById("m-mc-send");
      errEl.classList.add("hidden");
      btn.disabled = true; btn.textContent = "Sending…";
      try {
        const fd = new FormData(e.target);
        const acc = tbl("email_accounts").find((x) => String(x.id) === String(fd.get("acc_id"))) || active;
        if (!isMobileMailUnlocked()) {
          const ok = await tryAutoUnlockMobileMail();
          if (!ok) {
            btn.disabled = false; btn.textContent = "Send Email";
            openMailUnlockSheet(() => openMailComposeSheet(prefill));
            return;
          }
        }
        const creds = await getMailCredsForAccount(acc);
        const res = await api("/api/mail-proxy/send", {
          method: "POST",
          body: JSON.stringify({
            ...creds,
            to: String(fd.get("to") || "").trim(),
            cc: String(fd.get("cc") || "").trim(),
            subject: String(fd.get("subject") || "").trim(),
            body: String(fd.get("body") || ""),
            in_reply_to: prefill.in_reply_to || "",
          }),
        });
        closeSheet();
        toast(res.message || "Email sent ✓");
      } catch (err) {
        errEl.textContent = err.message || "Send failed.";
        errEl.classList.remove("hidden");
        btn.disabled = false; btn.textContent = "Send Email";
      }
    };
  }

  async function openMailMessageSheet(uid) {
    const acc = getActiveMailAccount();
    if (!acc) return;
    const folder = state.mailFolder || "INBOX";
    const bodyKey = `${acc.id}|${folder}|${uid}`;
    let msg = null;
    let fromCache = false;
    if (isMailCacheEnabled()) {
      const mc = readMailCache();
      if (mc.bodies && mc.bodies[bodyKey]) {
        msg = mc.bodies[bodyKey];
        fromCache = true;
      }
    }
    if (!msg) {
      openSheet(`<h3>✉ Loading message…</h3><div class="m-muted">Fetching via stateless TLS relay…</div>`);
    }
    try {
      let creds = null;
      if (!msg) {
        creds = await getMailCredsForAccount(acc);
        const res = await api("/api/mail-proxy/message", {
          method: "POST",
          body: JSON.stringify({ ...creds, folder, uid: String(uid) }),
        });
        msg = res.message || {};
        if (isMailCacheEnabled() && JSON.stringify(msg).length < 750000) {
          const mc = readMailCache();
          mc.bodies = mc.bodies || {}; mc.bodyOrder = Array.isArray(mc.bodyOrder) ? mc.bodyOrder : [];
          mc.bodies[bodyKey] = msg;
          mc.bodyOrder = mc.bodyOrder.filter((k) => k !== bodyKey);
          mc.bodyOrder.push(bodyKey);
          while (mc.bodyOrder.length > 120) {
            const oldest = mc.bodyOrder.shift();
            if (oldest) delete mc.bodies[oldest];
          }
          writeMailCache(mc);
        }
      }
      const ensureCreds = async () => {
        if (!creds) creds = await getMailCredsForAccount(acc);
        return creds;
      };
      let viewHtml = Boolean(msg.html);
      let allowRemoteImgs = isMailAutoImagesEnabled();
      const renderMsgSheet = () => {
        const prepared = prepareEmailHtml(msg.html || "", allowRemoteImgs);
        openSheet(`
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <h3 style="margin:0;font-size:15.5px;line-height:1.3">${esc(msg.subject || "(No subject)")}</h3>
            ${msg.html ? `<button type="button" class="m-pill neutral" style="border:none;cursor:pointer;flex-shrink:0" id="m-mr-tog">${viewHtml ? "Text" : "HTML"}</button>` : ""}
          </div>
          <div class="m-muted" style="font-size:11.5px;line-height:1.4">
            <strong>From:</strong> ${esc(msg.from || "")}${fromCache ? ` • <span class="m-pill neutral" style="font-size:9.5px">Cached</span>` : ""}<br/>
            <strong>Date:</strong> ${esc(msg.date || "")}
            ${msg.attachments && msg.attachments.length ? `<br/><strong>Attachments:</strong> ${msg.attachments.map((at) => esc(at.filename)).join(", ")}` : ""}
          </div>
          ${viewHtml && msg.html && prepared.blockedCount > 0 ? `<button type="button" class="m-btn sm" id="m-mr-load-imgs" style="width:100%">🖼 Load ${prepared.blockedCount} Remote Image${prepared.blockedCount === 1 ? "" : "s"}</button>` : ""}
          ${viewHtml && msg.html
            ? `<iframe class="m-mail-frame" sandbox="" srcdoc="${esc(prepared.html)}" title="Email body"></iframe>`
            : `<div class="m-mail-plain">${esc(msg.text || "(Empty message)")}</div>`}
          <div class="m-btn-row">
            <button type="button" class="m-btn primary sm" id="m-mr-reply">↩ Reply</button>
            <button type="button" class="m-btn sm" id="m-mr-read">${msg.seen ? "Mark Unread" : "Mark Read"}</button>
          </div>
          <div class="m-btn-row">
            <button type="button" class="m-btn sm" id="m-mr-star">${msg.flagged ? "☆ Unstar" : "★ Star"}</button>
            <button type="button" class="m-btn danger sm" id="m-mr-del">🗑 Delete</button>
          </div>
        `);
        const tog = document.getElementById("m-mr-tog");
        if (tog) tog.onclick = () => { viewHtml = !viewHtml; renderMsgSheet(); };
        const liBtn = document.getElementById("m-mr-load-imgs");
        if (liBtn) liBtn.onclick = () => { allowRemoteImgs = true; renderMsgSheet(); };
        document.getElementById("m-mr-reply").onclick = () => {
          openMailComposeSheet({
            to: msg.from || "",
            subject: (msg.subject || "").toLowerCase().startsWith("re:") ? msg.subject : `Re: ${msg.subject || ""}`,
            in_reply_to: msg.message_id || "",
            body: `\n\n--- On ${msg.date || ""}, ${msg.from || ""} wrote:\n`,
          });
        };
        document.getElementById("m-mr-read").onclick = async () => {
          try {
            const c = await ensureCreds();
            const act = msg.seen ? "mark_unread" : "mark_read";
            await api("/api/mail-proxy/flag", { method: "POST", body: JSON.stringify({ ...c, folder: state.mailFolder || "INBOX", uid: String(uid), action: act }) });
            msg.seen = !msg.seen; toast(msg.seen ? "Marked read." : "Marked unread."); renderMsgSheet(); refreshMobileMail();
          } catch (err) { toast(err.message || "Unlock Mail first.", true); }
        };
        document.getElementById("m-mr-star").onclick = async () => {
          try {
            const c = await ensureCreds();
            const act = msg.flagged ? "unstar" : "star";
            await api("/api/mail-proxy/flag", { method: "POST", body: JSON.stringify({ ...c, folder: state.mailFolder || "INBOX", uid: String(uid), action: act }) });
            msg.flagged = !msg.flagged; toast(msg.flagged ? "Starred ★" : "Unstarred."); renderMsgSheet(); refreshMobileMail();
          } catch (err) { toast(err.message || "Unlock Mail first.", true); }
        };
        document.getElementById("m-mr-del").onclick = async () => {
          if (!confirm("Delete this email from the server?")) return;
          try {
            const c = await ensureCreds();
            await api("/api/mail-proxy/flag", { method: "POST", body: JSON.stringify({ ...c, folder: state.mailFolder || "INBOX", uid: String(uid), action: "delete" }) });
            closeSheet(); toast("Email deleted."); refreshMobileMail();
          } catch (err) { toast(err.message || "Unlock Mail first.", true); }
        };
      };
      renderMsgSheet();
    } catch (err) {
      openSheet(`<h3>✉ Error</h3><div class="m-banner err">${esc(err.message || "Failed to load message.")}</div><button type="button" class="m-btn" id="m-mr-close">Close</button>`);
      document.getElementById("m-mr-close").onclick = closeSheet;
    }
  }

  function renderMailTab() {
    if (!isDevMobileMailEnabled()) {
      return `
        <div class="m-card" style="gap:10px">
          <div class="m-card-title"><span>✉ Mobile Mail Client</span><span class="m-pill amber">Developer Mode</span></div>
          <div class="m-row-sub">The Mobile Mail client (IMAP/SMTP read, compose, reply, HTML sandbox, opt-in phone cache) is currently tucked inside <strong>Developer Mode</strong> while we test it. Enable it below to add it to <strong>More → Daily Hub</strong> and jump right in.</div>
          <div class="m-btn-row">
            <button type="button" class="m-btn primary" id="btn-m-mail-enable-dev">Enable Mail (Dev Mode)</button>
            <button type="button" class="m-btn" id="btn-m-mail-open-dev">🛠 Developer Mode</button>
          </div>
        </div>`;
    }
    if (state.mailProxyInfo === undefined) {
      state.mailProxyInfo = null;
      fetchMailProxyConfig().then(() => { if (state.tab === "mail") safeBgRender(); });
    }
    const accs = tbl("email_accounts").filter((a) => a.is_enabled !== 0 && a.is_enabled !== false);
    const active = getActiveMailAccount();
    const relayOn = Boolean(state.mailProxyInfo && state.mailProxyInfo.enabled);
    const unlocked = isMobileMailUnlocked();
    if (!unlocked && !state.mailManuallyLocked && accs.length && !state.mailBusy) {
      tryAutoUnlockMobileMail().then((ok) => { if (ok && state.tab === "mail") { safeBgRender(); if (relayOn) refreshMobileMail(); } });
    }
    const cacheOn = isMailCacheEnabled();
    const autoImgs = isMailAutoImagesEnabled();
    if (cacheOn && accs.length && (!state.mailMessages || !state.mailMessages.length) && !state.mailBusy) {
      loadCachedListForActive();
    }
    const cacheStats = countLocalCachedMail();
    const folders = state.mailFolders && state.mailFolders.length ? state.mailFolders : [{ name: "INBOX" }];
    const msgs = state.mailMessages || [];
    return `
      <details class="m-notice-details">
        <summary><span>✉ Zero-Storage Mail Relay Notice</span><span>▾</span></summary>
        Mobile browsers can't open raw IMAP/SMTP sockets directly. Toggle <strong>Mobile Mail Relay</strong> in your Server Admin Dashboard (or set <code>MAIL_PROXY_ENABLED=1</code> in <code>.env</code>). Requests run over TLS-only ports (SSRF-protected) with zero disk storage or logging on the server.
      </details>
      <div class="m-card">
        <div class="m-card-title">
          <span>✉ Mail</span>
          <span class="m-pill ${relayOn ? "green" : "amber"}">${state.mailProxyInfo === null ? "Checking…" : relayOn ? "Relay Ready" : "Relay Off"}</span>
        </div>
        <div class="m-btn-row">
          <button type="button" class="m-btn primary sm" id="btn-m-mail-compose">✎ Compose</button>
          <button type="button" class="m-btn sm" id="btn-m-mail-add-acc">＋ Account</button>
          ${unlocked ? `<button type="button" class="m-btn sm" id="btn-m-mail-lock">🔒 Lock</button>` : ""}
        </div>
        ${accs.length ? `
          <div class="m-mail-acc-bar">
            ${accs.map((a) => `<button type="button" class="m-chip ${active && String(a.id) === String(active.id) ? "active" : ""}" data-m-mail-acc="${esc(a.id)}">${esc(a.label || a.email_address)}</button>`).join("")}
            ${active ? `<button type="button" class="m-chip" id="btn-m-mail-edit-acc">✎ Edit</button>` : ""}
          </div>
        ` : `<div class="m-muted" style="font-size:12.5px">No mail accounts added yet. Add one here or sync your Desktop mail accounts via E2EE!</div>`}
        <details class="m-details-card">
          <summary><span>⚙ Mail Options (Cache &amp; Images)</span><span class="m-pill neutral">▾</span></summary>
          <div class="m-details-body">
            <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="mail_auto_images" ${autoImgs ? "checked" : ""} /><span><strong>Auto-load remote images</strong> in HTML mail (makes emails look right; senders may detect opens)</span></label>
            <label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-pref-tog="mail_save_local" ${cacheOn ? "checked" : ""} /><span><strong>Save mail locally on this phone</strong> (instant loading to reduce delay, never uploaded to sync server; max 80 headers/folder &amp; 25 bodies)</span></label>
            ${cacheOn ? `<div class="m-banner warn" style="font-size:11px;line-height:1.4">⚠ <strong>Local Storage Risks:</strong> Cached emails sit unencrypted in browser <code>localStorage</code> until cleared, use device storage, and may be evicted by Safari if not installed to Home Screen.</div>` : ""}
            <button type="button" class="m-btn sm" id="btn-m-mail-clear-cache" style="width:100%">🗑 Clear Local Mail Cache (${cacheStats.listsCnt} hdr / ${cacheStats.bodyCnt} body)</button>
          </div>
        </details>
      </div>
      ${!relayOn && state.mailProxyInfo !== null ? `
        <div class="m-card">
          <div class="m-card-title"><span>ℹ Live Inbox Disabled on Server</span></div>
          <div class="m-row-sub">Enable <strong>Mobile Mail Relay Control</strong> in your Server Admin Dashboard (no restart needed) or set <code>MAIL_PROXY_ENABLED=1</code> in <code>.env</code>. Meanwhile, tap <strong>Compose → Open in Mail App</strong> to send via iPhone Mail.</div>
        </div>
      ` : (!msgs.length && accs.length && !unlocked) ? (() => {
        const allLinked = accs.every((a) => isAcctLinkedMail(a));
        return `
        <div class="m-card">
          <div class="m-card-title"><span>${allLinked ? "🔗 Mail Linked to Online Account" : "🔒 Mail Locked"}</span></div>
          <div class="m-row-sub">${allLinked ? "Tap below to unlock automatically with your Online Account key (no separate Mail passphrase needed)." : "Enter your Mail Master Passphrase to decrypt App Passwords in volatile RAM and load your inbox."}</div>
          <button type="button" class="m-btn primary" id="btn-m-mail-unlock">${allLinked ? "🔓 Open Linked Mail" : "🔓 Unlock Mail"}</button>
        </div>`;
      })() : accs.length ? `
        <div class="m-card" style="padding:10px 12px;gap:8px">
          <div class="m-mail-toolbar">
            <select class="m-select" id="sel-m-mail-folder" style="flex:1;min-height:38px">
              ${folders.map((f) => `<option value="${esc(f.name)}" ${(state.mailFolder || "INBOX") === f.name ? "selected" : ""}>${esc(f.name)}</option>`).join("")}
            </select>
            <button type="button" class="m-btn sm ${state.mailUnreadOnly ? "primary" : ""}" id="btn-m-mail-unread">Unread</button>
            <button type="button" class="m-btn sm" id="btn-m-mail-refresh">${state.mailBusy ? "…" : "↻"}</button>
          </div>
          ${state.mailShowingCached ? `<div class="m-muted" style="font-size:11px">💾 Showing cached mail from this phone • Tap ↻ for live updates.</div>` : ""}
          <form id="m-mail-search-form" style="display:flex;gap:6px">
            <input class="m-input" type="search" id="inp-m-mail-search" value="${esc(state.mailSearch || "")}" placeholder="Search subject or sender…" style="min-height:38px" />
            <button type="submit" class="m-btn sm">Go</button>
          </form>
        </div>
        ${state.mailErr ? `<div class="m-banner err">${esc(state.mailErr)}</div>` : ""}
        <div class="m-card" style="padding:0;overflow:hidden">
          ${msgs.length ? msgs.map((m) => `
            <button type="button" class="m-mail-row ${m.seen ? "" : "unread"}" data-m-mail-uid="${esc(m.uid)}">
              <span class="m-mail-dot"></span>
              <span class="m-mail-main">
                <div class="m-mail-top">
                  <span class="m-mail-from">${m.flagged ? "★ " : ""}${esc(m.from || "Unknown")}</span>
                  <span class="m-mail-date">${esc((m.date || "").slice(0, 16))}</span>
                </div>
                <div class="m-mail-subj">${esc(m.subject || "(No subject)")}</div>
              </span>
            </button>`).join("") : `<div class="m-muted" style="padding:18px;text-align:center;font-size:12.5px">${state.mailBusy ? "Loading messages…" : "Tap ↻ to fetch messages from this folder."}</div>`}
        </div>
      ` : ""}
    `;
  }

  function openJointSheet() {
    const mems = tbl("household_members");
    const scopes = tbl("joint_scopes");
    const accs = tbl("accounts");
    const jobs = tbl("jobs");
    const subs = tbl("subscriptions");
    const hhOn = sFlag("feature_joint_enabled") !== "false";
    const hhMode = !hhOn ? "off" : sFlag("household_mode", "local");
    const ownerTag = (tname, id) => {
      const sc = scopes.find((s) => s.table_name === tname && String(s.record_id) === String(id));
      if (!sc) return "";
      if (sc.scope === "joint") return "Shared ✓";
      if (sc.scope === "personal") return "Just Me";
      const mm = mems.find((m) => String(m.id) === String(sc.member_id));
      return mm ? `${mm.emoji || "👤"} ${mm.name}` : "Assigned";
    };
    const renderRowList = (tname, items, subFn, emptyLbl) => items.length
      ? items.map((x) => {
          const lbl = ownerTag(tname, x.id);
          return `<div class="m-row" style="padding:6px 0"><div class="m-row-main"><div class="m-row-title">${esc(x.name || ("#" + x.id))}</div><div class="m-row-sub">${subFn(x)}</div></div><button type="button" class="m-btn ${lbl ? "primary" : ""} sm" style="min-height:30px;padding:2px 10px" data-mj-tog="${tname}|${esc(x.id)}">${lbl ? esc(lbl) : "Assign"}</button></div>`;
        }).join("")
      : `<span class="m-muted" style="font-size:12px">${emptyLbl}</span>`;
    openSheet(`
      <h3>👥 Household &amp; Shared</h3>
      <div class="m-muted" style="font-size:12px">Choose Solo (off), Local Members inside this account, or link separate online logins on the same sync server.</div>
      <div class="m-seg-row" style="flex-wrap:wrap">
        ${[["off", "Off (Solo)"], ["local", "Local"], ["online", "Online"], ["both", "Both"]].map(([k, lbl]) => `<button type="button" class="${hhMode === k ? "active" : ""}" data-mj-mode="${k}">${lbl}</button>`).join("")}
      </div>
      ${hhMode === "off" ? `
        <div class="m-banner warn">Household features are turned off (Solo mode). Your existing members &amp; tags stay safely saved if you re-enable later.</div>
      ` : `
        ${(hhMode === "local" || hhMode === "both") ? `
          <div class="m-an-subhdr">Local Members (${mems.length})</div>
          <form id="mj-add-mem" style="display:flex;gap:6px">
            <input class="m-input" name="name" required placeholder="Member name (e.g. Alex)" style="min-height:40px;flex:1" />
            <input class="m-input" name="split" type="number" min="0" max="100" value="50" style="min-height:40px;width:68px;text-align:center" title="Default share %" />
            <button type="submit" class="m-btn primary sm">+ Add</button>
          </form>
          <div style="display:flex;flex-direction:column;gap:5px">
            ${mems.map((m) => `
              <div class="m-row" style="padding:5px 0">
                <div class="m-row-main"><div class="m-row-title">${esc(m.emoji || "👤")} ${esc(m.name)}${m.is_primary ? " <span class=\"m-muted\" style=\"font-size:10.5px\">(You)</span>" : ""}</div><div class="m-row-sub">${esc(m.role || "Partner")} • Default share ${m.default_split_pct ?? 50}%</div></div>
                <div style="display:flex;gap:4px">
                  <button type="button" class="m-btn sm" style="min-height:28px;padding:2px 8px" data-mj-edit="${esc(m.id)}">✎</button>
                  <button type="button" class="m-btn danger sm" style="min-height:28px;padding:2px 8px" data-mj-del="${esc(m.id)}">×</button>
                </div>
              </div>
            `).join("") || `<span class="m-muted" style="font-size:12px">No local members yet.</span>`}
          </div>
          <div class="m-an-subhdr">Accounts</div>
          <div style="display:flex;flex-direction:column;gap:4px;max-height:130px;overflow-y:auto">${renderRowList("accounts", accs, (a) => money(a.balance), "No accounts yet.")}</div>
          ${subs.length ? `<div class="m-an-subhdr">Bills &amp; Subscriptions</div><div style="display:flex;flex-direction:column;gap:4px;max-height:110px;overflow-y:auto">${renderRowList("subscriptions", subs, (s) => money(s.amount) + " • " + esc(s.frequency || "monthly"), "")}</div>` : ""}
          ${jobs.length ? `<div class="m-an-subhdr">Jobs</div><div style="display:flex;flex-direction:column;gap:4px;max-height:110px;overflow-y:auto">${renderRowList("jobs", jobs, (jb) => esc(jb.role || jb.pay_type || ""), "")}</div>` : ""}
        ` : ""}
        ${(hhMode === "online" || hhMode === "both") ? `
          <button type="button" class="m-btn primary sm" id="mj-open-links" style="margin-top:4px">🔗 Manage Linked Online Accounts</button>
        ` : `<button type="button" class="m-btn sm" id="mj-open-links" style="margin-top:4px">🔗 Link a Separate Online Account</button>`}
      `}
      <button type="button" class="m-btn sm" id="mj-close">Close</button>
    `);
    document.getElementById("mj-close").onclick = closeSheet;
    const linksBtn = document.getElementById("mj-open-links");
    if (linksBtn) linksBtn.onclick = () => openLinkedAccountsSheet();
    document.querySelectorAll("[data-mj-mode]").forEach((b) => {
      b.onclick = async () => {
        const mode = b.dataset.mjMode;
        const st = ensureTable("settings");
        const setKV = (k, v) => {
          const idx = st.findIndex((r) => r.key === k);
          if (idx >= 0) st[idx].value = v;
          else st.push({ key: k, value: v });
        };
        setKV("household_mode", mode);
        setKV("feature_joint_enabled", mode === "off" ? "false" : "true");
        await commitLocalEdit(mode === "off" ? "Household disabled (Solo) ✓" : `Household mode: ${mode} ✓`);
        openJointSheet();
      };
    });
    const addForm = document.getElementById("mj-add-mem");
    if (addForm) addForm.onsubmit = async (e) => {
      e.preventDefault();
      const name = e.target.name.value.trim(); if (!name) return;
      const sp = Math.max(0, Math.min(100, Number(e.target.split.value || 50)));
      const arr = ensureTable("household_members");
      arr.push({ id: nextId(arr), name, role: "Partner", emoji: "👤", color: "#3b82f6", default_split_pct: sp, is_primary: arr.length ? 0 : 1, is_active: 1 });
      await commitLocalEdit(`Added ${name} 👥`);
      openJointSheet();
    };
    document.querySelectorAll("[data-mj-edit]").forEach((b) => {
      b.onclick = () => {
        const m = mems.find((x) => String(x.id) === b.dataset.mjEdit);
        if (!m) return;
        openSheet(`
          <h3>Edit ${esc(m.name)}</h3>
          <form id="mj-ed-f" style="display:flex;flex-direction:column;gap:9px">
            <div class="m-field"><label>Name</label><input class="m-input" name="name" required value="${esc(m.name)}" /></div>
            <div class="m-field"><label>Role</label><select class="m-select" name="role">${["Owner", "Partner", "Family", "Roommate"].map((r) => `<option ${m.role === r ? "selected" : ""}>${r}</option>`).join("")}</select></div>
            <div class="m-field"><label>Default Share %</label><input class="m-input" type="number" min="0" max="100" name="default_split_pct" value="${esc(m.default_split_pct ?? 50)}" /></div>
            <div class="m-btn-row"><button type="button" class="m-btn sm" id="mj-ed-cancel">Cancel</button><button type="submit" class="m-btn primary sm">Save</button></div>
          </form>
        `);
        document.getElementById("mj-ed-cancel").onclick = openJointSheet;
        document.getElementById("mj-ed-f").onsubmit = async (ev) => {
          ev.preventDefault();
          m.name = ev.target.name.value.trim() || m.name;
          m.role = ev.target.role.value;
          m.default_split_pct = Math.max(0, Math.min(100, Number(ev.target.default_split_pct.value || 50)));
          await commitLocalEdit(`Updated ${m.name} ✓`);
          openJointSheet();
        };
      };
    });
    document.querySelectorAll("[data-mj-del]").forEach((b) => {
      b.onclick = async () => {
        if (!confirm("Remove this household member and their personal assignments?")) return;
        const mid = b.dataset.mjDel;
        const arr = ensureTable("household_members");
        const idx = arr.findIndex((x) => String(x.id) === mid);
        if (idx >= 0) arr.splice(idx, 1);
        const scArr = ensureTable("joint_scopes");
        for (let i = scArr.length - 1; i >= 0; i--) {
          if (String(scArr[i].member_id) === mid) scArr.splice(i, 1);
        }
        await commitLocalEdit("Removed member ✓");
        openJointSheet();
      };
    });
    document.querySelectorAll("[data-mj-tog]").forEach((b) => {
      b.onclick = async () => {
        const [tname, rawId] = b.dataset.mjTog.split("|");
        const rid = Number(rawId);
        const arr = ensureTable("joint_scopes");
        const idx = arr.findIndex((s) => s.table_name === tname && Number(s.record_id) === rid);
        if (idx < 0) {
          arr.push({ id: nextId(arr), table_name: tname, record_id: rid, scope: "joint", member_id: null, split_pct: 50 });
        } else if (arr[idx].scope === "joint") {
          arr[idx].scope = "personal";
          arr[idx].member_id = null;
        } else if (arr[idx].scope === "personal" && mems.length >= 1) {
          arr[idx].scope = "member";
          arr[idx].member_id = mems[0].id;
        } else if (arr[idx].scope === "member" && mems.length > 1) {
          const mi = mems.findIndex((m) => String(m.id) === String(arr[idx].member_id));
          if (mi >= 0 && mi + 1 < mems.length) arr[idx].member_id = mems[mi + 1].id;
          else arr.splice(idx, 1);
        } else {
          arr.splice(idx, 1);
        }
        await commitLocalEdit("Updated ownership ✓");
        openJointSheet();
      };
    });
  }

  async function openLinkedAccountsSheet() {
    openSheet(`<h3>🔗 Linked Accounts</h3><div class="m-muted" style="font-size:12px">Loading links from sync server…</div>`);
    let links = [];
    try { const res = await api("/sync/v1/links"); links = res.links || []; }
    catch (err) {
      openSheet(`<h3>🔗 Linked Accounts</h3><div class="m-banner warn">${esc(err.message || "Update Life_Ledger_Server to v1.7.0+ to enable linked accounts.")}</div><button type="button" class="m-btn sm" id="ml-close">Close</button>`);
      document.getElementById("ml-close").onclick = closeSheet;
      return;
    }
    openSheet(`
      <h3>🔗 Linked Accounts</h3>
      <div class="m-muted" style="font-size:12px">Link two separate logins on this same sync server. Shared payloads are encrypted client-side — the server never sees your data.</div>
      <form id="ml-req-form" style="display:flex;gap:6px">
        <input class="m-input" name="username" required placeholder="Partner username" style="min-height:40px" />
        <button type="submit" class="m-btn primary sm">Send Request</button>
      </form>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${links.length ? links.map((l) => `
          <div class="m-row" style="padding:7px 0">
            <div class="m-row-main"><div class="m-row-title">${esc(l.partner_username || "User")} <span class="m-pill ${l.status === "accepted" ? "green" : "amber"}">${esc(l.status)}</span></div><div class="m-row-sub">${esc(l.direction)}</div></div>
            <div style="display:flex;gap:4px">
              ${l.status === "pending" && l.direction === "incoming" ? `<button type="button" class="m-btn primary sm" style="min-height:28px;padding:2px 8px" data-ml-act="accept|${l.id}">Accept</button><button type="button" class="m-btn sm" style="min-height:28px;padding:2px 8px" data-ml-act="reject|${l.id}">Decline</button>` : ""}
              ${l.status !== "revoked" && l.status !== "rejected" ? `<button type="button" class="m-btn danger sm" style="min-height:28px;padding:2px 8px" data-ml-act="revoke|${l.id}">Revoke</button>` : ""}
            </div>
          </div>
        `).join("") : `<div class="m-muted" style="font-size:12px">No linked accounts yet.</div>`}
      </div>
      <button type="button" class="m-btn sm" id="ml-close">Close</button>
    `);
    document.getElementById("ml-close").onclick = closeSheet;
    document.getElementById("ml-req-form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api("/sync/v1/links/request", { method: "POST", body: JSON.stringify({ username: e.target.username.value.trim(), scopes: ["finance", "shopping", "reminders"] }) });
        toast("Link request sent! 🔗");
        openLinkedAccountsSheet();
      } catch (err) { toast(err.message, true); }
    };
    document.querySelectorAll("[data-ml-act]").forEach((b) => {
      b.onclick = async () => {
        const [act, id] = b.dataset.mlAct.split("|");
        try { await api(`/sync/v1/links/${id}/${act}`, { method: "POST", body: "{}" }); toast(`Link ${act}ed.`); openLinkedAccountsSheet(); }
        catch (err) { toast(err.message, true); }
      };
    });
  }

  function openAddAccountSheet(existing = null) {
    const devAll = isDevShowAllFormFields();
    const adv = isAdv();
    const a = existing || { type: "checking", balance: 0, installments_total: null, installments_paid: null, balance_locked: 0 };
    const isSyncLinked = existing ? isMobileAccountSyncLinked(existing.id) : false;
    openSheet(`
      <h3>${existing ? "Edit Account" : "+ Add Account"}</h3>
      <form id="m-acc-form" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Account Type</label>
          <select class="m-select" name="type" id="m-acc-type">
            ${MOBILE_ACCOUNT_TYPES.map(([k, lbl]) => `<option value="${k}" ${a.type === k ? "selected" : ""}>${esc(lbl)}</option>`).join("")}
          </select>
        </div>
        <div class="m-field"><label>Account Name</label><input class="m-input" name="name" value="${esc(a.name || "")}" required placeholder="e.g. Main Checking" /></div>
        <div class="m-field" id="m-acc-inst-wrap"><label id="m-acc-inst-lbl">Institution</label><input class="m-input" name="institution" value="${esc(a.institution || "")}" placeholder="Chase, SoFi, Klarna…" /></div>
        <div class="m-field"><label id="m-acc-bal-lbl">Current Balance ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="balance" value="${esc(a.balance ?? 0)}" required /></div>
        <div class="m-field" id="m-acc-limit-wrap"><label>Credit Limit ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="credit_limit" value="${esc(a.credit_limit ?? "")}" /></div>
        <div class="m-field" id="m-acc-orig-wrap"><label id="m-acc-orig-lbl">Original Loan ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="original_amount" value="${esc(a.original_amount ?? "")}" /></div>
        <div class="m-field" id="m-acc-apr-wrap"><label>APR %</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="apr" value="${esc(a.apr ?? "")}" /></div>
        <div class="m-field" id="m-acc-pmt-wrap"><label id="m-acc-pmt-lbl">Monthly Payment ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="monthly_payment" value="${esc(a.monthly_payment ?? "")}" /></div>
        <div class="m-field" id="m-acc-due-wrap"><label>Due Day (1–31)</label><input class="m-input" type="number" min="1" max="31" name="due_day" value="${esc(a.due_day ?? "")}" /></div>
        <div class="m-field" id="m-acc-ndue-wrap"><label>Next Due Date (Pay in 4)</label><input class="m-input" type="date" name="next_due_date" value="${esc(a.next_due_date || "")}" /></div>
        <div class="m-grid-2" id="m-acc-instm-wrap">
          <div class="m-field"><label>Installments Paid</label><input class="m-input" type="number" name="installments_paid" value="${esc(a.installments_paid ?? "")}" placeholder="0" /></div>
          <div class="m-field"><label>Total Installments</label><input class="m-input" type="number" name="installments_total" value="${esc(a.installments_total ?? (a.type === "pay_in_4" ? 4 : ""))}" placeholder="4" /></div>
        </div>
        <div class="m-field" id="m-acc-tgt-wrap"><label>Savings Goal Target ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="target_amount" value="${esc(a.target_amount ?? "")}" /></div>
        <div class="m-field" id="m-acc-notes-wrap"><label>Notes / Last 4</label><input class="m-input" name="notes" value="${esc(a.notes || "")}" /></div>
        ${existing ? `<label class="m-toggle-row" style="padding:2px 0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" name="balance_locked" id="m-acc-bal-lock" ${Number(a.balance_locked) === 1 ? "checked" : ""} /><span>🔒 Lock balance from bank sync overwrites</span></label>` : ""}
        <div class="m-btn-row">
          <button type="button" class="m-btn" id="m-acc-cancel">Cancel</button>
          <button type="submit" class="m-btn primary">${existing ? "Save Changes" : "Save Account"}</button>
        </div>
      </form>
    `);
    const tySel = document.getElementById("m-acc-type");
    const applyMAccVis = () => {
      const ty = tySel.value;
      const isDebt = LIABILITY_TYPES.has(ty);
      const isInv = ["roth_ira", "traditional_ira", "brokerage", "401k", "crypto"].includes(ty);
      const isLoan = ["student_loan", "car_loan", "loan"].includes(ty);
      const isP4 = ty === "pay_in_4";
      const isCC = ty === "credit_card";
      const isSav = ty === "savings";
      const isCash = ty === "cash";
      document.getElementById("m-acc-bal-lbl").textContent = isDebt ? "Amount Owed ($)" : (isInv ? "Current Value ($)" : "Current Balance ($)");
      document.getElementById("m-acc-inst-lbl").textContent = isP4 ? "Provider (Klarna, Afterpay…)" : (isLoan ? "Lender / Institution" : (isInv ? "Broker / Platform" : "Institution / Bank"));
      document.getElementById("m-acc-orig-lbl").textContent = isP4 ? "Total Purchase Amount ($)" : "Original Loan ($)";
      document.getElementById("m-acc-pmt-lbl").textContent = isP4 ? "Installment Payment ($)" : (isCC ? "Minimum / Monthly Payment ($)" : "Monthly Payment ($)");
      const tog = (id, show) => { const n = document.getElementById(id); if (n) n.classList.toggle("hidden", !show); };
      tog("m-acc-inst-wrap", devAll || !isCash);
      tog("m-acc-limit-wrap", devAll || isCC);
      tog("m-acc-orig-wrap", devAll || isP4 || (isLoan && adv));
      tog("m-acc-apr-wrap", devAll || ((isCC || isLoan) && adv));
      tog("m-acc-pmt-wrap", devAll || isP4 || isLoan || (isCC && adv));
      tog("m-acc-due-wrap", devAll || isCC || isLoan);
      tog("m-acc-ndue-wrap", devAll || isP4);
      tog("m-acc-instm-wrap", devAll || isP4);
      tog("m-acc-tgt-wrap", devAll || isSav);
      tog("m-acc-notes-wrap", devAll || adv || isCash || Boolean(existing && a.notes));
    };
    tySel.onchange = applyMAccVis;
    applyMAccVis();
    const mBalInp = document.querySelector("#m-acc-form input[name='balance']");
    const mLockChk = document.getElementById("m-acc-bal-lock");
    if (existing && isSyncLinked && mBalInp && mLockChk) {
      mBalInp.addEventListener("input", () => {
        if (Math.abs(Number(mBalInp.value || 0) - Number(a.balance || 0)) >= 0.005) mLockChk.checked = true;
      });
    }
    document.getElementById("m-acc-cancel").onclick = closeSheet;
    document.getElementById("m-acc-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const vis = (id) => { const n = document.getElementById(id); return n && !n.classList.contains("hidden"); };
      const numOrNull = (inp) => (inp && inp.value !== "" ? Math.round(Number(inp.value) * 100) / 100 : null);
      const intOrNull = (inp) => (inp && inp.value !== "" ? parseInt(inp.value, 10) : null);
      const nextBal = Math.round(Number(f.balance.value || 0) * 100) / 100;
      const obj = existing ? existing : { id: nextId(ensureTable("accounts")), is_demo: 0, balance_locked: 0 };
      obj.type = f.type.value;
      obj.name = f.name.value.trim();
      obj.balance = nextBal;
      if (devAll || vis("m-acc-inst-wrap")) obj.institution = f.institution.value.trim();
      if (devAll || vis("m-acc-limit-wrap")) obj.credit_limit = numOrNull(f.credit_limit);
      if (devAll || vis("m-acc-orig-wrap")) obj.original_amount = numOrNull(f.original_amount);
      if (devAll || vis("m-acc-apr-wrap")) obj.apr = numOrNull(f.apr);
      if (devAll || vis("m-acc-pmt-wrap")) obj.monthly_payment = numOrNull(f.monthly_payment);
      if (devAll || vis("m-acc-due-wrap")) obj.due_day = intOrNull(f.due_day);
      if (devAll || vis("m-acc-ndue-wrap")) obj.next_due_date = f.next_due_date.value || null;
      if (devAll || vis("m-acc-instm-wrap")) {
        obj.installments_paid = intOrNull(f.installments_paid);
        obj.installments_total = intOrNull(f.installments_total);
      }
      if (devAll || vis("m-acc-tgt-wrap")) obj.target_amount = numOrNull(f.target_amount);
      if (devAll || vis("m-acc-notes-wrap")) obj.notes = f.notes.value.trim();
      if (existing && f.balance_locked) obj.balance_locked = f.balance_locked.checked ? 1 : 0;
      if (!existing) ensureTable("accounts").push(obj);
      closeSheet();
      await commitLocalEdit(existing ? (obj.balance_locked ? `Updated ${obj.name} (balance locked 🔒)` : `Updated ${obj.name} 🏦`) : "Account added 🏦");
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

  function openAddSubSheet(existing = null) {
    const s = existing || { name: "", amount: "", frequency: "monthly", next_due_date: todayISO(), is_variable: 0 };
    const isVar0 = Number(s.is_variable || 0) === 1 || s.is_variable === true;
    openSheet(`
      <h3>${existing ? `Edit ${esc(s.name)}` : "+ Add Subscription / Bill"}</h3>
      <form id="m-sub-form" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-field"><label>Name</label><input class="m-input" name="name" value="${esc(s.name || "")}" required placeholder="e.g. Electric Bill, Spotify, Internet" /></div>
        <label class="m-toggle-row" style="padding:2px 0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" name="is_variable" id="m-sub-var-chk" ${isVar0 ? "checked" : ""} /><span><strong>Variable bill</strong> (amount changes each due date — shows avg of past bills)</span></label>
        <div class="m-grid-2">
          <div class="m-field"><label id="m-sub-amt-lbl">${isVar0 ? "Est. Amount (optional)" : "Amount ($)"}</label><input class="m-input" type="number" step="0.01" min="0" inputmode="decimal" name="amount" id="m-sub-amt-inp" value="${esc(s.amount ?? "")}" placeholder="${isVar0 ? "Auto-avg" : "14.99"}" ${isVar0 ? "" : "required"} /></div>
          <div class="m-field"><label>Cycle</label>
            <select class="m-select" name="frequency">
              <option value="monthly" ${s.frequency === "monthly" ? "selected" : ""}>Monthly</option>
              <option value="weekly" ${s.frequency === "weekly" ? "selected" : ""}>Weekly</option>
              <option value="biweekly" ${s.frequency === "biweekly" ? "selected" : ""}>Biweekly</option>
              <option value="quarterly" ${s.frequency === "quarterly" ? "selected" : ""}>Quarterly</option>
              <option value="annual" ${(s.frequency === "annual" || s.frequency === "yearly") ? "selected" : ""}>Yearly</option>
            </select>
          </div>
        </div>
        <div class="m-field"><label>Next Due Date</label><input class="m-input" type="date" name="next_due_date" value="${esc(s.next_due_date || todayISO())}" /></div>
        <div class="m-btn-row"><button type="button" class="m-btn" id="m-sub-cancel">Cancel</button><button type="submit" class="m-btn primary">${existing ? "Save Changes" : "Save Sub"}</button></div>
      </form>
    `);
    const vChk = document.getElementById("m-sub-var-chk");
    const aLbl = document.getElementById("m-sub-amt-lbl");
    const aInp = document.getElementById("m-sub-amt-inp");
    if (vChk && aLbl && aInp) {
      vChk.onchange = () => {
        aLbl.textContent = vChk.checked ? "Est. Amount (optional)" : "Amount ($)";
        aInp.placeholder = vChk.checked ? "Auto-avg" : "14.99";
        aInp.required = !vChk.checked;
      };
    }
    document.getElementById("m-sub-cancel").onclick = closeSheet;
    document.getElementById("m-sub-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const arr = ensureTable("subscriptions");
      const freq = f.frequency.value;
      const isV = f.is_variable && f.is_variable.checked ? 1 : 0;
      const amt = f.amount.value !== "" ? Math.max(0, Number(f.amount.value)) : 0;
      if (existing) {
        existing.name = f.name.value.trim();
        existing.amount = amt;
        existing.frequency = freq;
        existing.billing_cycle = freq;
        existing.next_due_date = f.next_due_date.value || existing.next_due_date;
        existing.is_variable = isV;
      } else {
        arr.push({ id: nextId(arr), name: f.name.value.trim(), amount: amt, frequency: freq, billing_cycle: freq, next_due_date: f.next_due_date.value || todayISO(), is_variable: isV, status: "active", active: 1, is_demo: 0 });
      }
      closeSheet();
      await commitLocalEdit(existing ? "Bill updated ✓" : "Subscription / bill added ↻");
    };
  }

  function openPaySubSheet(s) {
    if (!s) return;
    const d = computeMobileSubDisplay(s);
    openSheet(`
      <h3>${d.isVar ? "⚡ Pay Variable Bill" : "Pay / Log Bill"}: ${esc(s.name)}</h3>
      ${d.isVar ? `<div class="m-banner warn" style="font-size:11.5px">${d.isAvg ? `Previous average: <strong>${money(d.displayAmt)}</strong> (${d.count} bill${d.count === 1 ? "" : "s"}). Enter what this bill actually was!` : "First payment — future average will update automatically after saving."}</div>` : ""}
      <form id="m-pay-sub-form" data-no-draft="1" style="display:flex;flex-direction:column;gap:9px">
        <div class="m-grid-2">
          <div class="m-field"><label>${d.isVar ? "Actual Amount ($)" : "Amount ($)"}</label><input class="m-input" type="number" step="0.01" min="0" inputmode="decimal" name="amount" value="${d.displayAmt || ""}" required /></div>
          <div class="m-field"><label>Date Paid</label><input class="m-input" type="date" name="charge_date" value="${todayISO()}" required /></div>
        </div>
        <div class="m-field"><label>Notes (optional)</label><input class="m-input" name="notes" placeholder="e.g. Meter reading, utility bill" /></div>
        <label class="m-toggle-row" style="padding:2px 0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" name="advance_due" checked /><span>Advance next due date (${esc(s.frequency || s.billing_cycle || "monthly")})</span></label>
        <div class="m-btn-row">
          <button type="button" class="m-btn sm" id="m-ps-edit">✎ Edit</button>
          <button type="submit" class="m-btn primary">Log Payment</button>
        </div>
      </form>
    `);
    document.getElementById("m-ps-edit").onclick = () => openAddSubSheet(s);
    document.getElementById("m-pay-sub-form").onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const amt = Math.round(Math.max(0, Number(f.amount.value || 0)) * 100) / 100;
      const chDate = f.charge_date.value || todayISO();
      const charges = ensureTable("subscription_charges");
      charges.push({
        id: nextId(charges),
        subscription_id: s.id,
        account_id: s.account_id || null,
        charge_date: chDate,
        amount: amt,
        notes: f.notes ? f.notes.value.trim() : "",
      });
      if (f.advance_due && f.advance_due.checked) {
        s.next_due_date = advanceMobileDueDate(s.next_due_date || chDate, s.frequency || s.billing_cycle || "monthly");
      }
      closeSheet();
      await commitLocalEdit(`Logged ${money(amt)} for ${s.name} ✓`);
    };
  }

  function renderMyDataTab() {
    if (!Analytics || !Analytics.renderDataStoragePage) return `<div class="m-card"><div class="m-muted">Storage module missing — reload app.</div></div>`;
    return Analytics.renderDataStoragePage({
      esc,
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
      backupLog: readJsonPref("backup_log", []),
      serverUrl: (state.auth && state.auth.server_url) || window.location.origin,
      authUser: state.auth && state.auth.username,
      authRole: (state.meUsage && state.meUsage.role) || (state.auth && state.auth.role) || "user",
      lastSyncAt: state.auth && state.auth.last_sync_at,
      cloudBackupsCount: state.cloudBackupsCount,
      cloudMaxBackups: state.cloudMaxBackups,
      cloudRevsCount: state.cloudRevsCount,
      showAllTables: Boolean(state.mdShowAllTables),
    });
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
    const navTabs = getActiveNavTabs(state.focus);
    const cols = navTabs.length;
    return `
      <nav class="m-nav" data-nav-count="${cols}">
        <div class="m-nav-inner" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">
          ${navTabs.map(([k, ico, lbl]) => `<button type="button" class="m-nav-btn ${state.tab === k ? "active" : ""}" data-m-tab="${k}"><span class="ico">${ico}</span><span>${lbl}</span></button>`).join("")}
        </div>
      </nav>
    `;
  }

  const MOBILE_TAB_TO_WIZARD = {
    mail: "mail",
    money: "finance",
    bills: "bills",
    goals: "goals",
    invest: "investments",
    credit: "credit",
    checkin: "checkin",
    meds: "medications",
    work: "gig",
    workouts: "workouts",
    shopping: "shopping",
    school: "school",
    calendar: "calendar",
    planner: "calendar",
    routines: "routines",
    tasks: "routines",
    vehicles: "vehicles",
    mydata: "analytics",
    analytics: "analytics",
  };
  const _mFwAutoSeenThisSession = new Set();

  function _getMobileSnapSetting(snap, key) {
    const arr = snap && snap.tables && Array.isArray(snap.tables.settings) ? snap.tables.settings : [];
    const hit = arr.find((r) => r && r.key === key);
    return hit ? String(hit.value || "") : "";
  }

  function getMobileSetting(key, fallback = "") {
    const row = tbl("settings").find((r) => r && r.key === key);
    if (row && row.value != null && row.value !== "") return String(row.value);
    const pref = readPref(key, "");
    return pref !== "" ? pref : fallback;
  }

  function setMobileSetting(key, value) {
    const arr = ensureTable("settings");
    const idx = arr.findIndex((r) => r && r.key === key);
    const valStr = String(value == null ? "" : value);
    if (idx >= 0) arr[idx].value = valStr;
    else arr.push({ key, value: valStr });
    savePref(key, valStr);
  }

  function getActiveMobileWizardId(t) {
    if (t && t.startsWith("dg_")) return "disc_golf";
    if (t && t.startsWith("run_")) return "running";
    if (t === "more" && state.moreSub === "bank_sync") return "bank_sync";
    if (t === "more" && state.moreSub === "gig_work") return "gig";
    if (t === "more" && state.moreSub === "notifications") return "checkin";
    return MOBILE_TAB_TO_WIZARD[t] || null;
  }

  async function skipMobileFeatureWizard(featureId) {
    const FW = window.LifeLedgerFeatureWizards;
    const w = FW && FW.getWizard(featureId);
    if (!w) return;
    setMobileSetting(FW.secKeys(featureId).done, "1");
    await commitLocalEdit(`${w.title} — won't ask again ✓`);
  }

  function wireMobileInteractivePickers(rootEl, draft, onChange) {
    rootEl.querySelectorAll("[data-fw-pick]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.fwPick;
        const val = btn.dataset.fwVal;
        draft[key] = val;
        const hid = rootEl.querySelector(`input[name="${key}"]`);
        if (hid) hid.value = val;
        rootEl.querySelectorAll(`[data-fw-pick="${key}"]`).forEach((b) => b.classList.toggle("active", b === btn));
        if (onChange) onChange(key, val);
      };
    });
    rootEl.querySelectorAll("[data-fw-color-for]").forEach((inp) => {
      inp.oninput = () => {
        const key = inp.dataset.fwColorFor;
        draft[key] = inp.value;
        const hid = rootEl.querySelector(`input[name="${key}"]`);
        if (hid) hid.value = inp.value;
        rootEl.querySelectorAll(`[data-fw-pick="${key}"]`).forEach((b) => b.classList.remove("active"));
        if (inp.parentElement) inp.parentElement.classList.add("active");
        if (onChange) onChange(key, inp.value);
      };
    });
  }

  function openMobileFeatureWizardSheet(featureId, { fromAutoPrompt = false } = {}) {
    const FW = window.LifeLedgerFeatureWizards;
    const w = FW && FW.getWizard(featureId);
    if (!w) return;
    const draft = FW.getDefaultDraft(featureId, (k, def) => getMobileSetting(k, def), { isMobile: true });
    let stepIdx = 0;

    const renderStep = () => {
      const steps = w.steps;
      const st = steps[stepIdx];
      const pct = Math.round(((stepIdx + 1) / steps.length) * 100);
      const isLast = stepIdx === steps.length - 1;
      openSheet(`
        <h3>${esc(w.icon)} ${esc(w.title)}</h3>
        <div id="m-fw-root">
          ${fromAutoPrompt && stepIdx === 0 ? `<div class="m-banner ok" style="font-size:11.5px;margin-bottom:8px">✨ First time opening <strong>${esc(w.title)}</strong> since update! Safe — never overwrites existing data.</div>` : ""}
          <div class="fw-progress-track"><div class="fw-progress-fill" style="width:${pct}%"></div></div>
          <div class="fw-stepper">${steps.map((x, i) => `<button type="button" class="fw-step-dot ${i === stepIdx ? "active" : i < stepIdx ? "done" : ""}" data-mfw-goto="${i}">${i + 1}. ${esc(x.title)}</button>`).join("")}</div>
          <div style="margin-bottom:8px"><strong style="font-size:13.5px">${esc(st.title)}</strong><div class="m-row-sub">${esc(st.desc)}</div></div>
          ${st.kind === "style" ? `<div id="m-fw-prev-host">${FW.renderPreviewHtml(featureId, draft)}</div>` : ""}
          <form id="m-fw-form" style="display:flex;flex-direction:column;gap:9px">
            ${(st.fields || []).filter((f) => !f.desktopOnly).map((f) => FW.renderFieldHtml(f, { isMobile: true, getVal: (k, def) => (draft[k] !== undefined ? draft[k] : def) })).join("")}
          </form>
          <div class="m-btn-row" style="margin-top:12px">
            ${stepIdx > 0 ? `<button type="button" class="m-btn" id="m-fw-prev">‹ Back</button>` : `<button type="button" class="m-btn" id="m-fw-skip">Don't Ask Again</button>`}
            <button type="button" class="m-btn primary" id="m-fw-next">${isLast ? "✓ Save & Apply" : "Next ›"}</button>
          </div>
          <button type="button" class="m-btn sm" id="m-fw-cancel">${fromAutoPrompt ? "Remind Later" : "Cancel"}</button>
        </div>
      `);
      const rootEl = document.getElementById("m-fw-root");
      const formEl = document.getElementById("m-fw-form");
      wireMobileInteractivePickers(rootEl, draft, () => {
        const ph = document.getElementById("m-fw-prev-host");
        if (ph) ph.innerHTML = FW.renderPreviewHtml(featureId, draft);
      });
      rootEl.querySelectorAll("[data-mfw-goto]").forEach((b) => {
        b.onclick = () => { FW.captureStepInputs(st, formEl, draft, { isMobile: true }); stepIdx = Number(b.dataset.mfwGoto); renderStep(); };
      });
      document.getElementById("m-fw-cancel").onclick = closeSheet;
      const pBtn = document.getElementById("m-fw-prev");
      if (pBtn) pBtn.onclick = () => { FW.captureStepInputs(st, formEl, draft, { isMobile: true }); stepIdx = Math.max(0, stepIdx - 1); renderStep(); };
      const sBtn = document.getElementById("m-fw-skip");
      if (sBtn) sBtn.onclick = async () => { closeSheet(); await skipMobileFeatureWizard(featureId); };
      document.getElementById("m-fw-next").onclick = async () => {
        FW.captureStepInputs(st, formEl, draft, { isMobile: true });
        if (!isLast) { stepIdx++; renderStep(); return; }
        Object.entries({ ...draft, [FW.secKeys(featureId).done]: "1" }).forEach(([k, v]) => setMobileSetting(k, v));
        closeSheet();
        await commitLocalEdit(`${w.title} applied live! ✓`);
      };
    };
    renderStep();
  }

  function openMobileFullSetupStudio() {
    const FW = window.LifeLedgerFeatureWizards;
    if (!FW) return;
    const ws = FW.listWizards("mobile");
    const stepTitles = ["Goals", "Region", "Look", "Alerts", "Sections", "Finish"];
    let stepIdx = 0;
    const enabled = new Set(ws.map((w) => w.id));
    const draft = {
      region_preset: getMobileSetting("region_preset", "us"),
      currency_sym: getMobileSetting("currency_sym", "$"),
      currency_pos: getMobileSetting("currency_pos", "before"),
      number_format: getMobileSetting("number_format", "1,234.56"),
      date_fmt: getMobileSetting("date_fmt", "YYYY-MM-DD"),
      time_format: getMobileSetting("time_format", "12h"),
      week_start: getMobileSetting("week_start", "sunday"),
      distance_unit: getMobileSetting("distance_unit", "mi"),
      weight_unit: getMobileSetting("weight_unit", "lb"),
      temp_unit: getMobileSetting("temp_unit", "F"),
      user_timezone: getMobileSetting("user_timezone", (Intl.DateTimeFormat().resolvedOptions().timeZone || "")),
      mode: state.mode || "basic",
      theme_mode: state.themeMode || "dark",
      focus_level: getMobileSetting("focus_level", "3"),
      notif_enabled: readPref("notif_enabled", "1"),
      checkin_schedule: getMobileSetting("checkin_schedule", "evening"),
    };
    ws.forEach((w) => {
      const sk = FW.secKeys(w.id);
      draft[sk.layout] = getMobileSetting(sk.layout, w.defaultLayout || "airy_cards");
      draft[sk.accent] = getMobileSetting(sk.accent, w.defaultAccent || "");
      draft[sk.remind] = getMobileSetting(sk.remind, "0");
    });
    const cap = (r) => {
      if (!r) return;
      r.querySelectorAll("[name]").forEach((inp) => {
        if (inp.type === "checkbox") draft[inp.name] = inp.checked ? "1" : "0";
        else draft[inp.name] = String(inp.value || "");
      });
    };
    const renderTour = () => {
      const pct = Math.round(((stepIdx + 1) / stepTitles.length) * 100);
      const isLast = stepIdx === stepTitles.length - 1;
      let body = "";
      if (stepIdx === 0) {
        body = `
          <div class="m-row-sub">Pick a starter preset or toggle sections below (never deletes existing data).</div>
          <div class="fw-goal-grid">${FW.GOAL_PRESETS.map((gp) => `<button type="button" class="fw-goal-chip" data-mtour-goal="${esc(gp.id)}">${esc(gp.icon)} ${esc(gp.label)}</button>`).join("")}</div>
          <div style="max-height:210px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
            ${ws.map((w) => `<label class="m-toggle-row" style="padding:4px 0;min-height:auto;font-size:12px"><input type="checkbox" class="m-row-check" data-mtour-sec="${esc(w.id)}" ${enabled.has(w.id) ? "checked" : ""} /><span>${esc(w.icon)} <strong>${esc(w.title)}</strong></span></label>`).join("")}
          </div>`;
      } else if (stepIdx === 1) {
        body = `<div style="display:flex;flex-direction:column;gap:8px;max-height:300px;overflow-y:auto">${FW.REGIONAL_FIELDS.map((f) => FW.renderFieldHtml(f, { isMobile: true, getVal: (k, def) => (draft[k] !== undefined ? draft[k] : def) })).join("")}</div>`;
      } else if (stepIdx === 2) {
        body = `
          <div class="m-field"><label>Data Depth</label><select class="m-select" name="mode">${[["simple", "Simple (easy)"], ["basic", "Basic (recommended)"], ["advanced", "Advanced (all tools)"], ["analyst", "Analyst (max data)"]].map(([v, l]) => `<option value="${v}" ${draft.mode === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="m-field"><label>Light / Dark Polarity</label><select class="m-select" name="theme_mode"><option value="dark" ${draft.theme_mode === "dark" ? "selected" : ""}>Dark</option><option value="light" ${draft.theme_mode === "light" ? "selected" : ""}>Light</option></select></div>
          <div class="m-field"><label>Focus Level (1–5)</label><select class="m-select" name="focus_level">${[["1", "1 — Silent"], ["2", "2 — Calm"], ["3", "3 — Balanced"], ["4", "4 — Active"], ["5", "5 — High Focus"]].map(([v, l]) => `<option value="${v}" ${String(draft.focus_level) === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>`;
      } else if (stepIdx === 3) {
        body = `
          <label class="m-toggle-row"><input type="checkbox" class="m-row-check" name="notif_enabled" ${draft.notif_enabled === "1" ? "checked" : ""} /><span><strong>Enable mobile notifications</strong></span></label>
          <div class="m-field"><label>Daily Check-In timing</label><select class="m-select" name="checkin_schedule">${[["morning", "Morning (last night's sleep)"], ["lunch", "Midday / Lunch"], ["evening", "Evening (day recap)"], ["split", "Morning + Evening"]].map(([v, l]) => `<option value="${v}" ${draft.checkin_schedule === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>`;
      } else if (stepIdx === 4) {
        const activeWs = ws.filter((w) => enabled.has(w.id));
        body = `<div style="display:flex;flex-direction:column;gap:7px;max-height:290px;overflow-y:auto">
          ${activeWs.map((w) => {
            const sk = FW.secKeys(w.id);
            return `<div style="border:1px solid var(--border);border-radius:10px;padding:8px;display:flex;flex-direction:column;gap:6px">
              <strong style="font-size:12.5px">${esc(w.icon)} ${esc(w.title)}</strong>
              <div style="display:flex;gap:6px;align-items:center">
                <select class="m-select" name="${esc(sk.layout)}" style="min-height:34px;font-size:12px;flex:1">${FW.SECTION_LAYOUTS.map((l) => `<option value="${l.id}" ${draft[sk.layout] === l.id ? "selected" : ""}>${esc(l.label)}</option>`).join("")}</select>
                <input type="color" name="${esc(sk.accent)}" value="${esc(/^#[0-9a-f]{6}$/i.test(draft[sk.accent] || "") ? draft[sk.accent] : (w.defaultAccent || "#3b82f6"))}" style="width:32px;height:32px;padding:0;border:none;border-radius:6px" />
              </div>
            </div>`;
          }).join("")}
        </div>`;
      } else {
        body = `
          <div class="m-card" style="padding:10px;gap:5px;font-size:12px">
            <div class="m-row" style="padding:3px 0"><span class="m-muted">Sections ON</span><strong>${enabled.size} / ${ws.length}</strong></div>
            <div class="m-row" style="padding:3px 0"><span class="m-muted">Region &amp; Units</span><strong>${esc(draft.currency_sym)} • ${esc(draft.date_fmt)} • ${esc(draft.distance_unit)}/${esc(draft.weight_unit)}/°${esc(draft.temp_unit)}</strong></div>
            <div class="m-row" style="padding:3px 0"><span class="m-muted">Look &amp; Focus</span><strong>${esc(draft.mode)} • ${esc(draft.theme_mode)} • Focus ${esc(draft.focus_level)}/5</strong></div>
            <div class="m-row" style="padding:3px 0;border-bottom:none"><span class="m-muted">Alerts</span><strong>${draft.notif_enabled === "1" ? "ON" : "OFF"} • ${esc(draft.checkin_schedule)}</strong></div>
          </div>`;
      }
      openSheet(`
        <h3>🧭 Guided Setup Studio</h3>
        <div id="m-tour-root" style="display:flex;flex-direction:column;gap:8px">
          <div class="fw-progress-track"><div class="fw-progress-fill" style="width:${pct}%"></div></div>
          <div class="fw-stepper">${stepTitles.map((l, i) => `<button type="button" class="fw-step-dot ${i === stepIdx ? "active" : i < stepIdx ? "done" : ""}" data-mtour-goto="${i}">${i + 1}. ${l}</button>`).join("")}</div>
          ${body}
          <div class="m-btn-row" style="margin-top:8px">
            ${stepIdx > 0 ? `<button type="button" class="m-btn" id="m-tour-prev">‹ Back</button>` : `<button type="button" class="m-btn" id="m-tour-close">Close</button>`}
            <button type="button" class="m-btn primary" id="m-tour-next">${isLast ? "✓ Apply Studio" : "Next ›"}</button>
          </div>
        </div>
      `);
      const r = document.getElementById("m-tour-root");
      const rp = r.querySelector('select[name="region_preset"]');
      if (rp) rp.onchange = () => {
        const p = FW.REGIONAL_PRESETS[rp.value];
        if (!p) return;
        Object.entries(p).forEach(([k, v]) => {
          if (k === "label") return;
          const mk = k === "currency_symbol" ? "currency_sym" : k === "date_format" ? "date_fmt" : k;
          draft[mk] = v;
          const el = r.querySelector(`[name="${mk}"]`);
          if (el) el.value = v;
        });
      };
      r.querySelectorAll("[data-mtour-goal]").forEach((b) => {
        b.onclick = () => { const gp = FW.GOAL_PRESETS.find((x) => x.id === b.dataset.mtourGoal); if (!gp) return; enabled.clear(); gp.sections.forEach((id) => enabled.add(id)); renderTour(); };
      });
      r.querySelectorAll("[data-mtour-sec]").forEach((cb) => {
        cb.onchange = () => { if (cb.checked) enabled.add(cb.dataset.mtourSec); else enabled.delete(cb.dataset.mtourSec); };
      });
      r.querySelectorAll("[data-mtour-goto]").forEach((b) => {
        b.onclick = () => { cap(r); stepIdx = Number(b.dataset.mtourGoto); renderTour(); };
      });
      const cl = document.getElementById("m-tour-close");
      if (cl) cl.onclick = closeSheet;
      const pv = document.getElementById("m-tour-prev");
      if (pv) pv.onclick = () => { cap(r); stepIdx = Math.max(0, stepIdx - 1); renderTour(); };
      document.getElementById("m-tour-next").onclick = async () => {
        cap(r);
        if (!isLast) { stepIdx++; renderTour(); return; }
        Object.entries(draft).forEach(([k, v]) => setMobileSetting(k, v));
        ws.forEach((w) => {
          setMobileSetting(FW.secKeys(w.id).enabled, enabled.has(w.id) ? "1" : "0");
          if (enabled.has(w.id)) setMobileSetting(FW.secKeys(w.id).done, "1");
        });
        setMobileSetting("full_studio_completed", "1");
        if (MODE_LIST.includes(draft.mode)) { state.mode = draft.mode; savePref("mode", state.mode); }
        state.themeMode = draft.theme_mode === "light" ? "light" : "dark";
        savePref("theme_mode", state.themeMode);
        if (typeof applyTheme === "function") applyTheme(state.theme);
        closeSheet();
        await commitLocalEdit("Guided Setup Studio applied live! ✓");
      };
    };
    renderTour();
  }

  function render() {
    const root = document.getElementById("app");
    if (!root) return;
    if (state.screen === "auth") { root.innerHTML = renderAuthScreen(); bindAuthEvents(); return; }
    if (state.screen === "2fa") { root.innerHTML = render2FAScreen(); bind2FAEvents(); return; }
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
      if (t === "dg_live") {
        root.innerHTML = renderDgLiveRound();
        bindDgLiveEvents();
        return;
      }
      const body = t === "checkin" ? renderCheckinTab()
        : t === "calendar" ? renderCalendarTab()
        : t === "planner" ? renderPlannerTab()
        : t === "work" ? renderWorkTab()
        : t === "school" ? renderSchoolTab()
        : t === "vehicles" ? renderVehiclesTab()
        : t === "invest" ? renderInvestTab()
        : t === "mail" ? renderMailTab()
        : t === "money" ? renderMoneyTab()
        : t === "divisions" ? renderDivisionsTab()
        : t === "everything" ? renderEverythingTab()
        : t === "data" ? renderAllDataTab()
        : t === "mydata" ? renderMyDataTab()
        : t === "analytics" ? renderAnalyticsTab()
        : t === "shopping" ? renderShoppingTab()
        : t === "bills" ? renderBillsTab()
        : t === "goals" ? renderGoalsTab()
        : t === "tasks" ? renderTasksTab()
        : t === "health" ? `${renderRoutinesTab()}${renderMedsTab()}${renderWellnessTab()}`
        : t === "routines" ? renderRoutinesTab()
        : t === "meds" ? renderMedsTab()
        : t === "workouts" ? renderWorkoutsTab()
        : t === "wellness" ? renderWellnessTab()
        : t.startsWith("dg_") ? renderDiscGolfTab(t)
        : t.startsWith("run_") ? renderRunningTab(t)
        : t === "more" ? renderMoreTab()
        : renderTodayTab();
      const hideFab = ["more", "everything", "data", "mydata", "analytics"].includes(t);
      const inBottomBar = getActiveNavTabs(state.focus).some(([k]) => k === t);
      const needsBackBar = !inBottomBar;
      const backLabel = state.prevTab === "more" ? "‹ More" : state.prevTab === "divisions" ? "‹ Home" : "‹ Back";
      const backBar = needsBackBar ? `<button type="button" class="m-sub-back" id="btn-page-back">${backLabel}</button>` : "";
      const fwId = getActiveMobileWizardId(t);
      const FW = window.LifeLedgerFeatureWizards;
      const fwBanner = (fwId && FW && !FW.isDone(fwId, getMobileSetting)) ? FW.renderBannerHtml(fwId, { isMobile: true }) : "";
      let mainSecAttrs = "";
      if (fwId && FW) {
        const sk = FW.secKeys(fwId);
        const lay = getMobileSetting(sk.layout, "");
        const den = getMobileSetting(sk.density, "");
        const acc = getMobileSetting(sk.accent, "");
        if (lay) mainSecAttrs += ` data-section-layout="${esc(lay)}"`;
        if (den) mainSecAttrs += ` data-section-density="${esc(den)}"`;
        if (/^#[0-9a-f]{6}$/i.test(acc)) mainSecAttrs += ` data-section-accent="1" style="--section-accent:${esc(acc)};--section-accent-soft:${esc(FW.hexToRgba(acc, 0.18))}"`;
      }
      root.innerHTML = `${renderHeader(needsBackBar)}<main class="m-main"${mainSecAttrs}>${backBar}${fwBanner}${body}</main>${hideFab ? "" : `<button type="button" class="m-fab" id="btn-m-fab" aria-label="Quick Add">+</button>`}${renderNav()}`;
      bindAppEvents();
      if (fwId && FW && !FW.isDone(fwId, getMobileSetting) && getMobileSetting("wizard_auto_prompt_enabled", "1") !== "0" && t !== "more" && t !== "today" && t !== "divisions" && t !== "everything" && t !== "data" && !_mFwAutoSeenThisSession.has(fwId)) {
        const sheetEl = document.querySelector("#m-modal-host .m-sheet");
        const sheetOpen = Boolean(sheetEl);
        if (!sheetOpen) {
          _mFwAutoSeenThisSession.add(fwId);
          setTimeout(() => {
            if (state.screen === "app" && getActiveMobileWizardId(state.tab) === fwId && !FW.isDone(fwId, getMobileSetting)) {
              openMobileFeatureWizardSheet(fwId, { fromAutoPrompt: true });
            }
          }, 160);
        }
      }
    }
  }

  async function openSamplePacksSheet() {
    openSheet(`<h3>🎭 Sample Data Packs</h3><div class="m-muted" style="font-size:12px">Fetching pack list from GitHub… (not cached or auto-downloaded)</div>`);
    const base = "https://raw.githubusercontent.com/dylabp/Finance_manager/main/sample_packs/";
    try {
      const r = await fetch(base + "manifest.json", { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const m = await r.json();
      const packs = m.packs || [];
      openSheet(`
        <h3>🎭 Sample Data Packs (GitHub)</h3>
        <div class="m-muted" style="font-size:12px">Preview different niches, layouts &amp; themes. <strong>Export a backup first</strong> if you have real data loaded.</div>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${packs.map((p) => `<div class="m-card" style="padding:10px;gap:4px">
            <div style="display:flex;justify-content:space-between;align-items:center"><strong>${esc(p.icon)} ${esc(p.name)}</strong><span class="m-pill neutral">${esc(p.recommended_mode)}</span></div>
            <div class="m-muted" style="font-size:11.5px">${esc(p.description)}</div>
            <button type="button" class="m-btn primary sm" data-m-load-pack="${esc(p.file)}" data-m-pack-preset="${esc(p.recommended_preset)}" data-m-pack-mode="${esc(p.recommended_mode)}" data-m-pack-theme="${esc(p.recommended_theme)}" data-m-pack-name="${esc(p.name)}">Load "${esc(p.name)}"</button>
          </div>`).join("")}
        </div>
        <button type="button" class="m-btn sm" id="mpk-export">⬇ Export Current Backup First</button>
      `);
      document.getElementById("mpk-export").onclick = exportDecryptedBackup;
      document.querySelectorAll("[data-m-load-pack]").forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm(`Replace current snapshot with "${btn.dataset.mPackName}" sample pack? (Recommended: export backup first.)`)) return;
          btn.disabled = true; btn.textContent = "Downloading…";
          try {
            const pr = await fetch(base + btn.dataset.mLoadPack, { cache: "no-store" });
            if (!pr.ok) throw new Error(`HTTP ${pr.status}`);
            const snap = await pr.json();
            state.snapshot = snap;
            if (btn.dataset.mPackPreset && FOCUS_PRESETS[btn.dataset.mPackPreset]) { state.focus = btn.dataset.mPackPreset; savePref("focus", state.focus); }
            if (btn.dataset.mPackMode && MODE_LIST.includes(btn.dataset.mPackMode)) { state.mode = btn.dataset.mPackMode; savePref("mode", state.mode); }
            if (btn.dataset.mPackTheme) { state.theme = applyTheme(btn.dataset.mPackTheme); savePref("theme", state.theme); }
            closeSheet();
            await commitLocalEdit(`Loaded "${btn.dataset.mPackName}" pack! 🎭`);
          } catch (err) { toast("Could not load pack: " + err.message, true); btn.disabled = false; btn.textContent = "Retry"; }
        };
      });
    } catch (err) {
      openSheet(`<h3>🎭 Sample Data Packs</h3><div class="m-banner err">Could not fetch sample packs from GitHub: ${esc(err.message)}. Make sure you're online and the packs are pushed to GitHub.</div>`);
    }
  }

  function renderPlannerTab() {
    const base = new Date();
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const lbl = i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric" });
      const items = [];
      tbl("subscriptions").filter((s) => String(s.next_due_date || "").slice(0, 10) === iso && s.is_active !== 0).forEach((s) => items.push(`↻ Bill: ${s.name} (${money(s.amount)})`));
      tbl("reminders").filter((r) => String(r.due_date || "").slice(0, 10) === iso && !r.is_completed).forEach((r) => items.push(`☑ ${r.title}`));
      tbl("assignments").filter((a) => String(a.due_date || "").slice(0, 10) === iso && a.status !== "completed").forEach((a) => items.push(`🎓 ${a.title}`));
      tbl("work_shifts").filter((w) => String(w.shift_date || w.date || "").slice(0, 10) === iso).forEach((w) => items.push(`💼 Shift: ${w.role || "Work"} (${w.hours || "?"}h)`));
      tbl("workouts").filter((w) => String(w.date || "").slice(0, 10) === iso).forEach((w) => items.push(`💪 ${w.title || w.type || "Workout"}`));
      tbl("runs").filter((r) => String(r.date || "").slice(0, 10) === iso).forEach((r) => items.push(`🏃 ${r.title || "Run"} (${r.distance_mi || 0} mi)`));
      days.push({ iso, lbl, items });
    }
    return days.map((d) => `<div class="m-card" style="padding:12px 14px">
      <div class="m-card-title"><span>${esc(d.lbl)}</span><span class="m-muted" style="font-size:11px">${esc(d.iso)}</span></div>
      ${d.items.length ? d.items.map((x) => `<div style="font-size:12.5px;padding:2px 0">${esc(x)}</div>`).join("") : `<div class="m-muted" style="font-size:12px">Open day</div>`}
    </div>`).join("");
  }

  function renderWorkTab() {
    const shifts = tbl("work_shifts").slice().sort((a, b) => String(b.shift_date || b.date || "").localeCompare(String(a.shift_date || a.date || "")));
    const spark = tbl("spark_entries").slice().sort((a, b) => String(b.week_start || "").localeCompare(String(a.week_start || "")));
    const to = tbl("work_time_off");
    return `
      <div class="m-card">
        <div class="m-card-title"><span>💼 Work Shifts (${shifts.length})</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-mw-add-shift">+ Shift</button></div>
        ${shifts.slice(0, 8).map((s) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(s.role || s.title || "Shift")}</div><div class="m-row-sub">${esc(s.shift_date || s.date || "")} • ${esc(s.hours || 0)}h</div></div><strong>${s.hourly_rate ? money(Number(s.hours || 0) * Number(s.hourly_rate)) : ""}</strong></div>`).join("") || `<div class="m-muted" style="font-size:12px">No shifts logged yet.</div>`}
      </div>
      <div class="m-card">
        <div class="m-card-title"><span>🚗 Gig Work (${spark.length})</span><div style="display:flex;gap:6px"><button type="button" class="m-pill neutral" style="border:none;cursor:pointer" data-more-sub="gig_work">Presets</button><button type="button" class="m-pill blue" style="border:none;cursor:pointer" id="btn-mw-add-spark">+ Log</button></div></div>
        ${(() => {
          const pMap = Object.fromEntries(getMobileGigPlatforms().map((p) => [p.id, p]));
          return spark.slice(0, 8).map((e) => {
            const p = pMap[String(e.platform || "spark")] || { emoji: "⚡", name: e.platform || "Walmart Spark" };
            const amt = Number(e.base_pay || e.earnings || 0) + Number(e.tips || 0) + Number(e.incentives || 0);
            const hrs = e.hours_worked || e.hours || 0;
            return `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(p.emoji || "🚗")} ${esc(p.name)} • ${esc(e.week_start || "")}</div><div class="m-row-sub">${esc(e.mileage || 0)} mi • ${esc(hrs)}h</div></div><strong class="m-pos">${money(amt)}</strong></div>`;
          }).join("") || `<div class="m-muted" style="font-size:12px">No gig entries yet. Tap <strong>Presets</strong> to enable Spark, DoorDash, Instacart &amp; more.</div>`;
        })()}
      </div>
      ${to.length ? `<div class="m-card"><div class="m-card-title"><span>🏖 Time Off</span></div>${to.slice(0, 6).map((o) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(o.reason || "Time off")}</div><div class="m-row-sub">${esc(o.start_date || "")} → ${esc(o.end_date || o.start_date || "")}</div></div><span class="m-pill ${o.status === "approved" ? "green" : o.status === "declined" ? "red" : "amber"}">${esc(o.status || "pending")}</span></div>`).join("")}</div>` : ""}`;
  }

  function renderSchoolTab() {
    const classes = tbl("school_courses");
    const assigns = tbl("assignments").slice().sort((a, b) => String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")));
    return `
      <div class="m-card">
        <div class="m-card-title"><span>🎓 Assignments (${assigns.filter((a) => a.status !== "completed").length} open)</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-msch-add-asg">+ Add</button></div>
        ${assigns.slice(0, 15).map((a) => `<label class="m-row" style="cursor:pointer"><input type="checkbox" class="m-row-check" data-asg-tog="${esc(a.id)}" ${a.status === "completed" ? "checked" : ""} /><div class="m-row-main"><div class="m-row-title" style="${a.status === "completed" ? "text-decoration:line-through;opacity:.6" : ""}">${esc(a.title || "Assignment")}</div><div class="m-row-sub">${esc(a.course || "")} • Due ${esc(a.due_date || "—")}</div></div></label>`).join("") || `<div class="m-muted" style="font-size:12px">No assignments yet.</div>`}
      </div>
      <div class="m-card">
        <div class="m-card-title"><span>📚 Classes (${classes.length})</span></div>
        ${classes.map((c) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(c.name || c.code || "Class")}</div><div class="m-row-sub">${esc(c.instructor || "")} ${c.credits ? `• ${c.credits} cr` : ""}</div></div></div>`).join("") || `<div class="m-muted" style="font-size:12px">No classes added yet (add on Desktop or via Sample Pack).</div>`}
      </div>`;
  }

  function renderVehiclesTab() {
    const vs = tbl("vehicles");
    return `<div class="m-card">
      <div class="m-card-title"><span>🚗 Vehicles (${vs.length})</span><button type="button" class="m-pill green" style="border:none;cursor:pointer" id="btn-mveh-add">+ Vehicle</button></div>
      ${vs.map((v) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(v.name || `${v.year || ""} ${v.make || ""} ${v.model || ""}`.trim() || "Vehicle")}</div><div class="m-row-sub">${esc(v.year || "")} ${esc(v.make || "")} ${esc(v.model || "")}</div></div><strong>${v.mileage ? `${Number(v.mileage).toLocaleString()} mi` : "—"}</strong></div>`).join("") || `<div class="m-muted" style="font-size:12px">No vehicles added yet.</div>`}
    </div>`;
  }

  function renderInvestTab() {
    const accs = tbl("accounts").filter((a) => !CASH_TYPES.has(String(a.type || "").toLowerCase()) && !LIABILITY_TYPES.has(String(a.type || "").toLowerCase()));
    const k401 = tbl("k401_contributions");
    const cred = tbl("credit_scores").slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const totalInv = accs.reduce((s, a) => s + Number(a.balance || 0), 0);
    return `
      <div class="m-card m-card-hero">
        <div class="m-muted" style="font-size:11.5px;font-weight:700;text-transform:uppercase">Total Invested / Retirement</div>
        <div class="m-hero-val">${money(totalInv)}</div>
        <div class="m-muted" style="font-size:12px">${accs.length} account(s) • ${k401.length} 401(k) contribution row(s)</div>
      </div>
      <div class="m-card">
        <div class="m-card-title"><span>📈 Investment &amp; 401(k) Accounts</span></div>
        ${accs.map((a) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title">${esc(a.name)}</div><div class="m-row-sub">${esc(a.type || "investment")}</div></div><strong class="m-pos">${money(a.balance)}</strong></div>`).join("") || `<div class="m-muted" style="font-size:12px">No investment/401(k) accounts yet.</div>`}
      </div>
      <div class="m-card">
        <div class="m-card-title"><span>💳 Credit Score</span></div>
        ${cred.length ? `<div class="m-row"><div class="m-row-main"><div class="m-row-title">Latest Score</div><div class="m-row-sub">${esc(cred[0].date || "")} • ${esc(cred[0].source || cred[0].bureau || "")}</div></div><strong class="m-pos" style="font-size:20px">${esc(cred[0].score || "—")}</strong></div>` : `<div class="m-muted" style="font-size:12px">No credit scores logged yet.</div>`}
      </div>`;
  }

  function renderCalendarTab() {
    const ym = state.calMonth || todayISO().slice(0, 7);
    const [yrS, moS] = ym.split("-");
    const yr = Number(yrS) || new Date().getFullYear();
    const mo = (Number(moS) || 1) - 1;
    const first = new Date(yr, mo, 1);
    const monStart = readPref("week_start", "sunday") === "monday";
    const startOffset = monStart ? (first.getDay() + 6) % 7 : first.getDay();
    const daysInMonth = new Date(yr, mo + 1, 0).getDate();
    const monthName = first.toLocaleString("en-US", { month: "long", year: "numeric" });
    const td = todayISO();
    const sel = state.calSelected || td;

    const eventsByDate = {};
    const pushEv = (d, kind, title, sub = "") => {
      const ds = String(d || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ds)) return;
      (eventsByDate[ds] = eventsByDate[ds] || []).push({ kind, title, sub });
    };
    tbl("transactions").forEach((t) => pushEv(t.date, "tx", t.merchant || t.description || t.category || "Transaction", money(t.amount)));
    tbl("reminders").forEach((r) => pushEv(r.due_date, "rem", r.title || "Reminder", r.is_completed ? "Done ✓" : (r.priority || "Reminder")));
    tbl("work_shifts").forEach((s) => pushEv(s.shift_date || s.date, "bill", s.role || s.title || "Work Shift", s.hours ? `${s.hours}h` : ""));
    tbl("work_time_off").forEach((o) => pushEv(o.start_date, "rem", `Time Off: ${o.reason || o.status || ""}`, o.status || ""));
    tbl("assignments").forEach((a) => pushEv(a.due_date, "rem", `Due: ${a.title || "Assignment"}`, a.course || ""));
    tbl("workouts").forEach((w) => pushEv(w.date, "fit", w.title || w.type || "Workout", w.duration_mins ? `${w.duration_mins} min` : ""));
    tbl("runs").forEach((r) => pushEv(r.date, "fit", r.title || "Run", r.distance_mi ? `${r.distance_mi} mi` : ""));
    tbl("disc_golf_rounds").forEach((d) => pushEv(d.date, "fit", d.course_name || d.course || "Disc Golf", d.total_score ? `Score ${d.total_score}` : ""));
    tbl("subscriptions").filter((s) => s.active !== 0 && s.is_active !== 0).forEach((s) => {
      const due = String(s.next_due_date || "").slice(0, 10);
      if (due.startsWith(ym)) pushEv(due, "bill", `Bill: ${s.name}`, money(s.amount));
    });

    const cells = [];
    for (let i = 0; i < startOffset; i++) {
      const dt = new Date(yr, mo, 1 - (startOffset - i));
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      cells.push({ iso, day: dt.getDate(), other: true });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${yr}-${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ iso, day: d, other: false });
    }
    while (cells.length % 7 !== 0) {
      const extra = cells.length - (startOffset + daysInMonth) + 1;
      const dt = new Date(yr, mo + 1, extra);
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      cells.push({ iso, day: dt.getDate(), other: true });
    }
    const dow = monStart ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const selEvs = eventsByDate[sel] || [];

    return `
      <div class="m-card">
        <div class="m-card-title">
          <button type="button" class="m-btn sm" style="min-height:32px;padding:4px 10px" data-cal-nav="prev">‹</button>
          <span style="font-size:15px">${esc(monthName)}</span>
          <span style="display:flex;gap:4px">
            <button type="button" class="m-btn sm" style="min-height:32px;padding:4px 10px" data-cal-nav="today">Today</button>
            <button type="button" class="m-btn sm" style="min-height:32px;padding:4px 10px" data-cal-nav="next">›</button>
          </span>
        </div>
        <div class="m-cal-dow">${dow.map((x) => `<span>${x}</span>`).join("")}</div>
        <div class="m-cal-grid">
          ${cells.map((c) => {
            const evs = eventsByDate[c.iso] || [];
            const kinds = [...new Set(evs.map((e) => e.kind))];
            return `<button type="button" class="m-cal-cell ${c.other ? "other" : ""} ${c.iso === td ? "today" : ""} ${c.iso === sel ? "selected" : ""}" data-cal-day="${c.iso}">
              <span>${c.day}</span>
              <span class="m-cal-dots">${kinds.map((k) => `<span class="m-cal-dot ${k}"></span>`).join("")}</span>
            </button>`;
          }).join("")}
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:11px" class="m-muted">
          <span><span class="m-cal-dot tx"></span> Money</span>
          <span><span class="m-cal-dot bill"></span> Bills / Work</span>
          <span><span class="m-cal-dot rem"></span> Reminders / School</span>
          <span><span class="m-cal-dot fit"></span> Fitness / DG</span>
        </div>
      </div>
      <div class="m-card">
        <div class="m-card-title"><span>${esc(sel)}</span><span class="m-pill neutral">${selEvs.length} item${selEvs.length === 1 ? "" : "s"}</span></div>
        ${selEvs.length
          ? selEvs.map((e) => `<div class="m-row"><div class="m-row-main"><div class="m-row-title"><span class="m-cal-dot ${e.kind}" style="margin-right:6px;vertical-align:middle"></span>${esc(e.title)}</div>${e.sub ? `<div class="m-row-sub">${esc(e.sub)}</div>` : ""}</div></div>`).join("")
          : `<div class="m-muted" style="font-size:12.5px">Nothing scheduled on this day yet.</div>`}
        <div class="m-btn-row">
          <button type="button" class="m-btn primary sm" id="btn-cal-add-rem">+ Reminder</button>
          <button type="button" class="m-btn sm" id="btn-cal-add-tx">+ Transaction</button>
        </div>
      </div>`;
  }

  function safeBind(fn) {
    try { fn(); } catch (err) { console.error("LifeLedger bind warning:", err); }
  }

  // Permanent document-level event delegation so Settings & Calendar taps
  // NEVER go dead even if an async sync/notification poll triggers render() mid-tap.
  function initDelegatedEvents() {
    if (window.__llDelegated) return;
    window.__llDelegated = true;
    document.addEventListener("click", (e) => {
      const target = e.target && e.target.closest ? e.target : null;
      if (!target || target === document.documentElement || target === document.body) return;
      const inRoot = (sel) => {
        const el = target.closest(sel);
        return (el && el !== document.documentElement && el !== document.body) ? el : null;
      };
      const focusLvlBtn = inRoot("button[data-focus-lvl]");
      if (focusLvlBtn) {
        setFocusLevel(focusLvlBtn.dataset.focusLvl);
        if (focusLvlBtn.dataset.focusClose === "1") closeSheet();
        render();
        return;
      }
      const openFocusBtn = inRoot("[data-open-focus-lvl]");
      if (openFocusBtn) {
        openFocusLevelSheet();
        return;
      }
      const moreSub = inRoot("[data-more-sub]");
      if (moreSub) {
        state.tab = "more";
        state.moreSub = moreSub.dataset.moreSub || "";
        render();
        window.scrollTo(0, 0);
        if (state.moreSub === "server_admin" && isServerAdmin()) loadMobileServerAdmin(false);
        return;
      }
      const depthBtn = target.closest("[data-settings-depth]");
      if (depthBtn) {
        savePref("settings_adv", depthBtn.dataset.settingsDepth === "advanced" ? "1" : "0");
        render();
        return;
      }
      const fitBtn = target.closest("[data-fit-mode]");
      if (fitBtn) {
        savePref("fitness_nav_mode", fitBtn.dataset.fitMode);
        toast(`Fitness layout: ${fitBtn.textContent} ✓`);
        render();
        return;
      }
      const modeBtn = target.closest("[data-more-mode]");
      if (modeBtn) {
        state.mode = modeBtn.dataset.moreMode;
        savePref("mode", state.mode);
        render();
        return;
      }
      const focusBtn = target.closest("[data-more-focus]");
      if (focusBtn) {
        state.focus = focusBtn.dataset.moreFocus;
        savePref("focus", state.focus);
        const pr = FOCUS_PRESETS[state.focus];
        if (pr) state.tab = pr.tabs[0][0];
        render();
        return;
      }
      const calNav = target.closest("[data-cal-nav]");
      if (calNav) {
        const dir = calNav.dataset.calNav;
        if (dir === "today") {
          const td = todayISO();
          state.calMonth = td.slice(0, 7);
          state.calSelected = td;
        } else {
          const [yS, mS] = (state.calMonth || todayISO().slice(0, 7)).split("-");
          const dt = new Date(Number(yS), Number(mS) - 1 + (dir === "next" ? 1 : -1), 1);
          state.calMonth = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
        }
        render();
        return;
      }
      const calDay = target.closest("[data-cal-day]");
      if (calDay) {
        state.calSelected = calDay.dataset.calDay;
        render();
        return;
      }
      if (target.closest("#btn-cal-add-rem") || target.closest("#btn-ci-add-rem")) { openReminderSheet(); return; }
      if (target.closest("#btn-cal-add-tx") || target.closest("#btn-ci-add-tx")) { openTxSheet(); return; }
      if (target.closest("#btn-ci-add-wk")) { openWorkoutSheet(); return; }
      if (target.closest("#btn-open-ci")) { state.prevTab = state.tab; state.tab = "checkin"; render(); window.scrollTo(0, 0); return; }
      if (target.closest("#btn-med-add")) { openAddMedSheet(null); return; }
      const medSlotBtn = target.closest("[data-m-med-slot]");
      if (medSlotBtn) {
        const [mid, st, slot] = medSlotBtn.dataset.mMedSlot.split("|");
        logMedDose(mid, st, slot || "");
        return;
      }
      const medEditBtn = target.closest("[data-m-med-edit]");
      if (medEditBtn) {
        const hit = tbl("medications").find((m) => String(m.id) === String(medEditBtn.dataset.mMedEdit));
        if (hit) openAddMedSheet(hit);
        return;
      }
      const medRefillBtn = target.closest("[data-m-med-refill]");
      if (medRefillBtn) {
        const hit = tbl("medications").find((m) => String(m.id) === String(medRefillBtn.dataset.mMedRefill));
        if (hit) {
          hit.pills_remaining = Math.round(((Number(hit.pills_remaining || 0)) + 30) * 100) / 100;
          commitLocalEdit(`Refilled ${hit.name} (+30) 💊`);
        }
        return;
      }
      if (target.closest("#btn-m-med-plan-add")) { openMedPlanSheet(null, false); return; }
      const mPlanTplBtn = target.closest("[data-m-plan-tpl]");
      if (mPlanTplBtn) {
        const td = todayISO();
        const tpls = {
          taper: { name: "Steroid Taper", plan_type: "taper", start_date: td, color_hex: "#f59e0b", repeat_loop: 0, steps: [{ label: "40 mg", duration_days: 3, dosage: "40 mg", times: ["08:00"], with_food: true, instructions: "Take with breakfast." }, { label: "30 mg", duration_days: 3, dosage: "30 mg", times: ["08:00"], with_food: true, instructions: "Step down." }, { label: "20 mg", duration_days: 3, dosage: "20 mg", times: ["08:00"], with_food: true, instructions: "Step down." }, { label: "10 mg", duration_days: 3, dosage: "10 mg", times: ["08:00"], with_food: true, instructions: "Final days, then stop." }] },
          titration: { name: "Titration Ramp", plan_type: "titration", start_date: td, color_hex: "#3b82f6", repeat_loop: 0, steps: [{ label: "Week 1 Starter", duration_days: 7, dosage: "25 mg", times: ["08:00"], with_food: true, instructions: "Start low." }, { label: "Week 2 Step Up", duration_days: 7, dosage: "50 mg", times: ["08:00"], with_food: true, instructions: "Step up if tolerated." }, { label: "Maintenance", duration_days: 30, dosage: "100 mg", times: ["08:00"], with_food: true, instructions: "Full dose." }] },
          course: { name: "10-Day Course", plan_type: "course", start_date: td, color_hex: "#10b981", repeat_loop: 0, steps: [{ label: "Full Course", duration_days: 10, dosage: "500 mg", times: ["08:00", "20:00"], with_food: true, instructions: "Finish all 10 days." }] },
          cycle: { name: "5 On / 2 Off Cycle", plan_type: "cycle", start_date: td, color_hex: "#22c55e", repeat_loop: 1, steps: [{ label: "ON Days", duration_days: 5, dosage: "1 dose", times: ["08:00"], with_food: false, instructions: "Take normally." }, { label: "OFF Days", duration_days: 2, dosage: "Skip", times: [], with_food: false, instructions: "Rest days." }] },
        };
        openMedPlanSheet(tpls[mPlanTplBtn.dataset.mPlanTpl] || null, true);
        return;
      }
      const mPlanEditBtn = target.closest("[data-m-plan-edit]");
      if (mPlanEditBtn) {
        const hit = tbl("medication_plans").find((p) => String(p.id) === String(mPlanEditBtn.dataset.mPlanEdit));
        if (hit) openMedPlanSheet(computeMobileMedPlanState(hit, todayISO()), false);
        return;
      }
      const mPlanLogBtn = target.closest("[data-m-plan-log]");
      if (mPlanLogBtn) {
        const [mid, dose] = String(mPlanLogBtn.dataset.mPlanLog || "").split("|");
        logMedDose(mid, "taken", dose || "plan");
        return;
      }
      const ciShiftBtn = target.closest("[data-ci-shift-tog]");
      if (ciShiftBtn) {
        const hit = tbl("work_shifts").find((s) => String(s.id) === String(ciShiftBtn.dataset.ciShiftTog));
        if (hit) {
          const done = !(hit.status === "completed" || hit.confirmed);
          hit.status = done ? "completed" : "scheduled";
          hit.confirmed = done ? 1 : 0;
          commitLocalEdit(done ? "Shift marked worked ✓" : "Shift unmarked");
        }
        return;
      }
      const ciBillBtn = target.closest("[data-ci-bill-paid]");
      if (ciBillBtn) { markBillPaidToday(ciBillBtn.dataset.ciBillPaid); return; }
      const ciJump = target.closest("[data-ci-jump]");
      if (ciJump) {
        const el = document.getElementById(ciJump.dataset.ciJump);
        if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (target.closest("#btn-mw-add-shift")) {
        openSheet(`<h3>+ Work Shift</h3><form id="mw-sh-f" style="display:flex;flex-direction:column;gap:9px"><input class="m-input" name="role" required placeholder="Role / Job" /><input class="m-input" type="date" name="shift_date" value="${todayISO()}" /><div class="m-grid-2"><input class="m-input" type="number" step="0.25" name="hours" required placeholder="Hours" /><input class="m-input" type="number" step="0.01" name="hourly_rate" placeholder="$/hr" /></div><button type="submit" class="m-btn primary">Save Shift</button></form>`);
        document.getElementById("mw-sh-f").onsubmit = async (ev) => { ev.preventDefault(); const f = ev.target; const arr = ensureTable("work_shifts"); arr.push({ id: nextId(arr), role: f.role.value.trim(), shift_date: f.shift_date.value, hours: Number(f.hours.value || 0), hourly_rate: Number(f.hourly_rate.value || 0) }); closeSheet(); await commitLocalEdit("Shift saved 💼"); };
        return;
      }
      if (target.closest("#btn-mw-add-spark")) {
        openMobileGigLogSheet();
        return;
      }
      if (target.closest("#btn-msch-add-asg")) {
        openSheet(`<h3>+ Assignment</h3><form id="msch-f" style="display:flex;flex-direction:column;gap:9px"><input class="m-input" name="title" required placeholder="Assignment title" /><input class="m-input" name="course" placeholder="Class (e.g. CSC-300)" /><input class="m-input" type="date" name="due_date" value="${todayISO()}" /><button type="submit" class="m-btn primary">Save Assignment</button></form>`);
        document.getElementById("msch-f").onsubmit = async (ev) => { ev.preventDefault(); const f = ev.target; const arr = ensureTable("assignments"); arr.push({ id: nextId(arr), title: f.title.value.trim(), course: f.course.value.trim(), due_date: f.due_date.value, status: "pending" }); closeSheet(); await commitLocalEdit("Assignment added 🎓"); };
        return;
      }
      if (target.closest("#btn-mveh-add")) {
        openSheet(`<h3>+ Vehicle</h3><form id="mveh-f" style="display:flex;flex-direction:column;gap:9px"><input class="m-input" name="name" required placeholder="e.g. 2019 Toyota Corolla" /><input class="m-input" type="number" name="mileage" placeholder="Current mileage" /><button type="submit" class="m-btn primary">Save Vehicle</button></form>`);
        document.getElementById("mveh-f").onsubmit = async (ev) => { ev.preventDefault(); const f = ev.target; const arr = ensureTable("vehicles"); arr.push({ id: nextId(arr), name: f.name.value.trim(), mileage: Number(f.mileage.value || 0) }); closeSheet(); await commitLocalEdit("Vehicle saved 🚗"); };
        return;
      }
      const thModeBtn = inRoot("button[data-more-theme-mode]");
      if (thModeBtn) {
        try { localStorage.removeItem("ll_m_colors"); } catch {}
        const [tk, tm] = thModeBtn.dataset.moreThemeMode.split(":");
        savePref("theme_mode", tm);
        state.themeMode = tm;
        state.theme = applyTheme(tk, tm);
        savePref("theme", state.theme);
        toast(`${getMobileThemeLabel(state.theme)} — ${tm === "light" ? "Light" : "Dark"} mode`);
        render();
        return;
      }
      const glModeBtn = inRoot("button[data-m-theme-mode]");
      if (glModeBtn) {
        const tm = glModeBtn.dataset.mThemeMode;
        savePref("theme_mode", tm);
        state.themeMode = tm;
        state.theme = applyTheme(state.theme, tm);
        toast(`${getMobileThemeLabel(state.theme)} — ${tm === "light" ? "Light" : "Dark"} mode`);
        render();
        return;
      }
      const thBtn = inRoot("[data-more-theme]");
      if (thBtn && !target.closest("[data-more-theme-mode]")) {
        try { localStorage.removeItem("ll_m_colors"); } catch {}
        const tk = thBtn.dataset.moreTheme;
        const curM = state.themeMode || "dark";
        const nextM = state.theme === tk ? (curM === "dark" ? "light" : "dark") : curM;
        savePref("theme_mode", nextM);
        state.themeMode = nextM;
        state.theme = applyTheme(tk, nextM);
        savePref("theme", state.theme);
        toast(`${getMobileThemeLabel(state.theme)} — ${nextM === "light" ? "Light" : "Dark"} mode`);
        render();
        return;
      }
      const radBtn = inRoot("button[data-pref-radius]");
      if (radBtn) { savePref("radius", radBtn.dataset.prefRadius); applyAppearancePrefs(); render(); return; }
      const denBtn = inRoot("button[data-pref-density]");
      if (denBtn) {
        try { localStorage.removeItem("ll_m_card_gap"); localStorage.removeItem("ll_m_card_pad"); } catch {}
        savePref("density", denBtn.dataset.prefDensity); applyAppearancePrefs(); render(); return;
      }
      const sclBtn = inRoot("button[data-pref-scale]");
      if (sclBtn) { savePref("font_scale", sclBtn.dataset.prefScale); applyAppearancePrefs(); render(); return; }
      const fntBtn = inRoot("button[data-pref-font]");
      if (fntBtn) { savePref("font_family", fntBtn.dataset.prefFont); applyAppearancePrefs(); render(); return; }
      const layBtn = inRoot("button[data-app-layout]");
      if (layBtn) {
        const pickedLay = layBtn.dataset.appLayout;
        savePref("app_layout", pickedLay);
        if (pickedLay === "power_8") {
          const p8 = NAV_BAR_SIZE_PRESETS["8"].tabs.filter((k) => k === "more" || !isTabDisabled(k));
          saveCustomNavTabs(state.focus, p8);
          toast("Applied 8-Tab Power Bar!");
        }
        applyAppearancePrefs(); render(); return;
      }
      const mLayBtn = inRoot("button[data-mobile-layout-opt]");
      if (mLayBtn) {
        try { localStorage.removeItem("ll_m_card_gap"); localStorage.removeItem("ll_m_card_pad"); } catch {}
        savePref("mobile_layout", mLayBtn.dataset.mobileLayoutOpt); applyAppearancePrefs(); toast("Mobile display layout updated!"); render(); return;
      }
      const clutterBtn = inRoot("button[data-m-clutter]");
      if (clutterBtn) {
        const p = clutterBtn.dataset.mClutter;
        if (p === "accessible") { state.mode = "simple"; savePref("mode", "simple"); savePref("font_scale", "110"); savePref("density", "cozy"); savePref("hide_fab", "0"); savePref("hide_nav_lbl", "0"); }
        else if (p === "minimal") { state.mode = "basic"; savePref("mode", "basic"); savePref("hide_sub", "1"); savePref("hide_rev", "1"); savePref("hide_fab", "1"); savePref("hide_nav_lbl", "1"); savePref("density", "standard"); }
        else if (p === "power") { state.mode = "analyst"; savePref("mode", "analyst"); savePref("font_scale", "90"); savePref("density", "ultra"); savePref("hide_sub", "0"); savePref("hide_rev", "0"); savePref("hide_fab", "0"); savePref("hide_nav_lbl", "0"); }
        else { state.mode = "basic"; savePref("mode", "basic"); savePref("font_scale", "100"); savePref("density", "standard"); savePref("hide_sub", "0"); savePref("hide_rev", "0"); savePref("hide_fab", "0"); savePref("hide_nav_lbl", "0"); }
        applyAppearancePrefs(); toast(`Applied ${p} preset!`); render(); return;
      }
      if (target.closest("#btn-m-notif-enable")) {
        (async () => {
          try {
            savePref("notif_enabled", "1");
            if (!("Notification" in window) || typeof Notification.requestPermission !== "function") {
              toast("On iPhone, add to Home Screen (iOS 16.4+) first — or use .ics alarms!", true);
              return;
            }
            const perm = await Notification.requestPermission();
            savePref("notif_enabled", "1");
            savePref("notif_prompt_dismissed", perm === "granted" ? "1" : "0");
            if (perm === "granted") {
              toast("iOS Notifications enabled! Sending test alert… 🔔");
              await sendMobileNotification("LifeLedger Notifications Live! 🎉", "You'll now receive check-in, med, bill & security alerts right here.", { force: true, category: "test", nav: "checkin" });
              if (state.auth && state.auth.token && navigator.onLine) {
                subscribeMobileWebPush({ silent: true }).then((ok) => { if (ok) render(); }).catch(() => {});
              }
            } else if (perm === "denied") {
              toast("Blocked by iOS. Allow in Settings → Notifications → LifeLedger, or export .ics alarms.", true);
            } else {
              toast("In-app alerts & inbox stay ON — tap Allow anytime for iOS banners.");
            }
            render();
          } catch { toast("Notifications unavailable here — use .ics alarms below.", true); }
        })();
        return;
      }
      if (target.closest("#btn-today-notif-dismiss")) { savePref("notif_prompt_dismissed", "1"); render(); return; }
      if (target.closest("#btn-today-notif-ics")) { exportCheckinIcsAlarms(); return; }
      if (target.closest("#btn-hdr-notif")) { openMobileNotifCenter(); return; }
      if (target.closest("#btn-m-notif-inbox")) { openMobileNotifCenter(); return; }
      const openGigBtn = target.closest("[data-open-gig-log]");
      if (openGigBtn) { openMobileGigLogSheet(openGigBtn.dataset.openGigLog); return; }
      const gigPackBtn = target.closest("[data-m-gig-preset]");
      if (gigPackBtn) {
        const pid = gigPackBtn.dataset.mGigPreset;
        const allow = new Set(GIG_PACK_ALLOW[pid] || []);
        const next = getMobileGigPlatforms().map((p) => ({ ...p, enabled: allow.has(p.id) }));
        saveMobileGigPlatforms(next, pid);
        return;
      }
      const gigCdayBtn = target.closest("[data-m-gig-cday]");
      if (gigCdayBtn) {
        const [idxStr, dStr] = gigCdayBtn.dataset.mGigCday.split("|");
        const i = Number(idxStr), d = Number(dStr);
        const next = getMobileGigPlatforms().map((p) => ({ ...p }));
        if (next[i]) {
          const s = new Set((next[i].custom_days || []).map(Number));
          if (s.has(d)) s.delete(d); else s.add(d);
          next[i].custom_days = Array.from(s).sort((a, b) => a - b);
          saveMobileGigPlatforms(next, "custom");
        }
        return;
      }
      if (target.closest("#btn-m-webpush-enable")) { subscribeMobileWebPush({ silent: false }); return; }
      if (target.closest("#btn-m-webpush-disable")) { unsubscribeMobileWebPush(); return; }
      if (target.closest("#btn-m-webpush-test")) { testMobileWebPush(); return; }
      if (target.closest("#btn-m-webpush-check")) { fetchWebPushStatus({ autoSync: false }).then(() => fetchMobileServerDeps()).then(() => { toast("Checked server Web Push status ✓"); render(); }); return; }
      if (target.closest("#btn-m-push-sched-sync")) { syncMobilePushSchedulesToServer(); return; }
      if (target.closest("#btn-m-push-sched-clear")) { clearMobilePushSchedulesFromServer(); return; }
      if (target.closest("#btn-m-srv-deps-check")) { fetchMobileServerDeps().then(() => { toast("Checked server dependencies ✓"); render(); }); return; }
      if (target.closest("#btn-m-srv-deps-install-all")) { installMobileServerDep("all"); return; }
      const mSrvDepBtn = target.closest("[data-m-srv-dep-install]");
      if (mSrvDepBtn) { installMobileServerDep(mSrvDepBtn.dataset.mSrvDepInstall); return; }
      if (target.closest("#btn-m-notif-test")) { sendMobileNotification("LifeLedger Test Alert", "Notifications are working on this device! 🎉", { force: true, category: "test", nav: "checkin" }); return; }
      if (target.closest("#btn-m-notif-reset")) {
        const defs = { focus_level: "3", notif_delivery: "both", notif_min_sev: "info", notif_admin: "1", notif_security: "1", notif_checkin: "1", notif_meds: "1", notif_reminders: "1", notif_bills: "1", notif_sync: "0", notif_updates: "1", notif_quiet_enabled: "0", notif_quiet_start: "22:00", notif_quiet_end: "07:30", notif_quiet_bypass_crit: "1", notif_vibrate: "1" };
        Object.entries(defs).forEach(([k, v]) => savePref(k, v));
        toast("Notification defaults restored ✓"); render(); return;
      }
      if (target.closest("#btn-m-srv-notifs-refresh")) {
        pollServerNotifications(true).then(() => { toast("Checked server alerts ✓"); render(); });
        return;
      }
      if (target.closest("#btn-m-export-ics")) { exportCheckinIcsAlarms(); return; }
      if (target.closest("#btn-adv-clear-q")) {
        if (!confirm("Clear the pending offline sync queue? Only do this if a queued edit is stuck.")) return;
        clearPendingOps().then(() => { state.dirty = false; toast("Sync queue cleared."); render(); });
        return;
      }
      if (target.closest("#btn-adv-reset-prefs")) {
        if (!confirm("Reset all mobile display & behavior preferences? Your encrypted data and sign-in will stay untouched.")) return;
        ["default_tab","currency_sym","date_fmt","week_start","compact_nums","privacy_blur","confirm_delete","hide_nav_lbl","hide_fab","hide_sub","hide_rev","auto_push_edits","auto_sync_resume"].forEach((k) => {
          try { localStorage.removeItem("ll_m_" + k); } catch {}
        });
        applyAppearancePrefs(); toast("Preferences reset ✓"); render(); return;
      }
      if (target.closest("#btn-more-nav-edit")) { openNavEditorSheet(); return; }
      if (target.closest("#btn-more-dis-tabs")) { openDisableTabsSheet(); return; }
      if (target.closest("#btn-more-people")) { openPeopleManagerSheet("disc_golf"); return; }
      if (target.closest("#btn-more-courses")) { openCourseManagerSheet(); return; }
      if (target.closest("#btn-open-dev-mode")) { openDevModeSheet(); return; }
      if (target.closest("#btn-more-sync")) { syncNow(); return; }
      if (target.closest("#btn-bak-now")) { exportDecryptedBackup(); return; }
      if (target.closest("#btn-bak-snooze")) {
        savePref("backup_snooze_until", String(Date.now() + 14 * 86400000));
        toast("Reminder snoozed for 14 days.");
        render();
        return;
      }
      if (target.closest("#btn-bak-mute")) {
        savePref("hide_backup_reminder", "1");
        toast("Backup reminder hidden (re-enable in Account & Security).");
        render();
        return;
      }
      if (target.closest("#btn-more-switch-mode")) { openSwitchAuthModeSheet(); return; }
      if (target.closest("#btn-more-2fa")) { openMobileTwoFASheet(); return; }
      if (target.closest("#btn-more-recgen")) { openRegenerateRecoverySheet(); return; }
      if (target.closest("#btn-uk-reset-vault") || target.closest("#btn-more-reset-key") || target.closest("#btn-adv-reset-key")) { openResetKeyArchiveSheet(); return; }
      if (target.closest("#btn-more-wipe-local")) { openWipeLocalSheet(); return; }
      if (target.closest("#btn-more-del-account") || target.closest("#btn-adv-del-account")) { openDeleteAccountSheet(); return; }
      if (target.closest("#btn-help-open-imp")) { openImportHubSheet(); return; }
      if (target.closest("#btn-reset-colors")) { try { localStorage.removeItem("ll_m_colors"); } catch {} applyAppearancePrefs(); toast("Colors reset to theme."); render(); return; }
      if (target.closest("#btn-m-save-studio")) {
        savePref("bg_image", (document.getElementById("m-bg-image")?.value || "").trim());
        savePref("custom_css", document.getElementById("m-custom-css")?.value || "");
        applyAppearancePrefs(); toast("Saved Limitless Studio ✨"); return;
      }
      const bioTtlBtn = target.closest("[data-bio-ttl]");
      if (bioTtlBtn) { savePref("bio_timeout_s", bioTtlBtn.dataset.bioTtl); toast("Re-lock timeout saved."); render(); return; }
      const pwTog = target.closest("[data-toggle-pw]");
      if (pwTog) {
        const inp = document.getElementById(pwTog.dataset.togglePw);
        if (inp) {
          const showing = inp.type === "text";
          inp.type = showing ? "password" : "text";
          pwTog.textContent = showing ? "Show" : "Hide";
        }
        return;
      }
      if (target.closest("#btn-more-adv-toggle")) { state.moreAdvOpen = !state.moreAdvOpen; render(); return; }
      if (target.closest("#btn-more-joint")) { openJointSheet(); return; }
      if (target.closest("#btn-more-links")) { openLinkedAccountsSheet(); return; }
      if (target.closest("#btn-more-pull")) { requireBioScope("security", "Force Pull", () => { if (state.dirty && !confirm("Discard unsynced phone changes?")) return; pullLatestFromServer({ force: true }); }); return; }
      if (target.closest("#btn-more-export")) { requireBioScope("exports", "JSON Export", exportDecryptedBackup); return; }
      if (target.closest("#btn-more-check-upd")) {
        (async () => {
          await fetchHealth();
          if (state.swReg) await state.swReg.update().catch(() => {});
          const remotePwa = (state.serverHealth && state.serverHealth.pwa_version) || PWA_VERSION;
          if (remotePwa !== PWA_VERSION) { state.updateAvailable = true; toast(`New PWA v${remotePwa} ready!`); render(); }
          else toast(`Up to date (PWA v${PWA_VERSION}).`);
        })();
        return;
      }
      const srvBrBtn = target.closest("[data-m-srv-branch]");
      if (srvBrBtn && isServerAdmin()) {
        const pick = normalizeSrvBranch(srvBrBtn.dataset.mSrvBranch);
        state.srvAdmin.branch = pick;
        try { localStorage.setItem("ll_m_srv_upd_branch", pick); } catch {}
        loadMobileServerAdmin(false);
        return;
      }
      const qlSet = target.closest("[data-m-ql-set]");
      if (qlSet) {
        const [tblNm, rid] = String(qlSet.dataset.mQlSet || "").split(":");
        const url = prompt(`Set Pay / App link for "${qlSet.dataset.mQlName}"\n(e.g. https://chase.com, chase://, venmo://, capitalone://, cashapp://):`, qlSet.dataset.mQlUrl || "");
        if (url === null) return;
        const cleanU = url.trim();
        if (cleanU && !/^[a-z][a-z0-9+.-]{1,31}:\/\//i.test(cleanU)) { toast("Use https://... or an app scheme like chase://", true); return; }
        if (/^(javascript|data|vbscript|file):/i.test(cleanU)) { toast("Blocked unsafe link scheme.", true); return; }
        const lbl = cleanU ? (prompt("Short button label (optional):", qlSet.dataset.mQlLbl || "Open App") || "") : "";
        const arr = ensureTable(tblNm);
        const row = arr.find((r) => String(r.id) === String(rid));
        if (row) { row.pay_url = cleanU; row.pay_label = lbl.slice(0, 40); commitLocalEdit(`Updated link for ${qlSet.dataset.mQlName}`); }
        return;
      }
      const sdDis = target.closest("[data-m-sd-dis]");
      if (sdDis) {
        try {
          const arr = JSON.parse(localStorage.getItem("ll_m_sd_dismissed") || "[]");
          if (!arr.includes(sdDis.dataset.mSdDis)) arr.push(sdDis.dataset.mSdDis);
          localStorage.setItem("ll_m_sd_dismissed", JSON.stringify(arr));
        } catch {}
        toast("Dismissed.");
        safeBgRender();
        return;
      }
      if (target.closest("#btn-m-sd-restore")) {
        try { localStorage.removeItem("ll_m_sd_dismissed"); } catch {}
        toast("Dismissed detections restored.");
        safeBgRender();
        return;
      }
      const sdAddSub = target.closest("[data-m-sd-add-sub]");
      if (sdAddSub) {
        try {
          const b = JSON.parse(decodeURIComponent(sdAddSub.dataset.mSdAddSub || "{}"));
          const subs = ensureTable("subscriptions");
          const nextId = subs.reduce((m, r) => Math.max(m, Number(r.id || 0)), 0) + 1;
          subs.push({
            id: nextId,
            name: b.name,
            vendor: b.name,
            category: b.cat || "Phone & Subscriptions",
            sub_type: b.isVar ? "bill" : "subscription",
            amount: Number(b.amount || 0),
            is_variable: b.isVar ? 1 : 0,
            frequency: b.freq || "monthly",
            next_due_date: b.nextDue || todayISO(),
            account_id: b.accId || null,
            tx_type: "expense",
            auto_deduct: 0,
            status: "active",
            notes: "Added via Mobile Smart Detector",
          });
          const dis = JSON.parse(localStorage.getItem("ll_m_sd_dismissed") || "[]");
          if (b.fp && !dis.includes(b.fp)) { dis.push(b.fp); localStorage.setItem("ll_m_sd_dismissed", JSON.stringify(dis)); }
          commitLocalEdit(`Added detected bill "${b.name}"`);
        } catch (err) { toast(err.message || "Could not add bill", true); }
        return;
      }
      if (window.LifeLedgerWrapped && state.moreSub === "wrapped") {
        if (!state.mWrapUi) state.mWrapUi = { idx: 0, grid: false, playing: false, year: window.LifeLedgerWrapped.getActiveYear() };
        const stopW = () => { if (window.__llMWrTimer) { clearInterval(window.__llMWrTimer); window.__llMWrTimer = null; } state.mWrapUi.playing = false; };
        if (target.closest("#btn-wr-prev")) { stopW(); state.mWrapUi.idx = Math.max(0, state.mWrapUi.idx - 1); safeBgRender(); return; }
        if (target.closest("#btn-wr-next")) { stopW(); state.mWrapUi.idx++; safeBgRender(); return; }
        if (target.closest("#btn-wr-grid")) { stopW(); state.mWrapUi.grid = !state.mWrapUi.grid; safeBgRender(); return; }
        if (target.closest("#btn-wr-play")) {
          if (state.mWrapUi.playing) { stopW(); safeBgRender(); return; }
          state.mWrapUi.playing = true;
          const mx = window.LifeLedgerWrapped.buildSlides(state._lastMWrapped || {}).length - 1;
          window.__llMWrTimer = setInterval(() => {
            if (state.moreSub !== "wrapped") { stopW(); return; }
            if (state.mWrapUi.idx < mx) { state.mWrapUi.idx++; safeBgRender(); }
            else { stopW(); safeBgRender(); }
          }, 4500);
          safeBgRender(); return;
        }
        if (target.closest("#btn-wr-copy")) {
          const txt = window.LifeLedgerWrapped.formatShareText(state._lastMWrapped || {});
          navigator.clipboard && navigator.clipboard.writeText(txt).then(() => toast("Copied Wrapped summary! ✨")).catch(() => toast("Copy unavailable", true));
          return;
        }
        if (target.closest("#btn-wr-dismiss")) {
          stopW();
          const ys = String((state._lastMWrapped && state._lastMWrapped.year) || window.LifeLedgerWrapped.getActiveYear());
          savePref("wrapped_dismissed_year", ys);
          savePref("dev_wrapped_force_enabled", "0");
          state.moreSub = "";
          toast(`Hid ${ys} Wrapped (re-enable anytime in Advanced Settings).`);
          safeBgRender(); return;
        }
        const jmp = target.closest("[data-wr-jump]");
        if (jmp) { state.mWrapUi.idx = Number(jmp.dataset.wrJump); state.mWrapUi.grid = false; safeBgRender(); return; }
      }
      if (window.MobileCycleTracker && window.MobileCycleTracker.handleClick(target, { state, tbl, ensureTable, readPref, savePref, commit: commitLocalEdit, toast, rerender: safeBgRender })) return;
      if (window.MobileShortcutsHub && window.MobileShortcutsHub.handleClick(target, {
        state,
        api,
        tbl,
        upsert: (tableName, obj) => {
          if (!state.snapshot) state.snapshot = { tables: {} };
          if (!state.snapshot.tables) state.snapshot.tables = {};
          if (!Array.isArray(state.snapshot.tables[tableName])) state.snapshot.tables[tableName] = [];
          const arr = state.snapshot.tables[tableName];
          if (obj.id != null) {
            const idx = arr.findIndex((r) => String(r.id) === String(obj.id));
            if (idx >= 0) { arr[idx] = { ...arr[idx], ...obj }; return; }
          }
          const maxId = arr.reduce((m, r) => Math.max(m, Number(r.id || 0) || 0), 0);
          arr.push({ ...obj, id: obj.id != null ? obj.id : maxId + 1 });
        },
        saveLocal: () => saveEncryptedLocalSnapshot(),
        toast,
        rerender: safeBgRender,
      })) return;
      if (window.MobileServerAdmin && window.MobileServerAdmin.handleClick(target, { state, api, toast, rerender: safeBgRender })) return;
      if (target.closest("#btn-m-exp-loan-toggle")) {
        const next = readPref("exp_auto_loan_payment_enabled", "0") === "1" ? "0" : "1";
        savePref("exp_auto_loan_payment_enabled", next);
        toast(next === "1" ? "Experimental Auto Loan Payments: ON" : "Auto Loan Payments: OFF");
        render();
        return;
      }
      if (target.closest("#btn-m-exp-loan-scan")) {
        const n = matchMobileLoanPayments(false);
        if (n > 0) commitLocalEdit(`Matched ${n} loan payment(s)!`);
        else toast("No unambiguous loan payment matches found.");
        return;
      }
      if (target.closest("#btn-m-auto-upd-main")) {
        const nv = readPref("auto_update_main_enabled", "0") === "1" ? "0" : "1";
        savePref("auto_update_main_enabled", nv);
        toast(`Mobile Auto-Update (main): ${nv === "1" ? "ON" : "OFF"}`);
        render(); return;
      }
      if (target.closest("#btn-m-auto-upd-beta")) {
        const nv = readPref("dev_auto_update_beta_enabled", "0") === "1" ? "0" : "1";
        if (nv === "1" && !confirm("Enable automatic Beta updates on Mobile PWA?")) return;
        savePref("dev_auto_update_beta_enabled", nv);
        toast(`Dev Auto Beta Updates: ${nv === "1" ? "ON" : "OFF"}`);
        render(); return;
      }
      if (target.closest("#btn-m-auto-upd-alpha")) {
        const nv = readPref("dev_auto_update_alpha_enabled", "0") === "1" ? "0" : "1";
        if (nv === "1" && !confirm("Enable automatic ALPHA updates on Mobile PWA?")) return;
        savePref("dev_auto_update_alpha_enabled", nv);
        toast(`Dev Auto ALPHA Updates: ${nv === "1" ? "ON" : "OFF"}`);
        render(); return;
      }
      if (target.closest("#btn-m-srv-check")) { loadMobileServerAdmin(true); return; }
      if (target.closest("#btn-m-srv-restart")) { triggerMobileServerRestart(); return; }
      if (target.closest("#btn-m-srv-git-pull")) {
        const br = getSelectedSrvBranch();
        const st = state.srvAdmin.status || {};
        const isSwitch = Boolean(st.branch && !st.detached && normalizeSrvBranch(st.branch) !== br);
        const msg = isSwitch ? `Switch server from ${st.branch} to ${br} and pull latest? data/ & .env stay safe.` : `Pull latest ${br} commits onto the server? data/ & .env stay safe.`;
        if (confirm(msg)) runMobileServerAdminAction("git-pull", { branch: br, force_clean: Boolean(st.dirty || isSwitch) }, `Pulled ${br}! Tap Restart to apply.`);
        return;
      }
      if (target.closest("#btn-m-srv-git-init")) {
        const br = getSelectedSrvBranch();
        if (confirm(`Connect this server folder to GitHub on branch ${br}? data/ & .env stay untouched.`)) {
          runMobileServerAdminAction("git-init", { branch: br }, `Connected to GitHub (${br})!`);
        }
        return;
      }
      if (target.closest("#btn-m-srv-git-clean")) {
        if (confirm("Reset local edited server code files to match Git HEAD? data/, DB & .env stay safe.")) {
          runMobileServerAdminAction("git-clean", {}, "Local code reset to HEAD.");
        }
        return;
      }
      if (target.closest("#btn-m-srv-cloud")) {
        const br = getSelectedSrvBranch();
        if (confirm(`Download & apply latest ${br} directly from GitHub ZIP? A DB backup runs first; data/ & .env stay safe.`)) {
          runMobileServerAdminAction("cloud-sync", { branch: br }, `Cloud updated (${br})! Tap Restart to apply.`);
        }
        return;
      }
      if (target.closest("#btn-m-srv-zip-pick")) {
        const inp = document.getElementById("m-srv-zip-input");
        if (inp) { inp.value = ""; inp.click(); }
        return;
      }
      const srvRb = target.closest("[data-m-srv-rollback]");
      if (srvRb && isServerAdmin()) {
        const sha = srvRb.dataset.mSrvRollback;
        const sh = srvRb.dataset.mSrvShort;
        if (confirm(`Roll back server code to ${sh}? A SQLite backup runs first; data/ & .env stay safe.`)) {
          runMobileServerAdminAction("git-checkout", { sha, force_clean: Boolean(state.srvAdmin.status && state.srvAdmin.status.dirty) }, `Rolled back to ${sh}!`);
        }
        return;
      }
      if (target.closest("#btn-m-srv-toggle-mail") && isServerAdmin()) {
        (async () => {
          const cur = Boolean(state.srvAdmin.mailProxy && state.srvAdmin.mailProxy.enabled);
          const next = !cur;
          if (next && !confirm("Enable Mobile Mail Relay? Requests run over TLS-only SSRF-protected ports with zero storage/logging.")) return;
          try {
            const res = await api("/sync/v1/admin/mail-proxy", { method: "PUT", body: JSON.stringify({ enabled: next }) });
            state.srvAdmin.mailProxy = res;
            toast(`Mobile Mail Relay ${next ? "ENABLED" : "DISABLED"}!`);
            render();
          } catch (err) { toast(err.message || "Toggle failed.", true); }
        })();
        return;
      }
      if (target.closest("#btn-m-srv-toggle-mobile") && isServerAdmin()) {
        (async () => {
          const cur = Boolean(state.srvAdmin.mobileBlocked);
          const nextBlocked = !cur;
          if (nextBlocked && !confirm("Block ALL mobile app access? This will immediately lock out mobile clients (including THIS phone) until re-enabled from Desktop, Admin Console (/), or server terminal ('allow-mobile').")) return;
          try {
            const res = await api("/sync/v1/admin/mobile-access", { method: "PUT", body: JSON.stringify({ mobile_blocked: nextBlocked }) });
            state.srvAdmin.mobileBlocked = Boolean(res.mobile_blocked);
            toast(res.mobile_blocked ? "Mobile access BLOCKED." : "Mobile access ALLOWED.");
            render();
          } catch (err) { toast(err.message || "Toggle failed.", true); }
        })();
        return;
      }
      if (target.closest("#btn-more-lock")) {
        (async () => { Crypto.lock(); lockMailSession(); state.snapshot = null; await fetchKeystore().catch(() => {}); state.screen = "unlock"; render(); })();
        return;
      }
      if (target.closest("#btn-more-forget")) {
        requireBioScope("security", "Forget Device", async () => {
          if (!confirm("Sign out and wipe local keys & cached snapshots from this iPhone?")) return;
          try { await api("/sync/v1/auth/logout", { method: "POST", body: "{}" }); } catch {}
          Crypto.lock(); lockMailSession(); clearLocalMailCache(); await Store.wipeAll(); state.auth = null; state.snapshot = null; state.dirty = false; state.localRev = 0; state.screen = "auth"; render();
        });
        return;
      }
      const revDev = target.closest("[data-revoke-dev]");
      if (revDev) {
        (async () => {
          if (!confirm("Revoke this device session?")) return;
          try { await api(`/sync/v1/devices/${revDev.dataset.revokeDev}/revoke`, { method: "POST", body: "{}" }); toast("Device revoked."); await fetchDevices(); render(); }
          catch (err) { toast(err.message, true); }
        })();
        return;
      }
      if (target.closest("#btn-more-heartbeat")) {
        (async () => {
          const ok = await fetchHealth();
          await checkOfflineReadiness();
          toast(ok ? `Server online (${state.heartbeatMs} ms)` : (state.connState === "offline" ? "No internet connection" : `Server unreachable: ${state.connErr}`), !ok);
          render();
        })();
        return;
      }
      if (target.closest("#btn-more-retry-q")) {
        (async () => { await fetchHealth(); await syncNow(); await checkOfflineReadiness(); render(); })();
        return;
      }
      if (target.closest("#btn-more-wizard")) { openFirstRunWizard(); return; }
      if (target.closest("#btn-redo-iface-setup")) { openInterfaceSetupWizard(); return; }
      if (target.closest("#btn-settings-quick-mode")) {
        const nextTm = (state.themeMode || "dark") === "dark" ? "light" : "dark";
        savePref("theme_mode", nextTm);
        state.themeMode = nextTm;
        state.theme = applyTheme(state.theme, nextTm);
        toast(`${getMobileThemeLabel(state.theme)} — ${nextTm === "light" ? "Light" : "Dark"} mode`);
        render();
        return;
      }
      if (target.closest("#btn-more-sample")) {
        (async () => {
          if (!Starter) return;
          if (state.snapshot && !confirm("Replace current data with fresh sample data? (Export a backup first if needed.)")) return;
          state.snapshot = Starter.buildSampleSnapshot((state.auth && state.auth.username) || "Demo User");
          await commitLocalEdit("Sample data loaded! 🧪");
        })();
        return;
      }
      if (inRoot("#btn-m-match-transfers")) {
        const n = matchMobileTransfers();
        if (n) commitLocalEdit(`Matched ${n} transfer pair(s) ⇄`);
        else toast("No new unambiguous transfer pairs found.");
        return;
      }
      if (inRoot("#btn-m-teller-sync")) { syncMobileTellerAll(); return; }
      if (inRoot("#btn-m-teller-paste")) {
        openSheet(`<h3>Paste Teller Token</h3><div class="m-row-sub">Token stays only on this phone (never synced).</div><form id="m-teller-tok-form" style="display:flex;flex-direction:column;gap:9px"><div class="m-field"><label>Institution Name (optional)</label><input class="m-input" name="inst" placeholder="Chase, Credit Union…" /></div><div class="m-field"><label>Teller access_token</label><input class="m-input" type="password" name="tok" required placeholder="token_…" /></div><button type="submit" class="m-btn primary sm">Connect via Proxy</button></form>`);
        document.getElementById("m-teller-tok-form").onsubmit = async (ev) => {
          ev.preventDefault();
          const tok = ev.target.tok.value.trim();
          const instIn = ev.target.inst.value.trim();
          try {
            const accs = await mobileTellerReq("/accounts", tok);
            const list = Array.isArray(accs) ? accs : [];
            const inst = instIn || (list[0] && list[0].institution && list[0].institution.name) || "Connected Bank";
            const enrs = getMobileTellerEnrs();
            enrs.push({ institution_name: inst, access_token: tok, status: "active", accounts: list.map((a) => ({ id: a.id, name: a.name || "Account", type: a.type || "", last_four: a.last_four || "", sync_enabled: true, local_account_id: "" })) });
            saveMobileTellerEnrs(enrs); closeSheet(); toast(`Connected ${inst} (${list.length} account(s))!`); render();
          } catch (err) { toast(err.message, true); }
        };
        return;
      }
      if (inRoot("#btn-m-plaid-refresh")) {
        fetchMobilePlaidProxyConfig().then((info) => {
          state.plaidProxyInfo = info;
          const own = getMobilePlaidCfg();
          const hasOwn = Boolean(own.client_id && own.secret);
          if (hasOwn && info.allow_user_keys !== false) {
            toast(`Relay ready — using YOUR OWN Plaid keys (${own.env}, 0 host quota used) ✓`);
          } else if (info.can_use_shared) {
            toast(`Shared Host Plaid Key permitted (${info.env}) ✓`);
          } else {
            toast(info.reason || info.error || "Paste your own free Plaid keys below.", true);
          }
          render();
        });
        return;
      }
      if (inRoot("#btn-m-plaid-connect")) { openMobilePlaidConnect(); return; }
      if (inRoot("#btn-m-plaid-sync")) { syncMobilePlaidAll(); return; }
      if (inRoot("#btn-m-plaid-paste")) { openMobilePlaidPasteTokenSheet(); return; }
      if (inRoot("#btn-m-plaid-clear-keys")) {
        if (!confirm("Remove your saved Plaid Client ID & Secret from this phone?")) return;
        saveMobilePlaidCfg({ client_id: "", secret: "", env: "production" });
        toast("Local Plaid keys cleared."); render(); return;
      }
      const mPlEdit = inRoot("button[data-m-plaid-edit]");
      if (mPlEdit) { openMobilePlaidEditSheet(Number(mPlEdit.dataset.mPlaidEdit)); return; }
      const mPlAddMiss = inRoot("button[data-m-plaid-addmiss]");
      if (mPlAddMiss) { createMissingMobilePlaidAccounts(Number(mPlAddMiss.dataset.mPlaidAddmiss)); return; }
      const mPlDel = inRoot("button[data-m-plaid-del]");
      if (mPlDel) {
        const idx = Number(mPlDel.dataset.mPlaidDel);
        if (!confirm("Disconnect this Plaid bank from this phone? Historical transactions stay safe.")) return;
        const list = getMobilePlaidEnrs();
        const gone = list[idx];
        saveMobilePlaidEnrs(list.filter((_, i) => i !== idx));
        if (gone && gone.access_token) { mobilePlaidReq("/item/remove", {}, gone.access_token).catch(() => {}); }
        toast("Bank disconnected."); render(); return;
      }
      if (inRoot("#btn-m-teller-connect")) {
        (async () => {
          const info = await fetchMobileTellerProxyConfig();
          if (!info.enabled || !info.app_id) { toast("Stateless proxy isn't enabled on this server yet. Set TELLER_* in server .env or sync on Desktop.", true); return; }
          try {
            const TC = await loadTellerConnectWidget();
            TC.setup({
              applicationId: info.app_id, environment: info.env || "development",
              onSuccess: async (enrollment) => {
                try {
                  const accs = await mobileTellerReq("/accounts", enrollment.accessToken);
                  const list = Array.isArray(accs) ? accs : [];
                  const inst = (enrollment.enrollment && enrollment.enrollment.institution && enrollment.enrollment.institution.name) || "Connected Bank";
                  const enrs = getMobileTellerEnrs();
                  enrs.push({ institution_name: inst, access_token: enrollment.accessToken, status: "active", accounts: list.map((a) => ({ id: a.id, name: a.name || "Account", type: a.type || "", last_four: a.last_four || "", sync_enabled: true, local_account_id: "" })) });
                  saveMobileTellerEnrs(enrs); toast(`Connected ${inst}! Map accounts below.`); render();
                } catch (err) { toast(err.message, true); }
              },
            }).open();
          } catch (err) { toast(err.message, true); }
        })();
        return;
      }
      const bsDepth = inRoot("button[data-bs-depth]");
      if (bsDepth) {
        savePref("bank_sync_adv", bsDepth.dataset.bsDepth === "advanced" ? "1" : "0");
        render(); return;
      }
      const mTelEdit = inRoot("button[data-m-teller-edit]");
      if (mTelEdit) { openMobileEditBankSheet(Number(mTelEdit.dataset.mTellerEdit)); return; }
      const mTelAddMiss = inRoot("button[data-m-teller-addmiss]");
      if (mTelAddMiss) { createMissingMobileTellerAccounts(Number(mTelAddMiss.dataset.mTellerAddmiss)); return; }
      const mTelDel = inRoot("button[data-m-teller-del]");
      if (mTelDel) {
        const idx = Number(mTelDel.dataset.mTellerDel);
        if (!confirm("Remove this bank connection from this phone? Historical transactions remain safe.")) return;
        const enrs = getMobileTellerEnrs().filter((_, i) => i !== idx);
        saveMobileTellerEnrs(enrs); toast("Bank removed."); render(); return;
      }
      if (target.closest("#btn-hdr-jump-more")) { state.prevTab = state.tab; state.tab = "more"; state.moreSub = ""; render(); window.scrollTo(0, 0); return; }
      const moreViewBtn = inRoot("button[data-more-view]");
      if (moreViewBtn) { savePref("more_view", moreViewBtn.dataset.moreView); render(); return; }
      const moreJumpBtn = inRoot("button[data-more-jump-zone]");
      if (moreJumpBtn) {
        const zId = moreJumpBtn.dataset.moreJumpZone;
        const det = document.getElementById("m-zone-" + zId);
        if (det) { det.open = true; det.scrollIntoView({ behavior: "smooth", block: "start" }); }
        return;
      }
      const moreVaultBtn = inRoot("[data-more-open-vault]");
      if (moreVaultBtn) { openVaultSheet(moreVaultBtn.dataset.moreOpenVault); return; }
      if (inRoot("[data-more-open-tax]")) { openMobileTaxSummarySheet(); return; }
      if (inRoot("[data-more-open-anger]")) { openAngerSheet(); return; }
      if (inRoot("[data-more-open-hunter]")) { openHunterSheet(); return; }
      const moreTblBtn = inRoot("[data-more-open-tbl]");
      if (moreTblBtn) { openTableInspectorSheet(moreTblBtn.dataset.moreOpenTbl, moreTblBtn.dataset.moreOpenTblLbl || moreTblBtn.dataset.moreOpenTbl); return; }
      if (target.closest("#btn-m-ev-enable-dev")) { setDevFlag("dev_everything_tab_enabled", true).then(() => render()); return; }
      if (target.closest("#btn-m-ev-open-dev")) { openDevModeSheet(); return; }
      if (target.closest("#btn-m-mail-enable-dev")) { setDevFlag("dev_mobile_mail_enabled", true).then(() => render()); return; }
      if (target.closest("#btn-m-mail-open-dev")) { openDevModeSheet(); return; }
      if (target.closest("#btn-m-mail-compose")) { openMailComposeSheet(); return; }
      if (target.closest("#btn-m-mail-add-acc")) { openMailAccountSheet(null); return; }
      if (target.closest("#btn-m-mail-edit-acc")) { openMailAccountSheet(getActiveMailAccount()); return; }
      if (target.closest("#btn-m-mail-unlock")) { openMailUnlockSheet(() => refreshMobileMail()); return; }
      if (target.closest("#btn-m-upd-check")) { checkMobileUpdatesFull({ checkGithub: true }); return; }
      if (target.closest("#btn-m-upd-refresh")) { refreshMobileAppShell(); return; }
      if (target.closest("#btn-m-upd-cl")) { loadMobileChangelog(); return; }
      if (target.closest("#btn-m-launch-studio")) { openMobileFullSetupStudio(); return; }
      if (target.closest("#btn-m-fw-mark-all") || target.closest("#btn-m-adv-fw-mark")) {
        const FW = window.LifeLedgerFeatureWizards;
        if (FW) { Object.entries(FW.markAllDonePatch("mobile")).forEach(([k, v]) => setMobileSetting(k, v)); commitLocalEdit("Marked all feature setups seen ✓"); }
        return;
      }
      if (target.closest("#btn-m-fw-reset-all") || target.closest("#btn-m-adv-fw-reset")) {
        const FW = window.LifeLedgerFeatureWizards;
        if (FW) { _mFwAutoSeenThisSession.clear(); Object.entries(FW.resetAllDonePatch("mobile")).forEach(([k, v]) => setMobileSetting(k, v)); commitLocalEdit("Reset all feature walkthroughs ✓"); }
        return;
      }
      const fwOpen = target.closest("[data-fw-open]");
      if (fwOpen) { openMobileFeatureWizardSheet(fwOpen.dataset.fwOpen); return; }
      const fwSkip = target.closest("[data-fw-skip]");
      if (fwSkip) { skipMobileFeatureWizard(fwSkip.dataset.fwSkip); return; }
      if (target.closest("#btn-m-mail-lock")) { state.mailManuallyLocked = true; lockMailSession(); toast("Mail locked (RAM wiped)."); render(); return; }
      if (target.closest("#btn-m-mail-clear-cache")) { clearLocalMailCache(); toast("Local mail cache cleared ✓"); render(); return; }
      if (target.closest("#btn-m-mail-refresh")) { refreshMobileMail(); return; }
      if (target.closest("#btn-m-mail-unread")) { state.mailUnreadOnly = !state.mailUnreadOnly; refreshMobileMail(); return; }
      const mailAccBtn = inRoot("button[data-m-mail-acc]");
      if (mailAccBtn) { state.mailAccId = mailAccBtn.dataset.mMailAcc; state.mailFolder = "INBOX"; state.mailMessages = []; refreshMobileMail(); return; }
      const mailUidBtn = inRoot("button[data-m-mail-uid]");
      if (mailUidBtn) { openMailMessageSheet(mailUidBtn.dataset.mMailUid); return; }
      const openSheetBtn = inRoot("[data-m-open-sheet]");
      if (openSheetBtn) {
        if (openSheetBtn.dataset.mOpenSheet === "people") openPeopleManagerSheet("disc_golf");
        else if (openSheetBtn.dataset.mOpenSheet === "courses") openCourseManagerSheet();
        return;
      }
      if (target.closest("#btn-more-clear-sample")) {
        (async () => {
          if (!Starter || !confirm("Remove all sample demo items? Your own real items will stay untouched.")) return;
          const cnt = Starter.clearSampleData(state.snapshot);
          await commitLocalEdit(`Removed ${cnt} sample item(s) ✓`);
        })();
        return;
      }
    });
    document.addEventListener("toggle", (e) => {
      const det = e.target;
      if (det && det.dataset && det.dataset.moreZoneDet) {
        const cur = new Set(readJsonPref("more_open_zones", ["daily", "money", "tools"]) || []);
        if (det.open) cur.add(det.dataset.moreZoneDet);
        else cur.delete(det.dataset.moreZoneDet);
        saveJsonPref("more_open_zones", [...cur]);
      }
    }, true);
    document.addEventListener("submit", (e) => {
      if (window.MobileCycleTracker && e.target && window.MobileCycleTracker.handleSubmit(e.target, { state, ensureTable, commit: commitLocalEdit })) {
        e.preventDefault();
        return;
      }
      if (window.MobileServerAdmin && e.target && window.MobileServerAdmin.handleSubmit(e.target, { state, api, toast, rerender: safeBgRender })) {
        e.preventDefault();
        return;
      }
      if (e.target && e.target.id === "m-plaid-keys-form") {
        e.preventDefault();
        const f = e.target;
        const prev = getMobilePlaidCfg();
        const cid = (f.client_id && f.client_id.value || "").trim();
        const secIn = (f.secret && f.secret.value || "").trim();
        const env = (f.env && f.env.value) || "production";
        if (!cid) { toast("Enter your free Plaid Client ID.", true); return; }
        const sec = secIn || prev.secret;
        if (!sec) { toast("Enter your free Plaid Secret.", true); return; }
        saveMobilePlaidCfg({ client_id: cid, secret: sec, env });
        state.plaidProxyInfo = undefined;
        toast(`Saved your Plaid keys locally (${env}) ✓`);
        render();
        return;
      }
      if (e.target && e.target.id === "m-mail-search-form") {
        e.preventDefault();
        const inp = document.getElementById("inp-m-mail-search");
        state.mailSearch = inp ? inp.value.trim() : "";
        refreshMobileMail();
        return;
      }
      if (e.target && e.target.id === "m-gig-add-custom") {
        e.preventDefault();
        const f = e.target;
        const name = (f.name && f.name.value || "").trim();
        if (!name) return;
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 32) || (`custom_${Date.now()}`);
        const next = getMobileGigPlatforms().map((p) => ({ ...p }));
        next.push({
          id: slug, name, emoji: (f.emoji && f.emoji.value || "🚚").trim() || "🚚", color: "#0ea5e9",
          enabled: true, schedule: (f.schedule && f.schedule.value) || "weekly", weekly_day: 0, custom_days: [0, 5, 6],
          reminder_time: (f.reminder_time && f.reminder_time.value) || "19:00",
          track_miles: true, track_pay: true, track_tips: true, track_hours: true, track_trips: true,
          is_custom: true,
        });
        saveMobileGigPlatforms(next, "custom");
      }
    });
    document.addEventListener("change", (e) => {
      const t = e.target;
      if (window.MobileServerAdmin && t && window.MobileServerAdmin.handleChange(t, { state, api, toast, rerender: safeBgRender })) return;
      if (t && t.id === "sel-m-mail-folder") { state.mailFolder = t.value; refreshMobileMail(); return; }
      if (t && t.id === "chk-m-quick-links") {
        savePref("exp_quick_links_enabled", t.checked ? "1" : "0");
        toast(t.checked ? "🔗 Quick-Pay / App Links enabled!" : "Quick-Pay Links hidden.");
        safeBgRender();
        return;
      }
      if (t && t.id === "chk-m-smart-detectors") {
        savePref("exp_smart_detectors_enabled", t.checked ? "1" : "0");
        toast(t.checked ? "🛰️ Smart Detectors enabled!" : "Smart Detectors hidden.");
        safeBgRender();
        return;
      }
      if (t && t.id === "chk-m-wrapped-force") {
        savePref("dev_wrapped_force_enabled", t.checked ? "1" : "0");
        if (t.checked) savePref("wrapped_dismissed_year", "");
        toast(t.checked ? "✨ Year Wrapped forced ON!" : "Year Wrapped back on seasonal schedule.");
        safeBgRender();
        return;
      }
      if (t && t.id === "wr-year-sel" && state.mWrapUi) {
        state.mWrapUi.year = Number(t.value);
        state.mWrapUi.idx = 0;
        safeBgRender();
        return;
      }
      if (t && t.id === "chk-m-cycle-enabled") {
        savePref("feature_cycle_tracker_enabled", t.checked ? "1" : "0");
        toast(t.checked ? "🌸 Cycle & Period Tracker enabled!" : "Cycle Tracker hidden (data preserved).");
        safeBgRender();
        return;
      }
      if (t && t.id === "mcy-date-pick") {
        state.mCycleDate = t.value;
        safeBgRender();
        return;
      }
      if (t && t.id === "m-srv-zip-input" && t.files && t.files[0]) { handleMobileServerZipUpload(t.files[0]); return; }
      if (t && t.id === "inp-m-health-xml" && t.files && t.files[0] && window.MobileShortcutsHub) {
        window.MobileShortcutsHub.importAppleHealthXml(
          t.files[0],
          (tableName, obj) => {
            if (!state.snapshot) state.snapshot = { tables: {} };
            if (!state.snapshot.tables) state.snapshot.tables = {};
            if (!Array.isArray(state.snapshot.tables[tableName])) state.snapshot.tables[tableName] = [];
            const arr = state.snapshot.tables[tableName];
            if (obj.id != null) {
              const idx = arr.findIndex((r) => String(r.id) === String(obj.id));
              if (idx >= 0) { arr[idx] = { ...arr[idx], ...obj }; return; }
            }
            const maxId = arr.reduce((m, r) => Math.max(m, Number(r.id || 0) || 0), 0);
            arr.push({ ...obj, id: obj.id != null ? obj.id : maxId + 1 });
          },
          tbl,
          () => saveEncryptedLocalSnapshot(),
          toast,
          safeBgRender,
          state
        );
        return;
      }
    });
    document.addEventListener("input", (e) => {
      const t = e.target;
      if (t && t.id === "m-more-search") {
        state.moreSearch = t.value;
        const mq = t.value.trim().toLowerCase();
        const resEl = document.getElementById("m-more-search-results");
        const zwEl = document.getElementById("m-more-zones-wrap");
        if (zwEl) zwEl.style.display = mq ? "none" : "flex";
        if (!resEl) return;
        if (!mq) { resEl.innerHTML = ""; return; }
        const terms = mq.split(/\s+/).filter(Boolean);
        const items = window.__llMoreSearchItems || [];
        const mv = readPref("more_view", "list") === "grid" ? "grid" : "list";
        const hits = items.filter((it) => terms.every((tok) => (it.title + " " + it.sub + " " + it.kws + " " + it.zone).toLowerCase().includes(tok)));
        if (!hits.length) { resEl.innerHTML = `<div class="m-card"><div class="m-search-empty">No sections matched "${esc(t.value.trim())}".</div></div>`; return; }
        const rIt = (it) => mv === "grid"
          ? `<button type="button" class="m-more-tile" ${it.attr}><span class="ico">${it.ico}</span><span class="lbl">${esc(it.title)}</span><span class="sub">${esc(it.sub)}</span></button>`
          : `<button type="button" class="m-menu-row" ${it.attr}><span class="m-menu-ico">${it.ico}</span><span class="m-menu-main"><div class="m-menu-title">${esc(it.title)}</div><div class="m-menu-sub">${esc(it.sub)}</div></span><span class="m-menu-chev">›</span></button>`;
        resEl.innerHTML = mv === "grid" ? `<div class="m-card" style="padding:6px"><div class="m-more-grid">${hits.map(rIt).join("")}</div></div>` : `<div class="m-menu-group">${hits.map(rIt).join("")}</div>`;
        return;
      }
      if (!t || t.id !== "m-settings-search") return;
      state.settingsSearch = t.value;
      const sq = t.value.trim().toLowerCase();
      const sTerms = sq ? sq.split(/\s+/).filter(Boolean) : [];
      const resEl = document.getElementById("m-settings-search-results");
      const defEl = document.getElementById("m-settings-default-lists");
      if (defEl) defEl.style.display = sq ? "none" : "";
      if (!resEl) return;
      if (!sq) { resEl.innerHTML = ""; return; }
      const items = window.__llSettingsSearchItems || [];
      const hits = items.filter((it) => {
        const hay = (it.title + " " + it.sub + " " + it.kws).toLowerCase();
        return sTerms.every((tok) => hay.includes(tok));
      });
      if (!hits.length) {
        resEl.innerHTML = `<div class="m-card"><div class="m-search-empty">No settings matched "${esc(t.value.trim())}".</div></div>`;
        return;
      }
      resEl.innerHTML = `<div class="m-menu-group">${hits.map((it) => {
        const kwHit = it.kws.split(/\s+/).filter((w) => sTerms.some((tok) => w.includes(tok))).slice(0, 3);
        return `<button type="button" class="m-menu-row" ${it.attr}>
          <span class="m-menu-ico">${it.ico}</span>
          <span class="m-menu-main">
            <div class="m-menu-title">${esc(it.title)}</div>
            <div class="m-menu-sub">${esc(it.sub)}</div>
            ${kwHit.length ? `<div class="m-search-match">Matches: ${esc(kwHit.join(", "))}</div>` : ""}
          </span>
          <span class="m-menu-chev">›</span>
        </button>`;
      }).join("")}</div>`;
    });
    document.addEventListener("change", (e) => {
      const t = e.target;
      if (window.MobileServerAdmin && t && window.MobileServerAdmin.handleChange(t, { state, api, toast, rerender: safeBgRender })) return;
      if (!t) return;
      if (t.dataset && t.dataset.mPlaidTog) {
        const [ei, ai] = t.dataset.mPlaidTog.split("|").map(Number);
        const enrs = getMobilePlaidEnrs();
        if (enrs[ei] && enrs[ei].accounts && enrs[ei].accounts[ai]) { enrs[ei].accounts[ai].sync_enabled = t.checked; saveMobilePlaidEnrs(enrs); }
        return;
      }
      if (t.dataset && t.dataset.mPlaidMap) {
        const [ei, ai] = t.dataset.mPlaidMap.split("|").map(Number);
        const enrs = getMobilePlaidEnrs();
        if (enrs[ei] && enrs[ei].accounts && enrs[ei].accounts[ai]) { enrs[ei].accounts[ai].local_account_id = t.value || ""; saveMobilePlaidEnrs(enrs); toast("Mapped local account."); }
        return;
      }
      if (t.dataset && t.dataset.mTellerTog) {
        const [ei, ai] = t.dataset.mTellerTog.split("|").map(Number);
        const enrs = getMobileTellerEnrs();
        if (enrs[ei] && enrs[ei].accounts && enrs[ei].accounts[ai]) { enrs[ei].accounts[ai].sync_enabled = t.checked; saveMobileTellerEnrs(enrs); }
        return;
      }
      if (t.dataset && t.dataset.mTellerMap) {
        const [ei, ai] = t.dataset.mTellerMap.split("|").map(Number);
        const enrs = getMobileTellerEnrs();
        if (enrs[ei] && enrs[ei].accounts && enrs[ei].accounts[ai]) { enrs[ei].accounts[ai].local_account_id = t.value || ""; saveMobileTellerEnrs(enrs); toast("Mapped local account."); }
        return;
      }
      if (t.id === "chk-bio-lock") {
        (async () => {
          if (t.checked) {
            const avail = await isBioAvailable();
            if (!avail) { t.checked = false; toast("Face ID / Touch ID isn't available on this device/browser.", true); return; }
            const ok = await enableBiometricLock();
            if (!ok) t.checked = false;
            else render();
          } else {
            savePref("bio_cred_id", "");
            Object.keys(_bioPassedAt).forEach((k) => delete _bioPassedAt[k]);
            toast("Biometric lock disabled.");
            render();
          }
        })();
        return;
      }
      if (t.id === "chk-stay-signed-in") {
        (async () => {
          if (!state.auth) return;
          state.auth.stay_signed_in = t.checked;
          await Store.setAuth(state.auth);
          if (t.checked && Crypto.isUnlocked()) { await Store.setDeviceKey(Crypto.getRuntimeKey()); toast("Stay signed in enabled (risk: anyone with unlocked phone has access)."); }
          else { await Store.clearDeviceKey(); toast("Device key cleared."); }
        })();
        return;
      }
      if (t.id === "chk-ms-simple") {
        savePref("shop_simple", t.checked ? "1" : "0");
        render();
        return;
      }
      if (t.id === "inp-m-imp-theme") {
        (async () => {
          const f = t.files && t.files[0]; if (!f) return;
          try {
            const obj = JSON.parse(await f.text());
            const prefs = (obj && obj.prefs) || {};
            Object.keys(prefs).forEach((k) => { if (k.startsWith("ll_m_") && !k.includes("bio_")) localStorage.setItem(k, String(prefs[k])); });
            state.theme = applyTheme(readPref("theme", "robinhood"));
            toast("Imported mobile theme ✨"); render();
          } catch (err) { toast("Import failed: " + err.message, true); }
          finally { t.value = ""; }
        })();
        return;
      }
      const remCb = t.closest ? t.closest("[data-m-rem]") : null;
      if (remCb) { toggleReminder(remCb.dataset.mRem, remCb.checked); return; }
      const rtCb = t.closest ? t.closest("[data-m-rt]") : null;
      if (rtCb) { toggleRoutineComplete(rtCb.dataset.mRt, rtCb.checked); return; }
      const rtStepCb = t.closest ? t.closest("[data-m-rt-step]") : null;
      if (rtStepCb) { const [rid, sid] = rtStepCb.dataset.mRtStep.split("|"); toggleRoutineStep(rid, sid, rtStepCb.checked); return; }
      const msCb = t.closest ? t.closest("[data-ms-tog]") : null;
      if (msCb) {
        const it = tbl("shopping_items").find((x) => String(x.id) === msCb.dataset.msTog);
        if (it) {
          it.is_checked = msCb.checked ? 1 : 0;
          it.checked_at = msCb.checked ? new Date().toISOString() : "";
          commitLocalEdit(msCb.checked ? "Checked off ✓" : "Unchecked");
        }
        return;
      }
      if (!t.id && !(t.closest && (t.closest("[data-pref-tog]") || t.closest("[data-asg-tog]") || t.closest("[data-bio-scope]")))) return;
      const asg = t.closest ? t.closest("[data-asg-tog]") : null;
      if (asg) {
        const hit = tbl("assignments").find((a) => String(a.id) === asg.dataset.asgTog);
        if (hit) { hit.status = asg.checked ? "completed" : "pending"; commitLocalEdit(asg.checked ? "Assignment done ✓" : "Assignment reopened"); }
        return;
      }
      const bsc = t.closest ? t.closest("[data-bio-scope]") : null;
      if (bsc) {
        const cur = getBioScopes(); cur[bsc.dataset.bioScope] = bsc.checked; saveJsonPref("bio_scopes", cur); delete _bioPassedAt[bsc.dataset.bioScope]; toast("Biometric protection updated."); return;
      }
      if (t.id === "sel-notif-delivery") { savePref("notif_delivery", t.value); toast("Delivery style saved ✓"); return; }
      if (t.id === "sel-notif-vibrate") { savePref("notif_vibrate_pattern", t.value); toast("Haptic pattern saved ✓"); return; }
      if (t.id === "sel-notif-bills-lead") { savePref("notif_bills_lead_days", t.value); toast("Bills notice saved ✓"); return; }
      if (t.dataset && t.dataset.mGigTog) {
        const i = Number(t.dataset.mGigIdx);
        const next = getMobileGigPlatforms().map((p) => ({ ...p }));
        if (next[i]) { next[i][t.dataset.mGigTog] = t.checked; saveMobileGigPlatforms(next, "custom"); }
        return;
      }
      if (t.dataset && t.dataset.mGigSel) {
        const i = Number(t.dataset.mGigIdx);
        const next = getMobileGigPlatforms().map((p) => ({ ...p }));
        if (next[i]) { next[i][t.dataset.mGigSel] = t.dataset.mGigSel === "weekly_day" ? Number(t.value || 0) : t.value; saveMobileGigPlatforms(next, "custom"); }
        return;
      }
      if (t.id === "sel-notif-min-sev") { savePref("notif_min_sev", t.value); toast("Priority filter saved ✓"); return; }
      if (t.id === "sel-notif-bg-mode") { savePref("notif_bg_mode", t.value); toast("Background alert mode saved ✓"); return; }
      if (t.id === "chk-m-push-locked-bcast") {
        const on = Boolean(t.checked);
        savePref("push_locked_broadcast_enabled", on ? "1" : "0");
        if (on) { toast("Locked-screen broadcast ON — tap Sync Schedule to upload times."); }
        else { clearMobilePushSchedulesFromServer(); }
        render();
        return;
      }
      if (t.id === "sel-m-push-bcast-titles") {
        savePref("push_locked_broadcast_titles", t.value);
        if (readPref("push_locked_broadcast_enabled", "0") === "1") syncMobilePushSchedulesToServer();
        return;
      }
      if (t.id === "inp-notif-qstart") { savePref("notif_quiet_start", t.value || "22:00"); return; }
      if (t.id === "inp-notif-qend") { savePref("notif_quiet_end", t.value || "07:30"); return; }
      if (t.id === "sel-adv-deftab") { savePref("default_tab", t.value); toast("Default opening tab saved ✓"); return; }
      if (t.id === "sel-adv-curr") { savePref("currency_sym", t.value); toast("Currency updated ✓"); render(); return; }
      if (t.id === "sel-adv-datefmt") { savePref("date_fmt", t.value); toast("Date format saved ✓"); return; }
      if (t.id === "sel-adv-wkstart") { savePref("week_start", t.value); toast("Week start saved ✓"); return; }
      const cb = t.closest ? t.closest("[data-pref-tog]") : null;
      if (!cb) return;
      const k = cb.dataset.prefTog;
      const on = Boolean(cb.checked);
      savePref(k, on ? "1" : "0");
      applyAppearancePrefs();
      if (k === "hide_update_popup" && on) toast("Risk: you may miss security updates until re-enabled.", true);
      else if (k === "auto_push_edits" && !on) toast("Risk: edits stay only on this phone until manual sync.", true);
      else if (k === "notif_quiet_bypass_crit" && !on) toast("Risk: security alerts silenced during quiet hours.", true);
      else toast(on ? "Enabled ✓" : "Disabled ✓");
    });
    document.addEventListener("focusout", () => {
      if (!state._renderPending) return;
      setTimeout(() => {
        if (state._renderPending && !isTextInputFocused()) {
          state._renderPending = false;
          render();
        }
      }, 150);
    });
    document.addEventListener("submit", (e) => {
      const form = e.target;
      if (form && form.id === "m-ci-tab-form") {
        e.preventDefault();
        const td = todayISO();
        const wTbl = ensureTable("wellness_daily");
        let w = wTbl.find((x) => x.date === td);
        if (!w) { w = { id: nextId(wTbl), date: td }; wTbl.push(w); }
        if (form.sleep_hours && form.sleep_hours.value !== "") w.sleep_hours = Number(form.sleep_hours.value);
        if (form.water_oz && form.water_oz.value !== "") w.water_oz = Number(form.water_oz.value);
        if (form.steps && form.steps.value !== "") w.steps = Number(form.steps.value);
        if (form.weight && form.weight.value !== "") w.weight = Number(form.weight.value);
        if (form.mood && form.mood.value !== "") w.mood = Number(form.mood.value);
        if (form.notes) w.notes = form.notes.value.trim();

        const cTbl = ensureTable("daily_checkins");
        let c = cTbl.find((x) => x.date === td);
        if (!c) { c = { id: nextId(cTbl), date: td }; cTbl.push(c); }
        c.completed_at = new Date().toISOString();
        if (form.notes) c.notes = form.notes.value.trim();
        if (form.actual_hours && form.actual_hours.value !== "") c.actual_shift_hours = Number(form.actual_hours.value);
        form.querySelectorAll('input[name^="ci_custom_"]').forEach((cb) => {
          const idx = cb.name.replace("ci_custom_", "");
          c["custom_" + idx] = cb.checked ? 1 : 0;
        });
        commitLocalEdit("Daily Check-In saved! 🎉");
        return;
      }
      if (!form || form.id !== "m-ci-cfg-form") return;
      e.preventDefault();
      const fieldsVal = [...form.querySelectorAll(".ci-fld-cb:checked")].map((cb) => cb.value).join(",");
      savePref("checkin_schedule", form.checkin_schedule.value);
      savePref("checkin_morning_time", form.checkin_morning_time.value || "08:30");
      savePref("checkin_midday_time", form.checkin_midday_time.value || "12:30");
      savePref("checkin_reminder_time", form.checkin_reminder_time.value || "20:00");
      savePref("checkin_fields", fieldsVal || "sleep,mood,reflection");
      const custEl = document.getElementById("inp-ci-custom");
      if (custEl) savePref("checkin_custom_items", custEl.value.trim());
      toast("Check-In settings saved ✓");
      render();
    });
  }
  initDelegatedEvents();

  /* ---------------- Event Binding ---------------- */

  function bindAuthEvents() {
    document.getElementById("au-tab-login").onclick = () => { state.authMode = "login"; state.authErr = ""; state.authMsg = ""; render(); };
    document.getElementById("au-tab-reg").onclick = () => { state.authMode = "register"; state.authErr = ""; state.authMsg = ""; render(); };
    const modeSel = document.getElementById("au-vault-mode");
    if (modeSel) {
      modeSel.onchange = () => { state.regVaultMode = modeSel.value; render(); };
    }
    const fgBtn = document.getElementById("btn-au-forgot-pw");
    if (fgBtn) fgBtn.onclick = () => openMobileEmailResetSheet("");
    document.getElementById("m-auth-form").onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById("m-auth-submit");
      btn.disabled = true;
      state.authErr = ""; state.authMsg = "";
      try {
        const username = e.target.username.value.trim();
        const password = e.target.password.value;
        if (state.authMode === "register") {
          const email = e.target.email ? e.target.email.value.trim() : "";
          const vMode = (e.target.auth_mode && e.target.auth_mode.value) || state.regVaultMode || "two_password";
          let regBody;
          if (vMode === "single_password") {
            const authSalt = Crypto.generateAuthSalt();
            const authIters = Crypto.PBKDF2_ITERS;
            const d = await Crypto.deriveLinkedKeys(password, authSalt, authIters);
            regBody = { username, email, auth_mode: "single_password", auth_salt: authSalt, auth_iters: authIters, auth_hash: d.auth_hash };
          } else {
            regBody = { username, password, email, auth_mode: "two_password" };
          }
          const res = await api("/sync/v1/auth/register", { method: "POST", noAuth: true, body: JSON.stringify(regBody) });
          state.authMode = "login";
          state.authMsg = res.message || "Request sent! Waiting for admin approval.";
          render();
          return;
        }
        const devId = (state.auth && state.auth.device_id) || randomDeviceId();
        const keepLogin = e.target.keep_signed_in ? Boolean(e.target.keep_signed_in.checked) : true;
        savePref("keep_login", keepLogin ? "1" : "0");
        const pRes = await api(`/sync/v1/auth/params?username=${encodeURIComponent(username)}`, { method: "GET", noAuth: true }).catch(() => null);
        let derived = null;
        const loginBody = { username, device_id: devId, device_name: detectDeviceName(), keep_signed_in: keepLogin };
        if (pRes && pRes.auth_mode === "single_password" && pRes.auth_salt) {
          derived = await Crypto.deriveLinkedKeys(password, pRes.auth_salt, pRes.auth_iters);
          loginBody.auth_hash = derived.auth_hash;
        } else {
          loginBody.password = password;
        }
        const res = await api("/sync/v1/auth/login", { method: "POST", noAuth: true, body: JSON.stringify(loginBody) });
        if (res && res.requires_2fa && res.pending_token) {
          if (derived && derived.vault_key) Crypto.setPendingVaultKey(derived.vault_key);
          state.pending2fa = { ...res, keepLogin };
          state.twofaMethod = (res.methods && res.methods[0]) || "totp";
          state.twofaErr = "";
          state.twofaMsg = res.email_sent ? "Verification code sent to your email." : "";
          state.screen = "2fa";
          render();
          return;
        }
        state.auth = {
          server_url: window.location.origin,
          token: res.token,
          session_id: res.session_id,
          user_id: res.user.user_id,
          username: res.user.username,
          role: res.user.role,
          auth_mode: res.user.auth_mode || "two_password",
          auth_salt: res.user.auth_salt || "",
          auth_iters: Number(res.user.auth_iters || Crypto.PBKDF2_ITERS),
          email: res.user.email || "",
          device_id: res.device_id,
          device_name: res.device_name,
          stay_signed_in: keepLogin,
          last_rev: 0,
          last_sync_at: "",
        };
        await Store.setAuth(state.auth);
        await Store.requestPersistentStorage();
        await fetchKeystore();
        state.unlockErr = "";
        if (derived && state.auth.auth_mode === "single_password") {
          if (!state.keystoreExists) {
            const created = await Crypto.createKeystoreWithVaultKey(derived.vault_key, state.auth.user_id, null, state.auth.auth_salt, state.auth.auth_iters);
            await api("/sync/v1/keystore", { method: "PUT", body: JSON.stringify(created.keystore) });
            state.keystoreExists = true; state.keystore = created.keystore; state.newRecoveryKey = created.recoveryKey;
            if (keepLogin) await Store.setDeviceKey(Crypto.getRuntimeKey());
            state.screen = "unlock";
            render();
            return;
          }
          await Crypto.unlockWithVaultKey(derived.vault_key, state.keystore, state.auth.user_id);
          if (keepLogin) await Store.setDeviceKey(Crypto.getRuntimeKey());
          else await Store.clearDeviceKey();
          await loadEncryptedLocalSnapshot();
          state.screen = "app";
          render();
          await pullLatestFromServer({ silent: true });
          fetchDevices();
          return;
        }
        state.screen = "unlock";
        render();
      } catch (err) {
        const btn2 = document.getElementById("m-auth-submit");
        if (btn2) btn2.disabled = false;
        state.authErr = err.message;
        render();
      }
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
      const isSingle = Boolean(state.auth && state.auth.auth_mode === "single_password" && state.auth.auth_salt);
      try {
        if (!state.keystoreExists) {
          let created;
          if (isSingle) {
            const d = await Crypto.deriveLinkedKeys(pass, state.auth.auth_salt, state.auth.auth_iters);
            created = await Crypto.createKeystoreWithVaultKey(d.vault_key, state.auth.user_id, null, state.auth.auth_salt, state.auth.auth_iters);
          } else {
            created = await Crypto.createKeystore(pass, state.auth.user_id);
          }
          await api("/sync/v1/keystore", { method: "PUT", body: JSON.stringify(created.keystore) });
          state.keystoreExists = true; state.keystore = created.keystore; state.newRecoveryKey = created.recoveryKey;
        } else if (state.unlockMode === "recover") {
          if (isSingle) {
            const newSalt = Crypto.generateAuthSalt();
            const newIters = Crypto.PBKDF2_ITERS;
            const d = await Crypto.deriveLinkedKeys(pass, newSalt, newIters);
            const rewrapped = await Crypto.recoverAndRewrapWithVaultKey(e.target.recovery_key.value, d.vault_key, newSalt, newIters, state.keystore, state.auth.user_id);
            await api("/sync/v1/me/recovery-update-auth", { method: "POST", body: JSON.stringify({ new_auth_hash: d.auth_hash, new_auth_salt: newSalt, new_auth_iters: newIters, keystore: rewrapped }) });
            state.keystore = rewrapped;
            state.auth.auth_salt = newSalt;
            state.auth.auth_iters = newIters;
          } else {
            const rewrapped = await Crypto.recoverAndRewrap(e.target.recovery_key.value, pass, state.keystore, state.auth.user_id);
            await api("/sync/v1/keystore", { method: "PUT", body: JSON.stringify(rewrapped) });
            state.keystore = rewrapped;
          }
        } else if (isSingle) {
          const d = await Crypto.deriveLinkedKeys(pass, state.auth.auth_salt, state.auth.auth_iters);
          await Crypto.unlockWithVaultKey(d.vault_key, state.keystore, state.auth.user_id);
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
      } catch (err) {
        const btn2 = document.getElementById("m-unlock-btn");
        if (btn2) { btn2.disabled = false; btn2.textContent = "Unlock LifeLedger"; }
        state.unlockErr = err.message;
        render();
      }
    };
  }

  function bindAppEvents() {
    document.querySelectorAll("[data-m-tab]").forEach((b) => {
      b.onclick = () => {
        const nextTab = b.dataset.mTab;
        const go = () => {
          const isSame = state.tab === nextTab;
          if (!isSame && !["data", "analytics", "everything"].includes(state.tab)) {
            state.prevTab = state.tab;
          }
          state.tab = nextTab;
          if (nextTab === "divisions") state.activeDivision = "";
          if (nextTab === "more") state.moreSub = "";
      if (state.tab !== nextTab && nextTab !== "more") state.prevTab = state.tab;
          if (isSame && nextTab === "data") state.dataSearch = "";
          if (isSame && nextTab === "everything") state.everythingSearch = "";
          render();
          window.scrollTo({ top: 0, behavior: isSame ? "smooth" : "auto" });
          if (state.tab === "more") fetchDevices().then(() => { if (state.tab === "more" && state.moreSub === "account") safeBgRender(); });
        };
        if (nextTab === "money" || nextTab === "bills" || nextTab === "goals") {
          requireBioScope("money", "Money & Bills", go);
        } else {
          go();
        }
      };
    });
    const goBackPage = () => {
      const target = state.prevTab && state.prevTab !== state.tab ? state.prevTab : "more";
      state.tab = target;
      if (target === "more") state.moreSub = "";
      render();
      window.scrollTo(0, 0);
    };
    const pageBack = document.getElementById("btn-page-back");
    if (pageBack) pageBack.onclick = goBackPage;
    const hdrBack = document.getElementById("btn-hdr-back");
    if (hdrBack) hdrBack.onclick = goBackPage;
    const modeChip = document.getElementById("btn-mode-chip");
    if (modeChip) modeChip.onclick = openModeFocusSheet;
    const hdrDiv = document.getElementById("btn-hdr-div");
    if (hdrDiv) hdrDiv.onclick = () => { state.activeDivision = ""; state.tab = "divisions"; render(); };
    document.querySelectorAll("[data-branch-focus]").forEach((b) => {
      b.onclick = () => {
        const fk = b.dataset.branchFocus;
        state.focus = fk;
        savePref("focus", fk);
        state.activeDivision = "";
        const pr = FOCUS_PRESETS[fk];
        state.tab = pr ? pr.tabs[0][0] : "today";
        toast(`Switched to ${pr ? pr.label : fk} layout`);
        render();
      };
    });
    const fab = document.getElementById("btn-m-fab");
    if (fab) fab.onclick = openQuickAddPicker;
    const topSync = document.getElementById("btn-top-sync");
    if (topSync) topSync.onclick = syncNow;
    const hdrOpts = document.getElementById("btn-hdr-opts");
    if (hdrOpts) hdrOpts.onclick = openSectionOptionsSheet;
    const bannerRetry = document.getElementById("btn-banner-retry");
    if (bannerRetry) bannerRetry.onclick = async () => { await fetchHealth(); if (state.connState === "online") await syncNow(); render(); };
    const srvNotifDis = document.getElementById("btn-srv-notif-dismiss");
    if (srvNotifDis) srvNotifDis.onclick = () => { if (state.srvNotifBanner) markSrvNotifSeen(state.srvNotifBanner.id); state.srvNotifBanner = null; render(); };
    const openMyData = document.getElementById("btn-open-mydata");
    if (openMyData) openMyData.onclick = () => { state.prevTab = state.tab; state.tab = "mydata"; render(); window.scrollTo(0, 0); loadAnalyticsUsage(); };
    const mdRef = document.getElementById("btn-md-refresh");
    if (mdRef) mdRef.onclick = async () => { await fetchHealth(); await loadAnalyticsUsage(); toast("Storage stats refreshed ✓"); };
    const mdBak = document.getElementById("btn-md-backup");
    if (mdBak) mdBak.onclick = () => requireBioScope("exports", "JSON Export", exportDecryptedBackup);
    const mdSync = document.getElementById("btn-md-sync");
    if (mdSync) mdSync.onclick = () => syncNow();
    const mdToggle = document.getElementById("btn-md-toggle-empty");
    if (mdToggle) mdToggle.onclick = () => { state.mdShowAllTables = !state.mdShowAllTables; render(); };
    const mdOpenData = document.getElementById("btn-md-open-data");
    if (mdOpenData) mdOpenData.onclick = () => { state.prevTab = "mydata"; state.tab = "data"; render(); window.scrollTo(0, 0); };
    const mdOpenAn = document.getElementById("btn-md-open-analytics");
    if (mdOpenAn) mdOpenAn.onclick = () => { state.prevTab = "mydata"; state.tab = "analytics"; render(); window.scrollTo(0, 0); loadAnalyticsUsage(); };
    const mdSyncLog = document.getElementById("btn-md-sync-log");
    if (mdSyncLog) mdSyncLog.onclick = openSyncChangeLogSheet;
    const mdClearDrafts = document.getElementById("btn-md-clear-drafts");
    if (mdClearDrafts) mdClearDrafts.onclick = () => {
      let cleared = 0;
      try {
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith("ll_m_draft_") || k.startsWith("ll_m_tmp_")) { localStorage.removeItem(k); cleared++; }
        });
      } catch {}
      toast(cleared ? `Cleared ${cleared} temporary draft/cache item(s) ✓` : "No temporary drafts to clear ✓");
      render();
    };
    const openAllData = document.getElementById("btn-open-all-data");
    if (openAllData) openAllData.onclick = () => { state.prevTab = state.tab; state.tab = "data"; render(); window.scrollTo(0, 0); };
    const goAnalytics = () => requireBioScope("analytics", "Analytics & Storage", () => { state.prevTab = state.tab; state.tab = "analytics"; render(); window.scrollTo(0, 0); loadAnalyticsUsage(); });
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
    if (mAddAcc) mAddAcc.onclick = () => openAddAccountSheet();
    const mAddGoal = document.getElementById("btn-goal-add");
    if (mAddGoal) mAddGoal.onclick = openAddGoalSheet;
    const mAddSub = document.getElementById("btn-sub-add");
    if (mAddSub) mAddSub.onclick = () => openAddSubSheet();
    document.querySelectorAll("[data-m-pay-sub]").forEach((row) => {
      row.onclick = () => {
        const sub = tbl("subscriptions").find((x) => String(x.id) === row.dataset.mPaySub);
        if (sub) openPaySubSheet(sub);
      };
    });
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
    // [data-ms-tog] delegated permanently in initDelegatedEvents()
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
    const mUpdBranch = document.getElementById("sel-m-upd-branch");
    if (mUpdBranch) mUpdBranch.onchange = () => { savePref("upd_branch", mUpdBranch.value); state.ghUpdateInfo = null; checkMobileUpdatesFull({ checkGithub: true }); };
    const mRegForm = document.getElementById("m-region-form");
    const mPlSyncChk = document.getElementById("chk-m-plaid-sync-e2ee");
    if (mPlSyncChk) mPlSyncChk.onchange = async () => {
      setMobileSetting("plaid_sync_keys_e2ee", mPlSyncChk.checked ? "1" : "0");
      if (mPlSyncChk.checked) setMobileSetting("plaid_e2ee_bundle", JSON.stringify(buildMobilePlaidSyncBundle()));
      else {
        const sArr = state.snapshot && state.snapshot.tables && state.snapshot.tables.settings;
        if (Array.isArray(sArr)) { const ix = sArr.findIndex((r) => r && r.key === "plaid_e2ee_bundle"); if (ix >= 0) sArr.splice(ix, 1); }
      }
      await commitLocalEdit(mPlSyncChk.checked ? "Plaid E2EE sync ON (encrypted client-side) ✓" : "Plaid E2EE sync OFF — keys stay local.");
    };
    ["chk-m-fw-autoprompt", "chk-m-adv-fw-auto"].forEach((id) => {
      const cb = document.getElementById(id);
      if (cb) cb.onchange = async () => {
        setMobileSetting("wizard_auto_prompt_enabled", cb.checked ? "1" : "0");
        await commitLocalEdit(cb.checked ? "First-visit walkthroughs ON ✓" : "Auto-prompt walkthroughs disabled.");
      };
    });
    if (mRegForm) {
      const rp = mRegForm.querySelector('select[name="region_preset"]');
      if (rp) rp.onchange = () => {
        const FW = window.LifeLedgerFeatureWizards;
        const p = FW && FW.REGIONAL_PRESETS[rp.value];
        if (!p) return;
        Object.entries(p).forEach(([k, v]) => {
          if (k === "label") return;
          const mk = k === "currency_symbol" ? "currency_sym" : k === "date_format" ? "date_fmt" : k;
          const el = mRegForm.querySelector(`[name="${mk}"]`);
          if (el) el.value = v;
        });
      };
      mRegForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(mRegForm);
        fd.forEach((v, k) => setMobileSetting(k, v));
        await commitLocalEdit("Regional & unit settings saved! ✓");
      };
    }
    const mUpd10 = document.getElementById("chk-m-upd-10m");
    if (mUpd10) mUpd10.onchange = async () => { await setDevFlag("auto_update_check_10m", mUpd10.checked); scheduleMobileAutoUpdate10m(); toast(mUpd10.checked ? "10-min auto-check ON" : "10-min auto-check OFF"); };
    const mAboutSearch = document.getElementById("m-about-search");
    if (mAboutSearch) mAboutSearch.oninput = () => {
      state.aboutSearch = mAboutSearch.value;
      const pos = mAboutSearch.selectionStart || mAboutSearch.value.length;
      render();
      const next = document.getElementById("m-about-search");
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
    };
    document.querySelectorAll("[data-open-tbl]").forEach((b) => {
      b.onclick = () => openTableInspectorSheet(b.dataset.openTbl, b.dataset.openTblLbl);
    });
    // #btn-more-heartbeat, #btn-more-retry-q, #btn-more-wizard, #btn-more-sample, #btn-more-clear-sample, #chk-ms-simple delegated permanently in initDelegatedEvents()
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
    const confBtn = document.getElementById("btn-open-conflict");
    if (confBtn) confBtn.onclick = () => showConflictSheet(state.conflictRemoteRev);
    const updBanner = document.getElementById("btn-apply-pwa-upd");
    if (updBanner) updBanner.onclick = () => window.location.reload();

    const addTxBtn = document.getElementById("btn-money-add-tx");
    if (addTxBtn) addTxBtn.onclick = openTxSheet;
    const qRem = document.getElementById("btn-quick-rem");
    if (qRem) qRem.onclick = () => openReminderSheet();
    const rtNew = document.getElementById("btn-rt-new");
    if (rtNew) rtNew.onclick = openRoutineSheet;
    const wAdd = document.getElementById("btn-w-add");
    if (wAdd) wAdd.onclick = openWorkoutSheet;
    const wVit = document.getElementById("btn-w-vitals");
    if (wVit) wVit.onclick = openVitalsSheet;
    const dgLiveStart = document.getElementById("btn-dg-live-start");
    if (dgLiveStart) dgLiveStart.onclick = () => { if (getDgLiveRound()) { state.tab = "dg_live"; render(); window.scrollTo(0, 0); } else openDgStartLiveSheet(); };
    const dgLiveResume = document.getElementById("btn-resume-dg-live");
    if (dgLiveResume) dgLiveResume.onclick = () => { state.tab = "dg_live"; render(); window.scrollTo(0, 0); };
    const dgAdd = document.getElementById("btn-dg-add");
    if (dgAdd) dgAdd.onclick = () => openDiscRoundSheet();
    const dgCourses = document.getElementById("btn-dg-courses");
    if (dgCourses) dgCourses.onclick = () => openCourseManagerSheet();
    const dgPeople = document.getElementById("btn-dg-people");
    if (dgPeople) dgPeople.onclick = () => openPeopleManagerSheet("disc_golf");
    const dgAddDisc = document.getElementById("btn-dg-add-disc");
    if (dgAddDisc) dgAddDisc.onclick = () => openDiscSheet();
    document.querySelectorAll("[data-dg-edit-disc]").forEach((el) => {
      el.onclick = () => { const hit = tbl("disc_golf_discs").find((d) => String(d.id) === el.dataset.dgEditDisc); if (hit) openDiscSheet(hit); };
    });
    document.querySelectorAll("[data-dg-edit-round]").forEach((el) => {
      el.onclick = () => { const hit = tbl("disc_golf_rounds").find((r) => String(r.id) === el.dataset.dgEditRound); if (hit) openDiscRoundSheet(hit); };
    });
    document.querySelectorAll("[data-dg-cfilter]").forEach((b) => {
      b.onclick = () => { state.dgCourseFilter = b.dataset.dgCfilter; render(); };
    });

    const runAdd = document.getElementById("btn-run-add");
    if (runAdd) runAdd.onclick = () => openRunSheet();
    const runPeople = document.getElementById("btn-run-people");
    if (runPeople) runPeople.onclick = () => openPeopleManagerSheet("running");
    const runAddShoe = document.getElementById("btn-run-add-shoe");
    if (runAddShoe) runAddShoe.onclick = () => openShoeSheet();
    document.querySelectorAll("[data-run-edit-shoe]").forEach((el) => {
      el.onclick = () => { const hit = tbl("running_shoes").find((s) => String(s.id) === el.dataset.runEditShoe); if (hit) openShoeSheet(hit); };
    });
    document.querySelectorAll("[data-run-edit]").forEach((el) => {
      el.onclick = () => { const hit = tbl("runs").find((r) => String(r.id) === el.dataset.runEdit); if (hit) openRunSheet(hit); };
    });
    document.querySelectorAll("[data-run-tfilter]").forEach((b) => {
      b.onclick = () => { state.runTypeFilter = b.dataset.runTfilter; render(); };
    });

    // Quick per-preset Basic/Advanced toggles & Preset Options drawer
    document.querySelectorAll("[data-quick-depth]").forEach((b) => {
      b.onclick = () => { const [pk, dp] = b.dataset.quickDepth.split("|"); savePresetCfg(pk, { depth: dp }); render(); };
    });
    document.querySelectorAll("[data-open-preset-cfg]").forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); openPresetSettingsSheet(b.dataset.openPresetCfg); };
    });

    // Settings, navigation, themes, layout, bio, reminders, routines & account controls are ALL delegated permanently in initDelegatedEvents()

    // Finance Advanced bindings (tx filter/search, quick balance edit, goal bump, tx delete)
    document.querySelectorAll("[data-tx-filter]").forEach((b) => {
      b.onclick = () => { state.txFilter = b.dataset.txFilter; render(); };
    });
    const txSearch = document.getElementById("m-tx-search");
    if (txSearch) txSearch.oninput = () => {
      state.txSearch = txSearch.value;
      const pos = txSearch.selectionStart || txSearch.value.length;
      render();
      const next = document.getElementById("m-tx-search");
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
    };
    document.querySelectorAll("[data-m-edit-acc]").forEach((el) => {
      el.onclick = () => {
        const acc = tbl("accounts").find((a) => String(a.id) === el.dataset.mEditAcc);
        if (!acc) return;
        openAddAccountSheet(acc);
      };
    });
    document.querySelectorAll("[data-m-tx-open]").forEach((el) => {
      el.onclick = () => {
        const tx = tbl("transactions").find((t) => String(t.id) === el.dataset.mTxOpen);
        if (!tx) return;
        const cats = catNames();
        const isSyncedTx = _isSyncedTxObj(tx);
        const devAll = isDevShowAllFormFields();
        const adv = isAdv();
        openSheet(`
          <h3>${esc(tx.merchant || tx.description || "Transaction")}</h3>
          <div class="m-muted" style="font-size:12px">${esc(tx.date || "")} • ${esc(tx.type || "expense")} • <strong class="${["income","deposit","refund"].includes(String(tx.type||"").toLowerCase()) ? "m-pos" : "m-neg"}">${money(tx.amount)}</strong></div>
          <form id="m-tx-edit-form" style="display:flex;flex-direction:column;gap:9px">
            <div class="m-field"><label>Type</label>
              <select class="m-select" name="type" id="mtx-ed-type">
                ${["expense", "income", "payment", "transfer", "investment", "deposit", "refund"].map((tp) => `<option value="${tp}" ${tx.type === tp ? "selected" : ""}>${tp}</option>`).join("")}
              </select>
            </div>
            <div class="m-field"><label>Merchant / Description</label><input class="m-input" name="description" value="${esc(tx.description || tx.merchant || "")}" required /></div>
            <div class="m-grid-2">
              <div class="m-field"><label>Amount ($)</label><input class="m-input" type="number" step="0.01" inputmode="decimal" name="amount" value="${esc(tx.amount ?? 0)}" required /></div>
              <div class="m-field"><label>Date</label><input class="m-input" type="date" name="date" value="${esc(tx.date || todayISO())}" /></div>
            </div>
            <div class="m-field" id="mtx-ed-cat-wrap"><label>Category</label><select class="m-select" name="category">${cats.map((c) => `<option ${tx.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
            <div class="m-field" id="mtx-ed-notes-wrap"><label>Notes</label><input class="m-input" name="notes" value="${esc(tx.notes || "")}" placeholder="Optional" /></div>
            <label class="m-toggle-row" id="mtx-ed-ded-wrap" style="padding:2px 0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" name="is_tax_deductible" ${tx.is_tax_deductible ? "checked" : ""} /><span>Tax deductible (1099 / business)</span></label>
            ${isSyncedTx ? `<label class="m-toggle-row" style="padding:2px 0;min-height:auto;gap:8px"><input type="checkbox" class="m-row-check" name="manual_override" checked /><span>🔒 Protect from auto-sync overwrite</span></label>` : ""}
            <div class="m-btn-row">
              ${Number(tx.is_transfer) === 1
                ? `<button type="button" class="m-btn sm" id="mtx-unlink-xfer">Unlink Transfer</button>`
                : `<button type="button" class="m-btn sm" id="mtx-mark-xfer">⇄ Mark Transfer</button>`}
              <button type="button" class="m-btn danger sm" id="mtx-edit-del">Delete</button>
              <button type="submit" class="m-btn primary sm">Save Changes</button>
            </div>
          </form>
        `);
        const edSel = document.getElementById("mtx-ed-type");
        const applyEdVis = () => {
          const ty = edSel.value;
          document.getElementById("mtx-ed-cat-wrap").classList.toggle("hidden", !(ty !== "transfer" || devAll));
          document.getElementById("mtx-ed-notes-wrap").classList.toggle("hidden", !(adv || devAll || Boolean(tx.notes)));
          document.getElementById("mtx-ed-ded-wrap").classList.toggle("hidden", !(devAll || ((adv || Boolean(tx.is_tax_deductible)) && ["expense", "refund"].includes(ty))));
        };
        edSel.onchange = applyEdVis;
        applyEdVis();
        const unlBtn = document.getElementById("mtx-unlink-xfer");
        if (unlBtn) unlBtn.onclick = () => { unlinkMobileTransfer(tx.id); closeSheet(); commitLocalEdit("Transfer unlinked."); };
        const mkBtn = document.getElementById("mtx-mark-xfer");
        if (mkBtn) mkBtn.onclick = () => { tx.is_transfer = 1; closeSheet(); commitLocalEdit("Marked as transfer (excluded from totals)."); };
        document.getElementById("mtx-edit-del").onclick = () => {
          if (!confirm(`Delete transaction "${tx.merchant || tx.description || "Entry"}" (${money(tx.amount)})?`)) return;
          state.snapshot.tables.transactions = tbl("transactions").filter((t) => String(t.id) !== String(tx.id));
          closeSheet();
          commitLocalEdit("Transaction deleted");
        };
        document.getElementById("m-tx-edit-form").onsubmit = async (e) => {
          e.preventDefault();
          const f = e.target;
          tx.type = f.type.value;
          tx.description = f.description.value.trim();
          tx.merchant = tx.description;
          tx.amount = Math.round(Math.max(0, Number(f.amount.value || 0)) * 100) / 100;
          tx.date = f.date.value || tx.date;
          if (tx.type === "transfer" && !devAll) tx.category = "Transfer";
          else tx.category = f.category.value;
          if (f.notes && !document.getElementById("mtx-ed-notes-wrap").classList.contains("hidden")) tx.notes = f.notes.value.trim();
          if (f.is_tax_deductible && !document.getElementById("mtx-ed-ded-wrap").classList.contains("hidden")) tx.is_tax_deductible = f.is_tax_deductible.checked ? 1 : 0;
          if (isSyncedTx && f.manual_override) tx.manual_override = f.manual_override.checked ? 1 : 0;
          closeSheet();
          await commitLocalEdit(isSyncedTx && tx.manual_override === 1 ? "Transaction updated & protected 🔒" : "Transaction updated ✓");
        };
      };
    });
    document.querySelectorAll("[data-goal-bump]").forEach((b) => {
      b.onclick = () => {
        const [gid, amt] = b.dataset.goalBump.split("|");
        const g = tbl("goals").find((x) => String(x.id) === gid);
        if (!g) return;
        g.current_amount = Math.round((Number(g.current_amount || 0) + Number(amt || 0)) * 100) / 100;
        commitLocalEdit(`+$${amt} added to ${g.name} ◎`);
      };
    });

    // Divisions tab bindings
    document.querySelectorAll("[data-open-div]").forEach((b) => {
      b.onclick = () => { state.activeDivision = b.dataset.openDiv; render(); };
    });
    const divBack = document.getElementById("btn-div-back");
    if (divBack) divBack.onclick = () => { state.activeDivision = ""; render(); };
    const divCi = document.getElementById("btn-div-ci");
    if (divCi) divCi.onclick = openCheckinSheet;
    const divDg = document.getElementById("btn-div-dg");
    if (divDg) divDg.onclick = () => openDiscRoundSheet();
    const divRun = document.getElementById("btn-div-run");
    if (divRun) divRun.onclick = () => openRunSheet();
    document.querySelectorAll("[data-div-link]").forEach((b) => {
      b.onclick = () => {
        const tgt = b.dataset.divLink;
        if (tgt === "__courses") openCourseManagerSheet();
        else if (tgt === "__dg_people") openPeopleManagerSheet("disc_golf");
        else if (tgt === "__run_people") openPeopleManagerSheet("running");
        else if (tgt === "__checkin") openCheckinSheet();
        else if (tgt === "__vault") requireBioScope("vault", "Safe & Vault", () => openVaultSheet("password"));
        else if (tgt === "__import") openImportHubSheet();
        else if (tgt.startsWith("__tbl:")) { const t = tgt.slice(6); openTableInspectorSheet(t, t.replace(/_/g, " ")); }
        else { state.activeDivision = ""; state.tab = tgt; render(); }
      };
    });

    // Everything tab bindings
    const evSearch = document.getElementById("m-ev-search");
    if (evSearch) evSearch.oninput = () => {
      state.everythingSearch = evSearch.value;
      const pos = evSearch.selectionStart || evSearch.value.length;
      render();
      const next = document.getElementById("m-ev-search");
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
    };
    document.querySelectorAll("[data-ev-jump]").forEach((b) => {
      b.onclick = () => { const el = document.getElementById(b.dataset.evJump); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
    });
    const evExp = document.getElementById("btn-ev-export");
    if (evExp) evExp.onclick = () => requireBioScope("exports", "JSON Export", exportDecryptedBackup);
    const evPrt = document.getElementById("btn-ev-print");
    if (evPrt) evPrt.onclick = () => window.print();
    const nAdd = document.getElementById("btn-note-add");
    if (nAdd) nAdd.onclick = () => openNoteSheet();
    document.querySelectorAll("[data-open-imp]").forEach((b) => {
      b.onclick = () => openImportHubSheet(b.dataset.openImp || "");
    });
    document.querySelectorAll("[data-open-vault]").forEach((b) => {
      b.onclick = () => requireBioScope("vault", "Safe & Vault", () => openVaultSheet(b.dataset.openVault || "password"));
    });
    // Permanent delegation handles [data-pref-*], [data-more-*], [data-app-layout], [data-m-clutter], #btn-reset-colors
    document.querySelectorAll("[data-custom-color]").forEach((inp) => {
      inp.oninput = () => {
        const cur = readJsonPref("colors", {});
        cur[inp.dataset.customColor] = inp.value;
        saveJsonPref("colors", cur);
        applyAppearancePrefs();
      };
    });
    // Permanent delegation handles [data-pref-*], [data-more-*], [data-app-layout], [data-m-clutter], #btn-m-save-studio, #inp-m-imp-theme, bio, reminders, routines & account controls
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
    // data-m-clutter & btn-help-open-imp handled permanently in initDelegatedEvents()
    // #btn-m-save-studio & #inp-m-imp-theme delegated permanently in initDelegatedEvents()

    const helpSearch = document.getElementById("m-help-search");
    if (helpSearch) helpSearch.oninput = () => {
      state.helpSearch = helpSearch.value;
      const pos = helpSearch.selectionStart || helpSearch.value.length;
      render();
      const nx = document.getElementById("m-help-search");
      if (nx) { nx.focus(); try { nx.setSelectionRange(pos, pos); } catch {} }
    };
    // #btn-help-open-imp handled permanently in initDelegatedEvents()

    // Advanced preferences, sync, recovery key, bio scopes & TTL handled permanently in initDelegatedEvents()

    // Bio lock, scopes, TTL, reminders, routines, and account controls are ALL delegated permanently in initDelegatedEvents()
    bindPullToRefresh();
    document.querySelectorAll("[data-m-rem-edit]").forEach((el) => {
      el.onclick = () => { const hit = tbl("reminders").find((x) => String(x.id) === el.dataset.mRemEdit); if (hit) openReminderSheet(hit); };
    });
    document.querySelectorAll("[data-m-note-edit]").forEach((el) => {
      el.onclick = () => { const hit = tbl("notes").find((x) => String(x.id) === el.dataset.mNoteEdit); if (hit) openNoteSheet(hit); };
    });
    document.querySelectorAll("[data-m-rt-btn]").forEach((b) => {
      b.onclick = () => { const [rid, val] = b.dataset.mRtBtn.split("|"); toggleRoutineComplete(rid, val === "1"); };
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
    // data-m-med-slot / edit / refill delegated permanently in initDelegatedEvents()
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
          if (w.state === "installed" && navigator.serviceWorker.controller) { state.updateAvailable = true; if (state.screen === "app") safeBgRender(); }
        });
      });
    } catch {}
  }

  function openSectionOptionsSheet() {
    const t = state.tab;
    const extras = [];
    if (t.startsWith("dg_")) {
      extras.push(["__dg_courses", "📍 Courses & Rotating Holes"]);
      extras.push(["__dg_people", "👥 Teammates & Friends"]);
      extras.push(["__tab:dg_bag", "🎒 Disc Bag"]);
      extras.push(["__tab:dg_pbs", "🏆 DG Stats & PBs"]);
      extras.push(["__imp:udisc", "⇪ Import UDisc CSV"]);
    } else if (t.startsWith("run_")) {
      extras.push(["__tab:run_shoes", "👟 Running Shoes"]);
      extras.push(["__tab:run_pbs", "🏅 Personal Bests"]);
      extras.push(["__run_people", "👥 Running Buddies"]);
      extras.push(["__imp:gpx", "⇪ Import GPX / TCX"]);
    } else if (t === "workouts") {
      extras.push(["__tab:run_log", "🏃 Open Running Log"]);
      extras.push(["__tab:wellness", "♥ Health Summary"]);
      extras.push(["__tbl:workouts", "🗂 Inspect Raw Workouts"]);
    } else if (t === "wellness" || t === "meds" || t === "health" || t === "checkin") {
      extras.push(["__tab:checkin", "✓ Daily Check-In Hub"]);
      extras.push(["__tab:meds", "💊 Manage All Medications & PRN"]);
      extras.push(["__tab:routines", "🔁 Routines"]);
      extras.push(["__tbl:wellness_daily", "🗂 Inspect Vitals Table"]);
    } else if (t === "money" || t === "bills" || t === "goals") {
      extras.push(["__imp:bank", "⇪ Import Bank / Credit CSV"]);
      extras.push(["__tab:analytics", "📊 Analytics & Trends"]);
      extras.push(["__export", "⬇ Export JSON Backup"]);
    } else if (t === "shopping") {
      extras.push(["__shop_simple", readPref("shop_simple", "0") === "1" ? "💲 Show Prices & Totals" : "☑ Simple Checklist Mode"]);
      extras.push(["__tab:money", "◈ Money & Accounts"]);
    } else {
      extras.push(["__checkin", "✓ Daily Check-In"]);
      extras.push(["__imp:", "⇪ Import Files"]);
      extras.push(["__tab:data", "🗂 All Categories"]);
    }
    openSheet(`
      <h3>⋯ ${esc(headerTitleForState())} Options</h3>
      <div class="m-field"><label>Theme (${esc(getMobileThemeLabel(state.theme))}) — Light / Dark</label>
        <div class="m-theme-mode-seg" style="width:100%">
          <button type="button" style="flex:1" class="${(state.themeMode || "dark") === "light" ? "active" : ""}" data-sec-opt-theme-mode="light">☀ Light</button>
          <button type="button" style="flex:1" class="${(state.themeMode || "dark") === "dark" ? "active" : ""}" data-sec-opt-theme-mode="dark">☾ Dark</button>
        </div>
      </div>
      <div class="m-field"><label>Data Depth (Applies Live)</label>
        <div class="m-mode-bar">
          ${MODE_LIST.map((m) => `<button type="button" class="${state.mode === m ? "active" : ""}" data-sec-opt-mode="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join("")}
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${extras.map(([act, lbl]) => `<button type="button" class="m-btn sm" style="justify-content:flex-start" data-sec-opt-act="${esc(act)}">${lbl}</button>`).join("")}
      </div>
      <div class="m-btn-row">
        <button type="button" class="m-btn sm" id="sec-opt-layout">🧭 Layouts &amp; Tabs</button>
        <button type="button" class="m-btn sm" id="sec-opt-settings">⚙ Settings</button>
      </div>
    `);
    document.querySelectorAll("[data-sec-opt-theme-mode]").forEach((b) => {
      b.onclick = () => {
        const tm = b.dataset.secOptThemeMode;
        savePref("theme_mode", tm);
        state.themeMode = tm;
        state.theme = applyTheme(state.theme, tm);
        toast(`${getMobileThemeLabel(state.theme)} — ${tm === "light" ? "Light" : "Dark"} mode`);
        closeSheet();
        render();
      };
    });
    document.querySelectorAll("[data-sec-opt-mode]").forEach((b) => {
      b.onclick = () => {
        state.mode = b.dataset.secOptMode;
        savePref("mode", state.mode);
        toast(`Data depth: ${state.mode} ✓`);
        closeSheet();
        render();
      };
    });
    document.querySelectorAll("[data-sec-opt-act]").forEach((b) => {
      b.onclick = () => {
        const act = b.dataset.secOptAct;
        closeSheet();
        if (act === "__dg_courses") openCourseManagerSheet();
        else if (act === "__dg_people") openPeopleManagerSheet("disc_golf");
        else if (act === "__run_people") openPeopleManagerSheet("running");
        else if (act === "__checkin") openCheckinSheet();
        else if (act === "__export") requireBioScope("exports", "JSON Export", exportDecryptedBackup);
        else if (act === "__shop_simple") { savePref("shop_simple", readPref("shop_simple", "0") === "1" ? "0" : "1"); render(); }
        else if (act.startsWith("__tab:")) { state.prevTab = state.tab; state.tab = act.slice(6); render(); window.scrollTo(0, 0); }
        else if (act.startsWith("__imp:")) openImportHubSheet(act.slice(6));
        else if (act.startsWith("__tbl:")) { const tn = act.slice(6); openTableInspectorSheet(tn, tn.replace(/_/g, " ")); }
      };
    });
    document.getElementById("sec-opt-layout").onclick = () => { closeSheet(); state.tab = "more"; state.moreSub = "focus"; render(); };
    document.getElementById("sec-opt-settings").onclick = () => { closeSheet(); state.tab = "more"; state.moreSub = "settings"; render(); };
  }

  function openUpdatePopup(remoteVer) {
    if (readPref("hide_update_popup", "0") === "1") return;
    if (window.__llUpdShown) return;
    window.__llUpdShown = true;
    openSheet(`
      <h3>✨ Update Available</h3>
      <div class="m-banner ok">A newer version of LifeLedger Mobile (<strong>v${esc(remoteVer)}</strong>) is ready on your server (you're on <strong>v${PWA_VERSION}</strong>).</div>
      <div class="m-muted" style="font-size:12px">Updating reloads the app shell only — all of your encrypted local data stays completely safe.</div>
      <div class="m-btn-row">
        <button type="button" class="m-btn primary" id="m-upd-go">Update Now</button>
        <button type="button" class="m-btn" id="m-upd-details">Details</button>
      </div>
      <div class="m-btn-row">
        <button type="button" class="m-btn sm" id="m-upd-ignore">Later</button>
        <button type="button" class="m-btn sm" id="m-upd-never">Don't Show Again</button>
      </div>
    `);
    document.getElementById("m-upd-go").onclick = () => refreshMobileAppShell();
    document.getElementById("m-upd-details").onclick = () => { closeSheet(); state.tab = "more"; state.moreSub = "updates"; render(); };
    document.getElementById("m-upd-ignore").onclick = closeSheet;
    document.getElementById("m-upd-never").onclick = () => {
      savePref("hide_update_popup", "1");
      closeSheet();
      toast("Update pop-up muted (re-enable in Account & Security).");
    };
  }

  async function boot() {
    registerSW();
    await checkOfflineReadiness();
    await fetchHealth();
    scheduleMobileAutoUpdate10m();
    if (!window.__llHbTimer) {
      window.__llHbTimer = setInterval(async () => {
        if (document.visibilityState === "visible" && state.screen === "app") {
          checkScheduledMobileReminders();
          const prev = state.connState;
          await fetchHealth();
          if (state.connState !== prev) safeBgRender();
        }
      }, 45000);
    }
    try {
      const urlTok = new URLSearchParams(window.location.search).get("reset_token");
      if (urlTok && urlTok.length >= 20) {
        state.screen = "auth"; render(); openMobileEmailResetSheet(urlTok); return;
      }
    } catch {}
    try {
      const savedAuth = await Store.getAuth();
      if (!savedAuth || !savedAuth.token) { state.screen = "auth"; render(); return; }
      state.auth = savedAuth;
      if (savedAuth.stay_signed_in) {
        const keyHandle = await Store.getDeviceKey();
        if (keyHandle && keyHandle.dek && Crypto.restoreRuntimeKey(keyHandle)) {
          await loadEncryptedLocalSnapshot();
          if (hasBioScope("whole_app") && !state.bioUnlocked) { state.screen = "bio"; render(); return; }
          const prefDefTab = readPref("default_tab", "");
          if (prefDefTab && !isTabDisabled(prefDefTab)) state.tab = prefDefTab;
          try {
            const hMatch = String(window.location.hash || "").match(/#tab=([a-z0-9_]+)/i);
            if (hMatch && hMatch[1] && !isTabDisabled(hMatch[1])) state.tab = hMatch[1];
          } catch {}
          state.screen = "app"; render();
          setTimeout(() => checkScheduledMobileReminders(), 1200);
          if (navigator.onLine) {
            hydrateMailCacheFromIdb().catch(() => {});
            pullLatestFromServer({ silent: true }); fetchDevices(); pollServerNotifications(); refreshMobileAuthRole(); fetchWebPushStatus({ autoSync: true });
            if (state.serverHealth && state.serverHealth.pwa_version && state.serverHealth.pwa_version !== PWA_VERSION) {
              state.updateAvailable = true;
              render();
              if (readPref("notif_updates", "1") === "1") sendMobileNotification("LifeLedger Update Available", `Version v${state.serverHealth.pwa_version} is ready.`);
              openUpdatePopup(state.serverHealth.pwa_version);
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
      if (navigator.onLine && readPref("auto_sync_resume", "1") === "1") { syncNow().catch(() => {}); pollServerNotifications(); }
      checkScheduledMobileReminders();
    }
  });
  if (navigator.serviceWorker && typeof navigator.serviceWorker.addEventListener === "function") {
    navigator.serviceWorker.addEventListener("message", (ev) => {
      const msg = ev && ev.data;
      if (msg && msg.type === "ll-open-tab" && msg.tab && !isTabDisabled(msg.tab)) {
        state.tab = String(msg.tab);
        state.moreSub = "";
        if (state.screen === "app") render();
      }
    });
  }
  window.addEventListener("online", () => { if (state.screen === "app") syncNow().catch(() => {}); });
  boot();
})();
