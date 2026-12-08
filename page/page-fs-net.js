// Firestore + Google Auth adapter for RAGE Page (Book Cricket) online play & RageBeat shared streak.
import { isConfigured, fb, initFirebase, signInWithGoogle } from '../js/firebase.js';
import { recordSideGameResult } from '../js/sidegames.js';

let currentUser = null;
let bootPromise = null;

export function isFirebaseConfigured() {
  return isConfigured;
}

export function getPageUser() {
  return currentUser;
}

export function bootRageBeatPage(onUser) {
  if (!bootPromise) {
    bootPromise = initFirebase((u) => {
      currentUser = u || null;
      if (typeof onUser === 'function') onUser(currentUser);
    }).catch((err) => {
      console.warn('RageBeat Firebase init failed:', err);
      if (typeof onUser === 'function') onUser(null);
      return false;
    });
  } else if (typeof onUser === 'function') {
    onUser(currentUser);
  }
  return bootPromise;
}

export async function ensurePageSignIn() {
  await bootRageBeatPage();
  if (!isConfigured || !fb.ready) return null;
  if (currentUser) return currentUser;
  await signInWithGoogle();
  if (!currentUser && fb.auth?.currentUser) {
    const u = fb.auth.currentUser;
    currentUser = { uid: u.uid, name: u.displayName || 'Player', photo: u.photoURL || '', email: u.email || '' };
  }
  return currentUser;
}

export async function recordPageResult(humanWon, onceKey) {
  await bootRageBeatPage();
  if (!currentUser) return null;
  return recordSideGameResult(currentUser, {
    gameId: 'page',
    won: !!humanWon,
    once: onceKey || null,
  });
}

function getTabId() {
  try {
    let tid = sessionStorage.getItem('ragepage.tab');
    if (!tid) {
      tid = Math.random().toString(36).slice(2, 8);
      sessionStorage.setItem('ragepage.tab', tid);
    }
    return tid;
  } catch (e) {
    return Math.random().toString(36).slice(2, 8);
  }
}

export function encodePeerPayload(mine, seq = 1, now = Date.now()) {
  // Store full peer state as JSON so nested arrays (e.g. innings logs, batsmen) never trip Firestore's nested-array ban.
  return { j: JSON.stringify(mine || {}), seq, at: now };
}

export function decodePeerPayload(docData) {
  if (!docData || typeof docData !== 'object') return {};
  if (typeof docData.j === 'string') {
    try { return JSON.parse(docData.j) || {}; } catch { return {}; }
  }
  return docData;
}

