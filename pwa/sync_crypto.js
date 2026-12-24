/* LifeLedger Zero-Knowledge E2EE Sync Crypto (Web Crypto API — zero deps)
 *
 * Security model:
 * - Generates a random 256-bit Data Encryption Key (DEK) per user.
 * - Wraps the DEK with PBKDF2-HMAC-SHA256 (310,000 iterations) derived from the
 *   user's Sync Passphrase, and wraps a second copy using a 24-word Recovery Key.
 * - Keeps the active DEK strictly in JS RAM (CryptoKey) — never written to disk,
 *   localStorage, IndexedDB, SQLite, or sent to any server.
 * - Encrypts every snapshot with AES-256-GCM (random 12-byte IV) and binds AAD
 *   to { user_id, key_epoch, blob_type, rev } so ciphertext cannot be replayed
 *   across users, key epochs, or blob types.
 * - SHA-256 is computed over the UTF-8 base64 ciphertext string to match the
 *   sync server's integrity check verbatim.
 */
(function (root) {
  "use strict";

  const PBKDF2_ITERS = 310000;
  const REC_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 unambiguous chars (5 bits/char × 32 = 160 bits)
  const ENC = new TextEncoder();
  const DEC = new TextDecoder();

  // 256 distinct easy-to-type words (1 byte -> 1 word, zero modulo bias; 24 words = 192 bits entropy).
  const WORDLIST = [
    "acorn","amber","anchor","apple","apricot","arch","arrow","aspen",
    "atlas","autumn","badge","bamboo","banner","basil","beacon","beech",
    "berry","birch","blade","bloom","bluff","board","bolt","boulder",
    "branch","breeze","brick","bridge","brook","brush","cabin","cactus",
    "canyon","canvas","carbon","cedar","chalk","charm","cherry","cider",
    "cirrus","cliff","clock","cloud","clover","cobalt","comet","compass",
    "copper","coral","cottage","cotton","cougar","crane","creek","crest",
    "crown","crystal","current","cypress","dagger","daisy","delta","desert",
    "dewdrop","dial","diamond","drift","dune","eagle","earth","echo",
    "eclipse","elder","elm","ember","emerald","engine","falcon","feather",
    "fennel","fern","field","finch","fjord","flame","flint","flora",
    "forest","forge","fossil","frost","garden","garnet","geyser","glacier",
    "glade","glass","globe","granite","gravel","grove","harbor","hazel",
    "hearth","heath","heron","hollow","honey","horizon","indigo","inlet",
    "iris","island","ivory","ivy","jasper","juniper","kayak","kernel",
    "kettle","kestrel","kite","knoll","lagoon","larch","lark","lantern",
    "laurel","lava","ledge","lemon","lichen","lilac","linden","linen",
    "lotus","lynx","magpie","maple","marble","marsh","meadow","melon",
    "mesa","mint","mirror","mist","monarch","moss","moth","nectar",
    "needle","nettle","nimbus","north","nutmeg","oak","oasis","ocean",
    "ochre","olive","onyx","opal","orbit","orchid","osprey","otter",
    "owl","paddle","palm","panther","paper","pebble","pelican","peony",
    "pepper","petal","pine","pivot","planet","plaza","plum","pocket",
    "poplar","poppy","portal","prism","puffin","quartz","quail","quilt",
    "rabbit","radar","rain","raven","redwood","reef","ridge","ripple",
    "river","robin","rocket","rose","rowan","ruby","runway","saffron",
    "sage","salmon","sand","saturn","scout","scribe","shell","shield",
    "shore","sierra","silver","slate","snow","solar","sparrow","spruce",
    "star","steam","stone","storm","stream","summit","sunset","swift",
    "sycamore","thistle","thrush","thunder","thyme","tide","timber","topaz",
    "torch","trail","trout","tulip","tundra","umber","valley","velvet",
    "verge","violet","walnut","wave","willow","wind","winter","wren",
  ];

  if (WORDLIST.length !== 256 || new Set(WORDLIST).size !== 256) {
    throw new Error("PulseSyncCrypto wordlist integrity error");
  }

  let _activeDek = null;      // CryptoKey (non-extractable in RAM)
  let _activeEpoch = 1;
  let _activeUserId = null;
  let _pendingVaultKey = null; // RAM-only CryptoKey held briefly during 2FA challenge in Single-Password Mode

  function subtle() {
    if (root.crypto && root.crypto.subtle) return root.crypto.subtle;
    throw new Error("Web Crypto API is unavailable in this environment.");
  }

  function randomBytes(len) {
    const out = new Uint8Array(len);
    root.crypto.getRandomValues(out);
    return out;
  }

  function bytesToB64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const chunk = 0x8000;
    let bin = "";
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function b64ToBytes(b64) {
    const bin = atob(String(b64 || "").trim());
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToHex(bytes) {
    return Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async function sha256Hex(str) {
    const digest = await subtle().digest("SHA-256", ENC.encode(String(str)));
    return bytesToHex(digest);
  }

  function is32CharRecoveryKey(raw) {
    const stripped = String(raw || "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
    return stripped.length === 32;
  }

  function formatRecoveryKey32(raw32) {
    const s = String(raw32 || "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
    return s.match(/.{1,4}/g)?.join("-") || s;
  }

  function generateRecoveryKey32() {
    const bytes = randomBytes(32);
    let out = "";
    for (let i = 0; i < 32; i++) {
      out += REC_ALPHABET[bytes[i] & 31];
    }
    return formatRecoveryKey32(out);
  }

  function normalizeRecoveryKey(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    // Support BOTH new 32-char grouped keys AND legacy 16-24 word recovery keys
    if (!s.includes(" ") && is32CharRecoveryKey(s)) {
      return s.toUpperCase().replace(/[^A-Z0-9]+/g, "");
    }
    const stripped = s.toUpperCase().replace(/[^A-Z0-9]+/g, "");
    if (stripped.length === 32 && !/^[a-z\s]+$/.test(s.toLowerCase())) {
      return stripped;
    }
    return s.toLowerCase().replace(/[^a-z]+/g, " ").trim().replace(/\s+/g, " ");
  }

  function generateRecoveryKey() {
    return generateRecoveryKey32();
  }

  function generateAuthSalt() {
    return bytesToB64(randomBytes(16));
  }

  /**
   * HKDF-SHA256 domain separation for Mode A (Single-Password Mode):
   *   password + auth_salt -> PBKDF2-SHA256 (310k iters) -> 256-bit master_key
   *   master_key -> HKDF(info="lifeledger-auth-hash-v1") -> auth_hash (sent to server)
   *   master_key -> HKDF(info="lifeledger-vault-key-v1") -> vault_key (RAM-only AES-GCM key)
   */
  async function deriveLinkedKeys(password, authSaltB64, iterations) {
    if (!password || String(password).length < 8) {
      throw new Error("Password must be at least 8 characters.");
    }
    const iters = Number(iterations) || PBKDF2_ITERS;
    const salt = b64ToBytes(authSaltB64);
    const pbkdfBase = await subtle().importKey("raw", ENC.encode(String(password)), "PBKDF2", false, ["deriveBits"]);
    const masterBits = await subtle().deriveBits(
      { name: "PBKDF2", salt, iterations: iters, hash: "SHA-256" },
      pbkdfBase,
      256
    );
    const hkdfBase = await subtle().importKey("raw", masterBits, "HKDF", false, ["deriveBits", "deriveKey"]);
    const authBits = await subtle().deriveBits(
      { name: "HKDF", hash: "SHA-256", salt, info: ENC.encode("lifeledger-auth-hash-v1") },
      hkdfBase,
      256
    );
    const vaultKey = await subtle().deriveKey(
      { name: "HKDF", hash: "SHA-256", salt, info: ENC.encode("lifeledger-vault-key-v1") },
      hkdfBase,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    new Uint8Array(masterBits).fill(0);
    return {
      auth_hash: bytesToB64(new Uint8Array(authBits)),
      vault_key: vaultKey,
      auth_salt: authSaltB64,
      auth_iters: iters,
    };
  }

  function setPendingVaultKey(vk) { _pendingVaultKey = vk || null; }
  function getPendingVaultKey() { return _pendingVaultKey; }
  function clearPendingVaultKey() { _pendingVaultKey = null; }

  async function deriveKek(secretStr, saltB64, iterations) {
    const base = await subtle().importKey("raw", ENC.encode(secretStr), "PBKDF2", false, ["deriveKey"]);
    return subtle().deriveKey(
      {
        name: "PBKDF2",
        salt: b64ToBytes(saltB64),
        iterations: Number(iterations) || PBKDF2_ITERS,
        hash: "SHA-256",
      },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function wrapDekBytes(dekRaw, kek) {
    const iv = randomBytes(12);
    const ct = await subtle().encrypt({ name: "AES-GCM", iv }, kek, dekRaw);
    return {
      wrapped: bytesToB64(new Uint8Array(ct)),
      iv: bytesToB64(iv),
    };
  }

  async function unwrapDekBytes(wrappedB64, ivB64, kek) {
    const plain = await subtle().decrypt(
      { name: "AES-GCM", iv: b64ToBytes(ivB64) },
      kek,
      b64ToBytes(wrappedB64)
    );
    return new Uint8Array(plain);
  }

  async function importRuntimeDek(dekRaw) {
    return subtle().importKey("raw", dekRaw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  }

  function buildAad(meta) {
    return JSON.stringify({
      v: 1,
      user_id: Number(meta.user_id),
      key_epoch: Number(meta.key_epoch || 1),
      blob_type: String(meta.blob_type || "snapshot"),
      rev: Number(meta.rev || 0),
    });
  }

  async function createKeystoreWithVaultKey(vaultKey, userId, recoveryKeyInput, authSaltB64, iterations) {
    const recDisplay = recoveryKeyInput ? String(recoveryKeyInput).trim() : generateRecoveryKey32();
    const recNorm = normalizeRecoveryKey(recDisplay);
    if (recNorm.length !== 32 && recNorm.split(" ").length < 16) {
      throw new Error("Recovery key must be a 32-character key (or legacy 16+ word phrase).");
    }
    const dekRaw = randomBytes(32);
    const recSalt = bytesToB64(randomBytes(16));
    const recKek = await deriveKek(recNorm, recSalt, PBKDF2_ITERS);
    const passWrap = await wrapDekBytes(dekRaw, vaultKey);
    const recWrap = await wrapDekBytes(dekRaw, recKek);

    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = 1;
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);

    return {
      recoveryKey: recNorm.length === 32 ? formatRecoveryKey32(recNorm) : recNorm,
      keystore: {
        kdf_alg: "PBKDF2-HKDF-SHA256",
        kdf_iterations: Number(iterations) || PBKDF2_ITERS,
        kdf_salt: String(authSaltB64 || ""),
        wrapped_dek_passphrase: passWrap.wrapped,
        wrapped_dek_passphrase_iv: passWrap.iv,
        recovery_kdf_iterations: PBKDF2_ITERS,
        recovery_kdf_salt: recSalt,
        wrapped_dek_recovery: recWrap.wrapped,
        wrapped_dek_recovery_iv: recWrap.iv,
        key_epoch: 1,
      },
    };
  }

  async function unlockWithVaultKey(vaultKey, keystore, userId) {
    if (!keystore || !keystore.wrapped_dek_passphrase || !vaultKey) {
      throw new Error("No encryption keystore found or missing vault key.");
    }
    let dekRaw;
    try {
      dekRaw = await unwrapDekBytes(keystore.wrapped_dek_passphrase, keystore.wrapped_dek_passphrase_iv, vaultKey);
    } catch {
      throw new Error("Could not unlock vault with your linked password (key mismatch).");
    }
    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = Number(keystore.key_epoch || 1);
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);
    return { unlocked: true, key_epoch: _activeEpoch };
  }

  async function recoverAndRewrapWithVaultKey(recoveryKey, newVaultKey, newSaltB64, newIters, keystore, userId) {
    const recNorm = normalizeRecoveryKey(recoveryKey);
    if (!recNorm) throw new Error("Please enter your 32-character Recovery Key.");
    const recKek = await deriveKek(recNorm, keystore.recovery_kdf_salt, keystore.recovery_kdf_iterations);
    let dekRaw;
    try {
      dekRaw = await unwrapDekBytes(keystore.wrapped_dek_recovery, keystore.wrapped_dek_recovery_iv, recKek);
    } catch {
      throw new Error("Invalid recovery key — could not unlock your encryption key.");
    }
    const passWrap = await wrapDekBytes(dekRaw, newVaultKey);
    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = Number(keystore.key_epoch || 1);
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);
    return {
      kdf_alg: "PBKDF2-HKDF-SHA256",
      kdf_iterations: Number(newIters) || PBKDF2_ITERS,
      kdf_salt: String(newSaltB64 || ""),
      wrapped_dek_passphrase: passWrap.wrapped,
      wrapped_dek_passphrase_iv: passWrap.iv,
      recovery_kdf_iterations: Number(keystore.recovery_kdf_iterations || PBKDF2_ITERS),
      recovery_kdf_salt: keystore.recovery_kdf_salt,
      wrapped_dek_recovery: keystore.wrapped_dek_recovery,
      wrapped_dek_recovery_iv: keystore.wrapped_dek_recovery_iv,
      key_epoch: _activeEpoch,
    };
  }

  async function rewrapCurrentKeystore({ currentMode, currentPasskey, currentVaultKey, targetMode, newVaultKey, newPassphrase, newSaltB64, newIters, keystore, userId }) {
    if (!keystore || !keystore.wrapped_dek_passphrase) {
      throw new Error("No existing keystore found on the server.");
    }
    let oldKek = currentVaultKey;
    if (!oldKek) {
      if (currentMode === "single_password") {
        throw new Error("Current password derivation key missing.");
      }
      oldKek = await deriveKek(String(currentPasskey || ""), keystore.kdf_salt, keystore.kdf_iterations);
    }
    let dekRaw;
    try {
      dekRaw = await unwrapDekBytes(keystore.wrapped_dek_passphrase, keystore.wrapped_dek_passphrase_iv, oldKek);
    } catch {
      throw new Error("Current vault passkey/password is incorrect.");
    }
    let outSalt, outIters, outAlg, outWrap;
    if (targetMode === "single_password") {
      outSalt = String(newSaltB64 || "");
      outIters = Number(newIters) || PBKDF2_ITERS;
      outAlg = "PBKDF2-HKDF-SHA256";
      outWrap = await wrapDekBytes(dekRaw, newVaultKey);
    } else {
      if (!newPassphrase || String(newPassphrase).length < 4) {
        dekRaw.fill(0);
        throw new Error("New Master Passkey / PIN must be at least 4 characters.");
      }
      outSalt = bytesToB64(randomBytes(16));
      outIters = PBKDF2_ITERS;
      outAlg = "PBKDF2-SHA256";
      const npKek = await deriveKek(String(newPassphrase), outSalt, outIters);
      outWrap = await wrapDekBytes(dekRaw, npKek);
    }
    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = Number(keystore.key_epoch || 1);
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);
    return {
      kdf_alg: outAlg,
      kdf_iterations: outIters,
      kdf_salt: outSalt,
      wrapped_dek_passphrase: outWrap.wrapped,
      wrapped_dek_passphrase_iv: outWrap.iv,
      recovery_kdf_iterations: Number(keystore.recovery_kdf_iterations || PBKDF2_ITERS),
      recovery_kdf_salt: keystore.recovery_kdf_salt,
      wrapped_dek_recovery: keystore.wrapped_dek_recovery,
      wrapped_dek_recovery_iv: keystore.wrapped_dek_recovery_iv,
      key_epoch: _activeEpoch,
    };
  }

  async function createKeystore(passphrase, userId, recoveryKeyInput) {
    if (!passphrase || String(passphrase).length < 4) {
      throw new Error("Sync encryption passphrase / PIN must be at least 4 characters.");
    }
    const recDisplay = recoveryKeyInput ? String(recoveryKeyInput).trim() : generateRecoveryKey32();
    const recKey = normalizeRecoveryKey(recDisplay);
    if (recKey.length !== 32 && recKey.split(" ").length < 16) {
      throw new Error("Recovery key must be a 32-character key (or legacy 16+ word phrase).");
    }

    const dekRaw = randomBytes(32);
    const passSalt = bytesToB64(randomBytes(16));
    const recSalt = bytesToB64(randomBytes(16));
    const passKek = await deriveKek(String(passphrase), passSalt, PBKDF2_ITERS);
    const recKek = await deriveKek(recKey, recSalt, PBKDF2_ITERS);

    const passWrap = await wrapDekBytes(dekRaw, passKek);
    const recWrap = await wrapDekBytes(dekRaw, recKek);

    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = 1;
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);

    return {
      recoveryKey: recKey.length === 32 ? formatRecoveryKey32(recKey) : recKey,
      keystore: {
        kdf_alg: "PBKDF2-SHA256",
        kdf_iterations: PBKDF2_ITERS,
        kdf_salt: passSalt,
        wrapped_dek_passphrase: passWrap.wrapped,
        wrapped_dek_passphrase_iv: passWrap.iv,
        recovery_kdf_iterations: PBKDF2_ITERS,
        recovery_kdf_salt: recSalt,
        wrapped_dek_recovery: recWrap.wrapped,
        wrapped_dek_recovery_iv: recWrap.iv,
        key_epoch: 1,
      },
    };
  }

  async function unlockWithPassphrase(passphrase, keystore, userId) {
    if (!keystore || !keystore.kdf_salt || !keystore.wrapped_dek_passphrase) {
      throw new Error("No encryption keystore found on the server yet.");
    }
    const kek = await deriveKek(String(passphrase || ""), keystore.kdf_salt, keystore.kdf_iterations);
    let dekRaw;
    try {
      dekRaw = await unwrapDekBytes(keystore.wrapped_dek_passphrase, keystore.wrapped_dek_passphrase_iv, kek);
    } catch {
      throw new Error("Incorrect sync encryption passphrase.");
    }
    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = Number(keystore.key_epoch || 1);
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);
    return { unlocked: true, key_epoch: _activeEpoch };
  }

  async function recoverAndRewrap(recoveryKey, newPassphrase, keystore, userId) {
    if (!newPassphrase || String(newPassphrase).length < 4) {
      throw new Error("New sync encryption passphrase / PIN must be at least 4 characters.");
    }
    const recNorm = normalizeRecoveryKey(recoveryKey);
    if (!recNorm) throw new Error("Please enter your 32-character Recovery Key (or legacy 24-word phrase).");
    const recKek = await deriveKek(recNorm, keystore.recovery_kdf_salt, keystore.recovery_kdf_iterations);
    let dekRaw;
    try {
      dekRaw = await unwrapDekBytes(keystore.wrapped_dek_recovery, keystore.wrapped_dek_recovery_iv, recKek);
    } catch {
      throw new Error("Invalid recovery key — could not unlock your encryption key.");
    }
    const passSalt = bytesToB64(randomBytes(16));
    const passKek = await deriveKek(String(newPassphrase), passSalt, PBKDF2_ITERS);
    const passWrap = await wrapDekBytes(dekRaw, passKek);

    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = Number(keystore.key_epoch || 1);
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);

    return {
      kdf_alg: "PBKDF2-SHA256",
      kdf_iterations: PBKDF2_ITERS,
      kdf_salt: passSalt,
      wrapped_dek_passphrase: passWrap.wrapped,
      wrapped_dek_passphrase_iv: passWrap.iv,
      recovery_kdf_iterations: Number(keystore.recovery_kdf_iterations || PBKDF2_ITERS),
      recovery_kdf_salt: keystore.recovery_kdf_salt,
      wrapped_dek_recovery: keystore.wrapped_dek_recovery,
      wrapped_dek_recovery_iv: keystore.wrapped_dek_recovery_iv,
      key_epoch: _activeEpoch,
    };
  }

  async function changePassphrase(currentPassphrase, newPassphrase, keystore, userId) {
    if (!newPassphrase || String(newPassphrase).length < 4) {
      throw new Error("New sync encryption passphrase / PIN must be at least 4 characters.");
    }
    const oldKek = await deriveKek(String(currentPassphrase || ""), keystore.kdf_salt, keystore.kdf_iterations);
    let dekRaw;
    try {
      dekRaw = await unwrapDekBytes(keystore.wrapped_dek_passphrase, keystore.wrapped_dek_passphrase_iv, oldKek);
    } catch {
      throw new Error("Current sync passphrase is incorrect.");
    }
    const passSalt = bytesToB64(randomBytes(16));
    const passKek = await deriveKek(String(newPassphrase), passSalt, PBKDF2_ITERS);
    const passWrap = await wrapDekBytes(dekRaw, passKek);

    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = Number(keystore.key_epoch || 1);
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);

    return {
      kdf_alg: "PBKDF2-SHA256",
      kdf_iterations: PBKDF2_ITERS,
      kdf_salt: passSalt,
      wrapped_dek_passphrase: passWrap.wrapped,
      wrapped_dek_passphrase_iv: passWrap.iv,
      recovery_kdf_iterations: Number(keystore.recovery_kdf_iterations || PBKDF2_ITERS),
      recovery_kdf_salt: keystore.recovery_kdf_salt,
      wrapped_dek_recovery: keystore.wrapped_dek_recovery,
      wrapped_dek_recovery_iv: keystore.wrapped_dek_recovery_iv,
      key_epoch: _activeEpoch,
    };
  }

  async function regenerateRecoveryKey(currentPassphrase, keystore, userId) {
    if (!keystore || !keystore.kdf_salt || !keystore.wrapped_dek_passphrase) {
      throw new Error("No encryption keystore found on the server yet.");
    }
    const passKek = await deriveKek(String(currentPassphrase || ""), keystore.kdf_salt, keystore.kdf_iterations);
    let dekRaw;
    try {
      dekRaw = await unwrapDekBytes(keystore.wrapped_dek_passphrase, keystore.wrapped_dek_passphrase_iv, passKek);
    } catch {
      throw new Error("Incorrect sync encryption passphrase.");
    }
    const recKey = normalizeRecoveryKey(generateRecoveryKey32());
    const recSalt = bytesToB64(randomBytes(16));
    const recKek = await deriveKek(recKey, recSalt, PBKDF2_ITERS);
    const recWrap = await wrapDekBytes(dekRaw, recKek);

    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = Number(keystore.key_epoch || 1);
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);

    return {
      recoveryKey: recKey.length === 32 ? formatRecoveryKey32(recKey) : recKey,
      keystore: {
        kdf_alg: String(keystore.kdf_alg || "PBKDF2-SHA256"),
        kdf_iterations: Number(keystore.kdf_iterations || PBKDF2_ITERS),
        kdf_salt: keystore.kdf_salt,
        wrapped_dek_passphrase: keystore.wrapped_dek_passphrase,
        wrapped_dek_passphrase_iv: keystore.wrapped_dek_passphrase_iv,
        recovery_kdf_iterations: PBKDF2_ITERS,
        recovery_kdf_salt: recSalt,
        wrapped_dek_recovery: recWrap.wrapped,
        wrapped_dek_recovery_iv: recWrap.iv,
        key_epoch: _activeEpoch,
      },
    };
  }

  async function regenerateRecoveryKeyWithVaultKey(vaultKey, keystore, userId) {
    if (!keystore || !keystore.wrapped_dek_passphrase || !vaultKey) {
      throw new Error("No encryption keystore found or missing vault key.");
    }
    let dekRaw;
    try {
      dekRaw = await unwrapDekBytes(keystore.wrapped_dek_passphrase, keystore.wrapped_dek_passphrase_iv, vaultKey);
    } catch {
      throw new Error("Incorrect password — could not unwrap vault key.");
    }
    const recKey = normalizeRecoveryKey(generateRecoveryKey32());
    const recSalt = bytesToB64(randomBytes(16));
    const recKek = await deriveKek(recKey, recSalt, PBKDF2_ITERS);
    const recWrap = await wrapDekBytes(dekRaw, recKek);

    _activeDek = await importRuntimeDek(dekRaw);
    _activeEpoch = Number(keystore.key_epoch || 1);
    _activeUserId = userId != null ? Number(userId) : null;
    dekRaw.fill(0);

    return {
      recoveryKey: formatRecoveryKey32(recKey),
      keystore: {
        kdf_alg: String(keystore.kdf_alg || "PBKDF2-HKDF-SHA256"),
        kdf_iterations: Number(keystore.kdf_iterations || PBKDF2_ITERS),
        kdf_salt: keystore.kdf_salt,
        wrapped_dek_passphrase: keystore.wrapped_dek_passphrase,
        wrapped_dek_passphrase_iv: keystore.wrapped_dek_passphrase_iv,
        recovery_kdf_iterations: PBKDF2_ITERS,
        recovery_kdf_salt: recSalt,
        wrapped_dek_recovery: recWrap.wrapped,
        wrapped_dek_recovery_iv: recWrap.iv,
        key_epoch: _activeEpoch,
      },
    };
  }

  async function encryptBlob(payloadObj, aadMeta) {
    if (!_activeDek) throw new Error("Sync encryption is locked. Unlock with your sync passphrase first.");
    const meta = {
      user_id: aadMeta.user_id != null ? aadMeta.user_id : _activeUserId,
      key_epoch: Number(aadMeta.key_epoch || _activeEpoch || 1),
      blob_type: String(aadMeta.blob_type || "snapshot"),
      rev: Number(aadMeta.rev || 0),
    };
    const aad = buildAad(meta);
    const iv = randomBytes(12);
    const plaintext = ENC.encode(JSON.stringify(payloadObj));
    const ctBuf = await subtle().encrypt(
      { name: "AES-GCM", iv, additionalData: ENC.encode(aad) },
      _activeDek,
      plaintext
    );
    const ciphertext = bytesToB64(new Uint8Array(ctBuf));
    const ciphertext_sha256 = await sha256Hex(ciphertext);
    return {
      key_epoch: meta.key_epoch,
      iv: bytesToB64(iv),
      aad,
      ciphertext,
      ciphertext_sha256,
    };
  }

  async function decryptBlob(blob, expectedMeta) {
    if (!_activeDek) throw new Error("Sync encryption is locked. Unlock with your sync passphrase first.");
    if (!blob || !blob.ciphertext || !blob.iv || !blob.aad) {
      throw new Error("Encrypted blob is missing required fields.");
    }
    const calcSha = await sha256Hex(blob.ciphertext);
    if (blob.ciphertext_sha256 && calcSha.toLowerCase() !== String(blob.ciphertext_sha256).toLowerCase()) {
      throw new Error("Encrypted blob integrity check failed (SHA-256 mismatch).");
    }
    let parsedAad;
    try {
      parsedAad = JSON.parse(blob.aad);
    } catch {
      throw new Error("Encrypted blob AAD metadata is invalid.");
    }
    if (expectedMeta) {
      if (expectedMeta.user_id != null && Number(parsedAad.user_id) !== Number(expectedMeta.user_id)) {
        throw new Error("AAD mismatch: blob belongs to a different user.");
      }
      if (expectedMeta.blob_type && String(parsedAad.blob_type) !== String(expectedMeta.blob_type)) {
        throw new Error("AAD mismatch: unexpected blob type.");
      }
      if (expectedMeta.key_epoch != null && Number(parsedAad.key_epoch) !== Number(expectedMeta.key_epoch)) {
        throw new Error("AAD mismatch: key epoch mismatch.");
      }
    }
    let plainBuf;
    try {
      plainBuf = await subtle().decrypt(
        { name: "AES-GCM", iv: b64ToBytes(blob.iv), additionalData: ENC.encode(blob.aad) },
        _activeDek,
        b64ToBytes(blob.ciphertext)
      );
    } catch {
      throw new Error("Decryption failed — ciphertext may be tampered with or key/AAD does not match.");
    }
    return JSON.parse(DEC.decode(plainBuf));
  }

  function lock() {
    _activeDek = null;
  }

  function isUnlocked() {
    return _activeDek !== null;
  }

  function getInfo() {
    return { unlocked: _activeDek !== null, key_epoch: _activeEpoch, user_id: _activeUserId };
  }

  // Returns the opaque non-extractable CryptoKey handle (never raw bytes) for
  // opt-in "Stay signed in" storage inside the device's local IndexedDB.
  function getRuntimeKey() {
    if (!_activeDek) return null;
    return { dek: _activeDek, key_epoch: _activeEpoch, user_id: _activeUserId };
  }

  function restoreRuntimeKey(handle) {
    if (!handle || !handle.dek) return false;
    _activeDek = handle.dek;
    _activeEpoch = Number(handle.key_epoch || 1);
    _activeUserId = handle.user_id != null ? Number(handle.user_id) : null;
    return true;
  }

  root.PulseSyncCrypto = {
    PBKDF2_ITERS,
    generateRecoveryKey,
    generateRecoveryKey32,
    formatRecoveryKey32,
    normalizeRecoveryKey,
    generateAuthSalt,
    deriveLinkedKeys,
    setPendingVaultKey,
    getPendingVaultKey,
    clearPendingVaultKey,
    sha256Hex,
    buildAad,
    createKeystore,
    createKeystoreWithVaultKey,
    unlockWithPassphrase,
    unlockWithVaultKey,
    recoverAndRewrap,
    recoverAndRewrapWithVaultKey,
    rewrapCurrentKeystore,
    changePassphrase,
    regenerateRecoveryKey,
    regenerateRecoveryKeyWithVaultKey,
    is32CharRecoveryKey,
    encryptBlob,
    decryptBlob,
    lock,
    isUnlocked,
    getInfo,
    getRuntimeKey,
    restoreRuntimeKey,
  };
})(typeof window !== "undefined" ? window : globalThis);
