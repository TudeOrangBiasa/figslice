# Verify loop

## Sub-features

- Playwright capture at exact spec viewport and scale, `networkidle` plus `document.fonts.ready`.
- Visual diff: pixelmatch ratio, SSIM, red `diff-heatmap.png`, up to 5 side-by-side `crop-{n}.png` pairs.
- Computed-style diff with `PASS`, `DRIFT`, `HARDCODED`, `VARIANT`, `MISSING` verdicts and CIEDE2000 color deltas.
- DFS 0-100 and strategy `FULL_REWRITE`, `SURGICAL_PATCH`, or `NONE`.

## How to get to it (user POV)

After the agent writes the component, it runs verify against the local preview URL and a CSS selector, reads the compact JSON plus heatmap and crops, patches the named numerics, and re-runs until `DFS >= 96` with zero high-severity drifts or stops honestly at iteration 3.

## Driving it with figslice CLI + Playwright

Drive from M3 onward; full loop from M5. `figslice verify --url http://localhost:3000/pricing --selector "[data-testid='pricing-card']" --spec .figslice/current --json`. Every run writes `.figslice/proof/<run-id>/` with the report, all PNGs, and `proof.html`; open `proof.html` for the human visual check. Golden pair from `docs/TEST-PLAN.md`: Case A exact page gives `DONE`, `dfs >= 99`, `pixelDiffRatio <= 0.005`, exit `0`. Case B drift page gives `ACTION_REQUIRED`, entries for `paddingTop` 24px vs 16px, `fontSize` 20px vs 16px, `backgroundColor` `HARDCODED` with `deltaE > 0`, heatmap plus at least one crop pair on disk, exit `1`. Repeat Case A twice: second capture gives `pixelDiffRatio === 0`. Validate every report with `verify-report-check.mjs` before patching.

## Gotchas

- Viewport must equal `spec.viewport` exactly; a near-match viewport is a broken run, not a passing one.
- Missing selector is exit `2` (`SELECTOR_NOT_FOUND`), never exit `1`.
- Report over ~2,000 tokens or with inline base64 fails the run even when the score passes.
