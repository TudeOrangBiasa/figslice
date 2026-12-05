# TEST-PLAN.md — Offline TDD & Golden Fixtures Specification

All automated tests MUST run **100% offline** via `pnpm test` (Vitest) without requiring Figma Desktop or external internet access.

## 1. Test Coverage Matrix by Package

| Package | Test Type | Mandatory Scenarios | 
| ----- | ----- | ----- | 
| `@figslice/protocol` | Unit | Zod schema parse/reject round-trips for `PrunedDesignSpec`, `VerifyReport`, and all RPC frames. | 
| `@figslice/pruner` | Unit + Snapshot | Hidden/zero-opacity node removal, single-child unstyled wrapper flattening, relative coordinate normalization, float rounding (2 decimals), SHA-256 asset deduplication, and CSS/Tailwind token mapping. | 
| `@figslice/verify` | Integration (Playwright) | Exact-match HTML fixture (`DFS >= 99`, `DONE`), intentional-drift HTML fixture (`ACTION_REQUIRED`, exact `DRIFT`/`HARDCODED`/`MISSING` verdicts, heatmap + crop pairs generated), CIEDE2000 reference pair accuracy (`±0.01`), and deterministic repeat capture (`pixelDiffRatio === 0`). | 
| `@figslice/bridge` | Integration (Local WS) | Loopback `Host` rejection (`403`), missing/wrong Bearer token (`401`), valid RPC round-trip (`200`), heartbeat `busy: true` keep-alive, and 10s simulated disconnect + reconnect resume. | 
| `@figslice/plugin` | Build + Sandbox Harness | `esbuild` IIFE build succeeds, output has zero `import`/`export` statements, `manifest.json` contains ONLY loopback domains, and the built bundle runs `extractSelection` in a Node child process with `btoa`, `crypto`, `TextEncoder`, and `Buffer` deleted, using nodes whose `name` is a prototype getter. The harness asserts a decodable `ref.png`, SVG and PNG assets keyed by node id with matching SHA-256, `pendingRef` on an oversized frame, chunked `exportNodeAsset` reassembly, workspace validation of the wire tree, and no `undefined` node names. Mocked unit tests alone do not satisfy this gate. | 
| `@figslice/cli` | E2E (Subprocess) | Exit codes `0` (pass), `1` (drift/preflight issue), `2` (error/missing selector); `--json` stdout parses cleanly via `JSON.parse()` with zero stray log lines; `VerifyReport` JSON token count `< 2,000`. | 

## 1b. Authoring (`applyEdit`)

- Unit: every op (`create`, `update`, `move`, `resize`, `delete`) against a mock PluginAPI, one `commitUndo` per call, partial batch committed on failure. `update` covers text/font/PIL, strokes, shadows/blurs, and auto-layout fields.
- Unit: `readNode` returns a validated subtree and rejects a missing id.
- Unit: pages list/create/switch, and image creation plus fill replacement from base64, against the mock PluginAPI.
- Unit: style create/list/apply/delete for paint, text, and effect; variable collection/variable creation, value updates, node-field binding, and paint-color binding.
- Unit: component create/convert, instance create/swap/detach, component properties and values, list envelopes, and variant set combination.
- Unit: annotation categories and node annotations, node search by name/type/page, original image-fill bytes with mime and checksum, and PDF export.
- Unit: prototype reactions and flow starting points; motion style listing, application, removal, and playhead.
- Unit: 3D transform update, FigJam connector creation from node and position endpoints, and library collection/variable listing plus component, style, and variable import.
- CLI integration: baseline diff writes the baseline, passes an unchanged render, fails drift above the pixel-ratio cap, respects a raised cap, and reports size mismatch with artifacts.
- Unit: protocol rejects an empty batch and an unknown op.
- Live: `figslice` SDK `applyEdit` against the real plugin creates a frame, moves and resizes it, then deletes it, all undoable as one step per call.
- Native Figwright parity: the catalog has 147 tools; the plugin registers exactly the 139 sandbox tools and the SDK owns the 8 Node-side tools; `figwrightCall` dispatches through the bridge; server tools cover project analysis, component scan, screenshots, use_file, and design snapshots.
- Sidecar: a fake `figwright-mcp` speaks newline-delimited JSON-RPC over stdio. SDK and CLI tests assert `tools/list`, `tools/call`, `run_script` access through the lazy proxy, pure `--json` stdout, and a clear install message when the binary is missing. The real Figwright plugin remains an operator proof.

## 2. Golden Fixture 1: Pruner (`fixtures/figma/pricing-card.raw.json`)

Agents MUST create this minimal raw Figma tree fixture in Milestone `M2` to test `packages/pruner`:

