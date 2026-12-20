import * as R from "./rules.js";
import { voice, joinVoice, leaveVoice, setMuted } from "./voice.js";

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

const COLOR_NAMES = ["فیروزه‌ای", "زعفرانی", "اناری", "بنفش"];
const ERRORS = {
  bounds: "قطعه از صفحه بیرون می‌زند.",
  occupied: "این خانه‌ها پُر هستند.",
  edge: "قطعه نباید از پهلو به رنگ خودتان بچسبد.",
  start: "اولین قطعه باید خانهٔ گوشهٔ رنگ شما را بپوشاند.",
  corner: "قطعه باید دست‌کم از یک گوشه به رنگ خودتان بچسبد.",
  used: "این قطعه قبلاً استفاده شده.",
  "not-your-turn": "الان نوبت شما نیست.",
  stale: "صفحه به‌روز شد. دوباره امتحان کنید.",
  started: "این بازی شروع شده و جای خالی ندارد.",
  full: "ظرفیت بازی پر است (۴ نفر).",
  name: "لطفاً اسم خود را بنویسید.",
  "need-players": "حداقل ۲ نفر لازم است.",
  "host-only": "فقط سازندهٔ بازی می‌تواند این کار را بکند.",
  "no-room": "این بازی پیدا نشد. لینک را دوباره بررسی کنید.",
  network: "اتصال برقرار نشد. اینترنت را بررسی کنید و دوباره امتحان کنید.",
};
const errText = (e) => ERRORS[e] || "خطایی پیش آمد. دوباره امتحان کنید.";

const fa = (n) => String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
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
        if (e.type === "out" && !g.over) note(`رنگ ${COLOR_NAMES[e.color]} دیگر جای خالی ندارد و کنار رفت.`, "");
      }
      S.lastLogKey = logKey;
      const wasMine = prev && prev.game && !prev.game.over && prev.game.controller === prev.you;
      if (myTurn() && !wasMine && S.lastMoveNo !== -1) { try { navigator.vibrate && navigator.vibrate([120, 80, 120]); } catch {} }
      S.lastMoveNo = g.moveNo;
    }
  }
  document.title = myTurn() ? "● نوبت شماست — گوشه" : "گوشه";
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
    app.innerHTML = `<p class="loading">در حال بارگذاری…</p>`;
    connect(code);
  }
  render();
}
window.addEventListener("hashchange", route);

function roomLink(code) { return location.origin + location.pathname + "#" + code; }
function remember(code, name) {
  const list = (store.get("recent") || []).filter((r) => r.code !== code);
  list.unshift({ code, name, t: Date.now() });
  store.set("recent", list.slice(0, 8));
}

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
  const recent = store.get("recent") || [];
  app.innerHTML = `<div class="wrap">
    <div class="brand">${LOGO}<h1>گوشه</h1><p class="muted">بازی فکری خانوادگی: قطعه‌ها را گوشه‌به‌گوشه بچینید</p></div>
    <button class="btn primary big" id="new">ساختن بازی جدید</button>
    <button class="btn ghost" id="rules">قوانین بازی</button>
    ${recent.length ? `<div class="card recent"><h3>بازی‌های من</h3>${recent.map((r) =>
      `<a class="btn" href="#${esc(r.code)}"><span>${esc(r.name || "")}</span><span class="muted">کد ${esc(r.code)}</span></a>`).join("")}</div>` : ""}
    <p class="muted" style="text-align:center">برای پیوستن به بازی دیگران، لینکی را که برایتان فرستاده‌اند باز کنید.</p>
  </div>`;
  $("#rules").onclick = showRules;
  $("#new").onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = "در حال ساختن…";
    const res = await api("/api/rooms", { method: "POST" });
    if (res.code) location.hash = res.code;
    else { e.target.disabled = false; e.target.textContent = "ساختن بازی جدید"; alert(errText(res.error)); }
  };
}

function renderError() {
  app.innerHTML = `<div class="wrap"><div class="card"><h2>مشکلی پیش آمد</h2><p>${errText(S.error)}</p></div>
    <a class="btn primary" href="#">صفحهٔ اول</a></div>`;
}

const BOT = "🤖";
const LEVEL_NAMES = { easy: "آسان", medium: "متوسط", hard: "سخت" };
const settings = () => (S.state && S.state.settings) || { botLevel: "medium", hints: true };
const botLabel = (p) => `(${LEVEL_NAMES[(p && p.level) || settings().botLevel]})`;

