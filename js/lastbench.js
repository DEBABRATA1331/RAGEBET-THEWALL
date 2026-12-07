// Reusable Last Bench UI components (featured banner, side-games shelf, landing 3-step strip).
import { LAST_BENCH_BANNERS, SIDE_GAMES, isBannerNew } from './sidegames-config.js';
import { icon } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function penArtSVG() {
  return `<svg class="lb-pen-art" viewBox="0 0 180 120" aria-hidden="true">
    <path d="M18 96 Q62 110 102 88" fill="none" stroke="#ffffff55" stroke-width="2" stroke-dasharray="5 5" stroke-linecap="round"/>
    <path d="M126 24 Q152 38 158 62" fill="none" stroke="#e8322f88" stroke-width="2" stroke-dasharray="4 5" stroke-linecap="round"/>
    <g transform="translate(92,58) rotate(-28)">
      <rect x="-66" y="-7" width="132" height="14" rx="7" fill="#00000044" transform="translate(3,5)"/>
      <rect x="-66" y="-7" width="118" height="14" rx="7" fill="#f3f5f8"/>
      <rect x="-28" y="-1.5" width="64" height="3" fill="#e8322f88"/>
      <polygon points="50,-6 74,-1 74,1 50,6" fill="#b4bcc8"/>
      <rect x="73" y="-1" width="4" height="2" fill="#222"/>
      <rect x="-68" y="-8" width="42" height="16" rx="8" fill="#e8322f"/>
      <rect x="-60" y="-10.5" width="28" height="3.2" rx="1.5" fill="#8f1512"/>
      <rect x="-24" y="-5" width="68" height="2.2" rx="1" fill="#ffffffaa"/>
    </g>
  </svg>`;
}

