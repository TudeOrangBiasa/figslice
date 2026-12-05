# AGENTS.md — Contributor & AI Coding Agent Contract

Read these documents in order before writing any code:
1. `docs/PRD.md` — Product goals, KPIs, and explicit non-goals
2. `docs/ARCHITECTURE.md` — Monorepo layout and TypeScript interfaces
3. `docs/DECISIONS.md` — Locked tech stack and bundler constraints (ADRs)
4. `docs/RPC-CONTRACT.md` — Wire protocol between Figma plugin and local bridge
5. `docs/SRS.md` — Functional/non-functional requirements and Milestones `M1`–`M6`
6. `docs/TEST-PLAN.md` — Golden fixtures and offline TDD acceptance criteria

## 1. Non-Negotiable Guardrails

- **Zero Figma REST API / Dev Mode Dependency:** Never introduce `FIGMA_TOKEN`, `api.figma.com` calls, or Dev Mode-only APIs anywhere in the codebase. Everything must run on Figma Desktop Free Plan via the local Plugin API bridge.
- **Code-Mode First (No Raw MCP Bloat):** Expose capabilities via `@figslice/sdk` (typed TypeScript API) and `figslice` CLI. Do NOT create per-operation MCP tools. Only Milestone `M6` may add an optional 2-tool Code-Mode MCP wrapper (`inspect_sdk`, `run_script`). Full Figwright parity is native through the vendored compatibility layer (`figwrightCall`, `figwrightTools`, lazy `figwright` in `run_script` and CLI); the sidecar proxy (`figslice figwright --sidecar`, `createFigwrightToolkit`) stays as an optional fallback. Never expose a 147-tool MCP catalog.
- **Strict Loopback Security:** `packages/bridge` MUST bind exclusively to `127.0.0.1` and validate `Host`, `Origin`, and timing-safe Bearer tokens. `packages/plugin/manifest.json` MUST allow only `http://localhost:3891` and `ws://localhost:3891` (hostname form: Figma's validator rejects IP literals).
- **Figma Sandbox Bundle Constraint:** `packages/plugin/src/code.ts` MUST be bundled with `esbuild` as a single-file **IIFE** (`format: 'iife'`, `target: 'es2020'`). Never emit ESM `import`/`export` statements into the compiled Figma plugin main script.
- **Pure JS Image Pipeline:** Use `pngjs`, `pixelmatch`, `ssim.js`, and `culori` per `docs/DECISIONS.md`. Do NOT add native C++/N-API image dependencies (`sharp`, `canvas`) that break cross-platform `npx` installs.
- **CLI `stdout` Purity:** When `--json` is passed to any CLI command, write ONLY valid JSON to `stdout`. Route all diagnostics, spinners, and warnings to `stderr`.
- **Token Budget Discipline:** `VerifyReport` JSON MUST remain `< 2,000` tokens. Never embed base64 images inside JSON responses; always write PNG artifacts to disk and return file paths.

## 2. Coding Standards

- **Package Manager:** `pnpm` only. Do not commit `package-lock.json` or `yarn.lock`.
- **TypeScript:** Strict mode enabled (`strict: true`, `noUncheckedIndexedAccess: true`). Avoid `any`; use `unknown` + Zod parsing at all RPC, file I/O, and CLI boundaries.
- **Module Format:** ESM (`"type": "module"`) for all Node/Bun packages (`protocol`, `bridge`, `pruner`, `verify`, `sdk`, `cli`). Only `packages/plugin` compiles `code.ts` to IIFE.
- **Upstream MIT Attribution:** When adapting patterns from `awdr74100/figwright`, `M00N7682/imugi`, `kosaki08/uimatch`, `jeltehomminga/figma-design-skills`, or `tercumantanumut/sunnysideFigma-Context-MCP`, preserve MIT attribution notes in `NOTICE` / `README.md`.

## 3. Standard Commands

Run these commands from the repository root after every meaningful change:

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

For targeted package iteration during a milestone:

```bash
pnpm --filter @figslice/<package> test
pnpm --filter @figslice/<package> build
```

## 4. Milestone Execution Discipline

- Execute `docs/SRS.md` milestones **strictly in order (`M1` → `M2` → `M3` → `M4` → `M5` → `M6` → `M7`)**. `M7` adds authoring ops behind the same 2-tool MCP surface; never turn them into per-operation MCP tools.
- Never mark a milestone done until its exact verification gate passes locally with zero skipped tests.
- Never weaken assertions, loosen `DFS` thresholds, or disable TypeScript strict checks to make a failing test pass.
- Keep `pnpm test` 100% offline using `fixtures/` (no live Figma Desktop or external network calls in automated tests).
