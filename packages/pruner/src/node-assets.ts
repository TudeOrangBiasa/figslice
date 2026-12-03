import type { PrunedNode } from "@figslice/protocol";

export type AssetNode = { id: string; name: string; ext: "svg" | "png" | "webp"; role: "svg" | "image" };

/** Collect nodes that need a binary export: svg clusters and bitmap images. */
export function collectAssetNodes(root: PrunedNode): AssetNode[] {
  const out: AssetNode[] = [];
  const queue: PrunedNode[] = [root];
  while (queue.length > 0) {
    const node = queue.pop();
    if (node === undefined) continue;
    if (node.role === "svg") out.push({ id: node.id, name: node.name, ext: "svg", role: "svg" });
    if (node.role === "image") out.push({ id: node.id, name: node.name, ext: "png", role: "image" });
    if (node.children !== undefined) queue.push(...node.children);
  }
  return out;
}

/** Link exported file paths back onto the pruned tree by node id. */
export function attachAssets(root: PrunedNode, paths: Map<string, string>): void {
  const queue: PrunedNode[] = [root];
  while (queue.length > 0) {
    const node = queue.pop();
    if (node === undefined) continue;
    const path = paths.get(node.id);
    if (path !== undefined) node.assetPath = path;
    if (node.children !== undefined) queue.push(...node.children);
  }
}
