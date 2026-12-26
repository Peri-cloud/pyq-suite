#!/usr/bin/env python3
"""Read-only cross-audit & non-destructive explanation overlay builder for PharmaTest dump.

Reads:
  - index.html (#pyq-data-json, strictly read-only)
  - data/provenance.json
  - data/audit_ledger.json
  - local_sources/pharmatest_mcqs.json (gitignored local scrape)

Emits:
  - data/explanation_overlay.json
  - data/explanation_overlay.js (window.PYQ_EXPLANATION_OVERLAY = ... for file://)
  - PHARMATEST_AUDIT_DIFF.md (concise human-review queue of key conflicts)

NEVER modifies index.html, #pyq-data-json, or any existing verified record.
"""
import datetime
import hashlib
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPECTED_SHA = "216e4cbc75c822a1cd8301257cd07cc3992dccc91b54e5ac8fcb6ae0bb5c379a"


def norm(s):
    s = re.sub(r"<[^>]+>", " ", str(s or ""))
    s = re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()
    return s


def trigram_sim(a, b):
    a, b = norm(a), norm(b)
    if a == b:
        return 1.0
    if not a or not b:
        return 0.0

    def grams(x):
        return {x} if len(x) < 3 else {x[i : i + 3] for i in range(len(x) - 2)}

    ga, gb = grams(a), grams(b)
    inter = len(ga & gb)
    return inter / float(len(ga) + len(gb) - inter)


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
    prov = json.load(open(os.path.join(ROOT, "data", "provenance.json"), encoding="utf-8"))
    audit = json.load(open(os.path.join(ROOT, "data", "audit_ledger.json"), encoding="utf-8"))
    prac_folders = {f["exam_folder"] for f in prov["folders"] if f["record_type"] == "practice_set"}

    pt_rows = json.load(open(pt_path, encoding="utf-8"))
    pt_by_norm = {}
    pt_skipped_junk = 0
    for r in pt_rows:
        exp = str(r.get("explanation") or "").strip()
        if not exp or str(r.get("code") or "") == "PT-000029":
            pt_skipped_junk += 1
            continue
        nq = norm(r.get("question") or "")
        if len(nq) >= 15 and nq not in pt_by_norm:
            pt_by_norm[nq] = r

    tnmrb_ids = {
        x.get("question_id") if "question_id" in x else x.get("id")
        for x in (audit.get("cohorts", {}).get("tnmrb_flagged_review") or [])
    }

    overlay_records = {}
    km_diffs = []
    tnmrb_diffs = []
    substantive_diffs = []
    stats = {
        "historical_total": 0,
        "historical_missing_exp": 0,
        "overlay_filled": 0,
        "overlay_key_agrees": 0,
        "overlay_key_differs": 0,
        "km_matched": 0,
        "tnmrb_matched": 0,
        "substantive_conflicts": 0,
        "pt_skipped_junk_or_empty": pt_skipped_junk,
    }

    letters = ["A", "B", "C", "D"]
    for r in bank:
        if r.get("exam_folder") in prac_folders:
            continue
        stats["historical_total"] += 1
        b_exp = str(r.get("explanation") or "").strip()
        if not b_exp:
            stats["historical_missing_exp"] += 1

        hit = pt_by_norm.get(norm(r.get("question") or ""))
        if not hit:
            continue

        b_ans = str(r.get("answer") or "").strip().upper()
        p_ans = str(hit.get("answer") or "").strip().upper()
        p_opts = hit.get("options") or []
        b_txt = str(r.get(b_ans) or "").strip() if b_ans in letters else ""
        p_txt = str(p_opts[letters.index(p_ans)]).strip() if (p_ans in letters and len(p_opts) == 4) else ""
        sim = trigram_sim(b_txt, p_txt)
        key_agrees = (norm(b_txt) == norm(p_txt)) or (sim >= 0.65)
        p_exp = str(hit.get("explanation") or "").strip()
        flags = r.get("flags") or []

        # Non-destructive overlay ONLY when built-in explanation is empty
        if not b_exp and p_exp:
            overlay_records[str(r["id"])] = {
                "explanation": p_exp,
                "source": "pharmatest_secondary_unverified",
                "status": "unverified",
                "pt_code": str(hit.get("code") or ""),
                "pt_folder": str(hit.get("folder") or "").strip(),
                "pt_answer_text": p_txt,
                "key_agrees": bool(key_agrees),
            }
            stats["overlay_filled"] += 1
            if key_agrees:
                stats["overlay_key_agrees"] += 1
            else:
                stats["overlay_key_differs"] += 1

        row_diff = {
            "id": r["id"],
            "exam_folder": r.get("exam_folder") or "",
            "test": r.get("test") or "",
            "no": r.get("no"),
            "flags": flags,
            "question": str(r.get("question") or "").replace("\n", " ").strip()[:160],
            "bank_key": f"{b_ans}: {b_txt}" if b_ans else "(missing)",
            "pt_key": f"{p_ans}: {p_txt}" if p_ans else "(missing)",
            "sim": round(sim, 2),
            "pt_code": str(hit.get("code") or ""),
            "pt_exp": p_exp.replace("\n", " ").strip()[:240],
        }

        if "KEY_MISMATCH" in flags:
            stats["km_matched"] += 1
            km_diffs.append(row_diff)
        if r["id"] in tnmrb_ids:
            stats["tnmrb_matched"] += 1
            tnmrb_diffs.append(row_diff)
        if b_ans in letters and p_ans in letters and sim < 0.45:
            stats["substantive_conflicts"] += 1
            substantive_diffs.append(row_diff)

    payload = {
        "schema": "pyq-explanation-overlay-v1",
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_sha256": sha,
        "source_note": "Secondary unverified explanations from local_sources/pharmatest_mcqs.json. Fills ONLY empty built-in explanations; never overwrites #pyq-data-json or existing explanations.",
        "stats": stats,
        "records": overlay_records,
    }

    data_dir = os.path.join(ROOT, "data")
    os.makedirs(data_dir, exist_ok=True)
    json_path = os.path.join(data_dir, "explanation_overlay.json")
    js_path = os.path.join(data_dir, "explanation_overlay.js")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.PYQ_EXPLANATION_OVERLAY = " + serialized + ";\n")

    # Emit PHARMATEST_AUDIT_DIFF.md
    lines = [
        "# PharmaTest Cross-Audit Diff Queue",
        "",
        f"- **Generated:** `{payload['generated_at']}`",
        f"- **Source bank SHA-256:** `{sha}` (immutable, untouched)",
        f"- **Secondary source:** `local_sources/pharmatest_mcqs.json` ({len(pt_rows)} rows; {pt_skipped_junk} empty/junk skipped)",
        f"- **Non-destructive explanation overlay filled:** **{stats['overlay_filled']}** missing historical explanations (`{stats['overlay_key_agrees']}` key agrees, `{stats['overlay_key_differs']}` key differs — flagged in UI)",
        f"- **Remaining historical empty explanations (not in PharmaTest):** `{stats['historical_missing_exp'] - stats['overlay_filled']}`",
        "",
        "> **IMPORTANT:** Nothing in this report auto-overwrites `#pyq-data-json` or `data/verifications.json`. Verify each conflict from a primary textbook or official answer key before promoting a fix.",
        "",
        f"## 1. Existing `KEY_MISMATCH` Historical Rows Cross-Checked ({len(km_diffs)})",
        "",
        "| ID | Exam / Test | Bank Key | PharmaTest Key | Sim | PharmaTest Explanation Excerpt |",
        "| ---: | --- | --- | --- | ---: | --- |",
    ]
    for d in km_diffs:
        esc = lambda x: str(x).replace("|", "\\|")
        lines.append(f"| `{d['id']}` | {esc(d['exam_folder'])} / {esc(d['test'])} #{d['no']} | {esc(d['bank_key'])} | {esc(d['pt_key'])} | {d['sim']} | {esc(d['pt_exp'])} |")

    lines += [
        "",
        f"## 2. TNMRB Flagged Review Rows Matched ({len(tnmrb_diffs)} / {len(tnmrb_ids)})",
        "",
        "| ID | Exam / Test | Bank Key | PharmaTest Key | Sim | PharmaTest Explanation Excerpt |",
        "| ---: | --- | --- | --- | ---: | --- |",
    ]
    for d in tnmrb_diffs:
        esc = lambda x: str(x).replace("|", "\\|")
        lines.append(f"| `{d['id']}` | {esc(d['exam_folder'])} / {esc(d['test'])} #{d['no']} | {esc(d['bank_key'])} | {esc(d['pt_key'])} | {d['sim']} | {esc(d['pt_exp'])} |")

    lines += [
        "",
        f"## 3. Substantive Answer Disagreements (Trigram Sim < 0.45, n = {len(substantive_diffs)})",
        "",
        "| ID | Exam / Test | Question Excerpt | Bank Key | PharmaTest Key | Sim |",
        "| ---: | --- | --- | --- | --- | ---: |",
    ]
    for d in substantive_diffs:
        esc = lambda x: str(x).replace("|", "\\|")
        lines.append(f"| `{d['id']}` | {esc(d['exam_folder'])} / {esc(d['test'])} #{d['no']} | {esc(d['question'][:90])} | {esc(d['bank_key'])} | {esc(d['pt_key'])} | {d['sim']} |")

    diff_path = os.path.join(ROOT, "PHARMATEST_AUDIT_DIFF.md")
    with open(diff_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    print("wrote:", json_path, js_path, diff_path)
    print("js_bytes:", len(serialized.encode("utf-8")))
    print("stats:", stats)


if __name__ == "__main__":
    main()
