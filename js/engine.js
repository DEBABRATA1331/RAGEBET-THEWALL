// Rage – Beat the Wall · Quoridor-style Blockade rules engine
// Pure, dependency-free and JSON/Firestore-safe (no nested arrays, no undefined).

export const MODES = {
  2: {
    cols: 9,
    rows: 9,
    walls: 10,
    edges: ['bottom', 'top'],
    starts: [[4, 8], [4, 0]],
  },
  4: {
    cols: 9,
    rows: 9,
    walls: 5,
    // clockwise: bottom, left, top, right — goal is the opposite edge
    edges: ['bottom', 'left', 'top', 'right'],
    starts: [[4, 8], [0, 4], [4, 0], [8, 4]],
  },
};

export const THEMES = {
  dark: {
    colors: ['#ff3b3b', '#2f8bff', '#2fd67a', '#ffc21a'],
    names: ['Red', 'Blue', 'Green', 'Yellow'],
  },
  light: {
    colors: ['#e53935', '#2fb364', '#2f8bff', '#f2b01e'],
    names: ['Red', 'Green', 'Blue', 'Yellow'],
  },
};

export const COLORS = THEMES.dark.colors;
export const COLOR_NAMES = THEMES.dark.names;
export const palette = (theme = 'dark') => THEMES[theme] || THEMES.dark;

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export function edgeSquares(state, edge) {
  const out = [];
  if (edge === 'bottom') {
    for (let c = 0; c < state.cols; c++) out.push([c, state.rows - 1]);
  } else if (edge === 'top') {
    for (let c = 0; c < state.cols; c++) out.push([c, 0]);
  } else if (edge === 'left') {
    for (let r = 0; r < state.rows; r++) out.push([0, r]);
  } else if (edge === 'right') {
    for (let r = 0; r < state.rows; r++) out.push([state.cols - 1, r]);
  }
  return out;
}

export function homeSquares(state, p) {
  const cfg = MODES[state.mode];
  return edgeSquares(state, cfg.edges[p]);
}

export function goalOwner(state, p) {
  return (p + state.n / 2) % state.n;
}

export function goalSquares(state, p) {
  return homeSquares(state, goalOwner(state, p));
}

export function isGoalSquare(state, p, c, r) {
  const edge = MODES[state.mode].edges[goalOwner(state, p)];
  if (edge === 'bottom') return r === state.rows - 1;
  if (edge === 'top') return r === 0;
  if (edge === 'left') return c === 0;
  if (edge === 'right') return c === state.cols - 1;
  return false;
}

export function createGame(mode = 2) {
  const cfg = MODES[mode];
  if (!cfg) throw new Error('Unknown mode ' + mode);
  const pawns = cfg.starts.map(([c, r], p) => ({ p, c, r }));
  return {
    mode,
    n: mode,
    cols: cfg.cols,
    rows: cfg.rows,
    pawns,
    walls: [],
    wallsLeft: cfg.starts.map(() => cfg.walls),
    active: cfg.starts.map(() => true),
    turn: 0,
    moveCount: 0,
    winner: -1,
    lastAction: null,
    version: 0,
  };
}

export const clone = (s) => JSON.parse(JSON.stringify(s));

// ---------- walls & adjacency ----------
const wkey = (o, x, y) => o + x + ',' + y;

