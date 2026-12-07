import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createGame,
  applyMove,
  applyWall,
  legalMoves,
  legalWalls,
  removePlayer,
} from '../js/engine.js';
import { botStep } from '../js/bot.js';
import { RATING_CONFIG, TITLE_REGISTRY, TASK_CONFIG } from '../js/competitive-config.js';
import {
  LAST_BENCH_BANNERS,
  SIDE_GAMES,
  isBannerNew,
} from '../js/sidegames-config.js';
import { evaluateSideGameBadges } from '../js/sidegames.js';
import {
  calc1v1Elo,
  rankMultiplayerFinish,
  calcMultiplayerElo,
  scoreCandidateAction,
  computeMatchIQ,
  buildLeaderboard,
  evaluateTitles,
  ensureUserTasks,
  applyMatchToTasks,
  softResetRating,
  applySeasonSwitch,
  getSeasonInfo,
} from '../js/competitive.js';

test('Step 1: firestore.rules locks competitive user fields and server-only collections', () => {
  const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.ok(rules.includes('affectedKeys()'));
  assert.ok(rules.includes("match /matches/{matchId}") && rules.includes('allow write: if false;'));
  assert.ok(rules.includes("match /ratingLog/{logId}"));
  assert.ok(rules.includes("match /leaderboards/{seasonId}"));
  assert.ok(rules.includes("match /seasons/{seasonId}"));
  assert.ok(rules.includes("match /config/{docId}"));
});

test('Step 2: 1v1 Elo placement K=64, floor=100, cancel-before-move, and Fair Play limits', () => {
  // Two 300 players in placement: winner +32, loser -32
  const pA = { rating: 300, placementLeft: 20 };
  const pB = { rating: 300, placementLeft: 20 };
  const res = calc1v1Elo(pA, pB, 0);
  assert.equal(res.kA, 64);
  assert.equal(res.deltaA, 32);
  assert.equal(res.deltaB, -32);
  assert.equal(res.newA, 332);
  assert.equal(res.newB, 268);

  // Floor holds at 100 (105 losing to 105 loses 16 -> clamped to 100; 100 stays 100)
  const lowA = { rating: 105, placementLeft: 0 };
  const eqB = { rating: 105, placementLeft: 0 };
  const floorRes = calc1v1Elo(lowA, eqB, 1);
  assert.equal(floorRes.newA, 100);
  const atFloor = calc1v1Elo({ rating: 100, placementLeft: 0 }, { rating: 100, placementLeft: 0 }, 1);
  assert.equal(atFloor.newA, 100);

  // Minimum +1 / -1 even on huge upset/expected favorite
  const minRes = calc1v1Elo({ rating: 1800, placementLeft: 0 }, { rating: 100, placementLeft: 0 }, 0);
  assert.equal(minRes.deltaA, 1);

  // Cancel before first move gives 0 change
  const cancelRes = calc1v1Elo(pA, pB, 0, { cancelledBeforeFirstMove: true });
  assert.equal(cancelRes.deltaA, 0);
  assert.equal(cancelRes.deltaB, 0);

  // Fair play: 4th/5th match same day = 50% (+16), 6th+ = 0
  const halfRes = calc1v1Elo(pA, pB, 0, { sameOpponentPriorToday: 3 });
  assert.equal(halfRes.deltaA, 16);
  const zeroRes = calc1v1Elo(pA, pB, 0, { sameOpponentPriorToday: 5 });
  assert.equal(zeroRes.deltaA, 0);

  // Fair play: < 6 turns resign caps winner at +5
  const shortRes = calc1v1Elo(pA, pB, 0, { shortResign: true, totalTurns: 4 });
  assert.equal(shortRes.deltaA, 5);
});

test('Step 3: 4-player finishing order and rating conservation within +-4', () => {
  // Rank test: winner 1st, active by shortest distance then fewer walls, earliest leaver lowest
  let g = createGame(4);
  g = removePlayer(g, 2); // seat 2 leaves first
  g = removePlayer(g, 3); // seat 3 leaves second
  g.winner = 0; // seat 0 wins; seat 1 still active
  const order = rankMultiplayerFinish(g, [2, 3]);
  assert.deepEqual(order, [0, 1, 3, 2]);

  // All 4 players on same K (32): sum of changes <= 4, 1st place always gains
  const players = [
    { rating: 450, placementLeft: 0 },
    { rating: 620, placementLeft: 0 },
    { rating: 510, placementLeft: 0 },
    { rating: 380, placementLeft: 0 },
  ];
  const out = calcMultiplayerElo(players, [2, 0, 3, 1]); // seat 2 is 1st
  const totalDelta = out.reduce((acc, r) => acc + r.delta, 0);
  assert.ok(Math.abs(totalDelta) <= 4, `Expected sum delta <= 4, got ${totalDelta}`);
  assert.ok(out[2].delta >= 1, `Expected 1st place to gain, got ${out[2].delta}`);
});

