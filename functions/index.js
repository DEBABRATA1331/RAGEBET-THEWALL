// Server-authoritative Firebase Cloud Functions for RAGE – Beat the Wall.
// Validates moves, computes Elo / Fair Play / Match IQ, awards titles & tasks,
// runs daily leaderboard snapshots (00:00 IST) and monthly season resets (1st of month 00:00 IST).
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'node:fs';

const sharedExists = fs.existsSync(new URL('./shared/competitive.js', import.meta.url));
const engMod = await import(sharedExists ? './shared/engine.js' : '../js/engine.js');
const cfgMod = await import(sharedExists ? './shared/competitive-config.js' : '../js/competitive-config.js');
const compMod = await import(sharedExists ? './shared/competitive.js' : '../js/competitive.js');

const { applyMove, applyWall, skipTurn, removePlayer, clone } = engMod;
const { RATING_CONFIG, FAIR_PLAY_CONFIG, TITLE_REGISTRY, TASK_CONFIG, LEADERBOARD_CONFIG, SEASONS_CONFIG } = cfgMod;
const {
  calc1v1Elo,
  rankMultiplayerFinish,
  calcMultiplayerElo,
  computeMatchIQ,
  evaluateTitles,
  applyMatchToTasks,
  buildLeaderboard,
  getSeasonInfo,
  applySeasonSwitch,
  dayKeyLocal,
} = compMod;

initializeApp();
const db = getFirestore();

async function loadRegistryAndConfig() {
  const [rSnap, tSnap, tkSnap] = await Promise.all([
    db.doc('config/rating').get(),
    db.doc('config/titles').get(),
    db.doc('config/tasks').get(),
  ]);
  return {
    ratingCfg: rSnap.exists ? { ...RATING_CONFIG, ...rSnap.data() } : RATING_CONFIG,
    titleRegistry: tSnap.exists && Array.isArray(tSnap.data().list) ? tSnap.data().list : TITLE_REGISTRY,
    taskCfg: tkSnap.exists ? { ...TASK_CONFIG, ...tkSnap.data() } : TASK_CONFIG,
  };
}

function defaultUser(uid, base = {}) {
  return {
    uid,
    name: base.name || 'Player',
    photo: base.photo || '',
    location: base.location || '',
    rating: RATING_CONFIG.startRating,
    peakRating: RATING_CONFIG.startRating,
    seasonPeakRating: RATING_CONFIG.startRating,
    ratedGames: 0,
    placementLeft: RATING_CONFIG.placementGames,
    seasonPlacementLeft: 0,
    seasonGames: 0,
    seasonWins: 0,
    wins: 0,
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
    days: {},
    friendUids: [],
    ratingHistory: [],
    seasonHistory: [],
    ...base,
  };
}

export const seedConfig = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  await Promise.all([
    db.doc('config/rating').set(RATING_CONFIG, { merge: true }),
    db.doc('config/titles').set({ list: TITLE_REGISTRY }, { merge: true }),
    db.doc('config/tasks').set(TASK_CONFIG, { merge: true }),
  ]);
  return { ok: true };
});

