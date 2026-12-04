// Rage – Beat the Wall · app shell, screens and routing
import { GAME } from './config.js';
import { isConfigured, initFirebase, signInWithGoogle, signOutUser, fb, docRef } from './firebase.js';
import { createGame, removePlayer, applyMove, applyWall, skipTurn, mustPass, COLORS, COLOR_NAMES } from './engine.js';
import { botStep } from './bot.js';
import { mountBoard } from './board.js';
import { makeShareCard, shareCanvas } from './sharecard.js';
import { loadProfile, ensureProfile, recordResult, streaks, streakMapHTML } from './streak.js';
import * as online from './online.js';

const app = document.getElementById('app');
let user = null;
let profile = null;
let cleanup = [];
const clean = () => { cleanup.forEach((f) => { try { f(); } catch {} }); cleanup = []; };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };
const toast = (t, bad) => {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = t;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3100);
};
const avatar = (p, seat) => p?.photo
  ? `<img class="av" src="${esc(p.photo)}" referrerpolicy="no-referrer" alt="" style="border-color:${COLORS[seat] || '#fff'}">`
  : `<span class="av" style="background:${COLORS[seat] || '#444'}">${esc((p?.name || '?')[0]).toUpperCase()}</span>`;

const logo = (big) => `<div class="logo${big ? ' big' : ''}"><span class="rage">RAGE</span><span class="btw">Beat&nbsp;the&nbsp;Wall</span></div>`;

function topbar(back = true, title = '') {
  const st = streaks(profile?.days || {});
  return `<header class="top">
    ${back ? '<button class="icon-btn" data-go="#/">←</button>' : logo(false)}
    <div class="title">${esc(title)}</div>
    <button class="streak-pill${st.playedToday ? ' lit' : ''}" data-go="#/streak" title="Your streak">🔥 ${st.current}</button>
    ${user ? `<button class="me" data-act="menu">${avatar(user, -1)}</button>` : ''}
  </header>`;
}

// ---------------- screens ----------------
function loginScreen() {
  app.innerHTML = `<div class="screen center login">
    ${logo(true)}
    <p class="lead">Race your pawns across the grid. Drop walls. Make your friends rage.</p>
    <button class="btn google" data-act="google"><svg viewBox="0 0 48 48" width="22"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> Continue with Google</button>
    <p class="fine">We only use your name and photo for the scoreboard.</p>
  </div>`;
}

function homeScreen() {
  const st = streaks(profile?.days || {});
  const offline = !isConfigured;
  app.innerHTML = `${topbar(false, '')}
  <main class="screen home">
    ${offline ? `<div class="banner">Offline demo: add your Firebase config in <code>js/config.js</code> to turn on Google login, online rooms and tournaments.</div>` : ''}
    <section class="hello">
      <h1>${user ? `Hey ${esc(user.name.split(' ')[0])},` : 'Hey,'} ready to rage?</h1>
      <p>${st.playedToday ? `🔥 ${st.current}-day streak, nice! Keep it alive tomorrow.` : st.current ? `Play a game today to keep your 🔥 ${st.current}-day streak.` : 'Play one game a day to build your streak.'}</p>
    </section>
    <section class="modes">
      <button class="mode-card red" data-act="online2" ${offline ? 'disabled' : ''}><span class="emoji">⚔️</span><b>1 v 1 Online</b><small>Create a room, send the code</small></button>
      <button class="mode-card blue" data-act="online4" ${offline ? 'disabled' : ''}><span class="emoji">🧱</span><b>4 Player Brawl</b><small>Corners. Chaos. One winner.</small></button>
      <button class="mode-card yellow" data-go="#/cup" ${offline ? 'disabled' : ''}><span class="emoji">🏆</span><b>Tournament</b><small>Knockout bracket for up to 8</small></button>
      <button class="mode-card green" data-go="#/streak"><span class="emoji">🔥</span><b>Streak Map</b><small>${st.current} day${st.current === 1 ? '' : 's'} · best ${Math.max(st.best, profile?.best || 0)}</small></button>
    </section>
    <section class="join">
      <input id="code" maxlength="9" placeholder="Room or cup code" autocomplete="off" ${offline ? 'disabled' : ''}>
      <button class="btn" data-act="join" ${offline ? 'disabled' : ''}>Join</button>
    </section>
    <section class="practice">
      <h3>Practice</h3>
      <div class="row">
        <button class="btn ghost" data-go="#/play/bot/2">🤖 vs Bot</button>
        <button class="btn ghost" data-go="#/play/bot/4">🤖 vs 3 Bots</button>
        <button class="btn ghost" data-go="#/play/local/2">📱 Pass &amp; Play 2P</button>
        <button class="btn ghost" data-go="#/play/local/4">📱 Pass &amp; Play 4P</button>
      </div>
    </section>
    <button class="link" data-act="rules">How to play</button>
  </main>`;
}

