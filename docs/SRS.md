# SRS: FigSlice — Software Requirements Specification & Agent Execution Playbook

**Version:** 1.0 (Executable Specification for AI Coding Agents)
**Companion Docs:** `PRD.md`, `ARCHITECTURE.md`

## 1. Functional Requirements

### 1.1 Figma Desktop Plugin (`packages/plugin`)

| ID | Requirement | Verifiable Acceptance Criteria |
|---|---|---|
| **FR-01** | **Free-Plan Compatibility:** Plugin MUST use only public Figma Plugin APIs (`figma.currentPage.selection`, `getCSSAsync`, `exportAsync`, `figma.variables.getLocalVariablesAsync`) without requiring Dev Mode or REST API tokens. | Plugin loads and executes in Figma Desktop on a Starter/Free account with zero permission errors. |
| **FR-02** | **Non-Blocking Traversal:** Deep node tree reads MUST yield to Figma's main thread every `40ms` (`setTimeout(..., 0)` chunking) so Figma Desktop never freezes on frames with 500+ nodes. | Extracting a 500-node fixture frame completes without UI freeze warning. |
| **FR-03** | **Native CSS & Variable Extraction:** For every visible node in selection, plugin MUST call `node.getCSSAsync()` and attach bound variable names (`boundVariables`) alongside resolved values. | Output payload includes both raw CSS properties and variable identifiers when bound. |
| **FR-04** | **Reference PNG & Asset Export:** Plugin MUST export the root selected frame as `ref.png` (at requested `scale: 1 | 2`), export vector/boolean icon groups as SVG, and export bitmap image fills as PNG/WebP. | Binary buffers transfer cleanly over WebSocket and decode as valid PNG/SVG files on disk. |
| **FR-05** | **Auto-Layout Pre-Flight Audit (`preflight`):** Plugin MUST detect frames with `layoutMode === "NONE"` containing ≥ 2 children, overlapping ungrouped shapes, and generic names (`Frame 123`, `Rectangle 45`). Optional `--fix` mode wraps cleanly aligned rows/columns into Auto Layout inside a single Figma undo step (`figma.commitUndo()`). | Running `preflight` on a non-Auto-Layout frame returns structured issue coordinates; `--fix` applies reversible Auto Layout in 1 undo step. |

### 1.2 Local WebSocket Bridge (`packages/bridge`)

| ID | Requirement | Verifiable Acceptance Criteria |
|---|---|---|
| **FR-06** | **Loopback Security Gate:** Server MUST bind only to `127.0.0.1` (default port `3891`, configurable via `FIGSLICE_PORT`), validate `Host` header against loopback, and require a timing-safe Bearer pairing token for RPC calls. | Unit tests confirm non-loopback `Host` returns `403`, missing/wrong token returns `401`, and valid loopback + token returns `200`. |
| **FR-07** | **Session Resume & Heartbeat:** Bridge MUST maintain a WebSocket heartbeat (`5s` interval) and hold pending RPC calls up to `30s` if the plugin temporarily reconnects, failing fast with clear error code `PLUGIN_DISCONNECTED` thereafter. | Simulated socket drop + reconnect within 10s resolves the in-flight RPC without data loss. |

### 1.3 Deterministic Pruner & Token Grounder (`packages/pruner`)

| ID | Requirement | Verifiable Acceptance Criteria |
|---|---|---|
| **FR-08** | **Tree Pruning & Coordinate Normalization:** Pruner MUST strip `visible: false`, `opacity: 0`, and fully occluded nodes; flatten single-child unstyled containers; normalize `x/y` relative to root frame `(0, 0)`; and round floats to 2 decimal places. | Snapshot test on a noisy 200-node raw Figma JSON reduces JSON byte size by ≥ 50% while preserving all visible leaf nodes. |
| **FR-09** | **Asset Deduplication & Path Binding:** Identical exported SVG/PNG buffers MUST be deduplicated via SHA-256 hash, written to `<outDir>/assets/<slug>-<shortHash>.<ext>`, and linked via `node.assetPath`. | Repeated icon used 10 times produces exactly 1 SVG file on disk and 10 identical `assetPath` references. |
| **FR-10** | **Repo Token Mapper:** Pruner MUST parse local CSS `:root` custom properties and/or `tailwind.config.*` theme tokens (when configured in `figslice.config.json`) to populate `node.tokens` with exact repo token matches. | Exact hex `#1D4ED8` maps to `var(--accent)` or `blue-700` when defined in project config; unmatched values remain unmapped for `HARDCODED` detection. |

