# FigSlice closed-loop slicing

Slice the selected Figma frame into a 1:1 component without flooding context.
Deterministic work runs in the CLI; the agent reads compact reports and patches
surgically. Bounded at three verify iterations, then stop honestly.

## 1. Pre-flight

Run `figslice preflight --json` against the selected frame. A non-clean audit
lists `NO_AUTO_LAYOUT`, `GENERIC_NAME`, or `OVERLAPPING_SIBLINGS` issues with
node coordinates. Offer one `--fix` run, which applies inside a single Figma
undo step, then re-audit. Exit 0 means clean, 1 means issues, 2 means the
bridge or selection is broken; fix the cause, never the flags.

## 2. Extract a spec table, never raw JSON

Run `figslice extract --out .figslice/current --json`. Read `spec.json`: the
tree is already pruned, root-relative, and rounded, with every binary replaced
by a local `assetPath`. Ground colors and spacing to repo tokens via
`figslice.config.json` before writing code. Never measure pixels off `ref.png`.

## 3. Build with mandatory token and asset binding

Implement from `spec.json`. Bind every exported asset to its local path and
every designed value to its repo token. A literal value where the token map
has an entry is a future `HARDCODED` drift; write the token now.

## 4. Verify and patch surgically

Run `figslice verify --url <preview> --selector <target> --spec .figslice/current --json`.
The report carries the Design Fidelity Score, the top 25 drifts sorted by
severity, and file paths to `diff-heatmap.png` plus side-by-side crop pairs.
Patch only the numerics the report names (`design: 24px -> rendered: 16px`),
re-run, and stop at the third iteration whatever the score. `DONE` needs
DFS at or above threshold with zero high-severity drifts; anything else stays
`ACTION_REQUIRED`.

## Authoring on the canvas

Slicing writes nothing to Figma. Native canvas access is `readNode(nodeId)` and
`applyEdit` on the SDK (node CRUD, text/fonts, strokes, effects, auto-layout),
plus `manageStyles`, `manageVariables`, `manageComponents`,
`manageAnnotations`, `managePrototype`, `manageMotion`, `manageLibrary`,
`searchNodes`,
`getImageFill`, `listPages`, `createImage`, and `exportNode`.
For tools not native yet, use `figslice figwright tools --json` to discover tools and
`figslice figwright call <tool> --args '<json>' --json` to run one. This proxies
Figwright's full catalog without loading its schemas. It needs Figwright's MCP
server and plugin installed; the native `applyEdit` SDK path works without them.

## Verdicts

See `references/drift-verdicts.md` for the five verdicts and the patch rule
each one implies.
