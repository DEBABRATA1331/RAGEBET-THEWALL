// Rage – Beat the Wall · app shell, competitive screens, tasks, leaderboard, profile, voice, themes & routing
import { GAME } from './config.js';
import { isConfigured, initFirebase, signInWithGoogle, signOutUser, fb, docRef, callFn } from './firebase.js';
import { createGame, removePlayer, applyMove, applyWall, skipTurn, mustPass, palette } from './engine.js';
import { botStep, bestAction } from './bot.js';
import { mountBoard, wallBarsHTML } from './board.js';
import { makeShareCard, shareCanvas } from './sharecard.js';
import {
  loadProfile,
  ensureProfile,
  saveUserPrefs,
  recordCompetitiveResult,
  loadLeaderboardData,
  loadRemoteConfig,
  emptyProfile,
  streaks,
  streakMapHTML,
  dayKey,
} from './streak.js';
import {
  RATING_CONFIG,
  TASK_CONFIG,
  LEADERBOARD_CONFIG,
  SEASONS_CONFIG,
} from './competitive-config.js';
import {
  computeMatchIQ,
  evaluateTitles,
  ensureUserTasks,
  buildLeaderboard,
  getSeasonInfo,
} from './competitive.js';
import { playStreakAnimation } from './streakanim.js';
import { playTitleUnlockAnimation, showSeasonRecapModal } from './titleanim.js';
import { createVoiceSession } from './voice.js';
import { icon, brandMark, brandHeroLogo } from './icons.js';
import { LAST_BENCH_BANNERS, SIDE_GAMES } from './sidegames-config.js';
import { renderLastBenchBanner, renderLastBenchSection, howToStripHTML } from './lastbench.js';
import { loadSideGameStats, evaluateSideGameBadges, toggleNotifyGame } from './sidegames.js';
import * as online from './online.js';

const app = document.getElementById('app');
let user = null;
let profile = null;
let remoteCfg = null;
let cleanup = [];
let theme = localStorage.getItem('rage.theme') === 'light' ? 'light' : 'dark';
let onThemeChange = null;
let cancelQuickMatch = null;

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
const myRating = () => (typeof profile?.rating === 'number' ? profile.rating : RATING_CONFIG.startRating);
const myPlacementLeft = () => (typeof profile?.placementLeft === 'number' ? profile.placementLeft : RATING_CONFIG.placementGames);

function getRegistry() {
  return remoteCfg?.titleRegistry || [];
}
function getTaskCfg() {
  return remoteCfg?.taskCfg || TASK_CONFIG;
}
function findTitle(id) {
  return getRegistry().find((t) => t.id === id) || null;
}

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

function avatar(p, seat, wornTitleId = p?.wornTitle) {
  const col = colors()[seat];
  const titleObj = wornTitleId ? findTitle(wornTitleId) : null;
  const frameCls = titleObj ? ` av-framed frame-${titleObj.frame}` : '';
  const uidAttr = p?.uid ? ` data-uid="${esc(p.uid)}"` : '';
  const inner = p?.photo
    ? `<img class="av${frameCls}"${uidAttr} src="${esc(p.photo)}" referrerpolicy="no-referrer" alt="" style="border-color:${titleObj ? '' : (col || 'var(--line)')}">`
    : `<span class="av${frameCls}"${uidAttr} style="background:${col || '#6c7280'}">${esc((p?.name || '?')[0]).toUpperCase()}</span>`;
  return inner;
}

function placementTag(p) {
  const left = typeof p?.placementLeft === 'number' ? p.placementLeft : 0;
  if (left <= 0) return '';
  const done = RATING_CONFIG.placementGames - left;
  return `<span class="place-tag">Placement ${done}/${RATING_CONFIG.placementGames}</span>`;
}

function wornTitleTag(id) {
  const t = id ? findTitle(id) : null;
  if (!t) return '';
  return `<span class="title-chip frame-txt-${t.frame}">${icon(t.icon || 'award', 11)} ${esc(t.name)}</span>`;
}

function unfinishedDailyCount() {
  const t = profile?.userTasks;
  if (!t || !Array.isArray(t.daily)) return 0;
  return t.daily.filter((x) => !x.done).length;
}

const logo = (big) => big
  ? `<div class="logo big">${brandHeroLogo()}</div>`
  : `<div class="logo compact">${brandMark(34)}<div class="logo-txt"><span class="rage">RAGE</span><span class="btw">Beat&nbsp;the&nbsp;Wall</span></div></div>`;

function socialFooterHTML(compact = false) {
  const siteUrl = GAME.shareUrl || 'https://www.ragebeat.space';
  const siteLbl = GAME.displayUrl || 'www.ragebeat.space';
  const igUrl = GAME.instagramUrl || 'https://www.instagram.com/ragebeat.space?gwpx=MW52dmYyZmVobGxpeA==';
  const igLbl = GAME.instagramHandle || '@ragebeat.space';
  return `<div class="brand-links${compact ? ' compact' : ''}">
    <a class="brand-link" href="${esc(siteUrl)}" target="_blank" rel="noopener noreferrer">${icon('globe', 14)} <span>${esc(siteLbl)}</span></a>
    <a class="brand-link ig" href="${esc(igUrl)}" target="_blank" rel="noopener noreferrer">${icon('instagram', 14)} <span>${esc(igLbl)}</span></a>
    <a class="brand-link" href="/privacy"><span>Privacy</span></a>
  </div>`;
}

function topbar(back = true, title = '', extra = '') {
  const st = streaks(profile?.days || {});
  const pendingTasks = unfinishedDailyCount();
  const backBtn = back
    ? `<button class="icon-btn home-back" data-go="#/" aria-label="Home">${icon('back', 18)}${pendingTasks ? `<span class="tb-mini-badge" title="${pendingTasks} daily tasks left">${pendingTasks}</span>` : ''}</button>`
    : logo(false);
  return `<header class="top">
    ${backBtn}
    <div class="title">${esc(title)}</div>
    ${extra}
    <button class="icon-btn" data-go="#/leaderboard" title="Leaderboard" aria-label="Leaderboard">${icon('barChart', 18)}</button>
    <button class="icon-btn theme-btn" data-act="theme" title="Switch theme" aria-label="Switch theme">${icon(theme === 'light' ? 'moon' : 'sun', 18)}</button>
    <button class="streak-pill${st.playedToday ? ' lit' : ''}" data-go="#/streak" title="Your streak">${icon('flame', 15, 'ico-flame')}<span>${st.current}</span></button>
    ${user ? `<button class="me" data-go="#/profile" aria-label="Profile">${avatar({ ...user, wornTitle: profile?.wornTitle }, -1)}</button>` : `<button class="icon-btn" data-go="#/profile" aria-label="Profile">${icon('user', 18)}</button>`}
  </header>`;
}

// 7 PM local streak reminder
function check7pmReminder() {
  if (!profile) return;
  const st = streaks(profile.days || {});
  const now = new Date();
  const key = 'rage.reminded.' + dayKey(now);
  if (now.getHours() >= 19 && !st.playedToday && !localStorage.getItem(key)) {
    localStorage.setItem(key, '1');
    toast('1 game keeps your streak alive');
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification('RAGE – Beat the Wall', { body: '1 game keeps your streak alive' }); } catch {}
    }
  }
}

