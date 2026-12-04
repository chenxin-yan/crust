---
"@crustjs/utils": minor
"@crustjs/core": patch
"@crustjs/prompts": patch
"@crustjs/progress": patch
---

Checking for a terminal no longer loads `node:tty` (and with it `node:net`) when one `fstat` shows a pipe, a file or Linux's `/dev/null`: an action's `stdin.isTTY`, a spinner or progress bar on a redirected stderr, and a prompt that answers its `default` without a terminal. On Bun such a command starts about 25–33 M instructions faster, on Node about 10–13 M. `@crustjs/utils/terminal` exports the check as `isTerminal(fd)`, and `getTerminalIO()` no longer loads `node:async_hooks` when no terminal scope was ever set.

`canPrompt()` without injected streams now also asks file descriptors 0 and 2, so replacing `process.stdin` or `process.stderr`, or setting their `isTTY`, no longer makes it report a terminal; streams injected through `io`, `withTerminalIO()` and `runInteractive()` work as before.
