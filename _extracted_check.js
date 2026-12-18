

"use strict";
window.onerror = function (message, source, lineno, colno, error) {
  try {
    var box = document.createElement("div");
    box.className = "toast";
    box.setAttribute("role", "status");
    var detail = String(message || "Unknown error") + " (line " + lineno + ")";
    box.textContent = "\u26A0\uFE0F " + detail + " \u2014 your saved progress is safe.";
    box.style.maxWidth = "440px";
    var wrap = document.getElementById("toast-wrap");
    if (wrap) { wrap.appendChild(box); setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 9000); }
  } catch (e2) { /* no-op: even the error banner failed, nothing further we can safely do */ }
  return true; // suppress the browser's default uncaught-error console reporting
};
window.addEventListener("unhandledrejection", function (ev) {
  try { ev.preventDefault(); } catch (e2) { /* no-op */ }
});
/* =========================================================================
   Pharmacist PYQ Project — single-file offline practice app
   All data embedded. Zero network requests at runtime.
   ========================================================================= */

/* ---------------- data load ---------------- */
var PYQ_DATA = [];
var PYQ_META = { exam_folders: [], subjects: [], tests: [], count: 0 };
var PYQ_BY_ID = Object.create(null);
var PYQ_LOAD_ERROR = null;
(function loadData(){
  try {
    var dEl = document.getElementById("pyq-data-json");
    var mEl = document.getElementById("pyq-meta-json");
    if (!dEl) throw new Error("The question-data block (#pyq-data-json) was not found in this page — the file may be corrupted or incompletely downloaded.");
    if (!mEl) throw new Error("The metadata block (#pyq-meta-json) was not found in this page — the file may be corrupted or incompletely downloaded.");
    PYQ_DATA = JSON.parse(dEl.textContent);
    PYQ_META = JSON.parse(mEl.textContent);
    if (!Array.isArray(PYQ_DATA) || !PYQ_DATA.length) throw new Error("The question data parsed, but it is empty or not a list (" + (Array.isArray(PYQ_DATA) ? PYQ_DATA.length + " items" : typeof PYQ_DATA) + ").");
  } catch (e) {
    PYQ_DATA = []; PYQ_META = { exam_folders: [], subjects: [], tests: [], count: 0 };
    PYQ_LOAD_ERROR = (e && e.message) ? e.message : String(e);
  }
  for (var i = 0; i < PYQ_DATA.length; i++) PYQ_BY_ID[PYQ_DATA[i].id] = PYQ_DATA[i];
})();

var REVIEW_FLAGS = ["KEY_MISMATCH", "ANSWER_KEY_NOT_IN_OPTIONS", "WRONG_EXPLANATION", "MISSING_DATA"];
var ALL_FLAGS = ["KEY_MISMATCH","WRONG_EXPLANATION","NO_TEXT_EXPLANATION","REFERENCE_ONLY","MISSING_DATA",
  "DUPLICATE_QUESTION","BAD_TEST_NAME","ANSWER_KEY_NOT_IN_OPTIONS","FEWER_THAN_2_OPTIONS","EMPTY_QUESTION",
  "MISSING_OPTION","DUPLICATE_OPTION_TEXT","SPLIT_TEST_ID","DUPLICATE_QUESTION_UNFLAGGED"];

/* ---------------- safe storage wrapper (bug #1, #3) ---------------- */
var Store = (function () {
  var mem = {};
  var ok = true;
  var warned = false;
  try {
    var t = "__pyq_store_test__";
    localStorage.setItem(t, "1");
    localStorage.removeItem(t);
  } catch (e) { ok = false; }

  function warnOnce(msg) {
    if (!warned) { warned = true; toast(msg || "\u26A0\uFE0F Local storage is unavailable in this browser/mode. Your progress will only be kept for this tab session \u2014 export a backup before closing.", 5200); }
  }
  function get(key, fallback) {
    if (mem.hasOwnProperty(key)) return mem[key];
    if (!ok) return fallback;
    try {
      var raw = localStorage.getItem(key);
      var val = raw ? JSON.parse(raw) : fallback;
      mem[key] = val;
      return val;
    } catch (e) { return fallback; }
  }
  function set(key, value) {
    mem[key] = value;
    if (!ok) { warnOnce(); return false; }
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      ok = false;
      warnOnce("\u26A0\uFE0F Could not save to local storage (storage may be full or in private mode). Your latest change is kept only for this tab \u2014 export a backup soon.");
      return false;
    }
  }
  function isHealthy() { return ok; }
  return { get: get, set: set, isHealthy: isHealthy };
})();

/* ---------------- dom helpers ---------------- */
function $(sel, root) { try { return (root || document).querySelector(sel); } catch (e) { return null; } }
function $$(sel, root) { try { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); } catch (e) { return []; } }
function on(elm, evt, fn) { if (elm) elm.addEventListener(evt, fn); }
function el(tag, attrs, children) {
  var node = document.createElement(tag);
  if (attrs) for (var k in attrs) {
    if (!attrs.hasOwnProperty(k)) continue;
    var v = attrs[k];
    if (k === "class") node.className = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.indexOf("on") === 0 && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) node.setAttribute(k, v);
  }
  (children || []).forEach(function (c) {
    if (c === null || c === undefined) return;
    node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  });
  return node;
}
function esc(s) {
  if (s === null || s === undefined) return "";
  return String(s).replace(/[&<>"']/g, function (c) {
    return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
  });
}
function shuffleArr(arr) {
  var a = arr.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}
