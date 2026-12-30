/* LifeLedger sync merge helpers (shared by desktop and phone).
 *
 * Why: the snapshot merge used to be a plain union, so a row deleted on one device
 * was "new on the other side" and came straight back. These helpers add a three-way
 * view: each device remembers a tiny "base" from the last revision it agreed on with
 * the server. A row missing on one side that still looks like the base was deleted
 * there; a row that changed since is kept (an edit beats a delete).
 *
 * The phone and the desktop store the same row with slightly different columns (the
 * desktop adds defaults, the phone keeps a few extra helper fields), so a whole-row
 * hash would call an untouched row "edited". The base therefore keeps one tiny token
 * per FIELD, and a row only counts as changed when a field that BOTH versions have
 * differs.
 *
 * The base holds only ids and short tokens, never row data.
 */
(function (root) {
  "use strict";

  // created_at never changes on an edit, and the two apps default it differently, so it is ignored too.
  var SKIP_FIELDS = { updated_at: 1, last_synced_at: 1, created_at: 1, is_demo: 1, id: 1 };
  // Tables keyed by something other than a stable numeric id, or that must never drop rows.
  var NO_DELETE_TABLES = { settings: 1 };
  var ABSENT = "---";   // the row has no such column
  var EMPTY = "~~~";    // the column is blank / zero / false

  // Blank, zero, false, "[]" and "{}" all count as "not set": the phone and desktop fill missing
  // columns with different defaults, and that must not look like an edit.
  function norm(v) {
    if (v === null || v === undefined || v === "" || v === false || v === 0) return null;
    if (v === true) return 1;
    if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null;
    if (typeof v === "string") {
      var t = v.trim();
      if (t === "" || t === "0" || t === "false" || t === "[]" || t === "{}" || t === "null") return null;
      if (t === "true") return 1;
      // "1" vs 1, "5.0" vs 5: a SQLite round trip must not look like an edit.
      if (/^-?\d+(\.\d+)?$/.test(t) && t.length < 16) {
        var n = Math.round(parseFloat(t) * 1e6) / 1e6;
        return n === 0 ? null : n;
      }
      return t;
    }
    if (Array.isArray(v)) return v.length ? v.map(norm) : null;
    if (typeof v === "object") {
      var o = {}, any = false;
      Object.keys(v).sort().forEach(function (k) { var x = norm(v[k]); if (x !== null) { o[k] = x; any = true; } });
      return any ? o : null;
    }
    return String(v);
  }

  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h;
  }

  // Stable fingerprint of a whole row (used by tests and as a quick equality check).
  function canonHash(row) {
    if (!row || typeof row !== "object") return fnv1a(String(row)).toString(36);
    var o = {};
    Object.keys(row).sort().forEach(function (k) {
      if (SKIP_FIELDS[k]) return;
      var n = norm(row[k]);
      if (n !== null) o[k] = n;
    });
    return fnv1a(JSON.stringify(o)).toString(36);
  }

  // 3-character token for one field value.
  function tok(v) {
    var n = norm(v);
    if (n === null) return EMPTY;
    var h = fnv1a(typeof n === "string" ? n : JSON.stringify(n)) % 46656; // 36^3
    var s = h.toString(36);
    return ("000" + s).slice(-3);
  }

  function idKey(row) {
    return row && row.id !== null && row.id !== undefined && row.id !== "" ? String(row.id) : null;
  }

  // Snapshot -> { v:2, user_id, rev, tables: { table: { f:[field names], r:{ id: "tokens" } } } }
  function buildBase(snapshot, rev, userId) {
    var out = { v: 2, user_id: userId == null ? null : String(userId), rev: Number(rev || 0), tables: {} };
    var tables = (snapshot && snapshot.tables) || {};
    Object.keys(tables).forEach(function (tn) {
      if (NO_DELETE_TABLES[tn] || !Array.isArray(tables[tn])) return;
      var rows = tables[tn], fieldSet = {};
      rows.forEach(function (r) {
        if (!r || typeof r !== "object") return;
        Object.keys(r).forEach(function (k) { if (!SKIP_FIELDS[k]) fieldSet[k] = 1; });
      });
      var fields = Object.keys(fieldSet).sort();
      var m = {};
      rows.forEach(function (r) {
        var k = idKey(r);
        if (k === null) return;
        var s = "";
        for (var i = 0; i < fields.length; i++) {
          s += Object.prototype.hasOwnProperty.call(r, fields[i]) ? tok(r[fields[i]]) : ABSENT;
        }
        m[k] = s;
      });
      out.tables[tn] = { f: fields, r: m };
    });
    return out;
  }

  // A base only counts when it belongs to this account. Anything else falls back to the union merge.
  function baseUsable(base, userId) {
    return !!(base && base.v === 2 && base.tables && typeof base.tables === "object" &&
      (userId == null || base.user_id == null || String(base.user_id) === String(userId)));
  }

  // Did this row change since the base? Only fields that both versions have are compared.
  function rowChanged(entry, row, bs) {
    var f = entry.f;
    for (var i = 0; i < f.length; i++) {
      var b = bs.substr(i * 3, 3);
      if (b === ABSENT || b === "") continue;
      if (!Object.prototype.hasOwnProperty.call(row, f[i])) continue;
      if (tok(row[f[i]]) !== b) return true;
    }
    return false;
  }

  // A row that exists on only ONE side. Returns:
  //   "keep_new"    : not in the base, so it is new there (kept, as before)
  //   "drop"        : unchanged since the base, so the other side deleted it
  //   "keep_edited" : changed since the base, so an edit beats a delete (kept)
  function classifyOneSided(table, row, base) {
    if (!base || NO_DELETE_TABLES[table]) return "keep_new";
    var k = idKey(row);
    if (k === null) return "keep_new";
    var entry = base.tables && base.tables[table];
    if (!entry || !entry.r || !Object.prototype.hasOwnProperty.call(entry.r, k)) return "keep_new";
    return rowChanged(entry, row, entry.r[k]) ? "keep_edited" : "drop";
  }

  // Safety: never let a bogus base wipe a table. If a merge would drop more than half of a
  // table that has a real number of rows, treat it as untrusted and keep everything.
  function dropLooksSafe(dropCount, tableSize) {
    if (dropCount <= 3) return true;
    return dropCount <= Math.max(3, Math.floor(tableSize * 0.5));
  }

  // Push safety: is every record the server copy has and this device lacks one this device deleted on purpose?
  // Used to let a delete through the "blank / much smaller snapshot" guards (deleting the only round on a small
  // account looks exactly like a wipe). `tables` = the user-data tables to look at. Demo rows are ignored.
  //   With a usable base: ok only when every missing row is an unedited row from the base (a real delete).
  //   Without one: ok only when opts.countFallback is set and at most 3 rows are missing (never for a blank device).
  function explainedDeletes(localSnap, remoteSnap, base, tables, opts) {
    var lt = (localSnap && localSnap.tables) || {};
    var rt = (remoteSnap && remoteSnap.tables) || {};
    var names = tables || Object.keys(rt);
    var missing = 0, dropped = 0, unexplained = 0;
    names.forEach(function (tn) {
      if (NO_DELETE_TABLES[tn]) return;
      var rArr = Array.isArray(rt[tn]) ? rt[tn] : [];
      var lArr = Array.isArray(lt[tn]) ? lt[tn] : [];
      var have = {}, tblDrops = 0;
      lArr.forEach(function (r) { var k = idKey(r); if (k !== null) have[k] = 1; });
      rArr.forEach(function (r) {
        if (!r || Number(r.is_demo || 0) === 1) return;
        var k = idKey(r);
        if (k === null || have[k] === 1) return;
        missing++;
        if (base && classifyOneSided(tn, r, base) === "drop") { dropped++; tblDrops++; } else unexplained++;
      });
      // A bogus base must not be able to explain away most of a table.
      if (tblDrops && !dropLooksSafe(tblDrops, Math.max(lArr.length, rArr.length))) { unexplained += tblDrops; dropped -= tblDrops; }
    });
    var ok;
    if (missing === 0) ok = true;
    else if (base) ok = unexplained === 0;
    else ok = !!(opts && opts.countFallback) && missing <= 3;
    return { ok: ok, missing: missing, dropped: dropped, unexplained: unexplained, usedBase: !!base };
  }

  // ---- sync scheduling helpers (pure; shared by the phone and tested in Node) ----

  // What should a pull do with the server copy?
  //   "uptodate" nothing to do        "push"  our unsynced edits sit on the server's current revision: just push them
  //   "merge"    keep local edits and fold in the server's changes (never a replace while there are unsynced edits)
  //   "replace"  take the server copy (clean device, explicit Force Pull, or nothing loaded yet)
  function pullAction(o) {
    o = o || {};
    if (o.force || !o.hasSnapshot) return "replace";
    var same = Number(o.remoteRev) === Number(o.localRev);
    if (o.dirty) return same ? "push" : "merge";
    return same ? "uptodate" : "replace";
  }

  // Runs tasks one at a time. run(fn, key): while a task with the same key is still WAITING (not started), the
  // later caller just shares its promise, so ten quick edits queue one push, not ten. A task that throws still
  // releases the lock.
  function createSerialLock() {
    var tail = Promise.resolve();
    var queued = {};
    function run(fn, key) {
      if (key && queued[key]) return queued[key];
      var p = tail.then(function () {
        if (key && queued[key] === p) delete queued[key];
        return fn();
      });
      if (key) queued[key] = p;
      tail = p.then(function () {}, function () {});
      return p;
    }
    return { run: run };
  }

  // Backoff for the n-th retry (0-based): 2s, 4s, 8s ... capped at 5 min, +/-20% jitter so devices don't retry in step.
  function retryDelay(attempt, rand) {
    var r = typeof rand === "function" ? rand() : Math.random();
    var base = Math.min(300000, 2000 * Math.pow(2, Math.max(0, Math.floor(Number(attempt) || 0))));
    return Math.round(base * (0.8 + 0.4 * r));
  }

  // auth = signed out/revoked | quota | conflict (409) | blocked (403) | transient (retry later) | fatal (other 4xx)
  function classifyError(err) {
    var st = Number(err && err.status);
    if (st === 401) return "auth";
    if (st === 413) return "quota";
    if (st === 409) return "conflict";
    if (st === 403) return "blocked";
    if (!st || (err && err.transient) || st >= 500 || st === 429 || st === 408) return "transient";
    return "fatal";
  }

  root.LL_SYNCMERGE = {
    pullAction: pullAction,
    createSerialLock: createSerialLock,
    retryDelay: retryDelay,
    classifyError: classifyError,
    canonHash: canonHash,
    buildBase: buildBase,
    baseUsable: baseUsable,
    classifyOneSided: classifyOneSided,
    explainedDeletes: explainedDeletes,
    dropLooksSafe: dropLooksSafe,
    NO_DELETE_TABLES: NO_DELETE_TABLES,
  };
})(typeof window !== "undefined" ? window : globalThis);
