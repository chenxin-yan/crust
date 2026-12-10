---
"@crustjs/core": minor
---

**Breaking:** `run()` and `ctx.bindInput()` now check and copy a supplied `type: "json"` value, with or without a schema. A value that is not JSON data, such as `NaN` or `{ nested: new URL(...) }`, fails with `PARSE`, and mutating the bound value no longer changes the object passed in.

A hole in a list given to a repeatable flag through `run()` or `ctx.bindInput()`, of any type, now fails with `PARSE`, as an explicit `undefined` in the list already did.
