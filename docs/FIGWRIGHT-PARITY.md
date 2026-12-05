# Native Figwright parity

FigSlice exposes all 147 tools from Figwright 0.8.1 without installing
`figwright-mcp` and without loading Figwright's plugin. The MCP surface stays at
the two Code-Mode tools (`inspect_sdk`, `run_script`).

## Split

| Layer | Count | Location |
|---|---|---|
| Figma sandbox handlers | 139 | `packages/plugin/src/vendor/figwright/sandbox` |
| Node-side tools | 8 | `packages/sdk/src/vendor/figwright-server` |
| Catalog and schemas | 147 | `packages/sdk/src/figwright-catalog.json` |

The Node-side eight are `save_screenshots`, `use_file`, `analyze_project`,
`scan_components`, `component_map`, `token_map`, `icon_map`, and
`design_diff`. Everything else dispatches through the plugin.

## API

```ts
const fs = await createFigSlice();
const tools = fs.figwrightTools();              // full catalog, on demand
const { result } = await fs.figwrightCall({
  tool: "create_frame",
  args: { name: "Hero", width: 1440, height: 900 },
  requestId: "build-hero-1"                     // optional write dedupe
});
```

The CLI mirrors it:

```sh
figslice figwright tools --json
figslice figwright call get_design_context --args '{"nodeId":"10:42"}' --json
```

`run_script` gets a lazy `figwright` object with `tools()` and `call()`. The
old sidecar proxy remains available with `--sidecar` or
`createFigwrightToolkit`.

## Transport notes

- The bridge is JSON. Export tools always take their base64 branch; a
  `binary: true` argument is dropped so a `Uint8Array` never reaches
  `JSON.stringify`.
- Write handlers keep upstream idempotency (`requestId`) and one undo step per
  write.
- Long reads yield through the panel with Figwright's host-yield messages; the
  FigSlice UI answers them so the editor keeps painting.

## Source and regeneration

The vendored code comes from `awdr74100/figwright` at
`53b0fdd2b726c1b9e1d7080bc04b3e04aaa68b1d` (MIT, licenses preserved in each
vendor directory). Only import specifiers and the wire dispatcher differ.

```sh
node scripts/vendor-figwright.mjs <figwright-checkout>
node scripts/vendor-figwright-server.mjs <figwright-checkout>
```

The catalog was dumped from `@figwright/mcp` 0.8.1 `tools/list`.

## Tests

- `packages/plugin/test/figwright-parity.test.ts` asserts the catalog has 147
  names, the plugin registers exactly the 139 sandbox names, and the remaining
  eight are the Node-side set.
- `packages/sdk/test/figwright-server.test.ts` exercises project analysis,
  component scanning, screenshot writing, `use_file`, and design snapshots.
- `packages/plugin/test/code.test.ts` dispatches `get_selection` and
  `set_opacity` through `figwrightCall`.
- `packages/cli/test/figwright-cli.test.ts` calls a native tool through a real
  loopback bridge and keeps the sidecar behind `--sidecar`.
