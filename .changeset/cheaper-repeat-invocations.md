---
"@crustjs/core": patch
"@crustjs/utils": patch
---

Each `execute()` and `run()` call does less work, which shows most in a process that runs many commands, such as an MCP server or a test suite. What a command prints and returns is unchanged.

- An invocation builds its Extension context only when a hook, a flag handler, or the renderer reads it, and no longer waits a turn for each Extension that has no hook in a phase. Hooks run in the same order; work an application queues on its own with `queueMicrotask()` or an unawaited promise can run later relative to them than it did.
- The action's `stdout` and `stderr` take `write`, `isTTY`, and `columns` from a shared prototype instead of defining all three on every stream. They read the same and are still read-only; `Object.hasOwn(stdout, "write")` is now `false`.
- A prepared command's flag definitions are listed once instead of on every parse, and a command without schemas skips schema validation.
- On Linux, checking whether `SIGHUP`, `SIGINT`, `SIGQUIT`, or `SIGTERM` is inherited as ignored no longer loads `node:os`, and writing to stdout or stderr no longer goes through `Buffer`; both cost Bun at every start.