test('Step 4: Match IQ scores 100 when one side always plays best action', () => {
  let state = createGame(2);
  const moves = [];
  let guard = 0;

  while (state.winner < 0 && guard < 120) {
    if (state.turn === 0) {
      // Seat 0 always plays the highest-scoring action under scoreCandidateAction
      const p = 0;
      let bestAct = null;
      let bestScore = -Infinity;
      for (const m of legalMoves(state, p)) {
        const act = { type: 'move', pawn: p, to: { c: m.c, r: m.r } };
        const sc = scoreCandidateAction(state, act);
        if (sc > bestScore) { bestScore = sc; bestAct = act; }
      }
      for (const w of legalWalls(state)) {
        const act = { type: 'wall', x: w.x, y: w.y, o: w.o };
        const sc = scoreCandidateAction(state, act);
        if (sc > bestScore) { bestScore = sc; bestAct = act; }
      }
      moves.push(bestAct);
      state = bestAct.type === 'move'
        ? applyMove(state, bestAct.pawn, bestAct.to)
        : applyWall(state, bestAct.x, bestAct.y, bestAct.o);
    } else {
      const next = botStep(state);
      const la = next.lastAction;
      if (la.type === 'move') moves.push({ type: 'move', pawn: la.pawn, to: la.to });
      else if (la.type === 'wall') moves.push({ type: 'wall', x: la.x, y: la.y, o: la.o });
      else moves.push({ type: 'skip' });
      state = next;
    }
    guard++;
  }

  assert.ok(state.winner >= 0, 'Match must finish');
  const iqs = computeMatchIQ(2, moves);
  assert.equal(iqs[0].iq, 100);
  assert.equal(iqs[0].label, 'Genius');
  assert.equal(iqs[0].counts.Good, 0);
  assert.equal(iqs[0].counts.Okay, 0);
  assert.equal(iqs[0].counts.Mistake, 0);
  assert.equal(iqs[0].counts.Blunder, 0);
});

test('Step 5: Leaderboard hides 9-match player and reveals on 10th match', () => {
  const users = [
    { uid: 'u1', name: 'NineGames', rating: 950, seasonGames: 9, seasonWins: 6, ratedGames: 9 },
    { uid: 'u2', name: 'TenGames', rating: 720, seasonGames: 10, seasonWins: 5, ratedGames: 10 },
  ];
  const lb9 = buildLeaderboard(users, 'season');
  assert.equal(lb9.some((r) => r.uid === 'u1'), false);
  assert.equal(lb9.some((r) => r.uid === 'u2'), true);

  users[0].seasonGames = 10;
  const lb10 = buildLeaderboard(users, 'season', { prevRanks: { u1: 3 } });
  assert.equal(lb10[0].uid, 'u1');
  assert.equal(lb10[0].rank, 1);
  assert.equal(lb10[0].movement, 2); // moved up from #3 to #1
});

test('Step 6: Data-driven title registry supports starting titles and adding a new title with zero code changes', () => {
  const u = { rating: 520, peakRating: 520, friendMatches: 10, earnedTitles: [], wins: 3 };
  const res1 = evaluateTitles(u, { matchIQ: 80, seasonDay: 26, seasonRank: 500 }, TITLE_REGISTRY);
  const unlockedIds = res1.earnedTitles.map((t) => t.id);
  assert.ok(unlockedIds.includes('crazy_monk'));
  assert.ok(unlockedIds.includes('rage_sage'));
  assert.ok(unlockedIds.includes('mad_mystic'));
  assert.ok(unlockedIds.includes('savage_saint'));
  assert.equal(unlockedIds.includes('chaos_god'), false);

  // Add a brand-new title entry to registry without touching any checker code
  const extendedRegistry = [
    ...TITLE_REGISTRY,
    {
      id: 'wall_breaker',
      name: 'Wall Breaker',
      order: 6,
      description: 'Win 3 in a row',
      icon: 'swords',
      frame: 'red',
      conditionType: 'win_streak',
      target: 3,
    },
  ];
  const res2 = evaluateTitles({ ...u, winStreak: 3 }, {}, extendedRegistry);
  assert.ok(res2.items.some((t) => t.id === 'wall_breaker' && t.unlocked));
});

