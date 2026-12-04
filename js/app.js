// Rage – Beat the Wall · app shell, screens, toolbar, themes and routing
import { GAME } from './config.js';
import { isConfigured, initFirebase, signInWithGoogle, signOutUser, fb, docRef } from './firebase.js';
import { createGame, removePlayer, applyMove, applyWall, skipTurn, mustPass, palette } from './engine.js';
import { botStep, bestAction } from './bot.js';
import { mountBoard, wallBarsHTML } from './board.js';
import { makeShareCard, shareCanvas } from './sharecard.js';
import { loadProfile, ensureProfile, recordResult, streaks, streakMapHTML } from './streak.js';
import { playStreakAnimation } from './streakanim.js';
import { createVoiceSession } from './voice.js';
import { icon } from './icons.js';
import * as online from './online.js';

const app = document.getElementById('app');
let user = null;
let profile = null;
let cleanup = [];
let theme = localStorage.getItem('rage.theme') === 'light' ? 'light' : 'dark';
let onThemeChange = null;

const clean = () => {
  cleanup.forEach((f) => { try { f(); } catch {} });
  cleanup = [];
  onThemeChange = null;
};

function applyTheme(next) {
  theme = next === 'light' ? 'light' : 'dark';
  localStorage.setItem('rage.theme', theme);
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'light' ? '#f6efe2' : '#0b0c14';
  const btn = document.querySelector('[data-act="theme"]');
  if (btn) btn.innerHTML = icon(theme === 'light' ? 'moon' : 'sun', 18);
  if (onThemeChange) onThemeChange(theme);
}
applyTheme(theme);

const colors = () => palette(theme).colors;
const colorNames = () => palette(theme).names;
const myRating = () => (typeof profile?.rating === 'number' ? profile.rating : 1000);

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

const avatar = (p, seat) => {
  const col = colors()[seat];
  const uidAttr = p?.uid ? ` data-uid="${esc(p.uid)}"` : '';
  return p?.photo
    ? `<img class="av"${uidAttr} src="${esc(p.photo)}" referrerpolicy="no-referrer" alt="" style="border-color:${col || 'var(--line)'}">`
    : `<span class="av"${uidAttr} style="background:${col || '#6c7280'}">${esc((p?.name || '?')[0]).toUpperCase()}</span>`;
};

const logo = (big) => `<div class="logo${big ? ' big' : ''}"><span class="rage">RAGE</span><span class="btw">Beat&nbsp;the&nbsp;Wall</span></div>`;

function topbar(back = true, title = '', extra = '') {
  const st = streaks(profile?.days || {});
  return `<header class="top">
    ${back ? `<button class="icon-btn" data-go="#/" aria-label="Back">${icon('back', 18)}</button>` : logo(false)}
    <div class="title">${esc(title)}</div>
    ${extra}
    <button class="icon-btn theme-btn" data-act="theme" title="Switch theme" aria-label="Switch theme">${icon(theme === 'light' ? 'moon' : 'sun', 18)}</button>
    <button class="streak-pill${st.playedToday ? ' lit' : ''}" data-go="#/streak" title="Your streak">${icon('flame', 15, 'ico-flame')}<span>${st.current}</span></button>
    ${user ? `<button class="me" data-act="menu" aria-label="Account">${avatar(user, -1)}</button>` : ''}
  </header>`;
}

// ---------------- screens ----------------
function loginScreen() {
  app.innerHTML = `<div class="screen center login">
    ${logo(true)}
    <p class="lead">Race your pawn across the 9×9 grid. Drop walls. Beat your rivals.</p>
    <button class="btn google" data-act="google"><svg viewBox="0 0 48 48" width="22"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> Continue with Google</button>
    <p class="fine">We only use your name and photo for the scoreboard.</p>
  </div>`;
}

