// Rage – Beat the Wall · rules engine
// Pure, dependency-free and JSON/Firestore-safe (no nested arrays, no undefined).

export const MODES = {
  2: {
    cols: 11, rows: 14, walls: 9,
    // home squares per player [c, r]; you win by reaching an opponent's home
    homes: [
      [[3, 3], [7, 3]],
      [[3, 10], [7, 10]],
    ],
  },
  4: {
    cols: 13, rows: 13, walls: 5,
    // seats go clockwise: TL, TR, BR, BL — goal is the diagonally opposite corner
    homes: [
      [[1, 3], [3, 1]],
      [[9, 1], [11, 3]],
      [[11, 9], [9, 11]],
      [[3, 11], [1, 9]],
    ],
  },
};

export const COLORS = ['#ff3b3b', '#2f8bff', '#2fd67a', '#ffc21a'];
export const COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow'];
export const MAX_STEPS = 2;

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export function goalOwner(state, p) {
  return (p + state.n / 2) % state.n;
}

export function goalSquares(state, p) {
  return MODES[state.mode].homes[goalOwner(state, p)];
}

export function createGame(mode = 2) {
  const cfg = MODES[mode];
  if (!cfg) throw new Error('Unknown mode ' + mode);
  const pawns = [];
  cfg.homes.forEach((hs, p) => hs.forEach(([c, r]) => pawns.push({ p, c, r })));
  return {
    mode, n: mode, cols: cfg.cols, rows: cfg.rows,
    pawns,
    walls: [],
    wallsLeft: cfg.homes.map(() => ({ h: cfg.walls, v: cfg.walls })),
    active: cfg.homes.map(() => true),
    turn: 0,
    phase: 'move',
    movedPawn: -1,
    moveCount: 0,
    winner: -1,
    lastAction: null,
    version: 0,
  };
}

export const clone = (s) => JSON.parse(JSON.stringify(s));

// ---------- walls & adjacency ----------
const wkey = (o, x, y) => o + x + ',' + y;

function wallSet(state) {
  const s = new Set();
  for (const w of state.walls) s.add(wkey(w.o, w.x, w.y));
  return s;
}

function inside(state, c, r) {
  return c >= 0 && r >= 0 && c < state.cols && r < state.rows;
}

// Is the step from (c,r) in direction (dc,dr) blocked by a wall?
function blocked(ws, c, r, dc, dr) {
  if (dr === 1) return ws.has(wkey('h', c, r + 1)) || ws.has(wkey('h', c + 1, r + 1));
  if (dr === -1) return ws.has(wkey('h', c, r)) || ws.has(wkey('h', c + 1, r));
  if (dc === 1) return ws.has(wkey('v', c + 1, r)) || ws.has(wkey('v', c + 1, r + 1));
  if (dc === -1) return ws.has(wkey('v', c, r)) || ws.has(wkey('v', c, r + 1));
  return false;
}

// Shortest wall-aware distance from (c,r) to any goal square (pawns ignored).
export function distance(state, c, r, goals, ws = wallSet(state)) {
  const goalSet = new Set(goals.map(([gc, gr]) => gc + ',' + gr));
  const seen = new Set([c + ',' + r]);
  let frontier = [[c, r]];
  let d = 0;
  while (frontier.length) {
    const next = [];
    for (const [x, y] of frontier) {
      if (goalSet.has(x + ',' + y)) return d;
      for (const [dc, dr] of DIRS) {
        const nx = x + dc, ny = y + dr;
        const k = nx + ',' + ny;
        if (!inside(state, nx, ny) || seen.has(k) || blocked(ws, x, y, dc, dr)) continue;
        seen.add(k);
        next.push([nx, ny]);
      }
    }
    frontier = next;
    d++;
  }
  return Infinity;
}

export function playerDistance(state, p, ws = wallSet(state)) {
  const goals = goalSquares(state, p);
  let best = Infinity;
  state.pawns.forEach((pw) => {
    if (pw.p === p && pw.c >= 0) best = Math.min(best, distance(state, pw.c, pw.r, goals, ws));
  });
  return best;
}

export function wallProblem(state, x, y, o) {
  const p = state.turn;
  if (o !== 'h' && o !== 'v') return 'Bad orientation';
  if (x < 1 || y < 1 || x > state.cols - 1 || y > state.rows - 1) return 'Off the board';
  if (state.wallsLeft[p][o] <= 0) return 'No ' + (o === 'h' ? 'horizontal' : 'vertical') + ' walls left';
  const ws = wallSet(state);
  if (ws.has(wkey(o, x, y))) return 'Wall already there';
  if (o === 'h' && (ws.has(wkey('h', x - 1, y)) || ws.has(wkey('h', x + 1, y)) || ws.has(wkey('v', x, y)))) return 'Overlaps a wall';
  if (o === 'v' && (ws.has(wkey('v', x, y - 1)) || ws.has(wkey('v', x, y + 1)) || ws.has(wkey('h', x, y)))) return 'Overlaps a wall';
  ws.add(wkey(o, x, y));
  // Every pawn still in the game must keep a path to its goal.
  for (const pw of state.pawns) {
    if (pw.c < 0 || !state.active[pw.p]) continue;
    if (distance(state, pw.c, pw.r, goalSquares(state, pw.p), ws) === Infinity) return 'Can’t fully block a pawn';
  }
  return null;
}

