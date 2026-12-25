#!/usr/bin/env python3
"""Data-mined Framing, Traps & Elimination Playbook builder.

Reads ONLY:
  - index.html (#pyq-data-json, read-only)
  - data/provenance.json

Strictly excludes PHARMATEST.IN PRACTICE SETS (8,801 rows) and AI variants.
Emits:
  - data/examiner_playbook.json
  - data/examiner_playbook.js (window.PYQ_EXAMINER_PLAYBOOK = ... for file://)

Never modifies index.html or #pyq-data-json.
"""
import datetime
import hashlib
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REVIEW_FLAGS = {"KEY_MISMATCH", "MISSING_DATA", "ANSWER_KEY_NOT_IN_OPTIONS", "WRONG_EXPLANATION"}

FINGERPRINT_EXAMS = [
    ("TN MRB", "TAMIL NADU PHARMACIST"),
    ("RRB", "RAILWAY(RRB) PHARMACIST"),
    ("AIIMS", "AIIMS PHARMACIST"),
    ("ESIC", "ESIC PHARMACIST"),
    ("DSSSB", "DSSSB (DELHI) PHARMACIST"),
    ("CGHS", "CGHS PHARMACIST"),
    ("GPAT", "GPAT"),
    ("GATE", "GATE"),
]

# Regexes shared by fingerprints / templates / traps
RX_NEG_EXCEPT = re.compile(r"\b(NOT|EXCEPT|INCORRECT|FALSE|UNTRUE|WRONG|LEAST LIKELY)\b")
RX_ALL_NONE = re.compile(r"\b(all\s+(?:of\s+)?the\s+above|none\s+(?:of\s+)?the\s+above)\b", re.I)
RX_CALC = re.compile(r"(\bcalculate\b|\bhow much\b|\bhow many\b|\bestimate\b|mg/kg|half[- ]life|\byoung.?s rule\b|\bclark.?s rule\b|\bdilling.?s\b|\bb\s*s\s*a\b|isotonic|molarity|normality|proof spirit|%\s*w/v|%\s*v/v|\bdilution\b|\bclearance\b)", re.I)
RX_MATCH = re.compile(r"(match\s+(?:the\s+)?(?:following|list|column|group)|list\s*[- ]?i\b.*list\s*[- ]?ii\b|p[- ]?\d\s*,\s*q[- ]?\d)", re.I | re.S)
RX_CLINICAL = re.compile(r"\b(\d{1,2}\s*[- ]?year[- ]?old|patient\s+(?:with|presents|presenting|is|having|receiving|taking)|pregnant|pregnancy|lactat\w+|renal\s+failure|hepatic\s+impairment|pediatric|child\s+with|neonat\w+|elderly|trauma\s+patient)\b", re.I)
RX_LAW = re.compile(r"\b(schedule\s+[a-z0-9]{1,3}|drugs?\s+and\s+cosmetics\s+act|pharmacy\s+act|ndps\s+act|medicinal\s+and\s+toilet|magic\s+remedies|pci\b|dtab|cdsco|form\s+\d{1,2}[a-z]?|drug\s+inspector|narcotic|licensing\s+authority|patent\s+act)\b", re.I)

TEMPLATES = [
    ("which_of_following", "Which of the following…", re.compile(r"\bwhich\s+(?:one\s+)?of\s+the\s+following\b", re.I),
     "Standard selection stem testing recognition, exclusion, or best-fit drug/excipient/law inside A–D.",
     "Skimming past a polarity flip ('NOT'/'EXCEPT') or picking the first familiar option without checking all four.",
     "Read the final noun + polarity word first, predict the target class, then verify all four options explicitly."),
    ("used_in_indicated", "…is used in / indicated for", re.compile(r"\b(is\s+used\s+(?:in|for|as|to)|used\s+(?:in|for)\s+the\s+treatment|indicated\s+for|treatment\s+of\s+choice)\b", re.I),
     "Links a single drug, excipient, or crude drug directly to its signature therapeutic use or pharmaceutical role.",
     "Confusing secondary/off-label uses with the primary textbook indication or reversing drug ↔ disease.",
     "Map each option to its #1 prototype indication first; eliminate options belonging to opposite physiological directions."),
    ("fill_in_blank", "Fill-in-the-blank", re.compile(r"(_{2,}|\.{3,}|\u2026{1,}|–{2,}|\bis\s+an?\s*$|\bof\s*$|\bare\s*$)", re.I),
     "Completes a statement with a missing drug name, value, unit, schedule, or organ.",
     "Grammatical or singular/plural oversight; missing subtle qualifier words right after the blank.",
     "Re-read the full sentence substituting each candidate option into the blank; reject unit or scope mismatches."),
    ("definition_refers", "Definition / Refers to", re.compile(r"\b(means\b|refers?\s+to|defined\s+as|is\s+also\s+known\s+as|is\s+called\b|study\s+of|branch\s+of|stands?\s+for)\b", re.I),
     "Tests exact pharmacopoeial/textbook terminology, synonyms, or paired prefixes (e.g., pharmacokinetics vs dynamics).",
     "Picking a closely related branch/synonym (e.g., pharmacovigilance vs pharmacotherapeutics) under speed pressure.",
     "Decode Greek/Latin roots and directionality ('Drug → Body' vs 'Body → Drug') before looking at options."),
    ("class_belongs", "Class / Belongs to", re.compile(r"\b(belongs?\s+to|classified\s+as|class\s+of|example\s+of\s+(?:a|an)|derivative\s+of|category\s+of|ring\s+system)\b", re.I),
     "Maps a specific drug or alkaloid to its chemical ring, therapeutic class, or pharmacognosy subclass.",
     "Falling for look-alike INN suffixes (-azole, -caine, -pril) or confusing plant family vs chemical class.",
     "Verify BOTH chemical/structural family AND therapeutic class; beware cross-class suffix traps."),
    ("match_list", "Match List-I / List-II", RX_MATCH,
     "Pairs 4 items (drugs ↔ antidotes, schedules ↔ content, plants ↔ families, excipients ↔ roles) in code combinations.",
     "Solving all four rows blindly when 1–2 anchors already eliminate 2–3 answer codes.",
     "Lock the 1–2 pairs you are 100% certain of FIRST, then cross-check remaining options against the surviving code(s)."),
    ("assertion_reason", "Assertion & Reason", re.compile(r"(assertion[\s\[:\-].*reason[\s\[:\-]|both\s*\[?(?:a|as)\]?\s*and\s*\[?r\]?\s*are)", re.I | re.S),
     "Two-statement causal test requiring independent truth checks PLUS causal linkage verification.",
     "Memorizing letter A/B from one exam (option letters swap even inside the SAME exam paper!).",
     "Always run the 3-step gate: (1) A=T/F? (2) R=T/F? (3) 'A BECAUSE R' true? Then read exact option wording."),
    ("patient_vignette", "Patient / Clinical Vignette", RX_CLINICAL,
     "Embeds age, comorbidity, pregnancy, renal/hepatic failure, or shock into a drug-selection prompt.",
     "Ignoring a single qualifier (e.g., hypotensive, CKD, asthmatic, pregnant) and answering for a healthy adult.",
     "Underline every patient constraint BEFORE reading options; eliminate any drug violating even one constraint."),
]

