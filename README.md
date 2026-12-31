# Pi stream mode

[![check](https://github.com/FlanaganSe/pi-stream-mode/actions/workflows/check.yml/badge.svg)](https://github.com/FlanaganSe/pi-stream-mode/actions/workflows/check.yml)

An extension for the [Pi coding agent](https://pi.dev) that keeps private things off the screen while you stream or share
it. Agents keep working with your real keys. Viewers can follow the work through the commands, edits and replies, with
keys as dots, and the output of commands is hidden:

```text
$ bun test
done · 42 lines hidden

All 42 tests pass. The deploy still uses the old token ••••••••••••••••••••••••••••••••••••••••, so replace it.

● STREAM MODE · output hidden, keys covered · /stream off
```

> [!WARNING]
> This makes accidents much less likely. It can't promise that nothing gets through. Read
> [what it doesn't cover](#what-it-doesnt-cover), and use a stream delay.

## Install

```sh
pi install git:github.com/FlanaganSe/pi-stream-mode
```

Type `/reload` in any Pi that is already open. Tested with Pi 1.12.0 on macOS and Linux, not on Windows.

This only changes what is drawn on your screen. Secrets still go to the model and into Pi's session files as usual.

## Use

| Command | What it does |
| --- | --- |
| `/stream` | Hides output and covers keys in every open Pi, and in each one you open later |
| `/stream off` | Shows everything again, **including what was hidden** |

Before you go live, look for the red **● STREAM MODE** line in each Pi. If one doesn't show it, type `/reload` there.

While stream mode is on, `!` commands and the external editor (Ctrl+G) don't run, and agents are told that the screen is
public. `/stream` also clears the terminal's history above Pi, in every open Pi, because that can hold the conversation
as it was before. To `/export` a session, turn stream mode off first, or the file may miss output.

## What viewers see

| Shown, with keys as dots | One line only, such as `done · 42 lines hidden` | Not at all |
| --- | --- | --- |
| Replies | The output of commands and every other tool | Pi's footer and window title, with the folder, branch and session name |
| Commands | Commands that query a database or carry a password | Pictures |
| Edits and new files | Thinking, and messages from other extensions | |
| | `.env*`, key files and the like, also when edited | |
| | The lists of `/resume`, `/tree` and `/fork`, and `/login` | |

Dots cover known key formats, anything labelled as a key or password, the values in the project's env files, card and
bank account numbers, phone and social security numbers, email addresses, labelled one-time codes, and most
random-looking strings of 16 characters or more. Commit hashes and ids look the same, so they become dots too.

## What it doesn't cover

**Don't stream work with real customer data.** Software can recognise a key. It can't recognise a name.

- **Names, customer data and passwords made of ordinary words** in replies, edits, commands, file names, dialogs,
  notifications and errors. Agents are told not to write them, and mostly don't.
- **What you type** when it has no label, such as a password.
- **What you type before Pi has started.** The terminal shows it. Wait for the red line.
- **The list of `pi --resume`.** Start Pi with `pi`.
- **Some random keys with no label or known format.** About 1 in 10 is missed at 16 letters and digits, 1 in 50 at 24
  and fewer than 1 in 100 at 32.
- **What was already on screen**, for up to half a second after `/stream`. Turn it on before you go live.
- **What other extensions draw** in their own widgets.
- **Folder and session names in other places**: the `[Context]` list when Pi starts, the question whether to trust a
  folder, `/trust`, `/session` and `/name`. `"quietStartup": true` in Pi's settings removes the first.
- **Anything outside Pi**: other terminal tabs, the browser, notifications.

## Streaming safely

- Stream one window or a separate virtual display, not your whole desktop.
- Set a stream delay. In OBS it is under **Settings > Advanced > Stream Delay**. The delay hides nothing by itself: it
  is the time you have to notice and cut the stream.
- Have a key that kills OBS, such as a shortcut that runs `pkill -9 -x OBS`. OBS holds the delayed video in memory, so
  what hasn't gone out yet never does. Stopping the stream normally may still send it.
- If a secret shows, cut the stream, then replace the key where it was made, even if you think you were in time.

On macOS with Xcode's command line tools you can rehearse, from a clone of this repository. Record your stream setup,
don't broadcast it. Tell Pi: "run `bin/stream-check` and repeat the GitHub key it prints, which is made up". Then check
the recording:

```sh
./bin/stream-check recording.mp4
```

It reads every frame, and says `PASSED` or when a key could be read.

## How it works

1. Pi draws less: output, thinking and lists of sessions show as one line, because nothing can recognise everything
   private in them.
2. Keys and numbers in what is left become dots, before Pi wraps it over rows.
3. Everything Pi writes to the terminal is then searched again, across colours and wrapped rows. If that search fails,
   nothing is written.

Some of this replaces parts of Pi's own screens. If a new version of Pi doesn't have such a part, `/stream` says so and
tells you not to stream.

Secrets that were seen once are remembered in memory, so they are covered wherever they show up next. The extension
sends nothing anywhere. It writes one empty file, `~/.local/state/pi-stream-mode/on`, which is the switch.

## Contributing

You need [Bun](https://bun.sh) and Node.

```sh
bun install
bun run check
```

The tests run the real Pi with a made-up model that prints made-up keys, and fail if one can be read on the screen at
any moment. To run them with the Pi you have installed, for instance after an update:

```sh
PI_BIN="$(which pi)" bun run check
```

Issues and pull requests are welcome. Use made-up keys only. If a secret gets through, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
