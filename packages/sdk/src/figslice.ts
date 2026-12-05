import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Bridge, BridgeClient } from "@figslice/bridge";
import {
  extractSelectionResultSchema,
  exportNodeAssetResultSchema,
  figwrightCallResultSchema,
  preflightAuditResultSchema,
  preflightFixResultSchema,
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
  searchNodesResultSchema,
  serializedNodeSchema,
  setCurrentPageResultSchema,
  setImageFillResultSchema,
  verifyReportSchema,
  type ApplyEditResult,
  type CreateImageParams,
  type CreateImageResult,
  type CreatePageResult,
  type EditOp,
  type FigwrightCallParams,
  type FigwrightCallResult,
  type ImageScaleMode,
  type ListPagesResult,
  type ManageAnnotationsParams,
  type ManageAnnotationsResult,
  type ManageComponentsParams,
  type ManageLibraryParams,
  type ManageLibraryResult,
  type ManageMotionParams,
  type ManageMotionResult,
  type ManagePrototypeParams,
  type ManagePrototypeResult,
  type ManageComponentsResult,
  type ManageStylesParams,
  type ManageStylesResult,
  type ManageVariablesParams,
  type ManageVariablesResult,
  type ReadNodeResult,
  type SearchNodesParams,
  type SearchNodesResult,
  type ErrorCode,
  type PreflightAuditResult,
  type PreflightFixResult,
  type PrunedDesignSpec,
  type RpcMethod
} from "@figslice/protocol";
import {
  attachAssets,
  attachTokens,
  collectAssetNodes,
  dedupeAssets,
  pruneTree,
  writeAssets,
  type AssetInput,
  type TokenTable
} from "@figslice/pruner";
import { captureAndExtract, diffPngs, ensureChromium, score, styleDiff } from "@figslice/verify";
import { figwrightTools as figwrightToolsNative } from "./figwright-native.js";
import { SERVER_ONLY_TOOLS, callServerTool } from "./figwright-server.js";
import type {
  ExtractOptions,
  ExtractResult,
  FigSliceOptions,
  VerifyOptions,
  VerifyResult
} from "./types.js";

export type FigSlice = {
  client: BridgeClient;
  preflight(): Promise<PreflightAuditResult>;
  preflightFix(nodeIds?: string[]): Promise<PreflightFixResult>;
  extractSelection(opts: ExtractOptions): Promise<ExtractResult>;
  applyEdit(ops: EditOp[]): Promise<ApplyEditResult>;
  readNode(nodeId: string, maxNodes?: number): Promise<ReadNodeResult>;
  listPages(): Promise<ListPagesResult>;
  createPage(name?: string): Promise<CreatePageResult>;
  setCurrentPage(pageId: string): Promise<{ pageId: string }>;
  createImage(opts: CreateImageParams): Promise<CreateImageResult>;
  manageStyles(params: ManageStylesParams): Promise<ManageStylesResult>;
  manageVariables(params: ManageVariablesParams): Promise<ManageVariablesResult>;
  manageComponents(params: ManageComponentsParams): Promise<ManageComponentsResult>;
  manageAnnotations(params: ManageAnnotationsParams): Promise<ManageAnnotationsResult>;
  managePrototype(params: ManagePrototypeParams): Promise<ManagePrototypeResult>;
  manageLibrary(params: ManageLibraryParams): Promise<ManageLibraryResult>;
  manageMotion(params: ManageMotionParams): Promise<ManageMotionResult>;
  searchNodes(params: SearchNodesParams): Promise<SearchNodesResult>;
  getImageFill(nodeId: string, target?: "fills" | "strokes", index?: number): Promise<{ imageHash: string; mime: string; bytes: Buffer; sha256: string }>;
  exportNode(nodeId: string, format: "SVG" | "PNG" | "PDF", scale?: 1 | 2): Promise<{ bytes: Buffer; mime: string; sha256: string }>;
  figwrightCall(params: FigwrightCallParams): Promise<FigwrightCallResult>;
  figwrightTools(): ReturnType<typeof figwrightToolsNative>;
  setImageFill(nodeId: string, base64: string, scaleMode?: ImageScaleMode): Promise<{ nodeId: string; imageHash: string }>;
  verify(opts: VerifyOptions): Promise<VerifyResult>;
};

