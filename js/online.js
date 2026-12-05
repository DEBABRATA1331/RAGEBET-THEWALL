// Online rooms, quick matchmaking & knockout tournaments on Firestore (with optional Cloud Functions).
// Every multiplayer match is rated — there is never a rated on/off switch.
import { fb, docRef, callFn } from './firebase.js';
import { GAME } from './config.js';
import { createGame, applyMove, applyWall, skipTurn, removePlayer, clone } from './engine.js';
import { RATING_CONFIG, FAIR_PLAY_CONFIG } from './competitive-config.js';
import {
  calc1v1Elo,
  rankMultiplayerFinish,
  calcMultiplayerElo,
  computeMatchIQ,
  getSameOpponentMultiplier,
  dayKeyLocal,
} from './competitive.js';
import { getUserSnapshot, loadRemoteConfig } from './streak.js';

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = (n = 5) => Array.from({ length: n }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
const me = (u, snap) => ({
  uid: u.uid,
  name: u.name,
  photo: u.photo || '',
  rating: typeof snap?.rating === 'number' ? snap.rating : RATING_CONFIG.startRating,
  placementLeft: typeof snap?.placementLeft === 'number' ? snap.placementLeft : RATING_CONFIG.placementGames,
  seasonPlacementLeft: snap?.seasonPlacementLeft || 0,
  wornTitle: snap?.wornTitle || null,
});
const now = () => Date.now();

// ---------------- rooms ----------------
export async function createRoom(user, mode, roomType = 'friend') {
  const snap = await getUserSnapshot(user.uid);
  for (let tries = 0; tries < 5; tries++) {
    const c = code();
    const ref = docRef('rooms', c);
    const ok = await fb.fs.runTransaction(fb.db, async (tx) => {
      if ((await tx.get(ref)).exists()) return false;
      tx.set(ref, {
        code: c, mode, roomType, status: 'lobby', host: user.uid,
        players: [me(user, snap)], playerIds: [user.uid],
        state: null, moves: [], leaveOrder: [], turnStartedAt: 0, createdAt: now(),
        tournament: null, match: -1, winnerUid: null, rematch: null,
        elo: null, iq: null, finishingOrder: null, endReason: null,
      });
      return true;
    });
    if (ok) return c;
  }
  throw new Error('Could not create a room, try again.');
}

export async function joinRoom(user, c) {
  c = c.trim().toUpperCase();
  const uSnap = await getUserSnapshot(user.uid);
  const ref = docRef('rooms', c);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('No room with code ' + c);
    const r = snap.data();
    if (r.playerIds.includes(user.uid)) return;
    if (r.status !== 'lobby') throw new Error('That game already started.');
    if (r.players.length >= r.mode) throw new Error('Room is full.');
    tx.update(ref, { players: [...r.players, me(user, uSnap)], playerIds: [...r.playerIds, user.uid] });
  });
  return c;
}

export async function leaveLobby(user, c) {
  const ref = docRef('rooms', c);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.status !== 'lobby') return;
    const players = r.players.filter((p) => p.uid !== user.uid);
    tx.update(ref, {
      players, playerIds: players.map((p) => p.uid),
      host: r.host === user.uid && players.length ? players[0].uid : r.host,
      status: players.length ? 'lobby' : 'done',
    });
  });
}

export async function startRoom(user, c) {
  const ref = docRef('rooms', c);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const r = (await tx.get(ref)).data();
    if (r.host !== user.uid) throw new Error('Only the host can start.');
    if (r.status !== 'lobby') return;
    if (r.players.length < 2) throw new Error('Need at least 2 players.');
    let s = createGame(r.mode);
    // empty seats in a 4P/5P room are removed from the board
    for (let seat = r.players.length; seat < r.mode; seat++) s = removePlayer(s, seat);
    s.turn = 0; s.lastAction = null; s.version = 0;
    tx.update(ref, { status: 'playing', state: s, moves: [], leaveOrder: [], turnStartedAt: now() });
  });
}

export function watch(col, c, cb, onErr) {
  return fb.fs.onSnapshot(docRef(col, c), (snap) => cb(snap.exists() ? snap.data() : null), onErr);
}

