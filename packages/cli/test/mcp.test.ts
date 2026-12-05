import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const CLI = join(__dirname, "..", "dist", "cli.js");

type Rpc = { jsonrpc: string; id: number; result?: unknown; error?: { code: number; message: string } };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toolNames(result: unknown): string[] {
  if (!isRecord(result) || !Array.isArray(result["tools"])) return [];
  return result["tools"].flatMap((tool) =>
    isRecord(tool) && typeof tool["name"] === "string" ? [tool["name"]] : []
  );
}

function firstContentText(result: unknown): string {
  if (!isRecord(result) || !Array.isArray(result["content"])) return "";
  const first = result["content"][0];
  return isRecord(first) && typeof first["text"] === "string" ? first["text"] : "";
}

type McpSession = {
  child: ChildProcess;
  send: (msg: unknown) => void;
  lines: string[];
};

function startMcp(env: NodeJS.ProcessEnv = {}): McpSession {
  const child = spawn(process.execPath, [CLI, "mcp"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ...env }
  });
  const lines: string[] = [];
  let buffer = "";
  child.stdout?.on("data", (c: Buffer) => {
    buffer += c.toString();
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const p of parts) {
      if (p.trim() !== "") lines.push(p);
    }
  });
  return {
    child,
    send: (msg: unknown) => {
      child.stdin?.write(`${JSON.stringify(msg)}\n`);
    },
    lines
  };
}

async function waitFor(lines: string[], count: number, timeoutMs = 15000): Promise<string[]> {
  const start = Date.now();
  while (lines.length < count) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${count} replies`);
    await new Promise((r) => setTimeout(r, 25));
  }
  return lines.splice(0, count);
}

describe("figslice mcp", () => {
  const sessions: McpSession[] = [];
  afterEach(() => {
    for (const s of sessions.splice(0)) s.child.kill();
  });

  it("serves initialize, tools/list, and both tools over stdio", async () => {
    const mcp = startMcp();
    sessions.push(mcp);
    mcp.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    mcp.send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    mcp.send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "inspect_sdk", arguments: {} } });
    mcp.send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "run_script", arguments: { script: "1 + 2" } } });
    mcp.send({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "nope", arguments: {} } });
    const [r1, r2, r3, r4, r5] = (await waitFor(mcp.lines, 5)).map((l) => JSON.parse(l) as Rpc);
    expect((r1?.result as { protocolVersion: string }).protocolVersion).toBe("2024-11-05");
    const names = ((r2?.result as { tools: Array<{ name: string }> }).tools ?? []).map((t) => t.name).sort();
    expect(names).toEqual(["inspect_sdk", "run_script"]);
    expect(JSON.stringify(r3?.result)).toContain("createFigSlice");
    expect(JSON.stringify(r4?.result)).toContain("3");
    expect(r5?.error?.code).toBe(-32603);
  }, 60000);

  it("exposes the native Figwright catalog and the optional sidecar through run_script", async () => {
    const fake = join(__dirname, "..", "..", "..", "fixtures", "figwright", "fake-mcp.mjs");
    const mcp = startMcp({
      FIGSLICE_FIGWRIGHT_MCP: process.execPath,
      FIGSLICE_FIGWRIGHT_ARGS: JSON.stringify([fake])
    });
    sessions.push(mcp);
    mcp.send({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    mcp.send({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "run_script",
        arguments: {
          script:
            "(async () => { const tools = figwright.tools(); const toolkit = sdk.createFigwrightToolkit(); const ping = await toolkit.call('ping'); toolkit.close(); return { count: tools.length, text: ping.content[0].text }; })()"
        }
      }
    });
    const [r1, r2] = (await waitFor(mcp.lines, 2)).map((l) => JSON.parse(l) as Rpc);
    expect(toolNames(r1?.result).sort()).toEqual(["inspect_sdk", "run_script"]);
    const text = firstContentText(r2?.result) || "{}";
    const payload = JSON.parse(text) as { ok: boolean; result: { value: { count: number; text: string } } };
    expect(payload.ok).toBe(true);
    expect(payload.result.value).toEqual({ count: 147, text: "pong" });
  }, 60000);

  it("fails hostile scripts closed without host access", async () => {
    const mcp = startMcp();
    sessions.push(mcp);
    mcp.send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "run_script", arguments: { script: "require('fs')" } } });
    mcp.send({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "run_script", arguments: { script: "process.exit(1)" } } });
    mcp.send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "run_script", arguments: { script: "while (true) {}" } } });
    const [r1, r2, r3] = (await waitFor(mcp.lines, 3, 45000)).map((l) => JSON.parse(l) as Rpc);
    for (const r of [r1, r2, r3]) {
      const text = (r?.result as { content: Array<{ text: string }> }).content[0]?.text ?? "{}";
      expect((JSON.parse(text) as { ok: boolean }).ok).toBe(false);
    }
  }, 120000);
});
