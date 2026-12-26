// PharmaTest Lazy-Loaded Subject-Sharded Booster Pack & No Explanation Filter tests.
// Run: node tests/test_booster_pack.js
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

function norm(s) {
  return String(s || '').toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/^\s+|\s+$/g, '');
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
const bankNorms = new Set(bank.map(r => norm(r.question)).filter(Boolean));
const prov = JSON.parse(fs.readFileSync(path.join('data', 'provenance.json'), 'utf8'));
const histCount = bank.filter(r => prov.folders.some(f => f.exam_folder === r.exam_folder && f.record_type !== 'practice_set')).length;
check(histCount === 20812, `historical denominator unchanged === 20812 (got ${histCount})`);

// 2. Load data/booster/manifest.js & EVERY shard
const manPath = path.join('data', 'booster', 'manifest.js');
check(fs.existsSync(manPath), 'data/booster/manifest.js exists');
const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(manPath, 'utf8'), sb);
const man = sb.window.PYQ_BOOSTER_MANIFEST;
check(man && Array.isArray(man.shards) && man.shards.length === 10, `manifest lists 10 shards (got ${man && man.shards && man.shards.length})`);
check(man.historical_pollution === 0, 'manifest historical_pollution === 0');
check(man.total_questions >= 10000, `manifest total_questions >= 10000 (got ${man.total_questions})`);
check(man.chemistry_analysis_total >= 3200, `Chemistry & Analysis >= 3200 Qs (got ${man.chemistry_analysis_total})`);

let loadedTotal = 0;
let overlapBank = 0;
let dupInternal = 0;
let badRows = 0;
let emptyExpl = 0;
let junkLeak = 0;
let imgLeak = 0;
const seenIds = new Set();
const seenStems = new Set();
const RX_IMG = /(<img|\[image\]|\bimage\b|\bfigure\b|\bdiagram\b|structure\s+shown|shown\s+below)/i;

for (const sh of man.shards) {
  check(fs.existsSync(sh.file), `shard file exists: ${sh.file}`);
  vm.runInNewContext(fs.readFileSync(sh.file, 'utf8'), sb);
  const rows = sb.window.PYQ_BOOSTER_SHARDS && sb.window.PYQ_BOOSTER_SHARDS[sh.id];
  check(Array.isArray(rows) && rows.length === sh.count, `${sh.id} row count matches manifest (${sh.count})`);
  for (const r of rows || []) {
    loadedTotal++;
    if (seenIds.has(r.id)) dupInternal++;
    seenIds.add(r.id);
    const nq = norm(r.q);
    if (bankNorms.has(nq)) overlapBank++;
    if (seenStems.has(nq)) dupInternal++;
    seenStems.add(nq);
    if (!r.q || !r.A || !r.B || !r.C || !r.D || !['A', 'B', 'C', 'D'].includes(r.answer)) badRows++;
    if (!String(r.explanation || '').trim()) emptyExpl++;
    if (r.code === 'PT-000029') junkLeak++;
    if (RX_IMG.test(r.q + ' ' + r.A + ' ' + r.B + ' ' + r.C + ' ' + r.D)) imgLeak++;
    if (sh.id === 'pyp_unverified') {
      check(r.record_type === 'pharmatest_pyq_unverified', `${r.id} tagged pharmatest_pyq_unverified`);
    } else {
      check(r.record_type === 'practice_set', `${r.id} tagged practice_set`);
    }
  }
}
check(loadedTotal === man.total_questions, `loadedTotal (${loadedTotal}) === manifest.total_questions (${man.total_questions})`);
check(overlapBank === 0, `0 overlap with #pyq-data-json stems (got ${overlapBank})`);
check(dupInternal === 0, `0 internal duplicate IDs/stems (got ${dupInternal})`);
check(badRows === 0, `0 malformed rows (got ${badRows})`);
check(emptyExpl === 0, `0 empty explanations (got ${emptyExpl})`);
check(junkLeak === 0, `0 junk PT-000029 rows (got ${junkLeak})`);
check(imgLeak === 0, `0 image-dependent rows (got ${imgLeak})`);

// 3. Verify js/booster_lab.js helper & filtering
const blSrc = fs.readFileSync(path.join('js', 'booster_lab.js'), 'utf8');
const blSb = { window: { PYQ_BOOSTER_MANIFEST: man, PYQ_BOOSTER_SHARDS: {} }, document: { createElement: () => ({}), head: { appendChild: () => {} }, getElementById: () => null } };
vm.runInNewContext(blSrc, blSb);
const BL = blSb.window.PYQ_BOOSTER_LAB;
check(BL && typeof BL.filterShardRows === 'function' && typeof BL.openDrawer === 'function', 'PYQ_BOOSTER_LAB exported');
const sample = [
  { id: 'BP-1', q: 'Aspirin mechanism?', A: 'COX', B: 'ACE', C: 'H2', D: 'D2', answer: 'A', explanation: 'COX' },
  { id: 'BP-2', q: 'Metformin class?', A: 'SU', B: 'Biguanide', C: 'TZD', D: 'DPP4', answer: 'B', explanation: 'Biguanide' }
];
const fakeProg = { 'BP-1': { selected: 'B', correct: false } };
check(BL.filterShardRows(sample, { status: 'wrong' }, fakeProg).length === 1, 'filterShardRows wrong filter ok');
check(BL.filterShardRows(sample, { status: 'unattempted' }, fakeProg).length === 1, 'filterShardRows unattempted filter ok');
check(BL.filterShardRows(sample, { query: 'metformin' }, fakeProg).length === 1, 'filterShardRows search filter ok');

// 4. Verify index.html, ux_controls.js, sw.js v14
check(html.includes('js/booster_lab.js') && html.includes('data/booster/manifest.js'), 'index.html loads booster_lab.js & manifest.js');
check(html.includes('id="p-booster-btn"') && html.includes('PYQ_BOOSTER_LAB.openDrawer'), 'Practice page includes Booster & Chemistry Pack button');
check(html.includes('id="p-noexp-btn"') && html.includes('noExpFilterActive'), 'Practice page includes No Explanation quick filter chip');
const uxSrc = fs.readFileSync(path.join('js', 'ux_controls.js'), 'utf8');
check(uxSrc.includes('Booster & Chemistry Pack'), 'Ctrl+K palette includes Booster & Chemistry Pack shortcut');
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v(1[4-9]|[2-9]\d)/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v14 or newer');
check(sw.includes("'js/booster_lab.js'") && sw.includes("'data/booster/manifest.js'"), 'sw.js precaches booster_lab.js & manifest.js');
check(!sw.includes("'data/booster/hap.js'"), 'sw.js does NOT precache heavy shard files (runtime cache-on-demand only)');

console.log('booster pack summary:', { total: loadedTotal, chem_total: man.chemistry_analysis_total, shards: man.shards.length, overlapBank, dupInternal, badRows, emptyExpl, junkLeak, imgLeak });
console.log('booster pack checks done, failures:', fails);
process.exit(fails ? 1 : 0);
