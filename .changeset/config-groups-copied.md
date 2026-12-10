---
"@crustjs/config": patch
---

`defineConfig()` now copies its `user`, `project` and `both` groups, so changing those objects afterwards no longer lets the project file set a user-only setting.
