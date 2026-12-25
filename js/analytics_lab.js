/* PYQ Analytics Lab — lazy-loaded, file://-compatible sidecar module.
 * Exposes window.PYQ_ANALYTICS_LAB.mount(container, ctx).
 * Enforces strict provenance partitioning: defaults to Historical PYQs only,
 * excluding PHARMATEST.IN PRACTICE SETS (8,801 rows) unless explicitly toggled.
 */
(function () {
  "use strict";

  var PRACTICE_FALLBACK = "PHARMATEST.IN PRACTICE SETS";
  var state = {
    profileId: "all_historical",
    examFolder: "",
    yearFrom: "",
    yearTo: "",
    recordType: "historical_pyq_only" // historical_pyq_only | practice_set_only | all_pooled
  };
  var sidecarState = { prov: "idle", profiles: "idle" };

  function loadScript(src, cb) {
    try {
      var s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = function () { cb(true); };
      s.onerror = function () { cb(false); };
      document.head.appendChild(s);
    } catch (e) { cb(false); }
  }

  function ensureSidecars(done) {
    var pending = 0;
    function tick() { pending--; if (pending <= 0) done(); }
    if (sidecarState.prov === "idle") {
      if (window.PYQ_PROVENANCE && Array.isArray(window.PYQ_PROVENANCE.folders)) {
        sidecarState.prov = "loaded";
      } else {
        sidecarState.prov = "loading";
        pending++;
        loadScript("data/provenance.js", function (ok) {
          sidecarState.prov = (ok && window.PYQ_PROVENANCE) ? "loaded" : "unavailable";
          tick();
        });
      }
    }
    if (sidecarState.profiles === "idle") {
      if (window.PYQ_EXAM_PROFILES && Array.isArray(window.PYQ_EXAM_PROFILES.profiles)) {
        sidecarState.profiles = "loaded";
      } else {
        sidecarState.profiles = "loading";
        pending++;
        loadScript("data/exam_profiles.js", function (ok) {
          sidecarState.profiles = (ok && window.PYQ_EXAM_PROFILES) ? "loaded" : "unavailable";
          tick();
        });
      }
    }
    if (pending === 0) done();
  }

  function getPracticeFolders() {
    var set = {};
    if (window.PYQ_PROVENANCE && Array.isArray(window.PYQ_PROVENANCE.folders)) {
      window.PYQ_PROVENANCE.folders.forEach(function (f) {
        if (f.record_type === "practice_set") set[f.exam_folder] = true;
      });
    } else {
      set[PRACTICE_FALLBACK] = true;
    }
    return set;
  }

  function getProfiles() {
    if (window.PYQ_EXAM_PROFILES && Array.isArray(window.PYQ_EXAM_PROFILES.profiles)) {
      return window.PYQ_EXAM_PROFILES.profiles;
    }
    return [];
  }

  function findProfile(id) {
    var ps = getProfiles();
    for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i];
    return null;
  }

  function pct(a, b) {
    return b ? (100 * a / b).toFixed(1) + "%" : "0.0%";
  }

  function pctNum(a, b) {
    return b ? Math.round(1000 * a / b) / 10 : 0;
  }

  function disclosureBox(ctx, text) {
    return ctx.el("div", { "class": "an-disclosure" }, [text]);
  }

  function barRow(ctx, label, count, denom, maxCount, extraMeta, onPractice) {
    var w = maxCount ? Math.max(1, Math.round(100 * count / maxCount)) : 0;
    if (!count) w = 0;
    var row = ctx.el("div", { "class": "an-bar-row" }, []);
    var head = ctx.el("div", { "class": "an-bar-head" }, [
      ctx.el("span", { "class": "an-bar-label" }, [label]),
      ctx.el("span", { "class": "an-bar-val" }, [count + " / " + denom + " (" + pct(count, denom) + ")" + (extraMeta ? " · " + extraMeta : "")])
    ]);
    if (onPractice && count > 0) {
      var btn = ctx.el("button", { "class": "btn sm", type: "button" }, ["Practice"]);
      ctx.on(btn, "click", onPractice);
      head.appendChild(btn);
    }
    var track = ctx.el("div", { "class": "an-bar-track", role: "img", "aria-label": label + " " + pct(count, denom) }, []);
    var fill = ctx.el("div", { "class": "an-bar-fill" }, []);
    fill.style.width = w + "%";
    track.appendChild(fill);
    row.appendChild(head);
    row.appendChild(track);
    return row;
  }

  function compute(ctx) {
    var data = ctx.data;
    var topicInfo = ctx.topicInfo;
    var tags = ctx.tags;
    var extraMap = ctx.extra || {};
    var practiceFolders = getPracticeFolders();
    var prof = state.profileId !== "all_historical" ? findProfile(state.profileId) : null;
    var profFolders = null;
    if (prof) {
      profFolders = {};
      (prof.exam_folders || []).forEach(function (ef) { profFolders[ef] = true; });
    }
    var yFrom = state.yearFrom ? Number(state.yearFrom) : null;
    var yTo = state.yearTo ? Number(state.yearTo) : null;

    var matched = [];
    var exclPractice = 0;
    var exclHistorical = 0;
    var exclProfile = 0;
    var exclFolder = 0;
    var exclYear = 0;
    var yearMin = null, yearMax = null, yearNullInMatched = 0;

    for (var i = 0; i < data.length; i++) {
      var q = data[i];
      var isPrac = !!practiceFolders[q.exam_folder];

      // record_type gate
      if (state.recordType === "historical_pyq_only" && isPrac) { exclPractice++; continue; }
      if (state.recordType === "practice_set_only" && !isPrac) { exclHistorical++; continue; }

      // profile gate (only scopes historical profiles; practice_set_only ignores profile folder list if empty)
      if (prof && state.recordType !== "practice_set_only") {
        if (!profFolders[q.exam_folder]) { exclProfile++; continue; }
      }

      // explicit folder gate
      if (state.examFolder && q.exam_folder !== state.examFolder) { exclFolder++; continue; }

      // year range gate
      if (yFrom !== null || yTo !== null) {
        if (q.year === null || q.year === undefined) { exclYear++; continue; }
        if (yFrom !== null && q.year < yFrom) { exclYear++; continue; }
        if (yTo !== null && q.year > yTo) { exclYear++; continue; }
      }

      matched.push(q);
      if (q.year === null || q.year === undefined) yearNullInMatched++;
      else {
        if (yearMin === null || q.year < yearMin) yearMin = q.year;
        if (yearMax === null || q.year > yearMax) yearMax = q.year;
      }
    }

    var bySubj = {};
    var bySubjLow = {};
    var byTopic = {};
    var byYear = {};
    var confCounts = { h: 0, m: 0, l: 0, a: 0 };
    var pairCounts = {};
    var crossLinkedQs = 0;
    var totalCrossLinks = 0;

    for (var j = 0; j < matched.length; j++) {
      var r = matched[j];
      var raw = tags[r.id] || tags[String(r.id)] || "";
      var parts = raw.split(":");
      var tid = parts[0];
      var cf = parts[1] || "l";
      confCounts[cf] = (confCounts[cf] || 0) + 1;
      var info = topicInfo[tid];
      var sub = info ? info[1] : "Untagged";

      bySubj[sub] = (bySubj[sub] || 0) + 1;
      if (cf === "l") bySubjLow[sub] = (bySubjLow[sub] || 0) + 1;
      if (tid) byTopic[tid] = (byTopic[tid] || 0) + 1;
      if (r.year !== null && r.year !== undefined) byYear[r.year] = (byYear[r.year] || 0) + 1;

      var extras = extraMap[r.id] || extraMap[String(r.id)] || [];
      if (extras.length) {
        crossLinkedQs++;
        totalCrossLinks += extras.length;
        for (var e = 0; e < extras.length; e++) {
          var einfo = topicInfo[extras[e]];
          if (!einfo) continue;
          var esub = einfo[1];
          if (esub === sub) continue;
          var pk = sub < esub ? (sub + " \u2194 " + esub) : (esub + " \u2194 " + sub);
          pairCounts[pk] = (pairCounts[pk] || 0) + 1;
        }
      }
    }

    var totalExcluded = data.length - matched.length;
    return {
      totalBank: data.length,
      n: matched.length,
      matched: matched,
      prof: prof,
      exclPractice: exclPractice,
      exclHistorical: exclHistorical,
      exclProfile: exclProfile,
      exclFolder: exclFolder,
      exclYear: exclYear,
      totalExcluded: totalExcluded,
      yearRange: yearMin !== null ? (yearMin + "\u2013" + yearMax) : "No dated rows",
      yearNullInMatched: yearNullInMatched,
      bySubj: bySubj,
      bySubjLow: bySubjLow,
      byTopic: byTopic,
      byYear: byYear,
      confCounts: confCounts,
      pairCounts: pairCounts,
      crossLinkedQs: crossLinkedQs,
      totalCrossLinks: totalCrossLinks
    };
  }

  function render(container, ctx) {
    var res = compute(ctx);
    var practiceFolders = getPracticeFolders();
    var allFolders = [];
    var fSeen = {};
    ctx.data.forEach(function (q) { if (!fSeen[q.exam_folder]) { fSeen[q.exam_folder] = true; allFolders.push(q.exam_folder); } });
    allFolders.sort();

    var allYears = [];
    var ySeen = {};
    ctx.data.forEach(function (q) { if (q.year !== null && q.year !== undefined && !ySeen[q.year]) { ySeen[q.year] = true; allYears.push(q.year); } });
    allYears.sort(function (a, b) { return a - b; });

    container.innerHTML = "";

    /* Header & Zero-Contamination Warning */
    var filterSummary = "record_type=" + state.recordType +
      " · profile=" + state.profileId +
      (state.examFolder ? " · folder=" + state.examFolder : "") +
      ((state.yearFrom || state.yearTo) ? " · years=" + (state.yearFrom || "min") + "–" + (state.yearTo || "max") : "");

    if (state.recordType === "all_pooled") {
      container.appendChild(ctx.el("div", { "class": "an-warn" }, [
        "\u26A0\uFE0F WARNING: Practice sets (PHARMATEST.IN, year: null) are currently pooled into these counts. " +
        "Do NOT treat pooled numbers as historical PYQ frequency trends or exam weightage."
      ]));
    } else if (state.recordType === "practice_set_only") {
      container.appendChild(ctx.el("div", { "class": "an-warn" }, [
        "\u2139\uFE0F Showing PRACTICE SETS only (year: null, not official historical PYQs). Excluded " + res.exclHistorical + " historical rows."
      ]));
    }

    /* Filter Bar */
    var filters = ctx.el("div", { "class": "an-filters" }, []);
    function addSelect(label, id, options, val, onCh) {
      var wrap = ctx.el("div", {}, [ctx.el("label", { "for": id }, [label])]);
      var sel = ctx.el("select", { id: id }, []);
      options.forEach(function (o) { sel.appendChild(ctx.el("option", { value: o[0] }, [o[1]])); });
      sel.value = val;
      ctx.on(sel, "change", function () { onCh(sel.value); render(container, ctx); });
      wrap.appendChild(sel);
      filters.appendChild(wrap);
    }

    var profOpts = [["all_historical", "All historical exams (36 folders)"]];
    getProfiles().forEach(function (p) {
      profOpts.push([p.id, p.name + " (" + p.pyq_coverage_count + " PYQs)"]);
    });
    addSelect("Exam Profile", "an-profile", profOpts, state.profileId, function (v) {
      state.profileId = v;
      state.examFolder = "";
    });

    var recOpts = [
      ["historical_pyq_only", "Historical PYQs only (default, excl. PHARMATEST.IN)"],
      ["practice_set_only", "Practice sets only (PHARMATEST.IN)"],
      ["all_pooled", "Pool ALL records (warning: contaminates trends)"]
    ];
    addSelect("Record Type", "an-rectype", recOpts, state.recordType, function (v) { state.recordType = v; });

    var folderOpts = [["", "All folders in scope"]];
    allFolders.forEach(function (ef) {
      var isPrac = !!practiceFolders[ef];
      if (state.recordType === "historical_pyq_only" && isPrac) return;
      if (state.recordType === "practice_set_only" && !isPrac) return;
      folderOpts.push([ef, ef]);
    });
    addSelect("Exam Folder", "an-folder", folderOpts, state.examFolder, function (v) { state.examFolder = v; });

    var yOptsFrom = [["", "Any"]];
    var yOptsTo = [["", "Any"]];
    allYears.forEach(function (y) { yOptsFrom.push([String(y), String(y)]); yOptsTo.push([String(y), String(y)]); });
    addSelect("Year From", "an-yfrom", yOptsFrom, state.yearFrom, function (v) { state.yearFrom = v; });
    addSelect("Year To", "an-yto", yOptsTo, state.yearTo, function (v) { state.yearTo = v; });

    container.appendChild(filters);

    /* Exam Profile Status Card */
    if (res.prof) {
      var p = res.prof;
      var pCard = ctx.el("div", { "class": "an-card" }, []);
      var stBadgeCls = p.pattern_status === "user_supplied_unverified" ? "an-badge warn" : "an-badge";
      pCard.appendChild(ctx.el("div", { "class": "an-card-head" }, [
        ctx.el("strong", {}, [p.name]),
        ctx.el("span", { "class": stBadgeCls }, ["pattern_status: " + p.pattern_status]),
        ctx.el("span", { "class": "an-badge" }, ["PYQ coverage: " + p.pyq_coverage_count])
      ]));
      if (p.structure && p.structure.total_questions) {
        pCard.appendChild(ctx.el("p", { "class": "subtle", style: "margin:6px 0;" }, [
          p.structure.total_questions + " Qs · " + p.structure.total_marks + " marks · " + p.structure.duration_minutes + " min" +
          (p.structure.negative_marking === false ? " · no negative marking" : "")
        ]));
      }
      (p.warnings || []).forEach(function (w) {
        pCard.appendChild(ctx.el("div", { "class": "an-disclosure" }, ["\u26A0\uFE0F " + w]));
      });
      container.appendChild(pCard);
    }

    /* Master KPI & Disclosure Strip */
    var kpi = ctx.el("div", { "class": "an-kpis" }, [
      ctx.el("div", { "class": "an-kpi" }, [ctx.el("strong", {}, [res.n.toLocaleString()]), ctx.el("span", {}, ["Active records (n)"])]),
      ctx.el("div", { "class": "an-kpi" }, [ctx.el("strong", {}, [res.totalBank.toLocaleString()]), ctx.el("span", {}, ["Total bank denominator"])]),
      ctx.el("div", { "class": "an-kpi" }, [ctx.el("strong", {}, [res.totalExcluded.toLocaleString()]), ctx.el("span", {}, ["Excluded rows"])]),
      ctx.el("div", { "class": "an-kpi" }, [ctx.el("strong", {}, [res.yearRange]), ctx.el("span", {}, ["Date range"])]),
      ctx.el("div", { "class": "an-kpi" }, [ctx.el("strong", {}, [res.crossLinkedQs.toLocaleString()]), ctx.el("span", {}, ["Cross-linked Qs (" + res.totalCrossLinks.toLocaleString() + " links)"])])
    ]);
    container.appendChild(kpi);

    var exclBreakdown = [];
    if (res.exclPractice) exclBreakdown.push(res.exclPractice + " practice-set");
    if (res.exclHistorical) exclBreakdown.push(res.exclHistorical + " historical");
    if (res.exclProfile) exclBreakdown.push(res.exclProfile + " outside profile");
    if (res.exclFolder) exclBreakdown.push(res.exclFolder + " other folders");
    if (res.exclYear) exclBreakdown.push(res.exclYear + " outside year filter");
    container.appendChild(disclosureBox(ctx,
      "Active sample: n = " + res.n + " / " + res.totalBank + " (" + pct(res.n, res.totalBank) + ") · " +
      "Date range: " + res.yearRange + (res.yearNullInMatched ? " (" + res.yearNullInMatched + " undated in active n)" : "") + " · " +
      "Excluded: " + res.totalExcluded + (exclBreakdown.length ? " [" + exclBreakdown.join(", ") + "]" : "") + " · " +
      "Filters: " + filterSummary
    ));

    if (res.n === 0) {
      container.appendChild(ctx.el("div", { "class": "an-card" }, [
        ctx.el("h3", {}, ["0 matching records in this filter"]),
        ctx.el("p", { "class": "subtle" }, [
          res.prof && res.prof.pyq_coverage_count === 0
            ? "This exam profile (" + res.prof.name + ") has 0 official PYQs in the repository. Switch Exam Profile to 'All historical exams' to inspect general pharmacy PYQs — never mistake other exams' PYQs for " + res.prof.name + " papers."
            : "No records match the current filters. Try widening the year range or clearing the exam folder filter."
        ])
      ]));
      return;
    }

    /* Confidence Breakdown */
    var confCard = ctx.el("div", { "class": "an-card" }, [
      ctx.el("h3", {}, ["Tag Confidence Breakdown (n = " + res.n + ")"]),
      disclosureBox(ctx, "Keyword-pass confidence labels · denominator n = " + res.n + " · " + res.yearRange + " · excluded = " + res.totalExcluded + " · " + filterSummary),
      ctx.el("div", { "class": "an-conf-row" }, [
        ctx.el("span", { "class": "an-badge ok" }, ["High: " + res.confCounts.h + " / " + res.n + " (" + pct(res.confCounts.h, res.n) + ")"]),
        ctx.el("span", { "class": "an-badge" }, ["Medium: " + res.confCounts.m + " / " + res.n + " (" + pct(res.confCounts.m, res.n) + ")"]),
        ctx.el("span", { "class": "an-badge warn" }, ["Low (subject-only, unverified): " + res.confCounts.l + " / " + res.n + " (" + pct(res.confCounts.l, res.n) + ")"]),
        ctx.el("span", { "class": "an-badge" }, ["Override (a): " + res.confCounts.a + " / " + res.n + " (" + pct(res.confCounts.a, res.n) + ")"])
      ])
    ]);
    container.appendChild(confCard);

    /* 1. Subject Weightage */
    var subjEntries = Object.keys(res.bySubj).map(function (s) { return [s, res.bySubj[s]]; });
    subjEntries.sort(function (a, b) { return b[1] - a[1]; });
    var maxSubj = subjEntries.length ? subjEntries[0][1] : 0;
    var subjCard = ctx.el("div", { "class": "an-card" }, [
      ctx.el("h3", {}, ["Subject Weightage"]),
      disclosureBox(ctx, "n = " + res.n + " / " + res.totalBank + " · date range: " + res.yearRange + " · excluded: " + res.totalExcluded + " · " + filterSummary)
    ]);
    subjEntries.forEach(function (pair) {
      var sName = pair[0], cnt = pair[1], lowC = res.bySubjLow[sName] || 0;
      var lowNote = lowC ? ("low-conf: " + lowC + " (" + pct(lowC, cnt) + ")") : "low-conf: 0";
      subjCard.appendChild(barRow(ctx, sName, cnt, res.n, maxSubj, lowNote, function () {
        ctx.practiceSubjects(sName, [sName]);
      }));
    });
    container.appendChild(subjCard);

    /* 2. Year-Wise Trends */
    var yearKeys = Object.keys(res.byYear).map(Number).sort(function (a, b) { return a - b; });
    var yearDenom = 0, maxYr = 0;
    yearKeys.forEach(function (y) { yearDenom += res.byYear[y]; if (res.byYear[y] > maxYr) maxYr = res.byYear[y]; });
    var yrCard = ctx.el("div", { "class": "an-card" }, [
      ctx.el("h3", {}, ["Year-Wise Trends"]),
      disclosureBox(ctx, "Dated rows n = " + yearDenom + " / " + res.n + " (" + pct(yearDenom, res.n) + ") · undated excluded from chart: " + res.yearNullInMatched + " · bank excluded: " + res.totalExcluded + " · " + res.yearRange)
    ]);
    if (!yearKeys.length) {
      yrCard.appendChild(ctx.el("p", { "class": "subtle" }, ["No dated records in this selection (all " + res.n + " rows have year: null)."]));
    } else {
      yearKeys.forEach(function (y) {
        yrCard.appendChild(barRow(ctx, String(y), res.byYear[y], yearDenom, maxYr, ""));
      });
    }
    container.appendChild(yrCard);

    /* 3. Cross-Subject Links (`extra` tags) */
    var pairEntries = Object.keys(res.pairCounts).map(function (k) { return [k, res.pairCounts[k]]; });
    pairEntries.sort(function (a, b) { return b[1] - a[1]; });
    var maxPair = pairEntries.length ? pairEntries[0][1] : 0;
    var crossCard = ctx.el("div", { "class": "an-card" }, [
      ctx.el("h3", {}, ["Cross-Subject Topic Links (extra tags, up to 3/question)"]),
      disclosureBox(ctx, "Questions with >=1 cross-subject link: " + res.crossLinkedQs + " / " + res.n + " (" + pct(res.crossLinkedQs, res.n) + ") · total secondary links: " + res.totalCrossLinks + " · " + res.yearRange + " · excluded: " + res.totalExcluded)
    ]);
    if (!pairEntries.length) {
      crossCard.appendChild(ctx.el("p", { "class": "subtle" }, ["No cross-subject extra links in this selection."]));
    } else {
      pairEntries.slice(0, 15).forEach(function (p) {
        crossCard.appendChild(barRow(ctx, p[0], p[1], res.n, maxPair, "secondary link"));
      });
    }
    container.appendChild(crossCard);

    /* 4. Top Topics */
    var topicEntries = Object.keys(res.byTopic)
      .filter(function (tid) { return !/-00$/.test(tid) && ctx.topicInfo[tid]; })
      .map(function (tid) { return [tid, res.byTopic[tid]]; });
    topicEntries.sort(function (a, b) { return b[1] - a[1]; });
    var maxTop = topicEntries.length ? topicEntries[0][1] : 0;
    var topCard = ctx.el("div", { "class": "an-card" }, [
      ctx.el("h3", {}, ["Top 20 Specific Syllabus Topics"]),
      disclosureBox(ctx, "Specific topic tags (excl. -00 fallbacks) · denominator n = " + res.n + " · " + res.yearRange + " · excluded: " + res.totalExcluded + " · " + filterSummary)
    ]);
    topicEntries.slice(0, 20).forEach(function (pair) {
      var tid = pair[0], cnt = pair[1], info = ctx.topicInfo[tid];
      topCard.appendChild(barRow(ctx, info[2] + " [" + info[1] + "]", cnt, res.n, maxTop, tid, function () {
        ctx.practiceTopics(info[2], [tid]);
      }));
    });
    container.appendChild(topCard);

    /* 5. Syllabus Coverage Gaps */
    var gaps = ctx.topics
      .filter(function (t) { return !/-00$/.test(t[0]) && t[1].indexOf("Screening") !== 0; })
      .map(function (t) { return { tid: t[0], sub: t[1], name: t[2], count: res.byTopic[t[0]] || 0 }; });
    gaps.sort(function (a, b) { return a.count - b.count || a.sub.localeCompare(b.sub); });
    var gapCard = ctx.el("div", { "class": "an-card" }, [
      ctx.el("h3", {}, ["Syllabus Coverage Gaps (Lowest 20 Non-Screening Topics)"]),
      disclosureBox(ctx, "Denominator n = " + res.n + " · " + res.yearRange + " · excluded: " + res.totalExcluded + " · " + filterSummary)
    ]);
    var tbl = ctx.el("table", { "class": "an-table" }, [
      ctx.el("thead", {}, [ctx.el("tr", {}, [
        ctx.el("th", {}, ["Topic"]),
        ctx.el("th", {}, ["Subject"]),
        ctx.el("th", {}, ["Count / n"]),
        ctx.el("th", {}, ["%"])
      ])])
    ]);
    var tb = ctx.el("tbody", {}, []);
    gaps.slice(0, 20).forEach(function (g) {
      tb.appendChild(ctx.el("tr", {}, [
        ctx.el("td", {}, [g.name]),
        ctx.el("td", {}, [g.sub]),
        ctx.el("td", {}, [g.count + " / " + res.n]),
        ctx.el("td", {}, [pctNum(g.count, res.n).toFixed(1) + "%"])
      ]));
    });
    tbl.appendChild(tb);
    gapCard.appendChild(tbl);
    container.appendChild(gapCard);
  }

  window.PYQ_ANALYTICS_LAB = {
    mount: function (container, ctx) {
      container.innerHTML = "";
      container.appendChild(ctx.el("p", { "class": "subtle" }, ["Loading provenance & exam profile sidecars\u2026"]));
      ensureSidecars(function () {
        render(container, ctx);
      });
    }
  };
})();
