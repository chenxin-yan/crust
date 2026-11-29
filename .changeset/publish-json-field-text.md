---
"@crustjs/crust": patch
---

`crust publish` no longer prints `[object Object]` for a package.json or npm field that is not a string. The "Stage is stale" error shows a `name` or `version` object or array as its JSON, such as `{"scope":"demo"}`, and a number as written, and so does the summary of a failed `npm view`.
