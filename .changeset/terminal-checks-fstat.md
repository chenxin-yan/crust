---
"@crustjs/utils": minor
"@crustjs/core": patch
"@crustjs/prompts": patch
"@crustjs/progress": patch
---

Checking for a terminal no longer loads `node:tty` (and with it `node:net`) when one `fstat` shows a pipe, a file or Linux's `/dev/null`: an action's `stdin.isTTY`, a spinner or progress bar on a redirected stderr, and a prompt that answers its `default` without a terminal. On Bun such a command starts about 25–33 M instructions faster, on Node about 10–13 M. `@crustjs/utils/terminal` exports the check as `isTerminal(fd)`, and `getTerminalIO()` no longer loads `node:async_hooks` when no terminal scope was ever set.

`canPrompt()` without injected streams now asks file descriptors 0 and 2 as well as `process.stdin` and `process.stderr`, and reports a terminal only when both checks do. Replacing `process.stdin` or `process.stderr`, or setting their `isTTY`, therefore no longer makes it report a terminal when either descriptor is redirected; streams injected through `io`, `withTerminalIO()` and `runInteractive()` work as before.
