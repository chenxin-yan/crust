---
"@crustjs/core": minor
---

**Breaking:** `run()` and `ctx.bindInput()` now check and copy a supplied `type: "json"` value, with or without a schema. A value that is not JSON data, such as `NaN` or `{ nested: new URL(...) }`, fails with `PARSE`, and mutating the bound value no longer changes the object passed in. An error that a getter in a `type: "json"` value throws, from `run()`, `ctx.bindInput()` or `parseCommandInput()`, is now passed on as thrown instead of becoming `PARSE`: if you handle `PARSE` for such input, handle that error too.

A hole in a list given to a repeatable flag through `run()` or `ctx.bindInput()`, of any type, now fails with `PARSE`, as an explicit `undefined` in the list already did.
