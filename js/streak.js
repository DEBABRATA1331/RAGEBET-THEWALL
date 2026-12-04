// Daily streak + stats + Elo rating. Firestore users/{uid} when online, localStorage in demo mode.
import { fb, docRef } from './firebase.js';

export const dayKey = (d = new Date()) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
const LOCAL = 'rage.profile';

const emptyProfile = (u) => ({
  name: u?.name || 'Player',
  photo: u?.photo || '',
  rating: 1000,
  games: 0,
  wins: 0,
  best: 0,
  days: {},
});

export async function loadProfile(user) {
  if (fb.ready && user) {
    const snap = await fb.fs.getDoc(docRef('users', user.uid));
    return snap.exists() ? { ...emptyProfile(user), ...snap.data() } : emptyProfile(user);
  }
  try { return { ...emptyProfile(user), ...JSON.parse(localStorage.getItem(LOCAL) || '{}') }; } catch { return emptyProfile(user); }
}

export async function getUserRating(uid) {
  if (!fb.ready || !uid) return 1000;
  try {
    const snap = await fb.fs.getDoc(docRef('users', uid));
    const r = snap.exists() ? snap.data().rating : null;
    return typeof r === 'number' ? r : 1000;
  } catch {
    return 1000;
  }
}

export async function ensureProfile(user) {
  if (!fb.ready || !user) return;
  const ref = docRef('users', user.uid);
  const snap = await fb.fs.getDoc(ref);
  const data = { name: user.name, photo: user.photo, lastSeen: Date.now() };
  if (!snap.exists() || typeof snap.data().rating !== 'number') {
    data.rating = 1000;
  }
  await fb.fs.setDoc(ref, data, { merge: true });
}

function bump(profile, won) {
  const k = dayKey();
  const day = profile.days[k] || { g: 0, w: 0 };
  profile.days[k] = { g: day.g + 1, w: day.w + (won ? 1 : 0) };
  profile.games = (profile.games || 0) + 1;
  profile.wins = (profile.wins || 0) + (won ? 1 : 0);
  profile.best = Math.max(profile.best || 0, streaks(profile.days).current);
  return profile;
}

// Call once per finished game. `once` is a unique id so a refresh never double-counts.
export async function recordResult(user, won, once, newRating = null) {
  const flag = 'rage.rec.' + once;
  if (once && localStorage.getItem(flag)) return;
  if (once) localStorage.setItem(flag, '1');
  if (fb.ready && user) {
    const ref = docRef('users', user.uid);
    await fb.fs.runTransaction(fb.db, async (tx) => {
      const snap = await tx.get(ref);
      const p = bump(snap.exists() ? { ...emptyProfile(user), ...snap.data() } : emptyProfile(user), won);
      const rating = typeof newRating === 'number' ? newRating : (typeof p.rating === 'number' ? p.rating : 1000);
      tx.set(ref, {
        name: user.name,
        photo: user.photo,
        rating,
        games: p.games,
        wins: p.wins,
        best: p.best,
        days: p.days,
      }, { merge: true });
    });
  } else {
    const p = bump(await loadProfile(user), won);
    if (typeof newRating === 'number') p.rating = newRating;
    localStorage.setItem(LOCAL, JSON.stringify(p));
  }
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
