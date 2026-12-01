import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";

// Figma Desktop runs plugin code in a QuickJS/VM sandbox: single-file IIFE,
// no ESM import/export at the top level. tsup cannot target this shape,
// so the plugin bundles with esbuild directly per ADR-002.
// The __html__ global is inlined from src/ui.html at build time.
const uiHtml = readFileSync(new URL("./src/ui.html", import.meta.url), "utf8");

await build({
  entryPoints: ["src/code.ts"],
  bundle: true,
  format: "iife",
  target: "es2020",
  platform: "browser",
  define: { __html__: JSON.stringify(uiHtml) },
  outfile: "dist/code.js",
  logLevel: "info"
});

mkdirSync("dist", { recursive: true });
copyFileSync("manifest.json", "dist/manifest.json");
copyFileSync("src/ui.html", "dist/ui.html");
console.log("plugin bundle complete: dist/code.js + dist/manifest.json + dist/ui.html");