### 1.4 Verification & Diff Engine (`packages/verify`)

| ID | Requirement | Verifiable Acceptance Criteria |
|---|---|---|
| **FR-11** | **Deterministic Playwright Capture:** Renderer MUST set Chromium viewport strictly to `spec.viewport.width × spec.viewport.height` with matching `deviceScaleFactor: spec.scale`, wait for `networkidle`, and execute `await document.fonts.ready` before capturing `impl.png`. | Two consecutive captures of a static HTML fixture produce `pixelDiffRatio === 0.0000`. |
| **FR-12** | **Composite Visual Diff:** Engine MUST compute both **pixelmatch** (`pixelDiffRatio`) and **SSIM** (`0.0–1.0`), write `diff-heatmap.png`, and crop up to 5 bounding boxes with highest pixel error into side-by-side `crop-{i}.png` images (left: Figma ref, right: rendered impl). | Deliberate `8px` padding shift on a fixture produces a non-zero `pixelDiffRatio`, highlights the shifted region in red on `diff-heatmap.png`, and outputs at least 1 side-by-side crop PNG. |
| **FR-13** | **DOM Computed-Style Extraction & Matching:** Engine MUST extract `getComputedStyle()` (`fontFamily`, `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`, `color`, `backgroundColor`, `padding*`, `gap`, `borderRadius`, `borderWidth`, `borderColor`, `boxShadow`) and `getBoundingClientRect()` from live DOM, matching elements to `PrunedNode` via `data-figma-id` (priority 1), exact text + tag (priority 2), or bounding-box IoU ≥ 0.5 (priority 3). | Fixture with mismatched `fontSize` (`14px` vs `16px`) and `backgroundColor` (`#3060c0` vs `#3366cc`) accurately reports both exact diffs with CSS selector. |
| **FR-14** | **Perceptual Color ΔE2000 & Drift Verdicts:** Color differences MUST be measured using CIEDE2000 (`ΔE2000`). Each property comparison MUST be classified as `PASS` (exact or `ΔE < 1.0` / `±1px` subpixel tolerance), `DRIFT` (wrong repo token), `HARDCODED` (literal value not in token map), `VARIANT` (state mismatch), or `MISSING` (unmatched required node). | Unit tests verify `ΔE2000` matches reference CIEDE2000 test pairs within `±0.01`, and all 5 verdicts trigger correctly on synthetic fixtures. |
| **FR-15** | **Design Fidelity Score (DFS) & Patch Strategy:** Compute `DFS (0–100)` combining SSIM (`40%`), pixelmatch inverse (`25%`), computed-style pass rate (`25%`), and color ΔE2000 score (`10%`). Set `strategy: "FULL_REWRITE"` if `DFS < 70`, `"SURGICAL_PATCH"` if `70 <= DFS < threshold`, and `"NONE"` (`status: "DONE"`) if `DFS >= threshold` AND `highSeverityDrifts === 0`. | Unit tests validate score boundaries, `DONE` vs `ACTION_REQUIRED`, and exact strategy transitions. |

| **FR-19** | **Typed Read and Authoring Ops:** SDK MUST expose `readNode(nodeId)` for a raw serialized subtree and one batched mutation RPC, `applyEdit`, for `create` (frame/rectangle/ellipse/text), `update` (name, box, opacity, visibility, radius, fills, strokes, stroke weight/alignment, shadows/blurs, text/font/line-height/letter-spacing/alignment/auto-resize, auto-layout mode/spacing/padding/alignment/sizing/wrap, clipsContent), `move`, `resize`, and `delete`, plus native page management (`listPages`, `createPage`, `setCurrentPage`), image layers/fills (`createImage`, `setImageFill`), local styles (`manageStyles`), local variables with node and paint binding (`manageVariables`), local components, instances, properties, and variant sets (`manageComponents`), Dev Mode annotations (`manageAnnotations`), node search (`searchNodes`), original image-fill bytes (`getImageFill`), SVG/PNG/PDF export, prototype reactions and flow starting points (`managePrototype`), Motion animation styles (`manageMotion`), 3D transforms, FigJam connectors, and published-library imports (`manageLibrary`), applied in a single Figma undo step per batch. | Unit tests assert each op against a mock PluginAPI, one `commitUndo` per call, `applyEditParamsSchema` validation, and a `readNode` round-trip plus its missing-node error. |

