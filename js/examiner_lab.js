/* Examiner Intelligence Lab v3 — lazy-loaded, file://-compatible sidecar module.
 * Exposes window.PYQ_EXAMINER_LAB.mount(container, ctx) plus pure calculator helpers.
 * 7 sub-tabs:
 *   1. Overview & A/B/C/D
 *   2. How Questions Are Framed
 *   3. Trap Words & Option Rules
 *   4. Elimination Playbook
 *   5. Transformations & AI Variants
 *   6. Match-the-Following Lab
 *   7. Formulas & Schedules
 * Strictly excludes PHARMATEST.IN practice sets and AI-generated variants from
 * historical PYQ statistics and option-position distributions.
 */
(function () {
  "use strict";

  var state = {
    activeTab: "overview", // overview | framing | traps | playbook | transforms | match | formulas
    profileId: "all_historical",
    examFolder: "",
    yearFrom: "",
    yearTo: "",
    shift: "",
    batch: "",
    subject: "",
    txFilter: "all",
    trapQuery: "",
    stemQuery: "",
    fsQuery: "",
    fsSubView: "formulas", // formulas | schedules | calc
    showVariants: true,
    famLimit: 12
  };
  var loadFlags = { idx: "idle", vars: "idle", prof: "idle", pb: "idle" };

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  /* Pure offline Pediatric Dose calculator (Young, Dilling, Clark, Fried). */
  function calcPediatricDoses(adultDoseMg, ageYears, ageMonths, weightKg) {
    var adult = Number(adultDoseMg);
    if (!isFinite(adult) || adult <= 0) {
      return { valid: false, error: "Enter a positive adult dose (mg)." };
    }
    var hasY = (ageYears !== "" && ageYears !== null && ageYears !== undefined && isFinite(Number(ageYears)));
    var hasM = (ageMonths !== "" && ageMonths !== null && ageMonths !== undefined && isFinite(Number(ageMonths)));
    var yrs = hasY ? Number(ageYears) : 0;
    var mos = hasM ? Number(ageMonths) : 0;
    var effYears = yrs > 0 ? yrs : (mos > 0 ? mos / 12 : 0);
    var effMonths = mos > 0 ? mos : (yrs > 0 ? yrs * 12 : 0);
    var wtKg = (weightKg !== "" && weightKg !== null && weightKg !== undefined && isFinite(Number(weightKg))) ? Number(weightKg) : 0;
    var wtLb = wtKg > 0 ? wtKg * 2.20462 : 0;
    return {
      valid: true,
      adult_dose_mg: round2(adult),
      effective_years: round2(effYears),
      effective_months: round2(effMonths),
      weight_lb: wtLb > 0 ? round2(wtLb) : null,
      young_mg: effYears > 0 ? round2((effYears / (effYears + 12)) * adult) : null,
      dilling_mg: effYears > 0 ? round2((effYears / 20) * adult) : null,
      clark_mg: wtLb > 0 ? round2((wtLb / 150) * adult) : null,
      fried_mg: effMonths > 0 ? round2((effMonths / 150) * adult) : null
    };
  }

  /* Pure offline Alligation Alternate & % w/v dilution calculator. */
  function calcAlligation(higherPct, lowerPct, targetPct, finalVolumeMl) {
    var high = Number(higherPct);
    var low = Number(lowerPct);
    var target = Number(targetPct);
    var vol = Number(finalVolumeMl);
    if (!isFinite(high) || !isFinite(low) || !isFinite(target) || !isFinite(vol) || vol <= 0) {
      return { valid: false, error: "Enter valid numeric strengths and a positive final volume (mL)." };
    }
    if (low < 0 || high <= target || target <= low) {
      return { valid: false, error: "Target % must lie strictly between Lower % and Higher % (High > Target > Low >= 0)." };
    }
    var partsHigh = target - low;
    var partsLow = high - target;
    var totalParts = partsHigh + partsLow;
    var volHigh = (partsHigh / totalParts) * vol;
    var volLow = (partsLow / totalParts) * vol;
    return {
      valid: true,
      parts_high: round2(partsHigh),
      parts_low: round2(partsLow),
      total_parts: round2(totalParts),
      vol_high_ml: round2(volHigh),
      vol_low_ml: round2(volLow),
      ratio_label: round2(partsHigh) + " : " + round2(partsLow),
      check_active_g: round2((vol * target) / 100)
    };
  }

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
    if (loadFlags.pb === "idle") {
      if (window.PYQ_EXAMINER_PLAYBOOK && Array.isArray(window.PYQ_EXAMINER_PLAYBOOK.trap_words)) loadFlags.pb = "loaded";
      else {
        loadFlags.pb = "loading"; pending++;
        loadScript("data/examiner_playbook.js", function (ok) {
          loadFlags.pb = (ok && window.PYQ_EXAMINER_PLAYBOOK) ? "loaded" : "unavailable"; tick();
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

  function drillButton(ctx, label, ids) {
    var btn = ctx.el("button", { "class": "btn sm primary", type: "button" }, [label + " (" + (ids ? ids.length : 0) + ")"]);
    btn.disabled = !(ids && ids.length && typeof ctx.launchCustomDrill === "function");
    ctx.on(btn, "click", function () {
      if (ctx.launchCustomDrill && ids && ids.length) ctx.launchCustomDrill(label, ids);
    });
    return btn;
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

    var matched = 0, exclKey = 0;
    var optCounts = [0, 0, 0, 0];
    var fmtCounts = new Array(lk.formats.length);
    for (var k = 0; k < fmtCounts.length; k++) fmtCounts[k] = 0;
    var confCounts = [0, 0, 0];
    var matchedIds = {};
    var yrMin = null, yrMax = null, undated = 0;

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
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
      for (var b = 0; b < lk.formats.length; b++) if (mask & (1 << b)) fmtCounts[b]++;
      confCounts[r[10]] = (confCounts[r[10]] || 0) + 1;
    }

    var optDenom = optCounts[0] + optCounts[1] + optCounts[2] + optCounts[3];
    return {
      matched: matched, matchedIds: matchedIds,
      exclPractice: idx.summary.excluded_practice_sets, exclKey: exclKey,
      optCounts: optCounts, optDenom: optDenom,
      fmtCounts: fmtCounts, confCounts: confCounts,
      undated: undated,
      yearRange: yrMin !== null ? (yrMin + "\u2013" + yrMax) : "No dated rows",
      prof: prof
    };
  }

  function renderFilterBar(container, ctx, idx) {
    var el = ctx.el, on = ctx.on, lk = idx.lookups;
    var ySeen = {}, years = [];
    for (var yi = 0; yi < idx.rows.length; yi++) {
      var yv = idx.rows[yi][3];
      if (yv && !ySeen[yv]) { ySeen[yv] = true; years.push(yv); }
    }
    years.sort(function (a, b) { return a - b; });

    var fBar = el("div", { "class": "ex-filters" }, []);
    function addSel(label, id, options, val, setter) {
      var wrap = el("div", {}, [el("label", { "for": id }, [label])]);
      var sel = el("select", { id: id }, []);
      options.forEach(function (o) { sel.appendChild(el("option", { value: o[0] }, [o[1]])); });
      sel.value = val;
      on(sel, "change", function () { setter(sel.value); render(container, ctx); });
      wrap.appendChild(sel); fBar.appendChild(wrap);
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
  }

  function renderOverviewTab(container, ctx, idx, res) {
    var el = ctx.el, lk = idx.lookups;
    container.appendChild(el("div", { "class": "ex-disclosure" }, [
      "Historical PYQs in filter: n = " + res.matched + " / " + idx.summary.total_bank_records +
      " · Date range: " + res.yearRange + (res.undated ? " (" + res.undated + " undated)" : "") +
      " · Excluded practice sets (PHARMATEST.IN): " + res.exclPractice +
      " · Excluded flagged/conflicting keys (for A/B/C/D): " + res.exclKey +
      " · AI-generated variants included in stats: 0"
    ]));

    /* 1. Provenance-gated A/B/C/D */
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
      var fill = el("div", { "class": "ex-bar-fill" }, []);
      fill.style.width = res.optDenom ? Math.round(100 * c / maxOpt) + "%" : "0%";
      optCard.appendChild(el("div", { "class": "ex-bar-row" }, [
        el("div", { "class": "ex-bar-head" }, [
          el("strong", {}, ["Option " + ltr]),
          el("span", { "class": "subtle" }, [c + " / " + res.optDenom + " (" + pct(c, res.optDenom) + ")"])
        ]),
        el("div", { "class": "ex-bar-track" }, [fill])
      ]));
    });
    container.appendChild(optCard);

    /* 2. 18-Format Breakdown */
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

    /* 3. AR & Statement Conventions */
    var convCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Assertion\u2013Reasoning & Statement Option Conventions"]),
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
  }

  function renderFramingTab(container, ctx, pb) {
    var el = ctx.el;
    if (!pb) {
      container.appendChild(el("div", { "class": "ex-warn" }, ["data/examiner_playbook.js not loaded (standalone mode)."]));
      return;
    }
    container.appendChild(el("div", { "class": "ex-disclosure" }, [
      "Historical PYQs denominator: n = " + pb.denominator + " · Excluded PHARMATEST.IN practice sets: " + pb.excluded_practice_sets + " · AI variants excluded: true"
    ]));

    /* Exam-by-Exam Fingerprint Table */
    var fpCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Exam-by-Exam Framing Fingerprint"]),
      el("p", { "class": "subtle", style: "margin:0 0 8px;" }, ["Real historical framing percentages across 8 major exam bodies (descriptive only; never pool across exams without context)."])
    ]);
    var tbl = el("table", { "class": "an-table" }, [
      el("thead", {}, [el("tr", {}, [
        el("th", {}, ["Exam"]), el("th", {}, ["n"]), el("th", {}, ["NOT/EXCEPT %"]),
        el("th", {}, ["All/None %"]), el("th", {}, ["Calc %"]), el("th", {}, ["Match %"]),
        el("th", {}, ["Clinical %"]), el("th", {}, ["Law %"])
      ])])
    ]);
    var tb = el("tbody", {}, []);
    (pb.exam_fingerprints || []).forEach(function (e) {
      tb.appendChild(el("tr", {}, [
        el("td", {}, [el("strong", {}, [e.label])]),
        el("td", {}, [String(e.total)]),
        el("td", {}, [e.neg_except_pct + "%"]),
        el("td", {}, [e.all_none_pct + "%"]),
        el("td", {}, [e.calc_pct + "%"]),
        el("td", {}, [e.match_pct + "%"]),
        el("td", {}, [e.clinical_pct + "%"]),
        el("td", {}, [e.law_pct + "%"])
      ]));
    });
    tbl.appendChild(tb);
    fpCard.appendChild(tbl);
    container.appendChild(fpCard);

    /* 8 Core Stem Templates */
    var tCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["8 Core Stem Templates & How to Defeat Them"]),
      el("div", { "class": "ex-disclosure" }, ["One-click 'Drill These PYQs' buttons launch clean historical PYQs strictly excluding PHARMATEST.IN and AI variants."])
    ]);
    (pb.framing_templates || []).forEach(function (t) {
      tCard.appendChild(el("div", { "class": "ex-pb-card" }, [
        el("div", { "class": "ex-fam-head" }, [
          el("strong", {}, [t.name]),
          el("span", { "class": "ex-badge" }, [t.count + " / " + pb.denominator + " (" + t.pct + "%)"])
        ]),
        el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["How examiners frame it: "]), t.how_examiners_frame_it]),
        el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Common mistake: "]), t.common_candidate_mistake]),
        el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Safe approach: "]), t.safe_approach]),
        el("div", { style: "margin-top:6px;" }, [drillButton(ctx, "Drill These PYQs: " + t.name, t.sample_ids)])
      ]));
    });
    container.appendChild(tCard);
  }

  function renderTrapsTab(container, ctx, pb) {
    var el = ctx.el, on = ctx.on;
    if (!pb) {
      container.appendChild(el("div", { "class": "ex-warn" }, ["data/examiner_playbook.js not loaded (standalone mode)."]));
      return;
    }

    /* Option-Structure Reality Check */
    var optCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Option-Structure Reality Check (Clean Historical Keys)"]),
      el("div", { "class": "ex-warn" }, [
        "\u26A0\uFE0F ANTI-FOLKLORE WARNING: Keyed percentages below are descriptive only over clean historical PYQs (excl. " +
        pb.excluded_practice_sets + " practice sets and " + pb.excluded_flagged_keys_for_option_rates +
        " flagged keys). Always apply the logical decision rule — NEVER guess blindly from a historical percentage."
      ])
    ]);
    (pb.option_structures || []).forEach(function (o) {
      optCard.appendChild(el("div", { "class": "ex-pb-card" }, [
        el("div", { "class": "ex-fam-head" }, [
          el("strong", {}, [o.label + " \u2014 " + o.decision_rule]),
          el("span", { "class": "ex-badge" }, [
            "keyed " + o.keyed_count + " / " + o.present_count + " (" + o.keyed_rate_pct + "% when present; n=" + o.denominator + ")"
          ])
        ]),
        el("div", { "class": "ex-pb-line" }, [o.rule_summary]),
        el("div", { "class": "subtle", style: "font-size:.75rem;margin:3px 0 6px;" }, [o.anti_folklore_note]),
        drillButton(ctx, "Practice Trap Drill: " + o.label, o.drill_ids)
      ]));
    });
    container.appendChild(optCard);

    /* 17-Category Trigger Word Matrix with Search */
    var trCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["17-Category Stem Trigger & Trap Matrix"])
    ]);
    var searchIn = el("input", { type: "search", "class": "ex-search-in", placeholder: "Filter trap words or rules (e.g. EXCEPT, renal, schedule, antidote)\u2026", value: state.trapQuery }, []);
    on(searchIn, "input", function () {
      state.trapQuery = searchIn.value;
      renderTrapRows();
    });
    trCard.appendChild(searchIn);
    var rowsBox = el("div", {}, []);
    trCard.appendChild(rowsBox);

    function renderTrapRows() {
      rowsBox.innerHTML = "";
      var q = state.trapQuery.trim().toLowerCase();
      var list = (pb.trap_words || []).filter(function (tw) {
        if (!q) return true;
        return (tw.label + " " + tw.trap_mechanism + " " + tw.safe_reaction_rule).toLowerCase().indexOf(q) !== -1;
      });
      rowsBox.appendChild(el("div", { "class": "ex-disclosure" }, [
        list.length + " / " + (pb.trap_words || []).length + " categories shown · Denominator n = " + pb.denominator + " historical PYQs (excl. " + pb.excluded_practice_sets + " practice sets)"
      ]));
      list.forEach(function (tw) {
        rowsBox.appendChild(el("div", { "class": "ex-pb-card" }, [
          el("div", { "class": "ex-fam-head" }, [
            el("strong", {}, [tw.label]),
            el("span", { "class": "ex-badge" }, [tw.count + " / " + pb.denominator + " (" + tw.pct + "%)"])
          ]),
          el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Trap mechanism: "]), tw.trap_mechanism]),
          el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Safe reaction rule: "]), tw.safe_reaction_rule]),
          el("div", { style: "margin-top:6px;" }, [drillButton(ctx, "Practice Trap Drill: " + tw.label, tw.drill_ids)])
        ]));
      });
    }
    renderTrapRows();
    container.appendChild(trCard);
  }

  function renderPlaybookTab(container, ctx, pb) {
    var el = ctx.el, on = ctx.on;
    if (!pb) {
      container.appendChild(el("div", { "class": "ex-warn" }, ["data/examiner_playbook.js not loaded (standalone mode)."]));
      return;
    }

    /* 7 Evidence-Based Elimination Methods */
    var mCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["7 Evidence-Based Pharmacy Elimination Methods"]),
      el("p", { "class": "subtle", style: "margin:0 0 8px;" }, ["Zero letter-frequency folklore. Every method uses pharmacology, pharmaceutics, law, logic, or dimensional checks."])
    ]);
    var mGrid = el("div", { "class": "ex-compare-grid" }, []);
    (pb.elimination_methods || []).forEach(function (m) {
      var ul = el("ul", { style: "margin:4px 0 0 16px;padding:0;font-size:.8rem;" }, []);
      (m.steps || []).forEach(function (s) { ul.appendChild(el("li", { style: "margin:2px 0;" }, [s])); });
      mGrid.appendChild(el("div", { "class": "ex-cmp-col" }, [
        el("strong", {}, [m.name]),
        el("div", { "class": "subtle", style: "font-size:.73rem;margin:2px 0;" }, ["Best for: " + m.best_for]),
        ul
      ]));
    });
    mCard.appendChild(mGrid);
    container.appendChild(mCard);

    /* 14-Row Interactive INN Drug-Stem Decoder */
    var innCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Interactive INN Drug-Stem Decoder (14 stems & look-alike traps)"])
    ]);
    var stemIn = el("input", { type: "search", "class": "ex-search-in", placeholder: "Search INN stem, class, or trap (e.g. -azole, -olol, nystatin, CYP)\u2026", value: state.stemQuery }, []);
    on(stemIn, "input", function () { state.stemQuery = stemIn.value; renderStems(); });
    innCard.appendChild(stemIn);
    var stemBox = el("div", {}, []);
    innCard.appendChild(stemBox);

    function renderStems() {
      stemBox.innerHTML = "";
      var q = state.stemQuery.trim().toLowerCase();
      var list = (pb.inn_drug_stems || []).filter(function (s) {
        if (!q) return true;
        return (s.stem + " " + s.pharm_class + " " + s.mechanism_cue + " " + s.look_alike_trap).toLowerCase().indexOf(q) !== -1;
      });
      list.forEach(function (s) {
        var isHighTrap = /HIGH TRAP|4-Class Trap|Nystatin/i.test(s.look_alike_trap + " " + s.pharm_class);
        stemBox.appendChild(el("div", { "class": "ex-pb-card" + (isHighTrap ? " conflict" : "") }, [
          el("div", { "class": "ex-fam-head" }, [
            el("strong", {}, [s.stem + " — " + s.pharm_class]),
            el("span", { "class": "ex-badge" + (isHighTrap ? " conflict" : "") }, [s.count + " PYQs (" + s.pct + "%)"])
          ]),
          el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Mechanism cue: "]), s.mechanism_cue]),
          el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Look-alike trap: "]), s.look_alike_trap]),
          el("div", { style: "margin-top:6px;" }, [drillButton(ctx, "Drill Stem PYQs: " + s.stem, s.drill_ids)])
        ]));
      });
    }
    renderStems();
    container.appendChild(innCard);

    /* 7 Core Subject Cheat Cards */
    var scCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["7 Core Pharmacy Subject Elimination Cheat Cards"])
    ]);
    var scGrid = el("div", { "class": "ex-compare-grid" }, []);
    (pb.subject_cheat_cards || []).forEach(function (card) {
      var ul = el("ul", { style: "margin:4px 0 0 16px;padding:0;font-size:.79rem;" }, []);
      (card.checks || []).forEach(function (c) { ul.appendChild(el("li", { style: "margin:2px 0;" }, [c])); });
      scGrid.appendChild(el("div", { "class": "ex-cmp-col" }, [el("strong", {}, [card.subject]), ul]));
    });
    scCard.appendChild(scGrid);
    container.appendChild(scCard);
  }

  function renderTransformsTab(container, ctx, idx, res) {
    var el = ctx.el, on = ctx.on;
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

    /* Separate AI-Generated Practice Variants */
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
      if (!vs.length) varCard.appendChild(el("p", { "class": "subtle" }, ["data/generated_variants.js not loaded or empty."]));
      else vs.forEach(function (v) {
        varCard.appendChild(el("details", { "class": "ex-var-item" }, [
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
        ]));
      });
    }
    container.appendChild(varCard);
  }

  function renderMatchTab(container, ctx, pb) {
    var el = ctx.el;
    var mtf = pb && pb.match_the_following;
    if (!mtf) {
      container.appendChild(el("div", { "class": "ex-warn" }, ["Match-the-Following playbook data not loaded (standalone mode or older examiner_playbook.js)."]));
      return;
    }
    var em = mtf.elimination_math || {};
    container.appendChild(el("div", { "class": "ex-disclosure" }, [
      "Historical MTFs: n = " + mtf.total_mtf + " / " + mtf.denominator + " (" + mtf.pct_of_historical + "%) · " +
      "Parsed option matrices: " + mtf.parsed_matrix_count + " · Mismatched/inversion stems: " + mtf.mismatched_inversion_count + " · " +
      "Excluded PHARMATEST.IN practice sets: " + mtf.excluded_practice_sets + " · AI variants excluded: true"
    ]));

    /* 1. Elimination Math KPI Strip */
    var kpis = [
      ["Total MTFs", String(mtf.total_mtf) + " (" + mtf.parsed_matrix_count + " parsed)"],
      ["Golden Column", em.golden_column_pct + "% (" + em.golden_column_count + ")"],
      ["1-Anchor 100% Solve", em.one_anchor_solves_100_pct + "%"],
      ["2-Anchor 100% Solve", em.two_anchors_solve_100_pct + "%"],
      ["Avg Wrong Elim (1 Pair)", em.avg_wrong_eliminated_by_1_pair + " / 3"]
    ];
    var kGrid = el("div", { "class": "an-kpis" }, []);
    kpis.forEach(function (k) {
      kGrid.appendChild(el("div", { "class": "an-kpi" }, [
        el("strong", {}, [k[1]]),
        el("span", {}, [k[0]])
      ]));
    });
    container.appendChild(kGrid);

    /* 2. 5-Step Tackle Protocol */
    var sCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["5-Step Match-the-Following Tackle Protocol"]),
      el("p", { "class": "subtle", style: "margin:0 0 8px;" }, ["Evidence-based vertical-scan & anchor-elimination workflow grounded directly in the mined option matrices."])
    ]);
    (mtf.tackle_steps || []).forEach(function (st) {
      sCard.appendChild(el("div", { "class": "ex-pb-card" }, [
        el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Step " + st.step + ": " + st.title])]),
        el("div", { "class": "ex-pb-line subtle" }, [st.detail])
      ]));
    });
    container.appendChild(sCard);

    /* 3. Trap & Pattern Cards with Drill Buttons */
    var trCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Match-the-Following Traps & Instant-Solve Patterns"])
    ]);
    (mtf.trap_breakdown || []).forEach(function (t) {
      var isDanger = (t.id === "asymmetric_4x5" || t.id === "swap_pair_twin" || t.id === "mismatched_inversion");
      trCard.appendChild(el("div", { "class": "ex-pb-card" + (isDanger ? " conflict" : "") }, [
        el("div", { "class": "ex-fam-head" }, [
          el("strong", {}, [t.title]),
          el("span", { "class": "ex-badge" + (isDanger ? " conflict" : "") }, [t.count + " MTFs (" + t.pct + "%)"])
        ]),
        el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Why it traps: "]), t.why_it_traps]),
        el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Counter-move: "]), t.counter_move]),
        el("div", { style: "margin-top:6px;" }, [drillButton(ctx, "Drill These MTFs: " + t.title, t.drill_ids)])
      ]));
    });
    container.appendChild(trCard);

    /* 4. Exam & Notation Breakdown */
    var exCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Exam Breakdown & Notation Formats"])
    ]);
    var eTbl = el("table", { "class": "an-table" }, [
      el("thead", {}, [el("tr", {}, [el("th", {}, ["Exam"]), el("th", {}, ["MTFs"]), el("th", {}, ["Exam Total"]), el("th", {}, ["%"]), el("th", {}, ["Drill"])])])
    ]);
    var etb = el("tbody", {}, []);
    (mtf.exam_breakdown || []).slice(0, 12).forEach(function (e) {
      etb.appendChild(el("tr", {}, [
        el("td", {}, [el("strong", {}, [e.exam])]),
        el("td", {}, [String(e.mtf_count)]),
        el("td", {}, [String(e.exam_total)]),
        el("td", {}, [e.pct + "%"]),
        el("td", {}, [drillButton(ctx, "Drill " + e.exam, e.drill_ids)])
      ]));
    });
    eTbl.appendChild(etb);
    exCard.appendChild(eTbl);

    var nWrap = el("div", { "class": "tel-cal-row", style: "margin-top:10px;" }, []);
    (mtf.notation_formats || []).forEach(function (nf) {
      nWrap.appendChild(el("span", { "class": "ex-badge" }, [nf.format + ": " + nf.count + " (" + nf.pct + "%)"]));
    });
    exCard.appendChild(nWrap);
    container.appendChild(exCard);

    /* 5. Topic Archetypes with One-Tap Drills */
    var aCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Topic Archetypes (One-Tap MTF Drills)"])
    ]);
    var aGrid = el("div", { "class": "ex-compare-grid" }, []);
    (mtf.topic_archetypes || []).forEach(function (a) {
      aGrid.appendChild(el("div", { "class": "ex-cmp-col" }, [
        el("div", { "class": "ex-fam-head" }, [
          el("strong", {}, [a.label]),
          el("span", { "class": "ex-badge" }, [a.count + " (" + a.pct + "%)"])
        ]),
        el("div", { style: "margin-top:6px;" }, [drillButton(ctx, "Drill Archetype: " + a.label, a.drill_ids)])
      ]));
    });
    aCard.appendChild(aGrid);
    container.appendChild(aCard);
  }

  function renderFormulasTab(container, ctx, pb) {
    var el = ctx.el, on = ctx.on;
    var fs = pb && pb.formula_schedule_sheet;
    if (!fs) {
      container.appendChild(el("div", { "class": "ex-warn" }, ["Formulas & Schedules data not loaded (rebuild data/examiner_playbook.js with tools/build_examiner_playbook.py)."]));
      return;
    }

    container.appendChild(el("div", { "class": "ex-disclosure" }, [
      "Historical PYQs denominator: n = " + fs.denominator + " \u00b7 Excluded PHARMATEST.IN practice sets: " +
      fs.excluded_practice_sets + " \u00b7 AI variants excluded: true \u00b7 " +
      (fs.formulas || []).length + " formula families & " + (fs.schedules_and_acts || []).length + " Schedules/Acts"
    ]));

    /* Quick section toggle: Formulas & Dose | Schedules & Acts | Quick Calculators */
    var toggleBar = el("div", { "class": "syl-tabs", role: "tablist" }, []);
    [
      ["formulas", "Formulas & Dose (" + (fs.formulas || []).length + ")"],
      ["schedules", "Schedules & Acts (" + (fs.schedules_and_acts || []).length + ")"],
      ["calc", "Quick Calculators"]
    ].forEach(function (pair) {
      var b = el("button", {
        "class": "btn sm" + (state.fsSubView === pair[0] ? " primary" : ""),
        type: "button", role: "tab", "aria-selected": state.fsSubView === pair[0] ? "true" : "false"
      }, [pair[1]]);
      on(b, "click", function () { state.fsSubView = pair[0]; render(container, ctx); });
      toggleBar.appendChild(b);
    });
    container.appendChild(toggleBar);

    if (state.fsSubView === "calc") {
      renderQuickCalculators(container, ctx);
      return;
    }

    /* Search box across formulas & schedules */
    var searchIn = el("input", {
      type: "search",
      "class": "ex-search-in",
      placeholder: state.fsSubView === "formulas"
        ? "Search formulas, equations, traps (e.g. Young, HLB, t90, mEq, Arrhenius)\u2026"
        : "Search schedules, forms, acts, traps (e.g. H1, X, 20B, NDPS, 1948)\u2026",
      value: state.fsQuery
    }, []);
    var listBox = el("div", {}, []);
    on(searchIn, "input", function () { state.fsQuery = searchIn.value; renderList(); });
    container.appendChild(searchIn);
    container.appendChild(listBox);

    function renderList() {
      listBox.innerHTML = "";
      var q = String(state.fsQuery || "").replace(/^\s+|\s+$/g, "").toLowerCase();
      if (state.fsSubView === "formulas") {
        var fList = (fs.formulas || []).filter(function (f) {
          if (!q) return true;
          return (f.title + " " + f.equation + " " + f.variables + " " + f.unit_trap).toLowerCase().indexOf(q) !== -1;
        });
        listBox.appendChild(el("div", { "class": "ex-disclosure" }, [fList.length + " / " + (fs.formulas || []).length + " formula families shown"]));
        fList.forEach(function (f) {
          listBox.appendChild(el("div", { "class": "ex-card" }, [
            el("div", { "class": "ex-fam-head" }, [
              el("strong", {}, [f.title]),
              el("span", { "class": "ex-badge" }, [f.pyq_count + " historical PYQs"])
            ]),
            el("div", { style: "font-family:ui-monospace,Consolas,monospace;font-size:.82rem;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px 10px;margin:6px 0;overflow-x:auto;" }, [f.equation]),
            el("div", { "class": "ex-pb-line" }, [el("strong", {}, ["Variables: "]), f.variables]),
            el("div", { "class": "ex-warn", style: "margin:6px 0;padding:6px 9px;font-size:.79rem;" }, [el("strong", {}, ["Unit / Exam Trap: "]), f.unit_trap]),
            el("div", { style: "margin-top:6px;" }, [drillButton(ctx, "Drill Formula PYQs: " + f.title, f.drill_ids)])
          ]));
        });
      } else {
        var sList = (fs.schedules_and_acts || []).filter(function (s) {
          if (!q) return true;
          return (s.code + " " + s.title + " " + s.key_rule + " " + s.exam_trap).toLowerCase().indexOf(q) !== -1;
        });
        listBox.appendChild(el("div", { "class": "ex-disclosure" }, [sList.length + " / " + (fs.schedules_and_acts || []).length + " schedules / acts shown"]));
        sList.forEach(function (s) {
          listBox.appendChild(el("div", { "class": "ex-card" }, [
            el("div", { "class": "ex-fam-head" }, [
              el("span", {}, [
                el("span", { "class": "ex-badge conflict", style: "margin-right:6px;" }, [s.code]),
                el("strong", {}, [s.title])
              ]),
              el("span", { "class": "ex-badge" }, [s.pyq_count + " historical PYQs"])
            ]),
            el("div", { "class": "ex-pb-line", style: "margin-top:6px;" }, [el("strong", {}, ["High-Yield Rule: "]), s.key_rule]),
            el("div", { "class": "ex-warn", style: "margin:6px 0;padding:6px 9px;font-size:.79rem;" }, [el("strong", {}, ["Common Confusion Trap: "]), s.exam_trap]),
            el("div", { style: "margin-top:6px;" }, [drillButton(ctx, "Drill Schedule PYQs: " + s.code, s.drill_ids)])
          ]));
        });
      }
    }
    renderList();
  }

  function renderQuickCalculators(container, ctx) {
    var el = ctx.el, on = ctx.on;
    var inputStyle = "width:100%;max-width:160px;padding:6px 8px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg);color:var(--text);";

    /* 1. Pediatric Dose Calculator */
    var pCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Pediatric Dose Calculator (Offline \u2014 Verify Clinically)"]),
      el("p", { "class": "subtle", style: "margin:0 0 8px;font-size:.8rem;" }, ["Compare Young's, Dilling's, Clark's, and Fried's rules side by side. Exam revision helper only."])
    ]);
    var pAd = el("input", { type: "number", step: "any", value: "400", style: inputStyle }, []);
    var pYr = el("input", { type: "number", step: "any", value: "4", style: inputStyle }, []);
    var pMo = el("input", { type: "number", step: "any", value: "", placeholder: "Optional (infants)", style: inputStyle }, []);
    var pKg = el("input", { type: "number", step: "any", value: "16", style: inputStyle }, []);
    var pGrid = el("div", { "class": "ex-compare-grid" }, [
      el("div", { "class": "ex-cmp-col" }, [el("label", { style: "display:block;font-size:.76rem;font-weight:700;" }, ["Adult Dose (mg)"]), pAd]),
      el("div", { "class": "ex-cmp-col" }, [el("label", { style: "display:block;font-size:.76rem;font-weight:700;" }, ["Age (years)"]), pYr]),
      el("div", { "class": "ex-cmp-col" }, [el("label", { style: "display:block;font-size:.76rem;font-weight:700;" }, ["Age (months)"]), pMo]),
      el("div", { "class": "ex-cmp-col" }, [el("label", { style: "display:block;font-size:.76rem;font-weight:700;" }, ["Weight (kg)"]), pKg])
    ]);
    pCard.appendChild(pGrid);
    var pOut = el("div", { style: "margin-top:10px;" }, []);
    function updatePed() {
      pOut.innerHTML = "";
      var r = calcPediatricDoses(pAd.value, pYr.value, pMo.value, pKg.value);
      if (!r.valid) { pOut.appendChild(el("div", { "class": "ex-warn" }, [r.error])); return; }
      var kpis = [
        ["Young's (Age/(Age+12))", r.young_mg !== null ? (r.young_mg + " mg") : "\u2014"],
        ["Dilling's (Age/20)", r.dilling_mg !== null ? (r.dilling_mg + " mg") : "\u2014"],
        ["Clark's (Wt lb/150)", r.clark_mg !== null ? (r.clark_mg + " mg (" + r.weight_lb + " lb)") : "\u2014"],
        ["Fried's (Months/150)", r.fried_mg !== null ? (r.fried_mg + " mg (" + r.effective_months + " mo)") : "\u2014"]
      ];
      var kg = el("div", { "class": "an-kpis" }, []);
      kpis.forEach(function (k) { kg.appendChild(el("div", { "class": "an-kpi" }, [el("strong", {}, [k[1]]), el("span", {}, [k[0]])])); });
      pOut.appendChild(kg);
    }
    [pAd, pYr, pMo, pKg].forEach(function (inp) { on(inp, "input", updatePed); });
    pCard.appendChild(pOut);
    updatePed();
    container.appendChild(pCard);

    /* 2. Alligation & % w/v Dilution Checker */
    var aCard = el("div", { "class": "ex-card" }, [
      el("h2", {}, ["Alligation Alternate & % w/v Dilution Checker"]),
      el("p", { "class": "subtle", style: "margin:0 0 8px;font-size:.8rem;" }, ["Enter Higher %, Lower % (use 0 for water/diluent), Target %, and Final Volume (mL)."])
    ]);
    var aHi = el("input", { type: "number", step: "any", value: "90", style: inputStyle }, []);
    var aLo = el("input", { type: "number", step: "any", value: "30", style: inputStyle }, []);
    var aTg = el("input", { type: "number", step: "any", value: "60", style: inputStyle }, []);
    var aVol = el("input", { type: "number", step: "any", value: "100", style: inputStyle }, []);
    aCard.appendChild(el("div", { "class": "ex-compare-grid" }, [
      el("div", { "class": "ex-cmp-col" }, [el("label", { style: "display:block;font-size:.76rem;font-weight:700;" }, ["Higher Strength (%)"]), aHi]),
      el("div", { "class": "ex-cmp-col" }, [el("label", { style: "display:block;font-size:.76rem;font-weight:700;" }, ["Lower Strength (%)"]), aLo]),
      el("div", { "class": "ex-cmp-col" }, [el("label", { style: "display:block;font-size:.76rem;font-weight:700;" }, ["Target Strength (%)"]), aTg]),
      el("div", { "class": "ex-cmp-col" }, [el("label", { style: "display:block;font-size:.76rem;font-weight:700;" }, ["Final Volume (mL)"]), aVol])
    ]));
    var aOut = el("div", { style: "margin-top:10px;" }, []);
    function updateAllig() {
      aOut.innerHTML = "";
      var r = calcAlligation(aHi.value, aLo.value, aTg.value, aVol.value);
      if (!r.valid) { aOut.appendChild(el("div", { "class": "ex-warn" }, [r.error])); return; }
      var kg = el("div", { "class": "an-kpis" }, [
        el("div", { "class": "an-kpi" }, [el("strong", {}, [r.ratio_label]), el("span", {}, ["Ratio (High : Low parts)"])]),
        el("div", { "class": "an-kpi" }, [el("strong", {}, [r.vol_high_ml + " mL"]), el("span", {}, ["Higher % (" + r.parts_high + " parts)"])]),
        el("div", { "class": "an-kpi" }, [el("strong", {}, [r.vol_low_ml + " mL"]), el("span", {}, ["Lower % (" + r.parts_low + " parts)"])]),
        el("div", { "class": "an-kpi" }, [el("strong", {}, [r.check_active_g + " g"]), el("span", {}, ["Active in final (% w/v check)"])])
      ]);
      aOut.appendChild(kg);
    }
    [aHi, aLo, aTg, aVol].forEach(function (inp) { on(inp, "input", updateAllig); });
    aCard.appendChild(aOut);
    updateAllig();
    container.appendChild(aCard);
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
    var pb = (loadFlags.pb === "loaded" && window.PYQ_EXAMINER_PLAYBOOK) ? window.PYQ_EXAMINER_PLAYBOOK : null;

    /* 7 Sub-Tabs */
    var tabs = el("div", { "class": "syl-tabs ex-subtabs", role: "tablist", "aria-label": "Examiner Lab sections" }, []);
    [
      ["overview", "1. Overview & A/B/C/D"],
      ["framing", "2. How Questions Are Framed"],
      ["traps", "3. Trap Words & Option Rules"],
      ["playbook", "4. Elimination Playbook"],
      ["transforms", "5. Transformations & AI Variants"],
      ["match", "6. Match-the-Following Lab"],
      ["formulas", "7. Formulas & Schedules"]
    ].forEach(function (pair) {
      var b = el("button", {
        "class": "btn sm" + (state.activeTab === pair[0] ? " primary" : ""),
        type: "button", role: "tab", "aria-selected": state.activeTab === pair[0] ? "true" : "false"
      }, [pair[1]]);
      on(b, "click", function () { state.activeTab = pair[0]; render(container, ctx); });
      tabs.appendChild(b);
    });
    container.appendChild(tabs);

    if (state.activeTab === "overview") {
      renderFilterBar(container, ctx, idx);
      renderOverviewTab(container, ctx, idx, compute(idx));
    } else if (state.activeTab === "framing") {
      renderFramingTab(container, ctx, pb);
    } else if (state.activeTab === "traps") {
      renderTrapsTab(container, ctx, pb);
    } else if (state.activeTab === "playbook") {
      renderPlaybookTab(container, ctx, pb);
    } else if (state.activeTab === "match") {
      renderMatchTab(container, ctx, pb);
    } else if (state.activeTab === "formulas") {
      renderFormulasTab(container, ctx, pb);
    } else {
      renderFilterBar(container, ctx, idx);
      renderTransformsTab(container, ctx, idx, compute(idx));
    }
  }

  window.PYQ_EXAMINER_LAB = {
    calcPediatricDoses: calcPediatricDoses,
    calcAlligation: calcAlligation,
    mount: function (container, ctx) {
      container.innerHTML = "";
      container.appendChild(ctx.el("p", { "class": "subtle" }, ["Loading examiner index, playbook & isolated AI variants\u2026"]));
      ensureSidecars(function () { render(container, ctx); });
    }
  };
})();
