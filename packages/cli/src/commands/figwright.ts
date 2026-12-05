import { createFigSlice, createFigwrightToolkit, figwrightTools } from "@figslice/sdk";
import { log, printJson, setExit } from "../output.js";

export type FigwrightCommandOptions = {
  action: string;
  tool?: string;
  args?: string;
  command?: string;
  sidecar?: boolean;
  port?: number;
  token?: string;
  json?: boolean;
};

function parseArgs(raw: string | undefined): Record<string, unknown> {
  const parsed: unknown = JSON.parse(raw === undefined || raw === "" ? "{}" : raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("--args must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

/**
 * Figwright's catalog natively by default; `--sidecar` keeps the old MCP
 * proxy. Agents discover tool names with `tools` and call them with `call`,
 * so no tool schemas are loaded into context up front.
 */
export async function figwrightCommand(options: FigwrightCommandOptions): Promise<void> {
  try {
    if (options.action === "tools") {
      const tools = options.sidecar === true ? await sidecarTools(options) : figwrightTools();
      const summary = tools.map((tool) => ({ name: tool.name, description: tool.description ?? "" }));
      if (options.json === true) printJson({ ok: true, count: summary.length, tools: summary });
      else for (const tool of summary) log(`${tool.name}  ${tool.description}`);
      setExit(0);
      return;
    }
    if (options.action === "call") {
      if (options.tool === undefined) throw new Error("call needs a tool name.");
      const args = parseArgs(options.args);
      if (options.sidecar === true || options.command !== undefined) {
        const toolkit = createFigwrightToolkit({ command: options.command });
        try {
          const result = await toolkit.call(options.tool, args);
          if (options.json === true) printJson({ ok: true, result });
          else log(result.content?.find((part) => typeof part.text === "string")?.text ?? JSON.stringify(result));
          setExit(result.isError === true ? 2 : 0);
        } finally {
          toolkit.close();
        }
        return;
      }
      const fs = await createFigSlice({ port: options.port, token: options.token });
      const result = await fs.figwrightCall({ tool: options.tool, args });
      if (options.json === true) printJson({ ok: true, tool: options.tool, result: result.result });
      else log(JSON.stringify(result.result));
      setExit(0);
      return;
    }
    throw new Error(`Unknown action "${options.action}". Use tools or call.`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (options.json === true) printJson({ ok: false, error: message });
    else log(`figwright failed: ${message}`);
    setExit(2);
  }
}

async function sidecarTools(options: FigwrightCommandOptions): Promise<Array<{ name: string; description?: string }>> {
  const toolkit = createFigwrightToolkit({ command: options.command });
  try {
    return await toolkit.tools();
  } finally {
    toolkit.close();
  }
}
