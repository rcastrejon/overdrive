---
name: verify-overdrive
description: Launches the Overdrive desktop preview against a mock TorBox, a mock qBittorrent and a mock file host, drives it with controller input, and captures proof. Use after changing anything under app/ that a player sees, above all downloads, debrid services, the PKG downloads setting, Back navigation, focus, or right-to-left layout, and whenever asked to verify, reproduce or screenshot Overdrive. Never uses a real TorBox account.
---

# Verify Overdrive

The user touches a fixed 1920×1080 app with a controller. The desktop preview runs the same JavaScript on the same QuickJS engine, so it catches what the Node tests cannot: missing engine features, lost focus, broken Back, scrambled right-to-left text. It does not prove anything listed under [Only a real PS5 proves](#only-a-real-ps5-proves).

Every command below is `.claude/skills/verify-overdrive/scripts/verify.py`, run from the repository root and written here as `verify.py`. It wraps `ps5-react/tools/ps5_drive.py` and `tools/mock-torbox.mjs`. `verify.py --help` lists every command.

## Launch

```sh
.claude/skills/verify-overdrive/scripts/verify.py start
```

It returns when the store is on screen and every `doctor` line says `ok`. The first build takes about a minute, later ones about 35 seconds. It needs `npm run setup` (and `npm run setup:mac` on macOS) to have been run once.

What it starts, all of it thrown away by `verify.py stop`:

- `tools/mock-torbox.mjs`, which also gives the preview a temporary data folder holding only the mock's key. `--scenario NAME` and `--no-key` pass through to it. It also answers the app's update checks with 404, because the app sends one request at a time and a slow GitHub would hold up the request under test. So a run never shows a newer version in the header or keeps a catalog update.
- `scripts/mock-files.mjs`, a file host and a qBittorrent on `127.0.0.1`. `{files}` in `verify.py type` stands for its address.
- The preview, built from a **scratch copy** of `app/`. The copy differs from `app/` in two ways:
  - The two `Platform.OS` checks that keep "How should it download?" off the desktop are opened, in `downloads/AddDownloads.jsx` and `game/DownloadButton.jsx`. Without this, Ask cannot be driven. If either check changes, `start` stops and names the file: update `GATES` in `verify.py`.
  - The Riftbreaker (`PPSA03753`) has one source, a PKG on the mock file host, so its page never downloads from a real host. **Every other game's page does**: do not press Continue in its download tips.

Edits to `app/`, `ps5-react/runtime/` or `ps5-react/native/` after `start` are **not** in the running preview. `doctor` fails on this. Run `verify.py stop`, then `start`.

One run per checkout: `start` refuses while one exists. Another git worktree can run its own at the same time. The user's own `npm run preview` or `dev` uses another build folder and data folder, so it can stay open.

## Doctor

```sh
verify.py doctor
```

Read-only. Run it first whenever something looks off. It checks that the preview and mocks are the ones this run started, that TorBox traffic goes to the mock, that the saved key is the mock's, that the sources have not changed since `start`, and that the log has no script error. If a TorBox line fails, stop: do not drive that preview.

## Drive

```sh
verify.py go nav:downloads downloads:add:debrid downloads:debrid:torbox
verify.py wait downloads:library:torrent:1
verify.py snapshot
```

- `go KEY...` waits for each focus key, focuses it and presses Cross. It is the main tool. Keys are the `focusKey` props in `app/`, and are the same in every language.
- `press up right confirm back square r2` sends controller presses. Use these, not `go`, when the claim is about navigation: `go` jumps straight to an element and hides an unreachable one.
- `wait KEY` before acting on anything that loads. `expect KEY` asserts where the focus is.
- `type TEXT` clicks the on-screen keyboard. Lowercase, digits and URL punctuation only.
- `pkg MODE` and `lang CODE` change a setting through the Settings page.
- `mock SCENARIO` switches TorBox to `ok`, `empty`, `plan`, `badkey`, `down`, `slow` or `expired`.
- `reset` empties the queue and restores the starting settings without a rebuild. Needed before repeating a download: the queue ignores a file it already has.

Read [`features/README.md`](features/README.md), then the file for the feature you changed. For anything that touches how a download starts, run the whole table (about a minute):

```sh
verify.py matrix
```

It drives all five routes under all three PKG settings and exits 1 if any cell fails.

## Evidence

`verify.py proof NAME` saves `NAME.png` (the frame) and `NAME.txt` (what is on screen, the saved PKG setting, and the queue read from disk) in `ps5-react/.build/overdrive-verify-evidence/<start time>/`. Git ignores that folder. `matrix` captures its own.

A proof has to:

- Go through what a player presses. Do not edit `settings.json` or `downloads.json` to reach a state.
- Capture the action and the result, for example the question and then the queued job.
- Check the disk as well as the screen. `verify.py jobs` shows each job's `streamMode`, which is what the PKG setting decides: `here` is Overdrive, `console` is the PS5's downloader. `None` on a PKG means the choice was lost; on any other file it is normal under Ask.
- Open the PNG and look at it. Text that is not focusable, such as titles, sizes and errors, never appears in a snapshot.

Report a route you did not drive as not verified. The mock copies TorBox's behavior from its docs, so it cannot show that TorBox changed its API.

## Cleanup

```sh
verify.py stop
```

It stops only the processes this run started, waits for them, and deletes the copy, the mocks' data folder and the sockets. Evidence stays, and its path is printed. Run it after a failed attempt too. The compiled preview stays in `ps5-react/.build/overdrive-verify` (about 160 MB) to make the next start faster; delete that folder to reclaim the space.

## Only a real PS5 proves

The preview shows that the app *asked* for the right thing. These need a console, and a report must list them as unproven:

- **The PS5's own downloader.** On the desktop a job with `streamMode=console` downloads inside the app. Whether the console accepts the PKG, shows progress and finishes after Overdrive closes is not exercised.
- **Installs.** Jobs stop at `installer-required`. Package installation, ShadowMount images and "already installed" checks need the console.
- **The background service.** The preview has none: the queue runs inside the app. The service's mailbox, heartbeat, clock drift, replacement of an older service, and Overdrive Link are untouched.
- **The two opened checks.** That the question appears on a PS5 without the scratch copy's edit.
- **Hardware behavior.** Frame rate, memory limits, the console's sandboxed data folder, real drives, and the console browser some hosts need.

To test there, build with `OVERDRIVE_SERVICE=1 npm run image:mac` (or `OVERDRIVE_SERVICE=1 npm run build` on Linux), which writes `Overdrive.exfat`, and ask the user to install it. The service logs to `/data/ps5-react/PPSA99058/service/service.log`.

## Helpers

- `scripts/verify.py`: every command above. It switches to `ps5-react/.venv` by itself.
- `scripts/mock-files.mjs`: started by `verify.py start`. Its requests are logged in `ps5-react/.build/overdrive-verify-run/mock-files.log` while a run is up.
