import * as R from "./rules.js";
import { T, LANG, digits, langSwitchHTML, wireLangSwitch } from "./i18n.js?v=19";
import { voice, joinVoice, leaveVoice, setMic } from "./voice.js?v=14";
import { sfx, soundOn, setSound } from "./sfx.js?v=1";

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------
// On GitHub Pages there is no backend: talk to the Cloudflare Worker instead.
const API = /github\.io$/.test(location.hostname) ? "https://gusheh.alisoltani75.workers.dev" : location.origin;
// ?p=2 keeps a separate identity per tab (for testing several players on one computer).
const PROFILE = new URLSearchParams(location.search).get("p") || "";
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem("gusheh:" + k + (PROFILE ? ":" + PROFILE : ""))); } catch { return null; } },
  set(k, v) { try { localStorage.setItem("gusheh:" + k + (PROFILE ? ":" + PROFILE : ""), JSON.stringify(v)); } catch {} },
};

const ROT_ICON = `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 3v5h-5"/></svg>`;
const mag = (minus) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/><path d="M7.5 10.5h6"/>${minus ? "" : `<path d="M10.5 7.5v6"/>`}</svg>`;
const ZOOM_IN_ICON = mag(false), ZOOM_OUT_ICON = mag(true);
const COLOR_NAMES = T.colors;
const ERRORS = T.err;
const errText = (e) => ERRORS[e] || T.errGeneric;

const fa = digits;
document.documentElement.lang = LANG;
document.documentElement.dir = LANG === "fa" ? "rtl" : "ltr";
document.title = T.appName;
// Bots are named "ربات ۱" by the server; show them in the reader's language.
const pname = (p) => {
  if (!p) return "؟";
  if (!p.bot) return p.name;
  const m = /([0-9۰-۹])\s*$/.exec(p.name || "");
  return m ? T.botName("۰۱۲۳۴۵۶۷۸۹".indexOf(m[1]) >= 0 ? "۰۱۲۳۴۵۶۷۸۹".indexOf(m[1]) : +m[1]) : T.bot;
};
const num = (n) => `<bdi class="num">${n < 0 ? "−" + fa(-n) : fa(n)}</bdi>`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (s, el = document) => el.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const app = $("#app");

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------
async function api(path, opts = {}, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(API + path, { cache: "no-store", ...opts });
      return await res.json();
    } catch (e) {
      if (i >= tries - 1) return { error: "network" };
      await sleep(700 * (i + 1));
    }
  }
}
// text/plain keeps cross-origin POSTs "simple" (no extra preflight round trip on slow links).
const post = (code, body) =>
  api(`/api/rooms/${code}/action`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ ...body, token: S.token }) });

// Live connection: WebSocket first, HTTP polling whenever it is down. Both can run; latest version wins.
const conn = { ws: null, mode: "connecting", pollTimer: 0, wsTimer: 0, retry: 0, lastMsg: 0, hb: 0, code: null };

function connect(code) {
  disconnect();
  conn.code = code;
  conn.retry = 0;
  openWS();
  schedulePoll(0);
  conn.hb = setInterval(() => {
    const ws = conn.ws;
    if (ws && ws.readyState === 1) {
      try { ws.send("ping"); } catch {}
      if (Date.now() - conn.lastMsg > 50000) ws.close();
    }
  }, 20000);
}
function disconnect() {
  clearTimeout(conn.pollTimer); clearTimeout(conn.wsTimer); clearInterval(conn.hb);
  if (conn.ws) { const ws = conn.ws; conn.ws = null; try { ws.close(); } catch {} }
  conn.code = null;
}
function openWS() {
  clearTimeout(conn.wsTimer);
  // ?nows=1 forces HTTP polling (to test the fallback).
  if (!window.WebSocket || !conn.code || new URLSearchParams(location.search).has("nows")) return wsFailed();
  if (conn.ws && conn.ws.readyState <= 1) return;
  let ws;
  try {
    ws = new WebSocket(API.replace(/^http/, "ws") + `/api/rooms/${conn.code}/ws?token=${encodeURIComponent(S.token || "")}`);
  } catch { return wsFailed(); }
  conn.ws = ws;
  const openTimer = setTimeout(() => { if (ws.readyState !== 1) try { ws.close(); } catch {} }, 10000);
  ws.onopen = () => { clearTimeout(openTimer); conn.retry = 0; conn.lastMsg = Date.now(); setMode("live"); };
  ws.onmessage = (e) => {
    conn.lastMsg = Date.now();
    if (e.data === "pong") return;
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === "state") setState(m.state);
  };
  ws.onclose = () => { clearTimeout(openTimer); if (conn.ws !== ws) return; conn.ws = null; wsFailed(); };
}
function wsFailed() {
  if (!conn.code) return;
  if (conn.mode === "live") setMode("poll");
  schedulePoll(0);
  const delay = Math.min(30000, 2000 * 2 ** conn.retry++);
  conn.wsTimer = setTimeout(openWS, delay);
}
function schedulePoll(ms) { clearTimeout(conn.pollTimer); conn.pollTimer = setTimeout(poll, ms); }
async function poll() {
  const code = conn.code;
  if (!code) return;
  const live = conn.ws && conn.ws.readyState === 1;
  if (live) return schedulePoll(30000); // safety net only
  const s = await api(`/api/rooms/${code}/state?token=${encodeURIComponent(S.token || "")}`, {}, 1);
  if (code !== conn.code) return;
  if (s.error === "network") setMode("offline");
  else if (s.error) { S.error = s.error; render(); return; }
  else { if (!(conn.ws && conn.ws.readyState === 1)) setMode("poll"); setState(s); }
  schedulePoll(document.hidden ? 10000 : conn.mode === "offline" ? 4000 : 3000);
}
function setMode(m) { if (conn.mode !== m) { conn.mode = m; renderNet(); } }
document.addEventListener("visibilitychange", () => { if (!document.hidden && conn.code) { schedulePoll(0); openWS(); } });
window.addEventListener("online", () => { if (conn.code) { schedulePoll(0); conn.retry = 0; openWS(); } });

// ---------------------------------------------------------------------------
// App state
// ---------------------------------------------------------------------------
const S = {
  code: null, token: null, state: null, error: null, watching: false,
  sel: null,           // {piece, orient}
  pos: null,           // {row, col} of the preview
  anchor: null, options: [], optIdx: 0,
  trayColor: null, sending: false, note: null, noteKind: "", lastLogKey: "", lastMoveNo: -1,
};

function resetSelection() { S.sel = null; S.pos = null; S.anchor = null; S.options = []; S.optIdx = 0; }

function setState(s) {
  if (!s || s.code !== S.code) return;
  const prev = S.state;
  if (prev && s.version < prev.version) return; // older than what we have
  S.state = s;
  S.error = null;
  syncVoicePresence(prev, s);
  const g = s.game;
  if (g) {
    if (g.moveNo !== S.lastMoveNo) {
      if (S.lastMoveNo !== -1 && !S.sending) resetSelection();
      // Announce colors that ran out of moves.
      const logKey = JSON.stringify(g.log);
      if (S.lastLogKey && logKey !== S.lastLogKey && g.log.length) {
        const e = g.log[g.log.length - 1];
        if (e.type === "out" && !g.over) { note(T.colorOut(COLOR_NAMES[e.color]), ""); setTimeout(sfx.out, 350); }
      }
      // A piece just landed: let it drop in, with a clack, and float the points it earned.
      const pg = prev && prev.game;
      if (pg && g.lastMove && (!pg.lastMove || pg.lastMove.moveNo !== g.lastMove.moveNo) && (prev.round || 1) === (s.round || 1)) {
        S.dropAt = Date.now();
        sfx.place();
        S.gains = { v: g.scores.map((v, i) => v - (pg.scores[i] ?? v)), at: Date.now() };
        if (g.over && !pg.over) {
          const best = Math.max(...g.scores);
          setTimeout(s.you !== null && g.scores[s.you] === best ? sfx.win : sfx.end, 450);
        }
      }
      S.lastLogKey = logKey;
      const wasMine = prev && prev.game && !prev.game.over && prev.game.controller === prev.you;
      if (myTurn() && !wasMine && S.lastMoveNo !== -1) { try { navigator.vibrate && navigator.vibrate([120, 80, 120]); } catch {} setTimeout(sfx.turn, 500); }
      S.lastMoveNo = g.moveNo;
    }
  }
  document.title = myTurn() ? T.titleTurn : T.appName;
  render();
  thinkForBot();
}

// ---------------------------------------------------------------------------
// Hard bots think in a player's browser (the server's CPU budget is too small for them).
// One online player does it: the first person in seat order who is online.
// ---------------------------------------------------------------------------
let botWorker = null, botThinkingFor = -1;
function thinkForBot() {
  const s = S.state, g = s && s.game;
  if (!g || g.over || s.phase !== "playing" || you() === null) return;
  const bot = s.players[g.controller];
  if (!bot || !bot.bot || bot.level !== "hard") return;
  const helper = s.players.findIndex((p, i) => !p.bot && (p.online || i === you()));
  if (helper !== you() || botThinkingFor === g.moveNo) return;
  botThinkingFor = g.moveNo;
  const code = S.code, moveNo = g.moveNo, started = Date.now();
  const send = async (move) => {
    if (!move) return;
    await sleep(Math.max(0, 1100 - (Date.now() - started))); // give people a moment to see the turn
    if (S.code !== code || !game() || game().moveNo !== moveNo) return;
    const res = await post(code, { type: "botMove", moveNo, ...move });
    if (res.state) setState(res.state);
  };
  const game0 = { ...g };
  try {
    if (!botWorker) botWorker = new Worker(new URL("./botworker.js", import.meta.url), { type: "module" });
    botWorker.onmessage = (e) => { if (e.data.moveNo === moveNo) send(e.data.move); };
    botWorker.onerror = () => { botWorker = null; inlineThink(); };
    botWorker.postMessage({ game: game0 });
  } catch { inlineThink(); }
  async function inlineThink() {
    try { const { chooseSmartMove } = await import("./ai.js"); send(chooseSmartMove(game0)); } catch {}
  }
}

const game = () => S.state && S.state.game;
const you = () => (S.state ? S.state.you : null);
function myTurn() { const g = game(); return !!g && !g.over && you() !== null && g.controller === you(); }
function myColors() { const g = game(); return g && you() !== null ? R.colorsOfSeat(g.playerCount, you()) : []; }

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------
function route() {
  const code = location.hash.replace(/^#\/?/, "").trim().toUpperCase();
  if ((!code || code !== S.code) && (voice.on || voice.joining)) stopVoice();
  if (!code) { disconnect(); S.code = null; S.state = null; return renderHome(); }
  if (code !== S.code) {
    S.code = code; S.state = null; S.error = null; S.watching = false; S.lastMoveNo = -1; S.lastLogKey = "";
    resetSelection(); S.trayColor = null; S.note = null;
    S.token = store.get("t:" + code);
    app.innerHTML = `<p class="loading">…</p>`;
    connect(code);
  }
  render();
}
window.addEventListener("hashchange", route);

function roomLink(code) { return location.origin + location.pathname + "#" + code; }
function remember(code, name) {
  const list = (store.get("recent") || []).filter((r) => r.code !== code);
  list.unshift({ code, name, t: Date.now() });
  store.set("recent", list.slice(0, 20));
}
function forget(code) { store.set("recent", (store.get("recent") || []).filter((r) => r.code !== code)); }

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------
const LOGO = `<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="2" y="2" width="17" height="17" rx="3" fill="var(--c0)"/><rect x="21" y="21" width="17" height="17" rx="3" fill="var(--c1)"/><rect x="21" y="2" width="8" height="8" rx="2" fill="var(--c2)"/><rect x="2" y="30" width="8" height="8" rx="2" fill="var(--c3)"/></svg>`;

function render() {
  if (!S.code) return;
  if (S.error) return renderError();
  const s = S.state;
  if (!s) return; // still loading
  if (s.phase === "lobby") return s.you === null ? renderJoin() : renderLobby();
  if (s.you === null && !S.watching) return renderClaim();
  renderGame();
}

function renderHome() {
  app.innerHTML = `<div class="wrap">
    ${langSwitchHTML()}
    <div class="brand">${LOGO}<h1>${T.appName}</h1></div>
    <button class="btn primary big" id="new">${T.newGame}</button>
    <div id="mygames"></div>
    <button class="btn ghost" id="rules">${T.rules}</button>
  </div>`;
  wireLangSwitch(app);
  $("#rules").onclick = showRules;
  $("#new").onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = "…";
    const res = await api("/api/rooms", { method: "POST" });
    if (res.code) location.hash = res.code;
    else { e.target.disabled = false; e.target.textContent = T.newGame; alert(errText(res.error)); }
  };
  renderMyGames();
  refreshMyGames();
}

// My games: unfinished ones (resume) and finished ones (results); each can be removed from the list.
function renderMyGames() {
  const el = $("#mygames");
  if (!el) return;
  const list = store.get("recent") || [];
  if (!list.length) { el.innerHTML = ""; return; }
  const row = (r, done) => {
    const who = r.players ? r.players.map((x) => esc(typeof x === "string" ? x : pname(x))).join(LANG === "fa" ? "، " : ", ") : esc(r.name || "");
    const tag = r.gone ? `<span class="tag gone">${T.gone}</span>` : done ? `<span class="tag">${T.finished}</span>` : r.lobby ? `<span class="tag wait">${T.notStarted}</span>` : "";
    return `<div class="grow">
      <div class="ginfo"><b>${who}</b><span class="muted">${tag}<bdi class="num">${esc(r.code)}</bdi></span></div>
      ${r.gone ? "" : `<a class="btn small${done ? "" : " primary"}" href="#${esc(r.code)}">${done ? T.results : T.resume}</a>`}
      <button class="btn small rm" data-rm="${esc(r.code)}" aria-label="${T.remove}">✕</button>
    </div>`;
  };
  const open = list.filter((r) => !r.done || r.gone), done = list.filter((r) => r.done && !r.gone);
  el.innerHTML = `${open.length ? `<div class="card recent"><h3>${T.inProgress}</h3>${open.map((r) => row(r, false)).join("")}</div>` : ""}
    ${done.length ? `<div class="card recent"><h3>${T.finishedH}</h3>${done.map((r) => row(r, true)).join("")}</div>` : ""}`;
  el.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => {
    if (!confirm(T.removeConfirm)) return;
    forget(b.dataset.rm); renderMyGames();
  }));
}
async function refreshMyGames() {
  const list = store.get("recent") || [];
  await Promise.all(list.map(async (r) => {
    const st = await api(`/api/rooms/${r.code}/state`, {}, 1);
    if (st.error === "no-room") { r.gone = true; return; }
    if (!st.phase) return;
    r.gone = false;
    r.lobby = st.phase === "lobby";
    r.done = !!(st.game && st.game.over);
    r.players = st.players.map((p) => ({ name: p.name, bot: !!p.bot }));
  }));
  // Keep removals made meanwhile: update only entries still in the list.
  const now = store.get("recent") || [];
  store.set("recent", now.map((x) => list.find((r) => r.code === x.code) || x));
  if (!S.code) renderMyGames();
}

function renderError() {
  app.innerHTML = `<div class="wrap"><div class="card"><p>${errText(S.error)}</p></div>
    <a class="btn primary" href="#">${T.home}</a></div>`;
}

const BOT = "🤖";
const LEVEL_NAMES = T.levels;
const settings = () => (S.state && S.state.settings) || { botLevel: "medium", hints: true };
const botLabel = (p) => `(${LEVEL_NAMES[(p && p.level) || settings().botLevel]})`;

// Game creator's settings: bot level and the board dots. Others see them read-only.
function settingsHTML(host, inLobby) {
  const st = settings();
  const seg = (key, val, label, on, seat) => `<button class="btn${on ? " on" : ""}" data-set="${key}" data-val="${val}"${seat !== undefined ? ` data-seat-set="${seat}"` : ""} ${host ? "" : "disabled"}>${label}</button>`;
  const levels = (cur, seat) => ["easy", "medium", "hard"].map((l) => seg("botLevel", l, LEVEL_NAMES[l], cur === l, seat)).join("");
  const bots = S.state.players.map((p, i) => ({ p, i })).filter((x) => x.p.bot);
  return `<div class="settings">
    ${bots.map(({ p, i }) => `<div class="setrow"><span>${BOT} ${esc(pname(p))}</span><div class="seg">${levels(p.level, i)}</div></div>`).join("")}
    ${inLobby && S.state.players.length < 4 ? `<div class="setrow"><span>${BOT} ${T.nextBot}</span><div class="seg">${levels(st.botLevel)}</div></div>` : ""}
    <div class="setrow"><span>${T.hints}</span><div class="seg">
      ${seg("hints", "1", T.on, st.hints)}${seg("hints", "0", T.off, !st.hints)}</div></div>
    <div class="setrow"><span>${T.language}</span>${langSwitchHTML()}</div>
  </div>`;
}
function wireSettings(root) {
  wireLangSwitch(root);
  root.querySelectorAll("[data-set]").forEach((b) => (b.onclick = async () => {
    const key = b.dataset.set, val = key === "hints" ? b.dataset.val === "1" : b.dataset.val;
    const seat = b.dataset.seatSet;
    const group = `[data-set="${key}"]` + (seat !== undefined ? `[data-seat-set="${seat}"]` : ":not([data-seat-set])");
    root.querySelectorAll(group).forEach((x) => x.classList.toggle("on", x === b));
    const body = { type: "settings", [key]: val };
    if (seat !== undefined) body.seat = +seat;
    const res = await post(S.code, body);
    if (res.error) alert(errText(res.error)); else setState(res.state);
  }));
}
function playersList(s, canRemoveBots) {
  return `<ul class="players">${s.players.map((p, i) => `<li>${p.bot ? `<span aria-hidden="true">${BOT}</span>` : `<span class="dot ${p.online ? "online" : "offline"}"></span>`}
    <b>${esc(pname(p))}</b>${p.bot ? `<span class="muted">${botLabel(p)}</span>` : ""}${i === s.you ? `<span class="muted">${T.you}</span>` : ""}${p.voice ? `<span>🎤</span>` : ""}
    ${p.bot && canRemoveBots ? `<button class="btn small rm" style="margin-inline-start:auto" data-rmbot="${i}" aria-label="${T.remove}">✕</button>` : ""}</li>`).join("")}</ul>`;
}

function renderJoin() {
  const s = S.state;
  const full = s.players.length >= 4;
  // Don't wipe what the person is typing when an update arrives: refresh only the list.
  if ($("#name") && !full) {
    const pl = $("#plist");
    if (pl) pl.innerHTML = s.players.length ? playersList(s) : "";
    return;
  }
  app.innerHTML = `<div class="wrap">
    ${langSwitchHTML()}
    <div class="brand">${LOGO}<h1>${T.appName}</h1></div>
    <div class="card">
      ${full ? `<p>${ERRORS.full}</p>` : `
      <input type="text" id="name" maxlength="20" autocomplete="nickname" value="${esc(store.get("name") || "")}" placeholder="${T.yourName}" aria-label="${T.yourName}">
      <button class="btn primary big" id="join">${T.enter}</button>
      <p class="muted" id="err"></p>`}
    </div>
    <div class="card" id="plist">${s.players.length ? playersList(s) : ""}</div>
    <button class="btn ghost" id="rules">${T.rules}</button>
  </div>`;
  wireLangSwitch(app);
  $("#rules").onclick = showRules;
  if (full) return;
  const go = async () => {
    const name = $("#name").value.trim();
    if (!name) { $("#err").textContent = ERRORS.name; return; }
    $("#join").disabled = true;
    const res = await post(S.code, { type: "join", name });
    if (res.token) {
      S.token = res.token;
      store.set("t:" + S.code, res.token); store.set("name", name); remember(S.code, name);
      connect(S.code); // reconnect so the socket knows who we are
      setState(res.state);
    } else { $("#join").disabled = false; $("#err").textContent = errText(res.error); }
  };
  $("#join").onclick = go;
  $("#name").onkeydown = (e) => { if (e.key === "Enter") go(); };
}

function renderClaim() {
  const s = S.state;
  app.innerHTML = `<div class="wrap">
    <div class="brand">${LOGO}<h1>${T.appName}</h1></div>
    <div class="card"><h3>${T.whoAreYou}</h3>
      ${s.players.map((p, i) => p.bot ? "" : `<button class="btn" data-seat="${i}">${esc(p.name)}</button>`).join("")}
    </div>
    <button class="btn ghost" id="watch">${T.watchOnly}</button>
  </div>`;
  app.querySelectorAll("[data-seat]").forEach((b) => (b.onclick = async () => {
    const seat = +b.dataset.seat;
    if (!confirm(T.areYou(s.players[seat].name))) return;
    const res = await post(S.code, { type: "claim", seat });
    if (res.token) {
      S.token = res.token; store.set("t:" + S.code, res.token); remember(S.code, s.players[seat].name);
      connect(S.code); setState(res.state);
    } else alert(errText(res.error));
  }));
  $("#watch").onclick = () => { S.watching = true; render(); };
}

function shareButtons(code) {
  const link = roomLink(code);
  const text = T.shareText(link);
  return `<div class="link">${esc(link)}</div>
    <div class="share">
      <a class="btn" style="background:#d7f0dc" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">${T.whatsapp}</a>
      <a class="btn" style="background:#d6eaf7" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(T.shareShort)}">${T.telegram}</a>
      <button class="btn" data-copy="${esc(link)}">${T.copy}</button>
      ${navigator.share ? `<button class="btn" data-share="1">${T.share}</button>` : ""}
    </div>`;
}
function wireShare(root, code) {
  root.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = () => copyText(b.dataset.copy, b)));
  root.querySelectorAll("[data-share]").forEach((b) => (b.onclick = () =>
    navigator.share({ title: T.appName, text: T.shareShort, url: roomLink(code) }).catch(() => {})));
}
function copyText(text, btn) {
  const done = (ok) => { if (btn) { const t = btn.textContent; btn.textContent = ok ? "✓" : "✗"; setTimeout(() => (btn.textContent = t), 1800); } };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => done(true), () => fallback());
  else fallback();
  function fallback() {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.top = "-1000px";
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {}
    ta.remove(); done(ok);
  }
}

function renderLobby() {
  const s = S.state;
  const host = s.you === 0, n = s.players.length;
  app.innerHTML = `<div class="wrap">
    <div class="lobbyhead"><a href="#" class="home" aria-label="${T.home}">${LOGO}</a><h2>${T.invite}</h2>
      <button class="btn vbtn" id="voiceBtn" aria-label="${T.mic}">🎤</button></div>
    <div class="card">${shareButtons(s.code)}</div>
    <div class="card"><h3>${T.players} ${fa(n)}/${fa(4)}</h3>${playersList(s, host)}
      ${host && n < 4 ? `<button class="btn" id="addBot" style="margin-top:8px">+ ${BOT} ${T.bot}</button>` : ""}</div>
    <div class="card">${settingsHTML(host, true)}</div>
    ${host
      ? (n < 4
          ? `<button class="btn primary big" id="startFill">${T.start} (+${fa(4 - n)} ${BOT})</button>
             ${n >= 2 ? `<button class="btn ghost" id="start">${T.startNoBots}</button>` : ""}`
          : `<button class="btn primary big" id="start">${T.start}</button>`)
      : `<div class="card"><p class="muted">${T.waitingStart(esc(s.players[0].name))}</p></div>`}
    <div class="row"><button class="btn ghost" id="rules">${T.rules}</button><button class="btn ghost" id="leave">${T.leave}</button></div>
  </div>`;
  wireShare(app, s.code);
  $("#rules").onclick = showRules;
  const act = (btn, body) => btn && (btn.onclick = async () => {
    btn.disabled = true;
    const res = await post(S.code, body);
    if (res.error) { alert(errText(res.error)); btn.disabled = false; } else setState(res.state);
  });
  wireSettings(app);
  $("#voiceBtn").onclick = voiceTap;
  renderVoice();
  act($("#start"), { type: "start" });
  act($("#startFill"), { type: "start", fill: true });
  act($("#addBot"), { type: "addBot" });
  app.querySelectorAll("[data-rmbot]").forEach((b) => act(b, { type: "removeBot", seat: +b.dataset.rmbot }));
  $("#leave").onclick = async () => {
    if (!confirm(T.leaveConfirm)) return;
    const res = await post(S.code, { type: "leave" });
    if (!res.error) { store.set("t:" + S.code, null); S.token = null; connect(S.code); setState(res.state); }
  };
}

// ---------------------------------------------------------------------------
// Game screen
// ---------------------------------------------------------------------------
let boardCells = null, boardCls = null;

function renderGame() {
  if (!$("#board")) {
    app.innerHTML = `<div class="game">
      <div class="top">
        <div class="turnrow">
          <div id="turn" class="turn"></div>
          <button class="btn vbtn" id="voiceBtn" aria-label="${T.mic}">🎤</button>
          <button class="btn menu" id="menuBtn" aria-label="${T.menu}">☰</button>
        </div>
        <div id="scores" class="scores"></div>
      </div>
      <div class="boardwrap"><div class="bscroll" id="bscroll" dir="ltr"><div id="board" class="board" dir="ltr" role="grid" aria-label="${T.board}"></div></div></div>
      <div class="side">
        <div class="msgrow"><button class="btn zoombtn" id="zoomBtn" aria-label="${T.zoomIn}" hidden>${ZOOM_IN_ICON}</button><div id="msg" class="msg"></div><div class="pvbar" id="pvbar" hidden><button class="btn pvt rot" data-t="rot" aria-label="${T.rotate}">${ROT_ICON}</button><button class="btn pvt flip" data-t="flip" aria-label="${T.flip}">⇋</button><button class="btn pvt rm" data-t="rm" aria-label="${T.remove}">✕</button></div><button class="btn confirm" id="ok">${T.confirm}</button></div>
        <div id="over"></div>
        <div class="trayrow">
          <div id="tabs" class="tabs"></div>
          <div id="tray" class="tray"></div>
        </div>
        <div class="net" id="net"></div>
        <div class="footer">
          <button class="btn small" id="rulesBtn">${T.rules}</button>
          <button class="btn small" id="shareBtn">${T.link}</button>
          <button class="btn small" id="setBtn">${T.settings}</button>
          <button class="btn small" id="soundBtn"></button>
          <a class="btn small" href="#">${T.home}</a>
        </div>
      </div>
    </div>`;
    const board = $("#board");
    boardCells = [];
    boardCls = [];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < R.SIZE * R.SIZE; i++) {
      const d = document.createElement("div");
      d.className = "cell";
      frag.appendChild(d);
      boardCells.push(d);
      boardCls.push("cell");
    }
    board.appendChild(frag);
    // Arrows that move the piece being placed one square at a time.
    const arrows = document.createElement("div");
    arrows.className = "nudges"; arrows.hidden = true;
    arrows.innerHTML = [["up", -1, 0, 0], ["down", 1, 0, 180], ["left", 0, -1, 270], ["right", 0, 1, 90]]
      .map(([k, dr, dc, deg]) => `<button class="nudge ${k}" data-dr="${dr}" data-dc="${dc}" aria-label="${T.move[k]}"><svg viewBox="0 0 24 24" width="1.4em" height="1.4em" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate(${deg}deg)" aria-hidden="true"><path d="M5 15.5L12 8.5L19 15.5"/></svg></button>`).join("");
    board.appendChild(arrows);
    arrows.addEventListener("click", (e) => {
      e.stopPropagation();
      const b = e.target.closest("[data-dr]"); if (b) nudge(+b.dataset.dr, +b.dataset.dc);
    });
    board.addEventListener("click", (e) => {
      if (e.target.closest(".nudges")) return;
      const rect = board.getBoundingClientRect();
      const inner = rect.width - 10; // 5px border each side
      const c = Math.floor(((e.clientX - rect.left - 5) / inner) * R.SIZE);
      const r = Math.floor(((e.clientY - rect.top - 5) / inner) * R.SIZE);
      if (R.inBounds(r, c)) tapCell(r, c);
    });
    $("#ok").onclick = confirmMove;
    $("#pvbar").onclick = (e) => {
      const t = e.target.closest("[data-t]"); if (!t) return;
      const k = t.dataset.t;
      if (k === "rot") turnPiece(R.rotateT);
      else if (k === "flip") turnPiece(R.flipT);
      else { S.pos = null; S.anchor = null; S.options = []; S.optIdx = 0; S.note = null; renderGame(); }
    };
    $("#zoomBtn").onclick = () => setZoom(!zoomed);
    wirePinch($("#bscroll"));
    $("#rulesBtn").onclick = showRules;
    $("#shareBtn").onclick = showShare;
    $("#setBtn").onclick = showSettings;
    const soundLabel = () => `${soundOn() ? "🔊" : "🔇"} ${T.sounds}: ${soundOn() ? T.on : T.off}`;
    const shortLabel = () => `${soundOn() ? "🔊" : "🔇"} ${T.sounds}`;
    const toggleSound = (e) => { setSound(!soundOn()); e.currentTarget.textContent = e.currentTarget.id === "soundBtn" ? shortLabel() : soundLabel(); $("#soundBtn").textContent = shortLabel(); sfx.tick(); };
    $("#soundBtn").textContent = shortLabel();
    $("#soundBtn").onclick = toggleSound;
    $("#voiceBtn").onclick = voiceTap;
    // On phones the footer is folded into this menu, to keep the whole game on one screen.
    $("#menuBtn").onclick = () => {
      const m = openModal(`<div class="net" id="menuNet"></div>
        <button class="btn" id="mRules">${T.rules}</button>
        <button class="btn" id="mShare">${T.gameLink}</button>
        <button class="btn" id="mSet">${T.settings}</button>
        <button class="btn" id="mSound">${soundLabel()}</button>
        <a class="btn" href="#" id="mHome">${T.home}</a>`);
      m.querySelector("#mSound").onclick = toggleSound;
      m.querySelector("#menuNet").innerHTML = $("#net").innerHTML;
      m.querySelector("#mRules").onclick = showRules;
      m.querySelector("#mShare").onclick = showShare;
      m.querySelector("#mSet").onclick = showSettings;
      m.querySelector("#mHome").onclick = closeModal;
    };
  }
  app.querySelector(".game").classList.toggle("ended", !!game().over);
  const g = game();
  if (!S.trayColor || !myColors().includes(S.trayColor)) S.trayColor = myColors()[0] ?? null;
  if (myTurn()) S.trayColor = g.turn;
  renderTurn(); renderScores(); renderBoard(); renderMsg(); renderControls(); renderTray(); renderNet(); renderOver();
  renderVoice();
  fitBoard();
}