// action: {type:'move', pawn, to} | {type:'wall', x,y,o} | {type:'skip'} | {type:'leave'}
export async function act(user, c, action, expectVersion, profile = null) {
  if (GAME.useCloudFunctions) {
    return callFn('submitMove', { code: c, action, expectVersion });
  }

  const { ratingCfg } = await loadRemoteConfig();
  const ref = docRef('rooms', c);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    const r = snap.data();
    let tRef = null, t = null;
    if (r.tournament) { tRef = docRef('tournaments', r.tournament); t = (await tx.get(tRef)).data(); }
    if (r.status !== 'playing') throw new Error('Game is not running.');
    const s = r.state;
    if (expectVersion != null && s.version !== expectVersion) throw new Error('Board changed, try again.');
    const seat = r.playerIds.indexOf(user.uid);
    let next;
    let recordedAction = null;
    const leaveOrder = [...(r.leaveOrder || [])];
    let endReason = null;

    if (action.type === 'leave') {
      next = removePlayer(s, seat);
      if (!leaveOrder.includes(seat)) leaveOrder.push(seat);
      endReason = 'leave';
    } else if (action.type === 'skip') {
      const late = now() - r.turnStartedAt > (action.afterMs || 0);
      if (s.turn !== seat && !late) throw new Error('Too early to skip.');
      next = skipTurn(s);
      recordedAction = { type: 'skip' };
      if (next.winner >= 0) endReason = 'timeout';
    } else {
      if (s.turn !== seat) throw new Error('Not your turn.');
      next = action.type === 'move' ? applyMove(s, action.pawn, action.to) : applyWall(s, action.x, action.y, action.o);
      recordedAction = action.type === 'move'
        ? { type: 'move', pawn: action.pawn, to: action.to }
        : { type: 'wall', x: action.x, y: action.y, o: action.o };
      if (next.winner >= 0) endReason = 'goal';
    }

    const moves = recordedAction ? [...(r.moves || []), recordedAction] : (r.moves || []);
    const upd = { state: next, moves, leaveOrder };
    if (next.turn !== s.turn || action.type === 'skip') upd.turnStartedAt = now();

    if (next.winner >= 0) {
      const cancelledBeforeFirstMove = s.moveCount === 0 && (action.type === 'leave' || action.type === 'skip');
      const shortResign = !cancelledBeforeFirstMove && next.moveCount < FAIR_PLAY_CONFIG.shortMatchMaxTurns && action.type === 'leave';

      let multiplier = 1;
      if (r.mode === 2 && profile?.opponentHistory) {
        const oppUid = r.playerIds.find((u) => u !== user.uid);
        const prior = profile.opponentHistory[`${dayKeyLocal()}:${oppUid}`] || 0;
        multiplier = getSameOpponentMultiplier(prior, FAIR_PLAY_CONFIG);
      }

      const activeSeats = r.playerIds.map((_, i) => i);
      const iqBySeat = computeMatchIQ(r.mode, moves, activeSeats);
      const finishingOrder = r.mode === 2
        ? [next.winner, next.winner === 0 ? 1 : 0]
        : rankMultiplayerFinish(next, leaveOrder);

      let eloByUid = {};
      if (r.mode === 2 && r.players.length === 2) {
        const res = calc1v1Elo(r.players[0], r.players[1], next.winner === 0 ? 0 : 1, {
          cancelledBeforeFirstMove,
          shortResign,
          totalTurns: next.moveCount,
          multiplier,
        }, ratingCfg, FAIR_PLAY_CONFIG);
        eloByUid = {
          [r.playerIds[0]]: { before: r.players[0].rating ?? ratingCfg.startRating, after: res.newA, delta: res.deltaA, k: res.kA, cancelled: !!res.cancelled },
          [r.playerIds[1]]: { before: r.players[1].rating ?? ratingCfg.startRating, after: res.newB, delta: res.deltaB, k: res.kB, cancelled: !!res.cancelled },
        };
      } else {
        const resList = calcMultiplayerElo(r.players, finishingOrder, {
          cancelledBeforeFirstMove,
          shortResign,
          totalTurns: next.moveCount,
          multiplier,
        }, ratingCfg, FAIR_PLAY_CONFIG);
        r.playerIds.forEach((uid, idx) => { eloByUid[uid] = { ...resList[idx], cancelled: cancelledBeforeFirstMove }; });
      }

      upd.status = 'done';
      upd.winnerUid = r.playerIds[next.winner];
      upd.elo = eloByUid;
      upd.iq = iqBySeat;
      upd.finishingOrder = finishingOrder;
      upd.endReason = cancelledBeforeFirstMove ? 'cancelled' : (endReason || 'goal');
      if (t) advanceBracket(tx, tRef, t, r.match, upd.winnerUid);
    }
    tx.update(ref, upd);
  });
}

