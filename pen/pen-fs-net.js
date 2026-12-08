// Firestore + Google Auth adapter for RAGE Pen online play & RageBeat shared streak.
import { isConfigured, fb, initFirebase, signInWithGoogle } from '../js/firebase.js';
import { recordSideGameResult } from '../js/sidegames.js';

let currentUser = null;
let bootPromise = null;

export function isFirebaseConfigured() {
  return isConfigured;
}

export function getPenUser() {
  return currentUser;
}

export function bootRageBeatPen(onUser) {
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

export async function ensurePenSignIn() {
  await bootRageBeatPen();
  if (!isConfigured || !fb.ready) return null;
  if (currentUser) return currentUser;
  await signInWithGoogle();
  if (!currentUser && fb.auth?.currentUser) {
    const u = fb.auth.currentUser;
    currentUser = { uid: u.uid, name: u.displayName || 'Player', photo: u.photoURL || '', email: u.email || '' };
  }
  return currentUser;
}

export async function recordPenResult(humanWon, onceKey) {
  await bootRageBeatPen();
  if (!currentUser) return null;
  return recordSideGameResult(currentUser, {
    gameId: 'pen',
    won: !!humanWon,
    once: onceKey || null,
  });
}

function getTabId() {
  try {
    let tid = sessionStorage.getItem('ragepen.tab');
    if (!tid) {
      tid = Math.random().toString(36).slice(2, 8);
      sessionStorage.setItem('ragepen.tab', tid);
    }
    return tid;
  } catch (e) {
    return Math.random().toString(36).slice(2, 8);
  }
}

export async function createFirestorePeerTransport(code, asHost) {
  await bootRageBeatPen();
  if (!isConfigured || !fb.ready || !fb.db || !fb.fs) return null;
  const authUser = fb.auth?.currentUser;
  if (!authUser) throw new Error('SIGN_IN_REQUIRED');

  const fs = fb.fs;
  const db = fb.db;
  const uid = authUser.uid;
  const pid = `${uid}_${getTabId()}`;
  const roomRef = fs.doc(db, 'penRooms', code);
  const peersCol = fs.collection(db, 'penRooms', code, 'peers');
  const peerRef = fs.doc(db, 'penRooms', code, 'peers', pid);

  // Ensure parent penRooms/{code} doc exists for host so cleanupOldPenRooms can sweep it after 24h.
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
  let unsub = null;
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
      const payload = JSON.parse(JSON.stringify({ ...mine, at: Date.now() }));
      await fs.setDoc(peerRef, payload);
    } catch (err) {
      console.warn('pen peer setDoc error:', err);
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
      if (writeTimer) clearTimeout(writeTimer);
      try { fs.deleteDoc(peerRef); } catch (e) {}
    }
  };
  window.addEventListener('beforeunload', onUnload, { once: true });

  return {
    kind: 'firestore',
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
      unsub = fs.onSnapshot(
        peersCol,
        (snap) => {
          const now = Date.now();
          const list = [];
          snap.forEach((dSnap) => {
            const d = dSnap.data() || {};
            if (dSnap.id === pid || now - (d.at || 0) < 45000) {
              list.push({ id: dSnap.id, me: dSnap.id === pid, d });
            }
          });
          cb(list);
        },
        (err) => {
          console.warn('pen peers onSnapshot error:', err);
        }
      );
    },
    leave() {
      if (closed) return;
      closed = true;
      clearInterval(hb);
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
