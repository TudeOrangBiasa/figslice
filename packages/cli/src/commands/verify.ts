import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildTokenTables, createFigSlice, loadConfig } from "@figslice/sdk";
import { log, printJson, setExit } from "../output.js";
import { renderProofHtml } from "../proof-gallery.js";

export type VerifyOptions = {
  url?: string;
  spec: string;
  selector?: string;
  threshold?: number;
  json?: boolean;
  port?: number;
  token?: string;
};

export async function verifyCommand(cwd: string, opts: VerifyOptions): Promise<void> {
  try {
    const pageUrl = opts.url;
    if (pageUrl === undefined) throw new Error("verify needs --url (local preview address).");
    const config = await loadConfig(cwd);
    const threshold = opts.threshold ?? config.threshold ?? 96;
    const fs = await createFigSlice({ port: opts.port ?? config.port, token: opts.token });
    const tables = await buildTokenTables(cwd, config);
    const runId = new Date().toISOString().replace(/[:.]/g, "-");
    const proofDir = join(opts.spec, "proof", runId);
    await mkdir(join(proofDir, "crops"), { recursive: true });
    const cropPairs = await fs.verify({
      specDir: opts.spec,
      url: pageUrl,
      selector: opts.selector,
      threshold,
      tokenTables: tables,
      artifacts: {
        refPng: join(opts.spec, "ref.png"),
        implPng: join(proofDir, "impl.png"),
        heatmapPng: join(proofDir, "diff-heatmap.png"),
        cropPairs: []
      }
    }).then(async (v) => {
      await writeFile(join(proofDir, "impl.png"), v.implPng);
      await writeFile(join(proofDir, "diff-heatmap.png"), v.heatmap);
      const pairs: string[] = [];
      let n = 1;
      for (const crop of v.crops) {
        const p = join(proofDir, "crops", `crop-${n}.png`);
        n += 1;
        await writeFile(p, crop);
        pairs.push(p);
      }
      const refBuf = await readFile(join(opts.spec, "ref.png"));
      await writeFile(
        join(proofDir, "proof.html"),
        renderProofHtml(v.report, { ref: refBuf, impl: v.implPng, heatmap: v.heatmap, crops: v.crops }, { url: pageUrl, threshold, runId })
      );
      return { ...v, cropPaths: pairs };
    });
    const withPaths = {
      ...cropPairs.report,
      artifacts: { ...cropPairs.report.artifacts, cropPairs: cropPairs.cropPaths }
    };
    await writeFile(join(proofDir, "verify-report.json"), JSON.stringify(withPaths, null, 2));
    printJson(withPaths);
    if (withPaths.status === "DONE") {
      if (opts.json !== true) log(`DONE dfs=${withPaths.dfs} proof=${proofDir}`);
      setExit(0);
    } else {
      if (opts.json !== true) {
        log(`ACTION_REQUIRED dfs=${withPaths.dfs} strategy=${withPaths.strategy} proof=${proofDir}`);
        for (const d of withPaths.drifts.slice(0, 5)) {
          log(`- [${d.severity}/${d.verdict}] ${d.nodeName} ${d.property}: ${d.expected} -> ${d.actual}`);
        }
      }
      setExit(1);
    }
  } catch (err) {
    if (opts.json === true) printJson({ ok: false, error: err instanceof Error ? err.message : String(err) });
    else log(`verify failed: ${err instanceof Error ? err.message : String(err)}`);
    setExit(2);
  }
}
