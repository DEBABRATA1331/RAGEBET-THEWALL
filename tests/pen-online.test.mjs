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
import {
  DESK_MAP_LIST,
  resolveRoundMap,
  buildMapSpec,
  checkPenHazard,
  chooseBotShot,
} from '../pen/pen-maps.js';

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
  assert.ok(penHtml.includes('g.desk || deskCache || buildDesk(g.L.poly'));
  assert.ok(penHtml.includes('user-select:none'));
});

test('Pen Maps Step 6: All 4 desk maps are fair for every seat, hazards detect inkwell/corner/crack speed, and Hard bot aims bank shots', () => {
  assert.equal(DESK_MAP_LIST.length, 4);
  assert.equal(DESK_MAP_LIST.some((m) => m.id === 'exam'), false);

  for (const map of DESK_MAP_LIST) {
    for (const n of [2, 3, 4]) {
      const spec = buildMapSpec(n, map.id);
      assert.equal(spec.id, map.id);
      const defs = defaultPensForLayout(n);
      defs.forEach((p, idx) => {
        assert.equal(
          isPlacementValid(p.x, p.y, p.a, idx, n, map.id),
          true,
          `Default seat ${idx} on ${n}P map ${map.id} must stay clear of hazards`
        );
      });
    }
  }

  // Inkwell hole in center
  const ink = buildMapSpec(2, 'inkwell');
  const inkHit = checkPenHazard({ position: { x: ink.cx, y: ink.cy }, speed: 2 }, ink);
  assert.equal(inkHit.out, true);
  assert.equal(inkHit.reason, 'inkwell');
  assert.equal(inkHit.shout, 'Inkwell mein gaya!');
  // Placement right in the center inkwell must be rejected
  assert.equal(isPlacementValid(ink.cx, ink.cy, 0, 0, 2, 'inkwell'), false);

  // Broken corner + speed-dependent plank gap on Broken Bench
  const broken = buildMapSpec(2, 'broken');
  const cornerHit = checkPenHazard({ position: { x: 10, y: 10 }, speed: 3 }, broken);
  assert.equal(cornerHit.out, true);
  assert.equal(cornerHit.reason, 'corner');
  assert.equal(cornerHit.shout, 'Corner se uda diya!');

  const slowCrack = checkPenHazard({ position: { x: broken.cx, y: broken.cy }, speed: 2 }, broken);
  assert.equal(slowCrack.out, true);
  assert.equal(slowCrack.reason, 'crack');
  assert.equal(slowCrack.shout, 'Crack mein phas gaya!');

  const fastJump = checkPenHazard({ position: { x: broken.cx, y: broken.cy }, speed: 12 }, broken);
  assert.equal(fastJump.out, false);

  // Random resolver avoids repeating previous map
  for (let i = 0; i < 10; i++) {
    const picked = resolveRoundMap('random', 2, () => i / 10, 'inkwell');
    assert.notEqual(picked, 'inkwell');
  }
  assert.equal(resolveRoundMap('railed', 1), 'railed');
  assert.notEqual(resolveRoundMap('exam', 1), 'exam');

  // Map-aware bot shot planner returns normalized direction and power across maps + Hard rails
  const railed = buildMapSpec(2, 'railed');
  const pens = [
    { position: { x: 215, y: 462 }, angle: 0, alive: true },
    { position: { x: 215, y: 198 }, angle: 0, alive: true },
  ];
  const hardShot = chooseBotShot(pens[0], pens, railed, 'hard', () => 0.5);
  assert.ok(hardShot && Math.abs(Math.hypot(hardShot.dx, hardShot.dy) - 1) < 1e-6);
  assert.ok(hardShot.power >= 0.25 && hardShot.power <= 1);
});

test('Step 7: RAGE Pen rules, powers, stickers, maps & Firestore sync wiring', async () => {
  const { readFileSync } = await import('node:fs');
  const rulesSrc = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const fnSrc = readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  const htmlSrc = readFileSync(new URL('../pen/index.html', import.meta.url), 'utf8');
  const fsNetSrc = readFileSync(new URL('../pen/pen-fs-net.js', import.meta.url), 'utf8');

  assert.ok(rulesSrc.includes('match /peers/{pid}'));
  assert.ok(fnSrc.includes("'peers'"));
  for (const token of [
    'WHITEWASH',
    'POWERS',
    'SHOUTS',
    'STK',
    'DESK_OPTS',
    'buildMapSpec',
    'checkPenHazard',
    'createFirestorePeerTransport',
    'rbStreakNote',
    'user-select:none',
    "'/pen/pen-maps.js'",
    "'/pen/pen-fs-net.js'",
    'piconSVG',
    'drawPowerIcon',
  ]) {
    assert.ok(htmlSrc.includes(token), `Missing expected token in pen/index.html: ${token}`);
  }
  assert.ok(!htmlSrc.includes("'./pen-maps.js'") && !htmlSrc.includes("'./pen-fs-net.js'"));
  for (const forbidden of ['Exam Hall', '💧', '🧽', '🍬']) {
    assert.ok(!htmlSrc.includes(forbidden), `Forbidden token still in pen/index.html: ${forbidden}`);
  }
  for (const exp of [
    'bootRageBeatPen',
    'getPenUser',
    'ensurePenSignIn',
    'isFirebaseConfigured',
    'createFirestorePeerTransport',
    'recordPenResult',
    'encodePeerPayload',
    'decodePeerPayload',
  ]) {
    assert.ok(fsNetSrc.includes(`export ${exp === 'bootRageBeatPen' || exp === 'getPenUser' || exp === 'isFirebaseConfigured' || exp === 'encodePeerPayload' || exp === 'decodePeerPayload' ? 'function' : 'async function'} ${exp}`) || fsNetSrc.includes(`function ${exp}`));
  }

  const { encodePeerPayload, decodePeerPayload } = await import('../pen/pen-fs-net.js');
  const penState = {
    host: true,
    g: {
      ph: 'game',
      pens: [[100, 200, 0, 1], [100, 460, 0, 1]],
      pw: [[1, 1, 1], [1, 1, 1]],
      er: [[50, 60, 0, 0, 2]],
      fl: { from: [[100, 200, 0, 1]] },
    },
  };
  const encoded = encodePeerPayload(penState, 7, 1700000000000);
  const hasNested = (v, inArr = false) =>
    Array.isArray(v) ? (inArr || v.some((x) => hasNested(x, true)))
    : (v && typeof v === 'object' ? Object.values(v).some((x) => hasNested(x, false)) : false);
  assert.equal(hasNested(encoded), false);
  assert.deepEqual(decodePeerPayload(encoded), penState);
});
