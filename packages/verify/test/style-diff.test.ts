import { describe, expect, it } from "vitest";
import type { PrunedNode } from "@figslice/protocol";
import { matchNodes, styleDiff, type TokenTable } from "../src/index.js";
import type { DomNode } from "../src/index.js";

function node(partial: Partial<PrunedNode> & { id: string; name: string }): PrunedNode {
  return {
    role: "container",
    box: { x: 0, y: 0, width: 100, height: 100 },
    layout: { mode: "NONE" },
    css: {},
    tokens: {},
    ...partial
  };
}

function dom(partial: Partial<DomNode> & { tag: string }): DomNode {
  return {
    text: "",
    box: { x: 0, y: 0, width: 100, height: 100 },
    css: {},
    ...partial
  };
}

const TABLES: TokenTable[] = [new Map([["16px", "text-base"]])];

describe("matchNodes", () => {
  it("prefers figma-id over text and iou", () => {
    const root = node({
      id: "1:1",
      name: "Root",
      box: { x: 0, y: 0, width: 200, height: 200 },
      children: [node({ id: "1:2", name: "A", role: "text", text: "Hi", box: { x: 10, y: 10, width: 50, height: 20 } })]
    });
    const d = dom({ tag: "div", text: "Hi", figmaId: "1:2", box: { x: 10, y: 10, width: 50, height: 20 } });
    const matches = matchNodes(root, [dom({ tag: "div", text: "Hi" }), d]);
    expect(matches.find((m) => m.spec.id === "1:2")?.method).toBe("figma-id");
  });
});

describe("styleDiff verdicts", () => {
  it("emits PASS, DRIFT, HARDCODED, VARIANT, and MISSING", () => {
    const root = node({
      id: "1:1",
      name: "Root",
      box: { x: 0, y: 0, width: 200, height: 200 },
      children: [
        node({ id: "1:2", name: "Ok", role: "text", text: "Hi", css: { "font-size": "20px" }, box: { x: 0, y: 0, width: 50, height: 20 } }),
        node({ id: "1:3", name: "Drifty", role: "text", text: "Yo", css: { "font-size": "20px" }, box: { x: 0, y: 30, width: 50, height: 20 } }),
        node({ id: "1:4", name: "Hard", role: "shape", css: { "background-color": "#FFFFFF" }, box: { x: 0, y: 60, width: 50, height: 20 } }),
        node({ id: "1:5", name: "Weird", role: "text", text: "Ghost", box: { x: 0, y: 90, width: 50, height: 20 } }),
        node({ id: "1:6", name: "Gone", role: "text", text: "Lost", box: { x: 500, y: 500, width: 10, height: 10 } })
      ]
    });
    const domNodes = [
      dom({ tag: "div", text: "Hi", figmaId: "1:2", css: { "font-size": "20px" }, box: { x: 0, y: 0, width: 50, height: 20 } }),
      dom({ tag: "div", text: "Yo", figmaId: "1:3", css: { "font-size": "16px" }, box: { x: 0, y: 30, width: 50, height: 20 } }),
      dom({ tag: "div", figmaId: "1:4", css: { "background-color": "rgb(1, 2, 3)" }, box: { x: 0, y: 60, width: 50, height: 20 } }),
      dom({ tag: "section", figmaId: "1:5", text: "", box: { x: 0, y: 90, width: 50, height: 20 } })
    ];
    const result = styleDiff(root, domNodes, TABLES);
    const byProp = new Map(result.drifts.map((d) => [`${d.nodeName}:${d.property}`, d.verdict]));
    expect(result.items.some((i) => i.verdict === "PASS")).toBe(true);
    expect(byProp.get("Drifty:fontSize")).toBe("DRIFT");
    expect(byProp.get("Hard:backgroundColor")).toBe("HARDCODED");
    expect(byProp.get("Weird:textContent")).toBe("VARIANT");
    expect(byProp.get("Gone:node")).toBe("MISSING");
    expect(result.stats.highSeverityDrifts).toBeGreaterThan(0);
  });
});
