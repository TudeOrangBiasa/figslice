import { beforeAll, describe, expect, it } from "vitest";
import {
  applyEditResultSchema,
  extractSelectionResultSchema,
  readNodeResultSchema,
  rpcResponseSchema
} from "@figslice/protocol";

type Posted = { reqId: string; ok: boolean; result?: unknown; error?: { code: string; message: string } };
type UiRequest = {
  reqId: string;
  method:
    | "ping"
    | "getSelectionMeta"
    | "preflightAudit"
    | "preflightFix"
    | "extractSelection"
    | "exportNodeAsset"
    | "applyEdit"
    | "readNode";
  params: Record<string, unknown>;
};

const posted: Posted[] = [];
let selection: unknown[] = [];
let commitCount = 0;
const byId = new Map<string, unknown>();
const createdNodes: MockSceneNode[] = [];
const removedIds: string[] = [];
const fontLoads: string[] = [];

type MockSceneNode = {
  id: string;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  opacity: number;
  fills: unknown[];
  cornerRadius: number;
  characters: string;
  fontSize: number;
  fontName: { family: string; style: string };
  lineHeight: unknown;
  letterSpacing: unknown;
  textAlignHorizontal: string;
  textAutoResize: string;
  strokes: unknown[];
  strokeWeight: number;
  strokeAlign: string;
  effects: Array<Record<string, unknown>>;
  layoutMode: string;
  itemSpacing: number;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  primaryAxisAlignItems: string;
  counterAxisAlignItems: string;
  primaryAxisSizingMode: string;
  counterAxisSizingMode: string;
  layoutWrap: string;
  clipsContent: boolean;
  absoluteBoundingBox: { x: number; y: number; width: number; height: number };
  getCSSAsync(): Promise<Record<string, string>>;
  resize(width: number, height: number): void;
  remove(): void;
  appendChild(): void;
};

let createdSeq = 0;
function sceneNode(type: string): MockSceneNode {
  const node: MockSceneNode = {
    id: `90:${createdSeq++}`,
    name: type,
    type,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    visible: true,
    opacity: 1,
    fills: [],
    cornerRadius: 0,
    characters: "",
    fontSize: 12,
    fontName: { family: "Inter", style: "Regular" },
    lineHeight: { unit: "AUTO" },
    letterSpacing: { unit: "PIXELS", value: 0 },
    textAlignHorizontal: "LEFT",
    textAutoResize: "NONE",
    strokes: [],
    strokeWeight: 1,
    strokeAlign: "INSIDE",
    effects: [],
    layoutMode: "NONE",
    itemSpacing: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    primaryAxisAlignItems: "MIN",
    counterAxisAlignItems: "MIN",
    primaryAxisSizingMode: "AUTO",
    counterAxisSizingMode: "AUTO",
    layoutWrap: "NO_WRAP",
    clipsContent: false,
    absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
    getCSSAsync: async (): Promise<Record<string, string>> => ({}),
    resize(width: number, height: number): void {
      node.width = width;
      node.height = height;
    },
    remove(): void {
      removedIds.push(node.id);
    },
    appendChild(): void {
      /* parent owns the child in Figma */
    }
  };
  createdNodes.push(node);
  byId.set(node.id, node);
  return node;
}

/** Minimal runtime stand-in for the Figma PluginAPI surface code.ts touches. */
const figmaMock = {
  root: { name: "Site" },
  currentPage: {
    get selection(): unknown[] {
      return selection;
    },
    name: "Pricing",
    appendChild: (): void => {
      /* page accepts children */
    }
  },
  // documentAccess "dynamic-page" makes the sync lookup throw in Figma.
  getNodeById: (): never => {
    throw new Error("Cannot call figma.getNodeById with documentAccess: dynamic-page");
  },
  getNodeByIdAsync: async (id: string): Promise<unknown> => byId.get(id) ?? null,
  commitUndo: (): void => {
    commitCount += 1;
  },
  createFrame: (): MockSceneNode => sceneNode("FRAME"),
  createRectangle: (): MockSceneNode => sceneNode("RECTANGLE"),
  createEllipse: (): MockSceneNode => sceneNode("ELLIPSE"),
  createText: (): MockSceneNode => sceneNode("TEXT"),
  loadFontAsync: async (font: { family: string; style: string }): Promise<void> => {
    fontLoads.push(`${font.family} ${font.style}`);
  },
  ui: {
    onmessage: undefined as ((msg: UiRequest) => Promise<void>) | undefined,
    postMessage: (msg: Posted): void => {
      posted.push(msg);
    }
  },
  showUI: (..._args: unknown[]): void => {
    /* noop */
  }
};

Object.assign(globalThis, { figma: figmaMock, __html__: "<html></html>" });

