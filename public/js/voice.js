// Voice chat inside a game. Everyone who joins is connected to each of the others
// (at most 4 people, so at most 3 connections each). The voice goes directly between
// phones when the network allows it, otherwise through Cloudflare's relay server.
// The game server only passes the call-setup messages along.
//
// To keep relay data (and cost) as low as possible:
// - the mic is off unless the player turns it on, and nothing is sent while it is off
//   (the sender carries no track at all, not even silence);
// - it turns itself off after 20 seconds without talking;
// - voice is sent at a low bitrate, with silence suppression while the mic is on.

const STUN = [{ urls: "stun:stun.cloudflare.com:3478" }, { urls: "stun:stun.l.google.com:19302" }];

const AUTO_OFF_MS = 20000;
const MAX_BITRATE = 20000; // bits per second, plenty for speech

export const voice = {
  on: false,        // connected to the voice chat (can hear others)
  joining: false,
  mic: false,       // your voice is being sent
  error: null,      // "mic" | "mic-busy" | "mic-none" | "net" | "full"
  speaking: new Set(), // seats talking right now (yours included)
  connected: new Set(), // seats you can hear
  onchange: () => {},
  onevent: () => {}, // "auto-off" | "muted-talk" | "mic-lost" | "no-link" | "full" | "elsewhere"
};

let api = "", code = "", mySeat = null, myName = "";
let ws = null, stream = null, relay = [], keepTimer = null, retryTimer = null, levelTimer = null, ctx = null;
const peers = new Map(); // id -> { pc, seat, name, audio, analyser, queue: [] }
let localAnalyser = null, lastLoud = 0, lastMutedTalk = 0;

let relayAt = 0;
const tries = new Map(); // id -> failed attempts, so later ones go through the relay
const event = (e) => { try { voice.onevent(e); } catch {} };

// The same browser joining again (reload, phone woke up) replaces its old connection.
const DEVICE = (() => {
  const key = "voice:device:" + (new URLSearchParams(location.search).get("p") || "");
  const fresh = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  try { const v = localStorage.getItem(key) || fresh; localStorage.setItem(key, v); return v; } catch { return fresh; }
})();

const changed = () => { try { voice.onchange(); } catch {} };

export async function joinVoice(apiBase, roomCode, seat, name) {
  if (voice.on || voice.joining) return;
  api = apiBase; code = roomCode; mySeat = seat; myName = name;
  voice.joining = true; voice.error = null; changed();
  try {
    const got = await openMic();
    if (!voice.joining) { got.getTracks().forEach((t) => t.stop()); return false; } // left meanwhile
    useMic(got);
  } catch (e) {
    voice.joining = false; voice.error = micError(e); changed();
    return false;
  }
  await refreshRelay();
  if (!voice.joining) return false;
  voice.on = true; voice.joining = false;
  openSocket();
  setMic(true);
  levelTimer = setInterval(updateLevels, 150);
  changed();
  return true;
}

const openMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
const micError = (e) => (e && e.name === "NotReadableError" ? "mic-busy" : e && e.name === "NotFoundError" ? "mic-none" : "mic");

function useMic(s) {
  if (stream) stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  stream = s;
  // The phone took the mic away (a call, a headset unplugged): say so instead of looking on.
  const track = s.getAudioTracks()[0];
  if (track) track.onended = () => { if (stream === s && voice.mic) { setMic(false); event("mic-lost"); } };
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    wake(); // not awaited: when the browser refuses, this never finishes
    localAnalyser = analyse(s);
  } catch {}
}

// Browsers may hold sound back until a tap: try again on every tap and on return to the page.
function wake() {
  if (ctx && ctx.state !== "running" && ctx.state !== "closed") ctx.resume().catch(() => {});
  for (const p of peers.values()) if (p.audio && p.audio.paused) p.audio.play().catch(() => {});
}
window.addEventListener("pointerdown", wake, { capture: true });
document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });

