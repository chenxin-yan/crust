---
"@crustjs/config": minor
---

`config.jsonSchema()` is typed as a JSON object (`JsonObject` from `@crustjs/utils/json`) instead of `Record<string, unknown>`, so its properties read as JSON values. The schema it returns is unchanged. **Breaking (types only):** code that writes a value that is not JSON into the returned schema, such as `schema.generatedAt = new Date()`, and an object that stands in for a `Config` with a `jsonSchema()` returning `Record<string, unknown>`, no longer compile. Convert the value to JSON first (`new Date().toISOString()`), or return `JsonObject`.