function homeScreen() {
  const st = streaks(profile?.days || {});
  const offline = !isConfigured;
  const rating = myRating();
  app.innerHTML = `${topbar(false, '')}
  <main class="screen home">
    ${offline ? `<div class="banner">Offline demo: add your Firebase config in <code>js/config.js</code> to turn on Google login, online rooms and tournaments.</div>` : ''}
    <section class="hello">
      <div class="hello-row">
        <h1>${user ? `Hey ${esc(user.name.split(' ')[0])},` : 'Hey,'} ready to rage?</h1>
        <span class="rating-pill" title="Elo Rating">${icon('star', 13, 'ico-star')}<span>${rating}</span></span>
      </div>
      <p class="streak-line">${st.playedToday ? `${icon('flame', 15, 'ico-flame')} ${st.current}-day streak, nice! Keep it alive tomorrow.` : st.current ? `Play a game today to keep your ${icon('flame', 15, 'ico-flame')} ${st.current}-day streak.` : 'Play one game a day to build your streak.'}</p>
    </section>
    <section class="modes">
      <button class="mode-card red" data-act="online2" ${offline ? 'disabled' : ''}><span class="mode-ico">${icon('swords', 22)}</span><b>1 v 1 Online</b><small>Ranked Elo · send code</small></button>
      <button class="mode-card blue" data-act="online4" ${offline ? 'disabled' : ''}><span class="mode-ico">${icon('bricks', 22)}</span><b>4 Player Brawl</b><small>4 edges. Chaos. 1 winner.</small></button>
      <button class="mode-card purple span-2" data-act="online5" ${offline ? 'disabled' : ''}><span class="mode-ico">${icon('pentagon', 22)}</span><div class="mode-text"><b>5 Player Pentagon</b><small>5 outer edges · First pawn to reach the center wins</small></div></button>
      <button class="mode-card yellow" data-go="#/cup" ${offline ? 'disabled' : ''}><span class="mode-ico">${icon('trophy', 22)}</span><b>Tournament</b><small>Knockout bracket up to 8</small></button>
      <button class="mode-card green" data-go="#/streak"><span class="mode-ico">${icon('flame', 22)}</span><b>Streak Map</b><small>${st.current} day${st.current === 1 ? '' : 's'} · best ${Math.max(st.best, profile?.best || 0)}</small></button>
    </section>
    <section class="join">
      <input id="code" maxlength="9" placeholder="Room or cup code" autocomplete="off" ${offline ? 'disabled' : ''}>
      <button class="btn" data-act="join" ${offline ? 'disabled' : ''}>Join</button>
    </section>
    <section class="practice">
      <h3>Practice</h3>
      <div class="row">
        <button class="btn ghost" data-go="#/play/bot/2">${icon('bot', 16)} vs Bot</button>
        <button class="btn ghost" data-go="#/play/bot/4">${icon('bot', 16)} vs 3 Bots</button>
        <button class="btn ghost" data-go="#/play/bot/5">${icon('pentagon', 16)} vs 4 Bots (5P)</button>
        <button class="btn ghost" data-go="#/play/local/2">${icon('device', 16)} Pass &amp; Play 2P</button>
        <button class="btn ghost" data-go="#/play/local/4">${icon('device', 16)} Pass &amp; Play 4P</button>
        <button class="btn ghost" data-go="#/play/local/5">${icon('pentagon', 16)} Pass &amp; Play 5P</button>
      </div>
    </section>
    <button class="link" data-act="rules">How to play</button>
  </main>`;
}

function rulesHTML() {
  return `<h2>How to play</h2>
  <ol class="rules">
    <li><b>Board &amp; Goal (1v1 &amp; 4P):</b> Played on a <b>9×9</b> grid with <b>1 pawn</b> per player. Reach <b>any square</b> of your rival's shaded starting edge (opposite side) to win.</li>
    <li><b>5-Player Pentagon:</b> 5 players start on the 5 shaded outer edges with <b>4 walls</b> each and race inward toward the golden <b>Center Pentagon</b> — the first pawn to reach the center wins!</li>
    <li><b>One action per turn:</b> On your turn, either <b>move your pawn 1 step</b> <b>or place 1 wall</b> — never both.</li>
    <li><b>Movement:</b> Tap any dot around your pawn to step there. No diagonals, no 2-step moves, and no jumping over walls or other pawns.</li>
    <li><b>Walls:</b> You start with <b>10 walls</b> in 1v1 (<b>5</b> in 4P, <b>4</b> in 5P Pentagon) from a shared pool — place them horizontal/ring or vertical/spoke. Drag a block onto the board (or tap a wall button, then tap the board).</li>
    <li><b>No trapping &amp; Rating:</b> Walls can't overlap, cross, or completely cut any pawn off from its goal. Online 1v1 games update your Elo rating (starts at <b>1000</b>, K = 32). Online turns are ${GAME.turnSeconds}s.</li>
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
    <div class="flame-big ${st.playedToday ? 'lit' : ''}">${icon('flame', 96, 'ico-flame-big')}<span>${st.current}</span></div>
    <p class="center-text">${st.playedToday ? 'Today is locked in. See you tomorrow!' : st.current ? 'Play today or your streak resets at midnight.' : 'Play a game today to start a streak.'}</p>
    <div class="stats">
      <div><b>${myRating()}</b><small>Elo rating</small></div>
      <div><b>${Math.max(st.best, profile?.best || 0)}</b><small>Best streak</small></div>
      <div><b>${profile?.games || 0}</b><small>Games</small></div>
      <div><b>${wr}%</b><small>Win rate</small></div>
    </div>
    <div class="card scroll-x">${streakMapHTML(days, innerWidth < 520 ? 20 : 30)}</div>
    <p class="center-text muted small">${activeDays} active day${activeDays === 1 ? '' : 's'} logged</p>
    <div class="row center">
      <button class="btn" data-go="#/play/bot/2">Play a quick game</button>
      <button class="btn ghost" data-act="replay-streak">${icon('play', 15)} ${st.current ? 'Replay' : 'Preview'} animation</button>
    </div>
  </main>`;
  app.querySelector('[data-act="replay-streak"]')?.addEventListener('click', () => {
    const cur = Math.max(1, st.current || 1);
    playStreakAnimation({ from: Math.max(0, cur - 1), to: cur });
  });
}

