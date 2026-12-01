import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { flattenValueTokens, parseCssVariables, type TokenTable } from "@figslice/pruner";

export type FigSliceConfig = {
  port?: number;
  scale?: 1 | 2;
  threshold?: number;
  tokens?: { css?: string[]; tailwind?: string };
};

function isFigSliceConfig(value: unknown): value is FigSliceConfig {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  if (c["port"] !== undefined && typeof c["port"] !== "number") return false;
  if (c["scale"] !== undefined && c["scale"] !== 1 && c["scale"] !== 2) return false;
  if (c["threshold"] !== undefined && typeof c["threshold"] !== "number") return false;
  if (c["tokens"] !== undefined) {
    if (typeof c["tokens"] !== "object" || c["tokens"] === null) return false;
    const t = c["tokens"] as Record<string, unknown>;
    if (t["css"] !== undefined && !Array.isArray(t["css"])) return false;
    if (t["tailwind"] !== undefined && typeof t["tailwind"] !== "string") return false;
  }
  return true;
}

/** Load figslice.config.json from cwd. Absent or invalid file means defaults. */
export async function loadConfig(cwd: string): Promise<FigSliceConfig> {
  let text: string;
  try {
    text = await readFile(join(cwd, "figslice.config.json"), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  return isFigSliceConfig(parsed) ? parsed : {};
}

/**
 * Build token tables from project files: :root vars plus the colors,
 * fontSize, and spacing sections of a tailwind config, extended or top level.
 * A configured path that cannot be read is an error: silent token gaps would
 * mislabel every drift downstream.
 */
export async function buildTokenTables(cwd: string, config: FigSliceConfig): Promise<TokenTable[]> {
  const tables: TokenTable[] = [];
  for (const rel of config.tokens?.css ?? []) {
    const text = await readFile(join(cwd, rel), "utf8");
    tables.push(parseCssVariables(text));
  }
  if (config.tokens?.tailwind !== undefined) {
    // Runtime-selected specifier: the path comes from the user's figslice.config.json,
    // so no static import can name it.
    const mod = (await import(join(cwd, config.tokens.tailwind))) as {
      default?: unknown;
      theme?: unknown;
    };
    const root = (mod.default ?? mod) as {
      theme?: { extend?: Record<string, unknown>; colors?: unknown; fontSize?: unknown; spacing?: unknown };
    };
    const theme = root.theme ?? {};
    const scopes = [theme.extend, theme].filter(
      (s): s is Record<string, unknown> => typeof s === "object" && s !== null
    );
    for (const scope of scopes) {
      for (const section of [scope["colors"], scope["fontSize"], scope["spacing"]]) {
        tables.push(flattenValueTokens(section));
      }
    }
  }
  return tables;
}
