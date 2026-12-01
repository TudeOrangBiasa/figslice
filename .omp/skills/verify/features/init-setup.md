# Init setup

## Sub-features

- `figslice init` installs Chromium, writes `figslice.config.json`, unpacks the Figma plugin to `~/.figslice/plugin/`, copies `SKILL.md` snippets.
- Figma Desktop side: import plugin from manifest, open it, status flips to `Connected (127.0.0.1:3891)`.

## How to get to it (user POV)

Developer runs `npx figslice init` in the target repo, then in Figma Desktop picks `Plugins, Development, Import plugin from manifest`, selects `~/.figslice/plugin/manifest.json`, and opens the FigSlice panel on the design file.

## Driving it with figslice CLI + Playwright

Drive from M5 onward. `figslice init --json` exits `0`, writes the config and plugin dir, and prints pure JSON on `stdout`. Confirm `manifest.json` `networkAccess.allowedDomains` holds only `http://127.0.0.1:3891` and `ws://127.0.0.1:3891`. Confirm `GET http://127.0.0.1:3891/health` answers `{ok:true}` once the plugin connects. No Playwright needed for this journey.

## Gotchas

- Chromium download needs network once during `init`; every later command is zero-egress per NFR-04.
- Two bridges on port 3891 collide; use `FIGSLICE_PORT` for the second instance and never kill the user's bridge.
- If `Doctor` reports NOT READY before M5, the journey fails here with the listed reason; do not weaken it by hand-creating the config shape.
