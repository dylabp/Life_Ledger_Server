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
      if (global.localStorage) global.localStorage.setItem(LINKS_KEY, JSON.stringify(map));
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
    const ck = canonicalName(playerName);
    if (!ck || !member || !member.user_id) return;
    const map = _loadLinks();
    const existing = map[ck] || Object.values(map).find((x) => x && Number(x.user_id) === Number(member.user_id) && canonicalName(x.player_name) === ck) || null;
    const aliasSet = new Set(Array.isArray(existing && existing.aliases) ? existing.aliases.map((x) => String(x || "").trim()).filter(Boolean) : []);
    aliasSet.add(String(playerName).trim());
    if (Array.isArray(extraAliases)) {
      extraAliases.forEach((al) => {
        const t = String(al || "").trim();
        if (t) aliasSet.add(t);
      });
    }
    const entry = {
      user_id: Number(member.user_id),
      username: String(member.username || ""),
      display_name: String(member.display_name || member.username || ""),
      avatar_emoji: String(member.avatar_emoji || "👤"),
      player_name: String(playerName).trim(),
      aliases: Array.from(aliasSet),
    };
    map[ck] = entry;
    // Also remove any redundant old raw-key entry if different from canonical key
    const nk = _norm(playerName);
    if (nk && nk !== ck && map[nk]) delete map[nk];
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
      avatar_emoji: String(member.avatar_emoji || "👤"),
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
    delete map[nk];
    delete map[ck];
    Object.keys(map).forEach((k) => {
      const e = map[k];
      if (!e) return;
      if (canonicalName(e.player_name) === ck) { delete map[k]; return; }
      if (Array.isArray(e.aliases) && e.aliases.some((al) => canonicalName(al) === ck)) {
        e.aliases = e.aliases.filter((al) => canonicalName(al) !== ck);
      }
    });
    _saveLinks(map);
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

  function buildDiscGolfSummary(roundsRaw, scoresRaw) {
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
    const courseCounts = new Map();
    let totScore = 0;
    let totDiff = 0;
    let scoreCnt = 0;
    let diffCnt = 0;
    let bestScore = null;
    let bestDiff = null;
    let aces = 0;
    let birdies = 0;

    rounds.forEach((rd) => {
      if (!rd || Number(rd.exclude_from_stats || 0)) return;
      const rid = String(rd.id || "");
      const scList = Array.isArray(rd.scores) && rd.scores.length ? rd.scores : (scoresByRound.get(rid) || []);
      const me = scList.find((s) => s && (s.is_me === 1 || s.is_me === true || _norm(s.player_name) === "me" || _norm(s.player_name) === "you")) || scList[0] || null;
      const holes = Number(rd.holes_count || rd.holes || 18) || 18;
      let par = Number(rd.total_par || rd.par || 0);
      if (!par && rd.hole_pars) {
        par = String(rd.hole_pars).split(",").reduce((a, b) => a + (parseInt(b.trim(), 10) || 0), 0);
      }
      if (!par) par = holes * 3;
      const tScore = me && Number(me.total_score) > 0 ? Number(me.total_score) : (Number(rd.score || rd.total_score || 0) || 0);
      const diff = tScore > 0 ? (tScore - par) : null;
      const rAces = me ? Number(me.aces || 0) : Number(rd.aces || 0);
      const rBirdies = me ? Number(me.birdies || 0) : Number(rd.birdies || 0);
      const cName = String(rd.course_name || rd.course || "Unknown Course").trim();
      courseCounts.set(cName, (courseCounts.get(cName) || 0) + 1);
      aces += rAces;
      birdies += rBirdies;
      if (tScore > 0) {
        totScore += tScore;
        scoreCnt += 1;
        if (bestScore === null || tScore < bestScore) bestScore = tScore;
      }
      if (diff !== null) {
        totDiff += diff;
        diffCnt += 1;
        if (bestDiff === null || diff < bestDiff) bestDiff = diff;
      }
      normalized.push({
        date: String(rd.date || ""),
        course_name: cName.slice(0, 64),
        layout: String(rd.layout || "").slice(0, 40),
        holes_count: holes,
        par,
        total_score: tScore,
        diff,
        aces: rAces,
        birdies: rBirdies,
        players: scList.map((s) => String((s && s.player_name) || "").trim()).filter(Boolean).slice(0, 8),
      });
    });

    normalized.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    let favCourse = "";
    let favCnt = 0;
    courseCounts.forEach((cnt, name) => {
      if (cnt > favCnt) { favCnt = cnt; favCourse = name; }
    });

    const std18 = normalized.filter((r) => r.holes_count === 18);
    const non18 = normalized.filter((r) => r.holes_count !== 18);
    const basis = std18.length ? std18 : normalized;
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
    return {
      rounds_count: normalized.length,
      rounds_18_count: std18.length,
      non_18_count: non18.length,
      avg_score: bScCnt ? _round1(bTotSc / bScCnt) : null,
      avg_diff: bDfCnt ? _round1(bTotDf / bDfCnt) : null,
      best_score: bBestSc,
      best_diff: bBestDf,
      aces,
      birdies,
      favorite_course: favCourse.slice(0, 64),
      recent_rounds: normalized.slice(0, 30),
    };
  }

  function buildRunningSummary(runsRaw) {
    const runs = Array.isArray(runsRaw) ? runsRaw : [];
    let totalMi = 0;
    let totalSec = 0;
    let longest = 0;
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
      recent.push({
        date: String(r.date || ""),
        distance_mi: _round2(mi),
        duration_min: _round1(durMin),
        pace_str: mi > 0 && sec > 0 ? fmtPace(sec / mi) : "—",
      });
    });
    recent.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const avgPaceSec = totalMi > 0 && totalSec > 0 ? (totalSec / totalMi) : 0;
    return {
      runs_count: runs.length,
      total_miles: _round1(totalMi),
      longest_run_mi: _round2(longest),
      avg_pace_sec: Math.round(avgPaceSec),
      avg_pace_str: avgPaceSec > 0 ? fmtPace(avgPaceSec) : "—",
      recent_runs: recent.slice(0, 20),
    };
  }

  function buildWellnessSummary(workoutsRaw) {
    const workouts = Array.isArray(workoutsRaw) ? workoutsRaw : [];
    const now = new Date();
    const cut30 = new Date(now.getTime() - 30 * 86400000).toISOString().slice(0, 10);
    const days = new Set();
    let w30 = 0;
    workouts.forEach((w) => {
      if (!w || !w.date) return;
      const d = String(w.date).slice(0, 10);
      days.add(d);
      if (d >= cut30) w30 += 1;
    });
    let streak = 0;
    for (let i = 0; i < 365; i++) {
      const iso = new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10);
      if (days.has(iso)) streak += 1;
      else if (i > 0) break;
    }
    return {
      workouts_total: workouts.length,
      workouts_30d: w30,
      active_streak_days: streak,
    };
  }

  function buildPublicSummary(records, opts) {
    const r = records || {};
    const o = opts || {};
    const out = {};
    if (o.share_disc_golf) {
      out.disc_golf = buildDiscGolfSummary(r.disc_golf_rounds, r.disc_golf_scores);
    }
    if (o.share_running) {
      out.running = buildRunningSummary(r.runs);
    }
    if (o.share_wellness) {
      out.wellness = buildWellnessSummary(r.workouts);
    }
    return out;
  }

  function compareDiscGolf(mySum, theirSum) {
    const a = (mySum && mySum.disc_golf) || {};
    const b = (theirSum && theirSum.disc_golf) || {};
    const aRounds = Array.isArray(a.recent_rounds) ? a.recent_rounds : [];
    const bRounds = Array.isArray(b.recent_rounds) ? b.recent_rounds : [];
    const avgByCourse = (arr) => {
      const m = new Map();
      arr.forEach((rd) => {
        if (!rd || !rd.course_name || rd.diff == null) return;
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

  global.LifeLedgerCommunity = {
    getLinks,
    getLinkedMember,
    getLinkedMembersInEntry,
    canonicalName,
    nameSimilarity,
    splitTeamNames,
    findFuzzyMatches,
    linkPlayer,
    linkPlayersBulk,
    unlinkPlayer,
    getLinkedPlayersForUser,
    buildDiscGolfSummary,
    buildRunningSummary,
    buildWellnessSummary,
    buildPublicSummary,
    compareDiscGolf,
    compareRunning,
    fmtDiff,
    fmtPace,
    LINKS_KEY,
  };
})(window);