TRAP_WORDS = [
    ("NOT", "NOT", re.compile(r"\bNOT\b"),
     "Reverses polarity so 3 options are TRUE facts and 1 is FALSE.",
     "Flip mentally to 'Which is FALSE?' and mark T/F beside every single option."),
    ("EXCEPT", "EXCEPT", re.compile(r"\bEXCEPT\b"),
     "Excludes the single outlier from a group of 3 valid examples/side effects/uses.",
     "Circle EXCEPT; actively hunt the 3 items that belong together first — the odd one out wins."),
    ("INCORRECT_FALSE", "INCORRECT / FALSE", re.compile(r"\b(INCORRECT|FALSE|UNTRUE|WRONG)\b"),
     "Targets subtle single-word errors inside otherwise accurate textbook sentences.",
     "Scan each option for absolute words, swapped numbers, wrong units, or inverted directionality."),
    ("ONLY_ALWAYS_NEVER", "ONLY / ALWAYS / NEVER", re.compile(r"\b(ONLY|ALWAYS|NEVER|ALL\s+CASES|COMPLETELY|INVARIABLY)\b", re.I),
     "Absolute qualifiers in pharmacy/pharmacology often signal over-generalizations with known exceptions.",
     "Test immediately if a classic textbook exception disproves the absolute claim (e.g., doxycycline in renal failure)."),
    ("MOST_COMMON_MAIN", "MOST COMMON / MAIN", re.compile(r"\b(most\s+common|main\b|major\b|principal|primary|predominant|chief)\b", re.I),
     "Multiple options may be technically TRUE, so only the #1 classic textbook answer counts.",
     "Rank candidates by frequency/priority — reject rare or secondary effects even if factually possible."),
    ("DOC_FIRST_LINE", "DRUG OF CHOICE / FIRST-LINE", re.compile(r"\b(drug\s+of\s+choice|first[- ]?line|preferred\s+drug|most\s+appropriate|gold\s+standard|doc\b)\b", re.I),
     "Places second-line or older alternatives alongside the preferred first-line agent.",
     "Match current core guideline first-line agent AND check whether patient allergy/pregnancy switches the DOC."),
    ("ANTIDOTE_POISONING", "ANTIDOTE / POISONING", re.compile(r"\b(antidote|poisoning|overdose|toxicity|chelat\w+)\b", re.I),
     "Swaps chemically similar toxins/antidotes (e.g., atropine vs pralidoxime; naloxone vs naltrexone; protamine vs vitamin K).",
     "Double-check acute reversal vs maintenance agent and heavy-metal chelator pairings."),
    ("CONTRAINDICATED", "CONTRAINDICATED / CAUTION", re.compile(r"\b(contraindicat\w+|used\s+with\s+caution|avoided?\s+in|should\s+not\s+be\s+given|unsafe\s+in)\b", re.I),
     "Pairs therapeutic indications with classic severe harms (e.g., aspirin in asthma, ACEi in pregnancy, morphine in head injury).",
     "Check organ system hazard first (respiratory, fetal, bleeding, K+, ICP) before matching class."),
    ("LEAST_LOWEST", "LEAST / LOWEST", re.compile(r"\b(least\b|lowest\b|minimum\b|smallest|shortest|slowest|weakest)\b", re.I),
     "Superlative trap reversing high/low mental memory (e.g., shortest-acting vs longest-acting steroid/insulin/BZD).",
     "Mark ↑/↓ polarity beside the stem and rank all 4 options along the axis before choosing."),
    ("HIGHEST_MAXIMUM", "HIGHEST / MAXIMUM", re.compile(r"\b(highest|maximum|max\b|largest|longest|fastest|strongest|potent|most\s+potent)\b", re.I),
     "Confuses dose with potency, or peak strength with duration (e.g., potency = smaller ED50, NOT larger dose).",
     "Verify the exact metric axis: potency vs efficacy, t½ vs onset, max daily dose vs single dose."),
    ("PREG_PED_ELDERLY", "PREGNANCY / PEDIATRIC / ELDERLY", re.compile(r"\b(pregnant|pregnancy|teratogen\w*|fetus|neonat\w+|infant|child|pediatric|elderly|geriatric|lactat\w+|breast[- ]?feed\w*)\b", re.I),
     "Changes safe drug choices dramatically (e.g., ACEi/warfarin/valproate/tetracyclines in pregnancy; chloramphenicol gray baby).",
     "Apply special-population safety veto first — eliminate teratogenic/age-banned drugs immediately."),
    ("RENAL_HEPATIC", "RENAL / HEPATIC", re.compile(r"\b(renal|kidney|nephrotox\w*|hepatic|liver|hepatotox\w*|cirrhosis|gfr|creatinine|biliary)\b", re.I),
     "Tests organ-clearance exceptions (doxycycline, ceftriaxone, azithromycin in renal failure; lorazepam/oxazepam in liver disease).",
     "Identify primary elimination route (renal vs hepatic/biliary/phase-II conjugation) for each option."),
    ("SCHEDULE_ACT_LAW", "SCHEDULE / ACT / LAW", re.compile(r"\b(schedule\s+[a-z0-9]{1,3}|act\s+\d{4}|rules?\s+\d{4}|drugs?\s+and\s+cosmetics|pharmacy\s+act|ndps|form\s+\d{1,2}[a-z]?|section\s+\d+)\b", re.I),
     "Uses neighbouring Act years (1940 vs 1945 vs 1948 vs 1954 vs 1985) and adjacent Schedules (G vs H vs H1 vs X, M vs M1 vs M2).",
     "Check Act vs Rules year explicitly (1940 Act / 1945 Rules) and exact Schedule letter + colour/retention rule."),
    ("MECHANISM_INHIBITS", "MECHANISM / INHIBITS", re.compile(r"\b(mechanism\s+of\s+action|mode\s+of\s+action|inhibits?|blocks?|agonist|antagonist|receptor|enzyme|acts?\s+by)\b", re.I),
     "Swaps agonist vs antagonist, reversible vs irreversible, or enzyme subunit (30S vs 50S, COX-1 vs COX-2, topoisomerase II vs IV).",
     "Write target + direction (↑/↓) beside the stem before reading options."),
    ("ADVERSE_SIDE_EFFECT", "ADVERSE / SIDE EFFECT", re.compile(r"\b(adverse\s+(?:effects?|reactions?|drug)|side\s+effects?|adr\b|causes?\s+(?:dry\s+cough|red\s+man|gray\s+baby|lupus|gynecomastia))\b", re.I),
     "Borrows hallmark ADR of a sibling drug (e.g., methyldopa hemolytic anemia vs hydralazine lupus; ACEi cough vs ARB no cough).",
     "Match the exact signature ADR to its unique drug — watch for intra-class swaps."),
    ("BIO_SOURCE_FAMILY", "BIOLOGICAL SOURCE / FAMILY", re.compile(r"\b(biological\s+source|synonym|family\s+of|botanical|constituent|alkaloid|glycoside|crude\s+drug|plant\s+part|rhizome|bark\b|leaves\s+of|seeds?\s+of)\b", re.I),
     "Tests confusingly paired plant names/families (Umbelliferae vs Solanaceae vs Apocynaceae vs Rubiaceae) and synonyms.",
     "Verify 4 fields separately: biological name, family, official part used, and principal constituent."),
    ("CALC_UNIT", "CALCULATION / UNIT", re.compile(r"(\bcalculate\b|\bhow much\b|\bhow many\b|\bestimate\b|%\s*w/v|%\s*v/v|\bmg\b|\bml\b|\bmcg\b|proof spirit|young.?s|clark.?s|\bbsa\b|half[- ]life)", re.I),
     "Plants 10×/100×/1000× decimal or unit distractors (mg vs g vs mcg, 100 mL vs 250 mL/500 mL).",
     "Write units explicitly on every step and perform a 10× magnitude sanity check before picking."),
]

OPTION_STRUCTURES = [
    ("all_of_above", "All of the above", re.compile(r"\ball\s+(?:of\s+)?the\s+above\b", re.I),
     "2-True / 1-False Shortcut",
     "If ANY 1 of A–C is definitely FALSE, eliminate 'All of the above' immediately. If ANY 2 of A–C are definitely TRUE, 'All of the above' is strongly supported (verify the 3rd isn't a hidden false statement)."),
    ("none_of_above", "None of the above", re.compile(r"\bnone\s+(?:of\s+)?the\s+above\b", re.I),
     "Disprove A–C Rule",
     "Never pick 'None of the above' just because A–C look unfamiliar. Select it ONLY when you can positively recall the true answer and confirm A–C are all wrong (or prove each A–C false)."),
    ("both_a_b", "Both A and B (or I and II)", re.compile(r"\bboth\s+(?:(?:a|i|1)\s*(?:and|&)\s*(?:b|ii|2)|b\s*(?:and|&)\s*c)\b", re.I),
     "Verify Both Independently",
     "Evaluate each paired statement separately as T/F. One false statement eliminates 'Both' immediately — watch for the partial-truth trap where the first statement is clearly right and the second has a subtle swap."),
]

