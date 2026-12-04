import { z } from "zod";
import { serializedNodeSchema } from "./spec.js";

export const rpcMethodSchema = z.enum([
  "ping",
  "getSelectionMeta",
  "preflightAudit",
  "preflightFix",
  "extractSelection",
  "exportNodeAsset",
  "applyEdit",
  "readNode",
  "listPages",
  "createPage",
  "setCurrentPage",
  "createImage",
  "setImageFill"
]);
export type RpcMethod = z.infer<typeof rpcMethodSchema>;

const reqIdSchema = z.string().uuid();
const scaleSchema = z.union([z.literal(1), z.literal(2)]);

const pingParamsSchema = z.object({});
const getSelectionMetaParamsSchema = z.object({});
const preflightAuditParamsSchema = z.object({});
const preflightFixParamsSchema = z.object({
  nodeIds: z.array(z.string().min(1)).optional()
});
export const extractSelectionParamsSchema = z.object({
  scale: scaleSchema.default(1),
  includeAssets: z.boolean().default(true),
  maxNodes: z.number().int().positive().default(1500)
});
const exportNodeAssetParamsSchema = z.object({
  nodeId: z.string().min(1),
  format: z.enum(["SVG", "PNG"]),
  scale: scaleSchema.optional(),
  // Byte range for chunked transfer; omit for the first chunk.
  offset: z.number().int().nonnegative().optional(),
  maxBytes: z.number().int().positive().optional()
});

export const rgbaSchema = z.object({
  r: z.number().min(0).max(1),
  g: z.number().min(0).max(1),
  b: z.number().min(0).max(1),
  a: z.number().min(0).max(1).optional()
});
export type Rgba = z.infer<typeof rgbaSchema>;

const solidPaintSchema = z.object({
  type: z.literal("SOLID"),
  color: rgbaSchema,
  opacity: z.number().min(0).max(1).optional()
});

const createNodeOpSchema = z.object({
  op: z.literal("create"),
  kind: z.enum(["FRAME", "RECTANGLE", "ELLIPSE", "TEXT"]),
  parentId: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  fills: z.array(solidPaintSchema).optional(),
  cornerRadius: z.number().nonnegative().optional(),
  characters: z.string().optional(),
  fontSize: z.number().positive().optional()
});

const fontNameSchema = z.object({ family: z.string().min(1), style: z.string().min(1) });
const effectSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("DROP_SHADOW"),
    color: rgbaSchema,
    offset: z.object({ x: z.number(), y: z.number() }),
    radius: z.number().nonnegative(),
    spread: z.number().optional(),
    visible: z.boolean().optional()
  }),
  z.object({
    type: z.literal("INNER_SHADOW"),
    color: rgbaSchema,
    offset: z.object({ x: z.number(), y: z.number() }),
    radius: z.number().nonnegative(),
    spread: z.number().optional(),
    visible: z.boolean().optional()
  }),
  z.object({ type: z.literal("LAYER_BLUR"), radius: z.number().nonnegative(), visible: z.boolean().optional() }),
  z.object({ type: z.literal("BACKGROUND_BLUR"), radius: z.number().nonnegative(), visible: z.boolean().optional() })
]);

