/* LifeLedger Mobile PWA IndexedDB Store (Zero-Knowledge Local Persistence)
 *
 * Stores ONLY:
 * 1. `auth`               - Session token + server metadata (revocable per device)
 * 2. `device_key`         - Optional opaque NON-EXTRACTABLE Web Crypto CryptoKey
 *                           (extractable: false) when user enables "Stay signed in".
 *                           Raw key bytes CANNOT be exported by JS or sent anywhere.
 * 3. `encrypted_snapshot` - AES-256-GCM encrypted app snapshot blob (zero plaintext!)
 */
(function (root) {
  "use strict";

  const DB_NAME = "lifeledger_mobile_v1";
  const STORE = "kv";
  let _dbPromise = null;

  function openDb() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
      if (!root.indexedDB) {
        reject(new Error("IndexedDB is unavailable in this browser."));
        return;
      }
      const req = root.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Could not open local storage."));
    });
    return _dbPromise;
  }

  async function kvGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const r = tx.objectStore(STORE).get(key);
      r.onsuccess = () => resolve(r.result === undefined ? null : r.result);
      r.onerror = () => reject(r.error);
    });
  }

  async function kvSet(key, val) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(val, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function kvDel(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function kvClear() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        return await navigator.storage.persist();
      }
    } catch {}
    return false;
  }

  async function getStorageEstimate() {
    try {
      if (navigator.storage && navigator.storage.estimate) {
        return await navigator.storage.estimate();
      }
    } catch {}
    return null;
  }

  root.LifeLedgerPWAStore = {
    getAuth: () => kvGet("auth"),
    setAuth: (v) => kvSet("auth", v),
    clearAuth: () => kvDel("auth"),
    getDeviceKey: () => kvGet("device_key"),
    setDeviceKey: (handle) => kvSet("device_key", {
      dek: handle.dek, // Non-extractable CryptoKey
      key_epoch: Number(handle.key_epoch || 1),
      user_id: Number(handle.user_id),
      saved_at: new Date().toISOString(),
    }),
    clearDeviceKey: () => kvDel("device_key"),
    getEncryptedSnapshot: () => kvGet("encrypted_snapshot"),
    setEncryptedSnapshot: (v) => kvSet("encrypted_snapshot", v),
    clearEncryptedSnapshot: () => kvDel("encrypted_snapshot"),
    getPreMergeBackup: () => kvGet("pre_merge_backup"),
    setPreMergeBackup: (v) => kvSet("pre_merge_backup", v),
    clearPreMergeBackup: () => kvDel("pre_merge_backup"),
    // Row id -> fingerprint from the last revision agreed with the server (ids + hashes only).
    getSyncBase: () => kvGet("sync_base"),
    setSyncBase: (v) => kvSet("sync_base", v),
    clearSyncBase: () => kvDel("sync_base"),
    getOfflineBackups: async () => (await kvGet("offline_backups")) || [],
    setOfflineBackups: (arr) => kvSet("offline_backups", Array.isArray(arr) ? arr : []),
    clearOfflineBackups: () => kvDel("offline_backups"),
    getSyncQueue: async () => (await kvGet("sync_queue")) || [],
    setSyncQueue: (arr) => kvSet("sync_queue", Array.isArray(arr) ? arr : []),
    clearSyncQueue: () => kvDel("sync_queue"),
    getVaultKey: () => kvGet("vault_key"),
    setVaultKey: (cryptoKey, kdfSalt, secretKind) => kvSet("vault_key", {
      key: cryptoKey, // Non-extractable CryptoKey
      kdf_salt: String(kdfSalt || ""),
      secret_kind: String(secretKind || "passphrase"),
      saved_at: new Date().toISOString(),
    }),
    clearVaultKey: () => kvDel("vault_key"),
    getMailKeys: async () => (await kvGet("mail_keys")) || {},
    setMailKey: async (saltB64, cryptoKey, iters) => {
      if (!saltB64 || !cryptoKey) return false;
      const cur = (await kvGet("mail_keys")) || {};
      cur[String(saltB64)] = { key: cryptoKey, iters: Number(iters || 310000), saved_at: new Date().toISOString() };
      return kvSet("mail_keys", cur);
    },
    clearMailKeys: () => kvDel("mail_keys"),
    getMailCache: async () => (await kvGet("mail_cache")) || null,
    setMailCache: (obj) => kvSet("mail_cache", obj || null),
    clearMailCache: () => kvDel("mail_cache"),
    wipeAll: () => kvClear(),
    requestPersistentStorage,
    getStorageEstimate,
  };
})(typeof window !== "undefined" ? window : globalThis);
