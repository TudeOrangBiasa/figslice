import { isIconContainer } from "@figslice/protocol";
import type { RawBounds, RawNode } from "./types.js";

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
 * Collapse an icon container into one svg node that keeps the container's id.
 * The plugin exports that id as a single SVG, so the pruned node and the asset
 * key stay in sync. Returns a new list; inputs are not mutated.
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
