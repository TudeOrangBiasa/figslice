import { buildTokenTables, createFigSlice, loadConfig } from "@figslice/sdk";
import { log, printJson, setExit } from "../output.js";

export type PreflightOptions = { fix?: boolean; node?: string[]; json?: boolean; port?: number; token?: string };

export async function preflightCommand(cwd: string, opts: PreflightOptions): Promise<void> {
  try {
    if ((opts.token ?? process.env["FIGSLICE_TOKEN"]) === undefined) {
      log("warning: no pairing token; set FIGSLICE_TOKEN or pass --token");
    }
    const fs = await createFigSlice({ port: opts.port, token: opts.token });
    const audit = await fs.preflight();
    if (opts.fix === true && !audit.clean) {
      const fixed = await fs.preflightFix(opts.node);
      const out = { ...audit, fixed };
      if (opts.json === true) printJson(out);
      else {
        for (const i of audit.issues) log(`- [${i.rule}] ${i.nodeName}: ${i.suggestion}`);
        log(`fixed ${fixed.fixedCount}, skipped ${fixed.skippedIds.length}`);
      }
      setExit(audit.clean ? 0 : 1);
      return;
    }
    if (opts.json === true) printJson(audit);
    else if (audit.clean) log("preflight clean");
    else for (const i of audit.issues) log(`- [${i.rule}] ${i.nodeName}: ${i.suggestion}`);
    setExit(audit.clean ? 0 : 1);
  } catch (err) {
    if (opts.json === true) printJson({ ok: false, error: err instanceof Error ? err.message : String(err) });
    else log(`preflight failed: ${err instanceof Error ? err.message : String(err)}`);
    setExit(2);
  }
}

export async function tokenTablesFor(cwd: string) {
  return buildTokenTables(cwd, await loadConfig(cwd));
}
