---
"@crustjs/extensions": patch
---

Validated Bun runtime packages without bundler plugins use a compact catalog of the commands visible at build time. With `search()`, move any `crust.include` assets under `search/` to another directory and update their `artifactPath()` calls. Upgrade Core alongside Extensions. Other targets and unrelated apps still search the live tree.
