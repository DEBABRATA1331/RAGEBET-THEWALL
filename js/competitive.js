// Pure competitive engine: Elo (1v1, 4P/5P, Fair Play), Match IQ, Title Checker, Tasks, Leaderboards & Seasons.
import {
  createGame,
  applyMove,
  applyWall,
  skipTurn,
  legalMoves,
  legalWalls,
  playerDistance,
  wallsPlacedBy,
} from './engine.js';
import {
  RATING_CONFIG,
  FAIR_PLAY_CONFIG,
  IQ_CONFIG,
  TITLE_REGISTRY,
  TASK_CONFIG,
  LEADERBOARD_CONFIG,
  SEASONS_CONFIG,
} from './competitive-config.js';

// ---------------- Elo & Fair Play ----------------
export function getKFactor(player = {}, cfg = RATING_CONFIG) {
  const placementLeft = typeof player.placementLeft === 'number' ? player.placementLeft : cfg.placementGames;
  if (placementLeft > 0) return cfg.kPlacement;
  const seasonPlacementLeft = typeof player.seasonPlacementLeft === 'number' ? player.seasonPlacementLeft : 0;
  if (seasonPlacementLeft > 0) return cfg.kSeasonPlacement;
  const r = typeof player.rating === 'number' ? player.rating : cfg.startRating;
  if (r >= cfg.highRatingThreshold) return cfg.kHigh;
  return cfg.kNormal;
}

export function getSameOpponentMultiplier(priorToday = 0, fp = FAIR_PLAY_CONFIG) {
  if (priorToday < fp.sameOpponentFull) return 1;
  if (priorToday < fp.sameOpponentHalf) return 0.5;
  return 0;
}

export function calc1v1Elo(pA, pB, winnerIdx, opts = {}, cfg = RATING_CONFIG, fp = FAIR_PLAY_CONFIG) {
  const rA = typeof pA?.rating === 'number' ? pA.rating : cfg.startRating;
  const rB = typeof pB?.rating === 'number' ? pB.rating : cfg.startRating;

  if (opts.cancelledBeforeFirstMove) {
    return {
      newA: rA,
      newB: rB,
      deltaA: 0,
      deltaB: 0,
      kA: getKFactor(pA, cfg),
      kB: getKFactor(pB, cfg),
      cancelled: true,
    };
  }

  const kA = getKFactor(pA, cfg);
  const kB = getKFactor(pB, cfg);
  const mult = typeof opts.multiplier === 'number'
    ? opts.multiplier
    : getSameOpponentMultiplier(opts.sameOpponentPriorToday || 0, fp);

  const expA = 1 / (1 + 10 ** ((rB - rA) / 400));
  const expB = 1 - expA;
  const sA = winnerIdx === 0 ? 1 : 0;
  const sB = 1 - sA;

  const shortCap = opts.shortResign && (opts.totalTurns ?? Infinity) < fp.shortMatchMaxTurns;

  const computeSide = (rOld, k, s, exp) => {
    if (mult <= 0) return rOld;
    const raw = k * (s - exp) * mult;
    let delta = Math.round(raw);
    if (s === 1) {
      delta = Math.max(cfg.minWinDelta, delta);
      if (shortCap) delta = Math.min(delta, fp.shortMatchMaxGain);
    } else {
      delta = Math.min(cfg.maxLossDelta, delta);
    }
    return Math.max(cfg.floor, rOld + delta);
  };

  const newA = computeSide(rA, kA, sA, expA);
  const newB = computeSide(rB, kB, sB, expB);
  return {
    newA,
    newB,
    deltaA: newA - rA,
    deltaB: newB - rB,
    kA,
    kB,
    multiplier: mult,
  };
}

