const C = 'pyqsuite-lab-v16';

// Fast core precache: app shell + image map + js modules + lightweight data sidecars.
// Heavy sidecars (data/audit_ledger.js ~6.1 MB, data/examiner_index.js ~1.0 MB) are lazy-cached on fetch.
const PRECACHE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'images/map.js',
  'css/enterprise_ui.css',
  'js/ux_controls.js',
  'js/search_index.js',
  'js/analytics_lab.js',
  'js/reasoning_coach.js',
  'js/examiner_lab.js',
  'js/telemetry_coach.js',
  'js/written_skill_lab.js',
  'js/booster_lab.js',
  'data/booster/manifest.js',
  'data/exam_profiles.js',
  'data/provenance.js',
  'data/reasoning_pilot.js',
  'data/generated_variants.js',
  'data/written_bank.js',
  'data/skill_stations.js',
  'data/verifications.js',
  'data/explanation_overlay.js',
  'data/clean_filter.js',
  'data/examiner_playbook.js'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(C).then(c =>
      Promise.all(PRECACHE.map(url => c.add(url).catch(() => {})))
    )
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== C).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function networkFirst(req) {
  return fetch(req)
    .then(res => {
      if (res && res.ok) {
        const clone = res.clone();
        caches.open(C).then(c => c.put(req, clone));
      }
      return res;
    })
    .catch(() => caches.match(req, { ignoreSearch: true }));
}

function cacheFirst(req) {
  return caches.match(req, { ignoreSearch: true }).then(hit =>
    hit || fetch(req).then(res => {
      if (res && res.ok) {
        const clone = res.clone();
        caches.open(C).then(c => c.put(req, clone));
      }
      return res;
    })
  );
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;

  const isHtml = e.request.mode === 'navigate' || /\/(index\.html)?$/.test(url.pathname);
  const isJs = /\/js\/[^/]+\.js$/.test(url.pathname);
  // Network-first for HTML and js/ modules so PWAs never stay stuck on stale code
  if (isHtml || isJs) {
    e.respondWith(networkFirst(e.request));
    return;
  }
  e.respondWith(cacheFirst(e.request));
});