function rulesHTML() {
  return `<h2>How to play</h2>
  <ol class="rules">
    <li><b>Goal:</b> get either of your pawns onto a rival's home square. In 1v1 that's the other side; in 4 players it's the diagonally opposite corner (glowing squares).</li>
    <li><b>Your turn has 2 parts:</b> move one pawn 1 or 2 steps (you can turn between steps), then drop one wall.</li>
    <li><b>Walls</b> cover two squares. You get 9 horizontal + 9 vertical in 1v1, 5 + 5 in 4 players.</li>
    <li>You <b>can't fully trap</b> a pawn: every pawn must always have some path to its goal.</li>
    <li>Pawns hop over other pawns but never through walls. Out of walls? You just move.</li>
    <li>Online turns are ${GAME.turnSeconds}s. Run out and your turn is skipped.</li>
  </ol>`;
}

function modal(html) {
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `<div class="sheet">${html}<button class="btn" data-close>Got it</button></div>`;
  m.addEventListener('click', (e) => { if (e.target === m || e.target.hasAttribute('data-close')) m.remove(); });
  document.body.appendChild(m);
  return m;
}

function streakScreen() {
  const st = streaks(profile?.days || {});
  const days = profile?.days || {};
  const wr = profile?.games ? Math.round((profile.wins / profile.games) * 100) : 0;
  const activeDays = Object.values(days).filter((d) => d.g > 0).length;
  app.innerHTML = `${topbar(true, 'Streak Map')}
  <main class="screen streak">
    <div class="flame-big ${st.playedToday ? 'lit' : ''}">🔥<span>${st.current}</span></div>
    <p class="center-text">${st.playedToday ? 'Today is locked in. See you tomorrow!' : st.current ? 'Play today or your streak resets at midnight.' : 'Play a game today to start a streak.'}</p>
    <div class="stats">
      <div><b>${Math.max(st.best, profile?.best || 0)}</b><small>Best streak</small></div>
      <div><b>${activeDays}</b><small>Days played</small></div>
      <div><b>${profile?.games || 0}</b><small>Games</small></div>
      <div><b>${wr}%</b><small>Win rate</small></div>
    </div>
    <div class="card scroll-x">${streakMapHTML(days, innerWidth < 520 ? 20 : 30)}</div>
    <button class="btn" data-go="#/play/bot/2">Play a quick game</button>
  </main>`;
}

// ---------------- game screen (shared by local, bot, online) ----------------
function gameScreen({ title, sub = '', names, photos = [], seatsMine, spectator = false }) {
  app.innerHTML = `${topbar(true, title)}
  <main class="screen game">
    ${sub ? `<div class="sub">${sub}</div>` : ''}
    <div class="players"></div>
    <div class="turn-banner"></div>
    <div id="board"></div>
    <div class="game-actions">
      <button class="btn ghost small" data-act="rules">Rules</button>
      ${spectator ? '<span class="tag">Spectating</span>' : '<button class="btn ghost small danger" data-act="forfeit">Forfeit</button>'}
    </div>
  </main>`;
  const playersEl = app.querySelector('.players');
  const bannerEl = app.querySelector('.turn-banner');
  const renderPlayers = (s, extra = {}) => {
    playersEl.innerHTML = names.map((n, i) => {
      if (i >= s.n) return '';
      const out = !s.active[i];
      const turn = s.winner < 0 && s.turn === i;
      const wl = s.wallsLeft[i];
      return `<div class="chip${turn ? ' turn' : ''}${out ? ' out' : ''}${s.winner === i ? ' won' : ''}" style="--c:${COLORS[i]}">
        ${avatar({ name: n, photo: photos[i] }, i)}
        <div class="who"><b>${esc(n)}${seatsMine.includes(i) && seatsMine.length === 1 && n !== 'You' ? ' (you)' : ''}</b>
        <small>${out ? 'left' : `━ ${wl.h} · ┃ ${wl.v}`}${turn && extra.timer != null ? ` · <span class="timer${extra.timer <= 10 ? ' low' : ''}">${extra.timer}s</span>` : ''}</small></div>
        ${extra.skip === i ? `<button class="btn tiny" data-act="skipafk">Skip</button>` : ''}
      </div>`;
    }).join('');
  };
  const renderBanner = (s) => {
    if (s.winner >= 0) { bannerEl.innerHTML = `<span style="color:${COLORS[s.winner]}">${esc(names[s.winner])} beat the wall!</span>`; return; }
    const mineNow = seatsMine.includes(s.turn);
    const who = mineNow && seatsMine.length === 1 ? 'Your' : `${esc(names[s.turn])}'s`;
    bannerEl.innerHTML = `<span style="color:${COLORS[s.turn]}">${who} turn</span> · ${s.phase === 'move' ? 'move a pawn' : 'drop a wall'}`;
  };
  return { renderPlayers, renderBanner, boardEl: app.querySelector('#board') };
}

