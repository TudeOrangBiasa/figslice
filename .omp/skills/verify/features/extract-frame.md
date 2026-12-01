# Extract frame

## Sub-features

- `extractSelection` RPC over loopback HTTP plus WS relay to the Figma plugin.
- `getCSSAsync` capture, `ref.png` export at scale 1 or 2, vector clusters as SVG, bitmap fills as PNG or WebP.
- Pruner output: `spec.json` pruned and normalized, assets deduplicated by SHA-256.

## How to get to it (user POV)

Developer selects exactly one frame or component in Figma Desktop, then tells the agent to slice the current selection into a target file. The agent runs extract before writing any component code.

## Driving it with figslice CLI + Playwright

Drive from M4 (bridge plus plugin) plus M2 (pruner) onward. Select one frame in Figma Desktop, then `figslice extract --out .figslice/current --json`. Check `spec.json` parses against `@figslice/protocol`, `ref.png` decodes, repeated icons produce one `assets/<slug>-<shortHash>.<ext>` file with identical `assetPath` links, hidden and zero-opacity nodes are gone, coordinates are root-relative with 2-decimal rounding. Multi-selection must fail with `MULTI_SELECTION_UNSUPPORTED`, empty selection with `EMPTY_SELECTION`. Payloads over 8 MB switch to `pendingAssetIds` plus sequential `exportNodeAsset` fetches with `sha256` verified per asset.

## Gotchas

- Single-child unstyled `GROUP` or `FRAME` wrappers flatten; a test that asserts wrapper survival is wrong, not the pruner.
- `maxNodes` default 1500; wider frames must fail with `NODE_TOO_LARGE`, never silently truncate.
- Fixture seed: `fixtures/figma/pricing-card.raw.json` in `docs/TEST-PLAN.md`. `HiddenHelper` strips, `RedundantWrapper` flattens, `PlanTitle.box` becomes `{x:24,y:24,width:272,height:28}`.
