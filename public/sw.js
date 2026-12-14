/*
 * Pulse Desk's service worker (nextlevel bet 7, 2026-12-14). Small on purpose:
 * - It keeps only the build's own hashed files under /assets/ (a 200 from this site, never a 404, an error or a
 *   redirect), so the desk starts fast from the Home Screen and a file a newer deploy removed is still there.
 * - It never touches /api/, server functions (/_serverFn), any other host (the exchanges, their live sockets and
 *   reads) or anything but a GET: the browser answers those itself, exactly as without a worker.
 * - A page is always read from the network (the bet tabs included): no page is ever kept. Only when the network
 *   fails does it answer with a plain "You are offline" page, never a stored copy of a page.
 * - The build is in its own address (/sw.js?build=<id>): a new deploy registers a new worker, which drops every
 *   cache of another build when it takes over.
 * - Push (reach, nextlevel bet 2): a push carries no payload. The worker reads /api/push-alerts with the person's own
 *   cookie (never cached: /api is never touched by the fetch handler, and the read says no-store) and shows one
 *   notification; signed out, offline or on an error it shows a plain "alerts waiting" with nothing in it.
 */
(function () {
  var params = new URL(self.location.href).searchParams;
  var BUILD = (params.get("build") || "unknown").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 40) || "unknown";
  var PREFIX = "pulse-desk-assets-";
  var CACHE = PREFIX + BUILD;
  var ORIGIN = new URL(self.location.href).origin;

  /** What the worker does with a request: "asset" (cache first), "page" (network, offline page on failure) or null. */
  function route(request) {
    if (!request || request.method !== "GET") return null;
    var url;
    try {
      url = new URL(request.url);
    } catch (e) {
      return null;
    }
    if (url.origin !== ORIGIN) return null;
    if (url.pathname.indexOf("/api/") === 0 || url.pathname.indexOf("/_serverFn") === 0 || url.pathname.indexOf("/_server") === 0) return null;
    if (request.mode === "navigate") return "page";
    if (url.pathname.indexOf("/assets/") === 0 && !url.search) return "asset";
    return null;
  }

  /** Only a whole, plain 200 from this site is kept. */
  function keepable(response) {
    return !!response && response.status === 200 && response.ok === true && response.type === "basic" && !response.redirected;
  }

  function offlinePage() {
    var html =
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      "<title>Pulse Desk: offline</title></head><body style=\"font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5\">" +
      "<h1 style=\"font-size:1.25rem\">You are offline</h1><p>Pulse Desk reads its figures from the network, and none of its pages is kept on this device, so nothing here could be shown as current. Try again when the connection is back.</p>" +
      '<p><a href="/">Try again</a></p></body></html>';
    return new Response(html, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }

  self.addEventListener("install", function () {
    self.skipWaiting();
  });

  self.addEventListener("activate", function (event) {
    event.waitUntil(
      caches
        .keys()
        .then(function (names) {
          return Promise.all(
            names
              .filter(function (n) {
                return n.indexOf(PREFIX) === 0 && n !== CACHE;
              })
              .map(function (n) {
                return caches.delete(n);
              }),
          );
        })
        .then(function () {
          return self.clients.claim();
        }),
    );
  });

  self.addEventListener("fetch", function (event) {
    var kind = route(event.request);
    if (!kind) return;
    if (kind === "page") {
      event.respondWith(
        fetch(event.request).catch(function () {
          return offlinePage();
        }),
      );
      return;
    }
    // clientwatch (2026-12-14): the cache is a speed-up, never a gate. If the cache cannot be opened or read (a
    // storage error, a quota, a cache another build left half-written), the file is read from the network as if no
    // worker were there; a failed put is ignored. Before this, any cache error failed the site's own script for good.
    event.respondWith(
      caches
        .open(CACHE)
        .then(function (cache) {
          return cache.match(event.request).then(function (hit) {
            if (hit) return hit;
            return fetch(event.request).then(function (response) {
              if (keepable(response)) {
                try {
                  cache.put(event.request, response.clone()).catch(function () {});
                } catch (e) {
                  /* not kept: served all the same */
                }
              }
              return response;
            });
          });
        })
        .catch(function () {
          return fetch(event.request);
        }),
    );
  });

  var WAITING = { title: "Pulse Desk: alerts waiting", body: "Open the desk to read them (Today, My day)." };

  /** What one push shows, from /api/push-alerts' answer (or null when it could not be read). */
  function pushView(answer) {
    var list = answer && answer.signedIn !== false && Array.isArray(answer.alerts) ? answer.alerts.filter(function (a) { return a && typeof a.title === "string"; }) : [];
    if (!list.length) return WAITING;
    if (list.length === 1) return { title: String(list[0].title).slice(0, 120), body: String(list[0].body || "").slice(0, 300) };
    return {
      title: "Pulse Desk: " + list.length + " alerts",
      body: list.slice(0, 4).map(function (a) { return String(a.title).slice(0, 80); }).join(" · "),
    };
  }

  self.addEventListener("push", function (event) {
    event.waitUntil(
      fetch("/api/push-alerts", { credentials: "same-origin", cache: "no-store" })
        .then(function (r) {
          return r && r.ok ? r.json() : null;
        })
        .catch(function () {
          return null;
        })
        .then(function (answer) {
          var v = pushView(answer);
          return self.registration.showNotification(v.title, { body: v.body, tag: "pulse-desk-alerts", renotify: true, data: { url: "/?tab=today" } });
        }),
    );
  });

  self.addEventListener("notificationclick", function (event) {
    var url = (event.notification && event.notification.data && event.notification.data.url) || "/?tab=today";
    if (event.notification && event.notification.close) event.notification.close();
    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (wins) {
        var w = wins && wins[0];
        if (w) return Promise.resolve(w.navigate ? w.navigate(url) : null).catch(function () { return null; }).then(function () { return w.focus(); });
        return self.clients.openWindow(url);
      }),
    );
  });

  self.__pulseSw = { route: route, keepable: keepable, CACHE: CACHE, pushView: pushView };
})();
