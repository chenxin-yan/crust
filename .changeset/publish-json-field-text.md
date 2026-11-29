---
"@crustjs/crust": patch
---

`crust publish` prints a package.json or npm field that is not a string as its JSON instead of `[object Object]`: the "Stage is stale" error shows a `name` or `version` such as `{"scope":"demo"}`, and the same applies to the summary of a failed `npm view` and to a non-string registry option from `publishConfig` passed on to `npm view`.
