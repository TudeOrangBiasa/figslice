import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import {
  heartbeatSchema,
  rpcRequestSchema,
  rpcResponseSchema,
  type ErrorCode,
  type RpcRequest,
  type RpcResponse
} from "@figslice/protocol";
import { LeaderElection } from "./leader.js";

export const DEFAULT_PORT = 3891;
export const HEARTBEAT_MS = 5000;
export const RESUME_MS = 30000;
export const RPC_TIMEOUT_MS = 60000;
export const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;

export type BridgeOptions = {
  port?: number;
  token?: string;
  /** Test hooks. Production always uses the spec constants above. */
  resumeMs?: number;
  heartbeatMs?: number;
  rpcTimeoutMs?: number;
};

type Pending = {
  req: RpcRequest;
  resolve: (res: RpcResponse) => void;
  reject: (err: Error) => void;
  rpcTimer: NodeJS.Timeout;
};

export class BridgeError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly httpStatus: number,
    message: string
  ) {
    super(message);
  }
}

function loopbackHost(host: string | undefined, port: number): boolean {
  if (host === undefined) return false;
  const h = host.toLowerCase();
  return (
    h === `127.0.0.1:${port}` || h === `localhost:${port}` || h === "127.0.0.1" || h === "localhost"
  );
}

function bearerOk(req: IncomingMessage, token: string): boolean {
  const header = req.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length));
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

function readJson(req: IncomingMessage): Promise<unknown> {
  const { promise, resolve, reject } = Promise.withResolvers<unknown>();
  const chunks: Buffer[] = [];
  let size = 0;
  req.on("data", (c: Buffer) => {
    size += c.length;
    if (size > MAX_PAYLOAD_BYTES) {
      reject(new BridgeError("NODE_TOO_LARGE", 422, "Payload exceeds 16 MB."));
      req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on("end", () => {
    try {
      resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    } catch {
      reject(new BridgeError("INVALID_PARAMS", 400, "Request body is not valid JSON."));
    }
  });
  req.on("error", reject);
  return promise;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) });
  res.end(text);
}

const HTTP_STATUS_BY_CODE: Record<ErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN_HOST: 403,
  PLUGIN_DISCONNECTED: 503,
  EMPTY_SELECTION: 400,
  MULTI_SELECTION_UNSUPPORTED: 400,
  NODE_TOO_LARGE: 422,
  RPC_TIMEOUT: 504,
  INVALID_PARAMS: 400,
  PLUGIN_ERROR: 500,
  SELECTOR_NOT_FOUND: 422,
  FONT_LOAD_TIMEOUT: 504
};

function pluginErrorOf(frame: Extract<RpcResponse, { ok: false }>): BridgeError {
  return new BridgeError(
    frame.error.code,
    HTTP_STATUS_BY_CODE[frame.error.code] ?? 400,
    frame.error.message
  );
}

/** Local loopback relay between the Figma plugin UI and SDK/CLI callers. */
export class Bridge {
  readonly token: string;
  readonly sessionId: string;
  actualPort = 0;
  private readonly wantedPort: number;
  private readonly resumeMs: number;
  private readonly heartbeatMs: number;
  private readonly rpcTimeoutMs: number;
  private readonly startedAt = Date.now();
  private server: Server | null = null;
  private wss: WebSocketServer | null = null;
  private plugin: WebSocket | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private missedPongs = 0;
  private everConnected = false;
  private disconnectAt: number | null = null;
  private readonly pending = new Map<string, Pending>();
  private readonly leaderId: string;

  constructor(options: BridgeOptions = {}) {
    this.wantedPort = options.port ?? Number(process.env["FIGSLICE_PORT"] ?? DEFAULT_PORT);
    this.resumeMs = options.resumeMs ?? RESUME_MS;
    this.heartbeatMs = options.heartbeatMs ?? HEARTBEAT_MS;
    this.rpcTimeoutMs = options.rpcTimeoutMs ?? RPC_TIMEOUT_MS;
    this.token = options.token ?? randomBytes(32).toString("hex");
    this.sessionId = randomBytes(8).toString("hex");
    this.leaderId = `bridge-${this.sessionId}`;
  }

