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

  function fromB64(b64) {
    const bin = atob(String(b64 || "").trim());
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
    if (!pass) throw new Error("Mail is locked — enter your Mail Master Passphrase.");
    if (!accRow || !accRow.cred_ciphertext || !accRow.cred_iv || !accRow.cred_salt) {
      throw new Error("No encrypted password saved for this account.");
    }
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

  function setSessionPassphrase(pass) {
    _mailPassphrase = pass ? String(pass) : null;
  }

  function isUnlocked() {
    return Boolean(_mailPassphrase);
  }

  function lock() {
    _mailPassphrase = null;
  }

  root.PulseMailCrypto = {
    ITERATIONS,
    encryptSecret,
    decryptSecret,
    setSessionPassphrase,
    isUnlocked,
    lock,
  };
})(typeof window !== "undefined" ? window : globalThis);
