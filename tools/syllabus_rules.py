# Syllabus definition: exam -> subject -> topics with keyword rules (lowercase regex fragments).
# Keywords are for deterministic offline tagging of PYQs; tune via tools/tag_syllabus.py report.
TNMRB_PHARMA = {
 "Pharmaceutics": [
  ("Pharmacopoeias & history of pharmacy", r"pharmacopo|\bip\b|\bbp\b|\busp\b|national formulary|history of pharmacy|pharmacy council|pci\b"),
  ("Packaging materials", r"packag|glass (type|container)|type i glass|amber|rubber clos|plastic container|blister"),
  ("Pharmaceutical aids: colours, flavours, sweeteners, preservatives", r"preservativ|flavou?ring|colou?ring agent|sweeten|antioxidant|benzoic acid|methyl paraben|sorbic"),
  ("Size reduction & separation (mills, sieves)", r"hammer mill|ball mill|size reduction|sieve|sieving|cyclone|comminution|fluid energy|critical speed|micromeritic"),
  ("Mixing & homogenisation", r"double cone|turbine mixer|triple roller|silverson|homogeni[sz]|blender|mixing"),
  ("Filtration, drying, extraction", r"filtration|membrane filter|sintered|fluidi[sz]ed bed|freeze[- ]dry|lyophili|spray dr|tray dr|extraction|maceration|percolation|soxhlet|distillation"),
  ("Tablets", r"tablet|disintegrat|friab|granulation|compression|binder|lubricant|glidant|coating"),
  ("Capsules", r"capsule|gelatin shell"),
  ("Liquid orals (solution, syrup, elixir, emulsion, suspension)", r"syrup|elixir|emulsi|suspension|solution|linctus|mixture|dry syrup|hlb"),
  ("Topical & semisolids (ointment, cream, gel, supp.)", r"ointment|cream|\bgel\b|paste|liniment|lotion|suppositor|pessar|base\b"),
  ("Nasal, ear, eye preparations", r"nasal|ear drop|otic|eye drop|ophthalmic|eye ointment|collyri"),
  ("Powders & granules", r"powder|granule|effervescent|insufflat|dusting"),
  ("Sterile products & injectables", r"inject|parenteral|ampoule|vial|sterili[sz]|pyrogen|water for injection|aseptic|iv fluid|autoclave"),
  ("Immunological products", r"vaccine|toxoid|\bsera\b|serum|antiserum|immunoglobulin|bcg"),
  ("Manufacturing plant, QC/QA, cGMP", r"gmp|quality control|quality assurance|calibration|validation|schedule m|documentation|sop\b|layout"),
  ("Novel drug delivery systems", r"liposome|niosome|transdermal|nanopart|microsphere|sustained release|controlled release|osmotic|ndds|drug delivery|implant"),
 ],
 "Pharmaceutical Chemistry": [
  ("Errors, accuracy & precision", r"accuracy|precision|significant figure|error"),
  ("Impurities & limit tests", r"limit test|impurit|nessler|arsenic|heavy metal"),
  ("Volumetric & gravimetric analysis", r"titrat|volumetric|gravimetric|indicator|normality|molarity|standard solution|redox|complexometric|non-?aqueous"),
  ("Inorganic pharmaceuticals", r"ferrous|haematinic|hematinic|antacid|magaldrate|silver nitrate|potassium permanganate|boric acid|sodium fluoride|bleaching powder|medicinal gas|nitrous oxide|hydrogen peroxide"),
  ("Heterocyclic nomenclature & organic chemistry", r"heterocycl|nomenclature|iupac|pyridine|pyrimidine|purine|indole|quinoline|imidazole|benzodiazepine|phenothiazine"),
  ("Medicinal chemistry of CNS, ANS & CVS drugs", r"diazepam|chlorpromazine|haloperidol|phenytoin|amitriptyline|atenolol|propranolol|captopril|atropine|neostigmine|thiopental|ketamine|salbutamol|ephedrine|epinephrine"),
  ("Medicinal chemistry of anti-infectives, NSAIDs, hypoglycemics", r"sulfonamide|sulfa|penicillin|amoxicillin|chloroquine|isoniazid|\binh\b|acyclovir|ciprofloxacin|metformin|glibenclamide|aspirin|paracetamol|ibuprofen|cyclophosphamide|fluorouracil|cisplatin|structure of"),
 ],
 "Pharmacognosy": [
  ("Classification & quality control of crude drugs", r"classification of (crude )?drug|adulterat|evaluation of crude|taxonomical|morphological|macroscop|microscop|foreign organic|ash value|extractive value|swelling index|stomatal|vein.islet|palisade"),
  ("Phytoconstituents (alkaloids, glycosides, volatile oils, tannins, resins)", r"alkaloid|glycoside|volatile oil|essential oil|tannin|resin|terpenoid|terpene|flavonoid|saponin|balsam"),
  ("Laxatives, cardiotonics, carminatives, astringents", r"aloe|castor oil|ispaghula|senna|digitalis|arjuna|coriander|fennel|cardamom|ginger|clove|pepper|asafoetida|nutmeg|cinnamon|myrobalan|catechu"),
  ("CNS, antihypertensive, antitussive & other crude drugs", r"hyoscyamus|belladonna|ephedra|opium|coffee|\btea\b|coca\b|rauwolfia|vasaka|tolu|colchicum|vinca|podophyllum|pterocarpus|gymnema|gokhru|punarnava|ipecac|benzoin|myrrh|neem|turmeric|cinchona|artemisia|ergot"),
  ("Vitamins, enzymes & pharmaceutical aids (natural)", r"cod liver|shark liver|papain|diastase|pancreatin|yeast|kaolin|lanolin|beeswax|acacia|tragacanth|alginate|\bagar\b|guar|gelatin"),
  ("Surgical dressings & sutures", r"catgut|suture|ligature|surgical dressing|cotton|silk|wool|rayon|regenerated"),
  ("Traditional systems & Ayurvedic preparations", r"ayurved|siddha|unani|homeopath|arista|asava|gutika|taila|churna|lehya|bhasma"),
  ("Herbal health foods, nutraceuticals & herbal cosmetics", r"nutraceutical|probiotic|prebiotic|omega.?3|spirulina|carotenoid|soya|garlic|dietary fib|aloe vera|almond oil|lavender|olive oil|rosemary|sandal|herbal cosmetic|ashwagandha|tulsi|guggul|phytochemical"),
 ],
 "Human Anatomy & Physiology": [
  ("Cell & tissues", r"mitochondri|ribosome|golgi|nucleus|epitheli|connective tissue|cell membrane|organelle"),
  ("Skeletal system & joints", r"bone|skeleton|joint|vertebra|femur|humerus|cartilage|synovial|ossification"),
  ("Blood & haemopoiesis, lymphatic", r"blood|rbc|wbc|platelet|haemoglobin|hemoglobin|clotting|coagulat|haemopo|hemopo|lymph|spleen|erythrocyte|leucocyte|thrombo"),
  ("Cardiovascular system", r"heart|cardiac|ecg|artery|vein\b|blood pressure|systole|diastole|atrium|ventricle|pulse"),
  ("Respiratory system", r"lung|respirat|alveol|trachea|bronch|tidal volume|vital capacity|diaphragm"),
  ("Digestive system", r"stomach|intestin|liver|pancrea|digest|bile|gallbladder|salivary|duoden|absorption of"),
  ("Muscles", r"muscle|sarcomere|actin|myosin|contraction"),
  ("Nervous system & sense organs", r"neuron|brain|cerebr|cerebell|spinal|cranial nerve|reflex|hypothalamus|medulla|eye\b|retina|cochlea|\bear\b|taste|olfactory|synapse"),
  ("Urinary system", r"kidney|nephron|urine|renal|glomerul|micturition|bladder|renin"),
  ("Endocrine system", r"hormone|pituitary|thyroid|adrenal|parathyroid|insulin|gonad|endocrine"),
  ("Reproductive system", r"uterus|ovary|testis|sperm|menstrua|ovum|oogenesis|pregnan|placenta|fallopian"),
 ],
 "Social Pharmacy": [
  ("Public health, WHO, SDGs, health policy", r"who definition|health indicator|sustainable development|millennium|national health (mission|policy)|nhm|public health|health system"),
  ("Preventive healthcare & family planning", r"family planning|breast.?feed|mother and child|immuni[sz]ation|contracepti|demograph|infant mortality|maternal"),
  ("Environment & health", r"water pollution|air pollution|noise pollution|sewage|solid waste|occupational|safe drinking|chlorination"),
  ("Drug abuse (psychosocial pharmacy)", r"tobacco|alcohol|narcotic|drug abuse|addiction|substance|psychotropic|smoking"),
  ("Nutrition & food safety", r"nutrition|malnutrition|kwashiorkor|marasmus|balanced diet|calori|junk food|fortification|food adulteration|artificial ripening|genetically modified|rda\b"),
  ("Epidemiology & communicable diseases", r"epidemic|pandemic|endemic|incubation|quarantine|outbreak|tuberculosis|malaria|dengue|cholera|typhoid|hepatitis|filariasis|chikungunya|leprosy|tetanus|trachoma|measles|polio|covid|hiv|aids|rabies|mumps|rubella|diphtheria|whooping|chickenpox"),
  ("National health programmes & pharmacoeconomics", r"national .* programme|pharmacoeconomic|cost.?benefit|cost.?effective|rntcp|nacp|nvbdcp|icds|pulse polio"),
  ("Microbiology basics", r"bacteri|virus|fung|microorganism|gram stain|culture medium|sterili[sz]ation|autoclave|microbi"),
 ],
 "Pharmacology": [
  ("General pharmacology & pharmacokinetics", r"route of (drug )?administ|bioavailab|first.?pass|biotransformation|half.?life|clearance|volume of distribution|absorption|excretion|protein binding|pharmacokinetic|enzyme induc|enzyme inhib|cytochrome|cyp"),
  ("Autonomic nervous system & NMJ", r"cholinergic|anticholinergic|adrenergic|sympathomimetic|parasympath|atropine|neostigmine|pilocarpine|physostigmine|muscarin|nicotinic|neuromuscular|curare|succinylcholine|myasthenia|alpha.?blocker|beta.?blocker|salbutamol|adrenaline|noradrenaline|dopamine|dobutamine"),
  ("Local & general anaesthetics", r"anaesthe|anesthe|lignocaine|lidocaine|bupivacaine|thiopental|propofol|ketamine|halothane|isoflurane|nitrous oxide|ether"),
  ("Eye drugs (miotics, mydriatics, glaucoma)", r"glaucoma|miotic|mydriatic|timolol|latanoprost|tropicamide|pilocarpine|cycloplegic|acetazolamide"),
  ("CNS drugs (sedatives, antiepileptics, antidepressants, antipsychotics, opioids)", r"sedative|hypnotic|benzodiazepine|diazepam|barbiturate|antiepileptic|anticonvuls|phenytoin|carbamazepine|valpro|antidepress|ssri|tricyclic|antipsychotic|chlorpromazine|haloperidol|lithium|opioid|morphine|pethidine|naloxone|parkinson|levodopa|alzheimer|nootropic|muscle relaxant|baclofen|anxiolytic"),
  ("Cardiovascular drugs", r"antihypertensive|hypertension|antianginal|angina|nitroglycerin|isosorbide|antiarrhythmic|amiodarone|digoxin|heart failure|ace inhibitor|captopril|enalapril|losartan|amlodipine|nifedipine|verapamil|statin|atherosclerosis|hyperlipid|clonidine|methyldopa|hydralazine|shock"),
  ("Blood drugs (haematinics, anticoagulants, antiplatelets, thrombolytics)", r"anticoagulant|heparin|warfarin|antiplatelet|clopidogrel|thrombolytic|streptokinase|alteplase|haematinic|hematinic|iron|vitamin k|folic acid|vitamin b12|erythropoietin"),
  ("Respiratory drugs", r"bronchodilator|asthma|copd|expectorant|antitussive|mucolytic|theophylline|salmeterol|montelukast|cough|ipratropium|budesonide"),
  ("GI drugs", r"antiulcer|antacid|ppi|omeprazole|ranitidine|h2 blocker|antiemetic|ondansetron|laxative|purgative|antidiarr|loperamide|metoclopramide|peptic|sucralfate|misoprostol"),
  ("Renal drugs (diuretics)", r"diuretic|furosemide|frusemide|thiazide|spironolactone|mannitol|antidiuretic|vasopressin|desmopressin"),
  ("Hormones, diabetes, thyroid, steroids", r"insulin|oral hypoglycemic|metformin|sulfonylurea|glibenclamide|thyroxine|antithyroid|carbimazole|corticosteroid|prednisolone|dexamethasone|estrogen|progesterone|oxytocin|contraceptive|parathormone|calcitonin|vitamin d|bisphosphonate"),
  ("Autacoids & NSAIDs", r"histamine|antihistamin|5.?ht|serotonin|prostaglandin|nsaid|aspirin|ibuprofen|diclofenac|paracetamol|gout|allopurinol|colchicine|rheumatoid|methotrexate|leukotriene"),
  ("Chemotherapy: antibacterials", r"penicillin|cephalosporin|aminoglycoside|streptomycin|gentamicin|fluoroquinolone|ciprofloxacin|macrolide|erythromycin|azithromycin|tetracycline|doxycycline|sulphonamide|sulfonamide|cotrimoxazole|chloramphenicol|vancomycin|antibiotic|antibacterial|beta.?lactam"),
  ("Chemotherapy: TB, antifungal, antiviral, antiparasitic", r"tuberculosis|isoniazid|rifampicin|ethambutol|pyrazinamide|antifungal|amphotericin|fluconazole|antiviral|acyclovir|zidovudine|oseltamivir|antimalarial|chloroquine|artemisin|anthelmint|albendazole|mebendazole|amoebi|metronidazole|leprosy|dapsone"),
  ("Anticancer, immunosuppressants & biologicals", r"anticancer|antineoplastic|cytotoxic|cyclophosphamide|doxorubicin|vincristine|cisplatin|tamoxifen|immunosuppress|cyclosporin|tacrolimus|monoclonal|biological|interferon"),
  ("Toxicology & antidotes", r"antidote|poison|toxicity|overdose|pralidoxime|flumazenil|naloxone|n.?acetylcysteine|dimercaprol|edta|desferrioxamine|activated charcoal|snake|organophosphate"),
 ],
 "Community Pharmacy & Management": [
  ("Prescription, dispensing & labelling", r"prescription|dispens|label|posology|superscription|inscription|subscription|abbreviation|\bsig\b|\bo\.d\b|\bb\.d\b|\bt\.d\.s|\bq\.i\.d|\bs\.o\.s|\bp\.o\b"),
  ("Counselling, communication & adherence", r"counsell?ing|communication|adherence|compliance|patient information leaflet|package insert|body language|non.?verbal"),
  ("OTC, self-medication & minor ailments", r"\botc\b|over.the.counter|self.?medication|minor ailment|common cold|first aid"),
  ("Health screening & pharmacy management", r"screening|inventory|pharmacy management|site selection|day book|cash book|crm\b|vendor|digital health|mhealth|online pharmac"),
 ],
 "Biochemistry & Clinical Pathology": [
  ("Carbohydrates", r"carbohydrate|glucose|fructose|galactose|maltose|lactose|sucrose|starch|glycogen|monosaccharide|disaccharide|polysaccharide|molisch|benedict|fehling"),
  ("Proteins & amino acids", r"protein|amino acid|peptide|biuret|ninhydrin|kwashiorkor|albumin|globulin|denatur"),
  ("Lipids & lipoproteins", r"lipid|cholesterol|triglyceride|fatty acid|lipoprotein|ldl\b|hdl\b|phospholipid"),
  ("Nucleic acids", r"\bdna\b|\brna\b|nucleotide|nucleoside|purine|pyrimidine|watson"),
  ("Enzymes", r"enzyme|coenzyme|\bkm\b value|michaelis|isoenzyme|cofactor|competitive inhibit"),
  ("Vitamins & minerals", r"vitamin|thiamine|riboflavin|niacin|pyridoxine|cobalamin|ascorbic|retinol|tocopherol|calciferol|beriberi|pellagra|scurvy|rickets|calcium|zinc|iodine|selenium"),
  ("Metabolism & biological oxidation", r"glycolysis|tca|krebs|gluconeogenesis|beta.?oxidation|ketone|ketogenesis|urea cycle|transamination|deamination|electron transport|oxidative phosph|metabolism|phenylketonuria|alkaptonuria|jaundice|bilirubin|atp\b"),
  ("Water, electrolytes & ORT", r"electrolyte|dehydration|oral rehydration|sodium|potassium|water balance|acid.base|acidosis|alkalosis"),
  ("Organ function tests & pathology", r"liver function|kidney function|renal function|lft\b|rft\b|lipid profile|creatinine|bilirubin|sgot|sgpt|alt\b|ast\b|urine|urinalysis|esr\b|anaemia|anemia|hba1c|blood glucose|bun\b|clinical pathology"),
 ],
 "Pharmacotherapeutics": [
  ("Rational use, EML, STG, evidence-based medicine", r"rational use|essential medicine|standard treatment|evidence.based|nlem|who eml"),
  ("Cardiovascular diseases", r"hypertension|angina|myocardial infarction|heart failure|hyperlipid|dyslipid"),
  ("Respiratory & endocrine diseases", r"asthma|copd|diabetes|hypothyroid|hyperthyroid|graves|thyroid disorder"),
  ("CNS diseases", r"epilepsy|parkinson|alzheimer|stroke|migraine"),
  ("GI, liver & haematological diseases", r"gerd|reflux|peptic ulcer|alcoholic liver|crohn|ulcerative colitis|iron deficiency|megaloblastic|pernicious"),
  ("Infectious diseases & AMR", r"pneumonia|urinary tract infection|uti\b|syphilis|gonorrh|hiv|opportunistic|antimicrobial resistance|\bamr\b|sars|stewardship|mrsa|esbl"),
  ("Musculoskeletal, skin, psychiatric, eye & women's health", r"rheumatoid|osteoarthritis|psoriasis|scabies|eczema|depression|anxiety|psychosis|conjunctivitis|pcos|polycystic|dysmenorrh|premenstrual"),
 ],
 "Hospital & Clinical Pharmacy": [
  ("Hospital pharmacy organisation, committees & formulary", r"hospital pharmac|p&t|pharmacy and therapeutics|formulary|nabh|infection control committee|bed|hospital classification"),
  ("Supply chain & inventory control", r"inventory|eoq|economic order|reorder|abc analysis|ved\b|fifo|fefo|tender|purchase|store|cold chain|ilr\b|stock"),
  ("Drug distribution systems", r"unit dose|floor stock|drug basket|individual prescription|distribution system|iv admixture|total parenteral|tpn|radiopharmaceutical"),
  ("Clinical pharmacy services", r"clinical pharmac|ward round|medication history|treatment chart|adr monitoring|drug information|poison information|medication therapy management|pharmaceutical care|drug related problem|home medication review"),
  ("Clinical lab tests", r"laboratory test|liver function|renal function|thyroid function|pulmonary function|lab value|reference range"),
  ("Pharmacovigilance & medication errors", r"pharmacovigilance|adverse drug reaction|adr\b|medication error|lasa|look.alike|tall.?man|ismp|causality|pvpi|naranjo|signal"),
  ("Drug interactions & poisoning", r"drug interaction|synergis|antagonis|poisoning|antidote|poison centre"),
 ],
 "Pharmacy Law & Ethics": [
  ("Pharmacy Act 1948 & PCI", r"pharmacy act|pharmacy council|pci\b|registration of pharmacist|education regulation|practice regulation"),
  ("Drugs & Cosmetics Act: definitions, import, manufacture", r"drugs and cosmetics|drugs cosmetics|d&c act|import of drug|loan licen|repacking|manufacture licen|new drug|drug inspector|dtab|central drugs lab|government analyst"),
  ("Schedules (C, G, H, H1, K, M, N, P, X)", r"schedule\s*(c|c1|g|h|h1|k|m|n|p|x|y|j|f|r|s|v)\b"),
  ("Sale of drugs & records", r"retail sale|wholesale|restricted licen|form 20|form 21|sale licen|registered pharmacist|records to be kept|prescription register"),
  ("NDPS Act", r"ndps|narcotic drugs|psychotropic substance|cannabis|opium poppy|manufactured drug"),
  ("Other Acts: DMR, Poisons, PCA, FSSAI, DPCO, MTP", r"magic remed|objectionable advert|poisons act|cruelty to animal|cpcsea|fssai|food safety|dpco|nppa|price control|mtp act|medical termination|biomedical waste"),
  ("Pharmaceutical ethics, IPR & clinical trials", r"code of (pharmaceutical )?ethics|ethic|pharmacist.s oath|patent|intellectual property|clinical trial|new drugs and clinical|bcs\b|anda|nda\b|bioethics|icmr|consumer protection|disaster management|medical device|blood bank|clinical establishment"),
 ],
}

