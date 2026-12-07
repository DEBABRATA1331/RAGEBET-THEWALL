// Firestore online engine for RAGE Pen rooms (penRooms/{code}) and knockout tournaments (penCups/{code}).
// Shooter's phone simulates & sends truth end positions; all state-changing writes run in transactions checking room.version.
import { fb, docRef } from '/js/firebase.js';
import {
  defaultPensForLayout,
  sanitizePlacement,
  nextAliveSeat,
  buildCupMatches,
  TIMERS,
} from './pen-physics.js';
import { DESK_MAP_LIST, resolveRoundMap } from './pen-maps.js';

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const makeCode = (n = 5) => Array.from({ length: n }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
const now = () => Date.now();

function makeSeat(user, colorIdx, bot = false) {
  return {
    uid: bot ? `bot_${colorIdx}_${Math.random().toString(36).slice(2, 6)}` : user.uid,
    name: bot ? 'Bot' : (user.name?.split(' ')[0] || user.name || 'Player'),
    photo: bot ? '' : (user.photo || ''),
    color: colorIdx,
    bot,
    connected: true,
    lastSeen: now(),
  };
}

let lastAimWrite = 0;

// ---------------- Rooms ----------------
export async function createPenRoom(user, opts = {}) {
  const maxPlayers = [2, 3, 4].includes(opts.maxPlayers) ? opts.maxPlayers : 2;
  const winsNeeded = [1, 2, 3].includes(opts.winsNeeded) ? opts.winsNeeded : 2;
  const place = opts.place === 'free' ? 'free' : 'quick';
  const botLevel = ['easy', 'normal', 'hard'].includes(opts.botLevel) ? opts.botLevel : 'normal';
  const deskMap = opts.deskMap && (opts.deskMap === 'random' || DESK_MAP_LIST.some((m) => m.id === opts.deskMap)) ? opts.deskMap : 'random';

  for (let tries = 0; tries < 6; tries++) {
    const c = makeCode(5);
    const ref = docRef('penRooms', c);
    const ok = await fb.fs.runTransaction(fb.db, async (tx) => {
      if ((await tx.get(ref)).exists()) return false;
      tx.set(ref, {
        code: c,
        host: user.uid,
        createdAt: now(),
        status: 'lobby',
        seats: [makeSeat(user, 0, false)],
        playerIds: [user.uid],
        settings: { maxPlayers, winsNeeded, place, botLevel, deskMap },
        activeMap: resolveRoundMap(deskMap, 1),
        matchNumber: 1,
        round: 1,
        wins: { [user.uid]: 0 },
        pens: [],
        turn: 0,
        version: 0,
        turnStartedAt: 0,
        placeStartedAt: 0,
        aim: null,
        flick: null,
        fallShouts: [],
        tossWinner: 0,
        nextFirst: 0,
        firstOut: null,
        lastRoundWinner: null,
        winner: null,
        rematch: [],
        cupCode: null,
        cupMatchIdx: -1,
      });
      return true;
    });
    if (ok) return c;
  }
  throw new Error('Could not create room, please try again.');
}

export async function joinPenRoom(user, code) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) throw new Error('Enter a room code.');
  const ref = docRef('penRooms', c);

  let outcome = { code: c, role: 'player' };
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('No RAGE Pen room with code ' + c);
    const r = snap.data();

    const existingIdx = (r.seats || []).findIndex((s) => s.uid === user.uid);
    if (existingIdx >= 0) {
      const seats = r.seats.map((s, i) => (i === existingIdx ? { ...s, connected: true, lastSeen: now() } : s));
      tx.update(ref, { seats });
      outcome = { code: c, role: 'player', seat: existingIdx };
      return;
    }

    if (r.status !== 'lobby') {
      outcome = { code: c, role: 'spectator', reason: 'Match already started, you can watch.' };
      return;
    }

    const limit = Math.min(4, r.settings?.maxPlayers || 4);
    if ((r.seats || []).length >= limit) {
      outcome = { code: c, role: 'full', reason: 'This room is full.' };
      return;
    }

    const nextSeat = makeSeat(user, r.seats.length, false);
    const seats = [...r.seats, nextSeat];
    const playerIds = [...(r.playerIds || []), user.uid];
    tx.update(ref, { seats, playerIds });
    outcome = { code: c, role: 'player', seat: seats.length - 1 };
  });
  return outcome;
}

