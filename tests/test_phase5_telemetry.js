// Phase 5 verification tests for pyq-suite-site.
// Run: node tests/test_phase5_telemetry.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const EXPECTED_PYQ_SHA256 = '216e4cbc75c822a1cd8301257cd07cc3992dccc91b54e5ac8fcb6ae0bb5c379a';
const EXPECTED_ERROR_CATS = [
  'stem_misread',
  'missed_not_except',
  'missed_qualifier',
  'concept_not_known',
  'concept_not_retrieved',
  'confused_similar_terms',
  'wrong_option_elimination',
  'partial_truth_distractor',
  'calculation_formula_error',
  'unit_decimal_error',
  'outdated_fact',
  'source_key_ambiguity',
  'overthinking',
  'premature_guessing',
  'time_allocation_failure',
  'changed_correct_to_incorrect',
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

// 2. Load js/telemetry_coach.js into VM and exercise core logic
const telPath = path.join('js', 'telemetry_coach.js');
check(fs.existsSync(telPath), 'js/telemetry_coach.js exists');
const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(telPath, 'utf8'), sb);
const T = sb.window.PYQ_TELEMETRY;
check(!!T, 'PYQ_TELEMETRY exported');

// Verify all 16 canonical error categories accepted
check(T.ERROR_CATEGORIES.length === 16, `16 canonical error categories (got ${T.ERROR_CATEGORIES.length})`);
const catIds = new Set(T.ERROR_CATEGORIES.map(c => c.id));
for (const c of EXPECTED_ERROR_CATS) {
  check(catIds.has(c), `error category ${c} exists`);
}

// 3. Independent reading_ms & solving_ms + fragile_guess + retest queue
let st = T.emptyState();
const t0 = '2026-12-25T10:00:00.000Z';
st = T.recordAttempt(st, {
  question_id: 449,
  timestamp: t0,
  stage: 'controlled',
  selected: 'B',
  correct: true,
  reading_ms: 8200,
  solving_ms: 14500,
  confidence: 'low',
  answer_changes: ['A', 'B'],
  skipped: false,
  eliminated_options: ['C', 'D'],
  error_categories: EXPECTED_ERROR_CATS.slice(),
});
const a0 = st.attempts[0];
check(a0.reading_ms === 8200, `reading_ms recorded independently (${a0.reading_ms})`);
check(a0.solving_ms === 14500, `solving_ms recorded independently (${a0.solving_ms})`);
check(a0.mastery_status === 'fragile_guess', `low-conf correct answer tagged fragile_guess (got ${a0.mastery_status})`);
check(a0.mastery_status !== 'mastered', 'low-conf correct answer NEVER mastered');
check(a0.answer_changes.join(',') === 'A,B', 'answer_changes preserved');
check(a0.error_categories.length === 16, `all 16 error categories accepted (got ${a0.error_categories.length})`);
check(!!st.retest_queue['449'] && st.retest_queue['449'].status === 'fragile_guess', 'fragile_guess enters retest_queue');
const dueMs = Date.parse(st.retest_queue['449'].due_at) - Date.parse(t0);
check(Math.abs(dueMs - 24 * 3600 * 1000) < 1000, 'fragile_guess scheduled +24h');

// High-confidence correct -> mastered, removed from retest queue
st = T.recordAttempt(st, {
  question_id: 449,
  timestamp: '2026-12-26T12:00:00.000Z',
  stage: 'controlled',
  selected: 'B',
  correct: true,
  reading_ms: 5000,
  solving_ms: 7000,
  confidence: 'high',
  answer_changes: ['B'],
  skipped: false,
  eliminated_options: [],
  error_categories: [],
});
check(st.attempts[1].mastery_status === 'mastered', 'high-conf correct becomes mastered');
check(!st.retest_queue['449'], 'mastered item clears from retest_queue');

// High-confidence wrong -> overconfident_wrong & needs_retest
st = T.recordAttempt(st, {
  question_id: 544,
  timestamp: t0,
  stage: 'exam_sim',
  selected: 'A',
  correct: false,
  reading_ms: 0,
  solving_ms: 19000,
  confidence: 'high',
  answer_changes: ['B', 'A'],
  skipped: false,
  eliminated_options: [],
  error_categories: ['changed_correct_to_incorrect'],
});
const sum = T.computeSummary(st, Date.parse('2026-12-26T12:00:00.000Z'));
console.log('telemetry summary:', JSON.stringify({
  totalAttempts: sum.totalAttempts,
  cdpm: Number(sum.cdpm.toFixed(2)),
  avgReadingSec: Number(sum.avgReadingSec.toFixed(2)),
  avgSolvingSec: Number(sum.avgSolvingSec.toFixed(2)),
  fragileGuesses: sum.fragileGuesses,
  overconfidentWrong: sum.overconfidentWrong,
  dueRetests: sum.dueRetests,
}));
check(sum.fragileGuesses === 1, 'summary counts fragileGuesses == 1');
check(sum.overconfidentWrong === 1, 'summary counts overconfidentWrong == 1');
check(sum.dueRetests.includes(544), 'overdue wrong item #544 appears in dueRetests');
check(sum.cdpm > 0, 'CDPM computed > 0');

// 4. Mock Test timing bug fix checks in index.html
const rqIdx = html.indexOf('function renderExamQuestion(idx');
check(rqIdx > 0, 'renderExamQuestion found in index.html');
const rqBody = html.slice(rqIdx, html.indexOf('on($("#e-prev")', rqIdx));
check(rqBody.includes('preserveTimer'), 'renderExamQuestion supports preserveTimer option');
check(rqBody.includes('flushExamElapsed()'), 'renderExamQuestion flushes elapsed time before switching questions');
check(rqBody.includes('exam.answerChanges[id]'), 'Mock option click logs exam.answerChanges[id]');
check(rqBody.includes('renderExamQuestion(idx, { preserveTimer: true })'), 'Mock option click preserves questionStartTs');
check(html.includes('timeSpentMs: {}') && html.includes('answerChanges: {}'), 'exam state tracks timeSpentMs and answerChanges');
check(html.includes('handleExamVisibility') && html.includes('flushExamElapsed()'), 'visibility pause flushes elapsed time');

// 5. pyq-backup-v2 round-trip with & without telemetry
check(html.includes('telemetry: telemetry'), 'buildBackupPayload includes telemetry');
check(html.includes('obj.telemetry !== undefined && !isPlainObject(obj.telemetry)'), 'validateBackupShape validates telemetry optionally');
check(html.includes('sanitizeTelemetryState(obj.telemetry !== undefined ? obj.telemetry : null)'), 'importBackup restores telemetry and handles older backups omitting it');
check(html.includes('pyq_telemetry_v1'), 'index.html declares pyq_telemetry_v1');
check(html.includes('id="telemetry-root"'), 'Progress page includes #telemetry-root');
check(html.includes('js/telemetry_coach.js'), 'index.html loads js/telemetry_coach.js');

// Verify older backup shape (without telemetry) still passes sanitizeTelemetry
const oldRestored = T.sanitizeTelemetry(null);
check(Array.isArray(oldRestored.attempts) && oldRestored.attempts.length === 0, 'missing telemetry falls back cleanly to empty state');
// Verify round-trip JSON serialization
const rt = T.sanitizeTelemetry(JSON.parse(JSON.stringify(st)));
check(rt.attempts.length === st.attempts.length && rt.retest_queue['544'].status === 'needs_retest', 'telemetry JSON round-trip preserves attempts and retest_queue');

console.log('phase5 checks done, failures:', fails);
process.exit(fails ? 1 : 0);
