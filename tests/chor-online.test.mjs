import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SIDE_GAMES } from '../js/sidegames-config.js';
import { evaluateSideGameBadges } from '../js/sidegames.js';
import { encodePeerPayload, decodePeerPayload } from '../chor/chor-fs-net.js';

test('RAGE Chor wiring: Firestore rules, cleanup, encrypted online transport & Last Bench config', () => {
  const rulesSrc = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const fnSrc = fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  const htmlSrc = fs.readFileSync(new URL('../chor/index.html', import.meta.url), 'utf8');
  const fsNetSrc = fs.readFileSync(new URL('../chor/chor-fs-net.js', import.meta.url), 'utf8');
  const voiceSrc = fs.readFileSync(new URL('../chor/chor-voice.js', import.meta.url), 'utf8');

  assert.ok(rulesSrc.includes('match /chorRooms/{code}'));
  assert.ok(rulesSrc.includes('chorRooms/$(code)') && rulesSrc.includes('match /peers/{pid}'));
  assert.ok(rulesSrc.includes('match /signals/{sid}'));
  assert.ok(fnSrc.includes("collection('chorRooms')") && fnSrc.includes("'signals'"));
  assert.ok(voiceSrc.includes('export function createVoiceMesh'));

  for (const token of [
    "'/chor/chor-fs-net.js'",
    "'/chor/chor-voice.js'",
    'createFirestoreChorTransport',
    'createVoiceMesh',
    'micBtn',
    'speaking',
    'rbStreakNote',
    'user-select:none',
    'RAGE CHOR',
    'ECDH',
    'AES-GCM',
    'PAY',
    'QUICK',
    'makeCard',
    'homeBtn',
    'ico(',
    'richLine(',
  ]) {
    assert.ok(htmlSrc.includes(token), `Missing expected token in chor/index.html: ${token}`);
  }
  assert.ok(!htmlSrc.includes("'./chor-fs-net.js'") && !htmlSrc.includes("'./chor-voice.js'"));
  assert.equal(/\p{Extended_Pictographic}|[\u2700-\u27BF]/u.test(htmlSrc), false, 'chor/index.html should use custom SVG icons instead of Unicode emojis');

  for (const exp of [
    'bootRageBeatChor',
    'getChorUser',
    'ensureChorSignIn',
    'isFirebaseConfigured',
    'createFirestoreChorTransport',
    'recordChorResult',
  ]) {
    assert.ok(
      fsNetSrc.includes(`export function ${exp}`) || fsNetSrc.includes(`export async function ${exp}`),
      `Missing export ${exp} in chor/chor-fs-net.js`
    );
  }

  const chorCard = SIDE_GAMES.find((g) => g.id === 'chor');
  assert.ok(chorCard);
  assert.equal(chorCard.status, 'live');
  assert.equal(chorCard.route, '/chor');
  assert.ok(chorCard.tags.includes('Just for fun'));

  const unlocked = evaluateSideGameBadges({ chor: { played: 5, wins: 5 } });
  assert.equal(unlocked.find((b) => b.id === 'sharp_sipahi')?.unlocked, true);
  assert.equal(unlocked.find((b) => b.id === 'bench_raja')?.unlocked, true);
});

function hasNestedArray(val, insideArray = false) {
  if (Array.isArray(val)) {
    if (insideArray) return true;
    return val.some((item) => hasNestedArray(item, true));
  }
  if (val && typeof val === 'object') {
    return Object.values(val).some((v) => hasNestedArray(v, false));
  }
  return false;
}

test('RAGE Chor peer payload avoids Firestore nested-array rejection', () => {
  const hostState = {
    host: true,
    vc: 1,
    g: {
      ph: 'shuffle',
      round: 1,
      scores: [0, 0, 0, 0],
      hist: [[], [], [], []],
      owner: [-1, -1, -1, -1],
    },
  };
  const encoded = encodePeerPayload(hostState, 4, 1700000000000);
  assert.equal(hasNestedArray(encoded), false);
  assert.equal(encoded.seq, 4);
  assert.equal(encoded.at, 1700000000000);
  assert.deepEqual(decodePeerPayload(encoded), hostState);
});
