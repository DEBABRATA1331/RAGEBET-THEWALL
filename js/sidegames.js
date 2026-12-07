// Last Bench side-game persistence & shared daily streak recording.
// NEVER touches rating, Match IQ, competitive titles, leaderboards, or seasons.
import { fb, docRef } from './firebase.js';
import { dayKey, streaks, loadProfile, saveUserPrefs } from './streak.js';
import { TASK_CONFIG } from './competitive-config.js';
import { ensureUserTasks, applyMatchToTasks } from './competitive.js';
import { SIDE_GAME_BADGES } from './sidegames-config.js';

const SG_LOCAL_KEY = (uid) => `rage.sidegames.${uid}`;

function readLocalStats(uid) {
  if (!uid) return {};
  try {
    return JSON.parse(localStorage.getItem(SG_LOCAL_KEY(uid)) || '{}') || {};
  } catch {
    return {};
  }
}

function writeLocalStats(uid, map) {
  if (!uid) return;
  try {
    localStorage.setItem(SG_LOCAL_KEY(uid), JSON.stringify(map));
  } catch {}
}

// Shared streak helper: updates only users/{uid}.days with source tag (never competitive fields).
export async function recordStreakDay(user, { won = false, source = 'main' } = {}) {
  if (!user) return null;
  const profile = await loadProfile(user);
  const k = dayKey();
  const prevDay = profile.days?.[k] || { g: 0, w: 0 };
  const prevSources = prevDay.sources && typeof prevDay.sources === 'object' ? prevDay.sources : {};
  const nextDays = {
    ...(profile.days || {}),
    [k]: {
      g: (prevDay.g || 0) + 1,
      w: (prevDay.w || 0) + (won ? 1 : 0),
      sources: {
        ...prevSources,
        [source]: (prevSources[source] || 0) + 1,
      },
    },
  };

  if (fb.ready && user.uid) {
    try {
      await fb.fs.setDoc(docRef('users', user.uid), { days: nextDays }, { merge: true });
    } catch {}
  }

  // Mirror days into local profile cache without touching rating/IQ/titles/season stats
  try {
    const compKey = `rage.comp.${user.uid}`;
    const cur = JSON.parse(localStorage.getItem(compKey) || '{}') || {};
    localStorage.setItem(compKey, JSON.stringify({ ...cur, days: nextDays }));
  } catch {}

  return streaks(nextDays);
}

// Record a finished Last Bench side game. Signed-out games return saved: false without writing anything.
export async function recordSideGameResult(user, { gameId, won = false, once = null } = {}) {
  if (!user || !user.uid || !gameId) {
    return { saved: false, reason: 'signed_out' };
  }
  const onceKey = once ? `rage.sg.once.${user.uid}.${once}` : null;
  if (onceKey) {
    try {
      if (localStorage.getItem(onceKey)) {
        const curStats = readLocalStats(user.uid)[gameId] || { played: 0, wins: 0, lastPlayed: 0 };
        return { saved: true, duplicate: true, stats: curStats };
      }
    } catch {}
  }

  const streak = await recordStreakDay(user, { won, source: gameId });
  const localMap = readLocalStats(user.uid);
  const curLocal = localMap[gameId] || { played: 0, wins: 0, lastPlayed: 0 };
  let basePlayed = curLocal.played || 0;
  let baseWins = curLocal.wins || 0;

  if (fb.ready) {
    try {
      const ref = fb.fs.doc(fb.db, 'sideGames', user.uid, 'games', gameId);
      const snap = await fb.fs.getDoc(ref);
      if (snap.exists()) {
        const d = snap.data();
        basePlayed = Math.max(basePlayed, d.played || 0);
        baseWins = Math.max(baseWins, d.wins || 0);
      }
      const nextStats = {
        played: basePlayed + 1,
        wins: baseWins + (won ? 1 : 0),
        lastPlayed: Date.now(),
      };
      await fb.fs.setDoc(ref, nextStats, { merge: true });
      localMap[gameId] = nextStats;
      writeLocalStats(user.uid, localMap);
      if (onceKey) try { localStorage.setItem(onceKey, '1'); } catch {}
      await advanceSideGameDailyTask(user);
      return { saved: true, stats: nextStats, streak };
    } catch {}
  }

  const fallbackStats = {
    played: basePlayed + 1,
    wins: baseWins + (won ? 1 : 0),
    lastPlayed: Date.now(),
  };
  localMap[gameId] = fallbackStats;
  writeLocalStats(user.uid, localMap);
  if (onceKey) try { localStorage.setItem(onceKey, '1'); } catch {}
  await advanceSideGameDailyTask(user);
  return { saved: true, stats: fallbackStats, streak };
}

// Advances at most the single "Play a Last Bench game" daily task locally if present.
async function advanceSideGameDailyTask(user) {
  try {
    const profile = await loadProfile(user);
    const tasks = ensureUserTasks(profile.userTasks, new Date(), TASK_CONFIG);
    const hasPendingSideTask = tasks.daily.some((t) => t.id === 'd_lastbench_1' && !t.done);
    if (!hasPendingSideTask) return;
    const res = applyMatchToTasks(tasks, { sideGame: true }, new Date(), TASK_CONFIG);
    const compKey = `rage.comp.${user.uid}`;
    const cur = JSON.parse(localStorage.getItem(compKey) || '{}') || {};
    localStorage.setItem(compKey, JSON.stringify({ ...cur, userTasks: res.userTasks }));
  } catch {}
}

export async function loadSideGameStats(user) {
  if (!user || !user.uid) return {};
  const map = { ...readLocalStats(user.uid) };
  if (fb.ready) {
    try {
      const col = fb.fs.collection(fb.db, 'sideGames', user.uid, 'games');
      const snap = await fb.fs.getDocs(col);
      snap.forEach((d) => {
        const data = d.data() || {};
        const prev = map[d.id] || { played: 0, wins: 0, lastPlayed: 0 };
        map[d.id] = {
          played: Math.max(prev.played || 0, data.played || 0),
          wins: Math.max(prev.wins || 0, data.wins || 0),
          lastPlayed: Math.max(prev.lastPlayed || 0, data.lastPlayed || 0),
        };
      });
    } catch {}
  }
  return map;
}

export function evaluateSideGameBadges(statsMap = {}) {
  return SIDE_GAME_BADGES.map((b) => {
    const st = statsMap[b.gameId] || { played: 0, wins: 0 };
    const val = b.metric === 'wins' ? (st.wins || 0) : (st.played || 0);
    return {
      ...b,
      progress: Math.min(b.target, val),
      unlocked: val >= b.target,
    };
  });
}

export async function toggleNotifyGame(user, profile, gameId) {
  const prev = Array.isArray(profile?.notify) ? profile.notify : [];
  const next = prev.includes(gameId) ? prev : [...prev, gameId];
  if (profile) profile.notify = next;
  await saveUserPrefs(user, { notify: next });
  return next;
}
