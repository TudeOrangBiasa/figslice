import { buildTokenTables, createFigSlice, loadConfig } from "@figslice/sdk";
import { log, printJson, setExit } from "../output.js";

export type ExtractOptions = {
  out?: string;
  scale?: number;
  assets?: boolean;
  json?: boolean;
  port?: number;
  token?: string;
};

export async function extractCommand(cwd: string, opts: ExtractOptions): Promise<void> {
  try {
    const config = await loadConfig(cwd);
    const outDir = opts.out ?? `${cwd}/.figslice/current`;
    const scale = opts.scale === 2 ? 2 : 1;
    const fs = await createFigSlice({ port: opts.port ?? config.port, token: opts.token });
    const tables = await buildTokenTables(cwd, config);
    const result = await fs.extractSelection({
      outDir,
      scale,
      includeAssets: opts.assets ?? true,
      tokenTables: tables
    });
    const summary = {
      ok: true as const,
      spec: result.specPath,
      ref: result.refPath,
      assets: result.assetPaths.length,
      cssFailures: result.cssFailures
    };
    if (result.cssFailures > 0) {
      log(`${result.cssFailures} node(s) returned no CSS; their computed styles are empty.`);
    }
    if (opts.json === true) printJson(summary);
    else {
      log(`spec: ${summary.spec}`);
      log(`ref: ${summary.ref}`);
      log(`assets: ${summary.assets}`);
    }
    setExit(0);
  } catch (err) {
    if (opts.json === true) printJson({ ok: false, error: err instanceof Error ? err.message : String(err) });
    else log(`extract failed: ${err instanceof Error ? err.message : String(err)}`);
    setExit(2);
  }
}
