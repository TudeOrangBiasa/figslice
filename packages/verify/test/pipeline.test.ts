import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PrunedNode, VerifyReport } from "@figslice/protocol";
import { verifyReportSchema } from "@figslice/protocol";
import {
  captureAndExtract,
  diffPngs,
  score,
  styleDiff,
  type TokenTable
} from "../src/index.js";

const DIR = join(__dirname, "..", "..", "..", "fixtures", "html");
const VIEWPORT = { width: 320, height: 220 };

function pricingSpec(): PrunedNode {
  return {
    id: "10:1",
    name: "PricingCard",
    role: "container",
    box: { x: 0, y: 0, width: 320, height: 220 },
    layout: { mode: "VERTICAL", gap: 16, padding: [24, 24, 24, 24] },
    css: {
      "background-color": "#FFFFFF",
      "padding-top": "24px",
      "padding-right": "24px",
      "padding-bottom": "24px",
      "padding-left": "24px",
      gap: "16px",
      "border-radius": "12px",
      "border-width": "1px",
      "border-color": "#CBD5E1"
    },
    tokens: { "background-color": "var(--paper)" },
    children: [
      {
        id: "10:4",
        name: "PlanTitle",
        role: "text",
        box: { x: 24, y: 24, width: 272, height: 28 },
        layout: { mode: "NONE" },
        css: {
          "font-family": "Inter",
          "font-size": "20px",
          "font-weight": "600",
          "line-height": "28px",
          "letter-spacing": "0px",
          color: "#0F172A"
        },
        tokens: { color: "var(--ink)" },
        text: "Pro Plan"
      },
      {
        id: "10:5",
        name: "CheckIcon",
        role: "svg",
        box: { x: 24, y: 68, width: 16, height: 16 },
        layout: { mode: "NONE" },
        css: {},
        tokens: {}
      }
    ]
  };
}

function tables(): TokenTable[] {
  return [
    new Map([
      ["#0f172a", "var(--ink)"],
      ["#ffffff", "var(--paper)"],
      ["16px", "text-base"],
      ["24px", "spacing-6"]
    ])
  ];
}

describe("Case A exact pipeline", () => {
  it("yields DONE with dfs at least 99 and a schema-valid report", async () => {
    const html = readFileSync(join(DIR, "pricing-card-exact.html"), "utf8");
    // Two independent captures: a self-diff would make pixelDiffRatio 0 tautological.
    const first = await captureAndExtract({ html }, { viewport: VIEWPORT, scale: 1 });
    const second = await captureAndExtract({ html }, { viewport: VIEWPORT, scale: 1 });
    const visual = diffPngs(first.buffer, second.buffer);
    expect(visual.pixelDiffRatio).toBe(0);
    const styled = styleDiff(pricingSpec(), first.dom, tables());
    expect(styled.drifts).toEqual([]);

    const s = score({
      ssim: visual.ssim,
      pixelDiffRatio: visual.pixelDiffRatio,
      stylePassRate: styled.stats.passes / styled.stats.total,
      avgDeltaE: styled.stats.avgDeltaE,
      highSeverityDrifts: styled.stats.highSeverityDrifts
    });
    expect(s.dfs).toBeGreaterThanOrEqual(99);

    const report: VerifyReport = {
      status: s.status,
      dfs: s.dfs,
      metrics: {
        ssim: visual.ssim,
        pixelDiffRatio: visual.pixelDiffRatio,
        colorDeltaEAvg: styled.stats.avgDeltaE,
        highSeverityDrifts: styled.stats.highSeverityDrifts
      },
      strategy: s.strategy,
      artifacts: {
        refPng: ".figslice/proof/a/ref.png",
        implPng: ".figslice/proof/a/impl.png",
        heatmapPng: ".figslice/proof/a/diff-heatmap.png",
        cropPairs: []
      },
      drifts: styled.drifts
    };
    const parsed = verifyReportSchema.safeParse(report);
    expect(parsed.success).toBe(true);
    expect(report.status).toBe("DONE");
  });
});

describe("Case B drift pipeline", () => {
  it("yields ACTION_REQUIRED with the three golden verdicts", async () => {
    const exact = readFileSync(join(DIR, "pricing-card-exact.html"), "utf8");
    const drifted = readFileSync(join(DIR, "pricing-card-drift.html"), "utf8");
    const ref = await captureAndExtract({ html: exact }, { viewport: VIEWPORT, scale: 1 });
    const impl = await captureAndExtract({ html: drifted }, { viewport: VIEWPORT, scale: 1 });
    const visual = diffPngs(ref.buffer, impl.buffer);
    expect(visual.pixelDiffRatio).toBeGreaterThan(0);
    expect(visual.cropPairs.length).toBeGreaterThanOrEqual(1);

    const styled = styleDiff(pricingSpec(), impl.dom, tables());
    const byProp = new Map(styled.drifts.map((d) => [d.property, d]));
    expect(byProp.get("paddingTop")).toMatchObject({ expected: "24px", actual: "16px", verdict: "DRIFT", severity: "high" });
    expect(byProp.get("fontSize")).toMatchObject({ expected: "20px", actual: "16px", verdict: "DRIFT", severity: "high" });
    const bg = byProp.get("backgroundColor");
    expect(bg?.verdict).toBe("HARDCODED");
    expect(bg?.deltaE ?? 0).toBeGreaterThan(0);

    const s = score({
      ssim: visual.ssim,
      pixelDiffRatio: visual.pixelDiffRatio,
      stylePassRate: styled.stats.passes / styled.stats.total,
      avgDeltaE: styled.stats.avgDeltaE,
      highSeverityDrifts: styled.stats.highSeverityDrifts
    });
    const report: VerifyReport = {
      status: s.status,
      dfs: s.dfs,
      metrics: {
        ssim: visual.ssim,
        pixelDiffRatio: visual.pixelDiffRatio,
        colorDeltaEAvg: styled.stats.avgDeltaE,
        highSeverityDrifts: styled.stats.highSeverityDrifts
      },
      strategy: s.strategy,
      artifacts: {
        refPng: ".figslice/proof/b/ref.png",
        implPng: ".figslice/proof/b/impl.png",
        heatmapPng: ".figslice/proof/b/diff-heatmap.png",
        cropPairs: [".figslice/proof/b/crop-1.png"]
      },
      drifts: styled.drifts
    };
    expect(verifyReportSchema.safeParse(report).success).toBe(true);
    expect(report.status).toBe("ACTION_REQUIRED");
    expect(report.strategy).toBe("SURGICAL_PATCH");
  });
});
