import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SIDE_GAMES } from '../js/sidegames-config.js';
import { evaluateSideGameBadges } from '../js/sidegames.js';
import { encodePeerPayload, decodePeerPayload } from '../page/page-fs-net.js';

test('RAGE Page wiring: Firestore rules, cleanup, voice chat, online transport & Last Bench config', () => {
  const rulesSrc = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const fnSrc = fs.readFileSync(new URL('../functions/index.js', import.meta.url), 'utf8');
  const htmlSrc = fs.readFileSync(new URL('../page/index.html', import.meta.url), 'utf8');
  const fsNetSrc = fs.readFileSync(new URL('../page/page-fs-net.js', import.meta.url), 'utf8');
  const voiceSrc = fs.readFileSync(new URL('../page/page-voice.js', import.meta.url), 'utf8');

  assert.ok(rulesSrc.includes('match /pageRooms/{code}'));
  assert.ok(rulesSrc.includes('pageRooms/$(code)') && rulesSrc.includes('match /peers/{pid}'));
  const pageRulesSection = rulesSrc.slice(rulesSrc.indexOf('match /pageRooms/{code}'));
  assert.ok(pageRulesSection.includes('match /signals/{sid}') && pageRulesSection.includes('pageRooms/$(code)'));
  assert.ok(fnSrc.includes("collection('pageRooms')") && fnSrc.includes("for (const sub of ['peers', 'signals'])"));
  assert.ok(voiceSrc.includes('export function createVoiceMesh'));

  for (const token of [
    "'/page/page-fs-net.js'",
    "'/page/page-voice.js'",
    'createFirestorePageTransport',
    'createVoiceMesh',
    'micBtn',
    'speaking',
    'rbStreakNote',
    'user-select:none',
    'RAGE PAGE',
    'makeCard',
    'homeBtn',
    'ico(',
    'rpage-',
    'NET.lobbyShown = true',
    'simulate',
    'drawCanvasTrophy',
  ]) {
    assert.ok(htmlSrc.includes(token), `Missing expected token in page/index.html: ${token}`);
  }
  assert.ok(!htmlSrc.includes("'./page-fs-net.js'") && !htmlSrc.includes("'./page-voice.js'"));
  assert.equal(/\p{Extended_Pictographic}|[\u2700-\u27BF]/u.test(htmlSrc), false, 'page/index.html should use custom SVG icons instead of Unicode emojis');

  for (const exp of [
    'bootRageBeatPage',
    'getPageUser',
    'ensurePageSignIn',
    'isFirebaseConfigured',
    'createFirestorePageTransport',
    'recordPageResult',
  ]) {
    assert.ok(
      fsNetSrc.includes(`export function ${exp}`) || fsNetSrc.includes(`export async function ${exp}`),
      `Missing export ${exp} in page/page-fs-net.js`
    );
  }

  const pageCard = SIDE_GAMES.find((g) => g.id === 'page');
  assert.ok(pageCard);
  assert.equal(pageCard.status, 'live');
  assert.equal(pageCard.route, '/page');
  assert.ok(pageCard.tags.includes('Just for fun'));

  const unlocked = evaluateSideGameBadges({ page: { played: 3, wins: 5 } });
  assert.equal(unlocked.find((b) => b.id === 'page_opener')?.unlocked, true);
  assert.equal(unlocked.find((b) => b.id === 'page_century')?.unlocked, true);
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

test('RAGE Page peer payload avoids Firestore nested-array rejection', () => {
  const hostState = {
    host: true,
    g: {
      ph: 'play',
      mid: 1,
      overs: 2,
      seats: [
        { pid: 'uid1_abc', name: 'Host', bot: false },
        { pid: 'uid2_def', name: 'P2', bot: false },
      ],
      inn: [
        { runs: 14, wk: 1, balls: 4, log: ['4', '6', 'W', '4'], batsmen: [{ r: 10, b: 2, out: true }, { r: 4, b: 2, out: false }] },
        { runs: 6, wk: 0, balls: 3, log: ['1', '4', '1'], batsmen: [{ r: 6, b: 3, out: false }] },
      ],
    },
  };
  const encoded = encodePeerPayload(hostState, 7, 1700000000000);
  assert.equal(hasNestedArray(encoded), false);
  assert.equal(encoded.seq, 7);
  assert.equal(encoded.at, 1700000000000);
  assert.deepEqual(decodePeerPayload(encoded), hostState);
});

test('RAGE Page thumb flip: pointer drag, 4 bent pages, flick speed, hint & bot thumb pull', () => {
  const htmlSrc = fs.readFileSync(new URL('../page/index.html', import.meta.url), 'utf8');
  for (const token of [
    'touch-action:none',
    '#thumb',
    '#thumbHint',
    '#bendPages',
    '#thumbHit',
    'Drag the corner with your thumb',
    'Pull the corner further, then let go',
    'TAP TO FLIP',
    'animateBotThumbPull',
    'calcRiffleMs',
    'canFlipNow',
    'rotate(-24deg)',
    'ratio >= 0.3',
  ]) {
    assert.ok(htmlSrc.includes(token), `Missing thumb flip token in page/index.html: ${token}`);
  }
  const bookRule = htmlSrc.match(/#book\{[^}]+\}/)?.[0] || '';
  assert.ok(bookRule.includes('touch-action:none'), '#book should set touch-action:none');
  assert.equal(/\p{Extended_Pictographic}|[\u2700-\u27BF]/u.test(htmlSrc), false, 'page/index.html must contain zero Unicode emojis/Dingbats');
});
