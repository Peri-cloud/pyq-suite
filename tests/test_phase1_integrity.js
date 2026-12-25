// Phase 1 integrity verification tests for pyq-suite-site.
// Run: node tests/test_phase1_integrity.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');
const crypto = require('crypto');
const vm = require('vm');

const EXPECTED_PYQ_SHA256 = '216e4cbc75c822a1cd8301257cd07cc3992dccc91b54e5ac8fcb6ae0bb5c379a';
const CANONICAL_CODES = [
  'MISSING_STEM',
  'MISSING_OPTION',
  'MISSING_OPTION_IMAGE',
  'MISSING_ANSWER_KEY',
  'ANSWER_KEY_EXPLANATION_MISMATCH',
  'EXPLANATION_STEM_MISMATCH',
  'DUPLICATE_EXACT',
  'DUPLICATE_NEAR',
  'SUBJECT_LABEL_CONTENT_MISMATCH',
  'LOW_SYLLABUS_CONFIDENCE',
  'AMBIGUOUS_OR_MULTIPLE_VALID_ANSWERS',
  'OUTDATED_OR_VERSION_SENSITIVE_FACT',
  'MISSING_SOURCE_PROVENANCE',
];
const ENTRY_KEYS = ['question_id', 'rule', 'severity', 'evidence', 'status', 'reviewer', 'review_date', 'resolution_note'];
const ALLOWED_STATUSES = new Set(['open', 'resolved', 'accepted', 'false_positive', 'needs_evidence']);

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
check(pyqData.length === 29613, `record count expected 29613, got ${pyqData.length}`);

// 2. data/audit_ledger.json and data/audit_ledger.js
const ledgerPath = path.join('data', 'audit_ledger.json');
const ledgerJsPath = path.join('data', 'audit_ledger.js');
check(fs.existsSync(ledgerPath), 'data/audit_ledger.json exists');
check(fs.existsSync(ledgerJsPath), 'data/audit_ledger.js exists');

const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
check(ledger.source_sha256 === EXPECTED_PYQ_SHA256, 'audit_ledger source_sha256 matches baseline');
check(ledger.total_records === 29613, 'audit_ledger total_records == 29613');

// Verify file:// JS wrapper loads cleanly and sets window.PYQ_AUDIT_LEDGER
const ledgerSandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(ledgerJsPath, 'utf8'), ledgerSandbox);
check(ledgerSandbox.window.PYQ_AUDIT_LEDGER && Array.isArray(ledgerSandbox.window.PYQ_AUDIT_LEDGER.entries), 'audit_ledger.js sets window.PYQ_AUDIT_LEDGER');
check(ledgerSandbox.window.PYQ_AUDIT_LEDGER.entries.length === ledger.entries.length, 'audit_ledger.js entry count matches JSON');

// Verify all 13 canonical audit codes exist in canonical_codes and by_rule
for (const code of CANONICAL_CODES) {
  check((ledger.canonical_codes || []).includes(code), `canonical_codes includes ${code}`);
  check(ledger.summary && ledger.summary.by_rule && typeof ledger.summary.by_rule[code] === 'number', `summary.by_rule has numeric ${code}`);
  check(ledger.summary.by_rule[code] > 0, `summary.by_rule[${code}] > 0 (got ${ledger.summary.by_rule[code]})`);
}

// Verify entry schema (spot check all entries)
let badSchema = 0;
let badStatus = 0;
const dupConflictHighIds = new Set();
let brokenImgEntries = 0;
for (const e of ledger.entries) {
  for (const k of ENTRY_KEYS) {
    if (!(k in e)) { badSchema++; break; }
  }
  if (!ALLOWED_STATUSES.has(e.status)) badStatus++;
  if (e.rule === 'DUPLICATE_EXACT' && e.severity === 'high') dupConflictHighIds.add(e.question_id);
  if (e.rule === 'MISSING_OPTION_IMAGE') brokenImgEntries++;
}
check(badSchema === 0, `all ledger entries have 8 required keys (bad=${badSchema})`);
check(badStatus === 0, `all ledger entries have valid status (bad=${badStatus})`);

// Verify cohorts: >=55 conflicting duplicate clusters, 11 broken image URLs, 289 unflagged empty expl, 23 gaps, 20 TNMRB
const s = ledger.summary;
console.log('audit summary:', JSON.stringify({
  total_entries: s.total_entries,
  unique_questions: s.unique_questions_with_entries,
  conflicting_duplicate_clusters: s.conflicting_duplicate_clusters,
  broken_image_urls: s.broken_image_urls,
  unflagged_empty_explanations: s.unflagged_empty_explanations,
  known_data_gaps: s.known_data_gaps,
  tnmrb_flagged_review: s.tnmrb_flagged_review,
}));
check(s.conflicting_duplicate_clusters >= 55, `conflicting_duplicate_clusters >= 55 (got ${s.conflicting_duplicate_clusters})`);
check((ledger.cohorts.conflicting_duplicate_clusters || []).length === s.conflicting_duplicate_clusters, 'cohorts.conflicting_duplicate_clusters length matches summary');
for (const c of ledger.cohorts.conflicting_duplicate_clusters || []) {
  for (const r of c.records || []) {
    check(dupConflictHighIds.has(r.id), `conflicting dup record #${r.id} has high-severity DUPLICATE_EXACT entry`);
  }
}
check(s.broken_image_urls === 11, `broken_image_urls == 11 (got ${s.broken_image_urls})`);
check(brokenImgEntries >= 11, `MISSING_OPTION_IMAGE entries >= 11 (got ${brokenImgEntries})`);
check((ledger.cohorts.broken_image_urls || []).length === 11, 'cohorts.broken_image_urls length == 11');
check(s.unflagged_empty_explanations === 289, `unflagged_empty_explanations == 289 (got ${s.unflagged_empty_explanations})`);
check(s.known_data_gaps === 23, `known_data_gaps == 23 (got ${s.known_data_gaps})`);
check(s.tnmrb_flagged_review === 20, `tnmrb_flagged_review == 20 (got ${s.tnmrb_flagged_review})`);