function resultOverlay({ state, names, winnerIsMe, showCard = winnerIsMe, title = 'WINNER', subtitle = '', buttons = '' }) {
  const seat = state.winner;
  const st = streaks(profile?.days || {});
  const m = document.createElement('div');
  m.className = 'modal result';
  m.innerHTML = `<div class="sheet">
    <h2 style="color:${COLORS[seat]}">${winnerIsMe ? 'You beat the wall! 👑' : `${esc(names[seat])} wins`}</h2>
    ${showCard ? '<div class="card-preview"></div>' : '<p class="lose-msg">😤 The wall beat you this time. Rage harder.</p>'}
    <div class="row">
      ${showCard ? '<button class="btn" data-x="share">📤 Share card</button>' : ''}
      ${buttons}
      <button class="btn ghost" data-x="home">Home</button>
    </div>
    <button class="link" data-x="close">View board</button>
  </div>`;
  const cv = makeShareCard({ name: names[seat], seat, state, title, subtitle, streak: winnerIsMe ? st.current : 0 });
  if (showCard) m.querySelector('.card-preview').appendChild(cv);
  m.addEventListener('click', async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'share') {
      const r = await shareCanvas(cv, `${names[seat]} just beat the wall in RAGE 🔥 Can you?${GAME.shareUrl ? ' ' + GAME.shareUrl : ''}`);
      if (r === 'downloaded') toast('Card saved to your device');
    } else if (x === 'home') { m.remove(); go('#/'); }
    else if (x === 'close') m.remove();
  });
  document.body.appendChild(m);
  cleanup.push(() => m.remove());
  return m;
}

async function afterGame(won, id) {
  try { await recordResult(user, won, id); profile = await loadProfile(user); } catch (e) { console.warn(e); }
  const pill = document.querySelector('.streak-pill');
  if (pill) { const st = streaks(profile.days); pill.innerHTML = `🔥 ${st.current}`; pill.classList.toggle('lit', st.playedToday); pill.classList.add('pop'); }
}

// ---------------- local & bot ----------------
function localGame(kind, mode) {
  const vsBot = kind === 'bot';
  let state = createGame(mode);
  const human = vsBot ? [0] : [...Array(mode).keys()];
  const names = COLOR_NAMES.slice(0, mode).map((c, i) => (vsBot ? (i === 0 ? (user?.name?.split(' ')[0] || 'You') : `Bot ${c}`) : c));
  const photos = vsBot ? [user?.photo || ''] : [];
  const ui = gameScreen({ title: vsBot ? (mode === 2 ? 'vs Bot' : 'vs 3 Bots') : `Pass & Play ${mode}P`, names, photos, seatsMine: human });
  const gameId = 'local-' + Date.now();
  let botTimer = null;
  let finished = false;
  const board = mountBoard(ui.boardEl, {
    state, mySeats: human,
    onMove: (i, to) => set(applyMove(state, i, to)),
    onWall: (x, y, o) => set(applyWall(state, x, y, o)),
  });
  function set(s) {
    state = s;
    board.update(state);
    ui.renderPlayers(state); ui.renderBanner(state);
    if (state.winner >= 0 && !finished) {
      finished = true;
      afterGame(vsBot ? state.winner === 0 : false, gameId);
      setTimeout(() => resultOverlay({ state, names, winnerIsMe: vsBot ? state.winner === 0 : false, showCard: !vsBot || state.winner === 0, subtitle: vsBot ? 'vs Bot' : 'Pass & Play', buttons: `<button class="btn ghost" data-x="again">Play again</button>` })
        .addEventListener('click', (e) => { if (e.target.closest('[data-x="again"]')) { clean(); localGame(kind, mode); } }), 700);
      return;
    }
    if (mustPass(state) && human.includes(state.turn)) { toast(`${names[state.turn]} is boxed in, turn skipped`); return set(skipTurn(state)); }
    if (!human.includes(state.turn)) {
      clearTimeout(botTimer);
      botTimer = setTimeout(() => set(botStep(state)), state.phase === 'move' ? 550 : 400);
    }
  }
  cleanup.push(() => { clearTimeout(botTimer); board.destroy(); });
  app.querySelector('[data-act="forfeit"]')?.addEventListener('click', () => {
    if (!confirm('Forfeit this game?')) return;
    const me = vsBot ? 0 : state.turn;
    set(removePlayer(state, me));
    if (vsBot && state.winner < 0) { finished = true; go('#/'); }
  });
  set(state);
}

