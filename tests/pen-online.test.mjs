import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  penLayout,
  inPoly,
  edgeInfo,
  defaultPensForLayout,
  isPlacementValid,
  sanitizePlacement,
  calcFlickAngularVelocity,
  nextAliveSeat,
  buildCupMatches,
} from '../pen/pen-physics.js';

test('Pen Online Step 1: firestore.rules enforces penRooms, secret placements, penCups, and 24h cleanup', () => {
  const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.ok(rules.includes('match /penRooms/{code}'));
  assert.ok(rules.includes('match /placements/{uid}'));
  assert.ok(rules.includes("status != 'placing'"));
  assert.ok(rules.includes('match /penCups/{code}'));
  assert.ok(rules.includes('match /sideGames/{uid}/games/{gameId}'));

  const fnCode = fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  assert.ok(fnCode.includes('export const cleanupOldPenRooms'));
  assert.ok(fnCode.includes("where('createdAt', '<', cutoff)"));
});

test('Pen Online Step 2: penLayout(2/3/4), inPoly, edgeInfo, and placement sanitization', () => {
  for (const n of [2, 3, 4]) {
    const L = penLayout(n);
    assert.equal(L.seats.length, n);
    assert.equal(inPoly(L.cx, L.cy, L.poly), true);
    assert.equal(inPoly(-50, -50, L.poly), false);
    const defs = defaultPensForLayout(n);
    assert.equal(defs.length, n);
    defs.forEach((p, idx) => {
      assert.equal(isPlacementValid(p.x, p.y, p.a, idx, n), true);
    });
  }

  // Invalid out-of-bounds or wrong-half placement falls back safely to default seat
  const fallback = sanitizePlacement({ x: 9999, y: -500, a: 0 }, 0, 2);
  const def0 = defaultPensForLayout(2)[0];
  assert.equal(fallback.x, def0.x);
  assert.equal(fallback.y, def0.y);

  // Near-edge placement (<22px) fails validation
  const edgeD = edgeInfo(10, 330, penLayout(2).poly).d;
  assert.ok(edgeD < 22);
  assert.equal(isPlacementValid(10, 500, 0, 0, 2), false);
});

test('Pen Online Step 3: Deterministic shot angular velocity & nextAliveSeat turn order', () => {
  const pos = { x: 215, y: 462 };
  const av1 = calcFlickAngularVelocity(pos, 250, 462, 0, -1, 0.85, 0.012);
  const av2 = calcFlickAngularVelocity(pos, 250, 462, 0, -1, 0.85, 0.012);
  assert.equal(av1, av2);
  assert.ok(av1 < 0);

  const pens = [
    { alive: true },
    { alive: false },
    { alive: true },
    { alive: false },
  ];
  assert.equal(nextAliveSeat(0, pens), 2);
  assert.equal(nextAliveSeat(2, pens), 0);
});

test('Pen Online Step 4: Online knockout bracket builder (4P & 8P)', () => {
  const p4 = [1, 2, 3, 4].map((i) => ({ uid: 'u' + i, name: 'P' + i, bot: false }));
  const m4 = buildCupMatches(p4, 4, () => 0.1);
  assert.equal(m4.length, 3); // 2 semis + 1 final
  assert.ok(m4[0].a && m4[0].b);
  assert.ok(m4[1].a && m4[1].b);
  assert.equal(m4[2].a, null);
  assert.equal(m4[2].round, 1);

  const p8 = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ uid: 'u' + i, name: 'P' + i, bot: false }));
  const m8 = buildCupMatches(p8, 8, () => 0.2);
  assert.equal(m8.length, 7); // 4 QF + 2 SF + 1 F
  assert.equal(m8.filter((m) => m.round === 0).length, 4);
});

test('Pen Online Step 5: makeCard handles online desk fallback safely without null deskCache crash', () => {
  const penHtml = fs.readFileSync(new URL('../pen/index.html', import.meta.url), 'utf8');
  assert.ok(penHtml.includes('g.desk || deskCache || buildDesk(g.L.poly)'));
  assert.ok(penHtml.includes('user-select:none'));
});
