// Symmetric Desk Maps, Raised Rails, Danger Gaps, Cover Objects, Hazard Checks & Map-Aware Bot AI for RAGE Pen.

const DESK_PEN_L = 120;
const DESK_MAXV = 21;
const DESK_AIR = 0.022;

const MAP_BOT_DIFF = {
  easy: { err: 0.28, pow: 0.62 },
  normal: { err: 0.13, pow: 0.78 },
  hard: { err: 0.05, pow: 0.95 },
};

export const DESK_MAP_LIST = [
  { id: 'classic', name: 'Classic', desc: 'Plain desk · fast & brutal' },
  { id: 'railed', name: 'Railed', desc: 'Middle side rails · bank shots & defense' },
  { id: 'inkwell', name: 'Inkwell', desc: 'Centre inkwell hole · corner rails' },
  { id: 'broken', name: 'Broken Bench', desc: 'Broken corners · plank crack across middle' },
  { id: 'exam', name: 'Exam Hall', desc: 'Rails with 2 narrow gaps & desk cover' },
];

const RANDOM_ORDER = ['railed', 'inkwell', 'broken', 'exam', 'classic'];

export function resolveRoundMap(setting = 'random', round = 1, rndFn = Math.random, prevMapId = null) {
  if (setting && setting !== 'random' && DESK_MAP_LIST.some((m) => m.id === setting)) {
    return setting;
  }
  const pool = round === 1
    ? ['railed', 'inkwell', 'broken']
    : RANDOM_ORDER.filter((id) => id !== prevMapId);
  const idx = Math.floor(rndFn() * pool.length);
  return pool[Math.max(0, Math.min(pool.length - 1, idx))];
}

function baseGeometry(n) {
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
  return { poly, cx, cy, seatEdges };
}

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSeg(px, py, x1, y1, x2, y2) {
  const ex = x2 - x1, ey = y2 - y1;
  const lenSq = ex * ex + ey * ey || 1;
  const t = Math.max(0, Math.min(1, ((px - x1) * ex + (py - y1) * ey) / lenSq));
  const qx = x1 + ex * t, qy = y1 + ey * t;
  return { d: Math.hypot(px - qx, py - qy), qx, qy };
}

function edgeRayInfo(x, y, poly) {
  let best = { d: Infinity, nx: 0, ny: 0 };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const hit = distToSeg(x, y, a[0], a[1], b[0], b[1]);
    if (hit.d < best.d) {
      best = { d: hit.d, nx: (hit.qx - x) / (hit.d || 1), ny: (hit.qy - y) / (hit.d || 1) };
    }
  }
  return best;
}

function edgeRail(poly, edgeIdx, t0, t1, cx, cy, thickness = 14) {
  const a = poly[edgeIdx];
  const b = poly[(edgeIdx + 1) % poly.length];
  const ex = b[0] - a[0], ey = b[1] - a[1];
  const len = Math.hypot(ex, ey);
  const mx = a[0] + ex * ((t0 + t1) / 2);
  const my = a[1] + ey * ((t0 + t1) / 2);
  const angle = Math.atan2(ey, ex);
  // Nudge inward slightly so rails sit flush along the inside border of the desk
  const nx = (cx - mx) / (Math.hypot(cx - mx, cy - my) || 1);
  const ny = (cy - my) / (Math.hypot(cx - mx, cy - my) || 1);
  return {
    x: Math.round((mx + nx * (thickness * 0.45)) * 100) / 100,
    y: Math.round((my + ny * (thickness * 0.45)) * 100) / 100,
    w: Math.round(len * (t1 - t0) * 100) / 100,
    h: thickness,
    a: Math.round(angle * 10000) / 10000,
  };
}

function cornerCutTriangle(poly, cornerIdx, cutLen) {
  const prev = poly[(cornerIdx - 1 + poly.length) % poly.length];
  const curr = poly[cornerIdx];
  const next = poly[(cornerIdx + 1) % poly.length];
  const u1 = Math.hypot(prev[0] - curr[0], prev[1] - curr[1]) || 1;
  const u2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]) || 1;
  return [
    [curr[0], curr[1]],
    [curr[0] + ((prev[0] - curr[0]) / u1) * cutLen, curr[1] + ((prev[1] - curr[1]) / u1) * cutLen],
    [curr[0] + ((next[0] - curr[0]) / u2) * cutLen, curr[1] + ((next[1] - curr[1]) / u2) * cutLen],
  ];
}