// ---------------------------------------------------------------------------
// Voice chat
// ---------------------------------------------------------------------------
voice.onchange = () => renderVoice();
voice.onevent = (e) => {
  if (e === "auto-off") { toast(T.micOff); syncMyVoice(); }
  if (e === "muted-talk") toast(T.mutedTalk);
  if (e === "mic-lost") { toast(T.micLost); syncMyVoice(); }
  if (e === "no-link") toast(T.noLink);
  if (e === "full") { toast(T.voiceFull); syncMyVoice(); }
  if (e === "elsewhere") toast(T.voiceElsewhere);
};

// One button: mic on / off. The first tap also connects to the voice chat.
function micAlert() {
  const text = { mic: T.micHelp, "mic-busy": T.micBusy, "mic-none": T.micNone }[voice.error];
  if (text) alert(text);
}
async function voiceTap() {
  const s = S.state;
  if (!s || s.you === null || voice.joining) return;
  if (!voice.on) {
    const ok = await joinVoice(API, S.code, s.you, s.players[s.you].name);
    if (!ok) return micAlert();
  } else if (!(await setMic(!voice.mic))) micAlert();
  syncMyVoice();
}
function stopVoice() {
  const code = S.code, wasOn = voice.mic;
  leaveVoice();
  if (code && S.token && wasOn) post(code, { type: "voice", on: false });
}
// Tell the others whether my mic is on (shown as 🎤 on my name).
let voiceSyncAt = 0;
function syncMyVoice() {
  if (!S.code || !S.token) return;
  voiceSyncAt = Date.now();
  post(S.code, { type: "voice", on: voice.mic }).then((r) => r.state && setState(r.state));
}
function syncVoicePresence(prev, s) {
  if (s.you === null || !s.players[s.you]) return;
  const mine = !!s.players[s.you].voice;
  if (Date.now() - voiceSyncAt > 5000 && !voice.joining && mine !== voice.mic) syncMyVoice();
  // Someone turned their mic on while mine is off: say so briefly.
  if (prev && !voice.mic) {
    s.players.forEach((p, i) => {
      if (i !== s.you && p.voice && !(prev.players[i] && prev.players[i].voice)) toast(`🎤 ${esc(pname(p))}`);
    });
  }
}

