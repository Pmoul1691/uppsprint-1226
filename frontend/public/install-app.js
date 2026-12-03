/* "Install the app" for every UpSprint site (UpSprint, OneDay, Sober Founders,
   Fulton Grace Focus). The server adds this script with the site's name and
   icon (services/installable_apps.py). Uses the browser's own install prompt
   where it exists and shows short steps everywhere else.

   Inside the signed-in app the header renders [data-install-slot] and an
   "Install app" item in the Account menu (window.upsprintInstall), so the
   floating button only appears on pages without that header. */
(function () {
  "use strict";
  var script = document.currentScript || {};
  var data = script.dataset || {};
  var NAME = data.name || "UpSprint";
  var ICON = data.icon || "/brands/upsprint-app-192.png";
  var COLOR = data.color || "#AE4F56";
  var KEY = "app-install-dismissed-until";
  var deferred = null;
  var pill = null;

  function installed() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true;
  }
  function dismissed() {
    try { return Number(localStorage.getItem(KEY) || 0) > Date.now(); } catch (e) { return false; }
  }
  function dismiss() {
    try { localStorage.setItem(KEY, String(Date.now() + 14 * 864e5)); } catch (e) {}
    hide();
  }
  // Never on sign-in hand-offs, and never where the app header offers it.
  function pillAllowed() {
    if (/^\/(auth|join|login|signup|demo|magic)(\/|$)/.test(location.pathname)) return false;
    return !document.querySelector("[data-install-slot]");
  }

  function platform() {
    var ua = navigator.userAgent || "";
    var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (ios) return "ios";
    if (/Android/.test(ua)) return "android";
    if (/Firefox\//.test(ua)) return "firefox";
    if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua)) return "mac-safari";
    return "desktop";
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }

  function steps() {
    return {
      ios: ["Open this page in <b>Safari</b>.", "Tap the <b>Share</b> button (the square with an arrow).",
            "Choose <b>Add to Home Screen</b>, then <b>Add</b>."],
      android: ["Tap the <b>⋮</b> menu in Chrome.", "Choose <b>Install app</b> (or <b>Add to Home screen</b>).",
                "Tap <b>Install</b>."],
      "mac-safari": ["In the Safari menu bar, choose <b>File</b>.", "Choose <b>Add to Dock</b>, then <b>Add</b>."],
      firefox: ["Firefox can't install apps.", "Open " + esc(location.host) + " in <b>Chrome</b> or <b>Edge</b>, then choose <b>Install app</b> again."],
      desktop: ["In Chrome or Edge, click the <b>install icon</b> at the right end of the address bar.",
                "Or open the browser menu and choose <b>Install " + esc(NAME) + "</b>.", "Click <b>Install</b>."]
    }[platform()];
  }

  function el(tag, css, html) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function showSteps() {
    var overlay = el("div", "position:fixed;inset:0;z-index:2147483646;background:rgba(15,20,30,.45);" +
      "display:flex;align-items:flex-end;justify-content:center;padding:16px;");
    var card = el("div", "background:#fff;color:#16181d;border-radius:18px;max-width:420px;width:100%;" +
      "padding:22px;box-shadow:0 12px 40px rgba(0,0,0,.25);font:15px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Install " + NAME);
    var list = steps().map(function (s) { return "<li style='margin:6px 0'>" + s + "</li>"; }).join("");
    card.innerHTML =
      "<div style='display:flex;gap:12px;align-items:center'>" +
      "<img src='" + esc(ICON) + "' width='48' height='48' alt='' style='border-radius:12px'>" +
      "<div><div style='font-weight:700;font-size:17px'>Install " + esc(NAME) + "</div>" +
      "<div style='color:#5d6370;font-size:13px'>Open it from your desktop or home screen.</div></div></div>" +
      "<ol style='margin:14px 0 0;padding-left:20px'>" + list + "</ol>";
    var close = el("button", "margin-top:16px;width:100%;border:0;border-radius:99px;background:" + COLOR + ";color:#fff;" +
      "font-weight:600;padding:11px 16px;font-size:15px;cursor:pointer;", "Got it");
    close.type = "button";
    card.appendChild(close);
    overlay.appendChild(card);
    function shut() { overlay.remove(); document.removeEventListener("keydown", onKey); }
    function onKey(e) { if (e.key === "Escape") shut(); }
    close.onclick = shut;
    overlay.onclick = function (e) { if (e.target === overlay) shut(); };
    document.addEventListener("keydown", onKey);
    document.body.appendChild(overlay);
    close.focus();
  }

  function install() {
    if (!deferred) { showSteps(); return; }
    var prompt = deferred;
    deferred = null;
    prompt.prompt();
    prompt.userChoice.then(function (choice) {
      if (choice && choice.outcome === "accepted") { hide(); changed(); }
    }).catch(function () {});
  }

  function hide() { if (pill) { pill.remove(); pill = null; } }

  function render() {
    if (installed() || dismissed() || !pillAllowed()) { hide(); return; }
    if (pill) { place(); return; }
    if (!document.body) return;
    pill = el("div", "position:fixed;right:16px;bottom:calc(env(safe-area-inset-bottom) + 16px);z-index:2147483640;" +
      "display:flex;align-items:center;background:" + COLOR + ";color:#fff;border-radius:99px;" +
      "box-shadow:0 6px 20px rgba(0,0,0,.22);font:600 14px -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;");
    pill.setAttribute("data-testid", "install-app-pill");
    var btn = el("button", "background:none;border:0;color:inherit;font:inherit;padding:11px 6px 11px 16px;" +
      "cursor:pointer;display:flex;align-items:center;gap:8px;",
      "<svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' " +
      "stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M12 3v12m0 0-4-4m4 4 4-4M5 21h14'/></svg>" +
      "Install the app");
    btn.type = "button";
    btn.onclick = install;
    var x = el("button", "background:none;border:0;color:rgba(255,255,255,.75);font:inherit;font-size:18px;" +
      "line-height:1;padding:8px 14px 8px 8px;cursor:pointer;", "×");
    x.type = "button";
    x.setAttribute("aria-label", "Hide install button");
    x.onclick = dismiss;
    pill.appendChild(btn);
    pill.appendChild(x);
    document.body.appendChild(pill);
    place();
  }

  // On phones, sit clearly above a fixed bottom nav (its height already
  // includes the iPhone safe area). Desktop keeps the corner placement.
  var BASE_BOTTOM = "calc(env(safe-area-inset-bottom) + 16px)";
  function bottomNavHeight() {
    var navs = document.querySelectorAll("nav");
    for (var i = 0; i < navs.length; i++) {
      var n = navs[i];
      if (getComputedStyle(n).position !== "fixed") continue;
      var r = n.getBoundingClientRect();
      if (r.height > 0 && r.width > 0 && Math.abs(r.bottom - window.innerHeight) < 2) return r.height;
    }
    return 0;
  }
  function place() {
    if (!pill) return;
    var h = window.innerWidth < 1024 ? bottomNavHeight() : 0;
    pill.style.bottom = h ? (Math.ceil(h) + 12) + "px" : BASE_BOTTOM;
  }
  window.addEventListener("resize", place);

  function changed() {
    try { window.dispatchEvent(new Event("upsprint-install-change")); } catch (e) {}
  }

  // Used by the Account menu inside the app.
  window.upsprintInstall = {
    state: function () { return { ready: true, installed: installed(), name: NAME }; },
    install: install
  };

  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; render(); changed(); });
  window.addEventListener("appinstalled", function () { hide(); changed(); });
  // Single-page app: re-check when the route or the page header changes.
  ["pushState", "replaceState"].forEach(function (m) {
    var orig = history[m];
    history[m] = function () { var r = orig.apply(this, arguments); setTimeout(render, 0); return r; };
  });
  window.addEventListener("popstate", render);
  var queued = false;
  function start() {
    render();
    changed();
    new MutationObserver(function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; render(); });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
