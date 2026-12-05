import { describe, expect, it } from "vitest";
import {
  driftVerdictSchema,
  errorCodeSchema,
  exportNodeAssetResultSchema,
  extractSelectionParamsSchema,
  extractSelectionResultSchema,
  heartbeatSchema,
  pingResultSchema,
  pluginMessageSchema,
  preflightAuditResultSchema,
  preflightFixResultSchema,
  applyEditParamsSchema,
  applyEditResultSchema,
  createImageResultSchema,
  createPageResultSchema,
  listPagesResultSchema,
  getImageFillResultSchema,
  manageAnnotationsResultSchema,
  manageComponentsResultSchema,
  manageLibraryResultSchema,
  manageMotionResultSchema,
  managePrototypeResultSchema,
  manageStylesResultSchema,
  manageVariablesResultSchema,
  prunedDesignSpecSchema,
  readNodeResultSchema,
  rpcRequestSchema,
  searchNodesResultSchema,
  serializedNodeSchema,
  rpcResponseSchema,
  selectionMetaSchema,
  setCurrentPageResultSchema,
  setImageFillResultSchema,
  verifyReportSchema
} from "../src/index.js";

const REQ_ID = "123e4567-e89b-12d3-a456-426614174000";

function validSpec() {
  return {
    schemaVersion: "1.0",
    extractedAt: "2026-12-01T00:00:00.000Z",
    frameName: "PricingCard",
    scale: 1,
    viewport: { width: 320, height: 220 },
    assets: [
      {
        hash: "a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4",
        path: "assets/check-icon-a1b2c3d4.svg",
        type: "svg"
      }
    ],
    root: {
      id: "10:1",
      name: "PricingCard",
      role: "container",
      box: { x: 0, y: 0, width: 320, height: 220 },
      layout: { mode: "VERTICAL", gap: 16, padding: [24, 24, 24, 24] },
      css: { background: "#FFFFFF" },
      tokens: {},
      children: [
        {
          id: "10:4",
          name: "PlanTitle",
          role: "text",
          box: { x: 24, y: 24, width: 272, height: 28 },
          layout: { mode: "NONE" },
          css: { color: "#0F172A", "font-size": "20px" },
          tokens: { color: "var(--ink)" },
          text: "Pro Plan"
        }
      ]
    }
  };
}

function validDoneReport() {
  return {
    status: "DONE",
    dfs: 99.2,
    metrics: { ssim: 0.998, pixelDiffRatio: 0.001, colorDeltaEAvg: 0.3, highSeverityDrifts: 0 },
    strategy: "NONE",
    artifacts: {
      refPng: ".figslice/proof/r1/ref.png",
      implPng: ".figslice/proof/r1/impl.png",
      heatmapPng: ".figslice/proof/r1/diff-heatmap.png",
      cropPairs: []
    },
    drifts: []
  };
}