// Rank players at the end of a multiplayer (3P/4P/5P) match.
// leaveOrder: array of seat indices in the order they left/timed out (earliest first).
export function rankMultiplayerFinish(state, leaveOrder = []) {
  const n = state.n;
  const leaverRank = new Map();
  leaveOrder.forEach((seat, idx) => {
    if (!leaverRank.has(seat)) leaverRank.set(seat, idx);
  });

  const seats = Array.from({ length: n }, (_, p) => p);
  seats.sort((a, b) => {
    if (state.winner === a) return -1;
    if (state.winner === b) return 1;

    const aActive = !!state.active[a];
    const bActive = !!state.active[b];
    if (aActive !== bActive) return aActive ? -1 : 1;

    // Both inactive (left/timed out): earliest leaver lowest
    if (!aActive && !bActive) {
      const la = leaverRank.has(a) ? leaverRank.get(a) : -1;
      const lb = leaverRank.has(b) ? leaverRank.get(b) : -1;
      return lb - la;
    }

    // Both active: fewest steps to goal first, tie broken by fewer walls used
    const da = playerDistance(state, a);
    const db = playerDistance(state, b);
    if (da !== db) return da - db;
    return wallsPlacedBy(state, a) - wallsPlacedBy(state, b);
  });

  return seats;
}

// Pairwise multiplayer Elo by finishing order (`order[0]` = 1st place).
export function calcMultiplayerElo(players, order, opts = {}, cfg = RATING_CONFIG, fp = FAIR_PLAY_CONFIG) {
  const n = players.length;
  if (n < 2) return [];
  if (opts.cancelledBeforeFirstMove) {
    return players.map((p) => {
      const r = typeof p?.rating === 'number' ? p.rating : cfg.startRating;
      return { before: r, after: r, delta: 0, k: getKFactor(p, cfg) };
    });
  }

  const pos = new Array(n);
  order.forEach((seat, rankIdx) => { pos[seat] = rankIdx; });

  const mult = typeof opts.multiplier === 'number' ? opts.multiplier : 1;
  const shortCap = opts.shortResign && (opts.totalTurns ?? Infinity) < fp.shortMatchMaxTurns;
  const ks = players.map((p) => getKFactor(p, cfg));
  const ratings = players.map((p) => (typeof p?.rating === 'number' ? p.rating : cfg.startRating));
  const rawDeltas = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const sI = pos[i] < pos[j] ? 1 : 0;
      const sJ = 1 - sI;
      const expI = 1 / (1 + 10 ** ((ratings[j] - ratings[i]) / 400));
      const expJ = 1 - expI;
      rawDeltas[i] += (ks[i] / (n - 1)) * (sI - expI) * mult;
      rawDeltas[j] += (ks[j] / (n - 1)) * (sJ - expJ) * mult;
    }
  }

  return players.map((_, i) => {
    let delta = mult <= 0 ? 0 : Math.round(rawDeltas[i]);
    if (mult > 0 && pos[i] === 0) {
      delta = Math.max(cfg.minWinDelta, delta);
      if (shortCap) delta = Math.min(delta, fp.shortMatchMaxGain);
    }
    const after = Math.max(cfg.floor, ratings[i] + delta);
    return {
      before: ratings[i],
      after,
      delta: after - ratings[i],
      k: ks[i],
      place: pos[i] + 1,
    };
  });
}

// ---------------- Match IQ ----------------
export function scoreCandidateAction(state, action) {
  const p = state.turn;
  const next = action.type === 'move'
    ? applyMove(state, action.pawn ?? p, action.to)
    : applyWall(state, action.x, action.y, action.o);
  if (next.winner === p) return 1e6;
  const rivals = next.active.map((a, i) => (a && i !== p ? i : -1)).filter((i) => i >= 0);
  const minRival = rivals.length ? Math.min(...rivals.map((r) => playerDistance(next, r))) : 0;
  const own = playerDistance(next, p);
  return minRival - own;
}

export function iqLabel(iq, cfg = IQ_CONFIG) {
  for (const row of cfg.labels) {
    if (iq >= row.min) return row.label;
  }
  return 'Rage Mode';
}

export function gradeLoss(loss, cfg = IQ_CONFIG) {
  for (const row of cfg.grades) {
    if (loss <= row.maxLoss) return { grade: row.grade, points: row.points };
  }
  return { grade: 'Blunder', points: 0 };
}