// ---------------- screens ----------------
function loginScreen() {
  app.innerHTML = `<div class="screen center login">
    ${logo(true)}
    <p class="lead">Race your pawn across the grid. Drop walls. 1v1, 4-player and 5-player Pentagon.</p>
    <button class="btn google" data-act="google"><svg viewBox="0 0 48 48" width="22"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> Continue with Google</button>
    <button class="btn ghost try-bot-btn" data-act="trybot">${icon('bot', 18)} Try vs Bot</button>
    <p class="fine">We only use your name and photo for the scoreboard. &middot; <a class="fine-link" href="/privacy">Privacy</a></p>
    ${howToStripHTML()}
    <p class="lb-landing-note">Also on RageBeat: <a href="/pen">RAGE Pen</a>, <a href="/chor">RAGE Chor</a> &amp; <a href="/page">RAGE Page</a> (Book Cricket). More Last Bench games coming soon.</p>
    ${socialFooterHTML(true)}
  </div>`;
}

function taskBarHTML(p) {
  const cfg = getTaskCfg();
  const tasks = ensureUserTasks(p?.userTasks, new Date(), cfg);
  const poolMap = new Map([...cfg.dailyPool, ...cfg.weeklyPool].map((t) => [t.id, t]));
  const titleEval = evaluateTitles(p || emptyProfile(user), { seasonDay: getSeasonInfo().day }, getRegistry());
  const nextTitles = titleEval.items.filter((t) => !t.unlocked).slice(0, 2);

  const renderRow = (item, xp) => {
    const def = poolMap.get(item.id);
    if (!def) return '';
    const prog = Math.min(def.target, item.progress || 0);
    const pct = Math.round((prog / def.target) * 100);
    return `<div class="task-row${item.done ? ' done' : ''}">
      <div class="task-main">
        <span class="task-txt">${esc(def.text)}</span>
        <span class="task-xp">${item.done ? icon('check', 14) : `+${xp} XP`}</span>
      </div>
      <div class="task-bar-wrap">
        <div class="prog"><i style="width:${pct}%"></i></div>
        <small>${prog}/${def.target}</small>
      </div>
    </div>`;
  };

  const renderTitleProg = (t) => {
    const pct = t.target ? Math.round((t.progress / t.target) * 100) : 0;
    return `<div class="task-row title-prog">
      <div class="task-main">
        <span class="task-txt">${icon(t.icon || 'award', 14)} ${esc(t.name)} <small class="muted">(${esc(t.description)})</small></span>
        <span class="task-xp">${t.progress}/${t.target}</span>
      </div>
      <div class="task-bar-wrap"><div class="prog"><i style="width:${pct}%"></i></div></div>
    </div>`;
  };

  const dailyLeft = tasks.daily.filter((x) => !x.done).length;
  return `<section class="card task-card">
    <div class="task-head">
      <h3>Tasks &amp; Next Title</h3>
      <span class="badge-pill">${dailyLeft} daily left</span>
    </div>
    <div class="seg small task-tabs">
      <button type="button" class="on" data-task-tab="daily">Daily (${tasks.daily.filter((x) => x.done).length}/${tasks.daily.length})</button>
      <button type="button" data-task-tab="weekly">Weekly (${tasks.weekly.filter((x) => x.done).length}/${tasks.weekly.length})</button>
      <button type="button" data-task-tab="titles">Titles</button>
    </div>
    <div class="task-pane" data-task-pane="daily">${tasks.daily.map((x) => renderRow(x, cfg.dailyXP)).join('')}</div>
    <div class="task-pane hidden" data-task-pane="weekly">${tasks.weekly.map((x) => renderRow(x, cfg.weeklyXP)).join('')}</div>
    <div class="task-pane hidden" data-task-pane="titles">${nextTitles.length ? nextTitles.map(renderTitleProg).join('') : '<p class="muted small">All current titles unlocked!</p>'}</div>
  </section>`;
}

