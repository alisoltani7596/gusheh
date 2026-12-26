import { DurableObject } from "cloudflare:workers";
import { newGame, applyMove, controllerSeat, seatScores, chooseBotMove, BOT_LEVELS } from "../public/js/rules.js";

// Pages that may call this API from another origin (the game is also served from GitHub Pages).
const ALLOWED_ORIGINS = ["https://alisoltani7596.github.io"];
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
const ROOM_TTL_MS = 120 * 24 * 3600 * 1000; // rooms vanish after 4 months without activity
const ONLINE_MS = 25000;
const BOT_DELAY_MS = 1300; // pause before a bot moves, so people can follow along
const TURN_TTL_S = 3 * 3600; // relay passwords expire after 3 hours
const TURN_DAILY_CAP = 300; // at most this many relay passwords per day
const ACTIVE_MS = 6000; // a player seen this recently has the game open right now
const HARD_WAIT_MS = 8000; // hard bots think in a player's browser; after this the server plays instead
const BOT_NAMES = ["ربات ۱", "ربات ۲", "ربات ۳"];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

// ---------------------------------------------------------------------------
// One Durable Object per game room. Holds the whole room in a single storage key.
// ---------------------------------------------------------------------------
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.lastSeen = new Map(); // seat -> ms (in memory only; fine to lose on eviction)
    this.voiceSeats = new Set(); // seats in the voice chat (in memory; the page re-announces itself)
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get("room")) || null;
    });
  }

  async save() {
    this.room.version++;
    this.room.updated = Date.now();
    await this.ctx.storage.put("room", this.room);
    // One alarm does both jobs: the next bot move, or deleting the room after long inactivity.
    await this.ctx.storage.setAlarm(Date.now() + this.alarmDelay());
    this.broadcast();
  }

  alarmDelay() {
    const bot = this.botToMove();
    if (!bot) return ROOM_TTL_MS;
    if (this.botLevel(bot) !== "hard") return BOT_DELAY_MS;
    // A hard bot's move comes from a player's browser. With nobody online it simply waits
    // until someone opens the game again (see wakeHardBot).
    return this.humansOnline() ? HARD_WAIT_MS : ROOM_TTL_MS;
  }

  // Someone has the game open right now: a live connection, or a check-in in the last few
  // seconds (open pages check in every 3 seconds when they have no live connection).
  humansOnline() {
    const seats = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a && a.seat !== null && a.seat !== undefined) seats.add(a.seat);
    }
    return this.room.players.some((p, i) => !p.bot && (seats.has(i) || Date.now() - (this.lastSeen.get(i) || 0) < ACTIVE_MS));
  }

  // A player just came online: if a hard bot is waiting, give their browser time to think,
  // and keep the server's backup move behind it in case that browser never answers.
  async wakeHardBot() {
    const bot = this.botToMove();
    if (!bot || this.botLevel(bot) !== "hard") return;
    const due = Date.now() + HARD_WAIT_MS;
    const current = await this.ctx.storage.getAlarm();
    if (!current || current > due) await this.ctx.storage.setAlarm(due);
  }

  botLevel(p) { return p.level || this.room.botLevel || "medium"; }

  botToMove() {
    const r = this.room;
    if (!r || r.phase !== "playing" || !r.game || r.game.over) return false;
    const p = r.players[controllerSeat(r.game)];
    return p && p.bot ? p : null;
  }

  async alarm() {
    if (!this.room) return;
    const waiting = this.botToMove();
    const abandoned = Date.now() - this.room.updated >= ROOM_TTL_MS - 60000;
    if (waiting && this.botLevel(waiting) === "hard" && !this.humansOnline()) {
      // Nobody is here to think for it: wait for someone to come back (or for the room to expire).
      if (!abandoned) {
        await this.ctx.storage.setAlarm(this.room.updated + ROOM_TTL_MS);
        return;
      }
    } else if (waiting) {
      const g = this.room.game;
      const bot = this.room.players[controllerSeat(g)];
      // The server only runs the light bots. A hard bot gets a medium move here only when a
      // player is online but their browser did not send its move in time.
      const level = this.botLevel(bot) === "easy" ? "easy" : "medium";
      const mv = chooseBotMove(g, level);
      if (mv) applyMove(g, controllerSeat(g), mv);
      if (g.over) this.room.phase = "over";
      await this.save();
      return;
    }
    if (this.room && Date.now() - this.room.updated < ROOM_TTL_MS - 60000) return;
    await this.ctx.storage.deleteAll();
    this.room = null;
  }

  seatOf(token) {
    if (!this.room || typeof token !== "string" || !token) return null;
    const s = this.room.players.findIndex((p) => p.tokens.includes(token));
    return s < 0 ? null : s;
  }

  isOnline(seat) {
    if (this.room.players[seat] && this.room.players[seat].bot) return true;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a && a.seat === seat) return true;
    }
    return Date.now() - (this.lastSeen.get(seat) || 0) < ONLINE_MS;
  }

  view(seat) {
    const r = this.room;
    const g = r.game;
    return {
      code: r.code,
      version: r.version,
      phase: r.phase,
      you: seat,
      players: r.players.map((p, i) => ({ name: p.name, bot: !!p.bot, level: p.bot ? p.level || r.botLevel || "medium" : undefined, online: this.isOnline(i), voice: !p.bot && this.voiceSeats.has(i) && this.isOnline(i) })),
      game: g && {
        playerCount: g.playerCount,
        board: g.board,
        remaining: g.remaining,
        done: g.done,
        lastPiece: g.lastPiece,
        turn: g.turn,
        moveNo: g.moveNo,
        sharedCount: g.sharedCount,
        lastMove: g.lastMove,
        over: g.over,
        controller: g.over ? null : controllerSeat(g),
        scores: seatScores(g),
        log: g.log.slice(-8),
      },
      round: r.round,
      settings: { botLevel: r.botLevel || "medium", hints: r.hints !== false },
    };
  }

  broadcast() {
    if (!this.room) return;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() || {};
      try { ws.send(JSON.stringify({ type: "state", state: this.view(a.seat ?? null) })); } catch {}
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const op = url.pathname.split("/").pop();

    if (op === "init") {
      if (this.room) return json({ error: "exists" }, 409);
      this.room = {
        code: url.searchParams.get("code"),
        created: Date.now(),
        updated: Date.now(),
        version: 0,
        phase: "lobby",
        players: [],
        game: null,
        round: 1,
        botLevel: "medium",
        hints: true,
      };
      await this.save();
      return json({ ok: true, code: this.room.code });
    }

    if (!this.room) return json({ error: "no-room" }, 404);

    if (op === "ws") {
      if (request.headers.get("Upgrade") !== "websocket") return json({ error: "expected-websocket" }, 426);
      const seat = this.seatOf(url.searchParams.get("token"));
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ seat });
      server.send(JSON.stringify({ type: "state", state: this.view(seat) }));
      if (seat !== null) { this.broadcastPresenceSoon(); await this.wakeHardBot(); }
      return new Response(null, { status: 101, webSocket: client });
    }

    if (op === "state") {
      const seat = this.seatOf(url.searchParams.get("token"));
      if (seat !== null) {
        const wasOnline = this.isOnline(seat);
        this.lastSeen.set(seat, Date.now());
        if (!wasOnline) this.broadcastPresenceSoon();
        await this.wakeHardBot();
      }
      return json(this.view(seat));
    }

    if (op === "action" && request.method === "POST") {
      let body;
      try { body = JSON.parse(await request.text()); } catch { return json({ error: "bad-json" }, 400); }
      body = body || {};
      const res = await this.action(body);
      const seat = "seat" in res ? res.seat : this.seatOf(body.token);
      if (seat !== null && seat !== undefined) this.lastSeen.set(seat, Date.now());
      return json({ ...res, state: this.view(seat ?? null) }, res.error ? 400 : 200);
    }

    return json({ error: "not-found" }, 404);
  }

  broadcastPresenceSoon() {
    // Small delay so a reconnecting client's own socket is registered first.
    setTimeout(() => this.broadcast(), 50);
  }

  async action(body) {
    const r = this.room;
    const seat = this.seatOf(body.token);

    switch (body.type) {
      case "join": {
        if (seat !== null) return { ok: true, seat, token: body.token };
        if (r.phase !== "lobby") return { error: "started" };
        if (r.players.length >= 4) return { error: "full" };
        const name = String(body.name || "").replace(/\s+/g, " ").trim().slice(0, 20);
        if (!name) return { error: "name" };
        const token = crypto.randomUUID();
        r.players.push({ name, tokens: [token] });
        await this.save();
        return { ok: true, seat: r.players.length - 1, token };
      }

      // Take over an existing seat from a new phone (family game: trust by name).
      case "claim": {
        const s = body.seat;
        if (!Number.isInteger(s) || s < 0 || s >= r.players.length || r.players[s].bot) return { error: "bad-seat" };
        const token = crypto.randomUUID();
        r.players[s].tokens = [...r.players[s].tokens.slice(-4), token];
        await this.ctx.storage.put("room", r);
        return { ok: true, seat: s, token };
      }

      case "leave": {
        if (seat === null || r.phase !== "lobby") return { error: "cannot-leave" };
        r.players.splice(seat, 1);
        // Keep a person (not a bot) in seat 0 so someone can start; drop bots if no people are left.
        const people = r.players.filter((p) => !p.bot), bots = r.players.filter((p) => p.bot);
        r.players = people.length ? [...people, ...bots] : [];
        await this.save();
        return { ok: true, seat: null };
      }

      // Game creator's settings; can be changed at any time.
      case "settings": {
        if (seat !== 0) return { error: "host-only" };
        if (body.botLevel !== undefined) {
          if (!BOT_LEVELS.includes(body.botLevel)) return { error: "bad-setting" };
          if (body.seat !== undefined) {
            // One bot's level
            const p = r.players[body.seat];
            if (!p || !p.bot) return { error: "bad-seat" };
            p.level = body.botLevel;
          } else {
            r.botLevel = body.botLevel; // level for bots added from now on
          }
        }
        if (body.hints !== undefined) r.hints = !!body.hints;
        await this.save();
        return { ok: true };
      }

      case "addBot": {
        if (seat !== 0) return { error: "host-only" };
        if (r.phase !== "lobby") return { error: "started" };
        if (r.players.length >= 4) return { error: "full" };
        this.addBot();
        await this.save();
        return { ok: true };
      }

      case "removeBot": {
        if (seat !== 0) return { error: "host-only" };
        if (r.phase !== "lobby") return { error: "started" };
        const s = body.seat;
        if (!Number.isInteger(s) || !r.players[s] || !r.players[s].bot) return { error: "bad-seat" };
        r.players.splice(s, 1);
        await this.save();
        return { ok: true };
      }

      case "start": {
        if (seat !== 0) return { error: "host-only" };
        if (r.phase !== "lobby") return { error: "started" };
        if (body.fill) while (r.players.length < 4) this.addBot(); // empty seats become bots
        if (r.players.length < 2) return { error: "need-players" };
        r.game = newGame(r.players.length);
        r.phase = "playing";
        await this.save();
        return { ok: true };
      }

      case "move": {
        if (seat === null) return { error: "not-player" };
        if (r.phase !== "playing") return { error: "not-playing" };
        const g = r.game;
        // Idempotent retries: the client sends the move number it saw.
        if (body.moveNo !== g.moveNo) {
          const lm = g.lastMove;
          if (lm && body.moveNo === lm.moveNo && lm.seat === seat && lm.piece === body.piece) return { ok: true, repeat: true };
          return { error: "stale" };
        }
        const res = applyMove(g, seat, body);
        if (res.error) return res;
        if (g.over) r.phase = "over";
        await this.save();
        return { ok: true };
      }

      // A player's browser sends the move it worked out for a (hard) bot. Checked like any move.
      case "botMove": {
        if (seat === null) return { error: "not-player" };
        if (r.phase !== "playing" || !this.botToMove()) return { error: "stale" };
        const g = r.game;
        if (body.moveNo !== g.moveNo) return { error: "stale" };
        const res = applyMove(g, controllerSeat(g), body);
        if (res.error) return res;
        if (g.over) r.phase = "over";
        await this.save();
        return { ok: true };
      }

      // Who is in the voice chat, so the others see it and can join.
      case "voice": {
        if (seat === null) return { error: "not-player" };
        if (body.on) this.voiceSeats.add(seat); else this.voiceSeats.delete(seat);
        this.broadcast();
        return { ok: true };
      }

      case "rematch": {
        if (seat !== 0) return { error: "host-only" };
        if (r.phase !== "over") return { error: "not-over" };
        r.game = newGame(r.players.length);
        r.phase = "playing";
        r.round++;
        await this.save();
        return { ok: true };
      }

      default:
        return { error: "unknown" };
    }
  }

  addBot() {
    const used = new Set(this.room.players.filter((p) => p.bot).map((p) => p.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) || "ربات";
    this.room.players.push({ name, bot: true, level: this.room.botLevel || "medium", tokens: [] });
  }

  async webSocketMessage(ws, message) {
    if (message === "ping") ws.send("pong");
  }

  async webSocketClose(ws, code) {
    try { ws.close(code, "bye"); } catch {}
    const a = ws.deserializeAttachment() || {};
    if (a.seat !== null && a.seat !== undefined) this.lastSeen.set(a.seat, Date.now());
    this.broadcastPresenceSoon();
  }

  async webSocketError(ws) {
    try { ws.close(1011, "error"); } catch {}
  }
}

