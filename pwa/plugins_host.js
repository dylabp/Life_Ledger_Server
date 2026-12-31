/* LifeLedger private plugin host (API v1), shared by the desktop app and the mobile PWA.
 *
 * Core ships only this host. Plugins live outside git (see docs/PLUGINS.md): a plugin's script calls
 *   window.LL_PLUGINS.register({ id, render(host, ctx), renderSettings?(host, ctx), onHide?() })
 * and only ever talks to the app through `ctx` (api, serverApi, settings, toast, h, theme, version).
 * Everything is off until the user turns plugins on; one failing plugin never affects another.
 * Pure browser code, no deps. The platform wires itself in with LL_PLUGINS.configure({...}).
 */
(function (root) {
  "use strict";

  var ID_RE = /^[a-z][a-z0-9_]{1,31}$/;
  var defs = {};      // id -> registered definition
  var list = [];      // manifests from the backend (/api/plugins or /sync/v1/plugins)
  var env = {};       // platform glue
  var loading = {};   // "kind:id" -> Promise

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  /** Tiny element helper for plugin views: h("div", {class:"x", onclick: fn}, "text", childNode, ...) */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? "" : String(v));
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      el.appendChild(c && c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  function find(id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }

  var P = {
    API: 1,
    esc: esc,
    h: h,

    configure: function (e) { env = Object.assign(env, e || {}); },
    register: function (def) {
      if (!def || !ID_RE.test(String(def.id || "")) || typeof def.render !== "function") return false;
      defs[def.id] = def;
      return true;
    },
    setList: function (arr) { list = Array.isArray(arr) ? arr.filter(function (m) { return m && ID_RE.test(String(m.id || "")); }) : []; },
    list: function () { return list.slice(); },
    get: find,
    def: function (id) { return defs[id] || null; },
    isView: function (view) { return typeof view === "string" && view.indexOf("plugin:") === 0 && ID_RE.test(view.slice(7)); },
    idOf: function (view) { return String(view || "").replace(/^plugin:/, ""); },

    /** Usable plugins for this platform ("desktop" | "mobile"): on, valid and shipping a script for it. */
    active: function (kind) {
      return list.filter(function (m) { return m.enabled !== false && m.status === "ok" && m[kind] && m[kind].script; });
    },

    /** Home / top-bar / dock entries in the shape of views.js SIMPLE_APPS. */
    appsFor: function () {
      return P.active("desktop").filter(function (m) { return m.desktop.home_tile !== false || m.desktop.sidebar; }).map(function (m) {
        return { view: "plugin:" + m.id, label: m.name, icon: m.icon || "🔌", grad: "linear-gradient(135deg,#64748b,#334155)", _plugin: true, _tile: m.desktop.home_tile !== false, _sidebar: m.desktop.sidebar === true };
      });
    },

    ctx: function (id) {
      var m = find(id) || { id: id };
      var key = function (k) { return "plugin." + id + "." + k; };
      return {
        id: id,
        version: env.version || "",
        platform: env.platform || "desktop",
        theme: function () { return env.theme ? env.theme() : {}; },
        toast: function (msg, isErr) { if (env.toast) env.toast(msg, !!isErr); },
        h: h,
        esc: esc,
        // The plugin's own backend: /api/plugins/<id>/<path> (desktop) or /sync/v1/plugins/<id>/<path> (phone).
        api: function (path, opts) { return env.pluginApi(id, String(path || "").replace(/^\/+/, ""), opts || {}); },
        // Desktop only: the plugin's routes on the sync server, through the existing blind relay.
        serverApi: function (path, opts) { return env.serverApi ? env.serverApi(id, String(path || "").replace(/^\/+/, ""), opts || {}) : Promise.reject(new Error("No sync server on this device")); },
        settings: {
          get: function (k, dflt) { var v = env.getSetting ? env.getSetting(key(k)) : null; return v == null || v === "" ? dflt : v; },
          set: function (k, v) { return env.setSetting ? env.setSetting(key(k), String(v)) : Promise.resolve(); },
        },
        manifest: m,
      };
    },

    /** Load one plugin's UI script once. Resolves true when it registered, false on any problem. */
    load: function (id, kind) {
      var m = find(id), k = kind + ":" + id;
      if (defs[id]) return Promise.resolve(true);
      if (!m || !m[kind] || !m[kind].script || !env.scriptPrefix) return Promise.resolve(false);
      if (loading[k]) return loading[k];
      loading[k] = new Promise(function (resolve) {
        var s = document.createElement("script");
        var done = function (ok) { clearTimeout(t); resolve(ok && !!defs[id]); };
        var t = setTimeout(function () { done(false); }, 10000);
        s.onload = function () { done(true); };
        s.onerror = function () { done(false); };
        s.src = env.scriptPrefix + id + "/" + m[kind].script + "?v=" + encodeURIComponent(env.version || "");
        document.head.appendChild(s);
      });
      return loading[k];
    },
    loadAll: function (kind) { return Promise.all(P.active(kind).map(function (m) { return P.load(m.id, kind); })); },

    _shown: null,
    /** Render a plugin's view into `host`. Any error stays inside the plugin's box. */
    renderView: function (host, id, kind) {
      P.hide();
      host.innerHTML = "";
      var m = find(id);
      if (!m || m.enabled === false || m.status !== "ok") {
        host.appendChild(h("div", { class: "card" }, h("p", { class: "muted" }, "This plugin is not available. Turn it on under Settings → General & Hub → Plugins.")));
        return Promise.resolve(false);
      }
      host.appendChild(h("div", { class: "muted" }, "Loading " + m.name + "…"));
      return P.load(id, kind || "desktop").then(function (ok) {
        host.innerHTML = "";
        if (!ok) { host.appendChild(h("div", { class: "card" }, h("p", { class: "muted" }, m.name + " could not be loaded. Check the plugin's script in your plugins folder."))); return false; }
        try {
          P._shown = id;
          var r = defs[id].render(host, P.ctx(id));
          return Promise.resolve(r).then(function () { return true; }, function (e) { P._fail(host, m, e); return false; });
        } catch (e) { P._fail(host, m, e); return false; }
      });
    },
    _fail: function (host, m, e) {
      if (typeof console !== "undefined") console.warn("[plugin " + m.id + "]", e);
      host.innerHTML = "";
      host.appendChild(h("div", { class: "card" }, h("p", { class: "muted" }, m.name + " hit an error and was stopped. Other apps are unaffected.")));
    },
    /** Called when the user leaves a plugin view. */
    hide: function () {
      var id = P._shown; P._shown = null;
      if (id && defs[id] && typeof defs[id].onHide === "function") { try { defs[id].onHide(); } catch (_) { /* contained */ } }
    },

    /** Settings → General & Hub → Plugins card: master switch, per-plugin switches, status, plugin panels. */
    mountSettingsCard: function (el, opts) {
      opts = opts || {};
      var master = !!opts.master;
      var kind = opts.kind || "desktop";
      var rows = list.map(function (m) {
        var bad = m.status !== "ok";
        var tags = [];
        if (m[kind] && m[kind].script) tags.push(kind === "desktop" ? "desktop view" : "phone view");
        if (m.has_app_api && kind === "desktop") tags.push("local routes");
        if (m.has_server_api) tags.push("server routes");
        if (m.desktop && m.desktop.settings_panel && defs[m.id] && defs[m.id].renderSettings) tags.push("settings");
        return '<div class="plugin-row" data-plugin-row="' + esc(m.id) + '" style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-top:8px">' +
          '<label class="checkbox-row" style="font-weight:600"><input type="checkbox" data-plugin-toggle="' + esc(m.id) + '" ' + (m.enabled ? "checked" : "") + (bad || !master ? " disabled" : "") + ' /> ' +
          esc(m.icon || "🔌") + " " + esc(m.name) + "</label>" +
          '<div class="muted" style="font-size:12px;margin:2px 0 0 26px">' + esc(m.description || "") + (tags.length ? (m.description ? " · " : "") + esc(tags.join(", ")) : "") + "</div>" +
          (bad ? '<div style="color:var(--red);font-size:12px;margin:4px 0 0 26px">Not usable: ' + esc(m.error || "invalid plugin") + "</div>" : "") +
          (m.app_api_error ? '<div style="color:var(--red);font-size:12px;margin:4px 0 0 26px">Last error: ' + esc(m.app_api_error) + "</div>" : "") +
          '<div data-plugin-panel="' + esc(m.id) + '" style="margin:6px 0 0 26px"></div></div>';
      }).join("");
      el.innerHTML =
        '<div class="card-header" style="flex-wrap:wrap;gap:10px"><div><div class="card-title">🔌 Plugins</div>' +
        '<div class="card-subtitle">Plugins are your own private add-ons (a custom app, a link to something on your home network). They live in a folder outside LifeLedger, so updates never touch them and they are never published. Turning one off only hides it; its data stays. Off by default.</div></div></div>' +
        '<label class="checkbox-row" style="font-weight:600;margin-top:8px"><input type="checkbox" data-plugins-master ' + (master ? "checked" : "") + ' /> Allow plugins on this device</label>' +
        (list.length ? rows : (kind === "desktop"
          ? '<p class="muted" style="margin:10px 0 0">No plugins found yet. Put a plugin folder in your plugins folder (set <code>LIFELEDGER_PLUGINS_DIR</code>, or use a <code>plugins/</code> folder next to the app), then reopen this page. See <code>docs/PLUGINS.md</code>.</p>'
          : '<p class="muted" style="margin:10px 0 0">No plugins found. Phone plugins live in the plugins folder of your sync server (<code>SYNC_PLUGINS_DIR</code>). See <code>docs/PLUGINS.md</code>.</p>'));
      var save = function (patch) { return Promise.resolve(opts.save && opts.save(patch)); };
      var enabledIds = function () { return list.filter(function (m) { return m.enabled; }).map(function (m) { return m.id; }); };
      var mc = el.querySelector("[data-plugins-master]");
      if (mc) mc.onchange = function () { save({ feature_plugins_enabled: mc.checked ? "true" : "false" }); };
      el.querySelectorAll("[data-plugin-toggle]").forEach(function (chk) {
        chk.onchange = function () {
          var ids = enabledIds().filter(function (i) { return i !== chk.dataset.pluginToggle; });
          if (chk.checked) ids.push(chk.dataset.pluginToggle);
          save({ plugins_enabled_json: JSON.stringify(ids) });
        };
      });
      // Plugin-owned settings panels (only for enabled, loaded plugins; each is contained)
      list.forEach(function (m) {
        if (kind !== "desktop" || !m.enabled || m.status !== "ok" || !(m.desktop && m.desktop.settings_panel)) return;
        var slot = el.querySelector('[data-plugin-panel="' + m.id + '"]');
        if (!slot) return;
        P.load(m.id, kind).then(function (ok) {
          if (!ok || !defs[m.id] || typeof defs[m.id].renderSettings !== "function") return;
          try { var r = defs[m.id].renderSettings(slot, P.ctx(m.id)); if (r && r.catch) r.catch(function () {}); } catch (_) { slot.textContent = "Settings panel failed."; }
        });
      });
    },
  };

  root.LL_PLUGINS = P;
})(typeof window !== "undefined" ? window : this);
