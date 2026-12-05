# RPC-CONTRACT.md — Local Loopback Wire Protocol & Error Codes

This document defines the exact wire protocol between `packages/plugin` (Figma Desktop), `packages/bridge` (Loopback Relay), and `packages/sdk` / `packages/cli`. All payloads MUST be validated with Zod schemas from `packages/protocol`.

## 1. Endpoints & Security Headers

Default bind address: `127.0.0.1:3891` (override via `FIGSLICE_PORT`). Never bind `0.0.0.0`.

| Endpoint | Transport | Caller | Required Validation |
|---|---|---|---|
| `ws://localhost:3891/ws` | WebSocket | Figma Plugin UI (`ui.html`) | `Host` is loopback; `Origin` is `null` or Figma sandbox; query/first auth frame carries valid pairing token. The UI dials `localhost`, because Figma's manifest validator accepts hostnames, not IP literals. |
| `POST http://127.0.0.1:3891/rpc` | HTTP JSON | `@figslice/sdk` / `figslice` CLI | `Host` is loopback; `Content-Type: application/json`; `Authorization: Bearer <token>` verified via `crypto.timingSafeEqual`. |
| `GET http://127.0.0.1:3891/health` | HTTP JSON | SDK / CLI / Plugin UI | `Host` is loopback; returns `{ ok, pluginConnected, sessionId, uptimeMs }` (never exposes token). |

## 2. Message Envelopes

### Request Frame (`bridge` → `plugin` over WS, or `sdk` → `bridge` over HTTP `/rpc`)
```json
{
  "reqId": "uuid-v4",
  "method": "extractSelection",
  "params": {
    "scale": 1,
    "includeAssets": true,
    "maxNodes": 1500
  }
}
```

### Success Response Frame
```json
{
  "reqId": "uuid-v4",
  "ok": true,
  "result": { }
}
```

### Error Response Frame
```json
{
  "reqId": "uuid-v4",
  "ok": false,
  "error": {
    "code": "EMPTY_SELECTION",
    "message": "No node is currently selected in Figma Desktop.",
    "details": { "pageName": "Pricing" }
  }
}
```

### Heartbeat Frames (WS Keep-Alive, Every 5 Seconds)
- Bridge sends: `{ "type": "ping", "ts": 1764520000000 }`
- Plugin replies: `{ "type": "pong", "ts": 1764520000000, "busy": false }`
- If `busy: true` (plugin is mid-traversal/export), bridge resets timeout and does NOT mark the plugin dead.

## 3. RPC Method Catalog

| Method | Direction | Params | Result Summary |
|---|---|---|---|
| `ping` | SDK → Bridge → Plugin | `{}` | `{ figmaFileName, pageName, selectionCount, pluginVersion }` |
| `getSelectionMeta` | SDK → Bridge → Plugin | `{}` | Array of `{ id, name, type, width, height, childCount }` for current selection |
| `preflightAudit` | SDK → Bridge → Plugin | `{}` | `{ clean: boolean, issues: Array<{ nodeId, nodeName, rule: 'NO_AUTO_LAYOUT' \| 'GENERIC_NAME' \| 'OVERLAPPING_SIBLINGS', suggestion }> }` |
| `preflightFix` | SDK → Bridge → Plugin | `{ nodeIds?: string[] }` | Applies safe Auto Layout wrapping in 1 undo step (`figma.commitUndo()`); returns `{ fixedCount, skippedIds }` |
| `extractSelection` | SDK → Bridge → Plugin | `{ scale: 1 \| 2, includeAssets: boolean, maxNodes?: number }` | `{ frameId, frameName, viewport, scale, rawTree, refPngBase64, refSha256, assets: Array<{ assetKey, role: 'svg' \| 'image', mime, base64, sha256 }>, pendingAssetIds?, pendingRef?, cssFailures? }` |
| `listPages` | SDK → Bridge → Plugin | `{}` | `{ pages: [{ id, name, current }], currentPageId }` |
| `createPage` | SDK → Bridge → Plugin | `{ name?: string }` | `{ pageId, name }`. Creates and switches to the page. |
| `setCurrentPage` | SDK → Bridge → Plugin | `{ pageId: string }` | `{ pageId }` |
| `createImage` | SDK → Bridge → Plugin | `{ base64, x, y, width, height, parentId?, name?, scaleMode?, cornerRadius? }` | `{ nodeId, imageHash }`. Base64 capped at 8MB. |
| `setImageFill` | SDK → Bridge → Plugin | `{ nodeId, base64, scaleMode? }` | `{ nodeId, imageHash }` |
| `manageStyles` | SDK → Bridge → Plugin | `{ action: 'list' }` or `{ action: 'create', type, name, paint? \| text? \| effect? }` or `{ action: 'apply', nodeId, type, styleId \| null }` or `{ action: 'delete', styleId }` | `{ styles? , styleId?, nodeId? }`. Local paint, text, and effect styles. |
| `manageVariables` | SDK → Bridge → Plugin | `{ action: 'list' }`, `createCollection`, `createVariable`, `setValue`, `bindNode`, `bindPaint` | `{ collections?, variables?, collectionId?, defaultModeId?, variableId?, modeId?, nodeId? }`. Local collections, values per mode, node-field and paint-color binding. |
| `manageLibrary` | SDK → Bridge → Plugin | `{ action: 'listCollections' }`, `listVariables` (needs `collectionKey`), `import` (needs `kind` and `key`) | `{ collections?, variables?, imported? }`. Imported components, styles, and variables must already be published in an enabled library. |
| `managePrototype` | SDK → Bridge → Plugin | `{ action: 'getReactions' }`, `setReactions`, `getFlowStartingPoints`, `setFlowStartingPoints` | `{ reactions?, points?, nodeId? }`. Reactions use typed triggers and node/back/close/URL actions. |
| `manageMotion` | SDK → Bridge → Plugin | `{ action: 'listStyles' }`, `applyStyle`, `removeStyle`, `playhead` | `{ styles?, appliedStyleId?, playheadPosition?, nodeId? }`. Motion is beta; raw keyframe tracks are not exposed yet. |
| `manageAnnotations` | SDK → Bridge → Plugin | `{ action: 'listCategories' }`, `addCategory`, `get`, `set`, `clear` | `{ categories?, annotations?, categoryId?, nodeId? }`. Dev Mode annotations and categories. |
| `searchNodes` | SDK → Bridge → Plugin | `{ query?, types?, pageId?, limit? }` | `{ nodes: [{ id, name, type, pageId }] }` |
| `getImageFill` | SDK → Bridge → Plugin | `{ nodeId, target?: 'fills'\|'strokes', index? }` | `{ nodeId, imageHash, mime, base64, sha256 }`. Original image bytes, capped at 6MB raw. |
| `manageComponents` | SDK → Bridge → Plugin | `{ action: 'list' }`, `create`, `createFromNode`, `createInstance`, `swap`, `detach`, `addProperty`, `setProperties`, `update`, `combineVariants` | `{ components?, sets?, componentId?, instanceId?, nodeId?, setId?, propertyId? }`. Local components, instances, properties, and variant sets. |
| `readNode` | SDK → Bridge → Plugin | `{ nodeId: string, maxNodes?: number }` | `{ tree, cssFailures? }`. Raw serialized subtree, validated by `serializedNodeSchema`; no pruning. |
| `applyEdit` | SDK → Bridge → Plugin | `{ ops: Array<Create \| Update \| Move \| Resize \| Delete \| Connector> }`. `update` also takes `transform3d` and `transformOrigin`; `connector` creates a FigJam connector from node or position endpoints. | `{ createdIds, updatedIds, deletedIds }`. One batch, one `figma.commitUndo()`; partial progress is committed on failure. |
| `exportNodeAsset` | SDK → Bridge → Plugin | `{ nodeId: string, format: 'SVG' \| 'PNG' \| 'PDF', scale?: 1 \| 2, offset?: number, maxBytes?: number }` | `{ assetKey, mime, base64, sha256, nextOffset? }`. `sha256` always covers the full asset; `nextOffset` means another chunk follows. |

