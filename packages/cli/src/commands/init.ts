import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { ensureChromium } from "@figslice/sdk";
import { log, printJson, setExit } from "../output.js";

export type InitOptions = { json?: boolean };

/** Zero-friction setup: browsers, loopback plugin copy, project config. */
export async function initCommand(cwd: string, opts: InitOptions): Promise<void> {
  try {
    log("Installing headless Chromium (once)...");
    await ensureChromium();
    const target = join(homedir(), ".figslice", "plugin");
    await mkdir(target, { recursive: true });
    const require = createRequire(import.meta.url);
    const distDir = join(require.resolve("@figslice/plugin/dist/manifest.json"), "..");
    for (const file of ["manifest.json", "code.js", "ui.html"]) {
      await copyFile(join(distDir, file), join(target, file));
    }
    const configPath = join(cwd, "figslice.config.json");
    try {
      await writeFile(configPath, JSON.stringify({ port: 3891, threshold: 96 }, null, 2), { flag: "wx" });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    const done = { ok: true as const, pluginDir: target, config: configPath };
    if (opts.json === true) printJson(done);
    else {
      log(`Plugin copied to ${target}`);
      log(`Config written to ${configPath} (kept existing file if present)`);
      log("Next: import the manifest in Figma Desktop, open the FigSlice panel, then run: figslice serve");
    }
    setExit(0);
  } catch (err) {
    if (opts.json === true) printJson({ ok: false, error: err instanceof Error ? err.message : String(err) });
    else log(`init failed: ${err instanceof Error ? err.message : String(err)}`);
    setExit(2);
  }
}
