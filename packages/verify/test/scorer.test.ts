import { describe, expect, it } from "vitest";
import { score } from "../src/index.js";

describe("score", () => {
  it("reports DONE and NONE on a perfect render", () => {
    expect(
      score({ ssim: 1, pixelDiffRatio: 0, stylePassRate: 1, avgDeltaE: 0, highSeverityDrifts: 0 })
    ).toEqual({ dfs: 100, status: "DONE", strategy: "NONE" });
  });

  it("reports FULL_REWRITE below dfs 70", () => {
    const out = score({ ssim: 0.5, pixelDiffRatio: 0.5, stylePassRate: 0.5, avgDeltaE: 10, highSeverityDrifts: 5 });
    expect(out.dfs).toBeLessThan(70);
    expect(out).toMatchObject({ status: "ACTION_REQUIRED", strategy: "FULL_REWRITE" });
  });

  it("reports SURGICAL_PATCH in the middle band", () => {
    const out = score({ ssim: 0.95, pixelDiffRatio: 0.02, stylePassRate: 0.85, avgDeltaE: 1.5, highSeverityDrifts: 1 });
    expect(out).toMatchObject({ status: "ACTION_REQUIRED", strategy: "SURGICAL_PATCH" });
  });

  it("withholds DONE while a high-severity drift stands", () => {
    const out = score({ ssim: 1, pixelDiffRatio: 0, stylePassRate: 0.99, avgDeltaE: 0, highSeverityDrifts: 1, threshold: 90 });
    expect(out).toMatchObject({ status: "ACTION_REQUIRED", strategy: "SURGICAL_PATCH" });
  });
});