// ---------------- online room ----------------
function roomScreen(code) {
  let board = null, ui = null, last = null, finishedShown = false, timerInt = null, sentTimeout = -1;
  const unsub = online.watch('rooms', code, async (room) => {
    if (!room) { app.innerHTML = `${topbar(true, 'Room')}<main class="screen center"><p>Room <b>${esc(code)}</b> not found.</p><button class="btn" data-go="#/">Home</button></main>`; return; }
    const isIn = room.playerIds.includes(user.uid);
    if (room.status === 'lobby') {
      if (!isIn) {
        try { await online.joinRoom(user, code); } catch (e) { toast(e.message, true); go('#/'); }
        return;
      }
      return lobby(room);
    }
    if (!room.state) { app.innerHTML = `${topbar(true, 'Room')}<main class="screen center"><p>This room was closed.</p><button class="btn" data-go="#/">Home</button></main>`; return; }
    // playing or done
    const seat = room.playerIds.indexOf(user.uid);
    const names = room.players.map((p) => p.name.split(' ')[0]);
    if (!board) {
      ui = gameScreen({
        title: room.tournament ? 'Cup match' : `${room.mode}P · ${code}`,
        sub: room.tournament ? `<button class="link" data-go="#/t/${room.tournament}">← Back to bracket</button>` : '',
        names, photos: room.players.map((p) => p.photo), seatsMine: seat >= 0 ? [seat] : [], spectator: seat < 0,
      });
      board = mountBoard(ui.boardEl, {
        state: room.state, mySeats: seat >= 0 ? [seat] : [],
        onMove: (i, to) => send({ type: 'move', pawn: i, to }),
        onWall: (x, y, o) => send({ type: 'wall', x, y, o }),
      });
      app.querySelector('[data-act="forfeit"]')?.addEventListener('click', () => {
        if (confirm('Forfeit? You lose this game.')) send({ type: 'leave' }, null);
      });
      timerInt = setInterval(tick, 500);
    }
    last = room;
    board.lock(false);
    board.update(room.state);
    tick();
    ui.renderBanner(room.state);
    if (room.state.winner >= 0 && !finishedShown) {
      finishedShown = true;
      clearInterval(timerInt);
      if (seat >= 0) afterGame(room.state.winner === seat, 'room-' + code);
      const btns = room.tournament
        ? `<button class="btn ghost" data-x="cup">Bracket</button>`
        : (seat >= 0 ? `<button class="btn ghost" data-x="rematch">Rematch</button>` : '');
      setTimeout(() => {
        const ov = resultOverlay({ state: room.state, names, winnerIsMe: room.state.winner === seat, buttons: btns, subtitle: room.tournament ? 'Cup match' : `${room.mode}-player online` });
        ov.addEventListener('click', async (e) => {
          const x = e.target.closest('[data-x]')?.dataset.x;
          if (x === 'cup') go('#/t/' + room.tournament);
          if (x === 'rematch') { try { const n = await online.rematch(user, code); go('#/room/' + n); } catch (er) { toast(er.message, true); } }
        });
      }, 700);
    }
    if (room.state.winner < 0 && room.state.turn === seat && mustPass(room.state)) send({ type: 'skip' });
  }, (err) => toast(err.message, true));

  function tick() {
    if (!last || !ui) return;
    const s = last.state;
    const seat = last.playerIds.indexOf(user.uid);
    const elapsed = (Date.now() - last.turnStartedAt) / 1000;
    const remaining = Math.max(0, Math.ceil(GAME.turnSeconds - elapsed));
    let skip = -1;
    if (s.winner < 0 && s.turn !== seat && seat >= 0 && elapsed > GAME.turnSeconds + GAME.graceSeconds) skip = s.turn;
    ui.renderPlayers(s, { timer: s.winner < 0 ? remaining : null, skip });
    if (s.winner < 0 && s.turn === seat && remaining === 0 && sentTimeout !== s.version) {
      sentTimeout = s.version;
      toast('Time up, turn skipped', true);
      send({ type: 'skip' });
    }
  }

  async function send(action, v = last?.state?.version) {
    board?.lock(true);
    try { await online.act(user, code, action, v); }
    catch (e) { toast(e.message, true); board?.lock(false); }
  }

  const onClick = (e) => {
    if (e.target.closest('[data-act="skipafk"]')) send({ type: 'skip', afterMs: (GAME.turnSeconds + GAME.graceSeconds) * 1000 });
  };
  app.addEventListener('click', onClick);
  cleanup.push(() => { unsub(); clearInterval(timerInt); board?.destroy(); app.removeEventListener('click', onClick); });

  function lobby(room) {
    board?.destroy(); board = null;
    const link = `${location.origin}${location.pathname}#/room/${room.code}`;
    const isHost = room.host === user.uid;
    const seats = Array.from({ length: room.mode }, (_, i) => room.players[i]);
    app.innerHTML = `${topbar(true, room.mode === 2 ? '1 v 1 Room' : '4 Player Room')}
    <main class="screen lobby">
      <p class="muted">Room code</p>
      <div class="big-code">${esc(room.code)}</div>
      <div class="row center"><button class="btn small" data-act="invite">📤 Invite</button><button class="btn ghost small" data-act="copy">Copy link</button></div>
      <div class="seats">${seats.map((p, i) => `<div class="seat${p ? '' : ' empty'}" style="--c:${COLORS[i]}">${p ? avatar(p, i) : '<span class="av empty">+</span>'}<b>${p ? esc(p.name) : 'Waiting…'}</b>${p && p.uid === room.host ? '<small>host</small>' : ''}</div>`).join('')}</div>
      ${isHost
        ? `<button class="btn big" data-act="start" ${room.players.length < 2 ? 'disabled' : ''}>${room.players.length < 2 ? 'Waiting for players…' : room.players.length < room.mode ? `Start with ${room.players.length}` : 'Start game'}</button>`
        : '<p class="muted">Waiting for the host to start…</p>'}
      <button class="link" data-act="leave">Leave room</button>
    </main>`;
    app.querySelector('[data-act="invite"]').onclick = () => shareText(`Join my RAGE – Beat the Wall room! Code ${room.code}`, link);
    app.querySelector('[data-act="copy"]').onclick = () => { navigator.clipboard?.writeText(link); toast('Link copied'); };
    const st = app.querySelector('[data-act="start"]');
    if (st) st.onclick = async () => { try { await online.startRoom(user, room.code); } catch (e) { toast(e.message, true); } };
    app.querySelector('[data-act="leave"]').onclick = async () => { await online.leaveLobby(user, room.code); go('#/'); };
  }
}

