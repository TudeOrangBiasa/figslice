import { z } from "zod";
import { handleAnalyzeProject } from "./vendor/figwright-server/tools/analyze-project.js";
import { handleComponentMap } from "./vendor/figwright-server/tools/component-map.js";
import { handleDesignDiff } from "./vendor/figwright-server/tools/design-diff.js";
import { handleIconMap } from "./vendor/figwright-server/tools/icon-map.js";
import { handleScanComponents } from "./vendor/figwright-server/tools/scan-components.js";
import {
  handleSaveScreenshots,
  writeScreenshots,
  type ScreenshotRequest
} from "./vendor/figwright-server/tools/save-screenshots.js";
import { handleTokenMap } from "./vendor/figwright-server/tools/token-map.js";

export type ToolDispatcher = (toolName: string, args: unknown) => Promise<unknown>;

/** The eight Figwright tools the MCP server answers without the Figma sandbox. */
export const SERVER_ONLY_TOOLS: Readonly<Record<string, true>> = {
  save_screenshots: true,
  use_file: true,
  analyze_project: true,
  scan_components: true,
  component_map: true,
  token_map: true,
  icon_map: true,
  design_diff: true
};

const useFileSchema = z.object({
  fileName: z.string().optional(),
  sessionId: z.string().optional(),
  release: z.boolean().optional()
});

type ConnectedFile = { fileKey: string | null; fileName: string; currentPage: { id: string; name: string } };

/**
 * One bridge session means one open file, so claiming is implicit. The answer
 * still carries the same file list as Figwright's list_files.
 */
async function handleUseFile(args: unknown, dispatch: ToolDispatcher): Promise<unknown> {
  const parsed = useFileSchema.parse(args ?? {});
  const listed = (await dispatch("list_files", {})) as { files: ConnectedFile[] };
  if (parsed.fileName !== undefined && !listed.files.some((file) => file.fileName === parsed.fileName)) {
    throw new Error(`use_file: no connected file named "${parsed.fileName}"`);
  }
  // A single-session bridge has exactly one claimable file; any sessionId it
  // was given is that file. The claim itself is implicit, so bound stays null.
  return { bound: null, files: listed.files };
}

const saveSchema = z.object({
  nodeIds: z.array(z.string()),
  outDir: z.string(),
  format: z.enum(["PNG", "JPG", "SVG"]).optional(),
  scale: z.number().positive().optional()
});

/**
 * save_screenshots through a JSON bridge: request base64, never msgpack `bin`,
 * then land the bytes on disk with the vendored writer.
 */
async function handleSaveScreenshotsJson(dispatch: ToolDispatcher, rawArgs: unknown): Promise<unknown> {
  const args = saveSchema.parse(rawArgs);
  const request: ScreenshotRequest = { nodeIds: args.nodeIds, format: args.format ?? "PNG" };
  const shot = (await dispatch("get_screenshot", {
    nodeIds: request.nodeIds,
    format: request.format,
    scale: args.scale ?? 1
  })) as { images: Parameters<typeof writeScreenshots>[1] };
  return writeScreenshots(args.outDir, shot.images, request);
}

export async function callServerTool(
  tool: string,
  args: Record<string, unknown> | undefined,
  dispatch: ToolDispatcher
): Promise<unknown> {
  const raw = args ?? {};
  switch (tool) {
    case "analyze_project":
      return handleAnalyzeProject(raw);
    case "scan_components":
      return handleScanComponents(raw);
    case "component_map":
      return handleComponentMap(dispatch, raw);
    case "icon_map":
      return handleIconMap(dispatch, raw);
    case "token_map":
      return handleTokenMap(dispatch, raw);
    case "design_diff":
      return handleDesignDiff(dispatch, raw);
    case "save_screenshots":
      return handleSaveScreenshotsJson(dispatch, raw);
    case "use_file":
      return handleUseFile(raw, dispatch);
    default:
      throw new Error(`Unknown server-side Figwright tool: ${tool}`);
  }
}

export { handleSaveScreenshots };
