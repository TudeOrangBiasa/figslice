import { execFile } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CLI = join(__dirname, "..", "dist", "cli.js");

function runCli(args: string[], cwd: string, env: Record<string, string>): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const { promise, resolve } = Promise.withResolvers<{ code: number | null; stdout: string; stderr: string }>();
  execFile(
    process.execPath,
    [CLI, ...args],
    { cwd, env: { ...process.env, ...env } },
    (err, stdout, stderr) => {
      let code: number | null = 0;
      if (err !== null && typeof err === "object" && "code" in err && typeof err.code === "number") {
        code = err.code;
      }
      resolve({ code, stdout: String(stdout), stderr: String(stderr) });
    }
  );
  return promise;
}

describe("figslice init", () => {
  it("unpacks the plugin and writes config on a clean HOME", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "figslice-init-cwd-"));
    const home = mkdtempSync(join(tmpdir(), "figslice-init-home-"));
    // A clean HOME hides Playwright's browser cache, which would trigger a
    // network install and make this gate flaky. Point it at the real cache.
    const browsers = process.env["PLAYWRIGHT_BROWSERS_PATH"] ?? join(homedir(), ".cache", "ms-playwright");
    const res = await runCli(["init", "--json"], cwd, {
      HOME: home,
      PLAYWRIGHT_BROWSERS_PATH: browsers
    });
    expect(res.code).toBe(0);
    const out = JSON.parse(res.stdout) as { ok: boolean };
    expect(out.ok).toBe(true);
    for (const f of ["manifest.json", "code.js", "ui.html"]) {
      expect(existsSync(join(home, ".figslice", "plugin", f))).toBe(true);
    }
    expect(existsSync(join(cwd, "figslice.config.json"))).toBe(true);
  }, 180000);
});
