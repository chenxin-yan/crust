---
"crustjs": minor
---

Import `apiClient` from `crustjs/openapi` when you only need a typed client. Register it with `.extend(client)` and declare `.use(client)` where you read `ctx.api`. The client ships the pinned spec without generated commands or raw endpoint access.

Typed `run()` no longer accepts arbitrary keys when all flags are conditional. A conditionally installed required flag does not prevent passing the fixed flags.

In `defineApi().auth()`, check conditional Contexts before reading their values. Fixed Contexts keep their required flags across separate `.use()` calls with array spreads.
