---
"@crustjs/core": minor
---

Tighter runtime checks and type contracts in core.

- `.flags()` on a command, Context, or Extension rejects a key whose definition is `undefined` with a `DEFINITION` error (`reason: "invalid-flags"`) instead of failing with a `TypeError`. Omit the key to leave a flag out.
