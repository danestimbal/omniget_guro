// Runs in every frame of the main window, but acts only inside the GuroHub
// teacher dashboard (https://gurohub.com) when the app itself embeds it.
// It lets the dashboard reuse the app's Firebase sign-in: the app sends the
// signed-in user, and this script stores it where the website's Firebase looks
// for a saved session (the same Firebase project and web API key), then reloads.
// Messages are accepted only from the app's own page.
(function () {
  "use strict";
  try {
    if (location.origin !== "https://gurohub.com") return;
    if (window.top === window || window.parent !== window.top) return;
  } catch (_) {
    return;
  }

  var APP_ORIGINS = ["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"];
  var DB = "firebaseLocalStorageDb";
  var STORE = "firebaseLocalStorage";
  var KEY_RE = /^firebase:authUser:[A-Za-z0-9_-]+:\[DEFAULT\]$/;

  function openDb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE, { keyPath: "fbase_key" });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function run(mode, action) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, mode);
        var out = action(tx.objectStore(STORE));
        tx.oncomplete = function () { db.close(); resolve(out && out.result); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      });
    });
  }

  function tell(message) {
    for (var i = 0; i < APP_ORIGINS.length; i++) {
      try { window.parent.postMessage(message, APP_ORIGINS[i]); } catch (_) {}
    }
  }

  function report(key) {
    run("readonly", function (s) { return s.get(key); })
      .then(function (row) {
        var uid = row && row.value && typeof row.value.uid === "string" ? row.value.uid : null;
        tell({ type: "gurohub-frame-state", uid: uid });
      })
      .catch(function () { tell({ type: "gurohub-frame-state", uid: null, error: true }); });
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent || APP_ORIGINS.indexOf(event.origin) === -1) return;
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === "gurohub-desktop-back") { history.back(); return; }
    if (data.type === "gurohub-desktop-reload") { location.reload(); return; }
    if (data.type === "gurohub-desktop-url") { tell({ type: "gurohub-frame-url", href: location.href }); return; }
    if (typeof data.key !== "string" || !KEY_RE.test(data.key)) return;

    if (data.type === "gurohub-desktop-hello") {
      report(data.key);
    } else if (data.type === "gurohub-desktop-session") {
      var user = data.user;
      if (!user || typeof user !== "object" || typeof user.uid !== "string") return;
      run("readwrite", function (s) { return s.put({ fbase_key: data.key, value: user }); })
        .then(function () { location.reload(); })
        .catch(function () { tell({ type: "gurohub-frame-state", uid: null, error: true }); });
    } else if (data.type === "gurohub-desktop-signout") {
      run("readwrite", function (s) { return s.delete(data.key); })
        .then(function () { location.reload(); })
        .catch(function () {});
    }
  });
})();
