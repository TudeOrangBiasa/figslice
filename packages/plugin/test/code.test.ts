import { createHash } from "node:crypto";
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
    | "readNode"
    | "listPages"
    | "createPage"
    | "setCurrentPage"
    | "createImage"
    | "setImageFill"
    | "manageStyles"
    | "manageVariables"
    | "manageComponents"
    | "manageAnnotations"
    | "searchNodes"
    | "getImageFill"
    | "managePrototype"
    | "manageMotion"
    | "manageLibrary"
    | "figwrightCall";
  params: Record<string, unknown>;
};

const posted: Posted[] = [];
let selection: unknown[] = [];
let commitCount = 0;
const byId = new Map<string, unknown>();
const createdNodes: MockSceneNode[] = [];
let connectorSeq = 0;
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
  transform3d: { type: string; [key: string]: unknown };
  transformOrigin: { x: { unit: string; value: number }; y: { unit: string; value: number } };
  fillStyleId: string;
  effectStyleId: string;
  textStyleId: string;
  bound: Record<string, string | null>;
  children: MockSceneNode[];
  description: string;
  properties: Record<string, unknown>;
  swappedTo: string;
  annotations: Array<Record<string, unknown>>;
  reactions: Array<Record<string, unknown>>;
  animationStyles: Array<{ id: string; styleId: string }>;
  absoluteBoundingBox: { x: number; y: number; width: number; height: number };
  getCSSAsync(): Promise<Record<string, string>>;
  setFillStyleIdAsync(id: string): Promise<void>;
  setTextStyleIdAsync(id: string): Promise<void>;
  setEffectStyleIdAsync(id: string): Promise<void>;
  setBoundVariable(field: string, variable: { id: string } | null): void;
  createInstance(): MockSceneNode;
  swapComponent(component: MockSceneNode): void;
  detachInstance(): MockSceneNode;
  addComponentProperty(name: string, type: string, defaultValue: unknown): string;
  setProperties(properties: Record<string, unknown>): void;
  setReactionsAsync(reactions: Array<Record<string, unknown>>): Promise<void>;
  applyAnimationStyle(styleId: string): string;
  removeAnimationStyle(id: string): void;
  resize(width: number, height: number): void;
  remove(): void;
  appendChild(): void;
};

type MockStyle = {
  id: string;
  name: string;
  type: "PAINT" | "TEXT" | "EFFECT";
  paints?: unknown[];
  effects?: Array<Record<string, unknown>>;
  fontName?: { family: string; style: string };
  fontSize?: number;
  lineHeight?: unknown;
  letterSpacing?: unknown;
  remove(): void;
};

type MockVariable = {
  id: string;
  name: string;
  resolvedType: string;
  variableCollectionId: string;
  valuesByMode: Record<string, unknown>;
  setValueForMode(modeId: string, value: unknown): void;
};

type MockCollection = {
  id: string;
  name: string;
  modes: Array<{ modeId: string; name: string }>;
  defaultModeId: string;
};

const images = new Map<string, Uint8Array>();
const mockAnnotationCategories: Array<{ id: string; label: string; color: string }> = [];
let annotationSeq = 0;
const mockStyles: MockStyle[] = [];
const mockVariables: MockVariable[] = [];
const mockCollections: MockCollection[] = [];
let styleSeq = 0;
let variableSeq = 0;
let propertySeq = 0;

function makeStyle(type: MockStyle["type"]): MockStyle {
  const style: MockStyle = {
    id: `S:${styleSeq++}`,
    name: "",
    type,
    remove(): void {
      const index = mockStyles.indexOf(style);
      if (index >= 0) mockStyles.splice(index, 1);
    }
  };
  mockStyles.push(style);
  return style;
}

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
    transform3d: { type: "NONE" },
    transformOrigin: { x: { unit: "PERCENT", value: 50 }, y: { unit: "PERCENT", value: 50 } },
    fillStyleId: "",
    effectStyleId: "",
    textStyleId: "",
    bound: {},
    children: [],
    description: "",
    properties: {},
    swappedTo: "",
    annotations: [],
    reactions: [],
    animationStyles: [],
    absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
    getCSSAsync: async (): Promise<Record<string, string>> => ({}),
    setFillStyleIdAsync(id: string): Promise<void> {
      node.fillStyleId = id;
      return Promise.resolve();
    },
    setTextStyleIdAsync(id: string): Promise<void> {
      node.textStyleId = id;
      return Promise.resolve();
    },
    setEffectStyleIdAsync(id: string): Promise<void> {
      node.effectStyleId = id;
      return Promise.resolve();
    },
    setBoundVariable(field: string, variable: { id: string } | null): void {
      node.bound[field] = variable === null ? null : variable.id;
    },
    createInstance(): MockSceneNode {
      return sceneNode("INSTANCE");
    },
    swapComponent(component: MockSceneNode): void {
      node.swappedTo = component.id;
    },
    detachInstance(): MockSceneNode {
      return sceneNode("FRAME");
    },
    addComponentProperty(name: string, type: string, defaultValue: unknown): string {
      const propertyId = `${name}#${propertySeq++}`;
      node.properties[propertyId] = { type, defaultValue };
      return propertyId;
    },
    setProperties(properties: Record<string, unknown>): void {
      Object.assign(node.properties, properties);
    },
    setReactionsAsync(reactions: Array<Record<string, unknown>>): Promise<void> {
      node.reactions = reactions;
      return Promise.resolve();
    },
    applyAnimationStyle(styleId: string): string {
      const applied = `${styleId}:applied`;
      node.animationStyles.push({ id: applied, styleId });
      return applied;
    },
    removeAnimationStyle(id: string): void {
      node.animationStyles = node.animationStyles.filter((entry) => entry.id !== id);
    },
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
type MockPage = {
  id: string;
  name: string;
  type: string;
  appendChild(): void;
  get selection(): unknown[];
  findAllWithCriteria(criteria: { types?: string[] }): MockSceneNode[];
  flowStartingPoints: Array<{ nodeId: string; name: string }>;
};