INN_STEMS = [
    ("-azole", re.compile(r"\w+azole\b", re.I), "4-Class Trap: Azole Antifungals / Nitroimidazoles / PPIs / Antithyroid/Others",
     "Varies by prefix: ketoconazole/fluconazole (CYP/14α-demethylase), metronidazole (anaerobes/DNA), omeprazole (H+/K+-ATPase).",
     "HIGH TRAP: '-azole' spans 4+ distinct classes — ketoconazole (antifungal), metronidazole (antiprotozoal/anaerobe), omeprazole (PPI), methimazole (antithyroid), letrozole (aromatase inhibitor), albendazole (anthelmintic)!"),
    ("-cillin", re.compile(r"\w+cillin\b", re.I), "Penicillins (β-lactam antibiotics)",
     "Inhibit bacterial cell-wall transpeptidase (PBPs).",
     "Match spectrum subtypes: penicillin G/V (acid-labile vs stable), cloxacillin (penicillinase-resistant), ampicillin/amoxicillin (aminopenicillin), piperacillin (antipseudomonal)."),
    ("-olol", re.compile(r"\w+olol\b", re.I), "Beta-adrenergic blockers",
     "Competitive β-receptor antagonists (↓HR, ↓contractility, ↓renin).",
     "Distinguish β1-selective (A-B-E-M-N: Atenolol, Bisoprolol, Esmolol, Metoprolol, Nebivolol) vs non-selective (Propranolol, Timolol, Nadolol) and α+β blockers (Labetalol, Carvedilol)."),
    ("-caine", re.compile(r"\w+caine\b", re.I), "Local anesthetics",
     "Block voltage-gated Na+ channels in nerve membranes.",
     "Ester (1 'i' before -caine: procaine, tetracaine, benzocaine, cocaine) vs Amide (2 'i's: lidocaine, bupivacaine, prilocaine, ropivacaine)."),
    ("-pril", re.compile(r"\w+pril\b", re.I), "ACE inhibitors",
     "Block ACE → ↓Angiotensin II & ↓aldosterone, ↑bradykinin (dry cough).",
     "Captopril & lisinopril are active drugs (not prodrugs); most others (-pril) are ester prodrugs converted to '-prilat'. Watch pregnancy teratogenicity & K+ retention."),
    ("-pam / -lam", re.compile(r"\w+(?:pam|lam)\b", re.I), "Benzodiazepines (sedative/hypnotic/anxiolytic)",
     "Positive allosteric modulators of GABA-A (↑Cl- channel opening frequency).",
     "Watch duration & hepatic safety: LOT (Lorazepam, Oxazepam, Temazepam) undergo direct glucuronidation (safer in liver disease). Note: non-BZD '-zopiclone/-zolpidem' lack -pam."),
    ("-tidine", re.compile(r"\w+tidine\b", re.I), "H2-receptor antagonists",
     "Competitive blockade of gastric parietal cell H2 receptors (↓acid).",
     "Cimetidine is a potent CYP inhibitor & antiandrogen (gynecomastia); ranitidine/famotidine lack major antiandrogen effects."),
    ("-dipine", re.compile(r"\w+dipine\b", re.I), "Dihydropyridine Calcium Channel Blockers (CCBs)",
     "Preferentially dilate vascular smooth muscle (arterioles) via L-type Ca2+ block.",
     "Contrast vascular-selective -dipines (amlodipine, nifedipine — reflex tachycardia, ankle edema) vs cardiac-acting verapamil/diltiazem."),
    ("-vir", re.compile(r"\w+vir\b", re.I), "Antivirals (herpes, HIV, influenza, hepatitis)",
     "Target viral entry, reverse transcriptase, protease, integrase, or neuraminidase.",
     "Sub-stem tells the target: -ciclovir (herpes), -navir (protease inhibitor), -tegravir (integrase), -oseltamivir/-zanamivir (neuraminidase)."),
    ("-floxacin", re.compile(r"\w+floxacin\b", re.I), "Fluoroquinolones",
     "Inhibit bacterial DNA gyrase (topoisomerase II) and topoisomerase IV.",
     "Chelated by divalent/trivalent cations (Ca2+, Mg2+, Fe2+, Al3+) → space from antacids/milk; tendonitis/QT-prolongation caution."),
    ("-statin", re.compile(r"\w+statin\b", re.I), "HMG-CoA reductase inhibitors (lipid-lowering)",
     "Competitively inhibit rate-limiting hepatic cholesterol synthesis → ↑LDL receptors.",
     "TRAP: 'Nystatin' is an antifungal polyene — NOT an HMG-CoA statin! Watch myopathy/rhabdomyolysis & evening dosing for short-acting simvastatin/lovastatin."),
    ("-prazole", re.compile(r"\w+prazole\b", re.I), "Proton Pump Inhibitors (PPIs)",
     "Irreversibly inhibit gastric parietal cell H+/K+-ATPase (prodrugs activated in acid).",
     "Omeprazole/esomeprazole inhibit CYP2C19 (reduce clopidogrel activation); pantoprazole has fewer CYP2C19 interactions."),
    ("-sartan", re.compile(r"\w+sartan\b", re.I), "Angiotensin II Receptor Blockers (ARBs)",
     "Selectively block AT1 receptors without raising bradykinin (minimal dry cough).",
     "Preferred alternative when ACEi causes dry cough; still share ACEi contraindication in pregnancy and hyperkalemia risk with K+-sparing diuretics."),
    ("-mab", re.compile(r"\w+mab\b", re.I), "Monoclonal antibodies (biologics)",
     "Targeted high-specificity antibodies against cytokines, receptors, or surface antigens.",
     "Sub-stem indicates origin: -omab (murine), -ximab (chimeric), -zumab (humanized), -umab (fully human)."),
]

ELIMINATION_METHODS = [
    {"id": "negation_flip", "name": "1. Negation-Flip Method", "best_for": "NOT / EXCEPT / INCORRECT / FALSE stems",
     "steps": ["Circle the polarity word before reading options.", "Rewrite the stem mentally as a TRUE/FALSE test.", "Label EVERY option T or F independently — never stop at the first true fact.", "Select the single odd-polarity option."]},
    {"id": "two_true_one_false", "name": "2. 2-True / 1-False Shortcut", "best_for": "'All of the above', 'None of the above', 'Both A and B'",
     "steps": ["For 'All of the above': 1 certain FALSE kills it; 2 certain TRUE strongly support it (still verify the 3rd).", "For 'None of the above': recall the true fact positively and disprove A–C.", "For 'Both A and B': test statement A and B separately; 1 false kills 'Both'."]},
    {"id": "inn_lookalike_guard", "name": "3. INN Stem & Look-Alike Guard", "best_for": "Drug classification, mechanism & same-class distractors",
     "steps": ["Use the INN suffix (-olol, -pril, -dipine, -caine, -sartan) to bucket classes fast.", "Immediately check known multi-class / decoy traps (-azole across 4+ classes; nystatin ≠ HMG-CoA statin).", "Narrow to intra-class subtype (e.g., β1-selective vs non-selective, ester vs amide, prodrug vs active)."]},
    {"id": "patient_context_veto", "name": "4. Patient-Context Contraindication Filter", "best_for": "Clinical vignettes with comorbidities or special populations",
     "steps": ["List every patient qualifier (age, pregnancy, asthma, CKD, liver disease, shock, allergy).", "Eliminate any option violating even ONE safety constraint (e.g., aspirin + asthma, ACEi + pregnancy, propofol + shock).", "Compare surviving safe options for first-line efficacy."]},
    {"id": "route_dosage_excipient", "name": "5. Route / Dosage-Form / Excipient Match", "best_for": "Pharmaceutics, stability, compounding & bioavailability MCQs",
     "steps": ["Match dosage form base/emulsifier polarity (hydrophilic ointment = o/w + SLS vs white/hydrophilic petrolatum = non-washable).", "Check sterilization heat stability (autoclave = moist heat/denaturation vs hot air = dry/oxidation vs filtration = thermolabile).", "Verify route-specific barriers (first-pass metabolism, BBB entry, pH/acid stability)."]},
    {"id": "dimensional_unit_check", "name": "6. Dimensional & 10× Unit Sanity Check", "best_for": "Dosing, % w/v, ratio solutions (1:N), pharmacokinetics",
     "steps": ["Write units next to EVERY number (mg, g, mL, L, m²).", "Convert ratio/percent to g per 100 mL (or mg/mL) first, then scale to requested volume.", "Check 10×/1000× distractors and confirm answer magnitude makes clinical sense (e.g., 1:1000 lidocaine in 30 mL = 30 mg, NOT 30 g)."]},
    {"id": "act_schedule_boundary", "name": "7. Act / Schedule / Year Boundary Check", "best_for": "Pharmaceutical jurisprudence & regulatory MCQs",
     "steps": ["Separate the Act year from its Rules year (Drugs & Cosmetics Act 1940 vs Rules 1945).", "Pair exact Schedule letter with its operational control (H/H1/X prescription & retention, M GMP, Y clinical trials, P shelf-life).", "Verify whether recent statutory amendments affect older PYQ keys."]},
]

SUBJECT_CHEAT_CARDS = [
    {"subject": "Pharmacology", "checks": ["Polarity: agonist vs antagonist, inducer vs inhibitor, ↑ vs ↓ effect.", "Same-class swap: β1-selective vs non-selective, K+-wasting vs K+-sparing, tertiary vs quaternary.", "Signature ADR veto: hydralazine→lupus, methyldopa→hemolytic anemia, ACEi→cough/hyperkalemia/pregnancy.", "Special populations: CKD-safe (doxycycline, ceftriaxone), liver-safe BZDs (LOT)."]},
    {"subject": "Pharmaceutics", "checks": ["Water-washable (o/w, SLS) vs absorption (w/o) vs hydrocarbon bases.", "Moist heat (protein denaturation, 121°C/15 psi) vs dry heat (oxidation, 160°C/2 hr) vs sterile filtration.", "Tablet defects: air/dry→capping; moisture/punch→sticking/picking; dye→mottling.", "Always scale % w/v (g/100 mL) and ratio (1:N) to the EXACT requested volume."]},
    {"subject": "Pharmacognosy", "checks": ["Keep 4 fields distinct: Biological source, Family, Part used, Chemical class/constituent.", "Alkaloid traps: True vs Proto (colchicine/ephedrine) vs Pseudo (caffeine).", "Family look-alikes: Cinchona/Ipecac (Rubiaceae) vs Senna (Leguminosae) vs Belladonna/Datura (Solanaceae).", "Match diagnostic chemical test (Vitali-Morin, Murexide, Keller-Kiliani, Borntrager, Dragendorff)."]},
    {"subject": "Pharmaceutical Chemistry", "checks": ["Identify heterocycle/ring nucleus separately from therapeutic action.", "Check titration family: acid-base, redox, precipitation (Volhard/Mohr/Fajans), complexometry (EDTA), non-aqueous.", "SAR / prodrug check: active vs ester prodrug (-pril → -prilat), acid stability.", "Distinguish optical spectroscopy (UV/IR/Fluorimetry) from wet volumetric titrimetry."]},
    {"subject": "Pharmacy Law & Ethics", "checks": ["Act year vs Rules year: D&C 1940/1945, Pharmacy 1948, DMT 1954, NDPS 1985.", "Verify Schedule letter + exact rule (Schedule X: lock & key + duplicate Rx retained 2 yrs; H1 register 3 yrs — verify current rules).", "Form numbers: retail vs wholesale licence, manufacturing forms.", "Flag older pre-amendment keys as needing verification."]},
    {"subject": "Hospital & Clinical Pharmacy", "checks": ["Inventory: ABC = Annual value, VED = Criticality, FEFO = Earliest expiry first.", "Inpatient distribution: Unit Dose = safest medication-error control.", "Cold chain (2–8°C vaccines/insulin): never freeze freeze-sensitive toxoids; check VVM.", "BMWM colours: Yellow (anatomical/expired drugs), Red (contaminated plastics), White (sharps), Blue (glassware)."]},
    {"subject": "Biochemistry & Microbiology", "checks": ["Vitamin deficiency traps: B1 beriberi, B2 cheilosis, B3 pellagra, B5 burning feet, B6 INH neuropathy, B12 megaloblastic + neuro.", "Gram stain order: Crystal violet → Iodine → Alcohol → Safranin.", "Sterilization biological indicators: Geobacillus stearothermophilus (autoclave), Bacillus atrophaeus (dry heat/EtO).", "Check enzyme/pathway compartment (glycolysis = cytosol; TCA/β-ox = mitochondria)."]},
]


