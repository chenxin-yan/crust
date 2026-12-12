---
"@crustjs/extensions": patch
"@crustjs/completion": patch
"@crustjs/skills": patch
---

Defer work in built-in Extensions:

- Skip unnecessary setup in `json()` and `noColor()`, and check `updateNotifier()` suppression before reading `rootCommand`.
- Lazily import `completerAt` inside `__complete` in `@crustjs/completion`.
- Load the `@crustjs/skills` subcommand handlers and repair logic on demand. Ordinary commands skip repair when the packaged skills directory is missing.
