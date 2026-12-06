// Clean inline SVG icon library (replaces all UI emojis).
const PATHS = {
  back: '<path d="m15 18-6-6 6-6"/><path d="M9 12h10"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" fill="currentColor" fill-opacity="0.22"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" fill="currentColor"/>',
  swords: '<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" y1="19" x2="19" y2="13"/><line x1="16" y1="16" x2="20" y2="20"/><line x1="19" y1="21" x2="21" y2="19"/><polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/><line x1="5" y1="14" x2="9" y2="18"/><line x1="7" y1="17" x2="4" y2="20"/><line x1="3" y1="19" x2="5" y2="21"/>',
  bricks: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 9v6"/><path d="M16 15v6"/><path d="M16 3v6"/><path d="M3 15h18"/><path d="M3 9h18"/><path d="M8 15v6"/><path d="M8 3v6"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  device: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  crown: '<path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" fill="currentColor" fill-opacity="0.2"/><path d="M5 21h14"/>',
  shieldAlert: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>',
  menu: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  bulb: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3" fill="currentColor" fill-opacity="0.2"/>',
  pentagon: '<polygon points="12 2 21.5 9 18 20.5 6 20.5 2.5 9" fill="currentColor" fill-opacity="0.16"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" fill="currentColor" fill-opacity="0.18"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>',
  micOff: '<line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/>',
  award: '<circle cx="12" cy="8" r="6" fill="currentColor" fill-opacity="0.18"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  mapPin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  barChart: '<line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  sparkles: '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" fill="currentColor" fill-opacity="0.18"/>',
  arrowUp: '<path d="m18 15-6-6-6 6"/>',
  arrowDown: '<path d="m6 9 6 6 6-6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  instagram: '<rect width="20" height="20" x="2" y="2" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" x2="17.51" y1="6.5" y2="6.5"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
};

export function icon(name, size = 18, cls = '') {
  const body = PATHS[name] || '';
  return `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// Cracked-R squircle app mark matching the uploaded brand sheet.
export function brandMark(size = 34) {
  return `<svg class="brand-mark-svg" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <rect width="64" height="64" rx="15" fill="#eb4a3f"/>
    <path d="M19 13h16.5c6.4 0 10.5 3.6 10.5 9.8v3.6c0 4.6-2 7.5-5.6 9l6 15.6H37.2l-5-13.8H27V51H19V13Zm8 7v11h7c2.6 0 4-1.3 4-3.7v-3.6c0-2.4-1.4-3.7-4-3.7h-7Z" fill="#0d0e17"/>
    <path d="M33 10l-4.5 11.5 5 5.5-5.5 9.5 4.5 7-3 10.5h4.2l3.5-11-4.5-6.5 6-10-5-5.5L37 10z" fill="#eb4a3f"/>
  </svg>`;
}

// Full stacked hero logo: cracked RAGE wordmark + 2-row masonry wall with popping brick + BEAT THE WALL.
export function brandHeroLogo() {
  return `<svg class="brand-hero-svg" viewBox="0 0 360 218" role="img" aria-label="RAGE – Beat the Wall">
    <defs>
      <clipPath id="rage-left-clip"><rect x="0" y="0" width="184" height="122"/></clipPath>
      <clipPath id="rage-right-clip"><rect x="172" y="0" width="188" height="122"/></clipPath>
    </defs>
    <g clip-path="url(#rage-left-clip)">
      <text x="178" y="106" text-anchor="middle" font-family="'Bebas Neue', Impact, 'Arial Black', sans-serif" font-size="112" font-weight="900" letter-spacing="4" fill="#eb4a3f">RAGE</text>
    </g>
    <g clip-path="url(#rage-right-clip)" transform="translate(3,-1.5) rotate(1.6 250 62)">
      <text x="180" y="106" text-anchor="middle" font-family="'Bebas Neue', Impact, 'Arial Black', sans-serif" font-size="112" font-weight="900" letter-spacing="4" fill="#eb4a3f">RAGE</text>
    </g>
    <polygon points="186,10 176,34 198,58 171,86 184,112 168,112 178,84 164,58 182,34 176,10" fill="var(--bg)"/>
    <polygon points="175,44 195,58 174,73" fill="#eb4a3f"/>
    <g transform="translate(0, 6)">
      <rect x="44" y="122" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
      <rect x="94" y="122" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
      <rect x="144" y="122" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
      <g class="logo-pop-brick">
        <rect x="196" y="108" width="44" height="16" rx="3.5" transform="rotate(-17 218 116)"/>
      </g>
      <rect x="246" y="122" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
      <rect x="296" y="122" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
      <rect x="68" y="143" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
      <rect x="118" y="143" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
      <rect x="168" y="143" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
      <rect x="218" y="143" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
      <rect x="268" y="143" width="44" height="16" rx="3.5" fill="#eb4a3f"/>
    </g>
    <text x="182" y="198" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="16" font-weight="800" letter-spacing="7.5" fill="var(--text)">BEAT THE WALL</text>
  </svg>`;
}
