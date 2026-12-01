# PLAN: FigSlice M1 to M6 in 7 verifiable PRs

## What changes

The spec-only checkout becomes a working pnpm monorepo that extracts a selected Figma frame over a loopback bridge, prunes it to a compact spec, and closes the loop with a Playwright verify that reports a Design Fidelity Score plus surgical patch hints. Milestones land in SRS order. Each PR below is one change with its own evidence and all three verification boxes. No PR advances while the previous one is red.

## Landing order and dependency graph

Order: PR-01, then PR-02 and PR-03 in either order, then PR-04, then PR-05, then PR-06, then PR-07.

- PR-01 (scaffold plus protocol) branches from trunk. Everything else waits for it.
- PR-02 (pruner plus fixtures) branches from PR-01. Independent of PR-03 and PR-05.
- PR-03 (capture plus visual diff) branches from PR-01. Independent of PR-02 and PR-05.
- PR-04 (color plus style-match plus scorer) waits for PR-02 and PR-03.
- PR-05 (bridge plus plugin) branches from PR-01. Independent of PR-02 through PR-04.
- PR-06 (SDK plus CLI plus skill) waits for PR-02, PR-04, and PR-05.
- PR-07 (MCP wrapper plus release) waits for PR-06.

Runtime flow once built: plugin captures over WS, bridge relays over loopback HTTP, pruner normalizes and dedupes, agent builds from spec.json, verify captures the render and returns the compact report. The PR order follows this flow in reverse dependency order so each layer has a checked contract before its consumer lands.

## Step 0 for PR-01 (repo bootstrap, operator decision pending)

FigSlice currently sits untracked inside the home dotfiles repo. Worktrees and reviewable PRs need a repo of its own. Default: `git init` in this directory at PR-01 with no remote until the operator names one. Alternative the operator may pick: a hosted remote plus this dir as its first clone.

## PR-01: scaffold plus protocol (M1)

- [ ] Depends on: step 0 decision above, nothing else.
- [ ] Files: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `packages/protocol/src/rpc.ts`, `packages/protocol/src/spec.ts`, `packages/protocol/src/verify.ts`, `packages/protocol/test/*.test.ts`.
- [ ] One change: workspace boots and the three Zod schemas validate every frame in ARCHITECTURE section 5.
- [ ] Result: `pnpm install`, `pnpm typecheck`, and `pnpm --filter @figslice/protocol test` all exit 0 with 100 percent schema round-trip coverage.
- [ ] Unit box: Zod parse and reject round-trips for `PrunedDesignSpec`, `VerifyReport`, and all RPC frames.
- [ ] Live box: fresh worktree, install from lockfile, typecheck plus protocol tests green. Driver skill doctor reports `packages/protocol` present. Predicate: exit 0 on a clean clone.
- [ ] Perf box: record trunk baselines here for later regression comparison. Metric: `pnpm typecheck` wall time plus protocol test wall time. Probe: `/usr/bin/time -p`. Fail number: any later PR slower than 2x this baseline without justification.

## PR-02: pruner plus fixtures (M2)

- [ ] Depends on: PR-01 schemas.
- [ ] Files: `packages/pruner/src/prune.ts`, `icons.ts`, `assets.ts`, `tokens.ts`, tests, `fixtures/figma/pricing-card.raw.json`, `fixtures/figma/pricing-card.expected.json`.
- [ ] One change: noisy raw Figma JSON becomes a compact rooted spec with deduped assets and repo tokens.
- [ ] Result: golden assertions hold. HiddenHelper stripped, RedundantWrapper flattened, PlanTitle box equals `{x 24, y 24, width 272, height 28}`, token maps to `var(--ink)`, one shared SVG for repeated icons.
- [ ] Unit box: snapshot tests for strip, flatten, relative coordinates, 2-decimal rounding, SHA-256 dedup, CSS var and Tailwind token mapping.
- [ ] Live box: run the golden fixture through the real pruner in its own worktree per the driver skill extract journey. Predicate: byte reduction at least 50 percent with all visible leaf nodes preserved, exactly 1 asset file for the 10x repeated icon.
- [ ] Perf box: metric is prune wall time on the 200-node noisy fixture. Probe is the vitest run with timing output. Baseline is the first green run recorded here. Fail number is above 400 ms or 20 percent over baseline, whichever is tighter, per ADR-004.

