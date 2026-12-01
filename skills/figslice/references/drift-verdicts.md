# Drift verdicts and surgical patch rules

| Verdict | Meaning | Patch rule |
|---|---|---|
| `PASS` | Exact match, or within subpixel (`±1px`) and perceptual (`ΔE < 1.0`) tolerance. | Touch nothing. |
| `DRIFT` | Value differs and the rendered value resolves to a repo token: the wrong token won. | Swap to the expected token (`expectedToken`), never a new literal. |
| `HARDCODED` | Value differs and the rendered value resolves to no token: a literal escaped grounding. | Replace the literal with the mapped `expectedToken`, adding the token to the repo map first when it is genuinely new. |
| `VARIANT` | Structure or state differs (text expected, container found). | Fix the markup or the component state, not the CSS. |
| `MISSING` | Spec node has no DOM counterpart. | Render the missing node; check conditional branches and data-figma-id wiring. |

Severity is `high` for font size, weight, color, background, padding, gap,
and radius; `medium` for line height, spacing details, borders, and shadows;
`low` for font family. Fix high severities first; a `DONE` report needs zero
of them.
