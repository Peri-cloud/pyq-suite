import re, json, sys, collections, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import syllabus_rules as S

BANK2SYL = {
 "Pharmaceutics":["Pharmaceutics"],
 "Pharmaceutical Chemistry":["Pharmaceutical Chemistry"],
 "Pharmacognosy":["Pharmacognosy"],
 "Human Anatomy & Physiology":["Human Anatomy & Physiology"],
 "Biochemistry & Clinical Pathology":["Biochemistry & Clinical Pathology"],
 "Pharmacology":["Pharmacology"],
 "Pharmaceutical Jurisprudence":["Pharmacy Law & Ethics"],
 "Hospital & Community Pharmacy":["Community Pharmacy & Management","Hospital & Clinical Pharmacy","Pharmacotherapeutics"],
 "Microbiology & Communicable Diseases":["Social Pharmacy","Pharmacotherapeutics"],
 "GPAT/GATE (Pharmaceutical Sciences)":list(S.TNMRB_PHARMA.keys()),
 "General Science / GK / Aptitude":list(S.SCREENING.keys()),
}
CODES={"Pharmaceutics":"PHM","Pharmaceutical Chemistry":"CHM","Pharmacognosy":"PGN","Human Anatomy & Physiology":"APH","Social Pharmacy":"SOC","Pharmacology":"PHL","Community Pharmacy & Management":"COM","Biochemistry & Clinical Pathology":"BIO","Pharmacotherapeutics":"THR","Hospital & Clinical Pharmacy":"HOS","Pharmacy Law & Ethics":"LAW",
"Pharmaceutical Engineering, Industrial Pharmacy & QA":"ENG","Instrumental & analytical methods":"INS","Biopharmaceutics & Pharmacokinetics":"BPK","Biostatistics & research methodology":"STA","Pharmacovigilance, regulatory science & marketing":"REG","Cosmetics, herbal technology & nutraceuticals":"COS","Computer applications in pharmacy":"CMP","Biotechnology & microbiology":"BTM",
"Screening A: General English":"ENG-S","Screening A: Reasoning & Aptitude":"RSN","Screening A: GK, Polity & Current Affairs":"GKP","Screening B: General Science (secondary level)":"GSC"}
CODES["Screening A: General English"]="ENL"
ALL = {}
ALL.update(S.TNMRB_PHARMA); ALL.update(S.NIT_EXTRA); ALL.update(S.SCREENING)
# stable ids
TOPICS=[]  # (tid, subject, name, compiled)
for sub,tl in ALL.items():
    code=CODES[sub]
    for i,(n,rx) in enumerate(tl,1):
        TOPICS.append((f"{code}-{i:02d}",sub,n,re.compile(rx,re.I)))
    TOPICS.append((f"{code}-00",sub,"General / other (not matched to a specific topic)",re.compile(r'(?!x)x')))
BYSUB=collections.defaultdict(list)
for t in TOPICS: BYSUB[t[1]].append(t)

def strip(s): return (s or '').replace('\n',' ')
def score(q,tp):
    qt=strip(q.get('question')); opts=' '.join(strip(q.get(k)) for k in 'ABCD'); ex=strip(q.get('explanation'))[:600]
    tn=q.get('test') or ''
    tnw = 0 if re.search(r'\d{4}|gpat|gate|aiims|pharmacist|rough|batch|shift', tn, re.I) else 4
    return tnw*len(tp[3].findall(tn)) + 3*len(tp[3].findall(qt)) + 1.5*len(tp[3].findall(opts)) + 1*len(tp[3].findall(ex))

PHARMA_SUBS=list(S.TNMRB_PHARMA.keys())+list(S.NIT_EXTRA.keys())
SCREEN_SUBS=list(S.SCREENING.keys())
PRIOR=2.0   # bonus for topics inside the bank's own subject label (labels are mostly but not always right)
MIN_SPECIFIC=3.0

SCR00=("SCR-00","Screening A/B","General / other (not matched to a specific topic)")
TOPICS.append((SCR00[0],SCR00[1],SCR00[2],re.compile(r'(?!x)x')))
BYSUB[SCR00[1]].append(TOPICS[-1])

def tag(q):
    """returns (topic_id, score, extra_ids, confidence, mismatch_subject_or_None)"""
    bank=q.get('subject')
    home=set(BANK2SYL.get(bank,[]))
    general = bank=='General Science / GK / Aptitude'
    scan = SCREEN_SUBS+PHARMA_SUBS if general else PHARMA_SUBS
    hb=None;hs=0;ob=None;os_=0;second=0
    for sub in scan:
        for tp in BYSUB[sub]:
            sc=score(q,tp)
            if sc<=0: continue
            if general and sub in PHARMA_SUBS: sc-=1.0   # pharmacy topic must clearly win inside the GK bucket
            if sub in home or (general and sub in SCREEN_SUBS):
                if sc>hs: hs=sc;hb=tp
            if sc>os_: second=os_;os_=sc;ob=tp
            elif sc>second: second=sc
    best,bs=hb,hs
    mismatch=None
    if ob is not None and ob is not hb and os_>=hs+3 and os_>=MIN_SPECIFIC+1:
        best,bs=ob,os_; mismatch=ob[1]
    if best is None or bs<MIN_SPECIFIC:
        cands=BANK2SYL.get(bank,[])
        if general or not cands: best=TOPICS[-1]
        else: best=[x for x in BYSUB[cands[0]] if x[0].endswith('-00')][0]
        conf='low'; bs=bs if best else 0
    else:
        conf='high' if bs>=6 and bs-max(second,0)>=2 else 'medium'
    extra=[]
    if not general:
        for sub in S.NIT_EXTRA:
            for tp in BYSUB[sub]:
                if tp is not best and score(q,tp)>=4: extra.append(tp[0])
    return (best[0], round(bs,1), extra[:3], conf, mismatch)


