#!/usr/bin/env python3
"""Register official notification, syllabus, or answer-key source metadata.

Writes ONLY to:
  - data/reference_catalog.json (append/update metadata; never stores copyrighted PDFs)
  - Optionally updates syllabus/exam_profiles.json + data/exam_profiles.js
    when --update-profile is passed AND a valid source document is registered
  - Optionally updates data/provenance.json + data/provenance.js
    when --verify-option-order is passed AND a valid source document is registered

Usage:
  python tools/register_source.py \
    --id SRC-NIT-PY-2027-NOTICE \
    --title "NIT Puducherry Pharmacist Recruitment Notification 2027" \
    --authority "NIT Puducherry" \
    --type official_notification \
    --date 2027-01-15 \
    --file local_sources/nit_py_2027_notice.pdf \
    [--url https://...] \
    [--update-profile nit_puducherry_2027] \
    [--pattern-status official_verified] \
    [--verify-option-order "TAMIL NADU PHARMACIST" "TNMRB PHARMACIST- 2023 (BATCH - 1)"] \
    [--dry-run]

Never modifies index.html or #pyq-data-json.
"""
import argparse
import datetime
import hashlib
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG_PATH = os.path.join(ROOT, "data", "reference_catalog.json")
PROFILES_JSON = os.path.join(ROOT, "syllabus", "exam_profiles.json")
PROFILES_JS = os.path.join(ROOT, "data", "exam_profiles.js")
PROV_JSON = os.path.join(ROOT, "data", "provenance.json")
PROV_JS = os.path.join(ROOT, "data", "provenance.js")

ALLOWED_TYPES = {
    "official_notification",
    "official_syllabus",
    "official_question_paper",
    "official_answer_key",
    "pharmacopoeia",
    "textbook",
    "guideline",
}


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_catalog():
    if os.path.exists(CATALOG_PATH):
        return json.load(open(CATALOG_PATH, encoding="utf-8"))
    return {
        "schema": "pyq-reference-catalog-v1",
        "note": "Metadata catalog of locally stored (gitignored under local_sources/) or official linked reference sources.",
        "sources": [],
    }


def main():
    ap = argparse.ArgumentParser(description="Register official source metadata for pyq-suite.")
    ap.add_argument("--id", required=True, help="Stable source ID (e.g. SRC-TNMRB-2023-B1-KEY)")
    ap.add_argument("--title", required=True)
    ap.add_argument("--authority", required=True)
    ap.add_argument("--type", required=True, choices=sorted(ALLOWED_TYPES))
    ap.add_argument("--date", required=True, help="Publication or effective date (YYYY-MM-DD)")
    ap.add_argument("--file", default="", help="Local path (recommended: local_sources/...)")
    ap.add_argument("--url", default="", help="Optional official source URL")
    ap.add_argument("--notes", default="")
    ap.add_argument("--update-profile", default="", help="Exam profile ID to link official source to")
    ap.add_argument("--pattern-status", default="official_verified", choices=["official_verified", "needs_official_verification", "user_supplied_unverified"])
    ap.add_argument("--verify-option-order", nargs=2, metavar=("EXAM_FOLDER", "TEST_NAME"), help="Mark a specific test as option_order_verified=true and official_pdf_linked=true")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if not args.file and not args.url:
        print("ERROR: provide at least --file (under local_sources/) or --url", file=sys.stderr)
        return 2

    file_sha = None
    file_exists = False
    if args.file:
        abs_file = args.file if os.path.isabs(args.file) else os.path.join(ROOT, args.file)
        if os.path.exists(abs_file):
            file_exists = True
            file_sha = sha256_file(abs_file)
        elif not args.dry_run:
            print(f"ERROR: local file not found: {abs_file}", file=sys.stderr)
            return 2

    entry = {
        "source_id": args.id,
        "title": args.title,
        "authority": args.authority,
        "document_type": args.type,
        "effective_date": args.date,
        "local_path": args.file or None,
        "local_file_present": file_exists,
        "file_sha256": file_sha,
        "url": args.url or None,
        "notes": args.notes,
        "registered_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }

    catalog = load_catalog()
    replaced = False
    for i, s in enumerate(catalog["sources"]):
        if s.get("source_id") == args.id:
            catalog["sources"][i] = entry
            replaced = True
            break
    if not replaced:
        catalog["sources"].append(entry)

    print("source entry:", json.dumps(entry, indent=2))
    if args.dry_run:
        if args.update_profile:
            print(f"[dry-run] would update profile '{args.update_profile}' -> pattern_status='{args.pattern_status}', official_pdf_linked=True")
        if args.verify_option_order:
            print(f"[dry-run] would mark provenance test {args.verify_option_order} -> option_order_verified=True, official_pdf_linked=True")
        print("(dry-run: nothing written)")
        return 0

    os.makedirs(os.path.dirname(CATALOG_PATH), exist_ok=True)
    with open(CATALOG_PATH, "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)
    print("updated:", CATALOG_PATH)

    if args.update_profile:
        prof = json.load(open(PROFILES_JSON, encoding="utf-8"))
        hit = False
        for p in prof["profiles"]:
            if p["id"] == args.update_profile:
                p["pattern_status"] = args.pattern_status
                p["official_pdf_linked"] = args.pattern_status == "official_verified"
                p.setdefault("reference_source_ids", [])
                if args.id not in p["reference_source_ids"]:
                    p["reference_source_ids"].append(args.id)
                hit = True
        if not hit:
            print(f"ERROR: profile '{args.update_profile}' not found", file=sys.stderr)
            return 1
        with open(PROFILES_JSON, "w", encoding="utf-8") as f:
            json.dump(prof, f, ensure_ascii=False, indent=2)
        with open(PROFILES_JS, "w", encoding="utf-8") as f:
            f.write("window.PYQ_EXAM_PROFILES = " + json.dumps(prof, ensure_ascii=False, separators=(",", ":")) + ";\n")
        print("updated profile:", args.update_profile)

    if args.verify_option_order:
        ef, tn = args.verify_option_order
        prov = json.load(open(PROV_JSON, encoding="utf-8"))
        hit = False
        for t in prov["tests"]:
            if t["exam_folder"] == ef and t["test"] == tn:
                t["option_order_verified"] = True
                t["official_pdf_linked"] = True
                t.setdefault("reference_source_ids", [])
                if args.id not in t["reference_source_ids"]:
                    t["reference_source_ids"].append(args.id)
                hit = True
        if not hit:
            print(f"ERROR: test ({ef}, {tn}) not found in provenance.json", file=sys.stderr)
            return 1
        prov["summary"]["option_order_verified_count"] = sum(1 for t in prov["tests"] if t.get("option_order_verified"))
        prov["summary"]["official_pdf_linked_count"] = sum(1 for t in prov["tests"] if t.get("official_pdf_linked"))
        with open(PROV_JSON, "w", encoding="utf-8") as f:
            json.dump(prov, f, ensure_ascii=False, indent=2)
        with open(PROV_JS, "w", encoding="utf-8") as f:
            f.write("window.PYQ_PROVENANCE = " + json.dumps(prov, ensure_ascii=False, separators=(",", ":")) + ";\n")
        print("updated provenance:", ef, "/", tn)

    return 0


if __name__ == "__main__":
    sys.exit(main())
