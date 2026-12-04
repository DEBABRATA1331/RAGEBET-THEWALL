// Online rooms + knockout tournaments on Firestore.
// Every move runs through a transaction that re-validates it with the shared engine,
// so two clients can't both act on the same turn.
import { fb, docRef } from './firebase.js';
import { createGame, applyMove, applyWall, skipTurn, removePlayer, calcElo, clone } from './engine.js';
import { getUserRating } from './streak.js';

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = (n = 5) => Array.from({ length: n }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
const me = (u, rating = 1000) => ({ uid: u.uid, name: u.name, photo: u.photo || '', rating });
const now = () => Date.now();

// ---------------- rooms ----------------
export async function createRoom(user, mode) {
  const rating = await getUserRating(user.uid);
  for (let tries = 0; tries < 5; tries++) {
    const c = code();
    const ref = docRef('rooms', c);
    const ok = await fb.fs.runTransaction(fb.db, async (tx) => {
      if ((await tx.get(ref)).exists()) return false;
      tx.set(ref, {
        code: c, mode, status: 'lobby', host: user.uid,
        players: [me(user, rating)], playerIds: [user.uid],
        state: null, turnStartedAt: 0, createdAt: now(),
        tournament: null, match: -1, winnerUid: null, rematch: null, elo: null,
      });
      return true;
    });
    if (ok) return c;
  }
  throw new Error('Could not create a room, try again.');
}

export async function joinRoom(user, c) {
  c = c.trim().toUpperCase();
  const rating = await getUserRating(user.uid);
  const ref = docRef('rooms', c);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('No room with code ' + c);
    const r = snap.data();
    if (r.playerIds.includes(user.uid)) return;
    if (r.status !== 'lobby') throw new Error('That game already started.');
    if (r.players.length >= r.mode) throw new Error('Room is full.');
    tx.update(ref, { players: [...r.players, me(user, rating)], playerIds: [...r.playerIds, user.uid] });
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
    // empty seats in a 4-player room are removed from the board
    for (let seat = r.players.length; seat < r.mode; seat++) s = removePlayer(s, seat);
    s.turn = 0; s.lastAction = null; s.version = 0;
    tx.update(ref, { status: 'playing', state: s, turnStartedAt: now() });
  });
}

export function watch(col, c, cb, onErr) {
  return fb.fs.onSnapshot(docRef(col, c), (snap) => cb(snap.exists() ? snap.data() : null), onErr);
}

// action: {type:'move', pawn, to} | {type:'wall', x,y,o} | {type:'skip'} | {type:'leave'}
export async function act(user, c, action, expectVersion) {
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
    if (action.type === 'leave') next = removePlayer(s, seat);
    else if (action.type === 'skip') {
      const late = now() - r.turnStartedAt > (action.afterMs || 0);
      if (s.turn !== seat && !late) throw new Error('Too early to skip.');
      next = skipTurn(s);
    } else {
      if (s.turn !== seat) throw new Error('Not your turn.');
      next = action.type === 'move' ? applyMove(s, action.pawn, action.to) : applyWall(s, action.x, action.y, action.o);
    }
    const upd = { state: next };
    if (next.turn !== s.turn || action.type === 'skip') upd.turnStartedAt = now();
    if (next.winner >= 0) {
      upd.status = 'done';
      upd.winnerUid = r.playerIds[next.winner];
      if (r.mode === 2 && r.players.length === 2) {
        const r0 = typeof r.players[0].rating === 'number' ? r.players[0].rating : 1000;
        const r1 = typeof r.players[1].rating === 'number' ? r.players[1].rating : 1000;
        const elo = calcElo(r0, r1, next.winner === 0 ? 1 : 0, 32);
        upd.elo = {
          [r.playerIds[0]]: { before: r0, after: elo.newA, delta: elo.deltaA },
          [r.playerIds[1]]: { before: r1, after: elo.newB, delta: elo.deltaB },
        };
      }
      if (t) advanceBracket(tx, tRef, t, r.match, upd.winnerUid);
    }
    tx.update(ref, upd);
  });
}

export async function rematch(user, c) {
  const ref = docRef('rooms', c);
  const r = (await fb.fs.getDoc(ref)).data();
  if (r.rematch) return joinRoom(user, r.rematch);
  const n = await createRoom(user, r.mode);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const cur = (await tx.get(ref)).data();
    if (!cur.rematch) tx.update(ref, { rematch: n });
  });
  const fresh = (await fb.fs.getDoc(ref)).data();
  return fresh.rematch === n ? n : joinRoom(user, fresh.rematch);
}

// ---------------- tournaments ----------------
const offset = (size, round) => { let o = 0; for (let k = 0; k < round; k++) o += size / 2 ** (k + 1); return o; };

export async function createTournament(user, name, cap) {
  const rating = await getUserRating(user.uid);
  for (let tries = 0; tries < 5; tries++) {
    const c = code(6);
    const ref = docRef('tournaments', c);
    const ok = await fb.fs.runTransaction(fb.db, async (tx) => {
      if ((await tx.get(ref)).exists()) return false;
      tx.set(ref, {
        code: c, name: name || 'Rage Cup', cap, host: user.uid, status: 'lobby',
        players: [me(user, rating)], playerIds: [user.uid], matches: [], size: 0, rounds: 0,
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
  const rating = await getUserRating(user.uid);
  const ref = docRef('tournaments', c);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('No tournament with code ' + c);
    const t = snap.data();
    if (t.playerIds.includes(user.uid)) return;
    if (t.status !== 'lobby') throw new Error('Tournament already started.');
    if (t.players.length >= t.cap) throw new Error('Tournament is full.');
    tx.update(ref, { players: [...t.players, me(user, rating)], playerIds: [...t.playerIds, user.uid] });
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
    code: id, mode: 2, status: 'playing', host: m.a, players, playerIds: [m.a, m.b],
    state: createGame(2), turnStartedAt: now(), createdAt: now(),
    tournament: t.code, match: idx, winnerUid: null, rematch: null, elo: null,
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