export async function rematch(user, c) {
  const ref = docRef('rooms', c);
  const r = (await fb.fs.getDoc(ref)).data();
  if (r.rematch) return joinRoom(user, r.rematch);
  const n = await createRoom(user, r.mode, r.roomType || 'friend');
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const cur = (await tx.get(ref)).data();
    if (!cur.rematch) tx.update(ref, { rematch: n });
  });
  const fresh = (await fb.fs.getDoc(ref)).data();
  return fresh.rematch === n ? n : joinRoom(user, fresh.rematch);
}

// ---------------- Quick Matchmaking (1v1, +-150 widening +50 every 10s up to +-400) ----------------
export function startMatchmaking(user, profile, onStatus, onMatched, onError) {
  if ((profile?.leaveBlockedUntil || 0) > now()) {
    const mins = Math.ceil((profile.leaveBlockedUntil - now()) / 60000);
    onError?.(`Matchmaking paused for ${mins}m due to repeated leaves.`);
    return () => {};
  }

  let stopped = false;
  const startedAt = now();
  const myRating = typeof profile?.rating === 'number' ? profile.rating : RATING_CONFIG.startRating;
  const myRef = docRef('matchmaking', user.uid);
  const queueCol = fb.fs.collection(fb.db, 'matchmaking');

  fb.fs.setDoc(myRef, {
    uid: user.uid,
    name: user.name,
    photo: user.photo || '',
    rating: myRating,
    createdAt: startedAt,
    roomCode: null,
  }).catch((e) => onError?.(e.message));

  const unsub = fb.fs.onSnapshot(myRef, async (snap) => {
    if (stopped || !snap.exists()) return;
    const d = snap.data();
    if (d.roomCode) {
      stopped = true;
      unsub();
      clearInterval(timer);
      try { await fb.fs.deleteDoc(myRef); } catch {}
      onMatched?.(d.roomCode);
    }
  });

  const timer = setInterval(async () => {
    if (stopped) return;
    const elapsedSec = (now() - startedAt) / 1000;
    const steps = Math.floor(elapsedSec / FAIR_PLAY_CONFIG.matchmakingWidenSeconds);
    const range = Math.min(
      FAIR_PLAY_CONFIG.matchmakingMaxRange,
      FAIR_PLAY_CONFIG.matchmakingStartRange + steps * FAIR_PLAY_CONFIG.matchmakingWidenStep,
    );
    onStatus?.({ elapsedSec: Math.floor(elapsedSec), range });

    try {
      const qSnap = await fb.fs.getDocs(fb.fs.query(queueCol, fb.fs.limit(20)));
      const candidates = [];
      qSnap.forEach((doc) => {
        const d = doc.data();
        if (d.uid !== user.uid && !d.roomCode && now() - (d.createdAt || 0) < 120000) {
          if (Math.abs((d.rating ?? myRating) - myRating) <= range) candidates.push(d);
        }
      });
      if (!candidates.length) return;
      candidates.sort((a, b) => Math.abs(a.rating - myRating) - Math.abs(b.rating - myRating));
      const partner = candidates[0];
      // Deterministic host: lower UID creates room
      if (user.uid < partner.uid) {
        const roomCode = await createRoom(user, 2, 'matchmaking');
        await Promise.all([
          fb.fs.setDoc(docRef('matchmaking', partner.uid), { roomCode }, { merge: true }),
          fb.fs.setDoc(myRef, { roomCode }, { merge: true }),
        ]);
      }
    } catch {}
  }, 2000);

  return async () => {
    if (stopped) return;
    stopped = true;
    unsub();
    clearInterval(timer);
    try { await fb.fs.deleteDoc(myRef); } catch {}
  };
}

// ---------------- tournaments ----------------
const offset = (size, round) => { let o = 0; for (let k = 0; k < round; k++) o += size / 2 ** (k + 1); return o; };

function checkTournamentEligibility(snap) {
  const finished = Math.max(snap?.ratedGames || 0, snap?.games || 0);
  if (finished < FAIR_PLAY_CONFIG.tournamentMinMatches) {
    throw new Error(`Finish ${FAIR_PLAY_CONFIG.tournamentMinMatches - finished} more match${FAIR_PLAY_CONFIG.tournamentMinMatches - finished === 1 ? '' : 'es'} before entering tournaments.`);
  }
}