// ---------------- game screen (shared by local, bot, online) ----------------
function gameScreen({ title, sub = '', topExtra = '', names, photos = [], ratings = [], uids = [], seatsMine, spectator = false, canUndo = false }) {
  app.innerHTML = `${topbar(true, title, topExtra)}
  <main class="screen game">
    ${sub ? `<div class="sub">${sub}</div>` : ''}
    <div class="players"></div>
    <div class="turn-banner"></div>
    <div id="board"></div>
    <div class="toolbar">
      <button type="button" class="tb-btn" data-act="options" aria-label="Options">
        ${icon('menu', 22)}
        <span>Options</span>
      </button>
      <button type="button" class="tb-btn danger" data-act="resign" ${spectator ? 'disabled' : ''} aria-label="Resign">
        ${icon('flag', 22)}
        <span>Resign</span>
      </button>
      <button type="button" class="tb-btn" data-act="hint" ${spectator ? 'disabled' : ''} aria-label="Hint">
        <span class="badge" data-hint-badge>3</span>
        ${icon('bulb', 22)}
        <span>Hint</span>
      </button>
      <button type="button" class="tb-btn" data-act="undo" ${canUndo ? '' : 'disabled'} aria-label="Undo">
        <span class="badge" data-undo-badge>3</span>
        ${icon('undo', 22)}
        <span>Undo</span>
      </button>
    </div>
    ${spectator ? '<div class="center-text"><span class="tag">Spectating</span></div>' : ''}
  </main>`;

  const playersEl = app.querySelector('.players');
  const bannerEl = app.querySelector('.turn-banner');
  const hintBtn = app.querySelector('[data-act="hint"]');
  const undoBtn = app.querySelector('[data-act="undo"]');
  const hintBadge = app.querySelector('[data-hint-badge]');
  const undoBadge = app.querySelector('[data-undo-badge]');
  const resignBtn = app.querySelector('[data-act="resign"]');

  const renderPlayers = (s, extra = {}) => {
    const cols = colors();
    if (s.mode === 2 && !spectator && seatsMine.length === 1) {
      const meSeat = seatsMine[0];
      const oppSeat = meSeat === 0 ? 1 : 0;
      const oppTurn = s.winner < 0 && s.turn === oppSeat;
      const myTurnNow = s.winner < 0 && s.turn === meSeat;
      const rRating = ratings[oppSeat] ?? 1000;
      const mRating = ratings[meSeat] ?? 1000;
      const oppTimer = oppTurn && extra.timer != null ? `<span class="timer${extra.timer <= 10 ? ' low' : ''}">${extra.timer}s</span>` : '';
      const myTimer = myTurnNow && extra.timer != null ? `<span class="timer${extra.timer <= 10 ? ' low' : ''}">${extra.timer}s</span>` : '';
      const skipBtn = extra.skip === oppSeat ? `<button class="btn tiny" data-act="skipafk">Skip</button>` : '';
      playersEl.innerHTML = `<div class="rival-bar${oppTurn ? ' turn' : ''}${s.winner === oppSeat ? ' won' : ''}" style="--c:${cols[oppSeat]}">
        ${avatar({ name: names[oppSeat], photo: photos[oppSeat], uid: uids[oppSeat] }, oppSeat)}
        <div class="rival-meta">
          <div class="rival-name"><b>${esc(names[oppSeat])}</b><span class="rating">${rRating}</span>${oppTimer}</div>
          <div class="my-mini-meta"><span class="cname">You (${esc(names[meSeat])})</span><span class="rating">${mRating}</span>${myTimer}</div>
        </div>
        <div class="rival-right">
          ${skipBtn}
          ${wallBarsHTML(s.wallsLeft[oppSeat] ?? 0, cols[oppSeat])}
        </div>
      </div>`;
      return;
    }

    // 4-player, Pass & Play, or spectator header
    playersEl.innerHTML = names.map((n, i) => {
      if (i >= s.n) return '';
      const out = !s.active[i];
      const turn = s.winner < 0 && s.turn === i;
      const wl = s.wallsLeft[i] ?? 0;
      const rVal = ratings[i] != null ? `<span class="rating">${ratings[i]}</span>` : '';
      return `<div class="chip${turn ? ' turn' : ''}${out ? ' out' : ''}${s.winner === i ? ' won' : ''}" style="--c:${cols[i]}">
        ${avatar({ name: n, photo: photos[i], uid: uids[i] }, i)}
        <div class="who">
          <div class="chip-top"><span class="cname">${esc(n)}${seatsMine.includes(i) && seatsMine.length === 1 && n !== 'You' ? ' (you)' : ''}</span>${rVal}</div>
          <div class="chip-sub">${out ? '<small>resigned</small>' : wallBarsHTML(wl, cols[i])}${turn && extra.timer != null ? `<span class="timer${extra.timer <= 10 ? ' low' : ''}">${extra.timer}s</span>` : ''}</div>
        </div>
        ${extra.skip === i ? `<button class="btn tiny" data-act="skipafk">Skip</button>` : ''}
      </div>`;
    }).join('');
  };

  const renderBanner = (s) => {
    const cols = colors();
    if (s.winner >= 0) {
      bannerEl.innerHTML = `<span style="color:${cols[s.winner]}">${esc(names[s.winner])} beat the wall!</span>`;
      return;
    }
    const mineNow = seatsMine.includes(s.turn);
    const hasWalls = (s.wallsLeft[s.turn] || 0) > 0;
    const actionText = hasWalls ? 'move one step or place a wall' : 'move one step';
    if (mineNow && seatsMine.length === 1) {
      bannerEl.innerHTML = `<span style="color:${cols[s.turn]}">Your turn:</span> ${actionText}`;
    } else if (mineNow) {
      bannerEl.innerHTML = `<span style="color:${cols[s.turn]}">${esc(names[s.turn])}'s turn:</span> ${actionText}`;
    } else {
      bannerEl.innerHTML = `<span style="color:${cols[s.turn]}">${esc(names[s.turn])}'s turn…</span>`;
    }
  };

  const renderToolbar = ({ hintsLeft = 3, undosLeft = 3, hintEnabled = false, undoEnabled = false, resignEnabled = true } = {}) => {
    hintBadge.textContent = hintsLeft;
    undoBadge.textContent = undosLeft;
    hintBtn.disabled = !hintEnabled;
    undoBtn.disabled = !undoEnabled;
    resignBtn.disabled = !resignEnabled;
  };

  return { renderPlayers, renderBanner, renderToolbar, boardEl: app.querySelector('#board') };
}

