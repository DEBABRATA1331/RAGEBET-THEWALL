// Winner share card (1080x1350 PNG) drawn on canvas, shared via Web Share API or downloaded.
import { COLORS, wallsPlacedBy } from './engine.js';
import { drawMiniBoard, roundRect } from './board.js';
import { GAME } from './config.js';

export function makeShareCard({ name, seat = 0, state, title = 'WINNER', subtitle = '', streak = 0 }) {
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const col = COLORS[seat] || COLORS[0];

  // background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#16070a'); bg.addColorStop(0.55, '#0c0d16'); bg.addColorStop(1, '#05060b');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 330, 40, W / 2, 330, 620);
  glow.addColorStop(0, col + '55'); glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  // diagonal "wall" stripes
  ctx.save(); ctx.globalAlpha = 0.06; ctx.fillStyle = '#fff';
  for (let i = -H; i < W; i += 90) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 30, 0); ctx.lineTo(i + 30 + H, H); ctx.lineTo(i + H, H); ctx.fill(); }
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff3b3b';
  ctx.font = '900 92px "Bebas Neue", Impact, "Arial Black", sans-serif';
  ctx.fillText(GAME.name, W / 2, 130);
  ctx.fillStyle = '#ffffffcc';
  ctx.font = '700 34px Inter, system-ui, sans-serif';
  ctx.letterSpacing = '10px';
  ctx.fillText(GAME.tagline.toUpperCase(), W / 2, 180);
  ctx.letterSpacing = '0px';

  // trophy badge
  ctx.font = '150px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.fillText(title === 'CHAMPION' ? '🏆' : '👑', W / 2, 365);

  ctx.fillStyle = col;
  ctx.font = '900 150px "Bebas Neue", Impact, "Arial Black", sans-serif';
  ctx.fillText(title, W / 2, 520);

  ctx.fillStyle = '#fff';
  let fs = 64;
  ctx.font = `800 ${fs}px Inter, system-ui, sans-serif`;
  while (ctx.measureText(name).width > W - 160 && fs > 30) { fs -= 4; ctx.font = `800 ${fs}px Inter, system-ui, sans-serif`; }
  ctx.fillText(name, W / 2, 605);
  if (subtitle) {
    ctx.fillStyle = '#ffffff99';
    ctx.font = '600 32px Inter, system-ui, sans-serif';
    ctx.fillText(subtitle, W / 2, 655);
  }

  // mini board
  const bs = 420, bx = (W - bs) / 2, by = 690;
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  roundRect(ctx, bx - 20, by - 20, bs + 40, bs + 40, 28); ctx.fill();
  if (state) drawMiniBoard(ctx, state, bx, by, bs);

  // stats row
  const stats = [
    [state ? `${state.mode}P` : '-', 'MODE'],
    [state ? String(Math.ceil(state.moveCount / state.n)) : '-', 'MOVES'],
    [state ? String(wallsPlacedBy(state, seat)) : '-', 'WALLS'],
    [`${streak}🔥`, 'STREAK'],
  ];
  const sw = (W - 160) / stats.length;
  stats.forEach(([v, l], i) => {
    const cx = 80 + sw * i + sw / 2;
    ctx.fillStyle = '#fff';
    ctx.font = '800 54px Inter, system-ui, sans-serif';
    ctx.fillText(v, cx, 1205);
    ctx.fillStyle = '#ffffff80';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.fillText(l, cx, 1240);
  });

  ctx.fillStyle = '#ffffff70';
  ctx.font = '600 26px Inter, system-ui, sans-serif';
  const footer = `${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}${GAME.shareUrl ? '  ·  ' + GAME.shareUrl.replace(/^https?:\/\//, '') : '  ·  Can you beat the wall?'}`;
  ctx.fillText(footer, W / 2, 1305);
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
