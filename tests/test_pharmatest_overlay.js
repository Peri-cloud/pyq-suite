// PharmaTest Cross-Audit & Non-Destructive Explanation Overlay tests.
// Run: node tests/test_pharmatest_overlay.js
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
const byId = new Map(bank.map(r => [r.id, r]));
const prov = JSON.parse(fs.readFileSync(path.join('data', 'provenance.json'), 'utf8'));
const pracFolders = new Set(prov.folders.filter(f => f.record_type === 'practice_set').map(f => f.exam_folder));

// 2. Verify data/explanation_overlay.json & .js
const jsonPath = path.join('data', 'explanation_overlay.json');
const jsPath = path.join('data', 'explanation_overlay.js');
check(fs.existsSync(jsonPath) && fs.existsSync(jsPath), 'explanation_overlay JSON & JS exist');
const ov = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(jsPath, 'utf8'), sb);
check(sb.window.PYQ_EXPLANATION_OVERLAY && sb.window.PYQ_EXPLANATION_OVERLAY.records, 'explanation_overlay.js exports window.PYQ_EXPLANATION_OVERLAY');
check(ov.source_sha256 === EXPECTED_PYQ_SHA256, 'overlay source_sha256 matches #pyq-data-json');

// 3. Strictly non-destructive: EVERY overlay record targets a historical row with EMPTY built-in explanation, never junk, never verified
const keys = Object.keys(ov.records || {});
check(keys.length >= 200, `overlay fills >= 200 missing historical explanations (got ${keys.length})`);
let badTarget = 0, overwriteAttempt = 0, pracLeak = 0, badStatus = 0, junkLeak = 0;
for (const k of keys) {
  const rec = ov.records[k];
  const row = byId.get(Number(k));
  if (!row) { badTarget++; continue; }
  if (pracFolders.has(row.exam_folder)) pracLeak++;
  if (String(row.explanation || '').trim().length > 0) overwriteAttempt++;
  if (rec.status !== 'unverified' || rec.source !== 'pharmatest_secondary_unverified') badStatus++;
  if (!String(rec.explanation || '').trim() || rec.pt_code === 'PT-000029') junkLeak++;
}
check(badTarget === 0, `0 missing target IDs (got ${badTarget})`);
check(pracLeak === 0, `0 PHARMATEST.IN rows targeted (got ${pracLeak})`);
check(overwriteAttempt === 0, `0 built-in explanations overwritten (got ${overwriteAttempt})`);
check(badStatus === 0, `all overlay entries marked unverified secondary (bad=${badStatus})`);
check(junkLeak === 0, `0 junk/empty explanations in overlay (got ${junkLeak})`);

// 4. Verify PHARMATEST_AUDIT_DIFF.md exists with all 3 review sections
const diffPath = 'PHARMATEST_AUDIT_DIFF.md';
check(fs.existsSync(diffPath), 'PHARMATEST_AUDIT_DIFF.md exists');
const diffMd = fs.readFileSync(diffPath, 'utf8');
check(diffMd.includes('KEY_MISMATCH') && diffMd.includes('TNMRB') && diffMd.includes('Substantive Answer Disagreements'), 'PHARMATEST_AUDIT_DIFF.md contains all 3 review sections');

// 5. Verify index.html & sw.js wiring
check(html.includes('data/explanation_overlay.js'), 'index.html loads data/explanation_overlay.js');
check(html.includes('appendExplanationContent'), 'index.html uses appendExplanationContent helper');
check(html.includes('Secondary (Unverified'), 'index.html labels secondary overlay clearly');
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v(1[3-9]|[2-9]\d)/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v13 or newer');
check(sw.includes("'data/explanation_overlay.js'"), 'sw.js precaches data/explanation_overlay.js');

console.log('pharmatest overlay summary:', ov.stats);
console.log('pharmatest overlay checks done, failures:', fails);
process.exit(fails ? 1 : 0);
