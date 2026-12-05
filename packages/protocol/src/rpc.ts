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
  "setImageFill",
  "manageStyles",
  "manageVariables",
  "manageComponents",
  "manageAnnotations",
  "searchNodes",
  "getImageFill",
  "managePrototype",
  "manageMotion",
  "manageLibrary",
  "figwrightCall"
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
  format: z.enum(["SVG", "PNG", "PDF"]),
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

export const transform3dSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("NONE") }),
  z.object({
    type: z.literal("FIXED_ORDER"),
    translateZ: z.number(),
    rotateX: z.number(),
    rotateY: z.number(),
    rotateZ: z.number(),
    backfaceVisible: z.boolean().optional(),
    visible: z.boolean().optional()
  })
]);
export type Transform3dInput = z.infer<typeof transform3dSchema>;

export const transformOriginSchema = z.object({
  x: z.object({ unit: z.enum(["PERCENT", "PIXELS"]), value: z.number() }),
  y: z.object({ unit: z.enum(["PERCENT", "PIXELS"]), value: z.number() })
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
  clipsContent: z.boolean().optional(),
  transform3d: transform3dSchema.optional(),
  transformOrigin: transformOriginSchema.optional()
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

export const connectorEndpointSchema = z
  .object({
    endpointNodeId: z.string().min(1).optional(),
    magnet: z.enum(["NONE", "AUTO", "TOP", "LEFT", "BOTTOM", "RIGHT", "CENTER"]).optional(),
    position: z.object({ x: z.number(), y: z.number() }).optional()
  })
  .refine((endpoint) => endpoint.endpointNodeId !== undefined || endpoint.position !== undefined, {
    message: "A connector endpoint needs endpointNodeId or position."
  });
export type ConnectorEndpointInput = z.infer<typeof connectorEndpointSchema>;

const connectorOpSchema = z.object({
  op: z.literal("connector"),
  name: z.string().min(1).optional(),
  start: connectorEndpointSchema,
  end: connectorEndpointSchema,
  lineType: z.enum(["ELBOWED", "STRAIGHT", "CURVED"]).optional(),
  strokeWeight: z.number().positive().optional(),
  strokes: z.array(solidPaintSchema).min(1).optional()
});

export const editOpSchema = z.discriminatedUnion("op", [
  createNodeOpSchema,
  updateNodeOpSchema,
  deleteNodesOpSchema,
  moveNodesOpSchema,
  resizeNodeOpSchema,
  connectorOpSchema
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

export const styleTypeSchema = z.enum(["PAINT", "TEXT", "EFFECT"]);
export type StyleType = z.infer<typeof styleTypeSchema>;

const textStyleInputSchema = z.object({
  fontName: z.object({ family: z.string().min(1), style: z.string().min(1) }),
  fontSize: z.number().positive(),
  lineHeight: z
    .object({ unit: z.enum(["PIXELS", "PERCENT", "AUTO"]), value: z.number().positive().optional() })
    .optional(),
  letterSpacing: z.object({ unit: z.enum(["PIXELS", "PERCENT"]), value: z.number() }).optional()
});

export const manageStylesParamsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({
    action: z.literal("create"),
    type: styleTypeSchema,
    name: z.string().min(1),
    paint: z.object({ paints: z.array(solidPaintSchema).min(1) }).optional(),
    text: textStyleInputSchema.optional(),
    effect: z.object({ effects: z.array(effectSchema).min(1) }).optional()
  }),
  z.object({
    action: z.literal("apply"),
    nodeId: z.string().min(1),
    type: styleTypeSchema,
    styleId: z.string().min(1).nullable()
  }),
  z.object({ action: z.literal("delete"), styleId: z.string().min(1) })
]);
export type ManageStylesParams = z.infer<typeof manageStylesParamsSchema>;

export const styleInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  type: styleTypeSchema
});
export type StyleInfo = z.infer<typeof styleInfoSchema>;

