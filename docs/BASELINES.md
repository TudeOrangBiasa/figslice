# Baselines (PR-01 root 76ace7b + protocol, PR-02 pruner, PR-03 verify)

Measured with `/usr/bin/time -p` on this machine. Later PRs fail above 2x without justification.

- `pnpm typecheck`: 2.07 s
- `pnpm --filter @figslice/protocol test`: 1.75 s (16 tests)
- `pnpm --filter @figslice/pruner test`: 1.89 s (14 tests, noisy-tree reduction >= 0.5 asserted)
- `pnpm --filter @figslice/verify test`: ~2.8 s (5 tests, 3 headless Chromium captures)
