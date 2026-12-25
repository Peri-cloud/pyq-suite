// UX-1 Enterprise Design System, Instant Boot Skeleton, Reading Comfort Bar & Idle Prewarm tests.
// Run: node tests/test_ux_enterprise.js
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

// 2. css/enterprise_ui.css checks
const cssPath = path.join('css', 'enterprise_ui.css');
check(fs.existsSync(cssPath), 'css/enterprise_ui.css exists');
const css = fs.readFileSync(cssPath, 'utf8');
check(css.includes('data-theme="light"'), 'CSS defines light theme tokens');
check(css.includes('data-theme="dark"'), 'CSS defines dark theme tokens');
check(css.includes('data-theme="sepia"'), 'CSS defines sepia theme tokens');
check(css.includes('#ebe2d0') && css.includes('#fdfaf3') && css.includes('#2c241b') && css.includes('#0f766e'), 'CSS uses Warm Sepia palette');
check(css.includes('data-font="sm"') && css.includes('data-font="md"') && css.includes('data-font="lg"'), 'CSS defines S/M/L reading font scales');
check(css.includes('tabular-nums'), 'CSS enforces tabular-nums');
check(css.includes('content-visibility: auto'), 'CSS enables 60fps content-visibility: auto virtualization');
check(css.includes('prefers-reduced-motion: reduce'), 'CSS respects prefers-reduced-motion');
check(css.includes('--q-bg') && css.includes('--expl-bg') && css.includes('.opt-btn.correct') && css.includes('.answerkey-row') && css.includes('.solution-label'), 'CSS defines 4-zone Question/Options/Answer/Solution hierarchy');
check(!/https?:\/\/fonts\.googleapis|https?:\/\/cdn\./i.test(css), 'CSS has zero external font/CDN URLs');

// 3. js/ux_controls.js unit tests in Node VM sandbox
const uxPath = path.join('js', 'ux_controls.js');
check(fs.existsSync(uxPath), 'js/ux_controls.js exists');
const uxSrc = fs.readFileSync(uxPath, 'utf8');

const storage = {};
const attrs = {};
const bodyClasses = new Set();
let toastAdded = 0;
let splashOut = false;
let splashRemoved = false;
const headAppended = [];
let idleCalled = false;

function makeEl(tag) {
  return {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    children: [],
    parentNode: null,
    classList: {
      add(c) { if (this._splash) splashOut = true; if (this._set) this._set.add(c); },
      remove(c) { if (this._set) this._set.delete(c); },
      toggle(c, on) { if (on) bodyClasses.add(c); else bodyClasses.delete(c); },
      contains(c) { return this._set ? this._set.has(c) : false; },
      _set: new Set()
    },
    setAttribute(k, v) { this[k] = v; },
    getAttribute(k) { return this[k] || null; },
    addEventListener() {},
    appendChild(child) {
      this.children.push(child);
      child.parentNode = this;
      if (this.id === 'ux-toast-wrap') toastAdded++;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
    },
    insertBefore(child) { this.children.unshift(child); child.parentNode = this; }
  };
}

const splashEl = makeEl('div');
splashEl.id = 'pyq-boot-splash';
splashEl.classList._splash = true;
splashEl.parentNode = { removeChild() { splashRemoved = true; } };
const toastWrapEl = makeEl('div');
toastWrapEl.id = 'ux-toast-wrap';
const actionsEl = makeEl('div');

const sb = {
  window: {
    localStorage: {
      getItem: k => (k in storage ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); }
    },
    requestIdleCallback: cb => { idleCalled = true; cb(); }
  },
  document: {
    readyState: 'complete',
    documentElement: {
      setAttribute: (k, v) => { attrs[k] = v; },
      getAttribute: k => attrs[k] || null
    },
    body: {
      classList: {
        add(c) { bodyClasses.add(c); },
        toggle(c, on) { if (on) bodyClasses.add(c); else bodyClasses.delete(c); },
        contains(c) { return bodyClasses.has(c); }
      },
      appendChild(c) { c.parentNode = this; }
    },
    head: { appendChild: sc => headAppended.push(sc.src) },
    createElement: makeEl,
    getElementById: id => {
      if (id === 'pyq-boot-splash') return splashEl;
      if (id === 'ux-toast-wrap') return toastWrapEl;
      return null;
    },
    querySelector: sel => (sel === '.top-actions' ? actionsEl : null),
    querySelectorAll: () => []
  },
  setTimeout: (fn) => { fn(); return 1; }
};
sb.window.document = sb.document;
vm.runInNewContext(uxSrc, sb);
const UX = sb.window.PYQ_UX;

