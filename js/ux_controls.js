/* Pharmacist PYQ Project — UX Controls (UX-1)
 * Manages 3-way Reading Theme (light / dark / sepia), 3-way Reading Font Scale (sm / md / lg),
 * Reading Comfort Bar inside .top-actions, GPU-composited toast notifications,
 * boot splash dismissal, and idle sidecar pre-warming.
 * 100% offline-first, ES5-compatible, file://-compatible.
 */
(function () {
  "use strict";

  var THEME_KEY = "pyq_theme_v2";
  var FONT_KEY = "pyq_font_v1";
  var LEGACY_PREFS_KEY = "pyq_prefs_v2";
  var VALID_THEMES = { light: true, dark: true, sepia: true };
  var VALID_FONTS = { sm: true, md: true, lg: true };

  function normalizeTheme(val) {
    var s = String(val === undefined || val === null ? "" : val).replace(/^\s+|\s+$/g, "").toLowerCase();
    return VALID_THEMES[s] ? s : "light";
  }

  function normalizeFontSize(val) {
    var s = String(val === undefined || val === null ? "" : val).replace(/^\s+|\s+$/g, "").toLowerCase();
    return VALID_FONTS[s] ? s : "md";
  }

  function safeGet(key) {
    try { return (typeof window !== "undefined" && window.localStorage) ? window.localStorage.getItem(key) : null; }
    catch (e) { return null; }
  }

  function safeSet(key, val) {
    try { if (typeof window !== "undefined" && window.localStorage) window.localStorage.setItem(key, String(val)); }
    catch (e) {}
  }

  function detectInitialTheme() {
    var saved = safeGet(THEME_KEY);
    if (saved && VALID_THEMES[saved.toLowerCase()]) return normalizeTheme(saved);
    /* Migrate legacy pyq_prefs_v2 dark/light preference cleanly */
    var legacy = safeGet(LEGACY_PREFS_KEY);
    if (legacy) {
      try {
        var obj = JSON.parse(legacy);
        if (obj && obj.theme && VALID_THEMES[String(obj.theme).toLowerCase()]) {
          return normalizeTheme(obj.theme);
        }
      } catch (e) {}
    }
    if (typeof document !== "undefined" && document.body && document.body.classList && document.body.classList.contains("theme-dark")) {
      return "dark";
    }
    try {
      if (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
        return "dark";
      }
    } catch (e) {}
    return "light";
  }

  function detectInitialFont() {
    var saved = safeGet(FONT_KEY);
    if (saved && VALID_FONTS[saved.toLowerCase()]) return normalizeFontSize(saved);
    return "md";
  }

  function updateActiveButtons() {
    if (typeof document === "undefined" || !document.querySelectorAll) return;
    var curT = document.documentElement ? document.documentElement.getAttribute("data-theme") : "light";
    var curF = document.documentElement ? document.documentElement.getAttribute("data-font") : "md";
    var tBtns = document.querySelectorAll("[data-ux-theme]");
    for (var i = 0; i < tBtns.length; i++) {
      var tb = tBtns[i];
      var tActive = tb.getAttribute("data-ux-theme") === curT;
      tb.setAttribute("aria-pressed", tActive ? "true" : "false");
      if (tb.classList) tb.classList.toggle("active", tActive);
    }
    var fBtns = document.querySelectorAll("[data-ux-font]");
    for (var j = 0; j < fBtns.length; j++) {
      var fb = fBtns[j];
      var fActive = fb.getAttribute("data-ux-font") === curF;
      fb.setAttribute("aria-pressed", fActive ? "true" : "false");
      if (fb.classList) fb.classList.toggle("active", fActive);
    }
  }

  function applyTheme(theme, persist) {
    var t = normalizeTheme(theme);
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.setAttribute("data-theme", t);
      if (document.body && document.body.classList) {
        document.body.classList.toggle("theme-dark", t === "dark");
      }
      var meta = document.querySelector ? document.querySelector('meta[name="theme-color"]') : null;
      if (meta && meta.setAttribute) {
        meta.setAttribute("content", t === "dark" ? "#0f131a" : (t === "sepia" ? "#f6f1e7" : "#1f4ed8"));
      }
    }
    if (persist !== false) safeSet(THEME_KEY, t);
    updateActiveButtons();
    return t;
  }

  function applyFontSize(size, persist) {
    var f = normalizeFontSize(size);
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.setAttribute("data-font", f);
    }
    if (persist !== false) safeSet(FONT_KEY, f);
    updateActiveButtons();
    return f;
  }

  function getToastWrap() {
    if (typeof document === "undefined" || !document.body) return null;
    var wrap = document.getElementById("ux-toast-wrap");
    if (!wrap && document.createElement) {
      wrap = document.createElement("div");
      wrap.id = "ux-toast-wrap";
      wrap.className = "ux-toast-wrap";
      wrap.setAttribute("aria-live", "polite");
      document.body.appendChild(wrap);
    }
    return wrap;
  }

  function toast(message, kind) {
    var msg = String(message === undefined || message === null ? "" : message);
    var k = (kind === "success" || kind === "warn") ? kind : "info";
    var wrap = getToastWrap();
    if (!wrap || !document.createElement) return { message: msg, kind: k, shown: false };

    while (wrap.children && wrap.children.length >= 3 && wrap.removeChild) {
      wrap.removeChild(wrap.children[0]);
    }
    var item = document.createElement("div");
    item.className = "ux-toast " + k;
    item.setAttribute("role", "status");
    item.textContent = msg;
    wrap.appendChild(item);

    setTimeout(function () {
      if (item.classList) item.classList.add("show");
    }, 10);

    setTimeout(function () {
      if (item.classList) item.classList.remove("show");
      setTimeout(function () {
        if (item.parentNode && item.parentNode.removeChild) {
          item.parentNode.removeChild(item);
        }
      }, 220);
    }, 2600);

    return { message: msg, kind: k, shown: true };
  }

  function dismissSplash() {
    if (typeof document === "undefined") return false;
    var splash = document.getElementById("pyq-boot-splash") || document.getElementById("startup-banner");
    if (!splash) return false;
    if (splash.classList) splash.classList.add("ux-splash-out");
    setTimeout(function () {
      if (splash.parentNode && splash.parentNode.removeChild) {
        splash.parentNode.removeChild(splash);
      }
    }, 240);
    return true;
  }

  function hasScriptSrc(src) {
    if (typeof document === "undefined" || !document.querySelectorAll) return false;
    var scripts = document.querySelectorAll("script[src]");
    for (var i = 0; i < scripts.length; i++) {
      if (scripts[i].getAttribute && scripts[i].getAttribute("src") === src) return true;
    }
    return false;
  }

  function prewarmSidecars() {
    if (typeof document === "undefined" || !document.head || !document.createElement) return [];
    var loaded = [];
    var targets = [
      ["data/examiner_playbook.js", function () { return typeof window !== "undefined" && !!window.PYQ_EXAMINER_PLAYBOOK; }],
      ["js/search_index.js", function () { return typeof window !== "undefined" && !!window.PYQ_SEARCH_INDEX; }]
    ];
    for (var i = 0; i < targets.length; i++) {
      var src = targets[i][0];
      var isReady = targets[i][1];
      if (isReady() || hasScriptSrc(src)) continue;
      try {
        var sc = document.createElement("script");
        sc.src = src;
        sc.async = true;
        document.head.appendChild(sc);
        loaded.push(src);
      } catch (e) {}
    }
    return loaded;
  }

  function scheduleIdlePrewarm() {
    if (typeof window === "undefined") return "skipped";
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(function () { prewarmSidecars(); }, { timeout: 2500 });
      return "idle";
    }
    setTimeout(function () { prewarmSidecars(); }, 1200);
    return "timeout";
  }

  function mountComfortBar() {
    if (typeof document === "undefined" || !document.querySelector || !document.createElement) return false;
    var actions = document.querySelector(".top-actions");
    if (!actions || document.getElementById("ux-comfort-bar")) return false;

    var bar = document.createElement("div");
    bar.id = "ux-comfort-bar";
    bar.className = "ux-comfort-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Reading comfort controls");

    var tGroup = document.createElement("div");
    tGroup.className = "ux-pill-group";
    tGroup.setAttribute("role", "group");
    tGroup.setAttribute("aria-label", "Color theme");
    var themes = [
      ["light", "\u2600\uFE0F", "Light theme"],
      ["dark", "\uD83C\uDF19", "Dark theme"],
      ["sepia", "\uD83D\uDCDC", "Warm Sepia theme"]
    ];
    themes.forEach(function (pair) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ux-pill";
      btn.setAttribute("data-ux-theme", pair[0]);
      btn.setAttribute("aria-label", pair[2]);
      btn.setAttribute("title", pair[2]);
      btn.textContent = pair[1];
      btn.addEventListener("click", function () {
        applyTheme(pair[0], true);
        toast(pair[2] + " enabled", "info");
      });
      tGroup.appendChild(btn);
    });

    var fGroup = document.createElement("div");
    fGroup.className = "ux-pill-group";
    fGroup.setAttribute("role", "group");
    fGroup.setAttribute("aria-label", "Reading font size");
    var fonts = [
      ["sm", "A-", "Small font"],
      ["md", "A", "Medium font"],
      ["lg", "A+", "Large font"]
    ];
    fonts.forEach(function (pair) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ux-pill";
      btn.setAttribute("data-ux-font", pair[0]);
      btn.setAttribute("aria-label", pair[2]);
      btn.setAttribute("title", pair[2]);
      btn.textContent = pair[1];
      btn.addEventListener("click", function () {
        applyFontSize(pair[0], true);
        toast(pair[2] + " enabled", "info");
      });
      fGroup.appendChild(btn);
    });

    bar.appendChild(tGroup);
    bar.appendChild(fGroup);
    actions.insertBefore(bar, actions.firstChild || null);
    if (document.body && document.body.classList) document.body.classList.add("ux-comfort-ready");
    updateActiveButtons();
    return true;
  }

  function boot() {
    applyTheme(detectInitialTheme(), false);
    applyFontSize(detectInitialFont(), false);
    mountComfortBar();
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading" && document.addEventListener) {
      document.addEventListener("DOMContentLoaded", boot);
    } else {
      boot();
    }
  }

  if (typeof window !== "undefined") {
    window.PYQ_UX = {
      THEME_KEY: THEME_KEY,
      FONT_KEY: FONT_KEY,
      normalizeTheme: normalizeTheme,
      normalizeFontSize: normalizeFontSize,
      applyTheme: applyTheme,
      applyFontSize: applyFontSize,
      toast: toast,
      dismissSplash: dismissSplash,
      scheduleIdlePrewarm: scheduleIdlePrewarm,
      mountComfortBar: mountComfortBar
    };
  }
})();
