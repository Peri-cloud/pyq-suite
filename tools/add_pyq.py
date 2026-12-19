#!/usr/bin/env python3
"""Add questions to pyq-suite-site's index.html.
Usage:
  python tools/add_pyq.py new.json [--dry-run] [--no-dedupe]
Input: JSON list of objects with:
  exam_folder, test, question, a, b, c, d, answer (A-D or 1-4), explanation (optional),
  subject (optional, one of the app's existing subjects), year (optional, 4-digit)
  JSON may give "options": [4 strings] instead of a,b,c,d.
Rows are appended only; existing ids and rows are never changed.
"""
import sys, os, re, json, csv, hashlib

def norm(s): return re.sub(r'[\W_]+', '', (s or '').lower())
def qkey(q, opts): return norm(q) + '|' + '|'.join(sorted(norm(x) for x in opts))

def read_rows(path):
    if path.lower().endswith('.csv'): return list(csv.DictReader(open(path, encoding='utf-8-sig')))
    return json.load(open(path, encoding='utf-8'))

def clean(r, i, errs, known_subjects):
    r = {str(k).strip().lower(): v for k, v in r.items()}
    g = lambda *ks: next((str(r[k]).strip() for k in ks if r.get(k) is not None and str(r[k]).strip() != ''), '')
    exam_folder, test, q = g('exam_folder', 'exam'), g('test'), g('question')
    opts = r['options'] if isinstance(r.get('options'), list) else [g('a', 'option_a'), g('b', 'option_b'), g('c', 'option_c'), g('d', 'option_d')]
    opts = [str(x).strip() for x in opts]
    ans = g('answer').upper()
    subject = g('subject')
    year = g('year')
    bad = None
    if not exam_folder: bad = 'exam_folder missing'
    elif not test: bad = 'test missing'
    elif not q: bad = 'question empty'
    elif len(opts) != 4 or not all(opts): bad = 'need exactly 4 non-empty options (figure/image questions are not supported by this tool)'
    elif ans not in ('A', 'B', 'C', 'D', '1', '2', '3', '4'): bad = 'answer must be A-D or 1-4'
    elif subject and known_subjects and subject not in known_subjects: bad = 'unknown subject "%s" (use one of %s, or leave blank)' % (subject, sorted(known_subjects))
    elif year and not re.fullmatch(r'\d{4}', year): bad = 'year must be 4 digits if given'
    if bad: errs.append('row %d: %s' % (i, bad)); return None
    a = ans if ans in 'ABCD' else 'ABCD'[int(ans) - 1]
    return dict(exam_folder=exam_folder, test=test, q=q, o=opts, ans=a, sol=g('explanation', 'solution'),
                subject=subject or None, year=int(year) if year else None)

def main(argv):
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    args = [a for a in argv if not a.startswith('--')]
    if not args: print(__doc__); return 2
    dry, dd = '--dry-run' in argv, '--no-dedupe' not in argv

    p = os.path.join(root, 'index.html')
    t = open(p, encoding='utf-8').read()
    da = t.index('id="pyq-data-json">') + len('id="pyq-data-json">'); db = t.index('</script>', da)
    ma = t.index('id="pyq-meta-json">') + len('id="pyq-meta-json">'); mb = t.index('</script>', ma)
    data = json.loads(t[da:db]); meta = json.loads(t[ma:mb])
    assert json.dumps(data, ensure_ascii=False, separators=(',', ':')) == t[da:db], 'data block formatting mismatch - aborting to avoid corrupting the file'
    assert json.dumps(meta, ensure_ascii=False, separators=(',', ':')) == t[ma:mb], 'meta block formatting mismatch - aborting'

    errs = []
    rows = [clean(r, i + 2, errs, set(meta.get('subjects', []))) for i, r in enumerate(read_rows(args[0]))]
    if errs:
        print('\n'.join(errs[:30])); print(len(errs), 'invalid rows. Nothing was changed.'); return 1

    seen = set()
    if dd:
        for r in data: seen.add(qkey(r['question'], [r['A'], r['B'], r['C'], r['D']]))

    next_id = max(r['id'] for r in data) + 1
    by_test_no = {}
    for r in data: by_test_no[(r['exam_folder'], r['test'])] = max(by_test_no.get((r['exam_folder'], r['test']), 0), r['no'])

    added, dup = 0, 0
    for r in rows:
        k = qkey(r['q'], r['o'])
        if dd and k in seen: dup += 1; continue
        seen.add(k)
        key = (r['exam_folder'], r['test'])
        no = by_test_no.get(key, 0) + 1; by_test_no[key] = no
        test_id = 'pt' + hashlib.sha1((r['exam_folder'] + '|' + r['test']).encode('utf-8')).hexdigest()[:10]
        data.append({
            'id': next_id, 'exam_folder': r['exam_folder'], 'test': r['test'], 'test_id': test_id, 'no': no,
            'question': r['q'], 'A': r['o'][0], 'B': r['o'][1], 'C': r['o'][2], 'D': r['o'][3],
            'answer': r['ans'], 'original_answer': r['ans'], 'explanation': r['sol'],
            'images_b64': [], 'images_cdn': [], 'subject': r['subject'],
            'flags': [], 'audit_note': '', 'images_cdn_q': [], 'opt_image_cdn': {},
            'year': r['year'],
        })
        next_id += 1; added += 1

    print('new questions: %d | duplicates skipped: %d' % (added, dup))
    if dry or not added: print('(nothing written)'); return 0

    meta['count'] = len(data)
    meta['exam_folders'] = sorted(set(meta['exam_folders']) | {r['exam_folder'] for r in data})
    meta['tests'] = sorted(set(meta['tests']) | {r['test'] for r in data})
    if 'years' in meta:
        import collections
        yc = collections.Counter(r['year'] for r in data if r.get('year') is not None)
        meta['years'] = [{'year': y, 'count': c} for y, c in sorted(yc.items(), key=lambda x: -x[0])]
        meta['unknown_year_count'] = len(data) - sum(yc.values())

    new_t = t[:da] + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + t[db:ma] + json.dumps(meta, ensure_ascii=False, separators=(',', ':')) + t[mb:]
    open(p, 'w', encoding='utf-8').write(new_t)
    print('written. total questions now:', len(data))
    return 0

if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