export function watchPenRoom(code, onData, onErr) {
  return fb.fs.onSnapshot(
    docRef('penRooms', code),
    (snap) => onData(snap.exists() ? snap.data() : null),
    onErr
  );
}

export function watchPlacements(code, onMap) {
  const col = fb.fs.collection(fb.db, 'penRooms', code, 'placements');
  return fb.fs.onSnapshot(col, (snap) => {
    const map = {};
    snap.forEach((d) => { map[d.id] = d.data(); });
    onMap(map);
  }, () => {});
}

export async function addBotToRoom(user, code) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.host !== user.uid || r.status !== 'lobby') return;
    const limit = Math.min(4, r.settings?.maxPlayers || 4);
    if (r.seats.length >= limit) throw new Error('Room is already full.');
    const botIdx = r.seats.length;
    const seats = [...r.seats, makeSeat(null, botIdx, true)];
    tx.update(ref, { seats });
  });
}

export async function kickFromRoom(user, code, targetUid) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.host !== user.uid || r.status !== 'lobby') return;
    if (targetUid === user.uid) return;
    const seats = r.seats.filter((s) => s.uid !== targetUid).map((s, idx) => ({ ...s, color: idx }));
    const playerIds = seats.filter((s) => !s.bot).map((s) => s.uid);
    tx.update(ref, { seats, playerIds });
  });
}

export async function leavePenRoom(user, code) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.status === 'lobby') {
      const seats = r.seats.filter((s) => s.uid !== user.uid).map((s, idx) => ({ ...s, color: idx }));
      const playerIds = seats.filter((s) => !s.bot).map((s) => s.uid);
      const nextHost = r.host === user.uid ? (playerIds[0] || '') : r.host;
      tx.update(ref, {
        seats,
        playerIds,
        host: nextHost,
        status: playerIds.length ? 'lobby' : 'done',
      });
      return;
    }

    const seats = (r.seats || []).map((s) => (s.uid === user.uid ? { ...s, connected: false } : s));
    const connectedHumans = seats.filter((s) => !s.bot && s.connected);
    const nextHost = r.host === user.uid ? (connectedHumans[0]?.uid || r.host) : r.host;
    const patch = { seats, host: nextHost };
    if (!connectedHumans.length && r.status !== 'done') {
      patch.status = 'done';
    }
    tx.update(ref, patch);
  });
}

export async function startPenRoom(user, code) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Room not found.');
    const r = snap.data();
    if (r.host !== user.uid) throw new Error('Only the host can start.');
    if (r.status !== 'lobby') return;
    const n = (r.seats || []).length;
    if (n < 2) throw new Error('Need at least 2 players.');
    const pens = defaultPensForLayout(n);
    const tossWinner = Math.floor(Math.random() * n);
    const wins = Object.fromEntries(r.seats.map((s) => [s.uid, 0]));
    const isFree = r.settings?.place === 'free';
    const activeMap = resolveRoundMap(r.settings?.deskMap || 'random', 1);

    tx.update(ref, {
      status: isFree ? 'placing' : 'toss',
      round: 1,
      activeMap,
      wins,
      pens,
      tossWinner,
      turn: tossWinner,
      nextFirst: tossWinner,
      firstOut: null,
      lastRoundWinner: null,
      winner: null,
      aim: null,
      flick: null,
      fallShouts: [],
      rematch: [],
      placeStartedAt: isFree ? now() : 0,
      turnStartedAt: now(),
      version: (r.version || 0) + 1,
    });
  });
}

export async function submitPlacement(user, code, { x, y, a, ready = false }) {
  const pRef = fb.fs.doc(fb.db, 'penRooms', code, 'placements', user.uid);
  await fb.fs.setDoc(pRef, {
    uid: user.uid,
    x,
    y,
    a,
    ready: !!ready,
    updatedAt: now(),
  }, { merge: true });
}

