/* =====================================================================
 * LifeLedger Shared Offline Medication & Supplement Catalog
 * Single source of truth bundled into both Desktop (static/) & Mobile PWA (pwa/).
 *
 * Strictly local-first & zero-network by default. Opt-in NIH RxNorm search
 * queries https://rxnav.nlm.nih.gov/REST/ only when explicitly triggered.
 * DISCLAIMER: For data-entry convenience only — NOT medical advice.
 * ===================================================================== */
window.LifeLedgerMedCatalog = (function () {
  "use strict";

  // Compact tuples: [genericName, brandAliases, category, form, commonStrengths]
  const RAW = [
    // Pain, Fever & Anti-Inflammatory
    ["Ibuprofen", "Advil, Motrin", "Pain / Anti-Inflammatory", "Tablet", "200 mg, 400 mg, 600 mg, 800 mg"],
    ["Acetaminophen", "Tylenol, Paracetamol", "Pain / Fever", "Tablet", "325 mg, 500 mg, 650 mg, 1000 mg"],
    ["Naproxen", "Aleve, Naprosyn", "Pain / Anti-Inflammatory", "Tablet", "220 mg, 250 mg, 375 mg, 500 mg"],
    ["Aspirin", "Bayer, Ecotrin", "Pain / Heart", "Tablet", "81 mg, 325 mg"],
    ["Meloxicam", "Mobic", "Pain / Anti-Inflammatory", "Tablet", "7.5 mg, 15 mg"],
    ["Celecoxib", "Celebrex", "Pain / Anti-Inflammatory", "Capsule", "100 mg, 200 mg"],
    ["Diclofenac", "Voltaren", "Pain / Anti-Inflammatory", "Tablet / Gel", "50 mg, 75 mg, 1% gel"],
    ["Cyclobenzaprine", "Flexeril", "Muscle Relaxant", "Tablet", "5 mg, 10 mg"],
    ["Methocarbamol", "Robaxin", "Muscle Relaxant", "Tablet", "500 mg, 750 mg"],
    ["Tizanidine", "Zanaflex", "Muscle Relaxant", "Tablet", "2 mg, 4 mg"],
    ["Baclofen", "Lioresal", "Muscle Relaxant", "Tablet", "10 mg, 20 mg"],
    ["Gabapentin", "Neurontin", "Nerve Pain / Anxiety", "Capsule", "100 mg, 300 mg, 400 mg, 600 mg"],
    ["Pregabalin", "Lyrica", "Nerve Pain", "Capsule", "25 mg, 50 mg, 75 mg, 150 mg"],
    ["Sumatriptan", "Imitrex", "Migraine", "Tablet", "25 mg, 50 mg, 100 mg"],
    ["Rizatriptan", "Maxalt", "Migraine", "Tablet", "5 mg, 10 mg"],
    ["Tramadol", "Ultram", "Pain", "Tablet", "50 mg"],
    ["Hydrocodone / Acetaminophen", "Norco, Vicodin", "Pain (Rx)", "Tablet", "5/325 mg, 7.5/325 mg, 10/325 mg"],
    ["Oxycodone", "Roxicodone, OxyContin", "Pain (Rx)", "Tablet", "5 mg, 10 mg, 15 mg, 20 mg"],
    ["Lidocaine Patch", "Lidoderm", "Pain (Topical)", "Patch", "4%, 5%"],
    ["Prednisone", "Deltasone", "Steroid / Anti-Inflammatory", "Tablet", "5 mg, 10 mg, 20 mg, 50 mg"],
    ["Methylprednisolone", "Medrol Dosepak", "Steroid", "Tablet", "4 mg"],
    ["Allopurinol", "Zyloprim", "Gout", "Tablet", "100 mg, 300 mg"],
    ["Colchicine", "Colcrys", "Gout", "Tablet", "0.6 mg"],

    // Mental Health, Mood, Anxiety & ADHD
    ["Sertraline", "Zoloft", "Antidepressant (SSRI)", "Tablet", "25 mg, 50 mg, 100 mg, 150 mg, 200 mg"],
    ["Escitalopram", "Lexapro", "Antidepressant (SSRI)", "Tablet", "5 mg, 10 mg, 20 mg"],
    ["Fluoxetine", "Prozac", "Antidepressant (SSRI)", "Capsule", "10 mg, 20 mg, 40 mg"],
    ["Citalopram", "Celexa", "Antidepressant (SSRI)", "Tablet", "10 mg, 20 mg, 40 mg"],
    ["Paroxetine", "Paxil", "Antidepressant (SSRI)", "Tablet", "10 mg, 20 mg, 30 mg, 40 mg"],
    ["Fluvoxamine", "Luvox", "Antidepressant (SSRI)", "Tablet", "25 mg, 50 mg, 100 mg"],
    ["Venlafaxine", "Effexor XR", "Antidepressant (SNRI)", "Capsule", "37.5 mg, 75 mg, 150 mg"],
    ["Desvenlafaxine", "Pristiq", "Antidepressant (SNRI)", "Tablet", "25 mg, 50 mg, 100 mg"],
    ["Duloxetine", "Cymbalta", "Antidepressant (SNRI)", "Capsule", "20 mg, 30 mg, 60 mg"],
    ["Bupropion", "Wellbutrin XL / SR", "Antidepressant (NDRI)", "Tablet", "75 mg, 100 mg, 150 mg, 300 mg"],
    ["Mirtazapine", "Remeron", "Antidepressant / Sleep", "Tablet", "7.5 mg, 15 mg, 30 mg, 45 mg"],
    ["Trazodone", "Desyrel", "Sleep / Antidepressant", "Tablet", "25 mg, 50 mg, 100 mg, 150 mg"],
    ["Buspirone", "Buspar", "Anxiety", "Tablet", "5 mg, 7.5 mg, 10 mg, 15 mg"],
    ["Hydroxyzine", "Vistaril, Atarax", "Anxiety / Allergy", "Capsule / Tablet", "10 mg, 25 mg, 50 mg"],
    ["Alprazolam", "Xanax", "Anxiety (Rx)", "Tablet", "0.25 mg, 0.5 mg, 1 mg, 2 mg"],
    ["Lorazepam", "Ativan", "Anxiety (Rx)", "Tablet", "0.5 mg, 1 mg, 2 mg"],
    ["Clonazepam", "Klonopin", "Anxiety / Seizure (Rx)", "Tablet", "0.25 mg, 0.5 mg, 1 mg, 2 mg"],
    ["Diazepam", "Valium", "Anxiety / Muscle (Rx)", "Tablet", "2 mg, 5 mg, 10 mg"],
    ["Propranolol", "Inderal", "Anxiety / Blood Pressure", "Tablet", "10 mg, 20 mg, 40 mg, 60 mg ER"],
    ["Lamotrigine", "Lamictal", "Mood Stabilizer", "Tablet", "25 mg, 50 mg, 100 mg, 150 mg, 200 mg"],
    ["Lithium Carbonate", "Lithobid", "Mood Stabilizer", "Capsule / Tablet", "150 mg, 300 mg, 450 mg"],
    ["Aripiprazole", "Abilify", "Mood / Antipsychotic", "Tablet", "2 mg, 5 mg, 10 mg, 15 mg"],
    ["Quetiapine", "Seroquel", "Mood / Sleep", "Tablet", "25 mg, 50 mg, 100 mg, 200 mg"],
    ["Risperidone", "Risperdal", "Mood / Antipsychotic", "Tablet", "0.25 mg, 0.5 mg, 1 mg, 2 mg"],
    ["Olanzapine", "Zyprexa", "Mood / Antipsychotic", "Tablet", "2.5 mg, 5 mg, 10 mg"],
    ["Lurasidone", "Latuda", "Mood Stabilizer", "Tablet", "20 mg, 40 mg, 60 mg, 80 mg"],
    ["Vortioxetine", "Trintellix", "Antidepressant", "Tablet", "5 mg, 10 mg, 20 mg"],
    ["Vilazodone", "Viibryd", "Antidepressant", "Tablet", "10 mg, 20 mg, 40 mg"],
    ["Amphetamine / Dextroamphetamine", "Adderall, Adderall XR", "ADHD", "Tablet / Capsule", "5 mg, 10 mg, 15 mg, 20 mg, 25 mg, 30 mg"],
    ["Lisdexamfetamine", "Vyvanse", "ADHD", "Capsule", "10 mg, 20 mg, 30 mg, 40 mg, 50 mg, 60 mg, 70 mg"],
    ["Methylphenidate", "Ritalin, Concerta", "ADHD", "Tablet", "5 mg, 10 mg, 18 mg, 20 mg, 27 mg, 36 mg, 54 mg"],
    ["Dexmethylphenidate", "Focalin, Focalin XR", "ADHD", "Tablet / Capsule", "2.5 mg, 5 mg, 10 mg, 15 mg, 20 mg"],
    ["Atomoxetine", "Strattera", "ADHD (Non-stimulant)", "Capsule", "10 mg, 18 mg, 25 mg, 40 mg, 60 mg, 80 mg"],
    ["Guanfacine", "Intuniv", "ADHD / Blood Pressure", "Tablet", "1 mg, 2 mg, 3 mg, 4 mg"],
    ["Clonidine", "Catapres, Kapvay", "ADHD / Blood Pressure", "Tablet", "0.1 mg, 0.2 mg, 0.3 mg"],
    ["Viloxazine", "Qelbree", "ADHD", "Capsule", "100 mg, 150 mg, 200 mg"],
    ["Modafinil", "Provigil", "Wakefulness / Focus", "Tablet", "100 mg, 200 mg"],
    ["Zolpidem", "Ambien", "Sleep (Rx)", "Tablet", "5 mg, 10 mg"],
    ["Eszopiclone", "Lunesta", "Sleep (Rx)", "Tablet", "1 mg, 2 mg, 3 mg"],
    ["Suvorexant", "Belsomra", "Sleep (Rx)", "Tablet", "5 mg, 10 mg, 15 mg, 20 mg"],
    ["Ramelteon", "Rozerem", "Sleep (Rx)", "Tablet", "8 mg"],
    ["Doxepin", "Silenor", "Sleep", "Tablet", "3 mg, 6 mg, 10 mg, 25 mg"],

    // Heart, Blood Pressure & Cholesterol
    ["Lisinopril", "Prinivil, Zestril", "Blood Pressure", "Tablet", "2.5 mg, 5 mg, 10 mg, 20 mg, 40 mg"],
    ["Losartan", "Cozaar", "Blood Pressure", "Tablet", "25 mg, 50 mg, 100 mg"],
    ["Valsartan", "Diovan", "Blood Pressure", "Tablet", "40 mg, 80 mg, 160 mg, 320 mg"],
    ["Olmesartan", "Benicar", "Blood Pressure", "Tablet", "5 mg, 20 mg, 40 mg"],
    ["Amlodipine", "Norvasc", "Blood Pressure", "Tablet", "2.5 mg, 5 mg, 10 mg"],
    ["Metoprolol Succinate", "Toprol XL", "Heart / Blood Pressure", "Tablet", "25 mg, 50 mg, 100 mg, 200 mg"],
    ["Metoprolol Tartrate", "Lopressor", "Heart / Blood Pressure", "Tablet", "25 mg, 50 mg, 100 mg"],
    ["Atenolol", "Tenormin", "Heart / Blood Pressure", "Tablet", "25 mg, 50 mg, 100 mg"],
    ["Carvedilol", "Coreg", "Heart / Blood Pressure", "Tablet", "3.125 mg, 6.25 mg, 12.5 mg, 25 mg"],
    ["Hydrochlorothiazide", "HCTZ, Microzide", "Blood Pressure / Diuretic", "Tablet / Capsule", "12.5 mg, 25 mg, 50 mg"],
    ["Chlorthalidone", "Thalitone", "Blood Pressure / Diuretic", "Tablet", "12.5 mg, 25 mg"],
    ["Furosemide", "Lasix", "Diuretic", "Tablet", "20 mg, 40 mg, 80 mg"],
    ["Spironolactone", "Aldactone", "Blood Pressure / Acne", "Tablet", "25 mg, 50 mg, 100 mg"],
    ["Atorvastatin", "Lipitor", "Cholesterol", "Tablet", "10 mg, 20 mg, 40 mg, 80 mg"],
    ["Rosuvastatin", "Crestor", "Cholesterol", "Tablet", "5 mg, 10 mg, 20 mg, 40 mg"],
    ["Simvastatin", "Zocor", "Cholesterol", "Tablet", "10 mg, 20 mg, 40 mg"],
    ["Pravastatin", "Pravachol", "Cholesterol", "Tablet", "10 mg, 20 mg, 40 mg, 80 mg"],
    ["Ezetimibe", "Zetia", "Cholesterol", "Tablet", "10 mg"],
    ["Apixaban", "Eliquis", "Blood Thinner", "Tablet", "2.5 mg, 5 mg"],
    ["Rivaroxaban", "Xarelto", "Blood Thinner", "Tablet", "10 mg, 15 mg, 20 mg"],
    ["Warfarin", "Coumadin", "Blood Thinner", "Tablet", "1 mg, 2 mg, 2.5 mg, 5 mg"],
    ["Clopidogrel", "Plavix", "Blood Thinner", "Tablet", "75 mg"],
    ["Nitroglycerin", "Nitrostat", "Heart", "Sublingual", "0.4 mg"],

    // Diabetes, Weight & Thyroid
    ["Metformin", "Glucophage, Glucophage XR", "Diabetes", "Tablet", "500 mg, 750 mg, 850 mg, 1000 mg"],
    ["Semaglutide", "Ozempic, Wegovy, Rybelsus", "Diabetes / Weight", "Injection / Tablet", "0.25 mg, 0.5 mg, 1 mg, 2 mg, 2.4 mg"],
    ["Tirzepatide", "Mounjaro, Zepbound", "Diabetes / Weight", "Injection", "2.5 mg, 5 mg, 7.5 mg, 10 mg, 12.5 mg, 15 mg"],
    ["Liraglutide", "Victoza, Saxenda", "Diabetes / Weight", "Injection", "0.6 mg, 1.2 mg, 1.8 mg, 3 mg"],
    ["Empagliflozin", "Jardiance", "Diabetes / Heart", "Tablet", "10 mg, 25 mg"],
    ["Dapagliflozin", "Farxiga", "Diabetes / Heart", "Tablet", "5 mg, 10 mg"],
    ["Sitagliptin", "Januvia", "Diabetes", "Tablet", "25 mg, 50 mg, 100 mg"],
    ["Glipizide", "Glucotrol", "Diabetes", "Tablet", "5 mg, 10 mg"],
    ["Glimepiride", "Amaryl", "Diabetes", "Tablet", "1 mg, 2 mg, 4 mg"],
    ["Insulin Glargine", "Lantus, Basaglar, Toujeo", "Insulin", "Injection", "units (titrated)"],
    ["Insulin Lispro", "Humalog", "Insulin", "Injection", "units (titrated)"],
    ["Insulin Aspart", "NovoLog", "Insulin", "Injection", "units (titrated)"],
    ["Levothyroxine", "Synthroid, Levoxyl", "Thyroid", "Tablet", "25 mcg, 50 mcg, 75 mcg, 88 mcg, 100 mcg, 112 mcg, 125 mcg, 150 mcg"],
    ["Liothyronine", "Cytomel", "Thyroid", "Tablet", "5 mcg, 25 mcg"],
    ["Methimazole", "Tapazole", "Thyroid", "Tablet", "5 mg, 10 mg"],

    // Allergy, Asthma, Cold & Sinus
    ["Cetirizine", "Zyrtec", "Allergy", "Tablet", "5 mg, 10 mg"],
    ["Loratadine", "Claritin", "Allergy", "Tablet", "10 mg"],
    ["Fexofenadine", "Allegra", "Allergy", "Tablet", "60 mg, 180 mg"],
    ["Levocetirizine", "Xyzal", "Allergy", "Tablet", "5 mg"],
    ["Diphenhydramine", "Benadryl", "Allergy / Sleep", "Capsule / Tablet", "25 mg, 50 mg"],
    ["Doxylamine", "Unisom", "Sleep / Allergy", "Tablet", "25 mg"],
    ["Fluticasone Nasal", "Flonase", "Allergy (Nasal)", "Spray", "50 mcg/spray"],
    ["Triamcinolone Nasal", "Nasacort", "Allergy (Nasal)", "Spray", "55 mcg/spray"],
    ["Azelastine Nasal", "Astepro", "Allergy (Nasal)", "Spray", "137 mcg, 205.5 mcg"],
    ["Pseudoephedrine", "Sudafed", "Decongestant", "Tablet", "30 mg, 60 mg, 120 mg ER"],
    ["Phenylephrine", "Sudafed PE", "Decongestant", "Tablet", "10 mg"],
    ["Oxymetazoline", "Afrin", "Decongestant (Nasal)", "Spray", "0.05%"],
    ["Dextromethorphan", "Robitussin DM, Delsym", "Cough", "Liquid / Capsule", "15 mg, 30 mg"],
    ["Guaifenesin", "Mucinex", "Expectorant", "Tablet", "400 mg, 600 mg, 1200 mg ER"],
    ["Benzonatate", "Tessalon Perles", "Cough (Rx)", "Capsule", "100 mg, 200 mg"],
    ["Albuterol", "ProAir, Ventolin", "Asthma / Inhaler", "Inhaler", "90 mcg/actuation"],
    ["Fluticasone / Salmeterol", "Advair", "Asthma / COPD", "Inhaler", "100/50, 250/50, 500/50 mcg"],
    ["Budesonide / Formoterol", "Symbicort", "Asthma / COPD", "Inhaler", "80/4.5, 160/4.5 mcg"],
    ["Montelukast", "Singulair", "Asthma / Allergy", "Tablet", "4 mg, 5 mg, 10 mg"],
    ["Epinephrine Auto-Injector", "EpiPen", "Emergency Allergy", "Injector", "0.3 mg, 0.15 mg"],

    // Stomach, Reflux & GI
    ["Omeprazole", "Prilosec", "Acid Reflux (PPI)", "Capsule", "10 mg, 20 mg, 40 mg"],
    ["Esomeprazole", "Nexium", "Acid Reflux (PPI)", "Capsule", "20 mg, 40 mg"],
    ["Pantoprazole", "Protonix", "Acid Reflux (PPI)", "Tablet", "20 mg, 40 mg"],
    ["Lansoprazole", "Prevacid", "Acid Reflux (PPI)", "Capsule", "15 mg, 30 mg"],
    ["Famotidine", "Pepcid", "Acid Reflux (H2)", "Tablet", "10 mg, 20 mg, 40 mg"],
    ["Calcium Carbonate", "Tums", "Antacid", "Chewable", "500 mg, 750 mg, 1000 mg"],
    ["Ondansetron", "Zofran", "Nausea", "Tablet / ODT", "4 mg, 8 mg"],
    ["Meclizine", "Dramamine Less Drowsy, Antivert", "Nausea / Vertigo", "Tablet", "12.5 mg, 25 mg"],
    ["Loperamide", "Imodium", "Anti-diarrheal", "Capsule / Tablet", "2 mg"],
    ["Bismuth Subsalicylate", "Pepto-Bismol", "Stomach", "Liquid / Chew", "262 mg, 525 mg"],
    ["Simethicone", "Gas-X", "Gas Relief", "Softgel", "125 mg, 180 mg"],
    ["Polyethylene Glycol 3350", "MiraLAX", "Laxative", "Powder", "17 g"],
    ["Docusate Sodium", "Colace", "Stool Softener", "Softgel", "100 mg"],
    ["Dicyclomine", "Bentyl", "IBS / Cramps", "Capsule / Tablet", "10 mg, 20 mg"],
    ["Mesalamine", "Lialda, Apriso", "IBD", "Tablet", "1.2 g"],

    // Antibiotics, Antivirals & Antifungals
    ["Amoxicillin", "Amoxil", "Antibiotic", "Capsule / Tablet", "250 mg, 500 mg, 875 mg"],
    ["Amoxicillin / Clavulanate", "Augmentin", "Antibiotic", "Tablet", "500/125 mg, 875/125 mg"],
    ["Azithromycin", "Z-Pak, Zithromax", "Antibiotic", "Tablet", "250 mg, 500 mg"],
    ["Cephalexin", "Keflex", "Antibiotic", "Capsule", "250 mg, 500 mg"],
    ["Doxycycline", "Vibramycin", "Antibiotic", "Capsule / Tablet", "50 mg, 100 mg"],
    ["Ciprofloxacin", "Cipro", "Antibiotic", "Tablet", "250 mg, 500 mg"],
    ["Levofloxacin", "Levaquin", "Antibiotic", "Tablet", "250 mg, 500 mg, 750 mg"],
    ["Trimethoprim / Sulfamethoxazole", "Bactrim, Septra", "Antibiotic", "Tablet", "400/80 mg, 800/160 mg"],
    ["Nitrofurantoin", "Macrobid", "Antibiotic (UTI)", "Capsule", "100 mg"],
    ["Clindamycin", "Cleocin", "Antibiotic", "Capsule", "150 mg, 300 mg"],
    ["Metronidazole", "Flagyl", "Antibiotic", "Tablet", "250 mg, 500 mg"],
    ["Valacyclovir", "Valtrex", "Antiviral", "Tablet", "500 mg, 1000 mg"],
    ["Acyclovir", "Zovirax", "Antiviral", "Tablet", "200 mg, 400 mg, 800 mg"],
    ["Oseltamivir", "Tamiflu", "Antiviral (Flu)", "Capsule", "75 mg"],
    ["Fluconazole", "Diflucan", "Antifungal", "Tablet", "100 mg, 150 mg, 200 mg"],

    // Dermatology, Hair, Eye & Urology
    ["Tretinoin", "Retin-A", "Skin / Acne", "Cream / Gel", "0.025%, 0.05%, 0.1%"],
    ["Isotretinoin", "Accutane", "Acne (Rx)", "Capsule", "10 mg, 20 mg, 40 mg"],
    ["Minoxidil", "Rogaine", "Hair Loss", "Topical / Tablet", "2.5 mg, 5%, 2%"],
    ["Finasteride", "Propecia, Proscar", "Hair / Prostate", "Tablet", "1 mg, 5 mg"],
    ["Tamsulosin", "Flomax", "Prostate", "Capsule", "0.4 mg"],
    ["Sildenafil", "Viagra", "ED / Pulmonary", "Tablet", "20 mg, 25 mg, 50 mg, 100 mg"],
    ["Tadalafil", "Cialis", "ED / BPH", "Tablet", "2.5 mg, 5 mg, 10 mg, 20 mg"],
    ["Latanoprost", "Xalatan", "Eye / Glaucoma", "Drops", "0.005%"],
    ["Hydrocortisone Cream", "Cortizone-10", "Skin / Itch", "Cream", "1%, 2.5%"],
    ["Mupirocin", "Bactroban", "Skin Antibiotic", "Ointment", "2%"],
    ["Triamcinolone Cream", "Kenalog", "Skin Steroid", "Cream", "0.1%"],
    ["Ketoconazole Shampoo", "Nizoral", "Dandruff / Fungal", "Shampoo", "1%, 2%"],

    // Hormones, Reproductive & Bone
    ["Norethindrone / Ethinyl Estradiol", "Lo Loestrin, Junel", "Birth Control", "Tablet", "daily pack"],
    ["Levonorgestrel", "Plan B", "Emergency Contraceptive", "Tablet", "1.5 mg"],
    ["Estradiol", "Estrace", "Hormone", "Tablet / Patch", "0.5 mg, 1 mg, 2 mg"],
    ["Progesterone", "Prometrium", "Hormone", "Capsule", "100 mg, 200 mg"],
    ["Testosterone Cypionate", "Depo-Testosterone", "Hormone (TRT)", "Injection", "100 mg/mL, 200 mg/mL"],
    ["Alendronate", "Fosamax", "Bone Health", "Tablet", "35 mg, 70 mg"],

    // Seizure & Neurology
    ["Levetiracetam", "Keppra", "Seizure", "Tablet", "250 mg, 500 mg, 750 mg, 1000 mg"],
    ["Topiramate", "Topamax", "Migraine / Seizure", "Tablet", "25 mg, 50 mg, 100 mg, 200 mg"],
    ["Valproate / Divalproex", "Depakote", "Mood / Seizure", "Tablet", "125 mg, 250 mg, 500 mg"],
    ["Carbamazepine", "Tegretol", "Seizure / Nerve", "Tablet", "100 mg, 200 mg"],
    ["Oxcarbazepine", "Trileptal", "Seizure", "Tablet", "150 mg, 300 mg, 600 mg"],
    ["Donepezil", "Aricept", "Memory", "Tablet", "5 mg, 10 mg"],

    // Common Vitamins, Minerals & Supplements
    ["Vitamin D3", "Cholecalciferol", "Vitamin", "Softgel", "1000 IU, 2000 IU, 5000 IU, 50000 IU"],
    ["Vitamin B12", "Cyanocobalamin, Methylcobalamin", "Vitamin", "Tablet / Gummy", "500 mcg, 1000 mcg, 2500 mcg"],
    ["Vitamin C", "Ascorbic Acid", "Vitamin", "Tablet / Gummy", "250 mg, 500 mg, 1000 mg"],
    ["Multivitamin", "One A Day, Centrum", "Vitamin", "Tablet / Gummy", "1 daily"],
    ["Folic Acid / Folate", "Vitamin B9, L-Methylfolate", "Vitamin", "Tablet", "400 mcg, 800 mcg, 1 mg"],
    ["Vitamin B Complex", "B-Complex", "Vitamin", "Capsule / Tablet", "1 daily"],
    ["Vitamin K2", "MK-7", "Vitamin", "Softgel", "90 mcg, 100 mcg, 200 mcg"],
    ["Biotin", "Vitamin B7", "Vitamin", "Softgel / Gummy", "2500 mcg, 5000 mcg, 10000 mcg"],
    ["Magnesium Glycinate", "Mag Glycinate", "Mineral / Sleep", "Capsule", "200 mg, 400 mg"],
    ["Magnesium Citrate", "Calm", "Mineral", "Capsule / Powder", "150 mg, 200 mg, 300 mg"],
    ["Magnesium Oxide", "Mag-Ox", "Mineral", "Tablet", "400 mg"],
    ["Zinc", "Zinc Picolinate / Gluconate", "Mineral", "Tablet", "15 mg, 30 mg, 50 mg"],
    ["Iron", "Ferrous Sulfate, Slow Fe", "Mineral", "Tablet", "18 mg, 28 mg, 65 mg (325 mg)"],
    ["Potassium", "Potassium Chloride / Citrate", "Mineral", "Tablet", "99 mg, 10 mEq, 20 mEq"],
    ["Calcium + Vitamin D", "Citracal, Caltrate", "Mineral", "Tablet", "600 mg + 400 IU"],
    ["Omega-3 Fish Oil", "EPA / DHA, Lovaza", "Supplement", "Softgel", "1000 mg, 1200 mg, 2000 mg"],
    ["Creatine Monohydrate", "Creatine", "Fitness Supplement", "Powder / Capsule", "3 g, 5 g"],
    ["Whey Protein", "Protein Shake", "Fitness Supplement", "Powder", "25 g, 30 g"],
    ["Melatonin", "Sleep Aid", "Sleep Supplement", "Tablet / Gummy", "0.5 mg, 1 mg, 3 mg, 5 mg, 10 mg"],
    ["L-Theanine", "Theanine", "Calm / Focus Supplement", "Capsule", "100 mg, 200 mg"],
    ["Ashwagandha", "KSM-66", "Stress Supplement", "Capsule", "300 mg, 600 mg"],
    ["CoQ10", "Ubiquinol, Coenzyme Q10", "Heart Supplement", "Softgel", "100 mg, 200 mg"],
    ["Turmeric / Curcumin", "Curcumin", "Anti-Inflammatory Supplement", "Capsule", "500 mg, 1000 mg"],
    ["Probiotic", "Culturelle, Align", "Gut Supplement", "Capsule", "10B CFU, 50B CFU"],
    ["Fiber / Psyllium Husk", "Metamucil", "Gut Supplement", "Powder / Capsule", "3 g, 5 g"],
    ["Electrolytes", "Liquid IV, LMNT", "Hydration", "Packet", "1 packet"],
    ["Collagen Peptides", "Vital Proteins", "Supplement", "Powder", "10 g, 20 g"],
    ["Elderberry", "Sambucol", "Immune Supplement", "Gummy / Syrup", "1 serving"],
    ["N-Acetyl Cysteine", "NAC", "Supplement", "Capsule", "600 mg"],
    ["Berberine", "Berberine HCl", "Metabolic Supplement", "Capsule", "500 mg"],
    ["Caffeine", "NoDoz, Vivarin", "Stimulant", "Tablet", "100 mg, 200 mg"],
    ["Glucosamine / Chondroitin", "Osteo Bi-Flex", "Joint Supplement", "Tablet", "1500/1200 mg"],
    ["Prenatal Vitamin", "Prenatal", "Vitamin", "Softgel / Tablet", "1 daily"],
    ["Cranberry", "AZO Cranberry", "Urinary Supplement", "Capsule", "500 mg"],
    ["Apple Cider Vinegar", "ACV", "Supplement", "Gummy / Capsule", "500 mg"],
  ];

  const ITEMS = RAW.map(([name, brands, category, form, strengths]) => ({
    name,
    brands: brands || "",
    category: category || "",
    form: form || "",
    strengths: strengths || "",
    _hay: `${name} ${brands} ${category} ${form}`.toLowerCase(),
  }));

  function searchLocal(query, limit = 12) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return ITEMS.slice(0, limit);
    const terms = q.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const it of ITEMS) {
      if (!terms.every((t) => it._hay.includes(t))) continue;
      let score = 0;
      const nl = it.name.toLowerCase();
      const bl = it.brands.toLowerCase();
      if (nl === q || bl === q) score += 100;
      else if (nl.startsWith(q)) score += 60;
      else if (bl.startsWith(q) || bl.includes(`, ${q}`)) score += 50;
      else if (nl.includes(q)) score += 30;
      else score += 10;
      scored.push([score, it]);
    }
    scored.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name));
    return scored.slice(0, limit).map((x) => x[1]);
  }

  async function searchRxNorm(query, limit = 12) {
    const q = String(query || "").trim();
    if (q.length < 2) return { items: [], suggestions: [], source: "rxnorm" };
    const url = `https://rxnav.nlm.nih.gov/REST/drugs.json?name=${encodeURIComponent(q)}`;
    const resp = await fetch(url, { headers: { Accept: "application/json" } });
    if (!resp.ok) throw new Error(`NIH RxNorm HTTP ${resp.status}`);
    const data = await resp.json();
    const groups = (data && data.drugGroup && data.drugGroup.conceptGroup) || [];
    const seen = new Set();
    const items = [];
    for (const g of groups) {
      for (const cp of (g && g.conceptProperties) || []) {
        const rawName = String(cp.synonym || cp.name || "").trim();
        if (!rawName || seen.has(rawName.toLowerCase())) continue;
        seen.add(rawName.toLowerCase());
        // Extract first strength (e.g. "20 MG") & form hint
        const sm = rawName.match(/(\d+(?:\.\d+)?\s*(?:MG|MCG|G|ML|IU|%)(?:\s*\/\s*\d*(?:\.\d+)?\s*(?:MG|MCG|ML))?)/i);
        const strength = sm ? sm[1].replace(/\s+/g, " ").toLowerCase() : "";
        let form = "";
        for (const f of ["Tablet", "Capsule", "Injection", "Solution", "Cream", "Gel", "Patch", "Inhaler", "Spray", "Drops", "Suspension", "Syrup", "Ointment", "Chewable"]) {
          if (rawName.toLowerCase().includes(f.toLowerCase())) { form = f; break; }
        }
        items.push({
          name: rawName.slice(0, 90),
          brands: cp.rxcui ? `RxCUI ${cp.rxcui}` : "",
          category: "NIH RxNorm",
          form,
          strengths: strength,
          rxcui: cp.rxcui || "",
        });
        if (items.length >= limit) break;
      }
      if (items.length >= limit) break;
    }
    let suggestions = [];
    if (!items.length) {
      try {
        const sUrl = `https://rxnav.nlm.nih.gov/REST/spellingsuggestions.json?name=${encodeURIComponent(q)}`;
        const sr = await fetch(sUrl);
        if (sr.ok) {
          const sd = await sr.json();
          suggestions = (((sd || {}).suggestionGroup || {}).suggestionList || {}).suggestion || [];
        }
      } catch {}
    }
    return { items, suggestions: suggestions.slice(0, 6), source: "rxnorm" };
  }

  function _esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function _guessMedType(cat) {
    const c = String(cat || "").toLowerCase();
    if (c.includes("vitamin")) return "vitamin";
    if (c.includes("supplement") || c.includes("mineral") || c.includes("hydration")) return "supplement";
    if (c.includes("allergy") || c.includes("cough") || c.includes("antacid") || c.includes("gas") || c.includes("laxative") || c.includes("pain / fever")) return "otc";
    return "prescription";
  }

  function _guessForm(rawForm) {
    const f = String(rawForm || "").toLowerCase();
    for (const key of ["tablet", "capsule", "liquid", "gummy", "injection", "inhaler", "patch", "drops", "cream"]) {
      if (f.includes(key)) return key;
    }
    return "other";
  }

  function _applyStrength(formEl, strengthText) {
    const m = String(strengthText || "").match(/(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml|iu|puff|drop|unit|pill)/i);
    if (!m) return;
    const amtInp = formEl.querySelector('[name="dosage_amount"]');
    const unitSel = formEl.querySelector('[name="dosage_unit"]');
    if (amtInp) amtInp.value = m[1];
    if (unitSel) {
      const target = m[2].toLowerCase() === "ml" ? "mL" : (m[2].toLowerCase() === "iu" ? "IU" : m[2].toLowerCase());
      if ([...unitSel.options].some((o) => o.value === target)) unitSel.value = target;
    }
  }

  function attachAutocomplete(formEl) {
    if (!formEl) return;
    const nameInp = formEl.querySelector('[name="name"]');
    if (!nameInp || nameInp.dataset.medAcBound === "1") return;
    nameInp.dataset.medAcBound = "1";

    const box = document.createElement("div");
    box.style.cssText = "margin-top:6px;border:1px solid rgba(128,128,128,0.28);border-radius:10px;padding:8px;background:rgba(128,128,128,0.06);display:none";
    const statusRow = document.createElement("div");
    statusRow.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;font-size:11px;opacity:0.85";
    const listWrap = document.createElement("div");
    listWrap.style.cssText = "display:flex;flex-direction:column;gap:4px;max-height:200px;overflow:auto";
    const strengthsWrap = document.createElement("div");
    strengthsWrap.style.cssText = "display:none;gap:5px;flex-wrap:wrap;margin-top:6px;padding-top:6px;border-top:1px solid rgba(128,128,128,0.2);align-items:center";
    box.appendChild(statusRow);
    box.appendChild(listWrap);
    box.appendChild(strengthsWrap);
    nameInp.parentElement.appendChild(box);

    let lastQuery = "";
    const renderItems = (items, label, suggestions = []) => {
      box.style.display = "block";
      statusRow.innerHTML = `<span>${_esc(label)}</span><button type="button" data-med-nih-btn="1" style="font-size:11px;padding:2px 8px;border-radius:6px;border:1px solid rgba(79,140,255,0.45);background:rgba(79,140,255,0.12);color:inherit;cursor:pointer">🌐 Search NIH RxNorm</button>`;
      const nihBtn = statusRow.querySelector("[data-med-nih-btn]");
      if (nihBtn) {
        nihBtn.onclick = async (e) => {
          e.preventDefault();
          const q = nameInp.value.trim();
          if (q.length < 2) { statusRow.firstChild.textContent = "Type at least 2 letters first."; return; }
          if (!confirm(`Search the public NIH RxNorm database for "${q}"?\n\nOnly the search word is sent (never your schedule or logs). For data-entry convenience only — NOT medical advice.`)) return;
          nihBtn.disabled = true;
          nihBtn.textContent = "Searching…";
          try {
            const res = await searchRxNorm(q, 12);
            renderItems(res.items, res.items.length ? `NIH RxNorm (${res.items.length} results • not medical advice)` : "No exact NIH RxNorm match", res.suggestions || []);
          } catch (err) {
            statusRow.firstChild.textContent = `NIH search failed: ${(err && err.message) || "offline"}`;
            nihBtn.disabled = false;
            nihBtn.textContent = "🌐 Retry NIH";
          }
        };
      }
      if (!items.length) {
        listWrap.innerHTML = `<div style="font-size:11.5px;opacity:0.75">${suggestions.length ? "Did you mean: " + suggestions.map((s) => `<button type="button" data-med-sug="${_esc(s)}" style="margin:2px;padding:2px 6px;border-radius:6px;border:1px solid rgba(128,128,128,0.35);background:transparent;color:inherit;cursor:pointer">${_esc(s)}</button>`).join("") : "No offline match — click Search NIH RxNorm above to query every U.S. drug."}</div>`;
        listWrap.querySelectorAll("[data-med-sug]").forEach((sb) => {
          sb.onclick = () => { nameInp.value = sb.dataset.medSug; nameInp.dispatchEvent(new Event("input")); };
        });
        return;
      }
      listWrap.innerHTML = items.map((it, idx) => `
        <button type="button" data-med-pick="${idx}" style="text-align:left;padding:6px 8px;border-radius:8px;border:1px solid rgba(128,128,128,0.22);background:rgba(128,128,128,0.05);color:inherit;cursor:pointer;display:flex;justify-content:space-between;gap:8px;align-items:center">
          <span style="min-width:0">
            <strong style="font-size:12px">${_esc(it.name)}</strong>
            ${it.brands ? `<span style="font-size:11px;opacity:0.72"> • ${_esc(it.brands)}</span>` : ""}
            <div style="font-size:10.5px;opacity:0.7">${_esc(it.category || "")}${it.form ? ` • ${_esc(it.form)}` : ""}</div>
          </span>
          <span style="font-size:10.5px;opacity:0.75;white-space:nowrap">${_esc(String(it.strengths || "").split(",")[0] || "")}</span>
        </button>
      `).join("");
      listWrap.querySelectorAll("[data-med-pick]").forEach((btn) => {
        btn.onclick = (e) => {
          e.preventDefault();
          const it = items[Number(btn.dataset.medPick)];
          if (!it) return;
          nameInp.value = it.name;
          const formSel = formEl.querySelector('[name="form"]');
          if (formSel && it.form) formSel.value = _guessForm(it.form);
          const typeSel = formEl.querySelector('[name="med_type"]');
          if (typeSel && it.category && it.category !== "NIH RxNorm") typeSel.value = _guessMedType(it.category);
          const strs = String(it.strengths || "").split(",").map((s) => s.trim()).filter(Boolean);
          if (strs.length === 1) {
            _applyStrength(formEl, strs[0]);
            strengthsWrap.style.display = "none";
          } else if (strs.length > 1) {
            strengthsWrap.style.display = "flex";
            strengthsWrap.innerHTML = `<span style="font-size:11px;opacity:0.75">Strength:</span>` + strs.map((st) => `<button type="button" data-med-str="${_esc(st)}" style="font-size:11px;padding:3px 8px;border-radius:999px;border:1px solid rgba(0,200,5,0.45);background:rgba(0,200,5,0.1);color:inherit;cursor:pointer">${_esc(st)}</button>`).join("");
            strengthsWrap.querySelectorAll("[data-med-str]").forEach((sb) => {
              sb.onclick = (ev) => { ev.preventDefault(); _applyStrength(formEl, sb.dataset.medStr); box.style.display = "none"; };
            });
          } else {
            strengthsWrap.style.display = "none";
          }
          listWrap.innerHTML = `<div style="font-size:11px;opacity:0.75">Selected <strong>${_esc(it.name)}</strong>${strs.length > 1 ? " — tap a strength below" : ""}. Not medical advice.</div>`;
        };
      });
    };

    nameInp.addEventListener("input", () => {
      const q = nameInp.value.trim();
      if (q === lastQuery) return;
      lastQuery = q;
      strengthsWrap.style.display = "none";
      if (!q) { box.style.display = "none"; return; }
      const hits = searchLocal(q, 8);
      renderItems(hits, `Offline catalog (${hits.length} match${hits.length === 1 ? "" : "es"} of ${ITEMS.length})`);
    });
  }

  return {
    count: ITEMS.length,
    getAll: () => ITEMS.slice(),
    searchLocal,
    searchRxNorm,
    attachAutocomplete,
  };
})();
