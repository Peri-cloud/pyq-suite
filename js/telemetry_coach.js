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
  var PRACTICE_FOLDER_FALLBACK = "PHARMATEST.IN PRACTICE SETS";
  var CORE_SUBJECTS = [
    "Pharmacology",
    "Pharmaceutics",
    "Pharmaceutical Jurisprudence",
    "Hospital & Community Pharmacy",
    "Pharmacognosy",
    "Pharmaceutical Chemistry",
    "Biochemistry & Clinical Pathology",
    "Microbiology & Communicable Diseases"
  ];
  var LAST_BACKUP_KEY = "pyq_last_backup_ts_v1";
  var uiState = { targetCount: 30, shuffleNonce: 0, pbLoadState: "idle" };

  function todaySeed() {
    var d = new Date();
    function p(v) { return v < 10 ? "0" + v : String(v); }
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function hashSeed(seed) {
    var str = String(seed === undefined || seed === null || seed === "" ? todaySeed() : seed);
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul ? Math.imul(h, 16777619) : ((h * 16777619) | 0);
    }
    return h >>> 0;
  }

  function makeRng(seedNum) {
    var a = seedNum >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul ? Math.imul(a ^ (a >>> 15), 1 | a) : ((a ^ (a >>> 15)) * (1 | a)) | 0;
      t = (t + (Math.imul ? Math.imul(t ^ (t >>> 7), 61 | t) : ((t ^ (t >>> 7)) * (61 | t)) | 0)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleRng(arr, rng) {
    var copy = arr.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp;
    }
    return copy;
  }

  function getPracticeFolders() {
    var map = {};
    map[PRACTICE_FOLDER_FALLBACK] = true;
    var prov = (typeof window !== "undefined") ? window.PYQ_PROVENANCE : null;
    if (prov && Array.isArray(prov.folders)) {
      for (var i = 0; i < prov.folders.length; i++) {
        if (prov.folders[i] && prov.folders[i].record_type === "practice_set") {
          map[String(prov.folders[i].exam_folder || "")] = true;
        }
      }
    }
    return map;
  }

  function hasFlag(r, code) {
    var fl = r && r.flags;
    if (!Array.isArray(fl)) return false;
    for (var i = 0; i < fl.length; i++) if (fl[i] === code) return true;
    return false;
  }

  function isCleanHistorical(r, pracMap) {
    if (!r || typeof r !== "object") return false;
    if (r.record_type === "ai_generated_variant") return false;
    var ef = String(r.exam_folder || "");
    if (ef === PRACTICE_FOLDER_FALLBACK || pracMap[ef]) return false;
    if (hasFlag(r, "KEY_MISMATCH") || hasFlag(r, "MISSING_DATA") || hasFlag(r, "ANSWER_KEY_NOT_IN_OPTIONS")) return false;
    var ans = String(r.answer || "");
    if (ans !== "A" && ans !== "B" && ans !== "C" && ans !== "D") return false;
    if (!String(r.question || "").replace(/\s+/g, "").length) return false;
    if (!String(r.A || "").replace(/\s+/g, "").length || !String(r.B || "").replace(/\s+/g, "").length ||
        !String(r.C || "").replace(/\s+/g, "").length || !String(r.D || "").replace(/\s+/g, "").length) return false;
    return true;
  }

  function collectPlaybookDrillIds(pb) {
    var out = [];
    var seen = {};
    if (!pb || typeof pb !== "object") return out;
    function addAll(arr) {
      if (!Array.isArray(arr)) return;
      for (var i = 0; i < arr.length; i++) {
        var id = arr[i];
        var k = String(id);
        if (!seen[k]) { seen[k] = true; out.push(id); }
      }
    }
    if (pb.match_the_following && Array.isArray(pb.match_the_following.trap_breakdown)) {
      pb.match_the_following.trap_breakdown.forEach(function (t) { addAll(t && t.drill_ids); });
    }
    if (Array.isArray(pb.trap_words)) {
      var priorityTraps = { NOT: 1, EXCEPT: 1, INCORRECT_FALSE: 1, CALC_UNIT: 1, SCHEDULE_ACT_LAW: 1, DOC_FIRST_LINE: 1, CONTRAINDICATED: 1 };
      pb.trap_words.forEach(function (t) { if (t && priorityTraps[t.id]) addAll(t.drill_ids); });
      pb.trap_words.forEach(function (t) { if (t && !priorityTraps[t.id]) addAll(t.drill_ids); });
    }
    if (Array.isArray(pb.inn_drug_stems)) {
      pb.inn_drug_stems.forEach(function (s) { addAll(s && s.drill_ids); });
    }
    if (pb.formula_schedule_sheet) {
      (pb.formula_schedule_sheet.formulas || []).forEach(function (f) { addAll(f && f.drill_ids); });
      (pb.formula_schedule_sheet.schedules_and_acts || []).forEach(function (s) { addAll(s && s.drill_ids); });
    }
    return out;
  }

  /* Pure deterministic daily mix builder across 3 transparent buckets:
   * 1. Due / Queued Retests (up to round(target/3))
   * 2. Weak-Trap / MTF / Formula & Schedule Drill (up to round(target/3))
   * 3. Unseen High-Yield Historical PYQs (fills remaining slots, subject-balanced)
   */
  function buildSmartSession(allQuestions, telemetryStore, playbook, opts) {
    var options = (opts && typeof opts === "object") ? opts : {};
    var targetCount = Number(options.targetCount);
    if (!isFinite(targetCount) || targetCount <= 0) targetCount = 30;
    targetCount = Math.floor(targetCount);
    var seedStr = (options.seed !== undefined && options.seed !== null && options.seed !== "") ? String(options.seed) : todaySeed();
    var nowTs = (typeof options.nowTs === "number" && isFinite(options.nowTs)) ? options.nowTs : Date.now();
    var rng = makeRng(hashSeed(seedStr));
    var pracMap = getPracticeFolders();
    var tState = sanitizeTelemetry(telemetryStore);

    var all = Array.isArray(allQuestions) ? allQuestions : [];
    var byId = {};
    var cleanPool = [];
    for (var i = 0; i < all.length; i++) {
      var r = all[i];
      if (!r || typeof r !== "object") continue;
      byId[String(r.id)] = r;
      if (isCleanHistorical(r, pracMap)) cleanPool.push(r);
    }

    var seenAttempt = {};
    var latestStatus = {};
    for (var ai = 0; ai < tState.attempts.length; ai++) {
      var att = tState.attempts[ai];
      var ak = String(att.question_id);
      seenAttempt[ak] = true;
      latestStatus[ak] = att.mastery_status;
    }
    var masteredSet = {};
    Object.keys(latestStatus).forEach(function (k) {
      if (latestStatus[k] === "mastered" && !tState.retest_queue[k]) masteredSet[k] = true;
    });

    var picked = {};
    var ids = [];
    var capPerBucket = Math.round(targetCount / 3);

    /* Bucket 1: Due / Queued Retests (due items first) */
    var retestDue = [];
    var retestLater = [];
    Object.keys(tState.retest_queue).forEach(function (k) {
      var qRec = byId[k];
      if (!qRec || !isCleanHistorical(qRec, pracMap)) return;
      var dueMs = Date.parse(tState.retest_queue[k].due_at);
      var item = { id: qRec.id, dueMs: isNaN(dueMs) ? nowTs : dueMs };
      if (!isNaN(dueMs) && dueMs <= nowTs) retestDue.push(item);
      else retestLater.push(item);
    });
    retestDue.sort(function (a, b) { return a.dueMs - b.dueMs; });
    retestLater.sort(function (a, b) { return a.dueMs - b.dueMs; });
    var retestCand = retestDue.concat(retestLater);
    var retestCount = 0;
    for (var ri = 0; ri < retestCand.length && retestCount < capPerBucket && ids.length < targetCount; ri++) {
      var rk = String(retestCand[ri].id);
      if (picked[rk]) continue;
      picked[rk] = true;
      ids.push(retestCand[ri].id);
      retestCount++;
    }

    /* Bucket 2: Weak-Trap / MTF / Formula & Schedule Drill (unseen/non-mastered first) */
    var pbIds = collectPlaybookDrillIds(playbook);
    var trapUnseen = [];
    var trapNonMastered = [];
    var trapMastered = [];
    for (var pi = 0; pi < pbIds.length; pi++) {
      var pk = String(pbIds[pi]);
      if (picked[pk]) continue;
      var pr = byId[pk];
      if (!pr || !isCleanHistorical(pr, pracMap)) continue;
      if (!seenAttempt[pk]) trapUnseen.push(pr.id);
      else if (!masteredSet[pk]) trapNonMastered.push(pr.id);
      else trapMastered.push(pr.id);
    }
    var trapOrdered = shuffleRng(trapUnseen, rng).concat(shuffleRng(trapNonMastered, rng), shuffleRng(trapMastered, rng));
    var trapCount = 0;
    for (var ti = 0; ti < trapOrdered.length && trapCount < capPerBucket && ids.length < targetCount; ti++) {
      var tk = String(trapOrdered[ti]);
      if (picked[tk]) continue;
      picked[tk] = true;
      ids.push(trapOrdered[ti]);
      trapCount++;
    }

    /* Bucket 3: Unseen High-Yield Historical PYQs (round-robin balanced across core subjects) */
    var coreSet = {};
    CORE_SUBJECTS.forEach(function (s) { coreSet[s] = true; });
    var bucketsUnseen = {};
    var otherUnseen = [];
    var fallbackNonMastered = [];
    for (var ci = 0; ci < cleanPool.length; ci++) {
      var cr = cleanPool[ci];
      var ck = String(cr.id);
      if (picked[ck] || masteredSet[ck]) continue;
      if (!seenAttempt[ck]) {
        if (coreSet[cr.subject]) {
          if (!bucketsUnseen[cr.subject]) bucketsUnseen[cr.subject] = [];
          bucketsUnseen[cr.subject].push(cr.id);
        } else {
          otherUnseen.push(cr.id);
        }
      } else {
        fallbackNonMastered.push(cr.id);
      }
    }
    var shuffledBuckets = CORE_SUBJECTS.map(function (s) { return shuffleRng(bucketsUnseen[s] || [], rng); });
    var unseenCount = 0;
    var progressed = true;
    var round = 0;
    while (ids.length < targetCount && progressed) {
      progressed = false;
      for (var bi = 0; bi < shuffledBuckets.length && ids.length < targetCount; bi++) {
        var bArr = shuffledBuckets[bi];
        if (round < bArr.length) {
          progressed = true;
          var uk = String(bArr[round]);
          if (!picked[uk]) {
            picked[uk] = true;
            ids.push(bArr[round]);
            unseenCount++;
          }
        }
      }
      round++;
    }
    if (ids.length < targetCount) {
      var extraPool = shuffleRng(otherUnseen, rng).concat(shuffleRng(fallbackNonMastered, rng));
      for (var xi = 0; xi < extraPool.length && ids.length < targetCount; xi++) {
        var xk = String(extraPool[xi]);
        if (picked[xk]) continue;
        picked[xk] = true;
        ids.push(extraPool[xi]);
        unseenCount++;
      }
    }

    return {
      ids: ids,
      breakdown: {
        retest: retestCount,
        trap_mtf_formula: trapCount,
        unseen: unseenCount
      },
      targetCount: targetCount,
      seed: seedStr
    };
  }

  /* Pure backup-age safeguard helper for Android APK reinstall safety. */
  function getBackupHealth(lastBackupTs, attemptCount, nowTs) {
    var now = (typeof nowTs === "number" && isFinite(nowTs)) ? nowTs : Date.now();
    var atts = Math.max(0, Number(attemptCount) || 0);
    var ts = Number(lastBackupTs) || 0;
    if (!isFinite(ts) || ts <= 0) {
      if (atts === 0) {
        return { status: "none_idle", daysAgo: null, message: "No progress recorded yet" };
      }
      return {
        status: "missing_warn",
        daysAgo: null,
        message: "No backup exported yet \u2014 export pyq-backup-v2 before reinstalling the Android APK"
      };
    }
    var daysAgo = Math.max(0, Math.floor((now - ts) / (24 * HOUR_MS)));
    if (daysAgo <= 7) {
      return {
        status: "fresh",
        daysAgo: daysAgo,
        message: "Last backup: " + daysAgo + " day" + (daysAgo === 1 ? "" : "s") + " ago"
      };
    }
    return {
      status: "stale",
      daysAgo: daysAgo,
      message: "Last backup: " + daysAgo + " days ago \u2014 export a fresh pyq-backup-v2"
    };
  }

  function ensurePlaybookLoaded(onReady) {
    if (typeof window === "undefined" || typeof document === "undefined") { onReady(); return; }
    if (window.PYQ_EXAMINER_PLAYBOOK && Array.isArray(window.PYQ_EXAMINER_PLAYBOOK.trap_words)) {
      uiState.pbLoadState = "loaded";
      return;
    }
    if (uiState.pbLoadState === "loading" || uiState.pbLoadState === "unavailable") return;
    uiState.pbLoadState = "loading";
    try {
      var sc = document.createElement("script");
      sc.src = "data/examiner_playbook.js";
      sc.async = true;
      sc.onload = function () { uiState.pbLoadState = window.PYQ_EXAMINER_PLAYBOOK ? "loaded" : "unavailable"; onReady(); };
      sc.onerror = function () { uiState.pbLoadState = "unavailable"; };
      document.head.appendChild(sc);
    } catch (e) { uiState.pbLoadState = "unavailable"; }
  }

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

    /* 1. Today's Smart Session Launcher */
    var allQs = Array.isArray(ctx.allQuestions) ? ctx.allQuestions : ((typeof window !== "undefined" && Array.isArray(window.PYQ_DATA)) ? window.PYQ_DATA : []);
    var pb = (typeof window !== "undefined" && window.PYQ_EXAMINER_PLAYBOOK) ? window.PYQ_EXAMINER_PLAYBOOK : null;
    if (!pb && allQs.length) {
      ensurePlaybookLoaded(function () {
        if (container && container.isConnected !== false) renderProgressPanel(container, ctx);
      });
    }
    var sessionSeed = todaySeed() + (uiState.shuffleNonce ? ("-s" + uiState.shuffleNonce) : "");
    var smart = buildSmartSession(allQs, ctx.telemetry, pb, { targetCount: uiState.targetCount, seed: sessionSeed });

    var smartCard = el("div", { "class": "ws-card", style: "margin:0 0 12px;border-left:4px solid var(--accent);" }, [
      el("div", { "class": "ws-card-head" }, [
        el("strong", { style: "font-size:.98rem;" }, ["Today\u2019s Smart Session"]),
        el("span", { "class": "ex-badge" }, ["Seed: " + smart.seed + " \u00b7 clean historical PYQs only"])
      ]),
      el("p", { "class": "subtle", style: "margin:4px 0 8px;font-size:.8rem;" }, [
        "Balanced daily mix: Retests (" + smart.breakdown.retest + ") + Trap/MTF/Formula (" + smart.breakdown.trap_mtf_formula + ") + Unseen Core (" + smart.breakdown.unseen + ") = " + smart.ids.length + " Qs" +
        (pb ? "" : " (loading playbook traps\u2026)") + ". Excludes PHARMATEST.IN, AI variants, and KEY_MISMATCH."
      ])
    ]);
    var szRow = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" }, []);
    [15, 30, 50].forEach(function (n) {
      var sb = el("button", { "class": "btn sm" + (uiState.targetCount === n ? " primary" : ""), type: "button" }, [n + " Qs"]);
      on(sb, "click", function () { uiState.targetCount = n; renderProgressPanel(container, ctx); });
      szRow.appendChild(sb);
    });
    var launchBtn = el("button", { "class": "btn sm primary", type: "button", style: "font-weight:700;" }, ["Start Today\u2019s Smart Session (" + smart.ids.length + ")"]);
    launchBtn.disabled = !smart.ids.length || typeof ctx.launchCustomFilter !== "function";
    on(launchBtn, "click", function () { ctx.launchCustomFilter("Today\u2019s Smart Session (" + smart.ids.length + ")", smart.ids); });
    var shufBtn = el("button", { "class": "btn sm", type: "button" }, ["Shuffle Mix"]);
    on(shufBtn, "click", function () { uiState.shuffleNonce++; renderProgressPanel(container, ctx); });
    szRow.appendChild(launchBtn);
    szRow.appendChild(shufBtn);
    smartCard.appendChild(szRow);
    container.appendChild(smartCard);

    /* 2. Android APK & Data Backup Safeguard */
    var lastBkTs = 0;
    try { lastBkTs = Number(window.localStorage.getItem(LAST_BACKUP_KEY)) || 0; } catch (e) {}
    var activityCount = Math.max(sum.totalAttempts, Number(ctx.answeredCount) || 0);
    var health = getBackupHealth(lastBkTs, activityCount, Date.now());
    var bkBorder = (health.status === "missing_warn" || health.status === "stale")
      ? "var(--warn)"
      : (health.status === "fresh" ? "var(--ok,#16a34a)" : "var(--border)");
    var bkBg = (health.status === "missing_warn" || health.status === "stale") ? "var(--warn-bg)" : "var(--bg-elev)";
    var bkCard = el("div", { style: "display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;padding:9px 12px;margin:0 0 12px;border-radius:var(--radius-sm);border:1px solid " + bkBorder + ";background:" + bkBg + ";font-size:.82rem;" }, [
      el("span", { style: (health.status === "missing_warn" || health.status === "stale") ? "color:var(--warn);font-weight:700;" : "font-weight:600;" }, [
        (health.status === "missing_warn" || health.status === "stale" ? "\u26A0\uFE0F " : "\uD83D\uDEE1\uFE0F ") + health.message
      ])
    ]);
    var expBtn = el("button", { "class": "btn sm primary", type: "button" }, ["Export Backup Now (pyq-backup-v2)"]);
    expBtn.disabled = typeof ctx.exportBackup !== "function";
    on(expBtn, "click", function () {
      if (ctx.exportBackup) {
        ctx.exportBackup();
        renderProgressPanel(container, ctx);
      }
    });
    bkCard.appendChild(expBtn);
    container.appendChild(bkCard);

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
    LAST_BACKUP_KEY: LAST_BACKUP_KEY,
    ERROR_CATEGORIES: ERROR_CATEGORIES,
    STAGES: STAGES,
    emptyState: emptyState,
    sanitizeTelemetry: sanitizeTelemetry,
    classifyMastery: classifyMastery,
    recordAttempt: recordAttempt,
    toggleErrorCategory: toggleErrorCategory,
    computeSummary: computeSummary,
    buildSmartSession: buildSmartSession,
    getBackupHealth: getBackupHealth,
    renderProgressPanel: renderProgressPanel
  };
})();
