import type { AssetRole } from "@figslice/protocol";
import { isIconContainer, isIconNodeType } from "@figslice/protocol/icons";
import { sha256Hex, toBase64 } from "./codec.js";
import { applyPreflightFix, auditPreflight, planPreflightFix, type FixTarget } from "./preflight.js";
import { hasVisibleImageFill, serializeTree } from "./serialize.js";

type UiRequest = {
  reqId: string;
  method: "ping" | "getSelectionMeta" | "preflightAudit" | "preflightFix" | "extractSelection" | "exportNodeAsset";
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

const HEAVY_PAYLOAD_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_NODES = 1500;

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
    assets: WireAsset[];
    pendingAssetIds?: string[];
    pendingRef?: boolean;
    cssFailures?: number;
  };
};

function flattenedSize(tree: unknown, ref: string, assets: readonly WireAsset[]): number {
  return JSON.stringify(tree).length + ref.length + assets.reduce((sum, a) => sum + a.base64.length, 0);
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

  const stats = { cssFailures: 0 };
  const rawTree = await serializeTree(root, stats);
  if (countNodes(rawTree) > maxNodes) {
    return {
      error: {
        code: "NODE_TOO_LARGE",
        message: `Selection exceeds maxNodes (${maxNodes}). Slice a narrower section or component.`
      }
    };
  }

  const refBytes = await root.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
  let refPngBase64 = toBase64(refBytes);

  const assets: WireAsset[] = [];
  if (includeAssets) {
    for (const { node, role } of collectExportables(root)) {
      const bytes =
        role === "svg"
          ? await node.exportAsync({ format: "SVG" })
          : await node.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
      assets.push({
        assetKey: node.id,
        role,
        mime: role === "svg" ? "image/svg+xml" : "image/png",
        base64: toBase64(bytes),
        sha256: sha256Hex(bytes)
      });
    }
  }

  // Over budget, drop the refetchable bytes first. The ref PNG has its own
  // pending flag because an oversized frame cannot be re-requested per asset.
  let pendingAssetIds: string[] | undefined;
  let pendingRef = false;
  if (flattenedSize(rawTree, refPngBase64, assets) > HEAVY_PAYLOAD_BYTES) {
    pendingAssetIds = assets.map((a) => a.assetKey);
    for (const a of assets) a.base64 = "";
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
      assets,
      ...(pendingAssetIds === undefined ? {} : { pendingAssetIds }),
      ...(pendingRef ? { pendingRef } : {}),
      ...(stats.cssFailures > 0 ? { cssFailures: stats.cssFailures } : {})
    }
  };
}

figma.ui.onmessage = async (msg: UiRequest) => {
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
            pluginVersion: "0.1.0"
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
        const out = applyPreflightFix(plan, {
          commitUndo: () => figma.commitUndo(),
          findNode: (id) => asLayoutNode(figma.getNodeById(id))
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
      case "exportNodeAsset": {
        const nodeId = typeof msg.params["nodeId"] === "string" ? msg.params["nodeId"] : "";
        const format = msg.params["format"];
        if (format !== "SVG" && format !== "PNG") {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: "format must be SVG or PNG." } });
          break;
        }
        const found = nodeId === "" ? null : figma.getNodeById(nodeId);
        if (found === null || !isExportable(found)) {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: `Node ${nodeId} cannot be exported.` } });
          break;
        }
        const scale = msg.params["scale"] === 2 ? 2 : 1;
        const bytes =
          format === "PNG"
            ? await found.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } })
            : await found.exportAsync({ format: "SVG" });
        reply({
          ok: true,
          result: {
            assetKey: nodeId,
            mime: format === "SVG" ? "image/svg+xml" : "image/png",
            base64: toBase64(bytes),
            sha256: sha256Hex(bytes)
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
