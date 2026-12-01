import { formatHex, parse } from "culori";
import type { PrunedNode } from "@figslice/protocol";

/** Normalized color value -> repo token, e.g. "#1d4ed8" -> "var(--accent)". */
export type TokenTable = Map<string, string>;

/** Normalize any CSS color to lowercase hex. Undefined when unparseable. */
export function normalizeColor(value: string): string | undefined {
  try {
    const parsed = parse(value.trim());
    if (parsed === undefined) return undefined;
    return formatHex(parsed);
  } catch {
    return undefined;
  }
}

/** Parse `:root { --name: value }` custom properties into a token table. */
export function parseCssVariables(cssText: string): TokenTable {
  const table: TokenTable = new Map();
  const body = cssText.match(/:root\s*{([^}]*)}/)?.[1];
  if (body === undefined) return table;
  for (const decl of body.split(";")) {
    const match = decl.match(/(--[\w-]+)\s*:\s*(.+)/);
    const name = match?.[1]?.trim();
    const value = match?.[2]?.trim();
    if (name === undefined || value === undefined) continue;
    const norm = normalizeColor(value);
    if (norm !== undefined) table.set(norm, `var(${name})`);
  }
  return table;
}

/** Flatten nested tailwind-style color maps, e.g. { blue: { 700: "#..." } } -> "blue-700". */
export function flattenTailwindColors(colors: unknown, prefix = ""): TokenTable {
  const table: TokenTable = new Map();
  if (typeof colors !== "object" || colors === null) return table;
  for (const [key, value] of Object.entries(colors)) {
    const name = prefix === "" ? key : `${prefix}-${key}`;
    if (typeof value === "string") {
      const norm = normalizeColor(value);
      if (norm !== undefined) table.set(norm, name);
    } else {
      for (const [k, v] of flattenTailwindColors(value, name)) table.set(k, v);
    }
  }
  return table;
}
/**
 * Flatten any token section, colors or not. Color values normalize to hex
 * so computed rgb() hits them; anything else keys on its trimmed literal,
 * so a 16px spacing token still grounds a 16px render.
 */
export function flattenValueTokens(values: unknown, prefix = ""): TokenTable {
  const table: TokenTable = new Map();
  if (typeof values !== "object" || values === null) return table;
  for (const [key, value] of Object.entries(values)) {
    const name = prefix === "" ? key : `${prefix}-${key}`;
    if (typeof value === "string") {
      table.set(normalizeColor(value) ?? value.trim(), name);
    } else {
      for (const [k, v] of flattenValueTokens(value, name)) table.set(k, v);
    }
  }
  return table;
}

/** First exact token match across tables. Undefined means HARDCODED downstream. */
export function resolveToken(rawValue: string, tables: TokenTable[]): string | undefined {
  const norm = normalizeColor(rawValue);
  if (norm === undefined) return undefined;
  for (const table of tables) {
    const hit = table.get(norm);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/** Walk the pruned tree and fill node.tokens for every resolvable css value. */
export function attachTokens(root: PrunedNode, tables: TokenTable[]): void {
  const queue: PrunedNode[] = [root];
  while (queue.length > 0) {
    const node = queue.pop();
    if (node === undefined) continue;
    for (const [prop, value] of Object.entries(node.css)) {
      const token = resolveToken(value, tables);
      if (token !== undefined) node.tokens[prop] = token;
    }
    if (node.children !== undefined) queue.push(...node.children);
  }
}
