#!/usr/bin/env python3
"""Read-only examiner intelligence & transformation analyzer.

Reads:
  - index.html (#pyq-data-json, read-only)
  - data/provenance.json
  - data/audit_ledger.json
  - syllabus/syllabus-tags.json

Emits:
  - data/examiner_index.json
  - data/examiner_index.js (window.PYQ_EXAMINER_INDEX = ... for file://)

Never modifies index.html or #pyq-data-json.
Strictly excludes PHARMATEST.IN PRACTICE SETS (practice_set) and
flagged/conflicting answer keys from option-position statistics.
"""
import collections
import datetime
import hashlib
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

REVIEW_FLAGS = {"KEY_MISMATCH", "MISSING_DATA", "ANSWER_KEY_NOT_IN_OPTIONS", "WRONG_EXPLANATION"}

FORMATS = [
    ("direct_factual_recall", "Direct factual recall"),
    ("negative_stem", "Negative stem (NOT / EXCEPT / INCORRECT)"),
    ("clinical_vignette", "Clinical / patient-context vignette"),
    ("calculation_quantitative", "Calculation / quantitative"),
    ("assertion_reasoning", "Assertion–Reasoning"),
    ("statement_combination", "Statement combination (I/II, P/Q/R/S)"),
    ("match_the_following", "Match the following"),
    ("law_schedule_regulatory", "Law, schedule & regulatory"),
    ("drug_class_classification", "Drug class / classification"),
    ("mechanism_principle", "Mechanism of action / principle"),
    ("adverse_effect_contraindication", "Adverse effect / contraindication / antidote"),
    ("image_structure_diagram", "Image / structure / diagram"),
    ("pharmacognosy_source_constituent", "Pharmacognosy source / family / constituent"),
    ("formulation_excipient_storage", "Formulation, excipient, test & storage"),
    ("drug_interaction_incompatibility", "Drug interaction / incompatibility"),
    ("definition_terminology", "Definition / terminology"),
    ("sequence_order_ranking", "Sequence / order / ranking"),
    ("multi_option_combo", "Multi-option combo (both / all / none)"),
]
FMT_IDX = {k: i for i, (k, _) in enumerate(FORMATS)}