export const submitMove = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { code, action, expectVersion } = req.data || {};
  if (!code || !action) throw new HttpsError('invalid-argument', 'Missing room code or action.');

  const { ratingCfg, titleRegistry, taskCfg } = await loadRegistryAndConfig();
  const season = getSeasonInfo(new Date(), SEASONS_CONFIG);
  const roomRef = db.doc(`rooms/${code}`);

  return db.runTransaction(async (tx) => {
    const rSnap = await tx.get(roomRef);
    if (!rSnap.exists) throw new HttpsError('not-found', 'Room not found.');
    const r = rSnap.data();
    if (r.status !== 'playing') throw new HttpsError('failed-precondition', 'Game is not running.');

    const s = r.state;
    if (expectVersion != null && s.version !== expectVersion) {
      throw new HttpsError('aborted', 'Board changed, try again.');
    }

    const seat = r.playerIds.indexOf(req.auth.uid);
    if (seat < 0) throw new HttpsError('permission-denied', 'Not a player in this room.');

    let next;
    let recordedAction = null;
    const leaveOrder = [...(r.leaveOrder || [])];
    let endReason = null;

    if (action.type === 'leave') {
      next = removePlayer(s, seat);
      if (!leaveOrder.includes(seat)) leaveOrder.push(seat);
      endReason = 'leave';
    } else if (action.type === 'skip') {
      const late = Date.now() - r.turnStartedAt > (action.afterMs || 0);
      if (s.turn !== seat && !late) throw new HttpsError('failed-precondition', 'Too early to skip.');
      next = skipTurn(s);
      recordedAction = { type: 'skip' };
      if (next.winner >= 0) endReason = 'timeout';
    } else {
      if (s.turn !== seat) throw new HttpsError('permission-denied', 'Not your turn.');
      next = action.type === 'move'
        ? applyMove(s, action.pawn ?? seat, action.to)
        : applyWall(s, action.x, action.y, action.o);
      recordedAction = action.type === 'move'
        ? { type: 'move', pawn: action.pawn ?? seat, to: action.to }
        : { type: 'wall', x: action.x, y: action.y, o: action.o };
      if (next.winner >= 0) endReason = 'goal';
    }

    const moves = recordedAction ? [...(r.moves || []), recordedAction] : (r.moves || []);
    const upd = { state: next, moves, leaveOrder };
    if (next.turn !== s.turn || action.type === 'skip') upd.turnStartedAt = Date.now();

    if (next.winner >= 0) {
      const cancelledBeforeFirstMove = s.moveCount === 0 && (action.type === 'leave' || action.type === 'skip');
      const shortResign = !cancelledBeforeFirstMove && next.moveCount < FAIR_PLAY_CONFIG.shortMatchMaxTurns && action.type === 'leave';

      const userRefs = r.playerIds.map((uid) => db.doc(`users/${uid}`));
      const taskRefs = r.playerIds.map((uid) => db.doc(`userTasks/${uid}`));
      const userSnaps = await Promise.all(userRefs.map((ref) => tx.get(ref)));
      const taskSnaps = await Promise.all(taskRefs.map((ref) => tx.get(ref)));
      const users = userSnaps.map((us, i) => defaultUser(r.playerIds[i], us.exists ? us.data() : r.players[i]));

      const activeSeats = r.playerIds.map((_, i) => i);
      const iqBySeat = computeMatchIQ(r.mode, moves, activeSeats);

      const finishingOrder = r.mode === 2
        ? [next.winner, next.winner === 0 ? 1 : 0]
        : rankMultiplayerFinish(next, leaveOrder);

      let eloByUid = {};
      if (r.mode === 2 && users.length === 2) {
        const res = calc1v1Elo(users[0], users[1], next.winner === 0 ? 0 : 1, {
          cancelledBeforeFirstMove,
          shortResign,
          totalTurns: next.moveCount,
        }, ratingCfg, FAIR_PLAY_CONFIG);
        eloByUid = {
          [users[0].uid]: { before: users[0].rating, after: res.newA, delta: res.deltaA, k: res.kA },
          [users[1].uid]: { before: users[1].rating, after: res.newB, delta: res.deltaB, k: res.kB },
        };
      } else {
        const resList = calcMultiplayerElo(users, finishingOrder, {
          cancelledBeforeFirstMove,
          shortResign,
          totalTurns: next.moveCount,
        }, ratingCfg, FAIR_PLAY_CONFIG);
        users.forEach((u, i) => { eloByUid[u.uid] = resList[i]; });
      }

      const isFriendRoom = r.roomType === 'friend' || (!r.tournament && r.roomType !== 'matchmaking');
      const nowMs = Date.now();
      const todayKey = dayKeyLocal(new Date(nowMs));
      const matchRef = db.collection('matches').doc();

      const updatedResults = {};
      for (let i = 0; i < users.length; i++) {
        const u = clone(users[i]);
        const elo = eloByUid[u.uid];
        const iqObj = iqBySeat[i];
        const won = next.winner === i;

        if (!cancelledBeforeFirstMove) {
          u.rating = elo.after;
          u.peakRating = Math.max(u.peakRating || ratingCfg.startRating, elo.after);
          u.seasonPeakRating = Math.max(u.seasonPeakRating || ratingCfg.startRating, elo.after);
          u.ratedGames = (u.ratedGames || 0) + 1;
          u.seasonGames = (u.seasonGames || 0) + 1;
          u.placementLeft = Math.max(0, (u.placementLeft ?? ratingCfg.placementGames) - 1);
          u.seasonPlacementLeft = Math.max(0, (u.seasonPlacementLeft || 0) - 1);
          if (won) {
            u.wins = (u.wins || 0) + 1;
            u.seasonWins = (u.seasonWins || 0) + 1;
            u.winStreak = (u.winStreak || 0) + 1;
            u.bestWinStreak = Math.max(u.bestWinStreak || 0, u.winStreak);
          } else {
            u.winStreak = 0;
          }
          if (isFriendRoom) {
            u.friendMatches = (u.friendMatches || 0) + 1;
            const fset = new Set(u.friendUids || []);
            r.playerIds.forEach((oid) => { if (oid !== u.uid) fset.add(oid); });
            u.friendUids = [...fset];
          }
          if (r.tournament) {
            u.tournamentsPlayed = (u.tournamentsPlayed || 0) + 1;
          }
          u.iqMatches = (u.iqMatches || 0) + 1;
          u.iqSum = (u.iqSum || 0) + iqObj.iq;
          u.avgIQ = Math.round(u.iqSum / u.iqMatches);
          u.bestIQ = Math.max(u.bestIQ || 0, iqObj.iq);

          u.seasonIQCount = (u.seasonIQCount || 0) + 1;
          u.seasonIQSum = (u.seasonIQSum || 0) + iqObj.iq;
          u.seasonAvgIQ = Math.round(u.seasonIQSum / u.seasonIQCount);
          u.seasonBestIQ = Math.max(u.seasonBestIQ || 0, iqObj.iq);
          u.maxWallImpact = Math.max(u.maxWallImpact || 0, iqObj.maxWallImpact || 0);
          u.ratingHistory = [...(u.ratingHistory || []).slice(-49), { t: nowMs, r: elo.after, matchId: matchRef.id }];
        }

        const dayEntry = u.days?.[todayKey] || { g: 0, w: 0 };
        u.days = { ...(u.days || {}), [todayKey]: { g: dayEntry.g + 1, w: dayEntry.w + (won ? 1 : 0) } };

        const existingTasks = taskSnaps[i].exists ? taskSnaps[i].data() : null;
        const taskRes = applyMatchToTasks(existingTasks, {
          rated: !cancelledBeforeFirstMove,
          won,
          effectiveWalls: iqObj.effectiveWalls,
          matchIQ: iqObj.iq,
          friend: isFriendRoom,
          mode: r.mode,
          tournament: !!r.tournament,
          wallsLeft: next.wallsLeft[i] ?? 0,
        }, new Date(nowMs), taskCfg);

        u.xp = (u.xp || 0) + taskRes.xpGained;
        u.seasonLevel = Math.floor(u.xp / taskCfg.xpPerLevel) + 1;

        const titleEval = evaluateTitles(u, {
          matchIQ: iqObj.iq,
          maxWallImpact: iqObj.maxWallImpact,
          seasonDay: season.day,
        }, titleRegistry);
        u.earnedTitles = titleEval.earnedTitles;
        u.wornTitle = titleEval.wornTitle;

        tx.set(userRefs[i], u, { merge: true });
        tx.set(taskRefs[i], taskRes.userTasks, { merge: true });

        if (!cancelledBeforeFirstMove && elo.delta !== 0) {
          tx.set(db.collection('ratingLog').doc(), {
            uid: u.uid,
            matchId: matchRef.id,
            before: elo.before,
            after: elo.after,
            delta: elo.delta,
            reason: 'match',
            createdAt: nowMs,
          });
        }

        updatedResults[u.uid] = {
          iq: iqObj,
          newlyUnlocked: titleEval.newlyUnlocked,
          newlyCompletedTasks: taskRes.newlyCompleted,
          xpGained: taskRes.xpGained,
        };
      }

      tx.set(matchRef, {
        mode: r.mode,
        roomType: r.tournament ? 'tournament' : (isFriendRoom ? 'friend' : 'matchmaking'),
        season: season.number,
        players: r.playerIds,
        finishingOrder,
        ratingBefore: Object.fromEntries(users.map((u) => [u.uid, eloByUid[u.uid].before])),
        ratingAfter: Object.fromEntries(users.map((u) => [u.uid, eloByUid[u.uid].after])),
        iq: iqBySeat,
        moves,
        startedAt: r.createdAt || nowMs,
        endedAt: nowMs,
        endReason: cancelledBeforeFirstMove ? 'cancelled' : (endReason || 'goal'),
      });

      upd.status = 'done';
      upd.winnerUid = r.playerIds[next.winner];
      upd.elo = eloByUid;
      upd.iq = iqBySeat;
      upd.finishingOrder = finishingOrder;
      upd.endReason = cancelledBeforeFirstMove ? 'cancelled' : (endReason || 'goal');
      upd.competitiveResults = updatedResults;
    }

    tx.update(roomRef, upd);
    return { ok: true, version: next.version, winner: next.winner };
  });
});

