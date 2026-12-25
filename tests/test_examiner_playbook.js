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
check(/pyqsuite-lab-v([4-9]|\d{2,})/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v5 or newer');
check(/pyqsuite-lab-v([5-9]|\d{2,})/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v5 or newer');
check(sw.includes("'data/examiner_playbook.js'"), 'sw.js precaches data/examiner_playbook.js');

// 7. Match-the-Following Lab schema, parsed matrix count, math & zero-contamination checks
const mtf = pb.match_the_following;
check(mtf && typeof mtf === 'object', 'examiner_playbook has match_the_following object');
if (mtf) {
  check(mtf.denominator === 20812, `mtf denominator === 20812 (got ${mtf.denominator})`);
  check(mtf.excluded_practice_sets === 8801, `mtf excluded_practice_sets === 8801 (got ${mtf.excluded_practice_sets})`);
  check(mtf.parsed_matrix_count >= 250, `mtf parsed_matrix_count >= 250 (got ${mtf.parsed_matrix_count})`);
  check(mtf.total_mtf >= mtf.parsed_matrix_count, 'total_mtf >= parsed_matrix_count');
  const em = mtf.elimination_math || {};
  check(typeof em.golden_column_pct === 'number' && em.golden_column_pct >= 0 && em.golden_column_pct <= 100, 'golden_column_pct valid');
  check(typeof em.one_anchor_solves_100_pct === 'number' && em.one_anchor_solves_100_pct >= 0, 'one_anchor_solves_100_pct valid');
  check(typeof em.two_anchors_solve_100_pct === 'number' && em.two_anchors_solve_100_pct >= 0, 'two_anchors_solve_100_pct valid');
  check(typeof em.avg_wrong_eliminated_by_1_pair === 'number' && em.avg_wrong_eliminated_by_1_pair > 0 && em.avg_wrong_eliminated_by_1_pair <= 3, 'avg_wrong_eliminated_by_1_pair in (0, 3]');
  check(Array.isArray(mtf.tackle_steps) && mtf.tackle_steps.length === 5, 'mtf has 5 tackle steps');
  check(Array.isArray(mtf.trap_breakdown) && mtf.trap_breakdown.length === 4, 'mtf has 4 trap breakdown cards');
  check(Array.isArray(mtf.notation_formats) && mtf.notation_formats.length >= 3, 'mtf has >=3 notation formats');
  check(Array.isArray(mtf.topic_archetypes) && mtf.topic_archetypes.length === 7, 'mtf has 7 topic archetypes');
  for (const eb of mtf.exam_breakdown || []) checkIdList(`mtf_exam:${eb.exam}`, eb.drill_ids);
  for (const tb of mtf.trap_breakdown || []) checkIdList(`mtf_trap:${tb.id}`, tb.drill_ids);
  for (const ta of mtf.topic_archetypes || []) checkIdList(`mtf_arch:${ta.id}`, ta.drill_ids);
  console.log(`mtf summary: total=${mtf.total_mtf} | parsed=${mtf.parsed_matrix_count} | golden=${em.golden_column_pct}% | 1anc=${em.one_anchor_solves_100_pct}% | 2anc=${em.two_anchors_solve_100_pct}% | avg1elim=${em.avg_wrong_eliminated_by_1_pair}/3`);
}
check(labSrc.includes('6. Match-the-Following Lab') && labSrc.includes('renderMatchTab'), 'examiner_lab.js renders 6th Match-the-Following Lab tab');

console.log(`playbook summary: total_drill_ids_checked=${totalIdsChecked} | bad=${badIds} | pracLeak=${pracLeak} | aiLeak=${aiLeak}`);
console.log('examiner playbook checks done, failures:', fails);
process.exit(fails ? 1 : 0);
