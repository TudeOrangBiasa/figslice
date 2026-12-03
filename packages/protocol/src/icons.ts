/** Shared icon vocabulary: the plugin exports these ids, the pruner keeps them. */
/** Node types Figma renders as vectors. Shared by the plugin export and the pruner. */
export const ICON_NODE_TYPES: Readonly<Record<string, true>> = {
  VECTOR: true,
  BOOLEAN_OPERATION: true,
  STAR: true,
  POLYGON: true
};

export function isIconNodeType(type: string): boolean {
  return ICON_NODE_TYPES[type] === true;
}

const ICON_CONTAINER_TYPES: Readonly<Record<string, true>> = {
  GROUP: true,
  COMPONENT: true,
  INSTANCE: true
};

/**
 * A group or component whose children are all vector primitives is one icon.
 * Exporting it as a single SVG keeps the container id, which is the id the
 * pruner preserves. Layout frames are excluded: a frame with one decorative
 * vector is not an icon.
 */
export function isIconContainer(node: { type: string; children?: readonly { type: string }[] }): boolean {
  const kids = node.children;
  return (
    ICON_CONTAINER_TYPES[node.type] === true &&
    kids !== undefined &&
    kids.length > 0 &&
    kids.every((c) => isIconNodeType(c.type))
  );
}
