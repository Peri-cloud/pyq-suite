// Phase 3 verification tests for pyq-suite-site.
// Run: node tests/test_phase3_reasoning.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const EXPECTED_PYQ_SHA256 = '216e4cbc75c822a1cd8301257cd07cc3992dccc91b54e5ac8fcb6ae0bb5c379a';
const REQUIRED_ARCHETYPES = [
  'direct_factual_recall',
  'negative_stem',
  'clinical_vignette',
  'calculation',
  'same_class_distractor',
  'assertion_reason',
  'statement_combination',
];
const VALID_OPT_STATUSES = new Set([
  'supported',
  'contradicted',
  'conditionally_true',
  'incomplete',
  'ambiguous',
  'unverified',
]);
const VALID_VERIF_STATUSES = new Set(['verified', 'needs_human_review', 'conflict']);
const REQUIRED_SRC_KEYS = [
  'title',
  'authority_or_author',
  'source_type',
  'edition_or_version',
  'publication_or_effective_date',
  'claim_supported',
];

let fails = 0;
function check(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    fails++;
  }
}

// 1. #pyq-data-json SHA-256 immutability
const html = fs.readFileSync('index.html', 'utf8');
const marker = 'id="pyq-data-json">';
const a = html.indexOf(marker) + marker.length;
const b = html.indexOf('</script>', a);
check(a >= marker.length && b > a, '#pyq-data-json block located');
const rawPyq = html.slice(a, b);
const actualSha = crypto.createHash('sha256').update(Buffer.from(rawPyq, 'utf8')).digest('hex');
check(actualSha === EXPECTED_PYQ_SHA256, `#pyq-data-json SHA-256 mismatch: expected ${EXPECTED_PYQ_SHA256}, got ${actualSha}`);
console.log('pyq-data-json SHA-256:', actualSha);
const pyqData = JSON.parse(rawPyq);
const byId = new Map();
for (const r of pyqData) byId.set(r.id, r);

// 2. data/reasoning_pilot.json and data/reasoning_pilot.js
const jsonPath = path.join('data', 'reasoning_pilot.json');
const jsPath = path.join('data', 'reasoning_pilot.js');
check(fs.existsSync(jsonPath), 'data/reasoning_pilot.json exists');
check(fs.existsSync(jsPath), 'data/reasoning_pilot.js exists');

const pilot = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const pilotSandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(jsPath, 'utf8'), pilotSandbox);
check(pilotSandbox.window.PYQ_REASONING_PILOT && Array.isArray(pilotSandbox.window.PYQ_REASONING_PILOT.records), 'reasoning_pilot.js exports window.PYQ_REASONING_PILOT.records');
check(pilot.records.length === 25, `pilot record count == 25 (got ${pilot.records.length})`);

const seenIds = new Set();
const archCounts = {};
let conflictOrReview = 0;
let conflictCount = 0;
let badVerified = 0;
let badOptions = 0;
let tnmrbConflicts = 0;

for (const rec of pilot.records) {
  check(!seenIds.has(rec.question_id), `duplicate pilot question_id ${rec.question_id}`);
  seenIds.add(rec.question_id);
  const src = byId.get(rec.question_id);
  check(!!src, `pilot question_id ${rec.question_id} exists in #pyq-data-json`);

  archCounts[rec.archetype] = (archCounts[rec.archetype] || 0) + 1;

  for (const field of ['question_demand', 'governing_principle', 'examiner_twist', 'fast_safe_method', 'memory_hook']) {
    check(typeof rec[field] === 'string' && rec[field].trim().length > 0, `#${rec.question_id} has non-empty ${field}`);
  }
  check(Array.isArray(rec.critical_clues) && rec.critical_clues.length > 0, `#${rec.question_id} has critical_clues[]`);

  // Every option A-D has independent status + required fields
  for (const k of ['A', 'B', 'C', 'D']) {
    const oa = rec.options_audit && rec.options_audit[k];
    if (!oa || !VALID_OPT_STATUSES.has(oa.status) || !oa.reason || !oa.distractor_misconception || !oa.minimal_change_to_correct) {
      badOptions++;
      check(false, `#${rec.question_id} option ${k} missing required audit field or invalid status`);
    }
  }

  // Strict fact_check rule
  const fc = rec.fact_check;
  check(fc && VALID_VERIF_STATUSES.has(fc.verification_status), `#${rec.question_id} has valid verification_status`);
  check(fc && Array.isArray(fc.verification_sources), `#${rec.question_id} has verification_sources[]`);
  if (fc) {
    if (fc.verification_status === 'conflict' || fc.verification_status === 'needs_human_review') conflictOrReview++;
    if (fc.verification_status === 'conflict') conflictCount++;
    if (src && src.test && src.test.startsWith('TNMRB') && fc.verification_status === 'conflict') tnmrbConflicts++;
    if (fc.verification_status === 'verified') {
      if (!Array.isArray(fc.verification_sources) || fc.verification_sources.length === 0) {
        badVerified++;
      } else {
        for (const s of fc.verification_sources) {
          for (const rk of REQUIRED_SRC_KEYS) {
            if (!s[rk] || typeof s[rk] !== 'string' || !s[rk].trim()) badVerified++;
          }
        }
      }
    }
  }
}