```
{
  "id": "10:1",
  "name": "PricingCard",
  "type": "FRAME",
  "visible": true,
  "opacity": 1,
  "absoluteBoundingBox": { "x": 120, "y": 80, "width": 320, "height": 220 },
  "layoutMode": "VERTICAL",
  "itemSpacing": 16,
  "paddingTop": 24,
  "paddingRight": 24,
  "paddingBottom": 24,
  "paddingLeft": 24,
  "css": {
    "background": "#FFFFFF",
    "border-radius": "12px",
    "border": "1px solid #CBD5E1"
  },
  "children": [
    {
      "id": "10:2",
      "name": "HiddenHelper",
      "type": "RECTANGLE",
      "visible": false,
      "opacity": 1,
      "absoluteBoundingBox": { "x": 120, "y": 80, "width": 320, "height": 20 }
    },
    {
      "id": "10:3",
      "name": "RedundantWrapper",
      "type": "GROUP",
      "visible": true,
      "opacity": 1,
      "absoluteBoundingBox": { "x": 144, "y": 104, "width": 272, "height": 28 },
      "children": [
        {
          "id": "10:4",
          "name": "PlanTitle",
          "type": "TEXT",
          "visible": true,
          "opacity": 1,
          "characters": "Pro Plan",
          "absoluteBoundingBox": { "x": 144, "y": 104, "width": 272, "height": 28 },
          "css": {
            "color": "#0F172A",
            "font-family": "Inter",
            "font-size": "20px",
            "font-weight": "600",
            "line-height": "28px"
          }
        }
      ]
    },
    {
      "id": "10:5",
      "name": "CheckIcon",
      "type": "VECTOR",
      "visible": true,
      "opacity": 1,
      "absoluteBoundingBox": { "x": 144, "y": 148, "width": 16, "height": 16 },
      "assetHash": "a1b2c3d4"
    }
  ]
}

```

### Expected Pruned Assertions (`pricing-card.expected.json`)

* `HiddenHelper` (`10:2`) MUST be stripped.

* `RedundantWrapper` (`10:3`) MUST be flattened so `PlanTitle` (`10:4`) is a direct child of `PricingCard`.

* `PlanTitle.box` MUST be normalized relative to root `(120, 80)` → `{ x: 24, y: 24, width: 272, height: 28 }`.

* With token map `{ "#0F172A": "var(--ink)", "#FFFFFF": "var(--paper)" }`, `PlanTitle.tokens.color` MUST equal `"var(--ink)"`.

* `CheckIcon` MUST resolve `assetPath` to `"assets/check-icon-a1b2c3d4.svg"`.

## 3. Golden Fixture 2: Verify Engine (`fixtures/html/`)

In Milestone `M3`, serve two static local HTML pages via an ephemeral `127.0.0.1` HTTP server inside Vitest and compare both against a generated reference PNG of `pricing-card-exact.html` (viewport `320×220`, `scale: 1`):

### Case A: Exact Match (`pricing-card-exact.html`)

* Uses exact values from `PricingCard`: `width: 320px; height: 220px; padding: 24px; gap: 16px; background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 12px;`, title `20px / 600 / #0F172A`.

* **Expected Result:** `status === "DONE"`, `dfs >= 99`, `metrics.pixelDiffRatio <= 0.005`, `metrics.highSeverityDrifts === 0`, `strategy === "NONE"`, CLI exit code `0`.

### Case B: Intentional Drift (`pricing-card-drift.html`)

* Introduces 3 deliberate defects:

  1. Card `padding-top: 16px` instead of `24px` (`DRIFT`, severity `high`).

  2. Title `font-size: 16px` instead of `20px` (`DRIFT`, severity `high`).

  3. Card `background-color: #F8FAFC` (not in token map) instead of `#FFFFFF` (`HARDCODED`, severity `medium` or `high`).

* **Expected Result:**

  * `status === "ACTION_REQUIRED"`, `strategy === "SURGICAL_PATCH"` (or `FULL_REWRITE` if `dfs < 70`), CLI exit code `1`.

  * `drifts` array explicitly contains entries for `paddingTop` (`expected: 24px`, `actual: 16px`), `fontSize` (`expected: 20px`, `actual: 16px`), and `backgroundColor` with `verdict: "HARDCODED"` and numeric `deltaE > 0`.

  * `artifacts.heatmapPng` exists on disk and `artifacts.cropPairs.length >= 1`.

## 4. CI Verification Checklist

Before tagging any release or completing Milestone `M6`, verify all checks pass offline:

1. `pnpm typecheck` exits `0`.

2. `pnpm lint` exits `0`.

3. `pnpm test` exits `0` with zero skipped tests.

4. `pnpm build` exits `0` and `packages/plugin/dist/code.js` passes static IIFE + loopback-manifest assertions.

5. Serialized `VerifyReport` JSON on Case B measures `< 2,000` tokens (`chars / 4 < 2000`).