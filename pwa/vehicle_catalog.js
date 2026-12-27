/* LifeLedger Vehicle Specs & Maintenance Database (offline-first, shared Desktop + Mobile) */
(function (global) {
  "use strict";

  const BASE_SCHEDULES = {
    gas: [
      { name: "Oil & Filter Change", category: "oil", interval_miles: 5000, interval_months: 6, est_cost: 65, notes: "Check oil spec on vehicle card; synthetic often lasts 7,500 mi." },
      { name: "Tire Rotation & Tread Check", category: "tires", interval_miles: 6000, interval_months: 6, est_cost: 35, notes: "Check tire pressures (cold) and inspect for uneven wear." },
      { name: "Cabin Air Filter", category: "filters", interval_miles: 15000, interval_months: 12, est_cost: 25, notes: "Usually behind glovebox — easy 5-min DIY." },
      { name: "Engine Air Filter", category: "filters", interval_miles: 30000, interval_months: 24, est_cost: 30, notes: "Check sooner if driving on dusty/gravel roads." },
      { name: "Wiper Blades", category: "wipers", interval_miles: 12000, interval_months: 12, est_cost: 35, notes: "Replace before winter or when streaking starts." },
      { name: "Brake Pad & Rotor Inspection", category: "brakes", interval_miles: 25000, interval_months: 24, est_cost: 50, notes: "Measure pad thickness; replace pads below 3 mm." },
      { name: "Brake Fluid Flush", category: "brakes", interval_miles: 30000, interval_months: 36, est_cost: 120, notes: "Brake fluid absorbs moisture over time (typically DOT 3/4)." },
      { name: "Wheel Alignment Check", category: "tires", interval_miles: 30000, interval_months: 24, est_cost: 110, notes: "Recommended after potholes, curb hits, or new tires." },
      { name: "Transmission / CVT Fluid", category: "transmission", interval_miles: 45000, interval_months: 48, est_cost: 185, notes: "Drain & fill preferred over high-pressure flush on most models." },
      { name: "Battery Health Check / Replace", category: "battery", interval_miles: 45000, interval_months: 48, est_cost: 180, notes: "Load-test before extreme winter cold." },
      { name: "Coolant / Antifreeze Flush", category: "fluids", interval_miles: 60000, interval_months: 60, est_cost: 150, notes: "Use OEM-matched coolant chemistry." },
      { name: "Spark Plugs", category: "engine", interval_miles: 60000, interval_months: 72, est_cost: 220, notes: "Iridium plugs on newer engines often go 90k–100k mi." },
      { name: "Serpentine / Drive Belt", category: "engine", interval_miles: 90000, interval_months: 84, est_cost: 160, notes: "Inspect for glazing, cracks, or squealing." },
      { name: "Registration / Renewal", category: "registration", interval_miles: null, interval_months: 12, est_cost: 120, notes: "Annual tags / state registration renewal." },
    ],
    hybrid: [
      { name: "Oil & Filter Change", category: "oil", interval_miles: 7500, interval_months: 12, est_cost: 70, notes: "Full synthetic; follow severe-duty 5k mi if lots of short trips." },
      { name: "Tire Rotation & Pressure Check", category: "tires", interval_miles: 6000, interval_months: 6, est_cost: 35, notes: "Low-rolling-resistance tires maximize MPG." },
      { name: "Cabin Air Filter", category: "filters", interval_miles: 15000, interval_months: 12, est_cost: 25, notes: "Replace yearly for HVAC efficiency." },
      { name: "Hybrid Battery Cooling Fan Filter", category: "filters", interval_miles: 20000, interval_months: 18, est_cost: 35, notes: "Clean/replace vent filter under rear seat or trunk trim." },
      { name: "Engine Air Filter", category: "filters", interval_miles: 30000, interval_months: 24, est_cost: 30, notes: "Inspect every oil change." },
      { name: "Wiper Blades", category: "wipers", interval_miles: 12000, interval_months: 12, est_cost: 35, notes: "Annual replacement recommended." },
      { name: "Brake Inspection & Slide Pin Lube", category: "brakes", interval_miles: 30000, interval_months: 24, est_cost: 70, notes: "Regen braking saves pads — keep calipers lubricated against rust." },
      { name: "Brake Fluid Flush", category: "brakes", interval_miles: 30000, interval_months: 36, est_cost: 130, notes: "DOT 3/4 moisture flush." },
      { name: "eCVT / Hybrid Transaxle Fluid", category: "transmission", interval_miles: 60000, interval_months: 60, est_cost: 180, notes: "OEM hybrid ATF/WS fluid only." },
      { name: "12V Auxiliary Battery Test", category: "battery", interval_miles: 45000, interval_months: 48, est_cost: 190, notes: "Weak 12V battery causes hybrid warning codes." },
      { name: "Engine & Inverter Coolant Flush", category: "fluids", interval_miles: 100000, interval_months: 84, est_cost: 220, notes: "Service both ICE and hybrid inverter loops." },
      { name: "Spark Plugs", category: "engine", interval_miles: 100000, interval_months: 96, est_cost: 240, notes: "Long-life iridium plugs." },
      { name: "Registration / Renewal", category: "registration", interval_miles: null, interval_months: 12, est_cost: 140, notes: "Annual tags / registration renewal." },
    ],
    ev: [
      { name: "Tire Rotation & Tread Check", category: "tires", interval_miles: 6250, interval_months: 6, est_cost: 40, notes: "EV instant torque wears tires faster — rotate strictly on schedule." },
      { name: "Wiper Blades & Washer Fluid", category: "wipers", interval_miles: 12000, interval_months: 12, est_cost: 35, notes: "Keep glass clean for autopilot/driver-assist cameras." },
      { name: "Cabin Air / HEPA Filter", category: "filters", interval_miles: 20000, interval_months: 24, est_cost: 45, notes: "Replace every 1–2 years (sooner if musty A/C smell)." },
      { name: "Brake Caliper Clean & Lubricate", category: "brakes", interval_miles: 12500, interval_months: 12, est_cost: 95, notes: "Critical in cold/salted climates since regen braking rarely uses pads." },
      { name: "Brake Fluid Test / Flush", category: "brakes", interval_miles: 40000, interval_months: 48, est_cost: 130, notes: "Test moisture content every 2 years; flush as needed." },
      { name: "Wheel Alignment Check", category: "tires", interval_miles: 25000, interval_months: 24, est_cost: 130, notes: "Prevents premature inner-edge tire wear on heavy EVs." },
      { name: "A/C Desiccant Bag & Coolant Check", category: "fluids", interval_miles: 50000, interval_months: 48, est_cost: 210, notes: "Maintains heat pump / battery thermal conditioning." },
      { name: "12V / 16V Low-Voltage Battery Check", category: "battery", interval_miles: 45000, interval_months: 48, est_cost: 160, notes: "Check health before freezing winter temps." },
      { name: "Drive Unit / Reduction Gear Fluid", category: "transmission", interval_miles: 100000, interval_months: 96, est_cost: 220, notes: "Preventive fluid change for long-term motor bearing life." },
      { name: "Registration / EV Road Fee", category: "registration", interval_miles: null, interval_months: 12, est_cost: 220, notes: "Annual registration (many states include EV surcharge)." },
    ],
    truck: [
      { name: "Oil & Filter Change", category: "oil", interval_miles: 5000, interval_months: 6, est_cost: 85, notes: "Shorten to 3,500–4,000 mi if towing or heavy idling." },
      { name: "Tire Rotation & Pressure Check", category: "tires", interval_miles: 6000, interval_months: 6, est_cost: 45, notes: "Inspect sidewalls & rotate all-terrain tires evenly." },
      { name: "Cabin Air Filter", category: "filters", interval_miles: 15000, interval_months: 12, est_cost: 30, notes: "Replace yearly." },
      { name: "Engine Air Filter", category: "filters", interval_miles: 25000, interval_months: 24, est_cost: 40, notes: "Replace sooner for dirt/off-road use." },
      { name: "Wiper Blades", category: "wipers", interval_miles: 12000, interval_months: 12, est_cost: 40, notes: "Annual replacement." },
      { name: "Brake Pad & Rotor Inspection", category: "brakes", interval_miles: 25000, interval_months: 24, est_cost: 60, notes: "Check heavy-duty pads sooner if towing." },
      { name: "Brake Fluid Flush", category: "brakes", interval_miles: 30000, interval_months: 36, est_cost: 140, notes: "DOT 3/4 flush." },
      { name: "Front & Rear Differential Fluid", category: "fluids", interval_miles: 35000, interval_months: 36, est_cost: 220, notes: "Essential on 4WD/AWD trucks & towing rigs." },
      { name: "Transfer Case Fluid (4WD)", category: "fluids", interval_miles: 40000, interval_months: 48, est_cost: 140, notes: "Use OEM transfer case spec fluid." },
      { name: "Transmission Fluid & Filter", category: "transmission", interval_miles: 50000, interval_months: 48, est_cost: 280, notes: "Crucial for transmission longevity under load." },
      { name: "Wheel Alignment & Suspension Check", category: "tires", interval_miles: 30000, interval_months: 24, est_cost: 130, notes: "Inspect ball joints, tie rods, and shocks." },
      { name: "Battery Health Check / Replace", category: "battery", interval_miles: 45000, interval_months: 48, est_cost: 210, notes: "High-CCA battery important for cold starts." },
      { name: "Coolant Flush", category: "fluids", interval_miles: 60000, interval_months: 60, est_cost: 180, notes: "OEM coolant spec." },
      { name: "Spark Plugs", category: "engine", interval_miles: 80000, interval_months: 72, est_cost: 320, notes: "V6/V8 engines require 6–8 plugs." },
      { name: "Registration / Renewal", category: "registration", interval_miles: null, interval_months: 12, est_cost: 180, notes: "Annual tags / truck plate fee." },
    ],
    diesel: [
      { name: "Diesel Oil & Filter Change", category: "oil", interval_miles: 7500, interval_months: 6, est_cost: 165, notes: "Heavy-duty CK-4 diesel oil (typically 10–15 qt)." },
      { name: "Fuel Filter(s) Replacement", category: "filters", interval_miles: 15000, interval_months: 12, est_cost: 130, notes: "Critical for high-pressure fuel injectors & water separation." },
      { name: "DEF Fluid Top-Off / Check", category: "fluids", interval_miles: 5000, interval_months: 6, est_cost: 25, notes: "Keep DEF fresh; don't store jugs in direct sun." },
      { name: "Tire Rotation & Pressure Check", category: "tires", interval_miles: 6000, interval_months: 6, est_cost: 50, notes: "Heavy-duty LT tires run higher PSI." },
      { name: "Engine Air Filter", category: "filters", interval_miles: 20000, interval_months: 18, est_cost: 55, notes: "Check restriction gauge regularly." },
      { name: "Cabin Air Filter", category: "filters", interval_miles: 15000, interval_months: 12, est_cost: 30, notes: "Annual replacement." },
      { name: "Wiper Blades", category: "wipers", interval_miles: 12000, interval_months: 12, est_cost: 40, notes: "Annual replacement." },
      { name: "Brake Inspection", category: "brakes", interval_miles: 25000, interval_months: 24, est_cost: 70, notes: "Check pads/rotors & trailer brake controller." },
      { name: "Transmission Fluid & Filters", category: "transmission", interval_miles: 45000, interval_months: 48, est_cost: 340, notes: "Service earlier if towing heavy loads." },
      { name: "Differentials & Transfer Case Fluid", category: "fluids", interval_miles: 35000, interval_months: 36, est_cost: 260, notes: "Front/rear axles + transfer case." },
      { name: "Dual Battery Health Check", category: "battery", interval_miles: 45000, interval_months: 48, est_cost: 380, notes: "Replace both batteries together when weak." },
      { name: "Coolant Flush & Additive Check", category: "fluids", interval_miles: 60000, interval_months: 60, est_cost: 240, notes: "Prevent cavitation and check EGR cooler." },
      { name: "Registration / Renewal", category: "registration", interval_miles: null, interval_months: 12, est_cost: 220, notes: "Annual tags / commercial or weight fee." },
    ],
  };

  // Curated database of popular vehicles with real-world specs & tailored overrides
  const MODELS = [
    // Honda
    { make: "Honda", model: "Civic", years: "2016–2026", powertrain: "gas", fuel_type: "87 Octane Gas (91 rec. for turbo/Si)", oil_spec: "0W-20 Full Synth (3.7 qt)", tire_size: "235/40R18 (Sport/Si) / 215/50R17", coolant_spec: "Honda Type 2 Blue", trans_fluid: "Honda HCF-2 (CVT, every 30k mi)", brake_fluid: "DOT 3", wiper_sizes: "26\" / 18\"", battery_group: "Group 51R", extra: [{ name: "CVT Fluid Drain & Fill", category: "transmission", interval_miles: 30000, interval_months: 36, est_cost: 150, notes: "Honda HCF-2 fluid only — critical for CVT life." }] },
    { make: "Honda", model: "Civic", years: "2006–2015", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (3.9 qt) / 5W-20", tire_size: "205/55R16", coolant_spec: "Honda Type 2 Blue", trans_fluid: "Honda DW-1 ATF / MTF", brake_fluid: "DOT 3", wiper_sizes: "26\" / 22\"", battery_group: "Group 51R" },
    { make: "Honda", model: "Accord", years: "2018–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (3.7–4.4 qt)", tire_size: "225/50R17 / 235/40R19", coolant_spec: "Honda Type 2 Blue", trans_fluid: "Honda HCF-2 / ATF 2.0", brake_fluid: "DOT 3", wiper_sizes: "26\" / 19\"", battery_group: "Group 51R / H5" },
    { make: "Honda", model: "CR-V", years: "2017–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (3.7 qt)", tire_size: "235/60R18", coolant_spec: "Honda Type 2 Blue", trans_fluid: "Honda HCF-2 CVT", brake_fluid: "DOT 3", wiper_sizes: "26\" / 16\" / 12\" rear", battery_group: "Group 51R", extra: [{ name: "Rear Differential Fluid (AWD)", category: "fluids", interval_miles: 30000, interval_months: 36, est_cost: 110, notes: "Honda Dual Pump Fluid II." }] },
    { make: "Honda", model: "CR-V Hybrid", years: "2020–2026", powertrain: "hybrid", fuel_type: "87 Octane Gas / Hybrid", oil_spec: "0W-20 Full Synth (4.2 qt)", tire_size: "235/60R18", coolant_spec: "Honda Type 2 Blue", trans_fluid: "Honda DW-1 / eCVT", brake_fluid: "DOT 3", wiper_sizes: "26\" / 16\"", battery_group: "Group 51R" },
    { make: "Honda", model: "Pilot", years: "2016–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (5.7 qt)", tire_size: "245/60R18 / 245/50R20", coolant_spec: "Honda Type 2 Blue", trans_fluid: "Honda ATF-Type 3.1 / 2.0", brake_fluid: "DOT 3", wiper_sizes: "26\" / 20\"", battery_group: "Group H6 / 24F" },
    { make: "Honda", model: "Odyssey", years: "2018–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (5.7 qt)", tire_size: "235/60R18 / 235/55R19", coolant_spec: "Honda Type 2 Blue", trans_fluid: "Honda ATF Type 2.0", brake_fluid: "DOT 3", wiper_sizes: "26\" / 22\"", battery_group: "Group H6" },
    // Toyota
    { make: "Toyota", model: "Corolla", years: "2014–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-16 or 0W-20 Full Synth (4.4 qt)", tire_size: "205/55R16 / 225/40R18", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota CVT FE", brake_fluid: "DOT 3", wiper_sizes: "26\" / 16\"", battery_group: "Group 35 / H5" },
    { make: "Toyota", model: "Camry", years: "2018–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-16 Full Synth (4.8 qt)", tire_size: "215/55R17 / 235/45R18", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "26\" / 20\"", battery_group: "Group H5 / 24F" },
    { make: "Toyota", model: "Camry Hybrid", years: "2018–2026", powertrain: "hybrid", fuel_type: "87 Octane Gas / Hybrid", oil_spec: "0W-16 Full Synth (4.8 qt)", tire_size: "215/55R17 / 235/45R18", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "26\" / 20\"", battery_group: "Group H5" },
    { make: "Toyota", model: "RAV4", years: "2019–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-16 Full Synth (4.8 qt)", tire_size: "225/65R17 / 235/55R19", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "26\" / 16\" / 12\" rear", battery_group: "Group H5 / H6" },
    { make: "Toyota", model: "RAV4 Hybrid", years: "2019–2026", powertrain: "hybrid", fuel_type: "87 Octane Gas / Hybrid", oil_spec: "0W-16 Full Synth (4.8 qt)", tire_size: "225/65R17 / 225/60R18", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "26\" / 16\"", battery_group: "Group H5" },
    { make: "Toyota", model: "Prius", years: "2016–2026", powertrain: "hybrid", fuel_type: "87 Octane Gas / Hybrid", oil_spec: "0W-16 / 0W-20 Full Synth (4.4 qt)", tire_size: "195/65R15 / 195/50R19", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "28\" / 16\"", battery_group: "Group H4 / S46B24R" },
    { make: "Toyota", model: "Tacoma", years: "2016–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (6.2 qt)", tire_size: "245/75R16 / 265/70R16", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "22\" / 20\"", battery_group: "Group 24F / 27F" },
    { make: "Toyota", model: "Tundra", years: "2014–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (7.3–8.5 qt)", tire_size: "255/70R18 / 275/65R18", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "26\" / 22\"", battery_group: "Group 27F / H7" },
    { make: "Toyota", model: "4Runner", years: "2010–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (6.6 qt)", tire_size: "265/70R17", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "24\" / 20\"", battery_group: "Group 24F" },
    { make: "Toyota", model: "Highlander", years: "2017–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (5.8 qt)", tire_size: "235/65R18 / 235/55R20", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "26\" / 20\"", battery_group: "Group 24F / H6" },
    // Ford
    { make: "Ford", model: "F-150", years: "2015–2026", powertrain: "truck", fuel_type: "87 Octane Gas (91 rec. towing EcoBoost)", oil_spec: "5W-30 Full Synth (6.0–7.7 qt)", tire_size: "275/65R18 / 275/60R20", coolant_spec: "Motorcraft Yellow", trans_fluid: "Motorcraft Mercon ULV (10-spd)", brake_fluid: "DOT 4 LV", wiper_sizes: "22\" / 22\"", battery_group: "Group H6 / H7" },
    { make: "Ford", model: "Mustang", years: "2015–2026", powertrain: "gas", fuel_type: "91+ Premium (EcoBoost/GT)", oil_spec: "5W-30 (Eco) / 5W-20 or 5W-30 (5.0 GT, 10 qt)", tire_size: "235/50R18 / 255/40R19", coolant_spec: "Motorcraft Yellow", trans_fluid: "Mercon ULV / LV", brake_fluid: "DOT 4 LV", wiper_sizes: "22\" / 20\"", battery_group: "Group 96R" },
    { make: "Ford", model: "Explorer", years: "2020–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "5W-30 Full Synth (6.0 qt)", tire_size: "255/65R18 / 255/55R20", coolant_spec: "Motorcraft Yellow", trans_fluid: "Mercon ULV", brake_fluid: "DOT 4 LV", wiper_sizes: "26\" / 20\"", battery_group: "Group H6" },
    { make: "Ford", model: "Escape", years: "2020–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "5W-20 / 5W-30 Full Synth (4.3–5.7 qt)", tire_size: "225/65R17 / 225/60R18", coolant_spec: "Motorcraft Yellow", trans_fluid: "Mercon ULV", brake_fluid: "DOT 4 LV", wiper_sizes: "24\" / 19\"", battery_group: "Group H6" },
    { make: "Ford", model: "Ranger", years: "2019–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "5W-30 Full Synth (6.2 qt)", tire_size: "255/65R17 / 265/65R17", coolant_spec: "Motorcraft Yellow", trans_fluid: "Mercon ULV", brake_fluid: "DOT 4 LV", wiper_sizes: "22\" / 18\"", battery_group: "Group H6" },
    { make: "Ford", model: "Bronco", years: "2021–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "5W-30 Full Synth (6.0 qt)", tire_size: "255/75R17 / 285/70R17", coolant_spec: "Motorcraft Yellow", trans_fluid: "Mercon ULV", brake_fluid: "DOT 4 LV", wiper_sizes: "16\" / 16\"", battery_group: "Group H6" },
    { make: "Ford", model: "F-250 PowerStroke", years: "2017–2026", powertrain: "diesel", fuel_type: "Ultra-Low Sulfur Diesel + DEF", oil_spec: "10W-30 / 5W-40 CK-4 Diesel (13 qt)", tire_size: "275/65R18 / 275/65R20", coolant_spec: "Motorcraft Yellow", trans_fluid: "Mercon ULV", brake_fluid: "DOT 4 LV", wiper_sizes: "22\" / 22\"", battery_group: "Dual Group 65" },
    { make: "Ford", model: "Mustang Mach-E", years: "2021–2026", powertrain: "ev", fuel_type: "Electric (EV)", oil_spec: "None (Electric)", tire_size: "225/60R18 / 245/45R20", coolant_spec: "Motorcraft Yellow EV", trans_fluid: "EV Drive Unit Fluid", brake_fluid: "DOT 4 LV", wiper_sizes: "24\" / 20\"", battery_group: "12V AGM" },
    // Chevrolet / GMC
    { make: "Chevrolet", model: "Silverado 1500", years: "2019–2026", powertrain: "truck", fuel_type: "87 Octane Gas (91 rec. 6.2L)", oil_spec: "0W-20 dexos1 Full Synth (8.0 qt)", tire_size: "265/65R18 / 275/60R20", coolant_spec: "Dex-Cool Orange", trans_fluid: "Dexron HP / ULV", brake_fluid: "DOT 4", wiper_sizes: "22\" / 22\"", battery_group: "Group H7" },
    { make: "Chevrolet", model: "Equinox", years: "2018–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 dexos1 Full Synth (4.2 qt)", tire_size: "225/65R17 / 225/60R18", coolant_spec: "Dex-Cool Orange", trans_fluid: "Dexron VI", brake_fluid: "DOT 3/4", wiper_sizes: "24\" / 18\"", battery_group: "Group H6" },
    { make: "Chevrolet", model: "Malibu", years: "2016–2025", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 dexos1 Full Synth (4.2 qt)", tire_size: "225/55R17 / 245/45R18", coolant_spec: "Dex-Cool Orange", trans_fluid: "GM CVT / Dexron VI", brake_fluid: "DOT 3", wiper_sizes: "26\" / 18\"", battery_group: "Group H6" },
    { make: "Chevrolet", model: "Tahoe", years: "2021–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "0W-20 dexos1 Full Synth (8.0 qt)", tire_size: "265/65R18 / 275/60R20", coolant_spec: "Dex-Cool Orange", trans_fluid: "Dexron ULV", brake_fluid: "DOT 4", wiper_sizes: "22\" / 22\"", battery_group: "Group H7" },
    { make: "Chevrolet", model: "Colorado", years: "2015–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "5W-30 / 0W-20 dexos1 (5.7–6.0 qt)", tire_size: "255/65R17 / 265/65R17", coolant_spec: "Dex-Cool Orange", trans_fluid: "Dexron HP", brake_fluid: "DOT 3/4", wiper_sizes: "22\" / 18\"", battery_group: "Group H6" },
    { make: "GMC", model: "Sierra 1500", years: "2019–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "0W-20 dexos1 Full Synth (8.0 qt)", tire_size: "265/65R18 / 275/60R20", coolant_spec: "Dex-Cool Orange", trans_fluid: "Dexron HP / ULV", brake_fluid: "DOT 4", wiper_sizes: "22\" / 22\"", battery_group: "Group H7" },
    // Ram / Dodge / Jeep
    { make: "Ram", model: "1500", years: "2019–2026", powertrain: "truck", fuel_type: "87–89 Octane Gas (Hemi 89 rec.)", oil_spec: "5W-20 / 0W-20 Full Synth (7.0 qt)", tire_size: "275/65R18 / 275/55R20", coolant_spec: "Mopar OAT Purple", trans_fluid: "ZF Lifeguard 8 / 9", brake_fluid: "DOT 3", wiper_sizes: "22\" / 22\"", battery_group: "Group H7" },
    { make: "Ram", model: "2500 Cummins", years: "2019–2026", powertrain: "diesel", fuel_type: "Ultra-Low Sulfur Diesel + DEF", oil_spec: "10W-30 / 5W-40 CK-4 Diesel (12 qt)", tire_size: "275/70R18", coolant_spec: "Mopar OAT Purple", trans_fluid: "ATF+4 / Aisin AS69RC", brake_fluid: "DOT 3", wiper_sizes: "22\" / 22\"", battery_group: "Dual Group 94R / H7" },
    { make: "Jeep", model: "Wrangler", years: "2018–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (5.0 qt)", tire_size: "245/75R17 / 285/70R17", coolant_spec: "Mopar OAT Purple", trans_fluid: "ZF 8-spd ATF", brake_fluid: "DOT 3", wiper_sizes: "15\" / 15\"", battery_group: "Group H6 / H7" },
    { make: "Jeep", model: "Grand Cherokee", years: "2014–2026", powertrain: "truck", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (5.0 qt)", tire_size: "265/60R18 / 265/50R20", coolant_spec: "Mopar OAT Purple", trans_fluid: "ZF Lifeguard 8", brake_fluid: "DOT 3", wiper_sizes: "22\" / 21\"", battery_group: "Group H7" },
    // Subaru
    { make: "Subaru", model: "Outback", years: "2015–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (5.1 qt)", tire_size: "225/65R17 / 225/60R18", coolant_spec: "Subaru Super Coolant Blue", trans_fluid: "Subaru Lineartronic CVTF-II", brake_fluid: "DOT 3", wiper_sizes: "26\" / 17\"", battery_group: "Group 25 / H5", extra: [{ name: "Front & Rear Differential Fluid (AWD)", category: "fluids", interval_miles: 30000, interval_months: 36, est_cost: 160, notes: "75W-90 gear oil — important for Subaru Symmetrical AWD." }] },
    { make: "Subaru", model: "Forester", years: "2014–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (5.1 qt)", tire_size: "225/60R17 / 225/55R18", coolant_spec: "Subaru Super Coolant Blue", trans_fluid: "Subaru CVTF-II", brake_fluid: "DOT 3", wiper_sizes: "26\" / 17\"", battery_group: "Group 35", extra: [{ name: "Front & Rear Differential Fluid (AWD)", category: "fluids", interval_miles: 30000, interval_months: 36, est_cost: 160, notes: "75W-90 gear oil." }] },
    { make: "Subaru", model: "Crosstrek", years: "2018–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 / 0W-16 Full Synth (4.4 qt)", tire_size: "225/60R17 / 225/55R18", coolant_spec: "Subaru Super Coolant Blue", trans_fluid: "Subaru CVTF-II", brake_fluid: "DOT 3", wiper_sizes: "26\" / 16\"", battery_group: "Group 35", extra: [{ name: "Front & Rear Differential Fluid (AWD)", category: "fluids", interval_miles: 30000, interval_months: 36, est_cost: 160, notes: "75W-90 gear oil." }] },
    { make: "Subaru", model: "WRX", years: "2015–2026", powertrain: "gas", fuel_type: "91+ Premium", oil_spec: "0W-20 (22+) / 5W-30 Full Synth (5.4 qt)", tire_size: "245/40R18", coolant_spec: "Subaru Super Coolant Blue", trans_fluid: "75W-90 Gear Oil / CVTF", brake_fluid: "DOT 3/4", wiper_sizes: "26\" / 16\"", battery_group: "Group 35" },
    // Nissan / Mazda / Hyundai / Kia
    { make: "Nissan", model: "Altima", years: "2016–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (4.8–5.1 qt)", tire_size: "215/55R17 / 235/40R19", coolant_spec: "Nissan Long Life Blue", trans_fluid: "Nissan CVT NS-3 (every 30k mi)", brake_fluid: "DOT 3", wiper_sizes: "26\" / 17\"", battery_group: "Group 35" },
    { make: "Nissan", model: "Rogue", years: "2017–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (4.8–5.4 qt)", tire_size: "225/65R17 / 235/60R18", coolant_spec: "Nissan Long Life Blue", trans_fluid: "Nissan CVT NS-3 (every 30k mi)", brake_fluid: "DOT 3", wiper_sizes: "26\" / 17\"", battery_group: "Group 35 / H5" },
    { make: "Mazda", model: "Mazda3", years: "2014–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (4.8 qt)", tire_size: "205/60R16 / 215/45R18", coolant_spec: "Mazda FL-22 Green", trans_fluid: "Mazda ATF-FZ", brake_fluid: "DOT 3", wiper_sizes: "24\" / 18\"", battery_group: "Group 35" },
    { make: "Mazda", model: "CX-5", years: "2017–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 (5W-30 Turbo) Full Synth (4.8 qt)", tire_size: "225/65R17 / 225/55R19", coolant_spec: "Mazda FL-22 Green", trans_fluid: "Mazda ATF-FZ", brake_fluid: "DOT 3", wiper_sizes: "24\" / 18\"", battery_group: "Group 35" },
    { make: "Hyundai", model: "Elantra", years: "2017–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 / 5W-20 Full Synth (4.2 qt)", tire_size: "205/55R16 / 225/45R17", coolant_spec: "Hyundai Pink/Green OAT", trans_fluid: "Hyundai SP-CVT1 / SP-IV", brake_fluid: "DOT 4", wiper_sizes: "24\" / 16\"", battery_group: "Group H5" },
    { make: "Hyundai", model: "Tucson", years: "2019–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (4.8–5.1 qt)", tire_size: "235/65R17 / 235/55R19", coolant_spec: "Hyundai Pink OAT", trans_fluid: "Hyundai SP-IV", brake_fluid: "DOT 4", wiper_sizes: "26\" / 16\"", battery_group: "Group H6" },
    { make: "Kia", model: "Sportage", years: "2017–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 Full Synth (4.8–5.1 qt)", tire_size: "235/65R17 / 235/55R19", coolant_spec: "Kia Pink OAT", trans_fluid: "Kia SP-IV", brake_fluid: "DOT 4", wiper_sizes: "26\" / 16\"", battery_group: "Group H6" },
    { make: "Kia", model: "Telluride", years: "2020–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "5W-30 Full Synth (6.9 qt)", tire_size: "245/60R18 / 245/50R20", coolant_spec: "Kia Pink OAT", trans_fluid: "Kia SP-IV-RR", brake_fluid: "DOT 4", wiper_sizes: "26\" / 18\"", battery_group: "Group H7" },
    // European & Luxury
    { make: "Volkswagen", model: "Jetta", years: "2019–2026", powertrain: "gas", fuel_type: "87 Octane Gas", oil_spec: "0W-20 VW 508.00 Full Synth (4.2 qt)", tire_size: "205/60R16 / 205/55R17", coolant_spec: "VW G12evo / G13 Purple", trans_fluid: "VW ATF (8-spd)", brake_fluid: "DOT 4", wiper_sizes: "24\" / 19\"", battery_group: "Group H5 / H6" },
    { make: "Volkswagen", model: "Golf / GTI", years: "2015–2026", powertrain: "gas", fuel_type: "87–91 Octane Gas", oil_spec: "5W-40 VW 502 / 0W-20 VW 508 (6.0 qt)", tire_size: "225/40R18", coolant_spec: "VW G12evo / G13", trans_fluid: "VW DSG Fluid (every 40k mi)", brake_fluid: "DOT 4", wiper_sizes: "26\" / 18\"", battery_group: "Group H6" },
    { make: "BMW", model: "3 Series", years: "2019–2026", powertrain: "gas", fuel_type: "91+ Premium", oil_spec: "0W-20 / 0W-30 LL-17 FE+ (5.5 qt)", tire_size: "225/45R18", coolant_spec: "BMW HT-12 Green", trans_fluid: "ZF Lifeguard 8", brake_fluid: "DOT 4 LV (every 2 yrs)", wiper_sizes: "24\" / 19\"", battery_group: "Group H7 / H8 AGM" },
    { make: "Audi", model: "A4 / Q5", years: "2017–2026", powertrain: "gas", fuel_type: "91+ Premium", oil_spec: "0W-20 VW 508.00 (5.5 qt)", tire_size: "235/55R19 / 245/40R18", coolant_spec: "Audi G12evo", trans_fluid: "Audi S-Tronic / DSG (every 40k)", brake_fluid: "DOT 4 (every 2 yrs)", wiper_sizes: "24\" / 20\"", battery_group: "Group H7 AGM" },
    { make: "Mercedes-Benz", model: "C-Class", years: "2015–2026", powertrain: "gas", fuel_type: "91+ Premium", oil_spec: "0W-20 / 5W-40 MB 229.5 (6.3 qt)", tire_size: "225/45R18", coolant_spec: "MB 325.0 Blue/Pink", trans_fluid: "MB 9G-Tronic ATF", brake_fluid: "DOT 4 Plus (every 2 yrs)", wiper_sizes: "22\" / 22\"", battery_group: "Group H6 / H7 AGM" },
    { make: "Lexus", model: "RX / ES", years: "2016–2026", powertrain: "gas", fuel_type: "87–91 Octane Gas", oil_spec: "0W-20 / 0W-16 Full Synth (5.8 qt)", tire_size: "235/55R20 / 215/55R17", coolant_spec: "Toyota Super Long Life Pink", trans_fluid: "Toyota ATF WS", brake_fluid: "DOT 3", wiper_sizes: "26\" / 20\"", battery_group: "Group 24F / H6" },
    // Tesla / EV
    { make: "Tesla", model: "Model 3", years: "2018–2026", powertrain: "ev", fuel_type: "Electric (EV)", oil_spec: "None (Electric)", tire_size: "235/45R18 / 235/40R19", coolant_spec: "Tesla G48 Blue", trans_fluid: "EV Drive Unit Fluid", brake_fluid: "DOT 4", wiper_sizes: "26\" / 19\"", battery_group: "12V/16V Li-Ion" },
    { make: "Tesla", model: "Model Y", years: "2020–2026", powertrain: "ev", fuel_type: "Electric (EV)", oil_spec: "None (Electric)", tire_size: "255/45R19 / 255/40R20", coolant_spec: "Tesla G48 Blue", trans_fluid: "EV Drive Unit Fluid", brake_fluid: "DOT 4", wiper_sizes: "26\" / 20\"", battery_group: "12V/16V Li-Ion" },
  ];

  function _norm(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function detectPowertrain(v) {
    const hay = _norm(`${(v && v.make) || ""} ${(v && v.model) || ""} ${(v && v.trim) || ""} ${(v && v.fuel_type) || ""} ${(v && v.name) || ""}`);
    if (/\b(electric|ev|tesla|mach e|ioniq 5|ioniq 6|ev6|rivian|lucid|leaf|bolt|id 4|polestar|model 3|model y|model s|model x|cybertruck)\b/.test(hay)) return "ev";
    if (/\b(diesel|duramax|powerstroke|cummins|tdi|ecodiesel)\b/.test(hay)) return "diesel";
    if (/\b(hybrid|prius|phev|plug in|prime)\b/.test(hay)) return "hybrid";
    if (/\b(f 150|f150|f 250|f250|f 350|silverado|sierra|ram 1500|ram 2500|tacoma|tundra|ranger|colorado|canyon|frontier|titan|wrangler|4runner|bronco|tahoe|suburban|yukon|expedition|gladiator|ridgeline|truck|4wd)\b/.test(hay)) return "truck";
    return "gas";
  }

  function findMatch(vehicle) {
    if (!vehicle) return null;
    const mk = _norm(vehicle.make);
    const md = _norm(vehicle.model);
    const nm = _norm(vehicle.name);
    if (!mk && !md && !nm) return null;
    let best = null;
    let bestScore = 0;
    for (const entry of MODELS) {
      const emk = _norm(entry.make);
      const emd = _norm(entry.model);
      let score = 0;
      if (mk && (emk === mk || emk.includes(mk) || mk.includes(emk))) score += 4;
      if (md && emd === md) score += 10;
      else if (md && (md.includes(emd) || emd.includes(md))) score += 6;
      else if (nm && nm.includes(emd) && (!mk || nm.includes(emk))) score += 6;
      else if (nm && emk && nm.includes(emk) && nm.includes(emd.split(" ")[0])) score += 3;
      if (entry.powertrain === "hybrid" && /\bhybrid\b/.test(`${md} ${nm} ${_norm(vehicle.fuel_type)}`)) score += 3;
      if (entry.powertrain === "diesel" && /\b(diesel|powerstroke|cummins|duramax)\b/.test(`${md} ${nm} ${_norm(vehicle.fuel_type)}`)) score += 3;
      if (score > bestScore) { bestScore = score; best = entry; }
    }
    return bestScore >= 6 ? best : null;
  }

  function getSchedule(vehicleOrEntry) {
    const match = (vehicleOrEntry && vehicleOrEntry.powertrain && vehicleOrEntry.oil_spec)
      ? vehicleOrEntry
      : findMatch(vehicleOrEntry);
    const pt = match ? match.powertrain : detectPowertrain(vehicleOrEntry);
    const base = (BASE_SCHEDULES[pt] || BASE_SCHEDULES.gas).map((it) => ({ ...it }));
    const extras = (match && Array.isArray(match.extra)) ? match.extra : [];
    const seen = new Set(base.map((x) => _norm(x.name)));
    extras.forEach((ex) => {
      if (!seen.has(_norm(ex.name))) {
        seen.add(_norm(ex.name));
        base.push({ ...ex });
      }
    });
    return {
      powertrain: pt,
      match: match || null,
      specs: match ? {
        fuel_type: match.fuel_type || "",
        oil_spec: match.oil_spec || "",
        tire_size: match.tire_size || "",
        coolant_spec: match.coolant_spec || "",
        trans_fluid: match.trans_fluid || "",
        brake_fluid: match.brake_fluid || "",
        wiper_sizes: match.wiper_sizes || "",
        battery_group: match.battery_group || "",
      } : null,
      items: base,
    };
  }

  function missingItems(presetItems, existingRows) {
    const existNames = new Set((existingRows || []).map((r) => _norm(r && r.name)));
    return (presetItems || []).filter((it) => {
      const k = _norm(it.name);
      if (!k || existNames.has(k)) return false;
      // Avoid near-duplicate e.g. "Oil Change" vs "Oil & Filter Change"
      for (const en of existNames) {
        if (k.includes("oil") && en.includes("oil")) return false;
        if (k.includes("tire rotation") && en.includes("tire rotation")) return false;
        if (k.includes("cabin air") && en.includes("cabin air")) return false;
        if (k.includes("engine air") && en.includes("engine air")) return false;
        if (k.includes("wiper") && en.includes("wiper")) return false;
        if (k.includes("brake fluid") && en.includes("brake fluid")) return false;
        if (k.includes("spark plug") && en.includes("spark plug")) return false;
        if (k.includes("coolant") && en.includes("coolant")) return false;
        if (k.includes("registration") && en.includes("registration")) return false;
      }
      return true;
    });
  }

  async function decodeVin(vinRaw) {
    const vin = String(vinRaw || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (vin.length !== 17) throw new Error("VIN must be 17 characters.");
    const url = `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${encodeURIComponent(vin)}?format=json`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`VIN lookup failed (HTTP ${res.status}).`);
    const data = await res.json();
    const row = data && Array.isArray(data.Results) ? data.Results[0] : null;
    if (!row || (!row.Make && !row.Model)) throw new Error("VIN not recognized — enter details manually or pick from the catalog.");
    const out = {
      vin,
      year: row.ModelYear ? Number(row.ModelYear) : null,
      make: String(row.Make || "").trim(),
      model: String(row.Model || "").trim(),
      trim: String(row.Trim || row.Series || "").trim(),
      fuel_type: String(row.FuelTypePrimary || "").trim(),
      drive_type: String(row.DriveType || "").trim(),
      engine: [row.DisplacementL ? `${Number(row.DisplacementL).toFixed(1)}L` : "", row.EngineCylinders ? `${row.EngineCylinders}-cyl` : ""].filter(Boolean).join(" "),
    };
    const cat = getSchedule(out);
    if (cat.specs) {
      out.oil_spec = cat.specs.oil_spec;
      out.tire_size = cat.specs.tire_size;
      if (!out.fuel_type) out.fuel_type = cat.specs.fuel_type;
    }
    return { decoded: out, catalog: cat };
  }

  global.LifeLedgerVehicleCatalog = {
    MODELS,
    BASE_SCHEDULES,
    detectPowertrain,
    findMatch,
    getSchedule,
    missingItems,
    decodeVin,
  };
})(typeof window !== "undefined" ? window : globalThis);
