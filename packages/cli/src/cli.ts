#!/usr/bin/env node
import { Command } from "commander";
import { diffCommand } from "./commands/diff.js";
import { extractCommand } from "./commands/extract.js";
import { figwrightCommand } from "./commands/figwright.js";
import { initCommand } from "./commands/init.js";
import { mcpCommand } from "./mcp-codemode.js";
import { preflightCommand } from "./commands/preflight.js";
import { serveCommand } from "./commands/serve.js";
import { verifyCommand } from "./commands/verify.js";

const program = new Command();
program.name("figslice").description("Code-mode slicing for Figma Free Plan").version("0.1.0");

program
  .command("init")
  .description("Install Chromium, unpack the plugin, write figslice.config.json")
  .option("--json", "machine-readable output on stdout")
  .action(async (opts: { json?: boolean }) => {
    await initCommand(process.cwd(), opts);
  });

program
  .command("serve")
  .description("Start the loopback bridge on 127.0.0.1")
  .option("--port <n>", "bridge port", String(3891))
  .option("--json", "machine-readable output on stdout")
  .action(async (opts: { port?: string; json?: boolean }) => {
    await serveCommand({ port: opts.port === undefined ? undefined : Number(opts.port), json: opts.json });
  });

program
  .command("preflight")
  .description("Audit the selected frame for Auto Layout health")
  .option("--fix", "apply the planned Auto Layout fix in one undo step")
  .option("--node <id...>", "limit --fix to these node ids")
  .option("--json", "machine-readable output on stdout")
  .option("--port <n>", "bridge port")
  .option("--token <t>", "pairing token (or FIGSLICE_TOKEN)")
  .action(
    async (opts: { fix?: boolean; node?: string[]; json?: boolean; port?: string; token?: string }) => {
      await preflightCommand(process.cwd(), {
        fix: opts.fix,
        node: opts.node,
        json: opts.json,
        port: opts.port === undefined ? undefined : Number(opts.port),
        token: opts.token
      });
    }
  );

program
  .command("extract")
  .description("Extract the selected frame to a pruned spec")
  .option("--out <dir>", "output dir", `${process.cwd()}/.figslice/current`)
  .option("--scale <n>", "export scale 1 or 2", "1")
  .option("--no-assets", "skip binary asset export")
  .option("--json", "machine-readable output on stdout")
  .option("--port <n>", "bridge port")
  .option("--token <t>", "pairing token (or FIGSLICE_TOKEN)")
  .action(
    async (opts: { out?: string; scale?: string; assets?: boolean; json?: boolean; port?: string; token?: string }) => {
      await extractCommand(process.cwd(), {
        out: opts.out,
        scale: opts.scale === "2" ? 2 : 1,
        assets: opts.assets,
        json: opts.json,
        port: opts.port === undefined ? undefined : Number(opts.port),
        token: opts.token
      });
    }
  );

program
  .command("verify")
  .description("Render the implementation and diff it against the spec")
  .requiredOption("--url <url>", "local preview address")
  .requiredOption("--spec <dir>", "extracted spec dir")
  .option("--selector <css>", "target element selector")
  .option("--threshold <n>", "DFS pass threshold", "96")
  .option("--json", "machine-readable output on stdout")
  .option("--port <n>", "bridge port")
  .option("--token <t>", "pairing token (or FIGSLICE_TOKEN)")
  .action(
    async (opts: {
      url?: string;
      spec: string;
      selector?: string;
      threshold?: string;
      json?: boolean;
      port?: string;
      token?: string;
    }) => {
      await verifyCommand(process.cwd(), {
        url: opts.url,
        spec: opts.spec,
        selector: opts.selector,
        threshold: opts.threshold === undefined ? undefined : Number(opts.threshold),
        json: opts.json,
        port: opts.port === undefined ? undefined : Number(opts.port),
        token: opts.token
      });
    }
  );

program
  .command("diff")
  .description("Diff a Figma node against a saved baseline PNG")
  .argument("<nodeId>", "Figma node id")
  .requiredOption("--baseline <path>", "baseline PNG path")
  .option("--update", "write the current render as the baseline")
  .option("--max-pixel-ratio <n>", "allowed changed-pixel ratio", "0.01")
  .option("--scale <n>", "export scale 1 or 2", "1")
  .option("--out <dir>", "artifact output dir")
  .option("--json", "machine-readable output on stdout")
  .option("--port <n>", "bridge port")
  .option("--token <t>", "pairing token (or FIGSLICE_TOKEN)")
  .action(
    async (
      nodeId: string,
      opts: {
        baseline: string;
        update?: boolean;
        maxPixelRatio?: string;
        scale?: string;
        out?: string;
        json?: boolean;
        port?: string;
        token?: string;
      }
    ) => {
      await diffCommand(process.cwd(), {
        nodeId,
        baseline: opts.baseline,
        update: opts.update,
        maxPixelRatio: opts.maxPixelRatio === undefined ? undefined : Number(opts.maxPixelRatio),
        scale: opts.scale === "2" ? 2 : 1,
        out: opts.out,
        json: opts.json,
        port: opts.port === undefined ? undefined : Number(opts.port),
        token: opts.token
      });
    }
  );

program
  .command("figwright")
  .description("Proxy Figwright's full MCP tool catalog (Code-Mode, no schema bloat)")
  .argument("[action]", "tools | call", "tools")
  .argument("[tool]", "tool name for call")
  .option("--args <json>", "JSON arguments for call", "{}")
  .option("--sidecar", "use the Figwright MCP proxy instead of the native handlers")
  .option("--command <bin>", "Figwright MCP binary (or FIGSLICE_FIGWRIGHT_MCP); implies --sidecar")
  .option("--port <n>", "bridge port")
  .option("--token <t>", "pairing token (or FIGSLICE_TOKEN)")
  .option("--json", "machine-readable output on stdout")
  .action(
    async (
      action: string,
      tool: string | undefined,
      opts: { args?: string; sidecar?: boolean; command?: string; port?: string; token?: string; json?: boolean }
    ) => {
      await figwrightCommand({
        action,
        tool,
        args: opts.args,
        sidecar: opts.sidecar,
        command: opts.command,
        port: opts.port === undefined ? undefined : Number(opts.port),
        token: opts.token,
        json: opts.json
      });
    }
  );

program
  .command("mcp")
  .description("Serve the 2-tool Code-Mode MCP bridge over stdio (MCP clients without shell)")
  .action(async () => {
    await mcpCommand();
  });

await program.parseAsync(process.argv);
