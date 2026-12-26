/* PharmaTest Lazy-Loaded Subject-Sharded Booster Pack UI (Zero Cold-Start Cost)
 * Exposes window.PYQ_BOOSTER_LAB.
 * Strictly isolated from #pyq-data-json, historical PYQ denominators (20,812),
 * examiner_index, examiner_playbook, and A/B/C/D statistics.
 */
(function () {
  "use strict";

  var PROG_KEY = "pyq_booster_prog_v1";
  var PAGE_SIZE = 25;
  var loadingMap = {};
  var ui = {
    open: false,
    activeShardId: null,
    statusFilter: "all", // all | unattempted | wrong
    query: "",
    page: 0,
    shuffledIds: null
  };

  function getManifest() {
    return (typeof window !== "undefined" && window.PYQ_BOOSTER_MANIFEST) ? window.PYQ_BOOSTER_MANIFEST : null;
  }

  function getShardList() {
    var m = getManifest();
    return (m && Array.isArray(m.shards)) ? m.shards : [];
  }

  function getShardRows(shardId) {
    var s = (typeof window !== "undefined" && window.PYQ_BOOSTER_SHARDS) ? window.PYQ_BOOSTER_SHARDS : null;
    return (s && Array.isArray(s[shardId])) ? s[shardId] : null;
  }

  function loadProg() {
    try {
      var raw = (typeof window !== "undefined" && window.localStorage) ? window.localStorage.getItem(PROG_KEY) : null;
      if (!raw) return {};
      var obj = JSON.parse(raw);
      return (obj && typeof obj === "object" && !Array.isArray(obj)) ? obj : {};
    } catch (e) { return {}; }
  }

  function saveProg(p) {
    try {
      if (typeof window !== "undefined" && window.localStorage) window.localStorage.setItem(PROG_KEY, JSON.stringify(p));
    } catch (e) {}
  }

  function filterShardRows(rows, opts, progMap) {
    var list = Array.isArray(rows) ? rows : [];
    var o = opts || {};
    var prog = progMap || {};
    var status = o.status || "all";
    var q = String(o.query || "").replace(/^\s+|\s+$/g, "").toLowerCase();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r) continue;
      var st = prog[r.id];
      if (status === "unattempted" && st && st.selected) continue;
      if (status === "wrong" && !(st && st.selected && st.correct === false)) continue;
      if (q) {
        var hay = (r.q + " " + r.A + " " + r.B + " " + r.C + " " + r.D + " " + (r.explanation || "")).toLowerCase();
        if (hay.indexOf(q) === -1) continue;
      }
      out.push(r);
    }
    return out;
  }

  function loadShardScript(shardMeta, cb) {
    var existing = getShardRows(shardMeta.id);
    if (existing) { cb(true, existing); return; }
    if (loadingMap[shardMeta.id]) return;
    loadingMap[shardMeta.id] = true;
    try {
      var sc = document.createElement("script");
      sc.src = shardMeta.file;
      sc.async = true;
      sc.onload = function () {
        delete loadingMap[shardMeta.id];
        var rows = getShardRows(shardMeta.id);
        cb(!!rows, rows || []);
      };
      sc.onerror = function () {
        delete loadingMap[shardMeta.id];
        cb(false, []);
      };
      document.head.appendChild(sc);
    } catch (e) {
      delete loadingMap[shardMeta.id];
      cb(false, []);
    }
  }

  function ensureStyles() {
    if (typeof document === "undefined" || !document.head || document.getElementById("bp-lab-style")) return;
    var st = document.createElement("style");
    st.id = "bp-lab-style";
    st.textContent = [
      ".bp-backdrop{position:fixed;inset:0;z-index:9300;background:rgba(15,23,42,.5);display:none;align-items:center;justify-content:center;padding:10px;}",
      ".bp-backdrop.open{display:flex;}",
      ".bp-modal{width:100%;max-width:880px;max-height:92vh;background:var(--bg);color:var(--text);border:1px solid var(--card-border,var(--border));border-radius:var(--radius);box-shadow:var(--shadow-md);display:flex;flex-direction:column;overflow:hidden;}",
      ".bp-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;background:var(--bg-elev);border-bottom:1px solid var(--border);flex-wrap:wrap;}",
      ".bp-body{overflow-y:auto;padding:12px 14px;flex:1 1 auto;}",
      ".bp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;margin:10px 0;}",
      ".bp-card{background:var(--bg-elev);border:1.5px solid var(--card-border,var(--border));border-radius:var(--radius-sm);padding:12px;display:flex;flex-direction:column;gap:6px;cursor:pointer;text-align:left;color:var(--text);}",
      ".bp-card.chem{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent-soft);}",
      ".bp-card:hover{border-color:var(--primary);}",
      ".bp-badge{display:inline-block;font-size:.69rem;font-weight:800;padding:2px 7px;border-radius:99px;background:var(--warn-bg);color:var(--warn);border:1px solid var(--warn);}",
      ".bp-badge.chem{background:var(--accent-soft);color:var(--accent);border-color:var(--accent);}",
      ".bp-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0 12px;}",
      ".bp-toolbar input[type=search]{flex:1 1 180px;padding:7px 9px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg-elev);color:var(--text);}",
      ".bp-pager{display:flex;gap:8px;align-items:center;justify-content:center;margin:12px 0;flex-wrap:wrap;}"
    ].join("\n");
    document.head.appendChild(st);
  }

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === "class") n.className = attrs[k];
        else n.setAttribute(k, attrs[k]);
      });
    }
    if (kids) {
      kids.forEach(function (c) {
        if (c === null || c === undefined) return;
        n.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
      });
    }
    return n;
  }

  function getBackdrop() {
    ensureStyles();
    var bd = document.getElementById("bp-backdrop");
    if (!bd) {
      bd = el("div", { id: "bp-backdrop", "class": "bp-backdrop" }, [
        el("div", { "class": "bp-modal", role: "dialog", "aria-modal": "true", "aria-label": "Booster & Chemistry Pack" }, [
          el("div", { id: "bp-head", "class": "bp-head" }, []),
          el("div", { id: "bp-body", "class": "bp-body" }, [])
        ])
      ]);
      bd.addEventListener("click", function (ev) { if (ev.target === bd) closeDrawer(); });
      document.body.appendChild(bd);
    }
    return bd;
  }

  function renderHeader(headEl, title, showBack) {
    headEl.innerHTML = "";
    var left = el("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" }, []);
    if (showBack) {
      var back = el("button", { "class": "btn sm", type: "button" }, ["\u2190 All Shards"]);
      back.addEventListener("click", function () { ui.activeShardId = null; ui.page = 0; ui.query = ""; ui.statusFilter = "all"; ui.shuffledIds = null; renderDrawer(); });
      left.appendChild(back);
    }
    left.appendChild(el("strong", { style: "font-size:.98rem;" }, [title]));
    left.appendChild(el("span", { "class": "bp-badge" }, ["Practice Booster \u00b7 Secondary"]));
    var close = el("button", { "class": "btn sm", type: "button", "aria-label": "Close Booster Pack" }, ["\u2715 Close"]);
    close.addEventListener("click", closeDrawer);
    headEl.appendChild(left);
    headEl.appendChild(close);
  }

  function renderHub(headEl, bodyEl) {
    var m = getManifest();
    renderHeader(headEl, "Booster & Chemistry Pack (" + (m ? m.total_questions.toLocaleString() : "0") + " Qs)", false);
    bodyEl.innerHTML = "";
    if (!m) {
      bodyEl.appendChild(el("div", { "class": "audit-callout" }, ["data/booster/manifest.js not loaded (standalone mode)."]));
      return;
    }
    bodyEl.appendChild(el("div", { "class": "audit-callout", style: "margin-top:0;" }, [
      "Strictly isolated secondary practice bank (" + m.total_questions.toLocaleString() + " brand-new unique MCQs, all with explanations; " +
      "Chemistry & Analysis = " + (m.chemistry_analysis_total || 0).toLocaleString() + " Qs). " +
      "ZERO impact on your 20,812 historical PYQs, Examiner Playbook, or A/B/C/D statistics. Shards load lazily on tap."
    ]));

    var prog = loadProg();
    var groups = ["Chemistry & Analysis", "Core Pharmacy", "Mixed Practice", "Unverified PYPs"];
    groups.forEach(function (gName) {
      var list = getShardList().filter(function (s) { return s.group === gName; });
      if (!list.length) return;
      bodyEl.appendChild(el("h3", { style: "margin:12px 0 4px;font-size:.92rem;" }, [gName]));
      var grid = el("div", { "class": "bp-grid" }, []);
      list.forEach(function (sh) {
        var btn = el("button", { type: "button", "class": "bp-card" + (sh.highlight_chem ? " chem" : "") }, [
          el("div", { style: "display:flex;justify-content:space-between;gap:6px;align-items:center;" }, [
            el("strong", {}, [sh.label]),
            sh.highlight_chem
              ? el("span", { "class": "bp-badge chem" }, ["CHEM GAP-FILL"])
              : el("span", { "class": "bp-badge" }, [sh.record_type === "pharmatest_pyq_unverified" ? "UNVERIFIED PYP" : "PRACTICE"])
          ]),
          el("div", { "class": "subtle", style: "font-size:.8rem;font-variant-numeric:tabular-nums;" }, [
            sh.count.toLocaleString() + " MCQs \u00b7 " + Math.round(sh.bytes / 1024) + " KB (lazy load)"
          ])
        ]);
        btn.addEventListener("click", function () {
          ui.activeShardId = sh.id;
          ui.page = 0; ui.query = ""; ui.statusFilter = "all"; ui.shuffledIds = null;
          bodyEl.innerHTML = "";
          bodyEl.appendChild(el("p", { "class": "subtle" }, ["Loading " + sh.label + " (" + Math.round(sh.bytes / 1024) + " KB)\u2026"]));
          loadShardScript(sh, function (ok) {
            if (!ok) {
              bodyEl.innerHTML = "";
              bodyEl.appendChild(el("div", { "class": "audit-callout" }, ["Could not load " + sh.file + " (check offline cache / file path)."]));
              return;
            }
            renderDrawer();
          });
        });
        grid.appendChild(btn);
      });
      bodyEl.appendChild(grid);
    });
  }

  function shuffleIds(rows) {
    var ids = rows.map(function (r) { return r.id; });
    for (var i = ids.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = ids[i]; ids[i] = ids[j]; ids[j] = t;
    }
    return ids;
  }

  function renderShardRunner(headEl, bodyEl, sh) {
    var rows = getShardRows(sh.id) || [];
    var prog = loadProg();
    renderHeader(headEl, sh.label + " (" + rows.length + " Qs)", true);
    bodyEl.innerHTML = "";

    var tb = el("div", { "class": "bp-toolbar" }, []);
    var srch = el("input", { type: "search", placeholder: "Search inside " + sh.label + "\u2026", value: ui.query }, []);
    srch.addEventListener("input", function () { ui.query = srch.value; ui.page = 0; renderList(); });
    tb.appendChild(srch);
    [["all", "All"], ["unattempted", "Unattempted"], ["wrong", "Wrong"]].forEach(function (pair) {
      var b = el("button", { type: "button", "class": "btn sm" + (ui.statusFilter === pair[0] ? " primary" : "") }, [pair[1]]);
      b.addEventListener("click", function () { ui.statusFilter = pair[0]; ui.page = 0; renderShardRunner(headEl, bodyEl, sh); });
      tb.appendChild(b);
    });
    var shuf = el("button", { type: "button", "class": "btn sm" }, ["Shuffle"]);
    shuf.addEventListener("click", function () { ui.shuffledIds = shuffleIds(rows); ui.page = 0; renderList(); });
    tb.appendChild(shuf);
    bodyEl.appendChild(tb);

    var listBox = el("div", {}, []);
    bodyEl.appendChild(listBox);

    function renderList() {
      listBox.innerHTML = "";
      var ordered = rows;
      if (ui.shuffledIds) {
        var byId = {};
        rows.forEach(function (r) { byId[r.id] = r; });
        ordered = ui.shuffledIds.map(function (id) { return byId[id]; }).filter(Boolean);
      }
      var filtered = filterShardRows(ordered, { status: ui.statusFilter, query: ui.query }, prog);
      var totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      if (ui.page >= totalPages) ui.page = totalPages - 1;
      var slice = filtered.slice(ui.page * PAGE_SIZE, (ui.page + 1) * PAGE_SIZE);

      listBox.appendChild(el("div", { "class": "subtle", style: "font-size:.8rem;margin-bottom:8px;font-variant-numeric:tabular-nums;" }, [
        "Showing " + slice.length + " of " + filtered.length + " matching (page " + (ui.page + 1) + "/" + totalPages + ")"
      ]));

      slice.forEach(function (r) {
        var card = buildBoosterCard(r, sh, prog, function () { renderList(); });
        listBox.appendChild(card);
      });

      if (totalPages > 1) {
        var pg = el("div", { "class": "bp-pager" }, []);
        var prev = el("button", { type: "button", "class": "btn sm" }, ["\u2190 Prev"]);
        prev.disabled = ui.page <= 0;
        prev.addEventListener("click", function () { ui.page = Math.max(0, ui.page - 1); renderList(); bodyEl.scrollTop = 0; });
        var next = el("button", { type: "button", "class": "btn sm primary" }, ["Next \u2192"]);
        next.disabled = ui.page >= totalPages - 1;
        next.addEventListener("click", function () { ui.page = Math.min(totalPages - 1, ui.page + 1); renderList(); bodyEl.scrollTop = 0; });
        pg.appendChild(prev);
        pg.appendChild(el("span", { "class": "subtle", style: "font-size:.8rem;" }, ["Page " + (ui.page + 1) + " / " + totalPages]));
        pg.appendChild(next);
        listBox.appendChild(pg);
      }
    }
    renderList();
  }

  function buildBoosterCard(r, sh, prog, onAnswer) {
    var st = prog[r.id] || null;
    var answered = !!(st && st.selected);
    var card = el("div", { "class": "qcard" }, [
      el("div", { "class": "meta-row", style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:4px;" }, [
        el("span", { "class": "bp-badge" + (r.record_type === "pharmatest_pyq_unverified" ? "" : " chem") }, [
          r.record_type === "pharmatest_pyq_unverified" ? "PYP Secondary \u00b7 Unverified" : "Practice Booster \u00b7 Secondary"
        ]),
        el("span", { "class": "subtle", style: "font-size:.76rem;" }, [r.id + " \u00b7 " + (r.test || sh.label)])
      ]),
      el("div", { "class": "qtext" }, [r.q])
    ]);

    var optsWrap = el("div", { "class": "options" }, []);
    ["A", "B", "C", "D"].forEach(function (ltr) {
      var cls = "opt-btn";
      var isCorrectOpt = (ltr === r.answer);
      var isChosen = answered && st.selected === ltr;
      if (answered) {
        if (isCorrectOpt) cls += " correct";
        else if (isChosen) cls += " incorrect";
      }
      var lCls = "opt-letter" + (answered && isCorrectOpt ? " ico-correct" : (answered && isChosen ? " ico-wrong" : ""));
      var b = el("button", { type: "button", "class": cls }, [
        el("span", { "class": "opt-btn-main", style: "display:flex;gap:10px;align-items:center;text-align:left;" }, [
          el("span", { "class": lCls }, [ltr]),
          el("span", { "class": "opt-body" }, [r[ltr]])
        ])
      ]);
      if (answered) {
        b.disabled = true;
        if (isCorrectOpt) b.appendChild(el("span", { "class": "opt-tag tag-correct" }, ["Correct"]));
        else if (isChosen) b.appendChild(el("span", { "class": "opt-tag tag-wrong" }, ["Wrong"]));
      } else {
        b.addEventListener("click", function () {
          prog[r.id] = { selected: ltr, correct: (ltr === r.answer) };
          saveProg(prog);
          onAnswer();
        });
      }
      optsWrap.appendChild(b);
    });
    card.appendChild(optsWrap);

    if (answered) {
      card.appendChild(el("div", { "class": "answerkey-row" }, ["Key: ", el("b", {}, [r.answer])]));
      card.appendChild(el("div", { "class": "explanation" }, [
        el("div", { "class": "solution-label" }, ["Solution \u00b7 Secondary (Unverified)"]),
        el("div", {}, [r.explanation])
      ]));
    }
    return card;
  }

  function renderDrawer() {
    var bd = getBackdrop();
    var headEl = document.getElementById("bp-head");
    var bodyEl = document.getElementById("bp-body");
    if (!ui.activeShardId) {
      renderHub(headEl, bodyEl);
    } else {
      var sh = getShardList().filter(function (s) { return s.id === ui.activeShardId; })[0];
      if (!sh || !getShardRows(sh.id)) renderHub(headEl, bodyEl);
      else renderShardRunner(headEl, bodyEl, sh);
    }
    if (bd.classList) bd.classList.add("open");
  }

  function openDrawer(optionalShardId) {
    ui.open = true;
    if (optionalShardId) ui.activeShardId = optionalShardId;
    renderDrawer();
    return true;
  }

  function closeDrawer() {
    ui.open = false;
    var bd = (typeof document !== "undefined") ? document.getElementById("bp-backdrop") : null;
    if (bd && bd.classList) bd.classList.remove("open");
  }

  if (typeof window !== "undefined") {
    window.PYQ_BOOSTER_LAB = {
      PROG_KEY: PROG_KEY,
      getManifest: getManifest,
      getShardList: getShardList,
      filterShardRows: filterShardRows,
      openDrawer: openDrawer,
      closeDrawer: closeDrawer
    };
  }
})();
