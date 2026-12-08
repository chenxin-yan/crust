---
"@crustjs/store": minor
"@crustjs/extensions": patch
---

Add `readDocument()` to `@crustjs/store` to distinguish a missing file, a valid document, and a present-but-invalid document (including `{}` with missing fields, unknown or extra keys, non-object JSON such as `null`, malformed JSON, and dangling symlinks), add lightweight `createDocumentStore()` without locking or Standard Schema overhead, and move `telemetry()`'s saved preference back onto `@crustjs/store`.
