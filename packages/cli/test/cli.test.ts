import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { WebSocket } from "ws";
import { Bridge } from "@figslice/sdk";
import pricingRaw from "../../../fixtures/figma/pricing-card.raw.json" with { type: "json" };

const TOKEN = "test-token-0123456789abcdef";
const CLI = join(__dirname, "..", "dist", "cli.js");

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

function runCli(args: string[], cwd: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { cwd, env: { ...process.env, FIGSLICE_TOKEN: TOKEN } },
      (err, stdout, stderr) => {
        const code = err !== null && typeof err === "object" && "code" in err ? (err as { code: number | null }).code : 0;
        resolve({ code: code ?? 0, stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}

async function screenshot(htmlPath: string): Promise<Buffer> {
  const html = readFileSync(htmlPath, "utf8");
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: 320, height: 220 } })).newPage();
    await page.setContent(html, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    return await page.screenshot({ type: "png" });
  } finally {
    await browser.close();
  }
}
function findProofHtml(dir: string): string | null {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      const found = findProofHtml(full);
      if (found !== null) return found;
    } else if (entry === "proof.html") {
      return full;
    }
  }
  return null;
}

describe("figslice cli", () => {
  it("extracts to JSON then verifies drift with exit codes and pure stdout", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "figslice-cli-"));
    writeFileSync(
      join(cwd, "figslice.config.json"),
      JSON.stringify({ tokens: { css: ["tokens.css"], tailwind: "tailwind.config.mjs" } })
    );
    writeFileSync(join(cwd, "tokens.css"), ":root { --ink: #0F172A; --paper: #FFFFFF; }");
    writeFileSync(
      join(cwd, "tailwind.config.mjs"),
      "export default { theme: { extend: { fontSize: { base: '16px' }, spacing: { 4: '16px', 6: '24px' } } } };"
    );

    const refPng = await screenshot(join(__dirname, "..", "..", "..", "fixtures", "html", "pricing-card-exact.html"));
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h16v16H0z"/></svg>');
    const svg = svgBytes.toString("base64");
    const bridge = new Bridge({
      port: 0,
      token: TOKEN,
      heartbeatMs: 50,
      resumeMs: 2000,
      rpcTimeoutMs: 10000
    });
    bridges.push(bridge);
    await bridge.start();
    const ws = new WebSocket(`ws://127.0.0.1:${bridge.actualPort}/ws?token=${TOKEN}`);
    sockets.push(ws);
    ws.on("message", (data: Buffer) => {
      const msg = JSON.parse(data.toString()) as PluginRequest & { type?: string };
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", ts: Date.now(), busy: false }));
        return;
      }
      if (msg.method === "extractSelection") {
        ws.send(
          JSON.stringify({
            reqId: msg.reqId,
            ok: true,
            result: {
              frameId: "10:1",
              frameName: "PricingCard",
              viewport: { width: 320, height: 220 },
              scale: 1,
              rawTree: pricingRaw,
              refPngBase64: refPng.toString("base64"),
              refSha256: createHash("sha256").update(refPng).digest("hex"),
              assets: [{ assetKey: "10:5", role: "svg", mime: "image/svg+xml", base64: svg, sha256: createHash("sha256").update(svgBytes).digest("hex") }]
            }
          })
        );
      }
      if (msg.method === "preflightAudit") {
        ws.send(JSON.stringify({ reqId: msg.reqId, ok: true, result: { clean: true, issues: [] } }));
      }
    });
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    const port = String(bridge.actualPort);
    const outDir = join(cwd, ".figslice", "current");

    const pre = await runCli(["preflight", "--json", "--port", port], cwd);
    expect(pre.code).toBe(0);
    expect(JSON.parse(pre.stdout)).toMatchObject({ clean: true });

    const ext = await runCli(["extract", "--json", "--out", outDir, "--port", port], cwd);
    expect(ext.code).toBe(0);
    const summary = JSON.parse(ext.stdout) as { spec: string };
    expect(existsSync(summary.spec)).toBe(true);
    expect(existsSync(join(outDir, "ref.png"))).toBe(true);

    const driftUrl = `file://${join(__dirname, "..", "..", "..", "fixtures", "html", "pricing-card-drift.html")}`;
    const bad = await runCli(["verify", "--json", "--url", driftUrl, "--spec", outDir, "--port", port], cwd);
    expect(bad.code).toBe(1);
    const report = JSON.parse(bad.stdout) as {
      status: string;
      drifts: Array<{ property: string; verdict: string }>;
    };
    expect(report.status).toBe("ACTION_REQUIRED");
    expect(report.drifts.some((d) => d.property === "fontSize" && d.verdict === "DRIFT")).toBe(true);
    expect(report.drifts.some((d) => d.property === "backgroundColor" && d.verdict === "HARDCODED")).toBe(true);
    expect(bad.stdout.length / 4).toBeLessThan(2000);
    const proofHtml = findProofHtml(join(outDir, "proof"));
    expect(proofHtml).not.toBeNull();
    const gallery = readFileSync(proofHtml as string, "utf8");
    expect(gallery).toContain("data:image/png;base64,");
    expect(gallery).toContain("ACTION_REQUIRED");
    expect(gallery).toContain("fontSize");

    const missing = await runCli(
      ["verify", "--json", "--url", driftUrl, "--spec", outDir, "--selector", "#does-not-exist", "--port", port],
      cwd
    );
    expect(missing.code).toBe(2);
    expect(JSON.parse(missing.stdout)).toMatchObject({ ok: false });
  });
});
