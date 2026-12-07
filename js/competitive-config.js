// Single source of truth for all competitive numbers, title registry, task pools, and season settings.
// Edit values here (or override via Firestore config/{rating,titles,tasks}) without touching game logic.

export const RATING_CONFIG = {
  startRating: 300,
  floor: 100,
  placementGames: 20,
  kPlacement: 64,
  kNormal: 32,
  kHigh: 24,
  highRatingThreshold: 1000,
  seasonPlacementGames: 5,
  kSeasonPlacement: 48,
  minWinDelta: 1,
  maxLossDelta: -1,
  softResetBase: 300,
  softResetKeep: 0.75,
};

export const FAIR_PLAY_CONFIG = {
  sameOpponentFull: 3,
  sameOpponentHalf: 5,
  shortMatchMaxTurns: 6,
  shortMatchMaxGain: 5,
  tournamentMinMatches: 5,
  leavesWindowHours: 24,
  leavesLimit: 3,
  matchmakingBlockMinutes: 15,
  matchmakingStartRange: 150,
  matchmakingWidenStep: 50,
  matchmakingWidenSeconds: 10,
  matchmakingMaxRange: 400,
};

export const IQ_CONFIG = {
  grades: [
    { maxLoss: 0, grade: 'Best', points: 100 },
    { maxLoss: 1, grade: 'Good', points: 80 },
    { maxLoss: 2, grade: 'Okay', points: 50 },
    { maxLoss: 4, grade: 'Mistake', points: 20 },
    { maxLoss: Infinity, grade: 'Blunder', points: 0 },
  ],
  wallBonusStepThreshold: 3,
  wallBonusPerWall: 3,
  wallBonusMax: 10,
  labels: [
    { min: 90, label: 'Genius' },
    { min: 75, label: 'Mastermind' },
    { min: 60, label: 'Sharp' },
    { min: 40, label: 'Average' },
    { min: 0, label: 'Rage Mode' },
  ],
};

// Editable Title Registry: adding a title here (or in Firestore config/titles) needs zero logic changes.
export const TITLE_REGISTRY = [
  {
    id: 'crazy_monk',
    name: 'Crazy Monk',
    order: 1,
    description: 'Finish 10 friend-room matches, win or lose',
    icon: 'award',
    frame: 'grey',
    conditionType: 'friend_matches',
    target: 10,
  },
  {
    id: 'rage_sage',
    name: 'Rage Sage',
    order: 2,
    description: 'Reach a rating of 500',
    icon: 'flame',
    frame: 'red',
    conditionType: 'rating_reached',
    target: 500,
  },
  {
    id: 'mad_mystic',
    name: 'Mad Mystic',
    order: 3,
    description: 'Score 75 or more Match IQ in one rated match',
    icon: 'sparkles',
    frame: 'purple',
    conditionType: 'match_iq',
    target: 75,
  },
  {
    id: 'savage_saint',
    name: 'Savage Saint',
    order: 4,
    description: 'Be in the global season Top 1000 on day 25 or later of a season',
    icon: 'crown',
    frame: 'gold',
    conditionType: 'season_rank',
    target: 1000,
    minSeasonDay: 25,
  },
  {
    id: 'chaos_god',
    name: 'Chaos God',
    order: 5,
    description: 'Reach a rating of 1000 or more',
    icon: 'trophy',
    frame: 'fire',
    conditionType: 'rating_reached',
    target: 1000,
  },
];

export const TASK_CONFIG = {
  dailyCount: 3,
  dailyXP: 20,
  weeklyCount: 3,
  weeklyXP: 75,
  xpPerLevel: 100,
  dailyPool: [
    { id: 'd_play_1', text: 'Play 1 rated match', conditionType: 'rated_games', target: 1, xp: 20 },
    { id: 'd_win_1', text: 'Win 1 rated match', conditionType: 'rated_wins', target: 1, xp: 20 },
    { id: 'd_walls_5', text: 'Place 5 walls that add at least 1 step to a rival\'s path', conditionType: 'effective_walls', target: 5, xp: 20 },
    { id: 'd_iq_60', text: 'Score 60+ Match IQ', conditionType: 'match_iq', target: 60, xp: 20 },
    { id: 'd_friend_1', text: 'Play a friend-room match', conditionType: 'friend_matches', target: 1, xp: 20 },
    { id: 'd_4p_1', text: 'Play a 4-player match', conditionType: 'four_player_matches', target: 1, xp: 20 },
    { id: 'd_lastbench_1', text: 'Play a Last Bench game', conditionType: 'side_game_played', target: 1, xp: 20 },
  ],
  weeklyPool: [
    { id: 'w_win_5', text: 'Win 5 rated matches', conditionType: 'rated_wins', target: 5, xp: 75 },
    { id: 'w_streak_5', text: 'Keep a 5-day streak', conditionType: 'daily_streak', target: 5, xp: 75 },
    { id: 'w_cup_1', text: 'Play 1 tournament', conditionType: 'tournaments_played', target: 1, xp: 75 },
    { id: 'w_iq_90', text: 'Score one Genius (90+) Match IQ', conditionType: 'match_iq', target: 90, xp: 75 },
    { id: 'w_play_15', text: 'Play 15 rated matches', conditionType: 'rated_games', target: 15, xp: 75 },
    { id: 'w_walls_left_3', text: 'Finish a match with 3 or more walls left', conditionType: 'walls_left_finish', target: 3, xp: 75 },
  ],
};

export const LEADERBOARD_CONFIG = {
  seasonMinMatches: 10,
  allTimeMinMatches: 50,
  pageSize: 100,
  badgeCutoffs: [10, 100, 1000],
};

export const SEASONS_CONFIG = {
  countdownDays: 3,
  epochYear: 2026,
  epochMonth: 12, // Dec 2026 = Season 1
  names: [
    'Firewall',
    'Breach',
    'Overclock',
    'Redline',
    'Ironclad',
    'Blackout',
    'Shockwave',
    'Citadel',
    'Apex',
    'Inferno',
    'Monolith',
    'Vortex',
  ],
  locations: [
    'India',
    'Andhra Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Delhi',
    'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka',
    'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Odisha', 'Punjab', 'Rajasthan',
    'Tamil Nadu', 'Telangana', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  ],
};
