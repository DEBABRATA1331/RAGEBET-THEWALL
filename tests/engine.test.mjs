import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODES,
  createGame,
  legalMoves,
  applyMove,
  applyWall,
  wallProblem,
  canPlaceWall,
} from '../js/engine.js';
import { botStep } from '../js/bot.js';

test('createGame initializes 2-player and 4-player boards accurately', () => {
  const g2 = createGame(2);
  assert.equal(g2.cols, 11);
  assert.equal(g2.rows, 14);
  assert.equal(g2.pawns.length, 4);
  assert.deepEqual(g2.wallsLeft, [
    { h: 9, v: 9 },
    { h: 9, v: 9 },
  ]);
  assert.equal(g2.turn, 0);
  assert.equal(g2.phase, 'move');
  assert.equal(g2.winner, -1);

  const g4 = createGame(4);
  assert.equal(g4.cols, 13);
  assert.equal(g4.rows, 13);
  assert.equal(g4.pawns.length, 8);
  assert.equal(g4.wallsLeft.length, 4);
  for (const wl of g4.wallsLeft) {
    assert.deepEqual(wl, { h: 5, v: 5 });
  }
});

test('legalMoves returns 1- and 2-step orthogonal moves and respects bounds and occupied non-goal squares', () => {
  const g = createGame(2);
  // Pawn 0 starts at (3, 3)
  const moves = legalMoves(g, 0);
  assert.ok(moves.length > 0);
  for (const m of moves) {
    assert.ok(m.c >= 0 && m.c < g.cols && m.r >= 0 && m.r < g.rows);
    const manhattan = Math.abs(m.c - 3) + Math.abs(m.r - 3);
    assert.ok(manhattan >= 1 && manhattan <= 2);
  }

  // Place pawn 1 directly adjacent to pawn 0 at (4, 3); pawn 0 can hop over (4, 3) to (5, 3)
  // but cannot end on (4, 3) since it is not a goal square.
  g.pawns[1].c = 4;
  g.pawns[1].r = 3;
  const blockedMoves = legalMoves(g, 0);
  assert.equal(blockedMoves.some((m) => m.c === 4 && m.r === 3), false);
  assert.equal(blockedMoves.some((m) => m.c === 5 && m.r === 3), true);

  // Corner pawn at (0, 0) never generates negative coordinates
  g.pawns[0].c = 0;
  g.pawns[0].r = 0;
  const cornerMoves = legalMoves(g, 0);
  assert.ok(cornerMoves.every((m) => m.c >= 0 && m.r >= 0));
  assert.equal(cornerMoves.some((m) => m.c === 1 && m.r === 0), true);
  assert.equal(cornerMoves.some((m) => m.c === 0 && m.r === 1), true);
  assert.equal(cornerMoves.some((m) => m.c === 2 && m.r === 0), true);
});

test('applyMove transitions to wall phase and applyWall advances the turn', () => {
  const g0 = createGame(2);
  const g1 = applyMove(g0, 0, { c: 3, r: 5 });
  assert.equal(g1.phase, 'wall');
  assert.equal(g1.moveCount, 1);
  assert.equal(g1.version, 1);
  assert.equal(g1.turn, 0);
  assert.deepEqual(g1.pawns[0], { p: 0, c: 3, r: 5 });

  const g2 = applyWall(g1, 3, 9, 'h');
  assert.equal(g2.phase, 'move');
  assert.equal(g2.turn, 1);
  assert.equal(g2.version, 2);
  assert.equal(g2.wallsLeft[0].h, 8);
  assert.equal(g2.walls.length, 1);
});

test('wallProblem rejects out-of-bounds, overlapping/crossing, and fully blocking walls', () => {
  const g0 = createGame(2);
  const g1 = applyMove(g0, 0, { c: 3, r: 4 });

  // Out of bounds
  assert.equal(wallProblem(g1, 0, 5, 'h'), 'Off the board');
  assert.equal(wallProblem(g1, g1.cols, 5, 'h'), 'Off the board');
  assert.equal(wallProblem(g1, 5, 0, 'v'), 'Off the board');
  assert.equal(wallProblem(g1, 5, g1.rows, 'v'), 'Off the board');

  // Place a horizontal wall at (4, 6), then check overlap & crossing
  const g2 = applyWall(g1, 4, 6, 'h');
  const g3 = applyMove(g2, 2, { c: 3, r: 9 });
  assert.equal(wallProblem(g3, 4, 6, 'h'), 'Wall already there');
  assert.equal(wallProblem(g3, 3, 6, 'h'), 'Overlaps a wall');
  assert.equal(wallProblem(g3, 5, 6, 'h'), 'Overlaps a wall');
  assert.equal(wallProblem(g3, 4, 6, 'v'), 'Overlaps a wall');

  // Trap pawn 0 inside corner (0, 0) with a horizontal wall at (1, 1) and check that
  // placing a vertical wall at (1, 1) to seal (0, 0) wouldn't be needed; instead seal with
  // wall at (1, 1) 'h' + (1, 1) 'v'? Wait: (1, 1) 'h' and (1, 1) 'v' cross!
  // Let's seal (0, 0) cleanly with h@(1, 1) and v@(1, 0) is OOB, so trap (0, 0) with
  // h@(1, 1) and v@(2, 1) + h@(2, 2)? Simpler: box in a 2x2 corner:
  // Put pawn 0 at (0, 0), place h@(1, 2) and v@(2, 1) — wait, h@(1,2) spans cols 0..1 at row 2,
  // and v@(2,1) spans rows 0..1 at col 2! No overlap, seals (0,0)-(1,1) completely!
  const boxed = createGame(2);
  boxed.pawns[0] = { p: 0, c: 0, r: 0 };
  boxed.phase = 'wall';
  boxed.walls.push({ x: 1, y: 2, o: 'h', p: 1 });
  assert.equal(canPlaceWall(boxed, 2, 1, 'v'), false);
  assert.equal(wallProblem(boxed, 2, 1, 'v'), 'Can’t fully block a pawn');
});

test('landing on an opponent home square sets state.winner', () => {
  const g = createGame(2);
  const [goalC, goalR] = MODES[2].homes[1][0]; // (3, 10)
  g.pawns[0] = { p: 0, c: goalC, r: goalR - 1 };
  const won = applyMove(g, 0, { c: goalC, r: goalR });
  assert.equal(won.winner, 0);
});

test('botStep executes full move + wall turns cleanly in 2-player and 4-player modes', () => {
  for (const mode of [2, 4]) {
    let s = createGame(mode);
    for (let step = 0; step < 8 && s.winner < 0; step++) {
      const prevVersion = s.version;
      s = botStep(s);
      assert.ok(s.version > prevVersion);
      if (s.winner < 0 && s.phase === 'wall') {
        s = botStep(s);
        assert.ok(s.version > prevVersion + 1);
      }
    }
  }
});
