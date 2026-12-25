#!/usr/bin/env python3
"""Build data/provenance.json and data/provenance.js read-only from index.html.

Tags every (exam_folder, test) combination with record_type, parsed shift/batch/part,
year coverage, split test_id detection, and option_order_verified: false.
Never modifies index.html.
"""
import collections
import datetime
import hashlib
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRACTICE_FOLDER = "PHARMATEST.IN PRACTICE SETS"

ROMAN_OR_NUM = {
    "1": "I", "2": "II", "3": "III", "4": "IV", "5": "V",
    "I": "I", "II": "II", "III": "III", "IV": "IV", "V": "V",
}


def load_bank(index_path):
    with open(index_path, "r", encoding="utf-8") as f:
        html = f.read()
    marker = 'id="pyq-data-json">'
    a = html.index(marker) + len(marker)
    b = html.index("</script>", a)
    raw = html[a:b]
    sha = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return json.loads(raw), sha


def parse_shift(test_name):
    m = re.search(r"SHIFT\s*[-–]?\s*(III|II|I|[1-3])\b", test_name, re.I)
    if not m:
        return None
    return ROMAN_OR_NUM.get(m.group(1).upper(), m.group(1).upper())


def parse_batch(test_name):
    m = re.search(r"BATCH\s*[-–]?\s*(\d+|IV|III|II|I)\b", test_name, re.I)
    if not m:
        return None
    val = m.group(1).upper()
    rev = {"I": "1", "II": "2", "III": "3", "IV": "4"}
    return rev.get(val, val)


def parse_part(test_name):
    m = re.search(r"PART\s*[-–]?\s*(V|IV|III|II|I|[1-5])\b", test_name, re.I)
    if not m:
        return None
    return ROMAN_OR_NUM.get(m.group(1).upper(), m.group(1).upper())


def parse_date_tag(test_name):
    m = re.search(r"\b(\d{1,2}\s*[-/]\s*(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEPT?|OCT|NOV|DEC)[A-Z]*)\b", test_name, re.I)
    if m:
        return re.sub(r"\s+", "", m.group(1).upper())
    m2 = re.search(r"\((FEB|JAN|MAR|APR|MAY|JUN|JUL|AUG|SEPT?|OCT|NOV|DEC)[A-Z]*\)", test_name, re.I)
    if m2:
        return m2.group(1).upper()
    return None


def main():
    index_path = os.path.join(ROOT, "index.html")
    data, sha = load_bank(index_path)

    by_pair = collections.defaultdict(list)
    by_folder = collections.defaultdict(list)
    for r in data:
        ef = r["exam_folder"]
        tn = r["test"]
        by_pair[(ef, tn)].append(r)
        by_folder[ef].append(r)

    tests_out = []
    for (ef, tn) in sorted(by_pair.keys()):
        rows = by_pair[(ef, tn)]
        is_practice = ef == PRACTICE_FOLDER
        record_type = "practice_set" if is_practice else "historical_pyq_unverified"
        years = sorted({r["year"] for r in rows if r.get("year") is not None})
        year_null_count = sum(1 for r in rows if r.get("year") is None)
        test_ids = sorted({str(r.get("test_id") or "") for r in rows if r.get("test_id")})
        is_placeholder = tn.strip().upper() in ("ROUGH",)
        if is_practice:
            prov_status = "practice_set_no_official_paper"
        elif is_placeholder or year_null_count == len(rows):
            prov_status = "missing_source_metadata"
        else:
            prov_status = "unverified_secondary_scrape"

        tests_out.append({
            "exam_folder": ef,
            "test": tn,
            "test_ids": test_ids,
            "split_test_id": len(test_ids) > 1,
            "record_type": record_type,
            "provenance_status": prov_status,
            "count": len(rows),
            "years": years,
            "year_null_count": year_null_count,
            "shift": parse_shift(tn),
            "batch": parse_batch(tn),
            "part": parse_part(tn),
            "date_tag": parse_date_tag(tn),
            "placeholder_test_name": is_placeholder,
            "option_order_verified": False,
            "official_pdf_linked": False,
        })

    folders_out = []
    for ef in sorted(by_folder.keys()):
        rows = by_folder[ef]
        is_practice = ef == PRACTICE_FOLDER
        years = sorted({r["year"] for r in rows if r.get("year") is not None})
        tests_in_folder = sorted({r["test"] for r in rows})
        folders_out.append({
            "exam_folder": ef,
            "record_type": "practice_set" if is_practice else "historical_pyq_unverified",
            "count": len(rows),
            "test_count": len(tests_in_folder),
            "year_min": years[0] if years else None,
            "year_max": years[-1] if years else None,
            "unknown_year_count": sum(1 for r in rows if r.get("year") is None),
            "option_order_verified": False,
            "official_pdf_linked": False,
        })

    practice_rows = sum(1 for r in data if r["exam_folder"] == PRACTICE_FOLDER)
    hist_rows = len(data) - practice_rows

    payload = {
        "schema": "pyq-provenance-v1",
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_sha256": sha,
        "summary": {
            "total_records": len(data),
            "practice_set_records": practice_rows,
            "historical_pyq_unverified_records": hist_rows,
            "folders_total": len(folders_out),
            "folders_practice_set": sum(1 for f in folders_out if f["record_type"] == "practice_set"),
            "folders_historical_pyq_unverified": sum(1 for f in folders_out if f["record_type"] == "historical_pyq_unverified"),
            "tests_total": len(tests_out),
            "tests_with_shift": sum(1 for t in tests_out if t["shift"] is not None),
            "tests_with_batch": sum(1 for t in tests_out if t["batch"] is not None),
            "tests_with_part": sum(1 for t in tests_out if t["part"] is not None),
            "tests_with_split_id": sum(1 for t in tests_out if t["split_test_id"]),
            "tests_missing_year": sum(1 for t in tests_out if t["year_null_count"] > 0),
            "option_order_verified_count": 0,
            "official_pdf_linked_count": 0,
        },
        "folders": folders_out,
        "tests": tests_out,
    }

    data_dir = os.path.join(ROOT, "data")
    os.makedirs(data_dir, exist_ok=True)
    json_path = os.path.join(data_dir, "provenance.json")
    js_path = os.path.join(data_dir, "provenance.js")
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.PYQ_PROVENANCE = " + serialized + ";\n")

    print("provenance written:", json_path, js_path)
    print("summary:", json.dumps(payload["summary"], indent=2))


if __name__ == "__main__":
    main()