# =============================================================================
# Match-the-Following (MTF) Parser & Elimination Math Engine
# =============================================================================
RX_MTF_STEM_BROAD = re.compile(
    r"(match\s+(?:the\s+)?(?:following|list|column|group|pair|item)|"
    r"list\s*[-– ]?i\b.*list\s*[-– ]?(?:ii|2)\b|"
    r"column\s*[-– ]?(?:i|1|a)\b.*column\s*[-– ]?(?:ii|2|b)\b|"
    r"group\s*[-– ]?(?:i|1|a)\b.*group\s*[-– ]?(?:ii|2|b)\b|"
    r"(?:incorrectly|not\s+correctly|wrongly)\s+matched)",
    re.I | re.S,
)
RX_MTF_INVERSION = re.compile(
    r"((?:not\s+correctly|incorrectly|wrongly|mis)\s*[- ]?matched|"
    r"incorrect\s+(?:match|pair)|which\s+pair\s+is\s+(?:not\s+correct|incorrect))",
    re.I,
)
RX_MTF_PAIR = re.compile(
    r"(?:^|[,;&\s]|and\s+)"
    r"(?:\(?\s*(P|Q|R|S|T|IV|III|II|I|V|iv|iii|ii|i|v|[1-5]|[A-Ea-e])\s*\)?)"
    r"\s*(?:[-–—:=]\s*|\(\s*|\[\s*|\s+\(\s*)"
    r"(?:\(\s*|\[\s*)?"
    r"(IV|III|II|I|V|iv|iii|ii|i|v|[1-5]|[A-Za-z]{1,2})"
    r"(?:\s*[\)\]])?",
)
RX_MTF_POS_TOKEN = re.compile(r"\(\s*(IV|III|II|I|V|iv|iii|ii|i|v|[1-5]|[A-Ea-e])\s*\)")

MTF_ARCHETYPES = [
    ("drug_moa_class", "Drug \u2013 MOA / Class", re.compile(r"\b(agonist|antagonist|inhibitor|blocker|receptor|mechanism|class|beta|ace|nsaid|antibiotic|opioid|cholinergic|adrenergic|diuretic|statin|enzyme)\b", re.I)),
    ("analysis_instrumentation", "Analysis / Instrumentation", re.compile(r"\b(chromatograph|hplc|glc|tlc|spectro|uv|ir\b|nmr|mass|titration|indicator|wavelength|fluorim|potentiom|electrode|absorbance|column|detector)\b", re.I)),
    ("disease_test_doc", "Disease / Test / DOC", re.compile(r"\b(disease|syndrome|fever|malaria|tb\b|tuberculosis|cancer|tumor|test\b|diagnosis|deficiency|vitamin|hormone|diabetes|hypertension|asthma|ulcer|anemia)\b", re.I)),
    ("dosage_excipient_equip", "Dosage Form / Excipient / Equipment", re.compile(r"\b(tablet|capsule|ointment|emulsion|suspension|syrup|suppository|binder|disintegrant|lubricant|preservative|emulsifier|surfactant|coating|mill\b|dryer|autoclave|filter|steriliz|packaging|glass|hlb|viscosity)\b", re.I)),
    ("pharmacognosy_plant", "Pharmacognosy / Plant \u2013 Family", re.compile(r"\b(alkaloid|glycoside|family|plant|crude|source|leaf|leaves|bark|root|rhizome|seed|oil|tannin|resin|gum|saponin|senna|cinchona|digitalis|belladonna|opium|ergot|rauwolfia|vinca|clove|ginger)\b", re.I)),
    ("law_schedule_act", "Law / Schedule / Act", re.compile(r"\b(schedule|act\b|rules?\b|form\s+\d|patent|ndps|pharmacy\s+act|cosmetics|narcotic|inspector|dtab|pci|section|year|licence|license)\b", re.I)),
    ("antidote_toxicity", "Antidote / Toxicity / Poisoning", re.compile(r"\b(antidote|poison|toxic|overdose|chelat|atropine|naloxone|flumazenil|protamine|dimercaprol|edta|desferrioxamine|penicillamine|methylene\s+blue|cyanide|lead|mercury|arsenic|organophosph)\b", re.I)),
]


def _classify_notation(sample_a, mode):
    if mode == "positional":
        return "Parenthesized / Positional"
    t = sample_a.strip()
    if re.search(r"\([A-Za-z0-9]+\)", t) or re.search(r"\[[A-Za-z0-9]+\]", t):
        return "Parenthesized / Positional"
    if re.search(r"\bP\s*[-–:=]\s*\w", t):
        return "P-1 / Q-2"
    if re.search(r"\b1\s*[-–:=]\s*[A-Za-z]", t):
        return "1-a / 2-b"
    if re.search(r"\b[A-D]\s*[-–:=]\s*(?:i|ii|iii|iv|v)\b", t, re.I):
        return "A-i / B-ii"
    if re.search(r"\b(?:i|ii|iii|iv|v)\s*[-–:=]\s*[A-Ea-e]\b", t, re.I):
        return "i-E / ii-D"
    return "Other / Mixed"


def parse_mtf_option(text):
    """Parse a Match-the-Following option string into ({KEY: VAL}, mode) or (None, None)."""
    raw = (text or "").strip()
    if not raw or len(raw) > 85:
        return None, None
    # Strip leading option label echo like "(a)A-I..." or "(b) ..."
    cleaned = re.sub(r"^\([a-dA-D]\)\s*", "", raw)
    cleaned = cleaned.replace("\u2013", "-").replace("\u2014", "-").replace(";", ",")

    # Check positional tuple first: e.g. "(iii) (v) (i) (ii)"
    if re.fullmatch(r"(?:\s*\(\s*(?:IV|III|II|I|V|iv|iii|ii|i|v|[1-5]|[A-Ea-e])\s*\)\s*[,; ]*){3,5}", cleaned):
        toks = RX_MTF_POS_TOKEN.findall(cleaned)
        if 3 <= len(toks) <= 5:
            return {str(i + 1): tok.upper() for i, tok in enumerate(toks)}, "positional"

    # Explicit key-value pairs (handles P-2, Q-1 / 1-(iii), 2-(ii) / P(II), Q(I) / 1-[T], 2-[P] / a-3; b-1)
    pairs = {}
    # Special case: OCR dropped first key e.g. "iv, B-iii, C-ii, D-I"
    if re.match(r"^(?:iv|iii|ii|i|v|[1-5])\s*,\s*B\s*[-:=]", cleaned, re.I):
        first = re.match(r"^([A-Za-z0-9]+)\s*,", cleaned).group(1)
        cleaned = "A-" + cleaned
    for m in RX_MTF_PAIR.finditer(cleaned):
        k = m.group(1).upper()
        v = m.group(2).upper()
        pairs[k] = v
    if 3 <= len(pairs) <= 5:
        # Reject bogus prose matches where a key equals a value across all pairs like words
        return pairs, "kv"
    return None, None


def _pick_mtf_drills(rows, limit=25):
    clean_exp = [r["id"] for r in rows if is_clean_drillable(r) and (r.get("explanation") or "").strip()]
    clean_any = [r["id"] for r in rows if is_clean_drillable(r)]
    non_km = [r["id"] for r in rows if "KEY_MISMATCH" not in (r.get("flags") or []) and r.get("answer") in ("A", "B", "C", "D")]
    any_hist = [r["id"] for r in rows]
    seen, out = set(), []
    for bucket in (clean_exp, clean_any, non_km, any_hist):
        for qid in bucket:
            if qid not in seen:
                seen.add(qid)
                out.append(qid)
                if len(out) >= limit:
                    return out
    return out


