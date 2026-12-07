---
"@crustjs/core": patch
---

A built CLI no longer carries the check that rejects an `undefined` flag definition. TypeScript reports it, and source runs and `crust build` still throw it.
