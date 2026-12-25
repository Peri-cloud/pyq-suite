// NIT Puducherry 2027 Unified 120-Minute Full-Dress Exam Simulator tests.
// Run: node tests/test_nit_full_sim.js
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
const prov = JSON.parse(fs.readFileSync(path.join('data', 'provenance.json'), 'utf8'));
const practiceFolders = new Set(prov.folders.filter(f => f.record_type === 'practice_set').map(f => f.exam_folder));
const wb = JSON.parse(fs.readFileSync(path.join('data', 'written_bank.json'), 'utf8'));
const sk = JSON.parse(fs.readFileSync(path.join('data', 'skill_stations.json'), 'utf8'));

// 2. Load data/written_bank.js and verify sync with JSON
const wbSb = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join('data', 'written_bank.js'), 'utf8'), wbSb);
check(wbSb.window.PYQ_WRITTEN_BANK && wbSb.window.PYQ_WRITTEN_BANK.questions.length === 15, `written_bank.js has 15 prompts (got ${wbSb.window.PYQ_WRITTEN_BANK && wbSb.window.PYQ_WRITTEN_BANK.questions.length})`);
const tierCounts = {};
for (const q of wb.questions) tierCounts[q.marks] = (tierCounts[q.marks] || 0) + 1;
check(tierCounts[1] === 3 && tierCounts[2] === 5 && tierCounts[5] === 4 && tierCounts[10] === 3, `written_bank tier counts {1:3, 2:5, 5:4, 10:3}, got ${JSON.stringify(tierCounts)}`);

// 3. Load js/written_skill_lab.js into Node VM sandbox
const labPath = path.join('js', 'written_skill_lab.js');
const labSrc = fs.readFileSync(labPath, 'utf8');
const sb = {
  window: {
    PYQ_WRITTEN_BANK: wb,
    PYQ_SKILL_STATIONS: sk,
    PYQ_PROVENANCE: prov,
    localStorage: { getItem: () => null, setItem: () => {} }
  },
  document: {
    createElement: () => ({}),
    getElementById: () => null,
    head: { appendChild: () => {} }
  }
};
vm.runInNewContext(labSrc, sb);
const WS = sb.window.PYQ_WRITTEN_SKILL_LAB;
check(WS && typeof WS.buildNitFullPaper === 'function', 'buildNitFullPaper exported on window.PYQ_WRITTEN_SKILL_LAB');
check(WS.SIM_STORAGE_KEY === 'pyq_nit_sim_v1', 'SIM_STORAGE_KEY === pyq_nit_sim_v1');

// 4. Generate paper deterministically across 2 seeds (plus repeat seed check)
const paper1 = WS.buildNitFullPaper(pyqData, wb.questions, 'test-seed-alpha');
const paper1Again = WS.buildNitFullPaper(pyqData, wb.questions, 'test-seed-alpha');
const paper2 = WS.buildNitFullPaper(pyqData, wb.questions, 'test-seed-beta');

check(JSON.stringify(paper1.sections.A.map(q => q.id)) === JSON.stringify(paper1Again.sections.A.map(q => q.id)), 'buildNitFullPaper is deterministic for same seed');
check(JSON.stringify(paper1.sections.A.map(q => q.id)) !== JSON.stringify(paper2.sections.A.map(q => q.id)), 'different seeds yield different Section A draws');

for (const [name, p] of [['alpha', paper1], ['beta', paper2]]) {
  check(p.sections.A.length === 40, `[${name}] Sec A has 40 MCQs (got ${p.sections.A.length})`);
  check(p.sections.B.length === 5, `[${name}] Sec B has 5 2-mark prompts (got ${p.sections.B.length})`);
  check(p.sections.C.length === 4, `[${name}] Sec C has 4 5-mark prompts (got ${p.sections.C.length})`);
  check(p.sections.D.length === 3, `[${name}] Sec D has 3 10-mark prompts (got ${p.sections.D.length})`);
  check(p.total_questions === 52, `[${name}] total_questions === 52 (got ${p.total_questions})`);
  check(p.total_marks === 100, `[${name}] total_marks === 100 (got ${p.total_marks})`);
  check(p.duration_minutes === 120, `[${name}] duration_minutes === 120`);
  check(p.pattern_status === 'user_supplied_unverified', `[${name}] pattern_status === user_supplied_unverified`);
  check(p.rubric_status === 'practice_only', `[${name}] rubric_status === practice_only`);

  let pracLeak = 0, kmLeak = 0, aiLeak = 0, badAns = 0;
  const seenAll = new Set();
  for (const q of p.sections.A) {
    if (practiceFolders.has(q.exam_folder) || q.exam_folder === 'PHARMATEST.IN PRACTICE SETS') pracLeak++;
    if ((q.flags || []).includes('KEY_MISMATCH')) kmLeak++;
    if (q.record_type === 'ai_generated_variant') aiLeak++;
    if (!['A', 'B', 'C', 'D'].includes(q.answer)) badAns++;
    seenAll.add(`A:${q.id}`);
  }
  check(pracLeak === 0, `[${name}] 0 PHARMATEST.IN rows in Sec A (got ${pracLeak})`);
  check(kmLeak === 0, `[${name}] 0 KEY_MISMATCH rows in Sec A (got ${kmLeak})`);
  check(aiLeak === 0, `[${name}] 0 AI variants in Sec A (got ${aiLeak})`);
  check(badAns === 0, `[${name}] all Sec A rows have valid A/B/C/D key`);

  let badWritten = 0, wPharmTotal = 0;
  for (const w of [...p.sections.B, ...p.sections.C, ...p.sections.D]) {
    if (w.rubric_status !== 'practice_only' || w.exam_profile_id !== 'nit_puducherry_2027') badWritten++;
    wPharmTotal += (w.pharmacy_rubric || []).reduce((s, r) => s + (r.max_marks || 0), 0);
    seenAll.add(`W:${w.written_question_id}`);
  }
  check(badWritten === 0, `[${name}] all written prompts are practice_only + nit_puducherry_2027`);
  check(Math.abs(wPharmTotal - 60) < 0.001, `[${name}] written pharmacy_rubric sums to 60 marks (got ${wPharmTotal})`);
  check(seenAll.size === 52, `[${name}] 0 duplicate question IDs across all 52 questions (unique=${seenAll.size})`);
}

