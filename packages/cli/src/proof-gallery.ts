export type ProofDrift = {
  nodeName: string;
  selector: string;
  property: string;
  expected: string;
  actual: string;
  severity: string;
  verdict: string;
  deltaE?: number;
};

export type ProofReport = {
  status: string;
  dfs: number;
  strategy: string;
  metrics: { ssim: number; pixelDiffRatio: number; colorDeltaEAvg: number; highSeverityDrifts: number };
  drifts: ProofDrift[];
};

export type ProofImages = { ref: Buffer; impl: Buffer; heatmap: Buffer; crops: Buffer[] };

function esc(s: unknown): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function img(b64: string, alt: string, cls = ""): string {
  return `<img class="${cls}" alt="${esc(alt)}" src="data:image/png;base64,${b64}">`;
}

/**
 * Self-contained visual proof page. All PNGs inline as base64 so the file
 * can be opened straight from disk with no server. Pure function of the
 * verify result: same inputs always render the same page.
 */
export function renderProofHtml(
  report: ProofReport,
  images: ProofImages,
  meta: { url: string; threshold: number; runId: string }
): string {
  const ok = report.status === "DONE";
  const b64 = (b: Buffer): string => b.toString("base64");
  const rows = report.drifts
    .map(
      (d) => `<tr><td>${esc(d.severity)}</td><td>${esc(d.verdict)}</td><td>${esc(d.nodeName)}</td>` +
        `<td><code>${esc(d.property)}</code></td><td><code>${esc(d.expected)}</code></td>` +
        `<td><code>${esc(d.actual)}</code></td><td>${d.deltaE === undefined ? "" : d.deltaE.toFixed(2)}</td></tr>`
    )
    .join("\n");
  const crops = images.crops
    .map((c, i) => `<figure>${img(b64(c), `crop ${i + 1}`)}<figcaption>crop-${i + 1}</figcaption></figure>`)
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>FigSlice proof ${esc(meta.runId)}</title>
<style>
body{font:14px system-ui,sans-serif;margin:24px;max-width:1100px;color:#111}
.badge{display:inline-block;padding:4px 12px;border-radius:999px;color:#fff;font-weight:600}
.done{background:#16a34a}.action{background:#d97706}
.score{font-size:40px;font-weight:700}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
figure{margin:0}figcaption{font-size:12px;color:#555}
img{max-width:100%;border:1px solid #ddd}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:6px 8px;text-align:left}
code{background:#f4f4f4;padding:1px 4px}
.muted{color:#555}
</style></head>
<body>
<h1><span class="badge ${ok ? "done" : "action"}">${esc(report.status)}</span>
<span class="score">${esc(report.dfs)}</span></h1>
<p>strategy <code>${esc(report.strategy)}</code> · threshold ${esc(meta.threshold)} · url <code>${esc(meta.url)}</code><br>
<span class="muted">run ${esc(meta.runId)} · ssim ${esc(report.metrics.ssim)} · pixelDiff ${esc(report.metrics.pixelDiffRatio)} · ΔE avg ${esc(report.metrics.colorDeltaEAvg)} · high drifts ${esc(report.metrics.highSeverityDrifts)}</span></p>
<h2>Render vs reference</h2>
<div class="grid2"><figure>${img(b64(images.impl), "implementation")}<figcaption>implementation</figcaption></figure><figure>${img(b64(images.ref), "reference")}<figcaption>reference</figcaption></figure></div>
<h2>Diff heatmap</h2>
<figure>${img(b64(images.heatmap), "heatmap")}<figcaption>red = differing pixels</figcaption></figure>
<h2>Crop pairs (${images.crops.length})</h2>
<div class="grid2">${crops || "<p>Exact match: no error regions to crop.</p>"}</div>
<h2>Drift verdicts (${report.drifts.length})</h2>
<table><tr><th>severity</th><th>verdict</th><th>node</th><th>property</th><th>expected</th><th>actual</th><th>ΔE</th></tr>
${rows || '<tr><td colspan="7">No drifts.</td></tr>'}
</table>
</body></html>`;
}
