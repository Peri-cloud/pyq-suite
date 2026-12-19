// Data + structure checks for pyq-suite-site. Run on every push via Actions.
const fs = require('fs'), cp = require('child_process'), os = require('os'), path = require('path');
let fails = 0; const fail = (m) => { if (fails < 30) console.error('FAIL:', m); fails++; };
const h = fs.readFileSync('index.html', 'utf8');
const a = h.indexOf('id="pyq-data-json">') + 'id="pyq-data-json">'.length, b = h.indexOf('</script>', a);
const ma = h.indexOf('id="pyq-meta-json">') + 'id="pyq-meta-json">'.length, mb = h.indexOf('</script>', ma);
let data, meta;
try { data = JSON.parse(h.slice(a, b)); } catch (e) { fail('question data block does not parse: ' + e.message); process.exit(1); }
try { meta = JSON.parse(h.slice(ma, mb)); } catch (e) { fail('meta data block does not parse: ' + e.message); process.exit(1); }
console.log('records:', data.length);
if (!Array.isArray(data) || data.length < 1000) fail('question bank looks empty or far too small');
if (meta.count !== data.length) fail(`meta.count (${meta.count}) does not match actual record count (${data.length})`);

const ids = new Set();
let imageOnlyRows = 0; const incompleteNoImage = [];
for (const r of data) {
  if (ids.has(r.id)) fail('duplicate id: ' + r.id + ' (' + r.exam_folder + ' / ' + r.test + ' #' + r.no + ')');
  ids.add(r.id);
  for (const f of ['exam_folder', 'test']) if (!r[f]) fail('missing ' + f + ' in id ' + r.id);
  const hasImages = (r.images_cdn && r.images_cdn.length) || (r.images_b64 && r.images_b64.length);
  const textComplete = r.question && r.A && r.B && r.C && r.D;
  if (!textComplete) {
    if (hasImages) imageOnlyRows++;  // figure-based question: text blank by design, image carries the content
    else incompleteNoImage.push(r.id + ' (' + r.exam_folder + ' / ' + r.test + ' #' + r.no + ')');
  }
  if (!['A', 'B', 'C', 'D'].includes(r.answer)) fail('answer not A-D for id ' + r.id + ': ' + r.answer);
}
console.log('image-only rows (text incomplete by design, has an image - expected to exist):', imageOnlyRows);
if (imageOnlyRows > 500) fail('more image-only rows than expected (' + imageOnlyRows + ' > 500) - check for a real data problem');
// baseline: 23 pre-existing rows with no text AND no image were known as of 19 Dec 2026 (see KNOWN_DATA_GAPS.md). Allow a small buffer; fail only if new ones appear.
console.log('rows with no text and no image (pre-existing data gaps):', incompleteNoImage.length);
if (incompleteNoImage.length > 30) { incompleteNoImage.slice(0, 10).forEach(x => fail('incomplete row, no image: ' + x)); fail('more incomplete/no-image rows than the known baseline (' + incompleteNoImage.length + ' > 30) - new data problem introduced?'); }

const realFolders = new Set(data.map(r => r.exam_folder));
const realTests = new Set(data.map(r => r.test));
for (const f of realFolders) if (!meta.exam_folders.includes(f)) fail('exam_folder in data but missing from meta.exam_folders: ' + f);
for (const t of realTests) if (!meta.tests.includes(t)) fail('test in data but missing from meta.tests: ' + t);

if (meta.years) {
  const yearTotal = meta.years.reduce((s, y) => s + y.count, 0);
  const withYear = data.filter(r => r.year !== null && r.year !== undefined).length;
  if (yearTotal !== withYear) fail(`meta.years total (${yearTotal}) does not match rows with a year (${withYear})`);
  const unknownActual = data.length - withYear;
  if (meta.unknown_year_count !== unknownActual) fail(`meta.unknown_year_count (${meta.unknown_year_count}) != actual (${unknownActual})`);
}

const rest = h.slice(0, h.indexOf('id="pyq-data-json">')) + h.slice(h.indexOf('id="pyq-meta-json">'));
const re = /<script>([\s\S]*?)<\/script>/g; let m, n = 0;
while ((m = re.exec(rest))) {
  const code = m[1].trim(); if (!code) continue;
  const f = path.join(os.tmpdir(), 'pyq_' + (n++) + '.js'); fs.writeFileSync(f, code);
  try { cp.execFileSync('node', ['--check', f], { stdio: 'pipe' }); console.log('script', n, 'syntax ok'); }
  catch (e) { fail('syntax error in script ' + n + ': ' + e.stderr.toString().split('\n').slice(0, 4).join(' | ')); }
}
const htmlIds = new Set([...rest.matchAll(/\sid="([^"]+)"/g)].map(x => x[1]));
for (const x of new Set([...rest.matchAll(/\$\(["']#([\w-]+)["']\)/g)].map(x => x[1]))) if (!htmlIds.has(x)) fail('missing element #' + x);
for (const f of ['manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png']) if (!fs.existsSync(f)) fail('missing file ' + f);

// ---- syllabus tab data (added with the Syllabus feature)
{
  const sa = h.indexOf('id="pyq-syllabus-json">'); 
  if (sa < 0) fail('syllabus data block missing (run tools/tag_syllabus.py then tools/apply_syllabus_tab.py)');
  else {
    const s0 = sa + 'id="pyq-syllabus-json">'.length; let sd;
    try { sd = JSON.parse(h.slice(s0, h.indexOf('</script>', s0))); } catch (e) { fail('syllabus JSON does not parse: ' + e.message); }
    if (sd) {
      const tids = new Set(sd.tags.topics.map(t => t[0])); let bad = 0, missing = 0;
      for (const [id, v] of Object.entries(sd.tags.tags)) { if (!ids.has(Number(id)) || !tids.has(v.split(':')[0])) bad++; }
      for (const r of data) if (!sd.tags.tags[r.id]) missing++;
      if (bad) fail('syllabus tags reference unknown question/topic ids: ' + bad);
      if (missing) fail('questions without a syllabus tag (re-run tools/tag_syllabus.py): ' + missing);
      console.log('syllabus tags ok:', Object.keys(sd.tags.tags).length);
    }
  }
}
console.log('checks done, failures:', fails);
process.exit(fails ? 1 : 0);
