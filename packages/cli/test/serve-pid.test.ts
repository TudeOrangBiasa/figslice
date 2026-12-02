import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const CLI = join(__dirname, "..", "dist", "cli.js");

// Real-clock polling: the subject is a separate OS process, so fake timers
// cannot advance its startup; the loop exits on the file appearing, not on a guess.
function waitFor(cond: () => boolean, timeoutMs = 10000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (cond()) resolve();
      else if (Date.now() - start > timeoutMs) reject(new Error("timed out waiting for condition"));
      else setTimeout(tick, 50);
    };
    tick();
  });
}

describe("figslice serve PID file", () => {
  const children: ChildProcess[] = [];
  afterEach(() => {
    for (const c of children.splice(0)) {
      try {
        c.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    }
  });

  it("writes the PID file on start and removes it on SIGTERM", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "figslice-serve-"));
    const pidFile = join(cwd, "serve.pid");
    const child = spawn(process.execPath, [CLI, "serve", "--json", "--port", "0"], {
      cwd,
      env: { ...process.env, FIGSLICE_PID_FILE: pidFile, FIGSLICE_TOKEN: "test" },
      stdio: ["ignore", "pipe", "pipe"]
    });
    children.push(child);
    const firstLine: string = await new Promise((resolve, reject) => {
      let buf = "";
      const timer = setTimeout(() => reject(new Error("no serve output")), 15000);
      child.stdout?.on("data", (c: Buffer) => {
        buf += c.toString();
        const nl = buf.indexOf("\n");
        if (nl >= 0) {
          clearTimeout(timer);
          resolve(buf.slice(0, nl));
        }
      });
      child.once("error", reject);
    });
    const started = JSON.parse(firstLine) as { ok: boolean; port: number };
    expect(started.ok).toBe(true);
    await waitFor(() => existsSync(pidFile));
    expect(Number(readFileSync(pidFile, "utf8").trim())).toBe(child.pid);
    const res = await fetch(`http://127.0.0.1:${started.port}/health`);
    expect(res.status).toBe(200);
    child.kill("SIGTERM");
    await new Promise<void>((resolve) => child.once("exit", () => resolve()));
    expect(existsSync(pidFile)).toBe(false);
    rmSync(cwd, { recursive: true, force: true });
  }, 60000);
});