function homeScreen() {
  const st = streaks(profile?.days || {});
  const offline = !isConfigured;
  const rating = myRating();
  const season = getSeasonInfo(new Date(), SEASONS_CONFIG);
  const pLeft = myPlacementLeft();
  const placementText = pLeft > 0 ? `Placement ${RATING_CONFIG.placementGames - pLeft}/${RATING_CONFIG.placementGames}` : '';
  const pendingDaily = unfinishedDailyCount();

  app.innerHTML = `${topbar(false, '')}
  <main class="screen home">
    ${offline ? `<div class="banner">Offline demo: add your Firebase config in <code>js/config.js</code> to turn on Google login, online rooms and tournaments.</div>` : ''}
    <section class="player-hero card" data-go="#/profile">
      <div class="hero-left">
        ${avatar({ ...(user || { name: 'Player' }), wornTitle: profile?.wornTitle }, 0)}
        <div class="hero-meta">
          <div class="hero-name"><b>${esc(user?.name?.split(' ')[0] || 'Player')}</b>${wornTitleTag(profile?.wornTitle)}</div>
          <div class="hero-sub">
            <span class="rating-pill">${icon('star', 12, 'ico-star')}<span>${rating}</span></span>
            ${placementText ? `<span class="place-tag">${placementText}</span>` : ''}
            <span class="lvl-tag">Lv ${profile?.seasonLevel || 1}</span>
          </div>
        </div>
      </div>
      <div class="season-pill">
        <b>${esc(season.label)}</b>
        ${season.showCountdown ? `<small>${icon('clock', 11)} ends in ${season.countdownText}</small>` : `<small>Day ${season.day}</small>`}
      </div>
    </section>

    <p class="streak-line home-streak">${st.playedToday ? `${icon('flame', 15, 'ico-flame')} ${st.current}-day streak locked in today.` : st.current ? `${icon('flame', 15, 'ico-flame')} Play a game today to keep your ${st.current}-day streak.` : `Play one game a day to build your streak.${pendingDaily ? ` · ${pendingDaily} daily tasks ready` : ''}`}</p>

    <section class="modes">
      <button class="mode-card red" data-act="quickmatch" ${offline ? 'disabled' : ''}><span class="mode-ico">${icon('swords', 22)}</span><b>Quick Match 1v1</b><small>Rated · ±150 matchmaking</small></button>
      <button class="mode-card blue" data-act="online2" ${offline ? 'disabled' : ''}><span class="mode-ico">${icon('share', 22)}</span><b>Friend Room 1v1</b><small>Rated · invite code</small></button>
      <button class="mode-card green" data-act="online4" ${offline ? 'disabled' : ''}><span class="mode-ico">${icon('bricks', 22)}</span><b>4 Player Brawl</b><small>Rated · 4 edges, 1 winner</small></button>
      <button class="mode-card yellow" data-go="#/cup" ${offline ? 'disabled' : ''}><span class="mode-ico">${icon('trophy', 22)}</span><b>Tournament</b><small>Rated · knockout up to 8</small></button>
      <button class="mode-card purple span-2" data-act="online5" ${offline ? 'disabled' : ''}><span class="mode-ico">${icon('pentagon', 22)}</span><div class="mode-text"><b>5 Player Pentagon</b><small>Rated · 5 outer edges · First pawn to reach the center wins</small></div></button>
    </section>

    <section class="join">
      <input id="code" maxlength="9" placeholder="Room or cup code" autocomplete="off" ${offline ? 'disabled' : ''}>
      <button class="btn" data-act="join" ${offline ? 'disabled' : ''}>Join</button>
    </section>

    ${taskBarHTML(profile)}

    ${renderLastBenchBanner(LAST_BENCH_BANNERS[0])}

    <section class="card lb-preview" id="homeLbPreview">
      <div class="task-head">
        <h3>Leaderboard</h3>
        <button type="button" class="link tiny" data-go="#/leaderboard">View full &rsaquo;</button>
      </div>
      <div class="lb-prev-rows"><span class="muted small">Loading seasonal top 3…</span></div>
    </section>

    ${renderLastBenchSection(SIDE_GAMES, profile?.notify || [])}

    <section class="quick-nav">
      <button class="btn ghost" data-go="#/leaderboard">${icon('barChart', 16)} Leaderboard</button>
      <button class="btn ghost" data-go="#/profile">${icon('user', 16)} Profile &amp; Titles</button>
    </section>

    <section class="practice">
      <h3>Practice (Unrated · Counts for IQ &amp; Tasks)</h3>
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
    ${socialFooterHTML(false)}
  </main>`;

  app.querySelectorAll('[data-task-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.taskTab;
      app.querySelectorAll('[data-task-tab]').forEach((b) => b.classList.toggle('on', b === btn));
      app.querySelectorAll('[data-task-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.taskPane !== tab));
    });
  });

  app.querySelectorAll('[data-notify-game]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const gid = btn.dataset.notifyGame;
      await toggleNotifyGame(user, profile, gid);
      btn.textContent = "We'll tell you";
      btn.classList.add('done');
      toast("We'll notify you when it drops!");
    });
  });

  // Populate top-3 + user rank preview asynchronously without blocking first paint
  (async () => {
    const host = document.getElementById('homeLbPreview');
    if (!host) return;
    try {
      const { users, prevRanks } = await loadLeaderboardData(profile);
      const rows = buildLeaderboard(users, 'season', { prevRanks }, LEADERBOARD_CONFIG);
      const top3 = rows.slice(0, 3);
      const myRow = rows.find((r) => r.uid === user?.uid);
      const rowsHost = host.querySelector('.lb-prev-rows');
      if (!rowsHost) return;
      if (!top3.length) {
        rowsHost.innerHTML = `<span class="muted small">Play 10 rated matches this season to qualify for Top 3.</span>`;
        return;
      }
      rowsHost.innerHTML = top3.map((r) => `<div class="lb-prev-row${r.uid === user?.uid ? ' me' : ''}">
        <b class="lb-prev-rk">#${r.rank}</b>
        <span class="lb-prev-name">${esc(r.name)}</span>
        <span class="lb-prev-rat">${icon('star', 12, 'ico-star')} ${r.metric}</span>
      </div>`).join('') + (myRow && myRow.rank > 3
        ? `<div class="lb-prev-row me">
            <b class="lb-prev-rk">#${myRow.rank}</b>
            <span class="lb-prev-name">You (${esc(myRow.name)})</span>
            <span class="lb-prev-rat">${icon('star', 12, 'ico-star')} ${myRow.metric}</span>
          </div>`
        : !myRow
          ? `<div class="muted small" style="margin-top:4px;">Play ${Math.max(0, LEADERBOARD_CONFIG.seasonMinMatches - (profile?.seasonGames || 0))} more rated matches to rank.</div>`
          : '');
    } catch {
      const rowsHost = host.querySelector('.lb-prev-rows');
      if (rowsHost) rowsHost.innerHTML = `<span class="muted small">Open Leaderboard to view seasonal rankings.</span>`;
    }
  })();

  if (profile?.pendingSeasonRecap && profile.seenSeasonRecap !== profile.pendingSeasonRecap.seasonNumber) {
    showSeasonRecapModal({
      recap: profile.pendingSeasonRecap,
      user,
      theme,
      onShareToast: toast,
      onAcknowledge: () => {
        profile.seenSeasonRecap = profile.pendingSeasonRecap.seasonNumber;
        saveUserPrefs(user, { seenSeasonRecap: profile.seenSeasonRecap });
      },
    });
  }
}