export function buildMapSpec(n, mapId = 'classic') {
  const { poly, cx, cy } = baseGeometry(n);
  const meta = DESK_MAP_LIST.find((m) => m.id === mapId) || DESK_MAP_LIST[0];
  const rails = [];
  const holes = [];
  const brokenCorners = [];
  const plankGaps = [];
  const objects = [];

  if (meta.id === 'railed') {
    if (n === 2) {
      // Middle of both long vertical sides
      rails.push(edgeRail(poly, 1, 0.24, 0.76, cx, cy));
      rails.push(edgeRail(poly, 3, 0.24, 0.76, cx, cy));
      // Two small symmetric school erasers flanking center
      objects.push({ x: cx - 108, y: cy, w: 38, h: 18, a: 0, kind: 'eraser' });
      objects.push({ x: cx + 108, y: cy, w: 38, h: 18, a: 0, kind: 'eraser' });
    } else {
      for (let i = 0; i < poly.length; i++) {
        rails.push(edgeRail(poly, i, 0.27, 0.73, cx, cy));
      }
    }
  } else if (meta.id === 'inkwell') {
    holes.push({ x: cx, y: cy, r: n === 3 ? 38 : 44, kind: 'inkwell' });
    for (let i = 0; i < poly.length; i++) {
      rails.push(edgeRail(poly, i, 0.04, 0.25, cx, cy));
      rails.push(edgeRail(poly, i, 0.75, 0.96, cx, cy));
    }
  } else if (meta.id === 'broken') {
    if (n === 2) {
      // 180-degree symmetric opposite corners + plank crack across exact middle
      brokenCorners.push(cornerCutTriangle(poly, 0, 102));
      brokenCorners.push(cornerCutTriangle(poly, 2, 102));
      plankGaps.push({ x1: 12, y1: cy, x2: 418, y2: cy, halfW: 11, jumpSpeed: 5.2 });
    } else {
      for (let i = 0; i < poly.length; i++) {
        brokenCorners.push(cornerCutTriangle(poly, i, n === 3 ? 90 : 88));
      }
      // Small symmetric center seam for 3P/4P
      plankGaps.push({ x1: cx - 80, y1: cy, x2: cx + 80, y2: cy, halfW: 10, jumpSpeed: 5.2 });
    }
  } else if (meta.id === 'exam') {
    if (n === 2) {
      // Full rails along top/bottom ends + side rails leaving two symmetric center knockout gaps
      rails.push(edgeRail(poly, 0, 0.03, 0.97, cx, cy));
      rails.push(edgeRail(poly, 2, 0.03, 0.97, cx, cy));
      rails.push(edgeRail(poly, 1, 0.03, 0.40, cx, cy));
      rails.push(edgeRail(poly, 1, 0.60, 0.97, cx, cy));
      rails.push(edgeRail(poly, 3, 0.03, 0.40, cx, cy));
      rails.push(edgeRail(poly, 3, 0.60, 0.97, cx, cy));
      // Compact center cover splitting lanes cleanly along y = cy (never inside seat zones)
      objects.push({ x: cx - 86, y: cy, w: 72, h: 18, a: 0, kind: 'geometry' });
      objects.push({ x: cx + 86, y: cy, w: 30, h: 24, a: 0, kind: 'sharpener' });
    } else {
      for (let i = 0; i < poly.length; i++) {
        rails.push(edgeRail(poly, i, 0.04, 0.36, cx, cy));
        rails.push(edgeRail(poly, i, 0.64, 0.96, cx, cy));
      }
      objects.push({ x: cx, y: cy, w: 46, h: 22, a: 0, kind: 'eraser' });
    }
  }

  return {
    id: meta.id,
    name: meta.name,
    desc: meta.desc,
    n,
    poly,
    cx,
    cy,
    rails,
    holes,
    brokenCorners,
    plankGaps,
    objects,
  };
}

