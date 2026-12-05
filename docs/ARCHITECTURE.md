# ARCHITECTURE: FigSlice — Standalone Code-Mode Monorepo Blueprint

**Version:** 1.0 (Agent Execution Blueprint)
**License:** MIT (attributing MIT upstream patterns from Figwright, imugi, uiMatch, and figma-design-skills)

## 1. Architectural Principles

1. **Deterministic Computation Outside the LLM:** Pruning JSON, asset deduplication, SSIM/pixelmatch, ΔE2000 color math, and `getComputedStyle()` matching MUST execute deterministically in TypeScript/Node/Bun—never inside the LLM context window.
2. **Code-Mode First, Zero MCP Tool Bloat:** Expose a minimal **Typed TypeScript SDK** and a **small CLI** (`init`, `serve`, `preflight`, `extract`, `verify`, optional `mcp`) instead of 100+ MCP tools. Agents with shell access invoke the CLI or execute short TypeScript scripts directly.
3. **100% Free-Plan Local Loopback:** Communicate strictly between Figma Desktop Plugin API and a local WebSocket server bound to `127.0.0.1` (zero Figma REST API calls, zero PAT required, zero cloud egress).
4. **Shared Visual State Parity:** Normalize both the Figma target (`PrunedDesignSpec`) and the live browser render (`RenderedDomSnapshot`) into a common comparable schema so diffs map directly to CSS properties and named repo tokens (inspired by [LiveWorkspace, arXiv:2611.12112](https://arxiv.org/html/2611.12112v1)).

## 2. Monorepo Directory Structure

Use **pnpm workspaces + Turborepo + TypeScript 5.x (ESM)** with **Vitest** for unit/integration tests and **tsup** for bundling:

```text
figslice/
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── AGENTS.md                        # Root agent instructions for contributors
├── packages/
│   ├── protocol/                    # Shared Zod schemas & TS types (WS RPC, PrunedSpec, VerifyReport)
│   │   └── src/
│   │       ├── rpc.ts               # WebSocket request/response frames
│   │       ├── spec.ts              # SerializedNode, PrunedDesignSpec, AssetManifest
│   │       ├── verify.ts            # VerifyReport, DriftItem, Verdict enums
│   │       └── icons.ts             # Icon vocabulary shared by plugin and pruner
│   ├── plugin/                      # Figma Desktop Development Plugin (Sandbox + Minimal UI)
│   │   ├── manifest.json            # Loopback-only networkAccess (http://localhost:3891, ws://localhost:3891; hostnames only, Figma rejects IP literals)
│   │   └── src/
│   │       ├── code.ts              # Figma Plugin API sandbox (40ms yielding, getCSSAsync, exportAsync)
│   │       ├── serialize.ts         # Node tree + CSS capture, hasImageFill, 40ms yielding
│   │       ├── preflight.ts         # Auto-Layout audit and geometry-preserving fixer
│   │       ├── codec.ts             # Pure-JS base64 + SHA-256 (sandbox has no browser crypto)
│   │       └── ui.html              # Minimal WebSocket client UI (status, pairing token, reconnect)
│   ├── bridge/                      # Local WebSocket Relay Server (127.0.0.1:3891)
│   │   └── src/
│   │       ├── server.ts            # Loopback WS + HTTP /rpc + Host/Origin/Bearer guards
│   │       ├── leader.ts            # Single-leader process election & session resume (30s grace)
│   │       └── client.ts            # Local RPC client used by SDK & CLI
│   ├── pruner/                      # Deterministic Figma JSON Pruner & Asset Localizer
│   │   └── src/
│   │       ├── prune.ts             # Remove hidden/occluded nodes, flatten single-child wrappers
│   │       ├── icons.ts             # Collapse an icon container into one svg node, keeping its id
│   │       ├── node-assets.ts       # Which pruned nodes need an svg/png file
│   │       ├── assets.ts            # Content-hash deduplication & local path binding
│   │       └── tokens.ts            # Map Figma variables/hex/px to repo CSS variables / Tailwind tokens
│   ├── verify/                      # Headless Playwright + Visual & Computed-Style Diff Engine
│   │   └── src/
│   │       ├── renderer.ts          # Playwright capture (exact viewport, document.fonts.ready)
│   │       ├── dom-extractor.ts     # In-page getComputedStyle + bounding-box collector
│   │       ├── visual-diff.ts       # pixelmatch + SSIM + red heatmap + zoomed diff region crops
│   │       ├── color-diff.ts        # CIEDE2000 (ΔE2000) perceptual color difference
│   │       ├── style-diff.ts        # Spec-vs-DOM matcher + PASS/DRIFT/HARDCODED/VARIANT/MISSING classifier
│   │       └── scorer.ts            # Composite Design Fidelity Score (0-100) + repair strategy selector
│   ├── sdk/                         # Code-Mode Typed TypeScript SDK (High-level programmable API)
│   │   └── src/index.ts             # Exports: connect(), preflight(), extract(), verify(), diffTokens()
│   └── cli/                         # User & Agent CLI (`figslice`)
│       └── src/
│           ├── index.ts             # Commander.js CLI entry (`init`, `serve`, `preflight`, `extract`, `verify`)
│           └── mcp-codemode.ts      # Optional 2-tool Code-Mode MCP bridge (`inspect_sdk`, `run_script`)
├── skills/
│   └── figslice/
│       ├── SKILL.md                 # Harness-agnostic Extract -> Build -> Verify skill (<= 3 iterations)
│       └── references/
│           └── drift-verdicts.md    # Token drift classification & surgical patch rules
└── fixtures/                        # Golden Figma JSON + expected HTML/CSS test cases
```

## 3. Upstream MIT Reuse & Attribution Map

| Subsystem | Inspired / Adapted From (MIT) | What to Adopt | What to Strip / Replace |
|---|---|---|---|
| **WS Relay & Plugin Sandbox** | [awdr74100/figwright](https://github.com/awdr74100/figwright) | Loopback WS on `127.0.0.1`, Host/Origin header checks, leader/follower handover, 40ms sandbox yielding. The 147-tool sandbox and Node-side tool layers are vendored under `packages/plugin/src/vendor/figwright` and `packages/sdk/src/vendor/figwright-server`. | Replace Figwright's MCP envelope with FigSlice's bridge and expose one `figwrightCall` code-mode RPC; no 147-tool MCP surface. |
| **Visual Diff & Crop Pairs** | [M00N7682/imugi](https://github.com/M00N7682/imugi) | `src/core/` architecture: Playwright capture, SSIM + pixelmatch, red diff heatmap, side-by-side region crop pairs, `< 0.7` rewrite vs `>= 0.7` surgical patch threshold. | Replace `FIGMA_TOKEN` REST API spec diff with local `PrunedDesignSpec` from `packages/pruner`. |
| **Scoring & ΔE2000 Gate** | [kosaki08/uimatch](https://github.com/kosaki08/uimatch) | Design Fidelity Score (0–100), ΔE2000 perceptual color metric, deterministic CLI exit codes (`0` pass, `1` fail, `2` config error). | Simplify monorepo plugin SPI into direct TypeScript modules for faster agent iteration. |
| **Token Drift Classification** | [jeltehomminga/figma-design-skills](https://github.com/jeltehomminga/figma-design-skills) | `PASS`, `DRIFT`, `HARDCODED`, `VARIANT`, `MISSING` verdict taxonomy, repo-token reverse lookup, bounded 3-iteration cap. | Adapt `figma-design-extract` from Dev Mode MCP to `figslice extract` local CLI/SDK. |
| **Native CSS Extraction** | [tercumantanumut/sunnysideFigma-Context-MCP](https://github.com/tercumantanumut/sunnysideFigma-Context-MCP) | Calling `node.getCSSAsync()` inside Figma Plugin API on Free Plan. | Remove REST fallback dependency; keep 100% local. |

## 4. End-to-End Data Flow

1. **Capture (`plugin` → `bridge`):** User selects target frame in Figma Desktop. `cli`/`sdk` sends RPC `extractSelection` over local HTTP/WS to `bridge`, which relays to `plugin`. Plugin runs `getCSSAsync()`, reads layout/typography/bounds (yielding every 40ms), exports `ref.png` at the configured scale, one `.svg` per icon container (keyed by the container id) and one `.png` per leaf image fill at the same scale. The reply carries `frameId`, `refSha256`, per-asset `role`, and `pendingAssetIds`/`pendingRef` when bytes travel through chunked `exportNodeAsset` instead.
2. **Prune & Ground (`pruner`):** Raw node tree is pruned in Node/Bun:
   - Strip nodes with `visible === false`, `opacity === 0`, or 100% occluded by opaque layers above.
   - Flatten redundant single-child unstyled `GROUP`/`FRAME` wrappers.
   - Convert coordinates relative to the root frame origin; round floats to 2 decimal places.
   - Validate the raw tree with `serializedNodeSchema` before pruning.
   - Deduplicate exported assets by SHA-256 content hash and rewrite `imageRef` to relative local paths (`assets/icon-check.svg`).
   - Resolve Figma variables/hex/spacing against project token config (`tailwind.config` / CSS `:root` variables) to populate `repoToken`.
3. **Verify (`verify`):** After the AI agent implements the component, `verify` launches/reuses headless Playwright:
   - Locks viewport strictly to `spec.root.width × spec.root.height` and matching `deviceScaleFactor`.
   - Waits for `networkidle` and `await document.fonts.ready`.
   - Captures `impl.png` of target `selector` (or full viewport).
   - Evaluates an in-page script to collect bounding boxes, text content, and `getComputedStyle()` for all visible descendant elements.
   - Runs `pixelmatch` + `SSIM` → generates `diff-heatmap.png` and crops up to 5 highest-error bounding regions into side-by-side `crop-{n}.png` pairs.
   - Matches spec nodes to DOM nodes (by `data-figma-id`, text similarity, and IoU bounding-box overlap), computes ΔE2000 for colors, and classifies every property mismatch into `PASS | DRIFT | HARDCODED | VARIANT | MISSING`.
4. **Compact Output to Agent:** Returns a concise JSON report (`< 1,500` tokens) with `status: "DONE" | "ACTION_REQUIRED"`, `dfs` score, `strategy: "REWRITE" | "SURGICAL_PATCH"`, top prioritized style/layout diffs, and file paths to `diff-heatmap.png` + `crop-*.png`.

## 5. Core TypeScript Contracts (`packages/protocol`)

```ts
export type DriftVerdict = 'PASS' | 'DRIFT' | 'HARDCODED' | 'VARIANT' | 'MISSING';

export interface PrunedNode {
  id: string;
  name: string;
  role: 'container' | 'text' | 'image' | 'svg' | 'shape' | 'component';
  box: { x: number; y: number; width: number; height: number };
  layout: {
    mode: 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'GRID';
    gap?: number;
    padding?: [number, number, number, number];
    alignItems?: string;
    justifyContent?: string;
  };
  css: Record<string, string>;        // Native getCSSAsync() normalized
  tokens: Record<string, string>;     // e.g. { color: "var(--ink)", gap: "gap-4" }
  text?: string;
  assetPath?: string;                 // Relative path in .figslice/current/assets/
  children?: PrunedNode[];
}

export interface PrunedDesignSpec {
  schemaVersion: '1.0';
  extractedAt: string;
  frameName: string;
  scale: 1 | 2;
  viewport: { width: number; height: number };
  assets: Array<{ hash: string; path: string; type: 'svg' | 'png' | 'webp' }>;
  root: PrunedNode;
}

export interface StyleDriftItem {
  nodeName: string;
  selector: string;
  property: string;                   // e.g. "fontSize", "paddingTop", "backgroundColor"
  expected: string;
  actual: string;
  expectedToken?: string;
  actualToken?: string;
  deltaE?: number;                    // Populated for color properties (CIEDE2000)
  severity: 'high' | 'medium' | 'low';
  verdict: DriftVerdict;
}

export interface VerifyReport {
  status: 'DONE' | 'ACTION_REQUIRED';
  dfs: number;                        // Composite Design Fidelity Score (0-100)
  metrics: {
    ssim: number;                     // 0.0 - 1.0
    pixelDiffRatio: number;           // 0.0 - 1.0
    colorDeltaEAvg: number;
    highSeverityDrifts: number;
  };
  strategy: 'FULL_REWRITE' | 'SURGICAL_PATCH' | 'NONE';
  artifacts: {
    refPng: string;
    implPng: string;
    heatmapPng: string;
    cropPairs: string[];              // Max 5 zoomed side-by-side PNGs
  };
  drifts: StyleDriftItem[];           // Sorted by severity desc, capped to top 25
}
```

## 5b. Authoring Surface

Canvas access is native and bidirectional. `readNode` returns a raw serialized
subtree for any node id. Page management (`listPages`, `createPage`,
`setCurrentPage`) and images (`createImage`, `setImageFill`, both taking base64)
are native RPCs too. `manageStyles` covers local paint, text, and effect styles
plus applying them, and `manageVariables` covers local collections, variables,
values per mode, node-field binding, and paint-color binding.
`manageComponents` covers local component creation, conversion, instances,
swap/detach, component properties, and variant sets. `manageAnnotations` reads
and writes Dev Mode annotations, `searchNodes` scans by name and type, and
`getImageFill` returns the original bytes of an image fill. Export supports
SVG, PNG, and PDF, chunked. `managePrototype` reads and writes reactions and
page flow starting points; `manageMotion` lists and applies Motion animation
styles and reads the playhead (the Motion API is beta, so raw keyframe tracks
are out of scope for now). `update` carries 3D transforms and origins; a
`connector` op creates FigJam connectors. `manageLibrary` imports published
components, styles, and variables from enabled libraries. `applyEdit` is one RPC carrying a batch of typed
operations (`create`, `update`, `move`, `resize`, `delete`) applied in one
Figma undo step. `update` covers name, box, visibility, opacity, fills,
strokes, stroke weight/alignment, effects (shadows and blurs), text content,
font, size, line height, letter spacing, text alignment and auto-resize, plus
auto-layout mode, spacing, padding, alignment, sizing modes, wrap, and
`clipsContent`. For tools that are not native yet, `@figslice/sdk`
also ships an optional Figwright MCP sidecar client: `createFigwrightToolkit()` spawns
`figwright-mcp` over stdio, lists its catalog on demand, and proxies
`tools/call`. The CLI exposes the same proxy as `figslice figwright tools|call`,
and `run_script` gets a lazy `figwright` object. The MCP surface stays at two
tools, so 147 tool schemas never enter the agent context. Figwright's own
plugin and server must be installed for the sidecar path.

## 6. Code-Mode SDK & CLI Surface

```ts
// packages/sdk — Designed for direct programmatic execution by AI agents
import { createFigSlice } from '@figslice/sdk';

const fs = await createFigSlice({ port: 3891 });
const health = await fs.preflight(); // Detects non-Auto-Layout frames
const spec = await fs.extractSelection({ outDir: '.figslice/current', scale: 1 });
const report = await fs.verify({
  specDir: '.figslice/current',
  url: 'http://localhost:3000/pricing',
  selector: '[data-testid="pricing-card"]',
  threshold: 96,
});
```

| CLI Command | Purpose | Exit Codes |
|---|---|---|
| `figslice init` | Install Chromium, unpack plugin manifest, generate config & `SKILL.md`. | `0` ok, `2` env error |
| `figslice serve` | Start loopback WS bridge (`127.0.0.1:3891`) with ephemeral pairing token. | `0` clean exit |
| `figslice preflight [--fix]` | Audit selected Figma frame for missing Auto Layout / unnamed layers. | `0` clean, `1` issues |
| `figslice extract [--out dir]` | Extract `spec.json`, `ref.png`, and deduplicated local assets from Figma. | `0` ok, `2` disconnected |
| `figslice verify --url <url> --spec <dir>` | Capture Playwright render, run visual + computed-style diff, output JSON. | `0` pass, `1` drift, `2` error |
| `figslice mcp` | Optional 2-tool Code-Mode bridge over stdio (`inspect_sdk`, `run_script`). | `0` clean exit |

## 7. Security & Local Boundary Model

- **Loopback-Only Bind:** Bridge MUST bind exclusively to `127.0.0.1` (never `0.0.0.0`).
- **DNS Rebinding & Cross-Origin Protection:** Reject any HTTP/WS request whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>`, or whose `Origin` is not Figma's sandboxed plugin origin (`null` / Figma desktop iframe).
- **Ephemeral Pairing Token:** Generated on `serve` startup (256-bit random hex), verified with timing-safe comparison, stored only in memory/env—never hardcoded in `manifest.json` or repo files.
- **Manifest Restriction:** `packages/plugin/manifest.json` MUST set `networkAccess.allowedDomains` to `["http://localhost:3891", "ws://localhost:3891"]` only (no wildcards, no remote hosts, no IP literals).