# Tamil eligibility test units (50 marks, SSLC) - non-pharmacy; questions in bank are pharmacy so no tagging
TAMIL_UNITS = [
 ("I","இலக்கணம் (Grammar)",25),("II","சொல்லகராதி (Vocabulary)",15),("III","எழுதும் திறன் (Writing skill)",15),
 ("IV","கலைச் சொற்கள் (Technical terms)",10),("V","வாசித்தல் – புரிந்து கொள்ளும் திறன் (Reading comprehension)",15),
 ("VI","எளிய மொழிபெயர்ப்பு (Simple translation)",5),("VII","இலக்கியம், தமிழ் அறிஞர்களும், தமிழ்த்தொண்டும் (Literature & scholars)",15)]

# NIT: 34 official written subjects mapped to the shared topic tree + extra NIT-only subjects with keyword rules
NIT_EXTRA = {
 "Pharmaceutical Engineering, Industrial Pharmacy & QA": [
   ("Unit operations & equipment", r"evaporation|distillation|crystalli[sz]ation|centrifug|hvac|water system|unit operation|heat transfer|fluid flow"),
   ("GMP, validation, quality systems", r"gmp|capa|change control|deviation|batch manufacturing|validation|qualification|recall|sop\b|data integrity|audit"),
 ],
 "Instrumental & analytical methods": [
   ("Spectroscopy & chromatography", r"uv.?visible|infrared|\bir\b|fluorimetr|flame photometr|atomic absorption|hplc|\bgc\b|tlc|hptlc|electrophoresis|potentiometr|spectro|chromatograph|beer.?lambert|nmr|mass spec"),
 ],
 "Biopharmaceutics & Pharmacokinetics": [
   ("Biopharmaceutics & PK", r"bioequivalence|compartment model|steady state|loading dose|maintenance dose|bioavailab|dissolution|permeab|clearance|volume of distribution|half.?life|auc\b|cmax|tmax|zero.order|first.order"),
 ],
 "Biostatistics & research methodology": [
   ("Biostatistics", r"mean\b|median|mode\b|standard deviation|standard error|confidence interval|p.?value|t.?test|chi.?square|anova|correlation|regression|sensitivity|specificity|sampling|hypothesis|bias|confound"),
 ],
 "Pharmacovigilance, regulatory science & marketing": [
   ("Regulatory & marketing", r"regulatory|cdsco|marketing|branding|product management|promotion|market research"),
 ],
 "Cosmetics, herbal technology & nutraceuticals": [
   ("Cosmetic science", r"cosmetic|shampoo|sunscreen|spf\b|toothpaste|lipstick|deodorant|soap|surfactant|hair|skin care"),
 ],
 "Computer applications in pharmacy": [
   ("Computer applications", r"computer|software|database|barcode|hospital information|e.?prescri|electronic health|\bems\b|\bhis\b|ms excel|ms word|internet|operating system|ram\b|cpu\b|hardware"),
 ],
 "Biotechnology & microbiology": [
   ("Biotech & microbiology", r"biotechnolog|recombinant|monoclonal|plasmid|pcr\b|fermentation|culture media|gram stain|microbial limit|sterility test|endotoxin|antimicrobial susceptib|mic\b|disc diffusion|tissue culture|biosimilar"),
 ],
}