function renderVoice() {
  const b = $("#voiceBtn");
  if (!b || !S.state) return;
  const s = S.state;
  const others = s.players.some((p, i) => i !== s.you && p.voice);
  b.className = "btn vbtn" + (voice.mic ? " live" : " off") + (!voice.mic && others ? " invite" : "") + (voice.joining ? " joining" : "");
  b.textContent = voice.joining ? "…" : voice.mic ? "🎤" : "🔇";
  b.setAttribute("aria-pressed", voice.mic ? "true" : "false");
  b.style.display = s.you === null ? "none" : "";
  app.querySelectorAll(".chip[data-seat]").forEach((c) => c.classList.toggle("talking", voice.speaking.has(+c.dataset.seat)));
}

let toastTimer = 0;
function toast(html) {
  let t = $("#toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
  t.innerHTML = html; t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 3000);
}

function showSettings() { const m = openModal(`<h2>${T.settings}</h2>${settingsHTML(you() === 0, false)}`); wireSettings(m); }

function curColor() { return game().turn; }
function previewCells() { return S.sel && S.pos ? R.placementCells(S.sel.piece, S.sel.orient, S.pos.row, S.pos.col) : null; }
function previewError() {
  const cells = previewCells();
  if (!cells) return null;
  const g = game();
  return R.checkPlacement(g.board, curColor(), cells, R.isFirst(g, curColor()));
}