describe("spec schemas", () => {
  it("accepts a pruned pricing-card spec", () => {
    expect(prunedDesignSpecSchema.safeParse(validSpec()).success).toBe(true);
  });

  it("rejects scale 3 and empty frame names", () => {
    const bad = { ...validSpec(), scale: 3, frameName: "" };
    expect(prunedDesignSpecSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects hidden-node leftovers and bad hashes at the boundary", () => {
    const spec = validSpec();
    const badAssets = [{ hash: "not-a-hash", path: "assets/x.svg", type: "svg" }];
    expect(prunedDesignSpecSchema.safeParse({ ...spec, assets: badAssets }).success).toBe(false);
  });

  it("parses all five drift verdicts and rejects a sixth", () => {
    for (const v of ["PASS", "DRIFT", "HARDCODED", "VARIANT", "MISSING"]) {
      expect(driftVerdictSchema.safeParse(v).success).toBe(true);
    }
    expect(driftVerdictSchema.safeParse("MAYBE").success).toBe(false);
  });
});

describe("rpc schemas", () => {
  it("parses each request method with its params", () => {
    const cases: Array<{ method: string; params: unknown }> = [
      { method: "ping", params: {} },
      { method: "getSelectionMeta", params: {} },
      { method: "preflightAudit", params: {} },
      { method: "preflightFix", params: { nodeIds: ["1:2"] } },
      { method: "extractSelection", params: { scale: 2, includeAssets: false } },
      { method: "exportNodeAsset", params: { nodeId: "10:5", format: "SVG" } },
      {
        method: "applyEdit",
        params: {
          ops: [
            { op: "create", kind: "RECTANGLE", x: 0, y: 0, width: 10, height: 10 },
            { op: "update", nodeId: "1:2", name: "Renamed" },
            { op: "move", nodeIds: ["1:2"], dx: 2, dy: 3 },
            { op: "resize", nodeId: "1:2", width: 20, height: 30 },
            { op: "delete", nodeIds: ["1:2"] },
            {
              op: "update",
              nodeId: "1:3",
              characters: "Hi",
              fontName: { family: "Inter", style: "Bold" },
              fontSize: 18,
              strokes: [{ type: "SOLID", color: { r: 0, g: 0, b: 0 } }],
              effects: [{ type: "LAYER_BLUR", radius: 4 }],
              layoutMode: "HORIZONTAL",
              itemSpacing: 8,
              clipsContent: true
            }
          ]
        }
      },
      { method: "readNode", params: { nodeId: "10:1" } },
      { method: "listPages", params: {} },
      { method: "createPage", params: { name: "Author" } },
      { method: "setCurrentPage", params: { pageId: "1:1" } },
      { method: "createImage", params: { base64: "aGVsbG8=", x: 0, y: 0, width: 10, height: 10 } },
      { method: "setImageFill", params: { nodeId: "1:1", base64: "aGVsbG8=" } },
      { method: "manageStyles", params: { action: "list" } },
      {
        method: "manageStyles",
        params: { action: "create", type: "PAINT", name: "Brand/Ink", paint: { paints: [{ type: "SOLID", color: { r: 0, g: 0, b: 0 } }] } }
      },
      { method: "manageStyles", params: { action: "apply", nodeId: "1:1", type: "EFFECT", styleId: null } },
      { method: "manageStyles", params: { action: "delete", styleId: "S:1" } },
      { method: "manageVariables", params: { action: "list" } },
      { method: "manageVariables", params: { action: "createCollection", name: "Theme" } },
      {
        method: "manageVariables",
        params: { action: "createVariable", name: "ink", collectionId: "C:1", resolvedType: "COLOR", value: { r: 0, g: 0, b: 0 } }
      },
      { method: "manageVariables", params: { action: "setValue", variableId: "V:1", modeId: "M:1", value: 8 } },
      { method: "manageVariables", params: { action: "bindNode", nodeId: "1:1", field: "itemSpacing", variableId: "V:1" } },
      { method: "manageVariables", params: { action: "bindPaint", nodeId: "1:1", target: "fills", index: 0, variableId: null } },
      { method: "manageComponents", params: { action: "list" } },
      { method: "manageComponents", params: { action: "create", name: "Card", x: 0, y: 0, width: 100, height: 50 } },
      { method: "manageComponents", params: { action: "createFromNode", nodeId: "1:1" } },
      { method: "manageComponents", params: { action: "createInstance", componentId: "2:1", x: 10, y: 20 } },
      { method: "manageComponents", params: { action: "swap", instanceId: "3:1", componentId: "2:2" } },
      { method: "manageComponents", params: { action: "detach", instanceId: "3:1" } },
      { method: "manageComponents", params: { action: "addProperty", componentId: "2:1", name: "Size", type: "VARIANT", defaultValue: "Small" } },
      {
        method: "manageComponents",
        params: { action: "setProperties", nodeId: "3:1", properties: { "Size#1": "Large", "Disabled#2": true } }
      },
      { method: "manageComponents", params: { action: "update", nodeId: "2:1", name: "Card/New", description: "Primary card" } },
      { method: "manageComponents", params: { action: "combineVariants", componentIds: ["2:1", "2:2"], name: "Card" } },
      { method: "manageAnnotations", params: { action: "listCategories" } },
      { method: "manageAnnotations", params: { action: "addCategory", label: "A11y", color: "teal" } },
      { method: "manageAnnotations", params: { action: "get", nodeId: "1:1" } },
      {
        method: "manageAnnotations",
        params: { action: "set", nodeId: "1:1", annotations: [{ label: "Focus", properties: ["width", "fills"] }] }
      },
      { method: "manageAnnotations", params: { action: "clear", nodeId: "1:1" } },
      { method: "searchNodes", params: { query: "Card", types: ["COMPONENT"], limit: 10 } },
      { method: "getImageFill", params: { nodeId: "2:1", target: "fills", index: 0 } },
      { method: "exportNodeAsset", params: { nodeId: "1:1", format: "PDF" } },
      { method: "managePrototype", params: { action: "getReactions", nodeId: "1:1" } },
      {
        method: "managePrototype",
        params: {
          action: "setReactions",
          nodeId: "1:1",
          reactions: [
            { trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE", destinationId: "2:2", navigation: "NAVIGATE" }] }
          ]
        }
      },
      { method: "managePrototype", params: { action: "getFlowStartingPoints" } },
      { method: "managePrototype", params: { action: "setFlowStartingPoints", points: [{ nodeId: "1:1", name: "Start" }] } },
      { method: "manageMotion", params: { action: "listStyles" } },
      { method: "manageMotion", params: { action: "applyStyle", nodeId: "1:1", styleId: "AS:1", duration: 0.4 } },
      { method: "manageMotion", params: { action: "removeStyle", nodeId: "1:1", appliedStyleId: "AS:1:applied" } },
      { method: "manageMotion", params: { action: "playhead" } },
      { method: "manageLibrary", params: { action: "listCollections" } },
      { method: "manageLibrary", params: { action: "listVariables", collectionKey: "LC:1" } },
      { method: "manageLibrary", params: { action: "import", kind: "COMPONENT", key: "abc" } },
      {
        method: "applyEdit",
        params: {
          ops: [
            {
              op: "update",
              nodeId: "1:1",
              transform3d: { type: "FIXED_ORDER", translateZ: 20, rotateX: 0, rotateY: 30, rotateZ: 0 }
            },
            {
              op: "connector",
              start: { endpointNodeId: "1:1", magnet: "AUTO" },
              end: { position: { x: 10, y: 10 } }
            }
          ]
        }
      }
    ];
    for (const c of cases) {
      expect(rpcRequestSchema.safeParse({ reqId: REQ_ID, ...c }).success).toBe(true);
    }
  });

  it("applies extractSelection defaults", () => {
    const parsed = extractSelectionParamsSchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({ scale: 1, includeAssets: true, maxNodes: 1500 });
    }
  });

  it("rejects unknown methods and oversized node counts", () => {
    expect(
      rpcRequestSchema.safeParse({ reqId: REQ_ID, method: "deleteAll", params: {} }).success
    ).toBe(false);
    expect(
      rpcRequestSchema.safeParse({
        reqId: REQ_ID,
        method: "extractSelection",
        params: { scale: 1, includeAssets: true, maxNodes: -5 }
      }).success
    ).toBe(false);
  });

  it("parses success and error responses", () => {
    expect(rpcResponseSchema.safeParse({ reqId: REQ_ID, ok: true, result: { a: 1 } }).success).toBe(true);
    const err = rpcResponseSchema.safeParse({
      reqId: REQ_ID,
      ok: false,
      error: { code: "EMPTY_SELECTION", message: "Select a frame first." }
    });
    expect(err.success).toBe(true);
  });

  it("parses all ten canonical error codes and rejects an eleventh", () => {
    const codes = [
      "UNAUTHORIZED",
      "FORBIDDEN_HOST",
      "PLUGIN_DISCONNECTED",
      "EMPTY_SELECTION",
      "MULTI_SELECTION_UNSUPPORTED",
      "NODE_TOO_LARGE",
      "RPC_TIMEOUT",
      "INVALID_PARAMS",
      "SELECTOR_NOT_FOUND",
      "FONT_LOAD_TIMEOUT"
    ];
    expect(codes).toHaveLength(10);
    for (const code of codes) {
      expect(errorCodeSchema.safeParse(code).success).toBe(true);
    }
    expect(errorCodeSchema.safeParse("FIGMA_IS_DOWN").success).toBe(false);
  });

  it("parses heartbeat ping and pong frames", () => {
    expect(heartbeatSchema.safeParse({ type: "ping", ts: 1 }).success).toBe(true);
    expect(heartbeatSchema.safeParse({ type: "pong", ts: 1, busy: true }).success).toBe(true);
    expect(heartbeatSchema.safeParse({ type: "pong", ts: 1 }).success).toBe(false);
  });

  it("accepts plugin messages that are responses or heartbeats", () => {
    expect(
      pluginMessageSchema.safeParse({ reqId: REQ_ID, ok: true, result: {} }).success
    ).toBe(true);
    expect(pluginMessageSchema.safeParse({ type: "ping", ts: 1 }).success).toBe(true);
  });

  it("parses per-method result shapes", () => {
    expect(
      pingResultSchema.safeParse({
        figmaFileName: "Site",
        pageName: "Pricing",
        selectionCount: 1,
        pluginVersion: "0.1.0"
      }).success
    ).toBe(true);
    expect(
      selectionMetaSchema.safeParse({
        id: "10:1",
        name: "PricingCard",
        type: "FRAME",
        width: 320,
        height: 220,
        childCount: 3
      }).success
    ).toBe(true);
    expect(
      preflightAuditResultSchema.safeParse({
        clean: false,
        issues: [
          { nodeId: "1:2", nodeName: "Frame 123", rule: "GENERIC_NAME", suggestion: "Rename" }
        ]
      }).success
    ).toBe(true);
    expect(preflightFixResultSchema.safeParse({ fixedCount: 2, skippedIds: ["9:9"] }).success).toBe(
      true
    );
    expect(
      extractSelectionResultSchema.safeParse({
        frameId: "10:1",
        frameName: "PricingCard",
        viewport: { width: 320, height: 220 },
        scale: 1,
        rawTree: { id: "10:1" },
        refPngBase64: "aGVsbG8=",
        refSha256: "a".repeat(64),
        assets: [{ assetKey: "k", role: "svg", mime: "image/svg+xml", base64: "aGVsbG8=", sha256: "abc" }]
      }).success
    ).toBe(true);
    // A blank ref is only legal when the SDK knows to refetch it.
    expect(
      extractSelectionResultSchema.safeParse({
        frameId: "10:1",
        frameName: "PricingCard",
        viewport: { width: 320, height: 220 },
        scale: 1,
        rawTree: {},
        refPngBase64: "",
        refSha256: "a".repeat(64),
        assets: []
      }).success
    ).toBe(false);
    expect(
      extractSelectionResultSchema.safeParse({
        frameId: "10:1",
        frameName: "PricingCard",
        viewport: { width: 320, height: 220 },
        scale: 1,
        rawTree: {},
        refPngBase64: "",
        refSha256: "a".repeat(64),
        assets: [],
        pendingRef: true
      }).success
    ).toBe(true);
    expect(
      exportNodeAssetResultSchema.safeParse({
        assetKey: "k",
        mime: "image/svg+xml",
        base64: "aGVsbG8=",
        sha256: "a".repeat(64),
        nextOffset: 5
      }).success
    ).toBe(true);
  });
});

describe("applyEdit schema", () => {
  it("rejects an empty batch and an unknown op", () => {
    expect(applyEditParamsSchema.safeParse({ ops: [] }).success).toBe(false);
    expect(applyEditParamsSchema.safeParse({ ops: [{ op: "paint" }] }).success).toBe(false);
  });

  it("parses the result envelope", () => {
    expect(
      applyEditResultSchema.safeParse({ createdIds: ["1:2"], updatedIds: [], deletedIds: ["1:3"] }).success
    ).toBe(true);
  });

  it("parses a readNode result with a nested tree", () => {
    expect(
      readNodeResultSchema.safeParse({
        tree: { id: "1:1", name: "Card", type: "FRAME", children: [{ id: "1:2", name: "Title", type: "TEXT" }] },
        cssFailures: 0
      }).success
    ).toBe(true);
  });
});

describe("page and image results", () => {
  it("parses each envelope", () => {
    expect(listPagesResultSchema.safeParse({ pages: [{ id: "1:1", name: "Page 1", current: true }], currentPageId: "1:1" }).success).toBe(true);
    expect(createPageResultSchema.safeParse({ pageId: "1:2", name: "Author" }).success).toBe(true);
    expect(setCurrentPageResultSchema.safeParse({ pageId: "1:2" }).success).toBe(true);
    expect(createImageResultSchema.safeParse({ nodeId: "2:1", imageHash: "abc" }).success).toBe(true);
    expect(setImageFillResultSchema.safeParse({ nodeId: "2:1", imageHash: "abc" }).success).toBe(true);
    expect(
      manageStylesResultSchema.safeParse({ styles: [{ id: "S:1", name: "Brand", type: "PAINT" }] }).success
    ).toBe(true);
    expect(
      manageAnnotationsResultSchema.safeParse({
        categories: [{ id: "AC:1", label: "A11y", color: "teal" }],
        annotations: [{ label: "Focus", properties: [{ type: "width" }] }]
      }).success
    ).toBe(true);
    expect(
      searchNodesResultSchema.safeParse({ nodes: [{ id: "2:1", name: "Card", type: "COMPONENT", pageId: "0:1" }] }).success
    ).toBe(true);
    expect(
      managePrototypeResultSchema.safeParse({
        reactions: [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "NODE" }] }],
        points: [{ nodeId: "1:1", name: "Start" }]
      }).success
    ).toBe(true);
    expect(
      manageMotionResultSchema.safeParse({
        styles: [{ styleId: "AS:1", name: "Fade", props: {} }],
        appliedStyleId: "AS:1:applied",
        playheadPosition: 1.5
      }).success
    ).toBe(true);
    expect(
      manageLibraryResultSchema.safeParse({
        collections: [{ key: "LC:1", name: "Palette", libraryName: "Team" }],
        variables: [{ key: "V:1", name: "brand", resolvedType: "COLOR" }],
        imported: { kind: "COMPONENT", id: "C:1", name: "Button" }
      }).success
    ).toBe(true);
    expect(
      getImageFillResultSchema.safeParse({
        nodeId: "2:1",
        imageHash: "img:3",
        mime: "image/png",
        base64: "aGVsbG8=",
        sha256: "a".repeat(64)
      }).success
    ).toBe(true);
    expect(
      manageComponentsResultSchema.safeParse({
        components: [{ id: "2:1", name: "Card", pageId: "0:1", setId: "4:1" }],
        sets: [{ id: "4:1", name: "Card", pageId: "0:1", componentIds: ["2:1", "2:2"] }]
      }).success
    ).toBe(true);
    expect(
      manageVariablesResultSchema.safeParse({
        collections: [{ id: "C:1", name: "Theme", modes: [{ modeId: "M:1", name: "Light" }], defaultModeId: "M:1" }],
        variables: [
          { id: "V:1", name: "ink", resolvedType: "COLOR", collectionId: "C:1", valuesByMode: { "M:1": { r: 0, g: 0, b: 0 } } }
        ]
      }).success
    ).toBe(true);
  });
});

