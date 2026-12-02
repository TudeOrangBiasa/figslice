---
name: verify
description: FigSlice local Extract-Build-Verify driver. CLI plus Playwright harness for figslice extract and verify on the Figma Free Plan loopback. Use when proving a slicing change renders 1:1, checking DFS and drift verdicts, or reproducing a verify failure offline.
---

# FigSlice verify driver

Base state 2026-12-02: monorepo built, milestones `M1`–`M6` plus the `NODE_TOO_LARGE` / `pendingAssetIds` / send-hardening fixes landed, 87 tests green offline. `Launch` assumes a fresh clone with `pnpm install` done. Until `doctor` reports READY, fix the listed piece instead of driving. The golden fixtures live in `fixtures/html/` and `fixtures/figma/`; the pipeline tests capture them through headless Chromium with in-memory HTML, no fixture server needed.

## Launch

Milestone order is `M1` to `M6` from `docs/SRS.md`. Never skip ahead.

1. Install and check the base:
   `pnpm install`
   `pnpm typecheck && pnpm lint && pnpm test`
2. Start the app under test. Pick one, never both on the same port:
   - Bridge for extract and preflight: `pnpm --filter @figslice/cli exec figslice serve --port 3891` (override with `FIGSLICE_PORT`). The CLI writes its PID to `$FIGSLICE_PID_FILE` (default `.figslice/.serve.pid`) and removes it on shutdown. Ready when `GET http://127.0.0.1:3891/health` returns `{"ok":true}` with `pluginConnected:true`. Doctor fails a stale PID file whose process is dead: delete it before serving again.
   - Static preview for verify: serve the implemented component, for example `pnpm --filter preview-app dev -- --port 3000`. Ready when the target route answers `200` and `await document.fonts.ready` settles inside Chromium.
3. Playwright Chromium is installed once via `figslice init` (`npx playwright install chromium`, Chromium only per ADR-006). Verify reuse a warm browser context inside an SDK loop to stay under 5 seconds per round on a 1440x900 frame.
4. Teardown is Cleanup below. Launch from an empty state dir: `rm -rf .figslice/current && mkdir -p .figslice/current/assets .figslice/proof`.

## Doctor

Run `node .omp/skills/verify/helpers/doctor.mjs [--port 3891]` first whenever anything looks off. It is read-only except for a TCP probe. It answers one question: is this instance worth driving. It checks `node >= 22.12`, `pnpm` present, `packages/` and `fixtures/` present, target port owned by our PID file when set, bridge `/health` shape, and Playwright Chromium executable present. Exit `0` means drivable, `2` means NOT READY with one line per missing piece. When NOT READY, stop and fix the listed piece instead of driving.

## Drive

Harness is `figslice` CLI plus headless Chromium. Stable handles beat coordinates: `data-figma-id` first, exact text plus tag second, bounding-box IoU `>= 0.5` third.

1. Preflight (optional, needs Figma Desktop with the dev plugin connected and one frame selected):
   `figslice preflight --json > .figslice/proof/preflight.json 2> .figslice/proof/preflight.stderr`
   Exit `0` clean, `1` issues with coordinates, `2` bridge disconnected.
2. Extract:
   `figslice extract --out .figslice/current --json > .figslice/proof/extract.json 2> .figslice/proof/extract.stderr`
   Expect `spec.json`, `ref.png`, and deduplicated `assets/` (SHA-256, `assets/<slug>-<shortHash>.<ext>`). Identical buffers produce one file.
3. Build: implement from `spec.json`, never by eyeballing `ref.png`. Bind every exported asset to its local path. Map colors and spacing to repo tokens (`:root` vars or `tailwind.config`) so the token grounder can emit `repoToken`.
4. Verify, one round:
   `figslice verify --url http://localhost:3000/pricing --selector "[data-testid='pricing-card']" --spec .figslice/current --json > .figslice/proof/verify-report.json 2> .figslice/proof/verify.stderr`
   Exit `0` pass (`DFS >= threshold`, default 96, `highSeverityDrifts === 0`), `1` drift, `2` config or selector error. `stdout` must be pure JSON; all logs go to `stderr`. Validate with `node .omp/skills/verify/helpers/verify-report-check.mjs .figslice/proof/verify-report.json`.
5. Golden offline pair (no Figma needed): capture `fixtures/html/` through headless Chromium with in-memory HTML, viewport exactly `320x220`, `deviceScaleFactor` equal to spec scale, wait `networkidle` plus `await document.fonts.ready`. Case A must come from two independent captures diffed against each other (`pixelDiffRatio === 0`, never a self-diff), yielding `DONE`, `dfs >= 99`, exit `0`. Case B `pricing-card-drift.html` must yield `ACTION_REQUIRED` with `paddingTop` 24px vs 16px, `fontSize` 20px vs 16px, and `backgroundColor` `HARDCODED` with `deltaE > 0`, plus `heatmapPng` on disk and at least one crop pair, exit `1`.
6. Patch loop is bounded at 3 iterations. Patch only the numerics the report names (`design: 24px -> rendered: 16px`), rerun step 4, stop honestly at iteration 3 whatever the score.

## Evidence

A proof exercises the real user path through the CLI and the real render, never internal setters or test-only endpoints. Capture the action and the resulting state, not just the final screen. Check side effects alongside pixels: files written, `assetPath` links, rows or refs touched. Mocks only where a production boundary already isolates the external system. A dry run that claims to skip writes is verified by observing files, network, and git refs, never trusted by name.

Keep every artifact under `.figslice/proof/<run-id>/`: the exact command lines, `verify-report.json`, `verify.stderr`, `ref.png`, `impl.png`, `diff-heatmap.png`, `crop-*.png`, and `proof.html`. Open `proof.html` straight from disk for the human check: it inlines every image plus the verdict table, no server needed. After Cleanup, confirm the proof directory still exists; a cleanup that eats the proof fails the run. Serialized `VerifyReport` stays under 2,000 tokens (`chars / 4 < 2000`), drifts capped at top 25 by severity, file paths only, never inline base64. Enforce with the report checker in Helpers.

## Cleanup

Kill only what this run started, via the recorded PID file and the ephemeral fixture server handle. Never `pkill` by process name, never touch the user's Figma Desktop or their preview server on a shared port. Remove scratch state (`.figslice/current`, tmp profiles, tmp ports) and run the same cleanup after every failed iteration so broken attempts never strand processes or ports. Proof artifacts under `.figslice/proof/<run-id>/` survive teardown.

## Helpers

Helpers are executable and shown here, not reverse-engineered:

- `node .omp/skills/verify/helpers/doctor.mjs [--port 3891]` — readiness probe, exit `0` drivable, `2` NOT READY.
- `node .omp/skills/verify/helpers/verify-report-check.mjs <report.json> [--threshold 96]` — validates `VerifyReport` shape, drift cap, severity sort nudge, no base64, token estimate, and prints the matching CLI exit code (`0`, `1`, or `2`). Exit `0` report self-consistent, `1` contradictions found. It mirrors the Zod schema exactly (including `dfs < 70` forcing `FULL_REWRITE` and `DONE` pairing only with `NONE`); a differential test in `packages/cli/test/report-conformance.test.ts` pins that agreement.