function seatName(seat) { return pname(S.state.players[seat]); }

function renderTurn() {
  const g = game(), el = $("#turn");
  if (g.over) {
    el.className = "turn"; el.style.background = "var(--wood)";
    el.innerHTML = T.gameOver;
    return;
  }
  const color = g.turn, ctrl = g.controller, shared = R.seatOfColor(g.playerCount, color) === -1;
  const ctrlP = S.state.players[ctrl] || {};
  const online = ctrlP.online;
  el.style.background = `var(--c${color})`;
  el.className = "turn" + (myTurn() ? " mine" : "");
  const colorTxt = shared ? `${COLOR_NAMES[color]} ${T.shared}` : COLOR_NAMES[color];
  el.innerHTML = myTurn()
    ? `<span class="sw" style="background:var(--c${color})"></span><div>${T.yourTurn}<small>${colorTxt}</small></div>`
    : ctrlP.bot
      ? `<span class="sw" style="background:var(--c${color})"></span><div>${BOT} ${esc(seatName(ctrl))}<small>${colorTxt} · …</small></div>`
      : `<span class="sw" style="background:var(--c${color})"></span><div>${T.turnOf(esc(seatName(ctrl)))}<small>${colorTxt}${online ? "" : " · " + T.offline}</small></div>`;
}

