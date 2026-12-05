// Slim FigSlice copy: upstream's wire dispatcher is replaced by our bridge.
export type SandboxToolHandler = (params: unknown) => unknown | Promise<unknown>;
export type SandboxHandlers = Record<string, SandboxToolHandler>;

const WRITE_HANDLERS = new WeakSet<SandboxToolHandler>();
export const markWriteHandler = (handler: SandboxToolHandler): SandboxToolHandler => {
  WRITE_HANDLERS.add(handler);
  return handler;
};
export const isWriteHandler = (handler: SandboxToolHandler): boolean => WRITE_HANDLERS.has(handler);

const DEV_MODE_WRITES = new WeakSet<SandboxToolHandler>();
export const markDevModeWrite = (handler: SandboxToolHandler): SandboxToolHandler => {
  DEV_MODE_WRITES.add(handler);
  return handler;
};
export const isDevModeWrite = (handler: SandboxToolHandler): boolean => DEV_MODE_WRITES.has(handler);
