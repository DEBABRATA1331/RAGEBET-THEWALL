// Live WebRTC voice chat per online room using Firestore subcollection signaling (rooms/{code}/voice).
import { fb } from './firebase.js';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export function createVoiceSession({ roomCode, user, onChange, onError }) {
  const voiceCol = () => fb.fs.collection(fb.db, 'rooms', roomCode, 'voice');
  const voiceDoc = (id) => fb.fs.doc(fb.db, 'rooms', roomCode, 'voice', id);

  let joined = false;
  let connecting = false;
  let muted = false;
  let destroyed = false;
  let mySession = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  let localStream = null;
  let audioCtx = null;
  let meterTimer = null;
  let unsub = null;

  const activePeers = new Map(); // uid -> peer doc data
  const pairDocs = new Map();    // pairId -> pair doc data
  const conns = new Map();       // otherUid -> { sessionKey, pc, audioEl, appliedIce, makingOffer, settingRemote }
  const analysers = new Map();   // uid -> { source, analyser, data, hold }
  const speaking = new Set();    // Set<uid>

  const notify = () => {
    if (destroyed) return;
    onChange?.(getState());
  };

  function getState() {
    return {
      joined,
      connecting,
      muted,
      peerCount: activePeers.size,
      activeUids: new Set(activePeers.keys()),
      mutedUids: new Set([...activePeers.values()].filter((p) => p.muted).map((p) => p.uid)),
      speakingUids: new Set(speaking),
    };
  }

  function formatError(err) {
    const code = err?.code || err?.name || '';
    if (code === 'NotAllowedError' || code === 'PermissionDeniedError') {
      return 'Microphone permission denied. Allow mic access in your browser.';
    }
    if (code === 'NotFoundError' || code === 'DevicesNotFoundError') {
      return 'No microphone found on this device.';
    }
    if (String(code).includes('permission-denied') || String(err?.message || '').includes('permission')) {
      return 'Publish the updated firestore.rules in Firebase Console to enable voice.';
    }
    return err?.message || 'Could not start voice chat.';
  }

  function ensureAudioContext() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function attachAnalyser(uid, stream) {
    const ctx = ensureAudioContext();
    if (!ctx || !stream || !stream.getAudioTracks().length) return;
    detachAnalyser(uid);
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analysers.set(uid, { source, analyser, data: new Uint8Array(analyser.fftSize), hold: 0 });
    } catch {}
  }

  function detachAnalyser(uid) {
    const entry = analysers.get(uid);
    if (!entry) return;
    try { entry.source.disconnect(); } catch {}
    analysers.delete(uid);
    speaking.delete(uid);
  }

  function startMeter() {
    if (meterTimer) return;
    meterTimer = setInterval(() => {
      if (destroyed) return;
      let changed = false;
      for (const [uid, entry] of analysers) {
        if (uid === user.uid && (muted || !joined)) {
          if (speaking.delete(uid)) changed = true;
          entry.hold = 0;
          continue;
        }
        const peerInfo = activePeers.get(uid);
        if (uid !== user.uid && peerInfo?.muted) {
          if (speaking.delete(uid)) changed = true;
          entry.hold = 0;
          continue;
        }
        entry.analyser.getByteTimeDomainData(entry.data);
        let sum = 0;
        for (let i = 0; i < entry.data.length; i++) {
          const v = entry.data[i] - 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / entry.data.length);
        if (rms > 6.5) entry.hold = 2;
        else if (entry.hold > 0) entry.hold--;

        const isTalk = entry.hold > 0;
        if (isTalk && !speaking.has(uid)) { speaking.add(uid); changed = true; }
        else if (!isTalk && speaking.has(uid)) { speaking.delete(uid); changed = true; }
      }
      if (changed) notify();
    }, 140);
  }

  function stopMeter() {
    clearInterval(meterTimer);
    meterTimer = null;
    for (const uid of [...analysers.keys()]) detachAnalyser(uid);
    speaking.clear();
  }

  function closeConn(otherUid) {
    const c = conns.get(otherUid);
    if (!c) return;
    conns.delete(otherUid);
    detachAnalyser(otherUid);
    try { c.pc.ontrack = null; c.pc.onicecandidate = null; c.pc.close(); } catch {}
    if (c.audioEl) {
      try { c.audioEl.pause(); c.audioEl.srcObject = null; c.audioEl.remove(); } catch {}
    }
  }

  function pairInfo(otherUid, otherSession) {
    const myLow = user.uid < otherUid;
    const low = myLow ? user.uid : otherUid;
    const high = myLow ? otherUid : user.uid;
    const lowSess = myLow ? mySession : otherSession;
    const highSess = myLow ? otherSession : mySession;
    return {
      pairId: `pair_${low}_${high}`,
      isCaller: myLow,
      sessionKey: `${lowSess}_${highSess}`,
    };
  }

  async function applyIceList(entry, list) {
    if (!Array.isArray(list) || !entry.pc.remoteDescription) return;
    for (let i = entry.appliedIce; i < list.length; i++) {
      entry.appliedIce = i + 1;
      try { await entry.pc.addIceCandidate(new RTCIceCandidate(list[i])); } catch {}
    }
  }

  function createPeerConnection(otherUid, pairId, isCaller, sessionKey) {
    closeConn(otherUid);
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.style.display = 'none';
    document.body.appendChild(audioEl);

    const entry = {
      sessionKey,
      pc,
      audioEl,
      appliedIce: 0,
      makingOffer: false,
      settingRemote: false,
    };
    conns.set(otherUid, entry);

    if (localStream) {
      for (const track of localStream.getTracks()) {
        pc.addTrack(track, localStream);
      }
    }

    pc.ontrack = (ev) => {
      const stream = ev.streams?.[0] || new MediaStream([ev.track]);
      audioEl.srcObject = stream;
      audioEl.play().catch(() => {});
      attachAnalyser(otherUid, stream);
    };

    pc.onicecandidate = (ev) => {
      if (!ev.candidate || destroyed || !joined) return;
      const field = isCaller ? 'callerIce' : 'calleeIce';
      fb.fs.setDoc(
        voiceDoc(pairId),
        { kind: 'pair', sessionKey, [field]: fb.fs.arrayUnion(ev.candidate.toJSON()), updatedAt: Date.now() },
        { merge: true },
      ).catch(() => {});
    };

    return entry;
  }

  async function syncConnections() {
    if (!joined || destroyed || !localStream) return;

    // Close connections for peers no longer active
    for (const uid of [...conns.keys()]) {
      const p = activePeers.get(uid);
      if (!p || !p.active) closeConn(uid);
    }

    for (const [otherUid, other] of activePeers) {
      if (otherUid === user.uid || !other.active) continue;
      const { pairId, isCaller, sessionKey } = pairInfo(otherUid, other.session);
      const pDoc = pairDocs.get(pairId);
      let entry = conns.get(otherUid);

      if (entry && entry.sessionKey !== sessionKey) {
        closeConn(otherUid);
        entry = null;
      }

      if (isCaller) {
        if (!entry) {
          entry = createPeerConnection(otherUid, pairId, true, sessionKey);
          entry.makingOffer = true;
          try {
            const offer = await entry.pc.createOffer();
            if (destroyed || !joined || conns.get(otherUid) !== entry) continue;
            await entry.pc.setLocalDescription(offer);
            await fb.fs.setDoc(voiceDoc(pairId), {
              kind: 'pair',
              sessionKey,
              offer: { type: offer.type, sdp: offer.sdp },
              answer: null,
              callerIce: [],
              calleeIce: [],
              updatedAt: Date.now(),
            });
          } catch (e) {
            console.warn('Voice offer error:', e);
          } finally {
            entry.makingOffer = false;
          }
        } else if (pDoc && pDoc.sessionKey === sessionKey) {
          if (pDoc.answer && !entry.pc.currentRemoteDescription && !entry.settingRemote) {
            entry.settingRemote = true;
            try {
              await entry.pc.setRemoteDescription(new RTCSessionDescription(pDoc.answer));
            } catch {} finally {
              entry.settingRemote = false;
            }
          }
          await applyIceList(entry, pDoc.calleeIce);
        }
      } else {
        // Callee waits for caller's offer matching current sessionKey
        if (!pDoc || pDoc.sessionKey !== sessionKey || !pDoc.offer) continue;
        if (!entry) {
          entry = createPeerConnection(otherUid, pairId, false, sessionKey);
          entry.settingRemote = true;
          try {
            await entry.pc.setRemoteDescription(new RTCSessionDescription(pDoc.offer));
            if (destroyed || !joined || conns.get(otherUid) !== entry) continue;
            const answer = await entry.pc.createAnswer();
            await entry.pc.setLocalDescription(answer);
            await fb.fs.setDoc(voiceDoc(pairId), {
              answer: { type: answer.type, sdp: answer.sdp },
              updatedAt: Date.now(),
            }, { merge: true });
            await applyIceList(entry, pDoc.callerIce);
          } catch (e) {
            console.warn('Voice answer error:', e);
          } finally {
            entry.settingRemote = false;
          }
        } else {
          await applyIceList(entry, pDoc.callerIce);
        }
      }
    }
  }

  function startWatching(surfaceErrors = false) {
    if (unsub || !fb.ready || destroyed) return;
    unsub = fb.fs.onSnapshot(
      voiceCol(),
      (snap) => {
        activePeers.clear();
        pairDocs.clear();
        snap.forEach((d) => {
          const data = d.data();
          if (data.kind === 'peer' && data.active) activePeers.set(data.uid, data);
          else if (data.kind === 'pair') pairDocs.set(d.id, data);
        });
        notify();
        if (joined) syncConnections();
      },
      (err) => {
        if (surfaceErrors || joined) onError?.(formatError(err));
      },
    );
  }

  // Passive watch so lobby & board immediately show who is already in voice
  startWatching(false);

  async function join() {
    if (joined || connecting || destroyed) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      onError?.('Microphone requires HTTPS or localhost.');
      return;
    }
    connecting = true;
    notify();
    try {
      ensureAudioContext();
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      if (destroyed) {
        localStream.getTracks().forEach((t) => t.stop());
        localStream = null;
        return;
      }
      muted = false;
      mySession = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      await fb.fs.setDoc(voiceDoc(`peer_${user.uid}`), {
        kind: 'peer',
        uid: user.uid,
        name: user.name,
        active: true,
        muted: false,
        session: mySession,
        updatedAt: Date.now(),
      });
      joined = true;
      connecting = false;
      attachAnalyser(user.uid, localStream);
      startMeter();
      if (!unsub) startWatching(true);
      notify();
      await syncConnections();
    } catch (err) {
      connecting = false;
      joined = false;
      if (localStream) {
        localStream.getTracks().forEach((t) => t.stop());
        localStream = null;
      }
      notify();
      onError?.(formatError(err));
    }
  }

  async function toggleMute() {
    if (!joined || !localStream) return;
    muted = !muted;
    for (const track of localStream.getAudioTracks()) {
      track.enabled = !muted;
    }
    if (muted) speaking.delete(user.uid);
    notify();
    try {
      await fb.fs.setDoc(
        voiceDoc(`peer_${user.uid}`),
        { muted, updatedAt: Date.now() },
        { merge: true },
      );
    } catch {}
  }

  async function leave() {
    const wasJoined = joined;
    joined = false;
    connecting = false;
    muted = false;
    for (const uid of [...conns.keys()]) closeConn(uid);
    stopMeter();
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
    notify();
    if (wasJoined && fb.ready) {
      try {
        await fb.fs.setDoc(
          voiceDoc(`peer_${user.uid}`),
          { kind: 'peer', uid: user.uid, active: false, muted: false, updatedAt: Date.now() },
          { merge: true },
        );
      } catch {}
    }
  }

  async function toggle() {
    if (!joined) return join();
    return toggleMute();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    leave();
    if (unsub) { try { unsub(); } catch {} unsub = null; }
    if (audioCtx) { try { audioCtx.close(); } catch {} audioCtx = null; }
  }

  return { join, leave, toggleMute, toggle, getState, destroy };
}
