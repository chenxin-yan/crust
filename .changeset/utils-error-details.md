---
"@crustjs/utils": minor
"@crustjs/extensions": patch
"@crustjs/openapi": patch
---

**Breaking:** `jsonErrorDetails` from `@crustjs/utils/json` is now `errorDetails` from `@crustjs/utils/error`, and the registered symbol it names is `Symbol.for("crustjs.error.details")` instead of `Symbol.for("crustjs.json.errorDetails")`. Import `errorDetails` from `@crustjs/utils/error`, or set the new symbol, on an error whose details `json()` should print; an error that sets the old symbol prints without them. `json()` reads, and `@crustjs/openapi`'s `ApiResponseError` sets, the new key.
