// Voice chat inside a game. Everyone who joins is connected to each of the others
// (at most 4 people, so at most 3 connections each). The voice goes directly between
// phones when the network allows it, otherwise through Cloudflare's relay server.
// The game server only passes the call-setup messages along.

const STUN = [{ urls: "stun:stun.cloudflare.com:3478" }, { urls: "stun:stun.l.google.com:19302" }];

export const voice = {
  on: false,        // in the voice chat
  joining: false,
  muted: false,
  error: null,      // "mic" | "net" | "full"
  speaking: new Set(), // seats talking right now (yours included)
  connected: new Set(), // seats you can hear
  onchange: () => {},
};

let api = "", code = "", mySeat = null, myName = "";
let ws = null, stream = null, relay = [], keepTimer = null, retryTimer = null, levelTimer = null, ctx = null;
const peers = new Map(); // id -> { pc, seat, name, audio, analyser, queue: [] }
let localAnalyser = null;

const changed = () => { try { voice.onchange(); } catch {} };

export async function joinVoice(apiBase, roomCode, seat, name) {
  if (voice.on || voice.joining) return;
  api = apiBase; code = roomCode; mySeat = seat; myName = name;
  voice.joining = true; voice.error = null; changed();
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    voice.joining = false; voice.error = "mic"; changed();
    return false;
  }
  try {
    // An AudioContext must start inside the tap that joined, or phones keep it silent.
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") await ctx.resume();
    localAnalyser = analyse(stream);
  } catch {}
  try {
    const r = await fetch(`${api}/api/voice/${code}/ice`, { cache: "no-store" });
    relay = (await r.json()).iceServers || [];
  } catch { relay = []; }
  voice.on = true; voice.joining = false; voice.muted = false;
  openSocket();
  levelTimer = setInterval(updateLevels, 150);
  changed();
  return true;
}

export function leaveVoice() {
  voice.on = false; voice.joining = false;
  clearInterval(keepTimer); clearTimeout(retryTimer); clearInterval(levelTimer);
  if (ws) { ws.onclose = null; try { ws.close(); } catch {} ws = null; }
  for (const id of [...peers.keys()]) dropPeer(id);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null; localAnalyser = null;
  voice.speaking.clear(); voice.connected.clear();
  changed();
}

export function setMuted(m) {
  voice.muted = m;
  if (stream) stream.getAudioTracks().forEach((t) => (t.enabled = !m));
  changed();
}

function send(msg) { try { ws && ws.readyState === 1 && ws.send(JSON.stringify(msg)); } catch {} }

function openSocket() {
  const url = `${api.replace(/^http/, "ws")}/api/voice/${code}?mesh=1&seat=${mySeat}&name=${encodeURIComponent(myName)}`;
  ws = new WebSocket(url);
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.error === "full") { voice.error = "full"; leaveVoice(); return; }
    if (m.type === "hello") {
      // Newcomers call everyone already there; those people answer.
      for (const p of m.peers) makePeer(p, true);
    } else if (m.type === "peer-joined") {
      makePeer(m.peer, false);
    } else if (m.type === "peer-left") {
      dropPeer(m.id);
    } else if (m.type === "sdp") {
      onSdp(m.from, m.sdp);
    } else if (m.type === "ice") {
      const p = peers.get(m.from);
      if (!p) return;
      if (p.pc.remoteDescription) p.pc.addIceCandidate(m.c).catch(() => {});
      else p.queue.push(m.c);
    }
  };
  ws.onopen = () => { voice.error = null; changed(); };
  ws.onclose = () => {
    // Lost the setup connection: calls already running keep going; reconnect to keep
    // hearing people who join later.
    clearInterval(keepTimer);
    if (!voice.on) return;
    for (const id of [...peers.keys()]) dropPeer(id);
    voice.error = "net"; changed();
    retryTimer = setTimeout(() => voice.on && openSocket(), 3000);
  };
  clearInterval(keepTimer);
  keepTimer = setInterval(() => send({ type: "ping" }), 20000);
}

function makePeer(info, offerer) {
  if (peers.has(info.id)) dropPeer(info.id);
  const pc = new RTCPeerConnection({ iceServers: STUN.concat(relay) });
  const p = { pc, seat: info.seat, name: info.name, audio: null, analyser: null, queue: [], offerer };
  peers.set(info.id, p);
  if (stream) stream.getTracks().forEach((t) => pc.addTrack(t, stream));
  pc.onicecandidate = (e) => { if (e.candidate) send({ type: "ice", to: info.id, c: e.candidate }); };
  pc.ontrack = (e) => {
    const s = e.streams[0] || new MediaStream([e.track]);
    if (!p.audio) {
      p.audio = document.createElement("audio");
      p.audio.autoplay = true; p.audio.setAttribute("playsinline", "");
      document.body.appendChild(p.audio);
    }
    p.audio.srcObject = s;
    p.audio.play().catch(() => {});
    p.analyser = analyse(s);
  };
  pc.onconnectionstatechange = () => {
    const st = pc.connectionState;
    if (st === "connected") voice.connected.add(p.seat);
    else voice.connected.delete(p.seat);
    // A connection that broke: the caller tries again from scratch.
    if (st === "failed" && offerer && peers.get(info.id) === p) setTimeout(() => voice.on && makePeer(info, true), 1000);
    changed();
  };
  if (offerer) {
    pc.createOffer()
      .then((o) => pc.setLocalDescription(o))
      .then(() => send({ type: "sdp", to: info.id, sdp: pc.localDescription }))
      .catch(() => {});
  }
  return p;
}

async function onSdp(from, sdp) {
  let p = peers.get(from);
  // A new offer means the other side is (re)starting the call: start from a fresh connection.
  if (!p || (sdp.type === "offer" && p.pc.signalingState !== "stable") || (sdp.type === "offer" && p.pc.remoteDescription)) {
    p = makePeer({ id: from, seat: p ? p.seat : null, name: p ? p.name : "" }, false);
  }
  try {
    await p.pc.setRemoteDescription(sdp);
    for (const c of p.queue) p.pc.addIceCandidate(c).catch(() => {});
    p.queue = [];
    if (sdp.type === "offer") {
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      send({ type: "sdp", to: from, sdp: p.pc.localDescription });
    }
  } catch {}
}

function dropPeer(id) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  try { p.pc.close(); } catch {}
  if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
  voice.connected.delete(p.seat); voice.speaking.delete(p.seat);
  changed();
}

function analyse(s) {
  if (!ctx) return null;
  try {
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    ctx.createMediaStreamSource(s).connect(an);
    return { an, buf: new Uint8Array(an.fftSize) };
  } catch { return null; }
}
function loud(a) {
  if (!a) return false;
  a.an.getByteTimeDomainData(a.buf);
  let m = 0;
  for (let i = 0; i < a.buf.length; i++) m = Math.max(m, Math.abs(a.buf[i] - 128));
  return m > 14;
}
function updateLevels() {
  const now = new Set();
  if (!voice.muted && loud(localAnalyser)) now.add(mySeat);
  for (const p of peers.values()) if (p.seat !== null && loud(p.analyser)) now.add(p.seat);
  const same = now.size === voice.speaking.size && [...now].every((x) => voice.speaking.has(x));
  if (!same) { voice.speaking = now; changed(); }
}
