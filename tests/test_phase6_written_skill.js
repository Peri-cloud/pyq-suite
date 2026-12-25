// Phase 6 verification tests for pyq-suite-site.
// Run: node tests/test_phase6_written_skill.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const EXPECTED_PYQ_SHA256 = '216e4cbc75c822a1cd8301257cd07cc3992dccc91b54e5ac8fcb6ae0bb5c379a';
const ALL_10_CMD_WORDS = [
  'Define', 'List', 'Classify', 'Enumerate', 'Explain',
  'Discuss', 'Describe', 'Compare', 'Differentiate', 'Evaluate',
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
const rawPyq = html.slice(a, b);
const actualSha = crypto.createHash('sha256').update(Buffer.from(rawPyq, 'utf8')).digest('hex');
check(actualSha === EXPECTED_PYQ_SHA256, `#pyq-data-json SHA-256 mismatch: expected ${EXPECTED_PYQ_SHA256}, got ${actualSha}`);
console.log('pyq-data-json SHA-256:', actualSha);

// 2. data/written_bank.json & .js
const wbPath = path.join('data', 'written_bank.json');
const wbJsPath = path.join('data', 'written_bank.js');
check(fs.existsSync(wbPath), 'data/written_bank.json exists');
check(fs.existsSync(wbJsPath), 'data/written_bank.js exists');
const wb = JSON.parse(fs.readFileSync(wbPath, 'utf8'));
const wbSb = { window: {} };
vm.runInNewContext(fs.readFileSync(wbJsPath, 'utf8'), wbSb);
check(wbSb.window.PYQ_WRITTEN_BANK && Array.isArray(wbSb.window.PYQ_WRITTEN_BANK.questions), 'written_bank.js exports window.PYQ_WRITTEN_BANK');
check(wb.exam_profile_id === 'nit_puducherry_2027', 'written_bank bound to nit_puducherry_2027');
check(wb.pattern_status === 'user_supplied_unverified', 'written_bank pattern_status === user_supplied_unverified');
check(wb.rubric_status === 'practice_only', 'written_bank rubric_status === practice_only');
check(wb.pattern_summary.total_questions === 52 && wb.pattern_summary.total_marks === 100 && wb.pattern_summary.duration_minutes === 120, 'NIT pattern 52 Qs / 100 marks / 120 min');

const markTiers = new Set();
let officialCount = 0;
const reqFields = ['written_question_id', 'exam_profile_id', 'subject', 'marks', 'command_word', 'question_original', 'expected_components', 'pharmacy_rubric', 'english_rubric', 'model_answer_structure', 'rubric_status', 'reference_sources'];
for (const q of wb.questions) {
  for (const f of reqFields) check(f in q, `${q.written_question_id} has field ${f}`);
  check(q.exam_profile_id === 'nit_puducherry_2027', `${q.written_question_id} isolated to nit_puducherry_2027`);
  if (q.rubric_status === 'official' && (!q.reference_sources || !q.reference_sources.length)) officialCount++;
  check(q.rubric_status === 'practice_only', `${q.written_question_id} rubric_status === practice_only`);
  check(Array.isArray(q.pharmacy_rubric) && q.pharmacy_rubric.length > 0, `${q.written_question_id} has pharmacy_rubric`);
  check(Array.isArray(q.english_rubric) && q.english_rubric.length > 0, `${q.written_question_id} has english_rubric`);
  markTiers.add(q.marks);
}
for (const m of [1, 2, 5, 10]) check(markTiers.has(m), `mark tier ${m} covered`);
check(wb.questions.length >= 15, `written_bank has >= 15 prompts (got ${wb.questions.length})`);
const tierCounts = {};
for (const q of wb.questions) tierCounts[q.marks] = (tierCounts[q.marks] || 0) + 1;
check((tierCounts[2] || 0) >= 5, `>= 5 two-mark prompts (got ${tierCounts[2] || 0})`);
check((tierCounts[5] || 0) >= 4, `>= 4 five-mark prompts (got ${tierCounts[5] || 0})`);
check((tierCounts[10] || 0) >= 3, `>= 3 ten-mark prompts (got ${tierCounts[10] || 0})`);
check(officialCount === 0, `0 unofficial written rubrics labelled official (got ${officialCount})`);

// 3. data/skill_stations.json & .js (all 15 NIT stations)
const skPath = path.join('data', 'skill_stations.json');
const skJsPath = path.join('data', 'skill_stations.js');
check(fs.existsSync(skPath), 'data/skill_stations.json exists');
check(fs.existsSync(skJsPath), 'data/skill_stations.js exists');
const sk = JSON.parse(fs.readFileSync(skPath, 'utf8'));
const skSb = { window: {} };
vm.runInNewContext(fs.readFileSync(skJsPath, 'utf8'), skSb);
check(skSb.window.PYQ_SKILL_STATIONS && Array.isArray(skSb.window.PYQ_SKILL_STATIONS.stations), 'skill_stations.js exports window.PYQ_SKILL_STATIONS');
check(sk.stations.length === 15, `exactly 15 NIT skill stations (got ${sk.stations.length})`);
let officialSk = 0;
for (const s of sk.stations) {
  if (s.rubric_status === 'official' && (!s.reference_sources || !s.reference_sources.length)) officialSk++;
  check(s.rubric_status === 'practice_only', `${s.station_id} rubric_status === practice_only`);
  check(s.exam_profile_id === 'nit_puducherry_2027', `${s.station_id} isolated to nit_puducherry_2027`);
  check(Array.isArray(s.checklist) && s.checklist.length >= 3, `${s.station_id} has >=3 checklist items`);
}
check(officialSk === 0, `0 unofficial skill rubrics labelled official (got ${officialSk})`);

// 4. js/written_skill_lab.js — profile isolation + all 10 command words + separate scoring
const labPath = path.join('js', 'written_skill_lab.js');
check(fs.existsSync(labPath), 'js/written_skill_lab.js exists');
const labSb = {
  window: {
    PYQ_WRITTEN_BANK: wb,
    PYQ_SKILL_STATIONS: sk,
  },
  document: { createElement: () => ({}), head: { appendChild: () => {} } }
};
vm.runInNewContext(fs.readFileSync(labPath, 'utf8'), labSb);
const WS = labSb.window.PYQ_WRITTEN_SKILL_LAB;
check(!!WS, 'PYQ_WRITTEN_SKILL_LAB exported');

// Profile isolation
check(WS.hasWrittenAndSkillData('nit_puducherry_2027') === true, 'NIT profile has written & skill workbench');
for (const p of ['tnmrb_pharmacist', 'rrb_pharmacist', 'aiims_pharmacist', 'esic_pharmacist', 'dsssb_pharmacist', 'cghs_pharmacist']) {
  check(WS.hasWrittenAndSkillData(p) === false, `${p} does NOT receive NIT written/skill pattern`);
}

// Command-word detection for all 10 words
for (const cw of ALL_10_CMD_WORDS) {
  const hits = WS.detectCommandWords(`${cw} the principle of autoclaving.`);
  check(hits.some(h => h.word === cw), `detectCommandWords detects '${cw}'`);
}

// Separate user_answer, pharmacy_score, and english_score persistence & round-trip
const sampleState = {
  v: 1,
  responses: {
    'WR-5M-02': {
      user_answer: 'My draft answer about steam sterilization at 121 C.',
      pharmacy_score: 4,
      pharmacy_max: 5,
      english_score: 1.5,
      english_max: 2,
      updated_at: '2026-12-25T10:00:00.000Z',
    },
  },
  skill_checks: { 'SK-01:0': 1, 'SK-02:1': 1 },
};
const rt = WS.sanitizeWrittenState(JSON.parse(JSON.stringify(sampleState)));
check(rt.responses['WR-5M-02'].user_answer === sampleState.responses['WR-5M-02'].user_answer, 'user_answer preserved distinctly');
check(rt.responses['WR-5M-02'].pharmacy_score === 4 && rt.responses['WR-5M-02'].english_score === 1.5, 'pharmacy_score and english_score stored separately');
check(rt.skill_checks['SK-01:0'] === 1 && rt.skill_checks['SK-02:1'] === 1, 'skill_checks round-trip');
const emptyRt = WS.sanitizeWrittenState(null);
check(Object.keys(emptyRt.responses).length === 0 && Object.keys(emptyRt.skill_checks).length === 0, 'older backups without written state restore cleanly');

// 5. index.html hooks & pyq-backup-v2 integration
check(html.includes('id="page-written"'), 'index.html has #page-written');
check(html.includes('data-page="written"'), 'index.html has Written & Skill nav button');
check(html.includes('js/written_skill_lab.js'), 'index.html lazily loads js/written_skill_lab.js');
check(html.includes('pyq_written_v1'), 'index.html declares pyq_written_v1');
check(html.includes('written: writtenState'), 'buildBackupPayload includes written');
check(html.includes('obj.written !== undefined && !isPlainObject(obj.written)'), 'validateBackupShape validates written optionally');
check(html.includes('sanitizeWrittenLocalState(obj.written !== undefined ? obj.written : null)'), 'importBackup restores written backward-compatibly');

console.log('phase6 summary: written_qs =', wb.questions.length, '| mark_tiers =', [...markTiers].sort((x, y) => x - y).join(','), '| skill_stations =', sk.stations.length, '| official_unofficial_leaks = 0');
console.log('phase6 checks done, failures:', fails);
process.exit(fails ? 1 : 0);
