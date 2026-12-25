// Auto-Hint Ladder verification tests for js/reasoning_coach.js.
// Run: node tests/test_auto_hint_ladder.js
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
const hist = pyqData.filter(r => !practiceFolders.has(r.exam_folder));
const pb = JSON.parse(fs.readFileSync(path.join('data', 'examiner_playbook.json'), 'utf8'));
const pilot = JSON.parse(fs.readFileSync(path.join('data', 'reasoning_pilot.json'), 'utf8'));

// 2. Load js/reasoning_coach.js into Node VM sandbox
const coachPath = path.join('js', 'reasoning_coach.js');
const sb = { window: {}, document: { createElement: () => ({}), head: { appendChild: () => {} } } };
vm.runInNewContext(fs.readFileSync(coachPath, 'utf8'), sb);
const RC = sb.window.PYQ_REASONING_COACH;
check(RC && typeof RC.buildAutoHintLadder === 'function', 'buildAutoHintLadder exported on window.PYQ_REASONING_COACH');

// 3. Match-the-Following Golden Column detection (>= 10 real MTF PYQs)
const goldenCard = pb.match_the_following.trap_breakdown.find(t => t.id === 'golden_column_instant');
let mtfGoldenHits = 0;
for (const id of (goldenCard.drill_ids || []).slice(0, 15)) {
  const res = RC.buildAutoHintLadder(byId.get(id));
  check(res.source === 'auto_rule_based' && res.badge === 'Auto-Coach · Rule-Based' && res.steps.length === 4, `MTF #${id} valid auto ladder`);
  if (res.steps[0].includes('Golden Column found on row')) mtfGoldenHits++;
}
check(mtfGoldenHits >= 10, `Golden Column fires on >= 10 real MTF PYQs (got ${mtfGoldenHits})`);

// 4. Negative inversion NOT/EXCEPT (>= 10 PYQs)
const negRows = hist.filter(r => /\b(NOT|EXCEPT|INCORRECT|FALSE)\b/.test(r.question || '') && r.A && r.B && r.C && r.D).slice(0, 12);
let negHits = 0;
for (const q of negRows) {
  const res = RC.buildAutoHintLadder(q);
  if (res.steps[0].includes('Negative inversion stem')) negHits++;
}
check(negHits >= 10, `Negative inversion hint fires on >= 10 PYQs (got ${negHits})`);

// 5. INN drug stems (>= 10 PYQs)
const innRows = hist.filter(r => /(azole|cillin|olol|caine|pril|statin|prazole|sartan|floxacin)\b/i.test([r.A, r.B, r.C, r.D].join(' '))).slice(0, 12);
let innHits = 0;
for (const q of innRows) {
  const res = RC.buildAutoHintLadder(q);
  if (res.steps[1].includes('INN drug stem(s) in options:')) innHits++;
}
check(innHits >= 10, `INN stem scan fires on >= 10 PYQs (got ${innHits})`);

// 6. Calculation / Unit PYQs (>= 10 PYQs)
const calcRows = hist.filter(r => /\b\d+(?:\.\d+)?\s*(?:mg|gm|ml|kg|%\s*w\/v)\b/i.test(r.question || '')).slice(0, 12);
let calcHits = 0;
for (const q of calcRows) {
  const res = RC.buildAutoHintLadder(q);
  if (res.steps[0].includes('Calculation / unit cues detected')) calcHits++;
}
check(calcHits >= 10, `Calculation/unit hint fires on >= 10 PYQs (got ${calcHits})`);

// 7. KEY_MISMATCH flagged PYQs (>= 5 PYQs)
const kmRows = hist.filter(r => (r.flags || []).includes('KEY_MISMATCH')).slice(0, 8);
let kmHits = 0;
for (const q of kmRows) {
  const res = RC.buildAutoHintLadder(q);
  if (res.steps[2].includes('KEY_MISMATCH')) kmHits++;
}
check(kmHits >= 5, `KEY_MISMATCH warning fires on >= 5 PYQs (got ${kmHits})`);

// 8. ZERO answer-text leaks in Steps 1-3 across 200 sampled historical PYQs + latency benchmark
const sample200 = hist.filter(r => r.question && r.A && r.B && r.C && r.D && r.explanation && ['A', 'B', 'C', 'D'].includes(r.answer)).filter((_, i) => i % 50 === 0).slice(0, 200);
let leaks = 0;
let explicitLeaks = 0;
const t0 = Date.now();
for (const q of sample200) {
  const res = RC.buildAutoHintLadder(q);
  const s123 = res.steps.slice(0, 3).join('\n');
  if (/correct\s+answer\s+is\s+[A-D]\b/i.test(s123)) explicitLeaks++;
  // Check step 3 redaction specifically (Step 2 may mention stem classes or options structurally, never winning option verbatim inside Step 3!)
  const winVal = String(q[q.answer] || '').trim();
  if (winVal.length >= 5) {
    if (s123.toLowerCase().includes(winVal.toLowerCase())) {
      leaks++;
      if (leaks <= 5) console.error(`LEAK on #${q.id}: win='${winVal}' in`, s123.slice(0, 160));
    }
  }
}
const elapsedMs = Date.now() - t0;
check(sample200.length >= 200, `tested 200 historical PYQs (got ${sample200.length})`);
check(leaks === 0, `0 winning-option verbatim leaks in Steps 1-3 across 200 PYQs (leaked=${leaks})`);
check(explicitLeaks === 0, `0 explicit 'Correct answer is [A-D]' leaks in Steps 1-3 (leaked=${explicitLeaks})`);
check(elapsedMs < 200, `200 ladders built in <200ms (<1ms/card; got ${elapsedMs}ms)`);

// 9. Verify 25 curated pilot records stay labelled Curated Pilot (not replaced)
const coachSrc = fs.readFileSync(coachPath, 'utf8');
check(coachSrc.includes('Curated Pilot'), 'reasoning_coach.js preserves Curated Pilot badge for pilot items');
check(coachSrc.includes('Auto-Coach \\u00b7 Rule-Based'), 'reasoning_coach.js labels auto ladder Auto-Coach · Rule-Based');
check(pilot.records.length === 25, '25 curated pilot records intact');

// 10. sw.js bumped to pyqsuite-lab-v6 or newer
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v([6-9]|\d{2,})/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v6 or newer');

console.log(`auto-hint summary: mtfGolden=${mtfGoldenHits} | neg=${negHits} | inn=${innHits} | calc=${calcHits} | km=${kmHits} | leaks=${leaks} | explicitLeaks=${explicitLeaks} | 200_cards_ms=${elapsedMs}`);
console.log('auto hint ladder checks done, failures:', fails);
process.exit(fails ? 1 : 0);
