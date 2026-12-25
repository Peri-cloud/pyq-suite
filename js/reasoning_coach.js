/* Guided Coach Mode — lazy-loaded, file://-compatible sidecar module.
 * Exposes window.PYQ_REASONING_COACH.
 * Leaves classic instant-answer Practice 100% untouched when disabled.
 */
(function () {
  "use strict";

  var enabled = false;
  var pilotLoadState = "idle"; // idle | loading | loaded | unavailable
  var pilotById = Object.create(null);
  var pilotIds = [];
  var cardState = Object.create(null); // per-question ephemeral UI state: { unlocked, eliminated:{}, confidence, hintStep }

  var CUE_RE = /(\b(?:NOT|EXCEPT|INCORRECT|FALSE|FIRST-LINE|FIRST LINE|MOST APPROPRIATE|MOST LIKELY|LEAST LIKELY|WITHOUT DOSE ADJUSTMENT|USED WITH CAUTION|SHOULD NOT BE GIVEN|CONTRAINDICATED|ASSERTION\s*\[?[A-Za-z]{1,2}\]?|REASON\s*\[?[A-Za-z]{1,2}\]?|STATEMENT\s*(?:I{1,3}|[12])|KEY_MISMATCH|RENAL FAILURE|HYPOTENSION|TRAUMA|PEPTIC ULCERS?|CANCER|PREGNANT|PEDIATRIC|CHILD)\b|\b\d+(?:\.\d+)?\s*(?:mg\/kg|mg|gm?|mL|ml|L|m²|m2|% w\/v|% v\/v|%\s*w\/w|year[- ]old|hr|min|days?|volumes?)\b)/gi;

  function getCardState(id) {
    if (!cardState[id]) {
      cardState[id] = {
        unlocked: false, eliminated: {}, confidence: null, hintStep: 0,
        stemStartTs: Date.now(), solveStartTs: null, readingMs: 0, solvingMs: 0,
        logged: false, selectedErrors: {}
      };
    }
    return cardState[id];
  }

  function indexPilot(data) {
    pilotById = Object.create(null);
    pilotIds = [];
    var recs = (data && Array.isArray(data.records)) ? data.records : [];
    for (var i = 0; i < recs.length; i++) {
      pilotById[recs[i].question_id] = recs[i];
      pilotIds.push(recs[i].question_id);
    }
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

  function ensurePilotLoaded(cb) {
    if (pilotLoadState === "loaded") { if (cb) cb(true); return; }
    if (window.PYQ_REASONING_PILOT && Array.isArray(window.PYQ_REASONING_PILOT.records)) {
      indexPilot(window.PYQ_REASONING_PILOT);
      pilotLoadState = "loaded";
      if (cb) cb(true);
      return;
    }
    if (pilotLoadState === "unavailable") { if (cb) cb(false); return; }
    if (pilotLoadState === "loading") return;
    pilotLoadState = "loading";
    loadScript("data/reasoning_pilot.js", function (ok) {
      if (ok && window.PYQ_REASONING_PILOT && Array.isArray(window.PYQ_REASONING_PILOT.records)) {
        indexPilot(window.PYQ_REASONING_PILOT);
        pilotLoadState = "loaded";
        if (cb) cb(true);
      } else {
        pilotLoadState = "unavailable";
        if (cb) cb(false);
      }
    });
  }

  function highlightCues(qtextEl, rawText) {
    if (!qtextEl || !rawText) return;
    qtextEl.innerHTML = "";
    var last = 0;
    CUE_RE.lastIndex = 0;
    var m;
    while ((m = CUE_RE.exec(rawText)) !== null) {
      if (m.index > last) qtextEl.appendChild(document.createTextNode(rawText.slice(last, m.index)));
      var mark = document.createElement("mark");
      mark.className = "rc-cue";
      mark.appendChild(document.createTextNode(m[0]));
      qtextEl.appendChild(mark);
      last = m.index + m[0].length;
    }
    if (last < rawText.length) qtextEl.appendChild(document.createTextNode(rawText.slice(last)));
  }

  function buildTruthPanels(ctx, q, pilot) {
    var el = ctx.el;
    var wrap = el("div", { "class": "rc-truth-grid" }, []);
    var fc = (pilot && pilot.fact_check) || { independently_verified_answer: null, verification_status: "needs_human_review", verification_sources: [] };
    var isConflict = fc.verification_status === "conflict";
    var hasVerified = fc.verification_status === "verified" && Array.isArray(fc.verification_sources) && fc.verification_sources.length > 0;

    // 1. Official / Scraped Key
    var kCls = isConflict ? "rc-truth-box conflict" : "rc-truth-box";
    wrap.appendChild(el("div", { "class": kCls }, [
      el("div", { "class": "rc-truth-title" }, ["1. Official / Scraped Key"]),
      el("div", {}, [
        el("strong", {}, [q.answer || "\u2014"]),
        isConflict ? " \u2014 \u26A0\uFE0F CONFLICT (KEY_MISMATCH): do NOT trust without checking source paper." :
          ((q.flags && q.flags.indexOf("KEY_MISMATCH") !== -1) ? " \u2014 \u26A0\uFE0F Flagged KEY_MISMATCH" : " (from #pyq-data-json)")
      ])
    ]));

    // 2. Independently Verified Answer
    var vCls = isConflict ? "rc-truth-box conflict" : (hasVerified ? "rc-truth-box verified" : "rc-truth-box unverified");
    var vKids = [el("div", { "class": "rc-truth-title" }, ["2. Independently Verified Answer"])];
    if (hasVerified) {
      vKids.push(el("div", {}, [el("strong", {}, [fc.independently_verified_answer || "see sources"]), " (verified)"]));
      fc.verification_sources.forEach(function (src) {
        vKids.push(el("div", { "class": "subtle" }, [
          (src.title || "") + " — " + (src.authority_or_author || "") + " (" + (src.edition_or_version || "") + ", " + (src.publication_or_effective_date || "") + ")"
        ]));
      });
    } else if (isConflict) {
      vKids.push(el("div", {}, [el("strong", {}, ["CONFLICT — not resolved"]), " (source key and explanation disagree; primary PDF/textbook check required)."]));
    } else {
      vKids.push(el("div", {}, [el("strong", {}, ["Unverified"]), " (status: " + fc.verification_status + " — no bibliographic source PDF attached yet)."]));
    }
    wrap.appendChild(el("div", { "class": vCls }, vKids));

    // 3. Note on Original Source Explanation
    wrap.appendChild(el("div", { "class": "rc-truth-box" }, [
      el("div", { "class": "rc-truth-title" }, ["3. Source Explanation (Original)"]),
      el("div", { "class": "subtle" }, [
        (q.explanation || "").trim()
          ? "Original scraped explanation is shown separately in the Solution box above/below."
          : "(No source explanation on file.)"
      ])
    ]));

    // 4. Structured Coaching Breakdown badge
    wrap.appendChild(el("div", { "class": "rc-truth-box coach" }, [
      el("div", { "class": "rc-truth-title" }, ["4. Structured Coaching Breakdown"]),
      el("div", { "class": "subtle" }, [
        pilot
          ? ("Archetype: " + pilot.archetype.replace(/_/g, " ") + " · Educational reasoning aid (never replaces an official answer key).")
          : "Not yet audited for option-by-option reasoning."
      ])
    ]));

    return wrap;
  }

  function buildFullBreakdown(ctx, q, pilot) {
    var el = ctx.el;
    var box = el("div", { "class": "rc-breakdown" }, [
      el("div", { "class": "rc-bd-head" }, [
        el("strong", {}, ["9-Part Guided Reasoning Breakdown"]),
        el("span", { "class": "rc-badge" }, [pilot.archetype.replace(/_/g, " ")])
      ])
    ]);

    function sec(title, text) {
      if (!text) return;
      box.appendChild(el("div", { "class": "rc-bd-sec" }, [el("strong", {}, [title + ": "]), text]));
    }
    sec("Question demand", pilot.question_demand);
    sec("Critical clues", (pilot.critical_clues || []).join(" · "));
    sec("Governing principle", pilot.governing_principle);

    var optWrap = el("div", { "class": "rc-opt-audit" }, [el("div", { "class": "rc-bd-sub" }, ["Option-by-option audit (A\u2013D)"])]);
    ["A", "B", "C", "D"].forEach(function (letter) {
      var oa = pilot.options_audit && pilot.options_audit[letter];
      if (!oa) return;
      var row = el("div", { "class": "rc-oa-row st-" + oa.status }, [
        el("div", { "class": "rc-oa-head" }, [
          el("strong", {}, [letter + ") " + (q[letter] || "")]),
          el("span", { "class": "rc-oa-status st-" + oa.status }, [oa.status.replace(/_/g, " ")])
        ]),
        el("div", { "class": "rc-oa-line" }, [el("span", { "class": "subtle" }, ["Reason: "]), oa.reason || ""]),
        el("div", { "class": "rc-oa-line" }, [el("span", { "class": "subtle" }, ["Trap/misconception: "]), oa.distractor_misconception || ""]),
        el("div", { "class": "rc-oa-line" }, [el("span", { "class": "subtle" }, ["Minimal change to correct: "]), oa.minimal_change_to_correct || ""])
      ]);
      optWrap.appendChild(row);
    });
    box.appendChild(optWrap);

    sec("Examiner twist", pilot.examiner_twist);
    sec("Fast & safe method", pilot.fast_safe_method);
    sec("Memory hook", pilot.memory_hook);
    box.appendChild(buildTruthPanels(ctx, q, pilot));
    return box;
  }

  function decorateCard(card, id, ctx) {
    if (!enabled || !card) return;
    var q = ctx.q;
    var p = ctx.prog;
    var el = ctx.el;
    var on = ctx.on;
    var st = getCardState(id);
    var pilot = pilotById[id] || null;

    card.classList.add("rc-active");

    /* Coach header pill */
    var metaRow = card.querySelector(".qmeta");
    if (metaRow) {
      metaRow.appendChild(el("span", { "class": "rc-badge" + (pilot ? " pilot" : "") }, [
        pilot ? ("GUIDED PILOT · " + pilot.archetype.replace(/_/g, " ")) : "GUIDED COACH (fallback)"
      ]));
      if (pilot && pilot.fact_check && pilot.fact_check.verification_status === "conflict") {
        metaRow.appendChild(el("span", { "class": "rc-badge conflict" }, ["KEY CONFLICT"]));
      }
    }

    /* Step 1-2: Highlight critical cues in stem */
    var qtextEl = card.querySelector(".qtext");
    if (qtextEl && q.question) highlightCues(qtextEl, q.question);

    /* Insert Coach toolbar right after stem */
    var optsWrap = card.querySelector(".options");
    var toolbar = el("div", { "class": "rc-toolbar" }, []);

    /* Phase 5: Progressive Timed Reading Stage selector */
    if (window.PYQ_TELEMETRY && ctx.getStage && ctx.setStage) {
      var curStage = ctx.getStage();
      var stRow = el("div", { "class": "rc-conf-bar" }, [
        el("span", { "class": "subtle", style: "font-weight:700;" }, ["Stage:"])
      ]);
      window.PYQ_TELEMETRY.STAGES.forEach(function (stg) {
        var sb = el("button", {
          "class": "btn sm" + (curStage === stg.id ? " primary" : ""),
          type: "button",
          title: stg.desc
        }, [stg.label]);
        on(sb, "click", function () { ctx.setStage(stg.id); ctx.refreshCard(id); });
        stRow.appendChild(sb);
      });
      if (st.readingMs > 0 || st.solvingMs > 0) {
        stRow.appendChild(el("span", { "class": "rc-badge" }, [
          "Read: " + (st.readingMs / 1000).toFixed(1) + "s · Solve: " + (st.solvingMs / 1000).toFixed(1) + "s"
        ]));
      }
      toolbar.appendChild(stRow);
    }

    if (!p.answered && !st.unlocked && optsWrap) {
      optsWrap.classList.add("rc-locked");
      var unlockRow = el("div", { "class": "rc-lock-banner" }, [
        el("span", {}, ["Step 1\u20132 Stem Lock: Read the stem and highlighted clues first before viewing options."]),
        (function () {
          var ub = el("button", { "class": "btn sm primary", type: "button" }, ["Unlock options (Step 3)"]);
          on(ub, "click", function () {
            if (st.stemStartTs) st.readingMs += Math.max(0, Date.now() - st.stemStartTs);
            st.stemStartTs = null;
            st.solveStartTs = Date.now();
            st.unlocked = true;
            ctx.refreshCard(id);
          });
          return ub;
        })()
      ]);
      toolbar.appendChild(unlockRow);
    }

    /* Step 3-4: Strike-through eliminators + Confidence selector when options unlocked & unanswered */
    if (!p.answered && st.unlocked && optsWrap) {
      var optBtns = Array.prototype.slice.call(optsWrap.querySelectorAll(".opt-btn"));
      optBtns.forEach(function (btn, idx) {
        var letter = btn.getAttribute("data-letter") || ["A", "B", "C", "D"][idx];
        var wrap = el("div", { "class": "rc-opt-wrap" + (st.eliminated[letter] ? " rc-eliminated" : "") }, []);
        btn.parentNode.insertBefore(wrap, btn);
        wrap.appendChild(btn);
        var strikeBtn = el("button", {
          "class": "btn sm rc-strike-btn",
          type: "button",
          title: "Eliminate / strike through option " + letter,
          "aria-pressed": st.eliminated[letter] ? "true" : "false"
        }, [st.eliminated[letter] ? "Restore" : "Strike"]);
        on(strikeBtn, "click", function (ev) {
          ev.stopPropagation();
          st.eliminated[letter] = !st.eliminated[letter];
          wrap.classList.toggle("rc-eliminated", !!st.eliminated[letter]);
          strikeBtn.textContent = st.eliminated[letter] ? "Restore" : "Strike";
          strikeBtn.setAttribute("aria-pressed", st.eliminated[letter] ? "true" : "false");
        });
        wrap.appendChild(strikeBtn);
      });

      var confBar = el("div", { "class": "rc-conf-bar" }, [
        el("span", { "class": "subtle", style: "font-weight:700;" }, ["Step 4 Confidence before answering:"])
      ]);
      ["High", "Medium", "Low"].forEach(function (lvl) {
        var cb = el("button", {
          "class": "btn sm" + (st.confidence === lvl ? " primary" : ""),
          type: "button",
          "aria-pressed": st.confidence === lvl ? "true" : "false"
        }, [lvl]);
        on(cb, "click", function () {
          st.confidence = lvl;
          ctx.refreshCard(id);
        });
        confBar.appendChild(cb);
      });
      if (st.confidence) {
        confBar.appendChild(el("span", { "class": "rc-badge" }, ["Selected: " + st.confidence]));
      }
      toolbar.appendChild(confBar);
    }

    /* Hint Ladder (progressive 4 steps, never forces early answer reveal) */
    if (pilot) {
      var hintBar = el("div", { "class": "rc-hint-bar" }, [
        el("span", { "class": "subtle", style: "font-weight:700;" }, ["Hint ladder:"])
      ]);
      var steps = [
        [1, "1. Question Demand"],
        [2, "2. Concept Cue"],
        [3, "3. Elimination Hint"],
        [4, "4. Full 9-Part Explanation"]
      ];
      steps.forEach(function (pair) {
        var hb = el("button", {
          "class": "btn sm" + (st.hintStep >= pair[0] ? " primary" : ""),
          type: "button"
        }, [pair[1]]);
        on(hb, "click", function () {
          st.hintStep = (st.hintStep === pair[0]) ? pair[0] - 1 : pair[0];
          ctx.refreshCard(id);
        });
        hintBar.appendChild(hb);
      });
      toolbar.appendChild(hintBar);

      if (st.hintStep >= 1) {
        toolbar.appendChild(el("div", { "class": "rc-hint-box" }, [
          el("strong", {}, ["Hint 1 — Question Demand: "]), pilot.question_demand,
          (pilot.critical_clues && pilot.critical_clues.length) ? el("div", { "class": "subtle" }, ["Clues: " + pilot.critical_clues.join(" · ")]) : null
        ]));
      }
      if (st.hintStep >= 2) {
        toolbar.appendChild(el("div", { "class": "rc-hint-box" }, [
          el("strong", {}, ["Hint 2 — Concept Cue: "]), pilot.governing_principle
        ]));
      }
      if (st.hintStep >= 3) {
        toolbar.appendChild(el("div", { "class": "rc-hint-box" }, [
          el("strong", {}, ["Hint 3 — Elimination Method: "]), pilot.fast_safe_method
        ]));
      }
    } else {
      toolbar.appendChild(el("div", { "class": "rc-fallback-note" }, [
        "Not yet audited for option-by-option elimination — Stem Lock, cue highlighting, strike-through, and confidence rating remain active."
      ]));
    }

    if (optsWrap && optsWrap.parentNode === card) {
      card.insertBefore(toolbar, optsWrap);
    } else {
      card.appendChild(toolbar);
    }

    /* Post-answer or Step 4: Separated Truth Display + Full 9-Part Breakdown + Error Taxonomy */
    if (p.answered && st.confidence) {
      var tagNote = (p.correct && st.confidence === "Low")
        ? "FRAGILE GUESS (Low confidence on right answer) \u2014 NOT mastered; scheduled +24h retest."
        : ("Confidence recorded: " + st.confidence);
      var fb = card.querySelector(".feedback");
      if (fb) fb.appendChild(el("span", { "class": "rc-badge" + ((p.correct && st.confidence === "Low") ? " conflict" : ""), style: "margin-left:8px;" }, [tagNote]));
    }

    if (p.answered && window.PYQ_TELEMETRY && ctx.toggleError) {
      var errDetails = el("details", { "class": "rc-breakdown" }, [
        el("summary", { style: "cursor:pointer;font-weight:700;" }, ["Tag error cause(s) for Micro-Drills (16 canonical categories)"])
      ]);
      var errGrid = el("div", { "class": "tel-err-chips" }, []);
      window.PYQ_TELEMETRY.ERROR_CATEGORIES.forEach(function (cat) {
        var onFlag = !!st.selectedErrors[cat.id];
        var eb = el("button", { "class": "btn sm" + (onFlag ? " primary" : ""), type: "button" }, [cat.label]);
        on(eb, "click", function () {
          st.selectedErrors[cat.id] = !st.selectedErrors[cat.id];
          ctx.toggleError(id, cat.id);
          ctx.refreshCard(id);
        });
        errGrid.appendChild(eb);
      });
      errDetails.appendChild(errGrid);
      card.appendChild(errDetails);
    }

    if (pilot && (p.answered || st.hintStep >= 4)) {
      card.appendChild(buildFullBreakdown(ctx, q, pilot));
    } else if (!pilot && p.answered) {
      card.appendChild(buildTruthPanels(ctx, q, null));
    }
  }

  window.PYQ_REASONING_COACH = {
    isEnabled: function () { return enabled; },
    setEnabled: function (v) { enabled = !!v; },
    getPilotIds: function () { return pilotIds.slice(); },
    hasPilot: function (id) { return !!pilotById[id]; },
    isLoaded: function () { return pilotLoadState === "loaded"; },
    ensurePilotLoaded: ensurePilotLoaded,
    getTimingAndMeta: function (id) {
      var st = getCardState(id);
      if (st.solveStartTs) {
        st.solvingMs += Math.max(0, Date.now() - st.solveStartTs);
        st.solveStartTs = null;
      } else if (st.stemStartTs && !st.unlocked) {
        st.readingMs += Math.max(0, Date.now() - st.stemStartTs);
        st.stemStartTs = null;
      }
      var elim = Object.keys(st.eliminated).filter(function (k) { return !!st.eliminated[k]; });
      return {
        reading_ms: Math.round(st.readingMs),
        solving_ms: Math.round(st.solvingMs),
        confidence: st.confidence ? st.confidence.toLowerCase() : null,
        eliminated_options: elim
      };
    },
    decorateCard: decorateCard
  };
})();