export function computeMatchIQ(mode, moves = [], activeSeats = null, cfg = IQ_CONFIG) {
  let state = createGame(mode);
  if (Array.isArray(activeSeats)) {
    for (let s = 0; s < state.n; s++) {
      if (!activeSeats.includes(s)) state.active[s] = false;
    }
  }

  const perSeat = Array.from({ length: state.n }, () => ({
    sumPoints: 0,
    turnsScored: 0,
    counts: { Best: 0, Good: 0, Okay: 0, Mistake: 0, Blunder: 0 },
    bigWalls: 0,
    effectiveWalls: 0,
    maxWallImpact: 0,
  }));

  for (const act of moves) {
    if (state.winner >= 0) break;
    if (!act || act.type === 'skip') {
      state = skipTurn(state);
      continue;
    }
    const p = state.turn;
    const rivals = state.active.map((a, i) => (a && i !== p ? i : -1)).filter((i) => i >= 0);
    const legalMvs = legalMoves(state, p);
    const legalWls = legalWalls(state);
    const totalLegal = legalMvs.length + legalWls.length;

    if (totalLegal > 1) {
      let bestScore = -Infinity;
      for (const m of legalMvs) {
        const sc = scoreCandidateAction(state, { type: 'move', pawn: p, to: { c: m.c, r: m.r } });
        if (sc > bestScore) bestScore = sc;
      }
      for (const w of legalWls) {
        const sc = scoreCandidateAction(state, { type: 'wall', x: w.x, y: w.y, o: w.o });
        if (sc > bestScore) bestScore = sc;
      }

      const playedScore = scoreCandidateAction(state, act);
      const loss = Math.max(0, bestScore - playedScore);
      const { grade, points } = gradeLoss(loss, cfg);
      const st = perSeat[p];
      st.sumPoints += points;
      st.turnsScored++;
      st.counts[grade]++;
    }

    // Track wall impact for wall bonus (+3 per wall adding >= 3 steps, capped at +10) and tasks/titles
    if (act.type === 'wall' && rivals.length) {
      const beforeRivalDists = rivals.map((r) => playerDistance(state, r));
      const next = applyWall(state, act.x, act.y, act.o);
      let maxGain = 0;
      rivals.forEach((r, idx) => {
        const gain = playerDistance(next, r) - beforeRivalDists[idx];
        if (gain > maxGain) maxGain = gain;
      });
      const st = perSeat[p];
      if (maxGain >= 1) st.effectiveWalls++;
      if (maxGain > st.maxWallImpact) st.maxWallImpact = maxGain;
      if (maxGain >= cfg.wallBonusStepThreshold) st.bigWalls++;
      state = next;
    } else if (act.type === 'move') {
      state = applyMove(state, act.pawn ?? p, act.to);
    } else if (act.type === 'wall') {
      state = applyWall(state, act.x, act.y, act.o);
    }
  }

  return perSeat.map((st) => {
    const avg = st.turnsScored > 0 ? st.sumPoints / st.turnsScored : 100;
    const wallBonus = Math.min(cfg.wallBonusMax, st.bigWalls * cfg.wallBonusPerWall);
    const iq = Math.min(100, Math.max(0, Math.round(avg + wallBonus)));
    return {
      iq,
      label: iqLabel(iq, cfg),
      counts: st.counts,
      turnsScored: st.turnsScored,
      wallBonus,
      bigWalls: st.bigWalls,
      effectiveWalls: st.effectiveWalls,
      maxWallImpact: st.maxWallImpact,
    };
  });
}

