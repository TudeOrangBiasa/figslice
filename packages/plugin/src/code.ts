import "./vendor/figwright/sandbox/shims.js";
import type {
  ApplyEditResult,
  AssetRole,
  ConnectorEndpointInput,
  EditOp,
  ManageAnnotationsParams,
  ManageComponentsParams,
  ManageLibraryParams,
  ManageMotionParams,
  ManagePrototypeParams,
  ManageStylesParams,
  ManageVariablesParams,
  SearchNodesParams,
  Rgba,
  StyleInfo
} from "@figslice/protocol";
import { isIconContainer, isIconNodeType } from "@figslice/protocol/icons";
import { createSandboxHandlers } from "./vendor/figwright/sandbox/handlers/registry.js";
import type { SandboxHandlers } from "./vendor/figwright/sandbox/dispatcher.js";
import { resumeHostYield } from "./vendor/figwright/sandbox/cooperative.js";
import { fromBase64, sha256Hex, toBase64, utf8ByteLength } from "./codec.js";
import { applyPreflightFix, auditPreflight, planPreflightFix, type FixTarget } from "./preflight.js";
import { hasVisibleImageFill, serializeTree, type SerializableNode } from "./serialize.js";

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

function isExportable(node: BaseNode): node is SceneNode & ExportMixin {
  return "exportAsync" in node && node.exportAsync instanceof Function;
}

function selectionMeta() {
  return figma.currentPage.selection.map((n) => ({
    id: n.id,
    name: n.name,
    type: n.type,
    width: n.width,
    height: n.height,
    childCount: "children" in n ? (n.children as SceneNode[]).length : 0
  }));
}

type Exportable = { node: SceneNode & ExportMixin; role: AssetRole };

/**
 * Collect nodes the sliver needs as binaries. An icon container (group whose
 * children are all vector primitives) exports as ONE svg under the container id,
 * which is the id the pruner keeps after collapsing it.
 */
function collectExportables(root: SceneNode): Exportable[] {
  const out: Exportable[] = [];
  const walk = (node: SceneNode) => {
    if (node.visible === false || ("opacity" in node && node.opacity === 0)) return;
    const kids = "children" in node ? (node.children as readonly SceneNode[]) : undefined;
    const visibleKids = kids?.filter((k) => {
      if (k.visible === false) return false;
      return !("opacity" in k) || k.opacity > 0;
    });
    if (isIconContainer({ type: node.type, children: visibleKids }) && isExportable(node)) {
      out.push({ node, role: "svg" });
      return;
    }
    if (isIconNodeType(node.type) && isExportable(node)) {
      out.push({ node, role: "svg" });
      return;
    }
    // Only a leaf image is a raster asset; a container with an image fill keeps
    // its children, so exporting the whole frame would bake text into pixels.
    if (
      node.type !== "TEXT" &&
      (kids?.length ?? 0) === 0 &&
      "fills" in node &&
      hasVisibleImageFill(node.fills) &&
      isExportable(node)
    ) {
      out.push({ node, role: "image" });
    }
    if (kids !== undefined) for (const kid of kids) walk(kid);
  };
  walk(root);
  return out;
}

/** LayoutMixin nodes expose writable layout fields; other nodes are skipped. */
function asLayoutNode(found: BaseNode | null): FixTarget | undefined {
  if (
    found === null ||
    !("layoutMode" in found) ||
    !("itemSpacing" in found) ||
    !("paddingTop" in found) ||
    !("primaryAxisAlignItems" in found) ||
    !("counterAxisAlignItems" in found) ||
    !("primaryAxisSizingMode" in found) ||
    !("counterAxisSizingMode" in found) ||
    !("layoutWrap" in found)
  ) {
    return undefined;
  }
  const target = found as BaseNode & {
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
  };
  return {
    get layoutMode() {
      return target.layoutMode;
    },
    set layoutMode(v: string) {
      target.layoutMode = v;
    },
    get itemSpacing() {
      return target.itemSpacing;
    },
    set itemSpacing(v: number) {
      target.itemSpacing = v;
    },
    get paddingTop() {
      return target.paddingTop;
    },
    set paddingTop(v: number) {
      target.paddingTop = v;
    },
    get paddingRight() {
      return target.paddingRight;
    },
    set paddingRight(v: number) {
      target.paddingRight = v;
    },
    get paddingBottom() {
      return target.paddingBottom;
    },
    set paddingBottom(v: number) {
      target.paddingBottom = v;
    },
    get paddingLeft() {
      return target.paddingLeft;
    },
    set paddingLeft(v: number) {
      target.paddingLeft = v;
    },
    get primaryAxisAlignItems() {
      return target.primaryAxisAlignItems;
    },
    set primaryAxisAlignItems(v: string) {
      target.primaryAxisAlignItems = v;
    },
    get counterAxisAlignItems() {
      return target.counterAxisAlignItems;
    },
    set counterAxisAlignItems(v: string) {
      target.counterAxisAlignItems = v;
    },
    get primaryAxisSizingMode() {
      return target.primaryAxisSizingMode;
    },
    set primaryAxisSizingMode(v: string) {
      target.primaryAxisSizingMode = v;
    },
    get counterAxisSizingMode() {
      return target.counterAxisSizingMode;
    },
    set counterAxisSizingMode(v: string) {
      target.counterAxisSizingMode = v;
    },
    get layoutWrap() {
      return target.layoutWrap;
    },
    set layoutWrap(v: string) {
      target.layoutWrap = v;
    }
  };
}


/** Writable subset of a Figma node. BaseNode is a union with readonly members. */
type Editable = {
  id: string;
  name?: string;
  visible?: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  opacity?: number;
  cornerRadius?: number;
  fills?: readonly Paint[];
  strokes?: readonly Paint[];
  strokeWeight?: number;
  strokeAlign?: string;
  effects?: readonly Effect[];
  characters?: string;
  fontName?: FontName | symbol;
  fontSize?: number;
  lineHeight?: LineHeight;
  letterSpacing?: LetterSpacing;
  textAlignHorizontal?: string;
  textAutoResize?: string;
  layoutMode?: string;
  itemSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  primaryAxisAlignItems?: string;
  counterAxisAlignItems?: string;
  primaryAxisSizingMode?: string;
  counterAxisSizingMode?: string;
  layoutWrap?: string;
  clipsContent?: boolean;
  resize?: (width: number, height: number) => void;
  remove?: () => void;
};

function toFigmaPaints(fills: readonly { type: "SOLID"; color: Rgba; opacity?: number }[]): Paint[] {
  return fills.map((p) => ({
    type: "SOLID" as const,
    color: { r: p.color.r, g: p.color.g, b: p.color.b },
    opacity: p.opacity ?? p.color.a ?? 1
  }));
}

type WireEffect =
  | {
      type: "DROP_SHADOW" | "INNER_SHADOW";
      color: Rgba;
      offset: { x: number; y: number };
      radius: number;
      spread?: number;
      visible?: boolean;
    }
  | { type: "LAYER_BLUR" | "BACKGROUND_BLUR"; radius: number; visible?: boolean };