  get pluginConnected(): boolean {
    return this.plugin !== null && this.plugin.readyState === WebSocket.OPEN;
  }

  async start(): Promise<void> {
    if (!LeaderElection.acquire(this.leaderId)) {
      throw new BridgeError("PLUGIN_DISCONNECTED", 503, "Another bridge leader holds this process.");
    }
    this.server = createServer((req, res) => {
      void this.handleHttp(req, res).catch((err: unknown) => {
        if (err instanceof BridgeError) {
          sendJson(res, err.httpStatus, {
            reqId: "00000000-0000-0000-0000-000000000000",
            ok: false,
            error: { code: err.code, message: err.message }
          });
        } else {
          sendJson(res, 500, {
            reqId: "00000000-0000-0000-0000-000000000000",
            ok: false,
            error: { code: "RPC_TIMEOUT", message: "Internal bridge failure." }
          });
        }
      });
    });
    await new Promise<void>((resolve, reject) => {
      this.server?.once("error", reject);
      this.server?.listen(this.wantedPort, "127.0.0.1", () => {
        this.actualPort = (this.server?.address() as { port: number }).port;
        resolve();
      });
    });
    this.wss = new WebSocketServer({ server: this.server, path: "/ws", maxPayload: MAX_PAYLOAD_BYTES });
    this.wss.on("connection", (socket, req) => this.handlePlugin(socket, req));
    this.heartbeatTimer = setInterval(() => this.tick(), this.heartbeatMs);
  }