function openOptionsModal({ onRestart = null, voice = null } = {}) {
  const vs = voice?.getState();
  const voiceRow = voice ? `
    <div class="opt-row">
      <span>Voice Chat</span>
      <div class="row">
        <button type="button" class="btn small ${vs?.joined && !vs?.muted ? '' : 'ghost'}" data-opt="voicetoggle">${!vs?.joined ? 'Join Mic' : vs.muted ? 'Unmute' : 'Mute'}</button>
        ${vs?.joined ? '<button type="button" class="btn small ghost danger" data-opt="voiceleave">Leave</button>' : ''}
      </div>
    </div>` : '';
  const m = modal(`<h2>Options</h2>
    <div class="opt-list">
      <div class="opt-row">
        <span>Board Theme</span>
        <div class="seg small">
          <button type="button" class="${theme === 'dark' ? 'on' : ''}" data-set-theme="dark">Dark RAGE</button>
          <button type="button" class="${theme === 'light' ? 'on' : ''}" data-set-theme="light">Classic Light</button>
        </div>
      </div>
      ${voiceRow}
      <button type="button" class="btn ghost" data-opt="rules">How to play</button>
      ${onRestart ? '<button type="button" class="btn ghost" data-opt="restart">Restart game</button>' : ''}
      <button type="button" class="btn ghost" data-opt="home">Back to Home</button>
    </div>`);
  m.querySelector('.sheet > .btn[data-close]').textContent = 'Resume';
  m.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-set-theme]');
    if (t) {
      applyTheme(t.dataset.setTheme);
      m.querySelectorAll('[data-set-theme]').forEach((b) => b.classList.toggle('on', b.dataset.setTheme === theme));
    }
    const opt = e.target.closest('[data-opt]')?.dataset.opt;
    if (opt === 'voicetoggle' && voice) { m.remove(); await voice.toggle(); }
    else if (opt === 'voiceleave' && voice) { m.remove(); await voice.leave(); }
    else if (opt === 'rules') { m.remove(); modal(rulesHTML()); }
    else if (opt === 'restart' && onRestart) { m.remove(); onRestart(); }
    else if (opt === 'home') { m.remove(); go('#/'); }
  });
}

function resultOverlay({ state, names, winnerIsMe, showCard = winnerIsMe, title = 'WINNER', subtitle = '', eloInfo = null, buttons = '' }) {
  const seat = state.winner;
  const col = colors()[seat];
  const st = streaks(profile?.days || {});
  const eloText = eloInfo
    ? `<div class="elo-change">Elo ${eloInfo.before} → <b>${eloInfo.after}</b> (<span class="${eloInfo.delta >= 0 ? 'pos' : 'neg'}">${eloInfo.delta >= 0 ? '+' : ''}${eloInfo.delta}</span>)</div>`
    : '';
  const m = document.createElement('div');
  m.className = 'modal result';
  m.innerHTML = `<div class="sheet">
    <h2 style="color:${col}">${winnerIsMe ? `${icon('crown', 30, 'ico-crown')} You beat the wall!` : `${esc(names[seat])} wins`}</h2>
    ${eloText}
    ${showCard ? '<div class="card-preview"></div>' : `<p class="lose-msg">${icon('shieldAlert', 20)} The wall beat you this time. Rage harder.</p>`}
    <div class="row">
      ${showCard ? `<button class="btn" data-x="share">${icon('share', 16)} Share card</button>` : ''}
      ${buttons}
      <button class="btn ghost" data-x="home">Home</button>
    </div>
    <button class="link" data-x="close">View board</button>
  </div>`;
  const cv = makeShareCard({ name: names[seat], seat, state, title, subtitle, streak: winnerIsMe ? st.current : 0, theme });
  if (showCard) m.querySelector('.card-preview').appendChild(cv);
  m.addEventListener('click', async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'share') {
      const r = await shareCanvas(cv, `${names[seat]} just beat the wall in RAGE! Can you?${GAME.shareUrl ? ' ' + GAME.shareUrl : ''}`);
      if (r === 'downloaded') toast('Card saved to your device');
    } else if (x === 'home') { m.remove(); go('#/'); }
    else if (x === 'close') m.remove();
  });
  document.body.appendChild(m);
  cleanup.push(() => m.remove());
  return m;
}

