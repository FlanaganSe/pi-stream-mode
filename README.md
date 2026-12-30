# Pi stream mode

[![check](https://github.com/FlanaganSe/pi-stream-mode/actions/workflows/check.yml/badge.svg)](https://github.com/FlanaganSe/pi-stream-mode/actions/workflows/check.yml)

An extension for the [Pi coding agent](https://pi.dev) that covers secrets on screen while you stream or share it.
Agents keep working with your real keys. Viewers still see the commands, output, diffs and replies, with keys,
passwords and email addresses as dots:

```text
remote  ••••••••••••••••••••••••••••••••••••••••
login   admin / •••••••••••••••••••••
db      postgres://app:••••••••••@db.example.com/app
42 pass, 0 fail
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
| `/stream` | Covers secrets in every open Pi, and in each one you open later |
| `/stream off` | Shows everything again, **including what was covered** |

Before you go live, look for the red **● STREAM MODE** line in each Pi. If one doesn't show it, type `/reload` there.

Start Pi with `pi`, not `pi --resume`: that list of sessions shows before anything can be covered. `/resume` inside
Pi is fine. While stream mode is on, `!` commands don't run, and agents are told that the screen is public.

## What viewers see

| Shown, with secrets as dots | One line only, such as `done · 42 lines hidden` |
| --- | --- |
| Replies and thinking | Commands that touch env files, passwords, tokens, databases or private folders |
| Commands, and the last lines of their output | `.env*`, key files and the like, also when edited |
| Edits and new files | Every other tool: file reads, web pages, subagents |

It covers known key formats, anything labelled as a key or password, the values in the project's env files, and most
random-looking strings of 16 characters or more. Commit hashes and ids look the same, so they become dots too.

## What it doesn't cover

- **A new password made of ordinary words, with no label**, such as `login with Tulip-Harbor-42`.
- **Some random keys with no label or known format.** About 1 in 10 is missed at 16 letters and digits, 1 in 50 at 24
  and fewer than 1 in 100 at 32.
- **Names, addresses and customer data** in a command's output.
- **Anything outside Pi**: other terminal tabs, the browser, notifications.
- **A password while you type it.** Do that off stream.

## Streaming safely

- Stream one window or a separate virtual display, not your whole desktop.
- Set a stream delay. In OBS it is under **Settings > Advanced > Stream Delay**. The delay hides nothing by itself: it
  is the time you have to notice and cut the stream.
- Have a key that kills OBS, such as a shortcut that runs `pkill -9 -x OBS`. OBS holds the delayed video in memory, so
  what hasn't gone out yet never does. Stopping the stream normally may still send it.
- If a secret shows, cut the stream, then replace the key where it was made, even if you think you were in time.

On macOS with Xcode's command line tools you can rehearse, from a clone of this repository. Record your stream setup,
don't broadcast it. Ask Pi to run `bin/stream-check`, which prints made-up keys, then check the recording:

```sh
./bin/stream-check recording.mp4
```

It reads every frame, and says `PASSED` or when a key could be read.

## How it works

1. Each tool's drawing is covered first. If it could hold a secret that nothing can recognise, it shows as one line.
2. Everything Pi writes to the terminal is then searched again, across colours and wrapped rows. If that search fails,
   nothing is written.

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