// Relay passwords last 3 hours; without them many networks cannot connect at all.
async function refreshRelay() {
  if (relay.length && Date.now() - relayAt < 2 * 3600 * 1000) return;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 6000);
  try {
    const r = await fetch(`${api}/api/voice/${code}/ice`, { cache: "no-store", signal: stop.signal });
    const got = (await r.json()).iceServers || [];
    if (got.length) { relay = got; relayAt = Date.now(); }
  } catch {} finally { clearTimeout(timer); }
}

export function leaveVoice() {
  voice.on = false; voice.joining = false;
  clearInterval(keepTimer); clearTimeout(retryTimer); clearInterval(levelTimer);
  if (ws) { ws.onclose = null; try { ws.close(); } catch {} ws = null; }
  for (const id of [...peers.keys()]) dropPeer(id);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null; localAnalyser = null; voice.mic = false; tries.clear();
  voice.speaking.clear(); voice.connected.clear();
  changed();
}

// Mic on: your voice goes to everyone. Off: nothing is sent, but you still hear the others,
// and the mic keeps listening on the phone only, to tell you when you talk while it is off.
export async function setMic(on) {
  const old = stream && stream.getAudioTracks()[0];
  if (on && stream && (!old || old.readyState === "ended" || old.muted)) {
    // The mic died since it was opened: open it again.
    try {
      const got = await openMic();
      if (!voice.on) { got.getTracks().forEach((t) => t.stop()); return false; }
      useMic(got);
    } catch (e) { voice.mic = false; voice.error = micError(e); changed(); return false; }
  }
  voice.mic = !!on && !!stream;
  lastLoud = Date.now();
  const track = voice.mic ? stream.getAudioTracks()[0] : null;
  for (const p of peers.values()) if (p.sender) p.sender.replaceTrack(track).catch(() => {});
  changed();
  return true;
}

function send(msg) { try { ws && ws.readyState === 1 && ws.send(JSON.stringify(msg)); } catch {} }

function openSocket() {
  const url = `${api.replace(/^http/, "ws")}/api/voice/${code}?mesh=1&seat=${mySeat}&name=${encodeURIComponent(myName)}&device=${DEVICE}`;
  ws = new WebSocket(url);
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.error === "full") { leaveVoice(); voice.error = "full"; event("full"); return; }
    if (m.type === "hello") {
      // Newcomers call everyone already there; those people answer.
      for (const p of m.peers) makePeer(p, true);
    } else if (m.type === "peer-joined") {
      makePeer(m.peer, false);
    } else if (m.type === "peer-left") {
      tries.delete(m.id);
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
  ws.onclose = (ev) => {
    // Joined from another tab of this browser: that one has the call now.
    if (ev.code === 4001) { if (voice.on) { leaveVoice(); event("elsewhere"); } return; }
    // Lost the setup connection: calls already running keep going; reconnect to keep
    // hearing people who join later.
    clearInterval(keepTimer);
    if (!voice.on) return;
    for (const id of [...peers.keys()]) dropPeer(id);
    voice.error = "net"; changed();
    retryTimer = setTimeout(async () => { await refreshRelay(); if (voice.on) openSocket(); }, 3000);
  };
  clearInterval(keepTimer);
  keepTimer = setInterval(() => send({ type: "ping" }), 20000);
}