// Game creator's settings: bot level and the board dots. Others see them read-only.
function settingsHTML(host, inLobby) {
  const st = settings();
  const seg = (key, val, label, on, seat) => `<button class="btn${on ? " on" : ""}" data-set="${key}" data-val="${val}"${seat !== undefined ? ` data-seat-set="${seat}"` : ""} ${host ? "" : "disabled"}>${label}</button>`;
  const levels = (cur, seat) => ["easy", "medium", "hard"].map((l) => seg("botLevel", l, LEVEL_NAMES[l], cur === l, seat)).join("");
  const bots = S.state.players.map((p, i) => ({ p, i })).filter((x) => x.p.bot);
  return `<div class="settings">
    ${bots.map(({ p, i }) => `<div class="setrow"><span>هوش ${BOT} ${esc(p.name)}:</span><div class="seg">${levels(p.level, i)}</div></div>`).join("")}
    ${inLobby && S.state.players.length < 4 ? `<div class="setrow"><span>هوش ربات‌هایی که از این به بعد اضافه می‌شوند:</span><div class="seg">${levels(st.botLevel)}</div></div>` : ""}
    <div class="setrow"><span>نقطه‌های راهنما روی صفحه:</span><div class="seg">
      ${seg("hints", "1", "روشن", st.hints)}${seg("hints", "0", "خاموش", !st.hints)}</div></div>
    ${host ? "" : `<p class="muted">فقط سازندهٔ بازی می‌تواند این‌ها را تغییر دهد.</p>`}
  </div>`;
}
function wireSettings(root) {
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
    <b>${esc(p.name)}</b>${p.bot ? `<span class="muted">${botLabel(p)}</span>` : ""}${i === 0 ? `<span class="muted">(سازنده)</span>` : ""}${i === s.you ? `<span class="muted">(شما)</span>` : ""}
    ${p.bot && canRemoveBots ? `<button class="btn small" style="margin:0 auto 0 0" data-rmbot="${i}">حذف</button>` : ""}</li>`).join("")}</ul>`;
}