export const canPlaceWall = (state, x, y, o) => wallProblem(state, x, y, o) === null;

export function legalWalls(state, limit = Infinity) {
  const out = [];
  const p = state.turn;
  for (const o of ['h', 'v']) {
    if (state.wallsLeft[p][o] <= 0) continue;
    for (let x = 1; x < state.cols; x++) {
      for (let y = 1; y < state.rows; y++) {
        if (canPlaceWall(state, x, y, o)) {
          out.push({ x, y, o });
          if (out.length >= limit) return out;
        }
      }
    }
  }
  return out;
}

// ---------- pawn movement ----------
// A pawn moves 1 or 2 orthogonal steps (it may turn between steps). It can hop
// over other pawns but never through walls, and can't end on another pawn
// unless that square is one of its goals.
export function legalMoves(state, pawnIdx) {
  const pw = state.pawns[pawnIdx];
  if (!pw || pw.c < 0) return [];
  const ws = wallSet(state);
  const occupied = new Set(state.pawns.filter((q, i) => i !== pawnIdx && q.c >= 0).map((q) => q.c + ',' + q.r));
  const goals = new Set(goalSquares(state, pw.p).map(([c, r]) => c + ',' + r));
  const result = new Map();
  const start = pw.c + ',' + pw.r;
  const walk = (c, r, steps, visited) => {
    if (steps === MAX_STEPS) return;
    for (const [dc, dr] of DIRS) {
      const nc = c + dc, nr = r + dr;
      const k = nc + ',' + nr;
      if (!inside(state, nc, nr) || visited.has(k) || blocked(ws, c, r, dc, dr)) continue;
      const isGoal = goals.has(k);
      if (!occupied.has(k) || isGoal) result.set(k, { c: nc, r: nr, goal: isGoal });
      if (isGoal) continue; // landing on a goal ends the move
      const v = new Set(visited); v.add(k);
      walk(nc, nr, steps + 1, v);
    }
  };
  walk(pw.c, pw.r, 0, new Set([start]));
  result.delete(start);
  return [...result.values()];
}

function hasAnyMove(state, p) {
  return state.pawns.some((pw, i) => pw.p === p && legalMoves(state, i).length > 0);
}

function advanceTurn(state) {
  state.phase = 'move';
  state.movedPawn = -1;
  for (let k = 1; k <= state.n; k++) {
    const p = (state.turn + k) % state.n;
    if (state.active[p]) { state.turn = p; return state; }
  }
  return state;
}

function checkLastStanding(state) {
  const alive = state.active.map((a, i) => (a ? i : -1)).filter((i) => i >= 0);
  if (alive.length === 1 && state.winner < 0) state.winner = alive[0];
}

export function applyMove(state, pawnIdx, to) {
  if (state.winner >= 0) throw new Error('Game over');
  if (state.phase !== 'move') throw new Error('Place a wall first');
  const pw = state.pawns[pawnIdx];
  if (!pw || pw.p !== state.turn) throw new Error('Not your pawn');
  const m = legalMoves(state, pawnIdx).find((q) => q.c === to.c && q.r === to.r);
  if (!m) throw new Error('Illegal move');
  const s = clone(state);
  const from = { c: pw.c, r: pw.r };
  s.pawns[pawnIdx].c = to.c;
  s.pawns[pawnIdx].r = to.r;
  s.moveCount++;
  s.movedPawn = pawnIdx;
  s.lastAction = { type: 'move', p: state.turn, pawn: pawnIdx, from, to: { c: to.c, r: to.r } };
  s.version++;
  if (m.goal) { s.winner = state.turn; return s; }
  const left = s.wallsLeft[s.turn];
  if (left.h + left.v > 0 && legalWalls(s, 1).length) s.phase = 'wall';
  else advanceTurn(s);
  return s;
}

export function applyWall(state, x, y, o) {
  if (state.winner >= 0) throw new Error('Game over');
  if (state.phase !== 'wall') throw new Error('Move a pawn first');
  const why = wallProblem(state, x, y, o);
  if (why) throw new Error(why);
  const s = clone(state);
  s.walls.push({ x, y, o, p: state.turn });
  s.wallsLeft[state.turn][o]--;
  s.lastAction = { type: 'wall', p: state.turn, x, y, o };
  s.version++;
  return advanceTurn(s);
}

// Used when a turn times out or the player is stuck.
export function skipTurn(state) {
  const s = clone(state);
  s.lastAction = { type: 'skip', p: state.turn };
  s.version++;
  return advanceTurn(s);
}

// Player leaves / forfeits. Their pawns are removed from the board.
export function removePlayer(state, p) {
  const s = clone(state);
  if (!s.active[p]) return s;
  s.active[p] = false;
  s.pawns.forEach((pw) => { if (pw.p === p) { pw.c = -1; pw.r = -1; } });
  s.lastAction = { type: 'leave', p };
  s.version++;
  checkLastStanding(s);
  if (s.winner < 0 && s.turn === p) advanceTurn(s);
  return s;
}

export function wallsPlacedBy(state, p) {
  return state.walls.filter((w) => w.p === p).length;
}

// If the current player has no legal pawn move at all, they must pass.
export function mustPass(state) {
  return state.winner < 0 && state.phase === 'move' && !hasAnyMove(state, state.turn);
}
