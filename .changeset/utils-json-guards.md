---
"@crustjs/utils": minor
---

`@crustjs/utils/json`: `isJsonObject()` also accepts `undefined` (and returns `false`), so a field that may be missing can be passed as read. New `isStringArray(value)` narrows a value to an array that holds only strings.