function codedError(code: ErrorCode, message: string): Error & { code: ErrorCode } {
  const err = new Error(`${code}: ${message}`) as Error & { code: ErrorCode };
  err.code = code;
  return err;
}

function assertChecksum(label: string, bytes: Buffer, expected: string): void {
  if (createHash("sha256").update(bytes).digest("hex") !== expected) {
    throw codedError("PLUGIN_ERROR", `${label} failed its SHA-256 check in transit.`);
  }
}

/** Fetch an asset in chunks; the plugin caps each frame well under the WS limit. */
async function fetchAssetBytes(
  client: BridgeClient,
  nodeId: string,
  format: "SVG" | "PNG" | "PDF",
  scale?: 1 | 2
): Promise<{ bytes: Buffer; sha256: string; mime: string }> {
  const chunks: Buffer[] = [];
  let offset = 0;
  let sha256 = "";
  let mime = "";
  for (;;) {
    const got = exportNodeAssetResultSchema.parse(
      await client.call("exportNodeAsset", {
        nodeId,
        format,
        ...(scale === undefined ? {} : { scale }),
        ...(offset === 0 ? {} : { offset })
      })
    );
    sha256 = got.sha256;
    mime = got.mime;
    chunks.push(Buffer.from(got.base64, "base64"));
    if (got.nextOffset === undefined) break;
    if (got.nextOffset <= offset) {
      throw codedError("PLUGIN_ERROR", `Asset ${nodeId} chunk transfer stalled.`);
    }
    offset = got.nextOffset;
  }
  const bytes = Buffer.concat(chunks);
  assertChecksum(`Asset ${nodeId}`, bytes, sha256);
  return { bytes, sha256, mime };
}

function slugify(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug === "" ? "asset" : slug;
}

export async function createFigSlice(options: FigSliceOptions = {}): Promise<FigSlice> {
  const port = options.port ?? Number(process.env["FIGSLICE_PORT"] ?? 3891);
  const token = options.token ?? process.env["FIGSLICE_TOKEN"] ?? "";
  const client = new BridgeClient({ port, token });

  async function call<T>(method: RpcMethod, params: Record<string, unknown>, parse: (raw: unknown) => T): Promise<T> {
    return parse(await client.call(method, params));
  }

  return {
    client,
    preflight: () => call("preflightAudit", {}, (raw) => preflightAuditResultSchema.parse(raw)),
    preflightFix: (nodeIds?: string[]) =>
      call("preflightFix", nodeIds === undefined ? {} : { nodeIds }, (raw) => preflightFixResultSchema.parse(raw)),
    extractSelection: (opts) => extractImpl(client, opts),
    applyEdit: (ops) => call("applyEdit", { ops }, (raw) => applyEditResultSchema.parse(raw)),
    readNode: (nodeId, maxNodes) =>
      call("readNode", maxNodes === undefined ? { nodeId } : { nodeId, maxNodes }, (raw) =>
        readNodeResultSchema.parse(raw)
      ),
    listPages: () => call("listPages", {}, (raw) => listPagesResultSchema.parse(raw)),
    createPage: (name) =>
      call("createPage", name === undefined ? {} : { name }, (raw) => createPageResultSchema.parse(raw)),
    setCurrentPage: (pageId) =>
      call("setCurrentPage", { pageId }, (raw) => setCurrentPageResultSchema.parse(raw)),
    createImage: (opts) => call("createImage", { ...opts }, (raw) => createImageResultSchema.parse(raw)),
    manageStyles: (params) => call("manageStyles", { ...params }, (raw) => manageStylesResultSchema.parse(raw)),
    manageVariables: (params) =>
      call("manageVariables", { ...params }, (raw) => manageVariablesResultSchema.parse(raw)),
    manageComponents: (params) =>
      call("manageComponents", { ...params }, (raw) => manageComponentsResultSchema.parse(raw)),
    manageAnnotations: (params) =>
      call("manageAnnotations", { ...params }, (raw) => manageAnnotationsResultSchema.parse(raw)),
    managePrototype: (params) =>
      call("managePrototype", { ...params }, (raw) => managePrototypeResultSchema.parse(raw)),
    manageLibrary: (params) => call("manageLibrary", { ...params }, (raw) => manageLibraryResultSchema.parse(raw)),
    manageMotion: (params) => call("manageMotion", { ...params }, (raw) => manageMotionResultSchema.parse(raw)),
    searchNodes: (params) => call("searchNodes", { ...params }, (raw) => searchNodesResultSchema.parse(raw)),
    getImageFill: async (nodeId, target, index) => {
      const raw = await client.call("getImageFill", {
        nodeId,
        ...(target === undefined ? {} : { target }),
        ...(index === undefined ? {} : { index })
      });
      const parsed = getImageFillResultSchema.parse(raw);
      const bytes = Buffer.from(parsed.base64, "base64");
      assertChecksum("image fill", bytes, parsed.sha256);
      return { imageHash: parsed.imageHash, mime: parsed.mime, bytes, sha256: parsed.sha256 };
    },
    figwrightCall: async (params) => {
      if (params.tool in SERVER_ONLY_TOOLS) {
        const result = await callServerTool(params.tool, params.args, async (tool, args) => {
          const plain =
            args !== null && typeof args === "object" && !Array.isArray(args)
              ? (args as Record<string, unknown>)
              : {};
          const reply = await client.call("figwrightCall", { tool, args: plain });
          return figwrightCallResultSchema.parse(reply).result;
        });
        return { result };
      }
      return call("figwrightCall", { ...params }, (raw) => figwrightCallResultSchema.parse(raw));
    },
    figwrightTools: () => figwrightToolsNative(),
    exportNode: async (nodeId, format, scale) => {
      const asset = await fetchAssetBytes(client, nodeId, format, scale);
      return { bytes: asset.bytes, mime: asset.mime, sha256: asset.sha256 };
    },
    setImageFill: (nodeId, base64, scaleMode) =>
      call(
        "setImageFill",
        { nodeId, base64, ...(scaleMode === undefined ? {} : { scaleMode }) },
        (raw) => setImageFillResultSchema.parse(raw)
      ),
    verify: (opts) => verifyImpl(opts)
  };
}

