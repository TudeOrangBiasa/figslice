import { execFile } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CLI = join(__dirname, "..", "dist", "cli.js");
const FAKE = join(__dirname, "..", "..", "..", "fixtures", "figwright", "fake-mcp.mjs");
const GOOD_ENV = {
  FIGSLICE_FIGWRIGHT_MCP: process.execPath,
  FIGSLICE_FIGWRIGHT_ARGS: JSON.stringify([FAKE])
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function run(args: string[], env: NodeJS.ProcessEnv = {}): Promise<{ code: number | null; stdout: string; stderr: string }> {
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
  it("lists the catalog as pure JSON", async () => {
    const out = await run(["figwright", "tools", "--json"], GOOD_ENV);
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
    const out = await run(["figwright", "call", "ping", "--json"], GOOD_ENV);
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
    const toolError = await run(["figwright", "call", "nope", "--json"], GOOD_ENV);
    expect(toolError.code).toBe(2);
    const parsed: unknown = JSON.parse(toolError.stdout);
    expect(isRecord(parsed)).toBe(true);
    if (!isRecord(parsed)) return;
    const result = parsed["result"];
    expect(isRecord(result) ? result["isError"] : undefined).toBe(true);

    const missing = await run(["figwright", "tools", "--json"], { FIGSLICE_FIGWRIGHT_MCP: "figslice-definitely-missing" });
    expect(missing.code).toBe(2);
    const denied: unknown = JSON.parse(missing.stdout);
    expect(isRecord(denied)).toBe(true);
    if (!isRecord(denied)) return;
    expect(denied["ok"]).toBe(false);
    expect(denied["error"]).toContain("Install it with");
  });
});
