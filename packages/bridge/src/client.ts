import { randomUUID } from "node:crypto";
import type { ErrorCode, RpcMethod } from "@figslice/protocol";

/** Local RPC client used by the SDK and CLI. Speaks only to 127.0.0.1. */
export class BridgeClient {
  constructor(
    private readonly opts: { port: number; token: string; baseUrl?: string }
  ) {}

  private url(path: string): string {
    const base = this.opts.baseUrl ?? `http://127.0.0.1:${this.opts.port}`;
    return `${base}${path}`;
  }

  private headers(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.opts.token}`
    };
  }

  async health(): Promise<{ ok: boolean; pluginConnected: boolean; sessionId: string; uptimeMs: number }> {
    const res = await fetch(this.url("/health"));
    if (!res.ok) throw new Error(`health check failed with ${res.status}`);
    return (await res.json()) as { ok: boolean; pluginConnected: boolean; sessionId: string; uptimeMs: number };
  }

  async call(method: RpcMethod, params: Record<string, unknown>, reqId = randomUUID()): Promise<unknown> {
    const res = await fetch(this.url("/rpc"), {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ reqId, method, params })
    });
    const frame = (await res.json()) as
      | { reqId: string; ok: true; result: unknown }
      | { reqId: string; ok: false; error: { code: ErrorCode; message: string } };
    if (!frame.ok) {
      const err = new Error(`${frame.error.code}: ${frame.error.message}`) as Error & {
        code: ErrorCode;
      };
      err.code = frame.error.code;
      throw err;
    }
    return frame.result;
  }
}