export async function revealPlacements(user, code, expectedVersion, placementsMap = {}) {
  const ref = docRef('penRooms', code);
  let seatUids = [];
  const committed = await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return false;
    const r = snap.data();
    if (r.host !== user.uid || r.status !== 'placing' || r.version !== expectedVersion) return false;
    const n = r.seats.length;
    const pens = r.seats.map((s, idx) => {
      if (s.bot) {
        const def = defaultPensForLayout(n)[idx];
        return { x: def.x, y: def.y, a: def.a, alive: true };
      }
      const raw = placementsMap[s.uid];
      const safe = sanitizePlacement(raw, idx, n, r.activeMap || 'classic');
      return { ...safe, alive: true };
    });
    seatUids = r.seats.filter((s) => !s.bot).map((s) => s.uid);

    const isRoundOne = (r.round || 1) === 1;
    tx.update(ref, {
      pens,
      status: isRoundOne ? 'toss' : 'playing',
      turn: isRoundOne ? r.tossWinner : (r.nextFirst ?? 0),
      turnStartedAt: now(),
      aim: null,
      flick: null,
      firstOut: null,
      version: r.version + 1,
    });
    return true;
  });

  if (committed && seatUids.length) {
    // Delete secret placement docs after reveal
    await Promise.all(
      seatUids.map((uid) => fb.fs.deleteDoc(fb.fs.doc(fb.db, 'penRooms', code, 'placements', uid)).catch(() => {}))
    );
  }
}

export async function finishToss(user, code, expectedVersion) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.host !== user.uid || r.status !== 'toss' || r.version !== expectedVersion) return;
    tx.update(ref, {
      status: 'playing',
      turn: r.tossWinner ?? 0,
      turnStartedAt: now(),
      aim: null,
      flick: null,
      version: r.version + 1,
    });
  });
}

export async function publishAim(code, aimObj) {
  const ts = now();
  if (aimObj && ts - lastAimWrite < TIMERS.aimThrottleMs) return;
  lastAimWrite = ts;
  try {
    await fb.fs.updateDoc(docRef('penRooms', code), { aim: aimObj });
  } catch {}
}

export async function sendFlick(user, code, expectedVersion, { seat, gx, gy, dx, dy, power, spinJitter }) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Room closed.');
    const r = snap.data();
    if (r.status !== 'playing') throw new Error('Game not active.');
    if (r.version !== expectedVersion) throw new Error('Board changed, sync required.');
    const seatObj = r.seats[r.turn];
    if (r.turn !== seat) throw new Error('Not your turn.');
    if (!seatObj.bot && seatObj.uid !== user.uid) throw new Error('Not your pen.');
    if (seatObj.bot && r.host !== user.uid) throw new Error('Host runs bots.');

    tx.update(ref, {
      aim: null,
      flick: {
        seat,
        version: expectedVersion,
        gx: Math.round(gx * 100) / 100,
        gy: Math.round(gy * 100) / 100,
        dx: Math.round(dx * 10000) / 10000,
        dy: Math.round(dy * 10000) / 10000,
        power: Math.round(power * 10000) / 10000,
        spinJitter: Math.round(spinJitter * 100000) / 100000,
        ts: now(),
      },
    });
  });
}

