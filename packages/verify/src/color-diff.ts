import { differenceCiede2000, formatHex, parse } from "culori";

const compare = differenceCiede2000();

/**
 * CIEDE2000 perceptual distance between two CSS colors.
 * Undefined when either side is unparseable; the caller then falls back
 * to exact string comparison instead of inventing a number.
 */
export function deltaE(a: string, b: string): number | undefined {
  const ca = parse(a.trim());
  const cb = parse(b.trim());
  if (ca === undefined || cb === undefined) return undefined;
  return compare(ca, cb);
}

/**
 * Normalize any CSS color to lowercase hex for token-table lookup.
 * Undefined for non-colors; the caller then falls back to the raw value.
 */
export function normalizeColorValue(value: string): string | undefined {
  const parsed = parse(value.trim());
  if (parsed === undefined) return undefined;
  return formatHex(parsed);
}