async function rpc(method: UiRequest["method"], params: Record<string, unknown> = {}): Promise<Posted> {
  posted.length = 0;
  const handler = figmaMock.ui.onmessage;
  if (handler === undefined) throw new Error("plugin did not register onmessage");
  await handler({ reqId: "123e4567-e89b-12d3-a456-426614174000", method, params });
  const reply = posted[posted.length - 1];
  if (reply === undefined) throw new Error("plugin posted no reply");
  return reply;
}

function frame(id: string, name: string, children: unknown[] = []): unknown {
  return {
    id,
    name,
    type: "FRAME",
    width: 320,
    height: 220,
    getCSSAsync: async () => ({ background: "#FFFFFF" }),
    exportAsync: async () => new Uint8Array([137, 80, 78, 71]),
    children
  };
}

function vector(id: string, sizeBytes: number): unknown {
  const bytes = new Uint8Array(sizeBytes);
  bytes[0] = 1;
  return {
    id,
    name: `Icon${id}`,
    type: "VECTOR",
    getCSSAsync: async () => ({}),
    exportAsync: async () => bytes
  };
}

describe("code.ts rpc", () => {
  beforeAll(async () => {
    // Dynamic import on purpose: code.ts calls figma.showUI at module scope,
    // so the figma global above must exist before the module first evaluates.
    // A static import would hoist above the Object.assign and crash.
    await import("../src/code.js");
  });

  it("rejects empty and multi selections", async () => {
    selection = [];
    const empty = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe("EMPTY_SELECTION");
    selection = [frame("1:1", "A"), frame("1:2", "B")];
    const multi = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(multi.ok).toBe(false);
    if (!multi.ok) expect(multi.error.code).toBe("MULTI_SELECTION_UNSUPPORTED");
  });

  it("rejects non-exportable roots as invalid params", async () => {
    selection = [{ id: "9:9", name: "Plain", type: "RECTANGLE", width: 10, height: 10 }];
    const framed = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(framed.ok).toBe(false);
    if (!framed.ok) expect(framed.error.code).toBe("INVALID_PARAMS");
  });

  it("enforces maxNodes with NODE_TOO_LARGE", async () => {
    selection = [
      frame("1:1", "Big", [frame("1:2", "Kid", [frame("1:3", "Grandkid"), frame("1:4", "Grandkid2")])])
    ];
    const framed = rpcResponseSchema.parse(await rpc("extractSelection", { maxNodes: 2 }));
    expect(framed.ok).toBe(false);
    if (!framed.ok) expect(framed.error.code).toBe("NODE_TOO_LARGE");
  });

  it("defers an asset that would not fit one frame", async () => {
    selection = [frame("10:1", "PricingCard", [vector("10:5", 7 * 1024 * 1024)])];
    const framed = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(framed.ok).toBe(true);
    if (!framed.ok) throw new Error("expected ok");
    const parsed = extractSelectionResultSchema.safeParse(framed.result);
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error("result failed protocol validation");
    expect(parsed.data.pendingAssetIds).toEqual(["10:5"]);
    expect(parsed.data.assets).toEqual([]);
  });

  it("returns inline assets for light payloads", async () => {
    selection = [frame("10:1", "PricingCard", [vector("10:5", 16)])];
    const framed = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(framed.ok).toBe(true);
    if (!framed.ok) throw new Error("expected ok");
    const parsed = extractSelectionResultSchema.safeParse(framed.result);
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error("result failed protocol validation");
    expect(parsed.data.pendingAssetIds).toBeUndefined();
    expect(parsed.data.assets[0]?.base64.length).toBeGreaterThan(0);
  });

  it("resolves preflight targets through the async lookup", async () => {
    const target = {
      layoutMode: "NONE",
      itemSpacing: 0,
      paddingTop: 0,
      paddingRight: 0,
      paddingBottom: 0,
      paddingLeft: 0,
      primaryAxisAlignItems: "MIN",
      counterAxisAlignItems: "MIN",
      primaryAxisSizingMode: "AUTO",
      counterAxisSizingMode: "AUTO",
      layoutWrap: "WRAP"
    };
    byId.set("20:1", target);
    const rect = (id: string, x: number): unknown => ({
      id,
      name: id,
      type: "RECTANGLE",
      absoluteBoundingBox: { x, y: 90, width: 60, height: 40 }
    });
    const row = frame("20:1", "Row", [rect("20:2", 20), rect("20:3", 92)]) as {
      absoluteBoundingBox?: { x: number; y: number; width: number; height: number };
    };
    row.absoluteBoundingBox = { x: 0, y: 0, width: 320, height: 220 };
    selection = [row];
    const framed = rpcResponseSchema.parse(await rpc("preflightFix", {}));
    expect(framed.ok).toBe(true);
    if (!framed.ok) throw new Error("expected ok");
    expect(framed.result).toEqual({ fixedCount: 1, skippedIds: [] });
    expect(target.layoutMode).toBe("HORIZONTAL");
    expect(target.itemSpacing).toBe(12);
  });

  it("updates text, strokes, effects, and auto-layout", async () => {
    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", {
        ops: [{ op: "create", kind: "TEXT", name: "Label", x: 0, y: 0, width: 100, height: 24 }]
      })
    );
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("expected ok");
    const id = applyEditResultSchema.parse(created.result).createdIds[0];
    if (id === undefined) throw new Error("no created id");

    const edited = rpcResponseSchema.parse(
      await rpc("applyEdit", {
        ops: [
          {
            op: "update",
            nodeId: id,
            characters: "Hello",
            fontName: { family: "Inter", style: "Bold" },
            fontSize: 20,
            lineHeight: { unit: "PIXELS", value: 24 },
            letterSpacing: { unit: "PIXELS", value: 1 },
            textAlignHorizontal: "CENTER",
            strokes: [{ type: "SOLID", color: { r: 0, g: 0, b: 0 } }],
            strokeWeight: 2,
            strokeAlign: "INSIDE",
            effects: [
              { type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 0.5 }, offset: { x: 0, y: 2 }, radius: 4 }
            ],
            layoutMode: "HORIZONTAL",
            itemSpacing: 8,
            paddingTop: 16,
            clipsContent: true
          }
        ]
      })
    );
    expect(edited.ok).toBe(true);
    const node = byId.get(id) as MockSceneNode;
    expect(node).toMatchObject({
      characters: "Hello",
      fontName: { family: "Inter", style: "Bold" },
      fontSize: 20,
      strokeWeight: 2,
      strokeAlign: "INSIDE",
      layoutMode: "HORIZONTAL",
      itemSpacing: 8,
      paddingTop: 16,
      clipsContent: true
    });
    expect(node.effects[0]).toMatchObject({ type: "DROP_SHADOW", radius: 4, spread: 0, blendMode: "NORMAL" });
    expect(fontLoads).toContain("Inter Bold");
  });

  it("reads a subtree by id", async () => {
    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", {
        ops: [{ op: "create", kind: "FRAME", name: "ReadRoot", x: 0, y: 0, width: 50, height: 50 }]
      })
    );
    if (!created.ok) throw new Error("expected ok");
    const id = applyEditResultSchema.parse(created.result).createdIds[0];
    if (id === undefined) throw new Error("no created id");

    const read = rpcResponseSchema.parse(await rpc("readNode", { nodeId: id }));
    expect(read.ok).toBe(true);
    if (!read.ok) throw new Error("expected ok");
    const parsed = readNodeResultSchema.parse(read.result);
    expect(parsed.tree).toMatchObject({ id, name: "ReadRoot", type: "FRAME" });

    const missing = rpcResponseSchema.parse(await rpc("readNode", { nodeId: "nope" }));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("INVALID_PARAMS");
  });

  it("rejects a tree too large for one frame instead of killing the socket", async () => {
    const huge = frame("30:1", "Huge") as { characters?: string };
    huge.characters = "a".repeat(7 * 1024 * 1024);
    selection = [huge];
    const framed = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(framed.ok).toBe(false);
    if (!framed.ok) expect(framed.error.code).toBe("NODE_TOO_LARGE");
  });

  it("applies authoring edits in one undo step per call", async () => {
    const before = commitCount;
    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", {
        ops: [
          {
            op: "create",
            kind: "RECTANGLE",
            name: "Box",
            x: 10,
            y: 20,
            width: 30,
            height: 40,
            cornerRadius: 4,
            fills: [{ type: "SOLID", color: { r: 1, g: 0, b: 0 } }]
          }
        ]
      })
    );
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("expected ok");
    const createdResult = applyEditResultSchema.parse(created.result);
    const id = createdResult.createdIds[0];
    if (id === undefined) throw new Error("no created id");
    const node = byId.get(id) as MockSceneNode;
    expect(node).toMatchObject({ name: "Box", x: 10, y: 20, width: 30, height: 40, cornerRadius: 4 });
    expect(node.fills).toEqual([{ type: "SOLID", color: { r: 1, g: 0, b: 0 }, opacity: 1 }]);

    const edited = rpcResponseSchema.parse(
      await rpc("applyEdit", {
        ops: [
          { op: "update", nodeId: id, name: "Renamed", x: 5 },
          { op: "move", nodeIds: [id], dx: 2, dy: 3 },
          { op: "resize", nodeId: id, width: 50, height: 60 },
          { op: "delete", nodeIds: [id] }
        ]
      })
    );
    expect(edited.ok).toBe(true);
    expect(node).toMatchObject({ name: "Renamed", x: 7, y: 23, width: 50, height: 60 });
    expect(removedIds).toContain(id);
    expect(commitCount).toBe(before + 2);
  });

  it("validates exportNodeAsset format and node", async () => {
    byId.set("10:5", vector("10:5", 16));
    const bad = rpcResponseSchema.parse(await rpc("exportNodeAsset", { nodeId: "10:5", format: "GIF" }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("INVALID_PARAMS");
    const good = rpcResponseSchema.parse(await rpc("exportNodeAsset", { nodeId: "10:5", format: "SVG" }));
    expect(good.ok).toBe(true);
  });
});
