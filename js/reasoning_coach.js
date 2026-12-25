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

  /* ---- Phase: Auto-Hint Ladder (pure, ES5, zero-leak, <1 ms/card) ---- */
  var AUTO_INN_STEMS = [
    { stem: "-azole", rx: /\w+azole\b/i, cls: "4-Class Look-Alike Trap (antifungals / nitroimidazoles / PPIs / antithyroid or anthelmintic)" },
    { stem: "-cillin", rx: /\w+cillin\b/i, cls: "Penicillins (β-lactam cell-wall inhibitors)" },
    { stem: "-olol", rx: /\w+olol\b/i, cls: "Beta-adrenergic blockers (check β1-selective vs non-selective)" },
    { stem: "-caine", rx: /\w+caine\b/i, cls: "Local anesthetics (ester 1 'i' vs amide 2 'i's)" },
    { stem: "-pril", rx: /\w+pril\b/i, cls: "ACE inhibitors (check prodrug vs active, cough/K+/pregnancy)" },
    { stem: "-pam/-lam", rx: /\w+(?:pam|lam)\b/i, cls: "Benzodiazepines (GABA-A modulators; check LOT liver safety)" },
    { stem: "-tidine", rx: /\w+tidine\b/i, cls: "H2-receptor antagonists (check CYP-inhibiting member)" },
    { stem: "-dipine", rx: /\w+dipine\b/i, cls: "Dihydropyridine CCBs (vascular-selective)" },
    { stem: "-vir", rx: /\w+vir\b/i, cls: "Antivirals (check sub-stem: -ciclovir/-navir/-tegravir)" },
    { stem: "-floxacin", rx: /\w+floxacin\b/i, cls: "Fluoroquinolones (DNA gyrase/topoisomerase; cation chelation)" },
    { stem: "-statin", rx: /\w+statin\b/i, cls: "HMG-CoA reductase inhibitors (watch non-HMG-CoA polyene look-alikes!)" },
    { stem: "-prazole", rx: /\w+prazole\b/i, cls: "Proton pump inhibitors (H+/K+-ATPase; check CYP2C19)" },
    { stem: "-sartan", rx: /\w+sartan\b/i, cls: "Angiotensin II receptor blockers (ARBs)" },
    { stem: "-mab", rx: /\w+mab\b/i, cls: "Monoclonal antibodies (-omab/-ximab/-zumab/-umab)" }
  ];

  var AUTO_MTF_PAIR_RE = /(?:^|[,;&\s]|and\s+)(?:\(?\s*(P|Q|R|S|T|IV|III|II|I|V|iv|iii|ii|i|v|[1-5]|[A-Ea-e])\s*\)?)\s*(?:[-\u2013\u2014:=]\s*|\(\s*|\[\s*|\s+\(\s*)(?:\(\s*|\[\s*)?(IV|III|II|I|V|iv|iii|ii|i|v|[1-5]|[A-Za-z]{1,2})(?:\s*[\)\]])?/g;
  var AUTO_MTF_POS_RE = /\(\s*(IV|III|II|I|V|iv|iii|ii|i|v|[1-5]|[A-Ea-e])\s*\)/g;
  var AUTO_MTF_POS_FULL = /^(?:\s*\(\s*(?:IV|III|II|I|V|iv|iii|ii|i|v|[1-5]|[A-Ea-e])\s*\)\s*[,; ]*){3,5}$/;

  function escapeRx(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function parseMtfOptionES5(text) {
    var raw = String(text || "").trim();
    if (!raw || raw.length > 85) return null;
    var cleaned = raw.replace(/^\([a-dA-D]\)\s*/, "").replace(/[\u2013\u2014]/g, "-").replace(/;/g, ",");
    if (AUTO_MTF_POS_FULL.test(cleaned)) {
      var toks = [], pm;
      AUTO_MTF_POS_RE.lastIndex = 0;
      while ((pm = AUTO_MTF_POS_RE.exec(cleaned)) !== null) toks.push(pm[1].toUpperCase());
      if (toks.length >= 3 && toks.length <= 5) {
        var outP = {};
        for (var i = 0; i < toks.length; i++) outP[String(i + 1)] = toks[i];
        return outP;
      }
    }
    if (/^(?:iv|iii|ii|i|v|[1-5])\s*,\s*B\s*[-:=]/i.test(cleaned)) cleaned = "A-" + cleaned;
    var pairs = {}, count = 0, m;
    AUTO_MTF_PAIR_RE.lastIndex = 0;
    while ((m = AUTO_MTF_PAIR_RE.exec(cleaned)) !== null) {
      var k = m[1].toUpperCase();
      if (!pairs[k]) count++;
      pairs[k] = m[2].toUpperCase();
    }
    return (count >= 3 && count <= 5) ? pairs : null;
  }

  function analyzeMtfMatrix(q) {
    var letters = ["A", "B", "C", "D"];
    var mats = [], i, keyStr = null;
    for (i = 0; i < 4; i++) {
      var p = parseMtfOptionES5(q[letters[i]]);
      if (!p) return null;
      var ks = Object.keys(p).sort().join(",");
      if (keyStr === null) keyStr = ks;
      else if (ks !== keyStr) return null;
      mats.push(p);
    }
    var keys = keyStr.split(",");
    var goldenKeys = [];
    var allVals = {};
    for (i = 0; i < keys.length; i++) {
      var k = keys[i], seenV = {}, uniq = 0;
      for (var j = 0; j < 4; j++) {
        var v = mats[j][k];
        if (!seenV[v]) { seenV[v] = 1; uniq++; }
        allVals[v] = 1;
      }
      if (uniq === 4) goldenKeys.push(k);
    }
    var asym = Object.keys(allVals).length > keys.length;
    var hasSwapTwin = false;
    for (var a = 0; a < 4 && !hasSwapTwin; a++) {
      for (var b = a + 1; b < 4 && !hasSwapTwin; b++) {
        var diffs = [];
        for (var d = 0; d < keys.length; d++) {
          if (mats[a][keys[d]] !== mats[b][keys[d]]) diffs.push(keys[d]);
        }
        if (diffs.length === 2 && mats[a][diffs[0]] === mats[b][diffs[1]] && mats[a][diffs[1]] === mats[b][diffs[0]]) {
          hasSwapTwin = true;
        }
      }
    }
    return { keys: keys, goldenKeys: goldenKeys, asym: asym, hasSwapTwin: hasSwapTwin };
  }

  function redactAnswer(text, q) {
    var s = String(text || "").replace(/\s+/g, " ").trim();
    if (!s) return "";
    // Remove explicit letter/option announcements
    s = s.replace(/\b(?:correct\s+)?(?:answer|ans\.?|option|key)\s*(?:is|:|-|=)?\s*\(?[A-D]\)?(?:\b|[).:])/gi, "[___]");
    s = s.replace(/\boption\s*\(?[A-D]\)?/gi, "option [___]");
    // Redact exact winning option text (>= 4 chars) case-insensitively
    var ans = q && q.answer;
    var winText = (ans && q[ans]) ? String(q[ans]).trim() : "";
    if (winText.length >= 4) {
      var rx = new RegExp(escapeRx(winText), "gi");
      s = s.replace(rx, "[___]");
      // Also redact stripped version without trailing period/parens
      var stripped = winText.replace(/[.,;:)(\]]+$/g, "").trim();
      if (stripped.length >= 4 && stripped !== winText) {
        s = s.replace(new RegExp(escapeRx(stripped), "gi"), "[___]");
      }
    }
    return s;
  }

  function buildAutoHintLadder(q) {
    q = q || {};
    var stem = String(q.question || "").trim();
    var optList = [String(q.A || ""), String(q.B || ""), String(q.C || ""), String(q.D || "")];
    var optsJoined = optList.join(" ");
    var flags = Array.isArray(q.flags) ? q.flags : [];

    // --- Step 1: Stem & Framing Trap Cue ---
    var s1Parts = [];
    var mtfInfo = analyzeMtfMatrix(q);
    if (mtfInfo) {
      if (mtfInfo.goldenKeys.length) {
        s1Parts.push("Golden Column found on row [" + mtfInfo.goldenKeys[0] + "] — all 4 options disagree on [" + mtfInfo.goldenKeys[0] + "]. Solve ONLY [" + mtfInfo.goldenKeys[0] + "] first to lock the answer.");
      } else {
        s1Parts.push("Match-the-Following matrix detected (" + mtfInfo.keys.join(", ") + ") — scan options vertically to eliminate 2–3 codes with one anchor pair.");
      }
      if (mtfInfo.asym) s1Parts.push("Column II has extra decoys (4\u00d75 asymmetric) — leftover matching fails; verify pairs explicitly.");
      if (mtfInfo.hasSwapTwin) s1Parts.push("Two options form a Swap-Pair near-twin (differ on 2 swapped items) — break the tie on those exact 2 rows.");
    }
    if (/\b(NOT|EXCEPT|INCORRECT|FALSE|UNTRUE|MISMATCHED|NOT\s+CORRECTLY\s+MATCHED|INCORRECTLY\s+MATCHED)\b/.test(stem)) {
      s1Parts.push("Negative inversion stem — mark the 3 TRUE options first and strike them out; the lone survivor is your answer.");
    }
    if (/(assertion[\s\[:\-].*reason[\s\[:\-]|statement\s*(?:i|1)\b.*statement\s*(?:ii|2)\b)/is.test(stem)) {
      s1Parts.push("Evaluate Assertion/Statement I truth first, then Reason/II independently, then test the 'because' link. Re-read exact A/B/C/D wording (some exams swap standard codes).");
    }
    var unitMatches = stem.match(/\b\d+(?:\.\d+)?\s*(?:mg\/kg|mg|gm?|grams?|mL|ml|L|kg|mcg|\u00b5g|m\u00b2|m2|%\s*w\/v|%\s*v\/v)\b/gi);
    if (unitMatches && unitMatches.length) {
      var uUniq = [], uSeen = {};
      for (var ui = 0; ui < unitMatches.length; ui++) {
        var u = unitMatches[ui].trim();
        if (!uSeen[u.toLowerCase()]) { uSeen[u.toLowerCase()] = 1; uUniq.push(u); }
      }
      s1Parts.push("Calculation / unit cues detected (" + uUniq.slice(0, 5).join(", ") + "). Normalize all units (g \u2194 mg, L \u2194 mL) before computing.");
    }
    var constraints = [];
    if (/\bpregnant|pregnancy|lactat/i.test(stem)) constraints.push("pregnancy/lactation");
    if (/\bpediatric|child|infant|neonat/i.test(stem)) constraints.push("pediatric");
    if (/\brenal|kidney|gfr\b/i.test(stem)) constraints.push("renal");
    if (/\bhepatic|liver|cirrhosis/i.test(stem)) constraints.push("hepatic");
    if (/\bantidote|poisoning|overdose/i.test(stem)) constraints.push("antidote/poisoning");
    if (/\bdrug\s+of\s+choice|first[- ]?line|most\s+appropriate/i.test(stem)) constraints.push("drug of choice/first-line");
    if (/\bcontraindicat|caution|avoid/i.test(stem)) constraints.push("contraindication/caution");
    if (/\bschedule\s+[a-z0-9]{1,3}|form\s+\d|act\b|rules?\b|ndps\b/i.test(stem)) constraints.push("law/schedule/act");
    if (constraints.length) {
      s1Parts.push("Key constraint(s) found: " + constraints.join(", ") + " — veto any option violating them.");
    }
    if (!s1Parts.length) {
      var subj = q.subject || "Pharmacy";
      var demand = /\b(mechanism|inhibits?|blocks?|receptor|enzyme)\b/i.test(stem)
        ? "mechanism/principle"
        : (/\b(class|belongs?|derivative|category|family)\b/i.test(stem) ? "classification" : "direct recall");
      s1Parts.push("Subject: " + subj + " · Stem demand looks like " + demand + ". Identify the core subject concept before reading options.");
    }
    var step1 = s1Parts.join(" ");

    // --- Step 2: Option & INN Drug-Stem Scanner ---
    var s2Parts = [];
    var stemHits = [], stemCounts = {};
    for (var si = 0; si < AUTO_INN_STEMS.length; si++) {
      var stDef = AUTO_INN_STEMS[si];
      var cnt = 0;
      for (var oi = 0; oi < 4; oi++) if (stDef.rx.test(optList[oi])) cnt++;
      if (cnt > 0) {
        stemHits.push(stDef.stem + " (" + cnt + " opt" + (cnt > 1 ? "s" : "") + ": " + stDef.cls + ")");
        stemCounts[stDef.stem] = cnt;
      }
    }
    if (stemHits.length) {
      s2Parts.push("INN drug stem(s) in options: " + stemHits.slice(0, 3).join("; ") + ".");
      for (var sk in stemCounts) {
        if (stemCounts.hasOwnProperty(sk) && stemCounts[sk] === 3) {
          s2Parts.push("Odd-one-out cue: 3 options share '" + sk + "' while 1 differs — check whether the stem asks for a class member or an exception.");
          break;
        }
      }
    }
    if (/\ball\s+(?:of\s+)?the\s+above\b/i.test(optsJoined)) {
      s2Parts.push("Catch-all ('all listed') option present — verify at least 2 options independently (1 false eliminates it).");
    }
    if (/\bnone\s+(?:of\s+)?the\s+above\b/i.test(optsJoined)) {
      s2Parts.push("Exclusion ('none listed') option present — verify all 3 others first (historically keyed in only 4.4% of clean PYQs; never guess it out of uncertainty).");
    }
    if (/\bboth\s+(?:(?:a|i|1)\s*(?:and|&)\s*(?:b|ii|2)|b\s*(?:and|&)\s*c)\b/i.test(optsJoined)) {
      s2Parts.push("Paired-choice ('both') option present — test each paired item independently as T/F.");
    }
    // Detect unit-scale differences across options (mg vs g vs mcg)
    var hasMg = /\b\d+(?:\.\d+)?\s*mg\b/i.test(optsJoined);
    var hasG = /\b\d+(?:\.\d+)?\s*(?:gm?|grams?)\b/i.test(optsJoined);
    var hasMcg = /\b\d+(?:\.\d+)?\s*(?:mcg|\u00b5g|ug)\b/i.test(optsJoined);
    if ((hasMg && hasG) || (hasMg && hasMcg) || (hasG && hasMcg)) {
      s2Parts.push("Unit-scale trap: options mix mg / g / mcg (1000\u00d7 differences) — double-check decimal place and unit conversion.");
    }
    if (!s2Parts.length) {
      s2Parts.push("Use the Strike toggle to eliminate 2 clearly unrelated options before making your final choice.");
    }
    var step2 = s2Parts.join(" ");

    // --- Step 3: Redacted Concept Anchor ---
    var s3Parts = [];
    if (flags.indexOf("KEY_MISMATCH") !== -1) {
      s3Parts.push("\u26A0\uFE0F Flagged KEY_MISMATCH \u2014 check primary textbook/key before trusting the scraped answer.");
    }
    var expRaw = String(q.explanation || "").trim();
    if (expRaw) {
      // Pick first substantive sentence (skip pure "Answer: B" headers)
      var lines = expRaw.split(/[\n\r]+/).map(function (x) { return x.replace(/^[\s\u2022\-\*\u00b7q\u00a8]+/, "").trim(); }).filter(function (x) {
        return x.length >= 18 && !/^(?:answer|ans|option|correct)\s*[:\-]?\s*[A-D]\.?$/i.test(x);
      });
      var cueSrc = lines.length ? lines[0] : expRaw;
      // Take up to first sentence boundary if long
      var sentEnd = cueSrc.search(/[.!?]\s/);
      if (sentEnd >= 25 && sentEnd < 180) cueSrc = cueSrc.slice(0, sentEnd + 1);
      if (cueSrc.length > 170) cueSrc = cueSrc.slice(0, 167) + "...";
      var redacted = redactAnswer(cueSrc, q);
      // Extra paranoia: ensure winning option (>=4 chars) never slips through after truncation
      var winVal = (q.answer && q[q.answer]) ? String(q[q.answer]).trim() : "";
      if (winVal.length >= 4 && redacted.toLowerCase().indexOf(winVal.toLowerCase()) !== -1) {
        redacted = redacted.replace(new RegExp(escapeRx(winVal), "gi"), "[___]");
      }
      s3Parts.push("Concept anchor (redacted): " + redacted);
    } else {
      s3Parts.push("No source explanation on file. Recall core " + (q.subject || "pharmacy") + " principles matching the stem clues before committing.");
    }
    var step3 = s3Parts.join(" ");

    // --- Step 4: Unlock & Verify ---
    var step4 = "Commit your answer and confidence rating (High / Medium / Low) to unlock the 4-layer truth panel: Official/Scraped Key, Independently Verified status, Source Explanation, and Local Fix.";

    return {
      source: "auto_rule_based",
      badge: "Auto-Coach \u00b7 Rule-Based",
      steps: [step1, step2, step3, step4]
    };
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
        pilot ? ("Curated Pilot \u00b7 " + pilot.archetype.replace(/_/g, " ")) : "Auto-Coach \u00b7 Rule-Based"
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
        el("span", { "class": "subtle", style: "font-weight:700;" }, ["Hint ladder (Curated Pilot):"])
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
      var autoLadder = buildAutoHintLadder(q);
      var aHintBar = el("div", { "class": "rc-hint-bar" }, [
        el("span", { "class": "subtle", style: "font-weight:700;" }, ["Hint ladder:"]),
        el("span", { "class": "rc-badge" }, [autoLadder.badge])
      ]);
      var aSteps = [
        [1, "1. Framing Cue"],
        [2, "2. Option & Stem Scan"],
        [3, "3. Concept Anchor"],
        [4, "4. Unlock & Verify"]
      ];
      aSteps.forEach(function (pair) {
        var ahb = el("button", {
          "class": "btn sm" + (st.hintStep >= pair[0] ? " primary" : ""),
          type: "button"
        }, [pair[1]]);
        on(ahb, "click", function () {
          st.hintStep = (st.hintStep === pair[0]) ? pair[0] - 1 : pair[0];
          ctx.refreshCard(id);
        });
        aHintBar.appendChild(ahb);
      });
      toolbar.appendChild(aHintBar);

      if (st.hintStep >= 1) {
        toolbar.appendChild(el("div", { "class": "rc-hint-box" }, [
          el("strong", {}, ["Hint 1 — Stem & Framing Trap: "]), autoLadder.steps[0]
        ]));
      }
      if (st.hintStep >= 2) {
        toolbar.appendChild(el("div", { "class": "rc-hint-box" }, [
          el("strong", {}, ["Hint 2 — Option & INN Stem Scan: "]), autoLadder.steps[1]
        ]));
      }
      if (st.hintStep >= 3) {
        toolbar.appendChild(el("div", { "class": "rc-hint-box" }, [
          el("strong", {}, ["Hint 3 — Redacted Concept Anchor: "]), autoLadder.steps[2]
        ]));
      }
      if (st.hintStep >= 4) {
        toolbar.appendChild(el("div", { "class": "rc-hint-box" }, [
          el("strong", {}, ["Hint 4 — Commit & Verify: "]), autoLadder.steps[3]
        ]));
      }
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
    buildAutoHintLadder: buildAutoHintLadder,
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