  async stop(): Promise<void> {
    clearInterval(this.heartbeatTimer ?? undefined);
    this.heartbeatTimer = null;
    for (const [, p] of this.pending) {
      clearTimeout(p.rpcTimer);
      p.reject(new BridgeError("PLUGIN_DISCONNECTED", 503, "Bridge is shutting down."));
    }
    this.pending.clear();
    this.plugin?.terminate();
    this.plugin = null;
    await new Promise<void>((resolve) => {
      this.wss?.close(() => resolve());
      if (this.wss === null) resolve();
    });
    await new Promise<void>((resolve) => {
      this.server?.close(() => resolve());
      if (this.server === null) resolve();
    });
    LeaderElection.release(this.leaderId);
  }

  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/health") {
      if (!loopbackHost(req.headers.host, this.actualPort)) {
        sendJson(res, 403, { ok: false });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        pluginConnected: this.pluginConnected,
        sessionId: this.sessionId,
        uptimeMs: Date.now() - this.startedAt
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/rpc") {
      if (!loopbackHost(req.headers.host, this.actualPort)) {
        throw new BridgeError("FORBIDDEN_HOST", 403, "Non-loopback Host rejected.");
      }
      if (!bearerOk(req, this.token)) {
        throw new BridgeError("UNAUTHORIZED", 401, "Missing or invalid Bearer token.");
      }
      const body = await readJson(req);
      const parsed = rpcRequestSchema.safeParse(body);
      if (!parsed.success) {
        throw new BridgeError("INVALID_PARAMS", 400, "RPC frame failed validation.");
      }
      try {
        const result = await this.forward(parsed.data);
        sendJson(res, 200, { reqId: parsed.data.reqId, ok: true, result });
      } catch (err) {
        if (
          err instanceof BridgeError &&
          err.code !== "RPC_TIMEOUT" &&
          err.code !== "PLUGIN_DISCONNECTED"
        ) {
          const status = HTTP_STATUS_BY_CODE[err.code] ?? 400;
          sendJson(res, status, {
            reqId: parsed.data.reqId,
            ok: false,
            error: { code: err.code, message: err.message }
          });
          return;
        }
        throw err;
      }
      return;
    }
    sendJson(res, 404, { ok: false });
  }

  private forward(req: RpcRequest): Promise<unknown> {
    if (!this.pluginConnected && (!this.everConnected || this.resumeExpired())) {
      return Promise.reject(
        new BridgeError("PLUGIN_DISCONNECTED", 503, "No Figma plugin connected.")
      );
    }
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    const rpcTimer = setTimeout(() => {
      this.pending.delete(req.reqId);
      reject(new BridgeError("RPC_TIMEOUT", 504, "Plugin did not respond in time."));
    }, this.rpcTimeoutMs);
    const onResponse = (frame: RpcResponse) => {
      clearTimeout(rpcTimer);
      if (frame.ok) resolve(frame.result);
      else reject(pluginErrorOf(frame));
    };
    this.pending.set(req.reqId, {
      req,
      resolve: onResponse,
      reject: (err) => {
        clearTimeout(rpcTimer);
        reject(err);
      },
      rpcTimer
    });
    this.trySend(req.reqId);
    return promise;
  }

  private resumeExpired(): boolean {
    return this.disconnectAt !== null && Date.now() - this.disconnectAt > this.resumeMs;
  }

  private trySend(reqId: string): void {
    const entry = this.pending.get(reqId);
    if (entry === undefined || !this.pluginConnected || this.plugin === null) return;
    try {
      this.plugin.send(JSON.stringify(entry.req));
    } catch {
      // The socket died between the connected check and the write.
      // Treat it as a disconnect; the resume window keeps the call alive.
      this.markDisconnected();
    }
  }

  private tick(): void {
    if (this.pluginConnected && this.plugin !== null) {
      try {
        this.plugin.send(JSON.stringify({ type: "ping", ts: Date.now() }));
      } catch {
        this.markDisconnected();
        return;
      }
      this.missedPongs += 1;
      if (this.missedPongs >= 3) {
        this.plugin.terminate();
        this.markDisconnected();
      }
      return;
    }
    if (this.disconnectAt !== null && this.resumeExpired()) {
      for (const [id, entry] of this.pending) {
        this.pending.delete(id);
        entry.reject(new BridgeError("PLUGIN_DISCONNECTED", 503, "Resume window expired."));
      }
    }
  }

  private markDisconnected(): void {
    this.plugin = null;
    this.missedPongs = 0;
    if (this.disconnectAt === null) this.disconnectAt = Date.now();
  }

  private handlePlugin(socket: WebSocket, req: IncomingMessage): void {
    if (!loopbackHost(req.headers.host, this.actualPort)) {
      socket.close(4403, "forbidden host");
      return;
    }
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== "null" && !origin.endsWith(".figma.com")) {
      socket.close(4403, "forbidden origin");
      return;
    }
    const url = new URL(req.url ?? "/ws", "http://127.0.0.1");
    const queryToken = url.searchParams.get("token");
    if (queryToken !== null && !this.tokensEqual(queryToken)) {
      socket.close(4401, "unauthorized");
      return;
    }
    let authed = queryToken !== null;
    const claim = () => {
      if (this.plugin === socket) return;
      this.plugin?.terminate();
      this.plugin = socket;
      this.everConnected = true;
      this.disconnectAt = null;
      this.missedPongs = 0;
      for (const id of this.pending.keys()) this.trySend(id);
    };
    if (authed) claim();
    socket.on("message", (data) => {
      let msg: unknown;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (!authed) {
        const candidate =
          typeof msg === "object" && msg !== null && "token" in msg && typeof msg.token === "string"
            ? msg.token
            : undefined;
        if (candidate === undefined || !this.tokensEqual(candidate)) {
          socket.close(4401, "unauthorized");
          return;
        }
        authed = true;
      }
      claim();
      const pong = heartbeatSchema.safeParse(msg);
      if (pong.success && pong.data.type === "pong") {
        this.missedPongs = 0;
        return;
      }
      const response = rpcResponseSchema.safeParse(msg);
      if (!response.success) return;
      const entry = this.pending.get(response.data.reqId);
      if (entry === undefined) return;
      this.pending.delete(response.data.reqId);
      entry.resolve(response.data);
    });
    socket.on("close", () => {
      if (this.plugin === socket) this.markDisconnected();
    });
    socket.on("error", () => {
      if (this.plugin === socket) this.markDisconnected();
    });
  }

  private tokensEqual(candidate: string): boolean {
    const a = Buffer.from(candidate);
    const b = Buffer.from(this.token);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
