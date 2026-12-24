/* =========================================================================
 * LifeLedger — Zero-Knowledge Vault Crypto
 * Uses native Web Crypto API (AES-256-GCM + PBKDF2-SHA256, 210,000 iters).
 * Zero external dependencies. Secret/PIN & derived key live ONLY in RAM.
 * ========================================================================= */
(() => {
  "use strict";

  const VERIFIER_MAGIC = "PULSE_VAULT_VERIFY_V1";
  const DEFAULT_ITERATIONS = 210000;
  const SALT_BYTES = 16;
  const IV_BYTES = 12;

  const WORDS = [
    "amber", "anchor", "apple", "aspen", "atlas", "badge", "basil", "birch",
    "bison", "bloom", "brave", "breeze", "brook", "cabin", "canyon", "cedar",
    "chalk", "cider", "cliff", "cloud", "clover", "cobalt", "comet", "copper",
    "coral", "crane", "creek", "crest", "cypress", "daisy", "delta", "drift",
    "eagle", "ember", "fable", "falcon", "ferry", "field", "flint", "flora",
    "forest", "frost", "garden", "glade", "granite", "grove", "harbor", "harvest",
    "hazel", "heron", "hollow", "horizon", "indigo", "island", "ivory", "jasper",
    "juniper", "kayak", "kettle", "lantern", "larch", "laurel", "lemon", "linen",
    "lodge", "lotus", "maple", "marble", "meadow", "mesa", "mint", "moss",
    "nectar", "noble", "north", "oak", "oasis", "olive", "onyx", "orchid",
    "otter", "pebble", "pepper", "pine", "planet", "plaza", "poplar", "prism",
    "quartz", "quest", "quill", "raven", "reef", "ridge", "river", "robin",
    "saffron", "sage", "salmon", "sierra", "silver", "slate", "sparrow", "spruce",
    "star", "stone", "summit", "sunset", "swift", "terra", "thistle", "timber",
    "topaz", "trail", "tulip", "valley", "velvet", "violet", "willow", "zenith",
  ];

  let _key = null; // CryptoKey held strictly in RAM while unlocked
  let _secretKind = "passphrase"; // 'pin' | 'passphrase' (honest warning only)
  let _iterations = DEFAULT_ITERATIONS;

  const isSupported = () =>
    Boolean(
      typeof window !== "undefined" &&
        window.crypto &&
        window.crypto.subtle &&
        typeof window.TextEncoder === "function" &&
        typeof window.TextDecoder === "function"
    );

  function bytesToB64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const chunk = 0x8000;
    const parts = [];
    for (let i = 0; i < u8.length; i += chunk) {
      parts.push(String.fromCharCode.apply(null, u8.subarray(i, i + chunk)));
    }
    return btoa(parts.join(""));
  }

  function b64ToBytes(b64) {
    const bin = atob(String(b64 || ""));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  function randomBytes(len) {
    const out = new Uint8Array(len);
    window.crypto.getRandomValues(out);
    return out;
  }

  async function deriveKey(secret, saltBytes, iterations = DEFAULT_ITERATIONS) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey(
      "raw",
      enc.encode(String(secret)),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return window.crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: saltBytes,
        iterations,
        hash: "SHA-256",
      },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptBytesWithKey(key, rawBytes) {
    const iv = randomBytes(IV_BYTES);
    const u8 = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
    const ctBuf = await window.crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, u8);
    return { iv: bytesToB64(iv), data_ct: bytesToB64(new Uint8Array(ctBuf)) };
  }

  async function decryptBytesWithKey(key, ivB64, ctB64) {
    const iv = b64ToBytes(ivB64);
    const ct = b64ToBytes(ctB64);
    const ptBuf = await window.crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
    return new Uint8Array(ptBuf);
  }

  function classifySecret(secret) {
    const s = String(secret || "");
    const isDigitsOnly = /^\d+$/.test(s);
    let score = 0;
    let pool = 0;
    if (/[a-z]/.test(s)) pool += 26;
    if (/[A-Z]/.test(s)) pool += 26;
    if (/\d/.test(s)) pool += 10;
    if (/[^a-zA-Z0-9]/.test(s)) pool += 32;
    const entropy = pool > 0 ? Math.round(s.length * Math.log2(pool)) : 0;

    if (isDigitsOnly) {
      return {
        kind: "pin",
        label: s.length >= 8 ? "Long PIN (Moderate)" : s.length >= 6 ? "Short PIN (Weak offline)" : "Very Short PIN (Weak)",
        level: s.length >= 8 ? "fair" : "weak",
        entropy,
        warning:
          "Short numeric PINs are encrypted with AES-256-GCM, but an attacker who copies your database file can brute-force a PIN offline. Use a 10+ character passphrase for strong protection.",
      };
    }

    if (entropy >= 80 || s.length >= 16) score = 4;
    else if (entropy >= 60 || s.length >= 12) score = 3;
    else if (entropy >= 40 || s.length >= 8) score = 2;
    else score = 1;

    const labels = ["Very Weak", "Weak", "Fair", "Strong", "Very Strong"];
    const levels = ["weak", "weak", "fair", "strong", "strong"];
    return {
      kind: "passphrase",
      label: labels[score],
      level: levels[score],
      entropy,
      warning: score <= 1 ? "Consider using at least 10–12 characters with mixed types or multiple words." : "",
    };
  }

  async function setupWithAccountKey(cryptoKey, options = {}) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    if (!cryptoKey) throw new Error("Online Account vault key is locked. Unlock your Online Account first.");
    const enc = new TextEncoder();
    const verifier = await encryptBytesWithKey(cryptoKey, enc.encode(VERIFIER_MAGIC));
    const uid = options.user_id != null ? String(options.user_id) : "local";
    _key = cryptoKey;
    _secretKind = "account_dek";
    _iterations = 0;
    return {
      kdf_alg: "ACCOUNT-DEK-AES-GCM",
      kdf_iterations: 0,
      kdf_salt: `account_dek:${uid}`,
      verifier_iv: verifier.iv,
      verifier_ct: verifier.data_ct,
      secret_kind: "account_dek",
      auto_lock_mins: Number(options.auto_lock_mins ?? 15),
      hint: String(options.hint || "").trim(),
    };
  }

  async function unlockWithAccountKey(cryptoKey, config) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    if (!cryptoKey) throw new Error("Online Account vault key is locked.");
    if (!config || !config.verifier_iv || !config.verifier_ct) throw new Error("Vault configuration is missing.");
    let plain;
    try {
      plain = await decryptBytesWithKey(cryptoKey, config.verifier_iv, config.verifier_ct);
    } catch {
      throw new Error("Online Account key did not match this Vault. Unlock the linked account first.");
    }
    if (new TextDecoder().decode(plain) !== VERIFIER_MAGIC) {
      throw new Error("Online Account key did not match this Vault.");
    }
    _key = cryptoKey;
    _secretKind = "account_dek";
    _iterations = 0;
    return true;
  }

  async function prepareRekeyWithAccountKey(cryptoKey, newHint, decryptedItems, decryptedFiles, meta = {}) {
    if (!isUnlocked()) throw new Error("Unlock the vault before changing your lock.");
    if (!cryptoKey) throw new Error("Online Account vault key is locked.");
    const verifier = await encryptBytesWithKey(cryptoKey, new TextEncoder().encode(VERIFIER_MAGIC));
    const uid = meta && meta.user_id != null ? String(meta.user_id) : "local";
    const items = [];
    for (const it of decryptedItems || []) {
      const enc = await encryptJson(it.payload, cryptoKey);
      items.push({ id: it.id, iv: enc.iv, ciphertext: enc.ciphertext });
    }
    const files = [];
    for (const fl of decryptedFiles || []) {
      const enc = await encryptBytes(fl.bytes, cryptoKey);
      files.push({ id: fl.id, iv: enc.iv, data_ct: enc.data_ct });
    }
    return {
      newKey: cryptoKey,
      newKind: "account_dek",
      payload: {
        config: {
          kdf_alg: "ACCOUNT-DEK-AES-GCM",
          kdf_iterations: 0,
          kdf_salt: `account_dek:${uid}`,
          verifier_iv: verifier.iv,
          verifier_ct: verifier.data_ct,
          secret_kind: "account_dek",
          hint: String(newHint || "").trim(),
        },
        items,
        files,
      },
    };
  }

  async function setup(secret, options = {}) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    const s = String(secret || "");
    if (s.length < 4) throw new Error("PIN or passphrase must be at least 4 characters.");
    const iterations = Number(options.iterations || DEFAULT_ITERATIONS);
    const salt = randomBytes(SALT_BYTES);
    const key = await deriveKey(s, salt, iterations);
    const enc = new TextEncoder();
    const verifier = await encryptBytesWithKey(key, enc.encode(VERIFIER_MAGIC));
    const cls = classifySecret(s);
    const kind = options.secret_kind === "pin" || cls.kind === "pin" ? "pin" : "passphrase";
    _key = key;
    _secretKind = kind;
    _iterations = iterations;
    return {
      kdf_alg: "PBKDF2-SHA256",
      kdf_iterations: iterations,
      kdf_salt: bytesToB64(salt),
      verifier_iv: verifier.iv,
      verifier_ct: verifier.data_ct,
      secret_kind: kind,
      auto_lock_mins: Number(options.auto_lock_mins ?? 15),
      hint: String(options.hint || "").trim(),
    };
  }

  async function unlock(secret, config) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    if (!config || !config.kdf_salt || !config.verifier_iv || !config.verifier_ct) {
      throw new Error("Vault configuration is missing.");
    }
    const salt = b64ToBytes(config.kdf_salt);
    const iters = Number(config.kdf_iterations || DEFAULT_ITERATIONS);
    const candidateKey = await deriveKey(String(secret || ""), salt, iters);
    let plain;
    try {
      plain = await decryptBytesWithKey(candidateKey, config.verifier_iv, config.verifier_ct);
    } catch {
      throw new Error("Incorrect PIN or master passphrase.");
    }
    const txt = new TextDecoder().decode(plain);
    if (txt !== VERIFIER_MAGIC) {
      throw new Error("Incorrect PIN or master passphrase.");
    }
    _key = candidateKey;
    _secretKind = config.secret_kind || "passphrase";
    _iterations = iters;
    return true;
  }

  function getKeyHandle() {
    if (!_key) return null;
    return { key: _key, secret_kind: _secretKind, iterations: _iterations };
  }

  async function restoreWithKey(cryptoKey, config) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    if (!cryptoKey || !config || !config.verifier_iv || !config.verifier_ct) {
      throw new Error("Saved Vault key or configuration is invalid.");
    }
    const plain = await decryptBytesWithKey(cryptoKey, config.verifier_iv, config.verifier_ct);
    if (new TextDecoder().decode(plain) !== VERIFIER_MAGIC) {
      throw new Error("Saved Vault key did not match.");
    }
    _key = cryptoKey;
    _secretKind = config.secret_kind || "passphrase";
    _iterations = Number(config.kdf_iterations || DEFAULT_ITERATIONS);
    return true;
  }

  function lock() {
    _key = null;
  }

  function isUnlocked() {
    return _key !== null;
  }

  function getInfo() {
    return {
      supported: isSupported(),
      unlocked: _key !== null,
      secret_kind: _secretKind,
      iterations: _iterations,
    };
  }

  async function encryptJson(obj, keyOverride = null) {
    const k = keyOverride || _key;
    if (!k) throw new Error("Vault is locked.");
    const raw = new TextEncoder().encode(JSON.stringify(obj));
    const res = await encryptBytesWithKey(k, raw);
    return { iv: res.iv, ciphertext: res.data_ct };
  }

  async function decryptJson(ivB64, ctB64, keyOverride = null) {
    const k = keyOverride || _key;
    if (!k) throw new Error("Vault is locked.");
    const raw = await decryptBytesWithKey(k, ivB64, ctB64);
    return JSON.parse(new TextDecoder().decode(raw));
  }

  async function encryptBytes(arrayBufferOrU8, keyOverride = null) {
    const k = keyOverride || _key;
    if (!k) throw new Error("Vault is locked.");
    return encryptBytesWithKey(k, arrayBufferOrU8 instanceof Uint8Array ? arrayBufferOrU8 : new Uint8Array(arrayBufferOrU8));
  }

  async function decryptBytes(ivB64, ctB64, keyOverride = null) {
    const k = keyOverride || _key;
    if (!k) throw new Error("Vault is locked.");
    return decryptBytesWithKey(k, ivB64, ctB64);
  }

  async function prepareRekey(newSecret, newHint, decryptedItems, decryptedFiles) {
    if (!isUnlocked()) throw new Error("Unlock the vault before changing your passphrase.");
    const s = String(newSecret || "");
    if (s.length < 4) throw new Error("New PIN or passphrase must be at least 4 characters.");
    const salt = randomBytes(SALT_BYTES);
    const iters = DEFAULT_ITERATIONS;
    const newKey = await deriveKey(s, salt, iters);
    const verifier = await encryptBytesWithKey(newKey, new TextEncoder().encode(VERIFIER_MAGIC));
    const cls = classifySecret(s);

    const items = [];
    for (const it of decryptedItems || []) {
      const enc = await encryptJson(it.payload, newKey);
      items.push({ id: it.id, iv: enc.iv, ciphertext: enc.ciphertext });
    }
    const files = [];
    for (const fl of decryptedFiles || []) {
      const enc = await encryptBytes(fl.bytes, newKey);
      files.push({ id: fl.id, iv: enc.iv, data_ct: enc.data_ct });
    }

    return {
      newKey,
      newKind: cls.kind,
      payload: {
        config: {
          kdf_iterations: iters,
          kdf_salt: bytesToB64(salt),
          verifier_iv: verifier.iv,
          verifier_ct: verifier.data_ct,
          secret_kind: cls.kind,
          hint: String(newHint || "").trim(),
        },
        items,
        files,
      },
    };
  }

  function applyRekeyedKey(newKey, newKind) {
    _key = newKey;
    _secretKind = newKind || "passphrase";
    _iterations = DEFAULT_ITERATIONS;
  }

  function generatePassword(opts = {}) {
    const len = Math.max(8, Math.min(64, Number(opts.length || 20)));
    if (opts.memorable) {
      const numWords = Math.max(3, Math.min(8, Number(opts.words || 4)));
      const picks = [];
      const rand = new Uint32Array(numWords + 1);
      window.crypto.getRandomValues(rand);
      for (let i = 0; i < numWords; i++) {
        const w = WORDS[rand[i] % WORDS.length];
        picks.push(w[0].toUpperCase() + w.slice(1));
      }
      const sep = opts.separator || "-";
      const tail = opts.numbers !== false ? `${sep}${rand[numWords] % 90 + 10}` : "";
      return picks.join(sep) + tail;
    }

    let charset = "";
    const req = [];
    if (opts.lower !== false) { charset += "abcdefghijklmnopqrstuvwxyz"; req.push("abcdefghijklmnopqrstuvwxyz"); }
    if (opts.upper !== false) { charset += "ABCDEFGHIJKLMNOPQRSTUVWXYZ"; req.push("ABCDEFGHIJKLMNOPQRSTUVWXYZ"); }
    if (opts.numbers !== false) { charset += "0123456789"; req.push("0123456789"); }
    if (opts.symbols !== false) { charset += "!@#$%^&*()-_=+[]{};:,.?"; req.push("!@#$%^&*()-_=+[]{};:,.?"); }
    if (!charset) charset = "abcdefghijklmnopqrstuvwxyz0123456789";

    const rand = new Uint32Array(len);
    window.crypto.getRandomValues(rand);
    const chars = [];
    for (let i = 0; i < len; i++) chars.push(charset[rand[i] % charset.length]);
    // Guarantee at least one char from each selected class
    req.forEach((cls, idx) => {
      if (idx < chars.length) chars[idx] = cls[rand[(len - 1 - idx) % len] % cls.length];
    });
    // Fisher-Yates shuffle using crypto RNG
    const shuf = new Uint32Array(chars.length);
    window.crypto.getRandomValues(shuf);
    for (let i = chars.length - 1; i > 0; i--) {
      const j = shuf[i] % (i + 1);
      const tmp = chars[i];
      chars[i] = chars[j];
      chars[j] = tmp;
    }
    return chars.join("");
  }

  function scorePassword(pw) {
    const s = String(pw || "");
    if (!s) return { level: "weak", label: "Empty", entropy: 0, pct: 0 };
    let pool = 0;
    if (/[a-z]/.test(s)) pool += 26;
    if (/[A-Z]/.test(s)) pool += 26;
    if (/\d/.test(s)) pool += 10;
    if (/[^a-zA-Z0-9]/.test(s)) pool += 32;
    const entropy = pool > 0 ? Math.round(s.length * Math.log2(pool)) : 0;
    if (entropy >= 80) return { level: "strong", label: "Strong", entropy, pct: 100 };
    if (entropy >= 60) return { level: "good", label: "Good", entropy, pct: 78 };
    if (entropy >= 42) return { level: "fair", label: "Fair", entropy, pct: 52 };
    return { level: "weak", label: "Weak", entropy, pct: 26 };
  }

  /* ---------- Password Manager Importer (100% Client-Side in RAM) ---------- */
  function getMissingLoginFields(d) {
    const obj = d || {};
    const miss = [];
    if (!String(obj.title || "").trim()) miss.push("Name");
    if (!String(obj.username || "").trim()) miss.push("Username/Email");
    if (!String(obj.password || "").trim()) miss.push("Password");
    if (!String(obj.url || "").trim()) miss.push("Website/App");
    return miss;
  }

  function guessLoginCategory(title, url, group) {
    const txt = `${title || ""} ${url || ""} ${group || ""}`.toLowerCase();
    if (/bank|credit|chase|citi|amex|capitalone|wells|discover|bhfcu|paypal|venmo|cashapp|robinhood|fidelity|vanguard|schwab|coinbase|stripe|irs|tax|loan|nelnet|sofi/.test(txt)) return "finance";
    if (/gmail|google|icloud|apple|outlook|microsoft|proton|yahoo|dropbox|drive|onedrive|mail|email/.test(txt)) return "email";
    if (/amazon|ebay|walmart|target|bestbuy|etsy|shopify|costco|newegg|steam|nike|shop|store/.test(txt)) return "shopping";
    if (/canvas|blackboard|edu|school|university|college|github|gitlab|slack|zoom|notion|linkedin|workday|adp|indeed|office/.test(txt)) return "school_work";
    if (/discord|reddit|twitter|x\.com|instagram|facebook|tiktok|snapchat|twitch|youtube|spotify|netflix|hulu|xbox|playstation|nintendo|riot|epic/.test(txt)) return "social";
    return "other";
  }

  function hostFromUrl(u) {
    const s = String(u || "").trim();
    if (!s) return "";
    try {
      const parsed = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
      return parsed.hostname.replace(/^www\./i, "");
    } catch {
      return "";
    }
  }

  function parseCsvRows(text) {
    const clean = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\n") {
        row.push(field);
        if (row.some((c) => c.trim() !== "")) rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
    row.push(field);
    if (row.some((c) => c.trim() !== "")) rows.push(row);
    return rows;
  }

  function parsePasswordImport(rawText, fileName = "", colOverrides = null) {
    const txt = String(rawText || "").replace(/^\uFEFF/, "").trim();
    if (!txt) throw new Error("Import file or pasted text is empty.");

    // JSON formats (Bitwarden JSON)
    if (txt.startsWith("{") || txt.startsWith("[") || /\.json$/i.test(fileName)) {
      let data;
      try { data = JSON.parse(txt); } catch { throw new Error("Invalid JSON file."); }
      const rawItems = Array.isArray(data) ? data : (data.items || data.logins || []);
      if (!Array.isArray(rawItems) || !rawItems.length) {
        throw new Error("No login items found in JSON export.");
      }
      const rows = [];
      for (const it of rawItems) {
        // Bitwarden type 1 = Login (skip notes/cards/identities unless they have login object)
        const login = it.login || it;
        if (it.type !== undefined && Number(it.type) !== 1 && !it.login) continue;
        const url = (login.uris && login.uris[0] && login.uris[0].uri) || login.url || login.uri || "";
        const title = String(it.name || it.title || hostFromUrl(url) || "").trim();
        const username = String(login.username || it.username || login.email || "").trim();
        const password = String(login.password || it.password || "");
        const has2fa = Boolean(login.totp || it.totp || it.otp || it.has_2fa);
        const notes = String(it.notes || it.note || "").trim();
        const entry = {
          title,
          url: String(url || "").trim(),
          username,
          password,
          category: guessLoginCategory(title, url, it.folder || it.category || ""),
          has_2fa: has2fa,
          notes,
        };
        entry.missing = getMissingLoginFields(entry);
        rows.push(entry);
      }
      return { format: Array.isArray(data) ? "Generic JSON" : "Bitwarden JSON", headers: [], mapping: {}, rows };
    }

    // CSV formats
    const grid = parseCsvRows(txt);
    if (grid.length < 2) throw new Error("CSV needs a header row and at least one login row.");
    const headers = grid[0].map((h) => String(h || "").trim());
    const hLow = headers.map((h) => h.toLowerCase());

    const findCol = (candidates, exclude = []) => {
      for (const c of candidates) {
        const idx = hLow.findIndex((h, i) => !exclude.includes(i) && h === c);
        if (idx >= 0) return idx;
      }
      for (const c of candidates) {
        const idx = hLow.findIndex((h, i) => !exclude.includes(i) && h.includes(c));
        if (idx >= 0) return idx;
      }
      return -1;
    };

    // Detect popular password manager CSV fingerprints
    const has = (name) => hLow.includes(name);
    let format = "Generic CSV";
    if (has("login_uri") && has("login_username")) format = "Bitwarden CSV";
    else if (has("otpauth") && has("title") && has("url")) format = "Apple / 1Password CSV";
    else if (has("httprealm") && has("formactionorigin")) format = "Firefox CSV";
    else if (has("grouping") && has("extra") && has("fav")) format = "LastPass CSV";
    else if (has("group") && has("title") && has("username") && has("url")) format = "KeePass / KeePassXC CSV";
    else if (has("username2") && has("note")) format = "Dashlane CSV";
    else if (has("name") && has("email") && has("username") && has("totp")) format = "Proton Pass CSV";
    else if (has("name") && has("url") && has("username") && has("password")) format = "Chrome / Edge / Brave CSV";

    const usernameIdx = findCol(["login_username", "username", "email", "login", "user", "userid", "username2"]);
    const passwordIdx = findCol(["login_password", "password", "pass", "pwd", "secret"], [usernameIdx]);
    const urlIdx = findCol(["login_uri", "url", "uri", "website", "web address", "hostname", "origin", "link"], [usernameIdx, passwordIdx]);
    const autoMap = {
      title: findCol(["name", "title", "site", "service", "website name", "account", "label"], [usernameIdx, passwordIdx, urlIdx]),
      url: urlIdx,
      username: usernameIdx,
      password: passwordIdx,
      notes: findCol(["notes", "note", "extra", "comments", "comment", "description"], [usernameIdx, passwordIdx, urlIdx]),
      totp: findCol(["login_totp", "totp", "otpauth", "otp", "2fa"], [usernameIdx, passwordIdx, urlIdx]),
      group: findCol(["folder", "grouping", "group", "category", "vault", "tags"], [usernameIdx, passwordIdx, urlIdx]),
    };

    const mapping = { ...autoMap };
    if (colOverrides && typeof colOverrides === "object") {
      Object.keys(colOverrides).forEach((k) => {
        const v = Number(colOverrides[k]);
        if (!Number.isNaN(v)) mapping[k] = v;
      });
    }

    const pick = (r, idx) => (idx >= 0 && idx < r.length ? String(r[idx] || "").trim() : "");
    const rows = [];
    for (let i = 1; i < grid.length; i++) {
      const r = grid[i];
      if (!r.some((c) => String(c || "").trim() !== "")) continue;
      const url = pick(r, mapping.url);
      let title = pick(r, mapping.title);
      const username = pick(r, mapping.username);
      const password = mapping.password >= 0 && mapping.password < r.length ? String(r[mapping.password] || "") : "";
      const notes = pick(r, mapping.notes);
      const totp = pick(r, mapping.totp);
      const group = pick(r, mapping.group);
      // Do NOT auto-fill title if user wants missing-name warnings to be accurate; keep blank if missing!
      if (format === "Firefox CSV" && !title && url) title = hostFromUrl(url);
      const entry = {
        title,
        url,
        username,
        password,
        category: guessLoginCategory(title, url, group),
        has_2fa: Boolean(totp),
        notes,
      };
      entry.missing = getMissingLoginFields(entry);
      rows.push(entry);
    }
    return { format, headers, mapping, rows };
  }

  async function encryptLockdownPayload(secret, payloadObj, scopes) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    const s = String(secret || "");
    if (s.length < 4) throw new Error("Lockdown passphrase/PIN must be at least 4 characters.");
    const salt = randomBytes(SALT_BYTES);
    const iters = DEFAULT_ITERATIONS;
    const key = await deriveKey(s, salt, iters);
    const enc = await encryptJson(payloadObj, key);
    const cls = classifySecret(s);
    return {
      kdf_iterations: iters,
      kdf_salt: bytesToB64(salt),
      iv: enc.iv,
      ciphertext: enc.ciphertext,
      secret_kind: cls.kind,
      scopes,
    };
  }

  async function decryptLockdownPayload(secret, container) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    if (!container || !container.kdf_salt || !container.iv || !container.ciphertext) {
      throw new Error("Lockdown container is corrupted or missing.");
    }
    const salt = b64ToBytes(container.kdf_salt);
    const iters = Number(container.kdf_iterations || DEFAULT_ITERATIONS);
    const key = await deriveKey(String(secret || ""), salt, iters);
    try {
      return await decryptJson(container.iv, container.ciphertext, key);
    } catch {
      throw new Error("Incorrect Lockdown passphrase or PIN.");
    }
  }

  async function deriveLockdownKey(secret, container) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    if (!container || !container.kdf_salt) throw new Error("Lockdown container is missing salt.");
    const salt = b64ToBytes(container.kdf_salt);
    const iters = Number(container.kdf_iterations || DEFAULT_ITERATIONS);
    return deriveKey(String(secret || ""), salt, iters); // Non-extractable CryptoKey
  }

  async function encryptLockdownWithKey(cryptoKey, payloadObj, scopes, meta = {}) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    if (!cryptoKey) throw new Error("Online Account vault key is locked.");
    const enc = await encryptJson(payloadObj, cryptoKey);
    const uid = meta && meta.user_id != null ? String(meta.user_id) : "local";
    return {
      key_source: "account_dek",
      kdf_iterations: 0,
      kdf_salt: `account_dek:${uid}`,
      iv: enc.iv,
      ciphertext: enc.ciphertext,
      secret_kind: "account_dek",
      scopes,
    };
  }

  async function decryptLockdownWithKey(cryptoKey, container) {
    if (!isSupported()) throw new Error("Web Crypto API is unavailable in this browser context.");
    if (!cryptoKey || !container || !container.iv || !container.ciphertext) {
      throw new Error("Saved Lockdown key or container is invalid.");
    }
    return decryptJson(container.iv, container.ciphertext, cryptoKey);
  }

  window.PulseVaultCrypto = {
    DEFAULT_ITERATIONS,
    isSupported,
    classifySecret,
    setup,
    setupWithAccountKey,
    unlock,
    unlockWithAccountKey,
    restoreWithKey,
    getKeyHandle,
    lock,
    isUnlocked,
    getInfo,
    encryptJson,
    decryptJson,
    encryptBytes,
    decryptBytes,
    encryptLockdownPayload,
    encryptLockdownWithKey,
    decryptLockdownPayload,
    deriveLockdownKey,
    decryptLockdownWithKey,
    prepareRekey,
    prepareRekeyWithAccountKey,
    applyRekeyedKey,
    generatePassword,
    scorePassword,
    getMissingLoginFields,
    parseCsvRows,
    parsePasswordImport,
  };
})();
