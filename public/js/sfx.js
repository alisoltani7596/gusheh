// Small game sounds, made in the browser (no sound files). One quiet master level, an
// on/off switch kept on this device, and nothing plays until the first tap on the page,
// because phones keep audio silent until then.

const KEY = "gusheh:sound";
let on = (() => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } })();
let ctx = null, master = null, noiseBuf = null;

export const soundOn = () => on;
export function setSound(v) {
  on = !!v;
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {}
  if (master) master.gain.value = on ? 0.3 : 0;
}

function unlock() {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = on ? 0.3 : 0;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") ctx.resume();
  } catch {}
}
window.addEventListener("pointerdown", unlock, { capture: true });
window.addEventListener("keydown", unlock, { capture: true });

const ready = () => on && ctx && ctx.state === "running";

function tone(freq, t, dur, { type = "sine", vol = 0.5, to = null } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(t, dur, { vol = 0.4, freq = 2000, q = 1, kind = "bandpass" } = {}) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  f.type = kind; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
}
const vary = (x, p = 0.08) => x * (1 + (Math.random() * 2 - 1) * p);

// Each sound is a small, separate cue; routine ones are the quietest.
export const sfx = {
  // picking, turning or flipping a piece: a tiny click
  tick() {
    if (!ready()) return;
    noise(ctx.currentTime, 0.03, { vol: 0.12, freq: vary(4200, 0.1), q: 4 });
  },
  // a piece set down on the board: a wooden clack, a little different every time
  place() {
    if (!ready()) return;
    const t = ctx.currentTime;
    noise(t, 0.05, { vol: 0.45, freq: vary(1400, 0.12), q: 2.5 });
    tone(vary(330, 0.06), t, 0.12, { type: "triangle", vol: 0.18, to: 220 });
    noise(t + 0.045, 0.03, { vol: 0.15, freq: vary(2600, 0.1), q: 3 });
  },
  // it's your turn
  turn() {
    if (!ready()) return;
    const t = ctx.currentTime;
    tone(587, t, 0.25, { type: "triangle", vol: 0.22 });
    tone(880, t + 0.14, 0.4, { type: "triangle", vol: 0.22 });
  },
  // a colour has no moves left
  out() {
    if (!ready()) return;
    const t = ctx.currentTime;
    tone(440, t, 0.3, { type: "triangle", vol: 0.18, to: 330 });
  },
  // the game is over and you came first
  win() {
    if (!ready()) return;
    const t = ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.13, i === 3 ? 0.9 : 0.3, { type: "triangle", vol: 0.22 }));
  },
  // the game is over and someone else came first
  end() {
    if (!ready()) return;
    const t = ctx.currentTime;
    [523, 440, 392].forEach((f, i) => tone(f, t + i * 0.16, i === 2 ? 0.7 : 0.3, { type: "triangle", vol: 0.2 }));
  },
};
