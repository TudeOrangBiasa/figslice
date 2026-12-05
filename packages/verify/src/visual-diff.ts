import pixelmatch from "pixelmatch";
import { ssim } from "ssim.js";
import { PNG } from "pngjs";
import { chromium } from "playwright";
import { extractDom, type DomNode } from "./dom-extractor.js";
import { capture, type CaptureOptions, type CaptureSource } from "./renderer.js";

export type ErrorBox = { x: number; y: number; width: number; height: number };

export type VisualDiff = {
  pixelDiffRatio: number;
  ssim: number;
  width: number;
  height: number;
  /** Red diff heatmap, PNG-encoded. Always written, even when empty. */
  heatmap: Buffer;
  /** Side-by-side ref/impl crops for the worst regions. Empty on exact match. */
  cropPairs: Buffer[];
};

const CELL = 32;
const PAD = 8;
const GAP = 8;

function overlaps(a: ErrorBox, b: ErrorBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function clampBox(box: ErrorBox, width: number, height: number): ErrorBox {
  const x = Math.max(0, box.x - PAD);
  const y = Math.max(0, box.y - PAD);
  const x2 = Math.min(width, box.x + box.width + PAD);
  const y2 = Math.min(height, box.y + box.height + PAD);
  return { x, y, width: x2 - x, height: y2 - y };
}

/** Rank grid cells by diff pixels and take the worst non-overlapping boxes. */
export function topErrorBoxes(diffData: Buffer, width: number, height: number, max: number): ErrorBox[] {
  const cols = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const counts = new Array<number>(cols * rows).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // pixelmatch paints identical pixels gray (r == g == b) and real
      // diffs red or yellow, so only colored pixels count as errors.
      const i = (y * width + x) * 4;
      const r = diffData[i];
      const g = diffData[i + 1];
      const b = diffData[i + 2];
      if (r !== g || g !== b) {
        const cell = Math.floor(y / CELL) * cols + Math.floor(x / CELL);
        const current = counts[cell];
        if (current !== undefined) counts[cell] = current + 1;
      }
    }
  }
  const ranked = counts
    .map((count, cell) => ({ count, cell }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || a.cell - b.cell);
  const picked: ErrorBox[] = [];
  for (const { cell } of ranked) {
    if (picked.length >= max) break;
    const cx = cell % cols;
    const cy = Math.floor(cell / cols);
    const box = clampBox({ x: cx * CELL, y: cy * CELL, width: CELL, height: CELL }, width, height);
    if (!picked.some((p) => overlaps(p, box))) picked.push(box);
  }
  return picked;
}

function stitchPair(ref: PNG, impl: PNG, box: ErrorBox): Buffer {
  const canvas = new PNG({ width: box.width * 2 + GAP, height: box.height });
  PNG.bitblt(ref, canvas, box.x, box.y, box.width, box.height, 0, 0);
  PNG.bitblt(impl, canvas, box.x, box.y, box.width, box.height, box.width + GAP, 0);
  return PNG.sync.write(canvas);
}

export function diffPngs(ref: Buffer, impl: Buffer, maxCrops = 5): VisualDiff {
  const a = PNG.sync.read(ref);
  const b = PNG.sync.read(impl);
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`diffPngs: size mismatch ${a.width}x${a.height} vs ${b.width}x${b.height}`);
  }
  const { width, height } = a;
  const diffImg = new PNG({ width, height });
  const diffPixels = pixelmatch(a.data, b.data, diffImg.data, width, height, { threshold: 0.1 });
  const { mssim } = ssim(
    { data: new Uint8ClampedArray(a.data), width, height },
    { data: new Uint8ClampedArray(b.data), width, height }
  );
  const boxes = topErrorBoxes(diffImg.data, width, height, maxCrops);
  return {
    pixelDiffRatio: diffPixels / (width * height),
    ssim: mssim,
    width,
    height,
    heatmap: PNG.sync.write(diffImg),
    cropPairs: boxes.map((box) => stitchPair(a, b, box))
  };
}

export type CapturedRender = {
  buffer: Buffer;
  width: number;
  height: number;
  dom: DomNode[];
};

/** Capture the screenshot and the DOM snapshot in one browser session. */
export async function captureAndExtract(
  source: CaptureSource,
  options: CaptureOptions,
  selector?: string
): Promise<CapturedRender> {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: options.viewport,
      deviceScaleFactor: options.scale
    });
    const page = await context.newPage();
    try {
      if ("html" in source) {
        await page.setContent(source.html, { waitUntil: "networkidle" });
      } else {
        await page.goto(source.url, { waitUntil: "networkidle" });
      }
      await page.evaluate(() => document.fonts.ready);
      if (selector !== undefined) {
        const found = await page.evaluate((sel: string) => document.querySelector(sel) !== null, selector);
        if (!found) {
          const err = new Error(`Selector not found: ${selector}`) as Error & { code: "SELECTOR_NOT_FOUND" };
          err.code = "SELECTOR_NOT_FOUND";
          throw err;
        }
      }
      const buffer = await page.screenshot({ type: "png" });
      const dom = await extractDom(page);
      return { buffer, width: options.viewport.width, height: options.viewport.height, dom };
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

export { capture };
