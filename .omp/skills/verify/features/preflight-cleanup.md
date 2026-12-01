# Preflight cleanup

## Sub-features

- `preflightAudit`: flags `layoutMode === "NONE"` frames with 2 or more children, overlapping ungrouped shapes, generic names (`Frame 123`, `Rectangle 45`).
- `preflightFix`: wraps cleanly aligned rows or columns in Auto Layout inside one `figma.commitUndo()` step, reports `fixedCount` and `skippedIds`.

## How to get to it (user POV)

Before slicing, the agent offers to tidy the selected frame so extract sees a clean Auto Layout tree. The user accepts or skips; the fix is one undo step in Figma.

## Driving it with figslice CLI + Playwright

Drive from M4 onward. `figslice preflight --json` exits `0` when clean, `1` with structured issue coordinates when not, `2` on disconnect or bad args. With `--fix`, confirm the canvas change is a single undo step and the audit re-run shows fewer issues. Unit cover uses mocked Figma node objects per `docs/TEST-PLAN.md`; no Playwright needed here.

## Gotchas

- Fix never reorders overlapping siblings it cannot align; those stay in `skippedIds` for the human.
- A preflight pass does not imply verify will pass; layout health and pixel fidelity are separate gates.