// ---------------------------------------------------------------------------
// Phase 1 connectivity test (kept so the test page still works).
// ---------------------------------------------------------------------------
export class Pinger extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/ws") {
      if (request.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === "/quota") {
      // Daily cap on relay passwords, so a leaked endpoint can't run up the TURN bill.
      const day = new Date().toISOString().slice(0, 10);
      const q = (await this.ctx.storage.get("turnQuota")) || { day, n: 0 };
      if (q.day !== day) { q.day = day; q.n = 0; }
      if (q.n >= TURN_DAILY_CAP) return json({ ok: false });
      q.n++;
      await this.ctx.storage.put("turnQuota", q);
      return json({ ok: true });
    }
    if (url.pathname === "/api/poll") {
      const n = ((await this.ctx.storage.get("polls")) || 0) + 1;
      await this.ctx.storage.put("polls", n);
      return json({ pong: true, polls: n, colo: request.cf?.colo || null, t: Date.now() });
    }
    return new Response("not found", { status: 404 });
  }
  async webSocketMessage(ws, message) {
    let msg;
    try { msg = JSON.parse(message); } catch { return; }
    if (msg.type === "ping") ws.send(JSON.stringify({ type: "pong", id: msg.id, t: Date.now() }));
  }
  async webSocketClose(ws, code) {
    try { ws.close(code, "bye"); } catch {}
  }
}

