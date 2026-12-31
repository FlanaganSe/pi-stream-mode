# Changelog

## [1.1.0] - 2026-12-31

- The output of commands is hidden. Nothing can recognise a customer's name in it, or a password made of words.
- Also hidden: thinking, messages from other extensions, the lists of `/resume`, `/tree` and `/fork`, the folder and
  branch, and commands that query a database or carry a password.
- Card and bank account numbers, phone and social security numbers, public IP addresses and labelled one-time codes are
  covered.
- Agents are told not to write personal data, not only secrets.
- Env files in subfolders are read too, and passwords inside database addresses in them are covered.
- `/stream` clears the terminal's history above Pi, which showed again when Pi quit.

## [1.0.0] - 2026-12-30

First public release.

- `/stream` covers secrets in every open Pi, and `/stream off` shows them again.
- `bin/stream-check` rehearses a stream on macOS and reads the recording for made-up keys.
