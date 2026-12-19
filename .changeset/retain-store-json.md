---
"@crustjs/store": patch
---

Locked JSON stores now reject `write()`, `patch()`, and `update()` with `VALIDATION` instead of silently changing a retained unknown value such as `1e400` to `null`.
