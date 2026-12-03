export type RawBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type RawFill = {
  visible?: boolean;
  opacity?: number;
  color?: { r: number; g: number; b: number; a?: number };
};

/** Minimal raw Figma node as delivered by the plugin over the bridge. */
export type RawNode = {
  id: string;
  name: string;
  type: string;
  visible?: boolean;
  opacity?: number;
  absoluteBoundingBox?: RawBounds;
  layoutMode?: string;
  itemSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  css?: Record<string, string>;
  characters?: string;
  hasImageFill?: boolean;
  assetHash?: string;
  fills?: RawFill[];
  mergedFrom?: string[];
  children?: RawNode[];
};

export function isRawNode(value: unknown): value is RawNode {
  if (typeof value !== "object" || value === null) return false;
  const n = value as Record<string, unknown>;
  return typeof n["id"] === "string" && typeof n["name"] === "string" && typeof n["type"] === "string";
}
