import { createInterface } from "node:readline";
import { createContext, runInContext } from "node:vm";
import * as sdk from "@figslice/sdk";
import { log } from "./output.js";

export const MCP_VERSION = "0.1.0";
export const MCP_PROTOCOL_VERSION = "2024-11-05";
export const RUN_TIMEOUT_MS = 30000;

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

type ToolResult = { ok: true; result: unknown } | { ok: false; error: string };

const INSPECT_SDK = {
  name: "inspect_sdk",
  description: "Describe the FigSlice Code-Mode TypeScript SDK: functions, options, and one extract-to-verify example.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  surface: {
    createFigSlice: "(options?: { port?: number; token?: string }) => { client, preflight, preflightFix, extractSelection, applyEdit, verify }",
    preflight: "() => { clean, issues: [{ nodeId, nodeName, rule, suggestion }] }",
    "preflightFix?": "(nodeIds?: string[]) => { fixedCount, skippedIds }",
    extractSelection: "(opts: { outDir, scale?: 1|2, includeAssets?, tokenTables? }) => { specPath, refPath, assetPaths, root, cssFailures }",
    applyEdit: "(ops: Array<{ op: 'create'|'update'|'move'|'resize'|'delete', ... }>) => { createdIds, updatedIds, deletedIds }  // update covers text/fonts, strokes, effects, auto-layout",
    readNode: "(nodeId: string, maxNodes?: number) => { tree, cssFailures? }  // raw serialized subtree, no pruning",
    listPages: "() => { pages: [{ id, name, current }], currentPageId }",
    createPage: "(name?: string) => { pageId, name }  // creates and switches",
    setCurrentPage: "(pageId: string) => { pageId }",
    createImage: "(opts: { base64, x, y, width, height, parentId?, name?, scaleMode?, cornerRadius? }) => { nodeId, imageHash }",
    setImageFill: "(nodeId: string, base64: string, scaleMode?: 'FILL'|'FIT'|'CROP'|'TILE') => { nodeId, imageHash }",
    manageStyles: "(params: { action: 'list'|'create'|'apply'|'delete', ... }) => { styles?, styleId?, nodeId? }",
    manageVariables: "(params: { action: 'list'|'createCollection'|'createVariable'|'setValue'|'bindNode'|'bindPaint', ... }) => { collections?, variables?, ... }",
    manageComponents: "(params: { action: 'list'|'create'|'createFromNode'|'createInstance'|'swap'|'detach'|'addProperty'|'setProperties'|'update'|'combineVariants', ... }) => { components?, sets?, componentId?, instanceId?, ... }",
    manageAnnotations: "(params: { action: 'listCategories'|'addCategory'|'get'|'set'|'clear', ... }) => { categories?, annotations?, ... }",
    searchNodes: "(params: { query?, types?, pageId?, limit? }) => { nodes: [{ id, name, type, pageId }] }",
    getImageFill: "(nodeId, target?: 'fills'|'strokes', index?: number) => { imageHash, mime, bytes, sha256 }  // original bytes",
    exportNode: "(nodeId, format: 'SVG'|'PNG'|'PDF', scale?: 1|2) => { bytes, mime, sha256 }",
    managePrototype: "(params: { action: 'getReactions'|'setReactions'|'getFlowStartingPoints'|'setFlowStartingPoints', ... }) => { reactions?, points?, nodeId? }",
    manageMotion: "(params: { action: 'listStyles'|'applyStyle'|'removeStyle'|'playhead', ... }) => { styles?, appliedStyleId?, playheadPosition? }",
    manageLibrary: "(params: { action: 'listCollections'|'listVariables'|'import', ... }) => { collections?, variables?, imported? }",
    verify: "(opts: { specDir, url?, html?, selector?, threshold?, tokenTables?, artifacts }) => { report, heatmap, crops, implPng }",
    ensureChromium: "() => Promise<string>",
    figwrightCall: "(params: { tool, args?, requestId? }) => { result }  // native Figwright handler over the bridge",
    figwrightTools: "() => Array<{ name, description, kind, inputSchema }>  // full 147-tool catalog, loaded on demand",
    figwright: {
      tools: "() => Array<{ name, description, kind, inputSchema }>  // native catalog; no sidecar needed",
      call: "(name: string, args?: object) => Promise<{ content, isError? }>  // native handler, MCP-shaped result",
      sidecar: "sdk.createFigwrightToolkit() remains available for the optional Figwright MCP proxy."
    },
    example: [
      "const fs = await createFigSlice({ port: 3891 });",
      "await fs.preflight();",
      "await fs.extractSelection({ outDir: '.figslice/current' });",
      "const { report } = await fs.verify({ specDir: '.figslice/current', url: 'http://localhost:3000/card', selector: '[data-testid=\"card\"]', tokenTables: [] });"
    ]
  }
} as const;