const updateNodeOpSchema = z.object({
  op: z.literal("update"),
  nodeId: z.string().min(1),
  name: z.string().min(1).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  opacity: z.number().min(0).max(1).optional(),
  visible: z.boolean().optional(),
  cornerRadius: z.number().nonnegative().optional(),
  fills: z.array(solidPaintSchema).optional(),
  strokes: z.array(solidPaintSchema).optional(),
  strokeWeight: z.number().nonnegative().optional(),
  strokeAlign: z.enum(["INSIDE", "OUTSIDE", "CENTER"]).optional(),
  effects: z.array(effectSchema).optional(),
  characters: z.string().optional(),
  fontName: fontNameSchema.optional(),
  fontSize: z.number().positive().optional(),
  lineHeight: z
    .object({ unit: z.enum(["PIXELS", "PERCENT", "AUTO"]), value: z.number().positive().optional() })
    .optional(),
  letterSpacing: z.object({ unit: z.enum(["PIXELS", "PERCENT"]), value: z.number() }).optional(),
  textAlignHorizontal: z.enum(["LEFT", "CENTER", "RIGHT", "JUSTIFIED"]).optional(),
  textAutoResize: z.enum(["NONE", "WIDTH_AND_HEIGHT", "HEIGHT", "TRUNCATE"]).optional(),
  layoutMode: z.enum(["NONE", "HORIZONTAL", "VERTICAL"]).optional(),
  itemSpacing: z.number().optional(),
  paddingTop: z.number().nonnegative().optional(),
  paddingRight: z.number().nonnegative().optional(),
  paddingBottom: z.number().nonnegative().optional(),
  paddingLeft: z.number().nonnegative().optional(),
  primaryAxisAlignItems: z.enum(["MIN", "CENTER", "MAX", "SPACE_BETWEEN"]).optional(),
  counterAxisAlignItems: z.enum(["MIN", "CENTER", "MAX", "BASELINE"]).optional(),
  primaryAxisSizingMode: z.enum(["FIXED", "AUTO"]).optional(),
  counterAxisSizingMode: z.enum(["FIXED", "AUTO"]).optional(),
  layoutWrap: z.enum(["NO_WRAP", "WRAP"]).optional(),
  clipsContent: z.boolean().optional()
});

const deleteNodesOpSchema = z.object({
  op: z.literal("delete"),
  nodeIds: z.array(z.string().min(1)).min(1)
});

const moveNodesOpSchema = z.object({
  op: z.literal("move"),
  nodeIds: z.array(z.string().min(1)).min(1),
  dx: z.number(),
  dy: z.number()
});

const resizeNodeOpSchema = z.object({
  op: z.literal("resize"),
  nodeId: z.string().min(1),
  width: z.number().positive(),
  height: z.number().positive()
});

export const editOpSchema = z.discriminatedUnion("op", [
  createNodeOpSchema,
  updateNodeOpSchema,
  deleteNodesOpSchema,
  moveNodesOpSchema,
  resizeNodeOpSchema
]);
export type EditOp = z.infer<typeof editOpSchema>;

export const applyEditParamsSchema = z.object({
  // One undo step per call; cap so a single frame stays under the WS limit.
  ops: z.array(editOpSchema).min(1).max(200)
});
export type ApplyEditParams = z.infer<typeof applyEditParamsSchema>;

export const readNodeParamsSchema = z.object({
  nodeId: z.string().min(1),
  maxNodes: z.number().int().positive().default(1500)
});
export type ReadNodeParams = z.infer<typeof readNodeParamsSchema>;

export const readNodeResultSchema = z.object({
  tree: serializedNodeSchema,
  cssFailures: z.number().int().nonnegative().optional()
});
export type ReadNodeResult = z.infer<typeof readNodeResultSchema>;

export const applyEditResultSchema = z.object({
  createdIds: z.array(z.string().min(1)),
  updatedIds: z.array(z.string().min(1)),
  deletedIds: z.array(z.string().min(1))
});
export type ApplyEditResult = z.infer<typeof applyEditResultSchema>;

export const pageInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  current: z.boolean()
});
export type PageInfo = z.infer<typeof pageInfoSchema>;

export const listPagesResultSchema = z.object({
  pages: z.array(pageInfoSchema),
  currentPageId: z.string().min(1)
});
export type ListPagesResult = z.infer<typeof listPagesResultSchema>;

export const createPageParamsSchema = z.object({ name: z.string().min(1).optional() });
export type CreatePageParams = z.infer<typeof createPageParamsSchema>;