RX = {
    "negative_stem": re.compile(r"\b(NOT|EXCEPT|INCORRECT|FALSE|WRONG|LEAST LIKELY|UNTRUE|NON[- ])\b"),
    "clinical_vignette": re.compile(r"\b(\d{1,2}\s*[- ]?year[- ]?old|patient\s+(?:with|presents|presenting|is|having|receiving|taking)|pregnant|pregnancy|lactat\w+|renal failure|hepatic impairment|pediatric|child\s+with|neonat\w+|elderly\s+man|elderly\s+woman|trauma\s+patient)\b", re.I),
    "calculation_quantitative": re.compile(r"(\bcalculate\b|\bhow much\b|\bhow many\b|\bestimate\b|\bpercentage of\b|mg/kg|half[- ]life|\byoung.?s rule\b|\bclark.?s rule\b|\bdilling.?s\b|\bb\s*s\s*a\b|isotonic|molarity|normality|proof spirit|%\s*w/v|%\s*v/v|\bclearance\b|\bph\s+of\b|\bdilution\b)", re.I),
    "assertion_reasoning": re.compile(r"(assertion[\s\[:\-].*reason[\s\[:\-]|both\s*\[?(?:a|as)\]?\s*and\s*\[?r\]?\s*are)", re.I | re.S),
    "statement_combination": re.compile(r"(statement\s*(?:i|1)\b.*statement\s*(?:ii|2)\b|consider the following statements|read the following statements|\[P\].*\[Q\])", re.I | re.S),
    "match_the_following": re.compile(r"(match\s+(?:the\s+)?(?:following|list|column|group)|list\s*[- ]?i\b.*list\s*[- ]?ii\b|p[- ]?\d\s*,\s*q[- ]?\d)", re.I | re.S),
    "law_schedule_regulatory": re.compile(r"\b(schedule\s+[a-z0-9]{1,3}|drugs?\s+and\s+cosmetics\s+act|pharmacy\s+act|ndps\s+act|medicinal\s+and\s+toilet|magic\s+remedies|pci\b|dt\s*a\s*b|cdsco|form\s+\d{1,2}[a-z]?|drug\s+inspector|narcotic|licensing\s+authority|patent\s+act)\b", re.I),
    "drug_class_classification": re.compile(r"\b(belongs?\s+to|classified\s+as|class\s+of\s+drug|example\s+of\s+(?:a|an)|derivative\s+of|category\s+of|beta[- ]blocker|ace\s+inhibitor|aminoglycoside|macrolide|fluoroquinolone|benzodiazepine|barbiturate|nsaid|diuretic|sulfonylurea|statin|proton\s+pump)\b", re.I),
    "mechanism_principle": re.compile(r"\b(mechanism\s+of\s+action|acts?\s+by|inhibits?|binds?\s+to|blocks?\s+|agonist|antagonist|principle\s+of|receptor|enzyme\s+inhibit\w+|pathway|mode\s+of\s+action)\b", re.I),
    "adverse_effect_contraindication": re.compile(r"\b(side\s+effects?|adverse\s+(?:effects?|reactions?|drug)|toxicity|contraindicat\w+|used\s+with\s+caution|antidote|poisoning|overdose|teratogen\w*|syndrome\b|anaphylax\w+|hepatotox\w+|nephrotox\w+|ototox\w+)\b", re.I),
    "pharmacognosy_source_constituent": re.compile(r"\b(biological\s+source|synonym|family\s+of|alkaloid|glycoside|volatile\s+oil|tannin|resin|gum\b|latex|saponin|crude\s+drug|plant\s+part|constituent\s+of|adulterant|rhizome|bark\b|leaves\s+of|seeds?\s+of|flower\s+buds?|dried\s+)\b", re.I),
    "formulation_excipient_storage": re.compile(r"\b(binder|disintegrant|lubricant|glidant|preservative|emulsifier|surfactant|plasticizer|coating|storage\s+temp|stored\s+in|tablet\s+defect|capping|lamination|friability|disintegration\s+test|dissolution|autoclave|hot\s+air\s+oven|sterilization|suppository|ointment|emulsion|suspension|syrup|elixir|capsule|parenteral|hlb\b|pyrogen)\b", re.I),
    "drug_interaction_incompatibility": re.compile(r"\b(drug[- ]drug\s+interaction|interaction\s+between|incompatib\w+|synergis\w+|antagonis\w+|should\s+not\s+be\s+given\s+with|co[- ]?administer\w*|avoid\s+with|potentiates?)\b", re.I),
    "definition_terminology": re.compile(r"\b(means\b|refers?\s+to|defined\s+as|is\s+also\s+known\s+as|is\s+called\b|study\s+of|branch\s+of|term\s+used\s+for|stands?\s+for)\b", re.I),
    "sequence_order_ranking": re.compile(r"\b(correct\s+(?:order|sequence)|ascending\s+order|descending\s+order|increasing\s+order|decreasing\s+order|arrange\s+the\s+following|highest\s+to\s+lowest|lowest\s+to\s+highest|step[- ]by[- ]step)\b", re.I),
    "multi_option_combo": re.compile(r"\b(both\s+(?:and\s+)?[a-d]\s*(?:and|&)\s*[a-d]|both\s+(?:i|1)\s*and\s*(?:ii|2)|all\s+of\s+the\s+above|all\s+the\s+above|none\s+of\s+the\s+above|neither\s+(?:i|1)\s*nor\s*(?:ii|2))\b", re.I),
}

ANTI_FOLKLORE_WARNING = (
    "Historical letter distribution (A/B/C/D) is descriptive only and reflects "
    "unverified secondary scrapes (option_order_verified: false). "
    "Never use letter frequency to guess an answer."
)


def norm_alnum(s):
    return re.sub(r"[\W_]+", "", (s or "").lower())


