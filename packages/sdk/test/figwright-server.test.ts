import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SERVER_ONLY_TOOLS, callServerTool } from "../src/figwright-server.js";
import catalog from "../src/figwright-catalog.json" with { type: "json" };

const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lz9GAAAAAElFTkSuQmCC";

const failDispatch = async (): Promise<unknown> => {
  throw new Error("this tool must not need the bridge");
};

describe("native Figwright server tools", () => {
  it("covers the catalog's eight server-side tools and no others", () => {
    expect(catalog.tools).toHaveLength(147);
    expect(Object.keys(SERVER_ONLY_TOOLS).sort()).toEqual(
      [
        "save_screenshots",
        "use_file",
        "analyze_project",
        "scan_components",
        "component_map",
        "token_map",
        "icon_map",
        "design_diff"
      ].sort()
    );
    const names = new Set(catalog.tools.map((tool) => tool.name));
    for (const name of Object.keys(SERVER_ONLY_TOOLS)) expect(names.has(name)).toBe(true);
  });

  it("analyzes a local project without a bridge", async () => {
    const root = mkdtempSync(join(tmpdir(), "figslice-analyze-"));
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { react: "^18.0.0" } }));
    const profile = (await callServerTool("analyze_project", { rootDir: root }, failDispatch)) as {
      rootDir: string;
      framework: string;
    };
    expect(profile.rootDir).toBe(root);
    expect(profile.framework).toBe("react");
  });

  it("scans local components with the vendored parser", async () => {
    const root = mkdtempSync(join(tmpdir(), "figslice-scan-"));
    writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { react: "^18.0.0" } }));
    writeFileSync(join(root, "Button.tsx"), "export function Button(props: { label: string }) { return <button>{props.label}</button>; }\n");
    const result = (await callServerTool("scan_components", { rootDir: root }, failDispatch)) as {
      components: Array<{ name: string }>;
    };
    expect(result.components.map((component) => component.name)).toContain("Button");
  });

  it("writes screenshot bytes through a JSON dispatch", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "figslice-shots-"));
    const dispatch = async (tool: string): Promise<unknown> => {
      expect(tool).toBe("get_screenshot");
      return { images: [{ nodeId: "1:1", format: "PNG", base64: PNG_1X1 }] };
    };
    const result = (await callServerTool(
      "save_screenshots",
      { nodeIds: ["1:1"], outDir, format: "PNG", scale: 1 },
      dispatch
    )) as { saved: Array<{ path: string | null }> };
    const saved = result.saved[0];
    expect(saved?.path).not.toBeNull();
    if (saved?.path == null) throw new Error("no saved path");
    expect(existsSync(saved.path)).toBe(true);
    expect(readFileSync(saved.path).toString("base64")).toBe(PNG_1X1);
  });

  it("creates and diffs a design baseline", async () => {
    const root = mkdtempSync(join(tmpdir(), "figslice-diff-"));
    let width = 100;
    const dispatch = async (tool: string): Promise<unknown> => {
      expect(tool).toBe("get_design_context");
      return { nodes: [{ id: "1:1", name: "Card", type: "FRAME", width, height: 100 }] };
    };
    const first = (await callServerTool("design_diff", { nodeId: "1:1", rootDir: root }, dispatch)) as {
      status: string;
    };
    expect(first.status).toBe("baseline-created");

    const second = (await callServerTool("design_diff", { nodeId: "1:1", rootDir: root }, dispatch)) as {
      status: string;
    };
    expect(second.status).toBe("no-changes");

    width = 120;
    const third = (await callServerTool("design_diff", { nodeId: "1:1", rootDir: root }, dispatch)) as {
      status: string;
      summary: { changed: number };
    };
    expect(third.status).toBe("diff");
    expect(third.summary.changed).toBeGreaterThan(0);
  });

  it("lists the connected file through use_file", async () => {
    const dispatch = async (): Promise<unknown> => ({
      files: [{ fileKey: "abc", fileName: "Site", currentPage: { id: "0:1", name: "Home" } }]
    });
    const result = (await callServerTool("use_file", {}, dispatch)) as {
      bound: unknown;
      files: Array<{ fileName: string }>;
    };
    expect(result.bound).toBeNull();
    expect(result.files[0]?.fileName).toBe("Site");
  });
});
