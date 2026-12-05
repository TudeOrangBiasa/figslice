import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createFigSlice, loadConfig } from "@figslice/sdk";
import { diffPngs } from "@figslice/verify";
import { log, printJson, setExit } from "../output.js";

export type DiffOptions = {
  nodeId: string;
  baseline: string;
  update?: boolean;
  maxPixelRatio?: number;
  scale?: 1 | 2;
  out?: string;
  json?: boolean;
  port?: number;
  token?: string;
};

export async function diffCommand(cwd: string, opts: DiffOptions): Promise<void> {
  try {
    const config = await loadConfig(cwd);
    const fs = await createFigSlice({ port: opts.port ?? config.port, token: opts.token });
    const scale = opts.scale ?? 1;
    const exported = await fs.exportNode(opts.nodeId, "PNG", scale);
    const baselinePath = resolve(cwd, opts.baseline);

    if (opts.update === true) {
      await mkdir(dirname(baselinePath), { recursive: true });
      await writeFile(baselinePath, exported.bytes);
      const updated = {
        ok: true,
        updated: true,
        baseline: baselinePath,
        sha256: exported.sha256,
        bytes: exported.bytes.length
      };
      if (opts.json === true) printJson(updated);
      else log(`baseline updated ${baselinePath} bytes=${exported.bytes.length}`);
      setExit(0);
      return;
    }

    const baselineBytes = await readFile(baselinePath).catch(() => null);
    if (baselineBytes === null) {
      throw new Error(`Baseline ${baselinePath} not found; run diff --update first.`);
    }

    const runId = new Date().toISOString().replace(/[:.]/g, "-");
    const outDir = resolve(cwd, opts.out ?? join(".figslice", "diff", runId));
    await mkdir(outDir, { recursive: true });
    const currentPath = join(outDir, "current.png");
    await writeFile(currentPath, exported.bytes);

    let visual: ReturnType<typeof diffPngs>;
    try {
      visual = diffPngs(baselineBytes, exported.bytes);
    } catch (err) {
      const report = {
        ok: false,
        status: "SIZE_MISMATCH",
        nodeId: opts.nodeId,
        baseline: baselinePath,
        error: err instanceof Error ? err.message : String(err),
        artifacts: { current: currentPath }
      };
      await writeFile(join(outDir, "diff-report.json"), JSON.stringify(report, null, 2));
      if (opts.json === true) printJson(report);
      else log(`SIZE_MISMATCH ${report.error} current=${currentPath}`);
      setExit(1);
      return;
    }

    const maxPixelRatio = opts.maxPixelRatio ?? 0.01;
    const pass = visual.pixelDiffRatio <= maxPixelRatio;
    const heatmapPath = join(outDir, "diff-heatmap.png");
    const reportPath = join(outDir, "diff-report.json");
    await writeFile(heatmapPath, visual.heatmap);
    const report = {
      status: pass ? "PASS" : "FAIL",
      nodeId: opts.nodeId,
      baseline: baselinePath,
      scale,
      pixelDiffRatio: Number(visual.pixelDiffRatio.toFixed(6)),
      ssim: Number(visual.ssim.toFixed(4)),
      maxPixelRatio,
      width: visual.width,
      height: visual.height,
      artifacts: { current: currentPath, heatmap: heatmapPath, report: reportPath }
    };
    await writeFile(reportPath, JSON.stringify(report, null, 2));
    if (opts.json === true) printJson(report);
    else log(`${report.status} pixelDiffRatio=${report.pixelDiffRatio} ssim=${report.ssim} out=${outDir}`);
    setExit(pass ? 0 : 1);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (opts.json === true) printJson({ ok: false, error: message });
    else log(`diff failed: ${message}`);
    setExit(2);
  }
}
