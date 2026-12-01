import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { diffPngs } from "../src/index.js";

function solid(width: number, height: number, r: number, g: number, b: number): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      png.data[i] = r;
      png.data[i + 1] = g;
      png.data[i + 2] = b;
      png.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

function withRect(base: Buffer, rx: number, ry: number, rw: number, rh: number): Buffer {
  const png = PNG.sync.read(base);
  for (let y = ry; y < ry + rh; y++) {
    for (let x = rx; x < rx + rw; x++) {
      const i = (y * png.width + x) * 4;
      png.data[i] = 0;
      png.data[i + 1] = 0;
      png.data[i + 2] = 0;
    }
  }
  return PNG.sync.write(png);
}

describe("diffPngs", () => {
  it("reports zero diff and no crops for identical images", () => {
    const ref = solid(320, 220, 255, 255, 255);
    const diff = diffPngs(ref, ref);
    expect(diff.pixelDiffRatio).toBe(0);
    expect(diff.ssim).toBeGreaterThanOrEqual(0.99);
    expect(diff.heatmap.length).toBeGreaterThan(0);
    expect(diff.cropPairs).toEqual([]);
  });

  it("reports the changed region with at least one side-by-side crop", () => {
    const ref = solid(320, 220, 255, 255, 255);
    const impl = withRect(ref, 24, 24, 100, 50);
    const diff = diffPngs(ref, impl);
    expect(diff.pixelDiffRatio).toBeGreaterThan(0);
    expect(diff.ssim).toBeLessThan(1);
    expect(diff.cropPairs.length).toBeGreaterThanOrEqual(1);
    const crop = PNG.sync.read(diff.cropPairs[0] as Buffer);
    expect(crop.height).toBeGreaterThan(0);
    expect(crop.width).toBeGreaterThan(crop.height);
  });

  it("rejects mismatched sizes instead of comparing", () => {
    expect(() => diffPngs(solid(320, 220, 255, 255, 255), solid(160, 220, 255, 255, 255))).toThrow(
      /size mismatch/
    );
  });
});
