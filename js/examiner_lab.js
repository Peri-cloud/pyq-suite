/* Examiner Intelligence Lab — lazy-loaded, file://-compatible sidecar module.
 * Exposes window.PYQ_EXAMINER_LAB.mount(container, ctx).
 * Strictly excludes PHARMATEST.IN practice sets and AI-generated variants from
 * historical PYQ statistics and option-position distributions.
 */
(function () {
  "use strict";

  var state = {
    profileId: "all_historical",
    examFolder: "",
    yearFrom: "",
    yearTo: "",
    shift: "",
    batch: "",
    subject: "",
    txFilter: "all",
    showVariants: true,
    famLimit: 12
  };
  var loadFlags = { idx: "idle", vars: "idle", prof: "idle" };

  function loadScript(src, cb) {
    try {
      var sc = document.createElement("script");
      sc.src = src;
      sc.async = true;
      sc.onload = function () { cb(true); };
      sc.onerror = function () { cb(false); };
      document.head.appendChild(sc);
    } catch (e) { cb(false); }
  }

  function ensureSidecars(done) {
    var pending = 0;
    function tick() { pending--; if (pending <= 0) done(); }
    if (loadFlags.idx === "idle") {
      if (window.PYQ_EXAMINER_INDEX && Array.isArray(window.PYQ_EXAMINER_INDEX.rows)) loadFlags.idx = "loaded";
      else {
        loadFlags.idx = "loading"; pending++;
        loadScript("data/examiner_index.js", function (ok) {
          loadFlags.idx = (ok && window.PYQ_EXAMINER_INDEX) ? "loaded" : "unavailable"; tick();
        });
      }
    }
    if (loadFlags.vars === "idle") {
      if (window.PYQ_GENERATED_VARIANTS && Array.isArray(window.PYQ_GENERATED_VARIANTS.variants)) loadFlags.vars = "loaded";
      else {
        loadFlags.vars = "loading"; pending++;
        loadScript("data/generated_variants.js", function (ok) {
          loadFlags.vars = (ok && window.PYQ_GENERATED_VARIANTS) ? "loaded" : "unavailable"; tick();
        });
      }
    }
    if (loadFlags.prof === "idle") {
      if (window.PYQ_EXAM_PROFILES && Array.isArray(window.PYQ_EXAM_PROFILES.profiles)) loadFlags.prof = "loaded";
      else {
        loadFlags.prof = "loading"; pending++;
        loadScript("data/exam_profiles.js", function (ok) {
          loadFlags.prof = (ok && window.PYQ_EXAM_PROFILES) ? "loaded" : "unavailable"; tick();
        });
      }
    }
    if (pending === 0) done();
  }

  function pct(a, b) { return b ? (100 * a / b).toFixed(2) + "%" : "0.00%"; }

  function findProfile(id) {
    var ps = (window.PYQ_EXAM_PROFILES && window.PYQ_EXAM_PROFILES.profiles) || [];
    for (var i = 0; i < ps.length; i++) if (ps[i].id === id) return ps[i];
    return null;
  }

  function compute(idx) {
    var lk = idx.lookups;
    var rows = idx.rows;
    var prof = state.profileId !== "all_historical" ? findProfile(state.profileId) : null;
    var profFolders = null;
    if (prof) {
      profFolders = {};
      (prof.exam_folders || []).forEach(function (ef) { profFolders[ef] = true; });
    }
    var yFrom = state.yearFrom ? Number(state.yearFrom) : null;
    var yTo = state.yearTo ? Number(state.yearTo) : null;

    var matched = 0;
    var exclKey = 0;
    var optCounts = [0, 0, 0, 0];
    var fmtCounts = new Array(lk.formats.length);
    for (var k = 0; k < fmtCounts.length; k++) fmtCounts[k] = 0;
    var confCounts = [0, 0, 0]; // low, med, high
    var matchedIds = {};
    var yrMin = null, yrMax = null, undated = 0;

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      // [id, folder_idx, test_idx, year_or_0, shift_idx, batch_idx, subject_idx, ans_idx, excl_key, fmt_mask, fmt_conf]
      var ef = lk.folders[r[1]];
      if (prof && !profFolders[ef]) continue;
      if (state.examFolder && ef !== state.examFolder) continue;
      var yr = r[3];
      if (yFrom !== null || yTo !== null) {
        if (!yr) continue;
        if (yFrom !== null && yr < yFrom) continue;
        if (yTo !== null && yr > yTo) continue;
      }
      if (state.shift && lk.shifts[r[4]] !== state.shift) continue;
      if (state.batch && lk.batches[r[5]] !== state.batch) continue;
      if (state.subject && lk.subjects[r[6]] !== state.subject) continue;

      matched++;
      matchedIds[r[0]] = true;
      if (!yr) undated++;
      else {
        if (yrMin === null || yr < yrMin) yrMin = yr;
        if (yrMax === null || yr > yrMax) yrMax = yr;
      }
      if (r[8]) exclKey++;
      else if (r[7] >= 0 && r[7] <= 3) optCounts[r[7]]++;

      var mask = r[9];
      for (var b = 0; b < lk.formats.length; b++) {
        if (mask & (1 << b)) fmtCounts[b]++;
      }
      confCounts[r[10]] = (confCounts[r[10]] || 0) + 1;
    }

    var optDenom = optCounts[0] + optCounts[1] + optCounts[2] + optCounts[3];
    return {
      matched: matched,
      matchedIds: matchedIds,
      exclPractice: idx.summary.excluded_practice_sets,
      exclKey: exclKey,
      optCounts: optCounts,
      optDenom: optDenom,
      fmtCounts: fmtCounts,
      confCounts: confCounts,
      undated: undated,
      yearRange: yrMin !== null ? (yrMin + "\u2013" + yrMax) : "No dated rows",
      prof: prof
    };
  }

  function render(container, ctx) {
    var el = ctx.el, on = ctx.on;
    container.innerHTML = "";

    if (loadFlags.idx !== "loaded" || !window.PYQ_EXAMINER_INDEX) {
      container.appendChild(el("div", { "class": "ex-warn" }, [
        "Could not load data/examiner_index.js (standalone mode). Run tools/analyze_examiner.py to generate it."
      ]));
      return;
    }

    var idx = window.PYQ_EXAMINER_INDEX;
    var lk = idx.lookups;
    var res = compute(idx);

    /* Years list */
    var ySeen = {}, years = [];
    for (var yi = 0; yi < idx.rows.length; yi++) {
      var yv = idx.rows[yi][3];
      if (yv && !ySeen[yv]) { ySeen[yv] = true; years.push(yv); }
    }
    years.sort(function (a, b) { return a - b; });

    /* Filter bar */
    var fBar = el("div", { "class": "ex-filters" }, []);
    function addSel(label, id, options, val, setter) {
      var wrap = el("div", {}, [el("label", { "for": id }, [label])]);
      var sel = el("select", { id: id }, []);
      options.forEach(function (o) { sel.appendChild(el("option", { value: o[0] }, [o[1]])); });
      sel.value = val;
      on(sel, "change", function () { setter(sel.value); render(container, ctx); });
      wrap.appendChild(sel);
      fBar.appendChild(wrap);
    }

    var profOpts = [["all_historical", "All historical exams (36 folders)"]];
    ((window.PYQ_EXAM_PROFILES && window.PYQ_EXAM_PROFILES.profiles) || []).forEach(function (p) {
      profOpts.push([p.id, p.name + " (" + p.pyq_coverage_count + " PYQs)"]);
    });
    addSel("Exam Profile", "ex-profile", profOpts, state.profileId, function (v) { state.profileId = v; state.examFolder = ""; state.famLimit = 12; });

    var folderOpts = [["", "All historical folders"]];
    lk.folders.forEach(function (f) { folderOpts.push([f, f]); });
    addSel("Exam Folder", "ex-folder", folderOpts, state.examFolder, function (v) { state.examFolder = v; state.famLimit = 12; });

    var yOpts = [["", "Any"]];
    years.forEach(function (y) { yOpts.push([String(y), String(y)]); });
    addSel("Year From", "ex-yfrom", yOpts, state.yearFrom, function (v) { state.yearFrom = v; });
    addSel("Year To", "ex-yto", yOpts, state.yearTo, function (v) { state.yearTo = v; });

    var shOpts = [["", "All shifts"]];
    lk.shifts.forEach(function (s) { if (s) shOpts.push([s, "Shift " + s]); });
    addSel("Shift", "ex-shift", shOpts, state.shift, function (v) { state.shift = v; });

    var btOpts = [["", "All batches"]];
    lk.batches.forEach(function (b) { if (b) btOpts.push([b, "Batch " + b]); });
    addSel("Batch", "ex-batch", btOpts, state.batch, function (v) { state.batch = v; });

    var sjOpts = [["", "All subjects"]];
    lk.subjects.forEach(function (s) { sjOpts.push([s, s]); });
    addSel("Subject", "ex-subject", sjOpts, state.subject, function (v) { state.subject = v; });

    container.appendChild(fBar);

    /* KPI / Disclosure summary */
    container.appendChild(el("div", { "class": "ex-disclosure" }, [
      "Historical PYQs in filter: n = " + res.matched + " / " + idx.summary.total_bank_records +
      " · Date range: " + res.yearRange + (res.undated ? " (" + res.undated + " undated)" : "") +
      " · Excluded practice sets (PHARMATEST.IN): " + res.exclPractice +
      " · Excluded flagged/conflicting keys (for A/B/C/D): " + res.exclKey +
      " · AI-generated variants included in stats: 0"
    ]));

    /* 1. Provenance-gated A/B/C/D Option-Position Stats */
    var optCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Option-Position Distribution (A / B / C / D)"]),
      el("div", { "class": "ex-warn" }, [
        "\u26A0\uFE0F ANTI-FOLKLORE WARNING: " + (idx.anti_folklore_warning || "Historical letter distribution is descriptive only; never use letter frequency to guess.")
      ]),
      el("div", { "class": "ex-disclosure" }, [
        "option_order_verified: false · denominator = " + res.optDenom +
        " (A+B+C+D) · excluded_practice_sets = " + res.exclPractice +
        " · excluded_flagged_keys = " + res.exclKey + " · " + res.yearRange
      ])
    ]);
    var maxOpt = Math.max(res.optCounts[0], res.optCounts[1], res.optCounts[2], res.optCounts[3], 1);
    ["A", "B", "C", "D"].forEach(function (ltr, i) {
      var c = res.optCounts[i];
      var w = res.optDenom ? Math.round(100 * c / maxOpt) : 0;
      var fill = el("div", { "class": "ex-bar-fill" }, []);
      fill.style.width = w + "%";
      optCard.appendChild(el("div", { "class": "ex-bar-row" }, [
        el("div", { "class": "ex-bar-head" }, [
          el("strong", {}, ["Option " + ltr]),
          el("span", { "class": "subtle" }, [c + " / " + res.optDenom + " (" + pct(c, res.optDenom) + ")"])
        ]),
        el("div", { "class": "ex-bar-track" }, [fill])
      ]));
    });
    container.appendChild(optCard);

    /* 2. Question-Format Classifier (18 formats, multi-label) */
    var fmtCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Question-Format Classification (18 canonical formats, multi-label)"]),
      el("div", { "class": "ex-disclosure" }, [
        "Denominator n = " + res.matched + " historical PYQs (percentages may exceed 100% due to multi-label tagging) · " +
        "Heuristic confidence — High: " + res.confCounts[2] + ", Medium: " + res.confCounts[1] + ", Low: " + res.confCounts[0]
      ])
    ]);
    var fmtItems = lk.formats.map(function (f, i) { return { label: f.label, key: f.key, count: res.fmtCounts[i] }; });
    fmtItems.sort(function (a, b) { return b.count - a.count; });
    var maxFmt = fmtItems.length ? Math.max(fmtItems[0].count, 1) : 1;
    fmtItems.forEach(function (fi) {
      var fill = el("div", { "class": "ex-bar-fill" }, []);
      fill.style.width = res.matched ? Math.round(100 * fi.count / maxFmt) + "%" : "0%";
      fmtCard.appendChild(el("div", { "class": "ex-bar-row" }, [
        el("div", { "class": "ex-bar-head" }, [
          el("span", { "class": "ex-bar-label" }, [fi.label]),
          el("span", { "class": "subtle" }, [fi.count + " / " + res.matched + " (" + pct(fi.count, res.matched) + ")"])
        ]),
        el("div", { "class": "ex-bar-track" }, [fill])
      ]));
    });
    container.appendChild(fmtCard);

    /* 3. Assertion-Reason & Statement Conventions */
    var convCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Assertion–Reasoning & Statement Option Conventions"]),
      el("div", { "class": "ex-disclosure" }, [
        "Actual observed A/B/C/D wording preserved per exam folder — never assume a universal option letter mapping across exams."
      ])
    ]);
    var convTbl = el("table", { "class": "an-table" }, [
      el("thead", {}, [el("tr", {}, [el("th", {}, ["Type"]), el("th", {}, ["Exam Folder"]), el("th", {}, ["Observed Option Mapping"]), el("th", {}, ["Count"])])])
    ]);
    var ctb = el("tbody", {}, []);
    (idx.ar_conventions || []).slice(0, 6).forEach(function (c) {
      ctb.appendChild(el("tr", {}, [el("td", {}, ["AR"]), el("td", {}, [c.exam_folder]), el("td", { style: "font-size:.76rem;" }, [c.option_signature]), el("td", {}, [String(c.count)])]));
    });
    (idx.statement_conventions || []).slice(0, 6).forEach(function (c) {
      ctb.appendChild(el("tr", {}, [el("td", {}, ["Stmt"]), el("td", {}, [c.exam_folder]), el("td", { style: "font-size:.76rem;" }, [c.option_signature]), el("td", {}, [String(c.count)])]));
    });
    convTbl.appendChild(ctb);
    convCard.appendChild(convTbl);
    container.appendChild(convCard);

    /* 4. Side-by-Side Transformation Comparison (Concept Families) */
    var famCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Concept-Family & Transformation Comparison (Side by Side)"]),
      el("div", { "class": "ex-disclosure" }, [
        "Showing multi-paper clusters from " + idx.summary.concept_family_count + " total concept families (top 250 indexed). Every source record is preserved separately with exam/year/test link."
      ])
    ]);
    var txBar = el("div", { "class": "syl-tabs" }, []);
    ["all", "key_conflict", "option_swap", "drug_class_substitution", "unit_value_change", "negation_swap", "exact_reuse"].forEach(function (tx) {
      var tb = el("button", { "class": "btn sm" + (state.txFilter === tx ? " primary" : ""), type: "button" }, [tx.replace(/_/g, " ")]);
      on(tb, "click", function () { state.txFilter = tx; state.famLimit = 12; render(container, ctx); });
      txBar.appendChild(tb);
    });
    famCard.appendChild(txBar);

    var fams = (idx.concept_families || []).filter(function (f) {
      if (state.txFilter !== "all" && f.transformations.indexOf(state.txFilter) === -1) return false;
      for (var j = 0; j < f.records.length; j++) if (res.matchedIds[f.records[j].id]) return true;
      return false;
    });
    famCard.appendChild(el("p", { "class": "subtle" }, [fams.length + " matching concept famil" + (fams.length === 1 ? "y" : "ies") + " · showing " + Math.min(fams.length, state.famLimit)]));
    fams.slice(0, state.famLimit).forEach(function (fam) {
      var box = el("div", { "class": "ex-fam" + (fam.has_key_conflict ? " conflict" : "") }, [
        el("div", { "class": "ex-fam-head" }, [
          el("strong", {}, [fam.family_id + " · " + fam.paper_count + " papers (" + fam.record_count + " rows)"]),
          el("span", {}, fam.transformations.map(function (t) {
            return el("span", { "class": "ex-badge" + (t === "key_conflict" ? " conflict" : "") }, [t.replace(/_/g, " ")]);
          }))
        ]),
        el("div", { "class": "subtle", style: "margin:4px 0 6px;" }, [fam.stem_preview])
      ]);
      var grid = el("div", { "class": "ex-compare-grid" }, []);
      fam.records.slice(0, 4).forEach(function (rec) {
        grid.appendChild(el("div", { "class": "ex-cmp-col" }, [
          el("div", { "class": "ex-cmp-meta" }, ["#" + rec.id + " · " + rec.exam_folder + " / " + rec.test + " (Q" + (rec.no || "?") + ")"]),
          el("div", { style: "font-size:.78rem;margin:3px 0;" }, [rec.question]),
          el("div", { "class": "subtle", style: "font-size:.74rem;" }, [
            "A) " + rec.opts.A + " | B) " + rec.opts.B + " | C) " + rec.opts.C + " | D) " + rec.opts.D
          ]),
          el("div", { style: "font-size:.76rem;font-weight:700;margin-top:3px;" }, [
            "Key: " + rec.answer + " (" + rec.answer_text + ")"
          ])
        ]));
      });
      box.appendChild(grid);
      famCard.appendChild(box);
    });
    if (fams.length > state.famLimit) {
      var more = el("button", { "class": "btn sm", type: "button" }, ["Show 12 more families"]);
      on(more, "click", function () { state.famLimit += 12; render(container, ctx); });
      famCard.appendChild(more);
    }
    container.appendChild(famCard);

    /* 5. Separate AI-Generated Practice Variants Section */
    var varCard = el("div", { "class": "ex-card ex-variants-wrap" }, []);
    var vHead = el("div", { "class": "ex-fam-head" }, [
      el("h2", { style: "margin:0;" }, ["AI Practice Variants (Strictly Isolated)"]),
      el("span", { "class": "ex-badge ai" }, ["AI-GENERATED PRACTICE VARIANT \u2014 NOT A PYQ"]),
      (function () {
        var tog = el("button", { "class": "btn sm", type: "button" }, [state.showVariants ? "Hide drawer" : "Open drawer"]);
        on(tog, "click", function () { state.showVariants = !state.showVariants; render(container, ctx); });
        return tog;
      })()
    ]);
    varCard.appendChild(vHead);
    varCard.appendChild(el("div", { "class": "ex-disclosure" }, [
      "Contribution to historical PYQ counts: 0 · Contribution to A/B/C/D option-position stats: 0 · Never merged into #pyq-data-json."
    ]));
    if (state.showVariants) {
      var vs = (window.PYQ_GENERATED_VARIANTS && window.PYQ_GENERATED_VARIANTS.variants) || [];
      if (!vs.length) {
        varCard.appendChild(el("p", { "class": "subtle" }, ["data/generated_variants.js not loaded or empty."]));
      } else {
        vs.forEach(function (v) {
          var det = el("details", { "class": "ex-var-item" }, [
            el("summary", {}, [
              el("span", { "class": "ex-badge ai" }, ["AI-GENERATED PRACTICE VARIANT \u2014 NOT A PYQ"]),
              " " + v.variant_id + " · parent #" + v.parent_question_id + " · " + v.transformation_type.replace(/_/g, " ")
            ]),
            el("div", { style: "margin:6px 0;font-weight:600;" }, [v.question]),
            el("div", { "class": "subtle", style: "font-size:.8rem;" }, [
              "A) " + v.options.A + "   B) " + v.options.B + "   C) " + v.options.C + "   D) " + v.options.D
            ]),
            el("div", { style: "margin-top:6px;font-size:.8rem;" }, [
              el("strong", {}, ["AI-proposed answer (unverified): " + v.proposed_answer]), " — " + v.rationale
            ]),
            el("div", { "class": "subtle", style: "font-size:.74rem;margin-top:3px;" }, ["Parent source ref: " + v.parent_exam_ref])
          ]);
          varCard.appendChild(det);
        });
      }
    }
    container.appendChild(varCard);
  }

  window.PYQ_EXAMINER_LAB = {
    mount: function (container, ctx) {
      container.innerHTML = "";
      container.appendChild(ctx.el("p", { "class": "subtle" }, ["Loading examiner index & isolated AI variants\u2026"]));
      ensureSidecars(function () { render(container, ctx); });
    }
  };
})();