export const manageStylesResultSchema = z.object({
  styles: z.array(styleInfoSchema).optional(),
  styleId: z.string().optional(),
  nodeId: z.string().optional()
});
export type ManageStylesResult = z.infer<typeof manageStylesResultSchema>;

export const variableResolvedTypeSchema = z.enum(["COLOR", "FLOAT", "STRING", "BOOLEAN"]);
export type VariableResolvedType = z.infer<typeof variableResolvedTypeSchema>;

export const variableAliasSchema = z.object({
  type: z.literal("VARIABLE_ALIAS"),
  id: z.string().min(1)
});
export const variableValueSchema = z.union([
  z.number(),
  z.string(),
  z.boolean(),
  rgbaSchema,
  variableAliasSchema
]);
export type VariableValueInput = z.infer<typeof variableValueSchema>;

export const variableNodeFieldSchema = z.enum([
  "width",
  "height",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "itemSpacing",
  "paddingLeft",
  "paddingRight",
  "paddingTop",
  "paddingBottom",
  "visible",
  "opacity",
  "cornerRadius",
  "strokeWeight"
]);
export type VariableNodeField = z.infer<typeof variableNodeFieldSchema>;

export const variableModeSchema = z.object({ modeId: z.string().min(1), name: z.string() });
export const variableCollectionInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  modes: z.array(variableModeSchema),
  defaultModeId: z.string().min(1)
});
export const variableInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  resolvedType: variableResolvedTypeSchema,
  collectionId: z.string().min(1),
  valuesByMode: z.record(z.string(), variableValueSchema)
});

export const manageVariablesParamsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("createCollection"), name: z.string().min(1) }),
  z.object({
    action: z.literal("createVariable"),
    name: z.string().min(1),
    collectionId: z.string().min(1),
    resolvedType: variableResolvedTypeSchema,
    value: variableValueSchema.optional()
  }),
  z.object({
    action: z.literal("setValue"),
    variableId: z.string().min(1),
    modeId: z.string().min(1),
    value: variableValueSchema
  }),
  z.object({
    action: z.literal("bindNode"),
    nodeId: z.string().min(1),
    field: variableNodeFieldSchema,
    variableId: z.string().min(1).nullable()
  }),
  z.object({
    action: z.literal("bindPaint"),
    nodeId: z.string().min(1),
    target: z.enum(["fills", "strokes"]),
    index: z.number().int().nonnegative().default(0),
    variableId: z.string().min(1).nullable()
  })
]);
export type ManageVariablesParams = z.infer<typeof manageVariablesParamsSchema>;

export const manageVariablesResultSchema = z.object({
  collections: z.array(variableCollectionInfoSchema).optional(),
  variables: z.array(variableInfoSchema).optional(),
  collectionId: z.string().optional(),
  defaultModeId: z.string().optional(),
  variableId: z.string().optional(),
  modeId: z.string().optional(),
  nodeId: z.string().optional()
});
export type ManageVariablesResult = z.infer<typeof manageVariablesResultSchema>;

export const componentInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  pageId: z.string().min(1),
  setId: z.string().optional()
});
export type ComponentInfo = z.infer<typeof componentInfoSchema>;

export const componentSetInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  pageId: z.string().min(1),
  componentIds: z.array(z.string().min(1))
});
export type ComponentSetInfo = z.infer<typeof componentSetInfoSchema>;

export const componentPropertyTypeSchema = z.enum(["BOOLEAN", "TEXT", "INSTANCE_SWAP", "VARIANT"]);
export type ComponentPropertyType = z.infer<typeof componentPropertyTypeSchema>;