const reduceMotion = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
function renderScores() {
  const g = game(), s = S.state;
  // Redrawn mid-float by a second update? Carry on from where it was.
  const ga = S.gains && Date.now() - S.gains.at < 1300 ? S.gains : null;
  const gains = ga && ga.v, gainDelay = ga ? Date.now() - ga.at : 0;
  $("#scores").style.setProperty("--np", s.players.length);
  $("#scores").innerHTML = s.players.map((p, i) => {
    const cols = R.colorsOfSeat(g.playerCount, i);
    const active = !g.over && g.controller === i;
    return `<div class="chip${active ? " active" : ""}${p.voice ? " invoice" : ""}" data-seat="${i}">
      <span class="cols">${cols.map((c) => `<span class="dot" style="background:var(--c${c})"></span>`).join("")}</span>
      <span class="nm">${p.bot ? `<span class="botmark">${BOT} </span>` : ""}${esc(pname(p))}<span class="extra">${p.bot ? " " + botLabel(p) : ""}${i === s.you ? " " + T.you : ""}</span></span>
      <span class="sc">${num(g.scores[i])}${gains && gains[i] > 0 && !reduceMotion() ? `<span class="gain" dir="ltr" style="animation-delay:-${gainDelay}ms">+${fa(gains[i])}</span>` : ""}${p.voice ? ` <span class="mic" aria-label="${T.micOn}">🎤</span>` : ""}</span>
      ${p.bot ? "" : `<span class="dot ${p.online ? "online" : "offline"}" style="width:8px;height:8px"></span>`}
    </div>`;
  }).join("");
}

