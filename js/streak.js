// Daily streak, profile, Elo/IQ/title/task persistence & remote config loader.
import { fb, docRef } from './firebase.js';
import { GAME } from './config.js';
import {
  RATING_CONFIG,
  FAIR_PLAY_CONFIG,
  TITLE_REGISTRY,
  TASK_CONFIG,
  SEASONS_CONFIG,
} from './competitive-config.js';
import {
  evaluateTitles,
  ensureUserTasks,
  applyMatchToTasks,
  getSeasonInfo,
  dayKeyLocal,
} from './competitive.js';

export const dayKey = (d = new Date()) => dayKeyLocal(d);
const LOCAL = 'rage.profile';
const COMP_KEY = (uid) => `rage.comp.${uid || 'local'}`;

export function emptyProfile(u) {
  return {
    uid: u?.uid || 'local',
    name: u?.name || 'Player',
    photo: u?.photo || '',
    rating: RATING_CONFIG.startRating,
    peakRating: RATING_CONFIG.startRating,
    seasonPeakRating: RATING_CONFIG.startRating,
    ratedGames: 0,
    placementLeft: RATING_CONFIG.placementGames,
    seasonPlacementLeft: 0,
    seasonGames: 0,
    seasonWins: 0,
    games: 0,
    wins: 0,
    best: 0,
    friendMatches: 0,
    tournamentsPlayed: 0,
    tournamentWins: 0,
    avgIQ: 0,
    bestIQ: 0,
    iqMatches: 0,
    iqSum: 0,
    seasonAvgIQ: 0,
    seasonBestIQ: 0,
    seasonIQSum: 0,
    seasonIQCount: 0,
    maxWallImpact: 0,
    winStreak: 0,
    bestWinStreak: 0,
    wornTitle: null,
    earnedTitles: [],
    badges: [],
    xp: 0,
    seasonLevel: 1,
    location: '',
    friendUids: [],
    days: {},
    ratingHistory: [],
    seasonHistory: [],
    opponentHistory: {},
    leaveTimestamps: [],
    leaveBlockedUntil: 0,
    pendingSeasonRecap: null,
    seenSeasonRecap: 0,
    userTasks: null,
    notify: [],
  };
}

let cachedCfg = null;
export async function loadRemoteConfig(force = false) {
  if (cachedCfg && !force) return cachedCfg;
  const base = {
    ratingCfg: RATING_CONFIG,
    titleRegistry: TITLE_REGISTRY,
    taskCfg: TASK_CONFIG,
  };
  if (!fb.ready) { cachedCfg = base; return base; }
  try {
    const [rSnap, tSnap, tkSnap] = await Promise.all([
      fb.fs.getDoc(docRef('config', 'rating')),
      fb.fs.getDoc(docRef('config', 'titles')),
      fb.fs.getDoc(docRef('config', 'tasks')),
    ]);
    cachedCfg = {
      ratingCfg: rSnap.exists() ? { ...RATING_CONFIG, ...rSnap.data() } : RATING_CONFIG,
      titleRegistry: tSnap.exists() && Array.isArray(tSnap.data().list) ? tSnap.data().list : TITLE_REGISTRY,
      taskCfg: tkSnap.exists() ? { ...TASK_CONFIG, ...tkSnap.data() } : TASK_CONFIG,
    };
  } catch {
    cachedCfg = base;
  }
  return cachedCfg;
}

function readLocalComp(uid) {
  try { return JSON.parse(localStorage.getItem(COMP_KEY(uid)) || 'null'); } catch { return null; }
}

function writeLocalComp(uid, data) {
  try { localStorage.setItem(COMP_KEY(uid), JSON.stringify(data)); } catch {}
}

