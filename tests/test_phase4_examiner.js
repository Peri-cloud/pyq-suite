// Phase 4 verification tests for pyq-suite-site.
// Run: node tests/test_phase4_examiner.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const EXPECTED_PYQ_SHA256 = '216e4cbc75c822a1cd8301257cd07cc3992dccc91b54e5ac8fcb6ae0bb5c379a';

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
const rawPyq = html.slice(a, b);
const actualSha = crypto.createHash('sha256').update(Buffer.from(rawPyq, 'utf8')).digest('hex');
check(actualSha === EXPECTED_PYQ_SHA256, `#pyq-data-json SHA-256 mismatch: expected ${EXPECTED_PYQ_SHA256}, got ${actualSha}`);
console.log('pyq-data-json SHA-256:', actualSha);
const pyqData = JSON.parse(rawPyq);
const byId = new Map();
for (const r of pyqData) byId.set(r.id, r);

// 2. data/examiner_index.json and data/examiner_index.js
const exPath = path.join('data', 'examiner_index.json');
const exJsPath = path.join('data', 'examiner_index.js');
check(fs.existsSync(exPath), 'data/examiner_index.json exists');
check(fs.existsSync(exJsPath), 'data/examiner_index.js exists');

const ex = JSON.parse(fs.readFileSync(exPath, 'utf8'));
const exSandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(exJsPath, 'utf8'), exSandbox);
check(exSandbox.window.PYQ_EXAMINER_INDEX && Array.isArray(exSandbox.window.PYQ_EXAMINER_INDEX.rows), 'examiner_index.js sets window.PYQ_EXAMINER_INDEX');
check(ex.source_sha256 === EXPECTED_PYQ_SHA256, 'examiner_index source_sha256 matches baseline');
check(ex.option_order_verified === false, 'examiner_index option_order_verified === false');
check(ex.generated_variants_included_in_stats === 0, 'generated_variants_included_in_stats === 0');
check(typeof ex.anti_folklore_warning === 'string' && ex.anti_folklore_warning.length > 20, 'anti_folklore_warning present');

// 3. Reconcile A+B+C+D === denominator, percentages, exclusions
const s = ex.summary;
const ops = s.option_position_stats;
const sumABCD = ops.counts.A + ops.counts.B + ops.counts.C + ops.counts.D;
const sumPct = ops.percentages.A + ops.percentages.B + ops.percentages.C + ops.percentages.D;
console.log('opt stats:', JSON.stringify(ops));
check(sumABCD === ops.denominator, `A+B+C+D (${sumABCD}) === denominator (${ops.denominator})`);
check(Math.abs(sumPct - 100) <= 0.05, `percentages sum within 0.05 of 100% (got ${sumPct.toFixed(2)})`);
check(ops.excluded_practice_sets === 8801, `excluded_practice_sets === 8801 (got ${ops.excluded_practice_sets})`);
check(ops.excluded_flagged_keys > 0, `excluded_flagged_keys > 0 (got ${ops.excluded_flagged_keys})`);
check(ops.denominator + ops.excluded_flagged_keys === 20812, 'denominator + excluded_flagged_keys === 20812');
check(s.historical_pyq_records + s.excluded_practice_sets === 29613, 'historical + practice_set === 29613');
check(ex.rows.length === 20812, `compact rows length === 20812 (got ${ex.rows.length})`);

// Verify ZERO PHARMATEST.IN rows appear in lookups.folders or rows
check(!ex.lookups.folders.includes('PHARMATEST.IN PRACTICE SETS'), 'PHARMATEST.IN PRACTICE SETS excluded from examiner_index folders');

// Verify all 18 formats exist
check(ex.lookups.formats.length === 18, `18 canonical formats present (got ${ex.lookups.formats.length})`);
// Verify flagged & conflicting duplicate rows are marked excluded (row[8] === 1)
const ledger = JSON.parse(fs.readFileSync(path.join('data', 'audit_ledger.json'), 'utf8'));
const conflictIds = new Set();
for (const c of ledger.cohorts.conflicting_duplicate_clusters) for (const rec of c.records) conflictIds.add(rec.id);
let leakedConflict = 0;
let leakedReviewFlag = 0;
const rowById = new Map();
const REV = new Set(['KEY_MISMATCH', 'MISSING_DATA', 'ANSWER_KEY_NOT_IN_OPTIONS', 'WRONG_EXPLANATION']);
for (const r of ex.rows) {
  rowById.set(r[0], r);
  if (conflictIds.has(r[0]) && r[8] !== 1) leakedConflict++;
  const src = byId.get(r[0]);
  if (src && (src.flags || []).some(f => REV.has(f)) && r[8] !== 1) leakedReviewFlag++;
}
check(leakedConflict === 0, `all conflicting duplicate rows excluded from A/B/C/D (leaked=${leakedConflict})`);
check(leakedReviewFlag === 0, `all review-flagged rows excluded from A/B/C/D (leaked=${leakedReviewFlag})`);

// 4. data/generated_variants.json and .js strictly isolated
const gvPath = path.join('data', 'generated_variants.json');
const gvJsPath = path.join('data', 'generated_variants.js');
check(fs.existsSync(gvPath), 'data/generated_variants.json exists');
check(fs.existsSync(gvJsPath), 'data/generated_variants.js exists');
const gv = JSON.parse(fs.readFileSync(gvPath, 'utf8'));
const gvSandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(gvJsPath, 'utf8'), gvSandbox);
check(gvSandbox.window.PYQ_GENERATED_VARIANTS && Array.isArray(gvSandbox.window.PYQ_GENERATED_VARIANTS.variants), 'generated_variants.js exports window.PYQ_GENERATED_VARIANTS');
check(gv.variants.length === 10, `generated_variants count == 10 (got ${gv.variants.length})`);
for (const v of gv.variants) {
  check(v.record_type === 'ai_generated_variant', `${v.variant_id} record_type === "ai_generated_variant"`);
  check(byId.has(v.parent_question_id), `${v.variant_id} parent_question_id #${v.parent_question_id} exists in #pyq-data-json`);
  check(!rowById.has(v.variant_id), `${v.variant_id} not in examiner_index historical rows`);
  check(typeof v.transformation_type === 'string' && v.transformation_type.length > 0, `${v.variant_id} has transformation_type`);
}

// 5. js/examiner_lab.js API & index.html hooks
const labPath = path.join('js', 'examiner_lab.js');
check(fs.existsSync(labPath), 'js/examiner_lab.js exists');
const labSandbox = { window: {}, document: { createElement: () => ({}), head: { appendChild: () => {} } } };
vm.runInNewContext(fs.readFileSync(labPath, 'utf8'), labSandbox);
check(labSandbox.window.PYQ_EXAMINER_LAB && typeof labSandbox.window.PYQ_EXAMINER_LAB.mount === 'function', 'examiner_lab.js exports window.PYQ_EXAMINER_LAB.mount');
check(html.includes('id="page-examiner"'), 'index.html has #page-examiner section');
check(html.includes('data-page="examiner"'), 'index.html has Examiner Lab nav button');
check(html.includes('js/examiner_lab.js'), 'index.html lazily loads js/examiner_lab.js');
const labSrc = fs.readFileSync(labPath, 'utf8');
check(labSrc.includes('AI-GENERATED PRACTICE VARIANT'), 'examiner_lab.js renders explicit AI-GENERATED PRACTICE VARIANT badge');
check(labSrc.includes('ANTI-FOLKLORE WARNING'), 'examiner_lab.js renders explicit anti-folklore warning');

console.log('phase4 checks done, failures:', fails);
process.exit(fails ? 1 : 0);
