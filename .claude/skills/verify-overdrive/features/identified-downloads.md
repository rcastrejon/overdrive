# Identified downloads

A download added from a debrid service or a pasted link carries no catalog game. The Downloads page shows the cover and page of the game its file name most likely means, by the title ID in it or else by the title it starts with. It can be wrong now and then, by the user's choice. When nothing in the name matches, the row has no cover and only the buttons that work.

## Sub-features

- `identified-known` shows the cover while the file downloads, and opens the game's page from the row.
- `identified-unknown` leaves a finished row with only its X, and the focus on it.
- `identified-image` keeps Install on a finished `.exfat`, known or not.
- `identified-hint` shows "△ Game page" in the footer only while the focused row has a page to open.
- `identified-notice` offers "View game" or "Open Downloads" when a download ends on another page.

## How to get to it (user POV)

- Downloads, Debrid services, TorBox, an item, Download.
- Downloads, Links and accounts, Paste a link.

## Driving it with verify.py

Preconditions:

- The baseline state, then `verify.py pkg overdrive`, so no question shows, and `verify.py go nav:downloads`.
- A row's keys are `downloads:`, `downloads-info:` and `downloads-cancel:` followed by the job's id, the first column of `verify.py jobs`. `ID` stands for it below.

- **Known, active.** Run `verify.py go downloads:add:debrid downloads:debrid:torbox downloads:library:web:2`, `verify.py expect downloads:library:download`, `verify.py press confirm`, `verify.py proof identified-active`. The row has the God of War Ragnarok cover, an information button and Pause, and the footer shows "Game page".
- **Its page, and Back.** Within ten seconds run `verify.py press triangle`, `verify.py wait download:PPSA08329`, `verify.py press back`, `verify.py expect downloads:ID`.
- **Known, finished.** When `verify.py jobs` says `installer-required`, run `verify.py expect downloads:ID`, `verify.py press confirm`, `verify.py wait download:PPSA08329`, `verify.py press back`, `verify.py expect downloads:ID`.
- **Unknown.** Run `verify.py go downloads:add:debrid downloads:debrid:torbox downloads:library:web:1`, `verify.py expect downloads:library:download`, `verify.py press confirm`. This name has no title ID and starts with no title. Leave the focus on Pause. When the job says `installer-required`, run `verify.py expect downloads-cancel:ID`, `verify.py proof identified-unknown`. The row has no cover and only the X, and the footer has no "Game page". Run `verify.py press triangle`: nothing opens.
- **Another region.** Run `verify.py go downloads:add:debrid downloads:debrid:torbox downloads:library:web:3`, `verify.py expect downloads:library:download`, `verify.py press confirm`, `verify.py proof identified-region`. The catalog lacks the ID in this name, PPSA04027. The row has the Cyberpunk 2077 cover, and its page is PPSA04029.
- **Image.** Run `verify.py go downloads:add:debrid downloads:debrid:torbox downloads:library:torrent:2`, `verify.py expect downloads:library:download`, `verify.py press confirm`. When the job says `downloaded`, the row has Install and the X.
- **Pasted link.** Run `verify.py go downloads:add:link downloads:link:paste`, `verify.py type "{files}/ppsa08329.pkg"`, `verify.py press r2`, `verify.py proof identified-link`. The row has the cover.
- **Title alone.** Run `verify.py go downloads:add:link downloads:link:paste`, `verify.py type "{files}/riders.republic.pkg"`, `verify.py press r2`, `verify.py proof identified-title`. The row has the Riders Republic cover.
- **Notice.** Run `verify.py go downloads:add:debrid downloads:debrid:torbox downloads:library:usenet:1`, `verify.py expect downloads:library:download`, `verify.py press confirm back`, `verify.py drive wait 1500`, `verify.py proof identified-notice`. It reads "Open Downloads". For a known file it reads "View game" and has the cover.
- **Proof.** Keep the active, unknown and link rows, and the notice.

## Gotchas

- Covers come from the network. A gray tile on a known row can be a slow image: the information button or "Game page" tells that the game is known.
- Home and Overdrive Link do not use this: they show catalog downloads only.
- A link that ends in `awaiting-browser` never has Continue, even with a known game. The game's page finds the browser check by the job's own game.
- The X of a finished row removes it on one press, by the user's choice. A press just as a download ends, or a second press, can remove a row. The file stays on the drive.
- A file already downloaded is refused. Run `verify.py reset` before repeating one.
