import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { Bridge } from "@figslice/sdk";

const CLI = join(__dirname, "..", "dist", "cli.js");
const TOKEN = "test-token-0123456789abcdef";
const bridges: Array<{ stop: () => Promise<void> }> = [];
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    try {
      socket.terminate();
    } catch {
      /* already closed */
    }
  }
  for (const bridge of bridges.splice(0)) {
    await bridge.stop();
  }
});
const FAKE = join(__dirname, "..", "..", "..", "fixtures", "figwright", "fake-mcp.mjs");
const GOOD_ENV = {
  FIGSLICE_FIGWRIGHT_MCP: process.execPath,
  FIGSLICE_FIGWRIGHT_ARGS: JSON.stringify([FAKE])
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function run(
  args: string[],
  env: NodeJS.ProcessEnv = {}
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { env: { ...process.env, ...env } },
      (err, stdout, stderr) => {
        const code = err !== null && typeof err === "object" && "code" in err ? (err as { code: number | null }).code : 0;
        resolve({ code: code ?? 0, stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}

describe("figslice figwright", () => {
  it("calls a native handler through the bridge", async () => {
    const bridge = new Bridge({ port: 0, token: TOKEN, heartbeatMs: 50, resumeMs: 2000, rpcTimeoutMs: 10000 });
    bridges.push(bridge);
    await bridge.start();
    const socket = new WebSocket(`ws://127.0.0.1:${bridge.actualPort}/ws?token=${TOKEN}`);
    sockets.push(socket);
    socket.on("message", (data: Buffer) => {
      const msg = JSON.parse(data.toString()) as { type?: string; reqId?: string; method?: string; params?: unknown };
      if (msg.type === "ping") {
        socket.send(JSON.stringify({ type: "pong", ts: Date.now(), busy: false }));
        return;
      }
      if (msg.method === "figwrightCall") {
        socket.send(JSON.stringify({ reqId: msg.reqId, ok: true, result: { result: { echoed: msg.params } } }));
      }
    });
    const opened = Promise.withResolvers<void>();
    socket.once("open", () => opened.resolve());
    socket.once("error", (err) => opened.reject(err));
    await opened.promise;

    const out = await run(
      ["figwright", "call", "get_document", "--json", "--port", String(bridge.actualPort)],
      { FIGSLICE_TOKEN: TOKEN }
    );
    expect(out.code).toBe(0);
    const parsed: unknown = JSON.parse(out.stdout);
    expect(isRecord(parsed)).toBe(true);
    if (!isRecord(parsed)) return;
    expect(parsed["ok"]).toBe(true);
    expect(parsed["tool"]).toBe("get_document");
    const result = parsed["result"];
    expect(isRecord(result) && isRecord(result["echoed"])).toBe(true);
    expect(createHash("sha256").update(out.stdout).digest("hex")).toHaveLength(64);
  });

  it("lists the native 147-tool catalog without a sidecar", async () => {
    const out = await run(["figwright", "tools", "--json"]);
    expect(out.code).toBe(0);
    const parsed: unknown = JSON.parse(out.stdout);
    expect(isRecord(parsed)).toBe(true);
    if (!isRecord(parsed)) return;
    expect(parsed["count"]).toBe(147);
    const tools = Array.isArray(parsed["tools"]) ? parsed["tools"] : [];
    const names = tools.map((t) => (isRecord(t) ? t["name"] : undefined));
    expect(names).toContain("create_frame");
    expect(names).toContain("get_design_context");
    expect(names).toContain("design_diff");
  });

  it("lists the sidecar catalog as pure JSON", async () => {
    const out = await run(["figwright", "tools", "--sidecar", "--json"], GOOD_ENV);
    expect(out.code).toBe(0);
    const parsed: unknown = JSON.parse(out.stdout);
    expect(isRecord(parsed)).toBe(true);
    if (!isRecord(parsed)) return;
    expect(parsed["ok"]).toBe(true);
    expect(parsed["count"]).toBe(2);
    const tools = Array.isArray(parsed["tools"]) ? parsed["tools"] : [];
    expect(tools.map((t) => (isRecord(t) ? t["name"] : undefined))).toEqual(["ping", "create_frame"]);
  });

  it("calls one tool and keeps stdout machine-readable", async () => {
    const out = await run(["figwright", "call", "ping", "--sidecar", "--json"], GOOD_ENV);
    expect(out.code).toBe(0);
    const parsed: unknown = JSON.parse(out.stdout);
    expect(isRecord(parsed)).toBe(true);
    if (!isRecord(parsed)) return;
    const result = parsed["result"];
    const content = isRecord(result) && Array.isArray(result["content"]) ? result["content"] : [];
    const first = content[0];
    expect(isRecord(first) ? first["text"] : undefined).toBe("pong");
  });

  it("exits 2 when the tool reports an error or the binary is missing", async () => {
    const toolError = await run(["figwright", "call", "nope", "--sidecar", "--json"], GOOD_ENV);
    expect(toolError.code).toBe(2);
    const parsed: unknown = JSON.parse(toolError.stdout);
    expect(isRecord(parsed)).toBe(true);
    if (!isRecord(parsed)) return;
    const result = parsed["result"];
    expect(isRecord(result) ? result["isError"] : undefined).toBe(true);

    const missing = await run(["figwright", "tools", "--sidecar", "--json"], { FIGSLICE_FIGWRIGHT_MCP: "figslice-definitely-missing" });
    expect(missing.code).toBe(2);
    const denied: unknown = JSON.parse(missing.stdout);
    expect(isRecord(denied)).toBe(true);
    if (!isRecord(denied)) return;
    expect(denied["ok"]).toBe(false);
    expect(denied["error"]).toContain("Install it with");
  });
});