| **FR-20** | **Baseline Regression Diff:** CLI MUST export a node as PNG and diff it against a saved baseline with pixelmatch and SSIM, writing `current.png`, `diff-heatmap.png`, and `diff-report.json`. `--update` writes the baseline; a changed-pixel ratio above `--max-pixel-ratio` (default `0.01`) exits `1`; a size mismatch exits `1` with `SIZE_MISMATCH`. | Integration test writes a baseline, passes an unchanged render, fails a drift above the threshold, and reports a size mismatch with artifacts on disk. |

| **FR-21** | **Native Figwright Parity:** All 147 Figwright 0.8.1 tools MUST be callable through FigSlice without installing `figwright-mcp` or loading Figwright's plugin. 139 tools dispatch through the vendored sandbox handler layer; 8 Node-side tools run in `@figslice/sdk`. Discovery returns the full catalog on demand. The MCP surface remains exactly two tools. | A parity test asserts the catalog has 147 names, 139 sandbox handlers, and 8 server-only handlers with no gaps or extras; an integration test calls a native tool through the bridge; the sidecar remains optional behind `--sidecar`. |

### 1.5 Code-Mode SDK, CLI & Agent Skill (`packages/sdk`, `packages/cli`, `skills/`)

| ID | Requirement | Verifiable Acceptance Criteria |
|---|---|---|
| **FR-16** | **CLI Commands & Machine-Readable JSON:** Every CLI command MUST support `--json` to emit strictly valid JSON on `stdout` (logs go to `stderr`) and follow exit codes: `0` (pass/success), `1` (preflight issues or verify gate fail), `2` (invalid args, missing selector, or bridge disconnected). | Integration tests assert exact exit codes `0`, `1`, and `2` and parse `stdout` via `JSON.parse()` with zero stray log lines. |
| **FR-17** | **Typed Code-Mode SDK:** `@figslice/sdk` MUST export strongly typed functions (`createFigSlice`, `extract`, `preflight`, `verify`) with full `.d.ts` declarations so agents can write 5–15 line TypeScript orchestration scripts without MCP tool schemas. | `tsc --noEmit` passes against a sample agent script importing `@figslice/sdk`. |
| **FR-18** | **Harness-Agnostic `SKILL.md`:** Ship `skills/figslice/SKILL.md` encoding the mandatory 5-step closed loop (*Pre-Flight → Extract Spec Table → Build with Token & Asset Binding → Verify → Bounded ≤ 3 Surgical Patch Iterations*). | Skill file contains zero vendor-locked tool names and works verbatim in `AGENTS.md`, Antigravity CLI, OpenCode, Pi, Claude Code, and Codex. |

## 2. Non-Functional Requirements

| ID | Category | Requirement |
|---|---|---|
| **NFR-01** | **Context Token Budget** | Compact `VerifyReport` JSON output MUST stay under `2,000` tokens (cap `drifts` to top 25 sorted by severity; never inline base64 images inside JSON—emit local file paths only). |
| **NFR-02** | **Performance** | `figslice verify` MUST complete in `< 5s` on a `1440×900` frame on standard developer hardware; reuse browser context when invoked via SDK loop. |
| **NFR-03** | **Runtime Compatibility** | Support Node.js `>= 22.12.0` and Bun `>= 1.2` across macOS, Linux, and Windows. |
| **NFR-04** | **Zero Network Egress** | Core packages (`plugin`, `bridge`, `pruner`, `verify`, `sdk`, `cli`) MUST make zero outbound HTTP requests at runtime (except `npx playwright install chromium` during explicit `init`). |
| **NFR-05** | **Deterministic Builds & Tests** | `pnpm typecheck && pnpm lint && pnpm test` MUST run offline in CI using golden fixtures without needing a live Figma Desktop instance. |

## 3. Agent Execution Playbook (Step-by-Step Build Order)

AI coding agents executing this repository MUST follow milestones `M1` through `M6` strictly in order. Do NOT advance to the next milestone until the current milestone's verification gate passes.