// 3. data/provenance.json and data/provenance.js
const provPath = path.join('data', 'provenance.json');
const provJsPath = path.join('data', 'provenance.js');
check(fs.existsSync(provPath), 'data/provenance.json exists');
check(fs.existsSync(provJsPath), 'data/provenance.js exists');

const prov = JSON.parse(fs.readFileSync(provPath, 'utf8'));
const provSandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(provJsPath, 'utf8'), provSandbox);
check(provSandbox.window.PYQ_PROVENANCE && Array.isArray(provSandbox.window.PYQ_PROVENANCE.tests), 'provenance.js sets window.PYQ_PROVENANCE');
check(prov.source_sha256 === EXPECTED_PYQ_SHA256, 'provenance source_sha256 matches baseline');
check(prov.summary.total_records === 29613, 'provenance total_records == 29613');
check(prov.summary.practice_set_records === 8801, 'provenance practice_set_records == 8801');
check(prov.summary.historical_pyq_unverified_records === 20812, 'provenance historical_pyq_unverified_records == 20812');
check(prov.summary.folders_total === 37, 'provenance folders_total == 37');
check(prov.summary.folders_practice_set === 1, 'provenance folders_practice_set == 1');
check(prov.summary.folders_historical_pyq_unverified === 36, 'provenance folders_historical_pyq_unverified == 36');
check(prov.summary.option_order_verified_count === 0, 'all option_order_verified are false');
for (const f of prov.folders) {
  if (f.exam_folder === 'PHARMATEST.IN PRACTICE SETS') {
    check(f.record_type === 'practice_set', 'PHARMATEST folder tagged practice_set');
  } else {
    check(f.record_type === 'historical_pyq_unverified', `folder ${f.exam_folder} tagged historical_pyq_unverified`);
  }
  check(f.option_order_verified === false, `folder ${f.exam_folder} option_order_verified === false`);
}
for (const t of prov.tests) {
  check(t.option_order_verified === false, `test ${t.test} option_order_verified === false`);
}
console.log('provenance summary:', JSON.stringify(prov.summary));

// 4. Audit UI wiring checks
check(html.includes('data/audit_ledger.js'), 'index.html references data/audit_ledger.js');
check(html.includes('data/provenance.js'), 'index.html references data/provenance.js');
check(html.includes('pyq_userflags_v2'), 'index.html includes pyq_userflags_v2');
check(html.includes('pyq_audit_triage_v1'), 'index.html includes pyq_audit_triage_v1');
check(html.includes('auditTriage: auditTriage'), 'buildBackupPayload includes auditTriage');

// 5. tools/add_pyq.py --dry-run serialization check
const tmpJson = path.join(os.tmpdir(), 'pyq_phase1_dryrun_test.json');
fs.writeFileSync(tmpJson, JSON.stringify([{
  exam_folder: 'TEST_DRY_RUN_ONLY',
  test: 'DRY_RUN_2026',
  question: 'Unique dry-run serialization check question XYZ-987654?',
  A: 'Alpha', B: 'Beta', C: 'Gamma', D: 'Delta',
  answer: 'A',
  explanation: 'Dry-run test only.',
  year: 2026
}]));
const pythonCandidates = [
  'C:\\Users\\perik\\AppData\\Local\\Python\\bin\\python.exe',
  'python',
  'python3',
];
let pyExe = null;
for (const cand of pythonCandidates) {
  if (cand.includes('\\') && !fs.existsSync(cand)) continue;
  try {
    cp.execFileSync(cand, ['--version'], { stdio: 'pipe' });
    pyExe = cand;
    break;
  } catch (e) { /* try next */ }
}
check(!!pyExe, 'python executable available for add_pyq.py --dry-run');
if (pyExe) {
  try {
    const out = cp.execFileSync(pyExe, [path.join('tools', 'add_pyq.py'), tmpJson, '--dry-run'], { encoding: 'utf8' });
    console.log('add_pyq.py --dry-run:', out.trim().replace(/\r?\n/g, ' | '));
    check(out.includes('new questions: 1') && out.includes('(nothing written)'), 'add_pyq.py --dry-run reports 1 new question and nothing written');
  } catch (e) {
    check(false, 'add_pyq.py --dry-run failed: ' + (e.stderr || e.message));
  }
}
try { fs.unlinkSync(tmpJson); } catch (e) { /* ignore */ }

console.log('phase1 checks done, failures:', fails);
process.exit(fails ? 1 : 0);
