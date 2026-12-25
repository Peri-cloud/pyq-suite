/* Syllabus tab (injected by tools/apply_syllabus_tab.py). Uses globals of the main app script. */
(function () {
  "use strict";
  var D, SYL;
  try {
    D = JSON.parse(document.getElementById("pyq-syllabus-json").textContent);
    SYL = D.syllabus;
  } catch (e) { return; }
  var TOPICS = D.tags.topics, TAGS = D.tags.tags, EXTRA = D.tags.extra || {};
  var topicInfo = {}, subjTopics = {};
  TOPICS.forEach(function (t) { topicInfo[t[0]] = t; (subjTopics[t[1]] = subjTopics[t[1]] || []).push(t); });
  var DONE_KEY = "pyq_syllabus_v1";
  var done = Store.get(DONE_KEY, {});
  if (!done || typeof done !== "object" || Array.isArray(done)) done = {};
  var activeView = "tracker"; // tracker | analytics
  var activeExam = "tnmrb";
  var activeFilter = null; // {label, test:function(id)}
  var analyticsLoadState = "idle"; // idle | loading | loaded | unavailable

  function saveDone() { Store.set(DONE_KEY, done); }
  function tagOf(id) { var s = TAGS[id]; return s ? s.split(":")[0] : null; }
  function subjectOfId(id) { var t = topicInfo[tagOf(id)]; return t ? t[1] : null; }

  /* stats */
  function stats() {
    var byTopic = {}, bySubj = {};
    PYQ_DATA.forEach(function (q) {
      var tid = tagOf(q.id); if (!tid) return;
      var sub = topicInfo[tid][1];
      [[byTopic, tid], [bySubj, sub]].forEach(function (p) {
        var o = p[0][p[1]] || (p[0][p[1]] = { n: 0, att: 0, ok: 0 });
        o.n++;
        var pr = progress[q.id];
        if (pr && pr.answered) { o.att++; if (pr.correct) o.ok++; }
      });
    });
    return { byTopic: byTopic, bySubj: bySubj };
  }
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }

  /* practice filter hook */
  var _mf = matchesFilters;
  matchesFilters = function (id, f) { return (!activeFilter || activeFilter.test(id)) && _mf(id, f); };
  function banner() {
    var b = document.getElementById("syl-filter-banner"); if (!b) return;
    b.innerHTML = "";
    if (!activeFilter) { b.hidden = true; return; }
    b.hidden = false;
    b.appendChild(document.createTextNode("Syllabus filter: " + activeFilter.label + " "));
    var c = el("button", { "class": "btn", type: "button" }, ["Clear"]);
    on(c, "click", function () { activeFilter = null; banner(); applyPracticeFilters(); });
    b.appendChild(c);
  }
  on($("#p-reset"), "click", function () { if (activeFilter) { activeFilter = null; banner(); applyPracticeFilters(); } });
  function practice(label, test) {
    activeFilter = { label: label, test: test };
    showPage("practice"); banner(); applyPracticeFilters();
  }
  function practiceTopics(label, ids) {
    var set = {}; ids.forEach(function (i) { set[i] = 1; });
    practice(label, function (id) { return set[tagOf(id)]; });
  }
  function practiceSubjects(label, subs) {
    var set = {}; subs.forEach(function (s) { set[s] = 1; });
    practice(label, function (id) { return set[subjectOfId(id)]; });
  }

  /* lazy loader for PYQ Analytics Lab */
  function loadAnalyticsLab(cb) {
    if (analyticsLoadState === "loaded" && window.PYQ_ANALYTICS_LAB) { cb(true); return; }
    if (analyticsLoadState === "unavailable") { cb(false); return; }
    if (window.PYQ_ANALYTICS_LAB) { analyticsLoadState = "loaded"; cb(true); return; }
    if (analyticsLoadState === "loading") return;
    analyticsLoadState = "loading";
    try {
      var sc = document.createElement("script");
      sc.src = "js/analytics_lab.js";
      sc.async = true;
      sc.onload = function () {
        analyticsLoadState = window.PYQ_ANALYTICS_LAB ? "loaded" : "unavailable";
        cb(analyticsLoadState === "loaded");
      };
      sc.onerror = function () { analyticsLoadState = "unavailable"; cb(false); };
      document.head.appendChild(sc);
    } catch (e) { analyticsLoadState = "unavailable"; cb(false); }
  }

  /* wrap showPage + backup */
  if (PAGES.indexOf("syllabus") < 0) PAGES.push("syllabus");
  var _sp = showPage;
  showPage = function (n) { _sp(n); if (n === "syllabus") render(); };
  var _bp = buildBackupPayload;
  buildBackupPayload = function () { var p = _bp(); p.syllabus = done; return p; };
  var _ib = importBackup;
  importBackup = function (o) {
    var r = _ib(o);
    if (r.ok && o && o.syllabus && typeof o.syllabus === "object" && !Array.isArray(o.syllabus)) { done = o.syllabus; saveDone(); }
    return r;
  };

  /* rendering */
  function bar(p) {
    var d = el("div", { "class": "syl-bar", role: "img", "aria-label": p + " percent" }, []);
    var i = el("div", { "class": "syl-bar-in" }, []); i.style.width = p + "%"; d.appendChild(i); return d;
  }
  function check(key, label) {
    var id = "syl-" + key.replace(/[^a-zA-Z0-9]/g, "_");
    var cb = el("input", { type: "checkbox", id: id }, []);
    cb.checked = !!done[key];
    on(cb, "change", function () { if (cb.checked) done[key] = 1; else delete done[key]; saveDone(); renderSummary(); });
    var lb = el("label", { "for": id }, [label]);
    return el("span", { "class": "syl-check" }, [cb, lb]);
  }
  function topicRow(t, st) {
    var s = st.byTopic[t[0]] || { n: 0, att: 0, ok: 0 };
    var row = el("li", { "class": "syl-topic" }, []);
    row.appendChild(check("t:" + t[0], t[2]));
    var meta = el("span", { "class": "syl-meta" }, [s.n + " PYQs" + (s.att ? " · " + pct(s.ok, s.att) + "% of " + s.att + " attempted" : "")]);
    row.appendChild(meta);
    if (s.n) {
      var b = el("button", { "class": "btn", type: "button" }, ["Practice"]);
      on(b, "click", function () { practiceTopics(t[2], [t[0]]); });
      row.appendChild(b);
    }
    return row;
  }
  function subjectBlock(name, st, openIt) {
    var tps = (subjTopics[name] || []).filter(function (t) { return !/-00$/.test(t[0]); });
    var s = st.bySubj[name] || { n: 0, att: 0, ok: 0 };
    var dn = tps.filter(function (t) { return done["t:" + t[0]]; }).length;
    var det = el("details", { "class": "syl-sub" }, []);
    if (openIt) det.open = true;
    var sm = el("summary", {}, [name + " — " + dn + "/" + tps.length + " topics done · " + s.n + " PYQs" + (s.att ? " · " + pct(s.ok, s.att) + "% accuracy" : "")]);
    det.appendChild(sm);
    det.appendChild(bar(pct(dn, tps.length)));
    var ul = el("ul", { "class": "syl-list" }, []);
    tps.forEach(function (t) { ul.appendChild(topicRow(t, st)); });
    det.appendChild(ul);
    var all = el("button", { "class": "btn primary", type: "button" }, ["Practice whole subject"]);
    on(all, "click", function () { practiceSubjects(name, [name]); });
    det.appendChild(all);
    return det;
  }
  function renderSummary() {
    var box = document.getElementById("syl-summary"); if (!box) return;
    var ex = SYL.exams[activeExam], st = stats();
    var subs = activeExam === "tnmrb" ? ex.subjects : null;
    box.innerHTML = "";
    if (subs) {
      var tot = 0, dn = 0;
      subs.forEach(function (s) { (subjTopics[s] || []).forEach(function (t) { if (!/-00$/.test(t[0])) { tot++; if (done["t:" + t[0]]) dn++; } }); });
      tot += ex.tamil_units.length; ex.tamil_units.forEach(function (u) { if (done["tm:" + u[0]]) dn++; });
      box.appendChild(el("p", {}, ["Overall syllabus completed: " + dn + " / " + tot + " (" + pct(dn, tot) + "%)"]));
      box.appendChild(bar(pct(dn, tot)));
    }
    var weak = [];
    Object.keys(st.byTopic).forEach(function (k) {
      var s = st.byTopic[k];
      if (s.att >= 5 && !/-00$/.test(k) && (!subs || subs.indexOf(topicInfo[k][1]) >= 0)) weak.push([k, pct(s.ok, s.att), s.att]);
    });
    weak.sort(function (a, b) { return a[1] - b[1]; });
    if (weak.length) {
      box.appendChild(el("h3", {}, ["Weakest topics (at least 5 attempted)"]));
      var ul = el("ul", { "class": "syl-list" }, []);
      weak.slice(0, 6).forEach(function (w) {
        var li = el("li", { "class": "syl-topic" }, [el("span", {}, [topicInfo[w[0]][2] + " — " + w[1] + "% of " + w[2]])]);
        var b = el("button", { "class": "btn", type: "button" }, ["Practice"]);
        on(b, "click", function () { practiceTopics(topicInfo[w[0]][2], [w[0]]); });
        li.appendChild(b); ul.appendChild(li);
      });
      box.appendChild(ul);
    } else box.appendChild(el("p", { "class": "subtle" }, ["Answer a few questions in Practice and your weakest topics will show up here."]));
  }
  function render() {
    var root = document.getElementById("syl-root"); if (!root) return;
    root.innerHTML = "";

    /* Sub-view tabs: Syllabus Tracker | PYQ Analytics */
    var viewTabs = el("div", { "class": "syl-tabs", role: "tablist" }, []);
    [["tracker", "Syllabus Tracker"], ["analytics", "PYQ Analytics"]].forEach(function (vt) {
      var vb = el("button", {
        "class": "btn" + (vt[0] === activeView ? " primary" : ""),
        type: "button", role: "tab", "aria-selected": vt[0] === activeView ? "true" : "false"
      }, [vt[1]]);
      on(vb, "click", function () { activeView = vt[0]; render(); });
      viewTabs.appendChild(vb);
    });
    root.appendChild(viewTabs);

    if (activeView === "analytics") {
      var mountBox = el("div", { id: "an-root" }, [el("p", { "class": "subtle" }, ["Loading PYQ Analytics Lab\u2026"])]);
      root.appendChild(mountBox);
      loadAnalyticsLab(function (ok) {
        if (activeView !== "analytics") return;
        var box = document.getElementById("an-root");
        if (!box) return;
        if (!ok || !window.PYQ_ANALYTICS_LAB) {
          box.innerHTML = "";
          box.appendChild(el("div", { "class": "an-warn" }, [
            "Could not load js/analytics_lab.js (standalone mode). Syllabus Tracker continues to work normally."
          ]));
          return;
        }
        window.PYQ_ANALYTICS_LAB.mount(box, {
          data: PYQ_DATA,
          topics: TOPICS,
          tags: TAGS,
          extra: EXTRA,
          topicInfo: topicInfo,
          el: el,
          on: on,
          practiceTopics: practiceTopics,
          practiceSubjects: practiceSubjects
        });
      });
      return;
    }

    var ex = SYL.exams[activeExam], st = stats();
    var tabs = el("div", { "class": "syl-tabs", role: "tablist" }, []);
    Object.keys(SYL.exams).forEach(function (k) {
      var b = el("button", { "class": "btn" + (k === activeExam ? " primary" : ""), type: "button", role: "tab", "aria-selected": k === activeExam ? "true" : "false" }, [SYL.exams[k].name.split(" (")[0]]);
      on(b, "click", function () { activeExam = k; render(); });
      tabs.appendChild(b);
    });
    root.appendChild(tabs);
    var sc = el("div", { "class": "guide-box" }, [el("h2", {}, [ex.name])]);
    var ul0 = el("ul", {}, []); ex.scheme.forEach(function (s) { ul0.appendChild(el("li", {}, [s])); });
    sc.appendChild(ul0); root.appendChild(sc);
    root.appendChild(el("div", { id: "syl-summary", "class": "guide-box" }, []));
    if (activeExam === "tnmrb") {
      var th = el("details", { "class": "syl-sub" }, [el("summary", {}, ["Tamil Eligibility Test (50 marks) — no PYQs in this bank"])]);
      var tu = el("ul", { "class": "syl-list" }, []);
      ex.tamil_units.forEach(function (u) { tu.appendChild(el("li", { "class": "syl-topic" }, [check("tm:" + u[0], "Unit " + u[0] + ": " + u[1] + " (" + u[2] + " Qs)")])); });
      th.appendChild(tu); root.appendChild(th);
      root.appendChild(el("h2", {}, ["Pharmacy CBT (100 marks)"]));
      ex.subjects.forEach(function (s, i) { root.appendChild(subjectBlock(s, st, i === 0)); });
    } else {
      root.appendChild(el("h2", {}, ["Screening test"]));
      ex.screening_subjects.forEach(function (s) {
        var n = (st.bySubj[s] || {}).n || 0;
        var row = el("div", { "class": "syl-topic" }, [el("span", {}, [s + " — " + n + " PYQs (keyword-tagged, approximate)"])]);
        var b = el("button", { "class": "btn", type: "button" }, ["Practice"]);
        on(b, "click", function () { practiceSubjects(s, [s]); });
        row.appendChild(b); root.appendChild(row);
      });
      root.appendChild(el("h2", {}, ["Skill test (qualifying) — practical checklist"]));
      var sl = el("ul", { "class": "syl-list" }, []);
      ex.skill.forEach(function (s, i) { sl.appendChild(el("li", { "class": "syl-topic" }, [check("sk:" + i, s)])); });
      root.appendChild(sl);
      root.appendChild(el("h2", {}, ["Main written test — 34 subjects"]));
      var wl = el("ul", { "class": "syl-list" }, []);
      ex.written.forEach(function (w, i) {
        var n = 0; w.maps.forEach(function (m) { n += (st.bySubj[m] || {}).n || 0; });
        var li = el("li", { "class": "syl-topic" }, [check("wr:" + i, (i + 1) + ". " + w.name), el("span", { "class": "syl-meta" }, [n + " related PYQs"])]);
        var b = el("button", { "class": "btn", type: "button" }, ["Practice"]);
        on(b, "click", function () { practiceSubjects(w.name, w.maps); });
        if (n) li.appendChild(b); wl.appendChild(li);
      });
      root.appendChild(wl);
    }
    renderSummary();
  }
})();
