# AGENTS.md

This file provides guidance to coding agents when working with code in this repository.

Overdrive is a PS5 homebrew game store: a React app that runs in QuickJS on the vendored `ps5-react` framework. The repository holds four parts:

- `app/`: the application (JSX, state, catalog data, `app.json`).
- `ps5-react/`: the framework, native hosts and build tooling. It has its own rules in `ps5-react/AGENTS.md`; read them before editing there.
- `remote/`: Overdrive Link, which controls the console's downloads from a phone or PC.
- `tools/`: Python importers and generators that maintain the catalog.

## Commands

Run from the repository root. Linux and macOS use different scripts; the `:mac` ones go through `ps5-react/.venv` and LLVM 18.

| Task | Linux | macOS |
| --- | --- | --- |
| Install dependencies (once) | `npm run setup` | `npm run setup` |
| Preview, rebuilt on each save under `app/` | `npm run dev` | `npm run dev:mac` |
| Preview once | `npm run preview` | `npm run preview:mac` |
| PS5 app only, into `ps5-react/dist/PPSA99058` | `npm run build:app` | `npm run build:mac` |
| App and `Overdrive.exfat` | `npm run build` (uses sudo, also writes `update.zip`) | `npm run image:mac` (no `update.zip`) |
| Check the environment | | `npm run doctor:mac` |

There is no linter. State resets whenever the preview restarts.

### Driving the preview, and the mock TorBox

`ps5-react/tools/ps5_drive.py` starts the preview and drives it: controller presses, focus by key, screenshots, and a list of what is on screen (its docstring has the commands). On macOS run it as `sh ps5-react/tools/mac-run.sh drive <command>`, with `CC=clang CXX=clang++` for `start`.

Test the debrid screens against the mock account, never a real one:

```sh
node tools/mock-torbox.mjs -- npm run preview:mac
```

`tools/mock-torbox.mjs` answers TorBox's host names through a local proxy, so the app runs unchanged, and gives the preview a temporary data folder that is deleted on exit. Without a command it prints the variables to export and keeps running, for use with `ps5_drive.py`. Its header lists the scenarios (empty account, free plan, refused key, expired links and others).

### Tests

`npm test` covers only the framework (native, runtime, rendering snapshots) and compiles the desktop host. It does not run the app, remote or tools tests, which are run directly (below). Its native scripts (`ps5-react/tools/test_*.py`) run side by side, so a new one must use its own ports and temporary files. On macOS, run the framework suite through the venv launcher instead; it takes about 80 seconds once built, about 2 minutes the first time:

```sh
cd ps5-react && CC=clang CXX=clang++ sh tools/mac-run.sh test
```

The other suites, from the repository root:

```sh
node --test app/**/*.test.mjs                          # app
node --test app/state/torbox.test.mjs                  # one file
node --test --test-name-pattern="refused key" app/state/torbox.test.mjs   # one test
npm --prefix remote ci && npm --prefix remote test     # relay and service (Node 24+, needs ws)
python3 -P tools/test_import_pegasus.py                # one importer test file
node --test tools/title-ids.test.mjs                   # the title ID index
node --test ps5-react/runtime/js/*.test.mjs            # framework JS, without the native build
```

- App modules import `@ps5-react/core`, which only the bundler resolves. Tests that need it register `app/state/download-queue-test-loader.mjs`, which stubs it and the PNG that `app/data/catalog.js` imports. Most state modules avoid the problem by exporting a `create…({fs, http, …})` factory; keep new logic testable the same way.
- `remote/test/native-integration.test.mjs` is skipped unless `OVERDRIVE_SERVICE_BIN` is set, and is meant only for an isolated container because it writes to `/data` and `/mnt`.

## Architecture

### App source style

Most of `app/` was recovered from the shipped bundle (files headed `reconstructed from the esbuild bundle`). Those files use `(0, jsx)(View, {…})` calls, `var` and suffixed names such as `screen2` instead of JSX and `const`. Newer files use normal JSX. Match the file you are in and do not mass-convert.

### UI

`app/index.jsx` mounts the splash, then the locale, store and nav providers, then a stack of screens (`state/nav.jsx`). The store front stays mounted but hidden and frozen under other screens, and so does the Homebrew page while an app opened from it is on top. The canvas is a fixed 1920×1080 rendered in software, so repaint area costs frame time. Navigation is by controller: use focusable elements and `FocusScope`, not manual indices (`ps5-react/docs/NAVIGATION.md`).

Strings live in `app/i18n/locales/*.json`, with `en.json` as the source and the fallback for missing keys. Add new user-facing strings to every locale. Arabic, Persian and Urdu lay out right to left.

### Catalog data

