#!/usr/bin/env node
/**
 * Vendor Figwright's Node-side tools (project scans, token/component/icon joins,
 * design snapshots, screenshot writing). MIT, see NOTICE.
 *
 * Run: node scripts/vendor-figwright-server.mjs [path-to-figwright-checkout]
 */
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(process.argv[2] ?? process.env["FIGWRIGHT_SRC"] ?? "/tmp/figwright-src");
const mcp = join(source, "packages/mcp/src");
const vendor = join(root, "packages/sdk/src/vendor/figwright-server");

if (!statSync(join(mcp, "repo-walk.ts")).isFile()) {
  throw new Error(`Not a Figwright checkout: ${source}`);
}

rmSync(vendor, { recursive: true, force: true });
mkdirSync(vendor, { recursive: true });

for (const dir of ["profile", "scan", "tokens", "join", "diff", "icons"]) {
  cpSync(join(mcp, dir), join(vendor, dir), { recursive: true });
}
cpSync(join(source, "LICENSE"), join(vendor, "LICENSE"));
for (const file of [
  "repo-walk.ts",
  "ignored-dirs.ts",
  "tools/binary-payload.ts",
  "tools/spec.ts",
  "tools/legacy-style-ids.ts",
  "tools/analyze-project.ts",
  "tools/scan-components.ts",
  "tools/component-map.ts",
  "tools/icon-map.ts",
  "tools/token-map.ts",
  "tools/design-diff.ts",
  "tools/save-screenshots.ts",
]) {
  cpSync(join(mcp, file), join(vendor, file));
}
mkdirSync(join(vendor, "tools"), { recursive: true });

writeFileSync(
  join(vendor, "tools/constants.ts"),
  `// Tool names reused by the server-side joins; the plugin handlers own the behavior.
export const GET_DESIGN_CONTEXT_TOOL_NAME = "get_design_context";
export const GET_SCREENSHOT_TOOL_NAME = "get_screenshot";
export const GET_STYLES_TOOL_NAME = "get_styles";
export const GET_VARIABLE_DEFS_TOOL_NAME = "get_variable_defs";
export const LIST_FILES_TOOL_NAME = "list_files";
`
);

const walk = (dir) => {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (path.endsWith(".ts")) out.push(path);
  }
  return out;
};

for (const file of walk(vendor)) {
  let text = readFileSync(file, "utf8").replaceAll("@figwright/shared", "@figslice/figwright-shared");
  for (const name of ["get-design-context", "get-styles", "get-variable-defs", "get-screenshot"]) {
    text = text.replaceAll(`'./${name}.js'`, "'./constants.js'").replaceAll(`"./${name}.js"`, '"./constants.js"');
  }
  writeFileSync(file, text);
}

const head = readFileSync(join(source, ".git/HEAD"), "utf8").trim();
const sha = head.startsWith("ref: ") ? readFileSync(join(source, ".git", head.slice(5).trim()), "utf8").trim() : head;
writeFileSync(
  join(vendor, "README.md"),
  `# Vendored Figwright Node tools\n\n` +
    `Source: https://github.com/awdr74100/figwright at \`${sha}\` (MIT, see the repository LICENSE).\n` +
    `Regenerate with \`node scripts/vendor-figwright-server.mjs <checkout>\`.\n\n` +
    `Tool-spec objects stay for their input schemas; dispatch and session routing live in\n` +
    `\`packages/sdk/src/figwright-server.ts\`, not here.\n`
);
console.log(`vendored ${walk(vendor).length} server files from ${source} (${sha})`);