function computeHighlights() {
  // Dots: where the selected piece (in its current orientation) can go; faint dots: all corner spots.
  const g = game(), out = new Map();
  if (!myTurn() || !settings().hints) return out;
  const color = curColor(), first = R.isFirst(g, color);
  const anc = R.anchors(g.board, color, first);
  for (const [r, c] of anc) {
    if (!S.sel) { out.set(R.idx(r, c), "anc faint"); continue; }
    if (R.legalCovering(g.board, color, S.sel.piece, S.sel.orient, r, c, first).length) out.set(R.idx(r, c), "anc");
  }
  return out;
}

function renderBoard() {
  const g = game();
  const hl = computeHighlights();
  const last = new Set((g.lastMove ? g.lastMove.cells : []).map(([r, c]) => R.idx(r, c)));
  const starts = new Map();
  R.CORNERS.forEach(([r, c], color) => starts.set(R.idx(r, c), color));
  const pv = new Map();
  const cells = previewCells();
  if (cells) {
    const bad = previewError() !== null;
    for (const [r, c] of cells) if (R.inBounds(r, c)) pv.set(R.idx(r, c), bad ? "pv bad" : `pv c${curColor()}`);
  }
  for (let i = 0; i < boardCells.length; i++) {
    const ch = g.board[i];
    let cls = "cell";
    if (pv.has(i)) cls += " " + pv.get(i);
    else if (ch !== R.EMPTY) cls += " c" + ch + (last.has(i) ? " last" : "");
    else {
      if (starts.has(i)) cls += " s" + starts.get(i);
      if (hl.has(i)) cls += " " + hl.get(i);
    }
    if (cls !== boardCls[i]) { boardCells[i].className = cls; boardCls[i] = cls; }
  }
  // The piece that just landed drops in, square by square.
  if (S.dropAt && Date.now() - S.dropAt < 400 && g.lastMove && !reduceMotion()) {
    S.dropAt = 0;
    g.lastMove.cells.forEach(([r, c], k) => {
      const el = boardCells[R.idx(r, c)];
      el.animate([{ transform: "scale(1.6)", opacity: 0, zIndex: 3 }, { transform: "scale(.92)", opacity: 1, zIndex: 3, offset: 0.7 }, { transform: "scale(1)", zIndex: 3 }],
        { duration: 380, delay: k * 35, easing: "cubic-bezier(.3,.7,.4,1)", fill: "backwards" });
    });
  }
  renderNudges(cells);
}

// Can the piece being placed move one square this way? It must stay on the board
// and not land on squares that are already taken.
function canShift(cells, dr, dc) {
  const g = game();
  return cells.every(([r, c]) => R.inBounds(r + dr, c + dc) && g.board[R.idx(r + dr, c + dc)] === R.EMPTY);
}

function nudge(dr, dc) {
  const cells = previewCells();
  if (!cells || !myTurn() || S.sending || !canShift(cells, dr, dc)) return;
  S.pos = { row: S.pos.row + dr, col: S.pos.col + dc };
  S.anchor = null; S.options = []; S.optIdx = 0; S.note = null;
  renderGame();
}

// One arrow in the middle of each side of the piece, just outside it, kept on the board.
function renderNudges(cells) {
  const board = $("#board"), box = board && board.querySelector(".nudges");
  if (!box) return;
  const show = !!cells && myTurn() && !S.sending;
  box.hidden = !show;
  if (!show) return;
  // Measure the real squares so the arrows line up with what is drawn.
  const inner = board.clientWidth;
  const box1 = ([r, c]) => { const e = boardCells[R.idx(r, c)]; return { x0: e.offsetLeft, y0: e.offsetTop, x1: e.offsetLeft + e.offsetWidth, y1: e.offsetTop + e.offsetHeight }; };
  const on = cells.filter(([r, c]) => R.inBounds(r, c)).map(box1);
  if (!on.length) { box.hidden = true; return; }
  const cellW = on[0].x1 - on[0].x0;
  const B = Math.round(Math.max(24, Math.min(36, cellW * 1.2)));
  const minR = Math.min(...cells.map((x) => x[0])), maxR = Math.max(...cells.map((x) => x[0]));
  const minC = Math.min(...cells.map((x) => x[1])), maxC = Math.max(...cells.map((x) => x[1]));
  // Middle of the piece's own top row, bottom row, left column and right column.
  const edge = (pick) => { const bs = cells.filter(pick).filter(([r, c]) => R.inBounds(r, c)).map(box1); return bs.length ? bs : on; };
  const top = edge(([r]) => r === minR), bottom = edge(([r]) => r === maxR);
  const left = edge(([, c]) => c === minC), right = edge(([, c]) => c === maxC);
  const midX = (bs) => (Math.min(...bs.map((q) => q.x0)) + Math.max(...bs.map((q) => q.x1))) / 2 - B / 2;
  const midY = (bs) => (Math.min(...bs.map((q) => q.y0)) + Math.max(...bs.map((q) => q.y1))) / 2 - B / 2;
  const x0 = Math.min(...on.map((q) => q.x0)), x1 = Math.max(...on.map((q) => q.x1));
  const y0 = Math.min(...on.map((q) => q.y0)), y1 = Math.max(...on.map((q) => q.y1));
  const clamp = (v) => Math.max(0, Math.min(inner - B, v));
  const spots = { up: [midX(top), y0 - B - 2, -1, 0], down: [midX(bottom), y1 + 2, 1, 0], left: [x0 - B - 2, midY(left), 0, -1], right: [x1 + 2, midY(right), 0, 1] };
  for (const [k, [x, y, dr, dc]] of Object.entries(spots)) {
    const b = box.querySelector("." + k);
    b.hidden = !canShift(cells, dr, dc);
    b.style.cssText = `width:${B}px;height:${B}px;left:${clamp(x)}px;top:${clamp(y)}px;font-size:${Math.round(B * 0.45)}px`;
  }
}

function note(text, kind) { S.note = text; S.noteKind = kind || ""; }

function renderMsg() {
  const el = $("#msg"), g = game();
  let text, kind = "";
  if (S.note) { text = S.note; kind = S.noteKind; }
  else if (g.over) text = T.overMsg;
  else if (you() === null) text = T.watching;
  else if (!myTurn()) text = T.waitingFor(esc(seatName(g.controller)));
  else if (S.sending) text = "…";
  else if (!S.sel) text = T.pickPiece;
  else if (!S.pos) {
    const fits = !settings().hints || computeHighlights().size;
    text = fits ? `${T.placeIt} <span class="hint">${T.rotateHint}</span>` : T.noFit;
  } else {
    const err = previewError();
    if (err) { text = ERRORS[err]; kind = "err"; }
    else { text = S.options.length > 1 ? `<span class="hint">${T.altHint}</span>` : ""; kind = "ok"; }
  }
  el.className = "msg" + (kind ? " " + kind : "");
  el.innerHTML = text;
}