function toFigmaEffects(effects: readonly WireEffect[]): Effect[] {
  return effects.map((effect) => {
    if (!("color" in effect)) {
      return { type: effect.type, radius: effect.radius, visible: effect.visible ?? true };
    }
    return {
      type: effect.type,
      color: { r: effect.color.r, g: effect.color.g, b: effect.color.b, a: effect.color.a ?? 1 },
      offset: effect.offset,
      radius: effect.radius,
      spread: effect.spread ?? 0,
      visible: effect.visible ?? true,
      blendMode: "NORMAL"
    };
  }) as Effect[];
}

async function resolveEditable(nodeId: string): Promise<Editable> {
  const found = await figma.getNodeByIdAsync(nodeId);
  if (found === null) throw new Error(`Node ${nodeId} not found.`);
  return found as unknown as Editable;
}

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

function detectImageMime(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp";
  return "application/octet-stream";
}

function pageIdOf(node: BaseNode): string {
  let current: BaseNode | null | undefined = node;
  while (current !== null && current !== undefined) {
    if (current.type === "PAGE") return current.id;
    current = current.parent;
  }
  return figma.currentPage.id;
}

async function createNode(op: Extract<EditOp, { op: "create" }>): Promise<string> {
  const parent =
    op.parentId === undefined ? figma.currentPage : await figma.getNodeByIdAsync(op.parentId);
  if (parent === null || !("appendChild" in parent)) {
    throw new Error(`Parent ${op.parentId ?? "page"} cannot hold children.`);
  }
  let node: SceneNode;
  if (op.kind === "FRAME") node = figma.createFrame();
  else if (op.kind === "RECTANGLE") node = figma.createRectangle();
  else if (op.kind === "ELLIPSE") node = figma.createEllipse();
  else node = figma.createText();

  (parent as BaseNode & ChildrenMixin).appendChild(node);
  const editable = node as Editable;
  editable.x = op.x;
  editable.y = op.y;
  if (op.name !== undefined) node.name = op.name;
  if (op.kind === "TEXT") {
    const text = node as TextNode;
    await figma.loadFontAsync(text.fontName as FontName);
    if (op.characters !== undefined) text.characters = op.characters;
    if (op.fontSize !== undefined) text.fontSize = op.fontSize;
  }
  editable.resize?.(op.width, op.height);
  if (op.fills !== undefined && "fills" in node) {
    (node as Editable).fills = toFigmaPaints(op.fills);
  }
  if (op.cornerRadius !== undefined && "cornerRadius" in node) {
    (node as Editable).cornerRadius = op.cornerRadius;
  }
  return node.id;
}

async function updateNode(op: Extract<EditOp, { op: "update" }>): Promise<string> {
  const node = await resolveEditable(op.nodeId);
  if (op.name !== undefined) node.name = op.name;
  if (op.x !== undefined && "x" in node) node.x = op.x;
  if (op.y !== undefined && "y" in node) node.y = op.y;
  if (op.opacity !== undefined && "opacity" in node) node.opacity = op.opacity;
  if (op.visible !== undefined) node.visible = op.visible;
  if (op.cornerRadius !== undefined && "cornerRadius" in node) node.cornerRadius = op.cornerRadius;
  if (op.fills !== undefined && "fills" in node) node.fills = toFigmaPaints(op.fills);
  if (op.strokes !== undefined && "strokes" in node) node.strokes = toFigmaPaints(op.strokes);
  if (op.strokeWeight !== undefined && "strokeWeight" in node) node.strokeWeight = op.strokeWeight;
  if (op.strokeAlign !== undefined && "strokeAlign" in node) node.strokeAlign = op.strokeAlign;
  if (op.effects !== undefined && "effects" in node) node.effects = toFigmaEffects(op.effects);
  if (op.clipsContent !== undefined && "clipsContent" in node) node.clipsContent = op.clipsContent;

  const isText = "characters" in node;
  if (op.characters !== undefined || op.fontName !== undefined) {
    if (!isText) throw new Error(`Node ${op.nodeId} is not a text node.`);
    const text = node as Editable;
    const requested = op.fontName ?? (typeof text.fontName === "object" ? text.fontName : undefined);
    if (requested !== undefined) await figma.loadFontAsync(requested as FontName);
    if (op.fontName !== undefined) text.fontName = op.fontName;
    if (op.characters !== undefined) text.characters = op.characters;
  }
  if (op.fontSize !== undefined && "fontSize" in node) node.fontSize = op.fontSize;
  if (op.lineHeight !== undefined && "lineHeight" in node) node.lineHeight = op.lineHeight as LineHeight;
  if (op.letterSpacing !== undefined && "letterSpacing" in node) {
    node.letterSpacing = op.letterSpacing as LetterSpacing;
  }
  if (op.textAlignHorizontal !== undefined && "textAlignHorizontal" in node) {
    node.textAlignHorizontal = op.textAlignHorizontal;
  }
  if (op.textAutoResize !== undefined && "textAutoResize" in node) node.textAutoResize = op.textAutoResize;

  if (op.layoutMode !== undefined && "layoutMode" in node) node.layoutMode = op.layoutMode;
  if (op.itemSpacing !== undefined && "itemSpacing" in node) node.itemSpacing = op.itemSpacing;
  if (op.paddingTop !== undefined && "paddingTop" in node) node.paddingTop = op.paddingTop;
  if (op.paddingRight !== undefined && "paddingRight" in node) node.paddingRight = op.paddingRight;
  if (op.paddingBottom !== undefined && "paddingBottom" in node) node.paddingBottom = op.paddingBottom;
  if (op.paddingLeft !== undefined && "paddingLeft" in node) node.paddingLeft = op.paddingLeft;
  if (op.primaryAxisAlignItems !== undefined && "primaryAxisAlignItems" in node) {
    node.primaryAxisAlignItems = op.primaryAxisAlignItems;
  }
  if (op.counterAxisAlignItems !== undefined && "counterAxisAlignItems" in node) {
    node.counterAxisAlignItems = op.counterAxisAlignItems;
  }
  if (op.primaryAxisSizingMode !== undefined && "primaryAxisSizingMode" in node) {
    node.primaryAxisSizingMode = op.primaryAxisSizingMode;
  }
  if (op.counterAxisSizingMode !== undefined && "counterAxisSizingMode" in node) {
    node.counterAxisSizingMode = op.counterAxisSizingMode;
  }
  if (op.layoutWrap !== undefined && "layoutWrap" in node) node.layoutWrap = op.layoutWrap;

  if (op.transform3d !== undefined) {
    if (!("transform3d" in node)) throw new Error(`Node ${op.nodeId} cannot take a 3D transform.`);
    node.transform3d = op.transform3d as Transform3d;
  }
  if (op.transformOrigin !== undefined) {
    if (!("transformOrigin" in node)) throw new Error(`Node ${op.nodeId} has no 3D transform origin.`);
    node.transformOrigin = op.transformOrigin as TransformOrigin;
  }

  if ((op.width !== undefined || op.height !== undefined) && node.resize !== undefined) {
    const width = op.width ?? node.width;
    const height = op.height ?? node.height;
    if (width === undefined || height === undefined) throw new Error(`Node ${op.nodeId} has no size.`);
    node.resize(width, height);
  }
  return node.id;
}