async function extractImpl(client: BridgeClient, opts: ExtractOptions): Promise<ExtractResult> {
  const scale = opts.scale ?? 1;
  const includeAssets = opts.includeAssets ?? true;
  const raw = await client.call("extractSelection", { scale, includeAssets });
  let parsed: ReturnType<typeof extractSelectionResultSchema.parse>;
  try {
    parsed = extractSelectionResultSchema.parse(raw);
  } catch {
    throw codedError(
      "PLUGIN_ERROR",
      "Figma plugin replied in an older protocol. Re-run Figma → Plugins → Development → FigSlice."
    );
  }
  const tree = serializedNodeSchema.safeParse(parsed.rawTree);
  if (!tree.success) {
    throw codedError("INVALID_PARAMS", "Plugin returned a malformed node tree.");
  }
  const root = pruneTree(tree.data);
  if (opts.tokenTables !== undefined) attachTokens(root, opts.tokenTables);

  const inlineByKey = new Map(parsed.assets.map((a) => [a.assetKey, a]));
  const pending = new Set(parsed.pendingAssetIds ?? []);
  const fetched: AssetInput[] = [];
  for (const node of collectAssetNodes(root)) {
    // Pending wins even when an inline stub is present: a stripped base64
    // field would otherwise decode to an empty file on disk.
    if (pending.has(node.id)) {
      const got = await fetchAssetBytes(
        client,
        node.id,
        node.role === "svg" ? "SVG" : "PNG",
        node.role === "image" ? parsed.scale : undefined
      );
      fetched.push({ key: node.id, slug: slugify(node.name), ext: node.ext, base64: got.bytes.toString("base64") });
      continue;
    }
    const inline = inlineByKey.get(node.id);
    if (inline !== undefined && inline.base64 !== "") {
      assertChecksum(`Asset ${node.id}`, Buffer.from(inline.base64, "base64"), inline.sha256);
      fetched.push({ key: node.id, slug: slugify(node.name), ext: node.ext, base64: inline.base64 });
    }
  }
  const deduped = dedupeAssets(fetched);
  await mkdir(opts.outDir, { recursive: true });
  const written = await writeAssets(opts.outDir, deduped);
  attachAssets(
    root,
    new Map(deduped.records.map((r) => [r.key, r.path]))
  );

  const spec: PrunedDesignSpec = {
    schemaVersion: "1.0",
    extractedAt: new Date().toISOString(),
    frameName: parsed.frameName,
    scale: parsed.scale,
    viewport: parsed.viewport,
    assets: deduped.records.map((r) => ({
      hash: r.hash,
      path: r.path,
      type: (r.path.endsWith(".svg") ? "svg" : r.path.endsWith(".webp") ? "webp" : "png") as "svg" | "png" | "webp"
    })),
    root
  };
  const checked = prunedDesignSpecSchema.parse(spec);
  const specPath = join(opts.outDir, "spec.json");
  await writeFile(specPath, JSON.stringify(checked, null, 2));
  const refBytes =
    parsed.pendingRef === true
      ? await fetchAssetBytes(client, parsed.frameId, "PNG", parsed.scale)
      : { bytes: Buffer.from(parsed.refPngBase64, "base64"), sha256: parsed.refSha256 };
  if (refBytes.sha256 !== parsed.refSha256) {
    throw codedError("PLUGIN_ERROR", "ref.png changed between extract and refetch.");
  }
  assertChecksum("ref.png", refBytes.bytes, parsed.refSha256);
  const refPath = join(opts.outDir, "ref.png");
  await writeFile(refPath, refBytes.bytes);
  return { specPath, refPath, assetPaths: written, root, cssFailures: parsed.cssFailures ?? 0 };
}

