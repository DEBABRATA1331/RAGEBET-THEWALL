// Online UI, real-time shot replay, 0.3s snap easing, free placement, toss animation & cups for RAGE Pen.
import { signInWithGoogle, isConfigured } from '/js/firebase.js';
import { recordSideGameResult } from '/js/sidegames.js';
import {
  PEN_COLORS,
  PEN_L,
  PEN_W,
  MAXDRAG,
  MAXV,
  AIR,
  TIMERS,
  penLayout,
  inPoly,
  edgeInfo,
  defaultPensForLayout,
  seatZonePoly,
  isPlacementValid,
  calcFlickAngularVelocity,
} from './pen-physics.js';
import {
  DESK_MAP_LIST,
  buildMapSpec,
  checkPenHazard,
  addMapBodiesToWorld,
  chooseBotShot,
} from './pen-maps.js';
import * as net from './pen-online.js';

const BOT_DIFF = {
  easy: { err: 0.28, pow: 0.62 },
  normal: { err: 0.13, pow: 0.78 },
  hard: { err: 0.05, pow: 0.95 },
};

export function initOnlineController(host) {
  const {
    Matter,
    esc,
    sfx,
    toast,
    banner,
    setMsg,
    showPage,
    hideScreen,
    hud,
    segHTML,
    bindSegs,
    makeCard,
    shareCard,
    buildDesk,
    drawPen,
    onExitToMenu,
  } = host;

  const { Engine, Bodies, Body, Composite, Events } = Matter;

  let currentUser = null;
  let setupPrefs = { maxPlayers: 2, winsNeeded: 2, place: 'free', botLevel: 'normal', cupSize: 4, deskMap: 'random' };
  try { Object.assign(setupPrefs, JSON.parse(localStorage.getItem('ragepen.onlinePrefs') || '{}')); } catch {}
  const savePrefs = () => { try { localStorage.setItem('ragepen.onlinePrefs', JSON.stringify(setupPrefs)); } catch {} };
  const DESK_MAP_OPTS = [['random', 'Random'], ...DESK_MAP_LIST.map((m) => [m.id, m.name.replace(' Bench', '').replace(' Hall', '')])];

  // Active online session state
  let roomCode = null;
  let cupCode = null;
  let roomData = null;
  let cupData = null;
  let role = 'player'; // 'player' | 'spectator'
  let mySeat = -1;
  let unsubRoom = null;
  let unsubPlacements = null;
  let unsubCup = null;
  let hbTimer = null;
  let uiTickTimer = null;

  // Local Matter simulation synced from room.pens
  let activeEngine = null;
  let activePens = [];
  let activePoly = [];
  let activeLayout = null;
  let activeMapSpec = null;
  let simDesk = null;
  let simState = 'idle'; // 'idle' | 'placing' | 'aim' | 'moving'
  let simMoveStart = 0;
  let simCalmFrames = 0;
  let simAcc = 0;
  let fallingPens = [];
  let localDrag = null;
  let placeDrag = null;
  let myPlacement = null;
  let myPlaceReady = false;
  let placementsMap = {};
  let snapAnim = null; // { start, dur, from: [{x,y,a}], to: [{x,y,a}] }
  let appliedFlickKey = '';
  let lastCommittedVersion = -1;
  let lastStatusSeen = '';
  let botQueuedKey = '';
  let tossTriggeredKey = '';
  let hostRevealTriggeredKey = '';
  let hostShotFallbackTimer = null;
  let endScreenShownKey = '';
  let lastStreakRes = null;

  function cleanRoomWatchers() {
    if (unsubRoom) { unsubRoom(); unsubRoom = null; }
    if (unsubPlacements) { unsubPlacements(); unsubPlacements = null; }
    clearInterval(hbTimer); hbTimer = null;
    clearInterval(uiTickTimer); uiTickTimer = null;
    clearTimeout(hostShotFallbackTimer); hostShotFallbackTimer = null;
  }

  function cleanCupWatcher() {
    if (unsubCup) { unsubCup(); unsubCup = null; }
  }

  function resetSimState() {
    cleanRoomWatchers();
    roomCode = null;
    roomData = null;
    role = 'player';
    mySeat = -1;
    activeEngine = null;
    activePens = [];
    fallingPens = [];
    localDrag = null;
    placeDrag = null;
    myPlacement = null;
    myPlaceReady = false;
    placementsMap = {};
    snapAnim = null;
    appliedFlickKey = '';
    lastCommittedVersion = -1;
    lastStatusSeen = '';
    botQueuedKey = '';
    tossTriggeredKey = '';
    hostRevealTriggeredKey = '';
    endScreenShownKey = '';
    setTimerText('');
    showPlaceBar(false);
  }

  function setTimerText(txt, warn = false) {
    const el = document.getElementById('timerPill');
    if (!el) return;
    el.hidden = !txt;
    el.textContent = txt || '';
    el.classList.toggle('warn', !!warn);
  }

  function showPlaceBar(on) {
    const bar = document.getElementById('placeBar');
    if (bar) bar.hidden = !on;
  }

  async function requireAuth(afterSignIn) {
    if (currentUser) return afterSignIn();
    if (!isConfigured) {
      toast('Firebase is not configured');
      return;
    }
    showPage(`<h2>Sign in to play online</h2>
      <p class="hand">Google sign-in puts your name on the desk and saves your daily streak. Side games never touch rating or Match IQ.</p>
      <button class="btn primary" id="olSignIn">Continue with Google</button>
      <button class="btn ghost" id="olCancel">Back</button>`);
    document.getElementById('olSignIn').onclick = async () => {
      try {
        await signInWithGoogle();
      } catch (e) {
        toast(e?.message || 'Sign-in failed');
      }
    };
    document.getElementById('olCancel').onclick = () => {
      history.replaceState(null, '', '/pen');
      onExitToMenu();
    };
  }

  function openOnlineMenu() {
    requireAuth(() => showOnlineSetup());
  }

  function showOnlineSetup() {
    hud(false);
    showPage(`<h2>Play online</h2>
      <p class="hand">Create a room or tournament and share the WhatsApp link with friends. Just for fun — keeps your streak alive!</p>
      <div class="lbl">Players (desk shape adapts)</div>
      ${segHTML('maxPlayers', [[2, '2 · Rectangle'], [3, '3 · Triangle'], [4, '4 · Square']], setupPrefs.maxPlayers)}
      <div class="lbl">Rounds to win</div>
      ${segHTML('winsNeeded', [[1, '1'], [2, '2'], [3, '3']], setupPrefs.winsNeeded)}
      <div class="lbl">Match start</div>
      ${segHTML('place', [['quick', 'Quick start'], ['free', 'Free placement']], setupPrefs.place)}
      <div class="lbl">Bot difficulty (if added)</div>
      ${segHTML('botLevel', [['easy', 'Easy'], [ 'normal', 'Normal' ], ['hard', 'Hard']], setupPrefs.botLevel)}
      <div class="lbl">Desk map</div>
      ${segHTML('deskMap', DESK_MAP_OPTS, setupPrefs.deskMap || 'random')}
      <button class="btn primary" id="olCreateRoom">Create friend room</button>
      <div class="ol-join-row">
        <input id="olCodeInput" maxlength="8" placeholder="Room or cup code" autocomplete="off">
        <button class="btn ol-join-btn" id="olJoinBtn">Join</button>
      </div>
      <div class="lbl" style="margin-top:8px;">Online Knockout Cup</div>
      ${segHTML('cupSize', [[4, '4 players'], [8, '8 players']], setupPrefs.cupSize)}
      <button class="btn" id="olCreateCup" style="justify-content:center;">Create online tournament</button>
      <button class="btn ghost" id="olBack">Back</button>`);

    bindSegs((k, v) => {
      setupPrefs[k] = ['maxPlayers', 'winsNeeded', 'cupSize'].includes(k) ? +v : v;
      savePrefs();
    });

    document.getElementById('olCreateRoom').onclick = async () => {
      try {
        const code = await net.createPenRoom(currentUser, setupPrefs);
        history.replaceState(null, '', `/pen?room=${code}`);
        enterRoom(code);
      } catch (e) { toast(e?.message || 'Could not create room'); }
    };

    document.getElementById('olJoinBtn').onclick = () => {
      const code = document.getElementById('olCodeInput').value.trim().toUpperCase();
      if (!code) return toast('Enter a room or cup code');
      if (code.length === 6 && !code.includes('-')) {
        history.replaceState(null, '', `/pen?cup=${code}`);
        enterCup(code);
      } else {
        history.replaceState(null, '', `/pen?room=${code}`);
        enterRoom(code);
      }
    };

    document.getElementById('olCreateCup').onclick = async () => {
      try {
        const code = await net.createPenCup(currentUser, {
          size: setupPrefs.cupSize,
          winsNeeded: setupPrefs.winsNeeded,
          place: setupPrefs.place,
          botLevel: setupPrefs.botLevel,
          deskMap: setupPrefs.deskMap || 'random',
        });
        history.replaceState(null, '', `/pen?cup=${code}`);
        enterCup(code);
      } catch (e) { toast(e?.message || 'Could not create cup'); }
    };

    document.getElementById('olBack').onclick = onExitToMenu;
  }

  // ---------------- Room Entry & Snapshot Loop ----------------
  async function enterRoom(code) {
    resetSimState();
    roomCode = String(code).trim().toUpperCase();
    showPage(`<h2>Joining ${esc(roomCode)}…</h2><p class="hand">Setting up the desk…</p>`);
    try {
      const joined = await net.joinPenRoom(currentUser, roomCode);
      if (joined.role === 'full') {
        showPage(`<h2>Room Full</h2><p class="hand">${esc(joined.reason)}</p>
          <button class="btn primary" id="olHome">Back to menu</button>`);
        document.getElementById('olHome').onclick = leaveToMenu;
        return;
      }
      role = joined.role;
      mySeat = joined.seat ?? -1;
      if (joined.role === 'spectator') toast(joined.reason);

      hbTimer = setInterval(() => {
        if (roomCode && currentUser && role === 'player') net.heartbeatRoom(currentUser, roomCode);
      }, TIMERS.heartbeatMs);

      uiTickTimer = setInterval(onTimerTick, 500);

      unsubRoom = net.watchPenRoom(roomCode, onRoomSnapshot, (err) => {
        toast(err?.message || 'Room sync error');
      });
      unsubPlacements = net.watchPlacements(roomCode, (map) => {
        placementsMap = map;
        checkHostPlacementReveal();
      });
    } catch (e) {
      showPage(`<h2>Room error</h2><p class="hand">${esc(e?.message || 'Could not join room')}</p>
        <button class="btn primary" id="olHome">Back to menu</button>`);
      document.getElementById('olHome').onclick = leaveToMenu;
    }
  }

  async function leaveToMenu() {
    const codeToLeave = roomCode;
    resetSimState();
    history.replaceState(null, '', '/pen');
    if (codeToLeave && currentUser && role === 'player') {
      await net.leavePenRoom(currentUser, codeToLeave).catch(() => {});
    }
    if (cupCode) enterCup(cupCode);
    else onExitToMenu();
  }

  function rebuildPhysicsForLayout(n, pensArr, mapId = 'classic') {
    activeLayout = penLayout(n);
    activePoly = activeLayout.poly;
    activeMapSpec = buildMapSpec(n, mapId);
    simDesk = buildDesk(activePoly, activeMapSpec);
    activeEngine = Engine.create({ gravity: { x: 0, y: 0, scale: 0 } });
    activeEngine.positionIterations = 8;
    activeEngine.velocityIterations = 6;
    addMapBodiesToWorld(Matter, activeEngine.world, activeMapSpec);
    activePens = pensArr.map((p, i) => {
      const b = Bodies.rectangle(p.x, p.y, PEN_L, PEN_W, {
        chamfer: { radius: 4.5 },
        frictionAir: AIR,
        friction: 0.03,
        restitution: 0.6,
        density: 0.0026,
        label: 'onlinepen' + i,
      });
      Body.setInertia(b, b.inertia * 0.45);
      Body.setAngle(b, p.a);
      b.owner = i;
      b.alive = p.alive !== false;
      if (b.alive) Composite.add(activeEngine.world, b);
      return b;
    });
    Events.on(activeEngine, 'collisionStart', (e) => {
      for (const pair of e.pairs) {
        const a = pair.bodyA, b = pair.bodyB;
        const v = Math.hypot(a.velocity.x - b.velocity.x, a.velocity.y - b.velocity.y);
        if (v > 1.2) {
          sfx.hit(v);
          if (v > 6 && navigator.vibrate) try { navigator.vibrate(15); } catch {}
        }
      }
    });
  }

  function renderOnlineChips(r) {
    const el = document.getElementById('chips');
    if (!el || !r) return;
    const nowMs = Date.now();
    const winsNeeded = r.settings?.winsNeeded || 2;
    el.innerHTML = (r.seats || []).map((s, i) => {
      const alive = r.pens?.[i]?.alive !== false;
      const offline = !s.bot && s.lastSeen && (nowMs - s.lastSeen > TIMERS.offlineMs);
      const wCount = r.wins?.[s.uid] || 0;
      const pips = winsNeeded > 1 ? ' ' + '●'.repeat(wCount) + '○'.repeat(Math.max(0, winsNeeded - wCount)) : '';
      return `<div class="chip${r.turn === i && r.status === 'playing' ? ' turn' : ''}${!alive ? ' out' : ''}">
        <i style="background:${PEN_COLORS[s.color % 4].cap}"></i>${esc(s.name)}${s.bot ? ' · bot' : ''}${offline ? ' <small>(offline)</small>' : ''}<b>${pips}</b>
      </div>`;
    }).join('');
  }

  function onRoomSnapshot(r) {
    if (!r) {
      toast('Room closed');
      resetSimState();
      onExitToMenu();
      return;
    }
    roomData = r;
    const myIdx = (r.seats || []).findIndex((s) => s.uid === currentUser?.uid);
    mySeat = myIdx;
    role = myIdx >= 0 ? 'player' : 'spectator';

    if (r.status === 'lobby') {
      hud(false);
      showPlaceBar(false);
      setTimerText('');
      renderLobby(r);
      lastStatusSeen = 'lobby';
      return;
    }

    const n = (r.seats || []).length;
    const mapId = r.activeMap || 'classic';
    if (!activeLayout || activePens.length !== n || activeMapSpec?.id !== mapId) {
      rebuildPhysicsForLayout(n, r.pens?.length === n ? r.pens : defaultPensForLayout(n), mapId);
    }

    renderOnlineChips(r);

    // Handle FREE PLACEMENT phase
    if (r.status === 'placing') {
      hud(true);
      hideScreen();
      simState = 'placing';
      showPlaceBar(role === 'player' && !myPlaceReady);
      if (lastStatusSeen !== `placing_${r.version}`) {
        myPlaceReady = false;
        const def = defaultPensForLayout(n)[Math.max(0, mySeat)] || { x: 0, y: 0, a: 0 };
        myPlacement = { x: def.x, y: def.y, a: def.a };
        if (role === 'player') {
          net.submitPlacement(currentUser, r.code, { ...myPlacement, ready: false });
          setMsg('Drag & rotate your pen inside your zone, then tap Ready');
        } else {
          setMsg('Players are placing their pens…');
        }
        lastStatusSeen = `placing_${r.version}`;
      }
      bindPlacementBar();
      return;
    }

    showPlaceBar(false);

    // Handle TOSS phase
    if (r.status === 'toss') {
      hud(true);
      const tossKey = `${r.code}_${r.matchNumber}_${r.version}`;
      if (lastStatusSeen === `placing_${r.version - 1}`) {
        banner('PENS DOWN', 'REVEAL!');
      }
      if (tossTriggeredKey !== tossKey) {
        tossTriggeredKey = tossKey;
        snapToTruth(r.pens, true);
        showTossOverlay(r);
      }
      lastStatusSeen = `toss_${r.version}`;
      return;
    }

    // Handle PLAYING phase
    if (r.status === 'playing') {
      hud(true);
      if (lastStatusSeen.startsWith('placing_')) {
        banner('PENS DOWN', 'REVEAL!');
      }
      if (lastStatusSeen.startsWith('lobby') || lastStatusSeen.startsWith('roundOver') || lastStatusSeen.startsWith('toss')) {
        hideScreen();
        const mLabel = activeMapSpec && activeMapSpec.id !== 'classic' ? ` · ${activeMapSpec.name}` : '';
        banner(`Round ${r.round}${mLabel}`, 'FLICK!');
        sfx.bell();
      }
      lastStatusSeen = `playing_${r.version}`;

      // Snap gently if this version has settled truth from shooter
      if (r.pens?.length === n && lastCommittedVersion !== r.version && !r.flick) {
        lastCommittedVersion = r.version;
        appliedFlickKey = '';
        snapToTruth(r.pens, false);
        if (Array.isArray(r.fallShouts) && r.fallShouts.length) toast(r.fallShouts[0]);
      }

      // Trigger incoming shot replay when room.flick arrives for current version
      if (r.flick && r.flick.version === r.version) {
        const fKey = `${r.version}_${r.flick.seat}_${r.flick.ts || 0}`;
        if (appliedFlickKey !== fKey) {
          appliedFlickKey = fKey;
          playFlick(r.flick);
        }
      } else if (!r.flick) {
        // Turn waiting for aim/shot
        const seatObj = r.seats[r.turn];
        if (simState !== 'moving') {
          simState = 'aim';
          if (role === 'spectator') {
            setMsg(`Watching · ${seatObj.name}'s turn`);
          } else if (r.turn === mySeat) {
            setMsg('Your turn: pull back from your pen and let go');
          } else {
            setMsg(`${seatObj.name} is aiming…`);
          }
        }
        // Host executes bot shots automatically
        if (seatObj?.bot && r.host === currentUser?.uid) {
          const bk = `${r.version}_${r.turn}`;
          if (botQueuedKey !== bk) {
            botQueuedKey = bk;
            setTimeout(() => runOnlineBotShot(r), 650);
          }
        }
      }
      return;
    }

    // Handle ROUND OVER phase
    if (r.status === 'roundOver') {
      hud(true);
      setTimerText('');
      snapToTruth(r.pens, false);
      const wIdx = r.lastRoundWinner ?? 0;
      const wp = r.seats[wIdx] || r.seats[0];
      const winsList = r.seats.map((s) => `<span><i style="background:${PEN_COLORS[s.color % 4].cap}"></i>${esc(s.name)} ${r.wins?.[s.uid] || 0}</span>`).join('');
      const isHost = r.host === currentUser?.uid;
      if (lastStatusSeen !== `roundOver_${r.version}`) {
        sfx.win();
        lastStatusSeen = `roundOver_${r.version}`;
      }
      showPage(`<h2 style="color:${PEN_COLORS[wp.color % 4].cap}">${esc(wp.name)} beat the pen!</h2>
        <p class="hand">Round ${r.round} goes to ${esc(wp.name)}. First to ${r.settings?.winsNeeded || 2} wins the match.</p>
        <div class="score">${winsList}</div>
        ${isHost
          ? '<button class="btn primary" id="olNextRound">Next round</button>'
          : '<p class="hand" style="text-align:center;">Waiting for host to start next round…</p>'}`);
      if (isHost) {
        document.getElementById('olNextRound').onclick = () => net.startNextRound(currentUser, r.code, r.version);
      }
      return;
    }

    // Handle DONE (Match End) phase
    if (r.status === 'done') {
      hud(true);
      setTimerText('');
      if (r.winner === null || r.winner === undefined) {
        toast('Room ended');
        leaveToMenu();
        return;
      }
      snapToTruth(r.pens, false);
      renderOnlineResult(r);
    }
  }

  function renderLobby(r) {
    const shareUrl = `https://www.ragebeat.space/pen?room=${r.code}`;
    const shareMsg = `Pen fight on the last bench! Join my RAGE Pen room: ${shareUrl}`;
    const waUrl = `https://wa.me/?text=${encodeURIComponent(shareMsg)}`;
    const isHost = r.host === currentUser?.uid;
    const maxP = r.settings?.maxPlayers || 2;
    const seatsHTML = Array.from({ length: maxP }, (_, idx) => {
      const s = r.seats[idx];
      const col = PEN_COLORS[idx % 4].cap;
      if (!s) {
        return `<div class="ol-seat empty" style="--c:${col}">
          <i class="dot" style="background:${col}"></i>
          <span>Waiting…</span>
          ${isHost ? `<button type="button" class="ol-mini-btn" data-addbot="${idx}">+ Bot</button>` : ''}
        </div>`;
      }
      const av = s.photo
        ? `<img class="ol-av" src="${esc(s.photo)}" referrerpolicy="no-referrer" alt="">`
        : `<span class="ol-av init" style="background:${col}">${esc(s.name[0]?.toUpperCase() || 'P')}</span>`;
      return `<div class="ol-seat" style="--c:${col}">
        ${av}
        <b>${esc(s.name)}${s.uid === r.host ? ' (Host)' : ''}${s.bot ? ' · Bot' : ''}</b>
        ${isHost && s.uid !== currentUser?.uid ? `<button type="button" class="ol-mini-btn danger" data-kick="${esc(s.uid)}">Kick</button>` : ''}
      </div>`;
    }).join('');

    showPage(`<h2>Friend Room</h2>
      <div class="ol-big-code">${esc(r.code)}</div>
      <p class="hand" style="text-align:center;margin-top:-4px;">${r.seats.length}/${maxP} seated &middot; First to ${r.settings?.winsNeeded || 2} &middot; ${r.settings?.place === 'free' ? 'Free place' : 'Quick start'}</p>
      <div class="ol-share-row">
        <button class="btn primary" id="olShareLink" style="margin:0;">Share link</button>
        <a class="btn ol-wa-btn" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer" style="margin:0;justify-content:center;">WhatsApp</a>
      </div>
      <div class="ol-seats">${seatsHTML}</div>
      ${isHost
        ? `<button class="btn primary" id="olStartMatch" ${r.seats.length < 2 ? 'disabled' : ''}>${r.seats.length < 2 ? 'Need 2+ players' : 'Start match'}</button>`
        : '<p class="hand" style="text-align:center;">Waiting for host to start…</p>'}
      <button class="btn ghost" id="olLeaveLobby">Leave room</button>`);

    document.getElementById('olShareLink').onclick = async () => {
      if (navigator.share) {
        try { await navigator.share({ title: 'RAGE Pen Room', text: shareMsg, url: shareUrl }); return; } catch {}
      }
      try { await navigator.clipboard.writeText(shareUrl); toast('Invite link copied!'); } catch { toast(shareUrl); }
    };

    document.querySelectorAll('[data-addbot]').forEach((b) => {
      b.onclick = () => net.addBotToRoom(currentUser, r.code).catch((e) => toast(e.message));
    });
    document.querySelectorAll('[data-kick]').forEach((b) => {
      b.onclick = () => net.kickFromRoom(currentUser, r.code, b.dataset.kick).catch((e) => toast(e.message));
    });
    const startBtn = document.getElementById('olStartMatch');
    if (startBtn) startBtn.onclick = () => net.startPenRoom(currentUser, r.code).catch((e) => toast(e.message));
    document.getElementById('olLeaveLobby').onclick = leaveToMenu;
  }

  function showTossOverlay(r) {
    const n = r.seats.length;
    const winnerIdx = r.tossWinner ?? 0;
    const winnerName = r.seats[winnerIdx]?.name || 'Player 1';
    const isCoin = n === 2;
    const deg = isCoin ? (winnerIdx === 0 ? 1440 : 1620) : (1080 + winnerIdx * (360 / n));
    showPage(`<h2>${isCoin ? 'Coin Toss' : 'Bottle Spin'}</h2>
      <div class="toss-stage">
        <div class="toss-spin ${isCoin ? 'coin' : 'bottle'}" style="--deg:${deg}deg;">${isCoin ? '&#x25CE;' : '&#x27A4;'}</div>
      </div>
      <p class="hand" style="text-align:center;" id="tossTxt">${isCoin ? 'Flipping coin…' : 'Spinning bottle…'}</p>`);
    setTimeout(() => {
      const txt = document.getElementById('tossTxt');
      if (txt) txt.innerHTML = `<b style="color:${PEN_COLORS[winnerIdx % 4].cap}">${esc(winnerName)}</b> goes first!`;
      sfx.bell();
      if (r.host === currentUser?.uid && roomData?.status === 'toss') {
        setTimeout(() => net.finishToss(currentUser, r.code, r.version), 900);
      }
    }, 1150);
  }

  // ---------------- Free Placement Controls ----------------
  function bindPlacementBar() {
    const rotL = document.getElementById('plRotL');
    const rotR = document.getElementById('plRotR');
    const readyBtn = document.getElementById('plReady');
    if (rotL) rotL.onclick = () => rotateMyPlacement(-0.26);
    if (rotR) rotR.onclick = () => rotateMyPlacement(0.26);
    if (readyBtn) readyBtn.onclick = async () => {
      if (!myPlacement || !roomData || myPlaceReady) return;
      myPlaceReady = true;
      showPlaceBar(false);
      setMsg('Locked in! Waiting for others…');
      await net.submitPlacement(currentUser, roomData.code, { ...myPlacement, ready: true });
    };
  }

  function rotateMyPlacement(delta) {
    if (!myPlacement || !roomData || myPlaceReady) return;
    const n = roomData.seats.length;
    const nextA = myPlacement.a + delta;
    if (isPlacementValid(myPlacement.x, myPlacement.y, nextA, mySeat, n, roomData.activeMap || 'classic')) {
      myPlacement.a = nextA;
      net.submitPlacement(currentUser, roomData.code, { ...myPlacement, ready: false });
    } else {
      toast('Keep your pen inside your zone & clear of hazards');
    }
  }

  function checkHostPlacementReveal() {
    const r = roomData;
    if (!r || r.status !== 'placing' || r.host !== currentUser?.uid) return;
    const rk = `${r.code}_${r.version}`;
    if (hostRevealTriggeredKey === rk) return;
    const humanSeats = (r.seats || []).filter((s) => !s.bot);
    const allReady = humanSeats.length > 0 && humanSeats.every((s) => placementsMap[s.uid]?.ready);
    const timedOut = Date.now() - (r.placeStartedAt || 0) >= TIMERS.placeSec * 1000;
    if (allReady || timedOut) {
      hostRevealTriggeredKey = rk;
      net.revealPlacements(currentUser, r.code, r.version, placementsMap);
    }
  }

  // ---------------- Shot Simulation, Snap Easing & Timers ----------------
  function snapToTruth(truthPens, instant = false) {
    if (!truthPens || !activePens.length) return;
    const from = [];
    const to = [];
    for (let i = 0; i < activePens.length; i++) {
      const b = activePens[i];
      const tp = truthPens[i];
      if (!tp) continue;
      from.push({ x: b.position.x, y: b.position.y, a: b.angle });
      to.push({ x: tp.x, y: tp.y, a: tp.a });

      if (b.alive && !tp.alive) {
        b.alive = false;
        Composite.remove(activeEngine.world, b);
        fallingPens.push({ owner: i, t0: performance.now(), x: b.position.x, y: b.position.y, a: b.angle, vx: b.velocity.x, vy: b.velocity.y, va: b.angularVelocity });
        sfx.fall();
      } else if (!b.alive && tp.alive) {
        b.alive = true;
        Composite.add(activeEngine.world, b);
      }
      Body.setVelocity(b, { x: 0, y: 0 });
      Body.setAngularVelocity(b, 0);
      if (instant) {
        Body.setPosition(b, { x: tp.x, y: tp.y });
        Body.setAngle(b, tp.a);
      }
    }
    snapAnim = instant ? null : { start: performance.now(), dur: TIMERS.snapMs, from, to };
  }

  let currentShotShouts = [];

  function playFlick(flick) {
    const r = roomData;
    if (!r || !activePens[flick.seat]) return;
    clearTimeout(hostShotFallbackTimer);
    snapAnim = null;
    currentShotShouts = [];

    // Reset all pens cleanly to agreed start state before replaying flick identically
    r.pens.forEach((tp, i) => {
      const b = activePens[i];
      if (!b) return;
      b.alive = tp.alive !== false;
      Body.setVelocity(b, { x: 0, y: 0 });
      Body.setAngularVelocity(b, 0);
      Body.setPosition(b, { x: tp.x, y: tp.y });
      Body.setAngle(b, tp.a);
      if (b.alive && !Composite.allBodies(activeEngine.world).includes(b)) {
        Composite.add(activeEngine.world, b);
      } else if (!b.alive) {
        Composite.remove(activeEngine.world, b);
      }
    });

    const pen = activePens[flick.seat];
    Body.setVelocity(pen, { x: flick.dx * flick.power * MAXV, y: flick.dy * flick.power * MAXV });
    const angVel = calcFlickAngularVelocity(pen.position, flick.gx, flick.gy, flick.dx, flick.dy, flick.power, flick.spinJitter || 0);
    Body.setAngularVelocity(pen, angVel);
    sfx.flick();

    simState = 'moving';
    simMoveStart = performance.now();
    simCalmFrames = 0;
    setMsg('');

    // Host disconnects fallback: if shooter disconnects mid-shot, host commits end truth after 10s
    if (r.host === currentUser?.uid) {
      const shotVersion = r.version;
      hostShotFallbackTimer = setTimeout(() => {
        if (roomData && roomData.version === shotVersion && roomData.status === 'playing' && roomData.flick) {
          commitSimulatedResult(shotVersion, true);
        }
      }, TIMERS.shotTimeoutMs);
    }
  }

  function commitSimulatedResult(expectedVersion, isHostFallback = false) {
    const r = roomData;
    if (!r || r.status !== 'playing' || r.version !== expectedVersion) return;
    const prevAlive = r.pens.map((p) => p.alive !== false);
    const nextPens = activePens.map((b) => ({
      x: b.position.x,
      y: b.position.y,
      a: b.angle,
      alive: !!b.alive,
    }));
    const fellSeats = nextPens.map((p, i) => (prevAlive[i] && !p.alive ? i : -1)).filter((i) => i >= 0);
    lastCommittedVersion = expectedVersion;
    net.commitShotResult(currentUser, r.code, expectedVersion, { pens: nextPens, fellSeats, fallShouts: currentShotShouts, isHostFallback });
  }

  function runOnlineBotShot(r) {
    if (!roomData || roomData.version !== r.version || roomData.status !== 'playing' || roomData.flick) return;
    const me = activePens[r.turn];
    const diff = r.settings?.botLevel || 'normal';
    if (!me || !me.alive) return;
    const shot = chooseBotShot(me, activePens, activeMapSpec || buildMapSpec(r.seats.length, r.activeMap || 'classic'), diff, Math.random);
    if (!shot) return;
    const spinJitter = (Math.random() - 0.5) * 0.06;
    net.sendFlick(currentUser, r.code, r.version, { seat: r.turn, gx: shot.gx, gy: shot.gy, dx: shot.dx, dy: shot.dy, power: shot.power, spinJitter }).catch(() => {});
  }

  function onTimerTick() {
    const r = roomData;
    if (!r) return;
    renderOnlineChips(r);

    if (r.status === 'placing') {
      const left = Math.max(0, Math.ceil((TIMERS.placeSec * 1000 - (Date.now() - (r.placeStartedAt || 0))) / 1000));
      setTimerText(`Place: ${left}s`, left <= 4);
      checkHostPlacementReveal();
      return;
    }

    if (r.status === 'playing' && !r.flick) {
      const left = Math.max(0, Math.ceil((TIMERS.turnSec * 1000 - (Date.now() - (r.turnStartedAt || 0))) / 1000));
      setTimerText(`${left}s`, left <= 5);
      if (left === 0 && role === 'player') {
        net.skipTimedOutTurn(currentUser, r.code, r.version);
      }
      // Host AFK removal: 60s silent in active match removes pen for current round
      if (r.host === currentUser?.uid) {
        const nowMs = Date.now();
        for (let i = 0; i < (r.seats || []).length; i++) {
          const s = r.seats[i];
          if (!s.bot && r.pens?.[i]?.alive && s.lastSeen && (nowMs - s.lastSeen > TIMERS.afkOutMs)) {
            net.removeAfkSeatFromRound(currentUser, r.code, r.version, i);
            break;
          }
        }
      }
      return;
    }

    setTimerText('');
  }

  // ---------------- End Screen & Side-Game Stats ----------------
  function renderOnlineResult(r) {
    const w = r.winner ?? 0;
    const key = `${r.code}_${r.matchNumber}_${r.version}`;
    const L = penLayout(r.seats.length);
    const desk = simDesk || buildDesk(L.poly);
    const players = r.seats.map((s) => ({ name: s.name, wins: r.wins?.[s.uid] || 0, color: s.color, bot: s.bot }));
    const pensForCard = activePens.length ? activePens : (r.pens || []);
    const fakeG = { L: { poly: L.poly }, desk, players, pens: pensForCard };
    const wp = players[w] || players[0];

    const isNewResult = endScreenShownKey !== key;
    if (isNewResult) {
      endScreenShownKey = key;
      lastStreakRes = null;
      sfx.win();
    }

    const activeHumans = r.seats.filter((s) => !s.bot && s.connected !== false).length;
    const votedCount = (r.rematch || []).length;
    const iVoted = (r.rematch || []).includes(currentUser?.uid);

    let C = null;
    try {
      C = makeCard(fakeG, w, wp.bot ? 'Bot won' : 'Online winner', `${r.seats.length} players · ${r.code}`);
    } catch {}

    const streakNoteHTML = lastStreakRes?.saved
      ? '<div id="olStreakNote" class="rb-streak-note saved">Streak kept alive! Saved to your Last Bench stats.</div>'
      : '<div id="olStreakNote" class="rb-streak-note">Saving streak…</div>';
    const extraBtns = r.cupCode
      ? `<button class="btn primary" id="olCupBack">Back to bracket</button><button class="btn ghost" id="olLeave">Leave</button>`
      : `${role === 'player' ? `<button class="btn" id="olRematch" style="justify-content:center;">${iVoted ? `Waiting (${votedCount}/${activeHumans})` : `Rematch (${votedCount}/${activeHumans})`}</button>` : ''}<button class="btn ghost" id="olLeave">Leave room</button>`;

    showPage(`<div class="lbl">Match Over · ${esc(r.code)}</div>
      ${C ? `<img class="card-img" alt="Result card: ${esc(wp.name)} wins" src="${C.toDataURL('image/png')}">` : `<div class="big" style="color:${PEN_COLORS[wp.color % 4].cap}">${esc(wp.name)} wins!</div>`}
      ${streakNoteHTML}
      ${C ? '<button class="btn primary" id="olShareCard">Share result card</button>' : ''}
      ${extraBtns}`);

    const shareBtn = document.getElementById('olShareCard');
    if (shareBtn && C) shareBtn.onclick = () => shareCard(C, `${wp.name} beat the pen in RAGE Pen! Play with friends: www.ragebeat.space/pen`);
    const remBtn = document.getElementById('olRematch');
    if (remBtn) remBtn.onclick = () => net.voteRematch(currentUser, r.code);
    const cupBack = document.getElementById('olCupBack');
    if (cupBack) cupBack.onclick = () => { const cc = r.cupCode; resetSimState(); enterCup(cc); };
    document.getElementById('olLeave').onclick = leaveToMenu;

    if (isNewResult && role === 'player' && currentUser) {
      const humanWon = r.seats[w]?.uid === currentUser.uid;
      recordSideGameResult(currentUser, {
        gameId: 'pen',
        won: humanWon,
        once: `pen_${r.code}_${r.matchNumber}`,
      }).then((res) => {
        lastStreakRes = res;
        const noteEl = document.getElementById('olStreakNote');
        if (noteEl && res?.saved) {
          noteEl.className = 'rb-streak-note saved';
          noteEl.textContent = 'Streak kept alive! Saved to your Last Bench stats.';
        }
      }).catch(() => {});
    }
  }

  // ---------------- Online Tournaments ----------------
  async function enterCup(code) {
    cleanCupWatcher();
    cupCode = String(code).trim().toUpperCase();
    showPage(`<h2>Joining Cup ${esc(cupCode)}…</h2><p class="hand">Loading bracket…</p>`);
    try {
      await net.joinPenCup(currentUser, cupCode);
      unsubCup = net.watchPenCup(cupCode, onCupSnapshot, (e) => toast(e?.message || 'Cup error'));
    } catch (e) {
      showPage(`<h2>Tournament Error</h2><p class="hand">${esc(e?.message || 'Could not join cup')}</p>
        <button class="btn primary" id="cupHome">Back to menu</button>`);
      document.getElementById('cupHome').onclick = () => { cupCode = null; onExitToMenu(); };
    }
  }

  function onCupSnapshot(t) {
    if (!t) { cupCode = null; return onExitToMenu(); }
    cupData = t;
    if (roomCode) return; // stay in active match screen if inside a cup room
    hud(false);

    if (t.status === 'lobby') {
      const shareUrl = `https://www.ragebeat.space/pen?cup=${t.code}`;
      const msg = `Join my RAGE Pen online tournament! ${shareUrl}`;
      const isHost = t.host === currentUser?.uid;
      const seatsHTML = Array.from({ length: t.size }, (_, idx) => {
        const p = t.players[idx];
        return `<div class="ol-seat${p ? '' : ' empty'}"><b>${p ? esc(p.name) : `Empty slot ${idx + 1} (Bot if started)`}</b></div>`;
      }).join('');
      showPage(`<h2>Online Cup · ${esc(t.code)}</h2>
        <p class="hand">${t.players.length}/${t.size} joined · Knockout 1v1</p>
        <div class="ol-share-row">
          <button class="btn primary" id="cupShare" style="margin:0;">Share cup link</button>
          <a class="btn ol-wa-btn" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener noreferrer" style="margin:0;justify-content:center;">WhatsApp</a>
        </div>
        <div class="ol-seats">${seatsHTML}</div>
        ${isHost ? '<button class="btn primary" id="cupStart">Start tournament</button>' : '<p class="hand" style="text-align:center;">Waiting for host to start…</p>'}
        <button class="btn ghost" id="cupExit">Leave cup</button>`);

      document.getElementById('cupShare').onclick = async () => {
        if (navigator.share) { try { await navigator.share({ title: 'RAGE Pen Cup', text: msg, url: shareUrl }); return; } catch {} }
        try { await navigator.clipboard.writeText(shareUrl); toast('Cup link copied!'); } catch {}
      };
      const stBtn = document.getElementById('cupStart');
      if (stBtn) stBtn.onclick = () => net.startPenCup(currentUser, t.code);
      document.getElementById('cupExit').onclick = () => { cleanCupWatcher(); cupCode = null; history.replaceState(null, '', '/pen'); onExitToMenu(); };
      return;
    }

    // Playing or Done cup -> render interactive bracket
    const total = Math.log2(t.size);
    const rounds = Array.from({ length: total }, (_, r) => {
      const ms = (t.matches || []).filter((m) => m.round === r);
      const rName = r === total - 1 ? 'Final' : r === total - 2 ? 'Semi-finals' : 'Quarter-finals';
      return `<div class="round"><h4>${rName}</h4>${ms.map((m) => {
        const line = (p) => p ? `<div class="${m.winner ? (m.winner.uid === p.uid ? 'w' : 'l') : ''}"><span>${esc(p.name)}</span>${p.bot ? '<small>bot</small>' : ''}</div>` : '<div style="opacity:.4">TBD</div>';
        const canTap = m.room && !m.winner;
        return `<div class="match${canTap ? ' next' : ''}" ${canTap ? `data-cuproom="${esc(m.room)}" style="cursor:pointer;"` : ''}>${line(m.a)}${line(m.b)}${canTap ? '<small style="color:#2563eb;">Tap to open</small>' : ''}</div>`;
      }).join('')}</div>`;
    }).join('');

    const myReadyMatch = (t.matches || []).find((m) => !m.winner && m.room && (m.a?.uid === currentUser?.uid || m.b?.uid === currentUser?.uid));
    const champ = t.champion;

    showPage(`<h2>${champ ? 'Cup Champion!' : 'Cup Bracket'}</h2>
      ${champ ? `<div class="big" style="color:var(--red)">${esc(champ.name)}</div><p class="hand">King of the last bench!</p>` : ''}
      ${myReadyMatch ? `<button class="btn primary" id="cupPlayNow">Your match is ready · Play now</button>` : ''}
      <div class="bracket">${rounds}</div>
      <button class="btn ghost" id="cupExit">Back to menu</button>`);

    if (myReadyMatch) {
      document.getElementById('cupPlayNow').onclick = () => enterRoom(myReadyMatch.room);
    }
    document.querySelectorAll('[data-cuproom]').forEach((el) => {
      el.onclick = () => enterRoom(el.dataset.cuproom);
    });
    document.getElementById('cupExit').onclick = () => { cleanCupWatcher(); cupCode = null; history.replaceState(null, '', '/pen'); onExitToMenu(); };
  }

  // ---------------- Canvas Frame & Input Hooks ----------------
  function stepAndDraw(dt, ctx, cam) {
    if (!roomData || !activeLayout) return false;

    // 1. Fixed 60Hz Matter step when shot is playing out
    if (simState === 'moving' && activeEngine) {
      simAcc = (simAcc || 0) + Math.min(dt, 100);
      let n = 0;
      while (simAcc >= 1000 / 60 && n < 6) {
        Engine.update(activeEngine, 1000 / 60);
        simAcc -= 1000 / 60;
        n++;
        for (const p of activePens) {
          if (!p.alive) continue;
          const hz = checkPenHazard(p, activeMapSpec);
          if (hz.out) {
            p.alive = false;
            Composite.remove(activeEngine.world, p);
            fallingPens.push({ owner: p.owner, t0: performance.now(), x: p.position.x, y: p.position.y, a: p.angle, vx: p.velocity.x, vy: p.velocity.y, va: p.angularVelocity });
            sfx.fall();
            if (hz.shout) {
              currentShotShouts.push(hz.shout);
              toast(hz.shout);
            }
          }
        }
      }

      const nowMs = performance.now();
      const calm = activePens.every((p) => !p.alive || (p.speed < 0.08 && Math.abs(p.angularVelocity) < 0.003));
      simCalmFrames = calm ? simCalmFrames + 1 : 0;
      if ((simCalmFrames > 8 && nowMs - simMoveStart > 300 && !fallingPens.length) || nowMs - simMoveStart > 9000) {
        simState = 'idle';
        // Shooter (or host for bots) writes final truth positions to Firestore
        const shooter = roomData.seats?.[roomData.turn];
        const iAmRef = (shooter?.bot && roomData.host === currentUser?.uid) || (!shooter?.bot && shooter?.uid === currentUser?.uid);
        if (iAmRef) {
          commitSimulatedResult(roomData.version, false);
        }
      }
    }

    // 2. Gentle 0.3s cubic ease interpolation to shooter's truth positions
    if (snapAnim) {
      const k = Math.min(1, (performance.now() - snapAnim.start) / snapAnim.dur);
      const e = 1 - Math.pow(1 - k, 3);
      for (let i = 0; i < activePens.length; i++) {
        const b = activePens[i], f = snapAnim.from[i], t = snapAnim.to[i];
        if (!b || !f || !t) continue;
        Body.setPosition(b, { x: f.x + (t.x - f.x) * e, y: f.y + (t.y - f.y) * e });
        const da = ((t.a - f.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        Body.setAngle(b, f.a + da * e);
      }
      if (k >= 1) snapAnim = null;
    }

    // 3. Draw desk
    ctx.drawImage(simDesk.canvas, -20, -20, simDesk.w, simDesk.h);

    const nowMs = performance.now();
    fallingPens = fallingPens.filter((f) => nowMs - f.t0 < 650);
    for (const f of fallingPens) {
      const k = (nowMs - f.t0) / 650;
      drawPen(f.x + f.vx * k * 18, f.y + f.vy * k * 18, f.a + f.va * k * 20, roomData.seats[f.owner].color, 1 - k * 0.65, 1 - k);
    }

    // 4. Draw free placement zone + only my pen during placing
    if (roomData.status === 'placing' && role === 'player' && mySeat >= 0) {
      const zone = seatZonePoly(mySeat, roomData.seats.length);
      ctx.save();
      ctx.beginPath();
      zone.forEach(([zx, zy], idx) => (idx ? ctx.lineTo(zx, zy) : ctx.moveTo(zx, zy)));
      ctx.closePath();
      ctx.fillStyle = PEN_COLORS[roomData.seats[mySeat].color % 4].cap + '22';
      ctx.fill();
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = PEN_COLORS[roomData.seats[mySeat].color % 4].cap;
      ctx.stroke();
      ctx.restore();

      if (myPlacement) {
        drawPen(myPlacement.x, myPlacement.y, myPlacement.a, roomData.seats[mySeat].color, 1, 1, !myPlaceReady);
      }
      return true;
    }

    // 5. Draw live pens + twirl trails
    activePens.forEach((p) => {
      if (!p.alive) return;
      const col = roomData.seats[p.owner]?.color ?? p.owner;
      const av = p.angularVelocity;
      if (Math.abs(av) > 0.04) {
        for (let k = 3; k >= 1; k--) {
          drawPen(p.position.x - p.velocity.x * k * 0.8, p.position.y - p.velocity.y * k * 0.8, p.angle - av * k * 1.6, col, 1, 0.12 + 0.05 * (3 - k));
        }
      }
      const isTurn = roomData.status === 'playing' && simState === 'aim' && p.owner === roomData.turn && !roomData.flick;
      drawPen(p.position.x, p.position.y, p.angle, col, 1, 1, isTurn);
    });

    // 6. Draw local OR remote live aim preview
    const aim = localDrag || (roomData.aim && roomData.turn !== mySeat ? roomData.aim : null);
    if (aim && aim.power > 0.02) {
      const len = 40 + aim.power * 190;
      ctx.save();
      ctx.lineCap = 'round';
      if (localDrag) {
        ctx.strokeStyle = '#ffffffaa';
        ctx.lineWidth = 3 / cam.s;
        ctx.setLineDash([6 / cam.s, 6 / cam.s]);
        ctx.beginPath(); ctx.moveTo(localDrag.gx, localDrag.gy); ctx.lineTo(localDrag.wx, localDrag.wy); ctx.stroke();
      }
      const col = aim.power < 0.45 ? '#3fd17a' : aim.power < 0.8 ? '#ffd23f' : '#ff3b2f';
      ctx.setLineDash([]);
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 6;
      const ex = aim.gx + aim.dx * len, ey = aim.gy + aim.dy * len;
      ctx.beginPath(); ctx.moveTo(aim.gx, aim.gy); ctx.lineTo(ex, ey); ctx.stroke();
      const an = Math.atan2(aim.dy, aim.dx);
      ctx.beginPath();
      ctx.moveTo(ex + Math.cos(an) * 14, ey + Math.sin(an) * 14);
      ctx.lineTo(ex + Math.cos(an + 2.5) * 14, ey + Math.sin(an + 2.5) * 14);
      ctx.lineTo(ex + Math.cos(an - 2.5) * 14, ey + Math.sin(an - 2.5) * 14);
      ctx.fill();
      ctx.beginPath(); ctx.arc(aim.gx, aim.gy, 6, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.restore();
    }
    return true;
  }

  function handlePointerDown(wx, wy, pointerId, cv) {
    if (!roomData) return false;
    if (roomData.status === 'placing' && role === 'player' && !myPlaceReady && myPlacement) {
      if (Math.hypot(wx - myPlacement.x, wy - myPlacement.y) < PEN_L * 0.7) {
        cv.setPointerCapture(pointerId);
        placeDrag = { ox: wx - myPlacement.x, oy: wy - myPlacement.y };
      }
      return true;
    }

    if (roomData.status !== 'playing' || simState !== 'aim' || roomData.flick) return true;
    if (role !== 'player' || roomData.turn !== mySeat) {
      toast('Wait for your turn!');
      return true;
    }

    const pen = activePens[mySeat];
    if (!pen || !pen.alive) return true;
    const c = Math.cos(pen.angle), s = Math.sin(pen.angle);
    const rx = wx - pen.position.x, ry = wy - pen.position.y;
    const along = rx * c + ry * s, across = -rx * s + ry * c;
    const t = Math.max(-PEN_L / 2, Math.min(PEN_L / 2, along));
    const ok = Math.abs(along) < PEN_L / 2 + 26 && Math.abs(across) < PEN_W / 2 + 30;
    if (!ok) {
      setMsg(`Grab your ${PEN_COLORS[roomData.seats[mySeat].color % 4].name.toLowerCase()} pen first`);
      return true;
    }
    cv.setPointerCapture(pointerId);
    localDrag = { gx: pen.position.x + c * t, gy: pen.position.y + s * t, wx, wy, dx: 0, dy: 0, power: 0 };
    return true;
  }

  function handlePointerMove(wx, wy, cam) {
    if (placeDrag && myPlacement && roomData?.status === 'placing') {
      const nx = wx - placeDrag.ox, ny = wy - placeDrag.oy;
      if (isPlacementValid(nx, ny, myPlacement.a, mySeat, roomData.seats.length, roomData.activeMap || 'classic')) {
        myPlacement.x = nx;
        myPlacement.y = ny;
      }
      return true;
    }
    if (!localDrag) return !!roomData;
    const px = localDrag.gx - wx, py = localDrag.gy - wy, d = Math.hypot(px, py);
    localDrag.wx = wx;
    localDrag.wy = wy;
    localDrag.power = Math.min(1, (d * cam.s) / MAXDRAG);
    if (d > 0) { localDrag.dx = px / d; localDrag.dy = py / d; }
    const pBar = document.getElementById('power');
    if (pBar) { pBar.style.visibility = 'visible'; pBar.firstElementChild.style.width = localDrag.power * 100 + '%'; }
    net.publishAim(roomData.code, { seat: mySeat, gx: localDrag.gx, gy: localDrag.gy, dx: localDrag.dx, dy: localDrag.dy, power: localDrag.power });
    return true;
  }

  function handlePointerUp() {
    if (placeDrag) {
      placeDrag = null;
      if (roomData && myPlacement) net.submitPlacement(currentUser, roomData.code, { ...myPlacement, ready: false });
      return true;
    }
    if (!localDrag) return !!roomData;
    const d = localDrag;
    localDrag = null;
    const pBar = document.getElementById('power');
    if (pBar) pBar.style.visibility = 'hidden';
    net.publishAim(roomData.code, null);

    if (d.power < 0.06) {
      setMsg('Pull back further for more power');
      return true;
    }

    const r = roomData;
    const pen = activePens[mySeat];
    const spinJitter = (Math.random() - 0.5) * 0.06;
    const expectedVersion = r.version;

    // Start local shot immediately while sending deterministic flick to Firestore
    const key = `${expectedVersion}_${mySeat}_${Date.now()}`;
    appliedFlickKey = key;
    Body.setVelocity(pen, { x: d.dx * d.power * MAXV, y: d.dy * d.power * MAXV });
    Body.setAngularVelocity(pen, calcFlickAngularVelocity(pen.position, d.gx, d.gy, d.dx, d.dy, d.power, spinJitter));
    sfx.flick();
    simState = 'moving';
    simMoveStart = performance.now();
    simCalmFrames = 0;
    setMsg('');

    net.sendFlick(currentUser, r.code, expectedVersion, {
      seat: mySeat,
      gx: d.gx,
      gy: d.gy,
      dx: d.dx,
      dy: d.dy,
      power: d.power,
      spinJitter,
    }).catch((e) => {
      toast(e?.message || 'Shot sync conflict');
    });
    return true;
  }

  // Deep link handler (?room=CODE / ?cup=CODE)
  const params = new URLSearchParams(location.search);
  const urlRoom = params.get('room');
  const urlCup = params.get('cup');
  let deepHandled = false;

  function onUserChange(u) {
    currentUser = u;
    if (u && !deepHandled) {
      if (urlRoom && !roomCode) { deepHandled = true; enterRoom(urlRoom); }
      else if (urlCup && !cupCode) { deepHandled = true; enterCup(urlCup); }
    }
  }

  if (urlRoom || urlCup) {
    setTimeout(() => {
      if (!currentUser && !roomCode && !cupCode) {
        requireAuth(() => {
          deepHandled = true;
          if (urlRoom) enterRoom(urlRoom);
          else if (urlCup) enterCup(urlCup);
        });
      }
    }, 350);
  }

  return {
    isActive: () => !!roomData,
    getPoly: () => activePoly,
    openOnlineMenu,
    leaveToMenu,
    stepAndDraw,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    onUserChange,
  };
}