// ---------------- Titles (data-driven registry) ----------------
export function getTitleValue(user = {}, ctx = {}, entry) {
  switch (entry.conditionType) {
    case 'games_played': return user.ratedGames || 0;
    case 'rated_wins': return user.wins || 0;
    case 'friend_matches': return user.friendMatches || 0;
    case 'tournaments_played': return user.tournamentsPlayed || 0;
    case 'tournament_wins': return user.tournamentWins || 0;
    case 'rating_reached': return Math.max(user.rating || 0, user.peakRating || 0);
    case 'season_rank': {
      const seasonDay = ctx.seasonDay ?? 1;
      const minDay = entry.minSeasonDay ?? 1;
      const rank = ctx.seasonRank ?? user.seasonRank ?? null;
      if (seasonDay < minDay || !rank) return { rank: null, ok: false, displayProgress: 0 };
      return { rank, ok: rank <= entry.target, displayProgress: rank <= entry.target ? entry.target : 0 };
    }
    case 'match_iq': return Math.max(user.bestIQ || 0, ctx.matchIQ || 0);
    case 'average_iq': {
      const minM = entry.minMatches ?? 20;
      return (user.iqMatches || 0) >= minM ? (user.avgIQ || 0) : 0;
    }
    case 'win_streak': return Math.max(user.bestWinStreak || 0, user.winStreak || 0);
    case 'daily_streak': return Math.max(user.best || 0, ctx.dailyStreak || 0);
    case 'wall_impact': return Math.max(user.maxWallImpact || 0, ctx.maxWallImpact || 0);
    default: return 0;
  }
}

export function evaluateTitles(user = {}, ctx = {}, registry = TITLE_REGISTRY) {
  const ownedMap = new Map((user.earnedTitles || []).map((t) => [t.id, t]));
  const newlyUnlocked = [];
  const items = [];
  const nowIso = new Date().toISOString().slice(0, 10);

  for (const entry of [...registry].sort((a, b) => a.order - b.order)) {
    const already = ownedMap.has(entry.id);
    const val = getTitleValue(user, ctx, entry);
    let unlocked = already;
    let progress = 0;

    if (entry.conditionType === 'season_rank') {
      progress = already ? entry.target : val.displayProgress;
      if (!already && val.ok) unlocked = true;
    } else {
      progress = Math.min(entry.target, Math.max(0, Number(val) || 0));
      if (!already && (Number(val) || 0) >= entry.target) unlocked = true;
    }

    if (unlocked && !already) {
      const rec = { id: entry.id, earnedAt: nowIso };
      ownedMap.set(entry.id, rec);
      newlyUnlocked.push({ ...entry, earnedAt: nowIso });
    }

    items.push({
      ...entry,
      unlocked,
      earnedAt: ownedMap.get(entry.id)?.earnedAt || null,
      progress: unlocked ? entry.target : progress,
    });
  }

  // Default worn title = highest-order earned title unless player picked one they own
  const earnedList = [...ownedMap.values()];
  const ownedIds = new Set(earnedList.map((e) => e.id));
  let wornTitle = user.wornTitle && ownedIds.has(user.wornTitle) ? user.wornTitle : null;
  if (!wornTitle && earnedList.length) {
    const highest = items.filter((i) => i.unlocked).sort((a, b) => b.order - a.order)[0];
    wornTitle = highest?.id || null;
  }

  return { earnedTitles: earnedList, newlyUnlocked, wornTitle, items };
}

// ---------------- Tasks ----------------
export function dayKeyLocal(d = new Date()) {
  return d.toLocaleDateString('en-CA');
}

export function weekKeyLocal(d = new Date()) {
  const copy = new Date(d);
  copy.setHours(12, 0, 0, 0);
  const day = copy.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day; // Monday start
  copy.setDate(copy.getDate() + diff);
  return dayKeyLocal(copy);
}

function pickRandom(pool, n) {
  const arr = [...pool];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, n).map((t) => ({ id: t.id, progress: 0, done: false }));
}

export function ensureUserTasks(existing = null, now = new Date(), cfg = TASK_CONFIG) {
  const dk = dayKeyLocal(now);
  const wk = weekKeyLocal(now);
  const out = existing ? JSON.parse(JSON.stringify(existing)) : {};
  if (!Array.isArray(out.daily) || out.dailyDate !== dk) {
    out.dailyDate = dk;
    out.daily = pickRandom(cfg.dailyPool, cfg.dailyCount);
  }
  if (!Array.isArray(out.weekly) || out.weeklyDate !== wk) {
    out.weeklyDate = wk;
    out.weekly = pickRandom(cfg.weeklyPool, cfg.weeklyCount);
  }
  return out;
}

