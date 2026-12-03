import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { captureAndExtract } from "@figslice/verify";
import { prunedDesignSpecSchema, verifyReportSchema } from "@figslice/protocol";
import { Bridge } from "@figslice/bridge";
import { createFigSlice, serveBridge } from "../src/index.js";
import pricingRaw from "../../../fixtures/figma/pricing-card.raw.json" with { type: "json" };

const TOKEN = "test-token-0123456789abcdef";

const bridges: Array<{ stop: () => Promise<void> }> = [];
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const s of sockets.splice(0)) {
    try {
      s.terminate();
    } catch {
      /* already closed */
    }
  }
  for (const b of bridges.splice(0)) {
    await b.stop();
  }
});

type PluginRequest = { reqId: string; method: string; params: Record<string, unknown> };

function connectPlugin(port: number, onRequest: (m: PluginRequest) => unknown): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${TOKEN}`);
  sockets.push(ws);
  ws.on("message", (data: Buffer) => {
    let msg: unknown;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (typeof msg === "object" && msg !== null && "type" in msg) {
      ws.send(JSON.stringify({ type: "pong", ts: Date.now(), busy: false }));
      return;
    }
    if (typeof msg === "object" && msg !== null && "reqId" in msg && "method" in msg) {
      const m = msg as PluginRequest;
      const result = onRequest(m);
      if (result !== undefined) ws.send(JSON.stringify({ reqId: m.reqId, ok: true, result }));
    }
  });
  return new Promise((resolve, reject) => {
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

async function startFakeBridge(onRequest: (m: PluginRequest) => unknown): Promise<{ port: number; token: string }> {
  const bridge = new Bridge({ port: 0, token: TOKEN, heartbeatMs: 50, resumeMs: 2000, rpcTimeoutMs: 10000 });
  await bridge.start();
  bridges.push(bridge);
  await connectPlugin(bridge.actualPort, onRequest);
  return { port: bridge.actualPort, token: TOKEN };
}

const SVG_BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h16v16H0z"/></svg>');
const SVG = SVG_BYTES.toString("base64");
const SVG_SHA = createHash("sha256").update(SVG_BYTES).digest("hex");

const EXACT_HTML = '<!DOCTYPE html><html><body><div style="width:320px;height:220px;padding:24px;background:#FFFFFF"><div style="font-size:20px">Pro Plan</div></div></body></html>';
const DRIFT_HTML = '<!DOCTYPE html><html><body><div style="width:320px;height:220px;padding:16px 24px 24px 24px;background:#F8FAFC"><div style="font-size:16px">Pro Plan</div></div></body></html>';

describe("sdk", () => {
  it("serves health and answers preflight", async () => {
    const { port, token } = await startFakeBridge((m) =>
      m.method === "preflightAudit" ? { clean: true, issues: [] } : undefined
    );
    const fs = await createFigSlice({ port, token });
    const audit = await fs.preflight();
    expect(audit.clean).toBe(true);
  });

  it("extracts a spec dir from the fake plugin", async () => {
    const { port, token } = await startFakeBridge((m) => {
      if (m.method !== "extractSelection") return undefined;
      return {
        frameId: "10:1",
        frameName: "PricingCard",
        viewport: { width: 320, height: 220 },
        scale: 1,
        rawTree: pricingRaw,
        refPngBase64: SVG,
        refSha256: SVG_SHA,
        assets: [{ assetKey: "10:5", role: "svg", mime: "image/svg+xml", base64: SVG, sha256: SVG_SHA }]
      };
    });
    const outDir = mkdtempSync(join(tmpdir(), "figslice-sdk-extract-"));
    const fs = await createFigSlice({ port, token });
    const tables = [new Map([["#0f172a", "var(--ink)"], ["#ffffff", "var(--paper)"]])];
    const out = await fs.extractSelection({ outDir, scale: 1, tokenTables: tables });
    const spec = prunedDesignSpecSchema.parse(JSON.parse(readFileSync(out.specPath, "utf8")));
    expect(spec.frameName).toBe("PricingCard");
    expect(out.assetPaths).toHaveLength(1);
    const title = spec.root.children?.find((c) => c.name === "PlanTitle");
    expect(title?.tokens["color"]).toBe("var(--ink)");
  });

  it("tells the user to re-run an outdated plugin", async () => {
    const { port, token } = await startFakeBridge((m) => {
      if (m.method !== "extractSelection") return undefined;
      // Pre-frameId plugin reply: still HTTP 200, but the schema now rejects it.
      return {
        frameName: "OldPlugin",
        viewport: { width: 320, height: 220 },
        scale: 1,
        rawTree: pricingRaw,
        refPngBase64: SVG,
        assets: []
      };
    });
    const outDir = mkdtempSync(join(tmpdir(), "figslice-sdk-stale-"));
    const fs = await createFigSlice({ port, token });
    await expect(fs.extractSelection({ outDir, scale: 1 })).rejects.toThrow(/older protocol/);
  });

  it("refetches an oversized ref PNG in chunks through pendingRef", async () => {
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    const pngSha = createHash("sha256").update(png).digest("hex");
    let chunkCalls = 0;
    const { port, token } = await startFakeBridge((m) => {
      if (m.method === "exportNodeAsset") {
        chunkCalls += 1;
        const offset = typeof m.params["offset"] === "number" ? m.params["offset"] : 0;
        const slice = png.subarray(offset, offset + 4);
        const next = offset + slice.length < png.length ? offset + slice.length : undefined;
        return {
          assetKey: "10:1",
          mime: "image/png",
          base64: slice.toString("base64"),
          sha256: pngSha,
          ...(next === undefined ? {} : { nextOffset: next })
        };
      }
      if (m.method !== "extractSelection") return undefined;
      return {
        frameId: "10:1",
        frameName: "PricingCard",
        viewport: { width: 320, height: 220 },
        scale: 1,
        rawTree: pricingRaw,
        refPngBase64: "",
        refSha256: pngSha,
        pendingRef: true,
        assets: []
      };
    });
    const outDir = mkdtempSync(join(tmpdir(), "figslice-sdk-pending-ref-"));
    const fs = await createFigSlice({ port, token });
    const out = await fs.extractSelection({ outDir, scale: 1 });
    expect(chunkCalls).toBe(3);
    expect(readFileSync(out.refPath)).toEqual(png);
  });

  it("verifies a drifted render against an exact ref", async () => {
    const ref = await captureAndExtract(
      { html: EXACT_HTML },
      { viewport: { width: 320, height: 220 }, scale: 1 }
    );
    const dir = mkdtempSync(join(tmpdir(), "figslice-sdk-verify-"));
    const spec = {
      schemaVersion: "1.0",
      extractedAt: new Date().toISOString(),
      frameName: "Card",
      scale: 1,
      viewport: { width: 320, height: 220 },
      assets: [],
      root: {
        id: "1:1",
        name: "Card",
        role: "container",
        box: { x: 0, y: 0, width: 320, height: 220 },
        layout: { mode: "NONE" },
        css: { "padding-top": "24px", "background-color": "#FFFFFF" },
        tokens: {},
        children: [
          {
            id: "1:2",
            name: "Title",
            role: "text",
            box: { x: 24, y: 24, width: 100, height: 28 },
            layout: { mode: "NONE" },
            css: { "font-size": "20px" },
            tokens: {},
            text: "Pro Plan"
          }
        ]
      }
    };
    writeFileSync(join(dir, "spec.json"), JSON.stringify(spec));
    writeFileSync(join(dir, "ref.png"), ref.buffer);
    const fs = await createFigSlice({ port: 3891, token: "unused" });
    const tables = [new Map([["16px", "text-base"]])];
    const { report } = await fs.verify({
      specDir: dir,
      html: DRIFT_HTML,
      tokenTables: tables,
      artifacts: { refPng: "ref.png", implPng: "impl.png", heatmapPng: "heat.png", cropPairs: [] }
    });
    expect(verifyReportSchema.safeParse(report).success).toBe(true);
    expect(report.status).toBe("ACTION_REQUIRED");
    expect(report.drifts.some((d) => d.property === "fontSize" && d.verdict === "DRIFT")).toBe(true);
  });

  it("starts and stops a bridge", async () => {
    const { port, token, stop } = await serveBridge({ port: 0 });
    bridges.push({ stop });
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    expect(res.status).toBe(200);
    expect(token.length).toBeGreaterThan(16);
  });
});
