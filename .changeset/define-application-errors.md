---
"crustjs": minor
"@crustjs/utils": minor
---

Use `defineError(code, make)` from `crustjs` to create application errors with typed arguments and narrow them with `instanceof`. `--json` shows the code, message and optional JSON details without exposing the cause. Errors default to exit status 1 unless you specify an integer from 1 to 255.

`@crustjs/utils/json` now exports `isErrorCode(value)` to check the same code syntax as `errorCode(error)`.