function makePeer(info, offerer) {
  if (peers.has(info.id)) dropPeer(info.id);
  const failed = tries.get(info.id) || 0;
  const pc = new RTCPeerConnection({ iceServers: STUN.concat(relay), iceTransportPolicy: failed && relay.length ? "relay" : "all" });
  const p = { pc, seat: info.seat, name: info.name, audio: null, analyser: null, queue: [], offerer };
  peers.set(info.id, p);
  // Only the caller adds the audio line. The one answering must use the line that arrives in
  // the offer (see onSdp): adding its own leaves the offered one receive-only, so the caller
  // would hear nothing.
  if (stream && offerer) {
    p.sender = pc.addTransceiver("audio", { direction: "sendrecv", streams: [stream] }).sender;
    p.sender.replaceTrack(voice.mic ? stream.getAudioTracks()[0] : null).catch(() => {});
  }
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
  // Could not connect: the caller tries again from scratch, through the relay.
  const retry = async () => {
    if (p.gaveUp || peers.get(info.id) !== p) return;
    p.gaveUp = true;
    const n = failed + 1;
    tries.set(info.id, n);
    if (n === 2) event("no-link");
    await refreshRelay();
    if (offerer) setTimeout(() => voice.on && peers.get(info.id) === p && makePeer(info, true), Math.min(1000 * n, 10000));
  };
  p.timer = setTimeout(() => { if (pc.connectionState !== "connected") retry(); }, 20000);
  pc.onconnectionstatechange = () => {
    const st = pc.connectionState;
    if (st === "connected") { clearTimeout(p.timer); tries.delete(info.id); voice.connected.add(p.seat); limitBitrate(p.sender); }
    else voice.connected.delete(p.seat);
    if (st === "failed") retry();
    changed();
  };
  if (offerer) {
    pc.createOffer()
      .then((o) => pc.setLocalDescription({ type: o.type, sdp: lowBitrate(o.sdp) }))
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
      const line = p.pc.getTransceivers()[0];
      if (line && stream) {
        line.direction = "sendrecv";
        p.sender = line.sender;
        await p.sender.replaceTrack(voice.mic ? stream.getAudioTracks()[0] : null);
      }
      const a = await p.pc.createAnswer();
      await p.pc.setLocalDescription({ type: a.type, sdp: lowBitrate(a.sdp) });
      send({ type: "sdp", to: from, sdp: p.pc.localDescription });
    }
  } catch {}
}

function dropPeer(id) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  clearTimeout(p.timer);
  try { p.pc.close(); } catch {}
  if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
  voice.connected.delete(p.seat); voice.speaking.delete(p.seat);
  changed();
}

// Ask for a low speech bitrate and silence suppression (DTX) in the call setup.
function lowBitrate(sdp) {
  const m = sdp.match(/a=rtpmap:(\d+) opus\/48000/i);
  if (!m) return sdp;
  const pt = m[1];
  return sdp.replace(new RegExp(`a=fmtp:${pt} ([^\r\n]*)`), (line, params) =>
    `a=fmtp:${pt} ${params.replace(/;?(maxaveragebitrate|usedtx)=\d+/g, "")};maxaveragebitrate=${MAX_BITRATE};usedtx=1`);
}
function limitBitrate(sender) {
  if (!sender || !sender.getParameters) return;
  try {
    const params = sender.getParameters();
    if (!params.encodings || !params.encodings.length) params.encodings = [{}];
    params.encodings[0].maxBitrate = MAX_BITRATE;
    sender.setParameters(params).catch(() => {});
  } catch {}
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
function loud(a, min = 14) {
  if (!a) return false;
  a.an.getByteTimeDomainData(a.buf);
  let m = 0;
  for (let i = 0; i < a.buf.length; i++) m = Math.max(m, Math.abs(a.buf[i] - 128));
  return m > min;
}
function updateLevels() {
  const now = new Set(), t = Date.now();
  const talking = loud(localAnalyser);
  // Quiet mics count as talking too, and when the level cannot be measured the mic stays on.
  if (loud(localAnalyser, 5) || !localAnalyser || ctx.state !== "running") lastLoud = t;
  if (talking) {
    if (voice.mic) now.add(mySeat);
    else if (t - lastMutedTalk > 8000) { lastMutedTalk = t; try { voice.onevent("muted-talk"); } catch {} }
  }
  if (voice.mic && t - lastLoud > AUTO_OFF_MS) { setMic(false); try { voice.onevent("auto-off"); } catch {} }
  for (const p of peers.values()) if (p.seat !== null && loud(p.analyser)) now.add(p.seat);
  const same = now.size === voice.speaking.size && [...now].every((x) => voice.speaking.has(x));
  if (!same) { voice.speaking = now; changed(); }
}
