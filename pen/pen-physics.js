// Pure physics helpers, desk layouts, free placement validation, and tournament bracket builders
// Shared by RAGE Pen online rooms, replays, and unit tests.
import { buildMapSpec, isPointClearOfHazards } from './pen-maps.js';

export const PEN_COLORS = [
  { name: 'Red', cap: '#e8322f', dark: '#8f1512' },
  { name: 'Blue', cap: '#2563eb', dark: '#163a8f' },
  { name: 'Green', cap: '#16a34a', dark: '#0c5c2a' },
  { name: 'Yellow', cap: '#f2b705', dark: '#8a6800' },
];

export const PEN_L = 120;
export const PEN_W = 10;
export const MAXDRAG = 150;
export const MAXV = 21;
export const AIR = 0.022;

export const TIMERS = {
  turnSec: 20,
  placeSec: 15,
  heartbeatMs: 10000,
  offlineMs: 30000,
  afkOutMs: 60000,
  shotTimeoutMs: 10000,
  snapMs: 300,
  aimThrottleMs: 200,
};

export function penLayout(n) {
  let poly, seatEdges;
  if (n === 2) {
    poly = [[0, 0], [430, 0], [430, 660], [0, 660]];
    seatEdges = [2, 0];
  } else if (n === 3) {
    poly = [[310, 0], [620, 537], [0, 537]];
    seatEdges = [1, 2, 0];
  } else {
    poly = [[0, 0], [580, 0], [580, 580], [0, 580]];
    seatEdges = [2, 3, 0, 1];
  }
  const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length;
  const cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
  const seats = seatEdges.map((e) => {
    const a = poly[e];
    const b = poly[(e + 1) % poly.length];
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const k = n === 3 ? 0.36 : 0.3;
    return {
      x: mx + (cx - mx) * k,
      y: my + (cy - my) * k,
      angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
    };
  });
  return { poly, seats, cx, cy, seatEdges };
}

export function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function edgeInfo(x, y, poly) {
  let best = { d: Infinity, nx: 0, ny: 0 };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const len = Math.hypot(ex, ey);
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (len * len)));
    const px = a[0] + ex * t;
    const py = a[1] + ey * t;
    const d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { d, nx: (px - x) / (d || 1), ny: (py - y) / (d || 1) };
  }
  return best;
}

export function defaultPensForLayout(n) {
  const L = penLayout(n);
  return L.seats.map((s) => ({
    x: Math.round(s.x * 100) / 100,
    y: Math.round(s.y * 100) / 100,
    a: Math.round(s.angle * 10000) / 10000,
    alive: true,
  }));
}

// Returns the player's personal placement zone triangle/band on the desk.
export function seatZonePoly(seatIdx, n) {
  const L = penLayout(n);
  const edgeIdx = L.seatEdges[seatIdx];
  if (edgeIdx === undefined) return L.poly;
  const a = L.poly[edgeIdx];
  const b = L.poly[(edgeIdx + 1) % L.poly.length];
  if (n === 2) {
    // 2P rectangle: bottom half vs top half away from the center divider
    const midY = L.cy;
    const sign = a[1] > midY ? 1 : -1;
    const bandY = midY + sign * 24;
    return [a, b, [b[0], bandY], [a[0], bandY]];
  }
  // 3P / 4P: wedge from player's own edge inward toward center (leaving 20px center gap)
  const k = 0.85;
  const ix = (p) => p[0] + (L.cx - p[0]) * k;
  const iy = (p) => p[1] + (L.cy - p[1]) * k;
  return [a, b, [ix(b), iy(b)], [ix(a), iy(a)]];
}

export function isPlacementValid(x, y, a, seatIdx, n, mapId = 'classic') {
  const L = penLayout(n);
  const zone = seatZonePoly(seatIdx, n);
  if (!inPoly(x, y, L.poly) || !inPoly(x, y, zone)) return false;
  // Require pen center and both endpoints to stay inside the desk with safe edge clearance
  const centerEdge = edgeInfo(x, y, L.poly).d;
  if (centerEdge < 22) return false;
  const hx = Math.cos(a) * (PEN_L / 2 - 4);
  const hy = Math.sin(a) * (PEN_L / 2 - 4);
  if (!inPoly(x + hx, y + hy, L.poly) || !inPoly(x - hx, y - hy, L.poly)) return false;
  if (edgeInfo(x + hx, y + hy, L.poly).d < 10 || edgeInfo(x - hx, y - hy, L.poly).d < 10) return false;
  const mapSpec = buildMapSpec(n, mapId);
  if (!isPointClearOfHazards(x, y, a, mapSpec)) return false;
  return true;
}

export function sanitizePlacement(p, seatIdx, n, mapId = 'classic') {
  const def = defaultPensForLayout(n)[seatIdx];
  if (!p || typeof p.x !== 'number' || typeof p.y !== 'number' || typeof p.a !== 'number') {
    return { x: def.x, y: def.y, a: def.a };
  }
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.a)) {
    return { x: def.x, y: def.y, a: def.a };
  }
  if (!isPlacementValid(p.x, p.y, p.a, seatIdx, n, mapId)) {
    return { x: def.x, y: def.y, a: def.a };
  }
  return {
    x: Math.round(p.x * 100) / 100,
    y: Math.round(p.y * 100) / 100,
    a: Math.round(p.a * 10000) / 10000,
  };
}

// Exact deterministic spin calculation shared by shooter and all replay phones.
export function calcFlickAngularVelocity(penPos, gx, gy, dx, dy, power, spinJitter = 0) {
  const rx = gx - penPos.x;
  const ry = gy - penPos.y;
  const lever = (rx * dy - ry * dx) / (PEN_L / 2);
  return (lever * 0.42 + spinJitter) * power;
}

export function nextAliveSeat(turn, pens) {
  const n = pens.length;
  if (!n) return 0;
  let t = turn;
  for (let i = 0; i < n; i++) {
    t = (t + 1) % n;
    if (pens[t]?.alive) return t;
  }
  return turn;
}

export function buildCupMatches(players, size = 4, rndFn = Math.random) {
  const ps = [...players];
  for (let i = ps.length - 1; i > 0; i--) {
    const j = Math.floor(rndFn() * (i + 1));
    [ps[i], ps[j]] = [ps[j], ps[i]];
  }
  const rounds = Math.log2(size);
  const matches = [];
  for (let r = 0; r < rounds; r++) {
    const count = size / (2 ** (r + 1));
    for (let s = 0; s < count; s++) {
      matches.push({
        idx: matches.length,
        round: r,
        slot: s,
        a: r === 0 ? ps[s * 2] : null,
        b: r === 0 ? ps[s * 2 + 1] : null,
        room: null,
        winner: null,
        auto: false,
      });
    }
  }
  return matches;
}
