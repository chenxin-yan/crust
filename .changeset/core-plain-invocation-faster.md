---
"@crustjs/core": patch
---

A command run without a renderer Extension, or whose flags declare no `deprecated`, `required` or `requires`, now skips the work those need, so repeated `execute()` calls in one process are faster. Preparing a subcommand no longer copies it twice.