## PR-03: capture plus visual diff (M3a, no DFS yet)

- [ ] Depends on: PR-01 schemas. Independent of PR-02.
- [ ] Files: `packages/verify/src/renderer.ts`, `packages/verify/src/dom-extractor.ts`, `packages/verify/src/visual-diff.ts`, tests, `fixtures/html/pricing-card-exact.html`.
- [ ] One change: deterministic headless capture plus DOM collection plus pixelmatch and SSIM diff with heatmap and crop artifacts. No DFS and no DONE verdict here because `scorer.ts` and `style-diff.ts` do not exist until PR-04.
- [ ] Result: Case A exact page yields `pixelDiffRatio` at most 0.005, SSIM at least 0.99 against its own reference, repeat capture exactly `0.0000`, `heatmapPng` on disk, and `cropPairs` empty because an exact match has no error region to crop. `dom-extractor.ts` ships here with `renderer.ts` because both share one Playwright session, and its collector returns bounding boxes plus the full `getComputedStyle` field set from the fixture DOM.
- [ ] Unit box: pngjs plus pixelmatch plus ssim.js wiring tests on synthetic buffers, including crop-pair generation asserted on deliberately different buffer pairs, plus collector tests asserting box and computed-style fields on the exact fixture DOM.
- [ ] Live box: drive Case A through real Chromium per the driver skill verify journey in its own worktree. Predicate: numeric thresholds above hold on a real capture, heatmap exists with `cropPairs` empty, no `DONE` or DFS claim asserted yet.
- [ ] Perf box: metric is capture plus collection plus diff wall time at 320x220 scale 1. Probe is the Case A run wall time. Baseline is the first green run. Fail number is above 5 s per NFR-02 or 20 percent over baseline.

## PR-04: color plus style-match plus scorer (M3b, owns both golden cases)

- [ ] Depends on: PR-02 token shapes and PR-03 capture pipeline.
- [ ] Files: `packages/verify/src/color-diff.ts`, `style-diff.ts`, `scorer.ts`, tests, `fixtures/html/pricing-card-drift.html`.
- [ ] One change: every property mismatch becomes a classified verdict and the composite DFS with a repair strategy.
- [ ] Result: Case A now asserts the full verdict, `DONE` with dfs at least 99 and `pixelDiffRatio` at most 0.005, exit 0. Case B yields `ACTION_REQUIRED` with entries for paddingTop 24 vs 16, fontSize 20 vs 16, backgroundColor `HARDCODED` with deltaE above 0, heatmap plus at least 1 crop pair, exit 1.
- [ ] Unit box: CIEDE2000 pairs accurate within 0.01, all five verdicts trigger on synthetic fixtures, DFS boundary tests for 70 and the 96 threshold.
- [ ] Live box: drive Case A and Case B through the driver skill in its own worktree and validate both reports with `verify-report-check.mjs`. Predicate: exact verdicts on both cases plus artifacts on disk plus checker exit 0 on both.
- [ ] Perf box: metric is full verify wall time on both pages including computed-style extraction and scoring. Probe and baseline as in PR-03. Fail number is above 5 s or 20 percent over baseline.

## PR-05: bridge plus plugin (M4, operator review required before merge)

