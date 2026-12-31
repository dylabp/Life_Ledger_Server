/* =====================================================================
 * LifeLedger Mobile PWA — Role-Aware Server Admin Panel
 * Mirrors every server admin control in mobile-friendly cards & chips.
 * Automatically visible to Admin, Moderator, and any custom role with >=1
 * granted permission.
 * ===================================================================== */
window.MobileServerAdmin = (function () {
  "use strict";

  const ALL_PERMS_FALLBACK = [
    { key: "manage_users", label: "Manage Users" },
    { key: "delete_users", label: "Delete Users & Archives" },
    { key: "manage_roles", label: "Manage Roles" },
    { key: "manage_ip_bans", label: "IP Bans" },
    { key: "manage_proxies", label: "Proxies & Mobile" },
    { key: "manage_limits", label: "Limits & Signup" },
    { key: "manage_notifications", label: "Notifications & Push" },
    { key: "view_database", label: "Database Inspector" },
    { key: "manage_backups", label: "Server Backups" },
    { key: "view_security", label: "Security & Traffic" },
    { key: "view_audit", label: "Audit Log" },
    { key: "manage_updates", label: "Updates & Deps" },
  ];

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtBytes(n) {
    const v = Number(n || 0);
    if (v >= 1024 ** 3) return `${(v / 1024 ** 3).toFixed(2)} GB`;
    if (v >= 1024 ** 2) return `${(v / 1024 ** 2).toFixed(1)} MB`;
    if (v >= 1024) return `${(v / 1024).toFixed(1)} KB`;
    return `${v} B`;
  }

  function getAuth(state) {
    return (state && state.auth) || null;
  }

  function getPermissions(state) {
    const a = getAuth(state);
    if (!a || !a.token) return [];
    if (String(a.role || "").toLowerCase() === "admin" || a.is_full_admin) {
      return ALL_PERMS_FALLBACK.map((p) => p.key);
    }
    if (Array.isArray(a.permissions)) return a.permissions;
    const me = state && state.meUsage;
    if (me && Array.isArray(me.permissions)) return me.permissions;
    return [];
  }

  function isFullAdmin(state) {
    const a = getAuth(state);
    return Boolean(a && a.token && (String(a.role || "").toLowerCase() === "admin" || a.is_full_admin));
  }

  function isStaff(state) {
    const a = getAuth(state);
    if (!a || !a.token) return false;
    if (isFullAdmin(state)) return true;
    if (a.is_staff) return true;
    return getPermissions(state).length > 0;
  }

  function hasPerm(state, perm) {
    if (!isStaff(state)) return false;
    if (isFullAdmin(state)) return true;
    const held = getPermissions(state);
    return Array.isArray(perm) ? perm.some((p) => held.includes(p)) : held.includes(perm);
  }

  function getRoleLabel(state) {
    const a = getAuth(state);
    const me = state && state.meUsage;
    if (me && me.role_name) return String(me.role_name);
    if (a && a.role_name) return String(a.role_name);
    if (isFullAdmin(state)) return "Admin";
    const r = String((a && a.role) || "user");
    return r.charAt(0).toUpperCase() + r.slice(1);
  }

  function getTabs(state) {
    const t = [{ id: "overview", label: "📊 Overview" }];
    if (hasPerm(state, ["manage_users", "manage_roles", "delete_users"])) {
      t.push({ id: "users", label: "👥 Users & Roles" });
      t.push({ id: "whitelists", label: "🧾 Whitelists" });
    }
    if (hasPerm(state, ["manage_ip_bans", "manage_proxies"])) t.push({ id: "access", label: "🚧 Access & Bans" });
    if (hasPerm(state, ["view_database", "manage_backups"])) t.push({ id: "database", label: "🗄 DB & Backups" });
    if (hasPerm(state, "manage_notifications")) t.push({ id: "notifications", label: "🔔 Alerts & Push" });
    if (hasPerm(state, ["manage_users", "manage_roles"])) t.push({ id: "social", label: "🌐 Social" });
    if (hasPerm(state, ["view_security", "view_audit"])) t.push({ id: "security", label: "🛡 Security" });
    if (hasPerm(state, "manage_updates")) t.push({ id: "updates", label: "⟳ Updates" });
    return t;
  }

  function ensureStore(state) {
    if (!state.srvAdminExtra) {
      state.srvAdminExtra = {
        tab: "overview",
        loading: false,
        err: "",
        overview: null,
        settings: null,
        users: [],
        roles: [],
        availPerms: ALL_PERMS_FALLBACK,
        editingRole: null,
        ipBans: [],
        plaid: null,
        teller: null,
        database: null,
        dbCheck: null,
        backups: [],
        backupCfg: null,
        hunterLogCount: 0,
        social: null,
        cc: [],
        ccOpen: 0,
        ccFilter: "open",
        notifs: [],
        pushUsage: null,
        webpush: null,
        security: null,
        audit: [],
      };
    }
    return state.srvAdminExtra;
  }

  async function loadTab(state, api, rerender, tabId) {
    if (!isStaff(state)) return;
    const x = ensureStore(state);
    const tabs = getTabs(state);
    const active = tabs.some((t) => t.id === tabId) ? tabId : (tabs[0] ? tabs[0].id : "overview");
    x.tab = active;
    x.loading = true;
    x.err = "";
    rerender();
    try {
      const jobs = [];
      if (active === "overview") {
        jobs.push(api("/sync/v1/admin/overview").then((r) => { x.overview = r; }).catch(() => {}));
        if (hasPerm(state, ["manage_limits", "manage_updates", "view_database"])) {
          jobs.push(api("/sync/v1/admin/settings").then((r) => { x.settings = (r && r.settings) || null; }).catch(() => {}));
        }
      } else if (active === "users") {
        jobs.push(api("/sync/v1/admin/users").then((r) => { x.users = (r && r.users) || []; }).catch(() => {}));
        if (hasPerm(state, ["manage_roles", "manage_users"])) {
          jobs.push(api("/sync/v1/admin/roles").then((r) => {
            if (r) {
              x.roles = r.roles || [];
              if (Array.isArray(r.available_permissions) && r.available_permissions.length) x.availPerms = r.available_permissions;
            }
          }).catch(() => {}));
        }
      } else if (active === "access") {
        if (hasPerm(state, "manage_ip_bans")) jobs.push(api("/sync/v1/admin/ip-bans").then((r) => { x.ipBans = (r && r.ip_bans) || []; }).catch(() => {}));
        if (hasPerm(state, "manage_proxies")) {
          jobs.push(api("/sync/v1/admin/mail-proxy").then((r) => { if (state.srvAdmin) state.srvAdmin.mailProxy = r; }).catch(() => {}));
          jobs.push(api("/sync/v1/admin/mobile-access").then((r) => { if (state.srvAdmin && r && typeof r.mobile_blocked === "boolean") state.srvAdmin.mobileBlocked = r.mobile_blocked; }).catch(() => {}));
          jobs.push(api("/sync/v1/admin/plaid-proxy").then((r) => { x.plaid = r; }).catch(() => {}));
          jobs.push(api("/sync/v1/admin/teller-proxy").then((r) => { x.teller = r; }).catch(() => {}));
        }
      } else if (active === "whitelists") {
        jobs.push(api("/sync/v1/admin/users").then((r) => { x.users = (r && r.users) || []; }).catch((e) => { x.err = (e && e.message) || "Could not load users."; }));
        jobs.push(api("/sync/v1/admin/hunter-sync").then((r) => { if (r) x.hunterLogCount = Number(r.log_count || 0); }).catch(() => {}));
      } else if (active === "database") {
        if (hasPerm(state, "view_database")) jobs.push(api("/sync/v1/admin/database?limit=40").then((r) => { x.database = r; }).catch((e) => { x.err = (e && e.message) || "Could not load database stats."; }));
        if (hasPerm(state, ["manage_backups", "view_database"])) jobs.push(api("/sync/v1/admin/backups").then((r) => { if (r) { x.backups = r.backups || []; x.backupCfg = r.settings || null; } }).catch((e) => { if (!x.err) x.err = (e && e.message) || "Could not load backups."; }));
      } else if (active === "notifications") {
        jobs.push(api("/sync/v1/admin/notifications").then((r) => { if (r) { x.notifs = r.notifications || []; x.pushUsage = r.push_usage || null; x.webpush = r.webpush || null; } }).catch(() => {}));
      } else if (active === "social") {
        jobs.push(api("/sync/v1/admin/social?tag_status=pending").then((r) => { x.social = r || null; }).catch((e) => { x.err = (e && e.message) || "Could not load Social."; }));
        jobs.push(api("/sync/v1/admin/course-changes?status=" + encodeURIComponent(x.ccFilter || "open")).then((r) => {
          x.cc = (r && r.changes) || [];
          x.ccOpen = Number((r && r.open_count) || 0);
        }).catch(() => {}));
      } else if (active === "security") {
        if (hasPerm(state, "view_security")) jobs.push(api("/sync/v1/admin/security?filter=all").then((r) => { x.security = r; }).catch(() => {}));
        if (hasPerm(state, "view_audit")) jobs.push(api("/sync/v1/admin/audit").then((r) => {
          x.audit = (r && r.events) || [];
          x.auditEnabled = !r || r.enabled !== false;
        }).catch(() => {}));
      }
      await Promise.all(jobs);
    } catch (err) {
      x.err = (err && err.message) || "Failed to load admin data.";
    } finally {
      x.loading = false;
      rerender();
    }
  }

  // Panel tab strip: the shared subtab bar (subtabs.js) boxed inside the card; chip row fallback for an older cached shell.
  function adminTabBar(tabs, active) {
    if (window.LLMSubtabs) {
      return window.LLMSubtabs.html(tabs.map((t) => ({ label: String(t.label).replace(/^[^\p{L}\p{N}]+/u, ""), attrs: `data-msa-tab="${esc(t.id)}"`, active: active === t.id })), { label: "Admin panel sections", inset: true });
    }
    return `<div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:4px">${tabs.map((t) => `<button type="button" class="m-chip ${active === t.id ? "active" : ""}" data-msa-tab="${esc(t.id)}" style="white-space:nowrap">${esc(t.label)}</button>`).join("")}</div>`;
  }

  function renderTabsStrip(state) {
    const x = ensureStore(state);
    const tabs = getTabs(state);
    const active = tabs.some((t) => t.id === x.tab) ? x.tab : (tabs[0] ? tabs[0].id : "overview");
    x.tab = active;
    return `
      <div class="m-card" style="padding:10px 12px">
        <div class="m-card-title" style="margin-bottom:8px">
          <span>🛡 ${esc(getRoleLabel(state))} Panel</span>
          <span class="m-pill blue">${isFullAdmin(state) ? "Full Admin" : `${getPermissions(state).length} perms`}</span>
        </div>
        ${adminTabBar(tabs, active)}
      </div>
      ${x.err ? `<div class="m-pill red" style="white-space:normal;text-align:left;padding:8px 10px;border-radius:10px">${esc(x.err)}</div>` : ""}
    `;
  }

  function renderSectionBody(state, updatesHtml) {
    const x = ensureStore(state);
    const active = x.tab || "overview";
    if (active === "updates") return updatesHtml;

    if (active === "overview") {
      const ov = x.overview;
      const cfg = x.settings;
      const canLim = hasPerm(state, "manage_limits");
      return `
        <div class="m-card">
          <div class="m-card-title"><span>📊 Server Overview</span><button type="button" class="m-btn sm" data-msa-refresh="overview">↻</button></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <div class="m-kpi"><div class="m-kpi-label">Users</div><div class="m-kpi-value">${ov ? ov.users.total : "—"}</div><div class="m-kpi-sub">${ov ? `${ov.users.pending} pending` : ""}</div></div>
            <div class="m-kpi"><div class="m-kpi-label">Active Sessions</div><div class="m-kpi-value">${ov ? ov.active_sessions : "—"}</div></div>
            <div class="m-kpi" style="grid-column:1 / -1"><div class="m-kpi-label">Encrypted Storage</div><div class="m-kpi-value">${ov ? fmtBytes(ov.total_storage_bytes) : "—"}</div></div>
          </div>
        </div>
        ${canLim && cfg ? `
          <form class="m-card" id="msa-limits-form">
            <div class="m-card-title"><span>⚙ Limits &amp; Public Signup</span></div>
            <label class="m-label">Max Users (0 = unlimited)<input class="m-input" type="number" name="max_users" value="${esc(cfg.max_users != null ? cfg.max_users : 10)}" min="0" max="10000" /></label>
            <label class="m-label">Quota / User (MB)<input class="m-input" type="number" name="default_quota_mb" value="${esc(cfg.default_quota_mb)}" min="50" max="102400" /></label>
            <label class="m-label">Max Revisions<input class="m-input" type="number" name="max_revisions" value="${esc(cfg.max_revisions)}" min="1" max="200" /></label>
            <label class="m-label">Max Cloud Backups<input class="m-input" type="number" name="max_backups_per_user" value="${esc(cfg.max_backups_per_user)}" min="0" max="10" /></label>
            <label class="m-label">Max Upload Body (MB)<input class="m-input" type="number" name="max_upload_mb" value="${esc(cfg.max_upload_mb)}" min="10" max="4096" /></label>
            <label class="m-check-row"><input type="checkbox" name="public_signup_enabled" ${cfg.public_signup_enabled ? "checked" : ""} /> <span>Allow Public Sign-Up</span></label>
            <label class="m-check-row"><input type="checkbox" name="community_enabled" ${cfg.community_enabled ? "checked" : ""} /> <span>Enable Community Courses &amp; Feed</span></label>
            <label class="m-check-row"><input type="checkbox" name="auto_import_starter_courses" ${cfg.auto_import_starter_courses !== false ? "checked" : ""} /> <span>Auto-import Starter Disc Golf Courses</span></label>
            <label class="m-check-row"><input type="checkbox" name="auto_sync_courses" ${cfg.auto_sync_courses !== false ? "checked" : ""} /> <span>Auto-sync Course Tees, Pins &amp; Edits</span></label>
            <label class="m-check-row"><input type="checkbox" name="apply_quota_to_users" /> <span>Apply quota to all existing users</span></label>
            <button type="submit" class="m-btn primary sm">Save Limits</button>
          </form>
        ` : ""}
      `;
    }

    if (active === "users") {
      const users = x.users || [];
      const roles = x.roles || [];
      const avail = x.availPerms || ALL_PERMS_FALLBACK;
      const canMU = hasPerm(state, "manage_users");
      const canMR = hasPerm(state, "manage_roles");
      const canDel = hasPerm(state, "delete_users");
      const full = isFullAdmin(state);
      const ed = x.editingRole;
      return `
        <div class="m-card">
          <div class="m-card-title"><span>👥 Accounts (${users.length})</span><button type="button" class="m-btn sm" data-msa-refresh="users">↻</button></div>
          ${users.map((u) => {
            const targetAdmin = String(u.role || "").toLowerCase() === "admin";
            const canTouch = full || !targetAdmin;
            const rObj = roles.find((r) => r.slug === String(u.role || "user").toLowerCase());
            return `<div style="border-top:1px solid var(--m-border);padding:10px 0">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
                <strong>${esc(u.username)}</strong>
                <span class="m-pill ${u.status === "approved" ? "green" : u.status === "pending" ? "amber" : "red"}">${esc(u.status)} • ${esc((rObj && rObj.name) || u.role)}</span>
              </div>
              <div class="m-row-sub">${fmtBytes(u.storage_bytes)} / ${Math.round(Number(u.quota_bytes || 0) / (1024 * 1024))} MB • ${u.active_devices || 0} device(s)</div>
              ${canTouch ? `
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;align-items:center">
                  ${canMR && roles.length ? `<select class="m-input" data-msa-role-sel="${esc(u.id)}" style="width:auto;padding:4px 8px;font-size:12px">${roles.filter((r) => full || r.slug !== "admin").map((r) => `<option value="${esc(r.slug)}" ${u.role === r.slug ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select>` : ""}
                  ${canMU && u.status === "pending" ? `<button type="button" class="m-btn primary sm" data-msa-uact="approve" data-msa-uid="${esc(u.id)}">Approve</button>` : ""}
                  ${canMU && (u.status === "disabled" || u.status === "rejected") ? `<button type="button" class="m-btn sm" data-msa-uact="enable" data-msa-uid="${esc(u.id)}">Enable</button>` : ""}
                  ${canMU && u.status === "approved" && !targetAdmin ? `<button type="button" class="m-btn sm" data-msa-uact="disable" data-msa-uid="${esc(u.id)}">Disable</button>` : ""}
                  ${canMU ? (u.is_banned ? `<button type="button" class="m-btn sm" data-msa-uact="unban" data-msa-uid="${esc(u.id)}">Unban</button>` : `<button type="button" class="m-btn danger sm" data-msa-ban-uid="${esc(u.id)}" data-msa-ban-name="${esc(u.username)}">Ban</button>`) : ""}
                  ${canMU ? `<button type="button" class="m-btn sm" data-msa-uact="revoke-sessions" data-msa-uid="${esc(u.id)}">Revoke</button>` : ""}
                  ${canDel && !targetAdmin ? `<button type="button" class="m-btn danger sm" data-msa-del-uid="${esc(u.id)}" data-msa-del-name="${esc(u.username)}">Delete</button>` : ""}
                </div>
              ` : `<div class="m-row-sub">Admin account (protected)</div>`}
            </div>`;
          }).join("") || `<div class="m-row-sub">No users loaded.</div>`}
        </div>
        ${canMR || roles.length ? `
          <div class="m-card">
            <div class="m-card-title"><span>🎭 Custom Roles</span>${canMR ? `<button type="button" class="m-btn primary sm" id="btn-msa-new-role">＋ Role</button>` : ""}</div>
            ${roles.map((r) => `<div style="border-top:1px solid var(--m-border);padding:8px 0">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                <strong>${esc(r.name)} <code style="font-size:11px">${esc(r.slug)}</code></strong>
                <span class="m-row-sub">${r.slug === "admin" ? "All" : `${(r.permissions || []).length} perms`}</span>
              </div>
              ${canMR && r.slug !== "admin" ? `<div class="m-btn-row" style="margin-top:6px"><button type="button" class="m-btn sm" data-msa-edit-role="${esc(r.slug)}">Edit</button>${!r.is_system ? `<button type="button" class="m-btn danger sm" data-msa-del-role="${esc(r.slug)}">Delete</button>` : ""}</div>` : ""}
            </div>`).join("")}
            ${ed && canMR ? `
              <form id="msa-role-form" style="border-top:1px solid var(--m-border);margin-top:10px;padding-top:10px">
                <strong>${ed._isNew ? "New Custom Role" : `Edit ${esc(ed.name)}`}</strong>
                <label class="m-label">Display Name<input class="m-input" name="name" value="${esc(ed.name || "")}" required /></label>
                <label class="m-label">Slug Key<input class="m-input" name="slug" value="${esc(ed.slug || "")}" ${ed._isNew ? "" : "readonly"} /></label>
                <label class="m-label">Badge Color<input class="m-input" type="color" name="color" value="${esc(ed.color || "#8b5cf6")}" /></label>
                <div style="margin:8px 0">
                  ${avail.map((p) => {
                    const locked = !full && p.key === "manage_roles";
                    return `<label class="m-check-row"><input type="checkbox" name="perm" value="${esc(p.key)}" ${(ed.permissions || []).includes(p.key) ? "checked" : ""} ${locked ? "disabled" : ""} /> <span>${esc(p.label)}</span></label>`;
                  }).join("")}
                </div>
                <div class="m-btn-row">
                  <button type="submit" class="m-btn primary sm">Save Role</button>
                  <button type="button" class="m-btn sm" id="btn-msa-cancel-role">Cancel</button>
                </div>
              </form>
            ` : ""}
          </div>
        ` : ""}
      `;
    }

    if (active === "access") {
      const mp = state.srvAdmin && state.srvAdmin.mailProxy;
      const mb = state.srvAdmin && state.srvAdmin.mobileBlocked;
      const pl = x.plaid;
      const tl = x.teller;
      return `
        ${hasPerm(state, "manage_proxies") ? `
          <div class="m-card">
            <div class="m-card-title"><span>🔌 Access &amp; Relay Switches</span></div>
            <div class="m-btn-row">
              <button type="button" class="m-btn ${mb ? "danger" : "primary"} sm" id="btn-m-srv-toggle-mobile">📱 Mobile: ${mb ? "BLOCKED" : "ALLOWED"}</button>
              <button type="button" class="m-btn sm" id="btn-msa-force-mobile">↻ Reload Mobile</button>
              <button type="button" class="m-btn ${mp && mp.enabled ? "primary" : ""} sm" id="btn-m-srv-toggle-mail">✉ Mail Relay: ${mp && mp.enabled ? "ON" : "OFF"}</button>
              <button type="button" class="m-btn ${tl && tl.enabled ? "primary" : ""} sm" id="btn-msa-toggle-teller">🏦 Teller: ${tl && tl.enabled ? "ON" : "OFF"}</button>
            </div>
            ${pl ? `
              <form id="msa-plaid-form" style="margin-top:10px;border-top:1px solid var(--m-border);padding-top:10px">
                <strong style="font-size:12.5px">Plaid Relay</strong>
                <label class="m-label">Env<select class="m-input" name="env"><option value="sandbox" ${pl.env === "sandbox" ? "selected" : ""}>sandbox</option><option value="development" ${pl.env === "development" ? "selected" : ""}>development</option><option value="production" ${pl.env === "production" ? "selected" : ""}>production</option></select></label>
                <label class="m-check-row"><input type="checkbox" name="enabled" ${pl.enabled ? "checked" : ""} /> <span>Enable Plaid Relay</span></label>
                <label class="m-check-row"><input type="checkbox" name="allow_user_keys" ${pl.allow_user_keys !== false ? "checked" : ""} /> <span>Allow Per-User Keys</span></label>
                <label class="m-check-row"><input type="checkbox" name="share_host_globally" ${pl.share_host_globally ? "checked" : ""} /> <span>Share Host Key Globally</span></label>
                <button type="submit" class="m-btn primary sm">Save Plaid</button>
              </form>
            ` : ""}
          </div>
        ` : ""}
        ${hasPerm(state, "manage_ip_bans") ? `
          <div class="m-card">
            <div class="m-card-title"><span>🚫 IP Bans (${x.ipBans.length})</span></div>
            <form id="msa-ipban-form">
              <input class="m-input" name="ip_address" placeholder="IP address" required style="margin-bottom:6px" />
              <input class="m-input" name="reason" placeholder="Reason (optional)" style="margin-bottom:6px" />
              <button type="submit" class="m-btn danger sm">Ban IP</button>
            </form>
            ${x.ipBans.map((b) => `<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--m-border);padding:8px 0"><div><code>${esc(b.ip_address)}</code><div class="m-row-sub">${esc(b.reason || "")}</div></div><button type="button" class="m-btn sm" data-msa-unban-ip="${esc(b.id)}">Unban</button></div>`).join("")}
          </div>
        ` : ""}
      `;
    }

    if (active === "whitelists") {
      const users = x.users || [];
      return `
        <div class="m-card">
          <div class="m-card-title"><span>🧾 Feature Whitelists (${users.length})</span><button type="button" class="m-btn sm" data-msa-refresh="whitelists">↻</button></div>
          <div class="m-row-sub" style="margin-bottom:6px">Hunter Crash-Out Sync logs: <strong>${esc(x.hunterLogCount || 0)}</strong>. Toggle per-account access below.</div>
          ${users.map((u) => {
            const mk = (k, lbl, checked) => `<label class="m-check-row" style="font-size:12px"><input type="checkbox" data-msa-wl-uid="${esc(u.id)}" data-msa-wl-key="${k}" ${checked ? "checked" : ""} /> <span>${lbl}</span></label>`;
            return `<div style="border-top:1px solid var(--m-border);padding:8px 0">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><strong>${esc(u.username)}</strong><span class="m-pill neutral">${esc(u.role || "user")}</span></div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px">
                ${mk("can_hunter_sync", "Hunter Sync", u.can_hunter_sync === 1 || u.can_hunter_sync === true)}
                ${mk("can_shared_plaid", "Shared Plaid", u.can_shared_plaid === 1 || u.can_shared_plaid === true)}
                ${mk("can_sync", "Sync", u.can_sync !== 0)}
                ${mk("can_mobile", "Mobile PWA", u.can_mobile !== 0)}
                ${mk("can_backup", "Cloud Backup", u.can_backup !== 0)}
              </div>
            </div>`;
          }).join("") || `<div class="m-row-sub">No accounts loaded yet.</div>`}
        </div>
      `;
    }

    if (active === "database") {
      const db = x.database;
      const baks = x.backups || [];
      const bcfg = x.backupCfg;
      const canBak = hasPerm(state, "manage_backups");
      const canDel = hasPerm(state, "delete_users");
      const dbMeta = (db && db.db) || {};
      const totals = (db && db.totals) || {};
      const counts = (db && db.table_counts) || {};
      const disk = (db && db.disk) || {};
      const perUser = db && Array.isArray(db.users) ? db.users : [];
      const archs = db && Array.isArray(db.archived_vaults) ? db.archived_vaults : [];
      return `
        ${hasPerm(state, "view_database") ? `
          <div class="m-card">
            <div class="m-card-title"><span>🗄 Database Inspector</span><div style="display:flex;gap:6px"><button type="button" class="m-btn sm" data-msa-refresh="database">↻</button><button type="button" class="m-btn sm" id="btn-msa-db-check">✓ Check</button></div></div>
            ${x.dbCheck ? `<div class="m-pill ${x.dbCheck.ok ? "green" : "red"}">${esc(x.dbCheck.ok ? "Integrity OK" : (x.dbCheck.messages || []).join("; "))}</div>` : ""}
            ${db ? `
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px">
                <div class="m-kpi"><div class="m-kpi-label">DB (+WAL/SHM)</div><div class="m-kpi-value" style="font-size:15px">${fmtBytes(dbMeta.total_db_files_bytes || dbMeta.db_size_bytes || 0)}</div></div>
                <div class="m-kpi"><div class="m-kpi-label">Disk Free</div><div class="m-kpi-value" style="font-size:15px">${fmtBytes(disk.free_bytes || 0)}</div></div>
                <div class="m-kpi"><div class="m-kpi-label">Sync Blobs</div><div class="m-kpi-value" style="font-size:15px">${fmtBytes(totals.blob_bytes || 0)}</div><div class="m-kpi-sub">${esc(counts.sync_blobs || 0)} rows</div></div>
                <div class="m-kpi"><div class="m-kpi-label">Backups + Att.</div><div class="m-kpi-value" style="font-size:15px">${fmtBytes((totals.backup_bytes || 0) + (totals.attachment_bytes || 0))}</div><div class="m-kpi-sub">${esc((counts.sync_backups || 0) + (counts.sync_attachments || 0))} rows</div></div>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:8px">
                ${Object.entries(counts).map(([k, v]) => `<span class="m-pill neutral" style="font-size:10px">${esc(k)}: ${esc(v)}</span>`).join("")}
              </div>
              ${perUser.length ? `
                <div style="font-weight:700;font-size:12px;margin-top:10px">Per-User Storage</div>
                ${perUser.map((u) => `<div style="display:flex;justify-content:space-between;border-top:1px solid var(--m-border);padding:6px 0;font-size:12px"><span><strong>${esc(u.username)}</strong> (${esc(u.blob_count || 0)} blobs)</span><span class="m-num">${fmtBytes(u.used_bytes || 0)} / ${fmtBytes(u.quota_bytes || 0)}</span></div>`).join("")}
              ` : ""}
              ${archs.length ? `
                <div style="font-weight:700;font-size:12px;margin-top:10px">Archived Vaults (${archs.length})</div>
                ${archs.map((a) => `<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--m-border);padding:6px 0;font-size:12px"><div><strong>${esc(a.username)}</strong> • ${fmtBytes(a.total_bytes || 0)}<div class="m-row-sub">${esc(a.reason || "")}</div></div>${canDel ? `<button type="button" class="m-btn danger sm" data-msa-del-arch="${esc(a.id)}">Del</button>` : ""}</div>`).join("")}
              ` : ""}
            ` : `<div class="m-row-sub">${x.loading ? "Loading database stats…" : "Tap ↻ to load database stats."}</div>`}
          </div>
        ` : ""}
        <div class="m-card">
          <div class="m-card-title"><span>💾 Server Backups (${baks.length})</span>${canBak ? `<button type="button" class="m-btn primary sm" id="btn-msa-bak-run">Run Now</button>` : ""}</div>
          ${canBak && bcfg ? `
            <form id="msa-bak-cfg-form" style="display:flex;flex-direction:column;gap:6px;margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid var(--m-border)">
              <label class="m-check-row"><input type="checkbox" name="enabled" ${bcfg.enabled ? "checked" : ""} /> <span>Enable Automatic Backups</span></label>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
                <label class="m-label">Interval (hrs)<input class="m-input" type="number" name="interval_hours" min="1" max="168" value="${esc(bcfg.interval_hours || 24)}" /></label>
                <label class="m-label">Keep Count<input class="m-input" type="number" name="keep_count" min="1" max="50" value="${esc(bcfg.keep_count || 7)}" /></label>
              </div>
              <button type="submit" class="m-btn sm">Save Backup Schedule</button>
            </form>
          ` : ""}
          ${baks.slice(0, 12).map((b) => `<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--m-border);padding:8px 0;gap:6px"><div style="min-width:0;overflow:hidden;text-overflow:ellipsis"><code style="font-size:11px">${esc(b.filename || b.name)}</code><div class="m-row-sub">${fmtBytes(b.size_bytes || b.size || 0)}</div></div>${canBak ? `<button type="button" class="m-btn danger sm" data-msa-del-bak="${esc(b.filename || b.name)}">Del</button>` : ""}</div>`).join("") || `<div class="m-row-sub">No backups yet.</div>`}
        </div>
      `;
    }

    if (active === "notifications") {
      const pu = x.pushUsage;
      const lim = (pu && pu.limits) || {};
      return `
        <form class="m-card" id="msa-notif-form">
          <div class="m-card-title"><span>📣 Send Broadcast</span></div>
          <label class="m-label">Title<input class="m-input" name="title" required maxlength="80" /></label>
          <label class="m-label">Message<textarea class="m-input" name="message" rows="2" required maxlength="400"></textarea></label>
          <label class="m-label">Audience<select class="m-input" name="audience"><option value="all">All Users</option><option value="admins">Admins Only</option></select></label>
          <button type="submit" class="m-btn primary sm">Send Alert</button>
        </form>
        ${pu ? `
          <form class="m-card" id="msa-push-limits-form">
            <div class="m-card-title"><span>📲 Push Usage &amp; Limits</span></div>
            <div class="m-row-sub">Today: <strong>${esc((pu.today && pu.today.sent) || 0)}</strong> sent • ${fmtBytes((pu.today && pu.today.wire_bytes) || 0)}</div>
            <label class="m-label">Max Schedules / User<input class="m-input" type="number" name="max_schedules_per_user" value="${esc(lim.max_schedules_per_user != null ? lim.max_schedules_per_user : 10)}" /></label>
            <label class="m-label">Max Pushes / User / Day<input class="m-input" type="number" name="max_pushes_per_user_day" value="${esc(lim.max_pushes_per_user_day != null ? lim.max_pushes_per_user_day : 25)}" /></label>
            <button type="submit" class="m-btn primary sm">Save Limits</button>
          </form>
        ` : ""}
        <div class="m-card">
          <div class="m-card-title"><span>Active Broadcasts (${x.notifs.length})</span></div>
          ${x.notifs.map((n) => `<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid var(--m-border);padding:8px 0"><div><strong>${esc(n.title)}</strong><div class="m-row-sub">${esc(n.message || "")}</div></div><button type="button" class="m-btn danger sm" data-msa-del-notif="${esc(n.id)}">Del</button></div>`).join("") || `<div class="m-row-sub">None active.</div>`}
        </div>
      `;
    }

    if (active === "social") {
      const cfg = (x.social && x.social.settings) || {};
      const st = (x.social && x.social.stats) || {};
      const sw = (key, title, sub, on) => `<label class="m-toggle-row"><input type="checkbox" class="m-row-check" data-msa-soc-set="${key}" ${on ? "checked" : ""} /><span><strong>${title}</strong><span class="m-row-sub" style="display:block">${sub}</span></span></label>`;
      const filters = [["open", "To review"], ["kept", "Kept"], ["reverted", "Reverted"], ["undone", "Undone"], ["all", "All"]];
      const what = (c) => {
        const item = c.kind === "tee" ? (c.item_key ? "Tee " + c.item_key : "Tee") : "Pin " + c.item_key;
        return c.action === "moved" ? `${item} moved ${Number(c.feet || 0)} ft` : `${item} added`;
      };
      const stPill = (c) => c.status === "open" ? "amber" : (c.status === "kept" ? "green" : "neutral");
      return `
        <div class="m-card">
          <div class="m-card-title"><span>🌐 Social</span><button type="button" class="m-btn sm" data-msa-refresh="social">↻</button></div>
          <div class="m-row-sub" style="margin-bottom:6px">${esc(st.total_users || 0)} members • ${esc(st.public_users || 0)} public • ${esc(st.pending_tags || 0)} round tags waiting</div>
          ${sw("community_enabled", "Social / Community on", "Members can see each other's rounds and runs.", cfg.community_enabled)}
          ${sw("auto_sync_courses", "Share courses automatically", "Tees and pins sync between everyone's phones.", cfg.auto_sync_courses)}
          ${sw("course_move_alerts", "Alert me when a pin or tee moves", "One alert per real move. Keep or Revert clears it.", cfg.course_move_alerts !== false)}
          ${sw("community_auto_approve_tags", "Auto-approve round tags", "Skip the approval step for tagged rounds.", cfg.community_auto_approve_tags)}
        </div>
        <div class="m-card">
          <div class="m-card-title"><span>📍 Course changes ${x.ccOpen ? `<span class="m-pill amber">${esc(x.ccOpen)} to review</span>` : ""}</span>${x.ccOpen ? `<button type="button" class="m-btn sm" id="btn-msa-cc-keepall">Keep all</button>` : ""}</div>
          <div class="m-row-sub" style="margin-bottom:6px">When a member moves a tee or pin, it shows up here. <strong>Keep</strong> accepts it. <strong>Revert</strong> puts the old spot back for everyone.</div>
          <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:6px">
            ${filters.map(([k, l]) => `<button type="button" class="m-chip ${x.ccFilter === k ? "active" : ""}" data-msa-cc-filter="${k}" style="white-space:nowrap">${l}</button>`).join("")}
          </div>
          ${x.cc.length ? x.cc.slice(0, 60).map((c) => `
            <div style="border-top:1px solid var(--m-border);padding:8px 0">
              <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
                <div style="min-width:0"><strong>${esc(c.course_name)}</strong> <span class="m-row-sub">${esc(c.layout)} • Hole ${esc(c.hole)}</span>
                  <div class="m-row-sub">${esc(what(c))} • @${esc(c.by_name || "?")} • ${esc(String(c.created_at || "").slice(0, 16).replace("T", " "))}</div></div>
                <span class="m-pill ${stPill(c)}">${esc(c.status === "auto" ? "added" : c.status)}</span>
              </div>
              ${(c.status === "open" || c.status === "kept" || c.status === "auto") ? `<div class="m-btn-row" style="margin-top:6px">
                ${c.status === "open" ? `<button type="button" class="m-btn sm primary" data-msa-cc-act="keep" data-msa-cc-id="${esc(c.id)}">Keep</button>` : ""}
                <button type="button" class="m-btn sm danger" data-msa-cc-act="revert" data-msa-cc-id="${esc(c.id)}">Revert</button>
              </div>` : ""}
            </div>`).join("") : `<div class="m-row-sub" style="padding:8px 0">${x.ccFilter === "open" ? "Nothing to review. When someone moves a tee or pin, it shows up here." : "No changes in this view yet."}</div>`}
        </div>
      `;
    }

    if (active === "security") {
      const sec = x.security;
      const sc = (sec && sec.status_counts) || {};
      return `
        ${hasPerm(state, "view_security") ? `
          <div class="m-card">
            <div class="m-card-title"><span>🛡 Security &amp; Traffic</span><button type="button" class="m-btn sm" data-msa-refresh="security">↻</button></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
              <div class="m-kpi"><div class="m-kpi-label">2xx</div><div class="m-kpi-value">${esc(sc["2xx"] || 0)}</div></div>
              <div class="m-kpi"><div class="m-kpi-label">4xx / 429</div><div class="m-kpi-value">${esc((sc["4xx"] || 0) + (sc["429"] || 0))}</div></div>
            </div>
            <div class="m-btn-row">
              <button type="button" class="m-btn sm" id="btn-msa-clr-blocks">Clear Blocks</button>
              <button type="button" class="m-btn danger sm" id="btn-msa-clr-logs">Clear Logs</button>
            </div>
          </div>
        ` : ""}
        ${hasPerm(state, "view_audit") ? `
          <div class="m-card">
            <div class="m-card-title"><span>📜 Audit Log (${x.audit.length})</span><span class="m-pill ${x.auditEnabled === false ? "amber" : "green"}">${x.auditEnabled === false ? "Paused" : "Recording"}</span></div>
            <label class="m-toggle-row"><input type="checkbox" class="m-row-check" id="chk-msa-audit-enabled" ${x.auditEnabled === false ? "" : "checked"} /><span><strong>Record Audit Log</strong> (on by default)</span></label>
            <div class="m-btn-row">
              <button type="button" class="m-btn sm" id="btn-msa-audit-clear" style="width:100%">🗑 Clear Audit Log</button>
            </div>
            ${x.audit.slice(0, 25).map((e) => `<div style="border-top:1px solid var(--m-border);padding:6px 0"><code style="font-size:11px">${esc(e.event)}</code><div class="m-row-sub">${esc(e.detail || "")} • ${esc((e.created_at || "").slice(0, 16).replace("T", " "))}</div></div>`).join("") || `<div class="m-row-sub">${x.auditEnabled === false ? "Audit logging is currently paused." : "No events yet."}</div>`}
          </div>
        ` : ""}
      `;
    }

    return updatesHtml;
  }

  function handleClick(target, ctx) {
    const { state, api, toast, rerender } = ctx;
    const x = ensureStore(state);
    const tabBtn = target.closest("[data-msa-tab]");
    if (tabBtn) { loadTab(state, api, rerender, tabBtn.dataset.msaTab); return true; }
    const refBtn = target.closest("[data-msa-refresh]");
    if (refBtn) { loadTab(state, api, rerender, refBtn.dataset.msaRefresh); return true; }
    const ccFil = target.closest("[data-msa-cc-filter]");
    if (ccFil) { x.ccFilter = ccFil.dataset.msaCcFilter; loadTab(state, api, rerender, "social"); return true; }
    const ccAct = target.closest("[data-msa-cc-act]");
    if (ccAct) {
      const act = ccAct.dataset.msaCcAct;
      if (act === "revert" && !confirm("Put the previous position back on the shared course for everyone?")) return true;
      ccAct.disabled = true;
      api(`/sync/v1/admin/course-changes/${encodeURIComponent(ccAct.dataset.msaCcId)}/${act}`, { method: "POST", body: "{}" })
        .then(() => { toast(act === "revert" ? "Reverted. Members get the old spot on their next sync." : "Kept ✓"); loadTab(state, api, rerender, "social"); })
        .catch((e) => { ccAct.disabled = false; toast(e.message || "Failed", true); });
      return true;
    }
    if (target.closest("#btn-msa-cc-keepall")) {
      api("/sync/v1/admin/course-changes/keep-all", { method: "POST", body: "{}" })
        .then((r) => { toast(`Kept ${(r && r.kept) || 0} move(s) ✓`); loadTab(state, api, rerender, "social"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    const uact = target.closest("[data-msa-uact]");
    if (uact) {
      api(`/sync/v1/admin/users/${uact.dataset.msaUid}/${uact.dataset.msaUact}`, { method: "POST", body: "{}" })
        .then(() => { toast("Updated user ✓"); loadTab(state, api, rerender, "users"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    const banBtn = target.closest("[data-msa-ban-uid]");
    if (banBtn) {
      const reason = prompt(`Ban ${banBtn.dataset.msaBanName}? Reason:`, "Banned by staff");
      if (reason === null) return true;
      api(`/sync/v1/admin/users/${banBtn.dataset.msaBanUid}/ban`, { method: "POST", body: JSON.stringify({ reason }) })
        .then(() => { toast("User banned"); loadTab(state, api, rerender, "users"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    const delU = target.closest("[data-msa-del-uid]");
    if (delU) {
      const nm = delU.dataset.msaDelName;
      const pw = prompt(`Enter YOUR password to permanently delete ${nm}:`);
      if (!pw) return true;
      const cu = prompt(`Type "${nm}" to confirm:`);
      if (cu !== nm) { toast("Username mismatch", true); return true; }
      const ct = prompt("Type DELETE USER to confirm:");
      if (String(ct || "").toUpperCase() !== "DELETE USER") { toast("Confirmation mismatch", true); return true; }
      api(`/sync/v1/admin/users/${delU.dataset.msaDelUid}/delete`, { method: "POST", body: JSON.stringify({ admin_password: pw, confirm_username: cu, confirm_text: ct, include_archives: true }) })
        .then(() => { toast(`Deleted ${nm}`); loadTab(state, api, rerender, "users"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (target.closest("#btn-msa-new-role")) { x.editingRole = { _isNew: true, name: "", slug: "", color: "#8b5cf6", permissions: [] }; rerender(); return true; }
    if (target.closest("#btn-msa-cancel-role")) { x.editingRole = null; rerender(); return true; }
    const edR = target.closest("[data-msa-edit-role]");
    if (edR) {
      const found = (x.roles || []).find((r) => r.slug === edR.dataset.msaEditRole);
      if (found) { x.editingRole = { ...found, permissions: [...(found.permissions || [])], _isNew: false }; rerender(); }
      return true;
    }
    const delR = target.closest("[data-msa-del-role]");
    if (delR) {
      if (!confirm(`Delete role ${delR.dataset.msaDelRole}?`)) return true;
      api(`/sync/v1/admin/roles/${encodeURIComponent(delR.dataset.msaDelRole)}`, { method: "DELETE" })
        .then(() => { toast("Role deleted"); loadTab(state, api, rerender, "users"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (target.closest("#btn-msa-toggle-teller")) {
      const next = !(x.teller && x.teller.enabled);
      api("/sync/v1/admin/teller-proxy", { method: "PUT", body: JSON.stringify({ enabled: next }) })
        .then((r) => { x.teller = r; toast(`Teller ${next ? "ON" : "OFF"}`); rerender(); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    const ub = target.closest("[data-msa-unban-ip]");
    if (ub) {
      api(`/sync/v1/admin/ip-bans/${ub.dataset.msaUnbanIp}`, { method: "DELETE" })
        .then(() => { toast("Unbanned IP"); loadTab(state, api, rerender, "access"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (target.closest("#btn-msa-db-check")) {
      api("/sync/v1/admin/database/check", { method: "POST", body: "{}" })
        .then((r) => { x.dbCheck = r; toast(r.ok ? "DB OK ✓" : "DB issue!", !r.ok); rerender(); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (target.closest("#btn-msa-bak-run")) {
      api("/sync/v1/admin/backups/run", { method: "POST", body: "{}" })
        .then(() => { toast("Backup created ✓"); loadTab(state, api, rerender, "database"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    const dbDel = target.closest("[data-msa-del-bak]");
    if (dbDel) {
      if (!confirm(`Delete ${dbDel.dataset.msaDelBak}?`)) return true;
      api(`/sync/v1/admin/backups/${encodeURIComponent(dbDel.dataset.msaDelBak)}`, { method: "DELETE" })
        .then(() => { toast("Backup deleted"); loadTab(state, api, rerender, "database"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    const nd = target.closest("[data-msa-del-notif]");
    if (nd) {
      api(`/sync/v1/admin/notifications/${nd.dataset.msaDelNotif}`, { method: "DELETE" })
        .then(() => { toast("Deleted broadcast"); loadTab(state, api, rerender, "notifications"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (target.closest("#btn-msa-force-mobile")) {
      if (!confirm("Force restart all connected mobile clients? Clears ONLY cached app files — zero data loss.")) return true;
      api("/sync/v1/admin/updates/force-reload-mobile", { method: "POST", body: "{}" })
        .then(() => toast("Safe mobile client refresh queued ✓"))
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (target.closest("#btn-msa-clr-blocks")) {
      api("/sync/v1/admin/security/clear-blocks", { method: "POST", body: "{}" })
        .then(() => { toast("Auto-blocks cleared ✓"); loadTab(state, api, rerender, "security"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (target.closest("#btn-msa-audit-clear")) {
      if (!confirm("Clear all recorded audit log entries?")) return true;
      api("/sync/v1/admin/audit/clear", { method: "POST", body: "{}" })
        .then(() => { toast("Audit log cleared ✓"); loadTab(state, api, rerender, "security"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    const archDel = target.closest("[data-msa-del-arch]");
    if (archDel) {
      if (!confirm("Permanently delete this archived vault?")) return true;
      api(`/sync/v1/admin/archives/${archDel.dataset.msaDelArch}/delete`, { method: "POST", body: "{}" })
        .then(() => { toast("Archive deleted"); loadTab(state, api, rerender, "database"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (target.closest("#btn-msa-clr-logs")) {
      api("/sync/v1/admin/security/clear-logs", { method: "POST", body: JSON.stringify({ include_events: false }) })
        .then(() => { toast("Logs cleared ✓"); loadTab(state, api, rerender, "security"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    return false;
  }

  function handleChange(target, ctx) {
    const { state, api, toast, rerender } = ctx;
    if (target.id === "chk-msa-audit-enabled") {
      const en = Boolean(target.checked);
      api("/sync/v1/admin/audit/toggle", { method: "POST", body: JSON.stringify({ enabled: en }) })
        .then(() => { toast(en ? "Audit logging resumed ✓" : "Audit logging paused"); loadTab(state, api, rerender, "security"); })
        .catch((e) => { target.checked = !en; toast(e.message || "Failed", true); });
      return true;
    }
    if (target.matches && target.matches("input[data-msa-soc-set]")) {
      const key = target.dataset.msaSocSet, val = Boolean(target.checked);
      api("/sync/v1/admin/social/settings", { method: "POST", body: JSON.stringify({ [key]: val }) })
        .then(() => { toast("Saved ✓"); loadTab(state, api, rerender, "social"); })
        .catch((e) => { target.checked = !val; toast(e.message || "Failed", true); });
      return true;
    }
    if (target.matches && target.matches("input[data-msa-wl-uid]")) {
      const uid = Number(target.dataset.msaWlUid);
      const key = target.dataset.msaWlKey;
      const val = Boolean(target.checked);
      target.disabled = true;
      const req = key === "can_hunter_sync"
        ? api("/sync/v1/admin/hunter-sync/whitelist", { method: "POST", body: JSON.stringify({ user_id: uid, allowed: val }) })
        : api(`/sync/v1/admin/users/${uid}/permissions`, { method: "PUT", body: JSON.stringify({ [key]: val }) });
      req.then(() => { toast("Whitelist updated ✓"); loadTab(state, api, rerender, "whitelists"); })
        .catch((e) => { target.checked = !val; target.disabled = false; toast(e.message || "Failed", true); });
      return true;
    }
    if (target.matches && target.matches("[data-msa-role-sel]")) {
      api(`/sync/v1/admin/users/${target.dataset.msaRoleSel}/role`, { method: "PUT", body: JSON.stringify({ role: target.value }) })
        .then(() => { toast(`Role set to ${target.value}`); loadTab(state, api, rerender, "users"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    return false;
  }

  function handleSubmit(form, ctx) {
    const { state, api, toast, rerender } = ctx;
    const x = ensureStore(state);
    const fd = new FormData(form);
    if (form.id === "msa-bak-cfg-form") {
      api("/sync/v1/admin/backups/settings", { method: "PUT", body: JSON.stringify({ enabled: Boolean(fd.get("enabled")), interval_hours: Number(fd.get("interval_hours")), keep_count: Number(fd.get("keep_count")) }) })
        .then(() => { toast("Backup schedule saved ✓"); loadTab(state, api, rerender, "database"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (form.id === "msa-limits-form") {
      api("/sync/v1/admin/settings", { method: "PUT", body: JSON.stringify({ max_users: Number(fd.get("max_users")), default_quota_mb: Number(fd.get("default_quota_mb")), max_revisions: Number(fd.get("max_revisions")), max_backups_per_user: Number(fd.get("max_backups_per_user")), max_upload_mb: Number(fd.get("max_upload_mb")), public_signup_enabled: Boolean(fd.get("public_signup_enabled")), community_enabled: Boolean(fd.get("community_enabled")), auto_import_starter_courses: Boolean(fd.get("auto_import_starter_courses")), auto_sync_courses: Boolean(fd.get("auto_sync_courses")), apply_quota_to_users: Boolean(fd.get("apply_quota_to_users")) }) })
        .then(() => { toast("Limits saved ✓"); loadTab(state, api, rerender, "overview"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (form.id === "msa-role-form") {
      const body = { name: String(fd.get("name") || ""), slug: String(fd.get("slug") || ""), color: String(fd.get("color") || "#8b5cf6"), permissions: fd.getAll("perm").map(String) };
      const req = (x.editingRole && x.editingRole._isNew)
        ? api("/sync/v1/admin/roles", { method: "POST", body: JSON.stringify(body) })
        : api(`/sync/v1/admin/roles/${encodeURIComponent(x.editingRole.slug)}`, { method: "PUT", body: JSON.stringify(body) });
      req.then(() => { x.editingRole = null; toast("Role saved ✓"); loadTab(state, api, rerender, "users"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (form.id === "msa-plaid-form") {
      api("/sync/v1/admin/plaid-proxy", { method: "PUT", body: JSON.stringify({ env: String(fd.get("env") || "sandbox"), enabled: Boolean(fd.get("enabled")), allow_user_keys: Boolean(fd.get("allow_user_keys")), share_host_globally: Boolean(fd.get("share_host_globally")) }) })
        .then((r) => { x.plaid = r; toast("Plaid saved ✓"); rerender(); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (form.id === "msa-ipban-form") {
      api("/sync/v1/admin/ip-bans", { method: "POST", body: JSON.stringify({ ip_address: String(fd.get("ip_address") || ""), reason: String(fd.get("reason") || "") }) })
        .then(() => { toast("IP banned"); loadTab(state, api, rerender, "access"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (form.id === "msa-notif-form") {
      api("/sync/v1/admin/notifications", { method: "POST", body: JSON.stringify({ title: String(fd.get("title") || ""), message: String(fd.get("message") || ""), audience: String(fd.get("audience") || "all"), severity: "info" }) })
        .then(() => { toast("Broadcast sent ✓"); loadTab(state, api, rerender, "notifications"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    if (form.id === "msa-push-limits-form") {
      api("/sync/v1/admin/push-limits", { method: "PUT", body: JSON.stringify({ max_schedules_per_user: Number(fd.get("max_schedules_per_user")), max_pushes_per_user_day: Number(fd.get("max_pushes_per_user_day")) }) })
        .then(() => { toast("Push limits saved ✓"); loadTab(state, api, rerender, "notifications"); })
        .catch((e) => toast(e.message || "Failed", true));
      return true;
    }
    return false;
  }

  return { isStaff, isFullAdmin, hasPerm, getRoleLabel, loadTab, renderTabsStrip, renderSectionBody, handleClick, handleChange, handleSubmit };
})();
