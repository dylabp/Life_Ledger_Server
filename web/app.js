/* LifeLedger Zero-Knowledge Sync Server — Web Console (RAM-only token) */
(function () {
  "use strict";

  const state = {
    token: "",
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

  async function api(method, path, body) {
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
    el("panel-admin").classList.toggle("hidden", name !== "admin");
    el("panel-database").classList.toggle("hidden", name !== "database");
    el("panel-setup").classList.toggle("hidden", name !== "setup");
    if (name === "admin" && state.me && state.me.role === "admin") {
      loadAdmin();
    } else if (name === "database" && state.me && state.me.role === "admin") {
      loadDatabasePage();
    }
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
      el("tab-btn-db").classList.add("hidden");
      if (state.activeTab === "admin" || state.activeTab === "database") switchTab("account");
      return;
    }
    const meRes = await api("GET", "/sync/v1/me");
    if (meRes.status === 401) {
      state.token = "";
      state.me = null;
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
    el("me-role").textContent = meRes.data.role;
    el("me-role").className = "badge " + (meRes.data.role === "admin" ? "badge-blue" : "badge-neutral");
    el("me-status").textContent = meRes.data.status;
    el("me-status").className = badgeClassForStatus(meRes.data.status);
    el("me-rev").textContent = "rev " + String(meRes.data.latest_rev || 0);
    const used = Number(meRes.data.storage_bytes || 0);
    const quota = Math.max(1, Number(meRes.data.quota_bytes || 1));
    el("me-storage").textContent = fmtBytes(used) + " / " + fmtBytes(quota);
    el("me-storage-bar").style.width = Math.min(100, (used / quota) * 100).toFixed(1) + "%";

    const isAdmin = meRes.data.role === "admin";
    el("tab-btn-admin").classList.toggle("hidden", !isAdmin);
    el("tab-btn-db").classList.toggle("hidden", !isAdmin);

    const devRes = await api("GET", "/sync/v1/devices");
    const tbody = el("devices-tbody");
    tbody.innerHTML = "";
    const list = (devRes.ok && devRes.data.devices) || [];
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">No sessions found.</td></tr>';
    } else {
      tbody.innerHTML = list.map((d) => {
        const curBadge = d.is_current ? ' <span class="badge badge-blue">This</span>' : "";
        const stBadge = d.is_active
          ? '<span class="badge badge-green">Active</span>'
          : '<span class="badge badge-neutral">Revoked</span>';
        const act = d.is_active
          ? '<button type="button" class="btn btn-danger btn-xs" data-revoke-sid="' + esc(d.id) + '" data-is-cur="' + (d.is_current ? "1" : "0") + '">Revoke</button>'
          : "—";
        return (
          "<tr>" +
          "<td><strong>" + esc(d.device_name || "Device") + "</strong>" + curBadge + "</td>" +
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
    if (isAdmin && state.activeTab === "admin") loadAdmin();
  }

  let latestUpdaterStatus = null;

  async function loadUpdaterStatus(fetchRemote) {
    if (!state.token || !state.me || state.me.role !== "admin") return;
    const res = await api("GET", "/sync/v1/admin/updates/status" + (fetchRemote ? "?fetch=1" : ""));
    if (!res.ok) return;
    const u = res.data;
    latestUpdaterStatus = u;
    const box = el("upd-status-box");
    const meta = el("upd-git-meta");
    el("btn-upd-git-pull").classList.toggle("hidden", !u.is_git_repo);
    el("btn-upd-git-init").classList.toggle("hidden", !(u.git_available && !u.is_git_repo));
    el("btn-upd-git-clean").classList.toggle("hidden", !(u.is_git_repo && u.dirty));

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
      ? "Branch: " + u.branch + " • HEAD: " + u.head_short + (u.tip_short ? " • Origin: " + u.tip_short : "")
      : (u.git_available ? "Not a Git checkout yet — connect or use Direct Cloud / ZIP." : "Git CLI not installed — use Direct Cloud / ZIP.");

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
        const r = await api("POST", "/sync/v1/admin/updates/git-checkout", { sha, force_clean: Boolean(latestUpdaterStatus && latestUpdaterStatus.dirty) });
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

  async function triggerServerRestart() {
    if (!window.confirm("Restart the LifeLedger Sync Server now? Connected clients will reconnect automatically in ~2 seconds.")) return;
    const r = await api("POST", "/sync/v1/admin/updates/restart", {});
    if (!r.ok) return showAlert(r.data.error || "Restart failed.", "danger");
    showAlert("Restarting server... refreshing status shortly.", "info");
    setTimeout(() => { loadHealth(); loadAccount(); }, 2500);
  }

  async function loadAdmin() {
    if (!state.token || !state.me || state.me.role !== "admin") return;
    loadUpdaterStatus(false);
    const [ovRes, uRes, aRes, sRes] = await Promise.all([
      api("GET", "/sync/v1/admin/overview"),
      api("GET", "/sync/v1/admin/users"),
      api("GET", "/sync/v1/admin/audit"),
      api("GET", "/sync/v1/admin/settings"),
    ]);
    if (sRes.ok && sRes.data.settings) {
      const s = sRes.data.settings;
      el("adm-quota-mb").value = String(s.default_quota_mb);
      el("adm-max-revs").value = String(s.max_revisions);
      el("adm-max-backups").value = String(s.max_backups_per_user);
      el("adm-max-upload").value = String(s.max_upload_mb);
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
        } else if (u.status === "disabled" || u.status === "rejected") {
          btns.push('<button type="button" class="btn btn-ghost btn-xs" data-adm-act="enable" data-adm-uid="' + esc(u.id) + '">Enable</button>');
        } else if (u.status === "approved" && u.role !== "admin") {
          btns.push('<button type="button" class="btn btn-danger btn-xs" data-adm-act="disable" data-adm-uid="' + esc(u.id) + '">Disable</button>');
        }
        btns.push('<button type="button" class="btn btn-ghost btn-xs" data-adm-act="revoke-sessions" data-adm-uid="' + esc(u.id) + '">Revoke All</button>');
        return (
          "<tr>" +
          "<td><strong>" + esc(u.username) + "</strong></td>" +
          '<td><span class="badge ' + (u.role === "admin" ? "badge-blue" : "badge-neutral") + '">' + esc(u.role) + "</span></td>" +
          '<td><span class="' + badgeClassForStatus(u.status) + '">' + esc(u.status) + "</span></td>" +
          '<td class="right mono">' + esc(u.active_devices) + "</td>" +
          '<td class="right mono">' + esc(u.blob_count) + " (r" + esc(u.latest_rev) + ")</td>" +
          '<td class="right mono">' + esc(fmtBytes(u.storage_bytes)) + "</td>" +
          '<td class="right"><div class="actions-cell">' + btns.join("") + "</div></td>" +
          "</tr>"
        );
      }).join("");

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
      el("adm-audit-tbody").innerHTML = evs.length
        ? evs.map((ev) => (
            "<tr>" +
            '<td class="mono small muted">' + esc(fmtTime(ev.created_at)) + "</td>" +
            "<td><code>" + esc(ev.event) + "</code></td>" +
            '<td class="muted small">' + esc(ev.detail || "") + "</td>" +
            "</tr>"
          )).join("")
        : '<tr><td colspan="3" class="muted">No events recorded yet.</td></tr>';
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
        '<td class="right"><button type="button" class="btn btn-ghost btn-xs" data-db-quota-uid="' + esc(u.id) + '" data-db-quota-cur="' + esc(u.quota_mb) + '" data-db-quota-name="' + esc(u.username) + '">Set Quota</button></td>' +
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
  document.querySelectorAll("[data-db-qe-preset]").forEach((btn) => {
    btn.addEventListener("click", () => { el("db-qe-mb").value = btn.dataset.dbQePreset; });
  });
  el("btn-db-qe-cancel").addEventListener("click", () => {
    editingQuotaUid = "";
    el("db-quota-editor").classList.add("hidden");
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
  el("btn-upd-check").addEventListener("click", async () => {
    showAlert("Checking GitHub for server updates...", "info");
    await loadUpdaterStatus(true);
    showAlert("Update check complete.", "secure");
  });
  el("btn-upd-restart").addEventListener("click", () => triggerServerRestart());
  el("btn-upd-git-pull").addEventListener("click", async () => {
    const isDirty = Boolean(latestUpdaterStatus && latestUpdaterStatus.dirty);
    const br = (latestUpdaterStatus && latestUpdaterStatus.default_branch) || "master";
    if (!window.confirm(`Pull latest server code from GitHub (${br})?\n\nA SQLite backup runs first; data/ & .env stay untouched.`)) return;
    const r = await api("POST", "/sync/v1/admin/updates/git-pull", { branch: br, force_clean: isDirty });
    if (!r.ok) return showAlert(r.data.error || "Git update failed.", "danger");
    showAlert(r.data.message || "Updated via Git!", "secure");
    loadUpdaterStatus(false);
  });
  el("btn-upd-git-init").addEventListener("click", async () => {
    const br = (latestUpdaterStatus && latestUpdaterStatus.default_branch) || "master";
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
    const br = (latestUpdaterStatus && latestUpdaterStatus.default_branch) || "master";
    if (!window.confirm(`Download & install the latest ${br} branch directly from GitHub?\n\nWorks even without Git installed. data/ & .env stay untouched.`)) return;
    showAlert("Downloading latest server archive from GitHub...", "info");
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

  el("adm-settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      default_quota_mb: Number(el("adm-quota-mb").value),
      max_revisions: Number(el("adm-max-revs").value),
      max_backups_per_user: Number(el("adm-max-backups").value),
      max_upload_mb: Number(el("adm-max-upload").value),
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
    if (state.token) {
      await api("POST", "/sync/v1/auth/logout", {}).catch(() => {});
    }
    state.token = "";
    state.me = null;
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
        const res = await api("POST", "/sync/v1/auth/login", {
          username,
          password,
          device_name: "Web Console",
        });
        if (res.status === 403) return showAlert(res.data.error || "Account not approved.", "warn");
        if (!res.ok) return showAlert(res.data.error || "Sign-in failed.", "danger");
        state.token = res.data.token || "";
        el("auth-password").value = "";
        showAlert("Signed in as " + ((res.data.user && res.data.user.username) || username) + ".", "secure");
        await loadAccount();
      }
    } finally {
      submitBtn.disabled = false;
    }
  });

  loadHealth();
  loadAccount();
})();
