import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { verifyReportSchema } from "@figslice/protocol";

const HELPER = join(__dirname, "..", "..", "..", ".omp", "skills", "verify", "helpers", "verify-report-check.mjs");

type Report = Record<string, unknown>;

function baseReport(): Report {
  return {
    status: "DONE",
    dfs: 99,
    metrics: { ssim: 0.99, pixelDiffRatio: 0.001, colorDeltaEAvg: 0.2, highSeverityDrifts: 0 },
    strategy: "NONE",
    artifacts: { refPng: "r.png", implPng: "i.png", heatmapPng: "h.png", cropPairs: [] },
    drifts: []
  };
}

function driftEntry(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    nodeName: "Card",
    selector: '[data-figma-id="10:1"]',
    property: "paddingTop",
    expected: "24px",
    actual: "16px",
    severity: "high",
    verdict: "DRIFT",
    ...over
  };
}

function helperExit(report: Report, args: string[] = []): number {
  const dir = mkdtempSync(join(tmpdir(), "figslice-conform-"));
  const file = join(dir, "report.json");
  writeFileSync(file, JSON.stringify(report));
  try {
    execFileSync(process.execPath, [HELPER, file, ...args], { stdio: "pipe" });
    return 0;
  } catch (err) {
    if (typeof err === "object" && err !== null && "status" in err && typeof err.status === "number") {
      return err.status;
    }
    throw err;
  }
}

function schemaOk(report: Report): boolean {
  return verifyReportSchema.safeParse(report).success;
}

const driftReport = (): Report => ({
  ...baseReport(),
  status: "ACTION_REQUIRED",
  dfs: 85,
  strategy: "SURGICAL_PATCH",
  metrics: { ssim: 0.9, pixelDiffRatio: 0.04, colorDeltaEAvg: 2.5, highSeverityDrifts: 2 },
  drifts: [driftEntry(), driftEntry({ property: "fontSize", expected: "20px", actual: "16px" })]
});

describe("report-check agrees with verifyReportSchema", () => {
  const cases: Array<[string, Report, boolean]> = [
    ["valid DONE", baseReport(), true],
    ["valid drift", driftReport(), true],
    ["dfs<70 with SURGICAL_PATCH is rejected by both", { ...driftReport(), dfs: 65 }, false],
    ["dfs<70 with FULL_REWRITE passes both", { ...driftReport(), dfs: 65, strategy: "FULL_REWRITE" }, true],
    ["DONE paired with SURGICAL_PATCH fails both", { ...baseReport(), strategy: "SURGICAL_PATCH" }, false],
    ["ACTION_REQUIRED paired with NONE fails both", { ...driftReport(), strategy: "NONE" }, false],
    ["missing artifacts key fails both", (() => { const r = baseReport(); delete r.artifacts; return r; })(), false],
    ["ssim out of range fails both", { ...baseReport(), metrics: { ssim: 1.5, pixelDiffRatio: 0, colorDeltaEAvg: 0, highSeverityDrifts: 0 } }, false],
    ["six crop pairs fail both (schema max 5)", { ...driftReport(), artifacts: { refPng: "r", implPng: "i", heatmapPng: "h", cropPairs: ["a", "b", "c", "d", "e", "f"] } }, false],
    ["26 drifts fail both (cap 25)", { ...driftReport(), drifts: Array.from({ length: 26 }, () => driftEntry()) }, false],
    ["unsorted drifts pass both (order is a nudge, not validity)", { ...driftReport(), drifts: [driftEntry({ severity: "low" }), driftEntry({ severity: "high" })] }, true],
    ["empty nodeName fails both", { ...driftReport(), drifts: [driftEntry({ nodeName: "" })] }, false]
  ];

  for (const [name, report, expectValid] of cases) {
    it(name, () => {
      expect(schemaOk(report)).toBe(expectValid);
      expect(helperExit(report)).toBe(expectValid ? 0 : 1);
    });
  }

  it("documents the one intentional divergence: threshold lives in the run, not the schema", () => {
    // DONE at dfs 90 with zero high drifts is schema-valid, but the default
    // threshold (96) run must flag it: the gate belongs to the invocation.
    const report = { ...baseReport(), dfs: 90 };
    expect(schemaOk(report)).toBe(true);
    expect(helperExit(report)).toBe(1);
    expect(helperExit(report, ["--threshold", "90"])).toBe(0);
  });
});