# =============================================================================
# Pharmacy Formulas, Dose Calculations & D&C Schedules Rapid-Drill Builder
# =============================================================================
FORMULA_FAMILIES = [
    (
        "pharmacokinetics",
        "Pharmacokinetics (t\u00bd, Vd, Cl, LD, MD & Order)",
        "t\u00bd = 0.693 / ke = (0.693 \u00d7 Vd) / Cl   |   LD = (Css \u00d7 Vd) / F   |   MD = (Css \u00d7 Cl \u00d7 \u03c4) / F",
        "ke = elimination rate constant (h\u207b\u00b9), Vd = volume of distribution (L), Cl = clearance (L/h), F = bioavailability (fraction 0\u20131), \u03c4 = dosing interval (h). Zero-order: t\u00bd = C0 / (2k0) (dose-dependent); First-order: t\u00bd = 0.693 / k (constant).",
        "Keep Vd & Cl units identical (L vs mL, h vs min)! For steady state, ~4\u20135 t\u00bd achieves >94\u201397% Css. Always use F as a decimal fraction (e.g., 50% = 0.5), never 50.",
        re.compile(r"(half[- ]?life|t\s*1\s*/\s*2|t\u00bd|volume\s+of\s+distribution|\bvd\b|\bclearance\b|loading\s+dose|maintenance\s+dose|steady[- ]?state|first[- ]?order\s+kinetics|zero[- ]?order\s+kinetics|elimination\s+rate\s+constant|0\.693|bioavailability|\bauc\b|cmax|tmax)", re.I),
    ),
    (
        "dose_conc_meq",
        "Dose, Concentration, % w/v, mEq & Osmolarity",
        "% w/v = g / 100 mL   |   1% = 10 mg/mL   |   mEq = (mg \u00d7 valence) / MW   |   mOsm/L = (g/L \u00d7 species) / MW \u00d7 1000",
        "1:N ratio = 1 g in N mL (e.g., 1:1000 = 1 mg/mL). mg = weight in mg; MW = molecular/formula weight; valence = ionic charge (Na+=1, Ca2+=2). species = number of dissociated ions (NaCl=2, CaCl2=3, dextrose=1).",
        "1000\u00d7 trap: g vs mg vs mcg! Remember 1:1000 lidocaine in 30 mL = 30 mg (NOT 30 g). For molarity vs normality: N = M \u00d7 equivalence factor (n-factor).",
        re.compile(r"(%\s*w/v|%\s*v/v|%\s*w/w|\bmeq\b|milliequivalent|osmolarit|osmolalit|\bmosm\b|\bmolarity\b|\bnormality\b|1\s*:\s*1000|1\s*:\s*10000|1\s*:\s*500|\bmg/ml\b|\bmg/kg\b|\bdrip\s+rate\b|\binfusion\s+rate\b)", re.I),
    ),
    (
        "dissolution_stability",
        "Dissolution, Diffusion & Stability (Arrhenius / t90)",
        "dm/dt = (D\u00b7A\u00b7(Cs\u2212C)) / h   |   J = \u2212D\u00b7(dC/dx)   |   k = A\u00b7e^(\u2212Ea/RT)   |   t90 = 0.105 / k  (1st-order)",
        "Noyes\u2013Whitney: D = diffusion coeff., A = surface area, Cs = saturation solubility, h = diffusion layer thickness. Arrhenius: Ea = activation energy, R = 8.314 J/mol\u00b7K (or 1.987 cal/mol\u00b7K), T = Kelvin (\u00b0C + 273.15). Zero-order shelf-life: t90 = 0.1\u00b7C0 / k0.",
        "Always convert temperature to Kelvin in Arrhenius! Match R units with Ea (cal vs J). Watch t90 (10% loss = 0.105/k) vs t50 (0.693/k) — never confuse them.",
        re.compile(r"(noyes[- ]?whitney|fick.?s\s+(?:first\s+)?law|arrhenius|shelf[- ]?life|\bt90\b|\bt\s*90\b|activation\s+energy|dissolution\s+rate|rate\s+of\s+diffusion|accelerated\s+stability|higuchi|korsmeyer|zero[- ]?order\s+reaction)", re.I),
    ),
    (
        "isotonicity",
        "Isotonicity & Freezing Point Depression",
        "Isotonic NaCl = 0.9% w/v   |   \u0394Tf (blood/tears) = \u22120.52\u00b0C   |   W = (0.52 \u2212 a) / b   |   V = w \u00d7 E \u00d7 111.1",
        "a = \u0394Tf of 1% w/v drug \u00d7 conc (%); b = \u0394Tf of 1% w/v adjusting substance (NaCl = 0.576\u00b0C, boric acid = 0.29\u00b0C). E = NaCl equivalent (g NaCl producing same osmotic effect as 1 g drug). White\u2013Vincent: V = isotonic water volume (mL) for w g drug.",
        "Do NOT forget the sign/constant: 0.52\u00b0C (NOT 0.052\u00b0C) and 111.1 (= 100 / 0.9). Watch osmotic vs isotonic (0.9% NaCl = 5% w/v dextrose \u2248 290\u2013308 mOsm/L).",
        re.compile(r"(isotonic|hypertonic|hypotonic|freezing\s+point\s+depression|\b0\.52\b|white[- ]?vincent|sprowl|sodium\s+chloride\s+equivalent|\be[- ]?value\b|0\.9%\s*(?:w/v)?\s*nacl|cryoscopic|tonicity|hemolysis\s+method|boric\s+acid\s+equivalent)", re.I),
    ),
    (
        "hlb_stokes",
        "HLB, Emulsions & Stokes' Law",
        "HLB (Griffin): Antifoam 1\u20133 | W/O 3\u20136 | Wetting 7\u20139 | O/W 8\u201316 | Detergent 13\u201315 | Solubilizer 15\u201318   |   v = d\u00b2(\u03c1s\u2212\u03c1l)g / 18\u03b7",
        "HLBmix = fA\u00b7HLBA + fB\u00b7HLBB (f = weight fraction, fA+fB=1). Stokes: v = terminal sedimentation velocity, d = particle diameter (cm), \u03c1s/\u03c1l = particle/liquid density, g = gravity, \u03b7 = viscosity (poise). Also HLB = 20(1 \u2212 S/A) for esters.",
        "In Stokes' law, diameter is SQUARED (halving d cuts sedimentation 4\u00d7!) and uses radius? If written with r: v = 2r\u00b2(\u03c1s\u2212\u03c1l)g / 9\u03b7 (never mix d and 9\u03b7!). On HLB, lower = lipophilic (Span), higher = hydrophilic (Tween).",
        re.compile(r"(\bhlb\b|hydrophilic[- ]?lipophilic|stokes.?s?\s+law|griffin|sedimentation\s+(?:rate|velocity|volume)|creaming|flocculat|emulsifying\s+agent|w/o\s+emulsion|o/w\s+emulsion|\bspan\s*\d|\btween\s*\d|saponification\s+value)", re.I),
    ),
    (
        "henderson_buffers",
        "Henderson\u2013Hasselbalch & Buffers",
        "Acid: pH = pKa + log([A\u207b]/[HA])   |   Base: pH = pKa + log([B]/[BH\u207a])   |   \u03b2 = 2.303\u00b7C\u00b7(Ka[H\u207a]) / (Ka+[H\u207a])\u00b2",
        "When [Salt] = [Acid] (or [B] = [BH+]), log(1) = 0 \u2192 pH = pKa (50% ionized, max buffer capacity \u03b2max = 0.576\u00b7C). Van Slyke buffer capacity \u03b2 = \u0394B / \u0394pH.",
        "Classic inversion trap: Weak ACID is unionized (lipid-soluble) in acidic pH (pH < pKa); weak BASE is unionized in alkaline pH (pH > pKa). Check whether pKa or pKb is given!",
        re.compile(r"(henderson[- ]?hasselbalch|buffer\s+capacity|van\s+slyke|\bpka\b|\bpkb\b|buffer\s+equation|buffer\s+index|percent\s+ioniz|degree\s+of\s+ionization|unionized|ph\s+partition|pH\s*=\s*pKa)", re.I),
    ),
    (
        "pediatric_doses",
        "Pediatric Dose Rules (Young / Dilling / Clark / Fried / BSA)",
        "Young: [Age(y)/(Age+12)]\u00d7AD | Dilling: [Age(y)/20]\u00d7AD | Clark: [Wt(lb)/150]\u00d7AD | Fried: [Age(mo)/150]\u00d7AD | BSA: [BSA(m\u00b2)/1.73]\u00d7AD",
        "AD = Adult Dose; Young's rule = 1\u201312 yrs; Dilling's rule = 4\u201320 yrs; Fried's rule = infants (<1\u20132 yrs, age in MONTHS!); Clark's rule uses weight in POUNDS (1 kg \u2248 2.2 lb). Normal adult BSA = 1.73 m\u00b2.",
        "Denominator & unit swaps! Young uses +12 (NOT 20), Clark uses 150 lb (NOT kg!), Fried uses MONTHS / 150 (NOT years!). Watch 1.73 m\u00b2 vs 1.75 m\u00b2.",
        re.compile(r"(young.?s\s+rule|young.?s\s+formula|dilling.?s|clark.?s\s+rule|clark.?s\s+formula|fried.?s\s+rule|cowling.?s|bastedo|body\s+surface\s+area|\bbsa\b|pediatric\s+dose|child\s+dose|infant\s+dose|1\.73\s*m)", re.I),
    ),
    (
        "alligation_proof",
        "Alligation & Proof Spirit",
        "Parts High = (Target \u2212 Low)   |   Parts Low = (High \u2212 Target)   |   Proof = (% v/v \u00d7 1.753) \u2212 100   (57.1% v/v = 100\u00b0 Proof)",
        "Alligation alternate gives the ratio of stronger:weaker preparations to achieve a target strength (always High > Target > Low). Indian/British Proof Spirit = 57.1% v/v ethanol (49.28% w/w) = 100\u00b0 proof. Over-proof (OP) = above 57.1%; Under-proof (UP) = below 57.1%.",
        "Check ratio order carefully (Stronger : Weaker, NOT swapped!). Convert % v/v to proof degrees using 1.753 (100/57.1). Note US proof differs (2 \u00d7 % v/v) \u2014 Indian exams use British 57.1% v/v!",
        re.compile(r"(alligation|proof\s+spirit|over[- ]?proof|under[- ]?proof|57\.1\s*%|1\.753|allegation|90%\s+alcohol|dilut\w+.*alcohol|stronger.*weaker)", re.I),
    ),
]