export async function commitShotResult(user, code, expectedVersion, { pens, fellSeats = [], fallShouts = [], isHostFallback = false }) {
  const ref = docRef('penRooms', code);
  let matchResult = null;
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.status !== 'playing' || r.version !== expectedVersion) return;

    const shooter = r.seats[r.turn];
    const allowed = (shooter.bot && r.host === user.uid) ||
      (!shooter.bot && shooter.uid === user.uid) ||
      (isHostFallback && r.host === user.uid);
    if (!allowed) return;

    const cleanPens = pens.map((p) => ({
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      a: Math.round(p.a * 10000) / 10000,
      alive: !!p.alive,
    }));

    let firstOut = r.firstOut ?? null;
    if (firstOut === null && fellSeats.length) firstOut = fellSeats[0];

    const aliveIndices = cleanPens.map((p, i) => (p.alive ? i : -1)).filter((i) => i >= 0);

    // 0 pens left: everyone fell off -> replay round with same starter
    if (aliveIndices.length === 0) {
      const n = r.seats.length;
      const resetPens = defaultPensForLayout(n);
      tx.update(ref, {
        pens: resetPens,
        flick: null,
        aim: null,
        firstOut: null,
        turnStartedAt: now(),
        version: r.version + 1,
      });
      return;
    }

    // 1 pen left: round over (or match over)
    if (aliveIndices.length === 1) {
      const wIdx = aliveIndices[0];
      const winnerUid = r.seats[wIdx].uid;
      const wins = { ...(r.wins || {}), [winnerUid]: ((r.wins || {})[winnerUid] || 0) + 1 };
      const winsNeeded = r.settings?.winsNeeded || 2;
      const matchWon = wins[winnerUid] >= winsNeeded;
      const nextFirst = firstOut !== null ? firstOut : ((wIdx + 1) % r.seats.length);

      tx.update(ref, {
        pens: cleanPens,
        wins,
        flick: null,
        aim: null,
        fallShouts,
        firstOut: null,
        nextFirst,
        lastRoundWinner: wIdx,
        winner: matchWon ? wIdx : null,
        status: matchWon ? 'done' : 'roundOver',
        turnStartedAt: now(),
        version: r.version + 1,
      });
      if (matchWon && r.cupCode) {
        matchResult = { cupCode: r.cupCode, cupMatchIdx: r.cupMatchIdx, winnerUid };
      }
      return;
    }

    // Round continues -> advance turn
    const nextTurn = nextAliveSeat(r.turn, cleanPens);
    tx.update(ref, {
      pens: cleanPens,
      flick: null,
      aim: null,
      fallShouts,
      firstOut,
      turn: nextTurn,
      turnStartedAt: now(),
      version: r.version + 1,
    });
  });

  if (matchResult) {
    await reportCupMatchResult(user, matchResult.cupCode, matchResult.cupMatchIdx, matchResult.winnerUid).catch(() => {});
  }
}

export async function startNextRound(user, code, expectedVersion) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.host !== user.uid || r.status !== 'roundOver' || r.version !== expectedVersion) return;
    const n = r.seats.length;
    const pens = defaultPensForLayout(n);
    const isFree = r.settings?.place === 'free';
    const nextStarter = r.nextFirst ?? 0;
    const nextRound = (r.round || 1) + 1;
    const activeMap = resolveRoundMap(r.settings?.deskMap || 'random', nextRound, Math.random, r.activeMap);

    tx.update(ref, {
      round: nextRound,
      activeMap,
      pens,
      status: isFree ? 'placing' : 'playing',
      turn: nextStarter,
      firstOut: null,
      aim: null,
      flick: null,
      fallShouts: [],
      placeStartedAt: isFree ? now() : 0,
      turnStartedAt: now(),
      version: r.version + 1,
    });
  });
}

export async function heartbeatRoom(user, code) {
  const ref = docRef('penRooms', code);
  try {
    await fb.fs.runTransaction(fb.db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const r = snap.data();
      const idx = (r.seats || []).findIndex((s) => s.uid === user.uid);
      if (idx < 0) return;
      const seats = r.seats.map((s, i) => (i === idx ? { ...s, lastSeen: now(), connected: true } : s));
      tx.update(ref, { seats });
    });
  } catch {}
}

export async function skipTimedOutTurn(user, code, expectedVersion) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.status !== 'playing' || r.version !== expectedVersion || r.flick) return;
    if (!(r.playerIds || []).includes(user.uid)) return;
    if (now() - (r.turnStartedAt || 0) < TIMERS.turnSec * 1000) return;
    const nextTurn = nextAliveSeat(r.turn, r.pens);
    tx.update(ref, {
      aim: null,
      turn: nextTurn,
      turnStartedAt: now(),
      version: r.version + 1,
    });
  });
}

