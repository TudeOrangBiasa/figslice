import { connect as rawConnect } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, type RawData } from "ws";
import { Bridge, BridgeClient } from "../src/index.js";

const TOKEN = "test-token-0123456789abcdef";
const REQ_ID = "123e4567-e89b-12d3-a456-426614174000";

const bridges: Bridge[] = [];
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const s of sockets.splice(0)) {
    try {
      s.terminate();
    } catch {
      /* already closed */
    }
  }
  for (const b of bridges.splice(0)) {
    await b.stop();
  }
});

async function startBridge(): Promise<Bridge> {
  const bridge = new Bridge({ port: 0, token: TOKEN, heartbeatMs: 50, resumeMs: 400, rpcTimeoutMs: 10000 });
  await bridge.start();
  bridges.push(bridge);
  return bridge;
}

function clientFor(bridge: Bridge): BridgeClient {
  return new BridgeClient({ port: bridge.actualPort, token: TOKEN });
}

/** Raw socket request: the only way to spoof the Host header that fetch forbids. */
function rawRequest(port: number, text: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const socket = rawConnect({ host: "127.0.0.1", port }, () => socket.write(text));
    let data = "";
    socket.on("data", (c) => {
      data += c.toString();
    });
    socket.on("end", () => {
      const idx = data.indexOf("\r\n\r\n");
      const head = idx >= 0 ? data.slice(0, idx) : data;
      const status = Number(head.split(" ")[1]);
      resolve({ status, body: idx >= 0 ? data.slice(idx + 4) : "" });
    });
    socket.on("error", reject);
  });
}

type PluginRequest = { reqId: string; method: string; params: Record<string, unknown> };

function connectPlugin(
  port: number,
  opts: { onRequest?: (m: PluginRequest) => unknown; queryToken?: string; pongBusy?: boolean; pong?: boolean } = {}
): Promise<WebSocket> {
  const token = opts.queryToken === undefined ? TOKEN : opts.queryToken;
  const qs = token === "" ? "" : `?token=${token}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${qs}`);
  sockets.push(ws);
  // Attach before open: on loopback the re-sent request can arrive in the
  // same read as the handshake, and an EventEmitter drops what nobody hears.
  ws.on("message", (data: RawData) => {
    let msg: unknown;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (opts.pong ?? true) {
      if (typeof msg === "object" && msg !== null && "type" in msg) {
        ws.send(JSON.stringify({ type: "pong", ts: Date.now(), busy: opts.pongBusy ?? false }));
        return;
      }
    }
    if (typeof msg === "object" && msg !== null && "reqId" in msg && "method" in msg) {
      const m = msg as PluginRequest;
      const result = opts.onRequest?.(m);
      if (result !== undefined) {
        if (typeof result === "object" && result !== null && "$error" in result) {
          ws.send(JSON.stringify({ reqId: m.reqId, ok: false, error: (result as { $error: unknown }).$error }));
        } else {
          ws.send(JSON.stringify({ reqId: m.reqId, ok: true, result }));
        }
      }
    }
  });
  return new Promise<WebSocket>((resolve, reject) => {
    ws.once("open", () => {
      if (qs === "") ws.send(JSON.stringify({ token: TOKEN }));
      resolve(ws);
    });
    ws.once("error", reject);
  });
}

describe("loopback gate", () => {
  it("serves health on loopback with session shape", async () => {
    const bridge = await startBridge();
    const res = await fetch(`http://127.0.0.1:${bridge.actualPort}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body["ok"]).toBe(true);
    expect(body["pluginConnected"]).toBe(false);
    expect(typeof body["sessionId"]).toBe("string");
    expect(typeof body["uptimeMs"]).toBe("number");
  });

  it("rejects non-loopback Host with 403", async () => {
    const bridge = await startBridge();
    const get = await rawRequest(
      bridge.actualPort,
      `GET /health HTTP/1.1\r\nHost: evil.com\r\nConnection: close\r\n\r\n`
    );
    expect(get.status).toBe(403);
    const body = JSON.stringify({ method: "ping", params: {} });
    const post = await rawRequest(
      bridge.actualPort,
      `POST /rpc HTTP/1.1\r\nHost: 10.0.0.5\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`
    );
    expect(post.status).toBe(403);
    expect(post.body).toContain("FORBIDDEN_HOST");
  });

  it("rejects missing and wrong Bearer tokens with 401", async () => {
    const bridge = await startBridge();
    const url = `http://127.0.0.1:${bridge.actualPort}/rpc`;
    const frame = { reqId: REQ_ID, method: "ping", params: {} };
    const anon = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(frame)
    });
    expect(anon.status).toBe(401);
    const wrong = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer wrong" },
      body: JSON.stringify(frame)
    });
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toContain("UNAUTHORIZED");
  });

  it("closes plugin sockets with a bad pairing token", async () => {
    const bridge = await startBridge();
    const ws = new WebSocket(`ws://127.0.0.1:${bridge.actualPort}/ws?token=nope`);
    sockets.push(ws);
    const code = await new Promise<number>((resolve) => ws.once("close", (c: number) => resolve(c)));
    expect(code).toBe(4401);
  });
});