SCHEDULES_AND_ACTS = [
    (
        "schedule_c_c1",
        "Schedule C & C1",
        "Biological & Special Products",
        "Schedule C: parenteral biological/immunological products (sera, vaccines, toxins, insulin, antibiotics for injection). Schedule C1: other special products (non-parenteral, e.g., liver extract, vitamins, hormones, digitalis).",
        "Confusion trap: C = biological/special PARENTERALS (tested strictly for sterility); C1 = NON-parenteral special products. Do not confuse with Schedule O (disinfectants).",
        re.compile(r"\bschedule\s*[- ]?c\s*1?\b", re.I),
    ),
    (
        "schedule_g",
        "Schedule G",
        "Caution: Take Under Medical Supervision",
        "Requires boxed red caution label: 'CAUTION: It is dangerous to take this preparation except under medical supervision.' Includes selected hypoglycemics, antihistamines, anticancer, and hormone preparations.",
        "Compare G vs H carefully: G = 'under medical supervision' warning (no Rx-retention rule like H1/X); H = 'sold by retail on prescription of RMP only'.",
        re.compile(r"\bschedule\s*[- ]?g\b", re.I),
    ),
    (
        "schedule_h_h1",
        "Schedule H & H1",
        "Prescription-Only Drugs & Strict Antibiotic Register",
        "Schedule H: sold by retail ONLY against prescription of a Registered Medical Practitioner (RMP) with 'NRx'/'Rx' red warning. Schedule H1 (2013 amendment): stricter list of 46 drugs (3rd/4th-gen antibiotics, anti-TB, habit-forming) requiring a SEPARATE register (patient, prescriber, drug, quantity) retained for 3 years.",
        "TOP EXAM TRAP: H1 separate register = retained 3 YEARS; Schedule X duplicate Rx = retained 2 YEARS! Check label warning: 'Schedule H1 Prescription Drug \u2014 Caution' in red border.",
        re.compile(r"\bschedule\s*[- ]?h\s*1?\b", re.I),
    ),
    (
        "schedule_j",
        "Schedule J",
        "Incurable Diseases (No Claim Permitted)",
        "Lists diseases and ailments (e.g., AIDS, cancer, diabetes, blindness, cataract, baldness, asthma — verify current Schedule J list) which a drug may NOT purport or claim to prevent, cure, or mitigate.",
        "Don't confuse Schedule J (banned disease-cure claims under D&C Rules) with DMR Act 1954 (objectionable advertisements). Both restrict exaggerated claims.",
        re.compile(r"\bschedule\s*[- ]?j\b", re.I),
    ),
    (
        "schedule_m",
        "Schedule M",
        "GMP (Good Manufacturing Practices) Requirements",
        "Specifies Good Manufacturing Practices (premises, plant, equipment, HVAC, water systems, quality control, documentation) for pharmaceutical manufacturing. Sub-schedules: M1 = Homeopathic, M2 = Cosmetics, M3 = Medical devices (legacy).",
        "Easy swap: M = GMP for drugs; N = minimum equipment for running a PHARMACY (retail); Y = clinical trials. Watch Revised Schedule M updates for exam currency.",
        re.compile(r"\bschedule\s*[- ]?m\s*[123]?\b", re.I),
    ),
    (
        "schedule_n",
        "Schedule N",
        "Minimum Equipment for a Pharmacy",
        "Lists minimum equipment, apparatus, reference books, and facilities required for the efficient running of a retail/compounding pharmacy.",
        "Frequently swapped with Schedule M (manufacturing GMP) — memory hook: 'N = Neighbourhood Pharmacy equipment; M = Manufacturing GMP'.",
        re.compile(r"\bschedule\s*[- ]?n\b", re.I),
    ),
    (
        "schedule_o",
        "Schedule O",
        "Standards for Disinfectant Fluids",
        "Prescribes standards and testing requirements (e.g., Rideal\u2013Walker coefficient, Chick\u2013Martin test) for black and white disinfectant fluids.",
        "Link directly to RW coefficient! Do not confuse with Schedule F/F1 (blood banks/vaccines) or Schedule Q (cosmetic colours).",
        re.compile(r"\bschedule\s*[- ]?o\b", re.I),
    ),
    (
        "schedule_p",
        "Schedule P",
        "Life Period (Shelf-Life) & Storage Conditions",
        "Specifies the life period (expiry duration in months/years) and required storage conditions (e.g., well-closed, light-resistant, cool 2\u20138\u00b0C) for listed drugs. Schedule P1 covers pack sizes.",
        "Memory hook: 'P = Period (shelf-life) & P1 = Pack size'. Watch cold storage definitions (Cold = 2\u20138\u00b0C; Cool = 8\u201325\u00b0C; Room = 15\u201330\u00b0C).",
        re.compile(r"\bschedule\s*[- ]?p\s*1?\b", re.I),
    ),
    (
        "schedule_x",
        "Schedule X",
        "Psychotropic & Habit-Forming Drugs (Lock & Key)",
        "Highest retail control in D&C Rules: red 'XRx' warning, stored under LOCK AND KEY separately, supplied ONLY against DUPLICATE prescription from RMP (retained by chemist for 2 YEARS), separate supply register.",
        "Retention trap: Schedule X = 2 years (duplicate Rx); Schedule H1 = 3 years (separate register). Verify current gazette list before citing individual drug examples.",
        re.compile(r"\bschedule\s*[- ]?x\b", re.I),
    ),
    (
        "schedule_y",
        "Schedule Y",
        "Clinical Trials & New Drug Approval Requirements",
        "Legacy D&C Rules schedule governing clinical trials (Phase I\u2013IV), animal toxicity, Ethics Committee, informed consent, and new-drug import/manufacture data (largely replaced/superseded operationally by New Drugs & Clinical Trials Rules 2019 — verify updates).",
        "Older PYQs ask 'Schedule Y = Clinical Trials'; modern updates also test NDCT Rules 2019. Always check the question year context.",
        re.compile(r"\bschedule\s*[- ]?y\b", re.I),
    ),
    (
        "dc_forms",
        "Forms 19\u201328",
        "Key D&C Licence Application & Grant Forms",
        "Form 19 = Application for retail/wholesale drug sale licence (non-C/C1/X). Form 20 = Retail licence (general); 20B = Wholesale licence (general). Form 21 = Retail (Sch C/C1); 21B = Wholesale (Sch C/C1). Form 24/25 = Mfg application/grant (non-C/C1); Form 28 = Mfg grant (Sch C/C1/X).",
        "Classic letter trap: 'B' suffix = WHOLESALE (20B/21B); no 'B' = RETAIL (20/21). 20/21 = sale; 24/25/28 = manufacture. Restricted licence = 20A/21A.",
        re.compile(r"\bform\s*(?:no\.?\s*)?(?:19|20[a-g]?|21[a-g]?|24[a-f]?|25[a-f]?|27|28[a-f]?)\b", re.I),
    ),
    (
        "core_acts",
        "Core Acts",
        "Pharmacy Act 1948, D&C 1940, NDPS 1985, DMR 1954, MTP, DPCO",
        "D&C Act 1940 (Rules 1945) — drug quality/import/mfg/sale; Pharmacy Act 1948 — PCI & pharmacy education/registration; DMR (Objectionable Ads) Act 1954 — magic remedies; NDPS Act 1985 — narcotic/psychotropic control; MTP Act 1971 (amended 2021); DPCO (price control under Essential Commodities Act 1955).",
        "Year traps! D&C ACT = 1940 vs RULES = 1945; Pharmacy Act = 1948 (NOT 1940); DMT/M&TP Excise Act = 1955 vs DMR Magic Remedies = 1954; NDPS = 1985.",
        re.compile(r"\b(pharmacy\s+act|drugs?\s+and\s+cosmetics\s+act|d\s*&\s*c\s+act|ndps\s+act|narcotic\s+drugs\s+and\s+psychotropic|magic\s+remedies|objectionable\s+advertisement|mtp\s+act|medical\s+termination\s+of\s+pregnancy|\bdpco\b|drug\s+price\s+control|essential\s+commodities)\b", re.I),
    ),
]


def build_formula_schedule_sheet(hist):
    N = len(hist)
    formulas = []
    for fid, title, eq, vars_txt, trap, rx in FORMULA_FAMILIES:
        matches = [
            r for r in hist
            if rx.search((r.get("question") or "") + " " + (r.get("explanation") or "")[:240])
        ]
        formulas.append({
            "id": fid,
            "title": title,
            "equation": eq,
            "variables": vars_txt,
            "unit_trap": trap,
            "pyq_count": len(matches),
            "drill_ids": _pick_mtf_drills(matches, 25),
        })

    schedules = []
    for sid, code, title, key_rule, trap, rx in SCHEDULES_AND_ACTS:
        matches = [
            r for r in hist
            if rx.search((r.get("question") or "") + " " + (r.get("explanation") or "")[:240])
        ]
        schedules.append({
            "id": sid,
            "code": code,
            "title": title,
            "key_rule": key_rule,
            "exam_trap": trap,
            "pyq_count": len(matches),
            "drill_ids": _pick_mtf_drills(matches, 25),
        })

    return {
        "denominator": N,
        "excluded_practice_sets": 8801,
        "formulas": formulas,
        "schedules_and_acts": schedules,
    }


