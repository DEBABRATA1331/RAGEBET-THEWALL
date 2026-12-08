// WebRTC mesh Voice Chat for RAGE Page online rooms (Firestore signaling or BroadcastChannel local fallback).
import { fb } from '../js/firebase.js';

const ICE_CFG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

export function createVoiceMesh({ kind, code, myPid, onState, onSpeaking, onError }) {
  let localStream = null;
  let joined = false;
  let muted = false;
  let closed = false;
  let audioCtx = null;
  let localAnalyser = null;
  let sigUnsub = null;
  let sigBc = null;
  let speakIv = null;
  let activeRemotePids = new Set();

  const pcs = new Map(); // remotePid -> { pc, audioEl, analyser, pendingIce, remoteDescSet }
  const localMutedPeers = new Set();

  const emitState = () => {
    if (typeof onState === 'function') {
      onState({ joined, muted, peerCount: pcs.size });
    }
  };

  const ensureAudioCtx = () => {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch {
      audioCtx = null;
    }
    return audioCtx;
  };

  const makeAnalyser = (stream) => {
    const ctx = ensureAudioCtx();
    if (!ctx || !stream) return null;
    try {
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      return analyser;
    } catch {
      return null;
    }
  };

  const rmsOf = (analyser) => {
    if (!analyser) return 0;
    const buf = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / buf.length);
  };

  const sendSignal = async (to, type, data) => {
    if (closed || !to || !myPid) return;
    if (kind === 'local' && sigBc) {
      sigBc.postMessage({ from: myPid, to, type, data });
      return;
    }
    if (kind === 'firestore' && fb.ready && fb.db && fb.fs) {
      try {
        const fs = fb.fs;
        const col = fs.collection(fb.db, 'pageRooms', code, 'signals');
        await fs.addDoc(col, {
          from: myPid,
          to,
          type,
          data: JSON.parse(JSON.stringify(data)),
          at: Date.now(),
        });
      } catch (err) {
        console.warn('voice sendSignal error:', err);
      }
    }
  };

  const cleanupPeer = (remotePid) => {
    const entry = pcs.get(remotePid);
    if (!entry) return;
    pcs.delete(remotePid);
    try { entry.pc.close(); } catch {}
    if (entry.audioEl) {
      try { entry.audioEl.srcObject = null; } catch {}
      try { entry.audioEl.remove(); } catch {}
    }
    emitState();
  };

  const createPeerEntry = (remotePid) => {
    const existing = pcs.get(remotePid);
    if (existing) return existing;

    const pc = new RTCPeerConnection(ICE_CFG);
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.muted = localMutedPeers.has(remotePid);
    document.body.appendChild(audioEl);

    const entry = {
      pc,
      audioEl,
      analyser: null,
      pendingIce: [],
      remoteDescSet: false,
    };
    pcs.set(remotePid, entry);

    if (localStream) {
      for (const track of localStream.getTracks()) {
        pc.addTrack(track, localStream);
      }
    }

    pc.onicecandidate = (e) => {
      if (e.candidate && !closed) {
        sendSignal(remotePid, 'ice', e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams?.[0] || new MediaStream([e.track]);
      entry.audioEl.srcObject = stream;
      entry.audioEl.muted = localMutedPeers.has(remotePid);
      entry.audioEl.play().catch(() => {});
      entry.analyser = makeAnalyser(stream);
    };

    pc.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(pc.connectionState)) {
        cleanupPeer(remotePid);
      }
    };

    emitState();
    return entry;
  };

  const flushIce = async (entry) => {
    if (!entry.remoteDescSet || !entry.pendingIce.length) return;
    const queue = entry.pendingIce.splice(0, entry.pendingIce.length);
    for (const c of queue) {
      try { await entry.pc.addIceCandidate(new RTCIceCandidate(c)); } catch {}
    }
  };

  const handleSignal = async (msg) => {
    if (closed || !joined || !msg || msg.to !== myPid || !msg.from || msg.from === myPid) return;
    const remotePid = msg.from;
    try {
      if (msg.type === 'offer') {
        const entry = createPeerEntry(remotePid);
        await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.data));
        entry.remoteDescSet = true;
        await flushIce(entry);
        const ans = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(ans);
        await sendSignal(remotePid, 'answer', entry.pc.localDescription.toJSON ? entry.pc.localDescription.toJSON() : entry.pc.localDescription);
      } else if (msg.type === 'answer') {
        const entry = pcs.get(remotePid);
        if (!entry || entry.pc.signalingState === 'stable') return;
        await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.data));
        entry.remoteDescSet = true;
        await flushIce(entry);
      } else if (msg.type === 'ice') {
        const entry = pcs.get(remotePid) || createPeerEntry(remotePid);
        if (entry.remoteDescSet) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(msg.data)).catch(() => {});
        } else {
          entry.pendingIce.push(msg.data);
        }
      }
    } catch (err) {
      console.warn('voice handleSignal error:', err);
    }
  };

  const startSignaling = () => {
    if (kind === 'local' && !sigBc) {
      sigBc = new BroadcastChannel('rpage-voice-' + code);
      sigBc.onmessage = (e) => handleSignal(e.data);
    } else if (kind === 'firestore' && !sigUnsub && fb.ready && fb.db && fb.fs) {
      const fs = fb.fs;
      const q = fs.query(
        fs.collection(fb.db, 'pageRooms', code, 'signals'),
        fs.where('to', '==', myPid)
      );
      sigUnsub = fs.onSnapshot(
        q,
        (snap) => {
          snap.docChanges().forEach((chg) => {
            if (chg.type !== 'added') return;
            const d = chg.doc.data();
            fs.deleteDoc(chg.doc.ref).catch(() => {});
            handleSignal(d);
          });
        },
        (err) => console.warn('voice signals snapshot error:', err)
      );
    }
  };

  const connectMissingPeers = async () => {
    if (closed || !joined) return;
    for (const remotePid of activeRemotePids) {
      if (!remotePid || remotePid === myPid || pcs.has(remotePid)) continue;
      const entry = createPeerEntry(remotePid);
      if (myPid < remotePid) {
        try {
          const offer = await entry.pc.createOffer();
          await entry.pc.setLocalDescription(offer);
          await sendSignal(remotePid, 'offer', entry.pc.localDescription.toJSON ? entry.pc.localDescription.toJSON() : entry.pc.localDescription);
        } catch (err) {
          console.warn('voice createOffer error:', err);
        }
      }
    }
  };

  const startSpeakingDetector = () => {
    if (speakIv) return;
    let lastKey = '';
    speakIv = setInterval(() => {
      if (closed || typeof onSpeaking !== 'function') return;
      const spk = new Set();
      if (joined && !muted && rmsOf(localAnalyser) > 0.032) {
        spk.add(myPid);
      }
      for (const [rpid, entry] of pcs.entries()) {
        if (!localMutedPeers.has(rpid) && rmsOf(entry.analyser) > 0.032) {
          spk.add(rpid);
        }
      }
      const key = [...spk].sort().join(',');
      if (key !== lastKey) {
        lastKey = key;
        onSpeaking(spk);
      }
    }, 120);
  };

  async function join() {
    if (closed || joined) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (typeof onError === 'function') onError('Voice chat requires HTTPS and microphone support');
      return false;
    }
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      muted = false;
      joined = true;
      localAnalyser = makeAnalyser(localStream);
      startSignaling();
      startSpeakingDetector();
      emitState();
      await connectMissingPeers();
      return true;
    } catch (err) {
      if (typeof onError === 'function') onError('Microphone permission denied');
      return false;
    }
  }

  function toggleMute() {
    if (!joined || !localStream) return muted;
    muted = !muted;
    for (const track of localStream.getAudioTracks()) {
      track.enabled = !muted;
    }
    emitState();
    return muted;
  }

  function syncPeers(remoteVoicePids = []) {
    activeRemotePids = new Set((remoteVoicePids || []).filter((pid) => pid && pid !== myPid));
    for (const existingPid of [...pcs.keys()]) {
      if (!activeRemotePids.has(existingPid)) cleanupPeer(existingPid);
    }
    if (joined) connectMissingPeers();
  }

  function toggleMutePeer(pid) {
    if (!pid || pid === myPid) return false;
    const nowMuted = !localMutedPeers.has(pid);
    if (nowMuted) localMutedPeers.add(pid);
    else localMutedPeers.delete(pid);
    const entry = pcs.get(pid);
    if (entry?.audioEl) entry.audioEl.muted = nowMuted;
    return nowMuted;
  }

  function isPeerMuted(pid) {
    return localMutedPeers.has(pid);
  }

  function resumeAudio() {
    ensureAudioCtx();
    for (const entry of pcs.values()) {
      if (entry?.audioEl) entry.audioEl.play().catch(() => {});
    }
  }

  function leave() {
    if (closed) return;
    closed = true;
    joined = false;
    muted = false;
    if (speakIv) { clearInterval(speakIv); speakIv = null; }
    if (sigUnsub) { try { sigUnsub(); } catch {} sigUnsub = null; }
    if (sigBc) { try { sigBc.close(); } catch {} sigBc = null; }
    for (const rpid of [...pcs.keys()]) cleanupPeer(rpid);
    if (localStream) {
      for (const track of localStream.getTracks()) { try { track.stop(); } catch {} }
      localStream = null;
    }
    localAnalyser = null;
    if (typeof onSpeaking === 'function') onSpeaking(new Set());
    emitState();
  }

  function getState() {
    return { joined, muted, peerCount: pcs.size };
  }

  return { join, toggleMute, syncPeers, toggleMutePeer, isPeerMuted, resumeAudio, leave, getState };
}
