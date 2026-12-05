import { readFileSync } from "node:fs";

/** One Figwright tool, as advertised by @figwright/mcp 0.8.1. */
export type FigwrightToolInfo = {
  name: string;
  description: string;
  kind: "read" | "write" | "local";
  destructive?: true;
  inputSchema: unknown;
};

type Catalog = { count: number; writeCount: number; tools: FigwrightToolInfo[] };

let cached: Catalog | undefined;

/**
 * The full Figwright catalog, loaded on demand. It is a build asset, not
 * inlined into the SDK, so importing FigSlice never pays its 500 KB.
 */
export function figwrightTools(): readonly FigwrightToolInfo[] {
  cached ??= JSON.parse(readFileSync(new URL("./figwright-catalog.json", import.meta.url), "utf8")) as Catalog;
  return cached.tools;
}
