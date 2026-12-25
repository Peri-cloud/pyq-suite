// Phase 7 release QA verification tests for pyq-suite-site.
// Run: node tests/test_phase7_release.js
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

// 2. Benchmark lazy search index (js/search_index.js) across all 29,613 records
const siPath = path.join('js', 'search_index.js');
check(fs.existsSync(siPath), 'js/search_index.js exists');
const siSb = { window: {} };
vm.runInNewContext(fs.readFileSync(siPath, 'utf8'), siSb);
const SI = siSb.window.PYQ_SEARCH_INDEX;
check(SI && typeof SI.searchIdSet === 'function', 'PYQ_SEARCH_INDEX exported');
check(SI.isBuilt() === false, 'search index is lazy (not built on load)');

const tBuild0 = Date.now();
SI.build(pyqData);
const buildMs = Date.now() - tBuild0;
check(SI.isBuilt() === true, 'search index built after build()');

const queries = ['atropine', 'aspirin asthma', 'schedule x', 'autoclave', 'metformin'];
let maxQueryMs = 0;
for (const q of queries) {
  const t0 = Date.now();
  const hits = SI.searchIdSet(q, pyqData);
  const ms = Date.now() - t0;
  if (ms > maxQueryMs) maxQueryMs = ms;
  const hitCount = Object.keys(hits).length;
  check(hitCount > 0, `search "${q}" returned >0 hits (got ${hitCount})`);
  check(ms < 150, `search "${q}" completed in <150ms (got ${ms}ms)`);
}
console.log(`search benchmark: build=${buildMs}ms | max_query=${maxQueryMs}ms (limit 150ms)`);

// 3. Service Worker hardening (sw.js)
const sw = fs.readFileSync('sw.js', 'utf8');
check(!sw.includes("const C = 'pyqsuite-syl-1'"), 'sw.js cache version bumped from old pyqsuite-syl-1');
check(sw.includes("pyqsuite-lab-v2"), 'sw.js uses bumped cache key pyqsuite-lab-v2');
check(sw.includes("'images/map.js'"), 'sw.js precaches images/map.js');
check(sw.includes("'js/search_index.js'") && sw.includes("'js/analytics_lab.js'") && sw.includes("'js/reasoning_coach.js'") && sw.includes("'js/examiner_lab.js'") && sw.includes("'js/telemetry_coach.js'") && sw.includes("'js/written_skill_lab.js'"), 'sw.js precaches all js/*.js modules');
check(sw.includes("'data/exam_profiles.js'") && sw.includes("'data/provenance.js'"), 'sw.js precaches lightweight data/*.js sidecars');
check(!/PRECACHE\s*=\s*\[[\s\S]*audit_ledger\.js[\s\S]*\]/.test(sw), 'sw.js keeps heavy data/audit_ledger.js lazy-cached (not in PRECACHE)');
check(sw.includes('networkFirst') && sw.includes('isHtml || isJs'), 'sw.js uses network-first for index.html and js/ assets');
check(sw.includes('SKIP_WAITING'), 'sw.js handles SKIP_WAITING message');

// 4. Update-available toast + 360px mobile & a11y polish in index.html
check(html.includes('updatefound') && html.includes('controllerchange'), 'index.html listens to SW updatefound and controllerchange');
check(html.includes('Update available'), 'index.html renders Update available toast');
check(html.includes('max-width:420px') && html.includes('focus-visible'), 'index.html includes 360px/420px mobile & focus-visible polish');
check(html.includes('js/search_index.js'), 'index.html loads js/search_index.js');

// 5. APK & CI workflows
const apkYml = fs.readFileSync(path.join('.github', 'workflows', 'apk.yml'), 'utf8');
check(apkYml.includes('cp -r ../js www/js'), 'apk.yml copies js/ into Capacitor www/');
check(apkYml.includes('cp -r ../data www/data'), 'apk.yml copies data/ into Capacitor www/');
const checksYml = fs.readFileSync(path.join('.github', 'workflows', 'checks.yml'), 'utf8');
check(checksYml.includes('node tests/run_all.js'), 'checks.yml runs node tests/run_all.js');
check(fs.existsSync(path.join('tests', 'run_all.js')), 'tests/run_all.js exists');

// 6. Zero mandatory external URLs introduced in index.html shell or js/*.js
// Strip JSON data blocks before checking index.html
let shell = html;
for (const tagId of ['pyq-data-json', 'pyq-meta-json', 'pyq-syllabus-json']) {
  const s = shell.indexOf(`id="${tagId}">`);
  if (s >= 0) {
    const e = shell.indexOf('</script>', s);
    shell = shell.slice(0, s) + shell.slice(e + 9);
  }
}
// Allow only optional user-initiated links (openExternal / href google search / w3 svg xmlns / schema)
const badShellUrls = [];
for (const m of shell.matchAll(/(?:src|href)=["'](https?:\/\/[^"']+)["']/gi)) {
  badShellUrls.push(m[1]);
}
check(badShellUrls.length === 0, `no mandatory external src/href URLs in index.html shell (found: ${badShellUrls.join(', ')})`);

const badJsUrls = [];
for (const f of fs.readdirSync('js').filter(x => x.endsWith('.js'))) {
  const src = fs.readFileSync(path.join('js', f), 'utf8');
  for (const m of src.matchAll(/https?:\/\/[^\s"'`)]+/gi)) {
    badJsUrls.push(`${f}: ${m[0]}`);
  }
}
check(badJsUrls.length === 0, `no external URLs in js/*.js (found: ${badJsUrls.join(', ')})`);

console.log('phase7 checks done, failures:', fails);
process.exit(fails ? 1 : 0);
