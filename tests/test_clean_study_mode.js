// Clean Study Mode (Default ON) & data/clean_filter.js tests.
// Run: node tests/test_clean_study_mode.js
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

const bank = JSON.parse(rawPyq);
const prov = JSON.parse(fs.readFileSync(path.join('data', 'provenance.json'), 'utf8'));
const pracFolders = new Set(prov.folders.filter(f => f.record_type === 'practice_set').map(f => f.exam_folder));
const audit = JSON.parse(fs.readFileSync(path.join('data', 'audit_ledger.json'), 'utf8'));
const ov = JSON.parse(fs.readFileSync(path.join('data', 'explanation_overlay.json'), 'utf8'));

// 2. Load data/clean_filter.js
const cfPath = path.join('data', 'clean_filter.js');
check(fs.existsSync(cfPath), 'data/clean_filter.js exists');
const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(cfPath, 'utf8'), sb);
const hidden = sb.window.PYQ_HIDDEN_IDS;
const stats = sb.window.PYQ_CLEAN_STATS;
check(hidden && typeof hidden === 'object', 'window.PYQ_HIDDEN_IDS exported');
check(stats && stats.source_sha256 === EXPECTED_PYQ_SHA256, 'clean_filter stats source_sha256 matches');

// 3. Verify all severe defects & conflicting clusters & unexplained rows are hidden
const DEFECT_RULES = new Set([
  'ANSWER_KEY_EXPLANATION_MISMATCH', 'EXPLANATION_STEM_MISMATCH',
  'AMBIGUOUS_OR_MULTIPLE_VALID_ANSWERS', 'MISSING_STEM',
  'MISSING_OPTION', 'MISSING_ANSWER_KEY', 'MISSING_OPTION_IMAGE'
]);
let missedRules = 0;
for (const e of audit.entries || []) {
  if (DEFECT_RULES.has(e.rule) && !hidden[String(e.question_id)]) missedRules++;
}
check(missedRules === 0, `0 severe audit defects leaked into clean mode (missed=${missedRules})`);

let missedClusters = 0;
for (const cl of audit.cohorts.conflicting_duplicate_clusters || []) {
  for (const rec of cl.records || []) {
    if (!hidden[String(rec.id)]) missedClusters++;
  }
}
check(missedClusters === 0, `0 conflicting duplicate cluster members leaked (missed=${missedClusters})`);

let cleanTotal = 0, cleanHist = 0, missedNoExp = 0, missedKeyMismatch = 0;
for (const r of bank) {
  const isHidden = !!hidden[String(r.id)];
  if ((r.flags || []).includes('KEY_MISMATCH') && !isHidden) missedKeyMismatch++;
  const hasBuiltIn = String(r.explanation || '').trim().length > 0;
  const ovRec = (ov.records || {})[String(r.id)];
  const hasSafeOv = !!(ovRec && String(ovRec.explanation || '').trim() && ovRec.key_agrees === true);
  if (!hasBuiltIn && !hasSafeOv && !isHidden) missedNoExp++;
  if (!isHidden) {
    cleanTotal++;
    if (!pracFolders.has(r.exam_folder)) cleanHist++;
  }
}
check(missedKeyMismatch === 0, `0 KEY_MISMATCH rows leaked (missed=${missedKeyMismatch})`);
check(missedNoExp === 0, `0 unexplained rows leaked (missed=${missedNoExp})`);
check(cleanHist >= 18000, `>= 18,000 clean historical PYQs kept (got ${cleanHist})`);
check(cleanTotal >= 26500, `>= 26,500 total clean core MCQs kept (got ${cleanTotal})`);

// 4. Verify index.html & sw.js v16 wiring
check(html.includes('data/clean_filter.js'), 'index.html loads data/clean_filter.js');
check(html.includes('pyq_clean_mode_v1'), 'index.html persists pyq_clean_mode_v1');
check(html.includes('id="p-clean-btn"') && html.includes('Clean Only (ON)'), 'Practice filters include Clean Only (ON) pill');
check(html.includes('f.forceClean = cleanStudyMode;'), 'Mock Test pool honors Clean Study Mode');
check(html.includes('isHiddenByCleanMode(id)'), 'matchesFilters checks window.PYQ_HIDDEN_IDS');
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v(1[6-9]|[2-9]\d)/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v16 or newer');
check(sw.includes("'data/clean_filter.js'"), 'sw.js precaches data/clean_filter.js');

console.log('clean study mode summary:', {
  hidden: Object.keys(hidden).length,
  cleanTotal,
  cleanHist,
  cleanPractice: cleanTotal - cleanHist
});
console.log('clean study mode checks done, failures:', fails);
process.exit(fails ? 1 : 0);