export function checkPenHazard(pen, mapSpec) {
  const x = pen.position ? pen.position.x : pen.x;
  const y = pen.position ? pen.position.y : pen.y;
  const speed = pen.speed ?? (pen.velocity ? Math.hypot(pen.velocity.x, pen.velocity.y) : 0);

  if (!mapSpec) {
    return { out: false, reason: null, shout: '' };
  }
  if (!pointInPoly(x, y, mapSpec.poly)) {
    return {
      out: true,
      reason: 'edge',
      shout: mapSpec.id === 'exam' ? 'Gap se bahar!' : 'Desk se baahar!',
    };
  }
  for (const tri of mapSpec.brokenCorners || []) {
    if (pointInPoly(x, y, tri)) {
      return { out: true, reason: 'corner', shout: 'Corner se uda diya!' };
    }
  }
  for (const h of mapSpec.holes || []) {
    if (Math.hypot(x - h.x, y - h.y) < h.r) {
      return { out: true, reason: 'inkwell', shout: 'Inkwell mein gaya!' };
    }
  }
  for (const gap of mapSpec.plankGaps || []) {
    const seg = distToSeg(x, y, gap.x1, gap.y1, gap.x2, gap.y2);
    if (seg.d <= gap.halfW && speed < gap.jumpSpeed) {
      return { out: true, reason: 'crack', shout: 'Crack mein phas gaya!' };
    }
  }
  return { out: false, reason: null, shout: '' };
}

function pointNearRotatedRect(px, py, rect, margin = 12) {
  const ca = Math.cos(-rect.a), sa = Math.sin(-rect.a);
  const dx = px - rect.x, dy = py - rect.y;
  const lx = dx * ca - dy * sa;
  const ly = dx * sa + dy * ca;
  return Math.abs(lx) <= rect.w / 2 + margin && Math.abs(ly) <= rect.h / 2 + margin;
}

export function isPointClearOfHazards(x, y, a, mapSpec) {
  if (!mapSpec || mapSpec.id === 'classic') return true;
  const samples = [[x, y]];
  const hx = Math.cos(a) * (DESK_PEN_L * 0.44);
  const hy = Math.sin(a) * (DESK_PEN_L * 0.44);
  samples.push([x + hx, y + hy], [x - hx, y - hy]);

  for (const [sx, sy] of samples) {
    for (const tri of mapSpec.brokenCorners || []) {
      if (pointInPoly(sx, sy, tri)) return false;
    }
    for (const h of mapSpec.holes || []) {
      if (Math.hypot(sx - h.x, sy - h.y) < h.r + 14) return false;
    }
    for (const gap of mapSpec.plankGaps || []) {
      if (distToSeg(sx, sy, gap.x1, gap.y1, gap.x2, gap.y2).d <= gap.halfW + 14) return false;
    }
    for (const rail of mapSpec.rails || []) {
      if (pointNearRotatedRect(sx, sy, rail, 10)) return false;
    }
    for (const obj of mapSpec.objects || []) {
      if (pointNearRotatedRect(sx, sy, obj, 12)) return false;
    }
  }
  return true;
}

export function addMapBodiesToWorld(Matter, world, mapSpec) {
  if (!mapSpec) return [];
  const { Bodies, Composite } = Matter;
  const created = [];

  for (const rail of mapSpec.rails || []) {
    const b = Bodies.rectangle(rail.x, rail.y, rail.w, rail.h, {
      isStatic: true,
      angle: rail.a,
      restitution: 0.85,
      friction: 0.04,
      chamfer: { radius: 4 },
      label: 'rail',
    });
    created.push(b);
  }
  for (const obj of mapSpec.objects || []) {
    const b = Bodies.rectangle(obj.x, obj.y, obj.w, obj.h, {
      isStatic: true,
      angle: obj.a,
      restitution: 0.8,
      friction: 0.08,
      chamfer: { radius: 4 },
      label: obj.kind || 'cover',
    });
    created.push(b);
  }
  if (created.length) Composite.add(world, created);
  return created;
}

function segmentIntersectsCircle(x1, y1, x2, y2, cx, cy, r) {
  return distToSeg(cx, cy, x1, y1, x2, y2).d <= r;
}

function segmentHitsObject(x1, y1, x2, y2, objs) {
  for (const o of objs) {
    if (distToSeg(o.x, o.y, x1, y1, x2, y2).d <= Math.max(o.w, o.h) * 0.55) return true;
  }
  return false;
}