# Screening Part A (general) — tags for the non-pharmacy bucket of the bank
SCREENING = {
 "Screening A: General English": [
   ("English grammar & vocabulary", r"synonym|antonym|one word|idiom|phrase|fill in the blank|correct (form|spelling)|error|preposition|article|passive voice|direct (and )?indirect|tense|spelling|sentence|comprehension|passage|choose the (correct|most)")],
 "Screening A: Reasoning & Aptitude": [
   ("Reasoning & arithmetic", r"number series|letter series|analogy|odd one|coding.?decoding|blood relation|direction sense|ranking|syllogism|conclusion|puzzle|profit and loss|profit|percentage|ratio and|simple interest|compound interest|time and work|time and distance|lcm|hcf|number system|fractions?\b|probability|permutation|age of|train")],
 "Screening A: GK, Polity & Current Affairs": [
   ("Polity, Constitution & GK", r"constitution|article \d|president of india|prime minister|lok sabha|rajya sabha|parliament|fundamental (right|dut)|directive principle|supreme court|governor|amendment|capital of|national (park|anthem|animal|bird)|who (is|was) the|first (woman|indian)|award|summit|budget|census|river|battle of|dynasty|freedom|congress|gdp|rbi\b|inflation")],
 "Screening B: General Science (secondary level)": [
   ("Physics, chemistry, biology (class 6–10)", r"newton|velocity|acceleration|force|gravity|reflection|refraction|lens|electric|current|resistance|magnet|sound wave|photosynthesis|chlorophyll|mitosis|meiosis|ecosystem|food chain|periodic table|atomic number|acid|base\b|salt\b|metal|non.?metal|carbon compound|ph scale|chemical reaction|vitamin|human body|digestive|respiration")],
}
