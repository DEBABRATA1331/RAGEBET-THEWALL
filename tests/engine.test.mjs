import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame,
  legalMoves,
  applyMove,
  applyWall,
  wallProblem,
  canPlaceWall,
  mustPass,
  goalSquares,
  calcElo,
} from '../js/engine.js';
import { botStep, bestAction } from '../js/bot.js';

function hasNestedArray(val) {
  if (Array.isArray(val)) return val.some((x) => Array.isArray(x) || hasNestedArray(x));
  if (val && typeof val === 'object') return Object.values(val).some(hasNestedArray);
  return false;
}

test('createGame initializes 9x9 boards, 1 pawn per player, and shared wall pools cleanly', () => {
  const g2 = createGame(2);
  assert.equal(g2.cols, 9);
  assert.equal(g2.rows, 9);
  assert.equal(g2.pawns.length, 2);
  assert.deepEqual(g2.pawns[0], { p: 0, c: 4, r: 8 });
  assert.deepEqual(g2.pawns[1], { p: 1, c: 4, r: 0 });
  assert.deepEqual(g2.wallsLeft, [10, 10]);
  assert.equal(hasNestedArray(g2), false);

  const g4 = createGame(4);
  assert.equal(g4.cols, 9);
  assert.equal(g4.rows, 9);
  assert.equal(g4.pawns.length, 4);
  assert.deepEqual(g4.pawns.map((p) => [p.c, p.r]), [[4, 8], [0, 4], [4, 0], [8, 4]]);
  assert.deepEqual(g4.wallsLeft, [5, 5, 5, 5]);
  assert.equal(hasNestedArray(g4), false);
});

test('legalMoves allows only 1-step orthogonal moves and blocks walls and other pawns (no jumping)', () => {
  const g = createGame(2);
  // Pawn 0 starts at (4, 8): can move up (4,7), left (3,8), right (5,8)
  const moves = legalMoves(g, 0);
  assert.deepEqual(
    moves.map((m) => `${m.c},${m.r}`).sort(),
    ['3,8', '4,7', '5,8'],
  );

  // Put rival pawn right in front at (4, 7): cannot move onto or jump over (4, 7)
  g.pawns[1] = { p: 1, c: 4, r: 7 };
  const blockedByPawn = legalMoves(g, 0);
  assert.equal(blockedByPawn.some((m) => m.c === 4 && m.r === 7), false);
  assert.equal(blockedByPawn.some((m) => m.c === 4 && m.r === 6), false);

  // Place horizontal wall directly above (4, 8) -> y = 8, x = 4
  const gWall = applyWall(g, 4, 8, 'h');
  assert.equal(gWall.turn, 1);
  gWall.turn = 0;
  gWall.pawns[1] = { p: 1, c: 4, r: 0 };
  const blockedByWall = legalMoves(gWall, 0);
  assert.equal(blockedByWall.some((m) => m.c === 4 && m.r === 7), false);
});

test('single action per turn: applyMove and applyWall each immediately advance the turn', () => {
  const g0 = createGame(2);
  const g1 = applyMove(g0, 0, { c: 4, r: 7 });
  assert.equal(g1.turn, 1);
  assert.equal(g1.moveCount, 1);
  assert.equal(g1.version, 1);

  const g2 = applyWall(g1, 4, 5, 'v');
  assert.equal(g2.turn, 0);
  assert.equal(g2.wallsLeft[1], 9);
  assert.equal(g2.walls.length, 1);
  assert.equal(g2.moveCount, 2);
});

test('shared wall pool works for both orientations and rejects overlaps, crossings, OOB, and trapping', () => {
  let g = createGame(2);
  g = applyWall(g, 4, 4, 'h');
  assert.equal(g.wallsLeft[0], 9);
  g = applyWall(g, 1, 1, 'v');
  assert.equal(g.wallsLeft[1], 9);

  assert.equal(wallProblem(g, 0, 4, 'h'), 'Off the board');
  assert.equal(wallProblem(g, 4, 4, 'h'), 'Wall already there');
  assert.equal(wallProblem(g, 3, 4, 'h'), 'Overlaps a wall');
  assert.equal(wallProblem(g, 4, 4, 'v'), 'Overlaps a wall');

  // Seal corner (0, 0) for pawn 1 with h@(1,2) and v@(2,1)
  const boxed = createGame(2);
  boxed.pawns[1] = { p: 1, c: 0, r: 0 };
  boxed.walls.push({ x: 1, y: 2, o: 'h', p: 0 });
  assert.equal(canPlaceWall(boxed, 2, 1, 'v'), false);
  assert.equal(wallProblem(boxed, 2, 1, 'v'), 'Can’t fully block a pawn');
});

