#!/usr/bin/env python3
"""Read-only audit of #pyq-data-json in index.html.

Emits:
  - data/audit_ledger.json (canonical structured ledger)
  - data/audit_ledger.js   (window.PYQ_AUDIT_LEDGER = ... for file:// compatibility)

Never modifies index.html or #pyq-data-json.
"""
import collections
import datetime
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import tag_syllabus as TS  # noqa: E402

PRACTICE_FOLDER = "PHARMATEST.IN PRACTICE SETS"

CANONICAL_CODES = [
    "MISSING_STEM",
    "MISSING_OPTION",
    "MISSING_OPTION_IMAGE",
    "MISSING_ANSWER_KEY",
    "ANSWER_KEY_EXPLANATION_MISMATCH",
    "EXPLANATION_STEM_MISMATCH",
    "DUPLICATE_EXACT",
    "DUPLICATE_NEAR",
    "SUBJECT_LABEL_CONTENT_MISMATCH",
    "LOW_SYLLABUS_CONFIDENCE",
    "AMBIGUOUS_OR_MULTIPLE_VALID_ANSWERS",
    "OUTDATED_OR_VERSION_SENSITIVE_FACT",
    "MISSING_SOURCE_PROVENANCE",
]

SUPPLEMENTAL_CODES = [
    "NO_TEXT_EXPLANATION_UNFLAGGED",
]

OUTDATED_RE = re.compile(
    r"\b(currently|presently|latest|recently|at present|nowadays|as of 20\d\d|"
    r"new schedule|amendment bill|incumbent|current president|current chairman|"
    r"current minister|ipc\s+\d+|crpc|indian penal code)\b",
    re.I,
)
MULTI_OPT_RE = re.compile(r"\b(both\s+(?:and\s+)?[a-d]|all of the above|all the above|a\s*&\s*b|b\s*&\s*c|a\s*,\s*b)\b", re.I)


def norm_alnum(s):
    return re.sub(r"[\W_]+", "", (s or "").lower())


def qkey(q, opts):
    return norm_alnum(q) + "|" + "|".join(sorted(norm_alnum(x) for x in opts))


def load_bank(index_path):
    with open(index_path, "r", encoding="utf-8") as f:
        html = f.read()
    marker = 'id="pyq-data-json">'
    a = html.index(marker) + len(marker)
    b = html.index("</script>", a)
    raw = html[a:b]
    sha = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return json.loads(raw), sha


def is_valid_image_url(u):
    if not isinstance(u, str):
        return False, "non_string_url"
    s = u.strip()
    if not s:
        return False, "empty_url"
    if s.startswith("http://") or s.startswith("https://"):
        return True, ""
    if s.startswith("images/"):
        local_path = os.path.join(ROOT, s.replace("/", os.sep))
        if os.path.exists(local_path):
            return True, ""
        return False, "missing_local_image_file"
    if s.startswith("file://"):
        return False, "local_file_scheme_broken"
    if s == "data-uri" or (s.startswith("data:") and len(s) < 32):
        return False, "placeholder_data_uri"
    return False, "non_http_relative_url"


def make_entry(qid, rule, severity, evidence, status="open"):
    return {
        "question_id": qid,
        "rule": rule,
        "severity": severity,
        "evidence": evidence,
        "status": status,
        "reviewer": None,
        "review_date": None,
        "resolution_note": "",
    }


