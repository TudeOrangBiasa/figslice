import { describe, expect, it } from "vitest";
import catalog from "../../sdk/src/figwright-catalog.json" with { type: "json" };
import { createSandboxHandlers } from "../src/vendor/figwright/sandbox/handlers/registry.js";

// Tools the Figwright server answers locally; they never reach the sandbox.
const SERVER_ONLY = new Set([
  "save_screenshots",
  "use_file",
  "analyze_project",
  "scan_components",
  "component_map",
  "token_map",
  "icon_map",
  "design_diff"
]);

describe("Figwright parity", () => {
  it("every advertised plugin tool has a native handler and nothing else is registered", () => {
    const handlers = createSandboxHandlers({} as typeof figma);
    const expected = catalog.tools.map((tool) => tool.name).filter((name) => !SERVER_ONLY.has(name));
    expect([...Object.keys(handlers)].sort()).toEqual(expected.sort());
    expect(catalog.tools).toHaveLength(147);
    expect(expected).toHaveLength(139);
  });
});
