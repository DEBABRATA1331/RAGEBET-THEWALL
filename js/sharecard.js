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

function drawRageLogo(ctx, cx, topY, scale = 1) {
  ctx.save();
  ctx.translate(cx, topY);
  ctx.scale(scale, scale);

  // Cracked RAGE wordmark
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#eb4a3f';
  ctx.font = '900 108px "Bebas Neue", Impact, "Arial Black", sans-serif';

  // Left half (RA)
  ctx.save();
  ctx.beginPath();
  ctx.rect(-220, 0, 224, 118);
  ctx.clip();
  ctx.fillText('RAGE', -2, 102);
  ctx.restore();

  // Right half (GE, slightly shifted/tilted)
  ctx.save();
  ctx.beginPath();
  ctx.rect(-6, 0, 226, 118);
  ctx.clip();
  ctx.translate(72, 60);
  ctx.rotate(0.028);
  ctx.fillText('RAGE', -69, 41);
  ctx.restore();

  // Obsidian crack carve & flying coral shard
  ctx.fillStyle = '#0d0e17';
  ctx.beginPath();
  ctx.moveTo(6, 10);
  ctx.lineTo(-4, 34);
  ctx.lineTo(18, 56);
  ctx.lineTo(-9, 82);
  ctx.lineTo(4, 108);
  ctx.lineTo(-12, 108);
  ctx.lineTo(-2, 80);
  ctx.lineTo(-16, 56);
  ctx.lineTo(2, 34);
  ctx.lineTo(-4, 10);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#eb4a3f';
  ctx.beginPath();
  ctx.moveTo(-4, 42);
  ctx.lineTo(15, 56);
  ctx.lineTo(-5, 70);
  ctx.closePath();
  ctx.fill();

  // 2-row coral-red brick wall + popped white brick
  const bw = 42, bh = 15, gap = 6;
  const row1X = [-138, -90, -42, 6, 54, 102];
  row1X.forEach((bx, i) => {
    if (i === 3) {
      ctx.save();
      ctx.translate(bx + bw / 2 + 2, 112 + bh / 2);
      ctx.rotate(-0.3);
      ctx.fillStyle = '#f4f3ef';
      roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 3.5);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = '#eb4a3f';
      roundRect(ctx, bx, 122, bw, bh, 3.5);
      ctx.fill();
    }
  });
  const row2X = [-114, -66, -18, 30, 78];
  ctx.fillStyle = '#eb4a3f';
  for (const bx of row2X) {
    roundRect(ctx, bx, 122 + bh + gap, bw, bh, 3.5);
    ctx.fill();
  }

  // Tracked BEAT THE WALL tagline
  ctx.fillStyle = '#f3f4ff';
  ctx.font = '800 17px Inter, system-ui, sans-serif';
  ctx.letterSpacing = '7.5px';
  ctx.fillText(GAME.tagline.toUpperCase(), 3, 186);
  ctx.letterSpacing = '0px';
  ctx.restore();
}

