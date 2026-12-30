# Pi stream mode, for agents

`README.md` is the guide for users, and says what is and isn't covered. Keep it true.

- `src/mask.ts` finds secrets in text. `src/index.ts` decides what Pi draws. Two layers: each tool's drawing
  is covered first, then everything Pi writes to the terminal is searched again.
- `bun run check` before you finish. `test/pi.test.ts` runs the Pi pinned in `package.json`; with
  `PI_BIN="$(which pi)"` it runs the installed one, which is how to check a Pi update.
- Made-up keys only. Never test on real ones, and never print OBS's config: it can hold a stream key.
- For a release, raise `version` and add to `CHANGELOG.md`: Pi shows it to users after an update.

## Decisions

- 2026-12-30: real keys stay in use, the stream must stay pleasant to watch, and nothing over-engineered.
- 2026-12-30: no video gate that reads the screen with OCR. A prototype still leaked about 1.5% of keys, and
  Pi can cover the text before it is drawn.
- 2026-12-30: PII Guard 2.0.8 (an OBS plugin) was tried and removed: grey bars, and it missed keys shown for a
  tenth of a second.
- OBS can't drop its delay over obs-websocket (obsproject/obs-websocket#1309), so the advice is to kill OBS. The
  delay is held in OBS's memory (`libobs/obs-output-delay.c`), so it is gone with the process.