export const manageComponentsParamsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({
    action: z.literal("create"),
    name: z.string().min(1),
    parentId: z.string().min(1).optional(),
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive()
  }),
  z.object({ action: z.literal("createFromNode"), nodeId: z.string().min(1) }),
  z.object({
    action: z.literal("createInstance"),
    componentId: z.string().min(1),
    parentId: z.string().min(1).optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    name: z.string().min(1).optional()
  }),
  z.object({ action: z.literal("swap"), instanceId: z.string().min(1), componentId: z.string().min(1) }),
  z.object({ action: z.literal("detach"), instanceId: z.string().min(1) }),
  z.object({
    action: z.literal("addProperty"),
    componentId: z.string().min(1),
    name: z.string().min(1),
    type: componentPropertyTypeSchema,
    defaultValue: z.union([z.string(), z.boolean()])
  }),
  z.object({
    action: z.literal("setProperties"),
    nodeId: z.string().min(1),
    properties: z.record(z.string(), z.union([z.string(), z.boolean(), variableAliasSchema]))
  }),
  z.object({
    action: z.literal("update"),
    nodeId: z.string().min(1),
    name: z.string().min(1).optional(),
    description: z.string().optional()
  }),
  z.object({
    action: z.literal("combineVariants"),
    componentIds: z.array(z.string().min(1)).min(2),
    parentId: z.string().min(1).optional(),
    name: z.string().min(1).optional()
  })
]);
export type ManageComponentsParams = z.infer<typeof manageComponentsParamsSchema>;

export const manageComponentsResultSchema = z.object({
  components: z.array(componentInfoSchema).optional(),
  sets: z.array(componentSetInfoSchema).optional(),
  componentId: z.string().optional(),
  instanceId: z.string().optional(),
  nodeId: z.string().optional(),
  setId: z.string().optional(),
  propertyId: z.string().optional()
});
export type ManageComponentsResult = z.infer<typeof manageComponentsResultSchema>;

export const annotationColorSchema = z.enum([
  "yellow",
  "orange",
  "red",
  "pink",
  "violet",
  "blue",
  "teal",
  "green"
]);
export type AnnotationColor = z.infer<typeof annotationColorSchema>;

export const annotationPropertyTypeSchema = z.enum([
  "width",
  "height",
  "maxWidth",
  "minWidth",
  "maxHeight",
  "minHeight",
  "fills",
  "strokes",
  "effects",
  "strokeWeight",
  "cornerRadius",
  "textStyleId",
  "textAlignHorizontal",
  "fontFamily",
  "fontStyle",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "itemSpacing",
  "padding",
  "layoutMode",
  "alignItems",
  "opacity",
  "mainComponent",
  "gridRowGap",
  "gridColumnGap",
  "gridRowCount",
  "gridColumnCount",
  "gridRowAnchorIndex",
  "gridColumnAnchorIndex",
  "gridRowSpan",
  "gridColumnSpan"
]);
export type AnnotationPropertyType = z.infer<typeof annotationPropertyTypeSchema>;

export const annotationInputSchema = z.object({
  label: z.string().optional(),
  labelMarkdown: z.string().optional(),
  categoryId: z.string().min(1).optional(),
  properties: z.array(annotationPropertyTypeSchema).optional()
});
export type AnnotationInput = z.infer<typeof annotationInputSchema>;

export const annotationSchema = z.object({
  label: z.string().optional(),
  labelMarkdown: z.string().optional(),
  categoryId: z.string().min(1).optional(),
  properties: z.array(z.object({ type: z.string() })).optional()
});
export type AnnotationInfo = z.infer<typeof annotationSchema>;

export const annotationCategoryInfoSchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  color: annotationColorSchema
});
export type AnnotationCategoryInfo = z.infer<typeof annotationCategoryInfoSchema>;

export const manageAnnotationsParamsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("listCategories") }),
  z.object({ action: z.literal("addCategory"), label: z.string().min(1), color: annotationColorSchema }),
  z.object({ action: z.literal("get"), nodeId: z.string().min(1) }),
  z.object({ action: z.literal("set"), nodeId: z.string().min(1), annotations: z.array(annotationInputSchema).max(50) }),
  z.object({ action: z.literal("clear"), nodeId: z.string().min(1) })
]);
export type ManageAnnotationsParams = z.infer<typeof manageAnnotationsParamsSchema>;

