---
name: bridge-session
description: Formal session-protocol guard for the FigSlice loopback bridge. Heartbeat, 30s resume, single-leader, and loopback gate invariants. Use when touching packages/bridge session, heartbeat, leader, or Host/Origin/Bearer logic, or after any reconnect-timeout change.
---

# Bridge session verification

Property in one sentence: an in-flight RPC survives a plugin drop and reconnect inside 30 seconds without loss or double delivery, fails exactly once with `PLUGIN_DISCONNECTED` only after the window exhausts, and a `busy:true` heartbeat never marks the plugin dead.

Harm in one sentence: breaking it silently drops extracts, double-applies preflight fixes, or lets two bridge leaders answer the same RPC.

## How to run

`node .omp/skills/bridge-session/check.mjs --depth 10`

Plain `node`, zero dependencies, under a second. Exit `0` means every reachable state to that depth satisfies `I1` through `I6`. Any `violation:` line is a failure with the shortest trace in action names (`link-down`, `issue-rpc`, `heartbeat`, `deliver`, `ack`, `elect-A`, `busy-on`).

Prove the checker still bites after any edit to it:

`node .omp/skills/bridge-session/check.mjs --depth 8 --mutate no-resume` (must FAIL)
`node .omp/skills/bridge-session/check.mjs --depth 8 --mutate double-leader` (must FAIL)
`node .omp/skills/bridge-session/check.mjs --depth 8 --mutate busy-kills` (must FAIL)
`node .omp/skills/bridge-session/check.mjs --depth 8 --mutate host-bypass` (must FAIL)

A mutant that survives means the checker went blind; fix the checker, never the threshold.

## What is verified, bounds, and what is left out

Verified against `docs/RPC-CONTRACT.md` sections 1, 4, 5 and `docs/SRS.md` `FR-06` plus `FR-07`:

- `I1`: server binds `127.0.0.1` only, manifest allows exactly the two loopback domains, bearer compared with `timingSafeEqual`.
- `I2`: at most one leader (`A`, `B`, or none) in every state.
- `I3`: no silent loss, no double delivery, resume holds inside the window.
- `I4`: failures carry only `PLUGIN_DISCONNECTED` or `RPC_TIMEOUT`, each RPC id fails once.
- `I5`: `PLUGIN_DISCONNECTED` fires only on a down link after `downTicks * 5 >= 30`; `busy:true` heartbeats reset the timeout; `RPC_TIMEOUT` fires only on an up, non-busy link after 60 ticks of age.
- `I6`: non-loopback `Host` and bad Bearer are rejected at the gate and never reach the plugin handler.

Bounds: one pending RPC slot, two leader candidates, depth 10 (about 1,700 states). It covers ordering, not throughput: no payload-size, timing-jitter, or multi-RPC pipelining claims. The static half (`I1`, manifest, token compare) reads `packages/bridge/src/server.ts` and `packages/plugin/manifest.json` on every run and fails closed when they are unreadable or disagree. A `send` that throws is modeled as a link drop, which is exactly what the code does (`trySend`/`tick` catch → `markDisconnected`, resume window keeps the call).

## Coverage record and sync

Covers `packages/bridge/src/server.ts`, `packages/bridge/src/leader.ts`, `packages/bridge/src/client.ts`, `docs/RPC-CONTRACT.md` sections 1 through 5.

Sync: verified against code at `bbd5fd8`. The model matches the implementation there: claim-on-query-auth-connect is a link-up, a throwing send is a link drop with the resume window intact, `busy:true` heartbeats reset the miss counter. Out of this skill's scope by design: plugin-side `maxNodes`/`NODE_TOO_LARGE` and chunked `pendingAssetIds` transfer (covered by `packages/plugin` and `packages/sdk` tests, which assert the wire shapes), and multi-RPC pipelining.

Move the sync commit forward only after confirming that the verification still describes the code at the new commit: re-run base plus all four mutants, and re-check the static assertions against the new `server.ts`. A real finding stays a finding; do not loosen an invariant to make the run pass. Tell a modeling error from a real bug by whether the counterexample trace maps to calls the code can actually make (drop during `extractSelection`, heartbeat while `exportAsync` runs, second `serve` starting).
