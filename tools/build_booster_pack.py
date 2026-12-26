#!/usr/bin/env python3
"""Build lazy-loaded, subject-sharded PharmaTest Booster Pack under data/booster/.

Reads:
  - local_sources/pharmatest_mcqs.json (read-only)
  - index.html (#pyq-data-json, strictly read-only)

Emits:
  - data/booster/manifest.js (window.PYQ_BOOSTER_MANIFEST = ...)
  - data/booster/<shard>.js (window.PYQ_BOOSTER_SHARDS["<shard>"] = [...])

Strictly excludes:
  - Any stem already present in the 29,613-row #pyq-data-json bank
  - Junk prompt PT-000029 & empty explanations
  - Internal conflicting-answer duplicate stems (ALL copies dropped)
  - Internal duplicate stems (first clean copy retained)
  - Image-dependent rows (no images bundled)
  - Malformed rows (missing stem/options/valid A-D key)

NEVER modifies index.html, #pyq-data-json, examiner_index, examiner_playbook, or historical counts.
"""
import collections
import datetime
import hashlib
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPECTED_SHA = "216e4cbc75c822a1cd8301257cd07cc3992dccc91b54e5ac8fcb6ae0bb5c379a"
RX_IMG = re.compile(r"(<img|\[image\]|\bimage\b|\bfigure\b|\bdiagram\b|structure\s+shown|shown\s+below)", re.I)

SHARD_META = [
    ("chem_medicinal", "Medicinal Chemistry", "Chemistry & Analysis", True),
    ("chem_analysis", "Pharmaceutical Analysis", "Chemistry & Analysis", True),
    ("chem_organic", "Organic Chemistry", "Chemistry & Analysis", True),
    ("chem_physical", "Physical Chemistry", "Chemistry & Analysis", True),
    ("chem_inorganic", "Inorganic Chemistry", "Chemistry & Analysis", True),
    ("hap", "Human Anatomy & Physiology", "Core Pharmacy", False),
    ("biochemistry", "Biochemistry & Clinical Pathology", "Core Pharmacy", False),
    ("pharmacognosy", "Pharmacognosy", "Core Pharmacy", False),
    ("booster_sets", "PharmaTest Booster & 50 SETs", "Mixed Practice", False),
    ("pyp_unverified", "PYP Secondary (Unverified)", "Unverified PYPs", False),
]


def norm(s):
    s = re.sub(r"<[^>]+>", " ", str(s or ""))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def route_shard(folder):
    fl = folder.lower()
    if folder.startswith("Previous Year Papers"):
        return "pyp_unverified", "pharmatest_pyq_unverified"
    if "medicinal chemistry" in fl:
        return "chem_medicinal", "practice_set"
    if "pharmaceutical analysis" in fl:
        return "chem_analysis", "practice_set"
    if "inorganic chemistry" in fl:
        return "chem_inorganic", "practice_set"
    if "organic chemistry" in fl:
        return "chem_organic", "practice_set"
    if "physical chemistry" in fl:
        return "chem_physical", "practice_set"
    if "human anatomy" in fl:
        return "hap", "practice_set"
    if "biochemistry" in fl:
        return "biochemistry", "practice_set"
    if "pharmacognosy" in fl:
        return "pharmacognosy", "practice_set"
    return "booster_sets", "practice_set"


def load_bank():
    with open(os.path.join(ROOT, "index.html"), "r", encoding="utf-8") as f:
        html = f.read()
    marker = 'id="pyq-data-json">'
    a = html.index(marker) + len(marker)
    b = html.index("</script>", a)
    raw = html[a:b]
    sha = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    assert sha == EXPECTED_SHA, f"SHA mismatch: {sha}"
    return json.loads(raw), sha