function debounce(fn, ms) {
  var t;
  return function () {
    var args = arguments;
    clearTimeout(t);
    t = setTimeout(function () { fn.apply(null, args); }, ms);
  };
}
function toast(msg, ms) {
  var wrap = $("#toast-wrap");
  if (!wrap) { return; }
  var box = el("div", { class: "toast", role: "status" }, [msg]);
  wrap.appendChild(box);
  setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, ms || 3000);
}
function openExternal(url) {
  try {
    var a = document.createElement("a");
    a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (e) { /* no-op */ }
}
function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
  } else { fallbackCopy(text); }
}
function fallbackCopy(text) {
  try {
    var ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.left = "-9999px";
    document.body.appendChild(ta); ta.focus(); ta.select();
    document.execCommand("copy");
    ta.remove();
  } catch (e) { /* clipboard unavailable, ignore */ }
}
function downloadBlob(filename, content, mime) {
  try {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = el("a", { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
    return true;
  } catch (e) {
    toast("\u26A0\uFE0F Download failed in this browser: " + (e && e.message ? e.message : "unknown error"));
    return false;
  }
}
function toCSV(rows, headers) {
  function esc1(v) {
    v = (v === undefined || v === null) ? "" : String(v);
    if (/[",\n]/.test(v)) v = '"' + v.replace(/"/g, '""') + '"';
    return v;
  }
  var lines = [headers.map(esc1).join(",")];
  rows.forEach(function (r) { lines.push(headers.map(function (h) { return esc1(r[h]); }).join(",")); });
  return "\uFEFF" + lines.join("\r\n");
}


/* ---------------- persisted state (bug #2 schema validation, bug #3 bestStreak) ---------------- */
var LS = {
  progress: "pyq_progress_v2", fixes: "pyq_fixes_v2", history: "pyq_history_v2",
  prefs: "pyq_prefs_v2", notes: "pyq_notes_v2", userFlags: "pyq_userflags_v2", streaks: "pyq_streaks_v2"
};

function isPlainObject(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }

var progress = sanitizeProgress(Store.get(LS.progress, {}));
var fixes = sanitizeFixes(Store.get(LS.fixes, {}));
var quizHistory = sanitizeHistory(Store.get(LS.history, []));
var notes = sanitizeNotes(Store.get(LS.notes, {}));
var userFlags = sanitizeUserFlags(Store.get(LS.userFlags, {}));
var prefs = Object.assign({ theme: null, fontScale: 1, autoAdvance: false }, sanitizePrefs(Store.get(LS.prefs, {})));
var streaks = Object.assign({ streak: 0, bestStreak: 0 }, sanitizeStreaks(Store.get(LS.streaks, {})));

function sanitizeProgress(obj) {
  if (!isPlainObject(obj)) return {};
  var out = {};
  for (var k in obj) {
    if (!obj.hasOwnProperty(k)) continue;
    var p = obj[k];
    if (!isPlainObject(p)) continue;
    out[k] = {
      selected: (typeof p.selected === "string" || p.selected === null) ? p.selected : null,
      answered: !!p.answered,
      correct: (typeof p.correct === "boolean") ? p.correct : null,
      bookmarked: !!p.bookmarked
    };
  }
  return out;
}
function sanitizeFixes(obj) {
  if (!isPlainObject(obj)) return {};
  var out = {};
  var allowed = ["answer", "explanation", "A", "B", "C", "D", "question"];
  for (var k in obj) {
    if (!obj.hasOwnProperty(k)) continue;
    var f = obj[k];
    if (!isPlainObject(f)) continue;
    var clean = {};
    allowed.forEach(function (fld) { if (typeof f[fld] === "string") clean[fld] = f[fld]; });
    if (Object.keys(clean).length) out[k] = clean;
  }
  return out;
}
function sanitizeHistory(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.filter(function (h) {
    return isPlainObject(h) && typeof h.date === "string" &&
      typeof h.total === "number" && typeof h.correct === "number" &&
      typeof h.wrong === "number" && typeof h.unanswered === "number" && typeof h.score === "number";
  }).map(function (h) {
    return {
      date: h.date, total: h.total, correct: h.correct, wrong: h.wrong,
      unanswered: h.unanswered, score: h.score,
      examFolder: typeof h.examFolder === "string" ? h.examFolder : "",
      subjectBreakdown: isPlainObject(h.subjectBreakdown) ? h.subjectBreakdown : {}
    };
  });
}
function sanitizeNotes(obj) {
  if (!isPlainObject(obj)) return {};
  var out = {};
  for (var k in obj) { if (obj.hasOwnProperty(k) && typeof obj[k] === "string") out[k] = obj[k]; }
  return out;
}
function sanitizeUserFlags(obj) {
  if (!isPlainObject(obj)) return {};
  var out = {};
  for (var k in obj) {
    if (!obj.hasOwnProperty(k)) continue;
    var f = obj[k];
    if (isPlainObject(f) && typeof f.text === "string") out[k] = { text: f.text, date: typeof f.date === "string" ? f.date : new Date().toISOString() };
  }
  return out;
}
function sanitizePrefs(obj) {
  if (!isPlainObject(obj)) return {};
  var out = {};
  if (obj.theme === "dark" || obj.theme === "light") out.theme = obj.theme;
  if (typeof obj.fontScale === "number" && obj.fontScale >= 0.8 && obj.fontScale <= 1.6) out.fontScale = obj.fontScale;
  if (typeof obj.autoAdvance === "boolean") out.autoAdvance = obj.autoAdvance;
  return out;
}
function sanitizeStreaks(obj) {
  if (!isPlainObject(obj)) return {};
  var out = {};
  if (typeof obj.streak === "number" && obj.streak >= 0) out.streak = obj.streak;
  if (typeof obj.bestStreak === "number" && obj.bestStreak >= 0) out.bestStreak = obj.bestStreak;
  return out;
}

function saveProgress() { Store.set(LS.progress, progress); }
function saveFixes() { Store.set(LS.fixes, fixes); }
function saveHistory() { Store.set(LS.history, quizHistory); }
function saveNotes() { Store.set(LS.notes, notes); }
function saveUserFlags() { Store.set(LS.userFlags, userFlags); }
function savePrefs() { Store.set(LS.prefs, prefs); }
function saveStreaks() { Store.set(LS.streaks, streaks); }

function ensureProg(id) {
  if (!progress[id]) progress[id] = { selected: null, answered: false, correct: null, bookmarked: false };
  return progress[id];
}

/* ---------------- getQ: merge local fix over base record (bug #4: always null-checked by callers) ---------------- */
function getQ(id) {
  var base = PYQ_BY_ID[id];
  if (!base) return null;
  var fx = fixes[id];
  return fx ? Object.assign({}, base, fx) : base;
}
function hasReviewFlag(q) {
  if (!q || !q.flags || !q.flags.length) return false;
  for (var i = 0; i < q.flags.length; i++) if (REVIEW_FLAGS.indexOf(q.flags[i]) !== -1) return true;
  return false;
}
/* ---------------- breadcrumb: subject / exam / test (deepest topic data the dataset has) ---------------- */
function breadcrumbNode(q) {
  if (!q) return null;
  var parts = [q.subject, q.exam_folder, q.test].filter(Boolean);
  if (!parts.length) return null;
  var wrap = el("div", { class: "breadcrumb" });
  parts.forEach(function (p, i) {
    if (i > 0) wrap.appendChild(el("span", { class: "bc-sep", "aria-hidden": "true" }, ["\u203a"]));
    wrap.appendChild(el("span", { class: "bc-item" }, [p]));
  });
  return wrap;
}

/* ---------------- backup export / import with schema validation (bug #2) ---------------- */
function buildBackupPayload() {
  return {
    schema: "pyq-backup-v2",
    exportedAt: new Date().toISOString(),
    progress: progress, fixes: fixes, history: quizHistory, notes: notes,
    userFlags: userFlags, prefs: prefs, streaks: streaks
  };
}
function validateBackupShape(obj) {
  var errors = [];
  if (!isPlainObject(obj)) { errors.push("File is not a JSON object."); return errors; }
  if (obj.schema !== "pyq-backup-v2" && obj.schema !== "pyq-backup-v1") errors.push("Unrecognized or missing \"schema\" field.");
  if (obj.progress !== undefined && !isPlainObject(obj.progress)) errors.push('"progress" must be an object.');
  if (obj.fixes !== undefined && !isPlainObject(obj.fixes)) errors.push('"fixes" must be an object.');
  if (obj.history !== undefined && !Array.isArray(obj.history)) errors.push('"history" must be an array.');
  if (obj.notes !== undefined && !isPlainObject(obj.notes)) errors.push('"notes" must be an object.');
  if (obj.prefs !== undefined && !isPlainObject(obj.prefs)) errors.push('"prefs" must be an object.');
  if (obj.userFlags !== undefined && !isPlainObject(obj.userFlags)) errors.push('"userFlags" must be an object.');
  if (obj.streaks !== undefined && !isPlainObject(obj.streaks)) errors.push('"streaks" must be an object.');
  return errors;
}
function importBackup(obj) {
  var errors = validateBackupShape(obj);
  if (errors.length) return { ok: false, errors: errors };
  progress = sanitizeProgress(obj.progress || {});
  fixes = sanitizeFixes(obj.fixes || {});
  quizHistory = sanitizeHistory(obj.history || []);
  notes = sanitizeNotes(obj.notes || {});
  userFlags = sanitizeUserFlags(obj.userFlags || {});
  prefs = Object.assign({ theme: null, fontScale: 1, autoAdvance: false }, sanitizePrefs(obj.prefs || {}));
  streaks = Object.assign({ streak: 0, bestStreak: 0 }, sanitizeStreaks(obj.streaks || {}));
  saveProgress(); saveFixes(); saveHistory(); saveNotes(); saveUserFlags(); savePrefs(); saveStreaks();
  return { ok: true, errors: [] };
}


/* ---------------- theme (prefers-color-scheme default, persisted after manual toggle) ---------------- */
function systemPrefersDark() {
  try { return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches; } catch (e) { return false; }
}
function currentTheme() { return prefs.theme || (systemPrefersDark() ? "dark" : "light"); }
function applyTheme() {
  var dark = currentTheme() === "dark";
  document.body.classList.toggle("theme-dark", dark);
  var btn = $("#theme-toggle");
  if (btn) btn.innerHTML = dark ? "\u2600\uFE0F" : "\uD83C\uDF19";
  if (btn) btn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
}
on($("#theme-toggle"), "click", function () {
  prefs.theme = currentTheme() === "dark" ? "light" : "dark";
  savePrefs(); applyTheme();
});
try {
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
      if (!prefs.theme) applyTheme();
    });
  }
} catch (e) { /* matchMedia listener unsupported, ignore */ }
applyTheme();

/* ---------------- nav / page switching ---------------- */
var PAGES = ["practice", "mock", "progress", "audit"];
function showPage(name) {
  PAGES.forEach(function (p) {
    var sec = $("#page-" + p);
    if (sec) sec.hidden = (p !== name);
  });
  $$(".nav-btn").forEach(function (b) {
    var active = b.getAttribute("data-page") === name;
    b.classList.toggle("active", active);
    if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  currentPage = name;
  if (name === "progress") renderProgressPage();
  if (name === "audit") renderAuditPage();
  handleExamVisibility();
}
var currentPage = "practice";
$$(".nav-btn").forEach(function (b) {
  on(b, "click", function () { showPage(b.getAttribute("data-page")); });
});

/* ---------------- populate shared filter selects ---------------- */
function fillOptions(sel, values, allLabel) {
  if (!sel) return;
  sel.innerHTML = "";
  sel.appendChild(el("option", { value: "" }, [allLabel]));
  values.forEach(function (v) { sel.appendChild(el("option", { value: v }, [v])); });
}
function fillYearOptions(sel) {
  if (!sel) return;
  sel.innerHTML = "";
  sel.appendChild(el("option", { value: "" }, ["All years"]));
  (PYQ_META.years || []).forEach(function (entry) {
    sel.appendChild(el("option", { value: String(entry.year) }, [entry.year + " (" + entry.count + ")"]));
  });
  var unknownCount = PYQ_META.unknown_year_count || 0;
  if (unknownCount > 0) {
    sel.appendChild(el("option", { value: "unknown" }, ["Unknown year (" + unknownCount + ")"]));
  }
}
function populateFilterSelects() {
  $$(".f-exam").forEach(function (s) { fillOptions(s, PYQ_META.exam_folders, "All exam folders"); });
  $$(".f-subject").forEach(function (s) { fillOptions(s, PYQ_META.subjects, "All subjects"); });
  $$(".f-test").forEach(function (s) { fillOptions(s, PYQ_META.tests, "All test papers"); });
  $$(".f-year").forEach(function (s) { fillYearOptions(s); });
}
populateFilterSelects();

/* ---------------- keyboard shortcut scaffolding ---------------- */
document.addEventListener("keydown", function (e) {
  var tag = (document.activeElement && document.activeElement.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return;
  if (currentPage === "practice") practiceKeyHandler(e);
});


/* ============================= PRACTICE PAGE ============================= */
var practiceState = {
  filteredIds: [], page: 0, pageSize: 60, activeIdx: 0, singleId: null
};

function buildExamChiprow() {
  var row = $("#exam-chiprow");
  if (!row) return;
  row.innerHTML = "";
  var allChip = el("button", { class: "chip active", "data-exam": "", role: "tab", "aria-selected": "true" }, ["All papers"]);
  row.appendChild(allChip);
  PYQ_META.exam_folders.forEach(function (ef) {
    row.appendChild(el("button", { class: "chip", "data-exam": ef, role: "tab", "aria-selected": "false" }, [ef]));
  });
  $$(".chip", row).forEach(function (chip) {
    on(chip, "click", function () {
      $$(".chip", row).forEach(function (c) { c.classList.remove("active"); c.setAttribute("aria-selected", "false"); });
      chip.classList.add("active"); chip.setAttribute("aria-selected", "true");
      var exSel = $("#p-exam");
      if (exSel) exSel.value = chip.getAttribute("data-exam");
      applyPracticeFilters();
    });
  });
}
buildExamChiprow();

function readPracticeFilters() {
  return {
    examFolder: ($("#p-exam") && $("#p-exam").value) || "",
    test: ($("#p-test") && $("#p-test").value) || "",
    subject: ($("#p-subject") && $("#p-subject").value) || "",
    year: ($("#p-year") && $("#p-year").value) || "",
    status: ($("#p-status") && $("#p-status").value) || "all",
    keyword: (($("#p-search") && $("#p-search").value) || "").trim().toLowerCase()
  };
}
function matchesFilters(id, f) {
  var q = getQ(id);
  if (!q) return false;
  if (f.examFolder && q.exam_folder !== f.examFolder) return false;
  if (f.test && q.test !== f.test) return false;
  if (f.subject && q.subject !== f.subject) return false;
  if (f.year === "unknown" && q.year !== null && q.year !== undefined) return false;
  else if (f.year && f.year !== "unknown" && q.year !== parseInt(f.year, 10)) return false;
  var p = progress[id];
  if (f.status === "unattempted" && p && p.answered) return false;
  if (f.status === "wrong" && !(p && p.answered && p.correct === false)) return false;
  if (f.status === "bookmarked" && !(p && p.bookmarked)) return false;
  if (f.status === "flagged" && !(q.flags && q.flags.length)) return false;
  if (f.keyword) {
    var blob = ((q.question || "") + " " + (q.A || "") + " " + (q.B || "") + " " + (q.C || "") + " " + (q.D || "") + " " + (q.explanation || "")).toLowerCase();
    if (blob.indexOf(f.keyword) === -1) return false;
  }
  return true;
}
function computeFilteredIds(f) {
  var ids = [];
  for (var i = 0; i < PYQ_DATA.length; i++) {
    var id = PYQ_DATA[i].id;
    if (matchesFilters(id, f)) ids.push(id);
  }
  return ids;
}
function applyPracticeFilters() {
  practiceState.singleId = null;
  practiceState.filteredIds = computeFilteredIds(readPracticeFilters());
  practiceState.page = 0;
  practiceState.activeIdx = 0;
  renderPracticeList();
}
["#p-exam", "#p-test", "#p-subject", "#p-year", "#p-status"].forEach(function (sel) {
  on($(sel), "change", applyPracticeFilters);
});
on($("#p-search"), "input", debounce(applyPracticeFilters, 250));
on($("#p-reset"), "click", function () {
  ["#p-exam", "#p-test", "#p-subject", "#p-year"].forEach(function (s) { if ($(s)) $(s).value = ""; });
  if ($("#p-status")) $("#p-status").value = "all";
  if ($("#p-search")) $("#p-search").value = "";
  $$(".chip", $("#exam-chiprow")).forEach(function (c, i) { c.classList.toggle("active", i === 0); c.setAttribute("aria-selected", i === 0 ? "true" : "false"); });
  applyPracticeFilters();
});
on($("#p-random15"), "click", function () {
  var f = readPracticeFilters();
  var pool = computeFilteredIds(f);
  practiceState.singleId = null;
  practiceState.filteredIds = shuffleArr(pool).slice(0, 15);
  practiceState.page = 0;
  practiceState.activeIdx = 0;
  renderPracticeList();
  var list = $("#p-list");
  if (list) list.scrollIntoView({ behavior: "smooth", block: "start" });
});

function updatePermalinkHash(id) {
  try { history.replaceState ? null : null; } catch (e) {}
}

/* -------- card rendering shared by Practice / Mock-review -------- */
function buildOptionRow(id, q, letter, mode, selectedLetter) {
  // mode: "practice" (clickable, instant feedback), "readonly" (review, show correct/selected)
  var answered = mode === "practice" ? !!(progress[id] && progress[id].answered) : true;
  var sel = mode === "practice" ? (progress[id] && progress[id].selected) : selectedLetter;
  var isCorrect = letter === q.answer;
  var isSelectedWrong = answered && letter === sel && letter !== q.answer;
  var iconContent = letter;
  var iconClass = "opt-letter";
  if (answered && isCorrect) { iconContent = "\u2713"; iconClass += " ico-correct"; }
  else if (isSelectedWrong) { iconContent = "\u2717"; iconClass += " ico-wrong"; }
  var bodyNode;
  var optImgUrl = q.opt_image_cdn && q.opt_image_cdn[letter];
  if (!q[letter] && optImgUrl) {
    // Option content IS an image (e.g. a plotted graph) -- always visible, never gated by answered state.
    var map = (typeof window !== "undefined" && window.PYQ_IMAGE_MAP) || {};
    var localSrc = Object.prototype.hasOwnProperty.call(map, optImgUrl) ? map[optImgUrl] : null;
    bodyNode = el("span", { class: "opt-body opt-body-img" }, [
      el("img", { src: localSrc || optImgUrl, alt: "option " + letter + " image", loading: "lazy" })
    ]);
  } else {
    bodyNode = el("span", { class: "opt-body" }, [q[letter] || ""]);
  }
  var mainChildren = [
    el("span", { class: iconClass, "aria-hidden": "true" }, [iconContent]),
    bodyNode
  ];
  var btnChildren = [el("div", { class: "opt-btn-main" }, mainChildren)];
  if (answered && isCorrect) btnChildren.push(el("span", { class: "opt-tag tag-correct" }, ["Correct answer"]));
  else if (isSelectedWrong) btnChildren.push(el("span", { class: "opt-tag tag-wrong" }, ["Your answer"]));
  var btnAttrs = { class: "opt-btn", "data-letter": letter, "aria-label": "Option " + letter };
  var btn = el("button", btnAttrs, btnChildren);
  if (answered) {
    btn.disabled = true;
    if (isCorrect) btn.classList.add("correct");
    if (isSelectedWrong) btn.classList.add("incorrect");
    else if (letter === sel) btn.classList.add("selected");
  }
  if (mode === "practice" && !answered) {
    on(btn, "click", function () { selectOption(id, letter); });
  }
  return btn;
}

function reviewBadgeNode(q) {
  if (!hasReviewFlag(q)) return null;
  var note = q.audit_note ? q.audit_note : "This question's answer key or explanation did not pass an automated consistency check.";
  return el("span", { class: "review-badge", title: note }, ["\u26A0\uFE0F Answer key under review"]);
}
/* ---------------- explanation images: local images/ folder first, internet as fallback ---------------- */
function buildExplanationImages(q) {
  var hasB64 = (q.images_b64 || []).length;
  var hasCdn = (q.images_cdn || []).length;
  if (!hasB64 && !hasCdn) return null;
  var wrap = el("div", { class: "img-wrap" });
  (q.images_b64 || []).forEach(function (src) {
    wrap.appendChild(el("img", { src: src, alt: "explanation image", loading: "lazy" }));
  });
  var map = (typeof window !== "undefined" && window.PYQ_IMAGE_MAP) || {};
  (q.images_cdn || []).forEach(function (url) {
    var fig = el("div", { class: "cdn-fig" });
    var local = Object.prototype.hasOwnProperty.call(map, url) ? map[url] : null;
    fig.appendChild(el("img", { src: local || url, alt: "explanation image", loading: "lazy" }));
    if (!local) fig.appendChild(el("div", { class: "cdn-note" }, ["Needs internet to load \u2014 hosted externally"]));
    wrap.appendChild(fig);
  });
  return wrap;
}
/* ---------------- question images: always visible (question content, not an explanation) ---------------- */
function buildQuestionImages(q) {
  var list = (q.images_cdn_q || []);
  if (!list.length) return null;
  var wrap = el("div", { class: "img-wrap" });
  var map = (typeof window !== "undefined" && window.PYQ_IMAGE_MAP) || {};
  list.forEach(function (url) {
    var fig = el("div", { class: "cdn-fig" });
    var local = Object.prototype.hasOwnProperty.call(map, url) ? map[url] : null;
    fig.appendChild(el("img", { src: local || url, alt: "question image", loading: "lazy" }));
    if (!local) fig.appendChild(el("div", { class: "cdn-note" }, ["Needs internet to load \u2014 hosted externally"]));
    wrap.appendChild(fig);
  });
  return wrap;
}

function renderQuestionCard(id, opts) {
  opts = opts || {};
  var q = getQ(id);
  if (!q) return el("div", { class: "qcard" }, ["This question could not be loaded (missing or removed record)."]);
  var p = ensureProg(id);
  var card = el("div", { class: "qcard", id: "qcard-" + id, "data-id": id, tabindex: "-1" });

  var crumb = breadcrumbNode(q);
  if (crumb) card.appendChild(crumb);

  var metaRow = el("div", { class: "qmeta" }, [
    el("span", { class: "meta-chip" }, ["Q" + (q.no != null ? q.no : "?")])
  ]);
  var rb = reviewBadgeNode(q);
  if (rb) metaRow.appendChild(rb);
  (q.flags || []).forEach(function (fl) {
    if (REVIEW_FLAGS.indexOf(fl) === -1) metaRow.appendChild(el("span", { class: "flag-badge" }, [fl.replace(/_/g, " ")]));
  });
  card.appendChild(metaRow);

  card.appendChild(el("div", { class: "qtext" }, [q.question || "(question text missing)"]));

  // Images are answer-explanation visuals, not question diagrams -- they render
  // further down, inside the post-answer block below, not here before the options.
  var qImgNode = buildQuestionImages(q);
  if (qImgNode) card.appendChild(qImgNode);

  var optsWrap = el("div", { class: "options" });
  ["A", "B", "C", "D"].forEach(function (letter) {
    if ((q[letter] === undefined || q[letter] === null || q[letter] === "") && !(q.opt_image_cdn && q.opt_image_cdn[letter])) return;
    optsWrap.appendChild(buildOptionRow(id, q, letter, "practice"));
  });
  card.appendChild(optsWrap);

  if (p.answered) {
    var fb = el("div", { class: "feedback " + (p.correct ? "ok" : "bad") }, [
      el("span", { class: "feedback-icon", "aria-hidden": "true" }, [p.correct ? "\u2713" : "\u2717"]),
      el("span", {}, [p.correct ? "Correct" : "Incorrect"])
    ]);
    card.appendChild(fb);
    var imgsNode = buildExplanationImages(q);
    if (imgsNode) card.appendChild(imgsNode);
    card.appendChild(el("div", { class: "answerkey-row" }, ["Official answer key: ", el("b", {}, [q.answer || "\u2014"])]));
    var expl = el("div", { class: "explanation" });
    expl.appendChild(el("div", { class: "solution-label" }, ["Solution:"]));
    expl.appendChild(el("div", {}, [q.explanation || "(No explanation provided for this question.)"]));
    card.appendChild(expl);
    if (q.audit_note) card.appendChild(el("div", { class: "audit-callout" }, ["\u26A0\uFE0F Audit note: " + q.audit_note]));
  }

  var actions = el("div", { class: "card-actions" });
  var starBtn = el("button", { class: "btn sm", "aria-pressed": p.bookmarked ? "true" : "false" },
    [p.bookmarked ? "\u2605 Bookmarked" : "\u2606 Bookmark"]);
  on(starBtn, "click", function () { p.bookmarked = !p.bookmarked; saveProgress(); renderPracticeList(); });
  actions.appendChild(starBtn);

  var noteBtn = el("button", { class: "btn sm" }, ["\uD83D\uDCDD Note"]);
  actions.appendChild(noteBtn);

  var searchBtn = el("button", { class: "btn sm" }, ["\uD83D\uDD0D Google search"]);
  on(searchBtn, "click", function () {
    openExternal("https://www.google.com/search?q=" + encodeURIComponent(q.question || ""));
  });
  actions.appendChild(searchBtn);

  var flagBtn = el("button", { class: "btn sm" }, ["\u2753 Report a mistake"]);
  actions.appendChild(flagBtn);

  var permaBtn = el("button", { class: "btn sm" }, ["\uD83D\uDD17 Copy link"]);
  on(permaBtn, "click", function () {
    var url = location.href.split("#")[0] + "#q=" + id;
    copyToClipboard(url);
    toast("Permalink copied to clipboard.");
  });
  actions.appendChild(permaBtn);

  if (p.answered && !p.correct) {
    var retryBtn = el("button", { class: "btn sm" }, ["\u21BB Try again"]);
    on(retryBtn, "click", function () {
      var bookmarked = progress[id].bookmarked;
      progress[id] = { selected: null, answered: false, correct: null, bookmarked: bookmarked };
      saveProgress(); renderPracticeList();
    });
    actions.appendChild(retryBtn);
  }
  card.appendChild(actions);

  var noteBox = el("div", { class: "note-box", style: "display:none;" });
  var ta = el("textarea", { placeholder: "Type a personal note for this question\u2026", "aria-label": "Personal note for this question" }, [notes[id] || ""]);
  on(ta, "input", debounce(function () { notes[id] = ta.value; saveNotes(); }, 400));
  noteBox.appendChild(ta);
  noteBox.appendChild(el("div", { class: "note-hint" }, ["Auto-saved locally and included in your backup export."]));
  card.appendChild(noteBox);
  on(noteBtn, "click", function () { noteBox.style.display = noteBox.style.display === "none" ? "block" : "none"; });
  if (notes[id] && notes[id].trim()) noteBox.style.display = "block";

  var flagForm = el("div", { class: "flag-form" });
  var flagTa = el("textarea", { placeholder: "Describe what looks wrong with this question (saved locally only)\u2026" }, [(userFlags[id] && userFlags[id].text) || ""]);
  var flagSaveBtn = el("button", { class: "btn sm primary" }, ["Save local flag"]);
  on(flagSaveBtn, "click", function () {
    var txt = flagTa.value.trim();
    if (txt) { userFlags[id] = { text: txt, date: new Date().toISOString() }; saveUserFlags(); toast("Flag saved locally."); }
    flagForm.classList.remove("open");
  });
  flagForm.appendChild(flagTa);
  flagForm.appendChild(flagSaveBtn);
  card.appendChild(flagForm);
  on(flagBtn, "click", function () { flagForm.classList.toggle("open"); });

  return card;
}

function selectOption(id, letter) {
  var q = getQ(id);
  if (!q) return;
  var p = ensureProg(id);
  if (p.answered) return;
  p.selected = letter;
  p.answered = true;
  p.correct = (letter === q.answer);
  if (p.correct) { streaks.streak++; if (streaks.streak > streaks.bestStreak) streaks.bestStreak = streaks.streak; }
  else { streaks.streak = 0; }
  saveProgress(); saveStreaks();
  renderPracticeList();
}

function renderPracticeList() {
  var listEl = $("#p-list");
  var countEl = $("#p-count");
  var loadMoreBtn = $("#p-loadmore");
  if (!listEl) return;

  if (practiceState.singleId !== null) {
    var q0 = getQ(practiceState.singleId);
    listEl.innerHTML = "";
    if (q0) listEl.appendChild(renderQuestionCard(practiceState.singleId));
    if (countEl) countEl.textContent = "Showing 1 question from a shared link.";
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    return;
  }

  var total = practiceState.filteredIds.length;
  var shown = Math.min(total, (practiceState.page + 1) * practiceState.pageSize);
  if (countEl) countEl.textContent = total ? (total + " question" + (total === 1 ? "" : "s") + " match \u00b7 showing " + shown) : "No questions match these filters.";
  listEl.innerHTML = "";
  var frag = document.createDocumentFragment();
  for (var i = 0; i < shown; i++) frag.appendChild(renderQuestionCard(practiceState.filteredIds[i]));
  listEl.appendChild(frag);
  if (loadMoreBtn) loadMoreBtn.hidden = shown >= total;
  practiceState.activeIdx = Math.min(practiceState.activeIdx, Math.max(0, shown - 1));
}
on($("#p-loadmore"), "click", function () {
  practiceState.page++;
  renderPracticeList();
  var btn = $("#p-loadmore");
  if (btn) btn.scrollIntoView({ behavior: "smooth", block: "center" });
});

/* -------- active-card keyboard navigation -------- */
function visibleCardIds() {
  if (practiceState.singleId !== null) return [practiceState.singleId];
  var total = practiceState.filteredIds.length;
  var shown = Math.min(total, (practiceState.page + 1) * practiceState.pageSize);
  return practiceState.filteredIds.slice(0, shown);
}
function setActiveCard(idx) {
  var ids = visibleCardIds();
  if (!ids.length) return;
  idx = Math.max(0, Math.min(ids.length - 1, idx));
  practiceState.activeIdx = idx;
  $$(".qcard").forEach(function (c) { c.classList.remove("active-card"); });
  var card = document.getElementById("qcard-" + ids[idx]);
  if (card) { card.classList.add("active-card"); card.scrollIntoView({ behavior: "smooth", block: "center" }); }
}
function practiceKeyHandler(e) {
  var ids = visibleCardIds();
  if (!ids.length) return;
  var map = { "1": "A", "2": "B", "3": "C", "4": "D", "a": "A", "b": "B", "c": "C", "d": "D" };
  var key = e.key.toLowerCase();
  if (map[key]) {
    var id = ids[practiceState.activeIdx] !== undefined ? ids[practiceState.activeIdx] : ids[0];
    selectOption(id, map[key]);
    setActiveCard(practiceState.activeIdx);
  } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
    e.preventDefault(); setActiveCard(practiceState.activeIdx + 1);
  } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
    e.preventDefault(); setActiveCard(practiceState.activeIdx - 1);
  }
}

/* -------- deep link #q=<id> -------- */
function handleDeepLink() {
  var m = /#q=(\d+)/.exec(location.hash);
  var banner = $("#deep-link-banner");
  if (m) {
    var id = parseInt(m[1], 10);
    var q = getQ(id);
    if (q) {
      practiceState.singleId = id;
      showPage("practice");
      if (banner) {
        banner.hidden = false;
        banner.innerHTML = "";
        banner.appendChild(document.createTextNode("Showing a single shared question. "));
        var back = el("a", { href: "#" }, ["Back to full list"]);
        on(back, "click", function (ev) { ev.preventDefault(); practiceState.singleId = null; banner.hidden = true; location.hash = ""; renderPracticeList(); });
        banner.appendChild(back);
      }
      renderPracticeList();
      return;
    }
  }
  if (banner) banner.hidden = true;
}
window.addEventListener("hashchange", handleDeepLink);


/* ============================= MOCK TESTS PAGE ============================= */
var exam = {
  ids: [], answers: {}, marked: {}, scheme: "none", timerMins: 0, remaining: 0,
  timerHandle: null, active: false, paused: false, pos: 0,
  visited: {}, questionStartTs: null, paceHandle: null
};

function updatePoolNote() {
  var f = {
    examFolder: ($("#e-exam") && $("#e-exam").value) || "", test: ($("#e-test") && $("#e-test").value) || "",
    subject: ($("#e-subject") && $("#e-subject").value) || "", year: ($("#e-year") && $("#e-year").value) || "", status: "all", keyword: ""
  };
  var pool = computeFilteredIds(f);
  var note = $("#e-pool-note");
  if (note) note.textContent = pool.length + " question" + (pool.length === 1 ? "" : "s") + " available with these filters.";
}
["#e-exam", "#e-test", "#e-subject", "#e-year"].forEach(function (s) { on($(s), "change", updatePoolNote); });
updatePoolNote();

on($("#e-start"), "click", function () {
  var f = {
    examFolder: ($("#e-exam") && $("#e-exam").value) || "", test: ($("#e-test") && $("#e-test").value) || "",
    subject: ($("#e-subject") && $("#e-subject").value) || "", year: ($("#e-year") && $("#e-year").value) || "", status: "all", keyword: ""
  };
  var pool = shuffleArr(computeFilteredIds(f));
  var count = Math.max(1, Math.min(pool.length, parseInt(($("#e-count") && $("#e-count").value) || "25", 10) || 25));
  if (!pool.length) { toast("No questions match these filters."); return; }
  exam.ids = pool.slice(0, count);
  exam.answers = {}; exam.marked = {}; exam.visited = {};
  exam.scheme = ($("#e-scheme") && $("#e-scheme").value) || "none";
  exam.timerMins = Math.max(0, parseInt(($("#e-timer") && $("#e-timer").value) || "0", 10) || 0);
  exam.remaining = exam.timerMins * 60;
  exam.active = true; exam.paused = false; exam.pos = 0;
  if ($("#mock-setup")) $("#mock-setup").hidden = true;
  if ($("#e-results")) $("#e-results").hidden = true;
  if ($("#e-run")) $("#e-run").hidden = false;
  renderExamGrid();
  renderExamQuestion(0);
  startExamTimer();
  startPaceTracker();
});

function clockText(secs) {
  var m = Math.floor(secs / 60), s = secs % 60;
  return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
}
function startExamTimer() {
  clearInterval(exam.timerHandle);
  var clockEl = $("#e-clock");
  if (!exam.timerMins) { if (clockEl) clockEl.textContent = "No time limit"; return; }
  if (clockEl) clockEl.textContent = clockText(exam.remaining);
  exam.timerHandle = setInterval(function () {
    if (!canTimerTick()) return; // bug #6: pause while tab/page not visible
    exam.remaining--;
    var ce = $("#e-clock");
    if (ce) {
      ce.textContent = clockText(Math.max(0, exam.remaining));
      ce.classList.toggle("warn", exam.remaining <= 60);
    }
    if (exam.remaining <= 0) {
      clearInterval(exam.timerHandle);
      toast("\u23F0 Time's up \u2014 submitting your test now.", 4000);
      submitExam();
    }
  }, 1000);
}
/* bug #6: timer only ticks while the Mock Tests tab is the active nav page AND the
   browser tab/window is visible. Otherwise it pauses and shows a clear banner;
   it never silently auto-submits a test the user isn't looking at. */
function canTimerTick() {
  return exam.active && !document.hidden && currentPage === "mock";
}
function handleExamVisibility() {
  var banner = $("#timer-banner");
  var clockEl = $("#e-clock");
  if (!exam.active || !exam.timerMins) { if (banner) banner.hidden = true; return; }
  var ticking = canTimerTick();
  if (banner) {
    banner.hidden = ticking;
    if (!ticking) banner.textContent = "\u23F8\uFE0F Timer paused \u2014 return to the Mock Tests tab and keep this browser tab in focus to resume. Your test will not auto-submit while paused.";
  }
  if (clockEl) clockEl.classList.toggle("paused", !ticking);
}
document.addEventListener("visibilitychange", handleExamVisibility);

/* ---------------- pace tracker: seconds spent on current question vs recommended pace ---------------- */
function recommendedPaceSeconds() {
  if (!exam.ids.length) return 90;
  if (exam.timerMins) return Math.max(1, Math.round((exam.timerMins * 60) / exam.ids.length));
  return 90; // sensible default when the test has no time limit
}
function updatePaceDisplay() {
  var paceEl = $("#e-pace");
  if (!paceEl) return;
  if (!exam.active || exam.questionStartTs == null) { paceEl.hidden = true; return; }
  paceEl.hidden = false;
  var elapsed = canTimerTick() ? Math.max(0, Math.round((Date.now() - exam.questionStartTs) / 1000)) : 0;
  var target = recommendedPaceSeconds();
  paceEl.textContent = "Pace: " + elapsed + "s / " + target + "s";
  paceEl.classList.toggle("warn", elapsed > target);
}
function startPaceTracker() {
  clearInterval(exam.paceHandle);
  exam.paceHandle = setInterval(updatePaceDisplay, 1000);
  updatePaceDisplay();
}
function stopPaceTracker() {
  clearInterval(exam.paceHandle);
  var paceEl = $("#e-pace");
  if (paceEl) paceEl.hidden = true;
}

var examGridIds = [];
function renderExamGrid() {
  var grid = $("#e-grid");
  if (!grid) return;
  grid.innerHTML = "";
  examGridIds = exam.ids;
  var answeredCount = 0;
  exam.ids.forEach(function (id, idx) {
    var cls = "p-btn";
    if (exam.answers[id]) { cls += " answered"; answeredCount++; }
    if (exam.marked[id]) cls += " review";
    else if (!exam.answers[id] && exam.visited[id]) cls += " visited";
    var btn = el("button", { class: cls, "aria-label": "Go to question " + (idx + 1) }, [String(idx + 1)]);
    on(btn, "click", function () { renderExamQuestion(idx); });
    grid.appendChild(btn);
  });
  var header = $("#matrix-header");
  if (header) {
    header.innerHTML = "";
    header.appendChild(el("span", { class: "mh-title" }, ["Question Matrix"]));
    header.appendChild(el("span", { class: "mh-count" }, [answeredCount + "/" + exam.ids.length + " Answered"]));
  }
}
function renderExamQuestion(idx) {
  exam.pos = idx;
  var id = exam.ids[idx];
  var q = getQ(id);
  var wrap = $("#e-card");
  if (!wrap) return;
  wrap.innerHTML = "";
  if (!q) { wrap.appendChild(el("div", {}, ["This question could not be loaded."])); return; }
  exam.visited[id] = true;
  exam.questionStartTs = Date.now();
  var crumb = breadcrumbNode(q);
  if (crumb) wrap.appendChild(crumb);
  wrap.appendChild(el("div", { class: "qmeta" }, [
    el("span", { class: "meta-chip" }, ["Q" + (q.no != null ? q.no : "?")])
  ]));
  wrap.appendChild(el("div", { class: "qtext" }, [q.question || "(question text missing)"]));
  // Explanation images are withheld entirely during a live Mock Test -- the
  // correct answer isn't revealed yet, so they only appear in Review after submit.
  // Question-level images, however, ARE part of the question itself and must show now.
  var qImgNode2 = buildQuestionImages(q);
  if (qImgNode2) wrap.appendChild(qImgNode2);
  var optsWrap = el("div", { class: "options" });
  ["A", "B", "C", "D"].forEach(function (letter) {
    if ((q[letter] === undefined || q[letter] === null || q[letter] === "") && !(q.opt_image_cdn && q.opt_image_cdn[letter])) return;
    var optImgUrl2 = q.opt_image_cdn && q.opt_image_cdn[letter];
    var body2;
    if (!q[letter] && optImgUrl2) {
      var map2 = (typeof window !== "undefined" && window.PYQ_IMAGE_MAP) || {};
      var local2 = Object.prototype.hasOwnProperty.call(map2, optImgUrl2) ? map2[optImgUrl2] : null;
      body2 = el("span", { class: "opt-body opt-body-img" }, [el("img", { src: local2 || optImgUrl2, alt: "option " + letter + " image", loading: "lazy" })]);
    } else {
      body2 = el("span", { class: "opt-body" }, [q[letter] || ""]);
    }
    var btn = el("button", { class: "opt-btn" + (exam.answers[id] === letter ? " selected" : ""), "data-letter": letter }, [
      el("span", { class: "opt-letter", "aria-hidden": "true" }, [letter]),
      body2
    ]);
    on(btn, "click", function () {
      exam.answers[id] = letter;
      renderExamGrid();
      renderExamQuestion(idx);
    });
    optsWrap.appendChild(btn);
  });
  wrap.appendChild(optsWrap);
  var posEl = $("#e-pos");
  if (posEl) posEl.textContent = "Question " + (idx + 1) + " of " + exam.ids.length;
  $$(".p-btn", $("#e-grid")).forEach(function (b, i) { b.classList.toggle("current", i === idx); });
  var markBtn = $("#e-mark");
  if (markBtn) markBtn.textContent = exam.marked[id] ? "\u2705 Marked \u2014 click to unmark" : "\uD83D\uDCCC Mark for review";
}
on($("#e-prev"), "click", function () { renderExamQuestion(Math.max(0, exam.pos - 1)); });
on($("#e-next"), "click", function () { renderExamQuestion(Math.min(exam.ids.length - 1, exam.pos + 1)); });
on($("#e-mark"), "click", function () {
  var id = exam.ids[exam.pos];
  exam.marked[id] = !exam.marked[id];
  renderExamGrid(); renderExamQuestion(exam.pos);
});
on($("#e-submit"), "click", function () {
  if (window.confirm("Submit the test now? You can't change answers after this.")) submitExam();
});

function submitExam() {
  try {
  clearInterval(exam.timerHandle);
  exam.active = false;
  handleExamVisibility();
  stopPaceTracker();
  var perSubject = {};
  var correct = 0, wrong = 0, unanswered = 0, score = 0;
  var wrongIds = [];
  exam.ids.forEach(function (id) {
    var q = getQ(id);
    if (!q) { unanswered++; return; }
    var sel = exam.answers[id];
    perSubject[q.subject] = perSubject[q.subject] || { correct: 0, total: 0 };
    perSubject[q.subject].total++;
    if (!sel) { unanswered++; return; }
    if (sel === q.answer) { correct++; score += 1; perSubject[q.subject].correct++; }
    else { wrong++; wrongIds.push(id); if (exam.scheme === "neg13") score -= 1 / 3; }
  });
  if ($("#e-run")) $("#e-run").hidden = true;
  var res = $("#e-results");
  if (!res) return;
  res.hidden = false;
  res.innerHTML = "";
  res.appendChild(el("h3", {}, ["Result: " + score.toFixed(2) + " / " + exam.ids.length]));
  res.appendChild(el("p", {}, ["Correct: " + correct + "  \u00b7  Wrong: " + wrong + "  \u00b7  Unanswered: " + unanswered +
    (exam.scheme === "neg13" ? "  \u00b7  Marking: \u22121/3 per wrong" : "  \u00b7  Marking: no negative marking")]));
  var chart = el("div", { class: "" });
  Object.keys(perSubject).sort().forEach(function (s) {
    var d = perSubject[s];
    var pct = d.total ? Math.round((d.correct / d.total) * 100) : 0;
    chart.appendChild(el("div", { class: "bar-row" }, [
      el("div", { class: "bar-label" }, [s + " (" + d.correct + "/" + d.total + ")"]),
      el("div", { class: "bar-track" }, [el("div", { class: "bar-fill" + (pct < 40 ? " low" : pct < 70 ? " mid" : ""), style: "width:" + pct + "%" })]),
      el("div", { class: "bar-pct" }, [pct + "%"])
    ]));
  });
  res.appendChild(chart);

  var btnRow = el("div", { class: "card-actions" });
  var retryBtn = el("button", { class: "btn primary" }, ["Retry wrong only (" + wrongIds.length + ")"]);
  retryBtn.disabled = !wrongIds.length;
  on(retryBtn, "click", function () {
    exam.ids = wrongIds; exam.answers = {}; exam.marked = {}; exam.visited = {};
    exam.remaining = exam.timerMins * 60; exam.active = true;
    res.hidden = true; if ($("#e-run")) $("#e-run").hidden = false;
    renderExamGrid(); renderExamQuestion(0); startExamTimer();
    startPaceTracker();
  });
  btnRow.appendChild(retryBtn);
  var backBtn = el("button", { class: "btn" }, ["New mock test setup"]);
  on(backBtn, "click", function () { res.hidden = true; if ($("#mock-setup")) $("#mock-setup").hidden = false; });
  btnRow.appendChild(backBtn);
  var reviewToggle = el("button", { class: "btn" }, ["\uD83D\uDCC4 Review answers (" + exam.ids.length + ")"]);
  btnRow.appendChild(reviewToggle);
  res.appendChild(btnRow);
  var reviewWrap = el("div", { style: "display:none;margin-top:14px;" });
  on(reviewToggle, "click", function () {
    var show = reviewWrap.style.display === "none";
    reviewWrap.style.display = show ? "block" : "none";
    if (show && !reviewWrap.childNodes.length) renderExamReview(reviewWrap);
  });
  res.appendChild(reviewWrap);

  quizHistory.push({
    date: new Date().toISOString(), score: score, total: exam.ids.length,
    correct: correct, wrong: wrong, unanswered: unanswered,
    examFolder: ($("#e-exam") && $("#e-exam").value) || "All",
    subjectBreakdown: perSubject
  });
  saveHistory();

  } catch (e) {
    try { toast("\u26A0\uFE0F Could not finish submitting the test due to an unexpected error. Your answers up to now were not lost, but please retry submitting.", 6000); } catch (e2) { /* no-op */ }
    console.warn("submitExam failed:", e);
  }
}

function renderExamReview(container) {
  exam.ids.forEach(function (id, idx) {
    var q = getQ(id);
    if (!q) { container.appendChild(el("div", { class: "audit-card" }, ["Question " + (idx + 1) + " could not be loaded."])); return; }
    var sel = exam.answers[id];
    var card = el("div", { class: "audit-card" });
    var crumb = breadcrumbNode(q);
    if (crumb) card.appendChild(crumb);
    var meta = el("div", { class: "qmeta" }, [
      el("span", { class: "meta-chip" }, ["Q" + (idx + 1)])
    ]);
    var rb = reviewBadgeNode(q);
    if (rb) meta.appendChild(rb);
    card.appendChild(meta);
    card.appendChild(el("div", { class: "qtext" }, [q.question || ""]));
    var qImgNode3 = buildQuestionImages(q);
    if (qImgNode3) card.appendChild(qImgNode3);
    var optsWrap = el("div", { class: "options" });
    ["A", "B", "C", "D"].forEach(function (letter) {
      if ((q[letter] === undefined || q[letter] === null || q[letter] === "") && !(q.opt_image_cdn && q.opt_image_cdn[letter])) return;
      optsWrap.appendChild(buildOptionRow(id, q, letter, "readonly", sel));
    });
    card.appendChild(optsWrap);
    if (!sel) {
      card.appendChild(el("div", { class: "feedback bad" }, [
        el("span", { class: "feedback-icon", "aria-hidden": "true" }, ["\u2717"]),
        el("span", {}, ["Not answered"])
      ]));
    } else {
      var wasCorrect = sel === q.answer;
      card.appendChild(el("div", { class: "feedback " + (wasCorrect ? "ok" : "bad") }, [
        el("span", { class: "feedback-icon", "aria-hidden": "true" }, [wasCorrect ? "\u2713" : "\u2717"]),
        el("span", {}, [wasCorrect ? "Correct" : "Incorrect"])
      ]));
    }
    var imgsNode2 = buildExplanationImages(q);
    if (imgsNode2) card.appendChild(imgsNode2);
    card.appendChild(el("div", { class: "answerkey-row" }, ["Official answer key: ", el("b", {}, [q.answer || "\u2014"])]));
    var expl = el("div", { class: "explanation" });
    expl.appendChild(el("div", { class: "solution-label" }, ["Solution:"]));
    expl.appendChild(el("div", {}, [q.explanation || "(No explanation provided.)"]));
    card.appendChild(expl);
    if (q.audit_note) card.appendChild(el("div", { class: "audit-callout" }, ["\u26A0\uFE0F Audit note: " + q.audit_note]));
    container.appendChild(card);
  });
}


/* ============================= PROGRESS PAGE ============================= */
function renderProgressPage() {
  var answeredIds = Object.keys(progress).filter(function (k) { return progress[k].answered; });
  var correctCount = answeredIds.filter(function (k) { return progress[k].correct; }).length;
  var accuracy = answeredIds.length ? Math.round((correctCount / answeredIds.length) * 100) : 0;
  var bookmarkedCount = Object.keys(progress).filter(function (k) { return progress[k].bookmarked; }).length;

  var grid = $("#stat-grid");
  if (grid) {
    grid.innerHTML = "";
    var stats = [
      ["Solved", answeredIds.length],
      ["Accuracy", accuracy + "%"],
      ["Current streak", streaks.streak],
      ["Best streak", streaks.bestStreak],
      ["Bookmarked", bookmarkedCount],
      ["Mock tests taken", quizHistory.length]
    ];
    stats.forEach(function (s) {
      grid.appendChild(el("div", { class: "stat-card" }, [
        el("div", { class: "stat-value" }, [String(s[1])]),
        el("div", { class: "stat-label" }, [s[0]])
      ]));
    });
  }

  var subjStats = {};
  PYQ_META.subjects.forEach(function (s) { subjStats[s] = { correct: 0, total: 0 }; });
  answeredIds.forEach(function (idStr) {
    var q = getQ(idStr);
    if (!q) return;
    var subj = q.subject || "Unknown";
    if (!subjStats[subj]) subjStats[subj] = { correct: 0, total: 0 };
    subjStats[subj].total++;
    if (progress[idStr].correct) subjStats[subj].correct++;
  });
  var barsEl = $("#subject-bars");
  if (barsEl) {
    barsEl.innerHTML = "";
    var subjKeys = Object.keys(subjStats).sort();
    var any = false;
    subjKeys.forEach(function (s) {
      var d = subjStats[s];
      if (!d.total) return;
      any = true;
      var pct = Math.round((d.correct / d.total) * 100);
      barsEl.appendChild(el("div", { class: "bar-row" }, [
        el("div", { class: "bar-label" }, [s + " (" + d.correct + "/" + d.total + ")"]),
        el("div", { class: "bar-track" }, [el("div", { class: "bar-fill" + (pct < 40 ? " low" : pct < 70 ? " mid" : ""), style: "width:" + pct + "%" })]),
        el("div", { class: "bar-pct" }, [pct + "%"])
      ]));
    });
    if (!any) barsEl.appendChild(el("p", { class: "subtle" }, ["Answer some practice questions to see subject-wise accuracy here."]));
  }

  var weakEl = $("#weak-list");
  if (weakEl) {
    var weak = Object.keys(subjStats)
      .filter(function (s) { return subjStats[s].total >= 3; })
      .map(function (s) { return { subject: s, pct: subjStats[s].correct / subjStats[s].total, d: subjStats[s] }; })
      .sort(function (a, b) { return a.pct - b.pct; })
      .slice(0, 3);
    if (weak.length) {
      weakEl.innerHTML = "";
      var ul = el("ul", {});
      weak.forEach(function (w) { ul.appendChild(el("li", {}, [w.subject + " \u2014 " + Math.round(w.pct * 100) + "% (" + w.d.correct + "/" + w.d.total + " answered)"])); });
      weakEl.appendChild(ul);
    } else {
      weakEl.textContent = "Answer at least 3 questions in a subject to see it ranked here.";
    }
  }

  var histEl = $("#history-list");
  if (histEl) {
    histEl.innerHTML = "";
    if (!quizHistory.length) { histEl.appendChild(el("p", { class: "subtle" }, ["No mock tests taken yet."])); }
    else {
      quizHistory.slice().reverse().forEach(function (h) {
        var d = new Date(h.date);
        var dateStr = isNaN(d.getTime()) ? h.date : d.toLocaleString();
        histEl.appendChild(el("div", { class: "history-item" }, [
          el("span", {}, [dateStr + " \u2014 " + (h.examFolder || "All")]),
          el("span", {}, ["Score " + h.score.toFixed(2) + "/" + h.total + " \u00b7 " + h.correct + " correct, " + h.wrong + " wrong, " + h.unanswered + " unanswered"])
        ]));
      });
    }
  }
}

/* ============================= AUDIT PAGE ============================= */
var auditState = { page: 0, pageSize: 60 };
function flaggedIdsList() {
  var out = [];
  for (var i = 0; i < PYQ_DATA.length; i++) if (PYQ_DATA[i].flags && PYQ_DATA[i].flags.length) out.push(PYQ_DATA[i].id);
  return out;
}
function populateAuditFlagSelect() {
  var sel = $("#a-flag");
  if (!sel || sel.options.length) return;
  var present = {};
  for (var i = 0; i < PYQ_DATA.length; i++) {
    (PYQ_DATA[i].flags || []).forEach(function (fl) { present[fl] = true; });
  }
  var presentFlags = ALL_FLAGS.filter(function (fl) { return present[fl]; });
  if (!presentFlags.length) presentFlags = ALL_FLAGS;
  sel.appendChild(el("option", { value: "all" }, ["All issue types"]));
  presentFlags.forEach(function (fl) { sel.appendChild(el("option", { value: fl } , [fl.replace(/_/g, " ")])); });
}
function renderAuditPage() {
  populateAuditFlagSelect();
  renderAuditList();
}
on($("#a-flag"), "change", function () { auditState.page = 0; renderAuditList(); });
on($("#a-search"), "input", debounce(function () { auditState.page = 0; renderAuditList(); }, 250));
on($("#a-loadmore"), "click", function () { auditState.page++; renderAuditList(); });

function renderAuditList() {
  var listEl = $("#a-list");
  var countEl = $("#a-count");
  var loadMoreBtn = $("#a-loadmore");
  if (!listEl) return;
  var flagSel = ($("#a-flag") && $("#a-flag").value) || "all";
  var kw = (($("#a-search") && $("#a-search").value) || "").trim().toLowerCase();
  var ids = flaggedIdsList().filter(function (id) {
    var base = PYQ_BY_ID[id];
    if (flagSel !== "all" && base.flags.indexOf(flagSel) === -1) return false;
    if (kw) {
      var blob = ((base.question || "") + " " + (base.explanation || "")).toLowerCase();
      if (blob.indexOf(kw) === -1) return false;
    }
    return true;
  });
  var shown = Math.min(ids.length, (auditState.page + 1) * auditState.pageSize);
  if (countEl) countEl.textContent = ids.length + " flagged question" + (ids.length === 1 ? "" : "s") + " \u00b7 showing " + shown;
  listEl.innerHTML = "";
  var frag = document.createDocumentFragment();
  for (var i = 0; i < shown; i++) frag.appendChild(renderAuditCard(ids[i]));
  listEl.appendChild(frag);
  if (loadMoreBtn) loadMoreBtn.hidden = shown >= ids.length;
}

function renderAuditCard(id) {
  var base = PYQ_BY_ID[id];
  var q = getQ(id);
  var card = el("div", { class: "audit-card" });
  var crumb = breadcrumbNode(q);
  if (crumb) card.appendChild(crumb);
  var meta = el("div", { class: "qmeta" }, [
    el("span", { class: "meta-chip" }, ["Q" + (q.no != null ? q.no : "?")])
  ]);
  q.flags.forEach(function (fl) { meta.appendChild(el("span", { class: "flag-badge" }, [fl.replace(/_/g, " ")])); });
  card.appendChild(meta);
  card.appendChild(el("div", { class: "qtext" }, [q.question || "(question text missing)"]));
  var optLine = ["A", "B", "C", "D"].filter(function (l) { return q[l]; }).map(function (l) { return l + ") " + q[l]; }).join("   ");
  card.appendChild(el("div", { class: "audit-opts" }, [optLine]));
  if (q.audit_note) card.appendChild(el("div", { class: "audit-callout" }, ["\u26A0\uFE0F " + q.audit_note]));

  var keyNotInOptions = base.flags.indexOf("ANSWER_KEY_NOT_IN_OPTIONS") !== -1;
  if (hasReviewFlag(q)) {
    card.appendChild(el("div", { class: "key-review-flag" }, ["\u26A0\uFE0F Answer key under review \u2014 do not trust the marked key below without checking the source paper."]));
  }

  var form = el("div", { class: "audit-form" });
  form.appendChild(el("label", {}, ["Marked answer" + (keyNotInOptions ? " (key does not match any option \u2014 under review)" : "")]));
  var ansSel = el("select", { class: "a-ans" });
  if (keyNotInOptions) ansSel.appendChild(el("option", { value: "" }, ["\u2014 not set / under review \u2014"]));
  ["A", "B", "C", "D"].forEach(function (l) { if (q[l]) ansSel.appendChild(el("option", { value: l }, [l])); });
  ansSel.value = (q.answer && q[q.answer]) ? q.answer : "";
  form.appendChild(ansSel);
  form.appendChild(el("label", {}, ["Explanation"]));
  var explArea = el("textarea", { rows: "3" }, [q.explanation || ""]);
  form.appendChild(explArea);
  var saveBtn = el("button", { class: "btn sm primary" }, ["Save local fix"]);
  on(saveBtn, "click", function () {
    var newAns = ansSel.value, newExpl = explArea.value;
    var fix = fixes[id] || {};
    if (newAns) fix.answer = newAns;
    fix.explanation = newExpl;
    fixes[id] = fix;
    saveFixes();
    toast("Local fix saved \u2014 only visible to you, never applied to the shipped dataset.");
    renderAuditList();
  });
  var revertBtn = el("button", { class: "btn sm" }, ["Revert to original"]);
  on(revertBtn, "click", function () { delete fixes[id]; saveFixes(); toast("Local fix removed."); renderAuditList(); });
  var row = el("div", { style: "display:flex;gap:8px;" }, [saveBtn, revertBtn]);
  form.appendChild(row);
  card.appendChild(form);
  return card;
}

function buildFixedDataset() {
  return PYQ_DATA.map(function (base) {
    var fx = fixes[base.id];
    return fx ? Object.assign({}, base, fx) : base;
  });
}
on($("#a-export-json"), "click", function () {
  downloadBlob("pharmacist_pyq_fixed_dataset.json", JSON.stringify(buildFixedDataset(), null, 2), "application/json");
});
on($("#a-export-csv"), "click", function () {
  var headers = ["id", "exam_folder", "test", "no", "question", "A", "B", "C", "D", "answer", "original_answer", "explanation", "subject", "flags", "audit_note"];
  var rows = buildFixedDataset().map(function (r) { return Object.assign({}, r, { flags: (r.flags || []).join("|") }); });
  downloadBlob("pharmacist_pyq_fixed_dataset.csv", toCSV(rows, headers), "text/csv");
});


/* ============================= BACKUP MODAL ============================= */
on($("#backup-btn"), "click", function () { if ($("#backup-modal")) $("#backup-modal").hidden = false; });
on($("#backup-close"), "click", function () { if ($("#backup-modal")) $("#backup-modal").hidden = true; });
on($("#backup-modal"), "click", function (e) { if (e.target === $("#backup-modal")) $("#backup-modal").hidden = true; });
on($("#backup-export"), "click", function () {
  var payload = buildBackupPayload();
  var ok = downloadBlob("pharmacist_pyq_backup_" + new Date().toISOString().slice(0, 10) + ".json", JSON.stringify(payload, null, 2), "application/json");
  if (ok) toast("Backup downloaded.");
});
on($("#backup-import-file"), "change", function (e) {
  var file = e.target.files && e.target.files[0];
  var msgEl = $("#backup-import-msg");
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function () {
    var parsed;
    try { parsed = JSON.parse(reader.result); }
    catch (err) {
      if (msgEl) msgEl.innerHTML = "<span style='color:var(--bad)'>\u274C Could not parse this file as JSON. Nothing was changed.</span>";
      return;
    }
    var result = importBackup(parsed);
    if (result.ok) {
      if (msgEl) msgEl.innerHTML = "<span style='color:var(--ok)'>\u2705 Backup restored successfully.</span>";
      toast("Backup restored.");
      applyTheme();
      renderPracticeList(); renderProgressPage(); renderAuditPage();
    } else {
      if (msgEl) msgEl.innerHTML = "<span style='color:var(--bad)'>\u274C This file is not a valid backup:<br>" + esc(result.errors.join(" ")) + "<br>Your current data was left unchanged.</span>";
    }
  };
  reader.onerror = function () { if (msgEl) msgEl.textContent = "Could not read the selected file."; };
  reader.readAsText(file);
});

/* ============================= FAQ ACCORDION ============================= */
$$(".faq-item").forEach(function (item) {
  var q = $(".faq-q", item);
  if (!q) return;
  function toggle() {
    var open = item.classList.toggle("open");
    q.setAttribute("aria-expanded", open ? "true" : "false");
  }
  on(q, "click", toggle);
  on(q, "keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
});

/* ============================= INIT ============================= */
function clearStartupBanner() {
  var b = document.getElementById("startup-banner");
  if (b && b.parentNode) b.parentNode.removeChild(b);
}
function showFatalStartupError(msg) {
  var b = document.getElementById("startup-banner");
  if (!b) return;
  b.innerHTML =
    "<div style='max-width:620px;'>" +
    "<div style='font-size:18px;font-weight:bold;margin-bottom:10px;'>\u26A0\uFE0F This file could not load its question data</div>" +
    "<div style='font-size:13px;line-height:1.6;margin-bottom:14px;'>" + String(msg).replace(/[&<>]/g, function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;"}[c];}) + "</div>" +
    "<div style='font-size:12px;opacity:.75;'>Try re-downloading or re-copying this file (it needs to arrive completely and unmodified, as a single .html file), then reopen it. If this keeps happening, note this exact message and report it.</div>" +
    "</div>";
}
function init() {
  try {
    if (PYQ_LOAD_ERROR) {
      showFatalStartupError(PYQ_LOAD_ERROR);
      return;
    }
    applyPracticeFilters();
    handleDeepLink();
    handleExamVisibility();
    if (!Store.isHealthy()) {
      toast("\u26A0\uFE0F This browser is blocking local storage (private/incognito mode or storage disabled). The app will still work, but nothing will be saved after you close this tab.", 6000);
    }
    clearStartupBanner();
  } catch (e) {
    showFatalStartupError((e && e.message) ? e.message : String(e));
  }
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}