function toFigmaEndpoint(endpoint: ConnectorEndpointInput): ConnectorEndpoint {
  if (endpoint.position !== undefined) {
    return endpoint.endpointNodeId === undefined
      ? { position: endpoint.position }
      : { position: endpoint.position, endpointNodeId: endpoint.endpointNodeId };
  }
  if (endpoint.endpointNodeId === undefined) throw new Error("A connector endpoint needs a node or a position.");
  return { endpointNodeId: endpoint.endpointNodeId, magnet: endpoint.magnet ?? "AUTO" };
}

async function createConnector(op: Extract<EditOp, { op: "connector" }>): Promise<string> {
  if (figma.editorType !== "figjam") {
    throw new Error("Connectors live in FigJam files; this file is not FigJam.");
  }
  const connector = figma.createConnector();
  if (op.name !== undefined) connector.name = op.name;
  connector.connectorStart = toFigmaEndpoint(op.start);
  connector.connectorEnd = toFigmaEndpoint(op.end);
  if (op.lineType !== undefined) connector.connectorLineType = op.lineType;
  if (op.strokeWeight !== undefined) connector.strokeWeight = op.strokeWeight;
  if (op.strokes !== undefined) connector.strokes = toFigmaPaints(op.strokes);
  return connector.id;
}

async function applyEditOps(ops: readonly EditOp[]): Promise<ApplyEditResult> {
  const result: ApplyEditResult = { createdIds: [], updatedIds: [], deletedIds: [] };
  try {
    for (const op of ops) {
      if (op.op === "create") {
        result.createdIds.push(await createNode(op));
        continue;
      }
      if (op.op === "update") {
        result.updatedIds.push(await updateNode(op));
        continue;
      }
      if (op.op === "delete") {
        // Resolve first so a bad id fails before anything is removed.
        const nodes = await Promise.all(op.nodeIds.map((id) => resolveEditable(id)));
        for (const node of nodes) {
          node.remove?.();
          result.deletedIds.push(node.id);
        }
        continue;
      }
      if (op.op === "connector") {
        result.createdIds.push(await createConnector(op));
        continue;
      }
      if (op.op === "move") {
        const nodes = await Promise.all(op.nodeIds.map((id) => resolveEditable(id)));
        for (const node of nodes) {
          if (node.x === undefined || node.y === undefined) throw new Error(`Node ${node.id} cannot move.`);
          node.x += op.dx;
          node.y += op.dy;
          result.updatedIds.push(node.id);
        }
        continue;
      }
      const node = await resolveEditable(op.nodeId);
      if (node.resize === undefined) throw new Error(`Node ${op.nodeId} cannot resize.`);
      node.resize(op.width, op.height);
      result.updatedIds.push(node.id);
    }
  } finally {
    // Partial batches stay one undoable step instead of merging into the next.
    figma.commitUndo();
  }
  return result;
}

const HEAVY_PAYLOAD_BYTES = 8 * 1024 * 1024;
// A whole asset stays inline only while its base64 fits one comfortable frame.
const INLINE_ASSET_BYTES = 6 * 1024 * 1024;
// Larger assets travel in chunks; 8MB of bytes encodes to ~10.7MB of base64.
const CHUNK_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_NODES = 1500;

type CachedAsset = { bytes: Uint8Array; sha256: string; mime: string };
const assetCache = new Map<string, CachedAsset>();

function cacheAsset(key: string, asset: CachedAsset): void {
  if (assetCache.size >= 4) assetCache.clear();
  assetCache.set(key, asset);
}

type RawTree = { children?: readonly RawTree[] };

function countNodes(tree: RawTree): number {
  let n = 1;
  const queue: RawTree[] = [...(tree.children ?? [])];
  while (queue.length > 0) {
    const node = queue.pop() as RawTree | undefined;
    if (node === undefined) continue;
    n += 1;
    queue.push(...(node.children ?? []));
  }
  return n;
}

type WireAsset = { assetKey: string; role: AssetRole; mime: string; base64: string; sha256: string };

type ExtractError = { error: { code: string; message: string } };
type ExtractOk = {
  result: {
    frameId: string;
    frameName: string;
    viewport: { width: number; height: number };
    scale: 1 | 2;
    rawTree: unknown;
    refPngBase64: string;
    refSha256: string;
    assets: WireAsset[];
    pendingAssetIds?: string[];
    pendingRef?: boolean;
    cssFailures?: number;
  };
};

function flattenedSize(tree: unknown, ref: string, assets: readonly WireAsset[]): number {
  // UTF-8, not UTF-16 code units: the frame cap counts bytes.
  return utf8ByteLength(JSON.stringify(tree)) + ref.length + assets.reduce((sum, a) => sum + a.base64.length, 0);
}

async function extractSelection(
  scale: 1 | 2,
  includeAssets: boolean,
  maxNodes: number
): Promise<ExtractOk | ExtractError> {
  const selection = figma.currentPage.selection;
  if (selection.length === 0) {
    return { error: { code: "EMPTY_SELECTION", message: "No node is currently selected in Figma Desktop." } };
  }
  if (selection.length > 1) {
    return { error: { code: "MULTI_SELECTION_UNSUPPORTED", message: "Select a single root frame." } };
  }
  const root = selection[0];
  if (root === undefined || !isExportable(root)) {
    return { error: { code: "INVALID_PARAMS", message: "Selected node cannot be exported." } };
  }

  assetCache.clear();
  const stats = { cssFailures: 0 };
  const rawTree = await serializeTree(root, stats);
  const treeBytes = utf8ByteLength(JSON.stringify(rawTree));
  if (treeBytes > INLINE_ASSET_BYTES) {
    return {
      error: {
        code: "NODE_TOO_LARGE",
        message: `The node tree for "${root.name}" is too large to transfer (${treeBytes} bytes). Slice a smaller frame or hide decorative layers.`
      }
    };
  }
  if (countNodes(rawTree) > maxNodes) {
    return {
      error: {
        code: "NODE_TOO_LARGE",
        message: `Selection exceeds maxNodes (${maxNodes}). Slice a narrower section or component.`
      }
    };
  }

  const refBytes = await root.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
  const refSha256 = sha256Hex(refBytes);
  let pendingRef = refBytes.length > INLINE_ASSET_BYTES;
  let refPngBase64 = pendingRef ? "" : toBase64(refBytes);

  const assets: WireAsset[] = [];
  const pendingAssetIds: string[] = [];
  if (includeAssets) {
    let projected = treeBytes + refPngBase64.length;
    for (const { node, role } of collectExportables(root)) {
      // Stop exporting once the reply would be heavy; the rest is refetched.
      if (projected > HEAVY_PAYLOAD_BYTES) {
        pendingAssetIds.push(node.id);
        continue;
      }
      const bytes =
        role === "svg"
          ? await node.exportAsync({ format: "SVG" })
          : await node.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
      const base64 = bytes.length > INLINE_ASSET_BYTES ? "" : toBase64(bytes);
      if (base64 === "") {
        pendingAssetIds.push(node.id);
        continue;
      }
      assets.push({
        assetKey: node.id,
        role,
        mime: role === "svg" ? "image/svg+xml" : "image/png",
        base64,
        sha256: sha256Hex(bytes)
      });
      projected += base64.length;
    }
  }

  // Over budget, drop the refetchable bytes first. The ref PNG has its own
  // pending flag because an oversized frame cannot be re-requested per asset.
  if (!pendingRef && flattenedSize(rawTree, refPngBase64, assets) > HEAVY_PAYLOAD_BYTES) {
    for (const a of assets) {
      if (!pendingAssetIds.includes(a.assetKey)) pendingAssetIds.push(a.assetKey);
      a.base64 = "";
    }
    if (flattenedSize(rawTree, refPngBase64, assets) > HEAVY_PAYLOAD_BYTES) {
      refPngBase64 = "";
      pendingRef = true;
    }
  }

  return {
    result: {
      frameId: root.id,
      frameName: root.name,
      viewport: { width: root.width, height: root.height },
      scale,
      rawTree,
      refPngBase64,
      refSha256,
      assets,
      ...(pendingAssetIds.length === 0 ? {} : { pendingAssetIds }),
      ...(pendingRef ? { pendingRef } : {}),
      ...(stats.cssFailures > 0 ? { cssFailures: stats.cssFailures } : {})
    }
  };
}

