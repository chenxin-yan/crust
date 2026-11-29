---
"@crustjs/config": patch
---

`config.jsonSchema()` is typed as a JSON object (`JsonObject` from `@crustjs/utils/json`) instead of `Record<string, unknown>`, so its properties read as JSON values. The schema it returns is unchanged.
