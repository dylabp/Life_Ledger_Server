/* LifeLedger Mobile PWA — Standalone First-Time Setup & Sample Data (v3.1.0)
 *
 * Lets anyone start and use LifeLedger 100% from their phone without ever
 * opening the desktop app: realistic demo data, Start Fresh preset wizard,
 * starter categories/rules, and clean sample-data removal.
 */
(function (root) {
  "use strict";

  function dayOffsetISO(daysAgo) {
    const d = new Date(Date.now() - daysAgo * 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  const BASIC_CATS = [
    "Groceries", "Dining & Fast Food", "Gas & Fuel", "Auto & Maintenance",
    "Rent & Housing", "Utilities & Internet", "Phone & Subscriptions",
    "Shopping & Retail", "Entertainment", "Health & Medical", "Education",
    "Income", "Transfer", "Other",
  ];

  const ADV_CATS = BASIC_CATS.concat([
    "Coffee & Cafes", "Hobbies & Disc Golf", "Running & Fitness",
    "Travel & Lodging", "Gifts & Donations", "Personal Care",
    "Home & Household", "Software & Cloud", "Taxes & Fees", "Savings", "Investment",
    "Cash Advance", "Cash Advance Fees & Interest",
  ]);

  const BASIC_RULES = [
    { keyword: "walmart", category: "Groceries", type: "expense" },
    { keyword: "safeway", category: "Groceries", type: "expense" },
    { keyword: "kroger", category: "Groceries", type: "expense" },
    { keyword: "shell", category: "Gas & Fuel", type: "expense" },
    { keyword: "chevron", category: "Gas & Fuel", type: "expense" },
    { keyword: "spotify", category: "Phone & Subscriptions", type: "expense" },
    { keyword: "netflix", category: "Phone & Subscriptions", type: "expense" },
    { keyword: "starbucks", category: "Dining & Fast Food", type: "expense" },
    { keyword: "payroll", category: "Income", type: "income" },
  ];

  const ADV_RULES = BASIC_RULES.concat([
    { keyword: "aldi", category: "Groceries", type: "expense" },
    { keyword: "costco", category: "Groceries", type: "expense" },
    { keyword: "target", category: "Shopping & Retail", type: "expense" },
    { keyword: "amazon", category: "Shopping & Retail", type: "expense" },
    { keyword: "udisc", category: "Hobbies & Disc Golf", type: "expense" },
    { keyword: "innova", category: "Hobbies & Disc Golf", type: "expense" },
    { keyword: "discraft", category: "Hobbies & Disc Golf", type: "expense" },
    { keyword: "garmin", category: "Running & Fitness", type: "expense" },
    { keyword: "cloudflare", category: "Software & Cloud", type: "expense" },
    { keyword: "github", category: "Software & Cloud", type: "expense" },
  ]);

  function emptyTables() {
    return {
      settings: [], accounts: [], jobs: [], goals: [],
      school_semesters: [], school_items: [], school_aid: [], school_courses: [],
      note_folders: [], notes: [], email_accounts: [],
      routines: [], routine_steps: [], routine_logs: [],
      shopping_lists: [], shopping_items: [], shopping_prices: [], shopping_trips: [],
      vehicles: [], vehicle_odometer_logs: [], vehicle_maintenance: [], vehicle_records: [],
      upkeep_items: [], appointments: [], assignments: [],
      work_shifts: [], work_time_off: [],
      disc_golf_discs: [], disc_golf_rounds: [], disc_golf_scores: [], personal_best_overrides: [],
      calendar_feeds: [], external_events: [],
      wellness_workouts: [], wellness_daily: [], running_shoes: [], runs: [],
      subscriptions: [], subscription_charges: [], credit_scores: [], daily_checkins: [],
      transactions: [], spark_entries: [], paystubs: [],
      holdings: [], holding_price_history: [], ira_contributions: [],
      four01k_contributions: [], four01k_holdings: [],
      category_rules: [], categories: [], budgets: [], budget_lines: [], balance_snapshots: [], import_logs: [],
      vault_config: [], vault_items: [], vault_files: [],
      reminder_lists: [], reminders: [],
      planner_blocks: [], planner_daily: [],
      medications: [], medication_logs: [],
    };
  }

  function makeCatsAndRules(tier) {
    const t = String(tier || "basic").toLowerCase();
    const cats = t === "none" ? [] : (t === "advanced" ? ADV_CATS : BASIC_CATS);
    const rules = t === "none" ? [] : (t === "advanced" ? ADV_RULES : BASIC_RULES);
    return {
      categories: cats.map((name, i) => ({ id: i + 1, name, is_demo: 0 })),
      category_rules: rules.map((r, i) => ({ id: i + 1, keyword: r.keyword, pattern: r.keyword, category: r.category, type: r.type, priority: 90 - i, is_demo: 0 })),
    };
  }

  function buildStarterSnapshot(opts = {}) {
    const userName = String(opts.userName || "You").trim() || "You";
    const preset = String(opts.preset || "all").toLowerCase();
    const startBal = Math.max(0, Number(opts.startingBalance || 0));
    const catTier = String(opts.categoryTier || "basic").toLowerCase();
    const tables = emptyTables();
    const cr = makeCatsAndRules(preset === "clean" ? "none" : catTier);
    tables.categories = cr.categories;
    tables.category_rules = cr.category_rules;
    tables.settings = [
      { key: "user_name", value: userName },
      { key: "is_demo_active", value: "false" },
      { key: "has_started_fresh", value: "true" },
      { key: "shopping_simple_mode", value: opts.simpleShopping ? "true" : "false" },
    ];
    if (preset === "all" || preset === "finance" || preset === "no_workout" || preset === "essentials" || startBal > 0) {
      tables.accounts.push({ id: 1, name: "Checking", type: "checking", balance: Math.round(startBal * 100) / 100, is_demo: 0 });
    }
    tables.shopping_lists.push({ id: 1, name: "Groceries", icon: "🛒", store: "", color_hex: "#00c805", is_active: 1, sort_order: 0, is_demo: 0 });
    // Same fixed-id defaults as desktop (backend/db.py DEFAULT_REMINDER_LISTS) so sync never doubles lists.
    tables.reminder_lists.push(...[{ id: 1, name: "Personal", icon: "👤", color_hex: "#3b82f6", sort_order: 1, is_demo: 0 }, { id: 2, name: "Errands", icon: "🛒", color_hex: "#10b981", sort_order: 2, is_demo: 0 }, { id: 3, name: "Work", icon: "💼", color_hex: "#f59e0b", sort_order: 3, is_demo: 0 }, { id: 4, name: "School", icon: "🎓", color_hex: "#a78bfa", sort_order: 4, is_demo: 0 }, { id: 5, name: "Home", icon: "🏠", color_hex: "#14b8a6", sort_order: 5, is_demo: 0 }]);
    tables.note_folders.push({ id: 1, name: "General", is_demo: 0 });
    if (preset === "all" || preset === "health") {
      tables.routines.push({ id: 1, name: "Daily Reset", category: "daily", icon: "🔁", frequency: "daily", days_json: "[0,1,2,3,4,5,6]", time_of_day: "morning", target_minutes: 10, is_active: 1, is_demo: 0 });
    }
    return {
      app: "LifeLedger",
      schema_version: window.LL_SCHEMA_VERSION || 31,
      exported_at: new Date().toISOString(),
      tables,
    };
  }

  function buildSampleSnapshot(userName = "Demo User") {
    const t = emptyTables();
    const cr = makeCatsAndRules("advanced");
    t.categories = cr.categories;
    t.category_rules = cr.category_rules;
    t.settings = [
      { key: "user_name", value: userName },
      { key: "is_demo_active", value: "true" },
      { key: "has_started_fresh", value: "false" },
    ];
    t.accounts = [
      { id: 1, name: "Main Checking", type: "checking", balance: 4280.50, is_demo: 1 },
      { id: 2, name: "High-Yield Savings", type: "savings", balance: 13450.00, is_demo: 1 },
      { id: 3, name: "Roth IRA", type: "roth_ira", balance: 9120.75, is_demo: 1 },
      { id: 4, name: "Rewards Credit Card", type: "credit_card", balance: 412.20, is_demo: 1 },
    ];
    t.transactions = [
      { id: 1, date: dayOffsetISO(0), account_id: 1, description: "Safeway Groceries", merchant: "Safeway", category: "Groceries", type: "expense", amount: 84.23, is_demo: 1 },
      { id: 2, date: dayOffsetISO(2), account_id: 1, description: "Paycheck Deposit", merchant: "Employer Payroll", category: "Income", type: "income", amount: 1850.00, is_demo: 1 },
      { id: 3, date: dayOffsetISO(3), account_id: 1, description: "Shell Fuel", merchant: "Shell", category: "Gas & Fuel", type: "expense", amount: 46.10, is_demo: 1 },
      { id: 4, date: dayOffsetISO(5), account_id: 4, description: "Spotify Duo", merchant: "Spotify", category: "Phone & Subscriptions", type: "expense", amount: 14.99, is_demo: 1 },
      { id: 5, date: dayOffsetISO(7), account_id: 1, description: "Starbucks", merchant: "Starbucks", category: "Coffee & Cafes", type: "expense", amount: 6.75, is_demo: 1 },
      { id: 6, date: dayOffsetISO(10), account_id: 1, description: "Rent Payment", merchant: "Apartments LLC", category: "Rent & Housing", type: "expense", amount: 975.00, is_demo: 1 },
      { id: 7, date: dayOffsetISO(14), account_id: 1, description: "Paycheck Deposit", merchant: "Employer Payroll", category: "Income", type: "income", amount: 1850.00, is_demo: 1 },
      { id: 8, date: dayOffsetISO(18), account_id: 1, description: "Target Household", merchant: "Target", category: "Home & Household", type: "expense", amount: 52.40, is_demo: 1 },
      { id: 9, date: dayOffsetISO(24), account_id: 1, description: "Midco Internet", merchant: "Midco", category: "Utilities & Internet", type: "expense", amount: 65.00, is_demo: 1 },
      { id: 10, date: dayOffsetISO(45), account_id: 1, description: "Walmart Grocery", merchant: "Walmart", category: "Groceries", type: "expense", amount: 112.88, is_demo: 1 },
    ];
    t.subscriptions = [
      { id: 1, name: "Spotify Duo", amount: 14.99, billing_cycle: "monthly", next_due_date: dayOffsetISO(-6), active: 1, is_demo: 1 },
      { id: 2, name: "Cloud Storage", amount: 2.99, billing_cycle: "monthly", next_due_date: dayOffsetISO(-12), active: 1, is_demo: 1 },
      { id: 3, name: "Domain Renewal", amount: 10.44, billing_cycle: "yearly", next_due_date: dayOffsetISO(-80), active: 1, is_demo: 1 },
    ];
    t.goals = [
      { id: 1, name: "Emergency Fund", target_amount: 15000, current_amount: 13450, target_date: dayOffsetISO(-160), is_demo: 1 },
      { id: 2, name: "Road Trip Fund", target_amount: 2000, current_amount: 780, target_date: dayOffsetISO(-220), is_demo: 1 },
    ];
    t.credit_scores = [
      { id: 1, date: dayOffsetISO(60), bureau: "Experian", score: 738, is_demo: 1 },
      { id: 2, date: dayOffsetISO(30), bureau: "Experian", score: 744, is_demo: 1 },
      { id: 3, date: dayOffsetISO(2), bureau: "Experian", score: 749, is_demo: 1 },
    ];
    t.shopping_lists = [
      { id: 1, name: "Groceries", icon: "🛒", store: "Walmart", color_hex: "#00c805", is_active: 1, sort_order: 0, is_demo: 1 },
      { id: 2, name: "Household", icon: "🏠", store: "Target", color_hex: "#3b82f6", is_active: 1, sort_order: 1, is_demo: 1 },
    ];
    t.shopping_items = [
      { id: 1, list_id: 1, name: "Whole Milk", quantity: 1, unit: "gal", aisle: "Dairy & Eggs", store: "Walmart", est_price: 3.89, priority: "normal", is_checked: 0, is_demo: 1 },
      { id: 2, list_id: 1, name: "Apples", quantity: 1, unit: "bag", aisle: "Produce", store: "Walmart", est_price: 4.50, priority: "normal", is_checked: 0, is_demo: 1 },
      { id: 3, list_id: 1, name: "Chicken Breast", quantity: 2, unit: "lb", aisle: "Meat & Deli", store: "Walmart", est_price: 4.25, priority: "high", is_checked: 0, is_demo: 1 },
      { id: 4, list_id: 1, name: "Sourdough Bread", quantity: 1, unit: "loaf", aisle: "Bakery", store: "Walmart", est_price: 3.99, priority: "normal", is_checked: 1, is_demo: 1 },
      { id: 5, list_id: 2, name: "Paper Towels", quantity: 1, unit: "pk", aisle: "Household", store: "Target", est_price: 12.99, priority: "normal", is_checked: 0, is_demo: 1 },
    ];
    t.reminders = [
      { id: 1, title: "Renew car registration", due_date: dayOffsetISO(0), priority: "high", is_completed: 0, category: "Vehicle", is_demo: 1 },
      { id: 2, title: "Schedule oil change", due_date: dayOffsetISO(-4), priority: "medium", is_completed: 0, category: "Vehicle", is_demo: 1 },
      { id: 3, title: "Call dentist for checkup", due_date: dayOffsetISO(-9), priority: "low", is_completed: 0, category: "Health", is_demo: 1 },
    ];
    t.routines = [
      { id: 1, name: "Morning Mobility", category: "workout", icon: "🧘", frequency: "daily", days_json: "[0,1,2,3,4,5,6]", time_of_day: "morning", target_minutes: 15, is_active: 1, is_demo: 1 },
      { id: 2, name: "Evening Reset", category: "chores", icon: "🧹", frequency: "daily", days_json: "[0,1,2,3,4,5,6]", time_of_day: "evening", target_minutes: 10, is_active: 1, is_demo: 1 },
    ];
    t.routine_steps = [
      { id: 1, routine_id: 1, title: "Shoulder circles & hang", sort_order: 1, is_required: 1, is_demo: 1 },
      { id: 2, routine_id: 1, title: "Hip flexor stretch", sort_order: 2, is_required: 1, is_demo: 1 },
      { id: 3, routine_id: 2, title: "Load dishwasher", sort_order: 1, is_required: 1, is_demo: 1 },
      { id: 4, routine_id: 2, title: "Wipe kitchen counters", sort_order: 2, is_required: 1, is_demo: 1 },
    ];
    for (let i = 1; i <= 10; i++) {
      t.routine_logs.push({ id: i, routine_id: 1, log_date: dayOffsetISO(i), status: "completed", completed_steps_json: "[1,2]", total_steps: 2, is_demo: 1 });
      if (i % 2 === 1) t.routine_logs.push({ id: 20 + i, routine_id: 2, log_date: dayOffsetISO(i), status: "completed", completed_steps_json: "[3,4]", total_steps: 2, is_demo: 1 });
    }
    t.medications = [
      { id: 1, name: "Vitamin D3", dosage: "2000 IU", schedule_type: "daily", times_of_day: "08:00", pills_remaining: 44, active: 1, is_demo: 1 },
      { id: 2, name: "Magnesium Glycinate", dosage: "400 mg", schedule_type: "daily", times_of_day: "21:30", pills_remaining: 26, active: 1, is_demo: 1 },
    ];
    t.running_shoes = [
      { id: 1, name: "Pegasus 41", brand: "Nike", target_miles: 400, initial_miles: 120, active: 1, is_demo: 1 },
    ];
    t.runs = [
      { id: 1, date: dayOffsetISO(1), title: "Easy Neighborhood 5K", run_type: "easy", distance_mi: 3.12, duration_sec: 1520, duration_seconds: 1520, avg_hr: 147, shoe_id: 1, elevation_gain_ft: 135, is_demo: 1 },
      { id: 2, date: dayOffsetISO(4), title: "Tempo Loop", run_type: "tempo", distance_mi: 5.0, duration_sec: 2210, duration_seconds: 2210, avg_hr: 164, shoe_id: 1, elevation_gain_ft: 210, is_demo: 1 },
      { id: 3, date: dayOffsetISO(8), title: "Long Sunday Run", run_type: "long", distance_mi: 8.2, duration_sec: 4180, duration_seconds: 4180, avg_hr: 152, shoe_id: 1, elevation_gain_ft: 340, is_demo: 1 },
    ];
    t.disc_golf_discs = [
      { id: 1, brand: "Innova", mold: "Destroyer", speed: 12, glide: 5, turn: -1, fade: 3, plastic: "Star", weight_g: 173, is_demo: 1 },
      { id: 2, brand: "Discraft", mold: "Buzzz", speed: 5, glide: 4, turn: -1, fade: 1, plastic: "ESP", weight_g: 177, is_demo: 1 },
      { id: 3, brand: "Axiom", mold: "Envy", speed: 3, glide: 3, turn: 0, fade: 2, plastic: "Electron", weight_g: 174, is_demo: 1 },
    ];
    t.disc_golf_rounds = [
      { id: 1, date: dayOffsetISO(1), course_name: "Jackson Park", course: "Jackson Park", layout: "Short Tees", holes_count: 18, course_par: 54, total_score: 52, score: 52, notes: "Clean back 9", is_demo: 1 },
      { id: 2, date: dayOffsetISO(6), course_name: "Sioux Park", course: "Sioux Park", layout: "Main", holes_count: 18, course_par: 54, total_score: 55, score: 55, notes: "Windy front 9", is_demo: 1 },
    ];
    t.four01k_holdings = [
      { id: 1, name: "S&P 500 Index (FXAIX)", balance: 14250.00, category: "US Large Cap", is_demo: 1 },
    ];
    t.vehicles = [
      { id: 1, name: "2021 Subaru Forester", status: "Active", current_odometer: 48250, is_demo: 1 },
    ];
    t.school_courses = [
      { id: 1, name: "CS 310 Data Structures", status: "Active", is_demo: 1 },
    ];
    t.assignments = [
      { id: 1, title: "Tree Traversal Lab", due_date: dayOffsetISO(-3), completed: 0, status: "open", is_demo: 1 },
    ];
    t.spark_entries = [
      { id: 1, week_start: dayOffsetISO(7), week_end: dayOffsetISO(1), mileage: 118.4, base_pay: 192.00, tips: 68.50, incentives: 15.00, hours_worked: 9.5, trips_count: 11, gas_expense: 22.00, is_demo: 1 },
    ];
    t.notes = [
      { id: 1, title: "Welcome to LifeLedger!", content: "This sample data lets you explore every feature right on your phone. Remove it anytime under More → Setup & Data.", tags: "sample", is_demo: 1 },
    ];
    t.note_folders = [{ id: 1, name: "General", is_demo: 1 }];
    t.reminder_lists = [{ id: 1, name: "Personal", icon: "👤", color_hex: "#3b82f6", sort_order: 1, is_demo: 0 }, { id: 2, name: "Errands", icon: "🛒", color_hex: "#10b981", sort_order: 2, is_demo: 0 }, { id: 3, name: "Work", icon: "💼", color_hex: "#f59e0b", sort_order: 3, is_demo: 0 }, { id: 4, name: "School", icon: "🎓", color_hex: "#a78bfa", sort_order: 4, is_demo: 0 }, { id: 5, name: "Home", icon: "🏠", color_hex: "#14b8a6", sort_order: 5, is_demo: 0 }];
    return {
      app: "LifeLedger",
      schema_version: window.LL_SCHEMA_VERSION || 31,
      exported_at: new Date().toISOString(),
      tables: t,
    };
  }

  function clearSampleData(snapshot) {
    if (!snapshot || !snapshot.tables) return 0;
    let removed = 0;
    Object.keys(snapshot.tables).forEach((k) => {
      if (!Array.isArray(snapshot.tables[k])) return;
      if (k === "settings") {
        snapshot.tables[k] = snapshot.tables[k].map((r) => {
          if (r && r.key === "is_demo_active") return { ...r, value: "false" };
          if (r && r.key === "has_started_fresh") return { ...r, value: "true" };
          return r;
        });
        return;
      }
      const before = snapshot.tables[k].length;
      snapshot.tables[k] = snapshot.tables[k].filter((r) => !r || !r.is_demo);
      removed += before - snapshot.tables[k].length;
    });
    return removed;
  }

  function hasSampleData(snapshot) {
    if (!snapshot || !snapshot.tables) return false;
    return Object.entries(snapshot.tables).some(([k, arr]) => k !== "settings" && Array.isArray(arr) && arr.some((r) => r && r.is_demo));
  }

  root.LifeLedgerMobileStarter = {
    buildStarterSnapshot,
    buildSampleSnapshot,
    clearSampleData,
    hasSampleData,
  };
})(typeof window !== "undefined" ? window : globalThis);
