// SVG board: rendering + input for moves and walls.
import { MODES, COLORS, legalMoves, wallProblem, goalSquares } from './engine.js';

const P = 44;      // cell pitch
const G = 8;       // groove width
const C = P - G;   // cell size
const PAD = 10;

export function mountBoard(root, opts) {
  let state = opts.state;
  let mine = opts.mySeats || [];         // seats this device controls
  let selected = -1;
  let orient = 'h';
  let ghost = null;                      // {x,y}
  let pendingTouch = null;
  let locked = false;

  root.innerHTML = `
    <div class="board-wrap"><svg class="board" xmlns="http://www.w3.org/2000/svg"></svg></div>
    <div class="wall-tools hidden">
      <button class="btn small orient" data-o="h">━ Horizontal <b class="cnt-h"></b></button>
      <button class="btn small orient" data-o="v">┃ Vertical <b class="cnt-v"></b></button>
      <span class="hint">Tap a groove to preview, tap again to drop. <kbd>R</kbd> rotates.</span>
    </div>
    <div class="board-msg"></div>`;
  const svg = root.querySelector('svg');
  const tools = root.querySelector('.wall-tools');
  const msg = root.querySelector('.board-msg');

  const myTurn = () => state.winner < 0 && mine.includes(state.turn) && !locked;
  const say = (t, bad) => { msg.textContent = t || ''; msg.classList.toggle('bad', !!bad); };

  function toBoard(ev) {
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: p.x - PAD, y: p.y - PAD };
  }

  function nearestCorner(bx, by) {
    const x = Math.min(state.cols - 1, Math.max(1, Math.round((bx + G / 2) / P)));
    const y = Math.min(state.rows - 1, Math.max(1, Math.round((by + G / 2) / P)));
    return { x, y };
  }

  const wallRect = (x, y, o) => (o === 'h'
    ? { x: (x - 1) * P - 1, y: y * P - G, w: 2 * P - G + 2, h: G }
    : { x: x * P - G, y: (y - 1) * P - 1, w: G, h: 2 * P - G + 2 });

  function draw() {
    const W = state.cols * P - G + PAD * 2, H = state.rows * P - G + PAD * 2;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const homes = MODES[state.mode].homes;
    const moves = selected >= 0 && myTurn() && state.phase === 'move' ? legalMoves(state, selected) : [];
    const goalsOfTurn = new Set(goalSquares(state, state.turn).map(([c, r]) => c + ',' + r));
    let s = `<g transform="translate(${PAD},${PAD})">`;
    s += `<rect x="${-PAD / 2}" y="${-PAD / 2}" width="${W - PAD}" height="${H - PAD}" rx="14" class="bg"/>`;
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.cols; c++) {
        let cls = 'sq';
        let fill = '';
        homes.forEach((hs, p) => hs.forEach(([hc, hr]) => { if (hc === c && hr === r) fill = COLORS[p]; }));
        if (goalsOfTurn.has(c + ',' + r) && state.winner < 0) cls += ' goal';
        s += `<rect class="${cls}" x="${c * P}" y="${r * P}" width="${C}" height="${C}" rx="6" ${fill ? `style="stroke:${fill};fill:${fill}22"` : ''}/>`;
      }
    }
    // last move trail
    const la = state.lastAction;
    if (la && la.type === 'move') {
      s += `<rect class="trail" x="${la.from.c * P}" y="${la.from.r * P}" width="${C}" height="${C}" rx="6" style="stroke:${COLORS[la.p]}"/>`;
    }
    for (const m of moves) {
      s += `<circle class="dest${m.goal ? ' win' : ''}" cx="${m.c * P + C / 2}" cy="${m.r * P + C / 2}" r="${m.goal ? 11 : 7}"/>`;
    }
    state.walls.forEach((w, i) => {
      const R = wallRect(w.x, w.y, w.o);
      const fresh = la && la.type === 'wall' && la.x === w.x && la.y === w.y && la.o === w.o;
      s += `<rect class="wall${fresh ? ' fresh' : ''}" x="${R.x}" y="${R.y}" width="${R.w}" height="${R.h}" rx="3" style="fill:${COLORS[w.p]}"/>`;
    });
    state.pawns.forEach((pw, i) => {
      if (pw.c < 0) return;
      const active = state.winner < 0 && pw.p === state.turn && state.phase === 'move';
      const sel = i === selected;
      s += `<g class="pawn${active ? ' active' : ''}${sel ? ' sel' : ''}" data-i="${i}" transform="translate(${pw.c * P + C / 2},${pw.r * P + C / 2})">
        <circle r="14" style="fill:${COLORS[pw.p]}"/><circle r="6" class="eye"/></g>`;
    });
    s += `<g class="ghost-layer"></g></g>`;
    svg.innerHTML = s;
    drawGhost();
    // tools
    const wallPhase = myTurn() && state.phase === 'wall';
    tools.classList.toggle('hidden', !wallPhase);
    if (wallPhase) {
      const left = state.wallsLeft[state.turn];
      if (left[orient] <= 0) orient = orient === 'h' ? 'v' : 'h';
      tools.querySelector('.cnt-h').textContent = left.h;
      tools.querySelector('.cnt-v').textContent = left.v;
      tools.querySelectorAll('.orient').forEach((b) => {
        b.classList.toggle('on', b.dataset.o === orient);
        b.disabled = left[b.dataset.o] <= 0;
      });
    }
    if (!myTurn()) say('');
    else if (state.phase === 'move') say(selected >= 0 ? 'Tap a glowing dot to move (1–2 steps).' : 'Your move: tap one of your pawns.');
    else if (!ghost) say('Now drop a wall in a groove to block a rival.');
  }

  function drawGhost() {
    const layer = svg.querySelector('.ghost-layer');
    if (!layer) return;
    if (!ghost || !myTurn() || state.phase !== 'wall') { layer.innerHTML = ''; return; }
    const why = wallProblem(state, ghost.x, ghost.y, orient);
    const R = wallRect(ghost.x, ghost.y, orient);
    layer.innerHTML = `<rect class="ghost${why ? ' bad' : ''}" x="${R.x}" y="${R.y}" width="${R.w}" height="${R.h}" rx="3" style="${why ? '' : `fill:${COLORS[state.turn]}`}"/>`;
    say(why || (pendingTouch ? 'Tap again to drop it here.' : 'Click to drop the wall.'), !!why);
  }

  function tryWall() {
    if (!ghost) return;
    const why = wallProblem(state, ghost.x, ghost.y, orient);
    if (why) { say(why, true); return; }
    const g = ghost; ghost = null; pendingTouch = null;
    opts.onWall(g.x, g.y, orient);
  }

  svg.addEventListener('pointermove', (ev) => {
    if (!myTurn() || state.phase !== 'wall' || ev.pointerType !== 'mouse') return;
    const b = toBoard(ev);
    const g = nearestCorner(b.x, b.y);
    if (!ghost || g.x !== ghost.x || g.y !== ghost.y) { ghost = g; drawGhost(); }
  });
  svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') { ghost = null; drawGhost(); } });

  svg.addEventListener('click', (ev) => {
    if (!myTurn()) return;
    const b = toBoard(ev);
    if (state.phase === 'wall') {
      const g = nearestCorner(b.x, b.y);
      const isMouse = !(ev.pointerType === 'touch' || ev.pointerType === 'pen' || pendingTouch !== null || matchMedia('(hover: none)').matches);
      if (isMouse) { ghost = g; tryWall(); return; }
      if (pendingTouch && pendingTouch.x === g.x && pendingTouch.y === g.y) { tryWall(); return; }
      pendingTouch = g; ghost = g; drawGhost();
      return;
    }
    const c = Math.floor(b.x / P), r = Math.floor(b.y / P);
    const hit = state.pawns.findIndex((pw) => pw.c === c && pw.r === r && pw.p === state.turn);
    if (selected >= 0) {
      const m = legalMoves(state, selected).find((q) => q.c === c && q.r === r);
      if (m) { const i = selected; selected = -1; opts.onMove(i, { c, r }); return; }
    }
    selected = hit >= 0 && hit !== selected ? hit : -1;
    draw();
  });

  tools.addEventListener('click', (ev) => {
    const b = ev.target.closest('.orient');
    if (!b || b.disabled) return;
    orient = b.dataset.o; draw();
  });
  const onKey = (ev) => {
    if ((ev.key === 'r' || ev.key === 'R') && myTurn() && state.phase === 'wall') {
      const left = state.wallsLeft[state.turn];
      const o = orient === 'h' ? 'v' : 'h';
      if (left[o] > 0) { orient = o; draw(); }
    }
  };
  document.addEventListener('keydown', onKey);

  draw();
  return {
    update(next, seats) {
      if (seats) mine = seats;
      if (next.turn !== state.turn || next.phase !== state.phase) { selected = -1; ghost = null; pendingTouch = null; }
      state = next;
      // auto-select if only one pawn can move
      if (myTurn() && state.phase === 'move' && selected < 0) {
        const movable = state.pawns.map((pw, i) => (pw.p === state.turn && legalMoves(state, i).length ? i : -1)).filter((i) => i >= 0);
        if (movable.length === 1) selected = movable[0];
      }
      draw();
    },
    lock(v) { locked = v; draw(); },
    destroy() { document.removeEventListener('keydown', onKey); root.innerHTML = ''; },
  };
}

