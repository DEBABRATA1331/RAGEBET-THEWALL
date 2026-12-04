// Simple but annoying bot: race on the shortest path, wall the leader.
import { legalMoves, legalWalls, applyMove, applyWall, playerDistance, mustPass, skipTurn } from './engine.js';

const rnd = (a) => a[Math.floor(Math.random() * a.length)];

export function botMove(state) {
  const p = state.turn;
  const options = [];
  state.pawns.forEach((pw, i) => {
    if (pw.p !== p) return;
    for (const m of legalMoves(state, i)) {
      if (m.goal) { options.length = 0; options.push({ i, m, score: -1e9 }); return; }
      const next = applyMove(state, i, m);
      options.push({ i, m, score: playerDistance(next, p) + Math.random() * 0.3 });
    }
  });
  if (!options.length) return null;
  options.sort((a, b) => a.score - b.score);
  return { pawn: options[0].i, to: { c: options[0].m.c, r: options[0].m.r } };
}

export function botWall(state) {
  const p = state.turn;
  const opps = state.active.map((a, i) => (a && i !== p ? i : -1)).filter((i) => i >= 0);
  const leaderDist = (s) => Math.min(...opps.map((o) => playerDistance(s, o)));
  const baseOpp = leaderDist(state);
  const baseMe = playerDistance(state, p);
  const walls = legalWalls(state);
  if (!walls.length) return null;
  let best = null;
  for (const w of walls) {
    const s = { ...state, walls: [...state.walls, { ...w, p }] };
    const gain = (leaderDist(s) - baseOpp) - 0.8 * (playerDistance(s, p) - baseMe) + Math.random() * 0.25;
    if (!best || gain > best.gain) best = { ...w, gain };
  }
  // If no wall really hurts anyone, drop a random one far from own path.
  if (best.gain < 0.3) best = rnd(walls);
  return { x: best.x, y: best.y, o: best.o };
}

// Plays one full action (move or wall) and returns the new state.
export function botStep(state) {
  if (mustPass(state)) return skipTurn(state);
  if (state.phase === 'move') {
    const mv = botMove(state);
    return mv ? applyMove(state, mv.pawn, mv.to) : skipTurn(state);
  }
  const w = botWall(state);
  return w ? applyWall(state, w.x, w.y, w.o) : skipTurn(state);
}