export async function removeAfkSeatFromRound(user, code, expectedVersion, seatIdx) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.host !== user.uid || r.status !== 'playing' || r.version !== expectedVersion || r.flick) return;
    const seat = r.seats?.[seatIdx];
    const pen = r.pens?.[seatIdx];
    if (!seat || seat.bot || !pen || !pen.alive) return;
    if (now() - (seat.lastSeen || 0) < TIMERS.afkOutMs) return;

    const cleanPens = r.pens.map((p, i) => (i === seatIdx ? { ...p, alive: false } : p));
    const firstOut = r.firstOut ?? seatIdx;
    const aliveIndices = cleanPens.map((p, i) => (p.alive ? i : -1)).filter((i) => i >= 0);

    if (aliveIndices.length === 1) {
      const wIdx = aliveIndices[0];
      const winnerUid = r.seats[wIdx].uid;
      const wins = { ...(r.wins || {}), [winnerUid]: ((r.wins || {})[winnerUid] || 0) + 1 };
      const matchWon = wins[winnerUid] >= (r.settings?.winsNeeded || 2);
      tx.update(ref, {
        pens: cleanPens,
        wins,
        aim: null,
        flick: null,
        firstOut: null,
        nextFirst: firstOut,
        lastRoundWinner: wIdx,
        winner: matchWon ? wIdx : null,
        status: matchWon ? 'done' : 'roundOver',
        turnStartedAt: now(),
        version: r.version + 1,
      });
      return;
    }

    const nextTurn = r.turn === seatIdx ? nextAliveSeat(r.turn, cleanPens) : r.turn;
    tx.update(ref, {
      pens: cleanPens,
      firstOut,
      aim: null,
      turn: nextTurn,
      turnStartedAt: r.turn === seatIdx ? now() : r.turnStartedAt,
      version: r.version + 1,
    });
  });
}

export async function voteRematch(user, code) {
  const ref = docRef('penRooms', code);
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const r = snap.data();
    if (r.status !== 'done') return;
    if (!(r.playerIds || []).includes(user.uid)) return;
    const rematch = Array.from(new Set([...(r.rematch || []), user.uid]));
    const activeHumans = (r.seats || []).filter((s) => !s.bot && s.connected !== false).map((s) => s.uid);

    if (activeHumans.length && activeHumans.every((uid) => rematch.includes(uid))) {
      const n = r.seats.length;
      const pens = defaultPensForLayout(n);
      const tossWinner = Math.floor(Math.random() * n);
      const wins = Object.fromEntries(r.seats.map((s) => [s.uid, 0]));
      const isFree = r.settings?.place === 'free';
      const activeMap = resolveRoundMap(r.settings?.deskMap || 'random', 1, Math.random, r.activeMap);
      tx.update(ref, {
        matchNumber: (r.matchNumber || 1) + 1,
        round: 1,
        activeMap,
        wins,
        pens,
        tossWinner,
        turn: tossWinner,
        nextFirst: tossWinner,
        firstOut: null,
        lastRoundWinner: null,
        winner: null,
        status: isFree ? 'placing' : 'toss',
        rematch: [],
        aim: null,
        flick: null,
        fallShouts: [],
        placeStartedAt: isFree ? now() : 0,
        turnStartedAt: now(),
        version: (r.version || 0) + 1,
      });
      return;
    }

    tx.update(ref, { rematch });
  });
}

