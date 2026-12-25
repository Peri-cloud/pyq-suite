/* Timed Reading, Telemetry, Confidence Calibration & Spaced Retest Engine.
 * File://-compatible; exposes window.PYQ_TELEMETRY.
 * Storage key: pyq_telemetry_v1 (passed in/out via host callbacks or localStorage).
 */
(function () {
  "use strict";

  var ERROR_CATEGORIES = [
    { id: "stem_misread", label: "Stem misread" },
    { id: "missed_not_except", label: "Missed NOT / EXCEPT / INCORRECT" },
    { id: "missed_qualifier", label: "Missed qualifier (age/renal/pregnancy/1st-line)" },
    { id: "concept_not_known", label: "Concept not known" },
    { id: "concept_not_retrieved", label: "Concept known but not retrieved" },
    { id: "confused_similar_terms", label: "Confused similar drugs / terms" },
    { id: "wrong_option_elimination", label: "Wrong option elimination" },
    { id: "partial_truth_distractor", label: "Fell for partial-truth distractor" },
    { id: "calculation_formula_error", label: "Calculation / formula error" },
    { id: "unit_decimal_error", label: "Unit / decimal / scaling error" },
    { id: "outdated_fact", label: "Outdated fact / guideline change" },
    { id: "source_key_ambiguity", label: "Source key conflict / ambiguity" },
    { id: "overthinking", label: "Overthinking / talked out of right answer" },
    { id: "premature_guessing", label: "Premature guessing" },
    { id: "time_allocation_failure", label: "Time allocation / rushing failure" },
    { id: "changed_correct_to_incorrect", label: "Changed correct answer to incorrect" }
  ];
  var ERROR_ID_SET = {};
  ERROR_CATEGORIES.forEach(function (c) { ERROR_ID_SET[c.id] = c.label; });

  var STAGES = [
    { id: "accuracy", label: "Accuracy (Untimed)", desc: "Focus on stem demand, qualifiers, and elimination — no timer pressure." },
    { id: "controlled", label: "Controlled Speed", desc: "Records Stem Reading time separately from Option Solving time." },
    { id: "exam_sim", label: "Exam Simulation", desc: "Uses selected Exam Profile timing, marks, and negative-marking rules." }
  ];
  var STAGE_SET = { accuracy: true, controlled: true, exam_sim: true };
  var HOUR_MS = 3600 * 1000;

  function normConf(c) {
    if (!c) return null;
    var s = String(c).toLowerCase();
    if (s === "high" || s === "medium" || s === "low") return s;
    return null;
  }

  function sanitizeAttempt(a) {
    if (!a || typeof a !== "object" || Array.isArray(a)) return null;
    if (typeof a.question_id !== "number" && typeof a.question_id !== "string") return null;
    var st = STAGE_SET[a.stage] ? a.stage : "accuracy";
    var conf = normConf(a.confidence);
    var errs = Array.isArray(a.error_categories)
      ? a.error_categories.filter(function (e) { return !!ERROR_ID_SET[e]; })
      : [];
    var elim = Array.isArray(a.eliminated_options)
      ? a.eliminated_options.filter(function (x) { return typeof x === "string"; })
      : [];
    var chg = Array.isArray(a.answer_changes)
      ? a.answer_changes.filter(function (x) { return typeof x === "string"; })
      : [];
    return {
      question_id: Number(a.question_id),
      timestamp: typeof a.timestamp === "string" ? a.timestamp : new Date().toISOString(),
      stage: st,
      selected: (typeof a.selected === "string" || a.selected === null) ? a.selected : null,
      correct: (typeof a.correct === "boolean") ? a.correct : null,
      reading_ms: (typeof a.reading_ms === "number" && a.reading_ms >= 0) ? Math.round(a.reading_ms) : 0,
      solving_ms: (typeof a.solving_ms === "number" && a.solving_ms >= 0) ? Math.round(a.solving_ms) : 0,
      confidence: conf,
      answer_changes: chg,
      skipped: !!a.skipped,
      eliminated_options: elim,
      error_categories: errs,
      mastery_status: classifyMastery(a.correct, conf, !!a.skipped)
    };
  }

  function classifyMastery(correct, confidence, skipped) {
    var conf = normConf(confidence);
    if (skipped) return "skipped_retest";
    if (correct === false) return "needs_retest";
    if (correct === true) {
      if (conf === "low") return "fragile_guess"; // NEVER mastered!
      if (conf === "medium") return "developing";
      if (conf === "high") return "mastered";
      return "uncalibrated";
    }
    return "uncalibrated";
  }

  function nextRetestDueIso(masteryStatus, baseIso) {
    var ts = Date.parse(baseIso || new Date().toISOString());
    if (isNaN(ts)) ts = Date.now();
    if (masteryStatus === "needs_retest") return new Date(ts + 12 * HOUR_MS).toISOString();
    if (masteryStatus === "fragile_guess" || masteryStatus === "skipped_retest") return new Date(ts + 24 * HOUR_MS).toISOString();
    if (masteryStatus === "developing") return new Date(ts + 72 * HOUR_MS).toISOString();
    return null;
  }

  function emptyState() {
    return {
      v: 1,
      stage: "controlled",
      profile_id: "tnmrb_pharmacist",
      attempts: [],
      retest_queue: {} // { [qid]: { status, due_at, reason, last_attempt_at } }
    };
  }

  function sanitizeTelemetry(obj) {
    var base = emptyState();
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return base;
    if (STAGE_SET[obj.stage]) base.stage = obj.stage;
    if (typeof obj.profile_id === "string" && obj.profile_id) base.profile_id = obj.profile_id;
    if (Array.isArray(obj.attempts)) {
      base.attempts = obj.attempts.map(sanitizeAttempt).filter(Boolean);
    }
    if (obj.retest_queue && typeof obj.retest_queue === "object" && !Array.isArray(obj.retest_queue)) {
      Object.keys(obj.retest_queue).forEach(function (k) {
        var r = obj.retest_queue[k];
        if (!r || typeof r !== "object") return;
        if (typeof r.due_at !== "string") return;
        base.retest_queue[k] = {
          status: typeof r.status === "string" ? r.status : "needs_retest",
          due_at: r.due_at,
          reason: typeof r.reason === "string" ? r.reason : "",
          last_attempt_at: typeof r.last_attempt_at === "string" ? r.last_attempt_at : ""
        };
      });
    }
    return base;
  }

  function recordAttempt(storeObj, raw) {
    var state = sanitizeTelemetry(storeObj);
    var rec = sanitizeAttempt(raw);
    if (!rec) return state;
    state.attempts.push(rec);

    var qk = String(rec.question_id);
    if (rec.mastery_status === "mastered") {
      delete state.retest_queue[qk];
    } else {
      var due = nextRetestDueIso(rec.mastery_status, rec.timestamp);
      if (due) {
        state.retest_queue[qk] = {
          status: rec.mastery_status,
          due_at: due,
          reason: rec.mastery_status === "fragile_guess"
            ? "Correct answer with LOW confidence — never marked mastered; scheduled +24h."
            : (rec.mastery_status === "needs_retest" ? "Incorrect answer — scheduled +12h." : "Scheduled for spaced review."),
          last_attempt_at: rec.timestamp
        };
      }
    }
    return state;
  }

  function toggleErrorCategory(storeObj, qid, catId) {
    if (!ERROR_ID_SET[catId]) return storeObj;
    var state = sanitizeTelemetry(storeObj);
    for (var i = state.attempts.length - 1; i >= 0; i--) {
      if (state.attempts[i].question_id === Number(qid)) {
        var arr = state.attempts[i].error_categories;
        var pos = arr.indexOf(catId);
        if (pos === -1) arr.push(catId);
        else arr.splice(pos, 1);
        break;
      }
    }
    return state;
  }

  function computeSummary(storeObj, nowTs) {
    var state = sanitizeTelemetry(storeObj);
    var now = (typeof nowTs === "number") ? nowTs : Date.now();
    var atts = state.attempts;
    var timedCount = 0, readSum = 0, readN = 0, solveSum = 0, solveN = 0, totalTimeMs = 0, timedCorrect = 0;
    var fragileGuesses = 0, overconfidentWrong = 0, underconfidentRight = 0, masteredCount = 0;
    var errCounts = {};
    ERROR_CATEGORIES.forEach(function (c) { errCounts[c.id] = 0; });
    var errQids = {};

    for (var i = 0; i < atts.length; i++) {
      var a = atts[i];
      if (a.reading_ms > 0) { readSum += a.reading_ms; readN++; }
      if (a.solving_ms > 0) { solveSum += a.solving_ms; solveN++; }
      if (a.reading_ms > 0 || a.solving_ms > 0) {
        timedCount++;
        totalTimeMs += (a.reading_ms + a.solving_ms);
        if (a.correct === true) timedCorrect++;
      }
      if (a.mastery_status === "fragile_guess") fragileGuesses++;
      if (a.mastery_status === "mastered") masteredCount++;
      if (a.correct === false && a.confidence === "high") overconfidentWrong++;
      if (a.correct === true && (a.confidence === "low" || a.confidence === "medium")) underconfidentRight++;
      (a.error_categories || []).forEach(function (ec) {
        if (errCounts[ec] !== undefined) {
          errCounts[ec]++;
          if (!errQids[ec]) errQids[ec] = {};
          errQids[ec][a.question_id] = true;
        }
      });
    }

    var allQueueIds = Object.keys(state.retest_queue).map(Number);
    var dueIds = allQueueIds.filter(function (id) {
      var d = Date.parse(state.retest_queue[id].due_at);
      return !isNaN(d) && d <= now;
    });

    return {
      totalAttempts: atts.length,
      timedCount: timedCount,
      avgReadingSec: readN ? (readSum / readN / 1000) : 0,
      avgSolvingSec: solveN ? (solveSum / solveN / 1000) : 0,
      cdpm: totalTimeMs > 0 ? (timedCorrect / (totalTimeMs / 60000)) : 0,
      fragileGuesses: fragileGuesses,
      overconfidentWrong: overconfidentWrong,
      underconfidentRight: underconfidentRight,
      masteredCount: masteredCount,
      queuedRetests: allQueueIds,
      dueRetests: dueIds,
      errorCounts: errCounts,
      errorQuestionIds: errQids
    };
  }

  function renderProgressPanel(container, ctx) {
    if (!container) return;
    var el = ctx.el, on = ctx.on;
    var sum = computeSummary(ctx.telemetry);
    container.innerHTML = "";

    var kpis = [
      ["Logged attempts", String(sum.totalAttempts)],
      ["CDPM (correct/min)", sum.timedCount ? sum.cdpm.toFixed(2) : "—"],
      ["Avg reading (s)", sum.avgReadingSec ? sum.avgReadingSec.toFixed(1) : "—"],
      ["Avg solving (s)", sum.avgSolvingSec ? sum.avgSolvingSec.toFixed(1) : "—"],
      ["Fragile guesses", String(sum.fragileGuesses)],
      ["Mastered (high-conf)", String(sum.masteredCount)]
    ];
    var grid = el("div", { "class": "stat-grid" }, []);
    kpis.forEach(function (k) {
      grid.appendChild(el("div", { "class": "stat-card" }, [
        el("div", { "class": "stat-value" }, [k[1]]),
        el("div", { "class": "stat-label" }, [k[0]])
      ]));
    });
    container.appendChild(grid);

    var calRow = el("div", { "class": "tel-cal-row" }, [
      el("span", { "class": "tel-chip bad" }, ["Overconfident wrong (High + wrong): " + sum.overconfidentWrong]),
      el("span", { "class": "tel-chip warn" }, ["Fragile guesses (Low + right → retest): " + sum.fragileGuesses]),
      el("span", { "class": "tel-chip" }, ["Underconfident right (Low/Med + right): " + sum.underconfidentRight]),
      el("span", { "class": "tel-chip" }, ["Spaced retest queue: " + sum.queuedRetests.length + " (" + sum.dueRetests.length + " due now)"])
    ]);
    container.appendChild(calRow);

    var actRow = el("div", { "class": "card-actions", style: "margin:8px 0 12px;" }, []);
    var dueBtn = el("button", { "class": "btn sm primary", type: "button" }, [
      "Due Retest (" + sum.dueRetests.length + ")"
    ]);
    dueBtn.disabled = !sum.dueRetests.length;
    on(dueBtn, "click", function () { ctx.launchCustomFilter("Due Retest Queue", sum.dueRetests); });
    actRow.appendChild(dueBtn);

    var allQBtn = el("button", { "class": "btn sm", type: "button" }, [
      "Practice All Queued Retests (" + sum.queuedRetests.length + ")"
    ]);
    allQBtn.disabled = !sum.queuedRetests.length;
    on(allQBtn, "click", function () { ctx.launchCustomFilter("Spaced Retest Queue", sum.queuedRetests); });
    actRow.appendChild(allQBtn);
    container.appendChild(actRow);

    /* 16-item Error Category Micro-Drills */
    var errWrap = el("div", { "class": "tel-err-wrap" }, [
      el("h3", { style: "margin:8px 0 6px;" }, ["Error-Cause Breakdown & Micro-Drills (16 canonical causes)"])
    ]);
    var tbl = el("table", { "class": "an-table" }, [
      el("thead", {}, [el("tr", {}, [el("th", {}, ["Error Category"]), el("th", {}, ["Count"]), el("th", {}, ["Drill"])])])
    ]);
    var tb = el("tbody", {}, []);
    ERROR_CATEGORIES.forEach(function (cat) {
      var cnt = sum.errorCounts[cat.id] || 0;
      var qids = Object.keys(sum.errorQuestionIds[cat.id] || {}).map(Number);
      var btn = el("button", { "class": "btn sm", type: "button" }, ["Micro-Drill (" + qids.length + ")"]);
      btn.disabled = !qids.length;
      on(btn, "click", function () { ctx.launchCustomFilter("Micro-Drill: " + cat.label, qids); });
      tb.appendChild(el("tr", {}, [
        el("td", {}, [cat.label]),
        el("td", {}, [String(cnt)]),
        el("td", {}, [btn])
      ]));
    });
    tbl.appendChild(tb);
    errWrap.appendChild(tbl);
    container.appendChild(errWrap);
  }

  window.PYQ_TELEMETRY = {
    STORAGE_KEY: "pyq_telemetry_v1",
    ERROR_CATEGORIES: ERROR_CATEGORIES,
    STAGES: STAGES,
    emptyState: emptyState,
    sanitizeTelemetry: sanitizeTelemetry,
    classifyMastery: classifyMastery,
    recordAttempt: recordAttempt,
    toggleErrorCategory: toggleErrorCategory,
    computeSummary: computeSummary,
    renderProgressPanel: renderProgressPanel
  };
})();