check(!!UX, 'window.PYQ_UX exported');
check(UX.normalizeTheme('sepia') === 'sepia', 'normalizeTheme sepia');
check(UX.normalizeTheme('DARK') === 'dark', 'normalizeTheme DARK -> dark');
check(UX.normalizeTheme('invalid') === 'light', 'normalizeTheme fallback -> light');
check(UX.normalizeFontSize('sm') === 'sm' && UX.normalizeFontSize('LG') === 'lg' && UX.normalizeFontSize('xl') === 'md', 'normalizeFontSize S/M/L + fallback');

UX.applyTheme('sepia', true);
check(attrs['data-theme'] === 'sepia' && storage.pyq_theme_v2 === 'sepia' && !bodyClasses.has('theme-dark'), 'applyTheme sepia sets attr & persists');
UX.applyTheme('dark', true);
check(attrs['data-theme'] === 'dark' && bodyClasses.has('theme-dark'), 'applyTheme dark syncs legacy body.theme-dark');
UX.applyFontSize('lg', true);
check(attrs['data-font'] === 'lg' && storage.pyq_font_v1 === 'lg', 'applyFontSize lg sets attr & persists');

const tRes = UX.toast('Saved!', 'success');
check(tRes.shown === true && tRes.kind === 'success' && toastAdded >= 1, 'toast renders accessible status message');

const dRes = UX.dismissSplash();
check(dRes === true && splashOut === true && splashRemoved === true, 'dismissSplash fades and removes #pyq-boot-splash');

const pMode = UX.scheduleIdlePrewarm();
check(pMode === 'idle' && idleCalled === true && headAppended.includes('data/examiner_playbook.js') && headAppended.includes('js/search_index.js'), `scheduleIdlePrewarm loads playbook & search index (${JSON.stringify(headAppended)})`);

// 4. index.html integration checks
check(html.includes('href="css/enterprise_ui.css"'), 'index.html links css/enterprise_ui.css');
check(html.includes('src="js/ux_controls.js"'), 'index.html loads js/ux_controls.js');
const splashIdx = html.indexOf('id="pyq-boot-splash"');
const pyqIdx = html.indexOf('id="pyq-data-json"');
check(splashIdx > 0 && splashIdx < pyqIdx, '#pyq-boot-splash appears strictly BEFORE #pyq-data-json');
check(html.includes('PYQ_UX.dismissSplash') && html.includes('PYQ_UX.scheduleIdlePrewarm'), 'init() calls dismissSplash and scheduleIdlePrewarm');
check(html.includes('pyq_theme_v2') && html.includes('pyq_font_v1'), 'head bootstrapper prevents flash-of-wrong-theme');

// 5. sw.js v10+ & apk.yml css/ sync checks
const sw = fs.readFileSync('sw.js', 'utf8');
check(/pyqsuite-lab-v(1\d|[2-9]\d)/.test(sw), 'sw.js cache bumped to pyqsuite-lab-v10 or newer');
check(sw.includes("'css/enterprise_ui.css'") && sw.includes("'js/ux_controls.js'"), 'sw.js precaches css/enterprise_ui.css and js/ux_controls.js');
const apkYml = fs.readFileSync(path.join('.github', 'workflows', 'apk.yml'), 'utf8');
check(apkYml.includes('cp -r ../css www/css'), 'apk.yml copies ../css into www/css');

console.log('ux-1 summary:', { prewarmed: headAppended, theme: attrs['data-theme'], font: attrs['data-font'], splashIdx, pyqIdx });
console.log('ux enterprise checks done, failures:', fails);
process.exit(fails ? 1 : 0);
