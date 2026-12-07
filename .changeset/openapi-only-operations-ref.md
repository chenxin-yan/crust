---
"@crustjs/openapi": patch
---

A built CLI whose spec puts operations behind a `$ref` path item now plans only the operation a command runs, so `.each()` and the command checks no longer run for the other operations of that path item.