describe("serialized node schema", () => {
  it("accepts the shape the plugin emits and rejects a nameless child", () => {
    const tree = {
      id: "1:1",
      name: "Card",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 320, height: 200 },
      css: { background: "#fff" },
      hasImageFill: false,
      children: [{ id: "1:2", name: "Title", type: "TEXT", characters: "Hi" }]
    };
    expect(serializedNodeSchema.safeParse(tree).success).toBe(true);
    expect(
      serializedNodeSchema.safeParse({
        ...tree,
        children: [{ id: "1:3", type: "TEXT" }]
      }).success
    ).toBe(false);
    expect(
      serializedNodeSchema.safeParse({
        ...tree,
        absoluteBoundingBox: { x: 0, y: 0, width: -1, height: 10 }
      }).success
    ).toBe(false);
  });
});

describe("verify report schema", () => {
  it("accepts a DONE report", () => {
    expect(verifyReportSchema.safeParse(validDoneReport()).success).toBe(true);
  });

  it("rejects DONE paired with a patch strategy", () => {
    expect(
      verifyReportSchema.safeParse({ ...validDoneReport(), strategy: "SURGICAL_PATCH" }).success
    ).toBe(false);
  });

  it("rejects low dfs without FULL_REWRITE", () => {
    const report = {
      ...validDoneReport(),
      status: "ACTION_REQUIRED",
      dfs: 61,
      strategy: "SURGICAL_PATCH",
      metrics: { ssim: 0.7, pixelDiffRatio: 0.2, colorDeltaEAvg: 8, highSeverityDrifts: 3 },
      drifts: [
        {
          nodeName: "A",
          selector: ".a",
          property: "color",
          expected: "#fff",
          actual: "#000",
          severity: "high",
          verdict: "DRIFT"
        }
      ]
    };
    expect(verifyReportSchema.safeParse(report).success).toBe(false);
  });

  it("caps drifts at 25", () => {
    const drift = {
      nodeName: "A",
      selector: ".a",
      property: "color",
      expected: "#fff",
      actual: "#000",
      severity: "low",
      verdict: "PASS"
    };
    const report = {
      ...validDoneReport(),
      status: "ACTION_REQUIRED",
      strategy: "SURGICAL_PATCH",
      drifts: Array.from({ length: 26 }, () => drift)
    };
    expect(verifyReportSchema.safeParse(report).success).toBe(false);
  });
});