// ---------------- Online Knockout Tournaments (penCups/{code}) ----------------
export async function createPenCup(user, opts = {}) {
  const size = opts.size === 8 ? 8 : 4;
  const winsNeeded = [1, 2, 3].includes(opts.winsNeeded) ? opts.winsNeeded : 2;
  const place = opts.place === 'free' ? 'free' : 'quick';
  const botLevel = ['easy', 'normal', 'hard'].includes(opts.botLevel) ? opts.botLevel : 'normal';
  const deskMap = opts.deskMap && (opts.deskMap === 'random' || DESK_MAP_LIST.some((m) => m.id === opts.deskMap)) ? opts.deskMap : 'random';

  for (let tries = 0; tries < 6; tries++) {
    const c = makeCode(6);
    const ref = docRef('penCups', c);
    const ok = await fb.fs.runTransaction(fb.db, async (tx) => {
      if ((await tx.get(ref)).exists()) return false;
      tx.set(ref, {
        code: c,
        host: user.uid,
        size,
        status: 'lobby',
        createdAt: now(),
        settings: { winsNeeded, place, botLevel, deskMap },
        players: [{
          uid: user.uid,
          name: user.name?.split(' ')[0] || user.name || 'Player',
          photo: user.photo || '',
          bot: false,
        }],
        playerIds: [user.uid],
        matches: [],
        champion: null,
      });
      return true;
    });
    if (ok) return c;
  }
  throw new Error('Could not create tournament.');
}

export async function joinPenCup(user, code) {
  const c = String(code || '').trim().toUpperCase();
  const ref = docRef('penCups', c);
  let role = 'player';
  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('No tournament with code ' + c);
    const t = snap.data();
    if ((t.playerIds || []).includes(user.uid)) return;
    if (t.status !== 'lobby') { role = 'spectator'; return; }
    if ((t.players || []).length >= t.size) { role = 'spectator'; return; }
    const players = [...t.players, {
      uid: user.uid,
      name: user.name?.split(' ')[0] || user.name || 'Player',
      photo: user.photo || '',
      bot: false,
    }];
    const playerIds = [...t.playerIds, user.uid];
    tx.update(ref, { players, playerIds });
  });
  return { code: c, role };
}

export function watchPenCup(code, onData, onErr) {
  return fb.fs.onSnapshot(
    docRef('penCups', code),
    (snap) => onData(snap.exists() ? snap.data() : null),
    onErr
  );
}

async function ensureCupRoom(cup, match, creatorUid) {
  const roomCode = `${cup.code}-${match.idx + 1}`;
  const ref = docRef('penRooms', roomCode);
  const aBot = !!match.a.bot;
  const bBot = !!match.b.bot;
  const humanA = !aBot ? match.a : null;
  const humanB = !bBot ? match.b : null;
  const hostUid = humanA?.uid || humanB?.uid || creatorUid;
  const seats = [
    { uid: match.a.uid, name: match.a.name, photo: match.a.photo || '', color: 0, bot: aBot, connected: true, lastSeen: now() },
    { uid: match.b.uid, name: match.b.name, photo: match.b.photo || '', color: 1, bot: bBot, connected: true, lastSeen: now() },
  ];
  const playerIds = seats.filter((s) => !s.bot).map((s) => s.uid);
  const pens = defaultPensForLayout(2);
  const tossWinner = Math.floor(Math.random() * 2);
  const isFree = cup.settings?.place === 'free';

  await fb.fs.runTransaction(fb.db, async (tx) => {
    if ((await tx.get(ref)).exists()) return;
    tx.set(ref, {
      code: roomCode,
      host: hostUid,
      createdAt: now(),
      status: isFree ? 'placing' : 'toss',
      seats,
      playerIds,
      settings: {
        maxPlayers: 2,
        winsNeeded: cup.settings?.winsNeeded || 2,
        place: cup.settings?.place || 'quick',
        botLevel: cup.settings?.botLevel || 'normal',
        deskMap: cup.settings?.deskMap || 'random',
      },
      activeMap: resolveRoundMap(cup.settings?.deskMap || 'random', 1),
      matchNumber: 1,
      round: 1,
      wins: { [match.a.uid]: 0, [match.b.uid]: 0 },
      pens,
      tossWinner,
      turn: tossWinner,
      nextFirst: tossWinner,
      firstOut: null,
      lastRoundWinner: null,
      winner: null,
      aim: null,
      flick: null,
      fallShouts: [],
      rematch: [],
      placeStartedAt: isFree ? now() : 0,
      turnStartedAt: now(),
      version: 0,
      cupCode: cup.code,
      cupMatchIdx: match.idx,
    });
  });
  return roomCode;
}

