---
"@crustjs/utils": minor
---

`@crustjs/utils/json` exports two helpers Crust packages shared by copy: `stringifyJsonValue(value, space?)` copies a value with `parseJsonValue()` and returns that copy with its JSON text, `{ value, text }`, throwing a `TypeError` for a `-0` that `JSON.stringify` would write as `0`; `isPlainObject(value)` accepts an object literal or `Object.create(null)` only.
