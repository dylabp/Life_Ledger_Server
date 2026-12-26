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

  function _round1(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round(v * 10) / 10 : 0;
  }

  function _round2(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
  }

  function fmtDiff(d) {
    const n = Number(d);
    if (!Number.isFinite(n)) return "—";
    if (n === 0) return "E";
    return n > 0 ? `+${Math.round(n * 10) / 10}` : `${Math.round(n * 10) / 10}`;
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

  function getLinkedMember(playerName) {
    const k = _norm(playerName);
    if (!k) return null;
    const map = _loadLinks();
    return map[k] || null;
  }

  function linkPlayer(playerName, member) {
    const k = _norm(playerName);
    if (!k || !member || !member.user_id) return;
    const map = _loadLinks();
    map[k] = {
      user_id: Number(member.user_id),
      username: String(member.username || ""),
      display_name: String(member.display_name || member.username || ""),
      avatar_emoji: String(member.avatar_emoji || "👤"),
      player_name: String(playerName).trim(),
    };
    _saveLinks(map);
  }

  function unlinkPlayer(playerName) {
    const k = _norm(playerName);
    if (!k) return;
    const map = _loadLinks();
    delete map[k];
    _saveLinks(map);
  }

  function getLinkedPlayersForUser(userId) {
    const uid = Number(userId);
    const map = _loadLinks();
    return Object.values(map).filter((x) => x && Number(x.user_id) === uid).map((x) => x.player_name || x.display_name);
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

    return {
      rounds_count: normalized.length,
      avg_score: scoreCnt ? _round1(totScore / scoreCnt) : null,
      avg_diff: diffCnt ? _round1(totDiff / diffCnt) : null,
      best_score: bestScore,
      best_diff: bestDiff,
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
    linkPlayer,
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
