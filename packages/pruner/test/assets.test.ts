import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dedupeAssets, writeAssets, type AssetInput } from "../src/index.js";

const SVG_A = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h16v16H0z"/></svg>').toString("base64");
const SVG_B = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="8"/></svg>').toString("base64");

function input(key: string, slug: string, base64: string): AssetInput {
  return { key, slug, ext: "svg", base64 };
}

describe("dedupeAssets", () => {
  it("writes one file for ten identical icons and links all ten", () => {
    const inputs = Array.from({ length: 10 }, (_, i) => input(`k${i}`, `check-icon`, SVG_A));
    const { records, blobs } = dedupeAssets(inputs);
    expect(blobs.size).toBe(1);
    const paths = new Set(records.map((r) => r.path));
    expect(paths.size).toBe(1);
    expect(records).toHaveLength(10);
    expect([...paths][0]).toMatch(/^assets\/check-icon-[0-9a-f]{8}\.svg$/);
  });

  it("keeps different buffers on different paths", () => {
    const { records } = dedupeAssets([input("a", "icon-a", SVG_A), input("b", "icon-b", SVG_B)]);
    expect(records[0]?.path).not.toBe(records[1]?.path);
  });
});

describe("writeAssets", () => {
  it("persists blobs and returns relative paths", async () => {
    const dir = mkdtempSync(join(tmpdir(), "figslice-assets-"));
    const deduped = dedupeAssets([input("a", "icon-a", SVG_A), input("b", "icon-b", SVG_B)]);
    const written = await writeAssets(dir, deduped);
    expect(written).toHaveLength(2);
    expect(readdirSync(join(dir, "assets"))).toHaveLength(2);
    expect(readFileSync(join(dir, written[0] as string), "utf8")).toContain("<svg");
  });
});
