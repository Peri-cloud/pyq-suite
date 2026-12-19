# Syllabus layer

| File | Purpose |
|---|---|
| `syllabus.json` | Exam schemes + syllabus lists (TN MRB Pharmacist, NIT Pharmacist). Edit by hand when a notification changes. |
| `../tools/syllabus_rules.py` | Topic tree + keyword rules used for automatic tagging. |
| `syllabus-tags.json` | Generated: question id -> topic id + confidence (`h`igh, `m`edium, `l`ow, `a`i/human override). |
| `ai_tags.json` | Optional overrides produced by `tools/ai_refine_tags.py` or edited by hand. |
| `ANALYSIS.md` | Generated report: counts per subject/topic, repeated questions, recent-years weight, gaps. |

## Rebuild
```
python3 tools/tag_syllabus.py          # tags + ANALYSIS.md
python3 tools/apply_syllabus_tab.py    # injects the Syllabus tab into index.html (idempotent)
node tests/check.js                    # CI checks (now also validate syllabus tags)
```

## Free AI pass (optional, never automatic)
`GEMINI_API_KEY=... python3 tools/ai_refine_tags.py --limit 300` sends only low/medium-confidence questions
and accepts only topic ids that exist. Free-tier limits and model names change; check the provider before running.
Use the **Syllabus refresh** workflow to run it in GitHub Actions and receive the result as a pull request to review.

## Known limits
- Keyword tagging is approximate: about a third of questions get only a subject-level tag (confidence `l`).
- Tamil-language questions, NIT practical skill test and descriptive answers have no PYQ coverage in the bank.
- Pharmacy syllabus has no official per-subject question split, so none is shown.
