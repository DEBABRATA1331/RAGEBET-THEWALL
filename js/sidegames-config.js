// Single source of truth for Last Bench side games, featured banner, and fun side-game badges.
// Side games keep the daily streak alive and store their own stats in sideGames/{uid}/games/{gameId}.
// They never write to rating, Match IQ, competitive titles, leaderboards, or seasons.

export const LAST_BENCH_BANNERS = [
  {
    id: 'pen',
    label: 'LAST BENCH',
    titleRed: 'RAGE',
    titleWhite: 'Pen',
    hook: 'Flick your pen. Knock theirs off the desk.',
    tags: ['Keeps your streak', 'Just for fun'],
    launchDate: '2026-12-07',
    newBadgeDays: 14,
    cta: 'Play RAGE Pen',
    route: '/pen',
    footerText: 'Also live: RAGE Chor · RAGE Page · Coming soon: RAGE Cross · RAGE Box',
  },
];

export const SIDE_GAMES = [
  {
    id: 'pen',
    name: 'RAGE Pen',
    tagline: 'Beat the Pen',
    tags: ['Just for fun', 'Keeps your streak', '1–4 players'],
    status: 'live',
    route: '/pen',
    accent: '#e8322f',
    picture: 'pen',
  },
  {
    id: 'chor',
    name: 'RAGE Chor',
    tagline: 'Catch the Chor',
    tags: ['Just for fun', 'Keeps your streak', '4 players'],
    status: 'live',
    route: '/chor',
    accent: '#b55cff',
    picture: 'chor',
  },
  {
    id: 'page',
    name: 'RAGE Page',
    tagline: 'Flip the Page',
    tags: ['Just for fun', 'Keeps your streak', '1–4 players'],
    status: 'live',
    route: '/page',
    accent: '#2563eb',
    picture: 'page',
  },
  {
    id: 'cross',
    name: 'RAGE Cross',
    tagline: 'Beat the Zero',
    tags: ['Just for fun', 'Cross and zero'],
    status: 'soon',
    route: null,
    accent: '#16a34a',
    picture: 'cross',
  },
  {
    id: 'box',
    name: 'RAGE Box',
    tagline: 'Close the Box',
    tags: ['Just for fun', 'Dots and boxes'],
    status: 'soon',
    route: null,
    accent: '#f2b705',
    picture: 'box',
  },
];

export const SIDE_GAME_BADGES = [
  {
    id: 'desk_flicker',
    gameId: 'pen',
    name: 'Desk Flicker',
    description: 'Play 3 RAGE Pen matches',
    metric: 'played',
    target: 3,
  },
  {
    id: 'pen_master',
    gameId: 'pen',
    name: 'Pen Master',
    description: '10 RAGE Pen wins',
    metric: 'wins',
    target: 10,
  },
  {
    id: 'sharp_sipahi',
    gameId: 'chor',
    name: 'Sharp Sipahi',
    description: 'Play 3 RAGE Chor matches',
    metric: 'played',
    target: 3,
  },
  {
    id: 'bench_raja',
    gameId: 'chor',
    name: 'Raja of the Bench',
    description: '5 RAGE Chor wins',
    metric: 'wins',
    target: 5,
  },
  {
    id: 'page_opener',
    gameId: 'page',
    name: 'Page Opener',
    description: 'Play 3 RAGE Page matches',
    metric: 'played',
    target: 3,
  },
  {
    id: 'page_century',
    gameId: 'page',
    name: 'Book Century',
    description: '5 RAGE Page wins',
    metric: 'wins',
    target: 5,
  },
];

export function isBannerNew(banner, now = new Date()) {
  if (!banner?.launchDate) return false;
  const start = new Date(`${banner.launchDate}T00:00:00`);
  if (Number.isNaN(start.getTime())) return false;
  const days = banner.newBadgeDays ?? 14;
  const diffDays = (now.getTime() - start.getTime()) / 86400000;
  return diffDays >= -1 && diffDays < days;
}