export function applyMatchToTasks(existing, matchSummary = {}, now = new Date(), cfg = TASK_CONFIG) {
  const tasks = ensureUserTasks(existing, now, cfg);
  const poolMap = new Map([...cfg.dailyPool, ...cfg.weeklyPool].map((t) => [t.id, t]));
  const newlyCompleted = [];
  let xpGained = 0;

  const applyList = (list, defaultXp) => {
    for (const item of list) {
      if (item.done) continue;
      const def = poolMap.get(item.id);
      if (!def) continue;
      let delta = 0;
      let setMax = null;
      switch (def.conditionType) {
        case 'rated_games': delta = matchSummary.rated ? 1 : 0; break;
        case 'rated_wins': delta = matchSummary.rated && matchSummary.won ? 1 : 0; break;
        case 'effective_walls': delta = matchSummary.effectiveWalls || 0; break;
        case 'match_iq': setMax = matchSummary.matchIQ || 0; break;
        case 'friend_matches': delta = matchSummary.friend ? 1 : 0; break;
        case 'four_player_matches': delta = matchSummary.mode === 4 ? 1 : 0; break;
        case 'daily_streak': setMax = matchSummary.dailyStreak || 0; break;
        case 'tournaments_played': delta = matchSummary.tournament ? 1 : 0; break;
        case 'walls_left_finish': setMax = matchSummary.wallsLeft || 0; break;
        case 'side_game_played': delta = matchSummary.sideGame ? 1 : 0; break;
        default: break;
      }
      if (setMax !== null) {
        if (setMax >= def.target) item.progress = def.target;
        else item.progress = Math.max(item.progress || 0, setMax);
      } else {
        item.progress = Math.min(def.target, (item.progress || 0) + delta);
      }
      if (item.progress >= def.target) {
        item.done = true;
        const xp = def.xp ?? defaultXp;
        xpGained += xp;
        newlyCompleted.push({ ...def, xp });
      }
    }
  };

  applyList(tasks.daily, cfg.dailyXP);
  applyList(tasks.weekly, cfg.weeklyXP);
  return { userTasks: tasks, xpGained, newlyCompleted };
}

// ---------------- Leaderboard ----------------
export function buildLeaderboard(users = [], tab = 'season', opts = {}, cfg = LEADERBOARD_CONFIG) {
  const metric = (u) => {
    if (tab === 'alltime') return u.peakRating || u.rating || RATING_CONFIG.startRating;
    if (tab === 'iq') return u.seasonAvgIQ ?? u.avgIQ ?? 0;
    return u.rating ?? RATING_CONFIG.startRating;
  };

  const eligible = users.filter((u) => {
    if (!u || !u.uid) return false;
    if (tab === 'season' || tab === 'iq') return (u.seasonGames || 0) >= cfg.seasonMinMatches;
    if (tab === 'alltime') return (u.ratedGames || 0) >= cfg.allTimeMinMatches;
    if (tab === 'friends') {
      const fset = new Set(opts.friendUids || []);
      return u.uid === opts.myUid || fset.has(u.uid);
    }
    if (tab === 'location') {
      if (!opts.location || opts.location === 'India') return !!u.location;
      return u.location === opts.location;
    }
    return true;
  });

  eligible.sort((a, b) => {
    const diff = metric(b) - metric(a);
    if (diff !== 0) return diff;
    const winsDiff = (b.seasonWins || 0) - (a.seasonWins || 0);
    if (winsDiff !== 0) return winsDiff;
    return (a.ratingReachedAt || 0) - (b.ratingReachedAt || 0);
  });

  const prevSnap = opts.prevRanks || {};
  return eligible.map((u, idx) => {
    const rank = idx + 1;
    const prevRank = prevSnap[u.uid];
    const movement = typeof prevRank === 'number' ? prevRank - rank : 0;
    const games = tab === 'alltime' ? (u.ratedGames || 0) : (u.seasonGames || 0);
    const wins = tab === 'alltime' ? (u.wins || 0) : (u.seasonWins || 0);
    return {
      rank,
      uid: u.uid,
      name: u.name || 'Player',
      photo: u.photo || '',
      wornTitle: u.wornTitle || null,
      location: u.location || '',
      score: Math.round(metric(u)),
      games,
      winPct: games ? Math.round((wins / games) * 100) : 0,
      movement,
    };
  });
}

