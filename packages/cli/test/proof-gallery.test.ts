import { describe, expect, it } from "vitest";
import { renderProofHtml } from "../src/proof-gallery.js";

// 1x1 transparent PNG.
const ONE_PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const REPORT = {
  status: "ACTION_REQUIRED",
  dfs: 82,
  strategy: "SURGICAL_PATCH",
  metrics: { ssim: 0.9, pixelDiffRatio: 0.04, colorDeltaEAvg: 2.5, highSeverityDrifts: 2 },
  drifts: [
    {
      nodeName: "Card<script>",
      selector: '[data-figma-id="10:1"]',
      property: "paddingTop",
      expected: "24px",
      actual: "16px",
      severity: "high",
      verdict: "DRIFT"
    }
  ]
};

describe("renderProofHtml", () => {
  it("inlines every image and escapes report text", () => {
    const html = renderProofHtml(
      REPORT,
      { ref: ONE_PX, impl: ONE_PX, heatmap: ONE_PX, crops: [ONE_PX, ONE_PX] },
      { url: "http://localhost:3000/x", threshold: 96, runId: "r1" }
    );
    const inlineCount = html.split("data:image/png;base64,").length - 1;
    expect(inlineCount).toBe(5);
    expect(html).toContain("ACTION_REQUIRED");
    expect(html).toContain("82");
    expect(html).toContain("paddingTop");
    expect(html).toContain("Card&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });

  it("renders the empty state for an exact match", () => {
    const html = renderProofHtml(
      { ...REPORT, status: "DONE", dfs: 100, strategy: "NONE", drifts: [] },
      { ref: ONE_PX, impl: ONE_PX, heatmap: ONE_PX, crops: [] },
      { url: "http://localhost:3000/x", threshold: 96, runId: "r1" }
    );
    expect(html).toContain("No drifts.");
    expect(html).toContain("Exact match");
  });
});
