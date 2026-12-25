# PKG downloads setting

The player chooses once whether PKGs are asked about, kept in Overdrive, or handed to the PS5's downloader. They can choose in Settings, or by ticking "Remember my choice" in the question.

## Sub-features

- `pkg-settings` changes the choice in Settings.
- `pkg-remember` saves the answer given in the question.
- `pkg-ask-again` goes back to Ask.

## How to get to it (user POV)

- Settings, PKG downloads.
- "Remember my choice" in "How should it download?".

## Driving it with verify.py

Preconditions:

- The baseline state.

- **Settings page.** Run `verify.py go nav:settings settings:tile:pkg`, `verify.py snapshot`. Ask, Overdrive and Background are `settings:option:pkg:0`, `1` and `2`.
- **Choose.** Run `verify.py press back back`, then `verify.py pkg overdrive`. It presses the option and fails unless `settings.json` saved it. `verify.py jobs` starts with `PKG downloads: overdrive`.
- **Remember.** Run `verify.py pkg ask`, `verify.py go nav:downloads downloads:add:link downloads:link:paste`, `verify.py type "{files}/first.pkg"`, `verify.py press r2`, `verify.py go stream:remember stream:console`, `verify.py jobs`. The setting reads `console` and the job has `streamMode=console`.
- **No question after that.** Run `verify.py go downloads:add:link downloads:link:paste`, `verify.py type "{files}/second.pkg"`, `verify.py press r2`, `verify.py drive wait 1000`, `verify.py jobs`. `second.pkg` is queued with `streamMode=console`.
- **Ask again.** Run `verify.py pkg ask`. The next PKG shows the question.
- **Proof.** Capture the Settings page and `verify.py jobs` after each change.

## Gotchas

- Background is saved as `console`, and Ask is saved by removing the entry.
- Changing the setting does not touch jobs already in the queue.
- A saved setting alone proves nothing about downloads. Drive a route after changing it.
