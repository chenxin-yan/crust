---
"@crustjs/store": minor
---

**Breaking:** the types `ValueType` and `ValidationErrorDetails` are now `FieldType` and `StoreValidationErrorDetails`, so they no longer share a name with different types in `@crustjs/core`. Rename the imports; the types are unchanged.
