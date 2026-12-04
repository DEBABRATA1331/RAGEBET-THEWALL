// SVG board: 9x9 Square & 5-Player Pentagon rendering, immediate move dots, drag-and-drop & tap walls, hints.
import { palette, legalMoves, wallProblem, homeSquares } from './engine.js';

const P = 48;    // cell pitch (square boards)
const G = 9;     // groove width (square boards)
const C = P - G; // cell size (39)
const PAD = 12;

// Pentagon geometry constants
const PENT_W = 480;
const PENT_H = 462;
const PENT_CX = 240;
const PENT_CY = 252;
const PENT_R = [50, 85, 120, 155, 190, 226];
const mod15 = (x) => ((x % 15) + 15) % 15;

function pentVertex(s, rad, cx = PENT_CX, cy = PENT_CY) {
  const a = ((54 + (s % 5) * 72) * Math.PI) / 180;
  return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
}

function pentPt(x, b, cx = PENT_CX, cy = PENT_CY, radii = PENT_R) {
  const nx = mod15(x);
  const s = Math.floor(nx / 3);
  const t = (nx % 3) / 3;
  const [x0, y0] = pentVertex(s, radii[b], cx, cy);
  const [x1, y1] = pentVertex((s + 1) % 5, radii[b], cx, cy);
  return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
}

function pentCellPoly(c, r, cx = PENT_CX, cy = PENT_CY, radii = PENT_R) {
  if (r === 0) {
    return [0, 3, 6, 9, 12].map((k) => pentPt(k, 0, cx, cy, radii));
  }
  const c2 = mod15(c + 1);
  return [
    pentPt(c, r - 1, cx, cy, radii),
    pentPt(c2, r - 1, cx, cy, radii),
    pentPt(c2, r, cx, cy, radii),
    pentPt(c, r, cx, cy, radii),
  ];
}

function polyCenter(pts) {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) { sx += x; sy += y; }
  return [sx / pts.length, sy / pts.length];
}

function insetPoly(pts, amt = 0.11) {
  const [mx, my] = polyCenter(pts);
  return pts.map(([x, y]) => [x + (mx - x) * amt, y + (my - y) * amt]);
}

function pentCellCenter(c, r, cx = PENT_CX, cy = PENT_CY, radii = PENT_R) {
  if (r === 0) return [cx, cy];
  return polyCenter(pentCellPoly(c, r, cx, cy, radii));
}

