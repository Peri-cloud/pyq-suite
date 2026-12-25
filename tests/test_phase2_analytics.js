// Phase 2 verification tests for pyq-suite-site.
// Run: node tests/test_phase2_analytics.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const EXPECTED_PYQ_SHA256 = '216e4cbc75c822a1cd8301257cd07cc3992dccc91b54e5ac8fcb6ae0bb5c379a';
const REQUIRED_PROFILES = [
  'nit_puducherry_2027',
  'tnmrb_pharmacist',
  'rrb_pharmacist',
  'aiims_pharmacist',
  'esic_pharmacist',
  'dsssb_pharmacist',
  'cghs_pharmacist',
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

// 2. Provenance partition: historical PYQ total == 20,812 (excl. 8,801 practice sets)
const prov = JSON.parse(fs.readFileSync(path.join('data', 'provenance.json'), 'utf8'));
const practiceFolders = new Set(prov.folders.filter(f => f.record_type === 'practice_set').map(f => f.exam_folder));
const histCount = pyqData.filter(r => !practiceFolders.has(r.exam_folder)).length;
const pracCount = pyqData.filter(r => practiceFolders.has(r.exam_folder)).length;
console.log('partition: historical =', histCount, '| practice_set =', pracCount);
check(histCount === 20812, `historical PYQ total expected 20812, got ${histCount}`);
check(pracCount === 8801, `practice_set total expected 8801, got ${pracCount}`);
check(histCount + pracCount === 29613, 'historical + practice_set == 29613');

// 3. Exam profiles JSON & file:// JS sidecar
const profPath = path.join('syllabus', 'exam_profiles.json');
const profJsPath = path.join('data', 'exam_profiles.js');
check(fs.existsSync(profPath), 'syllabus/exam_profiles.json exists');
check(fs.existsSync(profJsPath), 'data/exam_profiles.js exists');
const profObj = JSON.parse(fs.readFileSync(profPath, 'utf8'));
const profSandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(profJsPath, 'utf8'), profSandbox);
check(profSandbox.window.PYQ_EXAM_PROFILES && Array.isArray(profSandbox.window.PYQ_EXAM_PROFILES.profiles), 'data/exam_profiles.js sets window.PYQ_EXAM_PROFILES');

const byId = {};
for (const p of profObj.profiles) byId[p.id] = p;
for (const id of REQUIRED_PROFILES) {
  check(!!byId[id], `profile ${id} present`);
  if (byId[id]) check(byId[id].pool_with_other_exams === false, `profile ${id} pool_with_other_exams === false`);
}
const nit = byId.nit_puducherry_2027;
check(nit && nit.pattern_status === 'user_supplied_unverified', `nit_puducherry_2027 pattern_status === "user_supplied_unverified" (got ${nit && nit.pattern_status})`);
check(nit && nit.pyq_coverage_count === 0, `nit_puducherry_2027 pyq_coverage_count === 0 (got ${nit && nit.pyq_coverage_count})`);
check(nit && nit.structure && nit.structure.total_questions === 52 && nit.structure.total_marks === 100 && nit.structure.duration_minutes === 120, 'nit_puducherry_2027 structure is 52 Qs / 100 marks / 120 min');

for (const id of ['rrb_pharmacist', 'aiims_pharmacist', 'esic_pharmacist', 'dsssb_pharmacist', 'cghs_pharmacist']) {
  check(byId[id] && byId[id].pattern_status === 'needs_official_verification', `${id} pattern_status === "needs_official_verification"`);
}
// Reconcile profile pyq_coverage_count against actual records
for (const p of profObj.profiles) {
  const fset = new Set(p.exam_folders || []);
  const actual = pyqData.filter(r => fset.has(r.exam_folder)).length;
  check(actual === p.pyq_coverage_count, `profile ${p.id} pyq_coverage_count (${p.pyq_coverage_count}) matches actual bank count (${actual})`);
}

