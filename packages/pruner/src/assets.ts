import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sha256Schema, type Sha256 } from "@figslice/protocol";

export type AssetInput = {
  key: string;
  slug: string;
  ext: "svg" | "png" | "webp";
  base64: string;
};

export type AssetRecord = { key: string; path: string; hash: Sha256 };

export type DedupedAssets = { records: AssetRecord[]; blobs: Map<Sha256, Buffer> };

/** Deduplicate exported buffers by SHA-256. Pure: no filesystem access. */
export function dedupeAssets(inputs: AssetInput[]): DedupedAssets {
  const blobs = new Map<Sha256, Buffer>();
  const byHash = new Map<string, AssetRecord>();
  const records: AssetRecord[] = [];
  for (const input of inputs) {
    const buffer = Buffer.from(input.base64, "base64");
    const hex = createHash("sha256").update(buffer).digest("hex");
    const hash = sha256Schema.parse(hex);
    let rec = byHash.get(hex);
    if (rec === undefined) {
      rec = { key: input.key, path: `assets/${input.slug}-${hex.slice(0, 8)}.${input.ext}`, hash };
      byHash.set(hex, rec);
      blobs.set(hash, buffer);
    }
    records.push({ key: input.key, path: rec.path, hash });
  }
  return { records, blobs };
}

/** Write each unique blob once. Returns the relative paths written. */
export async function writeAssets(outDir: string, deduped: DedupedAssets): Promise<string[]> {
  await mkdir(join(outDir, "assets"), { recursive: true });
  const pathByHash = new Map<Sha256, string>();
  for (const rec of deduped.records) {
    if (!pathByHash.has(rec.hash)) pathByHash.set(rec.hash, rec.path);
  }
  const written: string[] = [];
  for (const [hash, blob] of deduped.blobs) {
    const rel = pathByHash.get(hash);
    if (rel === undefined) continue;
    await writeFile(join(outDir, rel), blob);
    written.push(rel);
  }
  return written;
}
