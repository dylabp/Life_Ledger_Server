const PWA_VERSION = "13.10.6";
const CACHE_NAME = "lifeledger-mobile-" + PWA_VERSION;
const SHELL_ASSETS = [
  "/m/",
  "/m/index.html",
  "/m/manifest.webmanifest",
  "/m/apple-touch-icon.png",
  "/m/styles.css?v=" + PWA_VERSION,
  "/m/sync_crypto.js?v=" + PWA_VERSION,
  "/m/vault_crypto.js?v=" + PWA_VERSION,
  "/m/mail_crypto.js?v=" + PWA_VERSION,
  "/m/feature_wizards.js?v=" + PWA_VERSION,
  "/m/integrations_catalog.js?v=" + PWA_VERSION,
  "/m/about_catalog.js?v=" + PWA_VERSION,
  "/m/med_catalog.js?v=" + PWA_VERSION,
  "/m/supplement_catalog.js?v=" + PWA_VERSION,
  "/m/vehicle_catalog.js?v=" + PWA_VERSION,
  "/m/module_catalog.js?v=" + PWA_VERSION,
  "/m/contact_lens.js?v=" + PWA_VERSION,
  "/m/plugins_host.js?v=" + PWA_VERSION,
  "/m/vehicle_history_rules.js?v=" + PWA_VERSION,
  "/m/saved_suggestions.js?v=" + PWA_VERSION,
  "/m/sync_merge.js?v=" + PWA_VERSION,
  "/m/community.js?v=" + PWA_VERSION,
  "/m/syllabus_parser.js?v=" + PWA_VERSION,
  "/m/school_grades.js?v=" + PWA_VERSION,
  "/m/school_degree.js?v=" + PWA_VERSION,
  "/m/school_study.js?v=" + PWA_VERSION,
  "/m/detector_text.js?v=" + PWA_VERSION,
  "/m/dup_rules.js?v=" + PWA_VERSION,
  "/m/statement_reconcile.js?v=" + PWA_VERSION,
  "/m/plaid_rules.js?v=" + PWA_VERSION,
  "/m/cash_advance_rules.js?v=" + PWA_VERSION,
  "/m/shopping_price_rules.js?v=" + PWA_VERSION,
  "/m/effort.js?v=" + PWA_VERSION,
  "/m/trends.js?v=" + PWA_VERSION,
  "/m/quick_add.js?v=" + PWA_VERSION,
  "/m/mail_help.js?v=" + PWA_VERSION,
  "/m/bug_reporter.js?v=" + PWA_VERSION,
  "/m/dg_flight_helper.js?v=" + PWA_VERSION,
  "/m/dg_map_picker.js?v=" + PWA_VERSION,
  "/m/dg_round_app.js?v=" + PWA_VERSION,
  "/m/dev_sims.js?v=" + PWA_VERSION,
  "/m/pwa_store.js?v=" + PWA_VERSION,
  "/m/starter.js?v=" + PWA_VERSION,
  "/m/importers.js?v=" + PWA_VERSION,
  "/m/analytics.js?v=" + PWA_VERSION,
  "/m/subtabs.js?v=" + PWA_VERSION,
  "/m/server_admin_mobile.js?v=" + PWA_VERSION,
  "/m/search_catalog.js?v=" + PWA_VERSION,
  "/m/search_rank.js?v=" + PWA_VERSION,
  "/m/search_mobile.js?v=" + PWA_VERSION,
  "/m/shortcut_ingest.js?v=" + PWA_VERSION,
  "/m/shortcuts_guides.js?v=" + PWA_VERSION,
  "/m/shortcuts_hub.js?v=" + PWA_VERSION,
  "/m/setup_catalog.js?v=" + PWA_VERSION,
  "/m/setup_hub_mobile.js?v=" + PWA_VERSION,
  "/m/cycle_tracker_mobile.js?v=" + PWA_VERSION,
  "/m/diet_tracker_mobile.js?v=" + PWA_VERSION,
  "/m/file_cabinet_mobile.js?v=" + PWA_VERSION,
  "/m/workout_plans_mobile.js?v=" + PWA_VERSION,
  "/m/wrapped.js?v=" + PWA_VERSION,
  "/m/financial_plans_calc.js?v=" + PWA_VERSION,
  "/m/plan_roadmap.js?v=" + PWA_VERSION,
  "/m/financial_plans_mobile.js?v=" + PWA_VERSION,
  "/m/category_matcher.js?v=" + PWA_VERSION,
  "/m/budget_calc.js?v=" + PWA_VERSION,
  "/m/budget_xlsx.js?v=" + PWA_VERSION,
  "/m/budget_goals_mobile.js?v=" + PWA_VERSION,
  "/m/work_mobile.js?v=" + PWA_VERSION,
  "/m/app.js?v=" + PWA_VERSION,
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("lifeledger-mobile-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Never cache sync API payloads — always hit network for live encrypted sync
  if (url.pathname.startsWith("/sync/")) return;
  if (!url.pathname.startsWith("/m/")) return;
  // Private plugin scripts are never cached by the shell: always live from the server (they are not part of the app bundle)
  if (url.pathname.startsWith("/m/plugins/")) return;

  // Network-first for HTML/manifest/app shell JS & CSS so fixes land immediately on iPhone; fallback to cache offline
  if (url.pathname === "/m/" || url.pathname === "/m/index.html" || url.pathname.endsWith(".webmanifest") || url.pathname.endsWith("/app.js") || url.pathname.endsWith("/styles.css")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("/m/")))
    );
    return;
  }

  // Cache-first for versioned static assets
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});