test('reaching ANY square on the opposite edge wins the game', () => {
  const g = createGame(2);
  const goals = goalSquares(g, 0);
  assert.equal(goals.length, 9);
  // Move pawn 0 next to corner of rival starting row (0, 1) -> step to (0, 0)
  g.pawns[0] = { p: 0, c: 0, r: 1 };
  const won = applyMove(g, 0, { c: 0, r: 0 });
  assert.equal(won.winner, 0);

  // 4-player: seat 1 (left edge, c=0) wins by reaching ANY square on right edge (c=8)
  const g4 = createGame(4);
  g4.turn = 1;
  g4.pawns[1] = { p: 1, c: 7, r: 2 };
  const won4 = applyMove(g4, 1, { c: 8, r: 2 });
  assert.equal(won4.winner, 1);
});

test('mustPass is only true when player has zero legal moves AND zero legal walls', () => {
  const g = createGame(2);
  g.pawns[0] = { p: 0, c: 0, r: 8 };
  // Wall off (0,8) completely from moving: v@(1,8) blocks right, h@(1,8) blocks up
  g.walls.push({ x: 1, y: 8, o: 'v', p: 1 });
  g.walls.push({ x: 1, y: 8, o: 'h', p: 1 }); // wait: (1,8,'v') and (1,8,'h') would cross in normal play, use v@(1,8) and h@(1,7) + pawn at (0,7)!
  const g2 = createGame(2);
  g2.pawns[0] = { p: 0, c: 0, r: 8 };
  g2.pawns[1] = { p: 1, c: 0, r: 7 };
  g2.walls.push({ x: 1, y: 8, o: 'v', p: 1 });
  assert.equal(legalMoves(g2, 0).length, 0);
  // Still has walls -> mustPass is FALSE
  assert.equal(mustPass(g2), false);
  // Out of walls -> mustPass is TRUE
  g2.wallsLeft[0] = 0;
  assert.equal(mustPass(g2), true);
});

test('calcElo and bestAction produce valid results', () => {
  const elo = calcElo(1000, 1000, 1, 32);
  assert.deepEqual(elo, { newA: 1016, newB: 984, deltaA: 16, deltaB: -16 });

  let g = createGame(2);
  const hint = bestAction(g, { deterministic: true });
  assert.ok(hint.type === 'move' || hint.type === 'wall');
  g = botStep(g);
  assert.equal(g.turn, 1);
});

test('5-player Pentagon initializes 5 pawns, wraps around mod 15, blocks walls/pawns, and wins at center (0,0)', () => {
  const g5 = createGame(5);
  assert.equal(g5.pawns.length, 5);
  assert.deepEqual(g5.wallsLeft, [4, 4, 4, 4, 4]);
  assert.equal(hasNestedArray(g5), false);
  assert.deepEqual(goalSquares(g5, 0), [[0, 0]]);
  assert.deepEqual(goalSquares(g5, 4), [[0, 0]]);

  // Wrap-around movement at c = 0 <-> c = 14
  g5.pawns[0] = { p: 0, c: 0, r: 5 };
  const wrapMoves = legalMoves(g5, 0).map((m) => `${m.c},${m.r}`).sort();
  assert.deepEqual(wrapMoves, ['0,4', '1,5', '14,5']);

  // Spoke wall at x=0, y=4 blocks wrap-around between c=14 and c=0 on ring 5 and ring 4
  const afterSpoke = applyWall(g5, 0, 4, 'v');
  assert.equal(afterSpoke.wallsLeft[0], 3);
  afterSpoke.turn = 0;
  const blockedWrap = legalMoves(afterSpoke, 0).map((m) => `${m.c},${m.r}`).sort();
  assert.deepEqual(blockedWrap, ['0,4', '1,5']);

  // Wrap-around overlap check: h(0, 2) conflicts with h(14, 2) and h(1, 2) and v(0, 2)
  const gWall = createGame(5);
  const gWall2 = applyWall(gWall, 0, 2, 'h');
  assert.equal(wallProblem(gWall2, 14, 2, 'h'), 'Overlaps a wall');
  assert.equal(wallProblem(gWall2, 1, 2, 'h'), 'Overlaps a wall');
  assert.equal(wallProblem(gWall2, 0, 2, 'v'), 'Overlaps a wall');

  // Winning by reaching Center (0, 0) from ring 1
  const gWin = createGame(5);
  gWin.pawns[2] = { p: 2, c: 7, r: 1 };
  gWin.turn = 2;
  const won = applyMove(gWin, 2, { c: 0, r: 0 });
  assert.equal(won.winner, 2);
});
