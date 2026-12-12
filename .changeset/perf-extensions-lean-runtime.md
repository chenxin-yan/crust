---
"@crustjs/extensions": patch
"@crustjs/completion": patch
"@crustjs/skills": patch
---

Keep built-in extension hot paths synchronous and leaner at startup:

- Return synchronously on no-op/skip paths in `json()`, `jsonInput()`, `noColor()`, `didYouMean()`, `updateNotifier()`, and `skills()` hooks (and check `updateNotifier()` suppression before reading `rootCommand`).
- Lazily import `completerAt` inside `__complete` in `@crustjs/completion`.
- Load the `@crustjs/skills` subcommand handlers and repair logic on demand. Ordinary commands skip repair when the packaged skills directory is missing.
