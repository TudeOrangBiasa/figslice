import { applyPreflightFix, auditPreflight, planPreflightFix } from "./preflight.js";
import { serializeTree } from "./serialize.js";

type UiRequest = {
  reqId: string;
  method: "ping" | "getSelectionMeta" | "preflightAudit" | "preflightFix" | "extractSelection" | "exportNodeAsset";
  params: Record<string, unknown>;
};

function chunkedBase64(bytes: Uint8Array): string {
  let s = "";
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

function sha256hex(bytes: Uint8Array): Promise<string> {
  return crypto.subtle.digest("SHA-256", bytes as BufferSource).then((digest) => {
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  });
}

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

function collectExportables(root: SceneNode): Array<SceneNode & ExportMixin> {
  const out: Array<SceneNode & ExportMixin> = [];
  const walk = (node: SceneNode) => {
    if ((node.type === "VECTOR" || node.type === "BOOLEAN_OPERATION") && isExportable(node)) {
      out.push(node);
    }
    if ("children" in node) {
      for (const kid of node.children as SceneNode[]) walk(kid);
    }
  };
  walk(root);
  return out;
}

/** LayoutMixin nodes expose writable layoutMode and itemSpacing; other nodes are skipped. */
function asLayoutNode(found: BaseNode | null): { layoutMode: string; itemSpacing: number } | undefined {
  if (found === null || !("layoutMode" in found) || !("itemSpacing" in found)) return undefined;
  const target = found as BaseNode & { layoutMode: string; itemSpacing: number };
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

type ExtractError = { error: { code: string; message: string } };
type ExtractOk = {
  result: {
    frameName: string;
    viewport: { width: number; height: number };
    scale: 1 | 2;
    rawTree: unknown;
    refPngBase64: string;
    assets: Array<{ assetKey: string; mime: string; base64: string; sha256: string }>;
    pendingAssetIds?: string[];
  };
};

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
  const rawTree = await serializeTree(root);
  if (countNodes(rawTree) > maxNodes) {
    return {
      error: {
        code: "NODE_TOO_LARGE",
        message: `Selection exceeds maxNodes (${maxNodes}). Slice a narrower section or component.`
      }
    };
  }
  const refBytes = await root.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
  const refPngBase64 = chunkedBase64(refBytes);
  const assets: Array<{ assetKey: string; mime: string; base64: string; sha256: string }> = [];
  if (includeAssets) {
    for (const v of collectExportables(root).slice(0, 50)) {
      const bytes = await v.exportAsync({ format: "SVG" });
      assets.push({
        assetKey: v.id,
        mime: "image/svg+xml",
        base64: chunkedBase64(bytes),
        sha256: await sha256hex(bytes)
      });
    }
  }
  const pendingAssetIds: string[] = [];
  const payloadBytes = JSON.stringify(rawTree).length + refPngBase64.length + assets.reduce((s, a) => s + a.base64.length, 0);
  if (payloadBytes > HEAVY_PAYLOAD_BYTES) {
    for (const a of assets) {
      pendingAssetIds.push(a.assetKey);
      a.base64 = "";
    }
  }
  return {
    result: {
      frameName: root.name,
      viewport: { width: root.width, height: root.height },
      scale,
      rawTree,
      refPngBase64,
      assets,
      ...(pendingAssetIds.length > 0 ? { pendingAssetIds } : {})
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
        const maxNodes =
          typeof msg.params["maxNodes"] === "number" &&
          Number.isInteger(msg.params["maxNodes"]) &&
          (msg.params["maxNodes"] as number) > 0
            ? (msg.params["maxNodes"] as number)
            : DEFAULT_MAX_NODES;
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
        const bytes = await found.exportAsync({ format });
        reply({
          ok: true,
          result: {
            assetKey: nodeId,
            mime: format === "SVG" ? "image/svg+xml" : "image/png",
            base64: chunkedBase64(bytes),
            sha256: await sha256hex(bytes)
          }
        });
        break;
      }
      default: {
        reply({ ok: false, error: { code: "INVALID_PARAMS", message: "Unknown method." } });
      }
    }
  } catch (err) {
    reply({ ok: false, error: { code: "RPC_TIMEOUT", message: err instanceof Error ? err.message : "Plugin failure." } });
  }
};

figma.showUI(__html__, { width: 320, height: 200 });
