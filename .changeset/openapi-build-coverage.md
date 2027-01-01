---
"crustjs": minor
---

`crust build` now reports generated, excluded, deprecated and skipped operations for each OpenAPI service command. Each skip reason includes a count, an example and a fix. Exclusions and skips do not fail the build.

Extension build hooks can use `stderr(message)` from their build context to print diagnostics without adding files to the CLI.
