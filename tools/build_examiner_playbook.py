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

    payload = {
        "schema": "pyq-examiner-playbook-v1",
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
    })


if __name__ == "__main__":
    main()
