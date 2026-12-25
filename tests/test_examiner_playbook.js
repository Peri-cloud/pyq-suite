// Examiner Intelligence Lab v2 Playbook tests.
// Run: node tests/test_examiner_playbook.js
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
const prov = JSON.parse(fs.readFileSync(path.join('data', 'provenance.json'), 'utf8'));
const practiceFolders = new Set(prov.folders.filter(f => f.record_type === 'practice_set').map(f => f.exam_folder));
const gv = JSON.parse(fs.readFileSync(path.join('data', 'generated_variants.json'), 'utf8'));
const aiIds = new Set(gv.variants.map(v => v.variant_id));

// 2. Load data/examiner_playbook.json & .js
const pbPath = path.join('data', 'examiner_playbook.json');
const pbJsPath = path.join('data', 'examiner_playbook.js');
check(fs.existsSync(pbPath), 'data/examiner_playbook.json exists');
check(fs.existsSync(pbJsPath), 'data/examiner_playbook.js exists');
const pb = JSON.parse(fs.readFileSync(pbPath, 'utf8'));
const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(pbJsPath, 'utf8'), sb);
check(sb.window.PYQ_EXAMINER_PLAYBOOK && Array.isArray(sb.window.PYQ_EXAMINER_PLAYBOOK.trap_words), 'examiner_playbook.js exports window.PYQ_EXAMINER_PLAYBOOK');

// 3. Strict zero-contamination checks
check(pb.denominator === 20812, `denominator === 20812 (got ${pb.denominator})`);
check(pb.excluded_practice_sets === 8801, `excluded_practice_sets === 8801 (got ${pb.excluded_practice_sets})`);
check(pb.ai_variants_excluded === true, 'ai_variants_excluded === true');

// 4. Required section counts
check(Array.isArray(pb.exam_fingerprints) && pb.exam_fingerprints.length === 8, `8 exam fingerprints (got ${pb.exam_fingerprints.length})`);
check(Array.isArray(pb.framing_templates) && pb.framing_templates.length === 8, `8 framing templates (got ${pb.framing_templates.length})`);
check(Array.isArray(pb.trap_words) && pb.trap_words.length === 17, `17 trap categories (got ${pb.trap_words.length})`);
check(Array.isArray(pb.option_structures) && pb.option_structures.length === 3, `3 option structures (got ${pb.option_structures.length})`);
check(Array.isArray(pb.inn_drug_stems) && pb.inn_drug_stems.length === 14, `14 INN drug stems (got ${pb.inn_drug_stems.length})`);
check(Array.isArray(pb.elimination_methods) && pb.elimination_methods.length === 7, `7 elimination methods (got ${pb.elimination_methods.length})`);
check(Array.isArray(pb.subject_cheat_cards) && pb.subject_cheat_cards.length === 7, `7 subject cheat cards (got ${pb.subject_cheat_cards.length})`);

// 5. Verify EVERY sample_ids / drill_ids is a real historical PYQ (never PHARMATEST.IN, never AI variant)
let badIds = 0, pracLeak = 0, aiLeak = 0, totalIdsChecked = 0;
function checkIdList(label, arr) {
  check(Array.isArray(arr) && arr.length > 0, `${label} has non-empty ID list`);
  for (const id of arr || []) {
    totalIdsChecked++;
    if (aiIds.has(id)) { aiLeak++; continue; }
    const rec = byId.get(id);
    if (!rec) { badIds++; continue; }
    if (practiceFolders.has(rec.exam_folder)) pracLeak++;
  }
}
for (const t of pb.framing_templates) checkIdList(`template:${t.id}`, t.sample_ids);
for (const tw of pb.trap_words) checkIdList(`trap:${tw.id}`, tw.drill_ids);
for (const os of pb.option_structures) checkIdList(`option:${os.id}`, os.drill_ids);
for (const st of pb.inn_drug_stems) checkIdList(`stem:${st.stem}`, st.drill_ids);

check(badIds === 0, `all drill/sample IDs exist in #pyq-data-json (bad=${badIds})`);
check(pracLeak === 0, `zero PHARMATEST.IN IDs leaked into drills (leaked=${pracLeak})`);
check(aiLeak === 0, `zero AI variant IDs leaked into drills (leaked=${aiLeak})`);

// 6. UI, drill wiring & sw.js v4 sync
const labSrc = fs.readFileSync(path.join('js', 'examiner_lab.js'), 'utf8');
check(labSrc.includes('data/examiner_playbook.js'), 'examiner_lab.js lazily loads data/examiner_playbook.js');
check(labSrc.includes('launchCustomDrill'), 'examiner_lab.js wires drill buttons to launchCustomDrill');
check(labSrc.includes('2. How Questions Are Framed') && labSrc.includes('3. Trap Words & Option Rules') && labSrc.includes('4. Elimination Playbook'), 'examiner_lab.js renders all 5 sub-tabs');
check(html.includes('launchCustomDrill: launchCustomDrill'), 'index.html passes launchCustomDrill into PYQ_EXAMINER_LAB.mount');
const sw = fs.readFileSync('sw.js', 'utf8');
check(sw.includes('pyqsuite-lab-v4'), 'sw.js cache bumped to pyqsuite-lab-v4');
check(sw.includes("'data/examiner_playbook.js'"), 'sw.js precaches data/examiner_playbook.js');

console.log(`playbook summary: total_drill_ids_checked=${totalIdsChecked} | bad=${badIds} | pracLeak=${pracLeak} | aiLeak=${aiLeak}`);
console.log('examiner playbook checks done, failures:', fails);
process.exit(fails ? 1 : 0);