/**
 * Execute agent JavaScript with exactly one capability: the FigSlice SDK.
 * No require, no process, no network, no timers. A 30 s wall clock bounds
 * every run; hostile scripts fail closed with an error, never with access.
 */
export async function runScript(source: string): Promise<ToolResult> {
  const logs: string[] = [];
  try {
    // Native handlers first: the 147-tool catalog no longer needs a sidecar.
    const figwright = Object.freeze({
      tools: () => sdk.figwrightTools(),
      call: async (name: string, args?: Record<string, unknown>) => {
        const fs = await sdk.createFigSlice();
        const result = await fs.figwrightCall({ tool: name, args });
        return { content: [{ type: "text", text: JSON.stringify(result.result) }], isError: false };
      }
    });
    const context = createContext({
      sdk: Object.freeze({ ...sdk }),
      figwright,
      console: Object.freeze({
        log: (...args: unknown[]) => {
          logs.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a) ?? String(a))).join(" "));
        }
      })
    });
    const raw = runInContext(`"use strict";\n${source}`, context, {
      timeout: RUN_TIMEOUT_MS,
      displayErrors: true
    });
    const value = raw !== null && typeof raw === "object" && "then" in raw ? await withTimeout(raw as Promise<unknown>) : raw;
    const result = JSON.parse(JSON.stringify(value === undefined ? null : value)) as unknown;
    return { ok: true, result: { value: result, logs } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function withTimeout(promise: Promise<unknown>): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`run_script timed out after ${RUN_TIMEOUT_MS}ms`)), RUN_TIMEOUT_MS);
  });
  return Promise.race([promise.finally(() => clearTimeout(timer)), timeout]);
}

function writeLine(line: string): void {
  process.stdout.write(`${line}\n`);
}

function respond(id: string | number | null | undefined, payload: Record<string, unknown>): void {
  writeLine(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, ...payload }));
}

async function handleCall(name: unknown, args: unknown): Promise<unknown> {
  if (name === "inspect_sdk") return { ...INSPECT_SDK, inputSchema: INSPECT_SDK.inputSchema };
  if (name === "run_script") {
    const script = typeof args === "object" && args !== null && "script" in args ? (args as { script?: unknown }).script : undefined;
    if (typeof script !== "string" || script.length === 0) {
      throw new Error("run_script needs { script: string }.");
    }
    return runScript(script);
  }
  throw new Error(`Unknown tool: ${String(name)}.`);
}

/**
 * Minimal MCP stdio server: newline-delimited JSON-RPC over stdin/stdout.
 * Only the two Code-Mode tools exist by design; anything else is rejected.
 */
export async function mcpCommand(): Promise<void> {
  const rl = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
  for await (const line of rl) {
    let msg: JsonRpcRequest;
    try {
      msg = JSON.parse(line) as JsonRpcRequest;
    } catch {
      continue;
    }
    if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") continue;
    try {
      if (msg.method === "initialize") {
        respond(msg.id, {
          result: {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: "figslice", version: MCP_VERSION }
          }
        });
      } else if (msg.method === "notifications/initialized") {
        continue;
      } else if (msg.method === "tools/list") {
        respond(msg.id, {
          result: {
            tools: [
              { name: "inspect_sdk", description: INSPECT_SDK.description, inputSchema: INSPECT_SDK.inputSchema },
              {
                name: "run_script",
                description: "Run JavaScript with only the FigSlice SDK exposed (node:vm, 30 s timeout). No require, process, network, or timers.",
                inputSchema: {
                  type: "object",
                  properties: { script: { type: "string", description: "JavaScript source. The completion value is returned." } },
                  required: ["script"],
                  additionalProperties: false
                }
              }
            ]
          }
        });
      } else if (msg.method === "tools/call") {
        const params = (msg.params ?? {}) as { name?: unknown; arguments?: unknown };
        const out = (await handleCall(params.name, params.arguments)) as { ok?: boolean };
        respond(msg.id, {
          result: {
            content: [{ type: "text", text: JSON.stringify(out) }],
            isError: out.ok === false
          }
        });
      } else {
        respond(msg.id, { error: { code: -32601, message: `Method not found: ${msg.method}` } });
      }
    } catch (err) {
      if (msg.id !== undefined && msg.id !== null) {
        respond(msg.id, { error: { code: -32603, message: err instanceof Error ? err.message : String(err) } });
      } else {
        log(`mcp error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
}