function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const hit = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function polyAttr(pts) {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

export function wallBarsHTML(count, color, label = `${count} left`) {
  const bars = Array.from(
    { length: Math.max(0, count) },
    () => `<i class="wbar" style="background:${color}"></i>`,
  ).join('');
  return `<div class="wall-bars">${bars}<span class="wleft">${label}</span></div>`;
}

export function mountBoard(root, opts) {
  let state = opts.state;
  let mine = opts.mySeats || [];
  let theme = opts.theme || 'dark';
  let tapOrient = null;     // fallback tap mode ('h' | 'v' | null)
  let ghost = null;         // logical { x, y, o }
  let pendingTouch = null;  // logical { x, y }
  let locked = false;
  let drag = null;          // { orient, startX, startY, active, pointerId, pointerType, el }
  let hintAction = null;
  let hintTimer = null;

  root.innerHTML = `
    <div class="board-wrap"><svg class="board" xmlns="http://www.w3.org/2000/svg"></svg></div>
    <div class="my-walls"></div>
    <div class="wall-controls">
      <div class="wall-btns">
        <button type="button" class="wall-btn" data-o="h" aria-label="Horizontal or ring wall" title="Drag or tap to place horizontal/ring wall">
          <svg viewBox="0 0 44 44" width="32" height="32"><rect x="4" y="18" width="36" height="8" rx="4"/></svg>
        </button>
        <button type="button" class="wall-btn" data-o="v" aria-label="Vertical or spoke wall" title="Drag or tap to place vertical/spoke wall">
          <svg viewBox="0 0 44 44" width="32" height="32"><rect x="18" y="4" width="8" height="36" rx="4"/></svg>
        </button>
      </div>
      <div class="wall-hint">Drag a block onto the board</div>
    </div>
    <div class="board-msg"></div>`;

  const svg = root.querySelector('svg.board');
  const myWallsEl = root.querySelector('.my-walls');
  const wallControls = root.querySelector('.wall-controls');
  const wallBtns = [...root.querySelectorAll('.wall-btn')];
  const msgEl = root.querySelector('.board-msg');

  const isPent = () => state.mode === 5;
  const colors = () => palette(theme).colors;
  const myTurn = () => state.winner < 0 && mine.includes(state.turn) && !locked;
  const flip = () => state.mode === 2 && mine.length === 1 && mine[0] === 1;
  const say = (t, bad = false) => {
    msgEl.textContent = t || '';
    msgEl.classList.toggle('bad', !!bad);
  };

  // Logical <-> visual coordinate transforms (180° flip when playing seat 1 in 1v1 online)
  const toVisCell = (c, r) => (flip() ? { c: state.cols - 1 - c, r: state.rows - 1 - r } : { c, r });
  const fromVisCell = (vc, vr) => (flip() ? { c: state.cols - 1 - vc, r: state.rows - 1 - vr } : { c: vc, r: vr });
  const toVisWall = (x, y) => (flip() ? { x: state.cols - x, y: state.rows - y } : { x, y });
  const fromVisWall = (vx, vy) => (flip() ? { x: state.cols - vx, y: state.rows - vy } : { x: vx, y: vy });

  const wallRect = (vx, vy, o) => (o === 'h'
    ? { x: (vx - 1) * P, y: vy * P - G, w: 2 * P - G, h: G }
    : { x: vx * P - G, y: (vy - 1) * P, w: G, h: 2 * P - G });

  function pentWallPts(x, y, o) {
    if (o === 'h') return [pentPt(x - 1, y), pentPt(x, y), pentPt(x + 1, y)];
    return [pentPt(x, y - 1), pentPt(x, y + 1)];
  }

  function clientToBoard(clientX, clientY) {
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const p = pt.matrixTransform(ctm.inverse());
    return isPent() ? { x: p.x, y: p.y } : { x: p.x - PAD, y: p.y - PAD };
  }

  function isInsideBoard(bx, by) {
    if (isPent()) {
      return Math.hypot(bx - PENT_CX, by - PENT_CY) <= PENT_R[5] + 18;
    }
    const bw = state.cols * P - G;
    const bh = state.rows * P - G;
    return bx >= -10 && by >= -10 && bx <= bw + 10 && by <= bh + 10;
  }

  function nearestLogicalCorner(bx, by, o = 'h') {
    if (isPent()) {
      const yMin = o === 'h' ? 0 : 1;
      let best = { x: 0, y: yMin };
      let bestD = Infinity;
      for (let y = yMin; y < state.rows; y++) {
        for (let x = 0; x < 15; x++) {
          const [px, py] = pentPt(x, y);
          const d = Math.hypot(bx - px, by - py);
          if (d < bestD) { bestD = d; best = { x, y }; }
        }
      }
      return best;
    }
    const vx = Math.min(state.cols - 1, Math.max(1, Math.round((bx + G / 2) / P)));
    const vy = Math.min(state.rows - 1, Math.max(1, Math.round((by + G / 2) / P)));
    return fromVisWall(vx, vy);
  }

  function myDisplaySeat() {
    if (mine.length === 1) return mine[0];
    return state.turn;
  }

  function shadeColor(hex, factor) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * factor)));
    const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * factor)));
    const b = Math.min(255, Math.max(0, Math.round((n & 255) * factor)));
    return `rgb(${r},${g},${b})`;
  }

  function defsMarkup(cols) {
    let s = '<defs>';
    for (let i = 0; i < 5; i++) {
      const base = cols[i] || cols[0];
      s += `<radialGradient id="pg${i}" cx="34%" cy="30%" r="68%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.72"/>
        <stop offset="28%" stop-color="${base}"/>
        <stop offset="100%" stop-color="${shadeColor(base, 0.62)}"/>
      </radialGradient>`;
    }
    s += '<filter id="pshadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#000000" flood-opacity="0.35"/></filter>';
    s += '</defs>';
    return s;
  }

  function drawPentagon() {
    const cols = colors();
    svg.setAttribute('viewBox', `0 0 ${PENT_W} ${PENT_H}`);
    const showMoveDots = myTurn() && !tapOrient && !(drag && drag.active);
    const moves = showMoveDots ? legalMoves(state, state.turn) : [];

    // Outer edge owner map
    const homeOwner = new Map();
    for (let p = 0; p < state.n; p++) {
      if (!state.active[p]) continue;
      for (const [c, r] of homeSquares(state, p)) homeOwner.set(`${c},${r}`, p);
    }

    let s = defsMarkup(cols);
    const tray = [0, 1, 2, 3, 4].map((i) => pentVertex(i, PENT_R[5] + 13));
    s += `<polygon class="bg" points="${polyAttr(tray)}" stroke-linejoin="round"/>`;

    // Center Goal Pentagon (0, 0)
    const centerPts = insetPoly(pentCellPoly(0, 0), 0.08);
    s += `<polygon class="sq pent-center" points="${polyAttr(centerPts)}"/>`;
    s += `<g class="pent-crown" transform="translate(${PENT_CX - 11},${PENT_CY - 11}) scale(0.92)" aria-hidden="true">
      <path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z"/>
      <path d="M5 20h14"/>
    </g>`;

    // Concentric pentagon ring cells (r = 1..5, c = 0..14)
    for (let r = 1; r <= state.rows; r++) {
      for (let c = 0; c < 15; c++) {
        const pts = insetPoly(pentCellPoly(c, r), 0.11);
        const owner = homeOwner.get(`${c},${r}`);
        s += `<polygon class="sq" points="${polyAttr(pts)}"/>`;
        if (owner !== undefined) {
          const col = cols[owner];
          s += `<polygon class="home-tint" points="${polyAttr(pts)}" fill="${col}" stroke="${col}"/>`;
        }
      }
    }

    // Last move trail
    const la = state.lastAction;
    if (la && la.type === 'move') {
      const fPts = insetPoly(pentCellPoly(la.from.c, la.from.r), 0.12);
      s += `<polygon class="trail" points="${polyAttr(fPts)}" style="stroke:${cols[la.p]}"/>`;
    }

    // Move dots
    for (const m of moves) {
      const [cx, cy] = pentCellCenter(m.c, m.r);
      s += `<circle class="dest${m.goal ? ' win' : ''}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${m.goal ? 9.5 : 5.5}" style="fill:${m.goal ? cols[state.turn] : ''}"/>`;
    }

    // Placed walls
    state.walls.forEach((w) => {
      const pts = pentWallPts(w.x, w.y, w.o);
      const fresh = la && la.type === 'wall' && la.x === w.x && la.y === w.y && la.o === w.o;
      s += `<polyline class="wall wall-line${fresh ? ' fresh' : ''}" points="${polyAttr(pts)}" style="stroke:${cols[w.p]}"/>`;
    });

    // Glossy pawns
    state.pawns.forEach((pw, i) => {
      if (pw.c < 0 || !state.active[pw.p]) return;
      const [cx, cy] = pentCellCenter(pw.c, pw.r);
      const active = state.winner < 0 && pw.p === state.turn;
      s += `<g class="pawn${active ? ' active' : ''}" data-i="${i}" transform="translate(${cx.toFixed(1)},${cy.toFixed(1)})" filter="url(#pshadow)">
        <circle r="11.5" fill="url(#pg${pw.p})" stroke="${cols[pw.p]}" stroke-width="1.5"/>
        <ellipse cx="-3.2" cy="-4" rx="3.8" ry="2.2" fill="#ffffff" opacity="0.45" transform="rotate(-25 -3.2 -4)"/>
      </g>`;
    });

    s += '<g class="hint-layer"></g><g class="ghost-layer"></g>';
    svg.innerHTML = s;
    drawGhost();
    drawHint();
    renderControls();
  }

  function draw() {
    if (isPent()) return drawPentagon();
    const cols = colors();
    const W = state.cols * P - G + PAD * 2;
    const H = state.rows * P - G + PAD * 2;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

    // Build edge shading map per visual cell
    const edgeMap = new Map();
    for (let p = 0; p < state.n; p++) {
      if (!state.active[p] && state.mode === 4) continue;
      for (const [c, r] of homeSquares(state, p)) {
        const v = toVisCell(c, r);
        const k = v.c + ',' + v.r;
        if (!edgeMap.has(k)) edgeMap.set(k, []);
        edgeMap.get(k).push(p);
      }
    }

    const showMoveDots = myTurn() && !tapOrient && !(drag && drag.active);
    const moves = showMoveDots ? legalMoves(state, state.turn) : [];

    let s = defsMarkup(cols);
    s += `<g transform="translate(${PAD},${PAD})">`;
    s += `<rect x="${-PAD / 2}" y="${-PAD / 2}" width="${W - PAD}" height="${H - PAD}" rx="16" class="bg"/>`;

    // Squares + shaded starting edges
    for (let vr = 0; vr < state.rows; vr++) {
      for (let vc = 0; vc < state.cols; vc++) {
        const x = vc * P;
        const y = vr * P;
        const owners = edgeMap.get(vc + ',' + vr) || [];
        s += `<rect class="sq" x="${x}" y="${y}" width="${C}" height="${C}" rx="7"/>`;
        if (owners.length === 1) {
          const col = cols[owners[0]];
          s += `<rect class="home-tint" x="${x}" y="${y}" width="${C}" height="${C}" rx="7" fill="${col}" stroke="${col}"/>`;
        } else if (owners.length > 1) {
          const c0 = cols[owners[0]];
          const c1 = cols[owners[1]];
          s += `<polygon points="${x},${y} ${x + C},${y} ${x},${y + C}" fill="${c0}" class="home-split"/>`;
          s += `<polygon points="${x + C},${y} ${x + C},${y + C} ${x},${y + C}" fill="${c1}" class="home-split"/>`;
        }
      }
    }

    // Last move trail
    const la = state.lastAction;
    if (la && la.type === 'move') {
      const vf = toVisCell(la.from.c, la.from.r);
      s += `<rect class="trail" x="${vf.c * P}" y="${vf.r * P}" width="${C}" height="${C}" rx="7" style="stroke:${cols[la.p]}"/>`;
    }

    // Legal move dots (always visible immediately on my turn)
    for (const m of moves) {
      const vm = toVisCell(m.c, m.r);
      const cx = vm.c * P + C / 2;
      const cy = vm.r * P + C / 2;
      s += `<circle class="dest${m.goal ? ' win' : ''}" cx="${cx}" cy="${cy}" r="${m.goal ? 9 : 6.5}" style="fill:${m.goal ? cols[state.turn] : ''}"/>`;
    }

    // Placed walls
    state.walls.forEach((w) => {
      const vw = toVisWall(w.x, w.y);
      const R = wallRect(vw.x, vw.y, w.o);
      const fresh = la && la.type === 'wall' && la.x === w.x && la.y === w.y && la.o === w.o;
      s += `<rect class="wall${fresh ? ' fresh' : ''}" x="${R.x}" y="${R.y}" width="${R.w}" height="${R.h}" rx="4.5" style="fill:${cols[w.p]}"/>`;
    });

    // Glossy pawns
    state.pawns.forEach((pw, i) => {
      if (pw.c < 0 || !state.active[pw.p]) return;
      const vp = toVisCell(pw.c, pw.r);
      const active = state.winner < 0 && pw.p === state.turn;
      const cx = vp.c * P + C / 2;
      const cy = vp.r * P + C / 2;
      s += `<g class="pawn${active ? ' active' : ''}" data-i="${i}" transform="translate(${cx},${cy})" filter="url(#pshadow)">
        <circle r="14.5" fill="url(#pg${pw.p})" stroke="${cols[pw.p]}" stroke-width="1.5"/>
        <ellipse cx="-4" cy="-5" rx="4.8" ry="2.8" fill="#ffffff" opacity="0.45" transform="rotate(-25 -4 -5)"/>
      </g>`;
    });

    s += '<g class="hint-layer"></g><g class="ghost-layer"></g></g>';
    svg.innerHTML = s;

    drawGhost();
    drawHint();
    renderControls();
  }

  function drawGhost() {
    const layer = svg.querySelector('.ghost-layer');
    if (!layer) return;
    if (!ghost || !myTurn()) {
      layer.innerHTML = '';
      return;
    }
    const why = wallProblem(state, ghost.x, ghost.y, ghost.o);
    const col = colors()[state.turn];
    if (isPent()) {
      const pts = pentWallPts(ghost.x, ghost.y, ghost.o);
      layer.innerHTML = `<polyline class="ghost-line${why ? ' bad' : ''}" points="${polyAttr(pts)}" style="${why ? '' : `stroke:${col}`}"/>`;
    } else {
      const vw = toVisWall(ghost.x, ghost.y);
      const R = wallRect(vw.x, vw.y, ghost.o);
      layer.innerHTML = `<rect class="ghost${why ? ' bad' : ''}" x="${R.x}" y="${R.y}" width="${R.w}" height="${R.h}" rx="4.5" style="${why ? '' : `fill:${col}`}"/>`;
    }
    if (drag?.active) {
      say(why || 'Release to place wall', !!why);
    } else if (tapOrient) {
      say(why || (pendingTouch ? 'Tap again to place wall' : 'Tap to preview wall'), !!why);
    }
  }

  function drawHint() {
    const layer = svg.querySelector('.hint-layer');
    if (!layer) return;
    if (!hintAction || !myTurn()) {
      layer.innerHTML = '';
      return;
    }
    if (isPent()) {
      if (hintAction.type === 'move') {
        const [cx, cy] = pentCellCenter(hintAction.to.c, hintAction.to.r);
        layer.innerHTML = `<circle class="hint-ring" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="12"/>`;
      } else if (hintAction.type === 'wall') {
        const pts = pentWallPts(hintAction.x, hintAction.y, hintAction.o);
        layer.innerHTML = `<polyline class="hint-wall-line" points="${polyAttr(pts)}"/>`;
      }
      return;
    }
    if (hintAction.type === 'move') {
      const vm = toVisCell(hintAction.to.c, hintAction.to.r);
      const cx = vm.c * P + C / 2;
      const cy = vm.r * P + C / 2;
      layer.innerHTML = `<circle class="hint-ring" cx="${cx}" cy="${cy}" r="14"/>`;
    } else if (hintAction.type === 'wall') {
      const vw = toVisWall(hintAction.x, hintAction.y);
      const R = wallRect(vw.x, vw.y, hintAction.o);
      layer.innerHTML = `<rect class="hint-wall" x="${R.x}" y="${R.y}" width="${R.w}" height="${R.h}" rx="4.5"/>`;
    }
  }

  function renderControls() {
    const seat = myDisplaySeat();
    const cols = colors();
    const col = cols[seat] || cols[0];
    const left = state.wallsLeft[seat] ?? 0;

    myWallsEl.innerHTML = wallBarsHTML(left, col);

    const canWall = myTurn() && (state.wallsLeft[state.turn] || 0) > 0;
    wallControls.classList.toggle('disabled', !canWall);
    wallBtns.forEach((b) => {
      b.disabled = !canWall;
      b.style.setProperty('--wc', cols[state.turn] || col);
      b.classList.toggle('on', canWall && tapOrient === b.dataset.o);
    });

    if (!myTurn()) {
      say('');
    } else if (!ghost && !tapOrient && !(drag && drag.active)) {
      say('');
    } else if (tapOrient && !ghost) {
      say('Tap on the board to preview wall');
    }
  }

  function placeWallAt(x, y, o) {
    const why = wallProblem(state, x, y, o);
    if (why) {
      say(why, true);
      return false;
    }
    tapOrient = null;
    ghost = null;
    pendingTouch = null;
    clearHint();
    opts.onWall(x, y, o);
    return true;
  }

  function clearHint() {
    clearTimeout(hintTimer);
    hintAction = null;
  }

  // Board click: either move (tap any legal dot/cell) OR tap-fallback wall placement
  svg.addEventListener('click', (ev) => {
    if (!myTurn() || drag?.active) return;
    const b = clientToBoard(ev.clientX, ev.clientY);
    if (!b) return;

    if (tapOrient) {
      const g = nearestLogicalCorner(b.x, b.y, tapOrient);
      if (pendingTouch && pendingTouch.x === g.x && pendingTouch.y === g.y) {
        placeWallAt(g.x, g.y, tapOrient);
      } else {
        pendingTouch = g;
        ghost = { x: g.x, y: g.y, o: tapOrient };
        drawGhost();
      }
      return;
    }

    if (isPent()) {
      const moves = legalMoves(state, state.turn);
      let picked = moves.find((m) => pointInPoly(b.x, b.y, pentCellPoly(m.c, m.r)));
      if (!picked) {
        let bestD = Infinity;
        for (const m of moves) {
          const [cx, cy] = pentCellCenter(m.c, m.r);
          const d = Math.hypot(b.x - cx, b.y - cy);
          const limit = m.r === 0 ? 48 : 28;
          if (d <= limit && d < bestD) { bestD = d; picked = m; }
        }
      }
      if (picked) {
        clearHint();
        opts.onMove(state.turn, { c: picked.c, r: picked.r });
      }
      return;
    }

    const vc = Math.floor(b.x / P);
    const vr = Math.floor(b.y / P);
    const { c, r } = fromVisCell(vc, vr);
    const m = legalMoves(state, state.turn).find((q) => q.c === c && q.r === r);
    if (m) {
      clearHint();
      opts.onMove(state.turn, { c, r });
    }
  });

  // Hover preview in tap-fallback mode on desktop mouse
  svg.addEventListener('pointermove', (ev) => {
    if (!myTurn() || !tapOrient || drag?.active || ev.pointerType !== 'mouse') return;
    const b = clientToBoard(ev.clientX, ev.clientY);
    if (!b) return;
    const g = nearestLogicalCorner(b.x, b.y, tapOrient);
    if (!ghost || g.x !== ghost.x || g.y !== ghost.y || ghost.o !== tapOrient) {
      ghost = { x: g.x, y: g.y, o: tapOrient };
      drawGhost();
    }
  });

  svg.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType === 'mouse' && tapOrient && !pendingTouch && !drag?.active) {
      ghost = null;
      drawGhost();
    }
  });

  // Drag-and-drop from the 2 wall buttons (plus tap fallback)
  function createDragProxy(o, col) {
    const el = document.createElement('div');
    el.className = 'drag-proxy ' + o;
    el.style.background = col;
    document.body.appendChild(el);
    return el;
  }

  function updateDrag(clientX, clientY) {
    if (!drag) return;
    const yOffset = drag.pointerType === 'touch' ? -36 : 0;
    const tx = clientX;
    const ty = clientY + yOffset;
    const b = clientToBoard(tx, ty);
    if (b && isInsideBoard(b.x, b.y)) {
      if (drag.el) drag.el.style.opacity = '0';
      const g = nearestLogicalCorner(b.x, b.y, drag.orient);
      if (!ghost || ghost.x !== g.x || ghost.y !== g.y || ghost.o !== drag.orient) {
        ghost = { x: g.x, y: g.y, o: drag.orient };
        drawGhost();
      }
    } else {
      if (drag.el) {
        drag.el.style.opacity = '0.75';
        drag.el.style.left = tx + 'px';
        drag.el.style.top = ty + 'px';
      }
      if (ghost) {
        ghost = null;
        drawGhost();
        say('Drop onto a board groove');
      }
    }
  }

  function cleanupDrag() {
    if (!drag) return;
    if (drag.el) drag.el.remove();
    drag = null;
    window.removeEventListener('pointermove', onWindowMove);
    window.removeEventListener('pointerup', onWindowUp);
    window.removeEventListener('pointercancel', onWindowCancel);
  }

  function onWindowMove(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const dist = Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY);
    if (!drag.active && dist > 8) {
      drag.active = true;
      tapOrient = null;
      pendingTouch = null;
      drag.el = createDragProxy(drag.orient, colors()[state.turn]);
      draw();
    }
    if (drag.active) {
      ev.preventDefault();
      updateDrag(ev.clientX, ev.clientY);
    }
  }

  function onWindowUp(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const wasActive = drag.active;
    const o = drag.orient;
    const snapped = ghost ? { ...ghost } : null;
    cleanupDrag();

    if (wasActive) {
      if (snapped && myTurn()) {
        const ok = placeWallAt(snapped.x, snapped.y, o);
        if (!ok) {
          ghost = null;
          draw();
        }
      } else {
        ghost = null;
        draw();
      }
      return;
    }

    // Short tap -> toggle tap-to-place mode
    if (!myTurn() || (state.wallsLeft[state.turn] || 0) <= 0) return;
    tapOrient = tapOrient === o ? null : o;
    ghost = null;
    pendingTouch = null;
    draw();
  }

  function onWindowCancel(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    cleanupDrag();
    ghost = null;
    draw();
  }

  wallBtns.forEach((btn) => {
    btn.addEventListener('pointerdown', (ev) => {
      if (!myTurn() || (state.wallsLeft[state.turn] || 0) <= 0 || btn.disabled) return;
      ev.preventDefault();
      drag = {
        orient: btn.dataset.o,
        startX: ev.clientX,
        startY: ev.clientY,
        active: false,
        pointerId: ev.pointerId,
        pointerType: ev.pointerType,
        el: null,
      };
      window.addEventListener('pointermove', onWindowMove, { passive: false });
      window.addEventListener('pointerup', onWindowUp);
      window.addEventListener('pointercancel', onWindowCancel);
    });
  });

  const onKey = (ev) => {
    if (!myTurn()) return;
    if ((ev.key === 'r' || ev.key === 'R') && (state.wallsLeft[state.turn] || 0) > 0) {
      tapOrient = tapOrient === 'h' ? 'v' : 'h';
      if (ghost) ghost = { ...ghost, o: tapOrient };
      draw();
    } else if (ev.key === 'Escape' && tapOrient) {
      tapOrient = null;
      ghost = null;
      pendingTouch = null;
      draw();
    }
  };
  document.addEventListener('keydown', onKey);

  draw();

  return {
    update(next, seats) {
      if (seats) mine = seats;
      if (next.turn !== state.turn || next.version !== state.version) {
        tapOrient = null;
        ghost = null;
        pendingTouch = null;
        clearHint();
      }
      state = next;
      draw();
    },
    setTheme(nextTheme) {
      theme = nextTheme || 'dark';
      draw();
    },
    flashHint(action) {
      clearHint();
      hintAction = action;
      drawHint();
      hintTimer = setTimeout(() => {
        hintAction = null;
        drawHint();
      }, 2800);
    },
    lock(v) {
      locked = v;
      draw();
    },
    destroy() {
      cleanupDrag();
      clearHint();
      document.removeEventListener('keydown', onKey);
      root.innerHTML = '';
    },
  };
}

