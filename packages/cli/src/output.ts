/** Diagnostics go to stderr, always. stdout carries machine output only. */
export function log(message: string): void {
  process.stderr.write(`${message}\n`);
}

export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

export function setExit(code: 0 | 1 | 2): void {
  process.exitCode = code;
}