async function afterGame(won, id, newRating = null) {
  const prevSt = streaks(profile?.days || {});
  try { await recordResult(user, won, id, newRating); profile = await loadProfile(user); } catch (e) { console.warn(e); }
  const nextSt = streaks(profile?.days || {});
  const pill = document.querySelector('.streak-pill');
  if (pill) { pill.innerHTML = `${icon('flame', 15, 'ico-flame')}<span>${nextSt.current}</span>`; pill.classList.toggle('lit', nextSt.playedToday); pill.classList.add('pop'); }
  if (!prevSt.playedToday && nextSt.playedToday && nextSt.current > 0) {
    return { from: prevSt.current, to: nextSt.current };
  }
  return null;
}

// ---------------- local & bot ----------------
function localGame(kind, mode) {
  const vsBot = kind === 'bot';
  let state = createGame(mode);
  const human = vsBot ? [0] : [...Array(mode).keys()];
  const cNames = colorNames();
  const names = cNames.slice(0, mode).map((c, i) => (vsBot ? (i === 0 ? (user?.name?.split(' ')[0] || 'You') : `Bot ${c}`) : c));
  const photos = vsBot ? [user?.photo || ''] : [];
  const ratings = vsBot ? [myRating(), 1050, 1020, 1080, 1040].slice(0, mode) : [];
  const ui = gameScreen({
    title: vsBot ? (mode === 2 ? 'vs Bot' : mode === 5 ? 'vs 4 Bots · Pentagon' : 'vs 3 Bots') : `Pass & Play ${mode}P`,
    names, photos, ratings, seatsMine: human, canUndo: vsBot,
  });
  const gameId = 'local-' + Date.now();
  let botTimer = null;
  let finished = false;
  let cancelled = false;
  let hintsLeft = 3;
  let undosLeft = 3;
  const history = [];

  const board = mountBoard(ui.boardEl, {
    state, mySeats: human, theme,
    onMove: (i, to) => {
      if (vsBot && state.turn === 0) history.push(JSON.parse(JSON.stringify(state)));
      set(applyMove(state, i, to));
    },
    onWall: (x, y, o) => {
      if (vsBot && state.turn === 0) history.push(JSON.parse(JSON.stringify(state)));
      set(applyWall(state, x, y, o));
    },
  });

  onThemeChange = (t) => {
    board.setTheme(t);
    ui.renderPlayers(state);
    ui.renderBanner(state);
  };

  function updateToolbar() {
    const myTurnNow = !finished && state.winner < 0 && human.includes(state.turn);
    ui.renderToolbar({
      hintsLeft,
      undosLeft,
      hintEnabled: myTurnNow && hintsLeft > 0,
      undoEnabled: vsBot && !finished && undosLeft > 0 && history.length > 0,
      resignEnabled: !finished && state.winner < 0,
    });
  }

  function set(s) {
    state = s;
    board.update(state);
    ui.renderPlayers(state);
    ui.renderBanner(state);
    updateToolbar();
    if (state.winner >= 0 && !finished) {
      finished = true;
      updateToolbar();
      (async () => {
        const bump = await afterGame(vsBot ? state.winner === 0 : false, gameId);
        await new Promise((r) => setTimeout(r, bump ? 500 : 700));
        if (cancelled) return;
        if (bump) {
          await playStreakAnimation(bump);
          if (cancelled) return;
        }
        resultOverlay({
          state, names,
          winnerIsMe: vsBot ? state.winner === 0 : false,
          showCard: !vsBot || state.winner === 0,
          subtitle: vsBot ? 'vs Bot' : 'Pass & Play',
          buttons: `<button class="btn ghost" data-x="again">Play again</button>`,
        }).addEventListener('click', (e) => { if (e.target.closest('[data-x="again"]')) { clean(); localGame(kind, mode); } });
      })();
      return;
    }
    if (mustPass(state) && human.includes(state.turn)) {
      toast(`${names[state.turn]} has no moves or walls, turn skipped`);
      return set(skipTurn(state));
    }
    if (!human.includes(state.turn)) {
      clearTimeout(botTimer);
      botTimer = setTimeout(() => set(botStep(state)), 480);
    }
  }

  cleanup.push(() => { cancelled = true; clearTimeout(botTimer); board.destroy(); });

  app.querySelector('[data-act="options"]')?.addEventListener('click', () => {
    openOptionsModal({ onRestart: () => { clean(); localGame(kind, mode); } });
  });
  app.querySelector('[data-act="resign"]')?.addEventListener('click', () => {
    if (finished || !confirm('Resign this game?')) return;
    clearTimeout(botTimer);
    const me = vsBot ? 0 : state.turn;
    set(removePlayer(state, me));
  });
  app.querySelector('[data-act="hint"]')?.addEventListener('click', () => {
    if (finished || hintsLeft <= 0 || !human.includes(state.turn)) return;
    const action = bestAction(state, { deterministic: true });
    if (!action || action.type === 'skip') return toast('No moves available', true);
    hintsLeft--;
    board.flashHint(action);
    updateToolbar();
    toast(action.type === 'move' ? 'Hint: move to highlighted dot' : 'Hint: place highlighted wall');
  });
  app.querySelector('[data-act="undo"]')?.addEventListener('click', () => {
    if (!vsBot || finished || undosLeft <= 0 || !history.length) return;
    clearTimeout(botTimer);
    undosLeft--;
    const prev = history.pop();
    set(prev);
  });

  set(state);
}

