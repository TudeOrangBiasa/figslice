import { describe, expect, it } from "vitest";
import {
  attachAssets,
  collectAssetNodes,
  isRawNode,
  pruneTree,
  type RawNode
} from "../src/index.js";
import pricingRaw from "../../../fixtures/figma/pricing-card.raw.json" with { type: "json" };

function loadFixture(): RawNode {
  const raw: unknown = pricingRaw;
  if (!isRawNode(raw)) throw new Error("pricing-card.raw.json failed the RawNode guard");
  return raw;
}

function leaf(
  id: string,
  name: string,
  type: string,
  overrides: Partial<RawNode> = {}
): RawNode {
  return {
    id,
    name,
    type,
    visible: true,
    opacity: 1,
    absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 20 },
    css: {
      color: "#0F172A",
      "font-family": "Inter",
      "font-size": "20px",
      "font-weight": "600",
      "line-height": "28px",
      "letter-spacing": "0px"
    },
    ...overrides
  };
}

describe("pricing-card golden fixture", () => {
  it("strips HiddenHelper, flattens the wrapper, normalizes the title box", () => {
    const pruned = pruneTree(loadFixture());
    expect(pruned.box).toEqual({ x: 0, y: 0, width: 320, height: 220 });
    expect(pruned.layout).toEqual({ mode: "VERTICAL", gap: 16, padding: [24, 24, 24, 24] });
    const names = (pruned.children ?? []).map((c) => c.name);
    expect(names).not.toContain("HiddenHelper");
    expect(names).not.toContain("RedundantWrapper");
    const title = (pruned.children ?? []).find((c) => c.name === "PlanTitle");
    expect(title?.role).toBe("text");
    expect(title?.box).toEqual({ x: 24, y: 24, width: 272, height: 28 });
    expect(title?.text).toBe("Pro Plan");
  });

  it("collects the icon for export and links the asset path back", () => {
    const pruned = pruneTree(loadFixture());
    const assets = collectAssetNodes(pruned);
    expect(assets).toEqual([{ id: "10:5", name: "CheckIcon", ext: "svg", role: "svg" }]);
    attachAssets(pruned, new Map([["10:5", "assets/check-icon-a1b2c3d4.svg"]]));
    const icon = (pruned.children ?? []).find((c) => c.name === "CheckIcon");
    expect(icon?.assetPath).toBe("assets/check-icon-a1b2c3d4.svg");
  });
});

describe("svg leaves", () => {
  it("drops the vector children of a boolean operation so no asset is orphaned", () => {
    const root: RawNode = {
      id: "1:1",
      name: "Root",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
      children: [
        {
          id: "1:2",
          name: "Glyph",
          type: "BOOLEAN_OPERATION",
          absoluteBoundingBox: { x: 8, y: 8, width: 32, height: 32 },
          children: [
            {
              id: "1:3",
              name: "PathA",
              type: "VECTOR",
              absoluteBoundingBox: { x: 8, y: 8, width: 16, height: 32 }
            },
            {
              id: "1:4",
              name: "PathB",
              type: "VECTOR",
              absoluteBoundingBox: { x: 24, y: 8, width: 16, height: 32 }
            }
          ]
        }
      ]
    };
    const glyph = pruneTree(root).children?.[0];
    expect(glyph?.role).toBe("svg");
    expect(glyph?.children).toBeUndefined();
    expect(collectAssetNodes(pruneTree(root)).map((a) => a.id)).toEqual(["1:2"]);
  });
});

describe("icon selection roots", () => {
  it("collapses a selected component of vectors at the root", () => {
    const root: RawNode = {
      id: "2:1",
      name: "StarIcon",
      type: "COMPONENT",
      absoluteBoundingBox: { x: 10, y: 10, width: 24, height: 24 },
      children: [
        { id: "2:2", name: "PathA", type: "VECTOR", absoluteBoundingBox: { x: 10, y: 10, width: 12, height: 24 } },
        { id: "2:3", name: "PathB", type: "VECTOR", absoluteBoundingBox: { x: 22, y: 10, width: 12, height: 24 } }
      ]
    };
    const pruned = pruneTree(root);
    expect(pruned.id).toBe("2:1");
    expect(pruned.role).toBe("svg");
    expect(pruned.children).toBeUndefined();
    expect(collectAssetNodes(pruned)).toEqual([{ id: "2:1", name: "StarIcon", ext: "svg", role: "svg" }]);
  });

  it("keeps a container with an image fill structural and exports no raster", () => {
    const root: RawNode = {
      id: "3:1",
      name: "Hero",
      type: "FRAME",
      hasImageFill: true,
      absoluteBoundingBox: { x: 0, y: 0, width: 320, height: 200 },
      children: [
        {
          id: "3:2",
          name: "Headline",
          type: "TEXT",
          characters: "Ship it",
          absoluteBoundingBox: { x: 16, y: 16, width: 200, height: 32 }
        }
      ]
    };
    const pruned = pruneTree(root);
    expect(pruned.role).toBe("container");
    expect(pruned.children).toHaveLength(1);
    expect(collectAssetNodes(pruned)).toEqual([]);
  });
});

