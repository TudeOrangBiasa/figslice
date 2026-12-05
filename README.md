# FigSlice — Code-Mode Slicing for Figma Free Plan

FigSlice turns a selected Figma frame into a 1:1 front-end component without a
Figma token, a Dev Mode seat, or REST calls. A local loopback bridge relays
the desktop plugin, a pruner compacts the node tree, and a Playwright verifier
scores the render and names surgical fixes. AI agents drive it through a typed
TypeScript SDK or four CLI commands and receive compact diff reports instead
of raw Figma JSON.

Status: working end-to-end local loop. See `docs/SRS.md` milestones `M1`–`M6`.

## Quickstart

```sh
npx figslice init
```

`init` installs headless Chromium once, writes `figslice.config.json`, and
unpacks the Figma plugin to `~/.figslice/plugin/`. Then in Figma Desktop:
`Plugins → Development → Import plugin from manifest`, pick that folder, and
open the FigSlice panel until it reads `Connected (127.0.0.1:3891)`.

```sh
figslice serve                                    # keep running in one terminal
figslice preflight                                 # optional Auto Layout audit
figslice extract --out .figslice/current          # spec.json + ref.png + assets
# ... build the component from spec.json ...
figslice verify --url http://localhost:3000/card --selector "[data-testid='card']" --spec .figslice/current
figslice diff 10:42 --baseline .figslice/baseline.png   # PASS/FAIL vs a saved PNG
```

`verify` exits `0` on `DONE` (DFS at or above threshold, default 96, with zero
high-severity drifts), `1` on `ACTION_REQUIRED`, and `2` on config, selector,
or bridge errors. With `--json`, stdout carries exactly one JSON document and
every log line goes to stderr. `diff --update` saves the current node render as
the baseline; later runs compare against it with pixelmatch and SSIM and write
the current render, a heatmap, and a small JSON report.

## Closed loop

Preflight, extract, build with token and asset binding, verify, patch the
named numerics, re-verify. Three iterations at most, then stop honestly. The
agent skill in `skills/figslice/SKILL.md` encodes the loop; verdict meanings
live in `skills/figslice/references/drift-verdicts.md`.

## Code Mode, not raw MCP

Agents with shell access use `@figslice/sdk` or the CLI. For MCP-only clients
without a shell, `figslice mcp` exposes exactly two Code-Mode tools over
stdio: `inspect_sdk` describes the SDK surface, `run_script` executes
JavaScript with only the SDK object visible. `run_script` runs inside
`node:vm` with a 30 second timeout and no `require`, `process`, timers, or
network. Hostile scripts fail closed with an error; they never gain host
access. See `packages/cli/src/mcp-codemode.ts`.

## Security model

The bridge binds `127.0.0.1` only, validates `Host` and `Origin`, and checks
the pairing Bearer token with a timing-safe compare. The token lives in
memory and is printed once at `serve` time; pass it back via `FIGSLICE_TOKEN`
or `--token`. The Figma manifest allows only the two loopback origins. The
plugin sandbox bundle is a single-file IIFE with no ESM import or export.

## Development

```sh
pnpm install
pnpm typecheck && pnpm lint && pnpm test
pnpm build
```

Tests run fully offline with golden fixtures. `docs/TEST-PLAN.md` is the
acceptance contract; `docs/BASELINES.md` records the perf baselines each PR
must hold. The driver skill in `.omp/skills/verify/` and the formal session
checker in `.omp/skills/bridge-session/` prove behavior and protocol.

## Authoring

Slicing is read-only. Native canvas access lives on `@figslice/sdk`:
`readNode(nodeId)` returns a raw subtree, and `applyEdit` batches create,
update, move, resize, and delete in one undo step. `update` covers text and
fonts, strokes, shadows and blurs, auto-layout, page management
(`listPages`, `createPage`, `setCurrentPage`), and image layers or fills
(`createImage`, `setImageFill`), local styles (`manageStyles`), local
variables with node and paint binding (`manageVariables`), and components,
instances, properties, and variant sets (`manageComponents`), Dev Mode
annotations (`manageAnnotations`), node search (`searchNodes`), original image
fills (`getImageFill`), `exportNode` for SVG, PNG, or PDF, prototype reactions
(`managePrototype`), Motion styles (`manageMotion`), 3D transforms, FigJam
connectors, and published-library imports (`manageLibrary`). All 147 Figwright
tools are also native: 139 run in the plugin through a vendored handler layer
(including Figma Draw, boolean/vector ops, slides, and the full style/variable
surface) and 8 Node-side tools cover project scans, token/component/icon maps,
screenshots, `use_file`, and design snapshots. `figslice figwright tools --json`
lists the catalog, `figslice figwright call <tool> --args '<json>' --json` runs
one, and `run_script` gets a lazy `figwright` object. The optional
`figwright-mcp` sidecar is still available with `--sidecar` or
`createFigwrightToolkit`; no global install is needed otherwise. The MCP
surface stays at two tools; the 147 schemas load only on demand.

## License

MIT. Upstream MIT patterns this work adapts are attributed in `NOTICE`:
[Figwright](https://github.com/awdr74100/figwright) (loopback relay and plugin
sandbox), [imugi](https://github.com/M00N7682/imugi) (visual diff and crop
pairs), [uiMatch](https://github.com/kosaki08/uimatch) (Design Fidelity Score
and ΔE2000 gating), [figma-design-skills](https://github.com/jeltehomminga/figma-design-skills)
(token drift taxonomy and the bounded iteration cap), and
[sunnysideFigma-Context-MCP](https://github.com/tercumantanumut/sunnysideFigma-Context-MCP)
(`getCSSAsync()` extraction on the Free Plan).
