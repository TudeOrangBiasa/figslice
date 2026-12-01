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

Bounds: one pending RPC slot, two leader candidates, depth 10 (about 1,700 states). It covers ordering, not throughput: no payload-size, timing-jitter, or multi-RPC pipelining claims. The static half (`I1`, manifest, token compare) currently checks the constants pinned at the top of `check.mjs`. Once `M4` lands, the next agent must re-point those three assertions at `packages/bridge/src/server.ts` (bind host, `Host`/`Origin`/Bearer guards) and `packages/plugin/manifest.json` (`networkAccess.allowedDomains`) and fail the run when the files disagree.

## Coverage record and sync

Covers `packages/bridge/src/server.ts`, `packages/bridge/src/leader.ts`, `packages/bridge/src/client.ts`, `docs/RPC-CONTRACT.md` sections 1 through 5.

Sync: spec docs of 2026-12-01 (`docs/RPC-CONTRACT.md`, `docs/SRS.md` `FR-06`/`FR-07`); no implementation exists yet (`M4` pending), so there is no commit to name. When `M4` lands, confirm the model still describes the code at the new commit and only then record that commit hash here. Move the sync commit forward only after that confirmation.

## Real bug or modeling error

A `violation:` names real code behavior when its trace maps to calls the code can actually make (drop during `extractSelection`, heartbeat while `exportAsync` runs, second `serve` starting). It is a modeling error when the trace uses an action the code cannot produce (for example two leaders when `leader.ts` holds a file lock, or `RPC_TIMEOUT` while the plugin reports busy). In that case tighten the model's actions to what the code allows and re-run base plus all four mutants; never loosen an invariant to make the run pass. Current code has no findings to report because there is no code yet; do not invent any.