def build_match_the_following(hist):
    import itertools
    import collections

    N = len(hist)
    mtf_rows = []
    parsed_items = []  # (row, {opt_letter: dict}, keys, notation)
    inv_rows = []

    for r in hist:
        q = r.get("question") or ""
        is_stem = bool(RX_MTF_STEM_BROAD.search(q))
        parsed_opts = {}
        modes = set()
        for k in "ABCD":
            d, md = parse_mtf_option(r.get(k) or "")
            if d:
                parsed_opts[k] = d
                modes.add(md)
        all4_parsed = (
            len(parsed_opts) == 4
            and len({tuple(sorted(parsed_opts[k].keys())) for k in "ABCD"}) == 1
        )
        # Require either MTF stem or valid 4-option matrix (avoids prose false positives)
        if not is_stem and not all4_parsed:
            continue
        # Avoid pure non-match prose like "Right to freedom : Articles 19-22" unless stem really says match
        if is_stem and not all4_parsed and re.search(r"match\s+stick|match\s+box|cricket\s+match", q, re.I):
            continue
        mtf_rows.append(r)
        if RX_MTF_INVERSION.search(q):
            inv_rows.append(r)
        if all4_parsed and r.get("answer") in ("A", "B", "C", "D"):
            keys = sorted(parsed_opts["A"].keys())
            mode = "positional" if "positional" in modes else "kv"
            notation = _classify_notation(r.get("A") or "", mode)
            parsed_items.append((r, parsed_opts, keys, notation))

    # Elimination math over parsed matrices
    P = len(parsed_items)
    golden_rows = []
    one_anchor_100 = 0
    one_anchor_ge2 = 0
    rand_1pair_elim_sum = 0.0
    best_1pair_elim_sum = 0.0
    two_anchor_100 = 0
    any_2pair_solve_sum = 0.0
    asym_rows = []
    swap_rows = []
    notation_counts = collections.Counter()

    for r, M, keys, notation in parsed_items:
        notation_counts[notation] += 1
        ans = r["answer"]
        wrongs = [L for L in "ABCD" if L != ans]

        # Asymmetric 4x5 decoy (more distinct Column II values across options than Column I keys)
        all_vals = set()
        for L in "ABCD":
            all_vals.update(M[L].values())
        if len(all_vals) > len(keys):
            asym_rows.append(r)

        # Swap-pair twin (at least one wrong option agrees on N-2 keys, swaps the remaining 2)
        is_swap = False
        for w in wrongs:
            diffs = [k for k in keys if M[w][k] != M[ans][k]]
            if len(diffs) == 2:
                k1, k2 = diffs
                if M[w][k1] == M[ans][k2] and M[w][k2] == M[ans][k1]:
                    is_swap = True
                    break
        if is_swap:
            swap_rows.append(r)

        # Golden column & 1-anchor stats
        has_golden = any(len({M[L][k] for L in "ABCD"}) == 4 for k in keys)
        if has_golden:
            golden_rows.append(r)

        elims_per_key = []
        for k in keys:
            elim = sum(1 for w in wrongs if M[w][k] != M[ans][k])
            elims_per_key.append(elim)
        best_elim = max(elims_per_key)
        best_1pair_elim_sum += best_elim
        rand_1pair_elim_sum += (sum(elims_per_key) / len(elims_per_key))
        if best_elim == 3:
            one_anchor_100 += 1
        if best_elim >= 2:
            one_anchor_ge2 += 1

        # 2-anchor stats
        combos = list(itertools.combinations(keys, 2))
        if combos:
            solved_combos = 0
            for k1, k2 in combos:
                elim2 = sum(1 for w in wrongs if M[w][k1] != M[ans][k1] or M[w][k2] != M[ans][k2])
                if elim2 == 3:
                    solved_combos += 1
            if solved_combos > 0:
                two_anchor_100 += 1
            any_2pair_solve_sum += (solved_combos / len(combos))

    def _pct(num, den):
        return round(100.0 * num / den, 1) if den else 0.0

    # Exam breakdown
    by_ef_tot = collections.Counter(r["exam_folder"] for r in hist)
    by_ef_mtf = collections.defaultdict(list)
    for r in mtf_rows:
        by_ef_mtf[r["exam_folder"]].append(r)
    exam_breakdown = []
    for ef, rows in sorted(by_ef_mtf.items(), key=lambda x: -len(x[1])):
        et = by_ef_tot[ef]
        short = ef.replace(" PHARMACIST", "").replace(" (DELHI)", "").replace(" (HIMACHAL PRADESH)", "").replace(" (MADHYA PRADESH)", "").replace(" (ODISHA)", "")
        exam_breakdown.append({
            "exam": short,
            "exam_folder": ef,
            "mtf_count": len(rows),
            "exam_total": et,
            "pct": _pct(len(rows), et),
            "drill_ids": _pick_mtf_drills(rows, 25),
        })

    # Trap breakdown (4 requested cards)
    trap_breakdown = [
        {
            "id": "golden_column_instant",
            "title": "Golden Column (1-Pair Instant Solve)",
            "count": len(golden_rows),
            "pct": _pct(len(golden_rows), P),
            "why_it_traps": "Candidates waste 60–90 seconds solving all 4 pairs from top to bottom even when one letter has 4 distinct codes.",
            "counter_move": "Scan the options VERTICALLY first to find the column with 4 different values — solving that ONE pair locks the answer immediately.",
            "drill_ids": _pick_mtf_drills(golden_rows, 25),
        },
        {
            "id": "asymmetric_4x5",
            "title": "Asymmetric 4\u00d75 Decoy Column",
            "count": len(asym_rows),
            "pct": _pct(len(asym_rows), P),
            "why_it_traps": "Column II has 5+ options for 4 items, so process-of-elimination 'leftover matching' fails.",
            "counter_move": "Never assign the last item by default; verify your 1–2 anchor pairs strictly from the options and test the remaining pair explicitly.",
            "drill_ids": _pick_mtf_drills(asym_rows, 25),
        },
        {
            "id": "swap_pair_twin",
            "title": "Swap-Pair Near-Twin Distractor",
            "count": len(swap_rows),
            "pct": _pct(len(swap_rows), P),
            "why_it_traps": "A trap option matches the key on N\u22122 pairs and swaps only the last 2 items, catching candidates who stop after 1–2 easy matches.",
            "counter_move": "When 2 options survive your first anchor, do NOT re-read solved pairs — jump straight to the exact differing pair to break the tie.",
            "drill_ids": _pick_mtf_drills(swap_rows, 25),
        },
        {
            "id": "mismatched_inversion",
            "title": "Mismatched / Incorrectly Matched Inversion",
            "count": len(inv_rows),
            "pct": _pct(len(inv_rows), len(mtf_rows)),
            "why_it_traps": "Stem flips polarity ('NOT correctly matched' / 'incorrectly matched') so 3 pairs are valid and 1 is wrong.",
            "counter_move": "Treat like a NOT/EXCEPT question: mark T/F beside every single pair before selecting the odd false match.",
            "drill_ids": _pick_mtf_drills(inv_rows, 25),
        },
    ]

    # Notation formats
    notation_formats = [
        {"format": fmt, "count": cnt, "pct": _pct(cnt, P)}
        for fmt, cnt in notation_counts.most_common()
    ]

    # Topic archetypes (7 archetypes)
    topic_archetypes = []
    for aid, alabel, arx in MTF_ARCHETYPES:
        matched = [r for r in mtf_rows if arx.search((r.get("question") or "") + " " + (r.get("explanation") or "")[:300])]
        topic_archetypes.append({
            "id": aid,
            "label": alabel,
            "count": len(matched),
            "pct": _pct(len(matched), len(mtf_rows)),
            "drill_ids": _pick_mtf_drills(matched, 25),
        })

    # Dynamic 5-step tackle protocol grounded in mined percentages
    elim_math = {
        "golden_column_count": len(golden_rows),
        "golden_column_pct": _pct(len(golden_rows), P),
        "one_anchor_solves_100_count": one_anchor_100,
        "one_anchor_solves_100_pct": _pct(one_anchor_100, P),
        "one_anchor_elims_ge2_pct": _pct(one_anchor_ge2, P),
        "avg_wrong_eliminated_by_1_pair": round(rand_1pair_elim_sum / P, 2) if P else 0.0,
        "best_anchor_avg_eliminated": round(best_1pair_elim_sum / P, 2) if P else 0.0,
        "two_anchors_solve_100_pct": _pct(two_anchor_100, P),
        "any_two_pairs_avg_solve_pct": round(100.0 * any_2pair_solve_sum / P, 1) if P else 0.0,
    }

    tackle_steps = [
        {
            "step": 1,
            "title": "Scan Options Vertically (NOT Column I Top-to-Bottom)",
            "detail": f"Look down A/B/C/D for each key before solving anything. Check whether Column II has 5+ values ({elim_math['golden_column_pct']}% of parsed MTFs have a Golden Column).",
        },
        {
            "step": 2,
            "title": "Spot the Golden Column (4 Distinct Values)",
            "detail": f"In {elim_math['one_anchor_solves_100_pct']}% of parsed MTFs ({one_anchor_100}/{P}), solving ONE single best pair uniquely locks the answer — eliminating all 3 wrong options instantly.",
        },
        {
            "step": 3,
            "title": "Solve Your Highest-Certainty Anchor First",
            "detail": f"Even ONE random pair eliminates {elim_math['avg_wrong_eliminated_by_1_pair']}/3 wrong options on average (and your best anchor reaches {elim_math['best_anchor_avg_eliminated']}/3; ≥2 wrong eliminated in {elim_math['one_anchor_elims_ge2_pct']}% of matrices).",
        },
        {
            "step": 4,
            "title": "Break Swap-Pair Ties Directly",
            "detail": f"Best 2 anchors solve 100% of {elim_math['two_anchors_solve_100_pct']}% of matrices (any random 2 pairs solve {elim_math['any_two_pairs_avg_solve_pct']}%). In {len(swap_rows)} swap-pair twins, jump straight to the exact 2 differing keys.",
        },
        {
            "step": 5,
            "title": "Watch 4\u00d75 Leftovers & Inversion Stems",
            "detail": f"In {len(asym_rows)} asymmetric 4\u00d75 decoy questions, leftover elimination fails. Also verify polarity in 'incorrectly/not correctly matched' stems ({len(inv_rows)} rows).",
        },
    ]

    return {
        "total_mtf": len(mtf_rows),
        "pct_of_historical": _pct(len(mtf_rows), N),
        "parsed_matrix_count": P,
        "mismatched_inversion_count": len(inv_rows),
        "denominator": N,
        "excluded_practice_sets": 8801,
        "exam_breakdown": exam_breakdown,
        "elimination_math": elim_math,
        "trap_breakdown": trap_breakdown,
        "notation_formats": notation_formats,
        "topic_archetypes": topic_archetypes,
        "tackle_steps": tackle_steps,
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


def is_clean_drillable(r):
    if r.get("flags"):
        return False
    if not (r.get("question") or "").strip():
        return False
    if not all((r.get(k) or "").strip() for k in "ABCD"):
        return False
    return r.get("answer") in ("A", "B", "C", "D")


def main():
    data, sha = load_bank(os.path.join(ROOT, "index.html"))
    prov = json.load(open(os.path.join(ROOT, "data", "provenance.json"), encoding="utf-8"))
    practice_folders = {f["exam_folder"] for f in prov["folders"] if f["record_type"] == "practice_set"}

    hist = [r for r in data if r["exam_folder"] not in practice_folders]
    excluded_practice = len(data) - len(hist)
    N = len(hist)
    assert N == 20812, f"Expected 20812 historical PYQs, got {N}"

    # 1. Exam Fingerprints (8 exams)
    by_ef = {}
    for r in hist:
        by_ef.setdefault(r["exam_folder"], []).append(r)

    exam_fingerprints = []
    for label, folder in FINGERPRINT_EXAMS:
        rows = by_ef.get(folder, [])
        tot = len(rows)
        def pct(pred):
            c = sum(1 for x in rows if pred(x))
            return round(100.0 * c / tot, 1) if tot else 0.0
        exam_fingerprints.append({
            "label": label,
            "exam_folder": folder,
            "total": tot,
            "neg_except_pct": pct(lambda x: bool(RX_NEG_EXCEPT.search(x.get("question") or ""))),
            "all_none_pct": pct(lambda x: bool(RX_ALL_NONE.search(" ".join(x.get(k) or "" for k in "ABCD")))),
            "calc_pct": pct(lambda x: bool(RX_CALC.search(x.get("question") or ""))),
            "match_pct": pct(lambda x: bool(RX_MATCH.search((x.get("question") or "") + " " + " ".join(x.get(k) or "" for k in "ABCD")))),
            "clinical_pct": pct(lambda x: bool(RX_CLINICAL.search(x.get("question") or ""))),
            "law_pct": pct(lambda x: bool(RX_LAW.search(x.get("question") or ""))),
        })

    # 2. Framing Templates (8 templates, up to 40 clean sample IDs)
    framing_templates = []
    for tid, name, rx, how, mistake, safe in TEMPLATES:
        matches = [r for r in hist if rx.search((r.get("question") or "") + (" " + " ".join(r.get(k) or "" for k in "ABCD") if tid in ("match_list", "assertion_reason") else ""))]
        clean_ids = [r["id"] for r in matches if is_clean_drillable(r)]
        # Prefer those with explanations first
        clean_with_exp = [r["id"] for r in matches if is_clean_drillable(r) and (r.get("explanation") or "").strip()]
        pick = (clean_with_exp + [i for i in clean_ids if i not in set(clean_with_exp)])[:40]
        framing_templates.append({
            "id": tid,
            "name": name,
            "count": len(matches),
            "pct": round(100.0 * len(matches) / N, 2),
            "how_examiners_frame_it": how,
            "common_candidate_mistake": mistake,
            "safe_approach": safe,
            "sample_ids": pick,
        })

    # 3. Trap Words (17 categories, up to 50 clean drill IDs)
    trap_words = []
    for tid, label, rx, mech, rule in TRAP_WORDS:
        matches = [r for r in hist if rx.search(r.get("question") or "")]
        clean_with_exp = [r["id"] for r in matches if is_clean_drillable(r) and (r.get("explanation") or "").strip()]
        clean_any = [r["id"] for r in matches if is_clean_drillable(r)]
        seen = set(clean_with_exp)
        pick = (clean_with_exp + [i for i in clean_any if i not in seen])[:50]
        trap_words.append({
            "id": tid,
            "label": label,
            "count": len(matches),
            "pct": round(100.0 * len(matches) / N, 2),
            "trap_mechanism": mech,
            "safe_reaction_rule": rule,
            "drill_ids": pick,
        })

    # 4. Option Structures (3 structures, clean-keyed rates only!)
    option_structures = []
    clean_key_hist = [
        r for r in hist
        if r.get("answer") in ("A", "B", "C", "D")
        and (r.get(r["answer"]) or "").strip()
        and not (set(r.get("flags") or []) & REVIEW_FLAGS)
    ]
    excl_flagged_keys = N - len(clean_key_hist)
    for oid, label, rx, rule_name, rule_summary in OPTION_STRUCTURES:
        present = [r for r in clean_key_hist if any(rx.search(r.get(k) or "") for k in "ABCD")]
        keyed = [r for r in present if rx.search(r.get(r["answer"]) or "")]
        clean_drills = [r["id"] for r in present if is_clean_drillable(r)][:40]
        option_structures.append({
            "id": oid,
            "label": label,
            "present_count": len(present),
            "present_pct": round(100.0 * len(present) / len(clean_key_hist), 2) if clean_key_hist else 0.0,
            "keyed_count": len(keyed),
            "keyed_rate_pct": round(100.0 * len(keyed) / len(present), 1) if present else 0.0,
            "denominator": len(clean_key_hist),
            "excluded_flagged_keys": excl_flagged_keys,
            "decision_rule": rule_name,
            "rule_summary": rule_summary,
            "anti_folklore_note": "Descriptive historical rate only — NEVER pick an option purely because 'All/Both' appeared frequently in past scrapes.",
            "drill_ids": clean_drills,
        })

    # 5. INN Drug Stems (14 groups, up to 40 drill IDs)
    inn_drug_stems = []
    for stem, rx, pclass, mech, trap in INN_STEMS:
        matches = [r for r in hist if rx.search((r.get("question") or "") + " " + " ".join(r.get(k) or "" for k in "ABCD"))]
        clean_with_exp = [r["id"] for r in matches if is_clean_drillable(r) and (r.get("explanation") or "").strip()]
        clean_any = [r["id"] for r in matches if is_clean_drillable(r)]
        seen = set(clean_with_exp)
        pick = (clean_with_exp + [i for i in clean_any if i not in seen])[:40]
        inn_drug_stems.append({
            "stem": stem,
            "count": len(matches),
            "pct": round(100.0 * len(matches) / N, 2),
            "pharm_class": pclass,
            "mechanism_cue": mech,
            "look_alike_trap": trap,
            "drill_ids": pick,
        })

    match_the_following = build_match_the_following(hist)
    formula_schedule_sheet = build_formula_schedule_sheet(hist)

    payload = {
        "schema": "pyq-examiner-playbook-v3",
        "generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_sha256": sha,
        "denominator": N,
        "excluded_practice_sets": excluded_practice,
        "excluded_flagged_keys_for_option_rates": excl_flagged_keys,
        "ai_variants_excluded": True,
        "exam_fingerprints": exam_fingerprints,
        "framing_templates": framing_templates,
        "trap_words": trap_words,
        "option_structures": option_structures,
        "inn_drug_stems": inn_drug_stems,
        "elimination_methods": ELIMINATION_METHODS,
        "subject_cheat_cards": SUBJECT_CHEAT_CARDS,
        "match_the_following": match_the_following,
        "formula_schedule_sheet": formula_schedule_sheet,
    }

    data_dir = os.path.join(ROOT, "data")
    os.makedirs(data_dir, exist_ok=True)
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    json_path = os.path.join(data_dir, "examiner_playbook.json")
    js_path = os.path.join(data_dir, "examiner_playbook.js")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.PYQ_EXAMINER_PLAYBOOK = " + serialized + ";\n")

    print("wrote:", json_path, js_path)
    print("js_bytes:", len(serialized.encode("utf-8")))
    print("counts:", {
        "denominator": N,
        "excluded_practice_sets": excluded_practice,
        "exam_fingerprints": len(exam_fingerprints),
        "framing_templates": len(framing_templates),
        "trap_words": len(trap_words),
        "option_structures": len(option_structures),
        "inn_drug_stems": len(inn_drug_stems),
        "elimination_methods": len(ELIMINATION_METHODS),
        "subject_cheat_cards": len(SUBJECT_CHEAT_CARDS),
        "mtf_total": match_the_following["total_mtf"],
        "mtf_parsed": match_the_following["parsed_matrix_count"],
        "mtf_math": match_the_following["elimination_math"],
        "formulas": len(formula_schedule_sheet["formulas"]),
        "schedules_and_acts": len(formula_schedule_sheet["schedules_and_acts"]),
    })
    print("formula_counts:", {f["id"]: f["pyq_count"] for f in formula_schedule_sheet["formulas"]})
    print("schedule_counts:", {s["id"]: s["pyq_count"] for s in formula_schedule_sheet["schedules_and_acts"]})


if __name__ == "__main__":
    main()