export const reportBotMatch = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  // Last Bench side games never affect rating, Match IQ, titles, leaderboards, or seasons.
  if (req.data?.sideGame || req.data?.source === 'sideGames') {
    throw new HttpsError('invalid-argument', 'Side games cannot affect competitive stats.');
  }
  const { mode = 2, moves = [], won = false, wallsLeft = 0 } = req.data || {};
  const { titleRegistry, taskCfg } = await loadRegistryAndConfig();
  const season = getSeasonInfo(new Date(), SEASONS_CONFIG);
  const uid = req.auth.uid;

  const iqList = computeMatchIQ(mode, moves);
  const iqObj = iqList[0];

  const userRef = db.doc(`users/${uid}`);
  const taskRef = db.doc(`userTasks/${uid}`);

  return db.runTransaction(async (tx) => {
    const [uSnap, tSnap] = await Promise.all([tx.get(userRef), tx.get(taskRef)]);
    const u = defaultUser(uid, uSnap.exists ? uSnap.data() : {});

    u.iqMatches = (u.iqMatches || 0) + 1;
    u.iqSum = (u.iqSum || 0) + iqObj.iq;
    u.avgIQ = Math.round(u.iqSum / u.iqMatches);
    u.bestIQ = Math.max(u.bestIQ || 0, iqObj.iq);
    u.seasonIQCount = (u.seasonIQCount || 0) + 1;
    u.seasonIQSum = (u.seasonIQSum || 0) + iqObj.iq;
    u.seasonAvgIQ = Math.round(u.seasonIQSum / u.seasonIQCount);
    u.seasonBestIQ = Math.max(u.seasonBestIQ || 0, iqObj.iq);
    u.maxWallImpact = Math.max(u.maxWallImpact || 0, iqObj.maxWallImpact || 0);

    const taskRes = applyMatchToTasks(tSnap.exists ? tSnap.data() : null, {
      rated: false,
      won,
      effectiveWalls: iqObj.effectiveWalls,
      matchIQ: iqObj.iq,
      friend: false,
      mode,
      tournament: false,
      wallsLeft,
    }, new Date(), taskCfg);

    u.xp = (u.xp || 0) + taskRes.xpGained;
    u.seasonLevel = Math.floor(u.xp / taskCfg.xpPerLevel) + 1;

    const titleEval = evaluateTitles(u, {
      matchIQ: iqObj.iq,
      maxWallImpact: iqObj.maxWallImpact,
      seasonDay: season.day,
    }, titleRegistry);
    u.earnedTitles = titleEval.earnedTitles;
    u.wornTitle = titleEval.wornTitle;

    tx.set(userRef, u, { merge: true });
    tx.set(taskRef, taskRes.userTasks, { merge: true });
    return {
      iq: iqObj,
      newlyUnlocked: titleEval.newlyUnlocked,
      newlyCompletedTasks: taskRes.newlyCompleted,
      xpGained: taskRes.xpGained,
    };
  });
});

