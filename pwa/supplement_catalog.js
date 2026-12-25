/* =====================================================================
 * LifeLedger Shared Offline Supplement Catalog Database
 * Single source of truth bundled into both Desktop (static/) & Mobile PWA (pwa/).
 *
 * Strictly local-first & zero-network by default.
 * DISCLAIMER: For personal tracking & reference only — NOT medical advice.
 * ===================================================================== */
window.LifeLedgerSupplementCatalog = (function () {
  "use strict";

  // Tuple: [name, aliases, category, form, commonDoses, timing, useFor, caution]
  const RAW = [
    // Running & Endurance Performance
    ["Sodium Bicarbonate (Bicarb)", "Bicarb, Baking Soda, Maurten Bicarb System, NaHCO3", "Running & Endurance", "Powder / Hydrogel", "0.2–0.3 g/kg, 15 g, 19 g, 25 g", "60–90 min pre-run / race", "Buffers acid buildup in hard intervals, 800m–10K, tempo & race efforts", "High GI upset risk — test in training, take with water & carbs. High sodium."],
    ["Beetroot Juice / Nitrates", "Beet It, Dietary Nitrates, Beet Powder", "Running & Endurance", "Liquid / Powder", "300–500 mg nitrates, 70 mL shot", "2–3 hrs pre-race / workout", "Nitric oxide boost for running economy & endurance efficiency", "Can temporarily color urine/stool pink; avoid antibacterial mouthwash."],
    ["Caffeine", "Caffeine Anhydrous, Espresso Shot, Caffeine Gum, Maurten Caf", "Running & Endurance", "Gum / Gel / Capsule", "100 mg, 200 mg, 3–6 mg/kg", "30–60 min pre-run", "Alertness, lower perceived effort & endurance race performance", "Can raise HR or disrupt sleep if taken late in the day."],
    ["Beta-Alanine", "Carnosyn", "Running & Endurance", "Powder / Capsule", "3.2 g, 4.8 g, 6.4 g daily", "Daily (split doses to reduce tingles)", "Builds muscle carnosine for 1–10 min high-intensity efforts", "Harmless tingling (paresthesia) — split doses or use sustained-release."],
    ["L-Citrulline / Citrulline Malate", "Citrulline", "Running & Endurance", "Powder", "6 g, 8 g (malate)", "30–60 min pre-workout", "Blood flow, nitric oxide & reduced perceived soreness", "Mild stomach sensitivity on empty stomach for some people."],
    ["Carbohydrate Gel / Drink Mix", "Maurten, GU, Precision Fuel, Maltodextrin, Fructose", "Running & Endurance", "Gel / Drink Mix", "25 g, 30 g, 40 g carbs", "During runs >60 min (60–90 g/hr)", "Sustained glycogen fueling for long runs & races", "Practice gut training with water during long runs."],
    ["Tart Cherry Extract", "Montmorency Cherry", "Running & Endurance", "Liquid / Capsule", "480 mg extract, 1–2 shots", "Post-run or evening", "Recovery, soreness reduction & sleep support during heavy mileage", "High natural sugar in juice concentrates."],
    ["Taurine", "L-Taurine", "Running & Endurance", "Powder / Capsule", "1 g, 2 g, 3 g", "30–60 min pre-workout or daily", "Endurance support, electrolyte balance & calmer caffeine feel", "Generally well tolerated."],
    ["Iron (Bisglycinate / Sulfate)", "Ferrous Bisglycinate, Slow-Fe, Ferritin Support", "Running & Endurance", "Capsule / Liquid", "18 mg, 25 mg, 45 mg, 65 mg", "Every other morning w/ Vitamin C", "Red blood cell / oxygen transport for endurance runners", "ONLY supplement if labs show low ferritin/iron — excess iron is harmful."],
    ["Cordyceps Mushroom", "Cordyceps Militaris", "Running & Endurance", "Capsule / Powder", "1,000 mg, 1,500 mg", "Morning or pre-workout", "Popular endurance / oxygen-utilization adaptogen", "Limited large human trials; verify third-party testing."],
    ["Quercetin", "Quercetin Phytosome", "Running & Endurance", "Capsule", "500 mg, 1,000 mg", "With meal", "Antioxidant & seasonal allergy/immune support during peak training", "May interact with certain Rx meds."],
    ["Astaxanthin", "Carotenoid", "Running & Endurance", "Softgel", "4 mg, 8 mg, 12 mg", "With meal containing fat", "Antioxidant & skin/eye recovery support for outdoor runners", "Oil-soluble — take with food."],
    ["Sodium Phosphate", "Trisodium Phosphate", "Running & Endurance", "Powder / Capsule", "1 g (×4/day loading)", "3–6 days pre-race (protocol)", "VO2 max / buffering loading protocol for endurance athletes", "Check kidney health & test carefully; high sodium."],
    ["Menthol Mouth Rinse / Lozenges", "Cooling Rinse", "Running & Endurance", "Liquid", "0.01% solution rinse", "During hot runs (rinse & spit)", "Heat perception relief on hot races/workouts", "Usually spit rather than swallow."],

    // Hydration & Electrolytes
    ["Electrolyte Mix", "LMNT, Liquid I.V., Nuun, Skratch, Precision Hydration", "Hydration & Electrolytes", "Powder / Tablet", "500 mg, 1,000 mg sodium", "Before, during, or after sweating", "Replaces sodium, potassium & magnesium lost in sweat", "Check sodium content if monitoring blood pressure."],
    ["Salt / Sodium Tabs", "SaltStick, Precision Salt Capsules", "Hydration & Electrolytes", "Capsule / Chew", "215 mg, 250 mg, 500 mg sodium", "Every 30–60 min in heat", "Fast sodium replacement on long/hot runs & disc golf rounds", "Always take with water."],
    ["Potassium Citrate", "Potassium", "Hydration & Electrolytes", "Powder / Capsule", "99 mg, 200 mg", "With food or post-workout", "Electrolyte balance & cramp prevention", "Do NOT megadose OTC potassium without medical advice."],
    ["Magnesium Glycinate", "Mag Glycinate, Bisglycinate", "Hydration & Electrolytes", "Capsule / Powder", "200 mg, 300 mg, 400 mg", "Evening / 1 hr before bed", "Muscle relaxation, recovery, cramps & deep sleep quality", "Gentle on stomach; check elemental Mg amount."],
    ["Magnesium Citrate", "Calm Magnesium", "Hydration & Electrolytes", "Powder / Capsule", "150 mg, 300 mg", "Evening", "Magnesium repletion & digestion regularity", "Higher doses can have a laxative effect."],
    ["Magnesium L-Threonate", "Magtein", "Hydration & Electrolytes", "Capsule", "144 mg elemental Mg", "Evening", "Cognitive focus & sleep support", "Pricier per mg elemental magnesium."],
    ["Magnesium Oxide", "Mag Ox", "Hydration & Electrolytes", "Tablet", "250 mg, 400 mg", "With meal", "Budget magnesium / digestion support", "Lower absorption than glycinate."],
    ["Calcium Citrate / Carbonate", "Calcium", "Hydration & Electrolytes", "Tablet / Chew", "500 mg, 600 mg", "With food (citrate anytime)", "Bone strength for high-impact running", "Separate from iron supplements for best absorption."],

    // Strength, Muscle & Recovery
    ["Creatine Monohydrate", "Creapure, Micronized Creatine", "Strength & Recovery", "Powder / Gummy", "3 g, 5 g daily", "Anytime daily (consistent)", "Strength, power, sprinting, recovery & cognitive resilience", "Increases intracellular water slightly (+1–3 lb normal); hydrate well."],
    ["Whey Protein Isolate / Concentrate", "Whey, Optimum Nutrition, Isopure", "Strength & Recovery", "Powder / Shake", "20 g, 25 g, 30 g protein", "Post-workout or meal top-off", "Convenient complete protein for recovery & daily target", "Isolate is easier if lactose-sensitive."],
    ["Casein Protein", "Micellar Casein", "Strength & Recovery", "Powder", "25 g, 30 g protein", "Before bed", "Slow-digesting protein for overnight recovery", "Thick texture; contains dairy."],
    ["Plant / Pea Protein", "Vegan Protein, Rice/Pea Blend", "Strength & Recovery", "Powder", "20 g, 25 g, 30 g protein", "Post-workout or anytime", "Dairy-free daily protein source", "Look for blended pea+rice for complete amino profile."],
    ["EAAs (Essential Amino Acids)", "Essential Aminos", "Strength & Recovery", "Powder", "6 g, 10 g", "Intra-workout or fasted run", "Full spectrum muscle protein synthesis support", "Less needed if hitting daily protein goal."],
    ["BCAAs", "Branched-Chain Amino Acids", "Strength & Recovery", "Powder", "5 g, 7 g, 10 g", "During workout", "Light flavored recovery sip during training", "EAAs or whey cover all amino acids better."],
    ["Collagen Peptides", "Hydrolyzed Collagen, Vital Proteins", "Strength & Recovery", "Powder", "10 g, 15 g, 20 g", "30–60 min pre-rehab/run w/ Vit C", "Tendon, ligament, joint & skin support", "Pair with 50 mg Vitamin C for tendon protocols."],
    ["HMB", "Beta-Hydroxy Beta-Methylbutyrate", "Strength & Recovery", "Capsule / Powder", "1.5 g, 3 g", "Daily / pre-workout", "Preserves lean muscle in heavy cuts or high mileage", "Most helpful during intense blocks or deficits."],
    ["L-Glutamine", "Glutamine", "Strength & Recovery", "Powder", "5 g, 10 g", "Post-workout or bedtime", "Gut lining & heavy training recovery support", "Usually mild/well tolerated."],
    ["L-Carnitine L-Tartrate", "LCLT", "Strength & Recovery", "Capsule / Liquid", "1 g, 2 g", "With carb meal / post-workout", "Recovery & exercise muscle soreness support", "Fishy smell in some forms; Acetyl form is for focus."],
    ["Betaine Anhydrous (TMG)", "Trimethylglycine", "Strength & Recovery", "Powder / Capsule", "1.25 g, 2.5 g", "Pre-workout or daily", "Power output & cellular hydration support", "Safe at standard 2.5 g dose."],
    ["ZMA", "Zinc Magnesium Aspartate", "Strength & Recovery", "Capsule", "1 serving (30mg Zn / 450mg Mg)", "Before bed (empty stomach)", "Overnight recovery & mineral support", "Avoid taking right with calcium/dairy."],

    // Vitamins & Essential Minerals
    ["Vitamin D3", "Cholecalciferol", "Vitamins & Minerals", "Softgel / Drops", "1,000 IU, 2,000 IU, 5,000 IU", "Morning with food/fat", "Bone density, immune health, mood & hormone support", "Check blood 25(OH)D periodically if taking 4,000+ IU daily."],
    ["Vitamin D3 + K2 (MK-7)", "D3+K2", "Vitamins & Minerals", "Softgel / Drops", "2,000–5,000 IU D3 / 90–100 mcg K2", "With fatty meal", "Calcium routing to bones alongside D3", "Avoid K2 if on warfarin without doctor approval."],
    ["Vitamin B12", "Methylcobalamin, Cyanocobalamin", "Vitamins & Minerals", "Sublingual / Capsule", "500 mcg, 1,000 mcg", "Morning", "Energy metabolism, nerve health & red blood cells", "Water-soluble; especially important on plant-based diets."],
    ["B-Complex", "Methylated B-Complex", "Vitamins & Minerals", "Capsule", "1 capsule", "Morning with breakfast", "Energy, stress & nervous system support", "Turns urine bright neon yellow (normal B2)."],
    ["Vitamin C", "Ascorbic Acid", "Vitamins & Minerals", "Capsule / Powder", "250 mg, 500 mg, 1,000 mg", "Anytime (pairs w/ Iron or Collagen)", "Immune support, antioxidant & iron/collagen absorption", "Avoid mega-dosing right before workouts if adapting."],
    ["Zinc", "Zinc Picolinate, Zinc Glycinate", "Vitamins & Minerals", "Capsule / Lozenge", "15 mg, 25 mg, 30 mg", "With food (prevents nausea)", "Immune function, recovery & skin", "Long-term 30+ mg/day can deplete copper."],
    ["Multivitamin", "Daily Multi", "Vitamins & Minerals", "Capsule / Gummy", "1 serving", "With largest meal", "Daily nutritional insurance policy", "Avoid taking on an empty stomach."],
    ["Folate (L-Methylfolate)", "Vitamin B9", "Vitamins & Minerals", "Capsule", "400 mcg, 800 mcg", "Morning", "Cell repair & homocysteine support", "Preferred over synthetic folic acid for some."],
    ["Biotin", "Vitamin B7", "Vitamins & Minerals", "Capsule / Gummy", "1,000 mcg, 5,000 mcg", "Morning", "Hair, skin & nails", "Pause 48–72 hrs before blood lab tests (can skew thyroid/troponin labs)."],
    ["Copper", "Copper Bisglycinate", "Vitamins & Minerals", "Capsule", "1 mg, 2 mg", "With meal (away from high Zinc)", "Balance when taking daily Zinc", "Don't megadose."],
    ["Selenium", "Selenomethionine", "Vitamins & Minerals", "Capsule", "100 mcg, 200 mcg", "With meal", "Thyroid & antioxidant support", "1–2 Brazil nuts also covers daily intake."],

    // Heart, Joint & Gut
    ["Omega-3 / Fish Oil", "EPA / DHA, Krill Oil, Algae Omega", "Heart, Joint & Gut", "Softgel / Liquid", "1,000 mg, 2,000 mg (EPA+DHA)", "With meal", "Heart health, inflammation, joints & brain health", "Look for total EPA+DHA on label, not just 'fish oil' mg."],
    ["Turmeric / Curcumin", "Curcumin + Piperine, Meriva", "Heart, Joint & Gut", "Capsule", "500 mg, 1,000 mg", "With meal", "Joint comfort & systemic inflammation recovery", "Check interactions if on blood thinners."],
    ["Glucosamine & Chondroitin", "Joint Support", "Heart, Joint & Gut", "Capsule / Tablet", "1,500 mg / 1,200 mg", "With meal", "Joint cartilage comfort", "Often sourced from shellfish — verify allergen label."],
    ["MSM", "Methylsulfonylmethane", "Heart, Joint & Gut", "Powder / Capsule", "1,500 mg, 3,000 mg", "With meal", "Joint mobility & exercise recovery", "Generally mild."],
    ["CoQ10 (Ubiquinol)", "Coenzyme Q10", "Heart, Joint & Gut", "Softgel", "100 mg, 200 mg", "With fatty meal", "Cellular energy & heart health (popular w/ statins)", "Take earlier in day if stimulating."],
    ["Probiotic", "Lactobacillus / Bifidobacterium", "Heart, Joint & Gut", "Capsule", "10B, 25B, 50B CFU", "Morning or with meal", "Gut microbiome, digestion & immunity", "Check if strain requires refrigeration."],
    ["Psyllium Husk / Fiber", "Metamucil, Prebiotic Fiber", "Heart, Joint & Gut", "Powder / Capsule", "5 g, 10 g", "With full glass of water", "Digestion, regularity & cholesterol support", "Space 2 hrs away from medications."],
    ["Digestive Enzymes", "Bromelain, Lactase, Papain", "Heart, Joint & Gut", "Capsule", "1 capsule", "Right before meal", "Helps break down heavy/protein-rich or dairy meals", "Match enzyme blend to food trigger."],
    ["Berberine", "Berberine HCl", "Heart, Joint & Gut", "Capsule", "500 mg (1–3×/day)", "Before carb meals", "Blood sugar & metabolic support", "Can interact with Rx meds — check with doctor."],

    // Sleep, Focus & Stress
    ["Melatonin", "Sleep Hormone", "Sleep, Focus & Stress", "Sublingual / Gummy", "0.3 mg, 0.5 mg, 1 mg, 3 mg", "30–60 min before bed", "Falling asleep faster, travel & jet lag", "Lower doses (0.3–1 mg) often work better with less grogginess."],
    ["L-Theanine", "Theanine", "Sleep, Focus & Stress", "Capsule", "100 mg, 200 mg", "Morning w/ caffeine or evening", "Smooth calm focus (takes edge off caffeine) & wind-down", "Very well tolerated, non-drowsy."],
    ["Ashwagandha", "KSM-66, Sensoril", "Sleep, Focus & Stress", "Capsule / Gummy", "300 mg, 600 mg", "Evening or split AM/PM", "Stress/cortisol resilience & sleep", "Some people cycle off every 8 weeks; check thyroid meds."],
    ["Glycine", "L-Glycine", "Sleep, Focus & Stress", "Powder / Capsule", "3 g", "30–60 min before bed", "Sleep quality, thermoregulation & recovery", "Slightly sweet powder mixes easily in warm tea/water."],
    ["Rhodiola Rosea", "Rhodiola", "Sleep, Focus & Stress", "Capsule", "200 mg, 400 mg", "Morning (empty stomach)", "Fatigue resistance & mental endurance", "Can feel stimulating if taken too late."],
    ["Lion's Mane", "Hericium Erinaceus", "Sleep, Focus & Stress", "Capsule / Powder", "500 mg, 1,000 mg", "Morning", "Cognitive clarity & focus", "Verify fruiting-body extract."],
    ["Alpha-GPC", "Choline", "Sleep, Focus & Stress", "Capsule", "150 mg, 300 mg", "Pre-workout or morning", "Focus, mind-muscle connection & choline source", "Mild headache if overdosed."],
    ["NAC (N-Acetylcysteine)", "NAC", "Sleep, Focus & Stress", "Capsule", "600 mg, 1,200 mg", "Morning or between meals", "Antioxidant (glutathione precursor) & respiratory support", "Can have a slight sulfur smell."],
    ["Apigenin", "Chamomile Extract", "Sleep, Focus & Stress", "Capsule", "50 mg", "30–60 min before bed", "Gentle evening wind-down & sleep latency", "Mild relaxation effect."],
    ["Lemon Balm", "Melissa Officinalis", "Sleep, Focus & Stress", "Capsule / Tea", "300 mg, 600 mg", "Evening", "Calm & sleep support", "Often paired with magnesium or theanine."],
  ];

  const ITEMS = RAW.map(([name, aliases, category, form, commonDoses, timing, useFor, caution], idx) => ({
    id: `sup_${idx + 1}`,
    name,
    aliases,
    category,
    form,
    commonDoses,
    timing,
    useFor,
    caution,
  }));

  const CATEGORIES = Array.from(new Set(ITEMS.map((x) => x.category)));

  function search(query = "", category = "", limit = 100) {
    const q = String(query || "").trim().toLowerCase();
    const cat = String(category || "").trim();
    const out = ITEMS.filter((it) => {
      if (cat && cat !== "All" && it.category !== cat) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        it.aliases.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.useFor.toLowerCase().includes(q) ||
        it.timing.toLowerCase().includes(q)
      );
    });
    return out.slice(0, Math.max(1, limit));
  }

  function getById(id) {
    return ITEMS.find((x) => x.id === id) || null;
  }

  return {
    ITEMS,
    CATEGORIES,
    count: ITEMS.length,
    search,
    getById,
  };
})();