// Static mini-board for share cards (draws into a 2D canvas context).
export function drawMiniBoard(ctx, state, x0, y0, size) {
  const pitch = size / Math.max(state.cols, state.rows);
  const g = pitch * 0.18, c = pitch - g;
  const ox = x0 + (size - state.cols * pitch) / 2, oy = y0 + (size - state.rows * pitch) / 2;
  const homes = MODES[state.mode].homes;
  for (let r = 0; r < state.rows; r++) for (let col = 0; col < state.cols; col++) {
    let home = -1;
    homes.forEach((hs, p) => hs.forEach(([hc, hr]) => { if (hc === col && hr === r) home = p; }));
    ctx.fillStyle = home >= 0 ? COLORS[home] + '40' : 'rgba(255,255,255,0.07)';
    roundRect(ctx, ox + col * pitch, oy + r * pitch, c, c, pitch * 0.15); ctx.fill();
  }
  for (const w of state.walls) {
    ctx.fillStyle = COLORS[w.p];
    if (w.o === 'h') roundRect(ctx, ox + (w.x - 1) * pitch, oy + w.y * pitch - g, 2 * pitch - g, g, g / 3);
    else roundRect(ctx, ox + w.x * pitch - g, oy + (w.y - 1) * pitch, g, 2 * pitch - g, g / 3);
    ctx.fill();
  }
  for (const pw of state.pawns) {
    if (pw.c < 0) continue;
    ctx.fillStyle = COLORS[pw.p];
    ctx.beginPath(); ctx.arc(ox + pw.c * pitch + c / 2, oy + pw.r * pitch + c / 2, c * 0.38, 0, Math.PI * 2); ctx.fill();
  }
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
