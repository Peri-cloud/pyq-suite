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
.an-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:10px;background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--radius);padding:12px;margin:10px 0}
.an-filters label{display:block;font-size:.76rem;font-weight:700;color:var(--text-muted);margin-bottom:4px}
.an-filters select{width:100%;padding:7px;border-radius:var(--radius-sm);border:1px solid var(--border);background:var(--bg);color:var(--text)}
.an-warn{background:var(--warn-bg);color:var(--warn);border:1px solid var(--warn);border-radius:var(--radius-sm);padding:10px 12px;font-size:.86rem;font-weight:600;margin:10px 0}
.an-disclosure{font-size:.75rem;color:var(--text-muted);background:var(--bg-elev-2);padding:5px 8px;border-radius:4px;margin:6px 0 8px}
.an-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin:10px 0}
.an-kpi{background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px;text-align:center}
.an-kpi strong{display:block;font-size:1.15rem;color:var(--text)}
.an-kpi span{font-size:.73rem;color:var(--text-muted)}
.an-card{background:var(--bg-elev);border:1px solid var(--border);border-radius:var(--radius);padding:14px;margin:12px 0}
.an-card h3{margin:0 0 6px;font-size:1rem}
.an-card-head{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.an-conf-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}
.an-badge{display:inline-block;font-size:.72rem;font-weight:700;padding:3px 8px;border-radius:99px;background:var(--chip-bg);color:var(--text-muted)}
.an-badge.ok{background:var(--ok-bg);color:var(--ok)}
.an-badge.warn{background:var(--warn-bg);color:var(--warn)}
.an-bar-row{margin:7px 0}
.an-bar-head{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;font-size:.83rem;margin-bottom:3px}
.an-bar-label{font-weight:600;flex:1 1 200px}
.an-bar-val{color:var(--text-muted);font-size:.78rem}
.an-bar-track{height:9px;background:var(--bg-elev-2);border-radius:99px;overflow:hidden}
.an-bar-fill{height:100%;background:var(--primary)}
.an-table{width:100%;border-collapse:collapse;font-size:.82rem}
.an-table th,.an-table td{padding:6px 8px;border-bottom:1px solid var(--border);text-align:left}
.an-table th{font-size:.75rem;text-transform:uppercase;color:var(--text-muted)}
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
