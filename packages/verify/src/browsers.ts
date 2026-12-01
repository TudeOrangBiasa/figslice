import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { chromium } from "playwright";

function cliPath(): string {
  const require = createRequire(import.meta.url);
  try {
    return require.resolve("playwright/cli.js");
  } catch {
    return join(dirname(require.resolve("playwright/package.json")), "cli.js");
  }
}

/**
 * Ensure headless Chromium exists, installing it on first run (ADR-006).
 * Downloads once during `figslice init`; every later command is zero-egress.
 */
export async function ensureChromium(): Promise<string> {
  try {
    const exe = chromium.executablePath();
    if (existsSync(exe)) return exe;
  } catch {
    // fall through to install
  }
  await new Promise<void>((resolve, reject) => {
    execFile(process.execPath, [cliPath(), "install", "chromium"], { timeout: 300000 }, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
  return chromium.executablePath();
}
