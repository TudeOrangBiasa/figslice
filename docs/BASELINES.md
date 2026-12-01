# Baselines (PR-01 protocol through PR-06 SDK/CLI)

Measured with `/usr/bin/time -p` on this machine. Later PRs fail above 2x without justification.

- `pnpm typecheck`: 2.07 s
- `pnpm --filter @figslice/protocol test`: 1.75 s (16 tests)
- `pnpm --filter @figslice/pruner test`: 1.89 s (15 tests, noisy-tree reduction >= 0.5 asserted)
- `pnpm --filter @figslice/verify test`: ~4 s (17 tests, 5 headless Chromium captures)
- `pnpm --filter @figslice/plugin test`: ~2 s (10 tests, esbuild IIFE bundle)
- `pnpm --filter @figslice/bridge test`: ~4 s (16 tests, live loopback sockets plus 300 ms busy hold)
- `pnpm --filter @figslice/sdk test`: ~5 s (4 tests, live bridge plus Chromium captures)
- `pnpm --filter @figslice/cli test`: ~7 s (1 test, full extract plus verify e2e)
