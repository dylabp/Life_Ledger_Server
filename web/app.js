/* LifeLedger Zero-Knowledge Sync Server — Web Console */
(function () {
  "use strict";

  const TOKEN_KEY = "ll_srv_keep_token";
  const KEEP_PREF_KEY = "ll_srv_keep_pref";
  function readSavedToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ""; } catch (_) { return ""; }
  }
  function saveLocalToken(tok, keep) {
    try {
      if (keep && tok) {
        localStorage.setItem(TOKEN_KEY, tok);
        localStorage.setItem(KEEP_PREF_KEY, "1");
      } else {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.setItem(KEEP_PREF_KEY, keep ? "1" : "0");
      }
    } catch (_) {}
  }
  function clearLocalToken() {
    try { localStorage.removeItem(TOKEN_KEY); } catch (_) {}
  }

  const state = {
    token: readSavedToken(),
    authMode: "login",
    me: null,
    health: null,
    activeTab: "account",
  };

  function el(id) {
    return document.getElementById(id);
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtBytes(n) {
    const num = Number(n || 0);
    if (num >= 1073741824) return (num / 1073741824).toFixed(2) + " GB";
    if (num >= 1048576) return (num / 1048576).toFixed(2) + " MB";
    if (num >= 1024) return (num / 1024).toFixed(1) + " KB";
    return num + " B";
  }

  function fmtTime(iso) {
    if (!iso) return "—";
    return String(iso).slice(0, 19).replace("T", " ");
  }

  function showAlert(msg, kind) {
    const box = el("global-alert");
    if (!msg) {
      box.className = "banner hidden";
      box.textContent = "";
      return;
    }
    const cls = kind === "danger" ? "banner-danger" : kind === "warn" ? "banner-warn" : kind === "secure" ? "banner-secure" : "banner-info";
    box.className = "banner " + cls;
    box.textContent = msg;
  }

  let _srvSimMode = false;
  let _srvSimStash = null;

  async function api(method, path, body) {
    if (_srvSimMode && String(method || "GET").toUpperCase() !== "GET") {
      return { ok: false, status: 403, data: { error: "Paused in Fresh Experience Simulator — real server data is protected." } };
    }
    const headers = {};
    if (state.token) headers["Authorization"] = "Bearer " + state.token;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const resp = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    let data = {};
    try {
      data = await resp.json();
    } catch (_) {
      data = {};
    }
    return { ok: resp.ok, status: resp.status, data };
  }

  function switchTab(name) {
    state.activeTab = name;
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === name);
    });
    el("panel-account").classList.toggle("hidden", name !== "account");
    const pwl = el("panel-whitelists");
    if (pwl) pwl.classList.toggle("hidden", name !== "whitelists");
    const pdp = el("panel-dummies");
    if (pdp) pdp.classList.toggle("hidden", name !== "dummies");
    const psoc = el("panel-social");
    if (psoc) psoc.classList.toggle("hidden", name !== "social");
    el("panel-admin").classList.toggle("hidden", name !== "admin");
    el("panel-database").classList.toggle("hidden", name !== "database");
    const psec = el("panel-security");
    if (psec) psec.classList.toggle("hidden", name !== "security");
    el("panel-setup").classList.toggle("hidden", name !== "setup");
    const pcl = el("panel-changelog");
    if (pcl) pcl.classList.toggle("hidden", name !== "changelog");
    const pbug = el("panel-bugs");
    if (pbug) pbug.classList.toggle("hidden", name !== "bugs");
    const pab = el("panel-about");
    if (pab) pab.classList.toggle("hidden", name !== "about");
    const _me = state.me || {};
    const _perms = Array.isArray(_me.permissions) ? _me.permissions : [];
    const _full = _me.role === "admin" || Boolean(_me.is_full_admin);
    const _isStaff = _full || Boolean(_me.is_staff) || _perms.length > 0;
    const _hasP = (k) => _full || _perms.includes(k);
    if (name === "admin" && state.me && _isStaff) {
      loadAdmin();
    } else if (name === "database" && state.me && (_hasP("view_database") || _hasP("manage_backups"))) {
      loadDatabasePage();
    } else if (name === "whitelists" && state.me && (_hasP("manage_users") || _hasP("manage_roles"))) {
      loadWhitelists();
    } else if (name === "dummies" && state.me && (_hasP("manage_users") || _hasP("manage_roles"))) {
      loadDummyPlayersAdmin();
    } else if (name === "social" && state.me && (_hasP("manage_users") || _hasP("manage_roles"))) {
      loadSocialAdmin();
    } else if (name === "security" && state.me && _hasP("view_security")) {
      loadSecurityPage();
    } else if (name === "changelog") {
      loadChangelog();
    } else if (name === "bugs") {
      loadBugReports();
    } else if (name === "about") {
      renderServerAbout();
    }
  }

  async function loadAdminNotifications() {
    const res = await api("GET", "/sync/v1/admin/notifications");
    if (!res.ok) return;
    const cfg = res.data.settings || {};
    document.querySelectorAll(".adm-ncfg").forEach((cb) => {
      cb.checked = Boolean(cfg[cb.dataset.ncfg]);
    });
    const wp = res.data.webpush || null;
    const pBadge = el("adm-push-badge");
    const pDesc = el("adm-push-desc");
    if (pBadge && pDesc && wp) {
      if (wp.ready) {
        pBadge.className = "badge badge-green";
        pBadge.textContent = "Ready (" + (wp.subscription_count || 0) + " devices)";
        pDesc.textContent = "pywebpush is installed and VAPID keys are active. Home Screen iPhone PWAs receive real alerts even when closed — zero vault data is ever sent.";
      } else {
        pBadge.className = "badge badge-amber";
        pBadge.textContent = wp.installed ? "Needs Key Init" : "Optional Package Missing";
        pDesc.textContent = (wp.reason || "pywebpush not installed.") + " " + (wp.install_hint || "Run scripts/install-server.sh or scripts\\install-server.bat and restart.");
      }
    }
    const pu = res.data.push_usage || null;
    if (pu) {
      const t = pu.today || {}, m30 = pu.last_30d || {}, lim = pu.limits || {};
      const fmtB = (n) => n >= 1048576 ? (n / 1048576).toFixed(2) + " MB" : n >= 1024 ? (n / 1024).toFixed(1) + " KB" : (n || 0) + " B";
      if (el("adm-push-usage-badge")) el("adm-push-usage-badge").textContent = (t.sent || 0) + " today";
      if (el("pu-today")) el("pu-today").textContent = String(t.sent || 0) + (t.failed ? " (" + t.failed + " fail)" : "");
      if (el("pu-30d")) el("pu-30d").textContent = String(m30.sent || 0);
      if (el("pu-bytes")) el("pu-bytes").textContent = fmtB(m30.bytes || 0);
      if (el("pu-sched-dev")) el("pu-sched-dev").textContent = String(pu.active_schedules || 0) + " / " + String(pu.active_devices || 0);
      if (el("pl-enabled")) el("pl-enabled").checked = lim.push_scheduler_enabled !== false;
      if (el("pl-max-sched")) el("pl-max-sched").value = lim.push_max_schedules_per_user ?? 20;
      if (el("pl-max-user-day")) el("pl-max-user-day").value = lim.push_max_per_user_day ?? 40;
      if (el("pl-max-global-day")) el("pl-max-global-day").value = lim.push_max_global_day ?? 500;
      if (el("pl-max-bytes")) el("pl-max-bytes").value = lim.push_max_payload_bytes ?? 512;
      const puTbody = el("adm-pu-tbody");
      if (puTbody) {
        const uRows = Array.isArray(pu.per_user) ? pu.per_user : [];
        puTbody.innerHTML = uRows.length
          ? uRows.map((u) => "<tr><td><strong>" + esc(u.username) + "</strong></td><td>" + Number(u.devices || 0) + "</td><td>" + Number(u.schedules || 0) + "</td><td>" + Number(u.sent_today || 0) + "</td><td>" + Number(u.sent_30d || 0) + '</td><td class="right mono small">' + esc(fmtB(u.bytes_30d || 0)) + "</td></tr>").join("")
          : '<tr><td colspan="6" class="muted">No approved users yet.</td></tr>';
      }
    }
    const tbody = el("adm-notif-tbody");
    if (!tbody) return;
    const rows = res.data.notifications || [];
    tbody.innerHTML = rows.length
      ? rows.map((n) => {
          const sevCls = (n.severity === "critical" || n.severity === "security") ? "badge-red" : n.severity === "warn" ? "badge-amber" : "badge-blue";
          return "<tr>" +
            '<td><span class="badge ' + sevCls + '">' + esc(n.severity || "info") + "</span></td>" +
            '<td class="small">' + esc(n.audience || "all") + "</td>" +
            '<td><strong>' + esc(n.title) + '</strong><div class="muted small">' + esc(n.message) + "</div></td>" +
            '<td class="mono small muted">' + esc(fmtTime(n.created_at)) + "</td>" +
            '<td class="right"><button type="button" class="btn btn-ghost btn-xs" data-adm-notif-del="' + esc(n.id) + '">Delete</button></td>' +
            "</tr>";
        }).join("")
      : '<tr><td colspan="5" class="muted">No active notifications.</td></tr>';
    tbody.querySelectorAll("[data-adm-notif-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const dr = await api("DELETE", "/sync/v1/admin/notifications/" + encodeURIComponent(btn.dataset.admNotifDel));
        if (!dr.ok) return showAlert(dr.data.error || "Could not delete notification.", "danger");
        showAlert("Notification removed.", "info");
        loadAdminNotifications();
      });
    });
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const isReg = mode === "register";
    el("btn-mode-login").className = "btn btn-sm " + (isReg ? "btn-ghost" : "btn-primary");
    el("btn-mode-register").className = "btn btn-sm " + (isReg ? "btn-primary" : "btn-ghost");
    el("auth-heading").textContent = isReg ? "Request Account" : "Sign In";
    el("auth-desc").textContent = isReg
      ? "Submit a username and password. The admin must approve your account before you can sign in."
      : "Sign in to manage your active device sessions and storage usage.";
    el("auth-submit").textContent = isReg ? "Request Account" : "Sign In";
    el("auth-password").setAttribute("autocomplete", isReg ? "new-password" : "current-password");
    const keepRow = el("auth-keep-row");
    if (keepRow) keepRow.classList.toggle("hidden", isReg);
  }

  function badgeClassForStatus(st) {
    if (st === "approved") return "badge badge-green";
    if (st === "pending") return "badge badge-amber";
    return "badge badge-red";
  }

  async function loadHealth() {
    const dot = el("server-status-pill").querySelector(".dot");
    const txt = el("server-status-text");
    el("connect-url").textContent = window.location.origin;
    try {
      const res = await api("GET", "/sync/v1/health");
      if (!res.ok) throw new Error("Unhealthy");
      state.health = res.data;
      dot.className = "dot online";
      txt.textContent = "Online • " + (res.data.version || "v1");
      el("srv-version").textContent = res.data.version || "—";
      el("srv-max-rev").textContent = res.data.max_revisions != null ? String(res.data.max_revisions) : "—";
      el("srv-max-bak").textContent = res.data.max_backups_per_user != null ? String(res.data.max_backups_per_user) : "—";
      el("srv-quota").textContent = res.data.default_quota_mb != null ? (res.data.default_quota_mb >= 1024 ? (res.data.default_quota_mb / 1024).toFixed(res.data.default_quota_mb % 1024 === 0 ? 0 : 1) + " GB" : res.data.default_quota_mb + " MB") : "—";
      if (el("srv-smtp")) {
        const smtpOn = Boolean(res.data.smtp_enabled);
        el("srv-smtp").textContent = smtpOn ? "Configured" : "Off (TOTP Active)";
        el("srv-smtp").className = "badge " + (smtpOn ? "badge-green" : "badge-neutral");
      }
      const sp = el("auth-signup-policy");
      if (sp) {
        if (res.data.users_full) sp.textContent = "Server Full — maximum user limit (" + res.data.max_users + ") reached. New sign-ups are paused.";
        else if (res.data.public_signup_enabled) sp.textContent = "Public sign-up is enabled (" + (res.data.user_count || 0) + "/" + (res.data.max_users || "∞") + " users). New accounts activate immediately.";
        else sp.textContent = "Approval required — new accounts stay Pending until approved by the admin (" + (res.data.user_count || 0) + "/" + (res.data.max_users || "∞") + " users).";
      }
    } catch (_) {
      dot.className = "dot offline";
      txt.textContent = "Offline";
    }
  }

  async function loadAccount() {
    if (!state.token) {
      el("auth-card").classList.remove("hidden");
      el("account-dashboard").classList.add("hidden");
      el("tab-btn-admin").classList.add("hidden");
      const tbwl = el("tab-btn-whitelists");
      if (tbwl) tbwl.classList.add("hidden");
      const tbdp = el("tab-btn-dummies");
      if (tbdp) tbdp.classList.add("hidden");
      const tbsoc = el("tab-btn-social");
      if (tbsoc) tbsoc.classList.add("hidden");
      el("tab-btn-db").classList.add("hidden");
      const tbs = el("tab-btn-security");
      if (tbs) tbs.classList.add("hidden");
      if (state.activeTab === "admin" || state.activeTab === "whitelists" || state.activeTab === "dummies" || state.activeTab === "social" || state.activeTab === "database" || state.activeTab === "security") switchTab("account");
      return;
    }
    const meRes = await api("GET", "/sync/v1/me");
    if (meRes.status === 401) {
      state.token = "";
      state.me = null;
      clearLocalToken();
      showAlert("Your session expired or was revoked. Please sign in again.", "warn");
      return loadAccount();
    }
    if (!meRes.ok) {
      showAlert(meRes.data.error || "Could not load account info.", "danger");
      return;
    }
    state.me = meRes.data;
    el("auth-card").classList.add("hidden");
    el("account-dashboard").classList.remove("hidden");
    el("me-username").textContent = meRes.data.username;
    el("me-role").textContent = meRes.data.role_name || meRes.data.role;
    el("me-role").className = "badge " + (meRes.data.role === "admin" ? "badge-blue" : (meRes.data.is_staff ? "badge-amber" : "badge-neutral"));
    el("me-status").textContent = meRes.data.status;
    el("me-status").className = badgeClassForStatus(meRes.data.status);
    el("me-rev").textContent = "rev " + String(meRes.data.latest_rev || 0);
    const used = Number(meRes.data.storage_bytes || 0);
    const quota = Math.max(1, Number(meRes.data.quota_bytes || 1));
    const qPct = (used / quota) * 100;
    el("me-storage").textContent = fmtBytes(used) + " / " + fmtBytes(quota) + " (" + qPct.toFixed(1) + "%)";
    el("me-storage-bar").style.width = Math.min(100, qPct).toFixed(1) + "%";
    const qw = el("me-quota-warn");
    if (qw) {
      if (qPct >= 100) {
        qw.className = "banner banner-danger";
        qw.textContent = "OVER SYNC STORAGE LIMIT: New uploads exceeding your quota will be safely denied without erasing your server or device data. Remove large attachments (like disc/shoe photos), delete old backups, or ask an admin to raise your quota.";
      } else if (qPct >= 80) {
        qw.className = "banner banner-warn";
        qw.textContent = "Approaching sync storage limit (" + qPct.toFixed(1) + "% used). Large photo attachments and extra backups use more server space.";
      } else {
        qw.className = "banner hidden";
        qw.textContent = "";
      }
    }

    const _p = Array.isArray(meRes.data.permissions) ? meRes.data.permissions : [];
    const isAdmin = meRes.data.role === "admin" || Boolean(meRes.data.is_full_admin);
    const isStaff = isAdmin || Boolean(meRes.data.is_staff) || _p.length > 0;
    const canDb = isAdmin || _p.includes("view_database") || _p.includes("manage_backups");
    const canSec = isAdmin || _p.includes("view_security");
    const canWl = isAdmin || _p.includes("manage_users") || _p.includes("manage_roles");
    el("tab-btn-admin").classList.toggle("hidden", !isStaff);
    const tbwl2 = el("tab-btn-whitelists");
    if (tbwl2) tbwl2.classList.toggle("hidden", !canWl);
    const tbdp2 = el("tab-btn-dummies");
    if (tbdp2) tbdp2.classList.toggle("hidden", !canWl);
    const tbsoc2 = el("tab-btn-social");
    if (tbsoc2) tbsoc2.classList.toggle("hidden", !canWl);
    el("tab-btn-db").classList.toggle("hidden", !canDb);
    const tbs2 = el("tab-btn-security");
    if (tbs2) tbs2.classList.toggle("hidden", !canSec);

    const devRes = await api("GET", "/sync/v1/devices");
    const tbody = el("devices-tbody");
    tbody.innerHTML = "";
    const list = (devRes.ok && devRes.data.devices) || [];
    const dupCnt = Number((devRes.ok && devRes.data.duplicate_sessions_count) || 0);
    const sumEl = el("devices-summary");
    if (sumEl) {
      sumEl.textContent = list.length + " active device" + (list.length === 1 ? "" : "s") + (dupCnt > 0 ? " (" + dupCnt + " duplicate session" + (dupCnt === 1 ? "" : "s") + " hidden)" : "");
    }
    const cleanBtn = el("btn-devices-cleanup");
    if (cleanBtn) {
      cleanBtn.classList.toggle("hidden", dupCnt === 0 && Number((devRes.ok && devRes.data.revoked_count) || 0) === 0);
    }
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">No active devices found.</td></tr>';
    } else {
      tbody.innerHTML = list.map((d) => {
        const curBadge = d.is_current ? ' <span class="badge badge-blue">This</span>' : "";
        const dBadge = Number(d.duplicate_count || 0) > 0
          ? ' <span class="badge badge-amber">+' + esc(d.duplicate_count) + ' dup</span>'
          : "";
        const stBadge = d.is_active
          ? '<span class="badge badge-green">Active</span>'
          : '<span class="badge badge-neutral">Revoked</span>';
        const act = d.is_active
          ? '<button type="button" class="btn btn-danger btn-xs" data-revoke-sid="' + esc(d.id) + '" data-is-cur="' + (d.is_current ? "1" : "0") + '">Revoke</button>'
          : "—";
        return (
          "<tr>" +
          "<td><strong>" + esc(d.device_name || "Device") + "</strong>" + curBadge + dBadge + "</td>" +
          '<td class="mono small muted">' + esc(fmtTime(d.created_at)) + "</td>" +
          '<td class="mono small muted">' + esc(fmtTime(d.last_seen_at)) + "</td>" +
          "<td>" + stBadge + "</td>" +
          '<td class="right">' + act + "</td>" +
          "</tr>"
        );
      }).join("");
      tbody.querySelectorAll("[data-revoke-sid]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const sid = btn.dataset.revokeSid;
          const isCur = btn.dataset.isCur === "1";
          if (!window.confirm(isCur ? "Revoke THIS browser session and sign out?" : "Revoke this device session immediately?")) return;
          const r = await api("POST", "/sync/v1/devices/" + encodeURIComponent(sid) + "/revoke", {});
          if (!r.ok) return showAlert(r.data.error || "Revoke failed.", "danger");
          if (isCur) {
            state.token = "";
            state.me = null;
          }
          showAlert("Device session revoked.", "secure");
          loadAccount();
        });
      });
    }
    if (isStaff && state.activeTab === "admin") loadAdmin();
  }

  let latestUpdaterStatus = null;

  function normalizeUpdBranch(raw) {
    const s = String(raw || "").trim();
    const low = s.toLowerCase();
    if (low === "main" || low === "master") return "master";
    if (low === "beta") return "Beta";
    if (low === "alpha") return "ALPHA";
    return s || "master";
  }

  function getSelectedUpdBranch() {
    const sel = el("upd-branch-sel");
    if (sel && sel.value) return normalizeUpdBranch(sel.value);
    try { return normalizeUpdBranch(localStorage.getItem("ll_srv_upd_branch") || "master"); } catch { return "master"; }
  }

  async function loadUpdaterStatus(fetchRemote) {
    if (!state.token || !state.me || state.me.role !== "admin") return;
    const brSel = el("upd-branch-sel");
    const savedBr = (() => { try { return localStorage.getItem("ll_srv_upd_branch") || ""; } catch { return ""; } })();
    if (brSel && !brSel.dataset.initDone) {
      if (savedBr) brSel.value = normalizeUpdBranch(savedBr);
      brSel.dataset.initDone = "1";
    }
    const reqBr = savedBr || !latestUpdaterStatus ? getSelectedUpdBranch() : normalizeUpdBranch(brSel.value || latestUpdaterStatus.target_branch || "master");
    const qs = "?branch=" + encodeURIComponent(reqBr) + (fetchRemote ? "&fetch=1" : "");
    const res = await api("GET", "/sync/v1/admin/updates/status" + qs);
    if (!res.ok) return;
    const u = res.data;
    latestUpdaterStatus = u;
    if (brSel && !savedBr && u.branch && !u.detached) {
      brSel.value = normalizeUpdBranch(u.branch);
    }
    const tMeta = el("upd-teller-meta");
    if (tMeta) {
      api("GET", "/api/teller-proxy/config").then((pr) => {
        if (!pr || !pr.ok) return;
        const p = pr.data || {};
        const st = p.stats || {};
        const statTxt = Number(st.requests_total || 0)
          ? " • " + st.requests_total + " proxied (" + (st.requests_ok || 0) + " ok, " + (st.requests_err || 0) + " err)"
          : "";
        tMeta.textContent = p.enabled
          ? "Teller.io Stateless Proxy: Enabled (" + p.env + ", auth " + (p.require_auth ? "required" : "open") + " — zero storage / zero logging)" + statTxt + "."
          : "Teller.io Stateless Proxy: Disabled (set TELLER_APP_ID, TELLER_CERT_PATH & TELLER_KEY_PATH in .env to enable Mode B for friends).";
      }).catch(() => {});
    }
    const mMeta = el("upd-mail-meta");
    if (mMeta) {
      api("GET", "/api/mail-proxy/config").then((mr) => {
        if (!mr || !mr.ok) return;
        const p = mr.data || {};
        const st = p.stats || {};
        const statTxt = Number(st.requests_total || 0)
          ? " • " + st.requests_total + " req (" + (st.sends_ok || 0) + " sent)"
          : "";
        mMeta.textContent = p.enabled
          ? "Mobile Mail Relay: Enabled (TLS-only, SSRF-protected, zero storage / zero logging)" + statTxt + "."
          : "Mobile Mail Relay: Disabled (set MAIL_PROXY_ENABLED=1 in .env to let Mobile PWA read & send mail).";
      }).catch(() => {});
    }
    const box = el("upd-status-box");
    const meta = el("upd-git-meta");
    if (u.auto_updater && u.auto_updater.pending_restart) {
      showServerRestartPopup(u.auto_updater, u.settings || {});
    }
    const arChk = el("chk-dev-auto-restart");
    if (arChk && u.settings) {
      arChk.checked = Boolean(u.settings.dev_auto_restart_after_update);
    }
    const rstRpBtn = el("btn-srv-reset-rp");
    if (rstRpBtn && u.settings) {
      rstRpBtn.classList.toggle("hidden", !u.settings.update_restart_prompt_dismissed);
    }
    el("btn-upd-git-pull").classList.toggle("hidden", !u.is_git_repo);
    el("btn-upd-git-init").classList.toggle("hidden", !(u.git_available && !u.is_git_repo));
    el("btn-upd-install-git").classList.toggle("hidden", Boolean(u.git_available));
    el("upd-git-guide").classList.toggle("hidden", Boolean(u.git_available));
    el("btn-upd-git-clean").classList.toggle("hidden", !(u.is_git_repo && u.dirty));

    const heroPill = el("upd-hero-pill");
    const simpleSum = el("upd-simple-summary");
    const simpleApply = el("btn-upd-simple-apply");
    if (heroPill) {
      if (u.fetch_error) { heroPill.className = "badge badge-red"; heroPill.textContent = "Error"; }
      else if (u.update_available) { heroPill.className = "badge badge-amber"; heroPill.textContent = "Update Ready"; }
      else { heroPill.className = "badge badge-green"; heroPill.textContent = "Up to Date ✓"; }
    }
    if (simpleSum) {
      const brLabel = u.branch || u.default_branch || "master";
      if (u.update_available) {
        simpleSum.textContent = "Update available on " + brLabel + (u.tip_subject ? " — " + u.tip_subject : "") + ". Backups run automatically before applying.";
      } else if (u.fetch_error) {
        simpleSum.textContent = "Could not check GitHub right now. Switch to Advanced for details.";
      } else {
        simpleSum.textContent = "Running latest " + brLabel + (u.head_short ? " (" + u.head_short + ")" : "") + ". All data and .env remain safe.";
      }
    }
    if (simpleApply) {
      simpleApply.classList.toggle("hidden", !u.update_available || Boolean(u.in_docker));
    }

    if (u.in_docker) {
      box.className = "banner banner-warn";
      box.textContent = "Running inside Docker — updating files in-place works, but pulling the latest image & restarting the container is recommended for persistent upgrades.";
    } else if (u.fetch_error) {
      box.className = "banner banner-danger";
      box.textContent = "Fetch warning: " + u.fetch_error;
    } else if (u.update_available) {
      box.className = "banner banner-warn";
      box.textContent = "Update available on " + u.branch + ": " + u.behind + " new commit(s) (" + u.head_short + " → " + u.tip_short + " — " + u.tip_subject + ").";
    } else if (u.is_git_repo && u.dirty) {
      box.className = "banner banner-warn";
      box.textContent = "Local code edits detected: " + (u.dirty_files || []).join(", ") + ". data/ & .env are safe.";
    } else if (u.message) {
      box.className = "banner banner-info";
      box.textContent = u.message;
    } else {
      box.className = "banner banner-secure";
      box.textContent = "Up to date on " + (u.branch || u.default_branch || "master") + (u.head_short ? " (" + u.head_short + ")" : "") + ".";
    }

    meta.textContent = u.is_git_repo
      ? "Active Branch: " + u.branch + " • Target: " + (u.target_branch || u.default_branch) + " • HEAD: " + u.head_short + (u.tip_short ? " • Origin: " + u.tip_short : "")
      : (u.git_available ? "Not a Git checkout yet — connect or use Direct Cloud / ZIP." : "Git CLI not installed — use Direct Cloud / ZIP.");

    const bBar = el("upd-branches-bar");
    if (bBar) {
      const tips = Array.isArray(u.branch_tips) ? u.branch_tips : [];
      bBar.classList.toggle("hidden", !tips.length);
      if (tips.length) {
        bBar.innerHTML = tips.map((bt) => {
          const isTgt = normalizeUpdBranch(bt.id) === normalizeUpdBranch(u.target_branch || u.default_branch);
          const cls = "upd-branch-chip" + (bt.is_active ? " is-active" : isTgt ? " is-target" : "");
          const pill = !bt.exists
            ? '<span class="badge badge-neutral">Missing</span>'
            : bt.is_active
            ? '<span class="badge badge-green">Active</span>'
            : bt.behind > 0
            ? '<span class="badge badge-amber">+' + bt.behind + "</span>"
            : '<span class="badge badge-blue">' + esc(bt.short || "OK") + "</span>";
          const sub = bt.exists
            ? esc(bt.short) + " • " + esc(bt.date) + " — " + esc(bt.subject)
            : "Not pushed on origin yet";
          return '<button type="button" class="' + cls + '" data-pick-branch="' + esc(bt.id) + '">' +
            '<div class="upd-branch-chip-top"><span>' + esc(bt.label || bt.id) + "</span>" + pill + "</div>" +
            '<div class="upd-branch-chip-sub">' + sub + "</div>" +
          "</button>";
        }).join("");
        bBar.querySelectorAll("[data-pick-branch]").forEach((cb) => {
          cb.addEventListener("click", () => {
            const pick = cb.dataset.pickBranch;
            if (brSel) brSel.value = pick;
            try { localStorage.setItem("ll_srv_upd_branch", pick); } catch {}
            loadUpdaterStatus(false);
          });
        });
      }
    }

    const wrap = el("upd-commits-wrap");
    const tbody = el("upd-commits-tbody");
    const commits = u.commits || [];
    wrap.classList.toggle("hidden", !commits.length);
    tbody.innerHTML = commits.map((cm) => (
      "<tr>" +
      '<td><code>' + esc(cm.short) + "</code>" + (cm.is_head ? ' <span class="badge badge-green">HEAD</span>' : "") + "</td>" +
      "<td><strong>" + esc(cm.subject) + "</strong>" + (cm.refs ? '<div class="muted small">' + esc(cm.refs) + "</div>" : "") + "</td>" +
      '<td class="mono small muted">' + esc(cm.date) + "</td>" +
      '<td class="right">' + (cm.is_head ? '<span class="muted small">Current</span>' : '<button type="button" class="btn btn-ghost btn-xs" data-upd-rollback="' + esc(cm.sha) + '" data-upd-short="' + esc(cm.short) + '">↩ Rollback</button>') + "</td>" +
      "</tr>"
    )).join("");
    tbody.querySelectorAll("[data-upd-rollback]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sha = btn.dataset.updRollback;
        const sh = btn.dataset.updShort;
        if (!window.confirm("Roll back server code to " + sh + "? A consistent SQLite backup runs first; data/ & .env stay untouched.")) return;
        const isCloud = Boolean(latestUpdaterStatus && latestUpdaterStatus.cloud_mode);
        const r = isCloud
          ? await api("POST", "/sync/v1/admin/updates/cloud-sync", { branch: (latestUpdaterStatus && latestUpdaterStatus.target_branch) || "master", sha })
          : await api("POST", "/sync/v1/admin/updates/git-checkout", { sha, force_clean: Boolean(latestUpdaterStatus && latestUpdaterStatus.dirty) });
        if (!r.ok) return showAlert(r.data.error || "Rollback failed.", "danger");
        showAlert(r.data.message || "Rolled back!", "secure");
        loadUpdaterStatus(false);
      });
    });
  }

  async function uploadZipPackage(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".zip")) return showAlert("Please choose a .zip update package.", "warn");
    if (!window.confirm('Apply update package "' + file.name + '"? A SQLite backup runs first; data/, .env, *.db*, and *.log are automatically skipped.')) return;
    showAlert("Uploading and applying " + file.name + "...", "info");
    const reader = new FileReader();
    reader.onload = async () => {
      const r = await api("POST", "/sync/v1/admin/updates/upload-zip", { zip_base64: String(reader.result || "") });
      if (!r.ok) return showAlert(r.data.error || "Package update failed.", "danger");
      showAlert(r.data.message || "Package applied!", "secure");
      loadUpdaterStatus(false);
    };
    reader.readAsDataURL(file);
  }

  let _srvRpSnoozeTimer = null;
  function showServerRestartPopup(au, settings = {}) {
    const popup = el("srv-upd-restart-popup");
    if (!popup || !au || !au.pending_restart) return;
    if (localStorage.getItem("ll_srv_rp_dismissed") === "1" || settings.update_restart_prompt_dismissed) return;
    const desc = el("srv-rp-desc");
    if (desc) {
      desc.textContent = "Downloaded " + (au.pending_branch || "master") + " @ " + (au.pending_version || "latest") + ". Restart the server to apply?";
    }
    popup.classList.remove("hidden");
  }

  async function triggerServerRestart(skipConfirm = false) {
    if (!skipConfirm && !window.confirm("Restart the LifeLedger Sync Server now? Connected clients will reconnect automatically in ~2 seconds.")) return;
    const popup = el("srv-upd-restart-popup");
    if (popup) popup.classList.add("hidden");
    const r = await api("POST", "/sync/v1/admin/updates/restart", {});
    if (!r.ok) return showAlert(r.data.error || "Restart failed.", "danger");
    showAlert("Restarting server... refreshing status shortly.", "info");
    setTimeout(() => { loadHealth(); loadAccount(); }, 2500);
  }

  async function loadAdminDependencies() {
    const tbody = el("adm-deps-tbody");
    const badge = el("adm-deps-badge");
    const allBtn = el("btn-adm-deps-install-all");
    const msgEl = el("adm-deps-msg");
    if (!tbody) return;
    const res = await api("GET", "/sync/v1/admin/dependencies");
    if (!res.ok) {
      tbody.innerHTML = '<tr><td colspan="4" class="muted">Could not check server dependencies.</td></tr>';
      return;
    }
    const data = res.data || {};
    const items = Array.isArray(data.items) ? data.items : [];
    const missing = items.filter((it) => !it.installed && it.can_install);
    if (badge) {
      if (missing.length === 0 && items.every((it) => it.installed)) {
        badge.className = "badge badge-green";
        badge.textContent = "All Ready";
      } else {
        badge.className = "badge badge-amber";
        badge.textContent = missing.length + " Missing";
      }
    }
    if (allBtn) {
      allBtn.classList.toggle("hidden", missing.length === 0);
    }
    tbody.innerHTML = items.map((it) => {
      const bCls = it.installed ? "badge-green" : (it.required ? "badge-red" : "badge-amber");
      const bTxt = it.installed ? "Installed" : "Missing";
      const det = (it.version ? it.version + " • " : "") + (it.detail || "");
      const act = it.installed
        ? '<span class="muted small">Ready</span>'
        : (it.can_install
            ? '<button type="button" class="btn btn-primary btn-xs" data-adm-dep-install="' + esc(it.id) + '">Install</button>'
            : '<code class="small">' + esc(it.install_cmd || "Manual") + "</code>");
      return "<tr>" +
        "<td><strong>" + esc(it.label) + "</strong></td>" +
        '<td><span class="badge ' + bCls + '">' + bTxt + "</span></td>" +
        '<td class="small muted">' + esc(det) + "</td>" +
        '<td class="right">' + act + "</td>" +
        "</tr>";
    }).join("");
    tbody.querySelectorAll("[data-adm-dep-install]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const tgt = btn.dataset.admDepInstall;
        btn.disabled = true;
        btn.textContent = "Installing…";
        if (msgEl) {
          msgEl.className = "banner banner-info";
          msgEl.textContent = "Installing " + tgt + "… (may take 20–90 seconds)";
        }
        const ir = await api("POST", "/sync/v1/admin/dependencies/install", { target: tgt });
        if (msgEl) {
          msgEl.className = ir.ok ? "banner banner-secure" : "banner banner-warn";
          msgEl.textContent = (ir.data && (ir.data.message || ir.data.error)) || (ir.ok ? "Installed!" : "Install failed.");
        }
        await loadAdminDependencies();
        loadAdminNotifications();
        loadUpdaterStatus(false);
      });
    });
  }

  async function loadWhitelists() {
    const tbody = el("wl-tbody");
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="7" class="muted">Loading feature whitelist…</td></tr>';
    const [ur, hr] = await Promise.all([
      api("GET", "/sync/v1/admin/users"),
      api("GET", "/sync/v1/admin/hunter-sync"),
    ]);
    if (!ur.ok) {
      tbody.innerHTML = '<tr><td colspan="7" class="muted">' + esc((ur.data && ur.data.error) || "Could not load users.") + "</td></tr>";
      return;
    }
    const users = (ur.data && ur.data.users) || [];
    const hLogCnt = (hr.ok && hr.data && hr.data.log_count) || 0;
    const hAllowedCnt = users.filter((u) => u.can_hunter_sync === 1 || u.can_hunter_sync === true).length;
    if (el("wl-hunter-count")) el("wl-hunter-count").textContent = String(hAllowedCnt);
    if (el("wl-hunter-logs")) el("wl-hunter-logs").textContent = String(hLogCnt);
    if (el("wl-total-users")) el("wl-total-users").textContent = String(users.length);
    if (!users.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="muted">No user accounts found.</td></tr>';
      return;
    }
    const chk = (uid, key, on) =>
      '<input type="checkbox" class="check-input" data-wl-uid="' + esc(uid) + '" data-wl-key="' + esc(key) + '"' + (on ? " checked" : "") + " />";
    tbody.innerHTML = users.map((u) => (
      "<tr>" +
      "<td><strong>" + esc(u.username) + "</strong></td>" +
      '<td><span class="badge ' + (u.role === "admin" ? "badge-blue" : "badge-neutral") + '">' + esc(u.role || "user") + "</span></td>" +
      '<td class="center">' + chk(u.id, "can_hunter_sync", u.can_hunter_sync === 1 || u.can_hunter_sync === true) + "</td>" +
      '<td class="center">' + chk(u.id, "can_shared_plaid", u.can_shared_plaid === 1 || u.can_shared_plaid === true) + "</td>" +
      '<td class="center">' + chk(u.id, "can_sync", u.can_sync !== 0) + "</td>" +
      '<td class="center">' + chk(u.id, "can_mobile", u.can_mobile !== 0) + "</td>" +
      '<td class="center">' + chk(u.id, "can_backup", u.can_backup !== 0) + "</td>" +
      "</tr>"
    )).join("");
    tbody.querySelectorAll("input[data-wl-uid]").forEach((cb) => {
      cb.addEventListener("change", async () => {
        const uid = cb.getAttribute("data-wl-uid");
        const key = cb.getAttribute("data-wl-key");
        const val = cb.checked;
        cb.disabled = true;
        let r;
        if (key === "can_hunter_sync") {
          r = await api("POST", "/sync/v1/admin/hunter-sync/whitelist", { user_id: Number(uid), allowed: val });
        } else {
          const payload = {};
          payload[key] = val;
          r = await api("PUT", "/sync/v1/admin/users/" + encodeURIComponent(uid) + "/permissions", payload);
        }
        cb.disabled = false;
        if (!r.ok) {
          cb.checked = !val;
          return showAlert((r.data && r.data.error) || "Could not update whitelist.", "danger");
        }
        showAlert("Whitelist updated!", "secure");
        if (key === "can_hunter_sync") loadWhitelists();
      });
    });
  }
  const _wlRef = el("btn-wl-refresh");
  if (_wlRef) _wlRef.addEventListener("click", loadWhitelists);

  async function loadDummyPlayersAdmin() {
    const tbody = el("dp-tbody");
    if (!tbody || !state.token) return;
    tbody.innerHTML = '<tr><td colspan="6" class="muted">Loading placeholder players…</td></tr>';
    const r = await api("GET", "/sync/v1/admin/dummy-players");
    if (!r.ok) {
      tbody.innerHTML = '<tr><td colspan="6" class="muted">' + esc((r.data && r.data.error) || "Failed to load placeholder players.") + "</td></tr>";
      return;
    }
    const dummies = Array.isArray(r.data.dummy_players) ? r.data.dummy_players : [];
    const users = Array.isArray(r.data.users) ? r.data.users : [];
    const unclaimed = dummies.filter((d) => !d.claimed_user_id);
    const claimed = dummies.filter((d) => Boolean(d.claimed_user_id));
    const qTags = dummies.reduce((a, d) => a + Number(d.pending_tags_count || 0), 0);
    if (el("dp-unclaimed-count")) el("dp-unclaimed-count").textContent = String(unclaimed.length);
    if (el("dp-claimed-count")) el("dp-claimed-count").textContent = String(claimed.length);
    if (el("dp-queued-tags")) el("dp-queued-tags").textContent = String(qTags);
    if (!dummies.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="muted">No placeholder players yet. Imported players without a matching account appear here automatically.</td></tr>';
      return;
    }
    const userOpts = users.map((u) => '<option value="' + esc(u.id) + '">@' + esc(u.username) + "</option>").join("");
    tbody.innerHTML = dummies.map((d) => {
      const dgSum = (d.summary && d.summary.disc_golf) || {};
      const alStr = Array.isArray(d.aliases) ? d.aliases.join(", ") : "";
      const stBadge = d.claimed_user_id
        ? '<span class="badge badge-green">Linked → @' + esc(d.claimed_username || ("#" + d.claimed_user_id)) + "</span>"
        : '<span class="badge badge-amber">👻 Unclaimed</span>';
      const mergeOpts = dummies.filter((x) => x.dummy_id !== d.dummy_id).map((x) => '<option value="' + esc(x.dummy_id) + '">' + esc(x.display_name) + "</option>").join("");
      return (
        "<tr>" +
        "<td><strong>" + esc(d.display_name) + "</strong><div class=\"mono small muted\">@" + esc(d.username) + "</div>" + stBadge + "</td>" +
        '<td class="small muted">' + esc(alStr || "—") + (d.created_by_username ? '<div class="small">from @' + esc(d.created_by_username) + "</div>" : "") + "</td>" +
        '<td class="center mono">' + esc(dgSum.rounds_count || 0) + "</td>" +
        '<td class="center mono">' + esc(d.pending_tags_count || 0) + "</td>" +
        "<td>" + (d.claimed_user_id
          ? '<button type="button" class="btn btn-ghost btn-xs" data-dp-unlink="' + esc(d.dummy_id) + '">Unlink</button>'
          : '<div class="dp-link-row"><select class="input input-sm" data-dp-user-sel="' + esc(d.dummy_id) + '"><option value="">Pick user…</option>' + userOpts + '</select><button type="button" class="btn btn-primary btn-xs" data-dp-link="' + esc(d.dummy_id) + '">Link</button></div>') + "</td>" +
        '<td class="right">' +
        (mergeOpts ? '<select class="input input-sm" data-dp-merge-sel="' + esc(d.dummy_id) + '"><option value="">Merge into…</option>' + mergeOpts + '</select><button type="button" class="btn btn-ghost btn-xs" data-dp-merge="' + esc(d.dummy_id) + '">⇄</button>' : "") +
        '<button type="button" class="btn btn-ghost btn-xs" data-dp-rename="' + esc(d.dummy_id) + '" data-dp-name="' + esc(d.display_name) + '" data-dp-aliases="' + esc(alStr) + '">Edit</button>' +
        '<button type="button" class="btn btn-danger btn-xs" data-dp-del="' + esc(d.dummy_id) + '" data-dp-name="' + esc(d.display_name) + '">Del</button>' +
        "</td></tr>"
      );
    }).join("");
    tbody.querySelectorAll("[data-dp-link]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.dpLink;
        const sel = tbody.querySelector('[data-dp-user-sel="' + id + '"]');
        const uid = sel ? Number(sel.value || 0) : 0;
        if (!uid) return showAlert("Pick an approved user account first.", "danger");
        const res = await api("POST", "/sync/v1/admin/dummy-players/" + encodeURIComponent(id) + "/link", { user_id: uid });
        if (!res.ok) return showAlert((res.data && res.data.error) || "Link failed.", "danger");
        showAlert("Linked placeholder to account! Migrated " + (res.data.migrated_tags || 0) + " queued round tag(s).", "secure");
        loadDummyPlayersAdmin();
      });
    });
    tbody.querySelectorAll("[data-dp-unlink]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await api("POST", "/sync/v1/admin/dummy-players/" + encodeURIComponent(btn.dataset.dpUnlink) + "/unlink", {});
        if (!res.ok) return showAlert((res.data && res.data.error) || "Unlink failed.", "danger");
        showAlert("Placeholder unlinked back to unclaimed.", "secure");
        loadDummyPlayersAdmin();
      });
    });
    tbody.querySelectorAll("[data-dp-merge]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const fid = Number(btn.dataset.dpMerge);
        const sel = tbody.querySelector('[data-dp-merge-sel="' + fid + '"]');
        const tid = sel ? Number(sel.value || 0) : 0;
        if (!tid) return showAlert("Pick a target placeholder to merge into.", "danger");
        if (!window.confirm("Merge this placeholder's aliases, stats, and queued round tags into the selected target?")) return;
        const res = await api("POST", "/sync/v1/admin/dummy-players/merge", { from_id: fid, into_id: tid });
        if (!res.ok) return showAlert((res.data && res.data.error) || "Merge failed.", "danger");
        showAlert("Merged placeholder players!", "secure");
        loadDummyPlayersAdmin();
      });
    });
    tbody.querySelectorAll("[data-dp-rename]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.dpRename;
        const nn = window.prompt("Display name:", btn.dataset.dpName || "");
        if (nn === null || !nn.trim()) return;
        const na = window.prompt("Aliases (comma-separated):", btn.dataset.dpAliases || "");
        if (na === null) return;
        const res = await api("POST", "/sync/v1/admin/dummy-players/" + encodeURIComponent(id) + "/rename", { display_name: nn.trim(), aliases: na });
        if (!res.ok) return showAlert((res.data && res.data.error) || "Update failed.", "danger");
        showAlert("Placeholder updated.", "secure");
        loadDummyPlayersAdmin();
      });
    });
    tbody.querySelectorAll("[data-dp-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!window.confirm('Delete placeholder "' + (btn.dataset.dpName || "") + '" and any queued tags for it?')) return;
        const res = await api("POST", "/sync/v1/admin/dummy-players/" + encodeURIComponent(btn.dataset.dpDel) + "/delete", {});
        if (!res.ok) return showAlert((res.data && res.data.error) || "Delete failed.", "danger");
        showAlert("Placeholder deleted.", "secure");
        loadDummyPlayersAdmin();
      });
    });
  }
  const _dpRef = el("btn-dp-refresh");
  if (_dpRef) _dpRef.addEventListener("click", loadDummyPlayersAdmin);
  const _dpForm = el("dp-create-form");
  if (_dpForm) _dpForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nm = (el("dp-new-name").value || "").trim();
    const al = (el("dp-new-aliases").value || "").trim();
    if (!nm) return;
    const res = await api("POST", "/sync/v1/admin/dummy-players", { display_name: nm, aliases: al });
    if (!res.ok) return showAlert((res.data && res.data.error) || "Could not create placeholder.", "danger");
    el("dp-new-name").value = "";
    el("dp-new-aliases").value = "";
    showAlert("Placeholder created (or matched existing)!", "secure");
    loadDummyPlayersAdmin();
  });

  // --- FULL SOCIAL ADMIN CONSOLE ---
  let _socTagFilter = "all";
  function _socShortDate(iso) {
    return iso ? String(iso).slice(0, 16).replace("T", " ") : "Never";
  }
  // --- Course changes (moved tees/pins: keep or revert) ---
  let _ccFilter = "open";
  function _ccWhat(c) {
    const ft = Number(c.feet || 0);
    const item = c.kind === "tee" ? (c.item_key ? "Tee " + c.item_key : "Tee") : "Pin " + c.item_key;
    return c.action === "moved" ? item + " moved " + ft + " ft" : item + " added";
  }
  async function loadCourseChanges() {
    const tb = el("soc-cc-tbody");
    if (!tb || !state.token) return;
    const r = await api("GET", "/sync/v1/admin/course-changes?status=" + encodeURIComponent(_ccFilter));
    if (!r.ok) {
      tb.innerHTML = '<tr><td colspan="7" class="muted">' + esc((r.data && r.data.error) || "Could not load course changes.") + "</td></tr>";
      return;
    }
    const rows = Array.isArray(r.data.changes) ? r.data.changes : [];
    const open = Number(r.data.open_count || 0);
    const badge = el("soc-cc-badge");
    if (badge) { badge.textContent = String(open); badge.classList.toggle("hidden", open <= 0); }
    document.querySelectorAll("[data-soc-cc]").forEach((b) => {
      const act = b.dataset.socCc === _ccFilter;
      b.classList.toggle("btn-primary", act);
      b.classList.toggle("btn-ghost", !act);
    });
    tb.innerHTML = rows.length ? rows.map((c) => {
      const isOpen = c.status === "open";
      const stCls = isOpen ? "badge-amber" : ((c.status === "reverted" || c.status === "undone") ? "badge-neutral" : "badge-green");
      const stTxt = c.status === "auto" ? "added" : c.status;
      return "<tr><td>" + esc(_socShortDate(c.created_at)) + "</td><td>" + esc(c.course_name) + ' <span class="muted small">' + esc(c.layout) + "</span></td><td>" + esc(c.hole) +
        "</td><td>" + esc(_ccWhat(c)) + "</td><td>@" + esc(c.by_name || "?") + '</td><td><span class="badge ' + stCls + '">' + esc(stTxt) + "</span></td><td>" +
        ((isOpen || c.status === "auto" || c.status === "kept")
          ? '<button type="button" class="btn btn-danger btn-xs" data-cc-act="revert" data-cc-id="' + Number(c.id) + '">Revert</button> '
          : "") +
        (isOpen ? '<button type="button" class="btn btn-ghost btn-xs" data-cc-act="keep" data-cc-id="' + Number(c.id) + '">Keep</button>' : "") +
        "</td></tr>";
    }).join("") : '<tr><td colspan="7" class="muted">' + (_ccFilter === "open" ? "Nothing to review. Moved tees and pins will show up here." : "No changes in this view yet.") + "</td></tr>";
    tb.querySelectorAll("[data-cc-act]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const act = btn.dataset.ccAct;
        if (act === "revert" && !window.confirm("Put the previous position back on the shared course?")) return;
        const res = await api("POST", "/sync/v1/admin/course-changes/" + encodeURIComponent(btn.dataset.ccId) + "/" + act, {});
        if (!res.ok) return showAlert((res.data && res.data.error) || "Could not update.", "danger");
        showAlert(act === "revert" ? "Reverted. Members get the old position on their next sync." : "Kept.", "secure");
        loadCourseChanges();
      });
    });
  }
  document.querySelectorAll("[data-soc-cc]").forEach((b) => {
    b.addEventListener("click", () => { _ccFilter = b.dataset.socCc; loadCourseChanges(); });
  });
  const _ccKeepAll = el("btn-soc-cc-keepall");
  if (_ccKeepAll) _ccKeepAll.addEventListener("click", async () => {
    const res = await api("POST", "/sync/v1/admin/course-changes/keep-all", {});
    if (!res.ok) return showAlert((res.data && res.data.error) || "Could not update.", "danger");
    showAlert("Kept " + ((res.data && res.data.kept) || 0) + " move(s).", "secure");
    loadCourseChanges();
  });

  async function loadSocialAdmin() {
    const utb = el("soc-users-tbody");
    const ttb = el("soc-tags-tbody");
    if (!utb || !ttb || !state.token) return;
    utb.innerHTML = '<tr><td colspan="6" class="muted">Loading social accounts…</td></tr>';
    ttb.innerHTML = '<tr><td colspan="5" class="muted">Loading shared rounds…</td></tr>';
    const r = await api("GET", "/sync/v1/admin/social?tag_status=" + encodeURIComponent(_socTagFilter));
    if (!r.ok) {
      const em = esc((r.data && r.data.error) || "Failed to load Social Admin.");
      utb.innerHTML = '<tr><td colspan="6" class="muted">' + em + "</td></tr>";
      ttb.innerHTML = '<tr><td colspan="5" class="muted">' + em + "</td></tr>";
      return;
    }
    const st = r.data.stats || {};
    const cfg = r.data.settings || {};
    const users = Array.isArray(r.data.users) ? r.data.users : [];
    const tags = Array.isArray(r.data.round_tags) ? r.data.round_tags : [];
    if (el("soc-kpi-users")) el("soc-kpi-users").textContent = String(st.total_users || 0);
    if (el("soc-kpi-public")) el("soc-kpi-public").textContent = String(st.public_users || 0);
    if (el("soc-kpi-data")) el("soc-kpi-data").textContent = String(st.with_data_users || 0);
    if (el("soc-kpi-empty")) el("soc-kpi-empty").textContent = String(st.empty_users || 0);
    if (el("soc-kpi-pending")) el("soc-kpi-pending").textContent = String(st.pending_tags || 0);
    if (el("soc-kpi-unsynced")) el("soc-kpi-unsynced").textContent = String(st.unsynced_approved_tags || 0);
    if (el("soc-set-enabled")) el("soc-set-enabled").checked = Boolean(cfg.community_enabled);
    if (el("soc-set-auto-approve")) el("soc-set-auto-approve").checked = Boolean(cfg.community_auto_approve_tags);
    if (el("soc-set-auto-courses")) el("soc-set-auto-courses").checked = Boolean(cfg.auto_sync_courses);
    if (el("soc-set-move-alerts")) el("soc-set-move-alerts").checked = cfg.course_move_alerts !== false;
    loadCourseChanges();

    document.querySelectorAll("[data-soc-tf]").forEach((b) => {
      const act = b.dataset.socTf === _socTagFilter;
      b.classList.toggle("btn-primary", act);
      b.classList.toggle("btn-ghost", !act);
    });

    const flags = [
      ["is_public", "Public", false],
      ["share_disc_golf", "DG", false],
      ["share_dg_rounds", "DG Rds", false],
      ["share_running", "Runs", false],
      ["share_runs_detail", "Run Dtl", false],
      ["show_on_leaderboards", "Boards", false],
      ["allow_round_tags", "Tags", false],
      ["share_auto_publish", "Auto-Pub", false],
      ["hide_from_directory", "Hide Dir", true],
    ];
    utb.innerHTML = users.length ? users.map((u) => {
      const dataBadge = u.has_summary
        ? '<span class="badge badge-green">Has Data</span>'
        : '<span class="badge badge-amber">No Data Yet</span>';
      const pubBadge = u.is_public
        ? '<span class="badge badge-green">Public</span>'
        : '<span class="badge badge-danger">Private</span>';
      const visOpts = ["server", "friends", "private"].map((vm) => (
        '<option value="' + vm + '"' + (u.visibility_mode === vm ? " selected" : "") + ">" + vm + "</option>"
      )).join("");
      const pills = flags.map(([k, lbl, isWarn]) => {
        const on = Boolean(u[k]);
        const cls = on ? (isWarn ? "soc-chip is-warn" : "soc-chip is-on") : "soc-chip";
        return '<button type="button" class="' + cls + '" data-soc-tog-uid="' + esc(u.user_id) + '" data-soc-tog-key="' + k + '" data-soc-tog-val="' + (on ? "0" : "1") + '">' + (on ? "✓ " : "") + lbl + "</button>";
      }).join("");
      return (
        "<tr>" +
        "<td><strong>" + esc(u.avatar_emoji || "👤") + " " + esc(u.display_name || u.username) + '</strong><div class="mono small muted">@' + esc(u.username) + " • " + esc(u.role) + "</div></td>" +
        "<td>" + pubBadge + " " + dataBadge + '<div class="small muted">Rev #' + esc(u.latest_rev || 0) + " • Sync " + esc(_socShortDate(u.last_sync_at)) + "</div></td>" +
        '<td class="small"><div>DG: <strong>' + esc(u.dg_rounds_count || 0) + "</strong> rds" + (u.dg_avg_diff != null ? " (Avg " + esc(u.dg_avg_diff) + ")" : "") + "</div><div>Runs: <strong>" + esc(u.run_count || 0) + "</strong> (" + esc(u.run_miles || 0) + ' mi)</div><div class="muted">Pub: ' + esc(_socShortDate(u.profile_updated_at)) + "</div></td>" +
        '<td><select class="input input-sm soc-vis-sel" data-soc-vis-uid="' + esc(u.user_id) + '">' + visOpts + "</select></td>" +
        '<td><div class="soc-toggle-grid">' + pills + "</div></td>" +
        '<td class="right"><div class="soc-actions-cell"><button type="button" class="btn btn-ghost btn-xs" data-soc-enable-all="' + esc(u.user_id) + '">Enable Defaults</button></div></td>' +
        "</tr>"
      );
    }).join("") : '<tr><td colspan="6" class="muted">No approved sync users found.</td></tr>';

    ttb.innerHTML = tags.length ? tags.map((tg) => {
      const scs = Array.isArray(tg.scores) ? tg.scores : [];
      const stCls = tg.status === "approved" ? "badge-green" : (tg.status === "declined" ? "badge-danger" : "badge-amber");
      const stLbl = tg.status === "approved"
        ? (tg.client_synced_at ? "Approved (Synced)" : (tg.approved_by_admin ? "Admin-Confirmed (Pending Sync)" : "Approved"))
        : (tg.status === "declined" ? "Declined" : "Pending Approval");
      return (
        "<tr>" +
        "<td><strong>" + esc(tg.course_name) + '</strong><div class="small muted">' + esc(tg.date) + " • " + esc(tg.layout || "Main 18") + " • " + esc(tg.holes_count || 18) + "H (Par " + esc(tg.course_par || 54) + ")</div></td>" +
        '<td class="small"><strong>@' + esc(tg.from_username || "?") + "</strong> → <strong>@" + esc(tg.to_username || "?") + '</strong><div class="muted">Sent ' + esc(_socShortDate(tg.created_at)) + "</div></td>" +
        '<td class="center mono">' + esc(scs.length) + "</td>" +
        '<td><span class="badge ' + stCls + '">' + esc(stLbl) + "</span></td>" +
        '<td class="right"><div class="soc-actions-cell">' +
        (tg.status !== "approved" ? '<button type="button" class="btn btn-primary btn-xs" data-soc-tag-act="confirm" data-soc-tag-id="' + esc(tg.id) + '">✓ Confirm</button>' : "") +
        (tg.status === "pending" ? '<button type="button" class="btn btn-ghost btn-xs" data-soc-tag-act="decline" data-soc-tag-id="' + esc(tg.id) + '">Decline</button>' : "") +
        '<button type="button" class="btn btn-danger btn-xs" data-soc-tag-del="' + esc(tg.id) + '">Del</button>' +
        "</div></td></tr>"
      );
    }).join("") : '<tr><td colspan="5" class="muted">No shared round tags matching this filter.</td></tr>';

    utb.querySelectorAll("[data-soc-tog-uid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const uid = btn.dataset.socTogUid;
        const key = btn.dataset.socTogKey;
        const val = btn.dataset.socTogVal === "1";
        const body = {};
        body[key] = val;
        const res = await api("POST", "/sync/v1/admin/social/users/" + encodeURIComponent(uid), body);
        if (!res.ok) return showAlert((res.data && res.data.error) || "Update failed.", "danger");
        loadSocialAdmin();
      });
    });
    utb.querySelectorAll("[data-soc-vis-uid]").forEach((sel) => {
      sel.addEventListener("change", async () => {
        const res = await api("POST", "/sync/v1/admin/social/users/" + encodeURIComponent(sel.dataset.socVisUid), { visibility_mode: sel.value });
        if (!res.ok) return showAlert((res.data && res.data.error) || "Visibility update failed.", "danger");
        showAlert("Updated member visibility.", "secure");
        loadSocialAdmin();
      });
    });
    utb.querySelectorAll("[data-soc-enable-all]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await api("POST", "/sync/v1/admin/social/users/" + encodeURIComponent(btn.dataset.socEnableAll), {
          is_public: true, visibility_mode: "server", hide_from_directory: false,
          share_disc_golf: true, share_dg_rounds: true, share_running: true, share_runs_detail: true,
          show_on_leaderboards: true, allow_round_tags: true, share_auto_publish: true,
        });
        if (!res.ok) return showAlert((res.data && res.data.error) || "Reset failed.", "danger");
        showAlert("Social sharing defaults enabled for user!", "secure");
        loadSocialAdmin();
      });
    });
    ttb.querySelectorAll("[data-soc-tag-act]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const act = btn.dataset.socTagAct;
        const res = await api("POST", "/sync/v1/admin/social/round-tags/" + encodeURIComponent(btn.dataset.socTagId) + "/" + act, {});
        if (!res.ok) return showAlert((res.data && res.data.error) || "Action failed.", "danger");
        showAlert(act === "confirm" ? "Shared round confirmed! Recipient will auto-import on next sync." : "Shared round declined.", "secure");
        loadSocialAdmin();
      });
    });
    ttb.querySelectorAll("[data-soc-tag-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!window.confirm("Delete this shared round record?")) return;
        const res = await api("POST", "/sync/v1/admin/social/round-tags/" + encodeURIComponent(btn.dataset.socTagDel) + "/delete", {});
        if (!res.ok) return showAlert((res.data && res.data.error) || "Delete failed.", "danger");
        showAlert("Shared round deleted.", "secure");
        loadSocialAdmin();
      });
    });
  }
  const _socRef = el("btn-soc-refresh");
  if (_socRef) _socRef.addEventListener("click", loadSocialAdmin);
  const _socRep = el("btn-soc-repair-off");
  if (_socRep) _socRep.addEventListener("click", async () => {
    const res = await api("POST", "/sync/v1/admin/social/repair-defaults", { only_empty_or_off: true });
    if (!res.ok) return showAlert((res.data && res.data.error) || "Repair failed.", "danger");
    showAlert("Repaired " + ((res.data && res.data.updated_count) || 0) + " off/restricted social profile(s).", "secure");
    loadSocialAdmin();
  });
  const _socCall = el("btn-soc-confirm-all");
  if (_socCall) _socCall.addEventListener("click", async () => {
    if (!window.confirm("Confirm ALL pending shared rounds without waiting for recipient approval?")) return;
    const res = await api("POST", "/sync/v1/admin/social/round-tags/confirm-all", {});
    if (!res.ok) return showAlert((res.data && res.data.error) || "Bulk confirm failed.", "danger");
    showAlert("Confirmed " + ((res.data && res.data.confirmed_count) || 0) + " pending shared round(s)!", "secure");
    loadSocialAdmin();
  });
  document.querySelectorAll("[data-soc-tf]").forEach((b) => {
    b.addEventListener("click", () => {
      _socTagFilter = b.dataset.socTf || "all";
      loadSocialAdmin();
    });
  });
  const _socForm = el("soc-settings-form");
  if (_socForm) _socForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await api("POST", "/sync/v1/admin/social/settings", {
      community_enabled: Boolean(el("soc-set-enabled") && el("soc-set-enabled").checked),
      community_auto_approve_tags: Boolean(el("soc-set-auto-approve") && el("soc-set-auto-approve").checked),
      auto_sync_courses: Boolean(el("soc-set-auto-courses") && el("soc-set-auto-courses").checked),
      course_move_alerts: Boolean(el("soc-set-move-alerts") && el("soc-set-move-alerts").checked),
    });
    if (!res.ok) return showAlert((res.data && res.data.error) || "Failed to save social settings.", "danger");
    if (el("soc-settings-msg")) el("soc-settings-msg").textContent = "Saved!";
    showAlert("Social Admin settings saved.", "secure");
    loadSocialAdmin();
  });

  async function loadAdmin() {
    const _me = state.me || {};
    const _p = Array.isArray(_me.permissions) ? _me.permissions : [];
    const _full = _me.role === "admin" || Boolean(_me.is_full_admin);
    if (_full || _p.includes("manage_users") || _p.includes("manage_roles")) loadCourseChanges(); // keeps the tab badge fresh
    const _staff = _full || Boolean(_me.is_staff) || _p.length > 0;
    if (!state.token || !state.me || !_staff) return;
    if (_full || _p.includes("manage_updates")) loadUpdaterStatus(false);
    if (_full || _p.includes("manage_notifications")) loadAdminNotifications();
    if (_full || _p.includes("manage_updates")) loadAdminDependencies();
    const roleSel = el("adm-pe-role");
    if (roleSel && (_full || _p.includes("manage_roles") || _p.includes("manage_users"))) {
      api("GET", "/sync/v1/admin/roles").then((rr) => {
        if (rr && rr.ok && Array.isArray(rr.data.roles) && rr.data.roles.length) {
          const cur = roleSel.value;
          roleSel.innerHTML = rr.data.roles
            .filter((r) => _full || r.slug !== "admin")
            .map((r) => '<option value="' + esc(r.slug) + '">' + esc(r.name) + "</option>")
            .join("");
          if (cur) roleSel.value = cur;
        }
      }).catch(() => {});
    }
    const [ovRes, uRes, aRes, sRes, mbRes, ipRes, mailAdmRes, tellerAdmRes, plaidAdmRes, priceAdmRes] = await Promise.all([
      api("GET", "/sync/v1/admin/overview"),
      api("GET", "/sync/v1/admin/users"),
      api("GET", "/sync/v1/admin/audit"),
      api("GET", "/sync/v1/admin/settings"),
      api("GET", "/sync/v1/admin/mobile-access"),
      api("GET", "/sync/v1/admin/ip-bans"),
      api("GET", "/sync/v1/admin/mail-proxy"),
      api("GET", "/sync/v1/admin/teller-proxy"),
      api("GET", "/sync/v1/admin/plaid-proxy"),
      api("GET", "/sync/v1/admin/price-proxy"),
    ]);
    if (priceAdmRes && priceAdmRes.ok) {
      const pr = priceAdmRes.data || {};
      const kr = pr.kroger || {};
      const op = pr.openprices || {};
      const prBadge = el("adm-price-badge");
      if (prBadge) {
        const on = kr.enabled || op.enabled;
        prBadge.textContent = kr.enabled && op.enabled ? "KROGER + OPEN PRICES" : kr.enabled ? "KROGER ON" : op.enabled ? "OPEN PRICES ON" : (kr.wanted_on && !kr.configured ? "MISSING KEYS" : "OFF");
        prBadge.className = "badge " + (on ? "badge-green" : kr.wanted_on && !kr.configured ? "badge-amber" : "badge-neutral");
      }
      const prStatus = el("adm-price-status");
      if (prStatus) {
        const st = pr.stats || {};
        const cnt = Number(st.requests_total || 0) ? " • " + st.requests_total + " lookups relayed (" + (st.requests_ok || 0) + " ok)" : "";
        prStatus.textContent = (kr.enabled || op.enabled)
          ? "Kroger: " + (kr.enabled ? "ON (key masked)" : "off") + " • Open Prices: " + (op.enabled ? "ON" : "off") + " • " + (pr.source === "dashboard" ? "Dashboard override" : ".env default") + cnt + "."
          : "Off. Paste a free Kroger developer key below and/or tick Open Prices to let users look up prices.";
      }
      if (el("adm-price-kroger-id")) el("adm-price-kroger-id").value = kr.client_id || "";
      if (el("adm-price-kroger-secret")) {
        el("adm-price-kroger-secret").value = "";
        el("adm-price-kroger-secret").placeholder = kr.secret_set ? "•••••••• (saved — leave blank to keep)" : "Paste secret from the Kroger developer portal";
      }
      if (el("adm-price-kroger-on")) el("adm-price-kroger-on").checked = kr.wanted_on !== false;
      if (el("adm-price-op-on")) el("adm-price-op-on").checked = Boolean(op.enabled);
    }
    if (plaidAdmRes && plaidAdmRes.ok) {
      const p = plaidAdmRes.data || {};
      const pOn = Boolean(p.enabled);
      const pBadge = el("adm-plaid-badge");
      const pBtn = el("btn-adm-plaid-toggle");
      const pStatus = el("adm-plaid-status");
      const allowOwn = p.allow_user_keys !== false;
      if (pBadge) {
        if (pOn && allowOwn) {
          pBadge.textContent = "RELAY + HOST KEY ON";
          pBadge.className = "badge badge-green";
        } else if (!pOn && allowOwn) {
          pBadge.textContent = "PER-USER RELAY ON";
          pBadge.className = "badge badge-green";
        } else if (pOn && !allowOwn) {
          pBadge.textContent = "HOST KEY ONLY";
          pBadge.className = "badge badge-blue";
        } else if (p.wanted_on && !p.configured) {
          pBadge.textContent = "MISSING KEYS";
          pBadge.className = "badge badge-amber";
        } else {
          pBadge.textContent = "OFF";
          pBadge.className = "badge badge-neutral";
        }
      }
      if (pBtn) {
        pBtn.textContent = pOn ? "Disable Host Key" : "Enable Host Key";
        pBtn.className = "btn btn-sm " + (pOn ? "btn-danger" : "btn-primary");
        pBtn.dataset.nextEnabled = pOn ? "0" : "1";
      }
      if (pStatus) {
        const srcLbl = p.source === "dashboard" ? "Dashboard override" : ".env default";
        const st = p.stats || {};
        const cntTxt = Number(st.requests_total || 0) ? " • " + st.requests_total + " proxied (" + (st.requests_ok || 0) + " ok)" : "";
        pStatus.textContent = pOn
          ? "Host Key: ON (" + srcLbl + " • Env: " + p.env + " • masked) • Per-user relay: " + (allowOwn ? "ON" : "OFF") + cntTxt + "."
          : (allowOwn
            ? "Per-user relay is READY out of the box (0 host quota, zero storage)" + cntTxt + ". Optional host key below is OFF."
            : (p.reason || "Both per-user relay and host key sharing are OFF."));
      }
      if (el("adm-plaid-client-id")) el("adm-plaid-client-id").value = p.client_id || "";
      if (el("adm-plaid-secret")) {
        el("adm-plaid-secret").value = "";
        el("adm-plaid-secret").placeholder = p.secret_set ? "•••••••• (saved — leave blank to keep)" : "Paste secret from Plaid Dashboard";
      }
      if (el("adm-plaid-env")) el("adm-plaid-env").value = p.env || "production";
      if (el("adm-plaid-req-auth")) el("adm-plaid-req-auth").checked = p.require_auth !== false;
      if (el("adm-plaid-allow-user-keys")) el("adm-plaid-allow-user-keys").checked = p.allow_user_keys !== false;
      if (el("adm-plaid-share-globally")) el("adm-plaid-share-globally").checked = Boolean(p.share_host_globally);
    }
    if (tellerAdmRes && tellerAdmRes.ok) {
      const t = tellerAdmRes.data || {};
      const tOn = Boolean(t.enabled);
      const tBadge = el("adm-teller-badge");
      const tBtn = el("btn-adm-teller-toggle");
      const tStatus = el("adm-teller-status");
      if (tBadge) {
        tBadge.textContent = tOn ? "ENABLED" : (t.wanted_on && !t.configured ? "MISSING CONFIG" : "OFF");
        tBadge.className = "badge " + (tOn ? "badge-green" : (t.wanted_on && !t.configured ? "badge-amber" : "badge-neutral"));
      }
      if (tBtn) {
        tBtn.textContent = tOn ? "Disable Bank Sync" : "Enable Bank Sync";
        tBtn.className = "btn btn-sm " + (tOn ? "btn-danger" : "btn-primary");
        tBtn.dataset.nextEnabled = tOn ? "0" : "1";
      }
      if (tStatus) {
        const srcLbl = t.source === "dashboard" ? "Dashboard override" : ".env default";
        const st = t.stats || {};
        const cntTxt = Number(st.requests_total || 0) ? " • " + st.requests_total + " proxied (" + (st.requests_ok || 0) + " ok)" : "";
        tStatus.textContent = tOn
          ? "Source: " + srcLbl + " • Env: " + t.env + " • Cert & key verified on server" + cntTxt + "."
          : (t.reason || "Not enabled yet. Enter your Teller.io App ID & cert/key paths below, then click Save & Enable.");
      }
      if (el("adm-teller-app-id")) el("adm-teller-app-id").value = t.raw_app_id || "";
      if (el("adm-teller-env")) el("adm-teller-env").value = t.env || "development";
      if (el("adm-teller-cert-path")) el("adm-teller-cert-path").value = t.cert_path || "";
      if (el("adm-teller-key-path")) el("adm-teller-key-path").value = t.key_path || "";
      if (el("adm-teller-req-auth")) el("adm-teller-req-auth").checked = t.require_auth !== false;
    }
    if (mailAdmRes && mailAdmRes.ok) {
      const mOn = Boolean(mailAdmRes.data.enabled);
      const mBadge = el("adm-mail-badge");
      const mBtn = el("btn-adm-mail-toggle");
      const mStats = el("adm-mail-stats");
      if (mBadge) {
        mBadge.textContent = mOn ? "ENABLED" : "OFF";
        mBadge.className = "badge " + (mOn ? "badge-green" : "badge-neutral");
      }
      if (mBtn) {
        mBtn.textContent = mOn ? "Disable Mobile Mail" : "Allow Mobile Mail";
        mBtn.className = "btn btn-sm " + (mOn ? "btn-danger" : "btn-primary");
        mBtn.dataset.nextEnabled = mOn ? "0" : "1";
      }
      if (mStats) {
        const st = mailAdmRes.data.stats || {};
        const srcLbl = mailAdmRes.data.source === "dashboard" ? "Dashboard override" : ".env default";
        const cntTxt = Number(st.requests_total || 0) ? " • " + st.requests_total + " req (" + (st.sends_ok || 0) + " sent)" : "";
        mStats.textContent = "Source: " + srcLbl + " • SSRF-protected • TLS-only (993/143, 465/587)" + cntTxt + ".";
      }
    }
    if (mbRes.ok) {
      const blocked = Boolean(mbRes.data.mobile_blocked);
      const badge = el("adm-mobile-badge");
      const btn = el("btn-adm-mobile-toggle");
      badge.textContent = blocked ? "BLOCKED" : "ALLOWED";
      badge.className = "badge " + (blocked ? "badge-red" : "badge-green");
      btn.textContent = blocked ? "Allow Mobile Access" : "Block Mobile Access";
      btn.className = "btn btn-sm " + (blocked ? "btn-primary" : "btn-danger");
      btn.dataset.nextBlocked = blocked ? "0" : "1";
    }
    if (ipRes.ok) {
      const bans = ipRes.data.ip_bans || [];
      el("adm-ipban-count").textContent = String(bans.length);
      el("adm-ipban-tbody").innerHTML = bans.length
        ? bans.map((b) => (
            "<tr>" +
            '<td class="mono">' + esc(b.ip_address) + "</td>" +
            '<td class="muted small">' + esc(b.reason || "—") + "</td>" +
            '<td class="mono small muted">' + esc(fmtTime(b.created_at)) + "</td>" +
            '<td class="right"><button type="button" class="btn btn-ghost btn-xs" data-ipban-del="' + esc(b.id) + '">Unban IP</button></td>' +
            "</tr>"
          )).join("")
        : '<tr><td colspan="4" class="muted">No IP addresses banned.</td></tr>';
      el("adm-ipban-tbody").querySelectorAll("[data-ipban-del]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const dr = await api("DELETE", "/sync/v1/admin/ip-bans/" + encodeURIComponent(btn.dataset.ipbanDel));
          if (!dr.ok) return showAlert(dr.data.error || "Could not unban IP.", "danger");
          showAlert("IP unbanned.", "secure");
          loadAdmin();
        });
      });
    }
    if (sRes.ok && sRes.data.settings) {
      const s = sRes.data.settings;
      el("adm-quota-mb").value = String(s.default_quota_mb);
      el("adm-max-revs").value = String(s.max_revisions);
      el("adm-max-backups").value = String(s.max_backups_per_user);
      el("adm-max-upload").value = String(s.max_upload_mb);
      if (el("adm-max-users")) el("adm-max-users").value = String(s.max_users != null ? s.max_users : 10);
      if (el("adm-public-signup")) el("adm-public-signup").checked = Boolean(s.public_signup_enabled);
      if (el("adm-community-enabled")) el("adm-community-enabled").checked = Boolean(s.community_enabled);
      if (el("adm-auto-starter-courses")) el("adm-auto-starter-courses").checked = s.auto_import_starter_courses !== false;
      if (el("adm-auto-sync-courses")) el("adm-auto-sync-courses").checked = s.auto_sync_courses !== false;
    }
    if (ovRes.ok) {
      el("adm-total").textContent = String(ovRes.data.users.total || 0);
      el("adm-pending").textContent = String(ovRes.data.users.pending || 0);
      el("adm-sessions").textContent = String(ovRes.data.active_sessions || 0);
      el("adm-storage").textContent = fmtBytes(ovRes.data.total_storage_bytes || 0);
    }
    if (uRes.ok) {
      const users = uRes.data.users || [];
      const pending = users.filter((u) => u.status === "pending");
      el("adm-pending-card").classList.toggle("hidden", pending.length === 0);
      el("adm-pending-tbody").innerHTML = pending.map((u) => (
        "<tr>" +
        "<td><strong>" + esc(u.username) + "</strong></td>" +
        '<td class="mono small muted">' + esc(fmtTime(u.created_at)) + "</td>" +
        '<td class="right"><div class="actions-cell">' +
        '<button type="button" class="btn btn-primary btn-xs" data-adm-act="approve" data-adm-uid="' + esc(u.id) + '">Approve</button>' +
        '<button type="button" class="btn btn-danger btn-xs" data-adm-act="reject" data-adm-uid="' + esc(u.id) + '">Reject</button>' +
        "</div></td></tr>"
      )).join("");

      el("adm-users-tbody").innerHTML = users.map((u) => {
        const btns = [];
        if (u.status === "pending") {
          btns.push('<button type="button" class="btn btn-primary btn-xs" data-adm-act="approve" data-adm-uid="' + esc(u.id) + '">Approve</button>');
          btns.push('<button type="button" class="btn btn-danger btn-xs" data-adm-act="reject" data-adm-uid="' + esc(u.id) + '">Reject</button>');
        } else if (u.is_banned || u.status === "banned") {
          btns.push('<button type="button" class="btn btn-primary btn-xs" data-adm-act="unban" data-adm-uid="' + esc(u.id) + '">Unban</button>');
        } else if (u.status === "disabled" || u.status === "rejected") {
          btns.push('<button type="button" class="btn btn-ghost btn-xs" data-adm-act="enable" data-adm-uid="' + esc(u.id) + '">Enable</button>');
        } else if (u.status === "approved" && u.role !== "admin") {
          btns.push('<button type="button" class="btn btn-danger btn-xs" data-adm-act="disable" data-adm-uid="' + esc(u.id) + '">Disable</button>');
        }
        btns.push('<button type="button" class="btn btn-ghost btn-xs" data-adm-perms="' + esc(u.id) + '">Perms</button>');
        if (u.role !== "admin" && !(u.is_banned || u.status === "banned")) {
          btns.push('<button type="button" class="btn btn-danger btn-xs" data-adm-ban="' + esc(u.id) + '" data-adm-ban-name="' + esc(u.username) + '" data-adm-ban-ip="' + esc(u.last_ip || "") + '">Ban</button>');
        }
        btns.push('<button type="button" class="btn btn-ghost btn-xs" data-adm-act="revoke-sessions" data-adm-uid="' + esc(u.id) + '">Revoke All</button>');
        const pBadges = [];
        if (u.can_sync === 0) pBadges.push("no-sync");
        if (u.can_mobile === 0) pBadges.push("no-mobile");
        if (u.can_backup === 0) pBadges.push("no-backup");
        if (u.can_shared_plaid === 1 || u.can_shared_plaid === true) pBadges.push("shared-plaid");
        if (u.can_hunter_sync === 1 || u.can_hunter_sync === true) pBadges.push("hunter-sync");
        const metaLine = [u.last_ip ? ("IP " + u.last_ip) : "", pBadges.length ? pBadges.join(" · ") : ""].filter(Boolean).join(" • ");
        return (
          "<tr>" +
          "<td><strong>" + esc(u.username) + "</strong>" + (metaLine ? '<div class="muted small mono">' + esc(metaLine) + "</div>" : "") + "</td>" +
          '<td><span class="badge ' + (u.role === "admin" ? "badge-blue" : "badge-neutral") + '">' + esc(u.role) + "</span></td>" +
          '<td><span class="' + badgeClassForStatus(u.status) + '">' + esc(u.status) + "</span></td>" +
          '<td class="right mono">' + esc(u.active_devices) + "</td>" +
          '<td class="right mono">' + esc(u.blob_count) + " (r" + esc(u.latest_rev) + ")</td>" +
          '<td class="right mono">' + esc(fmtBytes(u.storage_bytes)) + "</td>" +
          '<td class="right"><div class="actions-cell">' + btns.join("") + "</div></td>" +
          "</tr>"
        );
      }).join("");

      el("adm-users-tbody").querySelectorAll("[data-adm-perms]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const u = users.find((x) => String(x.id) === String(btn.dataset.admPerms));
          if (!u) return;
          editingPermsUid = String(u.id);
          el("adm-pe-title").textContent = 'Permissions for "' + u.username + '"';
          el("adm-pe-role").value = u.role || "user";
          el("adm-pe-sync").checked = u.can_sync !== 0;
          el("adm-pe-mobile").checked = u.can_mobile !== 0;
          el("adm-pe-backup").checked = u.can_backup !== 0;
          if (el("adm-pe-shared-plaid")) el("adm-pe-shared-plaid").checked = u.can_shared_plaid === 1 || u.can_shared_plaid === true;
          if (el("adm-pe-hunter-sync")) el("adm-pe-hunter-sync").checked = u.can_hunter_sync === 1 || u.can_hunter_sync === true;
          el("adm-perms-editor").classList.remove("hidden");
        });
      });
      el("adm-users-tbody").querySelectorAll("[data-adm-ban]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const reason = window.prompt('Ban reason for "' + btn.dataset.admBanName + '" (optional):', "Policy violation");
          if (reason === null) return;
          const lastIp = btn.dataset.admBanIp;
          const banIp = lastIp ? window.confirm("Also ban their last IP (" + lastIp + ")?") : false;
          const r = await api("POST", "/sync/v1/admin/users/" + encodeURIComponent(btn.dataset.admBan) + "/ban", { reason, ban_ip: banIp });
          if (!r.ok) return showAlert(r.data.error || "Ban failed.", "danger");
          showAlert("User banned & sessions revoked.", "secure");
          await loadAdmin();
        });
      });

      el("panel-admin").querySelectorAll("[data-adm-act]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const uid = btn.dataset.admUid;
          const act = btn.dataset.admAct;
          if ((act === "reject" || act === "disable" || act === "revoke-sessions") && !window.confirm('Confirm "' + act + '" for account #' + uid + "?")) return;
          const r = await api("POST", "/sync/v1/admin/users/" + encodeURIComponent(uid) + "/" + encodeURIComponent(act), {});
          if (!r.ok) return showAlert(r.data.error || "Action failed.", "danger");
          showAlert('Admin action "' + act + '" succeeded.', "secure");
          await loadAccount();
          await loadAdmin();
        });
      });
    }
    if (aRes.ok) {
      const evs = aRes.data.events || [];
      const audOn = aRes.data.enabled !== false;
      if (el("adm-audit-enabled")) el("adm-audit-enabled").checked = audOn;
      if (el("adm-audit-badge")) {
        el("adm-audit-badge").textContent = audOn ? "Recording" : "Paused";
        el("adm-audit-badge").className = "badge " + (audOn ? "badge-green" : "badge-amber");
      }
      el("adm-audit-tbody").innerHTML = evs.length
        ? evs.map((ev) => (
            "<tr>" +
            '<td class="mono small muted">' + esc(fmtTime(ev.created_at)) + "</td>" +
            "<td><code>" + esc(ev.event) + "</code></td>" +
            '<td class="muted small">' + esc(ev.detail || "") + "</td>" +
            "</tr>"
          )).join("")
        : '<tr><td colspan="3" class="muted">' + (audOn ? "No events recorded yet." : "Audit logging is currently paused.") + "</td></tr>";
    }
  }

  async function loadDatabasePage() {
    if (!state.token || !state.me || state.me.role !== "admin") return;
    const uFilter = el("db-user-filter").value;
    const qs = uFilter ? "?user_id=" + encodeURIComponent(uFilter) : "";
    const res = await api("GET", "/sync/v1/admin/database" + qs);
    if (!res.ok) return showAlert(res.data.error || "Could not load database metadata.", "danger");
    const d = res.data;
    el("db-kpi-file").textContent = fmtBytes(d.db.total_db_files_bytes);
    el("db-kpi-stored").textContent = fmtBytes(d.totals.stored_bytes);
    el("db-kpi-baks").textContent = d.db.backups_dir_count + " (" + fmtBytes(d.db.backups_dir_bytes) + ")";
    el("db-kpi-free").textContent = fmtBytes(d.disk.free_bytes) + (d.disk.total_bytes ? " / " + fmtBytes(d.disk.total_bytes) : "");
    el("db-kpi-revs").textContent = String(d.totals.total_revs || 0);
    el("db-kpi-avgmax").textContent = fmtBytes(d.totals.avg_blob_bytes || 0) + " / " + fmtBytes(d.totals.max_blob_bytes || 0);
    el("db-kpi-mobile").textContent = d.totals.mobile_blocked ? "BLOCKED" : "ALLOWED";
    el("db-kpi-bans").textContent = String(d.totals.banned_users || 0) + " / " + String(d.totals.ip_bans_count || 0);

    // 14-day activity bar chart (DOM-driven — zero inline style attributes for strict CSP)
    const actDays = d.activity_14d || [];
    const maxAct = Math.max(1, ...actDays.map((x) => (x.blobs || 0) + (x.backups || 0)));
    const actHost = el("db-chart-activity");
    actHost.innerHTML = actDays.map((x) => {
      const total = (x.blobs || 0) + (x.backups || 0);
      const pct = total ? Math.max(8, Math.round((total / maxAct) * 100)) : 3;
      return '<div class="db-act-col" title="' + esc(x.date + ": " + x.blobs + " rev, " + x.backups + " backup") + '">' +
        '<div class="db-act-bar' + (total ? "" : " empty") + '" data-h="' + pct + '"></div>' +
        '<div class="db-act-lbl">' + esc(x.label.slice(3)) + "</div></div>";
    }).join("");
    actHost.querySelectorAll("[data-h]").forEach((bar) => { bar.style.height = bar.dataset.h + "%"; });

    // Storage breakdown legend & SVG donut
    const segs = [
      { label: "Snapshots", bytes: Number(d.totals.blob_bytes || 0), color: "#00c805", cls: "db-swatch-blob" },
      { label: "Cloud Backups", bytes: Number(d.totals.backup_bytes || 0), color: "#3b82f6", cls: "db-swatch-bak" },
      { label: "Attachments", bytes: Number(d.totals.attachment_bytes || 0), color: "#f5b942", cls: "db-swatch-att" },
      { label: "SQLite DB", bytes: Number(d.db.total_db_files_bytes || 0), color: "#a78bfa", cls: "db-swatch-db" },
    ];
    const sumSeg = Math.max(1, segs.reduce((s, x) => s + x.bytes, 0));
    const donutHost = el("db-chart-donut");
    donutHost.innerHTML = "";
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 120 120");
    svg.setAttribute("width", "124");
    svg.setAttribute("height", "124");
    const r = 46, circ = 2 * Math.PI * r;
    let offset = 0;
    const bgRing = document.createElementNS(ns, "circle");
    bgRing.setAttribute("cx", "60"); bgRing.setAttribute("cy", "60"); bgRing.setAttribute("r", String(r));
    bgRing.setAttribute("fill", "none"); bgRing.setAttribute("stroke", "rgba(255,255,255,0.08)"); bgRing.setAttribute("stroke-width", "14");
    svg.appendChild(bgRing);
    segs.forEach((seg) => {
      if (seg.bytes <= 0) return;
      const len = (seg.bytes / sumSeg) * circ;
      const c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", "60"); c.setAttribute("cy", "60"); c.setAttribute("r", String(r));
      c.setAttribute("fill", "none"); c.setAttribute("stroke", seg.color); c.setAttribute("stroke-width", "14");
      c.setAttribute("stroke-dasharray", len.toFixed(2) + " " + circ.toFixed(2));
      c.setAttribute("stroke-dashoffset", (-offset).toFixed(2));
      c.setAttribute("transform", "rotate(-90 60 60)");
      svg.appendChild(c);
      offset += len;
    });
    donutHost.appendChild(svg);
    const leg = document.createElement("div");
    leg.className = "db-donut-legend";
    leg.innerHTML = segs.map((s) => (
      '<div class="db-donut-row"><span class="db-swatch ' + s.cls + '"></span><span>' + esc(s.label) + ':</span><strong class="mono">' + esc(fmtBytes(s.bytes)) + "</strong></div>"
    )).join("");
    donutHost.appendChild(leg);

    // Per-user stacked storage bars
    const uList = d.users || [];
    const maxU = Math.max(1, ...uList.map((u) => Number(u.used_bytes || 0)));
    const uHost = el("db-chart-users");
    uHost.innerHTML = uList.length ? uList.map((u) => {
      const bp = ((Number(u.blob_bytes || 0) / maxU) * 100).toFixed(1);
      const kp = ((Number(u.backup_bytes || 0) / maxU) * 100).toFixed(1);
      const ap = ((Number(u.attachment_bytes || 0) / maxU) * 100).toFixed(1);
      return '<div class="db-ubar-row">' +
        '<div class="db-ubar-top"><strong>' + esc(u.username) + '</strong><span class="mono muted">' + esc(fmtBytes(u.used_bytes)) + " (" + esc(u.quota_pct) + "% of quota)</span></div>" +
        '<div class="db-ubar-track">' +
        '<span class="db-ubar-seg-blob" data-w="' + bp + '"></span>' +
        '<span class="db-ubar-seg-bak" data-w="' + kp + '"></span>' +
        '<span class="db-ubar-seg-att" data-w="' + ap + '"></span>' +
        "</div></div>";
    }).join("") : '<div class="muted small">No user storage data yet.</div>';
    uHost.querySelectorAll("[data-w]").forEach((s) => { s.style.width = s.dataset.w + "%"; });

    el("db-file-path").textContent = d.db.path;
    el("db-journal").textContent = String(d.db.journal_mode || "—").toUpperCase();
    el("db-pages").textContent = d.db.page_count + " pages × " + d.db.page_size + " B";
    el("db-free-pages").textContent = d.db.freelist_count + " pages (" + fmtBytes(d.db.reclaimable_bytes) + ")";
    el("db-breakdown").textContent = fmtBytes(d.totals.blob_bytes) + " / " + fmtBytes(d.totals.backup_bytes) + " / " + fmtBytes(d.totals.attachment_bytes);
    el("db-bak-folder").textContent = d.db.backups_dir_count + " file(s) • " + fmtBytes(d.db.backups_dir_bytes);

    el("db-lim-quota").textContent = fmtBytes(d.limits.default_quota_mb * 1048576) + " (max " + fmtBytes(d.limits.max_quota_mb_ceiling * 1048576) + ")";
    el("db-lim-revs").textContent = String(d.limits.max_revisions);
    el("db-lim-baks").textContent = String(d.limits.max_backups_per_user);
    el("db-lim-upload").textContent = fmtBytes(d.limits.max_upload_mb * 1048576);

    el("db-table-counts").innerHTML = Object.entries(d.table_counts || {}).map(([t, c]) => (
      '<span class="badge badge-neutral mono">' + esc(t) + ": " + esc(c) + "</span>"
    )).join("");

    const sel = el("db-user-filter");
    const curVal = sel.value;
    sel.innerHTML = '<option value="">All Users</option>' + (d.users || []).map((u) => (
      '<option value="' + esc(u.id) + '">' + esc(u.username) + " (" + esc(u.used_bytes ? fmtBytes(u.used_bytes) : "0 B") + ")</option>"
    )).join("");
    sel.value = curVal;

    el("db-users-tbody").innerHTML = (d.users || []).map((u) => {
      const pct = Math.min(100, Number(u.quota_pct || 0)).toFixed(1);
      const revRange = u.blob_count ? ("r" + u.oldest_rev + "–r" + u.latest_rev) : "—";
      const ks = u.has_keystore ? ('<span class="badge badge-green">epoch ' + esc(u.key_epoch) + "</span>") : '<span class="badge badge-neutral">none</span>';
      return (
        "<tr>" +
        "<td><strong>" + esc(u.username) + '</strong><div class="muted small">' + esc(u.role) + " • " + esc(u.status) + " • " + esc(u.active_sessions) + "/" + esc(u.total_sessions) + " sess</div></td>" +
        "<td>" + ks + "</td>" +
        '<td class="right mono">' + esc(u.blob_count) + " / " + esc(d.limits.max_revisions) + '<div class="muted small">' + esc(revRange) + " • " + esc(fmtBytes(u.blob_bytes)) + "</div></td>" +
        '<td class="right mono">' + esc(u.backup_count) + " / " + esc(d.limits.max_backups_per_user) + '<div class="muted small">' + esc(fmtBytes(u.backup_bytes)) + "</div></td>" +
        '<td class="right mono">' + esc(u.attachment_count) + '<div class="muted small">' + esc(fmtBytes(u.attachment_bytes)) + "</div></td>" +
        '<td class="db-quota-cell"><div class="mono small">' + esc(fmtBytes(u.used_bytes)) + " / " + esc(fmtBytes(u.quota_bytes)) + " (" + esc(u.quota_pct) + '%)</div><div class="progress db-quota-bar"><div class="progress-fill" data-pct="' + pct + '"></div></div></td>' +
        '<td class="right actions-cell"><button type="button" class="btn btn-ghost btn-xs" data-db-quota-uid="' + esc(u.id) + '" data-db-quota-cur="' + esc(u.quota_mb) + '" data-db-quota-name="' + esc(u.username) + '">Quota</button><button type="button" class="btn btn-danger btn-xs" data-db-del-uid="' + esc(u.id) + '" data-db-del-name="' + esc(u.username) + '">Delete</button></td>' +
        "</tr>"
      );
    }).join("") || '<tr><td colspan="7" class="muted">No users yet.</td></tr>';

    el("db-users-tbody").querySelectorAll("[data-pct]").forEach((bar) => {
      bar.style.width = bar.dataset.pct + "%";
    });
    el("db-users-tbody").querySelectorAll("[data-db-quota-uid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingQuotaUid = btn.dataset.dbQuotaUid;
        el("db-qe-title").textContent = 'Set Quota for "' + btn.dataset.dbQuotaName + '"';
        el("db-qe-mb").value = btn.dataset.dbQuotaCur;
        el("db-quota-editor").classList.remove("hidden");
        el("db-qe-mb").focus();
      });
    });
    el("db-users-tbody").querySelectorAll("[data-db-del-uid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        deletingUserId = btn.dataset.dbDelUid;
        deletingUserName = btn.dataset.dbDelName;
        el("db-del-title").textContent = 'Permanently Delete Account "' + deletingUserName + '"';
        el("db-del-adm-pw").value = "";
        el("db-del-uname").value = "";
        el("db-del-confirm").value = "";
        el("db-del-archives").checked = true;
        el("db-delete-user-box").classList.remove("hidden");
        el("db-del-adm-pw").focus();
      });
    });

    const archList = d.archived_vaults || [];
    const archCnt = el("db-arch-count");
    if (archCnt) archCnt.textContent = String(archList.length);
    const archTbody = el("db-archives-tbody");
    if (archTbody) {
      archTbody.innerHTML = archList.length
        ? archList.map((a) => (
            "<tr>" +
            "<td><strong>" + esc(a.username) + "</strong></td>" +
            '<td class="mono small">' + esc(a.folder_name) + (a.exists_on_disk ? "" : ' <span class="badge badge-amber">missing</span>') + "</td>" +
            '<td class="small muted">' + esc(a.reason || "forgotten_passphrase") + "</td>" +
            '<td class="right mono small">' + esc(a.blob_count) + " rev / " + esc(a.backup_count) + " bak / " + esc(a.attachment_count) + " att</td>" +
            '<td class="right mono small">' + esc(fmtBytes(a.total_bytes)) + "</td>" +
            '<td class="mono small muted">' + esc(fmtTime(a.created_at)) + "</td>" +
            '<td class="right"><button type="button" class="btn btn-danger btn-xs" data-db-arch-del="' + esc(a.id) + '" data-db-arch-name="' + esc(a.folder_name) + '">Delete</button></td>' +
            "</tr>"
          )).join("")
        : '<tr><td colspan="7" class="muted">No archived / forgotten vaults.</td></tr>';
      archTbody.querySelectorAll("[data-db-arch-del]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!window.confirm('Permanently delete archived vault "' + btn.dataset.dbArchName + '" from disk and SQLite? This cannot be undone.')) return;
          const r = await api("POST", "/sync/v1/admin/archives/" + encodeURIComponent(btn.dataset.dbArchDel) + "/delete", {});
          if (!r.ok) return showAlert(r.data.error || "Could not delete archive.", "danger");
          showAlert("Deleted archived vault from disk and database.", "secure");
          loadDatabasePage();
        });
      });
    }

    el("db-objects-tbody").innerHTML = (d.objects || []).map((o) => {
      const kindCls = o.kind === "backup" ? "badge-blue" : o.kind === "attachment" ? "badge-amber" : "badge-green";
      return (
        "<tr>" +
        '<td><span class="badge ' + kindCls + '">' + esc(o.kind) + "</span></td>" +
        "<td><strong>" + esc(o.username) + "</strong></td>" +
        '<td class="mono">' + esc(o.item_ref) + "</td>" +
        '<td class="muted small">' + esc(o.detail) + "</td>" +
        '<td class="right mono small">e' + esc(o.key_epoch) + (o.schema_version ? " / v" + esc(o.schema_version) : "") + "</td>" +
        '<td class="right mono">' + esc(fmtBytes(o.size_bytes)) + "</td>" +
        '<td class="mono small muted">' + esc(o.sha_prefix) + "…</td>" +
        '<td class="mono small muted">' + esc(fmtTime(o.created_at)) + "</td>" +
        "</tr>"
      );
    }).join("") || '<tr><td colspan="8" class="muted">No encrypted objects saved yet.</td></tr>';
    loadBackupsSection();
    renderRepoArchivesSection(d.repo_archives || null);
  }

  async function loadBackupsSection() {
    if (!state.token || !state.me || state.me.role !== "admin") return;
    const r = await api("GET", "/sync/v1/admin/backups");
    if (!r.ok) return;
    const s = r.data.settings || {};
    el("ab-enabled").checked = Boolean(s.enabled);
    el("ab-interval").value = s.interval_hours || 24;
    el("ab-keep").value = s.keep_count || 7;
    el("ab-status").textContent = s.last_backup_at
      ? ("Last: " + fmtTime(s.last_backup_at) + " • " + (s.last_backup_status || "ok") + (s.last_backup_file ? " (" + s.last_backup_file + ")" : ""))
      : "Last auto-backup: none yet";
    const files = r.data.backups || [];
    el("ab-files-tbody").innerHTML = files.length
      ? files.map((f) => {
          const cls = f.kind === "auto" ? "badge-green" : f.kind === "manual" ? "badge-blue" : "badge-amber";
          return (
            "<tr>" +
            '<td class="mono small">' + esc(f.filename) + "</td>" +
            '<td><span class="badge ' + cls + '">' + esc(f.kind) + "</span></td>" +
            '<td class="right mono">' + esc(fmtBytes(f.size_bytes)) + "</td>" +
            '<td class="mono small muted">' + esc(fmtTime(f.created_at)) + "</td>" +
            '<td class="right"><button type="button" class="btn btn-ghost btn-xs" data-ab-del="' + esc(f.filename) + '">Delete</button></td>' +
            "</tr>"
          );
        }).join("")
      : '<tr><td colspan="5" class="muted">No server backup files saved yet.</td></tr>';
    el("ab-files-tbody").querySelectorAll("[data-ab-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const fn = btn.dataset.abDel;
        if (!window.confirm("Delete backup file " + fn + "?")) return;
        const dr = await api("DELETE", "/sync/v1/admin/backups/" + encodeURIComponent(fn));
        if (!dr.ok) return showAlert(dr.data.error || "Could not delete backup.", "danger");
        showAlert("Deleted backup: " + fn, "secure");
        loadDatabasePage();
      });
    });
  }

  el("btn-ab-save").addEventListener("click", async () => {
    const r = await api("PUT", "/sync/v1/admin/backups/settings", {
      enabled: el("ab-enabled").checked,
      interval_hours: Number(el("ab-interval").value || 24),
      keep_count: Number(el("ab-keep").value || 7),
    });
    if (!r.ok) return showAlert(r.data.error || "Could not save auto-backup settings.", "danger");
    showAlert("Saved auto-backup schedule!", "secure");
    loadBackupsSection();
  });
  el("btn-ab-run").addEventListener("click", async () => {
    const r = await api("POST", "/sync/v1/admin/backups/run", {});
    if (!r.ok) return showAlert(r.data.error || "Auto-backup run failed.", "danger");
    showAlert("Created SQLite backup: " + (r.data.backup_file || "ok"), "secure");
    loadDatabasePage();
  });

  let editingQuotaUid = "";
  let editingPermsUid = "";
  el("btn-adm-mobile-toggle").addEventListener("click", async () => {
    const nextBlocked = el("btn-adm-mobile-toggle").dataset.nextBlocked === "1";
    const msg = nextBlocked ? "Block ALL mobile PWA (/m/) & mobile sync traffic immediately?" : "Re-allow mobile PWA (/m/) & mobile sync traffic?";
    if (!window.confirm(msg)) return;
    const r = await api("PUT", "/sync/v1/admin/mobile-access", { blocked: nextBlocked });
    if (!r.ok) return showAlert(r.data.error || "Could not update mobile access.", "danger");
    showAlert("Mobile PWA access is now " + (r.data.mobile_blocked ? "BLOCKED." : "ALLOWED."), "secure");
    loadAdmin();
  });
  if (el("btn-adm-mail-toggle")) {
    el("btn-adm-mail-toggle").addEventListener("click", async () => {
      const nextEnabled = el("btn-adm-mail-toggle").dataset.nextEnabled === "1";
      const msg = nextEnabled
        ? "Allow signed-in Mobile PWA users to read & send email via this server's stateless TLS-only relay?\n\nCredentials pass through RAM only (never stored/logged), SSRF-protected."
        : "Disable Mobile Mail Relay immediately?";
      if (!window.confirm(msg)) return;
      const r = await api("PUT", "/sync/v1/admin/mail-proxy", { enabled: nextEnabled });
      if (!r.ok) return showAlert(r.data.error || "Could not update Mobile Mail Relay.", "danger");
      showAlert("Mobile Mail Relay is now " + (r.data.enabled ? "ENABLED." : "DISABLED."), "secure");
      loadAdmin();
    });
  }
  if (el("btn-adm-plaid-toggle")) {
    el("btn-adm-plaid-toggle").addEventListener("click", async () => {
      const nextEnabled = el("btn-adm-plaid-toggle").dataset.nextEnabled === "1";
      const payload = {
        enabled: nextEnabled,
        client_id: el("adm-plaid-client-id") ? el("adm-plaid-client-id").value.trim() : undefined,
        secret: el("adm-plaid-secret") && el("adm-plaid-secret").value.trim() ? el("adm-plaid-secret").value.trim() : undefined,
        env: el("adm-plaid-env") ? el("adm-plaid-env").value : undefined,
        require_auth: el("adm-plaid-req-auth") ? el("adm-plaid-req-auth").checked : true,
        allow_user_keys: el("adm-plaid-allow-user-keys") ? el("adm-plaid-allow-user-keys").checked : true,
        share_host_globally: el("adm-plaid-share-globally") ? el("adm-plaid-share-globally").checked : false,
      };
      const r = await api("PUT", "/sync/v1/admin/plaid-proxy", payload);
      if (!r.ok) return showAlert(r.data.error || "Could not update Plaid proxy.", "danger");
      if (nextEnabled && !r.data.enabled) showAlert(r.data.reason || "Saved, but Plaid Client ID / Secret is incomplete.", "warn");
      else showAlert("Plaid Bank Sync proxy is now " + (r.data.enabled ? "ENABLED." : "DISABLED."), "secure");
      loadAdmin();
    });
  }
  if (el("adm-price-form")) {
    el("adm-price-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        kroger_enabled: el("adm-price-kroger-on").checked,
        openprices_enabled: el("adm-price-op-on").checked,
        kroger_client_id: el("adm-price-kroger-id").value.trim(),
      };
      const secVal = el("adm-price-kroger-secret").value.trim();
      if (secVal) payload.kroger_client_secret = secVal;
      const r = await api("PUT", "/sync/v1/admin/price-proxy", payload);
      if (!r.ok) return showAlert((r.data && r.data.error) || "Could not save price lookup settings.", "danger");
      const k = r.data.kroger || {};
      if (payload.kroger_enabled && !k.configured && !(r.data.openprices || {}).enabled) showAlert("Saved, but Kroger needs both a Client ID and a Secret.", "warn");
      else showAlert("Shopping price lookups saved (no restart needed).", "secure");
      loadAdmin();
    });
  }
  if (el("adm-plaid-form")) {
    el("adm-plaid-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        enabled: true,
        client_id: el("adm-plaid-client-id").value.trim(),
        env: el("adm-plaid-env").value,
        require_auth: el("adm-plaid-req-auth").checked,
        allow_user_keys: el("adm-plaid-allow-user-keys") ? el("adm-plaid-allow-user-keys").checked : true,
        share_host_globally: el("adm-plaid-share-globally") ? el("adm-plaid-share-globally").checked : false,
      };
      const secVal = el("adm-plaid-secret").value.trim();
      if (secVal) payload.secret = secVal;
      const r = await api("PUT", "/sync/v1/admin/plaid-proxy", payload);
      if (!r.ok) return showAlert(r.data.error || "Could not save Plaid settings.", "danger");
      if (r.data.enabled) showAlert("Plaid Free Tier proxy saved & ENABLED live (no restart needed)!", "secure");
      else showAlert(r.data.reason || "Saved, but Client ID or Secret is missing.", "warn");
      loadAdmin();
    });
  }
  if (el("btn-adm-teller-toggle")) {
    el("btn-adm-teller-toggle").addEventListener("click", async () => {
      const nextEnabled = el("btn-adm-teller-toggle").dataset.nextEnabled === "1";
      const payload = {
        enabled: nextEnabled,
        app_id: el("adm-teller-app-id") ? el("adm-teller-app-id").value.trim() : undefined,
        env: el("adm-teller-env") ? el("adm-teller-env").value : undefined,
        cert_path: el("adm-teller-cert-path") ? el("adm-teller-cert-path").value.trim() : undefined,
        key_path: el("adm-teller-key-path") ? el("adm-teller-key-path").value.trim() : undefined,
        require_auth: el("adm-teller-req-auth") ? el("adm-teller-req-auth").checked : true,
      };
      const r = await api("PUT", "/sync/v1/admin/teller-proxy", payload);
      if (!r.ok) return showAlert(r.data.error || "Could not update Bank Sync proxy.", "danger");
      if (nextEnabled && !r.data.enabled) {
        showAlert(r.data.reason || "Saved, but Teller cert/key/App ID is still incomplete.", "warn");
      } else {
        showAlert("Bank Sync (Teller.io proxy) is now " + (r.data.enabled ? "ENABLED." : "DISABLED."), "secure");
      }
      loadAdmin();
    });
  }
  if (el("adm-teller-form")) {
    el("adm-teller-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        enabled: true,
        app_id: el("adm-teller-app-id").value.trim(),
        env: el("adm-teller-env").value,
        cert_path: el("adm-teller-cert-path").value.trim(),
        key_path: el("adm-teller-key-path").value.trim(),
        require_auth: el("adm-teller-req-auth").checked,
      };
      const r = await api("PUT", "/sync/v1/admin/teller-proxy", payload);
      if (!r.ok) return showAlert(r.data.error || "Could not save Teller settings.", "danger");
      if (r.data.enabled) showAlert("Teller.io proxy saved & ENABLED live (no restart needed)!", "secure");
      else showAlert(r.data.reason || "Saved, but Teller files/ID are incomplete.", "warn");
      loadAdmin();
    });
  }
  el("btn-adm-pe-cancel").addEventListener("click", () => {
    editingPermsUid = "";
    el("adm-perms-editor").classList.add("hidden");
  });
  el("btn-adm-pe-save").addEventListener("click", async () => {
    if (!editingPermsUid) return;
    const r = await api("PUT", "/sync/v1/admin/users/" + encodeURIComponent(editingPermsUid) + "/permissions", {
      role: el("adm-pe-role").value,
      can_sync: el("adm-pe-sync").checked,
      can_mobile: el("adm-pe-mobile").checked,
      can_backup: el("adm-pe-backup").checked,
      can_shared_plaid: el("adm-pe-shared-plaid") ? el("adm-pe-shared-plaid").checked : false,
      can_hunter_sync: el("adm-pe-hunter-sync") ? el("adm-pe-hunter-sync").checked : false,
    });
    if (!r.ok) return showAlert(r.data.error || "Could not update permissions.", "danger");
    showAlert("Updated user permissions!", "secure");
    editingPermsUid = "";
    el("adm-perms-editor").classList.add("hidden");
    loadAdmin();
  });
  el("adm-ipban-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const ip = el("adm-ipban-ip").value.trim();
    const reason = el("adm-ipban-reason").value.trim();
    const r = await api("POST", "/sync/v1/admin/ip-bans", { ip_address: ip, reason });
    if (!r.ok) return showAlert(r.data.error || "Could not ban IP.", "danger");
    el("adm-ipban-ip").value = "";
    el("adm-ipban-reason").value = "";
    showAlert("Banned IP " + ip, "secure");
    loadAdmin();
  });
  document.querySelectorAll("[data-db-qe-preset]").forEach((btn) => {
    btn.addEventListener("click", () => { el("db-qe-mb").value = btn.dataset.dbQePreset; });
  });
  el("btn-db-qe-cancel").addEventListener("click", () => {
    editingQuotaUid = "";
    el("db-quota-editor").classList.add("hidden");
  });
  let deletingUserId = "";
  let deletingUserName = "";
  const _delCancel = el("btn-db-del-cancel");
  if (_delCancel) _delCancel.addEventListener("click", () => {
    deletingUserId = "";
    deletingUserName = "";
    el("db-delete-user-box").classList.add("hidden");
  });
  const _delForm = el("db-del-user-form");
  if (_delForm) _delForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!deletingUserId) return;
    const r = await api("POST", "/sync/v1/admin/users/" + encodeURIComponent(deletingUserId) + "/delete", {
      admin_password: el("db-del-adm-pw").value,
      confirm_username: el("db-del-uname").value.trim(),
      confirm_text: el("db-del-confirm").value.trim(),
      include_archives: el("db-del-archives").checked,
    });
    if (!r.ok) return showAlert(r.data.error || "Deletion rejected.", "danger");
    showAlert("Permanently deleted '" + r.data.deleted_username + "' — verified 0 rows remaining (blobs=" + r.data.wiped.blobs + ", baks=" + r.data.wiped.backups + ", archives=" + r.data.wiped.archives + ").", "secure");
    deletingUserId = "";
    deletingUserName = "";
    el("db-delete-user-box").classList.add("hidden");
    loadDatabasePage();
  });
  const _meResetForm = el("me-reset-key-form");
  if (_meResetForm) _meResetForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const confirm_text = el("me-rk-confirm").value.trim();
    const r = await api("POST", "/sync/v1/keystore/reset-archive", { confirm_text, reason: "web_account_reset" });
    if (!r.ok) return showAlert(r.data.error || "Could not reset key.", "danger");
    el("me-rk-confirm").value = "";
    showAlert("Archived " + r.data.archived_blobs + " rev(s) into forgotten_vaults/" + r.data.archive_folder + ". Open the app or Desktop to create your new encryption passphrase.", "warn");
    loadAccount();
  });
  const _meDelForm = el("me-delete-form");
  if (_meDelForm) _meDelForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const r = await api("POST", "/sync/v1/me/delete", {
      password: el("me-del-pw").value,
      confirm_username: el("me-del-user").value.trim(),
      confirm_text: el("me-del-confirm").value.trim(),
      include_archives: el("me-del-archives").checked,
    });
    if (!r.ok) return showAlert(r.data.error || "Account deletion rejected.", "danger");
    state.token = "";
    state.me = null;
    clearLocalToken();
    _meDelForm.reset();
    showAlert("Account '" + r.data.deleted_username + "' permanently deleted. Verified 0 rows remaining on server.", "secure");
    loadAccount();
  });
  el("btn-db-qe-save").addEventListener("click", async () => {
    if (!editingQuotaUid) return;
    const mb = Number(el("db-qe-mb").value);
    if (!Number.isFinite(mb) || mb < 50 || mb > 102400) return showAlert("Enter a quota between 50 and 102400 MB (100 GB).", "warn");
    const r = await api("PUT", "/sync/v1/admin/users/" + encodeURIComponent(editingQuotaUid) + "/quota", { quota_mb: Math.round(mb) });
    if (!r.ok) return showAlert(r.data.error || "Could not update user quota.", "danger");
    showAlert("Updated quota to " + fmtBytes(r.data.quota_bytes) + ".", "secure");
    editingQuotaUid = "";
    el("db-quota-editor").classList.add("hidden");
    loadDatabasePage();
  });

  // Bind UI controls
  function renderRepoArchivesSection(ra) {
    const tbody = el("ra-files-tbody");
    if (!tbody) return;
    if (!ra) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">Repo archiving disabled or unavailable.</td></tr>';
      return;
    }
    const en = el("ra-enabled");
    const ad = el("ra-auto-daily");
    const tgt = el("ra-target");
    const kp = el("ra-keep");
    const kpAll = el("ra-keep-all");
    const maxMb = el("ra-max-mb");
    const stEl = el("ra-status");
    if (en) en.checked = Boolean(ra.enabled);
    if (ad) ad.checked = ra.auto_daily !== false;
    if (tgt && ra.target) tgt.value = ra.target;
    if (kp && ra.keep != null) kp.value = String(ra.keep);
    if (kpAll) kpAll.checked = Boolean(ra.keep_all);
    if (kp && kpAll) kp.disabled = Boolean(kpAll.checked);
    if (maxMb && ra.max_mb != null) maxMb.value = String(ra.max_mb);
    if (stEl) {
      const gTxt = ra.git_available === false ? " • git CLI missing" : "";
      const capTxt = Number(ra.max_mb || 0) > 0 ? " • Limit " + ra.max_mb + " MB" : (ra.keep_all ? " • Keep all (unlimited)" : "");
      const mirTxt = Number(ra.mirrors_bytes || 0) > 0 ? " (+" + fmtBytes(ra.mirrors_bytes) + " mirror)" : "";
      stEl.textContent = "Archives: " + (ra.count || 0) + " • " + fmtBytes(ra.total_bytes || 0) + mirTxt + capTxt + gTxt;
    }
    const files = ra.files || [];
    tbody.innerHTML = files.length
      ? files.map((f) => (
          "<tr>" +
          '<td class="mono small">' + esc(f.filename) + "</td>" +
          "<td><strong>" + esc(f.repo_label || f.repo_key) + "</strong></td>" +
          '<td class="right mono small">' + esc(fmtBytes(f.size_bytes)) + "</td>" +
          '<td class="mono small muted">' + esc(fmtTime(f.created_at)) + "</td>" +
          '<td class="right actions-cell">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-ra-verify="' + esc(f.filename) + '">Verify</button> ' +
          '<button type="button" class="btn btn-ghost btn-xs" data-ra-dl="' + esc(f.filename) + '">Download</button> ' +
          '<button type="button" class="btn btn-danger btn-xs" data-ra-del="' + esc(f.filename) + '">Delete</button>' +
          "</td></tr>"
        )).join("")
      : '<tr><td colspan="5" class="muted">No repository bundles archived yet.</td></tr>';
    tbody.querySelectorAll("[data-ra-verify]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const fn = btn.dataset.raVerify;
        const r = await api("POST", "/sync/v1/admin/repo-archives/verify", { filename: fn });
        if (!r.ok) return showAlert((r.data && r.data.error) || "Bundle verify failed.", "danger");
        showAlert("Verified " + fn + " ✓", "secure");
      });
    });
    tbody.querySelectorAll("[data-ra-dl]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const fn = btn.dataset.raDl;
        const hdrs = state.token ? { Authorization: "Bearer " + state.token } : {};
        const resp = await fetch("/sync/v1/admin/repo-archives/" + encodeURIComponent(fn) + "/download", { headers: hdrs });
        if (!resp.ok) return showAlert("Could not download archive.", "danger");
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fn;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      });
    });
    tbody.querySelectorAll("[data-ra-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const fn = btn.dataset.raDel;
        if (!window.confirm('Delete repo archive "' + fn + '"?')) return;
        const r = await api("DELETE", "/sync/v1/admin/repo-archives/" + encodeURIComponent(fn));
        if (!r.ok) return showAlert((r.data && r.data.error) || "Delete failed.", "danger");
        showAlert("Deleted " + fn, "secure");
        loadDatabasePage();
      });
    });
  }

  const raKeepAllEl = el("ra-keep-all");
  if (raKeepAllEl) {
    raKeepAllEl.addEventListener("change", () => {
      const kp = el("ra-keep");
      if (kp) kp.disabled = Boolean(raKeepAllEl.checked);
    });
  }
  const raSaveBtn = el("btn-ra-save");
  if (raSaveBtn) {
    raSaveBtn.addEventListener("click", async () => {
      raSaveBtn.disabled = true;
      try {
        const r = await api("POST", "/sync/v1/admin/repo-archives/settings", {
          enabled: Boolean(el("ra-enabled") && el("ra-enabled").checked),
          auto_daily: Boolean(el("ra-auto-daily") ? el("ra-auto-daily").checked : true),
          target: (el("ra-target") && el("ra-target").value) || "both",
          keep: Number((el("ra-keep") && el("ra-keep").value) || 5),
          keep_all: Boolean(el("ra-keep-all") && el("ra-keep-all").checked),
          max_mb: Number((el("ra-max-mb") && el("ra-max-mb").value) || 0),
        });
        if (!r.ok) return showAlert((r.data && r.data.error) || "Could not save repo archive settings.", "danger");
        renderRepoArchivesSection(r.data);
        showAlert("Saved repo archive settings ✓", "secure");
        loadDatabasePage();
      } finally {
        raSaveBtn.disabled = false;
      }
    });
  }
  const raRunBtn = el("btn-ra-run");
  if (raRunBtn) {
    raRunBtn.addEventListener("click", async () => {
      raRunBtn.disabled = true;
      const orig = raRunBtn.textContent;
      raRunBtn.textContent = "Archiving…";
      try {
        const r = await api("POST", "/sync/v1/admin/repo-archives/run", {
          target: (el("ra-target") && el("ra-target").value) || "both",
          keep: Number((el("ra-keep") && el("ra-keep").value) || 5),
          keep_all: Boolean(el("ra-keep-all") && el("ra-keep-all").checked),
          max_mb: Number((el("ra-max-mb") && el("ra-max-mb").value) || 0),
        });
        if (!r.ok && !(r.data && r.data.results && r.data.results.length)) {
          showAlert((r.data && r.data.error) || "Repo archive failed.", "danger");
        } else {
          const okCnt = ((r.data && r.data.results) || []).length;
          const errs = (r.data && r.data.errors) || [];
          const errMsg = errs.length ? " — " + errs.map((e) => e.repo_key + ": " + e.error).join("; ") : "";
          showAlert("Archived " + okCnt + " repo(s)" + (errs.length ? " (" + errs.length + " error" + errMsg + ")" : " ✓"), errs.length ? "warn" : "secure");
        }
        loadDatabasePage();
      } finally {
        raRunBtn.disabled = false;
        raRunBtn.textContent = orig;
      }
    });
  }

  el("btn-db-refresh").addEventListener("click", () => loadDatabasePage());
  el("db-user-filter").addEventListener("change", () => loadDatabasePage());
  el("btn-db-check").addEventListener("click", async () => {
    const r = await api("POST", "/sync/v1/admin/database/check", {});
    if (!r.ok) return showAlert(r.data.error || "Integrity check failed.", "danger");
    showAlert("SQLite integrity check: " + (r.data.messages || []).join(", "), r.data.ok ? "secure" : "danger");
  });
  el("btn-db-backup").addEventListener("click", async () => {
    const r = await api("POST", "/sync/v1/admin/database/backup", {});
    if (!r.ok) return showAlert(r.data.error || "Backup failed.", "danger");
    showAlert("Saved consistent SQLite backup: " + (r.data.backup_file || "ok"), "secure");
    loadDatabasePage();
  });
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  el("btn-mode-login").addEventListener("click", () => setAuthMode("login"));
  el("btn-mode-register").addEventListener("click", () => setAuthMode("register"));
  el("btn-refresh-me").addEventListener("click", () => { loadHealth(); loadAccount(); });
  el("btn-adm-refresh").addEventListener("click", () => loadAdmin());

  // Admin-only Updater bindings
  const applySrvUpdMode = (mode) => {
    const adv = mode === "advanced";
    try { localStorage.setItem("ll_srv_upd_mode", adv ? "advanced" : "simple"); } catch {}
    const bS = el("btn-upd-mode-simple");
    const bA = el("btn-upd-mode-adv");
    const sBar = el("upd-simple-bar");
    const aWrap = el("upd-advanced-wrap");
    if (bS) bS.classList.toggle("active", !adv);
    if (bA) bA.classList.toggle("active", adv);
    if (sBar) sBar.classList.toggle("hidden", adv);
    if (aWrap) aWrap.classList.toggle("hidden", !adv);
  };
  const savedSrvMode = (() => { try { return localStorage.getItem("ll_srv_upd_mode") || "simple"; } catch { return "simple"; } })();
  applySrvUpdMode(savedSrvMode);
  const btnModeS = el("btn-upd-mode-simple");
  const btnModeA = el("btn-upd-mode-adv");
  const btnSimpleAdv = el("btn-upd-simple-adv");
  const btnSimpleApply = el("btn-upd-simple-apply");
  if (btnModeS) btnModeS.addEventListener("click", () => applySrvUpdMode("simple"));
  if (btnModeA) btnModeA.addEventListener("click", () => applySrvUpdMode("advanced"));
  if (btnSimpleAdv) btnSimpleAdv.addEventListener("click", () => applySrvUpdMode("advanced"));
  if (btnSimpleApply) btnSimpleApply.addEventListener("click", () => {
    if (latestUpdaterStatus && latestUpdaterStatus.is_git_repo) {
      el("btn-upd-git-pull").click();
    } else {
      el("btn-upd-cloud").click();
    }
  });
  const updBranchSel = el("upd-branch-sel");
  if (updBranchSel) {
    updBranchSel.addEventListener("change", () => {
      try { localStorage.setItem("ll_srv_upd_branch", updBranchSel.value); } catch {}
      loadUpdaterStatus(true);
    });
  }
  el("btn-upd-check").addEventListener("click", async () => {
    const br = getSelectedUpdBranch();
    showAlert("Checking GitHub (" + br + ") for server updates...", "info");
    await loadUpdaterStatus(true);
    if (latestUpdaterStatus && latestUpdaterStatus.fetch_error) {
      showAlert("Fetch warning: " + latestUpdaterStatus.fetch_error, "danger");
    } else {
      showAlert("Update check complete (" + br + ").", "secure");
    }
  });
  el("btn-upd-restart").addEventListener("click", () => triggerServerRestart());
  const _triggerForceMobile = async (btn) => {
    if (!confirm("Force restart all connected mobile clients?\n\nThis clears ONLY the cached app shell and reloads mobile devices safely. Encrypted data, unsynced edits, and sign-in sessions are NEVER overwritten or erased.")) return;
    btn.disabled = true;
    try {
      const res = await api("POST", "/sync/v1/admin/updates/force-reload-mobile", {});
      showAlert((res && res.message) || "Safe mobile client refresh queued!", "secure");
    } catch (err) {
      showAlert((err && err.message) || "Could not send mobile refresh signal.", "error");
    } finally {
      btn.disabled = false;
    }
  };
  const _fmBtn = el("btn-upd-force-mobile");
  if (_fmBtn) _fmBtn.addEventListener("click", () => _triggerForceMobile(_fmBtn));
  const _admFmBtn = el("btn-adm-force-mobile");
  if (_admFmBtn) _admFmBtn.addEventListener("click", () => _triggerForceMobile(_admFmBtn));
  const _rpNow = el("btn-srv-rp-now");
  if (_rpNow) _rpNow.addEventListener("click", () => triggerServerRestart(true));
  const _rpWait = el("btn-srv-rp-wait");
  if (_rpWait) _rpWait.addEventListener("click", () => {
    const mins = Math.max(1, Math.min(1440, Number((el("inp-srv-rp-mins") && el("inp-srv-rp-mins").value) || 15)));
    const popup = el("srv-upd-restart-popup");
    if (popup) popup.classList.add("hidden");
    showAlert("Will remind you to restart in " + mins + " minute(s).", "info");
    if (_srvRpSnoozeTimer) clearTimeout(_srvRpSnoozeTimer);
    _srvRpSnoozeTimer = setTimeout(() => loadUpdaterStatus(false), mins * 60 * 1000);
  });
  const _rpNever = el("btn-srv-rp-never");
  if (_rpNever) _rpNever.addEventListener("click", async () => {
    localStorage.setItem("ll_srv_rp_dismissed", "1");
    const popup = el("srv-upd-restart-popup");
    if (popup) popup.classList.add("hidden");
    try { await api("POST", "/sync/v1/admin/settings", { update_restart_prompt_dismissed: true }); } catch {}
    showAlert("Restart popup disabled (re-enable in Auto Updater).", "info");
  });
  const _rpClose = el("btn-srv-rp-close");
  if (_rpClose) _rpClose.addEventListener("click", () => {
    const popup = el("srv-upd-restart-popup");
    if (popup) popup.classList.add("hidden");
  });
  const _rpReset = el("btn-srv-reset-rp");
  if (_rpReset) _rpReset.addEventListener("click", async () => {
    localStorage.removeItem("ll_srv_rp_dismissed");
    try { await api("POST", "/sync/v1/admin/settings", { update_restart_prompt_dismissed: false }); } catch {}
    _rpReset.classList.add("hidden");
    showAlert("Restart popup re-enabled.", "secure");
  });
  const _arChk = el("chk-dev-auto-restart");
  if (_arChk) _arChk.addEventListener("change", async () => {
    const r = await api("POST", "/sync/v1/admin/settings", { dev_auto_restart_after_update: _arChk.checked });
    if (r.ok) showAlert("Experimental auto-restart " + (_arChk.checked ? "ENABLED" : "disabled") + ".", "info");
    else showAlert((r.data && r.data.error) || "Could not save setting.", "danger");
  });
  el("btn-upd-git-pull").addEventListener("click", async () => {
    const isDirty = Boolean(latestUpdaterStatus && latestUpdaterStatus.dirty);
    const isSwitch = Boolean(latestUpdaterStatus && latestUpdaterStatus.is_branch_switch);
    const br = getSelectedUpdBranch();
    const warn = (br === "ALPHA" || br === "Beta") ? "\n\nNote: " + br + " is a pre-release testing channel." : "";
    const verb = isSwitch ? "Switch & update server code to GitHub (" + br + ")?" : "Pull latest server code from GitHub (" + br + ")?";
    if (!window.confirm(`${verb}${warn}\n\nA SQLite backup runs first; data/ & .env stay untouched.`)) return;
    const r = await api("POST", "/sync/v1/admin/updates/git-pull", { branch: br, force_clean: isDirty || isSwitch });
    if (!r.ok) return showAlert(r.data.error || "Git update failed.", "danger");
    showAlert(r.data.message || "Updated via Git!", "secure");
    loadUpdaterStatus(false);
  });
  el("btn-upd-install-git").addEventListener("click", async () => {
    const btn = el("btn-upd-install-git");
    btn.disabled = true;
    btn.textContent = "Installing Git…";
    showAlert("Running winget install Git.Git (may take 30–90 seconds)…", "info");
    const r = await api("POST", "/sync/v1/admin/updates/install-git", {});
    btn.disabled = false;
    btn.textContent = "⬇ Auto-Install Git (Windows)";
    showAlert((r.data && (r.data.message || r.data.error)) || "Git install finished.", (r.ok && r.data && r.data.ok) ? "secure" : "warn");
    loadUpdaterStatus(false);
  });
  el("btn-upd-git-init").addEventListener("click", async () => {
    const br = getSelectedUpdBranch();
    if (!window.confirm(`Connect this folder to github.com/dylabp/Life_Ledger_Server (${br})?\n\ndata/ & .env will be auto-excluded and backed up first.`)) return;
    const r = await api("POST", "/sync/v1/admin/updates/git-init", { branch: br });
    if (!r.ok) return showAlert(r.data.error || "Git connect failed.", "danger");
    showAlert(r.data.message || "Connected to GitHub!", "secure");
    loadUpdaterStatus(false);
  });
  el("btn-upd-git-clean").addEventListener("click", async () => {
    if (!window.confirm("Reset local tracked code files to HEAD? data/ & .env are NOT touched.")) return;
    const r = await api("POST", "/sync/v1/admin/updates/git-clean", {});
    if (!r.ok) return showAlert(r.data.error || "Reset failed.", "danger");
    showAlert(r.data.message || "Code reset cleanly!", "secure");
    loadUpdaterStatus(false);
  });
  el("btn-upd-cloud").addEventListener("click", async () => {
    const br = getSelectedUpdBranch();
    const warn = (br === "ALPHA" || br === "Beta") ? "\n\nNote: " + br + " is a pre-release testing channel." : "";
    if (!window.confirm(`Download & install the latest ${br} branch directly from GitHub?${warn}\n\nWorks even without Git installed. data/ & .env stay untouched.`)) return;
    showAlert("Downloading latest " + br + " archive from GitHub...", "info");
    const r = await api("POST", "/sync/v1/admin/updates/cloud-sync", { branch: br });
    if (!r.ok) return showAlert(r.data.error || "Cloud update failed.", "danger");
    showAlert(r.data.message || "Updated from GitHub!", "secure");
    loadUpdaterStatus(false);
  });
  const dz = el("upd-dropzone");
  const zipIn = el("upd-zip-input");
  dz.addEventListener("click", () => zipIn.click());
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) uploadZipPackage(e.dataTransfer.files[0]);
  });
  zipIn.addEventListener("change", () => {
    if (zipIn.files && zipIn.files[0]) uploadZipPackage(zipIn.files[0]);
    zipIn.value = "";
  });

  document.querySelectorAll("[data-quota-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      el("adm-quota-mb").value = btn.dataset.quotaPreset;
    });
  });

  if (el("adm-audit-enabled")) {
    el("adm-audit-enabled").addEventListener("change", async () => {
      const en = Boolean(el("adm-audit-enabled").checked);
      const r = await api("POST", "/sync/v1/admin/audit/toggle", { enabled: en });
      if (!r.ok) {
        el("adm-audit-enabled").checked = !en;
        return showAlert(r.data.error || "Could not update audit log setting.", "danger");
      }
      showAlert(en ? "Audit logging resumed." : "Audit logging paused.", en ? "secure" : "info");
      await loadAdmin();
    });
  }
  if (el("btn-adm-audit-clear")) {
    el("btn-adm-audit-clear").addEventListener("click", async () => {
      if (!confirm("Clear all recorded audit log entries?")) return;
      const r = await api("POST", "/sync/v1/admin/audit/clear", {});
      if (!r.ok) return showAlert(r.data.error || "Could not clear audit log.", "danger");
      showAlert("Cleared " + ((r.data && r.data.deleted) || 0) + " audit log entries.", "secure");
      await loadAdmin();
    });
  }

  el("adm-settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      default_quota_mb: Number(el("adm-quota-mb").value),
      max_revisions: Number(el("adm-max-revs").value),
      max_backups_per_user: Number(el("adm-max-backups").value),
      max_upload_mb: Number(el("adm-max-upload").value),
      max_users: el("adm-max-users") ? Number(el("adm-max-users").value) : 10,
      public_signup_enabled: el("adm-public-signup") ? Boolean(el("adm-public-signup").checked) : false,
      community_enabled: el("adm-community-enabled") ? Boolean(el("adm-community-enabled").checked) : false,
      auto_import_starter_courses: el("adm-auto-starter-courses") ? Boolean(el("adm-auto-starter-courses").checked) : true,
      auto_sync_courses: el("adm-auto-sync-courses") ? Boolean(el("adm-auto-sync-courses").checked) : true,
      apply_quota_to_users: Boolean(el("adm-apply-quota").checked),
    };
    const r = await api("PUT", "/sync/v1/admin/settings", payload);
    if (!r.ok) return showAlert(r.data.error || "Could not save server limits.", "danger");
    const st = r.data.settings || {};
    showAlert(
      "Saved limits: " + st.default_quota_mb + " MB quota, " + st.max_revisions + " max revs, " + st.max_backups_per_user + " max backups" +
      (st.pruned_revisions ? " (pruned " + st.pruned_revisions + " oldest rev(s))" : "") + ".",
      "secure"
    );
    await loadHealth();
    await loadAdmin();
  });

  el("btn-copy-url").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      showAlert("Server URL copied to clipboard.", "secure");
    } catch (_) {
      showAlert("Copy the URL manually: " + window.location.origin, "info");
    }
  });

  el("btn-logout").addEventListener("click", async () => {
    const _devCleanBtn = el("btn-devices-cleanup");
  if (_devCleanBtn) _devCleanBtn.addEventListener("click", async () => {
    const r = await api("POST", "/sync/v1/devices/cleanup", {});
    if (!r.ok) return showAlert((r.data && r.data.error) || "Cleanup failed.", "danger");
    showAlert("Cleaned up " + ((r.data && r.data.revoked_duplicates) || 0) + " duplicate session(s) and " + ((r.data && r.data.pruned_revoked) || 0) + " old revoked row(s).", "secure");
    loadAccount();
  });

  if (state.token) {
      await api("POST", "/sync/v1/auth/logout", {}).catch(() => {});
    }
    state.token = "";
    state.me = null;
    clearLocalToken();
    showAlert("Signed out.", "info");
    loadAccount();
  });

  el("auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    showAlert("");
    const username = el("auth-username").value.trim();
    const password = el("auth-password").value;
    const submitBtn = el("auth-submit");
    submitBtn.disabled = true;
    try {
      if (state.authMode === "register") {
        const res = await api("POST", "/sync/v1/auth/register", { username, password });
        if (!res.ok) return showAlert(res.data.error || "Registration failed.", "danger");
        showAlert(res.data.message || "Request submitted — awaiting admin approval.", res.data.status === "approved" ? "secure" : "warn");
        if (res.data.status === "approved") setAuthMode("login");
        el("auth-password").value = "";
      } else {
        const pr = await api("GET", "/sync/v1/auth/params?username=" + encodeURIComponent(username));
        if (pr.ok && pr.data && pr.data.auth_mode === "single_password") {
          el("auth-password").value = "";
          return showAlert("This account uses Single-Password Mode (zero-knowledge E2EE). Sign in via the Desktop app or Mobile PWA (/m/) so your master password is never sent to the server.", "warn");
        }
        const keepCb = el("auth-keep-signed-in");
        const keep = Boolean(keepCb && keepCb.checked);
        let webDevId = "";
        try {
          webDevId = localStorage.getItem("ll_srv_web_device_id") || "";
          if (!webDevId) {
            webDevId = "web-" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4);
            localStorage.setItem("ll_srv_web_device_id", webDevId);
          }
        } catch (_) { webDevId = "web-console"; }
        const res = await api("POST", "/sync/v1/auth/login", {
          username,
          password,
          device_id: webDevId,
          device_name: "Web Console",
          keep_signed_in: keep,
        });
        if (res.status === 403) return showAlert(res.data.error || "Account not approved.", "warn");
        if (!res.ok) return showAlert(res.data.error || "Sign-in failed.", "danger");
        if (res.data && res.data.requires_2fa && res.data.pending_token) {
          window.__pending2fa = { token: res.data.pending_token, keep, username };
          const ms = el("auth-2fa-method");
          const methods = Array.isArray(res.data.methods) ? res.data.methods : ["totp"];
          ms.innerHTML = methods.map((m) => {
            const lbl = m === "totp" ? "Authenticator App (TOTP)" : m === "email" ? "Email OTP" : "Backup Code";
            return '<option value="' + esc(m) + '">' + esc(lbl) + "</option>";
          }).join("");
          el("btn-auth-2fa-send-email").classList.toggle("hidden", ms.value !== "email");
          el("auth-form").classList.add("hidden");
          el("auth-2fa-form").classList.remove("hidden");
          showAlert("Two-factor verification required.", "warn");
          return;
        }
        state.token = res.data.token || "";
        saveLocalToken(state.token, keep);
        el("auth-password").value = "";
        showAlert("Signed in as " + ((res.data.user && res.data.user.username) || username) + (keep ? " (kept signed in locally)." : "."), "secure");
        await loadAccount();
      }
    } finally {
      submitBtn.disabled = false;
    }
  });

  if (el("auth-2fa-method")) {
    el("auth-2fa-method").addEventListener("change", () => {
      el("btn-auth-2fa-send-email").classList.toggle("hidden", el("auth-2fa-method").value !== "email");
    });
  }
  if (el("btn-auth-2fa-send-email")) {
    el("btn-auth-2fa-send-email").addEventListener("click", async () => {
      const p = window.__pending2fa;
      if (!p) return;
      const r = await api("POST", "/sync/v1/auth/2fa/send-email-otp", { pending_token: p.token });
      showAlert(r.ok ? (r.data.message || "Code sent!") : (r.data.error || "Could not send code."), r.ok ? "secure" : "danger");
    });
  }
  if (el("btn-auth-2fa-cancel")) {
    el("btn-auth-2fa-cancel").addEventListener("click", () => {
      window.__pending2fa = null;
      el("auth-2fa-form").classList.add("hidden");
      el("auth-form").classList.remove("hidden");
    });
  }
  if (el("auth-2fa-form")) {
    el("auth-2fa-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const p = window.__pending2fa;
      if (!p) return;
      const r = await api("POST", "/sync/v1/auth/2fa/verify", {
        pending_token: p.token,
        method: el("auth-2fa-method").value,
        code: (el("auth-2fa-code").value || "").trim(),
      });
      if (!r.ok) return showAlert(r.data.error || "Invalid 2FA code.", "danger");
      window.__pending2fa = null;
      el("auth-2fa-code").value = "";
      el("auth-2fa-form").classList.add("hidden");
      el("auth-form").classList.remove("hidden");
      state.token = r.data.token || "";
      saveLocalToken(state.token, p.keep);
      el("auth-password").value = "";
      showAlert("Verified & signed in as " + ((r.data.user && r.data.user.username) || p.username) + ".", "secure");
      await loadAccount();
    });
  }

  let _clEntries = [];
  let _clFilter = "all";
  function renderChangelog() {
    const list = el("changelog-list");
    if (!list) return;
    const rows = _clFilter === "all" ? _clEntries : _clEntries.filter((e) => e.channel === _clFilter);
    if (!rows.length) {
      list.innerHTML = '<div class="muted small">No changelog entries match this filter.</div>';
      return;
    }
    list.innerHTML = rows.map((entry) => {
      const badgeCls = entry.channel === "release" ? "badge-green" : "badge-blue";
      const items = (entry.highlights || []).map((h) => {
        const clean = String(h || "").replace(/\*\*/g, "").replace(/`/g, "").trim();
        const ci = clean.indexOf(":");
        if (ci > 2 && ci <= 64 && !clean.slice(0, ci).includes("http")) {
          return "<li><strong>" + esc(clean.slice(0, ci + 1)) + "</strong>" + esc(clean.slice(ci + 1)) + "</li>";
        }
        return "<li>" + esc(clean) + "</li>";
      }).join("");
      return '<div class="cl-entry">' +
        '<div class="cl-head">' +
          '<div class="cl-title">' + esc(entry.title || ("v" + entry.version)) + '</div>' +
          '<div><span class="badge ' + badgeCls + '">' + esc(entry.channel || "release") + '</span> <span class="muted small mono">' + esc(entry.date || "") + '</span></div>' +
        '</div>' +
        '<ul class="cl-items">' + items + '</ul>' +
      '</div>';
    }).join("");
  }
  function renderServerAbout() {
    const root = el("srv-about-root");
    if (!root) return;
    const AC = window.LifeLedgerAboutCatalog;
    if (!AC) {
      root.innerHTML = '<div class="card"><div class="muted small">About catalog failed to load. Refresh the page.</div></div>';
      return;
    }
    const h = state.health || {};
    root.innerHTML = AC.renderAboutHtml({
      variant: "server",
      serverVersion: h.version || "11.10.5",
      pwaVersion: h.pwa_version || "11.10.5",
      search: state.aboutSearch || "",
    });
    const inp = el("srv-about-search");
    if (inp) {
      inp.addEventListener("input", () => {
        const pos = inp.selectionStart || inp.value.length;
        state.aboutSearch = inp.value;
        renderServerAbout();
        const next = el("srv-about-search");
        if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
      });
    }
  }

  async function loadChangelog() {
    if (!_clEntries.length) {
      const res = await api("GET", "/sync/v1/changelog");
      if (res.ok && Array.isArray(res.data.entries)) {
        _clEntries = res.data.entries;
        const vb = el("cl-ver-badge");
        if (vb && res.data.version) vb.textContent = "v" + res.data.version;
      }
    }
    renderChangelog();
  }
  document.querySelectorAll("[data-cl-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      _clFilter = btn.dataset.clFilter || "all";
      document.querySelectorAll("[data-cl-filter]").forEach((b) => {
        b.className = "btn btn-sm " + (b === btn ? "btn-primary" : "btn-ghost");
      });
      renderChangelog();
    });
  });

  const _nfForm = el("adm-notif-send-form");
  if (_nfForm) {
    _nfForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const audVal = el("adm-notif-audience").value;
      const res = await api("POST", "/sync/v1/admin/notifications", {
        title: el("adm-notif-title").value.trim(),
        message: el("adm-notif-msg").value.trim(),
        audience: audVal,
        severity: el("adm-notif-severity").value,
        expires_hours: Number(el("adm-notif-expires").value || 168),
      });
      if (!res.ok) return showAlert(res.data.error || "Could not send notification.", "danger");
      el("adm-notif-title").value = "";
      el("adm-notif-msg").value = "";
      showAlert("Notification sent to " + (audVal === "admins" ? "admins" : "all users") + "!", "secure");
      loadAdminNotifications();
    });
  }
  const _plForm = el("adm-push-limits-form");
  if (_plForm) {
    _plForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const res = await api("PUT", "/sync/v1/admin/push-limits", {
        push_scheduler_enabled: Boolean(el("pl-enabled") && el("pl-enabled").checked),
        push_max_schedules_per_user: Number((el("pl-max-sched") && el("pl-max-sched").value) || 20),
        push_max_per_user_day: Number((el("pl-max-user-day") && el("pl-max-user-day").value) || 40),
        push_max_global_day: Number((el("pl-max-global-day") && el("pl-max-global-day").value) || 500),
        push_max_payload_bytes: Number((el("pl-max-bytes") && el("pl-max-bytes").value) || 512),
      });
      if (!res.ok) return showAlert((res.data && res.data.error) || "Failed to save push limits.", "danger");
      showAlert("Push notification limits saved!", "secure");
      loadAdminNotifications();
    });
  }
  const _nfRef = el("btn-adm-notif-refresh");
  if (_nfRef) _nfRef.addEventListener("click", loadAdminNotifications);
  const _depRef = el("btn-adm-deps-refresh");
  if (_depRef) _depRef.addEventListener("click", () => { loadAdminDependencies(); loadAdminNotifications(); });
  const _depAll = el("btn-adm-deps-install-all");
  if (_depAll) {
    _depAll.addEventListener("click", async () => {
      const msgEl = el("adm-deps-msg");
      _depAll.disabled = true;
      _depAll.textContent = "Installing…";
      if (msgEl) {
        msgEl.className = "banner banner-info";
        msgEl.textContent = "Installing all missing dependencies… (may take 30–120 seconds)";
      }
      const ir = await api("POST", "/sync/v1/admin/dependencies/install", { target: "all" });
      if (msgEl) {
        msgEl.className = ir.ok ? "banner banner-secure" : "banner banner-warn";
        msgEl.textContent = (ir.data && (ir.data.message || ir.data.error)) || (ir.ok ? "Done!" : "Install finished with warnings.");
      }
      _depAll.disabled = false;
      _depAll.textContent = "⬇ Install Missing";
      await loadAdminDependencies();
      loadAdminNotifications();
      loadUpdaterStatus(false);
    });
  }
  document.querySelectorAll("[data-adm-dep-dl]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const fname = btn.dataset.admDepDl;
      try {
        const res = await fetch("/sync/v1/admin/dependencies/script/" + encodeURIComponent(fname), {
          headers: state.token ? { Authorization: "Bearer " + state.token } : {},
          cache: "no-store",
        });
        if (!res.ok) return showAlert("Could not download " + fname + ".", "danger");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fname;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {
        showAlert("Download failed for " + fname + ".", "danger");
      }
    });
  });
  document.querySelectorAll(".adm-ncfg").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const patch = {};
      patch[cb.dataset.ncfg] = cb.checked;
      const res = await api("PUT", "/sync/v1/admin/notifications/settings", patch);
      if (!res.ok) showAlert(res.data.error || "Failed to save alert setting.", "danger");
      else showAlert("Alert setting updated.", "secure");
    });
  });

  let _lastSecData = null;
  let _secTimer = null;

  async function loadSecurityPage() {
    if (!state.token || !state.me || state.me.role !== "admin") return;
    const flt = (el("sec-filter") && el("sec-filter").value) || "all";
    const q = (el("sec-search") && el("sec-search").value.trim()) || "";
    const qs = "?filter=" + encodeURIComponent(flt) + (q ? "&q=" + encodeURIComponent(q) : "");
    const res = await api("GET", "/sync/v1/admin/security" + qs);
    if (!res.ok) return showAlert(res.data.error || "Could not load security telemetry.", "danger");
    const d = res.data;
    _lastSecData = d;
    const s = d.summary || {};
    el("sec-kpi-total").textContent = String(s.total_recent || 0);
    el("sec-kpi-abn").textContent = String(s.abnormal_recent || 0);
    el("sec-kpi-logfail").textContent = String(s.failed_logins_24h || 0);
    el("sec-kpi-429").textContent = String(s.rate_limited_24h || 0);
    el("sec-kpi-blocks").textContent = String(s.active_blocks_count || 0);
    el("sec-kpi-bans").textContent = String(s.banned_ips_count || 0);
    el("sec-kpi-ips").textContent = String(s.unique_ips || 0);
    el("sec-kpi-ms").textContent = String(s.avg_ms || 0) + " ms";

    const pGrid = el("sec-posture-grid");
    pGrid.innerHTML = (d.posture || []).map((p) => (
      '<div class="sec-posture-item">' +
      '<div class="sec-posture-top"><span>' + esc(p.label) + '</span><span class="badge ' + (p.ok ? "badge-green" : "badge-amber") + '">' + (p.ok ? "OK" : "CHECK") + "</span></div>" +
      '<div class="sec-posture-detail">' + esc(p.detail) + "</div></div>"
    )).join("");

    const sc = d.status_counts || {};
    const stTotal = Math.max(1, (sc["2xx"] || 0) + (sc["3xx"] || 0) + (sc["4xx"] || 0) + (sc["429"] || 0) + (sc["5xx"] || 0));
    const barHost = el("sec-status-bar");
    barHost.innerHTML = "";
    [["2xx", "sec-st-2xx"], ["3xx", "sec-st-3xx"], ["4xx", "sec-st-4xx"], ["429", "sec-st-429"], ["5xx", "sec-st-5xx"]].forEach(([k, cls]) => {
      const n = Number(sc[k] || 0);
      if (!n) return;
      const seg = document.createElement("div");
      seg.className = cls;
      seg.style.width = Math.max(2, (n / stTotal) * 100).toFixed(1) + "%";
      seg.title = k + ": " + n;
      barHost.appendChild(seg);
    });
    el("sec-status-legend").textContent = "2xx: " + (sc["2xx"] || 0) + " • 3xx: " + (sc["3xx"] || 0) + " • 4xx: " + (sc["4xx"] || 0) + " • 429: " + (sc["429"] || 0) + " • 5xx: " + (sc["5xx"] || 0);

    const ipTbody = el("sec-ips-tbody");
    const ips = d.top_ips || [];
    ipTbody.innerHTML = ips.length
      ? ips.map((r) => (
          "<tr>" +
          '<td class="mono small">' + esc(r.ip) + "</td>" +
          '<td class="right mono">' + esc(r.requests) + "</td>" +
          '<td class="right mono">' + (r.flagged ? '<span class="badge badge-red">' + esc(r.flagged) + "</span>" : "0") + "</td>" +
          '<td class="right"><button type="button" class="btn btn-danger btn-xs" data-sec-ban-ip="' + esc(r.ip) + '">Ban IP</button></td>' +
          "</tr>"
        )).join("")
      : '<tr><td colspan="4" class="muted">No traffic logged yet.</td></tr>';
    ipTbody.querySelectorAll("[data-sec-ban-ip]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ip = btn.dataset.secBanIp;
        if (!window.confirm("Permanently ban IP " + ip + "?")) return;
        const br = await api("POST", "/sync/v1/admin/ip-bans", { ip_address: ip, reason: "Banned from Security Monitor" });
        if (!br.ok) return showAlert(br.data.error || "Ban failed.", "danger");
        showAlert("Banned IP " + ip, "secure");
        loadSecurityPage();
      });
    });

    const bBox = el("sec-blocks-box");
    const blks = d.active_blocks || [];
    bBox.innerHTML = blks.length
      ? blks.map((b) => '<div class="banner banner-warn"><strong>Temp Block (' + esc(b.scope) + '):</strong> <code>' + esc(b.key) + "</code> — " + esc(b.seconds_left) + "s left</div>").join("")
      : "";

    const prTbody = el("sec-probes-tbody");
    const probes = d.top_probes || [];
    prTbody.innerHTML = probes.length
      ? probes.map((p) => '<tr><td class="mono small">' + esc(p.path) + '</td><td class="right mono">' + esc(p.count) + "</td></tr>").join("")
      : '<tr><td colspan="2" class="muted">No abnormal paths detected!</td></tr>';

    const reqs = d.requests || [];
    el("sec-req-count").textContent = String(reqs.length);
    const rTbody = el("sec-req-tbody");
    rTbody.innerHTML = reqs.length
      ? reqs.map((r) => {
          const fCls = r.flag === "none" ? "badge-neutral" : (r.severity === "critical" || r.severity === "security") ? "badge-red" : "badge-amber";
          return "<tr>" +
            '<td class="mono small muted">' + esc(fmtTime(r.ts).slice(11)) + "</td>" +
            '<td><span class="badge ' + fCls + '">' + esc(r.flag) + "</span></td>" +
            '<td class="mono small">' + esc(r.method) + "</td>" +
            '<td class="mono small">' + esc(r.status) + "</td>" +
            '<td class="mono small">' + esc(r.ip) + "</td>" +
            '<td class="mono small">' + esc(r.path) + "</td>" +
            '<td class="right mono small muted">' + esc(r.ms) + "</td></tr>";
        }).join("")
      : '<tr><td colspan="7" class="muted">No requests match this filter.</td></tr>';

    const evs = d.events || [];
    el("sec-ev-tbody").innerHTML = evs.length
      ? evs.map((ev) => {
          const sCls = (ev.severity === "critical" || ev.severity === "security") ? "badge-red" : ev.severity === "warn" ? "badge-amber" : "badge-blue";
          return "<tr>" +
            '<td class="mono small muted">' + esc(fmtTime(ev.created_at)) + "</td>" +
            '<td><span class="badge ' + sCls + '">' + esc(ev.severity) + "</span></td>" +
            "<td><code>" + esc(ev.event_type) + "</code></td>" +
            '<td class="mono small">' + esc(ev.ip_address || "—") + "</td>" +
            '<td class="mono small">' + esc(ev.path || "—") + "</td>" +
            '<td class="mono small">' + esc(ev.status_code || "") + "</td></tr>";
        }).join("")
      : '<tr><td colspan="6" class="muted">No abnormal events recorded.</td></tr>';
  }

  const _secRef = el("btn-sec-refresh");
  if (_secRef) _secRef.addEventListener("click", loadSecurityPage);
  const _secFlt = el("sec-filter");
  if (_secFlt) _secFlt.addEventListener("change", loadSecurityPage);
  const _secSrch = el("sec-search");
  if (_secSrch) _secSrch.addEventListener("input", () => { if (state.activeTab === "security") loadSecurityPage(); });
  const _secAuto = el("sec-autorefresh");
  if (_secAuto) _secAuto.addEventListener("change", () => {
    if (_secTimer) { clearInterval(_secTimer); _secTimer = null; }
    if (_secAuto.checked) {
      _secTimer = setInterval(() => { if (state.activeTab === "security") loadSecurityPage(); }, 5000);
    }
  });
  const _secClrL = el("btn-sec-clear-logs");
  if (_secClrL) _secClrL.addEventListener("click", async () => {
    if (!window.confirm("Clear the in-memory recent request buffer?")) return;
    await api("POST", "/sync/v1/admin/security/clear-logs", { include_events: false });
    loadSecurityPage();
  });
  const _secClrE = el("btn-sec-clear-events");
  if (_secClrE) _secClrE.addEventListener("click", async () => {
    if (!window.confirm("Clear all saved abnormal security events from SQLite?")) return;
    await api("POST", "/sync/v1/admin/security/clear-logs", { include_events: true });
    loadSecurityPage();
  });
  const _secClrB = el("btn-sec-clear-blocks");
  if (_secClrB) _secClrB.addEventListener("click", async () => {
    const r = await api("POST", "/sync/v1/admin/security/clear-blocks", {});
    if (r.ok) showAlert("Cleared " + (r.data.cleared || 0) + " temporary auto-block(s).", "secure");
    loadSecurityPage();
  });
  const _secExp = el("btn-sec-export");
  if (_secExp) _secExp.addEventListener("click", () => {
    if (!_lastSecData) return showAlert("Load security data first.", "warn");
    const blob = new Blob([JSON.stringify(_lastSecData, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "lifeledger-security-report.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });

  // ---- v5.0.0: CSP-Safe Theme Customizer & 6-Step Server Setup Wizard ----
  const SRV_THEME_KEY = "ll_srv_theme_prefs_v1";
  const SRV_WIZ_DONE_KEY = "ll_srv_setup_wiz_done_v5";
  const SRV_THEME_DEFAULTS = { theme: "obsidian", mode: "dark", card: "solid", bg: "none", density: "standard", border: "default" };
  function readSrvThemePrefs() {
    try { return { ...SRV_THEME_DEFAULTS, ...(JSON.parse(localStorage.getItem(SRV_THEME_KEY) || "{}") || {}) }; }
    catch (_) { return { ...SRV_THEME_DEFAULTS }; }
  }
  function applySrvThemePrefs(p) {
    const r = document.documentElement;
    r.setAttribute("data-srv-theme", p.theme || "obsidian");
    r.setAttribute("data-srv-mode", p.mode || "dark");
    r.setAttribute("data-srv-card", p.card || "solid");
    r.setAttribute("data-srv-bg", p.bg || "none");
    r.setAttribute("data-srv-density", p.density || "standard");
    r.setAttribute("data-srv-border", p.border || "default");
  }
  function syncSrvThemeForm(p) {
    const map = [["sel-srv-theme", p.theme], ["sel-srv-mode", p.mode], ["sel-srv-card-style", p.card], ["sel-srv-bg-pattern", p.bg], ["sel-srv-density", p.density], ["sel-srv-border-style", p.border]];
    map.forEach(([id, val]) => { const node = el(id); if (node) node.value = val; });
  }
  let _srvTheme = readSrvThemePrefs();
  applySrvThemePrefs(_srvTheme);

  const _thModal = el("srv-theme-modal");
  const _thOpen = el("btn-srv-theme-open");
  const _thClose = el("btn-srv-theme-close");
  const _thDone = el("btn-srv-theme-done");
  const _thReset = el("btn-srv-theme-reset");
  if (_thOpen && _thModal) _thOpen.addEventListener("click", () => { syncSrvThemeForm(_srvTheme); _thModal.classList.remove("hidden"); });
  if (_thClose && _thModal) _thClose.addEventListener("click", () => _thModal.classList.add("hidden"));
  if (_thDone && _thModal) _thDone.addEventListener("click", () => _thModal.classList.add("hidden"));
  if (_thReset) _thReset.addEventListener("click", () => {
    _srvTheme = { ...SRV_THEME_DEFAULTS };
    try { localStorage.setItem(SRV_THEME_KEY, JSON.stringify(_srvTheme)); } catch (_) {}
    applySrvThemePrefs(_srvTheme);
    syncSrvThemeForm(_srvTheme);
  });
  [["sel-srv-theme", "theme"], ["sel-srv-mode", "mode"], ["sel-srv-card-style", "card"], ["sel-srv-bg-pattern", "bg"], ["sel-srv-density", "density"], ["sel-srv-border-style", "border"]].forEach(([id, key]) => {
    const node = el(id);
    if (!node) return;
    node.addEventListener("change", () => {
      _srvTheme[key] = node.value;
      try { localStorage.setItem(SRV_THEME_KEY, JSON.stringify(_srvTheme)); } catch (_) {}
      applySrvThemePrefs(_srvTheme);
    });
  });

  const SRV_WIZ_STEPS = [
    { label: "1. Identity", render: () => `
      <strong>Welcome to LifeLedger Sync Server v11.10.5</strong>
      <p class="muted small">Your zero-knowledge E2EE relay powers Desktop, Mobile PWA (/m/), closed-app iOS push, per-user Plaid bank sync relay, and Shortcuts webhooks.</p>
      <div class="srv-wiz-check"><span>🌐</span><span>Current Server Origin: <strong>${esc(window.location.origin)}</strong></span></div>
      <div class="srv-wiz-check"><span>📱</span><span>Bundled Mobile PWA: <strong>${esc(window.location.origin)}/m/</strong></span></div>
      <p class="muted small">Copy that origin URL into LifeLedger Desktop → Settings → Sync or open <code>/m/</code> in Safari on iPhone and tap <em>Add to Home Screen</em>.</p>
    ` },
    { label: "2. Theme", render: () => `
      <strong>Choose Your Server Console Look</strong>
      <p class="muted small">Customizations apply immediately and stay stored strictly in this browser.</p>
      <div class="srv-theme-grid">
        <label class="field"><span>Theme</span>
          <select id="srv-wiz-theme">
            <option value="obsidian">Obsidian</option>
            <option value="emerald_ledger">Emerald Ledger</option>
            <option value="tokyo_storm">Tokyo Storm</option>
            <option value="sunset_amber">Sunset Amber</option>
            <option value="nord">Nord Calm</option>
            <option value="mono_pro">Monochrome Pro</option>
          </select>
        </label>
        <label class="field"><span>Polarity</span>
          <select id="srv-wiz-mode">
            <option value="dark">☾ Dark</option>
            <option value="light">☀ Light</option>
          </select>
        </label>
      </div>
      <button type="button" class="btn btn-sm btn-ghost" id="btn-srv-wiz-more-theme">Open Full Theme Customizer →</button>
    ` },
    { label: "3. Access & Roles", render: () => `
      <strong>Accounts, Approval &amp; Custom RBAC Roles</strong>
      <ul class="srv-wiz-list">
        <li>Create your admin account first — it gets the full <strong>admin</strong> role automatically.</li>
        <li>Under <strong>Admin Console → Roles</strong>, grant friends partial permissions (Mod, Backup Manager, Viewer, or custom 12-permission roles).</li>
        <li>Control sign-up mode (Open / Approval Queue / Disabled), per-user storage quotas (up to 100 GB), and session revocation.</li>
      </ul>
    ` },
    { label: "4. Banks & Email", render: () => `
      <strong>Bank Sync (Free Plaid Relay) &amp; SMTP Email</strong>
      <ul class="srv-wiz-list">
        <li><strong>Plaid Per-User Relay:</strong> ON by default with zero server storage — each friend brings their own free Plaid key (10 free banks per key!).</li>
        <li><strong>Email / SMTP (.env):</strong> Set <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code>, and <code>SMTP_FROM</code> to enable Email OTP 2FA and password reset emails.</li>
        <li>TOTP Authenticator 2FA works even without SMTP configured.</li>
      </ul>
    ` },
    { label: "5. Push & Updates", render: () => `
      <strong>iOS Web Push, Backups &amp; Auto-Updates</strong>
      <ul class="srv-wiz-list">
        <li><strong>Closed-App iOS Push:</strong> Install optional <code>pywebpush</code> inside <strong>Admin Console → Dependencies</strong> and verify your VAPID subject (valid <code>mailto:</code> email, auto-detected from SMTP if set).</li>
        <li><strong>Automatic Backups:</strong> Configure scheduled SQLite backups and retention under <strong>Admin Console → Backups</strong>.</li>
        <li><strong>Auto-Updater:</strong> Main branch auto-updates are opt-in (OFF by default); Beta and Alpha auto-updates live strictly under Dev settings.</li>
      </ul>
    ` },
    { label: "6. Checklist", render: () => `
      <strong>Launch Security Checklist</strong>
      <div class="srv-wiz-check"><span>✅</span><span>Serve over HTTPS (e.g. Cloudflare Tunnel or Caddy) for iOS Web Push &amp; WebCrypto</span></div>
      <div class="srv-wiz-check"><span>✅</span><span>Enable 2FA (TOTP or Email OTP) on your Admin account</span></div>
      <div class="srv-wiz-check"><span>✅</span><span>Keep <code>data/</code> &amp; <code>.env</code> backed up off-server</span></div>
      <div class="srv-wiz-check"><span>✅</span><span>Save your client E2EE Recovery Key in a safe place (server can never recover it)</span></div>
      <p class="muted small">You can re-open this wizard anytime from the <strong>🧙 Setup Wizard</strong> button in the top bar.</p>
    ` },
  ];
  let _srvWizIdx = 0;
  const _wizModal = el("srv-wizard-modal");
  function renderSrvWizStep() {
    const step = SRV_WIZ_STEPS[_srvWizIdx];
    const meta = el("srv-wiz-step-meta");
    const dots = el("srv-wiz-dots");
    const body = el("srv-wiz-body");
    const prev = el("btn-srv-wiz-prev");
    const next = el("btn-srv-wiz-next");
    if (meta) meta.textContent = "Step " + (_srvWizIdx + 1) + " of " + SRV_WIZ_STEPS.length + " — " + step.label;
    if (dots) {
      dots.innerHTML = SRV_WIZ_STEPS.map((s, i) => '<button type="button" class="srv-wiz-dot' + (i === _srvWizIdx ? " active" : "") + '" data-srv-wiz-jump="' + i + '">' + esc(s.label) + "</button>").join("");
      dots.querySelectorAll("[data-srv-wiz-jump]").forEach((b) => {
        b.addEventListener("click", () => { _srvWizIdx = Number(b.getAttribute("data-srv-wiz-jump")) || 0; renderSrvWizStep(); });
      });
    }
    if (body) {
      body.innerHTML = step.render();
      const wt = el("srv-wiz-theme");
      const wm = el("srv-wiz-mode");
      if (wt) {
        wt.value = _srvTheme.theme;
        wt.addEventListener("change", () => { _srvTheme.theme = wt.value; try { localStorage.setItem(SRV_THEME_KEY, JSON.stringify(_srvTheme)); } catch (_) {} applySrvThemePrefs(_srvTheme); });
      }
      if (wm) {
        wm.value = _srvTheme.mode;
        wm.addEventListener("change", () => { _srvTheme.mode = wm.value; try { localStorage.setItem(SRV_THEME_KEY, JSON.stringify(_srvTheme)); } catch (_) {} applySrvThemePrefs(_srvTheme); });
      }
      const moreBtn = el("btn-srv-wiz-more-theme");
      if (moreBtn && _thModal) moreBtn.addEventListener("click", () => { syncSrvThemeForm(_srvTheme); _thModal.classList.remove("hidden"); });
    }
    if (prev) prev.disabled = _srvWizIdx === 0;
    if (next) next.textContent = _srvWizIdx === SRV_WIZ_STEPS.length - 1 ? "Finish ✓" : "Next ›";
  }
  const _wizOpen = el("btn-srv-wizard-open");
  const _wizClose = el("btn-srv-wiz-close");
  const _wizSkip = el("btn-srv-wiz-skip");
  const _wizPrev = el("btn-srv-wiz-prev");
  const _wizNext = el("btn-srv-wiz-next");
  if (_wizOpen && _wizModal) _wizOpen.addEventListener("click", () => { _srvWizIdx = 0; renderSrvWizStep(); _wizModal.classList.remove("hidden"); });
  const closeSrvWiz = (markDone) => {
    if (markDone) { try { localStorage.setItem(SRV_WIZ_DONE_KEY, "1"); } catch (_) {} }
    if (_wizModal) _wizModal.classList.add("hidden");
  };
  if (_wizClose) _wizClose.addEventListener("click", () => closeSrvWiz(false));
  if (_wizSkip) _wizSkip.addEventListener("click", () => closeSrvWiz(true));
  if (_wizPrev) _wizPrev.addEventListener("click", () => { if (_srvWizIdx > 0) { _srvWizIdx--; renderSrvWizStep(); } });
  if (_wizNext) _wizNext.addEventListener("click", () => {
    if (_srvWizIdx < SRV_WIZ_STEPS.length - 1) { _srvWizIdx++; renderSrvWizStep(); }
    else closeSrvWiz(true);
  });

  // ---- v5.1.0: Safe Client-Side Fresh Experience Simulator (Server Console) ----
  function enterSrvFreshSim(kind) {
    if (_srvSimMode) return;
    const authCard = el("auth-card");
    const acctCard = el("account-card");
    _srvSimStash = {
      theme: { ..._srvTheme },
      authHidden: authCard ? authCard.classList.contains("hidden") : true,
      acctHidden: acctCard ? acctCard.classList.contains("hidden") : false,
      activeTab: (document.querySelector(".tab-btn.active") && document.querySelector(".tab-btn.active").getAttribute("data-tab")) || "admin",
      wizDone: (() => { try { return localStorage.getItem(SRV_WIZ_DONE_KEY); } catch (_) { return null; } })(),
    };
    _srvSimMode = true;
    const bar = el("srv-sim-exit-bar");
    if (bar) bar.classList.remove("hidden");
    _srvTheme = { ...SRV_THEME_DEFAULTS };
    applySrvThemePrefs(_srvTheme);
    showAlert("Fresh Experience Simulator active — mutating server actions are paused. Click ✕ Exit Sim (top-right) to restore.", "warn");
    if (kind === "newuser") {
      switchTab("account");
      if (authCard) authCard.classList.remove("hidden");
      if (acctCard) acctCard.classList.add("hidden");
      const regBtn = el("btn-mode-register");
      if (regBtn) regBtn.click();
    } else if (_wizModal) {
      _srvWizIdx = 0;
      renderSrvWizStep();
      _wizModal.classList.remove("hidden");
    }
  }
  function exitSrvFreshSim() {
    if (!_srvSimMode || !_srvSimStash) return;
    const st = _srvSimStash;
    _srvSimStash = null;
    _srvSimMode = false;
    const bar = el("srv-sim-exit-bar");
    if (bar) bar.classList.add("hidden");
    _srvTheme = { ...st.theme };
    applySrvThemePrefs(_srvTheme);
    syncSrvThemeForm(_srvTheme);
    try {
      if (st.wizDone) localStorage.setItem(SRV_WIZ_DONE_KEY, st.wizDone);
      else localStorage.removeItem(SRV_WIZ_DONE_KEY);
    } catch (_) {}
    if (_wizModal) _wizModal.classList.add("hidden");
    const authCard = el("auth-card");
    const acctCard = el("account-card");
    if (authCard) authCard.classList.toggle("hidden", st.authHidden);
    if (acctCard) acctCard.classList.toggle("hidden", st.acctHidden);
    switchTab(st.activeTab || "admin");
    showAlert("Exited simulation — real server session & theme restored.", "secure");
  }
  const _simWizBtn = el("btn-srv-sim-wizard");
  const _simUserBtn = el("btn-srv-sim-newuser");
  const _simExitBtn = el("btn-srv-sim-exit");
  if (_simWizBtn) _simWizBtn.addEventListener("click", () => enterSrvFreshSim("wizard"));
  if (_simUserBtn) _simUserBtn.addEventListener("click", () => enterSrvFreshSim("newuser"));
  if (_simExitBtn) _simExitBtn.addEventListener("click", exitSrvFreshSim);

  // ---------- Personal Bug Reports (Server Console, CSP-safe) ----------
  let _srvBugFilter = "";
  let _srvBugAdv = false;
  const _srvErrBuf = [];
  window.addEventListener("error", (ev) => {
    try {
      _srvErrBuf.push(String((ev && ev.message) || "Error").slice(0, 140));
      if (_srvErrBuf.length > 10) _srvErrBuf.shift();
    } catch (_) {}
  });

  function _readBugPref(k, def) {
    try { const v = localStorage.getItem("ll_srv_bug_" + k); return v !== null ? v : def; } catch (_) { return def; }
  }
  function _saveBugPref(k, v) {
    try { localStorage.setItem("ll_srv_bug_" + k, String(v)); } catch (_) {}
  }

  let _srvBugEnabled = false;

  function applySrvBugFab() {
    const fab = el("srv-bug-fab");
    if (!fab) return;
    const on = _srvBugEnabled && _readBugPref("fab", "0") === "1";
    const pos = _readBugPref("fab_pos", "bottom-left");
    fab.classList.toggle("hidden", !on);
    fab.classList.toggle("pos-right", pos === "bottom-right");
  }

  function applySrvBugEnabledUI() {
    const badge = el("srv-bug-enabled-badge");
    if (badge) {
      badge.textContent = _srvBugEnabled ? "Enabled" : "Disabled";
      badge.classList.toggle("badge-green", _srvBugEnabled);
      badge.classList.toggle("badge-neutral", !_srvBugEnabled);
    }
    const chk = el("srv-bug-server-enabled");
    if (chk) chk.checked = _srvBugEnabled;
    const subBtn = el("srv-bug-submit");
    if (subBtn) subBtn.disabled = !_srvBugEnabled;
    const formEl = el("srv-bug-form");
    if (formEl) formEl.classList.toggle("hidden", !_srvBugEnabled);
    applySrvBugFab();
  }

  function buildSrvTelemetry(level) {
    if (level === "none") return {};
    const out = {
      source: "server",
      app_version: (el("cl-ver-badge") && el("cl-ver-badge").textContent) || "",
      tab: state.activeTab || "bugs",
      ts: new Date().toISOString(),
    };
    if (level === "standard" || level === "detailed") {
      out.screen = window.innerWidth + "x" + window.innerHeight;
      out.online = navigator.onLine;
      out.platform = (navigator.platform || "").slice(0, 40);
    }
    if (level === "detailed") {
      out.recent_errors = _srvErrBuf.slice(-10);
    }
    return out;
  }

  function renderBugReportsList(reports, counts) {
    const badge = el("srv-bug-count-badge");
    if (badge) badge.textContent = String((counts && counts.all) != null ? counts.all : reports.length);
    const box = el("srv-bug-list");
    if (!box) return;
    if (!reports.length) {
      box.innerHTML = `<div class="muted small">No bug reports match this filter.</div>`;
      return;
    }
    const isAdmin = Boolean(state.me && (state.me.role === "admin" || state.me.is_full_admin));
    box.innerHTML = reports.map((r) => {
      const telStr = r.telemetry && Object.keys(r.telemetry).length ? JSON.stringify(r.telemetry, null, 2) : "";
      const detParts = [];
      if (r.steps) detParts.push("Steps:\n" + r.steps);
      if (r.expected) detParts.push("Expected: " + r.expected);
      if (r.actual) detParts.push("Actual: " + r.actual);
      return `<div class="bug-card">
        <div class="bug-card-top">
          <strong>#${r.id} ${esc(r.title)}</strong>
          <div class="bug-badges">
            <span class="badge badge-blue">${esc(r.source)}</span>
            <span class="badge badge-neutral">${esc(r.category || "general")}</span>
            <span class="badge ${r.severity === "critical" || r.severity === "high" ? "badge-red" : "badge-neutral"}">${esc(r.severity)}</span>
            <span class="badge ${r.status === "fixed" ? "badge-green" : r.status === "open" ? "badge-amber" : "badge-neutral"}">${esc(r.status)}</span>
          </div>
        </div>
        <div class="muted small">${esc(r.username || "user")} • ${esc(String(r.created_at || "").slice(0, 16).replace("T", " "))} • telemetry: ${esc(r.telemetry_level || "minimal")}</div>
        ${detParts.length ? `<div class="bug-detail">${esc(detParts.join("\n"))}</div>` : ""}
        ${telStr ? `<details><summary class="muted small">Telemetry JSON</summary><pre class="bug-tel-pre">${esc(telStr)}</pre></details>` : ""}
        ${isAdmin ? `<div class="bug-actions-row">
          <select class="btn btn-sm" data-bug-status="${r.id}">
            ${["open", "triaged", "fixed", "closed"].map((st) => `<option value="${st}"${r.status === st ? " selected" : ""}>${st}</option>`).join("")}
          </select>
          <input type="text" placeholder="Admin notes…" value="${esc(r.admin_notes || "")}" data-bug-note="${r.id}" />
          <button type="button" class="btn btn-sm btn-primary" data-bug-save="${r.id}">Save</button>
          <button type="button" class="btn btn-sm btn-danger" data-bug-del="${r.id}">Delete</button>
        </div>` : `<div class="bug-actions-row">
          <span class="muted small">${r.admin_notes ? "Note: " + esc(r.admin_notes) : ""}</span>
          <button type="button" class="btn btn-sm btn-danger" data-bug-del="${r.id}">Delete</button>
        </div>`}
      </div>`;
    }).join("");

    box.querySelectorAll("[data-bug-save]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.bugSave;
        const stEl = box.querySelector(`[data-bug-status="${id}"]`);
        const ntEl = box.querySelector(`[data-bug-note="${id}"]`);
        try {
          await api("PUT", `/sync/v1/admin/bug-reports/${id}`, {
            status: stEl ? stEl.value : "open",
            admin_notes: ntEl ? ntEl.value : "",
          });
          showAlert("Bug report updated.", "secure");
          loadBugReports();
        } catch (err) { showAlert(err.message, "error"); }
      });
    });
    box.querySelectorAll("[data-bug-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.bugDel;
        if (!confirm(`Delete bug report #${id}?`)) return;
        try {
          await api("DELETE", `/sync/v1/bug-reports/${id}`);
          loadBugReports();
        } catch (err) { showAlert(err.message, "error"); }
      });
    });
  }

  async function loadBugReports() {
    const box = el("srv-bug-list");
    if (!state.me) {
      _srvBugEnabled = false;
      applySrvBugEnabledUI();
      if (box) box.innerHTML = `<div class="muted small">Sign in to load and submit bug reports.</div>`;
      return;
    }
    try {
      const qs = _srvBugFilter ? `?status=${encodeURIComponent(_srvBugFilter)}` : "";
      const res = await api("GET", `/sync/v1/bug-reports${qs}`);
      _srvBugEnabled = Boolean(res.enabled);
      applySrvBugEnabledUI();
      renderBugReportsList(res.reports || [], res.counts || {});
    } catch (err) {
      if (box) box.innerHTML = `<div class="muted small">Could not load bug reports: ${esc(err.message)}</div>`;
    }
  }

  const _bugModeBasic = el("srv-bug-mode-basic");
  const _bugModeAdv = el("srv-bug-mode-adv");
  const _bugAdvWrap = el("srv-bug-adv-fields");
  const _setBugMode = (adv) => {
    _srvBugAdv = Boolean(adv);
    if (_bugAdvWrap) _bugAdvWrap.classList.toggle("hidden", !_srvBugAdv);
    if (_bugModeBasic) { _bugModeBasic.classList.toggle("btn-primary", !_srvBugAdv); _bugModeBasic.classList.toggle("btn-ghost", _srvBugAdv); }
    if (_bugModeAdv) { _bugModeAdv.classList.toggle("btn-primary", _srvBugAdv); _bugModeAdv.classList.toggle("btn-ghost", !_srvBugAdv); }
  };
  if (_bugModeBasic) _bugModeBasic.addEventListener("click", () => _setBugMode(false));
  if (_bugModeAdv) _bugModeAdv.addEventListener("click", () => _setBugMode(true));

  const _bugTelSel = el("srv-bug-tel-level");
  if (_bugTelSel) {
    _bugTelSel.value = _readBugPref("tel", "minimal");
    _bugTelSel.addEventListener("change", () => _saveBugPref("tel", _bugTelSel.value));
  }
  const _bugSrvEnChk = el("srv-bug-server-enabled");
  if (_bugSrvEnChk) {
    _bugSrvEnChk.addEventListener("change", async () => {
      try {
        const res = await api("PUT", "/sync/v1/admin/bug-reports/settings", { enabled: _bugSrvEnChk.checked });
        _srvBugEnabled = Boolean(res.enabled);
        applySrvBugEnabledUI();
        showAlert(_srvBugEnabled ? "Bug reporting enabled (admins get push alerts on new reports)." : "Bug reporting disabled.", "secure");
      } catch (err) {
        _bugSrvEnChk.checked = _srvBugEnabled;
        showAlert(err.message, "error");
      }
    });
  }
  const _bugFabChk = el("srv-bug-fab-toggle");
  if (_bugFabChk) {
    _bugFabChk.checked = _readBugPref("fab", "0") === "1";
    _bugFabChk.addEventListener("change", () => { _saveBugPref("fab", _bugFabChk.checked ? "1" : "0"); applySrvBugFab(); });
  }
  const _bugFabPos = el("srv-bug-fab-pos");
  if (_bugFabPos) {
    _bugFabPos.value = _readBugPref("fab_pos", "bottom-left");
    _bugFabPos.addEventListener("change", () => { _saveBugPref("fab_pos", _bugFabPos.value); applySrvBugFab(); });
  }
  const _bugFabBtn = el("srv-bug-fab");
  if (_bugFabBtn) _bugFabBtn.addEventListener("click", () => { switchTab("bugs"); const ti = el("srv-bug-title"); if (ti) ti.focus(); });

  const _bugRefresh = el("srv-bug-refresh");
  if (_bugRefresh) _bugRefresh.addEventListener("click", loadBugReports);
  document.querySelectorAll("[data-bug-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      _srvBugFilter = btn.dataset.bugFilter || "";
      document.querySelectorAll("[data-bug-filter]").forEach((b) => {
        b.classList.toggle("btn-primary", b === btn);
        b.classList.toggle("btn-ghost", b !== btn);
      });
      loadBugReports();
    });
  });

  const _bugForm = el("srv-bug-form");
  if (_bugForm) {
    _bugForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.me) { showAlert("Sign in first to save a bug report to this server.", "error"); return; }
      const title = (el("srv-bug-title").value || "").trim();
      if (!title) return;
      const telLvl = _bugTelSel ? _bugTelSel.value : "minimal";
      const body = {
        source: "server",
        title,
        severity: _srvBugAdv ? el("srv-bug-severity").value : "normal",
        category: _srvBugAdv ? el("srv-bug-category").value : "general",
        steps: _srvBugAdv ? el("srv-bug-steps").value : "",
        expected: _srvBugAdv ? el("srv-bug-expected").value : "",
        actual: _srvBugAdv ? el("srv-bug-actual").value : "",
        telemetry_level: telLvl,
        telemetry: buildSrvTelemetry(telLvl),
      };
      try {
        await api("POST", "/sync/v1/bug-reports", body);
        _bugForm.reset();
        if (_bugTelSel) _bugTelSel.value = telLvl;
        showAlert("Bug report saved to your sync server.", "secure");
        loadBugReports();
      } catch (err) { showAlert(err.message, "error"); }
    });
  }
  applySrvBugEnabledUI();

  const initKeep = el("auth-keep-signed-in");
  if (initKeep) {
    try { initKeep.checked = localStorage.getItem(KEEP_PREF_KEY) === "1" || Boolean(readSavedToken()); } catch (_) {}
  }
  loadHealth();
  loadAccount();
})();