def load_bank(index_path):
    with open(index_path, "r", encoding="utf-8") as f:
        html = f.read()
    marker = 'id="pyq-data-json">'
    a = html.index(marker) + len(marker)
    b = html.index("</script>", a)
    raw = html[a:b]
    sha = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return json.loads(raw), sha


def classify_formats(r):
    q = r.get("question") or ""
    opts = " ".join((r.get(k) or "") for k in "ABCD")
    full = q + " " + opts
    mask = 0
    hits = 0

    for key, rx in RX.items():
        if key == "multi_option_combo":
            if rx.search(opts):
                mask |= (1 << FMT_IDX[key])
                hits += 1
        elif key in ("assertion_reasoning", "statement_combination", "match_the_following"):
            if rx.search(full):
                mask |= (1 << FMT_IDX[key])
                hits += 1
        else:
            if rx.search(q):
                mask |= (1 << FMT_IDX[key])
                hits += 1

    # Image / structure / diagram
    if r.get("images_cdn_q") or r.get("opt_image_cdn") or re.search(r"\b(diagram|figure|shown\s+below|structure\s+shown|following\s+structure)\b", q, re.I):
        mask |= (1 << FMT_IDX["image_structure_diagram"])
        hits += 1

    # Fallback: direct factual recall if nothing structural matched (or short clean recall)
    structural_bits = (
        (1 << FMT_IDX["assertion_reasoning"])
        | (1 << FMT_IDX["statement_combination"])
        | (1 << FMT_IDX["match_the_following"])
        | (1 << FMT_IDX["clinical_vignette"])
        | (1 << FMT_IDX["calculation_quantitative"])
        | (1 << FMT_IDX["negative_stem"])
    )
    if (mask & structural_bits) == 0 and hits <= 1 and len(q.strip()) > 0 and len(q.strip()) < 160:
        mask |= (1 << FMT_IDX["direct_factual_recall"])
        conf = 1 if hits == 0 else 2  # 0=low, 1=medium, 2=high
    else:
        if hits >= 2 or (mask & (1 << FMT_IDX["assertion_reasoning"])) or (mask & (1 << FMT_IDX["match_the_following"])):
            conf = 2
        elif hits == 1:
            conf = 1
        else:
            mask |= (1 << FMT_IDX["direct_factual_recall"])
            conf = 0

    return mask, conf


def detect_transformations(rows):
    tags = set()
    opts_orders = {tuple(norm_alnum(r.get(k) or "") for k in "ABCD") for r in rows}
    opts_sets = {tuple(sorted(norm_alnum(r.get(k) or "") for k in "ABCD")) for r in rows}
    if len(opts_orders) == 1 and len(opts_sets) == 1:
        tags.add("exact_reuse")
    elif len(opts_sets) == 1 and len(opts_orders) > 1:
        tags.add("option_swap")
    else:
        tags.add("drug_class_substitution")

    negs = [bool(RX["negative_stem"].search(r.get("question") or "")) for r in rows]
    if any(negs) and not all(negs):
        tags.add("negation_swap")

    nums = {tuple(re.findall(r"\d+(?:\.\d+)?", (r.get("question") or "") + " " + " ".join(r.get(k) or "" for k in "ABCD"))) for r in rows}
    if len(nums) > 1:
        tags.add("unit_value_change")

    lens = [len((r.get("question") or "").strip()) for r in rows]
    vigs = [bool(RX["clinical_vignette"].search(r.get("question") or "")) for r in rows]
    if (any(vigs) and not all(vigs)) or (max(lens) - min(lens) >= 60):
        tags.add("recall_to_vignette")

    ans_texts = {norm_alnum(r.get(r.get("answer", ""), "") or "") for r in rows if r.get("answer") in ("A", "B", "C", "D")}
    if len(ans_texts) > 1:
        tags.add("key_conflict")

    return sorted(tags)


