import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // The sandbox harness and the 9MB pending-payload test are CPU-bound and
    // run in parallel with other packages during `pnpm test`.
    testTimeout: 30_000,
    hookTimeout: 30_000
  }
});
