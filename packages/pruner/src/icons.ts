import type { RawBounds, RawNode } from "./types.js";

export const ICON_TYPES: ReadonlySet<string> = new Set(["VECTOR", "BOOLEAN_OPERATION", "STAR", "POLYGON"]);

function unionBounds(boxes: RawBounds[]): RawBounds {
  const xs = boxes.map((b) => b.x);
  const ys = boxes.map((b) => b.y);
  const x2s = boxes.map((b) => b.x + b.width);
  const y2s = boxes.map((b) => b.y + b.height);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...x2s) - x, height: Math.max(...y2s) - y };
}

/**
 * Merge consecutive vector/boolean siblings into one SVG node so the plugin
 * exports a single icon asset instead of one per path segment.
 */
export function clusterIcons(nodes: RawNode[]): RawNode[] {
  const out: RawNode[] = [];
  let run: RawNode[] = [];
  const flush = () => {
    if (run.length === 0) return;
    if (run.length === 1 && run[0] !== undefined) {
      out.push(run[0]);
    } else {
      const first = run[0];
      if (first !== undefined) {
        const boxes = run.flatMap((n) => (n.absoluteBoundingBox ? [n.absoluteBoundingBox] : []));
        out.push({
          ...first,
          id: `${first.id}+merged`,
          name: `${first.name}__icons`,
          type: "VECTOR",
          assetHash: undefined,
          mergedFrom: run.map((n) => n.id),
          absoluteBoundingBox: boxes.length > 0 ? unionBounds(boxes) : first.absoluteBoundingBox,
          children: []
        });
      }
    }
    run = [];
  };
  for (const node of nodes) {
    if (node.visible !== false && ICON_TYPES.has(node.type)) {
      run.push(node);
    } else {
      flush();
      out.push(node);
    }
  }
  flush();
  return out;
}
