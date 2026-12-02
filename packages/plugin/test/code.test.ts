import { beforeAll, describe, expect, it } from "vitest";
import { extractSelectionResultSchema, rpcResponseSchema } from "@figslice/protocol";

type Posted = { reqId: string; ok: boolean; result?: unknown; error?: { code: string; message: string } };
type UiRequest = {
  reqId: string;
  method: "ping" | "getSelectionMeta" | "preflightAudit" | "preflightFix" | "extractSelection" | "exportNodeAsset";
  params: Record<string, unknown>;
};

const posted: Posted[] = [];
let selection: unknown[] = [];
const byId = new Map<string, unknown>();

/** Minimal runtime stand-in for the Figma PluginAPI surface code.ts touches. */
const figmaMock = {
  root: { name: "Site" },
  currentPage: {
    get selection(): unknown[] {
      return selection;
    },
    name: "Pricing"
  },
  getNodeById: (id: string): unknown => byId.get(id) ?? null,
  commitUndo: (fn: () => void): void => {
    fn();
  },
  ui: {
    onmessage: undefined as ((msg: UiRequest) => Promise<void>) | undefined,
    postMessage: (msg: Posted): void => {
      posted.push(msg);
    }
  },
  showUI: (..._args: unknown[]): void => {
    /* noop */
  }
};

Object.assign(globalThis, { figma: figmaMock, __html__: "<html></html>" });

async function rpc(method: UiRequest["method"], params: Record<string, unknown> = {}): Promise<Posted> {
  posted.length = 0;
  const handler = figmaMock.ui.onmessage;
  if (handler === undefined) throw new Error("plugin did not register onmessage");
  await handler({ reqId: "123e4567-e89b-12d3-a456-426614174000", method, params });
  const reply = posted[posted.length - 1];
  if (reply === undefined) throw new Error("plugin posted no reply");
  return reply;
}

function frame(id: string, name: string, children: unknown[] = []): unknown {
  return {
    id,
    name,
    type: "FRAME",
    width: 320,
    height: 220,
    getCSSAsync: async () => ({ background: "#FFFFFF" }),
    exportAsync: async () => new Uint8Array([137, 80, 78, 71]),
    children
  };
}

function vector(id: string, sizeBytes: number): unknown {
  const bytes = new Uint8Array(sizeBytes);
  bytes[0] = 1;
  return {
    id,
    name: `Icon${id}`,
    type: "VECTOR",
    getCSSAsync: async () => ({}),
    exportAsync: async () => bytes
  };
}

describe("code.ts rpc", () => {
  beforeAll(async () => {
    // Dynamic import on purpose: code.ts calls figma.showUI at module scope,
    // so the figma global above must exist before the module first evaluates.
    // A static import would hoist above the Object.assign and crash.
    await import("../src/code.js");
  });

  it("rejects empty and multi selections", async () => {
    selection = [];
    const empty = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.code).toBe("EMPTY_SELECTION");
    selection = [frame("1:1", "A"), frame("1:2", "B")];
    const multi = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(multi.ok).toBe(false);
    if (!multi.ok) expect(multi.error.code).toBe("MULTI_SELECTION_UNSUPPORTED");
  });

  it("rejects non-exportable roots as invalid params", async () => {
    selection = [{ id: "9:9", name: "Plain", type: "RECTANGLE", width: 10, height: 10 }];
    const framed = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(framed.ok).toBe(false);
    if (!framed.ok) expect(framed.error.code).toBe("INVALID_PARAMS");
  });

  it("enforces maxNodes with NODE_TOO_LARGE", async () => {
    selection = [
      frame("1:1", "Big", [frame("1:2", "Kid", [frame("1:3", "Grandkid"), frame("1:4", "Grandkid2")])])
    ];
    const framed = rpcResponseSchema.parse(await rpc("extractSelection", { maxNodes: 2 }));
    expect(framed.ok).toBe(false);
    if (!framed.ok) expect(framed.error.code).toBe("NODE_TOO_LARGE");
  });

  it("strips heavy assets into pendingAssetIds", async () => {
    selection = [frame("10:1", "PricingCard", [vector("10:5", 9 * 1024 * 1024)])];
    const framed = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(framed.ok).toBe(true);
    if (!framed.ok) throw new Error("expected ok");
    const parsed = extractSelectionResultSchema.safeParse(framed.result);
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error("result failed protocol validation");
    expect(parsed.data.pendingAssetIds).toEqual(["10:5"]);
    expect(parsed.data.assets[0]?.base64).toBe("");
  });

  it("returns inline assets for light payloads", async () => {
    selection = [frame("10:1", "PricingCard", [vector("10:5", 16)])];
    const framed = rpcResponseSchema.parse(await rpc("extractSelection", {}));
    expect(framed.ok).toBe(true);
    if (!framed.ok) throw new Error("expected ok");
    const parsed = extractSelectionResultSchema.safeParse(framed.result);
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error("result failed protocol validation");
    expect(parsed.data.pendingAssetIds).toBeUndefined();
    expect(parsed.data.assets[0]?.base64.length).toBeGreaterThan(0);
  });

  it("validates exportNodeAsset format and node", async () => {
    byId.set("10:5", vector("10:5", 16));
    const bad = rpcResponseSchema.parse(await rpc("exportNodeAsset", { nodeId: "10:5", format: "GIF" }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("INVALID_PARAMS");
    const good = rpcResponseSchema.parse(await rpc("exportNodeAsset", { nodeId: "10:5", format: "SVG" }));
    expect(good.ok).toBe(true);
  });
});