export function chooseBotShot(me, pens, mapSpec, diffKey = 'normal', rndFn = Math.random) {
  const D = MAP_BOT_DIFF[diffKey] || MAP_BOT_DIFF.normal;
  const poly = mapSpec.poly;
  let best = null;

  for (const t of pens) {
    if (!t.alive || t === me) continue;
    const dx = t.position.x - me.position.x;
    const dy = t.position.y - me.position.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist, uy = dy / dist;

    // 1. Direct push scoring
    const edge = edgeRayInfo(t.position.x, t.position.y, poly);
    let pushScore = ux * edge.nx + uy * edge.ny;
    let hazardBonus = 0;

    // Bonus if target can be pushed into an inkwell hole
    for (const h of mapSpec.holes || []) {
      const hdx = h.x - t.position.x, hdy = h.y - t.position.y;
      const hd = Math.hypot(hdx, hdy) || 1;
      const align = ux * (hdx / hd) + uy * (hdy / hd);
      if (align > 0.72) hazardBonus += align * (1.8 - Math.min(1.4, hd / 200));
    }

    // Penalize pushing into a raised rail (rival bounces instead of falling!)
    const exitX = t.position.x + ux * (edge.d + 4);
    const exitY = t.position.y + uy * (edge.d + 4);
    const hitsRailAtExit = (mapSpec.rails || []).some((rl) => pointNearRotatedRect(exitX, exitY, rl, 12));
    if (hitsRailAtExit) pushScore -= 1.1;

    // Bonus if pushing into plank gap or broken corner
    for (const tri of mapSpec.brokenCorners || []) {
      const tcx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
      const tcy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
      const cd = Math.hypot(tcx - t.position.x, tcy - t.position.y) || 1;
      const align = ux * ((tcx - t.position.x) / cd) + uy * ((tcy - t.position.y) / cd);
      if (align > 0.7) hazardBonus += align * 1.1;
    }

    // Avoid shooting blindly through desk cover objects or self-dropping into holes
    let penalty = 0;
    if (segmentHitsObject(me.position.x, me.position.y, t.position.x, t.position.y, mapSpec.objects || [])) {
      penalty += 1.4;
    }
    for (const h of mapSpec.holes || []) {
      if (segmentIntersectsCircle(me.position.x, me.position.y, t.position.x, t.position.y, h.x, h.y, h.r + 12)) {
        penalty += 1.3;
      }
    }
    const after = edgeRayInfo(t.position.x + ux * 40, t.position.y + uy * 40, poly);
    if (after.d < 55) penalty += 0.55;

    const travel = dist + 110 + Math.min(200, edge.d);
    const score = pushScore * 2 + hazardBonus - edge.d / 220 - dist / 900 - penalty + rndFn() * 0.25;
    if (!best || score > best.score) best = { ux, uy, dist: travel, score };

    // 2. Hard bot also checks bank shots off raised rails!
    if (diffKey === 'hard' && (mapSpec.rails || []).length) {
      for (const rail of mapSpec.rails) {
        const nx = -Math.sin(rail.a), ny = Math.cos(rail.a);
        // Reflect target across rail plane
        const dPlane = (t.position.x - rail.x) * nx + (t.position.y - rail.y) * ny;
        const rx = t.position.x - 2 * dPlane * nx;
        const ry = t.position.y - 2 * dPlane * ny;
        const bdx = rx - me.position.x, bdy = ry - me.position.y;
        const bDist = Math.hypot(bdx, bdy) || 1;
        const bux = bdx / bDist, buy = bdy / bDist;
        // Check bounce point actually lies near this rail segment
        const denom = bux * nx + buy * ny;
        if (Math.abs(denom) < 0.05) continue;
        const tHit = ((rail.x - me.position.x) * nx + (rail.y - me.position.y) * ny) / denom;
        if (tHit <= 20) continue;
        const hx = me.position.x + bux * tHit, hy = me.position.y + buy * tHit;
        if (!pointNearRotatedRect(hx, hy, rail, 8)) continue;
        if (segmentHitsObject(me.position.x, me.position.y, hx, hy, mapSpec.objects || [])) continue;

        const bScore = 1.6 - bDist / 900 + rndFn() * 0.15;
        if (!best || bScore > best.score) best = { ux: bux, uy: buy, dist: bDist + 130, score: bScore };
      }
    }
  }

  if (!best) return null;
  const err = (rndFn() - 0.5) * 2 * D.err;
  const ang = Math.atan2(best.uy, best.ux) + err;
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const power = Math.max(0.3, Math.min(1, best.dist / (DESK_MAXV / DESK_AIR))) * D.pow;
  const off = (rndFn() - 0.5) * DESK_PEN_L * 0.7;
  const gx = me.position.x + Math.cos(me.angle) * off;
  const gy = me.position.y + Math.sin(me.angle) * off;
  return { gx, gy, dx, dy, power };
}
