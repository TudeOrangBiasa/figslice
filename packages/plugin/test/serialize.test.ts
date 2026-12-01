import { describe, expect, it } from "vitest";
import { serializeTree, type SerializableNode } from "../src/index.js";

function leaf(partial: Partial<SerializableNode> & { id: string; name: string; type: string }): SerializableNode {
  return { visible: true, opacity: 1, ...partial };
}

describe("serializeTree", () => {
  it("copies scalars, css, and characters through the hierarchy", async () => {
    const root: SerializableNode = leaf({
      id: "10:1",
      name: "PricingCard",
      type: "FRAME",
      absoluteBoundingBox: { x: 120, y: 80, width: 320, height: 220 },
      layoutMode: "VERTICAL",
      itemSpacing: 16,
      getCSSAsync: async () => ({ background: "#FFFFFF" }),
      children: [
        leaf({
          id: "10:4",
          name: "PlanTitle",
          type: "TEXT",
          characters: "Pro Plan",
          absoluteBoundingBox: { x: 144, y: 104, width: 272, height: 28 },
          getCSSAsync: async () => ({ "font-size": "20px" })
        })
      ]
    });
    const out = await serializeTree(root);
    expect(out.id).toBe("10:1");
    expect(out.css).toEqual({ background: "#FFFFFF" });
    expect(out.children).toHaveLength(1);
    expect(out.children?.[0]).toMatchObject({
      id: "10:4",
      characters: "Pro Plan",
      css: { "font-size": "20px" }
    });
  });

  it("survives a failing getCSSAsync with an empty css map", async () => {
    const root = leaf({
      id: "1:1",
      name: "Broken",
      type: "RECTANGLE",
      getCSSAsync: async () => {
        throw new Error("sandbox denied");
      }
    });
    expect((await serializeTree(root)).css).toEqual({});
  });
});
