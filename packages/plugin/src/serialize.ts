/** Structural view of a Figma scene node for serialization. Satisfied by mocks and real nodes. */
export type SerializableNode = {
  id: string;
  name: string;
  type: string;
  visible?: boolean;
  opacity?: number;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number } | null;
  layoutMode?: string;
  itemSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  characters?: string;
  fills?: unknown;
  boundVariables?: Record<string, unknown>;
  getCSSAsync?: () => Promise<Record<string, string>>;
  exportAsync?: (opts: { format: "PNG" | "SVG"; scale?: number }) => Promise<Uint8Array>;
  children?: readonly SerializableNode[];
};

export type SerializedNode = {
  id: string;
  name: string;
  type: string;
  visible?: boolean;
  opacity?: number;
  absoluteBoundingBox?: { x: number; y: number; width: number; height: number };
  layoutMode?: string;
  itemSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  css?: Record<string, string>;
  characters?: string;
  hasImageFill?: boolean;
  boundVariables?: Record<string, unknown>;
  children?: SerializedNode[];
};

export type SerializeStats = { cssFailures: number };

let lastYield = Date.now();

/** Yield to the Figma main thread when a traversal slice exceeds 40 ms. */
export async function maybeYield(now = Date.now()): Promise<void> {
  if (now - lastYield > 40) {
    lastYield = now;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** Figma returns `Paint[] | figma.mixed`; only a real array can carry an image paint. */
export function hasVisibleImageFill(fills: unknown): boolean {
  return (
    Array.isArray(fills) &&
    fills.some((paint) => {
      if (typeof paint !== "object" || paint === null) return false;
      const p = paint as { type?: unknown; visible?: unknown };
      return p.type === "IMAGE" && p.visible !== false;
    })
  );
}

async function serializeOne(node: SerializableNode, stats: SerializeStats): Promise<SerializedNode> {
  await maybeYield();
  const out: SerializedNode = { id: node.id, name: node.name, type: node.type };
  if (node.visible !== undefined) out.visible = node.visible;
  if (node.opacity !== undefined) out.opacity = node.opacity;
  if (node.absoluteBoundingBox !== undefined && node.absoluteBoundingBox !== null) {
    out.absoluteBoundingBox = node.absoluteBoundingBox;
  }
  if (node.layoutMode !== undefined) out.layoutMode = node.layoutMode;
  if (node.itemSpacing !== undefined) out.itemSpacing = node.itemSpacing;
  if (node.paddingTop !== undefined) out.paddingTop = node.paddingTop;
  if (node.paddingRight !== undefined) out.paddingRight = node.paddingRight;
  if (node.paddingBottom !== undefined) out.paddingBottom = node.paddingBottom;
  if (node.paddingLeft !== undefined) out.paddingLeft = node.paddingLeft;
  if (node.characters !== undefined) out.characters = node.characters;
  if (hasVisibleImageFill(node.fills)) out.hasImageFill = true;
  if (node.boundVariables !== undefined) out.boundVariables = node.boundVariables;
  if (node.getCSSAsync !== undefined) {
    try {
      out.css = await node.getCSSAsync();
    } catch {
      // Silent {} hides fidelity loss from every downstream check, so count it.
      out.css = {};
      stats.cssFailures += 1;
    }
  }
  const kids = node.children ?? [];
  if (kids.length > 0) {
    const outKids: SerializedNode[] = [];
    for (const kid of kids) outKids.push(await serializeOne(kid, stats));
    out.children = outKids;
  }
  return out;
}

/** Deep-serialize a selected subtree, yielding every 40 ms so Figma never freezes. */
export async function serializeTree(
  root: SerializableNode,
  stats: SerializeStats = { cssFailures: 0 }
): Promise<SerializedNode> {
  lastYield = Date.now();
  return serializeOne(root, stats);
}
