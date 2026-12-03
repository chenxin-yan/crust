---
"@crustjs/extensions": minor
"@crustjs/core": patch
"@crustjs/style": minor
---

`--help` starts faster, and is styled and wrapped for the stream it is written to.

- `help()` styles its output for the invocation's `stdout` instead of `process.stdout`: `--help`, the `help` command, and the help `didYouMean({ mode: "help" })` prints. Help captured through `execute({ io })` or `captureExecute()` is plain unless that stream reports a terminal or `FORCE_COLOR` or `--color` forces colors. `renderHelp()` names no stream and still follows `process.stdout`.
- On a narrow terminal, a description with fewer than 16 columns left beside its label goes on the lines below the label. Descriptions used to wrap to at least 20 columns however little room was left. Text still breaks only at spaces, so a label or a word wider than the terminal overflows it.
- Outside Windows, Core no longer loads `node:tty`, and `node:net` with it, to learn that a pipe or a file is not a terminal, nor on Linux for `/dev/null`: one `fstat` answers it. This runs whenever something reads `stdout.isTTY` or `stdout.columns`, as help does.
- A built CLI no longer bundles the chainable `style` object for help, `@crustjs/style` builds its Unicode property patterns the first time it measures a string that is not printable ASCII, and a parent's help lists children that have only metadata in one pass.

- `@crustjs/style` exports `stripAnsi(text)`: the text without the escape sequences `stringWidth()` skips. Help strips with it; `node:util`'s `stripVTControlCharacters()` removes the letter after a character-set selection and leaves the address of a hyperlink written with 8-bit controls.

**Behavior change:** the styling a description, an example, or a section body carries now follows the rules of help's own styling, from `help()` and from `renderHelp()`. On a terminal with `NO_COLOR` or `--no-color`, their colors go and their bold, underline, and hyperlinks stay; a description's own colors used to stay, and a section body used to lose everything. Where no ANSI goes (a pipe or file, `TERM=dumb`, `FORCE_COLOR=0`), help prints none; a description's or an example's styling used to stay.
