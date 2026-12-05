import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { WebSocket } from "ws";
import { Bridge } from "@figslice/sdk";

const TOKEN = "test-token-0123456789abcdef";
const CLI = join(__dirname, "..", "dist", "cli.js");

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

function runCli(args: string[], cwd: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const { promise, resolve } = Promise.withResolvers<{ code: number | null; stdout: string; stderr: string }>();
  execFile(
    process.execPath,
    [CLI, ...args],
    { cwd, env: { ...process.env, FIGSLICE_TOKEN: TOKEN } },
    (err, stdout, stderr) => {
      let code = 0;
      if (err !== null && typeof err === "object" && "code" in err && typeof err.code === "number") {
        code = err.code;
      }
      resolve({ code, stdout: String(stdout), stderr: String(stderr) });
    }
  );
  return promise;
}

function renderPng(width: number, height: number, darkPixels: number): Buffer {
  const png = new PNG({ width, height });
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    const dark = index < darkPixels;
    png.data[offset] = dark ? 0 : 255;
    png.data[offset + 1] = dark ? 0 : 255;
    png.data[offset + 2] = dark ? 0 : 255;
    png.data[offset + 3] = 255;
  }
  return PNG.sync.write(png);
}

describe("figslice diff", () => {
  it("writes a baseline, passes an unchanged render, and fails a drift", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "figslice-diff-"));
    let current = renderPng(10, 10, 0);
    const bridge = new Bridge({ port: 0, token: TOKEN, heartbeatMs: 50, resumeMs: 2000, rpcTimeoutMs: 10000 });
    bridges.push(bridge);
    await bridge.start();
    const socket = new WebSocket(`ws://127.0.0.1:${bridge.actualPort}/ws?token=${TOKEN}`);
    sockets.push(socket);
    socket.on("message", (data: Buffer) => {
      const msg = JSON.parse(data.toString()) as { type?: string; reqId?: string; method?: string };
      if (msg.type === "ping") {
        socket.send(JSON.stringify({ type: "pong", ts: Date.now(), busy: false }));
        return;
      }
      if (msg.method === "exportNodeAsset") {
        socket.send(
          JSON.stringify({
            reqId: msg.reqId,
            ok: true,
            result: {
              assetKey: "10:1",
              mime: "image/png",
              base64: current.toString("base64"),
              sha256: createHash("sha256").update(current).digest("hex")
            }
          })
        );
      }
    });
    const opened = Promise.withResolvers<void>();
    socket.once("open", () => opened.resolve());
    socket.once("error", (err) => opened.reject(err));
    await opened.promise;
    const port = String(bridge.actualPort);
    const baseline = join(cwd, "baseline.png");

    const update = await runCli(["diff", "10:1", "--baseline", baseline, "--update", "--json", "--port", port], cwd);
    expect(update.code).toBe(0);
    expect(JSON.parse(update.stdout)).toMatchObject({ ok: true, updated: true });
    expect(existsSync(baseline)).toBe(true);

    const clean = await runCli(["diff", "10:1", "--baseline", baseline, "--json", "--port", port], cwd);
    expect(clean.code).toBe(0);
    expect(JSON.parse(clean.stdout)).toMatchObject({ status: "PASS", pixelDiffRatio: 0 });

    current = renderPng(10, 10, 10);
    const drift = await runCli(
      ["diff", "10:1", "--baseline", baseline, "--json", "--port", port, "--out", join(cwd, "drift")],
      cwd
    );
    expect(drift.code).toBe(1);
    const driftReport: { status: string; pixelDiffRatio: number; artifacts: { heatmap: string } } = JSON.parse(
      drift.stdout
    );
    expect(driftReport.status).toBe("FAIL");
    expect(driftReport.pixelDiffRatio).toBeGreaterThan(0.01);
    expect(existsSync(driftReport.artifacts.heatmap)).toBe(true);

    const allowed = await runCli(
      ["diff", "10:1", "--baseline", baseline, "--json", "--port", port, "--max-pixel-ratio", "0.2"],
      cwd
    );
    expect(allowed.code).toBe(0);
    expect(JSON.parse(allowed.stdout)).toMatchObject({ status: "PASS" });

    current = renderPng(12, 10, 0);
    const resized = await runCli(
      ["diff", "10:1", "--baseline", baseline, "--json", "--port", port, "--out", join(cwd, "resized")],
      cwd
    );
    expect(resized.code).toBe(1);
    expect(JSON.parse(resized.stdout)).toMatchObject({ status: "SIZE_MISMATCH" });
    expect(existsSync(join(cwd, "resized", "current.png"))).toBe(true);
    expect(readFileSync(baseline).length).toBeGreaterThan(0);
  });
});
