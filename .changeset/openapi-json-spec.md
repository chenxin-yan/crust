---
"@crustjs/openapi": minor
---

**Breaking (types only):** the schemas of the `Operation` model that `.each()` receives are typed as JSON data (`Readonly<JsonObject> | boolean`, with `JsonObject` from `@crustjs/utils/json`) instead of `Readonly<Record<string, unknown>> | boolean`. A keyword read from one is a JSON value, not `unknown`, so a type assertion from it to a type that is not JSON no longer compiles; narrow the value instead. The types of what a caller gives, an in-memory `spec` (`OpenApiSpec`) and an override's `outputSchema`, are unchanged.

A local `$ref` is resolved as a JSON Pointer into JSON data only: one that names an array's `length`, such as `#/x-list/length`, is left unresolved by `api --spec` and in a build's spec files instead of resolving to the array's length.
