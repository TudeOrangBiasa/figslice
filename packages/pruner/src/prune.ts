import type { PrunedNode } from "@figslice/protocol";
import { isIconNodeType } from "@figslice/protocol/icons";
import { collapseIconContainers } from "./icons.js";
import { isVisible, type RawNode } from "./types.js";

const CONTAINER_TYPES: Readonly<Record<string, true>> = {
  FRAME: true,
  GROUP: true,
  COMPONENT: true,
  COMPONENT_SET: true,
  INSTANCE: true,
  SECTION: true
};

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Drop nodes fully occluded by an opaque later sibling (paint order). */
export function stripOccluded(nodes: RawNode[]): RawNode[] {
  return nodes.filter((node, i) => {
    const box = node.absoluteBoundingBox;
    if (box === undefined) return true;
    return !nodes.slice(i + 1).some((later) => {
      if (!isVisible(later)) return false;
      const lb = later.absoluteBoundingBox;
      if (lb === undefined) return false;
      const contained =
        lb.x <= box.x &&
        lb.y <= box.y &&
        lb.x + lb.width >= box.x + box.width &&
        lb.y + lb.height >= box.y + box.height;
      return contained && hasOpaqueFill(later);
    });
  });
}

function hasOpaqueFill(node: RawNode): boolean {
  const fills = node.fills ?? [];
  if (
    fills.some(
      (f) => f.visible !== false && (f.opacity ?? 1) > 0 && (f.color?.a ?? 1) >= 1
    )
  ) {
    return true;
  }
  const bg = node.css?.["background"] ?? node.css?.["background-color"];
  return typeof bg === "string" && /^#[0-9a-fA-F]{6}$/.test(bg.trim());
}

function toRole(node: RawNode): PrunedNode["role"] {
  if (node.type === "TEXT") return "text";
  if (isIconNodeType(node.type)) return "svg";
  // Only leaf image fills are rasters. A container with an image fill keeps its
  // children: baking them into one PNG would erase text and tokens.
  if ((node.type === "IMAGE" || node.hasImageFill === true) && (node.children?.length ?? 0) === 0) return "image";
  if (CONTAINER_TYPES[node.type] === true) return "container";
  return "shape";
}

/** Single-child unstyled wrapper: contributes nothing, flatten it away. */
function isFlattenable(node: RawNode): boolean {
  if (CONTAINER_TYPES[node.type] !== true) return false;
  if ((node.children?.length ?? 0) !== 1) return false;
  if (node.characters !== undefined || node.assetHash !== undefined || node.hasImageFill === true) return false;
  return Object.keys(node.css ?? {}).length === 0;
}

function toLayout(node: RawNode): PrunedNode["layout"] {
  const mode =
    node.layoutMode === "HORIZONTAL" || node.layoutMode === "VERTICAL" ? node.layoutMode : "NONE";
  const layout: PrunedNode["layout"] = { mode };
  if (node.itemSpacing !== undefined) layout.gap = round2(node.itemSpacing);
  const { paddingTop: t, paddingRight: r, paddingBottom: b, paddingLeft: l } = node;
  if (t !== undefined || r !== undefined || b !== undefined || l !== undefined) {
    layout.padding = [round2(t ?? 0), round2(r ?? 0), round2(b ?? 0), round2(l ?? 0)];
  }
  return layout;
}

function convert(node: RawNode, ox: number, oy: number): PrunedNode | null {
  if (!isVisible(node)) return null;
  const box = node.absoluteBoundingBox ?? { x: ox, y: oy, width: 0, height: 0 };
  const pruned: PrunedNode = {
    id: node.id,
    name: node.name,
    role: toRole(node),
    box: {
      x: round2(box.x - ox),
      y: round2(box.y - oy),
      width: round2(box.width),
      height: round2(box.height)
    },
    layout: toLayout(node),
    css: { ...(node.css ?? {}) },
    tokens: {}
  };
  if (node.characters !== undefined) pruned.text = node.characters;
  // Raster nodes are atomic: the plugin exports one asset for the subtree, so
  // children must not appear in the spec asking for assets that do not exist.
  const atomic = pruned.role === "svg" || pruned.role === "image";
  const kids = atomic ? [] : convertChildren(node, ox, oy);
  if (kids.length > 0) pruned.children = kids;
  return pruned;
}

function convertChildren(node: RawNode, ox: number, oy: number): PrunedNode[] {
  const clustered = collapseIconContainers((node.children ?? []).filter(isVisible));
  const kept = stripOccluded(clustered);
  const out: PrunedNode[] = [];
  for (const kid of kept) {
    if (isFlattenable(kid)) {
      const only = kid.children?.[0];
      if (only !== undefined) {
        // The wrapper may hold an icon container; collapse it here too or the
        // spec would ask for child ids the plugin never exported.
        const [collapsed] = collapseIconContainers([only]);
        const flat = convert(collapsed ?? only, ox, oy);
        if (flat !== null) out.push(flat);
        continue;
      }
    }
    const c = convert(kid, ox, oy);
    if (c !== null) out.push(c);
  }
  return out;
}

/** Prune a raw plugin tree into a root-relative compact PrunedNode. */
export function pruneTree(root: RawNode): PrunedNode {
  // A selected icon (group/component of vectors) must collapse at the root too,
  // or its asset key diverges from the ids the spec asks for.
  const [collapsed] = collapseIconContainers([root]);
  const node = collapsed ?? root;
  const ox = node.absoluteBoundingBox?.x ?? 0;
  const oy = node.absoluteBoundingBox?.y ?? 0;
  const pruned = convert(node, ox, oy);
  if (pruned === null) throw new Error("pruneTree: root node is not visible");
  return pruned;
}
