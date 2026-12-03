import { describe, expect, it } from "vitest";
import {
  applyPreflightFix,
  auditPreflight,
  planPreflightFix,
  type AuditNode,
  type FixApi,
  type FixTarget
} from "../src/index.js";

function frame(id: string, name: string, kids: AuditNode[], layoutMode?: string): AuditNode {
  return {
    id,
    name,
    type: "FRAME",
    layoutMode,
    absoluteBoundingBox: { x: 0, y: 0, width: 300, height: 200 },
    children: kids
  };
}

function rect(id: string, name: string, x: number, y: number, w = 50, h = 50): AuditNode {
  return { id, name, type: "RECTANGLE", absoluteBoundingBox: { x, y, width: w, height: h } };
}

function target(): FixTarget {
  return {
    layoutMode: "NONE",
    itemSpacing: 8,
    paddingTop: 4,
    paddingRight: 4,
    paddingBottom: 4,
    paddingLeft: 4,
    primaryAxisAlignItems: "MIN",
    counterAxisAlignItems: "MIN",
    primaryAxisSizingMode: "AUTO",
    counterAxisSizingMode: "AUTO",
    layoutWrap: "WRAP"
  };
}

describe("auditPreflight", () => {
  it("flags generic names, missing auto layout, and overlaps", () => {
    const selection = [
      frame("1:1", "Frame 123", [rect("1:2", "Rectangle 45", 0, 0), rect("1:3", "Card", 25, 25)])
    ];
    const { clean, issues } = auditPreflight(selection);
    expect(clean).toBe(false);
    const rules = issues.map((i) => i.rule).sort();
    expect(rules).toEqual(["GENERIC_NAME", "GENERIC_NAME", "NO_AUTO_LAYOUT", "OVERLAPPING_SIBLINGS"]);
  });

  it("names every issue for getter-backed Figma nodes", () => {
    // Live Figma nodes expose `name` as a prototype getter, so spreading one
    // keeps `id` but drops `name`; the overlap rule used to emit undefined.
    class GetterNode implements AuditNode {
      readonly type = "RECTANGLE";
      constructor(
        readonly id: string,
        readonly absoluteBoundingBox: { x: number; y: number; width: number; height: number },
        private readonly label: string
      ) {}
      get name(): string {
        return this.label;
      }
    }
    const selection: AuditNode[] = [
      frame("1:1", "Row", [
        new GetterNode("1:2", { x: 0, y: 0, width: 50, height: 50 }, "A"),
        new GetterNode("1:3", { x: 25, y: 25, width: 50, height: 50 }, "B")
      ])
    ];
    const { issues } = auditPreflight(selection);
    expect(issues.map((i) => i.rule)).toContain("OVERLAPPING_SIBLINGS");
    for (const issue of issues) expect(issue.nodeName).toBeTruthy();
  });

  it("passes a clean auto-layout frame", () => {
    const selection = [
      frame("1:1", "PricingCard", [rect("1:2", "Title", 0, 0, 100, 20), rect("1:3", "Body", 0, 28, 100, 40)], "VERTICAL")
    ];
    expect(auditPreflight(selection)).toEqual({ clean: true, issues: [] });
  });
});

