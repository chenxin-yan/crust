---
"@crustjs/log": minor
---

Add `@crustjs/log` for structured CLI diagnostics. `createLogger` filters events and attaches child fields before passing them to a required sink. Use `text()` for adaptive terminal and redirected output, `jsonLines()` for machine-readable events, or your own sink. Both built-in sinks default to stderr and accept an injected writer.