export const manageAnnotationsResultSchema = z.object({
  categories: z.array(annotationCategoryInfoSchema).optional(),
  annotations: z.array(annotationSchema).optional(),
  categoryId: z.string().optional(),
  nodeId: z.string().optional()
});
export type ManageAnnotationsResult = z.infer<typeof manageAnnotationsResultSchema>;

export const searchNodesParamsSchema = z.object({
  query: z.string().optional(),
  types: z.array(z.string().min(1)).max(40).optional(),
  pageId: z.string().min(1).optional(),
  limit: z.number().int().positive().max(500).default(100)
});
export type SearchNodesParams = z.infer<typeof searchNodesParamsSchema>;

export const searchNodeInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  type: z.string().min(1),
  pageId: z.string().min(1)
});
export const searchNodesResultSchema = z.object({ nodes: z.array(searchNodeInfoSchema) });
export type SearchNodesResult = z.infer<typeof searchNodesResultSchema>;

export const getImageFillParamsSchema = z.object({
  nodeId: z.string().min(1),
  target: z.enum(["fills", "strokes"]).default("fills"),
  index: z.number().int().nonnegative().default(0)
});
export type GetImageFillParams = z.infer<typeof getImageFillParamsSchema>;

export const getImageFillResultSchema = z.object({
  nodeId: z.string().min(1),
  imageHash: z.string().min(1),
  mime: z.string().min(1),
  base64: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/)
});
export type GetImageFillResult = z.infer<typeof getImageFillResultSchema>;

export const reactionTriggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ON_CLICK") }),
  z.object({ type: z.literal("ON_DRAG") }),
  z.object({ type: z.literal("MOUSE_DOWN") }),
  z.object({ type: z.literal("MOUSE_UP") }),
  z.object({ type: z.literal("MOUSE_ENTER") }),
  z.object({ type: z.literal("MOUSE_LEAVE") }),
  z.object({ type: z.literal("AFTER_TIMEOUT"), timeout: z.number().positive() })
]);
export type ReactionTriggerInput = z.infer<typeof reactionTriggerSchema>;

export const reactionTransitionSchema = z.object({
  type: z.enum(["DISSOLVE", "SMART_ANIMATE", "MOVE_IN", "MOVE_OUT", "PUSH", "SLIDE_IN", "SLIDE_OUT"]),
  duration: z.number().nonnegative(),
  easing: z.object({ type: z.string().min(1) }).passthrough().optional()
});

export const reactionActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("NODE"),
    destinationId: z.string().min(1),
    navigation: z.enum(["NAVIGATE", "OVERLAY", "SWAP", "SCROLL_TO"]),
    transition: reactionTransitionSchema.nullable().optional()
  }),
  z.object({ type: z.literal("BACK") }),
  z.object({ type: z.literal("CLOSE") }),
  z.object({ type: z.literal("URL"), url: z.string().url() })
]);
export type ReactionActionInput = z.infer<typeof reactionActionSchema>;

export const reactionInputSchema = z.object({
  trigger: reactionTriggerSchema.nullable(),
  actions: z.array(reactionActionSchema).min(1)
});
export type ReactionInput = z.infer<typeof reactionInputSchema>;

export const flowStartingPointSchema = z.object({ nodeId: z.string().min(1), name: z.string() });

export const libraryCollectionSchema = z.object({
  key: z.string().min(1),
  name: z.string(),
  libraryName: z.string()
});
export type LibraryCollectionInfo = z.infer<typeof libraryCollectionSchema>;

export const libraryVariableSchema = z.object({
  key: z.string().min(1),
  name: z.string(),
  resolvedType: z.string()
});
export type LibraryVariableInfo = z.infer<typeof libraryVariableSchema>;

