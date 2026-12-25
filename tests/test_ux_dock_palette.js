// UX-2 Native Android Bottom Dock, Focus Mode & Quick Command Palette tests.
// Run: node tests/test_ux_dock_palette.js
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

// 2. Load js/ux_controls.js into Node VM sandbox
const attrs = {};
const byId = {};
const dockBtns = [];
function makeEl(tag) {
  const obj = {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    innerHTML: '',
    children: [],
    parentNode: null,
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      toggle(c, on) { if (on) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); }
    },
    setAttribute(k, v) { this[k] = v; },
    getAttribute(k) { return (k in this) ? this[k] : null; },
    removeAttribute(k) { delete this[k]; },
    addEventListener() {},
    appendChild(child) {
      this.children.push(child);
      child.parentNode = this;
      if (child.id) byId[child.id] = child;
      if (this.id === 'ux-bottom-dock') dockBtns.push(child);
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
    },
    insertBefore(child) { this.children.unshift(child); child.parentNode = this; }
  };
  return obj;
}

const pb = JSON.parse(fs.readFileSync(path.join('data', 'examiner_playbook.json'), 'utf8'));
const actionsEl = makeEl('div');
const sb = {
  window: {
    PYQ_EXAMINER_PLAYBOOK: pb,
    localStorage: { getItem: () => null, setItem: () => {} }
  },
  document: {
    readyState: 'complete',
    documentElement: {
      setAttribute: (k, v) => { attrs[k] = v; },
      getAttribute: k => (k in attrs ? attrs[k] : null),
      removeAttribute: k => { delete attrs[k]; }
    },
    body: {
      classList: { _s: new Set(), add(c) { this._s.add(c); }, toggle(c, on) { if (on) this._s.add(c); else this._s.delete(c); }, contains(c) { return this._s.has(c); } },
      appendChild(c) { if (c.id) byId[c.id] = c; c.parentNode = this; }
    },
    head: { appendChild: () => {} },
    createElement: makeEl,
    getElementById: id => byId[id] || null,
    querySelector: sel => (sel === '.top-actions' ? actionsEl : null),
    querySelectorAll: sel => (sel === '[data-ux-dock]' ? dockBtns : []),
    addEventListener: () => {}
  },
  setTimeout: fn => { fn(); return 1; }
};
sb.window.document = sb.document;
const uxSrc = fs.readFileSync(path.join('js', 'ux_controls.js'), 'utf8');
vm.runInNewContext(uxSrc, sb);
const UX = sb.window.PYQ_UX;

// 3. Dock configuration & syncActivePage
check(UX && typeof UX.getDockConfig === 'function', 'getDockConfig exported');
const cfg = UX.getDockConfig();
check(Array.isArray(cfg.primary) && cfg.primary.length === 4, 'dock has 4 primary tabs');
check(JSON.stringify(cfg.primary.map(x => x.id)) === JSON.stringify(['practice', 'examiner', 'mock', 'progress']), 'primary tabs match practice/examiner/mock/progress');
const moreIds = cfg.more.map(x => x.id);
for (const req of ['written', 'audit', 'syllabus', 'focus', 'palette', 'backup']) {
  check(moreIds.includes(req), `More sheet covers '${req}'`);
}

let switched = null;
UX.mountUxSuite({
  showPage: p => { switched = p; },
  exportBackup: () => {},
  launchCustomDrill: () => {},
  getActivePage: () => 'practice'
});
check(dockBtns.length === 5, `mounted bottom dock has 5 buttons (4 primary + More; got ${dockBtns.length})`);
UX.syncActivePage('written');
const moreBtn = dockBtns.find(b => b.getAttribute('data-ux-dock') === 'more');
check(moreBtn && moreBtn.classList.contains('active'), 'syncActivePage highlights More when on written');
UX.syncActivePage('examiner');
const exBtn = dockBtns.find(b => b.getAttribute('data-ux-dock') === 'examiner');
check(exBtn && exBtn.classList.contains('active') && !moreBtn.classList.contains('active'), 'syncActivePage highlights Examiner when on examiner');