def main():
    index_path = os.path.join(ROOT, "index.html")
    data, sha = load_bank(index_path)

    entries = []
    broken_image_urls = []
    unflagged_empty_explanations = []
    known_data_gaps = []
    tnmrb_flagged_review = []

    # 1. Exact & near duplicate indexing
    exact_groups = collections.defaultdict(list)
    stem_groups = collections.defaultdict(list)
    for r in data:
        nq = norm_alnum(r.get("question"))
        opts = [r.get(k) or "" for k in "ABCD"]
        nopts = [norm_alnum(x) for x in opts]
        if nq and all(nopts):
            exact_groups[qkey(r.get("question"), opts)].append(r)
        if len(nq) >= 25:
            stem_groups[nq].append(r)

    exact_cluster_id_by_qid = {}
    conflicting_cluster_qids = set()
    conflicting_duplicate_clusters = []
    exact_clusters_total = 0

    for k, rows in exact_groups.items():
        if len(rows) < 2:
            continue
        exact_clusters_total += 1
        cid = "EX-" + hashlib.sha1(k.encode("utf-8")).hexdigest()[:8]
        ans_texts = {norm_alnum(r.get(r.get("answer", ""), "")) for r in rows}
        is_conflict = len(ans_texts) > 1
        if is_conflict:
            conflicting_duplicate_clusters.append({
                "cluster_id": cid,
                "question_preview": (rows[0].get("question") or "")[:120],
                "records": [
                    {
                        "id": r["id"],
                        "exam_folder": r["exam_folder"],
                        "test": r["test"],
                        "no": r.get("no"),
                        "answer": r.get("answer"),
                        "answer_text": (r.get(r.get("answer", ""), "") or "")[:80],
                    }
                    for r in rows
                ],
            })
        peer_ids_all = [r["id"] for r in rows]
        for r in rows:
            qid = r["id"]
            exact_cluster_id_by_qid[qid] = cid
            peers = [pid for pid in peer_ids_all if pid != qid]
            peer_str = ",".join(str(p) for p in peers[:6])
            if len(peers) > 6:
                peer_str += f"+{len(peers) - 6}"
            if is_conflict:
                conflicting_cluster_qids.add(qid)
                summary_ans = "; ".join(
                    f"#{p['id']}={p['answer']}" for p in [
                        {"id": x["id"], "answer": x.get("answer")} for x in rows
                    ][:6]
                )
                ev = f"{cid} conflicting answers ({summary_ans}); peers=[{peer_str}]"
                entries.append(make_entry(qid, "DUPLICATE_EXACT", "high", ev))
            else:
                ev = f"{cid} exact duplicate (consistent key); peers=[{peer_str}]"
                entries.append(make_entry(qid, "DUPLICATE_EXACT", "low", ev))

    # Near duplicates: same normalized stem (>=25 chars) with rows not all in one exact cluster
    near_cluster_idx = 0
    for nq, rows in stem_groups.items():
        if len(rows) < 2:
            continue
        cids = {exact_cluster_id_by_qid.get(r["id"]) for r in rows}
        if len(cids) == 1 and None not in cids:
            continue
        near_cluster_idx += 1
        ncid = f"NR-{near_cluster_idx:04d}"
        ans_texts = {norm_alnum(r.get(r.get("answer", ""), "")) for r in rows if r.get("answer") in ("A", "B", "C", "D")}
        sev = "medium" if len(ans_texts) > 1 else "low"
        peer_ids_all = [r["id"] for r in rows]
        for r in rows:
            qid = r["id"]
            peers = [pid for pid in peer_ids_all if pid != qid]
            peer_str = ",".join(str(p) for p in peers[:6])
            if len(peers) > 6:
                peer_str += f"+{len(peers) - 6}"
            note = "differing answer texts" if len(ans_texts) > 1 else "same stem, option wording varies"
            entries.append(make_entry(qid, "DUPLICATE_NEAR", sev, f"{ncid} {note}; peers=[{peer_str}]"))

    # 2. Per-record checks
    for r in data:
        qid = r["id"]
        qtext = (r.get("question") or "").strip()
        flags = r.get("flags") or []
        opts = {k: (r.get(k) or "").strip() for k in "ABCD"}
        has_img = bool(r.get("images_cdn") or r.get("images_b64"))
        ans = r.get("answer")
        expl = (r.get("explanation") or "").strip()
        is_text_complete = bool(r.get("question") and r.get("A") and r.get("B") and r.get("C") and r.get("D"))

        if not is_text_complete and not has_img:
            known_data_gaps.append({
                "id": qid,
                "exam_folder": r["exam_folder"],
                "test": r["test"],
                "no": r.get("no"),
                "flags": flags,
            })

        if (r.get("test") or "").startswith("TNMRB") and any(f in flags for f in ("KEY_MISMATCH", "WRONG_EXPLANATION")):
            tnmrb_flagged_review.append({
                "id": qid,
                "test": r["test"],
                "no": r.get("no"),
                "flags": flags,
            })

        # MISSING_STEM
        if not qtext:
            sev = "medium" if has_img else "high"
            ev = "stem blank (has image)" if has_img else "stem blank and no image"
            entries.append(make_entry(qid, "MISSING_STEM", sev, ev))

        # MISSING_OPTION
        empty_opts = [k for k in "ABCD" if not opts[k]]
        if empty_opts:
            sev = "medium" if has_img else "high"
            ev = f"missing option(s): {','.join(empty_opts)}" + (" (has image)" if has_img else " (no image)")
            entries.append(make_entry(qid, "MISSING_OPTION", sev, ev))

        # MISSING_OPTION_IMAGE (checks images_cdn, images_cdn_q, opt_image_cdn)
        for field in ("images_cdn", "images_cdn_q"):
            for u in (r.get(field) or []):
                ok, reason = is_valid_image_url(u)
                if not ok:
                    broken_image_urls.append({"question_id": qid, "field": field, "url": u, "reason": reason})
                    entries.append(make_entry(qid, "MISSING_OPTION_IMAGE", "high", f"{field}: {reason} ({u})"))
        oi = r.get("opt_image_cdn") or {}
        if isinstance(oi, dict):
            for ok_key, val in oi.items():
                vals = val if isinstance(val, list) else [val]
                for u in vals:
                    ok, reason = is_valid_image_url(u)
                    if not ok:
                        field = f"opt_image_cdn.{ok_key}"
                        broken_image_urls.append({"question_id": qid, "field": field, "url": u, "reason": reason})
                        entries.append(make_entry(qid, "MISSING_OPTION_IMAGE", "high", f"{field}: {reason} ({u})"))

        # MISSING_ANSWER_KEY
        if ans not in ("A", "B", "C", "D") or "ANSWER_KEY_NOT_IN_OPTIONS" in flags:
            entries.append(make_entry(qid, "MISSING_ANSWER_KEY", "high", f"invalid answer key: {ans!r}"))
        elif not opts.get(ans):
            ev = f"marked key '{ans}' points to empty option" + (" (image-only)" if has_img else "")
            entries.append(make_entry(qid, "MISSING_ANSWER_KEY", "medium" if has_img else "high", ev))

        # ANSWER_KEY_EXPLANATION_MISMATCH
        if "KEY_MISMATCH" in flags:
            ev = (r.get("audit_note") or "KEY_MISMATCH flag in source record")[:180]
            entries.append(make_entry(qid, "ANSWER_KEY_EXPLANATION_MISMATCH", "high", ev))

        # EXPLANATION_STEM_MISMATCH
        if "WRONG_EXPLANATION" in flags:
            ev = (r.get("audit_note") or "WRONG_EXPLANATION flag in source record")[:180]
            entries.append(make_entry(qid, "EXPLANATION_STEM_MISMATCH", "medium", ev))

        # AMBIGUOUS_OR_MULTIPLE_VALID_ANSWERS
        nonempty_norm_opts = [norm_alnum(opts[k]) for k in "ABCD" if opts[k] and norm_alnum(opts[k])]
        dup_opt_text = len(nonempty_norm_opts) > len(set(nonempty_norm_opts))
        has_multi_opt = any(MULTI_OPT_RE.search(opts[k]) for k in "ABCD" if opts[k])
        if dup_opt_text or "DUPLICATE_OPTION_TEXT" in flags:
            entries.append(make_entry(qid, "AMBIGUOUS_OR_MULTIPLE_VALID_ANSWERS", "medium", "duplicate option text within question"))
        elif has_multi_opt and (qid in conflicting_cluster_qids or "KEY_MISMATCH" in flags):
            entries.append(make_entry(qid, "AMBIGUOUS_OR_MULTIPLE_VALID_ANSWERS", "high", "multi-choice option text ('both/all') with key conflict/mismatch"))
        elif "FEWER_THAN_2_OPTIONS" in flags:
            entries.append(make_entry(qid, "AMBIGUOUS_OR_MULTIPLE_VALID_ANSWERS", "high", "FEWER_THAN_2_OPTIONS flag"))

        # OUTDATED_OR_VERSION_SENSITIVE_FACT
        m_out = OUTDATED_RE.search(qtext)
        if m_out:
            entries.append(make_entry(qid, "OUTDATED_OR_VERSION_SENSITIVE_FACT", "low", f"time/version-sensitive cue: '{m_out.group(0)}'"))

        # MISSING_SOURCE_PROVENANCE
        prov_reasons = []
        is_practice = r.get("exam_folder") == PRACTICE_FOLDER
        if is_practice:
            prov_reasons.append("practice_set_not_historical_pyq")
        if r.get("year") is None and not is_practice:
            prov_reasons.append("missing_year")
        if not (r.get("test_id") or "").strip():
            prov_reasons.append("missing_test_id")
        if (r.get("test") or "").strip().upper() == "ROUGH":
            prov_reasons.append("placeholder_test_name_ROUGH")
        if prov_reasons:
            sev = "medium" if any(x != "practice_set_not_historical_pyq" for x in prov_reasons) else "low"
            entries.append(make_entry(qid, "MISSING_SOURCE_PROVENANCE", sev, "; ".join(prov_reasons)))

        # SUBJECT_LABEL_CONTENT_MISMATCH & LOW_SYLLABUS_CONFIDENCE (via tag_syllabus.py)
        tid, sc, extra, conf, mismatch = TS.tag(r)
        if mismatch:
            entries.append(make_entry(
                qid,
                "SUBJECT_LABEL_CONTENT_MISMATCH",
                "low",
                f"bank='{r.get('subject')}' vs content='{mismatch}' ({tid}, score={sc})",
            ))
        if conf == "low":
            entries.append(make_entry(
                qid,
                "LOW_SYLLABUS_CONFIDENCE",
                "low",
                f"low confidence tag '{tid}' (score={sc})",
            ))

        # Supplemental cohort: 289 unflagged empty explanations
        if not expl and "NO_TEXT_EXPLANATION" not in flags:
            unflagged_empty_explanations.append(qid)
            entries.append(make_entry(
                qid,
                "NO_TEXT_EXPLANATION_UNFLAGGED",
                "low",
                "explanation is empty but NO_TEXT_EXPLANATION flag is absent",
            ))

    by_rule = collections.Counter(e["rule"] for e in entries)
    by_sev = collections.Counter(e["severity"] for e in entries)
    flagged_qids = {e["question_id"] for e in entries}

    payload = {
        "schema": "pyq-audit-ledger-v1",
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_sha256": sha,
        "total_records": len(data),
        "canonical_codes": CANONICAL_CODES,
        "supplemental_codes": SUPPLEMENTAL_CODES,
        "duplicate_cluster_method": "add_pyq.py qkey(): alnum-normalized stem + sorted alnum-normalized A-D (non-empty stem and 4 non-empty options); conflicting = >1 distinct normalized answer text",
        "summary": {
            "total_entries": len(entries),
            "unique_questions_with_entries": len(flagged_qids),
            "by_rule": {k: by_rule.get(k, 0) for k in CANONICAL_CODES + SUPPLEMENTAL_CODES},
            "by_severity": dict(by_sev),
            "exact_duplicate_clusters": exact_clusters_total,
            "conflicting_duplicate_clusters": len(conflicting_duplicate_clusters),
            "broken_image_urls": len(broken_image_urls),
            "broken_image_rows": len({x["question_id"] for x in broken_image_urls}),
            "unflagged_empty_explanations": len(unflagged_empty_explanations),
            "known_data_gaps": len(known_data_gaps),
            "tnmrb_flagged_review": len(tnmrb_flagged_review),
        },
        "cohorts": {
            "conflicting_duplicate_clusters": conflicting_duplicate_clusters,
            "broken_image_urls": broken_image_urls,
            "unflagged_empty_explanations": unflagged_empty_explanations,
            "known_data_gaps": known_data_gaps,
            "tnmrb_flagged_review": tnmrb_flagged_review,
        },
        "entries": entries,
    }

    data_dir = os.path.join(ROOT, "data")
    os.makedirs(data_dir, exist_ok=True)
    json_path = os.path.join(data_dir, "audit_ledger.json")
    js_path = os.path.join(data_dir, "audit_ledger.js")
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    with open(json_path, "w", encoding="utf-8") as f:
        f.write(serialized)
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.PYQ_AUDIT_LEDGER = " + serialized + ";\n")

    print("audit_ledger written:", json_path, js_path)
    print("json_bytes:", len(serialized.encode("utf-8")))
    print("summary:", json.dumps(payload["summary"], indent=2))


if __name__ == "__main__":
    main()