const pages: MockPage[] = [];
function mockFindAll(criteria: { types?: string[] }): MockSceneNode[] {
  return createdNodes.filter((node) => criteria.types === undefined || criteria.types.includes(node.type));
}

let currentPage: MockPage = {
  id: "page:0",
  name: "Pricing",
  type: "PAGE",
  get selection(): unknown[] {
    return selection;
  },
  appendChild: (): void => {
    /* page accepts children */
  },
  findAllWithCriteria: mockFindAll,
  flowStartingPoints: []
};
pages.push(currentPage);
byId.set(currentPage.id, currentPage);

const figmaMock = {
  editorType: "figjam",
  root: {
    name: "Site",
    get children(): MockPage[] {
      return pages;
    },
    findAllWithCriteria: ({ types }: { types: string[] }): MockSceneNode[] =>
      createdNodes.filter((node) => types.includes(node.type))
  },
  get currentPage(): MockPage {
    return currentPage;
  },
  set currentPage(page: MockPage) {
    currentPage = page;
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
  loadAllPagesAsync: async (): Promise<void> => {
    /* every page is already loaded in the mock */
  },
  createComponent: (): MockSceneNode => sceneNode("COMPONENT"),
  createComponentFromNode: (node: MockSceneNode): MockSceneNode => {
    node.type = "COMPONENT";
    return node;
  },
  createConnector: (): Record<string, unknown> => {
    const connector: Record<string, unknown> = {
      id: `conn:${connectorSeq++}`,
      type: "CONNECTOR",
      name: "Connector",
      connectorStart: null,
      connectorEnd: null,
      connectorLineType: "ELBOWED",
      strokeWeight: 1,
      strokes: [],
      remove: (): void => {
        byId.delete(connector["id"] as string);
      }
    };
    byId.set(connector["id"] as string, connector);
    return connector;
  },
  importComponentByKeyAsync: async (key: string): Promise<Record<string, unknown>> => ({
    id: `C:${key}`,
    name: `Component ${key}`,
    key
  }),
  importStyleByKeyAsync: async (key: string): Promise<Record<string, unknown>> => ({
    id: `S:${key}`,
    name: `Style ${key}`,
    key
  }),
  teamLibrary: {
    getAvailableLibraryVariableCollectionsAsync: async (): Promise<Array<Record<string, unknown>>> => [
      { key: "LC:1", name: "Palette", libraryName: "Team" }
    ],
    getVariablesInLibraryCollectionAsync: async (): Promise<Array<Record<string, unknown>>> => [
      { key: "V:1", name: "brand", resolvedType: "COLOR" }
    ]
  },
  combineAsVariants: (nodes: MockSceneNode[]): MockSceneNode => {
    const set = sceneNode("COMPONENT_SET");
    set.children = nodes;
    return set;
  },
  createImage: (bytes: Uint8Array): { hash: string; getBytesAsync(): Promise<Uint8Array> } => {
    const hash = `img:${bytes.length}`;
    images.set(hash, bytes);
    return { hash, getBytesAsync: async (): Promise<Uint8Array> => bytes };
  },
  getImageByHash: (hash: string): { getBytesAsync(): Promise<Uint8Array> } | null => {
    const bytes = images.get(hash);
    return bytes === undefined ? null : { getBytesAsync: async (): Promise<Uint8Array> => bytes };
  },
  motion: {
    playheadPosition: 1.5,
    figmaAnimationStyles: (): Array<{ styleId: string; name: string; props: Record<string, unknown> }> => [
      { styleId: "AS:1", name: "Fade", props: {} }
    ]
  },
  annotations: {
    getAnnotationCategoriesAsync: async (): Promise<Array<{ id: string; label: string; color: string }>> =>
      mockAnnotationCategories,
    addAnnotationCategoryAsync: async (input: {
      label: string;
      color: string;
    }): Promise<{ id: string; label: string; color: string }> => {
      const category = { id: `AC:${annotationSeq++}`, label: input.label, color: input.color };
      mockAnnotationCategories.push(category);
      return category;
    }
  },
  createPaintStyle: (): MockStyle => makeStyle("PAINT"),
  createTextStyle: (): MockStyle => makeStyle("TEXT"),
  createEffectStyle: (): MockStyle => makeStyle("EFFECT"),
  getLocalPaintStylesAsync: async (): Promise<MockStyle[]> => mockStyles.filter((s) => s.type === "PAINT"),
  getLocalTextStylesAsync: async (): Promise<MockStyle[]> => mockStyles.filter((s) => s.type === "TEXT"),
  getLocalEffectStylesAsync: async (): Promise<MockStyle[]> => mockStyles.filter((s) => s.type === "EFFECT"),
  getStyleByIdAsync: async (id: string): Promise<MockStyle | null> => mockStyles.find((s) => s.id === id) ?? null,
  variables: {
    importVariableByKeyAsync: async (key: string): Promise<Record<string, unknown>> => ({
      id: `V:${key}`,
      name: `Variable ${key}`,
      key
    }),
    getLocalVariableCollectionsAsync: async (): Promise<MockCollection[]> => mockCollections,
    getLocalVariablesAsync: async (): Promise<MockVariable[]> => mockVariables,
    getVariableByIdAsync: async (id: string): Promise<MockVariable | null> =>
      mockVariables.find((v) => v.id === id) ?? null,
    getVariableCollectionByIdAsync: async (id: string): Promise<MockCollection | null> =>
      mockCollections.find((c) => c.id === id) ?? null,
    createVariableCollection: (name: string): MockCollection => {
      const modeId = `M:${variableSeq++}`;
      const collection: MockCollection = {
        id: `C:${variableSeq++}`,
        name,
        modes: [{ modeId, name: "Mode 1" }],
        defaultModeId: modeId
      };
      mockCollections.push(collection);
      return collection;
    },
    createVariable: (name: string, collection: MockCollection, resolvedType: string): MockVariable => {
      const variable: MockVariable = {
        id: `V:${variableSeq++}`,
        name,
        resolvedType,
        variableCollectionId: collection.id,
        valuesByMode: {},
        setValueForMode(modeId: string, value: unknown): void {
          variable.valuesByMode[modeId] = value;
        }
      };
      mockVariables.push(variable);
      return variable;
    },
    setBoundVariableForPaint: (
      paint: Record<string, unknown>,
      field: string,
      variable: MockVariable | null
    ): Record<string, unknown> => ({
      ...paint,
      boundVariables: variable === null ? {} : { [field]: { type: "VARIABLE_ALIAS", id: variable.id } }
    })
  },
  createPage: (): MockPage => {
    const page: MockPage = {
      id: `page:${pages.length}`,
      name: "Page",
      type: "PAGE",
      get selection(): unknown[] {
        return [];
      },
      appendChild: (): void => {
        /* page accepts children */
      },
      findAllWithCriteria: mockFindAll,
      flowStartingPoints: []
    };
    pages.push(page);
    byId.set(page.id, page);
    return page;
  },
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

  it("lists, creates, and switches pages", async () => {
    const listed = rpcResponseSchema.parse(await rpc("listPages", {}));
    expect(listed.ok).toBe(true);
    if (!listed.ok) throw new Error("expected ok");
    const before = listed.result as { pages: Array<{ id: string; current: boolean }>; currentPageId: string };
    expect(before.currentPageId).toBe("page:0");
    expect(before.pages.find((p) => p.id === "page:0")?.current).toBe(true);

    const created = rpcResponseSchema.parse(await rpc("createPage", { name: "Author" }));
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("expected ok");
    const page = created.result as { pageId: string; name: string };
    expect(page.name).toBe("Author");
    expect(currentPage.id).toBe(page.pageId);

    const switched = rpcResponseSchema.parse(await rpc("setCurrentPage", { pageId: "page:0" }));
    expect(switched.ok).toBe(true);
    expect(currentPage.id).toBe("page:0");

    const missing = rpcResponseSchema.parse(await rpc("setCurrentPage", { pageId: "page:99" }));
    expect(missing.ok).toBe(false);
  });

  it("creates an image layer and replaces a fill from base64", async () => {
    const bytes = Buffer.from("img");
    const created = rpcResponseSchema.parse(
      await rpc("createImage", {
        base64: bytes.toString("base64"),
        x: 5,
        y: 6,
        width: 40,
        height: 30,
        name: "Photo",
        cornerRadius: 4
      })
    );
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("expected ok");
    const image = created.result as { nodeId: string; imageHash: string };
    expect(image.imageHash).toBe("img:3");
    const node = byId.get(image.nodeId) as MockSceneNode;
    expect(node).toMatchObject({ name: "Photo", x: 5, y: 6, width: 40, height: 30, cornerRadius: 4 });
    expect(node.fills).toEqual([{ type: "IMAGE", imageHash: "img:3", scaleMode: "FILL" }]);

    const replaced = rpcResponseSchema.parse(
      await rpc("setImageFill", { nodeId: image.nodeId, base64: Buffer.from("img2").toString("base64"), scaleMode: "FIT" })
    );
    expect(replaced.ok).toBe(true);
    expect(node.fills).toEqual([{ type: "IMAGE", imageHash: "img:4", scaleMode: "FIT" }]);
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

  it("creates, lists, applies, and deletes styles", async () => {
    const paint = rpcResponseSchema.parse(
      await rpc("manageStyles", {
        action: "create",
        type: "PAINT",
        name: "Brand/Ink",
        paint: { paints: [{ type: "SOLID", color: { r: 0, g: 0, b: 1 } }] }
      })
    );
    expect(paint.ok).toBe(true);
    if (!paint.ok) throw new Error("expected ok");
    const paintStyleId = (paint.result as { styleId: string }).styleId;
    const paintStyle = mockStyles.find((style) => style.id === paintStyleId);
    expect(paintStyle?.paints).toHaveLength(1);

    const text = rpcResponseSchema.parse(
      await rpc("manageStyles", {
        action: "create",
        type: "TEXT",
        name: "Type/Body",
        text: { fontName: { family: "Inter", style: "Bold" }, fontSize: 16, lineHeight: { unit: "PIXELS", value: 24 } }
      })
    );
    expect(text.ok).toBe(true);
    if (text.ok) expect(mockStyles.some((style) => style.type === "TEXT" && style.fontSize === 16)).toBe(true);
    expect(fontLoads).toContain("Inter Bold");

    const effect = rpcResponseSchema.parse(
      await rpc("manageStyles", {
        action: "create",
        type: "EFFECT",
        name: "Elevation/1",
        effect: { effects: [{ type: "LAYER_BLUR", radius: 4 }] }
      })
    );
    expect(effect.ok).toBe(true);

    const listed = rpcResponseSchema.parse(await rpc("manageStyles", { action: "list" }));
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      const styles = (listed.result as { styles: Array<{ id: string; type: string }> }).styles;
      expect(styles).toHaveLength(3);
      expect(styles.find((style) => style.id === paintStyleId)?.type).toBe("PAINT");
    }

    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", { ops: [{ op: "create", kind: "RECTANGLE", x: 0, y: 0, width: 10, height: 10 }] })
    );
    if (!created.ok) throw new Error("expected ok");
    const nodeId = applyEditResultSchema.parse(created.result).createdIds[0];
    if (nodeId === undefined) throw new Error("no created id");
    const node = byId.get(nodeId) as MockSceneNode;

    const applied = rpcResponseSchema.parse(
      await rpc("manageStyles", { action: "apply", nodeId, type: "PAINT", styleId: paintStyleId })
    );
    expect(applied.ok).toBe(true);
    expect(node.fillStyleId).toBe(paintStyleId);

    const cleared = rpcResponseSchema.parse(
      await rpc("manageStyles", { action: "apply", nodeId, type: "PAINT", styleId: null })
    );
    expect(cleared.ok).toBe(true);
    expect(node.fillStyleId).toBe("");

    const deleted = rpcResponseSchema.parse(await rpc("manageStyles", { action: "delete", styleId: paintStyleId }));
    expect(deleted.ok).toBe(true);
    expect(mockStyles.some((style) => style.id === paintStyleId)).toBe(false);
  });

  it("creates variables, sets values, and binds node fields and paint colors", async () => {
    const collection = rpcResponseSchema.parse(
      await rpc("manageVariables", { action: "createCollection", name: "Theme" })
    );
    expect(collection.ok).toBe(true);
    if (!collection.ok) throw new Error("expected ok");
    const { collectionId, defaultModeId } = collection.result as { collectionId: string; defaultModeId: string };

    const spacing = rpcResponseSchema.parse(
      await rpc("manageVariables", {
        action: "createVariable",
        name: "spacing",
        collectionId,
        resolvedType: "FLOAT",
        value: 8
      })
    );
    if (!spacing.ok) throw new Error("expected ok");
    const spacingId = (spacing.result as { variableId: string }).variableId;
    const spacingVar = mockVariables.find((variable) => variable.id === spacingId);
    expect(spacingVar?.valuesByMode[defaultModeId]).toBe(8);

    const updated = rpcResponseSchema.parse(
      await rpc("manageVariables", { action: "setValue", variableId: spacingId, modeId: defaultModeId, value: 12 })
    );
    expect(updated.ok).toBe(true);
    expect(spacingVar?.valuesByMode[defaultModeId]).toBe(12);

    const ink = rpcResponseSchema.parse(
      await rpc("manageVariables", {
        action: "createVariable",
        name: "ink",
        collectionId,
        resolvedType: "COLOR",
        value: { r: 0, g: 0, b: 0 }
      })
    );
    if (!ink.ok) throw new Error("expected ok");
    const inkId = (ink.result as { variableId: string }).variableId;

    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", {
        ops: [
          {
            op: "create",
            kind: "RECTANGLE",
            x: 0,
            y: 0,
            width: 10,
            height: 10,
            fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1 } }]
          }
        ]
      })
    );
    if (!created.ok) throw new Error("expected ok");
    const nodeId = applyEditResultSchema.parse(created.result).createdIds[0];
    if (nodeId === undefined) throw new Error("no created id");
    const node = byId.get(nodeId) as MockSceneNode;

    const boundField = rpcResponseSchema.parse(
      await rpc("manageVariables", { action: "bindNode", nodeId, field: "itemSpacing", variableId: spacingId })
    );
    expect(boundField.ok).toBe(true);
    expect(node.bound["itemSpacing"]).toBe(spacingId);

    const boundPaint = rpcResponseSchema.parse(
      await rpc("manageVariables", { action: "bindPaint", nodeId, target: "fills", index: 0, variableId: inkId })
    );
    expect(boundPaint.ok).toBe(true);
    const paint = node.fills[0] as Record<string, unknown> | undefined;
    const bound = paint?.["boundVariables"] as Record<string, { id: string }> | undefined;
    expect(bound?.["color"]?.id).toBe(inkId);

    const listed = rpcResponseSchema.parse(await rpc("manageVariables", { action: "list" }));
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      const result = listed.result as { collections: Array<{ id: string }>; variables: Array<{ id: string }> };
      expect(result.collections.some((c) => c.id === collectionId)).toBe(true);
      expect(result.variables).toHaveLength(2);
    }
  });

  it("creates components and instances, swaps, detaches, and lists", async () => {
    const cardA = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "create", name: "CardA", x: 0, y: 0, width: 100, height: 50 })
    );
    const cardB = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "create", name: "CardB", x: 120, y: 0, width: 100, height: 50 })
    );
    if (!cardA.ok || !cardB.ok) throw new Error("expected ok");
    const aId = (cardA.result as { componentId: string }).componentId;
    const bId = (cardB.result as { componentId: string }).componentId;

    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", { ops: [{ op: "create", kind: "FRAME", x: 0, y: 0, width: 20, height: 20 }] })
    );
    if (!created.ok) throw new Error("expected ok");
    const frameId = applyEditResultSchema.parse(created.result).createdIds[0];
    if (frameId === undefined) throw new Error("no created id");
    const converted = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "createFromNode", nodeId: frameId })
    );
    expect(converted.ok).toBe(true);
    if (converted.ok) expect((byId.get(frameId) as MockSceneNode).type).toBe("COMPONENT");

    const instance = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "createInstance", componentId: aId, x: 10, y: 20, name: "CardA instance" })
    );
    expect(instance.ok).toBe(true);
    if (!instance.ok) throw new Error("expected ok");
    const instanceId = (instance.result as { instanceId: string }).instanceId;
    const node = byId.get(instanceId) as MockSceneNode;
    expect(node).toMatchObject({ type: "INSTANCE", x: 10, y: 20, name: "CardA instance" });

    const listed = rpcResponseSchema.parse(await rpc("manageComponents", { action: "list" }));
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      const result = listed.result as { components: Array<{ id: string; pageId: string }>; sets: unknown[] };
      expect(result.components.map((c) => c.id)).toEqual(expect.arrayContaining([aId, bId, frameId]));
      expect(result.components.every((c) => c.pageId === "page:0")).toBe(true);
      expect(result.sets).toEqual([]);
    }

    const swapped = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "swap", instanceId, componentId: bId })
    );
    expect(swapped.ok).toBe(true);
    expect(node.swappedTo).toBe(bId);

    const detached = rpcResponseSchema.parse(await rpc("manageComponents", { action: "detach", instanceId }));
    expect(detached.ok).toBe(true);
    if (detached.ok) expect((detached.result as { nodeId: string }).nodeId).toMatch(/^90:/);
  });

  it("adds component properties and applies them to an instance", async () => {
    const component = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "create", name: "Button", x: 0, y: 0, width: 80, height: 32 })
    );
    if (!component.ok) throw new Error("expected ok");
    const componentId = (component.result as { componentId: string }).componentId;

    const property = rpcResponseSchema.parse(
      await rpc("manageComponents", {
        action: "addProperty",
        componentId,
        name: "Disabled",
        type: "BOOLEAN",
        defaultValue: false
      })
    );
    expect(property.ok).toBe(true);
    if (!property.ok) throw new Error("expected ok");
    const propertyId = (property.result as { propertyId: string }).propertyId;
    expect((byId.get(componentId) as MockSceneNode).properties[propertyId]).toEqual({
      type: "BOOLEAN",
      defaultValue: false
    });

    const instance = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "createInstance", componentId })
    );
    if (!instance.ok) throw new Error("expected ok");
    const instanceId = (instance.result as { instanceId: string }).instanceId;

    const applied = rpcResponseSchema.parse(
      await rpc("manageComponents", {
        action: "setProperties",
        nodeId: instanceId,
        properties: { [propertyId]: true }
      })
    );
    expect(applied.ok).toBe(true);
    expect((byId.get(instanceId) as MockSceneNode).properties[propertyId]).toBe(true);
  });

  it("combines components into a variant set", async () => {
    const one = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "create", name: "Size=Small", x: 0, y: 0, width: 40, height: 40 })
    );
    const two = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "create", name: "Size=Large", x: 60, y: 0, width: 60, height: 60 })
    );
    if (!one.ok || !two.ok) throw new Error("expected ok");
    const ids = [
      (one.result as { componentId: string }).componentId,
      (two.result as { componentId: string }).componentId
    ];

    const combined = rpcResponseSchema.parse(
      await rpc("manageComponents", {
        action: "combineVariants",
        componentIds: ids,
        parentId: "page:0",
        name: "Card"
      })
    );
    expect(combined.ok).toBe(true);
    if (!combined.ok) throw new Error("expected ok");
    const setId = (combined.result as { setId: string }).setId;
    const set = byId.get(setId) as MockSceneNode;
    expect(set).toMatchObject({ type: "COMPONENT_SET", name: "Card" });
    expect(set.children.map((child) => child.id)).toEqual(ids);
  });

  it("stores and reads annotations and their categories", async () => {
    const category = rpcResponseSchema.parse(
      await rpc("manageAnnotations", { action: "addCategory", label: "A11y", color: "teal" })
    );
    expect(category.ok).toBe(true);
    if (!category.ok) throw new Error("expected ok");
    const categoryId = (category.result as { categoryId: string }).categoryId;

    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", { ops: [{ op: "create", kind: "RECTANGLE", x: 0, y: 0, width: 10, height: 10 }] })
    );
    if (!created.ok) throw new Error("expected ok");
    const nodeId = applyEditResultSchema.parse(created.result).createdIds[0];
    if (nodeId === undefined) throw new Error("no created id");
    const node = byId.get(nodeId) as MockSceneNode;

    const set = rpcResponseSchema.parse(
      await rpc("manageAnnotations", {
        action: "set",
        nodeId,
        annotations: [{ label: "Focus", categoryId, properties: ["width"] }]
      })
    );
    expect(set.ok).toBe(true);
    expect(node.annotations[0]).toMatchObject({
      label: "Focus",
      categoryId,
      properties: [{ type: "width" }]
    });

    const got = rpcResponseSchema.parse(await rpc("manageAnnotations", { action: "get", nodeId }));
    expect(got.ok).toBe(true);
    if (got.ok) {
      const annotations = (got.result as { annotations: Array<{ label: string }> }).annotations;
      expect(annotations[0]?.label).toBe("Focus");
    }

    const cleared = rpcResponseSchema.parse(await rpc("manageAnnotations", { action: "clear", nodeId }));
    expect(cleared.ok).toBe(true);
    expect(node.annotations).toEqual([]);

    const listed = rpcResponseSchema.parse(await rpc("manageAnnotations", { action: "listCategories" }));
    if (listed.ok) {
      const categories = (listed.result as { categories: Array<{ id: string }> }).categories;
      expect(categories.some((c) => c.id === categoryId)).toBe(true);
    }
  });

  it("searches nodes by name and type", async () => {
    const created = rpcResponseSchema.parse(
      await rpc("manageComponents", { action: "create", name: "SearchCard", x: 0, y: 0, width: 10, height: 10 })
    );
    if (!created.ok) throw new Error("expected ok");
    const componentId = (created.result as { componentId: string }).componentId;

    const byName = rpcResponseSchema.parse(
      await rpc("searchNodes", { query: "searchcard", types: ["COMPONENT"] })
    );
    expect(byName.ok).toBe(true);
    if (byName.ok) {
      const nodes = (byName.result as { nodes: Array<{ id: string }> }).nodes;
      expect(nodes.map((n) => n.id)).toContain(componentId);
    }

    const byPage = rpcResponseSchema.parse(
      await rpc("searchNodes", { query: "SearchCard", pageId: "page:0", limit: 5 })
    );
    expect(byPage.ok).toBe(true);
    if (byPage.ok) {
      const nodes = (byPage.result as { nodes: Array<{ id: string }> }).nodes;
      expect(nodes.some((n) => n.id === componentId)).toBe(true);
    }
  });

  it("returns original image fill bytes with a detected mime and checksum", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const created = rpcResponseSchema.parse(
      await rpc("createImage", { base64: png.toString("base64"), x: 0, y: 0, width: 10, height: 10 })
    );
    if (!created.ok) throw new Error("expected ok");
    const nodeId = (created.result as { nodeId: string }).nodeId;

    const fill = rpcResponseSchema.parse(await rpc("getImageFill", { nodeId, target: "fills", index: 0 }));
    expect(fill.ok).toBe(true);
    if (!fill.ok) throw new Error("expected ok");
    const result = fill.result as { mime: string; base64: string; sha256: string };
    expect(result.mime).toBe("image/png");
    const bytes = Buffer.from(result.base64, "base64");
    expect(bytes).toEqual(png);
    expect(result.sha256).toBe(createHash("sha256").update(png).digest("hex"));
  });

  it("exports a node as PDF", async () => {
    const node = frame("50:1", "Doc");
    byId.set("50:1", node);
    selection = [node];
    const exported = rpcResponseSchema.parse(
      await rpc("exportNodeAsset", { nodeId: "50:1", format: "PDF" })
    );
    expect(exported.ok).toBe(true);
    if (exported.ok) expect((exported.result as { mime: string }).mime).toBe("application/pdf");
  });

  it("sets prototype reactions and flow starting points", async () => {
    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", { ops: [{ op: "create", kind: "FRAME", x: 0, y: 0, width: 100, height: 100 }] })
    );
    if (!created.ok) throw new Error("expected ok");
    const nodeId = applyEditResultSchema.parse(created.result).createdIds[0];
    if (nodeId === undefined) throw new Error("no created id");
    const node = byId.get(nodeId) as MockSceneNode;

    const set = rpcResponseSchema.parse(
      await rpc("managePrototype", {
        action: "setReactions",
        nodeId,
        reactions: [
          {
            trigger: { type: "ON_CLICK" },
            actions: [{ type: "NODE", destinationId: "2:2", navigation: "NAVIGATE" }]
          }
        ]
      })
    );
    expect(set.ok).toBe(true);
    expect(node.reactions).toHaveLength(1);
    expect((node.reactions[0]?.["trigger"] as { type: string }).type).toBe("ON_CLICK");

    const got = rpcResponseSchema.parse(await rpc("managePrototype", { action: "getReactions", nodeId }));
    expect(got.ok).toBe(true);

    const points = rpcResponseSchema.parse(
      await rpc("managePrototype", {
        action: "setFlowStartingPoints",
        points: [{ nodeId, name: "Start" }]
      })
    );
    expect(points.ok).toBe(true);
    expect(currentPage.flowStartingPoints).toEqual([{ nodeId, name: "Start" }]);

    const listed = rpcResponseSchema.parse(await rpc("managePrototype", { action: "getFlowStartingPoints" }));
    expect(listed.ok).toBe(true);
  });

  it("lists and applies motion styles and reads the playhead", async () => {
    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", { ops: [{ op: "create", kind: "FRAME", x: 0, y: 0, width: 10, height: 10 }] })
    );
    if (!created.ok) throw new Error("expected ok");
    const nodeId = applyEditResultSchema.parse(created.result).createdIds[0];
    if (nodeId === undefined) throw new Error("no created id");
    const node = byId.get(nodeId) as MockSceneNode;

    const listed = rpcResponseSchema.parse(await rpc("manageMotion", { action: "listStyles" }));
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      const styles = (listed.result as { styles: Array<{ styleId: string }> }).styles;
      expect(styles[0]?.styleId).toBe("AS:1");
    }

    const applied = rpcResponseSchema.parse(
      await rpc("manageMotion", { action: "applyStyle", nodeId, styleId: "AS:1", duration: 0.4 })
    );
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      const appliedStyleId = (applied.result as { appliedStyleId: string }).appliedStyleId;
      expect(appliedStyleId).toBe("AS:1:applied");
      expect(node.animationStyles[0]?.id).toBe(appliedStyleId);

      const removed = rpcResponseSchema.parse(
        await rpc("manageMotion", { action: "removeStyle", nodeId, appliedStyleId })
      );
      expect(removed.ok).toBe(true);
      expect(node.animationStyles).toEqual([]);
    }

    const playhead = rpcResponseSchema.parse(await rpc("manageMotion", { action: "playhead" }));
    if (playhead.ok) expect((playhead.result as { playheadPosition: number }).playheadPosition).toBe(1.5);
  });

  it("updates 3D transforms and creates FigJam connectors", async () => {
    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", { ops: [{ op: "create", kind: "FRAME", x: 0, y: 0, width: 100, height: 100 }] })
    );
    if (!created.ok) throw new Error("expected ok");
    const nodeId = applyEditResultSchema.parse(created.result).createdIds[0];
    if (nodeId === undefined) throw new Error("no created id");

    const updated = rpcResponseSchema.parse(
      await rpc("applyEdit", {
        ops: [
          {
            op: "update",
            nodeId,
            transform3d: { type: "FIXED_ORDER", translateZ: 20, rotateX: 0, rotateY: 30, rotateZ: 0 },
            transformOrigin: { x: { unit: "PIXELS", value: 10 }, y: { unit: "PERCENT", value: 50 } }
          }
        ]
      })
    );
    expect(updated.ok).toBe(true);
    const node = byId.get(nodeId) as MockSceneNode;
    expect(node.transform3d["rotateY"]).toBe(30);
    expect(node.transformOrigin.x).toEqual({ unit: "PIXELS", value: 10 });

    const connectorResponse = rpcResponseSchema.parse(
      await rpc("applyEdit", {
        ops: [
          {
            op: "connector",
            start: { endpointNodeId: nodeId, magnet: "AUTO" },
            end: { position: { x: 300, y: 300 } },
            lineType: "STRAIGHT",
            strokes: [{ color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1 }]
          }
        ]
      })
    );
    expect(connectorResponse.ok).toBe(true);
    if (connectorResponse.ok) {
      const connectorId = applyEditResultSchema.parse(connectorResponse.result).createdIds[0];
      const connector = byId.get(connectorId ?? "") as Record<string, unknown>;
      expect(connector["type"]).toBe("CONNECTOR");
      expect(connector["connectorLineType"]).toBe("STRAIGHT");
      expect(connector["connectorStart"]).toEqual({ endpointNodeId: nodeId, magnet: "AUTO" });
      expect(connector["connectorEnd"]).toEqual({ position: { x: 300, y: 300 } });
    }
  });

  it("lists library variables and imports components, styles, and variables", async () => {
    const collections = rpcResponseSchema.parse(await rpc("manageLibrary", { action: "listCollections" }));
    expect(collections.ok).toBe(true);
    if (collections.ok) {
      expect((collections.result as { collections: Array<{ key: string }> }).collections[0]?.key).toBe("LC:1");
    }

    const variables = rpcResponseSchema.parse(
      await rpc("manageLibrary", { action: "listVariables", collectionKey: "LC:1" })
    );
    if (variables.ok) {
      expect((variables.result as { variables: Array<{ name: string }> }).variables[0]?.name).toBe("brand");
    }

    for (const [kind, expectedId] of [
      ["COMPONENT", "C:key1"],
      ["STYLE", "S:key2"],
      ["VARIABLE", "V:key3"]
    ] as const) {
      const imported = rpcResponseSchema.parse(await rpc("manageLibrary", { action: "import", kind, key: expectedId.slice(2) }));
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect((imported.result as { imported: { id: string } }).imported.id).toBe(expectedId);
      }
    }
  });

  it("dispatches native Figwright tools through the plugin", async () => {
    const created = rpcResponseSchema.parse(
      await rpc("applyEdit", { ops: [{ op: "create", kind: "FRAME", x: 0, y: 0, width: 100, height: 100 }] })
    );
    if (!created.ok) throw new Error("expected ok");
    const nodeId = applyEditResultSchema.parse(created.result).createdIds[0];
    if (nodeId === undefined) throw new Error("no created id");
    const selectedNode = byId.get(nodeId) as MockSceneNode & { parent?: unknown };
    selectedNode.parent = currentPage;
    selection = [selectedNode];

    const selected = rpcResponseSchema.parse(await rpc("figwrightCall", { tool: "get_selection" }));
    expect(selected.ok).toBe(true);
    if (selected.ok) {
      const result = (selected.result as { result: { pageId: string; nodes: unknown[] } }).result;
      expect(result.pageId).toBe(currentPage.id);
      expect(result.nodes).toHaveLength(1);
    }

    const before = commitCount;
    const opacity = rpcResponseSchema.parse(
      await rpc("figwrightCall", { tool: "set_opacity", args: { nodeId, opacity: 0.4 }, requestId: "op-1" })
    );
    expect(opacity.ok).toBe(true);
    expect((byId.get(nodeId) as MockSceneNode).opacity).toBe(0.4);
    expect(commitCount).toBe(before + 1);

    const unknown = rpcResponseSchema.parse(await rpc("figwrightCall", { tool: "nope" }));
    expect(unknown.ok).toBe(false);
    selection = [];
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
