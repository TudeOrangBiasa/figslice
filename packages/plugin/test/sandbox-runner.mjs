/* global process */
// Runs the built plugin bundle in an environment shaped like Figma's main-thread
// sandbox: no browser globals, and nodes whose `name` is a prototype getter.
import { readFileSync } from "node:fs";

const [bundlePath, scenario = "assets"] = process.argv.slice(2);

const nodesById = new Map();

const fakeFigma = {
  root: { name: "Sandbox" },
  currentPage: { name: "Page", selection: [] },
  // The manifest sets documentAccess: "dynamic-page", so the sync lookup throws.
  getNodeById: () => {
    throw new Error("Cannot call figma.getNodeById with documentAccess: dynamic-page");
  },
  getNodeByIdAsync: async (id) => nodesById.get(id) ?? null,
  commitUndo: () => {},
  ui: { onmessage: undefined, postMessage: (msg) => fakeFigma.posted.push(msg) },
  showUI: () => {},
  posted: []
};

class FakeNode {
  constructor(spec) {
    Object.assign(this, spec);
  }
}

Object.defineProperty(FakeNode.prototype, "name", {
  get() {
    return this._name;
  }
});

function bigPng(bytes) {
  const buf = new Uint8Array(bytes);
  buf.set([137, 80, 78, 71, 13, 10, 26, 10]);
  return buf;
}

function node(spec) {
  return new FakeNode({ visible: true, opacity: 1, ...spec });
}

const icon = node({
  id: "g1",
  _name: "CheckIcon",
  type: "GROUP",
  width: 32,
  height: 16,
  absoluteBoundingBox: { x: 8, y: 8, width: 32, height: 16 },
  children: [
    node({ id: "v1", _name: "Path1", type: "VECTOR", absoluteBoundingBox: { x: 8, y: 8, width: 16, height: 16 } }),
    node({ id: "v2", _name: "Path2", type: "VECTOR", absoluteBoundingBox: { x: 24, y: 8, width: 16, height: 16 } }),
    node({
      id: "v3",
      _name: "HiddenLabel",
      type: "TEXT",
      visible: false,
      absoluteBoundingBox: { x: 8, y: 8, width: 1, height: 1 }
    })
  ]
});
icon.getCSSAsync = async () => ({});
icon.exportAsync = async () => new TextEncoderless().encode("<svg/>");

class TextEncoderless {
  encode(text) {
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return bytes;
  }
}

const image = node({
  id: "img1",
  _name: "Hero",
  type: "RECTANGLE",
  width: 120,
  height: 80,
  absoluteBoundingBox: { x: 8, y: 40, width: 120, height: 80 },
  fills: [{ type: "IMAGE", visible: true }]
});
image.getCSSAsync = async () => ({});
image.exportAsync = async () => bigPng(64);

const photoCard = node({
  id: "card1",
  _name: "PhotoCard",
  type: "FRAME",
  width: 200,
  height: 120,
  absoluteBoundingBox: { x: 140, y: 40, width: 200, height: 120 },
  fills: [{ type: "IMAGE", visible: true }],
  children: [
    node({
      id: "card1text",
      _name: "Caption",
      type: "TEXT",
      absoluteBoundingBox: { x: 148, y: 48, width: 100, height: 20 }
    })
  ]
});
photoCard.getCSSAsync = async () => ({});
photoCard.exportAsync = async () => bigPng(16);

const broken = node({
  id: "b1",
  _name: "Broken",
  type: "RECTANGLE",
  absoluteBoundingBox: { x: 200, y: 40, width: 20, height: 20 }
});
broken.getCSSAsync = async () => {
  throw new Error("css unavailable");
};

const refBytes = scenario === "heavy" ? bigPng(7 * 1024 * 1024) : bigPng(32);
const root = node({
  id: "10:1",
  _name: "PricingCard",
  type: "FRAME",
  width: 320,
  height: 200,
  absoluteBoundingBox: { x: 0, y: 0, width: 320, height: 200 },
  layoutMode: "NONE",
  itemSpacing: 0,
  paddingTop: 0,
  paddingRight: 0,
  paddingBottom: 0,
  paddingLeft: 0,
  children: [icon, image, broken, photoCard]
});
root.getCSSAsync = async () => ({ background: "#ffffff" });
root.exportAsync = async (opts) => (opts.format === "SVG" ? new TextEncoderless().encode("<svg/>") : refBytes);

fakeFigma.currentPage.selection = [root];
for (const n of [root, icon, image, photoCard, broken, ...icon.children]) nodesById.set(n.id, n);

// Figma's sandbox exposes no browser APIs. Remove them before the bundle loads.
for (const key of ["btoa", "atob", "crypto", "TextEncoder", "TextDecoder", "Buffer", "fetch"]) {
  try {
    delete globalThis[key];
  } catch {
    /* non-configurable in this runtime */
  }
}

Object.assign(globalThis, { figma: fakeFigma, __html__: "<html></html>" });

const bundle = readFileSync(bundlePath, "utf8");
new Function(bundle)();

await globalThis.figma.ui.onmessage({ reqId: "r1", method: "extractSelection", params: {} });
const extractReply = fakeFigma.posted.at(-1);

await globalThis.figma.ui.onmessage({
  reqId: "r2",
  method: "exportNodeAsset",
  params: { nodeId: "g1", format: "SVG" }
});
const assetReply = fakeFigma.posted.at(-1);

const chunks = [];
let chunkOffset = 0;
for (;;) {
  await globalThis.figma.ui.onmessage({
    reqId: `c${chunks.length}`,
    method: "exportNodeAsset",
    params: { nodeId: "g1", format: "SVG", maxBytes: 2, ...(chunkOffset === 0 ? {} : { offset: chunkOffset }) }
  });
  const chunkReply = fakeFigma.posted.at(-1);
  chunks.push(chunkReply);
  if (!chunkReply.ok || chunkReply.result.nextOffset === undefined) break;
  chunkOffset = chunkReply.result.nextOffset;
}

process.stdout.write(
  JSON.stringify({
    sandbox: {
      btoa: typeof globalThis.btoa,
      crypto: typeof globalThis.crypto,
      TextEncoder: typeof globalThis.TextEncoder,
      Buffer: typeof globalThis.Buffer
    },
    reply: extractReply,
    asset: assetReply,
    chunks
  })
);