describe("rpc relay", () => {
  it("returns 503 while no plugin is connected", async () => {
    const bridge = await startBridge();
    const res = await fetch(`http://127.0.0.1:${bridge.actualPort}/rpc`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ reqId: REQ_ID, method: "ping", params: {} })
    });
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("PLUGIN_DISCONNECTED");
  });

  it("relays ping through a query-token plugin", async () => {
    const bridge = await startBridge();
    await connectPlugin(bridge.actualPort, {
      onRequest: (m) => (m.method === "ping" ? { selectionCount: 1 } : undefined)
    });
    const result = (await clientFor(bridge).call("ping", {}, REQ_ID)) as { selectionCount: number };
    expect(result).toEqual({ selectionCount: 1 });
  });

  it("accepts first-frame token auth", async () => {
    const bridge = await startBridge();
    await connectPlugin(bridge.actualPort, { queryToken: "" });
    const res = await fetch(`http://127.0.0.1:${bridge.actualPort}/health`);
    expect(((await res.json()) as { pluginConnected: boolean }).pluginConnected).toBe(true);
  });

  it("keeps a busy plugin alive past the dead threshold", async () => {
    const bridge = await startBridge();
    await connectPlugin(bridge.actualPort, { pongBusy: true });
    // Genuine delay: heartbeat ticks run on the platform clock; a busy pong
    // must reset the miss counter, and only elapsed ticks prove it.
    await new Promise((r) => setTimeout(r, 300));
    expect(bridge.pluginConnected).toBe(true);
  });

  it("terminates a plugin that never pongs", async () => {
    const bridge = await startBridge();
    const ws = new WebSocket(`ws://127.0.0.1:${bridge.actualPort}/ws?token=${TOKEN}`);
    sockets.push(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    const code = await new Promise<number>((resolve) => ws.once("close", (c: number) => resolve(c)));
    expect(code).toBe(1006);
    expect(bridge.pluginConnected).toBe(false);
  });

  it("resumes an in-flight call across a quick reconnect", async () => {
    const bridge = await startBridge();
    let first = true;
    const answer = { selectionCount: 1 };
    const hold = await connectPlugin(bridge.actualPort, {
      onRequest: (m) => {
        if (first) {
          first = false;
          const sock = sockets[sockets.length - 1];
          sock?.close();
          return undefined;
        }
        return m.method === "ping" ? answer : undefined;
      }
    });
    const pending = clientFor(bridge).call("ping", {}, REQ_ID);
    await new Promise<void>((resolve) => hold.once("close", () => resolve()));
    await connectPlugin(bridge.actualPort, {
      onRequest: (m) => (m.method === "ping" ? answer : undefined)
    });
    await expect(pending).resolves.toEqual(answer);
  });

  it("fails the call once the resume window expires", async () => {
    const bridge = await startBridge();
    const ws = await connectPlugin(bridge.actualPort, { onRequest: () => undefined });
    const pending = clientFor(bridge).call("ping", {}, REQ_ID);
    ws.close();
    await expect(pending).rejects.toMatchObject({ code: "PLUGIN_DISCONNECTED" });
  });

  it("maps plugin errors to their HTTP status", async () => {
    const bridge = await startBridge();
    await connectPlugin(bridge.actualPort, {
      onRequest: () => ({ $error: { code: "EMPTY_SELECTION", message: "none selected" } })
    });
    await expect(clientFor(bridge).call("ping", {}, REQ_ID)).rejects.toMatchObject({
      code: "EMPTY_SELECTION"
    });
  });
});
