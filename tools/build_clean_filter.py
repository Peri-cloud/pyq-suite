#!/usr/bin/env python3
"""Build tiny non-destructive exclusion set data/clean_filter.js for Clean Study Mode.

Reads (all strictly read-only):
  - index.html (#pyq-data-json)
  - data/audit_ledger.json
  - data/explanation_overlay.json
  - data/provenance.json

Collects question IDs with genuine study-quality defects:
  - ANSWER_KEY_EXPLANATION_MISMATCH / KEY_MISMATCH
  - EXPLANATION_STEM_MISMATCH
  - AMBIGUOUS_OR_MULTIPLE_VALID_ANSWERS
  - MISSING_STEM, MISSING_OPTION, MISSING_ANSWER_KEY, MISSING_OPTION_IMAGE
  - Conflicting duplicate cluster members (cohorts.conflicting_duplicate_clusters)
  - Missing explanation (neither built-in q.explanation nor key-agreeing explanation_overlay)

Does NOT hide harmless metadata rules:
  - LOW_SYLLABUS_CONFIDENCE, MISSING_SOURCE_PROVENANCE, SUBJECT_LABEL_CONTENT_MISMATCH, DUPLICATE_EXACT

Emits:
  - data/clean_filter.js (window.PYQ_HIDDEN_IDS + window.PYQ_CLEAN_STATS)
NEVER modifies index.html or #pyq-data-json.
"""
import collections
import datetime
import hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPECTED_SHA = "216e4cbc75c822a1cd8301257cd07cc3992dccc91b54e5ac8fcb6ae0bb5c379a"

DEFECT_AUDIT_RULES = {
    "ANSWER_KEY_EXPLANATION_MISMATCH",
    "EXPLANATION_STEM_MISMATCH",
    "AMBIGUOUS_OR_MULTIPLE_VALID_ANSWERS",
    "MISSING_STEM",
    "MISSING_OPTION",
    "MISSING_ANSWER_KEY",
    "MISSING_OPTION_IMAGE",
}

DEFECT_ROW_FLAGS = {
    "KEY_MISMATCH",
    "WRONG_EXPLANATION",
    "MISSING_DATA",
    "ANSWER_KEY_NOT_IN_OPTIONS",
}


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
    bank, sha = load_bank()
    audit = json.load(open(os.path.join(ROOT, "data", "audit_ledger.json"), encoding="utf-8"))
    ov = json.load(open(os.path.join(ROOT, "data", "explanation_overlay.json"), encoding="utf-8"))
    prov = json.load(open(os.path.join(ROOT, "data", "provenance.json"), encoding="utf-8"))
    prac_folders = {f["exam_folder"] for f in prov["folders"] if f["record_type"] == "practice_set"}
    ov_records = ov.get("records") or {}

    hidden = {}
    reasons = collections.Counter()

    def hide(qid, reason):
        qid_i = int(qid)
        if qid_i not in hidden:
            hidden[qid_i] = 1
        reasons[reason] += 1

    # 1. Audit ledger defect rules
    for entry in audit.get("entries") or []:
        rule = entry.get("rule")
        if rule in DEFECT_AUDIT_RULES:
            hide(entry["question_id"], rule)

    # 2. Conflicting duplicate cluster members
    for cl in audit.get("cohorts", {}).get("conflicting_duplicate_clusters") or []:
        for rec in cl.get("records") or []:
            if "id" in rec:
                hide(rec["id"], "CONFLICTING_DUPLICATE_CLUSTER")

    # 3. Direct row-level flags & missing explanations (neither built-in nor key-agreeing overlay)
    for r in bank:
        qid = r["id"]
        flags = set(r.get("flags") or [])
        for fl in flags & DEFECT_ROW_FLAGS:
            hide(qid, f"ROW_FLAG:{fl}")

        built_in = str(r.get("explanation") or "").strip()
        if not built_in:
            ov_rec = ov_records.get(str(qid))
            has_safe_ov = bool(ov_rec and str(ov_rec.get("explanation") or "").strip() and ov_rec.get("key_agrees") is True)
            if not has_safe_ov:
                hide(qid, "NO_EXPLANATION")

    hidden_keys = sorted(hidden.keys())
    clean_total = 0
    clean_hist = 0
    clean_prac = 0
    for r in bank:
        if r["id"] in hidden:
            continue
        clean_total += 1
        if r["exam_folder"] in prac_folders:
            clean_prac += 1
        else:
            clean_hist += 1

    stats = {
        "schema": "pyq-clean-filter-v1",
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_sha256": sha,
        "total_bank": len(bank),
        "hidden_count": len(hidden_keys),
        "clean_total": clean_total,
        "clean_historical": clean_hist,
        "clean_practice_set": clean_prac,
        "by_reason_occurrences": dict(sorted(reasons.items())),
    }

    js_obj = {str(k): 1 for k in hidden_keys}
    out_path = os.path.join(ROOT, "data", "clean_filter.js")
    content = (
        "window.PYQ_HIDDEN_IDS = " + json.dumps(js_obj, separators=(",", ":")) + ";\n"
        "window.PYQ_CLEAN_STATS = " + json.dumps(stats, separators=(",", ":")) + ";\n"
    )
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(content)

    print("wrote:", out_path, f"({len(content.encode('utf-8'))} bytes)")
    print("stats:", json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
