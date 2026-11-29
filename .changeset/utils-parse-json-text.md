---
"@crustjs/utils": minor
---

`parseJsonText(text)` from `@crustjs/utils/json` parses JSON text and returns it typed as `JsonValue`. It does exactly what `JSON.parse` does, with no reviver, no copy and no validation, so code that reads a few fields from a file or a response can narrow them without an assertion.