let figwrightHandlers: SandboxHandlers | undefined;

figma.ui.onmessage = async (raw: unknown) => {
  if (resumeHostYield(raw)) return;
  const msg = raw as UiRequest;
  const reply = (body: Record<string, unknown>) => figma.ui.postMessage({ reqId: msg.reqId, ...body });
  try {
    switch (msg.method) {
      case "ping": {
        reply({
          ok: true,
          result: {
            figmaFileName: figma.root.name,
            pageName: figma.currentPage.name,
            selectionCount: figma.currentPage.selection.length,
            pluginVersion: "0.2.0"
          }
        });
        break;
      }
      case "getSelectionMeta": {
        reply({ ok: true, result: selectionMeta() });
        break;
      }
      case "preflightAudit": {
        reply({ ok: true, result: auditPreflight(figma.currentPage.selection) });
        break;
      }
      case "preflightFix": {
        const raw = msg.params["nodeIds"];
        const nodeIds = Array.isArray(raw) && raw.every((v): v is string => typeof v === "string") ? raw : undefined;
        const plan = planPreflightFix(figma.currentPage.selection).filter(
          (s) => nodeIds === undefined || nodeIds.includes(s.nodeId)
        );
        // documentAccess "dynamic-page" makes the sync lookup throw, so resolve
        // every planned node asynchronously before mutating anything.
        const targets = new Map<string, FixTarget>();
        for (const step of plan) {
          const found = asLayoutNode(await figma.getNodeByIdAsync(step.nodeId));
          if (found !== undefined) targets.set(step.nodeId, found);
        }
        const out = applyPreflightFix(plan, {
          commitUndo: () => figma.commitUndo(),
          findNode: (id) => targets.get(id)
        });
        reply({ ok: true, result: out });
        break;
      }
      case "extractSelection": {
        const scale = msg.params["scale"] === 2 ? 2 : 1;
        const includeAssets = msg.params["includeAssets"] !== false;
        const requested = msg.params["maxNodes"];
        const maxNodes =
          typeof requested === "number" && Number.isInteger(requested) && requested > 0 ? requested : DEFAULT_MAX_NODES;
        const out = await extractSelection(scale, includeAssets, maxNodes);
        if ("error" in out) reply({ ok: false, error: out.error });
        else reply({ ok: true, result: out.result });
        break;
      }
      case "applyEdit": {
        const raw = msg.params["ops"];
        if (!Array.isArray(raw) || raw.length === 0) {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: "ops must be a non-empty array." } });
          break;
        }
        const out = await applyEditOps(raw as EditOp[]);
        reply({ ok: true, result: out });
        break;
      }
      case "listPages": {
        reply({
          ok: true,
          result: {
            pages: figma.root.children.map((page) => ({
              id: page.id,
              name: page.name,
              current: page.id === figma.currentPage.id
            })),
            currentPageId: figma.currentPage.id
          }
        });
        break;
      }
      case "createPage": {
        const rawName = msg.params["name"];
        const name = typeof rawName === "string" && rawName !== "" ? rawName : undefined;
        const page = figma.createPage();
        if (name !== undefined) page.name = name;
        figma.currentPage = page;
        reply({ ok: true, result: { pageId: page.id, name: page.name } });
        break;
      }
      case "setCurrentPage": {
        const pageId = typeof msg.params["pageId"] === "string" ? msg.params["pageId"] : "";
        const found = pageId === "" ? null : await figma.getNodeByIdAsync(pageId);
        if (found === null || found.type !== "PAGE") {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: `Page ${pageId} not found.` } });
          break;
        }
        figma.currentPage = found as PageNode;
        reply({ ok: true, result: { pageId: found.id } });
        break;
      }
      case "createImage": {
        const base64 = typeof msg.params["base64"] === "string" ? msg.params["base64"] : "";
        const x = msg.params["x"];
        const y = msg.params["y"];
        const width = msg.params["width"];
        const height = msg.params["height"];
        if (
          base64 === "" ||
          typeof x !== "number" ||
          typeof y !== "number" ||
          typeof width !== "number" ||
          typeof height !== "number" ||
          width <= 0 ||
          height <= 0
        ) {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: "createImage needs base64, x, y, width, height." } });
          break;
        }
        let bytes: Uint8Array;
        try {
          bytes = fromBase64(base64);
        } catch (err) {
          reply({
            ok: false,
            error: { code: "INVALID_PARAMS", message: err instanceof Error ? err.message : "Invalid base64." }
          });
          break;
        }
        const parentId = msg.params["parentId"];
        const parent =
          typeof parentId === "string" && parentId !== ""
            ? await figma.getNodeByIdAsync(parentId)
            : figma.currentPage;
        if (parent === null || !("appendChild" in parent)) {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: `Parent ${String(parentId)} cannot hold children.` } });
          break;
        }
        const image = figma.createImage(bytes);
        const node = figma.createRectangle();
        (parent as BaseNode & ChildrenMixin).appendChild(node);
        node.x = x;
        node.y = y;
        node.resize(width, height);
        const rawName = msg.params["name"];
        if (typeof rawName === "string" && rawName !== "") node.name = rawName;
        const scaleMode = msg.params["scaleMode"];
        node.fills = [
          {
            type: "IMAGE",
            imageHash: image.hash,
            scaleMode:
              scaleMode === "FIT" || scaleMode === "CROP" || scaleMode === "TILE" ? scaleMode : "FILL"
          }
        ];
        const radius = msg.params["cornerRadius"];
        if (typeof radius === "number" && radius >= 0) node.cornerRadius = radius;
        figma.commitUndo();
        reply({ ok: true, result: { nodeId: node.id, imageHash: image.hash } });
        break;
      }
      case "setImageFill": {
        const nodeId = typeof msg.params["nodeId"] === "string" ? msg.params["nodeId"] : "";
        const base64 = typeof msg.params["base64"] === "string" ? msg.params["base64"] : "";
        const node = nodeId === "" ? null : await figma.getNodeByIdAsync(nodeId);
        if (node === null || !("fills" in node)) {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: `Node ${nodeId} cannot take a fill.` } });
          break;
        }
        let bytes: Uint8Array;
        try {
          bytes = fromBase64(base64);
        } catch (err) {
          reply({
            ok: false,
            error: { code: "INVALID_PARAMS", message: err instanceof Error ? err.message : "Invalid base64." }
          });
          break;
        }
        const image = figma.createImage(bytes);
        const scaleMode = msg.params["scaleMode"];
        (node as Editable).fills = [
          {
            type: "IMAGE",
            imageHash: image.hash,
            scaleMode:
              scaleMode === "FIT" || scaleMode === "CROP" || scaleMode === "TILE" ? scaleMode : "FILL"
          }
        ];
        figma.commitUndo();
        reply({ ok: true, result: { nodeId: node.id, imageHash: image.hash } });
        break;
      }
      case "manageStyles": {
        const params = msg.params as unknown as ManageStylesParams;
        if (params.action === "list") {
          const [paint, text, effect] = await Promise.all([
            figma.getLocalPaintStylesAsync(),
            figma.getLocalTextStylesAsync(),
            figma.getLocalEffectStylesAsync()
          ]);
          const styles: StyleInfo[] = [...paint, ...text, ...effect].map((style) => ({
            id: style.id,
            name: style.name,
            type: style.type as StyleInfo["type"]
          }));
          reply({ ok: true, result: { styles } });
          break;
        }
        if (params.action === "create") {
          let styleId: string;
          if (params.type === "PAINT") {
            if (params.paint === undefined) throw new Error("paint payload is required for a PAINT style.");
            const style = figma.createPaintStyle();
            style.name = params.name;
            style.paints = toFigmaPaints(params.paint.paints);
            styleId = style.id;
          } else if (params.type === "TEXT") {
            if (params.text === undefined) throw new Error("text payload is required for a TEXT style.");
            const style = figma.createTextStyle();
            style.name = params.name;
            await figma.loadFontAsync(params.text.fontName);
            style.fontName = params.text.fontName;
            style.fontSize = params.text.fontSize;
            if (params.text.lineHeight !== undefined) style.lineHeight = params.text.lineHeight as LineHeight;
            if (params.text.letterSpacing !== undefined) {
              style.letterSpacing = params.text.letterSpacing as LetterSpacing;
            }
            styleId = style.id;
          } else {
            if (params.effect === undefined) throw new Error("effect payload is required for an EFFECT style.");
            const style = figma.createEffectStyle();
            style.name = params.name;
            style.effects = toFigmaEffects(params.effect.effects);
            styleId = style.id;
          }
          figma.commitUndo();
          reply({ ok: true, result: { styleId } });
          break;
        }
        if (params.action === "apply") {
          const node = await figma.getNodeByIdAsync(params.nodeId);
          if (node === null) throw new Error(`Node ${params.nodeId} not found.`);
          const styleId = params.styleId ?? "";
          if (params.type === "PAINT" && "setFillStyleIdAsync" in node) {
            await (node as unknown as { setFillStyleIdAsync(id: string): Promise<void> }).setFillStyleIdAsync(styleId);
          } else if (params.type === "TEXT" && "setTextStyleIdAsync" in node) {
            await (node as unknown as { setTextStyleIdAsync(id: string): Promise<void> }).setTextStyleIdAsync(styleId);
          } else if (params.type === "EFFECT" && "setEffectStyleIdAsync" in node) {
            await (node as unknown as { setEffectStyleIdAsync(id: string): Promise<void> }).setEffectStyleIdAsync(styleId);
          } else {
            throw new Error(`Node ${params.nodeId} cannot take a ${params.type} style.`);
          }
          figma.commitUndo();
          reply({ ok: true, result: { nodeId: params.nodeId } });
          break;
        }
        const style = await figma.getStyleByIdAsync(params.styleId);
        style?.remove();
        figma.commitUndo();
        reply({ ok: true, result: { styleId: params.styleId } });
        break;
      }
      case "manageVariables": {
        const params = msg.params as unknown as ManageVariablesParams;
        if (params.action === "list") {
          const [collections, variables] = await Promise.all([
            figma.variables.getLocalVariableCollectionsAsync(),
            figma.variables.getLocalVariablesAsync()
          ]);
          reply({
            ok: true,
            result: {
              collections: collections.map((collection) => ({
                id: collection.id,
                name: collection.name,
                modes: collection.modes.map((mode) => ({ modeId: mode.modeId, name: mode.name })),
                defaultModeId: collection.defaultModeId
              })),
              variables: variables.map((variable) => ({
                id: variable.id,
                name: variable.name,
                resolvedType: variable.resolvedType,
                collectionId: variable.variableCollectionId,
                valuesByMode: variable.valuesByMode as Record<string, unknown>
              }))
            }
          });
          break;
        }
        if (params.action === "createCollection") {
          const collection = figma.variables.createVariableCollection(params.name);
          figma.commitUndo();
          reply({ ok: true, result: { collectionId: collection.id, defaultModeId: collection.defaultModeId } });
          break;
        }
        if (params.action === "createVariable") {
          const collection = await figma.variables.getVariableCollectionByIdAsync(params.collectionId);
          if (collection === null) throw new Error(`Collection ${params.collectionId} not found.`);
          const variable = figma.variables.createVariable(params.name, collection, params.resolvedType);
          if (params.value !== undefined) {
            variable.setValueForMode(collection.defaultModeId, params.value as VariableValue);
          }
          figma.commitUndo();
          reply({ ok: true, result: { variableId: variable.id } });
          break;
        }
        if (params.action === "setValue") {
          const variable = await figma.variables.getVariableByIdAsync(params.variableId);
          if (variable === null) throw new Error(`Variable ${params.variableId} not found.`);
          variable.setValueForMode(params.modeId, params.value as VariableValue);
          figma.commitUndo();
          reply({ ok: true, result: { variableId: variable.id, modeId: params.modeId } });
          break;
        }
        if (params.action === "bindNode") {
          const node = await figma.getNodeByIdAsync(params.nodeId);
          if (node === null) throw new Error(`Node ${params.nodeId} not found.`);
          if (!("setBoundVariable" in node)) throw new Error(`Node ${params.nodeId} cannot bind variables.`);
          const variable =
            params.variableId === null ? null : await figma.variables.getVariableByIdAsync(params.variableId);
          if (params.variableId !== null && variable === null) {
            throw new Error(`Variable ${params.variableId} not found.`);
          }
          (node as unknown as { setBoundVariable(field: string, variable: Variable | null): void }).setBoundVariable(
            params.field,
            variable
          );
          figma.commitUndo();
          reply({ ok: true, result: { nodeId: params.nodeId } });
          break;
        }
        const node = await figma.getNodeByIdAsync(params.nodeId);
        if (node === null) throw new Error(`Node ${params.nodeId} not found.`);
        const list = params.target === "fills" ? (node as Editable).fills : (node as Editable).strokes;
        if (!Array.isArray(list)) throw new Error(`Node ${params.nodeId} has no ${params.target}.`);
        const paint = list[params.index];
        if (paint === undefined || paint.type !== "SOLID") {
          throw new Error(`Paint ${params.index} on ${params.nodeId} is not a solid paint.`);
        }
        const variable =
          params.variableId === null ? null : await figma.variables.getVariableByIdAsync(params.variableId);
        if (params.variableId !== null && variable === null) {
          throw new Error(`Variable ${params.variableId} not found.`);
        }
        const bound = figma.variables.setBoundVariableForPaint(paint, "color", variable);
        const next = [...list];
        next[params.index] = bound;
        if (params.target === "fills") (node as Editable).fills = next;
        else (node as Editable).strokes = next;
        figma.commitUndo();
        reply({ ok: true, result: { nodeId: params.nodeId } });
        break;
      }
      case "manageComponents": {
        const params = msg.params as unknown as ManageComponentsParams;
        if (params.action === "list") {
          await figma.loadAllPagesAsync();
          const nodes = figma.root.findAllWithCriteria({ types: ["COMPONENT", "COMPONENT_SET"] });
          const components = nodes
            .filter((node): node is ComponentNode => node.type === "COMPONENT")
            .map((node) => ({
              id: node.id,
              name: node.name,
              pageId: pageIdOf(node),
              ...(node.parent?.type === "COMPONENT_SET" ? { setId: node.parent.id } : {})
            }));
          const sets = nodes
            .filter((node): node is ComponentSetNode => node.type === "COMPONENT_SET")
            .map((node) => ({
              id: node.id,
              name: node.name,
              pageId: pageIdOf(node),
              componentIds: node.children.filter((child) => child.type === "COMPONENT").map((child) => child.id)
            }));
          reply({ ok: true, result: { components, sets } });
          break;
        }
        if (params.action === "create") {
          const component = figma.createComponent();
          if (params.parentId !== undefined) {
            const parent = await figma.getNodeByIdAsync(params.parentId);
            if (parent === null || !("appendChild" in parent)) {
              throw new Error(`Parent ${params.parentId} cannot hold children.`);
            }
            (parent as BaseNode & ChildrenMixin).appendChild(component);
          }
          component.name = params.name;
          component.x = params.x;
          component.y = params.y;
          component.resize(params.width, params.height);
          figma.commitUndo();
          reply({ ok: true, result: { componentId: component.id } });
          break;
        }
        if (params.action === "createFromNode") {
          const node = await figma.getNodeByIdAsync(params.nodeId);
          if (node === null || !("type" in node)) throw new Error(`Node ${params.nodeId} not found.`);
          if (node.type === "INSTANCE") throw new Error("An instance cannot be converted into a component.");
          const component = figma.createComponentFromNode(node as SceneNode);
          figma.commitUndo();
          reply({ ok: true, result: { componentId: component.id } });
          break;
        }
        if (params.action === "createInstance") {
          const component = await figma.getNodeByIdAsync(params.componentId);
          if (component === null || component.type !== "COMPONENT") {
            throw new Error(`Component ${params.componentId} not found.`);
          }
          const instance = (component as ComponentNode).createInstance();
          if (params.parentId !== undefined) {
            const parent = await figma.getNodeByIdAsync(params.parentId);
            if (parent === null || !("appendChild" in parent)) {
              throw new Error(`Parent ${params.parentId} cannot hold children.`);
            }
            (parent as BaseNode & ChildrenMixin).appendChild(instance);
          }
          if (params.x !== undefined) instance.x = params.x;
          if (params.y !== undefined) instance.y = params.y;
          if (params.name !== undefined) instance.name = params.name;
          figma.commitUndo();
          reply({ ok: true, result: { instanceId: instance.id } });
          break;
        }
        if (params.action === "swap") {
          const instance = await figma.getNodeByIdAsync(params.instanceId);
          const component = await figma.getNodeByIdAsync(params.componentId);
          if (instance === null || instance.type !== "INSTANCE") {
            throw new Error(`Instance ${params.instanceId} not found.`);
          }
          if (component === null || component.type !== "COMPONENT") {
            throw new Error(`Component ${params.componentId} not found.`);
          }
          (instance as InstanceNode).swapComponent(component as ComponentNode);
          figma.commitUndo();
          reply({ ok: true, result: { instanceId: instance.id } });
          break;
        }
        if (params.action === "detach") {
          const instance = await figma.getNodeByIdAsync(params.instanceId);
          if (instance === null || instance.type !== "INSTANCE") {
            throw new Error(`Instance ${params.instanceId} not found.`);
          }
          const frame = (instance as InstanceNode).detachInstance();
          figma.commitUndo();
          reply({ ok: true, result: { nodeId: frame.id } });
          break;
        }
        if (params.action === "addProperty") {
          const component = await figma.getNodeByIdAsync(params.componentId);
          if (component === null || component.type !== "COMPONENT") {
            throw new Error(`Component ${params.componentId} not found.`);
          }
          if (params.type === "VARIANT" && typeof params.defaultValue !== "string") {
            throw new Error("A VARIANT property needs a string default value.");
          }
          const propertyId = (component as ComponentNode).addComponentProperty(
            params.name,
            params.type as ComponentPropertyType,
            params.defaultValue
          );
          figma.commitUndo();
          reply({ ok: true, result: { propertyId } });
          break;
        }
        if (params.action === "setProperties") {
          const node = await figma.getNodeByIdAsync(params.nodeId);
          if (node === null || node.type !== "INSTANCE") {
            throw new Error(`Instance ${params.nodeId} not found.`);
          }
          (node as InstanceNode).setProperties(
            params.properties as Record<string, string | boolean | VariableAlias>
          );
          figma.commitUndo();
          reply({ ok: true, result: { nodeId: node.id } });
          break;
        }
        if (params.action === "update") {
          const node = await figma.getNodeByIdAsync(params.nodeId);
          if (node === null) throw new Error(`Node ${params.nodeId} not found.`);
          if (params.name !== undefined) node.name = params.name;
          if (params.description !== undefined) {
            if (!("description" in node)) throw new Error(`Node ${params.nodeId} has no description.`);
            (node as ComponentNode | ComponentSetNode).description = params.description;
          }
          figma.commitUndo();
          reply({ ok: true, result: { nodeId: node.id } });
          break;
        }
        const components = await Promise.all(
          params.componentIds.map(async (id) => {
            const node = await figma.getNodeByIdAsync(id);
            if (node === null || node.type !== "COMPONENT") throw new Error(`Component ${id} not found.`);
            return node as ComponentNode;
          })
        );
        const parent =
          params.parentId === undefined
            ? components[0]?.parent
            : await figma.getNodeByIdAsync(params.parentId);
        if (parent === null || parent === undefined || !("appendChild" in parent)) {
          throw new Error("combineVariants needs a parent that can hold children.");
        }
        const set = figma.combineAsVariants(components, parent as BaseNode & ChildrenMixin);
        if (params.name !== undefined) set.name = params.name;
        figma.commitUndo();
        reply({ ok: true, result: { setId: set.id } });
        break;
      }
      case "manageAnnotations": {
        const params = msg.params as unknown as ManageAnnotationsParams;
        if (params.action === "listCategories") {
          const categories = await figma.annotations.getAnnotationCategoriesAsync();
          reply({
            ok: true,
            result: {
              categories: categories.map((category) => ({
                id: category.id,
                label: category.label,
                color: category.color
              }))
            }
          });
          break;
        }
        if (params.action === "addCategory") {
          const category = await figma.annotations.addAnnotationCategoryAsync({
            label: params.label,
            color: params.color
          });
          figma.commitUndo();
          reply({ ok: true, result: { categoryId: category.id } });
          break;
        }
        const node = await figma.getNodeByIdAsync(params.nodeId);
        if (node === null || !("annotations" in node)) {
          throw new Error(`Node ${params.nodeId} cannot carry annotations.`);
        }
        const target = node as unknown as AnnotationsMixin;
        if (params.action === "get") {
          reply({
            ok: true,
            result: {
              annotations: target.annotations.map((annotation) => ({
                label: annotation.label,
                labelMarkdown: annotation.labelMarkdown,
                categoryId: annotation.categoryId,
                properties: annotation.properties?.map((property) => ({ type: property.type }))
              }))
            }
          });
          break;
        }
        if (params.action === "set") {
          target.annotations = params.annotations.map((annotation) => ({
            ...annotation,
            properties: annotation.properties?.map((type) => ({ type }))
          }));
        } else {
          target.annotations = [];
        }
        figma.commitUndo();
        reply({ ok: true, result: { nodeId: params.nodeId } });
        break;
      }
      case "searchNodes": {
        const params = msg.params as unknown as SearchNodesParams;
        let scope: DocumentNode | PageNode;
        if (params.pageId !== undefined) {
          const page = await figma.getNodeByIdAsync(params.pageId);
          if (page === null || page.type !== "PAGE") throw new Error(`Page ${params.pageId} not found.`);
          scope = page as PageNode;
        } else {
          await figma.loadAllPagesAsync();
          scope = figma.root;
        }
        const found =
          params.types === undefined
            ? scope.findAllWithCriteria({})
            : scope.findAllWithCriteria({ types: params.types as NodeType[] });
        const needle = params.query?.toLowerCase();
        const nodes = found
          .filter((node) => needle === undefined || node.name.toLowerCase().includes(needle))
          .slice(0, params.limit)
          .map((node) => ({ id: node.id, name: node.name, type: node.type, pageId: pageIdOf(node) }));
        reply({ ok: true, result: { nodes } });
        break;
      }
      case "getImageFill": {
        const nodeId = typeof msg.params["nodeId"] === "string" ? msg.params["nodeId"] : "";
        const node = nodeId === "" ? null : await figma.getNodeByIdAsync(nodeId);
        if (node === null) throw new Error(`Node ${nodeId} not found.`);
        const target = msg.params["target"] === "strokes" ? "strokes" : "fills";
        const indexRaw = msg.params["index"];
        const index = typeof indexRaw === "number" && Number.isInteger(indexRaw) && indexRaw >= 0 ? indexRaw : 0;
        const list = target === "fills" ? (node as Editable).fills : (node as Editable).strokes;
        if (!Array.isArray(list)) throw new Error(`Node ${nodeId} has no ${target}.`);
        const paint = list[index];
        if (paint === undefined || paint.type !== "IMAGE") {
          throw new Error(`Paint ${index} on ${nodeId} is not an image fill.`);
        }
        const image = figma.getImageByHash(paint.imageHash);
        if (image === null) throw new Error(`Image ${paint.imageHash} not found.`);
        const bytes = await image.getBytesAsync();
        if (bytes.length > MAX_IMAGE_BYTES) {
          reply({
            ok: false,
            error: {
              code: "NODE_TOO_LARGE",
              message: `Image ${paint.imageHash} is too large to transfer (${bytes.length} bytes).`
            }
          });
          break;
        }
        reply({
          ok: true,
          result: {
            nodeId,
            imageHash: paint.imageHash,
            mime: detectImageMime(bytes),
            base64: toBase64(bytes),
            sha256: sha256Hex(bytes)
          }
        });
        break;
      }
      case "manageLibrary": {
        const params = msg.params as unknown as ManageLibraryParams;
        if (params.action === "listCollections") {
          const collections = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
          reply({
            ok: true,
            result: {
              collections: collections.map((collection) => ({
                key: collection.key,
                name: collection.name,
                libraryName: collection.libraryName
              }))
            }
          });
          break;
        }
        if (params.action === "listVariables") {
          const variables = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(params.collectionKey);
          reply({
            ok: true,
            result: {
              variables: variables.map((variable) => ({
                key: variable.key,
                name: variable.name,
                resolvedType: variable.resolvedType
              }))
            }
          });
          break;
        }
        if (params.kind === "COMPONENT") {
          const component = await figma.importComponentByKeyAsync(params.key);
          reply({ ok: true, result: { imported: { kind: "COMPONENT", id: component.id, name: component.name } } });
          break;
        }
        if (params.kind === "STYLE") {
          const style = await figma.importStyleByKeyAsync(params.key);
          reply({ ok: true, result: { imported: { kind: "STYLE", id: style.id, name: style.name } } });
          break;
        }
        const variable = await figma.variables.importVariableByKeyAsync(params.key);
        reply({ ok: true, result: { imported: { kind: "VARIABLE", id: variable.id, name: variable.name } } });
        break;
      }
      case "figwrightCall": {
        const tool = typeof msg.params["tool"] === "string" ? msg.params["tool"] : "";
        const rawArgs = msg.params["args"];
        const args =
          rawArgs !== null && typeof rawArgs === "object" && !Array.isArray(rawArgs)
            ? (rawArgs as Record<string, unknown>)
            : {};
        const requestId = typeof msg.params["requestId"] === "string" ? msg.params["requestId"] : undefined;
        // JSON transport cannot carry Uint8Array; drop the binary flag so export
        // tools take their base64 branch instead of returning an unserializable one.
        const plainArgs = { ...args };
        delete plainArgs["binary"];
        figwrightHandlers ??= createSandboxHandlers(figma);
        const handler = Object.prototype.hasOwnProperty.call(figwrightHandlers, tool)
          ? figwrightHandlers[tool]
          : undefined;
        if (handler === undefined) throw new Error(`Figwright tool ${tool} is not registered.`);
        const result = await handler(requestId === undefined ? plainArgs : { ...plainArgs, requestId });
        reply({ ok: true, result: { result: result ?? null } });
        break;
      }
      case "managePrototype": {
        const params = msg.params as unknown as ManagePrototypeParams;
        if (params.action === "getFlowStartingPoints") {
          reply({
            ok: true,
            result: {
              points: figma.currentPage.flowStartingPoints.map((point) => ({
                nodeId: point.nodeId,
                name: point.name
              }))
            }
          });
          break;
        }
        if (params.action === "setFlowStartingPoints") {
          figma.currentPage.flowStartingPoints = params.points.map((point) => ({
            nodeId: point.nodeId,
            name: point.name
          }));
          figma.commitUndo();
          reply({ ok: true, result: { points: params.points } });
          break;
        }
        const node = await figma.getNodeByIdAsync(params.nodeId);
        if (node === null) throw new Error(`Node ${params.nodeId} not found.`);
        if (params.action === "getReactions") {
          if (!("reactions" in node)) throw new Error(`Node ${params.nodeId} has no prototype reactions.`);
          reply({ ok: true, result: { reactions: (node as ReactionMixin).reactions } });
          break;
        }
        if (!("setReactionsAsync" in node)) throw new Error(`Node ${params.nodeId} cannot hold reactions.`);
        const reactions = params.reactions.map((reaction) => ({
          trigger: reaction.trigger === null ? null : (reaction.trigger as Trigger),
          actions: reaction.actions.map((action) => {
            if (action.type === "NODE") {
              return {
                type: "NODE",
                destinationId: action.destinationId,
                navigation: action.navigation,
                transition:
                  action.transition === undefined || action.transition === null
                    ? null
                    : {
                        type: action.transition.type,
                        duration: action.transition.duration,
                        easing: action.transition.easing
                      }
              } as Action;
            }
            return action as Action;
          })
        })) as Reaction[];
        await (node as unknown as ReactionMixin).setReactionsAsync(reactions);
        figma.commitUndo();
        reply({ ok: true, result: { nodeId: params.nodeId } });
        break;
      }
      case "manageMotion": {
        const params = msg.params as unknown as ManageMotionParams;
        if (params.action === "listStyles") {
          const styles = figma.motion.figmaAnimationStyles();
          reply({
            ok: true,
            result: {
              styles: styles.map((style) => ({ styleId: style.styleId, name: style.name, props: style.props }))
            }
          });
          break;
        }
        if (params.action === "playhead") {
          reply({ ok: true, result: { playheadPosition: figma.motion.playheadPosition ?? null } });
          break;
        }
        const node = await figma.getNodeByIdAsync(params.nodeId);
        if (node === null) throw new Error(`Node ${params.nodeId} not found.`);
        if (params.action === "removeStyle") {
          if (!("removeAnimationStyle" in node)) throw new Error(`Node ${params.nodeId} has no motion styles.`);
          (node as unknown as MotionNodeMixin).removeAnimationStyle(params.appliedStyleId);
          figma.commitUndo();
          reply({ ok: true, result: { nodeId: params.nodeId } });
          break;
        }
        if (!("applyAnimationStyle" in node)) throw new Error(`Node ${params.nodeId} cannot take a motion style.`);
        const configuration =
          params.duration === undefined && params.timelineOffset === undefined && params.props === undefined
            ? undefined
            : {
                ...(params.duration === undefined ? {} : { duration: params.duration }),
                ...(params.timelineOffset === undefined ? {} : { timelineOffset: params.timelineOffset }),
                ...(params.props === undefined ? {} : { props: params.props })
              };
        const appliedStyleId = (node as unknown as MotionNodeMixin).applyAnimationStyle(
          params.styleId,
          configuration as AnimationStyleConfiguration | undefined
        );
        figma.commitUndo();
        reply({ ok: true, result: { appliedStyleId } });
        break;
      }
      case "readNode": {
        const nodeId = typeof msg.params["nodeId"] === "string" ? msg.params["nodeId"] : "";
        const found = nodeId === "" ? null : await figma.getNodeByIdAsync(nodeId);
        if (found === null) {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: `Node ${nodeId} not found.` } });
          break;
        }
        const requested = msg.params["maxNodes"];
        const maxNodes =
          typeof requested === "number" && Number.isInteger(requested) && requested > 0 ? requested : DEFAULT_MAX_NODES;
        const stats = { cssFailures: 0 };
        const tree = await serializeTree(found as unknown as SerializableNode, stats);
        if (countNodes(tree) > maxNodes) {
          reply({ ok: false, error: { code: "NODE_TOO_LARGE", message: `Node ${nodeId} exceeds maxNodes (${maxNodes}).` } });
          break;
        }
        reply({
          ok: true,
          result: { tree, ...(stats.cssFailures > 0 ? { cssFailures: stats.cssFailures } : {}) }
        });
        break;
      }
      case "exportNodeAsset": {
        const nodeId = typeof msg.params["nodeId"] === "string" ? msg.params["nodeId"] : "";
        const format = msg.params["format"];
        if (format !== "SVG" && format !== "PNG" && format !== "PDF") {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: "format must be SVG, PNG, or PDF." } });
          break;
        }
        const found = nodeId === "" ? null : await figma.getNodeByIdAsync(nodeId);
        if (found === null || !isExportable(found)) {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: `Node ${nodeId} cannot be exported.` } });
          break;
        }
        const scale = msg.params["scale"] === 2 ? 2 : 1;
        const key = `${nodeId}|${format}|${scale}`;
        let asset = assetCache.get(key);
        if (asset === undefined) {
          const bytes =
            format === "PNG"
              ? await found.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } })
              : format === "PDF"
                ? await found.exportAsync({ format: "PDF" })
                : await found.exportAsync({ format: "SVG" });
          asset = {
            bytes,
            sha256: sha256Hex(bytes),
            mime: format === "SVG" ? "image/svg+xml" : format === "PDF" ? "application/pdf" : "image/png"
          };
          cacheAsset(key, asset);
        }
        const offsetRaw = msg.params["offset"];
        const offset =
          typeof offsetRaw === "number" && Number.isInteger(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0;
        if (offset >= asset.bytes.length) {
          reply({
            ok: false,
            error: { code: "INVALID_PARAMS", message: `offset ${offset} is past the end of node ${nodeId}.` }
          });
          break;
        }
        const maxRaw = msg.params["maxBytes"];
        const maxBytes =
          typeof maxRaw === "number" && Number.isInteger(maxRaw) && maxRaw > 0
            ? Math.min(maxRaw, CHUNK_BYTES)
            : CHUNK_BYTES;
        const slice = asset.bytes.subarray(offset, offset + maxBytes);
        const nextOffset = offset + slice.length < asset.bytes.length ? offset + slice.length : undefined;
        if (nextOffset === undefined) assetCache.delete(key);
        reply({
          ok: true,
          result: {
            assetKey: nodeId,
            mime: asset.mime,
            base64: toBase64(slice),
            sha256: asset.sha256,
            ...(nextOffset === undefined ? {} : { nextOffset })
          }
        });
        break;
      }
      default: {
        reply({ ok: false, error: { code: "INVALID_PARAMS", message: "Unknown method." } });
      }
    }
  } catch (err) {
    reply({
      ok: false,
      error: { code: "PLUGIN_ERROR", message: err instanceof Error ? err.message : "Plugin failure." }
    });
  }
};

figma.showUI(__html__, { width: 320, height: 200 });
