/* Written-Answer & Practical Skill-Test Coach — lazy-loaded, file://-compatible.
 * Exposes window.PYQ_WRITTEN_SKILL_LAB.
 * Strictly isolates the NIT Puducherry 2027 descriptive/skill pattern
 * from MCQ-only profiles (TN MRB, RRB, AIIMS, ESIC, DSSSB, CGHS).
 */
(function () {
  "use strict";

  var COMMAND_WORDS = {
    Define: "Give a concise, exact textbook definition with key qualifiers (1–2 crisp sentences).",
    List: "Provide a clean numbered/bulleted list of exact items — avoid long prose.",
    Classify: "Group items systematically into named categories with representative examples per class.",
    Enumerate: "State distinct points clearly in numbered order covering all requested items.",
    Explain: "Clarify HOW and WHY using cause-and-effect reasoning and mechanism.",
    Discuss: "Cover multiple dimensions (intro → mechanism/types → applications/pros-cons → conclusion).",
    Describe: "Give a structured, factual account covering principle, components, conditions, and uses.",
    Compare: "Highlight both similarities AND differences using a parallel structure or table.",
    Differentiate: "Contrast key distinguishing features side-by-side (table or paired points).",
    Evaluate: "Weigh benefits, risks, evidence, and clinical/practical context before concluding."
  };
  var CMD_KEYS = Object.keys(COMMAND_WORDS);
  var CMD_RE = new RegExp("\\b(" + CMD_KEYS.join("|") + ")\\b", "gi");

  var loadFlags = { wb: "idle", sk: "idle", prof: "idle" };
  var state = {
    profileId: "nit_puducherry_2027",
    subView: "written", // written | skill
    marksFilter: "all"
  };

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

  function render(container, ctx) {
    var el = ctx.el, on = ctx.on;
    var store = sanitizeWrittenState(ctx.getState());
    container.innerHTML = "";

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
          "Profile '" + state.profileId + "' does NOT use the NIT Puducherry 2027 written/skill blueprint (40×1 / 5×2 / 4×5 / 3×10). " +
          "To preserve strict exam-profile isolation, no descriptive or practical skill rubric is imposed here until official notification source data is attached."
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
      "\u26A0\uFE0F Practice Framework (Unofficial) · NIT Puducherry 2027 pattern (40×1, 5×2, 4×5, 3×10 = 52 Qs, 100 marks, 120 min) is marked " +
      "pattern_status: \"user_supplied_unverified\" and every rubric is \"practice_only\". 0 official NIT PYQs / rubrics are attached."
    ]));

    /* Sub-tabs: Written Workbench | Skill Stations */
    var subTabs = el("div", { "class": "syl-tabs", role: "tablist" }, []);
    [["written", "Written-Answer Workbench"], ["skill", "Practical Skill Stations (15)"]].forEach(function (pair) {
      var b = el("button", {
        "class": "btn" + (state.subView === pair[0] ? " primary" : ""),
        type: "button", role: "tab", "aria-selected": state.subView === pair[0] ? "true" : "false"
      }, [pair[1]]);
      on(b, "click", function () { state.subView = pair[0]; render(container, ctx); });
      subTabs.appendChild(b);
    });
    container.appendChild(subTabs);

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
        el("strong", {}, [q.written_question_id + " · " + q.marks + " mark" + (q.marks === 1 ? "" : "s") + " · " + q.subject]),
        el("span", {}, [
          el("span", { "class": "ws-badge practice" }, ["Practice Framework (Unofficial)"]),
          el("span", { "class": "ws-badge" }, ["rubric: " + q.rubric_status])
        ])
      ]));
      card.appendChild(el("div", { "class": "qtext", style: "margin:6px 0;" }, [q.question_original]));

      /* Detected command words & expected structure */
      if (cmds.length) {
        var cwBox = el("div", { "class": "ws-cmd-box" }, []);
        cmds.forEach(function (c) {
          cwBox.appendChild(el("div", {}, [
            el("span", { "class": "ws-cmd-pill" }, [c.word]), " ", c.guidance
          ]));
        });
        card.appendChild(cwBox);
      }

      /* Candidate's Original Written Response (strictly separate from model answer) */
      card.appendChild(el("label", { "class": "ws-lbl" }, ["Your Written Answer (saved locally in pyq_written_v1 — separate from model answer)"]));
      var ta = el("textarea", { rows: q.marks >= 5 ? "5" : "3", "class": "ws-ta", placeholder: "Write your response here before opening the model structure\u2026" }, [saved.user_answer || ""]);
      card.appendChild(ta);

      /* Separate Pharmacy Content Score vs English Writing Score */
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

      /* Collapsible Model Answer & Split Rubrics */
      var det = el("details", { "class": "ws-model" }, [
        el("summary", {}, ["Reveal Model Answer Structure & Split Rubric (practice_only)"])
      ]);
      det.appendChild(el("div", { style: "margin:6px 0;" }, [el("strong", {}, ["Model structure (separate from your answer): "]), q.model_answer_structure]));
      det.appendChild(el("div", { style: "margin:6px 0;" }, [el("strong", {}, ["Expected components: "]), (q.expected_components || []).join(" · ")]));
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
      "Completed checklist items: " + doneItems + " / " + totItems + " · All 15 stations are marked rubric_status: \"practice_only\" (Practice Framework — Unofficial)."
    ]));
    stations.forEach(function (st) {
      var doneCount = st.checklist.filter(function (_, i) { return !!store.skill_checks[st.station_id + ":" + i]; }).length;
      var det = el("details", { "class": "syl-sub" }, [
        el("summary", {}, [
          st.station_id + ": " + st.title + " — " + doneCount + "/" + st.checklist.length + " ",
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
    COMMAND_WORDS: COMMAND_WORDS,
    detectCommandWords: detectCommandWords,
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