// 4. Cross-subject `extra` tags in syllabus/syllabus-tags.json
const stags = JSON.parse(fs.readFileSync(path.join('syllabus', 'syllabus-tags.json'), 'utf8'));
const validTopics = new Set(stags.topics.map(t => t[0]));
const topicSubject = {};
for (const t of stags.topics) topicSubject[t[0]] = t[1];

check(stags.extra && typeof stags.extra === 'object' && !Array.isArray(stags.extra), 'syllabus-tags.json has extra object');
const extraKeys = Object.keys(stags.extra || {});
console.log('questions with cross-subject extra tags:', extraKeys.length);
check(extraKeys.length > 0, 'at least some questions have cross-subject extra tags');
let badExtra = 0, sameSubjExtra = 0, tooManyExtra = 0, totalLinks = 0;
for (const qid of extraKeys) {
  const arr = stags.extra[qid];
  if (!Array.isArray(arr)) { badExtra++; continue; }
  if (arr.length > 3) tooManyExtra++;
  const primaryTid = (stags.tags[qid] || '').split(':')[0];
  const primarySub = topicSubject[primaryTid];
  for (const et of arr) {
    totalLinks++;
    if (!validTopics.has(et)) badExtra++;
    if (primarySub && topicSubject[et] === primarySub) sameSubjExtra++;
  }
}
console.log('total extra links:', totalLinks, '| bad:', badExtra, '| same-subject:', sameSubjExtra, '| >3:', tooManyExtra);
check(badExtra === 0, `all extra topic IDs valid (bad=${badExtra})`);
check(sameSubjExtra === 0, `all extra topic IDs are cross-subject (same-subject=${sameSubjExtra})`);
check(tooManyExtra === 0, `no question has >3 extra tags (over=${tooManyExtra})`);

// 5. syllabus/ANALYSIS.md excludes PHARMATEST from historical tables
const analysis = fs.readFileSync(path.join('syllabus', 'ANALYSIS.md'), 'utf8');
check(analysis.includes('20,812'), 'ANALYSIS.md reports 20,812 historical PYQs');
check(analysis.includes('8,801'), 'ANALYSIS.md reports 8,801 excluded practice-set rows separately');
check(analysis.includes('Separate: Practice Sets'), 'ANALYSIS.md has separate Practice Sets section');

// 6. js/analytics_lab.js syntax & Phase 1 Audit untouched in index.html
const labPath = path.join('js', 'analytics_lab.js');
check(fs.existsSync(labPath), 'js/analytics_lab.js exists');
const labSandbox = { window: {}, document: { createElement: () => ({}), head: { appendChild: () => {} } } };
vm.runInNewContext(fs.readFileSync(labPath, 'utf8'), labSandbox);
check(labSandbox.window.PYQ_ANALYTICS_LAB && typeof labSandbox.window.PYQ_ANALYTICS_LAB.mount === 'function', 'analytics_lab.js exports window.PYQ_ANALYTICS_LAB.mount');

// Verify Phase 1 Audit hooks remain intact
check(html.includes('pyq_audit_triage_v1'), 'Phase 1 pyq_audit_triage_v1 preserved in index.html');
check(html.includes('data/audit_ledger.js'), 'Phase 1 audit_ledger.js loader preserved in index.html');
check(html.includes('auditTriage: auditTriage'), 'Phase 1 auditTriage backup preserved in index.html');
// Verify injected #pyq-syllabus-json carries extra
const sa = html.indexOf('id="pyq-syllabus-json">') + 'id="pyq-syllabus-json">'.length;
const sb = html.indexOf('</script>', sa);
const injSyl = JSON.parse(html.slice(sa, sb));
check(injSyl.tags && injSyl.tags.extra && Object.keys(injSyl.tags.extra).length === extraKeys.length, 'injected #pyq-syllabus-json contains all extra cross-subject tags');
check(html.includes('js/analytics_lab.js'), 'index.html syllabus tab lazily loads js/analytics_lab.js');

console.log('phase2 checks done, failures:', fails);
process.exit(fails ? 1 : 0);
