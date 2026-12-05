#!/usr/bin/env node
/**
 * Vendor the Figwright sandbox handler layer into the FigSlice plugin.
 *
 * Figwright is MIT (see NOTICE). The handler code is copied verbatim so its
 * behavior stays auditable against upstream; only import specifiers change.
 * Run: node scripts/vendor-figwright.mjs [path-to-figwright-checkout]
 */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(process.argv[2] ?? process.env["FIGWRIGHT_SRC"] ?? "/tmp/figwright-src");
const vendor = join(root, "packages/plugin/src/vendor/figwright");
const sharedDir = join(root, "packages/figwright-shared/src");

if (!statSync(join(source, "packages/plugin/src/code.ts")).isFile()) {
  throw new Error(`Not a Figwright checkout: ${source}`);
}

rmSync(vendor, { recursive: true, force: true });
rmSync(sharedDir, { recursive: true, force: true });
mkdirSync(join(vendor, "sandbox"), { recursive: true });

// shared/src supplies types plus a few runtime helpers (serializers, budget).
// It lives in one internal package, consumed by both the plugin and the SDK.
cpSync(join(source, "packages/shared/src"), sharedDir, { recursive: true });
// The wire codec is the server's transport, not the sandbox's; its msgpack
// dependency would be dead weight in the plugin bundle.
rmSync(join(sharedDir, "codec.ts"));
const sharedIndex = join(sharedDir, "index.ts");
writeFileSync(sharedIndex, readFileSync(sharedIndex, "utf8").replace("export * from './codec.js';\n", ""));
cpSync(join(source, "LICENSE"), join(vendor, "LICENSE"));

// The sandbox itself, minus the Figma entry point and its Vue panel.
for (const entry of readdirSync(join(source, "packages/plugin/src"))) {
  if (entry === "code.ts" || entry === "panel.ts") continue;
  const from = join(source, "packages/plugin/src", entry);
  const to = join(vendor, "sandbox", entry);
  cpSync(from, to, { recursive: true });
}

// cooperative.ts yields through this protocol; keep the same relative path.
mkdirSync(join(vendor, "protocol"), { recursive: true });
cpSync(join(source, "packages/plugin/protocol/host-yield.ts"), join(vendor, "protocol/host-yield.ts"));

// The upstream dispatcher carries its own wire envelope. FigSlice dispatches
// handlers directly, so only the marker/type surface is needed.
writeFileSync(
  join(vendor, "sandbox/dispatcher.ts"),
  `// Slim FigSlice copy: upstream's wire dispatcher is replaced by our bridge.
export type SandboxToolHandler = (params: unknown) => unknown | Promise<unknown>;
export type SandboxHandlers = Record<string, SandboxToolHandler>;

const WRITE_HANDLERS = new WeakSet<SandboxToolHandler>();
export const markWriteHandler = (handler: SandboxToolHandler): SandboxToolHandler => {
  WRITE_HANDLERS.add(handler);
  return handler;
};
export const isWriteHandler = (handler: SandboxToolHandler): boolean => WRITE_HANDLERS.has(handler);

const DEV_MODE_WRITES = new WeakSet<SandboxToolHandler>();
export const markDevModeWrite = (handler: SandboxToolHandler): SandboxToolHandler => {
  DEV_MODE_WRITES.add(handler);
  return handler;
};
export const isDevModeWrite = (handler: SandboxToolHandler): boolean => DEV_MODE_WRITES.has(handler);
`
);

// Point every @figwright/shared import at the vendored copy.
const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path);
    else if (path.endsWith(".ts")) files.push(path);
  }
};
walk(vendor);
for (const file of files) {
  const next = readFileSync(file, "utf8").replaceAll("@figwright/shared", "@figslice/figwright-shared");
  writeFileSync(file, next);
}

const head = readFileSync(join(source, ".git/HEAD"), "utf8").trim();
const sha = head.startsWith("ref: ") ? readFileSync(join(source, ".git", head.slice(5).trim()), "utf8").trim() : head;
writeFileSync(
  join(vendor, "README.md"),
  `# Vendored Figwright sandbox\n\n` +
    `Source: https://github.com/awdr74100/figwright at \`${sha}\` (MIT, see LICENSE).\n` +
    `Regenerate with \`node scripts/vendor-figwright.mjs <checkout>\`.\n\n` +
    `Shared types live in \`@figslice/figwright-shared\`. Only import specifiers differ\n` +
    `replacement for upstream's wire dispatcher; handlers are called by FigSlice's bridge.\n`
);
console.log(`vendored ${files.length} files from ${source} (${sha})`);