### Milestone M1: Monorepo Scaffold & Shared Protocol (`packages/protocol`)
- **Tasks:** Initialize pnpm workspace, `turbo.json`, `tsconfig.base.json`, Vitest, and `packages/protocol` with Zod schemas (`rpc.ts`, `spec.ts`, `verify.ts`) matching `ARCHITECTURE.md` Section 5.
- **Gate:** `pnpm --filter @figslice/protocol test && pnpm typecheck` passes with 100% schema round-trip validation tests.

### Milestone M2: Deterministic Pruner & Token Grounder (`packages/pruner`)
- **Tasks:** Implement `prune.ts` (FR-08), `icons.ts` (vector cluster merging), `assets.ts` (SHA-256 deduplication, FR-09), and `tokens.ts` (CSS var / Tailwind token resolver, FR-10). Add 2 golden raw Figma JSON fixtures in `fixtures/`.
- **Gate:** `pnpm --filter @figslice/pruner test` passes; byte reduction ≥ 50% and asset deduplication verified on fixtures.

### Milestone M3: Visual & Computed-Style Diff Engine (`packages/verify`)
- **Tasks:** Implement Playwright `renderer.ts` (FR-11), in-page `dom-extractor.ts` (FR-13), `visual-diff.ts` (pixelmatch + SSIM + heatmap + crop pairs, FR-12), `color-diff.ts` (CIEDE2000, FR-14), `style-diff.ts` (verdict classifier, FR-14), and `scorer.ts` (DFS 0–100, FR-15).
- **Gate:** `pnpm --filter @figslice/verify test` runs headless Chromium against local HTML golden fixtures (1 exact match → `DFS >= 99`, `DONE`; 1 intentional padding/color/font drift fixture → `ACTION_REQUIRED`, exact `DRIFT`/`HARDCODED` verdicts, heatmap + crop PNGs generated).

### Milestone M4: Local Loopback Bridge & Figma Plugin (`packages/bridge`, `packages/plugin`)
- **Tasks:** Implement loopback WS + HTTP `/rpc` server with Host/Origin/Bearer security guards and 30s session resume (`packages/bridge`, FR-06, FR-07). Implement Figma plugin sandbox (`code.ts`, `preflight.ts`) with 40ms yielding, `getCSSAsync()`, `exportAsync()`, and minimal `ui.html` + strict loopback `manifest.json` (`packages/plugin`, FR-01 through FR-05).
- **Gate:** `pnpm --filter @figslice/bridge test` passes security & reconnect tests; `pnpm --filter @figslice/plugin build` compiles cleanly with static check confirming zero non-loopback domains in `manifest.json`; the plugin's sandbox harness (browser globals removed, Figma-shaped nodes) extracts a frame with a decodable ref PNG and a linked SVG plus PNG asset.

### Milestone M5: Code-Mode SDK, CLI & Agent Skill (`packages/sdk`, `packages/cli`, `skills/`)
- **Tasks:** Wrap `bridge`, `pruner`, and `verify` into `@figslice/sdk` (FR-17) and build `figslice` CLI (`init`, `serve`, `preflight`, `extract`, `verify`, FR-16). Author `skills/figslice/SKILL.md` and `skills/figslice/references/drift-verdicts.md` (FR-18).
- **Gate:** `pnpm test` passes end-to-end CLI tests (exit codes `0`, `1`, `2` and `--json` stdout purity) + `VerifyReport` token count `< 2,000` tokens verified.

### Milestone M6: Optional 2-Tool Code-Mode MCP Wrapper & Release Prep
- **Tasks:** Add optional `figslice mcp` command exposing only 2 Code-Mode tools (`inspect_sdk`, `run_script`) for MCP-only clients without shell access; write `README.md` with MIT attributions to Figwright, imugi, uiMatch, figma-design-skills, and sunnysideFigma-Context-MCP.
- **Gate:** Full monorepo `pnpm build && pnpm typecheck && pnpm test` passes with zero warnings.

### Milestone M7: Authoring Parity (`packages/plugin`, `packages/sdk`)
- **Tasks:** Native read/write first: `readNode`, node CRUD, text/fonts, strokes/effects, auto-layout, pages, images, styles, variables, components/instances, annotations, prototype, motion, 3D, Draw, FigJam. The Figwright sidecar stays optional for tools not yet native.
- **Gate:** `pnpm --filter @figslice/sdk test` and `pnpm --filter @figslice/cli test` pass against a fake MCP sidecar (initialize, tools/list, tools/call, missing binary); native `applyEdit` round-trips create, update, delete in one undo step per batch.
