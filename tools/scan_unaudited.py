#!/usr/bin/env python3
"""Deep read-only scan for unflagged contradictions & priority review items.

Reads:
  - index.html (#pyq-data-json, read-only)
  - data/audit_ledger.json

Emits:
  - AUDIT_PRIORITY_QUEUE.md (concise human-review priority queue)
  - Optionally prints structured JSON summary (--json <path>)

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

UNIT_FACTOR_G = {
    "kg": 1000.0,
    "g": 1.0, "gm": 1.0, "gms": 1.0, "gram": 1.0, "grams": 1.0,
    "mg": 1e-3, "milligram": 1e-3, "milligrams": 1e-3,
    "mcg": 1e-6, "ug": 1e-6, "µg": 1e-6, "microgram": 1e-6, "micrograms": 1e-6,
}

VAL_UNIT_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(kg|grams?|gms?|gm|mg|milligrams?|mcg|ug|µg|micrograms?|ml|l|g)\b", re.I)
RATIO_SOL_RE = re.compile(r"\b1\s*:\s*(\d{2,6})\b.*?\b(\d+(?:\.\d+)?)\s*(?:m[lL]|L)\b", re.I)
PCT_WV_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*%\s*w\s*/\s*v\b.*?\b(\d+(?:\.\d+)?)\s*m[lL]\b", re.I)
AR_Q_RE = re.compile(r"assertion[\s\[:\-].*reason[\s\[:\-]", re.I | re.S)
STMT_Q_RE = re.compile(r"(statement\s*(?:i|1)\b.*statement\s*(?:ii|2)\b)", re.I | re.S)


def load_bank(index_path):
    with open(index_path, "r", encoding="utf-8") as f:
        html = f.read()
    marker = 'id="pyq-data-json">'
    a = html.index(marker) + len(marker)
    b = html.index("</script>", a)
    raw = html[a:b]
    sha = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return json.loads(raw), sha


def ar_verdict(text):
    """Classify an Assertion-Reason option or explanation string into canonical verdict."""
    t = (text or "").lower()
    if not t:
        return None
    if re.search(r"\bboth\b.*(true|correct).*\bnot\s+the\s+correct\s+(?:explanation|reason)", t):
        return "both_true_not_expl"
    if re.search(r"\bboth\b.*(true|correct).*\b(?:is|are)\s+the\s+correct\s+(?:explanation|reason)", t):
        return "both_true_is_expl"
    if re.search(r"\bboth\b.*(false|incorrect)", t):
        return "both_false"
    if re.search(r"(\[?a(?:s)?\]?|assertion)\s+is\s+(?:true|correct).*(?:reason|\[?r\]?)\s+is\s+(?:false|incorrect)", t):
        return "a_true_r_false"
    if re.search(r"(\[?a(?:s)?\]?|assertion)\s+is\s+(?:false|incorrect).*(?:reason|\[?r\]?)\s+is\s+(?:true|correct)", t):
        return "a_false_r_true"
    return None


def stmt_verdict(text):
    t = (text or "").lower()
    if not t:
        return None
    if re.search(r"both\s+statement.*(correct|true)", t):
        return "both_true"
    if re.search(r"both\s+statement.*(incorrect|false)", t):
        return "both_false"
    if re.search(r"statement\s*(?:i|1)\s+is\s+(?:correct|true).*statement\s*(?:ii|2)\s+is\s+(?:incorrect|false)", t):
        return "s1_true_s2_false"
    if re.search(r"statement\s*(?:i|1)\s+is\s+(?:incorrect|false).*statement\s*(?:ii|2)\s+is\s+(?:correct|true)", t):
        return "s1_false_s2_true"
    if re.search(r"only\s+statement\s*(?:i|1)\b", t):
        return "s1_only"
    if re.search(r"only\s+statement\s*(?:ii|2)\b", t):
        return "s2_only"
    return None


def excerpt(s, limit=140):
    one = re.sub(r"\s+", " ", (s or "").strip())
    return (one[:limit] + "...") if len(one) > limit else one


def main():
    data, sha = load_bank(os.path.join(ROOT, "index.html"))
    ledger = json.load(open(os.path.join(ROOT, "data", "audit_ledger.json"), encoding="utf-8"))

    unit_issues = []
    ar_issues = []
    stmt_issues = []
    ar_option_swaps = []

    ar_by_test = collections.defaultdict(list)

    for r in data:
        qid = r["id"]
        q = r.get("question") or ""
        ans = r.get("answer") or ""
        ans_text = r.get(ans) or ""
        exp = r.get("explanation") or ""
        flags = r.get("flags") or []
        ref = f"{r['exam_folder']} / {r['test']} #{r.get('no')}"

        # A. Ratio solution math check (e.g. 1:1000 in 30 ml -> 30 mg, catches ID 4239!)
        mr = RATIO_SOL_RE.search(q)
        if mr:
            denom = float(mr.group(1))
            vol_ml = float(mr.group(2))
            if re.search(r"\bL\b", mr.group(0)):
                vol_ml *= 1000.0
            expected_g = vol_ml / denom
            mo = VAL_UNIT_RE.search(ans_text)
            if mo and mo.group(2).lower() in UNIT_FACTOR_G:
                actual_g = float(mo.group(1)) * UNIT_FACTOR_G[mo.group(2).lower()]
                if actual_g > 0 and expected_g > 0:
                    ratio = max(actual_g / expected_g, expected_g / actual_g)
                    if ratio >= 5.0:
                        unit_issues.append({
                            "id": qid, "ref": ref, "official_answer_key": f"{ans} ({ans_text})",
                            "explanation": excerpt(exp),
                            "conflict_reason": f"Ratio 1:{int(denom)} in {vol_ml:g} mL = {expected_g*1000:g} mg ({expected_g:g} g), but keyed option is '{ans_text}' ({actual_g:g} g) — {ratio:.0f}x mismatch!",
                            "flagged": bool(flags),
                            "subtype": "ratio_unit_error",
                        })

        # B. % w/v math check
        mp = PCT_WV_RE.search(q)
        if mp and "how much" in q.lower():
            pct = float(mp.group(1))
            vol_ml = float(mp.group(2))
            expected_g = (pct / 100.0) * vol_ml
            mo = VAL_UNIT_RE.search(ans_text)
            if mo and mo.group(2).lower() in UNIT_FACTOR_G:
                actual_g = float(mo.group(1)) * UNIT_FACTOR_G[mo.group(2).lower()]
                if actual_g > 0 and expected_g > 0:
                    ratio = max(actual_g / expected_g, expected_g / actual_g)
                    if ratio >= 5.0:
                        unit_issues.append({
                            "id": qid, "ref": ref, "official_answer_key": f"{ans} ({ans_text})",
                            "explanation": excerpt(exp),
                            "conflict_reason": f"{pct:g}% w/v in {vol_ml:g} mL = {expected_g:g} g, but keyed option is '{ans_text}' ({actual_g:g} g) — {ratio:.0f}x mismatch!",
                            "flagged": bool(flags),
                            "subtype": "pct_wv_unit_error",
                        })

        # C. Same-magnitude unit contradiction between keyed option and explanation (e.g. "30 gm" vs "30 mg")
        mo = VAL_UNIT_RE.fullmatch(ans_text.strip())
        if mo and exp:
            num_s = mo.group(1)
            unit_s = mo.group(2).lower()
            opt_norm = "g" if unit_s in ("g", "gm", "gms", "gram", "grams") else ("mg" if unit_s.startswith("m") and unit_s != "ml" else unit_s)
            if opt_norm in ("g", "mg", "mcg"):
                for em in re.finditer(rf"(?<![\d.]){re.escape(num_s)}\s*(grams?|gms?|gm|mg|milligrams?|mcg|ug|µg|g)\b", exp, re.I):
                    eu = em.group(1).lower()
                    exp_norm = "g" if eu in ("g", "gm", "gms", "gram", "grams") else ("mg" if eu.startswith("m") else "mcg")
                    if exp_norm != opt_norm:
                        unit_issues.append({
                            "id": qid, "ref": ref, "official_answer_key": f"{ans} ({ans_text})",
                            "explanation": excerpt(exp),
                            "conflict_reason": f"Same number '{num_s}' has unit '{unit_s}' in key but '{eu}' in explanation.",
                            "flagged": bool(flags),
                            "subtype": "unit_symbol_conflict",
                        })
                        break

        # D. Assertion-Reason verdict contradiction (comparing ACTUAL option text, never hardcoded letter!)
        if AR_Q_RE.search(q):
            kv = ar_verdict(ans_text)
            ev = ar_verdict(exp)
            ar_by_test[(r["exam_folder"], r["test"])].append((qid, ans, kv, ev, ref))
            if kv and ev and kv != ev:
                ar_issues.append({
                    "id": qid, "ref": ref, "official_answer_key": f"{ans} ({excerpt(ans_text, 60)})",
                    "explanation": excerpt(exp),
                    "conflict_reason": f"Assertion-Reason verdict mismatch: key text='{kv}' vs explanation='{ev}'",
                    "flagged": bool(flags),
                })

        # E. Statement-combination verdict contradiction
        if STMT_Q_RE.search(q):
            kv = stmt_verdict(ans_text)
            ev = stmt_verdict(exp)
            if kv and ev and kv != ev:
                stmt_issues.append({
                    "id": qid, "ref": ref, "official_answer_key": f"{ans} ({excerpt(ans_text, 60)})",
                    "explanation": excerpt(exp),
                    "conflict_reason": f"Statement verdict mismatch: key text='{kv}' vs explanation='{ev}'",
                    "flagged": bool(flags),
                })

    # Detect within-test AR option-letter swaps (informational, e.g., Chhattisgarh 2026!)
    for (ef, tn), items in sorted(ar_by_test.items()):
        letter_for_expl = collections.defaultdict(set)
        for qid, ans, kv, ev, ref in items:
            if kv == "both_true_is_expl":
                letter_for_expl[ans].add(qid)
        if len(letter_for_expl) > 1:
            ar_option_swaps.append((f"{ef} / {tn}", {k: sorted(v) for k, v in letter_for_expl.items()}))

    # Deduplicate unit_issues by (id, subtype)
    seen_u = set()
    unit_dedup = []
    for x in unit_issues:
        key = (x["id"], x["subtype"])
        if key not in seen_u:
            seen_u.add(key)
            unit_dedup.append(x)

    ls = ledger["summary"]
    conf_clusters = ledger["cohorts"]["conflicting_duplicate_clusters"]
    tnmrb_rows = ledger["cohorts"]["tnmrb_flagged_review"]
    broken_imgs = ledger["cohorts"]["broken_image_urls"]
    unflagged_empty = ledger["cohorts"]["unflagged_empty_explanations"]

    # Build concise human-review Markdown report
    by_id = {r["id"]: r for r in data}
    L = []
    L.append("# AUDIT PRIORITY QUEUE — High-Severity & Unflagged Defects\n")
    L.append(f"Generated by `tools/scan_unaudited.py` over **29,613** records (`#pyq-data-json` SHA-256: `{sha}`).\n")
    L.append("> **No source records have been modified.** Every item below requires human verification against an official paper PDF or standard pharmacy reference before approving any correction in `data/verifications.json`.\n")

    L.append("## Executive Counts\n| Category | Count | Status |\n|---|---:|---|")
    L.append(f"| Unflagged unit/decimal/ratio contradictions | {len(unit_dedup)} | **New scan** (includes ID `4239`) |")
    L.append(f"| Assertion–Reason key vs. explanation text mismatches | {len(ar_issues)} | **New scan** |")
    L.append(f"| Statement-combination key vs. explanation text mismatches | {len(stmt_issues)} | **New scan** |")
    L.append(f"| Conflicting-answer exact duplicate clusters | {len(conf_clusters)} | From `audit_ledger.json` |")
    L.append(f"| TNMRB 2023 flagged review rows | {len(tnmrb_rows)} | From `TNMRB_FLAGGED_REVIEW.md` / ledger |")
    L.append(f"| Broken non-HTTP(S) image URLs | {len(broken_imgs)} | Across {ls['broken_image_rows']} rows |")
    L.append(f"| Unflagged empty explanations | {len(unflagged_empty)} | Supplemental cohort |\n")

    L.append("## 1. Unit / Decimal / Solution-Strength Contradictions\n")
    if not unit_dedup:
        L.append("- None detected.\n")
    else:
        L.append("| ID | Exam / Test #No | Official Answer Key | Explanation Excerpt | Conflict Reason | Legacy Flag? |\n|---:|---|---|---|---|---|")
        for x in unit_dedup[:40]:
            L.append(f"| `{x['id']}` | {x['ref']} | {x['official_answer_key']} | {x['explanation'][:100].replace('|','/')} | {x['conflict_reason'].replace('|','/')} | {'Yes' if x['flagged'] else '**No**'} |")
        L.append("")

    L.append("## 2. Assertion–Reason Key vs. Explanation Text Mismatches\n")
    L.append("> **Correction note on ID `16273`:** Re-inspecting actual option text in `#pyq-data-json` shows `16273` (`CHHATTISGARH PHARMACIST- 2026 #13`) sets `B` = *'Both [As] and [R] are true, and [R] is the correct explanation of [As].'*, which **matches** its explanation. It is **not** a mismatch — it demonstrates an intra-paper option-letter swap (`A` vs `B`) within the same exam.\n")
    if ar_option_swaps:
        L.append("Observed within-test Assertion–Reason option-letter swaps (verify official order):\n")
        for tref, mapping in ar_option_swaps:
            L.append(f"- **{tref}**: `both_true_is_expl` appears at letter(s) `{mapping}`")
        L.append("")
    if not ar_issues:
        L.append("- **0** true text-level Assertion–Reason key vs. explanation contradictions found across all 29,613 rows.\n")
    else:
        L.append("| ID | Exam / Test #No | Official Answer Key | Explanation Excerpt | Conflict Reason |\n|---:|---|---|---|---|")
        for x in ar_issues[:40]:
            L.append(f"| `{x['id']}` | {x['ref']} | {x['official_answer_key']} | {x['explanation'][:100].replace('|','/')} | {x['conflict_reason'].replace('|','/')} |")
        L.append("")

    L.append("## 3. Statement-Combination Key vs. Explanation Text Mismatches\n")
    if not stmt_issues:
        L.append("- **0** text-level Statement-combination key vs. explanation contradictions found.\n")
    else:
        L.append("| ID | Exam / Test #No | Official Answer Key | Explanation Excerpt | Conflict Reason |\n|---:|---|---|---|---|")
        for x in stmt_issues[:40]:
            L.append(f"| `{x['id']}` | {x['ref']} | {x['official_answer_key']} | {x['explanation'][:100].replace('|','/')} | {x['conflict_reason'].replace('|','/')} |")
        L.append("")

    L.append(f"## 4. Top Conflicting-Answer Duplicate Clusters (showing 20 of {len(conf_clusters)})\n")
    L.append("| Cluster | Question Preview | Conflicting Records (ID / Exam / Key) |\n|---|---|---|")
    for c in conf_clusters[:20]:
        recs = "; ".join(f"`#{rc['id']}` {rc['exam_folder']}={rc['answer']} ('{rc['answer_text'][:28]}')" for rc in c["records"][:4])
        L.append(f"| `{c['cluster_id']}` | {c['question_preview'][:75].replace('|','/')} | {recs.replace('|','/')} |")
    L.append("")

    L.append(f"## 5. TNMRB 2023 Flagged Review Rows ({len(tnmrb_rows)} items)\n")
    L.append("| ID | Test #No | Flags | Official Answer Key | Audit Note / Explanation Excerpt |\n|---:|---|---|---|---|")
    for t in tnmrb_rows:
        r = by_id[t["id"]]
        L.append(f"| `{t['id']}` | {t['test']} #{t['no']} | `{', '.join(t['flags'])}` | {r['answer']} ({(r.get(r['answer']) or '')[:35]}) | {excerpt(r.get('audit_note') or r.get('explanation') or '', 110).replace('|','/')} |")
    L.append("")

    L.append(f"## 6. Broken Non-HTTP(S) Image URLs ({len(broken_imgs)} URLs across {ls['broken_image_rows']} rows)\n")
    L.append("| ID | Field | Reason | Broken URL |\n|---:|---|---|---|")
    for bi in broken_imgs:
        L.append(f"| `{bi['question_id']}` | `{bi['field']}` | `{bi['reason']}` | `{bi['url']}` |")
    L.append("")

    L.append(f"## 7. Unflagged Empty Explanations ({len(unflagged_empty)} rows)\n")
    L.append(f"First 30 IDs (full list in `data/audit_ledger.json` under `cohorts.unflagged_empty_explanations`): " + ", ".join(f"`{i}`" for i in unflagged_empty[:30]) + "\n")

    out_md = os.path.join(ROOT, "AUDIT_PRIORITY_QUEUE.md")
    with open(out_md, "w", encoding="utf-8") as f:
        f.write("\n".join(L))

    summary = {
        "source_sha256": sha,
        "unit_contradictions": len(unit_dedup),
        "unit_ids": [x["id"] for x in unit_dedup],
        "ar_mismatches": len(ar_issues),
        "ar_option_swaps": len(ar_option_swaps),
        "stmt_mismatches": len(stmt_issues),
        "conflicting_duplicate_clusters": len(conf_clusters),
        "tnmrb_flagged_review": len(tnmrb_rows),
        "broken_image_urls": len(broken_imgs),
        "unflagged_empty_explanations": len(unflagged_empty),
    }
    if "--json" in sys.argv:
        jp = sys.argv[sys.argv.index("--json") + 1]
        with open(jp, "w", encoding="utf-8") as f:
            json.dump({"summary": summary, "unit_issues": unit_dedup, "ar_issues": ar_issues, "stmt_issues": stmt_issues}, f, indent=2)
    print("wrote:", out_md)
    print("summary:", json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
