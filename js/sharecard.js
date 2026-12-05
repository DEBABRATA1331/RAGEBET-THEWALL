// Winner share card & Season Recap card (1080x1350 PNG) drawn on canvas, shared via Web Share API or downloaded.
import { palette, wallsPlacedBy } from './engine.js';
import { drawMiniBoard, roundRect } from './board.js';
import { GAME } from './config.js';

function drawCrown(ctx, cx, cy, col) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = col;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-64, 34);
  ctx.lineTo(-76, -34);
  ctx.lineTo(-30, 0);
  ctx.lineTo(0, -54);
  ctx.lineTo(30, 0);
  ctx.lineTo(76, -34);
  ctx.lineTo(64, 34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  roundRect(ctx, -64, 44, 128, 16, 8);
  ctx.fill();
  ctx.stroke();

  for (const [jx, jy] of [[-76, -38], [0, -58], [76, -38]]) {
    ctx.beginPath();
    ctx.arc(jx, jy, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#ffc21a';
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawTrophy(ctx, cx, cy, col) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = col;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.arc(-48, -18, 22, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(48, -18, 22, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-46, -48);
  ctx.lineTo(46, -48);
  ctx.lineTo(38, -2);
  ctx.quadraticCurveTo(32, 24, 0, 28);
  ctx.quadraticCurveTo(-32, 24, -38, -2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillRect(-10, 28, 20, 22);
  ctx.strokeRect(-10, 28, 20, 22);
  roundRect(ctx, -38, 50, 76, 16, 7);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawFlame(ctx, cx, cy, size = 28) {
  ctx.save();
  ctx.translate(cx, cy);
  const s = size / 24;
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.bezierCurveTo(6, -6, 9, -1, 9, 4);
  ctx.arc(0, 4, 9, 0, Math.PI, false);
  ctx.bezierCurveTo(-9, -1, -6, -5, -3, -8);
  ctx.bezierCurveTo(-2, -4, 1, -4, 0, -11);
  ctx.closePath();
  ctx.fillStyle = '#ff6a00';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 6, 4.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffc21a';
  ctx.fill();
  ctx.restore();
}

export function makeShareCard({
  name,
  seat = 0,
  state,
  title = 'WINNER',
  subtitle = '',
  streak = 0,
  theme = 'dark',
  wornTitle = '',
  rating = null,
  ratingDelta = null,
  matchIQ = null,
  iqLabel = '',
}) {
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const cols = palette(theme).colors;
  const col = cols[seat] || cols[0];

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#16070a'); bg.addColorStop(0.55, '#0c0d16'); bg.addColorStop(1, '#05060b');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 310, 40, W / 2, 310, 620);
  glow.addColorStop(0, col + '55'); glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  ctx.save(); ctx.globalAlpha = 0.06; ctx.fillStyle = '#fff';
  for (let i = -H; i < W; i += 90) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 30, 0); ctx.lineTo(i + 30 + H, H); ctx.lineTo(i + H, H); ctx.fill(); }
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff3b3b';
  ctx.font = '900 86px "Bebas Neue", Impact, "Arial Black", sans-serif';
  ctx.fillText(GAME.name, W / 2, 118);
  ctx.fillStyle = '#ffffffcc';
  ctx.font = '700 30px Inter, system-ui, sans-serif';
  ctx.letterSpacing = '9px';
  ctx.fillText(GAME.tagline.toUpperCase(), W / 2, 162);
  ctx.letterSpacing = '0px';

  if (title === 'CHAMPION') drawTrophy(ctx, W / 2, 275, '#ffc21a');
  else drawCrown(ctx, W / 2, 275, col);

  ctx.fillStyle = col;
  ctx.font = '900 132px "Bebas Neue", Impact, "Arial Black", sans-serif';
  ctx.fillText(title, W / 2, 470);

  ctx.fillStyle = '#fff';
  let fs = 60;
  ctx.font = `800 ${fs}px Inter, system-ui, sans-serif`;
  while (ctx.measureText(name).width > W - 160 && fs > 30) { fs -= 4; ctx.font = `800 ${fs}px Inter, system-ui, sans-serif`; }
  ctx.fillText(name, W / 2, 548);

  const metaParts = [];
  if (wornTitle) metaParts.push(wornTitle.toUpperCase());
  if (rating !== null) {
    const deltaStr = typeof ratingDelta === 'number' && ratingDelta !== 0
      ? ` (${ratingDelta >= 0 ? '+' : ''}${ratingDelta})`
      : '';
    metaParts.push(`${rating}${deltaStr}`);
  }
  if (subtitle && !metaParts.length) metaParts.push(subtitle);

  if (metaParts.length) {
    ctx.fillStyle = '#ffc21a';
    ctx.font = '800 32px Inter, system-ui, sans-serif';
    ctx.fillText(metaParts.join('  ·  '), W / 2, 602);
  }
  if (subtitle && metaParts.length && subtitle !== metaParts[0]) {
    ctx.fillStyle = '#ffffff99';
    ctx.font = '600 26px Inter, system-ui, sans-serif';
    ctx.fillText(subtitle, W / 2, 642);
  }

  const bs = 400, bx = (W - bs) / 2, by = 675;
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  roundRect(ctx, bx - 20, by - 20, bs + 40, bs + 40, 28); ctx.fill();
  if (state) drawMiniBoard(ctx, state, bx, by, bs, theme);

  const stats = [
    [matchIQ !== null ? String(matchIQ) : (state ? `${state.mode}P` : '-'), matchIQ !== null ? (iqLabel || 'MATCH IQ').toUpperCase() : 'MODE'],
    [rating !== null ? (ratingDelta >= 0 ? `+${ratingDelta ?? 0}` : String(ratingDelta)) : (state ? String(Math.ceil(state.moveCount / state.n)) : '-'), rating !== null ? 'ELO CHANGE' : 'TURNS'],
    [state ? String(wallsPlacedBy(state, seat)) : '-', 'WALLS'],
    [String(streak), 'STREAK', true],
  ];
  const sw = (W - 140) / stats.length;
  stats.forEach(([v, l, isStreak], i) => {
    const cx = 70 + sw * i + sw / 2;
    ctx.fillStyle = i === 1 && rating !== null ? (ratingDelta >= 0 ? '#2fd67a' : '#ff5a5a') : '#fff';
    ctx.font = '800 50px Inter, system-ui, sans-serif';
    if (isStreak) {
      const tw = ctx.measureText(v).width;
      ctx.fillText(v, cx - 18, 1185);
      drawFlame(ctx, cx + tw / 2 + 8, 1165, 34);
    } else {
      ctx.fillText(v, cx, 1185);
    }
    ctx.fillStyle = '#ffffff80';
    ctx.font = '700 21px Inter, system-ui, sans-serif';
    ctx.fillText(l, cx, 1222);
  });

  ctx.fillStyle = '#ffffff70';
  ctx.font = '600 26px Inter, system-ui, sans-serif';
  const footer = `${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}${GAME.shareUrl ? '  ·  ' + GAME.shareUrl.replace(/^https?:\/\//, '') : '  ·  Can you beat the wall?'}`;
  ctx.fillText(footer, W / 2, 1295);
  return cv;
}

export function makeSeasonRecapCard({ recap, user }) {
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1a0a22'); bg.addColorStop(0.55, '#0c0d16'); bg.addColorStop(1, '#05060b');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff3b3b';
  ctx.font = '900 84px "Bebas Neue", Impact, sans-serif';
  ctx.fillText(GAME.name, W / 2, 130);

  drawTrophy(ctx, W / 2, 290, '#ffc21a');

  ctx.fillStyle = '#ffc21a';
  ctx.font = '900 96px "Bebas Neue", Impact, sans-serif';
  ctx.fillText(`SEASON ${recap.seasonNumber}: ${recap.seasonName.toUpperCase()}`, W / 2, 470);

  ctx.fillStyle = '#fff';
  ctx.font = '800 58px Inter, system-ui, sans-serif';
  ctx.fillText(user?.name || 'Player', W / 2, 560);

  const items = [
    [String(recap.peakRating), 'PEAK RATING'],
    [recap.finalRank ? `#${recap.finalRank}` : '-', 'FINAL RANK'],
    [String(recap.bestIQ || '-'), 'BEST MATCH IQ'],
    [String(recap.ratingAfterReset), 'NEW SEASON START'],
  ];
  items.forEach(([val, lbl], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const bx = 110 + col * 450;
    const by = 660 + row * 230;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(ctx, bx, by, 410, 190, 24);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '900 72px Inter, system-ui, sans-serif';
    ctx.fillText(val, bx + 205, by + 106);
    ctx.fillStyle = '#ffffff80';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.fillText(lbl, bx + 205, by + 150);
  });

  ctx.fillStyle = '#ffffff70';
  ctx.font = '600 26px Inter, system-ui, sans-serif';
  ctx.fillText(GAME.shareUrl ? GAME.shareUrl.replace(/^https?:\/\//, '') : 'RAGE – Beat the Wall', W / 2, 1285);
  return cv;
}

export async function shareCanvas(cv, text) {
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  const file = new File([blob], 'rage-beat-the-wall-winner.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text, title: 'Rage – Beat the Wall' }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}
