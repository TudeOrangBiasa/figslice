import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractSelectionResultSchema, serializedNodeSchema } from "@figslice/protocol";

const PACKAGE_ROOT = join(__dirname, "..");
const BUNDLE = join(tmpdir(), `figslice-sandbox-${process.pid}.js`);
const RUNNER = join(__dirname, "sandbox-runner.mjs");

type RunnerOutput = {
  sandbox: Record<string, string>;
  reply: { ok: boolean; result?: unknown; error?: { code: string; message: string } };
  asset: { ok: boolean; result?: unknown; error?: { code: string; message: string } };
  chunks: Array<{ ok: boolean; result?: { base64: string; sha256: string; nextOffset?: number } }>;
};

async function runInSandbox(scenario: "assets" | "heavy"): Promise<RunnerOutput> {
  const proc = spawnSync(process.execPath, [RUNNER, BUNDLE, scenario], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024
  });
  if (proc.status !== 0) {
    throw new Error(`sandbox runner failed (${proc.status}): ${proc.stderr || proc.stdout}`);
  }
  return JSON.parse(proc.stdout) as RunnerOutput;
}

describe("plugin bundle in a Figma-shaped sandbox", () => {
  beforeAll(async () => {
    // Build from source, not dist: a stale bundle must not be able to pass.
    await build({
      entryPoints: [join(PACKAGE_ROOT, "src", "code.ts")],
      bundle: true,
      format: "iife",
      target: "es2020",
      platform: "browser",
      define: { __html__: JSON.stringify("<html></html>") },
      outfile: BUNDLE,
      logLevel: "silent"
    });
  });

  afterAll(() => {
    rmSync(BUNDLE, { force: true });
  });

  it("extracts without btoa, crypto, or TextEncoder and links icon and image assets", async () => {
    const { sandbox, reply, asset, chunks } = await runInSandbox("assets");
    expect(sandbox["btoa"]).toBe("undefined");
    expect(sandbox["crypto"]).toBe("undefined");
    expect(sandbox["TextEncoder"]).toBe("undefined");
    expect(reply.ok).toBe(true);

    const parsed = extractSelectionResultSchema.parse(reply.result);
    // The wire tree is validated by the SDK before any pruning runs.
    expect(serializedNodeSchema.safeParse(parsed.rawTree).success).toBe(true);
    expect(parsed.frameId).toBe("10:1");
    expect(parsed.assets.map((a) => [a.assetKey, a.role])).toEqual([
      ["g1", "svg"],
      ["img1", "image"]
    ]);
    for (const asset of parsed.assets) {
      const bytes = Buffer.from(asset.base64, "base64");
      expect(bytes.length).toBeGreaterThan(0);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
    }
    // A container with an image fill is not a raster asset: its text child must
    // survive instead of being baked into a PNG.
    expect(parsed.assets.some((a) => a.assetKey === "card1")).toBe(false);
    // The icon container stays one asset even with a hidden text sibling, which
    // is the child set the pruner also sees.
    expect(parsed.assets.filter((a) => a.assetKey === "g1")).toHaveLength(1);

    // The ref PNG stayed inline and still decodes to the PNG magic bytes.
    const ref = Buffer.from(parsed.refPngBase64, "base64");
    expect([...ref.subarray(0, 4)]).toEqual([137, 80, 78, 71]);
    expect(createHash("sha256").update(ref).digest("hex")).toBe(parsed.refSha256);

    // Getter-backed names must survive serialization; undefined was the bug
    // this gate exists to catch.
    const walk = (node: unknown): void => {
      const n = node as { name?: unknown; children?: unknown[] };
      expect(typeof n.name).toBe("string");
      expect((n.name as string).length).toBeGreaterThan(0);
      for (const kid of n.children ?? []) walk(kid);
    };
    walk(parsed.rawTree);

    // A pending asset is refetched through exportNodeAsset, which must resolve
    // nodes with the async lookup under documentAccess: "dynamic-page".
    expect(asset.ok).toBe(true);
    const refetched = asset.result as { base64: string; sha256: string };
    expect(Buffer.from(refetched.base64, "base64").toString()).toBe("<svg/>");

    // Chunked transfer: every chunk carries the full-asset hash and the joined
    // bytes match the whole SVG.
    expect(chunks.length).toBe(3);
    const joined = Buffer.concat(chunks.map((c) => Buffer.from(c.result?.base64 ?? "", "base64")));
    expect(joined.toString()).toBe("<svg/>");
    for (const c of chunks) expect(c.result?.sha256).toBe(refetched.sha256);

    const tree = JSON.stringify(parsed.rawTree);
    expect(tree).toContain('"hasImageFill":true');
    expect(parsed.cssFailures).toBe(1);
  });

  it("moves an oversized ref PNG to pendingRef instead of dropping the small assets", async () => {
    const { reply } = await runInSandbox("heavy");
    expect(reply.ok).toBe(true);
    const parsed = extractSelectionResultSchema.parse(reply.result);
    // The wire tree is validated by the SDK before any pruning runs.
    expect(serializedNodeSchema.safeParse(parsed.rawTree).success).toBe(true);
    expect(parsed.pendingRef).toBe(true);
    expect(parsed.refPngBase64).toBe("");
    // The ref being deferred frees the budget, so small assets stay inline.
    expect(parsed.pendingAssetIds).toBeUndefined();
    expect(parsed.assets.map((a) => a.assetKey)).toEqual(["g1", "img1"]);
  });
});
