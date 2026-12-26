/* Pharmacist PYQ Project — UX Controls (UX-1 + UX-2)
 * Manages:
 *  - 3-way Reading Theme (light / dark / sepia) + S/M/L Reading Font Scale
 *  - Reading Comfort Bar + Jump trigger inside .top-actions
 *  - Native Android Bottom Navigation Dock (< 768px) + More slide-up sheet
 *  - Distraction-Free Focus Mode (html[data-focus="on"] + floating Exit Focus pill)
 *  - Quick Command Palette (Ctrl+K / Cmd+K / mobile tap) with live playbook shortcuts
 *  - GPU-composited toast notifications, boot splash dismissal & idle pre-warm
 * 100% offline-first, ES5-compatible, file://-compatible.
 */
(function () {
  "use strict";

  var THEME_KEY = "pyq_theme_v2";
  var FONT_KEY = "pyq_font_v1";
  var LEGACY_PREFS_KEY = "pyq_prefs_v2";
  var VALID_THEMES = { light: true, dark: true, sepia: true };
  var VALID_FONTS = { sm: true, md: true, lg: true };
  var THEME_ORDER = ["light", "dark", "sepia"];
  var MORE_PAGES = { written: true, audit: true, syllabus: true };

  var hostRef = {};
  var currentDockPage = "practice";
  var kbdBound = false;
  var paletteState = { open: false, activeIdx: 0, items: [], query: "" };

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

  function cycleTheme() {
    var cur = (typeof document !== "undefined" && document.documentElement)
      ? normalizeTheme(document.documentElement.getAttribute("data-theme"))
      : "light";
    var next = THEME_ORDER[(THEME_ORDER.indexOf(cur) + 1) % THEME_ORDER.length];
    applyTheme(next, true);
    toast((next === "sepia" ? "Warm Sepia" : next.charAt(0).toUpperCase() + next.slice(1)) + " theme enabled", "info");
    return next;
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

    setTimeout(function () { if (item.classList) item.classList.add("show"); }, 10);
    setTimeout(function () {
      if (item.classList) item.classList.remove("show");
      setTimeout(function () {
        if (item.parentNode && item.parentNode.removeChild) item.parentNode.removeChild(item);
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
      if (splash.parentNode && splash.parentNode.removeChild) splash.parentNode.removeChild(splash);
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

  /* ---------- UX-2: Pure Dock Config & Command Filter ---------- */
  function getDockConfig() {
    return {
      primary: [
        { id: "practice", label: "Practice", icon: "\uD83D\uDCDD" },
        { id: "examiner", label: "Examiner", icon: "\uD83E\uDDEA" },
        { id: "mock", label: "Mock", icon: "\u23F1\uFE0F" },
        { id: "progress", label: "Progress", icon: "\uD83D\uDCCA" }
      ],
      more: [
        { id: "written", label: "Written & Skill Lab", type: "page", icon: "\u270D\uFE0F" },
        { id: "audit", label: "Audit", type: "page", icon: "\uD83D\uDD0D" },
        { id: "syllabus", label: "Syllabus", type: "page", icon: "\uD83D\uDCDA" },
        { id: "focus", label: "Focus Mode", type: "action", icon: "\uD83C\uDFAF" },
        { id: "palette", label: "Quick Jump (Ctrl+K)", type: "action", icon: "\u26A1" },
        { id: "backup", label: "Export Backup", type: "action", icon: "\uD83D\uDCBE" }
      ]
    };
  }

  function filterCommands(commands, query) {
    var list = Array.isArray(commands) ? commands : [];
    var q = String(query === undefined || query === null ? "" : query).replace(/^\s+|\s+$/g, "").toLowerCase();
    if (!q) return list.slice();
    var terms = q.split(/\s+/);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var cmd = list[i];
      if (!cmd) continue;
      var kw = Array.isArray(cmd.keywords) ? cmd.keywords.join(" ") : String(cmd.keywords || "");
      var hay = (String(cmd.label || "") + " " + String(cmd.group || "") + " " + String(cmd.subtitle || "") + " " + kw).toLowerCase();
      var ok = true;
      for (var t = 0; t < terms.length; t++) {
        if (hay.indexOf(terms[t]) === -1) { ok = false; break; }
      }
      if (ok) out.push(cmd);
    }
    return out;
  }

  /* ---------- UX-2: Distraction-Free Focus Mode ---------- */
  function ensureFocusExitPill() {
    if (typeof document === "undefined" || !document.body || !document.createElement) return null;
    var pill = document.getElementById("ux-focus-exit");
    if (!pill) {
      pill = document.createElement("button");
      pill.id = "ux-focus-exit";
      pill.type = "button";
      pill.className = "ux-focus-exit";
      pill.setAttribute("aria-label", "Exit distraction-free focus mode");
      pill.textContent = "Exit Focus (Esc)";
      pill.addEventListener("click", function () { setFocusMode(false); });
      document.body.appendChild(pill);
    }
    return pill;
  }

  function setFocusMode(on) {
    var enable = !!on;
    if (typeof document !== "undefined" && document.documentElement) {
      if (enable) {
        document.documentElement.setAttribute("data-focus", "on");
        ensureFocusExitPill();
      } else if (document.documentElement.removeAttribute) {
        document.documentElement.removeAttribute("data-focus");
      } else {
        document.documentElement.setAttribute("data-focus", "");
      }
    }
    return enable;
  }

  function toggleFocusMode() {
    var isOn = (typeof document !== "undefined" && document.documentElement)
      ? (document.documentElement.getAttribute("data-focus") === "on")
      : false;
    var next = setFocusMode(!isOn);
    toast(next ? "Focus mode ON \u2014 press Esc or tap Exit Focus" : "Focus mode OFF", "info");
    return next;
  }

  /* ---------- UX-2: Native Android Bottom Dock + More Sheet ---------- */
  function closeMoreSheet() {
    if (typeof document === "undefined") return;
    var bd = document.getElementById("ux-more-backdrop");
    if (bd && bd.classList) bd.classList.remove("open");
  }

  function openMoreSheet() {
    if (typeof document === "undefined" || !document.body || !document.createElement) return;
    var bd = document.getElementById("ux-more-backdrop");
    if (!bd) {
      bd = document.createElement("div");
      bd.id = "ux-more-backdrop";
      bd.className = "ux-more-backdrop";
      bd.addEventListener("click", function (ev) { if (ev.target === bd) closeMoreSheet(); });

      var sheet = document.createElement("div");
      sheet.className = "ux-more-sheet";
      sheet.setAttribute("role", "dialog");
      sheet.setAttribute("aria-modal", "true");
      sheet.setAttribute("aria-label", "More navigation and tools");

      var head = document.createElement("div");
      head.className = "ux-more-head";
      var ttl = document.createElement("strong");
      ttl.textContent = "More Tools & Views";
      var cls = document.createElement("button");
      cls.type = "button";
      cls.className = "ux-pill";
      cls.textContent = "\u2715";
      cls.setAttribute("aria-label", "Close menu");
      cls.addEventListener("click", closeMoreSheet);
      head.appendChild(ttl);
      head.appendChild(cls);
      sheet.appendChild(head);

      var cfg = getDockConfig();
      var grid = document.createElement("div");
      grid.className = "ux-more-grid";
      cfg.more.forEach(function (item) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "ux-more-item";
        b.textContent = item.icon + " " + item.label;
        b.addEventListener("click", function () {
          closeMoreSheet();
          if (item.type === "page") {
            if (hostRef.showPage) hostRef.showPage(item.id);
          } else if (item.id === "focus") {
            toggleFocusMode();
          } else if (item.id === "palette") {
            openPalette();
          } else if (item.id === "backup") {
            if (hostRef.exportBackup) hostRef.exportBackup();
          }
        });
        grid.appendChild(b);
      });
      sheet.appendChild(grid);
      bd.appendChild(sheet);
      document.body.appendChild(bd);
    }
    if (bd.classList) bd.classList.add("open");
  }

  function syncActivePage(pageId) {
    currentDockPage = String(pageId || "practice");
    if (typeof document === "undefined" || !document.querySelectorAll) return;
    var dockBtns = document.querySelectorAll("[data-ux-dock]");
    var isMore = !!MORE_PAGES[currentDockPage];
    for (var i = 0; i < dockBtns.length; i++) {
      var btn = dockBtns[i];
      var id = btn.getAttribute("data-ux-dock");
      var active = (id === currentDockPage) || (id === "more" && isMore);
      if (btn.classList) btn.classList.toggle("active", active);
      if (active) btn.setAttribute("aria-current", "page");
      else if (btn.removeAttribute) btn.removeAttribute("aria-current");
    }
  }

  function mountMobileDock(host) {
    if (host && typeof host === "object") hostRef = host;
    if (typeof document === "undefined" || !document.body || !document.createElement) return false;
    if (document.getElementById("ux-bottom-dock")) {
      syncActivePage(hostRef.getActivePage ? hostRef.getActivePage() : currentDockPage);
      return true;
    }

    var dock = document.createElement("nav");
    dock.id = "ux-bottom-dock";
    dock.className = "ux-bottom-dock";
    dock.setAttribute("aria-label", "Mobile bottom navigation");

    var cfg = getDockConfig();
    cfg.primary.forEach(function (item) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ux-dock-btn";
      b.setAttribute("data-ux-dock", item.id);
      b.innerHTML = "<span class=\"ux-dock-ic\" aria-hidden=\"true\">" + item.icon + "</span><span class=\"ux-dock-lbl\">" + item.label + "</span>";
      b.addEventListener("click", function () {
        closeMoreSheet();
        if (hostRef.showPage) hostRef.showPage(item.id);
        syncActivePage(item.id);
      });
      dock.appendChild(b);
    });

    var moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "ux-dock-btn";
    moreBtn.setAttribute("data-ux-dock", "more");
    moreBtn.innerHTML = "<span class=\"ux-dock-ic\" aria-hidden=\"true\">\u2630</span><span class=\"ux-dock-lbl\">More</span>";
    moreBtn.addEventListener("click", openMoreSheet);
    dock.appendChild(moreBtn);

    document.body.appendChild(dock);
    if (document.body.classList) document.body.classList.add("ux-has-dock");
    syncActivePage(hostRef.getActivePage ? hostRef.getActivePage() : currentDockPage);
    return true;
  }

  /* ---------- UX-2: Quick Command Palette (Ctrl+K / Mobile Tap) ---------- */
  function buildPaletteCommands() {
    var goPage = function (pid) { return function () { if (hostRef.showPage) hostRef.showPage(pid); }; };
    var cmds = [
      { id: "p-practice", group: "Pages", label: "Practice Bank", keywords: "mcq questions bank", run: goPage("practice") },
      { id: "p-examiner", group: "Pages", label: "Examiner Intelligence Lab", keywords: "framing traps playbook", run: goPage("examiner") },
      { id: "p-mock", group: "Pages", label: "Mock Tests", keywords: "exam timer test", run: goPage("mock") },
      { id: "p-progress", group: "Pages", label: "Progress & Smart Session", keywords: "telemetry stats retest", run: goPage("progress") },
      { id: "p-written", group: "Pages", label: "Written & Skill Lab", keywords: "nit descriptive skill stations", run: goPage("written") },
      { id: "p-audit", group: "Pages", label: "Audit Ledger", keywords: "flags key mismatch conflicts", run: goPage("audit") },
      { id: "p-syllabus", group: "Pages", label: "Syllabus & PYQ Analytics", keywords: "topics weightage", run: goPage("syllabus") },

      { id: "w-smart", group: "Workflows", label: "Today\u2019s Smart Session", subtitle: "Open Progress daily mix", keywords: "daily retest mixed session", run: goPage("progress") },
      { id: "w-nit", group: "Workflows", label: "NIT 120-Min Full Exam Sim", subtitle: "40\u00d71 + 5\u00d72 + 4\u00d75 + 3\u00d710", keywords: "nit puducherry 2027 simulator full dress", run: function () { if (hostRef.showPage) hostRef.showPage("written"); toast("Select '120-Min Full Exam Sim' tab inside Written & Skill Lab.", "info"); } },
      { id: "w-mtf", group: "Workflows", label: "Match-the-Following Lab", subtitle: "Tab 6: Golden Column & Anchor Math", keywords: "mtf match list column golden", run: function () { if (hostRef.showPage) hostRef.showPage("examiner"); toast("Open tab '6. Match-the-Following Lab'.", "info"); } },
      { id: "w-fs", group: "Workflows", label: "Formulas & Schedules (Tab 7)", subtitle: "Equations, D&C Acts & Rapid Drills", keywords: "formula schedule dose act", run: function () { if (hostRef.showPage) hostRef.showPage("examiner"); toast("Open tab '7. Formulas & Schedules'.", "info"); } },
      { id: "w-booster", group: "Workflows", label: "Booster & Chemistry Pack (~10.2k)", subtitle: "Medicinal, Analysis, Organic, HAP, Biochem", keywords: "booster chemistry analysis medicinal organic hap biochemistry pack", run: function () { if (window.PYQ_BOOSTER_LAB && window.PYQ_BOOSTER_LAB.openDrawer) window.PYQ_BOOSTER_LAB.openDrawer(); else toast("Booster pack module not loaded.", "warn"); } },
      { id: "w-calc", group: "Workflows", label: "Pediatric & Alligation Calculators", subtitle: "Young / Dilling / Clark / Fried / % w/v", keywords: "calculator young dilling clark fried alligation", run: function () { if (hostRef.showPage) hostRef.showPage("examiner"); toast("Open tab '7. Formulas & Schedules' \u2192 Quick Calculators.", "info"); } },
      { id: "w-backup", group: "Workflows", label: "Export Backup (pyq-backup-v2)", subtitle: "Save progress before APK reinstall", keywords: "backup export json save apk", run: function () { if (hostRef.exportBackup) hostRef.exportBackup(); } },
      { id: "w-focus", group: "Workflows", label: "Toggle Focus Mode", subtitle: "Hide header/nav chrome (Esc exits)", keywords: "distraction free zen focus", run: function () { toggleFocusMode(); } },
      { id: "w-theme", group: "Workflows", label: "Cycle Theme (Light / Dark / Sepia)", subtitle: "Switch reading comfort theme", keywords: "light dark sepia warm paper theme", run: function () { cycleTheme(); } }
    ];

    var pb = (typeof window !== "undefined") ? window.PYQ_EXAMINER_PLAYBOOK : null;
    if (pb) {
      if (Array.isArray(pb.inn_drug_stems)) {
        pb.inn_drug_stems.forEach(function (st) {
          cmds.push({
            id: "inn-" + st.stem,
            group: "INN Drug Stems",
            label: "Drill " + st.stem + " (" + st.count + " PYQs)",
            subtitle: st.pharm_class,
            keywords: st.stem + " " + st.pharm_class + " " + (st.look_alike_trap || ""),
            run: function () { if (hostRef.launchCustomDrill && st.drill_ids && st.drill_ids.length) hostRef.launchCustomDrill("INN Stem: " + st.stem, st.drill_ids); }
          });
        });
      }
      var fs = pb.formula_schedule_sheet;
      if (fs) {
        (fs.formulas || []).forEach(function (fm) {
          cmds.push({
            id: "fm-" + fm.id,
            group: "Formulas",
            label: "Drill Formula: " + fm.title,
            subtitle: fm.pyq_count + " historical PYQs",
            keywords: "formula calculation " + fm.title + " " + (fm.equation || ""),
            run: function () { if (hostRef.launchCustomDrill && fm.drill_ids && fm.drill_ids.length) hostRef.launchCustomDrill("Formula: " + fm.title, fm.drill_ids); }
          });
        });
        (fs.schedules_and_acts || []).forEach(function (sc) {
          cmds.push({
            id: "sc-" + sc.id,
            group: "Schedules & Acts",
            label: "Drill " + sc.code + " \u2014 " + sc.title,
            subtitle: sc.pyq_count + " historical PYQs",
            keywords: "schedule law act jurisprudence " + sc.code + " " + sc.title,
            run: function () { if (hostRef.launchCustomDrill && sc.drill_ids && sc.drill_ids.length) hostRef.launchCustomDrill(sc.code + ": " + sc.title, sc.drill_ids); }
          });
        });
      }
    }
    return cmds;
  }

  function renderPaletteList() {
    var listEl = document.getElementById("ux-palette-list");
    if (!listEl) return;
    listEl.innerHTML = "";
    if (!paletteState.items.length) {
      var empty = document.createElement("div");
      empty.className = "ux-pal-empty";
      empty.textContent = "No matching commands.";
      listEl.appendChild(empty);
      return;
    }
    var lastGroup = "";
    for (var i = 0; i < paletteState.items.length; i++) {
      (function (idx, cmd) {
        if (cmd.group !== lastGroup) {
          lastGroup = cmd.group;
          var gh = document.createElement("div");
          gh.className = "ux-pal-group";
          gh.textContent = cmd.group;
          listEl.appendChild(gh);
        }
        var row = document.createElement("button");
        row.type = "button";
        row.className = "ux-pal-item" + (idx === paletteState.activeIdx ? " active" : "");
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", idx === paletteState.activeIdx ? "true" : "false");
        row.innerHTML = "<span class=\"ux-pal-lbl\">" + escapeHtml(cmd.label) + "</span>" +
          (cmd.subtitle ? "<span class=\"ux-pal-sub\">" + escapeHtml(cmd.subtitle) + "</span>" : "");
        row.addEventListener("click", function () {
          closePalette();
          if (cmd.run) cmd.run();
        });
        listEl.appendChild(row);
      })(i, paletteState.items[i]);
    }
  }

  function escapeHtml(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function closePalette() {
    paletteState.open = false;
    if (typeof document === "undefined") return;
    var bd = document.getElementById("ux-palette-backdrop");
    if (bd && bd.classList) bd.classList.remove("open");
  }

  function openPalette() {
    if (typeof document === "undefined" || !document.body || !document.createElement) return false;
    var bd = document.getElementById("ux-palette-backdrop");
    if (!bd) {
      bd = document.createElement("div");
      bd.id = "ux-palette-backdrop";
      bd.className = "ux-palette-backdrop";
      bd.addEventListener("click", function (ev) { if (ev.target === bd) closePalette(); });

      var modal = document.createElement("div");
      modal.className = "ux-palette-modal";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.setAttribute("aria-label", "Quick Command Palette");

      var head = document.createElement("div");
      head.className = "ux-pal-head";
      var inp = document.createElement("input");
      inp.id = "ux-palette-input";
      inp.type = "search";
      inp.className = "ux-pal-input";
      inp.placeholder = "Jump to page, NIT sim, MTF, -azole, schedule, backup\u2026";
      inp.setAttribute("aria-label", "Search commands");
      inp.addEventListener("input", function () {
        paletteState.query = inp.value;
        paletteState.items = filterCommands(buildPaletteCommands(), inp.value);
        paletteState.activeIdx = 0;
        renderPaletteList();
      });
      inp.addEventListener("keydown", function (ev) {
        if (ev.key === "ArrowDown") {
          ev.preventDefault();
          if (paletteState.items.length) paletteState.activeIdx = (paletteState.activeIdx + 1) % paletteState.items.length;
          renderPaletteList();
        } else if (ev.key === "ArrowUp") {
          ev.preventDefault();
          if (paletteState.items.length) paletteState.activeIdx = (paletteState.activeIdx - 1 + paletteState.items.length) % paletteState.items.length;
          renderPaletteList();
        } else if (ev.key === "Enter") {
          ev.preventDefault();
          var pick = paletteState.items[paletteState.activeIdx];
          if (pick && pick.run) { closePalette(); pick.run(); }
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          closePalette();
        }
      });
      var cls = document.createElement("button");
      cls.type = "button";
      cls.className = "ux-pill";
      cls.textContent = "Esc";
      cls.setAttribute("aria-label", "Close command palette");
      cls.addEventListener("click", closePalette);
      head.appendChild(inp);
      head.appendChild(cls);

      var listEl = document.createElement("div");
      listEl.id = "ux-palette-list";
      listEl.className = "ux-pal-list";
      listEl.setAttribute("role", "listbox");

      modal.appendChild(head);
      modal.appendChild(listEl);
      bd.appendChild(modal);
      document.body.appendChild(bd);
    }

    paletteState.open = true;
    paletteState.query = "";
    paletteState.items = filterCommands(buildPaletteCommands(), "");
    paletteState.activeIdx = 0;
    var inputEl = document.getElementById("ux-palette-input");
    if (inputEl) inputEl.value = "";
    renderPaletteList();
    if (bd.classList) bd.classList.add("open");
    setTimeout(function () { if (inputEl && inputEl.focus) inputEl.focus(); }, 20);
    return true;
  }

  function bindShortcuts() {
    if (kbdBound || typeof document === "undefined" || !document.addEventListener) return;
    kbdBound = true;
    document.addEventListener("keydown", function (ev) {
      var k = String(ev.key || "").toLowerCase();
      if ((ev.ctrlKey || ev.metaKey) && k === "k") {
        if (ev.preventDefault) ev.preventDefault();
        if (paletteState.open) closePalette(); else openPalette();
        return;
      }
      if (k === "escape") {
        if (paletteState.open) { closePalette(); return; }
        if (document.documentElement && document.documentElement.getAttribute("data-focus") === "on") {
          setFocusMode(false);
        }
      }
    });
  }

  /* ---------- Reading Comfort Bar (Theme + Font + Jump) ---------- */
  function appendJumpBtn(bar) {
    if (!bar || document.getElementById("ux-jump-btn")) return;
    var jb = document.createElement("button");
    jb.id = "ux-jump-btn";
    jb.type = "button";
    jb.className = "ux-pill ux-jump-pill";
    jb.setAttribute("aria-label", "Open Quick Command Palette (Ctrl+K)");
    jb.setAttribute("title", "Quick Jump (Ctrl+K)");
    jb.textContent = "\uD83D\uDD0D Jump";
    jb.addEventListener("click", openPalette);
    bar.appendChild(jb);
  }

  function mountComfortBar() {
    if (typeof document === "undefined" || !document.querySelector || !document.createElement) return false;
    var actions = document.querySelector(".top-actions");
    if (!actions) return false;
    var existing = document.getElementById("ux-comfort-bar");
    if (existing) { appendJumpBtn(existing); return true; }

    var bar = document.createElement("div");
    bar.id = "ux-comfort-bar";
    bar.className = "ux-comfort-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Reading comfort controls");

    var tGroup = document.createElement("div");
    tGroup.className = "ux-pill-group";
    tGroup.setAttribute("role", "group");
    tGroup.setAttribute("aria-label", "Color theme");
    [
      ["light", "\u2600\uFE0F", "Light theme"],
      ["dark", "\uD83C\uDF19", "Dark theme"],
      ["sepia", "\uD83D\uDCDC", "Warm Sepia theme"]
    ].forEach(function (pair) {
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
    [
      ["sm", "A-", "Small font"],
      ["md", "A", "Medium font"],
      ["lg", "A+", "Large font"]
    ].forEach(function (pair) {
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
    appendJumpBtn(bar);
    actions.insertBefore(bar, actions.firstChild || null);
    if (document.body && document.body.classList) document.body.classList.add("ux-comfort-ready");
    updateActiveButtons();
    return true;
  }

  function mountUxSuite(host) {
    if (host && typeof host === "object") hostRef = host;
    mountComfortBar();
    mountMobileDock(hostRef);
    bindShortcuts();
    if (hostRef.getActivePage) syncActivePage(hostRef.getActivePage());
    return true;
  }

  function boot() {
    applyTheme(detectInitialTheme(), false);
    applyFontSize(detectInitialFont(), false);
    mountComfortBar();
    bindShortcuts();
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
      cycleTheme: cycleTheme,
      toast: toast,
      dismissSplash: dismissSplash,
      scheduleIdlePrewarm: scheduleIdlePrewarm,
      mountComfortBar: mountComfortBar,
      getDockConfig: getDockConfig,
      mountMobileDock: mountMobileDock,
      syncActivePage: syncActivePage,
      setFocusMode: setFocusMode,
      toggleFocusMode: toggleFocusMode,
      filterCommands: filterCommands,
      openPalette: openPalette,
      closePalette: closePalette,
      mountUxSuite: mountUxSuite
    };
  }
})();
