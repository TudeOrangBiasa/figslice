import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

export type FigwrightTool = {
  name: string;
  description?: string;
  inputSchema?: unknown;
};

export type FigwrightCallResult = {
  content?: Array<{ type: string; text?: string; [key: string]: unknown }>;
  structuredContent?: unknown;
  isError?: boolean;
  [key: string]: unknown;
};

export type FigwrightToolkit = {
  /** The full tool catalog (147 tools in Figwright 0.8), fetched on demand. */
  tools(): Promise<FigwrightTool[]>;
  /** Call one tool by name. Arguments are the tool's input schema. */
  call(name: string, args?: Record<string, unknown>): Promise<FigwrightCallResult>;
  close(): void;
};

export type FigwrightToolkitOptions = {
  /** Binary to spawn. Defaults to FIGSLICE_FIGWRIGHT_MCP, then `figwright-mcp`. */
  command?: string;
  /** Arguments for the binary. Defaults to FIGSLICE_FIGWRIGHT_ARGS (JSON array), then []. */
  args?: string[];
  cwd?: string;
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 30_000;
const PROTOCOL_VERSION = "2024-11-05";

function resolveArgs(options: FigwrightToolkitOptions): string[] {
  if (options.args !== undefined) return options.args;
  const raw = process.env["FIGSLICE_FIGWRIGHT_ARGS"];
  if (raw === undefined || raw === "") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every((v): v is string => typeof v === "string") ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Client for the Figwright MCP server over stdio. FigSlice keeps its own
 * 2-tool MCP surface; this proxy is what exposes Figwright's full catalog to
 * Code-Mode scripts without loading 147 tool schemas into the agent context.
 */
export function createFigwrightToolkit(options: FigwrightToolkitOptions = {}): FigwrightToolkit {
  const command = options.command ?? process.env["FIGSLICE_FIGWRIGHT_MCP"] ?? "figwright-mcp";
  const child: ChildProcessWithoutNullStreams = spawn(command, resolveArgs(options), {
    cwd: options.cwd,
    stdio: ["pipe", "pipe", "pipe"]
  });

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  let nextId = 1;
  let buffer = "";
  let stderrTail = "";
  let spawnError: Error | undefined;
  let initialized = false;
  let closing = false;

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderrTail = `${stderrTail}${chunk}`.slice(-2000);
  });

  const failAll = (error: Error): void => {
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(error);
      pending.delete(id);
    }
  };

  child.on("error", (err: NodeJS.ErrnoException) => {
    spawnError =
      err.code === "ENOENT"
        ? new Error(
            `Figwright MCP not found (${command}). Install it with "npm i -g @figwright/mcp", or set FIGSLICE_FIGWRIGHT_MCP to the binary.`
          )
        : err;
    failAll(spawnError);
  });
  child.on("exit", (code) => {
    failAll(new Error(`Figwright MCP exited (code ${code ?? "null"}). ${stderrTail}`.trim()));
  });

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    for (;;) {
      const newline = buffer.indexOf("\n");
      if (newline < 0) break;
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line === "") continue;
      let message: { id?: number; result?: unknown; error?: { message?: string } };
      try {
        message = JSON.parse(line) as { id?: number; result?: unknown; error?: { message?: string } };
      } catch {
        continue;
      }
      if (typeof message.id !== "number") continue;
      const entry = pending.get(message.id);
      if (entry === undefined) continue;
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error !== undefined) entry.reject(new Error(message.error.message ?? "Figwright call failed."));
      else entry.resolve(message.result);
    }
  });

  function send(payload: Record<string, unknown>): void {
    if (closing) throw new Error("Figwright toolkit is closed.");
    if (spawnError !== undefined) throw spawnError;
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...payload })}\n`);
  }

  function request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = nextId++;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Figwright ${method} timed out after ${timeoutMs}ms.`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    try {
      send({ id, method, params });
    } catch (err) {
      pending.delete(id);
      clearTimeout(timer);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
    return promise;
  }

  async function ensureInitialized(): Promise<void> {
    if (initialized) return;
    await request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "figslice", version: "0.1.0" }
    });
    send({ method: "notifications/initialized" });
    initialized = true;
  }

  return {
    async tools() {
      await ensureInitialized();
      const result = (await request("tools/list", {})) as { tools?: FigwrightTool[] };
      return result.tools ?? [];
    },
    async call(name: string, args: Record<string, unknown> = {}) {
      await ensureInitialized();
      return (await request("tools/call", { name, arguments: args })) as FigwrightCallResult;
    },
    close() {
      if (closing) return;
      closing = true;
      failAll(new Error("Figwright toolkit closed."));
      child.stdin.end();
      child.kill();
    }
  };
}
