import { isIconContainer } from "@figslice/protocol/icons";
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
export function collapseIconContainers(nodes: readonly RawNode[]): RawNode[] {
  return nodes.map((node) => {
    const kids = (node.children ?? []).filter((k) => k.visible !== false);
    if (!isIconContainer({ type: node.type, children: kids })) return node;
    const boxes = kids.flatMap((k) => (k.absoluteBoundingBox !== undefined ? [k.absoluteBoundingBox] : []));
    return {
      ...node,
      type: "VECTOR",
      mergedFrom: kids.map((k) => k.id),
      absoluteBoundingBox: node.absoluteBoundingBox ?? (boxes.length > 0 ? unionBounds(boxes) : undefined),
      children: []
    };
  });
}