// Static mini-board for share cards (draws into a 2D canvas context).
export function drawMiniBoard(ctx, state, x0, y0, size, theme = 'dark') {
  const cols = palette(theme).colors;

  if (state.mode === 5) {
    const cx = x0 + size / 2;
    const cy = y0 + size * 0.54;
    const scale = size / 470;
    const radii = PENT_R.map((r) => r * scale);

    const drawPoly = (pts) => {
      ctx.beginPath();
      pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
    };

    const homeOwner = new Map();
    for (let p = 0; p < state.n; p++) {
      if (!state.active[p]) continue;
      for (const [c, r] of homeSquares(state, p)) homeOwner.set(`${c},${r}`, p);
    }

    // Center gold goal pentagon
    drawPoly(insetPoly(pentCellPoly(0, 0, cx, cy, radii), 0.08));
    ctx.fillStyle = 'rgba(255, 194, 26, 0.25)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 194, 26, 0.7)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    for (let r = 1; r <= state.rows; r++) {
      for (let c = 0; c < 15; c++) {
        const pts = insetPoly(pentCellPoly(c, r, cx, cy, radii), 0.11);
        const owner = homeOwner.get(`${c},${r}`);
        drawPoly(pts);
        ctx.fillStyle = owner !== undefined ? cols[owner] + '44' : 'rgba(255,255,255,0.08)';
        ctx.fill();
        if (owner !== undefined) {
          ctx.strokeStyle = cols[owner] + '88';
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      }
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3.5, 8 * scale);
    for (const w of state.walls) {
      const pts = w.o === 'h'
        ? [pentPt(w.x - 1, w.y, cx, cy, radii), pentPt(w.x, w.y, cx, cy, radii), pentPt(w.x + 1, w.y, cx, cy, radii)]
        : [pentPt(w.x, w.y - 1, cx, cy, radii), pentPt(w.x, w.y + 1, cx, cy, radii)];
      ctx.beginPath();
      pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.strokeStyle = cols[w.p];
      ctx.stroke();
    }

    for (const pw of state.pawns) {
      if (pw.c < 0 || !state.active[pw.p]) continue;
      const [px, py] = pentCellCenter(pw.c, pw.r, cx, cy, radii);
      const rad = 11 * scale;
      ctx.fillStyle = cols[pw.p];
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(px - rad * 0.28, py - rad * 0.28, rad * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  const pitch = size / Math.max(state.cols, state.rows);
  const g = pitch * 0.18;
  const c = pitch - g;
  const ox = x0 + (size - state.cols * pitch) / 2;
  const oy = y0 + (size - state.rows * pitch) / 2;

  const edgeMap = new Map();
  for (let p = 0; p < state.n; p++) {
    if (!state.active[p] && state.mode === 4) continue;
    for (const [hc, hr] of homeSquares(state, p)) {
      const k = hc + ',' + hr;
      if (!edgeMap.has(k)) edgeMap.set(k, []);
      edgeMap.get(k).push(p);
    }
  }

  for (let r = 0; r < state.rows; r++) {
    for (let col = 0; col < state.cols; col++) {
      const sx = ox + col * pitch;
      const sy = oy + r * pitch;
      const owners = edgeMap.get(col + ',' + r) || [];
      ctx.fillStyle = owners.length ? cols[owners[0]] + '44' : 'rgba(255,255,255,0.08)';
      roundRect(ctx, sx, sy, c, c, pitch * 0.18);
      ctx.fill();
      if (owners.length) {
        ctx.strokeStyle = cols[owners[0]] + '88';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
  }

  for (const w of state.walls) {
    ctx.fillStyle = cols[w.p];
    if (w.o === 'h') roundRect(ctx, ox + (w.x - 1) * pitch, oy + w.y * pitch - g, 2 * pitch - g, g, g / 2.4);
    else roundRect(ctx, ox + w.x * pitch - g, oy + (w.y - 1) * pitch, g, 2 * pitch - g, g / 2.4);
    ctx.fill();
  }

  for (const pw of state.pawns) {
    if (pw.c < 0 || !state.active[pw.p]) continue;
    const px = ox + pw.c * pitch + c / 2;
    const py = oy + pw.r * pitch + c / 2;
    ctx.fillStyle = cols[pw.p];
    ctx.beginPath();
    ctx.arc(px, py, c * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.arc(px - c * 0.1, py - c * 0.1, c * 0.11, 0, Math.PI * 2);
    ctx.fill();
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
