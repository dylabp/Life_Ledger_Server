/* LifeLedger Opt-In Server Community & Player Compare Helper (Desktop + Mobile shared)
 *
 * Strictly zero-knowledge safe:
 *   - Only builds lightweight summaries for categories the user explicitly opts into
 *     (`share_disc_golf`, `share_running`, `share_wellness`).
 *   - Financial, vault, notes, mail, medication, mood, weight & cycle data are NEVER read.
 *   - Manages local player -> server member account links (`ll_linked_members_v1`).
 */
(function (global) {
  "use strict";

  const LINKS_KEY = "ll_linked_members_v1";

  function _norm(s) {
    return String(s || "").trim().toLowerCase();
  }

  function canonicalName(s) {
    let out = String(s || "");
    try { out = out.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (_) {}
    out = out
      .replace(/\(\s*cali(?:fornia)?\s*\)/gi, " ")
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    return out;
  }

  function _levenshtein(a, b) {
    if (a === b) return 0;
    const al = a.length, bl = b.length;
    if (!al) return bl;
    if (!bl) return al;
    const dp = new Array(bl + 1);
    for (let j = 0; j <= bl; j++) dp[j] = j;
    for (let i = 1; i <= al; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= bl; j++) {
        const tmp = dp[j];
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
        prev = tmp;
      }
    }
    return dp[bl];
  }

  function nameSimilarity(a, b) {
    const ca = canonicalName(a);
    const cb = canonicalName(b);
    if (!ca || !cb) return 0;
    if (ca === cb) return 1;
    const maxLen = Math.max(ca.length, cb.length);
    const dist = _levenshtein(ca, cb);
    let score = 1 - dist / maxLen;
    // Slight boost when first-name token matches (e.g. "Tristan" vs "Tristan M")
    const ta = ca.split(" ")[0], tb = cb.split(" ")[0];
    if (ta && tb && ta === tb && ta.length >= 3) score = Math.max(score, 0.84);
    return Math.max(0, Math.min(1, score));
  }

  function splitTeamNames(playerName) {
    const raw = String(playerName || "").trim();
    if (!raw) return [];
    const cleaned = raw.replace(/\(\s*cali(?:fornia)?\s*\)|\bcali(?:fornia)?\b/gi, "").trim();
    const parts = cleaned.split(/\s*\+\s*|\s+&\s+|\s+\/\s+/).map((x) => x.trim()).filter((x) => x.length >= 2);
    return parts.length >= 2 ? parts : [raw];
  }

  function findFuzzyMatches(targetName, candidateNames, threshold = 0.72) {
    const cTarget = canonicalName(targetName);
    if (!cTarget) return [];
    const seen = new Set();
    const out = [];
    (candidateNames || []).forEach((cand) => {
      const raw = String(cand || "").trim();
      if (!raw || seen.has(raw)) return;
      seen.add(raw);
      const cCand = canonicalName(raw);
      if (!cCand) return;
      const sim = nameSimilarity(cTarget, cCand);
      const tokMatch = cTarget.split(" ")[0] && cCand.split(" ")[0] === cTarget.split(" ")[0] && cTarget.split(" ")[0].length >= 3;
      const containsMatch = cTarget.length >= 4 && (cCand.includes(cTarget) || cTarget.includes(cCand));
      if (cCand === cTarget || sim >= threshold || tokMatch || containsMatch) {
        out.push({ name: raw, canonical: cCand, score: cCand === cTarget ? 1 : Math.max(sim, tokMatch ? 0.84 : 0.75) });
      }
    });
    out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return out;
  }

  // ── Name matching (one engine for auto-share, auto-link, "is this me?" and incoming tags) ─────────────────────────
  // Tiers (lower = surer): 1 same name (spaces/punctuation ignored: "hunter merchant" = "huntermerchant"),
  // 2 minor typo ("huntr merchant"), 3 first name + initial or a clear partial ("Hunter M", "hunter merch"),
  // 4 first name / username start only ("hunter"). Tiers 3-4 only auto-link when exactly one person fits.
  function _compactName(s) { return canonicalName(s).replace(/\s+/g, ""); }
  function _typoTol(len) { return len < 5 ? 0 : (len <= 9 ? 1 : 2); }

  function nameTier(name, targets) {
    const ck = canonicalName(name);
    if (!ck) return 0;
    const cc = ck.replace(/\s+/g, "");
    const toks = ck.split(" ");
    let best = 0;
    const set = (t) => { if (!best || t < best) best = t; };
    (targets || []).forEach((tg) => {
      const tk = canonicalName(tg);
      if (!tk) return;
      const tc = tk.replace(/\s+/g, "");
      const ttoks = tk.split(" ");
      if (tk === ck || tc === cc) { set(1); return; }
      if (cc.length >= 5 && tc.length >= 5 && cc[0] === tc[0] && _levenshtein(cc, tc) <= _typoTol(Math.min(cc.length, tc.length))) { set(2); return; }
      const last = toks[toks.length - 1];
      if (toks.length >= 2 && last.length === 1) {
        const first = toks.slice(0, -1).join("");
        const firstOk = ttoks.length >= 2
          ? (toks[0] === ttoks[0] || (toks[0].length >= 5 && ttoks[0].length >= 5 && toks[0][0] === ttoks[0][0] && _levenshtein(toks[0], ttoks[0]) <= 1)) && ttoks[ttoks.length - 1][0] === last
          : false;
        if (firstOk || (tc.length > first.length && tc.startsWith(first + last))) { set(3); return; }
      }
      if (toks.length >= 2 && cc.length >= 5 && tc.length >= 5 && (tc.startsWith(cc) || cc.startsWith(tc))) { set(3); return; }
      if (toks.length === 1) {
        if (cc.length >= 3 && ttoks[0] === cc) { set(4); return; }
        if (cc.length >= 4 && tc.startsWith(cc)) { set(4); return; }
        if (cc.length >= 5 && ttoks[0].length >= 5 && cc[0] === ttoks[0][0] && _levenshtein(cc, ttoks[0]) <= 1) { set(4); return; }
      }
    });
    return best;
  }

  function _memberNames(m) {
    const out = [];
    if (!m) return out;
    if (m.display_name) out.push(m.display_name);
    if (m.username) out.push(m.username);
    return out;
  }

  /** Who am I? o = {username, display_name, userId, extra:[names]} -> context for isMe() / findMyScoreIndex(). */
  function meContext(o) {
    o = o || {};
    const names = [o.username, o.display_name].concat(Array.isArray(o.extra) ? o.extra : []).map((x) => String(x || "").trim()).filter(Boolean);
    return { names, userId: Number(o.userId || 0) };
  }

  /** True when a typed player name is the account owner ("You", my username/display name, close spellings, a name linked to my account). */
  function isMe(name, me) {
    const ck = canonicalName(name);
    if (!ck) return false;
    if (ck === "you" || ck === "me" || ck === "myself") return true;
    if (!me) return false;
    if (me.userId) {
      const lk = getLinkedMember(name, { fuzzy: false });
      if (lk && Number(lk.user_id) === me.userId) return true;
    }
    return nameTier(name, me.names) > 0;
  }

  /**
   * Who a feed round was played WITH, from the viewer's point of view. item = a feed item (players, self_player, author),
   * viewerMe = meContext() of the person looking. Returns [{ name, is_viewer }]: the round's author is never listed (their
   * own row is "You"/their name on their own scorecard), duplicates and blanks are dropped, and the viewer, when they were
   * in the round, comes first so the UI can badge them as "You". Empty list = played alone, show no "w/".
   */
  function feedCompanions(item, viewerMe) {
    const it = item || {};
    const raw = Array.isArray(it.players) ? it.players : [];
    const a = it.author || {};
    const viewerId = Number((viewerMe && viewerMe.userId) || 0);
    const authorIsViewer = Boolean(a.is_self) || (viewerId > 0 && Number(a.user_id) === viewerId);
    const selfKey = canonicalName(it.self_player);
    const authorCtx = meContext({ username: a.username, display_name: a.display_name, userId: a.user_id });
    const seen = new Set();
    const out = [];
    raw.forEach((n) => {
      const name = String(n || "").trim();
      const ck = canonicalName(name);
      if (!ck || seen.has(ck)) return;
      seen.add(ck);
      // The author's own row: the published self name, else (older payloads) "You"/"Me" or a name that fits the author.
      if (selfKey ? ck === selfKey : isMe(name, authorCtx)) return;
      let isViewer = false;
      if (!authorIsViewer && viewerMe && ck !== "you" && ck !== "me" && ck !== "myself") {
        if (viewerId) {
          const lk = getLinkedMember(name, { fuzzy: false });
          if (lk && Number(lk.user_id) === viewerId) isViewer = true;
        }
        if (!isViewer && nameTier(name, viewerMe.names) > 0) isViewer = true;
      }
      out.push({ name, is_viewer: isViewer });
    });
    // Viewer first, everyone else in scorecard order.
    return out.filter((x) => x.is_viewer).concat(out.filter((x) => !x.is_viewer));
  }

  /** Index of MY row in a tag's score list: the flagged recipient, else the recipient name, else any row that is me. -1 when none. */
  function findMyScoreIndex(scores, me, hintName) {
    const list = Array.isArray(scores) ? scores : [];
    let i = list.findIndex((x) => x && x.is_recipient);
    if (i >= 0) return i;
    const hint = canonicalName(hintName);
    if (hint) {
      i = list.findIndex((x) => x && !x.is_me && canonicalName(x.player_name) === hint);
      if (i >= 0) return i;
    }
    const cands = list.map((x, idx) => ({ x, idx })).filter((o) => o.x && !o.x.is_me && isMe(o.x.player_name, me));
    if (!cands.length) return -1;
    cands.sort((a, b) => nameTier(a.x.player_name, (me && me.names) || []) - nameTier(b.x.player_name, (me && me.names) || []));
    return cands[0].idx;
  }

  /**
   * Match one typed name to a real Social member.
   * Returns {member, how, tier} | {ambiguous:[members]} | null.  ctx: {myUserId, me, claimed:Set(user_id), maxTier}
   */
  function matchMember(name, members, ctx) {
    ctx = ctx || {};
    if (!canonicalName(name)) return null;
    if (ctx.me && isMe(name, ctx.me)) return null;
    const my = Number(ctx.myUserId || 0);
    const pool = (members || []).filter((m) => m && Number(m.user_id) > 0 && !m.is_dummy && Number(m.user_id) !== my);
    if (!pool.length) return null;
    const lk = getLinkedMember(name, { fuzzy: false });
    if (lk) {
      const hit = pool.find((m) => Number(m.user_id) === Number(lk.user_id));
      if (hit) return { member: hit, how: "link", tier: 0 };
    }
    const claimed = ctx.claimed instanceof Set ? ctx.claimed : new Set();
    const maxTier = ctx.maxTier || 4;
    const scored = pool.map((m) => ({ m, t: nameTier(name, _memberNames(m)) })).filter((x) => x.t > 0 && x.t <= maxTier);
    if (!scored.length) return null;
    const best = Math.min.apply(null, scored.map((x) => x.t));
    const hits = scored.filter((x) => x.t === best).map((x) => x.m);
    const free = best >= 3 ? hits.filter((m) => !claimed.has(Number(m.user_id))) : hits;
    if (!free.length) return null;
    if (hits.length === 1) return { member: free[0], how: best === 1 ? "same name" : best === 2 ? "close spelling" : best === 3 ? "partial name" : "first name", tier: best };
    return free.length >= 2 ? { ambiguous: free } : null;
  }

  /** Match many names from one round card together, so one person is never claimed twice by a loose guess. -> Map(name -> result) */
  function matchPlayers(names, members, ctx) {
    ctx = ctx || {};
    const claimed = new Set();
    const out = new Map();
    const uniq = Array.from(new Set((names || []).map((n) => String(n || "").trim()).filter(Boolean)));
    const run = (maxTier) => {
      uniq.forEach((nm) => {
        if (out.has(nm)) return;
        const r = matchMember(nm, members, { ...ctx, claimed, maxTier });
        if (!r) return;
        if (r.member) claimed.add(Number(r.member.user_id));
        out.set(nm, r);
      });
    };
    run(2);
    run(4);
    return out;
  }

  function _round1(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round(v * 10) / 10 : 0;
  }

  function _round2(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
  }

  function fmtDiff(d) {
    if (d === null || d === undefined || d === "") return "—";
    const n = Number(d);
    if (!Number.isFinite(n)) return "—";
    if (Math.abs(n) < 0.05) return "E";
    const r = Math.round(n * 10) / 10;
    if (Math.abs(r) < 0.05) return "E";
    return r > 0 ? `+${r}` : `${r}`;
  }

  function fmtPace(secPerMi) {
    const s = Number(secPerMi);
    if (!Number.isFinite(s) || s <= 0) return "—";
    const mins = Math.floor(s / 60);
    const secs = Math.round(s % 60);
    return `${mins}:${String(secs === 60 ? 0 : secs).padStart(2, "0")}/mi`;
  }

  function _loadLinks() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(LINKS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function _saveLinks(map) {
    try {
      if (global.localStorage) {
        const next = JSON.stringify(map);
        const prev = global.localStorage.getItem(LINKS_KEY);
        global.localStorage.setItem(LINKS_KEY, next);
        // Linked players are published as a hint on each shared round, so tell the app to republish after a REAL change.
        if (prev !== next && typeof global.dispatchEvent === "function" && typeof global.CustomEvent === "function") global.dispatchEvent(new global.CustomEvent("ll-social-links-changed"));
      }
    } catch (_) {}
  }

  function getLinks() {
    return _loadLinks();
  }

  function getLinkedMember(playerName, opts) {
    const ck = canonicalName(playerName);
    if (!ck) return null;
    const map = _loadLinks();
    // 1. Direct exact / canonical key match
    const nk = _norm(playerName);
    if (map[nk]) return map[nk];
    if (map[ck]) return map[ck];
    const entries = Object.values(map).filter((x) => x && x.user_id);
    // 2. Match stored canonical player_name or any explicit alias
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (canonicalName(e.player_name) === ck) return e;
      if (Array.isArray(e.aliases) && e.aliases.some((al) => canonicalName(al) === ck)) return e;
    }
    // 3. Conservative fuzzy match (only if unambiguous and strong)
    if (ck.length >= 4 && (!opts || opts.fuzzy !== false)) {
      let best = null, bestScore = 0, tied = false;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const namesToCheck = [e.player_name, e.display_name, e.username, ...(Array.isArray(e.aliases) ? e.aliases : [])].filter(Boolean);
        let maxSim = 0;
        for (let j = 0; j < namesToCheck.length; j++) {
          const s = nameSimilarity(ck, namesToCheck[j]);
          if (s > maxSim) maxSim = s;
        }
        if (maxSim >= 0.82) {
          if (maxSim > bestScore + 0.01) { best = e; bestScore = maxSim; tied = false; }
          else if (Math.abs(maxSim - bestScore) <= 0.01 && best && Number(best.user_id) !== Number(e.user_id)) { tied = true; }
        }
      }
      if (best && !tied) return best;
    }
    return null;
  }

  function getLinkedMembersInEntry(playerName) {
    const raw = String(playerName || "").trim();
    if (!raw) return [];
    const direct = getLinkedMember(raw);
    const parts = splitTeamNames(raw);
    if (parts.length <= 1) return direct ? [{ matched_name: raw, member: direct }] : [];
    const out = [];
    const seenUid = new Set();
    parts.forEach((pt) => {
      const m = getLinkedMember(pt);
      if (m && !seenUid.has(Number(m.user_id))) {
        seenUid.add(Number(m.user_id));
        out.push({ matched_name: pt, member: m });
      }
    });
    return out;
  }

  function linkPlayer(playerName, member, extraAliases) {
    const cleanName = String(playerName || "").trim();
    const ck = canonicalName(cleanName);
    if (!ck || !member || !member.user_id) return;
    const uid = Number(member.user_id);
    const map = _loadLinks();
    const nk = _norm(cleanName);
    // Remove this name from any OTHER user's entry/aliases so a name only points to one account
    Object.keys(map).forEach((k) => {
      const e = map[k];
      if (!e) return;
      if (Number(e.user_id) === uid) return;
      if (Array.isArray(e.aliases)) {
        e.aliases = e.aliases.filter((al) => canonicalName(al) !== ck);
      }
      if (canonicalName(e.player_name) === ck || k === ck || (nk && k === nk)) {
        const rem = Array.isArray(e.aliases) ? e.aliases.filter(Boolean) : [];
        delete map[k];
        if (rem.length) {
          const nextPrimary = rem[0];
          const npk = canonicalName(nextPrimary);
          if (npk) map[npk] = { ...e, player_name: nextPrimary, aliases: rem };
        }
      }
    });
    const existing = Object.values(map).find((x) => x && Number(x.user_id) === uid) || null;
    const aliasSet = new Set(Array.isArray(existing && existing.aliases) ? existing.aliases.map((x) => String(x || "").trim()).filter(Boolean) : []);
    aliasSet.add(cleanName);
    if (Array.isArray(extraAliases)) {
      extraAliases.forEach((al) => {
        const t = String(al || "").trim();
        if (t) aliasSet.add(t);
      });
    }
    const primaryName = (existing && existing.player_name) ? String(existing.player_name).trim() : cleanName;
    const pk = canonicalName(primaryName) || ck;
    Object.keys(map).forEach((k) => {
      if (map[k] && Number(map[k].user_id) === uid && k !== pk) delete map[k];
    });
    map[pk] = {
      user_id: uid,
      username: String(member.username || ""),
      display_name: String(member.display_name || member.username || ""),
      avatar_emoji: String(member.avatar_emoji || (member.is_dummy ? "👻" : "👤")),
      is_dummy: Boolean(member.is_dummy || uid < 0),
      dummy_id: member.dummy_id != null ? Number(member.dummy_id) : (uid < 0 ? -uid : null),
      player_name: primaryName,
      aliases: Array.from(aliasSet),
    };
    if (nk && nk !== pk && map[nk] && Number(map[nk].user_id) === uid) delete map[nk];
    _saveLinks(map);
  }

  function linkPlayersBulk(playerNames, member) {
    if (!member || !member.user_id || !Array.isArray(playerNames)) return 0;
    const clean = Array.from(new Set(playerNames.map((n) => String(n || "").trim()).filter(Boolean)));
    if (!clean.length) return 0;
    const map = _loadLinks();
    // Merge into existing link for this user if one exists, else create primary from first name
    const primaryName = clean[0];
    const pk = canonicalName(primaryName);
    const aliasSet = new Set(clean);
    Object.keys(map).forEach((k) => {
      const e = map[k];
      if (e && Number(e.user_id) === Number(member.user_id)) {
        if (e.player_name) aliasSet.add(e.player_name);
        if (Array.isArray(e.aliases)) e.aliases.forEach((a) => aliasSet.add(a));
        delete map[k];
      }
    });
    // Remove conflicting entries on any selected canonical key
    clean.forEach((nm) => {
      const c = canonicalName(nm);
      if (c && map[c]) delete map[c];
      const n = _norm(nm);
      if (n && map[n]) delete map[n];
    });
    map[pk] = {
      user_id: Number(member.user_id),
      username: String(member.username || ""),
      display_name: String(member.display_name || member.username || ""),
      avatar_emoji: String(member.avatar_emoji || (member.is_dummy ? "👻" : "👤")),
      is_dummy: Boolean(member.is_dummy || Number(member.user_id) < 0),
      dummy_id: member.dummy_id != null ? Number(member.dummy_id) : (Number(member.user_id) < 0 ? -Number(member.user_id) : null),
      player_name: primaryName,
      aliases: Array.from(aliasSet),
    };
    _saveLinks(map);
    return clean.length;
  }

  function unlinkPlayer(playerName) {
    const ck = canonicalName(playerName);
    const nk = _norm(playerName);
    if (!ck && !nk) return;
    const map = _loadLinks();
    const toReadd = [];
    Object.keys(map).forEach((k) => {
      const e = map[k];
      if (!e) return;
      const remAliases = Array.isArray(e.aliases)
        ? e.aliases.filter((al) => canonicalName(al) !== ck && _norm(al) !== nk)
        : [];
      const matchesKey = (k === nk || k === ck);
      const matchesPrimary = canonicalName(e.player_name) === ck || _norm(e.player_name) === nk;
      if (matchesKey || matchesPrimary) {
        delete map[k];
        if (remAliases.length) {
          const nextPrimary = remAliases[0];
          const npk = canonicalName(nextPrimary);
          if (npk) toReadd.push([npk, { ...e, player_name: nextPrimary, aliases: remAliases }]);
        }
        return;
      }
      if (Array.isArray(e.aliases) && remAliases.length !== e.aliases.length) {
        e.aliases = remAliases;
      }
    });
    toReadd.forEach(([npk, entry]) => {
      map[npk] = entry;
    });
    _saveLinks(map);
  }

  function unlinkAllForUser(userId) {
    const uid = Number(userId);
    const map = _loadLinks();
    let removed = 0;
    Object.keys(map).forEach((k) => {
      const e = map[k];
      if (e && Number(e.user_id) === uid) {
        const cnt = Math.max(1, Array.isArray(e.aliases) ? e.aliases.length : 1);
        removed += cnt;
        delete map[k];
      }
    });
    _saveLinks(map);
    return removed;
  }

  function clearAllLinks() {
    const map = _loadLinks();
    const removed = Object.keys(map).length;
    _saveLinks({});
    return removed;
  }

  function getLinkedPlayersForUser(userId) {
    const uid = Number(userId);
    const map = _loadLinks();
    const out = new Set();
    Object.values(map).forEach((x) => {
      if (x && Number(x.user_id) === uid) {
        if (x.player_name) out.add(x.player_name);
        if (Array.isArray(x.aliases)) x.aliases.forEach((a) => out.add(a));
      }
    });
    return Array.from(out);
  }

  function buildDiscGolfBagSummary(discsRaw, opts) {
    const o = opts || {};
    const list = Array.isArray(discsRaw) ? discsRaw : [];
    const cats = {};
    const stabs = {};
    const discsOut = [];
    let inBagCnt = 0;
    let extrasCnt = 0;
    list.forEach((d) => {
      if (!d) return;
      const st = String(d.status || "in_bag").toLowerCase();
      if (st === "lost" || st === "sold" || st === "retired") return;
      const catRaw = String(d.category_override || d.category || d.disc_type || "disc").toLowerCase();
      if (catRaw === "mini_marker" || catRaw === "bag_gear" || d.is_gear) return;
      if (st === "backup") {
        extrasCnt += 1;
        if (!o.share_dg_extras) return;
      } else {
        inBagCnt += 1;
      }
      const catLbl = catRaw.replace(/_/g, " ");
      cats[catLbl] = (cats[catLbl] || 0) + 1;
      const stabLbl = String(d.stability || "").trim() || (
        (d.turn != null && d.turn !== "") || (d.fade != null && d.fade !== "")
          ? ((Number(d.turn || 0) + Number(d.fade || 0)) >= 2 ? "Overstable" : ((Number(d.turn || 0) + Number(d.fade || 0)) <= -1 ? "Understable" : "Neutral"))
          : "Unlisted"
      );
      stabs[stabLbl] = (stabs[stabLbl] || 0) + 1;
      // Strictly strip photo_data, price, and private notes
      discsOut.push({
        name: String(d.name || d.mold || "Disc").slice(0, 48),
        brand: String(d.brand || "").slice(0, 32),
        plastic: String(d.plastic || "").slice(0, 32),
        category: catLbl.slice(0, 24),
        speed: d.speed != null && d.speed !== "" ? Number(d.speed) : null,
        glide: d.glide != null && d.glide !== "" ? Number(d.glide) : null,
        turn: d.turn != null && d.turn !== "" ? Number(d.turn) : null,
        fade: d.fade != null && d.fade !== "" ? Number(d.fade) : null,
        stability_num: d.stability_num != null && d.stability_num !== "" ? Number(d.stability_num) : null,
        stability: stabLbl.slice(0, 20),
        weight_g: d.weight_g != null && d.weight_g !== "" ? Number(d.weight_g) : null,
        color_hex: String(d.color_hex || "#3b82f6").slice(0, 16),
        status: st === "backup" ? "backup" : "in_bag",
        aces: Number(d.aces || 0),
      });
    });
    discsOut.sort((a, b) => (Number(b.speed || 0) - Number(a.speed || 0)) || String(a.name).localeCompare(String(b.name)));
    return {
      in_bag_count: inBagCnt,
      extras_count: o.share_dg_extras ? extrasCnt : 0,
      categories: cats,
      stabilities: stabs,
      discs: discsOut.slice(0, 150),
    };
  }

  function buildDiscGolfSummary(roundsRaw, scoresRaw, opts, coursesRaw) {
    const o = opts || {};
    const rounds = Array.isArray(roundsRaw) ? roundsRaw : [];
    const scores = Array.isArray(scoresRaw) ? scoresRaw : [];
    const scoresByRound = new Map();
    scores.forEach((sc) => {
      if (!sc) return;
      const rid = String(sc.round_id || "");
      if (!scoresByRound.has(rid)) scoresByRound.set(rid, []);
      scoresByRound.get(rid).push(sc);
    });

    const normalized = [];
    const courseMap = new Map();
    const recentAces = [];
    let holesPlayed = 0;
    let aces = 0;
    let birdies = 0;

    const _isScoreTeam = (sc) => {
      if (!sc) return false;
      if (Number(sc.is_team || 0) === 1 || sc.is_team === true) return true;
      const nm = String(sc.player_name || "");
      if (/[+&/]/.test(nm) && splitTeamNames(nm).length >= 2) return true;
      if (Array.isArray(sc.team_members) && sc.team_members.length >= 2) return true;
      return false;
    };
    const _isRoundScramble = (rd, scList) => {
      if (!rd) return false;
      if (Number(rd.is_scramble || 0) === 1 || rd.is_scramble === true) return true;
      const fmt = String(rd.round_format || "singles").toLowerCase();
      if (fmt && fmt !== "singles") return true;
      return (scList || []).some(_isScoreTeam);
    };
    const _findMySolo = (scList) => {
      const list = Array.isArray(scList) ? scList : [];
      return list.find((s) => s && (s.is_me === 1 || s.is_me === true) && !_isScoreTeam(s))
        || list.find((s) => s && (_norm(s.player_name) === "you" || _norm(s.player_name) === "me") && !_isScoreTeam(s))
        || null;
    };
    const _isPartial = (rd, me, holes, parArr) => {
      if (Number(rd.is_partial || 0) === 1 || rd.is_partial === true) return true;
      if (me && (Number(me.is_partial || 0) === 1 || me.is_partial === true)) return true;
      const expectedHoles = Math.max(holes, (parArr && parArr.length) || 0);
      if (Number(rd.played_holes || 0) > 0 && Number(rd.played_holes) < expectedHoles) return true;
      if (me && Number(me.played_holes || 0) > 0 && Number(me.played_holes) < expectedHoles) return true;
      if (me && me.hole_scores) {
        const played = String(me.hole_scores).split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0).length;
        if (played > 0 && played < expectedHoles) return true;
      }
      if (me) {
        const outSum = Number(me.aces || 0) + Number(me.birdies || 0) + Number(me.pars || 0)
          + Number(me.bogeys || 0) + Number(me.doubles || 0) + Number(me.triples || 0) + Number(me.fly_bogeys || 0);
        if (outSum > 0 && outSum < expectedHoles) return true;
        const ts = Number(me.total_score || 0);
        const fullPar = (parArr && parArr.length >= expectedHoles)
          ? parArr.slice(0, expectedHoles).reduce((a, b) => a + b, 0)
          : (Number(rd.course_par || rd.total_par || rd.par || 0) || expectedHoles * 3);
        if (ts > 0 && me.to_par != null && me.to_par !== "" && Number.isFinite(Number(me.to_par)) && (Number(me.to_par) - (ts - fullPar)) >= 3) {
          return true;
        }
      }
      return false;
    };

    // Optional, opt-in (`share_dg_round_detail`): per-hole scores, shot GPS and pin/tee positions so friends can open the round.
    const courses = Array.isArray(coursesRaw) ? coursesRaw : [];
    const _jsonOf = (v, dflt) => { try { return typeof v === "string" ? JSON.parse(v || "null") ?? dflt : (v ?? dflt); } catch (_) { return dflt; } };
    const _csvInts = (v) => String(v || "").split(",").map((x) => parseInt(x.trim(), 10) || 0);
    const _buildRoundDetail = (rd, scList, me, parArr, holes, cName, isPartialRound) => {
      const ord = [me, ...scList.filter((x) => x && x !== me)].filter(Boolean).slice(0, 8);
      const scoresOut = ord.map((sc, i) => {
        const row = {
          name: String(sc.player_name || (i === 0 ? "You" : `Player ${i + 1}`)).slice(0, 40),
          is_me: i === 0,
          hole_scores: _csvInts(sc.hole_scores).slice(0, 36),
          total: Number(sc.total_score || 0) || 0,
          ob: Math.max(0, Math.min(99, Number(sc.ob_strokes || 0) || 0)),
        };
        // Hint for the server: this card row is that account (auto- or hand-linked). It only ever attributes the row; it never overrides score evidence.
        if (i > 0) { try { const lk = getLinkedMember(sc.player_name, { fuzzy: false }); if (lk && !lk.is_dummy && Number(lk.user_id) > 0) row.member_id = Number(lk.user_id); } catch (_) {} }
        return row;
      }).filter((x) => x.hole_scores.some((n) => n > 0) || x.total > 0);
      const rawShots = _jsonOf(rd.shot_log_json, []);
      const shots = (Array.isArray(rawShots) ? rawShots : [])
        .filter((sh) => sh && typeof sh === "object" && (!sh.player_name || /^(you|me)$/i.test(String(sh.player_name).trim())))
        .slice(0, 120)
        .map((sh) => {
          const e = { hole: Number(sh.hole) || 0, stroke: Number(sh.stroke) || 0, lie: String(sh.lie || "").slice(0, 24), disc_name: String(sh.disc_name || "").slice(0, 40) };
          if (sh.dist_ft != null && sh.dist_ft !== "" && Number.isFinite(Number(sh.dist_ft))) e.dist_ft = Math.round(Number(sh.dist_ft) * 10) / 10;
          if (sh.lat != null && sh.lng != null && Number.isFinite(Number(sh.lat)) && Number.isFinite(Number(sh.lng))) { e.lat = Number(sh.lat); e.lng = Number(sh.lng); }
          if (sh.is_mulligan) e.is_mulligan = true;
          if (sh.is_practice) e.is_practice = true;
          return e;
        }).filter((e) => e.hole > 0);
      const _lay = _norm(rd.layout || "");
      const course = courses.find((c) => c && _norm(c.name) === _norm(cName) && _lay && _norm(c.layout || "") === _lay)
        || courses.find((c) => c && _norm(c.name) === _norm(cName)) || null;
      const coursePins = course ? _jsonOf(course.hole_pins_json, {}) : {};
      // Hole distances from the course preset (same unit as `unit` below); 0 = unknown. Omitted when nothing is known.
      const dists = course ? _csvInts(course.hole_distances).slice(0, holes).map((n) => (n > 0 && n <= 3000 ? n : 0)) : [];
      // Round length: first to last logged shot time, only when it is plausible (5 min to 10 h).
      let durationMin = 0;
      try {
        const ts = (Array.isArray(rawShots) ? rawShots : []).map((sh) => Date.parse(sh && sh.ts)).filter((n) => Number.isFinite(n));
        if (ts.length >= 2) { const m = Math.round((Math.max(...ts) - Math.min(...ts)) / 60000); if (m >= 5 && m <= 600) durationMin = m; }
      } catch (_) {}
      const activePins = _jsonOf(rd.active_pins_json, {}) || {};
      const pins = {};
      Object.keys(coursePins || {}).forEach((k) => {
        if (!/^\d+$/.test(k) || Number(k) > 36) return;
        const hp = coursePins[k]; if (!hp || typeof hp !== "object") return;
        const pm = {};
        const src = (hp.pins && typeof hp.pins === "object") ? hp.pins : ((hp.positions && typeof hp.positions === "object") ? hp.positions : (hp.lat != null && hp.lng != null ? { A: hp } : {}));
        Object.keys(src).slice(0, 6).forEach((pk) => { const pv = src[pk]; if (pv && Number.isFinite(Number(pv.lat)) && pv.lat !== null && Number.isFinite(Number(pv.lng)) && pv.lng !== null) pm[pk] = { lat: Number(pv.lat), lng: Number(pv.lng) }; });
        const he = { active: String(activePins[k] || hp.active || Object.keys(pm)[0] || "A"), pins: pm };
        if (hp.tee_lat != null && hp.tee_lng != null && Number.isFinite(Number(hp.tee_lat)) && Number.isFinite(Number(hp.tee_lng))) { he.tee_lat = Number(hp.tee_lat); he.tee_lng = Number(hp.tee_lng); }
        if (Object.keys(pm).length || he.tee_lat != null) pins[k] = he;
      });
      if (!scoresOut.length && !shots.length && !Object.keys(pins).length) return null;
      const out = {
        v: 1,
        pars: Array.from({ length: holes }, (_, i) => parArr[i] || 3),
        scores: scoresOut,
        shots,
        pins,
        unit: String((course && course.distance_unit) || rd.distance_unit || "ft").toLowerCase() === "m" ? "m" : "ft",
        info: { weather: String(rd.weather || "").slice(0, 40), wind: String(rd.wind || "").slice(0, 40), format: String(rd.round_format || "").slice(0, 24), partial: !!isPartialRound || !!Number(rd.is_partial || 0) },
      };
      if (dists.some((n) => n > 0)) out.dists = dists;
      if (durationMin) out.info.duration_min = durationMin;
      return out;
    };

    let partialOmitted = 0;
    rounds.forEach((rd) => {
      if (!rd || (Number(rd.exclude_from_stats || 0) && !o._capture)) return;
      const rid = String(rd.id || "");
      const scList = Array.isArray(rd.scores) && rd.scores.length ? rd.scores : (scoresByRound.get(rid) || []);
      const isScr = _isRoundScramble(rd, scList);
      const me = (isScr ? (scList.find((s) => s && (s.is_me === 1 || s.is_me === true)) || null) : _findMySolo(scList)) || (o._capture ? (scList[0] || null) : null);
      if (!me) return;
      const parArr = rd.hole_pars ? String(rd.hole_pars).split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => n > 0) : [];
      const declaredHoles = Number(rd.holes_count || rd.holes || parArr.length || 18) || 18;
      const hsValidCnt = (me && me.hole_scores) ? String(me.hole_scores).split(",").filter((v) => parseInt(v.trim(), 10) > 0).length : 0;
      const holes = hsValidCnt > 18 ? Math.max(declaredHoles, hsValidCnt) : declaredHoles;
      let par = 0;
      if (parArr.length >= holes) {
        par = parArr.slice(0, holes).reduce((a, b) => a + b, 0);
      } else if (parArr.length > 0 && parArr.length === holes) {
        par = parArr.reduce((a, b) => a + b, 0);
      }
      if (!par) par = Number(rd.course_par || rd.total_par || rd.par || 0);
      if (!par) par = holes * 3;
      const isPart = _isPartial(rd, me, holes, parArr);
      // Partial rounds (some holes not played) can show on the Social feed / profile round lists, clearly flagged, but they
      // NEVER feed averages, bests, aces, birdies, course stats or boards. `share_dg_partial_rounds` (default on) is the author's switch.
      if (isPart) {
        partialOmitted += 1;
        if (!o._capture && o.share_dg_partial_rounds === false) return;
      }
      let tScore = Number(me.total_score || 0);
      let entryPar = par;
      let playedCnt = 0;
      if (isPart) {
        let pSum = 0, pPar = 0, pCnt = 0;
        String(me.hole_scores || "").split(",").forEach((x, i) => {
          const v = parseInt(String(x).trim(), 10);
          if (v > 0) { pSum += v; pPar += parArr[i] || 3; pCnt += 1; }
        });
        if (pCnt > 0) { tScore = pSum; entryPar = pPar; playedCnt = pCnt; }
        else playedCnt = Number(me.played_holes || rd.played_holes || 0) || 0;
      }
      if (tScore <= 0) return;
      const diff = isPart
        ? (playedCnt > 0 ? tScore - entryPar : null)
        : ((me.to_par != null && me.to_par !== "" && Number.isFinite(Number(me.to_par)) && Math.abs(Number(me.to_par) - (tScore - par)) <= 1)
          ? Number(me.to_par)
          : (tScore - par));
      const rAces = Number(me.aces || 0);
      const rBirdies = Number(me.birdies || 0);
      const cName = String(rd.course_name || rd.course || "Unknown Course").trim();
      const cKey = _norm(cName);
      if (!isPart && !isScr && tScore > 0 && holes === 18) {
        if (!courseMap.has(cKey)) courseMap.set(cKey, { course_name: cName.slice(0, 64), rounds: 0, diff_sum: 0, diff_cnt: 0, best_diff: null, aces: 0, birdies: 0 });
        const cm = courseMap.get(cKey);
        cm.rounds += 1;
        cm.aces += rAces;
        cm.birdies += rBirdies;
        if (diff !== null) {
          cm.diff_sum += diff; cm.diff_cnt += 1;
          if (cm.best_diff === null || diff < cm.best_diff) cm.best_diff = diff;
        }
        holesPlayed += holes;
        aces += rAces;
        birdies += rBirdies;
        if (rAces > 0) {
          recentAces.push({ date: String(rd.date || ""), course_name: cName.slice(0, 64), aces: rAces });
        }
      }
      const entry = {
        date: String(rd.date || ""),
        course_name: cName.slice(0, 64),
        layout: String(rd.layout || "").slice(0, 40),
        holes_count: holes,
        par: entryPar,
        total_score: tScore,
        diff,
        is_scramble: isScr,
        is_partial: isPart,
        aces: rAces,
        birdies: rBirdies,
      };
      if (isPart) entry.played_holes = playedCnt;
      // Collab Room rounds carry their room code (only the code, never the notes text). The server merges two accounts'
      // copies of a round ONLY when both were in this same room; separate rounds on the same day never merge.
      const _cc = /\[Collab #([A-Za-z0-9]{4,12})\]/.exec(String(rd.notes || ""));
      if (_cc) entry.collab_code = _cc[1].toUpperCase();
      if (o.share_dg_round_players) {
        entry.players = scList.map((s) => String((s && s.player_name) || "").trim()).filter(Boolean).slice(0, 8);
        // Which of those names is the author, so a feed viewer never sees the author listed as "playing with" themselves.
        const _selfNm = String((me && me.player_name) || "").trim().slice(0, 64);
        if (_selfNm) entry.self_player = _selfNm;
      }
      if (o.share_dg_round_detail) {
        try { const det = _buildRoundDetail(rd, scList, me, parArr, holes, cName, isPart); if (det) entry.detail = det; } catch (_) {}
      }
      if (o._capture) o._capture.push(entry);
      normalized.push(entry);
    });

    normalized.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    // Keep round detail (scorecard + shot GPS) on every shared round, newest first, until a size budget is used up, so
    // friends can open any of your recent rounds. The server enforces its own hard cap and sheds the oldest detail first.
    let _detailBytes = 0;
    normalized.forEach((e, idx) => {
      if (!e.detail) return;
      if (idx >= 50 || o._capture) { if (idx >= 50) delete e.detail; return; }
      let sz = 0;
      try { sz = JSON.stringify(e.detail).length; } catch (_) { sz = 0; }
      if (_detailBytes + sz > 1500000) { delete e.detail; return; }
      _detailBytes += sz;
    });
    recentAces.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const courseStats = Array.from(courseMap.values()).map((c) => ({
      course_name: c.course_name,
      rounds: c.rounds,
      avg_diff: c.diff_cnt ? _round1(c.diff_sum / c.diff_cnt) : null,
      best_diff: c.best_diff,
      aces: c.aces,
      birdies: c.birdies,
    })).sort((a, b) => b.rounds - a.rounds);

    const validSolo = normalized.filter((r) => !r.is_scramble && !r.is_partial && r.total_score > 0 && r.diff !== null);
    const std18 = validSolo.filter((r) => r.holes_count === 18);
    const non18 = validSolo.filter((r) => r.holes_count !== 18);
    const basis = std18.length ? std18 : validSolo;
    let bTotSc = 0, bTotDf = 0, bScCnt = 0, bDfCnt = 0, bBestSc = null, bBestDf = null;
    basis.forEach((r) => {
      if (r.total_score > 0) {
        bTotSc += r.total_score; bScCnt += 1;
        if (bBestSc === null || r.total_score < bBestSc) bBestSc = r.total_score;
      }
      if (r.diff !== null) {
        bTotDf += r.diff; bDfCnt += 1;
        if (bBestDf === null || r.diff < bBestDf) bBestDf = r.diff;
      }
    });
    const out = {
      rounds_count: normalized.filter((r) => !r.is_partial).length, // partial rounds are listed, never counted
      rounds_18_count: std18.length,
      non_18_count: non18.length,
      partial_omitted_count: partialOmitted,
      holes_played: holesPlayed,
      avg_score: bScCnt ? _round1(bTotSc / bScCnt) : null,
      avg_diff: bDfCnt ? _round1(bTotDf / bDfCnt) : null,
      best_score: bBestSc,
      best_diff: bBestDf,
      aces,
      birdies,
      favorite_course: courseStats.length ? courseStats[0].course_name : "",
    };
    if (o.share_dg_rounds !== false) out.recent_rounds = normalized.slice(0, 50);
    if (o.share_dg_courses) out.course_stats = courseStats.slice(0, 40);
    if (o.share_prs) out.recent_aces = recentAces.slice(0, 20);
    return out;
  }

  function buildRunningSummary(runsRaw, shoesRaw, opts) {
    const o = opts || {};
    const runs = Array.isArray(runsRaw) ? runsRaw : [];
    const shoesList = Array.isArray(shoesRaw) ? shoesRaw : [];
    const shoeNameById = new Map();
    shoesList.forEach((sh) => {
      if (sh && sh.id != null) shoeNameById.set(String(sh.id), `${sh.brand || ""} ${sh.model || sh.name || ""}`.trim());
    });
    let totalMi = 0;
    let totalSec = 0;
    let longest = 0;
    let fastestPace = null;
    let fastest5k = null;
    let fastest10k = null;
    const recent = [];
    runs.forEach((r) => {
      if (!r) return;
      const mi = Number(r.distance_miles != null ? r.distance_miles : (r.distance_mi != null ? r.distance_mi : r.distance)) || 0;
      const durMin = Number(r.duration_minutes != null ? r.duration_minutes : (r.duration_min != null ? r.duration_min : (r.duration_sec ? Number(r.duration_sec) / 60 : 0))) || 0;
      const sec = durMin * 60;
      if (mi > 0) {
        totalMi += mi;
        if (mi > longest) longest = mi;
      }
      if (sec > 0) totalSec += sec;
      const paceSec = (mi > 0 && sec > 0) ? (sec / mi) : 0;
      if (paceSec > 0 && mi >= 0.5 && (fastestPace === null || paceSec < fastestPace)) fastestPace = paceSec;
      if (mi >= 3.05 && mi <= 3.3 && sec > 0 && (fastest5k === null || sec < fastest5k)) fastest5k = sec;
      if (mi >= 6.1 && mi <= 6.5 && sec > 0 && (fastest10k === null || sec < fastest10k)) fastest10k = sec;
      recent.push({
        date: String(r.date || ""),
        title: String(r.title || r.workout_type || r.run_type || "Run").slice(0, 48),
        distance_mi: _round2(mi),
        duration_min: _round1(durMin),
        pace_str: paceSec > 0 ? fmtPace(paceSec) : "—",
        elevation_ft: r.elevation_gain_ft != null && r.elevation_gain_ft !== "" ? Math.round(Number(r.elevation_gain_ft)) : null,
        shoe: r.shoe_id != null && shoeNameById.has(String(r.shoe_id)) ? shoeNameById.get(String(r.shoe_id)).slice(0, 40) : "",
      });
    });
    recent.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const avgPaceSec = totalMi > 0 && totalSec > 0 ? (totalSec / totalMi) : 0;
    const out = {
      runs_count: runs.length,
      total_miles: _round1(totalMi),
      longest_run_mi: _round2(longest),
      avg_pace_sec: Math.round(avgPaceSec),
      avg_pace_str: avgPaceSec > 0 ? fmtPace(avgPaceSec) : "—",
    };
    if (o.share_runs_detail !== false) out.recent_runs = recent.slice(0, 40);
    if (o.share_prs) {
      const fmtDur = (s) => {
        if (!s) return null;
        const t = Math.round(s);
        const h = Math.floor(t / 3600);
        const m = Math.floor((t % 3600) / 60);
        const sec = t % 60;
        return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
      };
      out.prs = {
        longest_run_mi: _round2(longest),
        fastest_pace_str: fastestPace ? fmtPace(fastestPace) : null,
        fastest_5k_str: fmtDur(fastest5k),
        fastest_10k_str: fmtDur(fastest10k),
      };
    }
    if (o.share_running_shoes) {
      out.shoes = shoesList.slice(0, 25).map((sh) => ({
        brand: String(sh.brand || "").slice(0, 32),
        model: String(sh.model || sh.name || "Running Shoe").slice(0, 48),
        miles: _round1(Number(sh.current_miles != null ? sh.current_miles : (sh.total_miles || sh.miles || 0))),
        max_miles: Number(sh.max_miles || 400),
        status: String(sh.status || (sh.is_retired ? "retired" : "active")).slice(0, 16),
      }));
    }
    return out;
  }

  function buildWellnessSummary(workoutsRaw, includeRecent) {
    const workouts = Array.isArray(workoutsRaw) ? workoutsRaw : [];
    const now = new Date();
    const cut30 = new Date(now.getTime() - 30 * 86400000).toISOString().slice(0, 10);
    const days = new Set();
    const types = {};
    let w30 = 0;
    workouts.forEach((w) => {
      if (!w || !w.date) return;
      const d = String(w.date).slice(0, 10);
      days.add(d);
      if (d >= cut30) w30 += 1;
      const ty = String(w.workout_type || w.type || "Workout").slice(0, 24);
      types[ty] = (types[ty] || 0) + 1;
    });
    let streak = 0;
    for (let i = 0; i < 365; i++) {
      const iso = new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10);
      if (days.has(iso)) streak += 1;
      else if (i > 0) break;
    }
    // Recent sessions so a friend's Workouts profile has something to show (same opt-in as the counts above).
    const recent = includeRecent === false ? [] : workouts
      .filter((w) => w && w.date)
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .slice(0, 30)
      .map((w) => {
        const dur = Number(w.duration_mins != null ? w.duration_mins : (w.duration_min != null ? w.duration_min : w.minutes));
        const eff = Number(w.effort);
        return {
          date: String(w.date).slice(0, 10),
          type: String(w.workout_type || w.type || "Workout").slice(0, 24),
          title: String(w.title || "").slice(0, 40),
          duration_min: Number.isFinite(dur) && dur > 0 ? Math.round(dur) : null,
          effort: Number.isFinite(eff) && eff > 0 ? Math.max(1, Math.min(10, Math.round(eff))) : null,
        };
      });
    return {
      workouts_total: workouts.length,
      workouts_30d: w30,
      active_streak_days: streak,
      workout_types: types,
      recent_workouts: recent,
    };
  }

  // ── "Hide from Social": per-record opt-out, stored in the synced setting social_hidden_json ──────────
  // Shape: {"dg":[roundIds],"run":[runIds],"wo":[workoutIds]}. Hidden records are removed before the public
  // summary is built, so they never reach the feed, the profile counts or the stats friends see.
  function hiddenParse(v) {
    let o = v;
    if (typeof v === "string") { try { o = JSON.parse(v || "{}"); } catch (_) { o = {}; } }
    if (!o || typeof o !== "object") o = {};
    const arr = (k) => (Array.isArray(o[k]) ? o[k].map((x) => String(x)) : []);
    return { dg: arr("dg"), run: arr("run"), wo: arr("wo") };
  }
  function isHidden(h, kind, id) {
    if (id == null || id === "") return false;
    return hiddenParse(h)[kind].indexOf(String(id)) >= 0;
  }
  /** Returns the JSON string with `id` added to / removed from `kind`. */
  function setHidden(h, kind, id, on) {
    const o = hiddenParse(h);
    const sid = String(id);
    o[kind] = o[kind].filter((x) => x !== sid);
    if (on) o[kind].push(sid);
    return JSON.stringify(o);
  }
  // Tags I sent for this round that are still live (so "delete for everyone" has someone to remove it from).
  // Matches on date + course name, the same key the server uses to spot a repeat share.
  function sharedTagsForRound(round, sentTags) {
    if (!round || !Array.isArray(sentTags)) return [];
    const d = String(round.date || "").slice(0, 10);
    const c = String(round.course_name || round.course || "").trim().toLowerCase();
    if (!d || !c) return [];
    return sentTags.filter((t) => t && (t.status === "approved" || t.status === "pending")
      && String(t.date || "").slice(0, 10) === d
      && String(t.course_name || "").trim().toLowerCase() === c);
  }
  /** Shares I sent that produced this Social feed item: same recipient (the item's author), date and course. */
  function sentTagsForFeedItem(item, sentTags) {
    if (!item || !item.author || item.author.is_self || !Array.isArray(sentTags)) return [];
    const uid = Number(item.author.user_id);
    const d = String(item.date || "").slice(0, 10);
    const c = String(item.title || "").trim().toLowerCase();
    if (!uid || !d || !c) return [];
    return sentTags.filter((t) => t && (t.status === "approved" || t.status === "pending")
      && Number(t.to_user_id) === uid
      && String(t.date || "").slice(0, 10) === d
      && String(t.course_name || "").trim().toLowerCase() === c);
  }
  /**
   * On someone else's round in the feed: if it is there because I shared it, offer "Remove my copy". Works even after I deleted
   * the round locally. deps: { listSent() -> tags[], retract(tagIds) -> bool, confirm(msg), toast(msg, isErr), done(tagIds), btnClass }
   */
  function mountTakeBack(host, item, deps) {
    try {
      const d = deps || {};
      if (!host || !item || item.kind === "run" || item.kind === "workout" || !item.author || item.author.is_self) return;
      Promise.resolve(d.listSent ? d.listSent() : []).then((all) => {
        const tags = sentTagsForFeedItem(item, all);
        if (!tags.length || !host.isConnected) return;
        const who = "@" + String((tags[0].to_username) || (item.author && item.author.username) || "friend");
        const box = document.createElement("div");
        box.className = "ll-srd-note";
        box.setAttribute("data-srd-takeback", "1");
        box.innerHTML = `🔗 <strong>You shared this round</strong> with ${_srdEsc(who)}, so it shows on their rounds. <button type="button" class="${_srdEsc(d.btnClass || "btn btn-sm")}" data-srd-takeback-btn style="margin-left:6px">Remove my copy</button>`;
        host.insertBefore(box, host.firstChild);
        const btn = box.querySelector("[data-srd-takeback-btn]");
        btn.onclick = async () => {
          const ok = d.confirm ? await d.confirm(`Remove this round from ${who}'s rounds?\n\nIt disappears from their Social profile right away and from their app the next time it syncs. Your own copy (if you still have it) is not changed.`) : true;
          if (!ok) return;
          btn.disabled = true;
          const ids = tags.map((t) => t.id);
          let done = false;
          try { done = await d.retract(ids); } catch (_) { done = false; }
          if (done) { if (d.toast) d.toast(`Removed from ${who}'s rounds.`); if (d.done) d.done(ids); }
          else { btn.disabled = false; if (d.toast) d.toast("Couldn't reach the server. Try again in a moment.", true); }
        };
      }).catch(() => {});
    } catch (_) {}
  }
  // True when a round came from a friend's share ("Added from @name"), so deleting it only removes my copy.
  function roundAddedFrom(round) {
    const m = /Added from @([\w.\-]+)/i.exec(String((round && round.notes) || ""));
    return m ? m[1] : "";
  }

  function hiddenFilter(records, h) {
    const hid = hiddenParse(h);
    const out = { ...records };
    const gone = new Set(hid.dg);
    const keep = (kind, list) => (Array.isArray(list) && hid[kind].length ? list.filter((x) => !(x && hid[kind].indexOf(String(x.id)) >= 0)) : list);
    out.disc_golf_rounds = keep("dg", records.disc_golf_rounds);
    if (gone.size && Array.isArray(records.disc_golf_scores)) out.disc_golf_scores = records.disc_golf_scores.filter((sc) => !(sc && gone.has(String(sc.round_id))));
    out.runs = keep("run", records.runs);
    out.workouts = keep("wo", records.workouts);
    return out;
  }

  function buildPublicSummary(records, opts) {
    const r = records && records.hidden_social ? hiddenFilter(records, records.hidden_social) : (records || {});
    const o = opts || {};
    const out = {};
    if (o.share_disc_golf || o.share_dg_bag) {
      const dg = o.share_disc_golf ? buildDiscGolfSummary(r.disc_golf_rounds, r.disc_golf_scores, o, r.disc_golf_courses) : {};
      if (o.share_dg_bag) {
        dg.bag = buildDiscGolfBagSummary(r.disc_golf_discs, o);
      }
      out.disc_golf = dg;
    }
    if (o.share_running) {
      out.running = buildRunningSummary(r.runs, r.running_shoes, o);
    }
    if (o.share_wellness || o.share_goals_habits) {
      out.wellness = buildWellnessSummary(r.workouts, Boolean(o.share_wellness));
    }
    return out;
  }

  function compareBags(myBag, theirBag) {
    const a = (myBag && Array.isArray(myBag.discs)) ? myBag.discs : [];
    const b = (theirBag && Array.isArray(theirBag.discs)) ? theirBag.discs : [];
    const aKeys = new Set(a.map((d) => _norm(d.name)).filter(Boolean));
    const shared = b.filter((d) => aKeys.has(_norm(d.name))).map((d) => d.name);
    const uniqShared = Array.from(new Set(shared));
    return {
      my_count: a.length,
      their_count: b.length,
      shared_molds: uniqShared,
    };
  }

  function compareDiscGolf(mySum, theirSum) {
    const a = (mySum && mySum.disc_golf) || {};
    const b = (theirSum && theirSum.disc_golf) || {};
    const aRounds = Array.isArray(a.recent_rounds) ? a.recent_rounds : [];
    const bRounds = Array.isArray(b.recent_rounds) ? b.recent_rounds : [];
    const avgByCourse = (arr) => {
      const m = new Map();
      arr.forEach((rd) => {
        if (!rd || !rd.course_name || rd.diff == null || rd.is_scramble || rd.is_partial) return;
        if (Number(rd.played_holes || 0) > 0 && Number(rd.played_holes) < Number(rd.holes_count || 18)) return;
        const k = _norm(rd.course_name);
        if (!m.has(k)) m.set(k, { name: rd.course_name, sum: 0, cnt: 0, best: rd.diff });
        const e = m.get(k);
        e.sum += Number(rd.diff);
        e.cnt += 1;
        if (Number(rd.diff) < e.best) e.best = Number(rd.diff);
      });
      return m;
    };
    const ma = avgByCourse(aRounds);
    const mb = avgByCourse(bRounds);
    const sharedCourses = [];
    ma.forEach((va, k) => {
      if (mb.has(k)) {
        const vb = mb.get(k);
        sharedCourses.push({
          course_name: va.name,
          my_rounds: va.cnt,
          their_rounds: vb.cnt,
          my_avg_diff: _round1(va.sum / va.cnt),
          their_avg_diff: _round1(vb.sum / vb.cnt),
          my_best: va.best,
          their_best: vb.best,
        });
      }
    });
    sharedCourses.sort((x, y) => (y.my_rounds + y.their_rounds) - (x.my_rounds + x.their_rounds));
    return {
      rows: [
        { label: "Rounds Played", me: a.rounds_count ?? 0, them: b.rounds_count ?? 0 },
        { label: "Avg vs Par", me: fmtDiff(a.avg_diff), them: fmtDiff(b.avg_diff) },
        { label: "Best vs Par", me: fmtDiff(a.best_diff), them: fmtDiff(b.best_diff) },
        { label: "Best Score", me: a.best_score ?? "—", them: b.best_score ?? "—" },
        { label: "Aces", me: a.aces ?? 0, them: b.aces ?? 0 },
        { label: "Birdies", me: a.birdies ?? 0, them: b.birdies ?? 0 },
      ],
      shared_courses: sharedCourses.slice(0, 8),
    };
  }

  function compareRunning(mySum, theirSum) {
    const a = (mySum && mySum.running) || {};
    const b = (theirSum && theirSum.running) || {};
    return [
      { label: "Runs Logged", me: a.runs_count ?? 0, them: b.runs_count ?? 0 },
      { label: "Total Miles", me: a.total_miles != null ? `${a.total_miles} mi` : "—", them: b.total_miles != null ? `${b.total_miles} mi` : "—" },
      { label: "Longest Run", me: a.longest_run_mi != null ? `${a.longest_run_mi} mi` : "—", them: b.longest_run_mi != null ? `${b.longest_run_mi} mi` : "—" },
      { label: "Avg Pace", me: a.avg_pace_str || "—", them: b.avg_pace_str || "—" },
    ];
  }

  // A round is a scramble/team format when flagged, not "singles", or any score row is a team (same rule as buildDiscGolfSummary).
  function _isScrambleRound(rd, scList) {
    if (!rd) return false;
    if (Number(rd.is_scramble || 0) === 1 || rd.is_scramble === true) return true;
    const fmt = String(rd.round_format || "singles").toLowerCase();
    if (fmt && fmt !== "singles") return true;
    return (scList || []).some((sc) => {
      if (!sc) return false;
      if (Number(sc.is_team || 0) === 1 || sc.is_team === true) return true;
      const nm = String(sc.player_name || "");
      if (/[+&/]/.test(nm) && splitTeamNames(nm).length >= 2) return true;
      return Array.isArray(sc.team_members) && sc.team_members.length >= 2;
    });
  }

  function buildDummyPlayerSummary(playerName, rounds, scores) {
    const ck = canonicalName(playerName);
    if (!ck || !Array.isArray(rounds) || !rounds.length) return null;
    const scByRd = new Map();
    if (Array.isArray(scores)) {
      scores.forEach((s) => {
        if (!s) return;
        const rid = String(s.round_id);
        if (!scByRd.has(rid)) scByRd.set(rid, []);
        scByRd.get(rid).push(s);
      });
    }
    const diffs = [], rawScores = [], recent = [];
    const courseCnt = {};
    let rounds18 = 0, non18 = 0, holesPlayed = 0, aces = 0, birdies = 0;
    rounds.forEach((r) => {
      if (!r || Number(r.exclude_from_stats || 0) || Number(r.is_partial || 0)) return;
      const scs = Array.isArray(r.scores) ? r.scores : (scByRd.get(String(r.id)) || []);
      const isScr = _isScrambleRound(r, scs);
      if (isScr) return;
      const hit = scs.find((sc) => !Number(sc.is_team || 0) && canonicalName(sc.player_name) === ck);
      if (!hit) return;
      const hc = Number(r.holes_count || r.holes || 18);
      const cp = Number(r.course_par || r.par || hc * 3);
      if (hit.hole_scores) {
        const played = String(hit.hole_scores).split(",").map((v) => parseInt(v.trim(), 10)).filter((n) => n > 0).length;
        if (played > 0 && played < hc) return;
      }
      const tot = Number(hit.total_score || 0);
      if (tot <= 0) return;
      const df = hit.to_par != null ? Number(hit.to_par) : (tot - cp);
      if (hc === 18) rounds18++; else non18++;
      holesPlayed += hc;
      aces += Number(hit.aces || 0);
      birdies += Number(hit.birdies || 0);
      diffs.push(df);
      rawScores.push(tot);
      const cn = String(r.course_name || r.course || "").trim();
      if (cn) courseCnt[cn] = (courseCnt[cn] || 0) + 1;
      recent.push({ date: String(r.date || ""), course_name: cn, layout: String(r.layout || ""), holes_count: hc, total_score: tot, diff: df, is_scramble: false, is_partial: false });
    });
    if (!diffs.length) return null;
    const fav = Object.entries(courseCnt).sort((a, b) => b[1] - a[1])[0];
    return {
      disc_golf: {
        rounds_count: diffs.length,
        rounds_18_count: rounds18,
        non_18_count: non18,
        holes_played: holesPlayed,
        avg_score: _round1(rawScores.reduce((a, b) => a + b, 0) / rawScores.length),
        avg_diff: _round1(diffs.reduce((a, b) => a + b, 0) / diffs.length),
        best_score: Math.min(...rawScores),
        best_diff: Math.min(...diffs),
        aces,
        birdies,
        favorite_course: fav ? fav[0] : "",
        recent_rounds: recent.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 40),
      },
    };
  }

  function upgradeClaimedDummyLinks(dummyPlayers, realMembers) {
    if (!Array.isArray(dummyPlayers) || !dummyPlayers.length) return 0;
    const map = _loadLinks();
    const realById = new Map();
    (realMembers || []).forEach((m) => { if (m && Number(m.user_id) > 0) realById.set(Number(m.user_id), m); });
    const claimedByDummy = new Map();
    dummyPlayers.forEach((d) => {
      if (d && d.dummy_id != null && d.claimed_user_id != null && Number(d.claimed_user_id) > 0) {
        claimedByDummy.set(Number(d.dummy_id), d);
      }
    });
    let upgraded = 0;
    Object.keys(map).forEach((k) => {
      const e = map[k];
      if (!e) return;
      const did = e.dummy_id != null ? Number(e.dummy_id) : (Number(e.user_id) < 0 ? -Number(e.user_id) : null);
      if (did && claimedByDummy.has(did)) {
        const dp = claimedByDummy.get(did);
        const uid = Number(dp.claimed_user_id);
        const real = realById.get(uid);
        map[k] = {
          ...e,
          user_id: uid,
          username: real ? String(real.username || "") : String(e.username || ""),
          display_name: real ? String(real.display_name || real.username || "") : String(e.display_name || ""),
          avatar_emoji: real ? String(real.avatar_emoji || "👤") : "👤",
          is_dummy: false,
          dummy_id: did,
        };
        upgraded++;
      }
    });
    if (upgraded > 0) _saveLinks(map);
    return upgraded;
  }

  async function autoLinkPlayers(opts) {
    opts = opts || {};
    const members = Array.isArray(opts.members) ? opts.members : [];
    const dummyPlayers = Array.isArray(opts.dummyPlayers) ? opts.dummyPlayers : [];
    const myAliasKeys = new Set((opts.myAliases || []).map(canonicalName).filter(Boolean));
    myAliasKeys.add("you"); myAliasKeys.add("me");

    // 1. Upgrade any locally linked unclaimed dummy IDs that an admin has since linked to a real user
    const upgraded = upgradeClaimedDummyLinks(dummyPlayers, members);

    // 2. Collect unique split player names & group fuzzy/canonical variants together
    const rawNames = [];
    const seenRaw = new Set();
    (opts.playerNames || []).forEach((nm) => {
      splitTeamNames(nm).forEach((pt) => {
        const clean = String(pt || "").trim();
        const ck = canonicalName(clean);
        if (!clean || !ck || myAliasKeys.has(ck) || (opts.me && isMe(clean, opts.me)) || seenRaw.has(clean)) return;
        seenRaw.add(clean);
        rawNames.push(clean);
      });
    });

    const groups = new Map();
    rawNames.forEach((nm) => {
      const ck = canonicalName(nm);
      if (!ck) return;
      if (!groups.has(ck)) groups.set(ck, []);
      groups.get(ck).push(nm);
    });

    // Skip anything that already has an explicit link (preserves manual overrides)
    const realMembers = members.filter((m) => m && Number(m.user_id) > 0 && !m.is_dummy);
    const toEnsure = [];
    const ambiguous = [];
    let matchedLocal = 0;

    groups.forEach((aliases, ck) => {
      const primary = aliases.find((a) => /^[A-Z]/.test(a)) || aliases[0];
      const existing = opts.force ? null : getLinkedMember(primary, { fuzzy: false });
      if (existing && Number(existing.user_id) !== 0) return;

      // Match against real signed-up members first (same engine as auto-share: exact, typo, "Hunter M", unique first name)
      const mm = matchMember(primary, realMembers, { myUserId: opts.myUserId, me: opts.me });
      if (mm && mm.ambiguous) { ambiguous.push({ name: primary, aliases, candidates: mm.ambiguous }); return; }
      const rHit = mm && mm.member;
      if (rHit) {
        linkPlayersBulk(aliases, rHit);
        matchedLocal++;
        return;
      }

      // Match against existing server dummy players (unclaimed or claimed)
      const dHit = dummyPlayers.find((d) =>
        canonicalName(d.display_name || "") === ck ||
        canonicalName(d.canonical_name || "") === ck ||
        (Array.isArray(d.aliases) && d.aliases.some((a) => canonicalName(a) === ck))
      );
      if (dHit && !opts.syncEnsureFn) {
        linkPlayersBulk(aliases, dHit);
        matchedLocal++;
        return;
      }

      const summary = (opts.rounds && opts.rounds.length) ? buildDummyPlayerSummary(primary, opts.rounds, opts.scores) : null;
      toEnsure.push({ name: primary, aliases, summary });
    });

    let created = 0, ensured = 0;
    if (toEnsure.length && typeof opts.syncEnsureFn === "function" && opts.allowCreateDummies !== false) {
      const resp = await opts.syncEnsureFn(toEnsure);
      const list = Array.isArray(resp) ? resp : (resp && Array.isArray(resp.results) ? resp.results : []);
      list.forEach((item) => {
        if (!item || !item.user_id) return;
        const aliases = Array.isArray(item.aliases) && item.aliases.length ? item.aliases : [item.input_name || item.display_name];
        linkPlayersBulk(aliases, item);
        if (item.matched === "created") created++;
        else ensured++;
      });
    }
    return { upgraded, matchedLocal, ensured, created, ambiguous, total_candidates: groups.size };
  }

  // ── Member profile model (shared by the desktop Social page and the mobile Social tab) ───────────────────────────
  // A person's profile is a read-only view of what their own Disc Golf / Running / Workouts tabs would show, limited to
  // what they chose to share. These helpers decide WHICH sports and sections exist; each platform draws them its own way.
  /** Sports this member shares, in display order: [{key, label}] */
  function memberSports(m) {
    const out = [];
    if (!m) return out;
    const sum = m.summary || {};
    if (m.share_disc_golf && sum.disc_golf) out.push({ key: "disc_golf", label: "🥏 Disc Golf" });
    if (m.share_running && sum.running) out.push({ key: "running", label: "🏃 Running" });
    if (m.share_wellness && sum.wellness) out.push({ key: "workouts", label: "💪 Workouts" });
    return out;
  }
  /** Sections inside one sport, mirroring the personal tab: [{key, label}] */
  function memberSportTabs(sport, m) {
    const sum = (m && m.summary) || {};
    if (sport === "disc_golf") {
      const dg = sum.disc_golf || {};
      const rounds = Array.isArray(dg.recent_rounds) ? dg.recent_rounds.length : 0;
      const courses = Array.isArray(dg.course_stats) ? dg.course_stats.length : 0;
      const bag = dg.bag && Array.isArray(dg.bag.discs) ? dg.bag.discs.length : 0;
      const tabs = [{ key: "overview", label: "Overview" }, { key: "rounds", label: `Rounds (${rounds})` }];
      if (courses) tabs.push({ key: "courses", label: `Courses (${courses})` });
      if (dg.bag) tabs.push({ key: "bag", label: `Bag (${bag})` });
      tabs.push({ key: "compare", label: "⚖ Compare" });
      return tabs;
    }
    if (sport === "running") {
      const rn = sum.running || {};
      const tabs = [{ key: "overview", label: "Overview" }, { key: "runs", label: `Runs (${Array.isArray(rn.recent_runs) ? rn.recent_runs.length : 0})` }];
      if (Array.isArray(rn.shoes) && rn.shoes.length) tabs.push({ key: "shoes", label: `Shoes (${rn.shoes.length})` });
      tabs.push({ key: "compare", label: "⚖ Compare" });
      return tabs;
    }
    const wl = sum.wellness || {};
    return [{ key: "overview", label: "Overview" }, { key: "recent", label: `Recent (${Array.isArray(wl.recent_workouts) ? wl.recent_workouts.length : 0})` }, { key: "compare", label: "⚖ Compare" }];
  }
  /** Headline numbers for a sport's Overview: [{label, value}] */
  function memberSportKpis(sport, m) {
    const sum = (m && m.summary) || {};
    if (sport === "disc_golf") {
      const dg = sum.disc_golf || {};
      return [
        { label: "Rounds", value: String(dg.rounds_18_count != null ? dg.rounds_18_count : (dg.rounds_count || 0)) },
        { label: "Best vs par", value: dg.best_diff != null ? fmtDiff(dg.best_diff) : "—" },
        { label: "Avg vs par", value: dg.avg_diff != null ? fmtDiff(dg.avg_diff) : "—" },
        { label: "Aces", value: String(dg.aces || 0) },
        { label: "Birdies", value: String(dg.birdies || 0) },
        { label: "Favorite course", value: dg.favorite_course || "—" },
      ];
    }
    if (sport === "running") {
      const rn = sum.running || {};
      const pr = rn.prs || {};
      return [
        { label: "Total miles", value: rn.total_miles != null ? String(rn.total_miles) : "—" },
        { label: "Runs", value: String(rn.runs_count || 0) },
        { label: "Avg pace", value: rn.avg_pace_str || "—" },
        { label: "Longest run", value: pr.longest_run_mi ? `${pr.longest_run_mi} mi` : (rn.longest_run_mi ? `${rn.longest_run_mi} mi` : "—") },
        { label: "Fastest 5K", value: pr.fastest_5k_str || "—" },
        { label: "Fastest 10K", value: pr.fastest_10k_str || "—" },
      ];
    }
    const wl = sum.wellness || {};
    const types = Object.entries(wl.workout_types || {}).sort((a, b) => b[1] - a[1]);
    return [
      { label: "Last 30 days", value: String(wl.workouts_30d || 0) },
      { label: "All time", value: String(wl.workouts_total || 0) },
      { label: "Active streak", value: `${wl.active_streak_days || 0} d` },
      { label: "Top type", value: types.length ? types[0][0] : "—" },
    ];
  }
  /** Side-by-side workout rows (you vs them) built from the two public summaries. */
  function compareWorkouts(mySum, theirSum) {
    const a = (mySum && mySum.wellness) || {};
    const b = (theirSum && theirSum.wellness) || {};
    return [
      { label: "Workouts (30 days)", me: String(a.workouts_30d || 0), them: String(b.workouts_30d || 0) },
      { label: "Workouts (all time)", me: String(a.workouts_total || 0), them: String(b.workouts_total || 0) },
      { label: "Active streak", me: `${a.active_streak_days || 0} d`, them: `${b.active_streak_days || 0} d` },
    ];
  }
  /** My own rounds that this member was on (found through name links): [{round, theirRow, myRow}] newest first. */
  function roundsWithMember(userId, rounds, scoresOf) {
    const uid = Number(userId);
    const out = [];
    (Array.isArray(rounds) ? rounds : []).forEach((r) => {
      const scs = typeof scoresOf === "function" ? scoresOf(r) : (Array.isArray(r.scores) ? r.scores : []);
      let their = null, mine = null;
      (scs || []).forEach((sc) => {
        if (!sc) return;
        if (Number(sc.is_me || 0) === 1 && !Number(sc.is_team || 0) && !mine) mine = sc;
        splitTeamNames(sc.player_name).forEach((part) => {
          const lk = getLinkedMember(part, { fuzzy: false });
          if (lk && Number(lk.user_id) === uid && !their) their = sc;
        });
      });
      if (their) out.push({ round: r, theirRow: their, myRow: mine });
    });
    out.sort((x, y) => String(y.round.date || "").localeCompare(String(x.round.date || "")));
    return out;
  }

  function isOtherRealSocial(linkedMember, myUserId) {
    if (!linkedMember) return false;
    const uid = Number(linkedMember.user_id || 0);
    if (linkedMember.is_dummy || uid <= 0) return false;
    const me = Number(myUserId || 0);
    if (me > 0) return uid !== me;
    return true;
  }

  // ---- Shared feed item viewer (desktop modal + mobile sheet): round scorecard + shots + full GPS map, or run stats ----
  function _srdEsc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function sharedItemHasMap(item) {
    const d = item && item.detail;
    if (!d) return false;
    if (d.group && d.group.any_gps) return true;
    if ((d.shots || []).some((sh) => sh && sh.lat != null && sh.lng != null)) return true;
    return Object.values(d.pins || {}).some((h) => h && (h.tee_lat != null || Object.keys(h.pins || {}).length));
  }
  // ---- Derived round stats (all computed from the shared per-hole scores + pars; nothing extra is uploaded) ----
  function _srdDerive(hs, pars) {
    const par = (i) => pars[i] || 3;
    const o = { n: 0, total: 0, parSum: 0, ace: 0, eagle: 0, birdie: 0, par: 0, bogey: 0, dbl: 0, streak: 0, bbOpp: 0, bbHit: 0, p3: [], p4: [], hard: null, easy: null, cum: [], front: null, back: null };
    let run = 0, cur = 0, prevOver = false, f = 0, fN = 0, b = 0, bN = 0;
    (hs || []).forEach((v, i) => {
      if (!(v > 0)) return;
      const d = v - par(i);
      o.n++; o.total += v; o.parSum += par(i); run += d; o.cum.push([i + 1, run]);
      if (v === 1) o.ace++; else if (d <= -2) o.eagle++; else if (d === -1) o.birdie++; else if (d === 0) o.par++; else if (d === 1) o.bogey++; else o.dbl++;
      if (d <= 0) { cur++; o.streak = Math.max(o.streak, cur); } else cur = 0;
      if (prevOver) { o.bbOpp++; if (d <= 0) o.bbHit++; }
      prevOver = d > 0;
      if (i < 9) { f += v; fN++; } else if (i < 18) { b += v; bN++; }
      (par(i) === 3 ? o.p3 : o.p4).push(v);
      const rec = { h: i + 1, d, v, p: par(i) };
      if (!o.hard || d > o.hard.d) o.hard = rec;
      if (!o.easy || d < o.easy.d) o.easy = rec;
    });
    o.front = fN ? f : null; o.back = bN ? b : null; o.toPar = o.total - o.parSum;
    return o;
  }
  const _srdAvg = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : "—");
  const _srdFmtLabel = (k) => ({ singles: "Singles", scramble: "🤝 Scramble", alternate: "🔁 Alt shot", worst_shot: "⚠ Worst shot", best_score: "⭐ Best score" }[k] || String(k || "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()));
  function _srdTrajectory(cum) {
    if (cum.length < 2) return "";
    const W = 300, H = 84, pad = 8;
    const ys = cum.map((c) => c[1]).concat([0]);
    const lo = Math.min(...ys), hi = Math.max(...ys), span = Math.max(1, hi - lo);
    const x = (i) => pad + (i / (cum.length - 1)) * (W - pad * 2);
    const y = (v) => pad + (1 - (v - lo) / span) * (H - pad * 2);
    const pts = cum.map((c, i) => `${x(i).toFixed(1)},${y(c[1]).toFixed(1)}`).join(" ");
    return `<svg class="ll-srd-traj" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative score to par by hole"><line x1="${pad}" x2="${W - pad}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="ll-srd-traj-zero"/><polyline points="${pts}" class="ll-srd-traj-line"/><circle cx="${x(cum.length - 1).toFixed(1)}" cy="${y(cum[cum.length - 1][1]).toFixed(1)}" r="3.5" class="ll-srd-traj-dot"/></svg>`;
  }
  const _SRD_COLORS = ["#3b82f6", "#f59e0b", "#10b981", "#ec4899", "#8b5cf6", "#ef4444", "#14b8a6", "#94a3b8"];
  const _srdCls = (sc, par) => (!sc ? "" : sc === 1 ? "ll-srd-ace" : sc < par ? "ll-srd-bird" : sc === par ? "" : sc === par + 1 ? "ll-srd-bog" : "ll-srd-dbl");
  // Highlights / score breakdown / trajectory / shot analytics / shot list for ONE player's hole scores + their own shots.
  function _srdPlayerSections(d, pars, hs, shots) {
    shots = shots || [];
    const dv = _srdDerive(hs || [], pars);
    let stats = "", dist = "", traj = "";
    if (dv.n) {
      const v = dv;
      const box = (k, val) => `<div class="ll-srd-kpi"><span>${k}</span><strong>${_srdEsc(val)}</strong></div>`;
      stats = `<div class="ll-srd-sec">Round highlights</div><div class="ll-srd-kpis">
        ${v.front != null ? box("Front 9", v.front) : ""}${v.back != null ? box("Back 9", v.back) : ""}
        ${box("Bogey-free run", `${v.streak} holes`)}${v.bbOpp ? box("Bounce-back", `${Math.round((v.bbHit / v.bbOpp) * 100)}%`) : ""}
        ${box("Par 3 avg", _srdAvg(v.p3))}${v.p4.length ? box("Par 4+ avg", _srdAvg(v.p4)) : ""}
        ${v.hard ? box("Toughest hole", `H${v.hard.h} (${v.hard.v}/${v.hard.p})`) : ""}${v.easy ? box("Best hole", `H${v.easy.h} (${v.easy.v}/${v.easy.p})`) : ""}
      </div>`;
      const cats = [["Ace", v.ace, "ll-srd-ace"], ["Eagle", v.eagle, "ll-srd-ace"], ["Birdie", v.birdie, "ll-srd-bird"], ["Par", v.par, ""], ["Bogey", v.bogey, "ll-srd-bog"], ["Double+", v.dbl, "ll-srd-dbl"]].filter((c) => c[1] > 0);
      dist = cats.length ? `<div class="ll-srd-sec">Score breakdown</div><div class="ll-srd-dist">${cats.map(([lbl, n, c]) => `<div class="ll-srd-drow"><span class="ll-srd-dlbl ${c}">${lbl}</span><span class="ll-srd-dbar"><i style="width:${Math.max(4, Math.round((n / v.n) * 100))}%"></i></span><span class="ll-srd-dn">${n}</span></div>`).join("")}</div>` : "";
      const tr = _srdTrajectory(v.cum);
      traj = tr ? `<div class="ll-srd-sec">Score to par, hole by hole</div>${tr}` : "";
    }
    const byHole = {};
    shots.forEach((sh) => { (byHole[sh.hole] = byHole[sh.hole] || []).push(sh); });
    const metric = d.unit === "m";
    const cvt = (ft) => (metric ? Math.round(ft * 0.3048) : Math.round(ft));
    const uLbl = metric ? "m" : "ft";
    const shotList = shots.length ? `<details class="ll-srd-shots"><summary>🎯 Shot list (${shots.length})</summary>${Object.keys(byHole).sort((x, y) => Number(x) - Number(y)).map((h) => `<div class="ll-srd-shole"><strong>Hole ${h}</strong>${byHole[h].map((sh) => `<div>#${sh.stroke || "·"} ${_srdEsc(sh.lie || "Throw")}${sh.disc_name ? ` • ${_srdEsc(sh.disc_name)}` : ""}${sh.dist_ft != null ? ` • ${metric ? `${Math.round(sh.dist_ft * 0.3048)} m` : `${Math.round(sh.dist_ft)} ft`}` : ""}</div>`).join("")}</div>`).join("")}</details>` : "";
    const dshots = shots.filter((sh) => sh.dist_ft != null && sh.dist_ft > 0);
    let shotStats = "";
    if (shots.length) {
      const longest = dshots.reduce((m, sh) => (sh.dist_ft > m ? sh.dist_ft : m), 0);
      const avgD = dshots.length ? dshots.reduce((a, sh) => a + sh.dist_ft, 0) / dshots.length : 0;
      const discs = {};
      shots.forEach((sh) => { const n = (sh.disc_name || "").trim(); if (!n) return; const e = (discs[n] = discs[n] || { n, throws: 0, sum: 0, cnt: 0, max: 0 }); e.throws++; if (sh.dist_ft > 0) { e.sum += sh.dist_ft; e.cnt++; e.max = Math.max(e.max, sh.dist_ft); } });
      const dRows = Object.values(discs).sort((a, b) => b.throws - a.throws).slice(0, 12);
      const box = (k, val) => `<div class="ll-srd-kpi"><span>${k}</span><strong>${_srdEsc(val)}</strong></div>`;
      shotStats = `<div class="ll-srd-sec">Shot analytics</div><div class="ll-srd-kpis">${box("Tracked shots", shots.length)}${longest ? box("Longest", `${cvt(longest)} ${uLbl}`) : ""}${avgD ? box("Avg throw", `${cvt(avgD)} ${uLbl}`) : ""}${shots.filter((sh) => sh.is_mulligan).length ? box("Mulligans", shots.filter((sh) => sh.is_mulligan).length) : ""}</div>${dRows.length ? `<div class="ll-srd-scroll"><table class="ll-srd-tbl"><thead><tr><th class="ll-srd-name">Disc</th><th>Throws</th><th>Avg</th><th>Longest</th></tr></thead><tbody>${dRows.map((e) => `<tr><td class="ll-srd-name">🥏 ${_srdEsc(e.n)}</td><td>${e.throws}</td><td>${e.cnt ? `${cvt(e.sum / e.cnt)} ${uLbl}` : "·"}</td><td>${e.max ? `${cvt(e.max)} ${uLbl}` : "·"}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
    }
    return { dv, stats, dist, traj, shotStats, shotList };
  }
  // Several players' cumulative score-to-par lines on one chart (series: [{name, color, cum:[[hole, runningToPar], ...]}]).
  function _srdMultiTrajectory(series, holes) {
    const sers = series.filter((s) => s.cum.length >= 2);
    if (!sers.length) return "";
    const W = 300, H = 110, pad = 10;
    const ys = sers.flatMap((s) => s.cum.map((c) => c[1])).concat([0]);
    const lo = Math.min(...ys), hi = Math.max(...ys), span = Math.max(1, hi - lo);
    const span_h = Math.max(1, (holes || 18) - 1);
    const x = (h) => pad + ((h - 1) / span_h) * (W - pad * 2);
    const y = (v) => pad + (1 - (v - lo) / span) * (H - pad * 2);
    const lines = sers.map((s) => `<polyline points="${s.cum.map((c) => `${x(c[0]).toFixed(1)},${y(c[1]).toFixed(1)}`).join(" ")}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join("");
    const legend = sers.map((s) => `<span class="ll-srd-lg"><i style="background:${s.color}"></i>${_srdEsc(s.name)}</span>`).join("");
    return `<svg class="ll-srd-traj" viewBox="0 0 ${W} ${H}" style="aspect-ratio:${W} / ${H}" role="img" aria-label="Score to par by hole, all players"><line x1="${pad}" x2="${W - pad}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="ll-srd-traj-zero"/>${lines}</svg><div class="ll-srd-legend">${legend}</div>`;
  }
  const _srdPlace = (n) => `${n}${(n % 100 >= 11 && n % 100 <= 13) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th")}`;
  // Tabs: a Notecard for the whole group + one tab per player. Players can have very different data (full shot GPS vs scorecard only).
  function _srdGroupBody(it, d, pars, holes, kpis) {
    const g = d.group;
    const st = it.stats || {};
    const hn = Math.max(holes, ...g.players.map((p) => (p.hole_scores || []).length), 0);
    const pl = g.players.map((p, i) => {
      const hs = Array.isArray(p.hole_scores) ? p.hole_scores : [];
      const dv = _srdDerive(hs, pars);
      const shots = (Array.isArray(p.shots) ? p.shots : []).filter((sh) => sh && !sh.is_practice);
      return { p, i, hs, dv, shots, total: Number(p.total || 0) || dv.total || 0, color: _SRD_COLORS[i % _SRD_COLORS.length], tag: p.has_gps ? `📍 ${p.shots_count || shots.length}` : "Card only", name: String(p.name || `Player ${i + 1}`) };
    });
    // Place among players who completed the same number of holes.
    const maxN = Math.max(...pl.map((x) => x.dv.n), 0);
    const ranked = pl.filter((x) => x.dv.n === maxN && x.total > 0).sort((a, b) => a.total - b.total);
    ranked.forEach((x) => { x.place = 1 + ranked.filter((y) => y.total < x.total).length; });
    const parTot = Array.from({ length: hn }, (_, i) => pars[i] || 3).reduce((a, b) => a + b, 0);
    const showSplit = hn >= 18;
    const sumPar = (a, b) => Array.from({ length: Math.max(0, Math.min(hn, b) - a) }, (_, k) => pars[a + k] || 3).reduce((x, y) => x + y, 0);
    const hdr = Array.from({ length: hn }, (_, i) => `<th>${i + 1}</th>`).join("") + (showSplit ? "<th>Out</th><th>In</th>" : "") + "<th>Tot</th><th>+/-</th>";
    const parRow = Array.from({ length: hn }, (_, i) => `<td class="ll-srd-par">${pars[i] || 3}</td>`).join("") + (showSplit ? `<td class="ll-srd-par">${sumPar(0, 9)}</td><td class="ll-srd-par">${sumPar(9, 18)}</td>` : "") + `<td class="ll-srd-par">${parTot}</td><td></td>`;
    const cardRows = pl.map((x) => {
      const sm = (a, b) => x.hs.slice(a, b).reduce((s2, v) => s2 + (v || 0), 0);
      return `<tr class="${x.p.is_author ? "ll-srd-me" : ""}"><td class="ll-srd-name"><span class="ll-srd-dot" style="background:${x.color}"></span>${_srdEsc(x.name)}</td>${Array.from({ length: hn }, (_, i) => { const v = x.hs[i] || 0; return `<td class="${_srdCls(v, pars[i] || 3)}">${v || "·"}</td>`; }).join("")}${showSplit ? `<td>${sm(0, 9) || "·"}</td><td>${sm(9, 18) || "·"}</td>` : ""}<td><strong>${x.total || ""}</strong></td><td>${x.dv.n ? _srdEsc(fmtDiff(x.dv.toPar)) : ""}</td></tr>`;
    }).join("");
    const standings = `<div class="ll-srd-scroll"><table class="ll-srd-tbl"><thead><tr><th class="ll-srd-name">Player</th><th>Place</th><th>Score</th><th>+/-</th><th>Ace</th><th>Bird</th><th>Par</th><th>Bog</th><th>Dbl+</th><th>OB</th><th>Data</th></tr></thead><tbody>${pl.map((x) => `<tr class="${x.p.is_author ? "ll-srd-me" : ""}"><td class="ll-srd-name"><span class="ll-srd-dot" style="background:${x.color}"></span>${_srdEsc(x.name)}</td><td>${x.place ? _srdEsc(_srdPlace(x.place)) : "·"}</td><td><strong>${x.total || "—"}</strong></td><td>${x.dv.n ? _srdEsc(fmtDiff(x.dv.toPar)) : "—"}</td><td>${x.dv.n ? x.dv.ace : "·"}</td><td>${x.dv.n ? x.dv.birdie + x.dv.eagle : "·"}</td><td>${x.dv.n ? x.dv.par : "·"}</td><td>${x.dv.n ? x.dv.bogey : "·"}</td><td>${x.dv.n ? x.dv.dbl : "·"}</td><td>${x.p.ob != null ? x.p.ob : "·"}</td><td>${_srdEsc(x.tag)}</td></tr>`).join("")}</tbody></table></div>`;
    const traj = _srdMultiTrajectory(pl.map((x) => ({ name: x.name, color: x.color, cum: x.dv.cum })), hn);
    const availability = pl.map((x) => `<strong>${_srdEsc(x.name)}</strong>: ${x.p.has_gps ? `${x.p.shots_count || x.shots.length} GPS throws` : (x.p.user_id ? "scorecard only (no GPS shared)" : "scorecard only (no LifeLedger account found)")}`).join(" · ");
    const notecard = `${kpis}<div class="ll-srd-sec">Players</div>${standings}<div class="ll-srd-sec">Scorecard</div><div class="ll-srd-scroll"><table class="ll-srd-tbl"><thead><tr><th class="ll-srd-name">Player</th>${hdr}</tr></thead><tbody><tr><td class="ll-srd-name ll-srd-par">Par</td>${parRow}</tr>${cardRows}</tbody></table></div>${traj ? `<div class="ll-srd-sec">Score to par, hole by hole</div>${traj}` : ""}<div class="ll-srd-note">📋 ${availability}. Tap a player's tab for their own stats${g.any_gps ? " and GPS map" : ""}.</div>${g.any_gps ? `<div class="ll-srd-sec">GPS Map · everyone's throws</div><div class="ll-srd-map" data-srd-map="all"></div>` : ""}`;
    const panels = pl.map((x) => {
      const sec = _srdPlayerSections(d, pars, x.hs, x.shots);
      const dv = x.dv;
      const box = (k, v) => `<div class="ll-srd-kpi"><span>${k}</span><strong>${_srdEsc(v)}</strong></div>`;
      const who = `<div class="ll-srd-who">${_srdEsc(x.p.avatar || "👤")} <strong>${_srdEsc(x.name)}</strong>${x.p.username ? `<span class="ll-srd-date">@${_srdEsc(x.p.username)}</span>` : ""}<span class="ll-srd-chip">${_srdEsc(x.tag)}</span></div>`;
      const kp = `<div class="ll-srd-kpis">${box("Score", x.total || "—")}${box("To Par", dv.n ? fmtDiff(dv.toPar) : "—")}${x.place ? box("Place", `${_srdPlace(x.place)} of ${ranked.length}`) : ""}${dv.n ? box("Birdies", dv.birdie + dv.eagle + dv.ace) : ""}${dv.n ? box("Pars", dv.par) : ""}${dv.n ? box("Bogeys+", dv.bogey + dv.dbl) : ""}${x.p.ob ? box("OB", x.p.ob) : ""}</div>`;
      const noHoles = !dv.n ? `<div class="ll-srd-note">Only the total score was shared for ${_srdEsc(x.name)}, not hole-by-hole scores.</div>` : "";
      const mapPart = x.p.has_gps
        ? `<div class="ll-srd-sec">GPS Map · ${_srdEsc(x.name)}'s throws</div><div class="ll-srd-map" data-srd-map="${x.i}"></div>`
        : `<div class="ll-srd-note">${_srdEsc(x.name)} only has a scorecard for this round: no GPS throws were shared${x.p.user_id ? " (they can turn on Share round detail and record shots)" : ""}.</div>`;
      return `<div class="ll-srd-panel" data-srd-panel="p${x.i}" hidden>${who}${kp}${noHoles}${sec.stats}${sec.dist}${sec.traj}${mapPart}${sec.shotStats}${sec.shotList}</div>`;
    }).join("");
    const tabs = `<div class="ll-srd-tabs" role="tablist"><button type="button" class="ll-srd-tab active" role="tab" data-srd-tab="nc">📋 Notecard</button>${pl.map((x) => `<button type="button" class="ll-srd-tab" role="tab" data-srd-tab="p${x.i}"><span class="ll-srd-dot" style="background:${x.color}"></span>${_srdEsc(x.name)}<em>${_srdEsc(x.tag)}</em></button>`).join("")}</div>`;
    return `${tabs}<div class="ll-srd-panel" data-srd-panel="nc">${notecard}</div>${panels}`;
  }
  // A short note above a member's Rounds list: when every round on their profile came from someone ELSE tagging them,
  // their own app has not published their own rounds yet (old app, or not opened since the update).
  function memberRoundsNote(rounds, member) {
    const m = member || {};
    const list = Array.isArray(rounds) ? rounds : [];
    const nm = _srdEsc(m.display_name || m.username || "This player");
    let when = "";
    if (m.updated_at) { const t = Date.parse(m.updated_at); if (Number.isFinite(t)) when = ` Last updated ${_srdEsc(new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }))}.`; }
    if (list.length && list.every((r) => r && Number(r.from_shared_tag_id || 0) > 0)) {
      return `<div class="ll-srd-note" style="margin-bottom:8px">⏳ ${nm} hasn't published their own rounds yet, so only rounds you played together show here. They need to open LifeLedger once (v12.10 or newer) and their games will appear.${when}</div>`;
    }
    return "";
  }

  /** Is this round (a shared `recent_rounds` entry or a feed item's `stats`) a partial round? */
  function isPartialRound(r) {
    if (!r) return false;
    if (r.is_partial === true || Number(r.is_partial || 0) === 1) return true;
    const ph = Number(r.played_holes || 0), hc = Number(r.holes_count || r.holes || 0);
    return ph > 0 && hc > 0 && ph < hc;
  }
  /** Same "Partial" label everywhere: `html: true` returns a badge, otherwise plain text like "Partial 10/18H". */
  function partialLabel(r, holes) {
    const ph = Number((r && r.played_holes) || 0), hc = Number(holes || (r && (r.holes_count || r.holes)) || 0);
    return ph > 0 && hc > 0 ? `Partial ${ph}/${hc}H` : "Partial";
  }

  function sharedItemDetailHtml(item) {
    const it = item || {};
    const a = it.author || {};
    const st = it.stats || {};
    const d = it.detail || null;
    const who = `${_srdEsc(a.avatar_emoji || "👤")} <strong>${_srdEsc(a.display_name || a.username || "Player")}</strong>`;
    const head = `<div class="ll-srd-head"><div class="ll-srd-who">${who}<span class="ll-srd-date">${_srdEsc(it.date || "")}</span></div><div class="ll-srd-title">${_srdEsc(it.title || "")}${isPartialRound(st) ? ` <span class="ll-srd-chip" title="Some holes were not played. Partial rounds never count in stats, records or boards.">${_srdEsc(partialLabel(st, st.holes))}</span>` : ""}</div>${it.subtitle ? `<div class="ll-srd-sub">${_srdEsc(it.subtitle)}</div>` : ""}</div>`;
    if (it.kind === "run") {
      const kv = (k, v) => (v == null || v === "" ? "" : `<div class="ll-srd-kpi"><span>${k}</span><strong>${_srdEsc(v)}</strong></div>`);
      return `<div class="ll-srd">${head}
        <div class="ll-srd-kpis">${kv("Distance", st.distance_mi != null ? `${st.distance_mi} mi` : "")}${kv("Time", st.duration_min != null ? `${st.duration_min} min` : "")}${kv("Pace", st.pace_str)}${kv("Elevation", st.elevation_ft != null ? `${st.elevation_ft} ft` : "")}${kv("Shoe", it.subtitle)}</div>
        <div class="ll-srd-note">🔒 Run routes are never shared — only these summary stats.</div></div>`;
    }
    if (it.kind === "workout") {
      const kv = (k, v) => (v == null || v === "" ? "" : `<div class="ll-srd-kpi"><span>${k}</span><strong>${_srdEsc(v)}</strong></div>`);
      return `<div class="ll-srd">${head}
        <div class="ll-srd-kpis">${kv("Type", it.subtitle)}${kv("Time", st.duration_min != null ? `${st.duration_min} min` : "")}${kv("Effort", st.effort != null ? `${st.effort}/10` : "")}</div>
        <div class="ll-srd-note">🔒 Only the type, time and effort are shared. Exercises, notes and body stats stay private.</div></div>`;
    }
    const diff = st.diff;
    const kpis = `<div class="ll-srd-kpis">
      <div class="ll-srd-kpi"><span>Score</span><strong>${_srdEsc(st.score != null ? st.score : "—")}</strong></div>
      <div class="ll-srd-kpi"><span>To Par</span><strong>${_srdEsc(fmtDiff(diff))}</strong></div>
      <div class="ll-srd-kpi"><span>Par</span><strong>${_srdEsc(st.par != null ? st.par : "—")}</strong></div>
      <div class="ll-srd-kpi"><span>Holes</span><strong>${_srdEsc(st.holes || 18)}</strong></div>
      <div class="ll-srd-kpi"><span>Birdies</span><strong>${_srdEsc(st.birdies || 0)}</strong></div>
      ${st.aces ? `<div class="ll-srd-kpi"><span>Aces</span><strong>${_srdEsc(st.aces)}</strong></div>` : ""}
    </div>`;
    if (!d) {
      return `<div class="ll-srd">${head}${kpis}<div class="ll-srd-note">${_srdEsc(a.display_name || a.username || "This player")} ${it.detail_state === "author_off" ? "turned off round detail, so only the score is visible. They can turn on <strong>Share round detail</strong> in Privacy." : "hasn't uploaded the scorecard &amp; GPS map for this round yet. It uploads automatically the next time they open LifeLedger (make sure it's updated to the latest version)."}</div></div>`;
    }
    const pars = Array.isArray(d.pars) ? d.pars : [];
    const holes = Math.max(pars.length, ...(d.scores || []).map((s) => (s.hole_scores || []).length), 0);
    const cls = (sc, par) => (!sc ? "" : sc === 1 ? "ll-srd-ace" : sc < par ? "ll-srd-bird" : sc === par ? "" : sc === par + 1 ? "ll-srd-bog" : "ll-srd-dbl");
    const hdr = Array.from({ length: holes }, (_, i) => `<th>${i + 1}</th>`).join("");
    const parRow = Array.from({ length: holes }, (_, i) => `<td class="ll-srd-par">${pars[i] || 3}</td>`).join("");
    const parTot = Array.from({ length: holes }, (_, i) => pars[i] || 3).reduce((x, y) => x + y, 0);
    const rows = (d.scores || []).map((sc) => `<tr class="${sc.is_me ? "ll-srd-me" : ""}"><td class="ll-srd-name">${_srdEsc(sc.name)}</td>${Array.from({ length: holes }, (_, i) => { const v = (sc.hole_scores || [])[i] || 0; return `<td class="${cls(v, pars[i] || 3)}">${v || "·"}</td>`; }).join("")}<td><strong>${sc.total || ""}</strong></td></tr>`).join("");
    const showSplit = holes >= 18;
    const hdr2 = hdr + (showSplit ? "<th>Out</th><th>In</th>" : "") + "<th>Tot</th><th>+/-</th>";
    const sumPar = (a, b) => Array.from({ length: Math.max(0, Math.min(holes, b) - a) }, (_, k) => pars[a + k] || 3).reduce((x, y) => x + y, 0);
    const parRow2 = parRow + (showSplit ? `<td class="ll-srd-par">${sumPar(0, 9)}</td><td class="ll-srd-par">${sumPar(9, 18)}</td>` : "") + `<td class="ll-srd-par">${parTot}</td><td></td>`;
    const rows2 = (d.scores || []).map((sc) => {
      const hs = sc.hole_scores || [];
      const sm = (a, b) => hs.slice(a, b).reduce((x, y) => x + (y || 0), 0);
      const played = hs.filter((v) => v > 0).length;
      const tot = sc.total || sm(0, 99);
      const diffP = played ? tot - Array.from({ length: holes }, (_, i) => (hs[i] > 0 ? (pars[i] || 3) : 0)).reduce((x, y) => x + y, 0) : null;
      return `<tr class="${sc.is_me ? "ll-srd-me" : ""}"><td class="ll-srd-name">${_srdEsc(sc.name)}</td>${Array.from({ length: holes }, (_, i) => { const v = hs[i] || 0; return `<td class="${cls(v, pars[i] || 3)}">${v || "·"}</td>`; }).join("")}${showSplit ? `<td>${sm(0, 9) || "·"}</td><td>${sm(9, 18) || "·"}</td>` : ""}<td><strong>${tot || ""}</strong></td><td>${diffP == null ? "" : _srdEsc(fmtDiff(diffP))}</td></tr>`;
    }).join("");
    const card = (d.scores || []).length ? `<div class="ll-srd-sec">Scorecard</div><div class="ll-srd-scroll"><table class="ll-srd-tbl"><thead><tr><th class="ll-srd-name">Player</th>${hdr2}</tr></thead><tbody><tr><td class="ll-srd-name ll-srd-par">Par</td>${parRow2}</tr>${rows2}</tbody></table></div>` : "";
    const shots = (d.shots || []).filter((sh) => !sh.is_practice);
    const map = sharedItemHasMap(it)
      ? `<div class="ll-srd-sec">GPS Map</div><div class="ll-srd-map" data-srd-map></div>`
      : `<div class="ll-srd-note">No GPS shots or pins were shared for this round.</div>`;
    // ── Round info chips ──
    const inf = d.info || {};
    const chips = [
      it.layout_name || it.subtitle ? `📍 ${_srdEsc(it.layout_name || it.subtitle)}` : "",
      `⛳ ${_srdEsc(st.holes || holes || 18)} holes • Par ${_srdEsc(st.par != null ? st.par : parTot)}`,
      inf.format && inf.format !== "singles" ? _srdEsc(_srdFmtLabel(inf.format)) : (st.is_scramble ? "🤝 Scramble" : ""),
      inf.weather ? `☁ ${_srdEsc(inf.weather)}` : "",
      inf.wind ? `🌬 Wind: ${_srdEsc(inf.wind)}` : "",
      inf.partial && !isPartialRound(st) ? "Partial round" : "",
    ].filter(Boolean);
    const info = `<div class="ll-srd-chips">${chips.map((c) => `<span class="ll-srd-chip">${c}</span>`).join("")}</div>`;
    // The scorecard & GPS came from a cardmate who recorded this same round (the author's own app never sent any).
    const cmNote = it.detail_from ? `<div class="ll-srd-note">📋 Scorecard &amp; GPS map from <strong>${_srdEsc(it.detail_from)}</strong>'s copy of this round. Shots on the map are ${_srdEsc(it.detail_from)}'s throws.</div>` : "";
    // Round App (Scorecard / GPS Map / Stats tabs). The classic popup below stays as the fallback if it is not loaded.
    if (global.LLRoundApp && typeof global.LLRoundApp.appHtml === "function") {
      try { return global.LLRoundApp.appHtml(it, { head, cmNote, info, kpis }); } catch (e) { try { console.warn("round app", e); } catch (_) {} }
    }
    if (d.group && Array.isArray(d.group.players) && d.group.players.length >= 2) {
      return `<div class="ll-srd" data-srd-group="1">${head}${info}${_srdGroupBody(it, d, pars, holes, kpis)}</div>`;
    }
    // ── Per-player breakdown (derived from the shared hole scores) ──
    const plist = (d.scores || []).map((sc) => ({ sc, dv: _srdDerive(sc.hole_scores || [], pars) }));
    const players = plist.length ? `<div class="ll-srd-sec">Players</div><div class="ll-srd-scroll"><table class="ll-srd-tbl"><thead><tr><th class="ll-srd-name">Player</th><th>Score</th><th>+/-</th><th>Ace</th><th>Bird</th><th>Par</th><th>Bog</th><th>Dbl+</th><th>OB</th></tr></thead><tbody>${plist.map(({ sc, dv }) => `<tr class="${sc.is_me ? "ll-srd-me" : ""}"><td class="ll-srd-name">${_srdEsc(sc.name)}</td><td><strong>${_srdEsc(sc.total || dv.total || "—")}</strong></td><td>${dv.n ? _srdEsc(fmtDiff(dv.toPar)) : "—"}</td><td>${dv.n ? dv.ace : "·"}</td><td>${dv.n ? dv.birdie + dv.eagle : "·"}</td><td>${dv.n ? dv.par : "·"}</td><td>${dv.n ? dv.bogey : "·"}</td><td>${dv.n ? dv.dbl : "·"}</td><td>${sc.ob != null ? sc.ob : "·"}</td></tr>`).join("")}</tbody></table></div>` : "";
    // ── Highlights, score breakdown, trajectory, shot analytics + shot list for the author ──
    const meP = plist.find((x) => x.sc.is_me) || plist[0] || null;
    const sec = _srdPlayerSections(d, pars, meP ? meP.sc.hole_scores || [] : [], shots);
    const { stats, dist, traj, shotStats, shotList } = sec;
    return `<div class="ll-srd">${head}${cmNote}${info}${kpis}${players}${card}${stats}${dist}${traj}${map}${shotStats}${shotList}</div>`;
  }
  // Your OWN round as a detail item (same shape the Social feed popup renders). No sharing filters apply:
  // it never leaves the device, so partial / excluded rounds and every stored field are included. Private notes are not part of it.
  function buildOwnRoundItem(rd, scoresForRound, coursesRaw) {
    if (!rd) return null;
    const cap = [];
    const scs = (Array.isArray(scoresForRound) ? scoresForRound : []).map((x) => ({ ...x, round_id: rd.id }));
    buildDiscGolfSummary([rd], scs, { share_dg_rounds: true, share_dg_round_detail: true, share_dg_round_players: true, _capture: cap }, coursesRaw || []);
    const e = cap[0];
    if (!e) return null;
    return {
      kind: "disc_golf_round",
      date: e.date,
      title: e.course_name,
      subtitle: e.layout,
      layout_name: e.layout,
      author: { display_name: "You", avatar_emoji: "🥏", is_self: true },
      stats: { holes: e.holes_count, score: e.total_score, par: e.par, diff: e.diff, aces: e.aces, birdies: e.birdies, is_scramble: e.is_scramble, is_partial: !!e.is_partial, played_holes: e.played_holes || 0 },
      players: e.players || [],
      detail: e.detail || null,
    };
  }
  // A round from someone else's profile (their shared `recent_rounds` entry) as the same item shape the feed popup renders.
  // `detail` is only present when they turned on round-detail sharing; without it the popup still shows the summary.
  /** The server builds feed keys as dg:{date}:{course[:24]}:{score}; building the same key here keeps kudos and comments in step. */
  function itemKeyForRound(e) {
    const course = Array.from(String((e && e.course_name) || "")).slice(0, 24).join("");
    return `dg:${(e && e.date) || ""}:${course}:${e && e.total_score != null ? e.total_score : 0}`;
  }
  function profileRoundItem(e, author) {
    if (!e) return null;
    const a = author || {};
    return {
      kind: "disc_golf_round",
      item_key: itemKeyForRound(e),
      date: e.date,
      title: e.course_name,
      subtitle: e.layout,
      layout_name: e.layout,
      author: { display_name: a.display_name || a.username || "Player", username: a.username, avatar_emoji: a.avatar_emoji || "👤", user_id: a.user_id },
      stats: { holes: e.holes_count, score: e.total_score, par: e.par, diff: e.diff, aces: e.aces, birdies: e.birdies, is_scramble: e.is_scramble, is_partial: !!e.is_partial, played_holes: e.played_holes || 0 },
      players: e.players || [],
      detail: e.detail || null,
      detail_state: e.detail_state || (e.detail ? "shared" : ""),
      detail_from: e.detail_from || "",
    };
  }
  /** "👏 3 · Hunter, Sam and 1 other" (or a gentle nudge when there are none yet). */
  function kudosText(k) {
    const c = Number((k && k.count) || 0);
    if (c <= 0) return "Be the first to give kudos";
    const names = ((k && k.names) || []).filter(Boolean).slice(0, 2);
    const rest = c - names.length;
    const who = names.length ? ` · ${names.join(", ")}${rest > 0 ? ` and ${rest} other${rest === 1 ? "" : "s"}` : ""}` : "";
    return `👏 ${c}${who}`;
  }

  function _saWhen(iso) {
    try { const d = new Date(iso); if (isNaN(d)) return ""; return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }); } catch (_) { return ""; }
  }

  /**
   * Kudos + comments block under a shared post (round, run or workout). Same code for desktop and mobile.
   * o.request(method, path, body) -> Promise<data> (throws Error with .message on failure), o.myUserId, o.focusComments.
   */
  async function mountSocialActions(rootEl, item, o) {
    const opt = o || {};
    if (!rootEl || !item || typeof opt.request !== "function") return null;
    const a = item.author || {};
    const tuid = Number(a.user_id || 0);
    const ik = String(item.item_key || "");
    if (!tuid || !ik) return null;
    const me = Number(opt.myUserId || 0);
    const mine = Boolean(a.is_self) || (me > 0 && me === tuid);
    const host = document.createElement("div");
    host.className = "ll-sa";
    rootEl.appendChild(host);
    const qs = `target_user_id=${tuid}&item_key=${encodeURIComponent(ik)}`;
    const st = {
      kudos: { count: Number(item.kudos && item.kudos.count || 0), mine: Boolean(item.kudos && item.kudos.mine), names: (item.kudos && item.kudos.names) || [] },
      allowKudos: item.allow_kudos !== false, allowComments: item.allow_comments !== false,
      comments: [], busy: false, err: "", loaded: false,
    };
    const paint = () => {
      const kudosBtn = mine
        ? ""
        : (st.allowKudos
          ? `<button type="button" class="ll-sa-kudos${st.kudos.mine ? " on" : ""}" data-sa-kudos aria-pressed="${st.kudos.mine}" ${st.busy ? "disabled" : ""}>👏 ${st.kudos.mine ? "Kudos given" : "Give kudos"}</button>`
          : `<span class="ll-sa-off">Kudos are turned off for this post</span>`);
      const line = (!mine && !st.allowKudos) ? "" : `<span class="ll-sa-who">${_srdEsc(kudosText(st.kudos))}</span>`;
      const list = st.comments.map((c) => {
        const canDel = me > 0 && (Number(c.author_user_id) === me || tuid === me);
        return `<div class="ll-sa-cmt"><span class="ll-sa-cav">${_srdEsc(c.avatar_emoji || "👤")}</span><div class="ll-sa-cbody"><div class="ll-sa-chead"><strong>${_srdEsc(c.display_name || c.username || "Player")}</strong><span>${_srdEsc(_saWhen(c.created_at))}</span>${canDel ? `<button type="button" class="ll-sa-del" data-sa-del="${Number(c.id)}" aria-label="Delete comment">✕</button>` : ""}</div><div class="ll-sa-ctext">${_srdEsc(c.body)}</div></div></div>`;
      }).join("");
      const form = st.allowComments || mine
        ? `<form class="ll-sa-form" data-sa-form><input type="text" maxlength="240" placeholder="Add a comment…" aria-label="Add a comment" autocomplete="off" /><button type="submit" ${st.busy ? "disabled" : ""}>Post</button></form>`
        : `<div class="ll-sa-off">Comments are turned off for this post</div>`;
      host.innerHTML = `<div class="ll-sa-bar">${kudosBtn}${line}</div>
        <div class="ll-sa-title">💬 Comments${st.comments.length ? ` (${st.comments.length})` : ""}</div>
        <div class="ll-sa-list">${list || (st.loaded && (st.allowComments || mine) ? `<div class="ll-sa-empty">No comments yet. Say something nice.</div>` : "")}</div>
        ${st.err ? `<div class="ll-sa-err">${_srdEsc(st.err)}</div>` : ""}${form}`;
      const kb = host.querySelector("[data-sa-kudos]");
      if (kb) kb.onclick = toggleKudos;
      const fm = host.querySelector("[data-sa-form]");
      if (fm) fm.onsubmit = postComment;
      host.querySelectorAll("[data-sa-del]").forEach((b) => { b.onclick = () => delComment(Number(b.dataset.saDel)); });
    };
    const fail = (e) => {
      const msg = String((e && e.message) || e || "Something went wrong");
      if (/turned off kudos/i.test(msg)) st.allowKudos = false;
      if (/turned off comments/i.test(msg)) st.allowComments = false;
      st.err = msg;
    };
    async function toggleKudos() {
      if (st.busy) return;
      const prev = { ...st.kudos, names: [...st.kudos.names] };
      st.busy = true; st.err = "";
      st.kudos.mine = !st.kudos.mine; st.kudos.count = Math.max(0, st.kudos.count + (st.kudos.mine ? 1 : -1)); // instant feedback
      paint();
      try {
        const r = await opt.request("POST", "/sync/v1/community/reactions", { target_user_id: tuid, item_key: ik, emoji: "👏" });
        if (r && typeof r.count === "number") st.kudos.count = r.count;
        if (r && typeof r.active === "boolean") st.kudos.mine = r.active;
        try { const k = await opt.request("GET", `/sync/v1/community/kudos?${qs}`); st.kudos.names = (k.kudos || []).slice(0, 3).map((x) => x.display_name || x.username); } catch (_) {}
      } catch (e) { st.kudos = prev; fail(e); }
      st.busy = false; paint();
      if (typeof opt.onChange === "function") { try { opt.onChange({ kudos: st.kudos, comments: st.comments.length }); } catch (_) {} }
    }
    async function reloadComments() {
      const r = await opt.request("GET", `/sync/v1/community/comments?${qs}`);
      st.comments = (r && r.comments) || [];
    }
    async function postComment(ev) {
      ev.preventDefault();
      const inp = host.querySelector("[data-sa-form] input");
      const txt = String((inp && inp.value) || "").trim();
      if (!txt || st.busy) return;
      st.busy = true; st.err = ""; paint();
      try {
        await opt.request("POST", "/sync/v1/community/comments", { target_user_id: tuid, item_key: ik, body: txt });
        await reloadComments();
      } catch (e) { fail(e); }
      st.busy = false; paint();
      if (typeof opt.onChange === "function") { try { opt.onChange({ kudos: st.kudos, comments: st.comments.length }); } catch (_) {} }
    }
    async function delComment(id) {
      if (!id || st.busy) return;
      st.busy = true; st.err = ""; paint();
      try { await opt.request("DELETE", `/sync/v1/community/comments/${id}`); await reloadComments(); } catch (e) { fail(e); }
      st.busy = false; paint();
      if (typeof opt.onChange === "function") { try { opt.onChange({ kudos: st.kudos, comments: st.comments.length }); } catch (_) {} }
    }
    paint();
    // Fresh numbers (the feed copy can be a minute old, and profile rounds have none at all).
    const [kr, cr] = await Promise.all([
      opt.request("GET", `/sync/v1/community/kudos?${qs}`).catch(() => null),
      opt.request("GET", `/sync/v1/community/comments?${qs}`).catch(() => null),
    ]);
    if (kr && Array.isArray(kr.kudos)) {
      st.kudos.count = kr.kudos.length;
      st.kudos.names = kr.kudos.slice(0, 3).map((x) => x.display_name || x.username);
      st.kudos.mine = me > 0 ? kr.kudos.some((x) => Number(x.user_id) === me) : st.kudos.mine;
    }
    if (cr && Array.isArray(cr.comments)) st.comments = cr.comments;
    st.loaded = true; paint();
    if (opt.focusComments) {
      const inp = host.querySelector("[data-sa-form] input");
      try { host.scrollIntoView({ block: "nearest" }); if (inp) inp.focus({ preventScroll: true }); } catch (_) {}
    }
    return host;
  }

  function mountSharedItemDetail(rootEl, item) {
    if (!rootEl || !item || !item.detail) return null;
    if (global.LLRoundApp && typeof global.LLRoundApp.mountApp === "function" && rootEl.querySelector && (rootEl.matches("[data-rc-app]") || rootEl.querySelector("[data-rc-app]"))) {
      try { return global.LLRoundApp.mountApp(rootEl, item); } catch (e) { try { console.warn("round app mount", e); } catch (_) {} return null; }
    }
    const MP = global.LifeLedgerMapPicker;
    const d = item.detail;
    const activePins = {};
    Object.keys(d.pins || {}).forEach((k) => { if (d.pins[k] && d.pins[k].active) activePins[k] = d.pins[k].active; });
    const mk = (host, shots) => MP.mountShotMap(host, {
      round: { course_name: item.title || "", date: item.date || "", holes_count: (d.pars || []).length || 18, active_pins_json: activePins, shot_log_json: shots },
      coursePins: d.pins || {},
      distUnit: d.unit || "ft",
      defaultShowShots: true,
      showAllPins: true,
      height: Math.min(460, Math.max(300, Math.round((global.innerHeight || 700) * 0.5))),
    });
    const g = d.group && Array.isArray(d.group.players) && d.group.players.length >= 2 ? d.group : null;
    if (!g) {
      const host = rootEl.querySelector("[data-srd-map]");
      if (!host || !MP || typeof MP.mountShotMap !== "function") return null;
      return mk(host, d.shots || []);
    }
    // Group round: tabs switch panels; each map mounts the first time its panel is shown (hidden panels have no size).
    const tagged = (p) => (Array.isArray(p.shots) ? p.shots : []).map((s) => ({ ...s, player_name: p.name }));
    const shotsFor = (key) => (key === "all" ? g.players.flatMap(tagged) : tagged(g.players[Number(key)] || {}));
    const mounted = new Set();
    let first = null;
    const show = (key) => {
      rootEl.querySelectorAll("[data-srd-tab]").forEach((b) => { const on = b.getAttribute("data-srd-tab") === key; b.classList.toggle("active", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
      rootEl.querySelectorAll("[data-srd-panel]").forEach((pn) => {
        const on = pn.getAttribute("data-srd-panel") === key;
        pn.hidden = !on;
        if (!on || !MP || typeof MP.mountShotMap !== "function") return;
        pn.querySelectorAll("[data-srd-map]").forEach((host) => {
          const mk2 = host.getAttribute("data-srd-map");
          if (mounted.has(host)) return;
          mounted.add(host);
          try { const h = mk(host, shotsFor(mk2)); if (!first) first = h; } catch (e) { console.warn("round map", e); }
        });
      });
    };
    rootEl.querySelectorAll("[data-srd-tab]").forEach((b) => b.addEventListener("click", () => show(b.getAttribute("data-srd-tab"))));
    show("nc");
    return first;
  }

  // ── Social friends vs local players ─────────────────────────────────────────────────────────────────────────────
  // A "Social friend" is a person linked to a real LifeLedger account (link store above). Everyone else on a card is a
  // local player and stays on this device. Auto-send only ever goes to friends who were picked/linked, never guessed
  // from a typed name (unless the user turns on "Guess friends from typed names").
  /** Names -> {member, how:"link", tier:0} for typed names that are ALREADY linked to a member in `members`. No guessing. */
  function matchLinkedOnly(names, members, ctx) {
    ctx = ctx || {};
    const my = Number(ctx.myUserId || 0);
    const pool = (members || []).filter((m) => m && Number(m.user_id) > 0 && !m.is_dummy && Number(m.user_id) !== my);
    const out = new Map();
    (names || []).forEach((nm) => {
      const n = String(nm || "").trim();
      if (!n || out.has(n)) return;
      if (ctx.me && isMe(n, ctx.me)) return;
      const lk = getLinkedMember(n, { fuzzy: false });
      if (!lk) return;
      const hit = pool.find((m) => Number(m.user_id) === Number(lk.user_id));
      if (hit) out.set(n, { member: hit, how: "link", tier: 0 });
    });
    return out;
  }
  /** Picked a Social member as a round player: link them (once) and return the name to put on the card. "" if not a real account. */
  function addSocialPlayer(member) {
    const uid = Number(member && member.user_id);
    if (!uid || uid <= 0 || member.is_dummy) return "";
    const ex = Object.values(_loadLinks()).find((e) => e && Number(e.user_id) === uid);
    const nm = String((ex && ex.player_name) || member.display_name || member.username || "").trim();
    if (!nm) return "";
    linkPlayer(nm, member);
    return nm;
  }
  /** Friends already linked on this device (real accounts only), for the "Social friends" group in player pickers. */
  function listSocialFriends() {
    const seen = new Set();
    return Object.values(_loadLinks())
      .filter((e) => e && Number(e.user_id) > 0 && !e.is_dummy && !seen.has(Number(e.user_id)) && seen.add(Number(e.user_id)))
      .map((e) => ({ user_id: Number(e.user_id), username: String(e.username || ""), display_name: String(e.display_name || e.username || ""), avatar_emoji: String(e.avatar_emoji || "👤"), name: String(e.player_name || e.display_name || e.username || "") }))
      .filter((f) => f.name)
      .sort((a, b) => a.display_name.localeCompare(b.display_name));
  }
  /** The friend a typed/known player name is linked to (real account), else null. */
  function socialFriendFor(name) {
    const lk = getLinkedMember(name, { fuzzy: false });
    return lk && Number(lk.user_id) > 0 && !lk.is_dummy ? lk : null;
  }

  // ── Auto-share a saved round with the friends on it ───────────────────────────────────────────────────────────────
  // rd: the saved round payload ({date, course_name, ..., scores:[{player_name,is_me,...}]}).
  // deps: { members, myUserId, me (meContext), send(payload) -> Promise<{ok, data?, error?}>,
  //         guess: true to ALSO guess members from typed names (default: only players already linked to an account),
  //         onFuzzy(info) -> Promise<boolean>   // optional (guess mode): called for loose matches; resolve false to cancel (Undo)
  //       }
  // Each non-me player is matched to a member by name: a saved link, the same name, a minor misspelling, "Hunter M",
  // or just "hunter" when only ONE member fits. The match is remembered as a link. Names that fit two members are returned
  // in `ambiguous` so the UI can ask once. Returns { sent:[@username], dup, failed:[{name,error}], unmatched:[names],
  // linked:[{name,username,user_id,how}], ambiguous:[{name, candidates}] }. Never throws.
  async function autoShareRound(rd, deps) {
    const out = { sent: [], dup: 0, failed: [], unmatched: [], linked: [], ambiguous: [] };
    try {
      const d = deps || {};
      const me = d.me || null;
      const members = (d.members || []).filter((m) => m && Number(m.user_id) && Number(m.user_id) !== Number(d.myUserId));
      const scores = Array.isArray(rd && rd.scores) ? rd.scores : [];
      const partOf = new Map(); // typed part -> the score row it came from
      scores.forEach((sc) => {
        if (!sc || sc.is_me) return;
        splitTeamNames(sc.player_name).forEach((part) => {
          const clean = String(part || "").trim();
          if (d.onlyName && clean !== d.onlyName) return;
          if (clean && !partOf.has(clean)) partOf.set(clean, sc);
        });
      });
      const guess = d.guess === true;
      const matches = guess
        ? matchPlayers(Array.from(partOf.keys()), members, { myUserId: d.myUserId, me })
        : matchLinkedOnly(Array.from(partOf.keys()), members, { myUserId: d.myUserId, me });
      const byUid = new Map(); // user_id -> {member, hitSc, name, how, tier}
      partOf.forEach((sc, part) => {
        if (me && isMe(part, me)) return;
        const r = matches.get(part);
        if (r && r.member) {
          const uid = Number(r.member.user_id);
          if (!byUid.has(uid)) byUid.set(uid, { member: r.member, hitSc: sc, name: part, how: r.how, tier: r.tier });
        } else if (r && r.ambiguous) {
          out.ambiguous.push({ name: part, candidates: r.ambiguous, score: sc });
        } else if (guess) {
          out.unmatched.push(part);
        } // not guessing: an unlinked name is a local player and is simply kept on this device
      });
      for (const [uid, hit] of byUid) {
        if (hit.tier >= 1) {
          // Not a saved link yet. A same-name match goes straight through; a guess (typo, "Hunter M", "hunter") waits behind
          // "Linked Hunter → @huntermerchant · Undo" so it can still be cancelled before anything is sent.
          let go = true;
          if (hit.tier >= 2 && typeof d.onFuzzy === "function") {
            try { go = (await d.onFuzzy({ name: hit.name, member: hit.member, how: hit.how, tier: hit.tier })) !== false; } catch (_) { go = true; }
          }
          if (!go) { out.unmatched.push(hit.name); continue; }
          try { linkPlayer(hit.name, hit.member); } catch (_) {}
          out.linked.push({ name: hit.name, username: hit.member.username, user_id: uid, how: hit.how });
        }
        const payload = {
          to_user_id: uid,
          recipient_player_name: hit.hitSc.player_name,
          date: rd.date, course_name: rd.course_name, layout: rd.layout || "Main 18",
          holes_count: rd.holes_count || 18, course_par: rd.course_par || 54,
          hole_pars: rd.hole_pars || "", active_pins_json: rd.active_pins_json || "{}",
          shot_log_json: rd.shot_log_json || "[]", weather: rd.weather || "", wind: rd.wind || "", notes: rd.notes || "",
          scores: scores.map((sc) => ({
            player_name: sc.player_name, is_me: sc.is_me ? 1 : 0, is_recipient: sc === hit.hitSc ? 1 : 0,
            total_score: Number(sc.total_score || 0), hole_scores: sc.hole_scores || "",
            aces: Number(sc.aces || 0), birdies: Number(sc.birdies || 0), pars: Number(sc.pars || 0),
            bogeys: Number(sc.bogeys || 0), doubles: Number(sc.doubles || 0), triples: Number(sc.triples || 0),
            fly_bogeys: Number(sc.fly_bogeys || 0), ob_strokes: Number(sc.ob_strokes || 0), notes: sc.notes || "",
          })),
        };
        try {
          const r = await d.send(payload);
          if (r && r.ok) out.sent.push("@" + String(hit.member.username || hit.name));
          else {
            const em = String((r && ((r.data && r.data.error) || r.error)) || "Rejected by server");
            if (/already (sent|shared)/i.test(em)) out.dup += 1; else out.failed.push({ name: hit.name, error: em });
          }
        } catch (err) {
          const em = String((err && err.message) || "Network error");
          if (/already (sent|shared)/i.test(em)) out.dup += 1; else out.failed.push({ name: hit.name, error: em });
        }
      }
    } catch (_) {}
    return out;
  }
  /** Send a saved round to ONE member the user picked from the "Who is this?" chooser (links the typed name too). */
  async function shareRoundToMember(rd, typedName, member, deps) {
    try {
      if (!rd || !member || !member.user_id) return { ok: false, error: "No member chosen" };
      try { linkPlayer(typedName, member); } catch (_) {}
      const res = await autoShareRound(rd, { ...(deps || {}), members: [member], onlyName: String(typedName || "").trim(), onFuzzy: null });
      return { ok: res.sent.length > 0 || res.dup > 0, res };
    } catch (err) { return { ok: false, error: String((err && err.message) || err) }; }
  }
  /** One short sentence about what autoShareRound did (empty string when nothing happened). */
  function autoShareSummary(r) {
    if (!r) return "";
    const parts = [];
    if (r.sent.length) parts.push(`Shared this round with ${r.sent.join(", ")}`);
    if (r.ambiguous && r.ambiguous.length) parts.push(`not sure who ${r.ambiguous.map((a) => a.name).join(", ")} is — tap to choose`);
    if (r.unmatched.length) parts.push(`${r.unmatched.join(", ")} ${r.unmatched.length === 1 ? "isn't" : "aren't"} on Social, so only you have ${r.unmatched.length === 1 ? "them" : "those"}`);
    if (r.failed.length) parts.push(`${r.failed.length} couldn't be sent`);
    return parts.join(" · ");
  }

  // ---------------------------------------------------------------------------------------------
  // courseSync: Disc Golf course pins & tees stay in step with the server copy (desktop + mobile).
  //  - the server copy is the latest; each device remembers the last server copy it saw ("base")
  //  - push only what YOU changed since that base (new pins/tees, moved ones, edited par/dist/note)
  //  - pull per item: if you have not changed it since the base, the server value wins
  //  - with no base yet (new device) the server wins conflicts and local-only items are added
  //  - after a push, the server's answer is final for the items just pushed (an admin's keep/revert sticks, nothing is re-sent forever)
  //  - a live ROUND works on its own copy (roundPins below): it only fills in from the course, and writes back at the finish prompt
  // ---------------------------------------------------------------------------------------------
  const CS_BASE_PREFIX = "ll_course_base_";
  const CS_JITTER_M = 3; // matches the server: smaller shifts are GPS noise, not a move

  function csParse(raw) {
    let o = raw;
    if (typeof raw === "string") { try { o = JSON.parse(raw || "{}"); } catch { o = {}; } }
    return o && typeof o === "object" ? o : {};
  }
  function csHasLL(o) { return !!o && typeof o === "object" && o.lat != null && o.lng != null && isFinite(Number(o.lat)) && isFinite(Number(o.lng)); }
  function csMeters(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (Number(b.lat) - Number(a.lat)) * rad, dLng = (Number(b.lng) - Number(a.lng)) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(Number(a.lat) * rad) * Math.cos(Number(b.lat) * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  /** Canonical shape: { "<hole>": { tee_lat, tee_lng, tees:{Name:{lat,lng,note}}, active_tee, active, source, pins:{A:{lat,lng,par,dist,note,par_set}} } } */
  function csCanon(raw) {
    const obj = csParse(raw), out = {};
    Object.keys(obj).forEach((hk) => {
      const hv = obj[hk];
      if (!hv || typeof hv !== "object") return;
      const e = { ...hv }, pm = {};
      ["pins", "positions"].forEach((k) => {
        if (hv[k] && typeof hv[k] === "object") Object.keys(hv[k]).forEach((pk) => { if (hv[k][pk] && typeof hv[k][pk] === "object") pm[String(pk)] = { ...(pm[String(pk)] || {}), ...hv[k][pk] }; });
      });
      delete e.positions;
      if (Object.keys(pm).length) e.pins = pm; else delete e.pins;
      if (hv.tees && typeof hv.tees === "object") {
        const tm = {};
        Object.keys(hv.tees).forEach((tk) => { if (hv.tees[tk] && typeof hv.tees[tk] === "object") tm[String(tk)] = { ...hv.tees[tk] }; });
        if (Object.keys(tm).length) e.tees = tm; else delete e.tees;
      }
      out[String(hk)] = e;
    });
    return out;
  }
  /** Flatten to addressable items: "h|pin|A", "h|tee|" (main tee), "h|tee|Name". */
  function csItems(raw) {
    const c = csCanon(raw), m = {};
    Object.keys(c).forEach((hk) => {
      const h = c[hk];
      if (h.tee_lat != null && h.tee_lng != null) m[`${hk}|tee|`] = { lat: Number(h.tee_lat), lng: Number(h.tee_lng) };
      Object.keys(h.tees || {}).forEach((tk) => { m[`${hk}|tee|${tk}`] = { ...h.tees[tk] }; });
      Object.keys(h.pins || {}).forEach((pk) => { m[`${hk}|pin|${pk}`] = { ...h.pins[pk] }; });
    });
    return m;
  }
  function csSame(a, b) {
    if (!a || !b) return false;
    if (csHasLL(a) !== csHasLL(b)) return false;
    if (csHasLL(a) && csMeters(a, b) > CS_JITTER_M) return false;
    // a missing value and the server's default for it (par 3, distance 0, no note) are the same thing
    const par = (x) => (Number(x) > 0 ? Number(x) : 3), dist = (x) => Math.round(Number(x) || 0), note = (x) => String(x == null ? "" : x).trim();
    return par(a.par) === par(b.par) && dist(a.dist) === dist(b.dist) && note(a.note) === note(b.note);
  }
  function csCount(raw) { return Object.values(csItems(raw)).filter(csHasLL).length; }

  /** The items you changed compared with `base` (or, with no base, the ones the server lacks). Returns a pins object. */
  function diffCourse(localRaw, baseRaw, serverRaw) {
    const L = csItems(localRaw);
    const ref = baseRaw ? csItems(baseRaw) : csItems(serverRaw || {});
    const out = {};
    Object.keys(L).forEach((k) => {
      const it = L[k];
      if (!csHasLL(it) && k.indexOf("|pin|") < 0) return;
      const r = ref[k];
      const changed = baseRaw ? !csSame(it, r) : !r || !csHasLL(r);
      if (!changed) return;
      const [hk, kind, key] = k.split("|");
      const h = out[hk] || (out[hk] = {});
      if (kind === "pin") { (h.pins || (h.pins = {}))[key] = it; }
      else if (key === "") { h.tee_lat = it.lat; h.tee_lng = it.lng; }
      else { (h.tees || (h.tees = {}))[key] = it; }
    });
    // active tee / pin selections are only filled in, never forced
    const lc = csCanon(localRaw);
    Object.keys(out).forEach((hk) => {
      if (lc[hk] && lc[hk].active_tee) out[hk].active_tee = lc[hk].active_tee;
      if (lc[hk] && lc[hk].active) out[hk].active = lc[hk].active;
    });
    return out;
  }
  /** Merge the server copy into the local pins. Returns { pins (object), changed (count) }.
   *  `force` (optional Set of item keys): items this device just pushed. The server has answered for them, so its copy wins even where
   *  this device changed them (an admin already decided that spot; the device must not keep re-sending its own). */
  function applyServerCourse(localRaw, serverRaw, baseRaw, force) {
    const local = csCanon(localRaw), server = csCanon(serverRaw);
    const LI = csItems(local), SI = csItems(server), BI = baseRaw ? csItems(baseRaw) : null;
    let changed = 0;
    Object.keys(SI).forEach((k) => {
      const s = SI[k], l = LI[k];
      if (!csHasLL(s) && k.indexOf("|pin|") < 0) return;
      let take = false;
      if (!l) take = true;
      else if (csSame(l, s)) take = false;
      else if (force && force.has(k)) take = true;      // I just pushed this: the server's answer is final
      else if (!BI) take = true;                        // no base: the server wins
      else take = csSame(l, BI[k]);                     // I did not touch it since the base: the server wins
      if (!take) return;
      const [hk, kind, key] = k.split("|");
      const h = local[hk] || (local[hk] = {});
      if (kind === "pin") { h.pins = h.pins || {}; h.pins[key] = { ...(h.pins[key] || {}), ...s }; }
      else if (key === "") { h.tee_lat = s.lat; h.tee_lng = s.lng; }
      else { h.tees = h.tees || {}; h.tees[key] = { ...(h.tees[key] || {}), ...s }; }
      changed++;
    });
    // things that are only ever filled in
    Object.keys(server).forEach((hk) => {
      const s = server[hk], h = local[hk] || (local[hk] = {});
      if (!h.active_tee && s.active_tee) { h.active_tee = s.active_tee; changed++; }
      if (!h.active && s.active) { h.active = s.active; changed++; }
      if (!h.source && s.source) h.source = s.source;
    });
    return { pins: local, changed };
  }

  /** Put only the `delta` items (from diffCourse) onto a course. Everything else on the course stays as it is, so a stale copy can never
   *  write old pins back over newer ones. Returns the pins object (canonical form). */
  function applyDelta(courseRaw, deltaRaw) {
    const course = csCanon(courseRaw), delta = csCanon(deltaRaw);
    Object.keys(delta).forEach((hk) => {
      const d = delta[hk], h = course[hk] || (course[hk] = {});
      if (d.tee_lat != null && d.tee_lng != null) { h.tee_lat = d.tee_lat; h.tee_lng = d.tee_lng; }
      Object.keys(d.tees || {}).forEach((tk) => { h.tees = h.tees || {}; h.tees[tk] = { ...(h.tees[tk] || {}), ...d.tees[tk] }; });
      Object.keys(d.pins || {}).forEach((pk) => { h.pins = h.pins || {}; h.pins[pk] = { ...(h.pins[pk] || {}), ...d.pins[pk] }; });
      // which pin / tee is in play is a choice a round makes for itself: it never flips the course's own default
      if (d.active_tee && !h.active_tee) h.active_tee = d.active_tee;
      if (d.active && !h.active) h.active = d.active;
    });
    return course;
  }

  // ---------------------------------------------------------------------------------------------
  // roundPins: a live ROUND's own copy of the course's pins & tees (phone). Pure functions on canonical pins objects.
  //  - a solo round never writes the course mid-round and never has its marks overwritten by it: fillFromCourse only fills gaps
  //  - `seen` = what the round has already taken from / given to the course; roundChanges() is what is still the round's own
  //  - a collab room shares marks live: everyone adds, only the room owner (leader) moves or picks (server enforces the same rule)
  // ---------------------------------------------------------------------------------------------
  function rpPut(obj, k, item) {
    const [hk, kind, key] = k.split("|");
    const h = obj[hk] || (obj[hk] = {});
    if (kind === "pin") { h.pins = h.pins || {}; h.pins[key] = { ...(h.pins[key] || {}), ...item }; }
    else if (key === "") { h.tee_lat = item.lat; h.tee_lng = item.lng; }
    else { h.tees = h.tees || {}; h.tees[key] = { ...(h.tees[key] || {}), ...item }; }
  }
  /** Add what the round lacks from the course: never moves anything the round already has a spot for. Returns { pins, seen, changed }. */
  function rpFillFromCourse(roundRaw, courseRaw, seenRaw) {
    const round = csCanon(roundRaw), course = csCanon(courseRaw), seen = csCanon(seenRaw);
    const RI = csItems(round), CI = csItems(course);
    let changed = 0;
    Object.keys(CI).forEach((k) => {
      const c = CI[k], r = RI[k];
      if (!csHasLL(c) || (r && csHasLL(r))) return;
      rpPut(round, k, r ? { ...c, ...r, lat: c.lat, lng: c.lng } : c);   // my own par / distance / note on that pin stay
      rpPut(seen, k, c);
      changed++;
    });
    Object.keys(course).forEach((hk) => {
      const c = course[hk], h = round[hk];
      if (!h) return;
      if (!h.active_tee && c.active_tee && (c.active_tee === "Main" || (h.tees && h.tees[c.active_tee]))) { h.active_tee = c.active_tee; changed++; }
      if (!h.active && c.active && h.pins && h.pins[c.active]) { h.active = c.active; changed++; }
    });
    return { pins: round, seen, changed };
  }
  /** What this round changed compared with `seen`: { list: [{hole, kind, key, action: added|moved|edited, feet}], delta (pins object) }. */
  function rpRoundChanges(roundRaw, seenRaw) {
    if (!seenRaw) return { list: [], delta: {} };   // no record of what the round started from: never guess, never push everything
    const RI = csItems(roundRaw), SI = csItems(seenRaw);
    const list = [];
    Object.keys(RI).forEach((k) => {
      const r = RI[k], s = SI[k];
      if (csSame(r, s)) return;
      const [hole, kind, key] = k.split("|");
      let action = "";
      if (csHasLL(r) && !(s && csHasLL(s))) action = "added";
      else if (csHasLL(r) && s && csHasLL(s) && csMeters(r, s) > CS_JITTER_M) action = "moved";
      else if (s) action = "edited";
      if (!action) return;
      list.push({ hole, kind: kind === "pin" ? "pin" : "tee", key, action, feet: action === "moved" ? Math.round(csMeters(r, s) * 3.28084) : 0 });
    });
    return { list, delta: diffCourse(roundRaw, seenRaw, null) };
  }
  /** Take the room's pins/tees into the round. Members: the room wins for what it has (the leader moved it or it was marked first),
   *  and the member's own additions stay until the room has them. Owner: my copy wins, the room only fills gaps.
   *  Returns { pins, seen, changed: [{hole, kind, key, what}] }: `what` = added|moved|active. Room items count as seen. */
  function rpApplyRoom(roundRaw, roomRaw, seenRaw, opts) {
    const owner = !!(opts && opts.isOwner);
    const round = csCanon(roundRaw), room = csCanon(roomRaw), seen = csCanon(seenRaw);
    const RI = csItems(round), MI = csItems(room);
    const changed = [];
    Object.keys(MI).forEach((k) => {
      const m = MI[k], r = RI[k];
      if (!csHasLL(m)) return;
      const have = r && csHasLL(r);
      if (have && (owner || csSame(r, m))) return;   // equal, or the owner's own copy wins. `seen` only ever advances for what CAME from the room
      const [hole, kind, key] = k.split("|");
      rpPut(round, k, have ? { ...r, ...m } : (r ? { ...m, ...r, lat: m.lat, lng: m.lng } : m));
      rpPut(seen, k, m);
      changed.push({ hole, kind: kind === "pin" ? "pin" : "tee", key, what: have ? "moved" : "added" });
    });
    Object.keys(room).forEach((hk) => {
      const m = room[hk], h = round[hk];
      if (!h) return;
      ["active", "active_tee"].forEach((f) => {
        if (!m[f] || h[f] === m[f]) return;
        const valid = f === "active" ? (h.pins && h.pins[m[f]]) : (m[f] === "Main" || (h.tees && h.tees[m[f]]));
        if (!valid || (owner && h[f])) return;     // the owner picks; everyone else follows the owner
        h[f] = m[f];
        changed.push({ hole: hk, kind: f === "active" ? "pin" : "tee", key: m[f], what: "active" });
      });
    });
    return { pins: round, seen, changed };
  }
  const roundPins = { fillFromCourse: rpFillFromCourse, roundChanges: rpRoundChanges, applyRoom: rpApplyRoom };

  function csKey(name, layout) { return `${String(name || "").trim().toLowerCase()}|${String(layout || "Main 18").trim().toLowerCase()}`; }
  function readBase(key) {
    try { const v = global.localStorage.getItem(CS_BASE_PREFIX + key); return v ? JSON.parse(v) : null; } catch { return null; }
  }
  function writeBase(key, pins) {
    try { global.localStorage.setItem(CS_BASE_PREFIX + key, JSON.stringify(csCanon(pins))); } catch {}
  }
  function csNorm(nm) {
    return String(nm || "").trim().toLowerCase().replace(/\b(disc\s*golf\s*course|disc\s*golf|dgc|course)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  }
  const CS_META = ["pin_config", "hole_pars", "hole_distances", "hole_labels", "location", "notes"];

  /**
   * Make a sync runner. adapter = {
   *   request(method, path, body) -> { ok, status, data },   // talks to /sync/v1/*
   *   getCourses() -> [local course],                         // active local courses
   *   reload(local) -> course|Promise<course>,                // optional: the course as it is right now (after the network calls)
   *   saveCourse(local, patch) -> void|Promise,               // apply fields (incl. hole_pins_json string)
   *   createCourse(fields) -> void|Promise,                   // a course that only the server had
   *   enabled() -> boolean,                                   // the user's "share my pins & tees" switch
   *   onChanged(n) }                                          // optional: something local changed
   */
  function createCourseSync(adapter) {
    let running = false, again = false, timer = null, lastRun = 0, lastResult = null, off = false;
    async function run(opts) {
      const force = !!(opts && opts.force);
      if (running) { again = true; return lastResult; }
      if (!force && Date.now() - lastRun < 8000) return lastResult;
      if (typeof adapter.enabled === "function" && !adapter.enabled()) return { skipped: "off" };
      running = true; lastRun = Date.now();
      const res = { pushed: 0, pulled: 0, created: 0, skipped: "" };
      try {
        const sr = await adapter.request("GET", "/sync/v1/community/courses");
        if (!sr || !sr.ok || !sr.data || sr.data.enabled === false || sr.data.auto_sync_courses === false) {
          res.skipped = "server-off"; lastResult = res; return res;
        }
        let shared = Array.isArray(sr.data.courses) ? sr.data.courses.slice() : [];
        const locals = (await adapter.getCourses()) || [];
        const used = new Set();
        let changedLocal = 0;
        for (const lc of locals) {
          if (!lc || !lc.name) continue;
          const lay = String(lc.layout || "Main 18").trim().toLowerCase(), nn = csNorm(lc.name);
          let sc = shared.find((x) => !used.has(x.id) && String(x.name || "").trim().toLowerCase() === String(lc.name).trim().toLowerCase() && String(x.layout || "Main 18").trim().toLowerCase() === lay)
            || shared.find((x) => !used.has(x.id) && csNorm(x.name) === nn && String(x.layout || "Main 18").trim().toLowerCase() === lay)
            || shared.find((x) => !used.has(x.id) && csNorm(x.name) === nn && Number(x.holes_count || 18) === Number(lc.holes_count || 18));
          if (sc) used.add(sc.id);
          const key = sc ? csKey(sc.name, sc.layout) : csKey(lc.name, lc.layout);
          const base = readBase(key);
          const lp = csCanon(lc.hole_pins_json);
          const delta = diffCourse(lp, base, sc ? sc.hole_pins : null);
          const fillMeta = {};
          if (!sc) CS_META.forEach((f) => { if (lc[f]) fillMeta[f] = lc[f]; });
          else CS_META.forEach((f) => { if (lc[f] && !String(sc[f] || "").trim()) fillMeta[f] = lc[f]; });
          const hasNew = Object.keys(delta).length > 0 || Object.keys(fillMeta).length > 0 || !sc;
          let pushedKeys = null;
          if (hasNew) {
            const body = {
              name: String(lc.name).trim(), layout: String(lc.layout || "Main 18").trim(),
              holes_count: Number(lc.holes_count || 18), course_par: Number(lc.course_par || 54),
              distance_unit: String(lc.distance_unit || "ft"),
              hole_notes_json: typeof lc.hole_notes_json === "string" ? lc.hole_notes_json : JSON.stringify(lc.hole_notes_json || {}),
              ...fillMeta, hole_pins_json: delta, auto: true, delta: true,
            };
            if (sc && !fillMeta.hole_pars) body.hole_pars = sc.hole_pars || "";
            const pr = await adapter.request("POST", "/sync/v1/community/courses", body);
            if (pr && pr.status === 403) { res.skipped = "forbidden"; break; }
            if (pr && pr.ok && pr.data && pr.data.course) {
              if (pr.data.skipped) { res.skipped = "server-off"; break; }
              res.pushed++;
              pushedKeys = new Set(Object.keys(csItems(delta)));
              sc = pr.data.course;
              if (typeof sc.hole_pins === "undefined") sc.hole_pins = csParse(sc.hole_pins_json);
              used.add(sc.id);
              if (!shared.some((x) => x.id === sc.id)) shared.push(sc);
            } else if (!sc) continue;
          }
          if (!sc) continue;
          const sp = csParse(sc.hole_pins != null ? sc.hole_pins : sc.hole_pins_json);
          // The network calls above took time: take the course as it is NOW, so a pin placed meanwhile is never written over.
          let cur = lc;
          if (typeof adapter.reload === "function") { try { cur = (await adapter.reload(lc)) || lc; } catch { cur = lc; } }
          const ap = applyServerCourse(csCanon(cur.hole_pins_json), sp, base, pushedKeys);
          const patch = {};
          if (ap.changed > 0) patch.hole_pins_json = JSON.stringify(ap.pins);
          CS_META.forEach((f) => { if (!String(cur[f] || "").trim() && String(sc[f] || "").trim()) patch[f] = sc[f]; });
          if ((!cur.hole_notes_json || cur.hole_notes_json === "{}") && sc.hole_notes_json && sc.hole_notes_json !== "{}") patch.hole_notes_json = sc.hole_notes_json;
          if (Object.keys(patch).length) { await adapter.saveCourse(cur, patch); res.pulled++; changedLocal++; }
          writeBase(key, sp);
        }
        // courses the server has that this device has never seen (a friend's new course, a preset someone mapped)
        for (const sc of shared) {
          if (!sc || !sc.name || used.has(sc.id)) continue;
          await adapter.createCourse({
            name: sc.name, layout: sc.layout || "Main 18", pin_config: sc.pin_config || "", holes_count: Number(sc.holes_count || 18),
            course_par: Number(sc.course_par || 54), hole_pars: sc.hole_pars || "", hole_distances: sc.hole_distances || "",
            hole_labels: sc.hole_labels || "", hole_notes_json: sc.hole_notes_json || "{}",
            hole_pins_json: JSON.stringify(csCanon(sc.hole_pins != null ? sc.hole_pins : sc.hole_pins_json)),
            distance_unit: sc.distance_unit || "ft", location: sc.location || "", notes: sc.notes || "",
          });
          writeBase(csKey(sc.name, sc.layout), sc.hole_pins != null ? sc.hole_pins : sc.hole_pins_json);
          res.created++; changedLocal++;
        }
        if (changedLocal && typeof adapter.onChanged === "function") adapter.onChanged(changedLocal, res);
      } catch (err) {
        res.error = String((err && err.message) || err);
      } finally {
        running = false; lastResult = res;
        if (again) { again = false; schedule(1500); }
      }
      return res;
    }
    function schedule(ms) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; run({ force: true }); }, ms == null ? 1500 : ms);
    }
    return { run, schedule, get lastResult() { return lastResult; } };
  }

  const courseSync = { diffCourse, applyServerCourse, applyDelta, readBase, writeBase, csKey, csCount, canon: csCanon, items: csItems, create: createCourseSync };

  global.LifeLedgerCommunity = {
    courseSync,
    roundPins,
    getLinks,
    autoShareRound,
    matchLinkedOnly,
    sentTagsForFeedItem,
    mountTakeBack,
    addSocialPlayer,
    listSocialFriends,
    socialFriendFor,
    hiddenParse, isHidden, setHidden,
    sharedTagsForRound, roundAddedFrom,
    autoShareSummary,
    shareRoundToMember,
    kudosText,
    mountSocialActions,
    itemKeyForRound,
    nameTier,
    matchMember,
    matchPlayers,
    meContext,
    isMe,
    feedCompanions,
    findMyScoreIndex,
    getLinkedMember,
    getLinkedMembersInEntry,
    isOtherRealSocial,
    memberSports,
    memberSportTabs,
    memberSportKpis,
    compareWorkouts,
    roundsWithMember,
    canonicalName,
    nameSimilarity,
    splitTeamNames,
    findFuzzyMatches,
    linkPlayer,
    linkPlayersBulk,
    unlinkPlayer,
    unlinkAllForUser,
    clearAllLinks,
    getLinkedPlayersForUser,
    buildDiscGolfBagSummary,
    buildDiscGolfSummary,
    buildDummyPlayerSummary,
    upgradeClaimedDummyLinks,
    autoLinkPlayers,
    buildRunningSummary,
    buildWellnessSummary,
    buildPublicSummary,
    compareBags,
    compareDiscGolf,
    compareRunning,
    fmtDiff,
    fmtPace,
    sharedItemDetailHtml,
    isPartialRound,
    partialLabel,
    memberRoundsNote,
    sharedItemHasMap,
    srd: { playerSections: _srdPlayerSections, hasMap: sharedItemHasMap, esc: _srdEsc },
    mountSharedItemDetail,
    buildOwnRoundItem,
    profileRoundItem,
    LINKS_KEY,
  };
})(window);