- [ ] Depends on: PR-01 RPC schemas.
- [ ] Files: `packages/bridge/src/server.ts`, `leader.ts`, `client.ts`, tests, `packages/plugin/src/code.ts`, `preflight.ts`, `ui.html`, `manifest.json`, plus one static gate test for the bundle shape.
- [ ] One change: loopback WS plus HTTP relay with Host, Origin, and timing-safe Bearer guards, 30 s resume, single leader, and a sandbox plugin that yields every 40 ms.
- [ ] Result: security tests prove non-loopback Host gets 403, missing or wrong token gets 401, valid loopback plus token gets 200. Simulated drop plus reconnect within 10 s resolves the in-flight RPC. The static gate test asserts `packages/plugin/dist/code.js` contains zero `import` and zero `export` statements and `manifest.json` `networkAccess.allowedDomains` equals exactly the two loopback URLs, so the bundle cannot crash the Figma sandbox or leak to a remote host.
- [ ] Unit box: gate tests, heartbeat busy keep-alive, resume window, preflight logic against mocked Figma nodes, plus the static IIFE and manifest assertions above.
- [ ] Live box: serve the bridge in its own worktree and run the full RPC catalog against a mock plugin WS client per the driver skill, including drop plus reconnect with a pending `extractSelection`. Predicate: resume inside 30 s with no loss or double delivery, `PLUGIN_DISCONNECTED` exactly once after the window. Real Figma Desktop pairing stays a manual operator step and is explicitly unproven here.
- [ ] Perf box: metric is loopback RPC round-trip p50 plus heartbeat overhead. Probe is the bridge integration run with timing. Baseline is the first green run. Fail number is round-trip above 500 ms or any dropped heartbeat under load.
- [ ] Review gate: new Figma UI surface plus a security boundary, so the operator reviews before merge. Kept as one PR because the static gate covers the sandbox crash risk that would otherwise justify a split.

## PR-06: SDK plus CLI plus skill (M5)

- [ ] Depends on: PR-02, PR-04, PR-05.
- [ ] Files: `packages/sdk/src/index.ts`, `packages/cli/src/index.ts`, tests, `skills/figslice/SKILL.md`, `skills/figslice/references/drift-verdicts.md`.
- [ ] One change: agents get typed `createFigSlice` plus `preflight`, `extract`, `verify` and the four-command CLI with the harness-agnostic skill.
- [ ] Result: CLI exit codes 0 pass, 1 drift or preflight issue, 2 error. `--json` stdout parses with zero stray lines. VerifyReport stays under 2,000 tokens.
- [ ] Unit box: SDK type tests with `tsc --noEmit` on a sample agent script, CLI arg parsing tests.
- [ ] Live box: full extract, build, verify loop on the pricing fixture in its own worktree per the driver skill, all four feature journeys. Predicate: Case A exits 0 with `DONE`, Case B exits 1 with `ACTION_REQUIRED` and the report checker exits 0 on both.
- [ ] Perf box: metric is end-to-end verify round wall time plus report token estimate. Probe is the CLI run plus `chars divided by 4`. Baseline is the first green run. Fail numbers are above 5 s per round and at or above 2,000 tokens.

## PR-07: MCP wrapper plus release (M6, sandboxed runner)

- [ ] Depends on: PR-06.
- [ ] Files: `packages/cli/src/mcp-codemode.ts`, tests, `README.md`, `NOTICE`, release checklist.
- [ ] One change: optional 2-tool Code-Mode bridge (`inspect_sdk`, `run_script`) plus MIT attributions to Figwright, imugi, uiMatch, and figma-design-skills. `run_script` executes only inside `node:vm` with a timeout, exposing only the `@figslice/sdk` object. No free eval, no `require`, no network. `README.md` documents these limits as the security contract.
- [ ] Result: full `pnpm build`, `typecheck`, `lint`, `test` pass with zero warnings, the TEST-PLAN section 4 checklist is all green offline, and a hostile script that attempts escape or network access throws or times out instead of running.
- [ ] Unit box: MCP tool schema tests, stdout purity under `--json` for the new command, sandbox tests proving `require`, `process`, and fetch are unreachable and over-time scripts are killed.
- [ ] Live box: `figslice mcp` smoke in its own worktree. Predicate: `inspect_sdk` describes the SDK and `run_script` executes a 5-line extract script against the mock bridge with exit 0, while the hostile script fails closed.
- [ ] Perf box: none new. Guardrail: release run must not regress any recorded baseline above 20 percent.

## What stays unproven by this plan

Real Figma Desktop pairing on a Free Plan account needs the operator plus the app and is manual. Multi-breakpoint spec tables are Phase 2 and out of scope. Windows plus Linux plus macOS parity and NFR-02 on real designer hardware wait for CI runners. The bridge-session formal checker in `.omp/skills/bridge-session/` keeps guarding the protocol while PR-05 lands and must be re-pointed at the real `server.ts` then.