export async function createFirestorePageTransport(code, asHost) {
  await bootRageBeatPage();
  if (!isConfigured || !fb.ready || !fb.db || !fb.fs) return null;
  const authUser = fb.auth?.currentUser;
  if (!authUser) throw new Error('SIGN_IN_REQUIRED');

  const fs = fb.fs;
  const db = fb.db;
  const uid = authUser.uid;
  const pid = `${uid}_${getTabId()}`;
  const roomRef = fs.doc(db, 'pageRooms', code);
  const peersCol = fs.collection(db, 'pageRooms', code, 'peers');
  const peerRef = fs.doc(db, 'pageRooms', code, 'peers', pid);

  // Ensure parent pageRooms/{code} doc exists for host so cleanupOldPenRooms can sweep it after 24h.
  if (asHost) {
    await fs.setDoc(
      roomRef,
      {
        host: uid,
        playerIds: [uid],
        status: 'lobby',
        createdAt: Date.now(),
      },
      { merge: true }
    );
  } else {
    try {
      await fs.updateDoc(roomRef, { playerIds: fs.arrayUnion(uid) });
    } catch (e) {
      // Non-fatal: peers/{pid} rules permit any signed-in participant to sync live room state.
    }
  }

  let mine = {};
  let writeSeq = 0;
  let unsub = null;
  let sweepIv = null;
  let closed = false;
  let writeTimer = null;
  let writing = false;
  let pendingWrite = false;

  const flushWrite = async () => {
    if (closed) return;
    if (writing) {
      pendingWrite = true;
      return;
    }
    writing = true;
    pendingWrite = false;
    try {
      const payload = encodePeerPayload(mine, ++writeSeq, Date.now());
      await fs.setDoc(peerRef, payload);
    } catch (err) {
      console.warn('page peer setDoc error:', err);
    } finally {
      writing = false;
      if (pendingWrite && !closed) flushWrite();
    }
  };

  const hb = setInterval(() => {
    if (!closed) flushWrite();
  }, 10000);

  const onUnload = () => {
    if (!closed) {
      closed = true;
      clearInterval(hb);
      if (sweepIv) { clearInterval(sweepIv); sweepIv = null; }
      if (writeTimer) clearTimeout(writeTimer);
      try { fs.deleteDoc(peerRef); } catch (e) {}
    }
  };
  window.addEventListener('beforeunload', onUnload, { once: true });

  return {
    kind: 'firestore',
    pid,
    set(patch) {
      if (closed || !patch) return;
      mine = { ...mine };
      for (const k in patch) {
        if (patch[k] === null || patch[k] === undefined) delete mine[k];
        else mine[k] = patch[k];
      }
      if (writeTimer) clearTimeout(writeTimer);
      // Slight coalesce avoids overlapping writes when multiple netSet calls happen synchronously.
      writeTimer = setTimeout(() => {
        writeTimer = null;
        flushWrite();
      }, 15);
    },
    onPeers(cb) {
      if (unsub) unsub();
      if (sweepIv) { clearInterval(sweepIv); sweepIv = null; }
      const seenSeq = new Map();
      const lastAlive = new Map();
      const latestDocs = new Map();
      let lastEmittedKey = '';

      const emitList = (force = false) => {
        const now = Date.now();
        const list = [];
        const liveIds = [];
        for (const [id, d] of latestDocs.entries()) {
          if (id === pid || (lastAlive.has(id) && now - lastAlive.get(id) < 45000)) {
            list.push({ id, me: id === pid, d });
            liveIds.push(id);
          }
        }
        const key = liveIds.sort().join(',');
        if (force || key !== lastEmittedKey) {
          lastEmittedKey = key;
          cb(list);
        }
      };

      unsub = fs.onSnapshot(
        peersCol,
        (snap) => {
          const now = Date.now();
          const presentIds = new Set();
          snap.forEach((dSnap) => {
            const id = dSnap.id;
            const raw = dSnap.data() || {};
            const seq = raw.seq ?? raw.at ?? 0;
            presentIds.add(id);
            if (!seenSeq.has(id)) {
              seenSeq.set(id, seq);
              if (id === pid || Math.abs(now - (raw.at || 0)) < 120000) {
                lastAlive.set(id, now);
              }
            } else if (seenSeq.get(id) !== seq) {
              seenSeq.set(id, seq);
              lastAlive.set(id, now);
            }
            latestDocs.set(id, decodePeerPayload(raw));
          });
          for (const id of [...latestDocs.keys()]) {
            if (!presentIds.has(id)) {
              latestDocs.delete(id);
              seenSeq.delete(id);
              lastAlive.delete(id);
            }
          }
          emitList(true);
        },
        (err) => {
          console.warn('page peers onSnapshot error:', err);
        }
      );

      sweepIv = setInterval(() => {
        if (!closed) emitList(false);
      }, 5000);
    },
    leave() {
      if (closed) return;
      closed = true;
      clearInterval(hb);
      if (sweepIv) { clearInterval(sweepIv); sweepIv = null; }
      if (writeTimer) clearTimeout(writeTimer);
      window.removeEventListener('beforeunload', onUnload);
      if (unsub) {
        try { unsub(); } catch (e) {}
        unsub = null;
      }
      fs.deleteDoc(peerRef).catch(() => {});
    },
  };
}