function advanceBracket(matches, size, mIdx, winnerObj) {
  const m = matches[mIdx];
  m.winner = winnerObj;
  const totalRounds = Math.log2(size);
  if (m.round >= totalRounds - 1) return null;
  const nextRound = m.round + 1;
  const nextSlot = Math.floor(m.slot / 2);
  const nextMatch = matches.find((x) => x.round === nextRound && x.slot === nextSlot);
  if (nextMatch) {
    if (m.slot % 2 === 0) nextMatch.a = winnerObj;
    else nextMatch.b = winnerObj;
  }
  return nextMatch;
}

export async function startPenCup(user, code) {
  const ref = docRef('penCups', code);
  const pendingRooms = [];
  let cupSnapData = null;

  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const t = snap.data();
    if (t.host !== user.uid || t.status !== 'lobby') return;

    const fullPlayers = [...t.players];
    while (fullPlayers.length < t.size) {
      const n = fullPlayers.length + 1;
      fullPlayers.push({ uid: `cupbot_${t.code}_${n}`, name: `Bot ${n}`, photo: '', bot: true });
    }

    const matches = buildCupMatches(fullPlayers, t.size);
    // Auto-resolve any bot-vs-bot matches iteratively
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of matches) {
        if (!m.winner && m.a && m.b && m.a.bot && m.b.bot) {
          const w = Math.random() < 0.5 ? m.a : m.b;
          m.auto = true;
          advanceBracket(matches, t.size, m.idx, w);
          changed = true;
        }
      }
    }

    for (const m of matches) {
      if (!m.winner && m.a && m.b && !m.room) {
        m.room = `${t.code}-${m.idx + 1}`;
        pendingRooms.push(m);
      }
    }

    const finalMatch = matches[matches.length - 1];
    const done = !!finalMatch.winner;
    cupSnapData = { ...t, players: fullPlayers, matches, status: done ? 'done' : 'playing', champion: finalMatch.winner || null };
    tx.update(ref, {
      players: fullPlayers,
      matches,
      status: cupSnapData.status,
      champion: cupSnapData.champion,
    });
  });

  if (cupSnapData) {
    await Promise.all(pendingRooms.map((m) => ensureCupRoom(cupSnapData, m, user.uid)));
  }
}

export async function reportCupMatchResult(user, cupCode, matchIdx, winnerUid) {
  const ref = docRef('penCups', cupCode);
  const toCreate = [];
  let cupSnapData = null;

  await fb.fs.runTransaction(fb.db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const t = snap.data();
    const matches = JSON.parse(JSON.stringify(t.matches || []));
    const m = matches[matchIdx];
    if (!m || m.winner) return;
    const winnerObj = m.a?.uid === winnerUid ? m.a : (m.b?.uid === winnerUid ? m.b : null);
    if (!winnerObj) return;

    advanceBracket(matches, t.size, matchIdx, winnerObj);
    let changed = true;
    while (changed) {
      changed = false;
      for (const xm of matches) {
        if (!xm.winner && xm.a && xm.b && xm.a.bot && xm.b.bot) {
          const w = Math.random() < 0.5 ? xm.a : xm.b;
          xm.auto = true;
          advanceBracket(matches, t.size, xm.idx, w);
          changed = true;
        }
      }
    }

    for (const xm of matches) {
      if (!xm.winner && xm.a && xm.b && !xm.room) {
        xm.room = `${t.code}-${xm.idx + 1}`;
        toCreate.push(xm);
      }
    }

    const finalMatch = matches[matches.length - 1];
    const done = !!finalMatch.winner;
    cupSnapData = { ...t, matches, status: done ? 'done' : 'playing', champion: finalMatch.winner || null };
    tx.update(ref, {
      matches,
      status: cupSnapData.status,
      champion: cupSnapData.champion,
    });
  });

  if (cupSnapData && toCreate.length) {
    await Promise.all(toCreate.map((m) => ensureCupRoom(cupSnapData, m, user.uid)));
  }
}