def main():
    data, sha = load_bank(os.path.join(ROOT, "index.html"))
    prov = json.load(open(os.path.join(ROOT, "data", "provenance.json"), encoding="utf-8"))
    ledger = json.load(open(os.path.join(ROOT, "data", "audit_ledger.json"), encoding="utf-8"))
    stags = json.load(open(os.path.join(ROOT, "syllabus", "syllabus-tags.json"), encoding="utf-8"))

    practice_folders = {f["exam_folder"] for f in prov["folders"] if f["record_type"] == "practice_set"}
    prov_by_pair = {(t["exam_folder"], t["test"]): t for t in prov["tests"]}
    topic_subj = {t[0]: t[1] for t in stags["topics"]}
    tag_map = stags["tags"]

    conflict_ids = set()
    for c in ledger.get("cohorts", {}).get("conflicting_duplicate_clusters", []):
        for rec in c.get("records", []):
            conflict_ids.add(rec["id"])

    # Partition
    hist = []
    excluded_practice_sets = 0
    for r in data:
        if r["exam_folder"] in practice_folders:
            excluded_practice_sets += 1
        else:
            hist.append(r)

    # Compact lookup tables
    folders = sorted({r["exam_folder"] for r in hist})
    tests = sorted({r["test"] for r in hist})
    shifts = sorted({(prov_by_pair[(r["exam_folder"], r["test"])].get("shift") or "") for r in hist})
    batches = sorted({(prov_by_pair[(r["exam_folder"], r["test"])].get("batch") or "") for r in hist})
    subjects = sorted({topic_subj.get((tag_map.get(str(r["id"])) or "").split(":")[0], "Untagged") for r in hist})

    fi = {v: i for i, v in enumerate(folders)}
    ti = {v: i for i, v in enumerate(tests)}
    shi = {v: i for i, v in enumerate(shifts)}
    bi = {v: i for i, v in enumerate(batches)}
    si = {v: i for i, v in enumerate(subjects)}
    ai = {"A": 0, "B": 1, "C": 2, "D": 3}

    rows_compact = []
    fmt_counts = collections.Counter()
    opt_counts = collections.Counter()
    excluded_flagged_keys = 0
    ar_conventions = collections.Counter()
    stmt_conventions = collections.Counter()

    for r in hist:
        qid = r["id"]
        ef = r["exam_folder"]
        tn = r["test"]
        pmeta = prov_by_pair[(ef, tn)]
        shift = pmeta.get("shift") or ""
        batch = pmeta.get("batch") or ""
        tid = (tag_map.get(str(qid)) or "").split(":")[0]
        sub = topic_subj.get(tid, "Untagged")
        ans = r.get("answer")
        flags = set(r.get("flags") or [])

        is_excl_key = (
            ans not in ai
            or not (r.get(ans) or "").strip()
            or bool(flags & REVIEW_FLAGS)
            or qid in conflict_ids
        )
        if is_excl_key:
            excluded_flagged_keys += 1
        else:
            opt_counts[ans] += 1

        mask, conf = classify_formats(r)
        for idx, (fkey, _) in enumerate(FORMATS):
            if mask & (1 << idx):
                fmt_counts[fkey] += 1

        # Preserve exact exam conventions for AR and Statement items
        if mask & (1 << FMT_IDX["assertion_reasoning"]):
            sig = " | ".join(f"{k}:{(r.get(k) or '')[:42].strip()}" for k in "ABCD")
            ar_conventions[(ef, sig)] += 1
        if mask & (1 << FMT_IDX["statement_combination"]):
            sig = " | ".join(f"{k}:{(r.get(k) or '')[:32].strip()}" for k in "ABCD")
            stmt_conventions[(ef, sig)] += 1

        rows_compact.append([
            qid,
            fi[ef],
            ti[tn],
            r.get("year") or 0,
            shi[shift],
            bi[batch],
            si[sub],
            ai.get(ans, -1),
            1 if is_excl_key else 0,
            mask,
            conf,
        ])

    # Concept-family & transformation clusters (historical PYQs appearing in >=2 distinct papers/tests)
    stem_groups = collections.defaultdict(list)
    for r in hist:
        nq = norm_alnum(r.get("question"))
        if len(nq) >= 25:
            stem_groups[nq].append(r)

    concept_families = []
    trans_counts = collections.Counter()
    fam_idx = 0
    for nq, grp in stem_groups.items():
        if len(grp) < 2:
            continue
        papers = {(r["exam_folder"], r["test"]) for r in grp}
        if len(papers) < 2:
            continue
        fam_idx += 1
        tx = detect_transformations(grp)
        for t in tx:
            trans_counts[t] += 1
        concept_families.append({
            "family_id": f"CF-{fam_idx:04d}",
            "stem_preview": (grp[0].get("question") or "").strip()[:140],
            "paper_count": len(papers),
            "record_count": len(grp),
            "transformations": tx,
            "has_key_conflict": "key_conflict" in tx,
            "records": [
                {
                    "id": r["id"],
                    "exam_folder": r["exam_folder"],
                    "test": r["test"],
                    "year": r.get("year"),
                    "no": r.get("no"),
                    "question": (r.get("question") or "")[:200],
                    "answer": r.get("answer"),
                    "answer_text": (r.get(r.get("answer", ""), "") or "")[:80],
                    "opts": {k: (r.get(k) or "")[:80] for k in "ABCD"},
                }
                for r in grp[:12]
            ],
        })
    concept_families.sort(key=lambda c: (-c["paper_count"], -c["has_key_conflict"], c["family_id"]))

    denom = opt_counts["A"] + opt_counts["B"] + opt_counts["C"] + opt_counts["D"]
    assert denom == len(hist) - excluded_flagged_keys, "option denominator mismatch"
    assert len(hist) + excluded_practice_sets == len(data), "partition mismatch"

    payload = {
        "schema": "pyq-examiner-index-v1",
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_sha256": sha,
        "anti_folklore_warning": ANTI_FOLKLORE_WARNING,
        "option_order_verified": False,
        "generated_variants_excluded": True,
        "generated_variants_included_in_stats": 0,
        "summary": {
            "total_bank_records": len(data),
            "historical_pyq_records": len(hist),
            "excluded_practice_sets": excluded_practice_sets,
            "excluded_flagged_keys": excluded_flagged_keys,
            "option_position_stats": {
                "counts": {k: opt_counts[k] for k in "ABCD"},
                "denominator": denom,
                "percentages": {k: round(100.0 * opt_counts[k] / denom, 2) if denom else 0.0 for k in "ABCD"},
                "excluded_practice_sets": excluded_practice_sets,
                "excluded_flagged_keys": excluded_flagged_keys,
                "option_order_verified": False,
            },
            "format_counts": {k: fmt_counts.get(k, 0) for k, _ in FORMATS},
            "concept_family_count": len(concept_families),
            "transformation_counts": dict(trans_counts),
        },
        "lookups": {
            "folders": folders,
            "tests": tests,
            "shifts": shifts,
            "batches": batches,
            "subjects": subjects,
            "formats": [{"key": k, "label": lbl, "bit": i} for i, (k, lbl) in enumerate(FORMATS)],
            "row_schema": ["id", "folder_idx", "test_idx", "year_or_0", "shift_idx", "batch_idx", "subject_idx", "ans_idx", "excl_key", "fmt_mask", "fmt_conf"],
        },
        "ar_conventions": [
            {"exam_folder": ef, "option_signature": sig, "count": c}
            for (ef, sig), c in ar_conventions.most_common(25)
        ],
        "statement_conventions": [
            {"exam_folder": ef, "option_signature": sig, "count": c}
            for (ef, sig), c in stmt_conventions.most_common(25)
        ],
        "concept_families": concept_families[:250],
        "rows": rows_compact,
    }

    data_dir = os.path.join(ROOT, "data")
    os.makedirs(data_dir, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    json_path = os.path.join(data_dir, "examiner_index.json")
    js_path = os.path.join(data_dir, "examiner_index.js")
    with open(json_path, "w", encoding="utf-8") as f:
        f.write(serialized)
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.PYQ_EXAMINER_INDEX = " + serialized + ";\n")

    print("examiner_index written:", json_path, js_path)
    print("bytes:", len(serialized.encode("utf-8")))
    print("summary:", json.dumps(payload["summary"], indent=2))


if __name__ == "__main__":
    main()
