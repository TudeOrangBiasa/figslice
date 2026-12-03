import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createFigwrightToolkit, type FigwrightToolkit } from "../src/index.js";

const FAKE = join(__dirname, "../../../fixtures/figwright/fake-mcp.mjs");
const toolkits: FigwrightToolkit[] = [];

function fakeToolkit(): FigwrightToolkit {
  const toolkit = createFigwrightToolkit({ command: process.execPath, args: [FAKE], timeoutMs: 5000 });
  toolkits.push(toolkit);
  return toolkit;
}

afterEach(() => {
  for (const toolkit of toolkits.splice(0)) toolkit.close();
});

describe("createFigwrightToolkit", () => {
  it("lists and calls Figwright tools over stdio", async () => {
    const toolkit = fakeToolkit();
    const tools = await toolkit.tools();
    expect(tools.map((t) => t.name)).toEqual(["ping", "create_frame"]);
    const ping = await toolkit.call("ping");
    expect(ping.content?.[0]?.text).toBe("pong");
    const frame = await toolkit.call("create_frame", { x: 1, y: 2 });
    expect(frame.structuredContent).toEqual({ x: 1, y: 2 });
    const unknown = await toolkit.call("nope");
    expect(unknown.isError).toBe(true);
  });

  it("names the install step when the binary is missing", async () => {
    const toolkit = createFigwrightToolkit({ command: "figslice-definitely-missing", timeoutMs: 2000 });
    toolkits.push(toolkit);
    await expect(toolkit.tools()).rejects.toThrow(/Install it with/);
  });
});
