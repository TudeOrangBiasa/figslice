import { z } from "zod";

export const rpcMethodSchema = z.enum([
  "ping",
  "getSelectionMeta",
  "preflightAudit",
  "preflightFix",
  "extractSelection",
  "exportNodeAsset",
  "applyEdit"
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
  fills: z.array(solidPaintSchema).optional()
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

export const applyEditResultSchema = z.object({
  createdIds: z.array(z.string().min(1)),
  updatedIds: z.array(z.string().min(1)),
  deletedIds: z.array(z.string().min(1))
});
export type ApplyEditResult = z.infer<typeof applyEditResultSchema>;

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
  requestVariant("applyEdit", applyEditParamsSchema)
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