// ---------------- Seasons (IST: UTC+05:30) ----------------
export function getSeasonInfo(now = new Date(), cfg = SEASONS_CONFIG) {
  const istMs = now.getTime() + 19800 * 1000; // +5h30m
  const ist = new Date(istMs);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1; // 1..12
  const day = ist.getUTCDate();
  const rawNum = (year - cfg.epochYear) * 12 + (month - cfg.epochMonth) + 1;
  const number = Math.max(1, rawNum);
  const name = cfg.names[(number - 1) % cfg.names.length];

  const nextMonthStartUtcMs = Date.UTC(year, month, 1, 0, 0, 0) - 19800 * 1000;
  const msRemaining = Math.max(0, nextMonthStartUtcMs - now.getTime());
  const hoursTotal = Math.floor(msRemaining / 36e5);
  const daysLeft = Math.floor(hoursTotal / 24);
  const hoursLeft = hoursTotal % 24;
  const showCountdown = msRemaining <= cfg.countdownDays * 864e5;
  const countdownText = showCountdown ? `${daysLeft}d ${hoursLeft}h` : '';

  return {
    number,
    name,
    label: `Season ${number}: ${name}`,
    day,
    year,
    month,
    msRemaining,
    showCountdown,
    countdownText,
  };
}

export function softResetRating(r, cfg = RATING_CONFIG) {
  if (r <= cfg.softResetBase) return r;
  return Math.round(cfg.softResetBase + cfg.softResetKeep * (r - cfg.softResetBase));
}

export function applySeasonSwitch(users = [], prevSeason = { number: 1, name: 'Firewall' }, rCfg = RATING_CONFIG, lbCfg = LEADERBOARD_CONFIG) {
  const ranked = buildLeaderboard(users, 'season', {}, lbCfg);
  const rankMap = new Map(ranked.map((row) => [row.uid, row.rank]));

  return users.map((u) => {
    const ratingBefore = typeof u.rating === 'number' ? u.rating : rCfg.startRating;
    const ratingAfter = softResetRating(ratingBefore, rCfg);
    const finalRank = rankMap.get(u.uid) || null;

    const badges = new Set(u.badges || []);
    if (finalRank) {
      for (const cutoff of lbCfg.badgeCutoffs) {
        if (finalRank <= cutoff) badges.add(`S${prevSeason.number}_TOP_${cutoff}`);
      }
    }

    const recap = {
      seasonNumber: prevSeason.number,
      seasonName: prevSeason.name,
      peakRating: u.seasonPeakRating || ratingBefore,
      finalRating: ratingBefore,
      ratingAfterReset: ratingAfter,
      finalRank,
      bestIQ: u.seasonBestIQ || u.bestIQ || 0,
      avgIQ: u.seasonAvgIQ || 0,
      matches: u.seasonGames || 0,
      titlesEarned: (u.earnedTitles || []).map((t) => t.id),
      badgesAwarded: [...badges],
    };

    const history = [...(u.seasonHistory || []), {
      season: prevSeason.number,
      name: prevSeason.name,
      finalRating: ratingBefore,
      peakRating: recap.peakRating,
      finalRank,
      matches: recap.matches,
      avgIQ: recap.avgIQ,
    }];

    return {
      ...u,
      rating: ratingAfter,
      seasonPeakRating: ratingAfter,
      seasonPlacementLeft: rCfg.seasonPlacementGames,
      seasonGames: 0,
      seasonWins: 0,
      seasonAvgIQ: 0,
      seasonBestIQ: 0,
      seasonIQSum: 0,
      seasonIQCount: 0,
      xp: 0,
      seasonLevel: 1,
      badges: [...badges],
      earnedTitles: u.earnedTitles || [], // never removed
      seasonHistory: history,
      pendingSeasonRecap: recap,
    };
  });
}
