---
"@crustjs/extensions": patch
"@crustjs/completion": patch
"@crustjs/skills": patch
---

Keep built-in extension hot paths synchronous and leaner at startup:

- Return synchronously on no-op/skip paths in `json()`, `jsonInput()`, `noColor()`, `didYouMean()`, `updateNotifier()`, and `skills()` hooks (and check `updateNotifier()` suppression before reading `rootCommand`).
- Lazily import `completerAt` inside `__complete` in `@crustjs/completion`.
- Split `@crustjs/skills` subcommand execution, agent tables, installer, and `@crustjs/style` into a lazily-imported runtime chunk loaded only when running `skills` subcommands or repairing a broken shared link.