## 4. Large Binary Payload Handling

- Maximum single WS frame size: **16 MB** (`maxPayload: 16 * 1024 * 1024`).
- If `extractSelection` payload exceeds **8 MB** (e.g., high-res hero images at `2x`), plugin MUST blank the `base64` of every entry in `assets` (they are all refetchable), return `pendingAssetIds: string[]`, and let `bridge`/`sdk` fetch each asset sequentially via `exportNodeAsset` using its `role` to pick SVG or PNG.
- If the payload is still over budget after that, plugin MUST also blank `refPngBase64` and set `pendingRef: true`; `sdk` refetches the frame PNG with `exportNodeAsset({ nodeId: frameId, format: 'PNG', scale })`. The node tree itself is never dropped.
- Every binary payload MUST include a lowercase hex `sha256` checksum; `sdk` recomputes it over the decoded bytes and fails the extract with `PLUGIN_ERROR` on a mismatch. `refPngBase64` carries `refSha256`.
- Large assets and the reference PNG travel in chunks through `exportNodeAsset`. Each chunk is at most 8 MB of bytes (~10.7 MB of base64), safely under the 16 MB frame cap, and `sha256` always covers the full asset so the SDK verifies after joining.
- The node tree itself is never chunked. A tree above 6 MB of UTF-8 is rejected with `NODE_TOO_LARGE`.

## 5. Canonical Error Codes

| Code | HTTP Status | CLI Exit Code | Meaning & Recovery Action |
|---|---|---|---|
| `UNAUTHORIZED` | `401` | `2` | Missing or invalid Bearer pairing token. Re-read token from active `figslice serve` session. |
| `FORBIDDEN_HOST` | `403` | `2` | Non-loopback `Host` or disallowed `Origin` header rejected (DNS rebinding guard). |
| `PLUGIN_DISCONNECTED` | `503` | `2` | No Figma plugin connected after 30s resume window. Open FigSlice plugin in Figma Desktop. |
| `EMPTY_SELECTION` | `400` | `2` | User has not selected a frame/component in Figma. Select 1 target node and retry. |
| `MULTI_SELECTION_UNSUPPORTED` | `400` | `2` | More than 1 top-level node selected for single-frame `extractSelection`. Select 1 root frame. |
| `NODE_TOO_LARGE` | `422` | `2` | Node count exceeds `maxNodes` (default `1500`), or the serialized tree exceeds 6 MB of UTF-8. Slice a narrower section or component. |
| `RPC_TIMEOUT` | `504` | `2` | Plugin did not respond within `60s` (not marked busy). Restart plugin in Figma. |
| `INVALID_PARAMS` | `400` | `2` | Zod validation failed on request parameters. |
| `PLUGIN_ERROR` | `500` | `2` | The plugin threw while serving the request (export failure, sandbox restriction, font missing). The message carries the raw error. |
| `SELECTOR_NOT_FOUND` | N/A (Verify) | `2` | Playwright could not find target CSS `selector` on the rendered page. |
| `FONT_LOAD_TIMEOUT` | N/A (Verify) | `2` | `document.fonts.ready` did not settle within `10s`. Verify local dev server font URLs. |