for (const arch of REQUIRED_ARCHETYPES) {
  check((archCounts[arch] || 0) >= 1, `archetype ${arch} covered (count=${archCounts[arch] || 0})`);
}
check(conflictOrReview >= 2, `at least 2 conflict/needs_human_review records (got ${conflictOrReview})`);
check(conflictCount >= 2, `at least 2 conflict records (got ${conflictCount})`);
check(tnmrbConflicts >= 2, `at least 2 TNMRB flagged conflict records (got ${tnmrbConflicts})`);
check(badVerified === 0, `zero records marked verified without full bibliographic sources (bad=${badVerified})`);
check(badOptions === 0, `all 100 pilot options (25×4) independently audited (bad=${badOptions})`);

console.log('archetypes:', JSON.stringify(archCounts));
console.log('conflict:', conflictCount, '| tnmrbConflicts:', tnmrbConflicts, '| conflictOrReview:', conflictOrReview, '| badVerified:', badVerified);

// 3. js/reasoning_coach.js exports cleanly
const coachPath = path.join('js', 'reasoning_coach.js');
check(fs.existsSync(coachPath), 'js/reasoning_coach.js exists');
const coachSandbox = { window: {}, document: { createElement: () => ({}), head: { appendChild: () => {} } } };
vm.runInNewContext(fs.readFileSync(coachPath, 'utf8'), coachSandbox);
const rc = coachSandbox.window.PYQ_REASONING_COACH;
check(rc && typeof rc.decorateCard === 'function' && typeof rc.setEnabled === 'function' && typeof rc.ensurePilotLoaded === 'function', 'reasoning_coach.js exports expected API');
const coachSrc = fs.readFileSync(coachPath, 'utf8');
check(coachSrc.includes('querySelectorAll(".opt-btn")') && coachSrc.includes('rc-opt-wrap'), 'reasoning_coach.js targets real .opt-btn selector via sibling .rc-opt-wrap');
check(html.includes('.rc-locked .opt-btn'), 'Stem Lock CSS targets real .opt-btn selector');

// 4. selectOption() optimization — no full renderPracticeList() call inside selectOption()
const selIdx = html.indexOf('function selectOption(id, letter)');
check(selIdx > 0, 'selectOption() found in index.html');
const selBody = html.slice(selIdx, html.indexOf('\n}', selIdx) + 2);
check(!selBody.includes('renderPracticeList'), 'selectOption() does NOT call renderPracticeList()');
check(selBody.includes('patchQuestionCard(id)'), 'selectOption() calls patchQuestionCard(id)');

// 5. Guided Coach UI hooks & Phase 1/2 intact & duplicate Syllabus nav btn fixed
check(html.includes('id="p-coach-toggle"'), 'Practice page has Guided Coach toggle button');
check(html.includes('id="p-pilot25"'), 'Practice page has Guided Pilot (25) button');
check(html.includes('js/reasoning_coach.js'), 'index.html lazily loads js/reasoning_coach.js');
check((html.match(/data-page="syllabus"/g) || []).length === 1, 'duplicate Syllabus nav button fixed (exactly 1)');
check(html.includes('pyq_audit_triage_v1'), 'Phase 1 pyq_audit_triage_v1 intact');
check(html.includes('js/analytics_lab.js'), 'Phase 2 analytics_lab.js loader intact');

console.log('phase3 checks done, failures:', fails);
process.exit(fails ? 1 : 0);