// ---------------------------------------------------------------------------
// Voice test: passes call-setup messages between the two people in one test call.
// Only setup messages go through here; the voice itself goes directly between the phones.
// ---------------------------------------------------------------------------
export class Sig extends DurableObject {
  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const url = new URL(request.url);
    if (url.searchParams.get("mesh") === "1") return this.joinGroup(url);
    const others = this.ctx.getWebSockets();
    if (others.length >= 2) return json({ error: "full" }, 409);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "hello", peers: others.length + 1 }));
    for (const ws of others) try { ws.send(JSON.stringify({ type: "peer-joined" })); } catch {}
    return new Response(null, { status: 101, webSocket: client });
  }
  // Game voice chat: up to 4 people, each connects to each of the others.
  // Messages carry "to"; the relay adds "from" and passes them to that one person.
  joinGroup(url) {
    const device = (url.searchParams.get("device") || "").slice(0, 40);
    let others = this.ctx.getWebSockets().filter((o) => o.readyState === 1);
    // Phones that slept or reloaded leave dead connections behind. Free the place of this
    // same device, and when the call looks full, of anyone who stopped pinging.
    const evict = (o, code) => {
      const a = o.deserializeAttachment();
      others = others.filter((x) => x !== o);
      for (const x of others) try { x.send(JSON.stringify({ type: "peer-left", id: a && a.id })); } catch {}
      try { o.close(code, "replaced"); } catch {}
    };
    for (const o of [...others]) {
      const a = o.deserializeAttachment();
      if (device && a && a.device === device) evict(o, 4001);
    }
    if (others.length >= 4) for (const o of [...others]) {
      const a = o.deserializeAttachment();
      if (Date.now() - ((a && a.seen) || 0) > 90000) evict(o, 4002);
    }
    if (others.length >= 4) {
      // Accept first: a refused WebSocket cannot tell the page why.
      const [c, sv] = Object.values(new WebSocketPair());
      sv.accept();
      sv.send(JSON.stringify({ error: "full" }));
      sv.close(4003, "full");
      return new Response(null, { status: 101, webSocket: c });
    }
    const me = {
      device,
      seen: Date.now(),
      id: crypto.randomUUID().slice(0, 8),
      seat: Number(url.searchParams.get("seat")),
      name: (url.searchParams.get("name") || "").slice(0, 20),
    };
    const pub = ({ id, seat, name }) => ({ id, seat, name });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(me);
    const peers = others.map((o) => o.deserializeAttachment()).filter((a) => a && a.id).map(pub);
    server.send(JSON.stringify({ type: "hello", id: me.id, peers }));
    for (const o of others) try { o.send(JSON.stringify({ type: "peer-joined", peer: pub(me) })); } catch {}
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, message) {
    if (typeof message !== "string" || message.length > 20000) return;
    let msg;
    try { msg = JSON.parse(message); } catch { return; }
    const me = ws.deserializeAttachment();
    if (msg.type === "ping") {
      if (me && me.id) ws.serializeAttachment({ ...me, seen: Date.now() });
      ws.send(JSON.stringify({ type: "pong" }));
      return;
    }
    if (me && me.id) {
      // Group mode: deliver to the one addressed person.
      msg.from = me.id;
      for (const o of this.ctx.getWebSockets()) {
        const a = o.deserializeAttachment();
        if (o !== ws && a && a.id === msg.to) try { o.send(JSON.stringify(msg)); } catch {}
      }
      return;
    }
    for (const o of this.ctx.getWebSockets()) if (o !== ws) try { o.send(message); } catch {}
  }
  async webSocketClose(ws, code) {
    const me = ws.deserializeAttachment();
    const note = JSON.stringify(me && me.id ? { type: "peer-left", id: me.id } : { type: "peer-left" });
    for (const o of this.ctx.getWebSockets()) if (o !== ws) try { o.send(note); } catch {}
    try { ws.close(code, "bye"); } catch {}
  }
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------
function withCors(request, response) {
  const origin = request.headers.get("Origin");
  if (!origin || !ALLOWED_ORIGINS.includes(origin) || response.status === 101) return response;
  const r = new Response(response.body, response);
  r.headers.set("Access-Control-Allow-Origin", origin);
  r.headers.set("Vary", "Origin");
  return r;
}

