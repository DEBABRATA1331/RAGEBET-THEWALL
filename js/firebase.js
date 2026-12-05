// Firebase wiring (Auth with Google + Firestore + optional Cloud Functions). Loaded from Google's CDN, no build step.
import { firebaseConfig, GAME } from './config.js';

const V = '10.12.2';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

export const isConfigured = !String(firebaseConfig.apiKey || '').startsWith('PASTE');

export const fb = { ready: false, auth: null, db: null, fn: null, user: null, fs: null, a: null, fns: null };

export async function initFirebase(onUser) {
  if (!isConfigured) { onUser(null); return false; }
  const imports = [
    import(`${CDN}/firebase-app.js`),
    import(`${CDN}/firebase-auth.js`),
    import(`${CDN}/firebase-firestore.js`),
  ];
  if (GAME.useCloudFunctions) imports.push(import(`${CDN}/firebase-functions.js`));
  const [{ initializeApp }, a, fs, fns] = await Promise.all(imports);
  const app = initializeApp(firebaseConfig);
  fb.auth = a.getAuth(app);
  fb.db = fs.getFirestore(app);
  fb.fs = fs;
  fb.a = a;
  if (fns) {
    fb.fns = fns;
    fb.fn = fns.getFunctions(app);
  }
  fb.ready = true;
  a.onAuthStateChanged(fb.auth, (u) => {
    fb.user = u ? { uid: u.uid, name: u.displayName || 'Player', photo: u.photoURL || '', email: u.email || '' } : null;
    onUser(fb.user);
  });
  return true;
}

export async function signInWithGoogle() {
  const provider = new fb.a.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await fb.a.signInWithPopup(fb.auth, provider);
  } catch (e) {
    // Popups are often blocked inside in-app browsers (Instagram, WhatsApp) → fall back to redirect.
    if (e && /popup/i.test(e.code || '')) await fb.a.signInWithRedirect(fb.auth, provider);
    else throw e;
  }
}

export const signOutUser = () => fb.a.signOut(fb.auth);

export const docRef = (...path) => fb.fs.doc(fb.db, ...path);

export async function callFn(name, data) {
  if (!fb.fn || !fb.fns) throw new Error('Cloud Functions not enabled');
  const fn = fb.fns.httpsCallable(fb.fn, name);
  const res = await fn(data);
  return res.data;
}