export async function loadProfile(user) {
  const { taskCfg } = await loadRemoteConfig();
  if (fb.ready && user) {
    const [snap, taskSnap] = await Promise.all([
      fb.fs.getDoc(docRef('users', user.uid)),
      fb.fs.getDoc(docRef('userTasks', user.uid)).catch(() => null),
    ]);
    let base = snap.exists() ? { ...emptyProfile(user), ...snap.data() } : emptyProfile(user);
    if (taskSnap && taskSnap.exists()) base.userTasks = taskSnap.data();
    // On Spark without Cloud Functions, merge locally tracked competitive fields when ahead
    if (!GAME.useCloudFunctions) {
      const local = readLocalComp(user.uid);
      if (local) {
        base = {
          ...base,
          ...local,
          name: base.name || local.name,
          photo: base.photo || local.photo,
          location: base.location || local.location,
          wornTitle: base.wornTitle ?? local.wornTitle,
          days: Object.keys(local.days || {}).length >= Object.keys(base.days || {}).length ? local.days : base.days,
        };
      }
    }
    base.userTasks = ensureUserTasks(base.userTasks, new Date(), taskCfg);
    return base;
  }
  let p = emptyProfile(user);
  try { p = { ...p, ...JSON.parse(localStorage.getItem(LOCAL) || '{}') }; } catch {}
  p.userTasks = ensureUserTasks(p.userTasks, new Date(), taskCfg);
  return p;
}

export async function getUserSnapshot(uid) {
  if (!fb.ready || !uid) return emptyProfile({ uid });
  try {
    const snap = await fb.fs.getDoc(docRef('users', uid));
    const local = !GAME.useCloudFunctions ? readLocalComp(uid) : null;
    const data = snap.exists() ? snap.data() : {};
    return { ...emptyProfile({ uid }), ...data, ...(local || {}) };
  } catch {
    return emptyProfile({ uid });
  }
}

export async function getUserRating(uid) {
  const u = await getUserSnapshot(uid);
  return typeof u.rating === 'number' ? u.rating : RATING_CONFIG.startRating;
}

export async function ensureProfile(user) {
  if (!fb.ready || !user) return;
  const ref = docRef('users', user.uid);
  const snap = await fb.fs.getDoc(ref);
  if (!snap.exists()) {
    await fb.fs.setDoc(ref, {
      name: user.name,
      photo: user.photo,
      rating: RATING_CONFIG.startRating,
      ratedGames: 0,
      wins: 0,
      xp: 0,
      earnedTitles: [],
      badges: [],
      lastSeen: Date.now(),
    });
  } else {
    await fb.fs.setDoc(ref, { name: user.name, photo: user.photo, lastSeen: Date.now() }, { merge: true });
  }
}

export async function saveUserPrefs(user, patch) {
  const allowed = {};
  for (const k of ['name', 'photo', 'location', 'wornTitle', 'seenSeasonRecap', 'lastSeen', 'notify']) {
    if (patch[k] !== undefined) allowed[k] = patch[k];
  }
  if (fb.ready && user) {
    try { await fb.fs.setDoc(docRef('users', user.uid), allowed, { merge: true }); } catch {}
  }
  if (user) {
    const cur = readLocalComp(user.uid) || {};
    writeLocalComp(user.uid, { ...cur, ...allowed });
  } else {
    try {
      const cur = JSON.parse(localStorage.getItem(LOCAL) || '{}');
      localStorage.setItem(LOCAL, JSON.stringify({ ...cur, ...allowed }));
    } catch {}
  }
}

function bumpStreak(profile, won, source = 'main') {
  const k = dayKey();
  const day = profile.days[k] || { g: 0, w: 0 };
  const prevSources = day.sources && typeof day.sources === 'object' ? day.sources : {};
  profile.days[k] = {
    g: day.g + 1,
    w: day.w + (won ? 1 : 0),
    sources: { ...prevSources, [source]: (prevSources[source] || 0) + 1 },
  };
  profile.games = (profile.games || 0) + 1;
  profile.best = Math.max(profile.best || 0, streaks(profile.days).current);
  return profile;
}