async function relayServers(env) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return [];
  const quota = await env.PINGER.get(env.PINGER.idFromName("connectivity-test")).fetch("https://pinger/quota");
  if (!(await quota.json()).ok) return [];
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: TURN_TTL_S }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    // Browsers block port 53, and trying it only slows the call down.
    return (data.iceServers || []).map((s) => ({
      ...s,
      urls: [].concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)),
    })).filter((s) => s.urls.length);
  } catch {
    return [];
  }
}

async function route(request, env) {
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean); // ["api", ...]

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" },
    });
  }

  // Phase 1 test endpoints
  if (url.pathname === "/api/ws" || url.pathname === "/api/poll") {
    return env.PINGER.get(env.PINGER.idFromName("connectivity-test")).fetch(request);
  }

  // Relay (TURN) passwords for a voice call: /api/voice/:code/ice
  // The TURN key stays in the Worker's secrets; browsers only get short-lived passwords.
  if (parts[1] === "voice" && parts.length === 4 && parts[3] === "ice") {
    const code = parts[2].toUpperCase();
    if (!CODE_RE.test(code)) return json({ error: "bad-code" }, 400);
    return json({ iceServers: await relayServers(env) });
  }

  // Voice test call setup: /api/voice/:code
  if (parts[1] === "voice" && parts.length === 3) {
    const code = parts[2].toUpperCase();
    if (!CODE_RE.test(code)) return json({ error: "bad-code" }, 400);
    const group = url.searchParams.get("mesh") === "1";
    return env.SIG.get(env.SIG.idFromName((group ? "game:" : "voice:") + code)).fetch(request);
  }

  // POST /api/rooms -> create a room
  if (parts[1] === "rooms" && parts.length === 2 && request.method === "POST") {
    for (let i = 0; i < 5; i++) {
      const code = randomCode();
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const res = await stub.fetch(`https://room/init?code=${code}`);
      if (res.status === 200) return json({ code });
    }
    return json({ error: "try-again" }, 503);
  }

  // /api/rooms/:code/(state|action|ws)
  if (parts[1] === "rooms" && parts.length === 4) {
    const code = parts[2].toUpperCase();
    if (!CODE_RE.test(code)) return json({ error: "no-room" }, 404);
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    return stub.fetch(new Request(`https://room/${parts[3]}${url.search}`, request));
  }

  return json({ error: "not-found" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return withCors(request, await route(request, env));
    return env.ASSETS.fetch(request);
  },
};