function drawInstagramIcon(ctx, cx, cy, size = 24, color = '#eb4a3f') {
  const s = size / 24;
  ctx.save();
  ctx.translate(cx - 12 * s, cy - 12 * s);
  ctx.scale(s, s);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  roundRect(ctx, 2, 2, 20, 20, 5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(12, 12, 4.2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(17.5, 6.5, 1.3, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawBrandFooter(ctx, W, H, showDate = true) {
  const siteText = (GAME.displayUrl || 'www.ragebeat.space').toUpperCase();
  const igText = GAME.instagramHandle || '@ragebeat.space';
  const pillW = 790, pillH = 62, pillX = (W - pillW) / 2, pillY = showDate ? H - 126 : H - 96;

  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.strokeStyle = 'rgba(235,74,63,0.45)';
  ctx.lineWidth = 2;
  roundRect(ctx, pillX, pillY, pillW, pillH, 999);
  ctx.fill();
  ctx.stroke();

  const textY = pillY + 39;
  ctx.textAlign = 'left';
  ctx.font = '800 24px Inter, system-ui, sans-serif';
  const siteW = ctx.measureText(siteText).width;
  const igW = ctx.measureText(igText).width;
  const sepW = 40;
  const igIconW = 32;
  const totalW = siteW + sepW + igIconW + igW;
  const startX = (W - totalW) / 2;

  ctx.fillStyle = '#f3f4ff';
  ctx.fillText(siteText, startX, textY);

  ctx.fillStyle = '#ffffff44';
  ctx.fillText('·', startX + siteW + 15, textY);

  drawInstagramIcon(ctx, startX + siteW + sepW + 11, pillY + pillH / 2, 24, '#eb4a3f');
  ctx.fillStyle = '#eb4a3f';
  ctx.fillText(igText, startX + siteW + sepW + igIconW, textY);

  if (showDate) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff66';
    ctx.font = '600 21px Inter, system-ui, sans-serif';
    const dStr = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    ctx.fillText(`${dStr}  ·  Can you beat the wall?`, W / 2, H - 30);
  }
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
  bg.addColorStop(0, '#170a0d'); bg.addColorStop(0.55, '#0d0e17'); bg.addColorStop(1, '#07080f');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 320, 40, W / 2, 320, 620);
  glow.addColorStop(0, col + '55'); glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  ctx.save(); ctx.globalAlpha = 0.06; ctx.fillStyle = '#fff';
  for (let i = -H; i < W; i += 90) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 30, 0); ctx.lineTo(i + 30 + H, H); ctx.lineTo(i + H, H); ctx.fill(); }
  ctx.restore();

  drawRageLogo(ctx, W / 2, 24, 0.92);

  if (title === 'CHAMPION') drawTrophy(ctx, W / 2, 286, '#ffc21a');
  else drawCrown(ctx, W / 2, 286, col);

  ctx.textAlign = 'center';
  ctx.fillStyle = col;
  ctx.font = '900 126px "Bebas Neue", Impact, "Arial Black", sans-serif';
  ctx.fillText(title, W / 2, 468);

  ctx.fillStyle = '#fff';
  let fs = 58;
  ctx.font = `800 ${fs}px Inter, system-ui, sans-serif`;
  while (ctx.measureText(name).width > W - 160 && fs > 30) { fs -= 4; ctx.font = `800 ${fs}px Inter, system-ui, sans-serif`; }
  ctx.fillText(name, W / 2, 538);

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
    ctx.font = '800 30px Inter, system-ui, sans-serif';
    ctx.fillText(metaParts.join('  ·  '), W / 2, 588);
  }
  if (subtitle && metaParts.length && subtitle !== metaParts[0]) {
    ctx.fillStyle = '#ffffff99';
    ctx.font = '600 24px Inter, system-ui, sans-serif';
    ctx.fillText(subtitle, W / 2, 624);
  }

  const bs = 380, bx = (W - bs) / 2, by = 656;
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
    ctx.font = '800 48px Inter, system-ui, sans-serif';
    if (isStreak) {
      const tw = ctx.measureText(v).width;
      ctx.fillText(v, cx - 18, 1134);
      drawFlame(ctx, cx + tw / 2 + 8, 1114, 34);
    } else {
      ctx.fillText(v, cx, 1134);
    }
    ctx.fillStyle = '#ffffff80';
    ctx.font = '700 20px Inter, system-ui, sans-serif';
    ctx.fillText(l, cx, 1168);
  });

  drawBrandFooter(ctx, W, H, true);
  return cv;
}

export function makeSeasonRecapCard({ recap, user }) {
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1a0a22'); bg.addColorStop(0.55, '#0d0e17'); bg.addColorStop(1, '#07080f');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  drawRageLogo(ctx, W / 2, 26, 0.88);

  drawTrophy(ctx, W / 2, 296, '#ffc21a');

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffc21a';
  ctx.font = '900 94px "Bebas Neue", Impact, sans-serif';
  ctx.fillText(`SEASON ${recap.seasonNumber}: ${recap.seasonName.toUpperCase()}`, W / 2, 470);

  ctx.fillStyle = '#fff';
  ctx.font = '800 56px Inter, system-ui, sans-serif';
  ctx.fillText(user?.name || 'Player', W / 2, 558);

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
    const by = 656 + row * 230;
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

  drawBrandFooter(ctx, W, H, false);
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
