#!/usr/bin/env python3
"""Injects the Syllabus tab into index.html (idempotent). Run tools/tag_syllabus.py first."""
import os, re, json
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.join(ROOT, 'index.html')
h = open(P, encoding='utf-8').read()
h = re.sub(r'<!--SYL-CSS-->.*?<!--/SYL-CSS-->', '', h, flags=re.S)
h = re.sub(r'<!--SYL-PAGE-->.*?<!--/SYL-PAGE-->', '', h, flags=re.S)
h = re.sub(r'<!--SYL-JS-->.*?<!--/SYL-JS-->', '', h, flags=re.S)
h = h.replace('<button class="nav-btn" data-page="syllabus">Syllabus</button>\n    ', '')
css = '''<!--SYL-CSS--><style>
.syl-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
.syl-sub{background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--radius);padding:10px 14px;margin:10px 0}
.syl-sub summary{cursor:pointer;font-weight:700}
.syl-list{list-style:none;margin:8px 0;padding:0}
.syl-topic{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--border)}
.syl-check{display:inline-flex;gap:8px;align-items:center;flex:1 1 260px}
.syl-meta{color:var(--text-muted);font-size:.85rem}
.syl-bar{height:8px;background:var(--bg-elev-2);border-radius:99px;overflow:hidden;margin:8px 0}
.syl-bar-in{height:100%;background:var(--primary)}
</style><!--/SYL-CSS-->'''
h = h.replace('</head>', css + '\n</head>', 1)
h = h.replace('<button class="nav-btn" data-page="audit">Audit</button>', '<button class="nav-btn" data-page="audit">Audit</button>\n    <button class="nav-btn" data-page="syllabus">Syllabus</button>', 1)
page = '''<!--SYL-PAGE--><section id="page-syllabus" class="page" hidden aria-labelledby="syl-h1">
  <h1 id="syl-h1">Syllabus tracker</h1>
  <p class="subtle">Syllabus topics linked to PYQs. Topic tags are an automatic first pass and can be wrong; use them to focus, not as ground truth. Ticks are saved in this browser and included in backups.</p>
  <div id="syl-root"></div>
</section><!--/SYL-PAGE-->'''
h = h.replace('</main>', page + '\n</main>', 1)
h = h.replace('<div id="p-list"></div>', '<div id="syl-filter-banner" class="banner" hidden></div>\n  <div id="p-list"></div>', 1) if 'syl-filter-banner' not in h else h
data = {'syllabus': json.load(open(os.path.join(ROOT, 'syllabus', 'syllabus.json'), encoding='utf-8')),
        'tags': json.load(open(os.path.join(ROOT, 'syllabus', 'syllabus-tags.json'), encoding='utf-8'))}
blob = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
js = open(os.path.join(ROOT, 'tools', 'syllabus_tab.js'), encoding='utf-8').read()
inj = '<!--SYL-JS--><script type="application/json" id="pyq-syllabus-json">' + blob + '</script>\n<script>\n' + js + '\n</script><!--/SYL-JS-->\n'
i = h.rindex('</body>')
h = h[:i] + inj + h[i:]
open(P, 'w', encoding='utf-8').write(h)
print('injected syllabus tab;', len(h)//1024, 'KB')