export const manageLibraryParamsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("listCollections") }),
  z.object({ action: z.literal("listVariables"), collectionKey: z.string().min(1) }),
  z.object({
    action: z.literal("import"),
    kind: z.enum(["COMPONENT", "STYLE", "VARIABLE"]),
    key: z.string().min(1)
  })
]);
export type ManageLibraryParams = z.infer<typeof manageLibraryParamsSchema>;

export const importedAssetSchema = z.object({
  kind: z.enum(["COMPONENT", "STYLE", "VARIABLE"]),
  id: z.string().min(1),
  name: z.string()
});
export type ImportedAssetInfo = z.infer<typeof importedAssetSchema>;

export const manageLibraryResultSchema = z.object({
  collections: z.array(libraryCollectionSchema).optional(),
  variables: z.array(libraryVariableSchema).optional(),
  imported: importedAssetSchema.optional()
});
export type ManageLibraryResult = z.infer<typeof manageLibraryResultSchema>;

export const managePrototypeParamsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("getReactions"), nodeId: z.string().min(1) }),
  z.object({ action: z.literal("setReactions"), nodeId: z.string().min(1), reactions: z.array(reactionInputSchema).max(50) }),
  z.object({ action: z.literal("getFlowStartingPoints") }),
  z.object({ action: z.literal("setFlowStartingPoints"), points: z.array(flowStartingPointSchema).max(50) })
]);
export type ManagePrototypeParams = z.infer<typeof managePrototypeParamsSchema>;

export const managePrototypeResultSchema = z.object({
  reactions: z.array(z.unknown()).optional(),
  points: z.array(flowStartingPointSchema).optional(),
  nodeId: z.string().optional()
});
export type ManagePrototypeResult = z.infer<typeof managePrototypeResultSchema>;

export const motionStyleSchema = z.object({
  styleId: z.string().min(1),
  name: z.string(),
  props: z.unknown().optional()
});
export type MotionStyleInfo = z.infer<typeof motionStyleSchema>;

export const figwrightCallParamsSchema = z.object({
  tool: z.string().min(1),
  args: z.record(z.string(), z.unknown()).optional(),
  requestId: z.string().min(1).optional()
});
export type FigwrightCallParams = z.infer<typeof figwrightCallParamsSchema>;

export const figwrightCallResultSchema = z.object({ result: z.unknown() });
export type FigwrightCallResult = z.infer<typeof figwrightCallResultSchema>;

export const manageMotionParamsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("listStyles") }),
  z.object({
    action: z.literal("applyStyle"),
    nodeId: z.string().min(1),
    styleId: z.string().min(1),
    duration: z.number().positive().optional(),
    timelineOffset: z.number().optional(),
    props: z.record(z.string(), z.unknown()).optional()
  }),
  z.object({ action: z.literal("removeStyle"), nodeId: z.string().min(1), appliedStyleId: z.string().min(1) }),
  z.object({ action: z.literal("playhead") })
]);
export type ManageMotionParams = z.infer<typeof manageMotionParamsSchema>;

export const manageMotionResultSchema = z.object({
  styles: z.array(motionStyleSchema).optional(),
  appliedStyleId: z.string().optional(),
  nodeId: z.string().optional(),
  playheadPosition: z.number().nullable().optional()
});
export type ManageMotionResult = z.infer<typeof manageMotionResultSchema>;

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
  requestVariant("setImageFill", setImageFillParamsSchema),
  requestVariant("manageStyles", manageStylesParamsSchema),
  requestVariant("manageVariables", manageVariablesParamsSchema),
  requestVariant("manageComponents", manageComponentsParamsSchema),
  requestVariant("manageAnnotations", manageAnnotationsParamsSchema),
  requestVariant("searchNodes", searchNodesParamsSchema),
  requestVariant("getImageFill", getImageFillParamsSchema),
  requestVariant("managePrototype", managePrototypeParamsSchema),
  requestVariant("manageMotion", manageMotionParamsSchema),
  requestVariant("manageLibrary", manageLibraryParamsSchema),
  requestVariant("figwrightCall", figwrightCallParamsSchema)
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