async function shareText(text, url) {
  if (navigator.share) { try { await navigator.share({ text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  navigator.clipboard?.writeText(`${text} ${url}`);
  toast('Invite copied, paste it anywhere');
}

// ---------------- tournaments ----------------
function cupHome() {
  app.innerHTML = `${topbar(true, 'Tournament')}
  <main class="screen cup">
    <div class="card">
      <h3>Host a cup</h3>
      <input id="cupname" placeholder="Cup name, e.g. Friday Rage Cup" maxlength="40">
      <div class="seg"><button class="on" data-cap="4">Up to 4</button><button data-cap="8">Up to 8</button></div>
      <button class="btn" data-act="createcup">Create tournament</button>
    </div>
    <div class="card">
      <h3>Join a cup</h3>
      <div class="join"><input id="cupcode" maxlength="6" placeholder="6-letter code"><button class="btn" data-act="joincup">Join</button></div>
    </div>
    <p class="muted">Knockout, 1v1 matches. Odd numbers get a bye. Winners advance automatically.</p>
  </main>`;
  let cap = 4;
  app.querySelectorAll('[data-cap]').forEach((b) => b.onclick = () => { cap = +b.dataset.cap; app.querySelectorAll('[data-cap]').forEach((x) => x.classList.toggle('on', x === b)); });
  app.querySelector('[data-act="createcup"]').onclick = async (e) => {
    e.target.disabled = true;
    try { go('#/t/' + await online.createTournament(user, app.querySelector('#cupname').value.trim(), cap)); }
    catch (er) { toast(er.message, true); e.target.disabled = false; }
  };
  app.querySelector('[data-act="joincup"]').onclick = async () => {
    try { go('#/t/' + await online.joinTournament(user, app.querySelector('#cupcode').value)); } catch (er) { toast(er.message, true); }
  };
}

function cupScreen(code) {
  let shownChamp = false;
  const unsub = online.watch('tournaments', code, async (t) => {
    if (!t) { app.innerHTML = `${topbar(true, 'Tournament')}<main class="screen center"><p>Cup <b>${esc(code)}</b> not found.</p></main>`; return; }
    const inCup = t.playerIds.includes(user.uid);
    if (t.status === 'lobby' && !inCup) { try { await online.joinTournament(user, code); } catch (e) { toast(e.message, true); } return; }
    const P = (uid) => t.players.find((p) => p.uid === uid);
    const link = `${location.origin}${location.pathname}#/t/${t.code}`;
    let body = '';
    if (t.status === 'lobby') {
      body = `<p class="muted">Cup code</p><div class="big-code">${esc(t.code)}</div>
        <div class="row center"><button class="btn small" data-act="invite">📤 Invite</button><button class="btn ghost small" data-act="copy">Copy link</button></div>
        <div class="seats list">${t.players.map((p, i) => `<div class="seat" style="--c:${COLORS[i % 4]}">${avatar(p, i % 4)}<b>${esc(p.name)}</b>${p.uid === t.host ? '<small>host</small>' : ''}</div>`).join('')}
        ${Array.from({ length: t.cap - t.players.length }, () => '<div class="seat empty"><span class="av empty">+</span><b>Open slot</b></div>').join('')}</div>
        ${t.host === user.uid ? `<button class="btn big" data-act="startcup" ${t.players.length < 2 ? 'disabled' : ''}>Start cup (${t.players.length} players)</button>` : '<p class="muted">Waiting for the host to start…</p>'}`;
    } else {
      const mine = t.matches.find((m) => m.room && !m.winner && (m.a === user.uid || m.b === user.uid));
      const roundName = (r) => (r === t.rounds - 1 ? 'Final' : r === t.rounds - 2 ? 'Semis' : `Round ${r + 1}`);
      const cols = Array.from({ length: t.rounds }, (_, r) => `<div class="round"><h4>${roundName(r)}</h4>${t.matches.filter((m) => m.round === r).map((m) => {
        const line = (uid) => { const p = P(uid); return `<div class="slot${m.winner && m.winner === uid ? ' win' : ''}${m.winner && uid && m.winner !== uid ? ' lose' : ''}">${p ? avatar(p, -1) : '<span class="av empty"></span>'}<span>${p ? esc(p.name.split(' ')[0]) : (m.round === 0 ? 'bye' : 'TBD')}</span></div>`; };
        return `<div class="match">${line(m.a)}${line(m.b)}${m.room ? `<button class="link tiny" data-go="#/room/${m.room}">${m.winner ? 'Final board' : 'Watch live'}</button>` : ''}</div>`;
      }).join('')}</div>`).join('');
      const champ = t.champion ? P(t.champion) : null;
      body = `${champ ? `<div class="champ">🏆 <b>${esc(champ.name)}</b> is the ${esc(t.name)} champion!</div>` : ''}
        ${mine ? `<button class="btn big pulse" data-go="#/room/${mine.room}">⚔️ Your match is live: play now</button>` : ''}
        <div class="bracket">${cols}</div>
        ${champ && champ.uid === user.uid ? '<button class="btn" data-act="champcard">📤 Share champion card</button>' : ''}`;
      if (champ && champ.uid === user.uid && !shownChamp) { shownChamp = true; afterGame(true, 'cup-' + t.code); }
    }
    app.innerHTML = `${topbar(true, t.name)}<main class="screen cup-view">${body}</main>`;
    const q = (s) => app.querySelector(s);
    if (q('[data-act="invite"]')) q('[data-act="invite"]').onclick = () => shareText(`Join my RAGE tournament "${t.name}"! Code ${t.code}`, link);
    if (q('[data-act="copy"]')) q('[data-act="copy"]').onclick = () => { navigator.clipboard?.writeText(link); toast('Link copied'); };
    if (q('[data-act="startcup"]')) q('[data-act="startcup"]').onclick = async () => { try { await online.startTournament(user, t.code); } catch (e) { toast(e.message, true); } };
    if (q('[data-act="champcard"]')) q('[data-act="champcard"]').onclick = async () => {
      const finalMatch = t.matches[t.matches.length - 1];
      let state = null, seat = 0;
      try { const r = (await fb.fs.getDoc(docRef('rooms', finalMatch.room))).data(); state = r.state; seat = r.playerIds.indexOf(user.uid); } catch {}
      const cv = makeShareCard({ name: user.name, seat: Math.max(0, seat), state, title: 'CHAMPION', subtitle: t.name, streak: streaks(profile?.days || {}).current });
      const r = await shareCanvas(cv, `I won ${t.name} in RAGE – Beat the Wall 🏆`);
      if (r === 'downloaded') toast('Card saved to your device');
    };
  }, (err) => toast(err.message, true));
  cleanup.push(unsub);
}

// ---------------- router ----------------
async function route() {
  clean();
  document.querySelectorAll('.modal').forEach((m) => m.remove());
  const h = location.hash.replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean);
  const needsOnline = ['room', 'cup', 't'].includes(parts[0]);
  if (isConfigured && !user) { sessionStorage.setItem('rage.after', location.hash); return loginScreen(); }
  if (needsOnline && !isConfigured) { toast('Online play needs Firebase config', true); return homeScreen(); }
  window.scrollTo(0, 0);
  switch (parts[0]) {
    case 'play': return localGame(parts[1], +parts[2] === 4 ? 4 : 2);
    case 'room': return roomScreen(parts[1].toUpperCase());
    case 'cup': return cupHome();
    case 't': return cupScreen(parts[1].toUpperCase());
    case 'streak': return streakScreen();
    default: return homeScreen();
  }
}

// ---------------- global clicks ----------------
document.addEventListener('click', async (e) => {
  const g = e.target.closest('[data-go]');
  if (g && !g.disabled) { e.preventDefault(); return go(g.dataset.go); }
  const a = e.target.closest('[data-act]');
  if (!a || a.disabled) return;
  switch (a.dataset.act) {
    case 'google':
      try { await signInWithGoogle(); } catch (er) { toast(er.message, true); }
      break;
    case 'rules': modal(rulesHTML()); break;
    case 'online2': case 'online4':
      a.disabled = true;
      try { go('#/room/' + await online.createRoom(user, a.dataset.act === 'online4' ? 4 : 2)); } catch (er) { toast(er.message, true); a.disabled = false; }
      break;
    case 'join': {
      const c = document.getElementById('code').value.trim().toUpperCase();
      if (!c) return;
      go(c.length === 6 ? '#/t/' + c : '#/room/' + c);
      break;
    }
    case 'menu': {
      const m = modal(`<div class="menu">${avatar(user, -1)}<h3>${esc(user.name)}</h3><p class="muted">${esc(user.email)}</p><button class="btn ghost" data-act="logout">Sign out</button></div>`);
      m.querySelector('.sheet > .btn[data-close]').textContent = 'Close';
      break;
    }
    case 'logout': await signOutUser(); document.querySelectorAll('.modal').forEach((m) => m.remove()); break;
  }
});
window.addEventListener('hashchange', route);

// ---------------- boot ----------------
(async function boot() {
  app.innerHTML = `<div class="screen center">${logo(true)}<div class="spinner"></div></div>`;
  let first = true;
  try {
    await initFirebase(async (u) => {
      user = u;
      if (u) { ensureProfile(u).catch(console.warn); }
      profile = await loadProfile(u).catch(() => null);
      if (u && first === false) {
        const after = sessionStorage.getItem('rage.after');
        sessionStorage.removeItem('rage.after');
        if (after && after !== location.hash) { location.hash = after; return; }
      }
      first = false;
      route();
    });
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="screen center">${logo(true)}<p class="bad">Couldn't load Firebase: ${esc(e.message)}</p></div>`;
  }
})();