export function wallSet(state) {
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
export function distance(state, c, r, goals, ws = wallSet(state), occ = null) {
  const goalSet = new Set(goals.map(([gc, gr]) => gc + ',' + gr));
  const seen = new Set([c + ',' + r]);
  let frontier = [[c, r]];
  let d = 0;
  while (frontier.length) {
    const next = [];
    for (const [x, y] of frontier) {
      if (goalSet.has(x + ',' + y)) return d;
      for (const [dc, dr] of DIRS) {
        const nx = x + dc;
        const ny = y + dr;
        const k = nx + ',' + ny;
        if (!inside(state, nx, ny) || seen.has(k) || blocked(ws, x, y, dc, dr)) continue;
        if (occ && occ.has(k)) continue;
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
  const pw = state.pawns[p];
  if (!pw || pw.c < 0 || !state.active[p]) return Infinity;
  return distance(state, pw.c, pw.r, goalSquares(state, p), ws);
}

// Shortest distance treating other active pawns as obstacles (used by AI to route around pawns).
export function distanceAvoidingPawns(state, p, ws = wallSet(state)) {
  const pw = state.pawns[p];
  if (!pw || pw.c < 0 || !state.active[p]) return Infinity;
  const occ = new Set(
    state.pawns
      .filter((q, i) => i !== p && q.c >= 0 && state.active[q.p])
      .map((q) => q.c + ',' + q.r),
  );
  return distance(state, pw.c, pw.r, goalSquares(state, p), ws, occ);
}

export function wallProblem(state, x, y, o) {
  const p = state.turn;
  if (o !== 'h' && o !== 'v') return 'Bad orientation';
  if (x < 1 || y < 1 || x > state.cols - 1 || y > state.rows - 1) return 'Off the board';
  if ((state.wallsLeft[p] || 0) <= 0) return 'No walls left';
  const ws = wallSet(state);
  if (ws.has(wkey(o, x, y))) return 'Wall already there';
  if (o === 'h' && (ws.has(wkey('h', x - 1, y)) || ws.has(wkey('h', x + 1, y)) || ws.has(wkey('v', x, y)))) return 'Overlaps a wall';
  if (o === 'v' && (ws.has(wkey('v', x, y - 1)) || ws.has(wkey('v', x, y + 1)) || ws.has(wkey('h', x, y)))) return 'Overlaps a wall';
  ws.add(wkey(o, x, y));
  // Every active pawn must keep a path to its goal edge.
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
  if ((state.wallsLeft[p] || 0) <= 0) return out;
  for (const o of ['h', 'v']) {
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
// Exactly 1 orthogonal step (up, down, left, right). No diagonal, no 2-step, no jumping over pawns.
export function legalMoves(state, pawnIdx = state.turn) {
  const pw = state.pawns[pawnIdx];
  if (!pw || pw.c < 0 || !state.active[pw.p]) return [];
  const ws = wallSet(state);
  const occupied = new Set(
    state.pawns
      .filter((q, i) => i !== pawnIdx && q.c >= 0 && state.active[q.p])
      .map((q) => q.c + ',' + q.r),
  );
  const out = [];
  for (const [dc, dr] of DIRS) {
    const nc = pw.c + dc;
    const nr = pw.r + dr;
    const k = nc + ',' + nr;
    if (!inside(state, nc, nr) || blocked(ws, pw.c, pw.r, dc, dr) || occupied.has(k)) continue;
    out.push({ c: nc, r: nr, goal: isGoalSquare(state, pw.p, nc, nr) });
  }
  return out;
}

function advanceTurn(state) {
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

export function applyMove(state, pawnIdxOrTo, maybeTo) {
  if (state.winner >= 0) throw new Error('Game over');
  let pawnIdx = pawnIdxOrTo;
  let to = maybeTo;
  if (typeof pawnIdxOrTo === 'object' && pawnIdxOrTo !== null && maybeTo === undefined) {
    to = pawnIdxOrTo;
    pawnIdx = state.turn;
  }
  const pw = state.pawns[pawnIdx];
  if (!pw || pw.p !== state.turn || !state.active[pw.p]) throw new Error('Not your pawn');
  const m = legalMoves(state, pawnIdx).find((q) => q.c === to.c && q.r === to.r);
  if (!m) throw new Error('Illegal move');
  const s = clone(state);
  const from = { c: pw.c, r: pw.r };
  s.pawns[pawnIdx].c = to.c;
  s.pawns[pawnIdx].r = to.r;
  s.moveCount++;
  s.lastAction = { type: 'move', p: state.turn, pawn: pawnIdx, from, to: { c: to.c, r: to.r } };
  s.version++;
  if (m.goal) { s.winner = state.turn; return s; }
  return advanceTurn(s);
}

export function applyWall(state, x, y, o) {
  if (state.winner >= 0) throw new Error('Game over');
  const why = wallProblem(state, x, y, o);
  if (why) throw new Error(why);
  const s = clone(state);
  s.walls.push({ x, y, o, p: state.turn });
  s.wallsLeft[state.turn]--;
  s.moveCount++;
  s.lastAction = { type: 'wall', p: state.turn, x, y, o };
  s.version++;
  return advanceTurn(s);
}

// Used when a turn times out or the player has zero legal moves AND zero legal walls.
export function skipTurn(state) {
  const s = clone(state);
  s.lastAction = { type: 'skip', p: state.turn };
  s.version++;
  return advanceTurn(s);
}

// Player leaves / resigns. Their pawn is removed from the board.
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

// A player only passes if they can't move AND can't place any wall.
export function mustPass(state) {
  if (state.winner >= 0) return false;
  const p = state.turn;
  if (legalMoves(state, p).length > 0) return false;
  if ((state.wallsLeft[p] || 0) > 0 && legalWalls(state, 1).length > 0) return false;
  return true;
}

// Standard Elo calculation (K = 32 by default).
export function calcElo(rA = 1000, rB = 1000, scoreA = 1, K = 32) {
  const expA = 1 / (1 + 10 ** ((rB - rA) / 400));
  const newA = Math.max(100, Math.round(rA + K * (scoreA - expA)));
  const newB = Math.max(100, Math.round(rB + K * ((1 - scoreA) - (1 - expA))));
  return { newA, newB, deltaA: newA - rA, deltaB: newB - rB };
}
