// Smart Session Launcher & Android APK Backup-Age Safeguard tests.
// Run: node tests/test_smart_session_backup.js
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
const pb = JSON.parse(fs.readFileSync(path.join('data', 'examiner_playbook.json'), 'utf8'));

// 2. Load js/telemetry_coach.js into Node VM sandbox
const telSrc = fs.readFileSync(path.join('js', 'telemetry_coach.js'), 'utf8');
const sb = {
  window: { PYQ_PROVENANCE: prov, PYQ_EXAMINER_PLAYBOOK: pb },
  document: { createElement: () => ({}), head: { appendChild: () => {} } }
};
vm.runInNewContext(telSrc, sb);
const TEL = sb.window.PYQ_TELEMETRY;
check(TEL && typeof TEL.buildSmartSession === 'function', 'buildSmartSession exported on window.PYQ_TELEMETRY');
check(typeof TEL.getBackupHealth === 'function', 'getBackupHealth exported on window.PYQ_TELEMETRY');

// Build realistic telemetry fixture with 12 due/queued retest items + 2 mastered items
const cleanHist = pyqData.filter(r => !practiceFolders.has(r.exam_folder) && !(r.flags || []).length && r.question && r.A && r.B && r.C && r.D && ['A','B','C','D'].includes(r.answer));
const nowTs = Date.parse('2026-12-25T12:00:00.000Z');
let tStore = TEL.emptyState();
for (let i = 0; i < 12; i++) {
  const qid = cleanHist[i].id;
  tStore = TEL.recordAttempt(tStore, {
    question_id: qid,
    timestamp: i < 8 ? '2026-12-20T08:00:00.000Z' : '2026-12-25T11:30:00.000Z', // 8 due, 4 queued for later
    stage: 'controlled',
    selected: 'A',
    correct: i % 2 === 0, // mix of needs_retest + fragile_guess
    confidence: 'low',
    reading_ms: 5000,
    solving_ms: 8000
  });
}
// Mark 2 items mastered (must not appear in unseen bucket)
const masteredIds = [cleanHist[20].id, cleanHist[21].id];
for (const mid of masteredIds) {
  tStore = TEL.recordAttempt(tStore, {
    question_id: mid,
    timestamp: '2026-12-24T10:00:00.000Z',
    stage: 'controlled',
    selected: 'B',
    correct: true,
    confidence: 'high',
    reading_ms: 4000,
    solving_ms: 6000
  });
}

// 3. Test buildSmartSession across sizes 15, 30, 50
for (const target of [15, 30, 50]) {
  const res = TEL.buildSmartSession(pyqData, tStore, pb, { targetCount: target, seed: '2026-12-25', nowTs });
  const resAgain = TEL.buildSmartSession(pyqData, tStore, pb, { targetCount: target, seed: '2026-12-25', nowTs });
  check(res.ids.length === target, `target=${target}: exact count (${res.ids.length})`);
  check(JSON.stringify(res.ids) === JSON.stringify(resAgain.ids), `target=${target}: deterministic for same seed`);
  check(res.breakdown.retest + res.breakdown.trap_mtf_formula + res.breakdown.unseen === target, `target=${target}: breakdown reconciles`);
  check(new Set(res.ids).size === target, `target=${target}: 0 duplicates`);

  const expCap = Math.round(target / 3);
  check(res.breakdown.retest === Math.min(12, expCap), `target=${target}: pulls expected retests (${res.breakdown.retest}, cap=${expCap})`);
  check(res.breakdown.trap_mtf_formula === expCap, `target=${target}: pulls playbook trap/MTF/formula drills (${res.breakdown.trap_mtf_formula})`);
  check(res.breakdown.unseen > 0, `target=${target}: fills unseen bucket (${res.breakdown.unseen})`);

  let pracLeak = 0, kmLeak = 0, masterLeak = 0;
  for (const id of res.ids) {
    const rec = byId.get(id);
    check(!!rec, `id ${id} exists in bank`);
    if (practiceFolders.has(rec.exam_folder)) pracLeak++;
    if ((rec.flags || []).includes('KEY_MISMATCH')) kmLeak++;
    if (masteredIds.includes(id)) masterLeak++;
  }
  check(pracLeak === 0, `target=${target}: 0 PHARMATEST.IN leaks (${pracLeak})`);
  check(kmLeak === 0, `target=${target}: 0 KEY_MISMATCH leaks (${kmLeak})`);
  check(masterLeak === 0, `target=${target}: 0 mastered ID leaks (${masterLeak})`);
  console.log(`smart session target=${target}:`, res.breakdown);
}

// 4. Test shuffle seed yields a different draw
const s1 = TEL.buildSmartSession(pyqData, tStore, pb, { targetCount: 30, seed: '2026-12-25', nowTs });
const s2 = TEL.buildSmartSession(pyqData, tStore, pb, { targetCount: 30, seed: '2026-12-25-s1', nowTs });
check(JSON.stringify(s1.ids) !== JSON.stringify(s2.ids), 'different seed / shuffle nonce changes session mix');

