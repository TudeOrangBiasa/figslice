import type { PrunedNode, StyleDriftItem } from "@figslice/protocol";
import { deltaE, normalizeColorValue } from "./color-diff.js";
import type { DomNode } from "./dom-extractor.js";

/** Structural token table: normalized value -> repo token. Mirrors the pruner shape. */
export type TokenTable = Map<string, string>;

export type MatchMethod = "figma-id" | "text" | "iou" | "none";

export type NodeMatch = { spec: PrunedNode; dom: DomNode | null; method: MatchMethod };

type PropKind = "length" | "color" | "exact" | "font-family";

type ComparedProp = {
  css: string;
  prop: string;
  kind: PropKind;
  severity: "high" | "medium" | "low";
};

const COMPARED_PROPS: readonly ComparedProp[] = [
  { css: "font-family", prop: "fontFamily", kind: "font-family", severity: "low" },
  { css: "font-size", prop: "fontSize", kind: "length", severity: "high" },
  { css: "font-weight", prop: "fontWeight", kind: "exact", severity: "high" },
  { css: "line-height", prop: "lineHeight", kind: "length", severity: "medium" },
  { css: "letter-spacing", prop: "letterSpacing", kind: "length", severity: "medium" },
  { css: "color", prop: "color", kind: "color", severity: "high" },
  { css: "background-color", prop: "backgroundColor", kind: "color", severity: "high" },
  { css: "padding-top", prop: "paddingTop", kind: "length", severity: "high" },
  { css: "padding-right", prop: "paddingRight", kind: "length", severity: "high" },
  { css: "padding-bottom", prop: "paddingBottom", kind: "length", severity: "high" },
  { css: "padding-left", prop: "paddingLeft", kind: "length", severity: "high" },
  { css: "gap", prop: "gap", kind: "length", severity: "high" },
  { css: "border-radius", prop: "borderRadius", kind: "length", severity: "high" },
  { css: "border-width", prop: "borderWidth", kind: "length", severity: "medium" },
  { css: "border-color", prop: "borderColor", kind: "color", severity: "medium" },
  { css: "box-shadow", prop: "boxShadow", kind: "exact", severity: "medium" }
];

const PX_RE = /^([+-]?\d*\.?\d+)px$/;

function parsePx(value: string): number | undefined {
  const m = PX_RE.exec(value.trim());
  return m?.[1] === undefined ? undefined : Number(m[1]);
}

/** letter-spacing reports "normal" for unset; it means zero. */
function normalizeLength(value: string, css: string): string {
  if (css === "letter-spacing" && value.trim() === "normal") return "0px";
  return value;
}

function firstFamily(value: string): string {
  return (value.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "").toLowerCase();
}

function iou(a: PrunedNode["box"], b: DomNode["box"]): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter === 0) return 0;
  return inter / (a.width * a.height + b.width * b.height - inter);
}

function flattenSpec(root: PrunedNode): PrunedNode[] {
  const out: PrunedNode[] = [];
  const queue: PrunedNode[] = [root];
  while (queue.length > 0) {
    const node = queue.shift();
    if (node === undefined) continue;
    out.push(node);
    if (node.children !== undefined) queue.push(...node.children);
  }
  return out;
}

/**
 * Match spec nodes to DOM nodes. Priority: data-figma-id, then exact
 * text plus tag, then bounding-box IoU at or above 0.5. Each DOM node
 * matches at most once. Child boxes compare against DOM boxes shifted
 * by the matched root origin so both trees share an origin.
 */
export function matchNodes(specRoot: PrunedNode, dom: DomNode[]): NodeMatch[] {
  const specs = flattenSpec(specRoot);
  const used = new Set<DomNode>();
  const byFigmaId = new Map<string, DomNode>();
  for (const d of dom) {
    if (d.figmaId !== undefined && !byFigmaId.has(d.figmaId)) byFigmaId.set(d.figmaId, d);
  }
  const rootDom = byFigmaId.get(specRoot.id) ?? null;
  const ox = rootDom?.box.x ?? 0;
  const oy = rootDom?.box.y ?? 0;
  const shifted = dom.map((d) => ({
    node: d,
    box: { x: d.box.x - ox, y: d.box.y - oy, width: d.box.width, height: d.box.height }
  }));

  return specs.map((spec) => {
    const direct = byFigmaId.get(spec.id);
    if (direct !== undefined && !used.has(direct)) {
      used.add(direct);
      return { spec, dom: direct, method: "figma-id" as const };
    }
    if (spec.text !== undefined && spec.text !== "") {
      const textual = shifted.find(
        (s) => !used.has(s.node) && s.node.text === spec.text && s.node.tag !== "script"
      );
      if (textual !== undefined) {
        used.add(textual.node);
        return { spec, dom: textual.node, method: "text" as const };
      }
    }
    let best: DomNode | null = null;
    let bestIou = 0.5;
    for (const s of shifted) {
      if (used.has(s.node)) continue;
      const score = iou(spec.box, s.box);
      if (score >= bestIou) {
        bestIou = score;
        best = s.node;
      }
    }
    if (best !== null) {
      used.add(best);
      return { spec, dom: best, method: "iou" as const };
    }
    return { spec, dom: null, method: "none" as const };
  });
}