def main():
    pt_path = os.path.join(ROOT, "local_sources", "pharmatest_mcqs.json")
    assert os.path.exists(pt_path), f"Missing {pt_path}"

    bank, sha = load_bank()
    bank_norms = {norm(r.get("question") or "") for r in bank}
    bank_norms.discard("")

    pt_rows = json.load(open(pt_path, encoding="utf-8"))
    letters = ["A", "B", "C", "D"]

    # First pass: detect ALL internal conflicting-answer stems across PT
    stem_ans_texts = collections.defaultdict(set)
    for r in pt_rows:
        nq = norm(r.get("question") or "")
        opts = r.get("options") or []
        ans = str(r.get("answer") or "").strip().upper()
        if len(nq) >= 15 and ans in letters and len(opts) == 4:
            atxt = norm(opts[letters.index(ans)])
            if atxt:
                stem_ans_texts[nq].add(atxt)
    conflict_stems = {nq for nq, aset in stem_ans_texts.items() if len(aset) > 1}

    shards = {sid: [] for sid, _, _, _ in SHARD_META}
    seen_new = set()
    dropped = collections.Counter()
    seq = 1

    for r in pt_rows:
        code = str(r.get("code") or "").strip()
        q = str(r.get("question") or "").strip()
        exp = str(r.get("explanation") or "").strip()
        opts = r.get("options") or []
        ans = str(r.get("answer") or "").strip().upper()
        folder = str(r.get("folder") or "").strip()
        test = str(r.get("test") or "").strip()

        if code == "PT-000029":
            dropped["junk_code"] += 1
            continue
        if not q or len(opts) != 4 or not all(str(o or "").strip() for o in opts) or ans not in letters:
            dropped["bad_row"] += 1
            continue
        if not exp:
            dropped["empty_exp"] += 1
            continue
        nq = norm(q)
        if len(nq) < 15:
            dropped["short_stem"] += 1
            continue
        if nq in bank_norms:
            dropped["in_existing_bank"] += 1
            continue
        if nq in conflict_stems:
            dropped["internal_conflict"] += 1
            continue
        if RX_IMG.search(q + " " + " ".join(str(o) for o in opts)):
            dropped["image_mention"] += 1
            continue
        if nq in seen_new:
            dropped["internal_dup"] += 1
            continue

        seen_new.add(nq)
        sid, rtype = route_shard(folder)
        shards[sid].append({
            "id": f"BP-{seq:05d}",
            "code": code,
            "folder": folder,
            "test": test,
            "q": q,
            "A": str(opts[0]).strip(),
            "B": str(opts[1]).strip(),
            "C": str(opts[2]).strip(),
            "D": str(opts[3]).strip(),
            "answer": ans,
            "explanation": exp,
            "record_type": rtype,
        })
        seq += 1

    out_dir = os.path.join(ROOT, "data", "booster")
    os.makedirs(out_dir, exist_ok=True)
    # Remove any stale shard files
    for fn in os.listdir(out_dir):
        if fn.endswith(".js"):
            os.remove(os.path.join(out_dir, fn))

    manifest_shards = []
    total_count = 0
    total_bytes = 0
    for sid, label, group, is_chem in SHARD_META:
        rows = shards[sid]
        if not rows:
            continue
        fn = f"{sid}.js"
        payload = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
        content = (
            "window.PYQ_BOOSTER_SHARDS = window.PYQ_BOOSTER_SHARDS || {};\n"
            f'window.PYQ_BOOSTER_SHARDS["{sid}"] = {payload};\n'
        )
        fpath = os.path.join(out_dir, fn)
        with open(fpath, "w", encoding="utf-8") as f:
            f.write(content)
        sz = len(content.encode("utf-8"))
        total_bytes += sz
        total_count += len(rows)
        rtype = "pharmatest_pyq_unverified" if sid == "pyp_unverified" else "practice_set"
        manifest_shards.append({
            "id": sid,
            "file": f"data/booster/{fn}",
            "label": label,
            "group": group,
            "highlight_chem": is_chem,
            "record_type": rtype,
            "count": len(rows),
            "bytes": sz,
        })

    manifest = {
        "schema": "pyq-booster-manifest-v1",
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_sha256": sha,
        "total_questions": total_count,
        "total_bytes": total_bytes,
        "chemistry_analysis_total": sum(s["count"] for s in manifest_shards if s["highlight_chem"]),
        "historical_pollution": 0,
        "dropped": dict(dropped),
        "shards": manifest_shards,
    }
    m_path = os.path.join(out_dir, "manifest.js")
    with open(m_path, "w", encoding="utf-8") as f:
        f.write("window.PYQ_BOOSTER_MANIFEST = " + json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + ";\n")

    print("wrote manifest:", m_path)
    print(f"total_questions={total_count} | chem_total={manifest['chemistry_analysis_total']} | total_MB={total_bytes/1024/1024:.2f}")
    print("dropped:", dict(dropped))
    for s in manifest_shards:
        print(f"  {s['id']:16s} {s['count']:5d} Qs  {s['bytes']/1024:6.1f} KB  [{s['record_type']}]")


if __name__ == "__main__":
    main()