test('Step 7: Task bar & Monthly Season soft reset (1200->975, 800->675, 500->450, <=300 unchanged) + badges & title preservation', () => {
  // Soft reset exact spec numbers
  assert.equal(softResetRating(1200), 975);
  assert.equal(softResetRating(800), 675);
  assert.equal(softResetRating(500), 450);
  assert.equal(softResetRating(300), 300);
  assert.equal(softResetRating(210), 210);

  // Tasks draw 3 daily + 3 weekly and award XP
  const initTasks = ensureUserTasks(null);
  assert.equal(initTasks.daily.length, 3);
  assert.equal(initTasks.weekly.length, 3);
  const taskStep = applyMatchToTasks(initTasks, {
    rated: true, won: true, effectiveWalls: 5, matchIQ: 92, friend: true, mode: 4, tournament: true, wallsLeft: 4, dailyStreak: 5,
  });
  assert.ok(taskStep.xpGained > 0);
  assert.ok(taskStep.newlyCompleted.length > 0);

  // Season switch preserves earned titles, awards badges, resets season stats, gives 5 season placement matches
  const players = Array.from({ length: 12 }, (_, i) => ({
    uid: `p${i}`,
    name: `Player${i}`,
    rating: i === 0 ? 800 : 400 + i * 20,
    seasonPeakRating: i === 0 ? 850 : 420 + i * 20,
    seasonGames: 12,
    seasonWins: 6,
    seasonAvgIQ: 75,
    xp: 250,
    seasonLevel: 3,
    earnedTitles: i === 0 ? [{ id: 'rage_sage', earnedAt: '2026-12-05' }] : [],
    badges: [],
  }));
  const switched = applySeasonSwitch(players, { number: 1, name: 'Firewall' });
  const p0 = switched[0];
  assert.equal(p0.rating, 675);
  assert.equal(p0.seasonGames, 0);
  assert.equal(p0.xp, 0);
  assert.equal(p0.seasonPlacementLeft, 5);
  assert.deepEqual(p0.earnedTitles, [{ id: 'rage_sage', earnedAt: '2026-12-05' }]);
  assert.ok(p0.badges.includes('S1_TOP_10'));
  assert.ok(p0.badges.includes('S1_TOP_100'));
  assert.ok(p0.badges.includes('S1_TOP_1000'));
  assert.equal(p0.pendingSeasonRecap.finalRating, 800);
  assert.equal(p0.pendingSeasonRecap.ratingAfterReset, 675);

  const season = getSeasonInfo(new Date('2026-12-30T12:00:00Z'));
  assert.equal(season.number, 1);
  assert.equal(season.name, 'Firewall');
  assert.equal(season.showCountdown, true);
});

test('Step 8: Last Bench config, NEW expiry, daily task isolation, Firestore sideGames rule, and badges', () => {
  const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.ok(rules.includes('match /sideGames/{uid}/games/{gameId}'));
  assert.ok(rules.includes("'notify'"));

  const banner = LAST_BENCH_BANNERS[0];
  assert.equal(isBannerNew(banner, new Date('2026-12-07T12:00:00')), true);
  assert.equal(isBannerNew(banner, new Date('2026-12-20T12:00:00')), true);
  assert.equal(isBannerNew(banner, new Date('2026-12-21T12:00:00')), false);

  assert.equal(SIDE_GAMES.length, 5);
  assert.equal(SIDE_GAMES.find((g) => g.id === 'pen')?.route, '/pen');
  for (const g of SIDE_GAMES) {
    assert.ok(g.tags.includes('Just for fun'), `${g.id} must show Just for fun`);
  }

  const sideTasksInPool = TASK_CONFIG.dailyPool.filter((t) => t.conditionType === 'side_game_played');
  assert.equal(sideTasksInPool.length, 1);
  assert.equal(sideTasksInPool[0].text, 'Play a Last Bench game');

  const forcedDaily = {
    dailyDate: new Date().toLocaleDateString('en-CA'),
    daily: [
      { id: 'd_play_1', progress: 0, done: false },
      { id: 'd_lastbench_1', progress: 0, done: false },
    ],
    weeklyDate: '2026-12-07',
    weekly: [],
  };
  const stepRes = applyMatchToTasks(forcedDaily, { sideGame: true }, new Date(), TASK_CONFIG);
  assert.equal(stepRes.userTasks.daily.find((t) => t.id === 'd_lastbench_1').done, true);
  assert.equal(stepRes.userTasks.daily.find((t) => t.id === 'd_play_1').progress, 0);

  const b1 = evaluateSideGameBadges({ pen: { played: 3, wins: 2 } });
  assert.equal(b1.find((b) => b.id === 'desk_flicker').unlocked, true);
  assert.equal(b1.find((b) => b.id === 'pen_master').unlocked, false);

  const b2 = evaluateSideGameBadges({ pen: { played: 12, wins: 10 } });
  assert.equal(b2.find((b) => b.id === 'pen_master').unlocked, true);
});