export async function createTournament(user, name, cap) {
  const uSnap = await getUserSnapshot(user.uid);
  checkTournamentEligibility(uSnap);
  for (let tries = 0; tries < 5; tries++) {
    const c = code(6);
    const ref = docRef('tournaments', c);
    const ok = await fb.fs.runTransaction(fb.db, async (tx) => {
      if ((await tx.get(ref)).exists()) return false;
      tx.set(ref, {
        code: c, name: name || 'Rage Cup', cap, host: user.uid, status: 'lobby',
        players: [me(user, uSnap)], playerIds: [user.uid], matches: [], size: 0, rounds: 0,
        champion: null, createdAt: now(),
      });
      return true;
    });
    if (ok) return c;
  }
  throw new Error('Could not create a tournament.');
}

export async function joinTournament(user, c) {
  c = c.trim().toUpperCase();
  const uSnap = await getUserSnapshot(user.uid);
  checkTournamentEligibility(uSnap);
  const ref = docRef('tournaments', c);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('No tournament with code ' + c);
    const t = snap.data();
    if (t.playerIds.includes(user.uid)) return;
    if (t.status !== 'lobby') throw new Error('Tournament already started.');
    if (t.players.length >= t.cap) throw new Error('Tournament is full.');
    tx.update(ref, { players: [...t.players, me(user, uSnap)], playerIds: [...t.playerIds, user.uid] });
  });
  return c;
}

export async function startTournament(user, c) {
  const ref = docRef('tournaments', c);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const t = clone((await tx.get(ref)).data());
    if (t.host !== user.uid) throw new Error('Only the host can start.');
    if (t.status !== 'lobby') return;
    if (t.players.length < 2) throw new Error('Need at least 2 players.');
    const ids = [...t.playerIds].sort(() => Math.random() - 0.5);
    let size = 2; while (size < ids.length) size *= 2;
    t.size = size; t.rounds = Math.log2(size);
    t.matches = [];
    for (let r = 0; r < t.rounds; r++) for (let s = 0; s < size / 2 ** (r + 1); s++) t.matches.push({ round: r, slot: s, a: null, b: null, room: null, winner: null });
    // fill all "a" seats first so byes never meet each other
    ids.forEach((id, i) => { const half = size / 2; const m = t.matches[i % half]; if (i < half) m.a = id; else m.b = id; });
    t.status = 'running';
    const rooms = [];
    t.matches.filter((m) => m.round === 0).forEach((m) => {
      const idx = t.matches.indexOf(m);
      if (m.a && !m.b) resolveWinner(t, idx, m.a, rooms);
      else if (m.a && m.b) rooms.push(idx);
    });
    for (const idx of rooms) createMatchRoom(tx, t, idx);
    tx.update(ref, { size: t.size, rounds: t.rounds, matches: t.matches, status: t.status, champion: t.champion || null });
  });
}

// mutates t, pushes match indexes that now need a room
function resolveWinner(t, idx, uid, rooms) {
  const m = t.matches[idx];
  m.winner = uid;
  if (m.round === t.rounds - 1) { t.champion = uid; t.status = 'done'; return; }
  const nIdx = offset(t.size, m.round + 1) + Math.floor(m.slot / 2);
  const n = t.matches[nIdx];
  if (m.slot % 2 === 0) n.a = uid; else n.b = uid;
  if (n.a && n.b && !n.room) rooms.push(nIdx);
}

function createMatchRoom(tx, t, idx) {
  const m = t.matches[idx];
  const id = `${t.code}-${idx}`;
  m.room = id;
  const players = [m.a, m.b].map((u) => t.players.find((p) => p.uid === u));
  tx.set(docRef('rooms', id), {
    code: id, mode: 2, roomType: 'tournament', status: 'playing', host: m.a, players, playerIds: [m.a, m.b],
    state: createGame(2), moves: [], leaveOrder: [], turnStartedAt: now(), createdAt: now(),
    tournament: t.code, match: idx, winnerUid: null, rematch: null, elo: null, iq: null, finishingOrder: null, endReason: null,
  });
}

function advanceBracket(tx, tRef, tIn, idx, uid) {
  const t = clone(tIn);
  if (!t.matches[idx] || t.matches[idx].winner) return;
  const rooms = [];
  resolveWinner(t, idx, uid, rooms);
  for (const r of rooms) createMatchRoom(tx, t, r);
  tx.update(tRef, { matches: t.matches, status: t.status, champion: t.champion || null });
}