// ---------------- online room ----------------
function roomScreen(code) {
  let board = null, ui = null, last = null, finishedShown = false, timerInt = null, sentTimeout = -1, cancelled = false;
  let hintsLeft = 3;
  let voice = null;
  let voiceState = { joined: false, connecting: false, muted: false, peerCount: 0, activeUids: new Set(), mutedUids: new Set(), speakingUids: new Set() };

  const micBtnHTML = () => {
    const cls = voiceState.joined ? (voiceState.muted ? ' muted' : ' live') : '';
    const title = !voiceState.joined ? 'Join voice chat' : voiceState.muted ? 'Unmute mic' : 'Mute mic';
    return `<button type="button" class="icon-btn mic-btn${cls}" data-act="mic" title="${title}" aria-label="${title}" ${voiceState.connecting ? 'disabled' : ''}>${icon(voiceState.joined && !voiceState.muted ? 'mic' : 'micOff', 18)}</button>`;
  };

  function syncSpeakingAvatars() {
    document.querySelectorAll('.av[data-uid]').forEach((el) => {
      el.classList.toggle('speaking', voiceState.speakingUids.has(el.dataset.uid));
    });
  }

  function updateVoiceUI(vs) {
    voiceState = vs;
    document.querySelectorAll('.mic-btn[data-act="mic"]').forEach((btn) => {
      btn.classList.toggle('live', vs.joined && !vs.muted);
      btn.classList.toggle('muted', vs.joined && vs.muted);
      btn.disabled = vs.connecting;
      btn.innerHTML = icon(vs.joined && !vs.muted ? 'mic' : 'micOff', 18);
      const t = !vs.joined ? 'Join voice chat' : vs.muted ? 'Unmute mic' : 'Mute mic';
      btn.title = t;
      btn.setAttribute('aria-label', t);
    });
    const bar = app.querySelector('.voice-bar');
    if (bar) {
      const status = vs.connecting
        ? 'Connecting mic…'
        : vs.joined
          ? `${vs.muted ? 'Mic muted' : 'Mic live'} · ${vs.peerCount} in voice`
          : vs.peerCount > 0
            ? `${vs.peerCount} in voice · tap to join`
            : 'Voice chat · tap to talk';
      const label = vs.connecting ? 'Connecting…' : !vs.joined ? 'Join Voice' : vs.muted ? 'Unmute' : 'Mute';
      bar.innerHTML = `
        <span class="voice-status">${icon(vs.joined && !vs.muted ? 'mic' : 'micOff', 15)}<span>${status}</span></span>
        <div class="voice-acts">
          <button type="button" class="btn small ${vs.joined && !vs.muted ? '' : 'ghost'}" data-act="mic" ${vs.connecting ? 'disabled' : ''}>${label}</button>
          ${vs.joined ? '<button type="button" class="btn small ghost danger" data-act="leavevoice">Leave</button>' : ''}
        </div>`;
    }
    syncSpeakingAvatars();
  }

  function ensureVoice() {
    if (voice || !fb.ready) return;
    voice = createVoiceSession({
      roomCode: code,
      user,
      onChange: updateVoiceUI,
      onError: (msg) => toast(msg, true),
    });
  }

  const unsub = online.watch('rooms', code, async (room) => {
    if (!room) { app.innerHTML = `${topbar(true, 'Room')}<main class="screen center"><p>Room <b>${esc(code)}</b> not found.</p><button class="btn" data-go="#/">Home</button></main>`; return; }
    const isIn = room.playerIds.includes(user.uid);
    if (isIn) ensureVoice();
    if (room.status === 'lobby') {
      if (!isIn) {
        try { await online.joinRoom(user, code); } catch (e) { toast(e.message, true); go('#/'); }
        return;
      }
      return lobby(room);
    }
    if (!room.state) { app.innerHTML = `${topbar(true, 'Room')}<main class="screen center"><p>This room was closed.</p><button class="btn" data-go="#/">Home</button></main>`; return; }

    const seat = room.playerIds.indexOf(user.uid);
    const names = room.players.map((p) => p.name.split(' ')[0]);
    const ratings = room.players.map((p) => (typeof p.rating === 'number' ? p.rating : 1000));

    if (!board) {
      ui = gameScreen({
        title: room.tournament ? 'Cup match' : `${room.mode}P · ${code}`,
        sub: room.tournament ? `<button class="link" data-go="#/t/${room.tournament}">← Back to bracket</button>` : '',
        topExtra: isIn ? micBtnHTML() : '',
        names,
        photos: room.players.map((p) => p.photo),
        ratings,
        uids: room.playerIds,
        seatsMine: seat >= 0 ? [seat] : [],
        spectator: seat < 0,
        canUndo: false,
      });
      board = mountBoard(ui.boardEl, {
        state: room.state, mySeats: seat >= 0 ? [seat] : [], theme,
        onMove: (i, to) => send({ type: 'move', pawn: i, to }),
        onWall: (x, y, o) => send({ type: 'wall', x, y, o }),
      });
      onThemeChange = (t) => {
        board.setTheme(t);
        if (last) { tick(); ui.renderBanner(last.state); }
      };
      app.querySelector('[data-act="options"]')?.addEventListener('click', () => openOptionsModal({ voice }));
      app.querySelector('[data-act="resign"]')?.addEventListener('click', () => {
        if (confirm('Resign? You lose this game.')) send({ type: 'leave' }, null);
      });
      app.querySelector('[data-act="hint"]')?.addEventListener('click', () => {
        if (!last || seat < 0 || last.state.winner >= 0 || last.state.turn !== seat || hintsLeft <= 0) return;
        const action = bestAction(last.state, { deterministic: true });
        if (!action || action.type === 'skip') return toast('No moves available', true);
        hintsLeft--;
        board.flashHint(action);
        refreshOnlineToolbar(last.state, seat);
        toast(action.type === 'move' ? 'Hint: move to highlighted dot' : 'Hint: place highlighted wall');
      });
      timerInt = setInterval(tick, 500);
    }

    last = room;
    board.lock(false);
    board.update(room.state);
    tick();
    ui.renderBanner(room.state);
    refreshOnlineToolbar(room.state, seat);

    if (room.state.winner >= 0 && !finishedShown) {
      finishedShown = true;
      clearInterval(timerInt);
      const myElo = seat >= 0 && room.elo ? room.elo[user.uid] : null;
      const btns = room.tournament
        ? `<button class="btn ghost" data-x="cup">Bracket</button>`
        : (seat >= 0 ? `<button class="btn ghost" data-x="rematch">Rematch</button>` : '');
      (async () => {
        const bump = seat >= 0 ? await afterGame(room.state.winner === seat, 'room-' + code, myElo?.after ?? null) : null;
        await new Promise((r) => setTimeout(r, bump ? 500 : 700));
        if (cancelled) return;
        if (bump) {
          await playStreakAnimation(bump);
          if (cancelled) return;
        }
        const ov = resultOverlay({
          state: room.state, names,
          winnerIsMe: room.state.winner === seat,
          buttons: btns,
          eloInfo: myElo,
          subtitle: room.tournament ? 'Cup match' : `${room.mode}-player online`,
        });
        ov.addEventListener('click', async (e) => {
          const x = e.target.closest('[data-x]')?.dataset.x;
          if (x === 'cup') go('#/t/' + room.tournament);
          if (x === 'rematch') { try { const n = await online.rematch(user, code); go('#/room/' + n); } catch (er) { toast(er.message, true); } }
        });
      })();
    }
    if (room.state.winner < 0 && room.state.turn === seat && mustPass(room.state)) send({ type: 'skip' });
  }, (err) => toast(err.message, true));

  function refreshOnlineToolbar(s, seat) {
    if (!ui) return;
    const activeTurn = seat >= 0 && s.winner < 0 && s.turn === seat;
    ui.renderToolbar({
      hintsLeft,
      undosLeft: 3,
      hintEnabled: activeTurn && hintsLeft > 0,
      undoEnabled: false,
      resignEnabled: seat >= 0 && s.winner < 0,
    });
  }

  function tick() {
    if (!last || !ui) return;
    const s = last.state;
    const seat = last.playerIds.indexOf(user.uid);
    const elapsed = (Date.now() - last.turnStartedAt) / 1000;
    const remaining = Math.max(0, Math.ceil(GAME.turnSeconds - elapsed));
    let skip = -1;
    if (s.winner < 0 && s.turn !== seat && seat >= 0 && elapsed > GAME.turnSeconds + GAME.graceSeconds) skip = s.turn;
    ui.renderPlayers(s, { timer: s.winner < 0 ? remaining : null, skip });
    syncSpeakingAvatars();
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
    else if (e.target.closest('[data-act="mic"]')) voice?.toggle();
    else if (e.target.closest('[data-act="leavevoice"]')) voice?.leave();
  };
  app.addEventListener('click', onClick);
  cleanup.push(() => { cancelled = true; voice?.destroy(); unsub(); clearInterval(timerInt); board?.destroy(); app.removeEventListener('click', onClick); });

  function lobby(room) {
    board?.destroy(); board = null;
    const link = `${location.origin}${location.pathname}#/room/${room.code}`;
    const isHost = room.host === user.uid;
    const seats = Array.from({ length: room.mode }, (_, i) => room.players[i]);
    const cols = colors();
    app.innerHTML = `${topbar(true, room.mode === 2 ? '1 v 1 Room' : room.mode === 5 ? '5P Pentagon Room' : '4 Player Room', micBtnHTML())}
    <main class="screen lobby">
      <p class="muted">Room code</p>
      <div class="big-code">${esc(room.code)}</div>
      <div class="row center"><button class="btn small" data-act="invite">${icon('share', 15)} Invite</button><button class="btn ghost small" data-act="copy">Copy link</button></div>
      <div class="voice-bar"></div>
      <div class="seats">${seats.map((p, i) => `<div class="seat${p ? '' : ' empty'}" style="--c:${cols[i]}">${p ? avatar(p, i) : '<span class="av empty">+</span>'}<b>${p ? esc(p.name) : 'Waiting…'}</b><span class="seat-meta">${p ? `<span class="rating">${typeof p.rating === 'number' ? p.rating : 1000}</span>` : ''}${p && p.uid === room.host ? '<small>host</small>' : ''}</span></div>`).join('')}</div>
      ${isHost
        ? `<button class="btn big" data-act="start" ${room.players.length < 2 ? 'disabled' : ''}>${room.players.length < 2 ? 'Waiting for players…' : room.players.length < room.mode ? `Start with ${room.players.length}` : 'Start game'}</button>`
        : '<p class="muted">Waiting for the host to start…</p>'}
      <button class="link" data-act="leave">Leave room</button>
    </main>`;
    updateVoiceUI(voiceState);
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
    <p class="muted">Knockout, 1v1 ranked matches. Odd numbers get a bye. Winners advance automatically.</p>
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
    const colsArr = colors();
    let body = '';
    if (t.status === 'lobby') {
      body = `<p class="muted">Cup code</p><div class="big-code">${esc(t.code)}</div>
        <div class="row center"><button class="btn small" data-act="invite">${icon('share', 15)} Invite</button><button class="btn ghost small" data-act="copy">Copy link</button></div>
        <div class="seats list">${t.players.map((p, i) => `<div class="seat" style="--c:${colsArr[i % 4]}">${avatar(p, i % 4)}<b>${esc(p.name)}</b><span class="seat-meta"><span class="rating">${typeof p.rating === 'number' ? p.rating : 1000}</span>${p.uid === t.host ? '<small>host</small>' : ''}</span></div>`).join('')}
        ${Array.from({ length: t.cap - t.players.length }, () => '<div class="seat empty"><span class="av empty">+</span><b>Open slot</b></div>').join('')}</div>
        ${t.host === user.uid ? `<button class="btn big" data-act="startcup" ${t.players.length < 2 ? 'disabled' : ''}>Start cup (${t.players.length} players)</button>` : '<p class="muted">Waiting for the host to start…</p>'}`;
    } else {
      const mine = t.matches.find((m) => m.room && !m.winner && (m.a === user.uid || m.b === user.uid));
      const roundName = (r) => (r === t.rounds - 1 ? 'Final' : r === t.rounds - 2 ? 'Semis' : `Round ${r + 1}`);
      const cols = Array.from({ length: t.rounds }, (_, r) => `<div class="round"><h4>${roundName(r)}</h4>${t.matches.filter((m) => m.round === r).map((m) => {
        const line = (uid) => { const p = P(uid); return `<div class="slot${m.winner && m.winner === uid ? ' win' : ''}${m.winner && uid && m.winner !== uid ? ' lose' : ''}">${p ? avatar(p, -1) : '<span class="av empty"></span>'}<span>${p ? `${esc(p.name.split(' ')[0])} <small class="muted">${typeof p.rating === 'number' ? p.rating : 1000}</small>` : (m.round === 0 ? 'bye' : 'TBD')}</span></div>`; };
        return `<div class="match">${line(m.a)}${line(m.b)}${m.room ? `<button class="link tiny" data-go="#/room/${m.room}">${m.winner ? 'Final board' : 'Watch live'}</button>` : ''}</div>`;
      }).join('')}</div>`).join('');
      const champ = t.champion ? P(t.champion) : null;
      body = `${champ ? `<div class="champ">${icon('trophy', 20)} <span><b>${esc(champ.name)}</b> is the ${esc(t.name)} champion!</span></div>` : ''}
        ${mine ? `<button class="btn big pulse" data-go="#/room/${mine.room}">${icon('swords', 18)} Your match is live: play now</button>` : ''}
        <div class="bracket">${cols}</div>
        ${champ && champ.uid === user.uid ? `<button class="btn" data-act="champcard">${icon('share', 16)} Share champion card</button>` : ''}`;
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
      const cv = makeShareCard({ name: user.name, seat: Math.max(0, seat), state, title: 'CHAMPION', subtitle: t.name, streak: streaks(profile?.days || {}).current, theme });
      const r = await shareCanvas(cv, `I won ${t.name} in RAGE – Beat the Wall!`);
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
    case 'play': return localGame(parts[1], [2, 4, 5].includes(+parts[2]) ? +parts[2] : 2);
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
    case 'theme':
      applyTheme(theme === 'light' ? 'dark' : 'light');
      break;
    case 'rules': modal(rulesHTML()); break;
    case 'online2': case 'online4': case 'online5':
      a.disabled = true;
      try { go('#/room/' + await online.createRoom(user, a.dataset.act === 'online5' ? 5 : a.dataset.act === 'online4' ? 4 : 2)); } catch (er) { toast(er.message, true); a.disabled = false; }
      break;
    case 'join': {
      const c = document.getElementById('code').value.trim().toUpperCase();
      if (!c) return;
      go(c.length === 6 ? '#/t/' + c : '#/room/' + c);
      break;
    }
    case 'menu': {
      const m = modal(`<div class="menu">${avatar(user, -1)}<h3>${esc(user.name)} <span class="rating-pill">${icon('star', 13, 'ico-star')}<span>${myRating()}</span></span></h3><p class="muted">${esc(user.email)}</p><button class="btn ghost" data-act="logout">Sign out</button></div>`);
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
      if (u) { await ensureProfile(u).catch(console.warn); }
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
