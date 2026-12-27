# TorBox library

A player with a linked TorBox account sees what is already in it, newest first, opens an item, ticks files and downloads them without typing.

## Sub-features

- `library-list` shows torrents, web and usenet items together.
- `library-pick` ticks files and downloads them; an item with one file starts ticked.
- `library-set` downloads and extracts a split archive as one job.
- `library-game` shows the catalog game a file's title ID names, and no game for any other file.
- `library-game-page` follows that download on the game's own page.
- `library-unready` opens an item TorBox has no files for.
- `library-errors` explains a refused key, a free plan, an outage and an empty account.
- `library-back` returns to the same item, then to the TorBox dialog, then to its card.

## How to get to it (user POV)

- Downloads, TorBox, Your files. With no key saved, the phone setup opens first and the TorBox dialog follows.

## Driving it with verify.py

Preconditions:

- The baseline state, with the list open: `verify.py go nav:downloads downloads:add:debrid downloads:torbox:files`, `verify.py wait downloads:library:torrent:1`.

- **List.** Run `verify.py snapshot`. Mock Quest has the focus, then Web Download, Usenet Item and Single File Game.
- **One file.** Run `verify.py go downloads:library:torrent:2`, `verify.py expect downloads:library:download`. The button reads `Download 1 file · 400 MB`.
- **Back to the same item.** Run `verify.py press back`, `verify.py expect downloads:library:torrent:2`.
- **Split archive.** Run `verify.py go downloads:library:torrent:3`, `verify.py expect downloads:library:download`, `verify.py press confirm`, `verify.py drive wait 5000`, `verify.py jobs`. One job holds the three parts and ends as `extracted`.
- **File of a catalog game.** Reopen the list, then run `verify.py go downloads:library:web:2 downloads:library:download stream:here`, `verify.py drive wait 15000`, `verify.py proof library-game`. The row of `UP9000-PPSA08329_00-…pkg` has the God of War Ragnarok cover and a Game page button. Run `verify.py go "downloads:link/link-e9467e7e"`, `verify.py proof library-game-page`. The game's page is God Of War Ragnarok and its button is Install PKG, not Download. Then `verify.py press back`, `verify.py expect "downloads:link/link-e9467e7e"`.
- **Follow it from the game's page.** Run `verify.py reset`, `verify.py go nav:downloads downloads:add:debrid downloads:torbox:files downloads:library:web:2 downloads:library:download stream:here`, then at once `verify.py go "downloads:link/link-e9467e7e" "downloads-info:link/link-e9467e7e"`, `verify.py proof library-game-page-paused`. The page's button is Resume. Its More options have no "Choose another source", which would drop the file for one from a real host. Run `verify.py go download:PPSA08329`, wait for `verify.py jobs` to say `installer-required`, and at once `verify.py proof library-game-page-finished`. The button is Install PKG, and the only notice on screen is the page's own, titled God Of War Ragnarok.
- **File of no game.** Reopen the list, then run `verify.py go downloads:library:web:1 downloads:library:download stream:here`, `verify.py drive wait 5000`, `verify.py proof library-no-game`. The finished row of `web-download.pkg` has no cover and only its X, which holds the row's key, `downloads:link/link-5ea5f967`.
- **Unfinished item.** Reopen the list, then run `verify.py go downloads:library:torrent:6`, `verify.py drive wait 1000`, `verify.py proof library-unready`. The screenshot says it has no files yet, and Back is the only button.
- **Refused key.** From the Downloads page run `verify.py mock badkey`, `verify.py go downloads:add:debrid downloads:torbox:files`, `verify.py wait downloads:library:retry`, `verify.py proof library-badkey`. The screenshot gives the reason. `plan`, `down` and `empty` show their own messages; `empty` has no Retry.
- **Recover.** Run `verify.py mock ok`, `verify.py go downloads:library:retry`, `verify.py wait downloads:library:torrent:1`.
- **Back out.** Run `verify.py press back`, `verify.py expect downloads:torbox:files`, `verify.py press back`, `verify.py expect downloads:add:debrid`.
- **Proof.** Keep the list, the ticked files and the resulting job.

## Gotchas

- Files load after the item opens, and until then the focus is on Back. Pressing Cross too early leaves the item. Use `wait` or `expect` first.
- A file's focus key is `downloads:library:` plus its TorBox URL, so quote it.
- Going with a split archive or an `.exfat`, the PKG question never shows. That is correct.
- `verify.py mock` changes later answers only. Set it before opening the list.
- Phone linking needs a run started with `verify.py start --no-key`. The mock approves the login after a few seconds.
