import { serveBridge } from "@figslice/sdk";
import { log, printJson, setExit } from "../output.js";

export type ServeOptions = { port?: number; json?: boolean };

/** Start the loopback relay. The pairing token lives in memory and stderr only. */
export async function serveCommand(opts: ServeOptions): Promise<void> {
  try {
    const { port, token, stop } = await serveBridge({ port: opts.port });
    if (opts.json === true) {
      printJson({ ok: true, port, token });
    } else {
      log(`FigSlice bridge on 127.0.0.1:${port}`);
      log(`FIGSLICE_TOKEN=${token}`);
    }
    setExit(0);
    await new Promise<void>((resolve) => {
      const shutdown = () => {
        void stop().then(() => resolve());
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    });
  } catch (err) {
    if (opts.json === true) printJson({ ok: false, error: err instanceof Error ? err.message : String(err) });
    else log(`serve failed: ${err instanceof Error ? err.message : String(err)}`);
    setExit(2);
  }
}
