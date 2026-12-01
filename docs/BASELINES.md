# Baselines (PR-01 protocol, PR-02 pruner, PR-03 verify, PR-04 scorer, PR-05 bridge)

Measured with `/usr/bin/time -p` on this machine. Later PRs fail above 2x without justification.

- `pnpm typecheck`: 2.07 s
- `pnpm --filter @figslice/protocol test`: 1.75 s (16 tests)
- `pnpm --filter @figslice/pruner test`: 1.89 s (14 tests, noisy-tree reduction >= 0.5 asserted)
- `pnpm --filter @figslice/verify test`: ~4 s (17 tests, 5 headless Chromium captures)
- `pnpm --filter @figslice/plugin test`: ~2 s (10 tests, esbuild IIFE bundle)
- `pnpm --filter @figslice/bridge test`: ~4 s (16 tests, live loopback sockets plus 300 ms busy hold)
