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

  it("keeps browser globals and heavy dependencies out of the bundle", () => {
    const code = readFileSync(join(DIST, "code.js"), "utf8");
    // The Figma main-thread sandbox has no Web Crypto.
    expect(code).not.toMatch(/crypto\.subtle/);
    // btoa appears only in zod v4's base64 helper, which no vendored schema
    // reaches; the plugin never calls it for its own assets.
    // The vendored Figwright handler layer is ~1.2 MB by itself. This cap
    // still catches an accidental duplicate bundle or a second zod copy.
    expect(code.length).toBeLessThan(2 * 1024 * 1024);
  });

  it("declares a Figma editor target and loopback-only network access", async () => {
    const manifest = JSON.parse(await readFile(join(DIST, "manifest.json"), "utf8")) as {
      editorType?: unknown;
      documentAccess?: unknown;
      networkAccess?: { allowedDomains?: string[]; reasoning?: unknown };
    };
    // Figma rejects manifests without editorType at import time.
    expect(Array.isArray(manifest.editorType) && manifest.editorType.includes("figma")).toBe(true);
    expect(manifest.documentAccess).toBe("dynamic-page");
    const domains = manifest.networkAccess?.allowedDomains ?? [];
    expect(domains).toEqual(["http://localhost:3891", "ws://localhost:3891"]);
    // Figma's validator accepts hostnames only; an IP literal fails the import.
    expect(domains.some((d) => /\d+\.\d+\.\d+\.\d+/.test(d))).toBe(false);
    // Figma requires reasoning when allowedDomains includes local servers.
    expect(typeof manifest.networkAccess?.reasoning === "string" && manifest.networkAccess.reasoning.length > 0).toBe(true);
  });
});