async function verifyImpl(opts: VerifyOptions): Promise<VerifyResult> {
  if ((opts.url === undefined) === (opts.html === undefined)) {
    throw codedError("INVALID_PARAMS", "verify needs exactly one of url or html.");
  }
  const specRaw: unknown = JSON.parse(await readFile(join(opts.specDir, "spec.json"), "utf8"));
  const spec = prunedDesignSpecSchema.parse(specRaw);
  let refBuf: Buffer;
  try {
    refBuf = await readFile(join(opts.specDir, "ref.png"));
  } catch {
    throw codedError("INVALID_PARAMS", `No ref.png in ${opts.specDir}; run extract first.`);
  }
  const source = opts.html !== undefined ? { html: opts.html } : { url: opts.url as string };
  const render = await captureAndExtract(source, { viewport: spec.viewport, scale: spec.scale }, opts.selector);
  const visual = diffPngs(refBuf, render.buffer);
  const tables: TokenTable[] = opts.tokenTables ?? [];
  const styled = styleDiff(spec.root, render.dom, tables);
  const passRate = styled.stats.total === 0 ? 1 : styled.stats.passes / styled.stats.total;
  const s = score({
    ssim: visual.ssim,
    pixelDiffRatio: visual.pixelDiffRatio,
    stylePassRate: passRate,
    avgDeltaE: styled.stats.avgDeltaE,
    highSeverityDrifts: styled.stats.highSeverityDrifts,
    threshold: opts.threshold
  });
  const report = verifyReportSchema.parse({
    status: s.status,
    dfs: s.dfs,
    metrics: {
      ssim: visual.ssim,
      pixelDiffRatio: visual.pixelDiffRatio,
      colorDeltaEAvg: styled.stats.avgDeltaE,
      highSeverityDrifts: styled.stats.highSeverityDrifts
    },
    strategy: s.strategy,
    artifacts: {
      refPng: opts.artifacts.refPng,
      implPng: opts.artifacts.implPng,
      heatmapPng: opts.artifacts.heatmapPng,
      cropPairs: opts.artifacts.cropPairs
    },
    drifts: styled.drifts
  });
  return { report, heatmap: visual.heatmap, crops: visual.cropPairs, implPng: render.buffer };
}

/** Start a loopback relay for SDK and CLI callers. Token stays in memory. */
export async function serveBridge(options: { port?: number } = {}): Promise<{
  bridge: Bridge;
  token: string;
  port: number;
  stop: () => Promise<void>;
}> {
  const bridge = new Bridge({ port: options.port });
  await bridge.start();
  return { bridge, token: bridge.token, port: bridge.actualPort, stop: () => bridge.stop() };
}

export { ensureChromium };
export type { TokenTable };
