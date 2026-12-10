---
"@crustjs/extensions": minor
---

**Breaking:** `didYouMean()` takes no options and prints nothing: it adds `Did you mean "…"?` to an unknown command's or flag's error message, which then prints as Core's `Error:` line (`Error: Unknown command "deply". Did you mean "deploy"?`), or as JSON under `--json`. The `Available commands: …` line is gone; the error's `details.available` still lists them. `DidYouMeanOptions` is no longer exported.

To print the help of the command an unknown word was given to, replace `didYouMean({ mode: "help" })` with `didYouMean()` and `help({ onUnknownCommand: true })`. That help now goes to stderr, styled for stderr, after the error line and a blank line, not to stdout.

`json()` now prints every failure under `--json` through its renderer, whatever the `.extend()` order: `--json --help --bogus` prints the JSON error with `help()` listed before or after `json()`, and the JSON error replaces what another Extension's `onError` hook would print. `noColor()` applies a typed `--color` or `--no-color` to a failure that ends the run before its setup, such as an unknown command, whatever the `.extend()` order. On such a failure, `help()`, `json()` and `noColor()` read their flags from the command line as Core parsed it: `-h` in a cluster of known short flags counts, and a flag typed as a passthrough argument does not.