describe("icon wrappers", () => {
  it("collapses an icon group reached through a flattenable single-child wrapper", () => {
    const root: RawNode = {
      id: "4:1",
      name: "Root",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
      children: [
        {
          id: "4:2",
          name: "Wrapper",
          type: "GROUP",
          absoluteBoundingBox: { x: 8, y: 8, width: 32, height: 16 },
          children: [
            {
              id: "4:3",
              name: "Icon",
              type: "GROUP",
              absoluteBoundingBox: { x: 8, y: 8, width: 32, height: 16 },
              children: [
                { id: "4:4", name: "PathA", type: "VECTOR", absoluteBoundingBox: { x: 8, y: 8, width: 16, height: 16 } },
                { id: "4:5", name: "PathB", type: "VECTOR", absoluteBoundingBox: { x: 24, y: 8, width: 16, height: 16 } }
              ]
            }
          ]
        }
      ]
    };
    const pruned = pruneTree(root);
    expect(pruned.children?.map((c) => [c.id, c.role])).toEqual([["4:3", "svg"]]);
    expect(collectAssetNodes(pruned).map((a) => a.id)).toEqual(["4:3"]);
  });

  it("treats an opacity-0 sibling the same way the plugin does", () => {
    const icon: RawNode = {
      id: "5:1",
      name: "Icon",
      type: "GROUP",
      absoluteBoundingBox: { x: 0, y: 0, width: 32, height: 16 },
      children: [
        { id: "5:2", name: "Path", type: "VECTOR", absoluteBoundingBox: { x: 0, y: 0, width: 16, height: 16 } },
        {
          id: "5:3",
          name: "Ghost",
          type: "RECTANGLE",
          opacity: 0,
          absoluteBoundingBox: { x: 16, y: 0, width: 16, height: 16 }
        }
      ]
    };
    const root: RawNode = {
      id: "5:0",
      name: "Root",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
      children: [icon]
    };
    const pruned = pruneTree(root);
    expect(pruned.children?.[0]?.id).toBe("5:1");
    expect(pruned.children?.[0]?.role).toBe("svg");
  });
});

describe("image fills", () => {
  it("marks a node with an image fill as an image and collects a png asset", () => {
    const root: RawNode = {
      id: "1:1",
      name: "Root",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
      children: [
        {
          id: "1:2",
          name: "Hero",
          type: "RECTANGLE",
          hasImageFill: true,
          absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 }
        }
      ]
    };
    const pruned = pruneTree(root);
    expect(pruned.children?.[0]?.role).toBe("image");
    expect(collectAssetNodes(pruned)).toEqual([{ id: "1:2", name: "Hero", ext: "png", role: "image" }]);
  });
});

describe("occlusion", () => {
  it("drops a node fully covered by an opaque later sibling", () => {
    const root: RawNode = {
      id: "1:1",
      name: "Root",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
      children: [
        leaf("1:2", "Covered", "RECTANGLE", {
          absoluteBoundingBox: { x: 10, y: 10, width: 20, height: 20 }
        }),
        {
          ...leaf("1:3", "Cover", "RECTANGLE", {
            absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 }
          }),
          fills: [{ color: { r: 0, g: 0, b: 0, a: 1 } }]
        }
      ]
    };
    const names = (pruneTree(root).children ?? []).map((c) => c.name);
    expect(names).toEqual(["Cover"]);
  });

  it("keeps a node covered only by a transparent fill", () => {
    const root: RawNode = {
      id: "1:1",
      name: "Root",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
      children: [
        leaf("1:2", "Below", "RECTANGLE", {
          absoluteBoundingBox: { x: 10, y: 10, width: 20, height: 20 }
        }),
        {
          ...leaf("1:3", "Glass", "RECTANGLE", {
            absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 }
          }),
          fills: [{ color: { r: 0, g: 0, b: 0, a: 0 } }]
        }
      ]
    };
    const names = (pruneTree(root).children ?? []).map((c) => c.name);
    expect(names).toEqual(["Below", "Glass"]);
  });
});

describe("byte reduction", () => {
  it("shrinks a noisy 200-node tree by at least half", () => {
    const children: RawNode[] = [];
    for (let i = 0; i < 200; i++) {
      const id = `9:${i}`;
      if (i % 4 === 0) {
        children.push({ ...leaf(id, `Hidden${i}`, "RECTANGLE"), visible: false });
      } else if (i % 4 === 1) {
        children.push({ ...leaf(id, `Ghost${i}`, "RECTANGLE"), opacity: 0 });
      } else if (i % 4 === 2) {
        children.push({
          id,
          name: `Wrapper${i}`,
          type: "GROUP",
          visible: true,
          opacity: 1,
          absoluteBoundingBox: { x: 0, y: i, width: 100, height: 20 },
          children: [leaf(`${id}:1`, `Leaf${i}`, "TEXT")]
        });
      } else {
        children.push(leaf(id, `Leaf${i}`, "TEXT"));
      }
    }
    const raw: RawNode = {
      id: "9:0",
      name: "Noisy",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 4000 },
      children
    };
    const before = JSON.stringify(raw).length;
    const after = JSON.stringify(pruneTree(raw)).length;
    expect(1 - after / before).toBeGreaterThanOrEqual(0.5);
  });
});
