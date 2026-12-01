import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIST = join(__dirname, "..", "dist");

describe("plugin static gate", () => {
  it("bundles code.js as a pure IIFE without ESM syntax", () => {
    const code = readFileSync(join(DIST, "code.js"), "utf8");
    expect(code.length).toBeGreaterThan(1000);
    expect(code).not.toMatch(/(^|\n)\s*import(\s|\(|"|'|`)/);
    expect(code).not.toMatch(/(^|\n)\s*export\s+(default|const|let|var|function|class|\{|\*)/);
  });

  it("restricts the manifest to the loopback bridge", async () => {
    const manifest = JSON.parse(await readFile(join(DIST, "manifest.json"), "utf8")) as {
      networkAccess?: { allowedDomains?: string[] };
    };
    expect(manifest.networkAccess?.allowedDomains).toEqual([
      "http://127.0.0.1:3891",
      "ws://127.0.0.1:3891"
    ]);
  });
});