export const createPageResultSchema = z.object({ pageId: z.string().min(1), name: z.string() });
export type CreatePageResult = z.infer<typeof createPageResultSchema>;

export const setCurrentPageParamsSchema = z.object({ pageId: z.string().min(1) });
export type SetCurrentPageParams = z.infer<typeof setCurrentPageParamsSchema>;

export const setCurrentPageResultSchema = z.object({ pageId: z.string().min(1) });
export type SetCurrentPageResult = z.infer<typeof setCurrentPageResultSchema>;

export const imageScaleModeSchema = z.enum(["FILL", "FIT", "CROP", "TILE"]);
export type ImageScaleMode = z.infer<typeof imageScaleModeSchema>;

const MAX_IMAGE_BASE64 = 8 * 1024 * 1024;

export const createImageParamsSchema = z.object({
  base64: z.string().min(1).max(MAX_IMAGE_BASE64),
  parentId: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  scaleMode: imageScaleModeSchema.default("FILL"),
  cornerRadius: z.number().nonnegative().optional()
});
export type CreateImageParams = z.infer<typeof createImageParamsSchema>;

export const createImageResultSchema = z.object({
  nodeId: z.string().min(1),
  imageHash: z.string().min(1)
});
export type CreateImageResult = z.infer<typeof createImageResultSchema>;

export const setImageFillParamsSchema = z.object({
  nodeId: z.string().min(1),
  base64: z.string().min(1).max(MAX_IMAGE_BASE64),
  scaleMode: imageScaleModeSchema.default("FILL")
});
export type SetImageFillParams = z.infer<typeof setImageFillParamsSchema>;

export const setImageFillResultSchema = z.object({
  nodeId: z.string().min(1),
  imageHash: z.string().min(1)
});
export type SetImageFillResult = z.infer<typeof setImageFillResultSchema>;

function requestVariant<M extends RpcMethod, P extends z.ZodTypeAny>(method: M, params: P) {
  return z.object({ reqId: reqIdSchema, method: z.literal(method), params });
}

export const rpcRequestSchema = z.discriminatedUnion("method", [
  requestVariant("ping", pingParamsSchema),
  requestVariant("getSelectionMeta", getSelectionMetaParamsSchema),
  requestVariant("preflightAudit", preflightAuditParamsSchema),
  requestVariant("preflightFix", preflightFixParamsSchema),
  requestVariant("extractSelection", extractSelectionParamsSchema),
  requestVariant("exportNodeAsset", exportNodeAssetParamsSchema),
  requestVariant("applyEdit", applyEditParamsSchema),
  requestVariant("readNode", readNodeParamsSchema),
  requestVariant("listPages", z.object({})),
  requestVariant("createPage", createPageParamsSchema),
  requestVariant("setCurrentPage", setCurrentPageParamsSchema),
  requestVariant("createImage", createImageParamsSchema),
  requestVariant("setImageFill", setImageFillParamsSchema)
]);
export type RpcRequest = z.infer<typeof rpcRequestSchema>;

export const errorCodeSchema = z.enum([
  "UNAUTHORIZED",
  "FORBIDDEN_HOST",
  "PLUGIN_DISCONNECTED",
  "EMPTY_SELECTION",
  "MULTI_SELECTION_UNSUPPORTED",
  "NODE_TOO_LARGE",
  "RPC_TIMEOUT",
  "INVALID_PARAMS",
  "PLUGIN_ERROR",
  "SELECTOR_NOT_FOUND",
  "FONT_LOAD_TIMEOUT"
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

const rpcErrorSchema = z.object({
  code: errorCodeSchema,
  message: z.string().min(1),
  details: z.record(z.string(), z.unknown()).optional()
});
export type RpcError = z.infer<typeof rpcErrorSchema>;

export const rpcResponseSchema = z.discriminatedUnion("ok", [
  z.object({ reqId: reqIdSchema, ok: z.literal(true), result: z.unknown() }),
  z.object({ reqId: reqIdSchema, ok: z.literal(false), error: rpcErrorSchema })
]);
export type RpcResponse = z.infer<typeof rpcResponseSchema>;

export const selectionMetaSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  type: z.string().min(1),
  width: z.number(),
  height: z.number(),
  childCount: z.number().int().nonnegative()
});
export type SelectionMeta = z.infer<typeof selectionMetaSchema>;