function renderJoin() {
  const s = S.state;
  const full = s.players.length >= 4;
  // Don't wipe what the person is typing when an update arrives: refresh only the list.
  if ($("#name") && !full) {
    const pl = $("#plist");
    if (pl) pl.innerHTML = s.players.length ? `<h3>کسانی که آمده‌اند</h3>${playersList(s)}` : "";
    return;
  }
  app.innerHTML = `<div class="wrap">
    <div class="brand">${LOGO}<h1>گوشه</h1></div>
    <div class="card">
      ${full ? `<p>${ERRORS.full}</p>` : `
      <h2>به بازی خوش آمدید</h2>
      <label for="name">اسم شما:</label>
      <input type="text" id="name" maxlength="20" autocomplete="nickname" value="${esc(store.get("name") || "")}" placeholder="اسم خود را بنویسید">
      <button class="btn primary big" id="join">ورود به بازی</button>
      <p class="muted" id="err"></p>`}
    </div>
    <div class="card" id="plist">${s.players.length ? `<h3>کسانی که آمده‌اند</h3>${playersList(s)}` : ""}</div>
    <button class="btn ghost" id="rules">قوانین بازی</button>
  </div>`;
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
    <div class="brand">${LOGO}<h1>گوشه</h1></div>
    <div class="card"><h2>این بازی شروع شده است</h2>
      <p>اگر قبلاً در این بازی بودید (مثلاً با گوشی دیگری)، روی اسم خودتان بزنید:</p>
      ${s.players.map((p, i) => p.bot ? "" : `<button class="btn" data-seat="${i}">من ${esc(p.name)} هستم</button>`).join("")}
    </div>
    <button class="btn ghost" id="watch">فقط تماشا می‌کنم</button>
  </div>`;
  app.querySelectorAll("[data-seat]").forEach((b) => (b.onclick = async () => {
    const seat = +b.dataset.seat;
    if (!confirm(`مطمئنید که شما ${s.players[seat].name} هستید؟`)) return;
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
  const text = `بیا با هم «گوشه» بازی کنیم! روی این لینک بزن و اسمت را بنویس:\n${link}`;
  return `<div class="link">${esc(link)}</div>
    <div class="share">
      <a class="btn" style="background:#d7f0dc" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">واتساپ</a>
      <a class="btn" style="background:#d6eaf7" target="_blank" rel="noopener" href="https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("بیا با هم «گوشه» بازی کنیم!")}">تلگرام</a>
      <button class="btn" data-copy="${esc(link)}">کپی لینک</button>
      ${navigator.share ? `<button class="btn" data-share="1">اشتراک…</button>` : ""}
    </div>`;
}
function wireShare(root, code) {
  root.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = () => copyText(b.dataset.copy, b)));
  root.querySelectorAll("[data-share]").forEach((b) => (b.onclick = () =>
    navigator.share({ title: "گوشه", text: "بیا با هم «گوشه» بازی کنیم!", url: roomLink(code) }).catch(() => {})));
}
function copyText(text, btn) {
  const done = (ok) => { if (btn) { const t = btn.textContent; btn.textContent = ok ? "کپی شد ✓" : "کپی نشد"; setTimeout(() => (btn.textContent = t), 1800); } };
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
    <div class="brand" style="margin:8px 0 14px">${LOGO}<h1>گوشه</h1></div>
    <div class="card"><h2>دعوت از خانواده</h2>
      <p class="muted">این لینک را بفرستید. هر کس بازش کند و اسمش را بنویسد وارد بازی می‌شود (۲ تا ۴ نفر).</p>
      ${shareButtons(s.code)}
    </div>
    <div class="card"><h3>بازیکن‌ها (${fa(n)} از ۴)</h3>${playersList(s, host)}
      ${host && n < 4 ? `<button class="btn" id="addBot" style="margin-top:10px">${BOT} افزودن ربات</button>` : ""}</div>
    <div class="card" id="voiceCard">${voiceCardHTML()}</div>
    <div class="card"><h3>تنظیمات</h3>${settingsHTML(host, true)}</div>
    ${host
      ? (n < 4
          ? `<button class="btn primary big" id="startFill">شروع بازی (${fa(4 - n)} جای خالی با ربات)</button>
             ${n >= 2 ? `<button class="btn ghost" id="start">شروع با همین ${fa(n)} بازیکن، بدون ربات</button>` : ""}
             <p class="muted" style="text-align:center">می‌توانید منتظر بمانید تا بقیه بیایند، یا همین الان با ربات‌ها بازی کنید.</p>`
          : `<button class="btn primary big" id="start">شروع بازی با ${fa(n)} نفر</button>`)
      : `<div class="card"><p>منتظر بمانید تا <b>${esc(s.players[0].name)}</b> بازی را شروع کند.</p></div>`}
    <button class="btn ghost" id="rules">قوانین بازی</button>
    <button class="btn small" id="leave" style="margin:12px auto 0">خروج از این بازی</button>
  </div>`;
  wireShare(app, s.code);
  $("#rules").onclick = showRules;
  const act = (btn, body) => btn && (btn.onclick = async () => {
    btn.disabled = true;
    const res = await post(S.code, body);
    if (res.error) { alert(errText(res.error)); btn.disabled = false; } else setState(res.state);
  });
  wireSettings(app);
  wireVoiceCard();
  act($("#start"), { type: "start" });
  act($("#startFill"), { type: "start", fill: true });
  act($("#addBot"), { type: "addBot" });
  app.querySelectorAll("[data-rmbot]").forEach((b) => act(b, { type: "removeBot", seat: +b.dataset.rmbot }));
  $("#leave").onclick = async () => {
    if (!confirm("از این بازی خارج می‌شوید؟")) return;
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
          <button class="btn vbtn" id="voiceBtn" aria-label="گفتگوی صوتی">🎤</button>
          <button class="btn menu" id="menuBtn" aria-label="منو">☰</button>
        </div>
        <div id="scores" class="scores"></div>
      </div>
      <div class="boardwrap"><div id="board" class="board" dir="ltr" role="grid" aria-label="صفحهٔ بازی"></div></div>
      <div class="side">
        <div id="msg" class="msg"></div>
        <div id="over"></div>
        <div id="controls" class="controls">
          <button class="btn" id="rot">⟳ چرخش</button>
          <button class="btn" id="flip">⇋ آینه</button>
          <button class="btn confirm" id="ok">✓ تأیید</button>
          <button class="btn" id="cancel" aria-label="لغو">✕</button>
        </div>
        <div id="nudge" class="nudge">
          <button class="btn" data-d="0,-1" aria-label="چپ">←</button>
          <button class="btn" data-d="-1,0" aria-label="بالا">↑</button>
          <button class="btn" data-d="1,0" aria-label="پایین">↓</button>
          <button class="btn" data-d="0,1" aria-label="راست">→</button>
        </div>
        <div class="trayrow">
          <div id="tabs" class="tabs"></div>
          <div id="tray" class="tray"></div>
        </div>
        <div class="net" id="net"></div>
        <div class="footer">
          <button class="btn small" id="rulesBtn">قوانین</button>
          <button class="btn small" id="shareBtn">دعوت / لینک</button>
          <button class="btn small" id="setBtn">تنظیمات</button>
          <a class="btn small" href="#">صفحهٔ اول</a>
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
    board.addEventListener("click", (e) => {
      const rect = board.getBoundingClientRect();
      const inner = rect.width - 10; // 5px border each side
      const c = Math.floor(((e.clientX - rect.left - 5) / inner) * R.SIZE);
      const r = Math.floor(((e.clientY - rect.top - 5) / inner) * R.SIZE);
      if (R.inBounds(r, c)) tapCell(r, c);
    });
    $("#rot").onclick = () => turnPiece(R.rotateT);
    $("#flip").onclick = () => turnPiece(R.flipT);
    $("#cancel").onclick = () => { resetSelection(); S.note = null; renderGame(); };
    $("#ok").onclick = confirmMove;
    app.querySelectorAll("#nudge [data-d]").forEach((b) => (b.onclick = () => {
      if (!S.pos) return;
      const [dr, dc] = b.dataset.d.split(",").map(Number);
      S.pos = { row: S.pos.row + dr, col: S.pos.col + dc };
      S.anchor = null; S.options = [];
      renderGame();
    }));
    $("#rulesBtn").onclick = showRules;
    $("#shareBtn").onclick = showShare;
    $("#setBtn").onclick = showSettings;
    $("#voiceBtn").onclick = voiceTap;
    // On phones the footer is folded into this menu, to keep the whole game on one screen.
    $("#menuBtn").onclick = () => {
      const m = openModal(`<h2>منو</h2><div class="net" id="menuNet"></div>
        <button class="btn" id="mVoice">🎤 گفتگوی صوتی</button>
        <button class="btn" id="mRules">قوانین بازی</button>
        <button class="btn" id="mShare">دعوت / لینک بازی</button>
        <button class="btn" id="mSet">تنظیمات</button>
        <a class="btn" href="#" id="mHome">صفحهٔ اول</a>`);
      m.querySelector("#menuNet").innerHTML = $("#net").innerHTML;
      m.querySelector("#mVoice").onclick = showVoice;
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
voice.onchange = () => {
  if (!S.state) return;
  if (S.state.phase === "lobby") { const c = $("#voiceCard"); if (c) { c.innerHTML = voiceCardHTML(); wireVoiceCard(); } }
  else renderVoice();
  const m = $("#voiceModal"); if (m) m.innerHTML = voiceModalBody();
  if (m) wireVoiceModal();
};

const MIC_HELP = "میکروفون در دسترس نیست. وقتی مرورگر پرسید، اجازهٔ میکروفون را بدهید. اگر بازی را داخل واتساپ یا تلگرام باز کرده‌اید، آن را در کروم یا سافاری باز کنید.";

async function startVoice() {
  const s = S.state;
  if (!s || s.you === null) return;
  const ok = await joinVoice(API, S.code, s.you, s.players[s.you].name);
  if (ok) post(S.code, { type: "voice", on: true }).then((r) => r.state && setState(r.state));
  else if (voice.error === "mic") alert(MIC_HELP);
}
function stopVoice() {
  const code = S.code;
  leaveVoice();
  if (code && S.token) post(code, { type: "voice", on: false }).then((r) => r.state && setState(r.state));
}
function voiceTap() {
  if (voice.joining) return;
  if (!voice.on) startVoice(); else showVoice();
}

let voiceSyncAt = 0;
function syncVoicePresence(prev, s) {
  if (s.you === null || !s.players[s.you]) return;
  const mine = !!s.players[s.you].voice;
  // Keep what the others see in step with what this page is really doing.
  if (Date.now() - voiceSyncAt > 5000 && !voice.joining && mine !== voice.on) {
    voiceSyncAt = Date.now();
    post(S.code, { type: "voice", on: voice.on });
  }
  // Tell people not in the call when someone joins it.
  if (prev && !voice.on && s.phase === "playing") {
    s.players.forEach((p, i) => {
      if (i !== s.you && p.voice && !(prev.players[i] && prev.players[i].voice)) note(`${esc(p.name)} وارد گفتگوی صوتی شد. برای پیوستن، دکمهٔ 🎤 را بزنید.`, "ok");
    });
  }
}

function voiceMembers() {
  const s = S.state;
  return s.players.map((p, i) => ({ p, i })).filter((x) => x.p.voice || (voice.on && x.i === s.you));
}
function memberLine({ p, i }) {
  const s = S.state;
  const talking = voice.speaking.has(i);
  const status = i === s.you ? (voice.muted ? "میکروفون شما خاموش است" : "شما") : voice.on ? (voice.connected.has(i) ? "وصل" : "در حال وصل شدن…") : "";
  return `<li class="${talking ? "talking" : ""}"><span class="mic">${talking ? "🔊" : "🎤"}</span><b>${esc(p.name)}</b><span class="muted">${status}</span></li>`;
}
function voiceCardHTML() {
  const s = S.state, members = voiceMembers();
  const list = members.length ? `<ul class="vlist">${members.map(memberLine).join("")}</ul>` : `<p class="muted">هنوز کسی در گفتگوی صوتی نیست.</p>`;
  const btns = voice.on
    ? `<div class="row"><button class="btn" id="vMute">${voice.muted ? "🎤 روشن کردن میکروفون" : "🔇 خاموش کردن میکروفون"}</button><button class="btn" id="vLeave">خروج از گفتگو</button></div>`
    : `<button class="btn primary" id="vJoin" ${voice.joining ? "disabled" : ""}>${voice.joining ? "در حال وصل شدن…" : "🎤 ورود به گفتگوی صوتی"}</button>`;
  return `<h3>گفتگوی صوتی</h3>${list}${s.you === null ? "" : btns}
    ${voice.error === "net" ? `<p class="muted">اتصال صدا قطع شد؛ دوباره وصل می‌شویم…</p>` : ""}`;
}
function wireVoiceCard(root = document) {
  const j = root.querySelector("#vJoin"), mu = root.querySelector("#vMute"), l = root.querySelector("#vLeave");
  if (j) j.onclick = startVoice;
  if (mu) mu.onclick = () => setMuted(!voice.muted);
  if (l) l.onclick = stopVoice;
}
function voiceModalBody() { return voiceCardHTML(); }
function wireVoiceModal() { wireVoiceCard($("#voiceModal")); }
function showVoice() {
  openModal(`<div id="voiceModal">${voiceModalBody()}</div>`);
  wireVoiceModal();
}

function renderVoice() {
  const b = $("#voiceBtn");
  if (!b || !S.state) return;
  const s = S.state;
  const others = s.players.some((p, i) => i !== s.you && p.voice);
  b.className = "btn vbtn" + (voice.on ? (voice.muted ? " muted" : " live") : others ? " invite" : "") + (voice.joining ? " joining" : "");
  b.textContent = voice.joining ? "…" : voice.on && voice.muted ? "🔇" : "🎤";
  b.style.display = s.you === null ? "none" : "";
  app.querySelectorAll(".chip[data-seat]").forEach((c) => c.classList.toggle("talking", voice.speaking.has(+c.dataset.seat)));
}

function showSettings() { const m = openModal(`<h2>تنظیمات</h2>${settingsHTML(you() === 0, false)}`); wireSettings(m); }

function curColor() { return game().turn; }
function previewCells() { return S.sel && S.pos ? R.placementCells(S.sel.piece, S.sel.orient, S.pos.row, S.pos.col) : null; }
function previewError() {
  const cells = previewCells();
  if (!cells) return null;
  const g = game();
  return R.checkPlacement(g.board, curColor(), cells, R.isFirst(g, curColor()));
}

function seatName(seat) { const p = S.state.players[seat]; return p ? p.name : "؟"; }

function renderTurn() {
  const g = game(), el = $("#turn");
  if (g.over) {
    el.className = "turn"; el.style.background = "var(--wood)";
    el.innerHTML = `🏁 بازی تمام شد!`;
    return;
  }
  const color = g.turn, ctrl = g.controller, shared = R.seatOfColor(g.playerCount, color) === -1;
  const ctrlP = S.state.players[ctrl] || {};
  const online = ctrlP.online;
  el.style.background = `var(--c${color})`;
  el.className = "turn" + (myTurn() ? " mine" : "");
  const colorTxt = shared ? `رنگ مشترک ${COLOR_NAMES[color]}` : `رنگ ${COLOR_NAMES[color]}`;
  el.innerHTML = myTurn()
    ? `<span class="sw" style="background:var(--c${color})"></span><div>نوبت شماست!<small>${colorTxt}</small></div>`
    : ctrlP.bot
      ? `<span class="sw" style="background:var(--c${color})"></span><div>نوبت ${BOT} ${esc(seatName(ctrl))} ${botLabel(ctrlP)}<small>${colorTxt} — در حال فکر کردن…</small></div>`
      : `<span class="sw" style="background:var(--c${color})"></span><div>نوبت ${esc(seatName(ctrl))}<small>${colorTxt}${online ? "" : " — الان آنلاین نیست؛ بازی منتظرش می‌ماند"}</small></div>`;
}

function renderScores() {
  const g = game(), s = S.state;
  $("#scores").style.setProperty("--np", s.players.length);
  $("#scores").innerHTML = s.players.map((p, i) => {
    const cols = R.colorsOfSeat(g.playerCount, i);
    const active = !g.over && g.controller === i;
    return `<div class="chip${active ? " active" : ""}${p.voice ? " invoice" : ""}" data-seat="${i}">
      <span class="cols">${cols.map((c) => `<span class="dot" style="background:var(--c${c})"></span>`).join("")}</span>
      <span class="nm">${p.bot ? `<span class="botmark">${BOT} </span>` : ""}${esc(p.name)}<span class="extra">${p.bot ? " " + botLabel(p) : ""}${i === s.you ? " (شما)" : ""}</span></span>
      <span class="sc">${num(g.scores[i])}${p.voice ? ` <span class="mic" aria-label="در گفتگوی صوتی">🎤</span>` : ""}</span>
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
}

function note(text, kind) { S.note = text; S.noteKind = kind || ""; }

function renderMsg() {
  const el = $("#msg"), g = game();
  let text, kind = "";
  if (S.note) { text = S.note; kind = S.noteKind; }
  else if (g.over) text = "بازی تمام شد. امتیازها را پایین ببینید.";
  else if (you() === null) text = "شما در حال تماشای بازی هستید.";
  else if (!myTurn() && S.state.players[g.controller] && S.state.players[g.controller].bot) text = "ربات دارد حرکتش را می‌زند…";
  else if (!myTurn()) text = `منتظر نوبت ${esc(seatName(g.controller))} بمانید. هر وقت نوبت شما شد، اینجا خبر می‌دهیم.`;
  else if (S.sending) text = "در حال فرستادن حرکت…";
  else if (!S.sel) text = "۱. یک قطعه انتخاب کنید.";
  else if (!S.pos) {
    if (!settings().hints) text = "۲. روی صفحه، جایی که می‌خواهید قطعه برود بزنید.";
    else text = computeHighlights().size
      ? "۲. روی یکی از نقطه‌های روی صفحه بزنید."
      : "این قطعه در این جهت جا نمی‌شود. «چرخش» یا «آینه» را بزنید یا قطعهٔ دیگری انتخاب کنید.";
  } else {
    const err = previewError();
    if (err) { text = ERRORS[err] + " جای دیگری بزنید یا بچرخانید."; kind = "err"; }
    else { text = "۳. اگر جایش درست است، «تأیید» را بزنید." + (S.options.length > 1 ? " (برای حالت دیگر، دوباره همان‌جا بزنید.)" : ""); kind = "ok"; }
  }
  el.className = "msg" + (kind ? " " + kind : "");
  el.innerHTML = text;
}

function renderControls() {
  const mine = myTurn() && !S.sending;
  // Hidden rather than removed, so the upright phone layout keeps their space and nothing jumps.
  $("#controls").classList.toggle("off", !myTurn());
  $("#rot").disabled = !mine || !S.sel;
  $("#flip").disabled = !mine || !S.sel;
  $("#cancel").disabled = !mine || !S.sel;
  $("#ok").disabled = !mine || !S.pos || previewError() !== null;
  $("#nudge").classList.toggle("off", !(mine && S.pos));
}

// Upright phones: the board gets whatever height is left after everything else,
// keeping at least 76px for one row of pieces.
const PHONE_UPRIGHT = matchMedia("(max-width: 899px) and (orientation: portrait)");
function fitBoard() {
  const board = $("#board"), gameEl = app.querySelector(".game");
  if (!board || !gameEl) return;
  if (!PHONE_UPRIGHT.matches || gameEl.classList.contains("ended")) { board.style.width = ""; return; }
  const h = (sel) => { const e = gameEl.querySelector(sel); return e ? e.offsetHeight : 0; };
  const gap = 6, pad = 12, trayMin = innerWidth >= 600 ? 146 : 76; // tablets: keep two rows of pieces
  const other = h(".top") + h("#msg") + h("#controls") + h("#nudge") + trayMin + gap * 5 + pad;
  const size = Math.max(220, Math.min(innerWidth - 16, 880, innerHeight - other));
  board.style.width = size + "px";
}
addEventListener("resize", () => fitBoard());
PHONE_UPRIGHT.addEventListener?.("change", () => fitBoard());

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
    `<button class="btn${c === S.trayColor ? " on" : ""}" data-c="${c}" style="background:var(--c${c}s)"><span class="tl">قطعه‌های </span>${COLOR_NAMES[c]}</button>`).join("") : "";
  tabs.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => {
    if (myTurn()) return; // on your turn the tray follows the color that moves
    S.trayColor = +b.dataset.c; renderTray();
  }));

  const color = S.trayColor;
  if (color === null || color === undefined) { tray.innerHTML = `<div class="empty">شما قطعه‌ای ندارید (تماشاگر).</div>`; return; }
  const canPick = myTurn() && color === g.turn && !S.sending;
  const pieces = [...g.remaining[color]].sort((a, b) => R.PIECE_SIZES[b] - R.PIECE_SIZES[a] || a - b);
  if (!pieces.length) { tray.innerHTML = `<div class="empty">همهٔ قطعه‌های این رنگ روی صفحه است! 🎉</div>`; return; }
  const stuck = canPick ? stuckPieces(color) : new Set();
  tray.innerHTML = pieces.map((p) => {
    const sel = S.sel && S.sel.piece === p;
    const orient = sel ? S.sel.orient : 0;
    return `<button class="piece${sel ? " sel" : ""}${stuck.has(p) ? " stuck" : ""}" data-p="${p}" ${canPick ? "" : "disabled"}
      aria-label="قطعهٔ ${fa(R.PIECE_SIZES[p])} خانه‌ای">${pieceSVG(p, orient, color)}</button>`;
  }).join("");
  tray.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => selectPiece(+b.dataset.p)));
}

function renderNet() {
  const el = $("#net");
  if (!el) return;
  const m = conn.mode;
  const [cls, txt] = m === "live" ? ["online", "متصل"] : m === "poll" ? ["online", "متصل (حالت کم‌سرعت)"] : m === "offline" ? ["offline", "اتصال قطع است؛ دوباره وصل می‌شویم…"] : ["offline", "در حال اتصال…"];
  el.innerHTML = `<span><span class="dot ${cls}"></span> ${txt}</span><span>کد بازی: <bdi class="num">${esc(S.code)}</bdi></span>`;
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
  el.innerHTML = `<div class="card over"><h2>نتیجهٔ بازی</h2><ol class="rank">${order.map((o, k) => `<li>
      <span>${medals[place[k]] || fa(place[k] + 1)}</span>
      <span class="cols">${R.colorsOfSeat(g.playerCount, o.i).map((c) => `<span class="dot" style="background:var(--c${c});border-radius:3px"></span>`).join("")}</span>
      <b>${o.p.bot ? BOT + " " : ""}${esc(o.p.name)}${o.p.bot ? " " + botLabel(o.p) : ""}</b><span>${num(o.sc)}</span></li>`).join("")}</ol>
    ${s.you === 0 ? `<button class="btn primary big" id="again">یک دست دیگر!</button>` : `<p class="muted">برای دست بعدی، ${esc(s.players[0].name)} باید «یک دست دیگر» را بزند.</p>`}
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
  if (S.sel && S.sel.piece === p) { resetSelection(); return renderGame(); }
  S.sel = { piece: p, orient: 0 };
  S.pos = null; S.anchor = null; S.options = [];
  renderGame();
}

function tapCell(r, c) {
  if (!myTurn() || S.sending) return;
  if (!S.sel) { note("اول یک قطعه از پایین انتخاب کنید.", ""); return renderGame(); }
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
  if (res.error === "network") note(ERRORS.network + " قطعه هنوز انتخاب است؛ دوباره «تأیید» را بزنید.", "err");
  else { note(errText(res.error), "err"); if (res.error === "stale" || res.error === "not-your-turn") resetSelection(); }
  if (res.state) setState(res.state); else renderGame();
}

// ---------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------
function openModal(html) {
  const m = $("#modal");
  m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}<button class="btn primary" id="closeModal">بستن</button></div>`;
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
  openModal(`<h2>قوانین «گوشه»</h2>
    <ul>
      <li>هر رنگ <b>۲۱ قطعه</b> دارد. هدف این است که تا جای ممکن قطعه‌های بیشتری روی صفحه بگذارید.</li>
      <li><b>اولین قطعه</b> هر رنگ باید <b>خانهٔ گوشهٔ</b> همان رنگ را بپوشاند (خانه‌ای که کم‌رنگ رنگی شده).</li>
      <li>بعد از آن، هر قطعهٔ تازه باید دست‌کم <b>از یک گوشه</b> به قطعه‌ای از رنگ خودتان بچسبد،
        ولی <b>هیچ‌وقت از پهلو</b> به رنگ خودتان نچسبد. چسبیدن به رنگ‌های دیگر آزاد است.</li>
    </ul>
    <div class="illus">
      <div>${miniGrid([[1, 1, 0], [1, 2, 0], [2, 3, 0], [3, 3, 0]])}<span class="yes">✓ درست</span><br>گوشه‌به‌گوشه</div>
      <div>${miniGrid([[1, 1, 0], [1, 2, 0], [2, 2, 0], [2, 3, 0]])}<span class="no">✗ غلط</span><br>پهلوبه‌پهلو</div>
      <div>${miniGrid([[1, 1, 0], [1, 2, 0], [2, 2, 2], [2, 3, 2]])}<span class="yes">✓ درست</span><br>رنگ دیگر</div>
    </div>
    <ul>
      <li>اگر هیچ جایی برای قطعه‌هایتان نماند، آن رنگ <b>خودکار</b> کنار می‌رود. وقتی هیچ‌کس حرکتی نداشته باشد، بازی تمام می‌شود.</li>
      <li><b>امتیاز:</b> برای هر خانهٔ باقی‌مانده در دستتان ۱ امتیاز کم می‌شود. اگر همهٔ ۲۱ قطعه را بگذارید ۱۵ امتیاز جایزه می‌گیرید،
        و اگر آخرین قطعه‌تان تک‌خانه باشد ۵ امتیاز دیگر.</li>
      <li><b>۲ نفر:</b> هر نفر دو رنگ دارد. <b>۳ نفر:</b> رنگ چهارم مشترک است؛ به نوبت آن را حرکت می‌دهید و امتیازی ندارد.</li>
    </ul>
    <h3>چطور حرکت کنم؟</h3>
    <ol>
      <li>از پایین صفحه یک قطعه انتخاب کنید.</li>
      <li>با «چرخش» و «آینه» جهتش را عوض کنید.</li>
      <li>روی یکی از نقطه‌های صفحه بزنید تا جای قطعه را ببینید. با فلش‌ها می‌توانید جابه‌جایش کنید.</li>
      <li>اگر درست بود، «تأیید» را بزنید.</li>
    </ol>
    <p class="muted">لازم نیست همه با هم آنلاین باشند: هر وقت نوبتتان شد، لینک را باز کنید و حرکتتان را بزنید.</p>`);
}

function showShare() {
  const m = openModal(`<h2>دعوت و لینک بازی</h2><p class="muted">با این لینک هر کس می‌تواند بازی را ببیند یا (اگر قبلاً بازیکن بوده) به جای خودش برگردد.</p>${shareButtons(S.code)}`);
  wireShare(m, S.code);
}

// ---------------------------------------------------------------------------
route();