// The confirm button shows only when the piece is on a valid spot.
function renderControls() {
  const ready = myTurn() && !S.sending && !!S.pos && previewError() === null;
  $("#ok").classList.toggle("off", !ready);
  $("#ok").disabled = !ready;
  // Rotate, mirror and take back show once the piece is on the board.
  const placed = myTurn() && !S.sending && !!S.pos;
  $("#pvbar").hidden = !placed;
  $("#msg").classList.toggle("squeeze", placed && !previewError());
}

// Upright phones: the board gets whatever height is left after everything else,
// keeping room for two rows of pieces. Small boards can be zoomed: the board grows
// inside a box of its normal size, which then scrolls.
const PHONE_UPRIGHT = matchMedia("(max-width: 899px) and (orientation: portrait)");
const ZOOM = 1.9;
let zoomed = false;
function fitBoard() {
  const board = $("#board"), scroller = $("#bscroll"), gameEl = app.querySelector(".game");
  if (!board || !scroller || !gameEl) return;
  const ended = gameEl.classList.contains("ended");
  const keepX = scroller.scrollLeft, keepY = scroller.scrollTop;
  let base;
  if (PHONE_UPRIGHT.matches && !ended) {
    const h = (sel) => { const e = gameEl.querySelector(sel); return e ? e.offsetHeight : 0; };
    const gap = 6, pad = 12, trayMin = 154; // two rows of 64px pieces with gaps and padding
    const other = h(".top") + h(".msgrow") + trayMin + gap * 3 + pad;
    base = Math.max(220, Math.min(innerWidth - 16, 880, innerHeight - other));
  } else {
    // Measure the size the layout gives the board when not zoomed.
    board.style.width = ""; scroller.style.width = ""; scroller.style.height = ""; scroller.classList.remove("zoomed");
    base = board.offsetWidth;
  }
  const canZoom = !ended && base < 560;
  if (!canZoom) zoomed = false;
  const zb = $("#zoomBtn");
  zb.hidden = !canZoom;
  zb.innerHTML = zoomed ? ZOOM_OUT_ICON : ZOOM_IN_ICON;
  zb.setAttribute("aria-label", zoomed ? T.zoomOut : T.zoomIn);
  zb.classList.toggle("on", zoomed);
  scroller.classList.toggle("zoomed", zoomed);
  scroller.style.width = scroller.style.height = zoomed ? base + "px" : "";
  board.style.width = zoomed ? Math.round(base * ZOOM) + "px" : PHONE_UPRIGHT.matches && !ended ? base + "px" : "";
  if (zoomed) { scroller.scrollLeft = keepX; scroller.scrollTop = keepY; }
  renderNudges(previewCells());
}
addEventListener("resize", () => fitBoard());
PHONE_UPRIGHT.addEventListener?.("change", () => fitBoard());

// Zoom in or out, centred on the piece being placed, or on your corner spots.
function setZoom(on) {
  zoomed = on;
  fitBoard();
  if (!on) return;
  const scroller = $("#bscroll"), board = $("#board");
  let r = 10, c = 10;
  const cells = previewCells();
  const g = game();
  if (cells && cells.length) {
    r = cells.reduce((a, x) => a + x[0], 0) / cells.length;
    c = cells.reduce((a, x) => a + x[1], 0) / cells.length;
  } else if (g && !g.over) {
    const color = myTurn() ? g.turn : myColors()[0];
    if (color !== undefined && color !== null) {
      const anc = R.anchors(g.board, color, R.isFirst(g, color));
      if (anc.length) { r = anc.reduce((a, x) => a + x[0], 0) / anc.length; c = anc.reduce((a, x) => a + x[1], 0) / anc.length; }
      else [r, c] = R.CORNERS[color];
    }
  }
  const size = board.offsetWidth, view = scroller.clientWidth;
  scroller.scrollLeft = ((c + 0.5) / R.SIZE) * size - view / 2;
  scroller.scrollTop = ((r + 0.5) / R.SIZE) * size - view / 2;
}

// Two fingers on the board: spread to zoom in, pinch to zoom out.
function wirePinch(el) {
  let d0 = 0;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  el.addEventListener("touchstart", (e) => { if (e.touches.length === 2) d0 = dist(e.touches); }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 2 || !d0) return;
    e.preventDefault();
    const k = dist(e.touches) / d0;
    if (!zoomed && k > 1.25 && !$("#zoomBtn").hidden) { d0 = 0; setZoom(true); }
    else if (zoomed && k < 0.8) { d0 = 0; setZoom(false); }
  }, { passive: false });
  el.addEventListener("touchend", (e) => { if (e.touches.length < 2) d0 = 0; }, { passive: true });
}

function pieceSVG(piece, orient, color) {
  const cells = R.transformCells(R.PIECES[piece], orient);
  const h = Math.max(...cells.map((c) => c[0])) + 1, w = Math.max(...cells.map((c) => c[1])) + 1;
  const n = Math.max(w, h, 3);
  const ox = (n - w) / 2, oy = (n - h) / 2;
  return `<svg viewBox="0 0 ${n * 10} ${n * 10}" aria-hidden="true">${cells.map(([r, c]) =>
    `<rect x="${(c + ox) * 10 + 0.6}" y="${(r + oy) * 10 + 0.6}" width="8.8" height="8.8" rx="1.6" fill="var(--c${color})"/>`).join("")}</svg>`;
}

const stuckCache = { key: "", set: new Set() };
function stuckPieces(color) {
  const g = game();
  const key = g.moveNo + ":" + color;
  if (stuckCache.key === key) return stuckCache.set;
  const set = new Set(), first = R.isFirst(g, color), anc = R.anchors(g.board, color, first);
  for (const p of g.remaining[color]) {
    let ok = false;
    outer: for (const t of R.ORIENTS[p]) for (const [r, c] of anc) {
      if (R.legalCovering(g.board, color, p, t, r, c, first).length) { ok = true; break outer; }
    }
    if (!ok) set.add(p);
  }
  stuckCache.key = key; stuckCache.set = set;
  return set;
}

function renderTray() {
  const g = game(), tray = $("#tray"), tabs = $("#tabs");
  const mine = myColors();
  // Tabs: players with two colors (or the shared color on their turn) can look at each hand.
  const tabColors = [...mine];
  if (myTurn() && !tabColors.includes(g.turn)) tabColors.push(g.turn);
  tabs.innerHTML = tabColors.length > 1 ? tabColors.map((c) =>
    `<button class="btn${c === S.trayColor ? " on" : ""}" data-c="${c}" style="background:var(--c${c}s)">${COLOR_NAMES[c]}</button>`).join("") : "";
  tabs.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => {
    if (myTurn()) return; // on your turn the tray follows the color that moves
    S.trayColor = +b.dataset.c; renderTray();
  }));

  const color = S.trayColor;
  if (color === null || color === undefined) { tray.innerHTML = `<div class="empty">${T.watching}</div>`; return; }
  const canPick = myTurn() && color === g.turn && !S.sending;
  const pieces = [...g.remaining[color]].sort((a, b) => R.PIECE_SIZES[b] - R.PIECE_SIZES[a] || a - b);
  if (!pieces.length) { tray.innerHTML = `<div class="empty">🎉</div>`; return; }
  const stuck = canPick ? stuckPieces(color) : new Set();
  tray.innerHTML = pieces.map((p) => {
    const sel = S.sel && S.sel.piece === p;
    const orient = sel ? S.sel.orient : 0;
    return `<button class="piece${sel ? " sel" : ""}${stuck.has(p) ? " stuck" : ""}" data-p="${p}" ${canPick ? "" : "disabled"}
      aria-label="${T.pieceLabel(R.PIECE_SIZES[p])}${sel ? T.tapRotate : ""}">${pieceSVG(p, orient, color)}${sel
        ? `<span class="rotmark" aria-hidden="true">${ROT_ICON}</span><span class="flipbtn" data-flip role="button" aria-label="${T.flip}">⇋</span>` : ""}</button>`;
  }).join("");
  tray.querySelectorAll("[data-p]").forEach((b) => (b.onclick = (e) => {
    const p = +b.dataset.p;
    if (S.sel && S.sel.piece === p) turnPiece(e.target.closest("[data-flip]") ? R.flipT : R.rotateT);
    else selectPiece(p);
  }));
}