export const preflightIssueRuleSchema = z.enum(["NO_AUTO_LAYOUT", "GENERIC_NAME", "OVERLAPPING_SIBLINGS"]);
export type PreflightIssueRule = z.infer<typeof preflightIssueRuleSchema>;

export const preflightAuditResultSchema = z.object({
  clean: z.boolean(),
  issues: z.array(
    z.object({
      nodeId: z.string().min(1),
      nodeName: z.string(),
      rule: preflightIssueRuleSchema,
      suggestion: z.string().min(1)
    })
  )
});
export type PreflightAuditResult = z.infer<typeof preflightAuditResultSchema>;

export const preflightFixResultSchema = z.object({
  fixedCount: z.number().int().nonnegative(),
  skippedIds: z.array(z.string())
});
export type PreflightFixResult = z.infer<typeof preflightFixResultSchema>;

export const pingResultSchema = z.object({
  figmaFileName: z.string(),
  pageName: z.string(),
  selectionCount: z.number().int().nonnegative(),
  pluginVersion: z.string().min(1)
});
export type PingResult = z.infer<typeof pingResultSchema>;

export const assetRoleSchema = z.enum(["svg", "image"]);
export type AssetRole = z.infer<typeof assetRoleSchema>;

export const extractSelectionResultSchema = z
  .object({
    frameId: z.string().min(1),
    frameName: z.string().min(1),
    viewport: z.object({ width: z.number().positive(), height: z.number().positive() }),
    scale: scaleSchema,
    rawTree: z.unknown(),
    // Empty only when pendingRef is true; ref.png then arrives via exportNodeAsset.
    refPngBase64: z.string(),
    refSha256: z.string().regex(/^[0-9a-f]{64}$/),
    assets: z.array(
      z.object({
        assetKey: z.string().min(1),
        role: assetRoleSchema,
        mime: z.string().min(1),
        // Empty when the asset is pending (see pendingAssetIds): the bytes
        // arrive through sequential exportNodeAsset calls instead.
        base64: z.string(),
        sha256: z.string().min(1)
      })
    ),
    pendingAssetIds: z.array(z.string()).optional(),
    pendingRef: z.boolean().optional(),
    cssFailures: z.number().int().nonnegative().optional()
  })
  .refine((r) => r.pendingRef === true || r.refPngBase64.length > 0, {
    path: ["refPngBase64"],
    message: "refPngBase64 is required unless pendingRef is true."
  })
  .refine((r) => r.pendingRef !== true || r.refPngBase64.length === 0, {
    path: ["pendingRef"],
    message: "pendingRef requires an empty refPngBase64."
  });
export type ExtractSelectionResult = z.infer<typeof extractSelectionResultSchema>;

export const exportNodeAssetResultSchema = z.object({
  assetKey: z.string().min(1),
  mime: z.string().min(1),
  // One chunk of the asset; sha256 always covers the full asset.
  base64: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  nextOffset: z.number().int().positive().optional()
});
export type ExportNodeAssetResult = z.infer<typeof exportNodeAssetResultSchema>;

export const heartbeatSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping"), ts: z.number() }),
  z.object({ type: z.literal("pong"), ts: z.number(), busy: z.boolean() })
]);
export type Heartbeat = z.infer<typeof heartbeatSchema>;

/** Frames the plugin sends: RPC responses plus keep-alive heartbeats. */
export const pluginMessageSchema = z.union([rpcResponseSchema, heartbeatSchema]);
export type PluginMessage = z.infer<typeof pluginMessageSchema>;