describe("planPreflightFix", () => {
  it("plans a row and keeps the real gap and insets", () => {
    const selection = [
      frame("1:1", "Row", [rect("1:2", "A", 20, 80, 60, 40), rect("1:3", "B", 92, 80, 60, 40)])
    ];
    expect(planPreflightFix(selection)).toEqual([
      { nodeId: "1:1", mode: "HORIZONTAL", itemSpacing: 12, padding: [0, 148, 0, 20] }
    ]);
  });

  it("plans a column and keeps the real gap and insets", () => {
    const selection = [
      frame("1:1", "Col", [rect("1:2", "A", 130, 20, 40, 60), rect("1:3", "B", 130, 92, 40, 60)])
    ];
    expect(planPreflightFix(selection)).toEqual([
      { nodeId: "1:1", mode: "VERTICAL", itemSpacing: 12, padding: [20, 0, 48, 0] }
    ]);
  });

  it("skips irregular gaps because reflow would move pixels", () => {
    const selection = [
      frame("1:1", "Mess", [
        rect("1:2", "A", 20, 80, 60, 40),
        rect("1:3", "B", 100, 80, 60, 40),
        rect("1:4", "C", 190, 80, 60, 40)
      ])
    ];
    expect(planPreflightFix(selection)).toEqual([]);
  });

  it("skips a child that sits 4px off the cross-axis centerline", () => {
    const selection = [
      frame("1:1", "AlmostCentered", [rect("1:2", "A", 20, 80, 60, 40), rect("1:3", "B", 92, 84, 60, 40)])
    ];
    expect(planPreflightFix(selection)).toEqual([]);
  });

  it("skips absolute children because they do not join the flow", () => {
    const absolute = rect("1:3", "Badge", 92, 80, 60, 40);
    const selection = [
      frame("1:1", "WithBadge", [{ ...rect("1:2", "A", 20, 80, 60, 40) }, { ...absolute, layoutPositioning: "ABSOLUTE" }])
    ];
    expect(planPreflightFix(selection)).toEqual([]);
  });

  it("skips a child that overhangs the container so padding stays non-negative", () => {
    const selection = [
      frame("1:1", "Overhang", [rect("1:2", "A", -0.5, 80, 60, 40), rect("1:3", "B", 71.5, 80, 60, 40)])
    ];
    expect(planPreflightFix(selection)).toEqual([]);
  });

  it("skips layouts whose per-gap tolerance would accumulate", () => {
    const selection = [
      frame("1:1", "Drifting", [
        rect("1:2", "A", 20, 80, 40, 40),
        rect("1:3", "B", 70, 80, 40, 40),
        rect("1:4", "C", 121, 80, 40, 40),
        rect("1:5", "D", 172, 80, 40, 40)
      ])
    ];
    expect(planPreflightFix(selection)).toEqual([]);
  });

  it("skips layer order that contradicts visual order", () => {
    const selection = [
      frame("1:1", "Reversed", [rect("1:2", "B", 92, 80, 60, 40), rect("1:3", "A", 20, 80, 60, 40)])
    ];
    expect(planPreflightFix(selection)).toEqual([]);
  });

  it("skips children that are not centered on the container cross axis", () => {
    const selection = [
      frame("1:1", "TopAligned", [rect("1:2", "A", 20, 0, 60, 40), rect("1:3", "B", 92, 0, 60, 40)])
    ];
    expect(planPreflightFix(selection)).toEqual([]);
  });
});

describe("applyPreflightFix", () => {
  it("applies geometry in one undo step and reports skips", () => {
    const targets = new Map<string, FixTarget>([["1:1", target()]]);
    let undos = 0;
    const api: FixApi = {
      commitUndo: () => {
        undos += 1;
      },
      findNode: (id) => targets.get(id)
    };
    const out = applyPreflightFix(
      [
        { nodeId: "1:1", mode: "HORIZONTAL", itemSpacing: 12, padding: [0, 148, 0, 20] },
        { nodeId: "9:9", mode: "VERTICAL", itemSpacing: 0, padding: [0, 0, 0, 0] }
      ],
      api
    );
    expect(out).toEqual({ fixedCount: 1, skippedIds: ["9:9"] });
    expect(undos).toBe(1);
    expect(targets.get("1:1")).toEqual({
      layoutMode: "HORIZONTAL",
      itemSpacing: 12,
      paddingTop: 0,
      paddingRight: 148,
      paddingBottom: 0,
      paddingLeft: 20,
      primaryAxisAlignItems: "MIN",
      counterAxisAlignItems: "CENTER",
      primaryAxisSizingMode: "FIXED",
      counterAxisSizingMode: "FIXED",
      layoutWrap: "NO_WRAP"
    });
  });

  it("reports a node whose write throws and still commits the undo step", () => {
    let undos = 0;
    const locked = target();
    Object.defineProperty(locked, "layoutMode", {
      set() {
        throw new Error("locked layer");
      },
      configurable: true
    });
    const api: FixApi = {
      commitUndo: () => {
        undos += 1;
      },
      findNode: (id) => (id === "1:1" ? locked : undefined)
    };
    const out = applyPreflightFix(
      [{ nodeId: "1:1", mode: "HORIZONTAL", itemSpacing: 0, padding: [0, 0, 0, 0] }],
      api
    );
    expect(out).toEqual({ fixedCount: 0, skippedIds: ["1:1"] });
    expect(undos).toBe(1);
  });
});