# ---------------------------------------------------------------- CLI
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def load_bank(path=None):
    path=path or os.path.join(ROOT,'index.html')
    h=open(path,encoding='utf-8').read()
    a=h.index('id="pyq-data-json">')+len('id="pyq-data-json">'); b=h.index('</script>',a)
    return json.loads(h[a:b])

def norm(s): return re.sub(r'[^a-z0-9]+',' ',(s or '').lower()).strip()

def main():
    data=load_bank()
    ai_path=os.path.join(ROOT,'syllabus','ai_tags.json')       # optional AI / human overrides: {id: topic_id}
    ai={int(k):v for k,v in json.load(open(ai_path)).items()} if os.path.exists(ai_path) else {}
    valid={t[0] for t in TOPICS}
    tags={}; rows=[]
    for q in data:
        tid,sc,extra,conf,mm=tag(q)
        if q['id'] in ai and ai[q['id']] in valid: tid,conf=ai[q['id']],'a'
        tags[q['id']]=tid+':'+conf[0]
        rows.append((q,tid,conf,mm,extra))
    topics=[[t[0],t[1],t[2]] for t in TOPICS]
    out={'v':1,'topics':topics,'tags':tags}
    json.dump(out,open(os.path.join(ROOT,'syllabus','syllabus-tags.json'),'w'),separators=(',',':'))
    names={t[0]:(t[1],t[2]) for t in TOPICS}
    # ---- analysis
    N=len(rows)
    conf=collections.Counter(r[2] for r in rows)
    bytopic=collections.Counter(r[1] for r in rows)
    recent=collections.Counter(r[1] for r in rows if (r[0].get('year') or 0)>=2022)
    rep=collections.defaultdict(set)
    for q,*_ in rows:
        k=norm(q['question'])
        if len(k)>25: rep[k].add(q['exam_folder']+'|'+q['test'])
    repeated_keys={k for k,v in rep.items() if len(v)>=2}
    repeat_by_topic=collections.Counter(r[1] for r in rows if norm(r[0]['question']) in repeated_keys)
    tn=[r for r in rows if r[0]['test'].startswith('TNMRB')]
    tn_by_sub=collections.Counter(names[r[1]][0] for r in tn)
    mism=sum(1 for r in rows if r[3])
    L=[]
    L.append('# Syllabus tagging & PYQ analysis\n')
    L.append(f'Generated by `tools/tag_syllabus.py` over **{N:,}** questions. Tags are an automatic first pass (keyword rules, optionally overridden by `syllabus/ai_tags.json`). Treat counts as indicative, not exact.\n')
    L.append('## Tag confidence\n| Level | Meaning | Questions |\n|---|---|---:|')
    for k,m in (('high','strong keyword match, clear winner'),('medium','keyword match, close competitor'),('low','no specific topic matched; subject-level only (needs AI/human pass)'),('a','set by AI/human override')):
        L.append(f'| {k} | {m} | {conf.get(k,0):,} |')
    L.append(f'\nBank-label vs content disagreements (question looks like a different subject than its label): **{mism:,}**\n')
    L.append('## Questions per syllabus subject\n| Subject | Questions | Since 2022 | Appear in 2+ papers |\n|---|---:|---:|---:|')
    sub_tot=collections.Counter();sub_rec=collections.Counter();sub_rep=collections.Counter()
    for tid,n in bytopic.items(): sub_tot[names[tid][0]]+=n
    for tid,n in recent.items(): sub_rec[names[tid][0]]+=n
    for tid,n in repeat_by_topic.items(): sub_rep[names[tid][0]]+=n
    for s,n in sub_tot.most_common(): L.append(f'| {s} | {n:,} | {sub_rec[s]:,} | {sub_rep[s]:,} |')
    L.append('\n## Most-repeated topics (questions that recur across different papers)\nTopics where a question has appeared in two or more papers, a signal for what examiners reuse.\n\n| Topic | Subject | Recurring Qs | Total Qs |\n|---|---|---:|---:|')
    for tid,n in repeat_by_topic.most_common(25):
        if tid.endswith('-00'): continue
        L.append(f'| {names[tid][1]} | {names[tid][0]} | {n} | {bytopic[tid]} |')
    L.append('\n## TNMRB 2023 papers (4 batches in the bank), questions by tagged subject\n| Subject | Questions |\n|---|---:|')
    for s,n in tn_by_sub.most_common(): L.append(f'| {s} | {n} |')
    L.append('\n## Coverage gaps: syllabus topics with fewest tagged questions\n| Topic | Subject | Questions |\n|---|---|---:|')
    allt=[(bytopic.get(t[0],0),t) for t in TOPICS if not t[0].endswith('-00') and not t[1].startswith('Screening')]
    for n,t in sorted(allt,key=lambda x:x[0])[:20]: L.append(f'| {t[2]} | {t[1]} | {n} |')
    L.append('\n## Not covered by the bank at all\n- Tamil Eligibility Test (50 marks): no Tamil-language questions are tagged; add a Tamil question pack to practise it.\n- NIT practical skill test (15 areas) and descriptive 2/5/10-mark answers: the bank is MCQ-only.\n')
    open(os.path.join(ROOT,'syllabus','ANALYSIS.md'),'w',encoding='utf-8').write('\n'.join(L))
    print('tagged',N,dict(conf),'-> syllabus/syllabus-tags.json, syllabus/ANALYSIS.md')

if __name__=='__main__': main()
