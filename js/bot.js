// Classic Blockade AI + Hint recommender.
// Chooses between moving (shortest path) and placing a wall (when a rival is closer or equal
// and a wall increases that rival's path by at least 1 step).
import {
  legalMoves,
  legalWalls,
  applyMove,
  applyWall,
  playerDistance,
  distanceAvoidingPawns,
  mustPass,
  skipTurn,
} from './engine.js';

export function botMove(state, { deterministic = false } = {}) {
  const p = state.turn;
  const moves = legalMoves(state, p);
  if (!moves.length) return null;

  const options = [];
  for (const m of moves) {
    if (m.goal) return { pawn: p, to: { c: m.c, r: m.r }, goal: true };
    const next = applyMove(state, p, m);
    const dPawn = distanceAvoidingPawns(next, p);
    const dWall = playerDistance(next, p);
    // Prefer pawn-aware shortest path so two pawns in a corridor cleanly step around each other.
    const base = Number.isFinite(dPawn) ? dPawn : dWall + 0.5;
    const score = base + (deterministic ? 0 : Math.random() * 0.15);
    options.push({ c: m.c, r: m.r, score });
  }
  options.sort((a, b) => a.score - b.score);
  return { pawn: p, to: { c: options[0].c, r: options[0].r }, goal: false };
}

export function botWall(state, { deterministic = false } = {}) {
  const p = state.turn;
  if ((state.wallsLeft[p] || 0) <= 0) return null;
  const opps = state.active.map((a, i) => (a && i !== p ? i : -1)).filter((i) => i >= 0);
  if (!opps.length) return null;

  const oppDists = opps.map((o) => ({ o, d: playerDistance(state, o) }));
  oppDists.sort((a, b) => a.d - b.d);
  const leader = oppDists[0];
  const baseMe = playerDistance(state, p);

  const walls = legalWalls(state);
  if (!walls.length) return null;

  let best = null;
  for (const w of walls) {
    const s = { ...state, walls: [...state.walls, { ...w, p }] };
    const newLeaderDist = playerDistance(s, leader.o);
    const oppGain = newLeaderDist - leader.d;
    if (oppGain < 1) continue; // must increase the rival's path by at least 1 step
    const selfPenalty = playerDistance(s, p) - baseMe;
    const net = oppGain - 0.85 * selfPenalty;
    if (net <= 0) continue;
    const score = net + (deterministic ? 0 : Math.random() * 0.15);
    if (!best || score > best.score) best = { x: w.x, y: w.y, o: w.o, score };
  }
  return best ? { x: best.x, y: best.y, o: best.o } : null;
}

export function bestAction(state, { deterministic = false } = {}) {
  if (mustPass(state)) return { type: 'skip' };
  const p = state.turn;
  const mv = botMove(state, { deterministic });
  if (mv?.goal) return { type: 'move', pawn: mv.pawn, to: mv.to };

  const opps = state.active.map((a, i) => (a && i !== p ? i : -1)).filter((i) => i >= 0);
  const minOppDist = opps.length ? Math.min(...opps.map((o) => playerDistance(state, o))) : Infinity;
  const myDist = playerDistance(state, p);

  if (!mv) {
    const w = botWall(state, { deterministic }) || legalWalls(state, 1)[0];
    return w ? { type: 'wall', x: w.x, y: w.y, o: w.o } : { type: 'skip' };
  }

  // Place a wall when a rival is closer or tied and a wall increases that rival's path by >= 1 step.
  if (minOppDist <= myDist && (state.wallsLeft[p] || 0) > 0) {
    const w = botWall(state, { deterministic });
    if (w) return { type: 'wall', x: w.x, y: w.y, o: w.o };
  }

  return { type: 'move', pawn: mv.pawn, to: mv.to };
}

// Plays one full turn (either move OR wall) and returns the new state.
export function botStep(state) {
  const a = bestAction(state);
  if (a.type === 'move') return applyMove(state, a.pawn, a.to);
  if (a.type === 'wall') return applyWall(state, a.x, a.y, a.o);
  return skipTurn(state);
}
