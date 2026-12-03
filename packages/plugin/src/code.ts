import type { AssetRole } from "@figslice/protocol";
import { isIconContainer, isIconNodeType } from "@figslice/protocol/icons";
import { sha256Hex, toBase64, utf8ByteLength } from "./codec.js";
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
      case "exportNodeAsset": {
        const nodeId = typeof msg.params["nodeId"] === "string" ? msg.params["nodeId"] : "";
        const format = msg.params["format"];
        if (format !== "SVG" && format !== "PNG") {
          reply({ ok: false, error: { code: "INVALID_PARAMS", message: "format must be SVG or PNG." } });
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
              : await found.exportAsync({ format: "SVG" });
          asset = {
            bytes,
            sha256: sha256Hex(bytes),
            mime: format === "SVG" ? "image/svg+xml" : "image/png"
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
