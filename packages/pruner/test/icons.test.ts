import { describe, expect, it } from "vitest";
import { clusterIcons, type RawNode } from "../src/index.js";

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

describe("clusterIcons", () => {
  it("merges consecutive vectors and leaves the rest in order", () => {
    const text: RawNode = {
      id: "t",
      name: "Label",
      type: "TEXT",
      visible: true,
      opacity: 1,
      absoluteBoundingBox: { x: 40, y: 0, width: 60, height: 16 }
    };
    const out = clusterIcons([vector("a", 0), vector("b", 16), text, vector("c", 100)]);
    expect(out).toHaveLength(3);
    const merged = out[0];
    expect(merged?.id).toBe("a+merged");
    expect(merged?.type).toBe("VECTOR");
    expect(merged?.absoluteBoundingBox).toEqual({ x: 0, y: 0, width: 32, height: 16 });
    expect(out[1]).toBe(text);
    expect(out[2]?.id).toBe("c");
  });

  it("passes a lone vector through untouched", () => {
    const lone = vector("a", 0);
    expect(clusterIcons([lone])).toEqual([lone]);
  });
});
