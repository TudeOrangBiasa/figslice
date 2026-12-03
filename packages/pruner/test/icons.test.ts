import { describe, expect, it } from "vitest";
import { collapseIconContainers, pruneTree, type RawNode } from "../src/index.js";

function vector(id: string, x: number): RawNode {
  return {
    id,
    name: `Icon${id}`,
    type: "VECTOR",
    visible: true,
    opacity: 1,
    absoluteBoundingBox: { x, y: 0, width: 16, height: 16 }
  };
}

const text: RawNode = {
  id: "t",
  name: "Label",
  type: "TEXT",
  visible: true,
  absoluteBoundingBox: { x: 40, y: 0, width: 60, height: 16 }
};

describe("collapseIconContainers", () => {
  it("collapses an all-vector container while keeping the container id", () => {
    const group: RawNode = {
      id: "g",
      name: "Icon",
      type: "GROUP",
      visible: true,
      absoluteBoundingBox: { x: 0, y: 0, width: 32, height: 16 },
      children: [vector("a", 0), vector("b", 16)]
    };
    const out = collapseIconContainers([group])[0];
    expect(out?.id).toBe("g");
    expect(out?.type).toBe("VECTOR");
    expect(out?.mergedFrom).toEqual(["a", "b"]);
    expect(out?.children).toEqual([]);
    expect(out?.absoluteBoundingBox).toEqual({ x: 0, y: 0, width: 32, height: 16 });
  });

  it("leaves mixed and lone siblings untouched", () => {
    const mixed: RawNode = {
      id: "m",
      name: "Row",
      type: "FRAME",
      visible: true,
      absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 16 },
      children: [vector("a", 0), text]
    };
    const lone = vector("l", 0);
    const out = collapseIconContainers([mixed, lone]);
    expect(out[0]).toBe(mixed);
    expect(out[1]).toBe(lone);
  });

  it("keeps the container id in the pruned tree so the asset key still matches", () => {
    const root: RawNode = {
      id: "1:1",
      name: "Card",
      type: "FRAME",
      visible: true,
      absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
      children: [
        {
          id: "g",
          name: "Icon",
          type: "GROUP",
          visible: true,
          absoluteBoundingBox: { x: 8, y: 8, width: 32, height: 16 },
          children: [vector("a", 8), vector("b", 24)]
        }
      ]
    };
    const icon = pruneTree(root).children?.[0];
    expect(icon?.id).toBe("g");
    expect(icon?.role).toBe("svg");
  });
});
