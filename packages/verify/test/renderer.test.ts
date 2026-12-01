import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { captureAndExtract, diffPngs } from "../src/index.js";

const FIXTURE = join(__dirname, "..", "..", "..", "fixtures", "html", "pricing-card-exact.html");

describe("Case A exact capture", () => {
  it("captures twice with zero pixel diff and empty crops", async () => {
    const html = readFileSync(FIXTURE, "utf8");
    const first = await captureAndExtract({ html }, { viewport: { width: 320, height: 220 }, scale: 1 });
    const second = await captureAndExtract({ html }, { viewport: { width: 320, height: 220 }, scale: 1 });
    const diff = diffPngs(first.buffer, second.buffer);
    expect(diff.pixelDiffRatio).toBe(0);
    expect(diff.ssim).toBeGreaterThanOrEqual(0.99);
    expect(diff.heatmap.length).toBeGreaterThan(0);
    expect(diff.cropPairs).toEqual([]);
  });

  it("extracts the title with its computed font size", async () => {
    const html = readFileSync(FIXTURE, "utf8");
    const { dom } = await captureAndExtract(
      { html },
      { viewport: { width: 320, height: 220 }, scale: 1 }
    );
    const title = dom.find((n) => n.text === "Pro Plan");
    expect(title).toBeDefined();
    expect(title?.css["font-size"]).toBe("20px");
    expect(title?.css["color"]).toBe("rgb(15, 23, 42)");
    expect(title?.box.width).toBeGreaterThan(0);
  });
});