function rulesHTML() {
  return `<h2>How to play</h2>
  <ol class="rules">
    <li><b>Board &amp; Goal (1v1 &amp; 4P):</b> Played on a <b>9×9</b> grid with <b>1 pawn</b> per player. Reach <b>any square</b> of your rival's shaded starting edge (opposite side) to win.</li>
    <li><b>5-Player Pentagon:</b> 5 players start on the 5 shaded outer edges with <b>4 walls</b> each and race inward toward the golden <b>Center Pentagon</b> — first pawn to reach the center wins.</li>
    <li><b>One action per turn:</b> Move your pawn <b>1 orthogonal step</b> OR <b>place 1 wall</b> — never both. No diagonals, 2-step moves, or jumping.</li>
    <li><b>Walls:</b> <b>10 walls</b> in 1v1 (<b>5</b> in 4P, <b>4</b> in 5P) from a shared pool. Drag a wall block onto the board (or tap a wall button, then tap the board). Never completely trap any pawn.</li>
    <li><b>Rated Play &amp; Elo:</b> Every multiplayer match is rated (starts at <b>300</b>, floor <b>100</b>, K=64 for first 20 placement games, then K=32, K=24 at 1000+). Resigning or timing out is a loss.</li>
    <li><b>Match IQ, Titles &amp; Seasons:</b> Every rated &amp; bot match computes your <b>Match IQ (0–100)</b>, progresses daily/weekly tasks for Season XP, and checks unlockable Titles. Monthly seasons soft-reset ratings above 300 on the 1st at 00:00 IST.</li>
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

// ---------------- Leaderboard Screen ----------------
async function leaderboardScreen() {
  app.innerHTML = `${topbar(true, 'Leaderboard')}<main class="screen center"><div class="spinner"></div></main>`;
  const { users, prevRanks, season } = await loadLeaderboardData(profile);
  let activeTab = 'season';
  let locFilter = profile?.location || 'India';
  let page = 1;

  function render() {
    const rows = buildLeaderboard(users, activeTab, {
      prevRanks,
      friendUids: profile?.friendUids || [],
      myUid: profile?.uid || user?.uid || 'local',
      location: locFilter,
    }, LEADERBOARD_CONFIG);

    const visible = rows.slice(0, page * LEADERBOARD_CONFIG.pageSize);
    const top3 = rows.slice(0, 3);
    const myRow = rows.find((r) => r.uid === (profile?.uid || user?.uid || 'local'));
    const unit = activeTab === 'iq' ? 'IQ' : 'Elo';

    const podiumHTML = top3.length ? `<div class="podium">${[1, 0, 2].map((idx) => {
      const r = top3[idx];
      if (!r) return '<div class="pod empty"></div>';
      const medal = idx === 0 ? 'gold' : idx === 1 ? 'silver' : 'bronze';
      return `<div class="pod ${medal}">
        <span class="pod-rank">#${r.rank}</span>
        ${avatar(r, idx, r.wornTitle)}
        <b>${esc(r.name.split(' ')[0])}</b>
        ${wornTitleTag(r.wornTitle)}
        <span class="pod-score">${r.score} <small>${unit}</small></span>
      </div>`;
    }).join('')}</div>` : '';

    const rowHTML = (r, pinned = false) => {
      const mv = r.movement > 0
        ? `<span class="mv up">${icon('arrowUp', 11)}${r.movement}</span>`
        : r.movement < 0
          ? `<span class="mv dn">${icon('arrowDown', 11)}${Math.abs(r.movement)}</span>`
          : '<span class="mv flat">-</span>';
      return `<div class="lb-row${pinned ? ' pinned' : ''}">
        <span class="lb-rank">#${r.rank}</span>
        ${avatar(r, r.rank - 1, r.wornTitle)}
        <div class="lb-who">
          <div class="lb-name"><b>${pinned ? `You (${esc(r.name.split(' ')[0])})` : esc(r.name.split(' ')[0])}</b>${wornTitleTag(r.wornTitle)}</div>
          <small class="muted">${r.games} games · ${r.winPct}% win</small>
        </div>
        <div class="lb-right"><b>${r.score}</b>${mv}</div>
      </div>`;
    };

    const locPicker = activeTab === 'location'
      ? `<select id="lbLoc" class="loc-select">${SEASONS_CONFIG.locations.map((l) => `<option value="${esc(l)}" ${locFilter === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
      : '';

    const eligibilityMsg = activeTab === 'alltime'
      ? `Play ${Math.max(0, LEADERBOARD_CONFIG.allTimeMinMatches - (profile?.ratedGames || 0))} more rated matches to rank on All-time`
      : `Play ${Math.max(0, LEADERBOARD_CONFIG.seasonMinMatches - (profile?.seasonGames || 0))} more rated matches this season to rank`;

    app.innerHTML = `${topbar(true, `${season.label}`)}
    <main class="screen lb-screen">
      <div class="seg small lb-tabs">
        <button type="button" class="${activeTab === 'season' ? 'on' : ''}" data-lb-tab="season">Season</button>
        <button type="button" class="${activeTab === 'alltime' ? 'on' : ''}" data-lb-tab="alltime">All-time</button>
        <button type="button" class="${activeTab === 'friends' ? 'on' : ''}" data-lb-tab="friends">Friends</button>
        <button type="button" class="${activeTab === 'location' ? 'on' : ''}" data-lb-tab="location">India</button>
        <button type="button" class="${activeTab === 'iq' ? 'on' : ''}" data-lb-tab="iq">IQ</button>
      </div>
      ${locPicker}
      ${podiumHTML}
      <div class="lb-list">
        ${visible.length ? visible.map((r) => rowHTML(r, false)).join('') : `<div class="card center-text muted">No ranked players yet on this tab.</div>`}
      </div>
      ${rows.length > visible.length ? '<button class="btn ghost small" data-act="lbmore">Load more</button>' : ''}
      <div class="lb-pin-bar">
        ${myRow ? rowHTML(myRow, true) : `<div class="lb-row pinned center-text muted small">${eligibilityMsg}</div>`}
      </div>
    </main>`;

    app.querySelectorAll('[data-lb-tab]').forEach((b) => {
      b.onclick = () => { activeTab = b.dataset.lbTab; page = 1; render(); };
    });
    app.querySelector('#lbLoc')?.addEventListener('change', (e) => { locFilter = e.target.value; render(); });
    app.querySelector('[data-act="lbmore"]')?.addEventListener('click', () => { page++; render(); });
  }

  render();
}

// ---------------- Profile Screen ----------------
function ratingGraphSVG(history = [], fallbackRating = 300) {
  const pts = history.length >= 2
    ? history.map((h) => h.r)
    : [RATING_CONFIG.startRating, fallbackRating];
  const min = Math.max(100, Math.min(...pts) - 25);
  const max = Math.max(min + 60, Math.max(...pts) + 25);
  const W = 340, H = 110, PAD = 10;
  const coords = pts.map((v, i) => {
    const x = PAD + (i / Math.max(1, pts.length - 1)) * (W - PAD * 2);
    const y = H - PAD - ((v - min) / (max - min)) * (H - PAD * 2);
    return [x, y];
  });
  const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${PAD},${H - PAD} ${line} ${W - PAD},${H - PAD}`;
  return `<svg class="rgraph" viewBox="0 0 ${W} ${H}">
    <polygon points="${area}" fill="var(--red)" fill-opacity="0.16"/>
    <polyline points="${line}" fill="none" stroke="var(--red)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    ${coords.map(([x, y], idx) => idx === coords.length - 1 ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="var(--yellow)"/>` : '').join('')}
  </svg>`;
}

function profileScreen() {
  const season = getSeasonInfo(new Date(), SEASONS_CONFIG);
  const taskCfg = getTaskCfg();
  const titleEval = evaluateTitles(profile || emptyProfile(user), { seasonDay: season.day }, getRegistry());
  const xp = profile?.xp || 0;
  const lvl = Math.floor(xp / taskCfg.xpPerLevel) + 1;
  const xpInLvl = xp % taskCfg.xpPerLevel;
  const xpPct = Math.round((xpInLvl / taskCfg.xpPerLevel) * 100);

  app.innerHTML = `${topbar(true, 'Profile & Titles')}
  <main class="screen prof-screen">
    <section class="card prof-hero">
      <div class="prof-top">
        ${avatar({ ...(user || { name: profile?.name || 'Player' }), wornTitle: titleEval.wornTitle }, 0, titleEval.wornTitle)}
        <div class="prof-meta">
          <h2>${esc(profile?.name || user?.name || 'Player')}</h2>
          <div class="row">${wornTitleTag(titleEval.wornTitle)} ${placementTag(profile)}</div>
          <div class="prof-nums">
            <span>Rating <b>${myRating()}</b></span>
            <span>Peak <b>${profile?.peakRating || myRating()}</b></span>
            <span>Avg IQ <b>${profile?.avgIQ || '-'}</b></span>
            <span>Best IQ <b>${profile?.bestIQ || '-'}</b></span>
          </div>
        </div>
      </div>
      <div class="xp-row">
        <span>Season Level <b>${lvl}</b></span>
        <small class="muted">${xpInLvl}/${taskCfg.xpPerLevel} XP</small>
      </div>
      <div class="prog"><i style="width:${xpPct}%"></i></div>
      <div class="loc-row">
        <label for="profLoc">${icon('mapPin', 15)} Location</label>
        <select id="profLoc" class="loc-select">
          <option value="">Not set</option>
          ${SEASONS_CONFIG.locations.map((l) => `<option value="${esc(l)}" ${profile?.location === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select>
      </div>
    </section>

    <section class="card">
      <div class="task-head"><h3>Rating History</h3><small class="muted">${profile?.ratedGames || 0} rated matches</small></div>
      ${ratingGraphSVG(profile?.ratingHistory || [], myRating())}
    </section>

    <section class="card">
      <h3>Titles (${titleEval.earnedTitles.length}/${titleEval.items.length})</h3>
      <div class="title-grid">
        ${titleEval.items.map((t) => {
          const isWorn = titleEval.wornTitle === t.id;
          const pct = t.target ? Math.round((t.progress / t.target) * 100) : 0;
          return `<div class="title-item ${t.unlocked ? 'unlocked' : 'locked'}${isWorn ? ' worn' : ''}">
            <div class="ti-top">
              <span class="ti-ico frame-txt-${t.frame}">${icon(t.icon || 'award', 18)}</span>
              <div class="ti-meta">
                <b>${esc(t.name)}</b>
                <small>${esc(t.description)}</small>
              </div>
              ${t.unlocked
                ? `<button type="button" class="btn tiny ${isWorn ? '' : 'ghost'}" data-wear-title="${t.id}">${isWorn ? 'Wearing' : 'Wear'}</button>`
                : `<span class="ti-lock">${icon('lock', 14)} ${t.progress}/${t.target}</span>`}
            </div>
            ${!t.unlocked ? `<div class="prog"><i style="width:${pct}%"></i></div>` : ''}
          </div>`;
        }).join('')}
      </div>
    </section>

    <section class="card">
      <h3>Season Badges</h3>
      <div class="row">
        ${(profile?.badges || []).length ? profile.badges.map((b) => `<span class="badge-pill">${icon('award', 13)} ${esc(b.replace('_', ' '))}</span>`).join('') : '<span class="muted small">Finish a season in Top 1000, Top 100, or Top 10 to earn permanent badges.</span>'}
      </div>
    </section>

    <section class="card lastbench-prof-card" id="profLastBench">
      <div class="task-head"><h3>Last Bench</h3><small class="muted">Just for fun · No rating</small></div>
      <div class="lb-prof-body"><span class="muted small">Loading Last Bench stats…</span></div>
    </section>

    ${(profile?.seasonHistory || []).length ? `<section class="card">
      <h3>Season History</h3>
      ${profile.seasonHistory.map((sh) => `<div class="sh-row"><b>S${sh.season}: ${esc(sh.name)}</b><span>Peak ${sh.peakRating} · Final ${sh.finalRating}${sh.finalRank ? ` · #${sh.finalRank}` : ''}</span></div>`).join('')}
    </section>` : ''}

    ${user ? '<button class="btn ghost danger" data-act="logout">Sign out</button>' : ''}
  </main>`;

  (async () => {
    const box = document.getElementById('profLastBench');
    if (!box) return;
    const stats = await loadSideGameStats(user);
    const liveGames = SIDE_GAMES.filter((g) => g.status === 'live');
    const badges = evaluateSideGameBadges(stats);
    const statRows = liveGames.map((g) => {
      const st = stats[g.id] || { played: 0, wins: 0 };
      return `<div class="lb-stat-row">
        <b>${esc(g.name)}</b>
        <span>${st.played} played &middot; ${st.wins} wins</span>
      </div>`;
    }).join('');
    const badgeHTML = badges.map((b) => `<span class="badge-pill${b.unlocked ? '' : ' locked'}">${icon(b.unlocked ? 'award' : 'lock', 13)} ${esc(b.name)}: ${esc(b.description)} (${b.progress}/${b.target})</span>`).join('');
    const bodyEl = box.querySelector('.lb-prof-body');
    if (bodyEl) bodyEl.innerHTML = `${statRows}<div class="row lb-badge-row">${badgeHTML}</div>`;
  })();

  app.querySelector('#profLoc')?.addEventListener('change', async (e) => {
    profile.location = e.target.value;
    await saveUserPrefs(user, { location: profile.location });
    toast('Location updated');
  });

  app.querySelectorAll('[data-wear-title]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      profile.wornTitle = btn.dataset.wearTitle;
      await saveUserPrefs(user, { wornTitle: profile.wornTitle });
      toast('Equipped title!');
      profileScreen();
    });
  });
}

// ---------------- game screen (shared by local, bot, online) ----------------
function gameScreen({ title, sub = '', topExtra = '', names, photos = [], ratings = [], titles = [], placements = [], uids = [], seatsMine, spectator = false, canUndo = false }) {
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
      const rRating = ratings[oppSeat] ?? RATING_CONFIG.startRating;
      const mRating = ratings[meSeat] ?? RATING_CONFIG.startRating;
      const oppTimer = oppTurn && extra.timer != null ? `<span class="timer${extra.timer <= 10 ? ' low' : ''}">${extra.timer}s</span>` : '';
      const myTimer = myTurnNow && extra.timer != null ? `<span class="timer${extra.timer <= 10 ? ' low' : ''}">${extra.timer}s</span>` : '';
      const skipBtn = extra.skip === oppSeat ? `<button class="btn tiny" data-act="skipafk">Skip</button>` : '';
      const oppPlace = placements[oppSeat] > 0 ? `<span class="place-tag">${RATING_CONFIG.placementGames - placements[oppSeat]}/${RATING_CONFIG.placementGames}</span>` : '';
      playersEl.innerHTML = `<div class="rival-bar${oppTurn ? ' turn' : ''}${s.winner === oppSeat ? ' won' : ''}" style="--c:${cols[oppSeat]}">
        ${avatar({ name: names[oppSeat], photo: photos[oppSeat], uid: uids[oppSeat], wornTitle: titles[oppSeat] }, oppSeat, titles[oppSeat])}
        <div class="rival-meta">
          <div class="rival-name"><b>${esc(names[oppSeat])}</b><span class="rating">${rRating}</span>${oppPlace}${oppTimer}</div>
          <div class="my-mini-meta">${wornTitleTag(titles[oppSeat])}<span class="cname">You · ${mRating}</span>${myTimer}</div>
        </div>
        <div class="rival-right">
          ${skipBtn}
          ${wallBarsHTML(s.wallsLeft[oppSeat] ?? 0, cols[oppSeat])}
        </div>
      </div>`;
      return;
    }

    playersEl.innerHTML = names.map((n, i) => {
      if (i >= s.n) return '';
      const out = !s.active[i];
      const turn = s.winner < 0 && s.turn === i;
      const wl = s.wallsLeft[i] ?? 0;
      const rVal = ratings[i] != null ? `<span class="rating">${ratings[i]}</span>` : '';
      return `<div class="chip${turn ? ' turn' : ''}${out ? ' out' : ''}${s.winner === i ? ' won' : ''}" style="--c:${cols[i]}">
        ${avatar({ name: n, photo: photos[i], uid: uids[i], wornTitle: titles[i] }, i, titles[i])}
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

function animateRatingNumber(el, from, to, duration = 1000) {
  if (!el || from === to) { if (el) el.textContent = String(to); return; }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    el.textContent = String(Math.round(from + (to - from) * eased));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function resultOverlay({
  state,
  names,
  winnerIsMe,
  showCard = winnerIsMe,
  title = 'WINNER',
  subtitle = '',
  eloInfo = null,
  iqInfo = null,
  completedTasks = [],
  guestNote = '',
  buttons = '',
}) {
  const seat = state.winner;
  const col = colors()[seat];
  const st = streaks(profile?.days || {});
  const winnerTitleObj = findTitle(profile?.wornTitle);

  const eloBlock = eloInfo
    ? `<div class="elo-res">
        <span class="elo-anim" data-elo-num>${eloInfo.before}</span>
        <span class="elo-delta ${eloInfo.delta >= 0 ? 'pos' : 'neg'}">${eloInfo.delta > 0 ? '+' : ''}${eloInfo.delta === 0 ? '0 (Cancelled)' : eloInfo.delta}</span>
      </div>`
    : '';

  const iqBlock = iqInfo
    ? `<div class="iq-card">
        <div class="iq-top">
          <span>Match IQ</span>
          <b class="iq-num">${iqInfo.iq}</b>
          <span class="iq-lbl">${esc(iqInfo.label)}</span>
        </div>
        <div class="iq-grades">
          <span><b>${iqInfo.counts.Best}</b> Best</span>
          <span><b>${iqInfo.counts.Good}</b> Good</span>
          <span><b>${iqInfo.counts.Okay}</b> Okay</span>
          <span><b>${iqInfo.counts.Mistake}</b> Mistake</span>
          <span><b>${iqInfo.counts.Blunder}</b> Blunder</span>
        </div>
      </div>`
    : '';

  const taskBlock = completedTasks.length
    ? `<div class="task-done-list">${completedTasks.map((t) => `<div class="task-burst">${icon('check', 15)} <span>${esc(t.text)}</span> <b>+${t.xp} XP</b></div>`).join('')}</div>`
    : '';

  const guestBlock = guestNote
    ? `<div class="guest-cta">
        <p>${esc(guestNote)}</p>
        <button class="btn google small" data-act="google">Sign in with Google</button>
      </div>`
    : '';

  const m = document.createElement('div');
  m.className = 'modal result';
  m.innerHTML = `<div class="sheet">
    <h2 style="color:${col}">${winnerIsMe ? `${icon('crown', 30, 'ico-crown')} You beat the wall!` : `${esc(names[seat])} wins`}</h2>
    ${eloBlock}
    ${iqBlock}
    ${taskBlock}
    ${guestBlock}
    ${showCard ? '<div class="card-preview"></div>' : `<p class="lose-msg">${icon('shieldAlert', 20)} The wall beat you this time. Rage harder.</p>`}
    <div class="row">
      ${showCard ? `<button class="btn" data-x="share">${icon('share', 16)} Share card</button>` : ''}
      ${buttons}
      <button class="btn ghost" data-x="home">Home</button>
    </div>
    ${socialFooterHTML(true)}
    <button class="link" data-x="close">View board</button>
  </div>`;

  const cv = makeShareCard({
    name: names[seat],
    seat,
    state,
    title,
    subtitle,
    streak: winnerIsMe ? st.current : 0,
    theme,
    wornTitle: winnerIsMe ? (winnerTitleObj?.name || '') : '',
    rating: eloInfo ? eloInfo.after : null,
    ratingDelta: eloInfo ? eloInfo.delta : null,
    matchIQ: iqInfo ? iqInfo.iq : null,
    iqLabel: iqInfo ? iqInfo.label : '',
  });
  if (showCard) m.querySelector('.card-preview').appendChild(cv);

  if (eloInfo && !eloInfo.cancelled) {
    animateRatingNumber(m.querySelector('[data-elo-num]'), eloInfo.before, eloInfo.after, 1000);
  }

  m.addEventListener('click', async (e) => {
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'share') {
      const r = await shareCanvas(cv, `${names[seat]} just beat the wall in RAGE! Play at ${GAME.displayUrl || GAME.shareUrl} · Follow ${GAME.instagramHandle || '@ragebeat.space'}`);
      if (r === 'downloaded') toast('Card saved to your device');
    } else if (x === 'home') { m.remove(); go('#/'); }
    else if (x === 'close') m.remove();
  });
  document.body.appendChild(m);
  cleanup.push(() => m.remove());
  return m;
}

async function afterGame(summary) {
  const prevSt = streaks(profile?.days || {});
  let res = null;
  try {
    res = await recordCompetitiveResult(user, summary);
    profile = res?.profile || await loadProfile(user);
  } catch (e) { console.warn(e); }
  const nextSt = streaks(profile?.days || {});
  const pill = document.querySelector('.streak-pill');
  if (pill) {
    pill.innerHTML = `${icon('flame', 15, 'ico-flame')}<span>${nextSt.current}</span>`;
    pill.classList.toggle('lit', nextSt.playedToday);
    pill.classList.add('pop');
  }
  const streakBump = !prevSt.playedToday && nextSt.playedToday && nextSt.current > 0
    ? { from: prevSt.current, to: nextSt.current }
    : null;
  return {
    streakBump,
    newlyUnlocked: res?.newlyUnlocked || [],
    newlyCompletedTasks: res?.newlyCompletedTasks || [],
  };
}

// ---------------- local & bot ----------------
function localGame(kind, mode, opts = {}) {
  const isGuest = !!opts.guest;
  const vsBot = kind === 'bot';
  let state = createGame(mode);
  const human = vsBot ? [0] : [...Array(mode).keys()];
  const cNames = colorNames();
  const names = cNames.slice(0, mode).map((c, i) => (vsBot ? (i === 0 ? (user?.name?.split(' ')[0] || 'You') : `Bot ${c}`) : c));
  const photos = vsBot ? [user?.photo || ''] : [];
  const ratings = vsBot && !isGuest ? [myRating(), 450, 400, 500, 420].slice(0, mode) : [];
  const titles = vsBot && !isGuest ? [profile?.wornTitle || null] : [];
  const ui = gameScreen({
    title: isGuest ? 'Try vs Bot' : vsBot ? (mode === 2 ? 'vs Bot' : mode === 5 ? 'vs 4 Bots · Pentagon' : 'vs 3 Bots') : `Pass & Play ${mode}P`,
    names, photos, ratings, titles, seatsMine: human, canUndo: vsBot,
  });
  const gameId = 'local-' + Date.now();
  let botTimer = null;
  let finished = false;
  let cancelled = false;
  let hintsLeft = 3;
  let undosLeft = 3;
  const history = [];
  let movesLog = [];

  const board = mountBoard(ui.boardEl, {
    state, mySeats: human, theme,
    onMove: (i, to) => {
      if (vsBot && state.turn === 0) history.push({ state: JSON.parse(JSON.stringify(state)), movesLog: [...movesLog] });
      movesLog.push({ type: 'move', pawn: i, to });
      set(applyMove(state, i, to));
    },
    onWall: (x, y, o) => {
      if (vsBot && state.turn === 0) history.push({ state: JSON.parse(JSON.stringify(state)), movesLog: [...movesLog] });
      movesLog.push({ type: 'wall', x, y, o });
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
        // Guest games are unrated and record nothing.
        let iqInfo = null;
        let out = { streakBump: null, newlyUnlocked: [], newlyCompletedTasks: [] };
        if (!isGuest) {
          let serverRes = null;
          if (vsBot) {
            if (GAME.useCloudFunctions && fb.ready && user) {
              try {
                serverRes = await callFn('reportBotMatch', {
                  mode, moves: movesLog, won: state.winner === 0, wallsLeft: state.wallsLeft[0] ?? 0,
                });
                iqInfo = serverRes?.iq || null;
              } catch {}
            }
            if (!iqInfo) iqInfo = computeMatchIQ(mode, movesLog)[0];
          }

          out = await afterGame({
            once: gameId,
            won: vsBot ? state.winner === 0 : false,
            rated: false,
            iqObj: iqInfo,
            mode,
            wallsLeft: state.wallsLeft[0] ?? 0,
            serverApplied: !!serverRes,
            ...(serverRes || {}),
          });
        }

        await new Promise((r) => setTimeout(r, out.streakBump ? 500 : 700));
        if (cancelled) return;
        if (out.streakBump) {
          await playStreakAnimation(out.streakBump);
          if (cancelled) return;
        }
        for (const t of out.newlyUnlocked) {
          await playTitleUnlockAnimation({ title: t, user });
          if (cancelled) return;
        }
        resultOverlay({
          state, names,
          winnerIsMe: vsBot ? state.winner === 0 : false,
          showCard: !vsBot || state.winner === 0,
          iqInfo,
          completedTasks: out.newlyCompletedTasks,
          guestNote: isGuest ? 'Sign in to save your rating and streak' : '',
          subtitle: isGuest ? 'Guest match (Unrated)' : vsBot ? 'vs Bot (Unrated)' : 'Pass & Play',
          buttons: `<button class="btn ghost" data-x="again">Play again</button>`,
        }).addEventListener('click', (e) => { if (e.target.closest('[data-x="again"]')) { clean(); localGame(kind, mode, opts); } });
      })();
      return;
    }
    if (mustPass(state) && human.includes(state.turn)) {
      toast(`${names[state.turn]} has no moves or walls, turn skipped`);
      movesLog.push({ type: 'skip' });
      return set(skipTurn(state));
    }
    if (!human.includes(state.turn)) {
      clearTimeout(botTimer);
      botTimer = setTimeout(() => {
        const next = botStep(state);
        if (next.lastAction?.type === 'move') movesLog.push({ type: 'move', pawn: next.lastAction.pawn, to: next.lastAction.to });
        else if (next.lastAction?.type === 'wall') movesLog.push({ type: 'wall', x: next.lastAction.x, y: next.lastAction.y, o: next.lastAction.o });
        else if (next.lastAction?.type === 'skip') movesLog.push({ type: 'skip' });
        set(next);
      }, 480);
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
    const snap = history.pop();
    movesLog = snap.movesLog;
    set(snap.state);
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
    const ratings = room.players.map((p) => (typeof p.rating === 'number' ? p.rating : RATING_CONFIG.startRating));
    const titles = room.players.map((p) => p.wornTitle || null);
    const placements = room.players.map((p) => p.placementLeft ?? 0);

    if (!board) {
      ui = gameScreen({
        title: room.tournament ? 'Cup match' : `${room.mode}P · ${code}`,
        sub: room.tournament ? `<button class="link" data-go="#/t/${room.tournament}">← Back to bracket</button>` : '',
        topExtra: isIn ? micBtnHTML() : '',
        names,
        photos: room.players.map((p) => p.photo),
        ratings,
        titles,
        placements,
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
      const myIQ = seat >= 0 && Array.isArray(room.iq) ? room.iq[seat] : null;
      const compRes = seat >= 0 && room.competitiveResults ? room.competitiveResults[user.uid] : null;
      const btns = room.tournament
        ? `<button class="btn ghost" data-x="cup">Bracket</button>`
        : (seat >= 0 ? `<button class="btn ghost" data-x="rematch">Rematch</button>` : '');

      (async () => {
        const isFriend = room.roomType === 'friend' || (!room.tournament && room.roomType !== 'matchmaking');
        const out = seat >= 0 ? await afterGame({
          once: 'room-' + code,
          won: room.state.winner === seat,
          rated: true,
          elo: myElo,
          iqObj: myIQ,
          friend: isFriend,
          tournament: !!room.tournament,
          mode: room.mode,
          wallsLeft: room.state.wallsLeft[seat] ?? 0,
          opponentUids: room.playerIds.filter((u) => u !== user.uid),
          leftEarly: (room.leaveOrder || []).includes(seat),
          serverApplied: !!compRes,
          ...(compRes || {}),
        }) : { streakBump: null, newlyUnlocked: [], newlyCompletedTasks: [] };

        await new Promise((r) => setTimeout(r, out.streakBump ? 500 : 700));
        if (cancelled) return;
        if (out.streakBump) {
          await playStreakAnimation(out.streakBump);
          if (cancelled) return;
        }
        for (const t of out.newlyUnlocked) {
          await playTitleUnlockAnimation({ title: t, user });
          if (cancelled) return;
        }
        const ov = resultOverlay({
          state: room.state, names,
          winnerIsMe: room.state.winner === seat,
          buttons: btns,
          eloInfo: myElo,
          iqInfo: myIQ,
          completedTasks: out.newlyCompletedTasks,
          subtitle: room.tournament ? 'Cup match' : `${room.mode}-player rated`,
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
    try { await online.act(user, code, action, v, profile); }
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
      <p class="muted">Room code · Rated Match</p>
      <div class="big-code">${esc(room.code)}</div>
      <div class="row center"><button class="btn small" data-act="invite">${icon('share', 15)} Invite</button><button class="btn ghost small" data-act="copy">Copy link</button></div>
      <div class="voice-bar"></div>
      <div class="seats">${seats.map((p, i) => `<div class="seat${p ? '' : ' empty'}" style="--c:${cols[i]}">${p ? avatar(p, i, p.wornTitle) : '<span class="av empty">+</span>'}<b>${p ? esc(p.name) : 'Waiting…'}</b><span class="seat-meta">${p ? `${wornTitleTag(p.wornTitle)}<span class="rating">${typeof p.rating === 'number' ? p.rating : RATING_CONFIG.startRating}</span>` : ''}${p && p.uid === room.host ? '<small>host</small>' : ''}</span></div>`).join('')}</div>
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

function openQuickMatchModal() {
  const m = modal(`<h2>Finding Match</h2>
    <div class="center-text">
      <div class="spinner" style="margin:8px auto"></div>
      <p id="qmStatus">Searching within ±150 Elo…</p>
    </div>`);
  m.querySelector('.sheet > .btn[data-close]').textContent = 'Cancel';
  const statusEl = m.querySelector('#qmStatus');
  const stop = online.startMatchmaking(
    user,
    profile,
    ({ elapsedSec, range }) => { if (statusEl) statusEl.textContent = `Searching within ±${range} Elo… (${elapsedSec}s)`; },
    (roomCode) => { m.remove(); go('#/room/' + roomCode); },
    (err) => { m.remove(); toast(err, true); },
  );
  cancelQuickMatch = stop;
  m.addEventListener('click', (e) => {
    if (e.target === m || e.target.hasAttribute('data-close')) stop();
  });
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
    <p class="muted">Knockout, 1v1 rated matches. Finish 5 matches first to enter. Winners advance automatically.</p>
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
    if (t.status === 'lobby' && !inCup) { try { await online.joinTournament(user, code); } catch (e) { toast(e.message, true); go('#/cup'); } return; }
    const P = (uid) => t.players.find((p) => p.uid === uid);
    const link = `${location.origin}${location.pathname}#/t/${t.code}`;
    const colsArr = colors();
    let body = '';
    if (t.status === 'lobby') {
      body = `<p class="muted">Cup code</p><div class="big-code">${esc(t.code)}</div>
        <div class="row center"><button class="btn small" data-act="invite">${icon('share', 15)} Invite</button><button class="btn ghost small" data-act="copy">Copy link</button></div>
        <div class="seats list">${t.players.map((p, i) => `<div class="seat" style="--c:${colsArr[i % colsArr.length]}">${avatar(p, i % colsArr.length, p.wornTitle)}<b>${esc(p.name)}</b><span class="seat-meta">${wornTitleTag(p.wornTitle)}<span class="rating">${typeof p.rating === 'number' ? p.rating : RATING_CONFIG.startRating}</span>${p.uid === t.host ? '<small>host</small>' : ''}</span></div>`).join('')}
        ${Array.from({ length: t.cap - t.players.length }, () => '<div class="seat empty"><span class="av empty">+</span><b>Open slot</b></div>').join('')}</div>
        ${t.host === user.uid ? `<button class="btn big" data-act="startcup" ${t.players.length < 2 ? 'disabled' : ''}>Start cup (${t.players.length} players)</button>` : '<p class="muted">Waiting for the host to start…</p>'}`;
    } else {
      const mine = t.matches.find((m) => m.room && !m.winner && (m.a === user.uid || m.b === user.uid));
      const roundName = (r) => (r === t.rounds - 1 ? 'Final' : r === t.rounds - 2 ? 'Semis' : `Round ${r + 1}`);
      const cols = Array.from({ length: t.rounds }, (_, r) => `<div class="round"><h4>${roundName(r)}</h4>${t.matches.filter((m) => m.round === r).map((m) => {
        const line = (uid) => { const p = P(uid); return `<div class="slot${m.winner && m.winner === uid ? ' win' : ''}${m.winner && uid && m.winner !== uid ? ' lose' : ''}">${p ? avatar(p, -1, p.wornTitle) : '<span class="av empty"></span>'}<span>${p ? `${esc(p.name.split(' ')[0])} <small class="muted">${typeof p.rating === 'number' ? p.rating : RATING_CONFIG.startRating}</small>` : (m.round === 0 ? 'bye' : 'TBD')}</span></div>`; };
        return `<div class="match">${line(m.a)}${line(m.b)}${m.room ? `<button class="link tiny" data-go="#/room/${m.room}">${m.winner ? 'Final board' : 'Watch live'}</button>` : ''}</div>`;
      }).join('')}</div>`).join('');
      const champ = t.champion ? P(t.champion) : null;
      body = `${champ ? `<div class="champ">${icon('trophy', 20)} <span><b>${esc(champ.name)}</b> is the ${esc(t.name)} champion!</span></div>` : ''}
        ${mine ? `<button class="btn big pulse" data-go="#/room/${mine.room}">${icon('swords', 18)} Your match is live: play now</button>` : ''}
        <div class="bracket">${cols}</div>
        ${champ && champ.uid === user.uid ? `<button class="btn" data-act="champcard">${icon('share', 16)} Share champion card</button>` : ''}`;
      if (champ && champ.uid === user.uid && !shownChamp) {
        shownChamp = true;
        afterGame({ once: 'cup-' + t.code, won: true, rated: false, tournament: true, mode: 2 });
      }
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
      const cv = makeShareCard({
        name: user.name,
        seat: Math.max(0, seat),
        state,
        title: 'CHAMPION',
        subtitle: t.name,
        streak: streaks(profile?.days || {}).current,
        theme,
        wornTitle: findTitle(profile?.wornTitle)?.name || '',
        rating: myRating(),
      });
      const r = await shareCanvas(cv, `I won ${t.name} in RAGE – Beat the Wall! ${GAME.displayUrl || GAME.shareUrl} · ${GAME.instagramHandle || '@ragebeat.space'}`);
      if (r === 'downloaded') toast('Card saved to your device');
    };
  }, (err) => toast(err.message, true));
  cleanup.push(unsub);
}

