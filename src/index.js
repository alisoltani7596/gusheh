import { DurableObject } from "cloudflare:workers";

// Phase 1: a tiny Durable Object that answers WebSocket pings and HTTP polls.
export class Pinger extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/api/ws") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("expected websocket", { status: 426 });
      }
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server); // hibernation API
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === "/api/poll") {
      const n = ((await this.ctx.storage.get("polls")) || 0) + 1;
      await this.ctx.storage.put("polls", n);
      return Response.json(
        { pong: true, polls: n, colo: request.cf?.colo || null, t: Date.now() },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    return new Response("not found", { status: 404 });
  }

  async webSocketMessage(ws, message) {
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (msg.type === "ping") {
      ws.send(JSON.stringify({ type: "pong", id: msg.id, t: Date.now() }));
    }
  }

  async webSocketClose(ws, code) {
    try { ws.close(code, "bye"); } catch {}
  }
}

// The test page may also be served from GitHub Pages.
const ALLOWED_ORIGINS = ["https://alisoltani7596.github.io"];

function cors(request, response) {
  const origin = request.headers.get("Origin");
  if (!origin || !ALLOWED_ORIGINS.includes(origin) || response.status === 101) return response;
  const r = new Response(response.body, response);
  r.headers.set("Access-Control-Allow-Origin", origin);
  r.headers.set("Vary", "Origin");
  return r;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") {
        return cors(request, new Response(null, { status: 204, headers: { "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "86400" } }));
      }
      const stub = env.PINGER.get(env.PINGER.idFromName("connectivity-test"));
      return cors(request, await stub.fetch(request));
    }
    return env.ASSETS.fetch(request);
  },
};
