# DECISIONS.md — Architecture Decision Records (Tech-Stack Lock)

This document locks library, runtime, and bundler choices so AI coding agents do not swap dependencies mid-implementation.

## ADR-001: Monorepo & Runtime Baseline
- **Decision:** Use `pnpm` workspaces + `turbo` + TypeScript `5.x` (`strict: true`, ESM) targeting Node.js `>= 22.12.0` and Bun `>= 1.2`.
- **Rationale:** Node 22.12+ ships stable ESM/TS ergonomics and native `crypto.timingSafeEqual`; pnpm workspace protocol (`workspace:*`) keeps internal packages (`@figslice/*`) cleanly linked.

## ADR-002: Figma Plugin Bundler (`esbuild` IIFE)
- **Decision:** Bundle `packages/plugin/src/code.ts` with `esbuild` using `bundle: true, format: 'iife', target: 'es2020', platform: 'browser'` into `dist/code.js`, and inline UI scripts into `dist/ui.html`.
- **Rationale:** Figma Desktop's plugin sandbox runs in a QuickJS/VM environment that rejects top-level ESM `import`/`export` syntax and external module resolution. Using `tsup` ESM output here will crash inside Figma.

## ADR-003: Local WebSocket Transport (`ws`)
- **Decision:** Use the `ws` npm package + Node's built-in `node:http` server inside `packages/bridge` bound strictly to `127.0.0.1`.
- **Rationale:** `ws` is pure JavaScript, zero native compilation, battle-tested on Node 22 and Bun, and supports direct `Host`/`Origin` inspection during the HTTP `upgrade` event before accepting a WebSocket connection.

## ADR-004: Pure-JS Image Diff & Cropping (`pngjs` + `pixelmatch` + `ssim.js`)
- **Decision:** Use `pngjs` (decode/encode/crop/side-by-side stitch), `pixelmatch` (pixel diff + red heatmap), and `ssim.js` (structural similarity). Do NOT use `sharp` or `node-canvas`.
- **Rationale:** Native addons frequently fail during `npx` execution across Windows, Linux musl, and Apple Silicon. Pure-JS `pngjs` + `pixelmatch` + `ssim.js` processes a `1440×900` frame in `< 400ms` with zero platform build issues.

## ADR-005: Perceptual Color Math (`culori`)
- **Decision:** Use `culori` (`parse`, `differenceCiede2000`) for all color normalization (CSS `rgb()`/`rgba()`/`hsl()`/`oklch()`/hex) and ΔE2000 computation.
- **Rationale:** `getComputedStyle()` returns `rgb(...)` or `oklch(...)` strings while Figma emits RGBA floats/hex. `culori` parses all CSS Color 4 formats accurately and computes standard CIEDE2000 without custom math bugs.

## ADR-006: Browser Verification Engine (`playwright` Chromium Only)
- **Decision:** Use `playwright-core` (or `playwright`) targeting **Chromium only** (`npx playwright install chromium` during `figslice init`).
- **Rationale:** Restricting to Chromium cuts install size by ~65% while providing deterministic font loading (`document.fonts.ready`), exact `deviceScaleFactor` emulation, and fast page evaluation for `getComputedStyle()`.

## ADR-007: Schema Validation & CLI (`zod` + `commander` + `vitest`)
- **Decision:** Use `zod` for all protocol/config schemas (`packages/protocol`), `commander` for CLI routing (`packages/cli`), `tsup` for Node library builds, and `vitest` for all unit/integration tests.
- **Rationale:** Single validation source of truth (`z.infer<>`) prevents drift between `plugin`, `bridge`, `pruner`, `verify`, `sdk`, and `cli`.

## ADR-008: Package Dependency Matrix (Locked)

| Package | Allowed Runtime Dependencies |
|---|---|
| `@figslice/protocol` | `zod` |
| `@figslice/plugin` | `@figslice/protocol` (bundled via `esbuild` IIFE) |
| `@figslice/bridge` | `@figslice/protocol`, `ws` |
| `@figslice/pruner` | `@figslice/protocol`, `culori` |
| `@figslice/verify` | `@figslice/protocol`, `playwright`, `pngjs`, `pixelmatch`, `ssim.js`, `culori` |
| `@figslice/sdk` | `@figslice/protocol`, `@figslice/bridge`, `@figslice/pruner`, `@figslice/verify` |
| `@figslice/cli` | `@figslice/sdk`, `commander` |