export const dailyLeaderboardSnapshot = onSchedule({
  schedule: '0 0 * * *',
  timeZone: 'Asia/Kolkata',
}, async () => {
  const { titleRegistry } = await loadRegistryAndConfig();
  const season = getSeasonInfo(new Date(), SEASONS_CONFIG);
  const usersSnap = await db.collection('users').get();
  const users = usersSnap.docs.map((d) => ({ uid: d.id, ...d.data() }));

  const lbRef = db.doc(`leaderboards/season_${season.number}`);
  const lbSnap = await lbRef.get();
  const prevRanks = lbSnap.exists ? (lbSnap.data().ranks || {}) : {};
  const rows = buildLeaderboard(users, 'season', { prevRanks }, LEADERBOARD_CONFIG);
  const nextRanks = Object.fromEntries(rows.map((r) => [r.uid, r.rank]));

  await lbRef.set({
    season: season.number,
    ranks: nextRanks,
    rows: rows.slice(0, 1000),
    updatedAt: Date.now(),
  });

  // Check season_rank titles (e.g. Savage Saint from day 25)
  const batch = db.batch();
  for (const row of rows) {
    const u = users.find((x) => x.uid === row.uid);
    if (!u) continue;
    const res = evaluateTitles(u, { seasonDay: season.day, seasonRank: row.rank }, titleRegistry);
    if (res.newlyUnlocked.length) {
      batch.set(db.doc(`users/${u.uid}`), {
        earnedTitles: res.earnedTitles,
        wornTitle: res.wornTitle,
      }, { merge: true });
    }
  }
  await batch.commit();
});