// 5. Synthetic strict exclusion test (practice_set, KEY_MISMATCH, AI variant)
const synQs = [
  { id: 991001, exam_folder: 'PHARMATEST.IN PRACTICE SETS', subject: 'Pharmacology', question: 'P1?', A: 'a', B: 'b', C: 'c', D: 'd', answer: 'A', flags: [] },
  { id: 991002, exam_folder: 'AIIMS', subject: 'Pharmacology', question: 'KM?', A: 'a', B: 'b', C: 'c', D: 'd', answer: 'B', flags: ['KEY_MISMATCH'] },
  { id: 991003, exam_folder: 'AIIMS', subject: 'Pharmacology', record_type: 'ai_generated_variant', question: 'AI?', A: 'a', B: 'b', C: 'c', D: 'd', answer: 'C', flags: [] },
  { id: 991004, exam_folder: 'AIIMS', subject: 'Pharmacology', question: 'Clean?', A: 'a', B: 'b', C: 'c', D: 'd', answer: 'D', flags: [] }
];
const synPb = { trap_words: [{ id: 'NOT', drill_ids: [991001, 991002, 991003, 991004] }] };
const synRes = TEL.buildSmartSession(synQs, TEL.emptyState(), synPb, { targetCount: 15, seed: 'x', nowTs });
check(synRes.ids.length === 1 && synRes.ids[0] === 991004, `synthetic strict exclusion returns only #991004 (got ${JSON.stringify(synRes.ids)})`);

// 6. Test getBackupHealth across all 4 states
const dayMs = 24 * 3600 * 1000;
const hIdle = TEL.getBackupHealth(0, 0, nowTs);
check(hIdle.status === 'none_idle', `none_idle state (${JSON.stringify(hIdle)})`);
const hMiss = TEL.getBackupHealth(null, 5, nowTs);
check(hMiss.status === 'missing_warn' && hMiss.message.includes('pyq-backup-v2'), `missing_warn state (${JSON.stringify(hMiss)})`);
const hFresh = TEL.getBackupHealth(nowTs - 3 * dayMs, 10, nowTs);
check(hFresh.status === 'fresh' && hFresh.daysAgo === 3, `fresh state 3d (${JSON.stringify(hFresh)})`);
const hFresh7 = TEL.getBackupHealth(nowTs - 7 * dayMs, 10, nowTs);
check(hFresh7.status === 'fresh' && hFresh7.daysAgo === 7, `fresh state boundary 7d (${JSON.stringify(hFresh7)})`);
const hStale = TEL.getBackupHealth(nowTs - 8 * dayMs, 10, nowTs);
check(hStale.status === 'stale' && hStale.daysAgo === 8 && hStale.message.includes('pyq-backup-v2'), `stale state 8d (${JSON.stringify(hStale)})`);

// 7. Verify index.html wiring for pyq_nit_sim_v1, pyq_last_backup_ts_v1, and renderProgressPanel callbacks
check(html.includes('pyq_nit_sim_v1'), 'index.html declares pyq_nit_sim_v1');
check(html.includes('pyq_last_backup_ts_v1'), 'index.html declares pyq_last_backup_ts_v1');
check(html.includes('nit_sim: loadNitSimBackup()'), 'buildBackupPayload includes nit_sim');
check(html.includes('obj.nit_sim !== undefined && !Array.isArray(obj.nit_sim)'), 'validateBackupShape validates nit_sim optionally');
check(html.includes('if (Array.isArray(obj.nit_sim)) saveNitSimBackup(obj.nit_sim);'), 'importBackup restores nit_sim backward-compatibly');
check(html.includes('pyq_booster_prog_v1'), 'index.html declares pyq_booster_prog_v1');
check(html.includes('booster_prog: loadBoosterProgBackup()'), 'buildBackupPayload includes booster_prog');
check(html.includes('obj.booster_prog !== undefined && !isPlainObject(obj.booster_prog)'), 'validateBackupShape validates booster_prog optionally');
check(html.includes('if (isPlainObject(obj.booster_prog)) saveBoosterProgBackup(obj.booster_prog);'), 'importBackup restores booster_prog backward-compatibly');
check(html.includes('allQuestions: PYQ_DATA') && html.includes('exportBackup: exportBackupNow'), 'renderProgressPanel receives allQuestions & exportBackup');
check(telSrc.includes('Today\\u2019s Smart Session') && telSrc.includes('Export Backup Now (pyq-backup-v2)'), 'telemetry_coach.js renders Smart Session & Backup Safeguard');

// 8. Verify sw.js bumped to pyqsuite-lab-v9 or newer
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v(9|\d{2,})/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v9 or newer');

console.log('smart session & backup checks done, failures:', fails);
process.exit(fails ? 1 : 0);
