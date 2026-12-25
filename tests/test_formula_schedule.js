// Pharmacy Formulas, Dose Calculations & D&C Schedules Rapid-Drill tests.
// Run: node tests/test_formula_schedule.js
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

// 2. Load data/examiner_playbook.json & .js and verify formula_schedule_sheet
const pb = JSON.parse(fs.readFileSync(path.join('data', 'examiner_playbook.json'), 'utf8'));
const pbSb = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join('data', 'examiner_playbook.js'), 'utf8'), pbSb);
const fss = pb.formula_schedule_sheet;
check(fss && typeof fss === 'object', 'formula_schedule_sheet exists in examiner_playbook.json');
check(pbSb.window.PYQ_EXAMINER_PLAYBOOK && pbSb.window.PYQ_EXAMINER_PLAYBOOK.formula_schedule_sheet, 'formula_schedule_sheet exported in examiner_playbook.js');
check(fss.denominator === 20812, `denominator === 20812 (got ${fss.denominator})`);
check(fss.excluded_practice_sets === 8801, `excluded_practice_sets === 8801 (got ${fss.excluded_practice_sets})`);
check(Array.isArray(fss.formulas) && fss.formulas.length === 8, `8 formula families (got ${fss.formulas && fss.formulas.length})`);
check(Array.isArray(fss.schedules_and_acts) && fss.schedules_and_acts.length === 12, `12 schedules/acts (got ${fss.schedules_and_acts && fss.schedules_and_acts.length})`);

// 3. Validate every formula & schedule entry has pyq_count > 0 and clean historical drill_ids
let totalChecked = 0, bad = 0, pracLeak = 0, aiLeak = 0;
for (const entry of [...fss.formulas, ...fss.schedules_and_acts]) {
  check(entry.pyq_count > 0, `${entry.id} has pyq_count > 0 (got ${entry.pyq_count})`);
  check(Array.isArray(entry.drill_ids) && entry.drill_ids.length > 0 && entry.drill_ids.length <= 25, `${entry.id} has 1..25 drill_ids (got ${entry.drill_ids && entry.drill_ids.length})`);
  for (const qid of entry.drill_ids || []) {
    totalChecked++;
    if (aiIds.has(qid)) { aiLeak++; continue; }
    const rec = byId.get(qid);
    if (!rec) { bad++; continue; }
    if (practiceFolders.has(rec.exam_folder)) pracLeak++;
  }
}
check(bad === 0, `0 bad drill IDs (got ${bad})`);
check(pracLeak === 0, `0 PHARMATEST.IN drill IDs leaked (got ${pracLeak})`);
check(aiLeak === 0, `0 AI variant drill IDs leaked (got ${aiLeak})`);

// 4. Load js/examiner_lab.js and unit-test pure calculator helpers
const labSrc = fs.readFileSync(path.join('js', 'examiner_lab.js'), 'utf8');
const labSb = { window: {}, document: { createElement: () => ({}), head: { appendChild: () => {} } } };
vm.runInNewContext(labSrc, labSb);
const EX = labSb.window.PYQ_EXAMINER_LAB;
check(EX && typeof EX.calcPediatricDoses === 'function' && typeof EX.calcAlligation === 'function', 'calculator helpers exported on window.PYQ_EXAMINER_LAB');

const ped = EX.calcPediatricDoses(400, 4, 0, 16);
check(ped.valid === true, 'pediatric calc valid for 400mg, 4yr, 16kg');
check(ped.young_mg === 100, `Young's rule for 4yr + 400mg === 100 (got ${ped.young_mg})`);
check(ped.dilling_mg === 80, `Dilling's rule for 4yr + 400mg === 80 (got ${ped.dilling_mg})`);
check(ped.fried_mg === 128, `Fried's rule for 48mo + 400mg === 128 (got ${ped.fried_mg})`);
check(ped.clark_mg !== null && ped.clark_mg > 90 && ped.clark_mg < 100, `Clark's rule for 16kg + 400mg reasonable (got ${ped.clark_mg})`);

const pedInf = EX.calcPediatricDoses(300, '', 6, 7.5);
check(pedInf.valid === true && pedInf.fried_mg === 12, `Fried's rule for 6mo + 300mg === 12 (got ${pedInf.fried_mg})`);

const pedBad = EX.calcPediatricDoses(0, 4, 0, 16);
check(pedBad.valid === false, 'pediatric calc rejects 0 adult dose');

const al1 = EX.calcAlligation(90, 30, 60, 100);
check(al1.valid === true && al1.vol_high_ml === 50 && al1.vol_low_ml === 50 && al1.parts_high === 30 && al1.parts_low === 30, `Alligation 90/30->60 in 100mL === 50+50 (got ${JSON.stringify(al1)})`);

const al2 = EX.calcAlligation(95, 0, 19, 500);
check(al2.valid === true && al2.vol_high_ml === 100 && al2.vol_low_ml === 400, `Alligation 95/0->19 in 500mL === 100+400 (got ${JSON.stringify(al2)})`);

const alBad = EX.calcAlligation(50, 30, 60, 100);
check(alBad.valid === false, 'Alligation rejects target outside (low, high)');

// 5. Verify Tab 7 rendering + launchCustomDrill wiring + sw.js v8
check(labSrc.includes('7. Formulas & Schedules') && labSrc.includes('renderFormulasTab'), 'examiner_lab.js renders Tab 7 Formulas & Schedules');
check(labSrc.includes('Drill Formula PYQs:') && labSrc.includes('Drill Schedule PYQs:'), 'Tab 7 wires drill buttons to launchCustomDrill');
check(labSrc.includes('Quick Calculators'), 'Tab 7 includes Quick Calculators sub-view');
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v([89]|\d{2,})/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v8 or newer');

console.log('formula/schedule summary:', {
  formulas: fss.formulas.map(f => `${f.id}:${f.pyq_count}`).join(', '),
  schedules: fss.schedules_and_acts.map(s => `${s.id}:${s.pyq_count}`).join(', '),
  drill_ids_checked: totalChecked,
  bad, pracLeak, aiLeak,
});
console.log('formula schedule checks done, failures:', fails);
process.exit(fails ? 1 : 0);
