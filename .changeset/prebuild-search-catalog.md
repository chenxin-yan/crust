---
"@crustjs/extensions": patch
---

`crust build` now ships a compact catalog for `search()` so the built CLI can find commands without building every command definition. Search uses the visible commands at build time. Upgrade Core alongside Extensions and ship the `search/` directory with standalone executables. Source runs, unvalidated builds and unrelated apps still search the live tree.