// Records match result (streak + competitive stats/IQ/titles/tasks when Cloud Functions are off).
export async function recordCompetitiveResult(user, summary) {
  const { once, won, rated, elo, iqObj, friend, tournament, mode, wallsLeft, opponentUids = [], leftEarly } = summary;
  const flag = 'rage.rec.' + once;
  if (once && localStorage.getItem(flag)) return null;
  if (once) localStorage.setItem(flag, '1');

  const { ratingCfg, titleRegistry, taskCfg } = await loadRemoteConfig();
  const season = getSeasonInfo(new Date(), SEASONS_CONFIG);
  const p = await loadProfile(user);
  bumpStreak(p, won);

  if (fb.ready && user) {
    // Client is always permitted to update its own streak days
    try { await fb.fs.setDoc(docRef('users', user.uid), { days: p.days }, { merge: true }); } catch {}
  }

  // If Cloud Functions wrote competitive state on server, re-read fresh profile and skip local mutation
  if (GAME.useCloudFunctions && fb.ready && user && (rated || summary.serverApplied)) {
    const fresh = await loadProfile(user);
    return {
      profile: fresh,
      newlyUnlocked: summary.newlyUnlocked || [],
      newlyCompletedTasks: summary.newlyCompletedTasks || [],
      xpGained: summary.xpGained || 0,
    };
  }

  const nowMs = Date.now();
  const today = dayKey();

  if (rated && elo && !elo.cancelled) {
    p.rating = elo.after;
    p.peakRating = Math.max(p.peakRating || ratingCfg.startRating, elo.after);
    p.seasonPeakRating = Math.max(p.seasonPeakRating || ratingCfg.startRating, elo.after);
    p.ratedGames = (p.ratedGames || 0) + 1;
    p.seasonGames = (p.seasonGames || 0) + 1;
    p.placementLeft = Math.max(0, (p.placementLeft ?? ratingCfg.placementGames) - 1);
    p.seasonPlacementLeft = Math.max(0, (p.seasonPlacementLeft || 0) - 1);
    if (won) {
      p.wins = (p.wins || 0) + 1;
      p.seasonWins = (p.seasonWins || 0) + 1;
      p.winStreak = (p.winStreak || 0) + 1;
      p.bestWinStreak = Math.max(p.bestWinStreak || 0, p.winStreak);
    } else {
      p.winStreak = 0;
    }
    if (friend) {
      p.friendMatches = (p.friendMatches || 0) + 1;
      const fset = new Set(p.friendUids || []);
      opponentUids.forEach((oid) => { if (oid && oid !== p.uid) fset.add(oid); });
      p.friendUids = [...fset];
    }
    if (tournament) p.tournamentsPlayed = (p.tournamentsPlayed || 0) + 1;
    p.ratingHistory = [...(p.ratingHistory || []).slice(-49), { t: nowMs, r: elo.after, matchId: once }];

    // Track same-opponent daily count for Fair Play
    const oppHist = { ...(p.opponentHistory || {}) };
    opponentUids.forEach((oid) => {
      if (!oid) return;
      const key = `${today}:${oid}`;
      oppHist[key] = (oppHist[key] || 0) + 1;
    });
    p.opponentHistory = oppHist;
  }

  if (leftEarly && rated) {
    const cutoff = nowMs - FAIR_PLAY_CONFIG.leavesWindowHours * 3600 * 1000;
    const recent = (p.leaveTimestamps || []).filter((ts) => ts >= cutoff);
    recent.push(nowMs);
    p.leaveTimestamps = recent;
    if (recent.length >= FAIR_PLAY_CONFIG.leavesLimit) {
      p.leaveBlockedUntil = nowMs + FAIR_PLAY_CONFIG.matchmakingBlockMinutes * 60 * 1000;
    }
  }

  if (iqObj) {
    p.iqMatches = (p.iqMatches || 0) + 1;
    p.iqSum = (p.iqSum || 0) + iqObj.iq;
    p.avgIQ = Math.round(p.iqSum / p.iqMatches);
    p.bestIQ = Math.max(p.bestIQ || 0, iqObj.iq);
    p.seasonIQCount = (p.seasonIQCount || 0) + 1;
    p.seasonIQSum = (p.seasonIQSum || 0) + iqObj.iq;
    p.seasonAvgIQ = Math.round(p.seasonIQSum / p.seasonIQCount);
    p.seasonBestIQ = Math.max(p.seasonBestIQ || 0, iqObj.iq);
    p.maxWallImpact = Math.max(p.maxWallImpact || 0, iqObj.maxWallImpact || 0);
  }

  const st = streaks(p.days);
  const taskRes = applyMatchToTasks(p.userTasks, {
    rated: !!rated && !elo?.cancelled,
    won: !!won,
    effectiveWalls: iqObj?.effectiveWalls || 0,
    matchIQ: iqObj?.iq || 0,
    friend: !!friend,
    mode,
    tournament: !!tournament,
    wallsLeft: wallsLeft ?? 0,
    dailyStreak: st.current,
  }, new Date(), taskCfg);

  p.userTasks = taskRes.userTasks;
  p.xp = (p.xp || 0) + taskRes.xpGained;
  p.seasonLevel = Math.floor(p.xp / taskCfg.xpPerLevel) + 1;

  const titleEval = evaluateTitles(p, {
    matchIQ: iqObj?.iq || 0,
    maxWallImpact: iqObj?.maxWallImpact || 0,
    dailyStreak: st.current,
    seasonDay: season.day,
  }, titleRegistry);
  p.earnedTitles = titleEval.earnedTitles;
  p.wornTitle = titleEval.wornTitle;

  if (user && fb.ready) {
    writeLocalComp(user.uid, p);
    // Sync wornTitle if newly auto-selected
    if (titleEval.wornTitle) {
      try { await fb.fs.setDoc(docRef('users', user.uid), { wornTitle: titleEval.wornTitle }, { merge: true }); } catch {}
    }
  } else {
    localStorage.setItem(LOCAL, JSON.stringify(p));
  }

  return {
    profile: p,
    newlyUnlocked: titleEval.newlyUnlocked,
    newlyCompletedTasks: taskRes.newlyCompleted,
    xpGained: taskRes.xpGained,
  };
}