export type PropComparison = {
  prop: string;
  expected: string;
  actual: string;
  equal: boolean;
  deltaE?: number;
};

export function compareProp(
  expected: string,
  actual: string,
  kind: PropKind,
  css: string
): { equal: boolean; deltaE?: number } {
  if (kind === "color") {
    const d = deltaE(expected, actual);
    if (d !== undefined) return d < 1.0 ? { equal: true, deltaE: d } : { equal: false, deltaE: d };
    return { equal: expected.trim() === actual.trim() };
  }
  if (kind === "font-family") {
    return { equal: firstFamily(expected) === firstFamily(actual) };
  }
  const e = parsePx(normalizeLength(expected, css));
  const a = parsePx(normalizeLength(actual, css));
  if (e !== undefined && a !== undefined) return { equal: Math.abs(e - a) <= 1 };
  return { equal: expected.trim() === actual.trim() };
}

/**
 * Spec-side value for a compared property. Figma emits the `background`
 * shorthand where the DOM reports `background-color`; accept the shorthand
 * when it holds a single parseable color.
 */
function specValue(css: Record<string, string>, compared: ComparedProp): string | undefined {
  const direct = css[compared.css];
  if (direct !== undefined) return direct;
  if (compared.css === "background-color") {
    const shorthand = css["background"];
    if (shorthand !== undefined && deltaE(shorthand, shorthand) !== undefined) return shorthand;
  }
  return undefined;
}

function selectorFor(spec: PrunedNode, dom: DomNode | null): string {
  const id = dom?.figmaId ?? spec.id;
  return `[data-figma-id="${id}"]`;
}

export type StyleDiffResult = {
  items: Array<PropComparison & { verdict: StyleDriftItem["verdict"] }>;
  drifts: StyleDriftItem[];
  stats: { total: number; passes: number; avgDeltaE: number; highSeverityDrifts: number };
};

/**
 * Classify every spec-declared property. Only properties present in the
 * spec css compare; the spec is the source of truth, the DOM never invents
 * expectations. Mismatch rule: an actual value outside every token table
 * is HARDCODED, a mapped but wrong value is DRIFT.
 */
export function styleDiff(
  specRoot: PrunedNode,
  dom: DomNode[],
  tables: TokenTable[]
): StyleDiffResult {
  const matches = matchNodes(specRoot, dom);
  const items: StyleDiffResult["items"] = [];
  const drifts: StyleDriftItem[] = [];
  const deltaEs: number[] = [];

  const resolveActual = (raw: string): string | undefined => {
    const key = normalizeColorValue(raw) ?? raw.trim().toLowerCase();
    for (const t of tables) {
      const hit = t.get(key);
      if (hit !== undefined) return hit;
    }
    return undefined;
  };

  for (const { spec, dom: d } of matches) {
    const selector = selectorFor(spec, d);
    if (d === null) {
      const item = {
        prop: "node",
        expected: spec.name,
        actual: "(absent)",
        equal: false,
        verdict: "MISSING" as const
      };
      items.push(item);
      drifts.push({
        nodeName: spec.name,
        selector,
        property: "node",
        expected: spec.name,
        actual: "(absent)",
        severity: "high",
        verdict: "MISSING"
      });
      continue;
    }
    if (spec.role === "text" && d.text === "") {
      const item = {
        prop: "textContent",
        expected: spec.text ?? spec.name,
        actual: "(empty container)",
        equal: false,
        verdict: "VARIANT" as const
      };
      items.push(item);
      drifts.push({
        nodeName: spec.name,
        selector,
        property: "textContent",
        expected: spec.text ?? spec.name,
        actual: "(empty container)",
        severity: "medium",
        verdict: "VARIANT"
      });
      continue;
    }
    for (const compared of COMPARED_PROPS) {
      const expected = specValue(spec.css, compared);
      if (expected === undefined) continue;
      const actual = d.css[compared.css] ?? "";
      const { equal, deltaE: de } = compareProp(expected, actual, compared.kind, compared.css);
      if (de !== undefined) deltaEs.push(de);
      if (equal) {
        items.push({ prop: compared.prop, expected, actual, equal, ...(de === undefined ? {} : { deltaE: de }), verdict: "PASS" });
        continue;
      }
      const verdict = resolveActual(actual) === undefined ? "HARDCODED" : "DRIFT";
      items.push({ prop: compared.prop, expected, actual, equal, ...(de === undefined ? {} : { deltaE: de }), verdict });
      drifts.push({
        nodeName: spec.name,
        selector,
        property: compared.prop,
        expected,
        actual,
        ...(de === undefined ? {} : { deltaE: de }),
        severity: compared.severity,
        verdict
      });
    }
  }

  const rank = { high: 0, medium: 1, low: 2 };
  drifts.sort((a, b) => rank[a.severity] - rank[b.severity]);
  const capped = drifts.slice(0, 25);
  const passes = items.filter((i) => i.verdict === "PASS").length;
  return {
    items,
    drifts: capped,
    stats: {
      total: items.length,
      passes,
      avgDeltaE: deltaEs.length > 0 ? deltaEs.reduce((s, v) => s + v, 0) / deltaEs.length : 0,
      highSeverityDrifts: drifts.filter((d) => d.severity === "high").length
    }
  };
}
