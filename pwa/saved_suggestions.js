/* LifeLedger Saved Input Suggestions (Desktop + Mobile PWA shared module)
 *
 * Automatically remembers and suggests previously saved values (brands, plastics,
 * categories, courses, locations, prescribers, folders, tags, vendors, etc.)
 * across Disc Golf and all other LifeLedger modules.
 *
 * Two-layer source:
 *   1. Live records currently loaded on the device (automatically stays synced
 *      across Desktop & Mobile via existing E2EE table sync).
 *   2. Lightweight localStorage submit history (`ll_saved_suggestions_v1`) so
 *      newly entered values show up immediately even before a reload or if an
 *      item is later removed.
 *
 * Respects the user-configurable `smart_saved_suggestions_enabled` setting
 * (enabled by default; toggleable in Settings on both Desktop and Mobile).
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "ll_saved_suggestions_v1";
  const MAX_STORED_PER_BUCKET = 60;
  const MAX_CHIPS = 8;
  const MAX_DATALIST = 30;
  const MAX_VALUE_LEN = 80;

  let _cfg = {
    isEnabled: () => true,
    getRecords: () => ({}),
    onChange: null,
  };
  let _dlSeq = 0;

  // Forms that should NEVER receive suggestions or record submit history.
  const SKIP_FORM_RE = /(login|auth|signup|register|password-unlock|lockdown|sync-admin|sync-login|sync-register|sync-key|mail-unlock|mail-acc|wizard|setup|settings|advanced-settings|plaid|teller|garmin|ai-cfg|ai-key|ollama|sim-|change-pw|reset-key|delete-account|backup|restore|import|export|pin-form|vault-unlock|vc-unlock|cabinet-unlock)/i;

  // Field names that are sensitive and must NEVER be stored or suggested.
  const SENSITIVE_FIELD_RE = /(pass|passwd|pwd|pin|secret|token|apikey|api_key|private|seed|mnemonic|recovery|totp|otp|cvv|cvc|ssn|tax_id|routing|account_num|card_num|iban|swift|license_key|master|cipher|verifier|salt|nonce|signature|client_id|access_key|auth_code)/i;

  // Semantic field matching -> normalized suggestion bucket + UI behavior.
  const FIELD_RULES = [
    // Disc Golf
    { forms: /disc-form|m-disc-form/i, name: /^brand$/i, bucket: "disc.brand", chips: true, label: "Saved brands" },
    { forms: /disc-form|m-disc-form/i, name: /^plastic$/i, bucket: "disc.plastic", chips: true, label: "Saved plastics" },
    { forms: /disc-form|m-disc-form/i, name: /^name$|^mold$/i, bucket: "disc.name", chips: false },
    { forms: /disc-form|m-disc-form/i, name: /^category$|^disc_type$/i, bucket: "disc.category", chips: true, label: "Saved categories" },
    { forms: /dg-round|m-dg-form|disc-round/i, name: /^course_name$|^course$/i, bucket: "disc_round.course_name", chips: true, label: "Saved courses" },
    { forms: /dg-round|m-dg-form|disc-round/i, name: /^layout$/i, bucket: "disc_round.layout", chips: true, label: "Saved layouts" },
    { forms: /dg-round|m-dg-form|disc-round/i, name: /^weather$/i, bucket: "disc_round.weather", chips: true, label: "Saved weather" },
    { forms: /dg-round|m-dg-form|disc-round/i, name: /^wind$/i, bucket: "disc_round.wind", chips: true, label: "Saved wind" },

    // Running & Shoes
    { forms: /shoe-form|m-shoe-form/i, name: /^brand$/i, bucket: "shoe.brand", chips: true, label: "Saved brands" },
    { forms: /shoe-form|m-shoe-form/i, name: /^name$|^model$/i, bucket: "shoe.name", chips: false },
    { forms: /run-form|m-run-form/i, name: /^location$|^route$|^course$/i, bucket: "run.location", chips: true, label: "Saved routes" },
    { forms: /run-form|m-run-form/i, name: /^run_type$|^workout_type$/i, bucket: "run.run_type", chips: true, label: "Saved types" },

    // Transactions / Bills / Subscriptions / Goals
    { forms: /tx-form|transaction|m-tx/i, name: /^category$/i, bucket: "tx.category", chips: true, label: "Saved categories" },
    { forms: /tx-form|transaction|m-tx/i, name: /^merchant$|^payee$|^vendor$/i, bucket: "tx.merchant", chips: true, label: "Saved merchants" },
    { forms: /bill-form|m-bill/i, name: /^category$/i, bucket: "bill.category", chips: true, label: "Saved categories" },
    { forms: /bill-form|m-bill/i, name: /^vendor$|^provider$|^biller$|^payee$/i, bucket: "bill.provider", chips: true, label: "Saved providers" },
    { forms: /sub-form|subscription|m-sub/i, name: /^category$/i, bucket: "sub.category", chips: true, label: "Saved categories" },
    { forms: /sub-form|subscription|m-sub/i, name: /^vendor$|^provider$/i, bucket: "sub.provider", chips: true, label: "Saved providers" },
    { forms: /goal-form|m-goal/i, name: /^category$/i, bucket: "goal.category", chips: true, label: "Saved categories" },

    // Medications
    { forms: /med-modal-form|m-med|med-onetime|med-form/i, name: /^prescriber$|^doctor$|^pharmacy$/i, bucket: "med.prescriber", chips: true, label: "Saved prescribers" },
    { forms: /med-modal-form|m-med|med-onetime|med-form/i, name: /^purpose$|^reason$|^condition$/i, bucket: "med.purpose", chips: true, label: "Saved purposes" },
    { forms: /med-modal-form|m-med|med-onetime|med-form/i, name: /^form$/i, bucket: "med.form", chips: true, label: "Saved forms" },

    // Vehicles & Home Upkeep
    { forms: /vehicle|m-veh/i, name: /^make$/i, bucket: "vehicle.make", chips: true, label: "Saved makes" },
    { forms: /vehicle|m-veh/i, name: /^model$/i, bucket: "vehicle.model", chips: true, label: "Saved models" },
    { forms: /maint|service|m-maint/i, name: /^category$|^service_type$/i, bucket: "maint.category", chips: true, label: "Saved categories" },
    { forms: /maint|service|m-maint/i, name: /^shop$|^provider$|^vendor$|^location$/i, bucket: "maint.shop", chips: true, label: "Saved shops" },
    { forms: /upkeep|m-upkeep/i, name: /^category$/i, bucket: "upkeep.category", chips: true, label: "Saved categories" },

    // School / Assignments
    { forms: /course|m-course/i, name: /^instructor$|^professor$|^teacher$/i, bucket: "school.instructor", chips: true, label: "Saved instructors" },
    { forms: /course|m-course/i, name: /^department$|^subject$/i, bucket: "school.department", chips: true, label: "Saved departments" },
    { forms: /course|m-course/i, name: /^room$|^location$|^building$/i, bucket: "school.room", chips: true, label: "Saved locations" },
    { forms: /assign|m-asg|m-assign/i, name: /^category$|^type$/i, bucket: "school.assign_category", chips: true, label: "Saved categories" },

    // Notes & File Cabinet
    { forms: /note|m-note/i, name: /^folder$|^category$/i, bucket: "note.folder", chips: true, label: "Saved folders" },
    { forms: /cabinet|fc-|m-fc/i, name: /^category$/i, bucket: "cabinet.category", chips: true, label: "Saved categories" },
    { forms: /cabinet|fc-|m-fc/i, name: /^folder$/i, bucket: "cabinet.folder", chips: true, label: "Saved folders" },

    // Workouts & Diet
    { forms: /workout|m-workout/i, name: /^category$|^workout_type$|^type$/i, bucket: "workout.category", chips: true, label: "Saved types" },
    { forms: /workout|m-workout/i, name: /^location$|^gym$/i, bucket: "workout.location", chips: true, label: "Saved locations" },
    { forms: /diet|m-diet|food/i, name: /^brand$/i, bucket: "diet.brand", chips: true, label: "Saved brands" },
    { forms: /diet|m-diet|food/i, name: /^category$/i, bucket: "diet.category", chips: true, label: "Saved categories" },
    { forms: /diet|m-diet|food/i, name: /^food_name$|^name$/i, bucket: "diet.food_name", chips: false },

    // Spark / Gig
    { forms: /spark|gig|m-gig|m-spark/i, name: /^zone$|^area$|^location$/i, bucket: "spark.zone", chips: true, label: "Saved zones" },
    { forms: /spark|gig|m-gig|m-spark/i, name: /^platform$/i, bucket: "spark.platform", chips: true, label: "Saved platforms" },

    // Generic fallback across ALL other modules
    { forms: /.*/, name: /^brand$|^manufacturer$|^maker$/i, bucket: "generic.brand", chips: true, label: "Saved brands" },
    { forms: /.*/, name: /^plastic$/i, bucket: "disc.plastic", chips: true, label: "Saved plastics" },
    { forms: /.*/, name: /^category$|^sub_category$|^subcategory$/i, bucket: "generic.category", chips: true, label: "Saved categories" },
    { forms: /.*/, name: /^folder$/i, bucket: "generic.folder", chips: true, label: "Saved folders" },
    { forms: /.*/, name: /^tags?$|^labels?$/i, bucket: "generic.tags", chips: true, isTags: true, label: "Saved tags" },
    { forms: /.*/, name: /^location$|^venue$|^place$/i, bucket: "generic.location", chips: true, label: "Saved locations" },
    { forms: /.*/, name: /^vendor$|^merchant$|^provider$|^store$|^shop$/i, bucket: "generic.vendor", chips: true, label: "Saved providers" },
    { forms: /.*/, name: /^course_name$/i, bucket: "disc_round.course_name", chips: true, label: "Saved courses" },
    { forms: /.*/, name: /^prescriber$|^pharmacy$/i, bucket: "med.prescriber", chips: true, label: "Saved prescribers" },
  ];

  function _cleanVal(raw) {
    const s = String(raw == null ? "" : raw).trim().replace(/\s+/g, " ");
    if (!s || s.length > MAX_VALUE_LEN) return "";
    // Skip pure URLs, emails-like secrets? Keep normal names, skip raw JSON/data URIs.
    if (/^data:|^\{|^\[/.test(s)) return "";
    return s;
  }

  function _loadStore() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function _saveStore(store) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      }
    } catch (_) {
      // Ignore quota / private mode errors
    }
  }

  function _addToFreqMap(map, rawVal, weight = 1) {
    const v = _cleanVal(rawVal);
    if (!v) return;
    const key = v.toLowerCase();
    const prev = map.get(key);
    if (prev) {
      prev.count += weight;
    } else {
      map.set(key, { value: v, count: weight });
    }
  }

  function _addCommaTags(map, rawVal, weight = 1) {
    String(rawVal || "").split(",").forEach((part) => _addToFreqMap(map, part, weight));
  }

  function _rankMap(map) {
    return Array.from(map.values())
      .sort((a, b) => (b.count - a.count) || a.value.localeCompare(b.value, undefined, { sensitivity: "base" }))
      .map((x) => x.value);
  }

  function _harvestRecordBucket(bucket) {
    const map = new Map();
    const rec = (typeof _cfg.getRecords === "function" ? _cfg.getRecords() : {}) || {};
    const addField = (arr, field, isTags = false) => {
      if (!Array.isArray(arr)) return;
      for (let i = 0; i < arr.length; i++) {
        const item = arr[i];
        if (!item || typeof item !== "object") continue;
        const val = item[field];
        if (!val) continue;
        if (isTags) _addCommaTags(map, val, 1);
        else _addToFreqMap(map, val, 1);
      }
    };

    switch (bucket) {
      case "disc.brand":
        addField(rec.disc_golf_discs, "brand");
        break;
      case "disc.plastic":
        addField(rec.disc_golf_discs, "plastic");
        break;
      case "disc.name":
        addField(rec.disc_golf_discs, "name");
        addField(rec.disc_golf_discs, "mold");
        break;
      case "disc.category": {
        const labels = rec.disc_cat_labels || {};
        (rec.disc_golf_discs || []).forEach((d) => {
          if (!d) return;
          const rawCat = String(d.category_override || d.category || d.disc_type || "").trim();
          if (rawCat) _addToFreqMap(map, labels[rawCat] || rawCat, 1);
        });
        break;
      }
      case "disc_round.course_name":
        addField(rec.disc_golf_rounds, "course_name");
        addField(rec.disc_golf_rounds, "course");
        addField(rec.disc_golf_course_presets, "name");
        break;
      case "disc_round.layout":
        addField(rec.disc_golf_rounds, "layout");
        addField(rec.disc_golf_course_presets, "layout");
        break;
      case "disc_round.weather":
        addField(rec.disc_golf_rounds, "weather");
        break;
      case "disc_round.wind":
        addField(rec.disc_golf_rounds, "wind");
        break;
      case "shoe.brand":
        addField(rec.running_shoes, "brand");
        break;
      case "shoe.name":
        addField(rec.running_shoes, "name");
        break;
      case "run.location":
        addField(rec.runs, "location");
        addField(rec.runs, "route");
        break;
      case "run.run_type":
        addField(rec.runs, "run_type");
        addField(rec.runs, "workout_type");
        break;
      case "tx.category":
        (rec.categories || []).forEach((c) => _addToFreqMap(map, typeof c === "string" ? c : (c && c.name), 1));
        addField(rec.transactions, "category");
        break;
      case "tx.merchant":
        addField(rec.transactions, "merchant");
        addField(rec.transactions, "payee");
        break;
      case "bill.category":
        addField(rec.bills, "category");
        addField(rec.recurring_bills, "category");
        break;
      case "bill.provider":
        addField(rec.bills, "provider");
        addField(rec.bills, "vendor");
        addField(rec.recurring_bills, "vendor");
        break;
      case "sub.category":
        addField(rec.subscriptions, "category");
        break;
      case "sub.provider":
        addField(rec.subscriptions, "provider");
        addField(rec.subscriptions, "vendor");
        break;
      case "goal.category":
        addField(rec.goals, "category");
        break;
      case "med.prescriber":
        addField(rec.medications, "prescriber");
        addField(rec.medications, "pharmacy");
        break;
      case "med.purpose":
        addField(rec.medications, "purpose");
        break;
      case "med.form":
        addField(rec.medications, "form");
        break;
      case "vehicle.make":
        addField(rec.vehicles, "make");
        break;
      case "vehicle.model":
        addField(rec.vehicles, "model");
        break;
      case "maint.category":
        addField(rec.vehicle_maintenance, "category");
        addField(rec.vehicle_maintenance, "service_type");
        break;
      case "maint.shop":
        addField(rec.vehicle_maintenance, "shop");
        addField(rec.vehicle_maintenance, "provider");
        addField(rec.vehicle_maintenance, "location");
        break;
      case "upkeep.category":
        addField(rec.upkeep_tasks, "category");
        break;
      case "school.instructor":
        addField(rec.courses, "instructor");
        break;
      case "school.department":
        addField(rec.courses, "department");
        break;
      case "school.room":
        addField(rec.courses, "room");
        addField(rec.courses, "location");
        break;
      case "school.assign_category":
        addField(rec.assignments, "category");
        addField(rec.assignments, "type");
        break;
      case "note.folder":
        addField(rec.note_folders, "name");
        addField(rec.notes, "folder");
        break;
      case "cabinet.category":
        addField(rec.file_cabinet_items, "category");
        break;
      case "cabinet.folder":
        addField(rec.file_cabinet_items, "folder");
        break;
      case "workout.category":
        addField(rec.workouts, "category");
        addField(rec.workouts, "workout_type");
        break;
      case "workout.location":
        addField(rec.workouts, "location");
        break;
      case "diet.brand":
        addField(rec.diet_foods, "brand");
        addField(rec.diet_entries, "brand");
        break;
      case "diet.category":
        addField(rec.diet_foods, "category");
        break;
      case "diet.food_name":
        addField(rec.diet_foods, "name");
        addField(rec.diet_entries, "food_name");
        break;
      case "spark.zone":
        addField(rec.spark_entries, "zone");
        break;
      case "spark.platform":
        addField(rec.spark_entries, "platform");
        break;
      case "generic.brand":
        addField(rec.disc_golf_discs, "brand");
        addField(rec.running_shoes, "brand");
        addField(rec.diet_foods, "brand");
        break;
      case "generic.category":
        addField(rec.transactions, "category");
        addField(rec.subscriptions, "category");
        addField(rec.bills, "category");
        addField(rec.goals, "category");
        addField(rec.upkeep_tasks, "category");
        addField(rec.file_cabinet_items, "category");
        break;
      case "generic.folder":
        addField(rec.note_folders, "name");
        addField(rec.notes, "folder");
        addField(rec.file_cabinet_items, "folder");
        break;
      case "generic.tags":
        addField(rec.notes, "tags", true);
        addField(rec.reminders, "tags", true);
        addField(rec.file_cabinet_items, "tags", true);
        break;
      case "generic.location":
        addField(rec.runs, "location");
        addField(rec.workouts, "location");
        addField(rec.vehicle_maintenance, "location");
        break;
      case "generic.vendor":
        addField(rec.transactions, "merchant");
        addField(rec.subscriptions, "vendor");
        addField(rec.vehicle_maintenance, "shop");
        break;
      default:
        break;
    }
    return map;
  }

  function _matchRule(formId, fieldName) {
    for (let i = 0; i < FIELD_RULES.length; i++) {
      const r = FIELD_RULES[i];
      if (r.forms.test(formId) && r.name.test(fieldName)) return r;
    }
    return null;
  }

  function getValues(bucket, extraFormBucket) {
    if (!isEnabled()) return [];
    const map = _harvestRecordBucket(bucket);
    const store = _loadStore();
    const mergeStored = (bk) => {
      if (!bk || !store[bk] || typeof store[bk] !== "object") return;
      Object.entries(store[bk]).forEach(([val, count]) => {
        _addToFreqMap(map, val, Math.max(1, Number(count) || 1));
      });
    };
    mergeStored(bucket);
    if (extraFormBucket && extraFormBucket !== bucket) mergeStored(extraFormBucket);
    return _rankMap(map);
  }

  function recordValue(bucket, rawVal, isTags = false) {
    if (!isEnabled() || !bucket) return;
    const store = _loadStore();
    const bk = (store[bucket] && typeof store[bucket] === "object") ? store[bucket] : {};
    const parts = isTags ? String(rawVal || "").split(",") : [rawVal];
    let changed = false;
    parts.forEach((p) => {
      const v = _cleanVal(p);
      if (!v) return;
      // Preserve canonical casing if an existing entry matches case-insensitively
      const existingKey = Object.keys(bk).find((k) => k.toLowerCase() === v.toLowerCase());
      const key = existingKey || v;
      bk[key] = (Number(bk[key]) || 0) + 1;
      changed = true;
    });
    if (!changed) return;
    // Cap stored items per bucket (keep highest count)
    const keys = Object.keys(bk);
    if (keys.length > MAX_STORED_PER_BUCKET) {
      keys.sort((a, b) => (Number(bk[b]) || 0) - (Number(bk[a]) || 0));
      const trimmed = {};
      keys.slice(0, MAX_STORED_PER_BUCKET).forEach((k) => { trimmed[k] = bk[k]; });
      store[bucket] = trimmed;
    } else {
      store[bucket] = bk;
    }
    _saveStore(store);
  }

  function isEnabled() {
    try {
      return Boolean(_cfg.isEnabled ? _cfg.isEnabled() : true);
    } catch (_) {
      return true;
    }
  }

  function configure(opts) {
    if (opts && typeof opts === "object") {
      _cfg = Object.assign({}, _cfg, opts);
    }
  }

  function clearHistory() {
    const store = _loadStore();
    const count = Object.keys(store).reduce((acc, k) => acc + Object.keys(store[k] || {}).length, 0);
    try {
      if (global.localStorage) global.localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
    if (typeof _cfg.onChange === "function") _cfg.onChange();
    return count;
  }

  function getStats() {
    const store = _loadStore();
    const buckets = Object.keys(store);
    const values = buckets.reduce((acc, k) => acc + Object.keys(store[k] || {}).length, 0);
    return { buckets: buckets.length, values };
  }

  function _shouldSkipForm(form) {
    if (!form) return true;
    if (form.dataset && form.dataset.noSuggest === "1") return true;
    const id = String(form.id || "");
    if (id && SKIP_FORM_RE.test(id)) return true;
    return false;
  }

  function _shouldSkipInput(el) {
    if (!el || el.disabled || el.readOnly) return true;
    if (el.dataset && el.dataset.noSuggest === "1") return true;
    const type = String(el.type || "text").toLowerCase();
    if (!["text", "search", ""].includes(type)) return true;
    const name = String(el.name || "");
    if (!name || SENSITIVE_FIELD_RE.test(name)) return true;
    if (el.getAttribute("autocomplete") === "new-password" || el.getAttribute("autocomplete") === "current-password") return true;
    return false;
  }

  function recordForm(form) {
    if (!isEnabled() || _shouldSkipForm(form)) return;
    const formId = String(form.id || "");
    form.querySelectorAll("input, select").forEach((el) => {
      if (el.tagName === "SELECT") {
        // Remember disc category overrides & category dropdown choices
        const name = String(el.name || "");
        if (!name || SENSITIVE_FIELD_RE.test(name)) return;
        if (/^category_override$/i.test(name) && /disc-form|m-disc-form/i.test(formId)) {
          const val = String(el.value || "").trim();
          if (val) recordValue("disc.category_code", val, false);
        } else if (/^category$/i.test(name)) {
          const rule = _matchRule(formId, name);
          const val = String(el.value || "").trim();
          if (val && rule) recordValue(rule.bucket, val, false);
        }
        return;
      }
      if (_shouldSkipInput(el)) return;
      const rule = _matchRule(formId, String(el.name || ""));
      if (!rule) return;
      const val = String(el.value || "").trim();
      if (!val) return;
      recordValue(rule.bucket, val, Boolean(rule.isTags));
    });
  }

  function _setInputValue(input, val, isTags) {
    if (isTags) {
      const existing = String(input.value || "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      const idx = existing.findIndex((x) => x.toLowerCase() === val.toLowerCase());
      if (idx >= 0) {
        existing.splice(idx, 1);
      } else {
        existing.push(val);
      }
      input.value = existing.join(", ");
    } else {
      input.value = val;
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function _syncActiveChips(bar, currentVal, isTags) {
    const curSet = isTags
      ? new Set(String(currentVal || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean))
      : null;
    const curLower = String(currentVal || "").trim().toLowerCase();
    bar.querySelectorAll(".ll-sug-chip").forEach((btn) => {
      const v = String(btn.dataset.sugVal || "").toLowerCase();
      btn.classList.toggle("active", isTags ? curSet.has(v) : (v === curLower && curLower !== ""));
    });
  }

  function _renderChipsAfter(anchorEl, inputEl, values, opts = {}) {
    const prev = anchorEl.parentNode && anchorEl.parentNode.querySelector('.ll-sug-bar[data-sug-for="' + (inputEl.name || "") + '"]');
    if (prev) prev.remove();
    if (!values || !values.length) return;
    const bar = document.createElement("div");
    bar.className = "ll-sug-bar";
    bar.dataset.sugFor = inputEl.name || "";
    if (opts.label) {
      bar.setAttribute("aria-label", opts.label);
    }
    const show = values.slice(0, MAX_CHIPS);
    show.forEach((entry) => {
      const val = typeof entry === "string" ? entry : entry.value;
      const lbl = typeof entry === "string" ? entry : (entry.label || entry.value);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ll-sug-chip";
      btn.dataset.sugVal = val;
      btn.textContent = lbl;
      btn.title = opts.isTags ? ("Toggle tag: " + lbl) : ("Use " + lbl);
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        if (inputEl.tagName === "SELECT") {
          inputEl.value = val;
          inputEl.dispatchEvent(new Event("change", { bubbles: true }));
        } else {
          _setInputValue(inputEl, val, Boolean(opts.isTags));
        }
        _syncActiveChips(bar, inputEl.value, Boolean(opts.isTags));
      });
      bar.appendChild(btn);
    });
    if (anchorEl.nextSibling) anchorEl.parentNode.insertBefore(bar, anchorEl.nextSibling);
    else anchorEl.parentNode.appendChild(bar);
    _syncActiveChips(bar, inputEl.value, Boolean(opts.isTags));
    inputEl.addEventListener("input", () => _syncActiveChips(bar, inputEl.value, Boolean(opts.isTags)));
    inputEl.addEventListener("change", () => _syncActiveChips(bar, inputEl.value, Boolean(opts.isTags)));
  }

  function _attachSelectCategoryChips(form, formId, selectEl) {
    if (!selectEl || selectEl.tagName !== "SELECT") return;
    const name = String(selectEl.name || "");
    const rec = (typeof _cfg.getRecords === "function" ? _cfg.getRecords() : {}) || {};

    // Special case: Disc Golf Type / Category override dropdown
    if (/^category_override$/i.test(name) && /disc-form|m-disc-form/i.test(formId)) {
      const labels = rec.disc_cat_labels || {};
      const map = new Map();
      (rec.disc_golf_discs || []).forEach((d) => {
        if (!d) return;
        const code = String(d.category_override || d.category || d.disc_type || "").trim();
        if (code) _addToFreqMap(map, code, 1);
      });
      const stored = (_loadStore()["disc.category_code"]) || {};
      Object.entries(stored).forEach(([code, cnt]) => _addToFreqMap(map, code, Math.max(1, Number(cnt) || 1)));
      const rankedCodes = _rankMap(map);
      if (!rankedCodes.length) return;
      const optCodes = new Set(Array.from(selectEl.options).map((o) => o.value));
      const chips = [{ value: "", label: "Auto" }];
      rankedCodes.forEach((code) => {
        if (optCodes.has(code)) {
          chips.push({ value: code, label: labels[code] || code.replace(/_/g, " ") });
        }
      });
      if (chips.length > 1) {
        _renderChipsAfter(selectEl, selectEl, chips, { label: "Saved disc categories" });
      }
      return;
    }

    // Generic <select name="category"> quick-pick chips from saved records
    if (/^category$/i.test(name)) {
      const rule = _matchRule(formId, name);
      if (!rule) return;
      const savedVals = getValues(rule.bucket);
      if (!savedVals.length) return;
      const opts = Array.from(selectEl.options);
      const chips = [];
      const seen = new Set();
      savedVals.forEach((sv) => {
        const sl = sv.toLowerCase();
        const match = opts.find((o) => o.value && (o.value.toLowerCase() === sl || o.textContent.trim().toLowerCase() === sl));
        if (match && !seen.has(match.value)) {
          seen.add(match.value);
          chips.push({ value: match.value, label: match.textContent.trim() });
        }
      });
      if (chips.length >= 2) {
        _renderChipsAfter(selectEl, selectEl, chips, { label: "Saved categories" });
      }
    }
  }

  function _ensureDatalist(inputEl, values) {
    if (!values || !values.length) return;
    // Don't clobber an explicit caller datalist — merge instead if it exists
    let listId = inputEl.getAttribute("list");
    let dl = listId ? document.getElementById(listId) : null;
    if (!dl) {
      _dlSeq += 1;
      listId = "ll-dl-" + _dlSeq;
      dl = document.createElement("datalist");
      dl.id = listId;
      dl.className = "ll-sug-datalist";
      inputEl.parentNode.appendChild(dl);
      inputEl.setAttribute("list", listId);
    }
    const existing = new Set(Array.from(dl.querySelectorAll("option")).map((o) => String(o.value || "").toLowerCase()));
    values.slice(0, MAX_DATALIST).forEach((v) => {
      if (!existing.has(v.toLowerCase())) {
        const opt = document.createElement("option");
        opt.value = v;
        dl.appendChild(opt);
        existing.add(v.toLowerCase());
      }
    });
  }

  function attach(rootEl) {
    if (!rootEl) return;
    // Always clear previous injected suggestion bars/datalists first
    rootEl.querySelectorAll(".ll-sug-bar").forEach((el) => el.remove());
    if (!isEnabled()) return;

    const forms = rootEl.tagName === "FORM" ? [rootEl] : Array.from(rootEl.querySelectorAll("form"));
    forms.forEach((form) => {
      if (_shouldSkipForm(form)) return;
      const formId = String(form.id || "");
      form.querySelectorAll("input").forEach((inputEl) => {
        if (_shouldSkipInput(inputEl)) return;
        const fieldName = String(inputEl.name || "");
        const rule = _matchRule(formId, fieldName);
        if (!rule) return;
        const vals = getValues(rule.bucket);
        if (!vals.length) return;
        _ensureDatalist(inputEl, vals);
        if (rule.chips) {
          _renderChipsAfter(inputEl, inputEl, vals, { isTags: Boolean(rule.isTags), label: rule.label });
        }
      });
      form.querySelectorAll("select").forEach((sel) => {
        if (sel.disabled || (sel.dataset && sel.dataset.noSuggest === "1")) return;
        _attachSelectCategoryChips(form, formId, sel);
      });
    });
  }

  // Global capture-phase submit listener so every eligible modal/sheet/form
  // automatically remembers newly typed brands, plastics, categories, etc.
  if (typeof document !== "undefined") {
    document.addEventListener("submit", (e) => {
      const f = e.target;
      if (!f || f.tagName !== "FORM") return;
      if (!isEnabled()) return;
      // Only learn from forms inside modals/sheets or explicitly marked forms
      if (f.closest && (f.closest("#modal-body") || f.closest("#m-modal-host") || f.dataset.suggestRecord === "1")) {
        recordForm(f);
      }
    }, true);
  }

  global.LifeLedgerSavedSuggestions = {
    configure,
    isEnabled,
    getValues,
    recordValue,
    recordForm,
    attach,
    clearHistory,
    getStats,
    STORAGE_KEY,
  };
})(window);
