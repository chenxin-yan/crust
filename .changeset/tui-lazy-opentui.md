---
"@crustjs/tui": patch
---

Importing only `NonInteractiveError` no longer bundles OpenTUI: `runTui()` now loads `@opentui/core` when it runs, after its TTY and signal checks.
