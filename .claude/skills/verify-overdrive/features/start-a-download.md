# Start a download

A player can start a download from five places. When the file is a PKG, the PKG downloads setting decides where it goes: Ask shows "How should it download?", Overdrive keeps it in the app, and Background hands it to the PS5's own downloader. All five must follow it.

## Sub-features

- `game-page` downloads a catalog game from its page.
- `pasted-link` downloads an address typed on the Downloads page.
- `torrent-card` sends a magnet to the player's own qBittorrent and downloads the result.
- `debrid-link` sends a link to TorBox and downloads the result.
- `torbox-library` picks a file already in the TorBox account.
- `question-back` leaves the question without queueing anything.

## How to get to it (user POV)

- `game-page`: Search, open a game, Download, then Download in the tips.
- `pasted-link`: Downloads, Links and accounts, Paste a link.
- `torrent-card`: Downloads, From a torrent.
- `debrid-link`: Downloads, TorBox, Paste a link.
- `torbox-library`: Downloads, TorBox, Your files, an item, a file, Square or the Download button.

## Driving it with verify.py

Preconditions:

- The baseline state.
- The setting under test is chosen with `verify.py pkg ask`, `verify.py pkg overdrive` or `verify.py pkg background`.

What each setting must do, on every route:

| Setting | Question | `streamMode` in `verify.py jobs` |
| --- | --- | --- |
| `ask` | Shown, focus on `stream:here` | `here` after In Overdrive, `console` after In the background |
| `overdrive` | Not shown | `here` |
| `background` | Not shown | `console` |

- **All 15 cells.** Run `verify.py matrix`. Each cell prints `PASS` or `FAIL` and saves `<setting>-<route>-*.png` and `.txt`. Narrow it with `--routes torbox-library,pasted-link` and `--modes ask,overdrive`. It uses previews of its own, so the main one is left as it was.
- **Game page.** Search for the game and download it. Run `verify.py go nav:search`, `verify.py type riftbreaker`, `verify.py go card:PPSA03753 download:PPSA03753 tips:continue`. The question or a job named `game-page.pkg` appears.
- **Pasted link.** Run `verify.py go nav:downloads downloads:add:link downloads:link:paste`, `verify.py type "{files}/pasted.pkg"`, `verify.py press r2`. The question or a job named `pasted.pkg` appears.
- **Torrent card.** The first time it asks for the qBittorrent address. Run `verify.py go nav:downloads downloads:add:torrent downloads:setup:address`, `verify.py type "{files}"`, `verify.py press r2`, `verify.py go downloads:setup:done`. The field then opens holding `magnet:?xt=urn:btih:`. Run `verify.py type 0123456789abcdef0123456789abcdef01234567`, `verify.py press r2`. A progress window shows for about two seconds, then the question or a job named `torrent-012345.pkg`.
- **Torrent card, set up already.** Run `verify.py go downloads:add:torrent downloads:ask:continue`, then type the hash as above.
- **Debrid link.** Run `verify.py go nav:downloads downloads:add:debrid downloads:torbox:paste`, `verify.py type "https://example.com/file"`, `verify.py press r2`. The question or a job named `web-download.pkg` appears. The mock answers any link with that file.
- **TorBox library.** Run `verify.py go nav:downloads downloads:add:debrid downloads:torbox:files downloads:library:torrent:1 "downloads:library:https://api.torbox.app/v1/api/torrents/requestdl?torrent_id=1&file_id=0"`, `verify.py press square`. The question or a job named `UP0000-…pkg` appears.
- **Answer the question.** Run `verify.py expect stream:here`, `verify.py proof question`, `verify.py press confirm`, `verify.py jobs`. The job has `streamMode=here`. For the other answer run `verify.py go stream:console`; the job has `streamMode=console`.
- **Back from the question.** With the question open, run `verify.py press back`, `verify.py jobs`. No job was added. The focus returns to the card the route started from; in the library it returns to the file, still ticked; on the game page, to the Download button.
- **Back from each dialog.** From an open dialog run `verify.py press back`, then `verify.py expect` with the key that opened it. For example `verify.py go downloads:add:link`, `verify.py press back`, `verify.py expect downloads:add:link`.
- **Proof.** Keep the question, the state after Back, and the queued job for each route and setting.

## Gotchas

- **Known failure, `ask debrid-link`.** Back from the question leaves the focus on whatever is nearest ("From a torrent", or "Browse games" when the queue is empty) instead of the TorBox card. It happens with D-pad presses alone, so it is the app. The cell stays failing until the app is fixed. Any other line under it is new.
- Going nav:downloads while already on Downloads fails: the current page's key is `nav:current`. Leave it out.
- Downloading the same file twice does nothing or is refused. Run `verify.py reset` between attempts, or use another file name.
- `streamMode=None` with the setting on Overdrive or Background is the bug PR #3 fixed. It looks fine on the desktop, where every PKG downloads in the app anyway. Read `verify.py jobs`.
- Only names ending in `.pkg` or `.fpkg` are asked about. A link with no file name follows the setting but skips the question.
- A game's page offers TorBox only for hosts TorBox lists, and the mock lists none. Do not report "Download with TorBox" on a game's page as verified.