// 5. Verify core pharmacy subject balance on alpha draw
const subjCount = Object.keys(paper1.subject_distribution).length;
check(subjCount >= 6, `Sec A covers >= 6 core pharmacy subjects (got ${subjCount}: ${JSON.stringify(paper1.subject_distribution)})`);
check(!paper1.subject_distribution['General Science / GK / Aptitude'], 'Sec A excludes General Science / GK / Aptitude when core pharmacy pool suffices');

// 6. Verify AI variant & KEY_MISMATCH & practice-set synthetic exclusion
const syntheticPool = [
  { id: 999001, exam_folder: 'PHARMATEST.IN PRACTICE SETS', subject: 'Pharmacology', question: 'Practice set question one?', A: 'a', B: 'b', C: 'c', D: 'd', answer: 'A', flags: [] },
  { id: 999002, exam_folder: 'AIIMS', subject: 'Pharmacology', question: 'Key mismatch question two?', A: 'a', B: 'b', C: 'c', D: 'd', answer: 'B', flags: ['KEY_MISMATCH'] },
  { id: 999003, exam_folder: 'AIIMS', subject: 'Pharmacology', record_type: 'ai_generated_variant', question: 'AI variant question three?', A: 'a', B: 'b', C: 'c', D: 'd', answer: 'C', flags: [] },
  { id: 999004, exam_folder: 'AIIMS', subject: 'Pharmacology', question: 'Clean historical question four?', A: 'a', B: 'b', C: 'c', D: 'd', answer: 'D', flags: [] }
];
const synPaper = WS.buildNitFullPaper(syntheticPool, wb.questions, 'syn');
check(synPaper.sections.A.length === 1 && synPaper.sections.A[0].id === 999004, 'buildNitFullPaper filters out practice_set, KEY_MISMATCH, and AI variants strictly');

// 7. Verify Section A auto-grading helper (0 and -0.25)
const g0 = WS.gradeNitSectionA(paper1.sections.A, { [paper1.sections.A[0].id]: paper1.sections.A[0].answer, [paper1.sections.A[1].id]: paper1.sections.A[1].answer === 'A' ? 'B' : 'A' }, 0);
check(g0.correct === 1 && g0.wrong === 1 && g0.skipped === 38 && g0.score === 1, `gradeNitSectionA (neg=0) ok: ${JSON.stringify(g0)}`);
const g25 = WS.gradeNitSectionA(paper1.sections.A, { [paper1.sections.A[0].id]: paper1.sections.A[0].answer, [paper1.sections.A[1].id]: paper1.sections.A[1].answer === 'A' ? 'B' : 'A' }, -0.25);
check(g25.correct === 1 && g25.wrong === 1 && g25.score === 0.75, `gradeNitSectionA (neg=-0.25) ok: ${JSON.stringify(g25)}`);

// 8. Verify profile isolation, pacing budgets, storage key & UI strings
check(WS.hasWrittenAndSkillData('nit_puducherry_2027') === true, 'NIT profile unlocked');
for (const p of ['tnmrb_pharmacist', 'rrb_pharmacist', 'aiims_pharmacist', 'esic_pharmacist', 'dsssb_pharmacist', 'cghs_pharmacist']) {
  check(WS.hasWrittenAndSkillData(p) === false, `${p} blocked from NIT full sim`);
}
check(WS.NIT_SECTION_BUDGET_MIN.A === 35 && WS.NIT_SECTION_BUDGET_MIN.B === 15 && WS.NIT_SECTION_BUDGET_MIN.C === 30 && WS.NIT_SECTION_BUDGET_MIN.D === 35 && WS.NIT_SECTION_BUDGET_MIN.buffer === 5, 'section pacing budgets 35/15/30/35 + 5 buffer');
check(labSrc.includes('pyq_nit_sim_v1'), 'written_skill_lab.js persists history to pyq_nit_sim_v1');
check(labSrc.includes('Pacing Alert:'), 'written_skill_lab.js includes section pacing alert');
check(labSrc.includes('120-Min Full Exam Sim'), 'written_skill_lab.js adds 120-Min Full Exam Sim tab');

// 9. Verify sw.js bumped to pyqsuite-lab-v7 or newer
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v([7-9]|\d{2,})/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v7 or newer');

console.log('nit sim summary: written_tiers=' + JSON.stringify(tierCounts) + ' | alpha_subjects=' + JSON.stringify(paper1.subject_distribution));
console.log('nit full sim checks done, failures:', fails);
process.exit(fails ? 1 : 0);
