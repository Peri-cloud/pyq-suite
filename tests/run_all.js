// Master test runner for pyq-suite-site.
// Runs syntax checks on sw.js and all js/*.js, plus tests/check.js and Phases 1-7.
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const jsFiles = fs.existsSync('js')
  ? fs.readdirSync('js').filter(f => f.endsWith('.js')).sort().map(f => path.join('js', f))
  : [];

const steps = [
  ['node --check sw.js', ['--check', 'sw.js']],
  ...jsFiles.map(f => [`node --check ${f}`, ['--check', f]]),
  ['tests/check.js', [path.join('tests', 'check.js')]],
  ['tests/test_phase1_integrity.js', [path.join('tests', 'test_phase1_integrity.js')]],
  ['tests/test_phase2_analytics.js', [path.join('tests', 'test_phase2_analytics.js')]],
  ['tests/test_phase3_reasoning.js', [path.join('tests', 'test_phase3_reasoning.js')]],
  ['tests/test_phase4_examiner.js', [path.join('tests', 'test_phase4_examiner.js')]],
  ['tests/test_phase5_telemetry.js', [path.join('tests', 'test_phase5_telemetry.js')]],
  ['tests/test_phase6_written_skill.js', [path.join('tests', 'test_phase6_written_skill.js')]],
  ['tests/test_phase7_release.js', [path.join('tests', 'test_phase7_release.js')]],
  ['tests/test_audit_source_upgrade.js', [path.join('tests', 'test_audit_source_upgrade.js')]],
  ['tests/test_examiner_playbook.js', [path.join('tests', 'test_examiner_playbook.js')]],
  ['tests/test_auto_hint_ladder.js', [path.join('tests', 'test_auto_hint_ladder.js')]],
  ['tests/test_nit_full_sim.js', [path.join('tests', 'test_nit_full_sim.js')]],
  ['tests/test_formula_schedule.js', [path.join('tests', 'test_formula_schedule.js')]],
  ['tests/test_smart_session_backup.js', [path.join('tests', 'test_smart_session_backup.js')]],
  ['tests/test_ux_enterprise.js', [path.join('tests', 'test_ux_enterprise.js')]],
  ['tests/test_ux_dock_palette.js', [path.join('tests', 'test_ux_dock_palette.js')]],
  ['tests/test_pharmatest_overlay.js', [path.join('tests', 'test_pharmatest_overlay.js')]],
  ['tests/test_booster_pack.js', [path.join('tests', 'test_booster_pack.js')]],
  ['tests/test_clean_study_mode.js', [path.join('tests', 'test_clean_study_mode.js')]],
];

let failed = 0;
const results = [];
for (const [label, args] of steps) {
  console.log(`\n=== RUN: ${label} ===`);
  const res = cp.spawnSync(process.execPath, args, { stdio: 'inherit' });
  const ok = res.status === 0;
  if (!ok) failed++;
  results.push([label, ok ? 'PASS' : `FAIL (exit ${res.status})`]);
}

console.log('\n=== SUMMARY ===');
for (const [label, status] of results) {
  console.log(`  [${status}] ${label}`);
}
console.log(`\nTotal: ${results.length} | Passed: ${results.length - failed} | Failed: ${failed}`);
process.exit(failed ? 1 : 0);