export const monthlySeasonSwitch = onSchedule({
  schedule: '0 0 1 * *',
  timeZone: 'Asia/Kolkata',
}, async () => {
  const { ratingCfg } = await loadRegistryAndConfig();
  const now = new Date();
  const prevSeason = getSeasonInfo(new Date(now.getTime() - 2 * 3600 * 1000), SEASONS_CONFIG);
  const nextSeason = getSeasonInfo(now, SEASONS_CONFIG);

  const usersSnap = await db.collection('users').get();
  const users = usersSnap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  const updated = applySeasonSwitch(users, prevSeason, ratingCfg, LEADERBOARD_CONFIG);

  const ranked = buildLeaderboard(users, 'season', {}, LEADERBOARD_CONFIG);
  await db.doc(`seasons/${prevSeason.number}`).set({
    number: prevSeason.number,
    name: prevSeason.name,
    status: 'ended',
    endedAt: Date.now(),
    finalTop1000: ranked.slice(0, 1000),
  }, { merge: true });

  await db.doc(`seasons/${nextSeason.number}`).set({
    number: nextSeason.number,
    name: nextSeason.name,
    status: 'active',
    startedAt: Date.now(),
  }, { merge: true });

  for (const u of updated) {
    const before = users.find((x) => x.uid === u.uid)?.rating ?? ratingCfg.startRating;
    await db.doc(`users/${u.uid}`).set(u, { merge: true });
    if (before !== u.rating) {
      await db.collection('ratingLog').doc().set({
        uid: u.uid,
        matchId: `season-reset-${nextSeason.number}`,
        before,
        after: u.rating,
        delta: u.rating - before,
        reason: 'season reset',
        createdAt: Date.now(),
      });
    }
  }
});

// Delete RAGE Pen online rooms older than 24 hours (and finished cups > 24h old).
export const cleanupOldPenRooms = onSchedule('every 6 hours', async () => {
  const cutoff = Date.now() - 24 * 3600 * 1000;
  const oldRooms = await db.collection('penRooms').where('createdAt', '<', cutoff).limit(200).get();
  for (const docSnap of oldRooms.docs) {
    for (const sub of ['placements', 'peers']) {
      const subSnap = await docSnap.ref.collection(sub).get();
      if (!subSnap.empty) {
        const batch = db.batch();
        subSnap.docs.forEach((p) => batch.delete(p.ref));
        await batch.commit();
      }
    }
    await docSnap.ref.delete();
  }

  const oldCups = await db.collection('penCups').where('createdAt', '<', cutoff).limit(100).get();
  for (const cSnap of oldCups.docs) {
    const c = cSnap.data();
    if (c.status === 'done' || c.createdAt < Date.now() - 72 * 3600 * 1000) {
      await cSnap.ref.delete();
    }
  }

  const oldChorRooms = await db.collection('chorRooms').where('createdAt', '<', cutoff).limit(200).get();
  for (const rSnap of oldChorRooms.docs) {
    for (const sub of ['peers', 'signals']) {
      const subSnap = await rSnap.ref.collection(sub).get();
      if (!subSnap.empty) {
        const batch = db.batch();
        subSnap.docs.forEach((p) => batch.delete(p.ref));
        await batch.commit();
      }
    }
    await rSnap.ref.delete();
  }

  const oldPageRooms = await db.collection('pageRooms').where('createdAt', '<', cutoff).limit(200).get();
  for (const rSnap of oldPageRooms.docs) {
    for (const sub of ['peers', 'signals']) {
      const subSnap = await rSnap.ref.collection(sub).get();
      if (!subSnap.empty) {
        const batch = db.batch();
        subSnap.docs.forEach((p) => batch.delete(p.ref));
        await batch.commit();
      }
    }
    await rSnap.ref.delete();
  }
});
