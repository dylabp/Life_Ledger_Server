/* =====================================================================
 * LifeLedger Mobile PWA: Setup Hub (More > Settings > Setup Hub) and the "Finish setup" banner.
 *
 * The item list is shared with desktop (static/setup_catalog.js = window.LL_SETUP). Status here is never
 * stored: it is read from the phone's own snapshot and prefs, plus a few questions to the sync server
 * (2FA, iPhone Shortcut links, push, relays) that fill in after the page is up. Nothing in this file writes or
 * enables anything; launching hands off to the existing sheets and pages (see SETUP_FNS_M in app.js).
 *
 * app.js passes a small `ctx` (state, tbl, readPref, getMobileSetting, isTabDisabled, api, ...) so this file
 * never reaches into app.js internals.
 * ===================================================================== */
window.MobileSetupHub = (function () {
  "use strict";

  var REFRESH_MS = 30000;
  var S = { relay: {}, at: 0, busy: false };

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : (many || one + "s")); }
  function st(state, detail) { return { state: state, detail: detail || "" }; }
  function ageText(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d.getTime())) return { text: "", days: null };
    var days = Math.max(0, (Date.now() - d.getTime()) / 86400000);
    return { text: days < 1 ? "today" : days < 2 ? "yesterday" : Math.floor(days) + " days ago", days: days };
  }

  /** Everything that can be answered from this phone alone (instant, used by the banner too). */
  function localStatus(ctx) {
    var out = {};
    var tbl = ctx.tbl, off = function () { return Array.prototype.every.call(arguments, function (t) { return ctx.isTabDisabled(t); }); };
    var signedIn = Boolean(ctx.state.auth && ctx.state.auth.token);

    var region = ctx.getMobileSetting("region_preset", "");
    out.region = region ? st("ok", "Region: " + region) : st("todo", "Pick your currency, date format and units");

    // The app writes disabled_tabs itself on first run, so the pref existing means nothing. Same rule as desktop:
    // set up once at least one optional part is switched on (the disabled list differs from the starter list).
    var customised = ctx.getDisabledTabs().size !== ctx.defaultDisabledTabs.size || Array.from(ctx.getDisabledTabs()).some(function (k) { return !ctx.defaultDisabledTabs.has(k); });
    out.modules = customised ? st("ok", "You chose which parts to show") : st("todo", "Only the basics are on. Turn on what you use");

    var lastA = ageText(ctx.readPref("last_backup_at", "")), lastB = ageText(ctx.readPref("auto_offline_backup_last_at", ""));
    var newest = [lastA, lastB].filter(function (x) { return x.days !== null; }).sort(function (a, b) { return a.days - b.days; })[0];
    if (newest && newest.days <= 14) out.backups = st("ok", "Last backup " + newest.text);
    else if (signedIn && Number(ctx.state.localRev || 0) > 0) out.backups = st("ok", "An encrypted copy is on your server");
    else if (newest) out.backups = st("attention", "Last backup was " + newest.text);
    else out.backups = st("todo", "Export a backup, or sign in so your data is copied to your server");

    if (!signedIn) out.account = st("todo", "Optional: sign in to keep your phone and computer in step");
    else if (ctx.state.connState === "server_down") out.account = st("attention", "Your server is not reachable right now");
    else out.account = st("ok", "Signed in as " + (ctx.state.auth.username || "you") + (ctx.state.syncMsg ? " · " + ctx.state.syncMsg : ""));

    out.install_pwa = ctx.isStandaloneIOS() ? st("ok", "Opened from your Home Screen") : st("todo", "Add it to your Home Screen for full screen and push alerts");
    var bio = ctx.readPref("bio_cred_id", "");
    out.face_id = typeof window.PublicKeyCredential === "undefined" ? st("na", "This browser cannot do it") : bio ? st("ok", "Unlock with Face ID / fingerprint is on") : st("todo", "Not turned on");

    var perm = ("Notification" in window) ? Notification.permission : "unsupported";
    var push = ctx.state.webPushStatus || {};
    var thisDev = typeof push.this_device_subscribed === "boolean" ? push.this_device_subscribed : Boolean(push.subscribed);
    if (ctx.readPref("notif_enabled", "1") === "0") out.notifications = st("off", "Alerts are turned off");
    else if (perm === "denied") out.notifications = st("attention", "Blocked in your browser settings");
    else if (perm === "granted" && thisDev) out.notifications = st("ok", "Push alerts are on for this phone");
    else if (perm === "granted") out.notifications = st("todo", "Allowed. Finish turning push on");
    else if (perm === "unsupported") out.notifications = st("todo", "Add to Home Screen first (an iPhone requirement)");
    else out.notifications = st("todo", "Not turned on");

    out.vault = ctx.getMobileSetting("feature_vault_enabled", "false") !== "true" ? st("off", "Safe & Vault is turned off") : tbl("vault_config").length ? st("ok", "Vault created") : st("todo", "Create your passphrase to start");
    var members = tbl("household_members").length;
    out.household = ctx.getMobileSetting("feature_joint_enabled", "false") !== "true" ? st("off", "Household sharing is turned off") : members > 1 ? st("ok", plural(members, "member") + " in your household") : st("todo", "Just you so far");

    var enrs = ctx.getMobilePlaidEnrs();
    var badEnr = enrs.filter(function (e) { return e && (e.last_error || e.error || String(e.status || "").toLowerCase() === "error"); })[0];
    var pp = ctx.state.plaidProxyInfo || {};
    if (badEnr) out.bank_sync = st("attention", (badEnr.institution_name || "A bank") + " needs to be reconnected");
    else if (enrs.length) out.bank_sync = st("ok", plural(enrs.length, "bank") + " linked");
    else out.bank_sync = pp.enabled && pp.configured ? st("todo", "Ready to connect your first bank") : st("todo", "Needs the server's free Plaid relay or your own Plaid keys");

    var imp = tbl("import_logs").length;
    out.imports = imp ? st("ok", plural(imp, "file") + " imported so far") : st("todo", "No files imported yet");
    var apIds = tbl("accounts").filter(function (a) { return a && a.is_active !== 0 && /apple/i.test(String(a.name || "") + " " + String(a.institution || "")); }).map(function (a) { return String(a.id); });
    if (!apIds.length) out.apple_card = st("todo", "Add an account called Apple Card, then log taps or import a statement");
    else {
      var apTx = tbl("transactions").filter(function (t) { return t && apIds.indexOf(String(t.account_id)) >= 0; });
      var apTaps = apTx.filter(function (t) { return t.source === "ios_shortcut"; }).length;
      var apStm = apTx.filter(function (t) { return ["csv_import", "ofx_import", "tsv_import", "json_import", "mobile_csv"].indexOf(t.source) >= 0; }).length;
      var apConf = tbl("transaction_merge_log").filter(function (l) { return l && l.reason === "statement_confirms_shortcut"; }).length;
      out.apple_card = apTaps || apStm
        ? st("ok", [apTaps ? plural(apTaps, "Wallet tap") : "", apStm ? plural(apStm, "statement line") + " imported" : "", apConf ? apConf + " confirmed" : ""].filter(Boolean).join(" · "))
        : st("todo", "Account ready. Set up Wallet taps or import a statement");
    }
    var mailN = tbl("email_accounts").filter(function (a) { return a && a.is_enabled !== 0; }).length;
    out.mail = off("mail") || ctx.getMobileSetting("feature_mail_enabled", "false") !== "true" ? st("off", "Mail is turned off") : mailN ? st("ok", plural(mailN, "mailbox", "mailboxes") + " connected") : st("todo", "Add a mailbox with an app password");
    out.gig = off("work") ? st("off", "Work & Gigs is turned off") : tbl("spark_entries").length || ctx.getMobileGigPlatforms().some(function (p) { return p && p.enabled; }) ? st("ok", "Gig platforms configured") : st("todo", "Pick your platforms (Spark, DoorDash, Instacart…)");
    out.detectors = ctx.readPref("exp_smart_detectors_enabled", "0") === "1" ? st("ok", "Watching for bills, duplicates and fees") : st("todo", "Optional automation, off by default");
    out.shopping_prices = off("shopping") ? st("off", "Shopping List is turned off") : ctx.getMobileSetting("feature_shopping_price_history_enabled", "false") === "true" ? st("ok", "Smart pricing on") : st("todo", "Optional: a plain checklist until you turn it on");

    var runs = tbl("runs").length, rounds = tbl("disc_golf_rounds").length;
    out.activity_imports = off("run_log", "dg_rounds") ? st("off", "Running and Disc Golf are turned off") : runs || rounds ? st("ok", plural(runs, "run") + " · " + plural(rounds, "round")) : st("todo", "Import a GPX/TCX or UDisc file");
    var meds = tbl("medications").filter(function (m) { return m && m.is_active !== 0; }).length;
    out.meds = off("meds") ? st("off", "Medications is turned off") : meds ? st("ok", plural(meds, "medication") + " tracked") : st("todo", "Add your first medication");
    var cyc = ctx.readPref("feature_cycle_tracker_enabled", "0") === "1", diet = ctx.readPref("feature_diet_tracker_enabled", "0") === "1";
    out.trackers = cyc || diet ? st("ok", [cyc ? "Cycle tracker on" : "", diet ? "Diet tracker on" : ""].filter(Boolean).join(" · ")) : st("todo", "Optional, both off by default");
    out.widgets = st("optional", "Scriptable widgets for your Home Screen");
    out.integrations = st("optional", "Choose what shows on Calendar, Reminders and My Day");

    var cab = ctx.readPref("cabinet_wizard_done", "0") === "1" || ctx.getMobileSetting("cabinet_wizard_done", "false") === "true";
    out.file_cabinet = cab ? st("ok", "Set up · " + plural(tbl("file_cabinet_drawers").length, "drawer")) : st("todo", "Run the wizard to pick drawers and privacy");
    var terms = tbl("school_semesters").length;
    out.school = off("school") ? st("off", "School is turned off") : terms ? st("ok", plural(terms, "term") + " added") : st("todo", "Add a term and classes");
    var veh = tbl("vehicles").length;
    out.vehicles = off("vehicles") ? st("off", "Vehicles is turned off") : veh ? st("ok", plural(veh, "vehicle") + " in the garage") : st("todo", "Add your first vehicle");
    out.disc_golf = off("dg_rounds") ? st("off", "Disc Golf is turned off") : rounds ? st("ok", plural(rounds, "round") + " logged") : st("todo", "Set your player defaults and bag");
    var wp = tbl("workout_plans").length;
    out.workouts = (off("wellness") || ctx.getFitnessMode() === "running_only" || ctx.state.focus === "no_workout") ? st("off", "Workouts is turned off") : wp ? st("ok", plural(wp, "plan") + " saved") : st("todo", "Pick strength, running or both");
    out.social = off("social") ? st("off", "Social is turned off") : st("optional", "Private by default. Choose what friends can see");
    return out;
  }

  /** Questions only the sync server can answer. Safe to fail: those rows just say the server could not be reached. */
  async function loadRelay(ctx, onDone) {
    if (S.busy) return;
    if (S.at && Date.now() - S.at < REFRESH_MS) return;
    S.busy = true;
    var relay = {};
    var signedIn = Boolean(ctx.state.auth && ctx.state.auth.token);
    var need = st("todo", "Sign in to your online account first");
    var down = st("attention", "Could not reach your sync server");
    if (!signedIn) {
      relay.twofa = need; relay.shortcuts = need;
    } else {
      var res = await Promise.all([
        ctx.api("/sync/v1/me/2fa").catch(function () { return null; }),
        ctx.api("/sync/v1/shortcuts/tokens").catch(function () { return null; }),
        ctx.api("/sync/v1/health").catch(function () { return null; }),
      ]);
      var me = res[0], tok = res[1], hl = res[2];
      relay.twofa = me ? (me.totp_enabled || me.email_otp_enabled ? st("ok", "Two-step sign-in is on") : st("todo", "Add an authenticator app (recommended)")) : down;
      if (tok) {
        var n = (tok.tokens || []).length, waiting = Number(tok.inbox_count || 0);
        relay.shortcuts = !n ? st("todo", "Create your private link, then follow the guided steps")
          : waiting > 0 ? st("attention", waiting + " item" + (waiting === 1 ? "" : "s") + " waiting from your iPhone, ready to import")
          : st("ok", plural(n, "private link"));
      } else relay.shortcuts = down;
      if (hl) {
        var plaidOn = Boolean(hl.plaid_proxy && hl.plaid_proxy.enabled && hl.plaid_proxy.configured), mailOn = Boolean(hl.mail_proxy && hl.mail_proxy.enabled);
        relay.server_admin = st(plaidOn || mailOn ? "ok" : "todo", "Plaid relay " + (plaidOn ? "on" : "off") + " · mail relay " + (mailOn ? "on" : "off") + " · email sending " + (hl.smtp_enabled ? "on" : "off"));
      } else relay.server_admin = down;
    }
    S.relay = relay; S.at = Date.now(); S.busy = false;
    if (onDone) onDone();
  }

  function stale() { S.at = 0; }

  function merged(ctx) {
    var L = window.LL_SETUP, loc = localStatus(ctx), out = {};
    if (!L) return out;
    L.itemsFor("mobile").forEach(function (it) { out[it.id] = S.relay[it.id] || loc[it.id] || st("pending"); });
    return out;
  }

  function progress(ctx) { var L = window.LL_SETUP; return L ? L.progress("mobile", merged(ctx)) : { done: 0, total: 0 }; }

  /** The launch string for a row, given its current state. */
  function specFor(ctx, id) {
    var L = window.LL_SETUP, it = L && L.getItem(id);
    if (!it) return "";
    var state = (merged(ctx)[id] || {}).state || "pending";
    if (state === "off") return "fn:tabs";
    return L.launchFor(it, state, "mobile");
  }

  function renderHub(ctx) {
    var L = window.LL_SETUP;
    if (!L) return '<div class="m-card"><div class="m-muted">Setup list missing. Reload the app.</div></div>';
    var m = merged(ctx), prog = L.progress("mobile", m), filter = ctx.state.setupFilter || "all";
    var admin = ctx.isServerAdmin();
    var items = L.itemsFor("mobile").filter(function (it) { return it.group !== "server" || admin; });
    var count = function (s) { return items.filter(function (it) { return (m[it.id] || {}).state === s; }).length; };
    var pct = prog.total ? Math.round(prog.done / prog.total * 100) : 0;
    var chips = [["all", "All"], ["attention", "Needs attention " + count("attention")], ["todo", "Not set up " + count("todo")]];
    var bannerOn = ctx.readPref("setup_banner_enabled", "1") !== "0";

    function row(it) {
      var s = m[it.id] || st("pending"), meta = L.STATES[s.state] || L.STATES.pending;
      var primary = s.state === "todo" || s.state === "attention";
      return '<div class="m-menu-row m-sh-row" data-m-setup-row="' + esc(it.id) + '" data-m-setup-state="' + esc(s.state) + '">' +
        '<span class="m-menu-ico">' + esc(it.icon) + '</span>' +
        '<span class="m-menu-main"><div class="m-menu-title">' + esc(it.title) + ' <span class="m-pill ' + esc(meta.cls) + '">' + esc(meta.label) + '</span>' + (it.essential ? ' <span class="m-sh-tag">Recommended</span>' : "") + '</div>' +
        '<div class="m-menu-sub">' + esc(it.blurb) + '</div>' +
        (s.detail ? '<div class="m-sh-detail' + (s.state === "attention" ? " warn" : "") + '">' + esc(s.detail) + '</div>' : "") + '</span>' +
        '<button type="button" class="m-btn sm' + (primary ? " primary" : "") + ' m-sh-go" data-m-setup-launch="' + esc(it.id) + '">' + esc(L.actionLabel(s.state)) + '</button></div>';
    }

    var groups = L.GROUPS.map(function (g) {
      if (g.adminOnly && !admin) return "";
      var gi = items.filter(function (it) { return it.group === g.id; });
      var live = gi.filter(function (it) { var s = (m[it.id] || {}).state; return s !== "off" && (filter === "all" || s === filter); });
      var offs = filter === "all" ? gi.filter(function (it) { return (m[it.id] || {}).state === "off"; }) : [];
      if (!live.length && !offs.length) return "";
      return '<div class="m-an-subhdr m-set-hdr">' + esc(g.icon) + " " + esc(g.label) + '</div>' +
        (live.length ? '<div class="m-menu-group">' + live.map(row).join("") + '</div>' : "") +
        (offs.length ? '<details class="m-sh-off"><summary>Turned off (' + offs.length + '). Tap to turn on in Show / Hide Tabs</summary><div class="m-menu-group">' + offs.map(row).join("") + '</div></details>' : "");
    }).join("");

    return '<div class="m-card m-sh-head">' +
      '<div class="m-card-title"><span>🧭 Get LifeLedger working for you</span></div>' +
      '<div class="m-sh-progress">' + esc(L.progressText(prog)) + '</div>' +
      '<div class="m-sh-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + prog.total + '" aria-valuenow="' + prog.done + '"><span style="width:' + pct + '%"></span></div>' +
      '<div class="m-chip-row" style="display:flex;gap:6px;flex-wrap:wrap">' + chips.map(function (c) { return '<button type="button" class="m-chip' + (filter === c[0] ? " active" : "") + '" data-m-setup-filter="' + c[0] + '">' + esc(c[1]) + '</button>'; }).join("") +
      '<button type="button" class="m-chip" id="btn-m-setup-refresh">↻ Refresh</button></div>' +
      '<div class="m-muted" style="font-size:11.5px">Each button opens the same guided setup found elsewhere in Settings. Nothing here changes by itself.</div>' +
      '<label class="m-toggle-row" style="padding:2px 0;min-height:auto;font-size:12px"><input type="checkbox" class="m-row-check" id="chk-m-setup-banner"' + (bannerOn ? " checked" : "") + ' /><span>Show a small "Finish setup" reminder on Home until the recommended items are done</span></label>' +
      '</div>' + (groups || '<div class="m-card"><div class="m-muted">Nothing matches this filter.</div></div>') +
      '<div class="m-muted m-sh-desktop-note">Some setup lives in the desktop app: Garmin Connect and Lockdown Ledger. Open Settings → Setup Hub on your computer.</div>';
  }

  /** The Home / Today reminder. Returns "" when it should not show. Local data only, so render() can stay synchronous. */
  function bannerHtml(ctx) {
    var L = window.LL_SETUP;
    if (!L) return "";
    if (ctx.readPref("setup_banner_enabled", "1") === "0" || ctx.readPref("setup_banner_dismissed", "0") === "1") return "";
    var p = L.progress("mobile", merged(ctx));
    if (!p.total || p.done >= p.total) return "";
    return '<div class="m-banner m-setup-banner" role="status"><span class="m-setup-banner-text">🧭 <strong>Finish setting up LifeLedger.</strong> ' + p.done + " of " + p.total + ' recommended items are done. You can skip anything.</span>' +
      '<span class="m-setup-banner-actions"><button type="button" class="m-btn sm primary" data-m-setup-banner="open">Open Setup Hub</button><button type="button" class="m-btn sm" data-m-setup-banner="dismiss">Not now</button></span></div>';
  }

  return { localStatus: localStatus, loadRelay: loadRelay, stale: stale, merged: merged, progress: progress, specFor: specFor, renderHub: renderHub, bannerHtml: bannerHtml };
})();
