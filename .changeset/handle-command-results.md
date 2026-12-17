---
"crustjs": patch
---

Use `defineExtension("app:results").onResult((result, ctx) => …)` to set a default exit code and return a fallback printer for validated action results. An explicit action exit code wins. A result renderer or the command's `.print()` skips the fallback printer without skipping the hook.
