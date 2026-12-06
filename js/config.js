// 1. Firebase console → Project settings → Your apps → Web app → copy the config here.
// 2. Authentication → Sign-in method → enable Google.
// 3. Firestore Database → create database, then deploy firestore.rules.
// While apiKey is still "PASTE_...", the game runs in offline demo mode (pass & play + bots).
export const firebaseConfig = {
  apiKey: 'AIzaSyClc6c9Q7UVsRRw3Pz6OCjbvNe_bc5gWeI',
  authDomain: 'ragebet-37b93.firebaseapp.com',
  projectId: 'ragebet-37b93',
  storageBucket: 'ragebet-37b93.firebasestorage.app',
  messagingSenderId: '813804776682',
  appId: '1:813804776682:web:c9e90ef2657bb23bfc7b93',
  measurementId: 'G-ZXTLBDV482',
};

export const GAME = {
  name: 'RAGE',
  tagline: 'Beat the Wall',
  shareUrl: 'https://www.ragebeat.space', // your hosted URL, shown on share cards
  displayUrl: 'www.ragebeat.space',
  instagramUrl: 'https://www.instagram.com/ragebeat.space?gwpx=MW52dmYyZmVobGxpeA==',
  instagramHandle: '@ragebeat.space',
  turnSeconds: 45, // online turn timer
  graceSeconds: 15, // extra time before others can skip an AFK player
  useCloudFunctions: false, // flip to true after running `firebase deploy --only functions`
};
