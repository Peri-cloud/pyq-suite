// Audit & Source-Upgrade branch verification tests.
// Run: node tests/test_audit_source_upgrade.js
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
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

// 2. AUDIT_PRIORITY_QUEUE.md generated and complete
const qPath = 'AUDIT_PRIORITY_QUEUE.md';
check(fs.existsSync(qPath), 'AUDIT_PRIORITY_QUEUE.md exists');
const qMd = fs.readFileSync(qPath, 'utf8');
check(qMd.includes('4239'), 'AUDIT_PRIORITY_QUEUE.md surfaces ID 4239 unit error');
check(qMd.includes('16273'), 'AUDIT_PRIORITY_QUEUE.md documents ID 16273 correction note');
check(qMd.includes('| 59 |'), 'AUDIT_PRIORITY_QUEUE.md includes 59 conflicting duplicate clusters');
check(qMd.includes('| 20 |'), 'AUDIT_PRIORITY_QUEUE.md includes 20 TNMRB flagged rows');
check(qMd.includes('| 11 |'), 'AUDIT_PRIORITY_QUEUE.md includes 11 broken image URLs');
check(qMd.includes('| 289 |'), 'AUDIT_PRIORITY_QUEUE.md includes 289 unflagged empty explanations');
check(fs.existsSync(path.join('tools', 'scan_unaudited.py')), 'tools/scan_unaudited.py exists');

// 3. data/verifications.json & .js non-destructive overlay
const vjPath = path.join('data', 'verifications.json');
const vjsPath = path.join('data', 'verifications.js');
check(fs.existsSync(vjPath), 'data/verifications.json exists');
check(fs.existsSync(vjsPath), 'data/verifications.js exists');
const vObj = JSON.parse(fs.readFileSync(vjPath, 'utf8'));
const vSb = { window: {} };
vm.runInNewContext(fs.readFileSync(vjsPath, 'utf8'), vSb);
check(vSb.window.PYQ_VERIFICATIONS && vSb.window.PYQ_VERIFICATIONS.records, 'verifications.js exports window.PYQ_VERIFICATIONS.records');
let badVer = 0;
for (const [k, rec] of Object.entries(vObj.records || {})) {
  if (rec.status === 'verified' && (!Array.isArray(rec.sources) || rec.sources.length === 0)) badVer++;
  check(['pending_human_review', 'conflict', 'verified', 'rejected'].includes(rec.status), `verification #${k} has valid status (${rec.status})`);
}
check(badVer === 0, `0 verifications marked verified without cited source (bad=${badVer})`);
check(html.includes('data/verifications.js'), 'index.html loads data/verifications.js');
check(html.includes('verif-badge'), 'index.html renders verification badge');

// 4. local_sources/ gitignored & tools/register_source.py --dry-run
const gi = fs.readFileSync('.gitignore', 'utf8');
check(gi.includes('local_sources/'), '.gitignore excludes local_sources/');
const regPath = path.join('tools', 'register_source.py');
check(fs.existsSync(regPath), 'tools/register_source.py exists');
const pythonCandidates = [
  'C:\\Users\\perik\\AppData\\Local\\Python\\bin\\python.exe',
  'python',
  'python3',
];
let pyExe = null;
for (const cand of pythonCandidates) {
  if (cand.includes('\\') && !fs.existsSync(cand)) continue;
  try { cp.execFileSync(cand, ['--version'], { stdio: 'pipe' }); pyExe = cand; break; } catch (e) { /* next */ }
}
check(!!pyExe, 'python executable available for register_source.py --dry-run');
if (pyExe) {
  const out = cp.execFileSync(pyExe, [
    regPath,
    '--id', 'SRC-DRYRUN-TEST',
    '--title', 'Dry-run test notification',
    '--authority', 'Test Authority',
    '--type', 'official_notification',
    '--date', '2026-12-25',
    '--file', 'local_sources/test_notice.pdf',
    '--update-profile', 'nit_puducherry_2027',
    '--dry-run',
  ], { encoding: 'utf8' });
  check(out.includes('(dry-run: nothing written)'), 'register_source.py --dry-run exits cleanly without writing');
}

// 5. sw.js bumped to pyqsuite-lab-v3 & precaches data/verifications.js
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v([3-9]|\d{2,})/.test(sw), 'sw.js cache version is pyqsuite-lab-v3 or newer');
check(sw.includes("'data/verifications.js'"), 'sw.js precaches data/verifications.js');

console.log('audit & source upgrade checks done, failures:', fails);
process.exit(fails ? 1 : 0);
