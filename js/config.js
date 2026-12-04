// 1. Firebase console → Project settings → Your apps → Web app → copy the config here.
// 2. Authentication → Sign-in method → enable Google.
// 3. Firestore Database → create database, then deploy firestore.rules.
// While apiKey is still "PASTE_...", the game runs in offline demo mode (pass & play + bots).
export const firebaseConfig = {
  apiKey: 'AIzaSyBq6Y3POYJsYl7aoTykDevVHCBk4utk07Y',
  authDomain: 'ragebet-thewall.firebaseapp.com',
  projectId: 'ragebet-thewall',
  storageBucket: 'ragebet-thewall.firebasestorage.app',
  messagingSenderId: '1122336580',
  appId: '1:1122336580:web:4c6fe86f8c41dc02cd2111',
  measurementId: 'G-X9KNS1KRME',
};

export const GAME = {
  name: 'RAGE',
  tagline: 'Beat the Wall',
  shareUrl: '', // your hosted URL, e.g. https://rage-beat-the-wall.web.app (shown on share cards)
  turnSeconds: 45, // online turn timer
  graceSeconds: 15, // extra time before others can skip an AFK player
};