// ---------------- router ----------------
async function route() {
  if (cancelQuickMatch) { cancelQuickMatch(); cancelQuickMatch = null; }
  clean();
  document.querySelectorAll('.modal').forEach((m) => m.remove());
  const h = location.hash.replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean);
  const needsOnline = ['room', 'cup', 't'].includes(parts[0]);
  if (parts[0] === 'guest') {
    window.scrollTo(0, 0);
    return localGame('bot', 2, { guest: true });
  }
  if (isConfigured && !user) { sessionStorage.setItem('rage.after', location.hash); return loginScreen(); }
  if (needsOnline && !isConfigured) { toast('Online play needs Firebase config', true); return homeScreen(); }
  window.scrollTo(0, 0);
  switch (parts[0]) {
    case 'play': return localGame(parts[1], [2, 4, 5].includes(+parts[2]) ? +parts[2] : 2);
    case 'room': return roomScreen(parts[1].toUpperCase());
    case 'cup': return cupHome();
    case 't': return cupScreen(parts[1].toUpperCase());
    case 'streak': return streakScreen();
    case 'leaderboard': return leaderboardScreen();
    case 'profile': return profileScreen();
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
    case 'trybot':
      go('#/guest/bot');
      break;
    case 'theme':
      applyTheme(theme === 'light' ? 'dark' : 'light');
      break;
    case 'rules': modal(rulesHTML()); break;
    case 'quickmatch':
      openQuickMatchModal();
      break;
    case 'online2': case 'online4': case 'online5':
      a.disabled = true;
      try { go('#/room/' + await online.createRoom(user, a.dataset.act === 'online5' ? 5 : a.dataset.act === 'online4' ? 4 : 2, 'friend')); } catch (er) { toast(er.message, true); a.disabled = false; }
      break;
    case 'join': {
      const c = document.getElementById('code').value.trim().toUpperCase();
      if (!c) return;
      go(c.length === 6 ? '#/t/' + c : '#/room/' + c);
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
      remoteCfg = await loadRemoteConfig().catch(() => null);
      if (u) { await ensureProfile(u).catch(console.warn); }
      profile = await loadProfile(u).catch(() => null);
      if (u && first === false) {
        const after = sessionStorage.getItem('rage.after');
        sessionStorage.removeItem('rage.after');
        if (after && after !== location.hash) { location.hash = after; return; }
      }
      first = false;
      route();
      check7pmReminder();
    });
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="screen center">${logo(true)}<p class="bad">Couldn't load Firebase: ${esc(e.message)}</p></div>`;
  }
})();
