# Overdrive verification map

The maintained source for verifying what a player can do in Overdrive. Read this first, then use the matching feature file as the recipe.

## Baseline preconditions

- `verify.py start` has returned and `verify.py doctor` is all `ok`.
- The run is at its starting state: language English, PKG downloads on Ask, an empty queue, TorBox linked with the mock key, qBittorrent not set up. `verify.py reset` returns to it.
- The store's Discover page is on screen, as after `start` and `reset`.
- Never drive a preview this skill did not start.

## Driving conventions

- Run commands from the repository root. `verify.py` is `.claude/skills/verify-overdrive/scripts/verify.py`.
- Treat every command as literal. Quote anything with `?`, `&` or `{files}`.
- Prefer focus keys over text and coordinates: text changes with the language.
- A snapshot also lists the page behind an open dialog. The dialog's own elements come last, and `>` marks the focus.

## Proof and skip reporting

- Capture the action and the resulting state with `verify.py proof`, then open the PNG.
- Record the route and the PKG setting with every download proof.
- Report an unreachable path with the command tried and what was missing.
- Do not report one route as verified through another. PR #3 fixed a setting that only the game page followed.

## Feature entry contract

Each file has an H1 and one paragraph, then four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify.py`, `Gotchas`.

## Features

- [Start a download](./start-a-download.md): the five routes against the three PKG settings, and Back out of the question.
- [TorBox library](./torbox-library.md): browsing the account, picking files, split archives, and its error screens.
- [Identified downloads](./identified-downloads.md): the cover, page and buttons of a download added from a link or a debrid service.
- [PKG downloads setting](./pkg-downloads-setting.md): the Settings page and "Remember my choice".
- [Right-to-left layout](./right-to-left.md): the download screens in Arabic.