// Ready for zero-knowledge Web Push (VAPID) wake-up payloads when sent by a push-enabled server.
// Only displays generic wake-up text — never private financial data or decryption keys.
self.addEventListener("push", (event) => {
  let payload = {
    title: "LifeLedger",
    body: "You have a new alert — open LifeLedger to view.",
    tab: "",
    url: "",
    tag: "ll-push",
    renotify: true,
    nid: 0,
  };
  try {
    const data = event.data ? event.data.json() : null;
    if (data && typeof data === "object") {
      if (data.title) payload.title = String(data.title).slice(0, 80);
      if (data.body) payload.body = String(data.body).slice(0, 200);
      if (data.tab) payload.tab = String(data.tab).slice(0, 32);
      if (data.url) {
        const u = String(data.url).slice(0, 200);
        if (u.startsWith("/m/") && !u.startsWith("//")) payload.url = u;
      }
      if (data.tag) payload.tag = String(data.tag).slice(0, 48);
      if (typeof data.renotify === "boolean") payload.renotify = data.renotify;
      const nid = Number(data.nid);
      if (Number.isInteger(nid) && nid > 0) payload.nid = nid; // server alert id: lets the app mark it read on tap
    }
  } catch {
    try {
      const txt = event.data ? event.data.text() : "";
      if (txt) payload.body = String(txt).slice(0, 200);
    } catch {}
  }
  const targetUrl = payload.url || (payload.tab ? `/m/#tab=${encodeURIComponent(payload.tab)}` : "/m/");
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/m/apple-touch-icon.png",
      badge: "/m/apple-touch-icon.png",
      tag: payload.tag || "ll-push",
      renotify: Boolean(payload.renotify),
      data: { tab: payload.tab, url: targetUrl, nid: payload.nid },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const tab = data.tab || "";
  const nid = Number(data.nid) > 0 ? Number(data.nid) : 0;
  let targetUrl = data.url || (tab ? `/m/#tab=${encodeURIComponent(tab)}` : "/m/");
  // A cold start has no page to message, so the alert id rides in the URL hash and the app marks it read on boot.
  if (nid) targetUrl += (targetUrl.includes("#") ? "&" : "#") + "nid=" + nid;
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((winList) => {
      for (const client of winList) {
        if (client.url.includes("/m/") && "focus" in client) {
          if ((tab || nid) && typeof client.postMessage === "function") {
            try { client.postMessage({ type: "ll-open-tab", tab, nid }); } catch {}
          }
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
    })
  );
});
