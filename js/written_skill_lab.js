/* Written-Answer & Practical Skill-Test Coach — lazy-loaded, file://-compatible.
 * Exposes window.PYQ_WRITTEN_SKILL_LAB.
 * Strictly isolates the NIT Puducherry 2027 descriptive/skill pattern
 * and 120-Minute Full-Dress Exam Simulator from MCQ-only profiles
 * (TN MRB, RRB, AIIMS, ESIC, DSSSB, CGHS).
 */
(function () {
  "use strict";

  var SIM_STORAGE_KEY = "pyq_nit_sim_v1";
  var NIT_DURATION_SEC = 120 * 60;
  var NIT_SECTION_BUDGET_MIN = { A: 35, B: 15, C: 30, D: 35, buffer: 5 };
  var PRACTICE_FOLDER_FALLBACK = "PHARMATEST.IN PRACTICE SETS";
  var NIT_SUBJECT_QUOTAS = [
    ["Pharmacology", 7],
    ["Pharmaceutics", 7],
    ["Pharmaceutical Jurisprudence", 5],
    ["Hospital & Community Pharmacy", 5],
    ["Pharmacognosy", 4],
    ["Pharmaceutical Chemistry", 4],
    ["Biochemistry & Clinical Pathology", 4],
    ["Microbiology & Communicable Diseases", 4]
  ];
  var SEC_ORDER = ["A", "B", "C", "D"];
  var SEC_LABELS = {
    A: "Sec A 40\u00d71",
    B: "Sec B 5\u00d72",
    C: "Sec C 4\u00d75",
    D: "Sec D 3\u00d710"
  };

  var COMMAND_WORDS = {
    Define: "Give a concise, exact textbook definition with key qualifiers (1\u20132 crisp sentences).",
    List: "Provide a clean numbered/bulleted list of exact items \u2014 avoid long prose.",
    Classify: "Group items systematically into named categories with representative examples per class.",
    Enumerate: "State distinct points clearly in numbered order covering all requested items.",
    Explain: "Clarify HOW and WHY using cause-and-effect reasoning and mechanism.",
    Discuss: "Cover multiple dimensions (intro \u2192 mechanism/types \u2192 applications/pros-cons \u2192 conclusion).",
    Describe: "Give a structured, factual account covering principle, components, conditions, and uses.",
    Compare: "Highlight both similarities AND differences using a parallel structure or table.",
    Differentiate: "Contrast key distinguishing features side-by-side (table or paired points).",
    Evaluate: "Weigh benefits, risks, evidence, and clinical/practical context before concluding."
  };
  var CMD_KEYS = Object.keys(COMMAND_WORDS);
  var CMD_RE = new RegExp("\\b(" + CMD_KEYS.join("|") + ")\\b", "gi");

  var loadFlags = { wb: "idle", sk: "idle", prof: "idle", prov: "idle" };
  var state = {
    profileId: "nit_puducherry_2027",
    subView: "written", // written | skill | nit_sim
    marksFilter: "all"
  };

  var simTimer = null;
  var simRef = {
    phase: "setup", // setup | active | results
    paper: null,
    negMark: 0,
    activeSec: "A",
    activeAIdx: 0,
    paused: false,
    lastTickTs: 0,
    sectionElapsedMs: { A: 0, B: 0, C: 0, D: 0 },
    answersA: {},     // id -> "A"|"B"|"C"|"D"
    answersW: {},     // written_question_id -> string
    marked: {},       // "A:<id>" | "W:<wid>" -> 1
    reviewFilter: "wrong_skipped", // wrong_skipped | all
    attemptId: "",
    completedAt: "",
    grades: {},       // wid -> { pChecks: {}, eChecks: {}, pharmacy_score, english_score }
    seedInput: "",
    confirmClear: false
  };

  function stopSimTimer() {
    if (simTimer !== null) {
      clearInterval(simTimer);
      simTimer = null;
    }
  }

  function flushSimElapsed() {
    if (simRef.phase !== "active" || simRef.paused || !simRef.lastTickTs) return;
    var now = Date.now();
    var delta = Math.max(0, Math.min(600000, now - simRef.lastTickTs));
    simRef.sectionElapsedMs[simRef.activeSec] = (simRef.sectionElapsedMs[simRef.activeSec] || 0) + delta;
    simRef.lastTickTs = now;
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function formatMMSS(totalSec) {
    var s = Math.max(0, Math.floor(Number(totalSec) || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    function pad(v) { return v < 10 ? "0" + v : String(v); }
    if (h > 0) return (h * 60 + m) + ":" + pad(sec);
    return pad(m) + ":" + pad(sec);
  }

  function countWords(text) {
    var t = String(text || "").replace(/^\s+|\s+$/g, "");
    if (!t) return 0;
    return t.split(/\s+/).length;
  }

  function hashSeed(seed) {
    var str = String(seed === undefined || seed === null || seed === "" ? Date.now() : seed);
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

  function shuffleWithRng(arr, rng) {
    var copy = arr.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function getPracticeFoldersMap() {
    var map = {};
    map[PRACTICE_FOLDER_FALLBACK] = true;
    var prov = window.PYQ_PROVENANCE;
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
    for (var i = 0; i < fl.length; i++) {
      if (fl[i] === code) return true;
    }
    return false;
  }

  function isCleanHistoricalMcq(r, pracMap) {
    if (!r || typeof r !== "object") return false;
    if (r.record_type === "ai_generated_variant") return false;
    var folder = String(r.exam_folder || "");
    if (folder === PRACTICE_FOLDER_FALLBACK || pracMap[folder]) return false;
    if (hasFlag(r, "KEY_MISMATCH") || hasFlag(r, "MISSING_DATA") || hasFlag(r, "ANSWER_KEY_NOT_IN_OPTIONS")) return false;
    var ans = String(r.answer || "");
    if (ans !== "A" && ans !== "B" && ans !== "C" && ans !== "D") return false;
    if (!String(r.question || "").replace(/\s+/g, "").length) return false;
    if (!String(r.A || "").replace(/\s+/g, "").length) return false;
    if (!String(r.B || "").replace(/\s+/g, "").length) return false;
    if (!String(r.C || "").replace(/\s+/g, "").length) return false;
    if (!String(r.D || "").replace(/\s+/g, "").length) return false;
    if (String(r.question || "").replace(/^\s+|\s+$/g, "").length < 10) return false;
    return true;
  }

  function cloneMcqForPaper(r) {
    return {
      id: r.id,
      exam_folder: r.exam_folder || "",
      test: r.test || "",
      year: r.year || null,
      no: r.no || null,
      subject: r.subject || "General",
      question: r.question,
      A: r.A,
      B: r.B,
      C: r.C,
      D: r.D,
      answer: r.answer,
      explanation: r.explanation || "",
      flags: Array.isArray(r.flags) ? r.flags.slice() : []
    };
  }

  function pickWritten(pool, targetMarks, count, rng, seenIds) {
    var matching = [];
    for (var i = 0; i < pool.length; i++) {
      var w = pool[i];
      if (!w || w.exam_profile_id !== "nit_puducherry_2027") continue;
      if (w.rubric_status !== "practice_only") continue;
      if (w.marks !== targetMarks) continue;
      if (!w.written_question_id || seenIds["w:" + w.written_question_id]) continue;
      matching.push(w);
    }
    var shuffled = shuffleWithRng(matching, rng);
    var out = [];
    for (var j = 0; j < shuffled.length && out.length < count; j++) {
      seenIds["w:" + shuffled[j].written_question_id] = true;
      out.push(shuffled[j]);
    }
    return out;
  }

  /* Pure deterministic NIT Puducherry 2027 paper generator:
   * Sec A: 40 x 1 mark = 40 (clean historical PYQs, balanced across core pharmacy subjects)
   * Sec B:  5 x 2 marks = 10
   * Sec C:  4 x 5 marks = 20
   * Sec D:  3 x 10 marks = 30
   * Total: 52 questions, 100 marks, 120 minutes.
   */
  function buildNitFullPaper(allQuestions, writtenQuestions, seed) {
    var seedStr = (seed === undefined || seed === null || seed === "") ? ("nit-" + Date.now()) : String(seed);
    var rng = makeRng(hashSeed(seedStr));
    var pracMap = getPracticeFoldersMap();
    var all = Array.isArray(allQuestions) ? allQuestions : [];
    var written = Array.isArray(writtenQuestions) ? writtenQuestions : [];
    var seenIds = {};
    var buckets = {};
    var eligible = [];

    for (var i = 0; i < all.length; i++) {
      var r = all[i];
      if (!isCleanHistoricalMcq(r, pracMap)) continue;
      var qKey = "q:" + String(r.id);
      if (seenIds[qKey]) continue;
      seenIds[qKey] = "pool";
      eligible.push(r);
      var subj = String(r.subject || "Other");
      if (!buckets[subj]) buckets[subj] = [];
      buckets[subj].push(r);
    }

    var pickedA = {};
    var secA = [];
    var coreSet = {};
    var qIdx;

    for (qIdx = 0; qIdx < NIT_SUBJECT_QUOTAS.length; qIdx++) {
      var subjName = NIT_SUBJECT_QUOTAS[qIdx][0];
      var quota = NIT_SUBJECT_QUOTAS[qIdx][1];
      coreSet[subjName] = true;
      var bList = shuffleWithRng(buckets[subjName] || [], rng);
      var added = 0;
      for (var bi = 0; bi < bList.length && added < quota && secA.length < 40; bi++) {
        var cid = String(bList[bi].id);
        if (pickedA[cid]) continue;
        pickedA[cid] = true;
        secA.push(cloneMcqForPaper(bList[bi]));
        added++;
      }
    }

    // Fallback fill: prefer remaining core pharmacy subjects first, then any clean historical MCQ
    if (secA.length < 40) {
      var coreRem = [];
      var otherRem = [];
      for (var ei = 0; ei < eligible.length; ei++) {
        var er = eligible[ei];
        if (pickedA[String(er.id)]) continue;
        if (coreSet[String(er.subject || "")]) coreRem.push(er);
        else otherRem.push(er);
      }
      var fillPool = shuffleWithRng(coreRem, rng).concat(shuffleWithRng(otherRem, rng));
      for (var fi = 0; fi < fillPool.length && secA.length < 40; fi++) {
        var fid = String(fillPool[fi].id);
        if (pickedA[fid]) continue;
        pickedA[fid] = true;
        secA.push(cloneMcqForPaper(fillPool[fi]));
      }
    }

    // Shuffle Sec A so subjects are interleaved naturally like a real exam
    secA = shuffleWithRng(secA, rng);

    var seenW = {};
    var secB = pickWritten(written, 2, 5, rng, seenW);
    var secC = pickWritten(written, 5, 4, rng, seenW);
    var secD = pickWritten(written, 10, 3, rng, seenW);

    var subjDist = {};
    for (var s = 0; s < secA.length; s++) {
      var sn = secA[s].subject || "Other";
      subjDist[sn] = (subjDist[sn] || 0) + 1;
    }

    var totalMarks = secA.length * 1 + secB.length * 2 + secC.length * 5 + secD.length * 10;

    return {
      schema: "nit-full-sim-paper-v1",
      exam_profile_id: "nit_puducherry_2027",
      pattern_status: "user_supplied_unverified",
      rubric_status: "practice_only",
      seed: seedStr,
      duration_minutes: 120,
      total_questions: secA.length + secB.length + secC.length + secD.length,
      total_marks: totalMarks,
      section_budgets_min: {
        A: NIT_SECTION_BUDGET_MIN.A,
        B: NIT_SECTION_BUDGET_MIN.B,
        C: NIT_SECTION_BUDGET_MIN.C,
        D: NIT_SECTION_BUDGET_MIN.D,
        buffer: NIT_SECTION_BUDGET_MIN.buffer
      },
      subject_distribution: subjDist,
      sections: { A: secA, B: secB, C: secC, D: secD }
    };
  }

  function gradeNitSectionA(secA, answersA, negMark) {
    var pen = Number(negMark) || 0;
    var correct = 0, wrong = 0, skipped = 0;
    for (var i = 0; i < secA.length; i++) {
      var q = secA[i];
      var sel = answersA && answersA[q.id];
      if (!sel) skipped++;
      else if (sel === q.answer) correct++;
      else wrong++;
    }
    var raw = correct * 1 + wrong * pen;
    return {
      correct: correct,
      wrong: wrong,
      skipped: skipped,
      max: secA.length,
      neg_mark: pen,
      score: round2(raw)
    };
  }

  function loadSimHistory() {
    try {
      var raw = window.localStorage.getItem(SIM_STORAGE_KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveSimHistory(list) {
    try {
      window.localStorage.setItem(SIM_STORAGE_KEY, JSON.stringify((list || []).slice(0, 20)));
    } catch (e) {}
  }

  function getWrittenMax(q, which) {
    var arr = which === "pharmacy" ? q.pharmacy_rubric : q.english_rubric;
    var sum = 0;
    if (Array.isArray(arr)) {
      for (var i = 0; i < arr.length; i++) sum += Number(arr[i].max_marks) || 0;
    }
    return round2(sum || (which === "pharmacy" ? q.marks : 1));
  }

  function calcWrittenTotals(paper, grades) {
    var wList = [];
    if (paper && paper.sections) {
      wList = wList.concat(paper.sections.B || [], paper.sections.C || [], paper.sections.D || []);
    }
    var pScore = 0, pMax = 0, eScore = 0, eMax = 0;
    for (var i = 0; i < wList.length; i++) {
      var q = wList[i];
      var pm = getWrittenMax(q, "pharmacy");
      var em = getWrittenMax(q, "english");
      pMax += pm;
      eMax += em;
      var g = grades[q.written_question_id];
      if (g) {
        if (typeof g.pharmacy_score === "number") pScore += g.pharmacy_score;
        if (typeof g.english_score === "number") eScore += g.english_score;
      }
    }
    return {
      pharmacy_score: round2(pScore),
      pharmacy_max: round2(pMax),
      english_score: round2(eScore),
      english_max: round2(eMax)
    };
  }

  function buildAttemptRecord() {
    var secAStats = gradeNitSectionA(simRef.paper.sections.A, simRef.answersA, simRef.negMark);
    var wStats = calcWrittenTotals(simRef.paper, simRef.grades);
    var secSec = {
      A: Math.round((simRef.sectionElapsedMs.A || 0) / 1000),
      B: Math.round((simRef.sectionElapsedMs.B || 0) / 1000),
      C: Math.round((simRef.sectionElapsedMs.C || 0) / 1000),
      D: Math.round((simRef.sectionElapsedMs.D || 0) / 1000)
    };
    return {
      attempt_id: simRef.attemptId,
      completed_at: simRef.completedAt,
      seed: simRef.paper.seed,
      exam_profile_id: "nit_puducherry_2027",
      pattern_status: "user_supplied_unverified",
      rubric_status: "practice_only",
      neg_mark: simRef.negMark,
      total_elapsed_sec: secSec.A + secSec.B + secSec.C + secSec.D,
      section_elapsed_sec: secSec,
      sec_a: secAStats,
      written: wStats,
      total_score: round2(secAStats.score + wStats.pharmacy_score),
      total_max: 100,
      grades: simRef.grades
    };
  }

  function upsertAttemptHistory() {
    var rec = buildAttemptRecord();
    var hist = loadSimHistory();
    var replaced = false;
    for (var i = 0; i < hist.length; i++) {
      if (hist[i] && hist[i].attempt_id === rec.attempt_id) {
        hist[i] = rec;
        replaced = true;
        break;
      }
    }
    if (!replaced) hist.unshift(rec);
    saveSimHistory(hist);
    return rec;
  }

  function ensureStyles() {
    if (typeof document === "undefined" || !document.head) return;
    if (document.getElementById("ws-nit-sim-style")) return;
    var st = document.createElement("style");
    st.id = "ws-nit-sim-style";
    st.textContent = [
      ".ns-sticky{position:sticky;top:0;z-index:25;background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--radius);padding:10px 12px;margin:8px 0 12px;box-shadow:0 4px 12px rgba(0,0,0,.08);}",
      ".ns-bar-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;}",
      ".ns-timer{font-variant-numeric:tabular-nums;font-weight:800;font-size:1.15rem;padding:4px 10px;border-radius:var(--radius-sm);background:var(--accent-soft);color:var(--accent);}",
      ".ns-timer.warn{background:var(--warn-bg);color:var(--warn);}",
      ".ns-timer.crit{background:rgba(220,38,38,.12);color:var(--bad,#dc2626);}",
      ".ns-sec-pills{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;}",
      ".ns-sec-pill{min-height:36px;padding:4px 10px;border-radius:99px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:.76rem;font-weight:700;cursor:pointer;}",
      ".ns-sec-pill.active{background:var(--accent);border-color:var(--accent);color:#fff;}",
      ".ns-sec-pill.over-budget{border-color:var(--warn);box-shadow:0 0 0 2px var(--warn-bg);}",
      ".ns-pace{font-size:.78rem;margin-top:6px;color:var(--text-muted);font-variant-numeric:tabular-nums;}",
      ".ns-pace-alert{background:var(--warn-bg);color:var(--warn);border:1px solid var(--warn);border-radius:var(--radius-sm);padding:7px 10px;font-size:.8rem;font-weight:700;margin-top:8px;}",
      ".ns-grid{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0 12px;}",
      ".ns-chip{min-width:34px;min-height:34px;padding:2px 6px;border-radius:var(--radius-sm);border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:.75rem;font-weight:700;cursor:pointer;}",
      ".ns-chip.ans{background:var(--accent-soft);border-color:var(--accent);color:var(--accent);}",
      ".ns-chip.mk{background:var(--warn-bg);border-color:var(--warn);color:var(--warn);}",
      ".ns-chip.cur{outline:2px solid var(--accent);outline-offset:1px;}",
      ".ns-opt{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;margin:6px 0;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg);cursor:pointer;min-height:44px;overflow-wrap:anywhere;}",
      ".ns-opt.sel{border-color:var(--accent);background:var(--accent-soft);}",
      ".ns-opt input[type=radio]{margin-top:3px;flex:0 0 auto;transform:scale(1.15);}",
      ".ns-kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:10px 0;}",
      ".ns-kpi{background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px;text-align:center;}",
      ".ns-kpi strong{display:block;font-size:1.25rem;color:var(--accent);font-variant-numeric:tabular-nums;}",
      ".ns-kpi span{font-size:.74rem;color:var(--text-muted);}",
      ".ns-table-wrap{overflow-x:auto;}",
      ".ns-tbl{width:100%;border-collapse:collapse;font-size:.8rem;margin:6px 0;}",
      ".ns-tbl th,.ns-tbl td{border:1px solid var(--border);padding:6px 8px;text-align:left;vertical-align:top;}",
      ".ns-tbl th{background:var(--chip-bg);font-weight:700;}",
      ".ns-chk-row{display:flex;gap:8px;align-items:flex-start;padding:4px 0;font-size:.82rem;}",
      ".ns-user-ans{background:var(--bg);border:1px dashed var(--border);border-radius:var(--radius-sm);padding:8px 10px;white-space:pre-wrap;font-size:.84rem;margin:6px 0;overflow-wrap:anywhere;}",
      ".ns-rev-item{border-left:3px solid var(--border);padding:8px 10px;margin:8px 0;background:var(--bg);border-radius:var(--radius-sm);font-size:.83rem;overflow-wrap:anywhere;}",
      ".ns-rev-item.wrong{border-left-color:var(--bad,#dc2626);}",
      ".ns-rev-item.ok{border-left-color:var(--ok,#16a34a);}"
    ].join("\n");
    document.head.appendChild(st);
  }

  function detectCommandWords(text) {
    if (!text) return [];
    var seen = {}, out = [], m;
    CMD_RE.lastIndex = 0;
    while ((m = CMD_RE.exec(text)) !== null) {
      var norm = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
      if (COMMAND_WORDS[norm] && !seen[norm]) {
        seen[norm] = true;
        out.push({ word: norm, guidance: COMMAND_WORDS[norm] });
      }
    }
    return out;
  }

  function loadScript(src, cb) {
    try {
      var sc = document.createElement("script");
      sc.src = src; sc.async = true;
      sc.onload = function () { cb(true); };
      sc.onerror = function () { cb(false); };
      document.head.appendChild(sc);
    } catch (e) { cb(false); }
  }

  function ensureSidecars(done) {
    var pending = 0;
    function tick() { pending--; if (pending <= 0) done(); }
    if (loadFlags.wb === "idle") {
      if (window.PYQ_WRITTEN_BANK && Array.isArray(window.PYQ_WRITTEN_BANK.questions)) loadFlags.wb = "loaded";
      else { loadFlags.wb = "loading"; pending++; loadScript("data/written_bank.js", function (ok) { loadFlags.wb = (ok && window.PYQ_WRITTEN_BANK) ? "loaded" : "unavailable"; tick(); }); }
    }
    if (loadFlags.sk === "idle") {
      if (window.PYQ_SKILL_STATIONS && Array.isArray(window.PYQ_SKILL_STATIONS.stations)) loadFlags.sk = "loaded";
      else { loadFlags.sk = "loading"; pending++; loadScript("data/skill_stations.js", function (ok) { loadFlags.sk = (ok && window.PYQ_SKILL_STATIONS) ? "loaded" : "unavailable"; tick(); }); }
    }
    if (loadFlags.prof === "idle") {
      if (window.PYQ_EXAM_PROFILES && Array.isArray(window.PYQ_EXAM_PROFILES.profiles)) loadFlags.prof = "loaded";
      else { loadFlags.prof = "loading"; pending++; loadScript("data/exam_profiles.js", function (ok) { loadFlags.prof = (ok && window.PYQ_EXAM_PROFILES) ? "loaded" : "unavailable"; tick(); }); }
    }
    if (loadFlags.prov === "idle") {
      if (window.PYQ_PROVENANCE && Array.isArray(window.PYQ_PROVENANCE.folders)) loadFlags.prov = "loaded";
      else { loadFlags.prov = "loading"; pending++; loadScript("data/provenance.js", function (ok) { loadFlags.prov = (ok && window.PYQ_PROVENANCE) ? "loaded" : "unavailable"; tick(); }); }
    }
    if (pending === 0) done();
  }

  function emptyState() {
    return { v: 1, responses: {}, skill_checks: {} };
  }

  function sanitizeWrittenState(obj) {
    var base = emptyState();
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return base;
    if (obj.responses && typeof obj.responses === "object" && !Array.isArray(obj.responses)) {
      Object.keys(obj.responses).forEach(function (k) {
        var r = obj.responses[k];
        if (!r || typeof r !== "object") return;
        base.responses[k] = {
          user_answer: typeof r.user_answer === "string" ? r.user_answer : "",
          pharmacy_score: (typeof r.pharmacy_score === "number" && r.pharmacy_score >= 0) ? r.pharmacy_score : null,
          pharmacy_max: (typeof r.pharmacy_max === "number" && r.pharmacy_max > 0) ? r.pharmacy_max : null,
          english_score: (typeof r.english_score === "number" && r.english_score >= 0) ? r.english_score : null,
          english_max: (typeof r.english_max === "number" && r.english_max > 0) ? r.english_max : null,
          updated_at: typeof r.updated_at === "string" ? r.updated_at : ""
        };
      });
    }
    if (obj.skill_checks && typeof obj.skill_checks === "object" && !Array.isArray(obj.skill_checks)) {
      Object.keys(obj.skill_checks).forEach(function (k) {
        if (obj.skill_checks[k]) base.skill_checks[k] = 1;
      });
    }
    return base;
  }

  function profilesList() {
    if (window.PYQ_EXAM_PROFILES && Array.isArray(window.PYQ_EXAM_PROFILES.profiles)) {
      return window.PYQ_EXAM_PROFILES.profiles;
    }
    return [
      { id: "nit_puducherry_2027", name: "NIT Puducherry Pharmacist (2027)", pattern_status: "user_supplied_unverified" },
      { id: "tnmrb_pharmacist", name: "TN MRB Pharmacist", pattern_status: "needs_official_verification" },
      { id: "rrb_pharmacist", name: "RRB Pharmacist (Railway)", pattern_status: "needs_official_verification" },
      { id: "aiims_pharmacist", name: "AIIMS Pharmacist", pattern_status: "needs_official_verification" },
      { id: "esic_pharmacist", name: "ESIC Pharmacist", pattern_status: "needs_official_verification" },
      { id: "dsssb_pharmacist", name: "DSSSB Pharmacist (Delhi)", pattern_status: "needs_official_verification" },
      { id: "cghs_pharmacist", name: "CGHS Pharmacist", pattern_status: "needs_official_verification" }
    ];
  }

  function hasWrittenAndSkillData(profileId) {
    var wb = window.PYQ_WRITTEN_BANK;
    var sk = window.PYQ_SKILL_STATIONS;
    var wMatch = wb && Array.isArray(wb.questions) && wb.questions.some(function (q) { return q.exam_profile_id === profileId; });
    var sMatch = sk && Array.isArray(sk.stations) && sk.stations.some(function (s) { return s.exam_profile_id === profileId; });
    return !!(wMatch || sMatch);
  }

  function countSimAnswered() {
    if (!simRef.paper) return { total: 0, A: 0, B: 0, C: 0, D: 0 };
    var cA = 0, cB = 0, cC = 0, cD = 0, i;
    var sA = simRef.paper.sections.A || [];
    for (i = 0; i < sA.length; i++) if (simRef.answersA[sA[i].id]) cA++;
    var sB = simRef.paper.sections.B || [];
    for (i = 0; i < sB.length; i++) if (countWords(simRef.answersW[sB[i].written_question_id]) > 0) cB++;
    var sC = simRef.paper.sections.C || [];
    for (i = 0; i < sC.length; i++) if (countWords(simRef.answersW[sC[i].written_question_id]) > 0) cC++;
    var sD = simRef.paper.sections.D || [];
    for (i = 0; i < sD.length; i++) if (countWords(simRef.answersW[sD[i].written_question_id]) > 0) cD++;
    return { total: cA + cB + cC + cD, A: cA, B: cB, C: cC, D: cD };
  }

  function submitNitSim(container, ctx, autoSubmitted) {
    flushSimElapsed();
    stopSimTimer();
    simRef.phase = "results";
    simRef.paused = false;
    simRef.completedAt = new Date().toISOString();
    simRef.grades = {};
    upsertAttemptHistory();
    if (ctx.toast) {
      ctx.toast(autoSubmitted ? "Time up! Exam auto-submitted. Grade Sections B\u2013D below." : "Exam submitted! Review Section A & self-grade Sections B\u2013D.");
    }
    render(container, ctx);
  }

  function renderNitSimSetup(container, ctx, wb) {
    var el = ctx.el, on = ctx.on;
    var allQs = (Array.isArray(ctx.data) && ctx.data.length) ? ctx.data : (Array.isArray(window.PYQ_DATA) ? window.PYQ_DATA : []);
    var wCount = (wb && Array.isArray(wb.questions)) ? wb.questions.length : 0;

    var card = el("div", { "class": "ws-card" }, [
      el("div", { "class": "ws-card-head" }, [
        el("h2", { style: "margin:0;font-size:1.05rem;" }, ["Unified 120-Minute Full-Dress Exam Simulator"]),
        el("span", {}, [
          el("span", { "class": "ws-badge practice" }, ["practice_only"]),
          el("span", { "class": "ws-badge" }, ["user_supplied_unverified"])
        ])
      ]),
      el("p", { "class": "subtle", style: "margin:6px 0 10px;" }, [
        "Simulates the complete NIT Puducherry 2027 blueprint under one continuous 120:00 clock: " +
        "Sec A (40\u00d71 clean historical PYQs balanced across core pharmacy subjects, excluding PHARMATEST.IN & KEY_MISMATCH) + " +
        "Sec B (5\u00d72) + Sec C (4\u00d75) + Sec D (3\u00d710) = 52 questions / 100 marks. " +
        "Written bank currently holds " + wCount + " practice_only prompts."
      ])
    ]);

    /* Pacing budget strip */
    var budRow = el("div", { "class": "ns-kpi-grid" }, [
      el("div", { "class": "ns-kpi" }, [el("strong", {}, ["35 min"]), el("span", {}, ["Sec A (40\u00d71 = 40m)"])]),
      el("div", { "class": "ns-kpi" }, [el("strong", {}, ["15 min"]), el("span", {}, ["Sec B (5\u00d72 = 10m)"])]),
      el("div", { "class": "ns-kpi" }, [el("strong", {}, ["30 min"]), el("span", {}, ["Sec C (4\u00d75 = 20m)"])]),
      el("div", { "class": "ns-kpi" }, [el("strong", {}, ["35 min"]), el("span", {}, ["Sec D (3\u00d710 = 30m)"])]),
      el("div", { "class": "ns-kpi" }, [el("strong", {}, ["5 min"]), el("span", {}, ["Review Buffer"])])
    ]);
    card.appendChild(budRow);

    /* Negative marking selector before Start */
    var negWrap = el("div", { style: "margin:10px 0;padding:10px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg);" }, [
      el("div", { "class": "ws-lbl", style: "margin-bottom:6px;" }, ["Section A Negative Marking Rule (select before Start):"])
    ]);
    var r0 = el("input", { type: "radio", name: "ns-neg", value: "0", id: "ns-neg-0" }, []);
    r0.checked = (simRef.negMark === 0);
    var r25 = el("input", { type: "radio", name: "ns-neg", value: "-0.25", id: "ns-neg-25" }, []);
    r25.checked = (simRef.negMark === -0.25);
    on(r0, "change", function () { if (r0.checked) simRef.negMark = 0; });
    on(r25, "change", function () { if (r25.checked) simRef.negMark = -0.25; });
    negWrap.appendChild(el("label", { "for": "ns-neg-0", style: "display:block;margin:4px 0;font-size:.84rem;cursor:pointer;" }, [r0, " 0 (Default \u2014 unverified official rule)"]));
    negWrap.appendChild(el("label", { "for": "ns-neg-25", style: "display:block;margin:4px 0;font-size:.84rem;cursor:pointer;" }, [r25, " -0.25 per wrong MCQ (optional stress-test)"]));
    card.appendChild(negWrap);

    /* Optional deterministic seed */
    var seedRow = el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0;" }, [
      el("label", { "for": "ns-seed", style: "font-size:.82rem;font-weight:700;" }, ["Paper Seed (optional):"])
    ]);
    var seedIn = el("input", { id: "ns-seed", type: "text", placeholder: "Leave blank for random", value: simRef.seedInput || "", style: "padding:6px 8px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg);color:var(--text);min-width:170px;" }, []);
    on(seedIn, "input", function () { simRef.seedInput = seedIn.value; });
    seedRow.appendChild(seedIn);
    card.appendChild(seedRow);

    if (!allQs.length) {
      card.appendChild(el("div", { "class": "ws-warn" }, ["PYQ question bank (window.PYQ_DATA) is not loaded yet. Reload index.html to launch Section A."]));
    }

    var startBtn = el("button", { "class": "btn primary", type: "button", style: "margin-top:6px;min-height:42px;font-weight:700;" }, ["Start 120-Min Full Exam Sim"]);
    if (!allQs.length) startBtn.disabled = true;
    on(startBtn, "click", function () {
      var seedVal = seedIn.value ? seedIn.value.replace(/^\s+|\s+$/g, "") : ("nit-" + Date.now());
      var paper = buildNitFullPaper(allQs, (wb && wb.questions) || [], seedVal);
      if (paper.sections.A.length < 40 || paper.sections.B.length < 5 || paper.sections.C.length < 4 || paper.sections.D.length < 3) {
        if (ctx.toast) ctx.toast("Insufficient clean questions to assemble all 52 slots (got " + paper.total_questions + ").");
      }
      simRef.phase = "active";
      simRef.paper = paper;
      simRef.activeSec = "A";
      simRef.activeAIdx = 0;
      simRef.paused = false;
      simRef.lastTickTs = Date.now();
      simRef.sectionElapsedMs = { A: 0, B: 0, C: 0, D: 0 };
      simRef.answersA = {};
      simRef.answersW = {};
      simRef.marked = {};
      simRef.reviewFilter = "wrong_skipped";
      simRef.attemptId = "NIT-" + Date.now();
      simRef.completedAt = "";
      simRef.grades = {};
      simRef.confirmClear = false;
      render(container, ctx);
    });
    card.appendChild(startBtn);
    container.appendChild(card);

    /* Attempt History */
    var hist = loadSimHistory();
    var hCard = el("div", { "class": "ws-card" }, [
      el("div", { "class": "ws-card-head" }, [
        el("h3", { style: "margin:0;font-size:.95rem;" }, ["Attempt History (pyq_nit_sim_v1 \u00b7 " + hist.length + ")"]),
        hist.length ? el("button", { "class": "btn sm", type: "button", id: "ns-clear-hist" }, [simRef.confirmClear ? "Confirm Clear All" : "Clear History"]) : el("span", {}, [])
      ])
    ]);
    if (hist.length) {
      var clrBtn = hCard.querySelector("#ns-clear-hist");
      on(clrBtn, "click", function () {
        if (!simRef.confirmClear) {
          simRef.confirmClear = true;
          render(container, ctx);
          return;
        }
        saveSimHistory([]);
        simRef.confirmClear = false;
        if (ctx.toast) ctx.toast("Cleared NIT simulator attempt history.");
        render(container, ctx);
      });
      var wrap = el("div", { "class": "ns-table-wrap" }, []);
      var tbl = el("table", { "class": "ns-tbl" }, [
        el("thead", {}, [el("tr", {}, [
          el("th", {}, ["Date"]),
          el("th", {}, ["Total /100"]),
          el("th", {}, ["Sec A /40"]),
          el("th", {}, ["B\u2013D Pharm /60"]),
          el("th", {}, ["English (sep.)"]),
          el("th", {}, ["Neg"]),
          el("th", {}, ["Time (A/B/C/D)"])
        ])])
      ]);
      var tb = el("tbody", {}, []);
      hist.forEach(function (h) {
        var se = h.section_elapsed_sec || {};
        tb.appendChild(el("tr", {}, [
          el("td", {}, [String(h.completed_at || "").slice(0, 16).replace("T", " ")]),
          el("td", { style: "font-weight:700;" }, [String(h.total_score) + " / 100"]),
          el("td", {}, [String(h.sec_a ? h.sec_a.score : 0) + " (" + (h.sec_a ? h.sec_a.correct : 0) + "C/" + (h.sec_a ? h.sec_a.wrong : 0) + "W)"]),
          el("td", {}, [String(h.written ? h.written.pharmacy_score : 0) + " / " + (h.written ? h.written.pharmacy_max : 60)]),
          el("td", {}, [String(h.written ? h.written.english_score : 0) + " / " + (h.written ? h.written.english_max : 0)]),
          el("td", {}, [String(h.neg_mark || 0)]),
          el("td", {}, [formatMMSS(se.A) + " / " + formatMMSS(se.B) + " / " + formatMMSS(se.C) + " / " + formatMMSS(se.D)])
        ]));
      });
      tbl.appendChild(tb);
      wrap.appendChild(tbl);
      hCard.appendChild(wrap);
    } else {
      hCard.appendChild(el("p", { "class": "subtle", style: "margin:6px 0 0;font-size:.82rem;" }, ["No completed attempts yet. Complete a 120-minute run to record scores and pacing."]));
    }
    container.appendChild(hCard);
  }

  function updateStickyTimerDom() {
    var tEl = document.getElementById("ns-timer-val");
    var pEl = document.getElementById("ns-pace-val");
    var aEl = document.getElementById("ns-pace-alert");
    if (!tEl || !simRef.paper) return;

    var totMs = (simRef.sectionElapsedMs.A || 0) + (simRef.sectionElapsedMs.B || 0) + (simRef.sectionElapsedMs.C || 0) + (simRef.sectionElapsedMs.D || 0);
    var remSec = Math.max(0, NIT_DURATION_SEC - Math.floor(totMs / 1000));
    tEl.textContent = formatMMSS(remSec) + (simRef.paused ? " (PAUSED)" : "");
    tEl.className = "ns-timer" + (remSec <= 300 ? " crit" : (remSec <= 900 ? " warn" : ""));

    var sec = simRef.activeSec;
    var secSec = Math.floor((simRef.sectionElapsedMs[sec] || 0) / 1000);
    var budMin = NIT_SECTION_BUDGET_MIN[sec] || 35;
    if (pEl) pEl.textContent = "Section " + sec + " elapsed: " + formatMMSS(secSec) + " / " + budMin + ":00 target budget";

    var over = secSec > budMin * 60;
    if (aEl) {
      if (over) {
        aEl.style.display = "block";
        aEl.textContent = "\u26A0\uFE0F Pacing Alert: Section " + sec + " has exceeded its " + budMin + "-min budget (" + formatMMSS(secSec) + " elapsed). Consider moving on to protect remaining sections.";
      } else {
        aEl.style.display = "none";
      }
    }
    for (var i = 0; i < SEC_ORDER.length; i++) {
      var k = SEC_ORDER[i];
      var pill = document.getElementById("ns-pill-" + k);
      if (!pill) continue;
      var kOver = Math.floor((simRef.sectionElapsedMs[k] || 0) / 1000) > (NIT_SECTION_BUDGET_MIN[k] || 35) * 60;
      if (kOver && pill.className.indexOf("over-budget") === -1) pill.className += " over-budget";
    }
  }

  function renderNitSimActive(container, ctx) {
    var el = ctx.el, on = ctx.on;
    var paper = simRef.paper;
    var cnt = countSimAnswered();

    /* Sticky Top Status Bar */
    var sticky = el("div", { "class": "ns-sticky" }, []);
    var topRow = el("div", { "class": "ns-bar-row" }, [
      el("span", { id: "ns-timer-val", "class": "ns-timer" }, ["120:00"]),
      el("strong", { id: "ns-ans-count", style: "font-size:.86rem;" }, [cnt.total + " / " + paper.total_questions + " answered"]),
      el("span", { style: "display:flex;gap:6px;flex-wrap:wrap;" }, [
        el("button", { "class": "btn sm", type: "button", id: "ns-pause-btn" }, [simRef.paused ? "Resume" : "Pause"]),
        el("button", { "class": "btn sm primary", type: "button", id: "ns-submit-btn" }, ["Submit Exam"])
      ])
    ]);
    sticky.appendChild(topRow);

    var pillRow = el("div", { "class": "ns-sec-pills", role: "tablist" }, []);
    SEC_ORDER.forEach(function (secKey) {
      var len = (paper.sections[secKey] || []).length;
      var b = el("button", {
        id: "ns-pill-" + secKey,
        type: "button",
        role: "tab",
        "class": "ns-sec-pill" + (simRef.activeSec === secKey ? " active" : ""),
        "aria-selected": simRef.activeSec === secKey ? "true" : "false"
      }, [SEC_LABELS[secKey] + " (" + cnt[secKey] + "/" + len + ")"]);
      on(b, "click", function () {
        flushSimElapsed();
        simRef.activeSec = secKey;
        render(container, ctx);
      });
      pillRow.appendChild(b);
    });
    sticky.appendChild(pillRow);
    sticky.appendChild(el("div", { id: "ns-pace-val", "class": "ns-pace" }, [""]));
    sticky.appendChild(el("div", { id: "ns-pace-alert", "class": "ns-pace-alert", style: "display:none;" }, [""]));
    container.appendChild(sticky);

    on(sticky.querySelector("#ns-pause-btn"), "click", function () {
      flushSimElapsed();
      simRef.paused = !simRef.paused;
      if (!simRef.paused) simRef.lastTickTs = Date.now();
      render(container, ctx);
    });
    on(sticky.querySelector("#ns-submit-btn"), "click", function () {
      var curCnt = countSimAnswered();
      var rem = paper.total_questions - curCnt.total;
      var ok = true;
      if (typeof window.confirm === "function") {
        ok = window.confirm("Submit NIT Full-Dress Exam now?\nAnswered: " + curCnt.total + " / " + paper.total_questions + (rem > 0 ? (" (" + rem + " unanswered)") : ""));
      }
      if (ok) submitNitSim(container, ctx, false);
    });

    /* Start/Refresh single 1-second timer */
    stopSimTimer();
    if (!simRef.paused) {
      simRef.lastTickTs = Date.now();
      simTimer = setInterval(function () {
        if (simRef.phase !== "active" || simRef.paused) { stopSimTimer(); return; }
        if (container && container.isConnected === false) { flushSimElapsed(); stopSimTimer(); return; }
        flushSimElapsed();
        var totMs = (simRef.sectionElapsedMs.A || 0) + (simRef.sectionElapsedMs.B || 0) + (simRef.sectionElapsedMs.C || 0) + (simRef.sectionElapsedMs.D || 0);
        if (totMs >= NIT_DURATION_SEC * 1000) {
          submitNitSim(container, ctx, true);
          return;
        }
        updateStickyTimerDom();
      }, 1000);
    }
    updateStickyTimerDom();

    /* Render active section */
    if (simRef.activeSec === "A") {
      renderSecARunner(container, ctx, paper.sections.A);
    } else {
      renderSecWRunner(container, ctx, simRef.activeSec, paper.sections[simRef.activeSec] || []);
    }
  }

  function updateAnsCountDom() {
    var cnt = countSimAnswered();
    var aEl = document.getElementById("ns-ans-count");
    if (aEl && simRef.paper) aEl.textContent = cnt.total + " / " + simRef.paper.total_questions + " answered";
    SEC_ORDER.forEach(function (k) {
      var p = document.getElementById("ns-pill-" + k);
      if (p && simRef.paper) p.textContent = SEC_LABELS[k] + " (" + cnt[k] + "/" + (simRef.paper.sections[k] || []).length + ")";
    });
  }

  function renderSecARunner(container, ctx, secA) {
    var el = ctx.el, on = ctx.on;
    var card = el("div", { "class": "ws-card" }, [
      el("div", { "class": "ws-card-head" }, [
        el("strong", {}, ["Section A \u2014 40 Objective MCQs (1 mark each \u00b7 neg: " + simRef.negMark + ")"]),
        el("span", { "class": "ws-badge" }, ["Target: 35 min"])
      ])
    ]);

    var grid = el("div", { "class": "ns-grid" }, []);
    secA.forEach(function (q, idx) {
      var cls = "ns-chip";
      if (simRef.answersA[q.id]) cls += " ans";
      if (simRef.marked["A:" + q.id]) cls += " mk";
      if (idx === simRef.activeAIdx) cls += " cur";
      var ch = el("button", { type: "button", "class": cls, title: "Q" + (idx + 1) }, [String(idx + 1)]);
      on(ch, "click", function () { simRef.activeAIdx = idx; render(container, ctx); });
      grid.appendChild(ch);
    });
    card.appendChild(grid);

    var q = secA[simRef.activeAIdx];
    if (!q) { container.appendChild(card); return; }

    var mkKey = "A:" + q.id;
    card.appendChild(el("div", { "class": "ws-card-head", style: "margin-top:8px;" }, [
      el("strong", {}, ["Q" + (simRef.activeAIdx + 1) + " of " + secA.length + " \u00b7 " + q.subject]),
      el("span", { "class": "ws-badge" }, [q.exam_folder + (q.year ? (" " + q.year) : "")])
    ]));
    card.appendChild(el("div", { "class": "qtext", style: "margin:8px 0;font-weight:600;overflow-wrap:anywhere;" }, [q.question]));

    var curSel = simRef.answersA[q.id] || "";
    ["A", "B", "C", "D"].forEach(function (ltr) {
      var lbl = el("label", { "class": "ns-opt" + (curSel === ltr ? " sel" : "") }, []);
      var rd = el("input", { type: "radio", name: "ns-sec-a-" + q.id, value: ltr }, []);
      rd.checked = (curSel === ltr);
      on(rd, "change", function () {
        if (rd.checked) {
          simRef.answersA[q.id] = ltr;
          render(container, ctx);
        }
      });
      lbl.appendChild(rd);
      lbl.appendChild(el("span", {}, [el("strong", {}, [ltr + ". "]), String(q[ltr] || "")]));
      card.appendChild(lbl);
    });

    var navRow = el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center;" }, []);
    var prevBtn = el("button", { "class": "btn sm", type: "button" }, ["\u2190 Prev"]);
    prevBtn.disabled = (simRef.activeAIdx <= 0);
    on(prevBtn, "click", function () { simRef.activeAIdx = Math.max(0, simRef.activeAIdx - 1); render(container, ctx); });

    var nextBtn = el("button", { "class": "btn sm primary", type: "button" }, [simRef.activeAIdx < secA.length - 1 ? "Next \u2192" : "Go to Section B \u2192"]);
    on(nextBtn, "click", function () {
      if (simRef.activeAIdx < secA.length - 1) simRef.activeAIdx++;
      else { flushSimElapsed(); simRef.activeSec = "B"; }
      render(container, ctx);
    });

    var clrBtn = el("button", { "class": "btn sm", type: "button" }, ["Clear Choice"]);
    on(clrBtn, "click", function () { delete simRef.answersA[q.id]; render(container, ctx); });

    var mkBtn = el("button", { "class": "btn sm" + (simRef.marked[mkKey] ? " primary" : ""), type: "button" }, [simRef.marked[mkKey] ? "\u2605 Marked" : "\u2606 Mark for Review"]);
    on(mkBtn, "click", function () {
      if (simRef.marked[mkKey]) delete simRef.marked[mkKey];
      else simRef.marked[mkKey] = 1;
      render(container, ctx);
    });

    navRow.appendChild(prevBtn);
    navRow.appendChild(nextBtn);
    navRow.appendChild(clrBtn);
    navRow.appendChild(mkBtn);
    card.appendChild(navRow);
    container.appendChild(card);
  }

  function renderSecWRunner(container, ctx, secKey, items) {
    var el = ctx.el, on = ctx.on;
    var marksEach = secKey === "B" ? 2 : (secKey === "C" ? 5 : 10);
    var bud = NIT_SECTION_BUDGET_MIN[secKey] || 30;
    container.appendChild(el("div", { "class": "ws-card", style: "padding:10px 14px;" }, [
      el("div", { "class": "ws-card-head" }, [
        el("strong", {}, ["Section " + secKey + " \u2014 " + items.length + " Written Prompt(s) \u00d7 " + marksEach + " marks (" + (items.length * marksEach) + " marks)"]),
        el("span", { "class": "ws-badge" }, ["Target: " + bud + " min"])
      ]),
      el("div", { "class": "subtle", style: "font-size:.78rem;margin-top:4px;" }, ["Model answers and rubrics stay hidden until you submit the exam."])
    ]));

    items.forEach(function (q, idx) {
      var mkKey = "W:" + q.written_question_id;
      var cmds = detectCommandWords(q.question_original);
      var card = el("div", { "class": "ws-card" }, [
        el("div", { "class": "ws-card-head" }, [
          el("strong", {}, [secKey + (idx + 1) + ". " + q.written_question_id + " \u00b7 " + q.marks + " marks \u00b7 " + q.subject]),
          el("span", {}, [
            el("span", { "class": "ws-badge practice" }, ["practice_only"]),
            el("button", { "class": "btn sm" + (simRef.marked[mkKey] ? " primary" : ""), type: "button", style: "margin-left:6px;", "data-mk": mkKey }, [simRef.marked[mkKey] ? "\u2605 Marked" : "\u2606 Review"])
          ])
        ]),
        el("div", { "class": "qtext", style: "margin:8px 0;font-weight:600;" }, [q.question_original])
      ]);
      on(card.querySelector("[data-mk]"), "click", function () {
        if (simRef.marked[mkKey]) delete simRef.marked[mkKey];
        else simRef.marked[mkKey] = 1;
        render(container, ctx);
      });

      if (cmds.length) {
        var cwBox = el("div", { "class": "ws-cmd-box", style: "margin-bottom:8px;" }, []);
        cmds.forEach(function (c) {
          cwBox.appendChild(el("div", {}, [el("span", { "class": "ws-cmd-pill" }, [c.word]), " ", c.guidance]));
        });
        card.appendChild(cwBox);
      }

      var ta = el("textarea", {
        "class": "ws-ta",
        rows: q.marks >= 10 ? "8" : (q.marks >= 5 ? "6" : "3"),
        placeholder: "Write your " + q.marks + "-mark answer here\u2026"
      }, [simRef.answersW[q.written_question_id] || ""]);
      var wc = el("div", { "class": "subtle", style: "font-size:.76rem;margin-top:4px;" }, ["Words: " + countWords(ta.value)]);
      on(ta, "input", function () {
        simRef.answersW[q.written_question_id] = ta.value;
        wc.textContent = "Words: " + countWords(ta.value);
        updateAnsCountDom();
      });
      card.appendChild(ta);
      card.appendChild(wc);
      container.appendChild(card);
    });

    var foot = el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;" }, []);
    var pos = SEC_ORDER.indexOf(secKey);
    if (pos > 0) {
      var pb = el("button", { "class": "btn sm", type: "button" }, ["\u2190 Back to Sec " + SEC_ORDER[pos - 1]]);
      on(pb, "click", function () { flushSimElapsed(); simRef.activeSec = SEC_ORDER[pos - 1]; render(container, ctx); });
      foot.appendChild(pb);
    }
    if (pos < SEC_ORDER.length - 1) {
      var nb = el("button", { "class": "btn sm primary", type: "button" }, ["Next: Sec " + SEC_ORDER[pos + 1] + " \u2192"]);
      on(nb, "click", function () { flushSimElapsed(); simRef.activeSec = SEC_ORDER[pos + 1]; render(container, ctx); });
      foot.appendChild(nb);
    } else {
      var sb = el("button", { "class": "btn primary", type: "button" }, ["Submit Full 120-Min Exam"]);
      on(sb, "click", function () {
        var curCnt = countSimAnswered();
        var rem = simRef.paper.total_questions - curCnt.total;
        var ok = typeof window.confirm === "function"
          ? window.confirm("Submit NIT Full-Dress Exam?\nAnswered: " + curCnt.total + " / " + simRef.paper.total_questions + (rem > 0 ? (" (" + rem + " unanswered)") : ""))
          : true;
        if (ok) submitNitSim(container, ctx, false);
      });
      foot.appendChild(sb);
    }
    container.appendChild(foot);
  }

  function renderNitSimResults(container, ctx) {
    var el = ctx.el, on = ctx.on;
    var paper = simRef.paper;
    var rec = buildAttemptRecord();

    var kpiCard = el("div", { "class": "ws-card" }, [
      el("div", { "class": "ws-card-head" }, [
        el("h2", { style: "margin:0;font-size:1.05rem;" }, ["Unified NIT Full-Dress Scorecard"]),
        el("span", {}, [
          el("span", { "class": "ws-badge practice" }, ["practice_only"]),
          el("span", { "class": "ws-badge" }, ["Seed: " + paper.seed])
        ])
      ]),
      el("div", { "class": "ns-kpi-grid" }, [
        el("div", { "class": "ns-kpi" }, [el("strong", { id: "ns-tot-score" }, [rec.total_score + " / 100"]), el("span", {}, ["Total (Sec A + B\u2013D Pharm)"])]),
        el("div", { "class": "ns-kpi" }, [el("strong", {}, [rec.sec_a.score + " / 40"]), el("span", {}, ["Sec A (" + rec.sec_a.correct + "C / " + rec.sec_a.wrong + "W / " + rec.sec_a.skipped + "S, neg " + rec.neg_mark + ")"])]),
        el("div", { "class": "ns-kpi" }, [el("strong", { id: "ns-wp-score" }, [rec.written.pharmacy_score + " / " + rec.written.pharmacy_max]), el("span", {}, ["B\u2013D Pharmacy Content"])]),
        el("div", { "class": "ns-kpi" }, [el("strong", { id: "ns-we-score" }, [rec.written.english_score + " / " + rec.written.english_max]), el("span", {}, ["English Writing (separate)"])]),
        el("div", { "class": "ns-kpi" }, [el("strong", {}, [formatMMSS(rec.total_elapsed_sec)]), el("span", {}, ["Total Time / 120:00"])])
      ])
    ]);

    /* Section Pacing Breakdown */
    var tWrap = el("div", { "class": "ns-table-wrap" }, []);
    var tTbl = el("table", { "class": "ns-tbl" }, [
      el("thead", {}, [el("tr", {}, [
        el("th", {}, ["Section"]),
        el("th", {}, ["Time Spent"]),
        el("th", {}, ["Target Budget"]),
        el("th", {}, ["Pacing"])
      ])])
    ]);
    var tBody = el("tbody", {}, []);
    SEC_ORDER.forEach(function (k) {
      var used = rec.section_elapsed_sec[k] || 0;
      var bud = NIT_SECTION_BUDGET_MIN[k] || 35;
      var over = used > bud * 60;
      tBody.appendChild(el("tr", {}, [
        el("td", {}, [SEC_LABELS[k]]),
        el("td", {}, [formatMMSS(used)]),
        el("td", {}, [bud + ":00"]),
        el("td", { style: over ? "color:var(--warn);font-weight:700;" : "color:var(--ok,#16a34a);font-weight:700;" }, [over ? "Over budget" : "Within budget"])
      ]));
    });
    tTbl.appendChild(tBody);
    tWrap.appendChild(tTbl);
    kpiCard.appendChild(tWrap);

    var actRow = el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;" }, []);
    var backBtn = el("button", { "class": "btn sm", type: "button" }, ["Back to History / Setup"]);
    on(backBtn, "click", function () { simRef.phase = "setup"; render(container, ctx); });
    actRow.appendChild(backBtn);
    kpiCard.appendChild(actRow);
    container.appendChild(kpiCard);

    /* Section A Review List */
    var secADet = el("details", { "class": "ws-card", open: "open" }, [
      el("summary", { style: "font-weight:700;cursor:pointer;" }, [
        "Section A Auto-Graded Review (" + rec.sec_a.correct + " Correct, " + rec.sec_a.wrong + " Wrong, " + rec.sec_a.skipped + " Skipped)"
      ])
    ]);
    var fBar = el("div", { style: "display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;" }, []);
    [["wrong_skipped", "Wrong & Skipped (" + (rec.sec_a.wrong + rec.sec_a.skipped) + ")"], ["all", "All 40"]].forEach(function (pair) {
      var fb = el("button", { "class": "btn sm" + (simRef.reviewFilter === pair[0] ? " primary" : ""), type: "button" }, [pair[1]]);
      on(fb, "click", function () { simRef.reviewFilter = pair[0]; render(container, ctx); });
      fBar.appendChild(fb);
    });
    secADet.appendChild(fBar);

    paper.sections.A.forEach(function (q, idx) {
      var sel = simRef.answersA[q.id] || "";
      var isOk = sel === q.answer;
      if (simRef.reviewFilter === "wrong_skipped" && isOk) return;
      var item = el("div", { "class": "ns-rev-item " + (isOk ? "ok" : "wrong") }, [
        el("div", { style: "font-weight:700;" }, ["Q" + (idx + 1) + " \u00b7 " + q.subject + " \u00b7 #" + q.id]),
        el("div", { style: "margin:4px 0;" }, [q.question]),
        el("div", { style: "font-size:.8rem;" }, [
          "Your choice: ", el("strong", {}, [sel ? (sel + ": " + q[sel]) : "(Skipped)"]),
          " \u00b7 Official key: ", el("strong", {}, [q.answer + ": " + q[q.answer]])
        ]),
        q.explanation ? el("div", { "class": "subtle", style: "margin-top:4px;font-size:.78rem;" }, [String(q.explanation).slice(0, 400)]) : el("span", {}, [])
      ]);
      secADet.appendChild(item);
    });
    container.appendChild(secADet);

    /* Sections B, C & D Guided Self-Grading Checklist */
    var wHeader = el("div", { "class": "ws-card" }, [
      el("h3", { style: "margin:0 0 4px;font-size:.98rem;" }, ["Sections B, C & D \u2014 Guided Self-Grading (/60 Pharmacy + Separate English)"]),
      el("p", { "class": "subtle", style: "margin:0;font-size:.8rem;" }, ["Tick rubric criteria below to auto-calculate your Pharmacy Content score (/60, added to Sec A for /100) and separate English Writing score. Changes auto-save to pyq_nit_sim_v1."])
    ]);
    container.appendChild(wHeader);

    function refreshScoreDom() {
      var up = upsertAttemptHistory();
      var ts = document.getElementById("ns-tot-score");
      var wp = document.getElementById("ns-wp-score");
      var we = document.getElementById("ns-we-score");
      if (ts) ts.textContent = up.total_score + " / 100";
      if (wp) wp.textContent = up.written.pharmacy_score + " / " + up.written.pharmacy_max;
      if (we) we.textContent = up.written.english_score + " / " + up.written.english_max;
    }

    ["B", "C", "D"].forEach(function (secKey) {
      (paper.sections[secKey] || []).forEach(function (q, idx) {
        var wid = q.written_question_id;
        if (!simRef.grades[wid]) simRef.grades[wid] = { pChecks: {}, eChecks: {}, pharmacy_score: 0, english_score: 0 };
        var g = simRef.grades[wid];
        var pMax = getWrittenMax(q, "pharmacy");
        var eMax = getWrittenMax(q, "english");

        var card = el("div", { "class": "ws-card" }, [
          el("div", { "class": "ws-card-head" }, [
            el("strong", {}, [secKey + (idx + 1) + ". " + wid + " \u00b7 " + q.marks + "m \u00b7 " + q.subject]),
            el("span", { "class": "ws-badge practice" }, ["practice_only"])
          ]),
          el("div", { style: "margin:6px 0;font-weight:600;font-size:.88rem;" }, [q.question_original]),
          el("div", { "class": "ws-lbl" }, ["Your Written Answer (separate from model structure):"]),
          el("div", { "class": "ns-user-ans" }, [simRef.answersW[wid] ? simRef.answersW[wid] : "(No written answer entered)"])
        ]);

        var expBox = el("div", { style: "margin:6px 0;" }, [el("div", { "class": "ws-lbl" }, ["Expected Components:"])]);
        (q.expected_components || []).forEach(function (comp) {
          expBox.appendChild(el("div", { "class": "subtle", style: "font-size:.79rem;" }, ["\u2022 " + comp]));
        });
        card.appendChild(expBox);

        var pIn, eIn;
        var pBox = el("div", { style: "margin:8px 0;" }, [el("div", { "class": "ws-lbl" }, ["Pharmacy Content Rubric (out of " + pMax + "m):"])]);
        (q.pharmacy_rubric || []).forEach(function (crit, ci) {
          var cb = el("input", { type: "checkbox" }, []);
          cb.checked = !!g.pChecks[ci];
          on(cb, "change", function () {
            if (cb.checked) g.pChecks[ci] = 1; else delete g.pChecks[ci];
            var sum = 0;
            (q.pharmacy_rubric || []).forEach(function (c2, i2) { if (g.pChecks[i2]) sum += Number(c2.max_marks) || 0; });
            g.pharmacy_score = round2(Math.min(pMax, sum));
            if (pIn) pIn.value = String(g.pharmacy_score);
            refreshScoreDom();
          });
          pBox.appendChild(el("label", { "class": "ns-chk-row" }, [cb, el("span", {}, [crit.criterion + " (" + crit.max_marks + "m)"])]));
        });
        pIn = el("input", { type: "number", min: "0", max: String(pMax), step: "0.5", value: String(g.pharmacy_score || 0), style: "width:90px;padding:4px 6px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg);color:var(--text);" }, []);
        on(pIn, "input", function () {
          g.pharmacy_score = round2(Math.max(0, Math.min(pMax, Number(pIn.value) || 0)));
          refreshScoreDom();
        });
        pBox.appendChild(el("div", { style: "margin-top:4px;font-size:.8rem;" }, ["Pharmacy Score: ", pIn, " / " + pMax]));
        card.appendChild(pBox);

        var eBox = el("div", { style: "margin:8px 0;" }, [el("div", { "class": "ws-lbl" }, ["English Writing & Structure Rubric (separate \u00b7 out of " + eMax + "m):"])]);
        (q.english_rubric || []).forEach(function (crit, ci) {
          var cb = el("input", { type: "checkbox" }, []);
          cb.checked = !!g.eChecks[ci];
          on(cb, "change", function () {
            if (cb.checked) g.eChecks[ci] = 1; else delete g.eChecks[ci];
            var sum = 0;
            (q.english_rubric || []).forEach(function (c2, i2) { if (g.eChecks[i2]) sum += Number(c2.max_marks) || 0; });
            g.english_score = round2(Math.min(eMax, sum));
            if (eIn) eIn.value = String(g.english_score);
            refreshScoreDom();
          });
          eBox.appendChild(el("label", { "class": "ns-chk-row" }, [cb, el("span", {}, [crit.criterion + " (" + crit.max_marks + "m)"])]));
        });
        eIn = el("input", { type: "number", min: "0", max: String(eMax), step: "0.5", value: String(g.english_score || 0), style: "width:90px;padding:4px 6px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg);color:var(--text);" }, []);
        on(eIn, "input", function () {
          g.english_score = round2(Math.max(0, Math.min(eMax, Number(eIn.value) || 0)));
          refreshScoreDom();
        });
        eBox.appendChild(el("div", { style: "margin-top:4px;font-size:.8rem;" }, ["English Score (separate): ", eIn, " / " + eMax]));
        card.appendChild(eBox);

        var mod = el("details", { "class": "ws-model" }, [
          el("summary", {}, ["Reveal Model Answer Structure (practice_only)"]),
          el("div", { style: "margin-top:6px;" }, [q.model_answer_structure])
        ]);
        card.appendChild(mod);
        container.appendChild(card);
      });
    });
  }

  function renderNitSim(container, ctx, wb) {
    ensureStyles();
    if (simRef.phase === "active" && simRef.paper) renderNitSimActive(container, ctx);
    else if (simRef.phase === "results" && simRef.paper) renderNitSimResults(container, ctx);
    else { stopSimTimer(); renderNitSimSetup(container, ctx, wb); }
  }

  function render(container, ctx) {
    var el = ctx.el, on = ctx.on;
    var store = sanitizeWrittenState(ctx.getState());
    container.innerHTML = "";

    /* Stop background timer if navigating away from active nit_sim or leaving NIT profile */
    if (state.subView !== "nit_sim" || !hasWrittenAndSkillData(state.profileId)) {
      if (simRef.phase === "active") flushSimElapsed();
      stopSimTimer();
    }

    /* Profile Selector */
    var profBar = el("div", { "class": "ws-topbar" }, [
      el("label", { "for": "ws-profile", style: "font-weight:700;font-size:.82rem;" }, ["Active Exam Profile:"])
    ]);
    var pSel = el("select", { id: "ws-profile" }, []);
    profilesList().forEach(function (p) {
      pSel.appendChild(el("option", { value: p.id }, [p.name + " [" + p.pattern_status + "]"]));
    });
    pSel.value = state.profileId;
    on(pSel, "change", function () { state.profileId = pSel.value; render(container, ctx); });
    profBar.appendChild(pSel);
    container.appendChild(profBar);

    /* Strict Profile Isolation Gate */
    if (!hasWrittenAndSkillData(state.profileId)) {
      container.appendChild(el("div", { "class": "ws-card ws-isolated" }, [
        el("h2", {}, ["No descriptive or skill-test pattern configured for this profile"]),
        el("p", { "class": "subtle" }, [
          "Profile '" + state.profileId + "' does NOT use the NIT Puducherry 2027 written/skill blueprint (40\u00d71 / 5\u00d72 / 4\u00d75 / 3\u00d710). " +
          "To preserve strict exam-profile isolation, no descriptive, skill rubric, or 120-min NIT simulator is imposed here until official notification source data is attached."
        ]),
        el("button", { "class": "btn sm primary", type: "button" }, ["Switch to NIT Puducherry 2027"])
      ]));
      var swBtn = container.querySelector("button");
      on(swBtn, "click", function () { state.profileId = "nit_puducherry_2027"; render(container, ctx); });
      return;
    }

    var wb = window.PYQ_WRITTEN_BANK;
    var sk = window.PYQ_SKILL_STATIONS;

    /* Pattern & Unofficial Rubric Banner */
    container.appendChild(el("div", { "class": "ws-warn" }, [
      "\u26A0\uFE0F Practice Framework (Unofficial) \u00b7 NIT Puducherry 2027 pattern (40\u00d71, 5\u00d72, 4\u00d75, 3\u00d710 = 52 Qs, 100 marks, 120 min) is marked " +
      "pattern_status: \"user_supplied_unverified\" and every rubric is \"practice_only\". 0 official NIT PYQs / rubrics are attached."
    ]));

    /* Sub-tabs: Written Workbench | Skill Stations | 120-Min Full Exam Sim */
    var subTabs = el("div", { "class": "syl-tabs", role: "tablist" }, []);
    [
      ["written", "Written-Answer Workbench"],
      ["skill", "Practical Skill Stations (15)"],
      ["nit_sim", "120-Min Full Exam Sim"]
    ].forEach(function (pair) {
      var b = el("button", {
        "class": "btn" + (state.subView === pair[0] ? " primary" : ""),
        type: "button", role: "tab", "aria-selected": state.subView === pair[0] ? "true" : "false"
      }, [pair[1]]);
      on(b, "click", function () {
        if (state.subView === "nit_sim" && pair[0] !== "nit_sim" && simRef.phase === "active") flushSimElapsed();
        state.subView = pair[0];
        render(container, ctx);
      });
      subTabs.appendChild(b);
    });
    container.appendChild(subTabs);

    if (state.subView === "nit_sim") {
      renderNitSim(container, ctx, wb);
      return;
    }
    if (state.subView === "skill") {
      renderSkillStations(container, ctx, sk, store);
      return;
    }

    /* Marks filter */
    var mBar = el("div", { "class": "syl-tabs" }, []);
    [["all", "All marks"], ["1", "1-mark"], ["2", "2-mark"], ["5", "5-mark"], ["10", "10-mark"]].forEach(function (pair) {
      var b = el("button", { "class": "btn sm" + (state.marksFilter === pair[0] ? " primary" : ""), type: "button" }, [pair[1]]);
      on(b, "click", function () { state.marksFilter = pair[0]; render(container, ctx); });
      mBar.appendChild(b);
    });
    container.appendChild(mBar);

    var qs = (wb.questions || []).filter(function (q) {
      if (q.exam_profile_id !== state.profileId) return false;
      if (state.marksFilter !== "all" && String(q.marks) !== state.marksFilter) return false;
      return true;
    });

    qs.forEach(function (q) {
      var saved = store.responses[q.written_question_id] || {
        user_answer: "", pharmacy_score: null, pharmacy_max: q.marks,
        english_score: null, english_max: q.marks >= 5 ? 2 : 1, updated_at: ""
      };
      var pMax = (q.pharmacy_rubric || []).reduce(function (s, x) { return s + (x.max_marks || 0); }, 0) || q.marks;
      var eMax = (q.english_rubric || []).reduce(function (s, x) { return s + (x.max_marks || 0); }, 0) || 1;
      var cmds = detectCommandWords(q.question_original);

      var card = el("div", { "class": "ws-card" }, []);
      card.appendChild(el("div", { "class": "ws-card-head" }, [
        el("strong", {}, [q.written_question_id + " \u00b7 " + q.marks + " mark" + (q.marks === 1 ? "" : "s") + " \u00b7 " + q.subject]),
        el("span", {}, [
          el("span", { "class": "ws-badge practice" }, ["Practice Framework (Unofficial)"]),
          el("span", { "class": "ws-badge" }, ["rubric: " + q.rubric_status])
        ])
      ]));
      card.appendChild(el("div", { "class": "qtext", style: "margin:6px 0;" }, [q.question_original]));

      if (cmds.length) {
        var cwBox = el("div", { "class": "ws-cmd-box" }, []);
        cmds.forEach(function (c) {
          cwBox.appendChild(el("div", {}, [
            el("span", { "class": "ws-cmd-pill" }, [c.word]), " ", c.guidance
          ]));
        });
        card.appendChild(cwBox);
      }

      card.appendChild(el("label", { "class": "ws-lbl" }, ["Your Written Answer (saved locally in pyq_written_v1 \u2014 separate from model answer)"]));
      var ta = el("textarea", { rows: q.marks >= 5 ? "5" : "3", "class": "ws-ta", placeholder: "Write your response here before opening the model structure\u2026" }, [saved.user_answer || ""]);
      card.appendChild(ta);

      var scGrid = el("div", { "class": "ws-score-grid" }, []);
      var pWrap = el("div", {}, [
        el("label", { "class": "ws-lbl" }, ["Pharmacy Content Score (out of " + pMax + ")"]),
        el("input", { type: "number", min: "0", max: String(pMax), step: "0.5", value: saved.pharmacy_score !== null ? String(saved.pharmacy_score) : "" })
      ]);
      var eWrap = el("div", {}, [
        el("label", { "class": "ws-lbl" }, ["English Writing & Structure Score (out of " + eMax + ")"]),
        el("input", { type: "number", min: "0", max: String(eMax), step: "0.5", value: saved.english_score !== null ? String(saved.english_score) : "" })
      ]);
      var pIn = pWrap.querySelector("input");
      var eIn = eWrap.querySelector("input");
      scGrid.appendChild(pWrap);
      scGrid.appendChild(eWrap);
      card.appendChild(scGrid);

      var saveBtn = el("button", { "class": "btn sm primary", type: "button" }, ["Save Answer & Separate Scores"]);
      var statusTxt = el("span", { "class": "subtle", style: "margin-left:8px;font-size:.76rem;" }, [
        saved.updated_at ? ("Saved: " + saved.updated_at.slice(0, 16).replace("T", " ")) : ""
      ]);
      on(saveBtn, "click", function () {
        var cur = sanitizeWrittenState(ctx.getState());
        cur.responses[q.written_question_id] = {
          user_answer: ta.value,
          pharmacy_score: pIn.value !== "" ? Math.max(0, Math.min(pMax, Number(pIn.value))) : null,
          pharmacy_max: pMax,
          english_score: eIn.value !== "" ? Math.max(0, Math.min(eMax, Number(eIn.value))) : null,
          english_max: eMax,
          updated_at: new Date().toISOString()
        };
        ctx.setState(cur);
        statusTxt.textContent = "Saved locally (" + cur.responses[q.written_question_id].updated_at.slice(0, 16).replace("T", " ") + ")";
        ctx.toast("Written answer & separate Pharmacy/English scores saved.");
      });
      card.appendChild(el("div", { style: "margin:8px 0;" }, [saveBtn, statusTxt]));

      var det = el("details", { "class": "ws-model" }, [
        el("summary", {}, ["Reveal Model Answer Structure & Split Rubric (practice_only)"])
      ]);
      det.appendChild(el("div", { style: "margin:6px 0;" }, [el("strong", {}, ["Model structure (separate from your answer): "]), q.model_answer_structure]));
      det.appendChild(el("div", { style: "margin:6px 0;" }, [el("strong", {}, ["Expected components: "]), (q.expected_components || []).join(" \u00b7 ")]));
      var pUl = el("ul", { style: "margin:4px 0 8px 18px;" }, []);
      (q.pharmacy_rubric || []).forEach(function (r) { pUl.appendChild(el("li", {}, [r.criterion + " (" + r.max_marks + "m)"])); });
      det.appendChild(el("div", {}, [el("strong", {}, ["Pharmacy Content Rubric (" + pMax + "m, practice_only)"]), pUl]));
      var eUl = el("ul", { style: "margin:4px 0 4px 18px;" }, []);
      (q.english_rubric || []).forEach(function (r) { eUl.appendChild(el("li", {}, [r.criterion + " (" + r.max_marks + "m)"])); });
      det.appendChild(el("div", {}, [el("strong", {}, ["English Writing & Structure Rubric (" + eMax + "m, practice_only)"]), eUl]));
      card.appendChild(det);

      container.appendChild(card);
    });
  }

  function renderSkillStations(container, ctx, sk, store) {
    var el = ctx.el, on = ctx.on;
    var stations = (sk && Array.isArray(sk.stations)) ? sk.stations.filter(function (s) { return s.exam_profile_id === state.profileId; }) : [];
    var totItems = 0, doneItems = 0;
    stations.forEach(function (s) {
      s.checklist.forEach(function (_, idx) { totItems++; if (store.skill_checks[s.station_id + ":" + idx]) doneItems++; });
    });
    container.appendChild(el("div", { "class": "ex-disclosure" }, [
      "Completed checklist items: " + doneItems + " / " + totItems + " \u00b7 All 15 stations are marked rubric_status: \"practice_only\" (Practice Framework \u2014 Unofficial)."
    ]));
    stations.forEach(function (st) {
      var doneCount = st.checklist.filter(function (_, i) { return !!store.skill_checks[st.station_id + ":" + i]; }).length;
      var det = el("details", { "class": "syl-sub" }, [
        el("summary", {}, [
          st.station_id + ": " + st.title + " \u2014 " + doneCount + "/" + st.checklist.length + " ",
          el("span", { "class": "ws-badge practice" }, ["Practice Framework (Unofficial)"])
        ])
      ]);
      var ul = el("ul", { "class": "syl-list" }, []);
      st.checklist.forEach(function (item, i) {
        var key = st.station_id + ":" + i;
        var cbId = "ws-ck-" + key.replace(":", "_");
        var cb = el("input", { type: "checkbox", id: cbId }, []);
        cb.checked = !!store.skill_checks[key];
        on(cb, "change", function () {
          var cur = sanitizeWrittenState(ctx.getState());
          if (cb.checked) cur.skill_checks[key] = 1;
          else delete cur.skill_checks[key];
          ctx.setState(cur);
        });
        ul.appendChild(el("li", { "class": "syl-topic" }, [el("span", { "class": "syl-check" }, [cb, el("label", { "for": cbId }, [item])])]));
      });
      det.appendChild(ul);
      det.appendChild(el("div", { "class": "subtle", style: "font-size:.78rem;margin-top:4px;" }, ["Common pitfall: " + st.common_pitfall]));
      container.appendChild(det);
    });
  }

  window.PYQ_WRITTEN_SKILL_LAB = {
    STORAGE_KEY: "pyq_written_v1",
    SIM_STORAGE_KEY: SIM_STORAGE_KEY,
    NIT_SECTION_BUDGET_MIN: NIT_SECTION_BUDGET_MIN,
    COMMAND_WORDS: COMMAND_WORDS,
    detectCommandWords: detectCommandWords,
    buildNitFullPaper: buildNitFullPaper,
    gradeNitSectionA: gradeNitSectionA,
    emptyState: emptyState,
    sanitizeWrittenState: sanitizeWrittenState,
    hasWrittenAndSkillData: hasWrittenAndSkillData,
    mount: function (container, ctx) {
      container.innerHTML = "";
      container.appendChild(ctx.el("p", { "class": "subtle" }, ["Loading Written & Skill Lab sidecars\u2026"]));
      ensureSidecars(function () { render(container, ctx); });
    }
  };
})();
