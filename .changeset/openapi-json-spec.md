---
"@crustjs/openapi": minor
---

**Breaking:** `OpenApiSpec`, the type of an in-memory `spec`, is now a JSON object (`JsonObject` from `@crustjs/utils/json`), and the schemas of the `Operation` model and an override's `outputSchema` are JSON Schemas as JSON data (`JsonObject | boolean`). A JSON module import, an object literal and an `as const` object still compile; an object holding `undefined` (such as an optional property typed `string | undefined`), a function or a class instance no longer does. A spec read from a `file:` URL is unchanged.
