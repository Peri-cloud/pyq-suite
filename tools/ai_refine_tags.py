#!/usr/bin/env python3
"""Second-pass tagging with a FREE-tier LLM (default: Google Gemini API free tier).
Only low/medium-confidence questions are sent. Output goes to syllabus/ai_tags.json (id -> topic id),
which tools/tag_syllabus.py then uses as an override. Nothing is written to index.html directly.
  GEMINI_API_KEY=... python3 tools/ai_refine_tags.py --limit 300
  python3 tools/ai_refine_tags.py --dry-run          # no network, prints one prompt
Model name and free-tier limits change; set GEMINI_MODEL and check the provider's current limits.
Any OpenAI-compatible free endpoint (e.g. Groq) can be used with --provider openai + BASE_URL/API_KEY/MODEL."""
import os, sys, json, time, argparse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tag_syllabus as T

OUT = os.path.join(T.ROOT, 'syllabus', 'ai_tags.json')

def prompt(batch, topics):
    tl = '\n'.join(f'{t[0]} | {t[1]} | {t[2]}' for t in topics if not t[0].endswith('-00'))
    qs = '\n'.join(f'[{q["id"]}] {(q.get("question") or "")[:300]} | A:{q.get("A","")[:60]} B:{q.get("B","")[:60]} C:{q.get("C","")[:60]} D:{q.get("D","")[:60]}' for q in batch)
    return ("You classify pharmacist exam MCQs into syllabus topics. Choose exactly one topic id per question from the list. "
            "If none fits, answer \"NONE\". Reply with JSON only: {\"<question id>\": \"<topic id>\", ...}.\n\nTOPICS (id | subject | topic):\n"
            + tl + "\n\nQUESTIONS:\n" + qs)

def call_gemini(text):
    key = os.environ['GEMINI_API_KEY']; model = os.environ.get('GEMINI_MODEL', 'gemini-2.0-flash')
    url = f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}'
    body = json.dumps({'contents': [{'parts': [{'text': text}]}], 'generationConfig': {'temperature': 0, 'responseMimeType': 'application/json'}}).encode()
    r = urllib.request.urlopen(urllib.request.Request(url, body, {'Content-Type': 'application/json'}), timeout=120)
    return json.loads(r.read())['candidates'][0]['content']['parts'][0]['text']

def call_openai_compat(text):
    req = urllib.request.Request(os.environ['BASE_URL'].rstrip('/') + '/chat/completions',
        json.dumps({'model': os.environ['MODEL'], 'temperature': 0, 'messages': [{'role': 'user', 'content': text}]}).encode(),
        {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + os.environ['API_KEY']})
    return json.loads(urllib.request.urlopen(req, timeout=120).read())['choices'][0]['message']['content']

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--limit', type=int, default=200); ap.add_argument('--batch', type=int, default=20)
    ap.add_argument('--provider', default='gemini'); ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--sleep', type=float, default=6.0, help='seconds between calls, to stay inside free-tier rate limits')
    a = ap.parse_args()
    data = T.load_bank(); valid = {t[0] for t in T.TOPICS}
    done = {int(k): v for k, v in json.load(open(OUT)).items()} if os.path.exists(OUT) else {}
    todo = [q for q in data if q['id'] not in done and T.tag(q)[3] in ('low', 'medium') and (q.get('question') or '').strip()]
    todo = todo[:a.limit]
    print(len(todo), 'questions to refine')
    call = call_gemini if a.provider == 'gemini' else call_openai_compat
    for i in range(0, len(todo), a.batch):
        b = todo[i:i + a.batch]; p = prompt(b, T.TOPICS)
        if a.dry_run: print(p[:2500]); return
        try:
            txt = call(p).strip().strip('`').removeprefix('json').strip()
            res = json.loads(txt)
        except Exception as e:
            print('batch failed, skipping:', e); time.sleep(a.sleep); continue
        for k, v in res.items():
            try: qid = int(k)
            except ValueError: continue
            if v in valid and qid in {q['id'] for q in b}: done[qid] = v   # validated against known ids only
        json.dump(done, open(OUT, 'w'), indent=0)
        time.sleep(a.sleep)
    print('total AI tags:', len(done))

if __name__ == '__main__': main()