function sideGameArtSVG(picture, accent) {
  const wrap = (inner) => `<svg viewBox="0 0 240 180" aria-hidden="true">
    <defs>
      <linearGradient id="desk-${esc(picture)}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#c08a55"/>
        <stop offset="100%" stop-color="#8b592b"/>
      </linearGradient>
    </defs>
    <rect width="240" height="180" fill="url(#desk-${esc(picture)})"/>
    <path d="M0 32 Q60 28 120 34 T240 30 M0 74 Q70 79 140 72 T240 76 M0 120 Q80 115 150 122 T240 118 M0 156 Q60 160 130 154 T240 158" fill="none" stroke="#4d2c1228" stroke-width="2"/>
    <rect x="6" y="6" width="228" height="168" rx="10" fill="none" stroke="#f2cfa344" stroke-width="2"/>
    ${inner}
  </svg>`;

  switch (picture) {
    case 'pen':
      return wrap(`
        <g transform="translate(115,96) rotate(-22)">
          <rect x="-74" y="-7" width="144" height="15" rx="7" fill="#00000044" transform="translate(3,5)"/>
          <rect x="-74" y="-7" width="128" height="14" rx="7" fill="#f3f5f8"/>
          <polygon points="52,-6 78,-1 78,1 52,6" fill="#b4bcc8"/>
          <rect x="-76" y="-8.5" width="44" height="17" rx="8.5" fill="${esc(accent)}"/>
          <rect x="-68" y="-11" width="30" height="3" rx="1.5" fill="#7f1311"/>
        </g>
        <g transform="translate(136,64) rotate(15)">
          <rect x="-56" y="-6" width="110" height="12" rx="6" fill="#00000044" transform="translate(2,4)"/>
          <rect x="-56" y="-6" width="98" height="12" rx="6" fill="#f3f5f8"/>
          <polygon points="40,-5 62,-1 62,1 40,5" fill="#b4bcc8"/>
          <rect x="-58" y="-7" width="36" height="14" rx="7" fill="#2563eb"/>
        </g>
      `);
    case 'page':
      return wrap(`
        <rect x="60" y="28" width="120" height="126" rx="8" fill="#fbf7ea" stroke="#1d2433" stroke-width="3"/>
        <line x1="82" y1="28" x2="82" y2="154" stroke="#e9908a" stroke-width="2"/>
        <path d="M90 54 h76 M90 76 h76 M90 98 h76 M90 120 h76" stroke="#c9d8ef" stroke-width="2"/>
        <path d="M148 28 L180 28 L180 62 Z" fill="${esc(accent)}" opacity="0.9"/>
        <text x="128" y="106" text-anchor="middle" font-family="Anton, sans-serif" font-size="38" fill="#1d2433">6!</text>
      `);
    case 'cross':
      return wrap(`
        <rect x="52" y="24" width="136" height="132" rx="10" fill="#fbf7ea" stroke="#1d2433" stroke-width="3"/>
        <path d="M97 38 v104 M143 38 v104 M64 72 h112 M64 108 h112" stroke="#1d2433" stroke-width="3" stroke-linecap="round"/>
        <path d="M72 46 l16 18 M88 46 l-16 18" stroke="#e8322f" stroke-width="4" stroke-linecap="round"/>
        <circle cx="120" cy="90" r="10" fill="none" stroke="${esc(accent)}" stroke-width="4"/>
        <path d="M152 116 l16 18 M168 116 l-16 18" stroke="#e8322f" stroke-width="4" stroke-linecap="round"/>
      `);
    case 'box':
      return wrap(`
        <rect x="52" y="24" width="136" height="132" rx="10" fill="#fbf7ea" stroke="#1d2433" stroke-width="3"/>
        <line x1="78" y1="48" x2="120" y2="48" stroke="#1d2433" stroke-width="4" stroke-linecap="round"/>
        <line x1="78" y1="48" x2="78" y2="90" stroke="#1d2433" stroke-width="4" stroke-linecap="round"/>
        <line x1="120" y1="48" x2="120" y2="90" stroke="${esc(accent)}" stroke-width="4" stroke-linecap="round"/>
        <line x1="78" y1="90" x2="120" y2="90" stroke="${esc(accent)}" stroke-width="4" stroke-linecap="round"/>
        <rect x="82" y="52" width="34" height="34" rx="4" fill="${esc(accent)}" opacity="0.35"/>
        <circle cx="78" cy="48" r="5" fill="#1d2433"/><circle cx="120" cy="48" r="5" fill="#1d2433"/><circle cx="162" cy="48" r="5" fill="#1d2433"/>
        <circle cx="78" cy="90" r="5" fill="#1d2433"/><circle cx="120" cy="90" r="5" fill="#1d2433"/><circle cx="162" cy="90" r="5" fill="#1d2433"/>
        <circle cx="78" cy="132" r="5" fill="#1d2433"/><circle cx="120" cy="132" r="5" fill="#1d2433"/><circle cx="162" cy="132" r="5" fill="#1d2433"/>
      `);
    default: // chor
      return wrap(`
        <g transform="translate(94,96) rotate(-10)">
          <rect x="-34" y="-44" width="68" height="88" rx="8" fill="#fbf7ea" stroke="#1d2433" stroke-width="3"/>
          <text x="0" y="6" text-anchor="middle" font-family="'Patrick Hand', cursive" font-size="22" fill="#1d2433">RAJA</text>
        </g>
        <g transform="translate(148,88) rotate(11)">
          <rect x="-34" y="-44" width="68" height="88" rx="8" fill="#fff3c4" stroke="${esc(accent)}" stroke-width="3"/>
          <text x="0" y="6" text-anchor="middle" font-family="'Patrick Hand', cursive" font-size="22" fill="#1d2433">CHOR!</text>
        </g>
      `);
  }
}

export function renderLastBenchBanner(banner = LAST_BENCH_BANNERS[0], now = new Date()) {
  if (!banner) return '';
  const showNew = isBannerNew(banner, now);
  const tags = showNew ? ['NEW', ...(banner.tags || [])] : [...(banner.tags || [])];
  return `<section class="lb-banner" aria-label="Last Bench featured game">
    <a class="lb-banner-main" href="${esc(banner.route || '/pen')}">
      <div class="lb-banner-copy">
        <span class="lb-desk-label">${esc(banner.label || 'LAST BENCH')}</span>
        <div class="lb-banner-title"><span class="red">${esc(banner.titleRed || 'RAGE')}</span> <span class="white">${esc(banner.titleWhite || 'Pen')}</span></div>
        <p class="lb-banner-hook">${esc(banner.hook)}</p>
        <div class="lb-banner-tags">
          ${tags.map((t, idx) => `<span class="lb-tag${showNew && idx === 0 ? ' lb-tag-new' : ''}">${esc(t)}</span>`).join('')}
        </div>
        <span class="lb-banner-cta">${icon('play', 14)} ${esc(banner.cta || 'Play')}</span>
      </div>
      <div class="lb-banner-art">${penArtSVG()}</div>
    </a>
    <div class="lb-banner-foot">
      ${icon('lock', 13)}
      <span>${esc(banner.footerText || 'More games coming soon')}</span>
    </div>
  </section>`;
}