export async function loadLeaderboardData(currentProfile) {
  const season = getSeasonInfo(new Date(), SEASONS_CONFIG);
  let users = [];
  let prevRanks = {};
  if (fb.ready) {
    try {
      const q = fb.fs.query(fb.fs.collection(fb.db, 'users'), fb.fs.limit(200));
      const [uSnap, lbSnap] = await Promise.all([
        fb.fs.getDocs(q),
        fb.fs.getDoc(docRef('leaderboards', `season_${season.number}`)).catch(() => null),
      ]);
      users = uSnap.docs.map((d) => ({ ...emptyProfile({ uid: d.id }), ...d.data(), uid: d.id }));
      if (lbSnap && lbSnap.exists()) prevRanks = lbSnap.data().ranks || {};
    } catch {}
  }
  if (currentProfile?.uid) {
    const idx = users.findIndex((u) => u.uid === currentProfile.uid);
    if (idx >= 0) users[idx] = { ...users[idx], ...currentProfile };
    else users.push(currentProfile);
  }
  return { users, prevRanks, season };
}

export function streaks(days = {}) {
  const played = (d) => (days[dayKey(d)]?.g || 0) > 0;
  const d = new Date();
  if (!played(d)) d.setDate(d.getDate() - 1); // today not played yet doesn't break the streak
  let current = 0;
  while (played(d)) { current++; d.setDate(d.getDate() - 1); }
  // best ever
  const keys = Object.keys(days).filter((k) => days[k].g > 0).sort();
  let best = 0, run = 0, prev = null;
  for (const k of keys) {
    const t = new Date(k + 'T12:00:00');
    run = prev && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return { current, best, playedToday: (days[dayKey()]?.g || 0) > 0 };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// GitHub-style heat map, weeks as columns, last `weeks` weeks ending today.
export function streakMapHTML(days = {}, weeks = 26) {
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const start = new Date(today);
  start.setDate(today.getDate() - (weeks - 1) * 7 - today.getDay());
  let cols = '', monthRow = '', lastMonth = -1;
  for (let w = 0; w < weeks; w++) {
    let cells = '';
    for (let dow = 0; dow < 7; dow++) {
      const d = new Date(start); d.setDate(start.getDate() + w * 7 + dow);
      if (dow === 0) {
        const m = d.getMonth();
        monthRow += `<span>${m !== lastMonth ? MONTHS[m] : ''}</span>`;
        lastMonth = m;
      }
      if (d > today) { cells += '<i class="cell future"></i>'; continue; }
      const k = dayKey(d), info = days[k];
      const g = info?.g || 0;
      const lvl = g === 0 ? 0 : g < 2 ? 1 : g < 4 ? 2 : g < 7 ? 3 : 4;
      const tip = `${d.toDateString()} · ${g} game${g === 1 ? '' : 's'}${info?.w ? `, ${info.w} win${info.w === 1 ? '' : 's'}` : ''}`;
      cells += `<i class="cell l${lvl}${k === dayKey() ? ' today' : ''}" title="${tip}"></i>`;
    }
    cols += `<div class="wk">${cells}</div>`;
  }
  return `<div class="smap"><div class="months">${monthRow}</div><div class="grid">${cols}</div>
    <div class="legend">Less <i class="cell l0"></i><i class="cell l1"></i><i class="cell l2"></i><i class="cell l3"></i><i class="cell l4"></i> More</div></div>`;
}