- `app/data/catalog.js` has one game per line in two lists: `games` is what the library shows, and `twins` holds other editions of the same work, linked by a shared `work` number. The Python tools parse this file line by line with regexes, so keep its formatting.
- `app/data/releases/<TITLE_ID>.json` holds a game's download sources and `app/data/pages/<TITLE_ID>.json` its description and screenshots. The build packs both into `data/catalog` packs of at most 256 KiB, which `state/catalog-reader.js` reads one at a time; the preview reads the individual files. Never load the whole catalog into memory in the app.
- `app/data/formats.js` is generated. After changing releases, run `node tools/formats-index.mjs` (`--check` reports whether it is stale).
- `app/data/title-ids.js` is generated. It leads a title ID the catalog does not list to the catalog game it most likely is. After adding games, run `node tools/title-ids.mjs --write` (`--check` reports whether it is stale).
- A download from a link or a debrid service shows its most likely game (`state/job-game.js`). A wrong cover now and then is accepted: do not add checks or lists to prevent it.
- `.github/workflows/catalog.yml` runs the importers weekly and publishes `catalog-update.json` to the `catalog` branch. The app downloads it in the background and applies it on the next launch, only when its version equals `app/version.js` (`state/catalog-update.js`).
- Importers print a plan by default and write only with `--write`. Their usage is in each file's docstring.

### Downloads

`state/downloads.js` picks the queue implementation: the background service's queue when the service is in the build, a mock in the preview when `overdrive/mock-downloads` exists in the data folder, otherwise the in-process queue from `state/download-queue.js`. That queue owns the whole job lifecycle: resolving a source, transferring, verifying, extracting and installing. Around it:

- `download-sources.js` classifies hosts and resolves links; `browser-links.js` and `viking-capture.js` handle hosts that need the console's browser.
- `catalog-realdebrid.js` and then `catalog-torbox.js` try to convert catalog links when the user has saved an account.
- `paused-hosts.js` switches a provider on or off everywhere (`PROVIDER_ENABLED`).

Persist state through `state/state-dir.js`. On the console `FileSystem.dataDir` is a sandbox that is erased when the app closes.

### Background service and Overdrive Link

`remote/service/main.js` is a headless entry point that reuses `app/state` and `app/files` modules with no React or renderer, so those modules must not assume a mounted UI. `tools/bundle-service.mjs` bundles it and `ps5-react/tools/build_service.py` embeds it in `overdrive-service.elf`. It is included only with `OVERDRIVE_SERVICE=1 npm run build` (or `--with-service`); `build.yml` does not pass that flag.

- The TV app and the service talk through JSON files in a mailbox folder (`remote/service/mailbox.js`; client in `app/state/remote-service.js`), not a port.
- The service makes outbound HTTPS requests to the relay (`remote/server.mjs`, `relay.mjs`, SQLite storage), which serves the web client in `remote/web/`.
- Public snapshots and logs must leave out passwords, account keys and signed URLs (`docs/browser-companion.md`).

### Framework and native code

App → `@ps5-react/core` (`ps5-react/runtime/js`) → the `__ps5ReactNative` bridge → `native/shared`, with platform code in `native/desktop` and `native/ps5`. A bridge change touches `native/shared/host_api.hpp`, `runtime/js/native.js`, `docs/NATIVE-API.md` and both hosts together. Pinned dependencies are changed only through `ps5-react/patches/` and `dependencies.lock.json`. See `ps5-react/docs/ARCHITECTURE.md` for threading, memory limits and rendering.

## Verifying pull requests before landing

These rules override the `poteto-mode` skill's Shipping playbook, which asks for one verifier per pull request.

- When stacked PRs deliver one feature and will land together, use one verifier on the top PR against `patches`. Its verdict covers every PR below it. Each lower PR still needs its own tests to pass.
- Ask the verifier only for checks the change can affect. `verify.py matrix` is for changes to how a download starts.
- Quote in the verifier's brief every decision the user already made about the behavior. A result the user accepted is a note, not a `FAIL`.

## Releases

- The version is in two files that must agree: `app/version.js` (`1.1.10`) and `app/app.json` (`01.010.000`). The CI build overwrites `app/build.js`; leave the committed `dev` value.
- `build.yml` runs only by hand and puts `Overdrive.exfat` and `update.zip` in a draft release. Publishing the draft creates the tag.
- This fork never installs app updates. `app/state/upstream.js` compares `app/version.js` with upstream's latest release (GitHub and GitLab, the newer one), and the header shows a marker beside the version when the fork is behind.
- Keep `app/version.js` at the upstream version the fork is based on: the marker compares against it, and `state/catalog-update.js` applies a catalog only when the versions are equal.
