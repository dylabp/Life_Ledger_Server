/* LifeLedger Zero-Storage Mail Credential Crypto (Web Crypto API — zero deps)
 *
 * Encrypts ONLY email account passwords (App Passwords / IMAP-SMTP secrets)
 * client-side with AES-256-GCM + PBKDF2-SHA256 (310,000 iterations) before
 * saving to `email_accounts` in SQLite. This lets encrypted mail credentials
 * sync safely across devices via Life_Ledger_Server without ever storing
 * plaintext email passwords or any email messages on disk.
 */
(function (root) {
  "use strict";

  const ITERATIONS = 310000;
  const ENC = new TextEncoder();
  const DEC = new TextDecoder();

  let _mailPassphrase = null; // Held strictly in RAM while Mail is unlocked
  let _mailSaltKeys = {}; // { [salt_b64]: CryptoKey (non-extractable AES-256-GCM) }

  function subtle() {
    if (root.crypto && root.crypto.subtle) return root.crypto.subtle;
    throw new Error("Web Crypto API is unavailable.");
  }

  function randBytes(len) {
    const out = new Uint8Array(len);
    root.crypto.getRandomValues(out);
    return out;
  }

  function toB64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let bin = "";
    for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
    return btoa(bin);
  }

  function isAccountLinked(accRow) {
    return Boolean(accRow && (accRow.cred_enc_mode === "account_dek" || String(accRow.cred_salt || "").startsWith("account_dek:")));
  }

  function fromB64(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    if (!clean) throw new Error("Missing encrypted mail credential data.");
    const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
    let bin;
    try {
      bin = atob(padded);
    } catch {
      throw new Error("Stored mail credential format is invalid (expected base64). Re-save your App Password in Edit Mail Account.");
    }
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveKey(passphrase, saltB64, iters) {
    const base = await subtle().importKey("raw", ENC.encode(String(passphrase || "")), "PBKDF2", false, ["deriveKey"]);
    return subtle().deriveKey(
      {
        name: "PBKDF2",
        salt: fromB64(saltB64),
        iterations: Number(iters) || ITERATIONS,
        hash: "SHA-256",
      },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptSecret(plaintext, passphraseOverride) {
    const pass = passphraseOverride != null ? String(passphraseOverride) : _mailPassphrase;
    if (!pass || pass.length < 4) {
      throw new Error("Set or unlock your Mail Master Passphrase first (min 4 chars).");
    }
    const saltB64 = toB64(randBytes(16));
    const iv = randBytes(12);
    const key = await deriveKey(pass, saltB64, ITERATIONS);
    const ct = await subtle().encrypt({ name: "AES-GCM", iv }, key, ENC.encode(String(plaintext || "")));
    return {
      cred_enc_mode: "passphrase",
      cred_salt: saltB64,
      cred_iters: ITERATIONS,
      cred_iv: toB64(iv),
      cred_ciphertext: toB64(new Uint8Array(ct)),
    };
  }

  async function decryptSecret(accRow, passphraseOverride) {
    const pass = passphraseOverride != null ? String(passphraseOverride) : _mailPassphrase;
    if (!accRow || !accRow.cred_ciphertext || !accRow.cred_iv || !accRow.cred_salt) {
      throw new Error("No encrypted password saved for this account.");
    }
    if (isAccountLinked(accRow)) {
      throw new Error("This mail account is linked to your Online Account key (not a separate Mail Master Passphrase). Unlock your Online Account to access it automatically.");
    }
    if (!pass) throw new Error("Mail is locked — enter your Mail Master Passphrase.");
    const key = await deriveKey(pass, accRow.cred_salt, accRow.cred_iters || ITERATIONS);
    try {
      const plain = await subtle().decrypt(
        { name: "AES-GCM", iv: fromB64(accRow.cred_iv) },
        key,
        fromB64(accRow.cred_ciphertext)
      );
      return DEC.decode(plain);
    } catch {
      throw new Error("Incorrect Mail Master Passphrase.");
    }
  }

  async function deriveMailKey(passphrase, saltB64, iters) {
    return deriveKey(String(passphrase || ""), saltB64, Number(iters) || ITERATIONS);
  }

  async function encryptSecretWithAccountKey(plaintext, cryptoKey, userId) {
    if (!cryptoKey) throw new Error("Online Account key is locked. Unlock your Online Account first.");
    const iv = randBytes(12);
    const ct = await subtle().encrypt({ name: "AES-GCM", iv }, cryptoKey, ENC.encode(String(plaintext || "")));
    const uid = userId != null ? String(userId) : "local";
    return {
      cred_enc_mode: "account_dek",
      cred_salt: `account_dek:${uid}`,
      cred_iters: 0,
      cred_iv: toB64(iv),
      cred_ciphertext: toB64(new Uint8Array(ct)),
    };
  }

  async function decryptSecretWithAccountKey(accRow, cryptoKey) {
    if (!cryptoKey) throw new Error("Online Account key is locked.");
    if (!accRow || !accRow.cred_ciphertext || !accRow.cred_iv) {
      throw new Error("No encrypted password saved for this account.");
    }
    try {
      const plain = await subtle().decrypt(
        { name: "AES-GCM", iv: fromB64(accRow.cred_iv) },
        cryptoKey,
        fromB64(accRow.cred_ciphertext)
      );
      return DEC.decode(plain);
    } catch {
      throw new Error("Online Account key did not match this mail account.");
    }
  }

  async function decryptSecretWithKey(accRow, cryptoKey) {
    if (!cryptoKey) throw new Error("Saved mail key is missing.");
    if (!accRow || !accRow.cred_ciphertext || !accRow.cred_iv) {
      throw new Error("No encrypted password saved for this account.");
    }
    try {
      const plain = await subtle().decrypt(
        { name: "AES-GCM", iv: fromB64(accRow.cred_iv) },
        cryptoKey,
        fromB64(accRow.cred_ciphertext)
      );
      return DEC.decode(plain);
    } catch {
      throw new Error("Saved device key did not match this mail account.");
    }
  }

  function setSessionSaltKey(saltB64, cryptoKey) {
    if (saltB64 && cryptoKey) _mailSaltKeys[String(saltB64)] = cryptoKey;
  }

  function getSessionSaltKey(saltB64) {
    return (saltB64 && _mailSaltKeys[String(saltB64)]) || null;
  }

  function hasSessionSaltKeys() {
    return Object.keys(_mailSaltKeys).length > 0;
  }

  function setSessionPassphrase(pass) {
    _mailPassphrase = pass ? String(pass) : null;
  }

  function isUnlocked() {
    return Boolean(_mailPassphrase) || hasSessionSaltKeys();
  }

  function lock() {
    _mailPassphrase = null;
    _mailSaltKeys = {};
  }

  root.PulseMailCrypto = {
    ITERATIONS,
    isAccountLinked,
    deriveMailKey,
    encryptSecret,
    encryptSecretWithAccountKey,
    decryptSecret,
    decryptSecretWithAccountKey,
    decryptSecretWithKey,
    setSessionPassphrase,
    setSessionSaltKey,
    getSessionSaltKey,
    hasSessionSaltKeys,
    isUnlocked,
    lock,
  };
})(typeof window !== "undefined" ? window : globalThis);