export function renderLastBenchSection(games = SIDE_GAMES, notifyIds = []) {
  const notified = new Set(Array.isArray(notifyIds) ? notifyIds : []);
  return `<section class="lb-section" id="lastBenchSection">
    <div class="lb-sec-head">
      <h2>Last Bench</h2>
      <p>Nostalgia games. Just for fun, no rating.</p>
    </div>
    <div class="lb-track">
      ${games.map((g) => {
        const isLive = g.status === 'live';
        const isNotified = notified.has(g.id);
        const actionHTML = isLive
          ? `<a class="lb-card-btn live" href="${esc(g.route)}">${icon('play', 14)} Play</a>`
          : `<button type="button" class="lb-card-btn soon${isNotified ? ' done' : ''}" data-notify-game="${esc(g.id)}">${isNotified ? "We'll tell you" : 'Notify me'}</button>`;
        return `<article class="lb-card${isLive ? ' live' : ' soon'}">
          ${!isLive ? '<span class="lb-soon-ribbon">Soon</span>' : ''}
          <div class="lb-card-art">${sideGameArtSVG(g.picture, g.accent)}</div>
          <div class="lb-card-body">
            <div class="lb-card-title">${esc(g.name)}</div>
            <div class="lb-card-sub">${esc(g.tagline)}</div>
            <div class="lb-card-tags">
              ${(g.tags || []).slice(0, 3).map((t) => `<span class="lb-card-tag">${esc(t)}</span>`).join('')}
            </div>
            ${actionHTML}
          </div>
        </article>`;
      }).join('')}
    </div>
  </section>`;
}

export function howToStripHTML() {
  return `<section class="howto-strip" aria-label="How to play in 3 steps">
    <div class="howto-step">
      <svg viewBox="0 0 96 72" aria-hidden="true">
        <rect x="6" y="6" width="84" height="60" rx="10" fill="#10121f" stroke="#2a2d45" stroke-width="2"/>
        <rect x="18" y="14" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="40" y="14" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="62" y="14" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="18" y="38" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="40" y="38" width="16" height="16" rx="4" fill="#eb4a3f33" stroke="#eb4a3f" stroke-dasharray="3 2"/>
        <circle cx="26" cy="46" r="6" fill="#eb4a3f"/>
        <path d="M32 46 h14" stroke="#ffc21a" stroke-width="2.5" stroke-linecap="round"/>
        <polygon points="48,46 43,42 43,50" fill="#ffc21a"/>
      </svg>
      <span><b>1.</b> Move one step</span>
    </div>
    <div class="howto-step">
      <svg viewBox="0 0 96 72" aria-hidden="true">
        <rect x="6" y="6" width="84" height="60" rx="10" fill="#10121f" stroke="#2a2d45" stroke-width="2"/>
        <rect x="18" y="14" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="40" y="14" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="62" y="14" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="18" y="38" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="40" y="38" width="16" height="16" rx="4" fill="#1d2036"/>
        <circle cx="48" cy="22" r="6" fill="#2f8bff"/>
        <rect x="26" y="31" width="44" height="6" rx="3" fill="#eb4a3f"/>
      </svg>
      <span><b>2.</b> Or drop a wall</span>
    </div>
    <div class="howto-step">
      <svg viewBox="0 0 96 72" aria-hidden="true">
        <rect x="6" y="6" width="84" height="60" rx="10" fill="#10121f" stroke="#2a2d45" stroke-width="2"/>
        <rect x="18" y="14" width="60" height="16" rx="4" fill="#2fd67a33" stroke="#2fd67a" stroke-width="1.5"/>
        <rect x="18" y="38" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="40" y="38" width="16" height="16" rx="4" fill="#1d2036"/>
        <rect x="62" y="38" width="16" height="16" rx="4" fill="#1d2036"/>
        <path d="M48 44 V26" stroke="#2fd67a" stroke-width="2.5" stroke-linecap="round"/>
        <circle cx="48" cy="22" r="6.5" fill="#eb4a3f" stroke="#fff" stroke-width="1.5"/>
      </svg>
      <span><b>3.</b> Reach the far side first</span>
    </div>
  </section>`;
}