function renderNet() {
  const el = $("#net");
  if (!el) return;
  const m = conn.mode;
  const [cls, txt] = m === "live" || m === "poll" ? ["online", T.connected] : m === "offline" ? ["offline", T.reconnecting] : ["offline", "…"];
  el.innerHTML = `<span><span class="dot ${cls}"></span> ${txt}</span><bdi class="num">${esc(S.code)}</bdi>`;
  const mb = $("#menuBtn");
  if (mb) mb.classList.toggle("offline", cls === "offline");
}

function renderOver() {
  const g = game(), el = $("#over"), s = S.state;
  if (!g.over) { el.innerHTML = ""; return; }
  const order = s.players.map((p, i) => ({ p, i, sc: g.scores[i] })).sort((a, b) => b.sc - a.sc);
  const medals = ["🥇", "🥈", "🥉", ""];
  // Equal scores share a place.
  const place = order.map((o) => order.findIndex((x) => x.sc === o.sc));
  el.innerHTML = `<div class="card over"><ol class="rank">${order.map((o, k) => `<li>
      <span>${medals[place[k]] || fa(place[k] + 1)}</span>
      <span class="cols">${R.colorsOfSeat(g.playerCount, o.i).map((c) => `<span class="dot" style="background:var(--c${c});border-radius:3px"></span>`).join("")}</span>
      <b>${o.p.bot ? BOT + " " : ""}${esc(pname(o.p))}${o.p.bot ? " " + botLabel(o.p) : ""}</b><span>${num(o.sc)}</span></li>`).join("")}</ol>
    ${s.you === 0 ? `<button class="btn primary big" id="again">${T.again}</button>` : ""}
    <a class="btn ghost" href="#">${T.home}</a>
  </div>`;
  const again = $("#again");
  if (again) again.onclick = async () => {
    again.disabled = true;
    const res = await post(S.code, { type: "rematch" });
    if (res.error) { alert(errText(res.error)); again.disabled = false; } else { resetSelection(); setState(res.state); }
  };
}

// ---------------------------------------------------------------------------
// Interaction
// ---------------------------------------------------------------------------
function selectPiece(p) {
  if (!myTurn()) return;
  S.note = null;
  S.sel = { piece: p, orient: 0 };
  S.pos = null; S.anchor = null; S.options = [];
  sfx.tick();
  renderGame();
}

function tapCell(r, c) {
  if (!myTurn() || S.sending) return;
  if (!S.sel) { note(T.pickFirst, ""); return renderGame(); }
  S.note = null;
  const g = game(), color = curColor(), first = R.isFirst(g, color);
  if (S.anchor && S.anchor[0] === r && S.anchor[1] === c && S.options.length > 1) {
    S.optIdx = (S.optIdx + 1) % S.options.length;
  } else {
    S.anchor = [r, c];
    S.options = R.legalCovering(g.board, color, S.sel.piece, S.sel.orient, r, c, first);
    S.optIdx = 0;
  }
  if (S.options.length) S.pos = S.options[S.optIdx];
  else {
    // Show where it would go (in red) so the problem is visible.
    const shape = R.transformCells(R.PIECES[S.sel.piece], S.sel.orient);
    S.pos = { row: r - shape[0][0], col: c - shape[0][1] };
  }
  renderGame();
}

function turnPiece(fn) {
  if (!S.sel || !myTurn()) return;
  S.note = null;
  S.sel = { ...S.sel, orient: fn(S.sel.orient) };
  sfx.tick();
  const g = game(), color = curColor(), first = R.isFirst(g, color);
  if (S.anchor) {
    const [r, c] = S.anchor;
    S.options = R.legalCovering(g.board, color, S.sel.piece, S.sel.orient, r, c, first);
    S.optIdx = 0;
    if (S.options.length) S.pos = S.options[0];
    else { const shape = R.transformCells(R.PIECES[S.sel.piece], S.sel.orient); S.pos = { row: r - shape[0][0], col: c - shape[0][1] }; }
  }
  renderGame();
}

async function confirmMove() {
  if (!S.sel || !S.pos || previewError() !== null || S.sending) return;
  const g = game();
  const body = { type: "move", piece: S.sel.piece, orient: S.sel.orient, row: S.pos.row, col: S.pos.col, moveNo: g.moveNo };
  S.sending = true; renderGame();
  const res = await post(S.code, body);
  S.sending = false;
  if (res.ok) { resetSelection(); S.note = null; setState(res.state); return; }
  if (res.error === "network") note(ERRORS.network, "err");
  else { note(errText(res.error), "err"); if (res.error === "stale" || res.error === "not-your-turn") resetSelection(); }
  if (res.state) setState(res.state); else renderGame();
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------
function openModal(html) {
  const m = $("#modal");
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="btn closex" id="closeModal" aria-label="${T.close}">✕</button>${html}</div>`;
  m.hidden = false;
  $("#closeModal").onclick = closeModal;
  m.onclick = (e) => { if (e.target === m) closeModal(); };
  return m;
}
function closeModal() { const m = $("#modal"); m.hidden = true; m.innerHTML = ""; }

function miniGrid(cells) {
  // cells: [r, c, color, mark?] on a 4x4 grid
  let out = `<svg viewBox="0 0 40 40"><rect width="40" height="40" rx="3" fill="#d6c6ad"/>`;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out += `<rect x="${c * 10 + 0.5}" y="${r * 10 + 0.5}" width="9" height="9" rx="1" fill="var(--empty)"/>`;
  for (const [r, c, color] of cells) out += `<rect x="${c * 10 + 0.5}" y="${r * 10 + 0.5}" width="9" height="9" rx="1.5" fill="var(--c${color})"/>`;
  return out + "</svg>";
}

function showRules() {
  openModal(T.rulesHTML(`<div class="illus">
      <div>${miniGrid([[1, 1, 0], [1, 2, 0], [2, 3, 0], [3, 3, 0]])}<span class="yes">✓</span></div>
      <div>${miniGrid([[1, 1, 0], [1, 2, 0], [2, 2, 0], [2, 3, 0]])}<span class="no">✗</span></div>
      <div>${miniGrid([[1, 1, 0], [1, 2, 0], [2, 2, 2], [2, 3, 2]])}<span class="yes">✓</span></div>
    </div>`));
}

function showShare() {
  const m = openModal(`<h2>${T.gameLink}</h2>${shareButtons(S.code)}`);
  wireShare(m, S.code);
}

// ---------------------------------------------------------------------------
route();