// 4. Focus mode toggle
check(UX.toggleFocusMode() === true && attrs['data-focus'] === 'on', 'toggleFocusMode turns data-focus="on"');
check(byId['ux-focus-exit'] && byId['ux-focus-exit'].textContent.includes('Exit Focus'), 'Exit Focus floating pill created');
check(UX.toggleFocusMode() === false && !('data-focus' in attrs), 'toggleFocusMode removes data-focus cleanly');

// 5. Command palette filterCommands unit tests
check(typeof UX.filterCommands === 'function', 'filterCommands exported');
const sampleCmds = [
  { id: '1', group: 'Workflows', label: 'NIT 120-Min Full Exam Sim', keywords: 'nit puducherry 2027 simulator' },
  { id: '2', group: 'Workflows', label: 'Match-the-Following Lab', keywords: 'mtf match list column' },
  { id: '3', group: 'Workflows', label: 'Export Backup (pyq-backup-v2)', keywords: 'backup json save apk' },
  { id: '4', group: 'INN Drug Stems', label: 'Drill -azole (120 PYQs)', keywords: '-azole antifungal ppi' },
  { id: '5', group: 'Schedules & Acts', label: 'Drill Schedule H & H1', keywords: 'schedule law act' }
];
check(UX.filterCommands(sampleCmds, '').length === 5, 'empty query returns all commands');
check(UX.filterCommands(sampleCmds, '   ').length === 5, 'whitespace query returns all commands');
check(UX.filterCommands(sampleCmds, 'nit').length === 1 && UX.filterCommands(sampleCmds, 'nit')[0].id === '1', 'query "nit" matches NIT sim');
check(UX.filterCommands(sampleCmds, 'MTF').length === 1 && UX.filterCommands(sampleCmds, 'MTF')[0].id === '2', 'query "MTF" matches Match-the-Following');
check(UX.filterCommands(sampleCmds, 'backup').length === 1 && UX.filterCommands(sampleCmds, 'backup')[0].id === '3', 'query "backup" matches Export Backup');
check(UX.filterCommands(sampleCmds, '-azole').length === 1 && UX.filterCommands(sampleCmds, '-azole')[0].id === '4', 'query "-azole" matches INN stem');
check(UX.filterCommands(sampleCmds, 'schedule').length === 1 && UX.filterCommands(sampleCmds, 'schedule')[0].id === '5', 'query "schedule" matches D&C schedule');
check(UX.filterCommands(sampleCmds, 'nonexistent_xyz').length === 0, 'unmatched query returns []');

// Verify palette opens and loads live playbook shortcuts
check(UX.openPalette() === true && byId['ux-palette-backdrop'] && byId['ux-palette-backdrop'].classList.contains('open'), 'openPalette renders dialog');
check(byId['ux-palette-list'].children.length >= 25, `palette populates pages + workflows + live playbook shortcuts (children=${byId['ux-palette-list'].children.length})`);
UX.closePalette();
check(!byId['ux-palette-backdrop'].classList.contains('open'), 'closePalette hides dialog');

// 6. CSS rules check
const css = fs.readFileSync(path.join('css', 'enterprise_ui.css'), 'utf8');
check(css.includes('.ux-bottom-dock'), 'CSS defines .ux-bottom-dock');
check(css.includes('safe-area-inset-bottom'), 'CSS applies safe-area-inset-bottom');
check(css.includes('data-focus="on"'), 'CSS defines html[data-focus="on"] rules');
check(css.includes('.ux-palette-modal'), 'CSS defines .ux-palette-modal');
check(css.includes('.ux-more-sheet'), 'CSS defines .ux-more-sheet');

// 7. index.html wiring & sw.js v11+
check(html.includes('PYQ_UX.mountUxSuite'), 'index.html calls PYQ_UX.mountUxSuite');
check(html.includes('PYQ_UX.syncActivePage'), 'showPage() calls PYQ_UX.syncActivePage');
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v(1[1-9]|[2-9]\d)/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v11 or newer');

console.log('ux-2 summary:', { dockButtons: dockBtns.length, moreCount: cfg.more.length, paletteChildren: byId['ux-palette-list'].children.length });
console.log('ux dock & palette checks done, failures:', fails);
process.exit(fails ? 1 : 0);
