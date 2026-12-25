# Right-to-left layout

Arabic, Persian and Urdu mirror the whole interface. File names stay left to right inside it, and Left and Right still move toward what is on that side.

## Sub-features

- `rtl-library` mirrors the TorBox list and its files.
- `rtl-question` mirrors the PKG question.
- `rtl-moves` keeps D-pad directions matched to the screen.

## How to get to it (user POV)

- Settings, Language, العربية, فارسی or اردو.

## Driving it with verify.py

Preconditions:

- The baseline state, then `verify.py lang ar`. The other two are `fa` and `ur`.

- **Library.** Run `verify.py go nav:downloads downloads:add:debrid downloads:torbox:files`, `verify.py wait downloads:library:torrent:1`, `verify.py proof rtl-library`. The title is on the right. Each row reads as a name, a size and a date that do not run together. A size reads `MB 85`, with the number on the right: that is the normal order in right-to-left text.
- **Files.** Run `verify.py go downloads:library:torrent:1 "downloads:library:https://api.torbox.app/v1/api/torrents/requestdl?torrent_id=1&file_id=0"`, `verify.py proof rtl-files`. The tick boxes are on the right.
- **Question.** Run `verify.py press square`, `verify.py expect stream:here`, `verify.py proof rtl-question`. In Overdrive is on the right.
- **Moves.** Run `verify.py press left`, `verify.py expect stream:console`, `verify.py press right`, `verify.py expect stream:here`.
- **Back.** Run `verify.py press back back back back`, `verify.py expect downloads:add:debrid`.
- **Restore.** Run `verify.py lang system`.
- **Proof.** Open the three PNGs. Snapshots cannot show text order.

## Gotchas

- Some of the Downloads page is in English in most languages, such as "ADD A DOWNLOAD" in Arabic. Those translations are missing from `app/i18n/locales/`, and the app falls back to English. It is not a layout bug.
- Layout bugs hide in lines that mix Arabic with numbers or brackets. Look at sizes, dates and names like `[USA RUS ENG]`.
