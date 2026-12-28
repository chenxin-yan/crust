---
"@crustjs/style": minor
"crustjs": patch
---

Bun CLIs that style text without an `output` start about 5 ms faster when stdout is piped or redirected: styles now ask once whether file descriptor 1 is a terminal instead of creating `process.stdout`. Setting `process.stdout.isTTY`, as in a test, no longer changes styling; pass `output` or `mode` to `createStyle()`, or set `FORCE_COLOR`. In a worker thread, unbound styles now follow the process's stdout instead of always being plain. `renderHelp()` without an `output` changes the same way.
