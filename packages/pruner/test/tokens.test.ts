import { describe, expect, it } from "vitest";
import {
  attachTokens,
  flattenTailwindColors,
  flattenValueTokens,
  parseCssVariables,
  pruneTree,
  isRawNode,
  resolveToken,
  type TokenTable
} from "../src/index.js";
import pricingRaw from "../../../fixtures/figma/pricing-card.raw.json" with { type: "json" };

const CSS_VARS = ":root { --ink: #0F172A; --paper: #FFFFFF; }";
const TAILWIND = { blue: { 700: "#1D4ED8" }, paper: "#FFFFFF" };

function tables(): TokenTable[] {
  return [parseCssVariables(CSS_VARS), flattenTailwindColors(TAILWIND)];
}


describe("token tables", () => {
  it("maps exact hex to the css var", () => {
    expect(resolveToken("#0F172A", tables())).toBe("var(--ink)");
  });

  it("maps through tailwind names and rgb spellings via culori", () => {
    expect(resolveToken("#1D4ED8", tables())).toBe("blue-700");
    expect(resolveToken("rgb(29, 78, 216)", tables())).toBe("blue-700");
  });

  it("leaves unmapped and unparseable values undefined", () => {
    expect(resolveToken("#123456", tables())).toBeUndefined();
    expect(resolveToken("notacolor", tables())).toBeUndefined();
  });
  it("maps non-color leaves on their literal in value tables", () => {
    const table = flattenValueTokens({ fontSize: { base: "16px" }, spacing: { 4: "8px" }, blue: { 700: "#1D4ED8" } });
    expect(table.get("16px")).toBe("fontSize-base");
    expect(table.get("8px")).toBe("spacing-4");
    expect(table.get("#1d4ed8")).toBe("blue-700");
  });
});

describe("attachTokens", () => {
  it("fills PlanTitle color from the token map", () => {
    const raw: unknown = pricingRaw;
    if (!isRawNode(raw)) throw new Error("pricing-card.raw.json failed the RawNode guard");
    const root = pruneTree(raw);
    attachTokens(root, tables());
    const title = (root.children ?? []).find((c) => c.name === "PlanTitle");
    expect(title?.tokens["color"]).toBe("var(--ink)");
    expect(title?.tokens["font-size"]).toBeUndefined();
  });
});
