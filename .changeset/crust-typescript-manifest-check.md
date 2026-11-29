---
"@crustjs/crust": patch
---

`crust build` reports a TypeScript install whose `package.json` has no string `bin.tsc` field, with a reinstall hint, instead of failing with a TypeError. A TypeScript `package.json` without a `version` still type-checks, and the log reads `Type check: typescript (tsc --noEmit)` instead of `typescript undefined`.
